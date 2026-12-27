import test from 'node:test';
import assert from 'node:assert/strict';
import { TEAM_BLUE, TEAM_RED, isInRiver } from '../js/core/constants.js';
import { POOL, updateMatchWeather, updateWeather } from '../js/core/river-weather.js';
import { SECTIONS, aboveWater, fordOutline, fordPoint, fordTip } from '../js/core/stone-ford.js';
import { hasWaterPath, isOnWater, naturalWater, predictKnockback, teamPoint } from '../js/core/valley.js';
import { waveConnected } from '../js/core/wild-strike.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';

const teams = [[TEAM_BLUE, 1], [TEAM_RED, -1]];
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
function advance(w, ticks) {
  for (let i = 0; i < ticks; i++) w.advanceFrame(1 / 60);
}

test('both stone slopes reveal their crests before the foot, on the same line that is drawn', () => {
  for (const [, side] of teams) {
    const w = { weather: {} };
    const rock = fordPoint(0, 0, side);
    assert.equal(isOnWater({}, rock), true, 'a practice without a visible slope keeps the river');
    for (const t of [0, 23, 26, 28, 31, 36, 62, 74, 78, 83, 88, 128]) {
      const sky = updateMatchWeather(w.weather, t);
      const rim = fordOutline(sky, side);
      const edge = fordTip(sky);
      if (t === 0 || t >= 88) assert.equal(rim.length, 2 * SECTIONS.length);
      if (t === 36 || t === 62) assert.equal(rim.length, 0);
      for (const p of rim) assert.ok(aboveWater(sky, p.x, p.y));
      for (let s = -100; s <= 110; s += 3) {
        const p = fordPoint(s, 0, side);
        assert.ok(isInRiver(p.x, p.y));
        assert.equal(isOnWater(w, p), s > edge);
      }
      if (rim.length && rim.length < SECTIONS.length * 2) {
        const a = rim[rim.length / 2 - 1], b = rim[rim.length / 2];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        assert.ok(!isOnWater(w, mid));
        assert.ok(isOnWater(w, { x: mid.x - .006 * side, y: mid.y + .008 * side }));
      }
    }
  }
});

test('the last sliver of rock stops a wave in either direction even between two six-unit samples', () => {
  for (const [, side] of teams) {
    const w = { weather: {} };
    for (const [t, covered] of [[0, false], [28, false], [29, true], [62, true], [78, false]]) {
      updateMatchWeather(w.weather, t);
      for (const offset of [-49.001, -48.999]) {
        const a = fordPoint(-26, offset, side), b = fordPoint(30, offset, side);
        assert.ok(isOnWater(w, a) && isOnWater(w, b));
        const expected = covered || offset < -49;
        assert.equal(hasWaterPath(w, a, b), expected);
        assert.equal(hasWaterPath(w, b, a), expected);
        assert.equal(waveConnected(w, { ...a, strike: b }), expected);
      }
    }
  }
});

test('either team can cover the ford temporarily, but a bank or drought still cuts the channel', () => {
  for (const [, side] of teams) {
    const a = fordPoint(-5, -76, side), b = fordPoint(-5, 76, side);
    const centre = fordPoint(-5, 0, side);
    const w = { weather: updateMatchWeather({}, 0) };
    assert.ok(!hasWaterPath(w, a, b));
    const patch = { ...centre, radius: 70, life: 1, delay: 0 };
    for (const kind of ['flood', 'marsh']) {
      w.zones = [{ ...patch, kind }];
      assert.ok(hasWaterPath(w, a, b));
      assert.equal(naturalWater(w.weather, centre.x, centre.y), false);
      w.zones[0].life = 0;
      assert.ok(!hasWaterPath(w, a, b));
    }
    w.mechs = [{ ...centre, frostTimer: 2 }];
    assert.ok(hasWaterPath(w, a, b));
    w.mechs[0].dead = true;
    assert.ok(!hasWaterPath(w, a, b));
    w.streams = [{ x1: a.x, y1: a.y, x2: b.x, y2: b.y, life: 1, radius: 12 }];
    assert.ok(hasWaterPath(w, a, b));
    for (const kind of ['dry', 'bank']) {
      w.zones = [{ ...patch, kind, radius: 4, delay: .1 }];
      assert.ok(hasWaterPath(w, a, b));
      w.zones[0].delay = 0;
      assert.ok(!hasWaterPath(w, a, b));
    }
  }
});

