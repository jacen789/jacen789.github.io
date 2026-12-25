import { copyText, shareContent } from '../../../../shared/app-kit.js';
import { APP_VERSION } from '../core/config.js';
import {
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  DUEL_EMOTES,
  DUEL_PROTOCOL,
  HERO_ROSTER,
  TEAM_BLUE,
  TEAM_RED,
  WIN_KILLS,
} from '../core/constants.js';
import { clamp, normalizeAngle, parseRoomCode } from '../core/math.js';
import { clearQueuedActions } from '../engine/unit.js';
import { assignedTeam, lineupChanged, skinFromPalette } from '../core/roster.js';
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
  broadcastControllerSnapshot,
  sendControllerInput,
  setControllerAttackHold,
  stepGuestAutoAI,
  syncMultiplayerHUD,
  triggerControllerBasicAttack,
  triggerControllerPhase,
  triggerControllerRecover,
  triggerControllerSkill,
} from './input-queue.js';
import {
  buildRoomInviteUrl,
  connectToRoom,
  failRoomConnection,
  handleClientDroppedSlot,
  handleIncomingClientSlot,
  hostBroadcastLobbyState,
  isHeroRoleTakenOnTeam,
  leaveRoomOverlay,
  openRoomOverlay,
  syncControllerLocalProfile,
  syncRoomProfiles,
  syncRoomRulesView,
} from './room-session.js';
import {
  RoomViewController,
  cleanName,
  loadLocalProfile,
  saveLocalProfile,
} from './room-view.js';
import {
  GuestSyncState,
  computeNetTier,
} from './sync.js';
import {
  PeerTransport,
} from './transport.js';

const INPUT_INTERVAL = 1 / 30;

