export const TILE = 40;
export const CANVAS_W = 1600;
export const CANVAS_H = 900;
export const WORLD_W = 3600;
export const WORLD_H = 2400;

export const APP_VERSION = '85';
export const DUEL_PROTOCOL = 'prism-duel-85';
export const TEAM_BLUE = 0;
export const TEAM_RED = 1;
export const ROLE_ORDER = Object.freeze(['marksman', 'mage', 'warrior', 'assassin', 'support']);
export const ROLE_BASE_HP = Object.freeze({ warrior: 205, support: 162, mage: 158, assassin: 162, marksman: 145 });
export const HP_PER_LEVEL = 6;

export const ARENA_BUSHES = Object.freeze([
  Object.freeze({ id: 0, x: 900, y: 1200, r: 105 }),
  Object.freeze({ id: 1, x: 2700, y: 1200, r: 105 }),
  Object.freeze({ id: 2, x: 1800, y: 560, r: 105 }),
  Object.freeze({ id: 3, x: 1800, y: 1840, r: 105 }),
]);

export const AI_STANCES = Object.freeze(['balanced', 'aggressive', 'defensive']);
export const AI_STANCE_LABELS = Object.freeze({
  balanced: '⚖️ 均衡',
  aggressive: '⚔️ 激进',
  defensive: '🛡️ 稳健',
});

