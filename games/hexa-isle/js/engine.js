/**
 * 《群岛拼图 · ISLAND MOSAIC》核心规则引擎
 * 100% 纯逻辑、零 DOM 依赖，可直接在浏览器与 Node.js 测试环境运行。
 * 采用 Pointy-Top 轴向坐标系 (q, r) 与顺时针 6 边编码。
 */

import { hashSeed as sharedHashSeed, createRngToolkit, formatLocalDateKey } from '../../../shared/rng.js';

export const BIOMES = Object.freeze(['forest', 'wheat', 'water', 'town', 'rail']);

export const BIOME_META = Object.freeze({
  forest: Object.freeze({
    id: 'forest',
    name: '翠松林地',
    shortName: '林地',
    unit: '片',
    questScore: 200,
    questTiles: 4,
    baseTarget: 5,
    maxTarget: 10,
    weight: 26,
    color: '#10b981',
  }),
  wheat: Object.freeze({
    id: 'wheat',
    name: '黄金麦田',
    shortName: '麦田',
    unit: '片',
    questScore: 180,
    questTiles: 4,
    baseTarget: 5,
    maxTarget: 9,
    weight: 25,
    color: '#e2a84b',
  }),
  water: Object.freeze({
    id: 'water',
    name: '碧蓝海湾',
    shortName: '海湾',
    unit: '片',
    questScore: 200,
    questTiles: 4,
    baseTarget: 4,
    maxTarget: 9,
    weight: 21,
    color: '#38bdf8',
  }),
  town: Object.freeze({
    id: 'town',
    name: '灯火港镇',
    shortName: '港镇',
    unit: '座',
    questScore: 220,
    questTiles: 5,
    baseTarget: 4,
    maxTarget: 8,
    weight: 18,
    color: '#f97316',
  }),
  rail: Object.freeze({
    id: 'rail',
    name: '跨海栈道',
    shortName: '栈道',
    unit: '段',
    questScore: 240,
    questTiles: 5,
    baseTarget: 3,
    maxTarget: 7,
    weight: 10,
    color: '#cbd5e1',
  }),
});

/**
 * Pointy-Top 六边形 6 条边顺时针邻居偏移：
 * 0: 东(E), 1: 东南(SE), 2: 西南(SW), 3: 西(W), 4: 西北(NW), 5: 东北(NE)
 */
export const HEX_DIRS = Object.freeze([
  Object.freeze({ dir: 0, dq: 1, dr: 0, label: 'E' }),
  Object.freeze({ dir: 1, dq: 0, dr: 1, label: 'SE' }),
  Object.freeze({ dir: 2, dq: -1, dr: 1, label: 'SW' }),
  Object.freeze({ dir: 3, dq: -1, dr: 0, label: 'W' }),
  Object.freeze({ dir: 4, dq: 0, dr: -1, label: 'NW' }),
  Object.freeze({ dir: 5, dq: 1, dr: -1, label: 'NE' }),
]);

export const STARTING_TILES = 36;
export const MAX_UNDO_CHARGES = 3;
export const MAX_ACTIVE_QUESTS = 4;
export const PREVIEW_QUEUE_SIZE = 2;

export const EDGE_MATCH_SCORE = 15;
export const CHAIN_BONUS_4 = 60;
export const CHAIN_BONUS_5 = 120;
export const PERFECT_BONUS_SCORE = 250;
export const PERFECT_BONUS_TILES = 2;

export function coordKey(q, r) {
  return `${q},${r}`;
}

export function parseCoordKey(key) {
  const [qStr, rStr] = String(key).split(',');
  return { q: Number(qStr), r: Number(rStr) };
}

export function oppositeDir(dir) {
  return ((dir % 6) + 9) % 6;
}

export function normalizeRotation(rot) {
  return ((Math.trunc(rot) % 6) + 6) % 6;
}

export function getNeighborCoord(q, r, dir) {
  const d = HEX_DIRS[normalizeRotation(dir)];
  return { q: q + d.dq, r: r + d.dr };
}

export function getNeighbors(q, r) {
  return HEX_DIRS.map((d) => {
    const nq = q + d.dq;
    const nr = r + d.dr;
    return {
      dir: d.dir,
      oppDir: oppositeDir(d.dir),
      q: nq,
      r: nr,
      key: coordKey(nq, nr),
    };
  });
}

/**
 * 顺时针旋转 rotation 格（每格 60°）后，世界方向 e 对应的地貌
 */
export function getRotatedEdges(edges, rotation = 0) {
  const rot = normalizeRotation(rotation);
  const out = new Array(6);
  for (let e = 0; e < 6; e += 1) {
    out[e] = edges[(e - rot + 6) % 6];
  }
  return out;
}

export function hashSeed(input) {
  return sharedHashSeed(input, { defaultInput: 'hexa-isle', zeroFallback: 0x9e3779b9 });
}

/**
 * 可序列化状态的 Mulberry32 确定性随机数生成器（支持 Undo 无损回滚）
 */
