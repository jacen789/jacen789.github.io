import { windReach } from '../core/river-weather.js';
import { enterCombat, hiddenInAir } from '../core/team-sight.js';
import { recordNote } from '../core/battle-log.js';
import { BOSS_ROAM_RADIUS } from '../core/wild-strike.js';
import { ledByFang } from '../core/battle-guide.js';
import { shareExperience } from './progression.js';
import { isSameTeam, teamPalette } from '../core/roster.js';
import {
  MATCH_DAY_SECONDS, COMBAT_DEPTH_CONFIG, STONE_SOURCE, STONE_SPEED, ARENA_OBSTACLES, ARENA_TURRETS,
  HEAD_R, laneHalfWidth, LANES, MINION_ALERT_RADIUS, MINION_INTERCEPT_LIMIT, MINION_STRIKE_SECONDS,
  TEAM_BLUE, TEAM_RED, WORLD_H, WORLD_W,
} from '../core/constants.js';
import { canMarchFast, canSiegeFrom, lanePoint, laneProjection, MARCH_SPEED, openRoadSpeed } from '../core/lanes.js';
import { attackCountdown, clamp, closestPointOnSegment, lineBlockedByWalls, raycastWallHit, solveBallisticIntercept } from '../core/math.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { getFrostRadius, holdsGround, isOnWater, zoneContains } from '../core/valley.js';

const WAVE_SIZE = LANES.length * 6;
export const MAX_MINIONS = WAVE_SIZE * 4;
// Dispatch sets the next departure once. A sunrise cannot double the wave.
function waveInterval(elapsed) {
  if (elapsed < MATCH_DAY_SECONDS) return 24;
  return elapsed < COMBAT_DEPTH_CONFIG.overdrivePhaseSec ? 18 : 12;
}
export const minionHealth = ranged => ranged ? 80 : 146;

export function resetLane(world) {
  world.minions = [];
  world.wave = 0;
  world.nextWave = 0;
}

const towerProgress = new Map(ARENA_TURRETS.map(s => [s.id, laneProjection(s, s.lane, s.team).along]));

function formationPoint(world, unit, along) {
  let across = unit.file * 42;
  for (const s of world.structures || []) {
    if (s.lane !== unit.lane || s.team !== unit.team || s.destroyed) continue;
    const delta = Math.abs(along - towerProgress.get(s.id));
    const clearance = s.r + unit.r + 9;
    if (delta > clearance * 2.5) continue;
    const bend = Math.min(1, (2.5 * clearance - delta) / (1.5 * clearance));
    across += ((unit.file || 1) * clearance - across) * bend;
  }
  return lanePoint(unit.lane, unit.team, along, across);
}

function clampMinionFootprint(world, unit) {
  const rad = unit.r || 16;
  const minB = rad + 6;
  unit.x = clamp(unit.x, minB, WORLD_W - minB);
  unit.y = clamp(unit.y, minB, WORLD_H - minB);
  const obstacles = world.obstacles || ARENA_OBSTACLES;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (!obs) continue;
    const x1 = Number.isFinite(obs.x1) ? obs.x1 : obs.x;
    const y1 = Number.isFinite(obs.y1) ? obs.y1 : obs.y;
    const x2 = Number.isFinite(obs.x2) ? obs.x2 : x1;
    const y2 = Number.isFinite(obs.y2) ? obs.y2 : y1;
    const minD = (obs.r || 28) + rad;
    const pt = closestPointOnSegment(unit.x, unit.y, x1, y1, x2, y2);
    const dx = unit.x - pt.x, dy = unit.y - pt.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < minD * minD) {
      const d = Math.sqrt(d2);
      const nx = d > 1e-4 ? dx / d : 1;
      const ny = d > 1e-4 ? dy / d : 0;
      unit.x = clamp(pt.x + nx * minD, minB, WORLD_W - minB);
      unit.y = clamp(pt.y + ny * minD, minB, WORLD_H - minB);
    }
  }
  for (const s of world.structures || []) {
    if (!s || s.destroyed) continue;
    const minD = (s.r || 36) + rad;
    const dx = unit.x - s.x, dy = unit.y - s.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < minD * minD) {
      const d = Math.sqrt(d2);
      const nx = d > 1e-4 ? dx / d : 1;
      const ny = d > 1e-4 ? dy / d : 0;
      unit.x = clamp(s.x + nx * minD, minB, WORLD_W - minB);
      unit.y = clamp(s.y + ny * minD, minB, WORLD_H - minB);
    }
  }
}

