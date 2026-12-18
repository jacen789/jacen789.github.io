/**
 * 《晶穹三消 · STAR MATCH》纯逻辑核心引擎（零 DOM 依赖，100% Node 可直接导入测试）
 */

export const GRID_SIZE = 8;
export const BASE_GEM_SCORE = 40;
export const BLITZ_DURATION = 60;
export const BLITZ_BONUS_SEC = 2;
export const FEVER_MAX = 100;
export const FEVER_DURATION = 8;

export const GEM_TYPES = [
  { id: 0, key: 'brass',  name: '琥珀六晶', shape: 'hexagon',  color: '#e2a84b', light: '#fef3c7', dark: '#925c14' },
  { id: 1, key: 'ice',    name: '冰穹菱晶', shape: 'diamond',  color: '#38bdf8', light: '#e0f2fe', dark: '#0369a1' },
  { id: 2, key: 'jade',   name: '星翠方晶', shape: 'square',   color: '#2dd4bf', light: '#ccfbf1', dark: '#0f766e' },
  { id: 3, key: 'coral',  name: '赤曜三角', shape: 'triangle', color: '#f43f5e', light: '#ffe4e6', dark: '#9f1239' },
  { id: 4, key: 'amber',  name: '烈阳星晶', shape: 'star',     color: '#f59e0b', light: '#fef08a', dark: '#9a3412' },
  { id: 5, key: 'silver', name: '银霜圆晶', shape: 'circle',   color: '#e2e8f0', light: '#ffffff', dark: '#64748b' },
];

export const SPECIAL_TYPES = {
  BEAM_H: 'beam_h',
  BEAM_V: 'beam_v',
  BOMB: 'bomb',
  CORE: 'core',
};

export const BUFF_POOL = [
  {
    id: 'start_beams',
    name: '开局激光阵',
    tag: '开局特效',
    icon: '⚡',
    desc: '后续每关开局自带 +2 颗行/列激光晶，直接起爆爽消。',
  },
  {
    id: 'extra_moves',
    name: '星轨续航',
    tag: '步数增益',
    icon: '✦',
    desc: '后续每关步数上限 +4，充裕容错轻松冲击高连锁。',
  },
  {
    id: 'combo_amp',
    name: '连锁增幅',
    tag: '倍率强化',
    icon: '×',
    desc: '每次连锁坠落倍率额外 +0.5×，瀑布连消得分翻倍暴涨。',
  },
  {
    id: 'blast_amp',
    name: '超新星扩容',
    tag: '爆破强化',
    icon: '◎',
    desc: '超新星核爆破范围扩大至 5×5，激光晶同步溅射邻格。',
  },
  {
    id: 'start_core',
    name: '虹晶先驱',
    tag: '核心武装',
    icon: '◈',
    desc: '后续每关开局自带 +1 颗虹晶核心，任意换色全屏汽化。',
  },
  {
    id: 'score_boost',
    name: '星能过载',
    tag: '全能增伤',
    icon: '▲',
    desc: '所有消除与特效爆破星能得分永久提升 +30%。',
  },
];

export function getDailyKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `star-match-daily-${y}-${m}-${d}`;
}

