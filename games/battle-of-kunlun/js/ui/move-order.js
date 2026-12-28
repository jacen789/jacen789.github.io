import { HEAD_R, WORLD_H, WORLD_W } from '../core/constants.js';
import { clamp, lineBlockedByWalls } from '../core/math.js';
import { approachAngle } from '../core/nav-graph.js';

// Only public terrain is considered here. Snapping to an unseen body would
// turn a move command into a free probe for an enemy behind a ridge.
function landing(world, pilot, x, y) {
  const pad = HEAD_R + 7;
  const point = (x, y) => ({ x: clamp(x, pad, WORLD_W - pad), y: clamp(y, pad, WORLD_H - pad) });
  const free = p => !lineBlockedByWalls(p.x, p.y, p.x, p.y, world.obstacles, pad) &&
    !(world.structures || []).some(t => !t.destroyed && Math.hypot(t.x - p.x, t.y - p.y) < t.r + pad);
  const direct = point(x, y);
  if (free(direct)) return direct;
  const back = Math.atan2(pilot.y - y, pilot.x - x);
  for (let radius = 8; radius <= 144; radius += 8) {
    for (let i = 0; i < 16; i++) {
      const a = back + (i % 2 ? i + 1 : -i) * Math.PI / 16;
      const p = point(x + radius * Math.cos(a), y + radius * Math.sin(a));
      if (free(p)) return p;
    }
  }
  return null;
}

export function createMoveOrder(world, pilot, { x, y }) {
  if (!world || !pilot || pilot.dead || world._camPeek?.active || !Number.isFinite(x + y)) return null;
  const goal = landing(world, pilot, x, y);
  if (!goal || Math.hypot(pilot.x - goal.x, pilot.y - goal.y) < 8) return null;
  return {
    ...goal, id: pilot.id, team: pilot.team, deaths: pilot.deaths,
    issued: world.simTime, moved: world.simTime, fromX: pilot.x, fromY: pilot.y,
  };
}

export function steerToOrder(world, pilot, order) {
  if (!world || !pilot || pilot.dead || pilot.id !== order.id || pilot.team !== order.team ||
      pilot.deaths !== order.deaths || pilot.recallTimer > 0) return null;
  const elapsed = world.simTime - order.issued;
  const remaining = Math.hypot(order.x - pilot.x, order.y - pilot.y);
  if (elapsed < 0 || elapsed > 15 || remaining <= 7) return null;
  // Give a moving ally time to clear the path. Never run in place indefinitely.
  if (Math.hypot(pilot.x - order.fromX, pilot.y - order.fromY) > 9) {
    order.fromX = pilot.x;
    order.fromY = pilot.y;
    order.moved = world.simTime;
  } else if (world.simTime - order.moved > 1.3) return null;
  // Route with the latest wall mask on every step, including after a repair.
  return { angle: approachAngle(world, pilot, order), throttle: clamp(remaining / 54, .22, 1) };
}
