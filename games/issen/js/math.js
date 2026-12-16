export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function normalizeAngle(a) {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

export function angleDiff(a, b) {
  return normalizeAngle(a - b);
}

/**
 * Wrap coordinate into [min, max) using true Euclidean modulo (zero negative drift).
 */
export function wrapCoord(value, min, max) {
  const span = max - min;
  if (span <= 0) return min;
  return ((((value - min) % span) + span) % span) + min;
}

/**
 * Exact swept 2D segment-circle intersection.
 */
export function segmentCircleHit(ax, ay, bx, by, cx, cy, r) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 1e-8) {
    t = clamp(((cx - ax) * dx + (cy - ay) * dy) / lenSq, 0, 1);
  }
  const px = ax + dx * t;
  const py = ay + dy * t;
  const dist = Math.hypot(px - cx, py - cy);
  if (dist <= r) {
    return { hit: true, t, px, py, dist };
  }
  return null;
}