export function createSeededRng(seedInput) {
  const initial = typeof seedInput === 'number' ? (seedInput >>> 0) : hashSeed(seedInput);
  const tk = createRngToolkit(initial, 0x6d2b79f5);
  const int = (max) => (max <= 1 ? 0 : Math.floor(tk.next() * max));
  return {
    next: tk.next,
    int,
    pick: (arr) => arr[int(arr.length)],
    getState: tk.getState,
    setState: tk.setState,
  };
}

export function getDailyKey(date = new Date()) {
  return `hexa-isle-daily-${formatLocalDateKey(date)}`;
}

export function formatQuestTitle(biome, target) {
  const meta = BIOME_META[biome] || BIOME_META.forest;
  return `连通 ${target} ${meta.unit}${meta.shortName}`;
}

function cloneTileTemplate(tile) {
  if (!tile) return null;
  return {
    id: tile.id,
    edges: [...tile.edges],
    questSpec: tile.questSpec ? { ...tile.questSpec } : null,
  };
}

function clonePlacedTile(tile) {
  return {
    id: tile.id,
    q: tile.q,
    r: tile.r,
    key: tile.key,
    edges: [...tile.edges],
    rotation: tile.rotation,
    rotatedEdges: [...tile.rotatedEdges],
    isOrigin: Boolean(tile.isOrigin),
    isPerfect: Boolean(tile.isPerfect),
    placedOrder: tile.placedOrder,
    questId: tile.questId ?? null,
  };
}

function cloneQuest(quest) {
  return {
    id: quest.id,
    q: quest.q,
    r: quest.r,
    key: quest.key,
    biome: quest.biome,
    target: quest.target,
    current: quest.current,
    rewardScore: quest.rewardScore,
    rewardTiles: quest.rewardTiles,
    completed: Boolean(quest.completed),
    failed: Boolean(quest.failed),
    completedAtTurn: quest.completedAtTurn ?? null,
  };
}

export class HexaIsleGame {
  constructor() {
    this.phase = 'playing';
    this.mode = 'classic';
    this.seed = 'hexa-isle-default';
    this.dailyKey = null;

    this.tiles = new Map();
    this.frontier = new Map();
    this.quests = [];

    this.score = 0;
    this.tilesRemaining = STARTING_TILES;
    this.placedCount = 0;
    this.perfectCount = 0;
    this.questsCompleted = 0;
    this.maxClusterSize = 1;
    this.streak = 0;
    this.bestStreak = 0;
    this.undoCharges = MAX_UNDO_CHARGES;

    this.currentRotation = 0;
    this.currentTile = null;
    this.queue = [];
    this.history = [];
    this.events = [];

    this._rng = createSeededRng(this.seed);
    this._nextTileId = 1;
    this._nextQuestId = 1;
    this._tilesUntilQuest = 2;
  }