function skirtSolidBodies(world, unit, moveDirX = 0, moveDirY = 0) {
  const rad = unit.r || 16;
  const pushAround = (bx, by, br) => {
    const minD = br + rad;
    const dx = unit.x - bx, dy = unit.y - by;
    const d2 = dx * dx + dy * dy;
    if (d2 >= minD * minD) return false;
    const d = Math.sqrt(d2);
    let nx, ny;
    if (d > 1e-4) {
      nx = dx / d;
      ny = dy / d;
      // Bias slightly toward the tangent of forward travel so soldiers flow smoothly past a standing hero
      const cross = moveDirX * dy - moveDirY * dx;
      const side = cross >= 0 ? 1 : -1;
      const tx = -moveDirY * side, ty = moveDirX * side;
      const tl = Math.hypot(nx + tx * 0.38, ny + ty * 0.38) || 1;
      nx = (nx + tx * 0.38) / tl;
      ny = (ny + ty * 0.38) / tl;
    } else {
      nx = -moveDirY || 1;
      ny = moveDirX || 0;
    }
    unit.x = bx + nx * minD;
    unit.y = by + ny * minD;
    return true;
  };
  let moved = false;
  for (const hero of world.mechs || []) {
    if (!hero || !holdsGround(hero)) continue;
    if (pushAround(hero.x, hero.y, HEAD_R)) moved = true;
  }
  for (const camp of world.neutrals || []) {
    if (!camp || !camp.alive) continue;
    if (pushAround(camp.x, camp.y, camp.r || 26)) moved = true;
  }
  if (moved) clampMinionFootprint(world, unit);
  return moved;
}

function syncAnchor(world, unit) {
  const { along } = laneProjection(unit, unit.lane, unit.team);
  const base = formationPoint(world, unit, along);
  unit.along = along;
  unit.driftX = unit.x - base.x;
  unit.driftY = unit.y - base.y;
  unit.anchorX = unit.x;
  unit.anchorY = unit.y;
}

function deployAt(world, unit, along, decay = 1) {
  const prevX = unit.x, prevY = unit.y;
  const base = formationPoint(world, unit, along);
  const driftX = (unit.driftX || 0) * decay;
  const driftY = (unit.driftY || 0) * decay;
  const x = base.x + driftX;
  const y = base.y + driftY;
  const distance = Number.isFinite(prevX) ? Math.hypot(x - prevX, y - prevY) : 0;
  if (distance > 1e-5) {
    unit.dirX = (x - prevX) / distance;
    unit.dirY = (y - prevY) / distance;
  }
  unit.along = along;
  unit.driftX = Math.abs(driftX) < 0.05 ? 0 : driftX;
  unit.driftY = Math.abs(driftY) < 0.05 ? 0 : driftY;
  unit.x = x;
  unit.y = y;
  unit.anchorX = x;
  unit.anchorY = y;
}

export function slowMinion(unit, duration) {
  if (!unit || unit.kind !== 'minion' || !unit.alive || !(duration > 0)) return false;
  unit.slowTimer = Math.max(unit.slowTimer || 0, duration);
  return true;
}

