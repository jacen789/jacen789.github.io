import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HERO_ROSTER,
  ROLE_ORDER,
  getHeroKit,
  getHeroMaxHp,
} from '../js/core/constants.js';
import { botCoreMod, buildBalanced5v5Roster } from '../js/core/roster.js';
import { drawSpectators } from '../js/core/spectator-draw.js';
import { SimulationWorld } from '../js/engine/world.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { tryPortal, destroyDecoy, detonateBlazeMine, dropBlazeMine, spawnDecoyFor } from '../js/engine/hazards.js';
import { activateHeroSkill, activateRecover } from '../js/engine/skills.js';

test('buildBalanced5v5Roster composes 5 blue vs 5 red covering all 5 roles per faction', () => {
  const roster = buildBalanced5v5Roster([{ heroIdx: 4, team: 0 }]);
  assert.equal(roster.humans.length, 1);
  assert.equal(roster.bots.length, 9);

  const all = [...roster.humans, ...roster.bots];
  const blueRoles = new Set(all.filter((p) => p.team === 0).map((p) => p.role));
  const redRoles = new Set(all.filter((p) => p.team === 1).map((p) => p.role));
  for (const role of ROLE_ORDER) {
    assert.ok(blueRoles.has(role), `blue missing role ${role}`);
    assert.ok(redRoles.has(role), `red missing role ${role}`);
  }
});

test('all twenty beasts are eligible for the first takeover seat, independent of the lobby', () => {
  const pilots = new Set();
  // Sample draws only, without creating a world or playing any matches.
  for (let seed = 0; seed < 128; seed++) {
    const { heroIdx, pool } = drawSpectators(seed);
    assert.ok(pool.includes(HERO_ROSTER[heroIdx]));
    pilots.add(heroIdx);
  }
  assert.deepEqual(pilots, new Set(HERO_ROSTER.map(h => h.idx)));
});

test('spectator draws cover all twenty every two games and all six duels per role in a cycle', () => {
  const world = new SimulationWorld();
  const everyone = new Set(HERO_ROSTER.map(h => h.idx));
  let previous = [], lastPilot;
  // Openings only. Check both sides of a reshuffle without stepping a fight.
  for (let cycle = 0; cycle < 2; cycle++) {
    const opponents = new Map(ROLE_ORDER.map(role => [role, new Set()]));
    for (let round = 0; round < 6; round++) {
      const rosterSeed = 91 + cycle * 6 + round;
      const pilot = world.startSolo({ aiEnabled: true, rosterSeed, team: round % 2 });
      const ids = world.mechs.map(m => m.heroIdx);
      assert.equal(ids.length, 10);
      assert.equal(new Set(ids).size, 10);
      assert.notEqual(pilot.heroIdx, lastPilot);
      for (const m of world.mechs) assert.equal(m.coreMod, botCoreMod(m.heroIdx, rosterSeed));
      for (const [role, pairs] of opponents) {
        const rivals = world.mechs.filter(m => m.role === role);
        assert.equal(rivals.length, 2);
        assert.notEqual(rivals[0].team, rivals[1].team);
        pairs.add(rivals.map(m => m.heroIdx).sort().join('/'));
      }
      if (round % 2) assert.deepEqual(new Set([...previous, ...ids]), everyone);
      else if (previous.length) assert.equal(ids.filter(id => previous.includes(id)).length, 5);
      previous = ids;
      lastPilot = pilot.heroIdx;
    }
    for (const pairs of opponents.values()) assert.equal(pairs.size, 6);
  }
});

test('rebuilding a seat, playing, and joining a room preserve the next draw and the lobby loadout', () => {
  const w = new SimulationWorld();
  const seats = world => world.mechs.map(m => [m.heroIdx, m.team, m.coreMod]);
  const watch = (world, rosterSeed) => world.startSolo({ aiEnabled: true, rosterSeed, team: 1 });
  const reference = new SimulationWorld();
  w.startSolo({ heroIdx: 12, coreMod: 2, rosterSeed: 20 });
  watch(w, 42);
  watch(reference, 42);
  assert.deepEqual(seats(w), seats(reference));
  w.mechs.pop();
  w.syncArenaRoster();
  assert.deepEqual(seats(w), seats(reference));
  const pilot = w.startSolo({ rosterSeed: 22 });
  assert.deepEqual([pilot.heroIdx, pilot.coreMod], [12, 2]);
  const players = [{ team: 0, id: 0, heroIdx: 7 }, { team: 1, id: 1, heroIdx: 10 }];
  w.startMultiplayer({ rosterSeed: 'room/2', players });
  assert.deepEqual(w.activeBotSpecs, buildBalanced5v5Roster(players, 'room/2').bots);
  watch(w, 43);
  watch(reference, 43);
  assert.deepEqual(seats(w), seats(reference));
});

