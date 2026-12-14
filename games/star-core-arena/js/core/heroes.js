import { DEFAULT_HERO_IDX } from './config.js';
import { HERO_KITS } from './skills-data.js';

export const ROLE_ORDER = Object.freeze(['marksman', 'mage', 'warrior', 'assassin', 'support']);
export const ROLE_BASE_HP = Object.freeze({ warrior: 205, support: 162, mage: 158, assassin: 162, marksman: 145 });
export const HP_PER_LEVEL = 6;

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

export const SKILL_ROLES = Object.freeze({
  marksman: Object.freeze({ id: 'marksman', name: '射手', icon: '🏹', color: '#84cc16' }),
  mage: Object.freeze({ id: 'mage', name: '法师', icon: '🔮', color: '#38bdf8' }),
  warrior: Object.freeze({ id: 'warrior', name: '战士', icon: '⚔️', color: '#f59e0b' }),
  assassin: Object.freeze({ id: 'assassin', name: '刺客', icon: '🗡️', color: '#10b981' }),
  support: Object.freeze({ id: 'support', name: '辅助', icon: '✨', color: '#facc15' }),
});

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

export const HERO_ROSTER = Object.freeze(
  HERO_ROSTER_BASE.map((hero) => Object.freeze({
    ...hero,
    skills: HERO_KITS[hero.skill],
  }))
);

export const DEFAULT_HERO_SKIN = HERO_ROSTER[DEFAULT_HERO_IDX];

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