export function pushMinion(world, unit, source, strength, radius = Infinity) {
  if (!world || !unit || unit.kind !== 'minion' || !unit.alive || !source || !strength) return false;
  if (world.zones?.some(z => z.kind === 'ward' && z.team === unit.team && zoneContains(z, unit))) return false;
  const dx = unit.x - source.x;
  const dy = unit.y - source.y;
  const dist2 = dx * dx + dy * dy;
  if (dist2 > radius * radius + 1e-8) return false;
  let angle = dist2 > 1e-8 ? Math.atan2(dy, dx) : (Number.isFinite(source.angle) ? source.angle : 0);
  const wet = isOnWater(world, unit);
  let reach = Math.abs(strength) * 0.82 * (wet ? 1.6 : 1);
  if (strength < 0) {
    if (dist2 < 1e-8) return false;
    angle = Math.atan2(-dy, -dx);
    reach = Math.min(reach, Math.max(0, Math.sqrt(dist2) - (unit.r || 16) * 0.5));
  }
  if (reach <= 0.5) return false;
  const rad = unit.r || 16;
  const obstacles = world.obstacles || ARENA_OBSTACLES;
  const solidStructures = (world.structures || []).filter(s => s && !s.destroyed);
  const hit = raycastWallHit(unit.x, unit.y, angle, reach, [...obstacles, ...solidStructures], rad - 0.01);
  const minB = rad + 6;
  const endX = clamp(unit.x + Math.cos(angle) * hit.dist, minB, WORLD_W - minB);
  const endY = clamp(unit.y + Math.sin(angle) * hit.dist, minB, WORLD_H - minB);
  unit.pushX = endX - unit.x;
  unit.pushY = endY - unit.y;
  unit.pushTime = 0.2;
  unit.intercept = null;
  return true;
}

export function pushNeutral(world, camp, source, strength, radius = Infinity) {
  if (!world || !camp || camp.kind === 'minion' || !camp.alive || !source || !strength) return false;
  const dx = camp.x - source.x;
  const dy = camp.y - source.y;
  const dist2 = dx * dx + dy * dy;
  if (dist2 > radius * radius + 1e-8) return false;

  const rad = camp.r || 26;
  let angle = dist2 > 1e-8 ? Math.atan2(dy, dx) : (Number.isFinite(source.angle) ? source.angle : 0);
  const isBoss = Boolean(camp.isBoss || camp.kind === 'tyrant' || camp.kind === 'overlord');
  const scale = isBoss ? 0.35 : 0.78;
  const wet = isOnWater(world, camp);
  let reach = Math.abs(strength) * scale * (wet ? 1.6 : 1);
  if (strength < 0) {
    if (dist2 < 1e-8) return false;
    angle = Math.atan2(-dy, -dx);
    const sourceR = Number.isFinite(source.r) ? source.r : (source.body ? HEAD_R : 0);
    const stopGap = sourceR > 0 ? sourceR + rad + 2 : rad * 0.5;
    reach = Math.min(reach, Math.max(0, Math.sqrt(dist2) - stopGap));
  }
  if (reach <= 0.5) return false;

  const obstacles = world.obstacles || ARENA_OBSTACLES;
  const solidStructures = (world.structures || []).filter(s => s && !s.destroyed);
  const hit = raycastWallHit(camp.x, camp.y, angle, reach, [...obstacles, ...solidStructures], rad - 0.01);
  let travel = hit.dist;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);

  const haltAtCircle = (bx, by, br) => {
    const rx = bx - camp.x;
    const ry = by - camp.y;
    const proj = rx * ux + ry * uy;
    if (proj <= 0) return;
    const spacing = br + rad;
    const perp2 = rx * rx + ry * ry - proj * proj;
    if (perp2 >= spacing * spacing - 1e-4) return;
    const stop = Math.max(0, proj - Math.sqrt(spacing * spacing - perp2) - 0.5);
    if (stop < travel) travel = stop;
  };
  for (const hero of world.mechs || []) {
    if (!hero || !holdsGround(hero)) continue;
    haltAtCircle(hero.x, hero.y, HEAD_R);
  }
  for (const other of world.neutrals || []) {
    if (!other || other === camp || !other.alive) continue;
    haltAtCircle(other.x, other.y, other.r || 26);
  }

  const minB = rad + 6;
  let endX = clamp(camp.x + ux * travel, minB, WORLD_W - minB);
  let endY = clamp(camp.y + uy * travel, minB, WORLD_H - minB);
  if (isBoss && Number.isFinite(camp.homeX) && Number.isFinite(camp.homeY)) {
    const hdx = endX - camp.homeX;
    const hdy = endY - camp.homeY;
    const hd = Math.hypot(hdx, hdy);
    if (hd > BOSS_ROAM_RADIUS) {
      endX = camp.homeX + (hdx / hd) * BOSS_ROAM_RADIUS;
      endY = camp.homeY + (hdy / hd) * BOSS_ROAM_RADIUS;
    }
  }
  if (Math.hypot(endX - camp.x, endY - camp.y) <= 0.4) return false;

  camp.pushX = endX - camp.x;
  camp.pushY = endY - camp.y;
  camp.pushTime = 0.2;
  camp.strike = null;
  camp.aoeWindup = 0;
  camp.chasing = false;
  camp.combatDelay = Math.max(camp.combatDelay || 0, 2.2);
  return true;
}

