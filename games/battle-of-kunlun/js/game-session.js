import { bindPlaySettings } from './ui/play-settings.js';
import { personalFeats } from './core/field-feats.js';
import { bindKeyLayout } from './ui/key-layout.js';
import { LESSON_KEYS } from './engine/lesson-steps.js';
import { bindLessonLibrary } from './ui/lesson-library.js';
import { bindPreparation } from './ui/preparation.js';
import {
  AI_STANCES,
  CAMERA_VIEW_MODES,
  HERO_ROSTER,
  SOLO_LEVELS,
  SPEED_LEVELS,
  STORAGE_KEYS,
  TEAM_BLUE,
} from './core/constants.js';
import { getMechLength } from './core/roster.js';
import { loadPlayerProfile } from './platform/profile-store.js';
import { closeDialog, openDialog } from '../../../shared/app-kit.js';
import { readStorageItem, writeStorageItem } from './platform/storage.js';
import {
  closeCareerModal,
  exportMultiplayerBattlePoster,
  exportSoloBattlePoster,
  openCareerModal,
} from './ui/career-modal.js';
import { loadActivities } from './platform/load-activities.js';

export function loadBestKills() {
  try {
    const val = Number.parseInt(readStorageItem(STORAGE_KEYS.bestKills) || '0', 10);
    return Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

export function loadAppPreferencesAndProfile(app) {
  if (typeof window !== 'undefined' && window.innerWidth >= 1024 && !hasTouch()) {
    app.preferences.cameraMode = 'standard';
  }
  try {
    const raw = readStorageItem(STORAGE_KEYS.prefs);
    if (raw) {
      const prefs = JSON.parse(raw);
      if (Object.hasOwn(SOLO_LEVELS, prefs.difficulty)) app.difficulty = prefs.difficulty;
      if (typeof prefs.soloAssist === 'boolean') app.soloAssist = prefs.soloAssist;
      if (typeof prefs.speedIdx === 'number' && prefs.speedIdx >= 0 && prefs.speedIdx < SPEED_LEVELS.length) {
        app.preferences.speedIdx = prefs.speedIdx;
      }
      for (const key of ['soundEnabled', 'bgmEnabled', 'leftHand', 'highContrast']) {
        if (typeof prefs[key] === 'boolean') app.preferences[key] = prefs[key];
      }
      for (const key of ['sfxVolume', 'musicVolume']) {
        if (Number.isFinite(prefs[key]) && prefs[key] >= 0 && prefs[key] <= 1) app.preferences[key] = prefs[key];
      }
      if (typeof prefs.aiStance === 'string' && AI_STANCES.includes(prefs.aiStance)) {
        app.preferences.aiStance = prefs.aiStance;
      }
      if (typeof prefs.clickMove === 'boolean') app.clickMove = prefs.clickMove;
      app.mouseKeys = app.clickMove && prefs.mouseKeys === true;
      if (typeof prefs.cameraMode === 'string' && CAMERA_VIEW_MODES.some((m) => m.id === prefs.cameraMode)) {
        app.preferences.cameraMode = prefs.cameraMode;
      }
    }
  } catch {}

  const prof = loadPlayerProfile();
  if (prof.heroIdx !== null) {
    app.soloHeroIdx = prof.heroIdx;
  }
  app.soloCoreMod = prof.coreMod;
}

export function saveAppPreferences(app) {
  const { world, sound, preferences } = app;
  if (world) Object.assign(preferences, {
    speedIdx: world.speedIdx,
    aiStance: world.aiStance,
    cameraMode: world.cameraMode,
  });
  if (sound) Object.assign(preferences, { soundEnabled: sound.enabled, bgmEnabled: sound.bgmEnabled });
  writeStorageItem(STORAGE_KEYS.prefs, JSON.stringify({
    ...preferences,
    soloAssist: app.soloAssist,
    difficulty: app.difficulty,
    clickMove: app.clickMove,
    mouseKeys: !!app.mouseKeys,
  }));
}

// Opening a shared lesson is not a sound-unlocking user gesture.
export async function openAppPractice(app, scene, campKind, lessonMode, reviewHero, subject) {
  const initial = app.world;
  const state = app.state;
  const review = state === 'gameover' && Number.isInteger(reviewHero);
  if (app._screenBlocked || app.practice || (!review && state !== 'menu') || app.multiplayer?.active) return;
  const [features, ready] = await Promise.all([loadActivities(), app.ensureBattle()]);
  // A player may start a match, leave the results or rotate during a cold import.
  if (!features || !ready || app._destroyed || app._screenBlocked || app.practice || app.multiplayer?.active ||
      (initial && app.world !== initial) || app.state !== state || document.querySelector('dialog[open]')) return;
  app.practice = new features.TrainingGround(app);
  const actor = Number.isInteger(reviewHero) && HERO_ROSTER[reviewHero] ? reviewHero : app.soloHeroIdx;
  app.practice.open(actor, TEAM_BLUE, app.soloCoreMod, app.lobby.activeSkillSlot, scene, campKind, lessonMode, subject);
}

export function bindToolbarAndOverlayButtons(app) {
  const bindBtn = (id, fn) => {
    const el = document.getElementById(id);
    if (!el) return;
    app._listen(el, 'click', (e) => {
      if (e?.detail > 0) el.blur?.();
      fn();
    });
  };

  // A drag or another finger on the stick can suppress the synthetic click.
  // Commit once on release inside the same control. Keep normal click for
  // mouse, keyboard and assistive activation.
  const bindReleaseButton = (id, fn, enabled) => {
    bindBtn(id, fn);
    const button = document.getElementById(id);
    app._listen(button, 'touchend', e => {
      if (!enabled() || !e.cancelable || e.changedTouches.length !== 1) return;
      e.preventDefault();
      const touch = e.changedTouches[0];
      if (button.contains(document.elementFromPoint(touch.clientX, touch.clientY))) button.click();
    }, { passive: false });
  };
  const bindPracticeButton = (id, fn) => bindReleaseButton(id, fn, () => app.practice);

  const startPractice = (scene, campKind, lessonMode, subject) => {
    app.unlockAudio();
    openAppPractice(app, scene, campKind, lessonMode, undefined, subject);
  };
  bindBtn('try-skill', startPractice);
  bindPreparation(app, bindBtn, startPractice);
  bindBtn('learn-skill', () => {
    const slot = app.lobby.activeSkillSlot;
    startPractice('combo', undefined, 'watch', slot === 'aa' ? 'J' : LESSON_KEYS[slot + 1]);
  });
  bindBtn('learn-trait', () => startPractice('combo', undefined, 'watch', 'trait'));
  const showLibrary = bindLessonLibrary(app, subject => startPractice('combo', undefined, 'watch', subject));
  bindPracticeButton('lesson-change', showLibrary);
  bindBtn('learn-combo', showLibrary);
  bindPracticeButton('combo-show', () => app.practice?.showDemo());
  bindPracticeButton('combo-follow', () => app.practice?.startLesson('follow'));
  const guide = document.getElementById('controls-guide');
  app._listen(guide, 'click', async (e) => {
    const tour = e.target.closest('[data-tour]');
    if (tour) {
      const { tour: scene, actor } = tour.dataset;
      const demo = scene === 'combo';
      const panel = tour.closest('[role=tabpanel]');
      const scroll = panel.scrollTop;
      closeDialog(guide);
      app.unlockAudio();
      await openAppPractice(app, scene, undefined, demo ? 'watch' : undefined, Number(actor), demo ? 'trait' : undefined);
      if (app.practice) app.practice.resumeGuide = () => {
        openDialog(guide);
        panel.scrollTop = scroll;
        tour.focus({ preventScroll: true });
      };
      return;
    }
    const button = e.target.closest('[data-trial]');
    if (!button) return;
    closeDialog(guide);
    startPractice(button.dataset.trial, button.dataset.camp, button.dataset.lesson);
  });
  bindBtn('btn-recall', () => app.requestRecall());
  bindBtn('btn-portal', () => app.requestPortal());
  bindPracticeButton('practice-camera', () => app.cycleCameraMode());
  bindPracticeButton('practice-reset', () => app.practice?.reset());
  bindPracticeButton('practice-tide', () => app.practice?.changeTide());
  bindPracticeButton('practice-scene', () => app.practice?.switchScene());
  bindPracticeButton('practice-close', () => app.practice?.close());
  bindBtn('btn-start', () => app.startGame(false));
  bindBtn('solo-assist', () => app._toggleAssist());
  bindBtn('pause-assist', () => app._toggleAssist());
  bindBtn('assist-hint', () => {
    app.input?.cancelWalk?.();
    if (app.world.toggleFollow()) app.hud.syncHUD(app.world, { multiplayerActive: false, bestKills: app.bestKills });
  });
  bindBtn('pause-menu', () => {
    if (app.multiplayer?.active) return;
    const btn = document.getElementById('pause-menu');
    if (app._needsLeaveConfirm() && btn) {
      app._armConfirm('pause-menu', btn, '确认退出？', () => app.returnToMenu(false));
      return;
    }
    app.returnToMenu(false);
  });
  bindBtn('stop-rejoin', () => {
    if (!app.multiplayer?.recovery?.pending) return;
    app._armConfirm('stop-rejoin', document.getElementById('stop-rejoin'), '确认离开？', () => {
      if (app.multiplayer.recovery.pending) app.multiplayer.leave();
    });
  });
  bindBtn('btn-resume', () => app.togglePause());
  bindBtn('btn-play-again', () => app.startGame(app.theater.replay));
  bindBtn('btn-back-menu', () => app.returnToMenu(false));
  bindBtn('btn-pause', () => app.togglePause());
  bindBtn('btn-restart', () => {
    if (app.multiplayer?.active) return;
    const btn = document.getElementById('btn-restart');
    if (app._needsLeaveConfirm() && btn) {
      app._armConfirm('btn-restart', btn, '确认重开？', () => app.startGame(app.theater.replay));
      return;
    }
    app.startGame(app.theater.replay);
  });
  bindBtn('btn-sound', () => app.toggleSound());
  bindBtn('btn-bgm', () => app.toggleBGM());
  bindPracticeButton('btn-lobby-sound', () => app.toggleSound());
  bindBtn('btn-lobby-bgm', () => app.toggleBGM());
  bindReleaseButton('btn-ai', () => app.toggleAI(), () => app.theater?.canReturn);
  bindBtn('btn-ai-stance', () => app.cycleAiStance());
  bindBtn('btn-ai-takeover', () => {
    if (app.world.aiEnabled) app.toggleAI();
  });
  bindBtn('btn-speed', () => app.cycleSpeed());
  bindBtn('btn-cam-mode', () => app.cycleCameraMode());
  bindKeyLayout(app, bindBtn);
  bindPlaySettings(app, bindBtn);
  bindBtn('btn-lb-open', () => app.toggleLeaderboard());
  bindBtn('btn-go-poster', () => app._exportSoloPoster());
  bindBtn('btn-career', () => app.openCareerModal());
  bindBtn('btn-career-close', () => app.closeCareerModal());

  const hudStrip = document.getElementById('hud-strip');
  if (hudStrip) {
    app._listen(hudStrip, 'click', (e) => {
      if (e?.detail > 0) hudStrip.blur?.();
      app.toggleLeaderboard();
    });
    app._listen(hudStrip, 'keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        app.toggleLeaderboard();
      }
    });
  }

  bindBtn('btn-lb-map', () => app.hud.showTacticalMap(!app.hud.elLeaderboard.classList.contains('show-map')));

  const lbToggle = document.getElementById('btn-lb-toggle');
  if (lbToggle) {
    app._listen(lbToggle, 'click', (e) => {
      e.stopPropagation();
      if (e?.detail > 0) lbToggle.blur?.();
      app.toggleLeaderboard(false);
    });
  }

  const lbModal = document.getElementById('arena-leaderboard');
  if (lbModal) {
    app._listen(lbModal, 'click', (e) => {
      if (e.target === lbModal) app.toggleLeaderboard(false);
    });
  }

  const careerModal = document.getElementById('overlay-career');
  if (careerModal) {
    app._listen(careerModal, 'click', (e) => {
      if (e.target === careerModal) app.closeCareerModal();
    });
  }
  const goStats = document.getElementById('go-stats');
  if (goStats) {
    app._listen(goStats, 'toggle', () => {
      if (goStats.open) {
        goStats.scrollIntoView?.({
          behavior: app.hud?.reducedMotion ? 'auto' : 'smooth',
          block: 'nearest',
        });
      }
    });
  }
  app._listen(document, 'visibilitychange', () => {
    if (document.hidden) {
      app.theater?.stopView();
      app.sound?.pauseForHidden?.();
    } else {
      app.sound?.resumeFromHidden?.();
      if (
        app.world?.state === 'playing' &&
        app.sound.bgmEnabled &&
        app.sound._bgmWanted &&
        !app.sound.isBGMPlaying?.()
      ) {
        app.sound.startBGM();
      }
    }
  });
  if (typeof window !== 'undefined') {
    app._listen(window, 'pagehide', () => {
      app.sound?.stopBGM(0.05);
      app.sound?.pauseForHidden?.();
      app.multiplayer?.cleanup?.(true);
    });
  }
}

