import {
  CONTROL_TUNING,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  DUEL_EMOTES,
  DUEL_PROTOCOL,
  HERO_ROSTER,
  MAX_ARENA_SNAKES,
  MAX_SNAKE_LENGTH,
  SKILL_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
  WIN_KILLS,
} from '../core/constants.js';
import { clamp, normalizeAngle, parseRoomCode } from '../core/math.js';
import { findFreeHeroForTeam, getHeroRole, skinFromPalette } from '../core/roster.js';
import { getSnakeLength } from '../engine/unit.js';
import { num, rnd } from './codec.js';
import {
  flushWorldNetEvents,
  processNetEvents,
  pushNetEvent,
  recordKillFeedEntry,
} from './events.js';
import { buildMatchSummary, evaluateMatchWin } from './match-summary.js';
import { handleNetMessage } from './messages.js';
import {
  RoomViewController,
  cleanName,
  loadLocalProfile,
  saveLocalProfile,
} from './room-view.js';
import {
  GuestSyncState,
  computeNetTier,
  encodeWorldSnapshot,
  prepareBroadcastContext,
} from './sync.js';
import {
  PeerTransport,
  computeHostScore,
  loadPeer,
  randomCode,
} from './transport.js';

const INPUT_INTERVAL = 1 / 30;
const PUBLIC_ARENA_URL = 'https://jacen789.github.io/games/star-core-arena/';

export function buildRoomInviteUrl(
  code,
  appVersion = '93',
  loc = typeof location !== 'undefined' ? location : null,
  win = typeof window !== 'undefined' ? window : null
) {
  const cleanCode = String(code || '').trim();
  const ver = String(appVersion || '').trim();
  const isCapacitorNative = Boolean(win?.Capacitor?.isNativePlatform?.());
  if (loc && typeof loc.href === 'string') {
    try {
      const link = new URL(loc.href);
      const isHttp = link.protocol === 'http:' || link.protocol === 'https:';
      const isNativeLocal =
        Boolean(win?.Capacitor) &&
        (link.hostname === 'localhost' || link.hostname === '127.0.0.1');
      if (isHttp && !isCapacitorNative && !isNativeLocal) {
        link.search = ver ? `?v=${ver}` : '';
        link.hash = `room=${cleanCode}`;
        return link.href;
      }
    } catch {
      // Fallback to public URL below
    }
  }
  const fallback = new URL(PUBLIC_ARENA_URL);
  if (ver) fallback.search = `?v=${ver}`;
  fallback.hash = `room=${cleanCode}`;
  return fallback.href;
}

export class MultiplayerController {
  constructor(opts = {}) {
    this.world = opts.world || null;
    this.lobby = opts.lobby || new RoomViewController(opts.dom);
    this.sync = opts.sync || new GuestSyncState();

    this.onSound = opts.onSound || (() => {});
    this.onVibrate = opts.onVibrate || (() => {});
    this.onStopBGM = opts.onStopBGM || (() => {});
    this.onStartBGM = opts.onStartBGM || (() => {});
    this.onKillFeed = opts.onKillFeed || (() => {});
    this.onResetInputs = opts.onResetInputs || (() => {});
    this.onSetAI = opts.onSetAI || (() => {});
    this.onSelectHero = opts.onSelectHero || (() => {});
    this.onSyncPauseUI = opts.onSyncPauseUI || (() => {});
    this.onSyncSkillUI = opts.onSyncSkillUI || (() => {});
    this.onSyncLeaderboardUI = opts.onSyncLeaderboardUI || (() => {});
    this.onSyncHudUI = opts.onSyncHudUI || (() => {});
    this.onTopBarClearance = opts.onTopBarClearance || (() => {});
    this.onSetSoloSkinFallback = opts.onSetSoloSkinFallback || (() => {});
    this.onReturnToMenuOverlay = opts.onReturnToMenuOverlay || (() => {});
    this.getSoloHeroIdx = opts.getSoloHeroIdx || (() => DEFAULT_HERO_IDX);
    this.getSoloTeam = opts.getSoloTeam || (() => TEAM_BLUE);
    this.isAIEnabled = opts.isAIEnabled || (() => false);
    this.getAppVersion = opts.getAppVersion || (() => '81');
    this.onMatchComplete = opts.onMatchComplete || (() => {});
    this.onExportPoster = opts.onExportPoster || (() => {});

    this.active = false;
    this.connected = false;
    this.host = false;
    this.localId = 0;
    this.code = '';
    this.wins = [0, 0]; // Team-indexed: [BlueWins, RedWins]
    this.readyFlags = [false, false];
    this.round = 0;
    this.match = null;
    this.finishedRound = 0;
    this.duelCoop = false;
    this.roomRules = { winKills: WIN_KILLS, allowAI: true };
    this._emoteTimer = null;
    this.players = [];
    this.profiles = [{ name: '玩家 1', color: DEFAULT_HERO_IDX, team: TEAM_BLUE }, { name: '好友', color: 1, team: TEAM_RED }];
    this.localProfile = loadLocalProfile();

    this.ping = null;
    this.pingToken = null;
    this.remotePhase = 0;
    this.phaseSequence = 0;
    this.s1Seq = 0;
    this.s2Seq = 0;
    this.recSeq = 0;
    this.remoteS1 = 0;
    this.remoteS2 = 0;
    this.remoteRec = 0;
    this.lastInput = 0;
    this.lastSentInput = { angle: 0, move: 0, boost: false, time: 0 };

    this.seenEventId = 0;
    this.killFeed = [];
    this.sendClock = 0;
    this._slowSeq = 1;
    this._slowCounter = 0;
    this._lastPacketBytes = 0;
    this._lastSyncedPaused = null;
    this.overSyncLeft = 0;
    this.overAcked = false;
    this.overRetries = 0;
    this.overRetryClock = 0;
    this.history = [];
    this.hostKills = 0;
    this.localDevice = computeHostScore();
    this.remoteDevice = null;
    this._autoSwapped = false;
    this.lastAction = null;
    this.watchdog = null;
    this._lbRefreshAcc = 0;
    this._hudCache = {};

    this.transport = new PeerTransport({
      protocol: opts.protocol || DUEL_PROTOCOL,
      PeerCtor: opts.PeerCtor || null,
      isActive: () => this.active,
      isHost: () => this.host,
      isConnected: () => this.connected,
      getLocalId: () => this.localId,
      getLastBinSlow: () => this.sync._lastBinSlowWorld,
      onSlowSnapshot: (w) => { this.sync._lastBinSlowWorld = w; },
      onPacketBytes: (bytes) => { this._lastPacketBytes = bytes; },
      onStatus: (msg, err) => this.status(msg, err),
      onFail: (msg) => this.fail(msg),
      onRoleSwitch: (isHost) => this._setRole(isHost),
      onHostOpen: (roomCodeStr, mode) => this._handleHostOpen(roomCodeStr, mode),
      onMessage: (m) => this.receive(m),
      canAcceptClient: () => {
        const inMatch = Boolean(this.match && this.match.phase !== 'over');
        if (inMatch) return { ok: false, msg: '该房间对局正在进行中，请等待本局结束或换房间号。' };
        if (this.players.length >= MAX_ARENA_SNAKES) {
          return { ok: false, msg: `该房间已满（${MAX_ARENA_SNAKES}/${MAX_ARENA_SNAKES}），请换一个房间号。` };
        }
        return { ok: true, msg: '' };
      },
      onIncomingClient: (slotId) => this._handleIncomingClient(slotId),
      onClientDropped: (slotId, reasonMsg) => this._handleClientDropped(slotId, reasonMsg),
    });

    if (opts.bindDom !== false && (opts.dom || typeof document !== 'undefined')) {
      this.bindDOM();
    }
  }

  get conn() {
    return this.transport.conn;
  }

  get fastConn() {
    return this.transport.fastConn;
  }

  get clients() {
    return this.transport.clients;
  }

  get generation() {
    return this.transport.generation;
  }

  get jitterMs() {
    return this.sync.jitterMs;
  }

  get frames() {
    return this.sync.frames;
  }

