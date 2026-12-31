import { BEAST_ARTS } from './beast-arts.js';
import { HEAD_R, CORE_MODULES, SKILL_ROLES, DEFAULT_HERO_IDX, getLengthTier } from './config.js';
import { HERO_KITS } from './skill-data.js';

export const ROLE_ORDER = Object.freeze(['marksman', 'mage', 'warrior', 'assassin', 'support']);
export const ROLE_BASE_HP = Object.freeze({ warrior: 205, support: 162, mage: 158, assassin: 162, marksman: 145 });
export const HP_PER_LEVEL = 6;

// The same preference governs a mage's strike and its field note.
export function favorsWater(skill) {
  return skill === 'frost' || skill === 'venom';
}

export function attackColor(hero, empowered, spellblade) {
  return spellblade ? '#fde047' : empowered ? hero.light : hero.main;
}

export const ROLE_BASIC_ATTACK = Object.freeze({
  marksman: Object.freeze({
    name: '灵羽连射',
    windborne: true,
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
    desc: '第三发伤害提高一半，使敌人短暂减速，并削去本级 1 点经验。',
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
    desc: '第三发在命中处溅射，效果随神兽而变。',
  }),
  warrior: Object.freeze({
    name: '重爪横扫',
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
    desc: '向前横扫，命中后回复生命。第三击扫得更远，还能击退对手、打落飞弹。',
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
    desc: '第三击施加重伤并缩短小招冷却，对生命不足 45% 的神兽伤害更高。',
  }),
  support: Object.freeze({
    name: '灵光',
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
    desc: '命中神兽时，第三发治疗目标附近的一名友方。',
  }),
});

// The rhythm belongs to the role. The field tip explains where this
// particular beast wants to spend the third attack.
const attackNotes = {
  sniper: ['钩羽', '遇墙会停。第三发减速，接逐水扑食。'],
  barrage: ['飞鳞', '先用第三发减速，再贴近散射。山壁会挡住飞鳞。'],
  stone: ['投砾', '第三发减速后再衔石，更容易把石滩铺到对手脚下。'],
  quill: ['投刺', '用第三发减速，让对手躲不开回程的长毫。'],
  frost: ['雨珠', '用第三发拖慢前排，给水头追上对手的时间。', '第三发炸开一阵冷雨，使落点附近的敌人减速。'],
  blaze: ['火羽', '敌人挤作一团时，隔墙送去第三发火羽。', '第三发让附近的敌人重伤，除直接命中的目标外，其余各受 6 点灼伤。'],
  venom: ['毒牙', '对手踏入毒泽时补上第三发，再用九首并噬。', '第三发让附近敌人重伤。站在水里的敌人还会减速，站上石滩能避开减速。'],
  drought: ['赤焰', '先让脚下的水干涸，再朝人群打出第三发。', '第三发在命中处散出热浪。附近站在干地上的敌人各受 6 点灼伤，涉水者免受这次灼伤。'],
  shield: ['甲击', '举盾靠近。第三击能扫落飞弹，别和反弹同时用。'],
  pulse: ['踏雷', '侧身切到河岸，用第三击把对手扫进河中，再接雷震。'],
  warden: ['虎扑', '先用虎爪把人勾到身前，再横扫回血。'],
  flood: ['横角', '用涌泉聚敌再横扫。第三击借水能把对手推得更远。'],
  ghost: ['五尾斩', '穿身回头，用五尾横扫身前的敌人。第三击能同时重伤多人。'],
  decoy: ['狐火', '打完第三发再引爆狐影。'],
  coil: ['甩尾', '侧身鞭击。停步盘尾或用衔尾接近，能甩得更远。'],
  hunt: ['虎齿', '只咬最前面的猎物，第三击收尾。'],
  frenzy: ['彩羽', '在前排身后出手。第三发能照应贴近对手的队友。'],
  greed: ['鸣歌', '跟紧前排，第三发命中能让伤员加速脱身。'],
  dance: ['振翅', '落脚后夹一次普攻。第三发还能帮身边的队友回血。'],
  longevity: ['角光', '先护命，再瞄准伤员身边的对手。第三发能救急。'],
};

// A shared third hit does not imply a shared delivery method. Tail and
// tooth attacks resolve on contact, with no projectile or warrior perks.
const contactAttacks = {
  ghost: { range: 164, arcRad: 2.28, cd: .45, dmg: 11, move: '五尾横扫身前的敌人。' },
  coil: { range: 207, coiledRange: 259, arcRad: .87, cd: .47, dmg: 12,
    move: '甩尾鞭击前方。停步半秒或衔尾冲刺后，攻击距离增至 259。' },
  hunt: { range: 124, arcRad: 1.26, cd: .43, dmg: 14, single: true, move: '虎齿只咬住身前最近的一个目标。' },
};

