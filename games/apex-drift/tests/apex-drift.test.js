import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CIRCUITS,
  createDailyCircuit,
  buildTrackGeometry,
  computeDemoInput,
  computeGhostSectorTimes,
  createRaceSession,
  stepRace,
  sampleGhostAt,
  formatRaceTime,
  summarizeRace,
  applyRaceResult,
  encodeGhostChallenge,
  decodeGhostChallenge,
  createDefaultRecords,
  normalizeRecords,
} from '../js/engine.js';
import { DriftAudio } from '../js/audio.js';

test('apex-drift builds smooth closed circuit geometry, signed curvature, clearance-safe buildings, and deterministic daily circuits', () => {
  const geom = buildTrackGeometry(CIRCUITS[0]);
  assert.equal(geom.samples.length, CIRCUITS[0].points.length * 20);
  assert.ok(geom.totalLength > 2000);
  assert.ok(geom.buildings.length >= 10, 'Circuit should generate deterministic skyline blocks');
  assert.equal(geom.gates.length, 3);

  // Every architectural block must keep safe clearance from all road samples
  for (const b of geom.buildings) {
    const minDist = geom.roadHalfWidth + Math.hypot(b.w, b.d) * 0.5 + 30;
    for (const s of geom.samples) {
      assert.ok(Math.hypot(b.x - s.x, b.y - s.y) >= minDist - 12, 'Building must not intrude onto track');
    }
  }

  // Signed curvature matches magnitude and distinguishes left vs right bends on skyway-chicane
  const chicane = buildTrackGeometry(CIRCUITS[2]);
  assert.ok(chicane.samples.some((s) => s.signedCurvature > 0.05));
  assert.ok(chicane.samples.some((s) => s.signedCurvature < -0.05));

  const d1 = createDailyCircuit('2026-12-20');
  const d2 = createDailyCircuit('2026-12-20');
  const d3 = createDailyCircuit('2026-12-21');
  assert.deepEqual(d1.points, d2.points);
  assert.notDeepEqual(d1.points, d3.points);
});

test('apex-drift supports counter-steer drift hold, S-curve drift chains, persistent skid emission, and demo autopilot', () => {
  const session = createRaceSession('neon-oval');
  assert.equal(session.phase, 'countdown');

  for (let i = 0; i < 60; i += 1) stepRace(session, 0.05, {});
  assert.equal(session.phase, 'racing');

  // Accelerate up to drift speed
  for (let i = 0; i < 16; i += 1) stepRace(session, 0.05, { throttle: true });
  assert.ok(session.car.speed > 180);

  // Initiate right drift
  const nitroBefore = session.car.nitro;
  let emittedSkids = 0;
  for (let i = 0; i < 10; i += 1) {
    stepRace(session, 0.05, { throttle: true, right: true, drift: true });
    emittedSkids += session.newSkids.length;
  }
  assert.equal(session.car.drifting, true);
  assert.equal(session.car.driftDir, 1);
  assert.ok(emittedSkids > 0, 'Drifting should emit incremental skid segments');

  // Counter-steering LEFT while holding drift MUST sustain the slide without breaking driftHoldSec!
  const holdBeforeCounter = session.car.driftHoldSec;
  for (let i = 0; i < 6; i += 1) {
    stepRace(session, 0.05, { throttle: true, left: true, drift: true });
  }
  assert.equal(session.car.drifting, true);
  assert.ok(session.car.driftHoldSec > holdBeforeCounter);
  assert.ok(session.car.nitro > nitroBefore);
  assert.ok(session.driftScore > 0);
  assert.ok(session.skids.length > 0);

  // Release drift -> triggers Slingshot boost & opens S-curve chain window
  stepRace(session, 0.05, { throttle: true, drift: false });
  assert.ok(session.events.some((ev) => ev.type === 'slingshot'));
  assert.ok(session.car.chainWindowSec > 0);

  // Chain into an opposite-direction drift inside the chain window -> driftChain increments to 2
  stepRace(session, 0.05, { throttle: true, left: true, drift: true });
  assert.equal(session.car.driftChain, 2);

  // Trigger nitro boost explicitly
  session.car.nitroActiveSec = 0;
  stepRace(session, 0.05, { throttle: true, nitro: true });
  assert.ok(session.car.nitroActiveSec > 0);

  // Demo autopilot yields valid driving controls
  const demo = createRaceSession('harbor-hairpins', { isDemo: true });
  assert.equal(demo.phase, 'racing');
  const demoInput = computeDemoInput(demo);
  assert.equal(demoInput.throttle, true);
  assert.equal(typeof demoInput.drift, 'boolean');

  // Outer guardrail collision keeps car inside limit and slides instead of stalling
  const wallSession = createRaceSession('neon-oval');
  wallSession.phase = 'racing';
  const s0 = wallSession.geometry.samples[0];
  wallSession.car.x = s0.x + s0.nx * (wallSession.geometry.roadHalfWidth + 24);
  wallSession.car.y = s0.y + s0.ny * (wallSession.geometry.roadHalfWidth + 24);
  wallSession.car.heading = s0.heading + 0.45;
  wallSession.car.vx = Math.cos(s0.heading) * 260 + s0.nx * 120;
  wallSession.car.vy = Math.sin(s0.heading) * 260 + s0.ny * 120;
  wallSession.car.speed = Math.hypot(wallSession.car.vx, wallSession.car.vy);
  stepRace(wallSession, 0.02, { throttle: true });
  assert.ok(wallSession.events.some((ev) => ev.type === 'wall'), 'Expected wall event');
  assert.ok(wallSession.car.speed > 170, `Expected car to slide along guardrail, got ${wallSession.car.speed}`);
});

