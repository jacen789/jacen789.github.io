import {
  SweepZeroGame,
  DIFFICULTIES,
  DAILY_DIFFICULTY,
  getDailyKey,
  getDailyDisplayDate,
} from './engine.js';
import { SweepZeroAudio } from './audio.js';

export const STORAGE_KEY = 'sweep_zero_v1';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function createDefaultStats() {
  return {
    bestTimes: { easy: null, medium: null, hard: null },
    wins: 0,
    streak: 0,
    gamesPlayed: 0,
    pureBestTimes: { easy: null, medium: null, hard: null },
    dailyBest: {},
    pureWins: 0,
    shieldEnabled: true,
    muted: false,
  };
}

export function loadStats(storage) {
  const base = createDefaultStats();
  const target = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return base;
  try {
    const raw = target.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;

    const readNumOrNull = (val) => (typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : null);
    const readCount = (val) => (typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0);

    return {
      bestTimes: {
        easy: readNumOrNull(parsed.bestTimes?.easy),
        medium: readNumOrNull(parsed.bestTimes?.medium),
        hard: readNumOrNull(parsed.bestTimes?.hard),
      },
      wins: readCount(parsed.wins),
      streak: readCount(parsed.streak),
      gamesPlayed: readCount(parsed.gamesPlayed),
      pureBestTimes: {
        easy: readNumOrNull(parsed.pureBestTimes?.easy),
        medium: readNumOrNull(parsed.pureBestTimes?.medium),
        hard: readNumOrNull(parsed.pureBestTimes?.hard),
      },
      dailyBest: parsed.dailyBest && typeof parsed.dailyBest === 'object' ? { ...parsed.dailyBest } : {},
      pureWins: readCount(parsed.pureWins),
      shieldEnabled: typeof parsed.shieldEnabled === 'boolean' ? parsed.shieldEnabled : true,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : false,
    };
  } catch {
    return base;
  }
}

export function saveStats(stats, storage) {
  const target = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return false;
  try {
    target.setItem(STORAGE_KEY, JSON.stringify(stats));
    return true;
  } catch {
    return false;
  }
}

export function recordGameResult(stats, {
  difficulty = 'medium',
  mode = 'standard',
  dailyKey = null,
  won = false,
  elapsedSeconds = 0,
  isPureExpert = false,
} = {}) {
  const next = {
    ...createDefaultStats(),
    ...stats,
    bestTimes: { ...createDefaultStats().bestTimes, ...(stats?.bestTimes || {}) },
    pureBestTimes: { ...createDefaultStats().pureBestTimes, ...(stats?.pureBestTimes || {}) },
    dailyBest: { ...(stats?.dailyBest || {}) },
  };

  next.gamesPlayed += 1;
  let isNewBest = false;
  let isNewPureBest = false;
  let isNewDailyBest = false;

  const cleanSec = Math.max(0.1, Math.round(elapsedSeconds * 10) / 10);

  if (won) {
    next.wins += 1;
    next.streak += 1;
    if (isPureExpert) {
      next.pureWins += 1;
    }

    if (mode === 'daily' && dailyKey) {
      const prevDaily = next.dailyBest[dailyKey];
      if (!prevDaily || cleanSec < prevDaily.time) {
        next.dailyBest[dailyKey] = { time: cleanSec, pure: isPureExpert };
        isNewDailyBest = true;
      }
    }

    if (Object.prototype.hasOwnProperty.call(next.bestTimes, difficulty)) {
      const prevBest = next.bestTimes[difficulty];
      if (prevBest === null || cleanSec < prevBest) {
        next.bestTimes[difficulty] = cleanSec;
        isNewBest = true;
      }
      if (isPureExpert) {
        const prevPure = next.pureBestTimes[difficulty];
        if (prevPure === null || cleanSec < prevPure) {
          next.pureBestTimes[difficulty] = cleanSec;
          isNewPureBest = true;
        }
      }
    }
  } else {
    next.streak = 0;
  }

  return {
    stats: next,
    isNewBest,
    isNewPureBest,
    isNewDailyBest,
  };
}

export function formatTime(seconds, showTenths = false) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '--:--';
  }
  const totalSec = showTenths ? Math.floor(seconds) : Math.floor(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const base = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  if (!showTenths) return base;
  const tenths = Math.floor((seconds - totalSec) * 10 + 1e-6);
  return `${base}.${tenths}`;
}

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function createFlagSvg(shieldSaved = false) {
  const svg = createSvgElement('svg', {
    viewBox: '0 0 32 32',
    class: 'sz-cell-svg',
    'aria-hidden': 'true',
  });

  if (shieldSaved) {
    svg.appendChild(createSvgElement('polygon', {
      points: '16,2 28,9 28,23 16,30 4,23 4,9',
      fill: 'rgba(245, 158, 11, 0.14)',
      stroke: '#f59e0b',
      'stroke-width': '2',
      'stroke-dasharray': '5 2',
    }));
  }

  // Brass pedestal
  svg.appendChild(createSvgElement('ellipse', {
    cx: '16',
    cy: '25.5',
    rx: '7.5',
    ry: '2.5',
    fill: 'rgba(226, 168, 75, 0.35)',
    stroke: '#e2a84b',
    'stroke-width': '1.3',
  }));
  // Pole
  svg.appendChild(createSvgElement('line', {
    x1: '13',
    y1: '24.5',
    x2: '13',
    y2: '6.5',
    stroke: '#f8d483',
    'stroke-width': '2.4',
    'stroke-linecap': 'round',
  }));
  // Pennant
  svg.appendChild(createSvgElement('path', {
    d: 'M14 7 L26 11.8 L14 16.8 Z',
    fill: shieldSaved ? '#f59e0b' : '#e2a84b',
    stroke: '#f8d483',
    'stroke-width': '1',
    'stroke-linejoin': 'round',
  }));

  return svg;
}

