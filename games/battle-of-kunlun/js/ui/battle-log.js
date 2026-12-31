import { bedUnderfoot, RIVERBED } from '../core/riverbed.js';
import { CONDITIONS, waterEchoReach } from '../core/river-weather.js';
import { screenSubject } from '../core/director.js';
import { pilotSight, waterSight } from '../core/team-sight.js';
import { LANES, laneName } from '../core/constants.js';
import { canMarchFast, MARCH_SPEED, openRoadSpeed } from '../core/lanes.js';
import { siegeBonus } from '../core/siege.js';
import { isFieldNote, renderFieldNotes, selectFieldNotes, practiceForNote } from './field-notes.js';
import { timeLeft, visibleStatuses } from '../core/combat-status.js';
import { lairInscription, lairShape } from '../../../../shared/kunlun-diagram.js';
import { bindDialogFallback, closeDialog, openDialog, svgEl } from '../../../../shared/app-kit.js';
import { combatantName, laneStrike, localBattleLog } from '../core/battle-log.js';
import { formatElapsed } from '../core/battle-guide.js';

const badges = {
  first: '首杀', double: '双杀', triple: '三杀', quad: '四杀', penta: '五杀', shutdown: '终结',
};
const names = { hero: '神兽', wild: '野怪', boss: '首领', fang: '首领' };

export function matchFilter(row, filter) {
  if (row.kind === 'note') return filter === 'note';
  return filter === 'all' || row.kind === filter || (filter === 'boss' && row.kind === 'fang');
}

export function describeEntry(row, local) {
  const duel = row.kind === 'hero';
  const strike = duel && row.actor === 'minion' ? laneStrike(row.minionStrike) : null;
  const wild = duel && typeof row.actor === 'string' && !['minion', 'defense'].includes(row.actor);
  const actorTeam = wild ? null : duel ? 1 - row.team : row.team;
  const targetTeam = duel ? row.team : null;
  const label = (id, side) => {
    const allied = side === local.team;
    const tag = side === null ? '' : allied ? '我方' : '敌方';
    const name = id === 'minion' && strike ? strike.name : combatantName(id);
    return {
      text: allied && id === local.heroIdx ? name + '（我）' : id === 'team' ? tag : (tag ? tag + ' ' : '') + name,
      side: side === null ? 'neutral' : allied ? 'ally' : 'enemy',
    };
  };
  const fang = row.kind === 'fang';
  return {
    time: formatElapsed(row.at), kind: names[row.kind],
    actor: label(row.actor, actorTeam),
    action: fang ? '夺得' : wild ? '击倒' : '击败',
    target: fang ? { text: '穷奇牙', side: 'neutral' } : label(row.target, targetTeam),
    badge: strike?.action || badges[row.badge] || '',
  };
}

function entryNode(doc, row, local) {
  const result = describeEntry(row, local);
  const li = doc.createElement('li');
  li.dataset.kind = row.kind;
  const add = (name, text) => {
    const span = doc.createElement('span');
    span.className = name;
    span.textContent = text;
    li.append(span);
    return span;
  };
  add('log-time', result.time);
  add('log-kind', result.kind);
  const actor = add('log-actor ' + result.actor.side, result.actor.text);
  add('log-verb', result.action);
  const target = add(result.target.side, result.target.text);
  const source = row.kind === 'hero' ? row.actor : row.kind === 'fang' ? 'fang' : row.target;
  if (lairShape(source)) {
    const label = row.kind === 'hero' ? actor : target;
    label.prepend(svgEl('svg', { viewBox: '-20 -16 40 32', 'aria-hidden': 'true' }, lairInscription(source)));
  }
  if (result.badge) add('log-badge', result.badge);
  return li;
}

const riverForecast = {
  '晴': '浅沟露底', '涨水': '看沟口水线', '夜雨': '低沟漫水', '雨歇': '沟里仍有水',
  '退水': '留意断流', '夜': '花下易见', '黎明': '潭河分开',
};

