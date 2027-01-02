import { ARENA_OBSTACLES, COMBAT_DEPTH_CONFIG, MATCH_DAY_SECONDS, SKILL_CONFIG, WORLD_H, WORLD_W, riverBend, riverWidth } from './constants.js';
import { clamp } from './math.js';

// Rain wets the ground locally. Night changes takeoff, never the
// waterline. Animals and spells share the same cues.
export function isNight(sky) {
  return sky?.night >= .5;
}

// The river collects rain across the watershed. Local effects only
// collect what actually reaches their point on this side of the ridge.
export function rainfall(sky, x, y) {
  return sky?.rain > 0 ? sky.rain * rainExposure(x, y) : 0;
}

export function isRaining(sky, at) {
  return at ? rainfall(sky, at.x, at.y) >= .25 : sky?.rain >= .25;
}

export function snowCover(sky) {
  return sky?.condition === 'snow' ? sky.pack ?? sky.strength ?? 0 : 0;
}

// Reeds, the grass slope and their sounds all go quiet together.
export function nightInsects(sky, rain = sky?.rain || 0) {
  return (sky?.night || 0) * (1 - rain) * (1 - snowCover(sky));
}

export const RAIN_POOL = Object.freeze({ id: 'pulse_e', field: 'flood', radius: 132, duration: 5 });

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

function levelAt(t) {
  return ramp(t, 5, 9) - ramp(t, 17, 22);
}

// The same clock as updateMatchWeather, without rebuilding the whole
// sky several times just to price a route and a spell's settling time.
const skyTime = elapsed => Math.round(elapsed * 1000) % (WEATHER_PERIOD * 1000) / 1000;
export function forecastLevel(elapsed) {
  return levelAt(skyTime(elapsed) / (MATCH_DAY_SECONDS / 32) % 32);
}

const stages = [
  [4, '晴', '降雨'], [9, '涨水', '夜雨'], [15, '夜雨', '雨歇'],
  [17, '雨歇', '退水'], [22, '退水', '水落'], [26, '夜', '黎明'], [32, '黎明', '天晴'],
];

// Dawn, clouds, the first run-off, a dark but legible night, then ebb.
// The rain stops before the water retreats. No wall-clock or random input.
export function updateWeather(sky, elapsed, pace = 1) {
  const t = (elapsed / pace + (sky.wetStart ? 10 : 0)) % 32;
  // The pulse of rain reaches the river before it reaches the plains.
  // A lighter shower softens the push without drying the riverbed.
  const shower = ramp(t, 6, 7.2) * ramp(t, 9.45, 7.5);
  const interval = ramp(t, 11.55, 11.97) * ramp(t, 12.56, 12.1);
  sky.rain = (ramp(t, 4, 6) - ramp(t, 13, 15)) * (1 - .52 * shower - .57 * interval);
  sky.night = ramp(t, 6, 15) - ramp(t, 23, 31);
  sky.dawn = ramp(t, 23, 28) - ramp(t, 28, 32);
  // Dawn and dusk lean in opposite directions on the valley axis.
  // Keep the mirrored banks equally sunny at every accepted tick.
  sky.sunTilt = t > 19 ? (t - 38) / 12 : (t - 6) / 12;
  sky.level = levelAt(t);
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

// A front builds up, breaks, gathers again and finally passes.
// Sample absolute host time. Visiting a sky or skipping frames gives
// exactly the same field as playing through it.
function matchSky(sky, t) {
  sky.pack = 0;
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
      const p = (t - start) / (end - start);
      const envelope = ramp(p, 0, .24) * ramp(p, 1, .83);
      const lull = ramp(p, .48, .58) * ramp(p, .70, .61);
      const tail = key === 'storm' ? 0 : key === 'wind' ? .19 : .27;
      sky.strength = envelope * (1 - .61 * lull - tail * ramp(p, .69, .8));
      // A lull in snowfall does not melt the blanket underfoot.
      if (key === 'snow') sky.pack = ramp(p, 0, .32) * ramp(p, 1, .85);
    }
  }
  return sky;
}

