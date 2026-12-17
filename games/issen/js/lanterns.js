import { segmentCircleHit } from './math.js';
import { hashStringSeed, mulberry32 } from './constants.js';

// The first point is the traveller. Each remaining point is a lamp.
// A turn always lights at least one new lamp, so no position is a dead end.
export const COURTS = [
  {
    name: '初灯',
    mood: 'mist',
    verse: '暮色初合，点亮石阶尽头那一盏，沿途都会醒来。',
    clearVerse: '一笔长明，夜路从此有了温度。',
    points: [[0, 3], [2, 2], [4, 1], [6, 0]],
  },
  {
    name: '雁归',
    mood: 'leaves',
    verse: '秋雁人字南飞，两笔折转便可收尽星河。',
    clearVerse: '雁影落檐，满阶皆是暖光。',
    points: [[0, 4], [1, 3], [2, 2], [3, 1], [4, 2], [5, 3], [6, 4]],
  },
  {
    name: '回廊',
    mood: 'mist',
    verse: '沿着长廊慢步绕行，记得留一束光给庭心。',
    clearVerse: '四壁生辉，连风都放轻了脚步。',
    points: [[0, 4], [0, 2], [0, 0], [2, 0], [4, 0], [6, 0], [6, 2], [6, 4], [3, 2]],
  },
  {
    name: '双影',
    mood: 'firefly',
    verse: '蓝线牵着两盏同心灯，触亮其一，远方遥相呼应。',
    clearVerse: '隔水相望，一灯明而双影暖。',
    points: [[0, 2], [2, 2], [4, 2], [6, 2], [2, 0], [3, 3], [0, 4]],
    pair: [1, 4],
  },
  {
    name: '渡桥',
    mood: 'mist',
    verse: '踏过灯桥，借蓝丝把岸边那盏孤灯一并唤亮。',
    clearVerse: '桥头水色温柔，照见旧时月明。',
    points: [[1, 4], [1, 2], [1, 0], [3, 1], [5, 2], [5, 4], [3, 4], [0, 1], [3, 2]],
    pair: [6, 7],
  },
  {
    name: '听雨',
    mood: 'rain',
    verse: '细雨叩石板，不必着急，顺着灯影斜穿过去。',
    clearVerse: '雨声滴答，檐下灯火正好温茶。',
    points: [[0, 0], [1, 1], [3, 3], [4, 4], [5, 2], [6, 0], [3, 0], [1, 3], [0, 4], [3, 2]],
    pair: [2, 7],
  },
  {
    name: '花开',
    mood: 'sakura',
    verse: '穿过金色花灯，金圈里的邻灯会如花瓣般一齐绽放。',
    clearVerse: '忽如一夜灯花发，照彻深庭。',
    points: [[0, 2], [2, 2], [3, 2], [2, 1], [1, 3], [4, 2], [6, 2], [6, 0], [6, 4]],
    bloom: 1,
  },
  {
    name: '落梅',
    mood: 'plum',
    verse: '先借双灯传信，再拂过花灯，漫庭冷梅便暖了。',
    clearVerse: '疏影横斜，暗香浮动在灯晕里。',
    points: [[0, 4], [1, 3], [2, 2], [3, 1], [4, 0], [6, 2], [4, 2], [3, 3], [2, 4], [5, 3], [5, 1]],
    bloom: 6,
    pair: [2, 5],
  },
  {
    name: '满月',
    mood: 'moon',
    verse: '最后一庭。将零星灯火串成一轮圆满的月。',
    clearVerse: '九庭灯火连成河，原是归人点灯来。',
    points: [[3, 4], [1, 4], [0, 2], [1, 0], [3, 0], [5, 0], [6, 2], [5, 4], [3, 2], [2, 2], [3, 1], [4, 2], [3, 3]],
    bloom: 8,
    pair: [1, 5],
  },
];