  get lastHeard() {
    return this.transport.lastHeard;
  }

  set lastHeard(v) {
    this.transport.lastHeard = v;
  }

  bindDOM() {
    const $ = (id) => this.lobby.$(id);
    const on = (id, ev, fn) => {
      const el = $(id);
      if (el) el[ev] = fn;
    };

    this.initProfileUI();
    on('btn-multiplayer', 'onclick', () => this.open());
    on('duel-back', 'onclick', () => this.leave());
    on('btn-leave-duel', 'onclick', () => this.leave());
    on('duel-create', 'onclick', () => this.connect('create'));
    on('duel-join-form', 'onsubmit', (e) => {
      e.preventDefault();
      this.connect('auto');
    });
    on('duel-ready', 'onclick', () => this.ready());
    on('duel-join-blue', 'onclick', () => this.selectTeam(TEAM_BLUE));
    on('duel-join-red', 'onclick', () => this.selectTeam(TEAM_RED));
    on('duel-mode-vs', 'onclick', () => {
      this.duelCoop = false;
      this.selectTeam(this.localId === 0 ? TEAM_BLUE : TEAM_RED);
    });
    on('duel-mode-coop', 'onclick', () => {
      this.duelCoop = true;
      this.selectTeam(TEAM_BLUE);
    });

    const copyVal = async (val, btn, okText) => {
      try {
        await navigator.clipboard.writeText(val);
        if (btn) btn.textContent = okText;
      } catch {
        const link = $('duel-link');
        if (link && val === link.value) {
          link.focus();
          link.select();
        }
        this.status('请长按或按 Ctrl+C 复制邀请信息。');
      }
    };
    on('duel-copy', 'onclick', () => copyVal($('duel-link')?.value || '', $('duel-copy'), '已复制'));
    on('duel-copy-code', 'onclick', () => copyVal($('duel-code')?.textContent || '', $('duel-copy-code'), '已复制'));
    on('duel-share', 'onclick', async () => {
      try {
        await navigator.share({
          title: '星核竞技场：5v5 组队邀请',
          text: `房间码 ${this.code}`,
          url: $('duel-link')?.value || '',
        });
      } catch {}
    });
    on('duel-paste', 'onclick', async () => {
      try {
        const text = await navigator.clipboard.readText();
        const parsed = parseRoomCode(text);
        if ($('duel-room')) $('duel-room').value = parsed || String(text || '').trim();
        this.status(parsed ? `已识别房间号 ${parsed}，点击“进入房间”连接。` : '已粘贴内容，请确认房间号。', !parsed);
      } catch {
        $('duel-room')?.focus?.();
        this.status('无法读取剪贴板，请长按输入框手动粘贴。', true);
      }
    });
    on('duel-room', 'oninput', () => {
      const input = $('duel-room');
      if (!input) return;
      const raw = input.value;
      if (raw.includes('://') || raw.includes('#room=') || /\s/.test(raw.trim())) {
        const parsed = parseRoomCode(raw);
        if (parsed) input.value = parsed;
      }
    });
    on('duel-retry', 'onclick', () => {
      if (this.lastAction) this.connect('auto', this.lastAction.code);
    });
    on('duel-cancel-wait', 'onclick', () => {
      this.cleanup();
      if (typeof location !== 'undefined' && location.hash?.startsWith('#room=')) {
        history.replaceState(null, '', location.pathname + location.search);
      }
      this.resetLobby();
      ($('duel-room') || $('duel-create'))?.focus?.({ preventScroll: true });
    });
    on('duel-edit-profile', 'onclick', () => {
      const card = this.lobby.qs('#overlay-duel .duel-card');
      if (card?.dataset) {
        card.dataset.editProfile = card.dataset.editProfile === 'true' ? 'false' : 'true';
      }
    });
    on('duel-poster-btn', 'onclick', () => this.onExportPoster?.(this.match));
    on('duel-rule-kills', 'onchange', (ev) => {
      const inMatch = Boolean(this.match && this.match.phase !== 'over');
      if (!this.host || inMatch) return;
      const val = Math.max(5, Math.min(50, Math.round(Number(ev.target?.value) || WIN_KILLS)));
      this.roomRules = { ...(this.roomRules || {}), winKills: val };
      this._syncRoomRulesUI();
      this._hostBroadcastLobby?.();
    });
    on('duel-rule-ai', 'onchange', (ev) => {
      const inMatch = Boolean(this.match && this.match.phase !== 'over');
      if (!this.host || inMatch) return;
      this.roomRules = { ...(this.roomRules || {}), allowAI: Boolean(ev.target?.checked) };
      this._syncRoomRulesUI();
      this._hostBroadcastLobby?.();
    });
    const emoteBar = this.lobby.$('duel-emotes');
    if (emoteBar) {
      emoteBar.innerHTML = DUEL_EMOTES.map(
        (lbl, i) => `<button type="button" class="duel-emote-btn" data-emote="${i}">${lbl}</button>`
      ).join('');
      if (typeof emoteBar.addEventListener === 'function' && !emoteBar._boundEmotes) {
        emoteBar._boundEmotes = true;
        emoteBar.addEventListener('click', (ev) => {
          const btn = ev.target?.closest?.('[data-emote]');
          if (!btn) return;
          this.sendEmote(Number(btn.dataset.emote));
        });
      }
    }

    if (typeof location !== 'undefined') {
      const invitation = parseRoomCode(location.hash);
      if (invitation) {
        this.open();
        if ($('duel-room')) $('duel-room').value = invitation;
        if ($('duel-create')) $('duel-create').hidden = true;
        if ($('duel-title')) $('duel-title').textContent = '加入好友的对战。';
        this.status(`已填入房间号 ${invitation}，点击“进入房间”即可连接。`);
        $('duel-join')?.focus?.();
      }
    }
  }

  initProfileUI() {
    const nameInput = this.lobby.$('duel-name');
    if (nameInput) {
      nameInput.value = this.localProfile.name || '';
      nameInput.oninput = () => {
        this.localProfile.name = cleanName(nameInput.value, '');
        saveLocalProfile(this.localProfile);
        this.syncLocalProfile();
      };
    }
    this.lobby.initSwatches({
      localName: this.localProfile.name,
      onPickHero: (idx) => {
        if (this.connected && this._isHeroRoleTakenOnMyTeam(idx)) {
          const me = this.players.find((p) => p.id === this.localId);
          const hero = HERO_ROSTER[idx] || DEFAULT_HERO_SKIN;
          const tName = (me?.team ?? this.localProfile.team) === TEAM_RED ? '红队' : '蓝队';
          this.status(`${tName}已有队友选择了${hero.roleLabel}（${hero.roleIcon}），请选择其他职业以保证 5 职业齐全！`, true);
          return;
        }
        this.localProfile.color = idx;
        saveLocalProfile(this.localProfile);
        this.syncLocalProfile();
        this.refreshSwatches();
      },
    });
    this.refreshSwatches();
  }

  status(message, error = false) {
    this.lobby.setStatus(message, error);
  }

  playerName(i) {
    return this.profiles?.[i]?.name || (i === this.localId ? '你' : '好友');
  }

