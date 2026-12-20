import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TRACKS,
  createDailyTrack,
  generateChart,
  createSession,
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
