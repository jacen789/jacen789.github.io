import {
  AI_STANCES,
  AI_STANCE_LABELS,
  APP_VERSION,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  SPEED_LEVELS,
  STORAGE_KEYS,
  TEAM_BLUE,
  TEAM_RED,
} from './core/constants.js';
import { SoundEngine } from './audio/sound-engine.js';
import { SimulationWorld } from './engine/world.js';
import { MultiplayerController } from './net/multiplayer.js';
import { CareerStore } from './platform/career.js';
import { FullscreenController } from './platform/fullscreen.js';
import { downloadBattlePoster } from './platform/poster.js';
import { ScreenAwake } from './platform/screen-awake.js';
import { GameRenderer } from './render/renderer.js';
import { HudView } from './ui/hud.js';
import { InputController } from './ui/input.js';
import { LobbyView } from './ui/lobby.js';

export class PrismSnakeApp {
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
    this._loadPreferencesAndProfile();

    this.fps = 60;
    this._fpsEma = 60;
    this._lastFrameTs = 0;
    this._rafId = 0;
    this._lbAcc = 0;
    this._pausedByInfo = false;
    this._blurAutoAi = false;
    this._resizeObserver = null;
    this._cleanups = [];
    this._topBarClearance = 124;
    this._lastDuelModeForClearance = false;

    this.screenAwake = new ScreenAwake(
      typeof navigator !== 'undefined' ? navigator : undefined,
      typeof document !== 'undefined' ? document : undefined,
      (status) => this._handleWakeStatus(status)
    );

    this.fullscreen = new FullscreenController({
      autoEnter: opts.autoFullscreen !== false,
      onChange: (active, supported) => this._syncFullscreenUI(active, supported),
    });

    this.lobby = new LobbyView(document, {
      onSelectHero: (idx, persist = true) => this.selectHero(idx, persist),
      onSelectTeam: (team, persist = true) => this.selectSoloTeam(team, persist),
      getHeroMastery: (idx) => this.career.getHeroMastery(idx),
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
      getState: () => this.world.state,
      getLocalSnake: () => this.world.getLocalSnake(),
      getCamera: () => ({
        camX: this.world.camX,
        camY: this.world.camY,
        camZoom: this.world.camZoom,
      }),
      onManualTakeover: () => this._handleManualTakeover(),
      onSteerAngle: (angle, manual, throttle) => this._handleSteerAngle(angle, manual, throttle),
      onMoveStop: () => this._handleMoveStop(),
      onAimAngle: (angle, manual) => this._handleAimAngle(angle, manual),
      onSkill: (slot, aimAngle) => this.requestSkill(slot, aimAngle),
      onSkillAim: (aim) => this.renderer.setSkillAim?.(aim),
      onRecover: () => this.requestRecover(),
      onAttackHold: (held) => this.setAttackHold(held),
      onAttackTap: () => this.requestBasicAttack(),
      onPause: () => this.togglePause(),
      onRestart: () => {
        if (!this.multiplayer.active) this.startGame(this.world.aiEnabled);
      },
      onToggleSound: () => this.toggleSound(),
      onToggleBGM: () => this.toggleBGM(),
      onToggleAI: () => this.toggleAI(),
      onCycleAiStance: () => this.cycleAiStance(),
      onCycleSpeed: () => this.cycleSpeed(),
      onToggleLeaderboard: () => this.toggleLeaderboard(),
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
      onKillFeed: (entry) => this.hud.pushKillFeed?.(entry),
      onResetInputs: () => this.input.resetInputs(),
      onSetAI: (v, silent) => this.setAI(v, silent),
      onSelectHero: (idx, persist) => this.selectHero(idx, persist),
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
      isAIEnabled: () => this.world.aiEnabled,
      getAppVersion: () => APP_VERSION,
    });

    this.world.preferredHeroIdx = this.soloHeroIdx;
    this.world.preferredTeam = this.soloTeam;
    this.lobby.init({ heroIdx: this.soloHeroIdx, team: this.soloTeam });
    this._bindToolbarAndOverlayButtons();
    this._bindViewportObservers();

    this.syncLayoutMode();
    this.syncPauseUI();
    this._syncFullscreenUI(this.fullscreen.isActive(), this.fullscreen.isSupported());
    this.fullscreen.tryAutoEnterOnLoad();
    this.hud.syncSkillPads(this.world);
    this.hud.syncLeaderboard(this.world, true);
    this.multiplayer.bindDOM();

