export const GRID_SIZE = 8;
export const STARTING_POWER_GRID = 6;
export const TOTAL_SECTORS = 4;
export const TURNS_PER_SECTOR = 4;
export const STARTING_RESET_CHARGES = 1;

export const TERRAIN = Object.freeze({
  DECK: 'deck',
  BUILDING: 'building',
  CHASM: 'chasm',
  MOUNTAIN: 'mountain',
  RUBBLE: 'rubble',
});

export const CARDINAL_DIRS = Object.freeze([
  { dr: -1, dc: 0, name: 'N' },
  { dr: 0, dc: 1, name: 'E' },
  { dr: 1, dc: 0, name: 'S' },
  { dr: 0, dc: -1, name: 'W' },
]);

export const SKILL_SPECS = Object.freeze({
  titan_fist: Object.freeze({
    id: 'titan_fist',
    name: '重盾猛撞',
    enName: 'Titan Fist',
    baseDamage: 2,
    rangeMin: 1,
    rangeMax: 1,
    mode: 'melee_push',
    shortDesc: '近战 2 伤并将目标击退 1 格（撞墙/单位 +1 伤，入裂谷秒杀）',
  }),
  shock_mortar: Object.freeze({
    id: 'shock_mortar',
    name: '震荡迫击炮',
    enName: 'Shock Mortar',
    baseDamage: 1,
    rangeMin: 2,
    rangeMax: 7,
    mode: 'artillery_push4',
    shortDesc: '越障炮击同行/同列 2–7 格，中心 1 伤并向四周震退相邻 4 格',
  }),
  pulse_push: Object.freeze({
    id: 'pulse_push',
    name: '穿刺光矛 · 推击',
    enName: 'Pulse Beam',
    baseDamage: 1,
    rangeMin: 1,
    rangeMax: 7,
    mode: 'beam_push',
    shortDesc: '直线光矛命中首个目标造成 1 伤并沿射向击退 1 格',
  }),
  pulse_pull: Object.freeze({
    id: 'pulse_pull',
    name: '牵引钩索 · 拉拽',
    enName: 'Grapple Beam',
    baseDamage: 1,
    rangeMin: 2,
    rangeMax: 7,
    mode: 'beam_pull',
    shortDesc: '直线钩索命中 2–7 格首个目标造成 1 伤并向机甲方向牵引 1 格',
  }),
});

export const MECH_SPECS = Object.freeze({
  vanguard: Object.freeze({
    id: 'vanguard',
    key: '1',
    name: '泰坦盾卫',
    enName: 'Vanguard Mech',
    role: '重装推击',
    maxHp: 4,
    moveRange: 3,
    skills: ['titan_fist'],
    accent: '#e2a84b',
  }),
  artillery: Object.freeze({
    id: 'artillery',
    key: '2',
    name: '星轨火炮',
    enName: 'Artillery Mech',
    role: '越障震退',
    maxHp: 3,
    moveRange: 3,
    skills: ['shock_mortar'],
    accent: '#38bdf8',
  }),
  lancer: Object.freeze({
    id: 'lancer',
    key: '3',
    name: '脉冲狙击',
    enName: 'Pulse Lancer',
    role: '直线推拉',
    maxHp: 3,
    moveRange: 4,
    skills: ['pulse_push', 'pulse_pull'],
    accent: '#2dd4bf',
  }),
});

export const MECH_ORDER = Object.freeze(['vanguard', 'artillery', 'lancer']);

export const ENEMY_SPECS = Object.freeze({
  charger: Object.freeze({
    type: 'charger',
    name: '冲撞甲虫',
    enName: 'Charger',
    maxHp: 2,
    moveRange: 3,
    damage: 1,
    intentKind: 'melee',
    scoreValue: 50,
    desc: '近战 1 伤撞击相邻目标；被推移后攻击方向随本体平移。',
  }),
  spitter: Object.freeze({
    type: 'spitter',
    name: '酸液炮手',
    enName: 'Spitter',
    maxHp: 2,
    moveRange: 3,
    damage: 1,
    intentKind: 'projectile',
    scoreValue: 65,
    desc: '沿直线喷射 1 伤酸液弹，命中路径首个单位或建筑（极易诱导友军误伤）。',
  }),
  scarab: Object.freeze({
    type: 'scarab',
    name: '重甲巨蝎',
    enName: 'Scarab',
    maxHp: 3,
    moveRange: 2,
    damage: 2,
    intentKind: 'artillery',
    scoreValue: 90,
    desc: '越障抛射 2 伤重炮；被推拉时落点会同步偏移相同格数。',
  }),
  boss: Object.freeze({
    type: 'boss',
    name: '领主母虫',
    enName: 'Brood Boss',
    maxHp: 5,
    moveRange: 2,
    damage: 2,
    intentKind: 'cleave',
    scoreValue: 180,
    desc: '终局统领，发动直线 2 格贯穿强袭（每格 2 伤），推入熔岩裂谷可直接秒杀。',
  }),
});

export const UPGRADE_SPECS = Object.freeze({
  damage_up: Object.freeze({
    id: 'damage_up',
    name: '武器超频核心',
    tag: '+1 机甲伤害',
    desc: '全队 3 台机甲所有武器基础伤害永久 +1，更易秒杀重甲巨蝎与领主母虫。',
  }),
  move_up: Object.freeze({
    id: 'move_up',
    name: '矢量推进扩容',
    tag: '+1 移动距离',
    desc: '全队 3 台机甲每回合移动力永久 +1，轻松绕后推击或跨格踩踏虫巢。',
  }),
  grid_up: Object.freeze({
    id: 'grid_up',
    name: '电力反应堆增容',
    tag: '+2 电力网格上限',
    desc: '电力网格上限 +2 并立即恢复 +2 电力，为后期防区提供更高容错。',
  }),
  team_shield: Object.freeze({
    id: 'team_shield',
    name: '轨道偏导护盾',
    tag: '全体护盾',
    desc: '全队机甲获得偏导护盾（抵挡 1 次任意伤害或虫巢阻断伤），并为下防区 2 座电力中枢充能护盾。',
  }),
});

export const SECTOR_NAMES = Object.freeze([
  '熔岩断轨 · 一号前哨',
  '星港电网 · 二号枢纽',
  '深井裂隙 · 三号防线',
  '母巢核心 · 终局防区',
]);
