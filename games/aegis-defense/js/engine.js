import {
  GRID_COLS,
  GRID_ROWS,
  TILE_SIZE,
  WORLD_W,
  WORLD_H,
  getMapById,
  isBuildableTile,
  samplePathAtDistance,
  tileKey,
  tileToWorld,
} from './maps.js';

export { GRID_COLS, GRID_ROWS, TILE_SIZE, WORLD_W, WORLD_H };

export const SELL_REFUND_RATE = 0.75;
export const MAX_CAMPAIGN_WAVES = 20;

export const ORBITAL_STRIKE_CONFIG = Object.freeze({
  cooldown: 22,
  radius: 95,
  baseDamage: 180,
  waveDamage: 20,
  armorPierce: 0.85,
  shieldBonus: 1.5,
  stunDuration: 1.8,
  bossStunDuration: 0.9,
});

export const TARGET_MODES = Object.freeze([
  { id: 'first', label: '最前' },
  { id: 'strong', label: '最强' },
  { id: 'weak', label: '残血' },
]);

export const TOWER_ORDER = Object.freeze(['railgun', 'cryo', 'tesla', 'beam', 'mortar']);

export const TOWER_DEFS = Object.freeze({
  railgun: {
    id: 'railgun',
    name: '轨道机炮',
    shortTag: '速射',
    hotkey: '1',
    cost: 60,
    color: '#7dd3fc',
    accent: '#38bdf8',
    desc: '高速动能弹药，稳定点杀快速目标',
    levels: [
      {
        level: 1,
        name: '轨道机炮',
        cost: 60,
        damage: 16,
        range: 145,
        fireRate: 2.1,
        armorPierce: 0.12,
        projSpeed: 540,
      },
      {
        level: 2,
        name: '双联轨道炮',
        cost: 55,
        damage: 28,
        range: 160,
        fireRate: 2.5,
        armorPierce: 0.22,
        projSpeed: 580,
      },
    ],
    branches: {
      A: {
        key: 'A',
        id: 'gatling',
        name: '加特林风暴',
        shortDesc: '极限射速倾泻弹幕',
        cost: 110,
        damage: 26,
        range: 175,
        fireRate: 6.2,
        armorPierce: 0.25,
        projSpeed: 640,
      },
      B: {
        key: 'B',
        id: 'piercer',
        name: '穿甲重炮',
        shortDesc: '高伤 + 85% 破甲重击',
        cost: 115,
        damage: 94,
        range: 208,
        fireRate: 1.65,
        armorPierce: 0.85,
        projSpeed: 720,
      },
    },
  },
  cryo: {
    id: 'cryo',
    name: '霜冻信标',
    shortTag: '减速',
    hotkey: '2',
    cost: 75,
    color: '#bae6fd',
    accent: '#38bdf8',
    desc: '径向寒霜脉冲，群体减速控场',
    levels: [
      {
        level: 1,
        name: '霜冻信标',
        cost: 75,
        damage: 9,
        range: 128,
        fireRate: 0.85,
        armorPierce: 0.4,
        slowFactor: 0.38,
        slowDuration: 2.4,
        vulnBonus: 0,
        freezeEvery: 0,
      },
      {
        level: 2,
        name: '极寒信标',
        cost: 65,
        damage: 16,
        range: 142,
        fireRate: 1.0,
        armorPierce: 0.5,
        slowFactor: 0.48,
        slowDuration: 2.8,
        vulnBonus: 0.1,
        freezeEvery: 0,
      },
    ],
    branches: {
      A: {
        key: 'A',
        id: 'absolute_zero',
        name: '绝对零度',
        shortDesc: '周期深度冻结全部敌军',
        cost: 115,
        damage: 26,
        range: 158,
        fireRate: 1.1,
        armorPierce: 0.6,
        slowFactor: 0.56,
        slowDuration: 3.2,
        vulnBonus: 0.15,
        freezeEvery: 3,
        freezeDuration: 1.15,
        bossFreezeDuration: 0.45,
      },
      B: {
        key: 'B',
        id: 'brittle_field',
        name: '脆化力场',
        shortDesc: '减速目标承伤 +35%',
        cost: 115,
        damage: 22,
        range: 166,
        fireRate: 1.15,
        armorPierce: 0.6,
        slowFactor: 0.52,
        slowDuration: 3.6,
        vulnBonus: 0.35,
        freezeEvery: 0,
      },
    },
  },
  tesla: {
    id: 'tesla',
    name: '电弧尖塔',
    shortTag: '连锁',
    hotkey: '3',
    cost: 95,
    color: '#67e8f9',
    accent: '#22d3ee',
    desc: '瞬发连锁闪电，高效击穿护盾与集群',
    levels: [
      {
        level: 1,
        name: '电弧尖塔',
        cost: 95,
        damage: 24,
        range: 136,
        fireRate: 1.05,
        armorPierce: 0.55,
        shieldBonus: 1.35,
        chainCount: 3,
        chainRange: 96,
        chainFalloff: 0.86,
        microStun: 0,
      },
      {
        level: 2,
        name: '超导弧塔',
        cost: 80,
        damage: 40,
        range: 152,
        fireRate: 1.18,
        armorPierce: 0.65,
        shieldBonus: 1.45,
        chainCount: 4,
        chainRange: 106,
        chainFalloff: 0.88,
        microStun: 0,
      },
    ],
    branches: {
      A: {
        key: 'A',
        id: 'high_voltage',
        name: '高压雷柱',
        shortDesc: '高爆雷击 + 短暂麻痹',
        cost: 135,
        damage: 94,
        range: 170,
        fireRate: 1.15,
        armorPierce: 0.8,
        shieldBonus: 1.65,
        chainCount: 4,
        chainRange: 112,
        chainFalloff: 0.82,
        microStun: 0.2,
      },
      B: {
        key: 'B',
        id: 'storm_web',
        name: '磁暴星网',
        shortDesc: '同时连锁高达 7 个目标',
        cost: 135,
        damage: 56,
        range: 174,
        fireRate: 1.35,
        armorPierce: 0.72,
        shieldBonus: 1.5,
        chainCount: 7,
        chainRange: 128,
        chainFalloff: 0.92,
        microStun: 0,
      },
    },
  },
  beam: {
    id: 'beam',
    name: '聚能射线',
    shortTag: '递增',
    hotkey: '4',
    cost: 110,
    color: '#ffe4a8',
    accent: '#f5c16c',
    desc: '持续锁定熔金激光，锁定越久伤害指数飙升',
    levels: [
      {
        level: 1,
        name: '聚能射线',
        cost: 110,
        baseDps: 28,
        range: 156,
        armorPierce: 0.75,
        shieldBonus: 1.1,
        maxRamp: 2.2,
        rampDuration: 4.0,
        splitCount: 1,
      },
      {
        level: 2,
        name: '赤金光束塔',
        cost: 90,
        baseDps: 46,
        range: 172,
        armorPierce: 0.85,
        shieldBonus: 1.15,
        maxRamp: 2.5,
        rampDuration: 3.8,
        splitCount: 1,
      },
    ],
    branches: {
      A: {
        key: 'A',
        id: 'meltdown',
        name: '熔核光束',
        shortDesc: '3× 极限升温熔穿 Boss',
        cost: 145,
        baseDps: 84,
        range: 192,
        armorPierce: 0.95,
        shieldBonus: 1.25,
        maxRamp: 3.0,
        rampDuration: 3.2,
        splitCount: 1,
      },
      B: {
        key: 'B',
        id: 'prism_split',
        name: '双联折射',
        shortDesc: '同时折射灼烧第 2 目标',
        cost: 145,
        baseDps: 66,
        range: 186,
        armorPierce: 0.9,
        shieldBonus: 1.2,
        maxRamp: 2.6,
        rampDuration: 3.5,
        splitCount: 2,
        splitRatio: 0.75,
      },
    },
  },
  mortar: {
    id: 'mortar',
    name: '迫击星炮',
    shortTag: '溅射',
    hotkey: '5',
    cost: 105,
    color: '#fdba74',
    accent: '#fb923c',
    desc: '超远射程重型榴弹，大范围炮火溅射',
    levels: [
      {
        level: 1,
        name: '迫击星炮',
        cost: 105,
        damage: 48,
        range: 205,
        fireRate: 0.52,
        armorPierce: 0.3,
        splashRadius: 56,
        flightTime: 0.62,
      },
      {
        level: 2,
        name: '重型星炮',
        cost: 85,
        damage: 78,
        range: 226,
        fireRate: 0.58,
        armorPierce: 0.36,
        splashRadius: 65,
        flightTime: 0.6,
      },
    ],
    branches: {
      A: {
        key: 'A',
        id: 'cluster',
        name: '集束子母弹',
        shortDesc: '主爆裂后散布 4 枚子炸弹',
        cost: 140,
        damage: 118,
        range: 248,
        fireRate: 0.6,
        armorPierce: 0.42,
        splashRadius: 68,
        flightTime: 0.58,
        clusterCount: 4,
        clusterDamage: 48,
        clusterRadius: 46,
      },
      B: {
        key: 'B',
        id: 'thermite',
        name: '铝热火域',
        shortDesc: '弹坑留下 4.5s 灼烧火海',
        cost: 140,
        damage: 108,
        range: 248,
        fireRate: 0.62,
        armorPierce: 0.45,
        splashRadius: 74,
        flightTime: 0.58,
        burnDps: 36,
        burnRadius: 64,
        burnDuration: 4.5,
      },
    },
  },
});

