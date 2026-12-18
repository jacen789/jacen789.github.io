/**
 * 《星牌连消 · TILE ZEN》核心纯逻辑引擎（零 DOM 依赖，Node 可直接导入测试）
 *
 * 核心特色：
 * 1. 半格整数坐标系 (gx, gy, layer) 精确判定三维叠层遮挡关系
 * 2. 逆向剥层可解生成算法（Reverse-Peel Solvable Generator），数学保证每一局 100% 无死局可通关
 * 3. 7 槽自动归类三连消除、3 次精准原位撤回、2 次移出 3 张暂存架、2 次盘面重排、无限智算提示
 * 4. 确定性种子 PRNG 与每日星阵挑战（?mode=daily）
 */

export const DOCK_CAPACITY = 7;
export const SHELF_SLOTS = 3;
export const COMBO_WINDOW_MS = 6500;

export const INITIAL_POWERS = Object.freeze({
  undo: 3,
  popOut: 2,
  shuffle: 2,
});

export const SYMBOLS = Object.freeze([
  Object.freeze({ id: 'sun', name: '烈阳', en: 'Sun', ink: '#b45309', accent: '#f59e0b', glyph: '☀' }),
  Object.freeze({ id: 'compass', name: '罗盘', en: 'Compass', ink: '#8a5a14', accent: '#e2a84b', glyph: '✧' }),
  Object.freeze({ id: 'wave', name: '沧浪', en: 'Wave', ink: '#0369a1', accent: '#38bdf8', glyph: '≈' }),
  Object.freeze({ id: 'bamboo', name: '青竹', en: 'Bamboo', ink: '#0f766e', accent: '#2dd4bf', glyph: '竹' }),
  Object.freeze({ id: 'star', name: '星辉', en: 'Star', ink: '#9a5b0c', accent: '#fbbf24', glyph: '✦' }),
  Object.freeze({ id: 'anchor', name: '铁锚', en: 'Anchor', ink: '#1d4ed8', accent: '#60a5fa', glyph: '⚓' }),
  Object.freeze({ id: 'shield', name: '圣盾', en: 'Shield', ink: '#9a3412', accent: '#fb923c', glyph: '◈' }),
  Object.freeze({ id: 'crown', name: '金冠', en: 'Crown', ink: '#a16207', accent: '#facc15', glyph: '♛' }),
  Object.freeze({ id: 'crescent', name: '弦月', en: 'Crescent', ink: '#0284c7', accent: '#7dd3fc', glyph: '☾' }),
  Object.freeze({ id: 'flame', name: '炽焰', en: 'Flame', ink: '#be123c', accent: '#f43f5e', glyph: '❖' }),
  Object.freeze({ id: 'leaf', name: '翠叶', en: 'Leaf', ink: '#15803d', accent: '#34d399', glyph: '❀' }),
  Object.freeze({ id: 'gear', name: '齿轮', en: 'Gear', ink: '#334155', accent: '#94a3b8', glyph: '⚙' }),
]);

export const SYMBOL_MAP = Object.freeze(
  Object.fromEntries(SYMBOLS.map((sym) => [sym.id, sym]))
);

/**
 * 将按层分组的 [gx, gy] 行定义展开为扁平槽位坐标列表
 * @param {Array<{ layer: number, rows: Array<{ gy: number, cols: number[] }> }>} layerDefs
 */
function buildBlueprintSlots(layerDefs) {
  const slots = [];
  let idx = 0;
  for (const def of layerDefs) {
    for (const row of def.rows) {
      for (const gx of row.cols) {
        slots.push(Object.freeze({
          id: `t${idx}`,
          gx,
          gy: row.gy,
          layer: def.layer,
        }));
        idx += 1;
      }
    }
  }
  return Object.freeze(slots);
}

/** 第 1 关 · 启明星阵（36 张 / 12 组三消 / 6 种星徽 / 3 层对称星十字） */
const WARMUP_SLOTS = buildBlueprintSlots([
  {
    layer: 0,
    rows: [
      { gy: 0, cols: [2, 4, 6, 8] },
      { gy: 2, cols: [0, 2, 4, 6, 8, 10] },
      { gy: 4, cols: [0, 2, 4, 6, 8, 10] },
      { gy: 6, cols: [2, 4, 6, 8] },
    ],
  },
  {
    layer: 1,
    rows: [
      { gy: 1, cols: [3, 5, 7] },
      { gy: 3, cols: [2, 4, 6, 8] },
      { gy: 5, cols: [3, 5, 7] },
    ],
  },
  {
    layer: 2,
    rows: [
      { gy: 2, cols: [3, 5, 7] },
      { gy: 4, cols: [3, 5, 7] },
    ],
  },
]);

/** 第 2 关 · 黄铜神殿（78 张 / 26 组三消 / 10 种星徽 / 4 层交错金字塔） */
const CLASSIC_SLOTS = buildBlueprintSlots([
  {
    layer: 0,
    rows: [
      { gy: 0, cols: [2, 4, 6, 8, 10] },
      { gy: 2, cols: [0, 2, 4, 6, 8, 10, 12] },
      { gy: 4, cols: [0, 2, 4, 6, 8, 10, 12] },
      { gy: 6, cols: [0, 2, 4, 6, 8, 10, 12] },
      { gy: 8, cols: [2, 4, 6, 8, 10] },
    ],
  },
  {
    layer: 1,
    rows: [
      { gy: 1, cols: [1, 3, 5, 7, 9, 11] },
      { gy: 3, cols: [1, 3, 5, 7, 9, 11] },
      { gy: 5, cols: [1, 3, 5, 7, 9, 11] },
      { gy: 7, cols: [1, 3, 5, 7, 9, 11] },
    ],
  },
  {
    layer: 2,
    rows: [
      { gy: 2, cols: [2, 4, 6, 8, 10] },
      { gy: 4, cols: [2, 4, 6, 8, 10] },
      { gy: 6, cols: [2, 4, 6, 8, 10] },
    ],
  },
  {
    layer: 3,
    rows: [
      { gy: 3, cols: [3, 5, 7, 9] },
      { gy: 5, cols: [3, 5, 7, 9] },
    ],
  },
]);

