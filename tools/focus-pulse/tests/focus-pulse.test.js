import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MAX_TASKS, MAX_TIMER_SEC, PRESETS, createDefaultState, sanitizeState, computeStreak,
  getLast7Days, completeFocusRound, buildMarkdownReport, parseChecklistMarkdown,
  addTask, getToggleButtonLabel, extendTimerSeconds, format7DaySummary,
} from '../js/engine.js';
import { AmbientEngine } from '../js/app.js';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('focus-pulse: presets, round completion, streak calculation, and Markdown report work accurately', () => {
  assert.equal(PRESETS.pomodoro.focusSec, 1500);
  const today = '2026-12-21';
  let state = createDefaultState(today);
  state = completeFocusRound(state, 25, today);
  assert.equal(state.totalRounds, 1);
  assert.equal(state.dailyMinutes[today], 25);
  assert.equal(state.tasks[0].rounds, 1);

  const history = { '2026-12-19': 50, '2026-12-20': 25, '2026-12-21': 25 };
  assert.equal(computeStreak(history, new Date(2026, 11, 21)), 3);
  assert.equal(getLast7Days(history, new Date(2026, 11, 21)).length, 7);

  const md = buildMarkdownReport(state, today);
  assert.ok(md.includes('# 专注日报 · 2026-12-21'));
  assert.ok(md.includes('25 分钟'));

  const clean = sanitizeState({ preset: 'bad', tasks: [{ title: '  写测试  ', rounds: 2 }] }, today);
  assert.equal(clean.preset, 'pomodoro');
  assert.equal(clean.tasks[0].title, '写测试');

  const imported = parseChecklistMarkdown('# 今日清单\n- [ ] 设计架构\n- [x] 已完成跳过\n* 编写单测\n1. 发布验证');
  assert.deepEqual(imported, ['设计架构', '编写单测', '发布验证']);
});

test('focus-pulse: AmbientEngine.chime uses canonical Synth step option (seconds) and stopAmbient ramps gain smoothly', () => {
  const engine = new AmbientEngine();
  const arpCalls = [];
  engine.unlock = () => null;
  engine.arp = (notes, opts) => arpCalls.push({ notes, opts });

  engine.chime(false);
  engine.chime(true);
  assert.equal(arpCalls.length, 2);
  for (const call of arpCalls) {
    assert.equal(call.opts.step, 0.09);
    assert.equal('stepMs' in call.opts, false);
    assert.equal(call.opts.dur, 0.32);
    assert.equal(call.opts.gain, 0.26);
    assert.equal(call.opts.type, 'sine');
  }
  assert.equal(arpCalls[0].notes.length, 4);
  assert.equal(arpCalls[1].notes.length, 3);

  // Verify smooth ~80ms gain ramp fade-out before stopping/disconnecting
  const calls = [];
  let onEndedCb = null;
  const fakeGain = {
    gain: {
      value: 0.26,
      cancelScheduledValues: (t) => calls.push(['cancel', t]),
      setValueAtTime: (v, t) => calls.push(['set', v, t]),
      linearRampToValueAtTime: (v, t) => calls.push(['ramp', v, t]),
    },
    disconnect: () => calls.push(['disconnect-gain']),
  };
  const fakeSrc = {
    stop: (t) => calls.push(['stop', t]),
    disconnect: () => calls.push(['disconnect-src']),
    set onended(fn) { onEndedCb = fn; },
  };
  engine.ctx = { state: 'running', currentTime: 10 };
  engine.ambientGain = fakeGain;
  engine.activeSources = [fakeSrc];
  engine.activeNodes = [fakeSrc, fakeGain];
  engine.mode = 'rain';

  engine.stopAmbient();
  assert.equal(engine.mode, 'off');
  assert.equal(engine.activeNodes.length, 0);
  const rampCall = calls.find(([kind]) => kind === 'ramp');
  assert.ok(rampCall, 'stopAmbient must ramp gain via linearRampToValueAtTime');
  assert.equal(rampCall[1], 0);
  assert.ok(Math.abs(rampCall[2] - 10.08) < 1e-6);
  const stopCall = calls.find(([kind]) => kind === 'stop');
  assert.ok(stopCall && stopCall[1] >= 10.08, 'source stop must be scheduled after gain ramp');
  assert.equal(calls.some(([kind]) => kind === 'disconnect-src'), false, 'must wait until fade completes before disconnecting');
  onEndedCb();
  assert.equal(calls.some(([kind]) => kind === 'disconnect-src'), true);
  assert.equal(calls.some(([kind]) => kind === 'disconnect-gain'), true);
});

test('focus-pulse: enforces 30-task cap, break/focus toggle labels, +5 min cap, and accessible 7-day summary', () => {
  const today = '2026-12-21';
  let state = { ...createDefaultState(today), tasks: [] };
  assert.equal(addTask(state, '   ').reason, 'empty');

  for (let i = 1; i <= MAX_TASKS; i += 1) {
    const res = addTask(state, `任务 ${i}`, `id-${i}`);
    assert.equal(res.ok, true);
    state = res.state;
  }
  assert.equal(state.tasks.length, MAX_TASKS);
  const overflow = addTask(state, '第 31 个任务', 'id-31');
  assert.equal(overflow.ok, false);
  assert.equal(overflow.reason, 'limit');
  assert.equal(overflow.state.tasks.length, MAX_TASKS);

  // Break vs focus button labels
  assert.equal(getToggleButtonLabel('focus', false, 1500, 1500), '开始专注 (Space)');
  assert.equal(getToggleButtonLabel('focus', true, 1200, 1500), '暂停专注 (Space)');
  assert.equal(getToggleButtonLabel('focus', false, 1200, 1500), '继续专注 (Space)');
  assert.equal(getToggleButtonLabel('break', false, 300, 300), '开始休息 (Space)');
  assert.equal(getToggleButtonLabel('break', true, 240, 300), '暂停休息 (Space)');
  assert.equal(getToggleButtonLabel('break', false, 240, 300), '继续休息 (Space)');

  // +5 min extension capped at 180 minutes
  const ext1 = extendTimerSeconds(1500, 1200, 300);
  assert.deepEqual(ext1, { totalSec: 1800, remainSec: 1500, addedSec: 300, capped: false });
  const extNearCap = extendTimerSeconds(MAX_TIMER_SEC - 120, MAX_TIMER_SEC - 200, 300);
  assert.equal(extNearCap.totalSec, MAX_TIMER_SEC);
  assert.equal(extNearCap.addedSec, 120);
  assert.equal(extNearCap.capped, true);
  const extAtCap = extendTimerSeconds(MAX_TIMER_SEC, MAX_TIMER_SEC, 300);
  assert.equal(extAtCap.addedSec, 0);
  assert.equal(extAtCap.totalSec, MAX_TIMER_SEC);

  // 7-day accessible summary
  const days = getLast7Days({ '2026-12-20': 45, '2026-12-21': 50 }, new Date(2026, 11, 21));
  const summary = format7DaySummary(days);
  assert.ok(summary.includes('近 7 日共专注 95 分钟'));
  assert.ok(summary.includes('今 50 分钟'));

  // Semantic HTML checks
  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  assert.match(html, /<h1\b[^>]*class="ui-brand"/);
  assert.ok(html.includes('aria-controls="fp-chrono-panel"'));
  assert.ok(html.includes('id="fp-task-empty"'));
  assert.ok(html.includes('id="fp-week-summary"'));
});