function createMineSvg(detonated = false) {
  const svg = createSvgElement('svg', {
    viewBox: '0 0 32 32',
    class: 'sz-cell-svg',
    'aria-hidden': 'true',
  });

  const spikes = createSvgElement('g', {
    stroke: detonated ? '#fda4af' : '#f43f5e',
    'stroke-width': '2.4',
    'stroke-linecap': 'round',
  });
  const lines = [
    [16, 4, 16, 28],
    [4, 16, 28, 16],
    [7.5, 7.5, 24.5, 24.5],
    [24.5, 7.5, 7.5, 24.5],
  ];
  for (const [x1, y1, x2, y2] of lines) {
    spikes.appendChild(createSvgElement('line', { x1, y1, x2, y2 }));
  }
  svg.appendChild(spikes);

  svg.appendChild(createSvgElement('circle', {
    cx: '16',
    cy: '16',
    r: '7.6',
    fill: '#1e293b',
    stroke: detonated ? '#fff1f2' : '#cbd5e1',
    'stroke-width': '1.6',
  }));
  svg.appendChild(createSvgElement('circle', {
    cx: '16',
    cy: '16',
    r: '4.1',
    fill: detonated ? '#fff1f2' : '#f43f5e',
  }));
  svg.appendChild(createSvgElement('circle', {
    cx: '14.3',
    cy: '14.3',
    r: '1.4',
    fill: '#fda4af',
  }));

  return svg;
}

function createMisflagSvg() {
  const svg = createFlagSvg(false);
  svg.appendChild(createSvgElement('line', {
    x1: '6',
    y1: '6',
    x2: '26',
    y2: '26',
    stroke: '#f43f5e',
    'stroke-width': '3',
    'stroke-linecap': 'round',
  }));
  svg.appendChild(createSvgElement('line', {
    x1: '26',
    y1: '6',
    x2: '6',
    y2: '26',
    stroke: '#f43f5e',
    'stroke-width': '3',
    'stroke-linecap': 'round',
  }));
  return svg;
}

function installDialogLightDismissFallback(dialog) {
  if (!dialog) return;
  if (typeof HTMLDialogElement === 'undefined') return;
  if ('closedBy' in HTMLDialogElement.prototype) return;

  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const isDialogContent = (
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width
    );
    if (isDialogContent) return;
    dialog.close();
  });
}

export class SweepZeroApp {
  constructor() {
    this.stats = loadStats();
    this.audio = new SweepZeroAudio();
    this.audio.setMuted(this.stats.muted);

    this.game = new SweepZeroGame();
    this.flagMode = false;
    this.activeHint = null;
    this.focusedCoord = { row: 0, col: 0 };
    this.cellEls = [];
    this.lastTapInfo = null;
    this.longPressTimer = null;
    this.longPressTriggered = false;
    this.longPressStart = null;

    // Timer state
    this.elapsedMs = 0;
    this.timerStartPerf = null;
    this.timerInterval = null;
    this.timerPaused = false;

    this._cacheElements();
    this._bindEvents();
    this._registerServiceWorker();

    const params = new URLSearchParams(window.location.search);
    const urlMode = params.get('mode') === 'daily' ? 'daily' : 'standard';
    const urlDiff = params.get('diff');
    const initialDiff = DIFFICULTIES[urlDiff] ? urlDiff : 'medium';

    this.startNewGame({
      mode: urlMode,
      difficulty: urlMode === 'daily' ? DAILY_DIFFICULTY : initialDiff,
      syncUrl: false,
    });
  }

  _cacheElements() {
    this.els = {
      diffBtns: [...document.querySelectorAll('.sz-diff-btn')],
      dailyTag: document.getElementById('sz-daily-tag'),
      restartBtn: document.getElementById('sz-restart-btn'),
      rulesBtn: document.getElementById('sz-rules-btn'),
      muteBtn: document.getElementById('sz-mute-btn'),
      minesVal: document.getElementById('sz-mines-val'),
      minesPill: document.querySelector('.sz-stat-pill--mines'),
      shieldBtn: document.getElementById('sz-shield-btn'),
      shieldText: document.getElementById('sz-shield-text'),
      progressVal: document.getElementById('sz-progress-val'),
      progressFill: document.getElementById('sz-progress-fill'),
      timerVal: document.getElementById('sz-timer-val'),
      bestVal: document.getElementById('sz-best-val'),
      banner: document.getElementById('sz-banner'),
      bannerBadge: document.getElementById('sz-banner-badge'),
      bannerText: document.getElementById('sz-banner-text'),
      stage: document.getElementById('sz-stage'),
      deckFrame: document.getElementById('sz-deck-frame'),
      board: document.getElementById('sz-board'),
      modeRevealBtn: document.getElementById('sz-mode-reveal'),
      modeFlagBtn: document.getElementById('sz-mode-flag'),
      hintBtn: document.getElementById('sz-hint-btn'),
      careerBtn: document.getElementById('sz-career-btn'),
      careerSummary: document.getElementById('sz-career-summary'),
      rulesDialog: document.getElementById('sz-rules-dialog'),
      rulesRecords: document.getElementById('sz-rules-records'),
      summaryDialog: document.getElementById('sz-summary-dialog'),
      summaryEyebrow: document.getElementById('sz-summary-eyebrow'),
      summaryTitle: document.getElementById('sz-summary-title'),
      summaryBadges: document.getElementById('sz-summary-badges'),
      summaryNote: document.getElementById('sz-summary-note'),
      summaryGrid: document.getElementById('sz-summary-grid'),
      summaryRetryBtn: document.getElementById('sz-summary-retry-btn'),
      summaryNextBtn: document.getElementById('sz-summary-next-btn'),
    };
  }

