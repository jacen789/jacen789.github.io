import { ARENA_BUSHES } from './constants.js';
import { lineBlockedByWalls } from './math.js';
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

// Overlapping leaves are one continuous edge, but the roots recover
// independently. Use the nearest live root to test local discovery.
export function reedsAt(world, x, y, except = null) {
  const bushes = world.bushes || ARENA_BUSHES;
  let nearest = Infinity, cover = false;
  for (let i = 0; i < bushes.length; i++) {
    const b = bushes[i];
    const d = (x - b.x) ** 2 + (y - b.y) ** 2;
    if (d > b.r * b.r || d >= nearest || b === except || stubbleAt(world, b)) continue;
    nearest = d;
    cover = b;
  }
  return cover;
}

// Burn the clump containing the foot of the fire. Splash damage on
// the fringe cannot ignite a second clump, or fire across a mountain.
export function dryReeds(world, foot, viewer) {
  if (isRaining(world.weather)) return null;
  for (const b of world.bushes || ARENA_BUSHES) {
    if ((foot.x - b.x) ** 2 + (foot.y - b.y) ** 2 > b.r ** 2) continue;
    if ((viewer != null && world.hasSight?.(viewer, b) === false) || stubbleAt(world, b) ||
        isOnWater(world, foot) || isOnWater(world, b) ||
        lineBlockedByWalls(foot.x, foot.y, b.x, b.y, world.obstacles || [])) continue;
    return b;
  }
  return null;
}

// Life counts down remaining growth, in dry seconds. Partial watering
// survives the end of a stream. A new fire cannot restart the clock.
export function regrowthRate(world, root) {
  return isRaining(world.weather) || isOnWater(world, root) ? 12 : 1;
}
