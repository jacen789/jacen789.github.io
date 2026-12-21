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
  normalizeRecords,
} from '../js/engine.js';
import { DriftAudio } from '../js/audio.js';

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

test('apex-drift preserves faster PB ghost on slow Lap 1, completes 3 laps, clears stale daily ghost on rollover, and uses canonical Synth keys', () => {
  const savedFastGhost = [[0, 0, 0, 0], [4, 50, 0, 0], [8.5, 100, 0, 0]];
  const session = createRaceSession('neon-oval', { ghostFrames: savedFastGhost });
  session.phase = 'racing';
  const samples = session.geometry.samples;
  const finishLap = (lapDuration) => {
    session.furthestCheckpoint = 3;
    session.lastSampleIdx = samples.length - 2;
    session.raceTimeSec += lapDuration;
    session.car.x = samples[1].x;
    session.car.y = samples[1].y;
    session.car.vx = Math.cos(samples[1].heading) * 200;
    session.car.vy = Math.sin(samples[1].heading) * 200;
    session.car.heading = samples[1].heading;
    session.currentLapGhost = [[0, 0, 0, 0], [lapDuration, 10, 0, 0]];
    stepRace(session, 0.01, { throttle: true });
  };

  // Slow Lap 1 (14s > 8.5s saved ghost) must NOT clobber the faster saved PB ghost!
  finishLap(14);
  assert.equal(session.lap, 2);
  assert.equal(session.ghostPlayback, savedFastGhost);

  // Blazing Lap 2 (7.2s < 8.5s) DOES promote the new faster lap ghost for Lap 3
  finishLap(7.2);
  assert.equal(session.lap, 3);
  assert.notEqual(session.ghostPlayback, savedFastGhost);

  // Lap 3 finishes the 3-lap race cleanly
  finishLap(7.5);
  assert.equal(session.phase, 'finished');
  assert.equal(session.lapTimes.length, 3);

  // Stale daily best & ghost are invalidated when UTC day rolls over
  const prevRecords = {
    ...createDefaultRecords(),
    dailyDate: '2026-12-20',
    dailyBestSec: 36.2,
    bestTimes: { daily: 36.2, 'neon-oval': 34.0 },
    ghosts: { daily: savedFastGhost, 'neon-oval': savedFastGhost },
  };
  const rolled = normalizeRecords(prevRecords, '2026-12-21');
  assert.equal(rolled.bestTimes.daily, undefined);
  assert.equal(rolled.ghosts.daily, undefined);
  assert.equal(rolled.bestTimes['neon-oval'], 34.0);
  assert.ok(Array.isArray(rolled.ghosts['neon-oval']));

  // DriftAudio passes canonical Synth options only (gain/filterType/filterFreq/step)
  const audio = new DriftAudio();
  const calls = [];
  audio.tone = (opts) => calls.push(['tone', opts]);
  audio.noise = (opts) => calls.push(['noise', opts]);
  audio.arp = (_notes, opts) => calls.push(['arp', opts]);
  audio.playCountdown(1);
  audio.playDriftChirp(2);
  audio.playSlingshot(2);
  audio.playNitro();
  audio.playWall();
  audio.playLap(true);
  assert.ok(calls.length >= 6);
  for (const [, opts] of calls) {
    assert.equal('vol' in opts, false);
    assert.equal('spacing' in opts, false);
    assert.equal('filter' in opts, false);
  }
});
