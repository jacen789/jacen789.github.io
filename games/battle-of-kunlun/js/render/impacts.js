// A spent attack should read as an impact, even after an early release.
// Keep the footprint on the ground, then lift its spray, claws or feathers.

import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { lineBlockedByWalls } from '../core/math.js';
import { clipContact } from './terrain-cover.js';
import { spellBursts } from './spell-bursts.js';
import { TAU, disk, enemyColor, halo, polygon, stand } from './space.js';
import { brush, discharge, ease, fade, fleck } from './pigment.js';
import { flame } from './projectiles.js';

const rise = RISE_SCALE / GROUND_SCALE;
const plume = ['#ff6857', '#ffbd4f', '#78dfa4', '#5ad5ff', '#e8adff'];
const light = '#fffad5';

function stroke(ctx, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

// One sky strike, then the discharge races along the ground. Break the
// bolt at its elbow as it fades. The extra fork belongs to a charged leap.
function thunder(ctx, { radius, charged }, t, quiet, view) {
  const size = charged ? 1.19 : 1;
  const flash = fade(1 - t * 2.16);
  const r = Math.min(224, radius) * size;
  const light = view.light && !quiet ? view.light * (view.cinema ? .45 : .21) : 0;
  halo(ctx, 0, 0, (77 + r * .48) * size, 62 + r * .28, '#8850e4', .53 + .44 * flash);
  if (light) halo(ctx, 0, 0, 184, 132, '#c9baff', light * (1 - t));
  if (flash && !view.reduced) {
    ctx.save();
    stand(ctx, 0, 0);
    ctx.globalAlpha *= flash;
    const h = (quiet ? 96 : 211) * size;
    ctx.rotate(-1.43);
    halo(ctx, h * .45, 0, h * .72, 35, '#b992ff', .94);
    discharge(ctx, h * .59, -16, charged ? 8 : 6, quiet);
    ctx.translate(h * .59, 0);
    ctx.globalAlpha *= fade(1 - 3 * t);
    ctx.rotate(-.18);
    discharge(ctx, h * .43, 9, 4, true);
    if (charged && !quiet) {
      ctx.rotate(2.35);
      discharge(ctx, h * .49, -13, 4, false);
    }
    ctx.restore();
  }
  for (let i = 0; i < (quiet ? 2 : 4); i++) {
    const beat = Math.max(0, t - i * .041);
    if (!beat) continue;
    const head = r * (.98 - i * .09) * ease(beat * 4);
    const tail = head * fade(beat * 1.35);
    ctx.save();
    ctx.rotate(i * 2.39 + .29);
    ctx.translate(tail, 0);
    const length = head - tail;
    brush(ctx, length, 0, length, i % 2 ? -33 : 27, '#a88aff', .92);
    discharge(ctx, length, (i % 2 ? 1 : -1) * Math.min(15, length * .13), 4.7 * (1 - beat), quiet);
    if (!quiet) {
      halo(ctx, length - 2, 0, 21, 14, '#dfacff', .88);
      fleck(ctx, length + 6, -23 * beat, 7, -4, .72, '#fff1b8');
    }
    ctx.restore();
  }
  halo(ctx, 0, 0, 55 * size, 37 * size, '#fff5c8', .92 * flash);
}

// A few fitted scutes slide into place at the turtle's sides. The
// lasting shield is drawn on each protected ally, never across the gap.
function carapace(ctx, { radius }, t, quiet) {
  const lift = Math.sin(Math.PI * (.07 + t * .93));
  // Leave space for the two persistent flanks and the charge count.
  const d = Math.min(quiet ? 74 : 87, 38 + radius * .47) - 20 * fade(t);
  for (let side = -1; side <= 1; side += 2) {
    for (let i = quiet ? 0 : 1; i >= 0; i--) {
      const f = ease(t * 4 - .48 * i);
      if (f < .04) continue;
      ctx.save();
      stand(ctx, side * d * (i ? .78 : 1), d * (i ? -.47 : .27), lift * (i ? 42 : 18));
      ctx.globalAlpha *= (i ? .57 : .81) * fade((1 - t) * 1.8);
      ctx.scale(side * f * (i ? .46 : .74), f * (i ? .5 : .75) * (.48 + .52 * lift));
      ctx.rotate(i ? -.58 + t * .4 : .17 + .32 * (1 - lift));
      halo(ctx, 0, -8, 49, 57, '#edac37', .57);
      ctx.beginPath();
      ctx.moveTo(-7, -42);
      ctx.quadraticCurveTo(19, -42, 23, -21);
      ctx.quadraticCurveTo(26, 8, 3, 23);
      ctx.quadraticCurveTo(-16, 21, -23, 2);
      ctx.quadraticCurveTo(-8, -21, -7, -42);
      ctx.fillStyle = '#804425ce';
      ctx.fill();
      stroke(ctx, '#ffdb78', 2.4);
      polygon(ctx, [-6, -38, 12, -31, 17, -9, 2, 12, -16, 0], '#ce812bc9');
      ctx.beginPath();
      ctx.moveTo(-5, -38);
      ctx.quadraticCurveTo(22, -31, 16, -7);
      ctx.quadraticCurveTo(1, -22, -12, -8);
      ctx.fillStyle = '#ffe497';
      ctx.fill();
      if (!quiet && !i) {
        ctx.rotate(-1.18);
        brush(ctx, 39, 3, 75, 21, '#f9bb43', .73);
      }
      ctx.restore();
    }
  }
}

// The base fans across the ground while the lip rises vertically. A
// broken tip, two foam streaks and a much smaller return splash prevent
// several adjacent hits from joining up into one bright circumference.
function breaker(ctx, x, y, side, span, lift, quiet, view) {
  // A radial pulse can put one of the three crests inside solid rock.
  if (!view.survey && lineBlockedByWalls(x, y, x, y, view.world?.obstacles)) return;
  ctx.save();
  clipContact(ctx, view, x, y, 72, 22, 116);
  stand(ctx, x, y);
  ctx.scale(side * span, lift);
  ctx.beginPath();
  ctx.moveTo(-44, 6);
  ctx.bezierCurveTo(5, -1, 4, -49, 43, -47);
  ctx.quadraticCurveTo(66, -48, 66, -28);
  ctx.bezierCurveTo(41, -49, 54, -6, 20, 3);
  ctx.quadraticCurveTo(3, 10, -44, 6);
  ctx.fillStyle = '#197eacdf';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-40, 4);
  ctx.bezierCurveTo(-1, 0, 8, -57, 50, -46);
  ctx.quadraticCurveTo(36, -44, 31, -33);
  ctx.lineTo(41, -38);
  ctx.bezierCurveTo(32, -29, 29, -5, -40, 4);
  ctx.fillStyle = '#5ddbec';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-28, 2);
  ctx.bezierCurveTo(3, -5, 15, -57, 50, -45);
  ctx.quadraticCurveTo(62, -43, 65, -31);
  ctx.quadraticCurveTo(47, -60, 18, -19);
  ctx.quadraticCurveTo(8, -3, -28, 2);
  ctx.fillStyle = '#ebffff';
  ctx.fill();
  fleck(ctx, 8, 5, 41, -4, .17, '#9cf8ff');
  if (!quiet) {
    brush(ctx, 41, -36, 78, -49, '#80e4fa', .64);
    fleck(ctx, 9, -44, 4, -5, .86, '#e7ffff');
    fleck(ctx, 18, -56, 5, -4, .98, '#bef6ff');
    disk(ctx, 61, -48, 2.7, '#edffff');
  }
  ctx.restore();
}

