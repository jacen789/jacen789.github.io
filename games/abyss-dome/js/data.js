// Static game specifications for Abyss Dome (穹渊矿卫 · ABYSS DOME).
// Pure ESM module with zero DOM dependencies for 100% Node testability.

export const WORLD = {
  TILE: 36,
  COLS: 25,
  ROWS: 34,
  SHAFT_COL: 12,
  SKY_TOP_Y: -410,
  DOME_RADIUS: 72,
  WIN_WAVE: 10,
  RELIC_GOAL: 3,
};

WORLD.WIDTH = WORLD.COLS * WORLD.TILE;
WORLD.HEIGHT = WORLD.ROWS * WORLD.TILE;
WORLD.DOME_X = (WORLD.SHAFT_COL + 0.5) * WORLD.TILE;
WORLD.DOME_Y = 0;

export const TILE_TYPE = {
  EMPTY: 0,
  ROCK: 1,
  BEDROCK: 2,
  RELIC_VAULT: 3,
};

export const ORE_TYPE = {
  NONE: 0,
  IRON: 1,
  COBALT: 2,
  ENERGY: 3,
};

export const ORE_SPECS = {
  [ORE_TYPE.IRON]: {
    id: 'iron',
    name: '黄铜铁矿',
    short: '铁矿',
    color: '#e2a84b',
    glow: '#fde68a',
    score: 25,
    weight: 1.0,
  },
  [ORE_TYPE.COBALT]: {
    id: 'cobalt',
    name: '冰蓝钴晶',
    short: '钴晶',
    color: '#38bdf8',
    glow: '#bae6fd',
    score: 65,
    weight: 1.15,
  },
  [ORE_TYPE.ENERGY]: {
    id: 'energy',
    name: '蓄能水晶',
    short: '晶能',
    color: '#2dd4bf',
    glow: '#99f6e4',
    score: 45,
    weight: 0.75,
  },
};

export const STRATA = [
  {
    id: 'basalt',
    name: '玄武岩表层',
    en: 'BASALT CRUST',
    rowStart: 0,
    rowEnd: 7,
    hardness: 2.2,
    fill: '#2a3345',
    fillDark: '#1c2432',
    edge: '#475569',
    bgFill: '#101723',
    ironChance: 0.16,
    cobaltChance: 0.018,
    energyChance: 0.055,
  },
  {
    id: 'amber',
    name: '琥珀矿脉层',
    en: 'AMBER SEAM',
    rowStart: 8,
    rowEnd: 16,
    hardness: 4.6,
    fill: '#3c2e24',
    fillDark: '#271d17',
    edge: '#785a42',
    bgFill: '#181310',
    ironChance: 0.19,
    cobaltChance: 0.055,
    energyChance: 0.065,
  },
  {
    id: 'cryo',
    name: '冰晶深窟层',
    en: 'CRYO CAVERN',
    rowStart: 17,
    rowEnd: 25,
    hardness: 8.2,
    fill: '#193446',
    fillDark: '#102331',
    edge: '#387496',
    bgFill: '#0b1822',
    ironChance: 0.15,
    cobaltChance: 0.13,
    energyChance: 0.085,
  },
  {
    id: 'magma',
    name: '熔核遗迹层',
    en: 'MAGMA RUINS',
    rowStart: 26,
    rowEnd: 33,
    hardness: 13.0,
    fill: '#381e24',
    fillDark: '#241217',
    edge: '#9a4337',
    bgFill: '#170d11',
    ironChance: 0.17,
    cobaltChance: 0.19,
    energyChance: 0.10,
  },
];

export function getStratumForRow(row) {
  for (let i = STRATA.length - 1; i >= 0; i -= 1) {
    if (row >= STRATA[i].rowStart) return STRATA[i];
  }
  return STRATA[0];
}

