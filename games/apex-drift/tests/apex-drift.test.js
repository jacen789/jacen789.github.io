import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CIRCUITS,
  createDailyCircuit,
  buildTrackGeometry,
  computeGhostSectorTimes,
  createRaceSession,
  stepRace,
  sampleGhostAt,
  formatRaceTime,
  summarizeRace,
  applyRaceResult,
  createDefaultRecords,
} from '../js/engine.js';

test('apex-drift builds smooth closed circuit geometry and deterministic daily circuits', () => {
  const geom = buildTrackGeometry(CIRCUITS[0]);
  assert.ok(geom.samples.length === CIRCUITS[0].points.length * 20);
  assert.ok(geom.totalLength > 2000);

  const d1 = createDailyCircuit('2026-12-20');
  const d2 = createDailyCircuit('2026-12-20');
  const d3 = createDailyCircuit('2026-12-21');
  assert.deepEqual(d1.points, d2.points);
  assert.notDeepEqual(d1.points, d3.points);
});

test('apex-drift countdown transitions to racing, drifts charge nitro, and nitro triggers boost', () => {
  const session = createRaceSession('neon-oval');
  assert.equal(session.phase, 'countdown');

  for (let i = 0; i < 60; i += 1) stepRace(session, 0.05, {});
  assert.equal(session.phase, 'racing');

  // Accelerate along opening straightaway up to drift speed
  for (let i = 0; i < 16; i += 1) stepRace(session, 0.05, { throttle: true });
  assert.ok(session.car.speed > 180);

  // Hold drift + steer -> charges nitro and builds drift score
  const nitroBefore = session.car.nitro;
  for (let i = 0; i < 20; i += 1) stepRace(session, 0.05, { throttle: true, right: true, drift: true });
  assert.ok(session.car.nitro > nitroBefore);
  assert.ok(session.driftScore > 0);
  assert.ok(session.skids.length > 0);

  // Trigger nitro boost
  stepRace(session, 0.05, { throttle: true, nitro: true });
  assert.ok(session.car.nitroActiveSec > 0);
});

test('apex-drift awards apex clipping nitro bonus and computes ghost sector splits', () => {
  const geom = buildTrackGeometry(CIRCUITS[1]); // harbor-hairpins has sharp bends
  const sharp = geom.samples.find((s) => s.curvature >= 0.06);
  assert.ok(sharp, 'Circuit must contain high-curvature apex sample');

  const s1Sample = geom.samples[Math.floor(geom.samples.length * 0.3)];
  const s2Sample = geom.samples[Math.floor(geom.samples.length * 0.6)];
  const ghost = [
    [0, geom.samples[0].x, geom.samples[0].y, geom.samples[0].heading],
    [4.2, s1Sample.x, s1Sample.y, s1Sample.heading],
    [8.8, s2Sample.x, s2Sample.y, s2Sample.heading],
  ];
  const sectors = computeGhostSectorTimes(geom, ghost);
  assert.equal(sectors[1], 4.2);
  assert.equal(sectors[2], 8.8);

  const session = createRaceSession('harbor-hairpins', { ghostFrames: ghost });
  session.phase = 'racing';
  session.car.x = sharp.x + sharp.nx * (geom.roadHalfWidth * 0.6);
  session.car.y = sharp.y + sharp.ny * (geom.roadHalfWidth * 0.6);
  session.car.heading = sharp.heading;
  session.car.vx = Math.cos(sharp.heading) * 240;
  session.car.vy = Math.sin(sharp.heading) * 240;
  session.car.speed = 240;
  session.car.nitro = 20;
  stepRace(session, 0.02, { throttle: true, right: true, drift: true });
  assert.equal(session.apexClips, 1);
  assert.ok(session.events.some((ev) => ev.type === 'apex'));
  assert.ok(session.car.nitro >= 45);
});

test('apex-drift interpolates ghost car poses and persists track bests & ghost frames', () => {
  const ghost = [
    [0, 0, 0, 0],
    [1, 100, 50, 1],
  ];
  const mid = sampleGhostAt(ghost, 0.5);
  assert.equal(mid.x, 50);
  assert.equal(mid.y, 25);
  assert.equal(formatRaceTime(65.43), '01:05.43');

  const session = createRaceSession('daily', { dateKey: '2026-12-20' });
  session.raceTimeSec = 38.5;
  session.bestLapSec = 12.6;
  session.lapTimes = [13.1, 12.8, 12.6];
  session.driftScore = 950;
  session.bestLapGhost = [[0, 0, 0, 0], [0.5, 50, 0, 0], [1, 100, 0, 0], [1.5, 150, 0, 0], [2, 200, 0, 0]];

  const summary = summarizeRace(session);
  assert.equal(summary.medal, 'GOLD');
  const { records, isNewTrackBest } = applyRaceResult(createDefaultRecords(), summary);
  assert.equal(isNewTrackBest, true);
  assert.equal(records.goldMedals, 1);
  assert.equal(records.dailyDate, '2026-12-20');
  assert.ok(Array.isArray(records.ghosts.daily));
});
