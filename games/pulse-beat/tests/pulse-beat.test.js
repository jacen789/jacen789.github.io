import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TRACKS,
  createDailyTrack,
  generateChart,
  createSession,
  collectAiDueLanes,
  judgeLaneHit,
  stepSession,
  summarizeSession,
  applyResultToRecords,
  createDefaultRecords,
} from '../js/engine.js';

test('pulse-beat generates deterministic charts and unique daily remixes per UTC date', () => {
  const c1 = generateChart(TRACKS[0], 1);
  const c2 = generateChart(TRACKS[0], 1);
  assert.ok(c1.notes.length > 20);
  assert.deepEqual(c1.notes.map((n) => [n.lane, n.timeSec]), c2.notes.map((n) => [n.lane, n.timeSec]));

  const d1 = createDailyTrack('2026-12-20');
  const d2 = createDailyTrack('2026-12-21');
  assert.equal(d1.id, 'daily');
  assert.notEqual(d1.seed, d2.seed);
});

test('pulse-beat evaluates PERFECT/GREAT/GOOD hits, activates Fever at 15 combo, and detects misses', () => {
  const session = createSession('orbit-cruise');
  const notes = session.chart.notes;
  assert.ok(notes.length >= 20);

  // Hit the first 16 notes on exact beat timestamps to activate Fever x2
  for (let i = 0; i < 16; i += 1) {
    session.elapsedSec = notes[i].timeSec;
    const res = judgeLaneHit(session, notes[i].lane);
    assert.ok(res, `Note ${i} should register as hit`);
    assert.equal(res.judge, 'perfect');
  }
  assert.equal(session.combo, 16);
  assert.equal(session.fever, true);
  assert.ok(session.score > 4800);

  // Advance past the next unhit note to trigger a miss and reset combo/fever
  const nextNote = notes[16];
  session.elapsedSec = nextNote.timeSec + 0.2;
  let missedCount = 0;
  stepSession(session, 0.02, null, () => { missedCount += 1; });
  assert.ok(missedCount >= 1);
  assert.equal(session.combo, 0);
  assert.equal(session.fever, false);
});

test('pulse-beat finishes cleanly and updates persistent records accurately', () => {
  const session = createSession('daily', { dateKey: '2026-12-20' });
  for (const note of session.chart.notes) {
    session.elapsedSec = note.timeSec;
    judgeLaneHit(session, note.lane);
  }
  session.elapsedSec = session.chart.durationSec;
  stepSession(session, 0.01);
  assert.equal(session.phase, 'finished');

  const summary = summarizeSession(session);
  assert.equal(summary.fullCombo, true);
  assert.equal(summary.grade, 'S+');
  assert.equal(summary.accuracy, 100);

  const { records, isNewBest } = applyResultToRecords(createDefaultRecords(), summary);
  assert.equal(isNewBest, true);
  assert.equal(records.bestScore, summary.score);
  assert.equal(records.fullCombos, 1);
  assert.equal(records.dailyDate, '2026-12-20');
  assert.equal(records.dailyBest, summary.score);
});

test('pulse-beat mirror flips lanes, hidden boosts score, and hit offsets compute auto-calibration recommendation', () => {
  const base = createSession('orbit-cruise');
  const modded = createSession('orbit-cruise', { mirror: true, hidden: true, offsetMs: 10 });
  assert.equal(modded.chart.notes[0].lane, 3 - base.chart.notes[0].lane, 'mirror mod must invert lanes');
  assert.ok(modded.mods.mult > 1.25, 'mirror + hidden mods should increase score multiplier');

  // Hit 6 notes consistently 25ms late (SLOW)
  for (let i = 0; i < 6; i += 1) {
    const n = modded.chart.notes[i];
    modded.elapsedSec = n.timeSec + 0.025 + modded.offsetSec;
    const hit = judgeLaneHit(modded, n.lane);
    assert.ok(hit && hit.deltaMs > 15);
  }
  const sum = summarizeSession(modded);
  assert.ok(sum.meanDeltaMs >= 20 && sum.meanDeltaMs <= 30, `Expected ~25ms mean delta, got ${sum.meanDeltaMs}`);
  assert.equal(sum.recommendedOffsetMs, Math.round(10 + sum.meanDeltaMs));
});