test('alternating multiplayer initiative gives every bot a fresh course every other step', () => {
  for (const rosterSeed of [10, 11]) {
    const world = new SimulationWorld();
    const players = [{ id: 0, team: 0, heroIdx: 13 }, { id: 1, team: 1, heroIdx: 14 }];
    world.startMultiplayer({ rosterSeed, players });
    const bots = world.mechs.filter(m => m.kind === 'bot');
    assert.equal(bots.length, 8);
    const decisions = new Map(bots.map(m => [m, []]));
    const calls = [];
    const decide = world.ai.decideForMech.bind(world.ai);
    world.ai.decideForMech = (w, m, options) => {
      calls.push(m.id);
      decisions.get(m).push(options.recomputeSteer);
      return decide(w, m, options);
    };
    world.advanceFrame(1 / 30);
    world.advanceFrame(1 / 30);
    const order = bots.map(m => m.id);
    assert.deepEqual(world.mechs.filter(m => m.kind === 'bot').map(m => m.id), order);
    assert.deepEqual(calls.slice(0, 8), rosterSeed % 2 ? [...order].reverse() : order);
    assert.deepEqual(calls.slice(8, 16), calls.slice(0, 8).reverse());
    for (const [m, schedule] of decisions) {
      const [first] = schedule;
      assert.deepEqual(schedule, [first, !first, first, !first], m.id);
    }
  }
});

test('between swings a bot can carry its feet for two ticks without replaying an attack or a hidden target', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const foe = w.startSolo({ heroIdx: 4, team: 1 - team, rosterSeed: 41 });
    const m = w.mechs.find(u => u.team === team && u.kind === 'bot');
    w.mechs = [m, foe];
    Object.assign(m, { x: 1780, y: 1800, spawnProtectTimer: 0, attackCd: .4 });
    Object.assign(foe, { x: 1850, y: 1800, spawnProtectTimer: 0 });
    w.simTime = 1;
    const first = w.ai.decideForMech(w, m);
    assert.ok(first.attack && first.target);
    foe.masked = true;
    const step = () => w.ai.decideForMech(w, m, { followThrough: true });
    for (let i = 1; i <= 2; i++) {
      w.simTime = 1 + i / 60;
      const move = step();
      assert.equal(move.angle, first.angle);
      assert.equal(move.throttle, first.throttle);
      assert.ok(!move.target && !move.attack && !move.skill1 && !move.skill2 && !move.phase);
    }
    w.simTime = 1.05;
    const next = step();
    assert.ok(next.target && !next.attack);
    assert.notEqual(next.target.foe?.id, foe.id);
  }
});

test('a hit, signal, tower lock, available skill or windup breaks a bot stride immediately', () => {
  for (const event of ['hit', 'signal', 'tower', 'skill', 'ult', 'wall', 'expert']) {
    const w = new SimulationWorld();
    w.startSolo({ heroIdx: 4, team: 0, rosterSeed: 88 });
    const m = w.mechs.find(u => u.team !== w.preferredTeam && u.kind === 'bot');
    m.attackCd = .5;
    m.skillCooldowns[0] = .1;
    w.simTime = 4;
    w.ai.decideForMech(w, m);
    w.simTime += 1 / 60;
    if (event === 'hit') m.hp--;
    if (event === 'signal') w.teamSignals[m.team] = { kind: 'retreat', at: 4, expires: 7, x: m.x, y: m.y, units: [m.id] };
    if (event === 'tower') w.structures.find(s => s.team !== m.team).lockedTargetId = m.id;
    if (event === 'skill') m.skillCooldowns[0] = 0;
    if (event === 'ult') m.abilityWindup = .01;
    if (event === 'wall') w.obstacles = [...w.obstacles];
    if (event === 'expert') w.difficulty = 'expert';
    assert.ok(w.ai.decideForMech(w, m, { followThrough: true }).target, event);
  }
});

