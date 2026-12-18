/**
 * 《星能合阵 · FUSION 2048》核心棋盘与推演引擎（纯 JS / 零 DOM 依赖）
 * 支持 4×4 经典、5×5 宽域、每日同局种子、平滑滑移与合并追踪、撤回/碎片清理/星格互换与 AI 最佳方向评估。
 */

export const DIRECTIONS = Object.freeze(['up', 'down', 'left', 'right']);

export const DIRECTION_META = Object.freeze({
  up: Object.freeze({ dr: -1, dc: 0, arrow: '↑', label: '向上合阵' }),
  down: Object.freeze({ dr: 1, dc: 0, arrow: '↓', label: '向下合阵' }),
  left: Object.freeze({ dr: 0, dc: -1, arrow: '←', label: '向左合阵' }),
  right: Object.freeze({ dr: 0, dc: 1, arrow: '→', label: '向右合阵' }),
});

export const INITIAL_UNDO_CHARGES = 3;
export const MAX_UNDO_CHARGES = 3;
export const UNDO_RECHARGE_VALUE = 256;

export const INITIAL_PURGE_CHARGES = 1;
export const MAX_PURGE_CHARGES = 2;
export const PURGE_RECHARGE_VALUE = 512;

export const INITIAL_SWAP_CHARGES = 1;
export const MAX_SWAP_CHARGES = 2;
export const SWAP_RECHARGE_VALUE = 1024;

export const VICTORY_TILE = 2048;
export const MAX_HISTORY_DEPTH = 30;

export const TILE_TIERS = Object.freeze({
  2: Object.freeze({ name: '微尘', rank: 1 }),
  4: Object.freeze({ name: '冷钢', rank: 2 }),
  8: Object.freeze({ name: '苍蓝', rank: 3 }),
  16: Object.freeze({ name: '冰核', rank: 4 }),
  32: Object.freeze({ name: '沧溟', rank: 5 }),
  64: Object.freeze({ name: '翠玉', rank: 6 }),
  128: Object.freeze({ name: '琥珀', rank: 7 }),
  256: Object.freeze({ name: '黄铜', rank: 8 }),
  512: Object.freeze({ name: '熔金', rank: 9 }),
  1024: Object.freeze({ name: '日冕', rank: 10 }),
  2048: Object.freeze({ name: '耀阳星核', rank: 11 }),
  4096: Object.freeze({ name: '赤炎超星', rank: 12 }),
  8192: Object.freeze({ name: '极光圣核', rank: 13 }),
});

/**
 * 确定性 32 位哈希（FNV-1a），将日期键或字符串稳定映射为种子。
 */
export function hashStringToSeed(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) || 0x9e3779b9;
}

/**
 * 返回今日日期键 YYYY-MM-DD（用于每日同局确定性种子）。
 */
export function getDailyKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Mulberry32 状态步进，便于精确快照与撤回还原随机流。
 */
function nextRngStep(state) {
  let t = (state + 0x6d2b79f5) | 0;
  const nextState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { nextState, value };
}

function cloneTile(tile) {
  if (!tile) return null;
  return {
    id: tile.id,
    value: tile.value,
    r: tile.r,
    c: tile.c,
    prevR: tile.prevR,
    prevC: tile.prevC,
    isNew: tile.isNew,
    mergedFrom: tile.mergedFrom
      ? tile.mergedFrom.map((src) => ({
          id: src.id,
          value: src.value,
          r: src.r,
          c: src.c,
          prevR: src.prevR,
          prevC: src.prevC,
        }))
      : null,
  };
}

function cloneBoard(board) {
  return board.map((row) => row.map((cell) => cloneTile(cell)));
}

function createEmptyBoard(size) {
  return Array.from({ length: size }, () => Array(size).fill(null));
}

/**
 * 预生成 4 种角位蛇形权重矩阵，用于 AI 评估器（兼容玩家习惯的任意角落锚点）。
 */