  _bindEvents() {
    installDialogLightDismissFallback(this.els.rulesDialog);
    installDialogLightDismissFallback(this.els.summaryDialog);

    // Pause timer while rules modal is open
    this.els.rulesDialog.addEventListener('close', () => {
      this._resumeTimer();
    });

    // Difficulty / Daily mode switches
    for (const btn of this.els.diffBtns) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode === 'daily' ? 'daily' : 'standard';
        const diff = btn.dataset.diff || 'medium';
        this.startNewGame({ mode, difficulty: diff, syncUrl: true });
      });
    }

    this.els.restartBtn.addEventListener('click', () => {
      this.startNewGame({
        mode: this.game.mode,
        difficulty: this.game.difficulty,
        syncUrl: false,
      });
    });

    this.els.rulesBtn.addEventListener('click', () => this._openRulesDialog());
    this.els.careerBtn.addEventListener('click', () => {
      if (this.game.status === 'won' || this.game.status === 'lost') {
        this._openSummaryDialog(this.lastResultFlags || {});
      } else {
        this._openRulesDialog();
      }
    });

    this.els.muteBtn.addEventListener('click', () => this._toggleMute());
    this.els.shieldBtn.addEventListener('click', () => this._toggleShield());

    this.els.modeRevealBtn.addEventListener('click', () => this._setFlagMode(false));
    this.els.modeFlagBtn.addEventListener('click', () => this._setFlagMode(true));
    this.els.hintBtn.addEventListener('click', () => this.triggerLogicalHint());

    this.els.summaryRetryBtn.addEventListener('click', () => {
      this.els.summaryDialog.close();
      this.startNewGame({
        mode: this.game.mode,
        difficulty: this.game.difficulty,
        syncUrl: false,
      });
    });

    this.els.summaryNextBtn.addEventListener('click', () => {
      this.els.summaryDialog.close();
      const target = this._getNextChallengeTarget();
      this.startNewGame({ mode: target.mode, difficulty: target.difficulty, syncUrl: true });
    });

    // Board delegated pointer, click, dblclick, contextmenu & arrow navigation
    const board = this.els.board;
    board.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      const cellEl = event.target.closest('.sz-cell');
      if (!cellEl) return;
      const r = Number(cellEl.dataset.row);
      const c = Number(cellEl.dataset.col);
      this._handleSecondaryAction(r, c);
    });

    board.addEventListener('click', (event) => {
      if (this.longPressTriggered) {
        this.longPressTriggered = false;
        return;
      }
      const cellEl = event.target.closest('.sz-cell');
      if (!cellEl) return;
      const r = Number(cellEl.dataset.row);
      const c = Number(cellEl.dataset.col);
      this._setFocusedCoord(r, c, false);
      this._handlePrimaryAction(r, c, { shiftKey: event.shiftKey });
    });

    board.addEventListener('pointerdown', (event) => {
      if (event.pointerType !== 'touch') return;
      const cellEl = event.target.closest('.sz-cell');
      if (!cellEl) return;
      const r = Number(cellEl.dataset.row);
      const c = Number(cellEl.dataset.col);
      const cell = this.game.getCell(r, c);
      if (!cell || cell.revealed) return;

      this._clearLongPress();
      this.longPressTriggered = false;
      this.longPressStart = { x: event.clientX, y: event.clientY };
      this.longPressTimer = window.setTimeout(() => {
        this.longPressTriggered = true;
        this.longPressTimer = null;
        if (navigator.vibrate) navigator.vibrate(18);
        this._handleFlagToggle(r, c);
      }, 340);
    });

    board.addEventListener('pointermove', (event) => {
      if (!this.longPressTimer || !this.longPressStart) return;
      const dx = event.clientX - this.longPressStart.x;
      const dy = event.clientY - this.longPressStart.y;
      if (dx * dx + dy * dy > 100) {
        this._clearLongPress();
      }
    });

    board.addEventListener('pointerup', () => this._clearLongPress());
    board.addEventListener('pointercancel', () => this._clearLongPress());

    board.addEventListener('keydown', (event) => {
      const cellEl = event.target.closest('.sz-cell');
      if (!cellEl) return;
      const r = Number(cellEl.dataset.row);
      const c = Number(cellEl.dataset.col);

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        this._setFocusedCoord(Math.max(0, r - 1), c, true);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        this._setFocusedCoord(Math.min(this.game.rows - 1, r + 1), c, true);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        this._setFocusedCoord(r, Math.max(0, c - 1), true);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        this._setFocusedCoord(r, Math.min(this.game.cols - 1, c + 1), true);
      } else if ((event.key === 'Enter' || event.key === ' ') && event.shiftKey) {
        event.preventDefault();
        this._handleSecondaryAction(r, c);
      }
    });

    // Global keyboard shortcuts
    window.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const rulesOpen = this.els.rulesDialog.open;
      const summaryOpen = this.els.summaryDialog.open;

      const key = event.key.toLowerCase();
      if (key === 'r') {
        event.preventDefault();
        if (rulesOpen) this.els.rulesDialog.close();
        if (summaryOpen) this.els.summaryDialog.close();
        this.startNewGame({
          mode: this.game.mode,
          difficulty: this.game.difficulty,
          syncUrl: false,
        });
        return;
      }

      if (rulesOpen || summaryOpen) return;

      if (key === 'f') {
        event.preventDefault();
        this._setFlagMode(!this.flagMode);
      } else if (key === 'h') {
        event.preventDefault();
        this.triggerLogicalHint();
      } else if (key === 'm') {
        event.preventDefault();
        this._toggleMute();
      } else if (event.key === '?' || (event.key === '/' && event.shiftKey)) {
        event.preventDefault();
        this._openRulesDialog();
      }
    });

    // Visibility pause/resume for accurate timer
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this._pauseTimer();
      } else if (!this.els.rulesDialog.open && !this.els.summaryDialog.open) {
        this._resumeTimer();
      }
    });

    // Responsive board sizing
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this._updateBoardMetrics());
      this.resizeObserver.observe(this.els.stage);
    }
    window.addEventListener('resize', () => this._updateBoardMetrics());
  }

  _clearLongPress() {
    if (this.longPressTimer !== null) {
      window.clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
    this.longPressStart = null;
  }

  _registerServiceWorker() {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }

  startNewGame({ mode = 'standard', difficulty = 'medium', syncUrl = false } = {}) {
    this._stopTimer();
    this.elapsedMs = 0;
    this.timerStartPerf = null;
    this.timerPaused = false;
    this.activeHint = null;
    this.lastTapInfo = null;
    this.lastResultFlags = null;

    this.game.start({
      mode,
      difficulty,
      shieldEnabled: this.stats.shieldEnabled,
    });

    if (syncUrl && typeof window !== 'undefined' && window.history?.replaceState) {
      const url = new URL(window.location.href);
      if (mode === 'daily') {
        url.searchParams.set('mode', 'daily');
        url.searchParams.delete('diff');
      } else {
        url.searchParams.delete('mode');
        if (difficulty !== 'medium') {
          url.searchParams.set('diff', difficulty);
        } else {
          url.searchParams.delete('diff');
        }
      }
      window.history.replaceState({}, '', url.search ? `${url.pathname}${url.search}` : url.pathname);
    }

    this.focusedCoord = {
      row: Math.floor(this.game.rows / 2),
      col: Math.floor(this.game.cols / 2),
    };

    this.els.deckFrame.classList.remove('is-victory', 'is-defeat', 'is-shield-flash');
    this._syncModeControls();
    this._buildBoardDom();
    this._updateBoardMetrics();
    this._renderAllCells();
    this._updateHud();

    const modeHint = mode === 'daily'
      ? `今日星域 (${getDailyDisplayDate()}) 已就绪 · 首击必开 3×3 安全区`
      : '首击必开 3×3 安全区 · 左键排雷 · 右键插旗 · 点击已满足数字一键连锁展开';
    this._setBanner('idle', mode === 'daily' ? '每日挑战' : '雷达待命', modeHint);
  }

  _syncModeControls() {
    for (const btn of this.els.diffBtns) {
      const btnMode = btn.dataset.mode === 'daily' ? 'daily' : 'standard';
      const btnDiff = btn.dataset.diff;
      const active = btnMode === this.game.mode && (btnMode === 'daily' || btnDiff === this.game.difficulty);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    const isDaily = this.game.mode === 'daily';
    this.els.dailyTag.hidden = !isDaily;
    if (isDaily) {
      this.els.dailyTag.textContent = `每日 ${getDailyDisplayDate().slice(5)}`;
    }

    this.els.muteBtn.setAttribute('aria-pressed', String(this.stats.muted));
    this.els.muteBtn.textContent = this.stats.muted ? '✕' : '♪';
    this._setFlagMode(this.flagMode, false);
  }

  _buildBoardDom() {
    const board = this.els.board;
    board.style.setProperty('--cols', String(this.game.cols));
    board.style.setProperty('--rows', String(this.game.rows));

    const frag = document.createDocumentFragment();
    this.cellEls = new Array(this.game.totalCells);

    for (let r = 0; r < this.game.rows; r += 1) {
      for (let c = 0; c < this.game.cols; c += 1) {
        const idx = r * this.game.cols + c;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sz-cell is-hidden';
        btn.setAttribute('role', 'gridcell');
        btn.dataset.row = String(r);
        btn.dataset.col = String(c);
        btn.tabIndex = (r === this.focusedCoord.row && c === this.focusedCoord.col) ? 0 : -1;
        this.cellEls[idx] = btn;
        frag.appendChild(btn);
      }
    }

    board.replaceChildren(frag);
  }

  _updateBoardMetrics() {
    const stage = this.els.stage;
    const board = this.els.board;
    if (!stage || !board) return;

    const compact = window.innerWidth <= 520;
    const cols = this.game.cols;
    const rows = this.game.rows;

    let gap = 4;
    if (cols >= 16) gap = compact ? 2 : 3;
    else if (cols >= 12) gap = compact ? 2.5 : 4;
    else gap = compact ? 3.5 : 5;

    const framePad = compact ? 14 : 24;
    const progressReserve = compact ? 10 : 14;
    const availW = Math.max(220, stage.clientWidth - framePad);
    const availH = Math.max(220, stage.clientHeight - framePad - progressReserve);

    const maxW = (availW - gap * (cols - 1)) / cols;
    const maxH = (availH - gap * (rows - 1)) / rows;
    const maxCap = cols <= 9 ? 50 : (cols <= 12 ? 42 : 34);
    const cellSize = Math.max(18, Math.min(maxCap, Math.floor(Math.min(maxW, maxH))));
    const radius = cellSize <= 22 ? 4 : (cellSize <= 30 ? 6 : 7);

    board.style.setProperty('--cell-gap', `${gap}px`);
    board.style.setProperty('--cell-size', `${cellSize}px`);
    board.style.setProperty('--cell-radius', `${radius}px`);
  }

  _setFocusedCoord(r, c, moveFocus = false) {
    const prevIdx = this.game.indexOf(this.focusedCoord.row, this.focusedCoord.col);
    if (this.cellEls[prevIdx]) {
      this.cellEls[prevIdx].tabIndex = -1;
    }
    this.focusedCoord = { row: r, col: c };
    const nextIdx = this.game.indexOf(r, c);
    if (this.cellEls[nextIdx]) {
      this.cellEls[nextIdx].tabIndex = 0;
      if (moveFocus) this.cellEls[nextIdx].focus();
    }
  }

  _setFlagMode(enabled, announce = true) {
    this.flagMode = Boolean(enabled);
    this.els.modeRevealBtn.classList.toggle('is-active', !this.flagMode);
    this.els.modeRevealBtn.setAttribute('aria-pressed', String(!this.flagMode));
    this.els.modeFlagBtn.classList.toggle('is-active', this.flagMode);
    this.els.modeFlagBtn.setAttribute('aria-pressed', String(this.flagMode));
    this.els.board.classList.toggle('is-flag-mode', this.flagMode);

    if (announce && (this.game.status === 'ready' || this.game.status === 'playing')) {
      this._setBanner(
        this.flagMode ? 'mine' : 'idle',
        this.flagMode ? '插旗模式' : '排雷模式',
        this.flagMode
          ? '当前点按未开格将直接插旗 / 取消标旗 · 按 F 切回排雷探测'
          : '当前点按未开格执行安全排雷 · 点击已满足数字一键连锁展开'
      );
    }
  }

  _toggleMute() {
    this.stats.muted = !this.stats.muted;
    this.audio.setMuted(this.stats.muted);
    saveStats(this.stats);
    this.els.muteBtn.setAttribute('aria-pressed', String(this.stats.muted));
    this.els.muteBtn.textContent = this.stats.muted ? '✕' : '♪';
  }

  _toggleShield() {
    const nextEnabled = !this.stats.shieldEnabled;
    this.stats.shieldEnabled = nextEnabled;
    saveStats(this.stats);

    if (this.game.status === 'ready') {
      this.game.setShieldEnabled(nextEnabled);
      this._updateHud();
      this._setBanner(
        nextEnabled ? 'shield' : 'mine',
        nextEnabled ? '能量护盾开启' : '纯粹专家模式',
        nextEnabled
          ? '本局配备 1 次能量护盾：可吸收 1 次误触并自动标雷'
          : '已关闭能量护盾：无容错通关将解锁「纯粹专家纪录」徽章'
      );
    } else {
      this._updateHud();
      this._setBanner(
        'idle',
        '下局生效',
        nextEnabled
          ? '能量护盾偏好已开启，将于下一局开始时自动装配'
          : '纯粹专家偏好已开启，将于下一局关闭护盾生效（按 R 立即重开）'
      );
    }
  }

  _handlePrimaryAction(r, c, { shiftKey = false } = {}) {
    if (this.game.status === 'won' || this.game.status === 'lost') return;
    const cell = this.game.getCell(r, c);
    if (!cell) return;

    if (!cell.revealed) {
      if (this.flagMode) {
        this._handleFlagToggle(r, c);
      } else {
        this._handleReveal(r, c);
      }
      return;
    }

    // 已揭开的数字格：Shift+点击快速插旗 / 满足条件一键连锁展开 / 双击快速插旗
    if (cell.adjacentMines > 0) {
      if (shiftKey) {
        this._handleQuickAutoFlag(r, c);
        return;
      }

      if (this.game.isChordReady(r, c)) {
        this._handleChord(r, c);
        return;
      }

      const now = performance.now();
      const isDoubleTap = (
        this.lastTapInfo &&
        this.lastTapInfo.row === r &&
        this.lastTapInfo.col === c &&
        now - this.lastTapInfo.at < 380
      );
      this.lastTapInfo = { row: r, col: c, at: now };

      if (isDoubleTap) {
        this.lastTapInfo = null;
        this._handleQuickAutoFlag(r, c);
        return;
      }

      if (this.game.isQuickFlagReady(r, c)) {
        this._nudgeCell(r, c);
        this._setBanner(
          'mine',
          '快速标旗就绪',
          `格 (${r + 1},${c + 1}) 剩余未开格恰等于未标雷数：双击或右键 / Shift+点击可一键标旗`
        );
      } else {
        this._nudgeCell(r, c);
        this.audio.playError();
      }
    }
  }

  _handleSecondaryAction(r, c) {
    if (this.game.status === 'won' || this.game.status === 'lost') return;
    const cell = this.game.getCell(r, c);
    if (!cell) return;

    if (!cell.revealed) {
      this._handleFlagToggle(r, c);
      return;
    }

    if (cell.adjacentMines > 0) {
      if (this.game.isQuickFlagReady(r, c)) {
        this._handleQuickAutoFlag(r, c);
      } else if (this.game.isChordReady(r, c)) {
        this._handleChord(r, c);
      } else {
        this._nudgeCell(r, c);
        this.audio.playError();
      }
    }
  }

  _handleReveal(r, c) {
    const wasReady = this.game.status === 'ready';
    const result = this.game.reveal(r, c);
    if (!result.ok) {
      if (result.reason === 'flagged') {
        this._nudgeCell(r, c);
        this.audio.playError();
      }
      return;
    }

    this.activeHint = null;
    if (wasReady && this.game.status === 'playing') {
      this._startTimer();
    }

    if (result.action === 'shield_absorb') {
      this.audio.playShieldAbsorb();
      this._triggerShieldFeedback(r, c);
      this._renderAllCells({ popFlagSet: new Set([this.game.indexOf(r, c)]) });
      this._updateHud();
      return;
    }

    if (result.action === 'detonate') {
      this._handleGameOver(false, result);
      return;
    }

    this.audio.playReveal(result.revealedCells.length, result.maxWave);
    const waveSet = new Set(result.revealedCells.map((item) => this.game.indexOf(item.row, item.col)));
    const popFlagSet = new Set(result.autoFlaggedCells.map((item) => this.game.indexOf(item.row, item.col)));
    this._renderAllCells({ waveSet, popFlagSet });
    this._updateHud();

    if (result.won) {
      this._handleGameOver(true, result);
    } else if (wasReady) {
      this._setBanner(
        'safe',
        '星域展开',
        `首击安全展开 ${result.revealedCells.length} 格 · 遇阻时按 H 可获取纯确定性逻辑推导`
      );
    }
  }

  _handleChord(r, c) {
    const result = this.game.chord(r, c);
    if (!result.ok) {
      this._nudgeCell(r, c);
      this.audio.playError();
      return;
    }

    this.activeHint = null;

    if (result.action === 'detonate') {
      this._handleGameOver(false, result);
      return;
    }

    const waveSet = new Set(result.revealedCells.map((item) => this.game.indexOf(item.row, item.col)));
    const popFlagSet = new Set([
      ...result.autoFlaggedCells.map((item) => this.game.indexOf(item.row, item.col)),
      ...result.shieldAbsorbedCells.map((item) => this.game.indexOf(item.row, item.col)),
    ]);

    if (result.shieldAbsorbedCells.length > 0) {
      this.audio.playShieldAbsorb();
      const firstShield = result.shieldAbsorbedCells[0];
      this._triggerShieldFeedback(firstShield.row, firstShield.col);
    } else {
      this.audio.playChord(result.revealedCells.length, result.maxWave);
      this._setBanner(
        'safe',
        '连锁展开',
        `格 (${r + 1},${c + 1}) 连锁扫清 ${result.revealedCells.length} 格安全区域`
      );
    }

    this._renderAllCells({ waveSet, popFlagSet });
    this._updateHud();

    if (result.won) {
      this._handleGameOver(true, result);
    }
  }

  _handleQuickAutoFlag(r, c) {
    const result = this.game.quickAutoFlag(r, c);
    if (!result.ok) {
      this._nudgeCell(r, c);
      this.audio.playError();
      return;
    }

    this.activeHint = null;
    this.audio.playFlag(true);
    const popFlagSet = new Set(result.flaggedCells.map((item) => this.game.indexOf(item.row, item.col)));
    this._renderAllCells({ popFlagSet });
    this._updateHud();
    this._setBanner(
      'mine',
      '快速标旗',
      `已沿格 (${r + 1},${c + 1}) 一键标记 ${result.flaggedCells.length} 处必雷坐标`
    );
  }

  _handleFlagToggle(r, c) {
    const result = this.game.toggleFlag(r, c);
    if (!result.ok) {
      if (result.reason === 'shield_locked') {
        this._nudgeCell(r, c);
        this.audio.playError();
        this._setBanner('shield', '护盾锁定', `格 (${r + 1},${c + 1}) 已经由能量护盾确认为地雷，不可误撤`);
      }
      return;
    }

    this.activeHint = null;
    this.audio.playFlag(result.flagged);
    const popFlagSet = result.flagged ? new Set([this.game.indexOf(r, c)]) : new Set();
    this._renderAllCells({ popFlagSet });
    this._updateHud();
  }

  triggerLogicalHint() {
    if (this.game.status === 'won' || this.game.status === 'lost') return;

    const move = this.game.findLogicalMove({ recordHint: true });
    if (!move) return;

    this.activeHint = move;
    this.audio.playHint(move.type);

    const toneMap = {
      safe: 'safe',
      mine: 'mine',
      guess: 'guess',
      contradiction: 'danger',
    };
    const badgeMap = {
      first_click: '起手建议',
      single_safe: '逻辑推导',
      single_mine: '逻辑推导',
      subset_safe: '联立差集',
      coupled_safe: '联立差集',
      coupled_mine: '联立差集',
      tank_safe: '多格联合',
      tank_mine: '多格联合',
      global_zero: '全局余雷',
      global_all_mines: '全局余雷',
      global_exterior_safe: '全局余雷',
      global_exterior_mine: '全局余雷',
      lowest_risk: '概率估算',
    };

    const tone = toneMap[move.type] || 'idle';
    const badge = move.type === 'contradiction' ? '冲突警告' : (badgeMap[move.rule] || '逻辑推导');
    this._setBanner(tone, badge, move.reason);

    this._renderAllCells();
    this._setFocusedCoord(move.row, move.col, false);
  }

  _triggerShieldFeedback(r, c) {
    this.els.deckFrame.classList.remove('is-shield-flash');
    void this.els.deckFrame.offsetWidth;
    this.els.deckFrame.classList.add('is-shield-flash');
    this._setBanner(
      'shield',
      '护盾拦截',
      `能量护盾吸收了格 (${r + 1},${c + 1}) 的误触并自动标雷！剩余护盾 0/1`
    );
  }

  _nudgeCell(r, c) {
    const el = this.cellEls[this.game.indexOf(r, c)];
    if (!el) return;
    el.classList.remove('is-nudge');
    void el.offsetWidth;
    el.classList.add('is-nudge');
  }

  _handleGameOver(won, result) {
    this._stopTimer();
    const elapsedSeconds = this._getElapsedSeconds();

    const record = recordGameResult(this.stats, {
      difficulty: this.game.difficulty,
      mode: this.game.mode,
      dailyKey: this.game.dailyKey,
      won,
      elapsedSeconds,
      isPureExpert: this.game.isPureExpert,
    });
    this.stats = record.stats;
    saveStats(this.stats);
    this.lastResultFlags = { ...record, elapsedSeconds, won };

    if (won) {
      this.audio.playVictory();
      this.els.deckFrame.classList.add('is-victory');
      this._setBanner(
        'win',
        '星域清空',
        `全部 ${this.game.mines} 枚深空地雷已安全隔离 · 用时 ${formatTime(elapsedSeconds, true)}`
      );
    } else {
      this.audio.playDetonate();
      this.els.deckFrame.classList.add('is-defeat');
      const det = result.detonatedCell || result.cell;
      this._setBanner(
        'danger',
        '雷区引爆',
        `触发坐标 (${det.row + 1},${det.col + 1}) 地雷 · 按 R 立即重新部署，或开启护盾容错`
      );
    }

    const waveSet = new Set((result.revealedCells || []).map((item) => this.game.indexOf(item.row, item.col)));
    const popFlagSet = new Set((result.autoFlaggedCells || []).map((item) => this.game.indexOf(item.row, item.col)));
    this._renderAllCells({ waveSet, popFlagSet });
    this._updateHud();

    window.setTimeout(() => {
      if (this.game.status === (won ? 'won' : 'lost')) {
        this._openSummaryDialog(this.lastResultFlags);
      }
    }, won ? 460 : 560);
  }

  _renderAllCells({ waveSet = null, popFlagSet = null } = {}) {
    const hintTargetSet = new Set();
    const hintSourceSet = new Set();
    if (this.activeHint) {
      for (const t of this.activeHint.targets || []) {
        hintTargetSet.add(this.game.indexOf(t.row, t.col));
      }
      for (const s of this.activeHint.sourceCells || []) {
        hintSourceSet.add(this.game.indexOf(s.row, s.col));
      }
    }

    for (let i = 0; i < this.game.cells.length; i += 1) {
      const cell = this.game.cells[i];
      const el = this.cellEls[i];
      if (!el) continue;

      const classes = ['sz-cell'];
      let ariaState = '';
      el.removeAttribute('data-num');
      el.style.removeProperty('--wave');

      if (cell.revealed) {
        classes.push('is-revealed');
        if (cell.isMine) {
          classes.push('is-mine');
          if (cell.detonated) classes.push('is-detonated');
          el.replaceChildren(createMineSvg(cell.detonated));
          ariaState = cell.detonated ? '已引爆地雷' : '地雷';
        } else if (cell.adjacentMines > 0) {
          classes.push('has-num');
          el.dataset.num = String(cell.adjacentMines);
          const span = document.createElement('span');
          span.className = 'sz-num-glyph';
          span.textContent = String(cell.adjacentMines);
          el.replaceChildren(span);

          if (this.game.status === 'playing') {
            if (this.game.isChordReady(cell.row, cell.col)) {
              classes.push('is-chordable');
            } else if (this.game.isQuickFlagReady(cell.row, cell.col)) {
              classes.push('is-quickflag-ready');
            } else if (this.game.isSatisfiedComplete(cell.row, cell.col)) {
              classes.push('is-done');
            }
          }
          ariaState = `周围 ${cell.adjacentMines} 颗雷`;
        } else {
          el.replaceChildren();
          ariaState = '安全空区';
        }

        if (waveSet && waveSet.has(i)) {
          classes.push('is-wave-in');
          el.style.setProperty('--wave', String(Math.min(cell.wave, 14)));
        }
      } else {
        classes.push('is-hidden');
        if (cell.misflagged) {
          classes.push('is-misflagged');
          el.replaceChildren(createMisflagSvg());
          ariaState = '误标旗帜';
        } else if (cell.flagged) {
          classes.push('is-flagged');
          if (cell.shieldSaved) classes.push('is-shield-saved');
          if (popFlagSet && popFlagSet.has(i)) classes.push('is-flag-pop');
          el.replaceChildren(createFlagSvg(cell.shieldSaved));
          ariaState = cell.shieldSaved ? '护盾已锁定地雷' : '已插旗';
        } else {
          el.replaceChildren();
          ariaState = '未探测';
        }
      }

      if (this.activeHint) {
        if (hintTargetSet.has(i)) {
          if (this.activeHint.type === 'safe') classes.push('is-hint-safe');
          else if (this.activeHint.type === 'mine') classes.push('is-hint-mine');
          else if (this.activeHint.type === 'guess') classes.push('is-hint-guess');
          else if (this.activeHint.type === 'contradiction') classes.push('is-hint-danger');
        } else if (hintSourceSet.has(i)) {
          classes.push('is-hint-source');
        }
      }

      el.className = classes.join(' ');
      el.setAttribute('aria-label', `第 ${cell.row + 1} 行第 ${cell.col + 1} 列，${ariaState}`);
    }
  }

  _updateHud() {
    const minesLeft = this.game.minesLeft;
    this.els.minesVal.textContent = String(minesLeft);
    this.els.minesPill.classList.toggle('is-overflagged', minesLeft < 0);

    const pct = Math.round(this.game.getProgress() * 100);
    this.els.progressVal.textContent = `${pct}%`;
    this.els.progressFill.style.inlineSize = `${pct}%`;

    // Shield pill display
    const shieldBtn = this.els.shieldBtn;
    shieldBtn.classList.remove('is-armed', 'is-spent', 'is-pure');
    if (!this.game.shieldEnabled) {
      shieldBtn.classList.add('is-pure');
      shieldBtn.setAttribute('aria-pressed', 'false');
      this.els.shieldText.textContent = '★ 纯粹专家';
    } else if (this.game.shieldsLeft > 0) {
      shieldBtn.classList.add('is-armed');
      shieldBtn.setAttribute('aria-pressed', 'true');
      this.els.shieldText.textContent = '护盾 1/1';
    } else {
      shieldBtn.classList.add('is-spent');
      shieldBtn.setAttribute('aria-pressed', 'true');
      this.els.shieldText.textContent = '护盾 0/1';
    }

    // Best time display
    let bestSec = this.stats.bestTimes[this.game.difficulty];
    if (this.game.mode === 'daily' && this.game.dailyKey) {
      bestSec = this.stats.dailyBest[this.game.dailyKey]?.time ?? null;
    }
    this.els.bestVal.textContent = `最佳 ${formatTime(bestSec)}`;
    this.els.timerVal.textContent = formatTime(this._getElapsedSeconds());
    this.els.careerSummary.textContent = `胜 ${this.stats.wins} · 连胜 ${this.stats.streak}`;
  }

  _setBanner(tone, badge, text) {
    this.els.banner.dataset.tone = tone;
    this.els.bannerBadge.textContent = badge;
    this.els.bannerText.textContent = text;
  }

  _getElapsedSeconds() {
    let total = this.elapsedMs;
    if (this.timerStartPerf !== null && !this.timerPaused) {
      total += performance.now() - this.timerStartPerf;
    }
    return total / 1000;
  }

  _startTimer() {
    this._stopTimer();
    this.elapsedMs = 0;
    this.timerPaused = false;
    this.timerStartPerf = performance.now();
    this.timerInterval = window.setInterval(() => {
      this.els.timerVal.textContent = formatTime(this._getElapsedSeconds());
    }, 150);
  }

  _pauseTimer() {
    if (this.timerStartPerf === null || this.timerPaused) return;
    this.elapsedMs += performance.now() - this.timerStartPerf;
    this.timerStartPerf = null;
    this.timerPaused = true;
  }

  _resumeTimer() {
    if (this.game.status !== 'playing' || !this.timerPaused) return;
    this.timerPaused = false;
    this.timerStartPerf = performance.now();
  }

  _stopTimer() {
    if (this.timerStartPerf !== null) {
      this.elapsedMs += performance.now() - this.timerStartPerf;
      this.timerStartPerf = null;
    }
    this.timerPaused = false;
    if (this.timerInterval !== null) {
      window.clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  _openRulesDialog() {
    this._pauseTimer();
    const recEntries = [
      ['侦察 9×9 最佳', formatTime(this.stats.bestTimes.easy)],
      ['巡航 12×12 最佳', formatTime(this.stats.bestTimes.medium)],
      ['深空 16×16 最佳', formatTime(this.stats.bestTimes.hard)],
      ['生涯胜场 / 连胜', `${this.stats.wins} / ${this.stats.streak}`],
    ];
    const frag = document.createDocumentFragment();
    for (const [label, val] of recEntries) {
      const box = document.createElement('div');
      box.className = 'sz-record-box';
      const s = document.createElement('span');
      s.textContent = label;
      const st = document.createElement('strong');
      st.textContent = val;
      box.append(s, st);
      frag.appendChild(box);
    }
    this.els.rulesRecords.replaceChildren(frag);
    if (!this.els.rulesDialog.open) {
      this.els.rulesDialog.showModal();
    }
  }

  _getNextChallengeTarget() {
    if (this.game.mode === 'daily') {
      return { mode: 'standard', difficulty: 'hard' };
    }
    if (this.game.difficulty === 'easy') {
      return { mode: 'standard', difficulty: 'medium' };
    }
    if (this.game.difficulty === 'medium') {
      return { mode: 'standard', difficulty: 'hard' };
    }
    return { mode: 'daily', difficulty: DAILY_DIFFICULTY };
  }

  _openSummaryDialog(flags = {}) {
    const summary = this.game.getSummary();
    const won = summary.status === 'won';
    const elapsedSeconds = typeof flags.elapsedSeconds === 'number'
      ? flags.elapsedSeconds
      : this._getElapsedSeconds();

    this.els.summaryEyebrow.textContent = won
      ? 'SECTOR CLEARED · 星域排雷完成'
      : 'DETONATION REPORT · 任务中止报告';
    this.els.summaryTitle.textContent = won
      ? `${summary.mode === 'daily' ? '每日挑战' : summary.difficultyLabel}星域 · 完美清空`
      : '探测触发深空地雷';

    // Badges
    const badgeFrag = document.createDocumentFragment();
    const addBadge = (text, tone) => {
      const el = document.createElement('span');
      el.className = `sz-badge sz-badge--${tone}`;
      el.textContent = text;
      badgeFrag.appendChild(el);
    };

    if (won) {
      if (flags.isNewBest || flags.isNewDailyBest) addBadge('✦ 刷新最佳用时', 'gold');
      if (summary.isPureExpert) addBadge('★ 纯粹专家纪录', 'gold');
      if (summary.hintsUsed === 0) addBadge('◈ 零提示通关', 'teal');
      if (summary.mode === 'daily') addBadge(`✦ 每日达成 ${getDailyDisplayDate()}`, 'ice');
    } else {
      addBadge(`已清空 ${Math.round(summary.progress * 100)}%`, 'coral');
      if (!summary.shieldEnabled) addBadge('无护盾纯粹局', 'gold');
    }
    this.els.summaryBadges.replaceChildren(badgeFrag);

    this.els.summaryNote.textContent = won
      ? (summary.isPureExpert
        ? '在未启用能量护盾的情况下全程零失误清空雷区，已记入纯粹专家荣誉！'
        : '所有深空地雷均已安全隔离。开局前点击「护盾」关闭容错，可冲击「纯粹专家纪录」！')
      : '可在关闭弹窗后复盘终盘地雷分布，或开启 1 次能量护盾与逻辑提示（H）再次出征。';

    const statItems = [
      ['本局用时', formatTime(elapsedSeconds, true)],
      ['星域规格', `${summary.sizeLabel} · ${summary.mines} 雷`],
      ['连锁展开', `${summary.chordsCount} 次`],
      ['逻辑提示', `${summary.hintsUsed} 次`],
      ['护盾状态', !summary.shieldEnabled ? '关闭（专家）' : (summary.shieldUsedCount > 0 ? '已吸收 1 次' : '完好 1/1')],
      ['生涯胜场 / 连胜', `${this.stats.wins} 胜 · ${this.stats.streak} 连胜`],
    ];
    const gridFrag = document.createDocumentFragment();
    for (const [label, val] of statItems) {
      const box = document.createElement('div');
      box.className = 'sz-summary-stat';
      const s = document.createElement('span');
      s.textContent = label;
      const st = document.createElement('strong');
      st.textContent = val;
      box.append(s, st);
      gridFrag.appendChild(box);
    }
    this.els.summaryGrid.replaceChildren(gridFrag);

    const nextTarget = this._getNextChallengeTarget();
    this.els.summaryNextBtn.textContent = nextTarget.mode === 'daily'
      ? '挑战今日星域'
      : `挑战 ${DIFFICULTIES[nextTarget.difficulty].label} ${DIFFICULTIES[nextTarget.difficulty].sizeLabel}`;

    if (!this.els.summaryDialog.open) {
      this.els.summaryDialog.showModal();
    }
  }
}

if (typeof document !== 'undefined') {
  const boot = () => {
    window.__SWEEP_ZERO__ = new SweepZeroApp();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
