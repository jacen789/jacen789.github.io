import { lessonSubject } from './engine/combo-routes.js';
import { LANDMARKS, observationKind } from './core/landmarks.js';
import {
  AI_STANCE_LABELS,
  APP_VERSION,
  CAMERA_VIEW_MODES,
  CORE_MODULES,
  DEFAULT_CAMERA_MODE,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  SPEED_LEVELS,
  TEAM_BLUE,
} from './core/constants.js';
import { assignedTeam } from './core/roster.js';
import { openAudioContext } from '../../../shared/synth.js';
import { loadActivities, loadBattle } from './platform/load-activities.js';
import { syncLobbyAudio, syncSoloOptions } from './ui/preparation.js';
import { CareerStore } from './platform/career.js';
import { savePlayerProfile } from './platform/profile-store.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { LobbyView } from './ui/lobby.js';
import {
  armAppConfirm,
  bindToolbarAndOverlayButtons,
  bindViewportObservers,
  clearAppConfirm,
  closeAppCareerModal,
  closeAppPopovers,
  drainAppWorldAudioAndHaptics,
  exportAppMultiplayerPoster,
  exportAppSoloPoster,
  handleAppAutoPause,
  handleSoloGameOverSession,
  loadAppPreferencesAndProfile,
  loadBestKills,
  measureTopBarClearance,
  needsAppLeaveConfirm,
  openAppCareerModal,
  openAppPractice,
  recordMultiplayerCareerSession,
  requestAppRestartFromHotkey,
  saveAppPreferences,
  syncAppLayoutMode,
} from './game-session.js';

