import { gameStorage } from '../../../shared/game-storage.js';
/**
 * 《星牌连消 · TILE ZEN》浏览器交互控制器（Node 安全导入，纯安全 DOM 节点渲染）
 *
 * 功能：
 * - 12 种雕纹几何星徽纯 SVG DOM 矢量绘制
 * - 响应式自适应三维叠层棋盘布局、飞牌动效、三连星辉爆发与暂存架渲染
 * - 原生 <dialog closedby="any"> 兼容回退与退出过渡
 * - 键盘快捷键（Z/X/C/H/R/M/?）、本地持久化（tile_zen_v1）与 Service Worker 注册
 */

import {
  TileZenGame,
  STAGES,
  STAGE_ORDER,
  SYMBOL_MAP,
  DOCK_CAPACITY,
  SHELF_SLOTS,
  getDailyKey,
} from './engine.js';
import { TileZenAudio } from './audio.js';

export const STORAGE_KEY = 'tile_zen_v1';
const SVG_NS = 'http://www.w3.org/2000/svg';
const TILE_ASPECT = 1.12;

export function createDefaultStats() {
  return {
    bestScore: 0,
    clearedStages: [],
    wins: 0,
    dailyClears: [],
    gamesPlayed: 0,
    stageBestScores: { warmup: 0, classic: 0, master: 0 },
    muted: false,
  };
}

export function loadStats(storage = gameStorage()) {
  const fallback = createDefaultStats();
  if (!storage || typeof storage.getItem !== 'function') return fallback;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;

    const clearedStages = Array.isArray(parsed.clearedStages)
      ? [...new Set(parsed.clearedStages.filter((s) => STAGE_ORDER.includes(s)))]
      : [];
    const dailyClears = Array.isArray(parsed.dailyClears)
      ? [...new Set(parsed.dailyClears.filter((d) => typeof d === 'string' && d.length > 0))].slice(-60)
      : [];

    return {
      bestScore: Number.isFinite(parsed.bestScore) ? Math.max(0, Math.round(parsed.bestScore)) : 0,
      clearedStages,
      wins: Number.isFinite(parsed.wins) ? Math.max(0, Math.round(parsed.wins)) : 0,
      dailyClears,
      gamesPlayed: Number.isFinite(parsed.gamesPlayed) ? Math.max(0, Math.round(parsed.gamesPlayed)) : 0,
      stageBestScores: {
        warmup: Number.isFinite(parsed.stageBestScores?.warmup) ? parsed.stageBestScores.warmup : 0,
        classic: Number.isFinite(parsed.stageBestScores?.classic) ? parsed.stageBestScores.classic : 0,
        master: Number.isFinite(parsed.stageBestScores?.master) ? parsed.stageBestScores.master : 0,
      },
      muted: Boolean(parsed.muted),
    };
  } catch {
    return fallback;
  }
}

export function saveStats(stats, storage = gameStorage()) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(stats));
    return true;
  } catch {
    return false;
  }
}

export function recordGameResult(prevStats, result) {
  const next = {
    ...createDefaultStats(),
    ...prevStats,
    clearedStages: [...(prevStats?.clearedStages || [])],
    dailyClears: [...(prevStats?.dailyClears || [])],
    stageBestScores: {
      warmup: prevStats?.stageBestScores?.warmup || 0,
      classic: prevStats?.stageBestScores?.classic || 0,
      master: prevStats?.stageBestScores?.master || 0,
    },
  };

  next.gamesPlayed += 1;
  const score = Math.max(0, Math.round(result.score || 0));
  let isNewBest = false;
  let isFirstStageClear = false;
  let isFirstDailyClear = false;

  if (score > next.bestScore) {
    next.bestScore = score;
    isNewBest = true;
  }

  if (result.stage && Object.prototype.hasOwnProperty.call(next.stageBestScores, result.stage)) {
    if (score > next.stageBestScores[result.stage]) {
      next.stageBestScores[result.stage] = score;
    }
  }

  if (result.won) {
    next.wins += 1;
    if (result.stage && STAGE_ORDER.includes(result.stage) && !next.clearedStages.includes(result.stage)) {
      next.clearedStages.push(result.stage);
      isFirstStageClear = true;
    }
    if (result.mode === 'daily' && result.dailyKey && !next.dailyClears.includes(result.dailyKey)) {
      next.dailyClears.push(result.dailyKey);
      next.dailyClears = next.dailyClears.slice(-60);
      isFirstDailyClear = true;
    }
  }

  return {
    stats: next,
    isNewBest,
    isFirstStageClear,
    isFirstDailyClear,
  };
}

