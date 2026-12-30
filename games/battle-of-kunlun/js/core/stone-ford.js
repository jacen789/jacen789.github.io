import { WORLD_H, WORLD_W } from './constants.js';
import { clamp } from './math.js';

// In local ground units the slope descends towards the deeper channel.
// Each survey row is [distance downhill, left edge, right edge]. The
// artist's mesh and both camera orientations use these same stations.
export const FORD = Object.freeze({ x: 509, y: 438 });
export const SECTIONS = Object.freeze([
  [-106, -7, 14], [-86, -35, 32], [-62, -43, 41], [-26, -39, 38],
  [-9, -49, 39], [35, -45, 44], [65, -30, 36], [89, -27, 41], [113, -4, 18],
].map(Object.freeze));
const crest = SECTIONS[0][0], foot = SECTIONS[SECTIONS.length - 1][0];
const epsilon = 1e-7;
// Two existing survey cuts bound the weak joint. Carry only the centre
// through the network. Both banks use the same geometry under a half turn.
export const JOINT = Object.freeze({ start: SECTIONS[3][0], end: SECTIONS[5][0] });
export function hasNotch(zones, side) {
  return zones?.some(z => z.artId === 'notch' && z.life > 0 && (z.x < WORLD_W / 2) === (side > 0)) || false;
}

export function fordJoint(x, y) {
  const side = x < WORLD_W / 2 ? 1 : -1;
  const centre = fordPoint(0, 0, side);
  const along = side * (-.6 * (x - centre.x) + .8 * (y - centre.y));
  return along > JOINT.start + epsilon && along < JOINT.end - epsilon &&
    Math.hypot(x - centre.x, y - centre.y) < 62 ? centre : null;
}

export function fordPoint(s, t, side = 1) {
  const x = FORD.x - .6 * s + .8 * t;
  const y = FORD.y + .8 * s + .6 * t;
  return side > 0 ? { x, y } : { x: WORLD_W - x, y: WORLD_H - y };
}

export function fordTip(sky) {
  if (!sky) return crest;
  return foot - (foot - crest) * clamp((sky.level - .08) / .82, 0, 1);
}

function edge(a, b, s, column) {
  return a[column] + (b[column] - a[column]) * (s - a[0]) / (b[0] - a[0]);
}

export function aboveWater(sky, x, y, zones) {
  if (!sky || sky.level >= .9) return false;
  const turn = x > WORLD_W / 2;
  const dx = (turn ? WORLD_W - x : x) - FORD.x;
  if (Math.abs(dx) > 126) return false;
  const dy = (turn ? WORLD_H - y : y) - FORD.y;
  if (Math.abs(dy) > 126) return false;
  const s = -.6 * dx + .8 * dy;
  if (s < crest - epsilon || s > fordTip(sky) + epsilon) return false;
  if (s > JOINT.start + epsilon && s < JOINT.end - epsilon && hasNotch(zones, turn ? -1 : 1)) return false;
  const t = .8 * dx + .6 * dy;
  for (let i = 1; i < SECTIONS.length; i++) {
    const a = SECTIONS[i - 1], b = SECTIONS[i];
    if (s <= b[0] + epsilon) {
      return t >= edge(a, b, s, 1) - epsilon && t <= edge(a, b, s, 2) + epsilon;
    }
  }
  return false;
}

// Visit the exposed cross-sections, cutting the lowest at the current depth.
// The renderer also uses the last one for a short breaking wave at the edge.
export function fordOutline(sky, side, from = crest, to = foot) {
  const end = Math.min(fordTip(sky), to);
  if (end <= from) return [];
  const left = [], right = [];
  for (let i = 0; i < SECTIONS.length; i++) {
    const a = SECTIONS[Math.max(0, i - 1)], b = SECTIONS[i];
    if (b[0] < from) continue;
    const s = Math.min(end, b[0]);
    left.push(fordPoint(s, s === b[0] ? b[1] : edge(a, b, s, 1), side));
    right.push(fordPoint(s, s === b[0] ? b[2] : edge(a, b, s, 2), side));
    if (s === end) break;
  }
  return left.concat(right.reverse());
}

export function exposedPieces(world, side) {
  if (!hasNotch(world.zones, side)) return [fordOutline(world.weather, side)];
  return [fordOutline(world.weather, side, crest, JOINT.start),
    fordOutline(world.weather, side, JOINT.end, foot)];
}

// A six-unit path sample can miss a corner. Clip to each convex strip
// and check its centre as well: a spell may have put water over the rock.
export function cutsFord(world, from, to, wet) {
  const tip = fordTip(world.weather);
  if (tip <= crest) return false;
  for (const side of [1, -1]) {
    const cx = side > 0 ? FORD.x : WORLD_W - FORD.x;
    if (Math.min(from.x, to.x) > cx + 126 || Math.max(from.x, to.x) < cx - 126) continue;
    const cy = side > 0 ? FORD.y : WORLD_H - FORD.y;
    if (Math.min(from.y, to.y) > cy + 126 || Math.max(from.y, to.y) < cy - 126) continue;
    const ax = side * (from.x - cx), ay = side * (from.y - cy);
    const split = hasNotch(world.zones, side);
    const bx = side * (to.x - cx), by = side * (to.y - cy);
    const s = -.6 * ax + .8 * ay, t = .8 * ax + .6 * ay;
    const u = -.6 * bx + .8 * by, v = .8 * bx + .6 * by;
    let low, high;
    // Portion of the line whose signed distance to this edge is nonnegative.
    const clip = (p, q) => {
      if (p < -epsilon && q < -epsilon) return false;
      if (p < -epsilon) low = Math.max(low, p / (p - q));
      if (q < -epsilon) high = Math.min(high, p / (p - q));
      return low <= high + epsilon;
    };
    for (let i = 1; i < SECTIONS.length; i++) {
      const a = SECTIONS[i - 1], b = SECTIONS[i];
      if (a[0] >= tip) break;
      if (split && a[0] >= JOINT.start && b[0] <= JOINT.end) continue;
      low = 0;
      high = 1;
      const end = Math.min(b[0], tip);
      if (!clip(s - a[0], u - a[0]) || !clip(end - s, end - u) ||
          !clip(t - edge(a, b, s, 1), v - edge(a, b, u, 1)) ||
          !clip(edge(a, b, s, 2) - t, edge(a, b, u, 2) - v)) continue;
      const f = (low + high) / 2;
      if (!wet(world, { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f })) return true;
    }
  }
  return false;
}
