import {
  ARENA_BASES,
  ARENA_OBSTACLES,
  ARENA_NEUTRAL_CAMPS,
  ARENA_PORTALS,
  RIDGE_TRAILS,
  ARENA_FOUNTAINS,
  BEAST_SPACING,
  HEAD_R,
  WORLD_H,
  WORLD_W,
} from './constants.js';
import {
  clamp,
  lineBlockedByWalls,
  normalizeAngle,
  pointToSegmentDistSq,
} from './math.js';
import { lanePoint } from './lanes.js';
import { MOUNTAIN_PASSES, acrossPass } from './mountain-passes.js';
import { holdsGround } from './valley.js';

// The static graph ends each leg at the next visible corner. Skirt the
// nearest intact tower on *this* leg, keeping the path valid after a fall.
export function bearingPastStructures(unit, waypoint, structures, target) {
  const angle = waypoint.angle;
  let turn = angle;
  let nearestSq = (waypoint.x - unit.x) ** 2 + (waypoint.y - unit.y) ** 2;
  for (const s of structures || []) {
    if (s.destroyed || s === target) continue;
    const dx = s.x - unit.x, dy = s.y - unit.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= nearestSq || d2 > 240 * 240) continue;
    const center = Math.atan2(dy, dx);
    const delta = normalizeAngle(angle - center);
    const tangent = Math.min(1, ((s.r || 36) + HEAD_R + 11) / Math.max(1, Math.sqrt(d2)));
    const offset = Math.asin(tangent);
    if (Math.abs(delta) >= offset) continue;
    // Two routes can exchange first place every step behind a building.
    // Break a close tie with the tangent already being followed.
    const across = Math.sin((unit.strideAngle ?? unit.angle) - center);
    const side = Math.abs(delta) < .46 && Math.abs(across) > .75 * tangent ? across : delta;
    turn = center + (side < 0 ? -offset : offset);
    nearestSq = d2;
  }
  return turn;
}

export function approachAngle(world, unit, target, rejoining = false) {
  const waypoint = findNavNextWaypoint(unit.x, unit.y, target.x, target.y,
    rejoining ? siegeObstacles(world, unit, target) : world.obstacles);
  return bearingPastStructures(unit, waypoint, world.structures, target);
}

// Only cross-lane travel treats enemy fire as an obstruction. Cache
// each side's graph until another building falls or a pass changes. Geometry never depends
// on a moving soldier or on the identity of the next locked target.
const ROUTE_PAD = HEAD_R + 6;
export const GATE_ROUTE_MARGIN = 9;
const siegeRoutes = new WeakMap();
function staticRings(world, team, attackingJade) {
  const structures = world.structures;
  let cache = siegeRoutes.get(structures);
  if (!cache) siegeRoutes.set(structures, cache = []);
  let count = 0;
  for (const t of structures) if (t.team !== team && !t.destroyed) count++;
  // A siege path must be allowed to end on the exposed jade. Keep
  // every surviving gun on other lanes in the graph, even far away.
  const slot = attackingJade ? team + 2 : team;
  const terrain = world.obstacles || ARENA_OBSTACLES;
  if (cache[slot]?.count === count && cache[slot].terrain === terrain) return cache[slot].walls;
  const walls = [...terrain];
  for (const t of structures) {
    // The graph adds the body radius again when sweeping each edge.
    if (attackingJade && t.kind === 'base') continue;
    if (t.team !== team && !t.destroyed) walls.push({ x: t.x, y: t.y, r: t.attackRange - ROUTE_PAD + GATE_ROUTE_MARGIN });
  }
  walls.push(ARENA_FOUNTAINS[1 - team]);
  cache[slot] = { walls, count, terrain };
  return walls;
}

// A stationary teammate can plug the entire pass between a wall and
// a tower. Share the extra graph until that footprint moves or a tower
// falls. Walking allies are handled by normal short-range avoidance.
const occupied = new WeakMap();
export function siegeObstacles(world, unit, target) {
  const goal = target.structObj ?? target;
  const attackingJade = goal.kind === 'base' && goal.team !== unit.team;
  let rings = staticRings(world, unit.team, attackingJade);
  for (const ally of world.mechs || []) {
    if (ally === unit || ally.team !== unit.team || ally.lastSpeed !== 0 || !holdsGround(ally)) continue;
    // A turn can hide the goal from an ally blocking our very first step.
    if ((ally.x - target.x) ** 2 + (ally.y - target.y) ** 2 > (BEAST_SPACING * 2.5) ** 2 &&
        (ally.x - unit.x) ** 2 + (ally.y - unit.y) ** 2 > (BEAST_SPACING * 2) ** 2) continue;
    const past = occupied.get(ally);
    if (past?.rings === rings && past.x === ally.x && past.y === ally.y) {
      rings = past.walls;
    } else {
      // Subtract the full sweep pad so two touching allies can part.
      const walls = [...rings, { x: ally.x, y: ally.y, r: BEAST_SPACING - ROUTE_PAD - .01 }];
      occupied.set(ally, { rings, x: ally.x, y: ally.y, walls });
      rings = walls;
    }
  }
  return rings;
}

