import { clamp } from '../../../../shared/app-kit.js';
import { crestContact } from './flight.js';
import { ARENA_OBSTACLES, EYE_HEIGHT, WORLD_W, WORLD_H } from '../../../../shared/kunlun-map.js';

export { clamp };

// Negative only on the step that crosses zero. A same-step shot can
// carry this fraction forward. Waiting for a target never banks attacks.
export function attackCountdown(remaining, dt) {
  if (!(remaining > 0)) return 0;
  const next = remaining - dt;
  return Math.abs(next) < 1e-8 ? 0 : next;
}

export function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function distSq(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

export function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const abLen2 = abx * abx + aby * aby;
  if (abLen2 <= 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLen2));
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

export function distToSegment(px, py, ax, ay, bx, by) {
  return Math.sqrt(pointToSegmentDistSq(px, py, ax, ay, bx, by));
}

export function closestPointOnSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const abLen2 = abx * abx + aby * aby;
  if (abLen2 <= 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    return { x: ax, y: ay, distSq: dx * dx + dy * dy, t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLen2));
  const x = ax + abx * t;
  const y = ay + aby * t;
  const dx = px - x;
  const dy = py - y;
  return { x, y, distSq: dx * dx + dy * dy, t };
}

function _segmentsIntersect2D(ax, ay, bx, by, cx, cy, dx, dy) {
  const ccw = (p1x, p1y, p2x, p2y, p3x, p3y) =>
    (p3y - p1y) * (p2x - p1x) - (p2y - p1y) * (p3x - p1x);
  const d1 = ccw(cx, cy, dx, dy, ax, ay);
  const d2 = ccw(cx, cy, dx, dy, bx, by);
  const d3 = ccw(ax, ay, bx, by, cx, cy);
  const d4 = ccw(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

export function segmentIntersectsCapsule(ax, ay, bx, by, wx1, wy1, wx2, wy2, radius = 32) {
  // Most mountains are well outside the ray. Keep tangent contacts
  // (including nearly horizontal and zero-length rays) on the exact path.
  const pad = Math.abs(radius) + 1e-8;
  if (Math.max(ax, bx) < Math.min(wx1, wx2) - pad || Math.min(ax, bx) > Math.max(wx1, wx2) + pad ||
      Math.max(ay, by) < Math.min(wy1, wy2) - pad || Math.min(ay, by) > Math.max(wy1, wy2) + pad) return false;
  const r2 = radius * radius;
  if (pointToSegmentDistSq(ax, ay, wx1, wy1, wx2, wy2) <= r2) return true;
  if (pointToSegmentDistSq(bx, by, wx1, wy1, wx2, wy2) <= r2) return true;
  if (pointToSegmentDistSq(wx1, wy1, ax, ay, bx, by) <= r2) return true;
  if (pointToSegmentDistSq(wx2, wy2, ax, ay, bx, by) <= r2) return true;
  return _segmentsIntersect2D(ax, ay, bx, by, wx1, wy1, wx2, wy2);
}

// Most sight and combat rays are short. Index the immutable mountains
// once by the cell containing the midpoint. Restrict to that list only
// if both endpoints including clearance fit in the enlarged cell.
const CELL = 320;
const MARGIN = 360;
const COLUMNS = Math.ceil(WORLD_W / CELL);
const ROWS = Math.ceil(WORLD_H / CELL);
const ridgeIndices = new WeakMap();
export function indexRidges(walls) {
  const index = Array.from({ length: COLUMNS * ROWS }, (_, i) => {
    const x = (i % COLUMNS) * CELL, y = Math.floor(i / COLUMNS) * CELL;
    return walls.filter(o =>
      Math.min(o.x1, o.x2) <= x + CELL + MARGIN + o.r && Math.max(o.x1, o.x2) >= x - MARGIN - o.r &&
      Math.min(o.y1, o.y2) <= y + CELL + MARGIN + o.r && Math.max(o.y1, o.y2) >= y - MARGIN - o.r);
  });
  ridgeIndices.set(walls, index);
  return walls;
}
indexRidges(ARENA_OBSTACLES);

// Steering samples a fan, sight samples a line. Both must fit entirely
// in the padded cell. Custom drills and longer searches use all walls.
function inCell(obstacles, index, x, y, reach) {
  if (!index || reach > MARGIN) return obstacles;
  const col = Math.floor(x / CELL);
  const row = Math.floor(y / CELL);
  return col >= 0 && col < COLUMNS && row >= 0 && row < ROWS
    ? index[row * COLUMNS + col] : obstacles;
}

export function nearbyRidges(obstacles, x, y, reach) {
  return inCell(obstacles, ridgeIndices.get(obstacles), x, y, reach);
}

// Feet and direct strikes use the full footprint. Sight passes over
// low ledges. Unclassified obstacles stay opaque, including in drills.
export function sightBlocked(ax, ay, bx, by, walls) {
  return lineBlockedByWalls(ax, ay, bx, by, walls, 0, EYE_HEIGHT);
}

export function lineBlockedByWalls(ax, ay, bx, by, obstacles, pad = 0, height = 0) {
  const localRidges = ridgeIndices.get(obstacles);
  if (localRidges) {
    const reach = Math.max(Math.abs(ax - bx), Math.abs(ay - by)) * .5 + Math.abs(pad);
    obstacles = inCell(obstacles, localRidges, (ax + bx) / 2, (ay + by) / 2, reach);
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (height && o.height < height) continue;
      if (segmentIntersectsCapsule(ax, ay, bx, by, o.x1, o.y1, o.x2, o.y2, o.r + pad)) return true;
    }
    return false;
  }
  if (!Array.isArray(obstacles) || obstacles.length === 0) return false;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (!obs || (height && obs.height < height)) continue;
    const rad = (obs.r || 32) + pad;
    if (Number.isFinite(obs.x1) && Number.isFinite(obs.y1) && Number.isFinite(obs.x2) && Number.isFinite(obs.y2)) {
      if (segmentIntersectsCapsule(ax, ay, bx, by, obs.x1, obs.y1, obs.x2, obs.y2, rad)) return true;
    } else if (pointToSegmentDistSq(obs.x, obs.y, ax, ay, bx, by) <= rad * rad) {
      return true;
    }
  }
  return false;
}