test('apex-drift awards apex clipping ONLY on the true inner curb (not outer wall) and computes ghost sector splits', () => {
  const geom = buildTrackGeometry(CIRCUITS[1]); // harbor-hairpins has sharp bends
  const sharp = geom.samples.find((s) => s.curvature >= 0.06);
  assert.ok(sharp, 'Circuit must contain high-curvature apex sample');
  const innerSide = sharp.signedCurvature >= 0 ? 1 : -1;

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

  // 1. Sliding near the OUTER edge of the same sharp turn must NOT award Apex Clip
  const outerSession = createRaceSession('harbor-hairpins', { ghostFrames: ghost });
  outerSession.phase = 'racing';
  outerSession.car.x = sharp.x - sharp.nx * innerSide * (geom.roadHalfWidth * 0.6);
  outerSession.car.y = sharp.y - sharp.ny * innerSide * (geom.roadHalfWidth * 0.6);
  outerSession.car.heading = sharp.heading;
  outerSession.car.vx = Math.cos(sharp.heading) * 240;
  outerSession.car.vy = Math.sin(sharp.heading) * 240;
  outerSession.car.speed = 240;
  stepRace(outerSession, 0.02, { throttle: true, right: innerSide > 0, left: innerSide < 0, drift: true });
  assert.equal(outerSession.apexClips, 0, 'Outer edge slide must not trigger inner apex clip');

  // 2. Hugging the TRUE INNER curb triggers Apex Clip + nitro bonus + streak combo
  const innerSession = createRaceSession('harbor-hairpins', { ghostFrames: ghost });
  innerSession.phase = 'racing';
  innerSession.car.x = sharp.x + sharp.nx * innerSide * (geom.roadHalfWidth * 0.6);
  innerSession.car.y = sharp.y + sharp.ny * innerSide * (geom.roadHalfWidth * 0.6);
  innerSession.car.heading = sharp.heading;
  innerSession.car.vx = Math.cos(sharp.heading) * 240;
  innerSession.car.vy = Math.sin(sharp.heading) * 240;
  innerSession.car.speed = 240;
  innerSession.car.nitro = 20;
  stepRace(innerSession, 0.02, { throttle: true, right: innerSide > 0, left: innerSide < 0, drift: true });
  assert.equal(innerSession.apexClips, 1);
  assert.ok(innerSession.events.some((ev) => ev.type === 'apex' && ev.combo === 1));
  assert.ok(innerSession.car.nitro >= 45);
});