  start({ mode = 'classic', seed = null, date = new Date() } = {}) {
    this.mode = mode === 'daily' ? 'daily' : 'classic';
    this.dailyKey = this.mode === 'daily' ? getDailyKey(date) : null;
    if (seed !== null && seed !== undefined && String(seed).length > 0) {
      this.seed = String(seed);
    } else if (this.mode === 'daily') {
      this.seed = this.dailyKey;
    } else {
      this.seed = `classic-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    }

    this._rng = createSeededRng(this.seed);
    this._nextTileId = 1;
    this._nextQuestId = 1;
    this._tilesUntilQuest = 1;

    this.phase = 'playing';
    this.tiles = new Map();
    this.frontier = new Map();
    this.quests = [];

    this.score = 0;
    this.tilesRemaining = STARTING_TILES;
    this.placedCount = 0;
    this.perfectCount = 0;
    this.questsCompleted = 0;
    this.maxClusterSize = 1;
    this.streak = 0;
    this.bestStreak = 0;
    this.undoCharges = MAX_UNDO_CHARGES;

    this.currentRotation = 0;
    this.history = [];
    this.events = [];

    // 锚点星屿 (0, 0)：融合林地、麦田、海湾与港镇，开局 6 个方位都有明确接驳方向
    const originBase = ['forest', 'forest', 'wheat', 'wheat', 'water', 'town'];
    const originRot = this._rng.int(6);
    const originTile = {
      id: this._nextTileId++,
      q: 0,
      r: 0,
      key: coordKey(0, 0),
      edges: originBase,
      rotation: originRot,
      rotatedEdges: getRotatedEdges(originBase, originRot),
      isOrigin: true,
      isPerfect: false,
      placedOrder: 0,
      questId: null,
    };
    this.tiles.set(originTile.key, originTile);
    this._rebuildFrontier();

    // 生成首张手牌与接下来的 2 张预览牌（第 2 张必带入门浮标任务，10 秒内体验任务爽点）
    this.currentTile = this._generateTileTemplate({ forceQuest: false, starterFriendly: true });
    this.queue = [];
    this._refillQueue();

    this.events.push({
      type: 'game_started',
      mode: this.mode,
      seed: this.seed,
      dailyKey: this.dailyKey,
    });

    return this.getSnapshot();
  }

  _weightedBiome(excludeSet = null, railBoost = false) {
    let total = 0;
    const pool = [];
    for (const id of BIOMES) {
      if (excludeSet && excludeSet.has(id)) continue;
      let w = BIOME_META[id].weight;
      if (id === 'rail' && railBoost) w *= 1.8;
      pool.push({ id, w });
      total += w;
    }
    let roll = this._rng.next() * total;
    for (const item of pool) {
      roll -= item.w;
      if (roll <= 0) return item.id;
    }
    return pool[pool.length - 1].id;
  }

  _countBiomeEdges(edges) {
    const counts = new Map();
    for (const b of edges) {
      counts.set(b, (counts.get(b) || 0) + 1);
    }
    return counts;
  }

  _generateTileTemplate({ forceQuest = false, starterFriendly = false } = {}) {
    const roll = this._rng.next();
    let edges;

    if (starterFriendly) {
      // 首张地块偏向 3+3 或 4+2 的林地/麦田/海湾/港镇组合，确保第一手就能高匹配得分
      const primary = this._rng.pick(['forest', 'wheat', 'water', 'town']);
      const secondary = this._weightedBiome(new Set([primary, 'rail']));
      edges = roll < 0.55
        ? [primary, primary, primary, secondary, secondary, secondary]
        : [primary, primary, primary, primary, secondary, secondary];
    } else if (roll < 0.12) {
      // 纯粹圣地 6-of-a-kind（不含全栈道，保证铁路呈现美观线型）
      const a = this._weightedBiome(new Set(['rail']));
      edges = [a, a, a, a, a, a];
    } else if (roll < 0.40) {
      // 3 + 3 对半拼贴
      const a = this._weightedBiome(new Set(['rail']));
      const b = this._weightedBiome(new Set([a, 'rail']));
      edges = [a, a, a, b, b, b];
    } else if (roll < 0.64) {
      // 4 + 2 主地貌 + 点缀
      const a = this._weightedBiome(new Set(['rail']));
      const b = this._weightedBiome(new Set([a, 'rail']));
      edges = [a, a, a, a, b, b];
    } else if (roll < 0.78) {
      // 5 + 1 港湾 / 尖角补丁
      const a = this._weightedBiome(new Set(['rail']));
      const b = this._weightedBiome(new Set([a]));
      edges = [a, a, a, a, a, b];
    } else if (roll < 0.90) {
      // 2 + 2 + 2 三地貌交汇
      const a = this._weightedBiome(new Set(['rail']));
      const b = this._weightedBiome(new Set([a, 'rail']));
      const c = this._weightedBiome(new Set([a, b, 'rail']));
      edges = [a, a, b, b, c, c];
    } else {
      // 跨海栈道穿行（直通 0-3 或 弯道 0-2，与周边自然地貌无缝衔接）
      const a = this._weightedBiome(new Set(['rail']));
      const b = this._weightedBiome(new Set([a, 'rail']));
      if (this._rng.next() < 0.62) {
        edges = ['rail', a, a, 'rail', b, b];
      } else {
        edges = ['rail', a, 'rail', b, b, a];
      }
    }

    // 随机初始旋转打散模板朝向
    const shift = this._rng.int(6);
    const rotated = getRotatedEdges(edges, shift);

    // 决定是否携带浮标任务（保持场上随时有活跃目标，又不过载）
    let questSpec = null;
    const activeQuestCount = this.quests.filter((q) => !q.completed && !q.failed).length;
    const queuedQuestCount = (this.currentTile?.questSpec ? 1 : 0)
      + this.queue.filter((t) => Boolean(t.questSpec)).length;
    const totalPendingOrActive = activeQuestCount + queuedQuestCount;

    if (!starterFriendly) {
      this._tilesUntilQuest -= 1;
    }

    const shouldSpawnQuest = forceQuest || (
      !starterFriendly
      && totalPendingOrActive < MAX_ACTIVE_QUESTS
      && (this._tilesUntilQuest <= 0 || totalPendingOrActive === 0)
    );

    if (shouldSpawnQuest) {
      questSpec = this._buildQuestSpecForEdges(rotated);
      this._tilesUntilQuest = 3 + this._rng.int(3); // 每 3~5 块出现一次浮标任务
    }

    return {
      id: this._nextTileId++,
      edges: rotated,
      questSpec,
    };
  }

  _buildQuestSpecForEdges(edges) {
    const counts = this._countBiomeEdges(edges);
    // 优先选择数量最多的地貌（若有栈道，偶尔出栈道任务增加策略趣味）
    let chosenBiome = edges[0];
    let bestCount = -1;
    if (counts.has('rail') && this._rng.next() < 0.55) {
      chosenBiome = 'rail';
    } else {
      for (const [biome, cnt] of counts.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt;
          chosenBiome = biome;
        }
      }
    }

    const meta = BIOME_META[chosenBiome];
    // 随已完成任务数平滑递增目标规模，首 2 个任务友好易达成
    const progression = Math.floor(this.questsCompleted / 2);
    const jitter = this.questsCompleted === 0 ? -1 : this._rng.int(2);
    const minTarget = chosenBiome === 'rail' ? 3 : 4;
    const target = Math.max(
      minTarget,
      Math.min(meta.maxTarget, meta.baseTarget + progression + jitter)
    );

    const extraSteps = Math.max(0, target - meta.baseTarget);
    const rewardScore = meta.questScore + extraSteps * 25;
    const rewardTiles = meta.questTiles + (target >= meta.baseTarget + 3 ? 1 : 0);

    return {
      biome: chosenBiome,
      target,
      rewardScore,
      rewardTiles,
    };
  }

  _refillQueue() {
    // 总剩余地块数为 tilesRemaining，其中 currentTile 占 1 块，queue 最多占 Math.min(PREVIEW_QUEUE_SIZE, tilesRemaining - 1)
    if (!this.currentTile && this.tilesRemaining > 0) {
      this.currentTile = this._generateTileTemplate({ forceQuest: false });
    }
    const maxQueueLen = Math.max(0, Math.min(PREVIEW_QUEUE_SIZE, this.tilesRemaining - (this.currentTile ? 1 : 0)));
    while (this.queue.length < maxQueueLen) {
      // 第 2 张牌（即首张入队的预览牌，玩家第 2 手）必带浮标任务，立即引导核心玩法
      const forceFirstQuest = this.placedCount === 0 && this.queue.length === 0 && this.quests.length === 0;
      this.queue.push(this._generateTileTemplate({ forceQuest: forceFirstQuest }));
    }
    if (this.queue.length > maxQueueLen) {
      this.queue.length = maxQueueLen;
    }
  }

  _rebuildFrontier() {
    this.frontier = new Map();
    for (const tile of this.tiles.values()) {
      for (const n of getNeighbors(tile.q, tile.r)) {
        if (this.tiles.has(n.key)) continue;
        const existing = this.frontier.get(n.key);
        if (existing) {
          existing.neighborCount += 1;
        } else {
          this.frontier.set(n.key, {
            q: n.q,
            r: n.r,
            key: n.key,
            neighborCount: 1,
          });
        }
      }
    }
  }

  getTile(q, r) {
    return this.tiles.get(coordKey(q, r)) || null;
  }

  isFrontier(q, r) {
    return this.frontier.has(coordKey(q, r));
  }

  getFrontierList() {
    return [...this.frontier.values()].sort((a, b) => (a.r - b.r) || (a.q - b.q));
  }

  getActiveQuests() {
    return this.quests.filter((q) => !q.completed && !q.failed);
  }

  rotateCurrent(delta = 1) {
    this.currentRotation = normalizeRotation(this.currentRotation + delta);
    return this.currentRotation;
  }

  setRotation(rot) {
    this.currentRotation = normalizeRotation(rot);
    return this.currentRotation;
  }

  /**
   * 计算从 (startQ, startR) 出发、沿匹配地貌边连通的整片地貌群落（BFS 泛洪）。
   * 支持传入 virtualTile = { q, r, key, rotatedEdges } 做无副作用前瞻模拟。
   */
  getConnectedCluster(startQ, startR, biome, virtualTile = null) {
    const startKey = coordKey(startQ, startR);
    const getAt = (key) => {
      if (virtualTile && key === virtualTile.key) return virtualTile;
      return this.tiles.get(key) || null;
    };

    const origin = getAt(startKey);
    if (!origin || !origin.rotatedEdges.includes(biome)) {
      return { keys: new Set(), coords: [], size: 0, openEdges: 0 };
    }

    const visited = new Set([startKey]);
    const coords = [{ q: origin.q, r: origin.r, key: startKey }];
    const queue = [origin];
    let openEdges = 0;

    while (queue.length > 0) {
      const curr = queue.shift();
      for (const n of getNeighbors(curr.q, curr.r)) {
        if (curr.rotatedEdges[n.dir] !== biome) continue;
        const neighbor = getAt(n.key);
        if (!neighbor) {
          openEdges += 1;
          continue;
        }
        if (visited.has(n.key)) continue;
        if (neighbor.rotatedEdges[n.oppDir] !== biome) continue;
        visited.add(n.key);
        coords.push({ q: neighbor.q, r: neighbor.r, key: n.key });
        queue.push(neighbor);
      }
    }

    return {
      keys: visited,
      coords,
      size: visited.size,
      openEdges,
    };
  }

  /**
   * 检查某已放置（或虚拟）地块是否达成 6/6 全边匹配
   */
  _isTilePerfectSix(tile, virtualTile = null) {
    const getAt = (key) => {
      if (virtualTile && key === virtualTile.key) return virtualTile;
      return this.tiles.get(key) || null;
    };
    for (const n of getNeighbors(tile.q, tile.r)) {
      const neighbor = getAt(n.key);
      if (!neighbor) return false;
      if (tile.rotatedEdges[n.dir] !== neighbor.rotatedEdges[n.oppDir]) return false;
    }
    return true;
  }

  /**
   * 纯计算评估在 (q, r) 以 rotation 放置 tile 的精确收益（不修改棋盘状态）
   */
  evaluatePlacement(q, r, rotation = this.currentRotation, tile = this.currentTile) {
    const key = coordKey(q, r);
    const rot = normalizeRotation(rotation);
    if (!tile || !this.frontier.has(key) || this.tiles.has(key)) {
      return {
        valid: false,
        q,
        r,
        key,
        rotation: rot,
        matchedEdges: 0,
        matchedDirs: [],
        mismatchedEdges: 0,
        mismatchedDirs: [],
        neighborCount: 0,
        edgeScore: 0,
        chainBonus: 0,
        directPerfect: false,
        neighborPerfects: [],
        perfectCount: 0,
        perfectBonus: 0,
        perfectTilesRefill: 0,
        completedQuests: [],
        questBonus: 0,
        questTilesRefill: 0,
        questProgressGain: 0,
        totalScore: 0,
        totalTilesRefill: 0,
      };
    }

    const rotatedEdges = getRotatedEdges(tile.edges, rot);
    const virtualTile = {
      id: tile.id,
      q,
      r,
      key,
      edges: tile.edges,
      rotation: rot,
      rotatedEdges,
      isPerfect: false,
    };

    const matchedDirs = [];
    const mismatchedDirs = [];
    let neighborCount = 0;

    for (const n of getNeighbors(q, r)) {
      const neighbor = this.tiles.get(n.key);
      if (!neighbor) continue;
      neighborCount += 1;
      if (rotatedEdges[n.dir] === neighbor.rotatedEdges[n.oppDir]) {
        matchedDirs.push(n.dir);
      } else {
        mismatchedDirs.push(n.dir);
      }
    }

    const matchedEdges = matchedDirs.length;
    const mismatchedEdges = mismatchedDirs.length;
    const edgeScore = matchedEdges * EDGE_MATCH_SCORE;

    let chainBonus = 0;
    if (matchedEdges === 4) chainBonus = CHAIN_BONUS_4;
    else if (matchedEdges === 5) chainBonus = CHAIN_BONUS_5;

    const directPerfect = neighborCount === 6 && matchedEdges === 6;

    // 同时检测是否有相邻已有地块因本次封口而首次达成完美六契
    const neighborPerfects = [];
    for (const n of getNeighbors(q, r)) {
      const neighbor = this.tiles.get(n.key);
      if (!neighbor || neighbor.isPerfect) continue;
      if (this._isTilePerfectSix(neighbor, virtualTile)) {
        neighborPerfects.push({ q: neighbor.q, r: neighbor.r, key: neighbor.key });
      }
    }

    const perfectCount = (directPerfect ? 1 : 0) + neighborPerfects.length;
    const perfectBonus = perfectCount * PERFECT_BONUS_SCORE;
    const perfectTilesRefill = perfectCount * PERFECT_BONUS_TILES;

    // 评估所有活跃浮标任务 + 当前地块自身携带的浮标任务
    const completedQuests = [];
    let questBonus = 0;
    let questTilesRefill = 0;
    let questProgressGain = 0;
    let sealedQuests = 0;

    for (const quest of this.quests) {
      if (quest.completed || quest.failed) continue;
      const cluster = this.getConnectedCluster(quest.q, quest.r, quest.biome, virtualTile);
      const gain = Math.max(0, cluster.size - quest.current);
      if (gain > 0) questProgressGain += gain;
      if (cluster.size >= quest.target) {
        completedQuests.push({
          id: quest.id,
          q: quest.q,
          r: quest.r,
          biome: quest.biome,
          target: quest.target,
          size: cluster.size,
          rewardScore: quest.rewardScore,
          rewardTiles: quest.rewardTiles,
          isSelfQuest: false,
        });
        questBonus += quest.rewardScore;
        questTilesRefill += quest.rewardTiles;
      } else if (cluster.openEdges === 0) {
        sealedQuests += 1;
      }
    }

    if (tile.questSpec) {
      const spec = tile.questSpec;
      const cluster = this.getConnectedCluster(q, r, spec.biome, virtualTile);
      if (cluster.size > 1) {
        questProgressGain += cluster.size - 1;
      }
      if (cluster.size >= spec.target) {
        completedQuests.push({
          id: null,
          q,
          r,
          biome: spec.biome,
          target: spec.target,
          size: cluster.size,
          rewardScore: spec.rewardScore,
          rewardTiles: spec.rewardTiles,
          isSelfQuest: true,
        });
        questBonus += spec.rewardScore;
        questTilesRefill += spec.rewardTiles;
      } else if (cluster.openEdges === 0) {
        sealedQuests += 1;
      }
    }

    const totalScore = edgeScore + chainBonus + perfectBonus + questBonus;
    const totalTilesRefill = perfectTilesRefill + questTilesRefill;

    return {
      valid: true,
      q,
      r,
      key,
      rotation: rot,
      rotatedEdges,
      matchedEdges,
      matchedDirs,
      mismatchedEdges,
      mismatchedDirs,
      neighborCount,
      edgeScore,
      chainBonus,
      directPerfect,
      neighborPerfects,
      perfectCount,
      perfectBonus,
      perfectTilesRefill,
      completedQuests,
      questBonus,
      questTilesRefill,
      questProgressGain,
      sealedQuests,
      totalScore,
      totalTilesRefill,
    };
  }

  _scoreCandidateForAutoAlign(ev) {
    // 兼顾：匹配边数最多、完成任务、完美六契、任务进度推进、减少失配并避免封死活跃任务
    return (
      ev.completedQuests.length * 10000
      + ev.perfectCount * 8000
      + ev.matchedEdges * 500
      + ev.totalScore * 2
      + ev.questProgressGain * 120
      - ev.mismatchedEdges * 180
      - (ev.sealedQuests || 0) * 1800
    );
  }

  _scoreCandidateForBestMove(ev) {
    // 全局策略评分：优先完成任务与完美六契，其次高分连契与推进任务群落，避免破坏待封口区域与封死任务
    const cleanFitBonus = ev.mismatchedEdges === 0 && ev.matchedEdges > 0 ? 110 : 0;
    const compactnessBonus = ev.mismatchedEdges === 0 ? ev.neighborCount * 22 : 0;
    return (
      ev.completedQuests.length * 15000
      + ev.perfectCount * 12000
      + ev.totalScore * 8
      + ev.questProgressGain * 260
      + ev.matchedEdges * 180
      + cleanFitBonus
      + compactnessBonus
      - ev.mismatchedEdges * 220
      - (ev.sealedQuests || 0) * 2600
    );
  }

  /**
   * 智能自动吸附：在指定边缘空位 (q, r) 扫描 6 个朝向，返回匹配收益最高的朝向
   */
  getBestRotationFor(q, r, tile = this.currentTile) {
    if (!tile || !this.isFrontier(q, r)) return null;
    let bestRot = 0;
    let bestEval = null;
    let bestRank = -Infinity;

    for (let rot = 0; rot < 6; rot += 1) {
      const ev = this.evaluatePlacement(q, r, rot, tile);
      if (!ev.valid) continue;
      const rank = this._scoreCandidateForAutoAlign(ev);
      if (
        rank > bestRank
        || (rank === bestRank && bestEval && ev.matchedEdges > bestEval.matchedEdges)
        || (
          rank === bestRank
          && bestEval
          && ev.matchedEdges === bestEval.matchedEdges
          && ev.mismatchedEdges < bestEval.mismatchedEdges
        )
      ) {
        bestRank = rank;
        bestRot = rot;
        bestEval = ev;
      }
    }

    return bestEval ? { rotation: bestRot, evaluation: bestEval } : null;
  }

  /**
   * 一键最佳落点建议 (H)：确定性遍历全部开放边缘六边形 × 6 个朝向，选出全局最优落点
   */
  findBestMove(tile = this.currentTile) {
    if (this.phase !== 'playing' || !tile) return null;
    const candidates = this.getFrontierList();
    if (candidates.length === 0) return null;

    let best = null;
    let bestRank = -Infinity;

    for (const slot of candidates) {
      for (let rot = 0; rot < 6; rot += 1) {
        const ev = this.evaluatePlacement(slot.q, slot.r, rot, tile);
        if (!ev.valid) continue;
        const rank = this._scoreCandidateForBestMove(ev);
        if (
          rank > bestRank
          || (rank === bestRank && best && ev.totalScore > best.totalScore)
          || (rank === bestRank && best && ev.totalScore === best.totalScore && ev.matchedEdges > best.matchedEdges)
        ) {
          bestRank = rank;
          best = ev;
        }
      }
    }

    if (!best) return null;

    let reason = `匹配 ${best.matchedEdges} 条地貌边，+${best.totalScore} 分`;
    if (best.completedQuests.length > 0) {
      const q0 = best.completedQuests[0];
      const meta = BIOME_META[q0.biome];
      reason = `完成「${meta.name}」浮标任务！+${best.totalScore} 分 · +${best.totalTilesRefill} 地块`;
    } else if (best.perfectCount > 0) {
      reason = `触发完美六契！+${best.totalScore} 分 · +${best.totalTilesRefill} 额外地块`;
    } else if (best.matchedEdges >= 4) {
      reason = `${best.matchedEdges} 边连契加成！+${best.totalScore} 分`;
    } else if (best.questProgressGain > 0) {
      reason = `推进浮标任务 +${best.questProgressGain}，匹配 ${best.matchedEdges} 边 (+${best.totalScore} 分)`;
    }

    return {
      q: best.q,
      r: best.r,
      key: best.key,
      rotation: best.rotation,
      matchedEdges: best.matchedEdges,
      mismatchedEdges: best.mismatchedEdges,
      totalScore: best.totalScore,
      totalTilesRefill: best.totalTilesRefill,
      perfectCount: best.perfectCount,
      completedQuests: best.completedQuests,
      questProgressGain: best.questProgressGain,
      reason,
    };
  }

  _captureSnapshot() {
    const tilesCopy = [];
    for (const t of this.tiles.values()) {
      tilesCopy.push(clonePlacedTile(t));
    }
    return {
      phase: this.phase,
      tiles: tilesCopy,
      quests: this.quests.map(cloneQuest),
      score: this.score,
      tilesRemaining: this.tilesRemaining,
      placedCount: this.placedCount,
      perfectCount: this.perfectCount,
      questsCompleted: this.questsCompleted,
      maxClusterSize: this.maxClusterSize,
      streak: this.streak,
      bestStreak: this.bestStreak,
      currentRotation: this.currentRotation,
      currentTile: cloneTileTemplate(this.currentTile),
      queue: this.queue.map(cloneTileTemplate),
      rngState: this._rng.getState(),
      nextTileId: this._nextTileId,
      nextQuestId: this._nextQuestId,
      tilesUntilQuest: this._tilesUntilQuest,
    };
  }

  /**
   * 放置当前地块到 (q, r)
   */
  placeTile(q, r, rotation = this.currentRotation) {
    if (this.phase !== 'playing' || !this.currentTile) {
      return { ok: false, reason: 'game_over' };
    }

    const rot = normalizeRotation(rotation);
    const ev = this.evaluatePlacement(q, r, rot, this.currentTile);
    if (!ev.valid) {
      return { ok: false, reason: 'invalid_slot' };
    }

    // 落子前保存完整快照以支持无损撤回
    this.history.push(this._captureSnapshot());
    if (this.history.length > 24) {
      this.history.shift();
    }

    const tileTemplate = this.currentTile;
    const placedOrder = this.placedCount + 1;
    const placedTile = {
      id: tileTemplate.id,
      q,
      r,
      key: ev.key,
      edges: [...tileTemplate.edges],
      rotation: rot,
      rotatedEdges: [...ev.rotatedEdges],
      isOrigin: false,
      isPerfect: ev.directPerfect,
      placedOrder,
      questId: null,
    };

    this.tiles.set(placedTile.key, placedTile);
    this.placedCount = placedOrder;
    this.tilesRemaining -= 1;

    // 同步相邻新晋完美六契标记
    const perfectCoords = [];
    if (ev.directPerfect) {
      perfectCoords.push({ q, r, key: ev.key });
    }
    for (const np of ev.neighborPerfects) {
      const nTile = this.tiles.get(np.key);
      if (nTile && !nTile.isPerfect) {
        nTile.isPerfect = true;
        perfectCoords.push({ q: nTile.q, r: nTile.r, key: nTile.key });
      }
    }

    // 若地块自带浮标任务，将其挂接到棋盘
    let spawnedQuest = null;
    if (tileTemplate.questSpec) {
      const spec = tileTemplate.questSpec;
      const newQuest = {
        id: this._nextQuestId++,
        q,
        r,
        key: ev.key,
        biome: spec.biome,
        target: spec.target,
        current: 1,
        rewardScore: spec.rewardScore,
        rewardTiles: spec.rewardTiles,
        completed: false,
        failed: false,
        completedAtTurn: null,
      };
      placedTile.questId = newQuest.id;
      this.quests.push(newQuest);
      spawnedQuest = newQuest;
    }

    // 刷新全部活跃任务的连通群落规模并结算达标或已彻底封死的任务
    const completedQuests = [];
    const failedQuests = [];
    let questBonus = 0;
    let questTilesRefill = 0;

    for (const quest of this.quests) {
      if (quest.completed || quest.failed) continue;
      const cluster = this.getConnectedCluster(quest.q, quest.r, quest.biome);
      quest.current = cluster.size;
      if (cluster.size > this.maxClusterSize) {
        this.maxClusterSize = cluster.size;
      }
      if (cluster.size >= quest.target) {
        quest.completed = true;
        quest.completedAtTurn = this.placedCount;
        this.questsCompleted += 1;
        questBonus += quest.rewardScore;
        questTilesRefill += quest.rewardTiles;
        completedQuests.push({
          ...cloneQuest(quest),
          clusterCoords: cluster.coords,
        });
      } else if (cluster.openEdges === 0) {
        quest.failed = true;
        failedQuests.push(cloneQuest(quest));
      }
    }

    // 也统计本次落子各边所连的最大地貌群落，更新生涯数据
    const checkedBiomes = new Set();
    for (const b of placedTile.rotatedEdges) {
      if (checkedBiomes.has(b)) continue;
      checkedBiomes.add(b);
      const cl = this.getConnectedCluster(q, r, b);
      if (cl.size > this.maxClusterSize) {
        this.maxClusterSize = cl.size;
      }
    }

    // 累加连契 / 完美六契 / 任务得分与地块补给
    const perfectCount = perfectCoords.length;
    const perfectBonus = perfectCount * PERFECT_BONUS_SCORE;
    const perfectTilesRefill = perfectCount * PERFECT_BONUS_TILES;
    this.perfectCount += perfectCount;

    const totalScoreGain = ev.edgeScore + ev.chainBonus + perfectBonus + questBonus;
    const totalTilesRefill = perfectTilesRefill + questTilesRefill;

    this.score += totalScoreGain;
    this.tilesRemaining += totalTilesRefill;

    if (ev.matchedEdges >= 2) {
      this.streak += 1;
      if (this.streak > this.bestStreak) this.bestStreak = this.streak;
    } else {
      this.streak = 0;
    }

    // 更新开放边缘槽位
    this._rebuildFrontier();

    // 抽出下一张手牌或结算终局
    this.currentRotation = 0;
    if (this.tilesRemaining <= 0) {
      this.tilesRemaining = 0;
      this.currentTile = null;
      this.queue = [];
      this.phase = 'gameover';
    } else {
      this.currentTile = this.queue.length > 0 ? this.queue.shift() : null;
      this._refillQueue();
    }

    // 推送渲染与音效事件
    this.events.push({
      type: 'tile_placed',
      q,
      r,
      key: ev.key,
      rotation: rot,
      matchedEdges: ev.matchedEdges,
      matchedDirs: ev.matchedDirs,
      mismatchedEdges: ev.mismatchedEdges,
      edgeScore: ev.edgeScore,
      chainBonus: ev.chainBonus,
      perfectCount,
      perfectBonus,
      perfectCoords,
      totalScore: totalScoreGain,
      totalTilesRefill,
      spawnedQuest: spawnedQuest ? cloneQuest(spawnedQuest) : null,
    });

    if (perfectCount > 0) {
      this.events.push({
        type: 'perfect_six',
        coords: perfectCoords,
        bonusScore: perfectBonus,
        bonusTiles: perfectTilesRefill,
      });
    }

    for (const cq of completedQuests) {
      this.events.push({
        type: 'quest_completed',
        quest: cq,
        clusterCoords: cq.clusterCoords,
      });
    }

    for (const fq of failedQuests) {
      this.events.push({
        type: 'quest_closed',
        quest: fq,
      });
    }

    if (this.phase === 'gameover') {
      this.events.push({
        type: 'game_over',
        summary: this.getSummaryStats(),
      });
    }

    return {
      ok: true,
      q,
      r,
      key: ev.key,
      rotation: rot,
      matchedEdges: ev.matchedEdges,
      matchedDirs: ev.matchedDirs,
      mismatchedEdges: ev.mismatchedEdges,
      edgeScore: ev.edgeScore,
      chainBonus: ev.chainBonus,
      perfectCount,
      perfectBonus,
      perfectTilesRefill,
      perfectCoords,
      completedQuests,
      failedQuests,
      questBonus,
      questTilesRefill,
      totalScore: totalScoreGain,
      totalTilesRefill,
      tilesRemaining: this.tilesRemaining,
      phase: this.phase,
    };
  }

  /**
   * 一步撤回（每局 3 次配额，完整无损恢复棋盘、任务、积分与牌库顺序）
   */
  undo() {
    if (this.history.length === 0) {
      return { ok: false, reason: 'no_history', undoCharges: this.undoCharges };
    }
    if (this.undoCharges <= 0) {
      return { ok: false, reason: 'no_charges', undoCharges: 0 };
    }

    const snap = this.history.pop();
    this.undoCharges -= 1;

    this.phase = snap.phase;
    this.tiles = new Map();
    for (const t of snap.tiles) {
      this.tiles.set(t.key, clonePlacedTile(t));
    }
    this.quests = snap.quests.map(cloneQuest);
    this.score = snap.score;
    this.tilesRemaining = snap.tilesRemaining;
    this.placedCount = snap.placedCount;
    this.perfectCount = snap.perfectCount;
    this.questsCompleted = snap.questsCompleted;
    this.maxClusterSize = snap.maxClusterSize;
    this.streak = snap.streak;
    this.bestStreak = snap.bestStreak;
    this.currentRotation = snap.currentRotation;
    this.currentTile = cloneTileTemplate(snap.currentTile);
    this.queue = snap.queue.map(cloneTileTemplate);
    this._rng.setState(snap.rngState);
    this._nextTileId = snap.nextTileId;
    this._nextQuestId = snap.nextQuestId;
    this._tilesUntilQuest = snap.tilesUntilQuest;

    this._rebuildFrontier();

    this.events.push({
      type: 'undo',
      undoCharges: this.undoCharges,
    });

    return {
      ok: true,
      undoCharges: this.undoCharges,
      score: this.score,
      tilesRemaining: this.tilesRemaining,
      placedCount: this.placedCount,
    };
  }

  consumeEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }

  getSummaryStats() {
    return {
      mode: this.mode,
      seed: this.seed,
      dailyKey: this.dailyKey,
      score: this.score,
      tilesPlaced: this.placedCount,
      totalTilesOnBoard: this.tiles.size,
      perfectCount: this.perfectCount,
      questsCompleted: this.questsCompleted,
      maxClusterSize: this.maxClusterSize,
      bestStreak: this.bestStreak,
      undoRemaining: this.undoCharges,
    };
  }

  getSnapshot() {
    return {
      phase: this.phase,
      mode: this.mode,
      seed: this.seed,
      dailyKey: this.dailyKey,
      score: this.score,
      tilesRemaining: this.tilesRemaining,
      placedCount: this.placedCount,
      perfectCount: this.perfectCount,
      questsCompleted: this.questsCompleted,
      maxClusterSize: this.maxClusterSize,
      streak: this.streak,
      undoCharges: this.undoCharges,
      canUndo: this.history.length > 0 && this.undoCharges > 0,
      currentRotation: this.currentRotation,
      currentTile: cloneTileTemplate(this.currentTile),
      queue: this.queue.map(cloneTileTemplate),
      tiles: [...this.tiles.values()].map(clonePlacedTile),
      frontier: this.getFrontierList(),
      activeQuests: this.getActiveQuests().map(cloneQuest),
    };
  }
}