function surge(ctx, { x, y, radius, maxRadius, style }, t, quiet, view) {
  const spring = style === 'flood_e';
  const d = Math.min(184, spring ? maxRadius * (1 - t) : radius);
  const lift = .21 + Math.sin(Math.PI * (.12 + .88 * t)) * (spring ? 1.22 : .85);
  const span = Math.min(quiet ? .72 : 1, .32 + maxRadius / 206);
  const side = spring ? -1 : 1;
  breaker(ctx, x - .67 * d, y - .29 * d, -side, span, lift, quiet, view);
  breaker(ctx, x + .55 * d, y + .16 * d, side, span * .86, lift * .75, quiet, view);
  if (!quiet) breaker(ctx, x - .14 * d, y + .62 * d, -side, span * .63, lift * .45, true, view);
}

// Drops always land on the same piece of ground. Stagger the little
// splashes across the rain front without imparting a false cast direction.
const showers = [
  [-.56, -.19, .09], [.54, -.46, .29], [.26, .55, .19],
  [.74, .2, .04], [-.3, .38, .36], [.02, -.62, .16], [-.72, .26, .24],
];
function downpour(ctx, sw, t, quiet, view) {
  const r = Math.min(283, sw.maxRadius);
  for (let i = 0; i < (quiet ? 3 : showers.length); i++) {
    const [x, y, at] = showers[i];
    const f = t - at;
    if (f < -.23 || f > .52) continue;
    ctx.save();
    const px = sw.x + x * r, py = sw.y + y * r;
    clipContact(ctx, view, px, py, 54, 13, f < 0 ? 160 : 68);
    stand(ctx, px, py);
    if (f < 0) {
      ctx.translate(-f * 84, f * 304);
      fleck(ctx, 2, -7, -10, 31, .29, '#72d6ff');
      fleck(ctx, 0, -3, -7, 19, .21, '#ecfcfe');
    } else {
      const crown = Math.sin(f * 6);
      ctx.globalAlpha *= fade((.54 - f) * 4);
      ctx.scale(.54 + 1.27 * f, .18 + crown);
      halo(ctx, 0, -2, 54, 24, '#55bff7', .78);
      for (let side = -1; side <= 1; side += 2) {
        const h = (side === 1 ? 23 : 36) * (.7 + .36 * Math.sin(i * 5));
        const span = side * (23 + 34 * f);
        ctx.beginPath();
        ctx.moveTo(0, 4);
        ctx.quadraticCurveTo(side * 7, -h, span, -h * .62);
        ctx.quadraticCurveTo(side * 14, -h * .56, side * 9, -2);
        ctx.quadraticCurveTo(span, 6, span * 1.42, 1);
        ctx.quadraticCurveTo(span * .66, 11, 0, 4);
        ctx.fillStyle = side === 1 ? '#83e5ff' : '#bcffff';
        ctx.fill();
        if (!quiet) fleck(ctx, span, -h, side * 6, 4, .88, '#fffffa');
      }
      fleck(ctx, -2, -11, 4, -20, .61, '#f2ffff');
    }
    ctx.restore();
  }
}