/** 第 3 关 · 苍穹星塔（108 张 / 36 组三消 / 12 种星徽 / 5 层八角星台） */
const MASTER_SLOTS = buildBlueprintSlots([
  {
    layer: 0,
    rows: [
      { gy: 0, cols: [2, 4, 6, 8, 10, 12] },
      { gy: 2, cols: [0, 2, 4, 6, 8, 10, 12, 14] },
      { gy: 4, cols: [0, 2, 4, 6, 8, 10, 12, 14] },
      { gy: 6, cols: [0, 2, 4, 6, 8, 10, 12, 14] },
      { gy: 8, cols: [0, 2, 4, 6, 8, 10, 12, 14] },
      { gy: 10, cols: [2, 4, 6, 8, 10, 12] },
    ],
  },
  {
    layer: 1,
    rows: [
      { gy: 1, cols: [3, 5, 7, 9, 11] },
      { gy: 3, cols: [1, 3, 5, 7, 9, 11, 13] },
      { gy: 5, cols: [1, 3, 5, 7, 9, 11, 13] },
      { gy: 7, cols: [1, 3, 5, 7, 9, 11, 13] },
      { gy: 9, cols: [3, 5, 7, 9, 11] },
    ],
  },
  {
    layer: 2,
    rows: [
      { gy: 2, cols: [4, 6, 8, 10] },
      { gy: 4, cols: [2, 4, 6, 8, 10, 12] },
      { gy: 6, cols: [2, 4, 6, 8, 10, 12] },
      { gy: 8, cols: [4, 6, 8, 10] },
    ],
  },
  {
    layer: 3,
    rows: [
      { gy: 3, cols: [5, 7, 9] },
      { gy: 5, cols: [3, 5, 7, 9, 11] },
      { gy: 7, cols: [5, 7, 9] },
    ],
  },
  {
    layer: 4,
    rows: [
      { gy: 5, cols: [6, 8] },
    ],
  },
]);

export const STAGES = Object.freeze({
  warmup: Object.freeze({
    id: 'warmup',
    index: 1,
    name: '启明星阵',
    shortName: '启明',
    en: 'Warmup',
    subtitle: '轻松 45 秒丝滑开局 · 3 层星十字',
    tileCount: WARMUP_SLOTS.length,
    triadCount: WARMUP_SLOTS.length / 3,
    symbolCount: 6,
    layers: 3,
    clearBonus: 120,
    genOptions: Object.freeze({
      maxDock: 4,
      maxConcurrent: 2,
      openNewChance: 0.42,
      completeChance: 0.72,
    }),
    slots: WARMUP_SLOTS,
  }),
  classic: Object.freeze({
    id: 'classic',
    index: 2,
    name: '黄铜神殿',
    shortName: '神殿',
    en: 'Classic',
    subtitle: '4 层交错金字塔 · 爽快连消节奏',
    tileCount: CLASSIC_SLOTS.length,
    triadCount: CLASSIC_SLOTS.length / 3,
    symbolCount: 10,
    layers: 4,
    clearBonus: 240,
    genOptions: Object.freeze({
      maxDock: 5,
      maxConcurrent: 3,
      openNewChance: 0.56,
      completeChance: 0.5,
    }),
    slots: CLASSIC_SLOTS,
  }),
  master: Object.freeze({
    id: 'master',
    index: 3,
    name: '苍穹星塔',
    shortName: '星塔',
    en: 'Master',
    subtitle: '5 层宏伟星台 · 烧脑却 100% 公平可解',
    tileCount: MASTER_SLOTS.length,
    triadCount: MASTER_SLOTS.length / 3,
    symbolCount: 12,
    layers: 5,
    clearBonus: 420,
    genOptions: Object.freeze({
      maxDock: 6,
      maxConcurrent: 3,
      openNewChance: 0.64,
      completeChance: 0.42,
    }),
    slots: MASTER_SLOTS,
  }),
});

export const STAGE_ORDER = Object.freeze(['warmup', 'classic', 'master']);
export const DAILY_STAGE = 'classic';

/**
 * 基于 xmur3 + mulberry32 的确定性种子伪随机数生成器
 * @param {string|number} seedInput
 * @returns {() => number}
 */
export function createRng(seedInput = Date.now()) {
  const str = String(seedInput);
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i += 1) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  let state = (h ^ (h >>> 16)) >>> 0;

  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 获取每日星阵挑战的本地日期键名
 * @param {Date} [date]
 */
export function getDailyKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `tile-zen-daily-${y}-${m}-${day}`;
}

/**
 * 判定两张牌在二维平面上是否重叠（每张牌占 2×2 半格）
 */
export function tilesOverlap(a, b) {
  return Math.abs(a.gx - b.gx) < 2 && Math.abs(a.gy - b.gy) < 2;
}

