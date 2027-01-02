import { RIVER_BRANCHES, RIVER_RACES, RIVER_STEPS, WORLD_W, groundHeight, riverWidth } from './config.js';
import { clamp } from './math.js';

// A pair of headwaters meet below the first ledges. Only the exposed
// bed is public. Neither the builder nor the dam positions travel with it.
export const FORD_LIP = RIVER_STEPS[0];

export function riverReach(x, y) {
  const along = (x + y - WORLD_W) * Math.SQRT1_2;
  return Math.abs(along) < FORD_LIP - 1e-6 ? 0 : along < 0 ? 1 : 2;
}

// The shallows retreat a little farther along the two banks. The
// renderer samples this same contour, so a visible spit really is land.
export function inletEdge(across) {
  return FORD_LIP - Math.min(44, across * across * .002) + 6 * Math.sin(across / 19) + 4 * Math.sin(across / 8);
}

export function exposedReach(banks, x, y) {
  if (!banks || banks === 3) return banks === 3;
  const sign = banks === 1 ? -Math.SQRT1_2 : Math.SQRT1_2;
  const along = (x + y - WORLD_W) * sign;
  if (along < FORD_LIP - 54 || along > FORD_LIP + 10) return along > FORD_LIP;
  return along >= inletEdge((y - x) * sign);
}

export function mirrorBanks(banks) {
  return ((banks & 1) << 1) | ((banks & 2) >> 1);
}

// Distance starts at the lair. A tributary cannot fill before its
// junction, and the unopened ridge never wets the road on its far side.
function survey(path, main) {
  const { points, radius } = path;
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  // Survey once, not for every footstep. A narrow throat concentrates
  // the current while the banks remain wet. Pace also drives the leaves.
  let travel = 0;
  const segments = points.slice(1).map((end, i) => {
    const a = points[i], length = end.distance - a.distance;
    const u = ((a.x + end.x + a.y + end.y) / 2 - WORLD_W) * Math.SQRT1_2;
    const pinch = main ? clamp((202 - riverWidth(u)) / 110, 0, 1) : 1 - radius / 80;
    const slope = Math.abs(groundHeight(a.x, a.y) - groundHeight(end.x, end.y)) / length;
    const drop = Math.min(1, slope * 4);
    const pace = .86 + .19 * pinch + .17 * drop;
    const width = radius * (1 - .25 * pinch - .09 * drop);
    const start = travel;
    travel += length / pace;
    return { x: a.x, y: a.y, from: a.distance, length, start, pace, width, drop,
      dx: (end.x - a.x) / length, dy: (end.y - a.y) / length };
  });
  return { ...path, main, segments, travel, length: points[points.length - 1].distance,
    x1: Math.min(...xs) - radius, x2: Math.max(...xs) + radius,
    y1: Math.min(...ys) - radius, y2: Math.max(...ys) + radius };
}

export const WATERCOURSES = [
  ...RIVER_BRANCHES.map(p => survey(p, false)),
  ...RIVER_RACES.map(p => survey(p, true)),
];

const fillDistance = WATERCOURSES[0].length;
export function flowingLength(course, sky, passes) {
  if (!(sky?.level > 0)) return 0;
  if (course.main) return course.length;
  const limit = course.bit && !(passes & course.bit) ? course.lip : course.length;
  return clamp(sky.level * fillDistance - course.offset, 0, limit);
}

// Signed against the surveyed banks. The trough falls still briefly
// as the rain stops. No client-side ticker starts or reverses a current.
export function flowStrength(sky) {
  if (!(sky?.level > 0)) return 0;
  const rain = sky.rain || 0;
  const pressure = clamp((rain - .25) * 4, -1, 1);
  return Math.min(1, sky.level * 2) * pressure * (pressure > 0 ? .68 + .32 * rain : 1);
}

// Nearest point on a wet centreline, including its rounded leading
// edge. The direction at a fork follows whichever exit we actually take.
// Only the lateral branches add wet ground. The central current
// runs inside the surveyed river, which already has its own shoreline.
function sample(sky, passes, x, y, dx, dy, ground) {
  if (!(sky?.level > 0)) return 0;
  let best = 0;
  for (let i = 0; i < WATERCOURSES.length; i++) {
    const c = WATERCOURSES[i];
    if (ground && c.main) break;
    if (x < c.x1 || x > c.x2 || y < c.y1 || y > c.y2) continue;
    const length = flowingLength(c, sky, passes);
    if (!length) continue;
    let nearest = c.radius * c.radius, dot = 0;
    for (let j = 0; j < c.segments.length; j++) {
      const s = c.segments[j];
      if (s.from >= length) break;
      const ax = x - s.x, ay = y - s.y;
      const d = clamp(ax * s.dx + ay * s.dy, 0, Math.min(length - s.from, s.length));
      const gap = (ax - d * s.dx) ** 2 + (ay - d * s.dy) ** 2;
      if (gap > nearest + 1e-8) continue;
      if (ground) return 1;
      // A half turn changes the rounding of an exact joint. Either
      // tangent is valid there, including on the reversed bank.
      const shoulder = Math.min(1, 1.5 * (1 - gap / (s.width * s.width)));
      const along = (s.dx * dx + s.dy * dy) * s.pace * Math.max(0, shoulder);
      dot = nearest - gap < 1e-8 ? Math.max(dot, along) : along;
      nearest = gap;
    }
    if (dot > best) best = dot;
  }
  return best;
}

export function inBranch(sky, passes, x, y) {
  return sample(sky, passes, x, y, 0, 0, true) > 0;
}

export function alongCurrent(sky, passes, x, y, dx, dy) {
  const flow = flowStrength(sky);
  return flow && (dx || dy) ? sample(sky, passes, x, y, dx * flow, dy * flow, false) : 0;
}
