import assert from 'node:assert/strict';
import test from 'node:test';
import { getHeroKit, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { isNight, updateMatchWeather, RAIN_POOL } from '../js/core/river-weather.js';
import { isOnWater, submergedEmber, dashRange, glideSource, teamPoint, dashEnd } from '../js/core/valley.js';
import { getSkillAimSpec, planCast, canFlyOverWall } from '../js/core/skill-targeting.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { detonateBlazeMine, dropBlazeMine, stepBlazeZones, stepDecoys, spawnDecoyFor } from '../js/engine/hazards.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { wildFootprint } from '../js/engine/wild-hunt.js';
import { changeSky } from '../js/engine/observation.js';
import { collectLocalThreats, createThreatScratch } from '../js/engine/ai-perception.js';
import { drumReach, escapeGlide } from '../js/engine/ai-skills.js';
import { evalPointPenalty, pickBestAngle } from '../js/engine/ai-steering.js';
import { SimulationWorld } from '../js/engine/world.js';
import { observedField } from '../js/render/scouting.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';
import { GuestSyncState, encodeWorldSnapshot } from '../js/net/sync.js';

const fish = getHeroKit(8)[1], jump = getHeroKit(6)[1];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function advance(w, seconds, hz = 60) {
  for (let k = 0; k < seconds * hz; k++) w.advanceFrame(1 / hz);
}

function clearing(team, heroIdx, skyIndex) {
  const w = createPracticeWorld({ team, heroIdx, coreMod: 0, scene: 'observe', skyIndex });
  const pilot = w.getLocalMech(), angle = team ? Math.PI : 0;
  const start = teamPoint(430, 1710, team);
  Object.assign(pilot, start, { body: [], angle, targetAngle: angle });
  pilot.input.angle = angle;
  w.neutrals = [];
  w.obstacles = [];
  w.structures = [];
  assert.ok(!isOnWater(w, pilot));
  return { w, pilot, angle, start };
}

test('day, rain, night rain and night use one glide reach for an aimed cast, a tap and the actual body', () => {
  for (const team of [0, 1]) for (const index of [0, 1, 2, 3]) for (const drag of [null, 73, 288, 440]) {
    const { w, pilot, angle, start } = clearing(team, 8, index);
    const limit = index < 2 ? 195 : 320;
    const distance = Math.min(limit, drag ?? limit);
    assert.equal(glideSource(w, pilot), index < 2 ? null : 'night');
    assert.equal(getSkillAimSpec(pilot, 1, w).range, limit);
    assert.equal(planCast(w, pilot, fish, angle, drag).reach, distance);
    assert.equal(canFlyOverWall(w, pilot, getHeroKit(1)[0]), false);
    assert.ok(activateHeroSkill(w, pilot, 1, drag == null ? null : angle, drag));
    assert.equal(pilot.shortGlide, index < 2);
    advance(w, .1);
    changeSky(w);
    advance(w, .4);
    assert.ok(dist(pilot, teamPoint(430 + distance, 1710, team)) < .01);
    assert.ok(!isOnWater(w, start));
  }
});

test('night does not bypass a bank or drought, even with a flood behind it', () => {
  for (const team of [0, 1]) for (const kind of ['bank', 'dry']) {
    const { w, pilot, start } = clearing(team, 8, 3);
    const pool = { ...start, kind: 'flood', delay: 0, radius: 103, life: 3 };
    const dry = { ...pool, kind, radius: 47, delay: .1 };
    for (const zones of [[pool, dry], [dry, pool], [dry]]) {
      w.zones = zones;
      dry.delay = .1;
      assert.equal(dashRange(w, pilot, fish), 320);
      dry.delay = 0;
      assert.equal(dashRange(w, pilot, fish), 195);
      assert.equal(isOnWater(w, pilot), false);
    }
    dry.life = 0;
    assert.equal(dashRange(w, pilot, fish), 320);
  }
});

function drum(team, weather, charged = true, turn = false, hz = 60) {
  const data = clearing(team, 6, weather);
  const { w, pilot, angle } = data;
  assert.ok(activateHeroSkill(w, pilot, 1, angle, 136));
  advance(w, .15, hz);
  if (charged) {
    assert.ok(activateHeroSkill(w, pilot, 0));
    assert.ok(pilot.landing.charged);
  }
  if (turn) changeSky(w);
  assert.equal(w.zones.length, 0);
  advance(w, .4, hz);
  assert.equal(pilot.landing, null);
  return data;
}

test('only a combined drum landing in rain makes one shared pool, even across the weather boundary', () => {
  for (const team of [0, 1]) for (const hz of [24, 30, 60]) for (const [sky, charged, turn, expected] of [
    [0, true, false, false], [3, true, false, false], [1, false, false, false],
    [0, true, true, true], [2, true, true, false], [1, true, false, true], [2, true, false, true],
  ]) {
    const { w, pilot, start } = drum(team, sky, charged, turn, hz);
    const pools = w.zones.filter(z => z.kind !== 'light');
    const lights = w.zones.filter(z => z.kind === 'light');
    assert.equal(lights.length, Number(isNight(w.weather)));
    if (lights.length) assert.ok(dist(lights[0], pilot) < .01 && lights[0].team === -1);
    assert.equal(pools.length, Number(expected));
    if (!expected) continue;
    const [pool] = pools;
    assert.ok(dist(pool, pilot) < .01 && !isOnWater(w, start));
    assert.equal(pool.artId, 'pulse_e');
    for (const side of [0, 1]) {
      const guest = { x: pool.x, y: pool.y, team: side };
      assert.equal(glideSource(w, guest), 'water');
      assert.equal(dashRange(w, guest, fish), 320);
      assert.ok(canFlyOverWall(w, guest, getHeroKit(1)[0]));
    }
    w.zones.push({ ...pool, kind: 'bank', radius: 12, life: 1 });
    assert.equal(isOnWater(w, pilot), false);
    stepBeastSkills(w, 1.1);
    assert.ok(isOnWater(w, pilot));
    assert.ok(pool.life > RAIN_POOL.duration - 1.2, 'the pool collected rain after the impact');
    w.weather.rain = 0;
    stepBeastSkills(w, pool.life);
    assert.equal(w.zones.length, 0);
    assert.equal(isOnWater(w, pilot), false);
  }
});

test('rain pools survive lean and full snapshots, stay hidden beyond sight and retain the same ground in guest view', () => {
  for (const team of [0, 1]) {
    const players = [{ id: 0, team, heroIdx: 6 }, { id: 1, team: 1 - team, heroIdx: 8 }];
    const [host, guest] = players.map(({ id }) => {
      const w = new SimulationWorld();
      w.startMultiplayer({ players, localPlayerId: id });
      w.state = 'playing';
      return w;
    });
    const { w } = drum(team, 1);
    const [pool] = w.zones;
    const sync = new GuestSyncState();
    host.zones = [pool];
    host.weather = updateMatchWeather({}, 28);
    const visitor = guest.getLocalMech();
    for (const seen of [true, false, true]) for (const includeSlow of [true, false]) {
      host.hasSight = () => seen;
      assert.equal(observedField(host, team).zones.length, 1);
      assert.equal(observedField(host, 1 - team).zones.length, Number(seen));
      const world = encodeWorldSnapshot(host, { includeSlow }, 1);
      const raw = encodeStateBin({ meta: { round: 1, tick: 1 }, world }, { includeSlow });
      const packet = decodeStateBin(raw);
      assert.ok(packet && validWorld(packet.world));
      sync.applyWorldToSimulation(guest, packet.world, { localId: 1, dt: .04 });
      assert.equal(guest.zones.length, Number(seen));
      if (!seen) continue;
      const z = guest.zones[0];
      assert.ok(Math.abs(z.life - pool.life) <= .01 && z.artId === 'pulse_e');
      assert.equal(isOnWater(guest, z), true);
      assert.equal(dashRange(guest, { ...visitor, x: z.x, y: z.y }, fish), 320);
      for (const patch of [{ team: -1 }, { kind: 'bank' }, { delay: 1 }, { maxLife: 6 }, { radius: 200 }, { twig: true }]) {
        assert.equal(validWorld({ ...packet.world, areas: [{ ...world.areas[0], ...patch }] }), false);
      }
    }
  }
});

test('passing a visible nest is a soft steering choice and sleeping shrinks it, with no hidden or doubled penalty', () => {
  const w = createPracticeWorld({ heroIdx: 8, team: 0, coreMod: 0, scene: 'observe', skyIndex: 0 });
  const pilot = w.getLocalMech(), c = w.practice.camp;
  const scratch = createThreatScratch();
  const sample = () => {
    const out = {};
    const threats = collectLocalThreats(scratch, w, pilot, pilot.x, pilot.y, 320);
    threats.avoidNests = true;
    evalPointPenalty(c.homeX + 139, c.homeY, 0, WORLD_W, WORLD_H, false, threats, out, []);
    return out;
  };
  advance(w, .5);
  const awake = sample();
  assert.ok(scratch.nests.some(n => n.x === c.homeX && n.r === 175));
  assert.equal(scratch.nests.filter(n => n.x === c.homeX).length, 1);
  w.hasSight = () => false;
  const hidden = sample();
  assert.equal(scratch.nests.length, 0);
  assert.ok(awake.score < hidden.score);
  assert.equal(awake.danger, hidden.danger);
  w.hasSight = () => true;
  changeSky(w);
  advance(w, 2);
  const sheltered = sample();
  assert.equal(sheltered.score, hidden.score);
  assert.equal(sheltered.danger, hidden.danger);
  assert.ok(scratch.nests.some(n => n.x === c.homeX && n.r === 108));
});

test('the same bank path skirts an awake boar and passes closer when it sleeps, without stalling', () => {
  for (const team of [0, 1]) for (const skyIndex of [0, 3]) {
    const w = createPracticeWorld({ heroIdx: 8, team, coreMod: 0, scene: 'observe', campKind: 'earth_boar', skyIndex });
    const pilot = w.getLocalMech(), camp = w.practice.camp;
    const sign = team ? -1 : 1, angle = team ? Math.PI : 0;
    const goal = { x: camp.homeX + sign * 190, y: camp.homeY + sign * 130 };
    Object.assign(pilot, { x: camp.homeX - sign * 190, y: goal.y, angle, targetAngle: angle, body: [] });
    advance(w, .5, 30);
    const scratch = createThreatScratch(), angles = [], penalty = {};
    let nearest = Infinity;
    pilot.moveThrottle = 1;
    for (let i = 0; i < 90 && dist(pilot, goal) > 14; i++) {
      if (i % 2 === 0) {
        const { x, y } = pilot;
        const threats = collectLocalThreats(scratch, w, pilot, x, y, 320);
        threats.avoidNests = true;
        const desired = Math.atan2(goal.y - y, goal.x - x);
        pilot.targetAngle = pickBestAngle(x, y, pilot.angle, desired, WORLD_W, WORLD_H, false,
          threats, angles, penalty, 16).angle;
      }
      w.advanceFrame(1 / 30);
      nearest = Math.min(nearest, Math.hypot(pilot.x - camp.homeX, pilot.y - camp.homeY));
      assert.ok(!camp.aggroTargetId);
    }
    assert.ok(dist(pilot, goal) <= 14);
    assert.ok(skyIndex ? nearest < 150 : nearest >= 175);
  }
});

test('AI shortens a rain landing, uses night escape and picks a closer gap when the long landings are unsafe', () => {
  for (const team of [0, 1]) {
    const { w, pilot, angle } = clearing(team, 8, 0);
    const focus = { ...teamPoint(365, 1710, team), dist: 65 };
    const threats = createThreatScratch();
    threats.enemies.push(focus);
    const fly = () => escapeGlide(w, pilot, focus, threats, fish);
    assert.equal(fly().distance, 195);
    assert.equal(drumReach(w, pilot, focus, jump, angle + Math.PI), null);
    changeSky(w);
    const distance = drumReach(w, pilot, focus, jump, angle + Math.PI);
    assert.ok(distance > focus.dist && distance < jump.dashDist);
    assert.equal(drumReach(w, { ...pilot, skillCooldowns: [6, 0, 0] }, focus, jump, angle + Math.PI), null);
    changeSky(w);
    const far = fly();
    assert.equal(far.distance, 320);
    const land = plan => dashEnd(w, pilot, plan.angle, plan.distance, fish, true);
    const approach = land(far);
    threats.nests.push({ ...approach, r: 108 });
    assert.ok(dist(land(fly()), approach) > 108);
    threats.nests.length = 0;
    for (const side of [0, -1, 1]) {
      w.structures.push({ kind: 'turret', team: 1 - team, attackRange: 214, r: 26,
        x: pilot.x + Math.cos(angle + side * 1.04) * 390,
        y: pilot.y + Math.sin(angle + side * 1.04) * 390 });
    }
    const safe = fly();
    assert.ok(safe.distance < far.distance);
    assert.ok(w.structures.every(t => dist(t, land(safe)) > t.attackRange));
  }
});

test('an archer waiting for a wave does not follow its last heading under a tower, even without a pursuer', () => {
  for (const team of [0, 1]) {
    const { w, pilot, angle } = clearing(team, 8, 3);
    const tower = { ...teamPoint(750, 1710, team), attackRange: 265, r: 36, kind: 'turret', team: 1 - team };
    w.structures.push(tower);
    const plan = () => escapeGlide(w, pilot, null, createThreatScratch(), fish);
    const land = p => dashEnd(w, pilot, p.angle, p.distance, fish, true);
    assert.ok(dist(pilot, tower) > tower.attackRange);
    const tap = planCast(w, pilot, fish);
    assert.ok(dist(land({ angle: tap.angle, distance: tap.reach }), tower) < tower.attackRange);
    assert.equal(plan(), null);
    pilot.targetAngle = angle + Math.PI;
    assert.ok(dist(land(plan()), tower) > tower.attackRange);
    pilot.targetAngle = angle;
    Object.assign(pilot, teamPoint(605, 1710, team));
    assert.ok(dist(pilot, tower) < tower.attackRange);
    assert.ok(dist(land(plan()), tower) > tower.attackRange);
  }
});

test('only falling rain sustains the dragon channel, including rain that begins or ends mid-cast', () => {
  for (const team of [0, 1]) for (const initial of [0, 1, 2, 3]) {
    const { w, pilot, angle } = clearing(team, 4, initial);
    assert.ok(activateHeroSkill(w, pilot, 0, angle));
    const rain = initial === 1 || initial === 2;
    advance(w, 2);
    const stream = w.streams[0];
    assert.ok(Math.abs(stream.life - (rain ? 3.2 - 2 / 3 : 1.2)) < 1e-6);
    const tip = { x: stream.x2, y: stream.y2 };
    assert.ok(isOnWater(w, tip));
    const bank = wildFootprint('earth_boar', 'test', tip);
    w.zones.push(bank);
    assert.ok(!isOnWater(w, tip));
    w.zones.pop();
    updateMatchWeather(w.weather, rain ? 92 : 28);
    advance(w, rain ? 2.4 : 3.5);
    assert.ok(isOnWater(w, tip));
    assert.equal(w.streams[0].remaining, 0);
    advance(w, .25);
    assert.equal(w.streams.length, 0);
    assert.ok(!isOnWater(w, tip));
  }
});

test('flames smoulder only under actual water, with no trap or chain until dry, even for an echo', () => {
  for (const team of [0, 1]) for (const action of ['expire', 'dry', 'chain', 'echo', 'spark']) {
    const { w, pilot, angle } = clearing(team, 5, 1);
    const foot = { x: pilot.x + Math.cos(angle) * 72, y: pilot.y };
    dropBlazeMine(w, foot, pilot.id, 96, 44, 0, 2, team);
    const spot = w.blazeZones[0];
    assert.ok(!submergedEmber(w, spot), 'rain alone on dry ground');
    w.zones.push(wildFootprint('flood_ape', 'test', foot));
    assert.ok(submergedEmber(w, spot));
    const other = { team: 1 - team, id: 'enemy', ...foot, kind: 'minion', alive: true, hp: 80 };
    w.minions = [other];
    stepBlazeZones(w, 1);
    assert.equal(spot.life, 1);
    assert.deepEqual(w.blazeZones, [spot]);
    if (action === 'dry') {
      w.zones.push(wildFootprint('earth_boar', 'test', foot));
      assert.ok(!submergedEmber(w, spot));
      stepBlazeZones(w, .05);
      assert.ok(other.hp < 80 && !w.blazeZones.length);
      continue;
    }
    if (action === 'chain') {
      detonateBlazeMine(w, { ...spot, x: spot.x + 158, evoStage: 3, r: 60 });
    } else if (action === 'echo') {
      spawnDecoyFor(w, foot.x, foot.y, angle, 'rival', 2, 1, 1, 1, 0, 1 - team);
      stepDecoys(w, .01);
      assert.equal(w.decoys.length, 1);
    } else if (action === 'spark') {
      w.minions = [];
      assert.ok(activateHeroSkill(w, pilot, 0, angle));
      for (let t = 0; t < 7; t++) stepBarrageArrows(w, 1 / 60);
      assert.ok(!submergedEmber(w, spot));
      assert.ok(spot.fuse <= .12);
      w.minions = [other];
      stepBlazeZones(w, .14);
      assert.ok(!w.blazeZones.length && other.hp < 80);
      continue;
    }
    assert.equal(w.blazeZones.length, 1);
    stepBlazeZones(w, 1);
    assert.equal(other.hp, 80);
    assert.equal(w.blazeZones.length, 0);
  }
});

test('guests see the host waterline at the unrounded ember, also in a lean packet', () => {
  const players = [{ id: 0, team: 0, heroIdx: 5 }, { id: 1, team: 1, heroIdx: 4 }];
  const [host, guest] = players.map(({ id }) => {
    const w = new SimulationWorld();
    w.startMultiplayer({ players, localPlayerId: id });
    return w;
  });
  const sync = new GuestSyncState();
  const spot = { x: 1800, y: 1800 };
  dropBlazeMine(host, spot, host.getLocalMech().id);
  for (const includeSlow of [true, false]) for (const lit of [false, true]) {
    host.blazeZones[0].lit = lit;
    const world = encodeWorldSnapshot(host, { includeSlow }, 1);
    const packet = decodeStateBin(encodeStateBin({ meta: { round: 1, tick: 1 }, world }, { includeSlow }));
    assert.ok(validWorld(packet.world));
    assert.equal(validWorld({ ...world, z: [{ ...world.z[0], submerged: 1 }] }), false);
    sync.applyWorldToSimulation(guest, packet.world, { localId: 1, dt: .04 });
    assert.equal(submergedEmber(guest, guest.blazeZones[0]), !lit);
  }
});
