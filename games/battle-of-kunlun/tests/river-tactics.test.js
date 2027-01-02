import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_KITS, HERO_ROSTER, riverPoint, riverWidth } from '../js/core/constants.js';
import { planArt } from '../js/core/art-targets.js';
import { forecastLevel, updateMatchWeather } from '../js/core/river-weather.js';
import { isOnWater, riverUnderfoot } from '../js/core/water-surface.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { SimulationWorld } from '../js/engine/world.js';
import { breakFooting, fedByWater, settleRiverbed, surveyDams } from '../js/engine/sediment.js';
import { planCrossing } from '../js/engine/crossings.js';
import { riverOrder } from '../js/engine/river-tactics.js';
import { fieldAim } from '../js/engine/field-aim.js';

const idx = skill => HERO_ROSTER.findIndex(h => h.skill === skill);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const direction = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const shore = (u, team) => riverPoint(u, (team ? -1 : 1) * (riverWidth(u) + 43));

// Keep the ordinary cooldown, vision, collision and decision path. The
// second seat stays at home, so no opponent needs to bait a river shot.
function game(skill, team = 0, time = 89) {
  const w = new SimulationWorld();
  const change = skill === 'stone' ? 'frost' : 'blaze';
  const foe = w.startSolo({ heroIdx: idx(change), team: 1 - team, rosterSeed: 42, assist: false });
  const u = team ? 640 : -640, foot = shore(u, team);
  const me = w._createBot(foot.x, foot.y, idx(skill), team);
  Object.assign(w, { _stepPendingSpawns() {}, mechs: [foe, me], state: 'playing', simTime: time,
    weather: updateMatchWeather({}, time), minions: [], neutrals: [], nextWave: Infinity });
  const angle = direction(foot, riverPoint(u));
  Object.assign(me, { angle, targetAngle: angle, spawnProtectTimer: 0,
    skillCooldowns: [0, 0, 0], abilityCooldown: 0 });
  function dam(u, broken = false) {
    const anchor = { ...riverPoint(u), artId: 'sandbar', kind: 'bank', radius: 80, delay: 0, life: 60, team: -1 };
    w.zones.push(anchor);
    const stones = [-92, 0, 92].map(d => riverPoint(u, d));
    assert.ok(settleRiverbed(w, { caster: me, crossing: { anchor, stones } }));
    w.zones = w.zones.filter(z => z.life > 0);
    if (broken) assert.ok(breakFooting(w, stones[1]));
    return stones;
  }
  function wait(seconds) {
    for (let i = 0; i < Math.ceil(seconds * 30); i++) w.simulate(1 / 30);
  }
  return { w, me, foe, u, dam, wait, read: () => w.ai.decideForMech(w, me) };
}

for (const team of [0, 1]) {
  test('a builder mends a visible joint and regains the second reach, team ' + team, () => {
    const { w, u, dam, wait, read } = game('stone', team);
    dam(-u);
    dam(u, true);
    assert.notEqual(w.dryBanks, 3);
    const plan = read();
    assert.equal(plan.target?.intent, 'mend');
    assert.ok(plan.skill1 && plan.skillDistance1 > 0);
    wait(.6);
    assert.equal(w.dryBanks, 3);
    assert.equal(w.zones.filter(z => z.artId === 'causeway').length, 6);
    assert.notEqual(read().target?.kind, 'river');
  });

  for (const skill of ['pulse', 'flood']) {
    test(skill + ' restores water without a target using a real cast, team ' + team, () => {
      const { w, me, u, dam, wait, read } = game(skill, team);
      dam(-u);
      dam(u);
      assert.equal(w.dryBanks, 3);
      const plan = read();
      assert.equal(plan.target.intent, 'open');
      if (skill === 'pulse') assert.ok(plan.skill2 && !plan.skill1);
      else assert.ok(plan.phase);
      wait(2);
      assert.equal(w.dryBanks, team ? 1 : 2);
      assert.ok(w.zones.some(z => z.artId === 'breach'));
      if (skill === 'pulse') assert.ok(me.skillCooldowns[0] > 0 && me.skillCooldowns[1] > 0);
      else assert.ok(me.skillCooldowns[2] > 0);
    });
  }
}