export { buildRoomInviteUrl };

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
    this.getAppVersion = opts.getAppVersion || (() => APP_VERSION);
    this.onMatchComplete = opts.onMatchComplete || (() => {});
    this.onExportPoster = opts.onExportPoster || (() => {});

    this.active = false;
    this.connected = false;
    this.host = false;
    this.localId = 0;
    this.code = '';
    this.wins = [0, 0];
    this.round = 0;
    this.match = null;
    this.finishedRound = 0;
    this.roomRules = { winKills: WIN_KILLS, allowAI: true };
    this._emoteTimer = null;
    this._domUnbinders = [];
    this.players = [];
    this.profiles = [
      { name: '玩家 1', color: DEFAULT_HERO_IDX, coreMod: 0, team: TEAM_BLUE },
      { name: '好友', color: 1, coreMod: 0, team: TEAM_RED },
    ];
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
    this._attackHeld = false;
    this._heldAttackAim = null;
    this._attackPulse = false;
    this._pendingAim = null;
    this._pendingAttackAim = null;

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
      getJoinProfile: () => {
        const { name, color, coreMod } = this.localProfile;
        return { name, color, coreMod };
      },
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
        if (this.players.length >= 10) {
          return { ok: false, msg: '该房间已满（10/10），请换一个房间号。' };
        }
        return { ok: true, msg: '' };
      },
      onIncomingClient: (id, profile) => handleIncomingClientSlot(this, id, profile),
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

  _unbindDOM() {
    for (const unbind of this._domUnbinders) unbind();
    this._domUnbinders.length = 0;
    this.lobby.clearSwatchHandlers();
  }

  bindDOM() {
    this._unbindDOM();
    const $ = (id) => this.lobby.$(id);
    const on = (id, ev, fn) => {
      const el = $(id);
      if (!el) return;
      el[ev] = fn;
      this._domUnbinders.push(() => { el[ev] = null; });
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
    const selectInvite = val => {
      const link = $('duel-link');
      if (!link || !val) return;
      link.value = val;
      link.hidden = false;
      link.focus();
      link.select();
      this.status('已选中邀请信息，请长按或用键盘复制。');
    };
    const copyInvite = async (val, label) => {
      if (!(await copyText(val))) return selectInvite(val);
      if ($('duel-link')) $('duel-link').hidden = true;
      this.status(`已复制${label}。`);
    };
    on('duel-copy', 'onclick', () => copyInvite(this.lobby.inviteUrl, '邀请链接'));
    on('duel-invite-toggle', 'onclick', () => {
      this.lobby.setInviteExpanded(Boolean($('duel-invite')?.hidden));
    });
    on('duel-copy-code', 'onclick', () => copyInvite(this.code, '房间号'));
    on('duel-share', 'onclick', async () => {
      const status = await shareContent({
        title: '昆仑对战 · 5v5 组队邀请',
        text: `房间号 ${this.code}`,
        url: this.lobby.inviteUrl,
      });
      if (status === 'copied') this.status('已复制邀请链接，发给好友即可入房。');
      if (status === 'unsupported') selectInvite(this.lobby.inviteUrl);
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
      if (card?.dataset.view === 'result') {
        this.lobby.setCardView('result', card.dataset.editProfile !== 'true');
      }
    });
    on('duel-poster-btn', 'onclick', () => this.onExportPoster?.(this.match));
    on('duel-rule-ai', 'onchange', (ev) => {
      const inMatch = Boolean(this.match && this.match.phase !== 'over');
      if (!this.host || inMatch) return;
      this.roomRules = { ...(this.roomRules || {}), allowAI: Boolean(ev.target?.checked) };
      this._syncRoomRulesUI();
      this._hostBroadcastLobby?.();
    });

    const emoteBar = this.lobby.$('duel-emotes');
    if (emoteBar && typeof this.lobby.createElement('button') === 'object') {
      const btns = DUEL_EMOTES.map((lbl, i) => {
        const btn = this.lobby.createElement('button');
        btn.type = 'button';
        btn.className = 'duel-emote-btn';
        btn.dataset.emote = String(i);
        btn.title = lbl;
        btn.setAttribute?.('aria-label', lbl);
        const [symbol, label] = lbl.split(' ');
        const caption = this.lobby.createElement('span');
        caption.textContent = ' ' + label;
        btn.textContent = symbol;
        btn.appendChild?.(caption);
        return btn;
      });
      if (typeof emoteBar.replaceChildren === 'function') emoteBar.replaceChildren(...btns);
      else {
        emoteBar.textContent = '';
        for (const btn of btns) emoteBar.appendChild?.(btn);
      }
      if (typeof emoteBar.addEventListener === 'function') {
        const handler = (ev) => {
          const btn = ev.target?.closest?.('[data-emote]');
          if (!btn) return;
          this.sendEmote(Number(btn.dataset.emote));
        };
        emoteBar.addEventListener('click', handler);
        this._domUnbinders.push(() => {
          emoteBar.removeEventListener('click', handler);
        });
      }
    }

    if (typeof location !== 'undefined' && /^#room=/i.test(location.hash)) {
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
      this._domUnbinders.push(() => { nameInput.oninput = null; });
    }
    this.lobby.initSwatches({
      localName: this.localProfile.name,
      onPickHero: (idx) => {
        if (this.connected && this._isHeroRoleTakenOnMyTeam(idx)) {
          const hero = HERO_ROSTER[idx] || DEFAULT_HERO_SKIN;
          this.status(`队友已选${hero.roleLabel}，请换一个职业。`, true);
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

  _isHeroRoleTakenOnMyTeam(heroIdx) {
    return isHeroRoleTakenOnTeam(this, heroIdx);
  }

  _syncRoomProfiles() {
    syncRoomProfiles(this);
  }

  _hostBroadcastLobby() {
    hostBroadcastLobbyState(this);
  }

  _syncRoomRulesUI() {
    syncRoomRulesView(this);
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

  syncLocalProfile() {
    syncControllerLocalProfile(this);
  }

  sendProfile() {
    const p = this.profiles[this.localId];
    if (p) {
      this.transport.send(
        {
          type: 'profile',
          name: p.name,
          color: p.color,
          coreMod: p.coreMod ?? this.localProfile.coreMod ?? 0,
        },
        true
      );
    }
  }

  _setRole(isHost) {
    this.host = Boolean(isHost);
    this.localId = this.host ? 0 : 1;
    const myName = cleanName(this.localProfile.name, this.localId === 0 ? '玩家 1' : '玩家 2');
    const myColor = this.localProfile.color ?? (this.localId === 0 ? DEFAULT_HERO_IDX : 1);
    const myMod = this.localProfile.coreMod ?? 0;
    const myTeam = this.host ? assignedTeam() : TEAM_RED;
    this.profiles = [
      { name: '玩家 1', color: DEFAULT_HERO_IDX, coreMod: 0, team: TEAM_BLUE },
      { name: '玩家 2', color: 1, coreMod: 0, team: TEAM_RED },
    ];
    this.profiles[this.localId] = { name: myName, color: myColor, coreMod: myMod, team: myTeam };
    if (this.host) {
      this.players = [{ id: 0, name: myName, color: myColor, coreMod: myMod, team: myTeam, ready: false, isHost: true }];
    } else {
      this.players = [];
    }
    this.refreshSwatches();
  }

  _handleHostOpen(code, mode) {
    const inviteUrl = buildRoomInviteUrl(code, this.getAppVersion());
    this.lobby.showInvite(code, inviteUrl);
    this.status('等待好友加入，请保持此页打开。');
  }

  _handleClientDropped(slotId, reasonMsg) {
    handleClientDroppedSlot(this, slotId, reasonMsg);
  }

  open() {
    openRoomOverlay(this);
  }

  resetLobby() {
    const supportsPaste = typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.readText);
    this.lobby.resetLobbyUI(supportsPaste);
  }

  cleanup() {
    clearInterval(this.watchdog);
    this.watchdog = null;
    clearTimeout(this._emoteTimer);
    this._emoteTimer = null;
    const toast = this.lobby.$('duel-emote-toast');
    if (toast) toast.hidden = true;
    this._attackHeld = false;
    this._heldAttackAim = null;
    this._attackPulse = false;
    this._pendingAim = null;
    this._pendingAttackAim = null;
    this.transport.cleanup();
    this.players = [];
    this.connected = false;
    this.ping = null;
    this.pingToken = null;
    this.sync.reset();
  }

  destroy() {
    this.cleanup();
    this._unbindDOM();
  }

  leave() {
    leaveRoomOverlay(this);
  }

  leaveRoom() {
    return this.leave();
  }

  fail(message) {
    failRoomConnection(this, message);
  }

  async connect(mode = 'auto', forcedCode = null) {
    return connectToRoom(this, mode, forcedCode);
  }

  receive(m) {
    return handleNetMessage(this, m);
  }

  _applySnapshotToWorld(w, dt = 0.04) {
    if (!this.world) return null;
    const local = this.world.getLocalMech();
    return this.sync.applyWorldToSimulation(this.world, w, {
      localId: this.localId,
      getPlayerProfile: (pid) => this.profiles[pid],
      playerName: (pid) => this.playerName(pid),
      localAimAngle: local?.targetAngle,
      localMoveThrottle: local?.moveThrottle,
      dt,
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
      code: this.code, round: this.round,
      host: this.host,
      connected: this.connected,
      localId: this.localId,
      players: this.players,
      match: this.match,
      overAcked: this.overAcked,
    });
    this.refreshSwatches();
    this._syncRoomRulesUI();
  }

  ready() {
    if (!this.active || !this.connected || (this.match && this.match.phase !== 'over')) return;
    const me = this.players.find(p => p.id === this.localId);
    if (!me || this.players.length < 2) return;
    this.onSound('unlock');
    me.ready = !me.ready;
    if (this.host) {
      this.readyChanged();
    } else {
      this.transport.send({ type: 'ready', round: this.round, ready: me.ready }, true);
      this.showReady();
    }
  }

  readyChanged() {
    this._hostBroadcastLobby();
    this.showReady();
    if (this.players.length >= 2 && this.players.every(p => p.ready)) {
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
    };
  }

  begin(meta) {
    // A fast state packet can arrive before the reliable room roster.
    // Never infer an opponent or a team from a connection ID.
    const myPlayer = this.players.find(p => p.id === this.localId);
    if (!myPlayer || this.players.length < 2) return false;
    // Commit a new series only after everyone readies. Until then an
    // over packet (including a retry) describes the completed series.
    if (this.host && lineupChanged(this.match?.summary?.players, this.players)) {
      this.wins = [0, 0];
    }
    this.round = meta.round;
    this.inputSeq = 0;
    this.match = meta;
    this.finishedRound = 0;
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
      c.lastMoveSeq = c.lastActionSeq = 0;
      c.holdingAttack = false;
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

    this.lobby.setInviteExpanded?.(false);
    this.lobby.setCardView('lobby');
    if (this.lobby.$('duel-emote-toast')) this.lobby.$('duel-emote-toast').hidden = true;
    this._stallPaused = false;
    this.viewportBlocked = false;
    this.blockedRound = null;
    for (const c of this.transport.clients.values()) c.viewportBlocked = false;
    this.onResetInputs();

    const myHeroIdx = myPlayer.color ?? DEFAULT_HERO_IDX;
    this.onSelectHero(myHeroIdx, false);

    if (this.world) {
      const winKills = Math.max(5, Math.min(50, Math.round(Number(this.roomRules?.winKills) || WIN_KILLS)));
      this.world.startMultiplayer({
        rosterSeed: this.code + '/' + meta.round,
        players: this.players.map((p) => ({
          id: p.id,
          name: p.name,
          heroIdx: p.color,
          coreMod: p.coreMod ?? 0,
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

    const hudName = this.lobby.$('hud-mech-name');
    if (hudName) hudName.textContent = `${this.playerName(this.localId)} · ${this.playerPalette(this.localId).name}`;

    this.lobby.$('overlay-duel')?.classList?.remove?.('visible');
    if (this.lobby.$('duel-ready')) this.lobby.$('duel-ready').disabled = false;
    this.onStartBGM();
    this.syncState();
    return true;
  }

  _pushEvent(ev) {
    return pushNetEvent(this, ev);
  }

  pushKill({ killer, killerTeam, victim, victimId, victimHeroIdx, x, y, combo, firstBlood, shutdown }) {
    if (this.match?.phase !== 'playing') return;
    const ev = this._pushEvent({
      k: 'kill', killer, killerTeam, victim, victimId, victimHeroIdx,
      x: rnd(x), y: rnd(y), combo, firstBlood, shutdown,
    });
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

  setAttackHold(held, aimAngle = null) {
    setControllerAttackHold(this, held, aimAngle);
  }

  triggerBasicAttack(aimAngle = null) {
    triggerControllerBasicAttack(this, aimAngle);
  }

  triggerSkill(slot = 2, aimAngle = null) {
    triggerControllerSkill(this, slot, aimAngle);
  }

  phase(aimAngle = null) {
    triggerControllerPhase(this, aimAngle);
  }

  triggerPortal(entryId) {
    const match = this.match;
    if (!this.connected || this.host || match?.phase !== 'playing' || match.paused) return false;
    // A one-shot, reliable action. Never replay a held bit at a later gate.
    this.transport.send({
      type: 'portal', entryId, round: this.round, epoch: match.inputEpoch, at: match.simTime,
    }, true);
    return true;
  }

  triggerRecover() {
    triggerControllerRecover(this);
  }

  sendInput(urgent = false) {
    sendControllerInput(this, urgent);
  }

  // This is distinct from a user pause. Restoring the viewport never
  // resumes play by itself, and leaving the room removes the client's hold.
  setViewportBlocked(blocked) {
    if (!this.connected || !this.match || this.match.phase === 'over') return;
    if (this.blockedRound === this.round && this.viewportBlocked === blocked) return;
    this.blockedRound = this.round;
    this.viewportBlocked = blocked;
    if (this.host) {
      this.syncViewportPause();
    } else {
      this.transport.send({ type: 'viewport', round: this.round, blocked }, true);
    }
  }

  syncViewportPause() {
    const m = this.match;
    if (!this.host || !m || m.phase === 'over') return;
    let wait = this.viewportBlocked === true;
    for (const client of this.transport.clients.values()) wait ||= client.viewportBlocked === true;
    if (wait === Boolean(m.waitingForScreen)) return;
    m.waitingForScreen = wait;
    if (wait && !m.paused) return this.setPaused(true);
    this.syncState();
    this.broadcast(true);
  }

  togglePause() {
    if (this.match?.waitingForScreen) return;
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
    if (!paused && this.match.waitingForScreen) return;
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
      c.lastMoveSeq = c.lastActionSeq = 0;
      c.holdingAttack = false;
      c.remotePhase = 0;
      c.remoteS1 = 0;
      c.remoteS2 = 0;
      c.remoteRec = 0;
    }
    for (const sn of this.world?.mechs || []) {
      if (sn.kind !== 'bot') clearQueuedActions(sn);
    }
    this.onResetInputs();
    if (paused) this.onStopBGM();
    else if (this.match.phase === 'playing') this.onStartBGM();
    this.syncState();
    this.broadcast(true);
  }

  renderScoreboard() {
    const myTeam = this.match?.summary?.players?.find(p => p.id === this.localId)?.team ??
      this.players.find(p => p.id === this.localId)?.team ?? (this.host ? TEAM_BLUE : TEAM_RED);
    this.lobby.renderScoreboard({
      match: this.match,
      wins: this.wins,
      localId: this.localId,
      localTeam: myTeam,
      players: this.players,
      playerName: (i) => this.playerName(i),
    });
  }

  renderSettlement(m, skipSound = false) {
    this.lobby.renderSettlement({
      match: m,
      wins: this.wins,
      localId: this.localId,
      host: this.host,
      players: this.players,
      playerName: (i) => this.playerName(i),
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

    const waiting = Boolean(m.paused && m.waitingForScreen);
    if (nextState !== prevState || m.paused !== prevPaused || m.phase === 'over' || this._waitingForScreen !== waiting) {
      this._waitingForScreen = waiting;
      this.onSyncPauseUI();
      const overlay = this.lobby.$('overlay-pause');
      const visible = m.paused && m.phase !== 'over';
      overlay?.classList?.toggle?.('visible', visible);
      overlay?.setAttribute?.('aria-hidden', String(!visible));
      const resume = this.lobby.$('btn-resume');
      if (resume) resume.disabled = waiting;
      if (m.paused && m.phase !== 'over') {
        const pillText = this.lobby.qs('.pause-pill-text');
        if (pillText) pillText.textContent = waiting ? '已暂停 · 等待所有人回到横屏' : '双方已暂停，可以继续';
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
      const h = w.getHumanMech(0);
      const r = w.getHumanMech(1);
      return [h?.kills || 0, r?.kills || 0];
    }
    return [this.hostKills || 0, w.getLocalMech()?.kills || 0];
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
    broadcastControllerSnapshot(this, urgent, precomputedTier);
  }

  update(dt, fps = 60) {
    const m = this.match;
    const w = this.world;
    if (!m || !this.connected || !w) return;

    const local = w.getLocalMech();

    if (this.host) {
      if (m.waitingForScreen) this.syncViewportPause(); // A held peer may have left.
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
        w.advanceFrame(dt);
        // Rounding each 60 Hz frame adds 1.2 seconds to every minute.
        m.simTime = Math.round(w.simTime * 1000);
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
        this._applySnapshotToWorld(snap, dt);
        if (m.phase === 'playing' && !m.paused && this.sync.frames.length > 0) {
          this.sync.stepGuestPrediction(w, dt, snap.r.x, snap.r.y, snap.r.a, this.ping ?? 30);
        } else {
          this.sync.pred.active = false;
        }
      }
      w.elapsed += dt;
      w.stepVFX(dt);

      const me = stepGuestAutoAI(this, w, m);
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
    syncMultiplayerHUD(this, w, local, fps);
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
