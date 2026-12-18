/**
 * 《星铸方块 · CORE STACK》纯逻辑引擎（零 DOM 依赖，支持 Node 单元测试与每日同局确定性种子）
 */

export const BOARD_SIZE = 8;
export const TRAY_SIZE = 3;
export const STREAK_WINDOW = 3;
export const PERFECT_CLEAR_BONUS = 600;
export const MAX_TOOL_CHARGES = 2;
export const ROTATE_CHARGE_LINES = 3;
export const HAMMER_CHARGE_LINES = 5;
export const UNDO_CHARGE_LINES = 6;
export const MAX_UNDO_CHARGES = 2;
export const INITIAL_UNDO_CHARGES = 1;
export const FEVER_THRESHOLD = 3;
export const FEVER_MULTIPLIER = 2;

export const COLORS = ['amber', 'ice', 'jade', 'coral'];

export const COLOR_PALETTE = Object.freeze({
  amber: {
    name: '琥珀金',
    hex: '#e2a84b',
    top: '#fde68a',
    left: '#f4c164',
    right: '#b9771d',
    bottom: '#78480a',
    core: '#eab354',
    glow: 'rgba(226, 168, 75, 0.48)',
    spec: '#fffbeb',
  },
  ice: {
    name: '冰穹蓝',
    hex: '#38bdf8',
    top: '#bae6fd',
    left: '#7dd3fc',
    right: '#0284c7',
    bottom: '#075985',
    core: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.48)',
    spec: '#f0f9ff',
  },
  jade: {
    name: '星翠绿',
    hex: '#2dd4bf',
    top: '#99f6e4',
    left: '#5eead4',
    right: '#0d9488',
    bottom: '#115e59',
    core: '#2dd4bf',
    glow: 'rgba(45, 212, 191, 0.48)',
    spec: '#f0fdfa',
  },
  coral: {
    name: '赤曜红',
    hex: '#f43f5e',
    top: '#fecdd3',
    left: '#fb7185',
    right: '#be123c',
    bottom: '#881337',
    core: '#f43f5e',
    glow: 'rgba(244, 63, 94, 0.48)',
    spec: '#fff1f2',
  },
});

/**
 * 22 种经典多格晶石形状（已归一化至 (0,0) 左上角）
 */
export const SHAPES = Object.freeze([
  { id: 'dot1', name: '单晶', cells: [[0, 0]], weight: 7 },
  { id: 'domino_h', name: '双联横', cells: [[0, 0], [0, 1]], weight: 10 },
  { id: 'domino_v', name: '双联竖', cells: [[0, 0], [1, 0]], weight: 10 },
  { id: 'bar3_h', name: '三联横', cells: [[0, 0], [0, 1], [0, 2]], weight: 10 },
  { id: 'bar3_v', name: '三联竖', cells: [[0, 0], [1, 0], [2, 0]], weight: 10 },
  { id: 'bar4_h', name: '四联横', cells: [[0, 0], [0, 1], [0, 2], [0, 3]], weight: 7 },
  { id: 'bar4_v', name: '四联竖', cells: [[0, 0], [1, 0], [2, 0], [3, 0]], weight: 7 },
  { id: 'bar5_h', name: '五联横', cells: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]], weight: 4 },
  { id: 'bar5_v', name: '五联竖', cells: [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]], weight: 4 },
  { id: 'sq2', name: '二阶方阵', cells: [[0, 0], [0, 1], [1, 0], [1, 1]], weight: 11 },
  {
    id: 'sq3',
    name: '三阶重核',
    cells: [
      [0, 0], [0, 1], [0, 2],
      [1, 0], [1, 1], [1, 2],
      [2, 0], [2, 1], [2, 2],
    ],
    weight: 4,
  },
  { id: 'rect2x3', name: '宽矩六晶', cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]], weight: 5 },
  { id: 'rect3x2', name: '竖矩六晶', cells: [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]], weight: 5 },
  { id: 'corner2_tl', name: '小折角', cells: [[0, 0], [0, 1], [1, 0]], weight: 9 },
  { id: 'corner2_br', name: '反折角', cells: [[0, 1], [1, 0], [1, 1]], weight: 9 },
  { id: 'corner3_tl', name: '大角翼', cells: [[0, 0], [0, 1], [0, 2], [1, 0], [2, 0]], weight: 5 },
  { id: 'corner3_br', name: '反角翼', cells: [[0, 2], [1, 2], [2, 0], [2, 1], [2, 2]], weight: 5 },
  { id: 'l_shape', name: 'L 型铸块', cells: [[0, 0], [1, 0], [2, 0], [2, 1]], weight: 8 },
  { id: 'j_shape', name: 'J 型铸块', cells: [[0, 1], [1, 1], [2, 0], [2, 1]], weight: 8 },
  { id: 't_shape', name: 'T 型铸块', cells: [[0, 0], [0, 1], [0, 2], [1, 1]], weight: 9 },
  { id: 's_shape', name: 'S 型铸块', cells: [[0, 1], [0, 2], [1, 0], [1, 1]], weight: 7 },
  { id: 'z_shape', name: 'Z 型铸块', cells: [[0, 0], [0, 1], [1, 1], [1, 2]], weight: 7 },
]);

