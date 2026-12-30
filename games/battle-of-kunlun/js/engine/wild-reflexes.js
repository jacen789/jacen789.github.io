import { disturbed, publishField } from '../core/field-events.js';
import { lineBlockedByWalls } from '../core/math.js';
import { naturalWater, isOnWater, waterSealed, submergedEmber } from '../core/water-surface.js';
import { WILD_STRIKES } from '../core/wild-strike.js';
import { WORLD_W } from '../core/constants.js';
import { changeBank } from './wild-hunt.js';

// The caller has already given a chase, an incoming blow, getting
// home and feeding young priority. Never reset an attack or extend a
// territory because something happened on the other side of a wall.
function alarm(world, camp) {
  if (disturbed(world, camp)) return true;
  for (let i = 0; i < world.blazeZones?.length; i++) {
    const z = world.blazeZones[i];
    if (z.fuse > 0 && (camp.x - z.x) ** 2 + (camp.y - z.y) ** 2 < 245 ** 2 &&
        !submergedEmber(world, z) && !lineBlockedByWalls(camp.x, camp.y, z.x, z.y, world.obstacles)) return true;
  }
  return false;
}

function exposedWater(world, camp) {
  return !naturalWater(world.weather, camp.x, camp.y, world.zones) && isOnWater(world, camp);
}

// The paw has to reach ground that will actually change. A newer
// bank, another pool or a widening dry scar can pre-empt the work.
const edgePoint = { x: 0, y: 0 };
function canTend(world, from, patch, skill) {
  const wet = skill.field === 'bank';
  const dx = patch.x - from.x, dy = patch.y - from.y;
  const gap = Math.hypot(dx, dy);
  const reach = gap - patch.radius + (wet ? 8 : -8);
  if (Math.abs(reach) > skill.groundRadius) return false;
  edgePoint.x = from.x + reach * (gap ? dx / gap : from.x < WORLD_W / 2 ? 1 : -1);
  edgePoint.y = from.y + reach * (gap ? dy / gap : 0);
  return isOnWater(world, edgePoint) === wet && (wet || !waterSealed(world, edgePoint)) &&
    !lineBlockedByWalls(from.x, from.y, edgePoint.x, edgePoint.y, world.obstacles);
}

// Work at the near edge. Dry land wins inside the original scar, but
// the rim outside it can turn wet. A new bank can interrupt a current.
// A site has no team, target or damage. It expires with its stimulus.
function siteNearNest(world, camp, skill) {
  let patch = null, nearest = 80 + skill.groundRadius - 12;
  const wet = skill.field === 'bank';
  for (let i = 0; i < world.zones.length; i++) {
    const z = world.zones[i];
    if (z.delay > 0 || z.life < .85 || z.originCamp === camp.id ||
        !(wet ? z.kind === 'flood' || z.kind === 'marsh' : z.kind === 'dry')) continue;
    const edge = Math.hypot(camp.homeX - z.x, camp.homeY - z.y) - z.radius;
    if (edge >= nearest || lineBlockedByWalls(camp.x, camp.y, z.x, z.y, world.obstacles)) continue;
    nearest = edge;
    patch = z;
  }
  if (!patch) {
    if (!wet || !exposedWater(world, camp)) return null;
    return { x: camp.x, y: camp.y, until: world.simTime + 1.5 };
  }
  const dx = patch.x - camp.homeX, dy = patch.y - camp.homeY;
  const gap = Math.hypot(dx, dy);
  const step = Math.max(-80, Math.min(80, nearest + (wet ? 18 : -12)));
  const x = camp.homeX + step * (gap ? dx / gap : camp.homeX < WORLD_W / 2 ? 1 : -1);
  const y = camp.homeY + step * (gap ? dy / gap : 0);
  const distance = Math.hypot(camp.x - x, camp.y - y);
  if (patch.life < .84 + distance / 94 ||
      lineBlockedByWalls(camp.x, camp.y, x, y, world.obstacles, camp.r) ||
      lineBlockedByWalls(x, y, patch.x, patch.y, world.obstacles)) return null;
  const site = { patch, x, y, until: world.simTime + 2.8 };
  return canTend(world, site, patch, skill) ? site : null;
}

export function reactToValley(world, camp, dt, begin, walk) {
  const now = world.simTime;
  const skill = WILD_STRIKES[camp.kind];
  if (!camp.hasYoung && !skill?.field) return false;
  if (!camp.tending && camp.habit !== 'scatter') {
    if (camp.nextSense > now || camp.habit === 'calm' || camp.habit === 'share' || camp.habit === 'work') return false;
    camp.nextSense = now + .23;
    if (camp.hasYoung) {
      if (!alarm(world, camp)) return false;
      begin(camp, 'scatter');
      camp.songUntil = 0;
      camp.nextSense = now + 9;
      camp.reactingUntil = now + 3;
      publishField(world, 'startle', camp);
    } else {
      const site = siteNearNest(world, camp, skill);
      if (!site) return false;
      camp.tending = site;
      camp.nextSense = now + 12;
      camp.reactingUntil = now + 5;
      begin(camp, 'seek');
    }
  }

  if (camp.habit === 'scatter') {
    // Bolt towards the inside of the nest, never point at a hidden
    // attacker. Only the animal's own position and pose are transmitted.
    const side = camp.homeX < WORLD_W / 2 ? 1 : -1;
    walk(world, camp, camp.homeX - side * 38, camp.homeY - side * 48, 155, dt);
    camp.habitTime += dt;
    if (camp.habitTime >= .84) begin(camp, 'home');
    return true;
  }
  const site = camp.tending;
  if (!site) return false;
  if (!camp.habit || now > site.until || !(site.patch
    ? site.patch.life > 0 && world.zones.includes(site.patch)
    : exposedWater(world, camp))) {
    camp.tending = null;
    begin(camp, 'home');
    return true;
  }
  if (camp.habit !== 'work' && walk(world, camp, site.x, site.y, 94, dt)) begin(camp, 'work');
  camp.habitTime += dt;
  if (camp.habit === 'work' && camp.habitTime >= .8) {
    if ((!site.patch || canTend(world, camp, site.patch, skill)) &&
        changeBank(world, camp, camp)) publishField(world, 'tend', camp);
    camp.tending = null;
    begin(camp, 'home');
  }
  return true;
}
