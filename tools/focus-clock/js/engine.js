import { dayKey } from '../../../shared/studio.js';

export function initial() {
  return { durations: [25, 5, 15], goal: 6, tasks: [], history: [], phase: 0, selected: '', end: 0, left: 0 };
}

export function valid(state) {
  const integer = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
  return Array.isArray(state?.durations) && state.durations.length === 3 &&
    state.durations.every((n, i) => integer(n, 1, i ? 60 : 180)) && integer(state.goal, 1, 40) &&
    integer(state.phase, 0, 2) && integer(state.end, 0, 8640000000000000) &&
    integer(state.left, 0, state.durations[state.phase] * 60000) && typeof state.selected === 'string' &&
    Array.isArray(state.tasks) && state.tasks.every(t => typeof t?.title === 'string' &&
      integer(t.rounds, 1, 40) && integer(t.done, 0, 100000) && typeof t.checked === 'boolean') &&
    Array.isArray(state.history) && state.history.every(h => typeof h?.title === 'string' &&
      integer(h.minutes, 1, 180) && integer(h.end, 1, 8640000000000000));
}

export function week(history, now) {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const date = new Date(now);
    date.setDate(date.getDate() - i);
    const key = dayKey(date);
    const sessions = history.filter(h => dayKey(new Date(h.end)) === key);
    days.push({ key, sessions, minutes: sessions.reduce((sum, h) => sum + h.minutes, 0) });
  }
  return days;
}

export function remaining(state, now) {
  return state.end ? Math.max(0, state.end - now) : state.left || state.durations[state.phase] * 60000;
}

// Only the phase explicitly started by the user can complete while the tab sleeps.
export function complete(state, now) {
  if (!state.end || now < state.end) return false;
  if (state.phase === 0) {
    const task = state.tasks.find(t => t.title === state.selected);
    if (task) task.done++;
    state.history.push({ title: state.selected || '自由专注', end: state.end, minutes: state.durations[0] });
    const completed = week(state.history, state.end).at(-1).sessions.length;
    state.phase = completed % 4 ? 1 : 2;
  } else state.phase = 0;
  state.end = state.left = 0;
  return true;
}

export function toggle(state, now) {
  if (complete(state, now)) return;
  if (state.end) {
    state.left = remaining(state, now);
    state.end = 0;
  } else {
    state.end = now + remaining(state, now);
    state.left = 0;
  }
}
