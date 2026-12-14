import {
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  LEGACY_STORAGE_KEYS,
  MAX_ARENA_SNAKES,
  ROLE_ORDER,
  SKILL_ROLES,
  SKILL_TYPES,
  STORAGE_KEYS,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { escapeHtml } from '../core/math.js';
import { buildBalanced5v5Roster, getHeroRole } from '../core/roster.js';
import { renderQrSvg } from '../platform/qrcode.js';
import { readStorageItem, writeStorageItem } from '../platform/storage.js';

export const cleanName = (raw, fallback) =>
  String(raw || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 12) || fallback;

export function formatDuration(ms) {
  const totalSec = Math.max(0, Math.round((ms || 0) / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function loadLocalProfile() {
  try {
    const raw = JSON.parse(readStorageItem(STORAGE_KEYS.profile, LEGACY_STORAGE_KEYS.profile) || '{}');
    const idx = Number.isInteger(raw.hero) ? raw.hero : raw.color;
    const color = Number.isInteger(idx) && idx >= 0 && idx < HERO_ROSTER.length ? idx : null;
    const team = raw.team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    return { name: cleanName(raw.name, ''), color, team };
  } catch {
    return { name: '', color: null, team: TEAM_BLUE };
  }
}

export function saveLocalProfile(profile) {
  try {
    const raw = JSON.parse(readStorageItem(STORAGE_KEYS.profile, LEGACY_STORAGE_KEYS.profile) || '{}');
    raw.name = profile.name || '';
    if (profile.color != null) {
      raw.color = profile.color;
      raw.hero = profile.color;
    }
    if (profile.team === TEAM_BLUE || profile.team === TEAM_RED) {
      raw.team = profile.team;
    }
    writeStorageItem(STORAGE_KEYS.profile, JSON.stringify(raw));
  } catch {}
}

export class RoomViewController {
  constructor(dom = {}) {
    this.$ = dom.getById || ((id) => (typeof document !== 'undefined' ? document.getElementById(id) : null));
    this.qs = dom.querySelector || ((sel) => (typeof document !== 'undefined' ? document.querySelector(sel) : null));
    this.qsa = dom.querySelectorAll || ((sel) => (typeof document !== 'undefined' ? document.querySelectorAll(sel) : []));
    this.createElement = dom.createElement || ((tag) => (typeof document !== 'undefined' ? document.createElement(tag) : null));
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

  initSwatches({ onPickHero, localName }) {
    const nameInput = this.$('duel-name');
    if (nameInput) nameInput.value = localName || '';

    const wrap = this.$('duel-colors');
    if (!wrap) return;
    const probe = this.createElement('button');
    if (!probe) return;
    wrap.innerHTML = '';

    for (const roleId of ROLE_ORDER) {
      const roleMeta = SKILL_ROLES[roleId] || { icon: '', name: roleId, color: '#38bdf8' };
      const col = this.createElement('div');
      col.className = 'duel-role-col';
      col.style?.setProperty?.('--role-col', roleMeta.color);
      const hdr = this.createElement('div');
      hdr.className = 'duel-role-hdr';
      hdr.textContent = `${roleMeta.icon} ${roleMeta.name}`;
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
        btn.setAttribute('aria-label', `${hero.name}（${roleMeta.name} · ${sk.name || ''}）`);
        btn.innerHTML =
          `<span class="duel-hero-dot" style="background:${hero.main}"></span>` +
          `<span class="duel-hero-ico">${sk.icon || hero.roleIcon || ''}</span>` +
          `<span class="duel-hero-nm">${hero.name}</span>` +
          `<span class="duel-hero-lock" hidden>同职</span>`;
        btn.onclick = () => onPickHero(idx);
        col.appendChild(btn);
      });
      wrap.appendChild(col);
    }
  }

  refreshSwatches({ localProfile, localId, connected, isRoleTaken }) {
    const wrap = this.$('duel-colors');
    if (!wrap) return;
    const activeColor = localProfile.color ?? (localId === 0 ? DEFAULT_HERO_IDX : (localId % HERO_ROSTER.length));
    const buttons = wrap.querySelectorAll ? wrap.querySelectorAll('.duel-swatch') : (wrap.children || []);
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
    });
  }

  refreshModeButtons({ players, localId, localProfile, duelCoop }) {
    const me = (players || []).find((p) => p.id === localId);
    const activeTeam = me ? me.team : (localProfile.team === TEAM_RED ? TEAM_RED : TEAM_BLUE);
    this.$('duel-join-blue')?.classList?.toggle?.('active', activeTeam === TEAM_BLUE);
    this.$('duel-join-red')?.classList?.toggle?.('active', activeTeam === TEAM_RED);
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
        qrEl.innerHTML = renderQrSvg(shareUrl, { size: 136, margin: 2 });
      } catch {
        qrEl.innerHTML = '';
      }
    }
    if (shareEl) shareEl.hidden = !(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
    if (this.$('duel-connect')) this.$('duel-connect').hidden = true;
    if (this.$('duel-invite')) this.$('duel-invite').hidden = false;
  }

  resetLobbyUI(supportsPaste = false) {
    this.setCardView('lobby');
    if (this.$('duel-title')) this.$('duel-title').textContent = '5v5 组队开黑';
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
    this.setStatus('输入任意房间号（如 8888），好友输同号即可开黑，全员准备后 5v5 开战。');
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
    const rolesOrder = ROLE_ORDER;

    const renderSide = (teamId, countId, rolesId, listId) => {
      const humans = plist.filter((p) => (p.team === TEAM_RED ? TEAM_RED : TEAM_BLUE) === teamId);
      const aiBots = bots.filter((b) => b.team === teamId);
      const countEl = this.$(countId);
      if (countEl) countEl.textContent = `${humans.length}真+${aiBots.length}AI / 5`;

      const rolesEl = this.$(rolesId);
      if (rolesEl) {
        const humanRoles = new Set(humans.map((h) => getHeroRole(h.color)));
        rolesEl.innerHTML = rolesOrder
          .map((r) => {
            const meta = SKILL_ROLES?.[r] || { icon: '', name: r };
            const isHum = humanRoles.has(r);
            return `<span class="role-pip ${isHum ? 'human' : 'ai'}" title="${isHum ? '真人玩家' : 'AI 补位'}">${meta.icon} ${meta.name}</span>`;
          })
          .join('');
      }

      const listEl = this.$(listId);
      if (listEl) {
        const humanHtml = humans
          .map((p) => {
            const hero = HERO_ROSTER[p.color % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
            const isMe = p.id === localId;
            const tag = p.isHost ? '房主' : isMe ? '你' : '友';
            return (
              `<div class="duel-slot-row${isMe ? ' is-me' : ''}">` +
              `<span class="duel-slot-dot" style="background:${hero.main}"></span>` +
              `<span class="duel-slot-name">${hero.roleIcon}${escapeHtml(p.name)}（${hero.name}·${tag}）</span>` +
              `<span class="duel-slot-ready${p.ready ? '' : ' wait'}">${p.ready ? '✓ 已准备' : '未准备'}</span>` +
              `</div>`
            );
          })
          .join('');
        const aiHtml = aiBots
          .map((b) => {
            const hero = HERO_ROSTER[b.heroIdx % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
            return (
              `<div class="duel-slot-row is-ai">` +
              `<span class="duel-slot-dot" style="background:${hero.main}"></span>` +
              `<span class="duel-slot-name">🤖 AI · ${hero.roleIcon}${hero.name}</span>` +
              `<span class="duel-slot-ready">补位</span>` +
              `</div>`
            );
          })
          .join('');
        listEl.innerHTML = humanHtml + aiHtml;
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
    localDevice,
    remoteDevice,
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
        ? `等待好友加入 (${pCount}/${MAX_ARENA_SNAKES})…`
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
      board.innerHTML = '';
      const makeSide = (name, color, cls) => {
        const wrap = this.createElement('div');
        wrap.className = `duel-score-side ${cls}`;
        const dot = this.createElement('span');
        dot.className = 'duel-score-dot';
        dot.style.background = color;
        dot.style.color = color;
        const label = this.createElement('span');
        label.className = 'duel-score-name';
        label.style.color = color;
        label.textContent = name;
        if (cls === 'right') {
          wrap.appendChild(label);
          wrap.appendChild(dot);
        } else {
          wrap.appendChild(dot);
          wrap.appendChild(label);
        }
        return wrap;
      };
      const vs = this.createElement('div');
      vs.className = 'duel-score-vs';
      vs.textContent = `${leftWins} : ${rightWins}`;
      board.appendChild(makeSide(leftLabel, leftColor, 'left'));
      board.appendChild(vs);
      board.appendChild(makeSide(rightLabel, rightColor, 'right'));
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
      table.innerHTML = '';
      if (isTeamWin && Array.isArray(summary?.players) && summary.players.length >= 2) {
        const hdr = this.createElement('div');
        hdr.className = 'duel-stat-row duel-room-table-hdr';
        hdr.innerHTML = '<span class="duel-stat-val left">阵营 · 玩家</span><span class="duel-stat-label">K/D/A</span><span class="duel-stat-val right">伤害 · 成长</span>';
        table.appendChild(hdr);
        const sorted = [...summary.players].sort((a, b) => (b.kills - a.kills) || ((b.assists || 0) - (a.assists || 0)) || (a.deaths - b.deaths) || (b.maxLen - a.maxLen));
        for (const p of sorted) {
          const row = this.createElement('div');
          row.className = 'duel-stat-row';
          const teamOrb = p.team === TEAM_RED ? '🔴' : '🔵';
          const hero = HERO_ROSTER[(p.color ?? 0) % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
          const mvpBadge = summary.mvpId === p.id ? ' 👑MVP' : summary.svpId === p.id ? ' ⭐SVP' : '';
          const sL = this.createElement('span');
          sL.className = `duel-stat-val left${p.id === localId ? ' lead' : ''}`;
          sL.textContent = `${teamOrb} ${p.name || playerName(p.id ?? 0)} (${hero.name})${mvpBadge}`;
          const sM = this.createElement('span');
          sM.className = 'duel-stat-label';
          sM.textContent = `${p.kills}/${p.deaths}/${p.assists || 0}`;
          const sR = this.createElement('span');
          sR.className = 'duel-stat-val right';
          sR.textContent = `${Math.round(p.damageDealt || 0)}伤 · ${p.maxLen}节`;
          row.appendChild(sL);
          row.appendChild(sM);
          row.appendChild(sR);
          table.appendChild(row);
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
          ['最高成长', pMy.maxLen, pOpp.maxLen, 'high'],
          ['最高连杀', `×${pMy.maxCombo}`, `×${pOpp.maxCombo}`, 'high', pMy.maxCombo, pOpp.maxCombo],
        ];
        for (const [label, vL, vR, rule, rawL = vL, rawR = vR] of rows) {
          const row = this.createElement('div');
          row.className = 'duel-stat-row';
          const leftLead = rule === 'high' ? rawL > rawR : rawL < rawR;
          const rightLead = rule === 'high' ? rawR > rawL : rawR < rawL;
          const sL = this.createElement('span');
          sL.className = `duel-stat-val left${leftLead ? ' lead' : ''}`;
          sL.textContent = String(vL);
          const sM = this.createElement('span');
          sM.className = 'duel-stat-label';
          sM.textContent = label;
          const sR = this.createElement('span');
          sR.className = `duel-stat-val right${rightLead ? ' lead' : ''}`;
          sR.textContent = String(vR);
          row.appendChild(sL);
          row.appendChild(sM);
          row.appendChild(sR);
          table.appendChild(row);
        }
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