export class BattleOfKunlunApp {
  constructor(canvas, opts = {}) {
    if (!canvas) throw new Error('Canvas element #game-canvas is required');
    this.canvas = canvas;
    this.version = APP_VERSION;

    this.world = null;
    this.preferences = {
      soundEnabled: true, bgmEnabled: true, sfxVolume: 1, musicVolume: 1,
      leftHand: false, highContrast: false,
    };
    this.runLoop = opts.startLoop !== false;
    this.career = new CareerStore();

    this.bestKills = this._loadBestKills();
    this.soloHeroIdx = DEFAULT_HERO_IDX;
    this.soloTeam = TEAM_BLUE;
    this.soloCoreMod = 0;
    this.soloAssist = true;
    this.soloBlessing = false;
    this.clickMove = window.matchMedia?.('(pointer: fine)')?.matches ?? false;
    this.difficulty = 'standard';
    this._loadPreferencesAndProfile();

    this.fps = 60;
    this._rafId = 0;
    this._lbAcc = 0;
    this._blurAutoAi = false;
    this._resizeObserver = null;
    this._cleanups = [];
    this._topBarClearance = 124;
    this._hudLayout = {};
    this._lastDuelModeForClearance = false;
    this._isTouchDevice = false;

    this.screenAwake = new ScreenAwake(
      typeof navigator !== 'undefined' ? navigator : undefined,
      typeof document !== 'undefined' ? document : undefined,
      (status) => this._handleWakeStatus(status)
    );

    this.lobby = new LobbyView(document, {
      career: this.career,
      onSelectHero: (idx, persist = true) => this.selectHero(idx, persist),
      onSelectCoreMod: (idx, persist = true) => this.selectCoreMod(idx, persist),
    });

    this.multiplayer = null;

    this.lobby.init({ heroIdx: this.soloHeroIdx, coreMod: this.soloCoreMod });
    this._bindToolbarAndOverlayButtons();
    this._bindViewportObservers();

    this.syncLayoutMode();
    this._listen(window, 'keydown', event => {
      if (this.input || this._screenBlocked || event.defaultPrevented || event.repeat ||
          event.altKey || event.ctrlKey || event.metaKey ||
          event.target.closest?.('input, textarea, select, [contenteditable], dialog')) return;
      if (event.key === 'Escape') return this._closeOpenPopovers();
      if (!['Enter', ' '].includes(event.key) || event.target.closest?.('button, summary, a') ||
          document.querySelector('dialog[open], #overlay-career.visible')) return;
      event.preventDefault();
      this.startGame(false);
    });
    const room = document.getElementById('btn-multiplayer');
    // Hover, keyboard and touch share a single warm-up. Leave terrain,
    // character atlases and audio to the actual start, even on a fast link.
    const intent = new AbortController();
    const warmBattle = () => {
      if (navigator.connection?.saveData) return;
      intent.abort();
      if (!this.world) loadBattle({ silent: true });
    };
    for (const button of [room, document.getElementById('btn-start'), document.getElementById('try-skill')]) {
      for (const type of ['pointerenter', 'touchstart', 'focus']) {
        this._listen(button, type, warmBattle, { once: true, passive: true, signal: intent.signal });
      }
    }
    const open = async () => {
      if (this.multiplayer) return; // On subsequent visits the room owns this button.
      const [features, ready] = await Promise.all([loadActivities(), this.ensureBattle()]);
      if (!features || !ready || this._destroyed || this._screenBlocked || this.world.state !== 'menu' ||
          this.practice || this.multiplayer || document.querySelector('dialog[open]')) return;
      this.multiplayer = features.createRoom(this, APP_VERSION);
      this.multiplayer.bindDOM();
      if (!this.multiplayer?.active) this.multiplayer.open();
    };
    this._listen(room, 'click', open);
    if (/^#room=/i.test(window.location.hash)) open();

    if (opts.autoDemo !== false && !/^#room=/i.test(window.location.hash)) {
      this._checkLaunchParam();
    }
  }

  get state() { return this.world?.state ?? 'menu'; }

  unlockAudio() {
    if (this.sound) return this.sound.unlock();
    if (!this.preferences.soundEnabled && !this.preferences.bgmEnabled) return;
    if (!this.audioContext) this.audioContext = openAudioContext();
    if (this.audioContext?.state === 'suspended') this.audioContext.resume().catch(() => {});
  }

  async ensureBattle() {
    if (this.world) return true;
    const runtime = await loadBattle();
    if (!runtime || this._destroyed || this._screenBlocked) return false;
    if (this.world) return true; // Multiple clicks can share one import.
    this.runtime = runtime;
    const { preferences } = this;
    this.world = new runtime.SimulationWorld();
    this.world.preferredHeroIdx = this.soloHeroIdx;
    this.world.preferredTeam = this.soloTeam;
    this.world.preferredCoreMod = this.soloCoreMod;
    if (preferences.cameraMode) this.world.setCameraMode(preferences.cameraMode);
    if (preferences.speedIdx != null) this.world.speedIdx = preferences.speedIdx;
    if (preferences.aiStance) this.world.aiStance = preferences.aiStance;
    this.renderer = new runtime.GameRenderer(this.canvas);
    this.renderer.highContrast = preferences.highContrast;
    this.sound = new runtime.SoundEngine(this.audioContext);
    this.sound.setVolumes(preferences.sfxVolume, preferences.musicVolume);
    this.sound.setEnabled(preferences.soundEnabled);
    this.sound.setBGMEnabled(preferences.bgmEnabled);
    if (this.audioContext) this.sound.unlock();
    this.audioContext = null;
    this.hud = new runtime.HudView(document);
    this.theater = new runtime.Theater(this);
    this.hud.onFollowAlly = heroIdx => {
      if (!this.theater.followSeat(heroIdx)) return;
      this.toggleLeaderboard(false);
      this.canvas.focus?.({ preventScroll: true });
    };
    this.input = new runtime.InputController({
      canvas: this.canvas,
      joyPad: document.getElementById('joy-pad'),
      joyBase: document.getElementById('joy-base'),
      joyBeam: document.getElementById('joy-beam'),
      joyKnob: document.getElementById('joy-knob'),
      joyGuideCenter: document.getElementById('joy-guide-center'),
      cancelZone: document.getElementById('skill-cancel-zone'),
      skillButtons: [
        document.getElementById('btn-skill-1'),
        document.getElementById('btn-skill-2'),
        document.getElementById('btn-phase'),
      ],
      recoverButton: document.getElementById('btn-recover'),
      attackButton: document.getElementById('btn-attack'),
      isRotated: () => this.isCssLandscapeRotated(),
      isDuelActive: () => this.multiplayer?.active,
      isPractice: () => Boolean(this.practice),
      ignoresCooldown: () => Boolean(this.practice && !this.world.practice?.liveCooldowns),
      getState: () => this._screenBlocked ? 'blocked' : this.practice?.lesson?.watching ? 'watching' : this.world.state,
      getLocalMech: () => this.world.getLocalMech(),
      pickTarget: (x, y) => this.renderer.pickTarget(x, y),
      walkMap: () => this.clickMove && !this.practice?.lesson && !this.practice?.drag ? this.world : null,
      getCamera: () => this.renderer.camera || ({
        camX: this.world.camX,
        camY: this.world.camY,
        camZoom: this.world.camZoom,
        team: this.world.getLocalMech()?.team,
      }),
      getMinimapRect: () => this.world.practice?.exchange || this.world.cinema?.automatic && this.world.cinema.pure ? null : this.renderer.minimapRect,
      getLogicalSize: () => ({
        w: this.renderer.logicalW || 1600,
        h: this.renderer.logicalH || 900,
      }),
      getSkillAimSpec: (slot) => runtime.getSkillAimSpec(this.world.getLocalMech(), slot, this.world),
      onManualTakeover: () => this._handleManualTakeover(),
      onSteerAngle: (angle, manual, throttle) => this._handleSteerAngle(angle, manual, throttle),
      onMoveStop: () => this._handleMoveStop(),
      onAimAngle: (angle, manual) => this._handleAimAngle(angle, manual),
      onSkill: (slot, aimAngle, distance) => this.requestSkill(slot, aimAngle, distance),
      onSkillAim: (aim) => this._handleSkillAim(aim),
      onCancelSkill: () => this.sound.playCancel?.(),
      onRecall: () => this.requestRecall(),
      onPortal: () => this.requestPortal(),
      onRecover: () => this.requestRecover(),
      onAttackHold: (held, aimAngle) => this.setAttackHold(held, aimAngle),
      onAttackTap: (aimAngle) => this.requestBasicAttack(aimAngle),
      onFollowAlly: choice => !this.hud.leaderboardExpanded && this.theater.followSeat(choice),
      onCameraPeek: (peek) => this.world.setCameraPeek?.(peek),
      onTouchActivity: (act) => this._handleTouchActivity(act),
      onCycleCameraMode: () => this.cycleCameraMode(),
      onPause: () => this.togglePause(),
      onRestart: () => (this.practice ? this.practice.reset() : this._requestRestartFromHotkey()),
      onToggleSound: () => this.toggleSound(),
      onToggleBGM: () => this.toggleBGM(),
      onToggleAI: () => this.toggleAI(),
      onCycleAiStance: () => this.cycleAiStance(),
      onCycleSpeed: () => this.cycleSpeed(),
      onToggleLeaderboard: () => this.toggleLeaderboard(),
      onSignal: (kind, point) => this.hud.signals?.send(kind, this.hud.leaderboardExpanded ? null : point),
      onClosePopovers: () => this._closeOpenPopovers(),
      onConfirmOverlay: () => {
        if (this.multiplayer?.active) return;
        if (typeof document !== 'undefined' && document.getElementById('overlay-career')?.classList?.contains('visible')) return;
        if (this.world.state === 'menu') this.startGame(false);
        else if (this.world.state === 'gameover') this.startGame(this.theater.replay);
      },
      onAutoPause: () => this._handleAutoPause(),
      onUnlockAudio: () => this.sound.unlock(),
    });

    this.hud.signals = runtime.bindSignals(this);
    this.hud.battleLog = runtime.bindBattleLog(this, ({ scene, campKind, lessonMode, heroIdx, subject }) => {
      this.sound.unlock();
      return openAppPractice(this, scene, campKind, lessonMode, heroIdx, subject);
    });
    this.syncLayoutMode();
    this.syncPauseUI();
    this.hud.syncSkillPads(this.world);
    this.hud.syncLeaderboard(this.world, true);
    if (this.runLoop) this._startLoop();
    return true;
  }

  _listen(target, type, fn, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, fn, options);
    this._cleanups.push(() => target.removeEventListener(type, fn, options));
  }

