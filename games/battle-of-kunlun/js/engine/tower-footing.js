import { BEAST_SPACING, HEAD_R, MECH_BASE_SPEED, SKILL_CONFIG, currentBasicAttack } from '../core/constants.js';
import { findNavNextWaypoint, GATE_ROUTE_MARGIN, siegeObstacles } from '../core/nav-graph.js';
import { lanePoint, laneProjection, onTowerRoad } from '../core/lanes.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { canTradeOutside, canTargetStructure, provokesTower, retreatBearing, towerCover, waitForCover } from '../core/siege.js';

// Look for a shorter way out of a visible lock before the next shot.
// Don't read masked scouts or force cloak: the gate tests sight again
// after motion and the dry exit is still safer in a close race.
export function veilStep(world, unit, cloud, threats) {
  if (!cloud || cloud.kind !== 'steam' || unit.id == null || unit.recallTimer > 0 ||
      world.hasSight?.(unit.team, cloud) === false || unit.dashTimer > 0 || unit.pulsePushTime > 0) return;
  const gate = world.structures?.find(g => !g.destroyed && g.team !== unit.team && g.lockedTargetId === unit.id);
  if (!gate || !(gate.atkCd > .045) || world.hasSight?.(unit.team, gate) === false) return;
  const wait = (unit.combatDelay || 0) - (SKILL_CONFIG.outOfCombatDelay - SKILL_CONFIG.revealSeconds);
  const timeLeft = Math.min(gate.atkCd, cloud.life) - .04;
  if (wait >= timeLeft || unit.voltStunTimer > 0) return;
  const dx = cloud.x - unit.x, dy = cloud.y - unit.y, d = Math.hypot(dx, dy);
  const step = Math.max(0, d - cloud.radius + 9);
  const outward = Math.hypot(unit.x - gate.x, unit.y - gate.y);
  if (step > MECH_BASE_SPEED * timeLeft || step >= gate.attackRange - outward ||
      (step && (dx * (unit.x - gate.x) + dy * (unit.y - gate.y) < -d * outward * .12))) return;
  const x = unit.x + dx * (step / (d || 1)), y = unit.y + dy * (step / (d || 1));
  if (lineBlockedByWalls(unit.x, unit.y, x, y, world.obstacles, HEAD_R) ||
      threats.blockers.some(m => (m.x - x) ** 2 + (m.y - y) ** 2 < BEAST_SPACING ** 2)) return;
  for (const m of world.minions || []) {
    if (m.team !== unit.team && m.alive && (m.x - x) ** 2 + (m.y - y) ** 2 <= 180 ** 2 &&
        world.hasSight?.(unit.team, m) !== false) return;
  }
  return { angle: step ? Math.atan2(dy, dx) : unit.angle, throttle: step ? 1 : 0,
    attack: false, skill1: false, skill2: false, phase: false, reason: '借雾断锁' };
}