  playerPalette(i) {
    const idx = this.profiles?.[i]?.color ?? i;
    return HERO_ROSTER[((idx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
  }

  skinFor(i) {
    return skinFromPalette(this.playerPalette(i));
  }

  _teamPlayers(team) {
    return (this.players || []).filter((p) => (p.team === TEAM_RED ? TEAM_RED : TEAM_BLUE) === team);
  }

  _isHeroRoleTakenOnMyTeam(heroIdx) {
    const me = (this.players || []).find((p) => p.id === this.localId);
    const myTeam = me ? me.team : (this.localProfile.team === TEAM_RED ? TEAM_RED : TEAM_BLUE);
    const targetRole = getHeroRole(heroIdx);
    return (this.players || []).some(
      (p) => p.id !== this.localId && p.team === myTeam && getHeroRole(p.color) === targetRole
    );
  }

  _syncLegacyArraysFromPlayers() {
    if (!Array.isArray(this.players) || this.players.length === 0) return;
    for (const p of this.players) {
      this.profiles[p.id] = { name: p.name, color: p.color, team: p.team };
    }
    this.readyFlags = [
      Boolean(this.players.find((p) => p.id === 0)?.ready),
      Boolean(this.players.find((p) => p.id !== 0)?.ready),
    ];
    if (this.players.length === 2) {
      const p0 = this.players.find((p) => p.id === 0);
      const p1 = this.players.find((p) => p.id !== 0);
      if (p0 && p1) this.duelCoop = p0.team === p1.team;
    } else {
      this.duelCoop = false;
    }
  }

  _hostBroadcastLobby() {
    if (!this.host) return;
    this._syncLegacyArraysFromPlayers();
    this.transport.sendAll(
      {
        type: 'lobby',
        round: this.round,
        ready: this.readyFlags,
        profiles: this.profiles,
        players: this.players.map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          team: p.team,
          ready: Boolean(p.ready),
          isHost: p.id === 0,
        })),
        coop: this.duelCoop,
        rules: {
          winKills: this.roomRules?.winKills || WIN_KILLS,
          allowAI: this.roomRules?.allowAI !== false,
        },
      },
      true
    );
  }

  _syncRoomRulesUI() {
    const inLobbyOrOver = Boolean(this.active && this.connected && (!this.match || this.match.phase === 'over'));
    const inMatch = Boolean(this.match && this.match.phase !== 'over');
    const bar = this.lobby.$('duel-rules-bar');
    const killsSel = this.lobby.$('duel-rule-kills');
    const aiChk = this.lobby.$('duel-rule-ai');
    const summary = this.lobby.$('duel-rules-summary');
    if (bar) {
      bar.hidden = !inLobbyOrOver;
    }
    const rules = this.roomRules || { winKills: WIN_KILLS, allowAI: true };
    if (killsSel) {
      killsSel.value = String(rules.winKills || WIN_KILLS);
      killsSel.disabled = !this.host || inMatch;
    }
    if (aiChk) {
      aiChk.checked = rules.allowAI !== false;
      aiChk.disabled = !this.host || inMatch;
    }
    if (summary) {
      summary.textContent = `攻陷敌方基地胜 · ${rules.allowAI !== false ? '允许 AI' : '禁用 AI'}`;
    }
    const emoteBar = this.lobby.$('duel-emotes');
    if (emoteBar) {
      emoteBar.hidden = !inLobbyOrOver;
    }
  }

  sendEmote(idx) {
    if (!this.active || !this.connected) return;
    const maxIdx = Math.max(0, DUEL_EMOTES.length - 1);
    const cleanIdx = Math.max(0, Math.min(maxIdx, Math.round(Number(idx) || 0)));
    const payload = { type: 'emote', from: this.localId, idx: cleanIdx };
    if (this.host) {
      this.transport.sendAll(payload, true);
    } else {
      this.transport.send(payload, true);
    }
    this._showEmote(this.localId, cleanIdx);
  }

  _showEmote(fromId, idx) {
    const toast = this.lobby.$('duel-emote-toast');
    if (!toast) return;
    const maxIdx = Math.max(0, DUEL_EMOTES.length - 1);
    const cleanIdx = Math.max(0, Math.min(maxIdx, Math.round(Number(idx) || 0)));
    const label = DUEL_EMOTES[cleanIdx] || DUEL_EMOTES[0] || '💬';
    const who = this.playerName(fromId) || `玩家 ${Number(fromId) + 1}`;
    toast.textContent = `${who}: ${label}`;
    toast.hidden = false;
    clearTimeout(this._emoteTimer);
    this._emoteTimer = setTimeout(() => {
      if (toast) toast.hidden = true;
    }, 2600);
  }

  refreshSwatches() {
    this.lobby.refreshSwatches({
      localProfile: this.localProfile,
      localId: this.localId,
      connected: this.connected,
      isRoleTaken: (idx) => this._isHeroRoleTakenOnMyTeam(idx),
    });
  }

  refreshDuelModeUI() {
    this.lobby.refreshModeButtons({
      players: this.players,
      localId: this.localId,
      localProfile: this.localProfile,
      duelCoop: this.duelCoop,
    });
  }

  syncLocalProfile() {
    const id = this.localId || 0;
    const fallback = `玩家 ${id + 1}`;
    const defaultHero = id === 0 ? DEFAULT_HERO_IDX : (id % HERO_ROSTER.length);
    const curTeam = this.players.find((p) => p.id === id)?.team ?? (this.localProfile.team === TEAM_RED ? TEAM_RED : TEAM_BLUE);
    const nextColor = this.localProfile.color ?? defaultHero;
    const nextName = cleanName(this.localProfile.name, fallback);
    this.profiles[id] = { name: nextName, color: nextColor, team: curTeam };
    if (this.connected) {
      if (this.host) {
        const me = this.players.find((p) => p.id === 0);
        if (me) {
          me.name = nextName;
          const { heroIdx } = findFreeHeroForTeam(me.team, this.players, 0, nextColor);
          me.color = heroIdx;
          this.profiles[0].color = heroIdx;
        }
        this._hostBroadcastLobby();
      } else {
        this.sendProfile();
      }
      if (this.match?.phase === 'over') this.renderScoreboard();
      this.showReady();
    }
  }

  sendProfile() {
    const p = this.profiles[this.localId];
    if (p) {
      this.transport.send(
        {
          type: 'profile',
          name: p.name,
          color: p.color,
          team: p.team ?? this.localProfile.team,
          coop: this.duelCoop,
        },
        true
      );
    }
  }

  selectTeam(team) {
    const targetTeam = team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    this.localProfile.team = targetTeam;
    saveLocalProfile(this.localProfile);
    this.refreshDuelModeUI();
    if (!this.connected) {
      this.refreshSwatches();
      return;
    }
    if (this.host) {
      const me = this.players.find((p) => p.id === 0);
      if (!me) return;
      if (me.team === targetTeam) {
        this.showReady();
        return;
      }
      if (this._teamPlayers(targetTeam).length >= 5) {
        this.status(`${targetTeam === TEAM_BLUE ? '🔵 蓝队' : '🔴 红队'}已满（5/5），请留在当前阵营或让队友换队。`, true);
        return;
      }
      const { heroIdx, switched } = findFreeHeroForTeam(targetTeam, this.players, 0, me.color);
      me.team = targetTeam;
      me.color = heroIdx;
      me.ready = false;
      this.localProfile.color = heroIdx;
      saveLocalProfile(this.localProfile);
      this.refreshSwatches();
      if (switched) {
        const hero = HERO_ROSTER[heroIdx] || DEFAULT_HERO_SKIN;
        this.status(`目标阵营已有相同职业，已自动切换为同阵营空缺职业：${hero.roleIcon}${hero.name}`);
      }
      this._hostBroadcastLobby();
      this.showReady();
    } else {
      this.transport.send({ type: 'team', team: targetTeam }, true);
    }
  }

  _setRole(isHost) {
    this.host = Boolean(isHost);
    this.localId = this.host ? 0 : 1;
    const myName = cleanName(this.localProfile.name, this.localId === 0 ? '玩家 1' : '玩家 2');
    const myColor = this.localProfile.color ?? (this.localId === 0 ? DEFAULT_HERO_IDX : 1);
    const myTeam = this.localProfile.team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    this.profiles = [
      { name: '玩家 1', color: DEFAULT_HERO_IDX, team: TEAM_BLUE },
      { name: '玩家 2', color: 1, team: TEAM_RED },
    ];
    this.profiles[this.localId] = { name: myName, color: myColor, team: myTeam };
    if (this.host) {
      this.players = [{ id: 0, name: myName, color: myColor, team: myTeam, ready: false, isHost: true }];
    }
    this.refreshSwatches();
    this.refreshDuelModeUI();
  }

  _handleHostOpen(code, mode) {
    const inviteUrl = buildRoomInviteUrl(code, this.getAppVersion());
    this.lobby.showInvite(code, inviteUrl);
    this.status(
      mode === 'auto'
        ? `已进入房间 ${code}，等待好友输入相同房间号（或扫码）加入…`
        : `房间已创建（${code}）。让好友输入同号、发链接或扫码即可加入。`
    );
  }