test('a known dry reach alone gives no hidden position or shot, even with a host view', () => {
  const { w, me, dam, u, read } = game('flood');
  dam(u);
  w.hasSight = () => false;
  const order = () => riverOrder(w, me, {}, null, Infinity, null, false);
  const first = order();
  assert.equal(first?.intent, 'scout');
  for (const z of w.zones) { z.x -= 323; z.y -= 323; }
  assert.deepEqual(order(), first);
  assert.ok(!read().phase);
  w.weather = updateMatchWeather({}, w.simTime = 47);
  surveyDams(w);
  assert.equal(w.dryBanks, 0);
  assert.equal(order(), undefined);
});

test('a scout can survey the other reach via a safe portal, never by a blind cross-map march', () => {
  for (const team of [0, 1]) {
    const { w, me, u, dam } = game('pulse', team);
    const entry = w.portals[team];
    Object.assign(me, { x: entry.x, y: entry.y });
    dam(-u);
    w.hasSight = () => false;
    const order = () => riverOrder(w, me, {}, null, Infinity, null, false);
    const task = order();
    assert.equal(task?.intent, 'scout');
    assert.ok(task.dist > 1350);
    assert.equal(planCrossing(w, me, task)?.portal, entry.id);
    entry.cd = 5;
    assert.equal(order(), undefined);
    entry.cd = 0;
    w.groundMarks = [{ ...w.portals[1 - team], radius: 120, team: 1 - team }];
    w.hasSight = (_, point) => point === w.groundMarks[0];
    assert.equal(order(), undefined);
  }
});

test('no detour for a friendly water team, an incoming tide, an order, a threatened gate or a low pilot', () => {
  const { w, me, foe, read, u, dam } = game('stone');
  const plan = read();
  assert.equal(plan.target?.intent, 'lay');
  assert.ok(plan.skill1);
  const goal = { kind: 'siege_turret' };
  const consider = () => riverOrder(w, me, {}, goal, Infinity, null, false);
  assert.equal(riverOrder(w, me, {}, goal, Infinity, { underAttackCd: 1 }, false), undefined);
  assert.equal(riverOrder(w, me, {}, { kind: 'defend_base' }, Infinity, null, false), undefined);
  assert.equal(riverOrder(w, me, {}, goal, 218, null, false), undefined);
  w.teamSignals[me.team] = { kind: 'retreat', units: [me.id], x: me.x, y: me.y, expires: w.simTime + 3 };
  assert.notEqual(read().target?.kind, 'river');
  me.hp = 12;
  assert.equal(consider(), undefined);
  me.hp = me.maxHp;
  w.weather = updateMatchWeather({}, w.simTime = 23);
  dam(u, true);
  assert.equal(consider(), undefined);
  w.weather = updateMatchWeather({}, w.simTime = 92);
  foe.team = me.team;
  assert.equal(consider(), undefined);
});

test('the tide used on a route follows the actual simulation clock through both weather cycles', () => {
  for (const second of [0, 24.5998, 35.51, 78.72, 126.999, 128, 196.95, 210.28, 280.6, 338.271, 409]) {
    assert.equal(forecastLevel(second), updateMatchWeather({}, second).level);
  }
});

