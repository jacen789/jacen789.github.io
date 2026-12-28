import { pointToSegmentDistSq, raycastWallHit } from '../core/math.js';
import { GROUND_SCALE } from '../core/valley.js';
import { ridgeCover } from './terrain-cover.js';

const limits = new WeakMap();
export const SWING_LIFT = 21 / GROUND_SCALE;

// The attack is a fan, not one centre ray. The inside of a long tail
// can hit a rock while its tip still sweeps past the end of the wall.
// Sample both sides of each tangent so a narrow pass stays open.
function reachPath(x, y, reach, walls, lift) {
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
    if (i) path.lineTo(p.x, p.y - lift);
    else path.moveTo(p.x, p.y - lift);
  }
  path.closePath();
  return path;
}

// Apply the same line of sight at the feet of a wild animal and at
// shoulder height for a raised weapon. A repaired pass changes walls.
export function clipReach(ctx, source, view, reach, lift = 0) {
  const walls = view.world?.obstacles;
  if (!walls?.length || typeof Path2D === 'undefined') return;
  const key = source.worldActor ?? source;
  const { x, y } = source;
  let stored = limits.get(key);
  if (!stored || stored.walls !== walls || stored.x !== x || stored.y !== y || stored.reach !== reach || stored.lift !== lift) {
    const near = walls.filter(w => pointToSegmentDistSq(x, y, w.x1, w.y1, w.x2, w.y2) < (reach + w.r) ** 2);
    const limit = near.length ? reachPath(x, y, reach, near, lift) : null;
    stored = { walls, x, y, reach, lift, limit };
    limits.set(key, stored);
  }
  if (stored.limit) ctx.clip(stored.limit);
}

export function clipSwing(ctx, cut, view) {
  if (cut.wallPierce || !view.world?.obstacles?.length || typeof Path2D === 'undefined') return;
  const { x, y } = cut;
  const reach = cut.radius + 56;
  clipReach(ctx, cut, view, reach, SWING_LIFT);

  // Contact works even on the flat fallback map. The painted rock can
  // arrive halfway through a swing and hide more of the attacking arm.
  const cover = ridgeCover(x, y, view, reach, reach, reach + SWING_LIFT);
  if (cover) ctx.clip(cover.clear, 'evenodd');
}
