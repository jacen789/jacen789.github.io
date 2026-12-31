import { hiddenFrom } from './observations.js';
import { isNight } from './river-weather.js';
import { coverAt, litGround, lightRadius } from './world-reactions.js';
import { isOnWater, mistDepth } from './water-surface.js';
import { SKILL_CONFIG } from './config.js';
import { inBloomLight } from './landmarks.js';
import { sightBlocked } from './math.js';

export { hiddenFrom };

// Coordinates and distances are in the world plane. Moving the camera,
// zooming out or switching sides never creates an extra observer.
const DAY_SIGHT = 560;
const NIGHT_SIGHT = 480;
const WAVE_SIGHT = 306;
const SPRING_SIGHT = 425;

export function structureSight(structure) {
  return (structure.attackRange ?? 265) + 112;
}

function landSight(sky) {
  return DAY_SIGHT - (DAY_SIGHT - NIGHT_SIGHT) * (sky?.night || 0);
}

export function waterSight(sky) {
  const reach = landSight(sky);
  if (!sky?.strength) return reach;
  if (sky.condition === 'mist') return reach - 80 * sky.strength;
  return sky.condition === 'storm' ? reach + (DAY_SIGHT - reach) * sky.strength : reach;
}

// Exposure belongs to the subject. A lit lookout cannot see farther
// into the dark. Camp combat timers and spell effects are not heroes.
export function pilotSight(sky, subject, world, team) {
  if (!sky?.night && sky?.condition !== 'mist') return DAY_SIGHT;
  const hero = Number.isInteger(subject?.heroIdx);
  if (hero && (isBrushExposed(subject) || inBloomLight(subject))) return DAY_SIGHT;
  // A light is a visible source, not a second observer. Resolve sight
  // to that source without asking for light on the source itself.
  if (world && subject && isNight(sky)) {
    if (hero || subject.alive) {
      if (litGround(world, subject, team)) return DAY_SIGHT;
    } else if (lightRadius(world, subject)) return DAY_SIGHT;
  }
  const reach = landSight(sky);
  if (!hero || !world || !sky.strength || (sky.condition !== 'storm' && sky.condition !== 'mist')) return reach;
  if (sky.condition === 'mist') return reach - (reach - waterSight(sky)) * mistDepth(world, subject);
  return isOnWater(world, subject) ? waterSight(sky) : reach;
}

// A moving light can trigger a nested sight query. Pass through the
// current subject explicitly, without a mutable last point or a closure.
function clearRay(observer, radius, world, point) {
  const dx = point.x - observer.x, dy = point.y - observer.y;
  return dx * dx + dy * dy <= radius * radius &&
    !sightBlocked(observer.x, observer.y, point.x, point.y, world.obstacles);
}

export function visitObservers(world, team, visit, subject) {
  const reach = pilotSight(world.weather, subject, world, team);
  for (let i = 0; i < world.mechs?.length; i++) {
    const m = world.mechs[i];
    if (!m.dead && m.team === team && visit(m, reach, world, subject)) return true;
  }
  for (let i = 0; i < world.structures?.length; i++) {
    const s = world.structures[i];
    if (!s.destroyed && s.team === team && visit(s, structureSight(s), world, subject)) return true;
  }
  for (let i = 0; i < world.fountains?.length; i++) {
    const f = world.fountains[i];
    if (f.team === team && visit(f, SPRING_SIGHT, world, subject)) return true;
  }
  for (let i = 0; i < world.minions?.length; i++) {
    const u = world.minions[i];
    if (u.alive && u.team === team && visit(u, WAVE_SIGHT, world, subject)) return true;
  }
  return false;
}

export function teamSees(world, team, point) {
  if (world.practice?.scene === 'river') return true;
  if (point.masked || (point.witnesses != null && !(point.witnesses & (1 << team)))) return false;
  if (point.alive && point.team !== team && hiddenInAir(world, point, team)) return false;
  return visitObservers(world, team, clearRay, point);
}

// Every committed action or contact starts the same combat clock.
// Exposure ends first. A guest receives the host's result, never a
// second estimate based on animation timing, camera or packet delay.
export function enterCombat(unit) {
  unit.combatDelay = Math.max(unit.combatDelay || 0, SKILL_CONFIG.outOfCombatDelay);
}

export function isBrushExposed(unit) {
  return unit.brushExposed ?? (unit.combatDelay > SKILL_CONFIG.outOfCombatDelay - SKILL_CONFIG.revealSeconds + 1e-8);
}

// Contact is a geometric test. Neither a camera nor a distant structure
// can resolve a moving screen. A committed attack still exposes its source.
export function nearbyScout(world, body, cover, team) {
  if (team < 0 && cover.kind !== 'steam') return false;
  const radius = (cover.r ?? cover.radius) + 75;
  const scouts = team < 0 ? world.neutrals : world.mechs;
  for (let i = 0; i < scouts?.length; i++) {
    const scout = scouts[i];
    if (!scout) continue;
    if (team < 0 ? !scout.alive : scout.dead || scout.team !== team) continue;
    if (((scout.x - cover.x) ** 2 + (scout.y - cover.y) ** 2 <= radius * radius ||
        (scout.x - body.x) ** 2 + (scout.y - body.y) ** 2 <= 180 ** 2) &&
        !sightBlocked(scout.x, scout.y, body.x, body.y, world.obstacles)) return true;
  }
  if (cover.kind === 'steam' && team >= 0) {
    for (let i = 0; i < world.minions?.length; i++) {
      const u = world.minions[i];
      if (u.team === team && u.alive && (u.x - body.x) ** 2 + (u.y - body.y) ** 2 <= 180 ** 2 &&
          !sightBlocked(u.x, u.y, body.x, body.y, world.obstacles)) return true;
    }
  }
  return false;
}

export function hiddenInAir(world, body, team) {
  if (body.masked != null) return body.masked;
  if (isBrushExposed(body) || body.flash > 0 || body.cooldown > 0 || body.strike ||
      body.aoeWindup > 0 || body.aoeFlashTimer > 0) return false;
  const cover = coverAt(world, body);
  return !!cover && !nearbyScout(world, body, cover, team);
}

// Only information visible on both visits can be inferred from a trace.
// A warning that has to be shown through brush is not a witness.
export function rivalWitnessed(world, caster, point) {
  const other = 1 - caster.team;
  return !caster.dead && !hiddenFrom(world, caster, other) && Boolean(world.hasSight?.(other, point));
}

export function seesOffering(zone, team) {
  return zone.twig && (zone.team === team || zone.sharedTwig !== false);
}