  _loadBestKills() { return loadBestKills(); }
  _loadPreferencesAndProfile() { loadAppPreferencesAndProfile(this); }
  _savePreferences() { saveAppPreferences(this); }
  _bindToolbarAndOverlayButtons() { bindToolbarAndOverlayButtons(this); }
  _bindViewportObservers() { bindViewportObservers(this); }
  isCssLandscapeRotated() { return false; }
  syncLayoutMode() { syncAppLayoutMode(this); }

  fitCanvasFrame() {
    if (!this.renderer) return;
    this.renderer.syncDpr();
    this.updateTopBarClearance();
    this.practice?.fitOpening();
  }

  updateTopBarClearance() { return measureTopBarClearance(this); }
  getTopBarClearance() { return this._topBarClearance; }
  _closeOpenPopovers() { return closeAppPopovers(this); }
  _needsLeaveConfirm() { return needsAppLeaveConfirm(this); }
  _clearConfirm(key = null) { clearAppConfirm(this, key); }
  _armConfirm(key, el, confirmLabel, onConfirm) { armAppConfirm(this, key, el, confirmLabel, onConfirm); }
  _requestRestartFromHotkey() { requestAppRestartFromHotkey(this); }
  _handleAutoPause() { handleAppAutoPause(this); }

  _handleWakeStatus(status) {
    this.hud?.setWakeStatus(status, Boolean(this.world.aiEnabled && this.world.state === 'playing'));
  }

  _syncScreenAwake() {
    const activePlay = this.world.state === 'playing' || this.world.state === 'countdown';
    this.screenAwake.setWanted(!this._screenBlocked && (!!this.theater?.projection ||
      activePlay && !this.practice?.suspended));
    this._handleWakeStatus(this.screenAwake.status);
  }

  playSound(type, arg = null) {
    if (!type) return;
    if (type === 'unlock') this.sound.unlock();
    else if (type === 'boost' || type === 'boostStart') this.sound.playBoostStart();
    else if (type === 'explosion') this.sound.playExplosion(arg ?? 1);
    else if (type === 'streak') this.sound.playStreak(arg ?? 3);
    else if (type === 'phaseShift') this.sound.playPhaseShift();
    else this.sound.playEvent(type, arg, this.renderer);
  }

  vibrate(pattern) {
    if (!this.sound.enabled) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.userActivation?.hasBeenActive !== false &&
          typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {}
  }

  selectHero(idx = DEFAULT_HERO_IDX, persist = true) {
    const valid = Number.isInteger(idx) && idx >= 0 && idx < HERO_ROSTER.length;
    const resolvedIdx = valid ? idx : DEFAULT_HERO_IDX;
    const hero = HERO_ROSTER[resolvedIdx] || DEFAULT_HERO_SKIN;

    this.soloHeroIdx = resolvedIdx;
    if (this.world) this.world.preferredHeroIdx = resolvedIdx;

    if (persist) {
      savePlayerProfile({ hero: resolvedIdx, color: resolvedIdx });
    }

    if (!this.multiplayer?.active && this.hud?.elMechName) {
      this.hud.elMechName.textContent = hero.name;
    }

    this.lobby.updateHeroSelection(resolvedIdx);
    this.hud?.syncSkillPads(this.world);
  }

  selectCoreMod(idx = 0, persist = true) {
    const modCount = CORE_MODULES?.length || 3;
    const valid = Number.isInteger(idx) && idx >= 0 && idx < modCount;
    const resolved = valid ? idx : 0;
    this.soloCoreMod = resolved;
    if (this.world) this.world.preferredCoreMod = resolved;

    if (persist) {
      savePlayerProfile({ coreMod: resolved });
    }

    this.lobby.updateCoreModSelection?.(resolved);
    this.hud?.syncSkillPads(this.world);
  }