/**
 * 校验几何蓝图合法性：牌数可被 3 整除，且同层无任何重叠
 */
export function verifyBlueprint(slots) {
  if (!Array.isArray(slots) || slots.length === 0 || slots.length % 3 !== 0) {
    return { ok: false, reason: 'count_not_divisible_by_3' };
  }
  const seenIds = new Set();
  for (let i = 0; i < slots.length; i += 1) {
    const a = slots[i];
    if (seenIds.has(a.id)) {
      return { ok: false, reason: `duplicate_id:${a.id}` };
    }
    seenIds.add(a.id);
    for (let j = i + 1; j < slots.length; j += 1) {
      const b = slots[j];
      if (a.layer === b.layer && tilesOverlap(a, b)) {
        return { ok: false, reason: `same_layer_overlap:${a.id}:${b.id}` };
      }
    }
  }
  return { ok: true, count: slots.length, triads: slots.length / 3 };
}

/**
 * 计算几何蓝图的二维边界与层级信息（便于响应式居中排版）
 */
export function getBlueprintBounds(slots) {
  let minGx = Infinity;
  let maxGx = -Infinity;
  let minGy = Infinity;
  let maxGy = -Infinity;
  let maxLayer = 0;

  for (const s of slots) {
    if (s.gx < minGx) minGx = s.gx;
    if (s.gx + 2 > maxGx) maxGx = s.gx + 2;
    if (s.gy < minGy) minGy = s.gy;
    if (s.gy + 2 > maxGy) maxGy = s.gy + 2;
    if (s.layer > maxLayer) maxLayer = s.layer;
  }

  return {
    minGx,
    maxGx,
    minGy,
    maxGy,
    widthUnits: maxGx - minGx,
    heightUnits: maxGy - minGy,
    maxLayer,
  };
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * 逆向剥层可解生成算法（Reverse-Peel Solvable Generator）
 *
 * 原理与数学证明：
 * - 从完整三维坐标集出发，模拟一名不使用任何道具、最大槽位上限 maxDock <= 6 的虚拟玩家逐步揭取当前无压盖的自由牌；
 * - 维护进行中的星徽集合 active（每种进行中星徽在虚拟槽中持有 1 或 2 张），遵循三条完备转移律：
 *   1) 完成三消（count 2 -> 3）：始终允许，瞬时峰值 <= maxDock，消除后槽位净减 2；
 *   2) 补齐对子（count 1 -> 2）：仅当 dockSize + 1 <= maxDock - 1 时允许，确保下一步必存在可三消对子；
 *   3) 开启新组（0 -> 1）：仅当未用组非空、active.size < maxConcurrent 且 dockSize + 1 <= maxDock - (hasPair ? 1 : 2) 时允许；
 * - 因为始终保留至少 1 条合法转移路径，且每组星徽恰好分配 3 张，最终得到的 solutionOrder 本身即为一条零道具、绝不爆槽的完整通关证明！
 */
