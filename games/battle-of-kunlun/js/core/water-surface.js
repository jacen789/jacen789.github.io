// Sight, storm conduction and footing use the same physical surface.
import { aboveWater } from './stone-ford.js';
import { inRunoff } from './river-weather.js';
import { SKILL_CONFIG, isInRiver } from './constants.js';
import { pointToSegmentDistSq } from './math.js';
import { getMechTier } from './roster.js';

export function getFrostRadius(mech) {
  return Math.round(SKILL_CONFIG.frostRadius * getMechTier(mech).scale);
}

// Rain belongs to the terrain. It also helps an opponent counter the dragon.
export function zoneContains(zone, point) {
  return zone.delay <= 0 && zone.life > 0 &&
    (zone.x - point.x) ** 2 + (zone.y - point.y) ** 2 <= zone.radius * zone.radius + 1e-8;
}

export function naturalWater(sky, x, y, zones) {
  return isInRiver(x, y) ? !aboveWater(sky, x, y, zones) : Boolean(sky && inRunoff(sky, x, y));
}

export function sealsWater(zone) {
  return zone.kind === 'bank' || zone.kind === 'dry';
}

export function waterSealed(world, point) {
  for (let i = 0; i < world?.zones?.length; i++) {
    const z = world.zones[i];
    if (sealsWater(z) && zoneContains(z, point)) return true;
  }
  return false;
}

// Temporary banks and drought take precedence over every source. A
// natural ledge can still be flooded by either team.
// A drying patch probes the surface beneath itself when new water arrives.
export function isOnWater(world, target, except = null) {
  let flooded = false;
  for (const zone of world?.zones || []) {
    if (zone === except || !zoneContains(zone, target)) continue;
    if (sealsWater(zone)) return false;
    if (zone.kind === 'flood' || zone.kind === 'marsh') flooded = true;
  }
  if (flooded) return true;
  if (naturalWater(world?.weather, target.x, target.y, world?.zones)) return true;
  for (const stream of world?.streams || []) {
    if (stream.life > 0 && pointToSegmentDistSq(target.x, target.y,
      stream.x1, stream.y1, stream.x2, stream.y2) <= stream.radius ** 2) return true;
  }
  for (const caster of world?.mechs || []) {
    if (caster.dead || !(caster.frostTimer > 0)) continue;
    const radius = getFrostRadius(caster);
    const dx = target.x - caster.x;
    const dy = target.y - caster.y;
    if (dx * dx + dy * dy <= radius * radius) return true;
  }
  return false;
}

// A footprint can rekindle as the water recedes. A fireball that
// actually touched this ember supplies the heat even on flooded ground.
// A guest knows the surface at the original, unrounded point.
export function submergedEmber(world, spot) {
  return spot.submerged ?? (!spot.lit && isOnWater(world, spot));
}
