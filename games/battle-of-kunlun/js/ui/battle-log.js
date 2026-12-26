import { bindDialogFallback, closeDialog, openDialog } from '../../../../shared/app-kit.js';
import { combatantName, localBattleLog } from '../core/battle-log.js';
import { formatElapsed } from '../core/battle-guide.js';

const badges = {
  first: '首杀', double: '双杀', triple: '三杀', quad: '四杀', penta: '五杀', shutdown: '终结',
};
const names = { hero: '神兽', wild: '野怪', boss: '首领', fang: '首领' };

export function matchFilter(row, filter) {
  return filter === 'all' || row.kind === filter || (filter === 'boss' && row.kind === 'fang');
}

export function describeEntry(row, local) {
  const duel = row.kind === 'hero';
  const wild = duel && typeof row.actor === 'string' && !['minion', 'defense'].includes(row.actor);
  const actorTeam = wild ? null : duel ? 1 - row.team : row.team;
  const targetTeam = duel ? row.team : null;
  const label = (id, side) => {
    const allied = side === local.team;
    const tag = side === null ? '' : allied ? '我方' : '敌方';
    const name = combatantName(id);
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
    badge: badges[row.badge] || '',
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
  };
  add('log-time', result.time);
  add('log-kind', result.kind);
  add('log-actor ' + result.actor.side, result.actor.text);
  add('log-verb', result.action);
  add(result.target.side, result.target.text);
  if (result.badge) add('log-badge', result.badge);
  return li;
}

// Use one scroll position and filter across the scoreboard and the result.
// No DOM work is needed while the panel is closed.
export function bindBattleLog(app) {
  const panel = document.getElementById('battle-log');
  if (!panel) return;
  const home = panel.parentElement;
  const dialog = document.getElementById('round-log');
  const toggle = document.getElementById('btn-lb-log');
  const list = document.getElementById('log-list');
  const count = document.getElementById('log-count');
  const filters = panel.querySelectorAll('button[data-kind]');
  let current = null, rendered = 0, selected = 'all';

  function refresh(world) {
    if (panel.hidden) return;
    const log = localBattleLog(world);
    if (!log) return;
    if (log !== current) {
      current = log;
      rendered = 0;
      selected = 'all';
    } else if (rendered === log.length && list.childElementCount) return;
    const local = world.getLocalMech();
    const offset = rendered && list.scrollTop;
    const oldHeight = offset && list.scrollHeight;
    if (!rendered || list.querySelector('.log-empty')) list.replaceChildren();
    for (const button of filters) button.setAttribute('aria-pressed', String(button.dataset.kind === selected));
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
    selected = button.dataset.kind;
    rendered = 0;
    refresh(app.world);
  });
  bindDialogFallback(dialog);
  const openReport = () => {
    closeLive();
    dialog.append(panel);
    panel.hidden = false;
    openDialog(dialog);
    refresh(app.world);
  };
  app._listen(document.getElementById('btn-go-log'), 'click', openReport);
  app._listen(document.getElementById('btn-duel-log'), 'click', openReport);
  app._listen(document.getElementById('btn-log-close'), 'click', () => closeDialog(dialog));
  app._listen(dialog, 'close', () => {
    home.append(panel);
    closeLive();
  });
  return { closeLive, refresh };
}
