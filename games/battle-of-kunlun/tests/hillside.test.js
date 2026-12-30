import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA_BUSHES, WORLD_H, WORLD_W } from '../js/core/constants.js';
import { DEPOSITS, looseGround, moisture, warmth } from '../js/core/hillside.js';
import { rainfall, sunshine, updateMatchWeather } from '../js/core/river-weather.js';
import { dryReeds, regrowthRate, stubbleAt } from '../js/core/reeds.js';
import { dailyActivity } from '../js/core/wild-habits.js';
import { kindle } from '../js/core/world-reactions.js';
import { isOnWater, soilSlip, terrainStride, walkingStride } from '../js/core/water-surface.js';
import { predictKnockback, teamPoint } from '../js/core/valley.js';
import { leaveRainPool, stepBeastSkills } from '../js/engine/beast-skills.js';
import { advancePulseKnockback, queuePulseKnockback } from '../js/engine/unit.js';
import { SimulationWorld } from '../js/engine/world.js';
import { fieldMix } from '../js/audio/valley-sound.js';

const sky = t => updateMatchWeather({}, t);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' vs ' + b);

test('slide the sun around the ridge, skip to the next watch and turn either bank without changing the forecast', () => {
  const a = ARENA_BUSHES[24];
  assert.ok(sunshine(sky(120), a.x, a.y) < sunshine(sky(6), a.x, a.y) * .5);
  assert.ok(warmth(sky(120), a.x, a.y) < warmth(sky(6), a.x, a.y));
  for (const t of [4, 11, 29, 45, 63, 79, 100, 116]) {
    const now = sky(t);
    for (const { x, y } of [...DEPOSITS, ...ARENA_BUSHES]) {
      for (const sample of [rainfall, sunshine, warmth, moisture, looseGround]) {
        near(sample(now, x, y), sample(now, WORLD_W - x, WORLD_H - y));
      }
    }
  }
});

test('a real shower can leave dry cover across a ridge. Fire, sound, foraging and landing all read its local rain', () => {
  for (const team of [0, 1]) {
    const lee = ARENA_BUSHES[2 + team], open = ARENA_BUSHES[4 + team];
    const w = { weather: sky(29), zones: [], obstacles: [], bushes: [open, lee], state: 'playing' };
    assert.ok(fieldMix(w, lee).rain < fieldMix(w, open).rain * .3);
    const habit = p => dailyActivity('blue_buff', w.weather, { homeX: p.x, homeY: p.y });
    assert.deepEqual([habit(lee), habit(open)], ['seek', 'shelter']);
    assert.equal(dryReeds(w, lee), lee);
    assert.equal(dryReeds(w, open), null);
    for (const p of [lee, open]) kindle(w, { x: p.x, y: p.y });
    assert.ok(stubbleAt(w, lee));
    assert.equal(stubbleAt(w, open), null);
    assert.ok(w.zones.some(z => z.kind === 'steam' && z.x === open.x));
    const actor = { x: lee.x, y: lee.y, team };
    leaveRainPool(w, actor);
    assert.equal(isOnWater(w, lee), false);
    Object.assign(actor, { x: open.x, y: open.y });
    leaveRainPool(w, actor);
    assert.equal(isOnWater(w, open), true);
  }
});

test('cold delays growth and the last drops in the soil matter after the rain stops, without conducting lightning', () => {
  const cold = ARENA_BUSHES[24], sheltered = ARENA_BUSHES[2], exposed = ARENA_BUSHES[4];
  assert.ok(regrowthRate({ weather: sky(100) }, cold) < regrowthRate({ weather: sky(4) }, cold));
  const w = { weather: sky(65), zones: [] };
  assert.equal(w.weather.rain, 0);
  assert.ok(!isOnWater(w, exposed) && !isOnWater(w, sheltered));
  assert.ok(regrowthRate(w, exposed) > regrowthRate(w, sheltered) * 2);
  assert.equal(dryReeds(w, exposed), null);
  w.weather = sky(90);
  assert.equal(dryReeds(w, exposed), exposed);
  kindle(w, { x: exposed.x, y: exposed.y });
  w.weather = sky(100);
  stepBeastSkills(w, 2);
  const root = stubbleAt(w, exposed), life = root.life;
  stepBeastSkills(w, 1);
  assert.ok(root.life > life - 1);
});

test('fans reach farther after a gust or a shower. A wet bank catches a loose stride without becoming a stream', () => {
  const sand = { x: 1687, y: 615 };
  const windLip = { x: 1815, y: 645 };
  assert.ok(looseGround(sky(11), windLip.x, windLip.y) < 0);
  assert.equal(looseGround(sky(4), windLip.x, windLip.y), 0);
  const flat = { x: 1656, y: 1394 };
  const w = { weather: sky(4), zones: [] };
  assert.ok(terrainStride(w, sand, .3) < 1);
  assert.equal(terrainStride(w, flat, .3), 1);
  w.weather = sky(45);
  assert.equal(terrainStride(w, sand, .3), 1);
  assert.ok(terrainStride(w, flat, .3) < .95);
  for (const kind of ['minion', 'wild', 'local']) {
    near(walkingStride(w, { ...flat, kind }, 1, 0), terrainStride(w, flat, 0));
  }
  for (const key of ['dashTimer', 'pushTime', 'pulsePushTime']) {
    assert.equal(terrainStride(w, { ...flat, [key]: .1 }, 0), 1);
  }
  assert.ok(!isOnWater(w, flat));
  const bank = { ...flat, radius: 68, kind: 'bank', team: -1, life: 3, delay: 0 };
  w.zones.push(bank);
  assert.equal(soilSlip(w, flat), 0);
  w.hasSight = () => false;
  assert.ok(soilSlip(w, flat, 0) > .5);
  bank.kind = 'flood';
  assert.ok(isOnWater(w, flat));
  assert.equal(soilSlip(w, flat), 0);
});

test('the same aimed shove is absorbed by sand, slides over mud, then stops at the preview on either side', () => {
  for (const team of [0, 1]) for (const [x, y, time, type] of [[1687, 615, 4, 'sink'], [1656, 1394, 45, 'slide']]) {
    const w = new SimulationWorld();
    const m = w.startSolo({ heroIdx: 1, team, rosterSeed: 42 });
    Object.assign(m, teamPoint(x, y, team), { body: [], spawnProtectTimer: 0 });
    const source = teamPoint(x - 120, y, team);
    const events = [];
    Object.assign(w, { mechs: [m], structures: [], neutrals: [], weather: sky(time), onFieldEvent: e => events.push(e.kind) });
    const plan = predictKnockback(w, m, source, 56, 145, team);
    assert.equal(plan.wet, false);
    const travel = Math.abs(plan.x - m.x);
    assert.ok(type === 'slide' ? travel > 64 : travel < 50);
    assert.ok(queuePulseKnockback(m, source, 56, 145, null, w));
    advancePulseKnockback(m, .25, w.mechs, w.structures, w);
    near(m.x, plan.x);
    near(m.y, plan.y);
    assert.deepEqual(events, [type]);
  }
});
