import { pointToSegmentDistSq } from './math.js';

// Both the marker and damage check use the centre of the feet. The aim
// point is fixed at the start of the tell, even if the quarry turns back.
// A stationary player needs time to recognise the cue before leaving
// the radius. A longer tell does not increase the interval between blows.
export const WILD_STRIKES = Object.freeze({
  blue_buff: { line: true, radius: 37, windup: .56, speed: 126, reach: 156 },
  red_buff: { line: false, radius: 55, windup: .66, speed: 175, reach: 95 },
  tyrant: { line: true, radius: 52, windup: .62, speed: 102, reach: 166 },
  overlord: { line: false, radius: 74, windup: .72, speed: 154, reach: 148 },
});

export const WILD_IMPACT_SECONDS = .24;
export const BOSS_ROAM_RADIUS = 72;

// Keep the two crossing exits outside the alert rings.
export function alertRadius(camp) {
  return Math.min(camp.atkRange, camp.isBoss ? 206 : 175);
}

export function inWildStrike(camp, unit) {
  const { radius, line } = WILD_STRIKES[camp.kind];
  const { x, y } = camp.strike;
  const offset = line ? pointToSegmentDistSq(unit.x, unit.y, camp.x, camp.y, x, y)
    : (unit.x - x) ** 2 + (unit.y - y) ** 2;
  return offset <= radius ** 2;
}