  _handleManualTakeover() {
    if (this.world.state !== 'playing') return;
    this._blurAutoAi = false;
    if (this.world.aiEnabled) {
      this.setAI(false);
      this.world.showBanner?.('已接管', '#38bdf8', 1.4);
    }
  }

  _handleSteerAngle(angle, manual = false, throttle = 1) {
    if (this.world.state !== 'playing' || this.practice?.lesson) return;
    if (manual) this._handleManualTakeover();
    const local = this.world.getLocalMech();
    if (local) {
      if (Number.isFinite(angle)) local.targetAngle = angle;
      local.moveThrottle = Number.isFinite(throttle) ? Math.max(0, Math.min(1, throttle)) : 1;
    }
  }

  _handleMoveStop() {
    const local = this.world.getLocalMech();
    if (local && !this.world.aiEnabled) {
      local.moveThrottle = 0;
    }
  }

  _handleAimAngle(angle, manual = false) {
    if (this.world.state !== 'playing' || this.practice?.lesson) return;
    if (manual) this._handleManualTakeover();
    const local = this.world.getLocalMech();
    if (local && Number.isFinite(angle)) {
      local.targetAngle = angle;
    }
  }

  requestSkill(slot = 2, aimAngle = null, aimDistance = null) {
    if (this.world.state !== 'playing') return false;
    const validAim = Number.isFinite(aimAngle) ? aimAngle : null;
    if (this.practice) return this.practice.cast(slot, validAim, aimDistance);
    if (this.multiplayer?.active && this.multiplayer.connected && !this.multiplayer.host) {
      this.multiplayer.triggerSkill(slot, validAim, aimDistance);
      this.vibrate(10);
      this.hud.syncSkillPads(this.world);
      return true;
    }
    const local = this.world.getLocalMech();
    const ok = this.world.requestSkill(local, slot, validAim, aimDistance);
    if (ok) this.vibrate(10);
    this.hud.syncSkillPads(this.world);
    return ok;
  }

  requestRecall() {
    const world = this.world;
    if (world.state !== 'playing' || this._screenBlocked || world._camPeek?.active ||
        this.practice || this.renderer._skillAim) return false;
    const unit = world.getLocalMech();
    if (!unit || unit.dead) return false;
    this.input?.cancelWalk?.();
    const start = !(unit.recallTimer > 0);
    if (start && !this.runtime.canStartRecall(unit)) return false;
    this._handleManualTakeover();
    if (start && (unit.moveThrottle > .001 || unit.input?.attackHeld || this.multiplayer?._attackHeld)) {
      world.showBanner('停下再回城', '#9ae3ec', .8);
      return false;
    }
    if (this.multiplayer?.active && !this.multiplayer.host) {
      if (!this.multiplayer.connected) return false;
      this.multiplayer.sendInput(true, start);
      return true;
    }
    const ok = world.requestRecall(unit, start);
    if (ok) this.hud.syncSkillPads(world);
    return ok;
  }

  requestPortal() {
    const world = this.world;
    if (world.state !== 'playing' || this._screenBlocked || world._camPeek?.active ||
        this.practice?.drag || this.renderer._skillAim) return false;
    const local = world.getLocalMech();
    const entry = this.runtime.portalAt(world, local);
    if (!this.runtime.canTravel(local, entry)) return false;
    this.input?.cancelWalk?.();
    this._handleManualTakeover();
    if (this.multiplayer?.active && !this.multiplayer.host) {
      return this.multiplayer.triggerPortal(entry.id);
    }
    const ok = world.requestPortal(local, entry.id);
    if (ok) {
      this.practice?.resume(entry.cd + 0.25);
      this.hud.syncSkillPads(world);
    }
    return ok;
  }

  requestRecover() {
    if (this.practice?.lesson) return false;
    if (this.world.state !== 'playing') return false;
    if (this.multiplayer?.active && this.multiplayer.connected && !this.multiplayer.host) {
      this.multiplayer.triggerRecover();
      this.vibrate(12);
      this.hud.syncSkillPads(this.world);
      return true;
    }
    const local = this.world.getLocalMech();
    if (this.practice) {
      if (this.practice.finished) return false;
      if (!this.world.practice?.liveCooldowns) local.recoverCd = 0;
      this.practice.resume();
    }
    const ok = this.world.requestRecover(local);
    if (ok) this.vibrate(12);
    this.hud.syncSkillPads(this.world);
    return ok;
  }

  setAttackHold(held, aimAngle = null) {
    const on = Boolean(held);
    if (on && (this.practice?.finished || this.practice?.lesson)) return;
    const validAim = Number.isFinite(aimAngle) ? aimAngle : null;
    this._basicAim = on ? validAim : null;
    const pilot = this.world.getLocalMech();
    this.world._camAttackAim = pilot && !pilot.dead && this._basicAim !== null
      ? { angle: this._basicAim, range: this.runtime.basicAttackPlan(this.world, pilot, this._basicAim).maxRange }
      : null;
    if (this.multiplayer?.active && this.multiplayer.connected && !this.multiplayer.host) {
      this.multiplayer.setAttackHold?.(on, validAim);
      return;
    }
    const local = this.world.getLocalMech();
    this.world.setBasicAttackHold(on, local, validAim);
  }

