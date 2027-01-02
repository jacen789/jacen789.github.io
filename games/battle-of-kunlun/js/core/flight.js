import { STONE_SOURCE, STONE_SPEED, STONE_SKIP_SPEED } from './config.js';

// A lob has z(t) = launch + t * (landing - launch + bend * (1 - t)).
// A water skip starts a new, much flatter parabola. Crossing a mountain
// or changing its state never restarts the original flight.
function stoneBend(shot) {
  const seconds = (shot.maxRange || 0) / (shot.speed || (shot.skipped ? STONE_SKIP_SPEED : STONE_SPEED));
  // A longer skim travels forward, not higher than the ordinary rebound.
  const bend = 960 * seconds * seconds;
  return shot.skipped ? Math.min(78, bend) : bend;
}

export function projectileHeight(shot, distance = shot.dist || 0) {
  if (Number.isFinite(shot.height)) return shot.height;
  const t = Math.min(1, Math.max(0, distance / Math.max(1, shot.maxRange || shot.range || 500)));
  if (shot.ownerIdx === STONE_SOURCE) {
    const launch = shot.skipped ? 7 : 39;
    return launch + t * (7 - launch + stoneBend(shot) * (1 - t));
  }
  const rise = shot.loft || (shot.wallPierce ? 46 : shot.style === 'claw' ? 5 : 16);
  return 24 + rise * 4 * t * (1 - t);
}

// A ray enters the footprint at 'entry'. If already above the lip,
// solve for the descending intersection. The caller checks whether the
// shot still lies over THIS rock at that distance (including both caps).
export function crestContact(shot, entry, height) {
  const stone = shot.ownerIdx === STONE_SOURCE;
  const bend = stone ? stoneBend(shot) : 4 * shot.loft;
  if (!(bend > 0)) return entry;
  const launch = stone ? (shot.skipped ? 7 : 39) : 24;
  const slope = bend + (stone ? 7 : 24) - launch;
  const length = shot.maxRange ?? shot.range;
  const flown = shot.dist || 0;
  const t = (flown + entry) / length;
  if (launch + t * (slope - bend * t) <= height) return entry;
  const root = Math.sqrt(Math.max(0, slope * slope + 4 * bend * (launch - height)));
  return Math.max(entry, length * (slope + root) / (2 * bend) - flown);
}
