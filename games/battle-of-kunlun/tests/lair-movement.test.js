import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationWorld } from '../js/engine/world.js';
import { currentBasicAttack } from '../js/core/constants.js';
import { isOnWater } from '../js/core/water-surface.js';
import { campGround, WILD_STRIKES } from '../js/core/wild-strike.js';
import { wildFootprint } from '../js/engine/wild-hunt.js';
import { shoreRoute } from '../js/engine/shore-tactics.js';

function hunt(team, kind, heroIdx = 3, distance = 105) {
  const world = new SimulationWorld();
  const hero = world.startSolo({ team, heroIdx, coreMod: 0, rosterSeed: 991, aiEnabled: true });
  const sites = world.neutrals.filter(c => c.kind === kind);
  const camp = team ? sites[0] : sites.at(-1);
  const sign = team ? -1 : 1;
  const angle = team ? 0 : Math.PI;
  Object.assign(hero, {
    x: camp.x + distance * sign, y: camp.y, angle, targetAngle: angle,
    body: [], spawnProtectTimer: 0, moveThrottle: 0, combatDelay: 8,
  });
  hero.skillCooldowns.fill(80);
  Object.assign(camp, { hp: camp.maxHp, alive: true, respawnTimer: 0, aggroTargetId: hero.id });
  Object.assign(world, { mechs: [hero], neutrals: [camp], nextWave: Infinity, minions: [], simTime: 85 });
  const plan = () => world.ai.decideForMech(world, hero);
  const gap = () => Math.hypot(hero.x - camp.x, hero.y - camp.y);
  return { world, camp, hero, plan, gap };
}

const bosses = ['tyrant', 'overlord'];

test('bite, sweep and tail stop at their own reach, with no early read of a shock', () => {
  for (const team of [0, 1]) for (const kind of bosses) for (const idx of [17, 3, 16]) {
    const { hero, camp, plan, gap } = hunt(team, kind, idx);
    const first = plan();
    assert.equal(first.target.campObj, camp);
    assert.equal(first.target.inPosition, false);
    Object.assign(hero, { x: first.target.x, y: first.target.y });
    const before = plan();
    assert.ok(gap() > 105 && gap() < currentBasicAttack(hero).range + camp.r);
    assert.ok(before.attack);
    assert.equal(before.throttle, 0);

    camp.aoeWindup = camp.aoeWindupDur || .85;
    assert.equal(plan().throttle, 0);
    camp.aoeWindup -= .2;
    const dodge = plan();
    assert.equal(dodge.target.campObj, camp);
    assert.ok(dodge.attack && dodge.throttle > 0);
    assert.ok(Math.hypot(dodge.target.x - camp.x, dodge.target.y - camp.y) > camp.aoeRadius);
    assert.ok(Math.cos(dodge.attackAim - dodge.angle) < 0);
  }
});

test('both sides actually sidestep a full shock, keep attacking the boss and turn back in', () => {
  for (const team of [0, 1]) for (const kind of bosses) for (const idx of [3, 10]) {
    const { world, hero, camp, gap } = hunt(team, kind, idx, 146);
    camp.aoeWindup = camp.aoeWindupDur || .85;
    let steps = 0;
    while (camp.aoeWindup > 0 && steps++ < 40) {
      world.simulate(1 / 30);
      assert.equal(world.aiPlan.target.campObj, camp);
    }
    assert.ok(camp.aoeFlashTimer > 0 && gap() > camp.aoeRadius);
    assert.equal(hero.hp, hero.maxHp);
    assert.ok(camp.hp < camp.maxHp);
    const outside = gap();
    for (let i = 0; i < 9; i++) world.simulate(1 / 30);
    assert.equal(world.aiPlan.target.campObj, camp);
    if (currentBasicAttack(hero).melee) assert.ok(gap() < outside);
  }
});

test('a healthy hunter on the wrong bank can move the next impact, evade it and keep hunting', () => {
  for (const team of [0, 1]) for (const kind of ['earth_boar', 'flood_ape']) {
    const { world, hero, camp } = hunt(team, kind, 17);
    const flood = kind === 'flood_ape', sign = team ? 1 : -1;
    hero.x = camp.x + sign * (flood ? 95 : 60);
    hero.y = camp.y - sign * (flood ? 102 : 0);
    hero.angle = hero.targetAngle = Math.atan2(camp.y - hero.y, camp.x - hero.x);
    assert.equal(isOnWater(world, hero), flood);
    let landed, safe = false;
    for (let i = 0; i < 240 && !safe; i++) {
      world.simulate(1 / 60);
      const z = campGround(world, camp);
      if (!z || z === landed) continue;
      landed = z;
      safe = isOnWater(world, z, z) !== isOnWater(world, z) &&
        Math.hypot(z.x - hero.x, z.y - hero.y) > WILD_STRIKES[kind].radius;
    }
    assert.ok(safe && camp.hp < camp.maxHp, kind + ' on team ' + team);
  }
});