export function generateSolvableLayout(slots, symbolPool, rng, options = {}) {
  const check = verifyBlueprint(slots);
  if (!check.ok) {
    throw new Error(`Invalid blueprint: ${check.reason}`);
  }

  const totalTriads = slots.length / 3;
  const maxDock = Math.min(DOCK_CAPACITY - 1, Math.max(3, options.maxDock ?? 5));
  const maxConcurrent = Math.max(1, Math.min(3, options.maxConcurrent ?? 2));
  const openNewChance = options.openNewChance ?? 0.55;
  const completeChance = options.completeChance ?? 0.52;

  // 均匀构建 totalTriads 组星徽池
  const chosenTypes = [...symbolPool];
  shuffleInPlace(chosenTypes, rng);
  const unusedTriplets = [];
  for (let i = 0; i < totalTriads; i += 1) {
    unusedTriplets.push(chosenTypes[i % chosenTypes.length]);
  }
  shuffleInPlace(unusedTriplets, rng);

  // 预计算覆盖关系，O(1) 实时维护当前自由槽位
  const remaining = new Map(slots.map((s) => [s.id, s]));
  const blockersCount = new Map();
  const blocksList = new Map();

  for (const s of slots) {
    blockersCount.set(s.id, 0);
    blocksList.set(s.id, []);
  }
  for (let i = 0; i < slots.length; i += 1) {
    const upper = slots[i];
    for (let j = 0; j < slots.length; j += 1) {
      const lower = slots[j];
      if (upper.layer > lower.layer && tilesOverlap(upper, lower)) {
        blockersCount.set(lower.id, blockersCount.get(lower.id) + 1);
        blocksList.get(upper.id).push(lower.id);
      }
    }
  }

  const freeIds = new Set();
  for (const s of slots) {
    if (blockersCount.get(s.id) === 0) freeIds.add(s.id);
  }

  // activeTriads: 每个元素代表一组正在剥离的三联 { uid, symbol, count: 1|2, placedSlots: Slot[] }
  const activeTriads = [];
  let nextGroupUid = 1;
  let dockSize = 0;
  let peakDock = 0;

  const assignments = new Map();
  const solutionOrder = [];

  while (remaining.size > 0) {
    const freeList = [...freeIds].map((id) => remaining.get(id));
    if (freeList.length === 0) {
      throw new Error('Blueprint contains a layer occlusion cycle');
    }

    const pairGroups = activeTriads.filter((g) => g.count === 2);
    const singleGroups = activeTriads.filter((g) => g.count === 1);
    const hasPair = pairGroups.length > 0;

    // 判定三条数学安全转移律
    const canComplete = hasPair;
    const canBuildPair = singleGroups.length > 0 && dockSize + 1 <= maxDock - 1;
    const canOpenNew =
      unusedTriplets.length > 0 &&
      activeTriads.length < maxConcurrent &&
      dockSize + 1 <= maxDock - (hasPair ? 1 : 2);

    let chosenAction = null;
    if (canComplete && (!canOpenNew && !canBuildPair)) {
      chosenAction = 'complete';
    } else if (canComplete && rng() < completeChance) {
      chosenAction = 'complete';
    } else if (canOpenNew && (!canBuildPair || rng() < openNewChance)) {
      chosenAction = 'open';
    } else if (canBuildPair) {
      chosenAction = 'pair';
    } else if (canComplete) {
      chosenAction = 'complete';
    } else if (canOpenNew) {
      chosenAction = 'open';
    } else {
      throw new Error('No legal peel transition available');
    }

    let targetGroup = null;
    if (chosenAction === 'open') {
      const symbol = unusedTriplets.pop();
      targetGroup = { uid: nextGroupUid++, symbol, count: 0, placedSlots: [] };
      activeTriads.push(targetGroup);
    } else if (chosenAction === 'pair') {
      targetGroup = singleGroups[Math.floor(rng() * singleGroups.length)];
    } else {
      targetGroup = pairGroups[Math.floor(rng() * pairGroups.length)];
    }

    // 为当前星徽挑选空间分散且贴合自然剥层节奏的自由槽位
    let bestSlot = freeList[0];
    let bestScore = -Infinity;
    for (const candidate of freeList) {
      let spatialBonus = 0;
      if (targetGroup.placedSlots.length > 0) {
        let minDist = Infinity;
        for (const prev of targetGroup.placedSlots) {
          const dist = Math.hypot(candidate.gx - prev.gx, candidate.gy - prev.gy);
          if (dist < minDist) minDist = dist;
        }
        spatialBonus = Math.min(minDist, 8) * 0.65;
      }
      const layerBias = candidate.layer * 0.85;
      const noise = rng() * 2.4;
      const candidateScore = spatialBonus + layerBias + noise;
      if (candidateScore > bestScore) {
        bestScore = candidateScore;
        bestSlot = candidate;
      }
    }

    // 分配星徽并执行剥离
    assignments.set(bestSlot.id, targetGroup.symbol);
    solutionOrder.push(bestSlot.id);
    targetGroup.placedSlots.push(bestSlot);
    targetGroup.count += 1;
    dockSize += 1;
    if (dockSize > peakDock) peakDock = dockSize;

    // 凑齐三连立即消除
    if (targetGroup.count === 3) {
      dockSize -= 3;
      const gIdx = activeTriads.indexOf(targetGroup);
      if (gIdx !== -1) activeTriads.splice(gIdx, 1);
    }

    // 更新自由槽集合
    remaining.delete(bestSlot.id);
    freeIds.delete(bestSlot.id);
    for (const lowerId of blocksList.get(bestSlot.id)) {
      if (!remaining.has(lowerId)) continue;
      const nextCount = blockersCount.get(lowerId) - 1;
      blockersCount.set(lowerId, nextCount);
      if (nextCount === 0) freeIds.add(lowerId);
    }
  }

  if (activeTriads.length !== 0 || dockSize !== 0 || unusedTriplets.length !== 0) {
    throw new Error('Reverse-peel generation finished with unmatched remainders');
  }

  return {
    assignments,
    solutionOrder,
    peakDock,
  };
}

/**
 * 纯辅助智算提示：为当前盘面和暂存槽推荐最优下一步星牌
 * @param {TileZenGame} game
 */