export const DOMES = {
  laser: {
    id: 'laser',
    name: '冰穹激光塔',
    en: 'LASER DOME',
    tagline: '持续穿刺光束 · 高热过载双倍穿透',
    desc: '瞬发命中式冰蓝光束，持续照射快速积蓄过载热量；热量超过 55% 进入穿刺过载，伤害提升 45% 并贯穿多个目标。过载技：棱镜扫射光矛。',
    accent: '#38bdf8',
    accentHi: '#7dd3fc',
    baseHp: 130,
    overchargeName: '棱镜扫射',
    overchargeCost: 1,
    overchargeCd: 7.5,
  },
  flak: {
    id: 'flak',
    name: '星轨榴弹穹顶',
    en: 'FLAK MORTAR',
    tagline: '黄铜范围爆破 · 震荡冲击击退虫群',
    desc: '发射高爆黄铜榴弹，在空中或地面炸出炽热范围冲击波，强力击退重甲甲虫与密集虫群。过载技：五连集束星爆弹幕。',
    accent: '#e2a84b',
    accentHi: '#fde68a',
    baseHp: 145,
    overchargeName: '集束星爆',
    overchargeCost: 1,
    overchargeCd: 7.5,
  },
  arc: {
    id: 'arc',
    name: '脉冲剑穹顶',
    en: 'ARC BLADE',
    tagline: '环轨光刃横扫 · 自动截击酸液炮弹',
    desc: '在穹顶外轨高速挥舞弧形脉冲剑，近身瞬斩敌群并释放连锁电弧，同时可自动劈碎来袭酸液弹！过载技：360° 磁暴环斩。',
    accent: '#2dd4bf',
    accentHi: '#99f6e4',
    baseHp: 140,
    overchargeName: '磁暴环斩',
    overchargeCost: 1,
    overchargeCd: 7.0,
  },
};

export const DOME_LIST = [DOMES.laser, DOMES.flak, DOMES.arc];

export const RELIC_GADGETS = [
  {
    id: 'chain_drill',
    name: '连锁震爆钻头',
    en: 'SEISMIC CHAIN',
    desc: '击碎任意岩块时，向四周相邻 4 格传导 45% 震爆碎岩伤害，矿脉爆破效率飙升。',
    accent: '#e2a84b',
  },
  {
    id: 'thorns_grid',
    name: '穹顶反伤电网',
    en: 'VOLT AEGIS',
    desc: '穹顶承伤降低 20%，任何攻击穹顶的异虫立刻遭到 20 点高压电弧反击并短暂僵直。',
    accent: '#38bdf8',
  },
  {
    id: 'double_refine',
    name: '矿脉双倍提炼',
    en: 'QUANTUM REFINERY',
    desc: '每向料斗投入 2 份铁矿或钴晶，提炼炉自动裂变产出 +1 份额外纯净矿石！',
    accent: '#f6c76b',
  },
  {
    id: 'orbital_shield',
    name: '轨道卫星护盾',
    en: 'ORBITAL BARRIER',
    desc: '每波防卫战开始自动充能 60 点独立等离子护盾，优先吸收全部异虫与酸液伤害。',
    accent: '#2dd4bf',
  },
];

export const UPGRADE_BRANCHES = [
  { id: 'dig', name: '掘进分支', en: 'EXCAVATION' },
  { id: 'logistics', name: '物流分支', en: 'LOGISTICS' },
  { id: 'defense', name: '穹顶防卫', en: 'DEFENSE' },
];

