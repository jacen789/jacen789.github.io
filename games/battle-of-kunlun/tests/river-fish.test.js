import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_PORTALS, ARENA_TURRETS, ARENA_WILDLIFE, LANES, WORLD_H, WORLD_W, laneHalfWidth, riverPoint,
} from '../js/core/constants.js';
import { laneProjection } from '../js/core/lanes.js';
import { hasWaterPath, isOnWater } from '../js/core/valley.js';
import { alertRadius, inWildStrike, waveConnected } from '../js/core/wild-strike.js';
import { damageNeutral, stepNeutrals } from '../js/engine/neutrals.js';
import { drawWildWarning } from '../js/render/wild-warning.js';
import { stageWildStrike } from '../js/render/wild-strike.js';
import { wildFootprint } from '../js/engine/wild-hunt.js';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { TrainingGround } from '../js/ui/practice.js';
import { validBattleEntry } from '../js/core/battle-log.js';

const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function hunt(team) {
  const w = createPracticeWorld({ heroIdx: 10, team, coreMod: 0, scene: 'jungle', campKind: 'heluo' });
  return { w, fish: w.practice.camp, pilot: w.getLocalMech() };
}

test('shoals swim in mirrored bends and never extend the alert area into a gate, road, tower or adjacent nest', () => {
  const { w } = hunt(0);
  const homes = ARENA_WILDLIFE.filter(m => m.kind === 'heluo');
  assert.deepEqual(ARENA_WILDLIFE.slice(18), homes);
  assert.equal(homes.length, 4);
  for (const home of homes) {
    const r = alertRadius(home);
    for (const gate of ARENA_PORTALS) assert.ok(d(home, gate) > r + gate.r + 60);
    for (const t of ARENA_TURRETS) assert.ok(d(home, t) > r + t.attackRange + 60);
    for (const lane of LANES) {
      assert.ok(Math.sqrt(laneProjection(home, lane, 0).offsetSq) > r + laneHalfWidth(lane, home) + 32);
    }
    for (const neighbor of ARENA_WILDLIFE) if (neighbor !== home && !neighbor.parentId) {
      assert.ok(d(home, neighbor) > r + alertRadius(neighbor));
    }
  }
  w.mechs = [];
  const fish = w.neutrals.filter(m => m.kind === 'heluo');
  for (let k = 0; k < 240; k++) {
    w.simTime += .05;
    stepNeutrals(w, .05);
    for (const [i, m] of fish.entries()) {
      const twin = fish[3 - i];
      assert.ok(Math.abs(m.x + twin.x - WORLD_W) < .001);
      assert.ok(Math.abs(m.y + twin.y - WORLD_H) < .001);
      assert.ok(hasWaterPath(w, m, homes[i]));
      assert.ok(d(m, homes[i]) < 33);
      assert.ok(!m.aggroTargetId && !m.strike);
    }
  }
  assert.ok(fish.every((m, i) => d(m, homes[i]) > 20));
});

test('cutting water after the tell cancels the whole crest, even with both endpoints still wet', () => {
  for (const team of [0, 1]) for (const hz of [24, 60]) {
    for (const mode of ['open', 'dry', 'bank', 'expired', 'shield', 'evade']) {
      const { w, fish, pilot } = hunt(team);
      const start = { x: pilot.x, y: pilot.y }, hp = pilot.hp;
      for (let i = 0; i < hz / 2; i++) w.simulate(1 / hz);
      assert.ok(fish.strike.remaining > 0);
      assert.equal(pilot.hp, hp);
      assert.ok(inWildStrike(fish, pilot, w));
      const middle = { x: (pilot.x + fish.x) / 2, y: (pilot.y + fish.y) / 2 };
      if (mode === 'shield') Object.assign(pilot, { shieldTimer: 1, shieldCharges: 1 });
      if (mode === 'evade') {
        pilot.x += team ? -57 : 57;
        pilot.y += team ? 57 : -57;
      }
      if (['bank', 'dry', 'expired'].includes(mode)) {
        w.zones.push({ ...wildFootprint('earth_boar', fish.id, middle), radius: 16,
          kind: mode === 'dry' ? 'dry' : 'bank', life: mode === 'expired' ? .05 : 3 });
        w.zones.push(wildFootprint('flood_ape', fish.id, middle));
        assert.ok(isOnWater(w, fish) && isOnWater(w, pilot));
        assert.equal(waveConnected(w, fish), false);
        // Both the marker and the travelling crest must stop on this
        // frame, before the next simulation tick resolves the strike.
        const bodies = [];
        drawWildWarning({}, fish, { world: w });
        stageWildStrike({}, fish, { world: w }, bodies);
        assert.equal(bodies.length, 0);
        assert.equal(inWildStrike(fish, pilot, w), false);
      }
      for (let i = 0; i < hz * .7; i++) w.simulate(1 / hz);
      const hit = mode === 'open' || mode === 'expired';
      assert.equal(hp - pilot.hp, hit ? 12 : 0, mode);
      if (mode !== 'evade') assert.ok(Math.abs(d(pilot, start) - (hit ? 48 : 0)) < .05, mode);
      if (mode === 'shield') assert.equal(pilot.shieldCharges, 0);
    }
  }
});

