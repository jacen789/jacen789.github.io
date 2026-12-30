import { ARENA_BUSHES } from './constants.js';
import { lineBlockedByWalls } from './math.js';
import { depositAt, moisture, warmth } from './hillside.js';
import { isRaining } from './river-weather.js';
import { isOnWater } from './water-surface.js';

export const STUBBLE = Object.freeze({ id: 'stubble', field: 'stubble', duration: 36 });

// Reed roots are fixed and integral. This also works on a half-turned
// scene, where the root and the patch are turned together, but IDs are not.
export function stubbleAt(world, root, viewer) {
  for (const z of world.zones || []) {
    if (z.artId !== STUBBLE.id || z.x !== root.x || z.y !== root.y || !(z.life > 0)) continue;
    return viewer != null && world.hasSight?.(viewer, root) === false ? null : z;
  }
  return null;
}

export const THICKET = 128;
export const FLOWER = 192;
export const RIPE = 255;

// Only an observed patch can give away that something happened here.
// Unknown ground uses the untouched map everywhere, including AI cover.
export function leafCover(world, root, viewer) {
  const growth = world.foliage?.[root.id] ?? RIPE;
  if (growth < RIPE && viewer != null && world.hasSight?.(viewer, root) === false) return RIPE;
  return stubbleAt(world, root, viewer) ? 0 : growth;
}

// A renderer reuses one short array per seat. Network copies instead
// pack only changed, observed roots. Both paths forget on loss of sight.
const seenPlants = new WeakMap();
export function observedGrowth(world, team, packed = false) {
  if (!world.foliage) return;
  let out;
  if (!packed) {
    let views = seenPlants.get(world);
    if (!views) seenPlants.set(world, views = []);
    out = views[team] ??= new Uint8Array(world.foliage.length);
    out.fill(RIPE);
  }
  for (let i = 0; i < world.foliage.length; i++) {
    const amount = world.foliage[i];
    if (amount === RIPE || (team != null && world.hasSight?.(team, ARENA_BUSHES[i]) === false)) continue;
    if (packed) (out ??= []).push(i, amount);
    else out[i] = amount;
  }
  return out;
}

// Overlapping leaves are one continuous edge, but the roots recover
// independently. Use the nearest live root to test local discovery.
export function reedsAt(world, x, y, except = null, viewer = null) {
  const bushes = world.bushes || ARENA_BUSHES;
  let nearest = Infinity, cover = false;
  for (let i = 0; i < bushes.length; i++) {
    const b = bushes[i];
    const d = (x - b.x) ** 2 + (y - b.y) ** 2;
    if (d > b.r * b.r || d >= nearest || b === except || leafCover(world, b, viewer) < THICKET) continue;
    nearest = d;
    cover = b;
  }
  return cover;
}

// A short jolt at a wall cannot fell the canopy. This same test runs
// again at the real point of contact, after a moving blocker can step in.
export function trampleSite(world, path, at, viewer = null) {
  if (!world?.foliage || !path?.strong || (at.x - path.startX) ** 2 + (at.y - path.startY) ** 2 < 44 ** 2) return null;
  const plant = reedsAt(world, at.x, at.y, null, viewer);
  if (!plant || (viewer != null && (world.hasSight?.(viewer, plant) === false ||
      world.hasSight?.(viewer, at) === false))) return null;
  return plant;
}

// Burn the clump containing the foot of the fire. Splash damage on
// the fringe cannot ignite a second clump, or fire across a mountain.
export function dryReeds(world, foot, viewer, touch = 0, except = null) {
  if (isRaining(world.weather, foot)) return null;
  for (const b of world.bushes || ARENA_BUSHES) {
    if (b === except || (foot.x - b.x) ** 2 + (foot.y - b.y) ** 2 > (b.r + touch) ** 2) continue;
    if ((viewer != null && world.hasSight?.(viewer, b) === false) || leafCover(world, b) < THICKET ||
        isRaining(world.weather, b) || moisture(world.weather, b.x, b.y, depositAt(world.weather, b.x, b.y)?.sand) > .58 ||
        isOnWater(world, foot, null, viewer) || isOnWater(world, b, null, viewer) ||
        lineBlockedByWalls(foot.x, foot.y, b.x, b.y, world.obstacles || [])) continue;
    return b;
  }
  return null;
}

// Life counts down remaining growth, in dry seconds. Partial watering
// survives the end of a stream. A new fire cannot restart the clock.
export function regrowthRate(world, root) {
  if (isOnWater(world, root) || isRaining(world.weather, root)) return 12;
  // Compressed growth time must not slow the initial two seconds of
  // flame, the light it emits, or the launch of an airborne spark.
  if (root.life > STUBBLE.duration - 2) return 1;
  const { x, y } = root;
  const heat = warmth(world.weather, x, y);
  const damp = moisture(world.weather, x, y, depositAt(world.weather, x, y)?.sand);
  // Cold slows a new shoot. A warm, watered root still has the fastest
  // recovery. A dry root can always finish growing, even in the snow.
  return Math.min(1, .42 + heat * 1.15) * (1 + 5 * damp);
}
