export * from '../../../../shared/arena-map.js';
export { STORAGE_KEYS } from '../../../../shared/arena-storage.js';
export const TILE = 40;
export const CANVAS_W = 1600;
export const CANVAS_H = 900;

export const APP_VERSION = '141';
export const ROOM_PROTOCOL = 'star-core-97';
export const DUEL_PROTOCOL = ROOM_PROTOCOL;
export const MOBA_BUFF_CONFIG = Object.freeze({
  blueCdRateMult: 1.35,
  blueRegen: 4,
  redDmgMult: 1.20,
  redSlowDur: 0.45,
  redWoundDur: 1.5,
  tyrantDmgMult: 1.22,
  tyrantSpeedMult: 1.12,
  tyrantStarBonus: 5,
  overlordSiegeMult: 1.55,
  overlordRegen: 8,
  overlordStarBonus: 6,
  baseShieldDr: 0.60,
  overlordShieldDr: 0.80,
  maxCdRate: 2.4,
});

export const RESPAWN_CONFIG = Object.freeze({
  baseSec: 4.5,
  stepSec: 1.5,
  stepIntervalSec: 45,
  maxSec: 12.0,
});

export const TURRET_HEAT_CONFIG = Object.freeze({
  maxStacks: 3,
  dmgStep: 0.28,
  resetSec: 2.5,
  championAggroWindow: 1.2,
  allyProtectPad: 110,
});

export const COMBAT_DEPTH_CONFIG = Object.freeze({
  spellbladeDur: 3.0,
  spellbladeDmgMult: 1.2,
  ambushDmgMult: 1.15,
  ambushHasteDur: 0.35,
  shutdownMinStreak: 3,
  shutdownMaxBonus: 8,
  shutdownCdRefund: 1.5,
  shutdownHeal: 22,
  comebackLagThreshold: 16,
  overdrivePhaseSec: 180,
  meteorIntervalSec: 55,
  spellbladeRoleBonus: Object.freeze({
    warriorHeal: 10,
    warriorStrip: 1,
    assassinHasteDur: 0.45,
    assassinCdRefund: 0.45,
    marksmanRangeMult: 1.14,
    marksmanSpeedMult: 1.14,
    marksmanSlowDur: 0.35,
    mageCdRefund: 0.75,
    supportAllyHeal: 10,
    supportAllyRadius: 260,
  }),
});

export const CAMERA_VIEW_MODES = Object.freeze([
  Object.freeze({
    id: 'clear',
    label: '防遮挡视野',
    shortLabel: '防遮挡',
    zoomScale: 0.90,
    heroOffsetY: 66,
    aimPanMax: 165,
    aimZoomDelta: -0.07,
  }),
  Object.freeze({
    id: 'wide',
    label: '超广角视野',
    shortLabel: '超广角',
    zoomScale: 0.80,
    heroOffsetY: 56,
    aimPanMax: 190,
    aimZoomDelta: -0.06,
  }),
  Object.freeze({
    id: 'standard',
    label: '标准居中',
    shortLabel: '标准',
    zoomScale: 1.0,
    heroOffsetY: 0,
    aimPanMax: 135,
    aimZoomDelta: -0.05,
  }),
]);
export const DEFAULT_CAMERA_MODE = 'standard';
export const TOUCH_DEFAULT_CAMERA_MODE = 'clear';

export const THUMB_OCCLUSION_ZONES = Object.freeze({
  left: Object.freeze({ xMax: 350, yMin: 585, alertX: 205, alertY: 546 }),
  right: Object.freeze({ xMin: 1180, yMin: 555, alertX: 1355, alertY: 516 }),
});

export const CORE_MODULES = Object.freeze([
  Object.freeze({
    id: 'assault',
    name: '狂袭灵印',
    shortName: '狂袭',
    icon: 'assault',
    color: '#f59e0b',
    dmgMult: 1.10,
    killCdRefund: 1.5,
    desc: '普攻与技能伤害 +10%，击杀额外返还小技能 1.5s 冷却',
  }),
  Object.freeze({
    id: 'aegis',
    name: '磐石灵印',
    shortName: '磐石',
    icon: 'aegis',
    color: '#38bdf8',
    hpMult: 1.14,
    regenMult: 1.40,
    shieldBonus: 0.6,
    desc: '最大生命值 +14%，脱战回血 +40%，护盾持续 +0.6s',
  }),
  Object.freeze({
    id: 'velocity',
    name: '乘风灵印',
    shortName: '乘风',
    icon: 'velocity',
    color: '#22c55e',
    speedMult: 1.08,
    cdrMult: 0.88,
    desc: '移动速度 +8%，全技能冷却时间缩短 12%',
  }),
]);

export const ENERGY_ORB_CONFIG = Object.freeze({
  maxAmbient: 6,
  respawnInterval: 4.5,
  ambientValue: 3,
  dropCount: 3,
  dropValue: 4,
  pickupRadius: 34,
  healHp: 8,
  cdRefund: 0.4,
  dropLife: 18,
});

export const MECHA_PICKUP_KIND_ORDER = Object.freeze(['repair', 'overdrive', 'shield', 'coolant', 'salvage']);
export const MECHA_AMBIENT_PICKUP_KINDS = Object.freeze(['repair', 'overdrive', 'shield', 'coolant']);

