import { WORLD_H, WORLD_W } from './config.js';
import { lineBlockedByWalls } from './math.js';
import { publishField, leaveCue } from './field-events.js';
import { reedsAt, dryReeds, STUBBLE, THICKET } from './reeds.js';
import { isNight, isRaining, valleyWind } from './river-weather.js';
import { isOnWater, zoneContains, submergedEmber } from './water-surface.js';

// These neutral footprints have no owner, victim set, damage or team bonus.
// The host and the wire validator share the same dimensions and limits.
export const AIR = Object.freeze({
  steam: { radius: 102, duration: 3.6, limit: 6 },
  cinder: { radius: 13, duration: 1.5, limit: 6 },
  light: { radius: 144, duration: 1.2, limit: 4 },
  flare: { radius: 114, duration: .85, limit: 4 },
  dust: { radius: 46, duration: .34, limit: 6 },
});

// Dust uses the same per-seat visible-area path as steam. The mask
// also prevents a late reveal if a hidden body leaves cover mid-puff.
export function scatterDust(world, at, mask) {
  if (!world.zones) return;
  const dust = addAir(world, 'dust', at);
  if (dust) dust.witnesses = mask;
}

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
  if (kind !== 'dust') publishField(world, kind, zone);
  return zone;
}

// Physical reeds and airborne cover share a sight rule. Only rooted
// cover changes the ground, burns, rustles, or has a map landmark.
export function brushAt(world, body) {
  return !!body && reedsAt(world, body.x, body.y);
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
  if (isRaining(world.weather, at) || isOnWater(world, at, at)) return at;
  if (!radius) return;
  // A half turn of the valley must also turn the first contact.
  const reach = at.x < WORLD_W / 2 || (at.x === WORLD_W / 2 && at.y < WORLD_H / 2) ? radius : -radius;
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    probe.x = at.x + Math.cos(a) * reach;
    probe.y = at.y + Math.sin(a) * reach;
    if (probe.x < 0 || probe.x > WORLD_W || probe.y < 0 || probe.y > WORLD_H) continue;
    if ((isRaining(world.weather, probe) || isOnWater(world, probe, at)) && !lineBlockedByWalls(at.x, at.y, probe.x, probe.y, world.obstacles)) return probe;
  }
}

export function heatContact(world, at, radius = 0) {
  if (!world.zones || at.steamed) return;
  const contact = wetEdge(world, at, radius);
  if (!contact) return;
  at.steamed = true;
  addAir(world, 'steam', contact);
}

// The current reaches opposite banks in opposite directions. Only
// actual emitters restore daylight, never an animation or an aim line.
export function strikeLight(world, at) {
  publishField(world, 'shock', at);
  if (world.zones && isNight(world.weather)) addAir(world, 'light', at);
}

export function freshFire(world, z) {
  return z.artId === STUBBLE.id && z.life > STUBBLE.duration - 2 &&
    !z.steamed && !isRaining(world.weather, z) && !isOnWater(world, z);
}

export function lightRadius(world, spot) {
  if (spot.kind === 'light' || spot.kind === 'flare') return spot.life > 0 ? spot.radius : 0;
  if (spot.kind === 'cinder') return spot.life > 0 ? 58 : 0;
  if (spot.fuse > 0 && !submergedEmber(world, spot)) return 124;
  return freshFire(world, spot) ? 144 : 0;
}

export function litGround(world, point, team) {
  if (!isNight(world.weather)) return false;
  for (let list = 0; list < 2; list++) {
    const sources = list ? world.blazeZones : world.zones;
    for (let i = 0; i < sources?.length; i++) {
      const z = sources[i];
      const d = (point.x - z.x) ** 2 + (point.y - z.y) ** 2;
      if (d > 144 ** 2) continue;
      const r = lightRadius(world, z);
      if (r && d <= r * r && !lineBlockedByWalls(point.x, point.y, z.x, z.y, world.obstacles) &&
          (team == null || world.hasSight?.(team, z) !== false)) return true;
    }
  }
  return false;
}

function ignite(world, root, spread) {
  const scar = {
    artId: STUBBLE.id, kind: STUBBLE.field, x: root.x, y: root.y, radius: root.r,
    life: STUBBLE.duration, maxLife: STUBBLE.duration, team: -1, delay: 0,
  };
  // Char sets its own recovery time. When it recedes the leaves
  // already give cover, but a woodland must flower again before feeding.
  if (root.wood && world.foliage) world.foliage[root.id] = THICKET;
  world.zones.push(scar);
  publishField(world, spread ? 'spread' : 'burn', root);
}

const SPARK_SPEED = 420;

