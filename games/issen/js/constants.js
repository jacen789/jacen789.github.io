/**
 * 《一闪 · ISSEN》核心常数、双主题调色板、十二剑意构筑与确定性每日种子生成器
 */

export const ARENA_HALF_W = 540;
export const ARENA_HALF_H = 340;
export const ARENA_MARGIN = 26;

export const BASE_DASH_RANGE = 385;
export const MIN_DASH_RANGE = 120;
export const SLASH_HIT_HALF_WIDTH = 34;
export const BULLET_TIME_SCALE = 0.12;
export const MAX_FOCUS_SEC = 1.65;

export const THEMES = Object.freeze({
  ink: Object.freeze({
    id: 'ink',
    label: '墨金',
    bg: '#0c0d11',
    bgEdge: '#060709',
    arenaFill: '#111319',
    arenaBorder: 'rgba(226, 168, 75, 0.24)',
    floorMark: 'rgba(226, 168, 75, 0.08)',
    scarColor: 'rgba(244, 241, 234, 0.15)',
    roninFill: '#f4f1ea',
    roninStroke: '#e2a84b',
    ghostFill: 'rgba(244, 241, 234, 0.34)',
    bladePrimary: '#e2a84b',
    bladeCore: '#fffbeb',
    bladeIai: '#f59e0b',
    aimLine: 'rgba(226, 168, 75, 0.85)',
    threat: '#e5484d',
    threatSoft: 'rgba(229, 72, 77, 0.22)',
    parry: '#7dd3fc',
    wardenSteel: '#94a3b8',
    twinsLink: '#f59e0b',
    bossCore: '#e5484d',
    bossArmor: '#d4a34d',
    uiText: '#f4f1ea',
    uiMuted: '#8f8d85',
    grainColor: '255, 248, 230',
  }),
  paper: Object.freeze({
    id: 'paper',
    label: '宣纸',
    bg: '#f2ece0',
    bgEdge: '#e4dbc9',
    arenaFill: '#f6f1e6',
    arenaBorder: 'rgba(20, 21, 26, 0.22)',
    floorMark: 'rgba(20, 21, 26, 0.07)',
    scarColor: 'rgba(20, 21, 26, 0.16)',
    roninFill: '#14151a',
    roninStroke: '#b88224',
    ghostFill: 'rgba(20, 21, 26, 0.28)',
    bladePrimary: '#b88224',
    bladeCore: '#14151a',
    bladeIai: '#d97706',
    aimLine: 'rgba(184, 130, 36, 0.9)',
    threat: '#c82b30',
    threatSoft: 'rgba(200, 43, 48, 0.18)',
    parry: '#0284c7',
    wardenSteel: '#475569',
    twinsLink: '#b88224',
    bossCore: '#c82b30',
    bossArmor: '#8c621d',
    uiText: '#14151a',
    uiMuted: '#69655b',
    grainColor: '20, 18, 12',
  }),
});

export const BLESSINGS = Object.freeze([
  Object.freeze({
    id: 'afterimage',
    name: '幻影残心',
    seal: '影',
    desc: '瞬斩轨迹中央留下墨影，0.38 秒后自动补出破盾二段斩',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'arc',
    name: '流金雷链',
    seal: '雷',
    desc: '击杀时迸发跃迁电弧，连锁击杀 170px 内至多 2 名敌军',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'iaijutsu',
    name: '明镜居合',
    seal: '居',
    desc: '凝时蓄力 ≥0.30s 触发重斩：剑路加宽、穿透正盾且伤害 ×2（二阶缩短至 0.22s 并增至 2.6×）',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'parry_nova',
    name: '御弹风暴',
    seal: '御',
    desc: '刀刃劈开敌方弹幕时，额外朝敌阵溅射 2 枚金曜制导反击刃',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'longblade',
    name: '破空长刃',
    seal: '空',
    desc: '最大瞬斩距离 +25%，剑刃清扫宽度 +32%',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'twin_step',
    name: '踏影双闪',
    seal: '疾',
    desc: '冲刺斩上限 +1，自然回气速度提升 28%',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'crescent',
    name: '残月剑气',
    seal: '月',
    desc: '每次瞬斩收刀时向前挥出一道贯穿半场的金色弧形剑气',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'shockwave',
    name: '踏破震波',
    seal: '震',
    desc: '收刀落地引爆 135px 冲击波，震退并打断敌军瞄准',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'deep_focus',
    name: '凝时止水',
    seal: '水',
    desc: '子弹时间专注上限 +45%，每次斩杀额外回充专注时间',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'bloodtempo',
    name: '血影疾风',
    seal: '风',
    desc: '连斩 ≥3 时，敌军弹幕与行动在 1.5 秒内缓滞 35%（二阶延至 2.2 秒并缓滞 50%）',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'chain_burst',
    name: '双生爆裂',
    seal: '爆',
    desc: '每累计 3 连斩，末位斩杀点触发 150px 高能清场爆裂',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'renewal',
    name: '心火重燃',
    seal: '火',
    desc: '朱印生命上限 +1（至多 5），并立即恢复 1 点朱印生命',
    maxStacks: 2,
  }),
]);

export const BLESSING_MAP = Object.freeze(Object.fromEntries(BLESSINGS.map((b) => [b.id, b])));

export const RANK_LADDER = Object.freeze([
  Object.freeze({ minScore: 0, title: '浪人见习' }),
  Object.freeze({ minScore: 2500, title: '疾风剑客' }),
  Object.freeze({ minScore: 7000, title: '居合达人' }),
  Object.freeze({ minScore: 15000, title: '无双鬼刃' }),
  Object.freeze({ minScore: 28000, title: '剑圣传人' }),
  Object.freeze({ minScore: 50000, title: '一闪神话' }),
]);

export function getRankTitle(score) {
  let rank = RANK_LADDER[0].title;
  for (const r of RANK_LADDER) {
    if (score >= r.minScore) rank = r.title;
  }
  return rank;
}

export const COMBO_RANKS = Object.freeze([
  Object.freeze({ minCombo: 0, label: '初刃', kanji: '初' }),
  Object.freeze({ minCombo: 3, label: '疾风', kanji: '疾' }),
  Object.freeze({ minCombo: 6, label: '破空', kanji: '破' }),
  Object.freeze({ minCombo: 10, label: '居合', kanji: '居' }),
  Object.freeze({ minCombo: 15, label: '剑圣', kanji: '圣' }),
  Object.freeze({ minCombo: 22, label: '无双', kanji: '双' }),
]);

export function getComboRank(combo = 0) {
  let active = COMBO_RANKS[0];
  for (const r of COMBO_RANKS) {
    if (combo >= r.minCombo) active = r;
  }
  return active;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStringSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getDailyDateKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