export const UPGRADES = {
  // Branch 1: Digging
  drill: {
    id: 'drill',
    branch: 'dig',
    name: '高频震荡钻头',
    short: '钻头威力',
    desc: '大幅提升对深层岩块与遗物外壳的破碎速度。',
    maxLevel: 4,
    startLevel: 1,
    levels: [
      { power: 5.2, summary: '掘进力 5.2' },
      { power: 9.2, cost: { iron: 4, cobalt: 0, energy: 0 }, summary: '掘进力 9.2 · 速破琥珀层' },
      { power: 15.5, cost: { iron: 8, cobalt: 2, energy: 0 }, summary: '掘进力 15.5 · 轻松凿穿冰晶层' },
      { power: 24.5, cost: { iron: 12, cobalt: 5, energy: 1 }, summary: '掘进力 24.5 · 熔核遗迹如切黄油' },
    ],
  },
  jetpack: {
    id: 'jetpack',
    branch: 'dig',
    name: '星轨喷气背包',
    short: '机动与负重',
    desc: '提高矿工推力速度、货舱载重上限并降低携带减速。',
    maxLevel: 4,
    startLevel: 1,
    levels: [
      { speed: 185, carryCap: 4, dragPerOre: 0.055, summary: '航速 185 · 载矿 4' },
      { speed: 220, carryCap: 6, dragPerOre: 0.04, cost: { iron: 4, cobalt: 0, energy: 0 }, summary: '航速 220 · 载矿 6' },
      { speed: 258, carryCap: 8, dragPerOre: 0.028, cost: { iron: 7, cobalt: 2, energy: 0 }, summary: '航速 258 · 载矿 8' },
      { speed: 298, carryCap: 11, dragPerOre: 0.018, cost: { iron: 11, cobalt: 4, energy: 1 }, summary: '航速 298 · 载矿 11' },
    ],
  },
  sonar: {
    id: 'sonar',
    branch: 'dig',
    name: '广域地质声呐',
    short: '声呐广域',
    desc: '扩大声呐探测半径与透视显影时长，并缩短冷却。',
    maxLevel: 3,
    startLevel: 1,
    levels: [
      { radiusTiles: 6.2, duration: 5.5, cooldown: 7.0, summary: '半径 6 格 · 冷却 7s' },
      { radiusTiles: 9.5, duration: 8.0, cooldown: 5.2, cost: { iron: 4, cobalt: 1, energy: 0 }, summary: '半径 9.5 格 · 显影 8s' },
      { radiusTiles: 13.5, duration: 11.0, cooldown: 3.8, cost: { iron: 7, cobalt: 3, energy: 1 }, summary: '半径 13.5 格 · 全图寻宝' },
    ],
  },

  // Branch 2: Logistics (solving Dome Keeper hauling criticism!)
  drone: {
    id: 'drone',
    branch: 'logistics',
    name: '自动运矿无人机',
    short: '运矿无人机',
    desc: '1 阶仅需 3 铁矿！自动沿矿道飞下抓取散落矿石送回料斗，彻底解放双手。',
    maxLevel: 3,
    startLevel: 0,
    levels: [
      { count: 0, speed: 0, capacity: 0, summary: '未部署' },
      { count: 1, speed: 175, capacity: 2, cost: { iron: 3, cobalt: 0, energy: 0 }, summary: '1 架无人机 · 载重 2' },
      { count: 2, speed: 215, capacity: 3, cost: { iron: 7, cobalt: 2, energy: 0 }, summary: '2 架无人机 · 载重 3' },
      { count: 3, speed: 265, capacity: 4, cost: { iron: 11, cobalt: 4, energy: 1 }, summary: '3 架无人机 · 高速集群回收' },
    ],
  },
  shaft: {
    id: 'shaft',
    branch: 'logistics',
    name: '磁轨竖井加速',
    short: '磁轨竖井',
    desc: '增强中央磁轨竖井的急升推力与自动吸矿范围，载满矿石也能瞬间冲顶！',
    maxLevel: 3,
    startLevel: 1,
    levels: [
      { liftMult: 2.2, oreLiftSpeed: 195, magnetWidth: 38, summary: '2.2× 急升 · 矿石浮升' },
      { liftMult: 2.9, oreLiftSpeed: 280, magnetWidth: 56, cost: { iron: 4, cobalt: 1, energy: 0 }, summary: '2.9× 急升 · 宽轨吸矿' },
      { liftMult: 3.6, oreLiftSpeed: 375, magnetWidth: 74, cost: { iron: 8, cobalt: 3, energy: 0 }, summary: '3.6× 光速竖井直达' },
    ],
  },
  warp: {
    id: 'warp',
    branch: 'logistics',
    name: '紧急折跃快充',
    short: '折跃锚扩容',
    desc: '增加每波紧急折跃 (Q) 可用次数，并在折跃归位后附赠临时穹顶护盾！',
    maxLevel: 3,
    startLevel: 1,
    levels: [
      { chargesPerWave: 1, bonusShield: 0, summary: '每波 1 次折跃' },
      { chargesPerWave: 2, bonusShield: 22, cost: { iron: 5, cobalt: 1, energy: 1 }, summary: '每波 2 次折跃 · +22 护盾' },
      { chargesPerWave: 3, bonusShield: 45, cost: { iron: 9, cobalt: 3, energy: 2 }, summary: '每波 3 次折跃 · +45 护盾' },
    ],
  },

  // Branch 3: Dome Defense
  weapon: {
    id: 'weapon',
    branch: 'defense',
    name: '主炮星能增幅',
    short: '主炮威力',
    desc: '全面强化穹顶主武器威力、光束/爆破/光刃覆盖范围与过载技伤害。',
    maxLevel: 4,
    startLevel: 1,
    levels: [
      { mult: 1.0, scale: 1.0, summary: '威力 100%' },
      { mult: 1.45, scale: 1.15, cost: { iron: 5, cobalt: 0, energy: 0 }, summary: '威力 145% · 范围强化' },
      { mult: 2.05, scale: 1.32, cost: { iron: 9, cobalt: 3, energy: 0 }, summary: '威力 205% · 高能增幅' },
      { mult: 2.85, scale: 1.5, cost: { iron: 14, cobalt: 6, energy: 2 }, summary: '威力 285% · 终极星能炮' },
    ],
  },
  shield: {
    id: 'shield',
    branch: 'defense',
    name: '穹顶装甲与自愈',
    short: '护盾扩容',
    desc: '扩充穹顶最大生命值、立刻修复部分损耗，并提升战后自动修复量。',
    maxLevel: 4,
    startLevel: 1,
    levels: [
      { bonusHp: 0, waveRegen: 8, summary: '标准装甲 · 波次修复 +8' },
      { bonusHp: 45, waveRegen: 18, cost: { iron: 4, cobalt: 0, energy: 0 }, summary: '+45 装甲 · 波次修复 +18' },
      { bonusHp: 100, waveRegen: 32, cost: { iron: 8, cobalt: 2, energy: 1 }, summary: '+100 装甲 · 波次修复 +32' },
      { bonusHp: 170, waveRegen: 50, cost: { iron: 13, cobalt: 5, energy: 2 }, summary: '+170 装甲 · 纳米再生 +50' },
    ],
  },
  autoturret: {
    id: 'autoturret',
    branch: 'defense',
    name: '自动防空副炮',
    short: '防空副炮',
    desc: '在穹顶两侧部署独立自动激光副炮，自动点射空中飞镰虫与酸液炮弹。',
    maxLevel: 3,
    startLevel: 0,
    levels: [
      { turrets: 0, dps: 0, fireRate: 0, summary: '未安装' },
      { turrets: 1, dps: 16, fireRate: 1.8, cost: { iron: 5, cobalt: 1, energy: 0 }, summary: '1 座副炮 · 自动点射' },
      { turrets: 2, dps: 26, fireRate: 2.5, cost: { iron: 9, cobalt: 3, energy: 1 }, summary: '2 座副炮 · 拦截酸液弹' },
      { turrets: 2, dps: 42, fireRate: 3.4, cost: { iron: 13, cobalt: 5, energy: 2 }, summary: '双联高能副炮 · 全域防空' },
    ],
  },
};

