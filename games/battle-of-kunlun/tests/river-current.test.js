import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_TURRETS, ARENA_BUSHES, HERO_ROSTER, HEAD_R, WORLD_W, WORLD_H, isInRiver,
  bedHeight, groundHeight, riverWidth, RIVER_STEPS } from '../js/core/constants.js';
import { fieldMix } from '../js/audio/valley-sound.js';
import { WATERCOURSES, flowingLength } from '../js/core/river-current.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { currentStride, isOnWater } from '../js/core/water-surface.js';
import { dashEnd, hasWaterPath, predictKnockback, teamPoint } from '../js/core/valley.js';
import { lineBlockedByWalls } from '../js/core/math.js';
import { acrossPass, MOUNTAIN_PASSES, passSide, passObstacles, mirrorPasses, setOpenPasses } from '../js/core/mountain-passes.js';
import { kindle } from '../js/core/world-reactions.js';
import { stubbleAt } from '../js/core/reeds.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { advancePulseKnockback, queuePulseKnockback, stepMechTurnAndMove } from '../js/engine/unit.js';
import { createThreatScratch, collectLocalThreats } from '../js/engine/ai-perception.js';
import { pressureAngle } from '../js/engine/ai-skills.js';
import { pickBestAngle } from '../js/engine/ai-steering.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { changeTraveller, visitSite, visitWeather } from '../js/engine/roaming.js';
import { advanceFieldImpulse, pushBody } from '../js/engine/impulse.js';
import { SimulationWorld } from '../js/engine/world.js';
import { observedField } from '../js/render/scouting.js';
import { GuestSyncState } from '../js/net/guest-sync.js';

const at = t => updateMatchWeather({}, t);
const hero = skill => HERO_ROSTER.findIndex(h => h.skill === skill);
const tips = WATERCOURSES.filter(c => c.bit);
const arms = WATERCOURSES.filter(c => !c.bit && !c.main);

test('four wet bends stay outside gate fire, four shorter outlets cross a seam and only these run under a gun', () => {
  assert.equal(arms.length, 4);
  assert.equal(tips.length, 4);
  for (const c of WATERCOURSES) {
    const w = { weather: at(45), openPasses: c.bit || 0 };
    let underFire = false;
    for (const s of c.segments) {
      const end = { x: s.x + s.dx * s.length, y: s.y + s.dy * s.length };
      assert.ok(!lineBlockedByWalls(s.x, s.y, end.x, end.y, passObstacles(w.openPasses), c.radius));
      for (let d = 0; d < s.length; d += 8) {
        const p = { x: s.x + s.dx * d, y: s.y + s.dy * d };
        assert.ok(isOnWater(w, p));
        if (c.main) for (const side of [-1, 1]) {
          assert.ok(isInRiver(p.x + s.dy * c.radius * side, p.y - s.dx * c.radius * side));
        }
        for (const g of ARENA_TURRETS) {
          const gap = Math.hypot(g.x - p.x, g.y - p.y) - g.attackRange;
          if (!c.bit) assert.ok(gap > c.radius + HEAD_R);
          if (gap < 0) underFire = true;
        }
        const twin = { weather: w.weather, openPasses: mirrorPasses(w.openPasses) };
        const other = teamPoint(p.x, p.y, 1);
        const speed = currentStride(w, p, s.dx, s.dy);
        assert.ok(speed > 1.25);
        assert.ok(Math.abs(currentStride(twin, other, -s.dx, -s.dy) - speed) < 1e-6);
      }
    }
    assert.equal(underFire, !!c.bit);
  }
});

