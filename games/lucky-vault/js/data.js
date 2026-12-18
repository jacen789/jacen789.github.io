/**
 * Lucky Vault (金库轮盘) — Core static data:
 * 24 adjacency-synergy symbols, 10 rule-bending relics, 8-cycle rent schedule,
 * custom vector glyph descriptors (DOM-free), and deterministic seeded RNG.
 */

export const GRID_COLS = 5;
export const GRID_ROWS = 4;
export const GRID_SIZE = GRID_COLS * GRID_ROWS; // 20
export const SPINS_PER_CYCLE = 5;
export const STARTING_REMOVAL_TOKENS = 2;
export const REROLL_COST = 3;

export const RENT_SCHEDULE = Object.freeze([25, 60, 120, 220, 380, 620, 980, 1500]);

export const STARTING_DECK = Object.freeze(['coin', 'coin', 'ore', 'miner', 'cat', 'milk']);

export const RARITY_META = Object.freeze({
  common: {
    id: 'common',
    label: '普通',
    color: '#94a3b8',
    weight: 56,
  },
  uncommon: {
    id: 'uncommon',
    label: '精良',
    color: '#2dd4bf',
    weight: 28,
  },
  rare: {
    id: 'rare',
    label: '稀有',
    color: '#38bdf8',
    weight: 12,
  },
  legendary: {
    id: 'legendary',
    label: '传说',
    color: '#e2a84b',
    weight: 4,
  },
});

/**
 * Deterministic 32-bit FNV-1a string/number seed hash.
 */
export function hashSeed(input) {
  const str = String(input ?? 'lucky-vault');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h === 0 ? 1337 : h;
}

/**
 * Deterministic Mulberry32 PRNG.
 */
