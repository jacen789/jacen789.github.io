import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CIRCUITS,
  sunlight,
  ITEM_TYPES,
  TOTAL_LAPS,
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
  for (let i = 0; i < 6; i += 1) {
    stepRace(session, 0.05, { throttle: true, right: true, drift: true });
    emittedSkids += session.newSkids.length;
  }
  assert.equal(session.car.drifting, true);
  assert.equal(session.car.driftDir, 1);
  assert.ok(emittedSkids > 0, 'Drifting should emit incremental skid segments');

  // Counter-steering LEFT while holding drift MUST sustain the slide without breaking driftHoldSec!
  const holdBeforeCounter = session.car.driftHoldSec;
  for (let i = 0; i < 4; i += 1) {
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

  // Spacious grand highway scale check (35-50s/lap scale with pads, item boxes & 4 AI rivals)
  assert.ok(wallSession.geometry.totalLength > 13000, `Expected grand track > 13000, got ${wallSession.geometry.totalLength}`);
  assert.ok(wallSession.geometry.roadHalfWidth >= 110, `Expected wide highway >= 110, got ${wallSession.geometry.roadHalfWidth}`);
  assert.ok(wallSession.geometry.boostPads.length >= 5, 'Circuit must include boost pads');
  assert.ok(wallSession.geometry.itemZones.length >= 5, 'Circuit must include mystery item zones');
  assert.equal(wallSession.rivals.length, 4, 'Race must include 4 AI rivals');

  // Straight-line lane-flow stabilization self-aligns small heading drift with zero steering input
  const laneSession = createRaceSession('neon-oval');
  laneSession.phase = 'racing';
  const ls0 = laneSession.geometry.samples[0];
  laneSession.car.x = ls0.x;
  laneSession.car.y = ls0.y;
  laneSession.car.heading = ls0.heading + 0.25;
  laneSession.car.vx = Math.cos(laneSession.car.heading) * 220;
  laneSession.car.vy = Math.sin(laneSession.car.heading) * 220;
  laneSession.car.speed = 220;
  const startHeadingErr = Math.abs(ls0.heading - laneSession.car.heading);
  for (let i = 0; i < 20; i += 1) stepRace(laneSession, 0.03, { throttle: true });
  const endHeadingErr = Math.abs(ls0.heading - laneSession.car.heading);
  assert.ok(endHeadingErr < startHeadingErr, `Expected lane-flow stabilization to reduce heading error (${startHeadingErr} -> ${endHeadingErr})`);
  assert.equal(laneSession.car.offTrack, false, 'Lane-flow stabilization should keep car on track');

  // One-button Space drift initiates drift automatically toward upcoming bend with no directional key held
  const oneBtnSession = createRaceSession('harbor-hairpins');
  oneBtnSession.phase = 'racing';
  const samplesH = oneBtnSession.geometry.samples;
  const bendEntryIdx = samplesH.findIndex((_s, idx) => Math.abs(samplesH[(idx + 6) % samplesH.length].smoothCurvature) >= 0.045);
  assert.ok(bendEntryIdx >= 0);
  const bs = samplesH[bendEntryIdx];
  oneBtnSession.car.x = bs.x;
  oneBtnSession.car.y = bs.y;
  oneBtnSession.car.heading = bs.heading;
  oneBtnSession.car.vx = Math.cos(bs.heading) * 240;
  oneBtnSession.car.vy = Math.sin(bs.heading) * 240;
  oneBtnSession.car.speed = 240;
  stepRace(oneBtnSession, 0.03, { throttle: true, drift: true });
  assert.equal(oneBtnSession.car.drifting, true, 'Holding Space alone near a bend should initiate auto-direction drift');
  assert.notEqual(oneBtnSession.car.driftDir, 0);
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

  // Compact token mode supports shorter URL budgets with custom frame/quantization caps
  const compactToken = await encodeGhostChallenge(summary, { maxFrames: 12, quantStep: 6 });
  assert.ok(typeof compactToken === 'string' && (`https://jacen789.github.io/games/apex-drift/#ghost=${compactToken}`).length <= 213);
  const compactDecoded = await decodeGhostChallenge(compactToken);
  assert.ok(compactDecoded && compactDecoded.frames.length === 12);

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
  assert.equal(formatRaceTime(59.996), '01:00.00');
  assert.equal(formatRaceTime(60.014), '01:00.01');
  assert.equal(formatRaceTime(60.016), '01:00.02');

  const session = createRaceSession('daily', { dateKey: '2026-12-20' });
  session.raceTimeSec = 38.5;
  session.bestLapSec = 12.6;
  session.lapTimes = [13.1, 12.8, 12.6];
  session.driftScore = 950;
  session.bestLapGhost = [[0, 0, 0, 0], [0.5, 50, 0, 0], [1, 100, 0, 0], [1.5, 150, 0, 0], [2, 200, 0, 0]];

  const summary = summarizeRace(session);
  assert.equal(summary.medal, 'GOLD');
  const { records, isNewTrackBest } = applyRaceResult(createDefaultRecords(), summary, '2026-12-20');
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

  // Final Lap 2 finishes cleanly and promotes faster PB ghost in summary
  finishLap(7.2);
  assert.equal(race.phase, 'finished');
  assert.equal(race.lapTimes.length, TOTAL_LAPS);
  assert.ok(Math.abs(race.bestLapSec - 7.21) < 0.05, `Expected ~7.21s best lap, got ${race.bestLapSec}`);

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
  audio.playBoostPad();
  audio.playItemPickup();
  audio.playItemUse('turbo');
  audio.playItemUse('shield');
  audio.playItemUse('magnet');
  audio.playItemUse('missile');
  audio.playItemUse('oil');
  audio.playHit(true);
  audio.playHit(false);
  audio.updateTelemetry({ speed: 320, slipAngle: 0.4, drifting: true, driftTier: 2, nitroActiveSec: 0 }, true);
  audio.silenceContinuous();
  audio.dispose();
  assert.ok(calls.length >= 14);
  for (const [, opts] of calls) {
    assert.equal('vol' in opts, false);
    assert.equal('spacing' in opts, false);
    assert.equal('filter' in opts, false);
  }
});

