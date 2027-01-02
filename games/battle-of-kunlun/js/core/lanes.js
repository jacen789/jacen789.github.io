import { ARENA_FOUNTAINS, HEAD_R, LANES, LANE_HALF_LIMIT, LANE_PATHS, TEAM_RED, middleHalfWidth } from './constants.js';
import { clamp } from './math.js';

// The serial already follows a soldier through a reconnect and a replay.
// Its upper bit names the winged file, leaving 1,820 distinct three-lane
// waves before wrap. No position, team, or attack can change the species.
export const WINGED_FILE = 1 << 15;
export const isWingfish = unit => !!(unit.serial & WINGED_FILE);
export const isShellGuard = unit => !unit.ranged && !isWingfish(unit);
export const FISH_WAKE = Object.freeze({ id: 'wingwash', field: 'flood', radius: 88, duration: 3.2, limit: LANES.length * 2 });

export const MARCH_SPEED = 148;
export const FINAL_MARCH = 7 * 60;

// Only travel time changes. Use the same simulation clock on the road
// and in the battle log, including after a pause or a reconnection.
export function openRoadSpeed(time = 0) {
  const progress = clamp((time - FINAL_MARCH) / 60, 0, 1);
  return 212 + 44 * progress;
}

// Only an unopposed march benefits. The old high gate on a different
// road, a missing HP report or a weak tree cannot open this route.
export function canMarchFast(world, team, lane) {
  if (!world.overdrivePhaseActive) return false;
  let fallen = 0;
  for (const gate of world.structures || []) {
    if (gate.kind !== 'turret' || gate.team === team || gate.lane !== lane) continue;
    if (!gate.destroyed) return false;
    fallen++;
  }
  return fallen === 3;
}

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
  return edges.map((edge, i) => {
    const start = normals[i], end = normals[i + 1];
    const tangent = n => n.x * edge.dx + n.y * edge.dy;
    return { ...edge, start, end, entry: tangent(start), exit: tangent(end) };
  });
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
  let i = 0;
  while (i < edges.length - 1 && distance > edges[i].b.distance) i++;
  const seg = edges[i];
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

// Reverse lanePoint's mitred offset. At an outside corner the nearest
// centreline point is the vertex, even for a foot still on the paving.
// Measure between the same two cross sections as the marching files.
export function onLane(lane, point, pad = 0) {
  const limit = LANE_HALF_LIMIT[lane] + 1e-8;
  for (const seg of paths[lane]) {
    const x = point.x - seg.a.x, y = point.y - seg.a.y;
    const across = y * seg.dx - x * seg.dy;
    const edge = Math.abs(across) - pad;
    if (edge > limit) continue;
    const d = x * seg.dx + y * seg.dy - seg.entry * across;
    const run = seg.length + (seg.exit - seg.entry) * across;
    if (d < -1e-8 || d > run + 1e-8 || run <= 0) continue;
    if (lane !== 'mid') return true;
    const along = seg.length * d / run;
    if (edge <= middleHalfWidth(seg.a.x + along * seg.dx, seg.a.y + along * seg.dy) + 1e-8) return true;
  }
  return false;
}

// A foot touching the curb is on the road. Opening the adjacent
// mountain does not give an attacker a new firing platform.
export function onTowerRoad(target, origin) {
  const lane = (target.worldActor ?? target).lane;
  return !!(origin && paths[lane] && onLane(lane, origin.worldActor ?? origin, HEAD_R));
}

// Follow both approaches around the actual bends to find the two
// firing arcs. Hosts and rotated views use the same world coordinates.
const entrances = new WeakMap();
export function towerRoadArcs(tower) {
  const s = tower.worldActor ?? tower;
  if (!paths[s.lane]) return [];
  let arcs = entrances.get(s);
  if (!arcs) {
    const center = laneProjection(s, s.lane, s.team).along;
    const r = s.attackRange;
    function curb(axis, sign) {
      let lo = 0, hi = Math.PI / 2;
      // Resolve the narrow sliver where a foot touches both edges.
      for (let i = 0; i < 22; i++) {
        const mid = (lo + hi) / 2;
        const a = axis + mid * sign;
        if (onTowerRoad(s, { x: s.x + r * Math.cos(a), y: s.y + r * Math.sin(a) })) lo = mid;
        else hi = mid;
      }
      return axis + lo * sign;
    }
    arcs = [-1, 1].map(side => {
      const p = lanePoint(s.lane, s.team, center + r * side);
      const axis = Math.atan2(p.y - s.y, p.x - s.x);
      return [curb(axis, -1), curb(axis, 1)];
    });
    entrances.set(s, arcs);
  }
  return arcs;
}

// The centre of the feet, not the edge of a projectile or the size of
// the tower roof, must be somewhere that the tower itself can reach.
export function inTowerRing(tower, point) {
  if (!point) return false;
  const dx = point.x - tower.x, dy = point.y - tower.y;
  return dx * dx + dy * dy <= tower.attackRange ** 2 + 1e-8;
}

export function canSiegeFrom(target, origin, skillId) {
  return target.kind !== 'turret' || skillId === 'sniper' ||
    (inTowerRing(target, origin) && onTowerRoad(target, origin));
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
