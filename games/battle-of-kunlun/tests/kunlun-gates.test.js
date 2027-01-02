import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA_BASES, ARENA_TURRETS, LANES } from '../js/core/constants.js';
import { protectsJade } from '../js/core/battle-guide.js';
import { GROUND_SCALE, RISE_SCALE } from '../js/core/valley.js';
import { drawTowerReach } from '../js/render/structures.js';
import { beaconHeight, beaconX, drawGate, drawGuardLights, objectiveOpacity } from '../js/render/kunlun-gates.js';

test('each side has nine gatehouses. Losing three on separate roads keeps the grain guarded', () => {
  for (const team of [0, 1]) {
    const buildings = [...ARENA_BASES, ...ARENA_TURRETS].map(s => ({ ...s, hp: s.maxHp }));
    const gates = buildings.filter(s => s.team === team && s.kind === 'turret');
    assert.equal(gates.length, 9);
    assert.equal(buildings.find(s => s.team === team && s.kind === 'base').name, '昆仑木禾');
    for (const road of LANES) {
      const row = gates.filter(s => s.lane === road);
      assert.deepEqual(row.map(s => s.name), ['外门', '内门', '高地门']);
      for (const s of row) assert.equal(beaconX(s, false), -beaconX(s, true));
      assert.ok(beaconHeight(row[0]) < beaconHeight(row[1]) && beaconHeight(row[1]) < beaconHeight(row[2]));
      row[0].destroyed = true;
    }
    assert.equal(protectsJade(buildings, team), true);
    for (const s of gates.filter(s => s.lane === 'bottom')) s.destroyed = true;
    assert.equal(protectsJade(buildings, team), false);
    assert.equal(protectsJade(buildings, 1 - team), true);
  }
});

test('clasp, fire and grain cues respect protection, visibility, motion preferences and collapse', t => {
  const old = globalThis.document;
  t.after(() => { if (old === undefined) delete globalThis.document; else globalThis.document = old; });
  globalThis.document = { createElement: () => ({ getContext: () => ({
    createRadialGradient: () => ({ addColorStop() {} }), fillRect() {},
  }) }) };
  const draw = (s, shielded = true, reduced = false) => {
    let painted = 0;
    const ctx = new Proxy({ globalAlpha: 1, fill() { painted++; } },
      { get: (o, k) => o[k] ?? (() => {}) });
    drawGuardLights(ctx, s, false, { time: 2, reduced, world: { weather: { night: 0 } } },
      false, shielded, '#009def');
    return painted;
  };
  const gate = { kind: 'turret', role: 'outer', hp: 500, lockedTargetId: 'a' };
  assert.ok(draw(gate) > 0);
  assert.equal(draw({ ...gate, obscured: true }), 0);
  assert.equal(draw({ ...gate, destroyed: true }), 0);
  const crop = { kind: 'base', hp: 1200 };
  assert.ok(draw(crop) > draw(crop, false));
  crop.hitFlashTimer = .14;
  assert.ok(draw(crop, false) > draw(crop, false, true));
  assert.equal(draw({ ...crop, hp: 0 }), 0);
});

test('allied gate tips are local, within reach and never through rock, with hostile range intact', () => {
  for (const team of [0, 1]) {
    const gate = { x: 100, y: 100, attackRange: 265, kind: 'turret', team, waveActive: true };
    const view = { team, world: { obstacles: [] }, local: { x: 365, y: 100, id: 'pilot' } };
    function edges() {
      const spans = [];
      const ctx = new Proxy({ globalAlpha: 1, quadraticCurveTo(cx, cy, x, y) {
        // The point, not the short return stroke, touches the true limit.
        if (Math.abs(Math.hypot(x - gate.x, y - gate.y) - gate.attackRange) < 1e-6) {
          spans.push(Math.atan2(y - gate.y, x - gate.x));
        }
      }, arc(x, y, r, a, b) {
        assert.equal(r, gate.attackRange);
        spans.push(b - a);
      } }, { get: (o, k) => o[k] ?? (() => {}) });
      drawTowerReach(ctx, gate, view);
      return spans;
    }
    const tips = edges();
    assert.equal(tips.length, 2);
    assert.ok(tips[0] < -.04 && tips[0] > -.46 && tips[1] > .04 && tips[1] < .46);
    view.world.obstacles = [{ x: 240, y: 100, r: 62 }];
    assert.deepEqual(edges(), []);
    view.world.obstacles = [];
    view.local.x = 200;
    assert.deepEqual(edges(), []);
    view.local.x = 365;
    gate.waveActive = false;
    assert.deepEqual(edges(), []);
    gate.team = 1 - team;
    assert.deepEqual(edges(), [Math.PI * 2]);
    gate.lockedTargetId = view.local.id;
    assert.deepEqual(edges(), [Math.PI * 2]);
    view.highContrast = true;
    const danger = edges();
    assert.equal(danger.filter(x => x === Math.PI * 2).length, 1, 'only the underlying wash');
    assert.ok(danger.some(x => x < -2) && danger.some(x => x > 2), 'warning tips surround the threat');
  }
});

