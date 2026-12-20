import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, valid, week, remaining, toggle, complete, forecast } from '../js/engine.js';

test('pause, reload and resume preserve millisecond precision across sleep', () => {
  const state = initial();
  toggle(state, 100);
  toggle(state, 754);
  const loaded = JSON.parse(JSON.stringify(state));
  assert.ok(valid(loaded));
  assert.equal(remaining(loaded, 2000000), 1500000 - 654);
  toggle(loaded, 2000000);
  assert.equal(loaded.end, 3500000 - 654);
  assert.ok(complete(loaded, 5000000));
  assert.equal(complete(loaded, 5000000), false);
  assert.equal(loaded.phase, 1);
  assert.equal(loaded.history.length, 1);
});

test('four focus sessions credit the selected task and earn one long break', () => {
  const state = initial();
  state.selected = '复习';
  state.tasks.push({ title: state.selected, rounds: 4, done: 0, checked: false });
  let now = new Date(2026, 2, 1, 8).getTime();
  for (let i = 1; i <= 4; i++) {
    toggle(state, now);
    now = state.end;
    complete(state, now);
    assert.equal(state.phase, i % 4 ? 1 : 2);
    toggle(state, now);
    now = state.end;
    complete(state, now);
    assert.equal(state.phase, 0);
    assert.equal(state.tasks[0].done, i);
  }
  assert.equal(week(state.history, now).at(-1).minutes, 100);
});

test('late completions belong to their actual local date, including across year boundaries', () => {
  const state = initial();
  toggle(state, new Date(2025, 11, 31, 23, 30).getTime());
  const nextDay = new Date(2026, 0, 1, 8).getTime();
  complete(state, nextDay);
  const days = week(state.history, nextDay);
  assert.equal(days.at(-2).key, 20251231);
  assert.equal(days.at(-2).minutes, 25);
  assert.equal(days.at(-1).minutes, 0);
  assert.equal(week(state.history, new Date(2026, 0, 7)).flatMap(d => d.sessions).length, 0);
});

test('malformed saved timer state cannot masquerade as an active session', () => {
  for (const patch of [{ phase: 4 }, { durations: [-1, 5, 15] }, { history: [null] }, { tasks: [{}] }, { end: Infinity }]) {
    assert.ok(!valid({ ...initial(), ...patch }));
  }
});

test('midnight forecast matches the recorded day and next break', () => {
  const state = initial();
  const now = new Date(2026, 3, 10, 23, 50).getTime();
  state.history = [1, 2, 3].map(n => ({ end: now - n * 3600000, minutes: 25, title: '写作' }));
  toggle(state, now);
  assert.deepEqual(forecast(state, now), { round: 1, next: 1, finish: '明日 00:15' });
  complete(state, state.end);
  assert.equal(state.phase, 1);
});
