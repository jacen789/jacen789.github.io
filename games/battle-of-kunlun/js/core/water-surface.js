// Sight, storm conduction and footing use the same physical surface.
import { visibleZone, visibleTrail, hiddenFrom } from './observations.js';
import { aboveWater } from './stone-ford.js';
import { looseGround } from './hillside.js';
import { inRunoff, isRaining, windStride } from './river-weather.js';
import { alongCurrent, exposedReach, inBranch } from './river-current.js';
import { SKILL_CONFIG, groundHeight, isInRiver } from './constants.js';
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

export function naturalWater(sky, x, y, zones, passes, dryBanks) {
  if (isInRiver(x, y)) return !exposedReach(dryBanks, x, y) && !aboveWater(sky, x, y, zones);
  return Boolean(sky && (inRunoff(sky, x, y) || inBranch(sky, passes, x, y)));
}

export function riverUnderfoot(world, point) {
  return naturalWater(world?.weather, point.x, point.y, world?.zones, world?.openPasses, world?.dryBanks);
}

export function sealsWater(zone) {
  return zone.kind === 'bank' || zone.kind === 'dry';
}

// Both the sky and a passing rain cloud feed a source at its own feet.
// Only the surface lasts longer. Neither the front nor the hit repeats.
export function rainAt(world, point, viewer = null) {
  return isRaining(world.weather, point) || underRainCloud(world, point, viewer);
}

export function waterLoss(world, point, elapsed) {
  return rainAt(world, point) ? elapsed / 3 : elapsed;
}

export function waterSealed(world, point, viewer = null) {
  for (let i = 0; i < world?.zones?.length; i++) {
    const z = world.zones[i];
    if (sealsWater(z) && zoneContains(z, point) &&
        (viewer == null || visibleZone(world, viewer, z))) return true;
  }
  return false;
}

// Only a deliberate step can borrow the current. A dry bank, forced
// movement, or standing still always wins. Never add two pushing forces.
export function currentStride(world, unit, dx, dy) {
  if (!(world?.weather?.level > 0) || unit.dashTimer > 0 || unit.pulsePushTime > 0 || unit.pushTime > 0) return 1;
  if (exposedReach(world.dryBanks, unit.x, unit.y) && isInRiver(unit.x, unit.y)) return 1;
  const forward = alongCurrent(world.weather, world.openPasses, unit.x, unit.y, dx, dy);
  return forward && !waterSealed(world, unit) ? 1 + .30 * forward : 1;
}

// Fog sits deepest on open water. A thin fringe spills over the
// low terraces. Raising a bank or drying the ground clears it locally.
export function mistDepth(world, point) {
  if (isOnWater(world, point)) return 1;
  if (waterSealed(world, point) || Math.abs(point.x - point.y) > 820) return 0;
  const height = groundHeight(point.x, point.y);
  return .4 * Math.max(0, 1 - height / 74);
}

export function soilSlip(world, unit, viewer = null) {
  const soil = looseGround(world?.weather, unit.x, unit.y);
  if (!soil || waterSealed(world, unit, viewer) || isOnWater(world, unit, null, viewer)) return 0;
  return soil;
}

export function walkingStride(world, unit, dx, dy, wind = 1) {
  if (unit.dashTimer > 0 || unit.pulsePushTime > 0 || unit.pushTime > 0) return 1;
  const current = currentStride(world, unit, dx, dy);
  if (current > 1) return Math.max(wind, current);
  return wind * (1 - .13 * Math.abs(soilSlip(world, unit)));
}

// A swimmer can borrow a current and running water, but haste never
// stacks with a second copy of itself. The same rule prices a future step.
export function waterHaste(world, actor, point = actor) {
  return actor.ownSkill === 'flood' && !(actor.hasteTimer > 0) && isOnWater(world, point);
}

export function terrainStride(world, unit, bearing) {
  return walkingStride(world, unit, Math.cos(bearing), Math.sin(bearing), windStride(world?.weather, unit, bearing));
}

// Temporary banks and drought take precedence over every source. A
// natural ledge can still be flooded by either team.
// A drying patch probes the surface beneath itself when new water arrives.
// A preview can only borrow water present in that team's view. The
// authoritative simulation rechecks the full surface on actual impact.
export function isOnWater(world, target, except = null, viewer = null) {
  let flooded = false;
  for (const zone of world?.zones || []) {
    if (zone === except || !zoneContains(zone, target)) continue;
    if (viewer != null && !visibleZone(world, viewer, zone)) continue;
    if (sealsWater(zone)) return false;
    if (zone.kind === 'flood' || zone.kind === 'marsh') flooded = true;
  }
  if (flooded) return true;
  if (riverUnderfoot(world, target)) return true;
  for (const stream of world?.streams || []) {
    if (stream.life > 0 && pointToSegmentDistSq(target.x, target.y,
      stream.x1, stream.y1, stream.x2, stream.y2) <= stream.radius ** 2 &&
        (viewer == null || visibleTrail(world, viewer, stream))) return true;
  }
  return underRainCloud(world, target, viewer);
}

function underRainCloud(world, target, viewer) {
  for (const caster of world?.mechs || []) {
    if (caster.dead || !(caster.frostTimer > 0)) continue;
    const radius = getFrostRadius(caster);
    const dx = target.x - caster.x;
    const dy = target.y - caster.y;
    if (dx * dx + dy * dy <= radius * radius && (viewer == null || !hiddenFrom(world, caster, viewer))) return true;
  }
  return false;
}

// A footprint can rekindle as the water recedes. A fireball that
// actually touched this ember supplies the heat even on flooded ground.
// A guest knows the surface at the original, unrounded point.
export function submergedEmber(world, spot) {
  return spot.submerged ?? (!spot.lit && isOnWater(world, spot));
}