test('roof cutouts follow projected bodies, reset between gates and never touch the scene canvas', t => {
  const saved = globalThis.document;
  t.after(() => { if (saved === undefined) delete globalThis.document; else globalThis.document = saved; });
  let cleared = 0, composited = 0;
  const masks = [];
  const context = fields => new Proxy({ globalAlpha: 1, ...fields }, { get: (o, k) => o[k] ?? (() => {}) });
  globalThis.document = { createElement() {
    const canvas = {};
    canvas.getContext = () => context({ canvas, isContextLost: () => false,
      createRadialGradient: () => ({ addColorStop() {} }),
      clearRect() { cleared++; },
      drawImage(img, x, y, width, height) {
        assert.equal(this.globalCompositeOperation, 'destination-out');
        masks.push([x + width / 2, y + height / 2, this.globalAlpha]);
      } });
    return canvas;
  } };
  const scene = context({ globalCompositeOperation: 'source-over', drawImage() { composited++; } });
  const gate = { x: 600, y: 700, hp: 1200, kind: 'base' };
  const runner = { kind: 'minion', x: 565, y: 630 };
  const leap = { target: { x: 624, y: 620 }, self: true, size: 1, height: 20 };
  const ally = { target: { x: 565, y: 630 }, self: false, size: 1, height: 0 };
  const view = { world: { minions: [runner] }, behindGate: [] };
  const draw = () => drawGate(scene, gate, view, false, false, false, '#009def');
  draw();
  assert.equal(composited, 0);
  view.behindGate = [ally, leap, { ...ally, target: { x: 1000, y: 612 } }];
  draw();
  assert.equal(cleared, 1);
  assert.equal(composited, 1);
  assert.equal(masks.length, 2);
  assert.equal(masks[0][0], -35);
  assert.ok(Math.abs(masks[0][1] + 70 * GROUND_SCALE + 29) < 1e-5);
  assert.ok(Math.abs(masks[1][1] + 80 * GROUND_SCALE + 20 * RISE_SCALE + 29) < 1e-5);
  assert.ok(masks[0][2] > 0 && masks[0][2] < masks[1][2] && masks[1][2] < .6);
  view.behindGate = [leap];
  draw();
  assert.equal(cleared, 2);
  gate.destroyed = true;
  draw();
  assert.equal(composited, 2);
  assert.equal(scene.globalCompositeOperation, 'source-over');
});

test('a quiet gate strip fades across the face without moving its reserved slot', () => {
  const strip = Object.freeze({ x: 750, y: 610, halfWidth: 50 });
  const box = { body: {}, x: 750, y: 613, halfWidth: 32, above: 25, below: 24 };
  const view = { bars: [strip, box], textScale: 1 };
  assert.equal(objectiveOpacity(view, strip, true), 0);
  box.y += 21;
  const edge = objectiveOpacity(view, strip, true);
  assert.ok(edge > 0 && edge < 1);
  box.y += 15;
  assert.equal(objectiveOpacity(view, strip, true), 1);
  box.y = 613;
  box.x -= 95;
  assert.equal(objectiveOpacity(view, strip, true), 1);
  box.x = 750;
  box.body.parentId = 'keeper';
  assert.equal(objectiveOpacity(view, strip, true), 1);
});
