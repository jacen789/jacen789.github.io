import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_KITS, HERO_ROSTER, LENGTH_TIERS } from '../js/core/constants.js';
import { artContacts } from '../js/core/art-targets.js';
import { evolvedArt } from '../js/core/beast-arts.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { visitWeather } from '../js/engine/roaming.js';
import { drawFieldObjects } from '../js/render/valley-floor.js';
import { drawValleyLife } from '../js/render/phenology.js';
import { drawShockwaves } from '../js/render/impacts.js';
import { CONTRAST_ENEMY } from '../js/core/roster.js';
import { drawWildWarning } from '../js/render/wild-warning.js';
import { WILD_STRIKES } from '../js/core/wild-strike.js';
import { drawAimGuides } from '../js/render/aim-guides.js';
import { drawShot } from '../js/render/projectiles.js';
import { paintStrike } from '../js/render/strikes.js';
import { drawStreams, drawBlazeZones } from '../js/render/ground-effects.js';
import { outlineEchoes } from '../js/render/aim-marks.js';
import { drawChangedGround, drawFieldWarnings } from '../js/render/spell-fields.js';
import { enemyColor, exposedArcs, telegraph, TAU, ENEMY } from '../js/render/space.js';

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
    globalAlpha: 1, arcs, points, turns, fills: [], strokes: [], dashes: [],
    setLineDash(dash) { this.dashes.push(dash); },
    fill() { this.fills.push(this.fillStyle); },
    quadraticCurveTo(a, b, u, v) { points.push([x + u, y + v]); },
    bezierCurveTo(a, b, c, d, u, v) { points.push([x + u, y + v]); },
    save() { stack.push([x, y, this.globalAlpha]); },
    restore() { [x, y, this.globalAlpha] = stack.pop(); },
    translate(a, b) { x += a; y += b; },
    rotate(a) { turns.push(a); },
    lineTo(u, v) { points.push([x + u, y + v]); },
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
    beginPath() { path.length = 0; },
    arc(u, v, r, a, b) { path.push({ x: x + u, y: y + v, r, a, b }); },
    stroke() { this.strokes.push(this.strokeStyle); arcs.push(...path); },
    verify() {
      assert.equal(stack.length, 0);
      assert.ok(points.flat().every(Number.isFinite));
      assert.ok(turns.every(Number.isFinite));
      for (const a of arcs) {
        if (a.r >= 28) assert.ok(Math.abs(a.b - a.a) < Math.PI, JSON.stringify(a));
      }
    }
  }, { get: (obj, key) => obj[key] ?? noop });
  return ctx;
}

test('only opposing hazards get the contrast keyline, on either side of the valley', () => {
  const color = CONTRAST_ENEMY.color;
  assert.equal(enemyColor(), ENEMY);
  for (const team of [0, 1]) for (const highContrast of [false, true]) {
    const view = { team, highContrast, time: .4, inView: () => true, visible: [] };
    for (const ownerTeam of [0, 1]) {
      const hostile = team !== ownerTeam;
      const marked = hostile && highContrast;
      const line = { team: ownerTeam, x1: 40, y1: 90, x2: 138, y2: 102, radius: 61, life: .9 };
      const spot = { team: ownerTeam, ownerTeam, x: 120, y: 170, radius: 80 };
      for (const paint of [
        c => telegraph(c, 120, 170, 80, hostile, .91, false, false, view),
        c => drawStreams(c, [{ ...line, moving: true }], view),
        c => drawBlazeZones(c, [{ ...spot, r: 80, submerged: false, fuse: 1, maxFuse: 2 }], view),
        c => drawShot(c, { ...spot, style: 'fireball', angle: 0 }, view, 6),
        c => paintStrike(c, { ...line, style: 'hook', color: '#ffc658' }, .3, view),
      ]) {
        const c = recorder();
        paint(c);
        assert.equal(c.strokes.includes(color), marked, String(paint));
        if (marked) {
          assert.ok(c.dashes.some(d => d.length === 2 && d[1] > 0));
          assert.ok(c.strokes.includes('#281806'));
        }
      }
      const c = recorder();
      drawShockwaves(c, [{ ...spot, maxRadius: 120, alpha: .9, style: 'blaze' }], view);
      assert.equal(c.fills.includes(color), marked);
    }
  }
});

