import { gameStorage, getDailyStampDateKey, readJson, recordDailyStamp, writeJson } from '../../../shared/game-storage.js';
import { bindMuteToggle, createCanvasGame } from '../../../shared/game-shell.js';
import { celebrate } from '../../../shared/celebrate.js';
/**
 * 《群岛拼图 · ISLAND MOSAIC》前端交互控制器
 * 负责 Canvas 指针点击落子、拖拽平移、滚轮旋转/缩放、双指缩放、自动吸附、
 * 一键建议、无损撤回、原生 Dialog 降级兼容、localStorage 生涯持久化与离线 SW 注册。
 * 100% Node.js 安全可导入；全量使用标准 DOM API 构建视图。
 */

import {
  BIOME_META,
  HexaIsleGame,
  coordKey,
  formatQuestTitle,
  getDailyKey,
} from './engine.js';
import {
  BIOME_STYLE,
  HEX_RADIUS,
  HexaIsleRenderer,
  islandFrame,
  islandPostcard,
  axialToWorld,
  renderTilePreview,
  screenToWorld,
  worldToAxial,
} from './render.js';
import { HexaIsleAudio } from './audio.js';
import { downloadBlob, el, isImeEvent, openDialog, watchReducedMotion } from '../../../shared/app-kit.js';
import { bindSmoothDialogExit, closeDialogSmooth as closeDialogSafely, setupLightDismissFallback } from '../../../shared/dialog.js';

export const STORAGE_KEY = 'hexa_isle_v1';

const ZOOM_MIN = 0.42;
const ZOOM_MAX = 1.75;
const DRAG_THRESHOLD_PX = 7;

export function createDefaultCareer() {
  return {
    bestScore: 0,
    bestTiles: 0,
    bestPerfects: 0,
    bestQuests: 0,
    gamesPlayed: 0,
  };
}

export function loadCareer(storage = gameStorage()) {
  const parsed = readJson(STORAGE_KEY, null, { storage });
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return createDefaultCareer();
  return {
    bestScore: Number.isFinite(parsed.bestScore) ? Math.max(0, Math.floor(parsed.bestScore)) : 0,
    bestTiles: Number.isFinite(parsed.bestTiles) ? Math.max(0, Math.floor(parsed.bestTiles)) : 0,
    bestPerfects: Number.isFinite(parsed.bestPerfects) ? Math.max(0, Math.floor(parsed.bestPerfects)) : 0,
    bestQuests: Number.isFinite(parsed.bestQuests) ? Math.max(0, Math.floor(parsed.bestQuests)) : 0,
    gamesPlayed: Number.isFinite(parsed.gamesPlayed) ? Math.max(0, Math.floor(parsed.gamesPlayed)) : 0,
  };
}

export function saveCareer(career, storage = gameStorage()) {
  return writeJson(STORAGE_KEY, {
    bestScore: Number(career.bestScore) || 0,
    bestTiles: Number(career.bestTiles) || 0,
    bestPerfects: Number(career.bestPerfects) || 0,
    bestQuests: Number(career.bestQuests) || 0,
    gamesPlayed: Number(career.gamesPlayed) || 0,
  }, { storage });
}

export function recordRunResult(career, stats, { countGame = true } = {}) {
  const prev = career || createDefaultCareer();
  const score = Number(stats?.score) || 0;
  const tilesPlaced = Number(stats?.tilesPlaced) || 0;
  const perfectCount = Number(stats?.perfectCount) || 0;
  const questsCompleted = Number(stats?.questsCompleted) || 0;

  const isNewBest = score > (prev.bestScore || 0);
  const next = {
    bestScore: Math.max(prev.bestScore || 0, score),
    bestTiles: Math.max(prev.bestTiles || 0, tilesPlaced),
    bestPerfects: Math.max(prev.bestPerfects || 0, perfectCount),
    bestQuests: Math.max(prev.bestQuests || 0, questsCompleted),
    gamesPlayed: (prev.gamesPlayed || 0) + (countGame ? 1 : 0),
  };

  return { career: next, isNewBest };
}