export const ENEMY_DEFS = Object.freeze({
  scout: {
    id: 'scout',
    name: '侦察蜂',
    baseHp: 38,
    baseShield: 0,
    shieldRegen: 0,
    speed: 84,
    armor: 0,
    bounty: 10,
    score: 25,
    leakDamage: 1,
    radius: 10,
    color: '#fbbf24',
    accent: '#fef08a',
  },
  trooper: {
    id: 'trooper',
    name: '突击兵',
    baseHp: 74,
    baseShield: 0,
    shieldRegen: 0,
    speed: 56,
    armor: 0.06,
    bounty: 14,
    score: 35,
    leakDamage: 1,
    radius: 12,
    color: '#f87171',
    accent: '#fca5a5',
  },
  crab: {
    id: 'crab',
    name: '重甲盾蟹',
    baseHp: 175,
    baseShield: 0,
    shieldRegen: 0,
    speed: 37,
    armor: 0.52,
    bounty: 24,
    score: 70,
    leakDamage: 2,
    radius: 15,
    color: '#94a3b8',
    accent: '#ef4444',
  },
  carrier: {
    id: 'carrier',
    name: '护盾母艇',
    baseHp: 108,
    baseShield: 92,
    shieldRegen: 15,
    speed: 46,
    armor: 0.12,
    bounty: 25,
    score: 75,
    leakDamage: 2,
    radius: 14,
    color: '#38bdf8',
    accent: '#bae6fd',
  },
  splitter: {
    id: 'splitter',
    name: '分裂体',
    baseHp: 126,
    baseShield: 0,
    shieldRegen: 0,
    speed: 49,
    armor: 0.1,
    bounty: 18,
    score: 60,
    leakDamage: 2,
    radius: 13,
    color: '#fb923c',
    accent: '#fde68a',
    splitCount: 2,
  },
  boss: {
    id: 'boss',
    name: '蛛形重甲王',
    baseHp: 880,
    baseShield: 240,
    shieldRegen: 22,
    speed: 28,
    armor: 0.38,
    bounty: 150,
    score: 500,
    leakDamage: 5,
    radius: 22,
    color: '#dc2626',
    accent: '#f5c16c',
    isBoss: true,
  },
});

const BOSS_TITLES = Object.freeze({
  5: '铁爪蛛皇',
  10: '熔炉蛛将',
  15: '黑曜蛛霸',
  20: '深渊赤蛛帝',
});