export function bindViewportObservers(app) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  let lastVw = window.innerWidth || 0;
  let lastVh = window.innerHeight || 0;
  const onResize = () => {
    app.syncLayoutMode();
    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    const dw = Math.abs(vw - lastVw);
    const dh = Math.abs(vh - lastVh);
    lastVw = vw;
    lastVh = vh;
    if (dw > 80 || dh > 140) {
      app.input?.resetInputs();
    }
  };
  const onFullscreenResize = () => {
    app.syncLayoutMode();
    lastVw = window.innerWidth || 0;
    lastVh = window.innerHeight || 0;
    window.screenMode?.sync?.();
  };
  app._listen(window, 'screen-block-change', ({ detail }) => {
    app._screenBlocked = detail.blocked;
    if (detail.blocked) {
      app.theater?.stopView();
      app.theater?.setCountdown(0);
    }
    if (!app.world) {
      if (!detail.blocked) onResize();
      return;
    }
    app.input.resetInputs();
    app._handleSkillAim(null);
    app.world.setCameraPeek?.(null);
    if (app.practice) {
      if (detail.blocked) {
        app.practice.atlas?.close();
        app.practice.suspend();
      }
    } else if (app.multiplayer?.active) {
      app.multiplayer.setViewportBlocked(detail.blocked);
    } else if (detail.blocked && app.world.state === 'playing') {
      app.togglePause();
    }
    app._syncScreenAwake();
    if (!detail.blocked) onResize();
  });
  app._listen(window, 'resize', onResize);
  app._listen(window, 'orientationchange', () => setTimeout(onResize, 60));
  app._listen(document, 'fullscreenchange', () => setTimeout(onFullscreenResize, 60));
  app._listen(document, 'webkitfullscreenchange', () => setTimeout(onFullscreenResize, 60));

  const canvasSlot = document.getElementById('canvas-slot');
  const gameLayout = document.getElementById('game-layout');
  if (typeof ResizeObserver !== 'undefined' && canvasSlot) {
    app._resizeObserver = new ResizeObserver(() => app.fitCanvasFrame());
    app._resizeObserver.observe(canvasSlot);
    if (gameLayout) app._resizeObserver.observe(gameLayout);
    for (const element of document.querySelectorAll('.top-bar, #minimap-space, #hud-strip, #practice, .top-actions, .pilot-actions, .battle-dock, .mobile-right, #hud-kill-feed, #btn-portal, #btn-recall')) {
      app._resizeObserver.observe(element, { box: 'border-box' });
    }
  }
}