export function findSmartTile(game) {
  if (!game || (game.status !== 'ready' && game.status !== 'playing')) return null;
  if (game.dock.length >= DOCK_CAPACITY) return null;

  const freeTiles = game.getFreeTiles();
  if (freeTiles.length === 0) return null;

  const dockCounts = new Map();
  for (const tid of game.dock) {
    const t = game.getTile(tid);
    if (!t) continue;
    dockCounts.set(t.symbol, (dockCounts.get(t.symbol) || 0) + 1);
  }

  const freeBySymbol = new Map();
  for (const t of freeTiles) {
    if (!freeBySymbol.has(t.symbol)) freeBySymbol.set(t.symbol, []);
    freeBySymbol.get(t.symbol).push(t);
  }

  const rankCandidate = (tile) => {
    const shelfBonus = tile.location === 'shelf' ? 6 : 0;
    const unlockBonus = game.getCoveredCount(tile.id) * 2.2;
    const layerBonus = tile.layer * 1.1;
    return shelfBonus + unlockBonus + layerBonus;
  };

  const pickBest = (list) => {
    let best = list[0];
    let bestVal = -Infinity;
    for (const item of list) {
      const val = rankCandidate(item);
      if (val > bestVal) {
        bestVal = val;
        best = item;
      }
    }
    return best;
  };

  // 1) 直接凑成三连消除（槽中已有 2 张同徽）
  const triadCandidates = [];
  for (const [sym, cnt] of dockCounts.entries()) {
    if (cnt === 2 && freeBySymbol.has(sym)) {
      triadCandidates.push(...freeBySymbol.get(sym));
    }
  }
  if (triadCandidates.length > 0) {
    const tile = pickBest(triadCandidates);
    const meta = SYMBOL_MAP[tile.symbol];
    return {
      tile,
      tileId: tile.id,
      symbol: tile.symbol,
      reason: 'complete_triad',
      willClear: true,
      matchCountInDock: 2,
      text: `点选「${meta?.name || tile.symbol}」立即触发三连消除！`,
    };
  }

  // 2) 槽中已有 1 张，且盘面/暂存架有 >= 2 张同徽自由牌（两步稳消！）
  if (game.dock.length <= DOCK_CAPACITY - 2) {
    const chainCandidates = [];
    for (const [sym, cnt] of dockCounts.entries()) {
      const list = freeBySymbol.get(sym);
      if (cnt === 1 && list && list.length >= 2) {
        chainCandidates.push(...list);
      }
    }
    if (chainCandidates.length > 0) {
      const tile = pickBest(chainCandidates);
      const meta = SYMBOL_MAP[tile.symbol];
      return {
        tile,
        tileId: tile.id,
        symbol: tile.symbol,
        reason: 'complete_chain',
        willClear: false,
        matchCountInDock: 1,
        text: `收「${meta?.name || tile.symbol}」成对，盘面已有第 3 张可直接三消！`,
      };
    }
  }

  // 3) 盘面/暂存架直接暴露了整组 3 张同徽自由牌（且槽位充裕）
  if (game.dock.length <= DOCK_CAPACITY - 3) {
    const fullFreeCandidates = [];
    for (const [, list] of freeBySymbol.entries()) {
      if (list.length >= 3) {
        fullFreeCandidates.push(...list);
      }
    }
    if (fullFreeCandidates.length > 0) {
      const tile = pickBest(fullFreeCandidates);
      const meta = SYMBOL_MAP[tile.symbol];
      return {
        tile,
        tileId: tile.id,
        symbol: tile.symbol,
        reason: 'free_triplet',
        willClear: false,
        matchCountInDock: 0,
        text: `「${meta?.name || tile.symbol}」三张全已露面，可连续点选三消！`,
      };
    }
  }

  // 4) 槽中已有 1 张，盘面有 1 张自由牌可先成对（槽位留有余地）
  if (game.dock.length <= DOCK_CAPACITY - 2) {
    const pairCandidates = [];
    for (const [sym, cnt] of dockCounts.entries()) {
      if (cnt === 1 && freeBySymbol.has(sym)) {
        pairCandidates.push(...freeBySymbol.get(sym));
      }
    }
    if (pairCandidates.length > 0) {
      const tile = pickBest(pairCandidates);
      const meta = SYMBOL_MAP[tile.symbol];
      return {
        tile,
        tileId: tile.id,
        symbol: tile.symbol,
        reason: 'build_pair',
        willClear: false,
        matchCountInDock: 1,
        text: `取「${meta?.name || tile.symbol}」凑成对子，再揭 1 张即可三消`,
      };
    }
  }

  // 5) 未洗牌时可参考原可解路径上最靠前的自由牌
  if (!game.wasShuffled && Array.isArray(game.solutionOrder)) {
    for (const tid of game.solutionOrder) {
      if (game.isTileFree(tid)) {
        const tile = game.getTile(tid);
        const meta = SYMBOL_MAP[tile.symbol];
        return {
          tile,
          tileId: tile.id,
          symbol: tile.symbol,
          reason: 'solution_step',
          willClear: false,
          matchCountInDock: dockCounts.get(tile.symbol) || 0,
          text: `建议先揭「${meta?.name || tile.symbol}」，沿可解星轨打开下层空间`,
        };
      }
    }
  }

  // 6) 优先选取同徽成对露面且揭压最多下层牌的高层星牌
  const multiFree = [];
  for (const [, list] of freeBySymbol.entries()) {
    if (list.length >= 2) multiFree.push(...list);
  }
  const tile = pickBest(multiFree.length > 0 ? multiFree : freeTiles);
  const meta = SYMBOL_MAP[tile.symbol];
  return {
    tile,
    tileId: tile.id,
    symbol: tile.symbol,
    reason: 'unlock_layer',
    willClear: false,
    matchCountInDock: dockCounts.get(tile.symbol) || 0,
    text: `揭开高层「${meta?.name || tile.symbol}」，释放下方压住的星牌`,
  };
}

export class TileZenGame {
  constructor() {
    this.stage = 'warmup';
    this.stageConfig = STAGES.warmup;
    this.mode = 'standard';
    this.dailyKey = null;
    this.seed = '';
    this.rng = createRng('tile-zen-init');

    this.tiles = [];
    this.tileById = new Map();
    this.bounds = getBlueprintBounds(STAGES.warmup.slots);

    this.dock = [];
    this.shelfStacks = [[], [], []];
    this.solutionOrder = [];
    this.peakSolutionDock = 0;

    this.undoLeft = INITIAL_POWERS.undo;
    this.popOutLeft = INITIAL_POWERS.popOut;
    this.shuffleLeft = INITIAL_POWERS.shuffle;
    this.undoStack = [];

    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.triadsCleared = 0;
    this.totalTriads = 0;
    this.moves = 0;
    this.movesSinceLastMatch = 0;
    this.lastMatchAt = null;
    this.hintsUsed = 0;
    this.wasShuffled = false;
    this.status = 'ready';
  }

