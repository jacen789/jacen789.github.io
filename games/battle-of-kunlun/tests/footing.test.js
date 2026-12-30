import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_OBSTACLES, BEAST_SPACING, HEAD_R, HERO_ROSTER, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { fitToArena, settleFooting, slideStride } from '../js/core/footing.js';
import { pointToSegmentDistSq } from '../js/core/math.js';
import { dashEnd, holdsGround, predictKnockback, resolveObstacleCollision, stopAtBody } from '../js/core/valley.js';
import { createPracticeWorld, placePracticeTarget } from '../js/engine/practice.js';
import { advancePulseKnockback, createMech, queuePulseKnockback } from '../js/engine/unit.js';
import { checkGraze, resolveMechCollision } from '../js/engine/damage.js';
import { getSkillAimSpec } from '../js/core/skill-targeting.js';
import { impactPreview } from '../js/render/aim-guides.js';
import { tryPortal } from '../js/engine/hazards.js';
import { activateHeroSkill } from '../js/engine/skills.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (a, b) => assert.ok(Math.abs(a - b) < .001, a + ' should equal ' + b);

function checkWalls(p, walls) {
  for (const wall of walls) {
    const gap = Math.sqrt(pointToSegmentDistSq(p.x, p.y, wall.x1, wall.y1, wall.x2, wall.y2));
    assert.ok(gap >= wall.r + HEAD_R - .001);
  }
}

function clearGround(w) {
  for (const a of w.mechs) for (const b of w.mechs) {
    if (a === b || !holdsGround(a) || !holdsGround(b)) continue;
    assert.ok(distance(a, b) >= BEAST_SPACING - .001, [a.id, b.id, w.simTime, distance(a, b)]);
  }
}

function duel(role, side = 0, separation = 130) {
  const heroIdx = HERO_ROSTER.findIndex(m => m.skill === role);
  const w = createPracticeWorld({ heroIdx, team: side, coreMod: 0 });
  const [a, b] = w.mechs;
  const sign = side ? -1 : 1;
  const angle = side ? Math.PI : 0;
  w.mechs = [a, b];
  w.structures = [];
  w.neutrals = [];
  w.obstacles = [];
  w.portals = [];
  w.barrageArrows = [];
  Object.assign(a, { x: side ? WORLD_W - 520 : 520, y: side ? WORLD_H - 980 : 980, angle, targetAngle: angle });
  Object.assign(b, { x: a.x + sign * separation, y: a.y });
  const cast = slot => assert.equal(activateHeroSkill(w, a, slot, angle), true);
  return { a, b, w, sign, angle, cast };
}

test('a landing at a bend of the river screen clears both walls in a single step', () => {
  for (let i = 0; i < 4; i++) {
    // Land between the two joined ridges on each bank. The wings no
    // longer mirror one another across the diagonal.
    const a = ARENA_OBSTACLES[12 + i], b = ARENA_OBSTACLES[24 + i];
    const { x2: x, y2: y } = a;
    assert.deepEqual([x, y], [b.x1, b.y1]);
    const first = Math.atan2(a.y1 - y, a.x1 - x), last = Math.atan2(b.y2 - y, b.x2 - x);
    const dx = Math.cos(first) + Math.cos(last), dy = Math.sin(first) + Math.sin(last);
    for (const depth of [37, 39, 41]) {
      const t = depth / Math.abs(Math.sin(last - first));
      const p = { x: x + dx * t, y: y + dy * t };
      const start = { ...p };
      Object.assign(p, { dashTimer: .05, dashWallPass: true });
      assert.equal(resolveObstacleCollision(p), false);
      p.dashTimer = 0;
      assert.ok(resolveObstacleCollision(p));
      assert.ok(distance(start, p) < 32);
      checkWalls(p, ARENA_OBSTACLES);
      const foot = { ...p };
      resolveObstacleCollision(p);
      near(distance(foot, p), 0);
    }
  }
});

