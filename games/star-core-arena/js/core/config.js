export const TILE = 40;
export const CANVAS_W = 1600;
export const CANVAS_H = 900;
export const WORLD_W = 3600;
export const WORLD_H = 2400;

export const APP_VERSION = '85';
export const ROOM_PROTOCOL = 'star-core-85';
export const DUEL_PROTOCOL = ROOM_PROTOCOL;
export const TEAM_BLUE = 0;
export const TEAM_RED = 1;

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

export const ENEMY_ABILITY_TIMING = Object.freeze({ windup: 1.2, cooldown: HERO_SKILL_COOLDOWN });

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

export const CONTROL_TUNING = Object.freeze({
  playerTurnGain: 1.2,
  humanTurnBoost: 1.8,
  joyDeadzone: 6,
  joyFullRadius: 28,
  joyMinThrottle: 0.28,
  phaseBuffer: 0.18,
});

export const STORAGE_KEYS = Object.freeze({
  bestKills: 'star_core_arena_best_kills',
  prefs: 'star_core_arena_prefs',
  profile: 'star_core_arena_profile',
  career: 'star_core_arena_career_v1',
});

export const LEGACY_STORAGE_KEYS = Object.freeze({
  bestKills: 'prism_snake_best_kills',
  prefs: 'prism_snake_prefs',
  profile: 'prism_snake_duel_profile',
  career: 'prism_snake_career_v1',
});
