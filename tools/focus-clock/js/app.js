import { byId, dayKey, setup, element, localRecord, downloadText } from '../../../shared/studio.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { initial, valid, complete, remaining, toggle, week, forecast } from './engine.js';

const play = setup();
const key = 'focus_clock_v1';
const store = localRecord(key, initial(), valid);
const state = store.data;
const awake = new ScreenAwake();
const fields = ['work', 'short', 'long', 'goal'];
const phase = byId('phase');
const task = byId('task');
const status = byId('status');
let reportDay;
let forecastMinute;

function drawForecast(now) {
  const { round, next, finish } = forecast(state, now);
  forecastMinute = Math.floor(now / 60000);
  byId('cycle').textContent = '第 ' + round + ' 轮';
  byId('next-phase').textContent = '接下来 · ' + phase.options[next].text + ' ' + state.durations[next] + ' 分钟';
  const start = state.end ? '预计 ' : state.left ? '现在继续，' : '现在开始，';
  byId('finish').textContent = start + finish + ' 结束';
}
const busy = () => !!(state.end || state.left);
const describe = h => new Date(h.end).toLocaleString('zh-CN') + ' · ' + h.title + ' · ' + h.minutes + ' 分钟';

function displayTime(now) {
  const ms = remaining(state, now);
  const total = Math.ceil(ms / 1000);
  const time = [Math.floor(total / 60), total % 60].map(n => String(n).padStart(2, '0')).join(':');
  if (byId('clock').textContent !== time) {
    byId('clock').textContent = time;
    document.title = time + ' · 森林专注';
    byId('dial').style.setProperty('--progress', Math.min(1, ms / (state.durations[state.phase] * 60000)) * 360 + 'deg');
  }
}

function drawReport(days) {
  const today = days[days.length - 1];
  byId('week-count').textContent = '累计 ' + days.reduce((sum, day) => sum + day.minutes, 0) + ' 分钟';
  reportDay = today.key;
  const count = today.sessions.length;
  byId('goal-progress').textContent = '今日 ' + count + '/' + state.goal + ' 轮' + (count >= state.goal ? ' · 达标' : '');
  const trees = byId('trees');
  trees.style.setProperty('--columns', Math.min(10, state.goal));
  trees.replaceChildren(...Array.from({ length: state.goal }, (_, i) => {
    const tree = element('i', '');
    if (i < count) tree.className = 'grown';
    else if (i === count && !state.phase) tree.className = 'current';
    return tree;
  }));
  byId('today').textContent = '今日 ' + today.minutes + ' 分钟 · ' + count + '/' + state.goal + ' 轮';
  const max = Math.max(...days.map(day => day.minutes), 1);
  byId('week').replaceChildren(...days.map(day => {
    const bar = element('div', '');
    const value = element('i', '');
    value.style.height = 4 + day.minutes * 68 / max + 'px';
    bar.append(element('small', day.minutes), value, element('small', Math.floor(day.key / 100) % 100 + '/' + day.key % 100));
    return bar;
  }));
  byId('history').replaceChildren(...state.history.slice(-4).reverse().map(h => element('p', describe(h))));
}

const quiet = byId('quiet');
quiet.onclick = () => {
  const enabled = quiet.getAttribute('aria-pressed') !== 'true';
  quiet.setAttribute('aria-pressed', String(enabled));
  quiet.textContent = enabled ? '展开' : '简洁';
  byId('organizer').hidden = enabled;
  document.body.classList.toggle('quiet', enabled);
};

function drawTasks() {
  const done = state.tasks.filter(task => task.checked).length;
  byId('task-count').textContent = state.tasks.length ? '已完成 ' + done + ' / ' + state.tasks.length : '暂无任务';
  task.replaceChildren(new Option('自由专注', ''), ...state.tasks.map(t => new Option(t.title, t.title)));
  task.value = state.selected;
  task.disabled = busy() || !!state.phase;
  byId('tasks').replaceChildren(...state.tasks.map(t => {
    const row = element('div', '', 'row');
    row.classList.toggle('active', t.title === state.selected);
    const check = element('input', '');
    check.type = 'checkbox';
    check.checked = t.checked;
    check.ariaLabel = '完成 ' + t.title;
    check.onchange = () => {
      t.checked = check.checked;
      if (!busy() && t.checked && state.selected === t.title) {
        state.selected = state.tasks.find(item => !item.checked)?.title || '';
      }
      refresh();
    };
    const pick = element('button', t.title + ' · ' + t.done + '/' + t.rounds);
    pick.disabled = task.disabled;
    pick.onclick = () => { state.selected = t.title; refresh(); };
    const remove = element('button', '×');
    remove.ariaLabel = '删除 ' + t.title;
    remove.disabled = busy() && t.title === state.selected;
    remove.onclick = () => {
      if (!confirm('删除这项任务？已完成的专注记录会保留。')) return;
      state.tasks = state.tasks.filter(item => item !== t);
      if (state.selected === t.title) state.selected = '';
      refresh();
    };
    row.append(check, pick, remove);
    return row;
  }));
}