const _singleObsScratch = [null];

const GRAPH_CACHE = new WeakMap();
const TACTICAL_ANCHORS = [
  [WORLD_W / 2, WORLD_H / 2],
  // Either side of the home fork is a useful last turn after the
  // mountain shortcut. A single central node misses the two shoulders.
  ...ARENA_BASES.flatMap(base => [-1, 1].map(side => {
    const p = lanePoint('mid', base.team, base.attackRange, side * BEAST_SPACING);
    return [p.x, p.y];
  })),
  ...ARENA_NEUTRAL_CAMPS.filter(p => p.kind !== 'heluo').map(p => [p.x, p.y]),
  ...ARENA_PORTALS.map(p => [p.x, p.y]),
  ...RIDGE_TRAILS.flatMap(path => path.slice(1, -1).map(p => [p.x, p.y])),
];

function isNodeClear(x, y, obstacles, minPad) {
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (!obs) continue;
    const rad = (obs.r || 32) + minPad;
    const d2 = Number.isFinite(obs.x1)
      ? pointToSegmentDistSq(x, y, obs.x1, obs.y1, obs.x2, obs.y2)
      : (x - obs.x) * (x - obs.x) + (y - obs.y) * (y - obs.y);
    if (d2 < rad * rad) return false;
  }
  return true;
}

function buildNavGraph(obstacles) {
  const obsList = Array.isArray(obstacles) ? obstacles : [];
  const candidates = [];
  const minClearPad = HEAD_R + 12;

  // An open throat has a turn at either end. Sampling wall ends alone
  // can miss both turns, making a clear passage look like a dead end.
  for (const cut of MOUNTAIN_PASSES) {
    if (obsList[cut.wall.id] !== cut.ends[0]) continue;
    candidates.push([cut.x, cut.y]);
    for (const side of [-1, 1]) {
      const p = acrossPass(cut, side * (cut.wall.r + HEAD_R + 31));
      candidates.push([p.x, p.y]);
    }
  }

  for (let i = 0; i < obsList.length; i++) {
    const obs = obsList[i];
    if (!obs) continue;
    const x1 = Number.isFinite(obs.x1) ? obs.x1 : obs.x;
    const y1 = Number.isFinite(obs.y1) ? obs.y1 : obs.y;
    const x2 = Number.isFinite(obs.x2) ? obs.x2 : obs.x;
    const y2 = Number.isFinite(obs.y2) ? obs.y2 : obs.y;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const r = obs.r || 32;
    const endClear = r + HEAD_R + 38;

    if (!Number.isFinite(obs.x1)) {
      for (let j = 0; j < 12; j++) {
        const angle = j * Math.PI / 6;
        candidates.push([x1 + Math.cos(angle) * endClear, y1 + Math.sin(angle) * endClear]);
      }
      continue;
    }
    candidates.push([x1 - ux * endClear, y1 - uy * endClear]);
    candidates.push([x2 + ux * endClear, y2 + uy * endClear]);
    if (len > 140) {
      const sideClear = r + HEAD_R + 42;
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5;
      candidates.push([mx + nx * sideClear, my + ny * sideClear]);
      candidates.push([mx - nx * sideClear, my - ny * sideClear]);
    }
  }

  for (let i = 0; i < TACTICAL_ANCHORS.length; i++) {
    candidates.push(TACTICAL_ANCHORS[i]);
  }

  const nodes = [];
  const dedupDistSq = 55 * 55;
  for (let i = 0; i < candidates.length; i++) {
    const x = clamp(Math.round(candidates[i][0]), 90, WORLD_W - 90);
    const y = clamp(Math.round(candidates[i][1]), 90, WORLD_H - 90);
    if (!isNodeClear(x, y, obsList, minClearPad)) continue;
    let duplicate = false;
    for (let j = 0; j < nodes.length; j++) {
      const dx = nodes[j].x - x;
      const dy = nodes[j].y - y;
      if (dx * dx + dy * dy < dedupDistSq) {
        duplicate = true;
        break;
      }
    }
    if (!duplicate) nodes.push({ id: nodes.length, x, y });
  }

  const n = nodes.length;
  return {
    nodes, n, regions: [], edges: new Array(n), visibility: new Uint8Array(n * n),
    cost: new Float64Array(n), rank: new Float64Array(n), previous: new Int16Array(n),
  };
}