// Both the selected basic attack and the field guide use the same cue.
const roleTips = {
  marksman: '射手在 290 以外命中神兽，普攻多打 35% 伤害。',
  assassin: '刺客的招式伤到神兽后，1.6 秒内用强化普攻追击同一目标，额外造成伤害。',
  warrior: '战士将神兽击退撞上山墙，追加一次伤害。看预瞄箭头上的金色撞痕。',
  support: '辅助出招后的普攻和第三击命中追兵，优先救治受伤同伴，解缓速并加速。',
};

export function roleTip(hero) {
  if (hero.role !== 'mage') return roleTips[hero.role];
  const ground = hero.skill === 'frost' || hero.skill === 'venom' ? '水中' : '干地上';
  return hero.name + '的招式命中' + ground + '的神兽，伤害提高 20%。';
}

// Only direct basic hits draw life. The rate and the short kit hint are
// derived from the same profile, including for the single-target bite.
const feeding = {
  hunt: ['wild', '对普通野兽'],
  sniper: ['water', '对水中猎物'],
  decoy: ['echo', '狐影靠近猎物时'],
};

function basicAttack(hero) {
  const role = ROLE_BASIC_ATTACK[hero.role];
  const [name, note, effect = role.desc] = attackNotes[hero.skill];
  const prey = feeding[hero.skill];
  const drain = prey ? .2 : 0;
  const hint = prey ? `吸血 ${drain * 100}%，${prey[1]}升至 ${drain * 200}%。` : '';
  const info = { name, tip: hint + note, drain, prey: prey?.[0] };
  const desc = hint + effect + roleTip(hero);
  const contact = contactAttacks[hero.skill];
  if (!contact) return Object.freeze({ ...role, ...info, desc });
  const { move, ...swing } = contact;
  const { empoweredExecThreshold, empoweredExecMult, empoweredWound, empoweredCdRefund } = role;
  return Object.freeze({ melee: true, ...info, desc: move + desc, icon: role.icon,
    empoweredExecThreshold, empoweredExecMult, empoweredWound, empoweredCdRefund, ...swing });
}