export function createRng(seed) {
  let state = (typeof seed === 'number' ? seed >>> 0 : hashSeed(seed)) || 1;
  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  return {
    next,
    int(max) {
      if (max <= 0) return 0;
      return Math.floor(next() * max);
    },
    pick(arr) {
      if (!arr || arr.length === 0) return undefined;
      return arr[Math.floor(next() * arr.length)];
    },
    shuffle(arr) {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
  };
}

/**
 * Deterministic UTC YYYY-MM-DD key for Daily Challenge (?mode=daily).
 */
export function getDailyKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDailySeed(date = new Date()) {
  return hashSeed(`lucky-vault-daily-${getDailyKey(date)}`);
}

/**
 * 24 Distinct Symbols across Common / Uncommon / Rare / Legendary.
 * Each glyph uses SVG primitives in a 48x48 viewBox for razor-sharp rendering without innerHTML.
 */
export const SYMBOL_LIST = Object.freeze([
  {
    id: 'coin',
    name: '金币',
    rarity: 'common',
    baseValue: 1,
    tags: ['coin', 'metal', 'clutter'],
    synergyPartners: ['magnet', 'bomb'],
    synergySummary: '电磁铁 ×2 · 炸弹可清理',
    desc: '经典黄铜金币，基础收益 +1。相邻【电磁铁】使其 ×2；后期可用移除券或【定向炸弹】清理。',
    accent: '#e2a84b',
    glyph: [
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 16, fill: '#b87d24', stroke: '#fae09e', 'stroke-width': 2.4 } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 11.5, fill: '#e2a84b', stroke: '#7c5112', 'stroke-width': 1.4 } },
      { tag: 'rect', attrs: { x: 20, y: 20, width: 8, height: 8, rx: 1.5, fill: '#121824', stroke: '#fae09e', 'stroke-width': 1.4 } },
    ],
  },
  {
    id: 'ore',
    name: '星矿',
    rarity: 'common',
    baseValue: 1,
    tags: ['ore', 'metal'],
    synergyPartners: ['miner', 'magnet'],
    synergySummary: '被矿工敲碎爆 +15 并产宝石',
    desc: '未雕琢的星铁原矿，基础 +1。相邻【矿工】将其敲碎（从牌库消耗），瞬间爆出 +15 金币并生成 1 颗随机宝石！',
    accent: '#64748b',
    glyph: [
      { tag: 'polygon', attrs: { points: '12,35 9,22 18,12 31,11 39,21 36,36 22,39', fill: '#334155', stroke: '#94a3b8', 'stroke-width': 2 } },
      { tag: 'polygon', attrs: { points: '18,22 24,15 30,20 27,28 20,27', fill: '#38bdf8', opacity: 0.9 } },
      { tag: 'polygon', attrs: { points: '14,31 19,29 22,34 16,35', fill: '#2dd4bf', opacity: 0.85 } },
      { tag: 'circle', attrs: { cx: 32, cy: 28, r: 2.5, fill: '#fae09e' } },
    ],
  },
  {
    id: 'miner',
    name: '矿工',
    rarity: 'common',
    baseValue: 2,
    tags: ['human', 'worker'],
    synergyPartners: ['ore', 'crystal_vein', 'anvil'],
    synergySummary: '敲碎相邻星矿/晶脉 · 受锻砧强化',
    desc: '发条机械矿工，基础 +2。敲碎所有相邻【星矿】(+15 并产宝石) 与【晶脉】(+25 并产赤曜宝石)；受【锻砧】永久 +2。',
    accent: '#f59e0b',
    glyph: [
      { tag: 'path', attrs: { d: 'M14 26 L34 12', stroke: '#9a681e', 'stroke-width': 4, 'stroke-linecap': 'round' } },
      { tag: 'path', attrs: { d: 'M18 11 C25 8 34 11 38 19 L33 22 C30 17 24 15 19 16 Z', fill: '#cbd5e1', stroke: '#38bdf8', 'stroke-width': 1.5 } },
      { tag: 'path', attrs: { d: 'M12 35 C12 29 36 29 36 35 L38 38 L10 38 Z', fill: '#e2a84b', stroke: '#fae09e', 'stroke-width': 1.6 } },
      { tag: 'rect', attrs: { x: 21, y: 26, width: 6, height: 5, rx: 1.5, fill: '#38bdf8' } },
    ],
  },
  {
    id: 'cat',
    name: '黑猫',
    rarity: 'uncommon',
    baseValue: 2,
    tags: ['beast'],
    synergyPartners: ['milk'],
    synergySummary: '喝掉相邻鲜奶永久 +3',
    desc: '招财黑猫，基础 +2。喝掉相邻【鲜奶】（消耗鲜奶），每喝 1 瓶立即获得永久 +3 基础值并额外产 +4 金币！',
    accent: '#fbbf24',
    glyph: [
      { tag: 'polygon', attrs: { points: '13,22 14,10 21,17', fill: '#1e293b', stroke: '#e2a84b', 'stroke-width': 1.8 } },
      { tag: 'polygon', attrs: { points: '35,22 34,10 27,17', fill: '#1e293b', stroke: '#e2a84b', 'stroke-width': 1.8 } },
      { tag: 'circle', attrs: { cx: 24, cy: 26, r: 12, fill: '#1e293b', stroke: '#e2a84b', 'stroke-width': 2 } },
      { tag: 'ellipse', attrs: { cx: 19.5, cy: 24.5, rx: 2.6, ry: 3.1, fill: '#fae09e' } },
      { tag: 'ellipse', attrs: { cx: 28.5, cy: 24.5, rx: 2.6, ry: 3.1, fill: '#fae09e' } },
      { tag: 'line', attrs: { x1: 19.5, y1: 22.5, x2: 19.5, y2: 26.5, stroke: '#0b0f17', 'stroke-width': 1.3 } },
      { tag: 'line', attrs: { x1: 28.5, y1: 22.5, x2: 28.5, y2: 26.5, stroke: '#0b0f17', 'stroke-width': 1.3 } },
      { tag: 'polygon', attrs: { points: '24,28.5 22,30.5 26,30.5', fill: '#f43f5e' } },
    ],
  },
  {
    id: 'milk',
    name: '鲜奶',
    rarity: 'common',
    baseValue: 1,
    tags: ['food', 'clutter'],
    synergyPartners: ['cat', 'bomb'],
    synergySummary: '供黑猫饮用永久 +3',
    desc: '温热鲜奶瓶，基础 +1。相邻有【黑猫】时被饮用消耗，令该黑猫获得永久 +3 基础值并爆发 +4 金币。',
    accent: '#e2e8f0',
    glyph: [
      { tag: 'rect', attrs: { x: 19, y: 9, width: 10, height: 4, rx: 1.5, fill: '#38bdf8' } },
      { tag: 'path', attrs: { d: 'M20 13 L28 13 L31 20 L31 37 C31 38.8 29.8 40 28 40 L20 40 C18.2 40 17 38.8 17 37 L17 20 Z', fill: '#f1f5f9', stroke: '#94a3b8', 'stroke-width': 1.8 } },
      { tag: 'rect', attrs: { x: 18.5, y: 24, width: 11, height: 7, rx: 1.5, fill: '#38bdf8', opacity: 0.7 } },
    ],
  },
  {
    id: 'sun',
    name: '烈阳',
    rarity: 'rare',
    baseValue: 3,
    tags: ['celestial'],
    synergyPartners: ['flower', 'gem', 'ruby', 'prism_core'],
    synergySummary: '相邻花朵/宝石/星核 ×2',
    desc: '黄金烈阳核，基础 +3。令所有相邻的【星花】、【翡翠晶】、【赤曜宝石】与【星核反应堆】本轮收益 ×2！',
    accent: '#fb923c',
    glyph: [
      { tag: 'path', attrs: { d: 'M24 6 L24 12 M24 36 L24 42 M6 24 L12 24 M36 24 L42 24 M11 11 L15.5 15.5 M32.5 32.5 L37 37 M37 11 L32.5 15.5 M15.5 32.5 L11 37', stroke: '#fb923c', 'stroke-width': 2.8, 'stroke-linecap': 'round' } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 9.5, fill: '#f59e0b', stroke: '#fef08a', 'stroke-width': 2 } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 4.5, fill: '#fef9c3' } },
    ],
  },
  {
    id: 'gem',
    name: '翡翠晶',
    rarity: 'uncommon',
    baseValue: 3,
    tags: ['gem'],
    synergyPartners: ['gem', 'ruby', 'pearl', 'sun'],
    synergySummary: '每相邻宝石 +2 · 烈阳 ×2',
    desc: '翠绿星晶，基础 +3。每相邻 1 颗宝石（翡翠晶/赤曜宝石/海珠/晶脉）自身额外 +2；受【烈阳】×2。',
    accent: '#2dd4bf',
    glyph: [
      { tag: 'polygon', attrs: { points: '24,8 37,18 33,38 15,38 11,18', fill: '#0d9488', stroke: '#99f6e4', 'stroke-width': 2 } },
      { tag: 'polygon', attrs: { points: '24,13 31,19 28,33 20,33 17,19', fill: '#2dd4bf' } },
      { tag: 'polygon', attrs: { points: '24,13 31,19 24,23 17,19', fill: '#ccfbf1', opacity: 0.7 } },
    ],
  },
  {
    id: 'ruby',
    name: '赤曜宝石',
    rarity: 'rare',
    baseValue: 4,
    tags: ['gem', 'royal'],
    synergyPartners: ['gem', 'ruby', 'sun', 'crown'],
    synergySummary: '每相邻宝石 +3 · 烈阳 ×2',
    desc: '高阶炽红宝石，基础 +4。每相邻 1 颗宝石自身额外 +3；受【烈阳】×2，并可为【王冠】提供稀有共鸣。',
    accent: '#f43f5e',
    glyph: [
      { tag: 'polygon', attrs: { points: '16,10 32,10 40,20 24,40 8,20', fill: '#be123c', stroke: '#fda4af', 'stroke-width': 2 } },
      { tag: 'polygon', attrs: { points: '18,14 30,14 34,20 24,34 14,20', fill: '#f43f5e' } },
      { tag: 'polygon', attrs: { points: '18,14 30,14 24,21', fill: '#ffe4e6', opacity: 0.75 } },
    ],
  },
  {
    id: 'magnet',
    name: '电磁铁',
    rarity: 'uncommon',
    baseValue: 2,
    tags: ['machine', 'metal'],
    synergyPartners: ['coin', 'gear', 'safe', 'key', 'anvil', 'crown'],
    synergySummary: '相邻金币与金属符文 ×2',
    desc: '工业电磁线圈，基础 +2。令所有相邻的【金币】与金属符文（星矿/齿轮/复利保险箱/金钥匙/锻砧/王冠）本轮收益 ×2！',
    accent: '#38bdf8',
    glyph: [
      { tag: 'path', attrs: { d: 'M14 14 L14 27 C14 33 18.5 38 24 38 C29.5 38 34 33 34 27 L34 14', fill: 'none', stroke: '#f43f5e', 'stroke-width': 6.5, 'stroke-linecap': 'butt' } },
      { tag: 'rect', attrs: { x: 10.5, y: 10, width: 7, height: 6, rx: 1, fill: '#e2e8f0' } },
      { tag: 'rect', attrs: { x: 30.5, y: 10, width: 7, height: 6, rx: 1, fill: '#e2e8f0' } },
      { tag: 'path', attrs: { d: 'M20 11 L24 7 L23 12 L28 10 L23 16', fill: 'none', stroke: '#38bdf8', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } },
    ],
  },
  {
    id: 'safe',
    name: '复利保险箱',
    rarity: 'uncommon',
    baseValue: 2,
    tags: ['metal', 'vault'],
    synergyPartners: ['magnet', 'prism_core'],
    synergySummary: '每次落盘永久 +1 基础值',
    desc: '机械密码金库，基础 +2。每次落盘结算时自身永久 +1 基础值；可被【电磁铁】与【星核反应堆】成倍放大！',
    accent: '#e2a84b',
    glyph: [
      { tag: 'rect', attrs: { x: 10, y: 10, width: 28, height: 28, rx: 4, fill: '#1e293b', stroke: '#e2a84b', 'stroke-width': 2.4 } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 7.5, fill: '#0f172a', stroke: '#fae09e', 'stroke-width': 2 } },
      { tag: 'path', attrs: { d: 'M24 19 L24 29 M19 24 L29 24', stroke: '#38bdf8', 'stroke-width': 2, 'stroke-linecap': 'round' } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 2.2, fill: '#fae09e' } },
    ],
  },
  {
    id: 'key',
    name: '金钥匙',
    rarity: 'uncommon',
    baseValue: 1,
    tags: ['metal', 'tool'],
    synergyPartners: ['chest', 'magnet'],
    synergySummary: '打开相邻秘宝箱爆 +25',
    desc: '精密黄铜钥匙，基础 +1。与相邻【秘宝箱】接触时立即开锁（消耗双方），瞬间爆出 +25 金币！',
    accent: '#f5c96b',
    glyph: [
      { tag: 'circle', attrs: { cx: 17, cy: 20, r: 7, fill: 'none', stroke: '#f5c96b', 'stroke-width': 3.2 } },
      { tag: 'path', attrs: { d: 'M23 24 L37 36 M32 32 L36 28 M28 29 L31 26', stroke: '#f5c96b', 'stroke-width': 3.2, 'stroke-linecap': 'round' } },
      { tag: 'circle', attrs: { cx: 17, cy: 20, r: 2.3, fill: '#38bdf8' } },
    ],
  },
  {
    id: 'chest',
    name: '秘宝箱',
    rarity: 'uncommon',
    baseValue: 1,
    tags: ['vault'],
    synergyPartners: ['key'],
    synergySummary: '被金钥匙打开爆 +25',
    desc: '黄铜封印宝箱，基础 +1。被相邻【金钥匙】打开时释放封印财宝，爆出 +25 金币！',
    accent: '#d97706',
    glyph: [
      { tag: 'rect', attrs: { x: 9, y: 18, width: 30, height: 19, rx: 3, fill: '#78350f', stroke: '#e2a84b', 'stroke-width': 2.2 } },
      { tag: 'path', attrs: { d: 'M9 21 C9 13 39 13 39 21 Z', fill: '#92400e', stroke: '#fae09e', 'stroke-width': 2 } },
      { tag: 'line', attrs: { x1: 9, y1: 23, x2: 39, y2: 23, stroke: '#e2a84b', 'stroke-width': 2.2 } },
      { tag: 'rect', attrs: { x: 21, y: 20, width: 6, height: 7, rx: 1.5, fill: '#fae09e', stroke: '#0b0f17', 'stroke-width': 1 } },
    ],
  },
  {
    id: 'gear',
    name: '齿轮',
    rarity: 'common',
    baseValue: 2,
    tags: ['machine', 'metal'],
    synergyPartners: ['gear', 'anvil', 'magnet'],
    synergySummary: '相邻齿轮连锁 +3 · 受锻砧强化',
    desc: '黄铜传动齿轮，基础 +2。每与 1 个相邻【齿轮】咬合连锁额外 +3；受【锻砧】永久 +2，受【电磁铁】×2！',
    accent: '#e2a84b',
    glyph: [
      { tag: 'path', attrs: { d: 'M24 8 L27 8 L28 12 L32 13.5 L35 11 L37 13 L34.5 16 L36 20 L40 21 L40 27 L36 28 L34.5 32 L37 35 L35 37 L32 34.5 L28 36 L27 40 L21 40 L20 36 L16 34.5 L13 37 L11 35 L13.5 32 L12 28 L8 27 L8 21 L12 20 L13.5 16 L11 13 L13 11 L16 13.5 L20 12 L21 8 Z', fill: '#b87d24', stroke: '#fae09e', 'stroke-width': 1.6 } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 6.5, fill: '#121824', stroke: '#38bdf8', 'stroke-width': 1.8 } },
    ],
  },
  {
    id: 'bee',
    name: '金蜂',
    rarity: 'uncommon',
    baseValue: 2,
    tags: ['beast'],
    synergyPartners: ['flower'],
    synergySummary: '与星花相邻双向 ×2',
    desc: '发条金蜂，基础 +2。每与 1 朵相邻【星花】共鸣，令金蜂自身与该星花双向收益 ×2！',
    accent: '#facc15',
    glyph: [
      { tag: 'ellipse', attrs: { cx: 19, cy: 15, rx: 6, ry: 4, fill: '#bae6fd', opacity: 0.85, stroke: '#38bdf8', 'stroke-width': 1.2 } },
      { tag: 'ellipse', attrs: { cx: 29, cy: 15, rx: 6, ry: 4, fill: '#bae6fd', opacity: 0.85, stroke: '#38bdf8', 'stroke-width': 1.2 } },
      { tag: 'ellipse', attrs: { cx: 24, cy: 27, rx: 11, ry: 8.5, fill: '#facc15', stroke: '#0b0f17', 'stroke-width': 1.8 } },
      { tag: 'line', attrs: { x1: 20, y1: 19.5, x2: 20, y2: 34.5, stroke: '#0f172a', 'stroke-width': 3 } },
      { tag: 'line', attrs: { x1: 27, y1: 19.5, x2: 27, y2: 34.5, stroke: '#0f172a', 'stroke-width': 3 } },
    ],
  },
  {
    id: 'flower',
    name: '星花',
    rarity: 'common',
    baseValue: 2,
    tags: ['plant'],
    synergyPartners: ['bee', 'sun'],
    synergySummary: '金蜂双向 ×2 · 烈阳 ×2',
    desc: '星辉花朵，基础 +2。与【金蜂】相邻双向 ×2，与【烈阳】相邻再 ×2，多重叠加可达惊人倍率！',
    accent: '#34d399',
    glyph: [
      { tag: 'circle', attrs: { cx: 24, cy: 13, r: 5.5, fill: '#2dd4bf', stroke: '#99f6e4', 'stroke-width': 1.2 } },
      { tag: 'circle', attrs: { cx: 34, cy: 21, r: 5.5, fill: '#2dd4bf', stroke: '#99f6e4', 'stroke-width': 1.2 } },
      { tag: 'circle', attrs: { cx: 30, cy: 33, r: 5.5, fill: '#2dd4bf', stroke: '#99f6e4', 'stroke-width': 1.2 } },
      { tag: 'circle', attrs: { cx: 18, cy: 33, r: 5.5, fill: '#2dd4bf', stroke: '#99f6e4', 'stroke-width': 1.2 } },
      { tag: 'circle', attrs: { cx: 14, cy: 21, r: 5.5, fill: '#2dd4bf', stroke: '#99f6e4', 'stroke-width': 1.2 } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 5.2, fill: '#f5c96b', stroke: '#0b0f17', 'stroke-width': 1.5 } },
    ],
  },
  {
    id: 'pearl',
    name: '海珠',
    rarity: 'common',
    baseValue: 2,
    tags: ['sea', 'gem'],
    synergyPartners: ['diver', 'gem', 'ruby'],
    synergySummary: '供深潜者采集永久 +4',
    desc: '深海明珠，基础 +2。被相邻【深潜者】采集消耗，使其永久 +4 基础值并额外产 +5 金币；同时触发宝石共振。',
    accent: '#7dd3fc',
    glyph: [
      { tag: 'path', attrs: { d: 'M10 30 C10 18 38 18 38 30 L34 37 L14 37 Z', fill: '#1e3a5f', stroke: '#38bdf8', 'stroke-width': 1.8 } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 8.5, fill: '#e0f2fe', stroke: '#7dd3fc', 'stroke-width': 2 } },
      { tag: 'circle', attrs: { cx: 21, cy: 21, r: 2.6, fill: '#ffffff' } },
    ],
  },
  {
    id: 'diver',
    name: '深潜者',
    rarity: 'uncommon',
    baseValue: 2,
    tags: ['human', 'sea'],
    synergyPartners: ['pearl'],
    synergySummary: '收集相邻海珠永久 +4',
    desc: '铜盔深潜者，基础 +2。收集相邻【海珠】（消耗海珠），每颗使其永久 +4 基础值并爆发 +5 金币！',
    accent: '#38bdf8',
    glyph: [
      { tag: 'circle', attrs: { cx: 24, cy: 23, r: 12.5, fill: '#b87d24', stroke: '#fae09e', 'stroke-width': 2 } },
      { tag: 'circle', attrs: { cx: 24, cy: 23, r: 7, fill: '#0c4a6e', stroke: '#38bdf8', 'stroke-width': 2 } },
      { tag: 'path', attrs: { d: 'M18 23 L30 23 M24 17 L24 29', stroke: '#7dd3fc', 'stroke-width': 1.4, opacity: 0.75 } },
      { tag: 'rect', attrs: { x: 14, y: 34, width: 20, height: 5, rx: 2, fill: '#9a681e', stroke: '#fae09e', 'stroke-width': 1.4 } },
    ],
  },
  {
    id: 'bomb',
    name: '定向炸弹',
    rarity: 'uncommon',
    baseValue: 0,
    tags: ['tool'],
    synergyPartners: ['coin', 'milk'],
    synergySummary: '清理相邻低价值杂项并 +12',
    desc: '牌库精简神器！落盘后自动定向爆破相邻 1 个低价值杂项（优先金币/鲜奶），永久移除目标与自身并补偿 +12 金币！',
    accent: '#f43f5e',
    glyph: [
      { tag: 'circle', attrs: { cx: 22, cy: 27, r: 11.5, fill: '#1e293b', stroke: '#94a3b8', 'stroke-width': 2 } },
      { tag: 'rect', attrs: { x: 25, y: 14, width: 6, height: 5, rx: 1.5, fill: '#e2a84b', transform: 'rotate(25 28 16)' } },
      { tag: 'path', attrs: { d: 'M30 14 C33 10 36 10 38 12', fill: 'none', stroke: '#fb923c', 'stroke-width': 2.4, 'stroke-linecap': 'round' } },
      { tag: 'circle', attrs: { cx: 38, cy: 12, r: 3.2, fill: '#f43f5e' } },
      { tag: 'circle', attrs: { cx: 18, cy: 24, r: 2.6, fill: '#475569' } },
    ],
  },
  {
    id: 'crown',
    name: '王冠',
    rarity: 'legendary',
    baseValue: 4,
    tags: ['royal', 'metal'],
    synergyPartners: ['ruby', 'sun', 'prism_core', 'phoenix', 'magnet'],
    synergySummary: '场上每名其他稀有/传说 +2',
    desc: '君主金冠，基础 +4。全盘每存在 1 个其他稀有或传说符文，王冠额外 +2；且受【电磁铁】与【星核反应堆】×2！',
    accent: '#f5c96b',
    glyph: [
      { tag: 'polygon', attrs: { points: '8,35 10,16 18,24 24,11 30,24 38,16 40,35', fill: '#e2a84b', stroke: '#fef08a', 'stroke-width': 2 } },
      { tag: 'rect', attrs: { x: 9, y: 33, width: 30, height: 5, rx: 2, fill: '#b87d24', stroke: '#fae09e', 'stroke-width': 1.4 } },
      { tag: 'circle', attrs: { cx: 24, cy: 26, r: 2.8, fill: '#f43f5e' } },
      { tag: 'circle', attrs: { cx: 15, cy: 28, r: 2.2, fill: '#38bdf8' } },
      { tag: 'circle', attrs: { cx: 33, cy: 28, r: 2.2, fill: '#2dd4bf' } },
    ],
  },
  {
    id: 'prism_core',
    name: '星核反应堆',
    rarity: 'legendary',
    baseValue: 5,
    tags: ['core', 'machine'],
    synergyPartners: ['sun', 'crown', 'safe', 'ruby'],
    synergySummary: '十字方向全格收益 ×2!',
    desc: '传说级能量核心，基础 +5。释放十字光束，令同一行与同一列的所有其他符文收益全面 ×2！',
    accent: '#38bdf8',
    glyph: [
      { tag: 'path', attrs: { d: 'M24 6 L24 42 M6 24 L42 24', stroke: '#38bdf8', 'stroke-width': 3.5, 'stroke-linecap': 'round', opacity: 0.75 } },
      { tag: 'polygon', attrs: { points: '24,10 38,24 24,38 10,24', fill: '#0c4a6e', stroke: '#bae6fd', 'stroke-width': 2.2 } },
      { tag: 'polygon', attrs: { points: '24,15 33,24 24,33 15,24', fill: '#38bdf8' } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 4, fill: '#fef9c3' } },
    ],
  },
  {
    id: 'clover',
    name: '幸运四叶',
    rarity: 'uncommon',
    baseValue: 2,
    tags: ['plant', 'luck'],
    synergyPartners: ['crown', 'prism_core', 'phoenix'],
    synergySummary: '落盘提升选牌稀有/传说概率',
    desc: '幸运四叶草，基础 +2。每次落盘都大幅提升本轮选牌出现稀有与传说符文的概率（每株 +12% 幸运加权）！',
    accent: '#2dd4bf',
    glyph: [
      { tag: 'circle', attrs: { cx: 19, cy: 17, r: 6.5, fill: '#10b981', stroke: '#a7f3d0', 'stroke-width': 1.4 } },
      { tag: 'circle', attrs: { cx: 29, cy: 17, r: 6.5, fill: '#10b981', stroke: '#a7f3d0', 'stroke-width': 1.4 } },
      { tag: 'circle', attrs: { cx: 19, cy: 27, r: 6.5, fill: '#059669', stroke: '#a7f3d0', 'stroke-width': 1.4 } },
      { tag: 'circle', attrs: { cx: 29, cy: 27, r: 6.5, fill: '#059669', stroke: '#a7f3d0', 'stroke-width': 1.4 } },
      { tag: 'path', attrs: { d: 'M24 29 C24 35 28 38 32 40', fill: 'none', stroke: '#34d399', 'stroke-width': 2.6, 'stroke-linecap': 'round' } },
      { tag: 'circle', attrs: { cx: 24, cy: 22, r: 2.5, fill: '#fae09e' } },
    ],
  },
  {
    id: 'anvil',
    name: '锻砧',
    rarity: 'rare',
    baseValue: 2,
    tags: ['metal', 'machine'],
    synergyPartners: ['miner', 'gear', 'magnet'],
    synergySummary: '相邻矿工/齿轮永久 +2',
    desc: '重铸锻砧，基础 +2。每次落盘为所有相邻的【矿工】与【齿轮】锻造强化，赋予它们永久 +2 基础值！',
    accent: '#94a3b8',
    glyph: [
      { tag: 'path', attrs: { d: 'M8 17 L39 17 L34 25 L29 25 L31 35 L36 37 L12 37 L17 35 L19 25 L14 25 Z', fill: '#475569', stroke: '#e2e8f0', 'stroke-width': 1.8 } },
      { tag: 'line', attrs: { x1: 12, y1: 17, x2: 36, y2: 17, stroke: '#f5c96b', 'stroke-width': 2.6 } },
      { tag: 'circle', attrs: { cx: 24, cy: 12, r: 2.2, fill: '#fb923c' } },
      { tag: 'circle', attrs: { cx: 30, cy: 10, r: 1.6, fill: '#fae09e' } },
    ],
  },
  {
    id: 'crystal_vein',
    name: '晶脉',
    rarity: 'rare',
    baseValue: 2,
    tags: ['ore', 'gem'],
    synergyPartners: ['miner', 'gem', 'ruby'],
    synergySummary: '被矿工敲碎爆 +25 并产赤曜宝石',
    desc: '高纯晶脉，基础 +2。被相邻【矿工】敲碎时爆出 +25 金币并往牌库注入 1 颗高阶【赤曜宝石】！',
    accent: '#38bdf8',
    glyph: [
      { tag: 'polygon', attrs: { points: '11,37 16,15 22,22 25,9 32,19 37,16 38,37', fill: '#0284c7', stroke: '#bae6fd', 'stroke-width': 1.8 } },
      { tag: 'polygon', attrs: { points: '25,9 30,22 24,35 19,22', fill: '#38bdf8' } },
      { tag: 'polygon', attrs: { points: '16,15 21,26 15,35 12,26', fill: '#2dd4bf', opacity: 0.9 } },
    ],
  },
  {
    id: 'phoenix',
    name: '涅槃金羽',
    rarity: 'legendary',
    baseValue: 4,
    tags: ['beast', 'celestial'],
    synergyPartners: ['crown', 'prism_core'],
    synergySummary: '每次交租成功永久 +3!',
    desc: '不死金羽，基础 +4。每当成功支付一次租金，牌库中所有【涅槃金羽】立即浴火成长，永久 +3 基础值！',
    accent: '#fb923c',
    glyph: [
      { tag: 'path', attrs: { d: 'M14 38 C16 24 23 14 36 9 C35 22 28 31 14 38 Z', fill: '#f43f5e', stroke: '#fae09e', 'stroke-width': 2 } },
      { tag: 'path', attrs: { d: 'M17 34 C19 25 24 18 32 13 C31 21 26 28 17 34 Z', fill: '#fb923c' } },
      { tag: 'path', attrs: { d: 'M12 40 L34 11', stroke: '#fef08a', 'stroke-width': 2.2, 'stroke-linecap': 'round' } },
    ],
  },
]);