export function pushFieldTarget(world, target, source, strength, radius = Infinity) {
  if (!target) return false;
  return target.kind === 'minion'
    ? pushMinion(world, target, source, strength, radius)
    : pushNeutral(world, target, source, strength, radius);
}

function isMinionChilled(world, unit) {
  if ((unit.slowTimer || 0) > 0) return true;
  for (const caster of world.mechs || []) {
    if (!caster || caster.dead || !(caster.frostTimer > 0) || isSameTeam(caster, unit)) continue;
    const fR = getFrostRadius(caster) + (unit.r || 16);
    const dx = unit.x - caster.x, dy = unit.y - caster.y;
    if (dx * dx + dy * dy <= fR * fR) return true;
  }
  return false;
}

export function deployFormation(world, team, lead, lane = 'mid') {
  for (const file of [-1, 1, 0]) {
    const ranged = file === 0;
    const hp = minionHealth(ranged);
    const serial = (world.wave * WAVE_SIZE + LANES.indexOf(lane) * 6 + team * 3 + 1 + file) & 65535;
    const unit = {
      serial, kind: 'minion', id: 'wave_' + serial, team, lane, ranged, file,
      r: ranged ? 15 : 19, hp, maxHp: hp, alive: true, cooldown: 0, flash: 0,
      lastSpeed: 0, slowTimer: 0, pushX: 0, pushY: 0, pushTime: 0, driftX: 0, driftY: 0,
    };
    deployAt(world, unit, lead - (ranged ? 108 : 0), 0);
    world.minions.push(unit);
  }
}

export function deployWave(world) {
  world.wave++;
  world.nextWave = world.simTime + waveInterval(world.simTime);
  for (const lane of LANES) for (const team of [TEAM_BLUE, TEAM_RED]) {
    deployFormation(world, team, 212, lane);
  }
}