// A retreat can begin behind the enemy gate. The gun drops its lock on
// the first step out, but the direct line home still crosses the ring.
// Use the same corner graph as a cross-lane approach until clear of it.
export function routePastGate(world, unit, goal, state, threats) {
  const retreat = goal.kind === 'fountain' || goal.kind === 'withdraw';
  if (goal.dist < 160 || !world.structures) return;
  let gate = null, nearest = 220;
  for (const s of world.structures) {
    if (s.kind !== 'turret' || s.team === unit.team || s.destroyed) continue;
    const r = s.attackRange, dx = s.x - unit.x, dy = s.y - unit.y;
    if (dx * dx + dy * dy > (r + nearest) ** 2 ||
        dx * (goal.x - unit.x) + dy * (goal.y - unit.y) <= 0 ||
        (goal.x - s.x) ** 2 + (goal.y - s.y) ** 2 < (r + HEAD_R) ** 2 ||
        pointToSegmentDistSq(s.x, s.y, unit.x, unit.y, goal.x, goal.y) > (r + 65) ** 2) continue;
    if (!retreat && towerCover(world, s) && !provokesTower(world, s, unit)) continue;
    gate = s;
    nearest = Math.hypot(dx, dy) - r;
  }
  if (!gate) {
    state.exiting = null;
    return;
  }
  // After dodging a ground warning, a retreat needs room for a full
  // turn before following the next tangent. Otherwise the next step
  // can alternate between the gun's rim and the opposite side of it.
  const margin = retreat ? BEAST_SPACING : BEAST_SPACING / 2;
  const now = world.simTime || 0;
  const corner = state.aroundGate;
  const tangent = corner && corner.until > now &&
    Math.hypot(corner.x - goal.x, corner.y - goal.y) <= 82;
  if (nearest < (tangent ? GATE_ROUTE_MARGIN : margin / 2) || (state.exiting === gate && nearest < margin)) {
    state.exiting = gate;
    const away = Math.atan2(unit.y - gate.y, unit.x - gate.x);
    return { angle: retreatBearing(world, gate, unit, away, margin + 6), throttle: 1 };
  }
  state.exiting = null;
  const walls = siegeObstacles(world, unit, goal);
  let point = corner?.point;
  if (!tangent || corner.walls !== walls ||
      Math.hypot(point.x - unit.x, point.y - unit.y) < 21 ||
      lineBlockedByWalls(unit.x, unit.y, point.x, point.y, walls, HEAD_R - .01)) {
    point = findNavNextWaypoint(unit.x, unit.y, goal.x, goal.y, walls);
    if (point.blockedByWall && (!point.viaGraph ||
        lineBlockedByWalls(unit.x, unit.y, point.x, point.y, walls, HEAD_R - .01))) return;
    state.aroundGate = { point, x: goal.x, y: goal.y, walls, until: now + .72 };
  }
  const angle = Math.atan2(point.y - unit.y, point.x - unit.x);
  const x = unit.x + Math.cos(angle) * 32, y = unit.y + Math.sin(angle) * 32;
  if (threats.blockers.some(b => (b.x - x) ** 2 + (b.y - y) ** 2 < BEAST_SPACING ** 2)) return;
  // Bots walk along their current heading while it turns. Brake at a
  // sharp corner before that step would carry them back into the ring.
  const turning = unit.kind === 'bot' && Math.cos(angle - unit.angle) < .18;
  return { angle, throttle: turning ? 0 : 1 };
}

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
function exposedGun(world, unit, state, assault, routing) {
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
  // A cross-lane route already sweeps every gun on the navigation
  // graph. Keep room for the bend, including a detour to the jade.
  const buffer = routing ? 6 : 36;
  const leaving = nearest && (gap < buffer || nearest.lockedTargetId === unit.id ||
    (state.leavingGun === nearest.id && gap < buffer + 6));
  state.leavingGun = leaving ? nearest.id : null;
  return nearest && { gun: nearest, leaving, gap };
}

// Preserve the component along the rim while easing off the inward
// component. Hold the open side when a chase points straight at the
// gate. An obstacle, warning or a deliberate lateral turn can override it.
function skirtGun(world, unit, state, threats, gun, inward, bend, across, dangerAt) {
  const now = world.simTime || 0;
  const sameTurn = state.skirting === gun.id && state.turnUntil > now;
  const side = sameTurn && Math.abs(across) < .8 ? state.turnSide : across < 0 ? -1 : 1;
  // Deflect outwards before giving up this side of the gate. The
  // opposite tangent would lead straight back into the next arrow.
  const spread = (Math.PI - bend) / 3;
  // With no firm lateral course either shoulder is fine. Prefer the
  // free tangent over a step straight back from the gate.
  const exits = dangerAt && Math.abs(across) > .65 ? [bend, bend + spread, bend + 2 * spread, Math.PI] : [bend];
  for (const sign of [side, -side]) for (const offset of exits) {
    if (offset === Math.PI && sign !== side) continue;
    const angle = inward + sign * offset;
    const x = unit.x + Math.cos(angle) * 54, y = unit.y + Math.sin(angle) * 54;
    if (lineBlockedByWalls(unit.x, unit.y, x, y, world.obstacles || [], HEAD_R - .01) ||
        threats.blockers.some(b => (b.x - x) ** 2 + (b.y - y) ** 2 < BEAST_SPACING ** 2) ||
        dangerAt?.({ x, y }) || (dangerAt && !canTradeOutside(world, unit, { x, y }, 0))) continue;
    state.skirting = gun.id;
    state.turnSide = sign;
    state.turnUntil = now + .22;
    return { angle, throttle: 1 };
  }
}

