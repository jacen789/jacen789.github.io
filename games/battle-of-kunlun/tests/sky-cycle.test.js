import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_OBSTACLES, TEAM_BLUE, TEAM_RED, WORLD_H, WORLD_W, riverPoint } from '../js/core/constants.js';
import { WEATHER_PERIOD, updateMatchWeather, updateWeather, windStride, valleyWind, windReach, snowCover } from '../js/core/river-weather.js';
import { enterCombat, hiddenFrom, pilotSight, teamSees } from '../js/core/team-sight.js';
import { dailyActivity, habitText } from '../js/core/wild-habits.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { turnSky, visitWeather } from '../js/engine/roaming.js';
import { stepMechTurnAndMove } from '../js/engine/unit.js';
import { GuestSyncState } from '../js/net/guest-sync.js';

const at = t => updateMatchWeather({}, t);
const visit = team => createPracticeWorld({ scene: 'roam', team, heroIdx: 9, coreMod: 0 });

test('the second morning differs, every forecast is reproducible and the short lesson stays independent', () => {
  assert.equal(at(12).condition, 'wind');
  assert.equal(at(12 + WEATHER_PERIOD / 2).condition, 'mist');
  assert.equal(at(100 + WEATHER_PERIOD / 2).condition, null);
  assert.equal(updateWeather({}, 12).condition, undefined);
  const all = new Set();
  for (let ms = 0; ms < WEATHER_PERIOD * 1000; ms += 137) {
    const t = ms / 1000, sky = at(t);
    assert.deepEqual(sky, at(t + WEATHER_PERIOD + .00045));
    assert.ok(sky.strength >= 0 && sky.strength <= 1);
    assert.ok(sky.arrival > sky.conditionLeft);
    assert.equal(at(t + sky.arrival).condition, sky.incoming);
    if (sky.condition) {
      all.add(sky.condition);
      assert.equal(at(t + sky.conditionLeft).condition, null);
      if (sky.condition === 'storm') assert.ok(sky.rain >= .25);
    }
  }
  assert.deepEqual([...all], ['wind', 'storm', 'mist', 'snow']);
});

test('gusts, thunder, fog and snow ebb within a front, without resetting water or tracks', () => {
  for (const [a, b, c] of [[11, 16, 20], [45, 48, 50], [73, 78, 81], [100, 104, 107]]) {
    const peak = at(a), lull = at(b), tail = at(c);
    assert.equal(peak.condition, lull.condition);
    assert.equal(peak.condition, tail.condition);
    assert.ok(peak.strength > tail.strength - .01 && tail.strength > lull.strength + .2);
  }
  assert.equal(at(45).level, at(48).level);
  assert.ok(at(45).rain > at(48).rain && at(48).rain > .25);
  assert.equal(snowCover(at(104)), snowCover(at(100)));
  assert.equal(dailyActivity('red_buff', at(100)), 'shelter');
  assert.equal(dailyActivity('red_buff', at(104)), 'seek');
  assert.equal(dailyActivity('red_buff', at(107)), 'shelter');
});

test('two slopes facing the same gust differ in its lee, for feet and projectiles on both banks', () => {
  const sky = at(11);
  for (const id of [32, 33, 48, 49]) {
    const rock = ARENA_OBSTACLES[id], k = Math.sign(rock.y - rock.x);
    const angle = k > 0 ? -Math.PI / 4 : .75 * Math.PI;
    const lee = { x: rock.x + k * 56, y: rock.y - k * 56 };
    const hill = { x: rock.x - k * 56, y: rock.y + k * 56 };
    const flow = valleyWind(sky, lee.x, lee.y);
    assert.ok(Math.abs(flow) < .18 && Math.sign(flow) === k);
    assert.ok(windStride(sky, hill, angle) - windStride(sky, lee, angle) > .08);
    assert.ok(windReach(sky, hill, angle, 500) - windReach(sky, lee, angle, 500) > 25);
    assert.ok(Math.abs(valleyWind(sky, WORLD_W - lee.x, WORLD_H - lee.y) + flow) < 1e-8);
  }
});

test('low banks catch thin fog, high plateaus and dry footprints remain clear', () => {
  const sky = at(73), w = { weather: sky, zones: [] };
  for (const sign of [1, -1]) {
    const point = across => ({ ...riverPoint(0, sign * across), heroIdx: 1, team: sign < 0 ? 0 : 1 });
    const reach = across => pilotSight(sky, point(across), w);
    assert.ok(reach(0) < reach(240) && reach(240) < reach(390));
    assert.ok(reach(390) < reach(880));
    assert.equal(reach(880), pilotSight(sky));
    w.zones.push({ ...point(240), kind: 'dry', radius: 50, delay: 0, life: 3 });
    assert.equal(reach(240), reach(880));
    w.zones.length = 0;
  }
});