export function feather(ctx, color) {
  ctx.beginPath();
  ctx.moveTo(-30, 0);
  ctx.bezierCurveTo(-8, -11, 4, -20, 37, -6);
  ctx.quadraticCurveTo(15, -4, 5, 5);
  ctx.lineTo(7, -1);
  ctx.lineTo(-1, 7);
  ctx.quadraticCurveTo(-14, 12, -30, 0);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-41, 6);
  ctx.quadraticCurveTo(-6, -9, 27, -6);
  ctx.quadraticCurveTo(-8, -4, -41, 6);
  ctx.fillStyle = light;
  ctx.fill();
  fleck(ctx, -6, -7, 7, -6, .48, '#fff4c6a6');
}

// Luan spreads two five-colour fans. The eagle drops a smaller crown
// of golden quills before its three talon marks arrive.
function wings(ctx, { radius: r, style }, t, quiet) {
  const gold = style === 'pinion';
  const d = Math.min(r, gold ? 120 : 184);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    const count = gold || quiet ? 3 : 5;
    for (let i = 0; i < count; i++) {
      const w = i / (count - 1);
      const unfurl = ease(t * 3.6 - w * .59);
      const a = (w * 1.61 - .86) * (.39 + .61 * unfurl) - .13;
      const u = d * (1 - w * .31) * (.42 + unfurl * .58);
      const x = u * Math.cos(a), y = u * Math.sin(a);
      const h = (16 + 46 * (1 - w)) * Math.sin(Math.PI * (.19 + .81 * t));
      ctx.save();
      stand(ctx, x, y, h);
      ctx.rotate(a - .38 + t * .77 + .23 * w);
      const scale = (quiet ? .75 : 1.12) * (1 - w * .28) * (.55 + .45 * unfurl);
      ctx.scale(scale, scale * (.6 + .48 * Math.sin(t * 4.9 + .5 + w)));
      if (!quiet) brush(ctx, 14, 4, 68, 30, gold ? '#f6ba48' : plume[Math.round(w * 4)], .91);
      feather(ctx, gold ? '#e69d35' : plume[Math.round(w * 4)]);
      ctx.restore();
    }
    ctx.restore();
  }
}