test('a sidestep clipped by another beast at a rounded wall end clears both contacts without a jump', () => {
  for (const side of [0, 1]) {
    const { a, b, w } = duel('sniper', side);
    b.team = 1 - a.team;
    const at = (x, y) => side ? { x: WORLD_W - x, y: WORLD_H - y } : { x, y };
    w.obstacles = ARENA_OBSTACLES;
    const { x1, y1 } = w.obstacles[1];
    const start = at(x1 + .58654, y1 - 50.01712);
    const stop = at(x1 - 85.69379, y1 - 54.96042);
    Object.assign(b, stop);
    const move = () => at(x1 - 3.00288, y1 - 49.90975);
    for (const live of [false, true]) {
      Object.assign(a, start);
      const end = live ? Object.assign(a, move()) : move();
      slideStride(w, a, start.x, start.y, end);
      assert.ok(distance(start, end) > 2 && distance(start, end) <= distance(start, move()) + .001);
      assert.ok(distance(end, b) >= BEAST_SPACING - .001);
      checkWalls(end, w.obstacles);
      assert.equal(distance(b, stop), 0);
      if (!live) assert.equal(distance(a, start), 0);
    }
  }
});

test('a graze needs a real side step, then separation and a new approach', () => {
  const { a, b, w } = duel('shield', 0, BEAST_SPACING);
  const xp = a.powerLen;
  a.skillCooldowns[0] = 10;
  for (let i = 0; i < 180; i++) checkGraze(w, a, 1 / 60, a.x, a.y);
  checkGraze(w, a, .02, a.x - 2, a.y);
  assert.equal(a.powerLen, xp);
  assert.equal(a.skillCooldowns[0], 10);
  const skim = () => checkGraze(w, a, .02, a.x, a.y - 2);
  b.overfly = true;
  b.dashTimer = .3;
  skim();
  assert.equal(a.powerLen, xp);
  b.dashTimer = 0;
  skim();
  for (let i = 0; i < 150; i++) skim();
  assert.equal(a.powerLen, xp + 1);
  near(a.skillCooldowns[0], 9.55);
  a.x -= 60;
  skim();
  a.x += 60;
  skim();
  assert.equal(a.powerLen, xp + 2);
});

test('body blocking works in both directions during spawn protection, without moving or hurting the defender', () => {
  for (const rate of [20, 60, 120]) for (const side of [0, 1]) {
    const { a, b, w, angle, sign } = duel('frost', side);
    const { x, y, hp } = b;
    b.spawnProtectTimer = 5;
    a.moveThrottle = 1;
    for (let i = 0; i < rate; i++) {
      w.simulate(1 / rate);
      clearGround(w);
    }
    near(distance(a, b), BEAST_SPACING);
    assert.deepEqual([b.x, b.y, b.hp], [x, y, hp]);
    assert.ok((b.x - a.x) * sign > 0);
    a.targetAngle = angle + Math.PI * .29;
    for (let i = 0; i < rate; i++) {
      w.simulate(1 / rate);
      clearGround(w);
    }
    assert.ok((a.x - b.x) * sign > 0, 'a diagonal input can route around the blocker');
  }
});

test('allies can walk past a stationary companion on either side, without borrowing their position', () => {
  for (const side of [0, 1]) {
    const { a, b, w, sign } = duel('frost', side);
    b.team = a.team;
    const { x, y } = b;
    a.moveThrottle = 1;
    for (let i = 0; i < 100; i++) {
      w.simulate(1 / 60);
      clearGround(w);
    }
    assert.ok((a.x - b.x) * sign > 0);
    assert.deepEqual([b.x, b.y], [x, y]);
    placePracticeTarget(w, b, a.x + sign * (BEAST_SPACING - 1), a.y);
    assert.deepEqual([b.x, b.y], [x, y]);
  }
});

test('a grounded turtle halts at first contact, even against a late or concealed blocker', () => {
  for (const side of [0, 1]) for (const late of [false, true]) {
    const { a, b, w, angle, sign, cast } = duel('shield', side, late ? 370 : 140);
    const q = a.skin.skills[0];
    w.isMechStealthedFrom = () => true;
    near(distance(a, dashEnd(w, a, angle, q.dashDist, q, true)), q.dashDist);
    w.isMechStealthedFrom = () => false;
    near(distance(a, dashEnd(w, a, angle, q.dashDist, q, true)), late ? q.dashDist : 140 - BEAST_SPACING);
    const intercept = a.x + sign * 140;
    cast(0);
    if (late) b.x = intercept;
    const hp = b.hp;
    for (let i = 0; i < 22; i++) {
      w.simulate(1 / 60);
      clearGround(w);
    }
    assert.ok(b.hp < hp);
    near(a.x, intercept - sign * BEAST_SPACING);
    assert.ok(sign * (b.x - intercept) > 0);
  }
});

