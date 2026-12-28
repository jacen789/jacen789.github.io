import { isOnWater } from './water-surface.js';
import { SKILL_CONFIG } from './config.js';
import { inBloomLight } from './landmarks.js';
import { lineBlockedByWalls } from './math.js';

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
export function pilotSight(sky, subject, world) {
  if (!sky?.night && sky?.condition !== 'mist') return DAY_SIGHT;
  const hero = Number.isInteger(subject?.heroIdx);
  if (hero && (isBrushExposed(subject) || inBloomLight(subject))) return DAY_SIGHT;
  const reach = landSight(sky);
  if (!hero || !world || !sky.strength || (sky.condition !== 'storm' && sky.condition !== 'mist')) return reach;
  return isOnWater(world, subject) ? waterSight(sky) : reach;
}

export function visitObservers(world, team, visit, subject) {
  const reach = pilotSight(world.weather, subject, world);
  for (const m of world.mechs || []) {
    if (!m.dead && m.team === team && visit(m, reach)) return true;
  }
  for (const s of world.structures || []) {
    if (!s.destroyed && s.team === team && visit(s, structureSight(s))) return true;
  }
  for (const f of world.fountains || []) {
    if (f.team === team && visit(f, SPRING_SIGHT)) return true;
  }
  for (const u of world.minions || []) {
    if (u.alive && u.team === team && visit(u, WAVE_SIGHT)) return true;
  }
  return false;
}

export function teamSees(world, team, point) {
  if (world.practice?.scene === 'river') return true;
  const { x, y } = point;
  return visitObservers(world, team, (observer, radius) => {
    const dx = x - observer.x, dy = y - observer.y;
    return dx * dx + dy * dy <= radius * radius &&
      !lineBlockedByWalls(observer.x, observer.y, x, y, world.obstacles);
  }, point);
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

// Brush concealment is distinct from distance. Only actual brush can
// grant an ambush. A scout on the far side of a wall lends sight, not aim.
export function hiddenFrom(world, unit, team) {
  return unit.team !== team && (world.isMechStealthedFrom?.(unit, team) ||
    world.hasSight?.(team, unit) === false);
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