export const UPGRADE_ORDER = ['drill', 'jetpack', 'sonar', 'drone', 'shaft', 'warp', 'weapon', 'shield', 'autoturret'];

export const REPAIR_COST = { iron: 2, cobalt: 0, energy: 0, healRatio: 0.35 };

export const ENEMY_SPECS = {
  swarmer: {
    id: 'swarmer',
    name: '飞镰虫',
    hp: 26,
    speed: 96,
    damage: 7,
    attackInterval: 1.25,
    radius: 13,
    score: 40,
    flying: true,
    color: '#f43f5e',
    accent: '#fda4af',
  },
  mini_swarmer: {
    id: 'mini_swarmer',
    name: '裂变幼镰',
    hp: 15,
    speed: 122,
    damage: 4,
    attackInterval: 1.05,
    radius: 9,
    score: 20,
    flying: true,
    color: '#fb7185',
    accent: '#fecdd3',
  },
  charger: {
    id: 'charger',
    name: '重甲甲虫',
    hp: 76,
    speed: 52,
    damage: 15,
    attackInterval: 1.65,
    radius: 18,
    score: 90,
    flying: false,
    color: '#fb923c',
    accent: '#fed7aa',
  },
  mortar: {
    id: 'mortar',
    name: '酸液炮虫',
    hp: 52,
    speed: 38,
    damage: 11,
    attackInterval: 2.9,
    radius: 16,
    score: 110,
    flying: false,
    ranged: true,
    standoff: 270,
    color: '#84cc16',
    accent: '#d9f99d',
  },
  splitter: {
    id: 'splitter',
    name: '裂变母体',
    hp: 108,
    speed: 56,
    damage: 13,
    attackInterval: 1.55,
    radius: 21,
    score: 155,
    flying: true,
    splitsInto: 3,
    color: '#f59e0b',
    accent: '#fef08a',
  },
  leviathan: {
    id: 'leviathan',
    name: '星渊利维坦',
    hp: 960,
    speed: 44,
    damage: 18,
    attackInterval: 2.4,
    radius: 44,
    score: 1200,
    flying: true,
    boss: true,
    color: '#e11d48',
    accent: '#f6c76b',
  },
};