const HERO_ROSTER_BASE = [
  Object.freeze({
    idx: 0, id: 'crimson_frenzy', name: '鸾鸟', skill: 'frenzy', basicWallPierce: false,
    role: 'support', roleLabel: '辅助', roleIcon: '✨', crest: 'chevrons', title: '五彩安羽，截箭疗伤',
    light: '#fda4af', main: '#e11d48', dark: '#881337', headDark: '#9f1239',
    glow: 'rgba(244, 63, 94, 0.72)', spine: 'rgba(244, 63, 94, 0.36)', spineCore: 'rgba(253, 164, 175, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(244, 63, 94, 0.95)', radarFill: 'rgba(136, 19, 55, 0.85)',
  }),
  Object.freeze({
    idx: 1, id: 'violet_sniper', name: '蛊雕', skill: 'sniper', basicWallPierce: false,
    role: 'marksman', roleLabel: '射手', roleIcon: '🏹', crest: 'visor', title: '借水掠翎，啼声逐食',
    light: '#93c5fd', main: '#2563eb', dark: '#1e3a8a', headDark: '#1d4ed8',
    glow: 'rgba(59, 130, 246, 0.72)', spine: 'rgba(59, 130, 246, 0.36)', spineCore: 'rgba(147, 197, 253, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(96, 165, 250, 0.95)', radarFill: 'rgba(30, 58, 138, 0.85)',
  }),
  Object.freeze({
    idx: 2, id: 'amber_shield', name: '旋龟', skill: 'shield', basicWallPierce: false,
    role: 'warrior', roleLabel: '战士', roleIcon: '⚔️', crest: 'crown', title: '负山护阵，披甲反射',
    light: '#fef08a', main: '#f59e0b', dark: '#92400e', headDark: '#b45309',
    glow: 'rgba(245, 158, 11, 0.72)', spine: 'rgba(245, 158, 11, 0.36)', spineCore: 'rgba(254, 240, 138, 0.45)',
    eye: '#fffbeb', radarStroke: 'rgba(250, 204, 21, 0.95)', radarFill: 'rgba(120, 53, 15, 0.85)',
  }),
  Object.freeze({
    idx: 3, id: 'emerald_ghost', name: '狰', skill: 'ghost', basicWallPierce: false,
    role: 'assassin', roleLabel: '刺客', roleIcon: '🗡️', crest: 'fangs', title: '五尾合刃，穿身回击',
    light: '#6ee7b7', main: '#10b981', dark: '#064e3b', headDark: '#047857',
    glow: 'rgba(16, 185, 129, 0.72)', spine: 'rgba(16, 185, 129, 0.36)', spineCore: 'rgba(110, 231, 183, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(52, 211, 153, 0.95)', radarFill: 'rgba(6, 78, 59, 0.85)',
  }),
  Object.freeze({
    idx: 4, id: 'glacier_frost', name: '应龙', skill: 'frost', basicWallPierce: false,
    role: 'mage', roleLabel: '法师', roleIcon: '🔮', crest: 'crystal', title: '引水成川，行雨退敌',
    light: '#bae6fd', main: '#38bdf8', dark: '#0369a1', headDark: '#0284c7',
    glow: 'rgba(56, 189, 248, 0.72)', spine: 'rgba(56, 189, 248, 0.36)', spineCore: 'rgba(186, 230, 253, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(56, 189, 248, 0.95)', radarFill: 'rgba(3, 105, 161, 0.85)',
  }),
  Object.freeze({
    idx: 5, id: 'ember_blaze', name: '毕方', skill: 'blaze', basicWallPierce: true,
    role: 'mage', roleLabel: '法师', roleIcon: '🔮', crest: 'horns', title: '独足布火，飞翎引燃',
    light: '#fed7aa', main: '#f97316', dark: '#9a3412', headDark: '#c2410c',
    glow: 'rgba(249, 115, 22, 0.72)', spine: 'rgba(249, 115, 22, 0.36)', spineCore: 'rgba(254, 215, 170, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(251, 146, 60, 0.95)', radarFill: 'rgba(124, 45, 18, 0.85)',
  }),
  Object.freeze({
    idx: 6, id: 'coral_pulse', name: '夔', skill: 'pulse', basicWallPierce: true,
    role: 'warrior', roleLabel: '战士', roleIcon: '⚔️', crest: 'spikes', title: '独足跃起，合鼓震地',
    light: '#fecdd3', main: '#fb7185', dark: '#9f1239', headDark: '#be123c',
    glow: 'rgba(251, 113, 133, 0.72)', spine: 'rgba(251, 113, 133, 0.36)', spineCore: 'rgba(254, 205, 211, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(253, 164, 175, 0.95)', radarFill: 'rgba(136, 19, 55, 0.85)',
  }),
  Object.freeze({
    idx: 7, id: 'indigo_decoy', name: '九尾狐', skill: 'decoy', basicWallPierce: true,
    role: 'assassin', roleLabel: '刺客', roleIcon: '🗡️', crest: 'twin', title: '真身驱退，狐影牵引',
    light: '#99f6e4', main: '#14b8a6', dark: '#134e4a', headDark: '#0f766e',
    glow: 'rgba(20, 184, 166, 0.72)', spine: 'rgba(20, 184, 166, 0.36)', spineCore: 'rgba(153, 246, 228, 0.45)',
    eye: '#fde047', radarStroke: 'rgba(45, 212, 191, 0.95)', radarFill: 'rgba(19, 78, 74, 0.85)',
  }),
  Object.freeze({
    idx: 8, id: 'lime_barrage', name: '文鳐鱼', skill: 'barrage', basicWallPierce: false,
    role: 'marksman', roleLabel: '射手', roleIcon: '🏹', crest: 'plume', title: '夜飞昼游，贴身散射',
    light: '#d9f99d', main: '#84cc16', dark: '#3f6212', headDark: '#4d7c0f',
    glow: 'rgba(132, 204, 22, 0.72)', spine: 'rgba(132, 204, 22, 0.36)', spineCore: 'rgba(217, 249, 157, 0.45)',
    eye: '#fef08a', radarStroke: 'rgba(163, 230, 53, 0.95)', radarFill: 'rgba(63, 98, 18, 0.85)',
  }),
  Object.freeze({
    idx: 9, id: 'gold_greed', name: '鹿蜀', skill: 'greed', basicWallPierce: true,
    role: 'support', roleLabel: '辅助', roleIcon: '✨', crest: 'halo', title: '长歌疗伤，同伴传唱',
    light: '#fef9c3', main: '#eab308', dark: '#713f12', headDark: '#a16207',
    glow: 'rgba(234, 179, 8, 0.72)', spine: 'rgba(234, 179, 8, 0.36)', spineCore: 'rgba(254, 249, 195, 0.45)',
    eye: '#ffffff', radarStroke: 'rgba(250, 204, 21, 0.95)', radarFill: 'rgba(113, 63, 18, 0.85)',
  }),
  ...BEAST_ARTS.map(({ name, skill, role, crest, title, main, light, dark }, index) => {
    const { name: roleLabel, icon: roleIcon } = SKILL_ROLES[role];
    return {
      idx: 10 + index, id: skill, name, skill, role, roleLabel, roleIcon, basicWallPierce: false,
      crest, title, main, light, dark, headDark: dark, glow: main + 'bb', spine: main + '5c',
      spineCore: light + '72', eye: light, radarStroke: main, radarFill: dark,
    };
  }),
];

