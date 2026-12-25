import {
  AI_STANCES,
  AI_STANCE_LABELS,
  APP_VERSION,
  CAMERA_VIEW_MODES,
  CORE_MODULES,
  DEFAULT_CAMERA_MODE,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  SPEED_LEVELS,
  STORAGE_KEYS,
  TEAM_BLUE,
  TOUCH_DEFAULT_CAMERA_MODE,
} from './core/constants.js';
import { assignedTeam } from './core/roster.js';
import { SoundEngine } from './audio/sound-engine.js';
import { basicAttackPlan } from './engine/basic-attack.js';
import { getSkillAimSpec } from './engine/skills.js';
import { clearGuidance, clearQueuedActions, getMechLength } from './engine/unit.js';
import { canTravel, pilotTimeScale, portalAt } from './core/battle-guide.js';
import { SimulationWorld } from './engine/world.js';
import { MultiplayerController } from './net/multiplayer.js';
import { CareerStore } from './platform/career.js';
import { loadPlayerProfile, savePlayerProfile } from './platform/profile-store.js';
import { closeDialog } from '../../../shared/app-kit.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { readStorageItem, writeStorageItem } from './platform/storage.js';
import { GameRenderer } from './render/renderer.js';
import {
  closeCareerModal,
  exportMultiplayerBattlePoster,
  exportSoloBattlePoster,
  openCareerModal,
} from './ui/career-modal.js';
import { HudView } from './ui/hud.js';
import { InputController } from './ui/input.js';
import { TrainingGround } from './ui/practice.js';
import { LobbyView } from './ui/lobby.js';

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
    this._loadPreferencesAndProfile();

    this.fps = 60;
    this._fpsEma = 60;
    this._lastFrameTs = 0;
    this._rafId = 0;
    this._lbAcc = 0;
    this._blurAutoAi = false;
    this._resizeObserver = null;
    this._cleanups = [];
    this._topBarClearance = 124;
    this._hudLayout = {};
    this._lastDuelModeForClearance = false;
    this._cameraModeUserSet = false;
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
      getState: () => this._screenBlocked ? 'blocked' : this.world.state,
      getLocalMech: () => this.world.getLocalMech(),
      pickTarget: (x, y) => this.renderer.pickTarget(x, y),
      getCamera: () => this.renderer.camera || ({
        camX: this.world.camX,
        camY: this.world.camY,
        camZoom: this.world.camZoom,
        team: this.world.getLocalMech()?.team,
      }),
      getMinimapRect: () => this.renderer.minimapRect,
      getLogicalSize: () => ({
        w: this.renderer.logicalW || 1600,
        h: this.renderer.logicalH || 900,
      }),
      getSkillAimSpec: (slot) => getSkillAimSpec(this.world.getLocalMech(), slot, this.world),
      onManualTakeover: () => this._handleManualTakeover(),
      onSteerAngle: (angle, manual, throttle) => this._handleSteerAngle(angle, manual, throttle),
      onMoveStop: () => this._handleMoveStop(),
      onAimAngle: (angle, manual) => this._handleAimAngle(angle, manual),
      onSkill: (slot, aimAngle) => this.requestSkill(slot, aimAngle),
      onSkillAim: (aim) => this._handleSkillAim(aim),
      onCancelSkill: () => this.sound.playCancel?.(),
      onPortal: () => this.requestPortal(),
      onRecover: () => this.requestRecover(),
      onAttackHold: (held, aimAngle) => this.setAttackHold(held, aimAngle),
      onAttackTap: (aimAngle) => this.requestBasicAttack(aimAngle),
      onCameraPeek: (peek) => this.world.setCameraPeek?.(peek),
      onTouchActivity: (act) => this._handleTouchActivity(act),
      onCycleCameraMode: () => this.cycleCameraMode(),
      onPause: () => this.togglePause(),
      onRestart: () => this.practice ? this.practice.reset() : this._requestRestartFromHotkey(),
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
      onKillFeed: (entry) => this.hud.pushKillFeed?.(entry, this.world.getLocalMech()?.team),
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
      const val = Number.parseInt(readStorageItem(STORAGE_KEYS.bestKills) || '0', 10);
      return Number.isFinite(val) && val > 0 ? val : 0;
    } catch {
      return 0;
    }
  }

  _loadPreferencesAndProfile() {
    try {
      const raw = readStorageItem(STORAGE_KEYS.prefs);
      if (raw) {
        const prefs = JSON.parse(raw);
        if (typeof prefs.soloAssist === 'boolean') this.soloAssist = prefs.soloAssist;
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
        if (typeof prefs.cameraMode === 'string' && CAMERA_VIEW_MODES.some((m) => m.id === prefs.cameraMode)) {
          this.world.setCameraMode?.(prefs.cameraMode);
          this._cameraModeUserSet = true;
        }
      }
    } catch {}

    const prof = loadPlayerProfile();
    if (prof.heroIdx !== null) {
      this.soloHeroIdx = prof.heroIdx;
    }
    this.soloCoreMod = prof.coreMod;
  }

  _savePreferences() {
    writeStorageItem(
      STORAGE_KEYS.prefs,
      JSON.stringify({
        speedIdx: this.world.speedIdx,
        soloAssist: this.soloAssist,
        soundEnabled: this.sound.enabled,
        bgmEnabled: this.sound.bgmEnabled,
        aiStance: this.world.aiStance,
        cameraMode: this.world.cameraMode,
      })
    );
  }

  _bindToolbarAndOverlayButtons() {
    const bindBtn = (id, fn) => {
      const el = document.getElementById(id);
      if (!el) return;
      this._listen(el, 'click', (e) => {
        if (e?.detail > 0) el.blur?.();
        fn();
      });
    };

    const startPractice = scene => {
      if (this._screenBlocked || this.practice || this.world.state !== 'menu' || this.multiplayer.active) return;
      this.practice = new TrainingGround(this);
      this.practice.open(this.soloHeroIdx, TEAM_BLUE, this.soloCoreMod, this.lobby.activeSkillSlot, scene);
    };
    bindBtn('try-skill', startPractice);
    const guide = document.getElementById('controls-guide');
    this._listen(guide, 'click', e => {
      const button = e.target.closest('[data-trial]');
      if (!button) return;
      closeDialog(guide);
      startPractice(button.dataset.trial);
    });
    bindBtn('btn-portal', () => this.requestPortal());
    bindBtn('practice-reset', () => this.practice?.reset());
    bindBtn('practice-scene', () => this.practice?.switchScene());
    bindBtn('practice-close', () => this.practice?.close());
    bindBtn('btn-start', () => this.startGame(false));
    bindBtn('btn-start-ai', () => this.startGame(true));
    bindBtn('solo-assist', () => this._toggleAssist());
    bindBtn('pause-assist', () => this._toggleAssist());
    bindBtn('assist-hint', () => {
      if (this.world.toggleFollow()) this.hud.syncHUD(this.world, { multiplayerActive: false, bestKills: this.bestKills });
    });
    this._syncAssist();
    bindBtn('pause-menu', () => {
      if (this.multiplayer.active) return;
      const btn = document.getElementById('pause-menu');
      if (this._needsLeaveConfirm() && btn) {
        this._armConfirm('pause-menu', btn, '确认退出？', () => this.returnToMenu(false));
        return;
      }
      this.returnToMenu(false);
    });
    bindBtn('btn-resume', () => this.togglePause());
    bindBtn('btn-play-again', () => this.startGame(this.world.aiEnabled));
    bindBtn('btn-back-menu', () => this.returnToMenu(false));
    bindBtn('btn-pause', () => this.togglePause());
    bindBtn('btn-restart', () => {
      if (this.multiplayer.active) return;
      const btn = document.getElementById('btn-restart');
      if (this._needsLeaveConfirm() && btn) {
        this._armConfirm('btn-restart', btn, '确认重开？', () => this.startGame(this.world.aiEnabled));
        return;
      }
      this.startGame(this.world.aiEnabled);
    });
    bindBtn('btn-sound', () => this.toggleSound());
    bindBtn('btn-bgm', () => this.toggleBGM());
    bindBtn('btn-lobby-sound', () => this.toggleSound());
    bindBtn('btn-lobby-bgm', () => this.toggleBGM());
    bindBtn('btn-ai', () => this.toggleAI());
    bindBtn('btn-ai-stance', () => this.cycleAiStance());
    bindBtn('btn-ai-takeover', () => {
      if (this.world.aiEnabled) this.toggleAI();
    });
    bindBtn('btn-speed', () => this.cycleSpeed());
    bindBtn('btn-cam-mode', () => this.cycleCameraMode());
    bindBtn('btn-lb-open', () => this.toggleLeaderboard());
    bindBtn('btn-go-poster', () => this._exportSoloPoster());
    bindBtn('btn-career', () => this.openCareerModal());
    bindBtn('btn-career-close', () => this.closeCareerModal());

    const hudStrip = document.getElementById('hud-strip');
    if (hudStrip) {
      this._listen(hudStrip, 'click', (e) => {
        if (e?.detail > 0) hudStrip.blur?.();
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
        if (e?.detail > 0) lbToggle.blur?.();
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
    const goStats = document.getElementById('go-stats');
    if (goStats) {
      this._listen(goStats, 'toggle', () => {
        if (goStats.open) {
          goStats.scrollIntoView?.({
            behavior: this.hud?.reducedMotion ? 'auto' : 'smooth',
            block: 'nearest',
          });
        }
      });
    }
    this._listen(document, 'visibilitychange', () => {
      if (document.hidden) {
        this.sound.pauseForHidden?.();
      } else {
        this.sound.resumeFromHidden?.();
        if (
          this.world.state === 'playing' &&
          this.sound.bgmEnabled &&
          this.sound._bgmWanted &&
          !this.sound.isBGMPlaying?.()
        ) {
          this.sound.startBGM();
        }
      }
    });
    if (typeof window !== 'undefined') {
      this._listen(window, 'pagehide', () => {
        this.sound.stopBGM(0.05);
        this.sound.pauseForHidden?.();
        this.multiplayer.cleanup?.();
      });
    }
  }

  _bindViewportObservers() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let lastVw = window.innerWidth || 0;
    let lastVh = window.innerHeight || 0;
    const onResize = () => {
      this.syncLayoutMode();
      const vw = window.innerWidth || 0;
      const vh = window.innerHeight || 0;
      const dw = Math.abs(vw - lastVw);
      const dh = Math.abs(vh - lastVh);
      lastVw = vw;
      lastVh = vh;
      if (dw > 80 || dh > 140) {
        this.input.resetInputs();
      }
    };
    const onFullscreenResize = () => {
      this.syncLayoutMode();
      lastVw = window.innerWidth || 0;
      lastVh = window.innerHeight || 0;
      window.screenMode?.sync?.();
    };
    this._listen(window, 'screen-block-change', ({ detail }) => {
      this._screenBlocked = detail.blocked;
      this.input.resetInputs();
      this._handleSkillAim(null);
      this.world.setCameraPeek?.(null);
      if (this.practice) {
        if (detail.blocked) this.practice.suspend();
      } else if (this.multiplayer.active) {
        this.multiplayer.setViewportBlocked(detail.blocked);
      } else if (detail.blocked && this.world.state === 'playing') {
        this.togglePause();
      }
      this._syncScreenAwake();
      if (!detail.blocked) onResize();
    });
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
      // Takeover, fullscreen and system insets can all change the HUD
      // without resizing the viewport. Include its safe-area padding.
      for (const element of document.querySelectorAll('.top-bar, #minimap-space, #hud-strip, #practice, .top-actions, .dock-space, .battle-dock, #hud-kill-feed, #btn-portal')) {
        this._resizeObserver.observe(element, { box: 'border-box' });
      }
    }
  }

  isCssLandscapeRotated() {
    return false;
  }

  syncLayoutMode() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    const isTouch =
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
      Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
    this._isTouchDevice = Boolean(isTouch);
    if (!this._cameraModeUserSet && this.world?.setCameraMode) {
      this.world.setCameraMode(isTouch ? TOUCH_DEFAULT_CAMERA_MODE : DEFAULT_CAMERA_MODE);
    }
    const isMobileTwin = isTouch && Math.min(vw, vh) <= 900;

    document.documentElement.classList.toggle('mobile-landscape', isMobileTwin);
    document.documentElement.classList.remove('auto-landscape');
    if (this.input?.joyGuideCenter) {
      this.input.joyGuideCenter.textContent = isTouch ? '360°' : 'WASD';
    }
    this.syncToolbarUI?.();
    this.fitCanvasFrame();
  }

  fitCanvasFrame() {
    this.renderer.syncDpr();
    this.updateTopBarClearance();
  }

  updateTopBarClearance() {
    if (typeof document === 'undefined') return this._topBarClearance;
    const logicalH = this.renderer?.logicalH || 900;
    if (this.world) {
      this.world._viewLogicalW = this.renderer?.logicalW || 1600;
      this.world._viewLogicalH = logicalH;
    }
    const shell = document.querySelector('.app-shell');
    const bar = document.querySelector('.top-bar');
    if (!shell || !bar) {
      this._topBarClearance = 124;
      return this._topBarClearance;
    }
    // Sample the live HUD when the layout changes, never per actor or frame.
    const rect = shell.getBoundingClientRect();
    const sx = (this.renderer?.logicalW || 1600) / Math.max(1, rect.width);
    const sy = logicalH / Math.max(1, rect.height);
    const box = element => {
      const b = element?.getBoundingClientRect();
      if (!b?.width || !b.height) return null;
      return { x: (b.left - rect.left) * sx, y: (b.top - rect.top) * sy, w: b.width * sx, h: b.height * sy };
    };
    const map = box(bar.querySelector('#minimap-space'));
    const score = box(bar.querySelector(this.practice ? '#practice' : '#hud-strip'));
    const notice = score && {
      x: score.x, y: score.y + score.h, h: 22 * sy,
      w: Math.max(score.w, Math.min(234, rect.width * .32) * sx),
    };
    const bounds = [score, box(bar.querySelector('.top-actions')), box(shell.querySelector('.battle-dock')),
      box(shell.querySelector('#btn-portal')), box(this.hud?.elKillFeed),
      ...Array.from(shell.querySelectorAll('.skill-pad'), box)].filter(Boolean);
    const stick = box(shell.querySelector('#joy-idle-guide'));
    this._hudLayout = { map, notice, bounds, stick, cancel: box(this.input?.cancelZone) };
    this._topBarClearance = Math.round(notice?.y || 124);
    return this._topBarClearance;
  }

  getTopBarClearance() {
    return this._topBarClearance;
  }

  _closeOpenPopovers() {
    if (this.practice) {
      if (this.practice.drag) this.practice.endPlacement(false);
      else this.practice.close();
      return true;
    }
    let closed = false;
    if (typeof document !== 'undefined') {
      const guideEl = document.getElementById('controls-guide');
      if (guideEl?.open) {
        guideEl.close?.();
        closed = true;
      }
      const settingsEl = document.getElementById('arena-settings');
      if (settingsEl?.open) {
        settingsEl.open = false;
        closed = true;
      }
      const careerEl = document.getElementById('overlay-career');
      if (careerEl?.classList?.contains('visible')) {
        this.closeCareerModal();
        closed = true;
      }
    }
    if (this.hud?.leaderboardExpanded) {
      this.toggleLeaderboard(false);
      closed = true;
    }
    return closed;
  }

  _needsLeaveConfirm() {
    return Boolean(
      !this.multiplayer?.active &&
      (this.world.state === 'playing' || this.world.state === 'paused') &&
      (this.world.simTime || 0) >= 8
    );
  }

  _clearConfirm(key = null) {
    if (!this._confirmState) this._confirmState = new Map();
    const keys = key ? [key] : [...this._confirmState.keys()];
    for (const k of keys) {
      const st = this._confirmState.get(k);
      if (!st) continue;
      clearTimeout(st.timer);
      if (st.el) {
        st.el.classList?.remove?.('is-confirming');
        if (st.origLabel !== undefined) {
          const span = st.el.querySelector?.('.btn-label');
          if (span) span.textContent = st.origLabel;
          else st.el.textContent = st.origLabel;
        }
      }
      this._confirmState.delete(k);
    }
  }

  _armConfirm(key, el, confirmLabel, onConfirm) {
    if (!this._confirmState) this._confirmState = new Map();
    if (this._confirmState.has(key)) {
      this._clearConfirm(key);
      onConfirm();
      return;
    }
    const span = el?.querySelector?.('.btn-label');
    const origLabel = span ? span.textContent : el?.textContent;
    if (el) {
      el.classList?.add?.('is-confirming');
      if (span) span.textContent = ` ${confirmLabel}`;
      else el.textContent = confirmLabel;
    }
    const timer = setTimeout(() => this._clearConfirm(key), 3200);
    this._confirmState.set(key, { el, origLabel, timer });
  }

  _requestRestartFromHotkey() {
    if (this.multiplayer?.active) return;
    if (this._needsLeaveConfirm()) {
      if (!this._confirmState) this._confirmState = new Map();
      if (this._confirmState.has('hotkey-restart')) {
        this._clearConfirm('hotkey-restart');
        this.startGame(this.world.aiEnabled);
        return;
      }
      const timer = setTimeout(() => this._clearConfirm('hotkey-restart'), 3200);
      this._confirmState.set('hotkey-restart', { el: null, origLabel: undefined, timer });
      this.world.showBanner?.('再按一次 R 确认重开本局', '#fb7185', 2.4);
      return;
    }
    this.startGame(this.world.aiEnabled);
  }

  _handleAutoPause() {
    if (this._screenBlocked) return;
    if (this.practice) return this.practice.suspend();
    if (this.multiplayer?.active && this.multiplayer.connected && this.multiplayer.match) {
      if (this.multiplayer.match.phase === 'over') return;
      if ((this.multiplayer.players?.length || 0) >= 3) {
        if (this.multiplayer.roomRules?.allowAI === false) return;
        if (this.world.state === 'playing' && !this.multiplayer.match.paused && !this.world.aiEnabled) {
          this._blurAutoAi = true;
          this.setAI(true);
          this.world.showBanner?.('切屏托管 · 操作即可接管', '#38bdf8', 1.8);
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
    this.screenAwake.setWanted(activePlay && !this._screenBlocked && !this.practice?.suspended);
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
    if (this.world.state !== 'playing') return;
    if (manual) {
      this._handleManualTakeover();
    }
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
    if (this.world.state !== 'playing') return;
    if (manual) {
      this._handleManualTakeover();
    }
    const local = this.world.getLocalMech();
    if (local && Number.isFinite(angle)) {
      local.targetAngle = angle;
    }
  }

  requestSkill(slot = 2, aimAngle = null) {
    if (this.world.state !== 'playing') return false;
    const validAim = Number.isFinite(aimAngle) ? aimAngle : null;
    if (this.practice) return this.practice.cast(slot, validAim);
    if (this.multiplayer.active && this.multiplayer.connected && !this.multiplayer.host) {
      this.multiplayer.triggerSkill(slot, validAim);
      this.vibrate(10);
      this.hud.syncSkillPads(this.world);
      return true;
    }
    const local = this.world.getLocalMech();
    const ok = this.world.requestSkill(local, slot, validAim);
    if (ok) this.vibrate(10);
    this.hud.syncSkillPads(this.world);
    return ok;
  }

  requestPortal() {
    const world = this.world;
    if (world.state !== 'playing' || this._screenBlocked || world._camPeek?.active ||
        this.practice?.drag || this.renderer._skillAim) return false;
    const local = world.getLocalMech();
    const entry = portalAt(world, local);
    if (!canTravel(local, entry)) return false;
    this._handleManualTakeover();
    if (this.multiplayer.active && !this.multiplayer.host) {
      return this.multiplayer.triggerPortal(entry.id);
    }
    const ok = world.requestPortal(local, entry.id);
    if (ok) {
      this.practice?.resume(entry.cd + .25);
      this.hud.syncSkillPads(world);
    }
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
    const local = this.world.getLocalMech();
    if (this.practice) {
      local.recoverCd = 0;
      this.practice.resume();
    }
    const ok = this.world.requestRecover(local);
    if (ok) this.vibrate(12);
    this.hud.syncSkillPads(this.world);
    return ok;
  }

  setAttackHold(held, aimAngle = null) {
    const on = Boolean(held);
    const validAim = Number.isFinite(aimAngle) ? aimAngle : null;
    this._basicAim = on ? validAim : null;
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

  _syncAssist() {
    const tip = document.getElementById('pause-tip');
    if (tip) tip.textContent = this.soloAssist
      ? '点「跟队」或按住普攻自动前进。三个招式由你出手。'
      : '辅助已关闭。开启后，移动时会自动攻击，长按普攻能带路。';
    for (const id of ['solo-assist', 'pause-assist']) {
      const btn = document.getElementById(id);
      if (!btn) continue;
      btn.textContent = this.soloAssist ? '辅助开' : '辅助关';
      btn.setAttribute('aria-pressed', String(this.soloAssist));
    }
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
    this._syncAssist();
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
      waitForInput: true,
      name: '我',
    });
    this._clearConfirm();
    this.world.usedAIThisRun = Boolean(aiEnabled);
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
    this.world.aiEnabled = next;
    const local = this.world.getLocalMech?.();
    if (local) {
      if (local.aiAuto !== next) clearGuidance(local);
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
    // During takeover the command itself displays the new stance.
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
    this._cameraModeUserSet = true;
    const nextId = this.world.cycleCameraMode?.() || DEFAULT_CAMERA_MODE;
    this.syncToolbarUI();
    this._savePreferences();
    if (this.world.state === 'playing') {
      const cfg = CAMERA_VIEW_MODES.find((m) => m.id === nextId);
      this.world.showBanner?.(`视野 · ${cfg?.label || nextId}`, '#38bdf8', 1.4);
    }
    return nextId;
  }

  _handleSkillAim(aim) {
    const pilot = this.world.getLocalMech();
    if (pilot) pilot.aimingSkill = Boolean(aim);
    this.renderer.setSkillAim?.(aim);
    if (!this.world?.setCameraSkillAim) return;
    if (aim && Number.isInteger(aim.slot)) {
      const spec = getSkillAimSpec(this.world.getLocalMech(), aim.slot, this.world);
      this.world.setCameraSkillAim({
        ...aim,
        range: spec?.range || 320,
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
    if (pilot) pilot.aimingAttack = Boolean(act.attacking);
    this._touchAiming = act.aimingSlot >= 0;
    shell.classList.toggle('touch-aiming', this._touchAiming);
    shell.classList.toggle('touch-attacking', Boolean(act.attacking));
    shell.classList.toggle('touch-peeking', Boolean(act.peeking));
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
    const expanded = this.hud.toggleLeaderboard(this.world, force);
    if (typeof document !== 'undefined') {
      const strip = document.getElementById('hud-strip');
      strip?.setAttribute('aria-expanded', String(expanded));
      if (expanded) document.getElementById('btn-lb-toggle')?.focus?.({ preventScroll: true });
      else if (document.activeElement?.id === 'btn-lb-toggle') strip?.focus?.({ preventScroll: true });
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

  _handleSoloGameOver() {
    this.input.resetInputs();
    this._handleSkillAim(null);
    this.world.setCameraPeek?.(null);
    this.sound.stopBGM(0.15);
    this.syncPauseUI();
    const local = this.world.getLocalMech();
    const kills = local?.kills || 0;
    let isNewBest = false;
    if (kills > this.bestKills) {
      this.bestKills = kills;
      isNewBest = true;
      writeStorageItem(STORAGE_KEYS.bestKills, String(this.bestKills));
    }

    const win = Boolean(this.world.gameoverVictory);
    const entries = this.world.getLeaderboardEntries?.() || [];
    const selfEntry = entries.find((e) => e.isSelf);
    const isMvp = Boolean(selfEntry && selfEntry.mvpBadge === 'MVP');

    const localPeakLen = Math.max(5, local?.maxLen || 5, local ? getMechLength(local) : 5);
    const recordRes = this.career.recordMatch({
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

    this.hud.showGameOver(this.world, this.bestKills, isNewBest);
    this.hud.renderAwards('go-awards', recordRes?.newlyUnlocked);
    this.hud.syncHUD(this.world, { multiplayerActive: false, bestKills: this.bestKills });
    this.hud.syncSkillPads(this.world);
    this.hud.syncLeaderboard(this.world, true);
  }

  _recordMultiplayerCareer(m) {
    if (!m) return;
    const local = this.world.getLocalMech?.();
    const summaryPlayers = Array.isArray(m.summary?.players) ? m.summary.players : [];
    const meSummary = summaryPlayers.find((p) => p.id === this.multiplayer.localId);
    const myTeam = meSummary?.team ?? local?.team ?? this.soloTeam;
    const win =
      m.winnerTeam === 0 || m.winnerTeam === 1
        ? myTeam === m.winnerTeam
        : Boolean(m.winner === this.multiplayer.localId);
    const isMvp = m.summary?.mvpId != null && m.summary.mvpId === this.multiplayer.localId;

    const recordRes = this.career.recordMatch({
      heroIdx: meSummary?.heroIdx ?? meSummary?.color ?? local?.heroIdx ?? this.soloHeroIdx,
      win,
      kills: meSummary?.kills ?? local?.kills ?? 0,
      deaths: meSummary?.deaths ?? local?.deaths ?? 0,
      assists: meSummary?.assists ?? local?.assists ?? 0,
      damageDealt: meSummary?.damageDealt ?? local?.damageDealt ?? 0,
      healingDone: meSummary?.healingDone ?? local?.healingDone ?? 0,
      maxCombo: Math.max(meSummary?.maxCombo || 0, this.world.maxCombo || 0),
      maxLen: Math.max(5, meSummary?.maxLen ?? meSummary?.length ?? local?.maxLen ?? (local ? getMechLength(local) : 5)),
      isMultiplayer: true,
      usedAI: Boolean(this.world.usedAIThisRun || this.world.aiEnabled),
      isMvp,
    });
    this.hud.renderAwards('duel-awards', recordRes?.newlyUnlocked);
  }

  _exportSoloPoster() {
    exportSoloBattlePoster(this.world, this.soloHeroIdx, this.soloTeam);
  }

  _exportMultiplayerPoster(matchArg = null) {
    exportMultiplayerBattlePoster(this.world, this.multiplayer, this.soloHeroIdx, this.soloTeam, matchArg);
  }

  openCareerModal() {
    openCareerModal(this.career, idx => {
      this.closeCareerModal();
      this.selectHero(idx);
      this.lobby.setActiveSkillSlot(0);
      document.querySelector('.hero-card.selected')?.focus({ preventScroll: true });
    });
  }

  closeCareerModal() {
    closeCareerModal();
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
        this.hud.pushKillFeed?.(kf, this.world.getLocalMech()?.team);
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
    if (this._screenBlocked) {
      // A ready player can rotate while the room is entering countdown.
      // Keep transport clocks alive, with gameplay and inputs suspended.
      const net = this.multiplayer;
      if (net.active && net.connected && net.match) {
        net.setViewportBlocked(true);
        net.update(dt, this.fps);
        this.world.drainEvents();
      }
      return;
    }
    this.renderer.recordFrameTime(dt);
    if (this.world.state === 'playing' && !this.world.aiEnabled) {
      this.input.applyHeldKeys(false);
      this.input.updateCursorAim?.();
    }
    if (this.practice) {
      this.practice.tick(dt);
      return;
    }

    if (this.multiplayer.active && this.multiplayer.connected && this.multiplayer.match) {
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
      touchAiming: this._touchAiming,
      multiplayer: this.multiplayer.getCanvasOverlayState(),
      showThumbAlerts: this.world.cameraMode !== 'standard' || Boolean(this._isTouchDevice),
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
