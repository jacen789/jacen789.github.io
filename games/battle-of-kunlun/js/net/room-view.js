import { canReady } from './room-rules.js';
import { bindReportSort, fieldScoreNodes } from '../ui/scoreboard-view.js';
import { contributionTags, jadeResult } from '../core/match-score.js';
import { drawEmblem } from '../ui/emblems.js';
import { createHeroGrid } from '../ui/hero-grid.js';
import { portraitPosition } from '../core/heroes.js';
import {
  ARENA_BASES,
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { buildBalanced5v5Roster, getLengthTier, lineupChanged, matchRows, reportSides, reportValue, REPORT_SORT, teamPalette } from '../core/roster.js';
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

  setCardView(view, editing = false) {
    const card = this.qs('#overlay-duel .duel-card');
    if (card?.dataset) {
      card.dataset.view = view;
      card.dataset.editProfile = String(editing);
      card.scrollTop = 0;
    }
    const toggle = this.$('duel-edit-profile');
    if (toggle) {
      toggle.hidden = view !== 'result';
      toggle.textContent = editing ? '看战报' : '换神兽';
      toggle.setAttribute?.('aria-expanded', String(editing));
    }
    const title = this.$('duel-title');
    if (title && view === 'result') title.textContent = editing ? '再选神兽' : this._resultTitle;
    const res = this.$('duel-result');
    if (res) res.hidden = view !== 'result' || editing;
    if (editing) {
      this.setInviteExpanded(false);
      this.qs('.duel-hero-chip.selected')?.focus?.({ preventScroll: true });
    }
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

    const seal = this.$('duel-seal');
    if (seal) setElementChildren(seal, CORE_MODULES.map((mod, index) => {
      const button = this.createElement('button');
      button.type = 'button';
      button.dataset.seal = String(index);
      button.textContent = mod.shortName;
      button.title = mod.desc;
      button.setAttribute('aria-description', mod.desc);
      return button;
    }));
    const { headers, buttons } = createHeroGrid(this.createElement, onPickHero, { room: true });
    this._swatchButtons = buttons;
    setElementChildren(wrap, [...headers, ...buttons]);
  }

  refreshSwatches({ localProfile, localId, connected, isRoleTaken }) {
    const wrap = this.$('duel-colors');
    if (!wrap) return;
    for (const button of this.$('duel-seal')?.children || []) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.seal) === (localProfile.coreMod ?? 0)));
    }
    const activeColor = localProfile.color ?? (localId === 0 ? DEFAULT_HERO_IDX : (localId % HERO_ROSTER.length));
    const hero = HERO_ROSTER[activeColor] || DEFAULT_HERO_SKIN;
    const choice = this.$('duel-choice');
    const skills = this.$('duel-skills');
    if (choice && skills && choice.dataset.heroIdx !== String(hero.idx)) {
      choice.dataset.heroIdx = String(hero.idx);
      choice.textContent = hero.name + ' · ' + hero.title;
      setElementChildren(skills, hero.skills.map(skill => {
        const item = this.createElement('div');
        const icon = this._span('duel-mark');
        drawEmblem(icon, skill.id);
        const title = this.createElement('strong');
        title.textContent = skill.name;
        item.append(icon, title, this._span('', skill.tag));
        return item;
      }));
    }
    const takenRoles = new Set();
    const queried = wrap.querySelectorAll ? wrap.querySelectorAll('.duel-swatch') : [];
    const buttons = queried.length > 0 ? queried : this._swatchButtons;
    Array.from(buttons).forEach((btn) => {
      const idx = Number(btn.dataset?.heroIdx);
      if (!Number.isInteger(idx)) return;
      const sel = idx === activeColor;
      const taken = connected ? Boolean(isRoleTaken(idx)) : false;
      btn.classList?.toggle?.('selected', sel);
      btn.classList?.toggle?.('role-taken', taken && !sel);
      if (taken && !sel) {
        takenRoles.add(HERO_ROSTER[idx].role);
        btn.setAttribute('aria-description', '队友已选' + HERO_ROSTER[idx].roleLabel);
      } else {
        btn.removeAttribute?.('aria-description');
      }
      btn.setAttribute?.('aria-checked', String(sel));
      btn.setAttribute?.('aria-disabled', String(taken && !sel));
      btn.tabIndex = sel ? 0 : -1;
    });
    wrap.querySelectorAll?.('[data-role]').forEach(label => {
      const role = label.dataset.role;
      label.classList.toggle('chosen-role', role === hero.role);
      label.classList.toggle('taken-role', takenRoles.has(role));
      label.title = takenRoles.has(role) ? '队友已选' + label.textContent : '';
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
    if (this.$('duel-link')) this.$('duel-link').hidden = true;
    if (expanded) {
      const card = this.qs('#overlay-duel .duel-card');
      if (card) card.scrollTop = 0;
    }
  }

  showInvite(code, shareUrl) {
    this.inviteUrl = shareUrl;
    const codeEl = this.$('duel-code');
    const shareEl = this.$('duel-share');
    const qrEl = this.$('duel-qr');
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
    this.inviteUrl = '';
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
      assignment.textContent = '自动分队 · 同职限一位';
    }
    if (this.$('duel-teams-board')) this.$('duel-teams-board').hidden = true;
    if (this.$('duel-create')) {
      this.$('duel-create').hidden = false;
      this.$('duel-create').disabled = false;
    }
    if (this.$('duel-join')) this.$('duel-join').disabled = false;
    if (this.$('duel-retry')) this.$('duel-retry').hidden = true;
    if (this.$('duel-paste')) this.$('duel-paste').hidden = !supportsPaste;
    this.setStatus('可同队打电脑或分队对抗 · 休闲 / 标准 / 强敌');
  }

  _portrait(idx) {
    const el = this._span('duel-hero-ico');
    el.style.backgroundPosition = portraitPosition(idx);
    el.title = HERO_ROSTER[idx]?.name || '';
    return el;
  }

  renderTeamsBoard(players, myTeam, localId, rosterSeed, onSwap, onRemove) {
    if (!this.$('duel-teams-board')) return;
    const { bots } = buildBalanced5v5Roster(
      players.slice().sort((a, b) => a.id - b.id).map(p => ({ heroIdx: p.color, team: p.team })), rosterSeed,
    );
    let picked = null;
    const hint = this.$('duel-assignment');
    const original = hint?.textContent;
    for (const side of [myTeam, 1 - myTeam]) {
      const { tone } = teamPalette(side, myTeam);
      const humans = players.filter(p => p.team === side);
      const guards = bots.filter(p => p.team === side);
      const count = this.$(`duel-${tone}-count`);
      if (count) count.textContent = humans.length ? `${humans.length} 位玩家` : `${guards.length} 位电脑`;
      const list = this.$(`duel-${tone}-list`);
      if (!list || !this.createElement('div')) continue;
      const rows = humans.map(p => {
        const hero = HERO_ROSTER[p.color] || DEFAULT_HERO_SKIN;
        const mine = p.id === localId;
        const action = p.offline ? onRemove : onSwap;
        const row = this.createElement(action ? 'button' : 'div');
        row.className = 'duel-slot-row';
        if (action) {
          row.type = 'button';
          row.dataset.seat = p.id;
          row.title = (p.offline ? '移出离线成员 ' : '点两队各一人互换位置 · ') + p.name;
          if (!p.offline) row.setAttribute('aria-pressed', 'false');
          row.onclick = () => {
            if (p.offline) return onRemove(p.id);
            picked?.row.setAttribute('aria-pressed', 'false');
            if (picked && picked.player.team !== p.team) return onSwap(picked.player.id, p.id);
            picked = picked?.player === p ? null : { player: p, row };
            row.setAttribute('aria-pressed', String(!!picked));
            if (hint) hint.textContent = picked ? '再点另一队互换' : original;
          };
        }
        if (p.offline) row.classList.add('offline');
        const name = this._span('duel-slot-name', p.name);
        name.title = p.name;
        row.append(this._portrait(hero.idx), name);
        if (mine || p.isHost) row.append(this._span('duel-tag', mine ? '你' : '房主'));
        row.append(
          this._span('duel-slot-hero', hero.name),
          this._span(`duel-slot-ready${p.ready ? '' : ' wait'}`, p.offline ? (action ? '离线·移出' : '离线') : p.ready ? '已准备' : '未准备'),
        );
        return row;
      });
      if (guards.length) {
        const row = this.createElement('div');
        row.className = 'duel-assistants';
        row.append(this._span('', '电脑补位'));
        for (const bot of guards) {
          const portrait = this._portrait(bot.heroIdx);
          portrait.setAttribute('role', 'img');
          portrait.setAttribute('aria-label', portrait.title);
          row.append(portrait);
        }
        rows.push(row);
      }
      setElementChildren(list, rows);
    }
  }

  renderReady({ code, round = 0, host, connected, localId, players, match, overAcked,
    teamMode, onSwap, onRemove }) {
    const me = players?.find(p => p.id === localId);
    // A guest may have received hello with an ID before the first roster.
    // Don't advertise a provisional side or allow a premature ready.
    const hasRoster = connected && me && players.length >= 2;
    const canStart = hasRoster && canReady(players, teamMode);
    const manage = host && (!match || match.phase === 'over');
    const swap = manage && teamMode === 'versus' && onSwap;
    const assignment = this.$('duel-assignment');
    if (assignment && hasRoster) {
      assignment.dataset.assigned = '';
      assignment.textContent = swap ? '点两队各一人互换' : '我方蓝色 · 左下出发';
    }
    if (code && this.$('duel-code')) this.$('duel-code').textContent = code;
    const board = this.$('duel-teams-board');
    if (board) board.hidden = !hasRoster;
    if (hasRoster) this.renderTeamsBoard(players, me.team, localId, code + '/' + (round + 1),
      swap, manage && onRemove);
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
      if (toggle.hidden || (hasRoster && !toggle.dataset.joined)) {
        this.setInviteExpanded(false);
        if (hasRoster) toggle.dataset.joined = 'true';
      }
    }
    if (this.$('duel-cancel-wait')) this.$('duel-cancel-wait').hidden = connected;

    const syncEl = this.$('duel-sync-state');
    if (syncEl && match?.phase === 'over') {
      const synced = !host || overAcked;
      const regroup = synced && lineupChanged(match.summary?.players, players);
      syncEl.textContent = !synced ? '正在同步战绩…' : regroup ? '下局重新分队计分' : '✓ 战绩已同步';
      syncEl.classList?.toggle?.('synced', synced);
      syncEl.classList?.toggle?.('confirmed', synced && !regroup);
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
      const rows = [
        makeSide(kills ? leftLabel + '击败' : leftLabel, leftColor, 'left'),
        vs,
        makeSide(kills ? rightLabel + '击败' : rightLabel, rightColor, 'right'),
      ];
      const hp = match?.summary?.remainingJadeHp;
      const winner = match?.winnerTeam;
      if (hp > 0 && (winner === TEAM_BLUE || winner === TEAM_RED)) {
        const ours = winner === myTeam;
        const jade = this._span('duel-jade ' + (ours ? 'blue' : 'red'), jadeResult(hp, ours));
        jade.style.setProperty('--jade-hp', 100 * hp / ARENA_BASES[winner].maxHp + '%');
        rows.push(jade);
      }
      setElementChildren(board, rows);
    }

    if (match?.phase === 'over') {
      this.setStatus(`第${match.round}局 · 胜场　${leftLabel} ${leftWins} : ${rightWins} ${rightLabel}`);
    }
  }

  reportSeat(p, myTeam, localId, playerName, metric) {
    const hero = HERO_ROSTER[p.heroIdx] || DEFAULT_HERO_SKIN;
    const name = p.name || playerName(p.id ?? 0);
    const ally = p.team === myTeam;
    const detail = this.createElement('details');
    detail.className = 'duel-stat-entry';
    detail.dataset.role = hero.role;
    const row = this.createElement('summary');
    row.className = 'duel-stat-row ' + (ally ? 'blue' : 'red');
    const pilot = this._span('duel-stat-val duel-stat-player' + (p.id === localId ? ' lead' : ''));
    const level = reportValue(p, 'level') + ' 级';
    pilot.title = [ally ? '我方' : '敌方', name, hero.roleLabel, hero.name, level].join(' · ');
    pilot.setAttribute('aria-label', pilot.title + ' ' + p.mvpBadge);
    pilot.append(this._portrait(hero.idx), this._span('duel-stat-role', hero.roleLabel),
      this._span('duel-stat-beast', hero.name), this._span('duel-slot-name', name));
    if (p.mvpBadge) pilot.append(this._span('duel-stat-award', p.mvpBadge));
    const kda = this._span('duel-stat-label', [p.kills, p.deaths, p.assists || 0].join('/'));
    const impact = this._span('duel-stat-val right duel-stat-impact', String(reportValue(p, metric)));
    impact.append(this._span('duel-stat-heal', String(reportValue(p, 'healingDone'))));
    row.append(pilot, kda, impact);
    const tags = this._span('duel-contributions');
    tags.append(this._span('duel-stat-level', name + ' · ' + level + ' · ' + (CORE_MODULES[p.coreMod] || CORE_MODULES[0]).shortName));
    for (const tag of contributionTags(p)) tags.append(this._span('', tag));
    if (metric !== 'damageDealt') tags.append(this._span('', '伤害 ' + reportValue(p, 'damageDealt')));
    detail.append(row, tags);
    detail.ontoggle = () => {
      if (detail.open) detail.scrollIntoView({ block: 'nearest' });
    };
    return detail;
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
    const isDraw = match.winner === -1;
    const myTeam = match.summary?.players?.find(p => p.id === localId)?.team ??
      players.find(p => p.id === localId)?.team ?? (host ? TEAM_BLUE : TEAM_RED);
    const isTeamWin = Boolean(match.isTeamWin || (players && players.length > 2));
    const isWinner = isTeamWin ? (!isDraw && match.winnerTeam === myTeam) : (match.winner === localId);

    this._resultTitle = isDraw ? '双方木禾同时失守'
      : isTeamWin ? (isWinner ? '敌方木禾已断' : '我方木禾失守')
        : (isWinner ? '漂亮，你赢了！' : '惜败，再来一局。');
    this.setCardView('result');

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
      table.scrollTop = 0;
      const nodes = [];
      if (isTeamWin && Array.isArray(summary?.players) && summary.players.length >= 2) {
        const entries = matchRows(summary, myTeam);
        const sort = this.$('duel-sort');
        if (sort) sort.hidden = false;
        bindReportSort(this, sort, order => {
          const metric = ['role', 'kills', 'assists'].includes(order) ? 'damageDealt' : order;
          const rows = reportSides(entries, myTeam, order);
          const hdr = this.createElement('div');
          hdr.className = 'duel-room-table-hdr';
          for (const label of ['我方', '敌方']) {
            const side = this._span('duel-stat-row');
            side.append(this._span('', label + ' · 点行查详情'), this._span('duel-stat-label', 'K/D/A'),
              this._span('duel-stat-val right', REPORT_SORT[metric] + ' / 治疗'));
            hdr.append(side);
          }
          const seats = [hdr];
          // Interleave seats in reading order so an open detail keeps the
          // opposite seat on that same row. Reordering never changes teams.
          for (let i = 0; i < Math.max(rows[0].length, rows[1].length); i++) {
            for (const side of rows) {
              const p = side[i];
              seats.push(p ? this.reportSeat(p, myTeam, localId, playerName, metric) : this.createElement('div'));
            }
          }
          setElementChildren(table, [...seats, ...fieldScoreNodes(this, summary.fieldScore, myTeam)]);
          table.scrollTop = 0;
        });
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
          ['本局等级', getLengthTier(pMy.maxLen).level, getLengthTier(pOpp.maxLen).level, 'high'],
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
      if (nodes.length) {
        const sort = this.$('duel-sort');
        if (sort) sort.hidden = true;
        setElementChildren(table, nodes);
      }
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
