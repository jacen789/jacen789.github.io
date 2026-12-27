import { RIVERBED } from '../core/riverbed.js';
import { isRaining } from '../core/river-weather.js';
import { isOnWater, zoneContains } from '../core/valley.js';
import { lineBlockedByWalls } from '../core/math.js';

// Sample the old bank while the new spell is still winding up. The
// incoming marsh cannot supply itself. A spring across a ridge is cut off.
function fedByWater(world, zone) {
  if (isRaining(world.weather) || isOnWater(world, zone)) return true;
  const r = RIVERBED.backwater.radius;
  for (let i = 0; i < 8; i++) {
    const angle = Math.PI / 4 * i;
    const x = zone.x + r * Math.cos(angle), y = zone.y + r * Math.sin(angle);
    if (isOnWater(world, { x, y }) &&
        !lineBlockedByWalls(zone.x, zone.y, x, y, world.obstacles)) return true;
  }
  return false;
}

const washes = {
  flood: ['sandbar', 'causeway', 'parched'], flood_e: ['parched'],
  drought: ['backwater'], drought_e: ['backwater'],
};

// A counter strikes the centre of an old feature. A fresh set of stones
// still resists a wave, and a scorch still gets exactly its original hits.
export function touchRiverbed(world, zone) {
  const id = zone.artId;
  if (id === 'venom_q' && fedByWater(world, zone)) zone.trace = 'backwater';
  if (id === 'drought' && isOnWater(world, zone)) zone.trace = 'parched';
  return washes[id];
}

export function washAway(world, zone, types) {
  let changed = false;
  for (const bed of world.zones) {
    if (bed.life > 0 && types.includes(bed.artId) && zoneContains(zone, bed)) {
      bed.life = 0;
      changed = true;
    }
  }
  return changed;
}

export function settleRiverbed(world, zone) {
  const { crossing } = zone;
  if (crossing && (!(crossing.anchor.life > 0) || !world.zones.includes(crossing.anchor) ||
      eroded(world, crossing.anchor))) return false;
  const id = crossing ? 'causeway' : zone.twig ? 'sandbar' : zone.trace;
  const shape = RIVERBED[id];
  if (!shape || (id === 'parched' && isRaining(world.weather))) return false;
  if (id === 'backwater' && world.zones.some(z =>
    (z.kind === 'dry' || z.kind === 'bank') && zoneContains(z, zone))) return false;
  const maker = zone.caster.id + '/' + zone.caster.heroIdx;
  // Retire in place. The host is visiting the same array in reverse.
  for (const prior of world.zones) {
    if (RIVERBED[prior.artId] && prior.maker === maker) prior.life = 0;
  }
  if (crossing) crossing.anchor.life = 0;
  for (const { x, y } of crossing?.stones ?? [zone]) {
    world.zones.push({
      artId: id, kind: shape.field, radius: shape.radius, delay: 0,
      x, y, life: shape.duration, maxLife: shape.duration,
      team: -1, maker, lowWater: !(world.weather?.level > .2),
    });
  }
  return true;
}

export function eroded(world, bed) {
  if (bed.artId === 'parched') return isRaining(world.weather);
  if (bed.artId !== 'sandbar' && bed.artId !== 'causeway') return false;
  const level = world.weather?.level ?? 0;
  if (level <= .2) bed.lowWater = true;
  return bed.lowWater && level >= .98;
}