const SNAKE_WEIGHT_CACHE = new Map();

function getSnakeWeights(size) {
  if (SNAKE_WEIGHT_CACHE.has(size)) return SNAKE_WEIGHT_CACHE.get(size);

  const base = Array.from({ length: size }, () => Array(size).fill(0));
  const total = size * size;
  let idx = 0;
  for (let r = 0; r < size; r++) {
    for (let k = 0; k < size; k++) {
      const c = r % 2 === 0 ? k : size - 1 - k;
      const rank = total - 1 - idx;
      // 使用缓指数权重，突出最高角位和主蛇形链条
      base[r][c] = Math.pow(1.65, rank);
      idx++;
    }
  }

  // 8 个对称变体（4 个角落 × 行优先/列优先），避免把玩家硬锁在单一角落
  const variants = [];
  const transforms = [
    (r, c) => [r, c],
    (r, c) => [r, size - 1 - c],
    (r, c) => [size - 1 - r, c],
    (r, c) => [size - 1 - r, size - 1 - c],
    (r, c) => [c, r],
    (r, c) => [c, size - 1 - r],
    (r, c) => [size - 1 - c, r],
    (r, c) => [size - 1 - c, size - 1 - r],
  ];

  for (const tf of transforms) {
    const mat = Array.from({ length: size }, () => Array(size).fill(0));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const [tr, tc] = tf(r, c);
        mat[tr][tc] = base[r][c];
      }
    }
    variants.push(mat);
  }

  SNAKE_WEIGHT_CACHE.set(size, variants);
  return variants;
}

/**
 * 纯数值矩阵滑移模拟（供 AI 前瞻评估使用，零对象分配开销）。
 */
function simulateNumericSlide(grid, direction) {
  const size = grid.length;
  const next = Array.from({ length: size }, () => Array(size).fill(0));
  let moved = false;
  let scoreGain = 0;
  let mergeCount = 0;
  let highestMerge = 0;

  const isHorizontal = direction === 'left' || direction === 'right';
  const isReverse = direction === 'right' || direction === 'down';

  for (let line = 0; line < size; line++) {
    const values = [];
    for (let step = 0; step < size; step++) {
      const idx = isReverse ? size - 1 - step : step;
      const r = isHorizontal ? line : idx;
      const c = isHorizontal ? idx : line;
      const val = grid[r][c];
      if (val > 0) values.push(val);
    }

    const merged = [];
    for (let i = 0; i < values.length; i++) {
      if (i + 1 < values.length && values[i] === values[i + 1]) {
        const combined = values[i] * 2;
        merged.push(combined);
        scoreGain += combined;
        mergeCount++;
        if (combined > highestMerge) highestMerge = combined;
        i++;
      } else {
        merged.push(values[i]);
      }
    }

    for (let step = 0; step < size; step++) {
      const idx = isReverse ? size - 1 - step : step;
      const r = isHorizontal ? line : idx;
      const c = isHorizontal ? idx : line;
      const outVal = step < merged.length ? merged[step] : 0;
      next[r][c] = outVal;
      if (outVal !== grid[r][c]) moved = true;
    }
  }

  return { moved, grid: next, scoreGain, mergeCount, highestMerge };
}

function hasNumericMoves(grid) {
  const size = grid.length;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const v = grid[r][c];
      if (v === 0) return true;
      if (r + 1 < size && grid[r + 1][c] === v) return true;
      if (c + 1 < size && grid[r][c + 1] === v) return true;
    }
  }
  return false;
}

/**
 * 静态盘面估值：结合蛇形角位、单调性、平滑度、空位与潜在相邻合并。
 */