  requestBasicAttack(aimAngle = null) {
    if (this.world.state !== 'playing') return false;
    const validAim = Number.isFinite(aimAngle) ? aimAngle : null;
    if (this.practice) return this.practice.cast(-1, validAim);
    if (this.multiplayer?.active && this.multiplayer.connected && !this.multiplayer.host) {
      this.multiplayer.triggerBasicAttack?.(validAim);
      return true;
    }
    const local = this.world.getLocalMech();
    const ok = this.world.triggerBasicAttack(local, validAim);
    if (ok) this.hud.syncSkillPads(this.world);
    return ok;
  }

  _toggleAssist() {
    if (this.multiplayer?.active) return;
    this.soloAssist = !this.soloAssist;
    if (this.world) this.world.soloAssist = this.soloAssist;
    if (this.state === 'paused') {
      this.world.usedSoloAssist ||= this.soloAssist && !this.world.aiEnabled;
      this.runtime.clearGuidance(this.world.getLocalMech());
    }
    this._savePreferences();
    syncSoloOptions(this);
  }

  async startGame(aiEnabled = false) {
    if (this._screenBlocked) return;
    if (!this.world) {
      if (navigator.userActivation?.isActive !== false) this.unlockAudio();
      if (!await this.ensureBattle() || this.state !== 'menu' || this.practice || this.multiplayer?.active ||
          document.querySelector('dialog[open], #overlay-career.visible')) return;
    }
    this.practice?.close();
    if (this.multiplayer?.active) {
      this.multiplayer.leaveRoom();
    }
    this.input.resetInputs();
    this._handleSkillAim(null);
    this.world.setCameraPeek?.(null);
    this.toggleLeaderboard(false);
    this.closeCareerModal();

    this.hud.hideOverlays();
    this.hud.clearKillFeed?.();
    this.sound.unlock();
    this.sound.startBGM();

    this.soloTeam = assignedTeam();
    this.world.startSolo({
      team: this.soloTeam,
      ...(!aiEnabled && { heroIdx: this.soloHeroIdx, coreMod: this.soloCoreMod }),
      aiEnabled: Boolean(aiEnabled),
      assist: this.soloAssist,
      blessing: this.soloBlessing,
      difficulty: this.difficulty,
      waitForInput: true,
      name: '我',
    });
    this._clearConfirm();
    this.world.usedAIThisRun = Boolean(aiEnabled);
    syncSoloOptions(this);
    const startedLocal = this.world.getLocalMech();
    if (startedLocal) startedLocal.aiAuto = Boolean(this.world.aiEnabled);
    this.renderer.reset(0);
    this.theater.start(aiEnabled);
    this.syncPauseUI();
    this.hud.syncHUD(this.world, { multiplayerActive: false, bestKills: this.bestKills });
    this.updateTopBarClearance();
    this.hud.syncSkillPads(this.world);
    this.hud.syncLeaderboard(this.world, true);
  }

  returnToMenu(fromMultiplayer = false) {
    if (this.practice) return this.practice.close();
    if (!fromMultiplayer && this.multiplayer?.active) {
      this.multiplayer.leaveRoom();
      return;
    }
    this._clearConfirm();
    this.closeCareerModal();
    this._menuRendered = false;
    this.input.resetInputs();
    this._handleSkillAim(null);
    this.world.setCameraPeek?.(null);
    this.toggleLeaderboard(false);
    const settingsEl = typeof document !== 'undefined' ? document.getElementById('arena-settings') : null;
    if (settingsEl?.open) settingsEl.open = false;
    this.hud.clearKillFeed?.();
    this.sound.stopBGM(0.15);
    this.world.duelMode = false;
    this.world.state = 'menu';
    this.theater.clear();
    this.world.aiEnabled = false;
    this.hud.showStartOverlay();
    this.syncPauseUI();
    this.hud.syncSkillPads(this.world);
  }

  togglePause() {
    if (this.multiplayer?.recovery?.pending) return;
    if (this.practice) return this.practice.suspended ? this.practice.resume() : this.practice.suspend();
    if (this._screenBlocked && this.world.state !== 'playing') return;
    if (this.multiplayer?.active && this.multiplayer.connected && this.multiplayer.match) {
      this.multiplayer.togglePause();
      return;
    }
    this._clearConfirm();
    const settingsEl = typeof document !== 'undefined' ? document.getElementById('arena-settings') : null;
    if (settingsEl?.open) settingsEl.open = false;
    this.toggleLeaderboard(false);
    if (this.world.state === 'playing') {
      this.world.state = 'paused';
      this.runtime.clearQueuedActions(this.world.getLocalMech());
      this.input.resetInputs();
      this._handleSkillAim(null);
      this.world.setCameraPeek?.(null);
      this.sound.stopBGM(0.15);
    } else if (this.world.state === 'paused') {
      if (typeof document !== 'undefined' && document.hidden) return;
      this.world.resumeFromPause();
      this.sound.unlock();
      this.sound.startBGM();
    } else {
      return;
    }
    this.syncPauseUI();
  }

