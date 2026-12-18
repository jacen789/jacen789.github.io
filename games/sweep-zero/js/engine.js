/**
 * 《深空扫雷 · SWEEP ZERO》核心引擎（纯 ES6，零 DOM 依赖，可直接在 Node.js 导入测试）
 *
 * 特性：
 * - 3 档标准难度（9×9 / 12×12 / 16×16）+ 每日星域挑战（确定性种子）
 * - 首击必开 3×3 安全区（首击后动态布雷）
 * - BFS 涟漪扩散展开（记录波次距离 wave）
 * - 一键连锁展开（Smart Chording）与快速自动插旗（Quick Auto-Flag）
 * - 1 次能量护盾容错（可开关，关闭解锁「纯粹专家纪录」）
 * - 确定性逻辑推导求解器（单格规则 + 联立差集规则 + 全局余雷 + 连通分量精确求解 + 诚实最低风险估算）
 */

export const DIFFICULTIES = Object.freeze({
  easy: Object.freeze({
    id: 'easy',
    label: '侦察',
    sizeLabel: '9×9',
    rows: 9,
    cols: 9,
    mines: 10,
  }),
  medium: Object.freeze({
    id: 'medium',
    label: '巡航',
    sizeLabel: '12×12',
    rows: 12,
    cols: 12,
    mines: 22,
  }),
  hard: Object.freeze({
    id: 'hard',
    label: '深空',
    sizeLabel: '16×16',
    rows: 16,
    cols: 16,
    mines: 44,
  }),
});

export const DAILY_DIFFICULTY = 'medium';

export function hashSeed(seed) {
  const str = String(seed ?? '');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 0x9e3779b9;
}

export function createRng(seed) {
  let state = typeof seed === 'number' ? (seed >>> 0) || 1 : hashSeed(seed);
  return function nextFloat() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDailyKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `sweep-zero-daily-${year}-${month}-${day}`;
}

export function getDailyDisplayDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

function makeCell(row, col, index) {
  return {
    row,
    col,
    index,
    isMine: false,
    adjacentMines: 0,
    revealed: false,
    flagged: false,
    shieldSaved: false,
    detonated: false,
    misflagged: false,
    wave: 0,
  };
}

export class SweepZeroGame {
  constructor(options = {}) {
    this.difficulty = 'medium';
    this.mode = 'standard';
    this.rows = DIFFICULTIES.medium.rows;
    this.cols = DIFFICULTIES.medium.cols;
    this.mines = DIFFICULTIES.medium.mines;
    this.shieldEnabled = true;
    this.shieldsLeft = 1;
    this.shieldUsedCount = 0;
    this.status = 'ready'; // 'ready' | 'playing' | 'won' | 'lost'
    this.minesPlaced = false;
    this.seed = null;
    this.dailyKey = null;
    this.rng = createRng(Date.now());
    this.cells = [];
    this.revealedSafeCount = 0;
    this.flaggedCount = 0;
    this.hintsUsed = 0;
    this.chordsCount = 0;
    this.movesCount = 0;
    this.firstClick = null;

    if (Object.keys(options).length > 0) {
      this.start(options);
    } else {
      this.start({ difficulty: 'medium', mode: 'standard', shieldEnabled: true });
    }
  }

  get totalCells() {
    return this.rows * this.cols;
  }

  get totalSafeCells() {
    return Math.max(0, this.totalCells - this.mines);
  }

  get minesLeft() {
    return this.mines - this.flaggedCount;
  }

  get isPureExpert() {
    return !this.shieldEnabled && this.shieldUsedCount === 0;
  }

