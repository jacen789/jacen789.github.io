/**
 * 《星钟专注 · FOCUS PULSE》纯计时、任务队列与专注日报引擎（Node 安全）
 */

import { formatLocalDateKey } from '../../../shared/rng.js';

export const MAX_TASKS = 30;
export const MAX_TIMER_SEC = 180 * 60;

export const PRESETS = {
  pomodoro: { id: 'pomodoro', label: '25/5 番茄', focusSec: 25 * 60, breakSec: 5 * 60 },
  deep:     { id: 'deep',     label: '50/10 深度', focusSec: 50 * 60, breakSec: 10 * 60 },
  sprint:   { id: 'sprint',   label: '15/3 冲刺', focusSec: 15 * 60, breakSec: 3 * 60 },
  flow:     { id: 'flow',     label: '90/15 心流', focusSec: 90 * 60, breakSec: 15 * 60 },
};

export function createDefaultState(today = formatLocalDateKey()) {
  return {
    preset: 'pomodoro',
    tasks: [
      { id: 't1', title: '完成今天最核心的一项深度产出', done: false, rounds: 0 },
      { id: 't2', title: '整理收件箱与待办清单', done: false, rounds: 0 },
    ],
    activeTaskId: 't1',
    dailyMinutes: { [today]: 0 },
    totalRounds: 0,
  };
}

export function sanitizeState(raw, today = formatLocalDateKey()) {
  if (!raw || typeof raw !== 'object') return createDefaultState(today);
  const preset = PRESETS[raw.preset] ? raw.preset : 'pomodoro';
  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks
      .filter((t) => t && typeof t.title === 'string' && t.title.trim())
      .slice(0, MAX_TASKS)
      .map((t, i) => ({
        id: typeof t.id === 'string' ? t.id : `t${i + 1}`,
        title: t.title.trim().slice(0, 80),
        done: Boolean(t.done),
        rounds: Math.max(0, Math.floor(Number(t.rounds) || 0)),
      }))
    : createDefaultState(today).tasks;
  const activeTaskId = tasks.some((t) => t.id === raw.activeTaskId)
    ? raw.activeTaskId
    : (tasks.find((t) => !t.done)?.id || tasks[0]?.id || null);
  const dailyMinutes = {};
  if (raw.dailyMinutes && typeof raw.dailyMinutes === 'object') {
    for (const [k, v] of Object.entries(raw.dailyMinutes)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(Number(v)) && Number(v) >= 0) {
        dailyMinutes[k] = Math.round(Number(v));
      }
    }
  }
  return {
    preset,
    tasks,
    activeTaskId,
    dailyMinutes,
    totalRounds: Math.max(0, Math.floor(Number(raw.totalRounds) || 0)),
  };
}

export function computeStreak(dailyMinutes, todayDate = new Date()) {
  let streak = 0;
  const d = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate());
  for (let i = 0; i < 365; i += 1) {
    const key = formatLocalDateKey(d);
    if ((dailyMinutes[key] || 0) > 0) {
      streak += 1;
      d.setDate(d.getDate() - 1);
    } else if (i === 0) {
      // Allow streak to continue if user hasn't finished today's first session yet
      d.setDate(d.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export function getLast7Days(dailyMinutes, todayDate = new Date()) {
  const days = [];
  const labels = ['日', '一', '二', '三', '四', '五', '六'];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate() - offset);
    const key = formatLocalDateKey(d);
    days.push({
      key,
      label: offset === 0 ? '今' : `周${labels[d.getDay()]}`,
      minutes: dailyMinutes[key] || 0,
    });
  }
  return days;
}

export function completeFocusRound(state, minutes, today = formatLocalDateKey()) {
  const mins = Math.max(1, Math.round(minutes));
  const next = {
    ...state,
    totalRounds: state.totalRounds + 1,
    dailyMinutes: {
      ...state.dailyMinutes,
      [today]: (state.dailyMinutes[today] || 0) + mins,
    },
    tasks: state.tasks.map((t) => (t.id === state.activeTaskId ? { ...t, rounds: t.rounds + 1 } : t)),
  };
  return next;
}

export function buildMarkdownReport(state, today = formatLocalDateKey()) {
  const todayMins = state.dailyMinutes[today] || 0;
  const doneTasks = state.tasks.filter((t) => t.done);
  const openTasks = state.tasks.filter((t) => !t.done);
  const lines = [
    `# 专注日报 · ${today}`,
    '',
    `- 今日累计专注：**${todayMins} 分钟**`,
    `- 累计完成轮次：**${state.totalRounds} 轮**`,
    '',
    '## 已完成任务',
    ...(doneTasks.length ? doneTasks.map((t) => `- [x] ${t.title}${t.rounds ? `（${t.rounds} 轮）` : ''}`) : ['- （暂无）']),
    '',
    '## 进行中队列',
    ...(openTasks.length ? openTasks.map((t) => `- [ ] ${t.title}${t.rounds ? `（已专注 ${t.rounds} 轮）` : ''}`) : ['- 全部清空！']),
    '',
    '---',
    '',
    '## 今日复盘',
    '',
    '- 最有收获的一件事：',
    '- 明天优先推进：',
  ];
  return lines.join('\n');
}

export function parseChecklistMarkdown(raw, limit = 20) {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/^[-*+]\s*\[[xX]\]/.test(trimmed)) continue; // skip already completed items
    const cleaned = trimmed
      .replace(/^[-*+]\s*\[\s\]\s*/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+[.)、]\s*/, '')
      .trim()
      .slice(0, 80);
    if (cleaned) out.push(cleaned);
    if (out.length >= limit) break;
  }
  return out;
}

export function addTask(state, rawTitle, id = `t${Date.now().toString(36)}`) {
  const title = String(rawTitle ?? '').trim().slice(0, 80);
  if (!title) return { ok: false, reason: 'empty', state };
  const tasks = Array.isArray(state?.tasks) ? state.tasks : [];
  if (tasks.length >= MAX_TASKS) return { ok: false, reason: 'limit', state };
  const task = { id, title, done: false, rounds: 0 };
  return {
    ok: true,
    reason: null,
    task,
    state: {
      ...state,
      tasks: [task, ...tasks],
      activeTaskId: task.id,
    },
  };
}

export function getToggleButtonLabel(phase, running, remainSec, totalSec) {
  const isBreak = phase === 'break';
  if (running) return isBreak ? '暂停休息 (Space)' : '暂停专注 (Space)';
  if (remainSec < totalSec) return isBreak ? '继续休息 (Space)' : '继续专注 (Space)';
  return isBreak ? '开始休息 (Space)' : '开始专注 (Space)';
}

export function extendTimerSeconds(totalSec, remainSec, addSec = 300, maxSec = MAX_TIMER_SEC) {
  const safeTotal = Math.max(0, Number(totalSec) || 0);
  const safeRemain = Math.max(0, Number(remainSec) || 0);
  const room = Math.max(0, maxSec - safeTotal);
  const addedSec = Math.min(Math.max(0, Number(addSec) || 0), room);
  const nextTotal = safeTotal + addedSec;
  return {
    totalSec: nextTotal,
    remainSec: safeRemain + addedSec,
    addedSec,
    capped: nextTotal >= maxSec,
  };
}

export function format7DaySummary(days) {
  const list = Array.isArray(days) ? days : [];
  const totalMins = list.reduce((sum, d) => sum + (Number(d?.minutes) || 0), 0);
  const parts = list.map((d) => `${d.label} ${Number(d?.minutes) || 0} 分钟`);
  return `近 7 日共专注 ${totalMins} 分钟：${parts.join('、')}`;
}

