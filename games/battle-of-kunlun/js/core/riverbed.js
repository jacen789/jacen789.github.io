import { riverUnderfoot, teamPoint, zoneContains } from './valley.js';
import { MATCH_DAY_SECONDS, WORLD_H, WORLD_W, riverBend, riverPoint, riverWidth } from './config.js';
import { aboveWater, fordJoint, hasNotch } from './stone-ford.js';
import { LANDMARKS } from './landmarks.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from './math.js';

// Inert terrain uses the existing surface types. The original spell's
// team, damage, target list and cooldown never transfer to its remains.
export const JOINT_REACH = 72;
export const LOW_WATER = .2;
export const SCOUR_LEVEL = .98;
export const RIVERBED = Object.freeze({
  sandbar: { field: 'bank', radius: 80, duration: MATCH_DAY_SECONDS, name: '沙洲', change: '涨水冲开' },
  backwater: { field: 'flood', radius: 106, duration: MATCH_DAY_SECONDS / 2, name: '余泽', change: '清水无毒' },
  parched: { field: 'dry', radius: 145, duration: MATCH_DAY_SECONDS / 2, name: '旱痕', change: '雨来复湿' },
  causeway: { field: 'bank', radius: 86, duration: MATCH_DAY_SECONDS, name: '石堤', change: '涨水冲开' },
  breach: { field: 'rubble', radius: 86, duration: MATCH_DAY_SECONDS, name: '断堤', change: '精卫 Q 补堤' },
  notch: { field: 'channel', radius: 62, duration: MATCH_DAY_SECONDS, name: '断梁', change: '精卫 Q 补梁' },
});

// The landing and its preview use the same footprint. A wider attack
// radius cannot take out several joints with a single landing.
export function jointAt(world, foot) {
  let nearest, reach = JOINT_REACH;
  for (const tile of world.zones || []) {
    if (tile.artId !== 'causeway' || !(tile.life > 0)) continue;
    const d = Math.hypot(tile.x - foot.x, tile.y - foot.y);
    if (d <= reach) { nearest = tile; reach = d; }
  }
  if (nearest) return nearest;
  const centre = fordJoint(foot.x, foot.y);
  if (!centre || !aboveWater(world.weather, foot.x, foot.y) ||
      hasNotch(world.zones, centre.x < WORLD_W / 2 ? 1 : -1)) return null;
  return centre;
}

export function gapAt(world, location, viewer, reach = 56) {
  let nearest = null;
  for (const bed of world.zones || []) {
    if (!(bed.life > 0) || (bed.artId !== 'breach' && bed.artId !== 'notch')) continue;
    const d = Math.hypot(location.x - bed.x, location.y - bed.y);
    if (d > reach || world.hasSight?.(viewer, bed) === false) continue;
    nearest = bed;
    reach = d;
  }
  return nearest;
}

// A bird can alternate between two sites. Only its own most recent
// offerings are remembered. No active area or client marker is created.
export function nearbyStone(bird, point, range) {
  const a = bird.lastRiverStone, b = bird.otherRiverStone;
  const da = a ? Math.hypot(point.x - a.x, point.y - a.y) : Infinity;
  const db = b ? Math.hypot(point.x - b.x, point.y - b.y) : Infinity;
  return Math.min(da, db) < range ? (da <= db ? a : b) : null;
}

// Prefer the dry footprint when a fresh source runs into a bank.
export function bedUnderfoot(world, pilot) {
  let wet = null;
  for (const z of world.zones || []) {
    if (!zoneContains(z, pilot)) continue;
    if (z.kind === 'bank' || z.kind === 'dry') return RIVERBED[z.artId] ? z : null;
    if (z.artId === 'backwater') wet = z;
  }
  return wet;
}

// Two safe, mirrored trial landings. A visit only positions the player.
// Construction uses exactly the same skills, ranges and tides as a match.
export function trialBank(sign) {
  const u = sign * 640;
  const approach = riverPoint(u, -sign * (riverWidth(u) + 20));
  approach.target = riverPoint(u);
  approach.bearing = sign === 1 ? Math.PI * .75 : -Math.PI * .25;
  return approach;
}