function updateEffects(list, count, world) {
  const local = screenSubject(world);
  const rows = visibleStatuses(world, local);
  const bed = local && !local.dead && bedUnderfoot(world, local);
  if (bed) {
    const info = RIVERBED[bed.artId];
    rows.unshift({
      side: 'weather', hero: '脚下 · ' + info.name, time: timeLeft(bed.life),
      effect: { name: '最长', color: '#f9d187' }, detail: info.change + ' · 共用',
    });
  }
  const sky = world.practice?.ford ? null : world.weather;
  if (sky?.incoming) {
    const next = CONDITIONS[sky.incoming];
    const now = CONDITIONS[sky.condition];
    const range = Math.round(waterSight(sky));
    const detail = sky.condition === 'storm' ? '水中 ' + range + ' · 传雷 ' + Math.round(waterEchoReach(sky))
      : sky.condition === 'mist' ? '水中静行 ' + range + ' 步可见' : now?.cue || next.cue;
    if (now || sky.arrival <= 20) rows.unshift({
      side: 'weather', hero: now ? '天色 · ' + now.name : '天色预报',
      time: timeLeft(now ? sky.conditionLeft : sky.arrival),
      effect: { name: now ? '剩余' : '至' + next.name, color: '#ffdf9d' },
      detail,
    });
  }
  if (sky) rows.unshift({
    side: 'weather', hero: '弱水 · ' + sky.phase, time: timeLeft(sky.remaining),
    effect: { name: '至' + sky.next, color: '#8ce3dc' }, detail: '陆地 ' + Math.round(pilotSight(sky)) + ' · ' + riverForecast[sky.phase],
  });
  if (world.overdrivePhaseActive && local) {
    const faster = Math.round((openRoadSpeed(world.simTime) / MARCH_SPEED - 1) * 100);
    for (const team of [1 - local.team, local.team]) {
      const roads = LANES.filter(lane => canMarchFast(world, team, lane));
      if (!roads.length) continue;
      const labels = roads.map(lane => laneName(lane, local.team));
      const ally = team === local.team;
      rows.unshift({
        side: 'weather', hero: ally ? '我方兵线' : '敌方兵线',
        effect: { name: '急行', color: ally ? '#8ce3dc' : '#ffb1a9' },
        value: labels.length === 1 ? labels[0] : labels.length === 3 ? '三路' : labels.map(s => s[0]).join('、'),
        detail: '空路快 ' + faster + '% · 遇敌恢复',
      });
    }
  }
  if (world.overdrivePhaseActive) rows.unshift({
    side: 'weather', hero: '带兵攻门', effect: { name: '神兽', color: '#ffd890' },
    value: '×' + (1 + siegeBonus(world, true)).toFixed(2),
    detail: '小兵 ×' + (1 + siegeBonus(world, false)).toFixed(2) + ' · 清兵打断',
  });
  const doc = list.ownerDocument;
  const total = rows.length + ' 项';
  if (count.textContent !== total) count.textContent = total;
  if (!rows.length) {
    if (!list.querySelector('.log-empty')) {
      const empty = doc.createElement('li');
      empty.className = 'log-empty';
      empty.textContent = '暂无已知状态';
      list.replaceChildren(empty);
    }
    return;
  }
  if (list.firstChild?.className !== 'status-line') list.replaceChildren();
  // Updating a clock must not reset the scroll position of the list.
  while (list.childElementCount > rows.length) list.lastChild.remove();
  for (const [i, row] of rows.entries()) {
    let line = list.children[i];
    if (!line) {
      line = doc.createElement('li');
      line.className = 'status-line';
      for (let n = 0; n < 4; n++) line.append(doc.createElement('span'));
      list.append(line);
    }
    const [actor, title, timer, detail] = line.children;
    const who = row.side === 'weather' ? row.hero : row.isLocal ? row.hero + '（我）' :
      (row.side === 'ally' ? '我方 ' : '敌方 ') + row.hero;
    if (actor.textContent !== who) {
      actor.className = row.side;
      actor.textContent = who;
    }
    if (title.textContent !== row.effect.name) {
      title.textContent = row.effect.name;
      title.style.color = row.effect.color;
    }
    const value = row.value ?? row.time + 's';
    if (timer.textContent !== value) timer.textContent = value;
    if (detail.textContent !== row.detail) detail.textContent = row.detail;
  }
}

