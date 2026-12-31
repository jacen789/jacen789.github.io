import test from 'node:test';
import assert from 'node:assert/strict';
import { TEAM_BLUE, TEAM_RED, getHeroKit } from '../js/core/constants.js';
import { POOL, RUN, basin, updateMatchWeather, updateWeather } from '../js/core/river-weather.js';
import { dashRange, hasWaterPath, isOnWater, teamPoint } from '../js/core/valley.js';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';
import { canFlyOverWall } from '../js/core/skill-targeting.js';
import { heroDamage } from '../js/engine/hero-combat.js';
import { SimulationWorld } from '../js/engine/world.js';
import { stepNeutrals } from '../js/engine/neutrals.js';
import { decodeStateBin, encodeStateBin } from '../js/net/codec.js';
import { handleNetMessage } from '../js/net/messages.js';
import { encodeWorldSnapshot } from '../js/net/sync.js';
import { swimBend } from '../js/engine/wild-hunt.js';

const teams = [TEAM_BLUE, TEAM_RED];
function river(team, wetStart, defending = false) {
  return createPracticeWorld({ heroIdx: 12, coreMod: 0, scene: 'weather', team, defending, wetStart });
}
function advance(w, ticks, rate = 60) {
  for (let i = 0; i < ticks; i++) w.advanceFrame(1 / rate);
}

test('the pool stays wet while the gully fills after rain and drains after sunset', () => {
  const lip = { x: POOL.x - 17, y: POOL.y + 44 };
  assert.ok(basin(lip.x, lip.y, 0) > 0 && basin(lip.x, lip.y, RUN) < 0);
  for (const team of teams) {
    const w = river(team, false);
    const { weather, camp } = w.practice;
    const spring = w.mechs[1];
    const bed = teamPoint(lip.x, lip.y, team);
    for (const [t, rain, night, wet] of [
      [0, false, false, false], [4.9, true, false, false], [10, true, true, true],
      [16, false, true, true], [22, false, true, false], [31, false, false, false],
      [42, true, true, true],
    ]) {
      updateWeather(weather, t);
      assert.equal(weather.rain > 0, rain);
      assert.equal(weather.night > 0, night);
      assert.equal(isOnWater(w, bed), wet);
      assert.ok(isOnWater(w, spring) && isOnWater(w, camp));
      assert.equal(hasWaterPath(w, camp, spring), wet);
      assert.ok(w.hasSight(team, spring));
    }
    // No global weather, even sharing a renderer or after a new practice.
    assert.equal(isOnWater({ zones: [] }, spring), false);
    const plain = createPracticeWorld({ heroIdx: 6, coreMod: 0, team });
    assert.equal(isOnWater(plain, spring), false);
    assert.equal(plain.practice.weather, undefined);
    assert.equal(plain.practice.liveCooldowns, false);
  }
});

test('both seats and both camera rotations read the whole patrol, not only the spawn point', () => {
  for (const team of teams) for (const defending of [false, true]) {
    for (const wet of [false, true]) {
      const w = river(team, wet, defending);
      const { camp } = w.practice;
      const bull = w.mechs[Number(defending)], bird = w.mechs[Number(!defending)];
      assert.equal(w.getLocalMech(), w.mechs[0]);
      assert.equal(bull.ownSkill, 'pulse');
      assert.equal(bird.ownSkill, 'stone');
      assert.deepEqual(w.neutrals, [camp]);
      assert.equal(camp.kind, 'heluo');
      assert.equal(w.practice.liveCooldowns, true);
      for (let i = 0; i < 46; i++) {
        w.simTime = i * .2;
        assert.ok(swimBend(w, camp, 2));
        assert.equal(hasWaterPath(w, camp, bird), wet, [team, defending, wet, i].join('/'));
        assert.ok(Math.hypot(camp.x - bird.x, camp.y - bird.y) <= 250);
        assert.ok(w.hasSight(bull.team, camp) && w.hasSight(bird.team, camp));
      }
    }
  }
});

test('a single drumbeat hurts the fish either way but carries one delayed hit only at high water', () => {
  for (const team of teams) for (const wet of [false, true]) {
    const w = river(team, wet);
    const [bull, bird] = w.mechs;
    assert.ok(castPracticeSkill(w, 0));
    assert.equal(w.practice.camp.hp, 138);
    assert.equal(bird.hp, 145);
    assert.equal(w.groundMarks.filter(m => m.source).length, Number(wet));
    assert.ok(bull.skillCooldowns[0] > 0);
    assert.ok(!castPracticeSkill(w, 0));
    advance(w, 44);
    assert.equal(w.practice.echoHits || 0, Number(wet));
    assert.equal(bird.hp, wet ? 130 : 145);
    assert.equal(w.practice.weather.outcome, wet ? 'hit' : 'single');
    // A later change of weather must never re-label the original cast.
    updateWeather(w.practice.weather, 10);
    assert.equal(w.practice.weather.outcome, wet ? 'hit' : 'single');
  }
});