test('apex-drift AI driver autonomously finishes 2 full grand laps cleanly across all circuits', () => {
  for (const circuit of CIRCUITS) {
    const s = createRaceSession(circuit.id);
    s.phase = 'racing';
    s.usedAi = true;
    for (let tick = 0; tick < 5600 && s.phase !== 'finished'; tick += 1) {
      stepRace(s, 0.025, computeDemoInput(s));
    }
    assert.equal(s.phase, 'finished', `AI must finish ${TOTAL_LAPS} laps on ${circuit.id}`);
    assert.equal(s.lapTimes.length, TOTAL_LAPS);
    const sum = summarizeRace(s);
    assert.equal(sum.usedAi, true);
    assert.ok(sum.driftScore > 500, `AI should drift actively on ${circuit.id}, got ${sum.driftScore}`);
    assert.ok(sum.totalSec <= circuit.silverSec, `AI finished ${circuit.id} in ${sum.totalSec.toFixed(2)}s (> silver ${circuit.silverSec}s)`);
    assert.ok(sum.rank >= 1 && sum.rank <= 5);
  }
});

test('apex-drift boost pads, mystery item boxes, all 5 items, shield block, and live ranking work accurately', () => {
  const s = createRaceSession('neon-oval');
  s.phase = 'racing';
  // Keep rivals parked far away during isolated item assertions
  s.rivals.forEach((rv, i) => {
    const sp = s.geometry.samples[10 + i * 2];
    rv.x = sp.x;
    rv.y = sp.y;
    rv.vx = 0;
    rv.vy = 0;
    rv.speed = 0;
    rv.progressIdx = 10 + i * 2;
  });

  // 1. Boost pad collision triggers boostPad event & nitro boost
  const pad = s.geometry.boostPads[0];
  s.car.x = pad.x;
  s.car.y = pad.y;
  s.car.vx = 0;
  s.car.vy = 0;
  s.car.nitroActiveSec = 0;
  stepRace(s, 0.02, { throttle: true });
  assert.ok(s.events.some((e) => e.type === 'boostPad'), 'Expected boostPad event');
  assert.ok(s.car.nitroActiveSec > 0.5);

  // 2. Item box pickup rolls a valid item and triggers respawn timer
  const box = s.itemBoxes[0];
  s.car.x = box.x;
  s.car.y = box.y;
  s.car.heldItem = null;
  s.car.rouletteSec = 0;
  stepRace(s, 0.02, { throttle: true });
  assert.ok(box.respawnSec > 0, 'Picked box should enter respawn cooldown');
  assert.ok(s.car.heldItem && ITEM_TYPES[s.car.heldItem], 'Expected valid rolled item');
  assert.ok(s.car.rouletteSec > 0);
  // Advance past roulette
  for (let i = 0; i < 30; i += 1) stepRace(s, 0.025, { throttle: true });
  assert.equal(s.car.rouletteSec, 0);

  // 3. Turbo item
  s.car.heldItem = 'turbo';
  s.car.itemUseCooldown = 0;
  s.car.nitroActiveSec = 0;
  stepRace(s, 0.02, { throttle: true, useItem: true });
  assert.ok(s.car.nitroActiveSec >= 2.0);
  assert.equal(s.car.heldItem, null);

  // 4. Shield item + blocking an oil hazard
  s.car.heldItem = 'shield';
  s.car.itemUseCooldown = 0;
  stepRace(s, 0.02, { throttle: true, useItem: true });
  assert.ok(s.car.shieldSec > 5.0);
  s.hazards.push({ id: 'test-oil', ownerId: 'cyan', x: s.car.x, y: s.car.y, radius: 40, lifeSec: 10, armSec: 0 });
  stepRace(s, 0.02, { throttle: true });
  assert.ok(s.events.some((e) => e.type === 'shieldBlock' && e.isPlayer), 'Shield must block oil hit');
  assert.equal(s.car.shieldSec, 0);
  assert.equal(s.car.stunSec, 0);

  // 5. Oil item drops hazard behind car; unshielded car hitting oil gets stunned
  s.car.heldItem = 'oil';
  s.car.itemUseCooldown = 0;
  const hazCountBefore = s.hazards.length;
  stepRace(s, 0.02, { throttle: true, useItem: true });
  assert.equal(s.hazards.length, hazCountBefore + 1);
  const dropped = s.hazards[s.hazards.length - 1];
  dropped.armSec = 0;
  s.car.x = dropped.x;
  s.car.y = dropped.y;
  stepRace(s, 0.02, { throttle: true });
  assert.ok(s.car.stunSec > 0.5, 'Unshielded car hitting oil should be stunned');
  s.car.stunSec = 0;

  // 6. Magnet item activates magnet autopilot overdrive
  s.car.heldItem = 'magnet';
  s.car.itemUseCooldown = 0;
  stepRace(s, 0.02, { throttle: true, useItem: true });
  assert.ok(s.car.magnetSec > 4.0);

  // 7. Missile item spawns projectile targeting rival ahead and hits cleanly
  const aheadRival = s.rivals[0];
  s.car.x = s.geometry.samples[4].x;
  s.car.y = s.geometry.samples[4].y;
  s.car.heading = s.geometry.samples[4].heading;
  s.car.progressIdx = 4;
  aheadRival.x = s.car.x + Math.cos(s.car.heading) * 160;
  aheadRival.y = s.car.y + Math.sin(s.car.heading) * 160;
  aheadRival.progressIdx = 12;
  aheadRival.shieldSec = 0;
  aheadRival.stunSec = 0;
  s.car.heldItem = 'missile';
  s.car.itemUseCooldown = 0;
  stepRace(s, 0.02, { throttle: true, useItem: true });
  assert.ok(s.projectiles.length >= 1, 'Missile should spawn projectile');
  let sawHit = false;
  for (let i = 0; i < 30; i += 1) {
    stepRace(s, 0.02, { throttle: true });
    if (s.events.some((e) => e.type === 'hit' && e.ownerId === 'player')) sawHit = true;
  }
  assert.equal(sawHit, true, 'Homing missile should hit rival ahead');
  assert.ok(s.rivalsHit >= 1);

  // 8. Live rank reflects player moving ahead of all rivals
  s.car.lap = 2;
  s.lap = 2;
  const spAhead = s.geometry.samples[80];
  s.car.x = spAhead.x;
  s.car.y = spAhead.y;
  stepRace(s, 0.02, { throttle: true });
  assert.equal(s.playerRank, 1, 'Player ahead on lap 2 should rank 1st');
});