test('pulse-beat resets dailyBest on UTC day rollover and PulseAudio passes canonical Synth options', async () => {
  const day1 = applyResultToRecords(createDefaultRecords(), {
    trackId: 'daily', score: 95000, maxCombo: 60, accuracy: 99, fullCombo: true, grade: 'S+', dailyDate: '2026-12-20',
  }).records;
  assert.equal(day1.dailyDate, '2026-12-20');
  assert.equal(day1.dailyBest, 95000);

  const day2 = applyResultToRecords(day1, {
    trackId: 'daily', score: 42000, maxCombo: 20, accuracy: 90, fullCombo: false, grade: 'A', dailyDate: '2026-12-21',
  }).records;
  assert.equal(day2.dailyDate, '2026-12-21');
  assert.equal(day2.dailyBest, 42000, 'A lower score on a new UTC day must replace previous dailyBest');

  const { PulseAudio } = await import('../js/audio.js');
  const pa = new PulseAudio();
  const captured = [];
  pa.tone = (opts) => captured.push(['tone', opts]);
  pa.noise = (opts) => captured.push(['noise', opts]);
  pa.arp = (_notes, opts) => captured.push(['arp', opts]);
  pa.setMuted(false);
  pa.playStep({ kick: true, snare: true, hat: true, bassDeg: 0, leadDeg: 2, padDeg: 0, arpDeg: 1, chorus: true }, { rootHz: 261.63 });
  pa.playPreview(TRACKS[0]);
  pa.playMiss();
  pa.playFinish('S+');
  assert.ok(captured.length >= 9);
  for (const [, opts] of captured) {
    assert.equal('vol' in opts, false, 'PulseAudio must use gain, not vol');
    assert.equal('filter' in opts, false, 'PulseAudio must use filterType/filterFreq, not filter');
    assert.equal('spacing' in opts, false, 'PulseAudio must use step, not spacing');
  }
});

test('pulse-beat AI autoplay completes every track and daily mirrored chart with S+ Full Combo', () => {
  for (const trackId of [...TRACKS.map((t) => t.id), 'daily']) {
    const s = createSession(trackId, { dateKey: '2026-12-21', mirror: trackId === 'daily' });
    s.usedAi = true;
    for (let tick = 0; tick < 5000 && s.phase !== 'finished'; tick += 1) {
      stepSession(s, 0.016);
      for (const lane of collectAiDueLanes(s)) {
        judgeLaneHit(s, lane);
      }
    }
    assert.equal(s.phase, 'finished', `AI must finish track ${trackId}`);
    const sum = summarizeSession(s);
    assert.equal(sum.usedAi, true);
    assert.equal(sum.fullCombo, true, `AI should achieve Full Combo on ${trackId}, misses=${sum.counts.miss}`);
    assert.equal(sum.grade, 'S+');
  }
});

test('pulse-beat clamps noteSpeed, caps recentDeltas at 14, and keeps empty-lane taps free', () => {
  const s = createSession('supernova', { noteSpeed: 9.9 });
  assert.equal(s.noteSpeed, 2.0, 'noteSpeed should clamp to 2.0');
  assert.ok(s.chart.durationSec >= 45 && s.chart.durationSec <= 80, `Expected 45..80s duration, got ${s.chart.durationSec}`);

  // Tapping an empty lane well before the first note must NOT add a miss or drop accuracy
  s.elapsedSec = 0.2;
  assert.equal(judgeLaneHit(s, 0), null);
  assert.equal(s.counts.miss, 0);
  assert.equal(summarizeSession(s).accuracy, 100);

  // Hit 18 notes and verify recentDeltas ring buffer stays capped at 14
  for (let i = 0; i < 18; i += 1) {
    s.elapsedSec = s.chart.notes[i].timeSec + 0.01;
    judgeLaneHit(s, s.chart.notes[i].lane);
  }
  assert.equal(s.recentDeltas.length, 14);
});