test('visible targets on useful ground win a close choice even when drought replaces a dry bank', () => {
  for (const [idx, kind, x, y] of [[4, 'flood_ape', 1580, 2340], [5, 'earth_boar', 1800, 1800], [1, 'flood_ape', 1580, 2340]]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ team: 0, heroIdx: idx, aiEnabled: true, rosterSeed: 21 });
    const [a, b] = w.mechs.filter(m => m.team !== me.team);
    Object.assign(w, { obstacles: [], structures: [], minions: [], neutrals: [], simTime: 42, mechs: [me, a, b] });
    Object.assign(me, { x, y: y + 158, hp: 100 });
    for (const [m, offset] of [[a, -98], [b, 98]]) Object.assign(m, { x: x + offset, y, role: 'warrior', spawnProtectTimer: 0 });
    const mark = () => w.ai.decideForMech(w, me).target.foe.id;
    assert.equal(mark(), a.id);
    const patch = wildFootprint(kind, 'den', b);
    w.zones = [patch];
    assert.equal(mark(), b.id);
    w.hasSight = (team, subject) => subject !== patch;
    assert.equal(mark(), a.id);
    w.hasSight = () => true;
    w.zones.push({ ...patch, kind: 'dry' });
    assert.equal(mark(), kind === 'earth_boar' ? b.id : a.id);
    w.zones.push({ ...patch, kind: 'dry', x: a.x });
    assert.equal(mark(), a.id);
  }
});

test('shortcuts borrow a nearby pool or bank without reversing, crossing gate fire or waiting on fading ground', () => {
  for (const [kind, x, y] of [['flood_ape', 1580, 2340], ['earth_boar', 1800, 1800]]) {
    const bank = kind === 'earth_boar';
    const zone = wildFootprint(kind, 'den', { x, y });
    const world = { obstacles: [], zones: [zone] };
    const me = { x: x - 180, y, team: 1, ownSkill: bank ? 'stone' : 'flood' };
    const threats = {
      water: world, arrows: [], sniperRays: [], bossAoes: [], mineZones: [], frostZones: [], structureHazards: [],
    };
    const turn = desiredAngle => {
      const strat = { desiredAngle, target: { x: x + 350, y: y + 90 } };
      shoreRoute(world, me, { skills: [{}, {}] }, strat, threats, bank);
      return strat.desiredAngle;
    };
    assert.equal(turn(.25), 0);
    assert.equal(turn(Math.PI), Math.PI);
    threats.structureHazards.push({ x, y, laserR: 250 });
    assert.equal(turn(.25), .25);
    threats.structureHazards.length = 0;
    zone.life = .1;
    assert.equal(turn(.25), .25);
  }
});

test('low health hunters pass all four camps, finishing a weak animal without changing course', () => {
  for (const team of [0, 1]) for (const kind of ['red_buff', 'blue_buff', 'flood_ape', 'earth_boar']) {
    const { world, hero, camp, plan } = hunt(team, kind);
    assert.equal(plan().target.campObj, camp);
    hero.hp = hero.maxHp * .29;
    const leaving = plan();
    assert.equal(leaving.target.kind, 'fountain');
    assert.equal(leaving.attack, false);
    camp.hp = 1;
    const last = plan();
    assert.equal(last.target.kind, 'fountain');
    assert.ok(last.attack && last.throttle > 0);
    assert.equal(last.angle, leaving.angle);
    assert.ok(Math.cos(last.attackAim - hero.angle) > .99);
    world.simulate(1 / 30);
    assert.equal(world.aiPlan.target.kind, 'fountain');
    assert.equal(camp.alive, false);
  }
});

test('a passing shot cannot wait for cooldown, chase, fire through a wall or break cover', () => {
  for (const team of [0, 1]) {
    const { world, hero, camp, plan } = hunt(team, 'earth_boar');
    hero.hp = hero.maxHp * .27;
    camp.hp = 1;
    const x = hero.x;
    const pass = () => {
      const p = plan();
      assert.equal(p.target.kind, 'fountain');
      assert.ok(p.throttle > 0 && !p.attack);
    };
    hero.attackCd = .3;
    pass();
    hero.attackCd = 0;
    hero.x = camp.x + (x - camp.x) * 2.1;
    pass();
    hero.x = x;
    world.obstacles = [{ x: (x + camp.x) * .5, y: camp.y, r: 12 }];
    assert.equal(world.hasSight(team, camp), false);
    pass();
    world.hasSight = () => true; // A teammate sees the target.
    pass();
    world.obstacles = [];
    assert.ok(plan().attack);
    world.bushes = [{ x, y: hero.y, r: 65 }];
    hero.combatDelay = 0;
    hero.brushExposed = false;
    assert.ok(world.isMechStealthedFrom(hero, 1 - team));
    pass();
  }
});

test('the retreat line follows the selected stance, including when scouting an unseen opener', () => {
  for (const team of [0, 1]) {
    const { world, hero, camp, plan } = hunt(team, 'red_buff');
    hero.hp = hero.maxHp * .4;
    world.aiStance = 'balanced';
    assert.equal(plan().target.campObj, camp);
    world.aiStance = 'defensive';
    assert.equal(plan().target.kind, 'fountain');
    const early = new SimulationWorld();
    const pilot = early.startSolo({ heroIdx: 3, team, aiEnabled: true, rosterSeed: 991 });
    const decide = () => early.ai.decideForMech(early, pilot).target;
    assert.equal(decide().kind, 'neutral_buff');
    pilot.hp = .1 * pilot.maxHp;
    assert.notEqual(decide().kind, 'neutral_buff');
  }
});
