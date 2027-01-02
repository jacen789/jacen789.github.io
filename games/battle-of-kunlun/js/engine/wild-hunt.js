import { recordNote } from '../core/battle-log.js';
import { walkingStride } from '../core/water-surface.js';
import { awaken } from './impulse.js';
import { publishField, leaveCue } from '../core/field-events.js';
import { exposedReach } from '../core/river-current.js';
import { feedingChannel, GRAZE_RADIUS } from '../core/wild-habits.js';
import { HEAD_R, WORLD_W } from '../core/constants.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { hasWaterPath, holdsGround, isOnWater } from '../core/valley.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import {
  alertRadius, BOSS_ROAM_RADIUS, campGround, inWildStrike, nestKeeper, waveConnected,
  WILD_GROUND_BONUS_SECONDS, WILD_IMPACT_SECONDS, WILD_STRIKES,
} from '../core/wild-strike.js';
import { queuePulseKnockback } from './unit-motion.js';
import { damageMech } from './damage.js';
import { damageMinion } from './minions.js';

function seen(world, camp, hero) {
  if (isMechIntangible(hero) || world.isMechStealthedFrom?.(hero, -1)) return false;
  if (camp.kind === 'heluo') return hasWaterPath(world, camp, hero);
  return !lineBlockedByWalls(camp.x, camp.y, hero.x, hero.y, world.obstacles);
}

function lockTarget(camp, id) {
  if (camp.aggroTargetId === id) return;
  if (camp.firstDelay && !camp.aggroTargetId) camp.atkCd = Math.max(camp.atkCd, camp.firstDelay);
  camp.habit = null;
  camp.aggroTargetId = id;
  camp.songUntil = 0;
}

// A hit draws the whole family, but only the victim credits this hunter.
// Each animal checks cover again from its own feet before taking a step.
export function alertNest(world, victim, attacker) {
  const keeper = nestKeeper(world, victim);
  const range = Math.hypot(attacker.x - keeper.homeX, attacker.y - keeper.homeY);
  const reply = range > keeper.leashDist ? Math.min(range + 32, keeper.leashDist * 2) : 0;
  for (const animal of world.neutrals) {
    if (animal !== victim && (animal !== keeper && animal.parentId !== keeper.id ||
        !animal.alive || animal.returning || !seen(world, animal, attacker))) continue;
    lockTarget(animal, attacker.id);
    animal.replyRadius = reply;
    animal.settleTimer = 0;
    animal.combatDelay = 4.5;
    if (!animal.isBoss) animal.hunterTeam = attacker.kind !== 'bot' ? attacker.team : null;
  }
}

// Keep an intruder until it leaves the territory. A shot from outside
// earns a brief reply, never permission to drag a camp down the lane.
export function watchTerritory(world, camp, offset) {
  const leash = camp.leashDist;
  if (offset > leash) camp.returning = true;
  if (camp.returning) {
    if (offset > .25) return null;
    camp.returning = false;
    // A forced reset can leave the hero pressed to the returning animal.
    // Let them step away; a new attack ends this grace immediately.
    camp.settleTimer = 2.6;
  }
  if (camp.settleTimer > 0) return null;
  const keeper = nestKeeper(world, camp);
  const current = camp.aggroTargetId && world.getMechById?.(camp.aggroTargetId);
  if (current) {
    const range = camp.combatDelay > 0 && camp.replyRadius ? camp.replyRadius : leash;
    if (Math.hypot(current.x - keeper.homeX, current.y - keeper.homeY) <= range && seen(world, camp, current)) {
      return current;
    }
  }
  // Only the central guard opens a fight. Side positions must never
  // enlarge the alert ring into a road or reveal an intruder in cover.
  if (keeper !== camp) {
    const intruder = keeper.alive && keeper.aggroTargetId && world.getMechById(keeper.aggroTargetId);
    if (!intruder || !seen(world, camp, intruder) ||
        Math.hypot(intruder.x - keeper.homeX, intruder.y - keeper.homeY) > leash) return null;
    lockTarget(camp, intruder.id);
    return intruder;
  }
  if (world.practice?.roam) return null;
  let nearest = null;
  const calm = alertRadius(camp, camp.intrusionUntil > world.simTime) ** 2;
  if (!calm) return null;
  let best = alertRadius(camp, true) ** 2;
  for (const hero of world.mechs || []) {
    const d = (hero.x - camp.homeX) ** 2 + (hero.y - camp.homeY) ** 2;
    if (d >= best) continue;
    // A body can enter and leave the nest during the same shove.
    // A nearby attack wakes a sleeper too. Neither grants sight.
    if (d >= calm && !hero.impulse?.strong && !(hero.attackAnimTimer > 0 || hero.castAnimTimer > 0)) continue;
    if (!seen(world, camp, hero)) continue;
    nearest = hero;
    best = d;
  }
  if (nearest && (best >= calm || nearest.impulse?.strong)) awaken(world, camp, nearest);
  return nearest;
}