test('only explicit flight or phasing crosses an occupied footprint, then it becomes solid again', () => {
  for (const [role, slot] of [['frenzy', 0], ['barrage', 1], ['pulse', 1], ['ghost', 0], ['decoy', 0]]) {
    const { a, b, w, cast } = duel(role, 0, 100);
    b.team = a.team;
    const x = b.x;
    cast(slot);
    let crossed = false;
    for (let i = 0; i < 105; i++) {
      w.simulate(1 / 60);
      if (Math.abs(a.x - b.x) < 24) {
        crossed = true;
        assert.equal(holdsGround(a), false, role);
      }
      clearGround(w);
    }
    assert.ok(crossed && a.x > x && holdsGround(a), role);
    near(b.x, x);
  }
});

test('landing and materialising on top of an ally use an empty spot, leaving that ally in place', () => {
  for (const role of ['pulse', 'ghost']) {
    const { a, b, w, cast } = duel(role, 0, role === 'pulse' ? 185 : 240);
    b.team = a.team;
    b.spawnProtectTimer = 2;
    const { x, y } = b;
    cast(role === 'pulse' ? 1 : 0);
    for (let i = 0; i < 100; i++) {
      w.simulate(1 / 60);
      clearGround(w);
    }
    near(distance(a, b), BEAST_SPACING);
    assert.deepEqual([b.x, b.y], [x, y]);
  }
});

test('the destination of a push depends on the current body, never an old spawn or crash trail', () => {
  for (const side of [0, 1]) {
    const { a, b, w, sign } = duel('pulse', side);
    b.trail.clear();
    b.trail.pushHead(sign > 0 ? WORLD_W - 22 : 22, b.y);
    const dest = predictKnockback(w, b, a, 130, 200);
    assert.ok(queuePulseKnockback(b, a, 130, 200, a.id, w));
    for (let i = 0; i < 18; i++) advancePulseKnockback(b, 1 / 60, w.mechs, [], w);
    near(b.x, dest.x);
    near(b.y, dest.y);
  }
});

test('a guarded portal settles the visitor before snapping the camera and leaves the guard in place', () => {
  const { a, b, w } = duel('pulse', 0, 300);
  const { x, y } = b;
  w.portals = [{ x: a.x, y, cd: 0 }, { x: x - 58, y, cd: 0 }];
  let checks = 0;
  w.snapCameraToLocal = () => { clearGround(w); checks++; };
  tryPortal(w, a);
  assert.equal(checks, 1);
  near(distance(a, b), BEAST_SPACING);
  assert.deepEqual([b.x, b.y], [x, y]);
});

test('knockback cannot carry one target through another, and a struck echo cannot reintroduce overlap', () => {
  const { a, b, w } = duel('pulse');
  const c = createMech({ id: 'stop', team: b.team, x: b.x + BEAST_SPACING + 50, y: b.y, angle: 0, heroIdx: 5 });
  w.mechs.push(c);
  near(predictKnockback(w, b, a, 200, 190).x, c.x - BEAST_SPACING);
  assert.ok(queuePulseKnockback(b, a, 200, 190, a.id, w));
  c.x -= 27;
  advancePulseKnockback(b, .24, w.mechs, w.structures, w);
  near(c.x - b.x, BEAST_SPACING);
  const before = b.hp;
  w.decoys.push({ x: b.x - 21, y: b.y, owner: a.id, team: a.team, body: [], life: 1 });
  resolveMechCollision(w, b);
  assert.ok(b.hp < before);
  clearGround(w);
});