export const HANDCRAFTED_WAVES = Object.freeze([
  // Wave 1
  {
    wave: 1,
    hpScale: 1.0,
    title: '前沿侦察',
    groups: [
      { type: 'scout', count: 5, interval: 0.85, delay: 0.2 },
      { type: 'trooper', count: 4, interval: 1.05, delay: 1.4 },
    ],
  },
  // Wave 2
  {
    wave: 2,
    hpScale: 1.08,
    title: '突击先遣',
    groups: [
      { type: 'trooper', count: 6, interval: 0.9, delay: 0.2 },
      { type: 'scout', count: 7, interval: 0.62, delay: 1.2 },
    ],
  },
  // Wave 3
  {
    wave: 3,
    hpScale: 1.15,
    title: '重甲首现',
    groups: [
      { type: 'trooper', count: 6, interval: 0.85, delay: 0.2 },
      { type: 'crab', count: 3, interval: 1.75, delay: 1.1 },
      { type: 'scout', count: 5, interval: 0.65, delay: 0.9 },
    ],
  },
  // Wave 4
  {
    wave: 4,
    hpScale: 1.24,
    title: '护盾编队',
    groups: [
      { type: 'carrier', count: 4, interval: 1.45, delay: 0.2 },
      { type: 'trooper', count: 8, interval: 0.72, delay: 1.0 },
    ],
  },
  // Wave 5 — BOSS 1
  {
    wave: 5,
    hpScale: 1.32,
    isBossWave: true,
    bossName: BOSS_TITLES[5],
    title: '铁爪蛛皇降临',
    groups: [
      { type: 'scout', count: 6, interval: 0.6, delay: 0.2 },
      { type: 'boss', count: 1, interval: 2.0, delay: 1.5, shieldScale: 0.45, bossName: BOSS_TITLES[5] },
      { type: 'trooper', count: 6, interval: 0.8, delay: 1.2 },
    ],
  },
  // Wave 6
  {
    wave: 6,
    hpScale: 1.44,
    title: '裂变单元',
    groups: [
      { type: 'splitter', count: 6, interval: 1.15, delay: 0.2 },
      { type: 'trooper', count: 7, interval: 0.72, delay: 1.0 },
    ],
  },
  // Wave 7
  {
    wave: 7,
    hpScale: 1.56,
    title: '蜂群狂潮',
    groups: [
      { type: 'scout', count: 16, interval: 0.42, delay: 0.2 },
      { type: 'splitter', count: 5, interval: 0.95, delay: 1.2 },
    ],
  },
  // Wave 8
  {
    wave: 8,
    hpScale: 1.72,
    title: '铁壁护航',
    groups: [
      { type: 'crab', count: 5, interval: 1.45, delay: 0.2 },
      { type: 'carrier', count: 6, interval: 1.15, delay: 0.9 },
    ],
  },
  // Wave 9
  {
    wave: 9,
    hpScale: 1.9,
    title: '合成强袭',
    groups: [
      { type: 'trooper', count: 10, interval: 0.58, delay: 0.2 },
      { type: 'splitter', count: 6, interval: 0.95, delay: 0.9 },
      { type: 'crab', count: 4, interval: 1.35, delay: 1.0 },
    ],
  },
  // Wave 10 — BOSS 2
  {
    wave: 10,
    hpScale: 2.1,
    isBossWave: true,
    bossName: BOSS_TITLES[10],
    title: '熔炉蛛将突袭',
    groups: [
      { type: 'carrier', count: 5, interval: 1.1, delay: 0.2 },
      { type: 'boss', count: 1, interval: 2.0, delay: 1.6, shieldScale: 0.9, bossName: BOSS_TITLES[10] },
      { type: 'crab', count: 4, interval: 1.4, delay: 1.2 },
    ],
  },
  // Wave 11
  {
    wave: 11,
    hpScale: 2.35,
    title: '裂变海啸',
    groups: [
      { type: 'splitter', count: 12, interval: 0.78, delay: 0.2 },
      { type: 'scout', count: 12, interval: 0.36, delay: 1.0 },
    ],
  },
  // Wave 12
  {
    wave: 12,
    hpScale: 2.6,
    title: '光盾舰队',
    groups: [
      { type: 'carrier', count: 10, interval: 0.92, delay: 0.2 },
      { type: 'trooper', count: 12, interval: 0.52, delay: 0.8 },
    ],
  },
  // Wave 13
  {
    wave: 13,
    hpScale: 2.9,
    title: '重蟹方阵',
    groups: [
      { type: 'crab', count: 9, interval: 1.18, delay: 0.2 },
      { type: 'splitter', count: 7, interval: 0.85, delay: 1.1 },
    ],
  },
  // Wave 14
  {
    wave: 14,
    hpScale: 3.2,
    title: '雷霆混编',
    groups: [
      { type: 'scout', count: 14, interval: 0.35, delay: 0.2 },
      { type: 'carrier', count: 7, interval: 0.9, delay: 0.8 },
      { type: 'crab', count: 6, interval: 1.15, delay: 0.9 },
    ],
  },
  // Wave 15 — BOSS 3
  {
    wave: 15,
    hpScale: 3.55,
    isBossWave: true,
    bossName: BOSS_TITLES[15],
    title: '黑曜蛛霸压境',
    groups: [
      { type: 'splitter', count: 7, interval: 0.82, delay: 0.2 },
      { type: 'boss', count: 1, interval: 2.0, delay: 1.5, shieldScale: 1.15, bossName: BOSS_TITLES[15] },
      { type: 'carrier', count: 6, interval: 0.95, delay: 1.0 },
      { type: 'crab', count: 4, interval: 1.25, delay: 0.9 },
    ],
  },
  // Wave 16
  {
    wave: 16,
    hpScale: 3.95,
    title: '超音速突防',
    groups: [
      { type: 'scout', count: 24, interval: 0.28, delay: 0.2 },
      { type: 'splitter', count: 9, interval: 0.72, delay: 0.9 },
    ],
  },
  // Wave 17
  {
    wave: 17,
    hpScale: 4.35,
    title: '破城集群',
    groups: [
      { type: 'crab', count: 9, interval: 1.05, delay: 0.2 },
      { type: 'carrier', count: 8, interval: 0.88, delay: 0.8 },
      { type: 'splitter', count: 8, interval: 0.78, delay: 0.8 },
    ],
  },
  // Wave 18
  {
    wave: 18,
    hpScale: 4.8,
    title: '钢铁洪流',
    groups: [
      { type: 'trooper', count: 18, interval: 0.4, delay: 0.2 },
      { type: 'crab', count: 8, interval: 0.95, delay: 0.7 },
      { type: 'carrier', count: 8, interval: 0.82, delay: 0.7 },
    ],
  },
  // Wave 19
  {
    wave: 19,
    hpScale: 5.3,
    title: '决战前夜',
    groups: [
      { type: 'splitter', count: 12, interval: 0.65, delay: 0.2 },
      { type: 'crab', count: 9, interval: 0.95, delay: 0.7 },
      { type: 'carrier', count: 9, interval: 0.78, delay: 0.7 },
      { type: 'scout', count: 16, interval: 0.28, delay: 0.6 },
    ],
  },
  // Wave 20 — FINAL BOSS
  {
    wave: 20,
    hpScale: 5.95,
    isBossWave: true,
    bossName: BOSS_TITLES[20],
    title: '深渊赤蛛帝决战',
    groups: [
      { type: 'crab', count: 6, interval: 1.0, delay: 0.2 },
      { type: 'carrier', count: 6, interval: 0.85, delay: 0.8 },
      { type: 'boss', count: 1, interval: 2.0, delay: 1.5, shieldScale: 1.45, hpBonus: 1.35, bossName: BOSS_TITLES[20] },
      { type: 'splitter', count: 10, interval: 0.7, delay: 1.1 },
      { type: 'scout', count: 14, interval: 0.3, delay: 0.8 },
    ],
  },
]);

export function getWaveSpec(waveNum) {
  if (waveNum >= 1 && waveNum <= HANDCRAFTED_WAVES.length) {
    return HANDCRAFTED_WAVES[waveNum - 1];
  }
  const extra = Math.max(1, waveNum - MAX_CAMPAIGN_WAVES);
  const hpScale = Number((6.2 * Math.pow(1.16, extra)).toFixed(2));
  const isBossWave = waveNum % 5 === 0;
  const groups = [
    { type: 'splitter', count: 8 + Math.min(14, extra), interval: 0.62, delay: 0.2 },
    { type: 'crab', count: 6 + Math.min(12, Math.floor(extra * 0.8)), interval: 0.9, delay: 0.7 },
    { type: 'carrier', count: 6 + Math.min(12, Math.floor(extra * 0.8)), interval: 0.76, delay: 0.7 },
    { type: 'scout', count: 12 + Math.min(20, extra * 2), interval: 0.26, delay: 0.6 },
  ];
  if (isBossWave) {
    const bossCount = extra >= 10 ? 2 : 1;
    groups.splice(2, 0, {
      type: 'boss',
      count: bossCount,
      interval: 4.0,
      delay: 1.3,
      shieldScale: 1.4 + extra * 0.08,
      hpBonus: 1.25 + extra * 0.06,
      bossName: `深渊赤蛛 Mk.${waveNum}`,
    });
  }
  return {
    wave: waveNum,
    hpScale,
    isBossWave,
    bossName: isBossWave ? `深渊赤蛛 Mk.${waveNum}` : null,
    title: isBossWave ? `无尽霸主 · 第 ${waveNum} 波` : `无尽攻势 · 第 ${waveNum} 波`,
    groups,
  };
}

export function getTowerStats(tower) {
  const def = TOWER_DEFS[tower.type];
  if (!def) return null;
  if (tower.level === 3 && tower.branch && def.branches[tower.branch]) {
    return def.branches[tower.branch];
  }
  return def.levels[Math.min(tower.level - 1, def.levels.length - 1)];
}

export class AegisDefenseGame {
  constructor({ mapId = 'canyon' } = {}) {
    this.reset(mapId);
  }

  reset(mapId = this.map?.id || 'canyon') {
    this.map = getMapById(mapId);
    this.status = 'playing'; // 'playing' | 'victory' | 'gameover'
    this.paused = false;
    this.speed = 1;
    this.endless = false;

    this.credits = this.map.startCredits;
    this.lives = this.map.startLives;
    this.maxLives = this.map.startLives;
    this.score = 0;
    this.kills = 0;
    this.towersBuilt = 0;
    this.stars = 0;

    this.wave = 0;
    this.waveActive = false;
    this.waveTitle = '准备部署防线';
    this.earlyBonusTimer = 0;
    this.orbitalCooldown = 0;
    this.time = 0;
    this.screenShake = 0;

    this._nextEntityId = 1;
    this.towers = [];
    this.towerTiles = new Map();
    this.enemies = [];
    this.spawnQueue = [];
    this.spawnTimer = 0;

    this.projectiles = [];
    this.bomblets = [];
    this.burnZones = [];
    this.effects = [];
    this.floatingTexts = [];
    this._events = [];
  }

