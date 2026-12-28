import { BEAST_SPACING, HEAD_R, currentBasicAttack } from '../core/constants.js';
import { lanePoint, laneProjection, onTowerRoad } from '../core/lanes.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { canTargetStructure, provokesTower, retreatBearing, towerCover, waitForCover } from '../core/siege.js';

// A stationary ally can fill the first rank. Skirt that ally towards
// an open firing position on the stone, keeping the side once chosen.
// A single point avoids alternating between the lane and tower axes.
function joinRank(world, unit, tower, state, blockers) {
  const walls = world.obstacles || [];
  let spot = state.firingSpot;
  const allies = blockers.filter(b => b.team === unit.team && b.lastSpeed < 12);
  if (!allies.length) return;
  const free = p => allies.every(b => (b.x - p.x) ** 2 + (b.y - p.y) ** 2 >= (BEAST_SPACING + 4) ** 2);
  if (!spot || spot.tower !== tower.id || !free(spot)) {
    const lane = tower.lane;
    const center = laneProjection(tower, lane, unit.team).along;
    const side = laneProjection(unit, lane, unit.team).along > center ? 1 : -1;
    const radius = Math.min(tower.attackRange - 24, currentBasicAttack(unit).range * .88 + tower.r);
    let best = Infinity;
    spot = null;
    for (const across of [0, -48, 48, -98, 98]) {
      const p = lanePoint(lane, unit.team, center + side * Math.sqrt(radius ** 2 - across ** 2), across);
      const d = Math.hypot(p.x - unit.x, p.y - unit.y);
      if (d >= best || !onTowerRoad(tower, p) || !free(p) ||
          lineBlockedByWalls(p.x, p.y, tower.x, tower.y, walls, HEAD_R - .01) ||
          lineBlockedByWalls(p.x, p.y, unit.x, unit.y, walls, HEAD_R - .01)) continue;
      best = d;
      spot = { ...p, tower: tower.id };
    }
    state.firingSpot = spot;
  }
  if (!spot) return;
  const dx = spot.x - unit.x, dy = spot.y - unit.y;
  const d = Math.hypot(dx, dy);
  if (d < HEAD_R) return;
  let angle = Math.atan2(dy, dx);
  let closest = Infinity;
  for (const b of allies) {
    const gap = Math.hypot(b.x - unit.x, b.y - unit.y);
    if (gap >= closest || pointToSegmentDistSq(b.x, b.y, unit.x, unit.y, spot.x, spot.y) > (BEAST_SPACING + 3) ** 2) continue;
    closest = gap;
    const toward = Math.atan2(b.y - unit.y, b.x - unit.x);
    const turn = Math.sin(Math.atan2(dy, dx) - toward) < 0 ? -1 : 1;
    angle = toward + turn * Math.asin(Math.min(1, (BEAST_SPACING + 6) / gap));
  }
  const x = unit.x + Math.cos(angle) * Math.min(d, 58);
  const y = unit.y + Math.sin(angle) * Math.min(d, 58);
  if (lineBlockedByWalls(unit.x, unit.y, x, y, walls, HEAD_R - .01) ||
      world.structures.some(s => s !== tower && !s.destroyed && s.team !== unit.team &&
        Math.hypot(s.x - x, s.y - y) <= s.attackRange + HEAD_R)) return;
  return { angle, throttle: 1, reason: '错身攻门' };
}

// The lock vanishes on the very first step outside. With a fixed turn
// speed that is too early to resume a chase. Leave room to turn even if
// another order wins between two shots. A genuine screen frees the lane.
function exposedGun(world, unit, state, assault) {
  let nearest = null, gap = Infinity;
  for (const gun of world.structures || []) {
    if (gun.destroyed || gun.kind !== 'turret' || gun.team === unit.team) continue;
    const dx = unit.x - gun.x, dy = unit.y - gun.y;
    if (dx * dx + dy * dy > (gun.attackRange + 86) ** 2) continue;
    const locked = gun.lockedTargetId === unit.id;
    const edge = Math.hypot(dx, dy) - gun.attackRange;
    if (!locked && (edge >= gap || lineBlockedByWalls(gun.x, gun.y, unit.x, unit.y, world.obstacles || []))) continue;
    if (!provokesTower(world, gun, unit) && (gun === assault || (!locked && towerCover(world, gun)))) continue;
    gap = edge;
    nearest = gun;
    if (locked) break;
  }
  const leaving = nearest && (gap < HEAD_R + 5 || nearest.lockedTargetId === unit.id ||
    (state.leavingGun === nearest.id && gap < 42));
  state.leavingGun = leaving ? nearest.id : null;
  return nearest && { gun: nearest, leaving, gap };
}

export function towerFooting(world, unit, state, strat, steering, threats, attackAim, inReach, warning) {
  const goal = strat.target;
  const target = goal?.kind === 'siege_turret' ? goal.structObj : null;
  const lead = target && unit.role === 'warrior' && threats.allies.some(a => a.dist < 280);
  const wait = target && waitForCover(world, target, unit, { lead, rejoining: goal.rejoining });
  if (wait?.throttle) return { ...wait, reason: '退出射程' };
  const boundary = exposedGun(world, unit, state, lead && !wait ? target : null);
  if (boundary) {
    const { gun, leaving, gap } = boundary;
    const inward = Math.atan2(gun.y - unit.y, gun.x - unit.x);
    if (leaving) {
      return { angle: retreatBearing(world, gun, unit, inward + Math.PI), throttle: 1, reason: '退出射程' };
    }
    // A signal, a moving defender or a lateral dodge may still point
    // inward. A valid shot does not require following a unit under cover.
    if (!goal.rejoining && gap < 57 && Math.cos(steering.angle - inward) > .14) {
      if (!warning && !strat.kiting && inReach && Number.isFinite(attackAim)) {
        return { angle: attackAim, throttle: 0 };
      }
      if (!wait || warning || strat.kiting) {
        const now = world.simTime || 0;
        const sameTurn = state.skirting === gun.id && state.turnUntil > now;
        const side = sameTurn ? state.turnSide : Math.sin(steering.angle - inward) < 0 ? -1 : 1;
        const angle = inward + side * 1.72;
        const x = unit.x + Math.cos(angle) * 64, y = unit.y + Math.sin(angle) * 64;
        if (!lineBlockedByWalls(unit.x, unit.y, x, y, world.obstacles || [], HEAD_R - .01)) {
          if (!sameTurn) {
            state.skirting = gun.id;
            state.turnSide = side;
            state.turnUntil = now + .22;
          }
          return { angle, throttle: 1 };
        }
        return { angle: inward + Math.PI, throttle: 1, reason: '退出射程' };
      }
    }
  }
  if (!wait && target?.lane && !boundary && !warning && strat.nearestOppDist > 500 &&
      goal.dist < target.attackRange + 132 && !goal.rejoining && threats.blockers.length &&
      towerCover(world, target) && target.lockedTargetId !== unit.id) {
    if (strat.canShootStructure && canTargetStructure(world, target, unit) && Number.isFinite(attackAim)) {
      return { angle: attackAim, throttle: 0 };
    }
    const step = joinRank(world, unit, target, state, threats.blockers);
    if (step) return step;
  } else state.firingSpot = null;
  if (wait && !strat.kiting && !warning) return { ...wait, reason: '等兵进圈' };
  return null;
}