function refresh(persist = true) {
  const now = Date.now();
  const days = week(state.history, now);
  state.history = days.flatMap(day => day.sessions);
  if (persist) store.save();
  phase.selectedIndex = state.phase;
  const title = phase.selectedOptions[0].text;
  document.body.classList.toggle('resting', !!state.phase);
  byId('dial').classList.toggle('rest', !!state.phase);
  byId('label').textContent = state.end ? title + '中' : state.left ? '已暂停' : '准备' + title;
  byId('toggle').textContent = state.end ? '暂停' : (state.left ? '继续' : '开始') + title;
  byId('settings').querySelector('button').disabled = busy();
  fields.forEach((id, i) => {
    byId(id).value = state.durations[i] ?? state.goal;
    byId(id).disabled = busy();
  });
  awake.setWanted(!!state.end && byId('awake').checked);
  drawTasks();
  drawReport(days);
  drawForecast(now);
  byId('clock').textContent = '';
  displayTime(now);
}

function tick() {
  const now = Date.now();
  if (complete(state, now)) {
    const current = state.tasks.find(t => t.title === state.selected);
    const achieved = current && current.done === current.rounds;
    status.textContent = state.phase ? (achieved ? '已完成计划轮数，可勾选任务。' : '专注完成！准备好后开始休息。')
      : '休息结束，可以开始下一轮。';
    play(830, 1);
    refresh();
  } else if (dayKey(new Date(now)) !== reportDay) refresh();
  else if (state.end) displayTime(now);
  else if (Math.floor(now / 60000) !== forecastMinute) drawForecast(now);
}
byId('toggle').onclick = () => {
  status.textContent = '';
  play(450);
  toggle(state, Date.now());
  refresh();
};
function reset(index) {
  if (!busy() || confirm('放弃当前计时？此轮不计入统计。')) {
    state.phase = index;
    state.end = state.left = 0;
    status.textContent = '';
  }
  refresh();
}
byId('reset').onclick = () => reset(state.phase);
phase.onchange = () => reset(phase.selectedIndex);
task.onchange = () => { state.selected = task.value; refresh(); };
byId('awake').onchange = () => refresh(false);
byId('settings').onsubmit = event => {
  event.preventDefault();
  if (busy()) return;
  state.durations = fields.slice(0, 3).map(id => Number(byId(id).value));
  state.goal = Number(byId('goal').value);
  status.textContent = '节奏已保存';
  refresh();
};
byId('add').onsubmit = event => {
  event.preventDefault();
  const title = byId('title').value.trim();
  if (!title || state.tasks.some(t => t.title === title)) return alert('请输入不重复的任务名。');
  state.tasks.push({ title, rounds: Number(byId('rounds').value), checked: false, done: 0 });
  if (!busy() && !state.phase) state.selected = title;
  event.target.reset();
  refresh();
};
byId('export').onclick = () => downloadText('focus-week.txt',
  ['森林专注 · 近七天', ...week(state.history, Date.now()).map(d => d.key + ' · ' + d.minutes + ' 分钟'),
    ...state.history.map(describe)].join('\n'));
byId('clear').onclick = () => {
  if (!confirm('清除近七天专注历史？任务计数会保留。')) return;
  state.history = [];
  refresh();
};
window.addEventListener('storage', event => {
  if (event.key !== key || !event.newValue) return;
  try {
    const data = JSON.parse(event.newValue);
    if (valid(data)) { Object.assign(state, data); refresh(false); }
  } catch { status.textContent = '其他标签页的记录无法读取。'; }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { tick(); refresh(); }
});
setInterval(tick, 500);
tick();
refresh();