test('the second stone buys a safe approach while it settles, never a forced wait under attack', () => {
  const { w, me, dam, u, read, wait } = game('stone', 1, 356);
  // Approach the north-west crossing after a trip from the south-east.
  Object.assign(me, { x: 1514, y: 1172 });
  const spot = riverPoint(-640);
  me.lastRiverStone = { ...spot };
  dam(u);
  const angle = direction(me, spot);
  assert.ok(activateHeroSkill(w, me, 0, angle, distance(me, spot)));
  wait(.8);
  const plan = read();
  assert.equal(plan.target?.intent, 'stage');
  assert.ok(!plan.phase && !plan.skill1);
  const wave = { kind: 'clear_wave', inPosition: true };
  assert.equal(riverOrder(w, me, {}, wave, 510, null, true), undefined);
  assert.equal(riverOrder(w, me, {}, null, 300, null, false), undefined);
  wait(14);
  assert.equal(w.dryBanks, 3);
});

test('the builder can close both reaches without an enemy standing on the crossing', () => {
  const { w, me, dam, read, wait, u } = game('stone', 0, 78);
  dam(-u);
  const plan = read();
  assert.equal(plan.target.intent, 'lay');
  assert.ok(plan.skill1);
  const casts = new Set();
  for (let i = 0; i < 24 * 30 && w.dryBanks !== 3; i++) {
    wait(1 / 30);
    for (const z of w.zones) if (z.caster === me && z.artId === 'stone_q') casts.add(z);
  }
  assert.equal(w.dryBanks, 3);
  assert.ok(me.skillCooldowns[2] > 0);
  assert.equal(w.zones.filter(z => z.artId === 'causeway').length, 6);
  const onAnchor = [...casts].filter(p => distance(p, riverPoint(u)) < 110);
  assert.equal(onAnchor.length, 2, 'a redundant third stone would remove the anchor during the windup');
});

test('an oblique landing still uses the bar when a direct line is too long across a bend', () => {
  const { w, me, dam, wait, read } = game('stone', 1, 118);
  Object.assign(me, { x: 3275, y: 2980 });
  const bar = { x: 3157, y: 3029, artId: 'sandbar', kind: 'bank', radius: 80, life: 75, delay: 0, team: -1 };
  w.zones.push(bar);
  dam(-640);
  assert.equal(planArt(w, me, 2, direction(me, bar), true).crossing, null);
  const plan = read();
  assert.ok(plan.phase);
  assert.equal(planArt(w, me, 2, plan.ultAim, true).crossing?.anchor, bar);
  wait(11);
  assert.equal(w.dryBanks, 3);
});

test('a pilot keeping friendly water can turn a wave along the bank while still hitting the target', () => {
  const { w, u, me } = game('stone');
  w.mechs.push(w._createBot(200, 3280, idx('venom'), me.team),
    w._createBot(300, 3280, idx('flood'), me.team));
  const bar = { ...riverPoint(u), artId: 'sandbar', radius: 80, life: 70, kind: 'bank', delay: 0, team: -1 };
  w.zones.push(bar);
  const angle = direction(me, bar);
  const first = planArt(w, me, 2, angle, true);
  assert.ok(first.crossing);
  const foe = { ...first.points[0], hpPct: .6 };
  me.abilityWindup = .025;
  const plan = { phase: false, ultAim: angle };
  fieldAim(w, me, foe, { enemies: [foe] }, plan);
  const next = planArt(w, me, 2, plan.ultAim, true);
  assert.equal(next.crossing, null);
  assert.ok(next.points.some(p => distance(foe, p) < next.sk.radius));
});

