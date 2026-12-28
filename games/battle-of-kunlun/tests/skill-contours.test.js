import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER } from '../js/core/constants.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { outlineEchoes } from '../js/render/aim-marks.js';
import { drawChangedGround, drawFieldWarnings } from '../js/render/spell-fields.js';
import { telegraph, TAU } from '../js/render/space.js';

// The small halo texture also needs a canvas, in an isolated Node worker.
test.before(() => { globalThis.document = { createElement: () => ({ getContext: recorder }) }; });
test.after(() => { delete globalThis.document; });

// A fill used as a clipping mask is fine. A stroke around that same
// mask would reinstate the hard rim on a published cast.
function recorder() {
  const arcs = [], points = [], turns = [], path = [], stack = [];
  const noop = () => {};
  let x = 0, y = 0;
  const ctx = new Proxy({
    globalAlpha: 1, arcs, points, turns,
    save() { stack.push([x, y, this.globalAlpha]); },
    restore() { [x, y, this.globalAlpha] = stack.pop(); },
    translate(a, b) { x += a; y += b; },
    rotate(a) { turns.push(a); },
    lineTo(u, v) { points.push([x + u, y + v]); },
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
    beginPath() { path.length = 0; },
    arc(u, v, r, a, b) { path.push({ x: x + u, y: y + v, r, a, b }); },
    stroke() { arcs.push(...path); },
    verify() {
      assert.equal(stack.length, 0);
      for (const a of arcs) {
        if (a.r >= 28) assert.ok(Math.abs(a.b - a.a) < Math.PI, JSON.stringify(a));
      }
    }
  }, { get: (obj, key) => obj[key] ?? noop });
  return ctx;
}

test('all releases keep hard circles off allied surfaces and hostile warnings at both detail levels', () => {
  const arts = new Set();
  for (const hero of HERO_ROSTER) for (const slot of [0, 1, 2]) {
    const w = createPracticeWorld({ team: 0, heroIdx: hero.idx, coreMod: 0 });
    assert.ok(castPracticeSkill(w, slot));
    for (let frame = 0; frame <= 48; frame++) {
      if ([0, 6, 21, 48].includes(frame) && w.zones.length) {
        for (const z of w.zones) arts.add(z.artId);
        for (const team of [0, 1]) for (const crowded of [true, false]) {
          const view = { team, crowded, reduced: crowded, local: w.getLocalMech(), world: w,
            time: w.simTime, inView: () => true, visible: w.mechs };
          const ctx = recorder();
          drawChangedGround(ctx, w.zones, view);
          drawFieldWarnings(ctx, w.zones, view);
          ctx.verify();
        }
      }
      w.advanceFrame(1 / 60);
    }
  }
  for (const id of ['flood', 'flood_e', 'drought']) assert.ok(arts.has(id), id);
});

test('aim marks stay at the measured radius and omit the seams of a double hit', () => {
  const ctx = recorder();
  const points = [{ x: -60, y: 12 }, { x: 60, y: 12 }];
  outlineEchoes(ctx, points, 90);
  assert.ok(ctx.arcs.length > 2);
  for (const { x, y, r, a, b } of ctx.arcs) {
    assert.equal(r, 90);
    assert.ok(b > a && b - a < .6);
    for (const angle of [a, (a + b) / 2, b]) {
      assert.ok(Math.hypot(2 * x + r * Math.cos(angle), r * Math.sin(angle)) >= r - .01);
    }
    assert.equal(y, 12);
  }
  ctx.verify();
});

test('the last wave keeps its bearing after the earlier impact, without consulting a hidden caster', () => {
  const crest = { kind: 'flood', artId: 'flood', radius: 138, team: 1, x: 90, y: 120, delay: .15 };
  const view = { team: 0, inView: () => true, visible: [] };
  const prior = { ...crest, x: 0, y: 0, delay: 0 };
  const ctx = recorder();
  drawFieldWarnings(ctx, [prior, crest], view);
  assert.equal(ctx.turns[0], Math.atan2(120, 90));
  ctx.verify();
  const unknown = recorder();
  drawFieldWarnings(unknown, [crest], view);
  assert.deepEqual(unknown.turns, []);
  unknown.verify();
});

test('the charged jump uses branches for allies, with extra boundary teeth only for enemies', () => {
  for (const hostile of [false, true]) {
    const ctx = recorder();
    telegraph(ctx, 0, 0, 190, hostile, .75, true, true);
    assert.equal(ctx.arcs.filter(a => a.r > 30).length, 0);
    assert.equal(ctx.turns.filter(angle => angle === TAU / 3).length, 3);
    const danger = ctx.points.filter(([x, y]) => Math.abs(Math.hypot(x, y) - 190) < .001);
    assert.equal(danger.length > 0, hostile);
    ctx.verify();
  }
});
