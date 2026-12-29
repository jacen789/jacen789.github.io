import assert from 'node:assert/strict';
import test from 'node:test';
import { acrossPass, MOUNTAIN_PASSES, setOpenPasses } from '../js/core/mountain-passes.js';
import { projectGround } from '../js/core/valley.js';
import { SimulationWorld } from '../js/engine/world.js';
import { stepMechTurnAndMove } from '../js/engine/unit.js';
import { keyAction } from '../js/ui/key-layout.js';
import { InputController } from '../js/ui/input.js';
import { createMouseCanvasHandlers } from '../js/ui/input-desktop.js';
import { createMoveOrder, steerToOrder } from '../js/ui/move-order.js';

test('mouse layout translates both press and release without overloading movement or restart', () => {
  for (const [physical, action] of Object.entries({ Q: 'Q', W: 'E', E: 'J', R: 'F', D: 'H', F: 'G', X: 'R' })) {
    const press = { key: physical, code: 'Key' + physical };
    assert.deepEqual(keyAction(press, true), { key: action.toLowerCase(), code: 'Key' + action });
    assert.equal(keyAction({ code: press.code }, true).code, 'Key' + action);
    assert.equal(keyAction(press, false).code, press.code);
  }
  assert.equal(keyAction({ code: 'KeyA' }, true).key, '');
  assert.equal(keyAction({ code: 'ArrowLeft' }, true).code, 'ArrowLeft');
});

test('both seats walk to the same screen point with right-click only when enabled', () => {
  for (const team of [0, 1]) {
    const world = new SimulationWorld();
    const me = world.startSolo({ team, heroIdx: 4, rosterSeed: 12 });
    const camera = { camX: me.x, camY: me.y, camZoom: .8, team };
    let enabled = false;
    const ctrl = new InputController({
      getState: () => 'playing', getCamera: () => camera, getLocalMech: () => me,
      walkMap: () => enabled ? world : null, getLogicalSize: () => ({ w: 960, h: 640 }),
      onSteerAngle: (angle, manual, throttle) => { me.moveThrottle = throttle; },
    });
    ctrl.canvas = { getBoundingClientRect: () => ({ left: 17, top: 14, width: 480, height: 320 }) };
    const handlers = createMouseCanvasHandlers(ctrl, ctrl._getMouseWorldAngle);
    const expected = { x: me.x + (team ? -394 : 394), y: me.y + (team ? 394 : -394) };
    const pos = projectGround(expected.x, expected.y, 0, camera, 960, 640);
    const click = () => handlers.onMouseDown({
      clientX: 17 + pos.x / 2, clientY: 14 + pos.y / 2, button: 2, preventDefault() {},
    });
    click();
    assert.equal(ctrl.destination, null);
    enabled = true;
    ctrl._keyAimSlot = 0;
    click();
    assert.equal(ctrl._keyAimSlot, null);
    assert.equal(ctrl.destination, null);
    click();
    assert.ok(Math.hypot(ctrl.destination.x - expected.x, ctrl.destination.y - expected.y) < .01);
    assert.equal(me.moveThrottle, 1);
    ctrl._keysHeld.up = true;
    ctrl.applyHeldKeys(true);
    assert.equal(ctrl.destination, null);
    ctrl.resetInputs();
    click();
    me.dead = true;
    ctrl.applyHeldKeys();
    assert.equal(ctrl.destination, null);
    ctrl.destroy();
  }
});

test('one ground order routes around all eight closed seams and through each open cut from either side', () => {
  for (const pass of MOUNTAIN_PASSES) for (const sign of [1, -1]) {
    const times = [];
    for (const open of [false, true]) {
      const world = new SimulationWorld();
      const me = world.startSolo({ heroIdx: 4, team: sign === 1 ? 0 : 1, rosterSeed: 12 });
      Object.assign(me, acrossPass(pass, -120 * sign));
      world.mechs = [me];
      world.neutrals = [];
      const order = createMoveOrder(world, me, acrossPass(pass, 120 * sign));
      // A teammate can change the terrain after the click.
      if (open) setOpenPasses(world, pass.bit);
      while (world.simTime < 15) {
        const step = steerToOrder(world, me, order);
        if (!step) break;
        stepMechTurnAndMove(me, 1 / 30, 200, {}, step.angle, step.throttle, world.structures, world);
        world.simTime += 1 / 30;
      }
      assert.ok(Math.hypot(me.x - order.x, me.y - order.y) <= 7);
      times.push(world.simTime);
    }
    assert.ok(times[1] < times[0]);
  }
});

