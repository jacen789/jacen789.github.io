// A degree of warmth, a fraction of retained water, and the depth of
// loose sediment. None of these is a second water surface: a damp foot
// cannot conduct a bolt or support a swimmer.
import { WORLD_W, WORLD_H, groundHeight } from './config.js';
import { clamp } from './math.js';
import { rainExposure, sunshine, snowCover } from './river-weather.js';

export function warmth(sky, x, y) {
  if (!sky) return .65;
  return clamp(.48 + .45 * sunshine(sky, x, y) - groundHeight(x, y) * .00135 -
    .12 * (sky.night || 0) - .38 * snowCover(sky), 0, 1);
}

// The catchment's falling limb acts as a clock for drainage. The
// same date at a practice stop, after a reconnect, or after an entire
// shower must give the same result. Sunlit sand drains before silt.
export function moisture(sky, x, y, sand = false) {
  if (!sky || !(sky.level > 0 || sky.rain > 0 || sky.pack > 0)) return 0;
  const heat = warmth(sky, x, y);
  const retained = (sky.level || 0) * (1 - .66 * heat) * (sand ? .46 : 1);
  const fall = Math.max(sky.rain || 0, retained, snowCover(sky) * heat);
  return fall * rainExposure(x, y);
}

// Long clay tongues below gullies, ribbons of wind-blown sand on the
// high trails. The narrow end points back to the source. Both feet and
// the painter use this profile, including the half-turned partner.
const fans = [
  [348, 1274, 151, 71, 1.21], [1274, 348, 151, 71, .36],
  [785, 1076, 165, 73, -.37], [1076, 785, 165, 73, 1.94],
  [1394, 1656, 152, 88, .62], [1656, 1394, 152, 88, .95],
  [2352, 2138, 144, 79, 1.83],
  [266, 1696, 216, 84, -1.45, true], [1687, 615, 179, 128, .24, true],
  [747, 1480, 103, 46, .63, true], [557, 1996, 146, 69, -.41, true], [1974, 815, 162, 80, -.95, true],
];
export const DEPOSITS = fans.flatMap(([x, y, length, width, angle, sand = false]) => {
  const c = Math.cos(angle), s = Math.sin(angle);
  const bound = Math.hypot(length, width);
  return [{ x, y, c, s, length, width, bound, sand },
    { x: WORLD_W - x, y: WORLD_H - y, c: -c, s: -s, length, width, bound, sand }];
});

export function depositProfile(u) {
  return (1 - u * u) * (.88 + .26 * u + .09 * Math.sin(u * 11));
}

// The upland lip stays fixed as a fan spreads into its hollow.
// Rain lays down silt. At a dry saddle only a gust unfurls the tail.
export function fanScale(f, sky) {
  if (f.sand) return .72 + .28 * (sky?.condition === 'wind' ? sky.strength : 0);
  return .68 + .32 * (sky?.level || 0);
}

function depositDepth(f, sky, x, y) {
  const dx = x - f.x, dy = y - f.y;
  const scale = fanScale(f, sky);
  const u = ((dx * f.c + dy * f.s) / f.length + 1) / scale - 1;
  if (Math.abs(u) >= 1) return 0;
  const v = (dy * f.c - dx * f.s) / (f.width * scale);
  return Math.max(0, depositProfile(u) - v * v);
}

export function depositAt(sky, x, y) {
  for (let i = 0; i < DEPOSITS.length; i++) {
    const f = DEPOSITS[i], dx = x - f.x, dy = y - f.y;
    if (Math.abs(dx) > f.bound || Math.abs(dy) > f.bound) continue;
    if (depositDepth(f, sky, x, y) > 0) return f;
  }
  return null;
}

// Positive means slippery silt, negative means energy-absorbing dry
// sand. Grade the last few strides so crossing the rim never snaps.
export function looseGround(sky, x, y) {
  if (!sky) return 0;
  const f = depositAt(sky, x, y);
  if (!f) return 0;
  const wet = moisture(sky, x, y, f.sand);
  const give = f.sand ? -Math.max(0, 1 - 2.2 * wet) : clamp((wet - .22) * 1.7, 0, 1);
  return Math.min(1, depositDepth(f, sky, x, y) * 3) * give;
}