test('both rivers have narrow, loud drops, slack shoulders and a slower broad pool', () => {
  const w = { weather: at(45), zones: [] };
  const races = WATERCOURSES.filter(c => c.main);
  const top = (c, faster) => c.segments.reduce((a, b) => (a.pace > b.pace) === faster ? a : b);
  const atStep = (s, across = 0) => ({
    x: s.x + s.length * s.dx * .5 - s.dy * across,
    y: s.y + s.length * s.dy * .5 + s.dx * across,
  });
  const speed = (s, p = atStep(s)) => currentStride(w, p, s.dx, s.dy);
  assert.equal(races.length, RIVER_STEPS.length * 2);
  for (const c of races) {
    const drop = top(c, true);
    assert.ok(drop.drop > .75 && speed(drop) > 1.33);
    const near = atStep(drop, drop.width * .84);
    const far = atStep(drop, drop.width + 8);
    assert.ok(isOnWater(w, near) && isOnWater(w, far));
    assert.ok(speed(drop, near) > 1 && speed(drop, near) < speed(drop));
    assert.equal(speed(drop, far), 1);
    const p = atStep(drop);
    w.zones.push({ kind: 'bank', ...p, radius: 42, delay: 0, life: 4 });
    assert.equal(speed(drop, p), 1);
    w.zones.length = 0;
    const peak = speed(drop);
    w.weather = at(48);
    assert.ok(speed(drop) < peak && speed(drop) > 1.1);
    w.weather = at(45);
    if (c.length < 500) continue;
    const pool = top(c, false);
    assert.ok(pool.width > drop.width && speed(pool) + .07 < speed(drop));
    assert.ok(fieldMix(w, atStep(drop)).river > fieldMix(w, atStep(pool)).river);
  }
  for (const u of RIVER_STEPS) {
    assert.ok(bedHeight(u + 100) > bedHeight(u - 100) + 25);
    assert.ok(riverWidth(u) < riverWidth(975) * .6);
  }
  assert.ok(groundHeight(327, 3093) > groundHeight(838, 1835) + 120);
});

test('the same breach transmits water and thunder in either direction until a bank, repair or ebb', () => {
  const w = { weather: at(45), zones: [] };
  for (const c of tips) {
    const a = c.points[2], b = c.points.at(-2);
    setOpenPasses(w, 0);
    assert.ok(!isOnWater(w, b));
    setOpenPasses(w, c.bit);
    assert.ok(hasWaterPath(w, a, b) && hasWaterPath(w, b, a));
    assert.ok(tips.every(t => t === c || !isOnWater(w, t.points.at(-1))));
    const s = c.segments[2];
    for (const kind of ['bank', 'dry']) {
      w.zones.push({ ...s, kind, radius: 32, life: 4, delay: 0 });
      assert.ok(!hasWaterPath(w, a, b));
      assert.equal(currentStride(w, s, s.dx, s.dy), 1);
      w.zones.pop();
    }
    w.weather = at(64);
    assert.ok(currentStride(w, s, -s.dx, -s.dy) > 1.2);
    assert.equal(currentStride(w, s, s.dx, s.dy), 1);
    w.weather = at(96);
    assert.ok(!isOnWater(w, b));
    w.weather = at(45);
    setOpenPasses(w, 0);
    assert.ok(!isOnWater(w, b));
  }
});

test('before water reaches a fork the lip stays dry, even with the ridge already broken', () => {
  for (const fork of tips) {
    const early = { weather: at(23), openPasses: fork.bit };
    assert.ok(flowingLength(arms[0], early.weather) > 0);
    assert.equal(flowingLength(fork, early.weather, fork.bit), 0);
    assert.ok(!isOnWater(early, fork.points[1]));
  }
});

test('both views can open a flooded passage in Qingqiu, then close it after the rain without closing the bend', () => {
  for (const team of [0, 1]) {
    const w = createPracticeWorld({ scene: 'roam', team, heroIdx: hero('flood'), coreMod: 0 });
    visitSite(w, 'jade');
    visitWeather(w, 'storm', true);
    const lip = tips[team].points.at(-1), bend = arms[team].points.at(-1);
    assert.ok(!isOnWater(w, lip) && isOnWater(w, bend));
    assert.ok(castPracticeSkill(w, 2));
    for (let i = 0; i < 260; i++) w.advanceFrame(1 / 60);
    assert.ok(isOnWater(w, lip) && w.openPasses === tips[team].bit);
    visitWeather(w, 'break', true);
    assert.ok(changeTraveller(w, hero('stone')));
    assert.ok(castPracticeSkill(w, 0));
    for (let i = 0; i < 50; i++) w.advanceFrame(1 / 60);
    assert.ok(!isOnWater(w, lip) && isOnWater(w, bend));
  }
});