test('hooves, pebbles and the moving crest resolve on the real clock for both teams', () => {
  for (const team of teams) for (const rate of [30, 60]) {
    for (const [ticks, outcome] of [[110, 'blocked'], [124, 'cut'], [150, 'hit']]) {
      const w = river(team, true, true);
      const [bird, bull] = w.mechs;
      advance(w, ticks * rate / 60, rate);
      if (ticks < 135) assert.ok(w.practice.weather.lift > 0);
      assert.ok(castPracticeSkill(w, 0));
      advance(w, (190 - ticks) * rate / 60, rate);
      assert.ok(bird.skillCooldowns[0] > 0 && bull.skillCooldowns[0] > 0);
      assert.equal(w.practice.weather.outcome, outcome);
      assert.equal(w.practice.weather.echoDamage, outcome === 'hit' ? 15 : 0);
      assert.equal(w.practice.echoHits || 0, Number(outcome === 'hit'));
      assert.equal(bird.hp, outcome === 'hit' ? 130 : 145);
      assert.equal(w.groundMarks.filter(m => m.source).length, 0);
    }
    const w = river(team, true, true);
    const bird = w.getLocalMech();
    advance(w, 136 * rate / 60, rate);
    assert.equal(w.groundMarks.filter(m => m.source).length, 1);
    bird.targetAngle = team === TEAM_BLUE ? 0 : Math.PI;
    bird.moveThrottle = 1;
    advance(w, 32 * rate / 60, rate);
    bird.moveThrottle = 0;
    assert.equal(bird.hp, 145);
    assert.equal(w.practice.weather.outcome, 'empty');
    assert.equal(bird.skillCooldowns[0], 0);
  }
});

test('shoals, drought, artificial water and field of view still override changing water', () => {
  const w = river(TEAM_BLUE, false);
  const bird = w.mechs[1], { camp, weather } = w.practice;
  const lip = { x: POOL.x - 17, y: POOL.y + 44, delay: 0, life: 2, radius: 40 };
  w.zones.push({ ...lip, kind: 'flood' });
  assert.ok(hasWaterPath(w, camp, bird));
  for (const kind of ['dry', 'bank']) {
    w.zones.push({ ...lip, kind, radius: 8 });
    updateWeather(weather, 0);
    assert.ok(!hasWaterPath(w, camp, bird));
    updateWeather(weather, 10);
    assert.ok(!hasWaterPath(w, camp, bird));
    w.zones.pop();
  }
  const defender = river(TEAM_RED, true, true);
  defender.hasSight = () => false;
  advance(defender, 180);
  assert.equal(defender.practice.weather.lift, 0);
  assert.equal(defender.practice.camp.hp, 168);
  assert.equal(defender.mechs[1].skillCooldowns[0], 0);
});

test('a real day follows the same hydrograph as the drill, freezing on pause and resetting with the match', () => {
  const w = new SimulationWorld();
  const seats = { heroIdx: 6, team: 1, coreMod: 0, rosterSeed: 112 };
  assert.equal(w.weather, null);
  w.startSolo(seats);
  const sky = w.weather;
  for (const t of [0, 18, 24, 34, 37, 58, 62, 69, 88, 102, 110, 126, 129]) {
    w.simTime = t;
    w.advanceFrame(1 / 60);
    const model = updateWeather({}, Math.round(w.simTime * 1000) / 4000);
    for (const key of ['rain', 'level', 'phase', 'next', 'night', 'dawn', 'front', 'foraging']) {
      assert.equal(sky[key], model[key]);
    }
    assert.equal(sky.remaining, model.remaining * 4);
  }
  w.state = 'paused';
  const frozen = { ...sky };
  w.advanceFrame(1);
  assert.deepEqual(sky, frozen);
  w.startSolo(seats);
  assert.notEqual(w.weather, sky);
  assert.deepEqual(w.weather, updateMatchWeather({}, 0));
});

test('a passing front moves the two inner fish towards the tributary and back without expanding their alert', () => {
  const w = new SimulationWorld();
  w.startSolo({ heroIdx: 6, team: 0, coreMod: 0, rosterSeed: 526 });
  const fish = w.neutrals = w.neutrals.filter(c => c.kind === 'heluo');
  const pilot = w.getLocalMech();
  w.mechs = [pilot];
  Object.assign(pilot, { x: POOL.x - 8, y: POOL.y + 23, spawnProtectTimer: 0 });
  for (const dam of [false, true]) {
    if (dam) w.zones.push({ kind: 'bank', x: POOL.x - 18, y: POOL.y + 52, radius: 22, life: 30, delay: 0 });
    let closest = Infinity;
    for (let i = 54 * 30; i <= 85 * 30; i++) {
      w.simTime = i / 30;
      updateMatchWeather(w.weather, w.simTime);
      stepNeutrals(w, 1 / 30);
      for (const [n, c] of fish.entries()) {
        const gap = Math.hypot(c.x - c.homeX, c.y - c.homeY);
        const outer = n === 0 || n === 3;
        assert.ok(gap < (outer || w.simTime >= 82 ? 33 : 90));
        assert.equal(c.aggroTargetId, null);
        assert.ok(!c.strike);
        assert.ok(isOnWater(w, c));
        if (!dam && w.simTime > 58) {
          const twin = teamPoint(c.x, c.y, 1);
          assert.ok(Math.hypot(twin.x - fish[3 - n].x, twin.y - fish[3 - n].y) < .001);
        }
      }
      closest = Math.min(closest, Math.hypot(fish[2].x - pilot.x, fish[2].y - pilot.y));
    }
    if (dam) assert.ok(closest > 155);
    else assert.ok(closest < 126);
  }
});