// Several animals can be pulled towards the same point at once. Sweep
// each step against their current feet, even when returning to the nest.
function neighborInPath(world, camp, x, y) {
  for (const other of world.neutrals) {
    if (other === camp || !other.alive) continue;
    const r = camp.r + other.r;
    if (Math.abs(x - other.x) > r + Math.abs(x - camp.x) ||
        Math.abs(y - other.y) > r + Math.abs(y - camp.y)) continue;
    if (pointToSegmentDistSq(other.x, other.y, camp.x, camp.y, x, y) < r * r - .0001) return other;
  }
  return null;
}

function clearGround(world, camp, x, y) {
  for (const tower of world.structures || []) {
    if (!tower.destroyed && (tower.x - x) ** 2 + (tower.y - y) ** 2 < (tower.r + camp.r) ** 2) return false;
  }
  // Do not round a corner that would send the direct return through rock.
  return !lineBlockedByWalls(camp.homeX, camp.homeY, x, y, world.obstacles, camp.r - .01);
}

function tryStep(world, camp, x, y, chasing) {
  if (chasing) {
    if (camp.kind === 'heluo' && !isOnWater(world, { x, y })) return false;
    const keeper = nestKeeper(world, camp);
    // A parent may forage farther than it pursues a target. If combat
    // starts on the far side of that line, it may still step back in.
    const limit = camp.isBoss ? BOSS_ROAM_RADIUS : camp.parentId ? 206 :
      camp.hasYoung && camp.habit ? GRAZE_RADIUS : 92;
    const gap = (x - keeper.homeX) ** 2 + (y - keeper.homeY) ** 2;
    const inward = camp.hasYoung && gap < (camp.x - keeper.homeX) ** 2 + (camp.y - keeper.homeY) ** 2;
    if ((gap > limit ** 2 && !inward) ||
        (x - camp.homeX) ** 2 + (y - camp.homeY) ** 2 > camp.leashDist ** 2) return false;
    for (const hero of world.mechs || []) {
      if (holdsGround(hero) && (hero.x - x) ** 2 + (hero.y - y) ** 2 < (HEAD_R + camp.r) ** 2) return false;
    }
  }
  if (!clearGround(world, camp, x, y) ||
      lineBlockedByWalls(camp.x, camp.y, x, y, world.obstacles, camp.r - .01)) return false;
  camp.x = x;
  camp.y = y;
  return true;
}

export function moveAnimal(world, camp, dx, dy, chasing, remaining) {
  const length = Math.hypot(dx, dy);
  if (length > 0 && length < remaining) {
    const boost = Math.min(remaining / length, walkingStride(world, camp, dx / length, dy / length));
    dx *= boost;
    dy *= boost;
  }
  const x = camp.x + dx, y = camp.y + dy;
  const blocker = neighborInPath(world, camp, x, y);
  if (!blocker) return tryStep(world, camp, x, y, chasing);
  if (camp.pushTime > 0) return false;
  // Brush past a nestmate along the nearer tangent. In a head-on tie
  // both choose their own right, so a mirrored pair can trade places.
  const rx = camp.x - blocker.x, ry = camp.y - blocker.y;
  const gap = Math.hypot(rx, ry);
  const side = rx * dy - ry * dx < -.001 ? -1 : 1;
  const step = Math.hypot(dx, dy) / gap;
  const tx = camp.x - ry * step * side, ty = camp.y + rx * step * side;
  return !neighborInPath(world, camp, tx, ty) && tryStep(world, camp, tx, ty, chasing);
}

