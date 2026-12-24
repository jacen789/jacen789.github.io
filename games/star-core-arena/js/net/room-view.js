import { portraitPosition } from '../core/heroes.js';
import {
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  ROLE_ORDER,
  SKILL_ROLES,
  SKILL_TYPES,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { buildBalanced5v5Roster, lineupChanged, teamPalette, teamRows } from '../core/roster.js';
import {
  loadPlayerProfile,
  sanitizeProfileName,
  savePlayerProfile,
} from '../platform/profile-store.js';
import { generateQrMatrix } from '../platform/qrcode.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const cleanName = sanitizeProfileName;

export function formatDuration(ms) {
  const totalSec = Math.max(0, Math.round((ms || 0) / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function loadLocalProfile() {
  const p = loadPlayerProfile();
  return { name: p.name, color: p.color, coreMod: p.coreMod };
}

export function saveLocalProfile(profile) {
  return savePlayerProfile(profile);
}

function clearElement(el) {
  if (!el) return;
  if (typeof el.replaceChildren === 'function') {
    el.replaceChildren();
    return;
  }
  el.textContent = '';
  if (Array.isArray(el.children)) el.children.length = 0;
}

function setElementChildren(el, nodes) {
  if (!el) return;
  if (typeof el.replaceChildren === 'function') {
    el.replaceChildren(...nodes);
    return;
  }
  clearElement(el);
  if (typeof el.appendChild === 'function') {
    for (const node of nodes) el.appendChild(node);
  }
}

function buildQrSvgElement(text, { size = 136, margin = 2, dark = '#07111e', light = '#f8fafc' } = {}) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc || typeof doc.createElementNS !== 'function') return null;
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const vb = n + margin * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    let runStart = -1;
    for (let c = 0; c <= n; c++) {
      const bit = c < n ? matrix[r][c] : 0;
      if (bit && runStart < 0) {
        runStart = c;
      } else if (!bit && runStart >= 0) {
        const w = c - runStart;
        d += `M${runStart + margin},${r + margin}h${w}v1h-${w}z`;
        runStart = -1;
      }
    }
  }
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${vb} ${vb}`);
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', '房间二维码');

  const bg = doc.createElementNS(SVG_NS, 'rect');
  bg.setAttribute('width', '100%');
  bg.setAttribute('height', '100%');
  bg.setAttribute('fill', light);
  bg.setAttribute('rx', '1.5');

  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', dark);

  svg.append(bg, path);
  return svg;
}

export class RoomViewController {
  constructor(dom = {}) {
    this.$ = dom.getById || ((id) => (typeof document !== 'undefined' ? document.getElementById(id) : null));
    this.qs = dom.querySelector || ((sel) => (typeof document !== 'undefined' ? document.querySelector(sel) : null));
    this.qsa = dom.querySelectorAll || ((sel) => (typeof document !== 'undefined' ? document.querySelectorAll(sel) : []));
    this.createElement = dom.createElement || ((tag) => (typeof document !== 'undefined' ? document.createElement(tag) : null));
    this._swatchButtons = [];
  }

  _span(className, text = '') {
    const el = this.createElement('span');
    if (!el) return null;
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  setStatus(message, error = false) {
    const el = this.$('duel-status');
    if (!el) return;
    el.textContent = message;
    if (el.dataset) el.dataset.error = String(error);
  }

  setCardView(view) {
    const card = this.qs('#overlay-duel .duel-card');
    if (card?.dataset) {
      card.dataset.view = view;
      card.dataset.editProfile = 'false';
      card.scrollTop = 0;
      this.$('duel-edit-profile')?.setAttribute?.('aria-expanded', 'false');
    }
    const res = this.$('duel-result');
    if (res) res.hidden = view !== 'result';
  }

  clearSwatchHandlers() {
    for (const btn of this._swatchButtons) {
      if (btn) btn.onclick = btn.onkeydown = null;
    }
    this._swatchButtons.length = 0;
  }

  initSwatches({ onPickHero, localName }) {
    const nameInput = this.$('duel-name');
    if (nameInput) nameInput.value = localName || '';

    const wrap = this.$('duel-colors');
    if (!wrap) return;
    const probe = this.createElement('button');
    if (!probe) return;
    this.clearSwatchHandlers();

    const cols = [];
    for (const roleId of ROLE_ORDER) {
      const roleMeta = SKILL_ROLES[roleId] || { icon: '', name: roleId, color: '#38bdf8' };
      const col = this.createElement('div');
      col.className = 'duel-role-col';
      col.style?.setProperty?.('--role-col', roleMeta.color);
      const hdr = this.createElement('div');
      hdr.className = 'duel-role-hdr';
      hdr.textContent = roleMeta.name;
      col.appendChild(hdr);

      HERO_ROSTER.forEach((hero, idx) => {
        if (hero.role !== roleId) return;
        const sk = SKILL_TYPES[hero.skill] || {};
        const btn = this.createElement('button');
        btn.type = 'button';
        btn.className = 'duel-swatch duel-hero-chip';
        btn.dataset.heroIdx = String(idx);
        btn.style?.setProperty?.('--hero-col', hero.main);
        btn.title = `${hero.name}（${roleMeta.name}）· ${sk.name || ''}`;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', 'false');
        btn.setAttribute('aria-label', `${hero.name}（${roleMeta.name} · ${sk.name || ''}）`);

        const ico = this._span('duel-hero-ico');
        ico?.style?.setProperty?.('background-position', portraitPosition(idx));
        const nm = this._span('duel-hero-nm', hero.name);
        const lock = this._span('duel-hero-lock', '同职');
        if (lock) lock.hidden = true;
        btn.append(ico, nm, lock);

        btn.onclick = () => onPickHero(idx);
        btn.onkeydown = (event) => {
          const options = this._swatchButtons.filter(item => item.getAttribute('aria-disabled') !== 'true');
          const i = options.indexOf(btn);
          const deltas = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };
          let dest;
          if (event.key === 'Home') dest = options[0];
          else if (event.key === 'End') dest = options[options.length - 1];
          else if (Object.hasOwn(deltas, event.key)) dest = options[(i + deltas[event.key] + options.length) % options.length];
          if (!dest) return;
          event.preventDefault();
          dest.focus();
          dest.click();
        };
        this._swatchButtons.push(btn);
        col.appendChild(btn);
      });
      cols.push(col);
    }
    setElementChildren(wrap, cols);
  }

  refreshSwatches({ localProfile, localId, connected, isRoleTaken }) {
    const wrap = this.$('duel-colors');
    if (!wrap) return;
    const activeColor = localProfile.color ?? (localId === 0 ? DEFAULT_HERO_IDX : (localId % HERO_ROSTER.length));
    const queried = wrap.querySelectorAll ? wrap.querySelectorAll('.duel-swatch') : [];
    const buttons = queried.length > 0 ? queried : this._swatchButtons;
    Array.from(buttons).forEach((btn) => {
      const idx = Number(btn.dataset?.heroIdx);
      if (!Number.isInteger(idx)) return;
      const sel = idx === activeColor;
      const taken = connected ? Boolean(isRoleTaken(idx)) : false;
      btn.classList?.toggle?.('selected', sel);
      btn.classList?.toggle?.('role-taken', taken && !sel);
      const lock = btn.querySelector?.('.duel-hero-lock');
      if (lock) lock.hidden = !(taken && !sel);
      btn.setAttribute?.('aria-checked', String(sel));
      btn.setAttribute?.('aria-disabled', String(taken && !sel));
      btn.tabIndex = sel ? 0 : -1;
    });
  }

  setInviteExpanded(expanded) {
    const toggle = this.$('duel-invite-toggle');
    if (toggle) {
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.textContent = expanded ? '收起邀请' : '邀请好友';
    }
    const invite = this.$('duel-invite');
    if (invite) invite.hidden = !expanded;
    if (expanded) {
      const card = this.qs('#overlay-duel .duel-card');
      if (card) card.scrollTop = 0;
    }
  }

  showInvite(code, shareUrl) {
    const linkEl = this.$('duel-link');
    const codeEl = this.$('duel-code');
    const shareEl = this.$('duel-share');
    const qrEl = this.$('duel-qr');
    if (linkEl) linkEl.value = shareUrl;
    if (codeEl) codeEl.textContent = code;
    if (qrEl) {
      try {
        const svg = buildQrSvgElement(shareUrl, { size: 136, margin: 2 });
        if (svg) setElementChildren(qrEl, [svg]);
        else clearElement(qrEl);
      } catch {
        clearElement(qrEl);
      }
    }
    if (shareEl) shareEl.hidden = !(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
    if (this.$('duel-connect')) this.$('duel-connect').hidden = true;
    const toggle = this.$('duel-invite-toggle');
    if (toggle) {
      toggle.hidden = false;
      delete toggle.dataset.joined;
    }
    this.setInviteExpanded(true);
    if (this.$('duel-cancel-wait')) this.$('duel-cancel-wait').hidden = false;
  }

  resetLobbyUI(supportsPaste = false) {
    this.setCardView('lobby');
    if (this.$('duel-title')) this.$('duel-title').textContent = '好友联机';
    if (this.$('duel-code')) this.$('duel-code').textContent = '';
    if (this.$('duel-connect')) this.$('duel-connect').hidden = false;
    if (this.$('duel-invite-toggle')) this.$('duel-invite-toggle').hidden = true;
    this.setInviteExpanded(false);
    if (this.$('duel-rules-bar')) this.$('duel-rules-bar').hidden = true;
    if (this.$('duel-emotes')) this.$('duel-emotes').hidden = true;
    if (this.$('duel-emote-toast')) this.$('duel-emote-toast').hidden = true;
    if (this.$('duel-ready')) this.$('duel-ready').hidden = true;
    const assignment = this.$('duel-assignment');
    if (assignment) {
      delete assignment.dataset.assigned;
      assignment.textContent = '自动分队，每队各职业限一位';
    }
    if (this.$('duel-teams-board')) this.$('duel-teams-board').hidden = true;
    if (this.$('duel-create')) {
      this.$('duel-create').hidden = false;
      this.$('duel-create').disabled = false;
    }
    if (this.$('duel-join')) this.$('duel-join').disabled = false;
    if (this.$('duel-retry')) this.$('duel-retry').hidden = true;
    if (this.$('duel-paste')) this.$('duel-paste').hidden = !supportsPaste;
    if (this.$('duel-copy')) this.$('duel-copy').textContent = '复制链接';
    if (this.$('duel-copy-code')) this.$('duel-copy-code').textContent = '复制房间号';
    this.setStatus('输入同一房间号，或创建房间邀请好友。2 至 10 人开战，空位由电脑补齐。');
  }

  renderTeamsBoard(players, myTeam, localId) {
    if (!this.$('duel-teams-board')) return;
    const { bots } = buildBalanced5v5Roster(players.map(p => ({ heroIdx: p.color, team: p.team })));
    const icon = idx => {
      const el = this._span('duel-hero-ico');
      el.style.backgroundPosition = portraitPosition(idx);
      el.title = HERO_ROSTER[idx]?.name || '';
      return el;
    };
    for (const side of [myTeam, 1 - myTeam]) {
      const { tone } = teamPalette(side, myTeam);
      const humans = players.filter(p => p.team === side);
      const guards = bots.filter(p => p.team === side);
      const count = this.$(`duel-${tone}-count`);
      if (count) count.textContent = `${humans.length} 位玩家`;
      const list = this.$(`duel-${tone}-list`);
      if (!list || !this.createElement('div')) continue;
      const rows = humans.map(p => {
        const hero = HERO_ROSTER[p.color] || DEFAULT_HERO_SKIN;
        const mine = p.id === localId;
        const row = this.createElement('div');
        row.className = 'duel-slot-row';
        const name = this._span('duel-slot-name', p.name);
        name.title = p.name;
        row.append(icon(hero.idx), name);
        if (mine || p.isHost) row.append(this._span('duel-tag', mine ? '你' : '房主'));
        row.append(
          this._span('duel-slot-hero', hero.name),
          this._span(`duel-slot-ready${p.ready ? '' : ' wait'}`, p.ready ? '已准备' : '未准备'),
        );
        return row;
      });
      if (guards.length) {
        const row = this.createElement('div');
        row.className = 'duel-assistants';
        row.append(this._span('', '电脑补位'));
        for (const bot of guards) {
          const portrait = icon(bot.heroIdx);
          portrait.setAttribute('role', 'img');
          portrait.setAttribute('aria-label', portrait.title);
          row.append(portrait);
        }
        rows.push(row);
      }
      setElementChildren(list, rows);
    }
  }

  renderReady({ code, host, connected, localId, players, match, overAcked }) {
    const me = players?.find(p => p.id === localId);
    // A guest may have received hello with an ID before the first roster.
    // Don't advertise a provisional side or allow a premature ready.
    const canStart = Boolean(connected && me && players.length >= 2);
    const assignment = this.$('duel-assignment');
    if (assignment && canStart) {
      assignment.dataset.assigned = '';
      assignment.textContent = '我方蓝色 · 从左下向右上进攻';
    }
    if (code && this.$('duel-code')) this.$('duel-code').textContent = code;
    if (canStart) this.renderTeamsBoard(players, me.team, localId);
    const count = this.$('duel-ready-count');
    if (count && players) count.textContent = `已准备 ${players.filter(p => p.ready).length} / ${players.length}`;
    const readyBtn = this.$('duel-ready');
    if (readyBtn) {
      readyBtn.textContent = !canStart ? '等待队伍就绪'
        : me.ready ? '取消准备' : match?.phase === 'over' ? '准备再战' : '准备对战';
      readyBtn.disabled = !canStart;
    }

    const toggle = this.$('duel-invite-toggle');
    if (toggle) {
      toggle.hidden = !host || Boolean(match && match.phase !== 'over');
      if (toggle.hidden || (canStart && !toggle.dataset.joined)) {
        this.setInviteExpanded(false);
        if (canStart) toggle.dataset.joined = 'true';
      }
    }
    if (this.$('duel-cancel-wait')) this.$('duel-cancel-wait').hidden = connected;

    const syncEl = this.$('duel-sync-state');
    if (syncEl && match?.phase === 'over') {
      const synced = !host || overAcked;
      syncEl.textContent = !synced ? '正在同步战绩…'
        : lineupChanged(match.summary?.players, players) ? '下局重新分队计分' : '✓ 战绩已同步';
      syncEl.classList?.toggle?.('synced', synced);
    }
  }

  renderScoreboard({ match, wins, localId, localTeam, players, playerName }) {
    const board = this.$('duel-scoreboard');
    const myTeam = localTeam === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    const leftWins = wins?.[myTeam] ?? 0;
    const rightWins = wins?.[1 - myTeam] ?? 0;
    const multiOrTeam = (players && players.length > 2) || match?.isTeamWin;
    const leftLabel = multiOrTeam ? '我方' : playerName(localId);
    const rightLabel = multiOrTeam ? '敌方' : playerName(players?.find(p => p.id !== localId)?.id ?? (1 - localId));
    const leftColor = teamPalette(myTeam, myTeam).color;
    const rightColor = teamPalette(1 - myTeam, myTeam).color;
    const kills = match?.summary?.teamKills;

    const canDom = Boolean(this.createElement('div'));
    if (board && canDom) {
      const makeSide = (name, color, cls) => {
        const wrap = this.createElement('div');
        wrap.className = `duel-score-side ${cls}`;
        const dot = this._span('duel-score-dot');
        dot.style.background = color;
        dot.style.color = color;
        const label = this._span('duel-score-name', name);
        label.style.color = color;
        if (cls === 'right') {
          wrap.append(label, dot);
        } else {
          wrap.append(dot, label);
        }
        return wrap;
      };
      const vs = this.createElement('div');
      vs.className = 'duel-score-vs';
      vs.textContent = kills ? `${kills[myTeam]} : ${kills[1 - myTeam]}` : `${leftWins} : ${rightWins}`;
      setElementChildren(board, [
        makeSide(kills ? leftLabel + '击败' : leftLabel, leftColor, 'left'),
        vs,
        makeSide(kills ? rightLabel + '击败' : rightLabel, rightColor, 'right'),
      ]);
    }

    if (match?.phase === 'over') {
      this.setStatus(`第 ${match.round} 局 · 累计胜场　${leftLabel} ${leftWins} : ${rightWins} ${rightLabel}`);
    }
  }

  renderSettlement({
    match,
    wins,
    localId,
    host,
    players,
    playerName,
    killsTuple,
    skipSound = false,
    onSound = () => {},
    onVibrate = () => {},
  }) {
    this.setCardView('result');
    const isDraw = match.winner === -1;
    const myTeam = match.summary?.players?.find(p => p.id === localId)?.team ??
      players.find(p => p.id === localId)?.team ?? (host ? TEAM_BLUE : TEAM_RED);
    const isTeamWin = Boolean(match.isTeamWin || (players && players.length > 2));
    const isWinner = isTeamWin ? (!isDraw && match.winnerTeam === myTeam) : (match.winner === localId);

    const titleEl = this.$('duel-title');
    if (titleEl) {
      titleEl.textContent = isDraw
        ? '双方灵玉同时失守'
        : isTeamWin
          ? (isWinner ? '敌方灵玉已破' : '我方灵玉失守')
          : (isWinner ? '漂亮，你赢了！' : '惜败，再来一局。');
    }

    const badge = this.$('duel-result-badge');
    if (badge) {
      badge.textContent = isDraw ? '平局' : isWinner ? '胜利' : '失利';
      badge.classList?.toggle?.('danger', !isWinner && !isDraw);
    }

    const summary = match.summary;
    const timeEl = this.$('duel-result-time');
    if (timeEl) {
      timeEl.textContent = `用时 ${formatDuration(summary ? summary.duration : match.simTime)}`;
    }

    this.renderScoreboard({ match, wins, localId, localTeam: myTeam, players, playerName });

    const table = this.$('duel-stats-body');
    if (table && this.createElement('div')) {
      const nodes = [];
      if (isTeamWin && Array.isArray(summary?.players) && summary.players.length >= 2) {
        const hdr = this.createElement('div');
        hdr.className = 'duel-stat-row duel-room-table-hdr';
        hdr.append(
          this._span('duel-stat-val left', '阵营 · 玩家'),
          this._span('duel-stat-label', 'K/D/A'),
          this._span('duel-stat-val right', '伤害 · 灵力')
        );
        nodes.push(hdr);
        const sorted = summary.players.slice().sort(
          (a, b) =>
            (b.kills - a.kills) ||
            ((b.assists || 0) - (a.assists || 0)) ||
            (a.deaths - b.deaths) ||
            (b.maxLen - a.maxLen) ||
            ((b.damageDealt || 0) - (a.damageDealt || 0))
        );
        for (const p of teamRows(sorted, myTeam)) {
          const row = this.createElement('div');
          row.className = 'duel-stat-row';
          const teamOrb = teamPalette(p.team, myTeam).orb;
          const hero = HERO_ROSTER[(p.color ?? 0) % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
          const mvpBadge = summary.mvpId === p.id ? ' 👑MVP' : summary.svpId === p.id ? ' ⭐SVP' : '';
          const sL = this._span(`duel-stat-val left${p.id === localId ? ' lead' : ''}`, `${teamOrb} ${p.name || playerName(p.id ?? 0)} (${hero.name})${mvpBadge}`);
          const sM = this._span('duel-stat-label', `${p.kills}/${p.deaths}/${p.assists || 0}`);
          const sR = this._span('duel-stat-val right', `${Math.round(p.damageDealt || 0)}伤 · ${p.maxLen}灵`);
          row.append(sL, sM, sR);
          nodes.push(row);
        }
      } else {
        const [k0, k1] = killsTuple;
        const fallback = [
          { kills: k0, pvpKills: 0, botKills: k0, deaths: 0, maxLen: 5, maxCombo: 0 },
          { kills: k1, pvpKills: 0, botKills: k1, deaths: 0, maxLen: 5, maxCombo: 0 },
        ];
        const pMy = summary?.players?.find((p) => p.id === localId) || fallback[0];
        const pOpp = summary?.players?.find((p) => p.id !== localId) || fallback[1];
        const rows = [
          ['总击杀', pMy.kills, pOpp.kills, 'high'],
          ['对决击杀', pMy.pvpKills, pOpp.pvpKills, 'high'],
          ['击杀敌方', pMy.botKills, pOpp.botKills, 'high'],
          ['阵亡次数', pMy.deaths, pOpp.deaths, 'low'],
          ['峰值灵力', pMy.maxLen, pOpp.maxLen, 'high'],
          ['最高连杀', `×${pMy.maxCombo}`, `×${pOpp.maxCombo}`, 'high', pMy.maxCombo, pOpp.maxCombo],
        ];
        for (const [label, vL, vR, rule, rawL = vL, rawR = vR] of rows) {
          const row = this.createElement('div');
          row.className = 'duel-stat-row';
          const leftLead = rule === 'high' ? rawL > rawR : rawL < rawR;
          const rightLead = rule === 'high' ? rawR > rawL : rawR < rawL;
          const sL = this._span(`duel-stat-val left${leftLead ? ' lead' : ''}`, String(vL));
          const sM = this._span('duel-stat-label', label);
          const sR = this._span(`duel-stat-val right${rightLead ? ' lead' : ''}`, String(vR));
          row.append(sL, sM, sR);
          nodes.push(row);
        }
      }
      setElementChildren(table, nodes);
    }

    if (!skipSound) {
      if (isWinner) {
        onSound('victory');
        onVibrate([25, 25, 50]);
      } else {
        onSound('gameover');
        onVibrate([35, 25, 50]);
      }
    }
  }
}
