/**
 * 《星脉巨蛇 · NEON SLITHER》纯逻辑零 DOM 物理与智能宿敌模拟核心
 * - 圆形 2600×2600（R = 1300）星脉竞技场，纯客户端 60fps 固定步长
 * - 等间距刚体牵引蛇身脊柱物理、质量驱动动态体宽与平滑转向
 * - 空间哈希网格加速磁吸光球吞噬与蛇头-蛇身碰撞判定
 * - 1.5s 击杀瞬时相位护盾、超频冲刺掉球尾迹、14 条多性格自治 AI 宿敌与实时前 5 王冠榜单
 */

export const ARENA_RADIUS = 1300;
export const AI_COUNT = 14;
export const BASE_AMBIENT_ORBS = 420;
export const MAX_TOTAL_ORBS = 920;
export const START_PLAYER_MASS = 45;
export const MIN_BOOST_MASS = 28;
export const BASE_SPEED = 206;
export const BOOST_SPEED = 376;
export const BASE_TURN_RATE = 5.5;
export const BOOST_DRAIN_PER_SEC = 10;
export const BOOST_SHED_MASS = 2.2;
export const POST_KILL_SHIELD_SEC = 1.5;
export const SPAWN_SHIELD_SEC = 2.0;

export const PLAYER_SKINS = Object.freeze([
  Object.freeze({
    id: 'brass_drake',
    name: '黄铜星龙',
    enName: 'BRASS DRAKE',
    role: 'Balanced',
    tag: '均衡统御',
    desc: '均衡转向与磁吸范围，稳健统御星脉竞技场',
    bonusText: '全能均衡 · 稳定超频冲刺',
    primary: '#e2a84b',
    secondary: '#fde68a',
    dark: '#7c4d12',
    core: '#38bdf8',
    spine: '#7dd3fc',
    eye: '#e0f2fe',
    pattern: 'chevron',
    turnRateMul: 1.0,
    boostDrainMul: 1.0,
    boostSpeedMul: 1.0,
    magnetMul: 1.0,
    massGainMul: 1.0,
  }),
  Object.freeze({
    id: 'frost_phantom',
    name: '冰穹疾影',
    enName: 'FROST PHANTOM',
    role: 'Agile',
    tag: '灵动截杀',
    desc: '更高转向灵敏度与更低冲刺质量损耗，极限截杀专家',
    bonusText: '转向 +26% · 冲刺能耗 -30%',
    primary: '#38bdf8',
    secondary: '#bae6fd',
    dark: '#0c4a6e',
    core: '#e2a84b',
    spine: '#e0f2fe',
    eye: '#fde68a',
    pattern: 'stream',
    turnRateMul: 1.26,
    boostDrainMul: 0.7,
    boostSpeedMul: 1.06,
    magnetMul: 1.0,
    massGainMul: 1.0,
  }),
  Object.freeze({
    id: 'jade_devourer',
    name: '翡翠吞噬者',
    enName: 'JADE DEVOURER',
    role: 'Magnet',
    tag: '磁吸暴食',
    desc: '超大磁吸光球半径与 +20% 质量转化率，极速膨胀巨兽',
    bonusText: '磁吸 +42% · 质量收益 +20%',
    primary: '#2dd4bf',
    secondary: '#99f6e4',
    dark: '#115e59',
    core: '#e2a84b',
    spine: '#5eead4',
    eye: '#fef3c7',
    pattern: 'hex',
    turnRateMul: 0.96,
    boostDrainMul: 1.0,
    boostSpeedMul: 1.0,
    magnetMul: 1.42,
    massGainMul: 1.2,
  }),
]);

export const PLAYER_SKIN_MAP = Object.freeze(
  Object.fromEntries(PLAYER_SKINS.map((s) => [s.id, s]))
);

export const RIVAL_SKINS = Object.freeze([
  Object.freeze({
    id: 'crimson_fang',
    name: '绯红星刃',
    primary: '#f43f5e',
    secondary: '#fda4af',
    dark: '#881337',
    core: '#fb923c',
    spine: '#fecdd3',
    eye: '#fef08a',
    pattern: 'chevron',
    turnRateMul: 1.02,
    boostDrainMul: 1.0,
    boostSpeedMul: 1.0,
    magnetMul: 1.0,
    massGainMul: 1.0,
  }),
  Object.freeze({
    id: 'jade_leviathan',
    name: '翡翠海龙',
    primary: '#10b981',
    secondary: '#6ee7b7',
    dark: '#065f46',
    core: '#2dd4bf',
    spine: '#a7f3d0',
    eye: '#fef3c7',
    pattern: 'hex',
    turnRateMul: 0.98,
    boostDrainMul: 1.0,
    boostSpeedMul: 1.0,
    magnetMul: 1.08,
    massGainMul: 1.0,
  }),
  Object.freeze({
    id: 'ice_phantom',
    name: '冰穹幻影',
    primary: '#0ea5e9',
    secondary: '#7dd3fc',
    dark: '#075985',
    core: '#e0f2fe',
    spine: '#bae6fd',
    eye: '#ffffff',
    pattern: 'stream',
    turnRateMul: 1.12,
    boostDrainMul: 0.92,
    boostSpeedMul: 1.02,
    magnetMul: 1.0,
    massGainMul: 1.0,
  }),
  Object.freeze({
    id: 'solar_drake',
    name: '烈阳星龙',
    primary: '#f59e0b',
    secondary: '#fde68a',
    dark: '#92400e',
    core: '#fb7185',
    spine: '#fef3c7',
    eye: '#fffbeb',
    pattern: 'chevron',
    turnRateMul: 1.0,
    boostDrainMul: 1.0,
    boostSpeedMul: 1.0,
    magnetMul: 1.0,
    massGainMul: 1.0,
  }),
  Object.freeze({
    id: 'amber_striker',
    name: '琥珀猎手',
    primary: '#fb923c',
    secondary: '#fed7aa',
    dark: '#9a3412',
    core: '#38bdf8',
    spine: '#ffedd5',
    eye: '#e0f2fe',
    pattern: 'stripe',
    turnRateMul: 1.06,
    boostDrainMul: 0.96,
    boostSpeedMul: 1.0,
    magnetMul: 1.0,
    massGainMul: 1.0,
  }),
  Object.freeze({
    id: 'silver_fang',
    name: '秘银之牙',
    primary: '#cbd5e1',
    secondary: '#f8fafc',
    dark: '#475569',
    core: '#38bdf8',
    spine: '#e2e8f0',
    eye: '#38bdf8',
    pattern: 'hex',
    turnRateMul: 1.04,
    boostDrainMul: 1.0,
    boostSpeedMul: 1.0,
    magnetMul: 1.0,
    massGainMul: 1.0,
  }),
  Object.freeze({
    id: 'teal_corsair',
    name: '青澜掠夺者',
    primary: '#14b8a6',
    secondary: '#5eead4',
    dark: '#115e59',
    core: '#e2a84b',
    spine: '#ccfbf1',
    eye: '#fde68a',
    pattern: 'stripe',
    turnRateMul: 1.02,
    boostDrainMul: 1.0,
    boostSpeedMul: 1.0,
    magnetMul: 1.05,
    massGainMul: 1.0,
  }),
  Object.freeze({
    id: 'copper_titan',
    name: '赤铜巨擘',
    primary: '#ea580c',
    secondary: '#fdba74',
    dark: '#7c2d12',
    core: '#fde047',
    spine: '#fed7aa',
    eye: '#fef08a',
    pattern: 'chevron',
    turnRateMul: 0.96,
    boostDrainMul: 1.0,
    boostSpeedMul: 1.0,
    magnetMul: 1.04,
    massGainMul: 1.0,
  }),
]);