test('ten bodies resolving at a blocked corner do not jitter, cross the rim or get trapped in a tower', () => {
  const w = { obstacles: [{ x1: 94, x2: 380, y1: 79, y2: 79, r: 36 }], structures: [{ x: 55, y: 186, r: 51 }],
    mechs: Array.from({ length: 10 }, (_, i) => ({ id: i, team: i % 2, x: 23, y: 23, angle: 0 })) };
  for (const m of w.mechs) fitToArena(w, m);
  clearGround(w);
  const first = w.mechs.map(m => [m.x, m.y]);
  for (const m of w.mechs) {
    assert.ok(m.x >= HEAD_R + 6 && m.y >= HEAD_R + 6);
    assert.ok(distance(m, w.structures[0]) >= w.structures[0].r + HEAD_R - .001);
    settleFooting(w, m);
  }
  assert.deepEqual(w.mechs.map(m => [m.x, m.y]), first);
});

test('rounding at two contacts stays within a pixel for either team and either roster order', () => {
  for (const side of [0, 1]) for (const reverse of [false, true]) {
    const { a, b, w, sign } = duel('frost', side, BEAST_SPACING - .3);
    const c = { x: a.x, y: a.y + sign * (BEAST_SPACING - .3) };
    w.mechs.push(c);
    if (reverse) w.mechs.reverse();
    const start = { x: a.x, y: a.y };
    const fixed = [b.x, b.y, c.x, c.y];
    for (let frame = 0; frame < 20; frame++) {
      settleFooting(w, a);
      clearGround(w);
      assert.ok(distance(a, start) < .46);
      assert.deepEqual([b.x, b.y, c.x, c.y], fixed);
    }
  }
});

test('a long local prediction step cannot skip across a grounded opponent', () => {
  const { a, b, w } = duel('frost');
  const next = { x: b.x + 240, y: a.y };
  slideStride(w, a, a.x, a.y, next);
  near(next.x, b.x - BEAST_SPACING);
});

test('a leap behind the defender previews a push through the vacated takeoff point on both sides', () => {
  for (const side of [0, 1]) {
    const { a, b, w, sign, angle, cast } = duel('pulse', side, 100);
    const sk = a.skin.skills[1], spec = getSkillAimSpec(a, 1, w);
    const end = dashEnd(w, a, angle, sk.dashDist, sk, true);
    const { pushes } = impactPreview(w, a, sk, spec, end);
    assert.equal(pushes.length, 1);
    const { dest } = pushes[0];
    assert.ok((dest.x - a.x) * sign < BEAST_SPACING);
    cast(1);
    for (let i = 0; i < 47; i++) w.simulate(1 / 60);
    near(b.x, dest.x);
    near(b.y, dest.y);
    clearGround(w);
  }
});

test('the winning leap still settles onto a free spot in the final frame', () => {
  const { a, b, w, cast } = duel('pulse', 0, 185);
  b.team = a.team;
  const jade = { id: 'red-base', hp: 1, maxHp: 500, team: 1, x: b.x + 165, y: b.y,
    kind: 'base', name: '木禾', r: 65, combatDelay: 10, attackCd: 5 };
  w.structures.push(jade);
  const { x, y } = b;
  cast(1);
  for (let i = 0; i < 30 && w.state === 'playing'; i++) w.simulate(1 / 60);
  assert.ok(jade.destroyed);
  assert.equal(w.state, 'gameover');
  assert.ok(holdsGround(a));
  clearGround(w);
  near(distance(a, b), BEAST_SPACING);
  assert.deepEqual([b.x, b.y], [x, y]);
});

test('two tangent defenders give the same first contact on either half of the map', () => {
  for (const team of [0, 1]) for (const drift of [-1e-12, 0, 1e-12]) {
    const { w, a, b, sign } = duel('coil', team);
    const reach = Math.sqrt(BEAST_SPACING ** 2 - 48 ** 2);
    Object.assign(b, { x: a.x + reach * sign, y: a.y + 48 * sign });
    w.mechs.push({ x: b.x + drift, y: a.y - 48 * sign, team: b.team });
    const end = { x: a.x + sign * 5, y: a.y };
    assert.equal(stopAtBody(w, a, a.x, a.y, end), b);
    near(end.x, a.x);
    near(end.y, a.y);
  }
});