export function clampRayEnd(x1, y1, ang, maxRange, worldW, worldH, margin = 16) {
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  let tMax = maxRange;
  if (dx > 1e-5) tMax = Math.min(tMax, (worldW - margin - x1) / dx);
  else if (dx < -1e-5) tMax = Math.min(tMax, (margin - x1) / dx);
  if (dy > 1e-5) tMax = Math.min(tMax, (worldH - margin - y1) / dy);
  else if (dy < -1e-5) tMax = Math.min(tMax, (margin - y1) / dy);
  tMax = Math.max(0, tMax);
  return { x2: x1 + dx * tMax, y2: y1 + dy * tMax, len: tMax };
}

/**
 * Maps screen-space touch coordinates into local landscape-panel coordinates.
 * When CSS auto-landscape rotates the shell 90deg clockwise, portrait +Y becomes
 * visual +X and portrait -X (relative to rect.right) becomes visual +Y.
 */
export function mapTouchPoint(clientX, clientY, rect, isRotated90CW) {
  if (isRotated90CW) {
    return {
      x: clientY - rect.top,
      y: rect.right - clientX,
      width: rect.height,
      height: rect.width,
    };
  }
  return {
    x: clientX - rect.left,
    y: clientY - rect.top,
    width: rect.width,
    height: rect.height,
  };
}

/**
 * Extract and normalize a duel room code (2-16 char alphanumeric room number) from raw input, invite URL, or chat share message.
 */