  _handleIncomingClient(slotId) {
    const hostTeam = this.players.find((p) => p.id === 0)?.team ?? TEAM_BLUE;
    const blueN = this._teamPlayers(TEAM_BLUE).length;
    const redN = this._teamPlayers(TEAM_RED).length;
    let defTeam = blueN <= redN ? TEAM_BLUE : TEAM_RED;
    if (this.players.length === 1 && this.duelCoop) defTeam = hostTeam;
    if (this._teamPlayers(defTeam).length >= 5) defTeam = 1 - defTeam;
    const { heroIdx } = findFreeHeroForTeam(defTeam, this.players, slotId, slotId % HERO_ROSTER.length);
    this.players.push({
      id: slotId,
      name: `玩家 ${slotId + 1}`,
      color: heroIdx,
      team: defTeam,
      ready: false,
      isHost: false,
    });
    this._syncLegacyArraysFromPlayers();
  }

  _handleClientDropped(slotId, reasonMsg) {
    const leftPlayer = this.players.find((p) => p.id === slotId);
    this.players = this.players.filter((p) => p.id !== slotId);
    this._syncLegacyArraysFromPlayers();
    if (this.transport.clients.size === 0) {
      this.fail(reasonMsg);
      return;
    }
    if (this.match && this.match.phase !== 'over') {
      this.world?.convertRemoteHumanToBot?.(slotId);
    }
    this._hostBroadcastLobby();
    this.showReady();
    this.status(`${leftPlayer?.name || `玩家 ${slotId + 1}`} 已离开房间（剩余 ${this.players.length} 人）。`);
  }

  open() {
    if (this.active) return;
    this.active = true;
    this.onSetAI(false);
    this.onResetInputs();
    this.onStopBGM();
    if (this.world) this.world.state = 'menu';
    this.onSyncPauseUI();

    const $ = (id) => this.lobby.$(id);
    this.lobby.qs('.app-shell')?.setAttribute?.('data-duel', 'true');
    const shell = this.lobby.qs('.app-shell');
    if (shell?.dataset) shell.dataset.duel = 'true';
    $('overlay-start')?.classList?.remove?.('visible');
    $('overlay-gameover')?.classList?.remove?.('visible');
    $('overlay-pause')?.classList?.remove?.('visible');
    $('side-panel')?.classList?.remove?.('open');
    $('overlay-duel')?.classList?.add?.('visible');
    if ($('btn-leave-duel')) $('btn-leave-duel').hidden = false;
    this.onTopBarClearance();

    loadPeer().catch(() => {});
    this.wins = [0, 0];
    this.round = 0;
    this.match = null;
    this.roomRules = { winKills: WIN_KILLS, allowAI: true };
    this.localId = 0;
    this.history = [];
    this.overAcked = false;
    this.overRetries = 0;
    this.lastAction = null;
    this.profiles = [
      {
        name: cleanName(this.localProfile.name, '玩家 1'),
        color: this.localProfile.color ?? DEFAULT_HERO_IDX,
        team: this.localProfile.team === TEAM_RED ? TEAM_RED : TEAM_BLUE,
      },
      { name: '玩家 2', color: 1, team: TEAM_RED },
    ];
    this.players = [{ id: 0, ...this.profiles[0], ready: false, isHost: true }];
    this.refreshSwatches();
    this.refreshDuelModeUI();
    this.resetLobby();
    this._syncRoomRulesUI();
    ($('duel-room') || $('duel-create'))?.focus?.({ preventScroll: true });
  }