// Forecast the visible part of a spark's path from its current wind.
// This is only a risk estimate. Future changes to the ground remain unknown.
export function atRiskFromWind(world, root, team) {
  if (world.weather?.condition !== 'wind' || isRaining(world.weather, root)) return false;
  for (let i = 0; i < world.zones?.length; i++) {
    const z = world.zones[i];
    if (z.kind !== 'cinder' || z.life <= 0 || world.hasSight?.(team, z) === false) continue;
    const flow = valleyWind(world.weather, z.x, z.y);
    const x = root.x - z.x, y = root.y - z.y;
    const along = (x - y) * Math.SQRT1_2 * Math.sign(flow);
    if (along <= 0 || along > z.life * SPARK_SPEED * Math.abs(flow) + root.r ||
        Math.abs(x + y) * Math.SQRT1_2 > root.r) continue;
    if (dryReeds(world, root, team) &&
        !lineBlockedByWalls(z.x, z.y, root.x, root.y, world.obstacles, 3)) return true;
  }
  return false;
}

// A dry pool of fire need not wait for its final explosion to meet
// a gust. One lift per footprint, whether it ignites now or much later.
export function liftCinders(world, at, width) {
  if (at.lofted || world.weather?.condition !== 'wind' || !world.zones) return;
  const flow = valleyWind(world.weather, at.x, at.y);
  if (Math.abs(flow) < .24 || isRaining(world.weather, at) || isOnWater(world, at)) return;
  at.lofted = true;
  // Fly from opposite edges of a clump, always with the air. No target
  // lookup or homing. Either path can be stopped by a different obstacle.
  for (let side = -1; side <= 1; side += 2) {
    const offset = side * Math.sign(flow) * width * .55 * Math.SQRT1_2;
    probe.x = at.x + offset;
    probe.y = at.y + offset;
    if (probe.x < 0 || probe.x > WORLD_W || probe.y < 0 || probe.y > WORLD_H ||
        lineBlockedByWalls(at.x, at.y, probe.x, probe.y, world.obstacles, 3) || isOnWater(world, probe)) continue;
    const spark = addAir(world, 'cinder', probe);
    if (spark) {
      spark.originX = at.x;
      spark.originY = at.y;
    }
  }
}

export function kindle(world, fire) {
  if (!world.zones) return;
  heatContact(world, fire, fire.r);
  const root = dryReeds(world, fire);
  if (root) ignite(world, root, false);
  else {
    if (!submergedEmber(world, fire)) publishField(world, 'flame', fire);
    liftCinders(world, fire, fire.r || 0);
    if (isNight(world.weather) && !submergedEmber(world, fire)) addAir(world, 'flare', fire);
  }
}

function drift(world, z, dt) {
  const ember = z.kind === 'cinder';
  if (ember && (isRaining(world.weather, z) || isOnWater(world, z))) {
    heatContact(world, z);
    z.life = 0;
    return;
  }
  // Always sweep the air. A coarse step cannot skip a reed clump or
  // pierce a thin bank, and the same gust slows near the channel.
  let left = Math.min(z.life, dt);
  while (left > 1e-8) {
    const flow = valleyWind(world.weather, z.x, z.y);
    if (Math.abs(flow) < .01) {
      if (ember) z.life = 0;
      return;
    }
    const step = Math.min(left, ember ? .025 : .1);
    left -= step;
    const advance = flow * step * (ember ? SPARK_SPEED : 46);
    const x = z.x + advance * Math.SQRT1_2, y = z.y - advance * Math.SQRT1_2;
    if (x < 0 || x > WORLD_W || y < 0 || y > WORLD_H ||
        lineBlockedByWalls(z.x, z.y, x, y, world.obstacles, 3)) {
      if (ember) z.life = 0;
      return;
    }
    z.x = x;
    z.y = y;
    if (!ember) {
      if (!(z.travel >= 10)) {
        z.travel = (z.travel || 0) + Math.abs(advance);
        if (z.travel >= 10) publishField(world, 'drift', z);
      }
    } else if (isRaining(world.weather, z) || isOnWater(world, z)) {
      heatContact(world, z);
      z.life = 0;
      return;
    } else {
      const root = dryReeds(world, z);
      if (root) {
        z.life = 0;
        // A gust can ignite the clump under an armed flame before
        // detonation. It only carried fire if it reached a different bed.
        const crossed = (root.x - z.originX) ** 2 + (root.y - z.originY) ** 2 > root.r ** 2;
        ignite(world, root, crossed);
        if (crossed) leaveCue(world, 'spread', { x: z.originX, y: z.originY }, root);
        return;
      }
    }
  }
}

// Regrowth owns the lifetime. A scorched root has only one chance
// to emit sparks. Moisture can extinguish it before that instant.
export function stepAir(world, zone, dt) {
  if (zone.kind === 'steam' || zone.kind === 'cinder') drift(world, zone, dt);
  else if (zone.artId === STUBBLE.id && zone.life > STUBBLE.duration - 2) {
    heatContact(world, zone);
    if (!zone.steamed && !zone.lofted && zone.life <= STUBBLE.duration - .26 &&
        world.weather?.condition === 'wind') {
      liftCinders(world, zone, zone.radius);
    }
  }
}