// The tree remembers who took the last shot, even after the lock
// drops. Hand the next one to a fresh wave instead of stepping back in.
function relayAtTree(world, unit, goal, attackAim, canFire) {
  const tree = goal.structObj;
  if (tree.lastTargetId !== unit.id || !(tree.heatResetTimer > 0)) return;
  const angle = Math.atan2(tree.y - unit.y, tree.x - unit.x);
  if (tree.targetHeatStacks || unit.hp < unit.maxHp * .58) {
    if (goal.dist < tree.attackRange + HEAD_R) {
      return { angle: retreatBearing(world, tree, unit, angle + Math.PI), throttle: 1, reason: '退出射程' };
    }
    if (goal.dist < tree.attackRange + 2 * HEAD_R) {
      return { angle: attackAim ?? angle, throttle: 0, reason: '避开木禾连击' };
    }
  } else if (canFire && Number.isFinite(attackAim)) {
    return { angle: attackAim, throttle: 0 };
  }
}

export function towerFooting(world, unit, state, strat, steering, threats, attackAim, inReach, dangerAt) {
  const warning = Boolean(dangerAt);
  const goal = strat.target;
  const target = goal?.kind === 'siege_turret' ? goal.structObj : null;
  const lead = target && unit.role === 'warrior' && threats.allies.some(a => a.dist < 280);
  const wait = target && waitForCover(world, target, unit, { lead, rejoining: goal.rejoining });
  if (wait?.throttle) return { ...wait, reason: '退出射程' };
  const boundary = exposedGun(world, unit, state, lead && !wait ? target : null, goal.rejoining);
  if (boundary) {
    const { gun, leaving, gap } = boundary;
    const inward = Math.atan2(gun.y - unit.y, gun.x - unit.x);
    if (leaving) {
      return { angle: retreatBearing(world, gun, unit, inward + Math.PI), throttle: 1, reason: '退出射程' };
    }
    // Once a defender is in range at an exposed rim, shoot from here.
    // A step behind a rock costs the shot, not the footing. Only the
    // expiry and gate survive; no hidden target or bearing is retained.
    if (!goal.rejoining && !warning && !strat.kiting &&
        (goal.kind === 'intercept' || target)) {
      const now = world.simTime || 0;
      if (inReach && Number.isFinite(attackAim)) {
        state.heldGate = gun.id;
        state.holdUntil = now + .22;
        return { angle: attackAim, throttle: 0 };
      }
      if (state.heldGate === gun.id && now < state.holdUntil) {
        return { angle: unit.angle, throttle: 0 };
      }
    }
    // A hard distance cutoff made an inward dodge turn back again on
    // the very next step outside. Leave room for a short curve instead.
    const delta = steering.angle - inward;
    // The destination can change while a phasing hunter keeps chasing
    // a defender under the old gate. Limit the actual step, even when
    // the distant waypoint appears to be safely outside the ring.
    const margin = goal.rejoining ? 15 : 52;
    const limit = Math.max(-.13, (gap - margin) / 62);
    if (Math.cos(delta) > limit) {
      if (!warning && !strat.kiting && inReach && Number.isFinite(attackAim)) {
        return { angle: attackAim, throttle: 0 };
      }
      if (!wait || warning || strat.kiting) {
        // Follow the escort route, not the momentary bearing of a dodge.
        const course = goal.kind === 'escort' && Number.isFinite(strat.desiredAngle) ? strat.desiredAngle - inward : delta;
        const step = skirtGun(world, unit, state, threats, gun, inward, Math.acos(limit), Math.sin(course), dangerAt);
        if (step) return step;
        // In a blocked alley take the shot from safety. An ongoing
        // warning still needs an exit farther out than our current feet.
        if (gap >= 52 && inReach && !dangerAt?.(unit)) return { angle: attackAim ?? unit.angle, throttle: 0 };
        const angle = retreatBearing(world, gun, unit, inward + Math.PI, gap + 42);
        return { angle, throttle: 1, reason: '退出射程' };
      }
    }
  }
  if (!boundary && goal.kind === 'siege_base' && !warning && strat.nearestOppDist > 500 && !inReach) {
    const step = relayAtTree(world, unit, goal, attackAim, strat.canShootStructure);
    if (step) return step;
    // A clear shot from the second row is better than squeezing
    // past the frontliner to reach a theoretical firing distance.
    if (strat.canShootStructure && goal.dist > goal.structObj.attackRange + HEAD_R &&
        Number.isFinite(attackAim) && threats.blockers.some(b => b.team === unit.team)) {
      return { angle: attackAim, throttle: 0 };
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