test('the current follows steps only and both sides of a network predict the same step', () => {
  const w = new SimulationWorld();
  const u = w.startSolo({ heroIdx: 6, team: 0 });
  w.weather = at(45);
  for (const c of WATERCOURSES) {
    const a = c.segments[2];
    const angle = Math.atan2(a.dy, a.dx);
    setOpenPasses(w, c.bit || 0);
    Object.assign(u, { x: a.x + 20 * a.dx, y: a.y + 20 * a.dy, angle, targetAngle: angle, moveThrottle: 1 });
    const { x, y } = u;
    const step = throttle => stepMechTurnAndMove(u, .06, w.getBaseSpeedPx(), undefined, angle, throttle, null, w);
    step(0);
    assert.deepEqual([u.x, u.y], [x, y]);
    for (const key of ['dashTimer', 'pulsePushTime', 'pushTime']) {
      assert.equal(currentStride(w, { x, y, [key]: 1 }, a.dx, a.dy), 1);
    }
    const sync = new GuestSyncState();
    for (let j = 0; j < 2; j++) sync.stepGuestPrediction(w, .06, x, y, angle);
    Object.assign(u, { x, y });
    step(1);
    assert.ok(Math.hypot(u.x - x, u.y - y) > w.getBaseSpeedPx() * .073);
    assert.ok(Math.hypot(u.x - sync.pred.x, u.y - sync.pred.y) < .01);
  }
});

test('a gust crosses the exposed gap in each pair of reeds but a flood wets only the lower clump', () => {
  for (const time of [11, 220]) for (let i = 0; i < 4; i++) {
    const w = new SimulationWorld();
    w.startSolo({ team: 0, heroIdx: 6 });
    w.weather = at(time);
    const a = ARENA_BUSHES[2 + i], b = ARENA_BUSHES[16 + i];
    assert.ok(Math.hypot(b.x - a.x, b.y - a.y) > a.r + b.r + 2 * HEAD_R);
    kindle(w, { x: a.x, y: a.y, r: 45 });
    for (let j = 0; j < 101; j++) {
      w.simTime += 1 / 60;
      stepBeastSkills(w, 1 / 60);
    }
    assert.ok(stubbleAt(w, b), time + ' / ' + b.id);
    w.weather = at(45);
    assert.ok(isOnWater(w, b) && !isOnWater(w, a));
  }
});

test('a bot can lean into a faster bend, but not into fire, across a visible dam or by reading hidden ground', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const u = w.startSolo({ heroIdx: 6, team });
    Object.assign(u, teamPoint(514, 1341, team));
    w.mechs = [u];
    w.weather = at(45);
    const desired = team ? 0 : Math.PI;
    const threats = createThreatScratch();
    const collect = () => collectLocalThreats(threats, w, u, u.x, u.y, 420);
    const angle = ride => {
      threats.ride = ride;
      return pickBestAngle(u.x, u.y, desired, desired, WORLD_W, WORLD_H, false, threats, [], {}, 16).angle;
    };
    collect();
    const direct = angle(false), turn = angle(true);
    assert.ok(Math.cos(turn - direct) < .99);
    const end = { x: u.x + 195 * Math.cos(turn), y: u.y + 195 * Math.sin(turn) };
    assert.ok(currentStride(w, end, Math.cos(turn), Math.sin(turn)) > 1.2);
    threats.mineZones.push({ ...end, r: 25 });
    assert.notEqual(angle(true), turn);
    w.zones.push({ ...end, kind: 'bank', radius: 62, delay: 0, life: 3 });
    w.hasSight = () => true;
    collect();
    assert.equal(angle(true), direct);
    w.hasSight = () => false;
    collect();
    assert.equal(angle(true), turn);
  }
});

test('water at the wall lets a square body impact breach the actual seam, even if the acting unit is neutral', () => {
  for (const pass of MOUNTAIN_PASSES.slice(0, 4)) {
    for (const mode of ['hero', 'minion', 'animal', 'dry', 'spent', 'graze', 'sealed', 'hidden']) {
      const w = new SimulationWorld();
      const u = w.startSolo({ heroIdx: 6, team: pass.slot & 1 });
      w.weather = at(mode === 'dry' ? 5 : 45);
      const field = mode === 'minion' || mode === 'animal';
      const body = field ? { kind: mode, alive: true, r: mode === 'minion' ? 14 : 27 } : u;
      w.mechs = field ? [] : [u];
      w.minions = mode === 'minion' ? [body] : [];
      w.neutrals = mode === 'animal' ? [body] : [];
      const side = Math.sign(passSide(pass, tips[pass.slot].points[0]));
      const start = mode === 'graze' ? 75 : 113;
      const origin = acrossPass(pass, side * (start + 36), mode === 'graze' ? -98 : 0);
      Object.assign(body, acrossPass(pass, side * start), { spawnProtectTimer: 0 });
      const power = mode === 'spent' ? 46 : 154;
      w.hasSight = () => mode !== 'hidden';
      const before = predictKnockback(w, body, origin, power, 220, u.team);
      const breaks = !['dry', 'spent', 'graze', 'sealed'].includes(mode);
      assert.equal(before.breach?.bit, (breaks && mode !== 'hidden') || mode === 'sealed' ? pass.bit : undefined, mode);
      assert.equal(w.openPasses, 0);
      if (field) assert.ok(pushBody(w, body, origin, power, 220));
      else assert.ok(queuePulseKnockback(body, origin, power, 220, null, w));
      if (mode === 'sealed') w.zones.push({ ...pass, kind: 'bank', radius: 73, life: 2, delay: 0 });
      if (field) advanceFieldImpulse(w, body, .25, (_, b, dx, dy) => { b.x += dx; b.y += dy; });
      else advancePulseKnockback(body, .25, w.mechs, w.structures, w);
      assert.equal(w.openPasses, breaks ? pass.bit : 0, mode + ' ' + pass.slot);
    }
  }
});

