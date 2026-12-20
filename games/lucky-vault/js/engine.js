/**
 * Lucky Vault (金库轮盘) — Pure, DOM-free Game Engine (100% Node-importable).
 * Handles deterministic seeded placement on a 5×4 mechanical vault grid,
 * ordered adjacency & cross-beam synergy resolution, draft/reroll/skip,
 * removal tokens, escalating 8-cycle rent + relic draft, and Endless Mode.
 */

import {
  GRID_COLS,
  GRID_ROWS,
  GRID_SIZE,
  RARITY_META,
  RELICS,
  RELIC_LIST,
  RENT_SCHEDULE,
  REROLL_COST,
  SPINS_PER_CYCLE,
  STARTING_DECK,
  STARTING_REMOVAL_TOKENS,
  SYMBOLS,
  SYMBOL_LIST,
  createRng,
  getDailyKey,
  getDailySeed,
  hashSeed,
} from './data.js';

export { getDailyKey, getDailySeed };

/**
 * Returns 8-directional adjacent grid indices for a 5×4 grid cell (0..19).
 */
export function getAdjacentIndices(index) {
  const row = Math.floor(index / GRID_COLS);
  const col = index % GRID_COLS;
  const result = [];
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const nr = row + dr;
      const nc = col + dc;
      if (nr >= 0 && nr < GRID_ROWS && nc >= 0 && nc < GRID_COLS) {
        result.push(nr * GRID_COLS + nc);
      }
    }
  }
  return result;
}

/**
 * Returns all other cell indices in the same row OR same column (full cross).
 */
export function getCrossIndices(index) {
  const row = Math.floor(index / GRID_COLS);
  const col = index % GRID_COLS;
  const result = [];
  for (let i = 0; i < GRID_SIZE; i += 1) {
    if (i === index) continue;
    const r = Math.floor(i / GRID_COLS);
    const c = i % GRID_COLS;
    if (r === row || c === col) {
      result.push(i);
    }
  }
  return result;
}

/**
 * Computes Rent target for 0-based cycle index (0..7 fixed schedule, 8+ Endless scaling).
 */
export function getRentTargetForCycle(rentIndex) {
  if (rentIndex < RENT_SCHEDULE.length) {
    return RENT_SCHEDULE[rentIndex];
  }
  let target = RENT_SCHEDULE[RENT_SCHEDULE.length - 1];
  const extra = rentIndex - (RENT_SCHEDULE.length - 1);
  for (let i = 0; i < extra; i += 1) {
    target = Math.round((target * 1.55) / 10) * 10;
  }
  return target;
}

const SUN_TARGETS = new Set(['flower', 'gem', 'ruby', 'prism_core']);

export class LuckyVaultGame {
  constructor() {
    this.mode = 'classic';
    this.dailyKey = '';
    this.seed = 0;
    this.rng = createRng(1);
    this._nextUid = 1;

    this.phase = 'idle'; // idle | ready | draft | rent | relic_draft | victory | gameover
    this.coins = 0;
    this.rentIndex = 0;
    this.rentsPaid = 0;
    this.spinsLeft = SPINS_PER_CYCLE;
    this.totalSpins = 0;
    this.endless = false;

    this.removalTokens = STARTING_REMOVAL_TOKENS;
    this.nextDraftLuckBonus = 0;
    this.rerollsUsedThisDraft = 0;

    this.deck = [];
    this.relics = [];
    this.grid = Array(GRID_SIZE).fill(null);
    this.draftChoices = [];
    this.relicChoices = [];
    this.lastSpinResult = null;
    this.lastRentResult = null;

    this.bestSpin = 0;
    this.totalCoinsEarned = 0;
    this.totalSynergies = 0;
  }

  /**
   * Starts a fresh run (classic or deterministic daily seed).
   */
  start({ mode = 'classic', seed = null, date = new Date() } = {}) {
    this.mode = mode === 'daily' ? 'daily' : 'classic';
    this.dailyKey = getDailyKey(date);
    if (seed !== null && seed !== undefined) {
      this.seed = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
    } else if (this.mode === 'daily') {
      this.seed = getDailySeed(date);
    } else {
      this.seed = hashSeed(`${Date.now()}-${Math.random()}`);
    }

    this.rng = createRng(this.seed);
    this._nextUid = 1;

    this.phase = 'ready';
    this.coins = 0;
    this.rentIndex = 0;
    this.rentsPaid = 0;
    this.spinsLeft = SPINS_PER_CYCLE;
    this.totalSpins = 0;
    this.endless = false;

    this.removalTokens = STARTING_REMOVAL_TOKENS;
    this.nextDraftLuckBonus = 0;
    this.rerollsUsedThisDraft = 0;

    this.deck = STARTING_DECK.map((id) => this._createSymbolInstance(id));
    this.relics = [];
    this.grid = Array(GRID_SIZE).fill(null);
    this.draftChoices = [];
    this.relicChoices = [];
    this.lastSpinResult = null;
    this.lastRentResult = null;

    this.bestSpin = 0;
    this.totalCoinsEarned = 0;
    this.totalSynergies = 0;

    return this.getSnapshot();
  }