test('windups never stroke the round mask, even just before impact or in high contrast', () => {
  const oldGold = new Set(['#ffe0a2', '#ffe5ae', '#ffc577', '#ffac70', '#ffe07c', '#ffe19b']);
  for (const highContrast of [false, true]) for (const t of [.14, .93]) {
    const view = { highContrast, cssScale: .44, reduced: t > .5 };
    function check(draw) {
      const ctx = recorder();
      draw(ctx);
      assert.equal(ctx.arcs.length, 0);
      assert.ok(ctx.points.length);
      assert.equal(ctx.fills.concat(ctx.strokes).some(c => oldGold.has(c)), false);
      ctx.verify();
    }
    for (const [kind, sk] of Object.entries(WILD_STRIKES)) {
      check(ctx => drawWildWarning(ctx, { kind, x: 20, y: 1,
        strike: { x: 140, y: 1, remaining: (1 - t) * sk.windup } }, view));
    }
    for (const r of [185, 205]) {
      check(ctx => drawWildWarning(ctx, { x: 111, y: 54, aoeWindup: .85 * (1 - t), aoeRadius: r }, view));
      for (const hostile of [true, false]) {
        check(ctx => telegraph(ctx, 9, 25, r, hostile, t, true, false, view));
      }
    }
  }
});

test('manual aim keeps round coverage masks off the stroke path across all twenty kits', () => {
  for (const hero of HERO_ROSTER) {
    const w = createPracticeWorld({ team: hero.idx % 2, heroIdx: hero.idx, coreMod: 0 });
    const local = w.getLocalMech();
    for (let slot = 0; slot < 3; slot++) {
      const ctx = recorder();
      drawAimGuides(ctx, w, local, { slot, manual: true, angle: local.angle, distance: 215 }, undefined,
        { team: local.team, local, world: w, visible: w.mechs, time: .12, inView: () => true });
      assert.ok(!ctx.arcs.some(a => a.r >= 28), hero.name + ' ' + slot);
      ctx.verify();
    }
  }
});