export function parseRoomCode(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  let candidate = raw;
  const hashMatch = raw.match(/#room=([A-Za-z0-9_-]+)/i);
  if (hashMatch) {
    candidate = hashMatch[1];
  } else if (raw.includes('://')) {
    const urlMatch = raw.match(/https?:\/\/\S+/i);
    if (urlMatch) {
      try {
        candidate = new URL(urlMatch[0]).hash.replace(/^#?room=/i, '');
      } catch {
        candidate = '';
      }
    }
  }
  const stripped = candidate.replace(/^#?room=/i, '').replace(/^(?:battle-of-kunlun|starcore)-/i, '').replace(/[\s-]+/g, '');
  if (/^[A-Za-z0-9]{2,16}$/.test(stripped)) return stripped.toUpperCase();
  if (/^[A-Za-z0-9]{17,}$/.test(stripped)) return '';

  const tokens = raw.match(/(?:^|[^A-Za-z0-9])([A-Za-z0-9]{2,16})(?=[^A-Za-z0-9]|$)/g) || [];
  const cleaned = tokens.map((t) => t.replace(/[^A-Za-z0-9]/g, '')).filter((t) => t.length >= 2);
  const preferred = cleaned.find((t) => /\d/.test(t)) || cleaned.find((t) => t.length >= 4) || cleaned[0];
  return preferred ? preferred.toUpperCase() : '';
}

const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

/**
 * Exact quadratic ballistic intercept solver.
 * Returns zero lead when target speed < 8 so stationary targets remain pixel-exact.
 */
export function solveBallisticIntercept(
  sx,
  sy,
  tx,
  ty,
  vx,
  vy,
  projSpeed,
  maxLeadSec = 0.55
) {
  const dx = tx - sx;
  const dy = ty - sy;
  const directAngle = Math.atan2(dy, dx);
  const speed = Math.hypot(vx || 0, vy || 0);
  if (!(projSpeed > 0) || speed < 8) {
    return { x: tx, y: ty, t: 0, angle: directAngle };
  }

  const a = vx * vx + vy * vy - projSpeed * projSpeed;
  const b = 2 * (dx * vx + dy * vy);
  const c = dx * dx + dy * dy;

  let t = 0;
  if (Math.abs(a) < 1e-5) {
    t = b < -1e-5 ? -c / b : 0;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) {
      t = Math.min(maxLeadSec, Math.hypot(dx, dy) / projSpeed);
    } else {
      const sqrtDisc = Math.sqrt(disc);
      const t1 = (-b - sqrtDisc) / (2 * a);
      const t2 = (-b + sqrtDisc) / (2 * a);
      if (t1 > 0 && t2 > 0) t = Math.min(t1, t2);
      else if (t1 > 0) t = t1;
      else if (t2 > 0) t = t2;
      else t = 0;
    }
  }

  t = clamp(t, 0, maxLeadSec);
  const ix = tx + vx * t;
  const iy = ty + vy * t;
  return {
    x: ix,
    y: iy,
    t,
    angle: Math.atan2(iy - sy, ix - sx),
  };
}

export function rayCircleEntry(ox, oy, dx, dy, cx, cy, rad, maxT) {
  const fx = ox - cx;
  const fy = oy - cy;
  const c = fx * fx + fy * fy - rad * rad;
  if (c <= 0) return 0;
  const b = fx * dx + fy * dy;
  if (b >= 0) return Infinity;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 && t <= maxT ? t : Infinity;
}

/**
 * Analytic ray-vs-capsule/circle entry test for wall-clipped skill aim previews.
 */
export function raycastWallHit(x1, y1, angle, maxRange, obstacles, pad = 0, structures = null, flight = null) {
  const range = Math.max(0, maxRange || 0);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const walls = Array.isArray(obstacles) ? obstacles.length : 0;
  const count = walls + (structures?.length || 0);
  if (!count || range <= 0) {
    return { hit: false, x: x1 + dx * range, y: y1 + dy * range, dist: range, obstacle: null };
  }

  let bestT = range;
  let bestObs = null;

  for (let i = 0; i < count; i++) {
    const obs = i < walls ? obstacles[i] : structures[i - walls];
    if (!obs || (i >= walls && obs.destroyed)) continue;
    const wall = obs.r || 32;
    const rad = Math.max(1, wall + pad);
    const hasSeg = Number.isFinite(obs.x1) && Number.isFinite(obs.y1) && Number.isFinite(obs.x2) && Number.isFinite(obs.y2);

    if (!hasSeg) {
      const ox = x1 - obs.x, oy = y1 - obs.y;
      if (pad > 0 && ox * dx + oy * dy >= -1e-8 && ox * ox + oy * oy >= wall * wall - 1e-6) continue;
      const t = rayCircleEntry(x1, y1, dx, dy, obs.x, obs.y, rad, bestT);
      if (t < bestT) {
        bestT = t;
        bestObs = obs;
        if (bestT <= 0) break;
      }
      continue;
    }

    const ax = obs.x1;
    const ay = obs.y1;
    const bx = obs.x2;
    const by = obs.y2;

    const gap = pointToSegmentDistSq(x1, y1, ax, ay, bx, by);
    let entry = bestT;
    if (gap <= rad * rad + 1e-6) {
      // A pinned quill moving away from a convex face cannot enter it.
      if (pad > 0 && gap >= wall * wall - 1e-6) {
        const p = closestPointOnSegment(x1, y1, ax, ay, bx, by);
        if ((x1 - p.x) * dx + (y1 - p.y) * dy >= -1e-8) continue;
      }
      entry = 0;
    } else {
      entry = Math.min(entry, rayCircleEntry(x1, y1, dx, dy, ax, ay, rad, entry));
      entry = Math.min(entry, rayCircleEntry(x1, y1, dx, dy, bx, by, rad, entry));
      const abx = bx - ax, aby = by - ay;
      const segLen2 = abx * abx + aby * aby;
      if (segLen2 > 1e-6) {
        const segLen = Math.sqrt(segLen2);
        const ux = abx / segLen, uy = aby / segLen;
        const denom = dy * ux - dx * uy;
        if (Math.abs(denom) > 1e-6) {
          const projN = (y1 - ay) * ux - (x1 - ax) * uy;
          for (let side = -1; side <= 1; side += 2) {
            const t = (side * rad - projN) / denom;
            if (t <= 0 || t >= entry) continue;
            const s = (x1 + dx * t - ax) * ux + (y1 + dy * t - ay) * uy;
            if (s >= 0 && s <= segLen) entry = t;
          }
        }
      }
    }
    if (entry >= bestT) continue;
    if (flight && obs.height > 0) {
      const contact = crestContact(flight, entry, obs.height + pad);
      if (contact >= bestT || (contact > entry &&
          pointToSegmentDistSq(x1 + dx * contact, y1 + dy * contact, ax, ay, bx, by) > rad * rad + 1e-6)) continue;
      entry = contact;
    }
    bestT = entry;
    bestObs = obs;
    if (bestT <= 0) break;
  }

  return {
    hit: Boolean(bestObs),
    x: x1 + dx * bestT,
    y: y1 + dy * bestT,
    dist: bestT,
    obstacle: bestObs,
  };
}