export const HERO_ROSTER = Object.freeze(
  HERO_ROSTER_BASE.map((hero) => Object.freeze({
    ...hero,
    skills: HERO_KITS[hero.skill],
    attack: basicAttack(hero),
  }))
);

// Selection, assisted movement and damage read the same reach. Never
// mutate the shared kit when only one of the two hunters has coiled.
export function currentBasicAttack(mech) {
  const hero = HERO_ROSTER[mech?.heroIdx ?? DEFAULT_HERO_IDX] || HERO_ROSTER[DEFAULT_HERO_IDX];
  const role = mech?.role || hero.role;
  const attack = hero.role === role ? hero.attack : ROLE_BASIC_ATTACK[role] || ROLE_BASIC_ATTACK.mage;
  return attack.coiledRange && mech?.tailReadyTimer > 0
    ? { ...attack, range: attack.coiledRange } : attack;
}

// Read the pending swing before the combo counter advances. A long
// third strike and a coiled tail must be recognised before choosing aim.
export function nextBasicRange(mech, attack) {
  return mech.attackCombo >= 2 && attack.empoweredRange ? attack.empoweredRange : attack.range;
}

export function meleeReach(range) {
  return range + HEAD_R + 4;
}

// Bot swings share one network seat. Ten direction bits give sub-unit
// precision at the end of a long tail. Three flags describe its state.
const SWING_DIRECTIONS = 1024;
const TURN = 2 * Math.PI;
export function encodeSwing(plan) {
  const { hero, angle, empowered, hasSpellblade, range, cfg } = plan;
  const facing = Math.round(angle * SWING_DIRECTIONS / TURN) & (SWING_DIRECTIONS - 1);
  const flags = (empowered ? 1 : 0) | (hasSpellblade ? 2 : 0) | (range === cfg.coiledRange ? 4 : 0);
  return (hero.idx * 8 + flags) * SWING_DIRECTIONS + facing;
}

export function decodeSwing(packed) {
  if (!Number.isSafeInteger(packed) || packed < 0) return null;
  const hero = HERO_ROSTER[Math.floor(packed / (8 * SWING_DIRECTIONS))];
  const cfg = hero?.attack;
  const flags = Math.floor(packed / SWING_DIRECTIONS) & 7;
  const empowered = !!(flags & 1);
  const coiled = !!(flags & 4);
  if (!cfg?.melee || coiled && !cfg.coiledRange) return null;
  const range = coiled ? cfg.coiledRange : (empowered && cfg.empoweredRange) || cfg.range;
  const bearing = (packed % SWING_DIRECTIONS) * TURN / SWING_DIRECTIONS;
  const angle = bearing > Math.PI ? bearing - TURN : bearing;
  return { hero, cfg, range, angle, empowered, hasSpellblade: !!(flags & 2) };
}

export const DEFAULT_HERO_SKIN = HERO_ROSTER[DEFAULT_HERO_IDX];

export function getHeroKit(heroIdx) {
  const idx = Number.isInteger(heroIdx) && heroIdx >= 0 && heroIdx < HERO_ROSTER.length ? heroIdx : DEFAULT_HERO_IDX;
  return HERO_ROSTER[idx].skills;
}

export function getHeroMaxHp(heroIdx, totalLen = 5, coreMod = null) {
  const idx = Number.isInteger(heroIdx) && heroIdx >= 0 && heroIdx < HERO_ROSTER.length ? heroIdx : DEFAULT_HERO_IDX;
  const role = HERO_ROSTER[idx]?.role || 'mage';
  const base = ROLE_BASE_HP[role] || 100;
  const lv = getLengthTier(totalLen).level;
  const raw = base + (lv - 1) * HP_PER_LEVEL;
  if (!Number.isInteger(coreMod) || coreMod < 0 || coreMod >= CORE_MODULES.length) {
    return raw;
  }
  const mult = CORE_MODULES[coreMod]?.hpMult || 1;
  return Math.round(raw * mult);
}

export function portraitPosition(index) {
  return (index % 5) * 25 + '% ' + Math.floor(index / 5) * 100 / 3 + '%';
}
