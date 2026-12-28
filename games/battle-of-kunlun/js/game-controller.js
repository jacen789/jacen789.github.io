import { lessonSubject } from './engine/combo-routes.js';
import { LANDMARKS } from './core/landmarks.js';
import { chosenReach, usesAimDistance } from './core/valley.js';
import { observationKind } from './engine/observation.js';
import { canStartRecall } from './engine/recall.js';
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
import { SoundEngine } from './audio/sound-engine.js';
import { basicAttackPlan } from './engine/basic-attack.js';
import { getSkillAimSpec } from './engine/skills.js';
import { clearGuidance, clearQueuedActions } from './engine/unit.js';
import { canTravel, pilotTimeScale, portalAt } from './core/battle-guide.js';
import { SimulationWorld } from './engine/world.js';
import { MultiplayerController } from './net/multiplayer.js';
import { syncSoloOptions } from './ui/preparation.js';
import { CareerStore } from './platform/career.js';
import { savePlayerProfile } from './platform/profile-store.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { GameRenderer } from './render/renderer.js';
import { HudView } from './ui/hud.js';
import { InputController } from './ui/input.js';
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

    this.world = new SimulationWorld();
    this.renderer = new GameRenderer(canvas);
    this.sound = new SoundEngine();
    this.hud = new HudView(document);
    this.career = new CareerStore();

    this.bestKills = this._loadBestKills();
    this.soloHeroIdx = DEFAULT_HERO_IDX;
    this.soloTeam = TEAM_BLUE;
    this.soloCoreMod = 0;
    this.soloAssist = true;
    this.soloBlessing = false;
    this.clickMove = false;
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
      onSelectHero: (idx, persist = true) => this.selectHero(idx, persist),
      onSelectCoreMod: (idx, persist = true) => this.selectCoreMod(idx, persist),
    });

    this.input = new InputController({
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
      isDuelActive: () => this.multiplayer.active,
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
      getMinimapRect: () => this.world.practice?.exchange ? null : this.renderer.minimapRect,
      getLogicalSize: () => ({
        w: this.renderer.logicalW || 1600,
        h: this.renderer.logicalH || 900,
      }),
      getSkillAimSpec: (slot) => getSkillAimSpec(this.world.getLocalMech(), slot, this.world),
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
        if (this.multiplayer.active) return;
        if (typeof document !== 'undefined' && document.getElementById('overlay-career')?.classList?.contains('visible')) return;
        if (this.world.state === 'menu') this.startGame(false);
        else if (this.world.state === 'gameover') this.startGame(this.world.aiEnabled);
      },
      onAutoPause: () => this._handleAutoPause(),
      onUnlockAudio: () => this.sound.unlock(),
    });

    this.multiplayer = new MultiplayerController({
      world: this.world,
      bindDom: false,
      onSound: (t, a) => this.playSound(t, a),
      onVibrate: (p) => this.vibrate(p),
      onStopBGM: () => this.sound.stopBGM(0.15),
      onStartBGM: () => this.sound.startBGM(),
      onKillFeed: (entry) => this.hud.pushKillFeed?.(entry, this.world.getLocalMech()?.team),
      onResetInputs: () => this.input.resetInputs(),
      onSetAI: (v, silent) => this.setAI(v, silent),
      onSelectHero: (idx, persist) => this.selectHero(idx, persist),
      onSelectCoreMod: idx => this.selectCoreMod(idx, false),
      getCoreMod: () => this.soloCoreMod,
      onSyncPauseUI: () => this.syncPauseUI(),
      onSyncSkillUI: () => this.hud.syncSkillPads(this.world),
      onSyncLeaderboardUI: () => this.hud.syncLeaderboard(this.world),
      onSyncHudUI: () =>
        this.hud.syncHUD(this.world, {
          multiplayerActive: Boolean(this.multiplayer?.active),
          bestKills: this.bestKills,
          fps: this.fps,
        }),
      onTopBarClearance: () => this.updateTopBarClearance(),
      onSetSoloSkinFallback: () => this.selectHero(this.soloHeroIdx, false),
      onReturnToMenuOverlay: () => this.returnToMenu(true),
      onMatchComplete: (m) => this._recordMultiplayerCareer(m),
      onExportPoster: (m) => this._exportMultiplayerPoster(m),
      getSoloHeroIdx: () => this.soloHeroIdx,
      getSoloTeam: () => this.soloTeam,
      getSoloCoreMod: () => this.soloCoreMod,
      isAIEnabled: () => this.world.aiEnabled,
      getAppVersion: () => APP_VERSION,
    });

    this.world.preferredHeroIdx = this.soloHeroIdx;
    this.world.preferredTeam = this.soloTeam;
    this.world.preferredCoreMod = this.soloCoreMod;
    this.lobby.init({ heroIdx: this.soloHeroIdx, coreMod: this.soloCoreMod });
    this._bindToolbarAndOverlayButtons();
    this._bindViewportObservers();

    this.syncLayoutMode();
    this.syncPauseUI();
    this.hud.syncSkillPads(this.world);
    this.hud.syncLeaderboard(this.world, true);
    this.multiplayer.bindDOM();

    if (opts.autoDemo !== false) {
      this._checkLaunchParam();
    }
    if (opts.startLoop !== false) {
      this._startLoop();
    }
  }

  get state() { return this.world.state; }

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
    this.hud.setWakeStatus(status, Boolean(this.world.aiEnabled && this.world.state === 'playing'));
  }

  _syncScreenAwake() {
    const activePlay = this.world.state === 'playing' || this.world.state === 'countdown';
    this.screenAwake.setWanted(activePlay && !this._screenBlocked && !this.practice?.suspended);
    this._handleWakeStatus(this.screenAwake.status);
  }

  playSound(type, arg = null) {
    if (!type) return;
    if (type === 'unlock') this.sound.unlock();
    else if (type === 'boost' || type === 'boostStart') this.sound.playBoostStart();
    else if (type === 'explosion') this.sound.playExplosion(arg ?? 1);
    else if (type === 'streak') this.sound.playStreak(arg ?? 3);
    else if (type === 'phaseShift') this.sound.playPhaseShift();
    else this.sound.playEvent(type, arg);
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
    this.world.preferredHeroIdx = resolvedIdx;

    if (persist) {
      savePlayerProfile({ hero: resolvedIdx, color: resolvedIdx });
    }

    if (!this.multiplayer?.active && this.hud.elMechName) {
      this.hud.elMechName.textContent = hero.name;
    }

    this.lobby.updateHeroSelection(resolvedIdx);
    this.hud.syncSkillPads(this.world);
  }

  selectCoreMod(idx = 0, persist = true) {
    const modCount = CORE_MODULES?.length || 3;
    const valid = Number.isInteger(idx) && idx >= 0 && idx < modCount;
    const resolved = valid ? idx : 0;
    this.soloCoreMod = resolved;
    this.world.preferredCoreMod = resolved;

    if (persist) {
      savePlayerProfile({ coreMod: resolved });
    }

    this.lobby.updateCoreModSelection?.(resolved);
    this.hud.syncSkillPads?.(this.world);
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
    if (this.multiplayer.active && this.multiplayer.connected && !this.multiplayer.host) {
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
    if (start && !canStartRecall(unit)) return false;
    this._handleManualTakeover();
    if (start && (unit.moveThrottle > .001 || unit.input?.attackHeld || this.multiplayer._attackHeld)) {
      world.showBanner('停下再回城', '#9ae3ec', .8);
      return false;
    }
    if (this.multiplayer.active && !this.multiplayer.host) {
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
    const entry = portalAt(world, local);
    if (!canTravel(local, entry)) return false;
    this.input?.cancelWalk?.();
    this._handleManualTakeover();
    if (this.multiplayer.active && !this.multiplayer.host) {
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
    if (this.multiplayer.active && this.multiplayer.connected && !this.multiplayer.host) {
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
      ? { angle: this._basicAim, range: basicAttackPlan(this.world, pilot, this._basicAim).maxRange }
      : null;
    if (this.multiplayer.active && this.multiplayer.connected && !this.multiplayer.host) {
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
    if (this.multiplayer.active && this.multiplayer.connected && !this.multiplayer.host) {
      this.multiplayer.triggerBasicAttack?.(validAim);
      return true;
    }
    const local = this.world.getLocalMech();
    const ok = this.world.triggerBasicAttack(local, validAim);
    if (ok) this.hud.syncSkillPads(this.world);
    return ok;
  }

  _toggleAssist() {
    if (this.multiplayer.active) return;
    this.soloAssist = !this.soloAssist;
    this.world.soloAssist = this.soloAssist;
    if (this.world.state === 'paused') {
      this.world.usedSoloAssist ||= this.soloAssist && !this.world.aiEnabled;
      clearGuidance(this.world.getLocalMech());
    }
    this._savePreferences();
    syncSoloOptions(this);
  }

  startGame(aiEnabled = false) {
    if (this._screenBlocked) return;
    this.practice?.close();
    if (this.multiplayer.active) {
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
      heroIdx: this.soloHeroIdx,
      team: this.soloTeam,
      coreMod: this.soloCoreMod || 0,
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
    this.syncPauseUI();
    this.hud.syncHUD(this.world, { multiplayerActive: false, bestKills: this.bestKills });
    this.updateTopBarClearance();
    this.hud.syncSkillPads(this.world);
    this.hud.syncLeaderboard(this.world, true);
  }

  returnToMenu(fromMultiplayer = false) {
    if (this.practice) return this.practice.close();
    if (!fromMultiplayer && this.multiplayer.active) {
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
    this.world.aiEnabled = false;
    this.hud.showStartOverlay();
    this.syncPauseUI();
    this.hud.syncSkillPads(this.world);
  }

  togglePause() {
    if (this.multiplayer?.recovery?.pending) return;
    if (this.practice) return this.practice.suspended ? this.practice.resume() : this.practice.suspend();
    if (this._screenBlocked && this.world.state !== 'playing') return;
    if (this.multiplayer.active && this.multiplayer.connected && this.multiplayer.match) {
      this.multiplayer.togglePause();
      return;
    }
    this._clearConfirm();
    const settingsEl = typeof document !== 'undefined' ? document.getElementById('arena-settings') : null;
    if (settingsEl?.open) settingsEl.open = false;
    this.toggleLeaderboard(false);
    if (this.world.state === 'playing') {
      this.world.state = 'paused';
      clearQueuedActions(this.world.getLocalMech());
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
    if (!next) this._blurAutoAi = false;
    else if (this.world) this.world.usedAIThisRun = true;
    if (next) this.input?.cancelWalk?.();
    this.world.aiEnabled = next;
    const local = this.world.getLocalMech?.();
    if (local) {
      if (local.aiAuto !== next) clearGuidance(local);
      if (!next) local.recentCasts = null;
      local.aiAuto = next;
      if (!next && !this.world.duelMode && this.world.soloAssist) this.world.usedSoloAssist = true;
      if (!next) {
        local.moveThrottle = 0;
        this.input?.syncMoveState?.(false);
      }
    }
    if (!silent) {
      this.syncToolbarUI();
      this._syncScreenAwake();
    }
  }

  toggleAI() {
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
    if (this.multiplayer.active) return;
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
      const spec = getSkillAimSpec(this.world.getLocalMech(), aim.slot, this.world);
      this.world.setCameraSkillAim({
        ...aim,
        range: usesAimDistance(spec) ? chosenReach(spec.range, aim.distance) : spec?.range || 320,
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
    this.sound.toggle();
    if (this.sound.enabled) this.sound.unlock();
    this.syncToolbarUI();
    if (!this.practice) this._savePreferences();
  }

  toggleBGM() {
    const enabled = this.sound.toggleBGM();
    if (enabled && this.world.state === 'playing') {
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
    const duelMode = Boolean(this.multiplayer?.active || this.world.duelMode);
    this.hud.syncToolbar({
      state: this.world.state,
      aiEnabled: this.world.aiEnabled,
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
      this.hud.syncPauseOverlay(this.world.state === 'paused', false);
    }
  }

  _handleSoloGameOver() { handleSoloGameOverSession(this); }
  _recordMultiplayerCareer(m) { recordMultiplayerCareerSession(this, m); }
  _exportSoloPoster() { exportAppSoloPoster(this); }
  _exportMultiplayerPoster(matchArg = null) { exportAppMultiplayerPoster(this, matchArg); }
  openCareerModal() { openAppCareerModal(this); }
  closeCareerModal() { closeAppCareerModal(); }
  _drainWorldAudioAndHaptics() { return drainAppWorldAudioAndHaptics(this); }

  _checkLaunchParam() {
    if (typeof window === 'undefined' || this.multiplayer.active || this._screenBlocked) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('demo') === '1' || params.get('ai') === '1') return this.startGame(true);
    if (['lesson', 'observe', 'roam', 'sight'].reduce((n, key) => n + params.getAll(key).length, 0) !== 1) return;
    if (params.get('sight') === '1') return openAppPractice(this, 'sight');
    if (params.has('roam')) {
      const name = params.get('roam');
      const hero = HERO_ROSTER.find(h => h.name === name);
      if (!hero && name !== '1') return;
      if (hero) this.selectHero(hero.idx, false);
      openAppPractice(this, 'roam');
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
    openAppPractice(this, 'combo', undefined, 'watch', undefined, subject);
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
      this._tick(Math.min(.05, elapsed / 1000));
      this._rafId = requestAnimationFrame(step);
    };
    this._rafId = requestAnimationFrame(step);
  }

  _tick(dt) {
    if (this._screenBlocked) {
      this.sound.listenToValley?.(null);
      const net = this.multiplayer;
      if (net.active && net.connected && net.match) {
        net.setViewportBlocked(true);
        net.update(dt, this.fps);
        this.world.drainEvents();
      }
      return;
    }
    this.renderer.recordFrameTime(dt);
    if (this.world.state === 'playing' && !this.world.aiEnabled && !this.practice?.lesson) {
      this.input.applyHeldKeys(false);
      this.input.updateCursorAim?.();
    }
    if (this.practice) {
      this.practice.tick(dt);
      const drill = this.practice;
      this.sound.listenToValley?.(drill?.running > 0 && !drill.drag && !drill.finished && !drill.suspended ? this.world : null);
      return;
    }

    if (this.multiplayer.active && this.multiplayer.match) {
      this.multiplayer.update(dt, this.fps);
      const ev = this._drainWorldAudioAndHaptics();
      if (this.multiplayer.host && ev.netEvents.length > 0) {
        this.multiplayer.flushWorldNetEvents(ev.netEvents);
      }
    } else {
      const prevState = this.world.state;
      const preHitStop = this.world._hitStopTimer || 0;
      const hitStopActive = this.world.state === 'playing' && preHitStop > 0;
      const simDt = hitStopActive ? dt * 0.25 : dt * pilotTimeScale(this.world);
      if (this.world.state === 'playing') {
        this.world.advanceFrame(simDt);
        if (preHitStop > 0 && this.world._hitStopTimer > 0 && this.world._hitStopTimer <= preHitStop) {
          this.world._hitStopTimer = Math.max(0, this.world._hitStopTimer - (dt - simDt));
        }
      } else {
        this.world.stepVFX(dt);
      }
      this._drainWorldAudioAndHaptics();
      if (this.world.state === 'gameover' && prevState !== 'gameover') {
        this._handleSoloGameOver();
      }
    }

    const quiet = this.world.state !== 'playing' || this.multiplayer.match?.paused;
    this.sound.listenToValley?.(quiet ? null : this.world);
    if (this.world.state !== 'menu') {
      const local = this.world.getLocalMech();
      const maxHp = local?.maxHp || 100;
      const baseThreatened = Boolean((this.world.structures || []).some((s) => s.kind === 'base' && !s.destroyed && s.maxHp > 0 && s.hp / s.maxHp <= 0.55));
      const danger = Boolean((local && !local.dead && local.hp / maxHp <= 0.32) || baseThreatened);
      const boosting = Boolean(local && ((local.frenzyTimer || 0) > 0 || (local.hasteTimer || 0) > 0 || (local.redBuffTimer || 0) > 0));
      this.sound.setBGMMood({ danger, boosting });

      const mpLive = Boolean(this.multiplayer.active && this.multiplayer.connected && this.multiplayer.match);
      this.hud.syncHUD(this.world, {
        multiplayerActive: this.multiplayer.active,
        matchTimeMs: mpLive ? this.multiplayer.match.simTime : null,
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
      basicAim: pilot && !pilot.dead ? basicAttackPlan(this.world, pilot, this._basicAim) : null,
      topBarClearance: this.getTopBarClearance(),
      hudLayout: this._hudLayout,
      inlineSiege: this.hud.inlineSiege,
      objectiveVisible: this.hud.objectiveVisible,
      joyOrigin: this.input?.joyOrigin,
      destination: this.input?.destination,
      tacticalMap: this.hud.leaderboardExpanded ? this.hud.elTacticalMap : null,
      touchAiming: this._touchAiming,
      multiplayer: this.multiplayer.getCanvasOverlayState(),
      showThumbAlerts: Boolean(this._isTouchDevice),
    });
  }

  destroy() {
    this._clearConfirm();
    if (this._rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    this._resizeObserver?.disconnect?.();
    this.practice?.destroy();
    this.input.destroy();
    this.lobby.destroy?.();
    this.hud.destroy?.();
    this.renderer.destroy?.();
    this.screenAwake.destroy();
    this.sound.stopBGM(0.05);
    if (typeof this.sound.dispose === 'function') {
      this.sound.dispose();
    } else {
      try {
        this.sound.ctx?.close?.();
      } catch {}
    }
    if (typeof this.multiplayer.destroy === 'function') {
      this.multiplayer.destroy();
    } else {
      this.multiplayer.cleanup?.();
    }
    for (const off of this._cleanups) off?.();
    this._cleanups.length = 0;
  }
}