// Bonus twelve-court seasonal chapter sharing the exact same calm rules.
export const SEASON_COURTS = [
  {
    name: '春樱 · 折枝',
    season: '春',
    mood: 'sakura',
    verse: '新枝斜出粉墙，顺势轻点，落英随行。',
    clearVerse: '风卷残瓣，满庭都是春意。',
    points: [[0, 2], [2, 1], [4, 0], [2, 3], [4, 4], [6, 2], [3, 2]],
    pair: [2, 4],
  },
  {
    name: '春樱 · 纸鸢',
    season: '春',
    mood: 'sakura',
    verse: '一线风筝扶摇，先点亮花心，四隅自明。',
    clearVerse: '微风正好，把心事托给明灯。',
    points: [[3, 4], [3, 3], [3, 2], [2, 2], [4, 2], [3, 1], [3, 0], [1, 0], [5, 0]],
    bloom: 2,
  },
  {
    name: '春樱 · 曲水',
    season: '春',
    mood: 'sakura',
    verse: '灯随流觞拐弯，遥牵对岸的影子。',
    clearVerse: '一盏浮光，流过整个春天。',
    points: [[0, 4], [1, 3], [2, 2], [4, 2], [5, 1], [6, 0], [1, 1], [5, 3], [3, 0], [3, 4]],
    pair: [6, 7],
    bloom: 3,
  },
  {
    name: '夏萤 · 荷风',
    season: '夏',
    mood: 'firefly',
    verse: '莲叶田田，流萤在荷塘中央聚成灯火。',
    clearVerse: '晚风送荷香，萤火满池塘。',
    points: [[0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [3, 1], [3, 3], [6, 0], [6, 4]],
    bloom: 3,
  },
  {
    name: '夏萤 · 星桥',
    season: '夏',
    mood: 'firefly',
    verse: '银河横斜，双灯如鹊桥两端遥相照。',
    clearVerse: '仰首皆星子，低眉皆灯影。',
    points: [[0, 0], [2, 1], [4, 2], [6, 3], [6, 1], [4, 0], [2, 3], [0, 4], [3, 4]],
    pair: [3, 7],
  },
  {
    name: '夏萤 · 竹露',
    season: '夏',
    mood: 'firefly',
    verse: '穿过青竹两行，露珠映出金色微光。',
    clearVerse: '夜凉如水，竹影在灯下摇曳。',
    points: [[1, 4], [1, 2], [1, 0], [3, 0], [5, 0], [5, 2], [5, 4], [3, 2], [2, 2], [4, 2]],
    bloom: 7,
    pair: [2, 6],
  },
  {
    name: '秋枫 · 霜叶',
    season: '秋',
    mood: 'leaves',
    verse: '红枫叠影成菱，两三轻步便可扫尽秋色。',
    clearVerse: '霜叶红于春花，灯火暖于秋阳。',
    points: [[0, 2], [1, 1], [2, 0], [4, 0], [5, 1], [6, 2], [5, 3], [4, 4], [2, 4], [1, 3]],
    pair: [2, 7],
  },
  {
    name: '秋枫 · 归舟',
    season: '秋',
    mood: 'rain',
    verse: '暮雨泊舟，先点燃桅杆那盏花灯。',
    clearVerse: '灯火可亲，扁舟已入港湾。',
    points: [[0, 3], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [3, 2], [3, 1], [3, 0], [2, 1], [4, 1]],
    bloom: 7,
    pair: [1, 5],
  },
  {
    name: '秋枫 · 登高',
    season: '秋',
    mood: 'leaves',
    verse: '拾级而上，莫忘借蓝丝照亮山背。',
    clearVerse: '极目远眺，万家灯火渐次亮起。',
    points: [[0, 4], [2, 3], [4, 2], [6, 1], [4, 0], [2, 1], [0, 0], [5, 3], [3, 3], [4, 4]],
    bloom: 8,
    pair: [3, 6],
  },
  {
    name: '冬雪 · 围炉',
    season: '冬',
    mood: 'snow',
    verse: '初雪落檐，把院子里的灯聚成一个暖圆。',
    clearVerse: '绿蚁新醅酒，红泥小火炉。',
    points: [[0, 2], [2, 2], [3, 1], [4, 2], [3, 3], [3, 2], [6, 2], [2, 0], [4, 4]],
    bloom: 5,
    pair: [7, 8],
  },
  {
    name: '冬雪 · 孤松',
    season: '冬',
    mood: 'snow',
    verse: '雪压苍松成三叠，步步踏实，自有清辉。',
    clearVerse: '岁寒知松柏，雪夜见长明。',
    points: [[3, 4], [3, 3], [3, 2], [3, 1], [3, 0], [1, 3], [5, 3], [2, 2], [4, 2], [2, 1], [4, 1]],
    bloom: 2,
    pair: [5, 6],
  },
  {
    name: '冬雪 · 守岁',
    season: '冬',
    mood: 'snow',
    verse: '岁末最后一夜，让整座别院的灯火长明到天亮。',
    clearVerse: '四季轮回灯不灭，岁岁常欢愉。',
    points: [[0, 4], [0, 2], [0, 0], [3, 0], [6, 0], [6, 2], [6, 4], [3, 4], [3, 2], [2, 2], [4, 2], [3, 1]],
    bloom: 8,
    pair: [2, 6],
  },
];

const lampBit = i => 1 << (i - 1);
export const BLOOM_RADIUS = 1.51;

function lightAlongPath(court, from, to) {
  const { points, pair, bloom } = court;
  let mask = 0;
  for (let i = 1; i < points.length; i++) {
    if (segmentCircleHit(...points[from], ...points[to], ...points[i], .18)) mask |= lampBit(i);
  }
  if (bloom && (mask & lampBit(bloom))) {
    const [x, y] = points[bloom];
    for (let i = 1; i < points.length; i++) {
      if (Math.hypot(points[i][0] - x, points[i][1] - y) <= BLOOM_RADIUS) mask |= lampBit(i);
    }
  }
  if (pair && (mask & (lampBit(pair[0]) | lampBit(pair[1])))) mask |= lampBit(pair[0]) | lampBit(pair[1]);
  return mask;
}

/**
 * Choreograph exact per-lamp ignition timings (in ms) along a move so the renderer
 * ignites direct lamps as the spark passes, followed by bloom petals and twin sparks.
 */
export function describeMove(court, maskBefore, from, to) {
  const { points, pair, bloom } = court;
  const [ax, ay] = points[from];
  const [bx, by] = points[to];
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = Math.max(1e-6, dx * dx + dy * dy);
  const direct = [];
  const bloomed = [];
  const paired = [];
  const seen = new Set();

  for (let i = 1; i < points.length; i++) {
    if (maskBefore & lampBit(i)) continue;
    if (segmentCircleHit(ax, ay, bx, by, points[i][0], points[i][1], .18)) {
      const t = Math.max(0, Math.min(1, ((points[i][0] - ax) * dx + (points[i][1] - ay) * dy) / len2));
      const delayMs = Math.round(t * 210);
      direct.push({ id: i, t, delayMs, kind: 'direct' });
      seen.add(i);
    }
  }
  direct.sort((u, v) => u.t - v.t);

  const pathMask = lightAlongPath({ points }, from, to);
  let bloomTriggered = false;
  let bloomOrigin = null;
  let bloomAtMs = 0;
  if (bloom && (pathMask & lampBit(bloom))) {
    const [fx, fy] = points[bloom];
    const tBloom = Math.max(0, Math.min(1, ((fx - ax) * dx + (fy - ay) * dy) / len2));
    bloomAtMs = Math.round(tBloom * 210);
    for (let i = 1; i < points.length; i++) {
      if ((maskBefore & lampBit(i)) || seen.has(i)) continue;
      const dist = Math.hypot(points[i][0] - fx, points[i][1] - fy);
      if (dist <= BLOOM_RADIUS) {
        bloomTriggered = true;
        bloomOrigin = bloom;
        bloomed.push({ id: i, delayMs: bloomAtMs + 95 + Math.round((dist / BLOOM_RADIUS) * 110), kind: 'bloom' });
        seen.add(i);
      }
    }
    bloomed.sort((u, v) => u.delayMs - v.delayMs);
  }

  let pairArc = null;
  if (pair) {
    const [p0, p1] = pair;
    const hit0 = seen.has(p0) || Boolean(pathMask & lampBit(p0));
    const hit1 = seen.has(p1) || Boolean(pathMask & lampBit(p1));
    const allSoFar = (id) => seen.has(id) || Boolean(maskBefore & lampBit(id));
    if (hit0 && !allSoFar(p1)) {
      const src = direct.find(e => e.id === p0) || bloomed.find(e => e.id === p0);
      const startMs = (src?.delayMs ?? 160) + 40;
      paired.push({ id: p1, delayMs: startMs + 150, kind: 'pair' });
      pairArc = { from: p0, to: p1, startMs, durMs: 170 };
      seen.add(p1);
    } else if (hit1 && !allSoFar(p0)) {
      const src = direct.find(e => e.id === p1) || bloomed.find(e => e.id === p1);
      const startMs = (src?.delayMs ?? 160) + 40;
      paired.push({ id: p0, delayMs: startMs + 150, kind: 'pair' });
      pairArc = { from: p1, to: p0, startMs, durMs: 170 };
      seen.add(p0);
    }
  }

  const ordered = [...direct, ...bloomed, ...paired].sort((u, v) => u.delayMs - v.delayMs);
  return {
    direct,
    bloomed,
    paired,
    ordered,
    bloom: bloomTriggered ? { id: bloomOrigin, startMs: bloomAtMs } : null,
    pairArc,
  };
}

function count(mask) {
  let n = 0;
  for (; mask; mask &= mask - 1) n++;
  return n;
}

// Memoize the actual moves, not a scripted solution. Hints remain useful after
// any detour, with a preference for the largest chain among equally short routes.
const plans = new WeakMap();
function makePlan(court) {
  if (plans.has(court)) return plans.get(court);
  const links = court.points.map((_, a) => court.points.map((_, b) => lightAlongPath(court, a, b)));
  const done = (1 << (court.points.length - 1)) - 1;
  const memo = new Map();
  function solve(from, mask) {
    if (mask === done) return { steps: 0, next: null };
    const key = mask * court.points.length + from;
    if (memo.has(key)) return memo.get(key);
    let best = { steps: Infinity, next: null, gain: 0 };
    for (let i = 1; i < court.points.length; i++) {
      if (mask & lampBit(i)) continue;
      const after = mask | links[from][i];
      const steps = 1 + solve(i, after).steps;
      const gain = count(after ^ mask);
      if (steps < best.steps || (steps === best.steps && gain > best.gain)) best = { steps, next: i, gain };
    }
    memo.set(key, best);
    return best;
  }
  const plan = { links, solve, done, par: solve(0, 0).steps };
  plans.set(court, plan);
  return plan;
}

export const minimumSteps = court => makePlan(court).par;

const DAILY_MOODS = ['mist', 'sakura', 'firefly', 'leaves', 'rain', 'snow', 'moon'];
const DAILY_VERSES = [
  '今日夜色正好，且点一庭灯火。',
  '忙了一整天，在这里慢慢走几步。',
  '星月不催人，每盏灯都在等你。',
  '顺着心意落指，走偏了退一步便是。',
  '一庭灯阵一日新，祝你今夜安宁。',
];

// Pair positions around the centre to form a constellation. Only publish a
// layout after the same solver used for hints has played it to completion.
export function dailyCourt(date) {
  const seed = hashStringSeed('lanterns:' + date);
  const random = mulberry32(seed);
  const pick = list => list.splice(Math.floor(random() * list.length), 1)[0];
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const mood = DAILY_MOODS[seed % DAILY_MOODS.length];
  const verse = DAILY_VERSES[seed % DAILY_VERSES.length];
  const clearVerse = '今夜灯火已满，愿你好梦。';
  for (let attempt = 0; attempt < 12; attempt++) {
    const slots = Array.from({ length: 17 }, (_, i) => [i % 7, Math.floor(i / 7)]);
    const points = [];
    for (let n = 0; n < 5; n++) {
      const [x, y] = pick(slots);
      const pair = [[x, y], [6 - x, 4 - y]];
      points.push(...(random() < .5 ? pair : pair.reverse()));
    }
    points.push([3, 2]);
    const court = { name: '今日一庭', points, date, mood, verse, clearVerse };
    const ids = points.map((_, i) => i).slice(1);
    if (random() < .7) {
      const choices = ids.filter(i => {
        const neighbours = ids.filter(j => i !== j && distance(points[i], points[j]) <= BLOOM_RADIUS);
        return neighbours.length >= 2 && neighbours.length <= 4;
      });
      if (choices.length) court.bloom = pick(choices);
    }
    if (!court.bloom || random() < .5) {
      const choices = ids.filter(i => i !== court.bloom);
      const a = pick(choices);
      const far = choices.filter(b => distance(points[a], points[b]) >= 3);
      if (far.length) court.pair = [a, pick(far)];
    }
    const plan = makePlan(court);
    if (plan.par >= 3 && plan.par <= 5 && plan.solve(0, 0).gain >= 2) return court;
  }
  // A bounded fallback keeps startup fast even on older devices.
  return { ...COURTS[7], name: '今日一庭', date, mood, verse, clearVerse };
}

export class LanternJourney {
  constructor(saved = {}, courts = COURTS) {
    this.courts = courts;
    this.routes = courts.map(() => []);
    this.best = courts.map(() => 0);
    for (const [i, court] of courts.entries()) {
      const route = saved?.routes?.[i];
      if (!Array.isArray(route) || !route.length || route.length >= court.points.length || !this.open(i)) break;
      for (const target of route) if (!this.light(target)) break;
      if (!this.solved) break;
    }
    this.open(0);
    if (this.open(saved?.index) && Array.isArray(saved?.path)) {
      for (const id of saved.path) if (!this.light(id)) break;
    }
  }

  open(index) {
    if (!Number.isInteger(index) || !this.courts[index] || (index > 0 && !this.best[index - 1])) return false;
    this.index = index;
    this.court = this.courts[index];
    this.plan = makePlan(this.court);
    this.path = [];
    this.masks = [0];
    return true;
  }

  get mask() { return this.masks.at(-1); }
  get source() { return this.path.at(-1) ?? 0; }
  get lit() { return count(this.mask); }
  get solved() { return this.mask === this.plan.done; }
  isLit(id) { return id > 0 && Boolean(this.mask & lampBit(id)); }
  hint() { return this.plan.solve(this.source, this.mask).next; }

  preview(id) {
    if (!Number.isInteger(id) || id < 1 || id >= this.court.points.length || this.isLit(id)) return [];
    const added = this.plan.links[this.source][id] & ~this.mask;
    const ids = [];
    for (let i = 1; i < this.court.points.length; i++) if (added & lampBit(i)) ids.push(i);
    return ids;
  }

  light(id) {
    if (!this.preview(id).length) return false;
    this.masks.push(this.mask | this.plan.links[this.source][id]);
    this.path.push(id);
    if (this.solved && (!this.best[this.index] || this.path.length <= this.best[this.index])) {
      this.best[this.index] = this.path.length;
      this.routes[this.index] = [...this.path];
    }
    return true;
  }

  undo() {
    if (!this.path.length) return false;
    this.path.pop();
    this.masks.pop();
    return true;
  }

  snapshot() {
    return { index: this.index, path: [...this.path], routes: this.routes.map(r => [...r]) };
  }
}