export const SYMBOLS = Object.freeze(
  Object.fromEntries(SYMBOL_LIST.map((sym) => [sym.id, sym]))
);

/**
 * 10 Game-Changing Relics drafted after each Rent cycle.
 */
export const RELIC_LIST = Object.freeze([
  {
    id: 'removal_kit',
    name: '精工剪钳',
    tagline: '牌库瘦身大师',
    desc: '立即获得 +2 移除券；此后每次成功交租额外附赠 +1 移除券。',
    accent: '#2dd4bf',
    glyph: [
      { tag: 'circle', attrs: { cx: 16, cy: 33, r: 5, fill: 'none', stroke: '#2dd4bf', 'stroke-width': 2.4 } },
      { tag: 'circle', attrs: { cx: 32, cy: 33, r: 5, fill: 'none', stroke: '#2dd4bf', 'stroke-width': 2.4 } },
      { tag: 'path', attrs: { d: 'M19 29 L31 11 M29 29 L17 11', stroke: '#e2e8f0', 'stroke-width': 3, 'stroke-linecap': 'round' } },
      { tag: 'circle', attrs: { cx: 24, cy: 21, r: 2.3, fill: '#e2a84b' } },
    ],
  },
  {
    id: 'golden_mint',
    name: '铸币模具',
    tagline: '金币基础 +2',
    desc: '所有【金币】基础收益额外 +2（可与电磁铁和星核反应堆叠乘）。',
    accent: '#e2a84b',
    glyph: [
      { tag: 'rect', attrs: { x: 10, y: 10, width: 28, height: 28, rx: 6, fill: '#7c5112', stroke: '#fae09e', 'stroke-width': 2.2 } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 8.5, fill: '#e2a84b', stroke: '#0b0f17', 'stroke-width': 1.6 } },
      { tag: 'path', attrs: { d: 'M24 19 L24 29 M19 24 L29 24', stroke: '#fef9c3', 'stroke-width': 2.2, 'stroke-linecap': 'round' } },
    ],
  },
  {
    id: 'lucky_compass',
    name: '星运罗盘',
    tagline: '稀有与传说率飙升',
    desc: '选牌池永久获得 +25% 幸运加权，高阶稀有与传说符文频频现身。',
    accent: '#38bdf8',
    glyph: [
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 15, fill: '#0f172a', stroke: '#38bdf8', 'stroke-width': 2.4 } },
      { tag: 'polygon', attrs: { points: '24,11 28,24 24,37 20,24', fill: '#e2a84b' } },
      { tag: 'polygon', attrs: { points: '24,11 28,24 20,24', fill: '#f43f5e' } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 2.5, fill: '#e0f2fe' } },
    ],
  },
  {
    id: 'master_pickaxe',
    name: '双刃矿镐',
    tagline: '采矿收益翻倍',
    desc: '【矿工】敲碎【星矿】与【晶脉】时的爆破金币翻倍（+30 / +50）！',
    accent: '#fb923c',
    glyph: [
      { tag: 'path', attrs: { d: 'M13 36 L34 15', stroke: '#b87d24', 'stroke-width': 4, 'stroke-linecap': 'round' } },
      { tag: 'path', attrs: { d: 'M16 11 C25 7 35 12 39 22 L33 24 C30 18 24 15 17 16 Z', fill: '#38bdf8', stroke: '#e0f2fe', 'stroke-width': 1.6 } },
      { tag: 'circle', attrs: { cx: 34, cy: 15, r: 3, fill: '#fae09e' } },
    ],
  },
  {
    id: 'compound_ledger',
    name: '复利账簿',
    tagline: '交租后结余 +25% 利息',
    desc: '每次成功支付租金后，剩余金币立即获得 +25% 复利利息（至少 +5）。',
    accent: '#2dd4bf',
    glyph: [
      { tag: 'rect', attrs: { x: 11, y: 9, width: 26, height: 30, rx: 3, fill: '#134e4a', stroke: '#2dd4bf', 'stroke-width': 2.2 } },
      { tag: 'path', attrs: { d: 'M17 31 L22 25 L26 28 L33 17', fill: 'none', stroke: '#fae09e', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } },
      { tag: 'circle', attrs: { cx: 33, cy: 17, r: 2.3, fill: '#fef08a' } },
    ],
  },
  {
    id: 'free_reroll_gear',
    name: '发条重掷轮',
    tagline: '每轮首次刷新免费',
    desc: '每次选牌阶段的首次【刷新选牌】完全免费（常规需 3 金币）。',
    accent: '#e2a84b',
    glyph: [
      { tag: 'path', attrs: { d: 'M34 17 A12 12 0 1 0 36 27', fill: 'none', stroke: '#e2a84b', 'stroke-width': 3.2, 'stroke-linecap': 'round' } },
      { tag: 'polygon', attrs: { points: '35,10 38,20 28,18', fill: '#fae09e' } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 4.5, fill: '#38bdf8' } },
    ],
  },
  {
    id: 'resonance_coil',
    name: '共鸣增幅圈',
    tagline: '高频联携额外赏金',
    desc: '单次旋转触发 ≥ 3 次联携时额外 +12 金币；触发 ≥ 6 次再额外 +15 金币！',
    accent: '#38bdf8',
    glyph: [
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 15, fill: 'none', stroke: '#38bdf8', 'stroke-width': 2.2, 'stroke-dasharray': '5 3' } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 9.5, fill: 'none', stroke: '#e2a84b', 'stroke-width': 2.6 } },
      { tag: 'circle', attrs: { cx: 24, cy: 24, r: 4, fill: '#2dd4bf' } },
    ],
  },
  {
    id: 'cat_bell',
    name: '金铃铛',
    tagline: '所有永久成长额外 +1',
    desc: '黑猫、深潜者、复利保险箱、锻砧强化、涅槃金羽的每次永久成长数值额外 +1！',
    accent: '#f5c96b',
    glyph: [
      { tag: 'circle', attrs: { cx: 24, cy: 25, r: 12, fill: '#e2a84b', stroke: '#fef08a', 'stroke-width': 2 } },
      { tag: 'path', attrs: { d: 'M14 27 L34 27', stroke: '#7c5112', 'stroke-width': 2.4 } },
      { tag: 'circle', attrs: { cx: 24, cy: 31, r: 2.5, fill: '#0b0f17' } },
      { tag: 'circle', attrs: { cx: 24, cy: 11, r: 3, fill: 'none', stroke: '#fae09e', 'stroke-width': 2 } },
    ],
  },
  {
    id: 'royal_vault_key',
    name: '皇家副匙',
    tagline: '宝箱额外 +20 且赠移除券',
    desc: '立即获赠 1 个【秘宝箱】和 1 把【金钥匙】；开启秘宝箱额外 +20 金币并附赠 +1 移除券！',
    accent: '#f43f5e',
    glyph: [
      { tag: 'circle', attrs: { cx: 18, cy: 19, r: 7, fill: '#be123c', stroke: '#fae09e', 'stroke-width': 2.2 } },
      { tag: 'path', attrs: { d: 'M24 24 L37 37 M32 32 L37 27', stroke: '#fae09e', 'stroke-width': 3.2, 'stroke-linecap': 'round' } },
      { tag: 'polygon', attrs: { points: '18,15 21,19 18,23 15,19', fill: '#fef08a' } },
    ],
  },
  {
    id: 'solar_capacitor',
    name: '聚光电容',
    tagline: '烈阳/星核基础 +4',
    desc: '【烈阳】与【星核反应堆】基础收益额外 +4，且每次选牌保底至少出现 1 枚精良以上符文！',
    accent: '#fb923c',
    glyph: [
      { tag: 'rect', attrs: { x: 13, y: 12, width: 22, height: 24, rx: 4, fill: '#1e293b', stroke: '#fb923c', 'stroke-width': 2.2 } },
      { tag: 'path', attrs: { d: 'M25 16 L19 25 L24 25 L23 32 L29 23 L24 23 Z', fill: '#fae09e' } },
      { tag: 'rect', attrs: { x: 19, y: 8, width: 10, height: 4, rx: 1, fill: '#38bdf8' } },
    ],
  },
]);

