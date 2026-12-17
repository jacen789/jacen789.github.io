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
    desc: '每次出击后，影子会沿原路再斩一次，还能穿盾。',
    upgrade: '影子的伤害翻倍，打鬼面更快。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'arc',
    name: '流金雷链',
    seal: '雷',
    desc: '击倒目标时，闪电还会击中附近最多两个敌人。',
    upgrade: '闪电能传得更远，最多击中三个敌人。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'iaijutsu',
    name: '明镜居合',
    seal: '居',
    desc: '按住 0.3 秒再松手，出击更宽、能穿盾，伤害翻倍。',
    upgrade: '只需按住 0.22 秒，出击更宽，伤害提高到 2.6 倍。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'parry_nova',
    name: '御弹风暴',
    seal: '御',
    desc: '劈开光球时，额外飞出两道会追敌的剑气。',
    upgrade: '每次弹回光球，额外的剑气增至三道。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'longblade',
    name: '破空长刃',
    seal: '空',
    desc: '一次能冲得更远、扫得更宽，更容易命中。',
    upgrade: '再延长一段距离，扫过的范围也更宽。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'twin_step',
    name: '踏影双闪',
    seal: '疾',
    desc: '多存一次出击的气力，恢复得也更快。',
    upgrade: '再多存一次出击，气力恢复更快。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'crescent',
    name: '残月剑气',
    seal: '月',
    desc: '每次落地，自动向前发出一道能穿过敌人的剑气。',
    upgrade: '剑气更宽，伤害翻倍。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'shockwave',
    name: '踏破震波',
    seal: '震',
    desc: '落地时震开身边的敌人，让他们停一下。',
    upgrade: '震得更远，能打断更多敌人。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'deep_focus',
    name: '凝时止水',
    seal: '水',
    desc: '按住时，慢动作能多维持近一半时间。命中后恢复更多。',
    upgrade: '慢动作持续更久，命中后恢复更多。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'bloodtempo',
    name: '血影疾风',
    seal: '风',
    desc: '连斩三次后，敌人和光球会变慢，持续 1.5 秒。',
    upgrade: '敌人和光球减速一半，持续 2.2 秒。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'chain_burst',
    name: '双生爆裂',
    seal: '爆',
    desc: '每击倒三个敌人，在最后一处引发爆炸。',
    upgrade: '爆炸范围扩大，更容易扫清周围的敌人。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'renewal',
    name: '心火重燃',
    seal: '火',
    desc: '多一格生命，立刻恢复一格。',
    upgrade: '生命上限升到五格，立刻恢复一格。',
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
