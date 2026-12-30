import { ARENA_BUSHES, WORLD_H, WORLD_W } from './config.js';
import { lineBlockedByWalls } from './math.js';
import { publishField } from './field-events.js';
import { stubbleAt } from './reeds.js';
import { isRaining } from './river-weather.js';
import { isOnWater, zoneContains } from './water-surface.js';

// These neutral footprints have no owner, victim set, damage or team bonus.
// The host and the wire validator share the same dimensions and limits.
export const AIR = Object.freeze({
  steam: { radius: 102, duration: 3.6, limit: 6 },
});

function addAir(world, kind, at) {
  const { radius, duration, limit } = AIR[kind];
  const zones = world.zones;
  let count = 0;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (z.kind !== kind || z.life <= 0) continue;
    // Overlap cannot keep a screen alive forever or stack ten clouds.
    if ((z.x - at.x) ** 2 + (z.y - at.y) ** 2 < (.8 * radius) ** 2 || ++count >= limit) return;
  }
  const zone = { artId: kind, kind, x: at.x, y: at.y, radius, life: duration, maxLife: duration, team: -1, delay: 0 };
  zones.push(zone);
  publishField(world, kind, zone);
  return zone;
}

// Physical reeds and airborne cover share a sight rule. Only rooted
// cover changes the ground, burns, rustles, or has a map landmark.
export function brushAt(world, body) {
  if (!body) return false;
  const bushes = world.bushes || ARENA_BUSHES;
  for (let i = 0; i < bushes.length; i++) {
    const b = bushes[i];
    if ((body.x - b.x) ** 2 + (body.y - b.y) ** 2 <= b.r ** 2 && !stubbleAt(world, b)) return b;
  }
  return false;
}

export function hasSteam(world) {
  for (let i = 0; i < world.zones?.length; i++) {
    if (world.zones[i].kind === 'steam' && world.zones[i].life > 0) return true;
  }
  return false;
}

export function coverAt(world, body) {
  const zones = world.zones;
  for (let i = 0; i < zones?.length; i++) {
    const z = zones[i];
    if (z.kind === 'steam' && zoneContains(z, body) &&
        !lineBlockedByWalls(z.x, z.y, body.x, body.y, world.obstacles)) return z;
  }
  return null;
}

// Probe both the hot centre and the rim. An expiring pool, a moving
// stream and a new bank all use the ordinary water test at each contact.
const probe = { x: 0, y: 0 };
function wetEdge(world, at, radius) {
  if (isRaining(world.weather) || isOnWater(world, at, at)) return at;
  if (!radius) return;
  // A half turn of the valley must also turn the first contact.
  const reach = at.x < WORLD_W / 2 || (at.x === WORLD_W / 2 && at.y < WORLD_H / 2) ? radius : -radius;
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    probe.x = at.x + Math.cos(a) * reach;
    probe.y = at.y + Math.sin(a) * reach;
    if (probe.x < 0 || probe.x > WORLD_W || probe.y < 0 || probe.y > WORLD_H) continue;
    if (isOnWater(world, probe, at) && !lineBlockedByWalls(at.x, at.y, probe.x, probe.y, world.obstacles)) return probe;
  }
}

export function heatContact(world, at, radius = 0) {
  if (!world.zones || at.steamed) return;
  const contact = wetEdge(world, at, radius);
  if (!contact) return;
  at.steamed = true;
  addAir(world, 'steam', contact);
}