  setAI(enabled, silent = false) {
    const next = Boolean(enabled);
    if (!next && this.world.cinema && !this.multiplayer?.active && this.world.takeSpectatorSeat()) {
      this.soloTeam = this.world.getLocalMech().team;
    }
    if (!next) this._blurAutoAi = false;
    else if (this.world) this.world.usedAIThisRun = true;
    if (next) this.input?.cancelWalk?.();
    this.world.aiEnabled = next;
    const local = this.world.getLocalMech?.();
    if (local) {
      if (local.aiAuto !== next) this.runtime.clearGuidance(local);
      if (!next) local.recentCasts = null;
      local.aiAuto = next;
      if (!next && !this.world.duelMode && this.world.soloAssist) this.world.usedSoloAssist = true;
      if (!next) {
        local.moveThrottle = 0;
        this.input?.syncMoveState?.(false);
      }
    }
    if (!next && this.world.cinema) {
      this.theater.takeControl();
      syncSoloOptions(this);
    }
    if (!silent) {
      this.syncToolbarUI();
      this._syncScreenAwake();
    }
  }

  toggleAI() {
    if (this.theater?.canReturn) return this.theater.returnToTheater();
    if (this.multiplayer?.active && this.multiplayer.roomRules?.allowAI === false) {
      this.world.showBanner?.('房主已禁用 AI 托管', '#f87171', 1.4);
      return;
    }
    const next = !this.world.aiEnabled;
    this.setAI(next);
    if (!next && this.world.state === 'playing' && !this.world.banner) {
      this.world.showBanner?.('已接管', '#38bdf8', 1.4);
    }
  }

  cycleAiStance() {
    const stance = this.world.cycleAiStance();
    this._savePreferences();
    if (!this.world.aiEnabled && this.world.state === 'playing' && !this.world.banner) {
      const label = AI_STANCE_LABELS[stance] || stance;
      this.world.showBanner?.(`AI · ${label}`, '#e2a84b', 1.3);
    }
    return stance;
  }

  cycleSpeed() {
    if (this.world.cinema) return this.theater.cycleRate();
    if (this.multiplayer?.active) return;
    this.world.speedIdx = (this.world.speedIdx + 1) % SPEED_LEVELS.length;
    this.syncToolbarUI();
    this._savePreferences();
  }

  cycleCameraMode() {
    const nextId = this.world.cycleCameraMode?.() || DEFAULT_CAMERA_MODE;
    if (this.practice) {
      this.practice.menu.setCameraMode(nextId);
      this.practice.fitOpening();
    } else {
      this._savePreferences();
    }
    this.syncToolbarUI();
    if (!this.practice && this.world.state === 'playing') {
      const cfg = CAMERA_VIEW_MODES.find((m) => m.id === nextId);
      this.world.showBanner?.(`镜头 · ${cfg?.label || nextId}`, '#38bdf8', 1.4);
    }
    return nextId;
  }

  _handleSkillAim(aim) {
    if (this.practice?.lesson) return;
    const pilot = this.world.getLocalMech();
    if (pilot) pilot.aimingSkill = Boolean(aim);
    this.renderer.setSkillAim?.(aim);
    if (!this.world?.setCameraSkillAim) return;
    if (aim && Number.isInteger(aim.slot)) {
      const spec = this.runtime.getSkillAimSpec(this.world.getLocalMech(), aim.slot, this.world);
      this.world.setCameraSkillAim({
        ...aim,
        range: this.runtime.usesAimDistance(spec) ? this.runtime.chosenReach(spec.range, aim.distance) : spec?.range || 320,
        directional: Boolean(spec?.directional),
      });
    } else {
      this.world.setCameraSkillAim(null);
    }
  }

  _handleTouchActivity(act) {
    if (typeof document === 'undefined' || !act) return;
    const shell = this.hud?.shell || document.querySelector('.app-shell');
    if (!shell?.classList) return;
    shell.classList.toggle('touch-steering', Boolean(act.steering));
    const pilot = this.world?.getLocalMech?.();
    if (pilot) pilot.aimingAttack = !this.practice?.lesson && Boolean(act.attacking);
    this._touchAiming = !this.practice?.lesson && act.aimingSlot >= 0;
    shell.classList.toggle('touch-aiming', this._touchAiming);
    shell.classList.toggle('touch-attacking', Boolean(act.attacking));
    shell.classList.toggle('touch-peeking', Boolean(act.peeking));
  }

  toggleSound() {
    if (this.sound) {
      if (this.sound.toggle()) this.sound.unlock();
    } else this.preferences.soundEnabled = !this.preferences.soundEnabled;
    this.syncToolbarUI();
    if (!this.practice) this._savePreferences();
  }

  toggleBGM() {
    if (!this.sound) this.preferences.bgmEnabled = !this.preferences.bgmEnabled;
    else if (this.sound.toggleBGM() && this.world.state === 'playing') {
      this.sound.unlock();
      this.sound.startBGM();
    }
    this.syncToolbarUI();
    if (!this.practice) this._savePreferences();
  }

  toggleLeaderboard(force = null) {
    const expanded = this.hud.toggleLeaderboard(this.world, force);
    if (typeof document !== 'undefined') {
      const strip = document.getElementById('hud-strip');
      strip?.setAttribute('aria-expanded', String(expanded));
      if (expanded) document.getElementById('btn-lb-toggle')?.focus?.({ preventScroll: true });
      else if (this.hud.elLeaderboard?.contains?.(document.activeElement)) strip?.focus?.({ preventScroll: true });
    }
    if (expanded && typeof document !== 'undefined') {
      const settingsEl = document.getElementById('arena-settings');
      if (settingsEl?.open) settingsEl.open = false;
    }
    return expanded;
  }

