import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CHANNELS,
  CHANNEL_IDS,
  PRESETS,
  TIMER_MODES,
  FocusTimer,
  createDefaultStats,
  findMatchingPresetId,
  formatClock,
  getPreviousDateKey,
  normalizeStatsForDate,
  recordCompletedSession,
} from '../js/timer.js';
import { SoundscapeEngine } from '../js/soundscape.js';
import * as appModule from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

test('formatClock formats milliseconds accurately with ceil rounding and clamping', () => {
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(-5000), '00:00');
  assert.equal(formatClock(1), '00:01');
  assert.equal(formatClock(1000), '00:01');
  assert.equal(formatClock(59_001), '01:00');
  assert.equal(formatClock(25 * 60_000), '25:00');
  assert.equal(formatClock(25 * 60_000 - 1), '25:00');
  assert.equal(formatClock(25 * 60_000 - 1001), '24:59');
  assert.equal(formatClock(90 * 60_000), '90:00');
});

test('CHANNELS and PRESETS define 6 valid channels and 5 handcrafted presets with [0, 1] values', () => {
  assert.equal(CHANNELS.length, 6);
  assert.deepEqual(CHANNEL_IDS, ['rain', 'wind', 'fire', 'ocean', 'cabin', 'chime']);

  assert.equal(PRESETS.length, 5);
  const expectedNames = ['深度编码', '雨夜暗房', '海岸放空', '深空巡航', '壁炉阅读'];
  assert.deepEqual(PRESETS.map((p) => p.name), expectedNames);

  for (const preset of PRESETS) {
    const keys = Object.keys(preset.levels);
    assert.deepEqual(keys.sort(), [...CHANNEL_IDS].sort(), `Preset ${preset.id} must specify all 6 channels`);
    let hasActive = false;
    for (const id of CHANNEL_IDS) {
      const val = preset.levels[id];
      assert.equal(typeof val, 'number');
      assert.ok(val >= 0 && val <= 1, `Preset ${preset.id}.${id} out of [0,1]: ${val}`);
      if (val > 0) hasActive = true;
    }
    assert.equal(hasActive, true, `Preset ${preset.id} must activate at least one channel`);
    assert.equal(findMatchingPresetId(preset.levels), preset.id);
  }

  assert.equal(
    findMatchingPresetId({ rain: 0.12, wind: 0.88, fire: 0.33, ocean: 0.44, cabin: 0.55, chime: 0.66 }),
    null
  );
});

test('FocusTimer counts down smoothly and preserves exact remaining time across pause/resume', () => {
  const timer = new FocusTimer({ focusMinutes: 25, breakMinutes: 5 });
  assert.equal(timer.phase, 'focus');
  assert.equal(timer.status, 'idle');
  assert.equal(timer.getSnapshot().formatted, '25:00');

  // Tick while idle does nothing
  const idleTick = timer.tick(10_000);
  assert.equal(idleTick.transitioned, false);
  assert.equal(timer.remainingMs, 25 * 60_000);

  // Start at t=1000, advance 12.5s
  timer.start(1000);
  assert.equal(timer.status, 'running');
  timer.tick(13_500);
  assert.equal(timer.remainingMs, 25 * 60_000 - 12_500);
  assert.equal(timer.getSnapshot().formatted, '24:48');

  // Pause at t=14_000 (another 500ms elapsed)
  timer.pause(14_000);
  assert.equal(timer.status, 'paused');
  assert.equal(timer.remainingMs, 25 * 60_000 - 13_000);

  // Time passing while paused must NOT drain remainingMs
  timer.tick(99_000);
  assert.equal(timer.remainingMs, 25 * 60_000 - 13_000);

  // Resume at t=100_000 and advance 10s
  timer.start(100_000);
  timer.tick(110_000);
  assert.equal(timer.remainingMs, 25 * 60_000 - 23_000);
  assert.ok(timer.getProgress() > 0 && timer.getProgress() < 1);
});

test('FocusTimer automatically transitions Focus -> Break -> Focus and emits completion metadata', () => {
  const completions = [];
  const timer = new FocusTimer({
    focusMinutes: 15,
    breakMinutes: 3,
    autoSwitch: true,
    onPhaseComplete: (evt) => completions.push(evt),
  });

  const t0 = 1_000_000;
  timer.start(t0);

  // Complete Focus (15 min)
  const focusDone = timer.tick(t0 + 15 * 60_000);
  assert.equal(focusDone.transitioned, true);
  assert.equal(focusDone.completedPhase, 'focus');
  assert.equal(focusDone.nextPhase, 'break');
  assert.equal(focusDone.completedMinutes, 15);
  assert.equal(timer.phase, 'break');
  assert.equal(timer.status, 'running');
  assert.equal(timer.remainingMs, 3 * 60_000);
  assert.equal(timer.completedFocusCount, 1);

  // Complete Break (3 min)
  const breakDone = timer.tick(t0 + 18 * 60_000);
  assert.equal(breakDone.transitioned, true);
  assert.equal(breakDone.completedPhase, 'break');
  assert.equal(breakDone.nextPhase, 'focus');
  assert.equal(breakDone.completedMinutes, 3);
  assert.equal(timer.phase, 'focus');
  assert.equal(timer.status, 'running');
  assert.equal(timer.remainingMs, 15 * 60_000);
  assert.equal(timer.completedFocusCount, 1);

  assert.equal(completions.length, 2);
});

