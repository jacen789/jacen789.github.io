import { copyText, shareContent } from '../../../../shared/app-kit.js';
import { RoomRecovery } from './room-recovery.js';
import { APP_VERSION } from '../core/config.js';
import {
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  DUEL_EMOTES,
  DUEL_PROTOCOL,
  HERO_ROSTER,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { parseRoomCode } from '../core/math.js';
import { canReady, roomRules } from './room-rules.js';
import { assignedTeam, skinFromPalette } from '../core/roster.js';
import { rnd } from './codec.js';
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
  syncMultiplayerHUD,
  triggerControllerBasicAttack,
  triggerControllerPhase,
  triggerControllerRecover,
  triggerControllerSkill,
} from './input-queue.js';
import {
  beginMultiplayerMatch,
  createMatchMeta,
  getMultiplayerKills,
  maxFastBufferedAmount,
  renderMultiplayerScoreboard,
  renderMultiplayerSettlement,
  runMultiplayerHeartbeat,
  sendMultiplayerOver,
  setMultiplayerPaused,
  setMultiplayerViewportBlocked,
  syncMultiplayerState,
  syncMultiplayerViewportPause,
  toggleMultiplayerPause,
  updateMultiplayerFrame,
} from './multiplayer-match.js';
import {
  buildRoomInviteUrl,
  connectToRoom,
  failRoomConnection,
  handleClientDroppedSlot,
  handleIncomingClientSlot,
  hostBroadcastLobbyState,
  changeRoomRule,
  isHeroRoleTakenOnTeam,
  leaveRoomOverlay,
  switchRoomTeam,
  exchangeRoomSeats,
  removeOfflineSeat,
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
import { GuestSyncState } from './sync.js';
import { PeerTransport } from './transport.js';
import { requestSignal } from './team-signals.js';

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
    this.onSelectCoreMod = opts.onSelectCoreMod || (() => {});
    this.getCoreMod = opts.getCoreMod;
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
    this.roomRules = roomRules();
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

    this.recovery = new RoomRecovery(this);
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
      onFail: (msg) => this.recovery.lost(msg),
      onRoleSwitch: (isHost) => this._setRole(isHost),
      onHostOpen: (roomCodeStr, mode) => this._handleHostOpen(roomCodeStr, mode),
      onMessage: (m) => this.receive(m),
      canAcceptClient: (conn, hello) => this.recovery.admit(conn, hello),
      getRejoin: () => this.recovery.request(),
      onRejoined: (client, cursor) => this.recovery.restore(client, cursor),
      onIncomingClient: (id, profile) => {
        handleIncomingClientSlot(this, id, profile);
        return this.recovery.issue(id);
      },
      onClientDropped: (slotId, reasonMsg) => this._handleClientDropped(slotId, reasonMsg),
    });

    if (opts.bindDom !== false && (opts.dom || typeof document !== 'undefined')) {
      this.bindDOM();
    }
  }

  get conn() { return this.transport.conn; }
  get fastConn() { return this.transport.fastConn; }
  get clients() { return this.transport.clients; }
  get generation() { return this.transport.generation; }
  get jitterMs() { return this.sync.jitterMs; }
  get frames() { return this.sync.frames; }
  get lastHeard() { return this.transport.lastHeard; }
  set lastHeard(v) { this.transport.lastHeard = v; }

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
    on('duel-seal', 'onclick', event => {
      const button = event.target.closest('[data-seal]');
      if (!button || (this.match && this.match.phase !== 'over')) return;
      const index = Number(button.dataset.seal);
      if (!Number.isInteger(index) || !CORE_MODULES[index] || this.localProfile.coreMod === index) return;
      this.localProfile.coreMod = index;
      saveLocalProfile({ coreMod: index });
      this.onSelectCoreMod(index);
      this.syncLocalProfile();
      this.refreshSwatches();
    });
    on('btn-multiplayer', 'onclick', () => this.open());
    on('duel-back', 'onclick', () => this.leave());
    on('btn-leave-duel', 'onclick', () => this.leave());
    on('duel-create', 'onclick', () => this.connect('create'));
    on('duel-join-form', 'onsubmit', (e) => {
      e.preventDefault();
      this.connect('auto');
    });
    on('duel-switch', 'onclick', () => switchRoomTeam(this));
    on('duel-ready', 'onclick', () => this.ready());
    const selectInvite = (val) => {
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
    on('duel-rule-ai', 'onchange', e => changeRoomRule(this, 'allowAI', e.target.checked));
    on('duel-rule-teams', 'onchange', e => changeRoomRule(this, 'teamMode', e.target.value));
    on('duel-rule-level', 'onchange', e => changeRoomRule(this, 'difficulty', e.target.value));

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

  status(message, error = false) { this.lobby.setStatus(message, error); }
  playerName(i) { return this.profiles?.[i]?.name || (i === this.localId ? '你' : '好友'); }

  playerPalette(i) {
    const idx = this.profiles?.[i]?.color ?? i;
    return HERO_ROSTER[((idx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length] || DEFAULT_HERO_SKIN;
  }

  skinFor(i) { return skinFromPalette(this.playerPalette(i)); }
  _isHeroRoleTakenOnMyTeam(heroIdx) { return isHeroRoleTakenOnTeam(this, heroIdx); }
  _syncRoomProfiles() { syncRoomProfiles(this); }
  _hostBroadcastLobby() { hostBroadcastLobbyState(this); }
  _syncRoomRulesUI() { syncRoomRulesView(this); }

  signal(command) { return requestSignal(this, command); }

  sendEmote(idx) {
    if (!this.active || !this.connected) return;
    const maxIdx = Math.max(0, DUEL_EMOTES.length - 1);
    const cleanIdx = Math.max(0, Math.min(maxIdx, Math.round(Number(idx) || 0)));
    const payload = { type: 'emote', from: this.localId, idx: cleanIdx };
    if (this.host) this.transport.sendAll(payload, true);
    else this.transport.send(payload, true);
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

  syncLocalProfile() { syncControllerLocalProfile(this); }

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

  _handleHostOpen(code) {
    const inviteUrl = buildRoomInviteUrl(code, this.getAppVersion());
    this.lobby.showInvite(code, inviteUrl);
    this._syncRoomRulesUI();
    this.status('等待好友加入，请保持此页打开。');
  }

  _handleClientDropped(slotId, reasonMsg) { handleClientDroppedSlot(this, slotId, reasonMsg); }
  open() { openRoomOverlay(this); }

  resetLobby() {
    const supportsPaste = typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.readText);
    this.lobby.resetLobbyUI(supportsPaste);
  }

  cleanup(departing = false) {
    const notify = departing && this.active && this.connected &&
      (this.host || !this.match || this.match.phase === 'over');
    if (notify && this.host) this.transport.sendAll({ type: 'host_left', round: this.round }, true);
    else if (notify) this.transport.send({ type: 'guest_left', round: this.round }, true);
    this.manualTeams = false;
    this.recovery.clear();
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
    this.transport.cleanup(notify);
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

  leave() { leaveRoomOverlay(this); }
  leaveRoom() { return this.leave(); }
  fail(message) { failRoomConnection(this, message); }
  async connect(mode = 'auto', forcedCode = null) { return connectToRoom(this, mode, forcedCode); }
  receive(m) { return handleNetMessage(this, m); }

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

  heartbeat() { runMultiplayerHeartbeat(this); }

  showReady() {
    this.lobby.renderReady({
      teamMode: this.roomRules.teamMode,
      onSwap: (a, b) => exchangeRoomSeats(this, a, b),
      onRemove: id => removeOfflineSeat(this, id),
      code: this.code,
      round: this.round,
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
    const me = this.players.find((p) => p.id === this.localId);
    if (!me || !canReady(this.players, this.roomRules.teamMode)) return;
    this.onSound('unlock');
    me.ready = !me.ready;
    if (this.host) {
      this.readyChanged();
    } else {
      this.transport.send({ type: 'ready', round: this.round, ready: me.ready, revision: this.roomRules.revision }, true);
      this.showReady();
    }
  }

  readyChanged() {
    this._hostBroadcastLobby();
    this.showReady();
    if (canReady(this.players, this.roomRules.teamMode) && this.players.every((p) => p.ready)) {
      this.begin(this.newMeta(this.round + 1));
      this.broadcast(true);
    }
  }

  newMeta(round) { return createMatchMeta(round); }
  begin(meta) { return beginMultiplayerMatch(this, meta); }
  _pushEvent(ev) { return pushNetEvent(this, ev); }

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

  flushWorldNetEvents(netEvents) { return flushWorldNetEvents(this, netEvents); }
  _recordFeed(ev) { return recordKillFeedEntry(this, ev); }
  processEvents(events) { return processNetEvents(this, events); }
  setAttackHold(held, aimAngle = null) { setControllerAttackHold(this, held, aimAngle); }
  triggerBasicAttack(aimAngle = null) { triggerControllerBasicAttack(this, aimAngle); }
  triggerSkill(slot = 2, aimAngle = null, distance = null) { triggerControllerSkill(this, slot, aimAngle, distance); }
  phase(aimAngle = null) { triggerControllerPhase(this, aimAngle); }

  triggerPortal(entryId) {
    const match = this.match;
    if (!this.connected || this.host || match?.phase !== 'playing' || match.paused) return false;
    this.transport.send({
      type: 'portal', entryId, round: this.round, epoch: match.inputEpoch, at: match.simTime,
    }, true);
    return true;
  }

  triggerRecover() { triggerControllerRecover(this); }
  sendInput(urgent = false, recall) { sendControllerInput(this, urgent, recall); }
  setViewportBlocked(blocked) { setMultiplayerViewportBlocked(this, blocked); }
  syncViewportPause() { syncMultiplayerViewportPause(this); }
  togglePause() { toggleMultiplayerPause(this); }
  setPaused(paused, by) { setMultiplayerPaused(this, paused, by); }
  renderScoreboard() { renderMultiplayerScoreboard(this); }
  renderSettlement(m, skipSound = false) { renderMultiplayerSettlement(this, m, skipSound); }
  syncState() { syncMultiplayerState(this); }
  kills() { return getMultiplayerKills(this); }
  buildSummary() { return buildMatchSummary(this); }
  sendOver() { sendMultiplayerOver(this); }
  checkWin() { return evaluateMatchWin(this); }
  _maxFastBufferedAmount() { return maxFastBufferedAmount(this); }
  broadcast(urgent = false, precomputedTier = null) { broadcastControllerSnapshot(this, urgent, precomputedTier); }
  update(dt, fps = 60) { updateMultiplayerFrame(this, dt, fps); }
  _syncMultiplayerHUD(fps) { syncMultiplayerHUD(this, fps); }

  getCanvasOverlayState() {
    if (!this.match) return null;
    return {
      killFeed: this.killFeed,
      phase: this.match.phase,
      countdown: this.match.countdown,
    };
  }
}