  _createSymbolInstance(id, permBonus = 0) {
    if (!SYMBOLS[id]) {
      throw new Error(`Unknown symbol id: ${id}`);
    }
    return {
      uid: this._nextUid++,
      id,
      permBonus,
    };
  }

  hasRelic(relicId) {
    return this.relics.includes(relicId);
  }

  getRentTarget() {
    return getRentTargetForCycle(this.rentIndex);
  }

  getRemovalForecast() {
    const size = this.deck.length;
    const total = this.deck.reduce((sum, item) => sum + this.getEffectiveBaseValue(item), 0);
    const mean = (sum, n) => n > GRID_SIZE ? sum * GRID_SIZE / n : sum;
    const current = mean(total, size);
    return new Map(this.deck.map(item => [
      item.uid, mean(total - this.getEffectiveBaseValue(item), size - 1) - current,
    ]));
  }

  getDraftForecast() {
    const gap = Math.max(0, this.getRentTarget() - this.coins);
    const total = this.deck.reduce((sum, item) => sum + this.getEffectiveBaseValue(item), 0);
    // Every symbol is equally likely to occupy one of the 20 slots. Exclude synergies.
    const average = (sum, size) => size > GRID_SIZE ? sum * GRID_SIZE / size : sum;
    const current = average(total, this.deck.length);
    const choices = this.draftChoices.map(id => {
      const base = this.getEffectiveBaseValue({ id });
      const change = average(total + base, this.deck.length + 1) - current;
      return { base, change, matches: this.getDeckSynergyMatches(id) };
    });
    return { gap, current, needed: this.spinsLeft ? Math.ceil(gap / this.spinsLeft) : null, choices };
  }

  getRerollCost() {
    if (this.hasRelic('free_reroll_gear') && this.rerollsUsedThisDraft === 0) {
      return 0;
    }
    return REROLL_COST;
  }

  /**
   * Effective base value of a symbol instance (baseValue + permanent scaling + relic flat base buffs).
   */
  getEffectiveBaseValue(instance) {
    const spec = SYMBOLS[instance.id];
    let val = spec.baseValue + (instance.permBonus || 0);
    if (instance.id === 'coin' && this.hasRelic('golden_mint')) {
      val += 2;
    }
    if ((instance.id === 'sun' || instance.id === 'prism_core') && this.hasRelic('solar_capacitor')) {
      val += 4;
    }
    return val;
  }

  /**
   * Adds a symbol instance directly to the deck (used by spawns, relics, and tests).
   */
  addSymbolToDeck(symbolId, permBonus = 0) {
    const inst = this._createSymbolInstance(symbolId, permBonus);
    this.deck.push(inst);
    return inst;
  }

  /**
   * Adds a relic and applies any immediate pickup effects.
   */
  addRelic(relicId) {
    if (!RELICS[relicId] || this.hasRelic(relicId)) {
      return { ok: false, reason: '无效或已拥有的遗物' };
    }
    this.relics.push(relicId);
    const immediate = [];
    if (relicId === 'removal_kit') {
      this.removalTokens += 2;
      immediate.push('获得 +2 移除券');
    } else if (relicId === 'royal_vault_key') {
      this.addSymbolToDeck('chest');
      this.addSymbolToDeck('key');
      immediate.push('牌库加入【秘宝箱】与【金钥匙】');
    }
    return { ok: true, relic: RELICS[relicId], immediate };
  }

