import { IMPACT, markImpact, witnessed } from '../core/pilot-impact.js';
import { screenSubject } from '../core/director.js';
import { isOnWater, walkingStride, waterSealed } from '../core/water-surface.js';
import { windReach } from '../core/river-weather.js';
import { enterCombat, hiddenInAir } from '../core/team-sight.js';
import { recordNote } from '../core/battle-log.js';
import { advanceFieldImpulse, pushBody } from './impulse.js';
import { ledByFang } from '../core/battle-guide.js';
import { shareExperience } from './progression.js';
import { farming, holdsLane, nearWave } from './farming.js';
import { isSameTeam, teamPalette } from '../core/roster.js';
import {
  MATCH_DAY_SECONDS, COMBAT_DEPTH_CONFIG, STONE_SOURCE, STONE_SPEED, ARENA_OBSTACLES, ARENA_TURRETS,
  HEAD_R, LANES, MINION_ALERT_RADIUS, MINION_INTERCEPT_LIMIT, MINION_STRIKE_SECONDS,
  TEAM_BLUE, TEAM_RED, WORLD_H, WORLD_W,
} from '../core/constants.js';
import {
  canMarchFast, canSiegeFrom, lanePoint, laneProjection, MARCH_SPEED, onLane, openRoadSpeed,
  FISH_WAKE, isWingfish, WINGED_FILE,
} from '../core/lanes.js';
import { attackCountdown, clamp, closestPointOnSegment, lineBlockedByWalls, raycastWallHit, sightBlocked, solveBallisticIntercept } from '../core/math.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { getFrostRadius, holdsGround } from '../core/valley.js';

// March two abreast with the wingbeat between the two files. Leave
// both shoulders of the road open. The nearer thrower can open on either bank.
const FORMATION = [
  { file: -1, back: 0 },
  { file: 1, back: 0 },
  { file: 0, back: 55, wing: true },
  { file: -1, back: 108, ranged: true },
  { file: 1, back: 108, ranged: true },
];
const THROW_PERIOD = 1.7;
const WAVE_SIZE = LANES.length * 2 * FORMATION.length;
// Land short of a standing target, with room for a stone and both bodies.
const SKIP_LEAD = 58;
const MIN_LOB = 60;
export const MAX_MINIONS = WAVE_SIZE * 4;
// Dispatch sets the next departure once. A sunrise cannot double the wave.
function waveInterval(elapsed) {
  if (elapsed < MATCH_DAY_SECONDS) return 24;
  return elapsed < COMBAT_DEPTH_CONFIG.overdrivePhaseSec ? 18 : 12;
}
export const minionHealth = unit => unit.ranged ? 43 : isWingfish(unit) ? 74 : 92;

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
    // The sweep already placed a knocked soldier exactly on contact.
    // Roundoff here must not turn one team's impact into a sidestep.
    if (d2 >= minD * minD - 1e-6) return false;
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
  for (let i = 0; i < world.mechs?.length; i++) {
    const hero = world.mechs[i];
    if (!hero || !holdsGround(hero)) continue;
    if (pushAround(hero.x, hero.y, HEAD_R)) moved = true;
  }
  for (let i = 0; i < world.neutrals?.length; i++) {
    const camp = world.neutrals[i];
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
  return unit?.kind === 'minion' && pushBody(world, unit, source, strength, radius);
}

export function pushNeutral(world, camp, source, strength, radius = Infinity) {
  return camp?.kind !== 'minion' && pushBody(world, camp, source, strength, radius);
}