// Move in parallel to the shore. The unadjusted spell would hit, but
// would leave neither a wet hollow nor scorched ground on this bank.
for (const skill of ['venom', 'drought']) {
  test(skill + ' finds an adjacent source without losing a hit', () => {
    const { w, me, foe } = game(skill, 0, 10);
    w.obstacles = [];
    const side = riverWidth(640) + (skill === 'venom' ? 150 : 105);
    Object.assign(foe, riverPoint(640, side), { spawnProtectTimer: 0, hpPct: 1 });
    Object.assign(me, { x: foe.x + 163, y: foe.y + 163 });
    const q = skill === 'venom', slot = q ? 0 : 2;
    const angle = direction(me, foe);
    const plan = q ? { skill1: true, skillAim1: angle } : { phase: true, ultAim: angle };
    const wet = p => q ? fedByWater(w, p, me.team) : isOnWater(w, p, null, me.team);
    assert.ok(!wet(foe));
    const old = w.hasSight;
    w.hasSight = (_, p) => p === foe;
    fieldAim(w, me, foe, { enemies: [foe] }, plan);
    assert.equal(plan.skillDistance1 ?? plan.ultDistance, undefined);
    w.hasSight = old;
    fieldAim(w, me, foe, { enemies: [foe] }, plan);
    const aim = q ? plan.skillAim1 : plan.ultAim, d = q ? plan.skillDistance1 : plan.ultDistance;
    assert.ok(d > 0);
    const cast = planArt(w, me, slot, aim, true, d);
    assert.ok(wet(cast.points[0]));
    assert.ok(distance(cast.points[0], foe) < cast.sk.radius);
    assert.ok(activateHeroSkill(w, me, slot, aim, d));
    const hp = foe.hp;
    for (let i = 0; i < 180; i++) stepBeastSkills(w, 1 / 30);
    assert.ok(foe.hp < hp);
    assert.ok(w.zones.some(z => z.artId === (q ? 'backwater' : 'parched')));
  });
}

test('a current branches to reach a dry ally but never loses its target or feeds a dry caster', () => {
  const { w, me, foe } = game('frost', 0, 10);
  w.obstacles = [];
  Object.assign(me, { x: 835, y: 2220 });
  Object.assign(foe, { x: 1115, y: me.y, dist: 280, hpPct: 1 });
  const ally = { x: 1205, y: me.y + 80, dist: 380 };
  assert.ok(!riverUnderfoot(w, ally));
  const choose = skill => {
    ally.heroIdx = idx(skill);
    const plan = { skill1: true, skillAim1: 0 };
    fieldAim(w, me, foe, { enemies: [foe], allies: [ally] }, plan);
    return plan.skillAim1;
  };
  assert.equal(choose('blaze'), 0);
  const angle = choose('barrage');
  assert.ok(angle > 0);
  const miss = p => Math.abs((p.y - me.y) * Math.cos(angle) - (p.x - me.x) * Math.sin(angle));
  assert.ok(miss(foe) < HERO_KITS.frost[0].radius && miss(ally) < HERO_KITS.frost[0].radius);
});

for (const skill of ['drought', 'flood']) {
  test(skill + ' centres a counter on an old patch without giving up the opponent', () => {
    const { w, me, foe } = game(skill, 0, 10);
    const spring = skill === 'flood';
    w.obstacles = [];
    Object.assign(me, { x: 835, y: 2220 });
    Object.assign(foe, { x: 1085, y: 2220, hpPct: 1, spawnProtectTimer: 0 });
    const bed = { x: spring ? 960 : 1060, y: 2410, artId: spring ? 'parched' : 'backwater',
      team: -1, delay: 0, kind: spring ? 'dry' : 'flood', radius: 145, life: 34 };
    w.zones.push(bed);
    const plan = { skill2: true, skillAim2: 0 };
    const initial = planArt(w, me, 1, 0, true);
    assert.ok(distance(initial.points[0], bed) > initial.sk.radius);
    fieldAim(w, me, foe, { enemies: [foe], allies: [] }, plan);
    const cast = planArt(w, me, 1, plan.skillAim2, true, plan.skillDistance2);
    assert.ok(distance(cast.points[0], bed) < cast.sk.radius);
    assert.ok(distance(cast.points[0], foe) < cast.sk.radius);
    if (spring) assert.ok(cast.points[0].x < foe.x - 75);
    const hp = foe.hp;
    assert.ok(activateHeroSkill(w, me, 1, plan.skillAim2, plan.skillDistance2));
    for (let i = 0; i < 16; i++) stepBeastSkills(w, 1 / 30);
    assert.ok(foe.hp < hp);
    assert.ok(!w.zones.includes(bed) || bed.life <= 0);
  });
}