test('sunset clock and actual medals share the same inclusive deadline on every track', () => {
  for (const c of [...CIRCUITS, createDailyCircuit('2026-12-20')]) {
    const race = createRaceSession(c.id);
    for (const offset of [-0.1, 0, 0.1]) {
      race.raceTimeSec = c.goldSec + offset;
      const sun = sunlight(c, race.raceTimeSec);
      assert.equal(sun.day, offset <= 0);
      assert.equal(sun.day, summarizeRace(race).medal === 'GOLD');
      assert.ok(sun.fraction <= 1 && sun.fraction > 0);
    }
  }
});

test('historic challenges and AI practice cannot replace a current daily ghost', () => {
  const today = '2026-12-23';
  const prev = { ...createDefaultRecords(), dailyDate: today, bestTimes: { daily: 93 }, dailyBestSec: 93 };
  const s = summarizeRace(createRaceSession('daily', { dateKey: '2026-12-21' }));
  assert.deepEqual(applyRaceResult(prev, s, today).records, prev);
  assert.deepEqual(applyRaceResult(prev, { ...s, dailyDate: today, usedAi: true }, today).records, prev);
});

test('personal best lap and best two-lap time are independent', () => {
  const ghost = (time) => Array.from({ length: 6 }, (_, i) => [i * time / 5, i, 0, 0]);
  let records = createDefaultRecords();
  for (const [totalSec, bestLapSec, bestTime, bestLap] of [[85, 35, 85, 35], [81, 39, 81, 35], [90, 32, 81, 32]]) {
    const result = { ...summarizeRace(createRaceSession('neon-oval')), totalSec, bestLapSec, bestLapGhost: ghost(bestLapSec) };
    records = applyRaceResult(records, result).records;
    assert.equal(records.bestTimes['neon-oval'], bestTime);
    assert.deepEqual(records.ghosts['neon-oval'], ghost(bestLap));
  }
});

test('long laps include the crossing even after reaching the ghost budget', async () => {
  const race = createRaceSession('skyway-chicane');
  race.phase = 'racing';
  for (let i = 0; i < 3900; ++i) stepRace(race, 1/60, { brake: true });
  assert.ok(race.ghostInterval > 0.08);
  for (let i = 0; i < 6000 && race.lap === 1; ++i) stepRace(race, 1/60, computeDemoInput(race));
  assert.equal(race.lap, 2);
  assert.ok(race.bestLapGhost.length <= 720);
  assert.ok(Math.abs(race.bestLapGhost.at(-1)[0] - race.bestLapSec) < 0.01);
  const token = await encodeGhostChallenge(summarizeRace(race));
  const playback = await decodeGhostChallenge(token);
  assert.ok(Math.abs(playback.frames.at(-1)[0] - race.bestLapSec) < 0.1);
});
