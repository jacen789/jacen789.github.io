import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA_BASES, ARENA_TURRETS, LANES } from '../js/core/constants.js';
import { protectsJade } from '../js/core/battle-guide.js';
import { beaconHeight, beaconX, drawGuardLights } from '../js/render/kunlun-gates.js';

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