// The patrol stays inside the fixed territory. Mirrored shoals keep the
// same rhythm. A forced landing on shore still takes the normal way home.
export function swimBend(world, camp, dt) {
  if (camp.kind !== 'heluo') return false;
  // A shoal caught by the retreat stays in the exposed silt. A passing
  // stream can free it without moving the nest or changing its leash.
  if (!isOnWater(world, camp)) return exposedReach(world.dryBanks, camp.x, camp.y);
  if (camp.returning || camp.combatDelay > 0) return false;
  const sign = camp.homeX < WORLD_W / 2 ? 1 : -1;
  const phase = (world.simTime || 0) * .68 + Math.abs(camp.homeX - WORLD_W / 2) * .008;
  const along = Math.cos(phase) * 23, across = Math.sin(phase) * 17;
  let x = sign * (along - across), y = sign * (along + across);
  const food = world.weather?.foraging;
  if (food > 0) {
    // Only shoals near a tributary follow the last run-off. A bank
    // laid across the channel cuts them off, without moving the nest.
    const pool = feedingChannel(camp)?.pool;
    if (pool && hasWaterPath(world, camp, pool)) {
      const gap = Math.hypot(pool.x - camp.homeX, pool.y - camp.homeY);
      x = x * (1 - .55 * food) + (pool.x - camp.homeX) / gap * 72 * food;
      y = y * (1 - .55 * food) + (pool.y - camp.homeY) / gap * 72 * food;
    }
  }
  const dx = camp.homeX + x - camp.x;
  const dy = camp.homeY + y - camp.y;
  const gap = Math.max(.01, Math.hypot(dx, dy));
  const fraction = Math.min(1, 34 * dt / gap);
  moveAnimal(world, camp, dx * fraction, dy * fraction, true, gap);
  return true;
}

// Survivors can be standing over a respawn point. Leave their active
// attacks untouched and re-enter on the nearest clear side of the nest.
export function placeAtNest(world, camp) {
  const { homeX, homeY } = camp;
  if (!Number.isFinite(homeX) || !Number.isFinite(homeY)) return;
  // Rotate the search with the nest so a tie resolves the same way
  // in either side's view, including when the two young trade places.
  const sign = homeX <= WORLD_W / 2 ? 1 : -1;
  for (let d = 0; d <= 96; d += 8) {
    for (let i = 0; i < (d ? 12 : 1); i++) {
      const x = homeX + sign * d * Math.cos(i * Math.PI / 6), y = homeY + sign * d * Math.sin(i * Math.PI / 6);
      if (world.neutrals.some(n => n !== camp && n.alive && (x - n.x) ** 2 + (y - n.y) ** 2 < (n.r + camp.r) ** 2)) continue;
      if (!clearGround(world, camp, x, y)) continue;
      camp.x = x;
      camp.y = y;
      return;
    }
  }
}

function approach(world, camp, target, dt, skill) {
  let dx = target.x - camp.x, dy = target.y - camp.y;
  let gap = Math.hypot(dx, dy);
  if (gap <= skill.reach) return false;
  let travel = gap - skill.reach;
  if (camp.kind === 'young_ape') {
    // Run at the near shoulder, leaving a lane for the adult and a
    // way out behind the hero. The hand still has to reach the hero.
    const keeper = nestKeeper(world, camp);
    const rx = keeper.homeX - target.x, ry = keeper.homeY - target.y;
    const fx = camp.homeX - keeper.homeX, fy = camp.homeY - keeper.homeY;
    const cross = rx * fy - ry * fx;
    const side = (Math.abs(cross) > .001 ? cross : rx * fx + ry * fy) < 0 ? -1 : 1;
    const angle = Math.atan2(ry, rx) + side * .94;
    dx += Math.cos(angle) * (skill.reach - 2);
    dy += Math.sin(angle) * (skill.reach - 2);
    gap = travel = Math.hypot(dx, dy);
  }
  const step = Math.min(skill.speed * dt, travel);
  if (step <= .01) return false;
  if (!moveAnimal(world, camp, dx * step / gap, dy * step / gap, true, travel)) return false;
  camp.chasing = true;
  return true;
}

