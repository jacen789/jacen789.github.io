import { BEAST_SPACING, HEAD_R, WORLD_H, WORLD_W } from './constants.js';
import { clamp } from './math.js';
import { bodySpacing, canTouch, holdsGround, resolveObstacleCollision, resolveStructureCollision, stopAtBody } from './valley.js';

const margin = HEAD_R + 6;

export function occupant(world, unit, x, y) {
  for (let i = 0; i < world.mechs?.length; i++) {
    const other = world.mechs[i];
    if (unit === other || !holdsGround(other)) continue;
    const dx = other.x - x, dy = other.y - y;
    if (Math.abs(dx) < BEAST_SPACING && Math.abs(dy) < BEAST_SPACING &&
        dx * dx + dy * dy < BEAST_SPACING * BEAST_SPACING - .0001 && canTouch(world, x, y, other)) return other;
  }
  for (let i = 0; i < world.neutrals?.length; i++) {
    const camp = world.neutrals[i];
    if (!camp || !camp.alive || unit === camp) continue;
    const spacing = bodySpacing(camp);
    const dx = camp.x - x, dy = camp.y - y;
    if (Math.abs(dx) < spacing && Math.abs(dy) < spacing &&
        dx * dx + dy * dy < spacing * spacing - .0001 && canTouch(world, x, y, camp)) return camp;
  }
  return null;
}

function clear(world, unit, point) {
  const { x, y } = point;
  if (x < margin || x > WORLD_W - margin || y < margin || y > WORLD_H - margin) return false;
  if (occupant(world, unit, x, y)) return false;
  if (resolveObstacleCollision(point, world.obstacles)) return false;
  return !resolveStructureCollision(point, world.structures);
}

// Spend only the remaining step skimming along the tangent. Coming head-on,
// opponents and live monsters hold a line. Allies pass on their right if there is room.
// Never push the blocker, even when the mover is a bot or a guest prediction.
export function slideStride(world, unit, x, y, end = unit) {
  if (!holdsGround(unit)) return;
  const tx = end.x, ty = end.y;
  const body = stopAtBody(world, unit, x, y, end);
  if (!body) return;
  const spacing = bodySpacing(body);
  const nx = (end.x - body.x) / spacing, ny = (end.y - body.y) / spacing;
  const dx = tx - end.x, dy = ty - end.y;
  const tangent = -ny * dx + nx * dy;
  const ally = body.team === unit.team;
  const arc = ally ? Math.max(Math.abs(tangent), Math.hypot(dx, dy) * .82) : Math.abs(tangent);
  let angle = Math.min(.65, arc / spacing) * (tangent > .001 ? 1 : -1);
  const candidate = {};
  for (let j = 0; arc >= .001 && j < (ally ? 2 : 1); j++, angle = -angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    candidate.x = body.x + (nx * c - ny * s) * spacing;
    candidate.y = body.y + (ny * c + nx * s) * spacing;
    if (clear(world, unit, candidate)) {
      end.x = candidate.x;
      end.y = candidate.y;
      return;
    }
  }
  // The last step can be a chord across a rounded wall or a tower.
  // Stopping partway on it must clear the corner AND the blocker.
  if (end.x === x && end.y === y) return;
  const touched = resolveObstacleCollision(end, world.obstacles);
  if (resolveStructureCollision(end, world.structures) || touched) {
    settleFooting(world, unit, end);
    // Never use a walking correction to squeeze past the blocker.
    if (occupant(world, unit, end.x, end.y) ||
        (end.x - x) ** 2 + (end.y - y) ** 2 > (tx - x) ** 2 + (ty - y) ** 2 + .0001) {
      end.x = x;
      end.y = y;
    }
  }
}

// Discontinuities (landing, materialising, portals and remote snapshots)
// need a free point. Start on the closest rim, then try both directions.
// At double contact a fraction of a unit of rounding must not move a
// stationary figure a full search step. Refine the first clear arc.
export function settleFooting(world, unit, point = unit) {
  if (!holdsGround(unit)) return;
  const { x, y } = point;
  const body = occupant(world, unit, x, y);
  if (!body) return;
  const baseSpacing = bodySpacing(body);
  const dx = x - body.x, dy = y - body.y;
  const direction = dx * dx + dy * dy > .0001 ? Math.atan2(dy, dx) : (unit.angle || 0) + Math.PI;
  const candidate = {};
  function free(turn, radius) {
    candidate.x = body.x + Math.cos(direction + turn) * radius;
    candidate.y = body.y + Math.sin(direction + turn) * radius;
    return clear(world, unit, candidate);
  }
  for (let row = 1; row <= 6; row++) {
    const radius = baseSpacing + (row - 1) * BEAST_SPACING, step = Math.PI / (12 * row);
    if (free(0, radius)) {
      point.x = candidate.x;
      point.y = candidate.y;
      return;
    }
    for (let i = 1; i <= 12 * row; i++) {
      let best = Infinity;
      for (const side of [1, -1]) {
        let lo = (i - 1) * step, hi = i * step;
        if (!free(side * hi, radius)) continue;
        let bx = candidate.x, by = candidate.y;
        for (let j = 0; j < 10; j++) {
          const mid = (lo + hi) / 2;
          if (free(side * mid, radius)) {
            hi = mid;
            bx = candidate.x;
            by = candidate.y;
          } else lo = mid;
        }
        if (hi < best) {
          best = hi;
          point.x = bx;
          point.y = by;
        }
      }
      if (best < Infinity) return;
    }
  }
}

export function fitToArena(world, unit) {
  unit.x = clamp(unit.x, margin, WORLD_W - margin);
  unit.y = clamp(unit.y, margin, WORLD_H - margin);
  resolveObstacleCollision(unit, world.obstacles);
  resolveStructureCollision(unit, world.structures);
  settleFooting(world, unit);
}