export function damageMinion(world, unit, amount, team, attacker = null) {
  if (!unit.alive || unit.team === team || !(amount > 0)) return 0;
  const dmg = Math.min(unit.hp, Math.max(1, Math.round(amount)));
  unit.hp -= dmg;
  enterCombat(unit);
  if (attacker && attacker.team !== unit.team && !attacker.dead) {
    enterCombat(attacker);
    for (const ally of world.minions) {
      if (ally.team !== unit.team || !ally.alive || ally.lane !== unit.lane) continue;
      if ((ally.x - unit.x) ** 2 + (ally.y - unit.y) ** 2 > MINION_ALERT_RADIUS ** 2) continue;
      ally.threatId = attacker.id;
      ally.threatUntil = world.simTime + 1.8;
    }
  }
  unit.alive = unit.hp > 0;
  if (!unit.alive) {
    world.spawnBurst?.(unit.x, unit.y, teamPalette(unit.team, world.getLocalMech?.()?.team).color, 7, 1);
    // Count the last hit even at long range. Passing behind the jungle
    // wall should not siphon the neighbouring lane's experience.
    const allies = (world.mechs || []).filter(ally => ally.team === team && !ally.dead &&
      (ally === attacker || ((ally.x - unit.x) ** 2 + (ally.y - unit.y) ** 2 <= 440 ** 2 &&
        !lineBlockedByWalls(ally.x, ally.y, unit.x, unit.y, world.obstacles))));
    const lastHit = allies.includes(attacker);
    if (lastHit) recordNote(world, attacker, unit.ranged ? 'jufu' : 'gui');
    shareExperience(world, allies, attacker, lastHit ? 2 : 1);
  }
  return dmg;
}

export function nearestMinion(world, caster, range) {
  let nearest = null;
  let best = range * range;
  for (const unit of world.minions || []) {
    if (!unit.alive || unit.team === caster.team) continue;
    const gap = (unit.x - caster.x) ** 2 + (unit.y - caster.y) ** 2;
    if (gap > best + 1e-8 || lineBlockedByWalls(caster.x, caster.y, unit.x, unit.y, world.obstacles || [])) continue;
    if (hiddenInAir(world, unit, caster.team)) continue;
    nearest = unit;
    best = gap;
  }
  return nearest;
}

const heroReach = unit => unit.ranged ? 234 : 84;

// A recent attack on this file or a nearby ally takes priority over a
// routine clash. Limit an intercept from its origin, not a moving leash.
function findIntruder(world, unit, occupied) {
  const reach = heroReach(unit);
  const from = unit.intercept ?? unit;
  let best = Infinity, target = null;
  for (const hero of world.mechs) {
    if (hero.team === unit.team || isMechIntangible(hero)) continue;
    const dx = hero.x - unit.x, dy = hero.y - unit.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > (reach + MINION_INTERCEPT_LIMIT - 3) ** 2) continue;
    const hostile = (unit.threatId === hero.id && unit.threatUntil > world.simTime) ||
      (hero.lastHeroDmgVictimTeam === unit.team && world.simTime - hero.lastHeroDmgTime < 1.8 &&
        (hero.lastHeroDmgX - unit.x) ** 2 + (hero.lastHeroDmgY - unit.y) ** 2 < 230 ** 2);
    if (occupied && !hostile) continue;
    const score = d2 - (hostile ? 400 ** 2 : 0);
    if (score >= best || world.isMechStealthedFrom?.(hero, unit.team) ||
        lineBlockedByWalls(unit.x, unit.y, hero.x, hero.y, world.obstacles)) continue;
    if (d2 > reach * reach) {
      if (unit.regroupUntil > world.simTime || unit.pushTime > 0) continue;
      const limit = reach + (hostile ? MINION_INTERCEPT_LIMIT - 3 : 72);
      if ((hero.x - from.x) ** 2 + (hero.y - from.y) ** 2 > limit ** 2) continue;
      const fraction = 1 - (reach - 3) / Math.sqrt(d2);
      const end = { x: unit.x + dx * fraction, y: unit.y + dy * fraction };
      // The wider paving at a tower is for rounding the pad. A
      // challenge from the jungle must leave both feet on the road.
      const curb = laneHalfWidth(unit.lane, end) - unit.r;
      if ((end.x - from.x) ** 2 + (end.y - from.y) ** 2 > MINION_INTERCEPT_LIMIT ** 2 + 1e-6 ||
          laneProjection(end, unit.lane).offsetSq > curb * curb ||
          lineBlockedByWalls(unit.x, unit.y, end.x, end.y, world.obstacles, unit.r)) continue;
    }
    best = score;
    target = hero;
  }
  return target;
}