test('[slow] all releases keep hard circles off allied surfaces and hostile warnings at both detail levels', () => {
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

test('the three snow beats show four wings without a stationary rim and fall quiet for a nearby fight', () => {
  const pilot = HERO_ROSTER.find(m => m.skill === 'dance');
  for (const team of [0, 1]) {
    const w = createPracticeWorld({ scene: 'roam', team, heroIdx: pilot.idx, coreMod: 0 });
    assert.ok(visitWeather(w, 'snow', true));
    const local = w.getLocalMech();
    const scene = { team, local, world: w, inView: () => true, visible: w.mechs };
    function wings(extra = {}) {
      const ctx = recorder();
      drawValleyLife(ctx, w, { ...scene, time: w.simTime, ...extra });
      ctx.verify();
      return ctx.fills.filter(c => c === '#d1f8ff').length;
    }
    assert.equal(wings(), 0);
    const start = w.neutrals.map(n => n.hp);
    assert.ok(castPracticeSkill(w, 2));
    for (let beat = 0; beat < 3; beat++) {
      for (let tick = 0; tick < 71; tick++) w.advanceFrame(1 / 60);
      const ctx = recorder();
      drawFieldWarnings(ctx, w.zones, scene);
      assert.equal(ctx.arcs.length, 0);
      assert.equal(ctx.fills.filter(c => c === '#ffdc73').length, 3 - beat);
      ctx.verify();
      assert.equal(wings(), 16);
      assert.equal(wings({ reduced: true }), 0);
      assert.equal(wings({ crowded: true }), 0);
      assert.equal(wings({ visible: [{ team: 1 - team, x: local.x + 168, y: local.y }] }), 0);
      local.skillCooldowns[0] = 2;
      w.advanceFrame(1 / 60);
      assert.equal(local.skillCooldowns[0], 0);
    }
    assert.equal(wings(), 0);
    assert.deepEqual(w.neutrals.map(n => n.hp), start);
  }
});

test('spring and grass keep precise local tips without repeated rings, and the enemy spring warns from inside', () => {
  const pilot = { x: 0, y: 0, hp: 90, maxHp: 180 };
  const view = { time: 2, team: 0, local: pilot, inView: () => true, visible: [pilot] };
  const spring = { x: 0, y: 0, r: 140, team: 0 };
  const field = { fountains: [spring], bushes: [], portals: [], weather: {} };
  const read = x => {
    pilot.x = x;
    const ctx = recorder();
    drawFieldObjects(ctx, field, view);
    assert.equal(ctx.arcs.length, 0);
    ctx.verify();
    return ctx;
  };
  assert.ok(!read(0).fills.includes(ENEMY));
  assert.equal(read(136).points.filter(([x, y]) => x === spring.r && y === 0).length, 2);
  spring.team = 1;
  assert.ok(read(0).fills.includes(ENEMY));
  field.fountains = [];
  field.bushes = [{ x: 0, y: 0, r: 78, id: 0 }];
  assert.equal(read(74).fills.filter(c => c === '#ddff9d').length, 2);
  assert.ok(!read(230).fills.includes('#ddff9d'));
});

test('aim marks stay at the measured radius and omit the seams of a double hit', () => {
  const ctx = recorder();
  const points = [{ x: -60, y: 12 }, { x: 60, y: 12 }];
  outlineEchoes(ctx, points, 90);
  assert.equal(ctx.arcs.length, 0);
  for (const point of points) {
    const other = points.find(p => p !== point);
    const tips = ctx.points.filter(([x, y]) => Math.abs(Math.hypot(x - point.x, y - point.y) - 90) < .001);
    assert.ok(tips.length >= 3);
    for (const [x, y] of tips) assert.ok(Math.hypot(x - other.x, y - other.y) >= 90 - .01);
  }
  ctx.verify();
});

test('the tiny safe gaps between nine bites close only when the actual contact footprints overlap', () => {
  const w = createPracticeWorld({ heroIdx: 12, coreMod: 0, team: 0 });
  assert.ok(castPracticeSkill(w, 2, 0));
  const jaws = w.zones.filter(z => z.kind === 'jaw');
  assert.equal(jaws.length, 9);
  const gap = { x: (jaws[0].x + jaws[3].x) / 2, y: (jaws[0].y + jaws[1].y) / 2 };
  for (const tier of [0, 5, 10]) {
    const { radius } = evolvedArt(HERO_KITS.venom[2], LENGTH_TIERS[tier]);
    const edges = exposedArcs(jaws, 3, radius);
    const safe = jaws.every(z => !artContacts(gap, radius, z));
    assert.equal(safe, tier < 10);
    assert.equal(edges.length, safe ? 4 : 0);
    for (const [a, b] of edges) assert.ok(radius * (b - a) < 17);
  }
});

test('each visible row rises on cue, drops its warning on contact and needs no caster data on a guest', () => {
  const w = createPracticeWorld({ heroIdx: 12, coreMod: 0, team: 0 });
  assert.ok(castPracticeSkill(w, 2, 0));
  let frame = 0;
  for (const [at, heads, pending] of [[0, 0, 9], [5, 3, 9], [13, 6, 9], [25, 9, 6],
    [34, 6, 3], [46, 3, 0], [58, 0, 0]]) {
    for (; frame < at; frame++) w.advanceFrame(1 / 60);
    const rows = w.zones.filter(z => z.kind === 'jaw');
    const guest = rows.map(({ artId, kind, team, x, y, radius, delay, life, maxLife }) =>
      ({ artId, kind, team, x, y, radius, delay, life, maxLife }));
    assert.equal(guest.filter(z => z.delay > 0).length, pending);
    for (const team of [0, 1]) for (const reduced of [true, false]) {
      const view = { team, reduced, crowded: reduced, inView: () => true };
      const host = recorder(), ctx = recorder();
      drawFieldWarnings(host, rows, view);
      drawFieldWarnings(ctx, guest, view);
      assert.deepEqual(ctx.points, host.points);
      assert.equal(ctx.fills.filter(c => c === '#fff7c1').length, heads);
      assert.equal(ctx.fills.includes(ENEMY), !!(team && pending));
      assert.equal(ctx.arcs.length, 0);
      ctx.verify();
    }
  }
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

test('spent impacts remain legible without large stroked arcs at both detail levels', () => {
  for (const style of ['frost', 'flood', 'flood_e', 'tide', 'venom', 'venom_q', 'venom_e',
    'shield', 'warden', 'warden_e', 'shadow', 'heal', 'gold', 'longevity', 'dance', 'dance_e']) {
    for (const reduced of [false, true]) {
      const ctx = recorder();
      const wave = { x: 0, y: 0, style, radius: 130, maxRadius: 190, alpha: .71, maxAlpha: .95 };
      drawShockwaves(ctx, [wave], { reduced, inView: () => true });
      assert.ok(ctx.points.length > 0, style);
      assert.equal(ctx.arcs.filter(a => a.r >= 12).length, 0, style);
      ctx.verify();
    }
  }
});

test('a stream marks only the dangerous leading half at the exact range', () => {
  for (const dx of [-1, 1]) for (const team of [0, 1]) for (const moving of [true, false]) {
    const ctx = recorder(), r = 86;
    const stream = { x1: 0, y1: 0, x2: 300 * dx, y2: 0, team: 1, radius: r, life: 3, moving };
    drawStreams(ctx, [stream], { team, reduced: true, time: 0, inView: () => true });
    const tips = ctx.points.filter(([x, y]) => Math.abs(Math.hypot(x - stream.x2, y) - r) < .001);
    assert.equal(tips.length > 0, moving);
    for (const [x] of tips) assert.ok(dx * (x - stream.x2) >= -.001);
    assert.equal(ctx.fills.includes(ENEMY), moving && team === 0);
    ctx.verify();
  }
});
