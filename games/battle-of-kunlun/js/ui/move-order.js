import { HEAD_R, meleeReach, WORLD_H, WORLD_W } from '../core/constants.js';
import { clamp, lineBlockedByWalls } from '../core/math.js';
import { approachAngle } from '../core/nav-graph.js';
import { hiddenFrom } from '../core/team-sight.js';
import { canTargetStructure, clearStructureShot, towerCover } from '../core/siege.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { aimAtUnit, basicAttackPlan } from '../engine/basic-attack.js';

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

const pools = ['mechs', 'minions', 'neutrals', 'structures'];

// Reacquire by public id, never by a previous snapshot's object or a
// fresh spawn in the same slot. Stop before reading a hidden position.
function pursuit(world, pilot, order) {
  const target = world[order.pool]?.find(unit => unit.id === order.targetId);
  if (!target || target.dead || target.alive === false || target.destroyed ||
      target.team === pilot.team || target.obscured || hiddenFrom(world, target, pilot.team)) return null;
  const hero = order.pool === 'mechs', building = order.pool === 'structures';
  if ((hero && isMechIntangible(target)) || (target.kind === 'turret' && !towerCover(world, target))) return null;
  order.x = target.x;
  order.y = target.y;
  const { cfg, range, maxRange, wallPierce, radius } = basicAttackPlan(world, pilot, 0);
  const reach = (cfg.melee ? meleeReach(range) : maxRange - 6) + (hero ? 0 : target.r || 0);
  const distance = Math.hypot(target.x - pilot.x, target.y - pilot.y);
  if (distance > reach) return false;
  if (building) {
    if (!canTargetStructure(world, target, pilot) || !clearStructureShot(world, pilot, target, cfg)) return false;
  } else if (!wallPierce && lineBlockedByWalls(pilot.x, pilot.y, target.x, target.y,
      world.obstacles, cfg.melee ? 0 : radius)) return false;
  const angle = aimAtUnit(pilot, target, hero && !cfg.melee ? cfg.speed : 0);
  order.moved = world.simTime;
  return { throttle: 0, angle, attack: angle };
}

export function createMoveOrder(world, pilot, { x, y }, target = null) {
  if (!world || !pilot || pilot.dead || world._camPeek?.active || !Number.isFinite(x + y)) return null;
  const pool = target && pools.find(key => world[key]?.includes(target));
  if (target && (!pool || target.id == null || target.team === pilot.team)) return null;
  const goal = pool ? { x, y } : landing(world, pilot, x, y);
  if (!goal || Math.hypot(pilot.x - goal.x, pilot.y - goal.y) < 8) return null;
  return {
    ...goal, id: pilot.id, team: pilot.team, deaths: pilot.deaths,
    pool, targetId: target?.id,
    lifetime: Math.max(15, 6 + Math.hypot(goal.x - pilot.x, goal.y - pilot.y) / 80),
    issued: world.simTime, moved: world.simTime, fromX: pilot.x, fromY: pilot.y,
  };
}

export function steerToOrder(world, pilot, order) {
  if (!world || !pilot || pilot.dead || pilot.id !== order.id || pilot.team !== order.team ||
      pilot.deaths !== order.deaths || pilot.recallTimer > 0) return null;
  const elapsed = world.simTime - order.issued;
  if (elapsed < 0 || (!order.pool && elapsed > order.lifetime)) return null;
  if (order.pool) {
    const action = pursuit(world, pilot, order);
    if (action !== false) return action;
  }
  const remaining = Math.hypot(order.x - pilot.x, order.y - pilot.y);
  if (remaining <= 7) return null;
  // Give a moving ally time to clear the path. Never run in place indefinitely.
  if (Math.hypot(pilot.x - order.fromX, pilot.y - order.fromY) > 9) {
    order.fromX = pilot.x;
    order.fromY = pilot.y;
    order.moved = world.simTime;
  } else if (world.simTime - order.moved > 1.3) return null;
  // Route with the latest wall mask on every step, including after a repair.
  return { angle: approachAngle(world, pilot, order), throttle: clamp(remaining / 54, .22, 1) };
}
