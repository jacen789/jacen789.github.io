export function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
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
  const r2 = radius * radius;
  if (pointToSegmentDistSq(ax, ay, wx1, wy1, wx2, wy2) <= r2) return true;
  if (pointToSegmentDistSq(bx, by, wx1, wy1, wx2, wy2) <= r2) return true;
  if (pointToSegmentDistSq(wx1, wy1, ax, ay, bx, by) <= r2) return true;
  if (pointToSegmentDistSq(wx2, wy2, ax, ay, bx, by) <= r2) return true;
  return _segmentsIntersect2D(ax, ay, bx, by, wx1, wy1, wx2, wy2);
}

export function lineBlockedByWalls(ax, ay, bx, by, obstacles, pad = 0) {
  if (!Array.isArray(obstacles) || obstacles.length === 0) return false;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (!obs) continue;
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
 * Extract and normalize a duel room code (2-16 char alphanumeric room number or
 * legacy 16-char hex code) from raw input, invite URL, or chat share message.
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
  const stripped = candidate.replace(/^#?room=/i, '').replace(/^(?:starcore|prism45)-/i, '').replace(/[\s-]+/g, '');
  if (/^[a-f0-9]{16}$/i.test(stripped)) return stripped.toLowerCase();
  if (/^[A-Za-z0-9]{2,16}$/.test(stripped)) return stripped.toUpperCase();
  if (/^[A-Za-z0-9]{17,}$/.test(stripped)) return '';

  const tokens = raw.match(/(?:^|[^A-Za-z0-9])([A-Za-z0-9]{2,16})(?=[^A-Za-z0-9]|$)/g) || [];
  const cleaned = tokens.map((t) => t.replace(/[^A-Za-z0-9]/g, '')).filter((t) => t.length >= 2);
  const hex16 = cleaned.find((t) => /^[a-f0-9]{16}$/i.test(t));
  if (hex16) return hex16.toLowerCase();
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