function hasTouch() {
  return (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
    Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
}

export function syncAppLayoutMode(app) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const vw = window.innerWidth || 0;
  const vh = window.innerHeight || 0;
  const isTouch = hasTouch();
  app._isTouchDevice = Boolean(isTouch);
  const isMobileTwin = isTouch && Math.min(vw, vh) <= 900;

  document.documentElement.classList.toggle('mobile-landscape', isMobileTwin);
  document.documentElement.classList.remove('auto-landscape');
  if (app.input?.joyGuideCenter) {
    app.input.joyGuideCenter.textContent = isTouch ? '360°' : app.mouseKeys ? '右键' : 'WASD';
  }
  app.syncToolbarUI?.();
  app.fitCanvasFrame();
}

export function measureTopBarClearance(app) {
  if (typeof document === 'undefined') return app._topBarClearance;
  const logicalH = app.renderer?.logicalH || 900;
  if (app.world) {
    app.world._viewLogicalW = app.renderer?.logicalW || 1600;
    app.world._viewLogicalH = logicalH;
  }
  const shell = document.querySelector('.app-shell');
  const bar = document.querySelector('.top-bar');
  if (!shell || !bar) {
    app._topBarClearance = 124;
    return app._topBarClearance;
  }
  const rect = shell.getBoundingClientRect();
  const sx = (app.renderer?.logicalW || 1600) / Math.max(1, rect.width);
  const sy = logicalH / Math.max(1, rect.height);
  const box = (element) => {
    const b = element?.getBoundingClientRect();
    if (!b?.width || !b.height) return null;
    return { x: (b.left - rect.left) * sx, y: (b.top - rect.top) * sy, w: b.width * sx, h: b.height * sy };
  };
  const map = box(bar.querySelector('#minimap-space'));
  const score = box(bar.querySelector(app.practice ? '#practice' : '#hud-strip'));
  if (app.hud) app.hud.objectiveVisible = Boolean(box(app.hud.elGoal?.parentElement));
  const dock = box(bar.querySelector('.battle-dock'));
  const status = dock && map && { ...dock, top: map.y, right: app.preferences?.leftHand };
  const feed = box(app.hud?.elKillFeed);
  const noticeWidth = Math.min(198, Math.max(118, rect.width * .21)) * sx;
  const notice = map && score && {
    x: app.preferences?.leftHand ? Math.min(map.x, score.x) - 4 * sx - noticeWidth
      : Math.max(map.x + map.w, score.x + score.w) + 4 * sx,
    y: map.y, h: 22 * sy, w: noticeWidth,
  };
  const pads = Array.from(shell.querySelectorAll('.skill-pad'), box).filter(Boolean);
  const toolbar = box(bar.querySelector('.top-actions'));
  const buttons = box(bar.querySelector('.pilot-actions'));
  const speaker = app.practice && box(app.practice.speaker);
  const bounds = [score, toolbar, dock, buttons, speaker,
    box(shell.querySelector('#btn-portal')), box(shell.querySelector('#btn-recall')), feed,
    ...pads].filter(Boolean);
  const stick = box(shell.querySelector('#joy-idle-guide'));
  // Reserve both ends of a long horizontal aim. Measure only on a
  // layout change so the camera never reads DOM rectangles in a frame.
  if (app.world && map && score) {
    const width = app.world._viewLogicalW;
    let left = 0, right = width;
    for (const control of [map, score, stick, toolbar, buttons, ...pads]) {
      if (!control) continue;
      if (control.x + control.w / 2 < width / 2) left = Math.max(left, control.x + control.w);
      else right = Math.min(right, control.x);
    }
    const inset = Math.min(22 * sx, width * .036);
    // A coached rival can land right next to the lesson card. Reserve
    // its nameplate here so the card never pushes the label off the beast.
    const hand = app.preferences?.leftHand;
    const coachInset = app.practice?.lesson ? Math.min(38 * sx, width * .067) : inset;
    app.world._aimWindow = {
      left: Math.min(hand ? .43 : .35, (left + (hand ? inset : coachInset)) / width),
      right: Math.max(hand ? .65 : .57, (right - (hand ? coachInset : inset)) / width),
    };
  }
  app._hudLayout = {
    map, notice, status, bounds, stick, pads, cancel: box(app.input?.cancelZone),
    stickArea: box(app.input?.joyPad), movingStick: box(app.input?.joyBase),
  };
  app._topBarClearance = Math.round(notice?.y || 124);
  return app._topBarClearance;
}