function rake(ctx, { radius: r, style }, t, quiet) {
  const hunter = style === 'talon';
  const n = hunter ? 1 : 2;
  const length = Math.max(28, Math.min(112, r * 1.18));
  ctx.save();
  ctx.rotate(hunter ? .43 : -.93);
  for (let i = -n; i <= n; i++) {
    const beat = t - .032 * (i + n);
    if (beat < 0) continue;
    const reach = length * (1 - Math.abs(i) * .16);
    const f = ease(beat * 3.2);
    const y = reach * (2 * f - 1);
    const span = Math.min(130, reach * 2 * f) * (1 - .62 * t);
    const color = hunter ? '#ffae35' : '#e84128';
    ctx.save();
    ctx.translate(i * (hunter ? 28 : 23) + 19 - 35 * f, y);
    ctx.rotate(1.6 + i * .08 + t * .21);
    brush(ctx, 0, 0, span, hunter ? 29 : 24, color);
    fleck(ctx, -span * .22, -4, span * .41, 5, .16, hunter ? '#fff5b2' : '#ff8e45');
    if (!quiet) {
      halo(ctx, -3, 0, 29, 22, color, .63);
      fleck(ctx, 5, -3, 11, 3, .69, light);
      fleck(ctx, 15, -24 * t, 5, -3, .97, '#ffd684');
    }
    ctx.restore();
  }
  ctx.restore();
}

const tufts = [[-.84, -.24], [.66, -.57], [.32, .66]];

// Three loose tufts of fox-fire. The pull folds them towards the
// shadow, while the decoy releases its nine tips at different heights.
function wisps(ctx, { radius, maxRadius, style }, t, quiet) {
  const pull = style === 'whorl';
  const d = pull ? Math.max(21, (1 - t) * maxRadius) : radius;
  const color = pull ? '#d997ff' : '#41ebd4';
  for (const [u, v] of tufts) {
    const a = Math.atan2(v * GROUND_SCALE, u) + (pull ? Math.PI : 0);
    for (let i = 0; i < (quiet || pull ? 1 : 3); i++) {
      const f = 1 - .18 * i;
      const arc = Math.sin(t * Math.PI) * (i === 1 ? -1 : 1);
      ctx.save();
      stand(ctx, u * d * f - v * i * 17, v * d * f + u * i * 17, 23 + (i === 1 ? 10 : 32) * arc);
      ctx.rotate(a + .42 * arc + .12 * i);
      ctx.scale(f * (.45 + .55 * ease(t * 3.4 - i * .17)), f);
      if (!quiet) brush(ctx, 6, 6, 83, 41 - 17 * arc, color, .8);
      if (!quiet && !i) halo(ctx, 0, 0, 28, 21, color, .75);
      ctx.beginPath();
      ctx.moveTo(-62, 27);
      ctx.bezierCurveTo(-37, -9, 9, -22, 12, 0);
      ctx.quadraticCurveTo(8, 9, -5, 6);
      ctx.quadraticCurveTo(-28, 2, -62, 27);
      ctx.fillStyle = color;
      ctx.fill();
      fleck(ctx, 0, 0, 24, -3, .44, '#ebffff');
      ctx.restore();
    }
  }
}

// The same double leaf travels along the real relay to a wounded ally.

export function leaves(ctx, color) {
  fleck(ctx, -7, -6, 15, 10, 1.04, '#79d97d');
  fleck(ctx, 4, -8, -9, 11, 1.17, color);
  fleck(ctx, 3, 1, 11, 2, .98, '#fff8a9');
  fleck(ctx, -4, -3, 8, 7, .34, light);
}