test('a guest derives the river from accepted host frames, including lost, stale and paused packets', () => {
  const players = [{ id: 0, name: '川', heroIdx: 6, team: 0 }, { id: 1, name: '岚', heroIdx: 10, team: 1 }];
  const host = new SimulationWorld(), peer = new SimulationWorld();
  host.startMultiplayer({ players, localPlayerId: 0 });
  peer.startMultiplayer({ players, localPlayerId: 1 });
  const snap = encodeWorldSnapshot(host, { playerId: 1, includeSlow: true, slowSeq: 1 });
  const noop = () => {};
  const ctrl = { connected: true, host: false, round: 1, world: peer, sync: { recordStateFrame: noop },
    match: { tick: 0, paused: false, inputEpoch: 0 }, processEvents: noop, syncState: noop,
    onStartBGM: noop, onStopBGM: noop, onResetInputs: noop };
  for (const [tick, ms, paused] of [[2, 23500], [6, 34212], [9, 42000, true], [8, 35300],
    [13, 42000, true], [17, 63000], [21, 74200], [39, 90500], [40, 129001]]) {
    const meta = { round: 1, tick, simTime: ms, paused: !!paused, inputEpoch: 0, phase: 'playing',
      blueKills: 0, redKills: 0, countdown: 0, winner: null, reason: '', events: [] };
    const message = decodeStateBin(encodeStateBin({ meta, world: snap }, { includeSlow: true, slowSeq: 1 }));
    handleNetMessage(ctrl, message);
    if (tick !== 8) updateMatchWeather(host.weather, (ms - .36) / 1000);
    assert.equal(ctrl.match.tick, tick === 8 ? 9 : tick);
    assert.deepEqual(peer.weather, host.weather);
    assert.equal(isOnWater(peer, POOL), isOnWater(host, POOL));
  }
});

test('the same patch of silt changes takeoff, feather clearance and elemental damage for either side', () => {
  const leap = getHeroKit(8)[1], feather = getHeroKit(1)[0];
  for (const team of teams) {
    const w = new SimulationWorld();
    w.startSolo({ heroIdx: 4, coreMod: 0, team, rosterSeed: 53 });
    const dragon = w.getLocalMech();
    const bird = { ...dragon, ownSkill: 'blaze' };
    const lip = teamPoint(POOL.x - 17, POOL.y + 44, team);
    const upland = teamPoint(POOL.x + 116, POOL.y - 93, team);
    for (const [t, wet, range] of [
      [0, false, 195], [19, false, 195], [44, true, 320], [62, true, 320], [88, false, 320],
    ]) {
      updateMatchWeather(w.weather, t);
      // Night flight off the exposed lip is not a new water source.
      assert.equal(dashRange(w, lip, leap), range);
      assert.equal(canFlyOverWall(w, lip, feather), wet);
      assert.equal(heroDamage(w, dragon, lip, 50, {}), wet ? 60 : 50);
      assert.equal(heroDamage(w, bird, lip, 50, {}), wet ? 50 : 60);
      assert.equal(isOnWater(w, upland), false);
    }
    Object.assign(dragon, upland, { frostTimer: 2 });
    assert.ok(isOnWater(w, upland));
    w.zones.push({ kind: 'bank', ...upland, life: 3, delay: 0, radius: 50 });
    assert.equal(isOnWater(w, upland), false);
    assert.equal(dashRange(w, upland, leap), 195);
    assert.equal(canFlyOverWall(w, upland, feather), false);
  }
});

test('dawn is gradual, ends on the daylight palette and never changes how much water is present', () => {
  const sky = {};
  for (const [sec, lit] of [[0, 0], [60, 0], [92, 0], [112, 1], [128, 0], [240, 1]]) {
    updateMatchWeather(sky, sec);
    assert.equal(sky.dawn, lit);
    if (lit) assert.equal(sky.level, 0);
  }
  let prev = 0;
  for (let i = 920; i <= 1280; i++) {
    updateMatchWeather(sky, i / 10);
    assert.ok(Math.abs(sky.dawn - prev) < .01);
    prev = sky.dawn;
  }
});
