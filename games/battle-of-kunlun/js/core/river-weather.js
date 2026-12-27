import { MATCH_DAY_SECONDS, WORLD_H, WORLD_W } from './constants.js';
import { clamp } from './math.js';

// Rain wets the ground locally. Night changes takeoff, never the
// waterline. The animals and the two related skills share these cues.
export function isNight(sky) {
  return sky?.night >= .5;
}

export function isRaining(sky) {
  return sky?.rain >= .25;
}

export const RAIN_POOL = Object.freeze({ id: 'pulse_e', field: 'flood', radius: 132, duration: 3.2 });

// A quiet patch gives no attack warning across a ridge.
export function quietGround(zone) {
  return zone.team === -1 || zone.artId === RAIN_POOL.id;
}

// Physical landmarks on the south-east bend. Its partner uses a half turn.
// Only the lip between the spring and the main river will overflow.
export const POOL = Object.freeze({ x: 2412, y: 2120 });
export const GULLY = Object.freeze({ x: 2363, y: 2256 });
export const RUN = Math.hypot(GULLY.x - POOL.x, GULLY.y - POOL.y);
const east = (GULLY.x - POOL.x) / RUN;
const south = (GULLY.y - POOL.y) / RUN;

// Signed ground distance in the basin. Negative is below the waterline.
// The same profile is sampled by the mesh authoring script. Rising water
// reaches only as far along the winding channel as the current front.
export function basin(x, y, front) {
  const dx = x - POOL.x, dy = y - POOL.y;
  const along = dx * east + dy * south;
  const across = dy * east - dx * south;
  const pool = Math.min(Math.hypot((dx - dy * .24) * .63, dy + 9) - 35,
    Math.hypot(dx + 38, dy + 13) - 25, Math.hypot(dx - 41, dy - 5) - 23);
  const bend = 7 * Math.sin((along - 24) / 26);
  const width = 27 + Math.min(24, (along - 50) ** 2 * .007);
  return Math.min(pool, Math.max(-along, along - front, Math.abs(across - bend) - width));
}

function ramp(t, a, b) {
  const f = clamp((t - a) / (b - a), 0, 1);
  return f * f * (3 - 2 * f);
}

const stages = [
  [4, '晴', '降雨'], [9, '涨水', '夜雨'], [15, '夜雨', '雨歇'],
  [17, '雨歇', '退水'], [22, '退水', '水落'], [26, '夜', '黎明'], [32, '黎明', '天晴'],
];

// Dawn, clouds, the first run-off, a dark but legible night, then ebb.
// The rain stops before the water retreats. No wall-clock or random input.
export function updateWeather(sky, elapsed, pace = 1) {
  const t = (elapsed / pace + (sky.wetStart ? 10 : 0)) % 32;
  sky.rain = ramp(t, 4, 6) - ramp(t, 13, 15);
  sky.night = ramp(t, 6, 15) - ramp(t, 23, 31);
  sky.dawn = ramp(t, 23, 28) - ramp(t, 28, 32);
  sky.level = ramp(t, 5, 9) - ramp(t, 17, 22);
  sky.front = RUN * sky.level;
  sky.foraging = ramp(t, 15.25, 17) - ramp(t, 17.5, 20);
  for (const [end, phase, next] of stages) {
    if (end <= t) continue;
    sky.phase = phase;
    sky.next = next;
    sky.remaining = (end - t) * pace;
    break;
  }
  return sky;
}

// Matches run the same sequence more slowly. Only accepted host time
// drives a guest's terrain. Lost frames cannot add a second clock.
export function updateMatchWeather(sky, elapsed) {
  // Use the wire clock's millisecond resolution on both sides, including
  // the exact tick when the lip is first covered.
  return updateWeather(sky, Math.round(elapsed * 1000) / 1000, MATCH_DAY_SECONDS / 32);
}

export function inRunoff(sky, x, y) {
  if (x < WORLD_W / 2) { x = WORLD_W - x; y = WORLD_H - y; }
  if (Math.abs(x - POOL.x) > 110 || Math.abs(y - POOL.y) > RUN) return false;
  return basin(x, y, sky.front) <= 0;
}