function song(ctx, { radius, style }, t, quiet) {
  const color = style === 'heal' ? '#83fdad' : '#ffbc32';
  const d = Math.min(171, radius);
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < (quiet ? 1 : 3); i++) {
      const f = t - i * .095;
      if (f <= 0) continue;
      const flight = ease(f * 1.43);
      const x = d * (.36 + .56 * flight - .19 * i);
      const y = side * (22 + Math.sin(f * 4.1 + i) * 32);
      ctx.save();
      stand(ctx, side * x, y, (45 + 47 * flight) * (1 - i * .41));
      ctx.scale(side, i ? .81 : 1);
      ctx.rotate(-.3 - .95 * flight + .76 * i);
      halo(ctx, 0, 0, 39, 31, color, .76);
      if (!quiet) brush(ctx, 0, 0, 62 * flight, -29, color);
      leaves(ctx, color);
      ctx.restore();
    }
  }
}

function fire(ctx, { radius: r, team }, t, quiet, view) {
  const hostile = team != null && team !== view.team;
  const h = (quiet ? 68 : 120) * Math.sin(Math.PI * (.1 + t * .9));
  const d = Math.min(r, 102);
  const base = hostile ? enemyColor(view, '#ff531d') : '#ff531d';
  halo(ctx, 0, 0, d * 1.37, d, base, .8);
  for (let i = -2; i <= 2; i++) {
    if (quiet && Math.abs(i) === 1) continue;
    ctx.save();
    const k = Math.abs(i) * .5;
    stand(ctx, i * d * .41, (k - .5) * d * .42, t * 39);
    ctx.rotate(i * .21 + .19 * Math.sin(t * 6 + i * 3));
    const size = h * (1 - k * .55) * (.78 + .22 * Math.cos(15 * t + 4 * i));
    halo(ctx, 0, -size * .32, size * .44, size * .84, base, .9);
    flame(ctx, 0, 0, size, i + t * .54, base);
    if (!quiet) {
      flame(ctx, 0, 0, size * .68, i - t * .54, '#ffbb2d');
      fleck(ctx, 9 * Math.sin(t * 4 + i), -size - 83 * t, i, -8 * (1 - t), .73, light);
    }
    ctx.restore();
  }
}

function scales(ctx, { radius: r }, t, quiet) {
  const count = quiet ? 3 : 5;
  for (let i = 0; i < count; i++) {
    const a = TAU * i / count + Math.PI * t * .38;
    ctx.save();
    const x = Math.cos(a) * r * .89, y = Math.sin(a) * r;
    stand(ctx, x, y, 32 * Math.sin(t * Math.PI));
    ctx.rotate(Math.atan2(y * GROUND_SCALE, x) + 1.23);
    const flip = quiet ? .8 : .32 + .75 * Math.abs(Math.cos(i + t * 4));
    ctx.scale(1, flip);
    if (!quiet) brush(ctx, 7, 5, 56, 24, '#61d8bf', .72);
    fleck(ctx, 0, 0, 27, 0, .96, '#93fbde');
    fleck(ctx, 1, 0, 25, 3, .72, '#2cb6a4');
    fleck(ctx, 0, -6, 17, 2, .42, '#fffba3');
    ctx.restore();
  }
}

// Tailwind curls up from the takeoff mark. It is not a second impact
// at the edge of the (often much larger) ally assistance radius.
function tailwind(ctx, { radius }, t) {
  const r = Math.min(radius * .6 + 14, 87);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(-r * .2, r * .41);
    ctx.bezierCurveTo(r * 1.1, r * .78, r * .44, -r * .52, r * 1.24, -r);
    ctx.bezierCurveTo(r * .61, -r * .36, r * 1.13, r * .86, -r * .2, r * .41);
    ctx.fillStyle = '#b6f9ffa6';
    ctx.fill();
    fleck(ctx, r * .83, -r * .49, 7, -15, .43, '#e1ffff');
    ctx.restore();
  }
}

function spark(ctx, { radius, color }) {
  const r = Math.min(66, radius);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(i % 2 ? 1.58 : 1.28);
    fleck(ctx, r * .83, 0, Math.min(r * .45, 21), i - 3, .58, color);
    fleck(ctx, r * .81, 1, Math.min(r * .31, 13), i - 3, .34, light);
  }
}