  /**
   * 初始化并生成一局 100% 保证可解的新牌局
   */
  start(options = {}) {
    const mode = options.mode === 'daily' ? 'daily' : 'standard';
    const stageKey =
      mode === 'daily'
        ? DAILY_STAGE
        : STAGES[options.stage]
          ? options.stage
          : 'warmup';

    const stageCfg = STAGES[stageKey];
    const slots = options.customSlots || stageCfg.slots;

    const dailyKey = mode === 'daily' ? getDailyKey(options.date || new Date()) : null;
    const seed =
      options.seed !== undefined && options.seed !== null
        ? String(options.seed)
        : mode === 'daily'
          ? dailyKey
          : `${stageKey}-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;

    this.stage = stageKey;
    this.stageConfig = stageCfg;
    this.mode = mode;
    this.dailyKey = dailyKey;
    this.seed = seed;
    this.rng = createRng(seed);

    const symbolIds =
      options.customSymbols ||
      SYMBOLS.slice(0, stageCfg.symbolCount).map((s) => s.id);

    const generated = generateSolvableLayout(
      slots,
      symbolIds,
      this.rng,
      options.genOptions || stageCfg.genOptions
    );

    this.tiles = slots.map((slot) => ({
      id: slot.id,
      gx: slot.gx,
      gy: slot.gy,
      layer: slot.layer,
      symbol: generated.assignments.get(slot.id),
      location: 'board',
      shelfSlot: -1,
    }));
    this.tileById = new Map(this.tiles.map((t) => [t.id, t]));
    this.bounds = getBlueprintBounds(slots);

    this.dock = [];
    this.shelfStacks = [[], [], []];
    this.solutionOrder = generated.solutionOrder;
    this.peakSolutionDock = generated.peakDock;

    this.undoLeft = INITIAL_POWERS.undo;
    this.popOutLeft = INITIAL_POWERS.popOut;
    this.shuffleLeft = INITIAL_POWERS.shuffle;
    this.undoStack = [];

    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.triadsCleared = 0;
    this.totalTriads = this.tiles.length / 3;
    this.moves = 0;
    this.movesSinceLastMatch = 0;
    this.lastMatchAt = null;
    this.hintsUsed = 0;
    this.wasShuffled = false;
    this.status = 'ready';

    return this.getSnapshot();
  }

  getTile(id) {
    return this.tileById.get(id) || null;
  }

  getBoardTiles() {
    return this.tiles.filter((t) => t.location === 'board');
  }

  getDockTiles() {
    return this.dock.map((id) => this.tileById.get(id)).filter(Boolean);
  }

  getShelfTiles() {
    const out = [];
    for (let slotIdx = 0; slotIdx < SHELF_SLOTS; slotIdx += 1) {
      const stack = this.shelfStacks[slotIdx];
      for (let depth = 0; depth < stack.length; depth += 1) {
        const tile = this.tileById.get(stack[depth]);
        if (tile) {
          out.push({
            tile,
            shelfSlot: slotIdx,
            depth,
            isTop: depth === stack.length - 1,
          });
        }
      }
    }
    return out;
  }

  getRemainingCount() {
    let count = 0;
    for (const t of this.tiles) {
      if (t.location !== 'cleared') count += 1;
    }
    return count;
  }

  /**
   * 判定某张牌当前是否处于自由可点击状态
   */
  isTileFree(id) {
    const tile = typeof id === 'string' ? this.tileById.get(id) : id;
    if (!tile) return false;

    if (tile.location === 'shelf') {
      const stack = this.shelfStacks[tile.shelfSlot];
      return Boolean(stack && stack.length > 0 && stack[stack.length - 1] === tile.id);
    }

    if (tile.location !== 'board') return false;

    for (const other of this.tiles) {
      if (
        other.location === 'board' &&
        other.layer > tile.layer &&
        tilesOverlap(tile, other)
      ) {
        return false;
      }
    }
    return true;
  }

  /**
   * 返回当前压在某张盘面牌之上的所有上层牌
   */
  getBlockers(id) {
    const tile = typeof id === 'string' ? this.tileById.get(id) : id;
    if (!tile || tile.location !== 'board') return [];
    const blockers = [];
    for (const other of this.tiles) {
      if (
        other.location === 'board' &&
        other.layer > tile.layer &&
        tilesOverlap(tile, other)
      ) {
        blockers.push(other);
      }
    }
    return blockers;
  }

  /**
   * 计算该牌正下方直接压着多少张盘面牌（用于智算提示优先级评估）
   */
  getCoveredCount(id) {
    const tile = typeof id === 'string' ? this.tileById.get(id) : id;
    if (!tile || tile.location !== 'board') return 0;
    let covered = 0;
    for (const other of this.tiles) {
      if (
        other.location === 'board' &&
        other.layer < tile.layer &&
        tilesOverlap(tile, other)
      ) {
        covered += 1;
      }
    }
    return covered;
  }

  /**
   * 获取当前盘面与暂存架上所有可点选的自由牌
   */
  getFreeTiles() {
    const free = [];
    for (const t of this.tiles) {
      if ((t.location === 'board' || t.location === 'shelf') && this.isTileFree(t)) {
        free.push(t);
      }
    }
    return free;
  }

  /**
   * 点选一张自由星牌送入 7 槽暂存区（自动归类并触发三连消除）
   * @param {string} id
   * @param {number|null} [nowMs] 可选时间戳（毫秒）用于连消速度加分
   */
  pickTile(id, nowMs = null) {
    if (this.status !== 'ready' && this.status !== 'playing') {
      return { ok: false, reason: 'game_not_active', status: this.status };
    }
    if (this.dock.length >= DOCK_CAPACITY) {
      return { ok: false, reason: 'dock_full' };
    }

    const tile = this.tileById.get(id);
    if (!tile) {
      return { ok: false, reason: 'tile_not_found' };
    }
    if (!this.isTileFree(tile)) {
      return { ok: false, reason: 'tile_blocked', blockers: this.getBlockers(tile) };
    }

    if (this.status === 'ready') {
      this.status = 'playing';
    }

    const fromLocation = tile.location;
    const prevShelfSlot = tile.shelfSlot;

    if (fromLocation === 'shelf') {
      const stack = this.shelfStacks[prevShelfSlot];
      if (stack && stack[stack.length - 1] === tile.id) {
        stack.pop();
      }
    }

    tile.location = 'dock';
    tile.shelfSlot = -1;
    this.moves += 1;

    // 自动归类：紧邻同星徽最后一张插入
    let insertIndex = this.dock.length;
    for (let i = this.dock.length - 1; i >= 0; i -= 1) {
      const existing = this.tileById.get(this.dock[i]);
      if (existing && existing.symbol === tile.symbol) {
        insertIndex = i + 1;
        break;
      }
    }
    this.dock.splice(insertIndex, 0, tile.id);

    // 检查是否凑齐三连消除
    const matchingIds = this.dock.filter((tid) => {
      const t = this.tileById.get(tid);
      return t && t.symbol === tile.symbol;
    });

    if (matchingIds.length >= 3) {
      const matchedIds = matchingIds.slice(0, 3);
      const matchedSet = new Set(matchedIds);
      const matchedTiles = matchedIds.map((tid) => this.tileById.get(tid));

      this.dock = this.dock.filter((tid) => !matchedSet.has(tid));
      for (const mt of matchedTiles) {
        mt.location = 'cleared';
        mt.shelfSlot = -1;
      }
      // 已三连消除的牌移出撤回栈
      this.undoStack = this.undoStack.filter((entry) => !matchedSet.has(entry.tileId));

      // 连消倍率与限时节奏加分
      let withinWindow = this.movesSinceLastMatch <= 3;
      let fastRatio = 0;
      if (typeof nowMs === 'number' && this.lastMatchAt !== null) {
        const delta = nowMs - this.lastMatchAt;
        withinWindow = delta <= COMBO_WINDOW_MS;
        fastRatio = Math.max(0, Math.min(1, 1 - delta / COMBO_WINDOW_MS));
      }

      if (this.triadsCleared === 0 || !withinWindow) {
        this.combo = 1;
      } else {
        this.combo += 1;
      }
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;

      const basePoints = 30 * this.combo;
      const speedBonus =
        this.combo > 1
          ? Math.round(15 * (this.combo - 1) * (fastRatio > 0 ? fastRatio : 0.5))
          : 0;
      const points = basePoints + speedBonus;

      this.score += points;
      this.triadsCleared += 1;
      this.movesSinceLastMatch = 0;
      if (typeof nowMs === 'number') this.lastMatchAt = nowMs;

      // 判定胜利清空
      let clearBonus = 0;
      if (this.getRemainingCount() === 0) {
        this.status = 'won';
        const unusedTools = this.undoLeft + this.popOutLeft + this.shuffleLeft;
        clearBonus = this.stageConfig.clearBonus + unusedTools * 25;
        this.score += clearBonus;
      }

      return {
        ok: true,
        action: 'match',
        tile,
        fromLocation,
        insertIndex,
        matchedTiles,
        matchedSymbol: tile.symbol,
        combo: this.combo,
        basePoints,
        speedBonus,
        points,
        clearBonus,
        won: this.status === 'won',
        dockCount: this.dock.length,
      };
    }

    // 未达成三连：压入撤回栈
    this.undoStack.push({
      tileId: tile.id,
      fromLocation,
      shelfSlot: prevShelfSlot,
    });
    this.movesSinceLastMatch += 1;

    // 7 槽满格判定：有免费救援道具进入 rescue，耗尽则失败
    if (this.dock.length >= DOCK_CAPACITY) {
      if (this.undoLeft > 0 || this.popOutLeft > 0) {
        this.status = 'rescue';
        return {
          ok: true,
          action: 'dock_full_rescue',
          tile,
          fromLocation,
          insertIndex,
          dockCount: this.dock.length,
        };
      }
      this.status = 'lost';
      return {
        ok: true,
        action: 'dock_full_lost',
        tile,
        fromLocation,
        insertIndex,
        dockCount: this.dock.length,
      };
    }

    return {
      ok: true,
      action: 'pick',
      tile,
      fromLocation,
      insertIndex,
      dockCount: this.dock.length,
    };
  }

  /**
   * 撤回最近一步仍在槽中的选牌，精准还原至其原层坐标或暂存架位（初始 3 次）
   */
  undo() {
    if (this.status !== 'playing' && this.status !== 'rescue') {
      return { ok: false, reason: 'game_not_active' };
    }
    if (this.undoLeft <= 0) {
      return { ok: false, reason: 'no_undo_left' };
    }

    while (this.undoStack.length > 0) {
      const entry = this.undoStack.pop();
      const dockIdx = this.dock.indexOf(entry.tileId);
      if (dockIdx === -1) continue;

      const tile = this.tileById.get(entry.tileId);
      if (!tile) continue;

      this.dock.splice(dockIdx, 1);

      if (entry.fromLocation === 'shelf' && entry.shelfSlot >= 0 && entry.shelfSlot < SHELF_SLOTS) {
        tile.location = 'shelf';
        tile.shelfSlot = entry.shelfSlot;
        this.shelfStacks[entry.shelfSlot].push(tile.id);
      } else {
        tile.location = 'board';
        tile.shelfSlot = -1;
      }

      this.undoLeft -= 1;
      if (this.status === 'rescue' && this.dock.length < DOCK_CAPACITY) {
        this.status = 'playing';
      }

      return {
        ok: true,
        action: 'undo',
        tile,
        fromLocation: entry.fromLocation,
        undoLeft: this.undoLeft,
      };
    }

    return { ok: false, reason: 'nothing_to_undo' };
  }

  /**
   * 移出暂存：将槽内最左侧最多 3 张星牌抬升至槽上方的 3 格暂存架，保持自由可点选（初始 2 次）
   */
  popOutThree() {
    if (this.status !== 'playing' && this.status !== 'rescue') {
      return { ok: false, reason: 'game_not_active' };
    }
    if (this.popOutLeft <= 0) {
      return { ok: false, reason: 'no_popout_left' };
    }
    if (this.dock.length === 0) {
      return { ok: false, reason: 'dock_empty' };
    }

    const count = Math.min(SHELF_SLOTS, this.dock.length);
    const poppedIds = this.dock.splice(0, count);
    const poppedSet = new Set(poppedIds);
    const poppedTiles = [];

    // 优先放入当前空暂存槽；若已有牌则均匀叠放到最矮槽位
    const usedSlotsThisTurn = new Set();
    for (const tid of poppedIds) {
      const tile = this.tileById.get(tid);
      if (!tile) continue;

      let targetSlot = -1;
      let minLen = Infinity;
      for (let s = 0; s < SHELF_SLOTS; s += 1) {
        if (usedSlotsThisTurn.has(s)) continue;
        const len = this.shelfStacks[s].length;
        if (len < minLen) {
          minLen = len;
          targetSlot = s;
        }
      }
      if (targetSlot === -1) targetSlot = 0;
      usedSlotsThisTurn.add(targetSlot);

      tile.location = 'shelf';
      tile.shelfSlot = targetSlot;
      this.shelfStacks[targetSlot].push(tile.id);
      poppedTiles.push(tile);
    }

    this.undoStack = this.undoStack.filter((entry) => !poppedSet.has(entry.tileId));
    this.popOutLeft -= 1;

    if (this.status === 'rescue' && this.dock.length < DOCK_CAPACITY) {
      this.status = 'playing';
    }

    return {
      ok: true,
      action: 'popout',
      poppedTiles,
      popOutLeft: this.popOutLeft,
    };
  }

  /**
   * 牌面洗牌：保留三维层级结构，将盘面剩余星牌的星徽无损重排（初始 2 次）
   */
  shuffleBoard() {
    if (this.status !== 'ready' && this.status !== 'playing' && this.status !== 'rescue') {
      return { ok: false, reason: 'game_not_active' };
    }
    if (this.shuffleLeft <= 0) {
      return { ok: false, reason: 'no_shuffle_left' };
    }

    const boardTiles = this.getBoardTiles();
    if (boardTiles.length < 2) {
      return { ok: false, reason: 'not_enough_tiles' };
    }

    const originalSymbols = boardTiles.map((t) => t.symbol);
    const shuffled = [...originalSymbols];
    shuffleInPlace(shuffled, this.rng);

    // 若盘面存在至少 2 种不同星徽但洗牌碰巧未变，强制交换一组不同星徽确保可见变化
    const distinctCount = new Set(originalSymbols).size;
    if (distinctCount >= 2 && shuffled.every((s, idx) => s === originalSymbols[idx])) {
      const swapIdx = shuffled.findIndex((s) => s !== shuffled[0]);
      if (swapIdx > 0) {
        const tmp = shuffled[0];
        shuffled[0] = shuffled[swapIdx];
        shuffled[swapIdx] = tmp;
      }
    }

    for (let i = 0; i < boardTiles.length; i += 1) {
      boardTiles[i].symbol = shuffled[i];
    }

    this.wasShuffled = true;
    this.shuffleLeft -= 1;

    return {
      ok: true,
      action: 'shuffle',
      shuffledCount: boardTiles.length,
      shuffleLeft: this.shuffleLeft,
    };
  }

  /**
   * 槽满救援状态下主动结束本局结算
   */
  forfeitRescue() {
    if (this.status !== 'rescue') return false;
    this.status = 'lost';
    return true;
  }

  /**
   * 无限免费智算提示
   */
  findSmartTile() {
    const hint = findSmartTile(this);
    if (hint) this.hintsUsed += 1;
    return hint;
  }

  getSnapshot() {
    return {
      stage: this.stage,
      mode: this.mode,
      dailyKey: this.dailyKey,
      status: this.status,
      score: this.score,
      combo: this.combo,
      maxCombo: this.maxCombo,
      triadsCleared: this.triadsCleared,
      totalTriads: this.totalTriads,
      remainingCount: this.getRemainingCount(),
      totalTiles: this.tiles.length,
      dockCount: this.dock.length,
      undoLeft: this.undoLeft,
      popOutLeft: this.popOutLeft,
      shuffleLeft: this.shuffleLeft,
      moves: this.moves,
    };
  }
}