// Build only the edges a route visits. Each capsule test is symmetric
// and is reused until this side's set of standing towers changes.
function visibleEdges(graph, obstacles, i) {
  if (graph.edges[i]) return graph.edges[i];
  const { nodes, n, visibility } = graph;
  const a = nodes[i];
  const edges = [];
  for (let j = 0; j < n; j++) {
    if (j === i) continue;
    const b = nodes[j];
    let flag = visibility[i * n + j];
    if (!flag) {
      flag = lineBlockedByWalls(a.x, a.y, b.x, b.y, obstacles, HEAD_R + 6) ? 1 : 2;
      visibility[i * n + j] = visibility[j * n + i] = flag;
    }
    if (flag === 2) edges.push({ idx: j, length: Math.hypot(b.x - a.x, b.y - a.y) });
  }
  graph.edges[i] = edges;
  return edges;
}

// One A* search covers all entrances and exits. The straight line to
// the destination is a lower bound, including for the last visible leg.
// Scratch arrays live with the graph. Only a single corner escapes.
function routeCorner(graph, starts, goals, hx, hy, tx, ty, obstacles, pad) {
  const { nodes, n, cost, rank, previous } = graph;
  cost.fill(Infinity);
  rank.fill(Infinity);
  for (const { idx, dist } of starts) {
    previous[idx] = -1;
    cost[idx] = dist;
    rank[idx] = dist + Math.hypot(nodes[idx].x - tx, nodes[idx].y - ty);
  }
  for (;;) {
    let current = -1, best = Infinity;
    for (let i = 0; i < n; i++) {
      if (rank[i] < best) {
        current = i;
        best = rank[i];
      }
    }
    if (current < 0) return null;
    for (const goal of goals) {
      if (goal.idx !== current) continue;
      // Skip intermediate corners still visible from the real feet.
      while (previous[current] >= 0 &&
          lineBlockedByWalls(hx, hy, nodes[current].x, nodes[current].y, obstacles, pad)) {
        current = previous[current];
      }
      return nodes[current];
    }
    rank[current] = Infinity;
    for (const { idx, length } of visibleEdges(graph, obstacles, current)) {
      const next = cost[current] + length;
      if (next >= cost[idx]) continue;
      previous[idx] = current;
      cost[idx] = next;
      rank[idx] = next + Math.hypot(nodes[idx].x - tx, nodes[idx].y - ty);
    }
  }
}

export function getNavGraph(obstacles = ARENA_OBSTACLES) {
  const key = Array.isArray(obstacles) ? obstacles : ARENA_OBSTACLES;
  let cached = GRAPH_CACHE.get(key);
  if (!cached) {
    cached = buildNavGraph(key);
    GRAPH_CACHE.set(key, cached);
  }
  return cached;
}

// Order nodes once per region, but test visibility from the actual
// position. A rounded origin can put a runner on the wrong side of a gap.
const REGION_SIZE = 192;
const COLS = Math.ceil(WORLD_W / REGION_SIZE);
const ROWS = Math.ceil(WORLD_H / REGION_SIZE);

function collectVisibleCandidates(px, py, graph, obstacles, pad, limit = 8) {
  // There cannot be a visible edge from inside an expanded wall.
  // At a grazing start try the footprint, then the nearest corners.
  if (lineBlockedByWalls(px, py, px, py, obstacles, pad)) {
    if (pad >= HEAD_R) return collectVisibleCandidates(px, py, graph, obstacles, HEAD_R - .01, limit);
    obstacles = null;
    limit = 4;
  }
  const { nodes, regions } = graph;
  const col = clamp(Math.floor(px / REGION_SIZE), 0, COLS - 1);
  const row = clamp(Math.floor(py / REGION_SIZE), 0, ROWS - 1);
  const cx = (col + .5) * REGION_SIZE, cy = (row + .5) * REGION_SIZE;
  const key = row * COLS + col;
  let order = regions[key];
  if (!order) {
    order = nodes.map((node, idx) => ({ idx, radius: Math.hypot(node.x - cx, node.y - cy) }));
    order.sort((a, b) => a.radius - b.radius);
    regions[key] = order;
  }

  const offset = Math.hypot(px - cx, py - cy) + 1e-6;
  const visible = [];
  let farthest = Infinity;
  for (const { idx, radius } of order) {
    // Triangle inequality. No remaining candidate could enter the top
    // eight, even if it were directly between the origin and the centre.
    if (radius > farthest + offset) break;
    const node = nodes[idx];
    const dist = Math.hypot(node.x - px, node.y - py);
    if (dist > farthest || (obstacles && lineBlockedByWalls(px, py, node.x, node.y, obstacles, pad))) continue;
    // Break ties by graph order, including at a region boundary.
    let at = visible.length;
    while (at > 0) {
      const prev = visible[at - 1];
      if (prev.dist < dist || (prev.dist === dist && prev.idx < idx)) break;
      if (at < limit) visible[at] = prev;
      at--;
    }
    if (at < limit) visible[at] = { idx, dist };
    if (visible.length === limit) farthest = visible[limit - 1].dist;
  }
  if (visible.length) return visible;
  // A body pushed against a wall can start inside the extra six units
  // of clearance. Retry the first or last leg at the physical radius.
  if (pad >= HEAD_R) return collectVisibleCandidates(px, py, graph, obstacles, HEAD_R - .01, limit);
  return nodes.map((node, idx) => ({ idx, dist: Math.hypot(node.x - px, node.y - py) }))
    .sort((a, b) => a.dist - b.dist).slice(0, 4);
}