export const WAVE_SPECS = [
  { wave: 1, miningTime: 46, title: '先遣侦察群', spawns: [{ type: 'swarmer', count: 5, gap: 1.3 }] },
  { wave: 2, miningTime: 50, title: '地表甲虫冲锋', spawns: [{ type: 'swarmer', count: 5, gap: 1.2 }, { type: 'charger', count: 2, gap: 2.4 }] },
  { wave: 3, miningTime: 52, title: '酸液远程炮击', spawns: [{ type: 'swarmer', count: 6, gap: 1.0 }, { type: 'mortar', count: 2, gap: 2.5 }, { type: 'charger', count: 2, gap: 2.2 }] },
  { wave: 4, miningTime: 54, title: '裂变母巢降临', spawns: [{ type: 'swarmer', count: 6, gap: 0.95 }, { type: 'splitter', count: 2, gap: 2.8 }, { type: 'charger', count: 2, gap: 2.2 }] },
  { wave: 5, miningTime: 56, title: '混合虫潮压境', spawns: [{ type: 'swarmer', count: 8, gap: 0.85 }, { type: 'charger', count: 3, gap: 2.0 }, { type: 'mortar', count: 2, gap: 2.4 }, { type: 'splitter', count: 2, gap: 2.6 }] },
  { wave: 6, miningTime: 58, title: '深空俯冲编队', spawns: [{ type: 'swarmer', count: 10, gap: 0.72 }, { type: 'splitter', count: 3, gap: 2.3 }, { type: 'mortar', count: 3, gap: 2.2 }] },
  { wave: 7, miningTime: 58, title: '重甲破城纵队', spawns: [{ type: 'charger', count: 5, gap: 1.6 }, { type: 'mortar', count: 3, gap: 2.1 }, { type: 'swarmer', count: 8, gap: 0.75 }] },
  { wave: 8, miningTime: 60, title: '裂变风暴波次', spawns: [{ type: 'splitter', count: 4, gap: 2.0 }, { type: 'swarmer', count: 10, gap: 0.65 }, { type: 'charger', count: 4, gap: 1.7 }] },
  { wave: 9, miningTime: 62, title: '终末前哨总攻', spawns: [{ type: 'charger', count: 5, gap: 1.5 }, { type: 'mortar', count: 4, gap: 1.8 }, { type: 'splitter', count: 4, gap: 1.9 }, { type: 'swarmer', count: 11, gap: 0.6 }] },
  { wave: 10, miningTime: 64, title: '终局首领 · 星渊利维坦', boss: true, spawns: [{ type: 'leviathan', count: 1, gap: 1.0 }, { type: 'swarmer', count: 8, gap: 1.9 }, { type: 'mortar', count: 2, gap: 4.5 }] },
];

export function getWaveSpec(wave) {
  if (wave <= WAVE_SPECS.length) {
    return WAVE_SPECS[wave - 1];
  }
  const extra = wave - WAVE_SPECS.length;
  const isBoss = extra % 5 === 0;
  const spawns = [
    { type: 'swarmer', count: 10 + extra * 2, gap: Math.max(0.42, 0.68 - extra * 0.03) },
    { type: 'charger', count: 4 + Math.floor(extra * 0.8), gap: 1.4 },
    { type: 'mortar', count: 3 + Math.floor(extra * 0.6), gap: 1.8 },
    { type: 'splitter', count: 3 + Math.floor(extra * 0.7), gap: 1.8 },
  ];
  if (isBoss) {
    spawns.unshift({ type: 'leviathan', count: 1, gap: 1.0 });
  }
  return {
    wave,
    miningTime: 60,
    title: isBoss ? `无尽首领 · 星渊利维坦 Mk.${1 + Math.floor(extra / 5)}` : `无尽虫潮 · 第 ${wave} 波`,
    boss: isBoss,
    hpScale: 1 + extra * 0.2,
    spawns,
  };
}
