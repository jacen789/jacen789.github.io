import { pointToSegmentDistSq, raycastWallHit } from '../core/math.js';
import { GROUND_SCALE } from '../core/valley.js';
import { ridgeCover } from './terrain-cover.js';

const swings = new WeakMap();
export const SWING_LIFT = 21 / GROUND_SCALE;

// The attack is a fan, not one centre ray. The inside of a long tail
// can hit a rock while its tip still sweeps past the end of the wall.
// Sample both sides of each tangent so a narrow pass stays open.
function reachPath(x, y, reach, walls) {
  const angles = [];
  for (let i = 0; i < 96; i++) angles.push(i * Math.PI / 48);
  function tangent(dx, dy, radius) {
    const d = Math.hypot(dx, dy);
    if (d > reach + radius) return;
    const bearing = Math.atan2(dy, dx);
    const arc = Math.asin(Math.min(1, radius / d));
    // Space rays on the rounded cap, not on the attack circle. The
    // furthest corner of the opening needs the most angular precision.
    for (let i = 0; i < 6; i++) {
      const theta = (Math.PI / 2 - arc) * i / 6;
      const offset = Math.atan2(radius * Math.sin(theta), d - radius * Math.cos(theta));
      angles.push((bearing + offset + 2 * Math.PI) % (2 * Math.PI));
      if (i) angles.push((bearing - offset + 2 * Math.PI) % (2 * Math.PI));
    }
    for (const angle of [bearing - arc, bearing + arc]) {
      const a = (angle + 2 * Math.PI) % (2 * Math.PI);
      angles.push(a - .0001, a + .0001);
    }
  }
  for (const wall of walls) {
    tangent(wall.x1 - x, wall.y1 - y, wall.r);
    tangent(wall.x2 - x, wall.y2 - y, wall.r);
  }
  angles.sort((a, b) => a - b);
  const path = new Path2D();
  for (let i = 0; i < angles.length; i++) {
    const p = raycastWallHit(x, y, angles[i], reach, walls);
    if (i) path.lineTo(p.x, p.y - SWING_LIFT);
    else path.moveTo(p.x, p.y - SWING_LIFT);
  }
  path.closePath();
  return path;
}

export function clipSwing(ctx, cut, view) {
  const walls = view.world?.obstacles;
  if (cut.wallPierce || !walls?.length || typeof Path2D === 'undefined') return;
  const key = cut.worldActor ?? cut;
  const { x, y, radius } = cut;
  const reach = radius + 56;
  let stored = swings.get(key);
  if (!stored || stored.walls !== walls || stored.x !== x || stored.y !== y || stored.radius !== radius) {
    const near = walls.filter(w => pointToSegmentDistSq(x, y, w.x1, w.y1, w.x2, w.y2) < (reach + w.r) ** 2);
    const limit = near.length ? reachPath(x, y, reach, near) : null;
    stored = { walls, x, y, radius, limit };
    swings.set(key, stored);
  }
  if (stored.limit) ctx.clip(stored.limit);
  // Contact works even on the flat fallback map. The painted rock can
  // arrive halfway through a swing and hide more of the attacking arm.
  const cover = ridgeCover(x, y, view, reach, reach, reach + SWING_LIFT);
  if (cover) ctx.clip(cover.clear, 'evenodd');
}