test('a dry attacker can lure the fish only after the waterway reaches the bank', () => {
  for (const team of [0, 1]) {
    const { w, fish, pilot } = hunt(team);
    const sign = team === 0 ? -1 : 1;
    Object.assign(pilot, riverPoint(sign * 1780, sign * 185));
    assert.ok(!isOnWater(w, pilot));
    damageNeutral(w, fish, 1, pilot.id);
    for (let i = 0; i < 30; i++) stepNeutrals(w, 1 / 60);
    assert.equal(fish.aggroTargetId, null);
    assert.equal(fish.strike, null);
    w.zones.push(wildFootprint('flood_ape', 'wet', pilot));
    assert.ok(hasWaterPath(w, fish, pilot));
    damageNeutral(w, fish, 1, pilot.id);
    for (let i = 0; i < 45; i++) stepNeutrals(w, 1 / 60);
    assert.ok(fish.strike?.remaining > 0);
    assert.ok(inWildStrike(fish, pilot, w));
    w.zones.length = 0;
    for (let i = 0; i < 45; i++) stepNeutrals(w, 1 / 60);
    assert.equal(pilot.hp, pilot.maxHp);
    assert.equal(pilot.pulsePushTime, 0);
  }
});

test('a witnessed hunt pays once, leaves no buff or pickup and respawns without a pending strike', () => {
  const { w, pilot, fish } = hunt(0);
  w.practice = null;
  w.hasSight = team => team === 0;
  const start = pilot.powerLen;
  stepNeutrals(w, .1);
  stepNeutrals(w, .05);
  assert.ok(fish.strike);
  damageNeutral(w, fish, 800, pilot.id);
  damageNeutral(w, fish, 800, pilot.id);
  assert.equal(pilot.powerLen - start, 4);
  assert.equal(fish.respawnTimer, 36);
  assert.ok(!fish.strike && !fish.dropTime && !pilot.blueBuffTimer && !pilot.redBuffTimer);
  assert.equal(w.battleLogs[0].length, 1);
  assert.equal(w.battleLogs[1].length, 0);
  const [row] = w.battleLogs[0];
  assert.ok(validBattleEntry(row, 0));
  assert.equal(row.target, 'heluo');
  pilot.x = pilot.y = WORLD_W / 2;
  for (let i = 0; i < 361; i++) stepNeutrals(w, .1);
  assert.ok(fish.alive && !fish.strike && fish.hp === fish.maxHp);
});


function fordTrial(team, heroIdx, wetStart, hz = 30) {
  const w = createPracticeWorld({ heroIdx, team, coreMod: 0, scene: 'jungle', campKind: 'heluo', wetStart });
  const pilot = w.getLocalMech(), fish = w.practice.camp;
  const trial = Object.assign(Object.create(TrainingGround.prototype), { world: w, camp: fish, help: {} });
  const until = seconds => {
    while (w.simTime + 1e-7 < seconds) w.advanceFrame(1 / hz);
    trial.feedback(pilot);
    return trial.help.textContent;
  };
  return { w, pilot, fish, until };
}

test('the first wave leaves both pilots at the same point but only submerged rock lets the fish pursue', () => {
  for (const team of [0, 1]) for (const hz of [30, 60]) {
    const dry = fordTrial(team, 10, false, hz);
    const wet = fordTrial(team, 10, true, hz);
    assert.match(dry.until(1.5), /踏上白石/);
    assert.match(wet.until(1.5), /水漫白石/);
    assert.ok(d(dry.pilot, wet.pilot) < .01);
    for (const scene of [dry, wet]) {
      const { w, pilot, fish, until } = scene;
      assert.ok(w.practice.ford && !w.practice.weather);
      assert.equal(pilot.maxHp - pilot.hp, 12);
      assert.equal(isOnWater(w, pilot), scene === wet);
      assert.equal(hasWaterPath(w, fish, pilot), scene === wet);
      assert.equal(Boolean(fish.aggroTargetId), scene === wet);
      until(3);
      assert.equal(pilot.maxHp - pilot.hp, scene === wet ? 24 : 12);
      // Run past the point where the match waterline would be changing.
      w.simTime = 28;
      w.advanceFrame(1 / hz);
      const sky = updateMatchWeather({}, scene === wet ? 40 : 0);
      for (const key of ['phase', 'rain', 'night', 'level', 'front']) assert.equal(w.weather[key], sky[key]);
    }
  }
});

test('a spell can restore the fish route or cut a wave in flight, but cannot undo a hit', () => {
  for (const team of [0, 1]) {
    for (const [hero, slot, cue] of [[10, 0, '衔石'], [13, 1, '蒸泽']]) {
      for (const late of [false, true]) {
        const { w, pilot, fish, until } = fordTrial(team, hero, true);
        assert.ok(until(late ? 2.6 : 2.1).includes(cue));
        assert.ok(fish.strike.remaining > 0);
        assert.ok(castPracticeSkill(w, slot));
        until(3.1);
        assert.ok(!hasWaterPath(w, fish, pilot));
        assert.equal(pilot.maxHp - pilot.hp, late ? 24 : 12);
      }
    }
    for (const [hero, slot, cue] of [[4, 0, '引水'], [15, 1, '涌泉']]) {
      const { w, pilot, fish, until } = fordTrial(team, hero, false);
      assert.ok(until(1.4).includes(cue));
      assert.ok(!hasWaterPath(w, fish, pilot));
      assert.ok(castPracticeSkill(w, slot));
      assert.match(until(1.85), /水漫白石/);
      assert.ok(hasWaterPath(w, fish, pilot));
      until(3.1);
      assert.equal(pilot.maxHp - pilot.hp, 24);
    }
  }
});

test('no offscreen fish advice or weather leak after changing drills', () => {
  const { w, until } = fordTrial(0, 10, true);
  w.hasSight = () => false;
  assert.equal(until(.4), '回石梁找鱼');
  const other = createPracticeWorld({ heroIdx: 10, team: 0, coreMod: 0, scene: 'jungle', campKind: 'flood_ape', wetStart: true });
  assert.ok(!other.weather && !other.practice.ford && !other.practice.weather);
});