test('FocusTimer supports mode switching, custom durations with clamping, reset, and skipPhase', () => {
  assert.equal(TIMER_MODES.length, 4);
  const timer = new FocusTimer();

  timer.setMode('deep-flow');
  assert.equal(timer.focusMinutes, 50);
  assert.equal(timer.breakMinutes, 10);
  assert.equal(timer.getSnapshot().formatted, '50:00');

  timer.setCustomDurations(42, 8);
  assert.equal(timer.modeId, 'custom');
  assert.equal(timer.focusMinutes, 42);
  assert.equal(timer.breakMinutes, 8);
  assert.equal(timer.remainingMs, 42 * 60_000);

  // Clamp out-of-range values
  timer.setCustomDurations(999, -5);
  assert.equal(timer.focusMinutes, 180);
  assert.equal(timer.breakMinutes, 8); // invalid <=0 falls back cleanly

  // Reset restores current phase duration & idle state
  timer.start(500);
  timer.tick(30_500);
  timer.reset();
  assert.equal(timer.status, 'idle');
  assert.equal(timer.remainingMs, 180 * 60_000);

  // skipPhase flips focus -> break -> focus
  timer.skipPhase();
  assert.equal(timer.phase, 'break');
  assert.equal(timer.status, 'idle');
  assert.equal(timer.remainingMs, 8 * 60_000);

  timer.skipPhase(1000, { keepRunning: true });
  assert.equal(timer.phase, 'focus');
  assert.equal(timer.status, 'running');
});

test('recordCompletedSession and normalizeStatsForDate handle daily rollover, streaks, and year boundaries', () => {
  assert.equal(getPreviousDateKey('2026-03-01'), '2026-02-28');
  assert.equal(getPreviousDateKey('2027-01-01'), '2026-12-31');

  const initial = createDefaultStats('2026-12-30');

  // Day 1: two focus sessions on 2026-12-30
  const s1 = recordCompletedSession(initial, 25, '2026-12-30');
  assert.equal(initial.todaySessions, 0, 'recordCompletedSession must not mutate input');
  assert.equal(s1.todaySessions, 1);
  assert.equal(s1.todayMinutes, 25);
  assert.equal(s1.streakDays, 1);
  assert.equal(s1.lastActiveDate, '2026-12-30');

  const s2 = recordCompletedSession(s1, 50, '2026-12-30');
  assert.equal(s2.todaySessions, 2);
  assert.equal(s2.todayMinutes, 75);
  assert.equal(s2.totalSessions, 2);
  assert.equal(s2.totalMinutes, 75);
  assert.equal(s2.streakDays, 1);

  // Day 2: next day rolls over today counters & increments streak across month/year
  const normalizedDay2 = normalizeStatsForDate(s2, '2026-12-31');
  assert.equal(normalizedDay2.todaySessions, 0);
  assert.equal(normalizedDay2.todayMinutes, 0);
  assert.equal(normalizedDay2.streakDays, 1, 'streak stays alive while yesterday was active');

  const s3 = recordCompletedSession(s2, 25, '2026-12-31');
  assert.equal(s3.todaySessions, 1);
  assert.equal(s3.todayMinutes, 25);
  assert.equal(s3.totalSessions, 3);
  assert.equal(s3.totalMinutes, 100);
  assert.equal(s3.streakDays, 2);

  // Day 3: consecutive rollover into new year
  const s4 = recordCompletedSession(s3, 15, '2027-01-01');
  assert.equal(s4.streakDays, 3);
  assert.equal(s4.todaySessions, 1);
  assert.equal(s4.totalSessions, 4);

  // Gap of 2+ days resets streak on normalize & starts fresh at 1 on next completion
  const afterGap = normalizeStatsForDate(s4, '2027-01-05');
  assert.equal(afterGap.streakDays, 0);
  assert.equal(afterGap.todaySessions, 0);

  const s5 = recordCompletedSession(s4, 25, '2027-01-05');
  assert.equal(s5.streakDays, 1);
  assert.equal(s5.todaySessions, 1);
  assert.equal(s5.totalSessions, 5);
  assert.equal(s5.totalMinutes, 140);
});

test('SoundscapeEngine and app module import safely in Node without DOM/AudioContext', () => {
  assert.equal(typeof appModule.bootFocusPulse, 'function');

  const engine = new SoundscapeEngine();
  assert.equal(engine.isPlaying, false);
  assert.equal(engine.hasAudibleChannel(), true);

  engine.applyPreset(PRESETS[2].levels);
  assert.equal(engine.levels.ocean, 0.7);
  assert.equal(engine.levels.wind, 0.35);
  assert.equal(engine.levels.chime, 0.25);

  engine.setChannelMuted('ocean', true);
  assert.equal(engine.muted.ocean, true);
  engine.setChannelLevel('ocean', 0.5);
  assert.equal(engine.muted.ocean, false, 'raising a muted channel unmutes it');

  engine.setMasterVolume(1.5);
  assert.equal(engine.masterVolume, 1);
});

test('Focus Pulse production assets adhere to zero-purple, relative-path, and sw precache rules', () => {
  const swSrc = fs.readFileSync(path.join(APP_ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_PREFIX = 'focus-pulse-';"));
  assert.ok(swSrc.includes("'./cover.webp'"));
  assert.equal(/\bcaches\.match\s*\(/.test(swSrc), false);

  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../index.html"'));
  assert.equal(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:\.0)?\b/i.test(html), false);

  for (const jsFile of ['timer.js', 'soundscape.js', 'app.js']) {
    const src = fs.readFileSync(path.join(APP_ROOT, 'js', jsFile), 'utf8');
    assert.equal(/\.innerHTML\s*=\s*(['"])\1/.test(src), false, `${jsFile} must not clear with .innerHTML = ""`);
  }
});