function movePushedMinion(world, unit, dx, dy) {
  unit.x += dx;
  unit.y += dy;
  clampMinionFootprint(world, unit);
  skirtSolidBodies(world, unit, dx, dy);
  syncAnchor(world, unit);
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
  const volley = { readyAt: 0 };
  const first = world.wave * WAVE_SIZE + (LANES.indexOf(lane) * 2 + team) * FORMATION.length;
  for (let i = 0; i < FORMATION.length; i++) {
    const { file, back, wing, ranged = false } = FORMATION[i];
    const serial = ((first + i) & (WINGED_FILE - 1)) | (wing ? WINGED_FILE : 0);
    const unit = {
      serial, kind: 'minion', id: 'wave_' + serial, team, lane, ranged, file,
      r: ranged ? 15 : 19, alive: true, cooldown: 0, flash: 0, volley: ranged ? volley : null,
      lastSpeed: 0, slowTimer: 0, pushX: 0, pushY: 0, pushTime: 0, driftX: 0, driftY: 0,
    };
    unit.hp = unit.maxHp = minionHealth(unit);
    deployAt(world, unit, lead - back, 0);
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
  if (witnessed(world, attacker, unit)) markImpact(world, attacker, dmg === unit.hp ? IMPACT.CLEAR : IMPACT.WAVE);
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
    world.spawnBurst?.(unit.x, unit.y, teamPalette(unit.team, screenSubject(world)?.team).color, 7, 1);
    // Count the last hit even at long range. Passing behind the jungle
    // wall should not siphon the neighbouring lane's experience.
    let allies = (world.mechs || []).filter(ally => ally.team === team && !ally.dead &&
      (ally === attacker || nearWave(world, unit, ally)));
    const lastHit = allies.includes(attacker);
    if (lastHit) recordNote(world, attacker, unit.ranged ? 'jufu' : isWingfish(unit) ? 'wingfish' : 'gui');
    // Keep the value of a hero's last hit, even when the hunter dealt
    // it. Remove the guest before computing the pool or cooperation bonus.
    if (farming(world) && allies.some(m => m.role === 'assassin') && allies.some(m => holdsLane(unit, m))) {
      allies = allies.filter(m => m.role !== 'assassin');
    }
    // Four ordinary last hits plus one wingfish still pay six points.
    const points = isWingfish(unit) ? 2 : 1;
    shareExperience(world, allies, attacker, lastHit ? points : points / 2);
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

export const minionReach = unit => unit.ranged ? 234 : 84;

const throwProbe = { ownerIdx: STONE_SOURCE, maxRange: 0 };
function blockedStrike(world, unit, x, y) {
  if (!lineBlockedByWalls(unit.x, unit.y, x, y, world.obstacles)) return false;
  if (!unit.ranged || sightBlocked(unit.x, unit.y, x, y, world.obstacles)) return true;
  const angle = Math.atan2(y - unit.y, x - unit.x);
  const d = Math.hypot(x - unit.x, y - unit.y);
  if (d > minionReach(unit)) return true;
  throwProbe.maxRange = windReach(world.weather, unit, angle, d);
  return raycastWallHit(unit.x, unit.y, angle, throwProbe.maxRange, world.obstacles, 7 * .45, null, throwProbe).hit;
}

// A recent attack on this file or a nearby ally takes priority over a
// routine clash. Limit an intercept from its origin, not a moving leash.
function findIntruder(world, unit, occupied) {
  const reach = minionReach(unit);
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
        blockedStrike(world, unit, hero.x, hero.y)) continue;
    if (d2 > reach * reach) {
      if (unit.regroupUntil > world.simTime || unit.pushTime > 0) continue;
      const limit = reach + (hostile ? MINION_INTERCEPT_LIMIT - 3 : 72);
      if ((hero.x - from.x) ** 2 + (hero.y - from.y) ** 2 > limit ** 2) continue;
      const fraction = 1 - (reach - 3) / Math.sqrt(d2);
      const end = { x: unit.x + dx * fraction, y: unit.y + dy * fraction };
      // The wider paving at a tower is for rounding the pad. A
      // challenge from the jungle must leave both feet on the road.
      if ((end.x - from.x) ** 2 + (end.y - from.y) ** 2 > MINION_INTERCEPT_LIMIT ** 2 + 1e-6 ||
          !onLane(unit.lane, end, -unit.r) ||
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
  const gap = Math.hypot(dx, dy), reach = minionReach(unit);
  if (gap <= reach) return false;
  unit.intercept ??= { x: unit.x, y: unit.y, until: world.simTime + 1.25 };
  unit.dirX = dx / gap;
  unit.dirY = dy / gap;
  const step = Math.min(gap - reach + 3, speed * dt * walkingStride(world, unit, unit.dirX, unit.dirY));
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

// The first wingbeat leaves one short-lived, ownerless patch per file.
// Replace the mark, never the target. Killing the fish cannot dry the lane.
function beatWater(world, unit, target) {
  unit.hasSplashed = true;
  const { radius, duration, id, field } = FISH_WAKE;
  const x = (unit.x + target.x) / 2, y = (unit.y + target.y) / 2;
  const wake = { x, y, radius, artId: id, kind: field, team: -1,
    delay: 0, life: duration, maxLife: duration, wakeFile: unit.team + unit.lane };
  if (waterSealed(world, wake)) return;
  const prior = world.zones.findIndex(z => z.wakeFile === wake.wakeFile);
  if (prior < 0) world.zones.push(wake);
  else world.zones[prior] = wake;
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
    if (!blockedStrike(world, unit, aim.x, aim.y)) {
      unit.hitX = clamp(aim.x, 0, WORLD_W);
      unit.hitY = clamp(aim.y, 0, WORLD_H);
    }
  }
  const dx = unit.hitX - unit.x, dy = unit.hitY - unit.y;
  const angle = Math.atan2(dy, dx);
  const dirX = Math.cos(angle), dirY = Math.sin(angle);
  const reach = windReach(world.weather, unit, angle, Math.min(minionReach(unit), Math.hypot(dx, dy)));
  let maxRange = reach;
  // Cast low onto a visible stretch of water ahead of the runner. An
  // interceptor still wins and the surface can change during the flight.
  // Keep close throws and siege arcs intact, including over low ridges.
  if (reach >= MIN_LOB + SKIP_LEAD && target.kind !== 'base' && target.kind !== 'turret' &&
      !lineBlockedByWalls(unit.x, unit.y, unit.hitX, unit.hitY, world.obstacles)) {
    const drop = reach - SKIP_LEAD;
    const skim = { x: unit.x + dirX * drop, y: unit.y + dirY * drop };
    if (world.hasSight?.(unit.team, skim) !== false && isOnWater(world, skim, null, unit.team)) maxRange = drop;
  }
  const stone = {
    owner: unit.id, ownerIdx: STONE_SOURCE, ownerTeam: unit.team, lane: unit.lane, origin: { x: unit.x, y: unit.y },
    x: unit.x, y: unit.y, angle, dirX, dirY,
    style: 'stone', color: teamPalette(unit.team, screenSubject(world)?.team).color,
    speed, dist: 0, maxRange, lowCast: reach - maxRange, radius: 7,
    dmg: 5, empowered: ledByFang(unit, world.mechs),
  };
  world.barrageArrows.push(stone);
  world.onLaneStone?.('release', stone);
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
    const nextAttack = attackCountdown(unit.cooldown, dt);
    unit.cooldown = Math.max(0, nextAttack);
    unit.flash = Math.max(0, unit.flash - dt);
    if (unit.pushTime > 0) {
      const incoming = unit.impulse;
      advanceFieldImpulse(world, unit, dt, movePushedMinion);
      // Ordinary recoil keeps the wave's reduced stride. Body contact
      // consumes the step: no marching or instant counter on landing.
      if (incoming?.depth || incoming?.blocker || unit.staggerUntil > world.simTime) {
        unit.lastSpeed = 0;
        continue;
      }
    }
    const chilled = isMinionChilled(world, unit);
    if (unit.intercept && (world.simTime >= unit.intercept.until ||
        (unit.x - unit.intercept.x) ** 2 + (unit.y - unit.intercept.y) ** 2 > MINION_INTERCEPT_LIMIT ** 2 + 1e-6)) {
      unit.intercept = null;
      unit.regroupUntil = world.simTime + 1;
    }
    const target = acquire(world, unit);
    const speedMult = (chilled ? 0.58 : 1) * (unit.pushTime > 0 ? .35 : 1);
    const fast = !target && canMarchFast(world, unit.team, unit.lane);
    unit.lastSpeed = target ? 0 : (fast ? openRoadSpeed(world.simTime) : MARCH_SPEED) *
      speedMult * walkingStride(world, unit, unit.dirX, unit.dirY);
    const guarding = target && target.kind !== 'turret' && target.kind !== 'base' && target.kind !== 'minion';
    if (guarding && intercept(world, unit, target, dt, MARCH_SPEED * speedMult)) continue;
    if (!guarding && unit.intercept) {
      unit.intercept = null;
      unit.regroupUntil = world.simTime + 1;
    }
    if (!target) {
      marching.push(unit);
    } else if (unit.cooldown <= 0 && !(unit.pushTime > 0 || unit.staggerUntil > world.simTime)) {
      // Each pair shares only the half-beat between throws. Approaching
      // from the other bank, losing a partner or changing target is safe.
      if (unit.volley) {
        const wait = unit.volley.readyAt - world.simTime;
        if (wait > 1e-8) {
          unit.cooldown = wait;
          continue;
        }
        unit.volley.readyAt = world.simTime + nextAttack + THROW_PERIOD / 2;
      }
      unit.cooldown = Math.max(0, (unit.ranged ? THROW_PERIOD : .95) + nextAttack);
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
  // Resolve all first wingbeats together before either rear file takes aim.
  for (const { unit, target } of shots) {
    if (isWingfish(unit) && !unit.hasSplashed && target.kind !== 'turret' && target.kind !== 'base') {
      beatWater(world, unit, target);
    }
  }
  for (const { unit, target } of shots) {
    if (unit.ranged) {
      throwLaneStone(world, unit, target);
      continue;
    }
    if (target.kind === 'minion') damageMinion(world, target, 10, unit.team);
    else if (target.kind === 'base' || target.kind === 'turret') {
      damageStructure(world, target, 11, null, {
        ownerTeam: unit.team, empoweredSiege: ledByFang(unit, world.mechs),
      });
    } else if (!target.dead) {
      const wing = isWingfish(unit);
      damageMech(world, target, 2, null, wing ? '被蠃鱼扑倒' : '被蛫撞倒', {
        ownerTeam: unit.team, dmgSource: 'env', fieldSource: 'minion', minionStrike: wing ? 'sweep' : 'ram',
      });
    }
    if (world.state !== 'playing') return;
  }
  if (world.minions.some(unit => !unit.alive)) world.minions = world.minions.filter(unit => unit.alive);
}
