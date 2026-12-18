/**
 * 《星能合阵 · FUSION 2048》交互控制器（Node 安全可导入）
 * 负责平滑 GPU 晶块滑移动画、合并冲击波与粒子特效、键盘/触控/鼠标拖拽、战术道具、AI 方向提示与本地进度持久化。
 */

import {
  DIRECTION_META,
  Fusion2048Game,
  MAX_PURGE_CHARGES,
  MAX_SWAP_CHARGES,
  MAX_UNDO_CHARGES,
  TILE_TIERS,
  VICTORY_TILE,
} from './engine.js';
import { Fusion2048Audio } from './audio.js';

export const FUSION_2048_STORAGE_KEY = 'fusion_2048_v1';

export const DEFAULT_PROGRESS = Object.freeze({
  bestScore: 0,
  bestTile: 0,
  bestScore5: 0,
  wins2048: 0,
  gamesPlayed: 0,
});

function toNonNegInt(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

export function loadProgress(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage || typeof storage.getItem !== 'function') {
    return { ...DEFAULT_PROGRESS };
  }
  try {
    const raw = storage.getItem(FUSION_2048_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROGRESS };
    const parsed = JSON.parse(raw);
    return {
      bestScore: toNonNegInt(parsed?.bestScore),
      bestTile: toNonNegInt(parsed?.bestTile),
      bestScore5: toNonNegInt(parsed?.bestScore5),
      wins2048: toNonNegInt(parsed?.wins2048),
      gamesPlayed: toNonNegInt(parsed?.gamesPlayed),
    };
  } catch {
    return { ...DEFAULT_PROGRESS };
  }
}