export const SHAPE_MAP = Object.freeze(Object.fromEntries(SHAPES.map((s) => [s.id, s])));

export function getDailyKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function hashSeed(input) {
  const str = String(input);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function createRng(seed) {
  let state = (typeof seed === 'number' ? seed : hashSeed(seed)) >>> 0;
  if (state === 0) state = 0x9e3779b9;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.getState = () => state;
  next.setState = (nextState) => {
    state = (nextState >>> 0) || 0x9e3779b9;
  };
  return next;
}

export function normalizeCells(cells) {
  let minR = Infinity;
  let minC = Infinity;
  for (const [r, c] of cells) {
    if (r < minR) minR = r;
    if (c < minC) minC = c;
  }
  return cells
    .map(([r, c]) => [r - minR, c - minC])
    .sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
}

export function getCellsBounds(cells) {
  let maxR = 0;
  let maxC = 0;
  for (const [r, c] of cells) {
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
  }
  return { rows: maxR + 1, cols: maxC + 1 };
}

export function rotateCellsCW(cells) {
  const norm = normalizeCells(cells);
  const { rows } = getCellsBounds(norm);
  const rotated = norm.map(([r, c]) => [c, rows - 1 - r]);
  return normalizeCells(rotated);
}

export function cellsSignature(cells) {
  return normalizeCells(cells).map(([r, c]) => `${r},${c}`).join(';');
}

export function isRotationallySymmetric(cells) {
  return cellsSignature(cells) === cellsSignature(rotateCellsCW(cells));
}

export function lineClearBaseScore(lineCount) {
  if (lineCount <= 0) return 0;
  if (lineCount === 1) return 100;
  if (lineCount === 2) return 300;
  if (lineCount === 3) return 600;
  return 1200 + (lineCount - 4) * 500;
}

export function makePieceFromShape(shape, color, uid = 1) {
  const cells = normalizeCells(shape.cells);
  const { rows, cols } = getCellsBounds(cells);
  return {
    uid,
    shapeId: shape.id,
    name: shape.name,
    cells,
    rows,
    cols,
    color,
  };
}

export class CoreStackGame {
  constructor(options = {}) {
    this.size = BOARD_SIZE;
    this.reset(options);
  }

  reset(options = {}) {
    this.mode = options.mode === 'daily' ? 'daily' : 'endless';
    this.dailyKey = options.dailyKey || getDailyKey();
    if (options.seed !== undefined && options.seed !== null) {
      this.seed = options.seed;
    } else if (this.mode === 'daily') {
      this.seed = hashSeed(`core-stack-daily:${this.dailyKey}`);
    } else {
      this.seed = hashSeed(`${Date.now()}:${Math.random()}`);
    }
    this._rng = createRng(this.seed);
    this._nextUid = 1;

    this.board = Array.from({ length: this.size }, () => Array(this.size).fill(null));
    this.tray = [null, null, null];
    this.score = 0;
    this.linesCleared = 0;
    this.placements = 0;
    this.streak = 0;
    this.placementsSinceClear = 0;
    this.bestCombo = 0;
    this.perfectClears = 0;
    this.crossBlasts = 0;
    this.feverStreak = 0;
    this.feverActive = false;
    this.tools = { rotate: 1, hammer: 1 };
    this.toolProgress = { rotate: 0, hammer: 0 };
    this.undoCharges = INITIAL_UNDO_CHARGES;
    this.undoProgress = 0;
    this._undoSnapshot = null;
    this.state = 'playing';
    this.rescueNeeded = false;
    this.lastMove = null;

    if (!options.skipInitialTray) {
      this.refillTray();
    }
  }

  _cloneBoard() {
    return this.board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
  }

  _cloneTray() {
    return this.tray.map((piece) => (
      piece
        ? {
            ...piece,
            cells: piece.cells.map(([r, c]) => [r, c]),
          }
        : null
    ));
  }

  _captureUndoSnapshot() {
    this._undoSnapshot = {
      board: this._cloneBoard(),
      tray: this._cloneTray(),
      score: this.score,
      linesCleared: this.linesCleared,
      placements: this.placements,
      streak: this.streak,
      placementsSinceClear: this.placementsSinceClear,
      bestCombo: this.bestCombo,
      perfectClears: this.perfectClears,
      crossBlasts: this.crossBlasts,
      feverStreak: this.feverStreak,
      feverActive: this.feverActive,
      tools: { ...this.tools },
      toolProgress: { ...this.toolProgress },
      undoCharges: this.undoCharges,
      undoProgress: this.undoProgress,
      state: this.state,
      rescueNeeded: this.rescueNeeded,
      nextUid: this._nextUid,
      rngState: typeof this._rng?.getState === 'function' ? this._rng.getState() : null,
    };
  }

  canUndo() {
    return Boolean(this._undoSnapshot && this.undoCharges > 0);
  }

  /**
   * 一步撤回：恢复上一次落块 / 旋转炉 / 熔毁锤之前的完整棋盘、托盘、分数、连消、狂热与工具状态
   */
  undo() {
    if (!this._undoSnapshot) {
      return { ok: false, reason: 'no_snapshot' };
    }
    if (this.undoCharges <= 0) {
      return { ok: false, reason: 'no_charges' };
    }

    const snap = this._undoSnapshot;
    const nextUndoCharges = Math.max(0, Math.min(this.undoCharges, snap.undoCharges) - 1);

    this.board = snap.board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
    this.tray = snap.tray.map((piece) => (
      piece
        ? {
            ...piece,
            cells: piece.cells.map(([r, c]) => [r, c]),
          }
        : null
    ));
    this.score = snap.score;
    this.linesCleared = snap.linesCleared;
    this.placements = snap.placements;
    this.streak = snap.streak;
    this.placementsSinceClear = snap.placementsSinceClear;
    this.bestCombo = snap.bestCombo;
    this.perfectClears = snap.perfectClears;
    this.crossBlasts = snap.crossBlasts;
    this.feverStreak = snap.feverStreak;
    this.feverActive = snap.feverActive;
    this.tools = { ...snap.tools };
    this.toolProgress = { ...snap.toolProgress };
    this.undoCharges = nextUndoCharges;
    this.undoProgress = snap.undoProgress;
    this.state = snap.state;
    this.rescueNeeded = snap.rescueNeeded;
    this._nextUid = snap.nextUid;
    if (snap.rngState !== null && typeof this._rng?.setState === 'function') {
      this._rng.setState(snap.rngState);
    }

    this._undoSnapshot = null;
    this._syncPlayState();

    const result = {
      ok: true,
      type: 'undo',
      remaining: this.undoCharges,
      state: this.state,
      rescueNeeded: this.rescueNeeded,
    };
    this.lastMove = result;
    return result;
  }

  _rand() {
    return this._rng();
  }

  _pickWeightedShape(pool) {
    let total = 0;
    for (const s of pool) total += s.weight || 1;
    let roll = this._rand() * total;
    for (const s of pool) {
      roll -= s.weight || 1;
      if (roll <= 0) return s;
    }
    return pool[pool.length - 1];
  }

  _pickColor() {
    return COLORS[Math.floor(this._rand() * COLORS.length) % COLORS.length];
  }

  _createPiece(shape, color = this._pickColor()) {
    return makePieceFromShape(shape, color, this._nextUid++);
  }

  getOccupiedCount() {
    let count = 0;
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        if (this.board[r][c] !== null) count++;
      }
    }
    return count;
  }

  _resolvePiece(pieceOrIndex) {
    if (typeof pieceOrIndex === 'number') {
      return this.tray[pieceOrIndex] || null;
    }
    return pieceOrIndex || null;
  }

  canPlace(pieceOrIndex, row, col) {
    const piece = this._resolvePiece(pieceOrIndex);
    if (!piece || !Array.isArray(piece.cells)) return false;
    if (!Number.isInteger(row) || !Number.isInteger(col)) return false;
    for (const [dr, dc] of piece.cells) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= this.size || c < 0 || c >= this.size) return false;
      if (this.board[r][c] !== null) return false;
    }
    return true;
  }

  canPieceFitAnywhere(piece) {
    if (!piece) return false;
    const maxRow = this.size - piece.rows;
    const maxCol = this.size - piece.cols;
    for (let r = 0; r <= maxRow; r++) {
      for (let c = 0; c <= maxCol; c++) {
        if (this.canPlace(piece, r, c)) return true;
      }
    }
    return false;
  }

  canPieceFitAfterRotation(piece) {
    if (!piece) return false;
    let cells = piece.cells;
    for (let step = 0; step < 3; step++) {
      cells = rotateCellsCW(cells);
      const { rows, cols } = getCellsBounds(cells);
      const rotated = { cells, rows, cols };
      if (this.canPieceFitAnywhere(rotated)) return true;
    }
    return false;
  }

  hasAnyMove() {
    for (const piece of this.tray) {
      if (piece && this.canPieceFitAnywhere(piece)) return true;
    }
    return false;
  }

  canRescueWithTools() {
    if (this.tools.hammer > 0 && this.getOccupiedCount() > 0) return true;
    if (this.tools.rotate > 0) {
      for (const piece of this.tray) {
        if (piece && this.canPieceFitAfterRotation(piece)) return true;
      }
    }
    return false;
  }

  _syncPlayState() {
    if (this.hasAnyMove()) {
      this.state = 'playing';
      this.rescueNeeded = false;
    } else if (this.canRescueWithTools()) {
      this.state = 'playing';
      this.rescueNeeded = true;
    } else {
      this.state = 'gameover';
      this.rescueNeeded = false;
    }
  }

  /**
   * 智能公平托盘生成（防死局保底发牌）：当随机出的 3 块都放不下但棋盘仍有任意形状可落子时，
   * 使用确定性种子随机将 0 号槽替换为可放置的形状，彻底杜绝无解死局发牌
   */
  refillTray() {
    const picked = [];
    const usedIds = new Set();
    let hasBig3x3 = false;

    for (let i = 0; i < TRAY_SIZE; i++) {
      const pool = SHAPES.filter((s) => {
        if (hasBig3x3 && s.id === 'sq3') return false;
        if (usedIds.size === 2 && usedIds.has(s.id)) return false;
        return true;
      });
      const shape = this._pickWeightedShape(pool.length ? pool : SHAPES);
      if (shape.id === 'sq3') hasBig3x3 = true;
      usedIds.add(shape.id);
      picked.push(this._createPiece(shape));
    }

    const anyFits = picked.some((p) => this.canPieceFitAnywhere(p));
    if (!anyFits) {
      const fittingShapes = SHAPES.filter((s) => {
        const temp = makePieceFromShape(s, 'amber', 0);
        return this.canPieceFitAnywhere(temp);
      });
      if (fittingShapes.length > 0) {
        const fairShape = this._pickWeightedShape(fittingShapes);
        picked[0] = this._createPiece(fairShape);
      }
    }

    this.tray = picked;
    this._syncPlayState();
    return this.tray;
  }

  previewClear(pieceOrIndex, row, col) {
    const piece = this._resolvePiece(pieceOrIndex);
    if (!piece || !this.canPlace(piece, row, col)) {
      return {
        valid: false,
        rows: [],
        cols: [],
        clearedCells: [],
        lineCount: 0,
        isCrossBlast: false,
        isPerfectClear: false,
      };
    }

    const placedSet = new Set(piece.cells.map(([dr, dc]) => `${row + dr},${col + dc}`));
    const isOccupiedAfter = (r, c) => this.board[r][c] !== null || placedSet.has(`${r},${c}`);

    const fullRows = [];
    for (let r = 0; r < this.size; r++) {
      let full = true;
      for (let c = 0; c < this.size; c++) {
        if (!isOccupiedAfter(r, c)) {
          full = false;
          break;
        }
      }
      if (full) fullRows.push(r);
    }

    const fullCols = [];
    for (let c = 0; c < this.size; c++) {
      let full = true;
      for (let r = 0; r < this.size; r++) {
        if (!isOccupiedAfter(r, c)) {
          full = false;
          break;
        }
      }
      if (full) fullCols.push(c);
    }

    const rowSet = new Set(fullRows);
    const colSet = new Set(fullCols);
    const clearedCells = [];
    let remainingOccupied = 0;

    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        if (rowSet.has(r) || colSet.has(c)) {
          clearedCells.push([r, c]);
        } else if (isOccupiedAfter(r, c)) {
          remainingOccupied++;
        }
      }
    }

    const lineCount = fullRows.length + fullCols.length;
    const isCrossBlast = fullRows.length > 0 && fullCols.length > 0;
    const isPerfectClear = lineCount > 0 && remainingOccupied === 0;

    return {
      valid: true,
      rows: fullRows,
      cols: fullCols,
      clearedCells,
      lineCount,
      isCrossBlast,
      isPerfectClear,
    };
  }

  _chargeTools(lineCount) {
    const earned = [];
    if (lineCount <= 0) return earned;

    if (this.tools.rotate < MAX_TOOL_CHARGES) {
      this.toolProgress.rotate += lineCount;
      while (this.toolProgress.rotate >= ROTATE_CHARGE_LINES && this.tools.rotate < MAX_TOOL_CHARGES) {
        this.toolProgress.rotate -= ROTATE_CHARGE_LINES;
        this.tools.rotate++;
        earned.push('rotate');
      }
      if (this.tools.rotate >= MAX_TOOL_CHARGES) {
        this.toolProgress.rotate = 0;
      }
    }

    if (this.tools.hammer < MAX_TOOL_CHARGES) {
      this.toolProgress.hammer += lineCount;
      while (this.toolProgress.hammer >= HAMMER_CHARGE_LINES && this.tools.hammer < MAX_TOOL_CHARGES) {
        this.toolProgress.hammer -= HAMMER_CHARGE_LINES;
        this.tools.hammer++;
        earned.push('hammer');
      }
      if (this.tools.hammer >= MAX_TOOL_CHARGES) {
        this.toolProgress.hammer = 0;
      }
    }

    if (this.undoCharges < MAX_UNDO_CHARGES) {
      this.undoProgress += lineCount;
      while (this.undoProgress >= UNDO_CHARGE_LINES && this.undoCharges < MAX_UNDO_CHARGES) {
        this.undoProgress -= UNDO_CHARGE_LINES;
        this.undoCharges++;
        earned.push('undo');
      }
      if (this.undoCharges >= MAX_UNDO_CHARGES) {
        this.undoProgress = 0;
      }
    }

    return earned;
  }

  _evaluateMoveScore(piece, preview) {
    const placeScore = piece.cells.length * 10;
    let nextStreak = this.streak;
    let nextPlacementsSinceClear = this.placementsSinceClear;
    let nextFeverStreak = this.feverStreak;
    let nextFeverActive = this.feverActive;
    let lineScore = 0;
    let crossBlastBonus = 0;
    let perfectClearBonus = 0;

    if (preview.lineCount > 0) {
      if (this.streak > 0 && this.placementsSinceClear < STREAK_WINDOW) {
        nextStreak = this.streak + 1;
      } else {
        nextStreak = 1;
      }
      nextPlacementsSinceClear = 0;
      nextFeverStreak = this.feverStreak + 1;
      nextFeverActive = nextFeverStreak >= FEVER_THRESHOLD;

      lineScore = lineClearBaseScore(preview.lineCount) * nextStreak;
      crossBlastBonus = preview.isCrossBlast ? 100 * nextStreak : 0;
      perfectClearBonus = preview.isPerfectClear ? PERFECT_CLEAR_BONUS : 0;
    } else {
      nextFeverStreak = 0;
      nextFeverActive = false;
      if (this.streak > 0) {
        nextPlacementsSinceClear = this.placementsSinceClear + 1;
        if (nextPlacementsSinceClear >= STREAK_WINDOW) {
          nextStreak = 0;
          nextPlacementsSinceClear = 0;
        }
      }
    }

    const feverMultiplier = nextFeverActive ? FEVER_MULTIPLIER : 1;
    const rawTotal = placeScore + lineScore + crossBlastBonus + perfectClearBonus;
    const totalPoints = rawTotal * feverMultiplier;
    const feverBonus = totalPoints - rawTotal;

    return {
      placeScore,
      lineScore,
      crossBlastBonus,
      perfectClearBonus,
      nextStreak,
      nextPlacementsSinceClear,
      nextFeverStreak,
      nextFeverActive,
      feverMultiplier,
      feverBonus,
      totalPoints,
    };
  }

  /**
   * 纯函数、确定性最佳落点推荐：综合消除行列/十字爆破、边角贴合度与棋盘开阔度（惩罚孤立空洞）
   */
  findBestPlacement() {
    if (this.state !== 'playing') return null;

    const N = this.size;
    const occ = new Uint8Array(N * N);
    let best = null;
    let bestEval = -Infinity;

    for (let slotIndex = 0; slotIndex < this.tray.length; slotIndex++) {
      const piece = this.tray[slotIndex];
      if (!piece) continue;

      const maxRow = N - piece.rows;
      const maxCol = N - piece.cols;
      for (let row = 0; row <= maxRow; row++) {
        for (let col = 0; col <= maxCol; col++) {
          const preview = this.previewClear(piece, row, col);
          if (!preview.valid) continue;

          const scoreEval = this._evaluateMoveScore(piece, preview);

          // Build post-placement, post-clear occupancy matrix
          for (let r = 0; r < N; r++) {
            const rowOff = r * N;
            for (let c = 0; c < N; c++) {
              occ[rowOff + c] = this.board[r][c] !== null ? 1 : 0;
            }
          }

          let snugness = 0;
          for (const [dr, dc] of piece.cells) {
            const pr = row + dr;
            const pc = col + dc;
            occ[pr * N + pc] = 1;

            // Edge/corner hug and adjacency to pre-existing blocks
            if (pr === 0) snugness += 18;
            else if (this.board[pr - 1][pc] !== null) snugness += 22;
            if (pr === N - 1) snugness += 18;
            else if (this.board[pr + 1][pc] !== null) snugness += 22;
            if (pc === 0) snugness += 18;
            else if (this.board[pr][pc - 1] !== null) snugness += 22;
            if (pc === N - 1) snugness += 18;
            else if (this.board[pr][pc + 1] !== null) snugness += 22;
          }

          for (const r of preview.rows) {
            const rowOff = r * N;
            for (let c = 0; c < N; c++) occ[rowOff + c] = 0;
          }
          for (const c of preview.cols) {
            for (let r = 0; r < N; r++) occ[r * N + c] = 0;
          }

          // Evaluate board openness, isolated holes, fragmentation transitions, and near-complete lines
          let isolatedHoles = 0;
          let tightPockets = 0;
          let transitions = 0;
          let nearLinesBonus = 0;

          for (let r = 0; r < N; r++) {
            let rowFilled = 0;
            let prev = 1;
            const rowOff = r * N;
            for (let c = 0; c < N; c++) {
              const v = occ[rowOff + c];
              if (v !== prev) transitions++;
              prev = v;
              if (v === 1) {
                rowFilled++;
              } else {
                const blocked =
                  (r === 0 || occ[(r - 1) * N + c] === 1 ? 1 : 0) +
                  (r === N - 1 || occ[(r + 1) * N + c] === 1 ? 1 : 0) +
                  (c === 0 || occ[rowOff + c - 1] === 1 ? 1 : 0) +
                  (c === N - 1 || occ[rowOff + c + 1] === 1 ? 1 : 0);
                if (blocked === 4) isolatedHoles++;
                else if (blocked === 3) tightPockets++;
              }
            }
            if (prev === 0) transitions++;
            if (rowFilled === 7) nearLinesBonus += 30;
            else if (rowFilled === 6) nearLinesBonus += 12;
          }

          for (let c = 0; c < N; c++) {
            let colFilled = 0;
            let prev = 1;
            for (let r = 0; r < N; r++) {
              const v = occ[r * N + c];
              if (v !== prev) transitions++;
              prev = v;
              if (v === 1) colFilled++;
            }
            if (prev === 0) transitions++;
            if (colFilled === 7) nearLinesBonus += 30;
            else if (colFilled === 6) nearLinesBonus += 12;
          }

          // Count open 3x3 pockets so board stays friendly for large blocks
          let open3x3 = 0;
          for (let r = 0; r <= N - 3; r++) {
            for (let c = 0; c <= N - 3; c++) {
              const r0 = r * N + c;
              const r1 = r0 + N;
              const r2 = r1 + N;
              if (
                (occ[r0] | occ[r0 + 1] | occ[r0 + 2] |
                  occ[r1] | occ[r1 + 1] | occ[r1 + 2] |
                  occ[r2] | occ[r2 + 1] | occ[r2 + 2]) === 0
              ) {
                open3x3++;
              }
            }
          }

          let evalScore = 0;
          if (preview.isPerfectClear) evalScore += 100000;
          if (preview.lineCount > 0) {
            evalScore += preview.lineCount * 1400;
            if (preview.lineCount > 1) {
              evalScore += preview.lineCount * preview.lineCount * 400;
            }
            if (preview.isCrossBlast) evalScore += 950;
            evalScore += scoreEval.totalPoints * 0.5;
          }
          evalScore += snugness;
          evalScore += nearLinesBonus;
          evalScore += open3x3 * 18;
          evalScore += piece.cells.length * 4;
          evalScore -= isolatedHoles * 150;
          evalScore -= tightPockets * 30;
          evalScore -= transitions * 9;

          if (
            !best ||
            evalScore > bestEval ||
            (evalScore === bestEval && scoreEval.totalPoints > best.scoreGain)
          ) {
            bestEval = evalScore;
            best = {
              slotIndex,
              row,
              col,
              clearRows: [...preview.rows],
              clearCols: [...preview.cols],
              scoreGain: scoreEval.totalPoints,
            };
          }
        }
      }
    }

    return best;
  }

  placePiece(trayIndex, row, col) {
    if (this.state !== 'playing') {
      return { ok: false, reason: 'gameover' };
    }
    const piece = this.tray[trayIndex];
    if (!piece) {
      return { ok: false, reason: 'empty_slot' };
    }
    const preview = this.previewClear(piece, row, col);
    if (!preview.valid) {
      return { ok: false, reason: 'invalid_placement' };
    }

    this._captureUndoSnapshot();
    const wasFever = this.feverActive;
    const scoreEval = this._evaluateMoveScore(piece, preview);

    const placedCells = [];
    for (const [dr, dc] of piece.cells) {
      const r = row + dr;
      const c = col + dc;
      this.board[r][c] = { color: piece.color, uid: piece.uid };
      placedCells.push([r, c]);
    }

    this.tray[trayIndex] = null;
    this.placements++;

    const clearedBlocks = [];
    let earnedTools = [];

    if (preview.lineCount > 0) {
      for (const [r, c] of preview.clearedCells) {
        const cell = this.board[r][c];
        clearedBlocks.push({ r, c, color: cell ? cell.color : piece.color });
        this.board[r][c] = null;
      }

      this.streak = scoreEval.nextStreak;
      this.placementsSinceClear = scoreEval.nextPlacementsSinceClear;
      if (this.streak > this.bestCombo) this.bestCombo = this.streak;

      this.feverStreak = scoreEval.nextFeverStreak;
      this.feverActive = scoreEval.nextFeverActive;

      this.linesCleared += preview.lineCount;
      if (preview.isCrossBlast) this.crossBlasts += 1;
      if (preview.isPerfectClear) this.perfectClears += 1;

      earnedTools = this._chargeTools(preview.lineCount);
    } else {
      this.streak = scoreEval.nextStreak;
      this.placementsSinceClear = scoreEval.nextPlacementsSinceClear;
      this.feverStreak = scoreEval.nextFeverStreak;
      this.feverActive = scoreEval.nextFeverActive;
    }

    const feverJustActivated = !wasFever && this.feverActive;
    this.score += scoreEval.totalPoints;

    let refilled = false;
    if (this.tray.every((p) => p === null)) {
      this.refillTray();
      refilled = true;
    } else {
      this._syncPlayState();
    }

    const result = {
      ok: true,
      type: 'place',
      trayIndex,
      row,
      col,
      piece,
      placedCells,
      rows: preview.rows,
      cols: preview.cols,
      lineCount: preview.lineCount,
      isCrossBlast: preview.isCrossBlast,
      isPerfectClear: preview.isPerfectClear,
      clearedBlocks,
      streak: this.streak,
      feverStreak: this.feverStreak,
      feverActive: this.feverActive,
      feverJustActivated,
      feverMultiplier: scoreEval.feverMultiplier,
      feverBonus: scoreEval.feverBonus,
      placeScore: scoreEval.placeScore,
      lineScore: scoreEval.lineScore,
      crossBlastBonus: scoreEval.crossBlastBonus,
      perfectClearBonus: scoreEval.perfectClearBonus,
      totalPoints: scoreEval.totalPoints,
      earnedTools,
      refilled,
      state: this.state,
      rescueNeeded: this.rescueNeeded,
    };
    this.lastMove = result;
    return result;
  }

  rotateTrayPiece(trayIndex) {
    if (this.state !== 'playing') {
      return { ok: false, reason: 'gameover' };
    }
    if (this.tools.rotate <= 0) {
      return { ok: false, reason: 'no_charges' };
    }
    const piece = this.tray[trayIndex];
    if (!piece) {
      return { ok: false, reason: 'empty_slot' };
    }
    if (isRotationallySymmetric(piece.cells)) {
      return { ok: false, reason: 'symmetric' };
    }

    this._captureUndoSnapshot();

    const rotatedCells = rotateCellsCW(piece.cells);
    const { rows, cols } = getCellsBounds(rotatedCells);
    this.tray[trayIndex] = {
      ...piece,
      cells: rotatedCells,
      rows,
      cols,
    };
    this.tools.rotate -= 1;
    this._syncPlayState();

    const result = {
      ok: true,
      type: 'rotate',
      trayIndex,
      piece: this.tray[trayIndex],
      remaining: this.tools.rotate,
      state: this.state,
      rescueNeeded: this.rescueNeeded,
    };
    this.lastMove = result;
    return result;
  }

  useHammer(centerRow, centerCol) {
    if (this.state !== 'playing') {
      return { ok: false, reason: 'gameover' };
    }
    if (this.tools.hammer <= 0) {
      return { ok: false, reason: 'no_charges' };
    }
    if (
      !Number.isInteger(centerRow) ||
      !Number.isInteger(centerCol) ||
      centerRow < 0 ||
      centerRow >= this.size ||
      centerCol < 0 ||
      centerCol >= this.size
    ) {
      return { ok: false, reason: 'out_of_bounds' };
    }

    const targetCoords = [];
    for (let r = Math.max(0, centerRow - 1); r <= Math.min(this.size - 1, centerRow + 1); r++) {
      for (let c = Math.max(0, centerCol - 1); c <= Math.min(this.size - 1, centerCol + 1); c++) {
        if (this.board[r][c] !== null) {
          targetCoords.push([r, c]);
        }
      }
    }

    if (targetCoords.length === 0) {
      return { ok: false, reason: 'empty_target' };
    }

    this._captureUndoSnapshot();

    const shatteredBlocks = [];
    for (const [r, c] of targetCoords) {
      const cell = this.board[r][c];
      shatteredBlocks.push({ r, c, color: cell.color });
      this.board[r][c] = null;
    }

    this.tools.hammer -= 1;
    const points = shatteredBlocks.length * 15;
    this.score += points;
    this._syncPlayState();

    const result = {
      ok: true,
      type: 'hammer',
      centerRow,
      centerCol,
      shatteredBlocks,
      points,
      remaining: this.tools.hammer,
      state: this.state,
      rescueNeeded: this.rescueNeeded,
    };
    this.lastMove = result;
    return result;
  }

  giveUp() {
    this.state = 'gameover';
    this.rescueNeeded = false;
    this._undoSnapshot = null;
  }
}
