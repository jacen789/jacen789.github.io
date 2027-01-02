import { canTravel, portalAt } from '../core/battle-guide.js';
import { ARENA_OBSTACLES, HEAD_R } from '../core/constants.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { hiddenFrom, visibleWarning, visibleZone } from '../core/observations.js';
import { submergedEmber } from '../core/water-surface.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// The exit itself grants no vision. Check only warnings a teammate can
// already see, allowing for the short step out of the gate.
function unsafeExit(world, team, exit) {
  for (const z of world.zones || []) {
    if (z.team !== team && z.delay > 0 && gap(z, exit) < z.radius + 58 && visibleZone(world, team, z)) return true;
  }
  for (const mark of world.groundMarks || []) {
    if (mark.team !== team && gap(mark, exit) < mark.radius + 58 && visibleWarning(world, team, mark)) return true;
  }
  for (const ember of world.blazeZones || []) {
    if (ember.ownerTeam !== team && gap(ember, exit) < ember.r + 58 &&
        visibleWarning(world, team, ember) && !submergedEmber(world, ember)) return true;
  }
  return false;
}

// Compare travel time BEFORE assigning a defender, responding to a
// signal or committing to a lair. Never shorten actual attack distances.
// The crossing is shared. Look again each step without reserving it.
export function crossingRoute(world, unit, target, enemies, approach = 540) {
  if (unit.kind !== 'bot' || unit.combatDelay > 0 || world.portals?.length !== 2 ||
      unit.returningToSpring || unit.recallTimer > 0 || world.practice) return;
  const [a, b] = world.portals;
  if (a.cd > 0 || b.cd > 0) return;
  const entry = gap(unit, a) <= a.r + approach ? a : b;
  const walk = Math.max(0, gap(unit, entry) - entry.r);
  if (walk > approach || !canTravel(unit, entry)) return;
  const exit = entry === a ? b : a;
  const distance = walk + gap(exit, target);
  if (gap(unit, target) < distance + 700) return;
  // Only known opponents can block a route. An ambush in fog works.
  for (const u of enemies ?? world.mechs) {
    if (u.team === unit.team || u.dead || u.intangible) continue;
    if (gap(u, exit) >= exit.r + 130 && gap(u, unit) >= 320) continue;
    if (enemies || !hiddenFrom(world, u, unit.team)) return;
  }
  for (const u of world.mechs) {
    if (u.kind === 'bot' || u.dead || u.team !== unit.team) continue;
    if (gap(u, entry) < 280 || gap(u, exit) < 280) return;
  }
  for (const s of world.structures || []) {
    if (s.destroyed || s.team === unit.team) continue;
    if (pointToSegmentDistSq(s.x, s.y, unit.x, unit.y, entry.x, entry.y) < (s.attackRange + HEAD_R) ** 2 ||
        gap(s, exit) < s.attackRange + 58) return;
  }
  if (walk && lineBlockedByWalls(unit.x, unit.y, entry.x, entry.y, world.obstacles || ARENA_OBSTACLES, HEAD_R)) return;
  if (!unsafeExit(world, unit.team, exit)) return { entry, distance };
}

export function planCrossing(world, unit, target, nearestOppDist = Infinity, enemies) {
  if (!target || nearestOppDist < 320 || (target.kind !== 'defend_tower' && target.kind !== 'neutral_boss' &&
      target.kind !== 'escort' && target.kind !== 'defend_base' && target.kind !== 'rally' &&
      target.kind !== 'river' && target.kind !== 'drop' && !(target.kind === 'neutral_buff' && target.scouting) &&
      !(target.kind === 'clear_wave' && target.defending))) return;
  const route = crossingRoute(world, unit, target, enemies, target.kind === 'escort' ? 320 : 540);
  if (!route) return;
  const { entry } = route;
  if (portalAt(world, unit) === entry) return { portal: entry.id };
  return { angle: Math.atan2(entry.y - unit.y, entry.x - unit.x) };
}