export function closeAppPopovers(app) {
  if (app.practice) {
    if (app.practice.drag) app.practice.endPlacement(false);
    else app.practice.close();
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
      app.closeCareerModal();
      closed = true;
    }
  }
  if (app.hud?.leaderboardExpanded) {
    app.toggleLeaderboard(false);
    closed = true;
  }
  return closed;
}

export function needsAppLeaveConfirm(app) {
  return Boolean(
    !app.multiplayer?.active &&
    (app.world.state === 'playing' || app.world.state === 'paused') &&
    (app.world.simTime || 0) >= 8
  );
}

export function clearAppConfirm(app, key = null) {
  if (!app._confirmState) app._confirmState = new Map();
  const keys = key ? [key] : [...app._confirmState.keys()];
  for (const k of keys) {
    const st = app._confirmState.get(k);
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
    app._confirmState.delete(k);
  }
}

export function armAppConfirm(app, key, el, confirmLabel, onConfirm) {
  if (!app._confirmState) app._confirmState = new Map();
  if (app._confirmState.has(key)) {
    clearAppConfirm(app, key);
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
  const timer = setTimeout(() => clearAppConfirm(app, key), 3200);
  app._confirmState.set(key, { el, origLabel, timer });
}

export function requestAppRestartFromHotkey(app) {
  if (app.multiplayer?.active) return;
  if (needsAppLeaveConfirm(app)) {
    if (!app._confirmState) app._confirmState = new Map();
    if (app._confirmState.has('hotkey-restart')) {
      clearAppConfirm(app, 'hotkey-restart');
      app.startGame(app.theater.replay);
      return;
    }
    const timer = setTimeout(() => clearAppConfirm(app, 'hotkey-restart'), 3200);
    app._confirmState.set('hotkey-restart', { el: null, origLabel: undefined, timer });
    app.world.showBanner?.('再按一次 R 确认重开本局', '#fb7185', 2.4);
    return;
  }
  app.startGame(app.theater.replay);
}

export function handleAppAutoPause(app) {
  if (app._screenBlocked) return;
  if (app.practice) return app.practice.suspend();
  if (app.multiplayer?.active && app.multiplayer.connected && app.multiplayer.match) {
    if (app.multiplayer.match.phase === 'over') return;
    if ((app.multiplayer.players?.length || 0) >= 3) {
      if (app.multiplayer.roomRules?.allowAI === false) return;
      if (app.world.state === 'playing' && !app.multiplayer.match.paused && !app.world.aiEnabled) {
        app._blurAutoAi = true;
        app.setAI(true);
        app.world.showBanner?.('切屏托管 · 操作即可接管', '#38bdf8', 1.8);
      }
      return;
    }
    if (!app.multiplayer.match.paused) {
      app.multiplayer.togglePause();
    }
    return;
  }
  if (app.world.state === 'playing') {
    app.togglePause();
  }
}

export function handleSoloGameOverSession(app) {
  app.input.resetInputs();
  app._handleSkillAim(null);
  app.world.setCameraPeek?.(null);
  app.toggleLeaderboard(false);
  app.syncPauseUI();
  const local = app.world.getLocalMech();
  const kills = local?.kills || 0;
  let isNewBest = false;
  // A return to the theater allows changing sides, even at the final gate.
  const countsForCareer = !app.world.soloBlessing && !app.world.cinema && !app.theater.hasReturned;
  if (countsForCareer && kills > app.bestKills) {
    app.bestKills = kills;
    isNewBest = true;
    writeStorageItem(STORAGE_KEYS.bestKills, String(app.bestKills));
  }

  const win = Boolean(app.world.gameoverVictory);
  const entries = app.world.getLeaderboardEntries?.() || [];
  const selfEntry = entries.find((e) => e.isSelf);
  const isMvp = Boolean(selfEntry && selfEntry.mvpBadge === 'MVP');

  const localPeakLen = Math.max(5, local?.maxLen || 5, local ? getMechLength(local) : 5);
  const recordRes = countsForCareer ? app.career.recordMatch({
    heroIdx: local?.heroIdx ?? app.soloHeroIdx,
    fieldFeats: personalFeats(app.world, local),
    win,
    kills,
    deaths: local?.deaths || 0,
    assists: local?.assists || 0,
    damageDealt: local?.damageDealt || 0,
    healingDone: local?.healingDone || 0,
    coreMod: local?.coreMod ?? app.soloCoreMod,
    teamKills: app.world.teamKills?.[local?.team ?? app.soloTeam],
    maxCombo: app.world.maxCombo || 0,
    maxLen: localPeakLen,
    isMultiplayer: false,
    durationSec: app.world.simTime,
    difficulty: app.world.difficulty,
    usedAI: Boolean(app.world.usedAIThisRun || app.world.aiEnabled),
    isMvp,
  }) : null;

  if (recordRes) app.lobby?.refreshMastery?.();
  app.theater.finish(() => {
    app.sound.stopBGM(0.15);
    app.hud.showGameOver(app.world, app.bestKills, isNewBest);
    app.hud.renderAwards('go-awards', recordRes?.newlyUnlocked);
    app.hud.syncHUD(app.world, { multiplayerActive: false, bestKills: app.bestKills });
    app.hud.syncSkillPads(app.world);
    app.hud.syncLeaderboard(app.world, true);
  });
}

export function recordMultiplayerCareerSession(app, m) {
  if (!m) return;
  const local = app.world.getLocalMech?.();
  const summaryPlayers = Array.isArray(m.summary?.players) ? m.summary.players : [];
  const meSummary = summaryPlayers.find((p) => p.id === app.multiplayer.localId);
  const myTeam = meSummary?.team ?? local?.team ?? app.soloTeam;
  const win =
    m.winnerTeam === 0 || m.winnerTeam === 1
      ? myTeam === m.winnerTeam
      : Boolean(m.winner === app.multiplayer.localId);
  const isMvp = m.summary?.mvpId != null && m.summary.mvpId === app.multiplayer.localId;

  const recordRes = app.career.recordMatch({
    heroIdx: meSummary?.heroIdx ?? meSummary?.color ?? local?.heroIdx ?? app.soloHeroIdx,
    fieldFeats: personalFeats(app.world, local),
    win,
    kills: meSummary?.kills ?? local?.kills ?? 0,
    deaths: meSummary?.deaths ?? local?.deaths ?? 0,
    assists: meSummary?.assists ?? local?.assists ?? 0,
    damageDealt: meSummary?.damageDealt ?? local?.damageDealt ?? 0,
    healingDone: meSummary?.healingDone ?? local?.healingDone ?? 0,
    coreMod: meSummary?.coreMod ?? local?.coreMod,
    teamKills: (m.summary?.teamKills ?? app.world.teamKills)?.[myTeam],
    maxCombo: Math.max(meSummary?.maxCombo || 0, app.world.maxCombo || 0),
    maxLen: Math.max(5, meSummary?.maxLen ?? meSummary?.length ?? local?.maxLen ?? (local ? getMechLength(local) : 5)),
    isMultiplayer: true,
    cooperative: app.multiplayer.roomRules?.teamMode === 'coop',
    difficulty: app.multiplayer.roomRules?.difficulty ?? app.world.difficulty,
    durationSec: (m.summary?.duration ?? m.simTime ?? 0) / 1000,
    usedAI: Boolean(app.world.usedAIThisRun || app.world.aiEnabled),
    isMvp,
  });
  app.lobby?.refreshMastery?.();
  app.hud.renderAwards('duel-awards', recordRes?.newlyUnlocked);
}

export function exportAppSoloPoster(app) {
  exportSoloBattlePoster(app.world, app.soloHeroIdx, app.soloTeam, app.preferences?.highContrast);
}

export function exportAppMultiplayerPoster(app, matchArg = null) {
  exportMultiplayerBattlePoster(app.world, app.multiplayer, app.soloHeroIdx, app.soloTeam, matchArg, app.preferences?.highContrast);
}

export function openAppCareerModal(app) {
  openCareerModal(app.career, (idx) => {
    app.closeCareerModal();
    app.selectHero(idx);
    app.lobby.setActiveSkillSlot(0);
    document.querySelector('.hero-card.selected')?.focus({ preventScroll: true });
  });
}

export function closeAppCareerModal() {
  closeCareerModal();
}

export function drainAppWorldAudioAndHaptics(app) {
  const ev = app.world.drainEvents();
  let impact = 0;
  for (const s of ev.soundEvents) {
    if (s.type === 'impact') impact = Math.max(impact, s.arg);
    else app.playSound(s.type, s.arg);
  }
  if (impact) app.playSound('impact', impact);
  for (const pat of ev.vibrateEvents) {
    app.vibrate(pat);
  }
  if (ev.killFeedEvents?.length) {
    for (const kf of ev.killFeedEvents) {
      app.hud.pushKillFeed?.(kf, app.renderer?.camera?.team ?? app.world.getLocalMech()?.team);
    }
  }
  return ev;
}