test('apex-drift compresses & validates zero-backend URL ghost challenges and tracks rival challenge margin', async () => {
  const frames = [];
  for (let i = 0; i < 180; i += 1) {
    const t = Math.round(i * 0.08 * 100) / 100;
    const ang = (i / 180) * Math.PI * 2;
    frames.push([t, Math.round(Math.cos(ang) * 400), Math.round(Math.sin(ang) * 260), Math.round(ang * 100) / 100]);
  }
  const summary = {
    circuitId: 'daily',
    dailyDate: '2026-12-21',
    totalSec: 39.42,
    bestLapSec: 12.88,
    medal: 'GOLD',
    bestLapGhost: frames,
  };

  const token = await encodeGhostChallenge(summary);
  assert.ok(typeof token === 'string' && token.length > 20 && token.length < 1800);

  // Compact QR mode fits comfortably inside QR Studio Version 10 Level M (213 bytes) including production URL prefix
  const qrToken = await encodeGhostChallenge(summary, { maxFrames: 12, quantStep: 6 });
  assert.ok(typeof qrToken === 'string' && (`https://jacen789.github.io/games/apex-drift/#ghost=${qrToken}`).length <= 213);
  const qrDecoded = await decodeGhostChallenge(qrToken);
  assert.ok(qrDecoded && qrDecoded.frames.length === 12);

  const decoded = await decodeGhostChallenge(token);
  assert.ok(decoded);
  assert.equal(decoded.circuitId, 'daily');
  assert.equal(decoded.dailyDate, '2026-12-21');
  assert.equal(decoded.totalSec, 39.42);
  assert.equal(decoded.bestLapSec, 12.88);
  assert.equal(decoded.medal, 'GOLD');
  assert.ok(decoded.frames.length <= 140 && decoded.frames.length >= 100);
  assert.equal(decoded.frames[0][1], frames[0][1]);

  // Malformed tokens fail safely with null
  assert.equal(await decodeGhostChallenge(''), null);
  assert.equal(await decodeGhostChallenge('z.not-valid-base64!!!'), null);
  assert.equal(await decodeGhostChallenge('u.e30'), null);

  // Rival challenge session keeps rival ghost locked and computes win/loss delta
  const challengeSession = createRaceSession('daily', { challenge: decoded, dateKey: '2026-12-21' });
  assert.equal(challengeSession.ghostPlayback, decoded.frames);
  challengeSession.raceTimeSec = 38.9;
  challengeSession.bestLapSec = 12.5;
  challengeSession.lapTimes = [13.2, 13.2, 12.5];
  const challengeSummary = summarizeRace(challengeSession);
  assert.equal(challengeSummary.challengeDeltaSec, -0.52);
});