export const MECHA_PICKUP_TYPES = Object.freeze({
  repair: Object.freeze({
    id: 'repair',
    label: '甘露',
    shortLabel: '回血',
    color: '#22c55e',
    accent: '#86efac',
    value: 2,
    healHp: 38,
    cdRefund: 0.4,
    cleanse: true,
    isDrop: false,
  }),
  overdrive: Object.freeze({
    id: 'overdrive',
    label: '赤焰',
    shortLabel: '增伤',
    color: '#f97316',
    accent: '#fdba74',
    value: 3,
    healHp: 6,
    cdRefund: 0.4,
    duration: 6.0,
    dmgMult: 1.25,
    attackCdMult: 0.78,
    isDrop: false,
  }),
  shield: Object.freeze({
    id: 'shield',
    label: '玄甲',
    shortLabel: '护盾',
    color: '#38bdf8',
    accent: '#bae6fd',
    value: 3,
    healHp: 10,
    cdRefund: 0.8,
    duration: 4.0,
    shieldCharges: 1,
    isDrop: false,
  }),
  coolant: Object.freeze({
    id: 'coolant',
    label: '清风',
    shortLabel: '回气',
    color: '#eab308',
    accent: '#fde047',
    value: 3,
    healHp: 6,
    cdRefund: 2.5,
    duration: 5.0,
    cdRateMult: 1.4,
    isDrop: false,
  }),
  salvage: Object.freeze({
    id: 'salvage',
    label: '残留灵力',
    shortLabel: '灵力',
    color: '#f59e0b',
    accent: '#fde68a',
    value: 4,
    healHp: 14,
    cdRefund: 1.0,
    extendBuffSec: 1.5,
    isDrop: true,
  }),
});

export const AI_STANCES = Object.freeze(['balanced', 'aggressive', 'defensive']);
export const AI_STANCE_LABELS = Object.freeze({
  balanced: '⚖️ 均衡',
  aggressive: '⚔️ 激进',
  defensive: '🛡️ 稳健',
});

export const TEAM_META = Object.freeze([
  Object.freeze({ id: 0, name: '我方', orb: '🔵', tone: 'blue', color: '#38bdf8', light: '#b6efff', dark: '#0876b2' }),
  Object.freeze({ id: 1, name: '敌方', orb: '🔴', tone: 'red', color: '#ff5369', light: '#ffc2be', dark: '#be123c' }),
]);

export const DUEL_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DUEL_EMOTES = Object.freeze(['👏 精彩', '🔥 再来', '😂 差一点', '🤝 GG']);
export const MAX_ARENA_MECHS = 10;
export const MAX_MECH_LENGTH = 200;
export const HERO_SKILL_COOLDOWN = 20.0;
export const DEFAULT_HERO_IDX = 4; // 应龙
export const MIN_SURVIVE_SEGS = 3;

export const RAINBOW = -1;
export const SPEED_LEVELS = Object.freeze([0.75, 0.9, 1.0, 1.25]);

export const HEAD_R = 16;
export const SEG_R = 14;
export const SEG_SPACING = 20;
export const MECH_BASE_SPEED = 175;
export const TURN_RATE = 10.5;
export const WIN_KILLS = 20;
export const COMPACT_HERO_MODE = true;

export const ENEMY_ABILITY_TIMING = Object.freeze({ windup: 1.2, cooldown: HERO_SKILL_COOLDOWN });

export const SKILL_CONFIG = Object.freeze({
  greedAuraRadius: 340,
  greedPulseInterval: 1.85,
  greedPulseGrowth: 1,
  greedPulseCdRefund: 0.4,
  greedPulseHeal: 8,
  greedBlastRadius: 220,
  greedBlastPush: 85,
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
  passiveGrowthInterval: 4.5,
  meteorBlessRadius: 180,
  meteorBlessGrowth: 10,
  meteorBlessHeal: 30,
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
  frenzyZapRadius: 195,
  frenzyCdRate: 1.6,
  hasteSpeedMult: 1.25,
  shieldKnockRadius: 195,
  ghostSpeedMult: 1.25,
  ghostContactRadius: HEAD_R + 14,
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
  recoverCd: 20.0,
  recoverInstantHp: 26,
  recoverDuration: 3.5,
  recoverTickHeal: 10,
  woundDuration: 2.2,
  woundHealMult: 0.55,
  wallCrashDmg: 0,
  bodyCrashDmg: 0,
  headCrashDmg: 0,
});

export const MAJOR_TIERS = Object.freeze([
  Object.freeze({ major: 1, name: '1阶·启明', icon: '', minLen: 0 }),
  Object.freeze({ major: 2, name: '2阶·破晓', icon: '⭐', minLen: 40 }),
  Object.freeze({ major: 3, name: '3阶·凌霄', icon: '🌟', minLen: 80 }),
  Object.freeze({ major: 4, name: '4阶·乘云', icon: '🔥', minLen: 120 }),
  Object.freeze({ major: 5, name: '5阶·神君', icon: '👑', minLen: 160 }),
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

export const CONTROL_TUNING = Object.freeze({
  playerTurnGain: 1.2,
  humanTurnBoost: 1.8,
  joyDeadzone: 6,
  joyFullRadius: 28,
  joyMinThrottle: 0.28,
  phaseBuffer: 0.30,
  skillAimDeadzone: 10,
  skillCancelPad: 24,
  magneticAssistRad: 0.14,
});