// Give touch and keyboard players a first crossing without making a
// nearby undisturbed animal their default target. Only at the atlas pier.
export function atPier(world, me) {
  const trip = world.practice?.roam;
  if (trip?.site !== 'ford' && !trip?.bank) return false;
  const pier = trip.bank || LANDMARKS.ford;
  const here = teamPoint(me.x, me.y, me.team);
  return Math.hypot(here.x - pier.x, here.y - pier.y) < 24;
}

export function pierTarget(world, me, sk) {
  if (sk.id === 'stone_q' && world.practice?.roam) {
    const gap = gapAt(world, me, me.team, sk.range);
    if (gap) return gap;
  }
  if (!atPier(world, me)) return null;
  if (sk.id === 'flood') {
    // Face the middle of the visible stones in reach from the pier.
    const beds = world.zones.filter(z => (z.artId === 'causeway' || z.artId === 'sandbar') &&
      Math.hypot(z.x - me.x, z.y - me.y) <= sk.range);
    return beds[Math.floor(beds.length / 2)] || null;
  }
  if (sk.id !== 'stone' && sk.id !== 'stone_q') return null;
  const close = p => p && Math.hypot(me.x - p.x, me.y - p.y) <= sk.range;
  if (sk.id === 'stone') return world.zones.find(z => z.artId === 'sandbar' && close(z)) || null;
  const mark = nearbyStone(me, me, sk.range);
  if (mark && riverUnderfoot(world, mark)) return mark;
  const pier = world.practice.roam.bank;
  if (pier) return teamPoint(pier.target.x, pier.target.y, me.team);
  const { x, y } = LANDMARKS.ford;
  return teamPoint(x + 180, y, me.team);
}

// A bend can bring the same bank back under the ray. Cross from one
// natural shore to its opposite, ignoring skills, puddles and exposed rock.
function shore(x, y) {
  const u = (x + y - (WORLD_W + WORLD_H) / 2) * Math.SQRT1_2;
  const offset = (y - x) * Math.SQRT1_2 - riverBend(u);
  return Math.abs(offset) > riverWidth(u) ? Math.sign(offset) : 0;
}

export function spanRiver(world, pilot, end) {
  if (!end || !world.zones?.some(z => z.artId === 'sandbar')) return null;
  const length = Math.hypot(end.x - pilot.x, end.y - pilot.y);
  if (length < 100) return null;
  const dx = (end.x - pilot.x) / length, dy = (end.y - pilot.y) / length;
  const at = d => ({ x: pilot.x + d * dx, y: pilot.y + d * dy });
  // Allow a toe in the shallows. The projected end has already been
  // clipped to a wall. Neither the approach nor the far stair may cross one.
  let from, side;
  for (let d = -72; d <= length + 72; d += 8) {
    const p = at(d);
    if (p.x < 0 || p.y < 0 || p.x > WORLD_W || p.y > WORLD_H) continue;
    const land = shore(p.x, p.y);
    if (!land) continue;
    if (side && side !== land) {
      const span = d - from;
      if (span > 414) return null;
      const a = at(from);
      if (lineBlockedByWalls(a.x, a.y, p.x, p.y, world.obstacles, 12)) return null;
      const anchor = world.zones.find(z => z.artId === 'sandbar' && z.life > 0 &&
        pointToSegmentDistSq(z.x, z.y, a.x, a.y, p.x, p.y) <= z.radius ** 2 &&
        pointToSegmentDistSq(z.x, z.y, pilot.x, pilot.y, end.x, end.y) <= z.radius ** 2 &&
        world.hasSight?.(pilot.team, z) !== false);
      if (!anchor) return null;
      const stones = [1, 3, 5].map(n => at(from + span * n / 6));
      return { anchor, stones };
    }
    from = d;
    side = land;
  }
  return null;
}
