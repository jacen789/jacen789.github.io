import { resting } from './wild-habits.js';
import { hasWaterPath } from './valley.js';
import { pointToSegmentDistSq } from './math.js';

// Both the marker and damage check use the centre of the feet. The aim
// point is fixed at the start of the tell, even if the quarry turns back.
// A stationary player needs time to recognise the cue before leaving
// the radius. A longer tell does not increase the interval between blows.
export const WILD_STRIKES = Object.freeze({
  blue_buff: { line: true, radius: 37, windup: .56, speed: 126, reach: 156 },
  red_buff: { line: false, radius: 55, windup: .66, speed: 175, reach: 95 },
  fledgling: { line: true, radius: 19, windup: .48, speed: 146, reach: 156 },
  young_ape: { line: false, radius: 33, windup: .46, speed: 212, reach: 62 },
  flood_ape: {
    line: false, radius: 56, windup: .73, speed: 137, reach: 137,
    field: 'flood', groundRadius: 103, duration: 3.8,
  },
  earth_boar: {
    line: false, radius: 61, windup: .77, speed: 164, reach: 100,
    field: 'bank', groundRadius: 96, duration: 3.8,
  },
  heluo: { line: true, radius: 36, windup: .72, speed: 147, reach: 110, push: 30 },
  tyrant: { line: true, radius: 52, windup: .62, speed: 102, reach: 166 },
  overlord: { line: false, radius: 74, windup: .72, speed: 154, reach: 148 },
});

export const WILD_IMPACT_SECONDS = .24;
export const WILD_SHOCK_SECONDS = .28;
export const WILD_SHOCK_WINDUP = .85;

// Fraction of the tell where a missile leaves the animal. A close
// strike commits at contact instead. Neither changes the damage tick.
export function wildLaunch(camp) {
  if (camp.kind === 'blue_buff' || camp.kind === 'fledgling') return .2;
  if (camp.kind === 'red_buff' && Math.hypot(camp.strike.x - camp.x, camp.strike.y - camp.y) >
      WILD_STRIKES.red_buff.reach + 25) return .16;
  return 1;
}

export const WILD_GROUND_BONUS_SECONDS = 3;
export { BOSS_ROAM_RADIUS } from './config.js';

// Only the host knows which nest made a patch. Both sides see the same
// remaining lifetime, never the hunter's identity or the parent's state.
export function campGround(world, camp) {
  const skill = WILD_STRIKES[camp.kind];
  if (!skill?.field) return;
  for (const z of world.zones || []) {
    if (z.originCamp === camp.id && z.artId === camp.kind && z.kind === skill.field &&
        z.team === -1 && z.life > 0 && z.delay === 0) return z;
  }
}

export function nestKeeper(world, animal) {
  if (!animal.parentId) return animal;
  const keeper = world.neutrals[animal.parentIndex];
  if (keeper?.id === animal.parentId) return keeper;
  return world.neutrals.find(n => n.id === animal.parentId) ?? animal;
}

// Keep the two crossing exits outside the alert rings.
export function alertRadius(camp, awake = false) {
  if (!awake && camp.habit === 'calm') return 0;
  if (!awake && resting(camp)) return camp.isBoss ? 148 : 108;
  return Math.min(camp.atkRange, camp.isBoss ? 206 : 175);
}

// Evaluate both the locked waterway and the feet of anyone grazing it.
// A bank can break the crest even when its two ends are still wet.
export function waveConnected(world, camp) {
  return hasWaterPath(world, camp, camp.strike);
}

export function inWildStrike(camp, unit, world = null) {
  const { radius, line } = WILD_STRIKES[camp.kind];
  const { x, y } = camp.strike;
  const offset = line ? pointToSegmentDistSq(unit.x, unit.y, camp.x, camp.y, x, y)
    : (unit.x - x) ** 2 + (unit.y - y) ** 2;
  if (offset > radius ** 2) return false;
  return camp.kind !== 'heluo' || !world || (waveConnected(world, camp) && hasWaterPath(world, camp, unit));
}