// One footprint per animal. Lure the attack, then leave the impact
// point. Even a miss changes the ground for both teams. The larger
// shallow edge is harmless and persists when the animal is defeated.
export function wildFootprint(kind, originCamp, { x, y }) {
  const skill = WILD_STRIKES[kind];
  return {
    team: -1, originCamp, artId: kind, kind: skill.field, x, y,
    radius: skill.groundRadius, delay: 0, life: skill.duration, maxLife: skill.duration,
  };
}

export function changeBank(world, camp, { x, y } = camp.strike) {
  if (lineBlockedByWalls(camp.x, camp.y, x, y, world.obstacles)) return;
  const ground = wildFootprint(camp.kind, camp.id, { x, y });
  const index = world.zones.findIndex(z => z.originCamp === camp.id);
  if (index < 0) world.zones.push(ground);
  else world.zones[index] = ground;
  return ground;
}

// Keep the age and position of the last real strike. A kill during a
// windup cannot resolve it, revive a spent patch or undo a newer bank.
export function prolongGround(world, camp) {
  const ground = campGround(world, camp);
  if (!ground || ground.maxLife !== WILD_STRIKES[camp.kind].duration) return;
  ground.life += WILD_GROUND_BONUS_SECONDS;
  ground.maxLife += WILD_GROUND_BONUS_SECONDS;
  publishField(world, 'linger', ground, WILD_GROUND_BONUS_SECONDS, camp);
}

function release(world, camp) {
  const skill = WILD_STRIKES[camp.kind];
  if (skill.field) changeBank(world, camp);
  if (camp.kind === 'heluo' && !waveConnected(world, camp)) {
    camp.strike = null;
    return;
  }
  const hits = unit => inWildStrike(camp, unit, world) &&
    !lineBlockedByWalls(camp.x, camp.y, unit.x, unit.y, world.obstacles);
  // Capture all contacts first. A shield can kill or displace the
  // attacker in the middle of the damage loop, after it has struck.
  const heroes = world.mechs.filter(m => !isMechIntangible(m) && hits(m));
  for (const unit of world.minions || []) {
    if (unit.alive && hits(unit)) damageMinion(world, unit, camp.atkDmg, -1);
  }
  for (const hero of heroes) {
    const hit = damageMech(world, hero, camp.atkDmg, null, `遭 ${camp.name} 击倒`, {
      ignoreBurstCap: true, dmgSource: 'env', fieldSource: 'wild', campKind: camp.kind, color: camp.color,
    });
    if (hit.dmg > 0) recordRetaliation(world, camp, hero);
    if (skill.push && hit.dmg > 0 && !hero.dead) {
      queuePulseKnockback(hero, camp, skill.push, Infinity, null, world);
    }
  }
}

export function recordRetaliation(world, camp, hero) {
  const keeper = nestKeeper(world, camp);
  if (!(keeper.intrusionUntil > world.simTime)) return;
  keeper.intrusionUntil = 0;
  publishField(world, 'retaliation', hero, 1, hero);
  const seen = leaveCue(world, 'retaliation', camp, hero);
  if (seen & (1 << hero.team)) recordNote(world, hero, 'retaliation');
}

export function advanceStrike(world, camp, dt) {
  const shot = camp.strike;
  const armed = shot.remaining > 0;
  shot.remaining -= dt;
  if (armed && shot.remaining <= 1e-8) {
    shot.remaining = Math.min(0, shot.remaining);
    release(world, camp);
  }
  if (shot.remaining <= -WILD_IMPACT_SECONDS) camp.strike = null;
}

export function engage(world, camp, target, dt) {
  const skill = WILD_STRIKES[camp.kind];
  if (approach(world, camp, target, dt, skill)) return;
  if (camp.atkCd > 0) return;
  if (camp.parentId) {
    if (Math.hypot(target.x - camp.x, target.y - camp.y) > camp.atkRange) return;
    const keeper = nestKeeper(world, camp);
    if (keeper.chasing && keeper.atkCd <= 0) return;
  }
  // Wait for the previous mark to resolve. Keeping this rule per nest
  // lets the player read one dodge at a time, even after a knockback.
  if (camp.hasYoung || camp.parentId) {
    const nest = camp.parentId ?? camp.id;
    for (const other of world.neutrals) {
      if (other.strike?.remaining > 0 && (other.parentId ?? other.id) === nest) return;
    }
  }
  camp.strike = { x: target.x, y: target.y, remaining: skill.windup };
  camp.atkCd = camp.atkInterval;
}