// A secondary pulse stays low over the surface. A cut path raises just
// a few drops at the shore, never another full bolt from the sky.
function waterSpark(ctx, { radius, style, x, y }, t, quiet, view) {
  const broken = style === 'fizzle';
  const scale = broken ? .56 : 1;
  const r = Math.min(broken ? 33 : 51, radius);
  for (let i = 0; i < (quiet ? 3 : 5); i++) {
    const a = i * TAU / 5 + .3;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    ctx.save();
    clipContact(ctx, view, px, py, 16, 18, 42);
    stand(ctx, px, py, scale * (16 + i * 4) * Math.sin(Math.PI * t));
    ctx.rotate(a);
    fleck(ctx, 0, 0, 11, -.5, 1.08, '#bbfaff');
    fleck(ctx, 0, 1, 9, 1, .54, '#effffa');
    ctx.restore();
    if (broken || t > .62 || i % 2) continue;
    ctx.save();
    clipContact(ctx, view, x, y, 64, 64, 64);
    ctx.translate(x, y);
    ctx.rotate(a);
    discharge(ctx, r, 8, 2.7, true);
    ctx.restore();
  }
}

// Two narrow fans of spray show the single touch on water. Nothing
// remains on the ground for a player to mistake for a damage zone.
function skip(ctx, sw, t, quiet) {
  const d = quiet ? 24 : Math.max(20, sw.radius);
  const kick = quiet ? 0 : Math.sin(Math.PI * ease(t));
  halo(ctx, 0, 1, d * 1.16, d * .56, '#75e4f2', .79);
  for (let side = -1; side <= 1; side += 2) {
    const span = d * (side < 0 ? .89 : 1);
    const peak = (side < 0 ? 22 : 30) * kick;
    ctx.save();
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(-2, 3);
    ctx.bezierCurveTo(span * .32, 4, span * .38, -peak * .8, span * .74, -peak - 5);
    ctx.quadraticCurveTo(span * .56, -peak * .51, span, -2);
    ctx.quadraticCurveTo(span * .36, 10, -2, 3);
    ctx.fillStyle = '#6edddd';
    ctx.fill();
    fleck(ctx, span * .6, 2, span * .54, -4, .29, sw.color);
    if (!quiet) {
      fleck(ctx, span * .42, -peak * .52, 7, -peak * .39, .39, '#edfffc');
      fleck(ctx, span * .94, -peak - 10, 2.4, t * 9 - 6, .89, '#e8fffc');
      disk(ctx, span * .64, -peak * .94 - 13, 1.9, '#ceffff');
    }
    ctx.restore();
  }
}

// A thrown stone settles into the bank. Only the loose soil rises.
// Leave the stone visible in reduced motion without a second flight.
function grit(ctx, sw, t, quiet) {
  const sink = quiet ? 1 : Math.min(1, t * 5);
  ctx.save();
  ctx.translate(0, -7 * (1 - sink) * rise);
  polygon(ctx, [-13,-1, -6,-9, 6,-8, 12,0, 4,6, -9,4], '#374247', '#442f26', 3);
  polygon(ctx, [-10,-3, -6,-9, 6,-8, 9,-4, -4,-1], '#b6c4b2');
  ctx.restore();
  polygon(ctx, [-18,4, -8,0, 0,4, 13,-1, 19,5, 2,10], '#b67c47', '#69432c', 1.8);
  polygon(ctx, [-16,4, -8,0, 0,4, 13,-1, 6,5, -6,6], sw.color);
  if (quiet) return;
  for (const side of [-1, 1]) {
    const s = Math.min(1, t * (side < 0 ? 1.22 : 1.08));
    const lift = 4 * s * (1 - s) * rise;
    const x = 7 + s * (sw.maxRadius - 7);
    const y = -(side < 0 ? 21 : 30) * lift;
    ctx.save();
    ctx.scale(side, 1);
    polygon(ctx, [x-6,y, x-1,y-7, x+6,y-2, x+4,y+5, x-4,y+4], '#dda65f', '#593924', 2);
    polygon(ctx, [x-6,y, x-1,y-7, x+6,y-2, x-1,y-2], sw.color);
    disk(ctx, x * .61, y * 1.32 - 4, 2, sw.color);
    ctx.restore();
  }
}

