// Pure deterministic simulation engine for Abyss Dome (穹渊矿卫 · ABYSS DOME).
// Zero DOM dependencies — fully importable and testable in Node.js.

import {
  DOMES,
  ENEMY_SPECS,
  ORE_SPECS,
  ORE_TYPE,
  RELIC_GADGETS,
  REPAIR_COST,
  STRATA,
  TILE_TYPE,
  UPGRADES,
  WORLD,
  getStratumForRow,
  getWaveSpec,
} from './data.js';

export const PHASES = {
  MINING: 'MINING',
  DEFENSE: 'DEFENSE',
};

export function hashSeed(input) {
  const str = String(input ?? 'abyss-dome');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

export function createRng(seed) {
  let a = typeof seed === 'number' ? (seed >>> 0) : hashSeed(seed);
  if (a === 0) a = 0x9e3779b9;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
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

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

function normalizeAngle(a) {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function pointToSegmentDistSq(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) return (px - x1) ** 2 + (py - y1) ** 2;
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

export class AbyssDomeGame {
  constructor(options = {}) {
    this.eventListeners = new Set();
    this.reset(options);
  }

  onEvent(listener) {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  _emit(type, payload = {}) {
    const evt = { type, time: this.elapsed, ...payload };
    this.recentEvents.push(evt);
    if (this.recentEvents.length > 48) this.recentEvents.shift();
    for (const fn of this.eventListeners) {
      fn(evt);
    }
  }

  reset({
    domeId = 'laser',
    daily = false,
    seed = null,
    dailyDate = new Date(),
  } = {}) {
    this.domeId = DOMES[domeId] ? domeId : 'laser';
    this.domeSpec = DOMES[this.domeId];
    this.daily = Boolean(daily);
    this.dailyKey = getDailyKey(dailyDate);
    this.seed = seed ?? (this.daily ? `daily-${this.dailyKey}` : `run-${Date.now()}-${Math.floor(Math.random() * 1e6)}`);
    this.rng = createRng(this.seed);
    this.combatRng = createRng(`${this.seed}-combat`);

    this.status = 'playing'; // 'playing' | 'victory' | 'defeat'
    this.victoryReason = null; // 'relics' | 'boss'
    this.endlessMode = false;
    this.paused = false;

    this.elapsed = 0;
    this.wave = 1;
    this.phase = PHASES.MINING;
    this.waveSpec = getWaveSpec(1);
    this.phaseTimer = this.waveSpec.miningTime;
    this.phaseDuration = this.waveSpec.miningTime;
    this.etaWarningTriggered = false;

    this.score = 0;
    this.totalKills = 0;
    this.tilesDug = 0;
    this.oresDeposited = 0;
    this.refineCounter = { iron: 0, cobalt: 0 };

    // Resources
    this.resources = {
      iron: 2,
      cobalt: 0,
      energy: 1,
    };

    // Upgrades
    this.upgradeLevels = {};
    for (const [id, spec] of Object.entries(UPGRADES)) {
      this.upgradeLevels[id] = spec.startLevel;
    }

    // Dome health & weapon state
    this.domeMaxHp = this.domeSpec.baseHp;
    this.domeHp = this.domeMaxHp;
    this.domeShield = 0;
    this.domeHitFlash = 0;
    this.domeReadyDelay = 0;

    this.aimAngle = -Math.PI / 2;
    this.aimTargetDist = 260;
    this.bladeAngle = -Math.PI / 2;
    this.firing = false;
    this.laserHeat = 0;
    this.laserBeam = null; // { x1, y1, x2, y2, overdrive, active }
    this.weaponCooldown = 0;
    this.overchargeCooldown = 0;
    this.arcZapCooldown = 0;
    this.autoTurretTimers = [0, 0];

    // Miner state
    this.miner = {
      x: WORLD.DOME_X,
      y: -14,
      vx: 0,
      vy: 0,
      radius: 11,
      facing: 1,
      carrying: [], // array of ore chunks { id, type, x, y }
      drillingTile: null, // { c, r, progress }
      inShaft: true,
      inDome: true,
      jetpackActive: false,
      hurtFlash: 0,
    };

    // Gadgets & Relics
    this.relicsFound = 0;
    this.activeGadgets = [];
    this.relicLocations = [];

    // Abilities
    this.sonarCooldown = 0;
    this.sonarPulses = []; // { x, y, radius, maxRadius, age, duration }
    this.warpCharges = this.getUpgradeStats('warp').chargesPerWave;
    this.warpEffects = []; // { x, y, age, duration }

    // Entities
    this.nextEntityId = 1;
    this.looseOres = []; // { id, type, x, y, vx, vy, age, claimedBy }
    this.drones = [];
    this.enemies = [];
    this.projectiles = []; // player flak & auto-turret tracers
    this.enemyProjectiles = []; // acid mortars
    this.explosions = []; // visual rings/beams/arcs
    this.particles = [];
    this.floatingTexts = [];
    this.spawnQueue = [];
    this.screenShake = 0;
    this.recentEvents = [];

    // Camera target (managed in engine so renderer stays pure)
    this.cameraY = -120;
    this.cameraTargetY = -120;

    // Input state
    this.input = {
      moveX: 0,
      moveY: 0,
      aimX: WORLD.DOME_X,
      aimY: -220,
      aimMode: 'pointer', // 'pointer' | 'keys'
      turretTurn: 0,
      fire: false,
    };

    // Generate deterministic world
    this._generateWorld();
    this._syncDrones();

    this.lastEta = this.computeReturnEta();
    this._emit('run_started', { domeId: this.domeId, daily: this.daily, seed: this.seed });
  }

  hasGadget(gadgetId) {
    return this.activeGadgets.some((g) => g.id === gadgetId);
  }

  getUpgradeStats(id) {
    const spec = UPGRADES[id];
    const lvl = this.upgradeLevels[id] ?? spec.startLevel;
    const idx = clamp(lvl - spec.startLevel, 0, spec.levels.length - 1);
    return spec.levels[idx];
  }

  getNextUpgradeCost(id) {
    const spec = UPGRADES[id];
    if (!spec) return null;
    const lvl = this.upgradeLevels[id] ?? spec.startLevel;
    if (lvl >= spec.maxLevel) return null;
    const nextIdx = lvl - spec.startLevel + 1;
    return spec.levels[nextIdx]?.cost || null;
  }

  canAfford(cost) {
    if (!cost) return false;
    return (
      this.resources.iron >= (cost.iron || 0) &&
      this.resources.cobalt >= (cost.cobalt || 0) &&
      this.resources.energy >= (cost.energy || 0)
    );
  }

  _spend(cost) {
    this.resources.iron -= cost.iron || 0;
    this.resources.cobalt -= cost.cobalt || 0;
    this.resources.energy -= cost.energy || 0;
  }

  purchaseUpgrade(id) {
    const spec = UPGRADES[id];
    if (!spec || this.status !== 'playing') return { ok: false, reason: 'invalid' };
    const lvl = this.upgradeLevels[id];
    if (lvl >= spec.maxLevel) return { ok: false, reason: 'maxed' };
    const cost = this.getNextUpgradeCost(id);
    if (!this.canAfford(cost)) return { ok: false, reason: 'insufficient' };

    this._spend(cost);
    this.upgradeLevels[id] = lvl + 1;
    const stats = this.getUpgradeStats(id);

    if (id === 'shield') {
      const prevMax = this.domeMaxHp;
      this.domeMaxHp = this.domeSpec.baseHp + stats.bonusHp;
      this.domeHp = Math.min(this.domeMaxHp, this.domeHp + (this.domeMaxHp - prevMax) + 20);
    } else if (id === 'drone') {
      this._syncDrones();
    } else if (id === 'warp') {
      this.warpCharges = Math.min(stats.chargesPerWave, this.warpCharges + 1);
    }

    this.score += 55;
    this._addFloatingText(WORLD.DOME_X, -76, `${spec.short} Lv.${this.upgradeLevels[id]}`, '#f6c76b');
    this._emit('upgrade_purchased', { id, level: this.upgradeLevels[id] });
    return { ok: true, level: this.upgradeLevels[id] };
  }

  repairDome() {
    if (this.status !== 'playing') return { ok: false, reason: 'ended' };
    if (this.domeHp >= this.domeMaxHp) return { ok: false, reason: 'full' };
    if (!this.canAfford(REPAIR_COST)) return { ok: false, reason: 'insufficient' };

    this._spend(REPAIR_COST);
    const heal = Math.round(this.domeMaxHp * REPAIR_COST.healRatio);
    this.domeHp = Math.min(this.domeMaxHp, this.domeHp + heal);
    this._addFloatingText(WORLD.DOME_X, -72, `修复 +${heal}`, '#2dd4bf');
    this._emit('dome_repaired', { heal, hp: this.domeHp });
    return { ok: true, heal };
  }

  _syncDrones() {
    const stats = this.getUpgradeStats('drone');
    while (this.drones.length < stats.count) {
      const idx = this.drones.length;
      this.drones.push({
        id: this.nextEntityId++,
        x: WORLD.DOME_X + (idx - 1) * 18,
        y: -10,
        vx: 0,
        vy: 0,
        state: 'idle', // 'idle' | 'seeking' | 'returning'
        targetOreId: null,
        path: [],
        carrying: [],
        hoverPhase: idx * 2.1,
      });
    }
  }

  // =========================================================================
  // Deterministic World Generation (25x34 Strata, Veins & 3 Relic Vaults)
  // =========================================================================
  _generateWorld() {
    const { COLS, ROWS, SHAFT_COL } = WORLD;
    this.grid = [];
    for (let r = 0; r < ROWS; r += 1) {
      const row = [];
      const stratum = getStratumForRow(r);
      for (let c = 0; c < COLS; c += 1) {
        row.push({
          c,
          r,
          type: TILE_TYPE.ROCK,
          stratumId: stratum.id,
          hp: stratum.hardness,
          maxHp: stratum.hardness,
          ore: ORE_TYPE.NONE,
          oreRichness: 1,
          visible: r === 0,
          sonarTimer: 0,
          relicIndex: -1,
          variant: Math.floor(this.rng() * 4),
        });
      }
      this.grid.push(row);
    }

    // Reinforced bedrock shoulders supporting the Dome foundation on surface row 0
    for (const c of [SHAFT_COL - 2, SHAFT_COL - 1, SHAFT_COL + 1, SHAFT_COL + 2]) {
      const tile = this.grid[0][c];
      tile.type = TILE_TYPE.BEDROCK;
      tile.hp = 9999;
      tile.maxHp = 9999;
      tile.visible = true;
    }

    // Pre-dug central magnetic entry shaft (rows 0..3) + welcoming starter alcove
    for (let r = 0; r <= 3; r += 1) {
      this._clearTileRaw(SHAFT_COL, r);
    }
    this._clearTileRaw(SHAFT_COL - 1, 3);
    this._clearTileRaw(SHAFT_COL + 1, 3);

    // Seed procedural organic ore veins across all 4 strata
    for (let r = 1; r < ROWS; r += 1) {
      const stratum = getStratumForRow(r);
      for (let c = 1; c < COLS - 1; c += 1) {
        const tile = this.grid[r][c];
        if (tile.type !== TILE_TYPE.ROCK || tile.ore !== ORE_TYPE.NONE) continue;
        const roll = this.rng();
        let ore = ORE_TYPE.NONE;
        let clusterSize = 2;
        if (roll < stratum.cobaltChance * 0.42) {
          ore = ORE_TYPE.COBALT;
          clusterSize = r >= 17 ? 3 : 2;
        } else if (roll < stratum.cobaltChance * 0.42 + stratum.energyChance * 0.44) {
          ore = ORE_TYPE.ENERGY;
          clusterSize = 2;
        } else if (roll < stratum.cobaltChance * 0.42 + stratum.energyChance * 0.44 + stratum.ironChance * 0.42) {
          ore = ORE_TYPE.IRON;
          clusterSize = 2 + Math.floor(this.rng() * 3);
        }
        if (ore !== ORE_TYPE.NONE) {
          this._growOreVein(c, r, ore, clusterSize, r >= 22 ? 2 : 1);
        }
      }
    }

    // Guarantee rich starter iron + energy veins right beside the entry alcove for instant feedback
    this._setGuaranteedOre(SHAFT_COL - 2, 3, ORE_TYPE.IRON, 1);
    this._setGuaranteedOre(SHAFT_COL - 2, 4, ORE_TYPE.IRON, 1);
    this._setGuaranteedOre(SHAFT_COL + 2, 3, ORE_TYPE.IRON, 1);
    this._setGuaranteedOre(SHAFT_COL + 2, 4, ORE_TYPE.IRON, 1);
    this._setGuaranteedOre(SHAFT_COL - 1, 5, ORE_TYPE.IRON, 1);
    this._setGuaranteedOre(SHAFT_COL + 1, 5, ORE_TYPE.ENERGY, 1);
    this._setGuaranteedOre(SHAFT_COL, 6, ORE_TYPE.IRON, 1);

    // Shuffle gadget deck deterministically and bury 3 Ancient Relic Vaults across strata 2..4
    const gadgetPool = [...RELIC_GADGETS];
    for (let i = gadgetPool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.rng() * (i + 1));
      [gadgetPool[i], gadgetPool[j]] = [gadgetPool[j], gadgetPool[i]];
    }
    this.relicGadgetDeck = gadgetPool;

    const relicBands = [
      { rowMin: 10, rowMax: 15, colSide: this.rng() < 0.5 ? -1 : 1 },
      { rowMin: 18, rowMax: 24, colSide: 0 },
      { rowMin: 27, rowMax: 32, colSide: 0 },
    ];
    relicBands[1].colSide = -relicBands[0].colSide;
    relicBands[2].colSide = this.rng() < 0.5 ? -1 : 1;

    this.relicLocations = [];
    for (let idx = 0; idx < WORLD.RELIC_GOAL; idx += 1) {
      const band = relicBands[idx];
      const r = band.rowMin + Math.floor(this.rng() * (band.rowMax - band.rowMin + 1));
      const offset = 3 + Math.floor(this.rng() * 7);
      const c = clamp(SHAFT_COL + band.colSide * offset, 2, COLS - 3);
      const tile = this.grid[r][c];
      const stratum = getStratumForRow(r);
      tile.type = TILE_TYPE.RELIC_VAULT;
      tile.ore = ORE_TYPE.NONE;
      tile.relicIndex = idx;
      tile.hp = Math.round(stratum.hardness * 1.45 * 10) / 10;
      tile.maxHp = tile.hp;
      this.relicLocations.push({ c, r, relicIndex: idx, gadgetId: this.relicGadgetDeck[idx].id, found: false });

      // Surround Relic Vault with a telltale pair of cobalt/iron escort veins
      const escortDirs = [[-1, 0], [1, 0], [0, 1]];
      for (const [dc, dr] of escortDirs) {
        const nt = this.getTile(c + dc, r + dr);
        if (nt && nt.type === TILE_TYPE.ROCK && nt.ore === ORE_TYPE.NONE) {
          nt.ore = idx === 0 ? ORE_TYPE.IRON : ORE_TYPE.COBALT;
          nt.oreRichness = idx >= 2 ? 2 : 1;
        }
      }
    }

    this._refreshInitialVisibility();
  }

  _setGuaranteedOre(c, r, ore, richness = 1) {
    const t = this.getTile(c, r);
    if (!t || t.type !== TILE_TYPE.ROCK) return;
    t.ore = ore;
    t.oreRichness = richness;
  }

  _growOreVein(startC, startR, ore, targetSize, richness) {
    let c = startC;
    let r = startR;
    for (let step = 0; step < targetSize; step += 1) {
      const t = this.getTile(c, r);
      if (!t || t.type !== TILE_TYPE.ROCK) break;
      t.ore = ore;
      t.oreRichness = richness;
      const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      const [dc, dr] = dirs[Math.floor(this.rng() * dirs.length)];
      c = clamp(c + dc, 1, WORLD.COLS - 2);
      r = clamp(r + dr, 1, WORLD.ROWS - 1);
    }
  }

  _clearTileRaw(c, r) {
    const t = this.getTile(c, r);
    if (!t) return;
    t.type = TILE_TYPE.EMPTY;
    t.ore = ORE_TYPE.NONE;
    t.hp = 0;
    t.visible = true;
  }

  _refreshInitialVisibility() {
    for (let r = 0; r < WORLD.ROWS; r += 1) {
      for (let c = 0; c < WORLD.COLS; c += 1) {
        if (this.grid[r][c].type === TILE_TYPE.EMPTY) {
          this._revealAround(c, r, 1);
        }
      }
    }
  }

  _revealAround(c, r, rad = 1) {
    for (let dr = -rad; dr <= rad; dr += 1) {
      for (let dc = -rad; dc <= rad; dc += 1) {
        const t = this.getTile(c + dc, r + dr);
        if (t) t.visible = true;
      }
    }
  }

  getTile(c, r) {
    if (r < 0 || r >= WORLD.ROWS || c < 0 || c >= WORLD.COLS) return null;
    return this.grid[r][c];
  }

  isSolid(c, r) {
    if (r < 0) return false; // open sky above asteroid crest
    if (c < 0 || c >= WORLD.COLS || r >= WORLD.ROWS) return true;
    return this.grid[r][c].type !== TILE_TYPE.EMPTY;
  }

  worldToTile(x, y) {
    return {
      c: Math.floor(x / WORLD.TILE),
      r: Math.floor(y / WORLD.TILE),
    };
  }

  tileCenter(c, r) {
    return {
      x: (c + 0.5) * WORLD.TILE,
      y: (r + 0.5) * WORLD.TILE,
    };
  }

  isMinerInDome() {
    return this.miner.y <= 18 && Math.abs(this.miner.x - WORLD.DOME_X) <= 58;
  }

  isPointInMagneticShaft(x, y) {
    const shaftStats = this.getUpgradeStats('shaft');
    if (y < -12) return false;
    if (Math.abs(x - WORLD.DOME_X) > shaftStats.magnetWidth * 0.5) return false;
    const row = Math.floor(Math.max(0, y) / WORLD.TILE);
    const tile = this.getTile(WORLD.SHAFT_COL, row);
    return !tile || tile.type === TILE_TYPE.EMPTY;
  }

  getDeepestShaftRow() {
    let deepest = 0;
    for (let r = 0; r < WORLD.ROWS; r += 1) {
      if (this.grid[r][WORLD.SHAFT_COL].type === TILE_TYPE.EMPTY) {
        deepest = r;
      } else {
        break;
      }
    }
    return deepest;
  }

  // =========================================================================
  // Live Return ETA Calculation (Criticism #2 Solution)
  // =========================================================================
  computeReturnEta() {
    if (this.isMinerInDome()) {
      return {
        eta: 0,
        margin: this.phaseTimer,
        state: 'in_dome',
        ratio: 0,
      };
    }

    const jet = this.getUpgradeStats('jetpack');
    const shaft = this.getUpgradeStats('shaft');
    const carryDrag = Math.min(0.26, this.miner.carrying.length * jet.dragPerOre);
    const horizSpeed = Math.max(85, jet.speed * (1 - carryDrag));
    const liftSpeed = jet.speed * shaft.liftMult;

    const horizDist = Math.abs(this.miner.x - WORLD.DOME_X);
    const vertDist = Math.max(0, this.miner.y - (-10));

    // Check fraction of vertical climb covered by open central shaft
    const minerRow = clamp(Math.floor(Math.max(0, this.miner.y) / WORLD.TILE), 0, WORLD.ROWS - 1);
    let openShaftRows = 0;
    for (let r = 0; r <= minerRow; r += 1) {
      if (this.grid[r][WORLD.SHAFT_COL].type === TILE_TYPE.EMPTY) {
        openShaftRows += 1;
      }
    }
    const shaftFraction = minerRow > 0 ? openShaftRows / (minerRow + 1) : 1;
    const shaftClimbDist = vertDist * shaftFraction;
    const regularClimbDist = vertDist * (1 - shaftFraction);

    const eta =
      horizDist / horizSpeed +
      shaftClimbDist / liftSpeed +
      regularClimbDist / horizSpeed +
      0.45; // small docking turn margin

    const roundedEta = Math.round(eta * 10) / 10;
    const margin = this.phaseTimer - roundedEta;
    let state = 'safe';
    if (margin <= 3.0) state = 'danger';
    else if (margin <= 7.0) state = 'caution';

    return {
      eta: roundedEta,
      margin,
      state,
      ratio: this.phaseDuration > 0 ? clamp(roundedEta / this.phaseDuration, 0, 1) : 0,
    };
  }

  // =========================================================================
  // Active Player Actions (Sonar, Warp, Ore Toss, Overcharge, Early Defense)
  // =========================================================================
  triggerSonar() {
    if (this.status !== 'playing' || this.phase !== PHASES.MINING) {
      return { ok: false, reason: 'phase' };
    }
    if (this.sonarCooldown > 0) {
      return { ok: false, reason: 'cooldown', remaining: this.sonarCooldown };
    }
    const stats = this.getUpgradeStats('sonar');
    this.sonarCooldown = stats.cooldown;
    const maxRadius = stats.radiusTiles * WORLD.TILE;

    this.sonarPulses.push({
      x: this.miner.x,
      y: this.miner.y,
      radius: 10,
      maxRadius,
      age: 0,
      duration: 0.72,
    });

    let oresRevealed = 0;
    let relicsRevealed = 0;
    for (let r = 0; r < WORLD.ROWS; r += 1) {
      for (let c = 0; c < WORLD.COLS; c += 1) {
        const tile = this.grid[r][c];
        if (tile.type === TILE_TYPE.EMPTY) continue;
        const center = this.tileCenter(c, r);
        const d = dist(this.miner.x, this.miner.y, center.x, center.y);
        if (d <= maxRadius) {
          if (tile.type === TILE_TYPE.RELIC_VAULT) {
            tile.sonarTimer = Math.max(tile.sonarTimer, stats.duration + 3.0);
            relicsRevealed += 1;
          } else if (tile.ore !== ORE_TYPE.NONE) {
            tile.sonarTimer = Math.max(tile.sonarTimer, stats.duration);
            oresRevealed += 1;
          } else if (d <= maxRadius * 0.55) {
            tile.visible = true;
          }
        }
      }
    }

    if (relicsRevealed > 0) {
      this._addFloatingText(this.miner.x, this.miner.y - 24, `声呐锁定远古遗物 ×${relicsRevealed}!`, '#f6c76b');
    } else if (oresRevealed > 0) {
      this._addFloatingText(this.miner.x, this.miner.y - 24, `发现矿脉 ×${oresRevealed}`, '#7dd3fc');
    } else {
      this._addFloatingText(this.miner.x, this.miner.y - 24, '声呐扫描完成', '#94a3b8');
    }

    this._emit('sonar_pulse', { oresRevealed, relicsRevealed, radius: maxRadius });
    return { ok: true, oresRevealed, relicsRevealed };
  }

  triggerWarpRecall() {
    if (this.status !== 'playing' || this.phase !== PHASES.MINING) {
      return { ok: false, reason: 'phase' };
    }
    if (this.warpCharges <= 0) {
      return { ok: false, reason: 'empty' };
    }
    if (this.isMinerInDome() && this.miner.carrying.length === 0) {
      return { ok: false, reason: 'already_in_dome' };
    }

    const fromX = this.miner.x;
    const fromY = this.miner.y;
    const warpStats = this.getUpgradeStats('warp');
    this.warpCharges -= 1;

    this.warpEffects.push({ x: fromX, y: fromY, age: 0, duration: 0.55 });
    this.warpEffects.push({ x: WORLD.DOME_X, y: -16, age: 0, duration: 0.6 });
    this._spawnParticles(fromX, fromY, '#38bdf8', 18, 120);

    this.miner.x = WORLD.DOME_X;
    this.miner.y = -16;
    this.miner.vx = 0;
    this.miner.vy = 0;
    this.miner.inDome = true;
    this.miner.inShaft = true;

    const deposited = this._depositMinerCargo();
    if (warpStats.bonusShield > 0) {
      this.domeShield = Math.max(this.domeShield, warpStats.bonusShield);
    }

    this._spawnParticles(WORLD.DOME_X, -16, '#7dd3fc', 20, 140);
    this._addFloatingText(WORLD.DOME_X, -52, deposited > 0 ? `紧急折跃归位 · 入库 ${deposited}` : '紧急折跃归位!', '#7dd3fc');
    this._emit('warp_recall', { deposited, remaining: this.warpCharges });
    return { ok: true, deposited, remaining: this.warpCharges };
  }

  tossCarriedOre() {
    if (this.status !== 'playing' || this.phase !== PHASES.MINING) {
      return { ok: false, count: 0 };
    }
    if (this.miner.carrying.length === 0) {
      return { ok: false, count: 0 };
    }
    const tossed = this.miner.carrying.splice(0, this.miner.carrying.length);
    const towardShaft = Math.abs(this.miner.x - WORLD.DOME_X) < WORLD.TILE * 4.5
      ? Math.sign(WORLD.DOME_X - this.miner.x) * 65
      : this.miner.vx * 0.25;

    tossed.forEach((item, idx) => {
      this.looseOres.push({
        id: item.id || this.nextEntityId++,
        type: item.type,
        x: this.miner.x + (idx - (tossed.length - 1) / 2) * 8,
        y: this.miner.y - 10,
        vx: towardShaft + (idx - (tossed.length - 1) / 2) * 18,
        vy: -345 - idx * 14,
        age: 0,
        pickupLock: 0.65,
        claimedBy: null,
      });
    });

    this._spawnParticles(this.miner.x, this.miner.y - 8, '#f6c76b', 10, 90);
    this._emit('ore_tossed', { count: tossed.length });
    return { ok: true, count: tossed.length };
  }

  startDefenseEarly() {
    if (this.status !== 'playing' || this.phase !== PHASES.MINING) return false;
    if (!this.isMinerInDome()) return false;
    this._depositMinerCargo();
    this.score += 45;
    this._enterDefensePhase();
    return true;
  }

  _computeClampedAimAngle(aimX, aimY) {
    const originX = WORLD.DOME_X;
    const originY = -44;
    let raw = Math.atan2(aimY - originY, aimX - originX);
    // Map left-lower quadrant angles (> PI/2) into continuous range below -PI
    if (raw > Math.PI / 2) {
      raw -= Math.PI * 2;
    }
    return clamp(raw, -Math.PI - 0.45, 0.45);
  }

  triggerOvercharge() {
    if (this.status !== 'playing' || this.phase !== PHASES.DEFENSE) {
      return { ok: false, reason: 'phase' };
    }
    if (this.overchargeCooldown > 0) {
      return { ok: false, reason: 'cooldown' };
    }
    const cost = this.domeSpec.overchargeCost;
    if (this.resources.energy < cost) {
      return { ok: false, reason: 'no_energy' };
    }
    this.resources.energy -= cost;
    this.overchargeCooldown = this.domeSpec.overchargeCd;

    const wStats = this.getUpgradeStats('weapon');
    const originX = WORLD.DOME_X;
    const originY = -44;
    if (this.input.aimMode === 'pointer') {
      this.aimAngle = this._computeClampedAimAngle(this.input.aimX, this.input.aimY);
      this.aimTargetDist = clamp(dist(originX, originY, this.input.aimX, this.input.aimY), 95, 450);
    }

    if (this.domeId === 'laser') {
      // Prism Sweep: blasts every enemy in a broad 75-degree cone + flushes heat
      const coneHalf = 0.68;
      const dmg = Math.round(78 * wStats.mult);
      for (const enemy of this.enemies) {
        if (enemy.dead) continue;
        const ang = Math.atan2(enemy.y - originY, enemy.x - originX);
        if (Math.abs(normalizeAngle(ang - this.aimAngle)) <= coneHalf) {
          this._damageEnemy(enemy, dmg, 'overcharge');
        }
      }
      this.laserHeat = 20;
      this.explosions.push({
        kind: 'prism_sweep',
        x: originX,
        y: originY,
        angle: this.aimAngle,
        coneHalf,
        radius: 560,
        age: 0,
        duration: 0.45,
        color: '#7dd3fc',
      });
    } else if (this.domeId === 'flak') {
      // 5-shell Cluster Barrage fan
      for (let i = -2; i <= 2; i += 1) {
        const ang = clamp(this.aimAngle + i * 0.16, -Math.PI - 0.35, 0.35);
        const speed = 440;
        this.projectiles.push({
          id: this.nextEntityId++,
          kind: 'flak',
          x: originX + Math.cos(ang) * 44,
          y: originY + Math.sin(ang) * 44,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          targetDist: clamp(this.aimTargetDist + Math.abs(i) * 28, 110, 440),
          traveled: 0,
          damage: Math.round(48 * wStats.mult),
          blastRadius: Math.round(92 * wStats.scale),
          knockback: 185,
          color: '#fde68a',
        });
      }
    } else if (this.domeId === 'arc') {
      // 360° EMP Ring Slash: clears enemy projectiles + zaps all enemies
      const ringRadius = Math.round(310 * wStats.scale);
      const dmg = Math.round(74 * wStats.mult);
      this.enemyProjectiles.length = 0;
      for (const enemy of this.enemies) {
        if (enemy.dead) continue;
        if (dist(originX, originY, enemy.x, enemy.y) <= ringRadius + enemy.radius) {
          this._damageEnemy(enemy, dmg, 'overcharge');
          enemy.stunTimer = Math.max(enemy.stunTimer, 0.8);
        }
      }
      this.explosions.push({
        kind: 'emp_ring',
        x: originX,
        y: originY,
        radius: ringRadius,
        age: 0,
        duration: 0.48,
        color: '#2dd4bf',
      });
    }

    this.screenShake = Math.max(this.screenShake, 8);
    this._addFloatingText(originX, -110, `${this.domeSpec.overchargeName}!`, this.domeSpec.accentHi);
    this._emit('overcharge_used', { domeId: this.domeId });
    return { ok: true };
  }

  continueEndless() {
    if (this.status !== 'victory') return false;
    this.endlessMode = true;
    this.status = 'playing';
    this.victoryReason = null;
    if (this.phase === PHASES.DEFENSE && this.enemies.length === 0 && this.spawnQueue.length === 0) {
      this._finishDefenseWave();
    }
    this._emit('endless_continued', { wave: this.wave });
    return true;
  }

  // =========================================================================
  // Main Fixed-Timestep Update Loop
  // =========================================================================
  step(rawDt) {
    if (this.paused || this.status !== 'playing') return;
    const dt = clamp(rawDt, 0, 0.05);
    this.elapsed += dt;
    this.screenShake = Math.max(0, this.screenShake - dt * 24);
    this.domeHitFlash = Math.max(0, this.domeHitFlash - dt * 3.5);
    this.sonarCooldown = Math.max(0, this.sonarCooldown - dt);
    this.overchargeCooldown = Math.max(0, this.overchargeCooldown - dt);

    this._updateEffects(dt);

    if (this.phase === PHASES.MINING) {
      this._stepMiningPhase(dt);
    } else {
      this._stepDefensePhase(dt);
    }

    // Smooth camera tracking
    if (this.phase === PHASES.MINING) {
      this.cameraTargetY = clamp(this.miner.y - 210, -210, WORLD.HEIGHT - 360);
    } else {
      this.cameraTargetY = -305;
    }
    this.cameraY += (this.cameraTargetY - this.cameraY) * Math.min(1, dt * 6.5);
  }

  _stepMiningPhase(dt) {
    this.phaseTimer = Math.max(0, this.phaseTimer - dt);
    this._updateMiner(dt);
    this._updateLooseOres(dt);
    this._updateDrones(dt);

    // Decay sonar reveal timers
    for (let r = 0; r < WORLD.ROWS; r += 1) {
      for (let c = 0; c < WORLD.COLS; c += 1) {
        if (this.grid[r][c].sonarTimer > 0) {
          this.grid[r][c].sonarTimer = Math.max(0, this.grid[r][c].sonarTimer - dt);
        }
      }
    }

    // Live Return ETA & Warning Chime (Criticism #2)
    this.lastEta = this.computeReturnEta();
    if (this.lastEta.state === 'danger' && !this.etaWarningTriggered) {
      this.etaWarningTriggered = true;
      this._emit('eta_warning', { eta: this.lastEta.eta, timeLeft: this.phaseTimer });
    }

    if (this.phaseTimer <= 0) {
      this._enterDefensePhase();
    }
  }

  _updateMiner(dt) {
    const miner = this.miner;
    const jet = this.getUpgradeStats('jetpack');
    const shaft = this.getUpgradeStats('shaft');

    let ix = clamp(this.input.moveX, -1, 1);
    let iy = clamp(this.input.moveY, -1, 1);
    const mag = Math.hypot(ix, iy);
    if (mag > 1) {
      ix /= mag;
      iy /= mag;
    }

    miner.inShaft = this.isPointInMagneticShaft(miner.x, miner.y);
    miner.inDome = this.isMinerInDome();
    miner.jetpackActive = mag > 0.1 || (miner.inShaft && iy < 0);

    if (Math.abs(ix) > 0.1) {
      miner.facing = ix > 0 ? 1 : -1;
    }

    // Gentle cargo weight penalty (capped at 26%, ignored during shaft boost!)
    const carryDrag = Math.min(0.26, miner.carrying.length * jet.dragPerOre);
    const speedX = jet.speed * (1 - carryDrag);
    let speedY = jet.speed * (1 - carryDrag);

    // Magnetic Central Shaft rapid ascent (Criticism #1 fix!)
    let shaftBoostVy = 0;
    if (miner.inShaft && iy < -0.05) {
      speedY = jet.speed * shaft.liftMult;
    } else if (miner.inShaft && Math.abs(iy) <= 0.05 && miner.y > -10) {
      // Gentle magnetic hover assist upward when idle inside shaft
      shaftBoostVy = -38;
    }

    const targetVx = ix * speedX;
    const targetVy = iy * speedY + shaftBoostVy;
    const accel = 13.5;
    miner.vx += (targetVx - miner.vx) * Math.min(1, dt * accel);
    miner.vy += (targetVy - miner.vy) * Math.min(1, dt * accel);

    // Move & resolve circle-vs-tile collision
    const prevX = miner.x;
    const prevY = miner.y;
    miner.x = clamp(miner.x + miner.vx * dt, miner.radius + 2, WORLD.WIDTH - miner.radius - 2);
    this._resolveMinerAxis('x');
    miner.y = clamp(miner.y + miner.vy * dt, -36, WORLD.HEIGHT - miner.radius - 2);
    this._resolveMinerAxis('y');

    // Keep miner inside the Dome enclosure when above surface (y < 0)
    if (miner.y < 0) {
      const dx = miner.x - WORLD.DOME_X;
      const maxX = 52;
      if (Math.abs(dx) > maxX) {
        miner.x = WORLD.DOME_X + Math.sign(dx) * maxX;
        miner.vx = 0;
      }
    }

    // Auto-drilling when pushing into adjacent rock
    miner.drillingTile = null;
    if (mag > 0.15 && miner.y > -8) {
      const probeDist = miner.radius + 8;
      const target = this._findDrillTarget(miner.x, miner.y, ix, iy, probeDist);
      if (target) {
        this._drillTile(target, dt);
        // Subtle drill vibration feedback
        if (Math.abs(miner.x - prevX) < 0.5 && Math.abs(miner.y - prevY) < 0.5) {
          this.screenShake = Math.max(this.screenShake, 0.8);
        }
      }
    }

    // Auto-pickup nearby loose ore chunks up to carryCap
    for (let i = this.looseOres.length - 1; i >= 0; i -= 1) {
      const ore = this.looseOres[i];
      if (ore.pickupLock > 0 || ore.claimedBy !== null) continue;
      if (miner.carrying.length >= jet.carryCap) break;
      const d = dist(miner.x, miner.y, ore.x, ore.y);
      if (d <= 28) {
        this.looseOres.splice(i, 1);
        miner.carrying.push({ id: ore.id, type: ore.type, x: ore.x, y: ore.y });
        this._emit('ore_pickup', { oreType: ore.type, carrying: miner.carrying.length });
      }
    }

    // Update trailing cargo positions smoothly behind miner
    miner.carrying.forEach((item, idx) => {
      const tx = miner.x - miner.facing * (10 + idx * 4) + Math.sin(this.elapsed * 5 + idx) * 2.5;
      const ty = miner.y + 10 + idx * 6;
      item.x += (tx - item.x) * Math.min(1, dt * 14);
      item.y += (ty - item.y) * Math.min(1, dt * 14);
    });

    // Deposit carried ore when entering Dome Hopper zone
    miner.inDome = this.isMinerInDome();
    if (miner.inDome && miner.carrying.length > 0) {
      this._depositMinerCargo();
    }
  }

  _resolveMinerAxis(axis) {
    const m = this.miner;
    const minC = Math.floor((m.x - m.radius) / WORLD.TILE);
    const maxC = Math.floor((m.x + m.radius) / WORLD.TILE);
    const minR = Math.floor((m.y - m.radius) / WORLD.TILE);
    const maxR = Math.floor((m.y + m.radius) / WORLD.TILE);

    for (let r = minR; r <= maxR; r += 1) {
      for (let c = minC; c <= maxC; c += 1) {
        if (!this.isSolid(c, r)) continue;
        const left = c * WORLD.TILE;
        const right = left + WORLD.TILE;
        const top = r * WORLD.TILE;
        const bottom = top + WORLD.TILE;
        const nearestX = clamp(m.x, left, right);
        const nearestY = clamp(m.y, top, bottom);
        const dx = m.x - nearestX;
        const dy = m.y - nearestY;
        const dSq = dx * dx + dy * dy;
        if (dSq < m.radius * m.radius) {
          const d = Math.sqrt(dSq);
          if (d > 0.0001) {
            const overlap = m.radius - d;
            if (axis === 'x') {
              m.x += (dx / d) * overlap;
              m.vx = 0;
            } else {
              m.y += (dy / d) * overlap;
              m.vy = 0;
            }
          } else if (axis === 'x') {
            m.x = m.vx >= 0 ? left - m.radius : right + m.radius;
            m.vx = 0;
          } else {
            m.y = m.vy >= 0 ? top - m.radius : bottom + m.radius;
            m.vy = 0;
          }
        }
      }
    }
  }

  _findDrillTarget(x, y, ix, iy, probeDist) {
    const candidates = [
      { px: x + ix * probeDist, py: y + iy * probeDist },
      { px: x + Math.sign(ix) * probeDist, py: y },
      { px: x, py: y + Math.sign(iy) * probeDist },
    ];
    for (const pt of candidates) {
      const { c, r } = this.worldToTile(pt.px, pt.py);
      const tile = this.getTile(c, r);
      if (tile && (tile.type === TILE_TYPE.ROCK || tile.type === TILE_TYPE.RELIC_VAULT)) {
        return tile;
      }
    }
    return null;
  }

  _drillTile(tile, dt) {
    const drillStats = this.getUpgradeStats('drill');
    tile.hp -= drillStats.power * dt;
    this.miner.drillingTile = {
      c: tile.c,
      r: tile.r,
      progress: clamp(1 - tile.hp / tile.maxHp, 0, 1),
    };

    if (this.rng() < 0.45) {
      const center = this.tileCenter(tile.c, tile.r);
      const color = tile.type === TILE_TYPE.RELIC_VAULT ? '#f6c76b' : '#cbd5e1';
      this._spawnParticles(center.x, center.y, color, 2, 75);
    }

    if (tile.hp <= 0) {
      this._breakTile(tile, true);
    }
  }

  _breakTile(tile, triggerChain = false) {
    const wasRelic = tile.type === TILE_TYPE.RELIC_VAULT;
    const relicIndex = tile.relicIndex;
    const oreType = tile.ore;
    const richness = tile.oreRichness || 1;
    const center = this.tileCenter(tile.c, tile.r);
    const stratum = getStratumForRow(tile.r);

    tile.type = TILE_TYPE.EMPTY;
    tile.ore = ORE_TYPE.NONE;
    tile.hp = 0;
    tile.sonarTimer = 0;
    this.tilesDug += 1;
    this.score += 5;

    this._revealAround(tile.c, tile.r, 1);
    this._spawnParticles(center.x, center.y, stratum.edge, 10, 110);
    this._emit('tile_broken', { c: tile.c, r: tile.r, oreType, wasRelic });

    // Spawn loose ore chunks
    if (oreType !== ORE_TYPE.NONE) {
      const spec = ORE_SPECS[oreType];
      for (let i = 0; i < richness; i += 1) {
        this.looseOres.push({
          id: this.nextEntityId++,
          type: oreType,
          x: center.x + (i - (richness - 1) / 2) * 8,
          y: center.y,
          vx: (this.rng() - 0.5) * 48,
          vy: -40 - this.rng() * 30,
          age: 0,
          pickupLock: 0.12,
          claimedBy: null,
        });
      }
      this._spawnParticles(center.x, center.y, spec.glow, 8, 95);
    }

    // Relic Vault unlocked!
    if (wasRelic && relicIndex >= 0) {
      this._unlockRelic(relicIndex, center.x, center.y);
    }

    // Chain Drill relic gadget shockwave
    if (triggerChain && this.hasGadget('chain_drill')) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dc, dr] of dirs) {
        const nt = this.getTile(tile.c + dc, tile.r + dr);
        if (nt && nt.type === TILE_TYPE.ROCK) {
          nt.hp -= nt.maxHp * 0.45;
          if (nt.hp <= 0) {
            this._breakTile(nt, false);
          }
        }
      }
    }
  }

  _unlockRelic(relicIndex, x, y) {
    const loc = this.relicLocations.find((l) => l.relicIndex === relicIndex);
    if (loc) loc.found = true;
    const gadget = this.relicGadgetDeck[relicIndex] || RELIC_GADGETS[relicIndex % RELIC_GADGETS.length];
    this.relicsFound += 1;
    if (gadget && !this.hasGadget(gadget.id)) {
      this.activeGadgets.push(gadget);
      if (gadget.id === 'orbital_shield') {
        this.domeShield = Math.max(this.domeShield, 60);
      }
    }

    this.score += 420;
    this.screenShake = Math.max(this.screenShake, 9);
    this._spawnParticles(x, y, '#f6c76b', 28, 175);
    this._addFloatingText(x, y - 16, `遗物觉醒 · ${gadget ? gadget.name : '远古遗物'}!`, '#fde68a');
    this._emit('relic_found', { relicIndex, relicsFound: this.relicsFound, gadget });

    if (this.relicsFound >= WORLD.RELIC_GOAL && !this.endlessMode) {
      this.status = 'victory';
      this.victoryReason = 'relics';
      this.score += 1000;
      this._emit('victory', { reason: 'relics', wave: this.wave, score: this.score });
    }
  }

  _depositOreType(oreType, sourceX = WORLD.DOME_X, sourceY = -12) {
    const spec = ORE_SPECS[oreType];
    if (!spec) return;
    let amount = 1;
    if (this.hasGadget('double_refine') && (oreType === ORE_TYPE.IRON || oreType === ORE_TYPE.COBALT)) {
      const key = oreType === ORE_TYPE.IRON ? 'iron' : 'cobalt';
      this.refineCounter[key] += 1;
      if (this.refineCounter[key] % 2 === 0) {
        amount = 2;
      }
    }
    this.resources[spec.id] += amount;
    this.oresDeposited += amount;
    this.score += spec.score * amount;
    this._addFloatingText(sourceX, sourceY - 12, `+${amount} ${spec.short}`, spec.glow);
    this._emit('ore_deposited', { oreType, amount });
  }

  _depositMinerCargo() {
    const count = this.miner.carrying.length;
    if (count === 0) return 0;
    const batch = this.miner.carrying.splice(0, count);
    batch.forEach((item, i) => {
      this._depositOreType(item.type, WORLD.DOME_X + (i - (count - 1) / 2) * 14, -20);
    });
    return count;
  }

  _updateLooseOres(dt) {
    const shaft = this.getUpgradeStats('shaft');
    for (let i = this.looseOres.length - 1; i >= 0; i -= 1) {
      const ore = this.looseOres[i];
      ore.age += dt;
      if (ore.pickupLock > 0) ore.pickupLock = Math.max(0, ore.pickupLock - dt);
      if (ore.claimedBy !== null) continue; // carried by a Haul Drone

      const inShaft = this.isPointInMagneticShaft(ore.x, ore.y);
      if (inShaft) {
        // Magnetic shaft automatically lifts loose/tossed ores straight into the Dome Hopper!
        ore.vx += (WORLD.DOME_X - ore.x) * Math.min(1, dt * 8);
        ore.vy += (-shaft.oreLiftSpeed - ore.vy) * Math.min(1, dt * 7);
      } else {
        ore.vy += 290 * dt; // gentle gravity
        ore.vx *= Math.pow(0.18, dt);
      }

      // Advance X
      const nextX = clamp(ore.x + ore.vx * dt, 8, WORLD.WIDTH - 8);
      const tx = this.worldToTile(nextX, ore.y);
      if (!this.isSolid(tx.c, tx.r)) {
        ore.x = nextX;
      } else {
        ore.vx *= -0.35;
      }

      // Advance Y
      const nextY = clamp(ore.y + ore.vy * dt, -14, WORLD.HEIGHT - 8);
      const ty = this.worldToTile(ore.x, nextY + (ore.vy > 0 ? 6 : -6));
      if (!this.isSolid(ty.c, ty.r)) {
        ore.y = nextY;
      } else {
        ore.vy = ore.vy > 0 ? 0 : Math.abs(ore.vy) * 0.25;
      }

      // Hopper intake at surface shaft collar!
      if (ore.y <= 14 && Math.abs(ore.x - WORLD.DOME_X) <= 52) {
        this.looseOres.splice(i, 1);
        this._depositOreType(ore.type, WORLD.DOME_X, -14);
      }
    }
  }

  // =========================================================================
  // Autonomous Haul Drone AI with BFS Tunnel Navigation (Criticism #1)
  // =========================================================================
  _findTunnelPath(startX, startY, goalX, goalY) {
    const start = this.worldToTile(startX, Math.max(0, startY));
    const goal = this.worldToTile(goalX, Math.max(0, goalY));
    const sc = clamp(start.c, 0, WORLD.COLS - 1);
    const sr = clamp(start.r, 0, WORLD.ROWS - 1);
    const gc = clamp(goal.c, 0, WORLD.COLS - 1);
    const gr = clamp(goal.r, 0, WORLD.ROWS - 1);

    if (sc === gc && sr === gr) return [{ x: goalX, y: goalY }];

    const key = (c, r) => r * WORLD.COLS + c;
    const startKey = key(sc, sr);
    const goalKey = key(gc, gr);

    const visited = new Uint8Array(WORLD.COLS * WORLD.ROWS);
    const parent = new Int32Array(WORLD.COLS * WORLD.ROWS).fill(-1);
    const queue = [startKey];
    visited[startKey] = 1;
    let head = 0;
    let found = false;

    const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    while (head < queue.length) {
      const cur = queue[head++];
      if (cur === goalKey) {
        found = true;
        break;
      }
      const cr = Math.floor(cur / WORLD.COLS);
      const cc = cur % WORLD.COLS;
      for (const [dc, dr] of dirs) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= WORLD.COLS || nr < 0 || nr >= WORLD.ROWS) continue;
        const nk = key(nc, nr);
        if (visited[nk]) continue;
        if (this.grid[nr][nc].type !== TILE_TYPE.EMPTY) continue;
        visited[nk] = 1;
        parent[nk] = cur;
        queue.push(nk);
      }
    }

    if (!found) return null;
    const pts = [];
    let node = goalKey;
    while (node !== -1 && node !== startKey) {
      const nr = Math.floor(node / WORLD.COLS);
      const nc = node % WORLD.COLS;
      pts.push(this.tileCenter(nc, nr));
      node = parent[node];
    }
    pts.reverse();
    pts.push({ x: goalX, y: goalY });
    return pts;
  }

  _updateDrones(dt) {
    const stats = this.getUpgradeStats('drone');
    if (stats.count <= 0) return;

    for (const drone of this.drones) {
      drone.hoverPhase += dt * 4.5;

      if (drone.state === 'idle') {
        // Hover smoothly near Dome Hopper while looking for unclaimed loose ores
        const homeX = WORLD.DOME_X + Math.sin(drone.hoverPhase * 0.6) * 26;
        const homeY = -12 + Math.cos(drone.hoverPhase) * 4;
        drone.x += (homeX - drone.x) * Math.min(1, dt * 5);
        drone.y += (homeY - drone.y) * Math.min(1, dt * 5);

        const target = this._pickOreForDrone(drone);
        if (target) {
          const path = this._findTunnelPath(drone.x, Math.max(4, drone.y), target.x, target.y);
          if (path) {
            target.claimedBy = drone.id;
            drone.targetOreId = target.id;
            drone.path = path;
            drone.state = 'seeking';
          }
        }
      } else if (drone.state === 'seeking') {
        const target = this.looseOres.find((o) => o.id === drone.targetOreId);
        if (!target) {
          drone.targetOreId = null;
          drone.state = drone.carrying.length > 0 ? 'returning' : 'idle';
          if (drone.state === 'returning') {
            drone.path = this._findTunnelPath(drone.x, Math.max(4, drone.y), WORLD.DOME_X, 6) || [{ x: WORLD.DOME_X, y: -12 }];
          }
          continue;
        }

        this._moveDroneAlongPath(drone, stats.speed, dt);
        if (dist(drone.x, drone.y, target.x, target.y) <= 20) {
          const idx = this.looseOres.indexOf(target);
          if (idx >= 0) this.looseOres.splice(idx, 1);
          drone.carrying.push({ id: target.id, type: target.type });
          drone.targetOreId = null;

          // Grab any adjacent loose ores up to drone capacity!
          for (let i = this.looseOres.length - 1; i >= 0 && drone.carrying.length < stats.capacity; i -= 1) {
            const extra = this.looseOres[i];
            if (extra.claimedBy === null && dist(drone.x, drone.y, extra.x, extra.y) <= 46) {
              this.looseOres.splice(i, 1);
              drone.carrying.push({ id: extra.id, type: extra.type });
            }
          }

          drone.state = 'returning';
          drone.path = this._findTunnelPath(drone.x, Math.max(4, drone.y), WORLD.DOME_X, 6) || [{ x: WORLD.DOME_X, y: -12 }];
        }
      } else if (drone.state === 'returning') {
        this._moveDroneAlongPath(drone, stats.speed * 1.12, dt);
        if (drone.path.length === 0 || (drone.y <= 16 && Math.abs(drone.x - WORLD.DOME_X) <= 36)) {
          const batch = drone.carrying.splice(0, drone.carrying.length);
          for (const item of batch) {
            this._depositOreType(item.type, drone.x, -16);
          }
          drone.state = 'idle';
          drone.path = [];
        }
      }
    }
  }

  _pickOreForDrone(drone) {
    let best = null;
    let bestDist = Infinity;
    for (const ore of this.looseOres) {
      if (ore.claimedBy !== null) continue;
      const d = dist(drone.x, drone.y, ore.x, ore.y);
      if (d < bestDist) {
        bestDist = d;
        best = ore;
      }
    }
    return best;
  }

  _moveDroneAlongPath(drone, speed, dt) {
    if (!drone.path || drone.path.length === 0) return;
    const wp = drone.path[0];
    const dx = wp.x - drone.x;
    const dy = wp.y - drone.y;
    const d = Math.hypot(dx, dy);
    const step = speed * dt;
    if (d <= step + 4) {
      drone.x = wp.x;
      drone.y = wp.y;
      drone.path.shift();
    } else {
      drone.vx = (dx / d) * speed;
      drone.vy = (dy / d) * speed;
      drone.x += drone.vx * dt;
      drone.y += drone.vy * dt;
    }
  }

  // =========================================================================
  // Phase 2: Dome Defense & Combat
  // =========================================================================
  _enterDefensePhase() {
    this.phase = PHASES.DEFENSE;
    this.etaWarningTriggered = false;
    this.laserBeam = null;

    // Auto-winch miner back into cockpit if still underground (brief 1.1s docking delay if deep)
    const wasOutside = !this.isMinerInDome();
    if (wasOutside) {
      this.domeReadyDelay = this.miner.y > WORLD.TILE * 8 ? 1.1 : 0.45;
      this.miner.x = WORLD.DOME_X;
      this.miner.y = -16;
      this.miner.vx = 0;
      this.miner.vy = 0;
      this.miner.inDome = true;
      this._depositMinerCargo();
    } else {
      this.domeReadyDelay = 0;
    }

    // Recharge Orbital Shield relic if owned
    if (this.hasGadget('orbital_shield')) {
      this.domeShield = Math.max(this.domeShield, 60);
    }

    // Build deterministic spawn queue for this wave
    this.waveSpec = getWaveSpec(this.wave);
    this.spawnQueue = [];
    let cursor = 0.6;
    for (const group of this.waveSpec.spawns) {
      let t = cursor;
      for (let i = 0; i < group.count; i += 1) {
        this.spawnQueue.push({
          type: group.type,
          time: t,
          side: this.combatRng() < 0.5 ? -1 : 1,
          hpScale: this.waveSpec.hpScale || 1,
        });
        t += group.gap;
      }
      cursor += 1.4;
    }
    this.spawnQueue.sort((a, b) => a.time - b.time);
    this.waveDefenseElapsed = 0;

    this._emit('phase_defense', {
      wave: this.wave,
      title: this.waveSpec.title,
      boss: Boolean(this.waveSpec.boss),
      wasOutside,
    });
  }

  _stepDefensePhase(dt) {
    this.waveDefenseElapsed += dt;
    if (this.domeReadyDelay > 0) {
      this.domeReadyDelay = Math.max(0, this.domeReadyDelay - dt);
    }

    // Keep drones ferrying any loose ore even while defending!
    this._updateLooseOres(dt);
    this._updateDrones(dt);

    // Process spawn queue
    while (this.spawnQueue.length > 0 && this.spawnQueue[0].time <= this.waveDefenseElapsed) {
      const next = this.spawnQueue.shift();
      this._spawnEnemy(next.type, next.side, next.hpScale);
    }

    // Update turret aim
    const originX = WORLD.DOME_X;
    const originY = -44;
    if (this.input.aimMode === 'keys' && Math.abs(this.input.turretTurn) > 0.01) {
      this.aimAngle = clamp(this.aimAngle + this.input.turretTurn * 2.4 * dt, -Math.PI - 0.42, 0.42);
    } else if (this.input.aimMode === 'pointer') {
      this.aimAngle = this._computeClampedAimAngle(this.input.aimX, this.input.aimY);
      this.aimTargetDist = clamp(dist(originX, originY, this.input.aimX, this.input.aimY), 95, 450);
    }

    // Fire dome primary weapon
    this.firing = Boolean(this.input.fire) && this.domeReadyDelay <= 0;
    this._updateDomeWeapon(dt, originX, originY);
    this._updateAutoTurrets(dt);
    this._updateProjectiles(dt);
    this._updateEnemies(dt);
    this._updateEnemyProjectiles(dt);

    // Check wave completion
    if (this.status === 'playing' && this.spawnQueue.length === 0 && this.enemies.length === 0) {
      this._finishDefenseWave();
    }
  }

  _spawnEnemy(type, side = 1, hpScale = 1, overridePos = null) {
    const spec = ENEMY_SPECS[type];
    if (!spec) return null;

    let x = overridePos ? overridePos.x : (side < 0 ? 18 : WORLD.WIDTH - 18);
    let y = overridePos ? overridePos.y : -16;
    if (!overridePos && spec.flying) {
      y = spec.boss ? -250 : (-135 - this.combatRng() * 195);
      if (spec.boss) {
        x = WORLD.DOME_X + side * 260;
      }
    }

    const scaledHp = Math.round(spec.hp * hpScale);
    const enemy = {
      id: this.nextEntityId++,
      type,
      name: spec.name,
      x,
      y,
      vx: 0,
      vy: 0,
      hp: scaledHp,
      maxHp: scaledHp,
      speed: spec.speed,
      damage: spec.damage,
      attackInterval: spec.attackInterval,
      attackTimer: spec.ranged ? 1.6 : 0.4,
      radius: spec.radius,
      score: spec.score,
      flying: Boolean(spec.flying),
      ranged: Boolean(spec.ranged),
      standoff: spec.standoff || 0,
      splitsInto: spec.splitsInto || 0,
      boss: Boolean(spec.boss),
      color: spec.color,
      accent: spec.accent,
      side,
      age: 0,
      hitFlash: 0,
      stunTimer: 0,
      summonTimer: 5.5,
      dead: false,
    };
    this.enemies.push(enemy);
    return enemy;
  }

  _updateDomeWeapon(dt, originX, originY) {
    const wStats = this.getUpgradeStats('weapon');
    this.weaponCooldown = Math.max(0, this.weaponCooldown - dt);
    this.arcZapCooldown = Math.max(0, this.arcZapCooldown - dt);
    this.laserBeam = null;

    if (this.domeId === 'laser') {
      if (this.firing) {
        this.laserHeat = clamp(this.laserHeat + dt * 26, 0, 100);
        const overdrive = this.laserHeat >= 55;
        const maxLen = 540;
        const endX = originX + Math.cos(this.aimAngle) * maxLen;
        const endY = originY + Math.sin(this.aimAngle) * maxLen;
        const beamRadius = (overdrive ? 15 : 10) * wStats.scale;
        const dps = (overdrive ? 66 : 45) * wStats.mult;
        const maxHits = overdrive ? 3 : 1;

        const hits = [];
        for (const enemy of this.enemies) {
          if (enemy.dead) continue;
          const dSq = pointToSegmentDistSq(enemy.x, enemy.y, originX, originY, endX, endY);
          const hitR = enemy.radius + beamRadius;
          if (dSq <= hitR * hitR) {
            hits.push({ enemy, d: dist(originX, originY, enemy.x, enemy.y) });
          }
        }
        hits.sort((a, b) => a.d - b.d);

        let beamEndX = endX;
        let beamEndY = endY;
        const struck = hits.slice(0, maxHits);
        for (const h of struck) {
          this._damageEnemy(h.enemy, dps * dt, 'laser');
        }
        if (struck.length > 0 && !overdrive) {
          beamEndX = struck[0].enemy.x;
          beamEndY = struck[0].enemy.y;
          if (this.rng() < 0.4) {
            this._spawnParticles(beamEndX, beamEndY, '#7dd3fc', 2, 85);
          }
        }

        this.laserBeam = {
          x1: originX + Math.cos(this.aimAngle) * 34,
          y1: originY + Math.sin(this.aimAngle) * 34,
          x2: beamEndX,
          y2: beamEndY,
          overdrive,
          active: true,
        };
      } else {
        this.laserHeat = Math.max(0, this.laserHeat - dt * 36);
      }
    } else if (this.domeId === 'flak') {
      if (this.firing && this.weaponCooldown <= 0) {
        this.weaponCooldown = 0.42;
        const speed = 470;
        this.projectiles.push({
          id: this.nextEntityId++,
          kind: 'flak',
          x: originX + Math.cos(this.aimAngle) * 40,
          y: originY + Math.sin(this.aimAngle) * 40,
          vx: Math.cos(this.aimAngle) * speed,
          vy: Math.sin(this.aimAngle) * speed,
          targetDist: this.aimTargetDist,
          traveled: 0,
          damage: Math.round(38 * wStats.mult),
          blastRadius: Math.round(78 * wStats.scale),
          knockback: 145,
          color: '#f6c76b',
        });
        this._emit('weapon_fire', { domeId: 'flak' });
      }
    } else if (this.domeId === 'arc') {
      // Smoothly sweep orbital blade toward aimAngle
      const diff = normalizeAngle(this.aimAngle - this.bladeAngle);
      const sweepSpeed = 10.5;
      this.bladeAngle = clamp(this.bladeAngle + clamp(diff, -sweepSpeed * dt, sweepSpeed * dt), -Math.PI - 0.35, 0.35);

      const bladeReach = Math.round(132 * wStats.scale);
      const bladeHalfArc = 0.44;
      const bladeDps = 68 * wStats.mult;

      // Blade slices enemies & automatically intercepts enemy mortar projectiles!
      for (const enemy of this.enemies) {
        if (enemy.dead) continue;
        const d = dist(originX, originY, enemy.x, enemy.y);
        if (d <= bladeReach + enemy.radius) {
          const ang = Math.atan2(enemy.y - originY, enemy.x - originX);
          if (Math.abs(normalizeAngle(ang - this.bladeAngle)) <= bladeHalfArc + 0.14) {
            this._damageEnemy(enemy, bladeDps * dt, 'arc');
          }
        }
      }

      // Intercept incoming acid projectiles cleanly on contact with blade sweep!
      for (let i = this.enemyProjectiles.length - 1; i >= 0; i -= 1) {
        const p = this.enemyProjectiles[i];
        const d = dist(originX, originY, p.x, p.y);
        if (d <= bladeReach + 14) {
          const ang = Math.atan2(p.y - originY, p.x - originX);
          if (Math.abs(normalizeAngle(ang - this.bladeAngle)) <= bladeHalfArc + 0.28) {
            this._spawnParticles(p.x, p.y, '#99f6e4', 8, 95);
            this.enemyProjectiles.splice(i, 1);
            this.score += 10;
            this._emit('projectile_parried', {});
          }
        }
      }

      // Chain-arc lightning bolts reach ranged Mortar bugs & Boss when firing
      if (this.firing && this.arcZapCooldown <= 0) {
        const arcRange = Math.round(320 * wStats.scale);
        let best = null;
        let bestScore = Infinity;
        for (const enemy of this.enemies) {
          if (enemy.dead) continue;
          const d = dist(originX, originY, enemy.x, enemy.y);
          if (d > arcRange + enemy.radius) continue;
          const ang = Math.atan2(enemy.y - originY, enemy.x - originX);
          const angErr = Math.abs(normalizeAngle(ang - this.bladeAngle));
          const metric = angErr * 220 + d * 0.5;
          if (metric < bestScore) {
            bestScore = metric;
            best = enemy;
          }
        }
        if (best) {
          this.arcZapCooldown = 0.28;
          const tipX = originX + Math.cos(this.bladeAngle) * (bladeReach * 0.78);
          const tipY = originY + Math.sin(this.bladeAngle) * (bladeReach * 0.78);
          this._damageEnemy(best, Math.round(24 * wStats.mult), 'arc');
          this.explosions.push({
            kind: 'lightning',
            x1: tipX,
            y1: tipY,
            x2: best.x,
            y2: best.y,
            age: 0,
            duration: 0.16,
            color: '#5eead4',
          });
          this._emit('weapon_fire', { domeId: 'arc' });
        }
      }
    }
  }

  _updateAutoTurrets(dt) {
    const stats = this.getUpgradeStats('autoturret');
    if (stats.turrets <= 0) return;

    const offsets = stats.turrets === 1 ? [-52] : [-52, 52];
    const cd = 1 / Math.max(0.5, stats.fireRate);

    offsets.forEach((ox, idx) => {
      this.autoTurretTimers[idx] = Math.max(0, (this.autoTurretTimers[idx] || 0) - dt);
      if (this.autoTurretTimers[idx] > 0) return;

      const tx = WORLD.DOME_X + ox;
      const ty = -24;

      // Lv2+ auto-turrets can snipe incoming acid projectiles!
      if (this.upgradeLevels.autoturret >= 2 && this.enemyProjectiles.length > 0) {
        let bestProj = null;
        let bestD = 320;
        for (const p of this.enemyProjectiles) {
          const d = dist(tx, ty, p.x, p.y);
          if (d < bestD) {
            bestD = d;
            bestProj = p;
          }
        }
        if (bestProj) {
          this.autoTurretTimers[idx] = cd;
          const pi = this.enemyProjectiles.indexOf(bestProj);
          if (pi >= 0) this.enemyProjectiles.splice(pi, 1);
          this.explosions.push({
            kind: 'tracer',
            x1: tx,
            y1: ty,
            x2: bestProj.x,
            y2: bestProj.y,
            age: 0,
            duration: 0.12,
            color: '#7dd3fc',
          });
          this._spawnParticles(bestProj.x, bestProj.y, '#99f6e4', 6, 80);
          return;
        }
      }

      let nearest = null;
      let nearestD = 380;
      for (const enemy of this.enemies) {
        if (enemy.dead) continue;
        const d = dist(tx, ty, enemy.x, enemy.y);
        if (d < nearestD) {
          nearestD = d;
          nearest = enemy;
        }
      }
      if (nearest) {
        this.autoTurretTimers[idx] = cd;
        this._damageEnemy(nearest, stats.dps * cd, 'autoturret');
        this.explosions.push({
          kind: 'tracer',
          x1: tx,
          y1: ty,
          x2: nearest.x,
          y2: nearest.y,
          age: 0,
          duration: 0.12,
          color: '#38bdf8',
        });
      }
    });
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const p = this.projectiles[i];
      const stepX = p.vx * dt;
      const stepY = p.vy * dt;
      p.x += stepX;
      p.y += stepY;
      p.traveled += Math.hypot(stepX, stepY);

      let detonate = p.traveled >= p.targetDist || p.y >= -4 || p.x < -20 || p.x > WORLD.WIDTH + 20 || p.y < WORLD.SKY_TOP_Y - 40;
      if (!detonate) {
        for (const enemy of this.enemies) {
          if (!enemy.dead && dist(p.x, p.y, enemy.x, enemy.y) <= enemy.radius + 12) {
            detonate = true;
            break;
          }
        }
      }

      if (detonate) {
        this._detonateFlak(p);
        this.projectiles.splice(i, 1);
      }
    }
  }

  _detonateFlak(p) {
    this.explosions.push({
      kind: 'blast',
      x: p.x,
      y: p.y,
      radius: p.blastRadius,
      age: 0,
      duration: 0.3,
      color: p.color || '#f6c76b',
    });
    this._spawnParticles(p.x, p.y, '#fb923c', 12, 130);
    this.screenShake = Math.max(this.screenShake, 2.5);

    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      const d = dist(p.x, p.y, enemy.x, enemy.y);
      if (d <= p.blastRadius + enemy.radius) {
        const falloff = clamp(1 - (d / (p.blastRadius + enemy.radius)) * 0.4, 0.55, 1);
        this._damageEnemy(enemy, Math.round(p.damage * falloff), 'flak');
        // Shockwave knockback pushing alien away from dome!
        if (!enemy.boss) {
          const pushDirX = enemy.x >= WORLD.DOME_X ? 1 : -1;
          enemy.x = clamp(enemy.x + pushDirX * p.knockback * 0.35, 12, WORLD.WIDTH - 12);
          if (enemy.flying) {
            enemy.y = clamp(enemy.y - p.knockback * 0.25, WORLD.SKY_TOP_Y + 30, -28);
          }
          enemy.stunTimer = Math.max(enemy.stunTimer, 0.22);
        }
      }
    }

    // Flak shockwave also clears nearby enemy acid projectiles!
    for (let i = this.enemyProjectiles.length - 1; i >= 0; i -= 1) {
      const ep = this.enemyProjectiles[i];
      if (dist(p.x, p.y, ep.x, ep.y) <= p.blastRadius * 0.85) {
        this.enemyProjectiles.splice(i, 1);
      }
    }

    this._emit('flak_explode', { x: p.x, y: p.y });
  }

  _updateEnemies(dt) {
    const domeCenterX = WORLD.DOME_X;
    const domeCenterY = -12;

    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      const e = this.enemies[i];
      if (e.dead) {
        this.enemies.splice(i, 1);
        continue;
      }
      e.age += dt;
      e.hitFlash = Math.max(0, e.hitFlash - dt * 5);
      if (e.stunTimer > 0) {
        e.stunTimer = Math.max(0, e.stunTimer - dt);
        continue;
      }

      if (e.boss) {
        // Wave 10 Boss: 星渊利维坦 — glides majestically across sky, firing acid volleys & summoning escorts!
        const targetX = domeCenterX + Math.sin(e.age * 0.65) * 245;
        const targetY = -245 + Math.cos(e.age * 1.15) * 32;
        e.x += (targetX - e.x) * Math.min(1, dt * 1.8);
        e.y += (targetY - e.y) * Math.min(1, dt * 2.2);

        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = e.attackInterval;
          for (const spread of [-0.26, 0, 0.26]) {
            this._fireAcidProjectile(e.x, e.y + 24, domeCenterX + spread * 140, -34, e.damage * 0.7, 255);
          }
          this._emit('boss_volley', { x: e.x, y: e.y });
        }

        e.summonTimer -= dt;
        if (e.summonTimer <= 0 && this.enemies.length < 14) {
          e.summonTimer = 6.5;
          this._spawnEnemy('swarmer', -1, 1, { x: e.x - 45, y: e.y + 18 });
          this._spawnEnemy('swarmer', 1, 1, { x: e.x + 45, y: e.y + 18 });
        }
        continue;
      }

      if (e.ranged) {
        // Acid Mortar crawls to standoff distance then lobs parabolic acid globules
        const desiredX = domeCenterX + (e.x < domeCenterX ? -e.standoff : e.standoff);
        const dx = desiredX - e.x;
        if (Math.abs(dx) > 10) {
          e.x += Math.sign(dx) * e.speed * dt;
        } else {
          e.attackTimer -= dt;
          if (e.attackTimer <= 0) {
            e.attackTimer = e.attackInterval;
            this._fireAcidProjectile(e.x, e.y - 12, domeCenterX, -38, e.damage, 215);
          }
        }
        e.y = -14;
        continue;
      }

      // Melee flyers & ground chargers advance toward dome rim
      const targetX = domeCenterX + (e.x < domeCenterX ? -(WORLD.DOME_RADIUS - 4) : (WORLD.DOME_RADIUS - 4));
      const targetY = e.flying ? -38 : -14;
      const dx = targetX - e.x;
      const dy = targetY - e.y;
      const d = Math.hypot(dx, dy);

      if (d > e.radius + 8) {
        const wobble = e.flying ? Math.sin(e.age * 5.2 + e.id) * 26 : 0;
        e.x += (dx / d) * e.speed * dt;
        e.y = e.flying ? Math.min(-16, e.y + ((dy / d) * e.speed + wobble) * dt) : -14;
      } else {
        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = e.attackInterval;
          this._damageDome(e.damage, e);
        }
      }
    }
  }

  _fireAcidProjectile(x, y, tx, ty, damage, speed) {
    const dx = tx - x;
    const dy = ty - y;
    const flightTime = clamp(Math.hypot(dx, dy) / speed, 0.85, 2.1);
    const gravity = 240;
    const vx = dx / flightTime;
    const vy = (dy - 0.5 * gravity * flightTime * flightTime) / flightTime;
    this.enemyProjectiles.push({
      id: this.nextEntityId++,
      x,
      y,
      vx,
      vy,
      gravity,
      damage,
      radius: 7,
      age: 0,
    });
  }

  _updateEnemyProjectiles(dt) {
    for (let i = this.enemyProjectiles.length - 1; i >= 0; i -= 1) {
      const p = this.enemyProjectiles[i];
      p.age += dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (dist(p.x, p.y, WORLD.DOME_X, -14) <= WORLD.DOME_RADIUS + 4) {
        this._damageDome(p.damage, null);
        this._spawnParticles(p.x, p.y, '#84cc16', 8, 95);
        this.enemyProjectiles.splice(i, 1);
      } else if (p.y >= 6 || p.age > 5) {
        this.enemyProjectiles.splice(i, 1);
      }
    }
  }

  _damageEnemy(enemy, amount, source = 'weapon') {
    if (enemy.dead || amount <= 0) return;
    enemy.hp -= amount;
    enemy.hitFlash = 1;
    if (enemy.hp <= 0) {
      enemy.dead = true;
      this.totalKills += 1;
      this.score += enemy.score;
      this._spawnParticles(enemy.x, enemy.y, enemy.color, enemy.boss ? 42 : 12, enemy.boss ? 200 : 120);
      this._emit('enemy_killed', { type: enemy.type, boss: enemy.boss, source });

      // Splitter spawns 3 mini-swarmers on death
      if (enemy.splitsInto > 0) {
        for (let k = 0; k < enemy.splitsInto; k += 1) {
          this._spawnEnemy('mini_swarmer', enemy.side, 1, {
            x: enemy.x + (k - 1) * 18,
            y: enemy.y + (k % 2 === 0 ? -10 : 10),
          });
        }
      }

      // Boss defeat on Wave 10 triggers Boss Victory!
      if (enemy.boss && this.wave >= WORLD.WIN_WAVE && !this.endlessMode) {
        this.enemies = this.enemies.filter((x) => !x.dead);
        this.spawnQueue.length = 0;
        this.enemyProjectiles.length = 0;
        this.status = 'victory';
        this.victoryReason = 'boss';
        this.score += 1500;
        this._addFloatingText(WORLD.DOME_X, -160, '星渊利维坦已击破!', '#fde68a');
        this._emit('victory', { reason: 'boss', wave: this.wave, score: this.score });
      }
    }
  }

  _damageDome(rawAmount, attacker = null) {
    if (this.status !== 'playing') return;
    let dmg = rawAmount;
    if (this.hasGadget('thorns_grid')) {
      dmg *= 0.8;
      if (attacker && !attacker.dead) {
        this._damageEnemy(attacker, 20, 'thorns');
        attacker.stunTimer = Math.max(attacker.stunTimer, 0.35);
        this.explosions.push({
          kind: 'lightning',
          x1: WORLD.DOME_X,
          y1: -36,
          x2: attacker.x,
          y2: attacker.y,
          age: 0,
          duration: 0.18,
          color: '#38bdf8',
        });
      }
    }

    dmg = Math.max(1, Math.round(dmg));
    if (this.domeShield > 0) {
      const absorbed = Math.min(this.domeShield, dmg);
      this.domeShield -= absorbed;
      dmg -= absorbed;
    }

    if (dmg > 0) {
      this.domeHp = Math.max(0, this.domeHp - dmg);
      this.domeHitFlash = 1;
      this.screenShake = Math.max(this.screenShake, 5);
      this._emit('dome_hit', { damage: dmg, hp: this.domeHp });
    }

    if (this.domeHp <= 0) {
      this.status = 'defeat';
      this._spawnParticles(WORLD.DOME_X, -24, '#f43f5e', 36, 180);
      this._emit('defeat', { wave: this.wave, score: this.score });
    }
  }

  _finishDefenseWave() {
    const clearedWave = this.wave;
    const shieldStats = this.getUpgradeStats('shield');
    const heal = Math.min(this.domeMaxHp - this.domeHp, shieldStats.waveRegen);
    this.domeHp += heal;
    this.score += 120 + clearedWave * 30;
    this.enemyProjectiles.length = 0;
    this.projectiles.length = 0;
    this.laserBeam = null;

    // Check Wave 10 Boss clear safety fallback
    if (clearedWave >= WORLD.WIN_WAVE && !this.endlessMode) {
      this.status = 'victory';
      this.victoryReason = 'boss';
      this.score += 1500;
      this._emit('victory', { reason: 'boss', wave: clearedWave, score: this.score });
      return;
    }

    this.wave += 1;
    this.waveSpec = getWaveSpec(this.wave);
    this.phase = PHASES.MINING;
    this.phaseDuration = this.waveSpec.miningTime;
    this.phaseTimer = this.waveSpec.miningTime;
    this.etaWarningTriggered = false;
    this.warpCharges = this.getUpgradeStats('warp').chargesPerWave;

    this._addFloatingText(
      WORLD.DOME_X,
      -96,
      heal > 0 ? `第 ${clearedWave} 波肃清 · 自愈 +${heal}` : `第 ${clearedWave} 波肃清!`,
      '#2dd4bf'
    );
    this._emit('wave_cleared', { clearedWave, nextWave: this.wave, heal });
  }

  // =========================================================================
  // Particle & Visual Effect Bookkeeping
  // =========================================================================
  _spawnParticles(x, y, color, count = 8, speed = 100) {
    for (let i = 0; i < count; i += 1) {
      if (this.particles.length >= 220) this.particles.shift();
      const ang = this.rng() * Math.PI * 2;
      const spd = (0.35 + this.rng() * 0.65) * speed;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2 + this.rng() * 3.2,
        color,
        age: 0,
        life: 0.25 + this.rng() * 0.35,
      });
    }
  }

  _addFloatingText(x, y, text, color = '#f1f5f9') {
    this.floatingTexts.push({ x, y, text, color, age: 0, life: 1.35 });
    if (this.floatingTexts.length > 24) this.floatingTexts.shift();
  }

  _updateEffects(dt) {
    for (let i = this.sonarPulses.length - 1; i >= 0; i -= 1) {
      const p = this.sonarPulses[i];
      p.age += dt;
      p.radius = (p.age / p.duration) * p.maxRadius;
      if (p.age >= p.duration) this.sonarPulses.splice(i, 1);
    }

    for (let i = this.warpEffects.length - 1; i >= 0; i -= 1) {
      const w = this.warpEffects[i];
      w.age += dt;
      if (w.age >= w.duration) this.warpEffects.splice(i, 1);
    }

    for (let i = this.explosions.length - 1; i >= 0; i -= 1) {
      const ex = this.explosions[i];
      ex.age += dt;
      if (ex.age >= ex.duration) this.explosions.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const pt = this.particles[i];
      pt.age += dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 120 * dt;
      if (pt.age >= pt.life) this.particles.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i -= 1) {
      const ft = this.floatingTexts[i];
      ft.age += dt;
      ft.y -= 28 * dt;
      if (ft.age >= ft.life) this.floatingTexts.splice(i, 1);
    }
  }

  getBoss() {
    return this.enemies.find((e) => e.boss && !e.dead) || null;
  }

  getSnapshot() {
    const boss = this.getBoss();
    const currentRow = clamp(Math.floor(Math.max(0, this.miner.y) / WORLD.TILE), 0, WORLD.ROWS - 1);
    const stratum = getStratumForRow(currentRow);
    return {
      status: this.status,
      victoryReason: this.victoryReason,
      endlessMode: this.endlessMode,
      domeId: this.domeId,
      daily: this.daily,
      dailyKey: this.dailyKey,
      wave: this.wave,
      waveTitle: this.waveSpec.title,
      phase: this.phase,
      phaseTimer: this.phaseTimer,
      phaseDuration: this.phaseDuration,
      eta: this.lastEta,
      domeHp: Math.ceil(this.domeHp),
      domeMaxHp: this.domeMaxHp,
      domeShield: Math.ceil(this.domeShield),
      resources: { ...this.resources },
      carrying: this.miner.carrying.length,
      carryCap: this.getUpgradeStats('jetpack').carryCap,
      inDome: this.miner.inDome,
      inShaft: this.miner.inShaft,
      sonarCooldown: this.sonarCooldown,
      warpCharges: this.warpCharges,
      overchargeCooldown: this.overchargeCooldown,
      relicsFound: this.relicsFound,
      relicGoal: WORLD.RELIC_GOAL,
      activeGadgets: this.activeGadgets.map((g) => g.id),
      enemiesLeft: this.enemies.length + this.spawnQueue.length,
      boss: boss ? { name: boss.name, hp: Math.ceil(boss.hp), maxHp: boss.maxHp } : null,
      stratum: stratum.name,
      score: this.score,
      totalKills: this.totalKills,
      tilesDug: this.tilesDug,
      dronesCount: this.drones.length,
    };
  }
}
