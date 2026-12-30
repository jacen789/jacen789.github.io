import { COMBAT_DEPTH_CONFIG, MATCH_DAY_SECONDS, SKILL_CONFIG, WORLD_H, WORLD_W, riverBend, riverWidth } from './constants.js';
import { clamp } from './math.js';

// Rain wets the ground locally. Night changes takeoff, never the
// waterline. The animals and the two related skills share these cues.
export function isNight(sky) {
  return sky?.night >= .5;
}

export function isRaining(sky) {
  return sky?.rain >= .25;
}

export function snowCover(sky) {
  return sky?.condition === 'snow' ? sky.strength ?? 0 : 0;
}

// Reeds, the grass slope and their sounds all go quiet together.
export function nightInsects(sky) {
  return (sky?.night || 0) * (1 - (sky?.rain || 0)) * (1 - snowCover(sky));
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

// Two different days share the same hydrology. The local rain lesson
// runs its own short clock and does not opt into these match events.
export const WEATHER_PERIOD = MATCH_DAY_SECONDS * 2;
export const CONDITIONS = Object.freeze({
  wind: { name: '谷风', sign: '风', hint: '顺风下坡加速', cue: '顺风下坡，近岸风停' },
  storm: { name: '雷雨', sign: '雷', hint: '水中雷传更远', cue: '水中易见，传雷更远' },
  mist: { name: '河雾', sign: '雾', hint: '静行涉水隐蔽', cue: '水中静行，更难被看见' },
  snow: { name: '飞雪', sign: '雪', hint: '踏雪留下足迹', cue: '狌狌避雪，地上留足迹' },
});

// The second gust follows the ebb so even the low reeds have time to dry.
const skies = [
  [6, 23, 'wind'], [38, 55, 'storm'], [68, 85, 'mist'], [94, 110, 'snow'],
  [132, 147, 'mist'], [169, 179, 'storm'], [216, 227, 'wind'],
];

function matchSky(sky, t) {
  sky.condition = null;
  sky.strength = sky.conditionLeft = sky.conditionAge = 0;
  for (let i = 0; i <= skies.length; i++) {
    const [start, end, key] = skies[i % skies.length];
    if (t < start || i === skies.length) {
      sky.incoming = key;
      sky.arrival = start + (i === skies.length ? WEATHER_PERIOD : 0) - t;
      break;
    }
    if (t < end) {
      sky.condition = key;
      sky.conditionLeft = end - t;
      sky.conditionAge = t - start;
      sky.strength = ramp(t, start, start + 2) * ramp(t, end, end - 2);
    }
  }
  return sky;
}

// Sign in the (x - y) direction. The two banks slope down toward
// the same channel. The calm strip follows its meanders and width.
export function valleyWind(sky, x, y) {
  if (sky?.condition !== 'wind') return 0;
  const u = (x + y - (WORLD_W + WORLD_H) / 2) * Math.SQRT1_2;
  const v = (y - x) * Math.SQRT1_2 - riverBend(u);
  return Math.sign(v) * sky.strength * ramp(Math.abs(v) - riverWidth(u), 144, 340);
}

// The cross-valley component is symmetric under a half turn. A loose
// feather or stone samples it once, a walker at each step.
function alongWind(sky, origin, bearing) {
  const along = (Math.cos(bearing) - Math.sin(bearing)) * Math.SQRT1_2;
  return along * valleyWind(sky, origin.x, origin.y);
}

export function windReach(sky, origin, bearing, range) {
  if (sky?.condition !== 'wind') return range;
  return range * (1 + .065 * alongWind(sky, origin, bearing));
}

export function windStride(sky, actor, bearing) {
  if (sky?.condition !== 'wind' || actor.pulsePushTime > 0 || actor.dashTimer > 0) return 1;
  return 1 + .1 * Math.max(0, alongWind(sky, actor, bearing));
}

export function waterEchoReach(sky) {
  const echo = SKILL_CONFIG.waterEcho;
  return echo.reach + (sky?.condition === 'storm' ? echo.stormBonus * sky.strength : 0);
}

// Matches run the same sequence more slowly. Only accepted host time
// drives a guest's terrain. Lost frames cannot add a second clock.
const phaseSign = { 降雨: '雨', 夜雨: '满', 雨歇: '歇', 退水: '退', 水落: '落', 黎明: '曙', 天晴: '晴' };

// One preview in the clock gutter. Read the simulation clock directly:
// pausing, skipping or joining mid-match must not start another timer.
export function nextSkyChange(sky, elapsed) {
  if (!sky || !Number.isFinite(sky.arrival)) return null;
  const decision = COMBAT_DEPTH_CONFIG.overdrivePhaseSec - elapsed;
  if (decision > 0 && decision <= 5) return { name: '决胜', sign: '决', seconds: Math.ceil(decision) };
  let left = sky.remaining, name = sky.next, sign = phaseSign[name];
  if (name === '夜雨') name = '河水涨满';
  // Night hunters switch halfway through the light ramp.
  const untilDark = 10.5 * MATCH_DAY_SECONDS / 32 - elapsed % MATCH_DAY_SECONDS;
  if (untilDark > 0 && untilDark < left) {
    left = untilDark;
    name = '入夜';
    sign = '夜';
  }
  if (sky.arrival < left) {
    left = sky.arrival;
    const incoming = CONDITIONS[sky.incoming];
    name = incoming?.name;
    sign = incoming?.sign;
  }
  return sign && left > 0 && left <= 5 ? { name, sign, seconds: Math.ceil(left) } : null;
}

export function updateMatchWeather(sky, elapsed) {
  // Use the wire clock's millisecond resolution on both sides, including
  // the exact tick when the lip is first covered.
  const at = Math.round(elapsed * 1000) % (WEATHER_PERIOD * 1000) / 1000;
  return matchSky(updateWeather(sky, at, MATCH_DAY_SECONDS / 32), at);
}

export function inRunoff(sky, x, y) {
  if (x < WORLD_W / 2) { x = WORLD_W - x; y = WORLD_H - y; }
  if (Math.abs(x - POOL.x) > 110 || Math.abs(y - POOL.y) > RUN) return false;
  return basin(x, y, sky.front) <= 0;
}