  syncToolbarUI() {
    syncLobbyAudio(this.sound?.enabled ?? this.preferences.soundEnabled, this.sound?.bgmEnabled ?? this.preferences.bgmEnabled);
    if (!this.hud) return;
    const duelMode = Boolean(this.multiplayer?.active || this.world.duelMode);
    this.hud.syncToolbar({
      state: this.world.state,
      aiEnabled: this.world.aiEnabled,
      canReturn: this.theater?.canReturn,
      speedIdx: this.world.speedIdx,
      soundEnabled: this.sound.enabled,
      bgmEnabled: this.sound.bgmEnabled,
      duelMode,
      cameraMode: this.world.cameraMode,
    });
    if (duelMode !== this._lastDuelModeForClearance) {
      this._lastDuelModeForClearance = duelMode;
      this.updateTopBarClearance();
    }
  }

  syncPauseUI() {
    this._syncScreenAwake();
    this.syncToolbarUI();
    if (!this.multiplayer?.active) {
      if (this.world.cinema) this.theater.syncPause();
      this.hud.syncPauseOverlay(!this.world.cinema && this.world.state === 'paused', false);
    }
  }

  _handleSoloGameOver() { handleSoloGameOverSession(this); }
  _recordMultiplayerCareer(m) { recordMultiplayerCareerSession(this, m); }
  _exportSoloPoster() { exportAppSoloPoster(this); }
  _exportMultiplayerPoster(matchArg = null) { exportAppMultiplayerPoster(this, matchArg); }
  openCareerModal() { openAppCareerModal(this); }
  closeCareerModal() { closeAppCareerModal(); }
  _drainWorldAudioAndHaptics() { return drainAppWorldAudioAndHaptics(this); }

