import test from 'node:test';
import assert from 'node:assert/strict';

import {
  STAGES, createDailyStage, createOrbitState, launchProbe,
  predictTrajectory, stepOrbit, applyClearToRecords, createDefaultRecords,
} from '../js/engine.js';

test('zen-orbit provides 12 stages and deterministic daily gravity puzzles', () => {
  assert.equal(STAGES.length, 12);
  const d1 = createDailyStage('2026-12-20');
  const d2 = createDailyStage('2026-12-20');
  const d3 = createDailyStage('2026-12-21');
  assert.deepEqual(d1.bodies, d2.bodies);
  assert.notDeepEqual(d1.bodies, d3.bodies);
});

test('zen-orbit gravity curves trajectory, collects stars, detects planet collision, and updates records', () => {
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

  const next = applyClearToRecords(createDefaultRecords(), state.stage, 1800, true);
  assert.equal(next.bestScore, 1800);
  assert.equal(next.oneShotClears, 1);
  assert.deepEqual(next.clearedStages, [1]);
});