test('neither a hidden spring, distant stream nor concealed caster can change the wet-wall preview', () => {
  for (const pass of MOUNTAIN_PASSES.slice(0, 4)) {
    const viewer = pass.slot & 1;
    const side = Math.sign(passSide(pass, tips[pass.slot].points[0]));
    const body = { ...acrossPass(pass, side * 113), team: 1 - viewer, alive: true, kind: 'minion', r: 14 };
    const source = acrossPass(pass, side * 149);
    const pool = acrossPass(pass, side * 54);
    let visible = false;
    const w = { weather: at(5), obstacles: passObstacles(0), openPasses: 0, structures: [],
      mechs: [], neutrals: [], minions: [body], zones: [], streams: [],
      hasSight: (_, p) => visible || p === body || p.wall === pass.wall,
      isMechStealthedFrom: () => !visible };
    const forecast = () => predictKnockback(w, body, source, 154, 220, viewer);
    for (const kind of ['zones', 'streams', 'mechs']) {
      const emitter = kind === 'mechs' ? { ...acrossPass(pass, side * 54, 74), team: body.team, frostTimer: 1 }
        : kind === 'zones' ? { ...pool, team: -1, kind: 'marsh', delay: 0, life: 1, radius: 36 }
        : { x1: pool.x - 5, y1: pool.y, x2: pool.x + 5, y2: pool.y, life: 1, radius: 36 };
      const dry = forecast();
      w[kind].push(emitter);
      assert.ok(isOnWater(w, pool));
      assert.equal(observedField(w, viewer)[kind].length, 0);
      const unseen = forecast();
      assert.equal(unseen.breach, null);
      assert.equal(unseen.force, dry.force);
      visible = true;
      assert.equal(observedField(w, viewer)[kind].length, 1);
      assert.equal(forecast().breach, pass, kind);
      visible = false;
      w[kind].length = 0;
    }
  }
});

test('when two blows hit stone, a bot can open the seam to bring a teammate into the fight', () => {
  for (const pass of MOUNTAIN_PASSES.slice(0, 4)) {
    const team = pass.slot & 1;
    const w = new SimulationWorld();
    const self = w.startSolo({ heroIdx: 6, team });
    const foe = w.mechs.find(m => m.team !== team);
    const friend = w.mechs.find(m => m !== self && m.team === team);
    w.mechs = [self, foe, friend];
    w.weather = at(45);
    const side = Math.sign(passSide(pass, tips[pass.slot].points[0]));
    for (const m of w.mechs) Object.assign(m, { spawnProtectTimer: 0, graceTimer: 0 });
    Object.assign(self, acrossPass(pass, side * 213, 126));
    Object.assign(foe, acrossPass(pass, side * 113));
    Object.assign(friend, acrossPass(pass, -side * 165));
    const sk = { impact: true, push: 148, dashDist: 208, radius: 159, aim: 'dash' };
    const aim = Math.atan2(foe.y - self.y, foe.x - self.x);
    const choose = () => pressureAngle(w, self, foe, { nests: [] }, sk, aim, 108);
    const choice = choose();
    assert.ok(choice, 'call in ally ' + pass.slot);
    const origin = dashEnd(w, self, choice.angle, choice.distance, sk, true);
    assert.equal(predictKnockback(w, foe, origin, sk.push, sk.radius, team, self).breach, pass);
    friend.recallTimer = 1;
    assert.ok(!choose());
    friend.recallTimer = 0;
    w.hasSight = (_, unit) => unit === foe;
    assert.ok(!choose());
  }
});