export const AI_ROSTER_NAMES = Object.freeze([
  '赤曜-01',
  '冰刃-07',
  '翡翠领主',
  '烈阳号',
  '秘银猎鹰',
  '琥珀疾风',
  '星骸巡猎',
  '天穹行者',
  '霜狼-IX',
  '铜甲霸主',
  '青澜-04',
  '陨火先锋',
  '白银星轨',
  '炽羽核心',
]);

export const AI_BEHAVIORS = Object.freeze(['scavenger', 'hunter', 'evader']);

const AMBIENT_ORB_COLORS = Object.freeze([
  { fill: '#38bdf8', core: '#e0f2fe' },
  { fill: '#2dd4bf', core: '#ccfbf1' },
  { fill: '#e2a84b', core: '#fef3c7' },
  { fill: '#fb923c', core: '#ffedd5' },
  { fill: '#f43f5e', core: '#ffe4e6' },
  { fill: '#34d399', core: '#d1fae5' },
]);

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function normalizeAngle(a) {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export function createRng(seed = 20261218) {
  let s = (Number(seed) >>> 0) || 20261218;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function computeSnakeRadius(mass) {
  return clamp(12 + Math.pow(Math.max(0, mass - 18), 0.37) * 2.15, 12, 32);
}

export function computeSegmentSpacing(radius) {
  return radius * 0.62;
}

export function computeTargetSegmentCount(mass) {
  return clamp(Math.round(14 + Math.pow(Math.max(10, mass), 0.72) * 1.42), 14, 240);
}

export function getKillstreakLabel(streak) {
  if (streak >= 5) return `星脉主宰 · ${streak} 连杀`;
  if (streak === 4) return '四连狂潮 · QUADRA';
  if (streak === 3) return '三连制霸 · TRIPLE';
  if (streak === 2) return '双连截杀 · DOUBLE';
  return '精准截杀 · ELIMINATED';
}

/**
 * 零字符串分配整数键空间网格，用于光球与蛇身段落 O(1) 邻域查询
 */
class SpatialGrid {
  constructor(cellSize = 120) {
    this.cellSize = cellSize;
    this.inv = 1 / cellSize;
    this.cells = new Map();
  }

  clear() {
    this.cells.clear();
  }

  _key(cx, cy) {
    return ((cx + 512) << 11) | (cy + 512);
  }

  insert(x, y, item) {
    const cx = Math.floor(x * this.inv);
    const cy = Math.floor(y * this.inv);
    const key = this._key(cx, cy);
    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = [];
      this.cells.set(key, bucket);
    }
    bucket.push(item);
  }

  query(x, y, radius, out) {
    out.length = 0;
    const minX = Math.floor((x - radius) * this.inv);
    const maxX = Math.floor((x + radius) * this.inv);
    const minY = Math.floor((y - radius) * this.inv);
    const maxY = Math.floor((y + radius) * this.inv);
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cy = minY; cy <= maxY; cy++) {
        const bucket = this.cells.get(this._key(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          out.push(bucket[i]);
        }
      }
    }
    return out;
  }
}

export class NeonSlitherGame {
  constructor() {
    this.arenaRadius = ARENA_RADIUS;
    this.state = 'title'; // 'title' | 'playing' | 'paused' | 'gameover'
    this.selectedSkinId = PLAYER_SKINS[0].id;
    this.playerName = '你';
    this.seed = 20261218;
    this.rng = createRng(this.seed);

    this.elapsed = 0;
    this.snakes = [];
    this.orbs = [];
    this.shockwaves = [];
    this.particles = [];
    this.floatingTexts = [];
    this.banners = [];
    this.burstMarkers = [];
    this.respawnQueue = [];
    this.events = [];

    this._nextSnakeUid = 1;
    this._nextOrbUid = 1;
    this._orbGrid = new SpatialGrid(120);
    this._segGrid = new SpatialGrid(120);
    this._queryBuf = [];
    this._probeBuf = [];

    this.leaderId = null;
    this.leaderboard = [];
    this.playerRank = 15;
    this.bestRank = 15;
    this.playerCombo = 0;
    this.playerComboTimer = 0;
    this.playerBurstAccum = 0;
    this.playerBurstTimer = 0;
    this.shake = 0;
    this.summary = null;
  }

  initAttract(seed = 20261218) {
    this._resetWorld(seed, { includePlayer: false });
    this.state = 'title';
    return this;
  }

  start({ skinId = this.selectedSkinId, playerName = '你', seed = Date.now() } = {}) {
    const validSkin = PLAYER_SKIN_MAP[skinId] ? skinId : PLAYER_SKINS[0].id;
    this.selectedSkinId = validSkin;
    this.playerName = playerName || '你';
    this._resetWorld(seed, { includePlayer: true });
    this.state = 'playing';
    return this;
  }

  _resetWorld(seed, { includePlayer }) {
    this.seed = (Number(seed) >>> 0) || 20261218;
    this.rng = createRng(this.seed);
    this.elapsed = 0;
    this.snakes = [];
    this.orbs = [];
    this.shockwaves = [];
    this.particles = [];
    this.floatingTexts = [];
    this.banners = [];
    this.burstMarkers = [];
    this.respawnQueue = [];
    this.events = [];
    this._nextSnakeUid = 1;
    this._nextOrbUid = 1;
    this.leaderId = null;
    this.leaderboard = [];
    this.playerCombo = 0;
    this.playerComboTimer = 0;
    this.playerBurstAccum = 0;
    this.playerBurstTimer = 0;
    this.shake = 0;
    this.summary = null;

    if (includePlayer) {
      const skin = PLAYER_SKIN_MAP[this.selectedSkinId] || PLAYER_SKINS[0];
      const spawnAngle = this.rng() * Math.PI * 2;
      const player = this._createSnake({
        isPlayer: true,
        name: this.playerName,
        skin,
        behavior: 'player',
        x: 0,
        y: 0,
        angle: spawnAngle,
        mass: START_PLAYER_MASS,
        spawnShield: SPAWN_SHIELD_SEC,
      });
      this.snakes.push(player);
    }

    // 14 条不同风格与多性格自治 AI 宿敌（涵盖小型侦察体与中大型巨蛇）
    const initialMassPool = [38, 44, 52, 60, 68, 76, 88, 96, 112, 128, 148, 172, 205, 245];
    for (let i = 0; i < AI_COUNT; i++) {
      const behavior = i < 5 ? 'scavenger' : i < 10 ? 'hunter' : 'evader';
      const skin = RIVAL_SKINS[i % RIVAL_SKINS.length];
      const name = AI_ROSTER_NAMES[i % AI_ROSTER_NAMES.length];
      const mass = initialMassPool[i] + this.rng() * 16;
      const pos = this._findSafeSpawnPosition(includePlayer ? 320 : 210);
      const heading = normalizeAngle(Math.atan2(-pos.y, -pos.x) + (this.rng() - 0.5) * 1.4);
      const ai = this._createSnake({
        isPlayer: false,
        name,
        skin,
        behavior,
        x: pos.x,
        y: pos.y,
        angle: heading,
        mass,
        spawnShield: SPAWN_SHIELD_SEC * 0.75,
        slotIndex: i,
      });
      this.snakes.push(ai);
    }

    // 铺满圆形竞技场的星脉基础光球
    for (let i = 0; i < BASE_AMBIENT_ORBS; i++) {
      this._spawnAmbientOrb();
    }

    this._rebuildLeaderboard(false);
    this.bestRank = this.playerRank;
  }