test('a click on a visible opponent closes range, holds a real attack and stops at concealment, death or manual input', () => {
  for (const team of [0, 1]) for (const cancel of ['conceal', 'death', 'keyboard', 'reset']) {
    const w = new SimulationWorld();
    const self = w.startSolo({ team, heroIdx: 4, rosterSeed: 12 });
    const rival = w.mechs.find(m => m.team !== team);
    Object.assign(w, { mechs: [self, rival], minions: [], neutrals: [], structures: [], obstacles: [] });
    Object.assign(self, { x: 1500, y: 1500, spawnProtectTimer: 0, attackCd: 0 });
    Object.assign(rival, { x: 1990, y: 1500, spawnProtectTimer: 0, lastSpeed: 0 });
    const ctrl = new InputController({
      getState: () => 'playing', getLocalMech: () => self, walkMap: () => w,
      onSteerAngle: (a, manual, v) => { self.moveThrottle = v; },
      onAttackHold: (on, angle) => w.setBasicAttackHold(on, self, angle),
    });
    w.hasSight = () => true;
    ctrl.walkTo(rival, rival);
    assert.ok(ctrl.destination && self.moveThrottle > 0 && !self.input.attackHeld);
    rival.x = 1690;
    ctrl.applyHeldKeys();
    assert.equal(self.moveThrottle, 0);
    assert.equal(self.input.attackHeld, true);
    assert.ok(Math.abs(self.input.attackAimAngle) < .001);
    rival.y = 1570;
    ctrl.applyHeldKeys();
    assert.ok(self.input.attackAimAngle > .3);
    if (cancel === 'conceal') w.hasSight = () => false;
    else if (cancel === 'death') rival.dead = true;
    else if (cancel === 'keyboard') ctrl._keysHeld.down = true;
    else ctrl.resetInputs();
    ctrl.applyHeldKeys(true);
    assert.equal(ctrl.destination, null);
    assert.equal(self.input.attackHeld, false);
    ctrl.destroy();
  }
});

test('right minimap orders and Alt signals rotate once, and a drag cannot override a later key press', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ team, rosterSeed: 12 });
    w.structures = [];
    w.obstacles = [];
    const signals = [];
    const ctrl = new InputController({
      getState: () => 'playing', getLocalMech: () => me, walkMap: () => w,
      getLogicalSize: () => ({ w: 1000, h: 600 }),
      getMinimapRect: () => ({ x: 10, y: 10, w: 100, h: 100 }),
      getCamera: () => ({ camX: 1650, camY: 1450, camZoom: 1, team }),
      onSignal: (kind, point) => signals.push([kind, point]),
    });
    ctrl.canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 600 }) };
    const mouse = createMouseCanvasHandlers(ctrl, ctrl._getMouseWorldAngle);
    const map = { pointerId: 5, clientX: 85, clientY: 35, button: 2, preventDefault() {} };
    mouse.onMouseDown(map);
    const { x, y } = ctrl.destination;
    assert.equal(x > y, team === 0);
    w.simTime += 19;
    ctrl.destination.moved = w.simTime;
    assert.ok(steerToOrder(w, me, ctrl.destination), 'cross-map orders are not cut short after 15 s');
    mouse.onMouseDown({ ...map, altKey: true, button: 0 });
    mouse.onMouseDown({ ...map, altKey: true });
    assert.deepEqual(signals, [['rally', { x, y }], ['retreat', { x, y }]]);
    assert.equal(ctrl._attackSources.mouse, false);
    mouse.onMouseDown({ ...map, clientX: 620, clientY: 300 });
    const first = ctrl.destination.x;
    mouse.onMouseMove({ ...map, clientX: 380, clientY: 300, buttons: 2 });
    assert.ok(Math.abs(first - ctrl.destination.x) > 200);
    ctrl._keysHeld.up = true;
    ctrl.applyHeldKeys(true);
    mouse.onMouseMove({ ...map, clientX: 640, clientY: 410, buttons: 2 });
    assert.equal(ctrl.rightWalk, null);
    assert.equal(ctrl.destination, null);
    ctrl.destroy();
  }
});