test('wind follows the actual step on each bank and the guest moves the same distance', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const w = visit(team);
    const u = w.getLocalMech();
    const dir = team === TEAM_BLUE ? -Math.PI / 4 : Math.PI * .75;
    assert.ok(visitWeather(w, 'wind', true));
    const pos = riverPoint(420, team === TEAM_BLUE ? 930 : -930);
    Object.assign(u, pos, { body: [], angle: dir, targetAngle: dir, moveThrottle: 1 });
    w.obstacles = [];
    assert.equal(windStride(w.weather, u, dir), 1.1);
    assert.equal(windStride(w.weather, u, dir + Math.PI), 1);
    assert.equal(windStride(w.weather, riverPoint(200), dir), 1);
    // Flat floodplain: a bait and retreat with equal input is reversible.
    const shore = riverPoint(200, team ? -245 : 245);
    assert.equal(windStride(w.weather, shore, dir), 1);
    assert.equal(windStride(w.weather, shore, dir + Math.PI), 1);
    for (const key of ['dashTimer', 'pulsePushTime']) {
      assert.equal(windStride(w.weather, { ...u, [key]: 1 }, dir), 1);
    }
    const sync = new GuestSyncState();
    // The initial guest leads by its 45 ms buffer plus half of a 30 ms ping.
    const dt = .06;
    sync.stepGuestPrediction(w, dt, pos.x, pos.y, dir);
    sync.stepGuestPrediction(w, dt, pos.x, pos.y, dir);
    const dist = Math.hypot(sync.pred.x - pos.x, sync.pred.y - pos.y);
    Object.assign(u, pos);
    stepMechTurnAndMove(u, dt, w.getBaseSpeedPx(), undefined, dir, 1, null, w);
    assert.ok(dist > 0 && Math.abs(Math.hypot(u.x - pos.x, u.y - pos.y) - dist) < .01);
  }
});

test('fog and lightning follow actual water, while brush, walls, exposure and soldiers retain their rules', () => {
  for (const team of [0, 1]) for (const name of ['mist', 'storm']) {
    const fog = name === 'mist';
    const target = { x: 1800, y: 1800, team: 1 - team, heroIdx: 8 };
    const dist = fog ? 441 : 541;
    const scout = { team, x: team ? WORLD_W - 1800 - dist : 1800 + dist, y: WORLD_H / 2 };
    const w = { weather: at(fog ? 76 : 50), mechs: [scout, target], obstacles: [], zones: [] };
    w.hasSight = (side, p) => teamSees(w, side, p);
    assert.equal(pilotSight(w.weather, target, w), fog ? 400 : 560);
    assert.equal(hiddenFrom(w, target, team), fog);
    const dry = { x: target.x, y: target.y, kind: 'bank', radius: 42, delay: 0, life: 1 };
    w.zones.push(dry);
    assert.equal(hiddenFrom(w, target, team), !fog);
    w.zones.length = 0;
    w.minions = [{ ...target, alive: true, team }];
    assert.ok(!hiddenFrom(w, target, team));
    w.minions.length = 0;
    enterCombat(target);
    assert.ok(!hiddenFrom(w, target, team));
    w.obstacles = [{ x: (scout.x + target.x) / 2, y: 1800, r: 35 }];
    assert.ok(hiddenFrom(w, target, team));
    w.obstacles.length = 0;
    w.isMechStealthedFrom = () => true;
    assert.ok(hiddenFrom(w, target, team));
    // A spring on dry land can also catch the light or collect mist.
    target.combatDelay = 0;
    target.y = 780;
    const reach = pilotSight(w.weather);
    assert.equal(pilotSight(w.weather, target, w), reach);
    w.zones.push({ ...dry, kind: 'flood', y: target.y });
    assert.equal(pilotSight(w.weather, target, w), fog ? 400 : 560);
    w.zones.push({ ...dry, kind: 'dry', y: target.y });
    assert.equal(pilotSight(w.weather, target, w), reach);
  }
});

test('choosing a sky preserves ground, timers and position, and a real family returns to shelter in snow', () => {
  const w = visit(TEAM_BLUE), u = w.getLocalMech();
  const before = [u.x, u.y, w.simTime];
  const coast = w.zones;
  u.skillCooldowns[0] = 3;
  assert.ok(!visitWeather(w, '__proto__', true));
  assert.ok(!visitWeather({}, 'snow'));
  assert.ok(visitWeather(w, 'snow', true));
  assert.ok(visitWeather(w, 'night'));
  assert.equal(w.practice.roam.hold, true);
  assert.equal(w.zones, coast);
  assert.equal(u.skillCooldowns[0], 3);
  assert.deepEqual([u.x, u.y, w.simTime], before);
  assert.equal(dailyActivity('red_buff', w.weather), 'seek');
  const family = w.neutrals.filter(c => c.kind === 'red_buff' || c.parentId &&
    w.neutrals.some(p => p.id === c.parentId && p.kind === 'red_buff'));
  assert.ok(family.length > 2);
  for (let i = 0; i < 60; i++) w.simulate(.025);
  assert.ok(visitWeather(w, 'snow'));
  for (let i = 0; i < 160; i++) w.simulate(.025);
  assert.ok(family.every(c => c.habit === 'shelter' && habitText(c, w.weather) === '避雪'));
  assert.equal(dailyActivity('overlord', w.weather), 'prowl');
  turnSky(w);
  assert.equal(w.weather.phase, '黎明');
  turnSky(w);
  assert.equal(w.weather.condition, 'mist');
});