  _emit(type, payload = {}) {
    this._events.push({ type, time: this.time, ...payload });
  }

  drainEvents() {
    const out = this._events;
    this._events = [];
    return out;
  }

  setPaused(flag) {
    this.paused = Boolean(flag);
  }

  setSpeed(mult) {
    if (mult === 1 || mult === 2 || mult === 3) {
      this.speed = mult;
    }
    return this.speed;
  }

  cycleSpeed() {
    this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 3 : 1;
    return this.speed;
  }

  getTowerAt(col, row) {
    return this.towerTiles.get(tileKey(col, row)) || null;
  }

  getTowerById(id) {
    return this.towers.find((t) => t.id === id) || null;
  }

  canBuildAt(col, row) {
    if (!isBuildableTile(this.map, col, row)) return false;
    if (this.towerTiles.has(tileKey(col, row))) return false;
    return true;
  }

  deployStarterDefense() {
    const types = ['railgun', 'cryo'];
    const cost = types.reduce((sum, type) => sum + TOWER_DEFS[type].cost, 0);
    if (this.status !== 'playing' || this.wave || this.towersBuilt || this.credits < cost) return false;

    // Choose a long firing window, then slow enemies where the cannon can reach them.
    const path = [];
    for (let d = 0; d < this.map.totalLength; d += TILE_SIZE / 4) {
      path.push(samplePathAtDistance(this.map, d));
    }
    const slots = [];
    for (let row = 0; row < GRID_ROWS; row++) {
      for (let col = 0; col < GRID_COLS; col++) {
        if (this.canBuildAt(col, row)) slots.push({ col, row, ...tileToWorld(col, row) });
      }
    }
    if (slots.length < types.length) return false;
    let covered = new Set();
    for (const type of types) {
      const range = getTowerStats({ type, level: 1 }).range;
      let best = null;
      for (const slot of slots) {
        if (!this.canBuildAt(slot.col, slot.row)) continue;
        const hits = path.filter(p => Math.hypot(slot.x - p.x, slot.y - p.y) <= range);
        const score = hits.length + hits.filter(p => covered.has(p)).length;
        if (!best || score > best.score) best = { ...slot, hits, score };
      }
      this.buildTower(type, best.col, best.row);
      covered = new Set(best.hits);
    }
    return true;
  }

  buildTower(type, col, row) {
    if (this.status !== 'playing') {
      return { ok: false, reason: 'not_playing' };
    }
    const def = TOWER_DEFS[type];
    if (!def) {
      return { ok: false, reason: 'invalid_type' };
    }
    if (!this.canBuildAt(col, row)) {
      return { ok: false, reason: 'blocked_tile' };
    }
    const cost = def.cost;
    if (this.credits < cost) {
      return { ok: false, reason: 'insufficient_credits' };
    }

    this.credits -= cost;
    const pos = tileToWorld(col, row);
    const tower = {
      id: this._nextEntityId++,
      type,
      col,
      row,
      x: pos.x,
      y: pos.y,
      level: 1,
      branch: null,
      targeting: 'first',
      totalSpent: cost,
      cooldown: 0,
      angle: 0,
      recoil: 0,
      spinAngle: 0,
      pulseCount: 0,
      kills: 0,
      totalDamage: 0,
      beamTargetId: null,
      beamLockTime: 0,
      beamRamp: 1,
      activeBeams: [],
      buildFlash: 0.35,
    };

    this.towers.push(tower);
    this.towerTiles.set(tileKey(col, row), tower);
    this.towersBuilt++;
    this._emit('build', { towerId: tower.id, towerType: type, col, row, cost });
    return { ok: true, tower };
  }

  getUpgradeOptions(towerId) {
    const tower = this.getTowerById(towerId);
    if (!tower) return [];
    const def = TOWER_DEFS[tower.type];
    if (tower.level === 1) {
      const lv2 = def.levels[1];
      return [{
        branch: null,
        level: 2,
        name: lv2.name,
        cost: lv2.cost,
        shortDesc: '全面提升火力与射程',
        stats: lv2,
      }];
    }
    if (tower.level === 2) {
      return ['A', 'B'].map((key) => {
        const b = def.branches[key];
        return {
          branch: key,
          id: b.id,
          level: 3,
          name: b.name,
          cost: b.cost,
          shortDesc: b.shortDesc,
          stats: b,
        };
      });
    }
    return [];
  }

  upgradeTower(towerId, branch = null) {
    if (this.status !== 'playing') {
      return { ok: false, reason: 'not_playing' };
    }
    const tower = this.getTowerById(towerId);
    if (!tower) {
      return { ok: false, reason: 'not_found' };
    }
    const def = TOWER_DEFS[tower.type];

    if (tower.level === 1) {
      const next = def.levels[1];
      if (this.credits < next.cost) {
        return { ok: false, reason: 'insufficient_credits' };
      }
      this.credits -= next.cost;
      tower.level = 2;
      tower.totalSpent += next.cost;
      tower.buildFlash = 0.4;
      this._emit('upgrade', { towerId: tower.id, level: 2, branch: null, cost: next.cost });
      return { ok: true, tower, cost: next.cost };
    }

    if (tower.level === 2) {
      let chosenKey = null;
      if (branch === 'A' || branch === 'a' || branch === def.branches.A.id) chosenKey = 'A';
      else if (branch === 'B' || branch === 'b' || branch === def.branches.B.id) chosenKey = 'B';
      if (!chosenKey) {
        return { ok: false, reason: 'branch_required' };
      }
      const next = def.branches[chosenKey];
      if (this.credits < next.cost) {
        return { ok: false, reason: 'insufficient_credits' };
      }
      this.credits -= next.cost;
      tower.level = 3;
      tower.branch = chosenKey;
      tower.totalSpent += next.cost;
      tower.buildFlash = 0.5;
      this._emit('upgrade', { towerId: tower.id, level: 3, branch: chosenKey, cost: next.cost });
      return { ok: true, tower, cost: next.cost };
    }

    return { ok: false, reason: 'max_level' };
  }

  getSellRefund(tower) {
    if (!tower) return 0;
    const rate = this.wave === 0 ? 1 : SELL_REFUND_RATE;
    return Math.round(tower.totalSpent * rate);
  }

  sellTower(towerId) {
    if (this.status !== 'playing') {
      return { ok: false, reason: 'not_playing' };
    }
    const idx = this.towers.findIndex((t) => t.id === towerId);
    if (idx === -1) {
      return { ok: false, reason: 'not_found' };
    }
    const tower = this.towers[idx];
    const refund = this.getSellRefund(tower);
    this.towers.splice(idx, 1);
    this.towerTiles.delete(tileKey(tower.col, tower.row));
    this.credits += refund;

    this._addFloatingText(tower.x, tower.y - 10, `+$${refund}`, '#f5c16c');
    this._emit('sell', { towerId, refund, col: tower.col, row: tower.row });
    return { ok: true, refund };
  }