  /**
   * Executes one spin of the 5×4 mechanical vault grid and resolves all synergies.
   * Optional `fixedLayout` (Map<index, instance> or Array(20)) enables deterministic test layouts.
   */
  spin({ fixedLayout = null } = {}) {
    if (this.phase !== 'ready') {
      return { ok: false, reason: `当前阶段 (${this.phase}) 无法旋转金库` };
    }

    const placement = Array(GRID_SIZE).fill(null);

    if (fixedLayout) {
      if (Array.isArray(fixedLayout)) {
        for (let i = 0; i < Math.min(GRID_SIZE, fixedLayout.length); i += 1) {
          placement[i] = fixedLayout[i] || null;
        }
      } else {
        for (const [idx, inst] of Object.entries(fixedLayout)) {
          const num = Number(idx);
          if (num >= 0 && num < GRID_SIZE) {
            placement[num] = inst;
          }
        }
      }
    } else {
      const slotOrder = this.rng.shuffle(Array.from({ length: GRID_SIZE }, (_, i) => i));
      const pool = this.deck.length <= GRID_SIZE ? [...this.deck] : this.rng.shuffle(this.deck).slice(0, GRID_SIZE);
      for (let i = 0; i < pool.length; i += 1) {
        placement[slotOrder[i]] = pool[i];
      }
    }

    this.totalSpins += 1;
    this.spinsLeft = Math.max(0, this.spinsLeft - 1);

    // Build cell resolution states
    const cells = placement.map((instance, index) => {
      if (!instance) return null;
      return {
        index,
        instance,
        id: instance.id,
        spec: SYMBOLS[instance.id],
        baseVal: this.getEffectiveBaseValue(instance),
        flatBonus: 0,
        multiplier: 1,
        destroyed: false,
        payout: 0,
        notes: [],
      };
    });

    const synergyArcs = [];
    const spawnedIds = [];
    const destroyedUids = new Set();
    let spinLuckBonus = 0;
    let bonusRemovalTokens = 0;
    const growthBonus = this.hasRelic('cat_bell') ? 1 : 0;

    // -----------------------------------------------------------------------
    // Pass 1: Self-scaling & passive permanent buffs (Safe, Anvil, Clover)
    // -----------------------------------------------------------------------
    for (let i = 0; i < GRID_SIZE; i += 1) {
      const cell = cells[i];
      if (!cell) continue;

      if (cell.id === 'safe') {
        const gain = 1 + growthBonus;
        cell.instance.permBonus += gain;
        cell.baseVal += gain;
        cell.notes.push(`复利永久 +${gain}`);
        synergyArcs.push({
          fromIdx: i,
          toIdx: i,
          type: 'scale',
          delta: gain,
          mult: 1,
          permGain: gain,
          color: 'gold',
          label: `复利保险箱永久 +${gain}`,
        });
      } else if (cell.id === 'anvil') {
        const gain = 2 + growthBonus;
        for (const j of getAdjacentIndices(i)) {
          const target = cells[j];
          if (!target) continue;
          if (target.id === 'miner' || target.id === 'gear') {
            target.instance.permBonus += gain;
            target.baseVal += gain;
            target.notes.push(`锻砧永久 +${gain}`);
            synergyArcs.push({
              fromIdx: i,
              toIdx: j,
              type: 'buff',
              delta: gain,
              mult: 1,
              permGain: gain,
              color: 'gold',
              label: `锻砧强化${target.spec.name} 永久 +${gain}`,
            });
          }
        }
      } else if (cell.id === 'clover') {
        spinLuckBonus += 0.12;
        cell.notes.push('幸运 +12%');
        synergyArcs.push({
          fromIdx: i,
          toIdx: i,
          type: 'luck',
          delta: 0,
          mult: 1,
          color: 'teal',
          label: '幸运四叶：下轮稀有/传说概率 +12%',
        });
      }
    }

    // -----------------------------------------------------------------------
    // Pass 2: Consumption, Extraction & Demolition Synergies
    // (Miner+Ore/CrystalVein, Cat+Milk, Diver+Pearl, Key+Chest, Bomb+Clutter)
    // -----------------------------------------------------------------------
    for (let i = 0; i < GRID_SIZE; i += 1) {
      const cell = cells[i];
      if (!cell || cell.destroyed) continue;

      if (cell.id === 'miner') {
        const pickMult = this.hasRelic('master_pickaxe') ? 2 : 1;
        for (const j of getAdjacentIndices(i)) {
          const target = cells[j];
          if (!target || target.destroyed) continue;
          if (target.id === 'ore' || target.id === 'crystal_vein') {
            const isVein = target.id === 'crystal_vein';
            const burst = (isVein ? 25 : 15) * pickMult;
            target.destroyed = true;
            destroyedUids.add(target.instance.uid);
            target.flatBonus += burst;
            const spawnedId = isVein ? 'ruby' : this.rng.next() < 0.35 ? 'ruby' : 'gem';
            spawnedIds.push(spawnedId);
            target.notes.push(`敲碎 +${burst} · 产${SYMBOLS[spawnedId].name}`);
            synergyArcs.push({
              fromIdx: i,
              toIdx: j,
              type: 'destroy',
              delta: burst,
              mult: 1,
              spawnedId,
              color: 'gold',
              label: `矿工敲碎${target.spec.name} +${burst}，产出${SYMBOLS[spawnedId].name}`,
            });
          }
        }
      } else if (cell.id === 'cat') {
        for (const j of getAdjacentIndices(i)) {
          const target = cells[j];
          if (!target || target.destroyed) continue;
          if (target.id === 'milk') {
            const permGain = 3 + growthBonus;
            target.destroyed = true;
            destroyedUids.add(target.instance.uid);
            cell.instance.permBonus += permGain;
            cell.baseVal += permGain;
            cell.flatBonus += 4;
            cell.notes.push(`饮奶永久 +${permGain}`);
            target.notes.push('被黑猫喝光');
            synergyArcs.push({
              fromIdx: i,
              toIdx: j,
              type: 'consume',
              delta: 4,
              mult: 1,
              permGain,
              color: 'cyan',
              label: `黑猫饮用鲜奶：永久 +${permGain} 且额外 +4`,
            });
          }
        }
      } else if (cell.id === 'diver') {
        for (const j of getAdjacentIndices(i)) {
          const target = cells[j];
          if (!target || target.destroyed) continue;
          if (target.id === 'pearl') {
            const permGain = 4 + growthBonus;
            target.destroyed = true;
            destroyedUids.add(target.instance.uid);
            cell.instance.permBonus += permGain;
            cell.baseVal += permGain;
            cell.flatBonus += 5;
            cell.notes.push(`采珠永久 +${permGain}`);
            target.notes.push('被深潜者采集');
            synergyArcs.push({
              fromIdx: i,
              toIdx: j,
              type: 'consume',
              delta: 5,
              mult: 1,
              permGain,
              color: 'cyan',
              label: `深潜者收集海珠：永久 +${permGain} 且额外 +5`,
            });
          }
        }
      } else if (cell.id === 'key') {
        for (const j of getAdjacentIndices(i)) {
          const target = cells[j];
          if (!target || target.destroyed) continue;
          if (target.id === 'chest') {
            const burst = 25 + (this.hasRelic('royal_vault_key') ? 20 : 0);
            cell.destroyed = true;
            target.destroyed = true;
            destroyedUids.add(cell.instance.uid);
            destroyedUids.add(target.instance.uid);
            target.flatBonus += burst;
            target.notes.push(`开启爆 +${burst}`);
            cell.notes.push('开锁消耗');
            if (this.hasRelic('royal_vault_key')) {
              bonusRemovalTokens += 1;
            }
            synergyArcs.push({
              fromIdx: i,
              toIdx: j,
              type: 'unlock',
              delta: burst,
              mult: 1,
              color: 'gold',
              label: `金钥匙打开秘宝箱 +${burst}${this.hasRelic('royal_vault_key') ? ' & 移除券 +1' : ''}`,
            });
            break; // One key opens one chest
          }
        }
      } else if (cell.id === 'bomb') {
        const adj = getAdjacentIndices(i)
          .map((j) => cells[j])
          .filter((t) => t && !t.destroyed && t.id !== 'bomb');
        const clutterCandidates = adj.filter((t) => t.spec.tags.includes('clutter'));
        const fallbackLowCandidates = adj.filter(
          (t) => t.spec.rarity === 'common' && t.baseVal <= 2
        );
        const candidates = clutterCandidates.length > 0 ? clutterCandidates : fallbackLowCandidates;
        if (candidates.length > 0) {
          candidates.sort((a, b) => a.baseVal - b.baseVal || a.index - b.index);
          const victim = candidates[0];
          cell.destroyed = true;
          victim.destroyed = true;
          destroyedUids.add(cell.instance.uid);
          destroyedUids.add(victim.instance.uid);
          cell.flatBonus += 12;
          cell.notes.push(`爆破${victim.spec.name} +12`);
          victim.notes.push('已被清理');
          synergyArcs.push({
            fromIdx: i,
            toIdx: victim.index,
            type: 'detonate',
            delta: 12,
            mult: 1,
            color: 'crimson',
            label: `定向炸弹清除${victim.spec.name}，补偿 +12`,
          });
        }
      }
    }

    // -----------------------------------------------------------------------
    // Pass 3: Additive Adjacency & Board-Wide Aura Synergies
    // (Gem, Ruby, Gear, Crown)
    // -----------------------------------------------------------------------
    for (let i = 0; i < GRID_SIZE; i += 1) {
      const cell = cells[i];
      if (!cell || cell.destroyed) continue;

      if (cell.id === 'gem' || cell.id === 'ruby') {
        const bonusPerGem = cell.id === 'ruby' ? 3 : 2;
        for (const j of getAdjacentIndices(i)) {
          const neighbor = cells[j];
          if (!neighbor || neighbor.destroyed) continue;
          if (neighbor.spec.tags.includes('gem')) {
            cell.flatBonus += bonusPerGem;
            synergyArcs.push({
              fromIdx: j,
              toIdx: i,
              type: 'bonus',
              delta: bonusPerGem,
              mult: 1,
              color: cell.id === 'ruby' ? 'crimson' : 'teal',
              label: `${cell.spec.name}与${neighbor.spec.name}共振 +${bonusPerGem}`,
            });
          }
        }
      } else if (cell.id === 'gear') {
        for (const j of getAdjacentIndices(i)) {
          const neighbor = cells[j];
          if (!neighbor || neighbor.destroyed) continue;
          if (neighbor.id === 'gear') {
            cell.flatBonus += 3;
            synergyArcs.push({
              fromIdx: j,
              toIdx: i,
              type: 'bonus',
              delta: 3,
              mult: 1,
              color: 'gold',
              label: '齿轮咬合连锁 +3',
            });
          }
        }
      } else if (cell.id === 'crown') {
        for (let j = 0; j < GRID_SIZE; j += 1) {
          if (j === i) continue;
          const other = cells[j];
          if (!other || other.destroyed) continue;
          if (other.spec.rarity === 'rare' || other.spec.rarity === 'legendary') {
            cell.flatBonus += 2;
            synergyArcs.push({
              fromIdx: j,
              toIdx: i,
              type: 'aura',
              delta: 2,
              mult: 1,
              color: 'gold',
              label: `王冠受${other.spec.name}共鸣 +2`,
            });
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // Pass 4: Multiplicative Synergies (Sun, Magnet, Bee+Flower, Prism Core)
    // -----------------------------------------------------------------------
    for (let i = 0; i < GRID_SIZE; i += 1) {
      const cell = cells[i];
      if (!cell || cell.destroyed) continue;

      if (cell.id === 'sun') {
        for (const j of getAdjacentIndices(i)) {
          const target = cells[j];
          if (!target || target.destroyed) continue;
          if (SUN_TARGETS.has(target.id)) {
            target.multiplier *= 2;
            synergyArcs.push({
              fromIdx: i,
              toIdx: j,
              type: 'mult',
              delta: 0,
              mult: 2,
              color: 'gold',
              label: `烈阳照耀${target.spec.name} ×2`,
            });
          }
        }
      } else if (cell.id === 'magnet') {
        for (const j of getAdjacentIndices(i)) {
          const target = cells[j];
          if (!target || target.destroyed) continue;
          if (target.spec.tags.includes('metal') && target.id !== 'magnet') {
            target.multiplier *= 2;
            synergyArcs.push({
              fromIdx: i,
              toIdx: j,
              type: 'mult',
              delta: 0,
              mult: 2,
              color: 'cyan',
              label: `电磁铁增幅${target.spec.name} ×2`,
            });
          }
        }
      } else if (cell.id === 'bee') {
        for (const j of getAdjacentIndices(i)) {
          const target = cells[j];
          if (!target || target.destroyed) continue;
          if (target.id === 'flower') {
            cell.multiplier *= 2;
            target.multiplier *= 2;
            synergyArcs.push({
              fromIdx: i,
              toIdx: j,
              type: 'mult',
              delta: 0,
              mult: 2,
              bidirectional: true,
              color: 'gold',
              label: '金蜂与星花双向共鸣 ×2',
            });
          }
        }
      } else if (cell.id === 'prism_core') {
        for (const j of getCrossIndices(i)) {
          const target = cells[j];
          if (!target || target.destroyed) continue;
          target.multiplier *= 2;
          synergyArcs.push({
            fromIdx: i,
            toIdx: j,
            type: 'cross_mult',
            delta: 0,
            mult: 2,
            color: 'cyan',
            label: `星核反应堆十字增幅${target.spec.name} ×2`,
          });
        }
      }
    }

    // -----------------------------------------------------------------------
    // Pass 5: Final Cell Tally & Relic Combo Bonus
    // -----------------------------------------------------------------------
    let baseTotal = 0;
    let synergyFlatTotal = 0;
    let gridTotal = 0;
    let maxMult = 1;

    const cellBreakdowns = cells.map((cell, index) => {
      if (!cell) return null;
      const effectiveBase = cell.destroyed ? 0 : cell.baseVal;
      const preMult = effectiveBase + cell.flatBonus;
      const payout = Math.round(preMult * cell.multiplier);
      cell.payout = payout;
      baseTotal += effectiveBase;
      synergyFlatTotal += cell.flatBonus;
      gridTotal += payout;
      if (cell.multiplier > maxMult) maxMult = cell.multiplier;

      return {
        index,
        uid: cell.instance.uid,
        id: cell.id,
        name: cell.spec.name,
        rarity: cell.spec.rarity,
        permBonus: cell.instance.permBonus,
        baseVal: cell.baseVal,
        flatBonus: cell.flatBonus,
        multiplier: cell.multiplier,
        destroyed: cell.destroyed,
        payout,
        notes: cell.notes,
      };
    });

    // Relic: Resonance Coil bonus
    let relicBonus = 0;
    const relicNotes = [];
    if (this.hasRelic('resonance_coil')) {
      if (synergyArcs.length >= 6) {
        relicBonus += 27;
        relicNotes.push('共鸣增幅圈（≥6 联携）+27');
      } else if (synergyArcs.length >= 3) {
        relicBonus += 12;
        relicNotes.push('共鸣增幅圈（≥3 联携）+12');
      }
    }

    const totalPayout = gridTotal + relicBonus;

    // Commit deck mutations (remove destroyed, add spawned)
    if (destroyedUids.size > 0) {
      this.deck = this.deck.filter((inst) => !destroyedUids.has(inst.uid));
    }
    const spawnedInstances = spawnedIds.map((id) => this.addSymbolToDeck(id));

    this.removalTokens += bonusRemovalTokens;
    this.nextDraftLuckBonus = spinLuckBonus;
    this.coins += totalPayout;
    this.totalCoinsEarned += totalPayout;
    this.totalSynergies += synergyArcs.length;
    if (totalPayout > this.bestSpin) {
      this.bestSpin = totalPayout;
    }

    // Store displayed grid state (preserving snapshot of spun board including destroyed badges)
    this.grid = cellBreakdowns;

    const result = {
      ok: true,
      spinNumber: this.totalSpins,
      cells: cellBreakdowns,
      synergyArcs,
      baseTotal,
      synergyFlatTotal,
      gridTotal,
      relicBonus,
      relicNotes,
      totalPayout,
      maxMult,
      destroyedCount: destroyedUids.size,
      spawnedIds,
      spawnedCount: spawnedInstances.length,
      bonusRemovalTokens,
      coinsAfter: this.coins,
      spinsLeft: this.spinsLeft,
      rentTarget: this.getRentTarget(),
    };
    this.lastSpinResult = result;

    // Phase transition
    if (this.spinsLeft === 0) {
      this.phase = 'rent';
      this.draftChoices = [];
    } else {
      this.phase = 'draft';
      this.rerollsUsedThisDraft = 0;
      this.draftChoices = this._rollSymbolDraft();
    }

    return result;
  }

  /**
   * Computes draft rarity weights taking Clover luck bonus, Lucky Compass relic, and Rent progression into account.
   */
  _getRarityWeights() {
    const compassBonus = this.hasRelic('lucky_compass') ? 0.25 : 0;
    const progressBonus = Math.min(0.28, this.rentIndex * 0.04);
    const totalLuck = this.nextDraftLuckBonus + compassBonus + progressBonus;

    const common = Math.max(18, RARITY_META.common.weight - totalLuck * 55);
    const uncommon = RARITY_META.uncommon.weight + totalLuck * 16;
    const rare = RARITY_META.rare.weight + totalLuck * 26;
    const legendary = RARITY_META.legendary.weight + totalLuck * 14;

    return { common, uncommon, rare, legendary };
  }

  _rollSymbolDraft(count = 3) {
    const weights = this._getRarityWeights();
    const byRarity = {
      common: SYMBOL_LIST.filter((s) => s.rarity === 'common'),
      uncommon: SYMBOL_LIST.filter((s) => s.rarity === 'uncommon'),
      rare: SYMBOL_LIST.filter((s) => s.rarity === 'rare'),
      legendary: SYMBOL_LIST.filter((s) => s.rarity === 'legendary'),
    };

    const pickedIds = new Set();
    const choices = [];

    for (let slot = 0; slot < count; slot += 1) {
      // Solar Capacitor guarantees slot 0 is at least Uncommon
      const minUncommon = slot === 0 && this.hasRelic('solar_capacitor');
      const wCommon = minUncommon ? 0 : weights.common;
      const totalW = wCommon + weights.uncommon + weights.rare + weights.legendary;

      let chosen = null;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        let roll = this.rng.next() * totalW;
        let rarity = 'common';
        if (roll < wCommon) {
          rarity = 'common';
        } else if ((roll -= wCommon) < weights.uncommon) {
          rarity = 'uncommon';
        } else if ((roll -= weights.uncommon) < weights.rare) {
          rarity = 'rare';
        } else {
          rarity = 'legendary';
        }
        const pool = byRarity[rarity].filter((s) => !pickedIds.has(s.id));
        if (pool.length > 0) {
          chosen = this.rng.pick(pool);
          break;
        }
      }
      if (!chosen) {
        const remaining = SYMBOL_LIST.filter((s) => !pickedIds.has(s.id));
        chosen = this.rng.pick(remaining) || SYMBOL_LIST[0];
      }
      pickedIds.add(chosen.id);
      choices.push(chosen.id);
    }

    return choices;
  }

  /**
   * Picks one of the 3 offered symbols to add to the deck.
   */
  draftSymbol(choiceIndex) {
    if (this.phase !== 'draft') {
      return { ok: false, reason: '当前不是选牌阶段' };
    }
    const symbolId = this.draftChoices[choiceIndex];
    if (!symbolId || !SYMBOLS[symbolId]) {
      return { ok: false, reason: '无效的选牌槽位' };
    }
    const inst = this.addSymbolToDeck(symbolId);
    this.draftChoices = [];
    this.nextDraftLuckBonus = 0;
    this.phase = 'ready';
    return { ok: true, added: inst, spec: SYMBOLS[symbolId] };
  }

  /**
   * Skips drafting a symbol to keep the deck lean.
   */
  skipDraft() {
    if (this.phase !== 'draft') {
      return { ok: false, reason: '当前不是选牌阶段' };
    }
    this.draftChoices = [];
    this.nextDraftLuckBonus = 0;
    this.phase = 'ready';
    return { ok: true };
  }

  /**
   * Rerolls the 3 draft symbol choices (free first time with free_reroll_gear, else REROLL_COST coins).
   */
  rerollDraft() {
    if (this.phase !== 'draft') {
      return { ok: false, reason: '当前不是选牌阶段' };
    }
    const cost = this.getRerollCost();
    if (this.coins < cost) {
      return { ok: false, reason: `刷新需要 ${cost} 金币` };
    }
    this.coins -= cost;
    this.rerollsUsedThisDraft += 1;
    this.draftChoices = this._rollSymbolDraft();
    return { ok: true, cost, choices: [...this.draftChoices] };
  }

  /**
   * Spends 1 Removal Token to permanently delete a clutter symbol from the deck.
   */
  removeSymbol(uid) {
    if (this.phase === 'gameover' || this.phase === 'idle') {
      return { ok: false, reason: '当前无法移除符文' };
    }
    if (this.removalTokens <= 0) {
      return { ok: false, reason: '移除券不足' };
    }
    if (this.deck.length <= 1) {
      return { ok: false, reason: '牌库至少需保留 1 枚符文' };
    }
    const idx = this.deck.findIndex((inst) => inst.uid === uid);
    if (idx === -1) {
      return { ok: false, reason: '未在牌库中找到该符文' };
    }
    const [removed] = this.deck.splice(idx, 1);
    this.removalTokens -= 1;
    return { ok: true, removed, spec: SYMBOLS[removed.id], tokensLeft: this.removalTokens };
  }

  /**
   * Pays the current cycle's Rent. Triggers Phoenix scaling, Compound Ledger interest,
   * Removal Token reward, and transitions to Victory, Relic Draft, or Game Over.
   */
  payRent() {
    if (this.phase !== 'rent') {
      return { ok: false, reason: '当前未到交租结算阶段' };
    }
    const target = this.getRentTarget();
    if (this.coins < target) {
      this.phase = 'gameover';
      const failResult = {
        ok: true,
        paid: false,
        bankrupt: true,
        rentTarget: target,
        shortfall: target - this.coins,
      };
      this.lastRentResult = failResult;
      return failResult;
    }

    this.coins -= target;
    this.rentsPaid += 1;

    // Phoenix permanent growth on every successful rent payment
    const growthBonus = this.hasRelic('cat_bell') ? 1 : 0;
    const phoenixGain = 3 + growthBonus;
    let phoenixScaled = 0;
    for (const inst of this.deck) {
      if (inst.id === 'phoenix') {
        inst.permBonus += phoenixGain;
        phoenixScaled += 1;
      }
    }

    // Compound Ledger interest
    let interestEarned = 0;
    if (this.hasRelic('compound_ledger')) {
      interestEarned = Math.max(5, Math.floor(this.coins * 0.25));
      this.coins += interestEarned;
      this.totalCoinsEarned += interestEarned;
    }

    // Removal token reward after rent payment (+1 base, +1 extra with removal_kit)
    const tokensGranted = 1 + (this.hasRelic('removal_kit') ? 1 : 0);
    this.removalTokens += tokensGranted;

    const clearedCampaign = !this.endless && this.rentsPaid >= RENT_SCHEDULE.length;

    if (clearedCampaign) {
      this.phase = 'victory';
      const winResult = {
        ok: true,
        paid: true,
        victory: true,
        rentPaid: target,
        cycleCleared: this.rentsPaid,
        phoenixScaled,
        phoenixGain,
        interestEarned,
        tokensGranted,
        coinsAfter: this.coins,
      };
      this.lastRentResult = winResult;
      return winResult;
    }

    // Advance to next rent cycle and prepare Relic Draft
    this.rentIndex += 1;
    this.spinsLeft = SPINS_PER_CYCLE;
    this._prepareRelicDraft();

    const paidResult = {
      ok: true,
      paid: true,
      victory: false,
      rentPaid: target,
      cycleCleared: this.rentsPaid,
      nextRentTarget: this.getRentTarget(),
      phoenixScaled,
      phoenixGain,
      interestEarned,
      tokensGranted,
      relicChoices: [...this.relicChoices],
      coinsAfter: this.coins,
    };
    this.lastRentResult = paidResult;
    return paidResult;
  }

  _prepareRelicDraft() {
    const unowned = RELIC_LIST.filter((r) => !this.relics.includes(r.id));
    if (unowned.length === 0) {
      // All 10 relics owned in deep Endless — grant bonus coins & tokens and jump right into ready
      this.coins += 150;
      this.removalTokens += 2;
      this.relicChoices = [];
      this.phase = 'ready';
      return;
    }
    const shuffled = this.rng.shuffle(unowned);
    this.relicChoices = shuffled.slice(0, Math.min(3, shuffled.length)).map((r) => r.id);
    this.phase = 'relic_draft';
  }

  /**
   * Picks one of the offered Relics after a Rent payment.
   */
  pickRelic(relicId) {
    if (this.phase !== 'relic_draft') {
      return { ok: false, reason: '当前不是遗物选择阶段' };
    }
    if (!this.relicChoices.includes(relicId)) {
      return { ok: false, reason: '无效的遗物选项' };
    }
    const res = this.addRelic(relicId);
    if (!res.ok) return res;
    this.relicChoices = [];
    this.phase = 'ready';
    return res;
  }

  /**
   * Continues into Endless Mode after clearing all 8 Rent cycles!
   */
  enterEndless() {
    if (this.phase !== 'victory') {
      return { ok: false, reason: '需先通关 8 轮租金方可进入无尽模式' };
    }
    this.endless = true;
    this.rentIndex += 1;
    this.spinsLeft = SPINS_PER_CYCLE;
    this._prepareRelicDraft();
    return {
      ok: true,
      endless: true,
      nextRentTarget: this.getRentTarget(),
      phase: this.phase,
      relicChoices: [...this.relicChoices],
    };
  }

  /**
   * Returns list of unique symbol names already in the player's deck that synergize with `symbolId`.
   */
  getDeckSynergyMatches(symbolId) {
    const spec = SYMBOLS[symbolId];
    if (!spec) return [];
    const ownedIds = new Set(this.deck.map((d) => d.id));
    const matches = new Set();

    for (const partnerId of spec.synergyPartners) {
      if (ownedIds.has(partnerId) && SYMBOLS[partnerId]) {
        matches.add(SYMBOLS[partnerId].name);
      }
    }
    for (const ownedId of ownedIds) {
      const ownedSpec = SYMBOLS[ownedId];
      if (ownedSpec && ownedSpec.synergyPartners.includes(symbolId)) {
        matches.add(ownedSpec.name);
      }
    }
    return [...matches];
  }

  /**
   * Returns current snapshot for rendering/debugging.
   */
  getSnapshot() {
    return {
      mode: this.mode,
      dailyKey: this.dailyKey,
      seed: this.seed,
      phase: this.phase,
      coins: this.coins,
      rentIndex: this.rentIndex,
      rentsPaid: this.rentsPaid,
      rentTarget: this.getRentTarget(),
      spinsLeft: this.spinsLeft,
      totalSpins: this.totalSpins,
      endless: this.endless,
      removalTokens: this.removalTokens,
      rerollCost: this.getRerollCost(),
      deckCount: this.deck.length,
      relics: [...this.relics],
      draftChoices: [...this.draftChoices],
      relicChoices: [...this.relicChoices],
      bestSpin: this.bestSpin,
      totalCoinsEarned: this.totalCoinsEarned,
      totalSynergies: this.totalSynergies,
    };
  }
}