export function saveProgress(progress, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const clean = {
    bestScore: toNonNegInt(progress?.bestScore),
    bestTile: toNonNegInt(progress?.bestTile),
    bestScore5: toNonNegInt(progress?.bestScore5),
    wins2048: toNonNegInt(progress?.wins2048),
    gamesPlayed: toNonNegInt(progress?.gamesPlayed),
  };
  if (storage && typeof storage.setItem === 'function') {
    try {
      storage.setItem(FUSION_2048_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // 忽略隐私模式或配额限制
    }
  }
  return clean;
}

export function parseInitialMode(search = '') {
  const params = new URLSearchParams(search);
  const raw = (params.get('mode') || '').toLowerCase();
  if (raw === 'wide' || raw === '5x5' || raw === '5') return 'wide';
  if (raw === 'daily') return 'daily';
  return 'classic';
}

function getTierColor(value) {
  if (value >= 8192) return '#bae6fd';
  if (value >= 4096) return '#fb7185';
  if (value >= 2048) return '#fde047';
  if (value >= 128) return '#f5c469';
  if (value >= 32) return '#2dd4bf';
  if (value >= 8) return '#38bdf8';
  return '#94a3b8';
}

function getTierInfo(value) {
  if (TILE_TIERS[value]) return TILE_TIERS[value];
  if (value > 8192) return { name: '星穹圣核', rank: 13 };
  return { name: '微尘', rank: 1 };
}

function getTileCaption(value) {
  if (value === 1024) return '日冕';
  if (value === 2048) return '耀阳';
  if (value === 4096) return '超星';
  if (value >= 8192) return '圣核';
  return '';
}

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * 轻量 Canvas 晶石粒子特效层（空闲时零 RAF 消耗）。
 */
class ParticleFX {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.particles = [];
    this.rafId = 0;
    this.lastTs = 0;
  }

  _syncSize() {
    if (!this.canvas) return { w: 0, h: 0 };
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    return { w, h, dpr };
  }

  burstAtCell(r, c, gridSize, color, count = 14, speedScale = 1) {
    if (!this.ctx || prefersReducedMotion()) return;
    const { w, h } = this._syncSize();
    if (!w || !h) return;
    const cx = ((c + 0.5) / gridSize) * w;
    const cy = ((r + 0.5) / gridSize) * h;

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = (110 + Math.random() * 190) * speedScale;
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 2.5 + Math.random() * 3.8,
        life: 0,
        maxLife: 0.36 + Math.random() * 0.28,
        color,
      });
    }
    this._kick();
  }

  fireworks2048() {
    if (!this.ctx || prefersReducedMotion()) return;
    const { w, h } = this._syncSize();
    if (!w || !h) return;
    const palette = ['#fffbeb', '#fde047', '#e2a84b', '#38bdf8', '#2dd4bf'];
    const origins = [
      [w * 0.28, h * 0.32],
      [w * 0.72, h * 0.32],
      [w * 0.5, h * 0.52],
    ];
    for (const [ox, oy] of origins) {
      for (let i = 0; i < 24; i++) {
        const angle = (Math.PI * 2 * i) / 24 + Math.random() * 0.25;
        const speed = 130 + Math.random() * 240;
        this.particles.push({
          x: ox,
          y: oy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 40,
          size: 3 + Math.random() * 4.5,
          life: 0,
          maxLife: 0.65 + Math.random() * 0.45,
          color: palette[i % palette.length],
        });
      }
    }
    this._kick();
  }

  clear() {
    this.particles.length = 0;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.ctx && this.canvas) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  _kick() {
    if (this.rafId) return;
    this.lastTs = performance.now();
    const tick = (ts) => {
      const dt = Math.min(0.05, Math.max(0.004, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      this._step(dt);
      if (this.particles.length > 0) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = 0;
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _step(dt) {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    const alive = [];
    for (const p of this.particles) {
      p.life += dt;
      if (p.life >= p.maxLife) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy = p.vy * 0.94 + 220 * dt;
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      ctx.fill();
      alive.push(p);
    }
    ctx.globalAlpha = 1;
    this.particles = alive;
  }
}

export class Fusion2048App {
  constructor(doc = document) {
    this.doc = doc;
    this.audio = new Fusion2048Audio();
    this.progress = loadProgress();
    this.game = new Fusion2048Game({ mode: parseInitialMode(window.location.search) });

    this.runCounted = false;
    this.newBestThisRun = false;
    this.swapMode = false;
    this.swapFirst = null;
    this.activeHint = null;
    this.renderToken = 0;
    this.cleanupTimers = [];
    this.pointerStart = null;

    this._cacheDom();
    this.fx = new ParticleFX(this.el.fxCanvas);
    this._setupDialogs();
    this._bindEvents();
    this._rebuildGridBg();
    this._syncModeButtons();
    this._renderBoard(false);
    this._updateHud();
    this._updateTools();
    this._setTip(this._defaultTipText());
  }

  _cacheDom() {
    const q = (id) => this.doc.getElementById(id);
    this.el = {
      modeClassic: q('f2-mode-classic'),
      modeWide: q('f2-mode-wide'),
      modeDaily: q('f2-mode-daily'),
      rulesBtn: q('f2-rules-btn'),
      muteBtn: q('f2-mute'),
      restartBtn: q('f2-restart'),

      scoreLabel: q('f2-score-label'),
      scoreVal: q('f2-score'),
      scoreDelta: q('f2-score-delta'),
      maxTier: q('f2-max-tier'),
      comboBadge: q('f2-combo-badge'),
      tierFill: q('f2-tier-fill'),
      goalLabel: q('f2-goal-label'),
      movesLabel: q('f2-moves-label'),
      bestLabel: q('f2-best-label'),
      bestVal: q('f2-best'),

      board: q('f2-board'),
      gridBg: q('f2-grid-bg'),
      tileLayer: q('f2-tile-layer'),
      fxLayer: q('f2-fx-layer'),
      fxCanvas: q('f2-fx-canvas'),
      hintOverlay: q('f2-hint-overlay'),
      hintArrow: q('f2-hint-arrow'),
      hintDirLabel: q('f2-hint-dir-label'),

      tip: q('f2-tip'),
      cancelSwapBtn: q('f2-cancel-swap'),

      toolUndo: q('f2-tool-undo'),
      undoSub: q('f2-undo-sub'),
      undoPips: q('f2-undo-pips'),

      toolPurge: q('f2-tool-purge'),
      purgeSub: q('f2-purge-sub'),
      purgePips: q('f2-purge-pips'),

      toolSwap: q('f2-tool-swap'),
      swapSub: q('f2-swap-sub'),
      swapPips: q('f2-swap-pips'),

      toolHint: q('f2-tool-hint'),
      hintSub: q('f2-hint-sub'),

      rulesDialog: q('f2-rules-dialog'),
      careerBest4: q('f2-career-best4'),
      careerBest5: q('f2-career-best5'),
      careerTile: q('f2-career-tile'),
      careerWins: q('f2-career-wins'),

      victoryDialog: q('f2-victory-dialog'),
      winScore: q('f2-win-score'),
      winMoves: q('f2-win-moves'),
      winCombo: q('f2-win-combo'),
      winContinue: q('f2-win-continue'),
      winRestart: q('f2-win-restart'),

      overDialog: q('f2-over-dialog'),
      overMode: q('f2-over-mode'),
      overScore: q('f2-over-score'),
      overNewBest: q('f2-over-newbest'),
      overTile: q('f2-over-tile'),
      overMoves: q('f2-over-moves'),
      overCombo: q('f2-over-combo'),
      rescueRow: q('f2-rescue-row'),
      overUndo: q('f2-over-undo'),
      overPurge: q('f2-over-purge'),
      overSwap: q('f2-over-swap'),
      overRetry: q('f2-over-retry'),
      overSwitch: q('f2-over-switch'),
    };
  }

  _setupDialogs() {
    const dialogs = [this.el.rulesDialog, this.el.victoryDialog, this.el.overDialog].filter(Boolean);

    // Light-dismiss 回退：兼容尚未支持 closedby 属性的浏览器
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      for (const dialog of dialogs) {
        dialog.addEventListener('click', (event) => {
          if (event.target !== dialog) return;
          const rect = dialog.getBoundingClientRect();
          const isDialogContent =
            rect.top <= event.clientY &&
            event.clientY <= rect.top + rect.height &&
            rect.left <= event.clientX &&
            event.clientX <= rect.left + rect.width;
          if (isDialogContent) return;
          dialog.close();
        });
      }
    }

    for (const btn of this.doc.querySelectorAll('[data-close-dialog]')) {
      btn.addEventListener('click', () => {
        const dlg = btn.closest('dialog');
        if (dlg && dlg.open) dlg.close();
      });
    }

    if (this.el.victoryDialog) {
      this.el.victoryDialog.addEventListener('close', () => {
        if (this.game.reached2048 && !this.game.endlessMode) {
          this.game.continueEndless();
          this._updateHud();
        }
      });
    }
  }

  _hasOpenDialog() {
    return Boolean(
      this.el.rulesDialog?.open ||
      this.el.victoryDialog?.open ||
      this.el.overDialog?.open
    );
  }

  _bindEvents() {
    const modeButtons = [this.el.modeClassic, this.el.modeWide, this.el.modeDaily];
    for (const btn of modeButtons) {
      btn?.addEventListener('click', () => {
        const nextMode = btn.dataset.mode || 'classic';
        this.switchMode(nextMode);
      });
    }

    this.el.rulesBtn?.addEventListener('click', () => this._openRulesDialog());
    this.el.muteBtn?.addEventListener('click', () => this._toggleMute());
    this.el.restartBtn?.addEventListener('click', () => this.startNewRun(this.game.mode));

    this.el.toolUndo?.addEventListener('click', () => this.handleUndo());
    this.el.toolPurge?.addEventListener('click', () => this.handlePurge());
    this.el.toolSwap?.addEventListener('click', () => this.toggleSwapMode());
    this.el.toolHint?.addEventListener('click', () => this.handleHint());
    this.el.cancelSwapBtn?.addEventListener('click', () => this._exitSwapMode());

    this.el.hintOverlay?.addEventListener('click', () => {
      if (this.activeHint?.direction) {
        this.performMove(this.activeHint.direction);
      }
    });

    // 胜利对话框操作
    this.el.winContinue?.addEventListener('click', () => {
      this.game.continueEndless();
      this.el.victoryDialog?.close();
      this._setTip('已开启无尽续战，继续向 4096 赤炎超星与 8192 极光圣核冲击！', true);
      this._updateHud();
    });

    this.el.winRestart?.addEventListener('click', () => {
      this.el.victoryDialog?.close();
      this.startNewRun(this.game.mode);
    });

    // 结束对话框救援与重开
    this.el.overUndo?.addEventListener('click', () => {
      this.el.overDialog?.close();
      this.handleUndo();
    });

    this.el.overPurge?.addEventListener('click', () => {
      this.el.overDialog?.close();
      this.handlePurge();
    });

    this.el.overSwap?.addEventListener('click', () => {
      this.el.overDialog?.close();
      this.toggleSwapMode(true);
    });

    this.el.overRetry?.addEventListener('click', () => {
      this.el.overDialog?.close();
      this.startNewRun(this.game.mode);
    });

    this.el.overSwitch?.addEventListener('click', () => {
      this.el.overDialog?.close();
      const target = this.game.mode === 'wide' ? 'classic' : 'wide';
      this.switchMode(target);
    });

    // 棋盘指针滑动 / 互换点选
    this.el.board?.addEventListener('pointerdown', (e) => this._onBoardPointerDown(e));
    this.el.board?.addEventListener('pointerup', (e) => this._onBoardPointerUp(e));
    this.el.board?.addEventListener('pointercancel', () => {
      this.pointerStart = null;
    });

    // 全局键盘快捷键
    window.addEventListener('keydown', (e) => this._onKeyDown(e));
  }

  _onKeyDown(e) {
    if (this._hasOpenDialog()) return;
    if (e.altKey) return;

    const key = e.key;
    const lower = key.toLowerCase();

    if ((e.ctrlKey || e.metaKey) && lower === 'z') {
      e.preventDefault();
      this.handleUndo();
      return;
    }
    if (e.ctrlKey || e.metaKey) return;

    if (key === 'Escape' && this.swapMode) {
      e.preventDefault();
      this._exitSwapMode();
      return;
    }

    const dirMap = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
      w: 'up',
      s: 'down',
      a: 'left',
      d: 'right',
    };

    if (dirMap[key] || dirMap[lower]) {
      e.preventDefault();
      if (this.swapMode) this._exitSwapMode();
      this.performMove(dirMap[key] || dirMap[lower]);
      return;
    }

    if (lower === 'z') {
      e.preventDefault();
      this.handleUndo();
    } else if (lower === 'x') {
      e.preventDefault();
      this.handlePurge();
    } else if (lower === 'c') {
      e.preventDefault();
      this.toggleSwapMode();
    } else if (lower === 'h') {
      e.preventDefault();
      this.handleHint();
    } else if (lower === 'm') {
      e.preventDefault();
      this._toggleMute();
    }
  }

  _onBoardPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target.closest?.('#f2-hint-overlay')) return;

    if (this.swapMode) {
      const tileEl = e.target.closest?.('.f2-tile:not(.is-ghost)');
      if (!tileEl) return;
      const r = Number(tileEl.dataset.r);
      const c = Number(tileEl.dataset.c);
      if (Number.isInteger(r) && Number.isInteger(c)) {
        this._handleSwapPick(r, c);
      }
      return;
    }

    this.pointerStart = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
  }

  _onBoardPointerUp(e) {
    if (!this.pointerStart) return;
    const dx = e.clientX - this.pointerStart.x;
    const dy = e.clientY - this.pointerStart.y;
    this.pointerStart = null;

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (Math.max(absX, absY) < 26) return;

    const dir = absX >= absY ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    this.performMove(dir);
  }

  _defaultTipText() {
    if (this.game.mode === 'daily') {
      return `每日同局 (${this.game.dailyKey})：相同开局序列，冲刺耀阳星核 2048。`;
    }
    if (this.game.mode === 'wide') {
      return '宽域 5×5 模式：更大星域空间，轻松布局冲击 4096 / 8192+。';
    }
    return '方向键 / WASD 或滑动棋盘合并相同星能晶块，铸成 2048 耀阳星核。';
  }

  _setTip(text, highlight = false) {
    if (!this.el.tip) return;
    this.el.tip.textContent = text;
    this.el.tip.classList.toggle('is-highlight', Boolean(highlight));
  }

  _clearCleanupTimers() {
    while (this.cleanupTimers.length > 0) {
      clearTimeout(this.cleanupTimers.pop());
    }
  }

  _rebuildGridBg() {
    if (!this.el.gridBg || !this.el.board) return;
    const size = this.game.size;
    this.el.board.dataset.size = String(size);
    this.el.board.setAttribute(
      'aria-label',
      `星能合阵 ${size}×${size} 棋盘，使用方向键、WASD 或滑动操控`
    );

    const frag = this.doc.createDocumentFragment();
    const total = size * size;
    for (let i = 0; i < total; i++) {
      const cell = this.doc.createElement('div');
      cell.className = 'f2-cell';
      frag.appendChild(cell);
    }
    this.el.gridBg.replaceChildren(frag);
  }

  _syncModeButtons() {
    const map = [
      [this.el.modeClassic, 'classic'],
      [this.el.modeWide, 'wide'],
      [this.el.modeDaily, 'daily'],
    ];
    for (const [btn, mode] of map) {
      if (!btn) continue;
      const active = this.game.mode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  switchMode(mode) {
    const normalized = mode === 'wide' || mode === 'daily' ? mode : 'classic';
    try {
      const url = new URL(window.location.href);
      if (normalized === 'classic') url.searchParams.delete('mode');
      else url.searchParams.set('mode', normalized);
      window.history.replaceState(null, '', url.toString());
    } catch {
      // 忽略只读历史环境
    }
    this.startNewRun(normalized);
  }

  startNewRun(mode = this.game.mode) {
    this._clearHint();
    this._exitSwapMode(true);
    this._clearCleanupTimers();
    this.fx.clear();

    this.game.reset({ mode });
    this.runCounted = false;
    this.newBestThisRun = false;

    this._rebuildGridBg();
    this._syncModeButtons();
    this._renderBoard(false);
    this._updateHud();
    this._updateTools();
    this._setTip(this._defaultTipText());
  }

  _recordProgress(justReached2048 = false) {
    let dirty = false;

    if (!this.runCounted && this.game.moves > 0) {
      this.runCounted = true;
      this.progress.gamesPlayed += 1;
      dirty = true;
    }

    if (this.game.size === 5) {
      if (this.game.score > this.progress.bestScore5) {
        this.progress.bestScore5 = this.game.score;
        this.newBestThisRun = true;
        dirty = true;
      }
    } else if (this.game.score > this.progress.bestScore) {
      this.progress.bestScore = this.game.score;
      this.newBestThisRun = true;
      dirty = true;
    }

    if (this.game.maxTile > this.progress.bestTile) {
      this.progress.bestTile = this.game.maxTile;
      dirty = true;
    }

    if (justReached2048) {
      this.progress.wins2048 += 1;
      dirty = true;
    }

    if (dirty) {
      this.progress = saveProgress(this.progress);
    }
  }

  performMove(direction) {
    this._clearHint();
    const res = this.game.move(direction);
    if (!res.ok) {
      this.audio.playBlocked();
      this._triggerBoardNudge();
      return false;
    }

    this._recordProgress(res.justReached2048);

    // 音效：合阵按最高合成值递增音高，纯滑移播放轻柔气音
    if (res.justReached2048) {
      this.audio.play2048Fanfare();
    } else if (res.mergeCount > 0) {
      this.audio.playMerge(res.highestMerge, res.comboChain, res.mergeCount);
    } else {
      this.audio.playSlide();
    }

    this._renderBoard(true);
    this._renderMergeFx(res);
    this._updateHud(res.scoreGain);
    this._updateTools();

    // 里程碑与充能反馈提示
    const notes = [];
    if (res.justReached2048) {
      notes.push('耀阳星核 2048 铸成！');
    } else if (res.mergeCount >= 2) {
      notes.push(`单步 ${res.mergeCount} 重连合 (+${res.scoreGain})`);
    } else if (res.highestMerge >= 128) {
      notes.push(`锻造出 ${res.highestMerge} ${getTierInfo(res.highestMerge).name}晶核！`);
    }

    if (res.recharged.undo > 0) notes.push('撤回充能 +1');
    if (res.recharged.purge > 0) notes.push('清理充能 +1');
    if (res.recharged.swap > 0) notes.push('互换充能 +1');

    if (notes.length > 0) {
      this._setTip(`✦ ${notes.join(' · ')}`, true);
    } else if (res.comboChain >= 3) {
      this._setTip(`连续合阵 ×${res.comboChain}，星能共鸣持续升温！`, true);
    } else {
      this._setTip(this._defaultTipText());
    }

    if (res.justReached2048) {
      this.fx.fireworks2048();
      const token = this.renderToken;
      const t = setTimeout(() => {
        if (token === this.renderToken) this._openVictoryDialog();
      }, 360);
      this.cleanupTimers.push(t);
    } else if (res.gameOver) {
      this.audio.playGameOver();
      const token = this.renderToken;
      const t = setTimeout(() => {
        if (token === this.renderToken && this.game.gameOver) {
          this._openGameOverDialog();
        }
      }, 320);
      this.cleanupTimers.push(t);
    }

    return true;
  }

  handleUndo() {
    this._clearHint();
    this._exitSwapMode(true);
    const res = this.game.undo();
    if (!res.ok) {
      this.audio.playBlocked();
      const msg =
        res.reason === 'no-charges'
          ? '撤回充能已耗尽，合成 ≥ 256 晶核可自动恢复 +1 充能。'
          : '当前处于开局状态，暂无可撤回步骤。';
      this._setTip(msg);
      return false;
    }

    this.audio.playUndo();
    this._renderBoard(false);
    this._updateHud();
    this._updateTools();
    this._setTip(`已撤回上一步，剩余撤回充能 ${this.game.undoCharges}/${MAX_UNDO_CHARGES}。`, true);
    return true;
  }

  handlePurge() {
    this._clearHint();
    this._exitSwapMode(true);
    const res = this.game.purgeSmall();
    if (!res.ok) {
      this.audio.playBlocked();
      const reasonMap = {
        'no-charges': '碎片清理充能已用尽，合成 ≥ 512 晶核可自动恢复 +1 充能。',
        'no-small-tiles': '棋盘上当前没有 2 或 4 杂块可清理。',
        'would-empty-board': '至少需要保留一枚 ≥ 8 的晶块才能执行碎片清理。',
      };
      this._setTip(reasonMap[res.reason] || '当前无法执行碎片清理。');
      return false;
    }

    this.audio.playPurge();
    for (const item of res.removed) {
      this.fx.burstAtCell(item.r, item.c, this.game.size, '#2dd4bf', 10, 0.9);
    }
    this._renderBoard(false);
    this._updateHud();
    this._updateTools();
    this._setTip(`✦ 已汽化 ${res.removedCount} 枚 2/4 碎片杂块，角落空间已解锁！`, true);
    return true;
  }

  toggleSwapMode(forceOn = null) {
    this._clearHint();
    const wantOn = forceOn !== null ? Boolean(forceOn) : !this.swapMode;
    if (!wantOn) {
      this._exitSwapMode();
      return;
    }
    if (!this.game.canSwap()) {
      this.audio.playBlocked();
      const msg =
        this.game.swapCharges <= 0
          ? '星格互换充能已耗尽，合成 ≥ 1024 晶核可自动恢复 +1 充能。'
          : '棋盘至少需要 2 枚晶块才可执行互换。';
      this._setTip(msg);
      return;
    }
    this.swapMode = true;
    this.swapFirst = null;
    this.el.board?.classList.add('is-swap-mode');
    this.el.toolSwap?.setAttribute('aria-pressed', 'true');
    if (this.el.cancelSwapBtn) this.el.cancelSwapBtn.hidden = false;
    this._setTip('星格互换已激活：请先点选第 1 枚晶块，再点选第 2 枚完成换位。', true);
  }

  _exitSwapMode(silent = false) {
    if (!this.swapMode && !this.swapFirst) return;
    this.swapMode = false;
    this.swapFirst = null;
    this.el.board?.classList.remove('is-swap-mode');
    this.el.toolSwap?.setAttribute('aria-pressed', 'false');
    if (this.el.cancelSwapBtn) this.el.cancelSwapBtn.hidden = true;
    for (const el of this.doc.querySelectorAll('.f2-tile.is-swap-selected')) {
      el.classList.remove('is-swap-selected');
    }
    if (!silent) {
      this._setTip(this._defaultTipText());
    }
  }

  _handleSwapPick(r, c) {
    const tile = this.game.getTileAt(r, c);
    if (!tile) return;

    if (!this.swapFirst) {
      this.swapFirst = { r, c, value: tile.value };
      this._highlightSwapSelected(r, c);
      this.audio.playHint();
      this._setTip(`已锁定 (${r + 1}, ${c + 1}) 处的 ${tile.value} 晶块，请再点选目标晶块完成互换。`, true);
      return;
    }

    if (this.swapFirst.r === r && this.swapFirst.c === c) {
      this.swapFirst = null;
      this._highlightSwapSelected(-1, -1);
      this._setTip('已取消首格锁定，请点选任意两枚晶块互换。', true);
      return;
    }

    const { r: r1, c: c1 } = this.swapFirst;
    const res = this.game.swapTiles(r1, c1, r, c);
    this._exitSwapMode(true);

    if (!res.ok) {
      this.audio.playBlocked();
      return;
    }

    this.audio.playSwap();
    this.fx.burstAtCell(r1, c1, this.game.size, '#38bdf8', 10, 0.85);
    this.fx.burstAtCell(r, c, this.game.size, '#fde68a', 10, 0.85);
    this._renderBoard(true);
    this._updateHud();
    this._updateTools();
    this._setTip(`✦ 星格互换完成！已交换两枚晶块位置。`, true);
  }

  _highlightSwapSelected(r, c) {
    for (const el of this.doc.querySelectorAll('.f2-tile')) {
      const match = Number(el.dataset.r) === r && Number(el.dataset.c) === c;
      el.classList.toggle('is-swap-selected', match);
    }
  }

  handleHint() {
    this._exitSwapMode(true);
    const best = this.game.findBestDirection();
    if (!best) {
      this.audio.playBlocked();
      this._setTip('当前已无可用滑移方向，可尝试撤回、清理或互换破局。');
      return null;
    }

    this.activeHint = best;
    this.audio.playHint();

    if (this.el.hintOverlay && this.el.hintArrow && this.el.hintDirLabel) {
      this.el.hintOverlay.dataset.dir = best.direction;
      this.el.hintArrow.textContent = best.arrow;
      this.el.hintDirLabel.textContent = best.label;
      this.el.hintOverlay.setAttribute('aria-label', `点击执行${best.label}`);
      this.el.hintOverlay.hidden = false;
    }
    this.el.toolHint?.setAttribute('aria-pressed', 'true');
    this._setTip(`◈ AI 推荐：${best.label} (${best.arrow}) · ${best.reason}`, true);
    return best;
  }

  _clearHint() {
    if (!this.activeHint) return;
    this.activeHint = null;
    if (this.el.hintOverlay) this.el.hintOverlay.hidden = true;
    this.el.toolHint?.setAttribute('aria-pressed', 'false');
  }

  _toggleMute() {
    const muted = this.audio.toggleMute();
    if (this.el.muteBtn) {
      this.el.muteBtn.setAttribute('aria-pressed', String(muted));
      this.el.muteBtn.textContent = muted ? '✕' : '♪';
    }
  }

  _triggerBoardNudge() {
    if (!this.el.board || prefersReducedMotion()) return;
    this.el.board.classList.remove('is-shake');
    void this.el.board.offsetWidth;
    this.el.board.classList.add('is-shake');
  }

  _createTileNode(value, r, c, extraClasses = []) {
    const outer = this.doc.createElement('div');
    outer.className = ['f2-tile', ...extraClasses].join(' ');
    outer.dataset.val = String(value);
    outer.dataset.r = String(r);
    outer.dataset.c = String(c);

    const digits = String(value).length;
    outer.dataset.digits = String(Math.min(5, Math.max(1, digits)));
    if (value > 8192) outer.dataset.tier = 'super';

    outer.style.setProperty('--r', String(r));
    outer.style.setProperty('--c', String(c));

    const inner = this.doc.createElement('div');
    inner.className = 'f2-tile-inner';

    const valSpan = this.doc.createElement('span');
    valSpan.className = 'f2-tile-val';
    valSpan.textContent = String(value);
    inner.appendChild(valSpan);

    const caption = getTileCaption(value);
    if (caption) {
      const subSpan = this.doc.createElement('span');
      subSpan.className = 'f2-tile-sub';
      subSpan.textContent = caption;
      inner.appendChild(subSpan);
    }

    outer.appendChild(inner);
    return outer;
  }

  _renderBoard(animate = true) {
    if (!this.el.tileLayer) return;

    this._clearCleanupTimers();
    this.renderToken += 1;
    const token = this.renderToken;
    const allowAnim = animate && !prefersReducedMotion();

    const frag = this.doc.createDocumentFragment();
    const transitions = [];
    const ghosts = [];

    for (const tile of this.game.getTiles()) {
      if (allowAnim && tile.mergedFrom) {
        for (const src of tile.mergedFrom) {
          const ghost = this._createTileNode(src.value, src.prevR, src.prevC, ['is-ghost']);
          frag.appendChild(ghost);
          ghosts.push(ghost);
          transitions.push({ el: ghost, r: tile.r, c: tile.c, fadeOut: true });
        }
        const mergedEl = this._createTileNode(tile.value, tile.r, tile.c, ['is-merged']);
        frag.appendChild(mergedEl);
      } else if (allowAnim && tile.isNew) {
        const newEl = this._createTileNode(tile.value, tile.r, tile.c, ['is-new']);
        frag.appendChild(newEl);
      } else {
        const startR = allowAnim && tile.prevR !== null ? tile.prevR : tile.r;
        const startC = allowAnim && tile.prevC !== null ? tile.prevC : tile.c;
        const el = this._createTileNode(tile.value, startR, startC);
        frag.appendChild(el);
        if (allowAnim && (startR !== tile.r || startC !== tile.c)) {
          transitions.push({ el, r: tile.r, c: tile.c, fadeOut: false });
        }
      }
    }

    this.el.tileLayer.replaceChildren(frag);

    if (transitions.length > 0) {
      // 单次批量布局读取，确保下一帧即刻平滑启动 GPU 滑移
      void this.el.tileLayer.offsetWidth;
      for (const item of transitions) {
        item.el.classList.add('is-anim');
        item.el.style.setProperty('--r', String(item.r));
        item.el.style.setProperty('--c', String(item.c));
        item.el.dataset.r = String(item.r);
        item.el.dataset.c = String(item.c);
        if (item.fadeOut) item.el.style.opacity = '0';
      }
    }

    if (ghosts.length > 0) {
      const timer = setTimeout(() => {
        if (token !== this.renderToken) return;
        for (const g of ghosts) g.remove();
      }, 175);
      this.cleanupTimers.push(timer);
    }
  }

  _renderMergeFx(moveRes) {
    if (!this.el.fxLayer) return;
    this.el.fxLayer.replaceChildren();
    if (!moveRes.merges || moveRes.merges.length === 0) return;

    const token = this.renderToken;
    const frag = this.doc.createDocumentFragment();
    for (const m of moveRes.merges) {
      const color = getTierColor(m.value);

      const wave = this.doc.createElement('div');
      wave.className = 'f2-shockwave';
      wave.style.setProperty('--r', String(m.r));
      wave.style.setProperty('--c', String(m.c));
      wave.style.setProperty('--wave-color', color);
      frag.appendChild(wave);

      const floatVal = this.doc.createElement('div');
      floatVal.className = 'f2-float-score';
      floatVal.style.setProperty('--r', String(m.r));
      floatVal.style.setProperty('--c', String(m.c));
      floatVal.textContent = `+${m.value}`;
      frag.appendChild(floatVal);

      if (m.value >= 32) {
        const count = m.value >= 512 ? 18 : 11;
        this.fx.burstAtCell(m.r, m.c, this.game.size, color, count, m.value >= 512 ? 1.2 : 0.9);
      }
    }

    this.el.fxLayer.appendChild(frag);
    const timer = setTimeout(() => {
      if (token === this.renderToken) {
        this.el.fxLayer.replaceChildren();
      }
    }, 720);
    this.cleanupTimers.push(timer);
  }

  _updateHud(scoreGain = 0) {
    const stats = this.game.getStats();
    const tierInfo = getTierInfo(stats.maxTile || 2);

    if (this.el.scoreVal) this.el.scoreVal.textContent = stats.score.toLocaleString('en-US');

    if (this.el.scoreDelta && scoreGain > 0) {
      this.el.scoreDelta.textContent = `+${scoreGain}`;
      this.el.scoreDelta.classList.remove('is-pop');
      void this.el.scoreDelta.offsetWidth;
      this.el.scoreDelta.classList.add('is-pop');
    }

    const bestShown =
      this.game.size === 5
        ? Math.max(this.progress.bestScore5, stats.score)
        : Math.max(this.progress.bestScore, stats.score);

    if (this.el.bestLabel) {
      this.el.bestLabel.textContent = this.game.size === 5 ? '5×5 最高' : '4×4 最高';
    }
    if (this.el.bestVal) {
      this.el.bestVal.textContent = bestShown.toLocaleString('en-US');
    }

    if (this.el.maxTier) {
      this.el.maxTier.textContent = `最高 ${stats.maxTile || 2} · ${tierInfo.name}`;
    }

    if (this.el.comboBadge) {
      const showCombo = stats.comboChain >= 2;
      this.el.comboBadge.hidden = !showCombo;
      if (showCombo) this.el.comboBadge.textContent = `连合 ×${stats.comboChain}`;
    }

    if (this.el.tierFill) {
      const targetExp = stats.reached2048 ? 13 : 11; // 2048 = 2^11, 8192 = 2^13
      const curExp = Math.max(1, Math.log2(Math.max(2, stats.maxTile || 2)));
      const pct = Math.min(100, Math.max(8, Math.round((curExp / targetExp) * 100)));
      this.el.tierFill.style.width = `${pct}%`;
    }

    if (this.el.goalLabel) {
      if (stats.maxTile >= 4096) this.el.goalLabel.textContent = '无尽征途 · 冲击 8192+';
      else if (stats.reached2048) this.el.goalLabel.textContent = '无尽续战 · 目标 4096';
      else this.el.goalLabel.textContent = `目标 ${VICTORY_TILE} 耀阳星核`;
    }

    if (this.el.movesLabel) {
      this.el.movesLabel.textContent = `${stats.moves} 步`;
    }
  }

  _renderPips(container, current, max) {
    if (!container) return;
    const frag = this.doc.createDocumentFragment();
    for (let i = 0; i < max; i++) {
      const pip = this.doc.createElement('span');
      pip.className = i < current ? 'f2-pip is-filled' : 'f2-pip';
      frag.appendChild(pip);
    }
    container.replaceChildren(frag);
  }

  _updateTools() {
    const canUndo = this.game.canUndo();
    const purgeState = this.game.canPurgeSmall();
    const canSwap = this.game.canSwap();

    if (this.el.toolUndo) this.el.toolUndo.disabled = !canUndo;
    if (this.el.undoSub) this.el.undoSub.textContent = `充能 ${this.game.undoCharges}/${MAX_UNDO_CHARGES}`;
    this._renderPips(this.el.undoPips, this.game.undoCharges, MAX_UNDO_CHARGES);

    if (this.el.toolPurge) this.el.toolPurge.disabled = !purgeState.ok;
    if (this.el.purgeSub) {
      this.el.purgeSub.textContent = purgeState.ok
        ? `可清 ${purgeState.smallCount} 格`
        : `充能 ${this.game.purgeCharges}/${MAX_PURGE_CHARGES}`;
    }
    this._renderPips(this.el.purgePips, this.game.purgeCharges, MAX_PURGE_CHARGES);

    if (this.el.toolSwap) this.el.toolSwap.disabled = !canSwap;
    if (this.el.swapSub) {
      this.el.swapSub.textContent = this.swapMode
        ? '请点选两格'
        : `充能 ${this.game.swapCharges}/${MAX_SWAP_CHARGES}`;
    }
    this._renderPips(this.el.swapPips, this.game.swapCharges, MAX_SWAP_CHARGES);

    if (this.el.toolHint) this.el.toolHint.disabled = !this.game.hasMoves();
  }

  _openRulesDialog() {
    if (this.el.careerBest4) this.el.careerBest4.textContent = this.progress.bestScore.toLocaleString('en-US');
    if (this.el.careerBest5) this.el.careerBest5.textContent = this.progress.bestScore5.toLocaleString('en-US');
    if (this.el.careerTile) this.el.careerTile.textContent = String(this.progress.bestTile || 0);
    if (this.el.careerWins) this.el.careerWins.textContent = `${this.progress.wins2048} 次`;
    if (this.el.rulesDialog && !this.el.rulesDialog.open) {
      this.el.rulesDialog.showModal();
    }
  }

  _openVictoryDialog() {
    const stats = this.game.getStats();
    if (this.el.winScore) this.el.winScore.textContent = stats.score.toLocaleString('en-US');
    if (this.el.winMoves) this.el.winMoves.textContent = String(stats.moves);
    if (this.el.winCombo) this.el.winCombo.textContent = `×${stats.bestCombo}`;
    if (this.el.victoryDialog && !this.el.victoryDialog.open) {
      this.el.victoryDialog.showModal();
    }
  }

  _openGameOverDialog() {
    const stats = this.game.getStats();
    const modeLabel =
      stats.mode === 'daily'
        ? `每日同局 (${stats.dailyKey}) · 合阵结算`
        : stats.mode === 'wide'
          ? '宽域 5×5 · 合阵结算'
          : '经典 4×4 · 合阵结算';

    if (this.el.overMode) this.el.overMode.textContent = modeLabel;
    if (this.el.overScore) this.el.overScore.textContent = stats.score.toLocaleString('en-US');
    if (this.el.overNewBest) this.el.overNewBest.hidden = !this.newBestThisRun;
    if (this.el.overTile) this.el.overTile.textContent = String(stats.maxTile || 2);
    if (this.el.overMoves) this.el.overMoves.textContent = String(stats.moves);
    if (this.el.overCombo) this.el.overCombo.textContent = `×${stats.bestCombo}`;
    if (this.el.overSwitch) {
      this.el.overSwitch.textContent = stats.mode === 'wide' ? '切换经典 4×4' : '切换宽域 5×5';
    }

    // 若仍保有战术道具充能，允许玩家在定格弹窗中直接挽救破局！
    const showUndo = this.game.canUndo();
    const showPurge = this.game.canPurgeSmall().ok;
    const showSwap = this.game.canSwap();
    if (this.el.overUndo) this.el.overUndo.hidden = !showUndo;
    if (this.el.overPurge) this.el.overPurge.hidden = !showPurge;
    if (this.el.overSwap) this.el.overSwap.hidden = !showSwap;
    if (this.el.rescueRow) this.el.rescueRow.hidden = !(showUndo || showPurge || showSwap);

    if (this.el.overDialog && !this.el.overDialog.open) {
      this.el.overDialog.showModal();
    }
  }
}

export function bootstrapFusion2048() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const app = new Fusion2048App(document);
  if (
    'serviceWorker' in navigator &&
    (window.location.protocol === 'https:' || window.location.protocol === 'http:')
  ) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
  return app;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => bootstrapFusion2048(), { once: true });
  } else {
    bootstrapFusion2048();
  }
}
