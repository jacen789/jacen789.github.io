import { portraitPosition } from '../core/heroes.js';
import {
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  MAX_ARENA_MECHS,
  ROLE_ORDER,
  SKILL_ROLES,
  SKILL_TYPES,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { buildBalanced5v5Roster, getHeroRole } from '../core/roster.js';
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
  return { name: p.name, color: p.color, team: p.team, coreMod: p.coreMod };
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
      if (view !== 'result') card.dataset.editProfile = 'false';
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

  refreshModeButtons({ players, localId, localProfile, duelCoop }) {
    const me = (players || []).find((p) => p.id === localId);
    const activeTeam = me ? me.team : (localProfile.team === TEAM_RED ? TEAM_RED : TEAM_BLUE);
    this.$('duel-join-blue')?.classList?.toggle?.('active', activeTeam === TEAM_BLUE);
    this.$('duel-join-blue')?.setAttribute?.('aria-pressed', String(activeTeam === TEAM_BLUE));
    this.$('duel-join-red')?.classList?.toggle?.('active', activeTeam === TEAM_RED);
    this.$('duel-join-red')?.setAttribute?.('aria-pressed', String(activeTeam === TEAM_RED));
    this.$('duel-mode-vs')?.classList?.toggle?.('active', !duelCoop);
    this.$('duel-mode-coop')?.classList?.toggle?.('active', Boolean(duelCoop));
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
    if (this.$('duel-invite')) this.$('duel-invite').hidden = false;
  }

  resetLobbyUI(supportsPaste = false) {
    this.setCardView('lobby');
    if (this.$('duel-title')) this.$('duel-title').textContent = '5v5 好友对战';
    if (this.$('duel-connect')) this.$('duel-connect').hidden = false;
    if (this.$('duel-invite')) this.$('duel-invite').hidden = true;
    if (this.$('duel-rules-bar')) this.$('duel-rules-bar').hidden = true;
    if (this.$('duel-host-hint')) this.$('duel-host-hint').hidden = true;
    if (this.$('duel-emotes')) this.$('duel-emotes').hidden = true;
    if (this.$('duel-emote-toast')) this.$('duel-emote-toast').hidden = true;
    if (this.$('duel-ready')) this.$('duel-ready').hidden = true;
    if (this.$('duel-players')) this.$('duel-players').hidden = true;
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
    this.setStatus('输入相同房间号相聚昆仑。2 至 10 人准备后开战，空位由 AI 补齐。');
  }

  renderTeamsBoard({ players, localId, duelCoop, playerName, readyFlags }) {
    const board = this.$('duel-teams-board');
    if (!board) return;
    const plist = Array.isArray(players) && players.length > 0
      ? players
      : [
          { id: 0, name: playerName(0), color: DEFAULT_HERO_IDX, team: TEAM_BLUE, ready: Boolean(readyFlags[0]), isHost: true },
          { id: 1, name: playerName(1), color: 1, team: duelCoop ? TEAM_BLUE : TEAM_RED, ready: Boolean(readyFlags[1]), isHost: false },
        ];
    const rosterHumans = plist.map((p) => ({
      heroIdx: p.color ?? 0,
      team: p.team === TEAM_RED ? TEAM_RED : TEAM_BLUE,
    }));
    const { bots } = buildBalanced5v5Roster(rosterHumans);

    const renderSide = (teamId, countId, rolesId, listId) => {
      const humans = plist.filter((p) => (p.team === TEAM_RED ? TEAM_RED : TEAM_BLUE) === teamId);
      const aiBots = bots.filter((b) => b.team === teamId);
      const countEl = this.$(countId);
      if (countEl) countEl.textContent = `${humans.length}真+${aiBots.length}AI / 5`;

      const rolesEl = this.$(rolesId);
      if (rolesEl && this.createElement('span')) {
        const humanRoles = new Set(humans.map((h) => getHeroRole(h.color)));
        const pips = ROLE_ORDER.map((r) => {
          const meta = SKILL_ROLES?.[r] || { icon: '', name: r };
          const isHum = humanRoles.has(r);
          const pip = this._span(`role-pip ${isHum ? 'human' : 'ai'}`, `${meta.icon} ${meta.name}`);
          pip.title = isHum ? '真人玩家' : 'AI 补位';
          return pip;
        });
        setElementChildren(rolesEl, pips);
      }

      const listEl = this.$(listId);
      if (listEl && this.createElement('div')) {
        const rows = [];
        for (const p of humans) {
          const hero = HERO_ROSTER[p.color % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
          const isMe = p.id === localId;
          const tag = p.isHost ? '房主' : isMe ? '你' : '友';
          const row = this.createElement('div');
          row.className = `duel-slot-row${isMe ? ' is-me' : ''}`;
          const dot = this._span('duel-slot-dot');
          if (dot?.style) dot.style.background = hero.main;
          const nameEl = this._span('duel-slot-name', `${hero.roleIcon}${p.name}（${hero.name}·${tag}）`);
          const readyEl = this._span(`duel-slot-ready${p.ready ? '' : ' wait'}`, p.ready ? '✓ 已准备' : '未准备');
          row.append(dot, nameEl, readyEl);
          rows.push(row);
        }
        for (const b of aiBots) {
          const hero = HERO_ROSTER[b.heroIdx % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
          const row = this.createElement('div');
          row.className = 'duel-slot-row is-ai';
          const dot = this._span('duel-slot-dot');
          if (dot?.style) dot.style.background = hero.main;
          const nameEl = this._span('duel-slot-name', `🤖 AI · ${hero.roleIcon}${hero.name}`);
          const readyEl = this._span('duel-slot-ready', '补位');
          row.append(dot, nameEl, readyEl);
          rows.push(row);
        }
        setElementChildren(listEl, rows);
      }
    };

    renderSide(TEAM_BLUE, 'duel-blue-count', 'duel-blue-roles', 'duel-blue-list');
    renderSide(TEAM_RED, 'duel-red-count', 'duel-red-roles', 'duel-red-list');
  }

  renderReady({
    host,
    connected,
    localId,
    players,
    readyFlags,
    duelCoop,
    match,
    overAcked,
    playerName,
    playerPalette,
  }) {
    const plist = Array.isArray(players) && players.length > 0 ? players : null;
    const myPlayer = plist ? plist.find((p) => p.id === localId) : null;
    const meReady = myPlayer ? Boolean(myPlayer.ready) : Boolean(readyFlags[localId]);
    const otherPlayer = plist ? plist.find((p) => p.id !== localId) : null;
    const otherReady = otherPlayer ? Boolean(otherPlayer.ready) : Boolean(readyFlags[1 - localId]);
    const otherId = otherPlayer ? otherPlayer.id : (1 - localId);
    const myPal = playerPalette(localId);
    const oppPal = playerPalette(otherId);
    const mySk = SKILL_TYPES[myPal.skill] || {};
    const oppSk = SKILL_TYPES[oppPal.skill] || {};
    const myRole = host ? ' · 主机' : '';
    const oppRole = !host && otherId === 0 ? ' · 主机' : '';

    const elMe = this.$('duel-me');
    if (elMe) {
      elMe.textContent = `${playerName(localId)}（你${myRole} · ${mySk.icon || ''}${myPal.name}）· ${meReady ? '已准备' : '未准备'}`;
      if (elMe.style) {
        elMe.style.color = myPal.main;
        elMe.style.borderColor = myPal.main + '55';
      }
    }

    const oppTag = (myPlayer && otherPlayer ? myPlayer.team === otherPlayer.team : duelCoop) ? '队友' : '对手';
    const elOther = this.$('duel-other');
    if (elOther) {
      elOther.textContent = otherPlayer || !plist
        ? `${playerName(otherId)}（${oppTag}${oppRole} · ${oppSk.icon || ''}${oppPal.name}）· ${otherReady ? '已准备' : '未准备'}`
        : '等待队友加入房间…';
      if (elOther.style) {
        elOther.style.color = oppPal.main;
        elOther.style.borderColor = oppPal.main + '55';
      }
    }

    const pCount = plist ? plist.length : 2;
    if (this.$('duel-players')) this.$('duel-players').hidden = !connected || pCount > 2;
    this.renderTeamsBoard({ players, localId, duelCoop, playerName, readyFlags });

    const canStart = pCount >= 2;
    const readyBtn = this.$('duel-ready');
    if (readyBtn) {
      readyBtn.textContent = !canStart
        ? `等待好友加入 (${pCount}/${MAX_ARENA_MECHS})…`
        : meReady
          ? '取消准备（等待全员…）'
          : match?.phase === 'over'
            ? '准备再战'
            : '准备对战';
      readyBtn.disabled = !canStart;
    }

    if (this.$('duel-invite')) {
      const inLobby = connected && (!match || match.phase === 'over');
      this.$('duel-invite').hidden = !(host && inLobby);
    }

    const syncEl = this.$('duel-sync-state');
    if (syncEl && match?.phase === 'over') {
      const synced = !host || overAcked;
      syncEl.textContent = synced ? '✓ 全场战绩已同步' : '⏳ 正在向好友同步结算…';
      syncEl.classList?.toggle?.('synced', synced);
    }
  }

  renderScoreboard({ match, wins, localId, localTeam, players, playerName, playerPalette }) {
    const board = this.$('duel-scoreboard');
    const blueWins = wins?.[TEAM_BLUE] ?? 0;
    const redWins = wins?.[TEAM_RED] ?? 0;
    const myTeam = localTeam === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    const leftWins = myTeam === TEAM_RED ? redWins : blueWins;
    const rightWins = myTeam === TEAM_RED ? blueWins : redWins;
    const multiOrTeam = (players && players.length > 2) || match?.isTeamWin;
    const leftLabel = multiOrTeam ? (myTeam === TEAM_RED ? '🔴 红队' : '🔵 蓝队') : playerName(localId);
    const rightLabel = multiOrTeam
      ? (myTeam === TEAM_RED ? '🔵 蓝队' : '🔴 红队')
      : playerName(players?.find((p) => p.id !== localId)?.id ?? (1 - localId));
    const leftColor = multiOrTeam
      ? (myTeam === TEAM_RED ? '#f43f5e' : '#38bdf8')
      : playerPalette(localId).main;
    const rightColor = multiOrTeam
      ? (myTeam === TEAM_RED ? '#38bdf8' : '#f43f5e')
      : playerPalette(players?.find((p) => p.id !== localId)?.id ?? (1 - localId)).main;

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
      vs.textContent = `${leftWins} : ${rightWins}`;
      setElementChildren(board, [
        makeSide(leftLabel, leftColor, 'left'),
        vs,
        makeSide(rightLabel, rightColor, 'right'),
      ]);
    }

    if (match?.phase === 'over') {
      this.setStatus(`${match.reason} · 大比分 ${leftWins} : ${rightWins}（${leftLabel} : ${rightLabel}）`);
    }
  }

  renderSettlement({
    match,
    wins,
    localId,
    host,
    duelCoop,
    players,
    playerName,
    playerPalette,
    killsTuple,
    skipSound = false,
    onSound = () => {},
    onVibrate = () => {},
  }) {
    this.setCardView('result');
    const isDraw = match.winner === -1;
    const myTeam = players.find((p) => p.id === localId)?.team ?? (host ? TEAM_BLUE : (duelCoop ? TEAM_BLUE : TEAM_RED));
    const isTeamWin = Boolean(match.isTeamWin || (players && (players.length > 2 || duelCoop)));
    const isWinner = isTeamWin ? (!isDraw && match.winnerTeam === myTeam) : (match.winner === localId);

    const titleEl = this.$('duel-title');
    if (titleEl) {
      titleEl.textContent = isDraw
        ? '势均力敌，本局平局。'
        : isTeamWin
          ? (isWinner ? `${myTeam === TEAM_BLUE ? '🔵 蓝队' : '🔴 红队'}凯旋，大获全胜！` : '惜败一筹，重整旗鼓再来！')
          : (isWinner ? '漂亮，你赢了！' : '惜败，再来一局。');
    }

    const badge = this.$('duel-result-badge');
    if (badge) {
      badge.textContent = isDraw ? `🤝 平局 · ${match.reason}` : isWinner ? `🏆 胜出 · ${match.reason}` : `💥 败北 · ${match.reason}`;
      badge.classList?.toggle?.('danger', !isWinner && !isDraw);
    }

    const summary = match.summary;
    const timeEl = this.$('duel-result-time');
    if (timeEl) {
      timeEl.textContent = `用时 ${formatDuration(summary ? summary.duration : match.simTime)}`;
    }

    this.renderScoreboard({ match, wins, localId, localTeam: myTeam, players, playerName, playerPalette });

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
        for (const p of sorted) {
          const row = this.createElement('div');
          row.className = 'duel-stat-row';
          const teamOrb = p.team === TEAM_RED ? '🔴' : '🔵';
          const hero = HERO_ROSTER[(p.color ?? 0) % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
          const mvpBadge = summary.mvpId === p.id ? ' 👑MVP' : summary.svpId === p.id ? ' ⭐SVP' : '';
          const sL = this._span(`duel-stat-val left${p.id === localId ? ' lead' : ''}`, `${teamOrb} ${p.name || playerName(p.id ?? 0)} (${hero.name})${mvpBadge}`);
          const sM = this._span('duel-stat-label', `${p.kills}/${p.deaths}/${p.assists || 0}`);
          const sR = this._span('duel-stat-val right', `${Math.round(p.damageDealt || 0)}伤 · ${p.maxLen}能`);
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
