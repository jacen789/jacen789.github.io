import {
  ARENA_OBSTACLES,
  HEAD_R,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import {
  clamp,
  lineBlockedByWalls,
  normalizeAngle,
  pointToSegmentDistSq,
} from '../core/math.js';

const _singleObsScratch = [null];

const GRAPH_CACHE = new WeakMap();
const TACTICAL_ANCHORS = Object.freeze([
  [1400, 1400],
  [650, 650],
  [2150, 2150],
  [420, 1400],
  [1400, 420],
  [2380, 1400],
  [1400, 2380],
  [960, 1840],
  [1840, 960],
]);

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
  const dist = new Float32Array(n * n);
  const nextHop = new Int16Array(n * n);
  const INF = 1e9;
  const edgePad = HEAD_R + 6;

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) {
        dist[i * n + j] = 0;
        nextHop[i * n + j] = j;
      } else {
        dist[i * n + j] = INF;
        nextHop[i * n + j] = -1;
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < n; j++) {
      const b = nodes[j];
      if (!lineBlockedByWalls(a.x, a.y, b.x, b.y, obsList, edgePad)) {
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        dist[i * n + j] = d;
        dist[j * n + i] = d;
        nextHop[i * n + j] = j;
        nextHop[j * n + i] = i;
      }
    }
  }

  for (let k = 0; k < n; k++) {
    for (let i = 0; i < n; i++) {
      const dik = dist[i * n + k];
      if (dik >= INF) continue;
      for (let j = 0; j < n; j++) {
        const alt = dik + dist[k * n + j];
        if (alt < dist[i * n + j]) {
          dist[i * n + j] = alt;
          nextHop[i * n + j] = nextHop[i * n + k];
        }
      }
    }
  }

  return { nodes, n, dist, nextHop };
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

function collectVisibleCandidates(px, py, nodes, obstacles, pad, limit = 8) {
  const vis = [];
  const all = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const d = Math.hypot(node.x - px, node.y - py);
    all.push({ idx: i, dist: d });
    if (!lineBlockedByWalls(px, py, node.x, node.y, obstacles, pad)) {
      vis.push({ idx: i, dist: d });
    }
  }
  if (vis.length > 0) {
    vis.sort((a, b) => a.dist - b.dist);
    return vis.slice(0, limit);
  }
  all.sort((a, b) => a.dist - b.dist);
  return all.slice(0, Math.min(4, limit));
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
  pad = HEAD_R + 6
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
  const { nodes, n, dist, nextHop } = graph;

  if (n > 0) {
    const starts = collectVisibleCandidates(hx, hy, nodes, obsList, pad, 8);
    const goals = collectVisibleCandidates(tx, ty, nodes, obsList, pad, 8);

    let bestCost = 1e8;
    let bestS = -1;
    let bestT = -1;

    for (let i = 0; i < starts.length; i++) {
      const s = starts[i];
      for (let j = 0; j < goals.length; j++) {
        const g = goals[j];
        const midCost = dist[s.idx * n + g.idx];
        if (midCost >= 1e8) continue;
        const total = s.dist + midCost + g.dist;
        if (total < bestCost) {
          bestCost = total;
          bestS = s.idx;
          bestT = g.idx;
        }
      }
    }

    if (bestS >= 0 && bestT >= 0) {
      const chain = [bestS];
      let cur = bestS;
      let guard = 0;
      while (cur !== bestT && guard < n) {
        cur = nextHop[cur * n + bestT];
        if (cur < 0) break;
        chain.push(cur);
        guard++;
      }

      // String-pulling: advance to the furthest node directly visible from start
      let chosen = nodes[chain[0]];
      for (let k = chain.length - 1; k >= 1; k--) {
        const cand = nodes[chain[k]];
        if (!lineBlockedByWalls(hx, hy, cand.x, cand.y, obsList, pad)) {
          chosen = cand;
          break;
        }
      }

      const steerAngle = Math.atan2(chosen.y - hy, chosen.x - hx);
      if (Math.abs(normalizeAngle(steerAngle - directAngle)) > 0.08) {
        return {
          x: chosen.x,
          y: chosen.y,
          angle: steerAngle,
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
