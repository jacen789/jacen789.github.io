import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PRESETS, createDefaultState, sanitizeState, computeStreak, getLast7Days,
  completeFocusRound, buildMarkdownReport, parseChecklistMarkdown,
} from '../js/engine.js';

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