  setTargeting(towerId, mode) {
    const tower = this.getTowerById(towerId);
    if (!tower) return { ok: false, reason: 'not_found' };
    if (mode !== 'first' && mode !== 'strong' && mode !== 'weak') {
      return { ok: false, reason: 'invalid_mode' };
    }
    tower.targeting = mode;
    return { ok: true, mode };
  }

  canCallNextWave() {
    if (this.status !== 'playing') return false;
    if (!this.endless && this.wave >= MAX_CAMPAIGN_WAVES) return false;
    if (this.wave === 0) return true;
    return this.spawnQueue.length === 0;
  }

  getEarlyCallBonus() {
    if (!this.canCallNextWave() || this.wave === 0) return 0;
    if (this.enemies.length > 0) {
      return Math.min(45, 16 + this.enemies.length * 2);
    }
    if (this.earlyBonusTimer > 0) {
      return Math.min(32, 8 + Math.ceil(this.earlyBonusTimer * 2.2));
    }
    return 0;
  }

  startNextWave() {
    if (!this.canCallNextWave()) {
      return { ok: false, reason: 'wave_spawning' };
    }

    const earlyBonus = this.getEarlyCallBonus();
    if (earlyBonus > 0) {
      this.credits += earlyBonus;
      this.score += earlyBonus * 3;
      const sp = this.map.points[0];
      this._addFloatingText(sp.x + 28, sp.y - 14, `提前 +$${earlyBonus}`, '#34d399');
    }

    this.wave += 1;
    const spec = getWaveSpec(this.wave);
    this.waveTitle = spec.title;
    this.waveActive = true;
    this.earlyBonusTimer = 0;

    let clock = 0;
    for (const group of spec.groups) {
      clock += group.delay || 0;
      for (let i = 0; i < group.count; i++) {
        this.spawnQueue.push({
          at: clock,
          type: group.type,
          hpScale: spec.hpScale * (group.hpBonus || 1),
          shieldScale: spec.hpScale * (group.shieldScale ?? 1),
          bossName: group.bossName || null,
        });
        clock += group.interval;
      }
    }
    this.spawnTimer = 0;

    this._emit('wave_start', {
      wave: this.wave,
      title: spec.title,
      isBossWave: Boolean(spec.isBossWave),
      bossName: spec.bossName || null,
      earlyBonus,
    });

    return {
      ok: true,
      wave: this.wave,
      earlyBonus,
      isBossWave: Boolean(spec.isBossWave),
    };
  }

  continueEndless() {
    if (this.status !== 'victory') return { ok: false };
    this.endless = true;
    this.status = 'playing';
    this.earlyBonusTimer = 10;
    return { ok: true };
  }

  triggerOrbitalStrike(x, y) {
    if (this.status !== 'playing') {
      return { ok: false, reason: 'not_playing' };
    }
    if (this.orbitalCooldown > 0) {
      return { ok: false, reason: 'cooldown', remaining: this.orbitalCooldown };
    }

    const clampedX = Math.max(0, Math.min(WORLD_W, x));
    const clampedY = Math.max(0, Math.min(WORLD_H, y));
    this.orbitalCooldown = ORBITAL_STRIKE_CONFIG.cooldown;

    const dmg = ORBITAL_STRIKE_CONFIG.baseDamage + Math.max(1, this.wave) * ORBITAL_STRIKE_CONFIG.waveDamage;
    const radius = ORBITAL_STRIKE_CONFIG.radius;
    let hits = 0;
    let kills = 0;
    let totalDamage = 0;

    const targets = [...this.enemies];
    for (const enemy of targets) {
      if (enemy.dead) continue;
      if (Math.hypot(enemy.x - clampedX, enemy.y - clampedY) <= radius + enemy.radius) {
        hits++;
        const stun = enemy.isBoss
          ? ORBITAL_STRIKE_CONFIG.bossStunDuration
          : ORBITAL_STRIKE_CONFIG.stunDuration;
        enemy.stunTimer = Math.max(enemy.stunTimer, stun);
        const res = this._damageEnemy(enemy, dmg, {
          armorPierce: ORBITAL_STRIKE_CONFIG.armorPierce,
          shieldBonus: ORBITAL_STRIKE_CONFIG.shieldBonus,
          sourceTower: null,
        });
        totalDamage += res.dealt;
        if (res.killed) kills++;
      }
    }

    this.effects.push({
      kind: 'orbital',
      x: clampedX,
      y: clampedY,
      radius,
      age: 0,
      duration: 0.85,
    });
    this.screenShake = Math.max(this.screenShake, 0.45);
    this._emit('orbital_strike', { x: clampedX, y: clampedY, hits, kills, totalDamage });

    return { ok: true, hits, kills, totalDamage };
  }

  _spawnEnemy({ type, hpScale = 1, shieldScale = 1, distance = 0, bossName = null, isSplitChild = false }) {
    const def = ENEMY_DEFS[type];
    if (!def) return null;
    const maxHp = Math.max(12, Math.round(def.baseHp * hpScale));
    const maxShield = def.baseShield > 0 ? Math.round(def.baseShield * shieldScale) : 0;
    const sample = samplePathAtDistance(this.map, distance);

    const enemy = {
      id: this._nextEntityId++,
      type,
      name: bossName || def.name,
      isBoss: Boolean(def.isBoss),
      isSplitChild,
      x: sample.x,
      y: sample.y,
      angle: sample.angle,
      distance,
      progress: sample.progress,
      hp: maxHp,
      maxHp,
      shield: maxShield,
      maxShield,
      shieldRegen: def.shieldRegen,
      shieldRegenDelay: 0,
      armor: def.armor,
      baseSpeed: def.speed,
      bounty: isSplitChild ? Math.max(5, Math.round(def.bounty * 0.55)) : def.bounty,
      score: isSplitChild ? 12 : def.score,
      leakDamage: def.leakDamage,
      radius: isSplitChild ? 8 : def.radius,
      color: def.color,
      accent: def.accent,
      slowFactor: 0,
      slowTimer: 0,
      vulnBonus: 0,
      vulnTimer: 0,
      freezeTimer: 0,
      stunTimer: 0,
      hitFlash: 0,
      walkPhase: Math.random() * Math.PI * 2,
      dead: false,
    };

    this.enemies.push(enemy);
    return enemy;
  }

  _damageEnemy(enemy, rawAmount, { armorPierce = 0, shieldBonus = 1, sourceTower = null } = {}) {
    if (!enemy || enemy.dead || rawAmount <= 0) {
      return { dealt: 0, killed: false };
    }

    const vulnMult = enemy.vulnTimer > 0 ? (1 + enemy.vulnBonus) : 1;
    let remaining = rawAmount * vulnMult;
    let dealt = 0;

    if (enemy.shield > 0) {
      const shieldPower = remaining * shieldBonus;
      enemy.shieldRegenDelay = 3.0;
      if (shieldPower <= enemy.shield) {
        enemy.shield -= shieldPower;
        dealt += shieldPower;
        remaining = 0;
      } else {
        const usedRatio = enemy.shield / shieldPower;
        dealt += enemy.shield;
        enemy.shield = 0;
        remaining *= (1 - usedRatio);
      }
    }

    if (remaining > 0) {
      const effArmor = enemy.armor * (1 - Math.max(0, Math.min(1, armorPierce)));
      const hpDmg = Math.max(0.5, remaining * (1 - effArmor));
      enemy.hp -= hpDmg;
      dealt += hpDmg;
    }

    enemy.hitFlash = Math.max(enemy.hitFlash, 0.12);
    if (sourceTower) {
      sourceTower.totalDamage += dealt;
    }

    if (enemy.hp <= 0) {
      enemy.hp = 0;
      enemy.dead = true;
      this._onEnemyKilled(enemy, sourceTower);
      return { dealt, killed: true };
    }

    return { dealt, killed: false };
  }