  _createSnake({
    isPlayer,
    name,
    skin,
    behavior,
    x,
    y,
    angle,
    mass,
    spawnShield = SPAWN_SHIELD_SEC,
    slotIndex = -1,
  }) {
    const id = isPlayer ? 'player' : `ai_${this._nextSnakeUid++}`;
    const radius = computeSnakeRadius(mass);
    const spacing = computeSegmentSpacing(radius);
    const count = computeTargetSegmentCount(mass);
    const segments = [];
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let i = 0; i < count; i++) {
      segments.push({
        x: x - cos * spacing * i,
        y: y - sin * spacing * i,
      });
    }

    return {
      id,
      slotIndex,
      isPlayer,
      name,
      skin,
      behavior,
      alive: true,
      x,
      y,
      angle,
      targetAngle: angle,
      speed: BASE_SPEED,
      mass,
      peakMass: mass,
      radius,
      spacing,
      segments,
      wantBoost: false,
      boosting: false,
      boostShedAcc: 0,
      boostCooldown: 0,
      boostBurstTimer: 0,
      kills: 0,
      killStreak: 0,
      killStreakTimer: 0,
      spawnShield,
      shieldTimer: 0, // 击杀瞬时相位护盾 (1.5s)
      shieldKind: spawnShield > 0 ? 'spawn' : 'none',
      isLeader: false,
      aiDecisionTimer: this.rng() * 0.14,
      aiWanderAngle: angle,
      aiWanderTimer: 1.5 + this.rng() * 2.5,
      deathReason: null,
      killedByName: '',
    };
  }

  _findSafeSpawnPosition(minDistFromSnakes = 250) {
    const maxR = this.arenaRadius * 0.78;
    const minR = this.snakes.length > 0 && this.snakes[0].isPlayer ? 280 : 120;
    let best = { x: 0, y: 0, score: -1 };
    for (let attempt = 0; attempt < 28; attempt++) {
      const a = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * (maxR - minR) + minR;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      let nearest = Infinity;
      for (let i = 0; i < this.snakes.length; i++) {
        const s = this.snakes[i];
        if (!s.alive) continue;
        const dHead = Math.hypot(x - s.x, y - s.y);
        if (dHead < nearest) nearest = dHead;
        // 抽样检查蛇身避免生成在巨蛇体内
        const step = Math.max(1, Math.floor(s.segments.length / 8));
        for (let j = 0; j < s.segments.length; j += step) {
          const seg = s.segments[j];
          const d = Math.hypot(x - seg.x, y - seg.y);
          if (d < nearest) nearest = d;
        }
      }
      if (nearest >= minDistFromSnakes) {
        return { x, y };
      }
      if (nearest > best.score) {
        best = { x, y, score: nearest };
      }
    }
    return { x: best.x, y: best.y };
  }

  _spawnAmbientOrb() {
    if (this.orbs.length >= MAX_TOTAL_ORBS) return null;
    const angle = this.rng() * Math.PI * 2;
    const r = Math.sqrt(this.rng()) * (this.arenaRadius - 64);
    const palette = AMBIENT_ORB_COLORS[Math.floor(this.rng() * AMBIENT_ORB_COLORS.length)];
    const roll = this.rng();
    const isRich = roll > 0.86;
    const value = isRich ? 4.5 + this.rng() * 1.5 : 2 + this.rng() * 1.6;
    const orb = {
      id: this._nextOrbUid++,
      x: Math.cos(angle) * r,
      y: Math.sin(angle) * r,
      vx: 0,
      vy: 0,
      value,
      r: isRich ? 8.2 : 5.4 + this.rng() * 1.6,
      fill: palette.fill,
      core: palette.core,
      isDeathOrb: false,
      isBoostOrb: false,
      phase: this.rng() * Math.PI * 2,
      life: 999,
      maxLife: 999,
      magnetTargetId: null,
      dead: false,
    };
    this.orbs.push(orb);
    return orb;
  }

  spawnOrb({
    x,
    y,
    value = 3,
    r = 6,
    fill = '#38bdf8',
    core = '#e0f2fe',
    isDeathOrb = false,
    isBoostOrb = false,
    life = 999,
    vx = 0,
    vy = 0,
  }) {
    // 严格保持在圆形边界以内
    const dist = Math.hypot(x, y);
    let ox = x;
    let oy = y;
    const limit = this.arenaRadius - 32;
    if (dist > limit && dist > 1e-4) {
      ox = (x / dist) * limit;
      oy = (y / dist) * limit;
    }

    if (this.orbs.length >= MAX_TOTAL_ORBS) {
      // 优先淘汰最旧的普通光球或冲刺尾球，保留高价值死亡光河
      const dropIdx = this.orbs.findIndex((o) => !o.isDeathOrb && !o.dead);
      if (dropIdx >= 0) {
        this.orbs[dropIdx].dead = true;
      } else {
        return null;
      }
    }

    const orb = {
      id: this._nextOrbUid++,
      x: ox,
      y: oy,
      vx,
      vy,
      value,
      r,
      fill,
      core,
      isDeathOrb,
      isBoostOrb,
      phase: this.rng() * Math.PI * 2,
      life,
      maxLife: life,
      magnetTargetId: null,
      dead: false,
    };
    this.orbs.push(orb);
    return orb;
  }

  getPlayer() {
    for (let i = 0; i < this.snakes.length; i++) {
      if (this.snakes[i].isPlayer) return this.snakes[i];
    }
    return null;
  }

  getLeader() {
    for (let i = 0; i < this.snakes.length; i++) {
      if (this.snakes[i].id === this.leaderId && this.snakes[i].alive) return this.snakes[i];
    }
    return this.snakes.find((s) => s.alive) || null;
  }

  getLeaderboard(limit = 5) {
    return this.leaderboard.slice(0, limit);
  }

  setPlayerTargetAngle(angle) {
    const player = this.getPlayer();
    if (!player || !player.alive || !Number.isFinite(angle)) return;
    player.targetAngle = normalizeAngle(angle);
  }

  setPlayerBoost(active) {
    const player = this.getPlayer();
    if (!player || !player.alive) return;
    player.wantBoost = Boolean(active);
  }

  pause() {
    if (this.state !== 'playing') return false;
    this.state = 'paused';
    const player = this.getPlayer();
    if (player) player.wantBoost = false;
    return true;
  }

  resume() {
    if (this.state !== 'paused') return false;
    this.state = 'playing';
    return true;
  }

  togglePause() {
    if (this.state === 'playing') return this.pause();
    if (this.state === 'paused') return this.resume();
    return false;
  }

  drainEvents() {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  _emit(ev) {
    this.events.push(ev);
  }

  step(rawDt) {
    if (this.state === 'paused') return;
    const dt = clamp(Number.isFinite(rawDt) ? rawDt : 1 / 60, 0.001, 0.05);

    if (this.state === 'playing' || this.state === 'title') {
      this.elapsed += dt;
    }

    // 衰减屏幕震动与玩家连吃计时
    this.shake = Math.max(0, this.shake - dt * 28);
    if (this.playerComboTimer > 0) {
      this.playerComboTimer = Math.max(0, this.playerComboTimer - dt);
      if (this.playerComboTimer === 0) {
        this.playerCombo = 0;
      }
    }
    if (this.playerBurstTimer > 0) {
      this.playerBurstTimer = Math.max(0, this.playerBurstTimer - dt);
      if (this.playerBurstTimer === 0 && this.playerBurstAccum >= 10) {
        const player = this.getPlayer();
        if (player && player.alive) {
          this.floatingTexts.push({
            x: player.x,
            y: player.y - player.radius - 18,
            text: `+${Math.round(this.playerBurstAccum)}`,
            color: '#fde68a',
            size: this.playerBurstAccum >= 60 ? 22 : 17,
            life: 0.95,
            maxLife: 0.95,
          });
        }
        this.playerBurstAccum = 0;
      }
    }

    // 1. 重建空间网格
    this._rebuildGrids();

    // 2. 更新 AI 决策（在 playing 与 title 演示模式下活跃）
    if (this.state === 'playing' || this.state === 'title') {
      this._stepAI(dt);
    }

    // 3. 推进所有存活蛇的护盾、连杀计时与脊柱物理
    for (let i = 0; i < this.snakes.length; i++) {
      const s = this.snakes[i];
      if (!s.alive) continue;
      if (s.spawnShield > 0) {
        s.spawnShield = Math.max(0, s.spawnShield - dt);
      }
      if (s.shieldTimer > 0) {
        s.shieldTimer = Math.max(0, s.shieldTimer - dt);
      }
      if (s.spawnShield > 0) {
        s.shieldKind = 'spawn';
      } else if (s.shieldTimer > 0) {
        s.shieldKind = 'kill';
      } else {
        s.shieldKind = 'none';
      }

      if (s.killStreakTimer > 0) {
        s.killStreakTimer = Math.max(0, s.killStreakTimer - dt);
        if (s.killStreakTimer === 0) s.killStreak = 0;
      }

      this._advanceSnakeSpine(s, dt);
    }

    // 4. 光球动态运动、磁吸吞噬与回收
    this._stepOrbsAndEating(dt);

    // 5. 重建蛇身网格并检测边界撞击与蛇头撞蛇身截杀
    this._rebuildSegmentGrid();
    if (this.state === 'playing' || this.state === 'title') {
      this._resolveCollisions();
    }

    // 6. 维护 AI 复活与基础星脉光球生态平衡
    this._stepRespawnsAndAmbient(dt);

    // 7. 推进特效（震波、粒子、飘字、横幅、雷达爆发信标）
    this._stepEffects(dt);

    // 8. 刷新实时 Top-5 榜单与王冠归属
    this._rebuildLeaderboard(this.state === 'playing');
  }

  _rebuildGrids() {
    this._orbGrid.clear();
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (!o.dead) {
        this._orbGrid.insert(o.x, o.y, o);
      }
    }
    this._rebuildSegmentGrid();
  }

  _rebuildSegmentGrid() {
    this._segGrid.clear();
    for (let i = 0; i < this.snakes.length; i++) {
      const s = this.snakes[i];
      if (!s.alive) continue;
      const segs = s.segments;
      for (let j = 0; j < segs.length; j++) {
        this._segGrid.insert(segs[j].x, segs[j].y, { snake: s, index: j, seg: segs[j] });
      }
    }
  }

  _advanceSnakeSpine(snake, dt) {
    snake.radius = computeSnakeRadius(snake.mass);
    snake.spacing = computeSegmentSpacing(snake.radius);

    // 平滑转向（体型越大转弯略沉稳，敏捷机体保持迅捷）
    const sizePenalty = 1 + Math.max(0, snake.radius - 13) * 0.03;
    const turnRate = (BASE_TURN_RATE * (snake.skin.turnRateMul || 1)) / sizePenalty;
    const diff = normalizeAngle(snake.targetAngle - snake.angle);
    const maxStep = turnRate * dt;
    snake.angle = normalizeAngle(snake.angle + clamp(diff, -maxStep, maxStep));

    // 超频冲刺速度与质量消耗
    const canBoost = snake.mass > MIN_BOOST_MASS + 0.05;
    snake.boosting = Boolean(snake.wantBoost && canBoost);

    const sizeSpeedMul = 1 - Math.min(0.13, Math.max(0, snake.radius - 14) * 0.0075);
    const targetSpeed = snake.boosting
      ? BOOST_SPEED * (snake.skin.boostSpeedMul || 1) * sizeSpeedMul
      : BASE_SPEED * sizeSpeedMul;
    snake.speed += (targetSpeed - snake.speed) * Math.min(1, dt * 14);

    if (snake.boosting) {
      const drain = BOOST_DRAIN_PER_SEC * (snake.skin.boostDrainMul || 1) * dt;
      snake.mass = Math.max(MIN_BOOST_MASS, snake.mass - drain);
      snake.boostShedAcc += drain;
      if (snake.boostShedAcc >= BOOST_SHED_MASS) {
        snake.boostShedAcc -= BOOST_SHED_MASS;
        const tail = snake.segments[snake.segments.length - 1];
        const prev = snake.segments[Math.max(0, snake.segments.length - 2)];
        const backAng = Math.atan2(tail.y - prev.y, tail.x - prev.x);
        const jitter = (this.rng() - 0.5) * 8;
        this.spawnOrb({
          x: tail.x + Math.cos(backAng) * (snake.radius * 0.55) + Math.cos(backAng + Math.PI / 2) * jitter,
          y: tail.y + Math.sin(backAng) * (snake.radius * 0.55) + Math.sin(backAng + Math.PI / 2) * jitter,
          value: BOOST_SHED_MASS * 0.92,
          r: 6.2,
          fill: snake.skin.core,
          core: snake.skin.secondary,
          isDeathOrb: false,
          isBoostOrb: true,
          life: 16,
        });
      }
      // 冲刺尾迹火花粒子
      if (this.particles.length < 220 && this.rng() < 0.65) {
        const side = this.rng() < 0.5 ? 1 : -1;
        const px = snake.x - Math.cos(snake.angle) * snake.radius * 0.6 + Math.cos(snake.angle + side * 1.4) * snake.radius * 0.7;
        const py = snake.y - Math.sin(snake.angle) * snake.radius * 0.6 + Math.sin(snake.angle + side * 1.4) * snake.radius * 0.7;
        this.particles.push({
          x: px,
          y: py,
          vx: -Math.cos(snake.angle) * (65 + this.rng() * 75) + (this.rng() - 0.5) * 35,
          vy: -Math.sin(snake.angle) * (65 + this.rng() * 75) + (this.rng() - 0.5) * 35,
          r: 2 + this.rng() * 2.2,
          color: this.rng() < 0.55 ? snake.skin.spine : snake.skin.primary,
          life: 0.28 + this.rng() * 0.2,
          maxLife: 0.48,
        });
      }
    }

    // 推进蛇头与等间距脊柱跟随
    const segs = snake.segments;
    const head = segs[0];
    head.x += Math.cos(snake.angle) * snake.speed * dt;
    head.y += Math.sin(snake.angle) * snake.speed * dt;

    const spacing = snake.spacing;
    for (let i = 1; i < segs.length; i++) {
      const prev = segs[i - 1];
      const cur = segs[i];
      const dx = prev.x - cur.x;
      const dy = prev.y - cur.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) {
        cur.x = prev.x - (dx / d) * spacing;
        cur.y = prev.y - (dy / d) * spacing;
      } else {
        cur.x = prev.x - Math.cos(snake.angle) * spacing;
        cur.y = prev.y - Math.sin(snake.angle) * spacing;
      }
    }

    // 根据质量平滑增减段数
    const targetCount = computeTargetSegmentCount(snake.mass);
    while (segs.length < targetCount) {
      const n = segs.length;
      const tail = segs[n - 1];
      const beforeTail = segs[Math.max(0, n - 2)];
      const dx = tail.x - beforeTail.x;
      const dy = tail.y - beforeTail.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) {
        segs.push({ x: tail.x + (dx / d) * spacing, y: tail.y + (dy / d) * spacing });
      } else {
        segs.push({
          x: tail.x - Math.cos(snake.angle) * spacing,
          y: tail.y - Math.sin(snake.angle) * spacing,
        });
      }
    }
    while (segs.length > targetCount && segs.length > 14) {
      segs.pop();
    }

    snake.x = head.x;
    snake.y = head.y;
  }

  _stepOrbsAndEating(dt) {
    // 清除上一帧磁吸标记并更新光球漂移/寿期
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (o.dead) continue;
      o.phase += dt * 3.4;
      o.magnetTargetId = null;
      if (o.vx !== 0 || o.vy !== 0) {
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        const damp = Math.pow(0.06, dt);
        o.vx *= damp;
        o.vy *= damp;
        if (Math.abs(o.vx) < 1) o.vx = 0;
        if (Math.abs(o.vy) < 1) o.vy = 0;
      }
      if (o.life < 900) {
        o.life -= dt;
        if (o.life <= 0) o.dead = true;
      }
    }

    // 磁吸光球与吞噬
    const buf = this._queryBuf;
    for (let i = 0; i < this.snakes.length; i++) {
      const s = this.snakes[i];
      if (!s.alive) continue;
      const baseMagnetR = (s.radius + 54) * (s.skin.magnetMul || 1);
      const queryR = baseMagnetR * 1.18;
      this._orbGrid.query(s.x, s.y, queryR, buf);

      for (let j = 0; j < buf.length; j++) {
        const orb = buf[j];
        if (orb.dead) continue;
        const dx = s.x - orb.x;
        const dy = s.y - orb.y;
        const dist = Math.hypot(dx, dy);
        const magR = orb.isDeathOrb ? baseMagnetR * 1.18 : baseMagnetR;
        if (dist > magR) continue;

        const eatDist = s.radius + orb.r + 7;
        if (dist <= eatDist) {
          orb.dead = true;
          const gain = orb.value * (s.skin.massGainMul || 1);
          s.mass += gain;
          if (s.mass > s.peakMass) s.peakMass = s.mass;

          if (s.isPlayer) {
            this.playerCombo = Math.min(24, this.playerCombo + 1);
            this.playerComboTimer = 1.65;
            if (orb.isDeathOrb) {
              this.playerBurstAccum += gain;
              this.playerBurstTimer = 0.24;
            }
            this._emit({
              type: 'orb_eat',
              value: gain,
              combo: this.playerCombo,
              isDeathOrb: orb.isDeathOrb,
              x: orb.x,
              y: orb.y,
            });
          }
        } else if (dist > 1e-4) {
          // 顺滑磁吸弧线吸入蛇口
          const pullStrength = 1 - dist / magR;
          const pullSpeed = (orb.isDeathOrb ? 520 : 420) + 320 * pullStrength;
          const stepDist = Math.min(dist, pullSpeed * dt);
          orb.x += (dx / dist) * stepDist;
          orb.y += (dy / dist) * stepDist;
          orb.magnetTargetId = s.id;
        }
      }
    }

    // 原地压缩死亡光球，避免每帧分配新数组
    let write = 0;
    for (let i = 0; i < this.orbs.length; i++) {
      if (!this.orbs[i].dead) {
        this.orbs[write++] = this.orbs[i];
      }
    }
    this.orbs.length = write;
  }

  _resolveCollisions() {
    const pendingKills = [];
    const markedDead = new Set();
    const buf = this._queryBuf;

    for (let i = 0; i < this.snakes.length; i++) {
      const snake = this.snakes[i];
      if (!snake.alive || markedDead.has(snake.id)) continue;

      // 1) 圆形星脉边界力场检测
      const distCenter = Math.hypot(snake.x, snake.y);
      if (distCenter + snake.radius * 0.65 >= this.arenaRadius) {
        if (snake.spawnShield > 0) {
          // 出生保护期间柔和推回场内
          const safeR = this.arenaRadius - snake.radius * 0.85;
          if (distCenter > 1e-4) {
            snake.x = (snake.x / distCenter) * safeR;
            snake.y = (snake.y / distCenter) * safeR;
            snake.segments[0].x = snake.x;
            snake.segments[0].y = snake.y;
            snake.angle = Math.atan2(-snake.y, -snake.x);
            snake.targetAngle = snake.angle;
          }
        } else {
          markedDead.add(snake.id);
          pendingKills.push({ victim: snake, killer: null, reason: 'boundary' });
          continue;
        }
      }

      // 2) 相位护盾（出生护盾或 1.5s 击杀相位护盾）期间头部免疫蛇身碰撞
      if (snake.spawnShield > 0 || snake.shieldTimer > 0) continue;

      // 3) 空间网格查询附近所有宿敌身体段落
      this._segGrid.query(snake.x, snake.y, snake.radius + 40, buf);
      let hitKiller = null;
      let hitReason = 'body';

      for (let j = 0; j < buf.length; j++) {
        const entry = buf[j];
        const other = entry.snake;
        if (other === snake || !other.alive || other.spawnShield > 0) continue;

        const seg = entry.seg;
        const dx = seg.x - snake.x;
        const dy = seg.y - snake.y;
        const hitDist = snake.radius * 0.76 + other.radius * 0.76;
        if (dx * dx + dy * dy >= hitDist * hitDist) continue;

        if (entry.index >= 1) {
          // 蛇头撞入宿敌蛇身 -> 立即判定截杀
          hitKiller = other;
          hitReason = 'body';
          break;
        }

        // 蛇头正面对撞：谁的鼻尖更直冲对方侧腹谁落败，完全对称则质量大者胜
        const d = Math.max(1e-4, Math.hypot(dx, dy));
        const nx = dx / d;
        const ny = dy / d;
        const dotSelf = Math.cos(snake.angle) * nx + Math.sin(snake.angle) * ny;
        const dotOther = Math.cos(other.angle) * -nx + Math.sin(other.angle) * -ny;

        if (dotSelf > dotOther + 0.12) {
          hitKiller = other;
          hitReason = 'head';
          break;
        }
        if (Math.abs(dotSelf - dotOther) <= 0.12) {
          if (other.mass > snake.mass + 2 || (!snake.isPlayer && other.isPlayer && Math.abs(other.mass - snake.mass) <= 2)) {
            hitKiller = other;
            hitReason = 'head';
            break;
          }
        }
      }

      if (hitKiller) {
        markedDead.add(snake.id);
        pendingKills.push({ victim: snake, killer: hitKiller, reason: hitReason });
      }
    }

    for (let i = 0; i < pendingKills.length; i++) {
      const k = pendingKills[i];
      if (k.victim.alive) {
        this._killSnake(k.victim, k.killer, k.reason);
      }
    }
  }

  _killSnake(victim, killer, reason) {
    victim.alive = false;
    victim.boosting = false;
    victim.wantBoost = false;
    victim.deathReason = reason;
    victim.killedByName = killer ? killer.name : '';

    // 沿整条蛇身爆裂为绚烂的高价值能量光河
    const segs = victim.segments;
    const totalDropMass = Math.max(14, victim.mass * 0.84);
    const orbCount = clamp(Math.round(segs.length * 0.65), 10, 64);
    const perOrbMass = totalDropMass / orbCount;
    const orbRadius = clamp(7.5 + Math.sqrt(perOrbMass) * 1.35, 8.2, 15.5);

    for (let i = 0; i < orbCount; i++) {
      const segIdx = Math.min(segs.length - 1, Math.floor((i / orbCount) * segs.length));
      const seg = segs[segIdx];
      const scatterAng = this.rng() * Math.PI * 2;
      const scatterDist = this.rng() * (victim.radius * 0.95);
      const speed = 35 + this.rng() * 80;
      const isGoldCore = i % 3 === 0;
      this.spawnOrb({
        x: seg.x + Math.cos(scatterAng) * scatterDist,
        y: seg.y + Math.sin(scatterAng) * scatterDist,
        vx: Math.cos(scatterAng) * speed,
        vy: Math.sin(scatterAng) * speed,
        value: perOrbMass,
        r: orbRadius * (0.9 + this.rng() * 0.24),
        fill: isGoldCore ? '#fde68a' : victim.skin.primary,
        core: isGoldCore ? '#ffffff' : victim.skin.secondary,
        isDeathOrb: true,
        isBoostOrb: false,
        life: 32,
      });
    }

    // 震波与金属碎屑光瀑
    this.shockwaves.push({
      x: victim.x,
      y: victim.y,
      r: victim.radius * 0.8,
      maxR: clamp(110 + victim.radius * 5.2, 130, 260),
      color: killer ? killer.skin.core : '#f43f5e',
      secondary: '#fde68a',
      life: 0.56,
      maxLife: 0.56,
    });

    const sparkCount = clamp(Math.round(18 + victim.radius * 0.9), 20, 44);
    for (let i = 0; i < sparkCount; i++) {
      if (this.particles.length >= 260) break;
      const a = (i / sparkCount) * Math.PI * 2 + (this.rng() - 0.5) * 0.3;
      const spd = 90 + this.rng() * 240;
      this.particles.push({
        x: victim.x,
        y: victim.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: 2.4 + this.rng() * 3.4,
        color: i % 3 === 0 ? '#fde68a' : i % 2 === 0 ? victim.skin.primary : '#38bdf8',
        life: 0.42 + this.rng() * 0.36,
        maxLife: 0.78,
      });
    }

    // 在雷达小地图上标记高能光河爆发信标
    this.burstMarkers.push({
      x: victim.x,
      y: victim.y,
      mass: Math.round(totalDropMass),
      life: 8.0,
      maxLife: 8.0,
    });
    if (this.burstMarkers.length > 8) {
      this.burstMarkers.shift();
    }

    // 击杀者奖励：击杀计数 + 连杀判定 + 1.5s 击杀瞬时相位护盾
    if (killer && killer.alive) {
      killer.kills += 1;
      killer.killStreak = killer.killStreakTimer > 0 ? killer.killStreak + 1 : 1;
      killer.killStreakTimer = 9.0;
      killer.shieldTimer = Math.max(killer.shieldTimer, POST_KILL_SHIELD_SEC);
      killer.shieldKind = 'kill';

      if (killer.isPlayer) {
        this.shake = Math.min(18, this.shake + 11);
        const bannerText = getKillstreakLabel(killer.killStreak);
        this.banners.push({
          title: bannerText,
          sub: `粉碎 ${victim.name} · 爆落 ${Math.round(totalDropMass)} 星脉能量 · 1.5s 相位护盾`,
          color: killer.killStreak >= 2 ? '#e2a84b' : '#38bdf8',
          life: 2.6,
          maxLife: 2.6,
        });
        if (this.banners.length > 2) this.banners.shift();

        this.floatingTexts.push({
          x: victim.x,
          y: victim.y - 16,
          text: `击杀 ${victim.name} · +${Math.round(totalDropMass)} 光河`,
          color: '#fde68a',
          size: 20,
          life: 1.45,
          maxLife: 1.45,
        });
      }
    }

    const player = this.getPlayer();
    const nearPlayer = player && Math.hypot(victim.x - player.x, victim.y - player.y) < 620;
    if (nearPlayer && !victim.isPlayer && (!killer || !killer.isPlayer)) {
      this.shake = Math.min(12, this.shake + 5);
    }

    this._emit({
      type: 'snake_kill',
      killerId: killer ? killer.id : null,
      killerIsPlayer: Boolean(killer && killer.isPlayer),
      victimId: victim.id,
      victimName: victim.name,
      victimIsPlayer: victim.isPlayer,
      reason,
      x: victim.x,
      y: victim.y,
      dropMass: Math.round(totalDropMass),
      killStreak: killer ? killer.killStreak : 0,
      nearPlayer: Boolean(nearPlayer),
    });

    if (victim.isPlayer) {
      this.shake = 18;
      this.state = 'gameover';
      this._rebuildLeaderboard(false);
      this.summary = {
        finalLength: Math.floor(victim.mass),
        peakLength: Math.floor(victim.peakMass),
        kills: victim.kills,
        bestRank: this.bestRank,
        finalRank: this.playerRank,
        survivalSec: Math.floor(this.elapsed),
        deathReason: reason,
        killedByName: killer ? killer.name : '',
        skinId: victim.skin.id,
        skinName: victim.skin.name,
      };
      this._emit({
        type: 'gameover',
        summary: this.summary,
      });
    } else {
      // 宿敌排队复活，保持竞技场始终活跃 14 条宿敌
      this.respawnQueue.push({
        timer: 1.1 + this.rng() * 0.7,
        slotIndex: victim.slotIndex,
        behavior: victim.behavior,
        skin: victim.skin,
        name: victim.name,
      });
    }
  }

  _stepAI(dt) {
    const probeBuf = this._probeBuf;
    const orbBuf = this._queryBuf;

    for (let i = 0; i < this.snakes.length; i++) {
      const ai = this.snakes[i];
      if (!ai.alive || ai.isPlayer) continue;

      ai.boostCooldown = Math.max(0, ai.boostCooldown - dt);
      ai.boostBurstTimer = Math.max(0, ai.boostBurstTimer - dt);
      ai.aiDecisionTimer -= dt;
      if (ai.aiDecisionTimer > 0) {
        ai.wantBoost = ai.boostBurstTimer > 0 && ai.mass > MIN_BOOST_MASS + 10;
        continue;
      }
      ai.aiDecisionTimer = 0.08 + this.rng() * 0.06;

      // 1) 圆形边界规避（所有性格严格避墙，避免无脑撞墙自杀）
      const distCenter = Math.hypot(ai.x, ai.y);
      const wallMargin = ai.behavior === 'evader' ? 255 : 210;
      if (distCenter > this.arenaRadius - wallMargin) {
        const inward = Math.atan2(-ai.y, -ai.x);
        const tangentOffset = ai.slotIndex % 2 === 0 ? 0.32 : -0.32;
        ai.targetAngle = normalizeAngle(
          distCenter > this.arenaRadius - 115 ? inward : inward + tangentOffset
        );
        ai.boostBurstTimer = 0;
        ai.wantBoost = false;
        continue;
      }

      // 2) 蛇身前向三触须碰撞预测（精准优雅绕开即将撞上的蛇身）
      const lookDist = (ai.behavior === 'evader' ? 168 : 132) + ai.radius * 2.1 + (ai.boosting ? 42 : 0);
      this._segGrid.query(
        ai.x + Math.cos(ai.angle) * (lookDist * 0.5),
        ai.y + Math.sin(ai.angle) * (lookDist * 0.5),
        lookDist * 0.85,
        probeBuf
      );

      let repX = 0;
      let repY = 0;
      let dangerScore = 0;
      const fwdX = Math.cos(ai.angle);
      const fwdY = Math.sin(ai.angle);

      for (let j = 0; j < probeBuf.length; j++) {
        const entry = probeBuf[j];
        const other = entry.snake;
        if (other === ai || !other.alive || other.spawnShield > 0) continue;
        const dx = entry.seg.x - ai.x;
        const dy = entry.seg.y - ai.y;
        const dist = Math.hypot(dx, dy);
        const safeDist = lookDist + other.radius;
        if (dist > safeDist || dist < 1e-4) continue;

        const dirDot = (dx * fwdX + dy * fwdY) / dist;
        // 重点关注前方 125 度扇区内的宿敌身体
        if (dirDot > -0.25) {
          const weight = Math.pow(1 - dist / safeDist, 2) * (dirDot + 0.55);
          repX -= (dx / dist) * weight;
          repY -= (dy / dist) * weight;
          if (weight > dangerScore) dangerScore = weight;
        }
      }

      if (dangerScore > 0.16 && (Math.abs(repX) > 1e-4 || Math.abs(repY) > 1e-4)) {
        ai.targetAngle = Math.atan2(repY, repX);
        // 紧急避险时 Evader 可短促冲刺脱困，其它性格停止盲目冲刺
        if (ai.behavior === 'evader' && dangerScore > 0.55 && ai.boostCooldown <= 0 && ai.mass > 46) {
          ai.boostBurstTimer = 0.35;
          ai.boostCooldown = 2.4;
        } else {
          ai.boostBurstTimer = 0;
        }
        ai.wantBoost = ai.boostBurstTimer > 0;
        continue;
      }

      // 3) 性格差异化战术：掠食猎手 (Hunter) / 拾荒吞噬者 (Scavenger) / 游走闪避者 (Evader)
      let decided = false;

      if (ai.behavior === 'hunter' && ai.mass > 46) {
        let bestPrey = null;
        let bestPreyScore = 0;
        for (let k = 0; k < this.snakes.length; k++) {
          const other = this.snakes[k];
          if (other === ai || !other.alive || other.spawnShield > 0 || other.shieldTimer > 0) continue;
          const d = Math.hypot(other.x - ai.x, other.y - ai.y);
          if (d < 130 || d > 430) continue;
          const score = (460 - d) + Math.min(180, other.mass * 0.65);
          if (score > bestPreyScore) {
            bestPreyScore = score;
            bestPrey = other;
          }
        }
        if (bestPrey) {
          // 预判截杀点：冲向宿敌头部前方切线位置逼其撞上自己身体
          const leadTime = 0.58;
          const cutX = bestPrey.x + Math.cos(bestPrey.angle) * bestPrey.speed * leadTime;
          const cutY = bestPrey.y + Math.sin(bestPrey.angle) * bestPrey.speed * leadTime;
          if (Math.hypot(cutX, cutY) < this.arenaRadius - 140) {
            ai.targetAngle = Math.atan2(cutY - ai.y, cutX - ai.x);
            const distCut = Math.hypot(cutX - ai.x, cutY - ai.y);
            if (distCut < 280 && ai.boostCooldown <= 0 && ai.mass > 52) {
              ai.boostBurstTimer = 0.65 + this.rng() * 0.5;
              ai.boostCooldown = 2.6 + this.rng() * 1.4;
            }
            decided = true;
          }
        }
      }

      if (!decided && ai.behavior === 'scavenger' && this.burstMarkers.length > 0) {
        // 拾荒者优先直奔附近新鲜的巨蛇死亡光河爆发区
        let bestBurst = null;
        let bestBurstScore = 0;
        for (let b = 0; b < this.burstMarkers.length; b++) {
          const m = this.burstMarkers[b];
          const d = Math.hypot(m.x - ai.x, m.y - ai.y);
          if (d > 640 || d < 75) continue;
          const score = m.mass / (d + 80);
          if (score > bestBurstScore) {
            bestBurstScore = score;
            bestBurst = m;
          }
        }
        if (bestBurst) {
          ai.targetAngle = Math.atan2(bestBurst.y - ai.y, bestBurst.x - ai.x);
          if (ai.boostCooldown <= 0 && ai.mass > 48 && bestBurst.mass >= 45) {
            ai.boostBurstTimer = 0.7;
            ai.boostCooldown = 2.8;
          }
          decided = true;
        }
      }

      if (!decided) {
        // 搜索局部高价值光球集群
        const scanR = ai.behavior === 'scavenger' ? 360 : 280;
        this._orbGrid.query(ai.x, ai.y, scanR, orbBuf);
        let bestOrb = null;
        let bestScore = -1;
        for (let j = 0; j < orbBuf.length; j++) {
          const orb = orbBuf[j];
          if (orb.dead) continue;
          const dx = orb.x - ai.x;
          const dy = orb.y - ai.y;
          const d = Math.hypot(dx, dy);
          if (d > scanR || d < 8) continue;
          const align = (dx * fwdX + dy * fwdY) / d;
          const deathMul = orb.isDeathOrb ? (ai.behavior === 'scavenger' ? 5.2 : 3.2) : 1.0;
          const score = (orb.value * deathMul * (1.2 + align * 0.45)) / (d + 36);
          if (score > bestScore) {
            bestScore = score;
            bestOrb = orb;
          }
        }

        if (bestOrb) {
          ai.targetAngle = Math.atan2(bestOrb.y - ai.y, bestOrb.x - ai.x);
          if (bestOrb.isDeathOrb && ai.behavior === 'scavenger' && ai.boostCooldown <= 0 && ai.mass > 44) {
            ai.boostBurstTimer = 0.45;
            ai.boostCooldown = 2.4;
          }
        } else {
          // 优雅弧线巡游
          ai.aiWanderTimer -= 0.12;
          if (ai.aiWanderTimer <= 0) {
            ai.aiWanderTimer = 1.6 + this.rng() * 2.4;
            ai.aiWanderAngle = normalizeAngle(ai.angle + (this.rng() - 0.5) * 1.45);
          }
          ai.targetAngle = ai.aiWanderAngle;
        }
      }

      ai.wantBoost = ai.boostBurstTimer > 0 && ai.mass > MIN_BOOST_MASS + 10;
    }
  }

  _stepRespawnsAndAmbient(dt) {
    // 复活已阵亡的宿敌，保持 14 条自治 AI 活跃
    for (let i = this.respawnQueue.length - 1; i >= 0; i--) {
      const job = this.respawnQueue[i];
      job.timer -= dt;
      if (job.timer <= 0) {
        this.respawnQueue.splice(i, 1);
        const pos = this._findSafeSpawnPosition(240);
        const angle = normalizeAngle(Math.atan2(-pos.y, -pos.x) + (this.rng() - 0.5) * 1.3);
        const respawnMass = 36 + this.rng() * 98;
        const fresh = this._createSnake({
          isPlayer: false,
          name: job.name,
          skin: job.skin,
          behavior: job.behavior,
          x: pos.x,
          y: pos.y,
          angle,
          mass: respawnMass,
          spawnShield: SPAWN_SHIELD_SEC,
          slotIndex: job.slotIndex,
        });
        // 替换旧阵亡槽位，保持 snakes 列表整洁定长
        const deadIdx = this.snakes.findIndex((s) => !s.alive && !s.isPlayer && s.slotIndex === job.slotIndex);
        if (deadIdx >= 0) {
          this.snakes[deadIdx] = fresh;
        } else {
          this.snakes.push(fresh);
        }
      }
    }

    // 补充自然星脉光球
    let ambientCount = 0;
    for (let i = 0; i < this.orbs.length; i++) {
      if (!this.orbs[i].isDeathOrb && !this.orbs[i].isBoostOrb) ambientCount++;
    }
    const deficit = Math.min(8, BASE_AMBIENT_ORBS - ambientCount);
    for (let i = 0; i < deficit; i++) {
      this._spawnAmbientOrb();
    }
  }

  _stepEffects(dt) {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const w = this.shockwaves[i];
      w.life -= dt;
      const t = 1 - Math.max(0, w.life / w.maxLife);
      w.r = w.maxR * (0.14 + 0.86 * (1 - Math.pow(1 - t, 3)));
      if (w.life <= 0) this.shockwaves.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const damp = Math.pow(0.14, dt);
      p.vx *= damp;
      p.vy *= damp;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const f = this.floatingTexts[i];
      f.life -= dt;
      f.y -= 34 * dt;
      if (f.life <= 0) this.floatingTexts.splice(i, 1);
    }

    for (let i = this.banners.length - 1; i >= 0; i--) {
      const b = this.banners[i];
      b.life -= dt;
      if (b.life <= 0) this.banners.splice(i, 1);
    }

    for (let i = this.burstMarkers.length - 1; i >= 0; i--) {
      const m = this.burstMarkers[i];
      m.life -= dt;
      if (m.life <= 0) this.burstMarkers.splice(i, 1);
    }
  }

  _rebuildLeaderboard(allowCrownEvent) {
    const alive = [];
    for (let i = 0; i < this.snakes.length; i++) {
      const s = this.snakes[i];
      s.isLeader = false;
      if (s.alive) alive.push(s);
    }

    alive.sort((a, b) => {
      if (b.mass !== a.mass) return b.mass - a.mass;
      if (b.kills !== a.kills) return b.kills - a.kills;
      return a.id < b.id ? -1 : 1;
    });

    const prevLeaderId = this.leaderId;
    this.leaderId = alive.length > 0 ? alive[0].id : null;
    if (alive.length > 0) {
      alive[0].isLeader = true;
    }

    this.leaderboard = alive.map((s, idx) => ({
      id: s.id,
      name: s.name,
      mass: Math.floor(s.mass),
      kills: s.kills,
      isPlayer: s.isPlayer,
      skinId: s.skin.id,
      primaryColor: s.skin.primary,
      rank: idx + 1,
    }));

    const playerEntry = this.leaderboard.find((e) => e.isPlayer);
    if (playerEntry) {
      this.playerRank = playerEntry.rank;
      if (this.playerRank < this.bestRank) {
        this.bestRank = this.playerRank;
      }
    }

    if (allowCrownEvent && this.leaderId === 'player' && prevLeaderId !== 'player') {
      this.banners.push({
        title: '登顶王座 · #1 星脉霸主',
        sub: '黄金王冠已加冕，全图雷达正在锁定你的方位',
        color: '#e2a84b',
        life: 2.8,
        maxLife: 2.8,
      });
      if (this.banners.length > 2) this.banners.shift();
      this._emit({ type: 'rank_crown' });
    }
  }
}