function computeBlockingWallDist(hx, hy, tx, ty, obstacles) {
  let minWallDist = Infinity;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (!obs) continue;
    const x1 = Number.isFinite(obs.x1) ? obs.x1 : obs.x;
    const y1 = Number.isFinite(obs.y1) ? obs.y1 : obs.y;
    const x2 = Number.isFinite(obs.x2) ? obs.x2 : obs.x;
    const y2 = Number.isFinite(obs.y2) ? obs.y2 : obs.y;
    _singleObsScratch[0] = obs;
    if (lineBlockedByWalls(hx, hy, tx, ty, _singleObsScratch, HEAD_R + 4)) {
      const distSq = pointToSegmentDistSq(hx, hy, x1, y1, x2, y2);
      const surfaceDist = Math.max(0, Math.sqrt(distSq) - (obs.r || 32));
      if (surfaceDist < minWallDist) minWallDist = surfaceDist;
    }
  }
  _singleObsScratch[0] = null;
  return Number.isFinite(minWallDist) ? minWallDist : Math.hypot(tx - hx, ty - hy);
}

/**
 * Multi-wall visibility graph routing with string-pulling and clean tangent fallback.
 */
export function findNavNextWaypoint(
  hx,
  hy,
  tx,
  ty,
  obstacles = ARENA_OBSTACLES,
  pad = ROUTE_PAD
) {
  const directAngle = Math.atan2(ty - hy, tx - hx);
  const obsList = Array.isArray(obstacles) ? obstacles : ARENA_OBSTACLES;
  if (!lineBlockedByWalls(hx, hy, tx, ty, obsList, pad)) {
    return {
      x: tx,
      y: ty,
      angle: directAngle,
      blockedByWall: false,
      wallDist: Infinity,
      viaGraph: false,
    };
  }

  const wallDist = computeBlockingWallDist(hx, hy, tx, ty, obsList);
  const graph = getNavGraph(obsList);
  if (graph.n) {
    const starts = collectVisibleCandidates(hx, hy, graph, obsList, pad);
    const goals = collectVisibleCandidates(tx, ty, graph, obsList, pad);
    const chosen = routeCorner(graph, starts, goals, hx, hy, tx, ty, obsList, pad);
    if (chosen) {
      // A distant wall may block the direct ray while the first leg
      // follows that same bearing. Turn at the corner, not before it.
      if (Math.hypot(chosen.x - hx, chosen.y - hy) > .5) {
        return {
          x: chosen.x,
          y: chosen.y,
          angle: Math.atan2(chosen.y - hy, chosen.x - hx),
          blockedByWall: true,
          wallDist,
          viaGraph: true,
        };
      }
    }
  }

  // Fallback perpendicular flank around the nearest blocking capsule wall
  const leftAng = normalizeAngle(directAngle - 0.95);
  const rightAng = normalizeAngle(directAngle + 0.95);
  const testDist = 140;
  const leftBlocked = lineBlockedByWalls(
    hx,
    hy,
    clamp(hx + Math.cos(leftAng) * testDist, 60, WORLD_W - 60),
    clamp(hy + Math.sin(leftAng) * testDist, 60, WORLD_H - 60),
    obsList,
    pad
  );
  const chosenAng = leftBlocked ? rightAng : leftAng;
  return {
    x: clamp(hx + Math.cos(chosenAng) * 160, 60, WORLD_W - 60),
    y: clamp(hy + Math.sin(chosenAng) * 160, 60, WORLD_H - 60),
    angle: chosenAng,
    blockedByWall: true,
    wallDist,
    viaGraph: false,
  };
}