  _onEnemyKilled(enemy, sourceTower) {
    this.credits += enemy.bounty;
    this.score += enemy.score;
    this.kills += 1;
    if (sourceTower) {
      sourceTower.kills += 1;
    }

    this._addFloatingText(enemy.x, enemy.y - enemy.radius - 4, `+$${enemy.bounty}`, '#f5c16c');
    this.effects.push({
      kind: 'burst',
      x: enemy.x,
      y: enemy.y,
      radius: enemy.isBoss ? 48 : 20,
      color: enemy.isBoss ? '#f5c16c' : enemy.color,
      age: 0,
      duration: enemy.isBoss ? 0.55 : 0.28,
    });
    if (enemy.isBoss) {
      this.screenShake = Math.max(this.screenShake, 0.38);
    }

    this._emit('enemy_kill', {
      enemyId: enemy.id,
      enemyType: enemy.type,
      isBoss: enemy.isBoss,
      bounty: enemy.bounty,
      x: enemy.x,
      y: enemy.y,
    });

    // Splitter spawns 2 agile scout children right along the path!
    if (enemy.type === 'splitter' && !enemy.isSplitChild) {
      const waveSpec = getWaveSpec(Math.max(1, this.wave));
      const offsets = [-12, 12];
      for (const off of offsets) {
        const dist = Math.max(0, Math.min(this.map.totalLength - 8, enemy.distance + off));
        this._spawnEnemy({
          type: 'scout',
          hpScale: waveSpec.hpScale * 0.65,
          distance: dist,
          isSplitChild: true,
        });
      }
      this._emit('enemy_split', { x: enemy.x, y: enemy.y, count: 2 });
    }
  }

