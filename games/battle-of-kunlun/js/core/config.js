export * from '../../../../shared/kunlun-map.js';
export { STORAGE_KEYS } from '../../../../shared/battle-of-kunlun-storage.js';
export const MATCH_DAY_SECONDS = 128;
export const MINION_STRIKE_SECONDS = .24;
export const MINION_ALERT_RADIUS = 230;
export const MINION_INTERCEPT_LIMIT = 125;
// The four-bit source field reserves 0–9 for players and 15 for AI heroes.
export const STONE_SOURCE = 14;
export const STONE_SPEED = 480;
export const STONE_SKIP_SPEED = 360;
export const CANVAS_W = 1600;
export const CANVAS_H = 900;

export const APP_VERSION = '324';
export const ROOM_PROTOCOL = 'kunlun-175';
export const DUEL_PROTOCOL = ROOM_PROTOCOL;
export const MOBA_BUFF_CONFIG = Object.freeze({
  wingCdRateMult: 1.25,
  wingRegen: 3,
  strideSpeedMult: 1.12,
  tyrantDmgMult: 1.22,
  tyrantSpeedMult: 1.12,
  tyrantStarBonus: 5,
  overlordStarBonus: 6,
  baseShieldDr: 0.16,
  maxCdRate: 2.4,
});

export const RESPAWN_CONFIG = Object.freeze({
  baseSec: 4.5,
  stepSec: 1.5,
  stepIntervalSec: 45,
  maxSec: 12.0,
  finalMaxSec: 18,
  finalRampSec: 144,
});

export const TURRET_HEAT_CONFIG = Object.freeze({
  firstLockSeconds: .45,
  maxStacks: 3,
  dmgStep: 0.28,
  heroMultiplier: 1.5,
  heroStep: .42,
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
  overdrivePhaseSec: MATCH_DAY_SECONDS * 2,
  siegeRampSec: 100,
  heroSiegeBonus: .9,
  minionSiegeBonus: 2,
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
  Object.freeze({ id: 'clear', label: '近景跟随', shortLabel: '近景', zoomScale: 1.28 }),
  Object.freeze({ id: 'standard', label: '标准', shortLabel: '标准', zoomScale: 1.04 }),
  Object.freeze({ id: 'wide', label: '广角', shortLabel: '广角', zoomScale: .80 }),
]);
export const DEFAULT_CAMERA_MODE = CAMERA_VIEW_MODES[0].id;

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
    desc: '伤害 +10%，击杀减小技能冷却 1.5 秒',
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
    desc: '生命 +14%，脱战回血 +40%，盾 +0.6 秒',
  }),
  Object.freeze({
    id: 'velocity',
    name: '乘风灵印',
    shortName: '乘风',
    icon: 'velocity',
    color: '#22c55e',
    speedMult: 1.08,
    cdrMult: 0.88,
    desc: '移速 +8%，技能冷却缩短 12%',
  }),
]);

export const BOSS_WARNING_SECONDS = 10;
export const FANG_DROP_SECONDS = 12;
export const FANG_LAND_SECONDS = 1.2;
export const FANG_TAKE_RADIUS = 94;
export const FANG_REACH = 380;
export const FANG_SECONDS = 45;
export const WILD_BLESSING_SECONDS = 25;

export const SOLO_LEVELS = Object.freeze({
  casual: { name: '休闲', detail: '对手出招会多等一拍，留时间躲开。' },
  standard: { name: '标准', detail: '正常出招，推线与支援兼顾。' },
  expert: { name: '强敌', detail: '对手会集火、争牙夺龙、破山支援，留招躲大招。' },
});

// A recovered ally can rejoin the same turn it becomes available for cover or a rally.
export const AI_READY_HP_RATIO = .48;
export const AI_STANCES = Object.freeze(['balanced', 'aggressive', 'defensive']);
export const AI_STANCE_LABELS = Object.freeze({
  balanced: '均衡',
  aggressive: '激进',
  defensive: '稳健',
});

