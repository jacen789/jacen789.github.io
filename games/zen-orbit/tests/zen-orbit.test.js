import test from 'node:test';
import assert from 'node:assert/strict';

import {
  STAGES, createDailyStage, createOrbitState, launchProbe,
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

test('zen-orbit gravity curves trajectory, warps through wormholes, retains lastTrail, and updates records', () => {
  const state = createOrbitState(1);
  const preview = predictTrajectory(state.stage, 360, -90, 60);
  assert.ok(preview.length > 20);
  // Planet below y=390 curves the probe downward (y increases relative to straight line)
  const linearEndY = state.stage.start[1] + (-90) * (preview.length - 1) * 0.025;
  assert.ok(preview[preview.length - 1][1] > linearEndY, 'Gravity should bend orbit toward planet');

  assert.equal(launchProbe(state, 360, -90), true);
  assert.equal(state.phase, 'flying');
  assert.equal(state.shots, 1);
  for (let i = 0; i < 40; i += 1) stepOrbit(state, 0.04);
  assert.ok(state.trail.length > 5);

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

  const next = applyClearToRecords(createDefaultRecords(), state.stage, 1800, true);
  assert.equal(next.bestScore, 1800);
  assert.equal(next.oneShotClears, 1);
  assert.deepEqual(next.clearedStages, [1]);
});