// Only the high, permanent spines reach above the wind. Project
// once onto the two valley axes. Their shoulders feather the shadow
// across the wind and taller spines shelter a longer lee.
export const SKY_RIDGES = ARENA_OBSTACLES.filter(w => w.height > 100).map(w => {
  const u = (w.x1 + w.y1 - WORLD_W) * Math.SQRT1_2;
  const v = (w.y1 - w.x1) * Math.SQRT1_2;
  const du = (w.x2 + w.y2 - w.x1 - w.y1) * Math.SQRT1_2;
  const dv = (w.y2 - w.x2 - w.y1 + w.x1) * Math.SQRT1_2;
  return { wall: w, u, v, du, dv, radius: w.r, depth: w.r + .84 * w.height };
});

// Project the spine along the incoming ray. Height sets the reach,
// thickness the penumbra. A shift along the valley changes the facing
// of the lit slope, not its physical or line-of-sight collision.
function exposure(u, v, reach = 1, tilt = 0, breadth = 1) {
  let open = 1;
  for (let i = 0; i < SKY_RIDGES.length; i++) {
    const b = SKY_RIDGES[i];
    const span = b.du + tilt * b.dv;
    const offset = u - b.u - tilt * (b.v - v);
    const k = span ? clamp(offset / span, 0, 1) : 0;
    const across = Math.abs(offset - k * span);
    const r = b.radius * breadth;
    if (across > r * 1.4) continue;
    const behind = (b.v + k * b.dv - v) * Math.sign(v);
    const depth = b.depth * reach;
    if (behind < 0 || behind >= depth) continue;
    const shadow = ramp(across, r * 1.4, r * .55) * ramp(behind, depth, (b.radius + 28) * reach);
    open = Math.min(open, 1 - .93 * shadow);
  }
  return open;
}

export const RAIN_REACH = 2.05;
export const RAIN_BREADTH = 2.23;
export const SOLAR_BREADTH = 1.5;

export function rainExposure(x, y) {
  // Above the lowest part of the channel the two showers meet.
  const v = (y - x) * Math.SQRT1_2;
  const open = exposure((x + y - WORLD_W) * Math.SQRT1_2, v, RAIN_REACH, 0, RAIN_BREADTH);
  return 1 - (1 - open) * ramp(Math.abs(v), 74, 364);
}

export function shadowLength(tilt) {
  return .8 + 1.1 * Math.abs(tilt);
}

export function sunshine(sky, x, y) {
  if (!sky || sky.night >= 1) return 0;
  const tilt = sky.sunTilt ?? 0;
  const light = (1 - (sky.night || 0)) * (1 - .7 * (sky.rain || 0));
  return light * exposure((x + y - WORLD_W) * Math.SQRT1_2, (y - x) * Math.SQRT1_2,
    shadowLength(tilt), tilt, SOLAR_BREADTH);
}

// Sign in the (x - y) direction. The two banks slope down toward
// the same channel. The calm strip follows its meanders and width.
export function valleyWind(sky, x, y, aloft = false) {
  if (sky?.condition !== 'wind') return 0;
  const u = (x + y - (WORLD_W + WORLD_H) / 2) * Math.SQRT1_2;
  const v = (y - x) * Math.SQRT1_2;
  const bank = Math.abs(v - riverBend(u)) - riverWidth(u);
  // Footing and takeoff stay calm on the flat. Above the reeds the
  // same wind can still carry a spark almost to the water's edge.
  const calm = aloft ? 32 : 144;
  if (bank <= calm) return 0;
  return Math.sign(v) * sky.strength * ramp(bank, calm, calm + 196) * exposure(u, v);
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
  const at = skyTime(elapsed);
  return matchSky(updateWeather(sky, at, MATCH_DAY_SECONDS / 32), at);
}

export function inRunoff(sky, x, y) {
  if (x < WORLD_W / 2) { x = WORLD_W - x; y = WORLD_H - y; }
  if (Math.abs(x - POOL.x) > 110 || Math.abs(y - POOL.y) > RUN) return false;
  return basin(x, y, sky.front) <= 0;
}