export const TEAM_META = Object.freeze([
  Object.freeze({ id: 0, name: '我方', orb: '🔵', tone: 'blue', color: '#38bdf8', light: '#b6efff', dark: '#0876b2' }),
  Object.freeze({ id: 1, name: '敌方', orb: '🔴', tone: 'red', color: '#ff5369', light: '#ffc2be', dark: '#be123c' }),
]);

export const DUEL_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DUEL_EMOTES = Object.freeze(['👏 精彩', '🔥 再来', '😂 差一点', '🤝 GG']);
export const SKILL_ROLES = Object.freeze({
  marksman: Object.freeze({ id: 'marksman', name: '射手', icon: '🏹', color: '#84cc16' }),
  mage: Object.freeze({ id: 'mage', name: '法师', icon: '🔮', color: '#38bdf8' }),
  warrior: Object.freeze({ id: 'warrior', name: '战士', icon: '⚔️', color: '#f59e0b' }),
  assassin: Object.freeze({ id: 'assassin', name: '刺客', icon: '🗡️', color: '#10b981' }),
  support: Object.freeze({ id: 'support', name: '辅助', icon: '✨', color: '#facc15' }),
});

export const MAX_ARENA_MECHS = 10;
export const MAX_MECH_LENGTH = 200;
export const HERO_SKILL_COOLDOWN = 20.0;
export const DEFAULT_HERO_IDX = 4; // 应龙

export const RAINBOW = -1;
export const SPEED_LEVELS = Object.freeze([0.75, 0.9, 1.0, 1.25]);

// Footprints set personal space. Wing tips and tails are not hitboxes.
export const BOSS_ROAM_RADIUS = 72;
export const BEAST_SPACING = 84;
export const HEAD_R = 16;
export const SEG_R = 14;
export const SEG_SPACING = 20;
export const MECH_BASE_SPEED = 175;
export const TURN_RATE = 10.5;

export const ENEMY_ABILITY_TIMING = Object.freeze({ windup: 1.2, cooldown: HERO_SKILL_COOLDOWN });

export const SKILL_CONFIG = Object.freeze({
  greedAuraRadius: 300,
  greedPulseInterval: 2.2,
  greedPulseGrowth: 1,
  greedPulseCdRefund: 0.4,
  greedPulseHeal: 8,
  greedBlastRadius: 220,
  greedBlastPush: 85,
  greedKillBonusGrowth: 2,
  greedKillCdRefund: 2.0,
  killGrowthBase: 4,
  killGrowthMax: 10,
  assistRadius: 520,
  assistGrowth: 2,
  assistWindowSec: 6,
  aidHpPerPoint: 36,
  assistCdRefund: 0.8,
  stripGrowth: 1,
  grazeGrowth: 1,
  frostRadius: 255,
  frostAiTurn: 0.76,
  frostHumanSlow: 0.70,
  frostHumanTurn: 0.76,
  frostCooldownSlow: 0.24,
  pulseRadius: 260,
  pulseStrength: 105,
  pulseCd: 1.8,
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
  barrageSpeed: 865,
  barrageRange: 520,
  barrageRadius: 14,
  barrageDmg: 16,
  barrageSlowDur: 0.40,
  barrageStripSegs: 1,
  sniperCd: 1.85,
  // A wider late-game beam must still leave a normal sidestep
  // after the warning. Only the opening .18 s may track a target.
  waterEcho: Object.freeze({ reach: 250, stormBonus: 60, windup: .55, radius: 51, dmg: 14, slow: .55 }),
  sniperWindup: .5,
  sniperLockTail: .32,
  sniperRange: 680,
  sniperWidth: 16,
  swoopSpeed: 1720,
  swoopPull: 72,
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
  portalCd: 5.0,
  portalProtect: 1.0,
  grazeDist: 16,
  grazeCd: 1.6,
  grazeCdRefund: 0.45,
  spawnProtect: 2.4,
  crashProtect: 0.35,
  outOfCombatDelay: 2.6,
  revealSeconds: 1.5,
  outOfCombatRegen: 10,
  burstWindow: 0.58,
  burstSecondMult: 0.64,
  burstThirdMult: 0.42,
  maxSingleHitRatio: 0.30,
  focusThreshold: 0.35,
  focusDecay: 0.40,
  focusExcessMult: 0.20,
  recallSeconds: 3,
  recoverCd: 20.0,
  recoverInstantHp: 26,
  recoverDuration: 3.5,
  recoverTickHeal: 10,
  woundDuration: 2.2,
  woundHealMult: 0.55,
});