export const RELICS = Object.freeze(
  Object.fromEntries(RELIC_LIST.map((r) => [r.id, r]))
);

/**
 * Curated Synergy Archetypes shown in the Codex & Rules modal.
 */
export const COMBO_GUIDES = Object.freeze([
  {
    title: '采矿宝石爆破流',
    accent: '#38bdf8',
    symbols: ['miner', 'ore', 'crystal_vein', 'gem', 'ruby'],
    tip: '矿工敲碎星矿/晶脉瞬间爆大钱并产宝石，再由烈阳 ×2 与宝石共振滚起雪球。',
  },
  {
    title: '复利永久成长流',
    accent: '#2dd4bf',
    symbols: ['cat', 'milk', 'diver', 'pearl', 'safe', 'phoenix'],
    tip: '喂养黑猫/深潜者与复利保险箱叠加永久基础值，搭配金铃铛遗物后期单格破百！',
  },
  {
    title: '工业齿轮电磁流',
    accent: '#e2a84b',
    symbols: ['gear', 'anvil', 'magnet', 'coin'],
    tip: '锻砧给相邻齿轮与矿工永久 +2，齿轮互相咬合 +3，电磁铁再把所有金属收益 ×2！',
  },
  {
    title: '烈阳蜂花倍率流',
    accent: '#fb923c',
    symbols: ['sun', 'bee', 'flower', 'prism_core'],
    tip: '金蜂与星花双向 ×2，叠上烈阳与星核反应堆十字全格 ×2，轻松打出 8×～32× 超级连击！',
  },
  {
    title: '宝箱精简瘦身流',
    accent: '#f43f5e',
    symbols: ['key', 'chest', 'bomb', 'clover', 'crown'],
    tip: '用定向炸弹与移除券清除低价值杂项，保持牌库精干（≤20 张），让王冠与高阶核每轮必落盘！',
  },
]);
