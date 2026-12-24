import { ARENA_FOUNTAINS, LANES, LANE_PATHS, TEAM_RED } from './constants.js';
import { clamp } from './math.js';

// The normal of a corner bisects the turn. Interpolating these offsets
// keeps the two files on continuous paths through a bend.
function segments(path) {
  const edges = path.slice(1).map((b, i) => {
    const a = path[i];
    const length = b.distance - a.distance;
    return { a, b, length, dx: (b.x - a.x) / length, dy: (b.y - a.y) / length };
  });
  const normals = path.map((_, i) => {
    const a = edges[Math.max(0, i - 1)], b = edges[Math.min(i, edges.length - 1)];
    const divisor = 1 + a.dx * b.dx + a.dy * b.dy;
    return { x: -(a.dy + b.dy) / divisor, y: (a.dx + b.dx) / divisor };
  });
  return edges.map((edge, i) => ({ ...edge, start: normals[i], end: normals[i + 1] }));
}
const paths = Object.fromEntries(LANES.map(id => [id, segments(LANE_PATHS[id])]));

export function laneLength(lane) {
  const path = LANE_PATHS[lane];
  return path[path.length - 1].distance;
}

// Progress is always measured from the moving team's jade.
export function lanePoint(lane, team, along, across = 0) {
  const distance = clamp(team === TEAM_RED ? laneLength(lane) - along : along, 0, laneLength(lane));
  const edges = paths[lane];
  const seg = edges.find(e => distance <= e.b.distance) || edges[edges.length - 1];
  const offset = team === TEAM_RED ? -across : across;
  const d = distance - seg.a.distance;
  const t = d / seg.length;
  return {
    x: seg.a.x + d * seg.dx + offset * (seg.start.x + t * (seg.end.x - seg.start.x)),
    y: seg.a.y + d * seg.dy + offset * (seg.start.y + t * (seg.end.y - seg.start.y)),
  };
}

export function laneProjection(point, lane, team) {
  let offsetSq = Infinity, distance = 0;
  for (const seg of paths[lane]) {
    const x = point.x - seg.a.x, y = point.y - seg.a.y;
    const d = clamp(x * seg.dx + y * seg.dy, 0, seg.length);
    const gap = (x - seg.dx * d) ** 2 + (y - seg.dy * d) ** 2;
    if (gap < offsetSq) {
      offsetSq = gap;
      distance = seg.a.distance + d;
    }
  }
  return { along: team === TEAM_RED ? laneLength(lane) - distance : distance, offsetSq };
}

export function closestLane(unit) {
  const point = unit.worldActor ?? unit;
  const spring = ARENA_FOUNTAINS[point.team];
  if (spring && Math.hypot(point.x - spring.x, point.y - spring.y) <= spring.r + 28) return 'mid';
  let best = 'mid', nearest = Infinity;
  for (const lane of LANES) {
    const { offsetSq } = laneProjection(point, lane, point.team);
    if (offsetSq < nearest) {
      nearest = offsetSq;
      best = lane;
    }
  }
  return best;
}

// The next bend must be reached before aiming at a tower across a wall.
// Returning the original object near the tower preserves its hit radius.
export function laneWaypoint(unit, target) {
  const { lane } = target;
  if (!lane || lane === 'mid') return target;
  const start = laneProjection(unit, lane, unit.team);
  const finish = laneProjection(target, lane, unit.team);
  if (Math.abs(finish.along - start.along) < 420) return target;
  return lanePoint(lane, unit.team, start.along + Math.sign(finish.along - start.along) * 300);
}