  start(options = {}) {
    const mode = options.mode === 'daily' ? 'daily' : 'standard';
    const diffKey = mode === 'daily'
      ? DAILY_DIFFICULTY
      : (DIFFICULTIES[options.difficulty] ? options.difficulty : this.difficulty || 'medium');
    const preset = DIFFICULTIES[diffKey];

    this.mode = mode;
    this.difficulty = diffKey;
    this.rows = Number.isInteger(options.rows) && options.rows >= 3 ? options.rows : preset.rows;
    this.cols = Number.isInteger(options.cols) && options.cols >= 3 ? options.cols : preset.cols;

    const maxMines = Math.max(1, this.rows * this.cols - 1);
    const requestedMines = Number.isInteger(options.mines) ? options.mines : preset.mines;
    this.mines = Math.max(1, Math.min(maxMines, requestedMines));

    if (typeof options.shieldEnabled === 'boolean') {
      this.shieldEnabled = options.shieldEnabled;
    }
    this.shieldsLeft = this.shieldEnabled ? 1 : 0;
    this.shieldUsedCount = 0;

    this.dailyKey = mode === 'daily' ? getDailyKey(options.date || new Date()) : null;
    if (options.seed !== undefined && options.seed !== null) {
      this.seed = String(options.seed);
    } else if (this.dailyKey) {
      this.seed = this.dailyKey;
    } else {
      this.seed = `std-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
    }
    this.rng = createRng(this.seed);

    this.status = 'ready';
    this.minesPlaced = false;
    this.revealedSafeCount = 0;
    this.flaggedCount = 0;
    this.hintsUsed = 0;
    this.chordsCount = 0;
    this.movesCount = 0;
    this.firstClick = null;

    this.cells = new Array(this.rows * this.cols);
    for (let r = 0; r < this.rows; r += 1) {
      for (let c = 0; c < this.cols; c += 1) {
        const idx = r * this.cols + c;
        this.cells[idx] = makeCell(r, c, idx);
      }
    }

    if (Array.isArray(options.presetMines)) {
      this._applyPresetMines(options.presetMines);
    }

    return this;
  }

  setShieldEnabled(enabled) {
    const next = Boolean(enabled);
    this.shieldEnabled = next;
    if (this.status === 'ready') {
      this.shieldsLeft = next ? 1 : 0;
      this.shieldUsedCount = 0;
      return true;
    }
    return false;
  }

  inBounds(r, c) {
    return r >= 0 && r < this.rows && c >= 0 && c < this.cols;
  }

  indexOf(r, c) {
    return r * this.cols + c;
  }

  getCell(r, c) {
    if (!this.inBounds(r, c)) return null;
    return this.cells[r * this.cols + c];
  }

  getNeighbors(r, c) {
    const list = [];
    for (let dr = -1; dr <= 1; dr += 1) {
      const nr = r + dr;
      if (nr < 0 || nr >= this.rows) continue;
      for (let dc = -1; dc <= 1; dc += 1) {
        if (dr === 0 && dc === 0) continue;
        const nc = c + dc;
        if (nc < 0 || nc >= this.cols) continue;
        list.push(this.cells[nr * this.cols + nc]);
      }
    }
    return list;
  }

  _applyPresetMines(mineCoords) {
    const unique = new Set();
    for (const coord of mineCoords) {
      const r = Array.isArray(coord) ? coord[0] : coord.row;
      const c = Array.isArray(coord) ? coord[1] : coord.col;
      if (!this.inBounds(r, c)) continue;
      const idx = this.indexOf(r, c);
      if (unique.has(idx)) continue;
      unique.add(idx);
      this.cells[idx].isMine = true;
    }
    this.mines = unique.size;
    this.minesPlaced = true;
    this._computeAdjacentCounts();
  }

  placeMines(safeRow, safeCol) {
    if (this.minesPlaced) return;
    // Derive placement RNG deterministically from (seed, safeRow, safeCol)
    // so identical seed + identical first click produces an identical minefield.
    const placementRng = createRng(`${this.seed}|${safeRow},${safeCol}`);

    const candidates = [];
    const fallbackCandidates = [];
    for (let r = 0; r < this.rows; r += 1) {
      for (let c = 0; c < this.cols; c += 1) {
        const idx = r * this.cols + c;
        if (r === safeRow && c === safeCol) continue;
        fallbackCandidates.push(idx);
        if (Math.abs(r - safeRow) <= 1 && Math.abs(c - safeCol) <= 1) continue;
        candidates.push(idx);
      }
    }

    const pool = candidates.length >= this.mines ? candidates : fallbackCandidates;
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(placementRng() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }

    const count = Math.min(this.mines, pool.length);
    for (let i = 0; i < count; i += 1) {
      this.cells[pool[i]].isMine = true;
    }
    this.mines = count;
    this.minesPlaced = true;
    this.firstClick = { row: safeRow, col: safeCol };
    this._computeAdjacentCounts();
  }

  _computeAdjacentCounts() {
    for (let i = 0; i < this.cells.length; i += 1) {
      const cell = this.cells[i];
      if (cell.isMine) {
        cell.adjacentMines = -1;
        continue;
      }
      let count = 0;
      const neighbors = this.getNeighbors(cell.row, cell.col);
      for (let j = 0; j < neighbors.length; j += 1) {
        if (neighbors[j].isMine) count += 1;
      }
      cell.adjacentMines = count;
    }
  }

  reveal(r, c) {
    if (this.status === 'won' || this.status === 'lost') {
      return { ok: false, reason: 'game_over', status: this.status };
    }
    const startCell = this.getCell(r, c);
    if (!startCell) {
      return { ok: false, reason: 'out_of_bounds', status: this.status };
    }
    if (startCell.revealed) {
      return { ok: false, reason: 'already_revealed', status: this.status };
    }
    if (startCell.flagged) {
      return { ok: false, reason: 'flagged', status: this.status };
    }

    if (!this.minesPlaced) {
      this.placeMines(r, c);
    }
    if (this.status === 'ready') {
      this.status = 'playing';
      if (!this.firstClick) {
        this.firstClick = { row: r, col: c };
      }
    }
    this.movesCount += 1;

    if (startCell.isMine) {
      if (this.shieldEnabled && this.shieldsLeft > 0) {
        this.shieldsLeft -= 1;
        this.shieldUsedCount += 1;
        startCell.flagged = true;
        startCell.shieldSaved = true;
        this.flaggedCount += 1;
        return {
          ok: true,
          action: 'shield_absorb',
          cell: { row: r, col: c },
          shieldsLeft: this.shieldsLeft,
          revealedCells: [],
          autoFlaggedCells: [],
          maxWave: 0,
          status: this.status,
          won: false,
        };
      }
      this._triggerDefeat(startCell);
      return {
        ok: true,
        action: 'detonate',
        cell: { row: r, col: c },
        revealedCells: [{ row: r, col: c, wave: 0 }],
        autoFlaggedCells: [],
        maxWave: 0,
        status: 'lost',
        won: false,
      };
    }

    const { revealedCells, maxWave } = this._floodRevealFrom(startCell, 0);
    const autoFlaggedCells = this._checkVictory();

    return {
      ok: true,
      action: 'reveal',
      cell: { row: r, col: c },
      revealedCells,
      maxWave,
      autoFlaggedCells,
      status: this.status,
      won: this.status === 'won',
    };
  }

  _floodRevealFrom(originCell, baseWave = 0) {
    const queue = [{ cell: originCell, wave: baseWave }];
    const visited = new Set([originCell.index]);
    const revealedCells = [];
    let maxWave = baseWave;
    let head = 0;

    while (head < queue.length) {
      const { cell, wave } = queue[head];
      head += 1;
      if (cell.revealed || cell.flagged || cell.isMine) continue;

      cell.revealed = true;
      cell.wave = wave;
      this.revealedSafeCount += 1;
      if (wave > maxWave) maxWave = wave;
      revealedCells.push({
        row: cell.row,
        col: cell.col,
        adjacentMines: cell.adjacentMines,
        wave,
      });

      if (cell.adjacentMines === 0) {
        const neighbors = this.getNeighbors(cell.row, cell.col);
        for (let i = 0; i < neighbors.length; i += 1) {
          const nb = neighbors[i];
          if (nb.revealed || nb.flagged || nb.isMine || visited.has(nb.index)) continue;
          visited.add(nb.index);
          queue.push({ cell: nb, wave: wave + 1 });
        }
      }
    }

    return { revealedCells, maxWave };
  }

  _triggerDefeat(detonatedCell) {
    detonatedCell.revealed = true;
    detonatedCell.detonated = true;
    this.status = 'lost';

    for (let i = 0; i < this.cells.length; i += 1) {
      const cell = this.cells[i];
      if (cell.isMine && !cell.flagged) {
        cell.revealed = true;
      } else if (!cell.isMine && cell.flagged) {
        cell.misflagged = true;
      }
    }
  }

  _checkVictory() {
    if (this.status !== 'playing') return [];
    if (this.revealedSafeCount < this.totalSafeCells) return [];

    this.status = 'won';
    const autoFlaggedCells = [];
    for (let i = 0; i < this.cells.length; i += 1) {
      const cell = this.cells[i];
      if (cell.isMine && !cell.flagged) {
        cell.flagged = true;
        this.flaggedCount += 1;
        autoFlaggedCells.push({ row: cell.row, col: cell.col });
      }
    }
    return autoFlaggedCells;
  }

  toggleFlag(r, c) {
    if (this.status === 'won' || this.status === 'lost') {
      return { ok: false, reason: 'game_over', status: this.status };
    }
    const cell = this.getCell(r, c);
    if (!cell) {
      return { ok: false, reason: 'out_of_bounds', status: this.status };
    }
    if (cell.revealed) {
      return { ok: false, reason: 'already_revealed', status: this.status };
    }
    if (cell.shieldSaved) {
      return { ok: false, reason: 'shield_locked', row: r, col: c, status: this.status };
    }

    cell.flagged = !cell.flagged;
    this.flaggedCount += cell.flagged ? 1 : -1;
    return {
      ok: true,
      action: cell.flagged ? 'flag' : 'unflag',
      row: r,
      col: c,
      flagged: cell.flagged,
      minesLeft: this.minesLeft,
      status: this.status,
    };
  }

  chord(r, c) {
    if (this.status !== 'playing') {
      return { ok: false, reason: 'not_playing', status: this.status };
    }
    const center = this.getCell(r, c);
    if (!center || !center.revealed || center.adjacentMines <= 0) {
      return { ok: false, reason: 'not_numbered', status: this.status };
    }

    const neighbors = this.getNeighbors(r, c);
    const hiddenNeighbors = [];
    let flaggedNeighbors = 0;
    for (let i = 0; i < neighbors.length; i += 1) {
      const nb = neighbors[i];
      if (nb.flagged) {
        flaggedNeighbors += 1;
      } else if (!nb.revealed) {
        hiddenNeighbors.push(nb);
      }
    }

    if (hiddenNeighbors.length === 0) {
      return { ok: false, reason: 'already_complete', status: this.status };
    }
    if (flaggedNeighbors !== center.adjacentMines) {
      return {
        ok: false,
        reason: 'flags_mismatch',
        needed: center.adjacentMines,
        flagged: flaggedNeighbors,
        hiddenNeighbors: hiddenNeighbors.map((nb) => ({ row: nb.row, col: nb.col })),
        status: this.status,
      };
    }

    this.movesCount += 1;
    const allRevealed = [];
    const shieldAbsorbedCells = [];
    let detonatedCell = null;
    let maxWave = 0;

    for (let i = 0; i < hiddenNeighbors.length; i += 1) {
      const nb = hiddenNeighbors[i];
      if (nb.revealed || nb.flagged) continue;
      if (nb.isMine) {
        if (this.shieldEnabled && this.shieldsLeft > 0) {
          this.shieldsLeft -= 1;
          this.shieldUsedCount += 1;
          nb.flagged = true;
          nb.shieldSaved = true;
          this.flaggedCount += 1;
          shieldAbsorbedCells.push({ row: nb.row, col: nb.col });
          continue;
        }
        detonatedCell = { row: nb.row, col: nb.col };
        this._triggerDefeat(nb);
        break;
      }
      const { revealedCells, maxWave: subMax } = this._floodRevealFrom(nb, 1);
      for (let j = 0; j < revealedCells.length; j += 1) {
        allRevealed.push(revealedCells[j]);
      }
      if (subMax > maxWave) maxWave = subMax;
    }

    if (allRevealed.length > 0 && !detonatedCell) {
      this.chordsCount += 1;
    }

    const autoFlaggedCells = detonatedCell ? [] : this._checkVictory();

    return {
      ok: true,
      action: detonatedCell
        ? 'detonate'
        : (shieldAbsorbedCells.length > 0 && allRevealed.length === 0 ? 'shield_absorb' : 'chord'),
      origin: { row: r, col: c },
      revealedCells: allRevealed,
      shieldAbsorbedCells,
      detonatedCell,
      maxWave,
      autoFlaggedCells,
      shieldsLeft: this.shieldsLeft,
      status: this.status,
      won: this.status === 'won',
    };
  }

  quickAutoFlag(r, c) {
    if (this.status !== 'playing') {
      return { ok: false, reason: 'not_playing', status: this.status };
    }
    const center = this.getCell(r, c);
    if (!center || !center.revealed || center.adjacentMines <= 0) {
      return { ok: false, reason: 'not_numbered', status: this.status };
    }

    const neighbors = this.getNeighbors(r, c);
    const hiddenNeighbors = [];
    let flaggedNeighbors = 0;
    for (let i = 0; i < neighbors.length; i += 1) {
      const nb = neighbors[i];
      if (nb.flagged) {
        flaggedNeighbors += 1;
      } else if (!nb.revealed) {
        hiddenNeighbors.push(nb);
      }
    }

    const remainingNeeded = center.adjacentMines - flaggedNeighbors;
    if (remainingNeeded <= 0 || remainingNeeded !== hiddenNeighbors.length) {
      return {
        ok: false,
        reason: 'not_exact_match',
        remainingNeeded,
        hiddenCount: hiddenNeighbors.length,
        status: this.status,
      };
    }

    const flaggedCells = [];
    for (let i = 0; i < hiddenNeighbors.length; i += 1) {
      const nb = hiddenNeighbors[i];
      nb.flagged = true;
      this.flaggedCount += 1;
      flaggedCells.push({ row: nb.row, col: nb.col });
    }

    return {
      ok: true,
      action: 'auto_flag',
      origin: { row: r, col: c },
      flaggedCells,
      minesLeft: this.minesLeft,
      status: this.status,
    };
  }

  isChordReady(r, c) {
    const cell = this.getCell(r, c);
    if (!cell || !cell.revealed || cell.adjacentMines <= 0) return false;
    let flags = 0;
    let hidden = 0;
    const neighbors = this.getNeighbors(r, c);
    for (let i = 0; i < neighbors.length; i += 1) {
      if (neighbors[i].flagged) flags += 1;
      else if (!neighbors[i].revealed) hidden += 1;
    }
    return hidden > 0 && flags === cell.adjacentMines;
  }

  isQuickFlagReady(r, c) {
    const cell = this.getCell(r, c);
    if (!cell || !cell.revealed || cell.adjacentMines <= 0) return false;
    let flags = 0;
    let hidden = 0;
    const neighbors = this.getNeighbors(r, c);
    for (let i = 0; i < neighbors.length; i += 1) {
      if (neighbors[i].flagged) flags += 1;
      else if (!neighbors[i].revealed) hidden += 1;
    }
    return hidden > 0 && cell.adjacentMines - flags === hidden;
  }

  isSatisfiedComplete(r, c) {
    const cell = this.getCell(r, c);
    if (!cell || !cell.revealed || cell.adjacentMines <= 0) return false;
    let flags = 0;
    let hidden = 0;
    const neighbors = this.getNeighbors(r, c);
    for (let i = 0; i < neighbors.length; i += 1) {
      if (neighbors[i].flagged) flags += 1;
      else if (!neighbors[i].revealed) hidden += 1;
    }
    return hidden === 0 && flags === cell.adjacentMines;
  }

  getProgress() {
    if (this.totalSafeCells === 0) return 1;
    return this.revealedSafeCount / this.totalSafeCells;
  }

  /**
   * 纯确定性逻辑推导求解器（绝不偷看未开地雷真值）：
   * 1. 单格约束直接推导（已满足余格必安全 / 余雷恰等于余格必为雷）
   * 2. 联立差集约束推导（覆盖 1-1 边缘、1-2-1、一般重叠差集相减）
   * 3. 全局余雷推导
   * 4. 有界连通分量精确回溯求解（解决三元及以上耦合逻辑）
   * 5. 若遇罕见无必然解局面，诚实给出数学估算最低风险格
   */
  findLogicalMove({ recordHint = false } = {}) {
    if (this.status === 'won' || this.status === 'lost') return null;

    if (recordHint) {
      this.hintsUsed += 1;
    }

    if (!this.minesPlaced) {
      const r = Math.floor(this.rows / 2);
      const c = Math.floor(this.cols / 2);
      return {
        type: 'safe',
        rule: 'first_click',
        deterministic: true,
        row: r,
        col: c,
        targets: [{ row: r, col: c }],
        sourceCells: [],
        reason: `首击必开 3×3 安全区：推荐先点击中央坐标 (${r + 1},${c + 1}) 展开星域`,
      };
    }

    const constraints = [];
    for (let i = 0; i < this.cells.length; i += 1) {
      const cell = this.cells[i];
      if (!cell.revealed || cell.adjacentMines <= 0) continue;

      const neighbors = this.getNeighbors(cell.row, cell.col);
      const hiddenIndices = [];
      let flaggedCount = 0;
      for (let j = 0; j < neighbors.length; j += 1) {
        const nb = neighbors[j];
        if (nb.flagged) flaggedCount += 1;
        else if (!nb.revealed) hiddenIndices.push(nb.index);
      }

      const remaining = cell.adjacentMines - flaggedCount;
      if (remaining < 0) {
        return {
          type: 'contradiction',
          rule: 'overflagged',
          deterministic: true,
          row: cell.row,
          col: cell.col,
          targets: [{ row: cell.row, col: cell.col }],
          sourceCells: [{ row: cell.row, col: cell.col }],
          reason: `逻辑冲突：格 (${cell.row + 1},${cell.col + 1}) 的「${cell.adjacentMines}」周边标旗超出，请排查误标旗帜`,
        };
      }
      if (remaining > hiddenIndices.length) {
        return {
          type: 'contradiction',
          rule: 'impossible_remaining',
          deterministic: true,
          row: cell.row,
          col: cell.col,
          targets: [{ row: cell.row, col: cell.col }],
          sourceCells: [{ row: cell.row, col: cell.col }],
          reason: `逻辑冲突：格 (${cell.row + 1},${cell.col + 1}) 的余雷数超过未开格数，请核查附近标旗`,
        };
      }

      if (hiddenIndices.length > 0) {
        constraints.push({
          row: cell.row,
          col: cell.col,
          index: cell.index,
          adjacentMines: cell.adjacentMines,
          remaining,
          hidden: hiddenIndices,
          hiddenSet: new Set(hiddenIndices),
        });
      }
    }

    // --- 阶段 1：单格直接推导（优先返回安全格，其次返回必雷格） ---
    let singleMineFallback = null;
    for (let i = 0; i < constraints.length; i += 1) {
      const con = constraints[i];
      if (con.remaining === 0) {
        const targets = con.hidden.map((idx) => ({
          row: this.cells[idx].row,
          col: this.cells[idx].col,
        }));
        const first = targets[0];
        return {
          type: 'safe',
          rule: 'single_safe',
          deterministic: true,
          row: first.row,
          col: first.col,
          targets,
          sourceCells: [{ row: con.row, col: con.col }],
          reason: `逻辑推导：格 (${con.row + 1},${con.col + 1}) 的「${con.adjacentMines}」已满足，周边余格必定安全`,
        };
      }
      if (con.remaining === con.hidden.length && !singleMineFallback) {
        const targets = con.hidden.map((idx) => ({
          row: this.cells[idx].row,
          col: this.cells[idx].col,
        }));
        const first = targets[0];
        singleMineFallback = {
          type: 'mine',
          rule: 'single_mine',
          deterministic: true,
          row: first.row,
          col: first.col,
          targets,
          sourceCells: [{ row: con.row, col: con.col }],
          reason: `逻辑推导：格 (${con.row + 1},${con.col + 1}) 剩余 ${con.remaining} 雷恰等于余下 ${con.hidden.length} 个未开格，必为地雷`,
        };
      }
    }
    if (singleMineFallback) return singleMineFallback;

    // --- 阶段 2：联立差集约束推导（覆盖子集相减 & 1-2-1 等一般重叠差集） ---
    let coupledMineFallback = null;
    for (let i = 0; i < constraints.length; i += 1) {
      const a = constraints[i];
      for (let j = i + 1; j < constraints.length; j += 1) {
        const b = constraints[j];
        // 快速空间剪枝：若两数字格切比雪夫距离 > 2，不可能有共享邻格
        if (Math.abs(a.row - b.row) > 2 || Math.abs(a.col - b.col) > 2) continue;

        let sharedCount = 0;
        const onlyA = [];
        const onlyB = [];
        for (let k = 0; k < a.hidden.length; k += 1) {
          const idx = a.hidden[k];
          if (b.hiddenSet.has(idx)) sharedCount += 1;
          else onlyA.push(idx);
        }
        if (sharedCount === 0) continue;

        for (let k = 0; k < b.hidden.length; k += 1) {
          const idx = b.hidden[k];
          if (!a.hiddenSet.has(idx)) onlyB.push(idx);
        }

        const pairResult = this._evaluateCoupledPair(a, b, onlyA, onlyB)
          || this._evaluateCoupledPair(b, a, onlyB, onlyA);

        if (!pairResult) continue;
        if (pairResult.type === 'contradiction' || pairResult.type === 'safe') {
          return pairResult;
        }
        if (pairResult.type === 'mine' && !coupledMineFallback) {
          coupledMineFallback = pairResult;
        }
      }
    }
    if (coupledMineFallback) return coupledMineFallback;

    // --- 阶段 3：全局余雷推导 ---
    const allHidden = [];
    for (let i = 0; i < this.cells.length; i += 1) {
      if (!this.cells[i].revealed && !this.cells[i].flagged) {
        allHidden.push(this.cells[i]);
      }
    }
    const remainingTotalMines = this.mines - this.flaggedCount;
    if (remainingTotalMines < 0 || remainingTotalMines > allHidden.length) {
      const ref = constraints[0] || allHidden[0];
      return {
        type: 'contradiction',
        rule: 'global_count_mismatch',
        deterministic: true,
        row: ref ? ref.row : 0,
        col: ref ? ref.col : 0,
        targets: ref ? [{ row: ref.row, col: ref.col }] : [],
        sourceCells: [],
        reason: '逻辑冲突：全局剩余地雷数与当前未开格数矛盾，请核查误标旗帜',
      };
    }

    if (remainingTotalMines === 0 && allHidden.length > 0) {
      const targets = allHidden.map((cell) => ({ row: cell.row, col: cell.col }));
      return {
        type: 'safe',
        rule: 'global_zero',
        deterministic: true,
        row: targets[0].row,
        col: targets[0].col,
        targets,
        sourceCells: [],
        reason: `全局余雷推导：全部地雷已标记完毕，余下未开格 (${targets[0].row + 1},${targets[0].col + 1}) 必定安全`,
      };
    }

    if (remainingTotalMines === allHidden.length && allHidden.length > 0) {
      const targets = allHidden.map((cell) => ({ row: cell.row, col: cell.col }));
      return {
        type: 'mine',
        rule: 'global_all_mines',
        deterministic: true,
        row: targets[0].row,
        col: targets[0].col,
        targets,
        sourceCells: [],
        reason: `全局余雷推导：剩余 ${remainingTotalMines} 雷恰等于全图未开格数，(${targets[0].row + 1},${targets[0].col + 1}) 必为地雷`,
      };
    }

    // --- 阶段 4：连通分量精确回溯求解（捕捉多格联合约束 + 精确安全率计算） ---
    const tankAnalysis = this._solveFrontierComponents(constraints, allHidden, remainingTotalMines);
    if (tankAnalysis.deterministicMove) {
      return tankAnalysis.deterministicMove;
    }

    // --- 阶段 5：诚实最低风险估算（仅当局面确无必然逻辑解时） ---
    return this._buildLowestRiskMove(allHidden, constraints, tankAnalysis, remainingTotalMines);
  }

  _evaluateCoupledPair(a, b, onlyA, onlyB) {
    // R(B) - R(A) = mines(onlyB) - mines(onlyA)
    const diff = b.remaining - a.remaining;

    // 冲突检测：mines(onlyB) <= onlyB.length 且 mines(onlyA) >= 0 => diff 必 <= onlyB.length
    if (diff > onlyB.length) {
      return {
        type: 'contradiction',
        rule: 'coupled_contradiction',
        deterministic: true,
        row: b.row,
        col: b.col,
        targets: [{ row: b.row, col: b.col }],
        sourceCells: [
          { row: a.row, col: a.col },
          { row: b.row, col: b.col },
        ],
        reason: `逻辑冲突：格 (${a.row + 1},${a.col + 1}) 与格 (${b.row + 1},${b.col + 1}) 约束矛盾，请核查周边标旗`,
      };
    }

    // 情况 1：A 是 B 的真子集且剩余雷数相等 => onlyB 必定全部安全
    if (onlyA.length === 0 && onlyB.length > 0 && diff === 0) {
      const targets = onlyB.map((idx) => ({
        row: this.cells[idx].row,
        col: this.cells[idx].col,
      }));
      const first = targets[0];
      return {
        type: 'safe',
        rule: 'subset_safe',
        deterministic: true,
        row: first.row,
        col: first.col,
        targets,
        sourceCells: [
          { row: a.row, col: a.col },
          { row: b.row, col: b.col },
        ],
        reason: `联立差集推导：格 (${a.row + 1},${a.col + 1}) 的未开区包含于格 (${b.row + 1},${b.col + 1}) 且余雷相同，(${first.row + 1},${first.col + 1}) 必定安全`,
      };
    }

    // 情况 2：一般耦合差集定理 diff === onlyB.length
    // 必有 mines(onlyB) = onlyB.length（全雷）且 mines(onlyA) = 0（全安全）
    if (diff === onlyB.length && (onlyA.length > 0 || onlyB.length > 0)) {
      if (onlyA.length > 0) {
        const targets = onlyA.map((idx) => ({
          row: this.cells[idx].row,
          col: this.cells[idx].col,
        }));
        const first = targets[0];
        return {
          type: 'safe',
          rule: 'coupled_safe',
          deterministic: true,
          row: first.row,
          col: first.col,
          targets,
          sourceCells: [
            { row: a.row, col: a.col },
            { row: b.row, col: b.col },
          ],
          reason: `联立差集推导：格 (${a.row + 1},${a.col + 1}) 与格 (${b.row + 1},${b.col + 1}) 差集相减后，(${first.row + 1},${first.col + 1}) 必定安全`,
        };
      }
      const targets = onlyB.map((idx) => ({
        row: this.cells[idx].row,
        col: this.cells[idx].col,
      }));
      const first = targets[0];
      return {
        type: 'mine',
        rule: 'coupled_mine',
        deterministic: true,
        row: first.row,
        col: first.col,
        targets,
        sourceCells: [
          { row: a.row, col: a.col },
          { row: b.row, col: b.col },
        ],
        reason: `联立差集推导：格 (${a.row + 1},${a.col + 1}) 与格 (${b.row + 1},${b.col + 1}) 差集余 ${diff} 雷，(${first.row + 1},${first.col + 1}) 必为地雷`,
      };
    }

    return null;
  }

  _solveFrontierComponents(constraints, allHidden, remainingTotalMines) {
    const frontierSet = new Set();
    const cellToConstraints = new Map();

    for (let ci = 0; ci < constraints.length; ci += 1) {
      const con = constraints[ci];
      for (let k = 0; k < con.hidden.length; k += 1) {
        const idx = con.hidden[k];
        frontierSet.add(idx);
        let list = cellToConstraints.get(idx);
        if (!list) {
          list = [];
          cellToConstraints.set(idx, list);
        }
        list.push(ci);
      }
    }

    const visitedCells = new Set();
    const probByCell = new Map();
    let deterministicMine = null;
    let allComponentsSolved = true;
    let sumMinComponentMines = 0;
    let sumMaxComponentMines = 0;
    let sumExpectedFrontierMines = 0;

    for (const startIdx of frontierSet) {
      if (visitedCells.has(startIdx)) continue;

      const compCells = [];
      const compConstraintIds = new Set();
      const queue = [startIdx];
      visitedCells.add(startIdx);

      let head = 0;
      while (head < queue.length) {
        const curr = queue[head];
        head += 1;
        compCells.push(curr);
        const cList = cellToConstraints.get(curr) || [];
        for (let i = 0; i < cList.length; i += 1) {
          const cid = cList[i];
          if (compConstraintIds.has(cid)) continue;
          compConstraintIds.add(cid);
          const con = constraints[cid];
          for (let j = 0; j < con.hidden.length; j += 1) {
            const nbIdx = con.hidden[j];
            if (!visitedCells.has(nbIdx)) {
              visitedCells.add(nbIdx);
              queue.push(nbIdx);
            }
          }
        }
      }

      if (compCells.length > 18) {
        allComponentsSolved = false;
        continue;
      }

      const compConstraints = [...compConstraintIds].map((cid) => constraints[cid]);
      const solved = this._backtrackComponent(compCells, compConstraints, remainingTotalMines);
      if (!solved.completed) {
        allComponentsSolved = false;
        continue;
      }

      if (solved.totalSolutions === 0) {
        const src = compConstraints[0];
        return {
          deterministicMove: {
            type: 'contradiction',
            rule: 'tank_contradiction',
            deterministic: true,
            row: src.row,
            col: src.col,
            targets: [{ row: src.row, col: src.col }],
            sourceCells: compConstraints.slice(0, 3).map((c) => ({ row: c.row, col: c.col })),
            reason: `逻辑冲突：格 (${src.row + 1},${src.col + 1}) 所在区域无合法布雷解，请排查误标旗帜`,
          },
          probByCell,
          frontierSet,
          allComponentsSolved: false,
          expectedFrontierMines: 0,
        };
      }

      sumMinComponentMines += solved.minMines;
      sumMaxComponentMines += solved.maxMines;

      const safeTargets = [];
      const mineTargets = [];
      for (let i = 0; i < compCells.length; i += 1) {
        const idx = compCells[i];
        const count = solved.mineCounts[i];
        const prob = count / solved.totalSolutions;
        probByCell.set(idx, prob);
        sumExpectedFrontierMines += prob;

        if (count === 0) {
          safeTargets.push({ row: this.cells[idx].row, col: this.cells[idx].col });
        } else if (count === solved.totalSolutions) {
          mineTargets.push({ row: this.cells[idx].row, col: this.cells[idx].col });
        }
      }

      const sources = compConstraints.slice(0, 3).map((c) => ({ row: c.row, col: c.col }));
      if (safeTargets.length > 0) {
        const first = safeTargets[0];
        return {
          deterministicMove: {
            type: 'safe',
            rule: 'tank_safe',
            deterministic: true,
            row: first.row,
            col: first.col,
            targets: safeTargets,
            sourceCells: sources,
            reason: `多格联合推导：综合周边边界数字约束，(${first.row + 1},${first.col + 1}) 在所有合法方案中均必定安全`,
          },
          probByCell,
          frontierSet,
          allComponentsSolved,
          expectedFrontierMines: sumExpectedFrontierMines,
        };
      }
      if (mineTargets.length > 0 && !deterministicMine) {
        const first = mineTargets[0];
        deterministicMine = {
          type: 'mine',
          rule: 'tank_mine',
          deterministic: true,
          row: first.row,
          col: first.col,
          targets: mineTargets,
          sourceCells: sources,
          reason: `多格联合推导：综合周边边界数字约束，(${first.row + 1},${first.col + 1}) 在所有合法方案中必为地雷`,
        };
      }
    }

    if (deterministicMine) {
      return {
        deterministicMove: deterministicMine,
        probByCell,
        frontierSet,
        allComponentsSolved,
        expectedFrontierMines: sumExpectedFrontierMines,
      };
    }

    // 检查外部非边界格是否可由总余雷数锁定
    const exteriorCells = allHidden.filter((cell) => !frontierSet.has(cell.index));
    if (allComponentsSolved && exteriorCells.length > 0) {
      if (sumMinComponentMines === remainingTotalMines) {
        const targets = exteriorCells.map((c) => ({ row: c.row, col: c.col }));
        return {
          deterministicMove: {
            type: 'safe',
            rule: 'global_exterior_safe',
            deterministic: true,
            row: targets[0].row,
            col: targets[0].col,
            targets,
            sourceCells: [],
            reason: `全局余雷推导：剩余地雷必全部位于已知数字边界内，外围格 (${targets[0].row + 1},${targets[0].col + 1}) 必定安全`,
          },
          probByCell,
          frontierSet,
          allComponentsSolved,
          expectedFrontierMines: sumExpectedFrontierMines,
        };
      }
      if (remainingTotalMines - sumMaxComponentMines === exteriorCells.length) {
        const targets = exteriorCells.map((c) => ({ row: c.row, col: c.col }));
        return {
          deterministicMove: {
            type: 'mine',
            rule: 'global_exterior_mine',
            deterministic: true,
            row: targets[0].row,
            col: targets[0].col,
            targets,
            sourceCells: [],
            reason: `全局余雷推导：边界外余雷数恰等于外围未开格数，(${targets[0].row + 1},${targets[0].col + 1}) 必为地雷`,
          },
          probByCell,
          frontierSet,
          allComponentsSolved,
          expectedFrontierMines: sumExpectedFrontierMines,
        };
      }
    }

    return {
      deterministicMove: null,
      probByCell,
      frontierSet,
      allComponentsSolved,
      expectedFrontierMines: sumExpectedFrontierMines,
    };
  }

  _backtrackComponent(compCells, compConstraints, maxTotalMines) {
    const n = compCells.length;
    const localIdx = new Map();
    for (let i = 0; i < n; i += 1) {
      localIdx.set(compCells[i], i);
    }

    // 将变量按连接约束度降序排序以大幅提升剪枝效率
    const cellCons = Array.from({ length: n }, () => []);
    const conRemaining = new Int32Array(compConstraints.length);
    const conUnassigned = new Int32Array(compConstraints.length);

    for (let ci = 0; ci < compConstraints.length; ci += 1) {
      const con = compConstraints[ci];
      conRemaining[ci] = con.remaining;
      conUnassigned[ci] = con.hidden.length;
      for (let k = 0; k < con.hidden.length; k += 1) {
        const li = localIdx.get(con.hidden[k]);
        if (li !== undefined) cellCons[li].push(ci);
      }
    }

    const order = Array.from({ length: n }, (_, i) => i)
      .sort((a, b) => cellCons[b].length - cellCons[a].length);

    const assignment = new Int8Array(n);
    const mineCounts = new Int32Array(n);
    let totalSolutions = 0;
    let minMines = Infinity;
    let maxMines = -1;
    let steps = 0;
    const MAX_STEPS = 12000;
    let aborted = false;

    const dfs = (pos, usedMines) => {
      if (aborted) return;
      steps += 1;
      if (steps > MAX_STEPS) {
        aborted = true;
        return;
      }
      if (usedMines > maxTotalMines) return;

      if (pos === n) {
        totalSolutions += 1;
        if (usedMines < minMines) minMines = usedMines;
        if (usedMines > maxMines) maxMines = usedMines;
        for (let i = 0; i < n; i += 1) {
          if (assignment[i] === 1) mineCounts[i] += 1;
        }
        return;
      }

      const v = order[pos];
      const related = cellCons[v];

      for (let val = 0; val <= 1; val += 1) {
        if (val === 1 && usedMines + 1 > maxTotalMines) continue;
        let feasible = true;
        for (let i = 0; i < related.length; i += 1) {
          const ci = related[i];
          const nextRem = conRemaining[ci] - val;
          const nextUn = conUnassigned[ci] - 1;
          if (nextRem < 0 || nextRem > nextUn) {
            feasible = false;
            break;
          }
        }
        if (!feasible) continue;

        assignment[v] = val;
        for (let i = 0; i < related.length; i += 1) {
          const ci = related[i];
          conRemaining[ci] -= val;
          conUnassigned[ci] -= 1;
        }

        dfs(pos + 1, usedMines + val);

        for (let i = 0; i < related.length; i += 1) {
          const ci = related[i];
          conRemaining[ci] += val;
          conUnassigned[ci] += 1;
        }
      }
    };

    dfs(0, 0);
    return {
      completed: !aborted,
      totalSolutions,
      mineCounts,
      minMines: totalSolutions > 0 ? minMines : 0,
      maxMines: totalSolutions > 0 ? maxMines : 0,
    };
  }

  _buildLowestRiskMove(allHidden, constraints, tankAnalysis, remainingTotalMines) {
    if (allHidden.length === 0) return null;

    const { probByCell, frontierSet, allComponentsSolved, expectedFrontierMines } = tankAnalysis;
    const exteriorCount = allHidden.filter((cell) => !frontierSet.has(cell.index)).length;
    const baseGlobalProb = Math.max(0, Math.min(1, remainingTotalMines / allHidden.length));
    const exteriorProb = allComponentsSolved && exteriorCount > 0
      ? Math.max(0, Math.min(1, (remainingTotalMines - expectedFrontierMines) / exteriorCount))
      : baseGlobalProb;

    // 针对超大未精确求解的边界分量，按相邻约束局部雷率估算
    const localApprox = new Map();
    for (let i = 0; i < constraints.length; i += 1) {
      const con = constraints[i];
      const ratio = con.remaining / con.hidden.length;
      for (let k = 0; k < con.hidden.length; k += 1) {
        const idx = con.hidden[k];
        const prev = localApprox.get(idx);
        if (prev === undefined || ratio > prev) {
          localApprox.set(idx, ratio);
        }
      }
    }

    let bestCell = allHidden[0];
    let bestProb = 2;

    for (let i = 0; i < allHidden.length; i += 1) {
      const cell = allHidden[i];
      let prob;
      if (probByCell.has(cell.index)) {
        prob = probByCell.get(cell.index);
      } else if (localApprox.has(cell.index)) {
        prob = localApprox.get(cell.index);
      } else {
        prob = exteriorProb;
      }

      if (prob < bestProb - 1e-6) {
        bestProb = prob;
        bestCell = cell;
      }
    }

    const clampedProb = Math.max(0.01, Math.min(0.99, bestProb));
    const safePercent = Math.max(1, Math.min(99, Math.round((1 - clampedProb) * 100)));

    return {
      type: 'guess',
      rule: 'lowest_risk',
      deterministic: false,
      row: bestCell.row,
      col: bestCell.col,
      targets: [{ row: bestCell.row, col: bestCell.col }],
      sourceCells: [],
      risk: clampedProb,
      safePercent,
      reason: `当前无必然逻辑解：已估算最低风险格 (${bestCell.row + 1},${bestCell.col + 1})（预估安全率 ${safePercent}%）`,
    };
  }

  getSummary() {
    const preset = DIFFICULTIES[this.difficulty] || DIFFICULTIES.medium;
    return {
      difficulty: this.difficulty,
      difficultyLabel: preset.label,
      sizeLabel: `${this.rows}×${this.cols}`,
      mode: this.mode,
      dailyKey: this.dailyKey,
      status: this.status,
      mines: this.mines,
      minesLeft: this.minesLeft,
      revealedSafeCount: this.revealedSafeCount,
      totalSafeCells: this.totalSafeCells,
      progress: this.getProgress(),
      shieldEnabled: this.shieldEnabled,
      shieldsLeft: this.shieldsLeft,
      shieldUsedCount: this.shieldUsedCount,
      isPureExpert: this.isPureExpert,
      hintsUsed: this.hintsUsed,
      chordsCount: this.chordsCount,
      movesCount: this.movesCount,
    };
  }
}
