import { LOW_WATER, RIVERBED, SCOUR_LEVEL, gapAt, jointAt } from '../core/riverbed.js';
import { riverReach } from '../core/river-current.js';
import { rainAt } from '../core/water-surface.js';
import { isOnWater, zoneContains } from '../core/valley.js';
import { lineBlockedByWalls } from '../core/math.js';

// Only evaluate the headwater mask on construction, repair or erosion.
// The three stones share a host-only span. Three unrelated stones (or
// two damaged, overlapping dams) can never seal a reach together.
export function surveyDams(world) {
  let dams = 0;
  for (const z of world.zones) {
    if (z.span) z.span.intact = 0;
  }
  for (const z of world.zones) {
    if (z.span && z.life > 0 && z.artId === 'causeway' && ++z.span.intact === 3) dams |= z.span.reach;
  }
  world.dams = dams;
  followTide(world);
}

export function followTide(world) {
  world.dryBanks = world.weather?.level > LOW_WATER ? 0 : world.dams;
}

// Sample the old bank while the new spell is still winding up. The
// incoming marsh cannot supply itself. A spring across a ridge is cut off.
export function fedByWater(world, zone, viewer = null) {
  if (rainAt(world, zone, viewer) || isOnWater(world, zone, null, viewer)) return true;
  const r = RIVERBED.backwater.radius;
  for (let i = 0; i < 8; i++) {
    const angle = Math.PI / 4 * i;
    const x = zone.x + r * Math.cos(angle), y = zone.y + r * Math.sin(angle);
    if (isOnWater(world, { x, y }, null, viewer) &&
        !lineBlockedByWalls(zone.x, zone.y, x, y, world.obstacles)) return true;
  }
  return false;
}

// The same section changes in place. A repair never spends a second
// area slot, takes ownership, resets the water cycle or renews a timer.
function changeSection(tile, artId) {
  tile.artId = artId;
  tile.kind = RIVERBED[artId].field;
}

export function mendRiverbed(world, stone) {
  const gap = gapAt(world, stone, stone.team);
  if (!gap) return false;
  const trip = world.practice?.roam;
  if (trip) trip.mended = { x: gap.x, y: gap.y, artId: gap.artId, at: world.simTime };
  if (gap.artId === 'breach') {
    if (!trip && eroded(world, gap)) return false;
    changeSection(gap, 'causeway');
    surveyDams(world);
  } else {
    gap.life = 0;
  }
  stone.caster.lastRiverStone = stone.caster.otherRiverStone = null;
  return true;
}

// Only the foot actually landing on a joint may split it. The wider
// shock wave can reach several stones without destroying them all.
export function breakFooting(world, foot) {
  if (!world.zones) return false;
  const centre = jointAt(world, foot);
  if (!centre) return false;
  if (centre.artId === 'causeway') {
    changeSection(centre, 'breach');
    surveyDams(world);
    return true;
  }
  const cut = RIVERBED.notch;
  world.zones.push({
    ...centre, team: -1, artId: 'notch', kind: cut.field, radius: cut.radius, delay: 0,
    life: cut.duration, maxLife: cut.duration,
  });
  return true;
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
  if (id === 'drought') {
    const old = world.zones.find(z => z.artId === 'parched' && zoneContains(z, zone) &&
      z.maker === zone.caster.id + '/' + zone.caster.heroIdx);
    if (isOnWater(world, zone, old)) zone.trace = 'parched';
  }
  return washes[id];
}

export function washAway(world, zone, types) {
  let changed = false;
  for (const bed of world.zones) {
    if (bed.life > 0 && types.includes(bed.artId) && zoneContains(zone, bed)) {
      if (bed.artId === 'causeway') changeSection(bed, 'breach');
      else bed.life = 0;
      changed = true;
    }
  }
  if (changed && world.dams) surveyDams(world);
  return changed;
}

export function settleRiverbed(world, zone) {
  const { crossing } = zone;
  if (crossing && (!(crossing.anchor.life > 0) || !world.zones.includes(crossing.anchor) ||
      eroded(world, crossing.anchor))) return false;
  const id = crossing ? 'causeway' : zone.twig ? 'sandbar' : zone.trace;
  const shape = RIVERBED[id];
  if (!shape || (id === 'parched' && rainAt(world, zone))) return false;
  if (id === 'backwater' && world.zones.some(z =>
    (z.kind === 'dry' || z.kind === 'bank') && zoneContains(z, zone))) return false;
  const maker = zone.caster.id + '/' + zone.caster.heroIdx;
  // One complete crossing per reach per builder. An unfinished bar
  // never evicts a bridge, even when its stone lands in another reach.
  let span;
  if (crossing) {
    const middle = crossing.stones[1];
    span = { reach: riverReach(middle.x, middle.y), intact: 0 };
    for (const z of world.zones) {
      if (z.maker === maker && z.span?.reach === span.reach) z.life = 0;
    }
    crossing.anchor.life = 0;
  } else {
    // Retire in place. The host is visiting the same array in reverse.
    let count = 0, oldest;
    for (const z of world.zones) {
      if (z.maker !== maker || z.artId !== id || !(z.life > 0)) continue;
      if (Math.hypot(zone.x - z.x, zone.y - z.y) <= shape.radius * .7) z.life = 0;
      else { count++; oldest ??= z; }
    }
    if (count >= (id === 'sandbar' ? 2 : 3)) oldest.life = 0;
  }
  for (const { x, y } of crossing?.stones ?? [zone]) {
    world.zones.push({
      artId: id, kind: shape.field, radius: shape.radius, delay: 0,
      x, y, life: shape.duration, maxLife: shape.duration,
      team: -1, maker, span, lowWater: !(world.weather?.level > LOW_WATER),
      // The settling ground is still the same heat source. It cannot
      // raise another screen after its original cloud has dispersed.
      steamed: id === 'parched' && zone.steamed,
    });
  }
  if (span) surveyDams(world);
  return true;
}

export function eroded(world, bed) {
  if (bed.artId === 'parched') return rainAt(world, bed);
  if (bed.artId !== 'sandbar' && bed.artId !== 'causeway' && bed.artId !== 'breach') return false;
  const level = world.weather?.level ?? 0;
  if (level <= LOW_WATER) bed.lowWater = true;
  return bed.lowWater && level >= SCOUR_LEVEL;
}