// Keep the stored power scale (5..200) and the four existing skill milestones.
// Three last hits still grant the duo's finisher level 2 on the first wave.
const LENGTH_THRESHOLDS = [
  5, 9, 15, 22, 30,
  40, 48, 56, 64, 72,
  80, 88, 96, 104, 112,
  120, 128, 136, 144, 152,
  160, 170, 180, 190, MAX_MECH_LENGTH,
];

export function getLengthTier(totalLen) {
  const len = Math.max(0, totalLen || 0);
  for (let i = LENGTH_TIERS.length - 1; i >= 0; i--) {
    if (len >= LENGTH_TIERS[i].minLen) return LENGTH_TIERS[i];
  }
  return LENGTH_TIERS[0];
}

export function levelProgress(power) {
  const tier = getLengthTier(power);
  const next = LENGTH_TIERS[tier.tier + 1];
  const needed = next ? next.minLen - tier.minLen : 0;
  const earned = Math.max(0, Math.min(needed, (power || 0) - tier.minLen));
  return { tier, needed, earned, ratio: needed ? earned / needed : 1 };
}

export const LENGTH_TIERS = Object.freeze(LENGTH_THRESHOLDS.map((minLen, i) => {
  const level = i + 1;
  const evoStage = Math.floor(i / 5);
  const scale = Number((1 + i * 0.025).toFixed(3));
  return Object.freeze({
    tier: i,
    level,
    evoStage,
    basicMult: 1 + i * .015,
    minLen,
    scale,
    // Add a matched wing pair. Even salvos leave the crosshair empty.
    barrageCount: evoStage >= 3 ? 7 : evoStage >= 1 ? 5 : 3,
    barrageCd: evoStage >= 4 ? 0.55 : SKILL_CONFIG.barrageCd,
    barrageStrip: evoStage >= 2 ? 2 : 1,
    sniperCd: evoStage >= 3 ? 1.35 : SKILL_CONFIG.sniperCd,
    sniperStrip: evoStage >= 4 ? 5 : evoStage >= 3 ? 4 : evoStage >= 1 ? 3 : 2,
    frostCooldownSlow: Number((0.24 + i * 0.0085).toFixed(3)),
    frostSlow: evoStage >= 2 ? 0.58 : evoStage >= 1 ? 0.64 : 0.70,
    blazeDropCd: evoStage >= 1 ? 0.41 : SKILL_CONFIG.blazeDropCd,
    blazePair: evoStage >= 2,
    shieldCharges: evoStage >= 4 ? 3 : evoStage >= 2 ? 2 : 1,
    pulseCd: evoStage >= 2 ? 1.45 : SKILL_CONFIG.pulseCd,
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
    greedAuraRadius: Math.round(SKILL_CONFIG.greedAuraRadius * scale),
    greedPulseInterval: evoStage >= 2 ? 1.70 : SKILL_CONFIG.greedPulseInterval,
    greedPulseGrowth: evoStage >= 4 ? 2 : 1,
    greedCdRefund: evoStage >= 3 ? 0.55 : SKILL_CONFIG.greedPulseCdRefund,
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
  skillCancelPad: 10,
  magneticAssistRad: 0.14,
});