// Use one scroll position and filter across the scoreboard and the result.
// No DOM work is needed while the panel is closed.
export function bindBattleLog(app, review) {
  let drill;
  const panel = document.getElementById('battle-log');
  if (!panel) return;
  const home = panel.parentElement;
  const dialog = document.getElementById('round-log');
  const toggle = document.getElementById('btn-lb-log');
  const list = document.getElementById('log-list');
  const count = document.getElementById('log-count');
  const filters = panel.querySelectorAll('button[data-kind]');
  const status = panel.querySelector('[data-kind=status]');
  const notes = panel.querySelector('[data-kind=note]');
  let current = null, rendered = 0, selected = 'all';

  function select(kind) {
    selected = kind;
    for (const filter of filters) filter.setAttribute('aria-pressed', String(filter.dataset.kind === kind));
    list.replaceChildren();
    list.setAttribute('aria-label', kind === 'status' ? '当前可见状态' : kind === 'note' ? '见闻，展开查看原典与打法' : '战况，最近的在前');
    list.scrollTop = 0;
    rendered = 0;
  }

  function refresh(world) {
    if (panel.hidden) return;
    const local = screenSubject(world);
    const log = localBattleLog(world, local);
    if (!log) return;
    if (log !== current) {
      current = log;
      select('all');
    }
    if (panel.parentElement === dialog) notes.hidden = !log.some(row => isFieldNote(row, local));
    if (selected === 'note') {
      if (rendered !== log.length) {
        const canReview = world.state === 'gameover' && !world.duelMode && !app.multiplayer?.active && review;
        renderFieldNotes(list, count, log, local, canReview ? tryNote : null);
      }
      rendered = log.length;
      return;
    }
    if (selected === 'status') {
      updateEffects(list, count, world);
      return;
    }
    if (rendered === log.length && list.childElementCount) return;
    const offset = rendered && list.scrollTop;
    const oldHeight = offset && list.scrollHeight;
    if (!rendered || list.querySelector('.log-empty')) list.replaceChildren();
    const fragment = document.createDocumentFragment();
    for (let i = log.length - 1; i >= rendered; i--) {
      const row = log[i];
      if (matchFilter(row, selected)) fragment.append(entryNode(document, row, local));
    }
    rendered = log.length;
    list.prepend(fragment);
    count.textContent = list.childElementCount + ' 条';
    if (!list.childElementCount) {
      const empty = document.createElement('li');
      empty.className = 'log-empty';
      empty.textContent = selected === 'all' ? '还没有击败记录' : '还没有' + names[selected] + '记录';
      list.append(empty);
    }
    list.scrollTop = offset ? offset + list.scrollHeight - oldHeight : 0;
  }

  function closeLive() {
    if (panel.parentElement !== home) return;
    panel.hidden = true;
    status.hidden = false;
    notes.hidden = true;
    if (selected === 'note') select('all');
    app.hud.elLeaderboard.classList.remove('show-log');
    toggle.textContent = '战况';
    toggle.setAttribute('aria-expanded', 'false');
  }

  app._listen(toggle, 'click', () => {
    if (!panel.hidden) return closeLive();
    app.hud.showTacticalMap(false);
    app.hud.elLeaderboard.classList.add('show-log');
    toggle.textContent = '看战绩';
    toggle.setAttribute('aria-expanded', 'true');
    panel.hidden = false;
    refresh(app.world);
  });
  for (const button of filters) app._listen(button, 'click', () => {
    select(button.dataset.kind);
    refresh(app.world);
  });
  bindDialogFallback(dialog);
  const openReport = (tab = 'all') => {
    closeLive();
    status.hidden = true;
    current = localBattleLog(app.world, screenSubject(app.world));
    select(tab);
    dialog.append(panel);
    panel.hidden = false;
    openDialog(dialog);
    refresh(app.world);
  };
  async function tryNote(action, index, slot) {
    if (app.world.state !== 'gameover' || app._screenBlocked || app.multiplayer?.active || app.practice) return;
    const offset = list.scrollTop;
    closeDialog(dialog);
    await review(action);
    if (!app.practice) return;
    app.practice.resumeReport = () => {
      openReport('note');
      const fold = list.children[index]?.querySelector('details');
      if (!fold) return;
      for (const item of list.querySelectorAll('details')) item.open = item === fold;
      list.scrollTop = offset;
      const button = fold.querySelectorAll('button')[slot];
      button.focus({ preventScroll: true });
      // The player may have rotated the device inside the drill.
      const view = list.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      if (box.top < view.top || box.bottom > view.bottom) button.scrollIntoView({ block: 'nearest' });
    };
  }
  app._listen(document.getElementById('btn-go-log'), 'click', () => openReport());
  app._listen(document.getElementById('btn-duel-log'), 'click', () => openReport());
  app._listen(document.getElementById('go-note-more'), 'click', () => openReport('note'));
  app._listen(document.getElementById('btn-log-close'), 'click', () => closeDialog(dialog));
  app._listen(dialog, 'close', () => {
    home.append(panel);
    closeLive();
  });
  app._listen(document.getElementById('go-note-try'), 'click', () => {
    if (drill && app.world.state === 'gameover') review?.(drill);
  });
  function showHighlight(world) {
    const local = screenSubject(world);
    const entries = local ? selectFieldNotes(localBattleLog(world, local) || [], local) : [];
    const card = document.getElementById('go-note');
    drill = null;
    card.hidden = !entries.length;
    if (!entries.length) return;
    const first = entries[0];
    document.getElementById('go-note-title').textContent = '本局见闻 · ' + first.time + '　' + first.name;
    document.getElementById('go-note-quote').textContent = '「' + first.quote + '」《' + first.chapter + '》';
    document.getElementById('go-note-lesson').textContent = first.event + '。' + first.idea;
    document.getElementById('go-note-more').textContent = '全部见闻 ' + entries.length;
    drill = practiceForNote(first, local);
    const button = document.getElementById('go-note-try');
    button.textContent = drill.label;
    button.setAttribute('aria-label', drill.label + (drill.lessonMode ? '，AI 示范' : ''));
  }
  return { closeLive, refresh, showHighlight };
}
