import { ARENA_CHAMFER, ARENA_H, ARENA_PAD_X, ARENA_PAD_Y, ARENA_W } from './data.js';

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function hypot(dx, dy) {
  return Math.hypot(dx, dy);
}

export function normalizeAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function clampToArena(x, y, radius = 18) {
  const minX = ARENA_PAD_X + radius;
  const maxX = ARENA_W - ARENA_PAD_X - radius;
  const minY = ARENA_PAD_Y + radius;
  const maxY = ARENA_H - ARENA_PAD_Y - radius;
  let nx = clamp(x, minX, maxX);
  let ny = clamp(y, minY, maxY);

  // Enforce chamfered octagonal corners
  const c = ARENA_CHAMFER - radius * 0.4;
  const corners = [
    { dx: nx - ARENA_PAD_X, dy: ny - ARENA_PAD_Y, sx: 1, sy: 1 },
    { dx: ARENA_W - ARENA_PAD_X - nx, dy: ny - ARENA_PAD_Y, sx: -1, sy: 1 },
    { dx: nx - ARENA_PAD_X, dy: ARENA_H - ARENA_PAD_Y - ny, sx: 1, sy: -1 },
    { dx: ARENA_W - ARENA_PAD_X - nx, dy: ARENA_H - ARENA_PAD_Y - ny, sx: -1, sy: -1 },
  ];
  for (const corner of corners) {
    const sum = corner.dx + corner.dy;
    if (sum < c) {
      const push = (c - sum) * 0.52;
      nx += corner.sx * push;
      ny += corner.sy * push;
    }
  }
  return { x: clamp(nx, minX, maxX), y: clamp(ny, minY, maxY) };
}

export function resolvePillars(x, y, radius, pillars) {
  let nx = x;
  let ny = y;
  for (const p of pillars) {
    const dx = nx - p.x;
    const dy = ny - p.y;
    const dist = Math.hypot(dx, dy);
    const minDist = radius + p.r;
    if (dist < minDist) {
      if (dist < 0.001) {
        nx += minDist;
      } else {
        const push = minDist - dist;
        nx += (dx / dist) * push;
        ny += (dy / dist) * push;
      }
    }
  }
  return { x: nx, y: ny };
}

export function pointInTelegraph(px, py, pRadius, t) {
  if (!t) return false;
  if (t.shape === 'ring') {
    const d = hypot(px - t.x, py - t.y);
    if (t.innerRadius > 0) {
      return d <= t.radius + pRadius * 0.65 && d >= Math.max(0, t.innerRadius - pRadius * 0.65);
    }
    return d <= t.radius + pRadius * 0.65;
  }
  if (t.shape === 'cone') {
    const dx = px - t.x;
    const dy = py - t.y;
    const d = hypot(dx, dy);
    if (d > t.length + pRadius * 0.65) return false;
    if (d < pRadius + 6) return true;
    const angle = Math.atan2(dy, dx);
    const diff = Math.abs(normalizeAngle(angle - t.angle));
    return diff <= t.arc * 0.5 + 0.08;
  }
  if (t.shape === 'line') {
    const dx = px - t.x;
    const dy = py - t.y;
    const cos = Math.cos(-t.angle);
    const sin = Math.sin(-t.angle);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    return lx >= -pRadius * 0.5 && lx <= t.length + pRadius * 0.5 && Math.abs(ly) <= t.width * 0.5 + pRadius * 0.6;
  }
  return false;
}