test('apex-drift interpolates ghost poses, persists camera preference & track bests, preserves faster PB ghost, clears stale daily ghost, and keeps Synth audio safe', () => {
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
  assert.equal(records.cameraMode, 'chase25d');
  assert.ok(Array.isArray(records.ghosts.daily));

  const savedFastGhost = [[0, 0, 0, 0], [4, 50, 0, 0], [8.5, 100, 0, 0]];
  const race = createRaceSession('neon-oval', { ghostFrames: savedFastGhost });
  race.phase = 'racing';
  const samples = race.geometry.samples;
  const finishLap = (lapDuration) => {
    race.furthestCheckpoint = 3;
    race.lastSampleIdx = samples.length - 2;
    race.raceTimeSec += lapDuration;
    race.car.x = samples[1].x;
    race.car.y = samples[1].y;
    race.car.vx = Math.cos(samples[1].heading) * 200;
    race.car.vy = Math.sin(samples[1].heading) * 200;
    race.car.heading = samples[1].heading;
    race.currentLapGhost = [[0, 0, 0, 0], [lapDuration, 10, 0, 0]];
    stepRace(race, 0.01, { throttle: true });
  };

  // Slow Lap 1 must NOT overwrite faster PB ghost
  finishLap(14);
  assert.equal(race.lap, 2);
  assert.equal(race.ghostPlayback, savedFastGhost);

  // Faster Lap 2 promotes new ghost for Lap 3
  finishLap(7.2);
  assert.equal(race.lap, 3);
  assert.notEqual(race.ghostPlayback, savedFastGhost);

  // Lap 3 finishes cleanly
  finishLap(7.5);
  assert.equal(race.phase, 'finished');
  assert.equal(race.lapTimes.length, 3);

  // Stale daily best & ghost clear on UTC day rollover; camera preference validates cleanly
  const prevRecords = {
    ...createDefaultRecords(),
    cameraMode: 'overhead',
    dailyDate: '2026-12-20',
    dailyBestSec: 36.2,
    bestTimes: { daily: 36.2, 'neon-oval': 34.0 },
    ghosts: { daily: savedFastGhost, 'neon-oval': savedFastGhost },
  };
  const rolled = normalizeRecords(prevRecords, '2026-12-21');
  assert.equal(rolled.bestTimes.daily, undefined);
  assert.equal(rolled.ghosts.daily, undefined);
  assert.equal(rolled.bestTimes['neon-oval'], 34.0);
  assert.equal(rolled.cameraMode, 'overhead');
  assert.equal(normalizeRecords({ cameraMode: 'invalid' }).cameraMode, 'chase25d');

  // DriftAudio uses canonical Synth options only and stays Node-safe on continuous telemetry/silence/dispose
  const audio = new DriftAudio();
  const calls = [];
  audio.tone = (opts) => calls.push(['tone', opts]);
  audio.noise = (opts) => calls.push(['noise', opts]);
  audio.arp = (_notes, opts) => calls.push(['arp', opts]);
  audio.playCountdown(1);
  audio.playDriftChirp(2);
  audio.playApexClip(3);
  audio.playSlingshot(2, 2);
  audio.playNitro();
  audio.playWall();
  audio.playLap(true);
  audio.updateTelemetry({ speed: 320, slipAngle: 0.4, drifting: true, driftTier: 2, nitroActiveSec: 0 }, true);
  audio.silenceContinuous();
  audio.dispose();
  assert.ok(calls.length >= 7);
  for (const [, opts] of calls) {
    assert.equal('vol' in opts, false);
    assert.equal('spacing' in opts, false);
    assert.equal('filter' in opts, false);
  }
});

test('apex-drift AI driver autonomously finishes 3 full laps cleanly across all circuits', () => {
  for (const circuit of CIRCUITS) {
    const s = createRaceSession(circuit.id);
    s.phase = 'racing';
    s.usedAi = true;
    for (let tick = 0; tick < 3600 && s.phase !== 'finished'; tick += 1) {
      stepRace(s, 0.025, computeDemoInput(s));
    }
    assert.equal(s.phase, 'finished', `AI must finish 3 laps on ${circuit.id}`);
    assert.equal(s.lapTimes.length, 3);
    const sum = summarizeRace(s);
    assert.equal(sum.usedAi, true);
    assert.ok(sum.driftScore > 500, `AI should drift actively on ${circuit.id}, got ${sum.driftScore}`);
    assert.ok(sum.totalSec <= circuit.silverSec, `AI finished ${circuit.id} in ${sum.totalSec.toFixed(2)}s (> silver ${circuit.silverSec}s)`);
  }
});
