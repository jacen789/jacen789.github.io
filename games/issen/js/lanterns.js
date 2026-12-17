import { segmentCircleHit } from './math.js';
import { hashStringSeed, mulberry32 } from './constants.js';

// The first point is the traveller. Each remaining point is a lamp.
// A turn always lights at least one new lamp, so no position is a dead end.
export const COURTS = [
  { name: '初灯', points: [[0, 3], [2, 2], [4, 1], [6, 0]] },
  { name: '雁归', points: [[0, 4], [1, 3], [2, 2], [3, 1], [4, 2], [5, 3], [6, 4]] },
  { name: '回廊', points: [[0, 4], [0, 2], [0, 0], [2, 0], [4, 0], [6, 0], [6, 2], [6, 4], [3, 2]] },
  { name: '双影', points: [[0, 2], [2, 2], [4, 2], [6, 2], [2, 0], [3, 3], [0, 4]], pair: [1, 4] },
  { name: '渡桥', points: [[1, 4], [1, 2], [1, 0], [3, 1], [5, 2], [5, 4], [3, 4], [0, 1], [3, 2]], pair: [6, 7] },
  { name: '听雨', points: [[0, 0], [1, 1], [3, 3], [4, 4], [5, 2], [6, 0], [3, 0], [1, 3], [0, 4], [3, 2]], pair: [2, 7] },
  { name: '花开', points: [[0, 2], [2, 2], [3, 2], [2, 1], [1, 3], [4, 2], [6, 2], [6, 0], [6, 4]], bloom: 1 },
  { name: '落梅', points: [[0, 4], [1, 3], [2, 2], [3, 1], [4, 0], [6, 2], [4, 2], [3, 3], [2, 4], [5, 3], [5, 1]], bloom: 6, pair: [2, 5] },
  { name: '满月', points: [[3, 4], [1, 4], [0, 2], [1, 0], [3, 0], [5, 0], [6, 2], [5, 4], [3, 2], [2, 2], [3, 1], [4, 2], [3, 3]], bloom: 8, pair: [1, 5] },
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

// Pair positions around the centre to form a constellation. Only publish a
// layout after the same solver used for hints has played it to completion.
export function dailyCourt(date) {
  const random = mulberry32(hashStringSeed('lanterns:' + date));
  const pick = list => list.splice(Math.floor(random() * list.length), 1)[0];
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (let attempt = 0; attempt < 12; attempt++) {
    const slots = Array.from({ length: 17 }, (_, i) => [i % 7, Math.floor(i / 7)]);
    const points = [];
    for (let n = 0; n < 5; n++) {
      const [x, y] = pick(slots);
      const pair = [[x, y], [6 - x, 4 - y]];
      points.push(...(random() < .5 ? pair : pair.reverse()));
    }
    points.push([3, 2]);
    const court = { name: '今日一庭', points, date };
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
  return { ...COURTS[7], name: '今日一庭', date };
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
