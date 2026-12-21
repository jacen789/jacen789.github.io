import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PROBE_R, STAGES, createDailyStage, createOrbitState, launchProbe,
  predictTrajectory, stepOrbit, applyClearToRecords, createDefaultRecords,
} from '../js/engine.js';

test('zen-orbit provides 15 stages (including wormhole stages) and deterministic daily gravity puzzles', () => {
  assert.equal(STAGES.length, 15);
  assert.ok(STAGES.slice(12).every((s) => Array.isArray(s.portals) && s.portals.length >= 1), 'Stages 13-15 include wormhole portals');
  const d1 = createDailyStage('2026-12-20');
  const d2 = createDailyStage('2026-12-20');
  const d3 = createDailyStage('2026-12-21');
  assert.deepEqual(d1.bodies, d2.bodies);
  assert.notDeepEqual(d1.bodies, d3.bodies);
});

test('zen-orbit keeps all handcrafted and 365 daily stages strictly free of uncollectable stars inside planets', () => {
  for (const stage of STAGES) {
    for (const [sx, sy] of stage.stars) {
      for (const b of stage.bodies) {
        assert.ok(Math.hypot(sx - b.x, sy - b.y) > b.r + PROBE_R, `Stage ${stage.id} star collides with body`);
      }
    }
  }
  const base = Date.UTC(2026, 0, 1);
  for (let day = 0; day < 365; day += 1) {
    const key = new Date(base + day * 86400_000).toISOString().slice(0, 10);
    const stage = createDailyStage(key);
    for (const [sx, sy] of stage.stars) {
      for (const b of stage.bodies) {
        assert.ok(
          Math.hypot(sx - b.x, sy - b.y) >= b.r + PROBE_R + 24,
          `Daily ${key} star (${sx},${sy}) too close to planet (${b.x},${b.y},r=${b.r})`,
        );
      }
    }
  }
});

test('zen-orbit preview matches fixed-step flight, warps through wormholes, enforces goal lock, and rolls daily records', () => {
  const state = createOrbitState(1);
  const preview = predictTrajectory(state.stage, 360, -90, 60);
  assert.ok(preview.length > 20);
  // Planet below y=390 curves the probe downward (y increases relative to straight line)
  const linearEndY = state.stage.start[1] + (-90) * (preview.length - 1) * 0.025;
  assert.ok(preview[preview.length - 1][1] > linearEndY, 'Gravity should bend orbit toward planet');

  // Verify fixed-substep preview parity: 20 preview dots = 0.50s of flight
  assert.equal(launchProbe(state, 360, -90), true);
  assert.equal(state.phase, 'flying');
  assert.equal(state.shots, 1);
  for (let i = 0; i < 20; i += 1) stepOrbit(state, 0.025);
  const [px, py] = preview[20];
  assert.ok(Math.hypot(state.probe.x - px, state.probe.y - py) < 0.05, 'Preview and flight must share identical physics integration');

  // Goal stays locked when stars are uncollected
  const lockedState = createOrbitState(1);
  launchProbe(lockedState, 200, 0);
  lockedState.probe.x = lockedState.stage.goal[0];
  lockedState.probe.y = lockedState.stage.goal[1];
  lockedState.probe.vx = 0;
  lockedState.probe.vy = 0;
  stepOrbit(lockedState, 1 / 240);
  assert.equal(lockedState.phase, 'flying', 'Goal must stay locked until every star is collected');

  // Flight timeout (>12s) triggers lost reset
  lockedState.flightSec = 12.1;
  stepOrbit(lockedState, 1 / 240);
  assert.equal(lockedState.phase, 'crashed');
  assert.ok(lockedState.events.some((ev) => ev.type === 'lost'));

  // Verify wormhole warp on stage 13 (search a valid launch angle that enters portal A)
  const wState = createOrbitState(13);
  let warpShot = null;
  for (let ang = -1.35; ang <= -0.35; ang += 0.05) {
    const vx = Math.cos(ang) * 400;
    const vy = Math.sin(ang) * 400;
    if (predictTrajectory(wState.stage, vx, vy, 90).some((pt) => pt[2] === true)) {
      warpShot = [vx, vy];
      break;
    }
  }
  assert.ok(warpShot, 'Stage 13 must have a trajectory that enters the wormhole portal');
  assert.equal(launchProbe(wState, warpShot[0], warpShot[1]), true);
  let warped = false;
  for (let i = 0; i < 80; i += 1) {
    stepOrbit(wState, 0.03);
    if (wState.events.some((ev) => ev.type === 'warp')) { warped = true; break; }
  }
  assert.equal(warped, true, 'Probe launched along predicted warp shot must warp out of portal B');
  assert.equal(launchProbe(wState, 320, -40), true);
  assert.ok(wState.lastTrail.length > 2, 'Relaunching probe must preserve previous trail ghost');

  const d1 = createDailyStage('2026-12-20');
  const d2 = createDailyStage('2026-12-21');
  let rec = applyClearToRecords(createDefaultRecords(), state.stage, 1800, true);
  assert.equal(rec.bestScore, 1800);
  assert.equal(rec.oneShotClears, 1);
  assert.deepEqual(rec.clearedStages, [1]);
  rec = applyClearToRecords(rec, d1, 2100, true);
  assert.equal(rec.dailyDate, '2026-12-20');
  assert.equal(rec.dailyBest, 2100);
  rec = applyClearToRecords(rec, d2, 1400, false);
  assert.equal(rec.dailyDate, '2026-12-21');
  assert.equal(rec.dailyBest, 1400, 'New UTC day should replace previous dailyBest cleanly');
});