export function formatTime(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/* ==========================================================================
   Carved Geometric SVG Emblem Factory (Zero innerHTML)
   ========================================================================== */

function svgEl(doc, tag, attrs = {}) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

/**
 * 构建 12 种雕纹几何星徽 SVG（线条锋利、轮廓独一无二、搭配矿物釉色）
 */
export function createEmblemSvg(symbolId, doc = globalThis.document) {
  const meta = SYMBOL_MAP[symbolId] || SYMBOL_MAP.star;
  const ink = meta.ink;
  const accent = meta.accent;

  const svg = svgEl(doc, 'svg', {
    viewBox: '0 0 64 64',
    class: 'tz-tile-svg',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const add = (tag, attrs) => svg.appendChild(svgEl(doc, tag, attrs));

  switch (symbolId) {
    case 'sun': {
      // 烈阳：八芒射线 + 双圆日轮
      for (let i = 0; i < 8; i += 1) {
        const deg = i * 45;
        add('polygon', {
          points: '32,5 35.5,16 28.5,16',
          fill: i % 2 === 0 ? ink : accent,
          transform: `rotate(${deg} 32 32)`,
        });
      }
      add('circle', { cx: 32, cy: 32, r: 14, fill: accent, 'fill-opacity': '0.24', stroke: ink, 'stroke-width': '2.8' });
      add('circle', { cx: 32, cy: 32, r: 7.5, fill: ink });
      add('circle', { cx: 32, cy: 32, r: 3, fill: '#fbf7ee' });
      break;
    }

    case 'compass': {
      // 罗盘：星盘刻度外环 + 四向主针 + 交叉副针
      add('circle', { cx: 32, cy: 32, r: 23, fill: 'none', stroke: ink, 'stroke-width': '2.4' });
      add('circle', { cx: 32, cy: 32, r: 17.5, fill: 'none', stroke: accent, 'stroke-width': '1.4', 'stroke-dasharray': '4 3' });
      add('polygon', { points: '32,7 36.5,27.5 57,32 36.5,36.5 32,57 27.5,36.5 7,32 27.5,27.5', fill: ink });
      add('polygon', {
        points: '32,16 35,29 48,32 35,35 32,48 29,35 16,32 29,29',
        fill: accent,
        transform: 'rotate(45 32 32)',
      });
      add('circle', { cx: 32, cy: 32, r: 4.5, fill: '#fbf7ee', stroke: ink, 'stroke-width': '2.2' });
      break;
    }

    case 'wave': {
      // 沧浪：三重浮雕海浪 + 朝阳弧拱（呼应 cover.webp）
      add('path', {
        d: 'M18,28 A14,14 0 0,1 46,28',
        fill: accent,
        'fill-opacity': '0.25',
        stroke: ink,
        'stroke-width': '2.8',
        'stroke-linecap': 'round',
      });
      add('path', {
        d: 'M24,28 A8,8 0 0,1 40,28',
        fill: 'none',
        stroke: accent,
        'stroke-width': '2.4',
        'stroke-linecap': 'round',
      });
      add('path', {
        d: 'M8,35 Q16,27 24,35 T40,35 T56,35',
        fill: 'none',
        stroke: ink,
        'stroke-width': '3.4',
        'stroke-linecap': 'round',
      });
      add('path', {
        d: 'M10,44 Q18,36 26,44 T42,44 T54,44',
        fill: 'none',
        stroke: accent,
        'stroke-width': '3.2',
        'stroke-linecap': 'round',
      });
      add('path', {
        d: 'M14,52 Q21,46 28,52 T42,52 T50,52',
        fill: 'none',
        stroke: ink,
        'stroke-width': '2.8',
        'stroke-linecap': 'round',
      });
      break;
    }

    case 'bamboo': {
      // 青竹：双竹挺立 + 对称竹叶（呼应 cover.webp）
      for (const x of [24, 40]) {
        add('line', { x1: x, y1: 10, x2: x, y2: 54, stroke: ink, 'stroke-width': '4.4', 'stroke-linecap': 'round' });
        for (const y of [22, 34, 46]) {
          add('line', { x1: x - 4.5, y1: y, x2: x + 4.5, y2: y, stroke: accent, 'stroke-width': '2.4', 'stroke-linecap': 'round' });
        }
      }
      add('path', { d: 'M23,20 C14,17 10,12 9,8 C15,9 20,13 23,20 Z', fill: accent, stroke: ink, 'stroke-width': '1.6' });
      add('path', { d: 'M41,25 C50,22 54,17 55,13 C49,14 44,18 41,25 Z', fill: accent, stroke: ink, 'stroke-width': '1.6' });
      add('path', { d: 'M23,41 C14,39 10,35 8,31 C15,32 20,35 23,41 Z', fill: ink });
      add('path', { d: 'M41,44 C50,42 54,38 56,34 C49,35 44,38 41,44 Z', fill: ink });
      break;
    }

    case 'star': {
      // 星辉：八角精雕星芒（封面主角徽记）
      add('polygon', {
        points: '32,5 38,24 57,32 38,40 32,59 26,40 7,32 26,24',
        fill: accent,
        stroke: ink,
        'stroke-width': '2.6',
        'stroke-linejoin': 'round',
      });
      add('polygon', {
        points: '32,14 35.5,27.5 49,32 35.5,36.5 32,50 28.5,36.5 15,32 28.5,27.5',
        fill: ink,
        transform: 'rotate(45 32 32)',
      });
      add('circle', { cx: 32, cy: 32, r: 5, fill: '#fbf7ee', stroke: ink, 'stroke-width': '2.2' });
      break;
    }

    case 'anchor': {
      // 铁锚：航海黄铜锚
      add('circle', { cx: 32, cy: 14, r: 5.5, fill: 'none', stroke: ink, 'stroke-width': '3.2' });
      add('line', { x1: 32, y1: 19.5, x2: 32, y2: 52, stroke: ink, 'stroke-width': '4', 'stroke-linecap': 'round' });
      add('line', { x1: 20, y1: 27, x2: 44, y2: 27, stroke: accent, 'stroke-width': '3.6', 'stroke-linecap': 'round' });
      add('path', {
        d: 'M13,38 C14,50 23,54 32,54 C41,54 50,50 51,38',
        fill: 'none',
        stroke: ink,
        'stroke-width': '4',
        'stroke-linecap': 'round',
      });
      add('polygon', { points: '13,34 8,42 18,41', fill: accent, stroke: ink, 'stroke-width': '1.6', 'stroke-linejoin': 'round' });
      add('polygon', { points: '51,34 56,42 46,41', fill: accent, stroke: ink, 'stroke-width': '1.6', 'stroke-linejoin': 'round' });
      break;
    }

    case 'shield': {
      // 圣盾：几何棱面纹章盾
      add('path', {
        d: 'M32,7 L52,14 L50,34 C49,45 41,53 32,57 C23,53 15,45 14,34 L12,14 Z',
        fill: accent,
        'fill-opacity': '0.26',
        stroke: ink,
        'stroke-width': '3.2',
        'stroke-linejoin': 'round',
      });
      add('path', {
        d: 'M32,13 L46,18 L44.5,33.5 C43.8,41.5 38.2,47.8 32,51 C25.8,47.8 20.2,41.5 19.5,33.5 L18,18 Z',
        fill: 'none',
        stroke: ink,
        'stroke-width': '1.8',
      });
      add('polyline', {
        points: '22,29 32,39 42,29',
        fill: 'none',
        stroke: ink,
        'stroke-width': '3.6',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      });
      add('circle', { cx: 32, cy: 22, r: 3.2, fill: ink });
      break;
    }

    case 'crown': {
      // 金冠：三峰王冠 + 中央菱晶
      add('polygon', {
        points: '10,45 14,21 25,32 32,14 39,32 50,21 54,45',
        fill: accent,
        'fill-opacity': '0.38',
        stroke: ink,
        'stroke-width': '3',
        'stroke-linejoin': 'round',
      });
      add('rect', { x: 11, y: 45, width: 42, height: 8, rx: 3, fill: ink });
      add('circle', { cx: 14, cy: 18, r: 3.2, fill: ink });
      add('circle', { cx: 32, cy: 11, r: 3.6, fill: ink });
      add('circle', { cx: 50, cy: 18, r: 3.2, fill: ink });
      add('polygon', { points: '32,30 36,36 32,42 28,36', fill: ink });
      break;
    }

    case 'crescent': {
      // 弦月：新月托星
      add('path', {
        d: 'M39,10 C24,11 13,22 14,36 C15,49 27,57 41,54 C30,51 24,42 25,31 C26,21 31,14 39,10 Z',
        fill: ink,
        stroke: ink,
        'stroke-width': '2',
        'stroke-linejoin': 'round',
      });
      add('polygon', {
        points: '44,17 46.8,24.2 54,27 46.8,29.8 44,37 41.2,29.8 34,27 41.2,24.2',
        fill: accent,
        stroke: ink,
        'stroke-width': '1.6',
        'stroke-linejoin': 'round',
      });
      break;
    }

    case 'flame': {
      // 炽焰：双层几何圣火
      add('path', {
        d: 'M32,7 C44,20 51,30 49,42 C47,51 40,56 32,56 C24,56 17,51 15,42 C13,31 20,23 23,19 C23,24 25,27 27,28 C25,20 28,12 32,7 Z',
        fill: accent,
        'fill-opacity': '0.32',
        stroke: ink,
        'stroke-width': '3',
        'stroke-linejoin': 'round',
      });
      add('path', {
        d: 'M32,26 C38,33 41,39 39.5,45.5 C38.5,50 35.5,52.5 32,52.5 C28.5,52.5 25.5,50 24.5,45.5 C23,39 26,33 32,26 Z',
        fill: ink,
      });
      add('circle', { cx: 32, cy: 45, r: 3.2, fill: '#fbf7ee' });
      break;
    }

    case 'leaf': {
      // 翠叶：对称雕叶 + 叶脉
      add('path', {
        d: 'M51,13 C33,12 18,21 15,39 C14,45 15,49 16,50 C17,51 21,52 27,51 C45,48 52,33 51,13 Z',
        fill: accent,
        'fill-opacity': '0.34',
        stroke: ink,
        'stroke-width': '3',
        'stroke-linejoin': 'round',
      });
      add('line', { x1: 12, y1: 53, x2: 46, y2: 19, stroke: ink, 'stroke-width': '3', 'stroke-linecap': 'round' });
      add('line', { x1: 24, y1: 41, x2: 23, y2: 29, stroke: ink, 'stroke-width': '2.2', 'stroke-linecap': 'round' });
      add('line', { x1: 24, y1: 41, x2: 36, y2: 40, stroke: ink, 'stroke-width': '2.2', 'stroke-linecap': 'round' });
      add('line', { x1: 34, y1: 31, x2: 33, y2: 21, stroke: ink, 'stroke-width': '2.2', 'stroke-linecap': 'round' });
      add('line', { x1: 34, y1: 31, x2: 44, y2: 30, stroke: ink, 'stroke-width': '2.2', 'stroke-linecap': 'round' });
      break;
    }

    case 'gear':
    default: {
      // 齿轮：八齿星仪精密齿轮
      for (let i = 0; i < 8; i += 1) {
        add('rect', {
          x: 28,
          y: 6,
          width: 8,
          height: 12,
          rx: 2,
          fill: ink,
          transform: `rotate(${i * 45} 32 32)`,
        });
      }
      add('circle', { cx: 32, cy: 32, r: 17, fill: accent, 'fill-opacity': '0.32', stroke: ink, 'stroke-width': '4' });
      add('circle', { cx: 32, cy: 32, r: 7.5, fill: '#fbf7ee', stroke: ink, 'stroke-width': '3' });
      add('circle', { cx: 32, cy: 32, r: 2.8, fill: ink });
      break;
    }
  }

  return svg;
}

/* ==========================================================================
   Dialog Light-Dismiss & Top-Layer Exit Fallback (Modern Web Guidance)
   ========================================================================== */

let cachedDisplayTransitionSupport;

function canTransitionDisplay() {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (
    typeof globalThis.window === 'undefined' ||
    !globalThis.window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !globalThis.document?.body
  ) {
    return false;
  }
  const probe = globalThis.document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  globalThis.document.body.appendChild(probe);
  globalThis.getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = globalThis.getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit() {
  return Boolean(globalThis.window?.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
}

async function closeTopLayerDialog(dialog) {
  if (!dialog || !dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const animations = typeof dialog.getAnimations === 'function' ? dialog.getAnimations({ subtree: true }) : [];
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((resolve) => setTimeout(resolve, 400)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  dialog.close();
}

function attachDialogEnhancements(dialog) {
  if (!dialog) return;

  // Fallback for browsers without native closedby="any" support
  if (typeof globalThis.HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (inside) return;
      closeTopLayerDialog(dialog);
    });
  }

  dialog.addEventListener('cancel', (event) => {
    if (!supportsTopLayerExit()) {
      event.preventDefault();
      closeTopLayerDialog(dialog);
    }
  });
}

/* ==========================================================================
   Browser Controller
   ========================================================================== */

export class TileZenController {
  constructor() {
    this.game = new TileZenGame();
    this.audio = new TileZenAudio();
    this.stats = loadStats();
    this.audio.setMuted(this.stats.muted);

    this.hintTileId = null;
    this.pendingRisk = null;
    this.lastPickedTileId = null;
    this.resultRecorded = false;
    this.startTimestamp = null;
    this.elapsedSeconds = 0;
    this.timerHandle = null;
    this.resizeObserver = null;

    this.el = {};
  }

  init() {
    if (typeof globalThis.document === 'undefined') return;
    const doc = globalThis.document;

    this.el = {
      app: doc.getElementById('tz-app'),
      dailyTag: doc.getElementById('tz-daily-tag'),
      stageBtns: [...doc.querySelectorAll('.tz-stage-btn')],
      restartBtn: doc.getElementById('tz-restart-btn'),
      rulesBtn: doc.getElementById('tz-rules-btn'),
      muteBtn: doc.getElementById('tz-mute-btn'),

      remainVal: doc.getElementById('tz-remain-val'),
      scoreVal: doc.getElementById('tz-score-val'),
      bestVal: doc.getElementById('tz-best-val'),
      comboPill: doc.getElementById('tz-combo-pill'),
      comboVal: doc.getElementById('tz-combo-val'),
      timerVal: doc.getElementById('tz-timer-val'),

      banner: doc.getElementById('tz-banner'),
      bannerBadge: doc.getElementById('tz-banner-badge'),
      bannerText: doc.getElementById('tz-banner-text'),
      forfeitBtn: doc.getElementById('tz-forfeit-btn'),

      stage: doc.getElementById('tz-stage'),
      boardFrame: doc.getElementById('tz-board-frame'),
      progressFill: doc.getElementById('tz-progress-fill'),
      board: doc.getElementById('tz-board'),

      shelfWrap: doc.getElementById('tz-shelf-wrap'),
      shelfHint: doc.getElementById('tz-shelf-hint'),
      shelfBays: [...doc.querySelectorAll('.tz-shelf-bay')],

      dockWrap: doc.getElementById('tz-dock-wrap'),
      dockTrack: doc.getElementById('tz-dock-track'),
      dockTiles: doc.getElementById('tz-dock-tiles'),
      dockFx: doc.getElementById('tz-dock-fx'),
      dockCount: doc.getElementById('tz-dock-count'),
      progressPct: doc.getElementById('tz-progress-pct'),

      undoBtn: doc.getElementById('tz-undo-btn'),
      undoCount: doc.getElementById('tz-undo-count'),
      popOutBtn: doc.getElementById('tz-popout-btn'),
      popOutCount: doc.getElementById('tz-popout-count'),
      shuffleBtn: doc.getElementById('tz-shuffle-btn'),
      shuffleCount: doc.getElementById('tz-shuffle-count'),
      hintBtn: doc.getElementById('tz-hint-btn'),

      rulesDialog: doc.getElementById('tz-rules-dialog'),
      rulesRecords: doc.getElementById('tz-rules-records'),
      summaryDialog: doc.getElementById('tz-summary-dialog'),
      summaryEyebrow: doc.getElementById('tz-summary-eyebrow'),
      summaryTitle: doc.getElementById('tz-summary-title'),
      summaryBadges: doc.getElementById('tz-summary-badges'),
      summaryNote: doc.getElementById('tz-summary-note'),
      summaryGrid: doc.getElementById('tz-summary-grid'),
      summaryNextBtn: doc.getElementById('tz-summary-next-btn'),
      summaryRetryBtn: doc.getElementById('tz-summary-retry-btn'),
    };

    attachDialogEnhancements(this.el.rulesDialog);
    attachDialogEnhancements(this.el.summaryDialog);

    this._bindEvents();
    this._syncMuteUi();

    // 支持 ?mode=daily 或 ?stage=classic/master 直达
    const params = new URLSearchParams(globalThis.window.location.search);
    const modeParam = params.get('mode');
    const stageParam = params.get('stage');

    if (modeParam === 'daily') {
      this.startNewGame({ mode: 'daily' });
    } else if (stageParam && STAGES[stageParam]) {
      this.startNewGame({ mode: 'standard', stage: stageParam });
    } else {
      this.startNewGame({ mode: 'standard', stage: 'warmup' });
    }

    this._registerServiceWorker();
  }

  _bindEvents() {
    this.el.stageBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode === 'daily' ? 'daily' : 'standard';
        const stage = btn.dataset.stage || 'warmup';
        this.startNewGame({ mode, stage });
      });
    });

    this.el.restartBtn?.addEventListener('click', () => this.restartCurrent());
    this.el.rulesBtn?.addEventListener('click', () => this.openRulesDialog());
    this.el.muteBtn?.addEventListener('click', () => this.toggleMute());

    this.el.undoBtn?.addEventListener('click', () => this.handleUndo());
    this.el.popOutBtn?.addEventListener('click', () => this.handlePopOut());
    this.el.shuffleBtn?.addEventListener('click', () => this.handleShuffle());
    this.el.hintBtn?.addEventListener('click', () => this.handleHint());
    this.el.forfeitBtn?.addEventListener('click', () => this.handleForfeitRescue());

    this.el.summaryRetryBtn?.addEventListener('click', () => {
      closeTopLayerDialog(this.el.summaryDialog);
      this.restartCurrent();
    });

    this.el.summaryNextBtn?.addEventListener('click', () => {
      closeTopLayerDialog(this.el.summaryDialog);
      if (this.game.mode === 'daily') {
        this.startNewGame({ mode: 'standard', stage: 'master' });
      } else {
        const idx = STAGE_ORDER.indexOf(this.game.stage);
        if (idx >= 0 && idx < STAGE_ORDER.length - 1) {
          this.startNewGame({ mode: 'standard', stage: STAGE_ORDER[idx + 1] });
        } else {
          this.startNewGame({ mode: 'daily' });
        }
      }
    });

    // 统一监听盘面与暂存架点选
    this.el.board?.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-tile-id]');
      if (!btn) return;
      this.handleTilePick(btn.dataset.tileId, btn);
    });

    this.el.shelfWrap?.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-tile-id]');
      if (!btn) return;
      this.handleTilePick(btn.dataset.tileId, btn);
    });

    // 桌面快捷键
    globalThis.window.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (this.el.rulesDialog?.open || this.el.summaryDialog?.open) return;

      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        this.handleUndo();
      } else if (key === 'x') {
        event.preventDefault();
        this.handlePopOut();
      } else if (key === 'c') {
        event.preventDefault();
        this.handleShuffle();
      } else if (key === 'h') {
        event.preventDefault();
        this.handleHint();
      } else if (key === 'r') {
        event.preventDefault();
        this.restartCurrent();
      } else if (key === 'm') {
        event.preventDefault();
        this.toggleMute();
      } else if (event.key === '?' || event.key === '/') {
        event.preventDefault();
        this.openRulesDialog();
      }
    });

    // 响应式棋盘动态缩放
    if (typeof globalThis.ResizeObserver === 'function' && this.el.boardFrame) {
      this.resizeObserver = new globalThis.ResizeObserver(() => this._layoutBoard());
      this.resizeObserver.observe(this.el.boardFrame);
    }
    globalThis.window.addEventListener('resize', () => this._layoutBoard());
  }

  _registerServiceWorker() {
    if (typeof globalThis.navigator !== 'undefined' && 'serviceWorker' in globalThis.navigator) {
      globalThis.navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  startNewGame({ mode = 'standard', stage = 'warmup' } = {}) {
    this._stopTimer();
    this.hintTileId = null;
    this.pendingRisk = null;
    this.lastPickedTileId = null;
    this.resultRecorded = false;
    this.startTimestamp = null;
    this.elapsedSeconds = 0;

    this.game.start({ mode, stage });

    if (this.el.dailyTag) {
      this.el.dailyTag.hidden = this.game.mode !== 'daily';
      if (this.game.mode === 'daily') {
        this.el.dailyTag.textContent = `每日 · ${getDailyKey().replace('tile-zen-daily-', '')}`;
      }
    }

    const stageCfg = this.game.stageConfig;
    const introBadge = this.game.mode === 'daily' ? '每日同局' : '100% 可解';
    const introText =
      this.game.mode === 'daily'
        ? `今日固定可解星阵（${stageCfg.tileCount} 张 / ${stageCfg.triadCount} 组三消）· 点亮面星牌即刻开局`
        : `${stageCfg.name}（${stageCfg.tileCount} 张 · ${stageCfg.layers} 层）— ${stageCfg.subtitle}`;
    this._setBanner('idle', introBadge, introText);

    this._syncStageNav();
    this._renderAll();
    this._layoutBoard();
  }

  restartCurrent() {
    this.startNewGame({
      mode: this.game.mode,
      stage: this.game.stage,
    });
  }

  _startTimerIfNeeded() {
    if (this.startTimestamp !== null) return;
    this.startTimestamp = Date.now();
    this.timerHandle = globalThis.window.setInterval(() => {
      if (this.game.status === 'playing' || this.game.status === 'rescue') {
        this.elapsedSeconds = (Date.now() - this.startTimestamp) / 1000;
        if (this.el.timerVal) {
          this.el.timerVal.textContent = formatTime(this.elapsedSeconds);
        }
      }
    }, 250);
  }

  _stopTimer() {
    if (this.timerHandle !== null) {
      globalThis.window.clearInterval(this.timerHandle);
      this.timerHandle = null;
    }
  }

  handleTilePick(tileId, sourceBtn = null) {
    if (this.game.status === 'won' || this.game.status === 'lost') return;

    if (this.game.status === 'rescue') {
      this.audio.playBlocked();
      this._setBanner(
        'rescue',
        '槽位已满',
        '请使用「撤回 (Z)」或「移出暂存 (X)」释放槽位，或点击右侧直接结算'
      );
      return;
    }

    const sourceRect = sourceBtn?.getBoundingClientRect?.() || null;
    const tileBefore = this.game.getTile(tileId);
    const atLimit = this.game.dock.length === DOCK_CAPACITY - 1;
    if (atLimit && tileBefore && this.game.isTileFree(tileBefore) &&
        !this._completesSet(tileBefore) && this.pendingRisk !== tileId) {
      this.pendingRisk = tileId;
      this._setBanner('rescue', '最后一格', '此牌不能三消。再点同一张确认，或改选带绿框的牌。');
      return;
    }
    const prevLayer = tileBefore?.layer ?? 0;
    const res = this.game.pickTile(tileId, Date.now());

    if (!res.ok) {
      if (res.reason === 'tile_blocked' && sourceBtn) {
        this.audio.playBlocked();
        sourceBtn.classList.remove('is-shaking');
        void sourceBtn.offsetWidth;
        sourceBtn.classList.add('is-shaking');
        this._setBanner('idle', '已被压住', '先移开压在上方的高层星牌，即可解锁此牌');
      }
      return;
    }

    this._startTimerIfNeeded();
    this.hintTileId = null;
    this.pendingRisk = null;
    this.lastPickedTileId = tileId;

    const meta = SYMBOL_MAP[res.tile.symbol];

    if (res.action === 'match') {
      this.audio.playTriadMatch(res.combo);
      this._renderAll();
      this._spawnFlyGhost(res.tile.symbol, sourceRect, res.insertIndex);
      this._triggerTriadBurst(res.insertIndex, res.points, res.combo, meta?.name || '');

      if (res.won) {
        this._handleGameEnd(true, res.clearBonus);
      } else {
        const comboText = res.combo > 1 ? ` · ${res.combo} 连消` : '';
        const speedText = res.speedBonus > 0 ? `（含速度 +${res.speedBonus}）` : '';
        this._setBanner(
          'match',
          res.combo > 1 ? `${res.combo} 连消！` : '三连和鸣',
          `「${meta?.name || ''}」三连消除 +${res.points} 分${comboText}${speedText}`
        );
      }
      return;
    }

    if (res.action === 'dock_full_rescue') {
      this.audio.playDockFull(true);
      this._renderAll();
      this._spawnFlyGhost(res.tile.symbol, sourceRect, res.insertIndex);
      this._setBanner(
        'rescue',
        '绝境可救',
        '7 槽已满！免费使用下方「撤回 (Z)」或「移出暂存 (X)」即可逆转翻盘'
      );
      return;
    }

    if (res.action === 'dock_full_lost') {
      this.audio.playDockFull(false);
      this._renderAll();
      this._spawnFlyGhost(res.tile.symbol, sourceRect, res.insertIndex);
      this._handleGameEnd(false, 0);
      return;
    }

    // 普通选牌
    this.audio.playTileClack(prevLayer);
    this._renderAll();
    this._spawnFlyGhost(res.tile.symbol, sourceRect, res.insertIndex);

    const sameInDock = this.game.getDockTiles().filter((t) => t.symbol === res.tile.symbol).length;
    if (sameInDock === 2) {
      this._setBanner('idle', '已成对子', `槽中已有 2 张「${meta?.name || ''}」，再寻 1 张即刻三连消除！`);
    } else if (this.game.dock.length >= DOCK_CAPACITY - 1) {
      this._setBanner('rescue', '余 1 空槽', '暂存槽仅剩 1 格！优先完成三消，或使用移出暂存 / 撤回');
    } else {
      this._setBanner('idle', '选牌入槽', `收入「${meta?.name || ''}」· 余 ${this.game.getRemainingCount()} 张星牌`);
    }
  }

  handleUndo() {
    const res = this.game.undo();
    if (!res.ok) {
      this.audio.playBlocked();
      const msg =
        res.reason === 'no_undo_left'
          ? '本局撤回次数已用尽'
          : '槽中暂无可撤回的未消除星牌';
      this._setBanner('idle', '无法撤回', msg);
      return;
    }

    this.hintTileId = null;
    this.pendingRisk = null;
    this.lastPickedTileId = null;
    this.audio.playUndo();
    const meta = SYMBOL_MAP[res.tile.symbol];
    this._setBanner(
      'hint',
      '精准撤回',
      `「${meta?.name || ''}」已还原回${res.fromLocation === 'shelf' ? '暂存架' : `第 ${res.tile.layer + 1} 层原位`}（余 ${res.undoLeft} 次）`
    );
    this._renderAll();
  }

  handlePopOut() {
    const res = this.game.popOutThree();
    if (!res.ok) {
      this.audio.playBlocked();
      const msg =
        res.reason === 'no_popout_left'
          ? '本局移出暂存次数已用尽'
          : '当前暂存槽为空，无需移出';
      this._setBanner('idle', '无法移出', msg);
      return;
    }

    this.hintTileId = null;
    this.pendingRisk = null;
    this.lastPickedTileId = null;
    this.audio.playPopOut();
    this._setBanner(
      'hint',
      '移出暂存',
      `已将槽左 ${res.poppedTiles.length} 张星牌抬升至暂存架，随时可点选回槽（余 ${res.popOutLeft} 次）`
    );
    this._renderAll();
  }

  handleShuffle() {
    const res = this.game.shuffleBoard();
    if (!res.ok) {
      this.audio.playBlocked();
      const msg =
        res.reason === 'no_shuffle_left'
          ? '本局洗牌次数已用尽'
          : '盘面剩余星牌不足 2 张，无需洗牌';
      this._setBanner('idle', '无法洗牌', msg);
      return;
    }

    this.hintTileId = null;
    this.pendingRisk = null;
    this.audio.playShuffle();
    this._setBanner('hint', '星阵重排', `已重排盘面 ${res.shuffledCount} 张星牌徽记（余 ${res.shuffleLeft} 次）`);
    this._renderAll();

    if (this.el.board) {
      this.el.board.classList.remove('is-shuffling');
      void this.el.board.offsetWidth;
      this.el.board.classList.add('is-shuffling');
    }
  }

  handleHint() {
    if (this.game.status === 'rescue') {
      this.audio.playHint();
      const rescueAdvice =
        this.game.popOutLeft > 0
          ? '7 槽已满！推荐立即点按「移出暂存 (X)」腾出 3 格空间'
          : '7 槽已满！推荐立即点按「撤回 (Z)」退回最后一张牌';
      this._setBanner('rescue', '智算救援', rescueAdvice);
      return;
    }

    const hint = this.game.findSmartTile();
    if (!hint) {
      this.audio.playBlocked();
      return;
    }

    this.hintTileId = hint.tileId;
    this.audio.playHint();
    this._setBanner('hint', '智算推荐', hint.text);
    this._renderAll();
  }

  handleForfeitRescue() {
    if (this.game.forfeitRescue()) {
      this.audio.playDockFull(false);
      this._handleGameEnd(false, 0);
    }
  }

  _handleGameEnd(won, clearBonus = 0) {
    this._stopTimer();
    if (this.startTimestamp !== null) {
      this.elapsedSeconds = (Date.now() - this.startTimestamp) / 1000;
    }

    let recordOutcome = null;
    if (!this.resultRecorded) {
      this.resultRecorded = true;
      recordOutcome = recordGameResult(this.stats, {
        stage: this.game.stage,
        mode: this.game.mode,
        dailyKey: this.game.dailyKey,
        won,
        score: this.game.score,
      });
      this.stats = recordOutcome.stats;
      saveStats(this.stats);
    }

    if (won) {
      this.audio.playStageClear();
      this._setBanner(
        'won',
        '星阵归清',
        `恭喜清空 ${this.game.stageConfig.name}！总分 ${this.game.score}（含通关奖励 +${clearBonus}）`
      );
    } else {
      this._setBanner('rescue', '槽位已满', '7 槽已满且免费救援道具已用尽，调整策略再战一局！');
    }

    this._syncStageNav();
    this._renderAll();
    this._openSummaryDialog(won, clearBonus, recordOutcome);
  }

  toggleMute() {
    const muted = this.audio.toggleMute();
    this.stats.muted = muted;
    saveStats(this.stats);
    this._syncMuteUi();
  }

  _syncMuteUi() {
    if (!this.el.muteBtn) return;
    this.el.muteBtn.setAttribute('aria-pressed', String(this.audio.muted));
    this.el.muteBtn.title = this.audio.muted ? '已静音 · 点击恢复音效 (M)' : '开关音效 (M)';
  }

  _syncStageNav() {
    const clearedSet = new Set(this.stats.clearedStages || []);
    const todayKey = getDailyKey();
    const dailyCleared = (this.stats.dailyClears || []).includes(todayKey);

    this.el.stageBtns.forEach((btn) => {
      const btnMode = btn.dataset.mode === 'daily' ? 'daily' : 'standard';
      const btnStage = btn.dataset.stage || 'warmup';
      const isActive =
        this.game.mode === 'daily'
          ? btnMode === 'daily'
          : btnMode === 'standard' && btnStage === this.game.stage;

      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));

      const isCleared = btnMode === 'daily' ? dailyCleared : clearedSet.has(btnStage);
      btn.classList.toggle('is-cleared', isCleared);
    });
  }

  _setBanner(tone, badge, text) {
    if (!this.el.banner) return;
    this.el.banner.dataset.tone = tone;
    if (this.el.bannerBadge) this.el.bannerBadge.textContent = badge;
    if (this.el.bannerText) this.el.bannerText.textContent = text;
    if (this.el.forfeitBtn) {
      this.el.forfeitBtn.hidden = this.game.status !== 'rescue';
    }
  }

  _renderAll() {
    this._renderHud();
    this._renderBoard();
    this._renderShelf();
    this._renderDock();
    this._renderPowers();
  }

  _renderHud() {
    const snap = this.game.getSnapshot();
    if (this.el.remainVal) {
      this.el.remainVal.textContent = `${snap.remainingCount}/${snap.totalTiles}`;
    }
    if (this.el.scoreVal) {
      this.el.scoreVal.textContent = String(snap.score);
    }
    if (this.el.bestVal) {
      this.el.bestVal.textContent = `最高 ${Math.max(this.stats.bestScore, snap.score)}`;
    }
    if (this.el.comboVal) {
      this.el.comboVal.textContent = `×${Math.max(1, snap.combo)}`;
    }
    if (this.el.comboPill) {
      this.el.comboPill.classList.toggle('is-hot', snap.combo >= 2);
    }
    if (this.el.timerVal) {
      this.el.timerVal.textContent = formatTime(this.elapsedSeconds);
    }
    if (this.el.progressFill) {
      const pct = snap.totalTiles > 0
        ? Math.round(((snap.totalTiles - snap.remainingCount) / snap.totalTiles) * 100)
        : 0;
      this.el.progressFill.style.width = `${pct}%`;
      if (this.el.progressPct) {
        this.el.progressPct.textContent = `清盘 ${pct}%`;
      }
    }
    if (this.el.forfeitBtn) {
      this.el.forfeitBtn.hidden = this.game.status !== 'rescue';
    }
  }

  _layoutBoard() {
    if (!this.el.boardFrame || !this.el.board) return;
    const rect = this.el.boardFrame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const bounds = this.game.bounds;
    const padX = rect.width < 520 ? 18 : 34;
    const padY = rect.width < 520 ? 22 : 34;
    const availW = Math.max(180, rect.width - padX);
    const availH = Math.max(140, rect.height - padY);

    const layerLiftEstimate = bounds.maxLayer * 4.5 + 12;
    const unitByW = availW / Math.max(1, bounds.widthUnits);
    const unitByH = (availH - layerLiftEstimate) / Math.max(1, bounds.heightUnits * TILE_ASPECT);

    const unitPx = Math.max(15, Math.min(34, Math.floor(Math.min(unitByW, unitByH))));
    const liftPx = unitPx >= 24 ? 4 : 3;

    this._unitPx = unitPx;
    this._liftPx = liftPx;

    const boardW = bounds.widthUnits * unitPx;
    const boardH = bounds.heightUnits * unitPx * TILE_ASPECT;
    this.el.board.style.width = `${boardW}px`;
    this.el.board.style.height = `${boardH}px`;

    // 同步已有牌面位置与尺寸
    const tileW = unitPx * 2 - 2;
    const tileH = Math.round(unitPx * 2 * TILE_ASPECT) - 2;
    const tileRadius = Math.max(6, Math.round(tileW * 0.16));
    const tileLip = unitPx >= 24 ? 4 : 3;

    this.el.board.style.setProperty('--tile-radius', `${tileRadius}px`);
    this.el.board.style.setProperty('--tile-lip', `${tileLip}px`);

    const nodes = this.el.board.querySelectorAll('.tz-tile');
    nodes.forEach((node) => {
      const gx = Number(node.dataset.gx);
      const gy = Number(node.dataset.gy);
      const layer = Number(node.dataset.layer);
      const left = (gx - bounds.minGx) * unitPx + 1;
      const top = (gy - bounds.minGy) * unitPx * TILE_ASPECT + 1 - layer * liftPx;
      node.style.left = `${left}px`;
      node.style.top = `${top}px`;
      node.style.width = `${tileW}px`;
      node.style.height = `${tileH}px`;
    });
  }

  _completesSet(tile) {
    return this.game.getDockTiles().filter(t => t.symbol === tile.symbol).length === 2;
  }

  _buildTileButton(tile, { isFree, isHint, extraClass = '', showTag = true } = {}) {
    const doc = globalThis.document;
    const meta = SYMBOL_MAP[tile.symbol] || SYMBOL_MAP.star;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `tz-tile ${isFree ? 'is-free' : 'is-blocked'}${isHint ? ' is-hint' : ''}${extraClass ? ` ${extraClass}` : ''}`;
    btn.dataset.tileId = tile.id;
    btn.dataset.symbol = tile.symbol;
    btn.dataset.gx = String(tile.gx);
    btn.dataset.gy = String(tile.gy);
    btn.dataset.layer = String(tile.layer);
    btn.setAttribute('aria-disabled', String(!isFree));
    btn.setAttribute(
      'aria-label',
      `${meta.name} · ${tile.location === 'shelf' ? '暂存架' : `第${tile.layer + 1}层`} · ${isFree ? '可点选' : '已被上方压住'}`
    );

    if (isFree && this.game.dock.length === DOCK_CAPACITY - 1 && this._completesSet(tile)) {
      btn.classList.add('is-saving');
      btn.setAttribute('aria-label', btn.getAttribute('aria-label') + '，可三消');
    }
    btn.appendChild(createEmblemSvg(tile.symbol, doc));

    if (showTag) {
      const tag = doc.createElement('span');
      tag.className = 'tz-tile-tag';
      tag.textContent = meta.name.slice(0, 1);
      btn.appendChild(tag);
    }

    return btn;
  }

  _renderBoard() {
    if (!this.el.board) return;
    const doc = globalThis.document;
    const frag = doc.createDocumentFragment();
    const boardTiles = this.game
      .getBoardTiles()
      .sort((a, b) => a.layer - b.layer || a.gy - b.gy || a.gx - b.gx);

    for (const tile of boardTiles) {
      const isFree = this.game.isTileFree(tile);
      const isHint = this.hintTileId === tile.id;
      const btn = this._buildTileButton(tile, { isFree, isHint, showTag: true });
      btn.style.zIndex = String((tile.layer + 1) * 100 + tile.gy);
      frag.appendChild(btn);
    }

    this.el.board.replaceChildren(frag);
    this._layoutBoard();
  }

  _renderShelf() {
    if (!this.el.shelfWrap || !this.el.shelfBays) return;
    const doc = globalThis.document;
    let totalOnShelf = 0;

    for (let s = 0; s < SHELF_SLOTS; s += 1) {
      const bay = this.el.shelfBays[s];
      if (!bay) continue;
      const stackIds = this.game.shelfStacks[s] || [];
      totalOnShelf += stackIds.length;

      const frag = doc.createDocumentFragment();
      stackIds.forEach((tid, depth) => {
        const tile = this.game.getTile(tid);
        if (!tile) return;
        const isTop = depth === stackIds.length - 1;
        const isHint = isTop && this.hintTileId === tile.id;
        const btn = this._buildTileButton(tile, {
          isFree: isTop,
          isHint,
          extraClass: 'tz-shelf-tile',
          showTag: false,
        });
        btn.style.transform = `translate3d(0, ${-depth * 3}px, 0)`;
        btn.style.zIndex = String(depth + 1);
        frag.appendChild(btn);
      });

      if (stackIds.length > 1) {
        const badge = doc.createElement('span');
        badge.className = 'tz-shelf-depth tz-mono';
        badge.textContent = String(stackIds.length);
        frag.appendChild(badge);
      }

      bay.replaceChildren(frag);
    }

    this.el.shelfWrap.dataset.empty = String(totalOnShelf === 0);
    if (this.el.shelfHint) {
      this.el.shelfHint.textContent =
        totalOnShelf > 0
          ? `暂存 ${totalOnShelf} 张 · 点击顶面牌面放回槽区`
          : '危急时可将槽左 3 张移出暂放';
    }
  }

  _renderDock() {
    if (!this.el.dockTiles || !this.el.dockWrap) return;
    const doc = globalThis.document;
    const dockTiles = this.game.getDockTiles();

    const symbolCounts = new Map();
    for (const t of dockTiles) {
      symbolCounts.set(t.symbol, (symbolCounts.get(t.symbol) || 0) + 1);
    }

    const frag = doc.createDocumentFragment();
    dockTiles.forEach((tile) => {
      const meta = SYMBOL_MAP[tile.symbol] || SYMBOL_MAP.star;
      const cell = doc.createElement('div');
      const isPair = (symbolCounts.get(tile.symbol) || 0) >= 2;
      const isEntering = tile.id === this.lastPickedTileId;
      cell.className = `tz-tile is-free tz-dock-tile${isPair ? ' is-pair' : ''}${isEntering ? ' is-entering' : ''}`;
      cell.setAttribute('role', 'img');
      cell.setAttribute('aria-label', `槽内星牌 ${meta.name}`);
      cell.appendChild(createEmblemSvg(tile.symbol, doc));
      frag.appendChild(cell);
    });

    this.el.dockTiles.replaceChildren(frag);

    let danger = 'none';
    if (dockTiles.length >= DOCK_CAPACITY) danger = 'critical';
    else if (dockTiles.length >= DOCK_CAPACITY - 1) danger = 'warn';
    this.el.dockWrap.dataset.danger = danger;
    if (this.el.dockCount) {
      this.el.dockCount.textContent = `${dockTiles.length}/${DOCK_CAPACITY} 槽`;
    }
  }

  _renderPowers() {
    const active = this.game.status === 'ready' || this.game.status === 'playing' || this.game.status === 'rescue';
    const isRescue = this.game.status === 'rescue';

    if (this.el.undoCount) this.el.undoCount.textContent = String(this.game.undoLeft);
    if (this.el.popOutCount) this.el.popOutCount.textContent = String(this.game.popOutLeft);
    if (this.el.shuffleCount) this.el.shuffleCount.textContent = String(this.game.shuffleLeft);

    const canUndo = active && this.game.undoLeft > 0 && this.game.undoStack.length > 0;
    const canPopOut = active && this.game.popOutLeft > 0 && this.game.dock.length > 0;
    const canShuffle = active && this.game.shuffleLeft > 0 && this.game.getBoardTiles().length >= 2;
    const canHint = active && (this.game.status === 'rescue' || this.game.getFreeTiles().length > 0);

    if (this.el.undoBtn) {
      this.el.undoBtn.disabled = !canUndo;
      this.el.undoBtn.classList.toggle('is-rescue-pulse', isRescue && canUndo);
    }
    if (this.el.popOutBtn) {
      this.el.popOutBtn.disabled = !canPopOut;
      this.el.popOutBtn.classList.toggle('is-rescue-pulse', isRescue && canPopOut);
    }
    if (this.el.shuffleBtn) {
      this.el.shuffleBtn.disabled = !canShuffle;
    }
    if (this.el.hintBtn) {
      this.el.hintBtn.disabled = !canHint;
    }
  }

  _spawnFlyGhost(symbolId, sourceRect, targetSlotIndex) {
    if (!sourceRect || !this.el.dockTrack) return;
    const reduced = globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (reduced) return;

    const slotEl = this.el.dockTrack.children[Math.min(DOCK_CAPACITY - 1, Math.max(0, targetSlotIndex))];
    if (!slotEl) return;
    const targetRect = slotEl.getBoundingClientRect();

    const doc = globalThis.document;
    const ghost = doc.createElement('div');
    ghost.className = 'tz-tile is-free tz-fly-tile';
    ghost.style.left = `${sourceRect.left}px`;
    ghost.style.top = `${sourceRect.top}px`;
    ghost.style.width = `${sourceRect.width}px`;
    ghost.style.height = `${sourceRect.height}px`;
    ghost.appendChild(createEmblemSvg(symbolId, doc));
    doc.body.appendChild(ghost);

    const dx = targetRect.left + targetRect.width * 0.5 - (sourceRect.left + sourceRect.width * 0.5);
    const dy = targetRect.top + targetRect.height * 0.5 - (sourceRect.top + sourceRect.height * 0.5);
    const scaleX = targetRect.width / Math.max(1, sourceRect.width);
    const scaleY = targetRect.height / Math.max(1, sourceRect.height);

    if (typeof ghost.animate === 'function') {
      const anim = ghost.animate(
        [
          { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 0.96 },
          { transform: `translate3d(${dx * 0.5}px, ${dy * 0.5 - 24}px, 0) scale(${(1 + scaleX) * 0.52})`, opacity: 1, offset: 0.55 },
          { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${scaleX}, ${scaleY})`, opacity: 0.15 },
        ],
        { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
      );
      anim.onfinish = () => ghost.remove();
    } else {
      ghost.remove();
    }
  }

  _triggerTriadBurst(slotIndex, points, combo, symbolName) {
    if (!this.el.dockWrap || !this.el.dockFx) return;
    const doc = globalThis.document;

    this.el.dockWrap.classList.remove('is-triad-flash');
    void this.el.dockWrap.offsetWidth;
    this.el.dockWrap.classList.add('is-triad-flash');
    setTimeout(() => this.el.dockWrap?.classList.remove('is-triad-flash'), 340);

    const clampedSlot = Math.max(0, Math.min(DOCK_CAPACITY - 1, slotIndex - 1));
    const leftPct = ((clampedSlot + 0.5) / DOCK_CAPACITY) * 100;

    const ring = doc.createElement('div');
    ring.className = 'tz-spark-ring';
    ring.style.left = `${leftPct}%`;
    this.el.dockFx.appendChild(ring);

    const toast = doc.createElement('div');
    toast.className = 'tz-triad-toast tz-mono';
    toast.style.left = `${Math.max(18, Math.min(82, leftPct))}%`;
    toast.textContent = combo > 1 ? `+${points} · ${combo}连消!` : `+${points} · ${symbolName}三消`;
    this.el.dockFx.appendChild(toast);

    setTimeout(() => {
      ring.remove();
      toast.remove();
    }, 980);
  }

  openRulesDialog() {
    if (!this.el.rulesDialog) return;
    const doc = globalThis.document;

    if (this.el.rulesRecords) {
      const items = [
        { label: '历史最高分', val: String(this.stats.bestScore) },
        { label: '已通关星阵', val: `${this.stats.clearedStages.length}/3` },
        { label: '总胜场 / 对局', val: `${this.stats.wins} / ${this.stats.gamesPlayed}` },
        { label: '每日挑战通关', val: `${this.stats.dailyClears.length} 天` },
      ];
      const frag = doc.createDocumentFragment();
      for (const item of items) {
        const box = doc.createElement('div');
        box.className = 'tz-record-box';
        const lbl = doc.createElement('span');
        lbl.className = 'tz-record-label';
        lbl.textContent = item.label;
        const val = doc.createElement('strong');
        val.className = 'tz-record-val tz-mono';
        val.textContent = item.val;
        box.append(lbl, val);
        frag.appendChild(box);
      }
      this.el.rulesRecords.replaceChildren(frag);
    }

    this.el.rulesDialog.removeAttribute('data-closing');
    if (!this.el.rulesDialog.open) {
      this.el.rulesDialog.showModal();
    }
  }

  _openSummaryDialog(won, clearBonus, recordOutcome) {
    if (!this.el.summaryDialog) return;
    const doc = globalThis.document;
    const stageCfg = this.game.stageConfig;

    if (this.el.summaryEyebrow) {
      this.el.summaryEyebrow.textContent = won
        ? this.game.mode === 'daily'
          ? 'DAILY HARMONY · 每日星阵清空'
          : 'HARMONY COMPLETE · 星阵归清'
        : 'DOCK OVERFLOW · 槽位已满';
    }
    if (this.el.summaryTitle) {
      this.el.summaryTitle.textContent = won
        ? `${this.game.mode === 'daily' ? '每日星阵' : stageCfg.name} · 圆满通关！`
        : `${stageCfg.name} · 差一步之遥`;
    }

    if (this.el.summaryBadges) {
      const badges = [];
      if (won) badges.push({ text: '100% 公平通关', cls: 'tz-summary-badge--jade' });
      if (recordOutcome?.isNewBest) badges.push({ text: '✦ 新最高分纪录', cls: '' });
      if (recordOutcome?.isFirstDailyClear) badges.push({ text: '✦ 今日挑战点亮', cls: 'tz-summary-badge--ice' });
      if (won && this.game.maxCombo >= 3) badges.push({ text: `最高 ${this.game.maxCombo} 连消`, cls: '' });
      if (won && this.game.hintsUsed === 0) badges.push({ text: '零提示纯手打', cls: 'tz-summary-badge--ice' });

      const frag = doc.createDocumentFragment();
      for (const b of badges) {
        const span = doc.createElement('span');
        span.className = `tz-summary-badge ${b.cls}`.trim();
        span.textContent = b.text;
        frag.appendChild(span);
      }
      this.el.summaryBadges.replaceChildren(frag);
    }

    if (this.el.summaryNote) {
      this.el.summaryNote.textContent = won
        ? `你以 ${formatTime(this.elapsedSeconds)} 完美清除了全部 ${stageCfg.triadCount} 组三连星牌（含通关与余道具奖励 +${clearBonus} 分）。`
        : `已完成 ${this.game.triadsCleared}/${stageCfg.triadCount} 组三消。本局开局由逆向剥层算法生成 100% 可解，善用「移出暂存」与「智算提示」即可轻松突围！`;
    }

    if (this.el.summaryGrid) {
      const cells = [
        { label: '本局得分', val: String(this.game.score) },
        { label: '最高连消', val: `×${Math.max(1, this.game.maxCombo)}` },
        { label: '用时', val: formatTime(this.elapsedSeconds) },
        { label: '已消三联', val: `${this.game.triadsCleared}/${stageCfg.triadCount}` },
      ];
      const frag = doc.createDocumentFragment();
      for (const item of cells) {
        const box = doc.createElement('div');
        box.className = 'tz-record-box';
        const lbl = doc.createElement('span');
        lbl.className = 'tz-record-label';
        lbl.textContent = item.label;
        const val = doc.createElement('strong');
        val.className = 'tz-record-val tz-mono';
        val.textContent = item.val;
        box.append(lbl, val);
        frag.appendChild(box);
      }
      this.el.summaryGrid.replaceChildren(frag);
    }

    if (this.el.summaryNextBtn) {
      const stageIdx = STAGE_ORDER.indexOf(this.game.stage);
      if (this.game.mode === 'daily') {
        this.el.summaryNextBtn.textContent = '挑战苍穹星塔';
      } else if (stageIdx >= 0 && stageIdx < STAGE_ORDER.length - 1) {
        const nextStage = STAGES[STAGE_ORDER[stageIdx + 1]];
        this.el.summaryNextBtn.textContent = `下一关 · ${nextStage.name}`;
      } else {
        this.el.summaryNextBtn.textContent = '挑战每日星阵';
      }
    }

    this.el.summaryDialog.removeAttribute('data-closing');
    if (!this.el.summaryDialog.open) {
      this.el.summaryDialog.showModal();
    }
  }
}

if (typeof globalThis.document !== 'undefined') {
  const boot = () => {
    const ctrl = new TileZenController();
    globalThis.__tileZen = ctrl;
    ctrl.init();
  };
  if (globalThis.document.readyState === 'loading') {
    globalThis.document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