test('all 20 heroes expose valid 3-slot kits and scaling max HP', () => {
  assert.equal(HERO_ROSTER.length, 20);
  for (let idx = 0; idx < HERO_ROSTER.length; idx++) {
    const kit = getHeroKit(idx);
    assert.equal(kit.length, 3);
    assert.equal(kit[0].key, 'Q');
    assert.equal(kit[1].key, 'E');
    assert.equal(kit[2].key, 'F');

    const lv1Hp = getHeroMaxHp(idx, 5);
    const lv10Hp = getHeroMaxHp(idx, 80);
    assert.ok(lv10Hp > lv1Hp, 'max HP should scale with level');
  }
});

test('basic attacks support all 5 roles with 3-hit empowered combo reset', () => {
  const world = new SimulationWorld();
  for (const heroIdx of [0, 1, 2, 3, 4]) {
    world.startSolo({ heroIdx, team: 0, aiEnabled: false });
    const local = world.getLocalMech();
    local.attackCombo = 0;

    for (let hit = 1; hit <= 3; hit++) {
      local.attackCd = 0;
      const ok = performBasicAttack(world, local, 0);
      assert.equal(ok, true);
      const expectedCombo = hit === 3 ? 0 : hit;
      assert.equal(local.attackCombo, expectedCombo);
    }
  }
});

test('skills, recover, decoys, blaze mines, and fixed jungle crossings execute cleanly', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 5, team: 0, aiEnabled: false }); // blaze mage
  const local = world.getLocalMech();
  local.hp = Math.max(10, local.maxHp - 50);

  assert.equal(activateRecover(world, local), true);
  assert.equal(activateHeroSkill(world, local, 0, 0), true);
  assert.equal(activateHeroSkill(world, local, 1, 0), true);
  assert.equal(activateHeroSkill(world, local, 2, 0), true);

  spawnDecoyFor(world, local.x, local.y, 0, local.id, 3, 10, 2, 1, 1, local.team);
  assert.equal(world.decoys.length >= 2, true);
  destroyDecoy(world, 0);

  dropBlazeMine(world, { x: local.x + 80, y: local.y }, local.id, 96, 48, 0, 0.5, local.team, 24);
  assert.equal(world.blazeZones.length >= 1, true);
  const mine = world.blazeZones.pop();
  detonateBlazeMine(world, mine);

  const [entry, exit] = world.portals;
  Object.assign(local, { x: entry.x, y: entry.y });
  tryPortal(world, local);
  assert.ok(Math.hypot(local.x - exit.x, local.y - exit.y) <= 60);
  assert.ok(entry.cd > 0 && exit.cd === entry.cd);
  assert.equal(local.powerLen, 5);
});

test('a winning blow on the first step of a long frame leaves no extra combat or replay time', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ team, heroIdx: 2, assist: false });
    w.practice = { scene: 'siege' };
    w.mechs = [me];
    w.nextWave = Infinity;
    w.minions = [];
    w.neutrals = [];
    for (const tower of w.structures) {
      if (tower.kind === 'turret' && tower.team !== team && tower.lane === 'mid') {
        tower.hp = 0;
        tower.destroyed = true;
      }
    }
    const base = w.structures.find(s => s.team !== team && s.kind === 'base');
    base.hp = 1;
    const sign = team ? 1 : -1;
    Object.assign(me, { x: base.x + sign * 88, y: base.y - sign * 88, spawnProtectTimer: 0 });
    w.setBasicAttackHold(true, me, Math.atan2(base.y - me.y, base.x - me.x));
    for (const bad of [0, -1, NaN, Infinity]) w.advanceFrame(bad);
    assert.equal(w.simTime, 0);
    w.advanceFrame(.05);
    assert.equal(w.state, 'gameover');
    assert.ok(base.destroyed);
    assert.equal(w.simTime, 1 / 60);
    w.advanceFrame(.05);
    assert.equal(w.simTime, 1 / 60);
  }
});
