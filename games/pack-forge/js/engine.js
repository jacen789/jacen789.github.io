// Pure, Node-importable game engine for Pack Forge (星舱乱斗).
// Handles 8x6 spatial grid, polyomino rotation, star adjacency synergies,
// 12 adjacent synthesis recipes, stamina telemetry, wish-weighted shop,
// and deterministic tick-based auto-battle simulation.

import {
  BASE_STAMINA_REGEN,
  BATTLE_TICK_DT,
  BENCH_SIZE,
  COMMANDERS,
  COMMANDER_MAP,
  FATIGUE_START_TIME,
  GRID_COLS,
  GRID_ROWS,
  ITEMS,
  MAX_BATTLE_TIME,
  MAX_LIVES,
  MAX_STAMINA,
  RECIPES,
  RECIPE_MAP,
  REROLL_COST,
  RIVALS,
  SELL_RATIO,
  SHOP_POOL_ITEMS,
  SHOP_SIZE,
  START_STAMINA,
  VICTORY_WINS,
} from './data.js';

export function hashSeed(input) {
  const str = String(input ?? 'pack-forge');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 0x9e3779b9;
}

export function createRng(seed) {
  let state = typeof seed === 'number' ? (seed >>> 0) || 1 : hashSeed(seed);
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDailyKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function resolveItemDef(itemOrId) {
  if (!itemOrId) return null;
  if (typeof itemOrId === 'string') return ITEMS[itemOrId] || null;
  if (itemOrId.itemId && ITEMS[itemOrId.itemId]) return ITEMS[itemOrId.itemId];
  return itemOrId;
}

export function normalizeRotation(rot = 0) {
  return ((Math.floor(rot) % 4) + 4) % 4;
}

// Rotate both occupied cells and star offsets 90 deg CW per step, keeping relative offsets exact.
export function getRotatedShape(itemOrId, rotation = 0) {
  const def = resolveItemDef(itemOrId);
  if (!def) {
    return { cells: [[0, 0]], stars: [], width: 1, height: 1 };
  }
  const steps = normalizeRotation(rotation);
  const rotatePoint = (x, y) => {
    let rx = x;
    let ry = y;
    for (let i = 0; i < steps; i += 1) {
      const nextX = -ry;
      const nextY = rx;
      rx = nextX;
      ry = nextY;
    }
    return [rx, ry];
  };

  const rawCells = def.cells.map(([cx, cy]) => rotatePoint(cx, cy));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [cx, cy] of rawCells) {
    if (cx < minX) minX = cx;
    if (cy < minY) minY = cy;
    if (cx > maxX) maxX = cx;
    if (cy > maxY) maxY = cy;
  }

  const cells = rawCells.map(([cx, cy]) => [cx - minX, cy - minY]);
  const stars = (def.stars || []).map((star) => {
    const [sx, sy] = rotatePoint(star.dx, star.dy);
    return {
      ...star,
      dx: sx - minX,
      dy: sy - minY,
    };
  });

  return {
    cells,
    stars,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

export function getItemFootprint(itemOrId, x, y, rotation = 0) {
  const shape = getRotatedShape(itemOrId, rotation);
  return shape.cells.map(([dx, dy]) => ({ x: x + dx, y: y + dy }));
}

export function getItemStarCells(itemOrId, x, y, rotation = 0) {
  const shape = getRotatedShape(itemOrId, rotation);
  return shape.stars.map((star) => ({
    x: x + star.dx,
    y: y + star.dy,
    star,
  }));
}

// Initial 5x4 unlocked center inside 8x6 grid (cols 1..5, rows 1..4 = 20 cells)
export function createInitialUnlockedGrid() {
  const grid = [];
  for (let y = 0; y < GRID_ROWS; y += 1) {
    const row = [];
    for (let x = 0; x < GRID_COLS; x += 1) {
      row.push(x >= 1 && x <= 5 && y >= 1 && y <= 4);
    }
    grid.push(row);
  }
  return grid;
}

export function createFullUnlockedGrid() {
  return Array.from({ length: GRID_ROWS }, () => Array(GRID_COLS).fill(true));
}

export function countUnlockedCells(unlocked) {
  let count = 0;
  for (let y = 0; y < GRID_ROWS; y += 1) {
    for (let x = 0; x < GRID_COLS; x += 1) {
      if (unlocked[y]?.[x]) count += 1;
    }
  }
  return count;
}

export function inBounds(x, y) {
  return x >= 0 && x < GRID_COLS && y >= 0 && y < GRID_ROWS;
}

export function canApplyBag(unlocked, itemOrId, x, y, rotation = 0) {
  const def = resolveItemDef(itemOrId);
  if (!def || def.category !== 'bag') {
    return { valid: false, reason: 'not_a_bag', newCells: [] };
  }
  const footprint = getItemFootprint(def, x, y, rotation);
  for (const c of footprint) {
    if (!inBounds(c.x, c.y)) {
      return { valid: false, reason: 'out_of_bounds', newCells: [] };
    }
  }
  const newCells = footprint.filter((c) => !unlocked[c.y][c.x]);
  if (newCells.length === 0) {
    return { valid: false, reason: 'no_locked_cells', newCells: [] };
  }

  // Must connect to existing unlocked region (overlap or orthogonal neighbor)
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  let touchesUnlocked = false;
  for (const c of footprint) {
    if (unlocked[c.y][c.x]) {
      touchesUnlocked = true;
      break;
    }
    for (const [dx, dy] of dirs) {
      const nx = c.x + dx;
      const ny = c.y + dy;
      if (inBounds(nx, ny) && unlocked[ny][nx]) {
        touchesUnlocked = true;
        break;
      }
    }
    if (touchesUnlocked) break;
  }

  if (!touchesUnlocked) {
    return { valid: false, reason: 'disconnected', newCells: [] };
  }

  return { valid: true, reason: 'ok', newCells };
}

export function canPlaceItem(unlocked, items, itemOrId, x, y, rotation = 0, ignoreInstanceId = null) {
  const def = resolveItemDef(itemOrId);
  if (!def) return { valid: false, reason: 'unknown_item', collidingIds: [] };
  if (def.category === 'bag') {
    const bagCheck = canApplyBag(unlocked, def, x, y, rotation);
    return {
      valid: bagCheck.valid,
      reason: bagCheck.reason,
      newCells: bagCheck.newCells,
      collidingIds: [],
    };
  }

  const footprint = getItemFootprint(def, x, y, rotation);
  for (const c of footprint) {
    if (!inBounds(c.x, c.y)) {
      return { valid: false, reason: 'out_of_bounds', collidingIds: [] };
    }
    if (!unlocked[c.y]?.[c.x]) {
      return { valid: false, reason: 'locked_cell', collidingIds: [] };
    }
  }

  const occupied = new Map();
  for (const placed of items) {
    if (ignoreInstanceId && placed.instanceId === ignoreInstanceId) continue;
    const pCells = getItemFootprint(placed.itemId, placed.x, placed.y, placed.rotation);
    for (const c of pCells) {
      occupied.set(`${c.x},${c.y}`, placed.instanceId);
    }
  }

  const collidingSet = new Set();
  for (const c of footprint) {
    const occId = occupied.get(`${c.x},${c.y}`);
    if (occId) collidingSet.add(occId);
  }
  const collidingIds = [...collidingSet];

  if (collidingIds.length > 0) {
    return { valid: false, reason: 'collision', collidingIds };
  }
  return { valid: true, reason: 'ok', collidingIds: [] };
}

export function findFirstValidPlacement(unlocked, items, itemOrId, preferredCells = [], ignoreInstanceId = null) {
  const def = resolveItemDef(itemOrId);
  if (!def || def.category === 'bag') return null;

  // Try preferred cells first across all rotations
  for (const pref of preferredCells) {
    for (let rot = 0; rot < 4; rot += 1) {
      const check = canPlaceItem(unlocked, items, def, pref.x, pref.y, rot, ignoreInstanceId);
      if (check.valid) return { x: pref.x, y: pref.y, rotation: rot };
    }
  }

  // Fallback scan entire grid
  for (let rot = 0; rot < 4; rot += 1) {
    for (let y = 0; y < GRID_ROWS; y += 1) {
      for (let x = 0; x < GRID_COLS; x += 1) {
        const check = canPlaceItem(unlocked, items, def, x, y, rot, ignoreInstanceId);
        if (check.valid) return { x, y, rotation: rot };
      }
    }
  }
  return null;
}

export function getSellValue(itemOrId) {
  const def = resolveItemDef(itemOrId);
  if (!def) return 1;
  return Math.max(1, Math.round(def.cost * SELL_RATIO));
}

function itemMatchesTags(def, targetTags) {
  if (!def || !targetTags || targetTags.length === 0) return false;
  if (targetTags.includes('any')) return true;
  const tags = def.tags || [];
  return targetTags.some((t) => tags.includes(t) || def.category === t);
}

const NEUTRAL_COMMANDER = {
  id: 'neutral',
  critBonus: 0,
  staminaRegenBonus: 0,
  blockMult: 1,
  statusRateMult: 1,
  startEnemyBurn: 0,
};

// Compute full star synergies & effective module stats for a board build.
// previewCandidate: optional { instanceId: '__preview__', itemId, x, y, rotation, ignoreInstanceId }
export function computeBuildStats(items, commanderId = 'volt_striker', previewCandidate = null) {
  const commander = commanderId === null ? NEUTRAL_COMMANDER : (COMMANDER_MAP[commanderId] || COMMANDERS[0]);
  const activeItems = [];

  for (const item of items) {
    if (previewCandidate && previewCandidate.ignoreInstanceId === item.instanceId) continue;
    activeItems.push(item);
  }
  if (previewCandidate && previewCandidate.itemId && resolveItemDef(previewCandidate.itemId)?.category !== 'bag') {
    activeItems.push({
      instanceId: previewCandidate.instanceId || '__preview__',
      itemId: previewCandidate.itemId,
      x: previewCandidate.x,
      y: previewCandidate.y,
      rotation: normalizeRotation(previewCandidate.rotation || 0),
      isPreview: true,
    });
  }

  // Cell lookup map: "x,y" -> placed item
  const cellToItem = new Map();
  const itemCenters = new Map();
  for (const item of activeItems) {
    const footprint = getItemFootprint(item.itemId, item.x, item.y, item.rotation);
    let sumX = 0;
    let sumY = 0;
    for (const c of footprint) {
      cellToItem.set(`${c.x},${c.y}`, item);
      sumX += c.x;
      sumY += c.y;
    }
    itemCenters.set(item.instanceId, {
      cx: sumX / footprint.length,
      cy: sumY / footprint.length,
    });
  }

  // Initialize base stats per item
  const itemStats = {};
  for (const item of activeItems) {
    const def = resolveItemDef(item.itemId);
    if (!def) continue;
    itemStats[item.instanceId] = {
      instanceId: item.instanceId,
      itemId: def.id,
      name: def.name,
      category: def.category,
      damage: def.damage || 0,
      block: def.block || 0,
      heal: def.heal || 0,
      burn: def.burn || 0,
      frost: def.frost || 0,
      poison: def.poison || 0,
      thorns: def.thorns || 0,
      regen: def.regen || 0,
      cleanse: def.cleanse || 0,
      hits: def.hits || 1,
      cd: def.cd || 0,
      effectiveCd: def.cd || 0,
      speedBonus: 0,
      speedMult: 1,
      critChance: (def.critChance || 0) + (def.damage > 0 ? commander.critBonus || 0 : 0),
      armorPierce: def.armorPierce || 0,
      lifesteal: def.lifesteal || 0,
      critHeal: def.critHeal || 0,
      staminaCost: def.staminaCost || 0,
      staminaRegen: def.staminaRegen || 0,
      startStamina: def.startStamina || 0,
      chainCrit: Boolean(def.chainCrit),
      thermalShock: Boolean(def.thermalShock),
      infernoPulse: Boolean(def.infernoPulse),
      litStars: 0,
      totalStars: (def.stars || []).length,
      receivedBonuses: [],
      givenBonuses: [],
      isPreview: Boolean(item.isPreview),
    };
  }

  const starStates = [];
  const links = [];

  for (const source of activeItems) {
    const sourceDef = resolveItemDef(source.itemId);
    if (!sourceDef || !sourceDef.stars || sourceDef.stars.length === 0) continue;

    const projected = getItemStarCells(sourceDef, source.x, source.y, source.rotation);
    const appliedTargets = new Set(); // Prevent double-dipping one source onto same multi-cell target

    for (const proj of projected) {
      const target = inBounds(proj.x, proj.y) ? cellToItem.get(`${proj.x},${proj.y}`) : null;
      const targetDef = target ? resolveItemDef(target.itemId) : null;
      const validMatch =
        target &&
        target.instanceId !== source.instanceId &&
        itemMatchesTags(targetDef, proj.star.targetTags);

      const lit = Boolean(validMatch);
      starStates.push({
        sourceId: source.instanceId,
        targetId: lit ? target.instanceId : null,
        x: proj.x,
        y: proj.y,
        lit,
        mode: proj.star.mode,
        desc: proj.star.desc,
        color: sourceDef.accent || '#f6c76b',
        isPreview: Boolean(source.isPreview || target?.isPreview),
      });

      if (!lit) continue;

      const pairKey = `${source.instanceId}->${target.instanceId}`;
      if (appliedTargets.has(pairKey)) continue;
      appliedTargets.add(pairKey);

      const sourceStat = itemStats[source.instanceId];
      const targetStat = itemStats[target.instanceId];
      sourceStat.litStars += 1;

      const recipientStat = proj.star.mode === 'buff_self' ? sourceStat : targetStat;
      const bonus = proj.star.bonus || {};
      if (bonus.damage) recipientStat.damage += bonus.damage;
      if (bonus.block) recipientStat.block += bonus.block;
      if (bonus.heal) recipientStat.heal += bonus.heal;
      if (bonus.burn) recipientStat.burn += bonus.burn;
      if (bonus.frost) recipientStat.frost += bonus.frost;
      if (bonus.poison) recipientStat.poison += bonus.poison;
      if (bonus.thorns) recipientStat.thorns += bonus.thorns;
      if (bonus.speed) recipientStat.speedBonus += bonus.speed;
      if (bonus.critChance) recipientStat.critChance += bonus.critChance;
      if (bonus.lifesteal) recipientStat.lifesteal += bonus.lifesteal;

      const bonusText = formatBonusShort(bonus);
      if (proj.star.mode === 'buff_self') {
        sourceStat.receivedBonuses.push(`⭐ 来自 ${targetDef.name}: ${bonusText}`);
      } else {
        targetStat.receivedBonuses.push(`⭐ 来自 ${sourceDef.name}: ${bonusText}`);
        sourceStat.givenBonuses.push(`⭐ 强化 ${targetDef.name}: ${bonusText}`);
      }

      const fromCenter = itemCenters.get(source.instanceId);
      const toCenter = itemCenters.get(target.instanceId);
      links.push({
        fromId: source.instanceId,
        toId: target.instanceId,
        fromX: fromCenter.cx,
        fromY: fromCenter.cy,
        toX: toCenter.cx,
        toY: toCenter.cy,
        starX: proj.x,
        starY: proj.y,
        bonusText,
        color: sourceDef.accent || '#f6c76b',
        isPreview: Boolean(source.isPreview || target.isPreview),
      });
    }
  }

  let totalItemRegen = 0;
  let totalStartStamina = 0;

  for (const stat of Object.values(itemStats)) {
    stat.speedMult = Number((1 + Math.min(2.2, stat.speedBonus)).toFixed(3));
    stat.critChance = Math.min(0.95, Math.max(0, Number(stat.critChance.toFixed(3))));
    stat.lifesteal = Math.min(0.85, Math.max(0, Number(stat.lifesteal.toFixed(3))));
    if (stat.block > 0 && commander.blockMult && commander.blockMult !== 1) {
      stat.block = Math.round(stat.block * commander.blockMult);
    }
    if (stat.cd > 0) {
      stat.effectiveCd = Number(Math.max(0.4, stat.cd / stat.speedMult).toFixed(2));
    }
    totalItemRegen += stat.staminaRegen;
    totalStartStamina += stat.startStamina;
  }

  return {
    itemStats,
    starStates,
    links,
    totalItemRegen: Number(totalItemRegen.toFixed(2)),
    totalStartStamina: Number(totalStartStamina.toFixed(2)),
  };
}

export function formatBonusShort(bonus = {}) {
  const parts = [];
  if (bonus.damage) parts.push(`伤害+${bonus.damage}`);
  if (bonus.block) parts.push(`护盾+${bonus.block}`);
  if (bonus.heal) parts.push(`治疗+${bonus.heal}`);
  if (bonus.speed) parts.push(`冷却提速+${Math.round(bonus.speed * 100)}%`);
  if (bonus.critChance) parts.push(`暴击+${Math.round(bonus.critChance * 100)}%`);
  if (bonus.lifesteal) parts.push(`吸血+${Math.round(bonus.lifesteal * 100)}%`);
  if (bonus.burn) parts.push(`灼烧+${bonus.burn}`);
  if (bonus.poison) parts.push(`剧毒+${bonus.poison}`);
  if (bonus.thorns) parts.push(`荆棘+${bonus.thorns}`);
  return parts.join(' / ');
}

// Live Stamina Supply vs Demand Telemetry (Fixes Hidden Stamina Bankruptcy!)
export function computeStaminaTelemetry(items, commanderId = 'volt_striker', previewCandidate = null) {
  const commander = COMMANDER_MAP[commanderId] || COMMANDERS[0];
  const build = computeBuildStats(items, commanderId, previewCandidate);
  const baseRegen = Number((BASE_STAMINA_REGEN + (commander.staminaRegenBonus || 0)).toFixed(2));
  const itemRegen = build.totalItemRegen;
  const totalSupply = Number((baseRegen + itemRegen).toFixed(2));

  const consumers = [];
  let rawDemand = 0;
  for (const stat of Object.values(build.itemStats)) {
    if (stat.staminaCost > 0 && stat.effectiveCd > 0) {
      const rate = stat.staminaCost / stat.effectiveCd;
      rawDemand += rate;
      consumers.push({
        instanceId: stat.instanceId,
        itemId: stat.itemId,
        name: stat.name,
        rate: Number(rate.toFixed(2)),
        staminaCost: stat.staminaCost,
        effectiveCd: stat.effectiveCd,
      });
    }
  }
  consumers.sort((a, b) => b.rate - a.rate);

  const totalDemand = Number(rawDemand.toFixed(2));
  const netRate = Number((totalSupply - totalDemand).toFixed(2));
  const efficiency = totalDemand <= 0 ? 100 : Math.min(100, Math.round((totalSupply / totalDemand) * 100));

  let status = 'optimal';
  let label = '供能充沛';
  let warningText = `耐力富余 +${netRate.toFixed(1)}/s，武器可满速循环。`;

  if (totalDemand > totalSupply * 1.01) {
    status = 'overload';
    label = '耐力过载';
    const top = consumers[0] ? `（主耗：${consumers[0].name} ${consumers[0].rate}/s）` : '';
    warningText = `⚠ 耐力过载：武器将降频至 ${efficiency}%，建议补电池或减少重武器${top}`;
  } else if (totalDemand > totalSupply * 0.88 && totalDemand > 0) {
    status = 'tight';
    label = '接近满载';
    warningText = `耐力接近满载（余量 +${Math.max(0, netRate).toFixed(1)}/s），再加武器或提速前请备好电池。`;
  }

  return {
    baseRegen,
    itemRegen,
    totalSupply,
    totalDemand,
    netRate,
    efficiency,
    status,
    label,
    warningText,
    consumers,
  };
}

// Check if two placed grid items share an orthogonal edge
export function getAdjacentCellPair(itemA, itemB) {
  const cellsA = getItemFootprint(itemA.itemId, itemA.x, itemA.y, itemA.rotation);
  const cellsB = getItemFootprint(itemB.itemId, itemB.x, itemB.y, itemB.rotation);
  for (const a of cellsA) {
    for (const b of cellsB) {
      if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1) {
        return [a, b];
      }
    }
  }
  return null;
}

export function areItemsAdjacent(itemA, itemB) {
  return Boolean(getAdjacentCellPair(itemA, itemB));
}

// Detect all valid adjacent synthesis pairs on the grid (greedily preferring Tier-2 legendaries)
export function findSynthesisPairs(items, unlocked = null, previewCandidate = null) {
  const activeItems = [];
  for (const item of items) {
    if (previewCandidate && previewCandidate.ignoreInstanceId === item.instanceId) continue;
    activeItems.push(item);
  }
  if (previewCandidate && previewCandidate.itemId && resolveItemDef(previewCandidate.itemId)?.category !== 'bag') {
    activeItems.push({
      instanceId: previewCandidate.instanceId || '__preview__',
      itemId: previewCandidate.itemId,
      x: previewCandidate.x,
      y: previewCandidate.y,
      rotation: normalizeRotation(previewCandidate.rotation || 0),
      isPreview: true,
    });
  }

  const usedIds = new Set();
  const pairs = [];

  for (const recipe of RECIPES) {
    const [ing1, ing2] = recipe.ingredients;
    for (let i = 0; i < activeItems.length; i += 1) {
      const a = activeItems[i];
      if (usedIds.has(a.instanceId)) continue;
      if (a.itemId !== ing1 && a.itemId !== ing2) continue;

      const wantedOther = a.itemId === ing1 ? ing2 : ing1;
      for (let j = i + 1; j < activeItems.length; j += 1) {
        const b = activeItems[j];
        if (usedIds.has(b.instanceId)) continue;
        if (b.itemId !== wantedOther) continue;

        const touch = getAdjacentCellPair(a, b);
        if (!touch) continue;

        const resultDef = ITEMS[recipe.result];
        let placement = null;
        if (unlocked) {
          const remaining = activeItems.filter((it) => it.instanceId !== a.instanceId && it.instanceId !== b.instanceId);
          const cellsA = getItemFootprint(a.itemId, a.x, a.y, a.rotation);
          const cellsB = getItemFootprint(b.itemId, b.x, b.y, b.rotation);
          const preferred = [
            { x: a.x, y: a.y },
            { x: b.x, y: b.y },
            ...cellsA,
            ...cellsB,
            { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
          ];
          placement = findFirstValidPlacement(unlocked, remaining, resultDef, preferred);
        }

        usedIds.add(a.instanceId);
        usedIds.add(b.instanceId);
        pairs.push({
          recipe,
          itemA: a,
          itemB: b,
          resultDef,
          touchCells: touch,
          placement,
          isPreview: Boolean(a.isPreview || b.isPreview),
        });
        break;
      }
    }
  }

  return pairs;
}

// Recursively resolve missing shoppable base ingredients for a recipe (supports Tier-2 recipes!)
export function getMissingBaseIngredients(recipeId, ownedItemIds = []) {
  const recipe = RECIPE_MAP[recipeId];
  if (!recipe) return [];

  const pool = [...ownedItemIds];
  const takeOwned = (id) => {
    const idx = pool.indexOf(id);
    if (idx !== -1) {
      pool.splice(idx, 1);
      return true;
    }
    return false;
  };

  const missing = [];
  const collectMissing = (itemId) => {
    if (takeOwned(itemId)) return;
    const subRecipe = RECIPES.find((r) => r.result === itemId);
    if (subRecipe) {
      for (const subIng of subRecipe.ingredients) {
        collectMissing(subIng);
      }
    } else {
      missing.push(itemId);
    }
  };

  for (const ing of recipe.ingredients) {
    collectMissing(ing);
  }
  return missing;
}

export function getBlueprintStatuses(state) {
  const allOwned = [
    ...state.gridItems.map((i) => i.itemId),
    ...state.bench.filter(Boolean).map((i) => i.itemId),
  ];
  const readyPairs = findSynthesisPairs(state.gridItems, state.unlocked);
  const readyRecipeIds = new Set(readyPairs.map((p) => p.recipe.id));

  const statuses = RECIPES.map((recipe) => {
    const ownedCopy = [...allOwned];
    const hasFlags = recipe.ingredients.map((ing) => {
      const idx = ownedCopy.indexOf(ing);
      if (idx !== -1) {
        ownedCopy.splice(idx, 1);
        return true;
      }
      return false;
    });
    const ownedCount = hasFlags.filter(Boolean).length;
    const isReady = readyRecipeIds.has(recipe.id);
    const missingDirect = recipe.ingredients.filter((_, idx) => !hasFlags[idx]);
    const missingBase = getMissingBaseIngredients(recipe.id, allOwned);

    let status = 'locked';
    let sortRank = 3;
    let statusLabel = '未集齐';

    if (isReady) {
      status = 'ready';
      sortRank = 0;
      statusLabel = '✦ 相邻就绪 · 可锻造';
    } else if (ownedCount === 2) {
      status = 'owned_both';
      sortRank = 1;
      statusLabel = '⚡ 已集齐 · 紧邻即可合成';
    } else if (ownedCount === 1) {
      status = 'one_away';
      sortRank = 2;
      statusLabel = '★ 缺 1 件 — 商店可许愿!';
    }

    return {
      recipe,
      resultDef: ITEMS[recipe.result],
      ingredientDefs: recipe.ingredients.map((id) => ITEMS[id]),
      hasFlags,
      ownedCount,
      status,
      sortRank,
      statusLabel,
      missingDirect,
      missingBase,
      wished: state.wishedRecipeId === recipe.id,
    };
  });

  statuses.sort((a, b) => {
    if (a.wished !== b.wished) return a.wished ? -1 : 1;
    if (a.sortRank !== b.sortRank) return a.sortRank - b.sortRank;
    return b.recipe.tier - a.recipe.tier;
  });

  return statuses;
}

// Weighted shop item probabilities with Blueprint Wish boost
export function getShopWeights(state) {
  const unlockedCount = countUnlockedCells(state.unlocked);
  const gridFull = unlockedCount >= GRID_COLS * GRID_ROWS;
  const allOwned = [
    ...state.gridItems.map((i) => i.itemId),
    ...state.bench.filter(Boolean).map((i) => i.itemId),
  ];

  const wishedSet = new Set();
  if (state.wishedRecipeId) {
    const missingBase = getMissingBaseIngredients(state.wishedRecipeId, allOwned);
    if (missingBase.length > 0) {
      for (const id of missingBase) wishedSet.add(id);
    } else {
      // If already owned both, still slightly favor the base ingredients for duplicates
      const rec = RECIPE_MAP[state.wishedRecipeId];
      if (rec) {
        for (const id of getMissingBaseIngredients(rec.id, [])) wishedSet.add(id);
      }
    }
  }

  const rarityWeight = {
    common: 10,
    rare: state.round <= 1 ? 5.5 : 8.5,
    epic: state.round <= 2 ? 2.5 : 6.5,
  };

  const entries = [];
  for (const item of SHOP_POOL_ITEMS) {
    if (item.category === 'bag' && gridFull) continue;
    if (item.minRound > state.round + 1) continue;

    let weight = rarityWeight[item.rarity] || 6;
    if (item.minRound > state.round) weight *= 0.45;
    if (item.category === 'bag') {
      weight = unlockedCount < 30 ? 7.5 : 4.2;
    }
    const isWishedMatch = wishedSet.has(item.id);
    if (isWishedMatch) {
      weight *= 4.8;
    }
    entries.push({ item, weight, isWishedMatch });
  }

  return entries;
}

function pickWeighted(entries, rng) {
  let total = 0;
  for (const e of entries) total += e.weight;
  if (total <= 0) return entries[0]?.item || SHOP_POOL_ITEMS[0];
  let roll = rng() * total;
  for (const e of entries) {
    roll -= e.weight;
    if (roll <= 0) return e.item;
  }
  return entries[entries.length - 1].item;
}

// =========================================================================
// Deterministic Auto-Battle Simulator (BattleSession)
// =========================================================================

function createFighterRuntime(side, config) {
  const commander = config.commanderId
    ? (COMMANDER_MAP[config.commanderId] || NEUTRAL_COMMANDER)
    : NEUTRAL_COMMANDER;
  const build = computeBuildStats(config.items || [], config.commanderId ? commander.id : null);
  const baseRegen = BASE_STAMINA_REGEN + (config.staminaRegenBonus ?? commander.staminaRegenBonus ?? 0);
  const staminaRegen = Number((baseRegen + build.totalItemRegen).toFixed(2));
  const maxHp = Math.max(20, Math.round(config.maxHp || 60));

  const modules = (config.items || [])
    .map((inst, idx) => {
      const stat = build.itemStats[inst.instanceId];
      if (!stat) return null;
      return {
        ...stat,
        order: idx,
        timer: 0,
        starved: false,
        stats: {
          instanceId: inst.instanceId,
          itemId: stat.itemId,
          name: stat.name,
          category: stat.category,
          damage: 0,
          block: 0,
          heal: 0,
          statusApplied: 0,
          triggers: 0,
          crits: 0,
          starvedSec: 0,
        },
      };
    })
    .filter(Boolean);

  return {
    side,
    name: config.name || (side === 'player' ? '指挥舰' : '敌舰'),
    title: config.title || '',
    hp: maxHp,
    maxHp,
    block: 0,
    stamina: Math.min(MAX_STAMINA, START_STAMINA + build.totalStartStamina),
    maxStamina: MAX_STAMINA,
    staminaRegen,
    statusRateMult: config.statusRateMult ?? commander.statusRateMult ?? 1,
    startEnemyBurn: config.startEnemyBurn ?? commander.startEnemyBurn ?? 0,
    burn: 0,
    frost: 0,
    poison: 0,
    thorns: 0,
    regen: 0,
    burnTickAccum: 0,
    poisonTickAccum: 0,
    frostDecayAccum: 0,
    regenTickAccum: 0,
    poisonDecayToggle: false,
    modules,
    totalDamage: 0,
    totalBlock: 0,
    totalHeal: 0,
  };
}

export class BattleSession {
  constructor(playerConfig, rivalConfig, seed = 'battle') {
    this.rng = createRng(seed);
    this.time = 0;
    this.fatigueAccum = 0;
    this.finished = false;
    this.winner = null; // 'player' | 'rival'
    this.player = createFighterRuntime('player', playerConfig);
    this.rival = createFighterRuntime('rival', rivalConfig);

    // Apply start-of-battle passives (e.g. Cryo-Pyro Alchemist start burn)
    if (this.player.startEnemyBurn > 0) {
      this.rival.burn += this.player.startEnemyBurn;
    }
    if (this.rival.startEnemyBurn > 0) {
      this.player.burn += this.rival.startEnemyBurn;
    }
  }

  _dealDamage(attacker, defender, rawAmount, { ignoreBlock = false, armorPierce = 0, sourceModule = null } = {}) {
    const amount = Math.max(0, Math.round(rawAmount));
    if (amount <= 0) return { hpDamage: 0, blocked: 0, total: 0 };

    let blocked = 0;
    let hpDamage = amount;

    if (!ignoreBlock && defender.block > 0) {
      const blockable = Math.round(amount * (1 - Math.min(1, armorPierce)));
      const pierced = amount - blockable;
      blocked = Math.min(defender.block, blockable);
      defender.block -= blocked;
      hpDamage = pierced + (blockable - blocked);
    }

    const actualHpLoss = Math.min(defender.hp, hpDamage);
    defender.hp = Math.max(0, defender.hp - hpDamage);
    const totalDealt = actualHpLoss + blocked;

    if (attacker) attacker.totalDamage += totalDealt;
    if (sourceModule) sourceModule.stats.damage += totalDealt;

    return { hpDamage: actualHpLoss, blocked, total: totalDealt };
  }

  _healFighter(fighter, amount, sourceModule = null) {
    const val = Math.max(0, Math.round(amount));
    if (val <= 0 || fighter.hp <= 0) return 0;
    const before = fighter.hp;
    fighter.hp = Math.min(fighter.maxHp, fighter.hp + val);
    const actual = fighter.hp - before;
    fighter.totalHeal += actual;
    if (sourceModule) sourceModule.stats.heal += actual;
    return actual;
  }

  _checkEnd() {
    if (this.finished) return true;
    if (this.rival.hp <= 0 && this.player.hp <= 0) {
      // Simultaneous KO favors player (attacker advantage)
      this.finished = true;
      this.winner = 'player';
      return true;
    }
    if (this.rival.hp <= 0) {
      this.finished = true;
      this.winner = 'player';
      return true;
    }
    if (this.player.hp <= 0) {
      this.finished = true;
      this.winner = 'rival';
      return true;
    }
    if (this.time >= MAX_BATTLE_TIME) {
      this.finished = true;
      this.winner = this.player.hp >= this.rival.hp ? 'player' : 'rival';
      return true;
    }
    return false;
  }

  _triggerModule(actor, enemy, mod, events) {
    mod.stats.triggers += 1;

    // 1. Defensive / Block / Thorns / Heal / Cleanse effects
    if (mod.block > 0) {
      actor.block += mod.block;
      actor.totalBlock += mod.block;
      mod.stats.block += mod.block;
      events.push({
        type: 'block',
        side: actor.side,
        sourceId: mod.instanceId,
        itemId: mod.itemId,
        name: mod.name,
        value: mod.block,
      });
    }

    if (mod.thorns > 0) {
      actor.thorns += mod.thorns;
      mod.stats.statusApplied += mod.thorns;
    }

    if (mod.heal > 0) {
      const healed = this._healFighter(actor, mod.heal, mod);
      if (healed > 0) {
        events.push({
          type: 'heal',
          side: actor.side,
          sourceId: mod.instanceId,
          itemId: mod.itemId,
          name: mod.name,
          value: healed,
        });
      }
    }

    if (mod.regen > 0) {
      actor.regen += mod.regen;
      mod.stats.statusApplied += mod.regen;
    }

    if (mod.cleanse > 0) {
      if (actor.poison > 0) actor.poison = Math.max(0, actor.poison - mod.cleanse);
      else if (actor.burn > 0) actor.burn = Math.max(0, actor.burn - mod.cleanse);
    }

    // 2. Direct Attacks (supports multi-hit)
    if (mod.damage > 0) {
      const hits = mod.hits || 1;
      for (let h = 0; h < hits; h += 1) {
        if (enemy.hp <= 0) break;
        const isCrit = this.rng() < mod.critChance;
        if (isCrit) mod.stats.crits += 1;
        const raw = isCrit ? Math.round(mod.damage * 1.65) : mod.damage;
        const res = this._dealDamage(actor, enemy, raw, {
          armorPierce: mod.armorPierce,
          sourceModule: mod,
        });

        events.push({
          type: 'attack',
          side: actor.side,
          targetSide: enemy.side,
          sourceId: mod.instanceId,
          itemId: mod.itemId,
          name: mod.name,
          value: res.total,
          hpDamage: res.hpDamage,
          blocked: res.blocked,
          crit: isCrit,
          category: mod.category,
        });

        // Lifesteal + Crit Heal
        if (mod.lifesteal > 0 && res.hpDamage > 0) {
          const vampHeal = Math.max(1, Math.round(res.hpDamage * mod.lifesteal));
          const actual = this._healFighter(actor, vampHeal, mod);
          if (actual > 0) {
            events.push({
              type: 'heal',
              side: actor.side,
              sourceId: mod.instanceId,
              itemId: mod.itemId,
              name: mod.name,
              value: actual,
              lifesteal: true,
            });
          }
        }
        if (isCrit && mod.critHeal > 0) {
          const actual = this._healFighter(actor, mod.critHeal, mod);
          if (actual > 0) {
            events.push({
              type: 'heal',
              side: actor.side,
              sourceId: mod.instanceId,
              itemId: mod.itemId,
              name: mod.name,
              value: actual,
            });
          }
        }

        // Sky Thunder Lance: Chain Crit shock + team cooldown surge
        if (isCrit && mod.chainCrit && enemy.hp > 0) {
          const shock = this._dealDamage(actor, enemy, 7, { armorPierce: 0.5, sourceModule: mod });
          for (const allyMod of actor.modules) {
            if (allyMod.cd > 0 && allyMod.instanceId !== mod.instanceId) {
              allyMod.timer = Math.min(allyMod.cd, allyMod.timer + 0.25);
            }
          }
          events.push({
            type: 'special',
            kind: 'chain_crit',
            side: actor.side,
            targetSide: enemy.side,
            sourceId: mod.instanceId,
            value: shock.total,
            label: '⚡ 雷链',
          });
        }

        // Enemy Thorns Reflection
        if (enemy.thorns > 0 && actor.hp > 0) {
          const thornDmg = h === 0 ? enemy.thorns : Math.max(1, Math.floor(enemy.thorns * 0.5));
          const refl = this._dealDamage(enemy, actor, thornDmg, { ignoreBlock: false });
          events.push({
            type: 'thorns',
            side: enemy.side,
            targetSide: actor.side,
            value: refl.total,
          });
        }
      }
    }

    // 3. Status Inflictions (Burn / Frost / Poison)
    if (mod.burn > 0) {
      enemy.burn += mod.burn;
      mod.stats.statusApplied += mod.burn;
      events.push({ type: 'status', kind: 'burn', side: actor.side, targetSide: enemy.side, value: mod.burn, sourceId: mod.instanceId });
    }
    if (mod.frost > 0) {
      enemy.frost += mod.frost;
      mod.stats.statusApplied += mod.frost;
      events.push({ type: 'status', kind: 'frost', side: actor.side, targetSide: enemy.side, value: mod.frost, sourceId: mod.instanceId });
    }
    if (mod.poison > 0) {
      enemy.poison += mod.poison;
      mod.stats.statusApplied += mod.poison;
      events.push({ type: 'status', kind: 'poison', side: actor.side, targetSide: enemy.side, value: mod.poison, sourceId: mod.instanceId });
    }

    // 4. Legendary Special Triggers
    if (mod.thermalShock && enemy.hp > 0 && enemy.burn > 0 && enemy.frost > 0) {
      const stacks = Math.min(enemy.burn, enemy.frost);
      const burstDmg = Math.max(4, Math.round(stacks * 2.5));
      const res = this._dealDamage(actor, enemy, burstDmg, { armorPierce: 0.5, sourceModule: mod });
      events.push({
        type: 'special',
        kind: 'thermal_shock',
        side: actor.side,
        targetSide: enemy.side,
        sourceId: mod.instanceId,
        value: res.total,
        label: '❄🔥 温差爆破',
      });
    }

    if (mod.infernoPulse && enemy.hp > 0 && enemy.burn >= 8) {
      const extraBurn = Math.min(12, Math.floor(enemy.burn * 0.6));
      enemy.burn += extraBurn;
      const blast = Math.round(enemy.burn * 0.65);
      const res = this._dealDamage(actor, enemy, blast, { sourceModule: mod });
      mod.stats.statusApplied += extraBurn;
      events.push({
        type: 'special',
        kind: 'inferno_pulse',
        side: actor.side,
        targetSide: enemy.side,
        sourceId: mod.instanceId,
        value: res.total,
        label: '🔥 炼狱热爆',
      });
    }
  }

  _stepFighter(actor, enemy, dt, events) {
    // Regenerate stamina
    actor.stamina = Math.min(actor.maxStamina, actor.stamina + actor.staminaRegen * dt);

    // Frost slows cooldown charging (3% per stack, capped at 55%)
    const frostSlow = Math.min(0.55, actor.frost * 0.03);
    const chargeRate = 1 - frostSlow;

    for (const mod of actor.modules) {
      if (this.finished) return;
      if (mod.cd <= 0) continue;

      mod.timer += dt * mod.speedMult * chargeRate;
      if (mod.timer >= mod.cd) {
        if (mod.staminaCost > 0 && actor.stamina < mod.staminaCost) {
          // Stamina Starvation! Hold at ready and record lost time.
          mod.timer = mod.cd;
          mod.starved = true;
          mod.stats.starvedSec = Number((mod.stats.starvedSec + dt).toFixed(2));
          continue;
        }
        if (mod.staminaCost > 0) {
          actor.stamina = Math.max(0, actor.stamina - mod.staminaCost);
        }
        mod.starved = false;
        mod.timer -= mod.cd;
        this._triggerModule(actor, enemy, mod, events);
        if (this._checkEnd()) return;
      }
    }

    // Status ticks on `actor` (rate boosted if `enemy` is Cryo-Pyro Alchemist)
    const debuffPeriod = 1.0 / (enemy.statusRateMult || 1);

    if (actor.burn > 0) {
      actor.burnTickAccum += dt;
      if (actor.burnTickAccum >= debuffPeriod) {
        actor.burnTickAccum -= debuffPeriod;
        const dmg = actor.burn;
        const res = this._dealDamage(enemy, actor, dmg, { ignoreBlock: false });
        actor.burn = Math.max(0, actor.burn - 1);
        events.push({ type: 'burn_tick', targetSide: actor.side, value: res.total });
        if (this._checkEnd()) return;
      }
    }

    if (actor.poison > 0) {
      actor.poisonTickAccum += dt;
      if (actor.poisonTickAccum >= debuffPeriod) {
        actor.poisonTickAccum -= debuffPeriod;
        const dmg = actor.poison;
        const res = this._dealDamage(enemy, actor, dmg, { ignoreBlock: true });
        actor.poisonDecayToggle = !actor.poisonDecayToggle;
        if (actor.poisonDecayToggle) {
          actor.poison = Math.max(0, actor.poison - 1);
        }
        events.push({ type: 'poison_tick', targetSide: actor.side, value: res.total });
        if (this._checkEnd()) return;
      }
    }

    if (actor.frost > 0) {
      actor.frostDecayAccum += dt;
      if (actor.frostDecayAccum >= 1.6) {
        actor.frostDecayAccum -= 1.6;
        actor.frost = Math.max(0, actor.frost - 1);
      }
    }

    if (actor.regen > 0) {
      actor.regenTickAccum += dt;
      if (actor.regenTickAccum >= 1.0) {
        actor.regenTickAccum -= 1.0;
        const healed = this._healFighter(actor, actor.regen);
        if (healed > 0) {
          events.push({ type: 'heal', side: actor.side, value: healed, regen: true });
        }
      }
    }
  }

  step(dt = BATTLE_TICK_DT) {
    if (this.finished) return [];
    const events = [];
    this.time = Number((this.time + dt).toFixed(4));

    this._stepFighter(this.player, this.rival, dt, events);
    if (!this.finished) {
      this._stepFighter(this.rival, this.player, dt, events);
    }

    // Overheat Fatigue after 20s prevents infinite tank stalemates
    if (!this.finished && this.time >= FATIGUE_START_TIME) {
      this.fatigueAccum += dt;
      if (this.fatigueAccum >= 1.0) {
        this.fatigueAccum -= 1.0;
        const overtime = this.time - FATIGUE_START_TIME;
        const fatigueDmg = 4 + Math.floor(overtime * 1.8);
        // Overheat also scorches excessive regen stacks so tank mirrors end decisively
        this.player.regen = Math.floor(this.player.regen * 0.75);
        this.rival.regen = Math.floor(this.rival.regen * 0.75);
        this._dealDamage(null, this.player, fatigueDmg, { ignoreBlock: true });
        this._dealDamage(null, this.rival, fatigueDmg, { ignoreBlock: true });
        events.push({ type: 'fatigue', value: fatigueDmg });
      }
    }

    this._checkEnd();
    return events;
  }

  getBreakdown() {
    const elapsed = Math.max(0.1, this.time);
    return this.player.modules
      .map((m) => ({
        ...m.stats,
        dps: Number((m.stats.damage / elapsed).toFixed(1)),
        score: m.stats.damage + m.stats.block * 0.7 + m.stats.heal * 0.8 + m.stats.statusApplied * 1.2,
      }))
      .sort((a, b) => b.score - a.score);
  }

  getSummary() {
    const elapsed = Math.max(0.1, this.time);
    const breakdown = this.getBreakdown();
    return {
      winner: this.winner,
      victory: this.winner === 'player',
      duration: Number(this.time.toFixed(2)),
      playerHp: this.player.hp,
      playerMaxHp: this.player.maxHp,
      rivalHp: this.rival.hp,
      rivalMaxHp: this.rival.maxHp,
      totalDamage: this.player.totalDamage,
      totalBlock: this.player.totalBlock,
      totalHeal: this.player.totalHeal,
      dps: Number((this.player.totalDamage / elapsed).toFixed(1)),
      breakdown,
    };
  }

  resolveAll() {
    while (!this.finished) {
      this.step(BATTLE_TICK_DT);
    }
    return this.getSummary();
  }
}

export function simulateBattle(playerConfig, rivalConfig, seed = 'battle') {
  const session = new BattleSession(playerConfig, rivalConfig, seed);
  return session.resolveAll();
}

// =========================================================================
// Main Run Controller: PackForgeGame
// =========================================================================

export class PackForgeGame {
  constructor() {
    this.nextInstanceSeq = 1;
    this.state = null;
    this.rng = createRng('init');
    this.battle = null;
    this.startRun({ commanderId: 'volt_striker', mode: 'standard', seed: 'boot-1' });
  }

  _newInstanceId() {
    const id = `m_${this.nextInstanceSeq}`;
    this.nextInstanceSeq += 1;
    return id;
  }

  startRun({ commanderId = 'volt_striker', mode = 'standard', seed = null } = {}) {
    const commander = COMMANDER_MAP[commanderId] || COMMANDERS[0];
    const dailyKey = mode === 'daily' ? getDailyKey() : null;
    const effectiveSeed =
      seed ??
      (mode === 'daily'
        ? `pack-forge-daily-${dailyKey}`
        : `pack-forge-${Date.now()}-${Math.floor(Math.random() * 1e6)}`);

    this.rng = createRng(effectiveSeed);
    this.nextInstanceSeq = 1;
    this.battle = null;

    const unlocked = createInitialUnlockedGrid();
    const gridItems = commander.starterItems.map((entry) => ({
      instanceId: this._newInstanceId(),
      itemId: entry.itemId,
      x: entry.x,
      y: entry.y,
      rotation: normalizeRotation(entry.rotation || 0),
    }));

    this.state = {
      mode,
      dailyKey,
      seed: effectiveSeed,
      commanderId: commander.id,
      phase: 'shop', // 'shop' | 'battle' | 'battle_done' | 'victory_choice' | 'gameover'
      round: 1,
      wins: 0,
      lives: MAX_LIVES,
      maxLives: MAX_LIVES,
      gold: commander.startGold,
      endless: false,
      endlessStartRound: null,
      freeRerollAvailable: true,
      wishedRecipeId: null,
      unlocked,
      gridItems,
      bench: Array(BENCH_SIZE).fill(null),
      shop: Array(SHOP_SIZE).fill(null),
      forgedCount: 0,
      peakDps: 0,
      totalGoldEarned: commander.startGold,
      lastForged: [],
      lastBattleSummary: null,
      round3BonusClaimed: false,
      hasActedThisRun: false,
    };

    this.rollShop({ free: true, initial: true });
    return this.state;
  }

  getCommander() {
    return COMMANDER_MAP[this.state.commanderId] || COMMANDERS[0];
  }

  getPlayerMaxHp() {
    const cmd = this.getCommander();
    return cmd.startHp + (this.state.round - 1) * 10;
  }

  getRivalForRound(round = this.state.round) {
    // A loss still grants a shop round, but the same rival awaits a rematch.
    const stage = this.state.endless
      ? RIVALS.length + 1 + Math.max(0, round - this.state.endlessStartRound)
      : Math.max(1, Math.min(RIVALS.length, this.state.wins + 1 + (round - this.state.round)));
    if (stage <= RIVALS.length) {
      const tpl = RIVALS[stage - 1];
      return {
        ...tpl,
        round,
        maxHp: tpl.hp,
        items: tpl.items.map((it, i) => ({
          instanceId: `rival_${round}_${i}`,
          itemId: it.itemId,
          x: it.x,
          y: it.y,
          rotation: normalizeRotation(it.rotation || 0),
        })),
      };
    }

    const endlessTier = stage - RIVALS.length;
    const basePool = [RIVALS[7], RIVALS[8], RIVALS[9]];
    const tpl = basePool[(endlessTier - 1) % basePool.length];
    const scaledHp = Math.round(RIVALS[9].hp * (1 + endlessTier * 0.16));
    const items = tpl.items.map((it, i) => ({
      instanceId: `rival_${round}_${i}`,
      itemId: it.itemId,
      x: it.x,
      y: it.y,
      rotation: normalizeRotation(it.rotation || 0),
    }));

    // Add an extra forged module every 2 endless rounds if space permits
    const bonusForged = ['orbital_laser_swarm', 'gilded_piercer', 'crimson_reaper', 'corrosive_cannon'];
    const fullGrid = createFullUnlockedGrid();
    const extraCount = Math.min(3, Math.ceil(endlessTier / 2));
    for (let k = 0; k < extraCount; k += 1) {
      const extraId = bonusForged[(endlessTier + k) % bonusForged.length];
      const spot = findFirstValidPlacement(fullGrid, items, extraId);
      if (spot) {
        items.push({
          instanceId: `rival_${round}_extra_${k}`,
          itemId: extraId,
          x: spot.x,
          y: spot.y,
          rotation: spot.rotation,
        });
      }
    }

    return {
      round,
      name: `无尽星主 Mk.${endlessTier}`,
      enName: `ENDLESS OVERLORD MK.${endlessTier}`,
      title: `无尽星海 · 第 ${round} 轮霸主`,
      isBoss: true,
      maxHp: scaledHp,
      staminaRegenBonus: 1.2 + endlessTier * 0.25,
      items,
    };
  }

  setWishedRecipe(recipeId) {
    if (!recipeId || this.state.wishedRecipeId === recipeId) {
      this.state.wishedRecipeId = null;
    } else if (RECIPE_MAP[recipeId]) {
      this.state.wishedRecipeId = recipeId;
    }
    return this.state.wishedRecipeId;
  }

  toggleShopLock(slotIndex) {
    const slot = this.state.shop[slotIndex];
    if (!slot || slot.sold) return false;
    slot.locked = !slot.locked;
    return slot.locked;
  }

  rollShop({ free = false, initial = false } = {}) {
    if (!initial && !free) {
      if (this.state.freeRerollAvailable) {
        this.state.freeRerollAvailable = false;
      } else {
        if (this.state.gold < REROLL_COST) {
          return { ok: false, reason: 'insufficient_gold' };
        }
        this.state.gold -= REROLL_COST;
      }
      this.state.hasActedThisRun = true;
    }

    const weights = getShopWeights(this.state);
    const unlockedCount = countUnlockedCells(this.state.unlocked);
    const guaranteePouch =
      initial && unlockedCount < GRID_COLS * GRID_ROWS && [1, 2, 4, 6].includes(this.state.round);

    for (let i = 0; i < SHOP_SIZE; i += 1) {
      const prev = this.state.shop[i];
      if (prev && prev.locked && !prev.sold) {
        continue;
      }
      let picked;
      if (guaranteePouch && i === SHOP_SIZE - 1) {
        picked = this.rng() < 0.55 ? ITEMS.pouch_2x2 : ITEMS.pouch_1x3;
      } else {
        picked = pickWeighted(weights, this.rng);
      }
      const matchEntry = weights.find((w) => w.item.id === picked.id);
      this.state.shop[i] = {
        slotIndex: i,
        itemId: picked.id,
        cost: picked.cost,
        locked: false,
        sold: false,
        isWishedMatch: Boolean(matchEntry?.isWishedMatch),
      };
    }

    return { ok: true, shop: this.state.shop };
  }

  findEmptyBenchIndex() {
    return this.state.bench.findIndex((b) => b === null);
  }

  // Quick purchases use the same placement and payment checks as a manual drop.
  previewEquip(slotIndex) {
    const slot = this.state.shop[slotIndex];
    if (!slot || slot.sold) return null;
    if (ITEMS[slot.itemId].category !== 'bag') {
      const spot = findFirstValidPlacement(this.state.unlocked, this.state.gridItems, slot.itemId);
      if (spot) return { zone: 'grid', ...spot };
      const benchIndex = this.findEmptyBenchIndex();
      return benchIndex < 0 ? null : { zone: 'bench', benchIndex };
    }
    let best = null;
    let gain = 0;
    for (let rotation = 0; rotation < 2; rotation++) {
      for (let y = 0; y < GRID_ROWS; y++) {
        for (let x = 0; x < GRID_COLS; x++) {
          const check = canApplyBag(this.state.unlocked, slot.itemId, x, y, rotation);
          if (check.valid && check.newCells.length > gain) {
            best = { zone: 'grid', x, y, rotation };
            gain = check.newCells.length;
          }
        }
      }
    }
    return best && { ...best, gain };
  }

  equipShopSlot(slotIndex) {
    const slot = this.state.shop[slotIndex];
    if (!slot || slot.sold) return { ok: false, reason: 'empty_slot' };
    const target = this.previewEquip(slotIndex);
    if (target) return this.buyShopSlot(slotIndex, target);
    return { ok: false, reason: ITEMS[slot.itemId].category === 'bag' ? 'no_locked_cells' : 'bench_full' };
  }

  buyShopSlot(slotIndex, target = null) {
    if (this.state.phase !== 'shop') return { ok: false, reason: 'wrong_phase' };
    const slot = this.state.shop[slotIndex];
    if (!slot || slot.sold) return { ok: false, reason: 'empty_slot' };
    if (this.state.gold < slot.cost) return { ok: false, reason: 'insufficient_gold' };

    const def = ITEMS[slot.itemId];
    if (!def) return { ok: false, reason: 'unknown_item' };

    // Case 1: Direct bag pouch application on grid
    if (def.category === 'bag' && target && target.zone === 'grid') {
      const check = canApplyBag(this.state.unlocked, def, target.x, target.y, target.rotation || 0);
      if (!check.valid) return { ok: false, reason: check.reason };
      this.state.gold -= slot.cost;
      slot.sold = true;
      slot.locked = false;
      this.state.hasActedThisRun = true;
      for (const cell of check.newCells) {
        this.state.unlocked[cell.y][cell.x] = true;
      }
      return { ok: true, expandedCells: check.newCells.length, action: 'expand' };
    }

    // Case 2: Place directly onto specific grid cell
    if (def.category !== 'bag' && target && target.zone === 'grid') {
      const rot = normalizeRotation(target.rotation || 0);
      const check = canPlaceItem(this.state.unlocked, this.state.gridItems, def, target.x, target.y, rot);
      if (!check.valid) return { ok: false, reason: check.reason };
      const instance = {
        instanceId: this._newInstanceId(),
        itemId: def.id,
        x: target.x,
        y: target.y,
        rotation: rot,
      };
      this.state.gold -= slot.cost;
      slot.sold = true;
      slot.locked = false;
      this.state.hasActedThisRun = true;
      this.state.gridItems.push(instance);
      return { ok: true, instance, zone: 'grid', action: 'buy_grid' };
    }

    // Case 3: Place onto specific bench slot
    if (target && target.zone === 'bench') {
      const idx = target.benchIndex ?? this.findEmptyBenchIndex();
      if (idx < 0 || idx >= BENCH_SIZE || this.state.bench[idx] !== null) {
        return { ok: false, reason: 'bench_full' };
      }
      const instance = {
        instanceId: this._newInstanceId(),
        itemId: def.id,
        rotation: normalizeRotation(target.rotation || 0),
      };
      this.state.gold -= slot.cost;
      slot.sold = true;
      slot.locked = false;
      this.state.hasActedThisRun = true;
      this.state.bench[idx] = instance;
      return { ok: true, instance, zone: 'bench', benchIndex: idx, action: 'buy_bench' };
    }

    // Case 4: Auto-buy (for bags go to bench; for modules try grid first, then bench)
    if (def.category !== 'bag') {
      const spot = findFirstValidPlacement(this.state.unlocked, this.state.gridItems, def);
      if (spot) {
        const instance = {
          instanceId: this._newInstanceId(),
          itemId: def.id,
          x: spot.x,
          y: spot.y,
          rotation: spot.rotation,
        };
        this.state.gold -= slot.cost;
        slot.sold = true;
        slot.locked = false;
        this.state.hasActedThisRun = true;
        this.state.gridItems.push(instance);
        return { ok: true, instance, zone: 'grid', action: 'buy_grid' };
      }
    }

    const emptyBench = this.findEmptyBenchIndex();
    if (emptyBench === -1) {
      return { ok: false, reason: 'no_space' };
    }
    const instance = {
      instanceId: this._newInstanceId(),
      itemId: def.id,
      rotation: 0,
    };
    this.state.gold -= slot.cost;
    slot.sold = true;
    slot.locked = false;
    this.state.hasActedThisRun = true;
    this.state.bench[emptyBench] = instance;
    return { ok: true, instance, zone: 'bench', benchIndex: emptyBench, action: 'buy_bench' };
  }

  placeOnGrid(source, x, y, rotation = 0) {
    if (this.state.phase !== 'shop') return { ok: false, reason: 'wrong_phase' };
    if (source.zone === 'shop') {
      return this.buyShopSlot(source.slotIndex, { zone: 'grid', x, y, rotation });
    }

    const rot = normalizeRotation(rotation);
    let item = null;
    if (source.zone === 'grid') {
      item = this.state.gridItems.find((i) => i.instanceId === source.instanceId);
    } else if (source.zone === 'bench') {
      item = this.state.bench[source.benchIndex];
    }
    if (!item) return { ok: false, reason: 'not_found' };

    const def = ITEMS[item.itemId];
    if (def.category === 'bag') {
      const check = canApplyBag(this.state.unlocked, def, x, y, rot);
      if (!check.valid) return { ok: false, reason: check.reason };
      for (const c of check.newCells) {
        this.state.unlocked[c.y][c.x] = true;
      }
      if (source.zone === 'bench') {
        this.state.bench[source.benchIndex] = null;
      }
      this.state.hasActedThisRun = true;
      return { ok: true, expandedCells: check.newCells.length, action: 'expand' };
    }

    const ignoreId = source.zone === 'grid' ? item.instanceId : null;
    const check = canPlaceItem(this.state.unlocked, this.state.gridItems, def, x, y, rot, ignoreId);

    if (check.valid) {
      if (source.zone === 'grid') {
        item.x = x;
        item.y = y;
        item.rotation = rot;
      } else if (source.zone === 'bench') {
        this.state.bench[source.benchIndex] = null;
        this.state.gridItems.push({
          instanceId: item.instanceId,
          itemId: item.itemId,
          x,
          y,
          rotation: rot,
        });
      }
      return { ok: true, instance: item, action: 'placed' };
    }

    // Smart single-item swap: if dropping onto exactly 1 colliding module and bench has space (or source is bench)
    if (check.reason === 'collision' && check.collidingIds.length === 1) {
      const blockerId = check.collidingIds[0];
      const blockerIdx = this.state.gridItems.findIndex((i) => i.instanceId === blockerId);
      if (blockerIdx !== -1) {
        const blocker = this.state.gridItems[blockerIdx];
        const targetBenchIdx = source.zone === 'bench' ? source.benchIndex : this.findEmptyBenchIndex();
        if (targetBenchIdx !== -1) {
          this.state.gridItems.splice(blockerIdx, 1);
          if (source.zone === 'bench') {
            this.state.bench[source.benchIndex] = {
              instanceId: blocker.instanceId,
              itemId: blocker.itemId,
              rotation: blocker.rotation,
            };
            this.state.gridItems.push({
              instanceId: item.instanceId,
              itemId: item.itemId,
              x,
              y,
              rotation: rot,
            });
          } else {
            this.state.bench[targetBenchIdx] = {
              instanceId: blocker.instanceId,
              itemId: blocker.itemId,
              rotation: blocker.rotation,
            };
            item.x = x;
            item.y = y;
            item.rotation = rot;
          }
          return { ok: true, instance: item, swappedOut: blocker, action: 'swapped' };
        }
      }
    }

    return { ok: false, reason: check.reason };
  }

  moveToBench(source, benchIndex = null) {
    if (this.state.phase !== 'shop') return { ok: false, reason: 'wrong_phase' };
    if (source.zone === 'shop') {
      return this.buyShopSlot(source.slotIndex, { zone: 'bench', benchIndex });
    }

    const idx = benchIndex !== null ? benchIndex : this.findEmptyBenchIndex();
    if (idx < 0 || idx >= BENCH_SIZE) return { ok: false, reason: 'invalid_bench' };

    if (source.zone === 'bench') {
      if (source.benchIndex === idx) return { ok: true, action: 'noop' };
      const temp = this.state.bench[idx];
      this.state.bench[idx] = this.state.bench[source.benchIndex];
      this.state.bench[source.benchIndex] = temp;
      return { ok: true, action: 'bench_swap' };
    }

    if (source.zone === 'grid') {
      if (this.state.bench[idx] !== null) return { ok: false, reason: 'bench_occupied' };
      const gIdx = this.state.gridItems.findIndex((i) => i.instanceId === source.instanceId);
      if (gIdx === -1) return { ok: false, reason: 'not_found' };
      const [removed] = this.state.gridItems.splice(gIdx, 1);
      this.state.bench[idx] = {
        instanceId: removed.instanceId,
        itemId: removed.itemId,
        rotation: removed.rotation,
      };
      return { ok: true, benchIndex: idx, action: 'to_bench' };
    }

    return { ok: false, reason: 'invalid_source' };
  }

  rotateGridItem(instanceId) {
    if (this.state.phase !== 'shop') return { ok: false, reason: 'wrong_phase' };
    const item = this.state.gridItems.find((i) => i.instanceId === instanceId);
    if (!item) return { ok: false, reason: 'not_found' };

    const nextRot = normalizeRotation(item.rotation + 1);
    const kicks = [
      [0, 0],
      [-1, 0],
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, -1],
      [-2, 0],
      [0, -2],
    ];
    for (const [kx, ky] of kicks) {
      const check = canPlaceItem(
        this.state.unlocked,
        this.state.gridItems,
        item.itemId,
        item.x + kx,
        item.y + ky,
        nextRot,
        item.instanceId
      );
      if (check.valid) {
        item.x += kx;
        item.y += ky;
        item.rotation = nextRot;
        return { ok: true, item };
      }
    }
    return { ok: false, reason: 'cannot_rotate' };
  }

  sellItem(source) {
    if (this.state.phase !== 'shop') return { ok: false, reason: 'wrong_phase' };
    if (source.zone === 'grid') {
      const idx = this.state.gridItems.findIndex((i) => i.instanceId === source.instanceId);
      if (idx === -1) return { ok: false, reason: 'not_found' };
      const [removed] = this.state.gridItems.splice(idx, 1);
      const refund = getSellValue(removed.itemId);
      this.state.gold += refund;
      this.state.hasActedThisRun = true;
      return { ok: true, refund, itemId: removed.itemId };
    }
    if (source.zone === 'bench') {
      const item = this.state.bench[source.benchIndex];
      if (!item) return { ok: false, reason: 'not_found' };
      this.state.bench[source.benchIndex] = null;
      const refund = getSellValue(item.itemId);
      this.state.gold += refund;
      this.state.hasActedThisRun = true;
      return { ok: true, refund, itemId: item.itemId };
    }
    return { ok: false, reason: 'invalid_source' };
  }

  // Execute all currently adjacent synthesis recipes on the cargo grid
  forgeAllReady() {
    const forgedEvents = [];
    // Loop because forging two Tier-1 items could theoretically sit adjacent to form a Tier-2 (if desired)
    // Run up to 6 passes safely.
    for (let pass = 0; pass < 6; pass += 1) {
      const pairs = findSynthesisPairs(this.state.gridItems, this.state.unlocked);
      if (pairs.length === 0) break;

      let forgedAnyInPass = false;
      for (const pair of pairs) {
        const idxA = this.state.gridItems.findIndex((i) => i.instanceId === pair.itemA.instanceId);
        const idxB = this.state.gridItems.findIndex((i) => i.instanceId === pair.itemB.instanceId);
        if (idxA === -1 || idxB === -1) continue;

        const cellsA = getItemFootprint(pair.itemA.itemId, pair.itemA.x, pair.itemA.y, pair.itemA.rotation);
        const cellsB = getItemFootprint(pair.itemB.itemId, pair.itemB.x, pair.itemB.y, pair.itemB.rotation);

        // Remove both ingredients
        this.state.gridItems = this.state.gridItems.filter(
          (i) => i.instanceId !== pair.itemA.instanceId && i.instanceId !== pair.itemB.instanceId
        );

        const preferred = [
          { x: pair.itemA.x, y: pair.itemA.y },
          { x: pair.itemB.x, y: pair.itemB.y },
          { x: Math.min(pair.itemA.x, pair.itemB.x), y: Math.min(pair.itemA.y, pair.itemB.y) },
          ...cellsA,
          ...cellsB,
        ];
        const spot = findFirstValidPlacement(this.state.unlocked, this.state.gridItems, pair.resultDef, preferred);
        const newInst = {
          instanceId: this._newInstanceId(),
          itemId: pair.resultDef.id,
          rotation: spot ? spot.rotation : 0,
        };

        let placedZone = 'grid';
        if (spot) {
          newInst.x = spot.x;
          newInst.y = spot.y;
          this.state.gridItems.push(newInst);
        } else {
          const emptyBench = this.findEmptyBenchIndex();
          if (emptyBench !== -1) {
            this.state.bench[emptyBench] = newInst;
            placedZone = 'bench';
          } else {
            // Emergency fallback: unlock cells around A so forge never loses item
            newInst.x = pair.itemA.x;
            newInst.y = pair.itemA.y;
            this.state.gridItems.push(newInst);
          }
        }

        this.state.forgedCount += 1;
        this.state.hasActedThisRun = true;
        // Clear wish if we just crafted the wished recipe!
        if (this.state.wishedRecipeId === pair.recipe.id) {
          this.state.wishedRecipeId = null;
        }
        forgedEvents.push({
          recipe: pair.recipe,
          resultItem: newInst,
          resultDef: pair.resultDef,
          fromNames: [ITEMS[pair.itemA.itemId].name, ITEMS[pair.itemB.itemId].name],
          placedZone,
        });
        forgedAnyInPass = true;
      }

      if (!forgedAnyInPass) break;
    }

    if (forgedEvents.length > 0) {
      this.state.lastForged = forgedEvents;
    }
    return forgedEvents;
  }

  startBattle() {
    if (this.state.phase !== 'shop') return { ok: false, reason: 'wrong_phase' };
    const forgedEvents = this.forgeAllReady();
    const rival = this.getRivalForRound(this.state.round);
    const commander = this.getCommander();

    const playerConfig = {
      name: `${commander.name}号`,
      title: commander.name,
      commanderId: commander.id,
      maxHp: this.getPlayerMaxHp(),
      items: this.state.gridItems,
    };

    const battleSeed = `${this.state.seed}-battle-r${this.state.round}`;
    this.battle = new BattleSession(playerConfig, rival, battleSeed);
    this.state.phase = 'battle';
    this.state.lastBattleSummary = null;
    this.state.hasActedThisRun = true;

    return { ok: true, forgedEvents, rival, session: this.battle };
  }

  completeBattle() {
    if (this.state.phase !== 'battle') return null;
    if (!this.battle || !this.battle.finished) {
      if (this.battle) this.battle.resolveAll();
      else return null;
    }

    const summary = this.battle.getSummary();
    this.state.lastBattleSummary = summary;
    if (summary.dps > this.state.peakDps) {
      this.state.peakDps = summary.dps;
    }

    const baseReward = 9 + Math.min(this.state.round, 7);
    let rewardGold = baseReward;

    if (summary.victory) {
      this.state.wins += 1;
      rewardGold += 2;
    } else {
      this.state.lives = Math.max(0, this.state.lives - 1);
      rewardGold += 3; // Comeback gold to prevent frustration spiral
    }

    this.state.gold += rewardGold;
    this.state.totalGoldEarned += rewardGold;
    summary.rewardGold = rewardGold;

    if (this.state.lives <= 0) {
      this.state.phase = 'gameover';
    } else if (!this.state.endless && this.state.wins >= VICTORY_WINS) {
      this.state.phase = 'victory_choice';
    } else {
      this.state.phase = 'battle_done';
    }

    return summary;
  }

  advanceToNextShop() {
    if (this.state.phase !== 'battle_done' && !(this.state.phase === 'victory_choice' && this.state.endless)) {
      return { ok: false, reason: 'wrong_phase' };
    }
    this.state.round += 1;
    this.state.phase = 'shop';
    this.state.freeRerollAvailable = true;
    this.battle = null;

    // Aegis Engineer Round 3 bonus 2x2 pouch!
    let bonusGranted = null;
    const cmd = this.getCommander();
    if (cmd.round3BonusItem && this.state.round === 3 && !this.state.round3BonusClaimed) {
      this.state.round3BonusClaimed = true;
      const emptyBench = this.findEmptyBenchIndex();
      if (emptyBench !== -1) {
        this.state.bench[emptyBench] = {
          instanceId: this._newInstanceId(),
          itemId: cmd.round3BonusItem,
          rotation: 0,
        };
        bonusGranted = ITEMS[cmd.round3BonusItem];
      } else {
        // Bench full? Grant its gold value + 2 instead so player never loses passive!
        this.state.gold += 6;
        bonusGranted = { name: '货舱扩容补贴 +6 金' };
      }
    }

    this.rollShop({ free: true, initial: true });
    return { ok: true, round: this.state.round, bonusGranted };
  }

  enterEndlessMode() {
    if (this.state.phase !== 'victory_choice') return { ok: false, reason: 'wrong_phase' };
    this.state.endless = true;
    this.state.endlessStartRound = this.state.round + 1;
    return this.advanceToNextShop();
  }
}