export const TEAM_META = Object.freeze([
  Object.freeze({ id: 0, name: '蓝队', badge: '友', color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.55)' }),
  Object.freeze({ id: 1, name: '红队', badge: '敌', color: '#f43f5e', glow: 'rgba(244, 63, 94, 0.55)' }),
]);

export const DUEL_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DUEL_EMOTES = Object.freeze(['👏 精彩', '🔥 再来', '😂 差一点', '🤝 GG']);
export const ELITE_SKILLS = Object.freeze(['frenzy', 'sniper', 'shield', 'ghost', 'frost', 'blaze', 'pulse', 'decoy', 'barrage', 'greed']);
export const MAX_ARENA_SNAKES = 10;
export const MAX_SNAKE_LENGTH = 200;
export const SKILL_Q_COOLDOWN = 8.0;
export const SKILL_E_COOLDOWN = 13.0;
export const HERO_SKILL_COOLDOWN = 21.0;
export const DEFAULT_HERO_IDX = 4; // 冰霜幻蛟
export const MIN_SURVIVE_SEGS = 3;

export const RAINBOW = -1;
export const SPEED_LEVELS = Object.freeze([0.75, 0.9, 1.0, 1.25]);

export const HEAD_R = 16;
export const SEG_R = 14;
export const SEG_SPACING = 20;
export const SNAKE_BASE_SPEED = 175;
export const TURN_RATE = 10.5;
export const WIN_KILLS = 20;
export const COMPACT_HERO_MODE = true;

export const ROLE_BASIC_ATTACK = Object.freeze({
  marksman: Object.freeze({
    name: '电磁速射',
    icon: '🎯',
    melee: false,
    range: 440,
    cd: 0.52,
    speed: 940,
    dmg: 11,
    radius: 7,
    style: 'aa_bolt',
    empoweredStyle: 'aa_heavy',
    empoweredMult: 1.5,
    empoweredSlow: 0.22,
    empoweredStrip: 1,
    desc: '远程高速电磁箭 · 第3发穿甲增伤+微减速',
  }),
  mage: Object.freeze({
    name: '元素飞弹',
    icon: '✦',
    melee: false,
    range: 380,
    cd: 0.68,
    speed: 790,
    dmg: 12,
    radius: 9,
    style: 'aa_orb',
    empoweredStyle: 'aa_orb',
    empoweredMult: 1.15,
    empoweredSplashR: 78,
    desc: '中远程元素弹 · 第3发冰霜溅射减速 / 烈焰灼烧重伤',
  }),
  warrior: Object.freeze({
    name: '光刃横扫',
    icon: '⚔️',
    melee: true,
    range: 175,
    empoweredRange: 210,
    arcRad: 1.92,
    cd: 0.62,
    dmg: 15,
    heal: 3,
    empoweredHeal: 5,
    empoweredMult: 1.4,
    empoweredPush: 45,
    desc: '110°扇形横扫回血 · 第3击扩围小击退并劈碎敌弹',
  }),
  assassin: Object.freeze({
    name: '影刃连斩',
    icon: '🗡️',
    melee: false,
    range: 225,
    cd: 0.42,
    speed: 990,
    dmg: 11,
    radius: 7,
    style: 'aa_bolt',
    empoweredStyle: 'aa_heavy',
    empoweredExecThreshold: 0.45,
    empoweredExecMult: 1.45,
    empoweredWound: 1.2,
    empoweredCdRefund: 0.4,
    desc: '近距高速影刃 · 第3击残血斩杀+重伤+减Q/E冷却',
  }),
  support: Object.freeze({
    name: '棱镜光束',
    icon: '✨',
    melee: false,
    range: 350,
    cd: 0.65,
    speed: 830,
    dmg: 10,
    radius: 8,
    style: 'aa_orb',
    empoweredStyle: 'aa_orb',
    empoweredMult: 1.15,
    empoweredHealR: 300,
    empoweredAllyHeal: 8,
    empoweredAllyHaste: 0.6,
    desc: '中程棱镜弹 · 第3击命中折射治疗并加速残血队友',
  }),
});

export const ENEMY_ABILITY_TIMING = Object.freeze({ windup: 1.2, cooldown: HERO_SKILL_COOLDOWN });

export const ENEMY_SKILL_MAP = Object.freeze([
  'frenzy',
  'sniper',
  'shield',
  'ghost',
  'frost',
  'blaze',
  'pulse',
  'decoy',
  'barrage',
  'greed',
]);

export const SKILL_TIMER_KEYS = Object.freeze([
  'shieldTimer',
  'ghostTimer',
  'frenzyTimer',
  'frostTimer',
  'pulseTimer',
  'blazeTimer',
  'decoyTimer',
  'greedTimer',
  'ringBoostTimer',
  'spawnProtectTimer',
  'barrageTimer',
  'sniperTimer',
  'hasteTimer',
  'recoverTimer',
  'woundTimer',
]);

export const SKILL_CONFIG = Object.freeze({
  greedAuraRadius: 340,
  greedPulseInterval: 1.85,
  greedPulseGrowth: 1,
  greedPulseCdRefund: 0.4,
  greedPulseHeal: 8,
  greedKillBonusGrowth: 2,
  greedKillCdRefund: 2.0,
  greedAiCdRate: 1.5,
  killGrowthBase: 4,
  killGrowthMax: 10,
  assistRadius: 520,
  assistGrowth: 2,
  assistCdRefund: 0.8,
  stripGrowth: 1,
  grazeGrowth: 1,
  passiveGrowthInterval: 3.0,
  meteorBlessRadius: 180,
  meteorBlessGrowth: 6,
  meteorBlessHeal: 25,
  meteorBlessCdRefund: 4.0,
  meteorBlessDur: 2.5,
  ringCdRefund: 1.0,
  frostRadius: 255,
  frostAiTurn: 0.76,
  frostHumanSlow: 0.70,
  frostHumanTurn: 0.76,
  frostCooldownSlow: 0.24,
  pulseRadius: 260,
  pulseStrength: 105,
  pulseCd: 1.4,
  pulseSlowDur: 0.35,
  pulseAllyHeal: 8,
  blazeRadius: 96,
  blazeFuse: 0.85,
  blazeDropCd: 0.53,
  blazeArmTime: 0.22,
  blazeProxRadius: 50,
  blazeDmg: 24,
  barrageCd: 0.75,
  barrageCount: 3,
  barrageSpread: 0.24,
  barrageSpeed: 740,
  barrageRange: 520,
  barrageRadius: 11,
  barrageDmg: 14,
  barrageSlowDur: 0.40,
  barrageStripSegs: 1,
  sniperCd: 1.85,
  sniperWindup: 0.45,
  sniperLockTail: 0.18,
  sniperRange: 760,
  sniperWidth: 16,
  sniperFlashLife: 0.26,
  sniperBodyStrip: 2,
  frenzyTurnMult: 1.30,
  frenzyCdRate: 1.6,
  hasteSpeedMult: 1.25,
  shieldKnockRadius: 195,
  ghostSpeedMult: 1.25,
  ghostSiphonCd: 0.65,
  ghostSiphonCdRefund: 0.8,
  decoySegs: 10,
  decoySpeed: 255,
  decoySpread: 0.32,
  decoyTurnRate: 0.48,
  portalR: 38,
  portalCd: 5.0,
  portalProtect: 1.0,
  meteorInterval: 32,
  meteorTelegraph: 10.0,
  meteorRadius: 115,
  grazeDist: 16,
  grazeCd: 1.6,
  grazeCdRefund: 0.45,
  ringMult: 1.45,
  ringDuration: 1.5,
  ringCd: 6.0,
  spawnProtect: 2.4,
  crashProtect: 0.35,
  outOfCombatDelay: 3.5,
  outOfCombatRegen: 7,
  burstWindow: 0.35,
  burstSecondMult: 0.78,
  burstThirdMult: 0.60,
  maxSingleHitRatio: 0.42,
  recoverCd: 18.0,
  recoverInstantHp: 24,
  recoverDuration: 3.0,
  recoverTickHeal: 8,
  woundDuration: 2.2,
  woundHealMult: 0.55,
  wallCrashDmg: 26,
  bodyCrashDmg: 36,
  headCrashDmg: 34,
});

export const MAJOR_TIERS = Object.freeze([
  Object.freeze({ major: 1, name: '1阶·启明', icon: '', minLen: 0 }),
  Object.freeze({ major: 2, name: '2阶·破晓', icon: '⭐', minLen: 40 }),
  Object.freeze({ major: 3, name: '3阶·凌霄', icon: '🌟', minLen: 80 }),
  Object.freeze({ major: 4, name: '4阶·星曜', icon: '🔥', minLen: 120 }),
  Object.freeze({ major: 5, name: '5阶·至尊', icon: '👑', minLen: 160 }),
]);

const LENGTH_THRESHOLDS = Array.from({ length: 25 }, (_, i) => i * 8);
export const LENGTH_TIERS = Object.freeze(LENGTH_THRESHOLDS.map((minLen, i) => {
  const level = i + 1;
  const evoStage = Math.floor(i / 5);
  const majorTier = evoStage + 1;
  const minorLevel = (i % 5) + 1;
  const maj = MAJOR_TIERS[evoStage] || MAJOR_TIERS[0];
  const scale = Number((1 + i * 0.025).toFixed(3));
  return Object.freeze({
    tier: i,
    level,
    majorTier,
    minorLevel,
    evoStage,
    majorName: maj.name,
    minLen,
    label: `${majorTier}阶${minorLevel}级`,
    lvLabel: `Lv.${level}`,
    shortTier: `${majorTier}-${minorLevel}`,
    icon: maj.icon,
    scale,
    barrageCount: evoStage >= 4 ? 7 : evoStage >= 3 ? 6 : evoStage >= 2 ? 5 : evoStage >= 1 ? 4 : 3,
    barrageCd: evoStage >= 3 ? 0.55 : 0.75,
    barrageStrip: evoStage >= 2 ? 2 : 1,
    sniperWindup: Number(Math.max(0.25, 0.45 - i * 0.008).toFixed(3)),
    sniperCd: evoStage >= 3 ? 1.35 : 1.85,
    sniperStrip: evoStage >= 4 ? 5 : evoStage >= 3 ? 4 : evoStage >= 1 ? 3 : 2,
    frostCooldownSlow: Number((0.24 + i * 0.0085).toFixed(3)),
    frostSlow: evoStage >= 2 ? 0.58 : evoStage >= 1 ? 0.64 : 0.70,
    blazeDropCd: evoStage >= 1 ? 0.41 : 0.53,
    blazePair: evoStage >= 2,
    shieldCharges: evoStage >= 4 ? 3 : evoStage >= 2 ? 2 : 1,
    pulseCd: evoStage >= 2 ? 0.95 : 1.40,
    pulseSlowDur: evoStage >= 1 ? 0.60 : 0.35,
    ghostCdRefund: Number((0.8 + i * 0.025).toFixed(3)),
    ghostSiphonCd: evoStage >= 2 ? 0.48 : 0.65,
    ghostSpeedMult: evoStage >= 3 ? 1.38 : 1.25,
    decoySegs: 10 + Math.floor(i / 3),
    decoyCount: evoStage >= 3 ? 4 : evoStage >= 1 ? 3 : 2,
    decoySpeedMult: evoStage >= 3 ? 1.22 : 1.0,
    frenzyMult: Number((1.16 + i * 0.0075).toFixed(3)),
    frenzyTurnMult: evoStage >= 1 ? 1.42 : 1.30,
    frenzyCdReduction: evoStage >= 4 ? 4.0 : evoStage >= 3 ? 3.5 : evoStage >= 2 ? 2.5 : evoStage >= 1 ? 1.5 : 0,
    frenzyKillExtend: evoStage >= 3 ? 1.5 : 1.0,
    greedAuraRadius: Math.round(340 * scale),
    greedPulseInterval: evoStage >= 2 ? 1.40 : 1.85,
    greedPulseGrowth: evoStage >= 4 ? 2 : 1,
    greedCdRefund: evoStage >= 3 ? 0.7 : 0.4,
  });
}));

export const FX_PALETTE = Object.freeze([
  Object.freeze({ name: '炽红', main: '#ff4769', light: '#ffa3b5', freq: 523.25 }),
  Object.freeze({ name: '天蓝', main: '#38bdf8', light: '#bae6fd', freq: 587.33 }),
  Object.freeze({ name: '翠绿', main: '#22c55e', light: '#bbf7d0', freq: 659.25 }),
  Object.freeze({ name: '煌金', main: '#f59e0b', light: '#fde68a', freq: 783.99 }),
]);

const HERO_ROSTER_BASE = [
  Object.freeze({
    idx: 0, id: 'crimson_frenzy', name: '绯红疾风', skill: 'frenzy',
    role: 'support', roleLabel: '辅助', roleIcon: '✨', crest: 'chevrons', title: '超频引擎 · 团队加速',
    light: '#fda4af', main: '#e11d48', dark: '#881337', headDark: '#9f1239',
    glow: 'rgba(244, 63, 94, 0.72)', spine: 'rgba(244, 63, 94, 0.36)', spineCore: 'rgba(253, 164, 175, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(244, 63, 94, 0.95)', radarFill: 'rgba(136, 19, 55, 0.85)',
  }),
  Object.freeze({
    idx: 1, id: 'violet_sniper', name: '紫芒狙蟒', skill: 'sniper',
    role: 'marksman', roleLabel: '射手', roleIcon: '🏹', crest: 'visor', title: '千距锁敌 · 穿刺激光',
    light: '#d8b4fe', main: '#7c3aed', dark: '#3b0764', headDark: '#5b21b6',
    glow: 'rgba(168, 85, 247, 0.72)', spine: 'rgba(168, 85, 247, 0.36)', spineCore: 'rgba(216, 180, 254, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(192, 132, 252, 0.95)', radarFill: 'rgba(59, 7, 100, 0.85)',
  }),
  Object.freeze({
    idx: 2, id: 'amber_shield', name: '炽金重铠', skill: 'shield',
    role: 'warrior', roleLabel: '战士', roleIcon: '⚔️', crest: 'crown', title: '坚盾反震 · 团队庇护',
    light: '#fef08a', main: '#f59e0b', dark: '#92400e', headDark: '#b45309',
    glow: 'rgba(245, 158, 11, 0.72)', spine: 'rgba(245, 158, 11, 0.36)', spineCore: 'rgba(254, 240, 138, 0.45)',
    eye: '#fffbeb', radarStroke: 'rgba(250, 204, 21, 0.95)', radarFill: 'rgba(120, 53, 15, 0.85)',
  }),
  Object.freeze({
    idx: 3, id: 'emerald_ghost', name: '翠影刺客', skill: 'ghost',
    role: 'assassin', roleLabel: '刺客', roleIcon: '🗡️', crest: 'fangs', title: '虚化穿身 · 毒镖斩杀',
    light: '#6ee7b7', main: '#10b981', dark: '#064e3b', headDark: '#047857',
    glow: 'rgba(16, 185, 129, 0.72)', spine: 'rgba(16, 185, 129, 0.36)', spineCore: 'rgba(110, 231, 183, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(52, 211, 153, 0.95)', radarFill: 'rgba(6, 78, 59, 0.85)',
  }),
  Object.freeze({
    idx: 4, id: 'glacier_frost', name: '冰霜幻蛟', skill: 'frost',
    role: 'mage', roleLabel: '法师', roleIcon: '🔮', crest: 'crystal', title: '绝对零度 · 减速压制',
    light: '#bae6fd', main: '#38bdf8', dark: '#0369a1', headDark: '#0284c7',
    glow: 'rgba(56, 189, 248, 0.72)', spine: 'rgba(56, 189, 248, 0.36)', spineCore: 'rgba(186, 230, 253, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(56, 189, 248, 0.95)', radarFill: 'rgba(3, 105, 161, 0.85)',
  }),
  Object.freeze({
    idx: 5, id: 'ember_blaze', name: '烈焰法龙', skill: 'blaze',
    role: 'mage', roleLabel: '法师', roleIcon: '🔮', crest: 'horns', title: '炎爆雷阵 · 封路轰炸',
    light: '#fed7aa', main: '#f97316', dark: '#9a3412', headDark: '#c2410c',
    glow: 'rgba(249, 115, 22, 0.72)', spine: 'rgba(249, 115, 22, 0.36)', spineCore: 'rgba(254, 215, 170, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(251, 146, 60, 0.95)', radarFill: 'rgba(124, 45, 18, 0.85)',
  }),
  Object.freeze({
    idx: 6, id: 'coral_pulse', name: '珊瑚狂战', skill: 'pulse',
    role: 'warrior', roleLabel: '战士', roleIcon: '⚔️', crest: 'spikes', title: '气浪清场 · 强力震退',
    light: '#fecdd3', main: '#fb7185', dark: '#9f1239', headDark: '#be123c',
    glow: 'rgba(251, 113, 133, 0.72)', spine: 'rgba(251, 113, 133, 0.36)', spineCore: 'rgba(254, 205, 211, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(253, 164, 175, 0.95)', radarFill: 'rgba(136, 19, 55, 0.85)',
  }),
  Object.freeze({
    idx: 7, id: 'indigo_decoy', name: '幽靛影刃', skill: 'decoy',
    role: 'assassin', roleLabel: '刺客', roleIcon: '🗡️', crest: 'twin', title: '实心幻影 · 诱敌爆破',
    light: '#c7d2fe', main: '#6366f1', dark: '#312e81', headDark: '#4338ca',
    glow: 'rgba(99, 102, 241, 0.72)', spine: 'rgba(99, 102, 241, 0.36)', spineCore: 'rgba(199, 210, 254, 0.45)',
    eye: '#fde047', radarStroke: 'rgba(129, 140, 248, 0.95)', radarFill: 'rgba(49, 46, 129, 0.85)',
  }),
  Object.freeze({
    idx: 8, id: 'lime_barrage', name: '青翎箭蝰', skill: 'barrage',
    role: 'marksman', roleLabel: '射手', roleIcon: '🏹', crest: 'plume', title: '连弩齐射 · 疾风风筝',
    light: '#d9f99d', main: '#84cc16', dark: '#3f6212', headDark: '#4d7c0f',
    glow: 'rgba(132, 204, 22, 0.72)', spine: 'rgba(132, 204, 22, 0.36)', spineCore: 'rgba(217, 249, 157, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(163, 230, 53, 0.95)', radarFill: 'rgba(63, 98, 18, 0.85)',
  }),
  Object.freeze({
    idx: 9, id: 'gold_greed', name: '煌金圣蚺', skill: 'greed',
    role: 'support', roleLabel: '辅助', roleIcon: '✨', crest: 'halo', title: '全向吸宝 · 团队圣辉',
    light: '#fef9c3', main: '#eab308', dark: '#713f12', headDark: '#a16207',
    glow: 'rgba(234, 179, 8, 0.72)', spine: 'rgba(234, 179, 8, 0.36)', spineCore: 'rgba(254, 249, 195, 0.45)',
    eye: '#ffffff', radarStroke: 'rgba(250, 204, 21, 0.95)', radarFill: 'rgba(113, 63, 18, 0.85)',
  }),
];

export const CONTROL_TUNING = Object.freeze({
  playerTurnGain: 1.2,
  humanTurnBoost: 1.8,
  joyDeadzone: 6,
  joyFullRadius: 28,
  joyMinThrottle: 0.28,
  phaseBuffer: 0.18,
});

export const STORAGE_KEYS = Object.freeze({
  bestKills: 'prism_snake_best_kills',
  prefs: 'prism_snake_prefs',
  profile: 'prism_snake_duel_profile',
});

export const SKILL_ROLES = Object.freeze({
  marksman: Object.freeze({ id: 'marksman', name: '射手', icon: '🏹', color: '#84cc16' }),
  mage: Object.freeze({ id: 'mage', name: '法师', icon: '🔮', color: '#38bdf8' }),
  warrior: Object.freeze({ id: 'warrior', name: '战士', icon: '⚔️', color: '#f59e0b' }),
  assassin: Object.freeze({ id: 'assassin', name: '刺客', icon: '🗡️', color: '#10b981' }),
  support: Object.freeze({ id: 'support', name: '辅助', icon: '✨', color: '#facc15' }),
});

export const SKILL_TYPES = Object.freeze({
  frenzy: Object.freeze({
    id: 'frenzy',
    role: 'support',
    roleLabel: '辅助',
    roleIcon: '✨',
    snakeName: '绯红疾风',
    name: '极速超频',
    icon: '⚡',
    color: '#f43f5e',
    glow: 'rgba(244, 63, 94, 0.76)',
    cd: 19.0,
    duration: 6.0,
    summary: '开启 6s 超频引擎：瞬间获得 1.4s 过载护盾，获得 +16% 基础移速与 ×1.30 转向速率，全技能冷却恢复速度 ×1.6，每 1.1s 电击 205px 内最近敌蛇（17+3/阶伤害并回血 +5 HP）并为 270px 内友军回复 +10 HP 与注入 2.5s 疾风加速；期间击杀延长持续时间 +1.0s。',
    perLevel: '每升 1 级（每 8 节，满 5阶5级 / 200 节）超频移速微涨（×1.16→×1.34），持续时间延至 8.3s。',
    counter: '仍会受到极寒减速、气浪击退及实体碰撞威胁，高移速下需防撞墙。',
    milestones: Object.freeze({
      2: '2阶(40节)：超频冷却缩短 1.5s，超频转向速率升至 ×1.42。',
      3: '3阶(80节)：超频冷却再减 1.0s，且开启期间自动电碎 150px 内敌方飞矢。',
      4: '4阶(120节)：击杀延长增至 +1.5s，每次击杀额外成长 +2 节并触发清弹震波。',
      5: '5阶(160节)：超频冷却总缩短 4.0s，以超高频超频节奏主宰全场。',
    }),
  }),
  sniper: Object.freeze({
    id: 'sniper',
    role: 'marksman',
    roleLabel: '射手',
    roleIcon: '🏹',
    snakeName: '紫芒狙蟒',
    name: '狙光穿刺',
    icon: '🎯',
    color: '#a855f7',
    glow: 'rgba(168, 85, 247, 0.78)',
    cd: 22.0,
    duration: 6.0,
    summary: '每 1.85s 锁定前方最近敌方（最远 760px+120px 索敌），经历 0.45s 红线瞄准前摇（最后 0.18s 锁定弹道，前 0.27s 可侧移规避）后瞬发激光：命中蛇头造成 38+4/阶高额伤害，命中蛇身造成 24+4/阶伤害、削尾 2 节并致缓 0.35s。',
    perLevel: '每升 1 级（每 8 节）射程与光束宽度 +2.5%（最大 1.60×），前摇缩至 0.25s。',
    counter: '可被目标身前的幻影分身挡枪截断；有护盾时触发偏折免疫伤害；幽影隐身可躲避锁定。',
    milestones: Object.freeze({
      2: '2阶(40节)：命中非头蛇身削尾伤害增至 3 节。',
      3: '3阶(80节)：激光穿透击碎沿途所有敌方幻影分身，不再被分身阻断弹道。',
      4: '4阶(120节)：射击间隔缩至 1.35s、削尾增至 4 节，落点引爆 72px 紫电震波致缓 0.45s。',
      5: '5阶(160节)：激光贯穿威压达到极限，单发削尾增至 5 节！',
    }),
  }),
  shield: Object.freeze({
    id: 'shield',
    role: 'warrior',
    roleLabel: '战士',
    roleIcon: '⚔️',
    snakeName: '炽金重铠',
    name: '金钟护盾',
    icon: '🛡️',
    color: '#f59e0b',
    glow: 'rgba(245, 158, 11, 0.76)',
    cd: 22.5,
    duration: 6.5,
    summary: '生成 6.5s 炽金护盾：免疫 1 次致死撞墙/撞蛇/火雷/狙光并免疫连弩减速削尾，同时为 280px 内最近友军赋予 3.0s 圣光护盾；破盾爆发反震 195px（对敌造成 24 反伤）并返还 1.0s 全冷却。',
    perLevel: '每升 1 级（每 8 节）反震半径 +2.5%（195→312px），覆盖范围更广。',
    counter: '护盾本身不提供额外移速，基础 1 层格挡（3阶起 2 层），破盾窗口可被多段集火击破。',
    milestones: Object.freeze({
      2: '2阶(40节)：触发偏折震退时同时震碎范围内敌方箭矢，并对受震敌蛇附加 0.6s 减速僵直。',
      3: '3阶(80节)：双层圣盾：首次抵挡致命攻击后保留 1 层圣盾继续防护至少 1.5s。',
      4: '4阶(120节)：偏折爆发清扫范围内火雷与幻影分身，并立即返还 2.0s 全技能冷却。',
      5: '5阶(160节)：三层不灭重铠：单次大招最高提供 3 层护盾格挡！',
    }),
  }),
  ghost: Object.freeze({
    id: 'ghost',
    role: 'assassin',
    roleLabel: '刺客',
    roleIcon: '🗡️',
    snakeName: '翠影刺客',
    name: '幽影穿身',
    icon: '👻',
    color: '#10b981',
    glow: 'rgba(16, 185, 129, 0.76)',
    cd: 21.5,
    duration: 4.3,
    summary: '进入 4.3s 虚化穿行态并获得 +25% 移速：无视敌蛇身体、边界碰撞与弹幕判定；大招期间每 0.65s 穿过敌方时造成 13+2/阶伤害、施加 2.5s 重伤（治疗量 -45%）并掠夺 1 节蛇尾，单次大招最多触发 2 次小技能冷却返还（至多各减 1.0s，不返还大招）。',
    perLevel: '每升 1 级（每 8 节）持续时间温和延至 1.27×，穿身返还同步提升（上限 1.0s/次）。',
    counter: '幽影自身无法靠身体直接卡死对手，且穿身噬尾仅在大招期间生效，需把握显形时机撤出敌阵。',
    milestones: Object.freeze({
      2: '2阶(40节)：噬尾幽影：每次穿身剥离目标总计 2 节蛇尾并使自身成长 +1 节。',
      3: '3阶(80节)：穿身判定间隔缩至 0.48s，且每次触发小技能返还升至上限 1.0s。',
      4: '4阶(120节)：幽影移速飙升至 +38%，穿身同时致缓目标 0.7s 限制撤退。',
      5: '5阶(160节)：极影连掠，高速切入斩杀并重伤敌方核心！',
    }),
  }),
  frost: Object.freeze({
    id: 'frost',
    role: 'mage',
    roleLabel: '法师',
    roleIcon: '🔮',
    snakeName: '冰霜幻蛟',
    name: '极寒领域',
    icon: '❄️',
    color: '#38bdf8',
    glow: 'rgba(125, 211, 252, 0.76)',
    cd: 22.5,
    duration: 5.2,
    summary: '展开 5.2s 255px 极寒冰环（单/双人敌我判定一致）：领域内敌对目标移速降至 ×0.70、转向速率降至 ×0.76，且技能冷却恢复速度减缓 24%。',
    perLevel: '每升 1 级（每 8 节）领域半径 +2.5%（255→408px），冷却压制升至 44%。',
    counter: '幽影态完全免疫极寒效果；加速环或解控技能可立即净化寒霜减速。',
    milestones: Object.freeze({
      2: '2阶(40节)：开启领域时立即净化自身减速控制并返还 1.0s 冷却；敌方移速压至 ×0.64。',
      3: '3阶(80节)：绝对零度：冰环自动冻碎飞入的敌方箭矢，领域减速压至 ×0.58。',
      4: '4阶(120节)：冰霜新星：开启与结束时引爆寒潮致缓敌人 0.8s 并延后技能冷却 +1.0s。',
      5: '5阶(160节)：终极冻域覆盖超广战场，团战稳健控场中心！',
    }),
  }),
  blaze: Object.freeze({
    id: 'blaze',
    role: 'mage',
    roleLabel: '法师',
    roleIcon: '🔮',
    snakeName: '烈焰法龙',
    name: '烈焰火雷',
    icon: '🔥',
    color: '#f97316',
    glow: 'rgba(249, 115, 22, 0.76)',
    cd: 20.0,
    duration: 6.0,
    summary: '激活瞬间获得 1.25s 炎盾并爆发 180px 烈焰震波（18 伤害+击退），随后 6s 每 0.53s 在蛇尾布设 96px 速爆火雷（0.85s 引信，50px 近炸感应）：引爆造成 24–28 重创、施加 2.2s 重伤并炸断躯干。',
    perLevel: '每升 1 级（每 8 节）爆炸与近炸半径线性扩大 +2.5%（最大 1.60×）。',
    counter: '护盾蛇可免疫爆炸并触发反震；幻影分身会主动踩爆已预热的火雷为你排雷；震荡气浪可直接震散火雷。',
    milestones: Object.freeze({
      2: '2阶(40节)：布雷间隔缩至 0.41s，火雷命中敌人时立即回复 +1 节蛇身并返还 0.6s 冷却。',
      3: '3阶(80节)：双联雷阵：每次布雷在蛇身两侧对称投放 2 颗烈焰火雷形成封路雷带。',
      4: '4阶(120节)：连锁爆轰：火雷引爆会瞬间引燃 180px 内友方火雷，爆伤进一步提升！',
      5: '5阶(160节)：超大爆径双联火海，连环炸裂封死全图退路！',
    }),
  }),
  pulse: Object.freeze({
    id: 'pulse',
    role: 'warrior',
    roleLabel: '战士',
    roleIcon: '⚔️',
    snakeName: '珊瑚狂战',
    name: '震荡气浪',
    icon: '💥',
    color: '#fb7185',
    glow: 'rgba(251, 113, 133, 0.76)',
    cd: 22.0,
    duration: 6.0,
    summary: '6s 内每 1.40s 朝四周喷发 260px 震荡波（105 推力）：造成 18–30 伤害、击退致缓敌蛇、震散敌方箭矢/火雷/分身，同时为 260px 内队友回血 +8 HP、净化减速并返还 0.8s 全技能冷却。',
    perLevel: '每升 1 级（每 8 节）气浪半径 +2.5%（260→416px），击退推力同步增强。',
    counter: '震荡波无法击退幽影隐身目标，且强制位移遇墙/障碍会安全停下，不会把目标卡穿出安全空隙。',
    milestones: Object.freeze({
      2: '2阶(40节)：震荡减速延至 0.60s；每震散 1 个敌方火雷/箭矢/分身返还 0.35s 冷却。',
      3: '3阶(80节)：震荡释放周期缩至 0.95s，每次脉冲同时为 260px 内友军缩短 0.5s 全冷却。',
      4: '4阶(120节)：破甲裂波：每次气浪还会对范围内非无敌敌蛇直接震落 1 节尾部或破盾。',
      5: '5阶(160节)：超巨型高频震荡域，敌方飞行物与分身难以靠近半步！',
    }),
  }),
  decoy: Object.freeze({
    id: 'decoy',
    role: 'assassin',
    roleLabel: '刺客',
    roleIcon: '🗡️',
    snakeName: '幽靛影刃',
    name: '幻影分身',
    icon: '🪞',
    color: '#818cf8',
    glow: 'rgba(129, 140, 248, 0.76)',
    cd: 19.0,
    duration: 6.0,
    summary: '开启瞬间本体获 1.5s 影幕隐身与 1.8s 疾行，同时放出 2 条 10 节自动追击敌蛇的实心幻影分身（持续 6s）：敌蛇撞上受 34 伤害，任意分身碎裂或到期均触发 115px 影刃爆散（20+3/阶伤害与致缓），且能挡枪排雷。',
    perLevel: '每升 1 级（每 8 节）分身持续时间延至 1.54×，单条长度增至 10→18 节。',
    counter: '震荡、爆雷或高能冲击可提前引爆分身；3阶+ 狙光可贯穿分身。',
    milestones: Object.freeze({
      2: '2阶(40节)：三影合围：额外在正前方放出第 3 条追踪幻影分身封锁走位。',
      3: '3阶(80节)：爆影碎刃：分身碎裂冲击附带强力击退、0.65s 致缓并使本体成长 +1 节。',
      4: '4阶(120节)：四影齐出且分身移速 +22%，激活瞬间影幕隐身延至 2.0s 深度切入。',
      5: '5阶(160节)：18 节超长四影追踪矩阵，爆影连环收割战场！',
    }),
  }),
  barrage: Object.freeze({
    id: 'barrage',
    role: 'marksman',
    roleLabel: '射手',
    roleIcon: '🏹',
    snakeName: '青翎箭蝰',
    name: '星矢连弩',
    icon: '🏹',
    color: '#84cc16',
    glow: 'rgba(132, 204, 22, 0.78)',
    cd: 21.0,
    duration: 6.0,
    summary: '持续 6s 每 0.75s 自动向 520px 射程内最近目标齐射 3 支扇形飞矢（740px/s）：命中造成 14–17 伤害并剥离 1 节尾部（自身汲取 +1 节）；命中蛇头额外附带 0.40s 僵直减速。',
    perLevel: '每升 1 级（每 8 节）飞矢射程 +2.5%（520→832px）。',
    counter: '飞矢会被金钟护盾、震荡气浪、幻影分身拦截，3阶极寒冰环也可冻碎飞矢。',
    milestones: Object.freeze({
      2: '2阶(40节)：每轮连弩齐射箭矢数从 3 支升至 4 支，扩大扇形火力覆盖面。',
      3: '3阶(80节)：重矢齐射：箭矢数升至 5 支，且每支飞矢单次命中剥离敌蛇 2 节蛇尾。',
      4: '4阶(120节)：连珠疾射：发射间隔缩至 0.55s、每轮狂射 6 支飞矢，并可穿透摧毁敌方分身。',
      5: '5阶(160节)：七星矢雨：每轮狂射 7 支穿透重矢，火力倾泻冠绝全场！',
    }),
  }),
  greed: Object.freeze({
    id: 'greed',
    role: 'support',
    roleLabel: '辅助',
    roleIcon: '✨',
    snakeName: '煌金圣蚺',
    name: '黄金律令',
    icon: '👑',
    color: '#facc15',
    glow: 'rgba(250, 204, 21, 0.76)',
    cd: 24.0,
    duration: 5.6,
    summary: '开启 5.6s 黄金律令：展开 340px 金色战域，每 1.85s 为自身及圈内队友成长 +1 节、回复 +8 HP 并返还 0.4s 全技能冷却；期间击杀敌蛇额外获得 +2 节成长并返还 2.0s 全技能冷却。',
    perLevel: '每升 1 级（每 8 节）金色战域半径 +2.5%（340→544px），持续时间延至 7.8s。',
    counter: '本身不增加移速且缺乏位移控制，需紧跟队友阵型放大光环成长与减冷却收益。',
    milestones: Object.freeze({
      2: '2阶(40节)：开启瞬间立即净化自身与光环内友军所有减速僵直控制。',
      3: '3阶(80节)：圣辉丰饶：黄金脉冲周期缩至 1.40s，稳定加速团队节奏。',
      4: '4阶(120节)：至尊皇权：每次脉冲冷却返还升至 0.7s，并触发 220px 金光震波削尾 1 节。',
      5: '5阶(160节)：神恩降世：每次黄金脉冲为团队提供 +2 节爆发成长！',
    }),
  }),
});

const ULT_META = Object.freeze({
  frenzy: { tag: '极速超频', rangeText: '持续 6.0s · 过载盾/电弧205' },
  sniper: { tag: '千距狙光', rangeText: '射程 760px · 6.0s' },
  shield: { tag: '圣盾反震', rangeText: '反震 195px · 6.5s' },
  ghost: { tag: '穿身重伤', rangeText: '穿敌落虹 · 4.3s' },
  frost: { tag: '极寒领域', rangeText: '半径 255px · 5.2s' },
  blaze: { tag: '炎盾雷阵', rangeText: '炎盾+爆径96px · 6.0s' },
  pulse: { tag: '全向清场', rangeText: '半径 260px · 6.0s' },
  decoy: { tag: '追踪爆影', rangeText: '隐身+追踪分身 · 6.0s' },
  barrage: { tag: '自动连弩', rangeText: '射程 520px · 6.0s' },
  greed: { tag: '黄金律令', rangeText: '光环 340px · 5.6s' },
});

function _ultSlot(ultId) {
  const m = SKILL_TYPES[ultId];
  const um = ULT_META[ultId] || {};
  return Object.freeze({
    slot: 2,
    key: 'F',
    id: ultId,
    name: m.name,
    icon: m.icon,
    cd: m.cd || HERO_SKILL_COOLDOWN,
    color: m.color,
    duration: m.duration,
    kind: 'ult',
    tag: um.tag || '终极爆发',
    rangeText: um.rangeText || `持续 ${m.duration}s`,
    summary: m.summary,
    perLevel: m.perLevel,
    counter: m.counter,
    milestones: m.milestones,
  });
}

export const HERO_KITS = Object.freeze({
  frenzy: Object.freeze([
    Object.freeze({
      slot: 0, key: 'Q', id: 'frenzy_q', name: '疾风脉冲', icon: '💨', cd: 7.5, color: '#fb7185',
      kind: 'team_haste', teamRadius: 380, speedDur: 2.5, healHp: 12, clearStun: true, cdRefund: 1.0,
      pulseRadius: 220, dmg: 22, push: 75, slowDur: 0.5,
      tag: '疾风震击', rangeText: '震220·22伤/+12HP',
      summary: '爆发 220px 疾风震击（22 伤害、击退并致缓 0.5s），同时为自身及 380px 内队友回复 +12 HP、净化减速、减 1.0s CD 并获 2.5s +25% 团队疾行！',
    }),
    Object.freeze({
      slot: 1, key: 'E', id: 'frenzy_e', name: '电磁护幕', icon: '🧲', cd: 12.0, color: '#f43f5e',
      kind: 'emp_screen', radius: 245, push: 85, slowDur: 0.65, dmg: 28, clearHazards: true, hazardCdRefund: 0.5, teamRadius: 340, teamShieldDur: 1.6, healHp: 10, cdRefund: 0.4, clearStun: true,
      tag: '清弹护幕', rangeText: '半径245 · 友1.6s盾+10HP',
      summary: '瞬清 245px 内敌方飞矢、火雷与幻影分身，对敌蛇造成 28 伤害、震退并致缓 0.65s；同时为 340px 友军回复 +10 HP、减 0.4s CD、解控并套上 1.6s 电磁护盾（每清 1 威胁再减 0.5s CD）。',
    }),
    _ultSlot('frenzy'),
  ]),
  sniper: Object.freeze([
    Object.freeze({
      slot: 0, key: 'Q', id: 'sniper_q', name: '紫电标枪', icon: '☄️', cd: 7.5, color: '#a855f7',
      kind: 'volley', count: 1, spread: 0, speed: 980, range: 860, radius: 13, dmg: 30, stripSegs: 2, slowDur: 0.6, pierce: true, hitCdRefund: 1.5, style: 'javelin',
      tag: '穿刺标枪', rangeText: '射程 860px · 30伤',
      summary: '沿蛇头朝向瞬射 980px/s 穿刺标枪（最远 860px）：穿透敌蛇造成 30 伤害、剥尾 2 节并致缓 0.6s，命中敌蛇返还 1.5s 冷却。',
    }),
    Object.freeze({
      slot: 1, key: 'E', id: 'sniper_e', name: '战术掩护', icon: '🌑', cd: 13.5, color: '#c084fc',
      kind: 'stealth_mine', ghostDur: 1.5, speedDur: 1.3, dropMine: true, radius: 105, dmg: 30, teamRadius: 300, teamSpeedDur: 1.8, clearStun: true,
      tag: '掩护友军', rangeText: '隐1.5s · 雷30伤',
      summary: '自身隐身 1.5s 并原地埋下 105px 紫能诡雷（30 伤害），同时为 300px 内队友净化减速并注入 1.8s +25% 撤离疾行！',
    }),
    _ultSlot('sniper'),
  ]),
  shield: Object.freeze([
    Object.freeze({
      slot: 0, key: 'Q', id: 'shield_q', name: '盾击猛进', icon: '🔰', cd: 7.6, color: '#f59e0b',
      kind: 'dash_nova', speedDur: 1.25, healHp: 10, radius: 205, push: 130, slowDur: 0.65, dmg: 32, stripSegs: 0, clearHazards: true, cdRefund: 0.9,
      tag: '猛进清雷', rangeText: '震径 205px · 32伤/+10HP',
      summary: '向前爆发猛进 1.25s（+25% 移速）、回复 +10 HP 并返还 0.9s 冷却，震爆 205px 清扫火雷/箭矢/分身并对敌蛇造成 32 伤害与 0.65s 减速。',
    }),
    Object.freeze({
      slot: 1, key: 'E', id: 'shield_e', name: '圣光庇护', icon: '✨', cd: 14.0, color: '#fbbf24',
      kind: 'team_shield', teamRadius: 385, shieldDur: 3.0, healHp: 18, clearStun: true, cdRefund: 1.3,
      tag: '群体圣盾', rangeText: '友385px · 盾+18HP',
      summary: '为自身及 385px 范围内队友回复 +18 HP、套上 3.0s 圣光护盾、净化减速并立刻返还 1.3s 全技能冷却！',
    }),
    _ultSlot('shield'),
  ]),
  ghost: Object.freeze([
    Object.freeze({
      slot: 0, key: 'Q', id: 'ghost_q', name: '影袭瞬步', icon: '💨', cd: 8.5, color: '#10b981',
      kind: 'stealth_dash', ghostDur: 1.3, speedDur: 1.3, cdRefund: 0.5,
      tag: '虚化切入', rangeText: '隐身 1.3s · +25%速',
      summary: '立刻进入 1.3s 幽影无敌穿行态并获 1.3s +25% 疾行加速，无视蛇身/弹幕/火雷切入战圈并返还其他技能 0.5s 冷却。',
    }),
    Object.freeze({
      slot: 1, key: 'E', id: 'ghost_e', name: '毒刃援护', icon: '🗡️', cd: 13.0, color: '#34d399',
      kind: 'volley', count: 3, spread: 0.28, speed: 780, range: 540, radius: 12, dmg: 18, stripSegs: 2, slowDur: 0.70, woundDur: 2.2, teamRadius: 280, teamSpeedDur: 1.6, cdRefund: 0.7, style: 'poison',
      tag: '重伤协攻', rangeText: '3镖540 · 18伤重伤',
      summary: '扇形齐射 3 枚毒刃飞镖（单镖 18 伤害、剥尾 2 节、致缓 0.70s 并附加 2.2s 重伤减疗 45%），同时鼓舞 280px 内队友加速并返还 0.7s 冷却。',
    }),
    _ultSlot('ghost'),
  ]),
  frost: Object.freeze([
    Object.freeze({
      slot: 0, key: 'Q', id: 'frost_q', name: '冰锥散射', icon: '🧊', cd: 8.2, color: '#38bdf8',
      kind: 'volley', count: 4, spread: 0.34, speed: 720, range: 500, radius: 12, dmg: 11, stripSegs: 1, slowDur: 0.60, drainCd: 0.45, style: 'ice',
      tag: '散射冰控', rangeText: '4锥 500px · 11伤',
      summary: '向前扇形散射 4 枚凛冬冰锥（射程 500px）：单锥 11 伤害、削尾 1 节、施加 0.60s 冰冻减速并延后敌方技能冷却 +0.45s。',
    }),
    Object.freeze({
      slot: 1, key: 'E', id: 'frost_e', name: '寒冰新星', icon: '💠', cd: 14.5, color: '#7dd3fc',
      kind: 'ice_nova', radius: 238, push: 86, slowDur: 0.75, dmg: 21, drainCd: 0.6, teamRadius: 312, clearStun: true, cdRefund: 0.6, teamShieldDur: 1.5, clearArrows: true,
      tag: '冰盾控场', rangeText: '半径238 · 21伤/友1.5s盾',
      summary: '爆发极寒新星造成 21 伤害、冻结 238px 内敌蛇 0.75s 并延后敌方技能 +0.6s 冷却，同时清碎箭矢并为 312px 内队友解控、减 0.6s CD 与套上 1.5s 霜甲护盾！',
    }),
    _ultSlot('frost'),
  ]),
  blaze: Object.freeze([
    Object.freeze({
      slot: 0, key: 'Q', id: 'blaze_q', name: '炎爆火球', icon: '☄️', cd: 7.3, color: '#f97316',
      kind: 'volley', count: 2, spread: 0.14, speed: 810, range: 585, radius: 14, dmg: 27, stripSegs: 1, slowDur: 0.40, woundDur: 2.2, explosive: true, blastRadius: 104, style: 'fireball',
      tag: '双联爆炎', rangeText: '射程 585px · 27伤',
      summary: '高速喷吐 2 枚爆裂火球（810px/s · 射程 585px）：命中目标或到达终点时炸裂 104px 烈焰火环，造成 27 范围爆伤、2.2s 重伤减疗与灼伤致缓！',
    }),
    Object.freeze({
      slot: 1, key: 'E', id: 'blaze_e', name: '烈焰斗志', icon: '💣', cd: 12.6, color: '#fb923c',
      kind: 'mine_cluster', mineCount: 3, radius: 100, fuse: 0.66, dmg: 29, shieldDur: 1.35, healHp: 12, speedDur: 1.55, teamRadius: 308, teamSpeedDur: 2.0, clearStun: true, pulseRadius: 170, push: 90, slowDur: 0.48, pulseDmg: 18,
      tag: '炎盾雷阵', rangeText: '3雷29伤 · 炎盾+12HP',
      summary: '引爆 170px 护体炎浪（18 伤害+击退）并在身周三角布设 3 颗 100px 速爆火雷（0.66s 引信 · 29 爆伤+重伤），同时自身获 1.35s 炎盾+12 HP 并为 308px 队友解控与注入 2.0s 火焰疾行！',
    }),
    _ultSlot('blaze'),
  ]),
  pulse: Object.freeze([
    Object.freeze({
      slot: 0, key: 'Q', id: 'pulse_q', name: '裂地重震', icon: '💢', cd: 8.5, color: '#fb7185',
      kind: 'pulse_slam', radius: 250, push: 130, slowDur: 0.55, dmg: 27, stripSegs: 1, clearHazards: true,
      tag: '重震清场', rangeText: '半径 250px · 27伤',
      summary: '朝四周爆发 250px 裂地气浪：造成 27 伤害、130 推力震退敌蛇并震落 1 节蛇尾，同时碾碎范围内敌方火雷、箭矢与分身。',
    }),
    Object.freeze({
      slot: 1, key: 'E', id: 'pulse_e', name: '战吼狂突', icon: '📢', cd: 13.5, color: '#f43f5e',
      kind: 'team_haste', teamRadius: 340, speedDur: 2.5, clearStun: true, cdRefund: 1.3, pulseRadius: 220, push: 85, slowDur: 0.6, dmg: 21, woundDur: 2.2,
      tag: '战吼破甲', rangeText: '友340 · 21伤重伤',
      summary: '战吼造成 21 伤害、击退 220px 内敌蛇致缓 0.6s 并施加 2.2s 重伤减疗，同时为自身及 340px 队友解控、加速 2.5s 并减 1.3s 冷却！',
    }),
    _ultSlot('pulse'),
  ]),
  decoy: Object.freeze([
    Object.freeze({
      slot: 0, key: 'Q', id: 'decoy_q', name: '瞬影双刃', icon: '👥', cd: 7.2, color: '#818cf8',
      kind: 'shadow_step', decoyCount: 1, decoySegs: 10, dur: 3.5, ghostDur: 1.15, speedDur: 1.3, healHp: 14, slashRadius: 175, slashDmg: 24, slashSlow: 0.45, woundDur: 1.8,
      tag: '影刃分身', rangeText: '斩24伤 · 追踪影+14HP',
      summary: '挥出 175px 影刃回斩（24 伤害+重伤）并放出 1 条追踪实心幻影分身（碰伤 34 伤、碎裂爆散 20+伤），同时本体回复 +14 HP 并获得 1.15s 隐身与 1.3s 疾行绕后突袭！',
    }),
    Object.freeze({
      slot: 1, key: 'E', id: 'decoy_e', name: '幽影共鸣', icon: '🔮', cd: 13.0, color: '#6366f1',
      kind: 'shadow_blast', radius: 225, push: 95, slowDur: 0.8, dmg: 34, stripSegs: 2, woundDur: 2.2, speedDur: 1.4, healHp: 12, teamRadius: 310, teamGhostDur: 1.2, clearStun: true,
      tag: '影幕掩护', rangeText: '多点225px · 34伤',
      summary: '自身回复 +12 HP 并从本体与所有己方分身处引爆 225px 暗影爆轰（主爆 34 伤害+削尾 2 节+2.2s 重伤，重叠次爆 55% 递减），同时净化并赋予 310px 内队友 1.2s 集体隐身脱险！',
    }),
    _ultSlot('decoy'),
  ]),
  barrage: Object.freeze([
    Object.freeze({
      slot: 0, key: 'Q', id: 'barrage_q', name: '穿云疾矢', icon: '🏹', cd: 7.0, color: '#84cc16',
      kind: 'volley', count: 3, spread: 0.24, speed: 780, range: 540, radius: 11, dmg: 15, stripSegs: 1, slowDur: 0.45, style: 'arrow',
      tag: '穿云扇射', rangeText: '3-7矢 540px · 单矢15伤',
      summary: '按当前等级向正前方齐射 3–7 支穿云羽箭（540px）：单矢造成 15 伤害、削尾 1 节并致缓 0.45s（多矢齐中可叠加消耗）。',
    }),
    Object.freeze({
      slot: 1, key: 'E', id: 'barrage_e', name: '疾风援护', icon: '🌪️', cd: 12.5, color: '#a3e635',
      kind: 'dash_nova', speedDur: 1.4, radius: 175, push: 115, slowDur: 0.6, dmg: 20, stripSegs: 1, clearHazards: true, clearStun: true, cdRefund: 1.0, teamRadius: 320, teamSpeedDur: 2.0,
      tag: '清雷助跑', rangeText: '风爆175 · 20伤/友320',
      summary: '引爆 175px 风爆清扫火雷箭矢、造成 20 伤害并击退敌蛇，同时为自身及 320px 队友净化减速、减 1.0s 冷却并获 2.0s 疾风加速！',
    }),
    _ultSlot('barrage'),
  ]),
  greed: Object.freeze([
    Object.freeze({
      slot: 0, key: 'Q', id: 'greed_q', name: '黄金战吼', icon: '🪙', cd: 11.0, color: '#eab308',
      kind: 'gold_vault', radius: 330, teamRadius: 330, cdRefund: 0.85, growth: 1, healHp: 12, dmg: 15, slowDur: 0.6, push: 80, clearStun: true,
      tag: '团队回血成长', rangeText: '友+1节+12HP · 15伤',
      summary: '爆发黄金圣波：为自身及 330px 内队友成长 +1 节、回复 +12 HP、解控并减 0.85s 冷却，同时对敌蛇造成 15 伤害并震退致缓！',
    }),
    Object.freeze({
      slot: 1, key: 'E', id: 'greed_e', name: '圣辉金钟', icon: '🔔', cd: 16.0, color: '#facc15',
      kind: 'team_shield', teamRadius: 350, shieldDur: 1.6, healHp: 12, clearStun: true, cdRefund: 1.1,
      tag: '圣盾回血', rangeText: '友350px · 盾+12HP',
      summary: '为自身及 350px 内友军回复 +12 HP、套上 1.6s 圣辉护盾、净化减速，并立刻削减受庇护友军 1.1s 全技能冷却！',
    }),
    _ultSlot('greed'),
  ]),
});

export const HERO_ROSTER = Object.freeze(
  HERO_ROSTER_BASE.map((hero) => Object.freeze({
    ...hero,
    skills: HERO_KITS[hero.skill],
  }))
);

export function getHeroKit(heroIdx) {
  const idx = Number.isInteger(heroIdx) && heroIdx >= 0 && heroIdx < HERO_ROSTER.length ? heroIdx : DEFAULT_HERO_IDX;
  return HERO_ROSTER[idx].skills;
}

export function getHeroMaxHp(heroIdx, totalLen = 5) {
  const idx = Number.isInteger(heroIdx) && heroIdx >= 0 && heroIdx < HERO_ROSTER.length ? heroIdx : DEFAULT_HERO_IDX;
  const role = HERO_ROSTER[idx]?.role || 'mage';
  const base = ROLE_BASE_HP[role] || 100;
  const lv = Math.max(1, Math.min(25, Math.floor(Math.max(0, totalLen || 0) / 8) + 1));
  return base + (lv - 1) * HP_PER_LEVEL;
}

export const PLAYER_COLORS = HERO_ROSTER;
export const DEFAULT_HERO_SKIN = HERO_ROSTER[DEFAULT_HERO_IDX];
