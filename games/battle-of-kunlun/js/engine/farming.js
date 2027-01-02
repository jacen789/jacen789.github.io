import { ARENA_NEUTRAL_CAMPS, COMBAT_DEPTH_CONFIG, TEAM_BLUE } from '../core/constants.js';
import { lineBlockedByWalls } from '../core/math.js';
import { getMechTier } from '../core/roster.js';
import { crossingRoute } from './crossings.js';

export const farming = world => world.simTime < COMBAT_DEPTH_CONFIG.overdrivePhaseSec;

export function nearWave(world, soldier, hero) {
  return (hero.x - soldier.x) ** 2 + (hero.y - soldier.y) ** 2 <= 440 ** 2 &&
    !lineBlockedByWalls(hero.x, hero.y, soldier.x, soldier.y, world.obstacles);
}

// Use the physical lane on both sides, not its name on the rotated map.
export function holdsLane(soldier, hero) {
  return soldier.lane && hero.lane === soldier.lane && hero.role !== 'assassin';
}

// Solo farming should catch a team up, not keep its strongest seat on
// an endless circuit. A respawning teammate still owns their level.
export function leadsTeam(world, hero) {
  const level = getMechTier(hero).level;
  if (level < 3 || world.practice || !farming(world)) return false;
  let teammate = false;
  for (const m of world.mechs) {
    if (m === hero || m.team !== hero.team) continue;
    if (getMechTier(m).level > level - 2) return false;
    teammate = true;
  }
  return teammate;
}

// A scout can remember walking past an empty nest. It cannot read a
// hidden animal's life, displacement or respawn clock. Search only fixed
// homes on our side of the river, leaving the fish to chance encounters.
const homes = new Map(ARENA_NEUTRAL_CAMPS.filter(c => !c.isBoss && c.kind !== 'heluo')
  .map(c => [c.id, c]));

export function scoutLairs(world, self, state, consider, enemies) {
  if (!world.hasSight || !state) return;
  const checked = state.checked ??= new Map();
  const now = world.simTime;
  let next, nearest;
  for (const animal of world.neutrals || []) {
    const home = homes.get(animal.id);
    if (!home || (home.x < home.y) !== (self.team === TEAM_BLUE) || checked.get(home) > now) continue;
    const dist = Math.hypot(home.x - self.x, home.y - self.y);
    const route = dist > 950 && crossingRoute(world, self, home, enemies);
    const travel = route ? route.distance + 90 : dist;
    if (travel > 1720) continue;
    // Seeing a farther nest is independent of which one wins the route.
    // The map lists the two river species in opposite order on each bank.
    if (world.hasSight(self.team, home)) {
      checked.set(home, now + home.respawnCd / 2);
      continue;
    }
    if (next && (travel > nearest || (travel === nearest && home.kind > next.kind))) continue;
    next = home;
    nearest = travel;
  }
  if (next) consider({
    x: next.x, y: next.y, dist: Math.hypot(next.x - self.x, next.y - self.y),
    kind: 'neutral_buff', scouting: true, label: '探查' + next.name,
  }, 1170); // Ahead of waiting for a file (1160), below a live defence.
}