function evaluateNumericBoard(grid) {
  const size = grid.length;
  const snakeVariants = getSnakeWeights(size);

  let emptyCount = 0;
  let maxVal = 0;
  let maxPositions = [];
  let smoothnessPenalty = 0;
  let mergePotential = 0;

  const logs = Array.from({ length: size }, () => Array(size).fill(0));

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const v = grid[r][c];
      if (v === 0) {
        emptyCount++;
      } else {
        const lv = Math.log2(v);
        logs[r][c] = lv;
        if (v > maxVal) {
          maxVal = v;
          maxPositions = [[r, c]];
        } else if (v === maxVal) {
          maxPositions.push([r, c]);
        }
      }
    }
  }

  // 相邻平滑度 + 可合对
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const lv = logs[r][c];
      if (lv === 0) continue;
      if (c + 1 < size && logs[r][c + 1] > 0) {
        const diff = Math.abs(lv - logs[r][c + 1]);
        smoothnessPenalty += diff * diff;
        if (diff === 0) mergePotential += lv * 1.4;
      }
      if (r + 1 < size && logs[r + 1][c] > 0) {
        const diff = Math.abs(lv - logs[r + 1][c]);
        smoothnessPenalty += diff * diff;
        if (diff === 0) mergePotential += lv * 1.4;
      }
    }
  }

  // 行/列单调性
  let monoRowLeft = 0;
  let monoRowRight = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size - 1; c++) {
      const cur = logs[r][c];
      const nxt = logs[r][c + 1];
      if (cur > nxt) monoRowLeft += cur - nxt;
      else monoRowRight += nxt - cur;
    }
  }
  let monoColUp = 0;
  let monoColDown = 0;
  for (let c = 0; c < size; c++) {
    for (let r = 0; r < size - 1; r++) {
      const cur = logs[r][c];
      const nxt = logs[r + 1][c];
      if (cur > nxt) monoColUp += cur - nxt;
      else monoColDown += nxt - cur;
    }
  }
  const monotonicityScore = -(Math.min(monoRowLeft, monoRowRight) + Math.min(monoColUp, monoColDown));

  // 8 组蛇形角位矩阵取最佳匹配
  let bestSnake = -Infinity;
  for (let k = 0; k < snakeVariants.length; k++) {
    const mat = snakeVariants[k];
    let s = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (logs[r][c] > 0) {
          s += logs[r][c] * mat[r][c];
        }
      }
    }
    if (s > bestSnake) bestSnake = s;
  }

  // 最高星核位于四角奖励
  const maxInCorner = maxPositions.some(
    ([r, c]) => (r === 0 || r === size - 1) && (c === 0 || c === size - 1)
  );
  const cornerBonus = maxInCorner && maxVal >= 16 ? Math.log2(maxVal) * 28 : 0;

  // 空位价值（非线性，空位极少时给强烈惩罚避免死局）
  const emptyBonus = emptyCount * 42 + (emptyCount === 0 ? -240 : emptyCount === 1 ? -90 : 0);

  // 归一化蛇形分数尺度，与空位/单调性/平滑度均衡协同
  const normScale = Math.pow(1.65, size * size - 1);
  const snakeNormalized = (bestSnake / normScale) * 240;

  return (
    snakeNormalized +
    emptyBonus +
    monotonicityScore * 14 -
    smoothnessPenalty * 3.8 +
    mergePotential * 12 +
    cornerBonus
  );
}

export class Fusion2048Game {
  constructor(options = {}) {
    this.reset(options);
  }

  reset(options = {}) {
    const mode = options.mode || (options.size === 5 ? 'wide' : 'classic');
    const size = options.size ?? (mode === 'wide' ? 5 : 4);
    if (size !== 4 && size !== 5) {
      throw new RangeError(`Unsupported board size: ${size}. Expected 4 or 5.`);
    }

    this.mode = mode;
    this.size = size;
    this.dailyKey = mode === 'daily' ? options.dailyKey || getDailyKey() : null;

    const rawSeed =
      options.seed !== undefined && options.seed !== null
        ? options.seed
        : mode === 'daily'
          ? hashStringToSeed(`fusion-2048:${this.dailyKey}:${this.size}`)
          : ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);