export function hashSeed(seed) {
  const str = String(seed ?? 'star-match');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed) {
  let state = hashSeed(seed) || 0x9e3779b9;
  return function nextFloat() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cellKey(r, c) {
  return `${r},${c}`;
}

function parseKey(k) {
  const idx = k.indexOf(',');
  return { r: Number(k.slice(0, idx)), c: Number(k.slice(idx + 1)) };
}

function inBounds(r, c) {
  return r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE;
}

function cloneGem(gem) {
  if (!gem) return null;
  return { id: gem.id, color: gem.color, special: gem.special };
}

export function cloneGrid(grid) {
  return grid.map((row) => row.map(cloneGem));
}

export function cloneIce(ice) {
  return ice.map((row) => row.slice());
}

function isBeam(special) {
  return special === SPECIAL_TYPES.BEAM_H || special === SPECIAL_TYPES.BEAM_V;
}

/**
 * 识别棋盘上所有三连/四连/五连与 L/T 交叉簇（仅统计 color >= 0 的常规与激光/炸弹晶石）
 */
export function detectMatches(grid) {
  const hRuns = [];
  const vRuns = [];

  for (let r = 0; r < GRID_SIZE; r += 1) {
    let c = 0;
    while (c < GRID_SIZE) {
      const g = grid[r][c];
      if (!g || g.color < 0) {
        c += 1;
        continue;
      }
      let end = c + 1;
      while (end < GRID_SIZE && grid[r][end] && grid[r][end].color === g.color) {
        end += 1;
      }
      const len = end - c;
      if (len >= 3) {
        const cells = [];
        for (let k = c; k < end; k += 1) cells.push({ r, c: k });
        hRuns.push({ dir: 'h', color: g.color, length: len, cells });
      }
      c = end;
    }
  }

  for (let c = 0; c < GRID_SIZE; c += 1) {
    let r = 0;
    while (r < GRID_SIZE) {
      const g = grid[r][c];
      if (!g || g.color < 0) {
        r += 1;
        continue;
      }
      let end = r + 1;
      while (end < GRID_SIZE && grid[end][c] && grid[end][c].color === g.color) {
        end += 1;
      }
      const len = end - r;
      if (len >= 3) {
        const cells = [];
        for (let k = r; k < end; k += 1) cells.push({ r: k, c });
        vRuns.push({ dir: 'v', color: g.color, length: len, cells });
      }
      r = end;
    }
  }

  const allRuns = [...hRuns, ...vRuns];
  if (allRuns.length === 0) return [];

  // 构建同色共享格邻接，把相交的横竖连消合并为一个簇
  const cellToRunIndices = new Map();
  allRuns.forEach((run, idx) => {
    for (const cell of run.cells) {
      const k = cellKey(cell.r, cell.c);
      if (!cellToRunIndices.has(k)) cellToRunIndices.set(k, []);
      cellToRunIndices.get(k).push(idx);
    }
  });

  const visited = new Array(allRuns.length).fill(false);
  const clusters = [];

  for (let i = 0; i < allRuns.length; i += 1) {
    if (visited[i]) continue;
    const queue = [i];
    visited[i] = true;
    const clusterRuns = [];
    const clusterColor = allRuns[i].color;

    while (queue.length > 0) {
      const cur = queue.shift();
      const run = allRuns[cur];
      clusterRuns.push(run);
      for (const cell of run.cells) {
        const neighbors = cellToRunIndices.get(cellKey(cell.r, cell.c)) || [];
        for (const nIdx of neighbors) {
          if (!visited[nIdx] && allRuns[nIdx].color === clusterColor) {
            visited[nIdx] = true;
            queue.push(nIdx);
          }
        }
      }
    }

    const hSet = new Set();
    const vSet = new Set();
    const cellMap = new Map();
    let maxH = 0;
    let maxV = 0;
    let longestRun = clusterRuns[0];

    for (const run of clusterRuns) {
      if (run.length > longestRun.length) longestRun = run;
      if (run.dir === 'h') {
        if (run.length > maxH) maxH = run.length;
        for (const cell of run.cells) hSet.add(cellKey(cell.r, cell.c));
      } else {
        if (run.length > maxV) maxV = run.length;
        for (const cell of run.cells) vSet.add(cellKey(cell.r, cell.c));
      }
      for (const cell of run.cells) {
        cellMap.set(cellKey(cell.r, cell.c), cell);
      }
    }

    let intersectionCell = null;
    for (const k of hSet) {
      if (vSet.has(k)) {
        intersectionCell = parseKey(k);
        break;
      }
    }

    const hasIntersection = Boolean(intersectionCell);
    let spawnSpecial = null;
    if (maxH >= 5 || maxV >= 5) {
      spawnSpecial = SPECIAL_TYPES.CORE;
    } else if (hasIntersection) {
      spawnSpecial = SPECIAL_TYPES.BOMB;
    } else if (maxH === 4) {
      spawnSpecial = SPECIAL_TYPES.BEAM_H;
    } else if (maxV === 4) {
      spawnSpecial = SPECIAL_TYPES.BEAM_V;
    }

    const defaultAnchor = intersectionCell || longestRun.cells[Math.floor(longestRun.cells.length / 2)];

    clusters.push({
      color: clusterColor,
      cells: [...cellMap.values()],
      cellKeys: new Set(cellMap.keys()),
      maxH,
      maxV,
      hasIntersection,
      intersectionCell,
      defaultAnchor,
      spawnSpecial,
    });
  }

  return clusters;
}

function buildStageConfig(stage, activeBuffs, isDaily) {
  const extraMoves = activeBuffs.extraMoves || 0;
  const baseMoves = isDaily ? 24 : Math.min(28, 20 + Math.floor((stage - 1) / 2) * 2);
  const moves = baseMoves + extraMoves;
  const targetScore = isDaily
    ? 2400 + (stage - 1) * 1800
    : Math.round(1600 + (stage - 1) * 1450 + Math.pow(Math.max(0, stage - 1), 1.35) * 280);

  const ice = Array.from({ length: GRID_SIZE }, () => new Array(GRID_SIZE).fill(0));
  const pattern = (stage - 1 + (isDaily ? 1 : 0)) % 4;
  const reinforced = stage >= 3 ? 2 : 1;

  if (pattern === 0) {
    // 中心六星霜晶阵（6 格）
    const coords = [[3, 2], [3, 3], [3, 4], [3, 5], [4, 3], [4, 4]];
    for (const [r, c] of coords) ice[r][c] = 1;
    if (stage >= 5) {
      ice[3][3] = 2;
      ice[4][4] = 2;
    }
  } else if (pattern === 1) {
    // 对称轨道菱形冰阵（8 格）
    const coords = [[2, 3], [2, 4], [3, 2], [3, 5], [4, 2], [4, 5], [5, 3], [5, 4]];
    for (const [r, c] of coords) ice[r][c] = 1;
    if (stage >= 4) {
      ice[3][3] = reinforced;
      ice[4][4] = reinforced;
    }
  } else if (pattern === 2) {
    // 双环晶盾（10 格含双层冻晶）
    const coords = [[2, 2], [2, 5], [3, 3], [3, 4], [4, 3], [4, 4], [5, 2], [5, 5], [3, 2], [4, 5]];
    for (const [r, c] of coords) ice[r][c] = 1;
    ice[3][3] = reinforced;
    ice[4][4] = reinforced;
  } else {
    // 星穹十字堡垒（12 格）
    const coords = [
      [1, 3], [1, 4], [6, 3], [6, 4],
      [3, 1], [4, 1], [3, 6], [4, 6],
      [3, 3], [3, 4], [4, 3], [4, 4],
    ];
    for (const [r, c] of coords) ice[r][c] = 1;
    ice[3][3] = reinforced;
    ice[3][4] = reinforced;
    ice[4][3] = reinforced;
    ice[4][4] = reinforced;
  }

  // 从第 2 关起交替附带特定晶石收集目标（第 1 关只设分数 + 破冰，上手零负担）
  let goalGemColor = null;
  let goalGemTarget = 0;
  if (stage >= 2 || isDaily) {
    goalGemColor = (stage + (isDaily ? 2 : 0)) % GEM_TYPES.length;
    goalGemTarget = Math.min(34, 14 + stage * 3);
  }

  return { moves, targetScore, ice, goalGemColor, goalGemTarget };
}

export class StarMatchGame {
  constructor() {
    this.mode = 'campaign';
    this.phase = 'idle'; // 'idle' | 'playing' | 'stage_clear' | 'gameover'
    this.seed = '';
    this.rng = createRng('star-match');
    this.nextGemId = 1;

    this.grid = Array.from({ length: GRID_SIZE }, () => new Array(GRID_SIZE).fill(null));
    this.ice = Array.from({ length: GRID_SIZE }, () => new Array(GRID_SIZE).fill(0));

    this.score = 0;
    this.stage = 1;
    this.stageStartScore = 0;
    this.stageTargetScore = 1600;
    this.movesRemaining = 20;
    this.maxMoves = 20;
    this.goalGemColor = null;
    this.goalGemTarget = 0;
    this.goalGemCollected = 0;
    this.stageMoveBonus = 0;

    this.timeRemaining = BLITZ_DURATION;
    this.blitzBonusTotal = 0;
    this.fever = 0;
    this.feverActive = false;
    this.feverTimer = 0;

    this.bestCombo = 0;
    this.totalCleared = 0;
    this.swapsCount = 0;
    this.shufflesCount = 0;

    this.activeBuffs = {
      startBeams: 0,
      extraMoves: 0,
      comboBonus: 0,
      blastAmp: 0,
      startCore: 0,
      scoreBoost: 0,
      list: [],
    };
    this.pendingBuffChoices = [];
  }

  _randInt(max) {
    return Math.floor(this.rng() * max);
  }

  _createGem(color, special = null) {
    return {
      id: this.nextGemId++,
      color: special === SPECIAL_TYPES.CORE ? -1 : color,
      special,
    };
  }

  getIceRemaining() {
    let total = 0;
    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        if (this.ice[r][c] > 0) total += 1;
      }
    }
    return total;
  }

  start({ mode = 'campaign', seed = null, date = new Date() } = {}) {
    this.mode = mode === 'blitz' || mode === 'daily' ? mode : 'campaign';
    if (this.mode === 'daily') {
      this.seed = seed || getDailyKey(date);
    } else {
      this.seed = seed || `sm-${this.mode}-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
    }
    this.rng = createRng(this.seed);
    this.nextGemId = 1;

    this.score = 0;
    this.stage = 1;
    this.stageStartScore = 0;
    this.stageMoveBonus = 0;
    this.bestCombo = 0;
    this.totalCleared = 0;
    this.swapsCount = 0;
    this.shufflesCount = 0;

    this.activeBuffs = {
      startBeams: 0,
      extraMoves: 0,
      comboBonus: 0,
      blastAmp: 0,
      startCore: 0,
      scoreBoost: 0,
      list: [],
    };
    this.pendingBuffChoices = [];

    this.fever = 0;
    this.feverActive = false;
    this.feverTimer = 0;
    this.blitzBonusTotal = 0;

    if (this.mode === 'blitz') {
      this.timeRemaining = BLITZ_DURATION;
      this.movesRemaining = Infinity;
      this.maxMoves = Infinity;
      this.stageTargetScore = 0;
      this.goalGemColor = null;
      this.goalGemTarget = 0;
      this.goalGemCollected = 0;
      this.ice = Array.from({ length: GRID_SIZE }, () => new Array(GRID_SIZE).fill(0));
      this._generatePlayableBoard();
    } else {
      this._setupStage(1);
    }

    this.phase = 'playing';
    return this.getSnapshot();
  }

  _setupStage(stageNum) {
    this.stage = stageNum;
    this.stageStartScore = this.score;
    this.stageMoveBonus = 0;
    const cfg = buildStageConfig(stageNum, this.activeBuffs, this.mode === 'daily');
    this.movesRemaining = cfg.moves;
    this.maxMoves = cfg.moves;
    this.stageTargetScore = this.stageStartScore + cfg.targetScore;
    this.ice = cfg.ice;
    this.goalGemColor = cfg.goalGemColor;
    this.goalGemTarget = cfg.goalGemTarget;
    this.goalGemCollected = 0;

    this._generatePlayableBoard();
    this._applyOpeningBuffSpecials();
  }

  _applyOpeningBuffSpecials() {
    const used = new Set();
    const pickCell = () => {
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const r = 1 + this._randInt(GRID_SIZE - 2);
        const c = 1 + this._randInt(GRID_SIZE - 2);
        const k = cellKey(r, c);
        if (!used.has(k) && this.grid[r][c] && !this.grid[r][c].special) {
          used.add(k);
          return { r, c };
        }
      }
      return null;
    };

    for (let i = 0; i < this.activeBuffs.startBeams; i += 1) {
      const pos = pickCell();
      if (!pos) break;
      const gem = this.grid[pos.r][pos.c];
      gem.special = i % 2 === 0 ? SPECIAL_TYPES.BEAM_H : SPECIAL_TYPES.BEAM_V;
    }

    for (let i = 0; i < this.activeBuffs.startCore; i += 1) {
      const pos = pickCell();
      if (!pos) break;
      this.grid[pos.r][pos.c] = this._createGem(-1, SPECIAL_TYPES.CORE);
    }
  }

  _generatePlayableBoard() {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const g = Array.from({ length: GRID_SIZE }, () => new Array(GRID_SIZE).fill(null));
      for (let r = 0; r < GRID_SIZE; r += 1) {
        for (let c = 0; c < GRID_SIZE; c += 1) {
          const forbidden = new Set();
          if (c >= 2 && g[r][c - 1].color === g[r][c - 2].color) {
            forbidden.add(g[r][c - 1].color);
          }
          if (r >= 2 && g[r - 1][c].color === g[r - 2][c].color) {
            forbidden.add(g[r - 1][c].color);
          }
          const choices = [];
          for (let color = 0; color < GEM_TYPES.length; color += 1) {
            if (!forbidden.has(color)) choices.push(color);
          }
          const picked = choices[this._randInt(choices.length)];
          g[r][c] = this._createGem(picked, null);
        }
      }
      this.grid = g;
      if (detectMatches(this.grid).length === 0 && this.findAllValidSwaps().length > 0) {
        return;
      }
    }

    // 极端兜底：明确植入一个合法三消构型且保证当前无自动消除
    this._forcePlayableSwap();
  }

  _forcePlayableSwap() {
    // 使用交错棋盘避免初始匹配，再在 (3,2)-(3,3) 植入 1 步即消构型
    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        if (this.grid[r][c] && this.grid[r][c].special) continue;
        const color = (r * 2 + c) % GEM_TYPES.length;
        this.grid[r][c] = this._createGem(color, null);
      }
    }
    const target = 0;
    const alt = 1;
    // 在第 3 行构造 [target, target, alt, target]，交换 (3,2) 与 (3,3) 即成三连
    this.grid[3][0] = this._createGem(target, null);
    this.grid[3][1] = this._createGem(target, null);
    this.grid[3][2] = this._createGem(alt, null);
    this.grid[3][3] = this._createGem(target, null);
    // 清除可能引起的纵向三连
    for (let c = 0; c < 4; c += 1) {
      if (this.grid[2][c].color === this.grid[3][c].color) {
        this.grid[2][c] = this._createGem((this.grid[3][c].color + 2) % GEM_TYPES.length, null);
      }
      if (this.grid[4][c].color === this.grid[3][c].color) {
        this.grid[4][c] = this._createGem((this.grid[3][c].color + 3) % GEM_TYPES.length, null);
      }
    }
  }

  /**
   * 仅检查两格交换是否合法，不修改状态
   */
  canSwap(r1, c1, r2, c2) {
    if (!inBounds(r1, c1) || !inBounds(r2, c2)) return false;
    if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return false;
    const a = this.grid[r1][c1];
    const b = this.grid[r2][c2];
    if (!a || !b) return false;

    if (a.special && b.special) return true;
    if (a.special === SPECIAL_TYPES.CORE || b.special === SPECIAL_TYPES.CORE) return true;

    this.grid[r1][c1] = b;
    this.grid[r2][c2] = a;
    const hasMatch = detectMatches(this.grid).length > 0;
    this.grid[r1][c1] = a;
    this.grid[r2][c2] = b;
    return hasMatch;
  }

  /**
   * 找出当前棋盘所有合法交换并评分排序
   */
  findAllValidSwaps() {
    const swaps = [];
    const seen = new Set();

    const evalPair = (r1, c1, r2, c2) => {
      if (!this.canSwap(r1, c1, r2, c2)) return;
      const key = `${r1},${c1}-${r2},${c2}`;
      if (seen.has(key)) return;
      seen.add(key);

      const a = this.grid[r1][c1];
      const b = this.grid[r2][c2];
      let score = 0;
      let reason = '三消连击';
      let category = 'match3';

      if (a.special && b.special) {
        if (a.special === SPECIAL_TYPES.CORE && b.special === SPECIAL_TYPES.CORE) {
          score = 10000;
          reason = '双虹晶全屏清盘大爆炸';
          category = 'supernova_wipe';
        } else if (a.special === SPECIAL_TYPES.CORE || b.special === SPECIAL_TYPES.CORE) {
          score = 8600;
          reason = '虹晶联动全色特效超载';
          category = 'core_combo';
        } else if ((isBeam(a.special) && b.special === SPECIAL_TYPES.BOMB) || (isBeam(b.special) && a.special === SPECIAL_TYPES.BOMB)) {
          score = 7400;
          reason = '三行三列巨型十字激光';
          category = 'mega_cross';
        } else if (a.special === SPECIAL_TYPES.BOMB && b.special === SPECIAL_TYPES.BOMB) {
          score = 6800;
          reason = '5×5 超新星双核巨爆';
          category = 'mega_nova';
        } else {
          score = 6200;
          reason = '十字全景激光束';
          category = 'cross_beam';
        }
      } else if (a.special === SPECIAL_TYPES.CORE || b.special === SPECIAL_TYPES.CORE) {
        const targetColor = a.special === SPECIAL_TYPES.CORE ? b.color : a.color;
        let count = 0;
        let iceHits = 0;
        for (let r = 0; r < GRID_SIZE; r += 1) {
          for (let c = 0; c < GRID_SIZE; c += 1) {
            if (this.grid[r][c] && this.grid[r][c].color === targetColor) {
              count += 1;
              if (this.ice[r][c] > 0) iceHits += 1;
            }
          }
        }
        score = 4800 + count * 60 + iceHits * 150;
        reason = '虹晶核心全色汽化';
        category = 'core_color';
      } else {
        this.grid[r1][c1] = b;
        this.grid[r2][c2] = a;
        const clusters = detectMatches(this.grid);
        this.grid[r1][c1] = a;
        this.grid[r2][c2] = b;

        let totalCells = 0;
        let iceHits = 0;
        let goalHits = 0;
        let specialTriggers = 0;
        let bestSpawn = null;

        for (const cl of clusters) {
          totalCells += cl.cells.length;
          if (cl.spawnSpecial === SPECIAL_TYPES.CORE) bestSpawn = SPECIAL_TYPES.CORE;
          else if (cl.spawnSpecial === SPECIAL_TYPES.BOMB && bestSpawn !== SPECIAL_TYPES.CORE) bestSpawn = SPECIAL_TYPES.BOMB;
          else if (isBeam(cl.spawnSpecial) && !bestSpawn) bestSpawn = cl.spawnSpecial;

          for (const cell of cl.cells) {
            if (this.ice[cell.r][cell.c] > 0) iceHits += 1;
            if (this.goalGemColor !== null && cl.color === this.goalGemColor) goalHits += 1;
            const orig = (cell.r === r1 && cell.c === c1)
              ? b
              : (cell.r === r2 && cell.c === c2)
                ? a
                : this.grid[cell.r][cell.c];
            if (orig && orig.special) specialTriggers += 1;
          }
        }

        if (bestSpawn === SPECIAL_TYPES.CORE) {
          score += 3600;
          reason = '五连合成虹晶核心';
          category = 'make_core';
        } else if (bestSpawn === SPECIAL_TYPES.BOMB) {
          score += 2500;
          reason = 'L/T 型合成超新星核';
          category = 'make_bomb';
        } else if (isBeam(bestSpawn)) {
          score += 1700;
          reason = '四连合成激光晶';
          category = 'make_beam';
        } else {
          score += 300;
        }

        score += totalCells * 80 + iceHits * 180 + goalHits * 110 + specialTriggers * 480 + Math.max(r1, r2) * 5;
      }

      swaps.push({ r1, c1, r2, c2, score, reason, category });
    };

    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        if (c + 1 < GRID_SIZE) evalPair(r, c, r, c + 1);
        if (r + 1 < GRID_SIZE) evalPair(r, c, r + 1, c);
      }
    }

    swaps.sort((x, y) => {
      if (y.score !== x.score) return y.score - x.score;
      if (x.r1 !== y.r1) return x.r1 - y.r1;
      if (x.c1 !== y.c1) return x.c1 - y.c1;
      if (x.r2 !== y.r2) return x.r2 - y.r2;
      return x.c2 - y.c2;
    });
    return swaps;
  }

  /**
   * 确定性最佳交换提示（优先双特效组合、虹晶核心与 4/5 连）
   */
  findBestSwap() {
    const swaps = this.findAllValidSwaps();
    return swaps.length > 0 ? swaps[0] : null;
  }

  /**
   * 星阵重排：零死局自动重排，尽量保留原有特效晶数量，保证重排后 0 初始匹配且至少 1 个合法交换
   */
  autoShuffle() {
    const boardBefore = cloneGrid(this.grid);
    const pool = [];
    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        if (this.grid[r][c]) pool.push(this.grid[r][c]);
      }
    }

    // 优先打乱原有晶石池（保留全部颜色与特效晶）
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const shuffled = pool.slice();
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = this._randInt(i + 1);
        const tmp = shuffled[i];
        shuffled[i] = shuffled[j];
        shuffled[j] = tmp;
      }

      let idx = 0;
      for (let r = 0; r < GRID_SIZE; r += 1) {
        for (let c = 0; c < GRID_SIZE; c += 1) {
          this.grid[r][c] = shuffled[idx++];
        }
      }

      if (detectMatches(this.grid).length === 0 && this.findAllValidSwaps().length > 0) {
        this.shufflesCount += 1;
        return {
          ok: true,
          boardBefore,
          boardAfter: cloneGrid(this.grid),
          ice: cloneIce(this.ice),
        };
      }
    }

    // 若人工构造棋盘颜色分布无法仅凭置换形成可玩局，则保留特效晶并重建常规色块
    const specials = pool.filter((g) => g.special);
    this._generatePlayableBoard();
    for (let i = 0; i < specials.length && i < 16; i += 1) {
      const r = Math.floor((i * 3) / GRID_SIZE) % GRID_SIZE;
      const c = (i * 3 + 1) % GRID_SIZE;
      this.grid[r][c] = specials[i];
    }
    if (detectMatches(this.grid).length > 0 || this.findAllValidSwaps().length === 0) {
      this._forcePlayableSwap();
    }
    this.shufflesCount += 1;
    return {
      ok: true,
      boardBefore,
      boardAfter: cloneGrid(this.grid),
      ice: cloneIce(this.ice),
    };
  }

  _findMostAbundantColor(excludeSet = new Set()) {
    const counts = new Array(GEM_TYPES.length).fill(0);
    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        if (excludeSet.has(cellKey(r, c))) continue;
        const g = this.grid[r][c];
        if (g && g.color >= 0 && g.color < GEM_TYPES.length) {
          counts[g.color] += 1;
        }
      }
    }
    let bestColor = 0;
    let bestCount = -1;
    for (let i = 0; i < counts.length; i += 1) {
      if (counts[i] > bestCount) {
        bestCount = counts[i];
        bestColor = i;
      }
    }
    return bestColor;
  }

  _getChainMultiplier(chain) {
    const step = 0.5 + (this.activeBuffs.comboBonus || 0);
    return Number((1 + (chain - 1) * step).toFixed(2));
  }

  _computePoints(rawPoints, chain) {
    const mult = this._getChainMultiplier(chain);
    const feverMult = this.feverActive ? 2 : 1;
    const buffMult = 1 + (this.activeBuffs.scoreBoost || 0);
    return Math.round(rawPoints * mult * feverMult * buffMult);
  }

  /**
   * 核心清除结算：展开待清除集合内的全部链式特效引爆、破冰、计分与加时
   */
  _resolveClearWave({
    initialClearKeys,
    spawns = [],
    initialEffects = [],
    comboType = null,
    comboBonus = 0,
    chain = 1,
    alreadyDetonatedKeys = new Set(),
    blitzBonusAwarded = false,
  }) {
    const boardBefore = cloneGrid(this.grid);
    const clearSet = new Set(initialClearKeys);
    const effects = [...initialEffects];
    const detonated = new Set(alreadyDetonatedKeys);
    const queue = [];

    for (const k of clearSet) {
      if (!detonated.has(k)) {
        const { r, c } = parseKey(k);
        const g = this.grid[r][c];
        if (g && g.special) queue.push({ r, c, gem: g });
      }
    }

    const blastRadius = this.activeBuffs.blastAmp > 0 ? 2 : 1;
    let specialChainCount = 0;

    while (queue.length > 0) {
      const { r, c, gem } = queue.shift();
      const k = cellKey(r, c);
      if (detonated.has(k)) continue;
      detonated.add(k);
      specialChainCount += 1;

      const added = [];
      if (gem.special === SPECIAL_TYPES.BEAM_H) {
        effects.push({ type: 'beam_h', row: r, col: c, color: gem.color });
        for (let cc = 0; cc < GRID_SIZE; cc += 1) added.push({ r, c: cc });
        if (this.activeBuffs.blastAmp > 0) {
          if (r - 1 >= 0) added.push({ r: r - 1, c });
          if (r + 1 < GRID_SIZE) added.push({ r: r + 1, c });
        }
      } else if (gem.special === SPECIAL_TYPES.BEAM_V) {
        effects.push({ type: 'beam_v', row: r, col: c, color: gem.color });
        for (let rr = 0; rr < GRID_SIZE; rr += 1) added.push({ r: rr, c });
        if (this.activeBuffs.blastAmp > 0) {
          if (c - 1 >= 0) added.push({ r, c: c - 1 });
          if (c + 1 < GRID_SIZE) added.push({ r, c: c + 1 });
        }
      } else if (gem.special === SPECIAL_TYPES.BOMB) {
        effects.push({ type: 'nova', row: r, col: c, radius: blastRadius, color: gem.color });
        for (let dr = -blastRadius; dr <= blastRadius; dr += 1) {
          for (let dc = -blastRadius; dc <= blastRadius; dc += 1) {
            if (inBounds(r + dr, c + dc)) added.push({ r: r + dr, c: c + dc });
          }
        }
      } else if (gem.special === SPECIAL_TYPES.CORE) {
        const targetColor = this._findMostAbundantColor(detonated);
        const targets = [];
        for (let rr = 0; rr < GRID_SIZE; rr += 1) {
          for (let cc = 0; cc < GRID_SIZE; cc += 1) {
            const cellGem = this.grid[rr][cc];
            if (cellGem && cellGem.color === targetColor) {
              added.push({ r: rr, c: cc });
              targets.push({ r: rr, c: cc });
            }
          }
        }
        effects.push({ type: 'lightning', origin: { r, c }, targetColor, targets });
      }

      for (const pos of added) {
        const nk = cellKey(pos.r, pos.c);
        if (!clearSet.has(nk)) {
          clearSet.add(nk);
          const ng = this.grid[pos.r][pos.c];
          if (ng && ng.special && !detonated.has(nk)) {
            queue.push({ r: pos.r, c: pos.c, gem: ng });
          }
        }
      }
    }

    const cleared = [];
    const iceBroken = [];
    let spawnBonus = 0;

    for (const k of clearSet) {
      const { r, c } = parseKey(k);
      const g = this.grid[r][c];
      if (g) {
        cleared.push({ r, c, id: g.id, color: g.color, special: g.special });
        if (this.goalGemColor !== null && g.color === this.goalGemColor) {
          this.goalGemCollected += 1;
        }
        this.grid[r][c] = null;
      }
      if (this.ice[r][c] > 0) {
        this.ice[r][c] -= 1;
        iceBroken.push({ r, c, remaining: this.ice[r][c] });
      }
    }

    const spawned = [];
    for (const sp of spawns) {
      const newGem = this._createGem(sp.color, sp.special);
      this.grid[sp.r][sp.c] = newGem;
      spawned.push({ r: sp.r, c: sp.c, id: newGem.id, color: newGem.color, special: newGem.special });
      if (sp.special === SPECIAL_TYPES.CORE) spawnBonus += 300;
      else if (sp.special === SPECIAL_TYPES.BOMB) spawnBonus += 180;
      else if (isBeam(sp.special)) spawnBonus += 120;
    }

    const rawPoints = cleared.length * BASE_GEM_SCORE + spawnBonus + comboBonus + iceBroken.length * 60 + specialChainCount * 50;
    const points = this._computePoints(rawPoints, chain);
    this.score += points;
    this.totalCleared += cleared.length;

    let timeBonus = 0;
    let feverTriggered = false;
    if (this.mode === 'blitz') {
      if (blitzBonusAwarded || spawns.length > 0 || comboType) {
        timeBonus = BLITZ_BONUS_SEC;
        this.timeRemaining = Math.min(99, this.timeRemaining + timeBonus);
        this.blitzBonusTotal += timeBonus;
      }
      if (!this.feverActive) {
        this.fever = Math.min(FEVER_MAX, this.fever + cleared.length * 4 + chain * 6 + (comboType ? 18 : 0));
        if (this.fever >= FEVER_MAX) {
          this.feverActive = true;
          this.feverTimer = FEVER_DURATION;
          feverTriggered = true;
        }
      }
    }

    return {
      type: 'clear',
      chain,
      multiplier: this._getChainMultiplier(chain),
      comboType,
      cleared,
      spawned,
      effects,
      points,
      timeBonus,
      feverTriggered,
      iceBroken,
      boardBefore,
      boardAfter: cloneGrid(this.grid),
      ice: cloneIce(this.ice),
    };
  }

  _applyGravityAndRefill() {
    const moves = [];
    for (let c = 0; c < GRID_SIZE; c += 1) {
      let writeRow = GRID_SIZE - 1;
      for (let r = GRID_SIZE - 1; r >= 0; r -= 1) {
        const g = this.grid[r][c];
        if (g) {
          if (writeRow !== r) {
            this.grid[writeRow][c] = g;
            this.grid[r][c] = null;
            moves.push({
              id: g.id,
              col: c,
              fromRow: r,
              toRow: writeRow,
              color: g.color,
              special: g.special,
              isNew: false,
            });
          }
          writeRow -= 1;
        }
      }

      let spawnOffset = 1;
      for (let r = writeRow; r >= 0; r -= 1) {
        const color = this._randInt(GEM_TYPES.length);
        const g = this._createGem(color, null);
        this.grid[r][c] = g;
        moves.push({
          id: g.id,
          col: c,
          fromRow: -spawnOffset,
          toRow: r,
          color: g.color,
          special: g.special,
          isNew: true,
        });
        spawnOffset += 1;
      }
    }

    return {
      type: 'fall',
      moves,
      boardAfter: cloneGrid(this.grid),
      ice: cloneIce(this.ice),
    };
  }

  _buildMatchWave(clusters, preferredCells = [], chain = 1) {
    const initialClearKeys = new Set();
    const spawns = [];
    let hasBigMatch = false;

    for (const cl of clusters) {
      if (cl.cells.length >= 4 || cl.spawnSpecial) hasBigMatch = true;
      for (const cell of cl.cells) {
        initialClearKeys.add(cellKey(cell.r, cell.c));
      }
      if (cl.spawnSpecial) {
        let anchor = cl.defaultAnchor;
        for (const pref of preferredCells) {
          if (cl.cellKeys.has(cellKey(pref.r, pref.c))) {
            anchor = { r: pref.r, c: pref.c };
            break;
          }
        }
        spawns.push({
          r: anchor.r,
          c: anchor.c,
          color: cl.spawnSpecial === SPECIAL_TYPES.CORE ? -1 : cl.color,
          special: cl.spawnSpecial,
        });
      }
    }

    return this._resolveClearWave({
      initialClearKeys,
      spawns,
      chain,
      blitzBonusAwarded: hasBigMatch,
    });
  }

  _resolveDualSpecial(r1, c1, r2, c2, a, b, steps) {
    const origin = { r: r2, c: c2 };
    const clearKeys = new Set([cellKey(r1, c1), cellKey(r2, c2)]);
    const alreadyDetonated = new Set([cellKey(r1, c1), cellKey(r2, c2)]);
    const effects = [];
    let comboType = 'cross_beam';
    let comboBonus = 400;

    const spA = a.special;
    const spB = b.special;

    // 1. Core + Core -> 全屏清盘大爆炸
    if (spA === SPECIAL_TYPES.CORE && spB === SPECIAL_TYPES.CORE) {
      comboType = 'supernova_wipe';
      comboBonus = 1200;
      for (let r = 0; r < GRID_SIZE; r += 1) {
        for (let c = 0; c < GRID_SIZE; c += 1) {
          clearKeys.add(cellKey(r, c));
        }
      }
      effects.push({ type: 'supernova_wipe', origin });
    }
    // 2. Core + Beam / Core + Bomb -> 转化最多颜色的晶石为对应特效并引爆
    else if (spA === SPECIAL_TYPES.CORE || spB === SPECIAL_TYPES.CORE) {
      const other = spA === SPECIAL_TYPES.CORE ? b : a;
      const makeBomb = other.special === SPECIAL_TYPES.BOMB;
      comboType = makeBomb ? 'core_bomb' : 'core_beam';
      comboBonus = 850;
      const targetColor = this._findMostAbundantColor(alreadyDetonated);

      const boardBefore = cloneGrid(this.grid);
      const transformed = [];
      const targets = [];
      let alt = 0;
      for (let r = 0; r < GRID_SIZE; r += 1) {
        for (let c = 0; c < GRID_SIZE; c += 1) {
          const k = cellKey(r, c);
          if (alreadyDetonated.has(k)) continue;
          const cellGem = this.grid[r][c];
          if (cellGem && cellGem.color === targetColor) {
            const nextSpec = makeBomb
              ? SPECIAL_TYPES.BOMB
              : (alt % 2 === 0 ? SPECIAL_TYPES.BEAM_H : SPECIAL_TYPES.BEAM_V);
            alt += 1;
            cellGem.special = nextSpec;
            transformed.push({ r, c, special: nextSpec, color: targetColor });
            targets.push({ r, c });
            clearKeys.add(k);
          }
        }
      }

      steps.push({
        type: 'combo_transform',
        comboType,
        origin,
        targetColor,
        transformed,
        targets,
        boardBefore,
        boardAfter: cloneGrid(this.grid),
        ice: cloneIce(this.ice),
      });

      effects.push({ type: 'lightning', origin, targetColor, targets });
    }
    // 3. Beam + Bomb -> 三行三列巨型十字激光
    else if ((isBeam(spA) && spB === SPECIAL_TYPES.BOMB) || (isBeam(spB) && spA === SPECIAL_TYPES.BOMB)) {
      comboType = 'mega_cross';
      comboBonus = 650;
      for (let d = -1; d <= 1; d += 1) {
        const rr = origin.r + d;
        const cc = origin.c + d;
        if (rr >= 0 && rr < GRID_SIZE) {
          effects.push({ type: 'beam_h', row: rr, col: origin.c, color: 0, mega: true });
          for (let c = 0; c < GRID_SIZE; c += 1) clearKeys.add(cellKey(rr, c));
        }
        if (cc >= 0 && cc < GRID_SIZE) {
          effects.push({ type: 'beam_v', row: origin.r, col: cc, color: 1, mega: true });
          for (let r = 0; r < GRID_SIZE; r += 1) clearKeys.add(cellKey(r, cc));
        }
      }
      effects.push({ type: 'nova', row: origin.r, col: origin.c, radius: 2, color: 0 });
    }
    // 4. Bomb + Bomb -> 5×5 超新星巨爆（扩容祝福下 7×7）
    else if (spA === SPECIAL_TYPES.BOMB && spB === SPECIAL_TYPES.BOMB) {
      comboType = 'mega_nova';
      comboBonus = 550;
      const rad = this.activeBuffs.blastAmp > 0 ? 3 : 2;
      effects.push({ type: 'nova', row: origin.r, col: origin.c, radius: rad, color: 4, mega: true });
      for (let dr = -rad; dr <= rad; dr += 1) {
        for (let dc = -rad; dc <= rad; dc += 1) {
          if (inBounds(origin.r + dr, origin.c + dc)) {
            clearKeys.add(cellKey(origin.r + dr, origin.c + dc));
          }
        }
      }
    }
    // 5. Beam + Beam -> 十字全景光束
    else {
      comboType = 'cross_beam';
      comboBonus = 400;
      effects.push({ type: 'beam_h', row: origin.r, col: origin.c, color: a.color >= 0 ? a.color : 0 });
      effects.push({ type: 'beam_v', row: origin.r, col: origin.c, color: b.color >= 0 ? b.color : 1 });
      for (let c = 0; c < GRID_SIZE; c += 1) clearKeys.add(cellKey(origin.r, c));
      for (let r = 0; r < GRID_SIZE; r += 1) clearKeys.add(cellKey(r, origin.c));
    }

    const wave = this._resolveClearWave({
      initialClearKeys: clearKeys,
      initialEffects: effects,
      comboType,
      comboBonus,
      chain: 1,
      alreadyDetonatedKeys: alreadyDetonated,
      blitzBonusAwarded: true,
    });
    steps.push(wave);
    return { wave, comboType };
  }

  _resolveSingleCoreSwap(r1, c1, r2, c2, a, b, steps) {
    const corePos = a.special === SPECIAL_TYPES.CORE ? { r: r1, c: c1 } : { r: r2, c: c2 };
    const otherGem = a.special === SPECIAL_TYPES.CORE ? b : a;
    const targetColor = otherGem.color >= 0 ? otherGem.color : this._findMostAbundantColor();

    const clearKeys = new Set([cellKey(corePos.r, corePos.c)]);
    const alreadyDetonated = new Set([cellKey(corePos.r, corePos.c)]);
    const targets = [];

    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        const g = this.grid[r][c];
        if (g && g.color === targetColor) {
          clearKeys.add(cellKey(r, c));
          targets.push({ r, c });
        }
      }
    }

    const wave = this._resolveClearWave({
      initialClearKeys: clearKeys,
      initialEffects: [{ type: 'lightning', origin: corePos, targetColor, targets }],
      comboType: 'core_color',
      comboBonus: 320,
      chain: 1,
      alreadyDetonatedKeys: alreadyDetonated,
      blitzBonusAwarded: true,
    });
    steps.push(wave);
    return { wave, comboType: 'core_color' };
  }

  /**
   * 执行交换并同步完成全部连消、特效引爆、重力下落、狂热与自动重排
   */
  swap(r1, c1, r2, c2) {
    if (this.phase !== 'playing') {
      return { ok: false, valid: false, reason: 'not_playing', steps: [] };
    }
    if (!inBounds(r1, c1) || !inBounds(r2, c2) || Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) {
      return { ok: false, valid: false, reason: 'not_adjacent', steps: [] };
    }
    const gemA = this.grid[r1][c1];
    const gemB = this.grid[r2][c2];
    if (!gemA || !gemB) {
      return { ok: false, valid: false, reason: 'empty_cell', steps: [] };
    }

    if (!this.canSwap(r1, c1, r2, c2)) {
      return {
        ok: false,
        valid: false,
        reason: 'invalid_swap',
        steps: [{
          type: 'invalid_swap',
          a: { r: r1, c: c1 },
          b: { r: r2, c: c2 },
          board: cloneGrid(this.grid),
          ice: cloneIce(this.ice),
        }],
      };
    }

    const steps = [];
    const boardBeforeSwap = cloneGrid(this.grid);

    // 正式交换
    this.grid[r1][c1] = gemB;
    this.grid[r2][c2] = gemA;
    const swappedA = this.grid[r1][c1];
    const swappedB = this.grid[r2][c2];

    steps.push({
      type: 'swap',
      a: { r: r1, c: c1 },
      b: { r: r2, c: c2 },
      boardBefore: boardBeforeSwap,
      boardAfter: cloneGrid(this.grid),
      ice: cloneIce(this.ice),
    });

    if (Number.isFinite(this.movesRemaining)) {
      this.movesRemaining = Math.max(0, this.movesRemaining - 1);
    }
    this.swapsCount += 1;

    let totalPoints = 0;
    let clearedCount = 0;
    let iceBrokenCount = 0;
    let blitzTimeAdded = 0;
    let maxChain = 1;
    let comboType = null;
    let feverTriggered = false;

    const recordWaveStats = (wave) => {
      totalPoints += wave.points;
      clearedCount += wave.cleared.length;
      iceBrokenCount += wave.iceBroken.length;
      blitzTimeAdded += wave.timeBonus || 0;
      if (wave.feverTriggered) feverTriggered = true;
    };

    // 第 1 波消除（双特效 / 虹晶换色 / 普通三连+）
    if (swappedA.special && swappedB.special) {
      const dual = this._resolveDualSpecial(r1, c1, r2, c2, swappedA, swappedB, steps);
      comboType = dual.comboType;
      recordWaveStats(dual.wave);
    } else if (swappedA.special === SPECIAL_TYPES.CORE || swappedB.special === SPECIAL_TYPES.CORE) {
      const coreRes = this._resolveSingleCoreSwap(r1, c1, r2, c2, swappedA, swappedB, steps);
      comboType = coreRes.comboType;
      recordWaveStats(coreRes.wave);
    } else {
      const clusters = detectMatches(this.grid);
      const wave = this._buildMatchWave(clusters, [{ r: r2, c: c2 }, { r: r1, c: c1 }], 1);
      recordWaveStats(wave);
      steps.push(wave);
    }

    // 首次下落补全
    steps.push(this._applyGravityAndRefill());

    // 瀑布连消循环
    let chain = 1;
    while (true) {
      const nextClusters = detectMatches(this.grid);
      if (nextClusters.length === 0) break;
      chain += 1;
      maxChain = chain;
      const wave = this._buildMatchWave(nextClusters, [], chain);
      recordWaveStats(wave);
      steps.push(wave);
      steps.push(this._applyGravityAndRefill());
    }

    // 极速狂热激活奖励：在棋盘上空降 1 颗随机特效晶
    if (feverTriggered) {
      const normalCells = [];
      for (let r = 0; r < GRID_SIZE; r += 1) {
        for (let c = 0; c < GRID_SIZE; c += 1) {
          if (this.grid[r][c] && !this.grid[r][c].special) normalCells.push({ r, c });
        }
      }
      if (normalCells.length > 0) {
        const pick = normalCells[this._randInt(normalCells.length)];
        this.grid[pick.r][pick.c].special = this._randInt(2) === 0 ? SPECIAL_TYPES.BOMB : SPECIAL_TYPES.BEAM_H;
      }
    }

    if (maxChain > this.bestCombo) this.bestCombo = maxChain;

    // 闯关 / 每日模式过关与失败判定
    let stageCleared = false;
    let gameOver = false;
    if (this.mode !== 'blitz') {
      const scoreMet = this.score >= this.stageTargetScore;
      const iceMet = this.getIceRemaining() === 0;
      const gemMet = this.goalGemColor === null || this.goalGemCollected >= this.goalGemTarget;

      if (scoreMet && iceMet && gemMet) {
        stageCleared = true;
        this.stageMoveBonus = this.movesRemaining * 120;
        this.score += this.stageMoveBonus;
        this.phase = 'stage_clear';
        this.pendingBuffChoices = this._rollBuffChoices();
      } else if (this.movesRemaining <= 0) {
        gameOver = true;
        this.phase = 'gameover';
      }
    }

    // 零死局保障：若仍在游玩且无可用步，自动触发星阵重排
    let autoShuffled = false;
    if (this.phase === 'playing' && this.findAllValidSwaps().length === 0) {
      const sh = this.autoShuffle();
      autoShuffled = true;
      steps.push({
        type: 'shuffle',
        boardBefore: sh.boardBefore,
        boardAfter: sh.boardAfter,
        ice: sh.ice,
      });
    }

    return {
      ok: true,
      valid: true,
      comboType,
      totalScore: totalPoints,
      maxChain,
      clearedCount,
      iceBroken: iceBrokenCount,
      blitzTimeAdded,
      feverTriggered,
      autoShuffled,
      stageCleared,
      stageMoveBonus: this.stageMoveBonus,
      gameOver,
      steps,
    };
  }

  _rollBuffChoices() {
    const pool = BUFF_POOL.slice();
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = this._randInt(i + 1);
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    return pool.slice(0, 3);
  }

  chooseBuff(buffId) {
    if (this.phase !== 'stage_clear') {
      return { ok: false, reason: 'not_stage_clear' };
    }
    const chosen =
      this.pendingBuffChoices.find((b) => b.id === buffId) ||
      BUFF_POOL.find((b) => b.id === buffId) ||
      this.pendingBuffChoices[0] ||
      BUFF_POOL[0];

    if (chosen.id === 'start_beams') this.activeBuffs.startBeams += 2;
    else if (chosen.id === 'extra_moves') this.activeBuffs.extraMoves += 4;
    else if (chosen.id === 'combo_amp') this.activeBuffs.comboBonus += 0.5;
    else if (chosen.id === 'blast_amp') this.activeBuffs.blastAmp += 1;
    else if (chosen.id === 'start_core') this.activeBuffs.startCore += 1;
    else if (chosen.id === 'score_boost') this.activeBuffs.scoreBoost += 0.3;

    this.activeBuffs.list.push(chosen.id);
    this.pendingBuffChoices = [];

    this._setupStage(this.stage + 1);
    this.phase = 'playing';

    return {
      ok: true,
      buff: chosen,
      stage: this.stage,
      snapshot: this.getSnapshot(),
    };
  }

  /**
   * 推进极速模式倒计时与狂热持续时间（纯逻辑，支持任意 dt）
   */
  tick(dt) {
    if (this.phase !== 'playing' || dt <= 0) {
      return { changed: false, gameOver: false, feverEnded: false };
    }
    let changed = false;
    let feverEnded = false;
    let gameOver = false;

    if (this.feverActive) {
      this.feverTimer = Math.max(0, this.feverTimer - dt);
      this.fever = (this.feverTimer / FEVER_DURATION) * FEVER_MAX;
      changed = true;
      if (this.feverTimer <= 0) {
        this.feverActive = false;
        this.fever = 0;
        feverEnded = true;
      }
    }

    if (this.mode === 'blitz') {
      this.timeRemaining = Math.max(0, this.timeRemaining - dt);
      changed = true;
      if (this.timeRemaining <= 0) {
        this.phase = 'gameover';
        gameOver = true;
      }
    }

    return { changed, gameOver, feverEnded };
  }

  getSnapshot() {
    return {
      mode: this.mode,
      phase: this.phase,
      seed: this.seed,
      score: this.score,
      stage: this.stage,
      stageStartScore: this.stageStartScore,
      stageTargetScore: this.stageTargetScore,
      movesRemaining: this.movesRemaining,
      maxMoves: this.maxMoves,
      iceRemaining: this.getIceRemaining(),
      goalGemColor: this.goalGemColor,
      goalGemTarget: this.goalGemTarget,
      goalGemCollected: this.goalGemCollected,
      stageMoveBonus: this.stageMoveBonus,
      timeRemaining: this.timeRemaining,
      blitzBonusTotal: this.blitzBonusTotal,
      fever: this.fever,
      feverActive: this.feverActive,
      feverTimer: this.feverTimer,
      bestCombo: this.bestCombo,
      totalCleared: this.totalCleared,
      swapsCount: this.swapsCount,
      shufflesCount: this.shufflesCount,
      activeBuffs: { ...this.activeBuffs, list: [...this.activeBuffs.list] },
      pendingBuffChoices: this.pendingBuffChoices.map((b) => ({ ...b })),
      grid: cloneGrid(this.grid),
      ice: cloneIce(this.ice),
    };
  }
}
