import assert from 'node:assert/strict';
import test from 'node:test';
import { acrossPass, MOUNTAIN_PASSES, setOpenPasses } from '../js/core/mountain-passes.js';
import { projectGround } from '../js/core/valley.js';
import { SimulationWorld } from '../js/engine/world.js';
import { stepMechTurnAndMove } from '../js/engine/unit.js';
import { InputController } from '../js/ui/input.js';
import { createMouseCanvasHandlers } from '../js/ui/input-desktop.js';
import { createMoveOrder, steerToOrder } from '../js/ui/move-order.js';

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