function summarizeTileBiomes(edges) {
  if (!Array.isArray(edges) || edges.length === 0) return '牌库已空';
  const counts = new Map();
  for (const b of edges) {
    counts.set(b, (counts.get(b) || 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (sorted.length === 1) {
    const meta = BIOME_META[sorted[0][0]];
    return `纯${meta ? meta.name : sorted[0][0]}`;
  }
  return sorted
    .slice(0, 3)
    .map(([b]) => (BIOME_META[b] ? BIOME_META[b].shortName : b))
    .join(' · ');
}

function attachDialogFallbacks(dialog) {
  setupLightDismissFallback(dialog);
  bindSmoothDialogExit(dialog);
}

// ============================================================================
// 主应用控制器
// ============================================================================

export class HexaIsleApp {
  constructor() {
    this.game = new HexaIsleGame();
    this.audio = new HexaIsleAudio();
    this.career = loadCareer();

    this.autoAlign = true;
    this.hoverSlot = null;
    this.pendingSlot = null;
    this.manualOverrideKey = null;
    this.hintMove = null;
    this.focusedQuestId = null;
    this.focusTimer = 0;
    this.hasStartedSession = false;
    this.summaryRecorded = false;
    this.aiEnabled = false;
    this.usedAi = false;
    this._aiTimer = 0;
    this._aiPendingMove = null;

    this.camera = { x: 0, y: 0, zoom: 1.05 };
    this.targetCamera = { x: 0, y: 0, zoom: 1.05 };

    // 指针拖拽与双指缩放状态
    this.activePointers = new Map();
    this.dragState = null;
    this.pinchState = null;

    this._toastTimer = null;
    this._summaryTimer = null;
    this._lastSummary = null;
    this._confirmRestartMode = null;
    this._confirmRestartTimer = null;
    this._rafId = null;
    this._lastFrameTs = 0;
    this._previewDirty = true;
    this._syncMuteBtn = null;
    this._syncMenuMuteBtn = null;

    this.dom = {};
    this.renderer = null;
  }

  init() {
    this._bindDom();
    this.renderer = new HexaIsleRenderer(this.dom.canvas);
    this._bindEvents();
    this._resizeCanvas();
    // A wrapped touch prompt or an expanded quest changes the actual board
    // height independently of the viewport. Hit testing needs its CSS size.
    if (typeof ResizeObserver === 'function') {
      this.boardObserver = new ResizeObserver(() => this._resizeCanvas());
      this.boardObserver.observe(this.dom.stageWrap);
    }

    // 检查 URL 参数 ?mode=daily
    const params = new URLSearchParams(window.location.search);
    const isDailyUrl = params.get('mode') === 'daily';

    this._renderDailyLabel();
    this._renderCareerStrip();

    if (isDailyUrl) {
      this.startNewRun('daily');
    } else {
      // 背后预先渲染经典岛屿，再弹出精致开局卡片
      this.game.start({ mode: 'classic' });
      this.game.consumeEvents();
      this.fitCameraToIsland(true);
      this._syncHud();
      this._showMenuOverlay(true);
    }

    this._startLoop();
  }

  _bindDom() {
    const byId = (id) => document.getElementById(id);
    this.dom = {
      app: byId('hi-app'),
      islandSummary: byId('hi-island-summary'),
      selection: byId('hi-selection'),
      selectionScore: byId('hi-selection-score'),
      confirm: byId('hi-selection-commit'),
      cancel: byId('hi-selection-cancel'),
      stageWrap: byId('hi-stage-wrap'),
      canvas: byId('hi-canvas'),
      modeBadge: byId('hi-mode-badge'),
      aiBadge: byId('hi-ai-badge'),
      scoreVal: byId('hi-score-val'),
      tilesPill: byId('hi-tiles-pill'),
      tilesVal: byId('hi-tiles-val'),
      perfectVal: byId('hi-perfect-val'),
      questsPanel: byId('hi-quests-panel'),
      onboardingTip: byId('hi-onboarding-tip'),
      onboardingText: byId('hi-onboarding-text'),
      aiCoach: byId('hi-ai-coach'),
      aiCoachText: byId('hi-ai-coach-text'),
      takeoverBtn: byId('hi-takeover-btn'),
      toast: byId('hi-toast'),
      toastText: byId('hi-toast-text'),
      applyHintBtn: byId('hi-apply-hint-btn'),
      toastCloseBtn: byId('hi-toast-close-btn'),
      saveIsland: byId('hi-save-island'),
      tourBar: byId('hi-tour-bar'),
      tourSummaryBtn: byId('hi-tour-summary-btn'),
      tourRetryBtn: byId('hi-tour-retry-btn'),

      menuBtn: byId('hi-menu-btn'),
      aiBtn: byId('hi-ai-btn'),
      hintBtn: byId('hi-hint-btn'),
      rulesBtn: byId('hi-rules-btn'),
      muteBtn: byId('hi-mute-btn'),

      zoomInBtn: byId('hi-zoom-in-btn'),
      zoomOutBtn: byId('hi-zoom-out-btn'),
      centerBtn: byId('hi-center-btn'),

      currentTileBtn: byId('hi-current-tile-btn'),
      currentCanvas: byId('hi-current-canvas'),
      currentBiomes: byId('hi-current-biomes'),
      currentQuestPill: byId('hi-current-quest-pill'),
      queueCanvases: [byId('hi-queue-canvas-0'), byId('hi-queue-canvas-1')],
      queueSlots: [byId('hi-queue-slot-0'), byId('hi-queue-slot-1')],

      rotateBtn: byId('hi-rotate-btn'),
      autoAlignBtn: byId('hi-autoalign-btn'),
      undoBtn: byId('hi-undo-btn'),
      undoCount: byId('hi-undo-count'),

      menuOverlay: byId('hi-menu-overlay'),
      menuRulesBtn: byId('hi-menu-rules-btn'),
      menuMuteBtn: byId('hi-menu-mute-btn'),
      careerStrip: byId('hi-career-strip'),
      startClassicBtn: byId('hi-start-classic-btn'),
      startDailyBtn: byId('hi-start-daily-btn'),
      demoBtn: byId('hi-demo-btn'),
      dailyBtnLabel: byId('hi-daily-btn-label'),
      resumeBtn: byId('hi-resume-btn'),

      rulesDialog: byId('hi-rules-dialog'),
      summaryDialog: byId('hi-summary-dialog'),
      summaryEyebrow: byId('hi-summary-eyebrow'),
      summaryTitle: byId('hi-summary-title'),
      summaryBestBadge: byId('hi-summary-best-badge'),
      summarySub: byId('hi-summary-sub'),
      summaryGrid: byId('hi-summary-grid'),
      retryBtn: byId('hi-retry-btn'),
      summaryDailyBtn: byId('hi-summary-daily-btn'),
      summaryMenuBtn: byId('hi-summary-menu-btn'),
    };

    attachDialogFallbacks(this.dom.rulesDialog);
    attachDialogFallbacks(this.dom.summaryDialog);
  }

  _bindEvents() {
    watchReducedMotion((reduced) => {
      this.renderer?.setReducedMotion(reduced);
      this._previewDirty = true;
    });

    // 顶部 HUD 按钮
    this.dom.menuBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this._renderCareerStrip();
      this._showMenuOverlay(true);
    });

    this.dom.aiBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.toggleAiMode();
    });

    this.dom.takeoverBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.toggleAiMode(false);
    });

    this.dom.hintBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.showBestMoveHint(false);
    });

    this.dom.rulesBtn?.addEventListener('click', () => {
      this.audio.unlock();
      openDialog(this.dom.rulesDialog);
    });

    this._syncMuteBtn = bindMuteToggle(this.dom.muteBtn, this.audio);
    this._syncMenuMuteBtn = bindMuteToggle(this.dom.menuMuteBtn, this.audio);
    this.dom.muteBtn?.addEventListener('click', () => {
      this._syncMenuMuteBtn?.();
      if (!this.audio.isMuted()) this.audio.playRotate();
    });
    this.dom.menuMuteBtn?.addEventListener('click', () => {
      this._syncMuteBtn?.();
      if (!this.audio.isMuted()) this.audio.playRotate();
    });
    this.dom.menuRulesBtn?.addEventListener('click', () => {
      this.audio.unlock();
      openDialog(this.dom.rulesDialog);
    });

    // Toast 控制
    this.dom.applyHintBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.applyCurrentHint();
    });

    this.dom.toastCloseBtn?.addEventListener('click', () => {
      this._clearSelection();
    });

    // 终局赏岛快捷条
    this.dom.saveIsland?.addEventListener('click', async () => {
      if (this.game.phase !== 'gameover') return;
      const button = this.dom.saveIsland;
      button.disabled = true;
      try {
        const scene = islandPostcard(this.game.getSnapshot(), this.usedAi);
        const blob = await new Promise(resolve => scene.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('PNG');
        downloadBlob(blob, '群岛拼图-海岛图册.png');
      } catch {
        this._showToast('未能生成海岛图，请稍后重试。');
      } finally {
        button.disabled = false;
      }
    });
    this.dom.tourSummaryBtn?.addEventListener('click', () => {
      this.audio.unlock();
      if (this._lastSummary) {
        this._openSummaryDialog(this._lastSummary.summary, this._lastSummary.isNewBest);
      } else if (this.game.phase === 'gameover') {
        this._openSummaryDialog(this.game.getSummaryStats(), false);
      }
      this._syncTourBar();
    });
    this.dom.tourRetryBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.startNewRun(this.game.mode);
    });
    this.dom.summaryDialog?.addEventListener('close', () => {
      this._syncTourBar();
    });

    // 镜头按钮
    this.dom.zoomInBtn?.addEventListener('click', () => this._stepZoom(1.22));
    this.dom.zoomOutBtn?.addEventListener('click', () => this._stepZoom(0.82));
    this.dom.centerBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.fitCameraToIsland(false);
      this._showToast('已自动居中适配整片群岛视野', { duration: 1600 });
    });

    // 底部操作按钮
    this.dom.currentTileBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.rotateTile(1);
    });

    this.dom.rotateBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.rotateTile(1);
    });

    this.dom.autoAlignBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.toggleAutoAlign();
    });

    this.dom.undoBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.performUndo();
    });

    // 模式菜单按钮（中盘进行中 >=3 步时开启二次点击确认，避免误清进度）
    this.dom.startClassicBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this._requestStartMode('classic');
    });

    this.dom.startDailyBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this._requestStartMode('daily');
    });

    this.dom.demoBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this._requestStartMode('classic', { demo: true });
    });

    this.dom.resumeBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this._showMenuOverlay(false);
    });

    // 结算弹窗按钮
    this.dom.retryBtn?.addEventListener('click', () => {
      this.audio.unlock();
      closeDialogSafely(this.dom.summaryDialog);
      this.startNewRun(this.game.mode);
    });

    this.dom.summaryDailyBtn?.addEventListener('click', () => {
      this.audio.unlock();
      closeDialogSafely(this.dom.summaryDialog);
      this.startNewRun(this.game.mode === 'daily' ? 'classic' : 'daily');
    });

    this.dom.summaryMenuBtn?.addEventListener('click', () => {
      this.audio.unlock();
      closeDialogSafely(this.dom.summaryDialog);
      this._renderCareerStrip();
      this._showMenuOverlay(true);
    });

    this.dom.confirm?.addEventListener('click', () => this._confirmSelection());
    this.dom.cancel?.addEventListener('click', () => {
      this._clearSelection();
      this.dom.canvas?.focus({ preventScroll: true });
    });

    // 画布交互：指针点击落子、拖拽平移、右键旋转、滚轮旋转/缩放、双指缩放
    const canvas = this.dom.canvas;
    if (canvas) {
      canvas.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (this._isOverlayBlocking()) return;
        this.audio.unlock();
        this.rotateTile(1);
      });

      canvas.addEventListener('wheel', (e) => this._handleWheel(e), { passive: false });
      canvas.addEventListener('pointerdown', (e) => this._handlePointerDown(e));
      canvas.addEventListener('pointermove', (e) => this._handlePointerMove(e));
      canvas.addEventListener('pointerup', (e) => this._handlePointerUp(e));
      canvas.addEventListener('pointercancel', (e) => this._handlePointerUp(e));
      canvas.addEventListener('lostpointercapture', (e) => this._handlePointerUp(e));
      canvas.addEventListener('pointerleave', (event) => {
        if (this.pendingSlot) return;
        if (!this.dragState) {
          this.hoverSlot = null;
          canvas.classList.remove('is-hover-slot');
        }
      });
    }

    // 键盘快捷键
    window.addEventListener('keydown', (e) => this._handleKeyDown(e));
  }

  _isOverlayBlocking() {
    if (this.dom.menuOverlay && !this.dom.menuOverlay.hidden) return true;
    if (this.dom.rulesDialog?.open) return true;
    if (this.dom.summaryDialog?.open) return true;
    return false;
  }

  _showMenuOverlay(visible) {
    if (!this.dom.menuOverlay) return;
    if (!visible) this._clearRestartConfirm();
    this.dom.menuOverlay.hidden = !visible;
    if (this.dom.app) this.dom.app.inert = visible;
    if (visible) {
      this._clearSummaryTimer();
      this.dom.menuOverlay.scrollTop = 0;
      this._renderDailyLabel();
    } else {
      this._previewDirty = true;
    }
    if (this.dom.resumeBtn) {
      this.dom.resumeBtn.hidden = !this.hasStartedSession;
      this.dom.resumeBtn.textContent = this.game.phase === 'playing' ? '继续当前海岛' : '欣赏已建海岛';
    }
    this._syncTourBar();
    this._syncAiCoach();
    const target = visible ? (this.dom.resumeBtn?.hidden ? this.dom.startClassicBtn : this.dom.resumeBtn) : this.dom.canvas;
    target?.focus?.({ preventScroll: true });
  }

  _clearSummaryTimer() {
    if (this._summaryTimer) {
      clearTimeout(this._summaryTimer);
      this._summaryTimer = null;
    }
  }

  _clearRestartConfirm() {
    if (this._confirmRestartTimer) {
      clearTimeout(this._confirmRestartTimer);
      this._confirmRestartTimer = null;
    }
    this._confirmRestartMode = null;
    if (this.dom.startClassicBtn) this.dom.startClassicBtn.textContent = '开始拼岛';
    if (this.dom.demoBtn) this.dom.demoBtn.textContent = '看 AI 示范';
    this._renderDailyLabel();
  }

  _requestStartMode(mode = 'classic', opts = {}) {
    const isDemo = Boolean(opts.demo);
    const guardKey = isDemo ? 'demo' : mode;
    const needsConfirm = this.hasStartedSession
      && this.game.phase === 'playing'
      && this.game.placedCount >= 3;

    if (needsConfirm && this._confirmRestartMode !== guardKey) {
      this._clearRestartConfirm();
      this._confirmRestartMode = guardKey;
      const confirmLabel = '确认放弃本局';
      if (guardKey === 'classic' && this.dom.startClassicBtn) {
        this.dom.startClassicBtn.textContent = confirmLabel;
      } else if (guardKey === 'daily' && this.dom.dailyBtnLabel) {
        this.dom.dailyBtnLabel.textContent = confirmLabel;
      } else if (guardKey === 'demo' && this.dom.demoBtn) {
        this.dom.demoBtn.textContent = confirmLabel;
      }
      this._confirmRestartTimer = setTimeout(() => {
        this._clearRestartConfirm();
      }, 3200);
      return false;
    }

    this._clearRestartConfirm();
    this.startNewRun(mode, opts);
    return true;
  }

  _syncTourBar() {
    if (!this.dom.tourBar) return;
    const toastVisible = Boolean(this.dom.toast && !this.dom.toast.hidden);
    const show = this.game.phase === 'gameover'
      && !this.dom.summaryDialog?.open
      && !this._isOverlayBlocking()
      && !toastVisible;
    this.dom.tourBar.hidden = !show;
  }

  _syncAiBadge() {
    if (!this.dom.aiBadge) return;
    if (this.aiEnabled && this.game.phase === 'playing') {
      this.dom.aiBadge.hidden = false;
      this.dom.aiBadge.textContent = 'AI 托管';
      this.dom.aiBadge.classList.remove('is-takeover');
    } else if (this.usedAi && this.hasStartedSession) {
      this.dom.aiBadge.hidden = false;
      this.dom.aiBadge.textContent = '已接管 · 练习';
      this.dom.aiBadge.classList.add('is-takeover');
    } else {
      this.dom.aiBadge.hidden = true;
      this.dom.aiBadge.classList.remove('is-takeover');
    }
  }

  _syncOnboardingCopy() {
    if (!this.dom.onboardingText) return;
    const isCoarse = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(pointer: coarse)').matches;
    this.dom.onboardingText.textContent = isCoarse
      ? '轻点空位预览 · 再点同格拼合'
      : '悬停空位预览 · 单击拼合 · 滚轮 / R 旋转';
  }

  _renderDailyLabel() {
    if (!this.dom.dailyBtnLabel) return;
    const key = getDailyKey();
    const datePart = key.replace('hexa-isle-daily-', '');
    this.dom.dailyBtnLabel.textContent = `每日同局 · ${datePart.slice(5)}`;
  }

  _renderCareerStrip() {
    const strip = this.dom.careerStrip;
    if (!strip) return;
    strip.hidden = !this.career.bestTiles && !this.career.bestScore;
    const items = [
      { val: this.career.bestScore.toLocaleString('zh-CN'), lbl: '最高得分' },
      { val: `${this.career.bestTiles}`, lbl: '最多拼合' },
      { val: `${this.career.bestPerfects}`, lbl: '最高六契' },
      { val: `${this.career.bestQuests}`, lbl: '最高任务' },
    ];
    const nodes = items.map((it) => {
      const cell = el('div', 'hi-career-cell');
      cell.append(
        el('strong', 'hi-num hi-career-val', it.val),
        el('span', 'hi-career-lbl', it.lbl)
      );
      return cell;
    });
    strip.replaceChildren(...nodes);
  }

  startNewRun(mode = 'classic', { demo = false } = {}) {
    this._clearSummaryTimer();
    this._clearRestartConfirm();
    this._lastSummary = null;
    this.game.start({ mode });
    this.game.consumeEvents();
    this.renderer?.resetEffects();
    this.hasStartedSession = true;
    this.summaryRecorded = false;
    this._countedRun = false;
    this.aiEnabled = Boolean(demo);
    this.usedAi = this.aiEnabled;
    this._aiTimer = 0.35;
    this._aiPendingMove = null;
    this._firstTileHint = null;
    this.hoverSlot = null;
    this.pendingSlot = null;
    this.manualOverrideKey = null;
    this.hintMove = null;
    this.focusedQuestId = null;
    this._previewDirty = true;

    if (this.dom.aiBtn) {
      this.dom.aiBtn.disabled = false;
      this.dom.aiBtn.setAttribute('aria-pressed', String(this.aiEnabled));
      const label = this.dom.aiBtn.querySelector('#hi-ai-label');
      if (label) label.textContent = this.aiEnabled ? 'AI中' : 'AI';
    }

    this._syncOnboardingCopy();
    this._showMenuOverlay(false);
    this._hideToast();
    this._syncAiBadge();
    this._syncAiCoach(this.aiEnabled ? 'AI：寻找相同地貌贴边，推进浮标补块' : '');
    if (this.dom.onboardingTip) {
      this.dom.onboardingTip.hidden = this.aiEnabled;
    }
    this._syncTourBar();

    // 同步 URL 查询参数（仅使用安全纯前端 query）
    try {
      const url = new URL(window.location.href);
      if (mode === 'daily') url.searchParams.set('mode', 'daily');
      else url.searchParams.delete('mode');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore history errors in sandboxed iframes
    }

    this.fitCameraToIsland(true);
    this._syncHud();

    if (mode === 'daily' && !this.aiEnabled) {
      const dateStr = (this.game.dailyKey || getDailyKey()).replace('hexa-isle-daily-', '');
      this._showToast(`每日同局 · ${dateStr} · 今天的地块顺序相同`, { duration: 2800 });
    }
  }

  rotateTile(delta = 1) {
    if (this.game.phase !== 'playing' || !this.game.currentTile) return;
    if (this.aiEnabled) this.toggleAiMode(false);
    if (this.hintMove) {
      this.hoverSlot = this.hintMove;
      this.pendingSlot = this.hintMove.key;
      this.hintMove = null;
    }
    this._hideToast();
    this.game.rotateCurrent(delta);
    this.audio.playRotate();
    // A rotation of the card in hand is intentional even before choosing a slot.
    this.manualOverrideKey = '*';
    this._previewDirty = true;
    this._syncSelection();
    if (!this.pendingSlot) this._showToast('本块已手动旋转，落子前保持当前朝向。', { duration: 1800 });
  }

  _syncSelection() {
    if (!this.dom.selection) return;
    const slot = this.game.frontier.get(this.pendingSlot);
    this.dom.selection.hidden = !slot || this.game.phase !== 'playing';
    if (this.dom.selection.hidden) return;
    const ev = this.game.evaluatePlacement(slot.q, slot.r, this.game.currentRotation);
    const how = this.autoAlign && !this.manualOverrideKey ? '自动' : '手动';
    const bonus = ev.totalTilesRefill ? ' · 补 ' + ev.totalTilesRefill + ' 块' : '';
    this.dom.selectionScore.textContent = how + ' · 配对 ' + ev.matchedEdges + '/' + ev.neighborCount +
      ' 边 · +' + ev.totalScore + ' 分' + bonus;
  }

  _chooseSlot(slot) {
    if (!slot || this.game.phase !== 'playing') return;
    if (this.aiEnabled) this.toggleAiMode(false);
    this._hideToast();
    if (this.manualOverrideKey !== '*') this.manualOverrideKey = null;
    this.pendingSlot = slot.key;
    this.hoverSlot = slot;
    this.hintMove = null;
    this._applyAutoAlignForSlot(slot);
    if (this.dom.onboardingTip) this.dom.onboardingTip.hidden = true;
    this._syncSelection();
  }

  _clearSelection() {
    this.pendingSlot = null;
    this.hoverSlot = null;
    this.hintMove = null;
    this.manualOverrideKey = null;
    this.dom.canvas?.classList.remove('is-hover-slot');
    this._hideToast();
    this._syncSelection();
  }

  _confirmSelection() {
    const slot = this.game.frontier.get(this.pendingSlot);
    if (!slot || this.game.phase !== 'playing') return;
    this.audio.unlock();
    this.placeAt(slot.q, slot.r);
    this.dom.canvas?.focus?.({ preventScroll: true });
  }

  _stepSelection(direction) {
    const options = this.game.getFrontierList();
    if (!options.length) return;
    const current = options.findIndex(item => item.key === this.pendingSlot);
    const next = current < 0 ? (direction > 0 ? 0 : options.length - 1)
      : (current + direction + options.length) % options.length;
    const slot = options[next];
    this._chooseSlot(slot);
    const point = axialToWorld(slot.q, slot.r);
    if (!this.renderer) return;
    for (const [axis, size] of [['x', 'width'], ['y', 'height']]) {
      const edge = Math.max(0, this.renderer[size] / (2 * this.targetCamera.zoom) - HEX_RADIUS * 1.5);
      const diff = point[axis] - this.targetCamera[axis];
      if (Math.abs(diff) > edge) this.targetCamera[axis] = point[axis] - Math.sign(diff) * edge;
    }
  }

  toggleAutoAlign() {
    this.autoAlign = !this.autoAlign;
    this.manualOverrideKey = null;
    this.dom.autoAlignBtn?.setAttribute('aria-pressed', String(this.autoAlign));
    this.audio.playRotate();
    if (this.autoAlign && this.hoverSlot) {
      this._applyAutoAlignForSlot(this.hoverSlot);
    }
    this._syncSelection();
    if (this.pendingSlot) return;
    this._showToast(
      this.autoAlign ? '已开启自动吸附，选格时匹配地貌。' : '已切换到手动旋转。',
      { duration: 2200 }
    );
  }

  _syncAiCoach(msg) {
    if (!this.dom.aiCoach) return;
    const toastVisible = Boolean(this.dom.toast && !this.dom.toast.hidden);
    const show = Boolean(
      this.aiEnabled
      && this.game.phase === 'playing'
      && !this._isOverlayBlocking()
      && !toastVisible
    );
    if (this.dom.aiCoach.hidden === show) this.dom.aiCoach.hidden = !show;
    if (show && msg && this.dom.aiCoachText) {
      this.dom.aiCoachText.textContent = msg;
    }
  }

  toggleAiMode(forceState) {
    if (this.game.phase !== 'playing' && forceState !== false) return;
    const next = typeof forceState === 'boolean' ? forceState : !this.aiEnabled;
    if (next === this.aiEnabled && typeof forceState === 'boolean') return;
    this.aiEnabled = next;
    this._aiPendingMove = null;
    this._aiTimer = 0.25;
    this._clearSelection();
    if (this.aiEnabled && this.game.phase === 'playing') this.usedAi = true;
    if (this.dom.aiBtn) {
      this.dom.aiBtn.setAttribute('aria-pressed', String(this.aiEnabled));
      const label = this.dom.aiBtn.querySelector('#hi-ai-label');
      if (label) label.textContent = this.aiEnabled ? 'AI中' : 'AI';
    }
    this._syncAiBadge();
    this._syncIslandSummary();
    this._syncAiCoach(this.aiEnabled ? 'AI：观察相同地貌贴边，随时点格接管' : '');
    if (this.aiEnabled && this.dom.onboardingTip) this.dom.onboardingTip.hidden = true;
    this._showToast(
      this.aiEnabled ? 'AI 开始拼岛，本局只作练习' : '已切换为手动拼岛',
      { duration: 2200 }
    );
  }

  _applyAutoAlignForSlot(slot) {
    if (!this.autoAlign || !slot || !this.game.currentTile) return;
    if (this.manualOverrideKey === '*' || this.manualOverrideKey === slot.key) return;
    const best = this.game.getBestRotationFor(slot.q, slot.r);
    if (best && best.rotation !== this.game.currentRotation) {
      this.game.setRotation(best.rotation);
      this._previewDirty = true;
    }
  }

  showBestMoveHint(autoPlace = false) {
    if (this.game.phase !== 'playing' || !this.game.currentTile) return;
    if (this.aiEnabled) this.toggleAiMode(false);
    if (!autoPlace && this.hintMove) {
      this._clearSelection();
      return;
    }
    const hint = this.game.findBestMove();
    if (!hint) {
      this.audio.playError();
      return;
    }

    this.pendingSlot = null;
    this._syncSelection();
    this.hintMove = hint;
    this.game.setRotation(hint.rotation);
    this.hoverSlot = { q: hint.q, r: hint.r, key: hint.key };
    this.manualOverrideKey = hint.key;
    this._previewDirty = true;
    this.audio.playHint();

    // 平滑移动镜头使最佳落点居于视野中央
    const worldPos = axialToWorld(hint.q, hint.r);
    this.targetCamera.x = worldPos.x;
    this.targetCamera.y = worldPos.y;
    if (this.targetCamera.zoom < 0.72) {
      this.targetCamera.zoom = 0.88;
    }

    if (autoPlace) {
      this.applyCurrentHint();
      return;
    }

    this._showToast(`最佳建议：${hint.reason}`, {
      showApplyHint: true,
      duration: 0,
    });
  }

  applyCurrentHint() {
    if (!this.hintMove) {
      this.showBestMoveHint(true);
      return;
    }
    const { q, r, rotation } = this.hintMove;
    this.placeAt(q, r, rotation);
  }

  placeAt(q, r, rotation = this.game.currentRotation) {
    if (this.game.phase !== 'playing' || !this.game.currentTile) return false;
    this._hideToast();
    const res = this.game.placeTile(q, r, rotation);
    if (!res.ok) {
      this.audio.playError();
      return false;
    }

    this.hintMove = null;
    this.pendingSlot = null;
    this.manualOverrideKey = null;
    this.hoverSlot = null;
    this._previewDirty = true;

    if (this.dom.onboardingTip && !this.dom.onboardingTip.hidden) {
      this.dom.onboardingTip.hidden = true;
    }

    // 处理事件队列（音效 + 粒子烟花 + 任务祝贺）
    const events = this.game.consumeEvents();
    let hadPerfect = false;
    let hadQuest = false;

    for (const evt of events) {
      if (evt.type === 'tile_placed') {
        this.renderer?.triggerPlaceEffect(evt);
        this.audio.playPlace(evt.matchedEdges, evt.chainBonus);
      } else if (evt.type === 'perfect_six') {
        hadPerfect = true;
      } else if (evt.type === 'quest_completed') {
        hadQuest = true;
        this.renderer?.triggerQuestCompleteEffect(evt.quest, evt.clusterCoords);
      } else if (evt.type === 'game_over') {
        this._handleGameOver(evt.summary);
      }
    }

    if (hadPerfect) {
      this.audio.playPerfectSix(0.24);
      celebrate('milestone');
    }
    if (hadQuest) {
      this.audio.playQuestComplete(hadPerfect ? 0.54 : 0.24);
      const firstQ = res.completedQuests[0];
      const meta = BIOME_META[firstQ.biome];
      if (hadPerfect) {
        this._showToast(
          `★ 完美六契 + 浮标任务（${meta.name}）双喜达成！+${res.totalScore} 分 · +${res.totalTilesRefill} 新地块`,
          { duration: 3600 }
        );
      } else {
        this._showToast(
          `✦ 浮标任务达成（${meta.name}）！+${res.questBonus} 分 · +${res.questTilesRefill} 新地块`,
          { duration: 3200 }
        );
      }
    } else if (hadPerfect) {
      this._showToast(`★ 完美六契！+${res.perfectBonus} 分 · +${res.perfectTilesRefill} 额外地块`, { duration: 3000 });
    } else {
      this._hideToast();
    }

    this._syncHud();
    return true;
  }

  performUndo() {
    if (this.aiEnabled) this.toggleAiMode(false);
    this._clearSummaryTimer();
    const wasGameOver = this.game.phase === 'gameover';
    const res = this.game.undo();
    if (!res.ok) {
      this.audio.playError();
      const msg = res.reason === 'no_charges' ? '本局的 3 次撤回已用完' : '暂无可撤回的上一步操作';
      this._showToast(msg, { duration: 2000 });
      return;
    }
    if (wasGameOver && this.game.phase !== 'gameover') {
      this._lastSummary = null;
      this.summaryRecorded = false;
      if (this.dom.summaryDialog?.open) closeDialogSafely(this.dom.summaryDialog);
      this._syncTourBar();
    }
    this.game.consumeEvents();
    this.renderer?.resetEffects();
    this._clearSelection();
    this._previewDirty = true;
    this.audio.playUndo();
    this._syncHud();
    this._showToast(`已撤回 · 剩余次数 ${res.undoCharges}`, { duration: 2200 });
  }

  _handleGameOver(summary) {
    this.aiEnabled = false;
    this._aiPendingMove = null;
    if (this.dom.aiBtn) {
      this.dom.aiBtn.setAttribute('aria-pressed', 'false');
      this.dom.aiBtn.disabled = true;
      const label = this.dom.aiBtn.querySelector('#hi-ai-label');
      if (label) label.textContent = 'AI';
    }
    this._syncAiCoach();
    this._syncAiBadge();

    this.audio.playGameOver();
    let isNewBest = false;
    if (!this.summaryRecorded && !this.usedAi) {
      const rec = recordRunResult(this.career, summary, { countGame: !this._countedRun });
      this._countedRun = true;
      this.career = rec.career;
      isNewBest = rec.isNewBest;
      saveCareer(this.career);
      if (summary.mode === 'daily') {
        const match = /(\d{4}-\d{2}-\d{2})$/.exec(summary.dailyKey || '');
        const dateKey = match ? match[1] : getDailyStampDateKey();
        recordDailyStamp('hexa-isle', { dateKey, score: summary.score, label: `${summary.score} 分` });
      }
      this.summaryRecorded = true;
      this._renderCareerStrip();
    } else if (!this.summaryRecorded) {
      this.summaryRecorded = true;
    }

    this._lastSummary = { summary, isNewBest };
    this._clearSummaryTimer();
    this.fitCameraToIsland(false);
    this._syncTourBar();

    // 稍作停顿让最后一块落子烟花绽放完毕，再弹出优雅结算面板
    this._summaryTimer = setTimeout(() => {
      this._summaryTimer = null;
      if (this.game.phase !== 'gameover') return;
      this._openSummaryDialog(summary, isNewBest);
      this._syncTourBar();
    }, 520);
  }

  _openSummaryDialog(summary, isNewBest) {
    if (!this.dom.summaryDialog) return;

    if (this.dom.summaryDailyBtn) {
      this.dom.summaryDailyBtn.textContent = summary.mode === 'daily' ? '随机新局' : '每日同局挑战';
    }
    if (this.dom.summaryEyebrow) {
      const aiSuffix = this.usedAi ? ' · AI 练习' : '';
      this.dom.summaryEyebrow.textContent = (summary.mode === 'daily'
        ? `每日同局 · ${(summary.dailyKey || '').replace('hexa-isle-daily-', '')}`
        : '海岛图册 · 拼图完成') + aiSuffix;
    }
    if (this.dom.summaryTitle) {
      this.dom.summaryTitle.textContent = summary.perfectCount > 0 ? '六岸相接，海岛落成' : '潮水退去，小岛落成';
    }
    if (this.dom.summarySub) {
      const result = summary.perfectCount
        ? '有 ' + summary.perfectCount + ' 块地与六面邻岸完全相合。'
        : '最大的一片地貌已经连起 ' + summary.maxClusterSize + ' 块地。';
      const note = this.usedAi ? '本局使用过 AI，不计入纪录。' : '关闭后可自由赏岛。';
      this.dom.summarySub.textContent = '共拼合 ' + summary.tilesPlaced + ' 块地。' + result + note;
    }
    if (this.dom.summaryBestBadge) {
      this.dom.summaryBestBadge.hidden = !isNewBest;
    }

    const cards = [
      { label: '本局总分', value: summary.score.toLocaleString('zh-CN'), accent: true },
      { label: '拼合地块', value: `${summary.tilesPlaced}` },
      { label: '完美六契', value: `${summary.perfectCount}` },
      { label: '完成任务', value: `${summary.questsCompleted}` },
      { label: '最大群落', value: `${summary.maxClusterSize}` },
      { label: '历史最高分', value: this.career.bestScore.toLocaleString('zh-CN') },
    ];

    const nodes = cards.map((c) => {
      const card = el('div', c.accent ? 'hi-summary-card hi-summary-card--accent' : 'hi-summary-card');
      card.append(
        el('span', 'hi-summary-label', c.label),
        el('strong', 'hi-num hi-summary-value', c.value)
      );
      return card;
    });
    this.dom.summaryGrid?.replaceChildren(...nodes);

    openDialog(this.dom.summaryDialog);
  }

  _syncIslandSummary() {
    if (this.dom.islandSummary) {
      const turns = this.game.placedCount;
      const mode = this.usedAi ? '练习 · ' : this.game.mode === 'daily' ? '每日 · ' : '';
      this.dom.islandSummary.textContent = mode + (turns
        ? `已拼 ${turns} 块 · 最大片区 ${this.game.maxClusterSize} 块`
        : '试着让相同地貌接在一起');
    }
  }

  _syncHud() {
    const snap = this.game.getSnapshot();
    this._frameSnapshot = snap;
    this.dom.app?.classList.toggle('is-touring', snap.phase === 'gameover');
    this._hoverKey = null;

    this._syncSelection();
    this._syncIslandSummary();
    if (this.dom.modeBadge) {
      this.dom.modeBadge.hidden = snap.mode !== 'daily';
      if (snap.mode === 'daily' && snap.dailyKey) {
        this.dom.modeBadge.textContent = `每日 ${snap.dailyKey.slice(-5)}`;
      }
    }

    this._syncAiBadge();

    if (this.dom.scoreVal) {
      this.dom.scoreVal.textContent = snap.score.toLocaleString('zh-CN');
    }

    if (this.dom.tilesVal) {
      this.dom.tilesVal.textContent = String(snap.tilesRemaining);
    }

    if (this.dom.tilesPill) {
      this.dom.tilesPill.classList.toggle('is-low', snap.tilesRemaining > 4 && snap.tilesRemaining <= 8);
      this.dom.tilesPill.classList.toggle('is-critical', snap.tilesRemaining <= 4);
    }

    if (this.dom.perfectVal) {
      this.dom.perfectVal.textContent = String(snap.perfectCount);
    }

    if (this.dom.undoCount) {
      this.dom.undoCount.textContent = String(snap.undoCharges);
    }

    if (this.dom.undoBtn) {
      this.dom.undoBtn.disabled = false;
      this.dom.undoBtn.setAttribute('aria-disabled', String(!snap.canUndo));
      this.dom.undoBtn.classList.toggle('is-unavailable', !snap.canUndo);
    }

    if (this.dom.aiBtn) {
      this.dom.aiBtn.disabled = snap.phase !== 'playing' || !snap.currentTile;
    }

    if (this.dom.rotateBtn) {
      this.dom.rotateBtn.disabled = snap.phase !== 'playing' || !snap.currentTile;
    }

    if (this.dom.hintBtn) {
      this.dom.hintBtn.disabled = snap.phase !== 'playing' || !snap.currentTile;
    }

    if (this.dom.currentTileBtn) {
      this.dom.currentTileBtn.disabled = snap.phase !== 'playing';
      this.dom.currentTileBtn.removeAttribute?.('aria-label');
    }
    if (this.dom.autoAlignBtn) this.dom.autoAlignBtn.disabled = snap.phase !== 'playing';

    // 更新当前手牌文案与任务标签
    if (this.dom.currentBiomes) {
      this.dom.currentBiomes.textContent = snap.currentTile
        ? summarizeTileBiomes(snap.currentTile.edges)
        : '海岛已落成';
    }

    if (this.dom.currentQuestPill) {
      const spec = snap.currentTile?.questSpec;
      if (spec) {
        this.dom.currentQuestPill.hidden = false;
        this.dom.currentQuestPill.textContent = `✦ ${formatQuestTitle(spec.biome, spec.target)} (+${spec.rewardTiles}块)`;
      } else {
        this.dom.currentQuestPill.hidden = true;
      }
    }

    // 同步后续 2 张待发槽显隐
    for (let i = 0; i < 2; i += 1) {
      const slotEl = this.dom.queueSlots?.[i];
      if (slotEl) {
        slotEl.style.opacity = snap.queue[i] ? '1' : '0.28';
      }
    }

    // 同步左上角活跃浮标任务芯片
    this._renderQuestPanel(snap.activeQuests);
    this._previewDirty = true;
  }

  _renderQuestPanel(activeQuests) {
    const panel = this.dom.questsPanel;
    if (!panel) return;
    if (!activeQuests || activeQuests.length === 0) {
      panel.replaceChildren();
      return;
    }

    const chips = activeQuests.map((quest) => {
      const st = BIOME_STYLE[quest.biome] || BIOME_STYLE.forest;
      const isNear = quest.target - quest.current <= 1;
      const btn = el('button', isNear ? 'hi-quest-chip is-near' : 'hi-quest-chip');
      btn.type = 'button';
      btn.title = '点击定位到浮标';

      const dot = el('span', 'hi-quest-dot');
      dot.style.backgroundColor = st.accent;
      dot.setAttribute('aria-hidden', 'true');

      const body = el('div', 'hi-quest-body');
      body.append(
        el('strong', 'hi-quest-title', formatQuestTitle(quest.biome, quest.target)),
        el('span', 'hi-quest-meta', `奖励 +${quest.rewardScore} 分 · 点击居中`)
      );

      const prog = el('div', 'hi-quest-progress');
      prog.append(
        el('span', 'hi-num hi-quest-count', `${quest.current}/${quest.target}`),
        el('span', 'hi-num hi-quest-reward', `+${quest.rewardTiles}块`)
      );

      btn.append(dot, body, prog);
      btn.addEventListener('click', () => {
        this.audio.unlock();
        const pos = axialToWorld(quest.q, quest.r);
        this.targetCamera.x = pos.x;
        this.targetCamera.y = pos.y;
        if (this.targetCamera.zoom < 0.85) this.targetCamera.zoom = 0.95;
        this.focusedQuestId = quest.id;
        this.focusTimer = 2.0;
        this.audio.playHint();
      });

      return btn;
    });

    panel.replaceChildren(...chips);
  }

  _showToast(message, { showApplyHint = false, duration = 3200 } = {}) {
    if (!this.dom.toast || !this.dom.toastText) return;
    this.dom.toastText.textContent = message;
    if (this.dom.applyHintBtn) {
      this.dom.applyHintBtn.hidden = !showApplyHint;
    }
    this.dom.toast.hidden = false;
    this._syncAiCoach();
    this._syncTourBar();

    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    if (duration > 0) {
      this._toastTimer = setTimeout(() => {
        this._hideToast();
      }, duration);
    }
  }

  _hideToast() {
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    if (this.dom.toast) this.dom.toast.hidden = true;
    this._syncAiCoach();
    this._syncTourBar();
  }

  // ============================================================================
  // 镜头适配、平移与缩放
  // ============================================================================

  fitCameraToIsland(instant = false) {
    if (!this.game.tiles.size) return;
    const frame = islandFrame(this.game.tiles.values(), this.renderer?.width || 1200,
      this.renderer?.height || 760, this.game.phase === 'playing');
    this.minimumZoom = Math.min(ZOOM_MIN, frame.zoom);
    frame.zoom = Math.min(1.72, frame.zoom);
    Object.assign(this.targetCamera, frame);

    if (instant) {
      this.camera.x = this.targetCamera.x;
      this.camera.y = this.targetCamera.y;
      this.camera.zoom = this.targetCamera.zoom;
    }
  }

  _stepZoom(factor, screenAnchor = null) {
    const prevZoom = this.targetCamera.zoom;
    const nextZoom = Math.max(this.minimumZoom || ZOOM_MIN, Math.min(ZOOM_MAX, prevZoom * factor));
    if (screenAnchor && this.renderer) {
      const w = this.renderer.width;
      const h = this.renderer.height;
      const before = screenToWorld(screenAnchor.x, screenAnchor.y, this.targetCamera, w, h);
      this.targetCamera.zoom = nextZoom;
      const after = screenToWorld(screenAnchor.x, screenAnchor.y, this.targetCamera, w, h);
      this.targetCamera.x += before.x - after.x;
      this.targetCamera.y += before.y - after.y;
    } else {
      this.targetCamera.zoom = nextZoom;
    }
  }

  _getCanvasPoint(event) {
    const rect = this.dom.canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  _pickFrontierAtScreen(sx, sy) {
    if (!this.renderer) return null;
    const world = screenToWorld(sx, sy, this.camera, this.renderer.width, this.renderer.height);
    const axial = worldToAxial(world.x, world.y);
    const key = coordKey(axial.q, axial.r);
    if (!this.game.frontier.has(key)) return null;
    return { q: axial.q, r: axial.r, key };
  }

  _handleWheel(event) {
    if (this._isOverlayBlocking()) return;
    event.preventDefault();
    this.audio.unlock();

    const pt = this._getCanvasPoint(event);
    const slot = this._pickFrontierAtScreen(pt.x, pt.y);

    // 悬停在开放边缘空位上且未按住 Ctrl/Meta 时，滚轮直接旋转当前地块
    if (slot && !event.ctrlKey && !event.metaKey && this.game.phase === 'playing' && this.game.currentTile) {
      this.hoverSlot = slot;
      const delta = event.deltaY > 0 ? 1 : -1;
      this.rotateTile(delta);
      return;
    }

    // 其余情况平滑缩放画布视角
    const zoomFactor = event.deltaY < 0 ? 1.12 : 0.89;
    this._stepZoom(zoomFactor, pt);
  }

  _handlePointerDown(event) {
    if (this._isOverlayBlocking()) return;
    if (event.button !== 0 || this.activePointers.size >= 2) return;

    this.audio.unlock();
    const canvas = this.dom.canvas;
    const pt = this._getCanvasPoint(event);
    this.activePointers.set(event.pointerId, pt);
    if (typeof canvas.setPointerCapture === 'function') {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // ignore synthetic test events
      }
    }

    // 双指捏合缩放启动
    if (this.activePointers.size === 2) {
      const pts = [...this.activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      this.pinchState = {
        startDist: Math.max(10, dist),
        startZoom: this.targetCamera.zoom,
      };
      this.dragState = null;
      return;
    }

    this.dragState = {
      pointerId: event.pointerId,
      startX: pt.x,
      startY: pt.y,
      lastX: pt.x,
      lastY: pt.y,
      camStartX: this.targetCamera.x,
      camStartY: this.targetCamera.y,
      moved: false,
    };
  }

  _handlePointerMove(event) {
    if (this._isOverlayBlocking()) return;
    const pt = this._getCanvasPoint(event);
    if (this.activePointers.has(event.pointerId)) {
      this.activePointers.set(event.pointerId, pt);
    }

    // 双指捏合缩放更新
    if (this.activePointers.size === 2 && this.pinchState) {
      const pts = [...this.activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
      const ratio = dist / this.pinchState.startDist;
      const desiredZoom = Math.max(this.minimumZoom || ZOOM_MIN, Math.min(ZOOM_MAX, this.pinchState.startZoom * ratio));
      this._stepZoom(desiredZoom / this.targetCamera.zoom, mid);
      return;
    }

    // 单指 / 鼠标拖拽平移画布
    if (this.dragState && this.dragState.pointerId === event.pointerId) {
      const dx = pt.x - this.dragState.startX;
      const dy = pt.y - this.dragState.startY;
      if (!this.dragState.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        this.dragState.moved = true;
        this.dom.canvas?.classList.add('is-panning');
      }
      if (this.dragState.moved) {
        this.targetCamera.x = this.dragState.camStartX - dx / this.camera.zoom;
        this.targetCamera.y = this.dragState.camStartY - dy / this.camera.zoom;
        this.camera.x = this.targetCamera.x;
        this.camera.y = this.targetCamera.y;
        return;
      }
    }

    if (this.pendingSlot || this.aiEnabled) return;
    // 悬停开放边缘空位：自动吸附最佳匹配朝向并展示实时得分预览
    const slot = this._pickFrontierAtScreen(pt.x, pt.y);
    const prevKey = this.hoverSlot ? this.hoverSlot.key : null;
    const nextKey = slot ? slot.key : null;
    this.hoverSlot = slot;
    this.dom.canvas?.classList.toggle('is-hover-slot', Boolean(slot && this.game.phase === 'playing'));

    if (slot && nextKey !== prevKey) {
      if (this.manualOverrideKey !== '*' && this.manualOverrideKey !== nextKey) {
        this.manualOverrideKey = null;
      }
      this._applyAutoAlignForSlot(slot);
    }
  }

  _handlePointerUp(event) {
    const pt = this._getCanvasPoint(event);
    this.activePointers.delete(event.pointerId);
    if (this.activePointers.size < 2) {
      this.pinchState = null;
    }

    if (!this.dragState || this.dragState.pointerId !== event.pointerId) return;
    const wasDrag = this.dragState.moved;
    this.dragState = null;
    this.dom.canvas?.classList.remove('is-panning');

    if (event.type !== 'pointerup' || wasDrag || this._isOverlayBlocking()) return;

    // Touch has no hover. Keep a preview through pointerleave until confirmed.
    const slot = this._pickFrontierAtScreen(pt.x, pt.y);
    if (!slot || this.game.phase !== 'playing') {
      if (this.pendingSlot || this.hintMove) this._clearSelection();
      else this.hoverSlot = null;
      return;
    }
    if (this.aiEnabled) {
      this.toggleAiMode(false);
    }
    if ((event.pointerType === 'touch' || event.pointerType === 'pen') && this.pendingSlot !== slot.key) {
      this._chooseSlot(slot);
      return;
    }

    this._applyAutoAlignForSlot(slot);
    this.placeAt(slot.q, slot.r, this.game.currentRotation);
  }

  _handleKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || isImeEvent(event)) return;
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const key = event.key;
    const lower = key.toLowerCase();

    if (key === 'Escape') {
      if (this.dom.rulesDialog?.open || this.dom.summaryDialog?.open) return;
      if (this.dom.menuOverlay && !this.dom.menuOverlay.hidden) {
        event.preventDefault();
        this.hasStartedSession = true;
        this._showMenuOverlay(false);
        return;
      }
      if (!this._isOverlayBlocking() && (this.pendingSlot || this.hintMove)) {
        event.preventDefault();
        this._clearSelection();
        return;
      }
    }

    if (key === '?' || (key === '/' && event.shiftKey)) {
      event.preventDefault();
      if (this.dom.rulesDialog?.open) closeDialogSafely(this.dom.rulesDialog);
      else openDialog(this.dom.rulesDialog);
      return;
    }

    if (
      lower === 'n'
      && (this.dom.summaryDialog?.open || (this.game.phase === 'gameover' && !this._isOverlayBlocking()))
    ) {
      event.preventDefault();
      if (this.dom.summaryDialog?.open) closeDialogSafely(this.dom.summaryDialog);
      this.startNewRun(this.game.mode);
      return;
    }

    if (this._isOverlayBlocking()) return;

    if (event.target === this.dom.canvas && this.game.phase === 'playing') {
      if (/^Arrow(Left|Right|Down|Up)$/.test(key)) {
        event.preventDefault();
        this._stepSelection(key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1);
        return;
      }
      if (key === 'Enter' || key === ' ') {
        event.preventDefault();
        if (event.repeat) return;
        if (this.pendingSlot) this._confirmSelection();
        else this._stepSelection(1);
        return;
      }
    }
    if (lower === 'r') {
      event.preventDefault();
      this.audio.unlock();
      this.rotateTile(event.shiftKey ? -1 : 1);
    } else if (lower === 'h') {
      event.preventDefault();
      this.audio.unlock();
      this.showBestMoveHint(event.shiftKey);
    } else if (lower === 'i') {
      event.preventDefault();
      this.audio.unlock();
      this.toggleAiMode();
    } else if (lower === 'z') {
      event.preventDefault();
      this.audio.unlock();
      this.performUndo();
    } else if (lower === 'a') {
      event.preventDefault();
      this.audio.unlock();
      this.toggleAutoAlign();
    } else if (lower === 'c') {
      event.preventDefault();
      this.fitCameraToIsland(false);
    } else if (lower === 'm') {
      event.preventDefault();
      this.audio.toggleMute();
      this._syncMuteBtn?.();
      this._syncMenuMuteBtn?.();
    } else if (key === '+' || key === '=') {
      event.preventDefault();
      this._stepZoom(1.18);
    } else if (key === '-' || key === '_') {
      event.preventDefault();
      this._stepZoom(0.84);
    }
  }

  _resizeCanvas() {
    if (!this.dom.stageWrap || !this.renderer) return;
    const prevW = this.renderer.width || 0;
    const prevH = this.renderer.height || 0;
    const rect = this.dom.stageWrap.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.resize(rect.width, rect.height, dpr);
    if (prevW > 0 && prevH > 0 && (Math.abs(rect.width - prevW) > 80 || Math.abs(rect.height - prevH) > 80 || this.game.placedCount === 0 || this.game.phase === 'gameover')) {
      this.fitCameraToIsland(true);
    }
    this._previewDirty = true;
  }

  _startLoop() {
    this._shell = createCanvasGame({
      canvas: this.dom.canvas,
      resizeTarget: this.dom.stageWrap,
      manageCanvasSize: false,
      onResize: () => this._resizeCanvas(),
      onInputReset: () => {
        this.activePointers.clear();
        this.dragState = null;
        this.pinchState = null;
        this.dom.canvas?.classList.remove('is-panning');
      },
      onFrame: (dt) => {
        if (this._isOverlayBlocking()) return;
        // AI 拼岛示范（预览对齐 -> 落子两段顺滑节奏）
        if (this.aiEnabled && this.game.phase === 'playing' && this.game.currentTile) {
          this.usedAi = true;
          this._aiTimer -= dt;
          if (this._aiTimer <= 0) {
            if (!this._aiPendingMove) {
              const best = this.game.findBestMove();
              if (best) {
                this._aiPendingMove = best;
                this.hintMove = best;
                this.hoverSlot = { q: best.q, r: best.r, key: best.key };
                this.game.setRotation(best.rotation);
                this._previewDirty = true;
                const worldPos = axialToWorld(best.q, best.r);
                this.targetCamera.x = worldPos.x;
                this.targetCamera.y = worldPos.y;
                this._syncAiCoach(`AI：${best.reason || '对齐相同地貌边'}`);
                this._aiTimer = 0.62;
              }
            } else {
              const { q, r, rotation } = this._aiPendingMove;
              this._aiPendingMove = null;
              this.placeAt(q, r, rotation);
              this._aiTimer = 0.48;
            }
          }
        }

        // 平滑相机插值
        const factor = this.renderer?.reducedMotion ? 1 : 1 - Math.exp(-10 * dt);
        this.camera.x += (this.targetCamera.x - this.camera.x) * factor;
        this.camera.y += (this.targetCamera.y - this.camera.y) * factor;
        this.camera.zoom += (this.targetCamera.zoom - this.camera.zoom) * factor;

        if (this.focusTimer > 0) {
          this.focusTimer -= dt;
          if (this.focusTimer <= 0) this.focusedQuestId = null;
        }

        // Reuse the immutable board and placement evaluation between inputs.
        const snapshot = this._frameSnapshot;
        if (!snapshot) return;
        snapshot.currentRotation = this.game.currentRotation;
        const key = this.hoverSlot?.key + '/' + snapshot.currentRotation;
        if (key !== this._hoverKey) {
          this._hoverKey = key;
          this._hoverEval = (this.hoverSlot && snapshot.phase === 'playing' && snapshot.currentTile)
            ? this.game.evaluatePlacement(this.hoverSlot.q, this.hoverSlot.r, snapshot.currentRotation)
            : null;
        }
        const hoverEval = this._hoverEval;
        const { x, y, zoom } = this.camera;
        const view = [key, this.hintMove?.key, this.focusedQuestId, x, y, zoom].join('|');
        this._frameSeconds = (this._frameSeconds || 0) + dt;
        // Static reduced-motion boards do no canvas work at rest. On an
        // animated board repaint the scenery at 30 Hz, input immediately.
        if (!this._previewDirty && view === this._lastView &&
            (this.renderer?.reducedMotion || this._frameSeconds < 1 / 30 - 0.001)) return;
        this._lastView = view;
        this.renderer?.step(this._frameSeconds);
        this._frameSeconds = 0;

        let beaconMove = this.hintMove;
        if (!beaconMove && !this.aiEnabled && snapshot.phase === 'playing' && snapshot.placedCount === 0 && snapshot.currentTile) {
          if (!this._firstTileHint) this._firstTileHint = this.game.findBestMove();
          beaconMove = this._firstTileHint;
        } else if (snapshot.placedCount > 0 && this._firstTileHint) {
          this._firstTileHint = null;
        }

        this.renderer?.render(snapshot, {
          camera: this.camera,
          hoverSlot: this.hoverSlot,
          hoverEval,
          hintMove: beaconMove,
          focusedQuestId: this.focusedQuestId,
        });

        if (this._previewDirty) this._renderDockPreviews(snapshot);
      },
    });
  }

  _renderDockPreviews(snapshot) {
    const t = this.renderer && !this.renderer.reducedMotion ? this.renderer.time : 0;
    if (this.dom.currentCanvas) {
      renderTilePreview(this.dom.currentCanvas, snapshot.currentTile, snapshot.currentRotation, t, {
        compact: false,
      });
    }
    if (this._previewDirty) {
      for (let i = 0; i < 2; i += 1) {
        const cv = this.dom.queueCanvases[i];
        if (cv) {
          renderTilePreview(cv, snapshot.queue[i] || null, 0, t, { compact: true });
        }
      }
      this._previewDirty = false;
    }
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const boot = () => {
    const app = new HexaIsleApp();
    app.init();
    window.__hexaIsleApp = app;
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