// On the third and later tower shots the carapace parts the flame.
function shellHeat(ctx, sw, t, quiet) {
  const f = Math.sin(t * Math.PI);
  ctx.save();
  ctx.translate(0, -18 / GROUND_SCALE);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.translate(6 + 10 * t, -4 * f);
    polygon(ctx, [1,-14, 13,-7, 17,5, 6,15, 10,3, 6,-4], sw.color, '#b85921', 2);
    if (!quiet) {
      const d = 11 + t * 16;
      polygon(ctx, [d,0, d+5,-14*f, d+7,-4, d+3,5], '#ff9447');
      disk(ctx, d + 4, -7 - 17 * f, 1.9, '#fff8bb');
    }
    ctx.restore();
  }
  ctx.restore();
}

const marks = new Map([
  ...spellBursts,
  ['skip', skip], ['grit', grit], ['shellHeat', shellHeat],
  ['fizzle', waterSpark], ['spark', waterSpark],
  ['flood', surge], ['flood_q', surge], ['flood_e', surge],
  ['haste', tailwind], ['thunder', thunder], ['pulse', thunder], ['frost', downpour], ['tide', surge],
  ['shadow', wisps], ['whorl', wisps], ['blaze', fire], ['shield', carapace],
  ['claw', rake], ['talon', rake], ['plume', wings], ['pinion', wings],
  ['gold', song], ['heal', song], ['scale', scales],
]);

const raisedMarks = new Set(['shellHeat', 'skip', 'grit']);

export function drawShockwaves(ctx, waves, view, raised) {
  const drawn = view.layers?.impacts || [];
  drawn.length = 0;
  for (const sw of waves) {
    if (raised !== undefined && raisedMarks.has(sw.style) !== raised) continue;
    if (!view.inView(sw.x, sw.y, Math.max(275, sw.maxRadius))) continue;
    const mark = marks.get(sw.style);
    if (!mark && view.crowded) continue;
    // Ultimate and first pulse can share the same point. Spend a single
    // silhouette there while preserving separate impacts at other sites.
    let index = -1;
    for (let i = 0; i < drawn.length; i++) {
      const p = drawn[i];
      if (view.highContrast && p.team !== sw.team) continue;
      if (Math.abs(sw.x - p.x) < 52 && Math.abs(sw.y - p.y) < 52 && marks.get(p.style) === mark) {
        index = i;
        break;
      }
    }
    if (index < 0) drawn.push(sw);
    else {
      const old = drawn[index];
      if (sw.charged || (!old.charged && (sw.maxRadius > old.maxRadius || sw.alpha > old.alpha * 2))) {
        drawn[index] = sw;
      }
    }
  }
  for (const sw of drawn) {
    const mark = marks.get(sw.style);
    const u = Math.min(1, sw.alpha / (sw.maxAlpha || 1));
    const near = view.local && Math.hypot(sw.x - view.local.x, sw.y - view.local.y) < 76;
    const quiet = view.reduced || view.crowded && !near;
    ctx.save();
    if (mark !== surge && mark !== downpour && mark !== waterSpark) {
      if (raisedMarks.has(sw.style)) clipContact(ctx, view, sw.x, sw.y, 86, 72, 96);
      ctx.translate(sw.x, sw.y);
    }
    // The reaction is immediate. Leave most of its lifetime for release
    // rather than holding an opaque silhouette over the next attack.
    ctx.globalAlpha *= (.48 + .52 * ease((1 - u) * 9)) * fade(u * 1.25) * (quiet ? .72 : .97);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const hostile = view.highContrast && sw.team != null && sw.team !== view.team;
    if (hostile && !mark) spark(ctx, { radius: sw.radius, color: enemyColor(view) });
    else (mark || spark)(ctx, sw, 1 - u, quiet, view);
    ctx.restore();
  }
  drawn.length = 0;
}