function acquire(world, unit) {
  const range = unit.ranged ? 184 : 69;
  // Throwers keep bombarding the building while the tortoises engage its
  // defenders. Their firing distance keeps them inside the actual tower ring.
  const structure = world.structures.find(s => s.team !== unit.team && !s.destroyed &&
    (unit.x - s.x) ** 2 + (unit.y - s.y) ** 2 <= (range + s.r) ** 2 && canSiegeFrom(s, unit) &&
    !lineBlockedByWalls(unit.x, unit.y, s.x, s.y, world.obstacles));
  if (structure && unit.ranged) return structure;
  const enemy = nearestMinion(world, unit, range);
  return findIntruder(world, unit, enemy || structure) || enemy || structure;
}

function intercept(world, unit, target, dt, speed) {
  const dx = target.x - unit.x, dy = target.y - unit.y;
  const gap = Math.hypot(dx, dy), reach = heroReach(unit);
  if (gap <= reach) return false;
  unit.intercept ??= { x: unit.x, y: unit.y, until: world.simTime + 1.25 };
  unit.dirX = dx / gap;
  unit.dirY = dy / gap;
  const step = Math.min(gap - reach + 3, speed * dt);
  const x = unit.x, y = unit.y;
  unit.x += unit.dirX * step;
  unit.y += unit.dirY * step;
  clampMinionFootprint(world, unit);
  skirtSolidBodies(world, unit, unit.dirX, unit.dirY);
  unit.lastSpeed = Math.hypot(unit.x - x, unit.y - y) / dt;
  // Keep the original place in the formation; otherwise a retreating
  // hero can pull the whole wave backwards and reset the chase distance.
  unit.driftX += unit.x - x;
  unit.driftY += unit.y - y;
  unit.anchorX = unit.x;
  unit.anchorY = unit.y;
  return true;
}

// Do not hold a target reference. A stone keeps flying after its thrower falls,
// and a defender may step across the line between the thrower and a tower.
function throwLaneStone(world, unit, target) {
  const speed = STONE_SPEED;
  if (target.kind !== 'minion' && target.lastSpeed > 0 && Number.isFinite(target.dirX) && Number.isFinite(target.dirY)) {
    // Lead a runner from the last completed step. A turn, brake or dash
    // after release cannot steer a stone.
    const pace = Math.min(250, target.lastSpeed);
    const aim = solveBallisticIntercept(unit.x, unit.y, target.x, target.y,
      target.dirX * pace, target.dirY * pace, speed, .38);
    if (!lineBlockedByWalls(unit.x, unit.y, aim.x, aim.y, world.obstacles)) {
      unit.hitX = clamp(aim.x, 0, WORLD_W);
      unit.hitY = clamp(aim.y, 0, WORLD_H);
    }
  }
  const dx = unit.hitX - unit.x, dy = unit.hitY - unit.y;
  const angle = Math.atan2(dy, dx);
  world.barrageArrows.push({
    owner: unit.id, ownerIdx: STONE_SOURCE, ownerTeam: unit.team, lane: unit.lane, origin: { x: unit.x, y: unit.y },
    x: unit.x, y: unit.y, angle, dirX: Math.cos(angle), dirY: Math.sin(angle),
    style: 'stone', color: teamPalette(unit.team, world.getLocalMech?.()?.team).color,
    speed, dist: 0, maxRange: windReach(world.weather, unit, angle, Math.min(heroReach(unit), Math.hypot(dx, dy))), radius: 7,
    dmg: 5, empowered: ledByFang(unit, world.mechs),
  });
}