  resetLobby() {
    this.readyFlags = [false, false];
    const supportsPaste = typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.readText);
    this.lobby.resetLobbyUI(supportsPaste);
  }

  cleanup() {
    clearInterval(this.watchdog);
    this.watchdog = null;
    this.transport.cleanup();
    this.players = [];
    this.connected = false;
    this.ping = null;
    this.pingToken = null;
    this.remoteDevice = null;
    this._autoSwapped = false;
    this.sync.reset();
  }

  leave() {
    this.cleanup();
    this.active = false;
    this.match = null;
    this.seenEventId = 0;
    this.killFeed = [];
    this._lastSyncedPaused = null;
    this.overSyncLeft = 0;
    this.overAcked = false;
    this.overRetries = 0;
    this.history = [];
    this._hudCache = {};
    this.roomRules = { winKills: WIN_KILLS, allowAI: true };
    clearTimeout(this._emoteTimer);
    this._emoteTimer = null;
    if (this.lobby.$('duel-emote-toast')) this.lobby.$('duel-emote-toast').hidden = true;
    this._syncRoomRulesUI();
    this.lobby.setCardView('lobby');

    const $ = (id) => this.lobby.$(id);
    $('overlay-duel')?.classList?.remove?.('visible');
    if ($('btn-leave-duel')) $('btn-leave-duel').hidden = true;
    const shell = this.lobby.qs('.app-shell');
    if (shell?.dataset) shell.dataset.duel = 'false';
    if (typeof location !== 'undefined' && location.hash?.startsWith('#room=')) {
      history.replaceState(null, '', location.pathname + location.search);
    }

    this.onTopBarClearance();
    this.onSetAI(false);
    const soloHeroIdx = this.getSoloHeroIdx();
    this.onSelectHero(soloHeroIdx, false);
    this.onSetSoloSkinFallback(soloHeroIdx);

    if (this.world) {
      this.world.duelMode = false;
      this.world.state = 'menu';
      this.world.preferredHeroIdx = soloHeroIdx;
      this.world.preferredTeam = this.getSoloTeam();
    }
    this.onReturnToMenuOverlay();
    this.onSyncPauseUI();
    this.onSyncHudUI();
    const pill = this.lobby.qs('.pause-pill-text');
    if (pill) pill.textContent = '已暂停 · 攻陷敌方基地获胜 · 阵亡泉水计时复活';
    $('btn-multiplayer')?.focus?.();
  }

  leaveRoom() {
    return this.leave();
  }

  fail(message) {
    if (!this.active) return;
    this.cleanup();
    this.match = null;
    this.seenEventId = 0;
    this.killFeed = [];
    this.overSyncLeft = 0;
    this.overAcked = false;
    this.overRetries = 0;
    if (this.world) {
      this.world.duelMode = false;
      this.world.state = 'menu';
    }
    this.onResetInputs();
    this.onSyncPauseUI();
    this.lobby.$('overlay-pause')?.classList?.remove?.('visible');
    this.onStopBGM();
    this.resetLobby();
    this.status(message, true);
    const retryBtn = this.lobby.$('duel-retry');
    if (retryBtn && this.lastAction) {
      retryBtn.hidden = false;
      retryBtn.textContent = `重连房间 ${this.lastAction.code}`;
    }
    this.lobby.$('overlay-duel')?.classList?.add?.('visible');
  }

  async connect(mode = 'auto', forcedCode = null) {
    const normMode = mode === true ? 'create' : mode === false ? 'auto' : (mode || 'auto');
    if (!this.active || this.lobby.$('duel-join')?.disabled) return;
    const roomVal = this.lobby.$('duel-room')?.value || '';
    const code = forcedCode || (normMode === 'create' ? randomCode() : parseRoomCode(roomVal));
    if (!code) {
      this.status('请输入 2–16 位字母/数字房间号（如 8888），或粘贴邀请链接。', true);
      return;
    }
    this.lastAction = { mode: normMode, code };
    if (this.lobby.$('duel-retry')) this.lobby.$('duel-retry').hidden = true;
    this.cleanup();
    this.match = null;
    this.wins = [0, 0];
    this.round = 0;
    this.history = [];
    this.code = code;
    this.readyFlags = [false, false];
    this._setRole(true);
    const generation = this.transport.generation;
    if (this.lobby.$('duel-create')) this.lobby.$('duel-create').disabled = true;
    if (this.lobby.$('duel-join')) this.lobby.$('duel-join').disabled = true;
    this.status(normMode === 'create' ? '正在随机创建房间…' : `正在进入房间 ${code}…`);
    try {
      if (!this.transport.PeerCtor) await loadPeer();
      if (!this.active || this.transport.generation !== generation) return;
      this.transport.openPeer('host', code, generation, normMode, normMode === 'auto' ? 1 : 0);
    } catch (error) {
      if (this.transport.generation === generation) {
        this.fail(error.message || '无法加载联机组件，请刷新重试。');
      }
    }
  }

  requestHostSwap() {
    if (!this.active || !this.connected || (this.match && this.match.phase !== 'over')) return;
    if (this.players && this.players.length > 2) return;
    if (this.host) this._initiateHostSwap(false);
    else this.transport.send({ type: 'swap_host_req' }, true);
  }

  _initiateHostSwap(auto = false) {
    if (!this.connected || (this.match && this.match.phase !== 'over')) return;
    if (this.players && this.players.length > 2) return;
    this.transport.send({ type: 'swap_host', auto: Boolean(auto) }, true);
    this._applyHostSwap(auto);
  }

  _applyHostSwap(auto = false) {
    const [prevK0, prevK1] = this.kills();
    this.host = !this.host;
    this.localId = this.host ? 0 : 1;
    this.profiles = [this.profiles[1], this.profiles[0]];
    if (Array.isArray(this.players) && this.players.length === 2) {
      const p0 = this.players.find((p) => p.id === 0);
      const p1 = this.players.find((p) => p.id !== 0);
      if (p0 && p1) {
        this.players = [
          { ...p1, id: 0, isHost: true, ready: false },
          { ...p0, id: 1, isHost: false, ready: false },
        ];
      }
    }
    if (this.host && this.transport.conn) {
      const prevClient = [...this.transport.clients.values()][0];
      this.transport.clients.clear();
      this.transport.clients.set(1, {
        id: 1,
        peerId: this.transport.conn.peer || prevClient?.peerId || '',
        conn: this.transport.conn,
        fastConn: this.transport.fastConn,
        connected: true,
        lastHeard: performance.now(),
        lastInput: performance.now(),
        ping: null,
        pingToken: null,
        remotePhase: 0,
        remoteS1: 0,
        remoteS2: 0,
        remoteRec: 0,
        overAcked: false,
        device: this.remoteDevice,
      });
    } else if (!this.host) {
      const first = [...this.transport.clients.values()][0];
      if (first) {
        this.transport.conn = first.conn;
        this.transport.fastConn = first.fastConn;
      }
      this.transport.clients.clear();
    }
    // wins stays team-indexed [BlueWins, RedWins]; 2P host swap only changes host slot, not team affiliation
    this.hostKills = prevK1;
    if (this.match && this.match.phase === 'over') {
      if (!this.match.isTeamWin) {
        if (this.match.winner === 0) this.match.winner = 1;
        else if (this.match.winner === 1) this.match.winner = 0;
      }
      if (Array.isArray(this.match.summary?.players) && this.match.summary.players.length === 2) {
        this.match.summary.players = [
          { ...this.match.summary.players[1], id: 0 },
          { ...this.match.summary.players[0], id: 1 },
        ];
        if (this.match.summary.mvpId === 0) this.match.summary.mvpId = 1;
        else if (this.match.summary.mvpId === 1) this.match.summary.mvpId = 0;
        if (this.match.summary.svpId === 0) this.match.summary.svpId = 1;
        else if (this.match.summary.svpId === 1) this.match.summary.svpId = 0;
      }
      this.overSyncLeft = 0;
      this.overRetries = 0;
      this.overAcked = true;
    }
    this.readyFlags = [false, false];
    this.sync.reset();
    this.refreshSwatches();
    this.showReady();
    if (this.match?.phase === 'over') {
      this.renderSettlement(this.match, true);
    } else {
      this.renderScoreboard();
    }
    const hostName = this.playerName(0);
    const roleTip = this.host ? '你已为主机（零延迟算力）' : `${hostName} 为主机`;
    this.status(auto ? `已根据设备/网络自动优选主机：${roleTip}。双方准备即可开战。` : `已切换主机：${roleTip}。`);
  }

  receive(m) {
    return handleNetMessage(this, m);
  }

  _applySnapshotToWorld(w) {
    if (!this.world) return null;
    const local = this.world.getLocalSnake();
    return this.sync.applyWorldToSimulation(this.world, w, {
      localId: this.localId,
      getPlayerProfile: (pid) => this.profiles[pid],
      playerName: (pid) => this.playerName(pid),
      localAimAngle: local?.targetAngle,
      localMoveThrottle: local?.moveThrottle,
    });
  }

  heartbeat() {
    if (!this.connected) return;
    const now = performance.now();
    if (this.host && this.transport.clients.size > 0) {
      let anySilent = false;
      for (const c of [...this.transport.clients.values()]) {
        const silence = now - (c.lastHeard || now);
        if (silence > 12000) {
          this.transport.forceDropClient(c.id, '好友超过 12 秒无响应，已自动移出并由 AI 接管。');
          continue;
        }
        if (silence > 3500) anySilent = true;
        c.pingToken = now;
        this.transport.sendOnChannel(c, { type: 'ping', time: now });
      }
      if (anySilent && this.match && this.match.phase !== 'over' && this.transport.clients.size === 1) {
        this.setPaused(true);
      }
      return;
    }
    const silence = now - this.lastHeard;
    if (silence > 12000) {
      this.fail('超过 12 秒未收到响应，连接已结束。请重新连接。');
      return;
    }
    if (silence > 3500 && this.match && this.match.phase !== 'over') {
      if (this.host) this.setPaused(true);
      else if (this.world) {
        this._stallPaused = true;
        this.world.state = 'paused';
        this.onResetInputs();
        this.onSyncPauseUI();
        this.lobby.$('overlay-pause')?.classList?.add?.('visible');
        const pill = this.lobby.qs('.pause-pill-text');
        if (pill) pill.textContent = '网络无响应 · 等待连接恢复';
      }
    }
    this.pingToken = now;
    this.transport.send({ type: 'ping', time: this.pingToken });
  }

  showReady() {
    this.lobby.renderReady({
      host: this.host,
      connected: this.connected,
      localId: this.localId,
      players: this.players,
      readyFlags: this.readyFlags,
      duelCoop: this.duelCoop,
      match: this.match,
      overAcked: this.overAcked,
      localDevice: this.localDevice,
      remoteDevice: this.remoteDevice,
      playerName: (i) => this.playerName(i),
      playerPalette: (i) => this.playerPalette(i),
    });
    this.refreshDuelModeUI();
    this.refreshSwatches();
    this._syncRoomRulesUI();
    const hint = this.lobby.$('duel-host-hint');
    if (hint) {
      const showSwapHint = Boolean(
        this.host &&
          this.localDevice &&
          this.remoteDevice &&
          this.remoteDevice.score - this.localDevice.score >= 20
      );
      hint.hidden = !showSwapHint;
      if (showSwapHint) {
        hint.textContent = '💡 检测到对方设备性能更强，建议交换房主以获得更稳定帧率。';
      }
    }
  }

  ready() {
    if (!this.active || !this.connected || (this.match && this.match.phase !== 'over')) return;
    if (Array.isArray(this.players) && this.players.length < 2) return;
    this.onSound('unlock');
    if (Array.isArray(this.players) && this.players.length > 0) {
      const me = this.players.find((p) => p.id === this.localId);
      if (me) me.ready = !me.ready;
      this._syncLegacyArraysFromPlayers();
    } else {
      this.readyFlags[this.localId] = !this.readyFlags[this.localId];
    }
    const myReady = this.players.find((p) => p.id === this.localId)?.ready ?? this.readyFlags[this.localId];
    if (this.host) {
      this.readyChanged();
    } else {
      this.transport.send({ type: 'ready', round: this.round, ready: myReady }, true);
      this.showReady();
    }
  }

  readyChanged() {
    this._hostBroadcastLobby();
    this.showReady();
    const allReady = this.players.length >= 2
      ? this.players.every((p) => p.ready)
      : this.readyFlags.every(Boolean);
    if (allReady) {
      this.begin(this.newMeta(this.round + 1));
      this.broadcast(true);
    }
  }

  newMeta(round) {
    return {
      round,
      tick: 0,
      simTime: 0,
      inputEpoch: 0,
      phase: 'countdown',
      countdown: 3,
      paused: false,
      winner: null,
      reason: '',
      events: [],
      eventSeq: 0,
      summary: null,
      coop: Boolean(this.duelCoop),
    };
  }

  begin(meta) {
    if (typeof meta.coop === 'boolean') {
      this.duelCoop = meta.coop;
      this.refreshDuelModeUI();
    }
    this.round = meta.round;
    this.match = meta;
    this.finishedRound = 0;
    this.readyFlags = [false, false];
    for (const p of this.players || []) p.ready = false;
    this.phaseSequence = 0;
    this.remotePhase = 0;
    this.s1Seq = 0;
    this.s2Seq = 0;
    this.recSeq = 0;
    this.remoteS1 = 0;
    this.remoteS2 = 0;
    this.remoteRec = 0;
    for (const c of this.transport.clients.values()) {
      c.remotePhase = 0;
      c.remoteS1 = 0;
      c.remoteS2 = 0;
      c.remoteRec = 0;
      c.overAcked = false;
    }
    this.seenEventId = 0;
    this.killFeed = [];
    this.sync.reset();
    this.sendClock = 0;
    this.overSyncLeft = 0;
    this.overAcked = false;
    this.overRetries = 0;
    this.lastInput = performance.now();
    this._hudCache = {};
    this._lastSyncedPaused = null;
    this._slowCounter = 0;
    this._slowSeq = 1;
    this.lastSentInput = { angle: 0, move: 0, boost: false, time: 0 };

    if (this.lobby.$('duel-host-bar')) this.lobby.$('duel-host-bar').hidden = true;
    if (this.lobby.$('duel-invite')) this.lobby.$('duel-invite').hidden = true;
    this.lobby.setCardView('lobby');
    if (this.lobby.$('duel-emote-toast')) this.lobby.$('duel-emote-toast').hidden = true;
    this._stallPaused = false;
    this.onResetInputs();

    if (!Array.isArray(this.players) || this.players.length < 2) {
      this.players = [
        { id: 0, name: this.playerName(0), color: this.profiles?.[0]?.color ?? DEFAULT_HERO_IDX, team: TEAM_BLUE, ready: false, isHost: true },
        { id: 1, name: this.playerName(1), color: this.profiles?.[1]?.color ?? 1, team: this.duelCoop ? TEAM_BLUE : TEAM_RED, ready: false, isHost: false },
      ];
    }

    const myPlayer = this.players.find((p) => p.id === this.localId) || this.players[0];
    const myHeroIdx = myPlayer?.color ?? DEFAULT_HERO_IDX;
    this.onSelectHero(myHeroIdx, false);

    if (this.world) {
      const winKills = Math.max(5, Math.min(50, Math.round(Number(this.roomRules?.winKills) || WIN_KILLS)));
      this.world.startMultiplayer({
        players: this.players.map((p) => ({
          id: p.id,
          name: p.name,
          heroIdx: p.color,
          team: p.team,
        })),
        localPlayerId: this.localId,
        winKills,
      });
      if (this.roomRules?.allowAI === false) {
        this.onSetAI?.(false, true);
      }
      this.world.duelMode = true;
      this.world.state = 'countdown';
    }

    const hudName = this.lobby.$('hud-snake-name');
    if (hudName) hudName.textContent = `${this.playerName(this.localId)} · ${this.playerPalette(this.localId).name}`;

    this.lobby.$('overlay-duel')?.classList?.remove?.('visible');
    if (this.lobby.$('duel-ready')) this.lobby.$('duel-ready').disabled = false;
    this.onStartBGM();
    this.syncState();
  }

  _pushEvent(ev) {
    return pushNetEvent(this, ev);
  }

  pushKill(killer, victim, x, y, combo = 1) {
    if (this.match?.phase !== 'playing') return;
    const ev = this._pushEvent({ k: 'kill', killer, victim, x: rnd(x), y: rnd(y), combo });
    if (ev) this._recordFeed(ev);
  }

  pushDeath(who, reason, x, y) {
    if (this.match?.phase !== 'playing') return;
    this._pushEvent({ k: 'die', who, reason: String(reason || '阵亡').slice(0, 40), x: rnd(x), y: rnd(y) });
  }

  pushFx(fx, who, x, y, c = 0) {
    if (this.match?.phase !== 'playing') return;
    this._pushEvent({ k: 'fx', fx, who, x: rnd(x), y: rnd(y), c });
  }

  flushWorldNetEvents(netEvents) {
    return flushWorldNetEvents(this, netEvents);
  }

  _recordFeed(ev) {
    return recordKillFeedEntry(this, ev);
  }

  processEvents(events) {
    return processNetEvents(this, events);
  }

  setAttackHold(held) {
    const on = Boolean(held);
    if (this._attackHeld === on) return;
    this._attackHeld = on;
    if (!this.host && this.match && this.match.phase === 'playing' && !this.match.paused) {
      this.sendInput(true);
    }
  }

  triggerBasicAttack() {
    if (!this.match || this.match.phase !== 'playing' || this.match.paused || this.host) return;
    this._attackPulse = true;
    this.sendInput(true);
  }

  triggerSkill(slot = 2, aimAngle = null) {
    if (!this.match || this.match.phase !== 'playing' || this.match.paused || this.host) return;
    const local = this.world?.getLocalSnake?.();
    const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
    this._pendingAim = Number.isFinite(aimAngle) ? aimAngle : null;
    if (s === 0) {
      this.s1Seq++;
      this.sendInput(true);
      if (local && (local.skillCooldowns[0] || 0) > CONTROL_TUNING.phaseBuffer) {
        local.skillDeniedTimers[0] = 0.25;
      }
    } else if (s === 1) {
      this.s2Seq++;
      this.sendInput(true);
      if (local && (local.skillCooldowns[1] || 0) > CONTROL_TUNING.phaseBuffer) {
        local.skillDeniedTimers[1] = 0.25;
      }
    } else {
      this.phase(this._pendingAim);
    }
  }

  phase(aimAngle = null) {
    if (!this.match || this.match.phase !== 'playing' || this.match.paused || this.host) return;
    if (Number.isFinite(aimAngle)) this._pendingAim = aimAngle;
    this.phaseSequence++;
    this.sendInput(true);
    const local = this.world?.getLocalSnake?.();
    if (local && (local.skillCooldowns[2] || 0) > CONTROL_TUNING.phaseBuffer) {
      local.skillDeniedTimers[2] = 0.25;
    }
  }

  triggerRecover() {
    if (!this.match || this.match.phase !== 'playing' || this.match.paused || this.host) return;
    const local = this.world?.getLocalSnake?.();
    if (local && (local.recoverCd || 0) > 0.05) {
      local.recoverDeniedTimer = 0.25;
      return;
    }
    this.recSeq = (this.recSeq % 250) + 1;
    if (local) {
      local._recPendingUntil = Date.now() + 250;
      local.recoverCd = SKILL_CONFIG.recoverCd || 18.0;
    }
    this.sendInput(true);
  }

  sendInput(urgent = false) {
    if (!this.match) return;
    const local = this.world?.getLocalSnake?.();
    const angle = local?.targetAngle ?? 0;
    const move = clamp(Number.isFinite(local?.moveThrottle) ? local.moveThrottle : 0, 0, 1);
    const now = performance.now();
    const attack = Boolean(this._attackHeld || this._attackPulse);
    this._attackPulse = false;
    this.lastSentInput = { angle, move, boost: false, attack, time: now };
    const payload = {
      type: 'input',
      round: this.round,
      epoch: this.match.inputEpoch,
      angle,
      move,
      boost: false,
      attack,
      aiAuto: Boolean(this.isAIEnabled()),
      phase: this.phaseSequence,
      s1: this.s1Seq,
      s2: this.s2Seq,
      rec: this.recSeq,
    };
    if (Number.isFinite(this._pendingAim)) {
      payload.aim = Math.round(this._pendingAim * 1000) / 1000;
      this._pendingAim = null;
    }
    this.transport.send(payload, urgent);
  }

  togglePause() {
    if (!this.match || this.match.phase === 'over') return;
    if (!this.host && this._stallPaused && !this.match.paused) {
      if (performance.now() - this.lastHeard <= 3500) {
        this._stallPaused = false;
        if (this.world) this.world.state = this.match.phase === 'countdown' ? 'countdown' : 'playing';
        this.onSyncPauseUI();
      }
      return;
    }
    const paused = (typeof document !== 'undefined' && document.hidden) || !this.match.paused;
    if (this.host) this.setPaused(paused);
    else this.transport.send({ type: 'pause', round: this.round, paused }, true);
  }

  setPaused(paused) {
    if (!this.match || this.match.phase === 'over' || (!paused && ((typeof document !== 'undefined' && document.hidden) || performance.now() - this.lastHeard > 3500))) {
      return;
    }
    if (this.match.paused === paused) return;
    this.match.paused = paused;
    this.match.inputEpoch++;
    this.phaseSequence = 0;
    this.remotePhase = 0;
    this.s1Seq = 0;
    this.s2Seq = 0;
    this.recSeq = 0;
    this.remoteS1 = 0;
    this.remoteS2 = 0;
    this.remoteRec = 0;
    for (const c of this.transport.clients.values()) {
      c.remotePhase = 0;
      c.remoteS1 = 0;
      c.remoteS2 = 0;
      c.remoteRec = 0;
    }
    for (const sn of this.world?.snakes || []) {
      if (sn.kind === 'remote' && sn.input) {
        sn.input.moveThrottle = 0;
        sn.input.attackHeld = false;
        sn.input.fQueued = false;
        sn.input.s1Queued = false;
        sn.input.s2Queued = false;
        sn.input.recQueued = false;
      }
    }
    this.onResetInputs();
    if (paused) this.onStopBGM();
    else if (this.match.phase === 'playing') this.onStartBGM();
    this.syncState();
    this.broadcast(true);
  }

  renderScoreboard() {
    const myTeam = this.players.find((p) => p.id === this.localId)?.team ?? (this.host ? TEAM_BLUE : (this.duelCoop ? TEAM_BLUE : TEAM_RED));
    this.lobby.renderScoreboard({
      match: this.match,
      wins: this.wins,
      localId: this.localId,
      localTeam: myTeam,
      players: this.players,
      playerName: (i) => this.playerName(i),
      playerPalette: (i) => this.playerPalette(i),
    });
  }

  renderSettlement(m, skipSound = false) {
    this.lobby.renderSettlement({
      match: m,
      wins: this.wins,
      localId: this.localId,
      host: this.host,
      duelCoop: this.duelCoop,
      players: this.players,
      playerName: (i) => this.playerName(i),
      playerPalette: (i) => this.playerPalette(i),
      killsTuple: this.kills(),
      skipSound,
      onSound: this.onSound,
      onVibrate: this.onVibrate,
    });
  }

  syncState() {
    const m = this.match;
    const w = this.world;
    if (!m || !w) return;
    const prevState = w.state;
    const prevPaused = this._lastSyncedPaused;
    const nextState = m.phase === 'over' ? 'gameover' : m.paused ? 'paused' : m.phase === 'countdown' ? 'countdown' : 'playing';
    w.state = nextState;
    this._lastSyncedPaused = m.paused;
    if (!m.paused || m.phase === 'over') {
      this._stallPaused = false;
    }

    if (nextState !== prevState || m.paused !== prevPaused || m.phase === 'over') {
      this.onSyncPauseUI();
      this.lobby.$('overlay-pause')?.classList?.toggle?.('visible', m.paused && m.phase !== 'over');
      if (m.paused && m.phase !== 'over') {
        const pillText = this.lobby.qs('.pause-pill-text');
        if (pillText) pillText.textContent = '对局已暂停 · 双方同步，点击继续';
      }
    }

    if (m.phase === 'over' && this.finishedRound !== m.round) {
      this.finishedRound = m.round;
      this.onResetInputs();
      this.onStopBGM();
      this.renderSettlement(m);
      this.onMatchComplete?.(m);
      this.lobby.$('overlay-duel')?.classList?.add?.('visible');
      if (this.lobby.$('duel-ready')) this.lobby.$('duel-ready').hidden = false;
      this.showReady();
    }
  }

  kills() {
    if (this.match?.phase === 'over' && Array.isArray(this.match.summary?.players) && this.match.summary.players.length >= 2) {
      return [this.match.summary.players[0].kills, this.match.summary.players[1].kills];
    }
    const w = this.world;
    if (!w) return [0, 0];
    if (this.host) {
      const h = w.getHumanSnake(0);
      const r = w.getHumanSnake(1);
      return [h?.kills || 0, r?.kills || 0];
    }
    return [this.hostKills || 0, w.getLocalSnake()?.kills || 0];
  }

  buildSummary() {
    return buildMatchSummary(this);
  }

  sendOver() {
    const m = this.match;
    if (!m || m.phase !== 'over') return;
    this.transport.sendAll(
      {
        type: 'over',
        round: m.round,
        winner: m.winner,
        winnerTeam: m.winnerTeam,
        isTeamWin: Boolean(m.isTeamWin),
        reason: m.reason,
        summary: m.summary,
        wins: this.wins,
        profiles: this.profiles,
        players: this.players,
        history: this.history,
      },
      true
    );
  }

  checkWin() {
    return evaluateMatchWin(this);
  }

  _maxFastBufferedAmount() {
    let maxBuf = this.fastConn?.dataChannel?.bufferedAmount || 0;
    for (const c of this.transport.clients.values()) {
      const b = c?.fastConn?.dataChannel?.bufferedAmount || 0;
      if (b > maxBuf) maxBuf = b;
    }
    return maxBuf;
  }

  broadcast(urgent = false, precomputedTier = null) {
    if (!this.match || !this.world) return;
    const { eventSeq: _drop, ...meta } = this.match;
    const baseTier = precomputedTier || computeNetTier(this.world, {
      ping: this.ping ?? 35,
      jitterMs: this.jitterMs,
      bufferedAmount: this._maxFastBufferedAmount(),
    });
    const includeSlow = this._slowCounter === 0 || (this.match.tick || 0) <= 5;
    const sharedCtxByStride = new Map();
    const getFastCtx = (stride) => {
      let ctx = sharedCtxByStride.get(stride);
      if (!ctx) {
        ctx = prepareBroadcastContext(this.world, {
          stride,
          allowStride: true,
          includeSlow,
        });
        sharedCtxByStride.set(stride, ctx);
      }
      return ctx;
    };
    const reliableSharedCtx = (urgent || this.match.phase !== 'playing')
      ? prepareBroadcastContext(this.world, { stride: 1, allowStride: false, includeSlow: true })
      : null;

    const sendToTarget = (client, targetId) => {
      const chFast = client ? client.fastConn : this.fastConn;
      const fastBin = !urgent && this.match.phase === 'playing' && this.transport.supportsBinaryFast(chFast);
      let encodeOpts = null;
      if (fastBin) {
        const clientTier = client
          ? computeNetTier(this.world, {
              ping: client.ping ?? this.ping ?? 35,
              jitterMs: this.jitterMs,
              bufferedAmount: client.fastConn?.dataChannel?.bufferedAmount || 0,
            })
          : baseTier;
        encodeOpts = {
          viewRadius: clientTier.viewRadius,
          stride: clientTier.stride,
          allowStride: true,
          includeSlow,
          cullHostBody: true,
          slowSeq: this._slowSeq,
          sharedCtx: getFastCtx(clientTier.stride),
        };
      }
      const events = fastBin ? [] : meta.events.map((e) => ({ ...e }));
      const msg = {
        type: 'state',
        meta: { ...meta, events },
        world: encodeWorldSnapshot(this.world, encodeOpts || { sharedCtx: reliableSharedCtx }, targetId),
        wins: this.wins,
      };
      if (this.match.phase === 'over' && this.history.length > 0) msg.history = this.history;
      if (client) this.transport.sendOnChannel(client, msg, urgent, encodeOpts);
      else this.transport.send(msg, urgent, encodeOpts);
    };

    if (!urgent && this.match.phase === 'playing') {
      this._slowCounter = (this._slowCounter + 1) % baseTier.slowEvery;
      if (this._slowCounter === 0 || (this.match.tick || 0) <= 5) {
        this._slowSeq = ((this._slowSeq + 1) & 0xffff) || 1;
      }
    }

    if (this.transport.clients.size > 0) {
      for (const c of this.transport.clients.values()) {
        sendToTarget(c, c.id);
      }
    } else {
      sendToTarget(null, 1);
    }
  }

  update(dt, fps = 60) {
    const m = this.match;
    const w = this.world;
    if (!m || !this.connected || !w) return;

    const local = w.getLocalSnake();

    if (this.host) {
      if (m.phase === 'countdown' && !m.paused) {
        m.countdown = Math.max(0, m.countdown - dt);
        if (m.countdown === 0) {
          m.phase = 'playing';
          this.syncState();
          this.broadcast(true);
          this.sendClock = 0;
        }
      }
      if (m.phase === 'playing' && !m.paused) {
        m.tick++;
        m.simTime += Math.round(dt * 1000);
        w.simulate(dt);
        this.checkWin();
      } else {
        w.stepVFX(dt);
        w.updateCamera(dt);
      }

      if (m.phase === 'over') {
        if (this.overSyncLeft > 0) {
          this.sendClock += dt;
          if (this.sendClock >= 0.1) {
            this.sendClock = 0;
            this.overSyncLeft--;
            this.broadcast(true);
          }
        }
        if (!this.overAcked && this.overRetries > 0) {
          this.overRetryClock += dt;
          if (this.overRetryClock >= 0.3) {
            this.overRetryClock = 0;
            this.overRetries--;
            this.sendOver();
          }
        }
      } else {
        const tier = computeNetTier(w, {
          ping: this.ping ?? 35,
          jitterMs: this.jitterMs,
          bufferedAmount: this._maxFastBufferedAmount(),
        });
        this.sendClock += dt;
        if (this.sendClock >= tier.interval) {
          this.sendClock = 0;
          this.broadcast(false, tier);
        }
      }
    } else {
      this.sync.ping = this.ping ?? 30;
      const snap = this.sync.interpolatedWorld(dt, m);
      if (snap) {
        this._applySnapshotToWorld(snap);
        if (m.phase === 'playing' && !m.paused && this.sync.frames.length > 0) {
          this.sync.stepGuestPrediction(w, dt, snap.r.x, snap.r.y, snap.r.a, this.ping ?? 30);
        } else {
          this.sync.pred.active = false;
        }
      }
      w.elapsed += dt;
      w.stepVFX(dt);

      const me = w.getLocalSnake();
      if (this.roomRules?.allowAI !== false && this.isAIEnabled() && m.phase === 'playing' && !m.paused && me && !me.dead) {
        const plan = w.ai.decideForSnake(w, me, { recomputeSteer: true });
        w.aiPlan = plan;
        if (num(plan.angle)) me.targetAngle = plan.angle;
        me.moveThrottle = 1;
        if (plan.skill1 && (me.skillCooldowns[0] || 0) <= 0) this.triggerSkill(0);
        if (plan.skill2 && (me.skillCooldowns[1] || 0) <= 0) this.triggerSkill(1);
        if (plan.phase && (me.skillCooldowns[2] || 0) <= 0) this.triggerSkill(2);
        if (plan.attack && (me.attackCd || 0) <= 0) this.triggerBasicAttack();
        if ((me.hp || 0) > 0 && me.hp <= (me.maxHp || 170) * 0.55 && (me.recoverCd || 0) <= 0 && (me.recoverTimer || 0) <= 0) {
          this.triggerRecover();
        }
      }

      w.updateCamera(dt);

      if (m.phase === 'playing' && !m.paused && me) {
        const angleDelta = Math.abs(normalizeAngle((me.targetAngle || 0) - this.lastSentInput.angle));
        const curMove = clamp(Number.isFinite(me.moveThrottle) ? me.moveThrottle : 0, 0, 1);
        const prevMove = this.lastSentInput.move ?? 0;
        const startOrStop = (curMove > 0) !== (prevMove > 0);
        const moveChanged = startOrStop || Math.abs(curMove - prevMove) > 0.05;
        const now = performance.now();
        const changed = angleDelta > 0.045 || moveChanged;
        this.sendClock += dt;
        if (startOrStop || (changed && now - this.lastSentInput.time >= 16) || this.sendClock >= INPUT_INTERVAL) {
          this.sendClock = 0;
          this.sendInput(startOrStop);
        }
      }
    }

    if (local) {
      for (let si = 0; si < 3; si++) {
        local.skillDeniedTimers[si] = Math.max(0, (local.skillDeniedTimers[si] || 0) - dt);
        if (!this.host) {
          local.skillReadyTimers[si] = Math.max(0, (local.skillReadyTimers[si] || 0) - dt);
        }
      }
      local.recoverDeniedTimer = Math.max(0, (local.recoverDeniedTimer || 0) - dt);
      if (!this.host) {
        if ((local.recoverCd || 0) > 0) {
          local.recoverCd = Math.max(0, local.recoverCd - dt);
          if (local.recoverCd <= 0) local.recoverReadyTimer = 1.0;
        }
        local.recoverReadyTimer = Math.max(0, (local.recoverReadyTimer || 0) - dt);
      }
    }

    this.onSyncSkillUI();
    this._lbRefreshAcc += dt;
    if (this._lbRefreshAcc >= 0.25) {
      this._lbRefreshAcc = 0;
      this.onSyncLeaderboardUI();
    }

    this._syncMultiplayerHUD(w, local, fps);
  }

  _syncMultiplayerHUD(w, local, fps) {
    const $ = (id) => this.lobby.$(id);
    const hc = this._hudCache;
    const tk = Array.isArray(w.teamKills) ? w.teamKills : [0, 0];
    const sTeam = `🔵 ${tk[0] || 0} : ${tk[1] || 0} 🔴`;
    const elTeam = $('hud-team-score');
    if (elTeam && hc.teamScore !== sTeam) {
      hc.teamScore = sTeam;
      elTeam.textContent = sTeam;
    }

    const mine = local?.kills ?? 0;
    const myDeaths = local?.deaths ?? w.duelStats?.[this.localId]?.deaths ?? 0;
    const sScore = `${mine} 杀 · ${myDeaths} 死`;
    const len = local ? getSnakeLength(local) : 5;
    const sLen = `${len} / ${MAX_SNAKE_LENGTH}`;
    const jit = Math.round(this.jitterMs || 0);
    const sPing = this.ping === null
      ? `测速中 · ${fps}fps`
      : jit > 12
        ? `${this.ping}ms(±${jit}) · ${fps}fps`
        : `${this.ping}ms · ${fps}fps`;
    const sTitle = `${this.host ? '主机' : '客机'} | 延迟 ${this.ping ?? '-'}ms | 抖动 ${jit}ms | ${fps}fps | 单包 ${this._lastPacketBytes || '-'}B`;

    const elScore = $('hud-score');
    const elLen = $('hud-length');
    const elDecay = $('hud-decay');
    if (elScore && hc.score !== sScore) {
      hc.score = sScore;
      elScore.textContent = sScore;
    }
    if (elLen && hc.len !== sLen) {
      hc.len = sLen;
      elLen.textContent = sLen;
    }
    if (elDecay && hc.ping !== sPing) {
      hc.ping = sPing;
      elDecay.textContent = sPing;
    }
    if (elDecay && hc.pingTitle !== sTitle) {
      hc.pingTitle = sTitle;
      elDecay.title = sTitle;
    }
  }

  getCanvasOverlayState() {
    if (!this.match) return null;
    return {
      killFeed: this.killFeed,
      phase: this.match.phase,
      countdown: this.match.countdown,
    };
  }
}