    this.seed = typeof rawSeed === 'number' ? rawSeed >>> 0 : hashStringToSeed(rawSeed);
    this.rngState = this.seed || 0x12345678;

    this.board = createEmptyBoard(this.size);
    this.nextTileId = 1;
    this.score = 0;
    this.moves = 0;
    this.totalMerges = 0;
    this.maxTile = 0;
    this.comboChain = 0;
    this.bestCombo = 0;

    this.reached2048 = false;
    this.endlessMode = false;
    this.gameOver = false;

    this.undoCharges = INITIAL_UNDO_CHARGES;
    this.purgeCharges = INITIAL_PURGE_CHARGES;
    this.swapCharges = INITIAL_SWAP_CHARGES;

    this.history = [];
    this.lastEvent = null;

    if (!options.skipInitialSpawn) {
      this.spawnTile();
      this.spawnTile();
    }
    this._syncDerivedState();
    return this;
  }

  _rand() {
    const step = nextRngStep(this.rngState);
    this.rngState = step.nextState;
    return step.value;
  }

  _syncDerivedState() {
    let highest = 0;
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        const t = this.board[r][c];
        if (t && t.value > highest) highest = t.value;
      }
    }
    this.maxTile = highest;
    if (highest >= VICTORY_TILE) {
      this.reached2048 = true;
    }
    this.gameOver = !this.hasMoves();
  }

  _createSnapshot(earnedUndo = 0) {
    return {
      board: cloneBoard(this.board),
      rngState: this.rngState,
      nextTileId: this.nextTileId,
      score: this.score,
      moves: this.moves,
      totalMerges: this.totalMerges,
      maxTile: this.maxTile,
      comboChain: this.comboChain,
      bestCombo: this.bestCombo,
      reached2048: this.reached2048,
      endlessMode: this.endlessMode,
      gameOver: this.gameOver,
      purgeCharges: this.purgeCharges,
      swapCharges: this.swapCharges,
      earnedUndo,
    };
  }

  _pushHistory(snap) {
    this.history.push(snap);
    if (this.history.length > MAX_HISTORY_DEPTH) {
      this.history.shift();
    }
  }

  getEmptyCells() {
    const cells = [];
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        if (!this.board[r][c]) cells.push({ r, c });
      }
    }
    return cells;
  }

  getTileAt(r, c) {
    if (r < 0 || r >= this.size || c < 0 || c >= this.size) return null;
    return this.board[r][c];
  }

  getTiles() {
    const list = [];
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        if (this.board[r][c]) list.push(this.board[r][c]);
      }
    }
    return list;
  }

  getBoardValues() {
    return this.board.map((row) => row.map((t) => (t ? t.value : 0)));
  }

  /**
   * 测试或特殊场景用：直接放置指定分值晶块。
   */
  setTile(r, c, value) {
    if (r < 0 || r >= this.size || c < 0 || c >= this.size) {
      throw new RangeError(`Cell (${r}, ${c}) out of bounds for ${this.size}x${this.size}`);
    }
    if (!value) {
      this.board[r][c] = null;
    } else {
      this.board[r][c] = {
        id: this.nextTileId++,
        value,
        r,
        c,
        prevR: null,
        prevC: null,
        isNew: false,
        mergedFrom: null,
      };
    }
    this._syncDerivedState();
    return this.board[r][c];
  }

  /**
   * 批量载入数值盘面（测试辅助）。
   */
  loadValues(matrix) {
    if (!Array.isArray(matrix) || matrix.length !== this.size) {
      throw new RangeError(`Expected ${this.size}x${this.size} matrix`);
    }
    this.board = createEmptyBoard(this.size);
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        const v = matrix[r][c] || 0;
        if (v > 0) {
          this.board[r][c] = {
            id: this.nextTileId++,
            value: v,
            r,
            c,
            prevR: null,
            prevC: null,
            isNew: false,
            mergedFrom: null,
          };
        }
      }
    }
    this._syncDerivedState();
    return this;
  }

  /**
   * 在空位生成一个新晶块（90% 为 2，10% 为 4）。
   */
  spawnTile(forcedValue = null, forcedPos = null) {
    const empties = this.getEmptyCells();
    if (empties.length === 0) return null;

    let pos = forcedPos;
    if (!pos) {
      const idx = Math.floor(this._rand() * empties.length);
      pos = empties[idx];
    }
    const value = forcedValue ?? (this._rand() < 0.9 ? 2 : 4);
    const tile = {
      id: this.nextTileId++,
      value,
      r: pos.r,
      c: pos.c,
      prevR: null,
      prevC: null,
      isNew: true,
      mergedFrom: null,
    };
    this.board[pos.r][pos.c] = tile;
    if (value > this.maxTile) this.maxTile = value;
    return tile;
  }

  /**
   * 判定是否存在任意可移动/可合并方向。
   */
  hasMoves() {
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        const tile = this.board[r][c];
        if (!tile) return true;
        if (r + 1 < this.size && this.board[r + 1][c]?.value === tile.value) return true;
        if (c + 1 < this.size && this.board[r][c + 1]?.value === tile.value) return true;
      }
    }
    return false;
  }

  /**
   * 向指定方向滑移并执行单格单次合并规则。
   */
  move(direction) {
    if (!DIRECTIONS.includes(direction)) {
      return { ok: false, moved: false, reason: 'invalid-direction' };
    }

    const preSnap = this._createSnapshot(0);
    const isHorizontal = direction === 'left' || direction === 'right';
    const isReverse = direction === 'right' || direction === 'down';

    const nextBoard = createEmptyBoard(this.size);
    let moved = false;
    let scoreGain = 0;
    const merges = [];
    let highestMerge = 0;

    for (let line = 0; line < this.size; line++) {
      const lineTiles = [];
      for (let step = 0; step < this.size; step++) {
        const idx = isReverse ? this.size - 1 - step : step;
        const r = isHorizontal ? line : idx;
        const c = isHorizontal ? idx : line;
        const tile = this.board[r][c];
        if (tile) lineTiles.push(tile);
      }

      let destStep = 0;
      for (let i = 0; i < lineTiles.length; i++) {
        const destIdx = isReverse ? this.size - 1 - destStep : destStep;
        const destR = isHorizontal ? line : destIdx;
        const destC = isHorizontal ? destIdx : line;

        const first = lineTiles[i];
        const second = lineTiles[i + 1];

        if (second && first.value === second.value) {
          // 同值合并：单回合每格最多合并一次（i++ 跳过 second）
          const newVal = first.value * 2;
          const mergedTile = {
            id: this.nextTileId++,
            value: newVal,
            r: destR,
            c: destC,
            prevR: null,
            prevC: null,
            isNew: false,
            mergedFrom: [
              {
                id: first.id,
                value: first.value,
                r: destR,
                c: destC,
                prevR: first.r,
                prevC: first.c,
              },
              {
                id: second.id,
                value: second.value,
                r: destR,
                c: destC,
                prevR: second.r,
                prevC: second.c,
              },
            ],
          };
          nextBoard[destR][destC] = mergedTile;
          moved = true;
          scoreGain += newVal;
          if (newVal > highestMerge) highestMerge = newVal;
          merges.push({
            id: mergedTile.id,
            r: destR,
            c: destC,
            value: newVal,
            fromValue: first.value,
          });
          i++;
        } else {
          // 仅滑移（保持原始 tile.id 以便平滑过渡）
          if (first.r !== destR || first.c !== destC) {
            moved = true;
          }
          nextBoard[destR][destC] = {
            id: first.id,
            value: first.value,
            r: destR,
            c: destC,
            prevR: first.r,
            prevC: first.c,
            isNew: false,
            mergedFrom: null,
          };
        }
        destStep++;
      }
    }

    if (!moved) {
      return { ok: false, moved: false, reason: 'no-change' };
    }

    // 提交新盘面与分数
    this.board = nextBoard;
    this.score += scoreGain;
    this.moves += 1;
    this.totalMerges += merges.length;

    if (merges.length > 0) {
      this.comboChain += 1;
      if (this.comboChain > this.bestCombo) this.bestCombo = this.comboChain;
    } else {
      this.comboChain = 0;
    }

    // 战术工具里程碑充能
    let earnedUndo = 0;
    let earnedPurge = 0;
    let earnedSwap = 0;
    for (const m of merges) {
      if (m.value >= UNDO_RECHARGE_VALUE && this.undoCharges < MAX_UNDO_CHARGES) {
        this.undoCharges++;
        earnedUndo++;
      }
      if (m.value >= PURGE_RECHARGE_VALUE && this.purgeCharges < MAX_PURGE_CHARGES) {
        this.purgeCharges++;
        earnedPurge++;
      }
      if (m.value >= SWAP_RECHARGE_VALUE && this.swapCharges < MAX_SWAP_CHARGES) {
        this.swapCharges++;
        earnedSwap++;
      }
    }

    preSnap.earnedUndo = earnedUndo;
    this._pushHistory(preSnap);

    // 判断是否首次达成 2048（耀阳星核）
    const wasReached2048 = this.reached2048;
    const justReached2048 = !wasReached2048 && highestMerge >= VICTORY_TILE;
    if (justReached2048) {
      this.reached2048 = true;
    }

    // 生成新晶块并刷新状态
    const spawned = this.spawnTile();
    this._syncDerivedState();

    const result = {
      ok: true,
      moved: true,
      direction,
      scoreGain,
      score: this.score,
      merges,
      mergeCount: merges.length,
      highestMerge,
      comboChain: this.comboChain,
      spawned,
      justReached2048,
      reached2048: this.reached2048,
      gameOver: this.gameOver,
      recharged: {
        undo: earnedUndo,
        purge: earnedPurge,
        swap: earnedSwap,
      },
    };
    this.lastEvent = result;
    return result;
  }

  /**
   * 达成 2048 后进入无尽续战（冲击 4096 / 8192+）。
   */
  continueEndless() {
    this.endlessMode = true;
    return true;
  }

  canUndo() {
    return this.undoCharges > 0 && this.history.length > 0;
  }

  /**
   * 撤回上一步操作（精确还原盘面、分数、连击与随机种子状态）。
   */
  undo() {
    if (this.undoCharges <= 0) {
      return { ok: false, reason: 'no-charges' };
    }
    if (this.history.length === 0) {
      return { ok: false, reason: 'no-history' };
    }

    const snap = this.history.pop();
    this.board = cloneBoard(snap.board);
    // 清除历史过渡标记，避免撤回产生错乱残影
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        const t = this.board[r][c];
        if (t) {
          t.prevR = t.r;
          t.prevC = t.c;
          t.isNew = false;
          t.mergedFrom = null;
        }
      }
    }

    this.rngState = snap.rngState;
    this.nextTileId = snap.nextTileId;
    this.score = snap.score;
    this.moves = snap.moves;
    this.totalMerges = snap.totalMerges;
    this.maxTile = snap.maxTile;
    this.comboChain = snap.comboChain;
    this.bestCombo = snap.bestCombo;
    this.reached2048 = snap.reached2048;
    this.endlessMode = snap.endlessMode;
    this.purgeCharges = snap.purgeCharges;
    this.swapCharges = snap.swapCharges;
    this.undoCharges = Math.max(0, this.undoCharges - 1 - (snap.earnedUndo || 0));

    this._syncDerivedState();
    const res = {
      ok: true,
      score: this.score,
      undoCharges: this.undoCharges,
      gameOver: this.gameOver,
    };
    this.lastEvent = res;
    return res;
  }

  /**
   * 检测当前是否满足碎片清理条件：有充能、存在 2 或 4、且清理后棋盘非空。
   */
  canPurgeSmall() {
    if (this.purgeCharges <= 0) return { ok: false, reason: 'no-charges' };
    let smallCount = 0;
    let totalCount = 0;
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        const t = this.board[r][c];
        if (!t) continue;
        totalCount++;
        if (t.value === 2 || t.value === 4) smallCount++;
      }
    }
    if (smallCount === 0) return { ok: false, reason: 'no-small-tiles' };
    if (totalCount - smallCount <= 0) return { ok: false, reason: 'would-empty-board' };
    return { ok: true, smallCount, remainingCount: totalCount - smallCount };
  }

  /**
   * 碎片清理（Purge / X）：瞬间汽化全部 2 与 4 杂块，解锁角落死局。
   */
  purgeSmall() {
    const check = this.canPurgeSmall();
    if (!check.ok) {
      return { ok: false, reason: check.reason };
    }

    const preSnap = this._createSnapshot(0);
    this._pushHistory(preSnap);

    const removed = [];
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        const t = this.board[r][c];
        if (!t) continue;
        if (t.value === 2 || t.value === 4) {
          removed.push({ id: t.id, r, c, value: t.value });
          this.board[r][c] = null;
        } else {
          t.prevR = r;
          t.prevC = c;
          t.isNew = false;
          t.mergedFrom = null;
        }
      }
    }

    this.purgeCharges -= 1;
    this._syncDerivedState();

    const res = {
      ok: true,
      removed,
      removedCount: removed.length,
      purgeCharges: this.purgeCharges,
      gameOver: this.gameOver,
    };
    this.lastEvent = res;
    return res;
  }

  canSwap() {
    return this.swapCharges > 0 && this.getTiles().length >= 2;
  }

  /**
   * 星格互换（Swap / C）：交换棋盘上任意两枚晶块的位置。
   */
  swapTiles(r1, c1, r2, c2) {
    if (this.swapCharges <= 0) {
      return { ok: false, reason: 'no-charges' };
    }
    if (
      r1 < 0 || r1 >= this.size || c1 < 0 || c1 >= this.size ||
      r2 < 0 || r2 >= this.size || c2 < 0 || c2 >= this.size
    ) {
      return { ok: false, reason: 'out-of-bounds' };
    }
    if (r1 === r2 && c1 === c2) {
      return { ok: false, reason: 'same-cell' };
    }
    const t1 = this.board[r1][c1];
    const t2 = this.board[r2][c2];
    if (!t1 || !t2) {
      return { ok: false, reason: 'empty-cell' };
    }

    const preSnap = this._createSnapshot(0);
    this._pushHistory(preSnap);

    // 清理其余晶块的旧过渡状态
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        const t = this.board[r][c];
        if (t && t !== t1 && t !== t2) {
          t.prevR = r;
          t.prevC = c;
          t.isNew = false;
          t.mergedFrom = null;
        }
      }
    }

    this.board[r1][c1] = {
      id: t2.id,
      value: t2.value,
      r: r1,
      c: c1,
      prevR: r2,
      prevC: c2,
      isNew: false,
      mergedFrom: null,
    };
    this.board[r2][c2] = {
      id: t1.id,
      value: t1.value,
      r: r2,
      c: c2,
      prevR: r1,
      prevC: c1,
      isNew: false,
      mergedFrom: null,
    };

    this.swapCharges -= 1;
    this._syncDerivedState();

    const res = {
      ok: true,
      from: { r: r1, c: c1, tile: this.board[r2][c2] },
      to: { r: r2, c: c2, tile: this.board[r1][c1] },
      swapCharges: this.swapCharges,
      gameOver: this.gameOver,
    };
    this.lastEvent = res;
    return res;
  }

  /**
   * 纯确定性 AI 最佳方向评估器（2-ply 前瞻 + 蛇形角位 + 单调性 + 平滑度 + 空位 + 合并潜力）。
   * 绝不修改当前棋盘状态，绝不推荐无效死方向。
   */
  findBestDirection() {
    const grid = this.getBoardValues();
    const order = ['up', 'left', 'right', 'down'];
    let best = null;

    for (const dir of order) {
      const sim = simulateNumericSlide(grid, dir);
      if (!sim.moved) continue;

      const immediateEval =
        evaluateNumericBoard(sim.grid) +
        Math.log2(sim.scoreGain + 1) * 18 +
        sim.mergeCount * 14;

      // 确定性 2-ply 前瞻：采样空位（最多取 6 个确定性代表格）评估最差与平均后续可走性
      const empties = [];
      for (let r = 0; r < this.size; r++) {
        for (let c = 0; c < this.size; c++) {
          if (sim.grid[r][c] === 0) empties.push([r, c]);
        }
      }

      let lookaheadScore = 0;
      if (empties.length > 0) {
        const stride = Math.max(1, Math.floor(empties.length / 6));
        const sampled = [];
        for (let i = 0; i < empties.length && sampled.length < 6; i += stride) {
          sampled.push(empties[i]);
        }

        let sumExpected = 0;
        let worstCase = Infinity;

        for (const [er, ec] of sampled) {
          // 90% 概率刷 2，10% 概率刷 4
          let cellExp = 0;
          for (const [spawnVal, prob] of [[2, 0.9], [4, 0.1]]) {
            sim.grid[er][ec] = spawnVal;
            let bestReply = -Infinity;
            let canSurvive = false;
            for (const nextDir of order) {
              const reply = simulateNumericSlide(sim.grid, nextDir);
              if (!reply.moved) continue;
              canSurvive = true;
              const repScore = evaluateNumericBoard(reply.grid) + Math.log2(reply.scoreGain + 1) * 10;
              if (repScore > bestReply) bestReply = repScore;
            }
            sim.grid[er][ec] = 0;

            const outcome = canSurvive ? bestReply : -10000;
            cellExp += outcome * prob;
            if (outcome < worstCase) worstCase = outcome;
          }
          sumExpected += cellExp;
        }
        const avgExpected = sumExpected / sampled.length;
        lookaheadScore = avgExpected * 0.55 + worstCase * 0.2;
      } else {
        lookaheadScore = hasNumericMoves(sim.grid) ? -120 : -12000;
      }

      const totalEval = immediateEval * 0.45 + lookaheadScore * 0.55;

      if (!best || totalEval > best.evaluation) {
        const meta = DIRECTION_META[dir];
        let reason = '稳固蛇形角位与空域';
        if (sim.highestMerge >= 2048) {
          reason = `可铸成耀阳星核 ${sim.highestMerge}`;
        } else if (sim.highestMerge >= 64) {
          reason = `可合成 ${sim.highestMerge} 晶核`;
        } else if (sim.mergeCount >= 2) {
          reason = `单步 ${sim.mergeCount} 重连合`;
        } else if (sim.mergeCount === 1) {
          reason = `合成 ${sim.highestMerge} 并保持有序`;
        } else if (empties.length <= 3) {
          reason = '腾挪保命避免卡死';
        }

        best = {
          direction: dir,
          arrow: meta.arrow,
          label: meta.label,
          scoreGain: sim.scoreGain,
          mergeCount: sim.mergeCount,
          highestMerge: sim.highestMerge,
          evaluation: Number(totalEval.toFixed(2)),
          reason,
        };
      }
    }

    return best;
  }

  getStats() {
    return {
      mode: this.mode,
      size: this.size,
      dailyKey: this.dailyKey,
      score: this.score,
      moves: this.moves,
      totalMerges: this.totalMerges,
      maxTile: this.maxTile,
      comboChain: this.comboChain,
      bestCombo: this.bestCombo,
      reached2048: this.reached2048,
      endlessMode: this.endlessMode,
      gameOver: this.gameOver,
      undoCharges: this.undoCharges,
      purgeCharges: this.purgeCharges,
      swapCharges: this.swapCharges,
      emptyCount: this.getEmptyCells().length,
    };
  }
}