// Resolve attacks from the same frame together. A symmetric wave cannot win
// just because its team is iterated first. Only the host advances this clock.
export function stepLane(world, dt, damageMech, damageStructure) {
  if (world.simTime >= world.nextWave && world.minions.length <= MAX_MINIONS - WAVE_SIZE) {
    deployWave(world);
  }
  const shots = [];
  const marching = [];
  for (const unit of world.minions) {
    if (!unit.alive) continue;
    if (Number.isFinite(unit.anchorX) && (Math.abs(unit.x - unit.anchorX) > 1e-4 || Math.abs(unit.y - unit.anchorY) > 1e-4)) {
      syncAnchor(world, unit);
    }
    if (unit.combatDelay > 0) unit.combatDelay = Math.max(0, unit.combatDelay - dt);
    if ((unit.slowTimer || 0) > 0) unit.slowTimer = Math.max(0, unit.slowTimer - dt);
    if ((unit.pushTime || 0) > 0) {
      const frac = Math.min(1, dt / unit.pushTime);
      const stepX = (unit.pushX || 0) * frac;
      const stepY = (unit.pushY || 0) * frac;
      unit.x += stepX;
      unit.y += stepY;
      unit.pushX -= stepX;
      unit.pushY -= stepY;
      unit.pushTime = Math.max(0, unit.pushTime - dt);
      clampMinionFootprint(world, unit);
      skirtSolidBodies(world, unit, stepX, stepY);
      syncAnchor(world, unit);
    }
    const chilled = isMinionChilled(world, unit);
    const nextAttack = attackCountdown(unit.cooldown, dt);
    unit.cooldown = Math.max(0, nextAttack);
    unit.flash = Math.max(0, unit.flash - dt);
    if (unit.intercept && (world.simTime >= unit.intercept.until ||
        (unit.x - unit.intercept.x) ** 2 + (unit.y - unit.intercept.y) ** 2 > MINION_INTERCEPT_LIMIT ** 2 + 1e-6)) {
      unit.intercept = null;
      unit.regroupUntil = world.simTime + 1;
    }
    const target = acquire(world, unit);
    const speedMult = (chilled ? 0.58 : 1) * ((unit.pushTime || 0) > 0 ? 0.35 : 1);
    const fast = !target && canMarchFast(world, unit.team, unit.lane);
    unit.lastSpeed = target ? 0 : (fast ? openRoadSpeed(world.simTime) : MARCH_SPEED) * speedMult;
    const guarding = target && target.kind !== 'turret' && target.kind !== 'base' && target.kind !== 'minion';
    if (guarding && intercept(world, unit, target, dt, MARCH_SPEED * speedMult)) continue;
    if (!guarding && unit.intercept) {
      unit.intercept = null;
      unit.regroupUntil = world.simTime + 1;
    }
    if (!target) {
      marching.push(unit);
    } else if (unit.cooldown <= 0 && !(unit.pushTime > 0)) {
      unit.cooldown = Math.max(0, (unit.ranged ? 1.25 : .95) + nextAttack);
      enterCombat(unit);
      unit.flash = MINION_STRIKE_SECONDS;
      unit.hitX = target.x;
      unit.hitY = target.y;
      shots.push({ unit, target });
    }
  }
  const driftDecay = Math.exp(-1.5 * dt);
  for (const unit of marching) {
    deployAt(world, unit, unit.along + unit.lastSpeed * dt, driftDecay);
    if (skirtSolidBodies(world, unit, unit.dirX || 0, unit.dirY || 0)) {
      syncAnchor(world, unit);
    }
  }
  for (const { unit, target } of shots) {
    if (unit.ranged) {
      throwLaneStone(world, unit, target);
      continue;
    }
    if (target.kind === 'minion') damageMinion(world, target, 16, unit.team);
    else if (target.kind === 'base' || target.kind === 'turret') {
      damageStructure(world, target, 15, null, {
        ownerTeam: unit.team, empoweredSiege: ledByFang(unit, world.mechs),
      });
    } else if (!target.dead) {
      damageMech(world, target, 3, null, '被蛫撞倒', {
        ownerTeam: unit.team, dmgSource: 'env', fieldSource: 'minion', minionStrike: 'ram',
      });
    }
    if (world.state !== 'playing') return;
  }
  if (world.minions.some(unit => !unit.alive)) world.minions = world.minions.filter(unit => unit.alive);
}