    if (opts.autoDemo !== false) {
      this._checkAutoDemoParam();
    }
    if (opts.startLoop !== false) {
      this._startLoop();
    }
  }

  get state() {
    return this.world.state;
  }

  _listen(target, type, fn, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, fn, options);
    this._cleanups.push(() => target.removeEventListener(type, fn, options));
  }

  _loadBestKills() {
    try {
      const val = Number.parseInt(localStorage.getItem(STORAGE_KEYS.bestKills) || '0', 10);
      return Number.isFinite(val) && val > 0 ? val : 0;
    } catch {
      return 0;
    }
  }

  _loadPreferencesAndProfile() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.prefs);
      if (raw) {
        const prefs = JSON.parse(raw);
        if (typeof prefs.speedIdx === 'number' && prefs.speedIdx >= 0 && prefs.speedIdx < SPEED_LEVELS.length) {
          this.world.speedIdx = prefs.speedIdx;
        }
        if (typeof prefs.soundEnabled === 'boolean') {
          this.sound.setEnabled(prefs.soundEnabled);
        }
        if (typeof prefs.bgmEnabled === 'boolean') {
          this.sound.setBGMEnabled(prefs.bgmEnabled);
        }
        if (typeof prefs.aiStance === 'string' && AI_STANCES.includes(prefs.aiStance)) {
          this.world.aiStance = prefs.aiStance;
        }
      }
    } catch {}

    try {
      const rawProf = JSON.parse(localStorage.getItem(STORAGE_KEYS.profile) || '{}');
      const idx = Number.isInteger(rawProf.hero) ? rawProf.hero : rawProf.color;
      if (Number.isInteger(idx) && idx >= 0 && idx < HERO_ROSTER.length) {
        this.soloHeroIdx = idx;
      }
      if (rawProf.team === TEAM_BLUE || rawProf.team === TEAM_RED) {
        this.soloTeam = rawProf.team;
      }
    } catch {}
  }

  _savePreferences() {
    try {
      localStorage.setItem(
        STORAGE_KEYS.prefs,
        JSON.stringify({
          speedIdx: this.world.speedIdx,
          soundEnabled: this.sound.enabled,
          bgmEnabled: this.sound.bgmEnabled,
          aiStance: this.world.aiStance,
        })
      );
    } catch {}
  }

  _bindToolbarAndOverlayButtons() {
    const bindBtn = (id, fn) => {
      const el = document.getElementById(id);
      if (!el) return;
      this._listen(el, 'click', () => {
        el.blur?.();
        fn();
      });
    };

    bindBtn('btn-start', () => this.startGame(false));
    bindBtn('btn-start-ai', () => this.startGame(true));
    bindBtn('btn-resume', () => this.togglePause());
    bindBtn('btn-play-again', () => this.startGame(this.world.aiEnabled));
    bindBtn('btn-back-menu', () => this.returnToMenu(false));
    bindBtn('btn-pause', () => this.togglePause());
    bindBtn('btn-restart', () => {
      if (!this.multiplayer.active) this.startGame(this.world.aiEnabled);
    });
    bindBtn('btn-sound', () => this.toggleSound());
    bindBtn('btn-bgm', () => this.toggleBGM());
    bindBtn('btn-fullscreen', () => this.toggleFullscreen());
    bindBtn('btn-lobby-fullscreen', () => this.toggleFullscreen());
    bindBtn('btn-ai', () => this.toggleAI());
    bindBtn('btn-ai-stance', () => this.cycleAiStance());
    bindBtn('btn-speed', () => this.cycleSpeed());
    bindBtn('btn-lb-open', () => this.toggleLeaderboard());
    bindBtn('btn-go-poster', () => this._exportSoloPoster());
    bindBtn('btn-career', () => this.openCareerModal());
    bindBtn('btn-career-close', () => this.closeCareerModal());
    bindBtn('btn-career-export', () => this._exportCareerCode());
    bindBtn('btn-career-import', () => this._importCareerCode());

    const hudStrip = document.getElementById('hud-strip');
    if (hudStrip) {
      this._listen(hudStrip, 'click', () => {
        hudStrip.blur?.();
        this.toggleLeaderboard();
      });
      this._listen(hudStrip, 'keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.toggleLeaderboard();
        }
      });
    }

    const lbToggle = document.getElementById('btn-lb-toggle');
    if (lbToggle) {
      this._listen(lbToggle, 'click', (e) => {
        e.stopPropagation();
        lbToggle.blur?.();
        this.toggleLeaderboard(false);
      });
    }

    const lbModal = document.getElementById('arena-leaderboard');
    if (lbModal) {
      this._listen(lbModal, 'click', (e) => {
        if (e.target === lbModal) this.toggleLeaderboard(false);
      });
    }

    const careerModal = document.getElementById('overlay-career');
    if (careerModal) {
      this._listen(careerModal, 'click', (e) => {
        if (e.target === careerModal) this.closeCareerModal();
      });
    }
    this._listen(document, 'visibilitychange', () => {
      if (document.hidden) {
        if (this.sound._bgmPlaying) {
          this._bgmPausedByHidden = true;
          this.sound.stopBGM(0.08);
        }
      } else if (this._bgmPausedByHidden) {
        this._bgmPausedByHidden = false;
        if (this.world.state === 'playing' && this.sound.bgmEnabled) {
          this.sound.startBGM();
        }
      }
    });
  }

  toggleFullscreen() {
    return this.fullscreen?.toggle();
  }

  _syncFullscreenUI(active, supported) {
    if (typeof document === 'undefined') return;
    const standalone = Boolean(this.fullscreen?.isStandalone?.());
    const hideBtn = !supported || standalone;
    const hudBtn = document.getElementById('btn-fullscreen');
    if (hudBtn) {
      hudBtn.hidden = hideBtn;
      hudBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
      hudBtn.innerHTML = active
        ? '🗗<span class="btn-label"> 退出</span>'
        : '⛶<span class="btn-label"> 全屏</span>';
      hudBtn.title = active ? '退出全屏 (Esc)' : '进入全屏';
    }
    const lobbyBtn = document.getElementById('btn-lobby-fullscreen');
    if (lobbyBtn) {
      lobbyBtn.hidden = hideBtn;
      lobbyBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
      lobbyBtn.textContent = active ? '🗗 退出全屏' : '⛶ 全屏';
    }
  }

  _bindViewportObservers() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const onResize = () => {
      this.input.resetInputs();
      this.syncLayoutMode();
    };
    const onFullscreenResize = () => {
      const wasRotated = this.isCssLandscapeRotated();
      this.syncLayoutMode();
      if (wasRotated !== this.isCssLandscapeRotated()) {
        this.input.resetInputs();
      }
    };
    this._listen(window, 'resize', onResize);
    this._listen(window, 'orientationchange', () => setTimeout(onResize, 60));
    this._listen(document, 'fullscreenchange', () => setTimeout(onFullscreenResize, 60));
    this._listen(document, 'webkitfullscreenchange', () => setTimeout(onFullscreenResize, 60));

    const canvasSlot = document.getElementById('canvas-slot');
    const gameLayout = document.getElementById('game-layout');
    if (typeof ResizeObserver !== 'undefined' && canvasSlot) {
      this._resizeObserver = new ResizeObserver(() => this.fitCanvasFrame());
      this._resizeObserver.observe(canvasSlot);
      if (gameLayout) this._resizeObserver.observe(gameLayout);
    }
  }

  isCssLandscapeRotated() {
    return typeof document !== 'undefined' && document.documentElement.classList.contains('auto-landscape');
  }

  syncLayoutMode() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    const isTouch =
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
      Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
    const isMobileTwin = isTouch && Math.min(vw, vh) <= 900;
    const shouldRotate = isMobileTwin && vh > vw * 1.05;

    document.documentElement.classList.toggle('mobile-landscape', isMobileTwin);
    document.documentElement.classList.toggle('auto-landscape', shouldRotate);
    if (this.input?.joyGuideCenter) {
      this.input.joyGuideCenter.textContent = isTouch ? '360°' : 'WASD';
    }
    this.fitCanvasFrame();
  }

  fitCanvasFrame() {
    this.renderer.syncDpr();
    this.updateTopBarClearance();
  }

  updateTopBarClearance() {
    if (typeof document === 'undefined') return this._topBarClearance;
    const shell = document.querySelector('.app-shell');
    const bar = document.querySelector('.top-bar');
    if (!shell || !bar) {
      this._topBarClearance = 124;
      return this._topBarClearance;
    }
    const shellH = shell.clientHeight || 0;
    const barBottom = (bar.offsetTop || 0) + (bar.offsetHeight || 0);
    if (shellH > 100 && barBottom > 20 && barBottom < shellH * 0.35) {
      this._topBarClearance = Math.round(((barBottom + 10) / shellH) * 900);
    } else {
      this._topBarClearance = 124;
    }
    return this._topBarClearance;
  }

  getTopBarClearance() {
    return this._topBarClearance;
  }

  _closeOpenPopovers() {
    if (typeof document !== 'undefined') {
      const careerEl = document.getElementById('overlay-career');
      if (careerEl?.classList?.contains('visible')) {
        this.closeCareerModal();
        return true;
      }
    }
    if (this.hud?.leaderboardExpanded) {
      this.toggleLeaderboard(false);
      return true;
    }
    return false;
  }

  _handleAutoPause() {
    if (this.multiplayer?.active && this.multiplayer.connected && this.multiplayer.match) {
      if (this.multiplayer.match.phase === 'over') return;
      if ((this.multiplayer.players?.length || 0) >= 3) {
        if (this.multiplayer.roomRules?.allowAI === false) return;
        if (this.world.state === 'playing' && !this.multiplayer.match.paused && !this.world.aiEnabled) {
          this._blurAutoAi = true;
          this.setAI(true);
          this.world.showBanner?.('🤖 切屏自动托管中（返回操作即接管）', '#a78bfa', 1.8);
        }
        return;
      }
      if (!this.multiplayer.match.paused) {
        this.multiplayer.togglePause();
      }
      return;
    }
    if (this.world.state === 'playing') {
      this.togglePause();
    }
  }

  _handleWakeStatus(status) {
    this.hud.setWakeStatus(status, Boolean(this.world.aiEnabled && this.world.state === 'playing'));
  }

  _syncScreenAwake() {
    const activePlay = this.world.state === 'playing' || this.world.state === 'countdown';
    this.screenAwake.setWanted(activePlay);
    this._handleWakeStatus(this.screenAwake.status);
  }

  playSound(type, arg = null) {
    if (!type) return;
    if (type === 'unlock') this.sound.unlock();
    else if (type === 'boost' || type === 'boostStart') this.sound.playBoostStart();
    else if (type === 'explosion') this.sound.playExplosion(arg ?? 1);
    else if (type === 'streak') this.sound.playStreak(arg ?? 3);
    else if (type === 'eat') this.sound.playEat(arg ?? 0);
    else if (type === 'phaseShift') this.sound.playPhaseShift();
    else this.sound.playEvent(type);
  }

  vibrate(pattern) {
    if (!this.sound.enabled) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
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
      try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.profile) || '{}');
        raw.hero = resolvedIdx;
        raw.color = resolvedIdx;
        localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(raw));
      } catch {}
    }

    if (!this.multiplayer?.active && this.hud.elSnakeName) {
      this.hud.elSnakeName.textContent = hero.name;
    }

    this.lobby.updateHeroSelection(resolvedIdx);
    this.hud.syncSkillPads(this.world);
  }

  selectSoloTeam(team = TEAM_BLUE, persist = true) {
    const resolved = team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    this.soloTeam = resolved;
    this.world.preferredTeam = resolved;

    if (persist) {
      try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.profile) || '{}');
        raw.team = resolved;
        localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(raw));
      } catch {}
    }

    this.lobby.updateTeamSelection(resolved);
    if (this.world.state === 'menu' && !this.multiplayer?.active) {
      this.hud.syncLeaderboard(this.world, true);
    }
  }

  _handleManualTakeover() {
    if (this.world.state !== 'playing') return;
    this._blurAutoAi = false;
    if (this.world.aiEnabled) {
      this.setAI(false);
      this.world.showBanner?.('🎮 已切换为手动操控', '#38bdf8', 1.4);
    }
  }

  _handleSteerAngle(angle, manual = false, throttle = 1) {
    if (this.world.state !== 'playing') return;
    if (manual) {
      this._handleManualTakeover();
    }
    const local = this.world.getLocalSnake();
    if (local) {
      if (Number.isFinite(angle)) local.targetAngle = angle;
      local.moveThrottle = Number.isFinite(throttle) ? Math.max(0, Math.min(1, throttle)) : 1;
    }
  }

  _handleMoveStop() {
    const local = this.world.getLocalSnake();
    if (local && !this.world.aiEnabled) {
      local.moveThrottle = 0;
    }
  }

  _handleAimAngle(angle, manual = false) {
    if (this.world.state !== 'playing') return;
    if (manual) {
      this._handleManualTakeover();
    }
    const local = this.world.getLocalSnake();
    if (local && Number.isFinite(angle)) {
      local.targetAngle = angle;
    }
  }

  requestSkill(slot = 2, aimAngle = null) {
    if (this.world.state !== 'playing') return false;
    const validAim = Number.isFinite(aimAngle) ? aimAngle : null;
    if (this.multiplayer.active && this.multiplayer.connected && !this.multiplayer.host) {
      this.multiplayer.triggerSkill(slot, validAim);
      this.vibrate(10);
      this.hud.syncSkillPads(this.world);
      return true;
    }
    const local = this.world.getLocalSnake();
    const ok = this.world.requestSkill(local, slot, validAim);
    if (ok) this.vibrate(10);
    this.hud.syncSkillPads(this.world);
    return ok;
  }

  requestRecover() {
    if (this.world.state !== 'playing') return false;
    if (this.multiplayer.active && this.multiplayer.connected && !this.multiplayer.host) {
      this.multiplayer.triggerRecover();
      this.vibrate(12);
      this.hud.syncSkillPads(this.world);
      return true;
    }
    const local = this.world.getLocalSnake();
    const ok = this.world.requestRecover(local);
    if (ok) this.vibrate(12);
    this.hud.syncSkillPads(this.world);
    return ok;
  }

  setAttackHold(held) {
    const on = Boolean(held);
    if (this.multiplayer.active && this.multiplayer.connected && !this.multiplayer.host) {
      this.multiplayer.setAttackHold?.(on);
      return;
    }
    const local = this.world.getLocalSnake();
    this.world.setBasicAttackHold(on, local);
  }

  requestBasicAttack() {
    if (this.world.state !== 'playing') return false;
    if (this.multiplayer.active && this.multiplayer.connected && !this.multiplayer.host) {
      this.multiplayer.triggerBasicAttack?.();
      return true;
    }
    const local = this.world.getLocalSnake();
    const ok = this.world.triggerBasicAttack(local);
    if (ok) this.hud.syncSkillPads(this.world);
    return ok;
  }

  startGame(aiEnabled = false) {
    if (this.multiplayer.active) {
      this.multiplayer.leaveRoom();
    }
    this.input.resetInputs();
    this.renderer.setSkillAim?.(null);
    this.toggleLeaderboard(false);
    this.closeCareerModal();

    this.hud.hideOverlays();
    this.hud.clearKillFeed?.();
    this.sound.unlock();
    this.sound.startBGM();

    this.world.startSolo({
      heroIdx: this.soloHeroIdx,
      team: this.soloTeam,
      aiEnabled: Boolean(aiEnabled),
      name: '我',
    });
    this.world.usedAIThisRun = Boolean(aiEnabled);
    const startedLocal = this.world.getLocalSnake();
    if (startedLocal) startedLocal.aiAuto = Boolean(this.world.aiEnabled);
    this.renderer.reset(0);
    this.syncPauseUI();
    this.hud.syncHUD(this.world, { multiplayerActive: false, bestKills: this.bestKills });
    this.hud.syncSkillPads(this.world);
    this.hud.syncLeaderboard(this.world, true);
  }

  returnToMenu(fromMultiplayer = false) {
    if (!fromMultiplayer && this.multiplayer.active) {
      this.multiplayer.leaveRoom();
      return;
    }
    this.closeCareerModal();
    this._menuRendered = false;
    this.input.resetInputs();
    this.renderer.setSkillAim?.(null);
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
    if (this.multiplayer.active && this.multiplayer.connected && this.multiplayer.match) {
      this.multiplayer.togglePause();
      return;
    }
    if (this.world.state === 'playing') {
      this.world.state = 'paused';
      this.input.resetInputs();
      this.renderer.setSkillAim?.(null);
      this.sound.stopBGM(0.15);
    } else if (this.world.state === 'paused') {
      if (typeof document !== 'undefined' && document.hidden) return;
      this.world.state = 'playing';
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
    this.world.aiEnabled = next;
    const local = this.world.getLocalSnake?.();
    if (local) {
      local.aiAuto = next;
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
      this.world.showBanner?.('🚫 本房间房主已禁用 AI 托管', '#f87171', 1.4);
      return;
    }
    const next = !this.world.aiEnabled;
    this.setAI(next);
    if (this.world.state === 'playing') {
      this.world.showBanner?.(next ? '🤖 已开启 AI 代打' : '🎮 已切换为手动操控', next ? '#a78bfa' : '#38bdf8', 1.4);
    }
  }

  cycleAiStance() {
    const stance = this.world.cycleAiStance();
    this._savePreferences();
    if (this.world.state === 'playing') {
      const label = AI_STANCE_LABELS[stance] || stance;
      this.world.showBanner?.(`🤖 AI 策略切换：${label}`, '#c084fc', 1.3);
    }
    return stance;
  }

  cycleSpeed() {
    if (this.multiplayer.active) return;
    this.world.speedIdx = (this.world.speedIdx + 1) % SPEED_LEVELS.length;
    this.syncToolbarUI();
    this._savePreferences();
  }

  toggleSound() {
    this.sound.toggle();
    if (this.sound.enabled) this.sound.unlock();
    this.syncToolbarUI();
    this._savePreferences();
  }

  toggleBGM() {
    const enabled = this.sound.toggleBGM();
    if (enabled && this.world.state === 'playing') {
      this.sound.unlock();
      this.sound.startBGM();
    }
    this.syncToolbarUI();
    this._savePreferences();
  }

  toggleLeaderboard(force = null) {
    return this.hud.toggleLeaderboard(this.world, force);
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

  _handleSoloGameOver() {
    this.input.resetInputs();
    this.renderer.setSkillAim?.(null);
    this.sound.stopBGM(0.15);
    this.syncPauseUI();
    const local = this.world.getLocalSnake();
    const kills = local?.kills || 0;
    let isNewBest = false;
    if (kills > this.bestKills) {
      this.bestKills = kills;
      isNewBest = true;
      try {
        localStorage.setItem(STORAGE_KEYS.bestKills, String(this.bestKills));
      } catch {}
    }

    const win = Boolean(this.world.gameoverVictory);
    const snakes = Array.isArray(this.world.snakes) ? this.world.snakes : [];
    const scoreOf = (p) =>
      (p.kills || 0) * 3 + (p.assists || 0) * 1.2 - (p.deaths || 0) * 1.5 + (p.damageDealt || 0) * 0.015;
    const winTeam = win ? (local?.team ?? this.soloTeam) : (1 - (local?.team ?? this.soloTeam));
    const mvpSnake = snakes.filter((s) => s.team === winTeam).sort((a, b) => scoreOf(b) - scoreOf(a))[0];
    const isMvp = Boolean(local && mvpSnake && mvpSnake === local);

    const localPeakLen = Math.max(5, local?.maxLen || 5, local?.body ? local.body.length + 1 : 5);
    this.career.recordMatch({
      heroIdx: local?.heroIdx ?? this.soloHeroIdx,
      win,
      kills,
      deaths: local?.deaths || 0,
      assists: local?.assists || 0,
      damageDealt: local?.damageDealt || 0,
      healingDone: local?.healingDone || 0,
      maxCombo: this.world.maxCombo || 0,
      maxLen: localPeakLen,
      isMultiplayer: false,
      usedAI: Boolean(this.world.usedAIThisRun || this.world.aiEnabled),
      isMvp,
    });
    this.world.usedAIThisRun = Boolean(this.world.aiEnabled);
    this.lobby.renderRoster();
    this.lobby.updateHeroSelection(this.soloHeroIdx);

    this.hud.showGameOver(this.world, this.bestKills, isNewBest);
    this.hud.syncHUD(this.world, { multiplayerActive: false, bestKills: this.bestKills });
    this.hud.syncSkillPads(this.world);
    this.hud.syncLeaderboard(this.world, true);
  }

  _recordMultiplayerCareer(m) {
    if (!m) return;
    const local = this.world.getLocalSnake?.();
    const summaryPlayers = Array.isArray(m.summary?.players) ? m.summary.players : [];
    const meSummary = summaryPlayers.find((p) => p.id === this.multiplayer.localId);
    const myTeam = meSummary?.team ?? local?.team ?? this.soloTeam;
    const win =
      m.winnerTeam === 0 || m.winnerTeam === 1
        ? myTeam === m.winnerTeam
        : Boolean(m.winner === this.multiplayer.localId);
    const isMvp = m.summary?.mvpId != null && m.summary.mvpId === this.multiplayer.localId;

    this.career.recordMatch({
      heroIdx: meSummary?.heroIdx ?? meSummary?.color ?? local?.heroIdx ?? this.soloHeroIdx,
      win,
      kills: meSummary?.kills ?? local?.kills ?? 0,
      deaths: meSummary?.deaths ?? local?.deaths ?? 0,
      assists: meSummary?.assists ?? local?.assists ?? 0,
      damageDealt: meSummary?.damageDealt ?? local?.damageDealt ?? 0,
      healingDone: meSummary?.healingDone ?? local?.healingDone ?? 0,
      maxCombo: Math.max(meSummary?.maxCombo || 0, this.world.maxCombo || 0),
      maxLen: Math.max(5, meSummary?.maxLen ?? meSummary?.length ?? local?.maxLen ?? (local?.body ? local.body.length + 1 : 5)),
      isMultiplayer: true,
      usedAI: Boolean(this.world.usedAIThisRun || this.world.aiEnabled),
      isMvp,
    });
    this.world.usedAIThisRun = Boolean(this.world.aiEnabled);
    this.lobby.renderRoster();
    this.lobby.updateHeroSelection(this.soloHeroIdx);
  }

  _exportSoloPoster() {
    const local = this.world.getLocalSnake?.();
    const snakes = Array.isArray(this.world.snakes) ? this.world.snakes : [];
    const win = Boolean(this.world.gameoverVictory);
    const myTeam = local?.team ?? this.soloTeam;
    const winTeam = win ? myTeam : 1 - myTeam;
    const scoreOf = (p) =>
      (p.kills || 0) * 3 + (p.assists || 0) * 1.2 - (p.deaths || 0) * 1.5 + (p.damageDealt || 0) * 0.015;
    const mvp = snakes.filter((s) => s.team === winTeam).sort((a, b) => scoreOf(b) - scoreOf(a))[0];
    const svp = snakes.filter((s) => s.team !== winTeam).sort((a, b) => scoreOf(b) - scoreOf(a))[0];
    const players = snakes
      .slice()
      .sort((a, b) => scoreOf(b) - scoreOf(a))
      .map((s) => ({
        heroIdx: s.heroIdx,
        team: s.team,
        name: s.name,
        kills: s.kills || 0,
        deaths: s.deaths || 0,
        assists: s.assists || 0,
        damageDealt: s.damageDealt || 0,
        length: Math.max(5, s.maxLen || (s.body ? s.body.length + 1 : 5)),
        isSelf: Boolean(s === local),
        mvpBadge: s === mvp ? 'MVP' : s === svp ? 'SVP' : '',
      }));
    const myRow = players.find((p) => p.isSelf);
    downloadBattlePoster({
      victory: win,
      heroIdx: local?.heroIdx ?? this.soloHeroIdx,
      playerName: local?.name || '我',
      blueKills: this.world.teamKills?.[0] || 0,
      redKills: this.world.teamKills?.[1] || 0,
      kills: local?.kills || 0,
      deaths: local?.deaths || 0,
      assists: local?.assists || 0,
      damageDealt: local?.damageDealt || 0,
      healingDone: local?.healingDone || 0,
      maxLen: Math.max(5, local?.maxLen || 5, local?.body ? local.body.length + 1 : 5),
      maxCombo: this.world.maxCombo || 0,
      durationSec: this.world.simTime || this.world.elapsed || 0,
      reason: this.world.gameoverReason || '5v5 单人战役战报',
      mvpBadge: myRow?.mvpBadge || '',
      players,
    });
  }

  _exportMultiplayerPoster(matchArg = null) {
    const m = matchArg || this.multiplayer?.match;
    if (!m) return;
    const local = this.world.getLocalSnake?.();
    const summaryPlayers = Array.isArray(m.summary?.players) ? m.summary.players : [];
    const me = summaryPlayers.find((p) => p.id === this.multiplayer.localId);
    const myTeam = me?.team ?? local?.team ?? this.soloTeam;
    const win =
      m.winnerTeam === 0 || m.winnerTeam === 1
        ? myTeam === m.winnerTeam
        : Boolean(m.winner === this.multiplayer.localId);
    const players = summaryPlayers.map((p) => ({
      heroIdx: p.heroIdx ?? p.color ?? 0,
      team: p.team ?? 0,
      name: p.name || '玩家',
      kills: p.kills || 0,
      deaths: p.deaths || 0,
      assists: p.assists || 0,
      damageDealt: p.damageDealt || 0,
      length: Math.max(5, p.maxLen || p.length || 5),
      isSelf: p.id === this.multiplayer.localId,
      mvpBadge: p.id === m.summary?.mvpId ? 'MVP' : p.id === m.summary?.svpId ? 'SVP' : '',
    }));
    const myRow = players.find((p) => p.isSelf);
    const rawDurationMs = m.summary?.duration || m.simTime || 0;
    downloadBattlePoster({
      victory: win,
      heroIdx: me?.heroIdx ?? me?.color ?? local?.heroIdx ?? this.soloHeroIdx,
      playerName: me?.name || this.multiplayer.playerName?.(this.multiplayer.localId) || '我',
      blueKills: this.world.teamKills?.[0] || 0,
      redKills: this.world.teamKills?.[1] || 0,
      kills: me?.kills ?? local?.kills ?? 0,
      deaths: me?.deaths ?? local?.deaths ?? 0,
      assists: me?.assists ?? local?.assists ?? 0,
      damageDealt: me?.damageDealt ?? local?.damageDealt ?? 0,
      healingDone: me?.healingDone ?? local?.healingDone ?? 0,
      maxLen: Math.max(5, me?.maxLen ?? me?.length ?? local?.maxLen ?? (local?.body ? local.body.length + 1 : 5)),
      maxCombo: Math.max(me?.maxCombo || 0, this.world.maxCombo || 0),
      durationSec: Math.round(rawDurationMs / 1000),
      reason: m.reason || '5v5 好友联机战报',
      mvpBadge: myRow?.mvpBadge || '',
      players,
    });
  }

  openCareerModal() {
    if (typeof document === 'undefined') return;
    this._renderCareerModal();
    const el = document.getElementById('overlay-career');
    if (el) {
      el.classList.remove('hidden');
      el.classList.add('visible');
      el.setAttribute('aria-hidden', 'false');
    }
  }

  closeCareerModal() {
    if (typeof document === 'undefined') return;
    const el = document.getElementById('overlay-career');
    if (el) {
      el.classList.add('hidden');
      el.classList.remove('visible');
      el.setAttribute('aria-hidden', 'true');
    }
  }

  _renderCareerModal() {
    if (typeof document === 'undefined') return;
    const s = this.career.getSummary();
    const statsEl = document.getElementById('career-stats');
    if (statsEl) {
      const cards = [
        ['总场次', `${s.matches}`],
        ['胜率', `${s.winRate}% (${s.wins}胜)`],
        ['总 K/D/A', `${s.totalKills}/${s.totalDeaths}/${s.totalAssists}`],
        ['累计 MVP', `${s.totalMvps}`],
        ['最高连杀', `×${s.bestCombo}`],
        ['最长蛇身', `${s.bestLength}节`],
        ['联机对局', `${s.mpMatches}`],
        ['已解锁成就', `${s.unlockedCount}/${s.totalAchievements}`],
      ];
      statsEl.innerHTML = cards
        .map(([label, val]) => `<div class="career-stat-box"><span>${label}</span><strong>${val}</strong></div>`)
        .join('');
    }
    const achEl = document.getElementById('career-achievements');
    if (achEl) {
      achEl.innerHTML = s.achievements
        .map(
          (a) =>
            `<div class="career-ach${a.done ? ' unlocked' : ''}"><div><strong>${a.icon} ${a.name}</strong></div><div style="color:#94a3b8;margin-top:2px;">${a.desc}</div></div>`
        )
        .join('');
    }
  }

  _exportCareerCode() {
    if (typeof document === 'undefined') return;
    const code = this.career.exportCode();
    const input = document.getElementById('career-code-input');
    const status = document.getElementById('career-transfer-status');
    if (input) {
      input.value = code;
      input.select?.();
    }
    try {
      navigator.clipboard?.writeText?.(code);
    } catch {}
    if (status) {
      status.style.color = '#86efac';
      status.textContent = '已生成离线同步码（并尝试复制到剪贴板），请妥善保存。';
    }
  }

  _importCareerCode() {
    if (typeof document === 'undefined') return;
    const input = document.getElementById('career-code-input');
    const status = document.getElementById('career-transfer-status');
    const res = this.career.importCode(input?.value || '');
    if (status) {
      status.style.color = res.ok ? '#86efac' : '#fda4af';
      status.textContent = res.ok ? '✅ 战绩导入成功！已与本地档案合并最大值。' : `❌ ${res.error}`;
    }
    if (res.ok) {
      this._renderCareerModal();
      this.lobby.renderRoster();
      this.lobby.updateHeroSelection(this.soloHeroIdx);
    }
  }

  _drainWorldAudioAndHaptics() {
    const ev = this.world.drainEvents();
    for (const s of ev.soundEvents) {
      this.playSound(s.type, s.arg);
    }
    for (const pat of ev.vibrateEvents) {
      this.vibrate(pat);
    }
    if (ev.killFeedEvents?.length) {
      for (const kf of ev.killFeedEvents) {
        this.hud.pushKillFeed?.(kf);
      }
    }
    return ev;
  }

  _checkAutoDemoParam() {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('demo') === '1' || params.get('ai') === '1') {
      this.startGame(true);
    }
  }

  _startLoop() {
    if (typeof requestAnimationFrame !== 'function') return;
    const step = (ts) => {
      if (!this._lastFrameTs) this._lastFrameTs = ts;
      const dt = Math.min(0.05, Math.max(0, (ts - this._lastFrameTs) / 1000));
      this._lastFrameTs = ts;
      if (dt > 0.0005) {
        const instFps = 1 / dt;
        this._fpsEma = this._fpsEma * 0.9 + instFps * 0.1;
        this.fps = Math.max(1, Math.round(this._fpsEma));
      }

      this._tick(dt);
      this._rafId = requestAnimationFrame(step);
    };
    this._rafId = requestAnimationFrame(step);
  }

  _tick(dt) {
    this.renderer.recordFrameTime(dt);
    if (this.world.state === 'playing' && !this.world.aiEnabled) {
      this.input.applyHeldKeys(false);
    }

    if (this.multiplayer.active && this.multiplayer.connected && this.multiplayer.match) {
      this.multiplayer.update(dt, this.fps);
      const ev = this._drainWorldAudioAndHaptics();
      if (this.multiplayer.host && ev.netEvents.length > 0) {
        this.multiplayer.flushWorldNetEvents(ev.netEvents);
      }
    } else {
      const prevState = this.world.state;
      if (this.world.state === 'playing') {
        this.world.simulate(dt);
      } else {
        this.world.stepVFX(dt);
      }
      this._drainWorldAudioAndHaptics();
      if (this.world.state === 'gameover' && prevState !== 'gameover') {
        this._handleSoloGameOver();
      }
    }

    if (this.world.state !== 'menu') {
      const local = this.world.getLocalSnake();
      const maxHp = local?.maxHp || 100;
      const dangerThreshold = Math.max(1, (this.world.winKills || 20) - 4);
      const danger = Boolean(local && (local.hp / maxHp <= 0.32 || this.world.teamKills.some((k) => k >= dangerThreshold)));
      const boosting = Boolean(local && ((local.frenzyTimer || 0) > 0 || (local.hasteTimer || 0) > 0 || (local.ringBoostTimer || 0) > 0));
      this.sound.setBGMMood({ danger, boosting });

      const mpLive = Boolean(this.multiplayer.active && this.multiplayer.connected && this.multiplayer.match);
      this.hud.syncHUD(this.world, {
        multiplayerActive: this.multiplayer.active,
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
      this.renderer.render(this.world, {
        topBarClearance: this.getTopBarClearance(),
        multiplayer: this.multiplayer.getCanvasOverlayState(),
      });
    }
  }

  destroy() {
    if (this._rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    this._resizeObserver?.disconnect?.();
    this.input.destroy();
    this.screenAwake.destroy();
    this.fullscreen?.destroy();
    this.sound.stopBGM(0.05);
    try {
      this.sound.ctx?.close?.();
    } catch {}
    this.multiplayer.cleanup?.();
    for (const off of this._cleanups) off();
    this._cleanups.length = 0;
  }
}