  _addFloatingText(x, y, text, color = '#f5c16c') {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      age: 0,
      duration: 0.95,
    });
  }

  _selectTarget(tower, range, excludeIds = null) {
    let best = null;
    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      if (excludeIds && excludeIds.has(enemy.id)) continue;
      const dist = Math.hypot(enemy.x - tower.x, enemy.y - tower.y);
      if (dist > range + enemy.radius * 0.5) continue;

      if (!best) {
        best = enemy;
        continue;
      }

      if (tower.targeting === 'first') {
        if (enemy.progress > best.progress) best = enemy;
      } else if (tower.targeting === 'strong') {
        const eTotal = enemy.hp + enemy.shield;
        const bTotal = best.hp + best.shield;
        if (eTotal > bTotal || (eTotal === bTotal && enemy.progress > best.progress)) {
          best = enemy;
        }
      } else if (tower.targeting === 'weak') {
        const eTotal = enemy.hp + enemy.shield;
        const bTotal = best.hp + best.shield;
        if (eTotal < bTotal || (eTotal === bTotal && enemy.progress > best.progress)) {
          best = enemy;
        }
      }
    }
    return best;
  }

  step(rawDt) {
    if (this.paused || this.status !== 'playing') return;
    if (!Number.isFinite(rawDt) || rawDt <= 0) return;

    const maxStep = 0.05;
    let remaining = rawDt;
    while (remaining > 1e-6) {
      const dt = Math.min(maxStep, remaining);
      remaining -= dt;
      this._stepFixed(dt);
      if (this.status !== 'playing') break;
    }
  }

  _stepFixed(dt) {
    this.time += dt;
    if (this.orbitalCooldown > 0) {
      this.orbitalCooldown = Math.max(0, this.orbitalCooldown - dt);
    }
    if (this.earlyBonusTimer > 0) {
      this.earlyBonusTimer = Math.max(0, this.earlyBonusTimer - dt);
    }
    if (this.screenShake > 0) {
      this.screenShake = Math.max(0, this.screenShake - dt);
    }

    // 1. Process wave spawn queue
    if (this.spawnQueue.length > 0) {
      this.spawnTimer += dt;
      while (this.spawnQueue.length > 0 && this.spawnQueue[0].at <= this.spawnTimer) {
        const next = this.spawnQueue.shift();
        this._spawnEnemy(next);
      }
    }

    // 2. Step burn zones (Mortar Lv.3B Thermite)
    for (let i = this.burnZones.length - 1; i >= 0; i--) {
      const z = this.burnZones[i];
      z.age += dt;
      if (z.age >= z.duration) {
        this.burnZones.splice(i, 1);
        continue;
      }
      for (const enemy of this.enemies) {
        if (enemy.dead) continue;
        if (Math.hypot(enemy.x - z.x, enemy.y - z.y) <= z.radius + enemy.radius * 0.4) {
          this._damageEnemy(enemy, z.dps * dt, { armorPierce: 0.6, sourceTower: z.sourceTower });
        }
      }
    }

    // 3. Step delayed cluster bomblets (Mortar Lv.3A)
    for (let i = this.bomblets.length - 1; i >= 0; i--) {
      const b = this.bomblets[i];
      b.age += dt;
      const t = Math.min(1, b.age / b.duration);
      b.x = b.startX + (b.targetX - b.startX) * t;
      b.y = b.startY + (b.targetY - b.startY) * t;
      b.arcHeight = Math.sin(t * Math.PI) * 26;
      if (b.age >= b.duration) {
        this._explodeSplash(b.targetX, b.targetY, b.radius, b.damage, 0.42, b.sourceTower, '#fb923c');
        this.bomblets.splice(i, 1);
      }
    }

    // 4. Step enemies (debuffs, shield regen, movement, leaks)
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.dead) {
        this.enemies.splice(i, 1);
        continue;
      }

      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.slowTimer > 0) {
        e.slowTimer = Math.max(0, e.slowTimer - dt);
        if (e.slowTimer === 0) e.slowFactor = 0;
      }
      if (e.vulnTimer > 0) {
        e.vulnTimer = Math.max(0, e.vulnTimer - dt);
        if (e.vulnTimer === 0) e.vulnBonus = 0;
      }
      if (e.freezeTimer > 0) e.freezeTimer = Math.max(0, e.freezeTimer - dt);
      if (e.stunTimer > 0) e.stunTimer = Math.max(0, e.stunTimer - dt);

      if (e.maxShield > 0 && e.shield < e.maxShield) {
        if (e.shieldRegenDelay > 0) {
          e.shieldRegenDelay = Math.max(0, e.shieldRegenDelay - dt);
        } else {
          e.shield = Math.min(e.maxShield, e.shield + e.shieldRegen * dt);
        }
      }

      const immobilized = e.freezeTimer > 0 || e.stunTimer > 0;
      const moveSpeed = immobilized ? 0 : e.baseSpeed * (1 - e.slowFactor);
      e.distance += moveSpeed * dt;
      e.walkPhase += moveSpeed * dt * 0.22;

      const sample = samplePathAtDistance(this.map, e.distance);
      e.x = sample.x;
      e.y = sample.y;
      e.angle = sample.angle;
      e.progress = sample.progress;

      if (sample.finished) {
        e.dead = true;
        this.enemies.splice(i, 1);
        this.lives = Math.max(0, this.lives - e.leakDamage);
        this.screenShake = Math.max(this.screenShake, 0.3);
        const basePt = this.map.points[this.map.points.length - 1];
        this._addFloatingText(basePt.x, basePt.y - 18, `-${e.leakDamage} 核心`, '#f87171');
        this._emit('enemy_leak', { enemyType: e.type, damage: e.leakDamage, lives: this.lives });
        if (this.lives <= 0) {
          this.status = 'gameover';
          this._emit('gameover', { wave: this.wave, score: this.score });
          return;
        }
      }
    }

    // 5. Step towers
    for (const tower of this.towers) {
      if (tower.recoil > 0) tower.recoil = Math.max(0, tower.recoil - dt * 4.5);
      if (tower.buildFlash > 0) tower.buildFlash = Math.max(0, tower.buildFlash - dt);
      const stats = getTowerStats(tower);

      if (tower.type === 'beam') {
        this._stepBeamTower(tower, stats, dt);
        continue;
      }

      if (tower.cooldown > 0) {
        tower.cooldown = Math.max(0, tower.cooldown - dt);
      }

      if (tower.type === 'cryo') {
        tower.spinAngle += dt * 1.4;
        if (tower.cooldown <= 0) {
          const inRange = this.enemies.filter(
            (e) => !e.dead && Math.hypot(e.x - tower.x, e.y - tower.y) <= stats.range + e.radius * 0.4
          );
          if (inRange.length > 0) {
            this._fireCryo(tower, stats, inRange);
            tower.cooldown = 1 / stats.fireRate;
          }
        }
        continue;
      }

      const target = this._selectTarget(tower, stats.range);
      if (!target) continue;

      tower.angle = Math.atan2(target.y - tower.y, target.x - tower.x);
      if (tower.type === 'railgun' && tower.branch === 'A') {
        tower.spinAngle += dt * 18;
      }

      if (tower.cooldown <= 0) {
        if (tower.type === 'railgun') {
          this._fireRailgun(tower, stats, target);
        } else if (tower.type === 'tesla') {
          this._fireTesla(tower, stats, target);
        } else if (tower.type === 'mortar') {
          this._fireMortar(tower, stats, target);
        }
        tower.cooldown = 1 / stats.fireRate;
      }
    }

    // 6. Step projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (p.kind === 'railgun') {
        const target = this.enemies.find((e) => e.id === p.targetId && !e.dead);
        if (target) {
          p.targetX = target.x;
          p.targetY = target.y;
        }
        const dx = p.targetX - p.x;
        const dy = p.targetY - p.y;
        const dist = Math.hypot(dx, dy);
        const stepDist = p.speed * dt;
        if (dist <= stepDist + 6) {
          if (target) {
            this._damageEnemy(target, p.damage, {
              armorPierce: p.armorPierce,
              sourceTower: p.sourceTower,
            });
          }
          this.effects.push({
            kind: 'spark',
            x: p.targetX,
            y: p.targetY,
            color: p.color,
            age: 0,
            duration: 0.14,
          });
          this.projectiles.splice(i, 1);
        } else {
          p.x += (dx / dist) * stepDist;
          p.y += (dy / dist) * stepDist;
          p.angle = Math.atan2(dy, dx);
        }
      } else if (p.kind === 'mortar') {
        p.age += dt;
        const t = Math.min(1, p.age / p.flightTime);
        p.x = p.startX + (p.targetX - p.startX) * t;
        p.y = p.startY + (p.targetY - p.startY) * t;
        p.arcHeight = Math.sin(t * Math.PI) * 58;
        if (p.age >= p.flightTime) {
          this._explodeSplash(
            p.targetX,
            p.targetY,
            p.splashRadius,
            p.damage,
            p.armorPierce,
            p.sourceTower,
            '#fb923c'
          );
          if (p.clusterCount > 0) {
            for (let k = 0; k < p.clusterCount; k++) {
              const ang = (Math.PI * 2 * k) / p.clusterCount + 0.4;
              const spread = 34;
              this.bomblets.push({
                startX: p.targetX,
                startY: p.targetY,
                x: p.targetX,
                y: p.targetY,
                targetX: Math.max(15, Math.min(WORLD_W - 15, p.targetX + Math.cos(ang) * spread)),
                targetY: Math.max(15, Math.min(WORLD_H - 15, p.targetY + Math.sin(ang) * spread)),
                radius: p.clusterRadius,
                damage: p.clusterDamage,
                age: 0,
                duration: 0.3,
                arcHeight: 0,
                sourceTower: p.sourceTower,
              });
            }
          }
          if (p.burnDps > 0) {
            this.burnZones.push({
              x: p.targetX,
              y: p.targetY,
              radius: p.burnRadius,
              dps: p.burnDps,
              age: 0,
              duration: p.burnDuration,
              sourceTower: p.sourceTower,
            });
          }
          this.projectiles.splice(i, 1);
        }
      }
    }

    // Cleanup newly killed enemies before checking wave completion
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].dead) this.enemies.splice(i, 1);
    }

    // 7. Step VFX & floating texts
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.age += dt;
      if (fx.age >= fx.duration) this.effects.splice(i, 1);
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.age += dt;
      ft.y -= 22 * dt;
      if (ft.age >= ft.duration) this.floatingTexts.splice(i, 1);
    }

    // 8. Check wave completion
    if (this.waveActive && this.spawnQueue.length === 0 && this.enemies.length === 0) {
      this.waveActive = false;
      const clearBonus = 15 + this.wave * 3;
      this.credits += clearBonus;
      this.score += clearBonus * 4;
      this._emit('wave_clear', { wave: this.wave, bonus: clearBonus });

      if (!this.endless && this.wave >= MAX_CAMPAIGN_WAVES && this.lives > 0) {
        this.status = 'victory';
        this.stars = this.lives >= 18 ? 3 : this.lives >= 10 ? 2 : 1;
        this._emit('victory', { wave: this.wave, stars: this.stars, score: this.score, lives: this.lives });
      } else {
        this.earlyBonusTimer = 10;
      }
    }
  }

  _fireRailgun(tower, stats, target) {
    tower.recoil = 1;
    const muzzleDist = 18;
    const sx = tower.x + Math.cos(tower.angle) * muzzleDist;
    const sy = tower.y + Math.sin(tower.angle) * muzzleDist;
    const color = tower.branch === 'B' ? '#f5c16c' : '#7dd3fc';

    this.projectiles.push({
      kind: 'railgun',
      x: sx,
      y: sy,
      targetX: target.x,
      targetY: target.y,
      targetId: target.id,
      angle: tower.angle,
      speed: stats.projSpeed,
      damage: stats.damage,
      armorPierce: stats.armorPierce,
      color,
      heavy: tower.branch === 'B',
      sourceTower: tower,
    });
    this.effects.push({
      kind: 'muzzle',
      x: sx,
      y: sy,
      angle: tower.angle,
      color,
      age: 0,
      duration: 0.09,
    });
    this._emit('fire', { towerType: 'railgun', branch: tower.branch });
  }

  _fireCryo(tower, stats, targets) {
    tower.pulseCount += 1;
    const triggerFreeze = stats.freezeEvery > 0 && tower.pulseCount % stats.freezeEvery === 0;
    tower.recoil = 0.8;

    for (const enemy of targets) {
      if (enemy.dead) continue;
      enemy.slowFactor = Math.max(enemy.slowFactor, stats.slowFactor);
      enemy.slowTimer = Math.max(enemy.slowTimer, stats.slowDuration);
      if (stats.vulnBonus > 0) {
        enemy.vulnBonus = Math.max(enemy.vulnBonus, stats.vulnBonus);
        enemy.vulnTimer = Math.max(enemy.vulnTimer, stats.slowDuration);
      }
      if (triggerFreeze) {
        const dur = enemy.isBoss ? stats.bossFreezeDuration : stats.freezeDuration;
        enemy.freezeTimer = Math.max(enemy.freezeTimer, dur);
      }
      this._damageEnemy(enemy, stats.damage, {
        armorPierce: stats.armorPierce,
        sourceTower: tower,
      });
    }

    this.effects.push({
      kind: 'cryo_ring',
      x: tower.x,
      y: tower.y,
      maxRadius: stats.range,
      deepFreeze: triggerFreeze,
      brittle: tower.branch === 'B',
      age: 0,
      duration: 0.42,
    });
    this._emit('cryo_pulse', { deepFreeze: triggerFreeze, count: targets.length });
  }

  _fireTesla(tower, stats, primary) {
    tower.recoil = 0.7;
    const hitIds = new Set();
    const chainPoints = [{ x: tower.x, y: tower.y - 6 }];
    let current = primary;
    let dmg = stats.damage;

    for (let step = 0; step < stats.chainCount && current; step++) {
      hitIds.add(current.id);
      chainPoints.push({ x: current.x, y: current.y });
      if (step === 0 && stats.microStun > 0) {
        current.stunTimer = Math.max(current.stunTimer, current.isBoss ? stats.microStun * 0.4 : stats.microStun);
      }
      this._damageEnemy(current, dmg, {
        armorPierce: stats.armorPierce,
        shieldBonus: stats.shieldBonus,
        sourceTower: tower,
      });

      dmg *= stats.chainFalloff;

      // Find nearest unhit enemy within chainRange
      let nextEnemy = null;
      let bestDist = Infinity;
      for (const candidate of this.enemies) {
        if (candidate.dead || hitIds.has(candidate.id)) continue;
        const d = Math.hypot(candidate.x - current.x, candidate.y - current.y);
        if (d <= stats.chainRange && d < bestDist) {
          bestDist = d;
          nextEnemy = candidate;
        }
      }
      current = nextEnemy;
    }

    this.effects.push({
      kind: 'lightning',
      points: chainPoints,
      highVoltage: tower.branch === 'A',
      stormWeb: tower.branch === 'B',
      age: 0,
      duration: 0.22,
    });
    this._emit('tesla_arc', { targets: hitIds.size, branch: tower.branch });
  }

  _stepBeamTower(tower, stats, dt) {
    let primary = tower.beamTargetId
      ? this.enemies.find((e) => e.id === tower.beamTargetId && !e.dead)
      : null;

    if (primary) {
      const dist = Math.hypot(primary.x - tower.x, primary.y - tower.y);
      if (dist > stats.range + primary.radius * 0.6) {
        primary = null;
      }
    }

    if (!primary) {
      primary = this._selectTarget(tower, stats.range);
      tower.beamLockTime = 0;
      tower.beamTargetId = primary ? primary.id : null;
    }

    if (!primary) {
      tower.beamRamp = 1;
      tower.activeBeams = [];
      return;
    }

    tower.angle = Math.atan2(primary.y - tower.y, primary.x - tower.x);
    tower.beamLockTime = Math.min(stats.rampDuration, tower.beamLockTime + dt);
    const ramp = Math.pow(stats.maxRamp, tower.beamLockTime / stats.rampDuration);
    tower.beamRamp = ramp;

    const dps = stats.baseDps * ramp;
    this._damageEnemy(primary, dps * dt, {
      armorPierce: stats.armorPierce,
      shieldBonus: stats.shieldBonus,
      sourceTower: tower,
    });

    const muzzleX = tower.x + Math.cos(tower.angle) * 16;
    const muzzleY = tower.y + Math.sin(tower.angle) * 16;
    const beams = [{
      x1: muzzleX,
      y1: muzzleY,
      x2: primary.x,
      y2: primary.y,
      ramp,
      maxRamp: stats.maxRamp,
      primary: true,
    }];

    // Lv.3B Dual Refraction splits beam to a 2nd enemy in range!
    if (stats.splitCount > 1) {
      const second = this._selectTarget(tower, stats.range, new Set([primary.id]));
      if (second) {
        this._damageEnemy(second, dps * (stats.splitRatio || 0.75) * dt, {
          armorPierce: stats.armorPierce,
          shieldBonus: stats.shieldBonus,
          sourceTower: tower,
        });
        beams.push({
          x1: primary.x,
          y1: primary.y,
          x2: second.x,
          y2: second.y,
          ramp: ramp * 0.85,
          maxRamp: stats.maxRamp,
          primary: false,
        });
      }
    }

    tower.activeBeams = beams;
    if (tower.cooldown <= 0) {
      this._emit('beam_tick', { ramp });
      tower.cooldown = 0.24;
    } else {
      tower.cooldown = Math.max(0, tower.cooldown - dt);
    }
  }

  _fireMortar(tower, stats, target) {
    tower.recoil = 1;
    // Slight lead along path for moving enemy
    const leadDist = Math.min(this.map.totalLength - 4, target.distance + target.baseSpeed * (1 - target.slowFactor) * stats.flightTime * 0.45);
    const leadPt = samplePathAtDistance(this.map, leadDist);

    this.projectiles.push({
      kind: 'mortar',
      startX: tower.x,
      startY: tower.y - 4,
      x: tower.x,
      y: tower.y - 4,
      targetX: leadPt.x,
      targetY: leadPt.y,
      flightTime: stats.flightTime,
      age: 0,
      arcHeight: 0,
      damage: stats.damage,
      armorPierce: stats.armorPierce,
      splashRadius: stats.splashRadius,
      clusterCount: stats.clusterCount || 0,
      clusterDamage: stats.clusterDamage || 0,
      clusterRadius: stats.clusterRadius || 0,
      burnDps: stats.burnDps || 0,
      burnRadius: stats.burnRadius || 0,
      burnDuration: stats.burnDuration || 0,
      sourceTower: tower,
    });
    this._emit('fire', { towerType: 'mortar', branch: tower.branch });
  }

  _explodeSplash(x, y, radius, damage, armorPierce, sourceTower, color) {
    const targets = [...this.enemies];
    for (const enemy of targets) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - x, enemy.y - y);
      if (d <= radius + enemy.radius) {
        const falloff = d <= radius * 0.45 ? 1 : 0.72;
        this._damageEnemy(enemy, damage * falloff, {
          armorPierce,
          sourceTower,
        });
      }
    }
    this.effects.push({
      kind: 'explosion',
      x,
      y,
      radius,
      color,
      age: 0,
      duration: 0.38,
    });
    this._emit('mortar_boom', { x, y, radius });
  }

  getSnapshot() {
    return {
      map: this.map,
      status: this.status,
      paused: this.paused,
      speed: this.speed,
      endless: this.endless,
      credits: this.credits,
      lives: this.lives,
      maxLives: this.maxLives,
      score: this.score,
      kills: this.kills,
      towersBuilt: this.towersBuilt,
      stars: this.stars,
      wave: this.wave,
      maxWaves: MAX_CAMPAIGN_WAVES,
      waveActive: this.waveActive,
      waveTitle: this.waveTitle,
      canCallNextWave: this.canCallNextWave(),
      earlyCallBonus: this.getEarlyCallBonus(),
      orbitalCooldown: this.orbitalCooldown,
      orbitalMaxCooldown: ORBITAL_STRIKE_CONFIG.cooldown,
      orbitalRadius: ORBITAL_STRIKE_CONFIG.radius,
      time: this.time,
      screenShake: this.screenShake,
      towers: this.towers,
      enemies: this.enemies,
      projectiles: this.projectiles,
      bomblets: this.bomblets,
      burnZones: this.burnZones,
      effects: this.effects,
      floatingTexts: this.floatingTexts,
    };
  }
}