test('a dry ford still permits night flight but never extends a shove or counts as a wall', () => {
  for (const [team, side] of teams) for (const [t, wet, range] of [
    [0, false, 195], [37, true, 320], [62, true, 320], [90, false, 320], [120, false, 195],
  ]) {
    const w = createPracticeWorld({ heroIdx: 8, team, coreMod: 0 });
    const pilot = w.getLocalMech(), rock = fordPoint(0, 0, side);
    w.mechs = [pilot];
    w.neutrals = [];
    w.weather = updateMatchWeather({}, t);
    w.simTime = t;
    Object.assign(pilot, rock, { spawnProtectTimer: 0 });
    const end = predictKnockback(w, pilot, fordPoint(0, -32, side), 48, 80);
    assert.equal(end.wall, null);
    assert.ok(Math.abs(distance(rock, end) - (wet ? 76.8 : 48)) < 1e-6);
    assert.ok(castPracticeSkill(w, 1, Math.atan2(.6 * side, .8 * side)));
    advance(w, 33);
    assert.ok(Math.abs(distance(rock, pilot) - range) < 1e-6);
  }
});

test('a drum strike can reach past a submerged ford, and a receding waterline cuts a live echo', () => {
  for (const [team, side] of teams) for (const mode of ['dry', 'wet', 'ebb']) {
    const w = createPracticeWorld({ heroIdx: 12, team, coreMod: 0, scene: 'weather', wetStart: mode === 'wet' });
    const [bull, bird] = w.mechs, { camp } = w.practice;
    // The ebb reaches the middle of the ridge at 19.49s on the trial clock.
    if (mode === 'ebb') {
      w.simTime = 19.4;
      updateWeather(w.weather, w.simTime);
    }
    Object.assign(bull, fordPoint(0, -200, side));
    Object.assign(camp, fordPoint(0, -68, side));
    Object.assign(bird, fordPoint(0, 86, side));
    assert.ok(w.hasSight(team, bird) && isOnWater(w, bird) && isOnWater(w, camp));
    assert.ok(castPracticeSkill(w, 0));
    assert.equal(camp.hp, 138);
    assert.equal(w.groundMarks.filter(m => m.source).length, Number(mode !== 'dry'));
    advance(w, 38);
    assert.equal(bird.hp, mode === 'wet' ? 130 : 145);
    assert.equal(w.practice.weather.outcome, { dry: 'single', wet: 'hit', ebb: 'cut' }[mode]);
  }
});

test('repeated stone casts leave a twig in spring water or a drowned ford, never on dry rock', () => {
  for (const [team, side] of teams) for (const place of ['spring', 'rock', 'drowned', 'spell']) {
    const w = createPracticeWorld({ heroIdx: 10, team, coreMod: 0 });
    const bird = w.getLocalMech(), rival = w.mechs.find(unit => unit.team !== team);
    const p = place === 'spring' ? teamPoint(POOL.x, POOL.y, team) : fordPoint(0, 0, side);
    w.mechs = [bird, rival];
    w.weather = updateMatchWeather({}, place === 'drowned' ? 47 : 2);
    w.neutrals = [];
    if (place === 'spell') {
      w.streams = [{ x1: p.x - 60, y1: p.y, x2: p.x + 60, y2: p.y, radius: 45, life: 15 }];
      assert.ok(isOnWater(w, p));
    }
    for (let i = 0; i < 2; i++) {
      Object.assign(rival, p, { spawnProtectTimer: 0 });
      Object.assign(bird, { x: p.x + side * 96, y: p.y + side * 72, spawnProtectTimer: 0 });
      assert.ok(castPracticeSkill(w, 0, Math.atan2(-.6 * side, -.8 * side)));
      const bank = w.zones.at(-1);
      assert.ok(distance(p, bank) < 1);
      for (let tick = 0; tick < 330; tick++) stepBeastSkills(w, 1 / 60);
      assert.equal(Boolean(bank.twig), i === 1 && (place === 'spring' || place === 'drowned'));
      w.simTime += 6;
    }
  }
});