  async _checkLaunchParam() {
    if (typeof window === 'undefined' || this.multiplayer?.active || this._screenBlocked) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('demo') === '1' || params.get('ai') === '1') return this.startGame(true);
    if (['lesson', 'observe', 'roam', 'sight', 'drill', 'guide'].reduce((n, key) => n + params.getAll(key).length, 0) !== 1) return;
    if (params.has('guide')) {
      const id = { rules: 'quick-guide', compare: 'quick-compare' }[params.get('guide')];
      if (typeof id === 'string') document.getElementById(id)?.click();
      return;
    }
    if (params.get('drill') === 'thunder') {
      this.selectHero(HERO_ROSTER.find(hero => hero.skill === 'stone').idx, false);
      return openAppPractice(this, 'thunder');
    }
    if (params.get('drill') === 'skip') return openAppPractice(this, 'skip');
    if (params.get('sight') === '1') return openAppPractice(this, 'sight');
    if (params.has('roam')) {
      const name = params.get('roam');
      const hero = HERO_ROSTER.find(h => h.name === name);
      if (!hero && name !== '1') return;
      if (hero) this.selectHero(hero.idx, false);
      await openAppPractice(this, 'roam');
      const sites = params.getAll('site');
      if (sites.length === 1 && Object.hasOwn(LANDMARKS, sites[0])) this.practice?.atlas?.returnToSite(sites[0]);
      const skies = params.getAll('weather');
      if (skies.length === 1) this.practice?.atlas?.setWeather(skies[0], true);
      return;
    }
    const campKind = observationKind(params.get('observe'));
    if (campKind) return openAppPractice(this, 'observe', campKind);
    const name = params.get('lesson');
    const hero = HERO_ROSTER.find(h => h.name === name);
    if (!hero) return;
    const subjects = params.getAll('show');
    const subject = lessonSubject(hero.skill, subjects[0]);
    if (subjects.length && (subjects.length !== 1 || (!subject && subjects[0] !== 'combo'))) return;
    // Leave the card selected on return, without replacing the saved hero.
    this.selectHero(hero.idx, false);
    return openAppPractice(this, 'combo', undefined, 'watch', undefined, subject);
  }

  _startLoop() {
    if (typeof requestAnimationFrame !== 'function') return;
    let last, start, frames = 0;
    const step = (ts) => {
      const elapsed = Math.max(0, ts - (last ?? ts));
      last = ts;
      // Count real frames between paints. The simulation cap below would
      // otherwise report at least 20 fps even when a device draws fewer.
      if (start == null || elapsed > 1000) {
        start = ts;
        frames = 0;
      } else if (elapsed > 0) {
        frames++;
        if (ts - start >= 500) {
          this.fps = Math.round(1000 * frames / (ts - start));
          start = ts;
          frames = 0;
        }
      }
      this._tick(Math.min(.05, elapsed / 1000), Math.min(.25, elapsed / 1000));
      this._rafId = requestAnimationFrame(step);
    };
    this._rafId = requestAnimationFrame(step);
  }

  _tick(dt, displayDt = dt) {
    if (this._screenBlocked) {
      this.sound.listenToValley?.(null);
      const net = this.multiplayer;
      if (net?.active && net.connected && net.match) {
        net.setViewportBlocked(true);
        net.update(dt, this.fps);
        const events = this.world.drainEvents();
        if (net.host && events?.netEvents?.length) net.flushWorldNetEvents(events.netEvents);
      }
      return;
    }
    this.renderer.recordFrameTime(dt);
    if (this.theater?.projection) return this.theater.advanceView(displayDt);
    if (this.world.state === 'playing' && !this.world.aiEnabled && !this.practice?.lesson) {
      this.input.applyHeldKeys(false);
      this.input.updateCursorAim?.();
    }
    if (this.practice) {
      this.practice.tick(dt);
      const drill = this.practice;
      this.sound.listenToValley?.(drill?.running > 0 && !drill.drag && !drill.finished && !drill.suspended ? this.world : null, this.renderer);
      return;
    }

    if (this.multiplayer?.active && this.multiplayer.match) {
      this.multiplayer.update(dt, this.fps);
      const ev = this._drainWorldAudioAndHaptics();
      if (this.multiplayer.host && ev.netEvents.length > 0) {
        this.multiplayer.flushWorldNetEvents(ev.netEvents);
      }
    } else {
      const film = this.world.cinema;
      const preHitStop = film ? 0 : this.world._hitStopTimer || 0;
      const simDt = film ? dt * film.rate * (film.slow && !this.renderer._reducedMotion ? .35 : 1)
        : dt * this.runtime.pilotTimeScale(this.world, dt, this.renderer._reducedMotion);
      if (this.world.state === 'playing') {
        // The director's short insert holds a local screening's playhead.
        if (!(film?.automatic && film.insert && this.world.aiEnabled)) this.world.advanceFrame(simDt);
        if (preHitStop > 0 && this.world._hitStopTimer > 0 && this.world._hitStopTimer <= preHitStop) {
          this.world._hitStopTimer = Math.max(0, this.world._hitStopTimer - (dt - simDt));
        }
      } else {
        if (!film) this.world.stepVFX(this.world.finale ? dt * .22 : dt);
      }
      this._drainWorldAudioAndHaptics();
      // A direct hit can decide the game between two animation frames.
      if (this.world.pendingReport && this.world.state === 'gameover') {
        this.world.pendingReport = false;
        this._handleSoloGameOver();
      } else if (film || this.world.state === 'gameover') this.theater.tick(displayDt);
    }

    const quiet = this.world.state !== 'playing' || this.multiplayer?.match?.paused;
    this.sound.listenToValley?.(quiet && !this.world.finale ? null : this.world, this.renderer);
    if (this.world.state !== 'menu') {
      const local = this.world.getLocalMech();
      const maxHp = local?.maxHp || 100;
      const baseThreatened = Boolean((this.world.structures || []).some((s) => s.kind === 'base' && !s.destroyed && s.maxHp > 0 && s.hp / s.maxHp <= 0.55));
      const danger = Boolean((local && !local.dead && local.hp / maxHp <= 0.32) || baseThreatened);
      const boosting = Boolean(local && ((local.frenzyTimer || 0) > 0 || (local.hasteTimer || 0) > 0 || (local.redBuffTimer || 0) > 0));
      const listening = this.world.cinema || this.world._camAlly != null;
      this.sound.setBGMMood({ danger: !listening && danger, boosting: !listening && boosting });

      const mpLive = Boolean(this.multiplayer?.active && this.multiplayer.connected && this.multiplayer.match);
      if (!quiet && !this.world.cinema && !this.world.practice) {
        this.theater.calls.update(this.world, displayDt, mpLive ? this.multiplayer.match.simTime / 1000 : this.world.simTime);
      }
      this.hud.syncHUD(this.world, {
        multiplayerActive: this.multiplayer?.active,
        matchTimeMs: mpLive ? this.multiplayer.match.simTime : null,
        skyAnnounced: this.theater.calls.channel === 'sky',
        bestKills: this.bestKills,
        fps: this.fps,
      });
      if (!mpLive) {
        this.hud.syncSkillPads(this.world);
        this._lbAcc += dt;
        if (this.world.leaderboardDirty || this._lbAcc >= 0.25) {
          this.world.leaderboardDirty = false;
          this._lbAcc = 0;
          this.hud.syncLeaderboard(this.world);
        }
      }
    }

    this._syncScreenAwake();
    if (this.world.state !== 'menu' || !this._menuRendered) {
      if (this.world.state === 'menu') this._menuRendered = true;
      else this._menuRendered = false;
      this.renderWorld();
    }
  }

  renderWorld() {
    const pilot = Number.isFinite(this._basicAim) && this.world.state === 'playing' && this.world.getLocalMech();
    this.renderer.render(this.world, {
      reel: this.theater?.reel,
      basicAim: pilot && !pilot.dead ? this.runtime.basicAttackPlan(this.world, pilot, this._basicAim) : null,
      topBarClearance: this.getTopBarClearance(),
      hudLayout: this._hudLayout,
      inlineSiege: this.hud.inlineSiege,
      objectiveVisible: this.hud.objectiveVisible,
      joyOrigin: this.input?.joyOrigin,
      destination: this.input?.destination,
      tacticalMap: this.hud.leaderboardExpanded ? this.hud.elTacticalMap : null,
      touchAiming: this._touchAiming,
      multiplayer: this.multiplayer?.getCanvasOverlayState(),
      showThumbAlerts: Boolean(this._isTouchDevice),
    });
  }

  destroy() {
    this._destroyed = true;
    this._clearConfirm();
    if (this._rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    this._resizeObserver?.disconnect?.();
    this.practice?.destroy();
    this.input?.destroy();
    this.lobby.destroy?.();
    this.hud?.destroy?.();
    this.renderer?.destroy?.();
    this.screenAwake.destroy();
    this.audioContext?.close?.();
    this.sound?.stopBGM(0.05);
    this.sound?.dispose();
    this.multiplayer?.destroy();
    for (const off of this._cleanups) off?.();
    this._cleanups.length = 0;
  }
}
