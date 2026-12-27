import test from 'node:test';
import assert from 'node:assert/strict';
import { TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { POOL, RUN, basin, updateWeather } from '../js/core/river-weather.js';
import { hasWaterPath, isOnWater, teamPoint } from '../js/core/valley.js';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';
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
