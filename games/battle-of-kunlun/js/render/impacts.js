// A spent attack should read as an impact, even after an early release.
// Keep the footprint on the ground, then lift its spray, claws or feathers.

import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { lineBlockedByWalls } from '../core/math.js';
import { clipContact } from './terrain-cover.js';
import { spellBursts } from './spell-bursts.js';
import { TAU, disk, enemyColor, halo, polygon, stand } from './space.js';
import { flame } from './projectiles.js';

const rise = RISE_SCALE / GROUND_SCALE;
const plume = ['#ff6857', '#ffbd4f', '#78dfa4', '#5ad5ff', '#e8adff'];
const light = '#fffad5';

function stroke(ctx, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

// A single descending branch, with the large fork reserved for the
// drum-and-leap combination. The aftershock outruns the stone fragments.
function thunder(ctx, { radius: r, charged }, t, quiet, view) {
  if (view.light && !quiet && (view.cinema || view.detail)) {
    halo(ctx, 0, 0, 176, 121, '#a491ff', view.light * (view.cinema ? .66 : .28) * (1 - t));
  }
  const size = charged ? 1.26 : 1;
  const h = (quiet ? 118 : 215) * size;
  halo(ctx, 0, 0, 98, 83, '#9971ff', .86);
  for (let i = 0; i < 3; i++) {
    const a = i * TAU / 3 + .12;
    ctx.save();
    ctx.rotate(a + .36);
    const d = r * (.83 + i * .07);
    polygon(ctx, [16, -6, d * .57, 3, d * .46, -13, d, 5, d * .59, -3, d * .68, 15, 16, 2],
      '#8b64c3', '#ffecc0', 2.6 * size);
    if (!quiet) polygon(ctx, [d * .74, 1, d * .81, -26, d * .91, -18, d * 1.09, -34, d * .89, -10, d * .83, -18],
      '#d1b1ff', '#723da8', 1.6);
    ctx.restore();
  }
  if (t > .69) return;
  ctx.save();
  stand(ctx, 0, 0);
  ctx.scale(size, h / 220);
  ctx.globalAlpha *= Math.min(1, (.69 - t) * 4);
  halo(ctx, 11, -106, 48, 145, '#a87bff', .9);
  polygon(ctx, [0, 0, 8, -72, -17, -65, 8, -149, -2, -144, 38, -220, 24, -171, 40, -178,
    7, -91, 33, -99], '#b98aff', '#8e61ef', 3);
  polygon(ctx, [-1, 2, 17, -80, -7, -73, 21, -163, 9, -156, 38, -220, 18, -166, 31, -172,
    -3, -83, 26, -90], '#fffee6');
  if (charged && !quiet) {
    polygon(ctx, [1, -112, -51, -74, -43, -80, -43, -49, -86, -12, -36, -46, -34, -78],
      light, '#ebd9ff');
    polygon(ctx, [21, -62, 57, -90, 55, -81, 94, -120, 67, -77, 66, -89], light, '#dcb9ff');
  }
  ctx.restore();
}

// A few fitted scutes slide into place at the turtle's sides. The
// lasting shield is drawn on each protected ally, never across the gap.
function carapace(ctx, { radius }, t, quiet) {
  const d = Math.min(quiet ? 66 : 89, 34 + radius * .48);
  const lift = Math.sin(Math.PI * (.15 + t * .85));
  for (const side of [-1, 1]) {
    for (let i = quiet ? 0 : 1; i >= 0; i--) {
      ctx.save();
      stand(ctx, side * d * (i ? .7 : 1), d * (i ? -.69 : .26), lift * (i ? 41 : 19));
      ctx.scale(side * (i ? .7 : 1), (i ? .84 : 1) * (.4 + .6 * lift));
      ctx.rotate(i ? -.36 : .18);
      polygon(ctx, [-18, -25, 8, -44, 29, -23, 29, 4, 6, 23, -19, 7],
        '#794c20', '#ffdb78', 3);
      polygon(ctx, [-14, -23, 7, -37, 23, -20, 20, -2, 5, 14, -14, 4], '#eead42');
      polygon(ctx, [-14, -23, 7, -37, 23, -20, 5, -11], light);
      polygon(ctx, [5, -11, 23, -20, 20, -2, 5, 14], '#ac6626');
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
  stroke(ctx, '#e1ffff', 5);
  polygon(ctx, [-14, 7, 27, -4, 21, 2, 48, -1, 15, 7], '#9cf8ff');
  if (!quiet) {
    polygon(ctx, [-15, -3, -1, -14, 6, -29, -6, -22], '#acffff');
    disk(ctx, 9, -44, 3, '#e7ffff');
    disk(ctx, 18, -57, 4, '#bef6ff');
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
      polygon(ctx, [-5, -4, 17, -61, 6, -2, -2, 4], '#72d6ff');
      polygon(ctx, [-2, -4, 11, -42, 3, -1, -2, 2], '#ecfcfe');
    } else {
      ctx.scale(.45 + 1.4 * f, .15 + Math.sin(f * 6));
      polygon(ctx, [-47, -3, -14, -1, -34, -31, -6, -11, 7, -40, 7, -12,
        29, -24, 18, -3, 42, 1, 5, 4], '#60ccf2', '#beeaff', 1.8);
      polygon(ctx, [-23, -19, -3, -6, 6, -18, 3, -5, 21, -11, 9, 2, -9, 0], '#efffff');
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
  stroke(ctx, '#ffe7b4', 1.6);
  polygon(ctx, [-42, 4, 0, -5, 25, -6, 0, -2], light);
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
      const a = w * 1.57 - .98;
      const u = d * (1 - w * .31);
      const x = u * Math.cos(a), y = u * Math.sin(a);
      const h = (16 + 46 * (1 - w)) * Math.sin(Math.PI * (.19 + .81 * t));
      ctx.save();
      stand(ctx, x, y, h);
      ctx.rotate(a - .12 + t * .25);
      const scale = (quiet ? .75 : 1.14) * (1 - w * .28);
      ctx.scale(scale, scale);
      feather(ctx, gold ? '#e69d35' : plume[Math.round(w * 4)]);
      ctx.restore();
    }
    if (!quiet) {
      ctx.beginPath();
      ctx.moveTo(20, 16);
      ctx.quadraticCurveTo(d * .94, d * .51, d * .85, -d * .72);
      stroke(ctx, gold ? '#fff6aa' : '#ffa39f', 4);
    }
    ctx.restore();
  }
}

function rake(ctx, { radius: r, style }, t, quiet) {
  const hunter = style === 'talon';
  const n = hunter ? 1 : 2;
  const length = Math.max(32, Math.min(116, r * 1.32));
  ctx.save();
  ctx.rotate(hunter ? .43 : -.93);
  for (let i = -n; i <= n; i++) {
    const x = i * (hunter ? 30 : 26);
    const y = length * (1 - Math.abs(i) * .18);
    ctx.beginPath();
    ctx.moveTo(x + 22, -y * .96);
    ctx.quadraticCurveTo(x - 26, y * .35, x - 20, y);
    ctx.quadraticCurveTo(x - 5, y * .5, x + 22, -y * .96);
    ctx.fillStyle = hunter ? '#fda434' : '#ea422b';
    ctx.fill();
    stroke(ctx, hunter ? '#fffbbc' : '#ffe3b9', 2.4);
    if (!quiet) {
      disk(ctx, x - 20, y + 5, 5 - 3 * t, light);
      polygon(ctx, [x - 13, y, x + 1, y + 25, x + 4, y + 6], hunter ? '#ffdd7a' : '#ff6946');
    }
  }
  ctx.restore();
}

// Three loose tufts of fox-fire. The pull folds them towards the
// shadow, while the decoy releases its nine tips at different heights.
function wisps(ctx, { radius, maxRadius, style }, t, quiet) {
  const pull = style === 'whorl';
  const d = pull ? Math.max(21, (1 - t) * maxRadius) : radius;
  const color = pull ? '#d997ff' : '#41ebd4';
  const tufts = [[-.84, -.24], [.66, -.57], [.32, .66]];
  for (const [u, v] of tufts) {
    const a = Math.atan2(v * GROUND_SCALE, u) + (pull ? Math.PI : 0);
    for (let i = 0; i < (quiet || pull ? 1 : 3); i++) {
      const f = 1 - .18 * i;
      const arc = Math.sin(t * Math.PI) * (i === 1 ? -1 : 1);
      ctx.save();
      stand(ctx, u * d * f - v * i * 17, v * d * f + u * i * 17, 23 + (i === 1 ? 10 : 32) * arc);
      ctx.rotate(a + .42 * arc + .12 * i);
      ctx.scale(f, f);
      if (!quiet && !i) halo(ctx, 0, 0, 28, 21, color, .75);
      ctx.beginPath();
      ctx.moveTo(-62, 27);
      ctx.bezierCurveTo(-37, -9, 9, -22, 12, 0);
      ctx.quadraticCurveTo(8, 9, -5, 6);
      ctx.quadraticCurveTo(-28, 2, -62, 27);
      ctx.fillStyle = color;
      ctx.fill();
      polygon(ctx, [-43, 12, -6, -5, 10, 0, -4, 3], '#efffff');
      ctx.restore();
    }
  }
}

// The same double leaf travels along the real relay to a wounded ally.

export function leaves(ctx, color) {
  polygon(ctx, [0, 0, -13, -2, -22, -17, -8, -13], '#78cf82', light, 1.6);
  polygon(ctx, [1, -1, 1, -10, 14, -19, 12, -6], color, light, 1.6);
  polygon(ctx, [-7, 4, 0, -6, 13, 2, 0, 8], '#fff8a9');
}

function song(ctx, { radius, style }, t, quiet) {
  const green = style === 'heal';
  const color = green ? '#83fdad' : '#ffcb51';
  const d = Math.min(185, radius);
  for (const side of [-1, 1]) {
    ctx.save();
    stand(ctx, 0, side * d * .22, 43 * t);
    ctx.scale(side, side === 1 ? 1 : .78);
    ctx.beginPath();
    ctx.moveTo(14, 32);
    ctx.bezierCurveTo(d * .2, -26, d * .71, 26, d, -51);
    ctx.bezierCurveTo(d * .82, 32, d * .27, -10, 14, 32);
    ctx.fillStyle = color;
    ctx.fill();
    stroke(ctx, light, 1.6);
    ctx.translate(d, -51);
    ctx.rotate(-.73 + t * .4);
    leaves(ctx, color);
    if (!quiet) {
      ctx.translate(-d * .53, 5);
      ctx.rotate(.9);
      leaves(ctx, color);
    }
    ctx.restore();
  }
}

function fire(ctx, { radius: r, team }, t, quiet, view) {
  const hostile = team != null && team !== view.team;
  const h = (quiet ? 68 : 104) * Math.sin(Math.PI * (.21 + t * .79));
  const d = Math.min(r, 102);
  halo(ctx, 0, 0, d * 1.33, d, hostile ? enemyColor(view, '#fb5d21') : '#fb5d21', .88);
  for (let i = -2; i <= 2; i++) {
    if (quiet && Math.abs(i) === 1) continue;
    ctx.save();
    const k = Math.abs(i) * .5;
    stand(ctx, i * d * .41, (k - .5) * d * .42);
    ctx.rotate(i * .24);
    const size = h * (1 - k * .55);
    halo(ctx, 0, -size * .32, size * .44, size * .84, hostile ? enemyColor(view, '#ff6933') : '#ff6933', .9);
    flame(ctx, 0, 0, size, i + t * .54, hostile ? enemyColor(view, '#ff531d') : '#ff531d');
    flame(ctx, 0, 0, size * .68, i - t * .54, '#ffbb2d');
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
    polygon(ctx, [-26, 0, -5, -14, 5, -11, 14, 0, 5, 11, -5, 14], '#38d7c3', '#ffffca', 2);
    polygon(ctx, [-19, 0, -2, -8, 7, 0], '#fffba3');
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
    stroke(ctx, '#d9ffff', 1.7);
    ctx.restore();
  }
}

function spark(ctx, { radius, color }) {
  const r = Math.min(66, radius);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(TAU / 4);
    polygon(ctx, [r * .32, 0, r - 18, -5, r + 7, 0, r - 18, 5], color, light, 1.5);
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
    polygon(ctx, [-8, -3, 2, -4, 11, 0, -5, 4], '#76cbd6', '#effffa', 1.5);
    ctx.restore();
    if (broken || t > .62 || i % 2) continue;
    ctx.save();
    clipContact(ctx, view, x, y, 64, 64, 64);
    ctx.translate(x, y);
    ctx.rotate(a);
    polygon(ctx, [3, -3, r * .55, 4, r * .37, -7, r, 3, r * .55, -1, r * .71, 11, 4, 3],
      '#7096d1', '#fff4a1', 1.9);
    ctx.restore();
  }
}

// Two narrow fans of spray show the single touch on water. Nothing
// remains on the ground for a player to mistake for a damage zone.
function skip(ctx, sw, t, quiet) {
  const d = Math.max(22, sw.radius);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(3, 3);
    ctx.quadraticCurveTo(d * .56, 1, d * .93, -d * .29);
    ctx.quadraticCurveTo(d * .63, 6, 3, 6);
    ctx.fillStyle = sw.color;
    ctx.fill();
    if (!quiet) {
      const y = -Math.sin(Math.PI * t) * 27 - 4;
      polygon(ctx, [2, 0, d * .36, y * .66, d * .58, y - 4, d * .44, y * .35], '#6be3ed');
      disk(ctx, d * .71, y - 8, 2.6, '#edfffc');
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
  const drawn = [];
  for (const sw of waves) {
    if (raised !== undefined && raisedMarks.has(sw.style) !== raised) continue;
    if (!view.inView(sw.x, sw.y, Math.max(275, sw.maxRadius))) continue;
    const mark = marks.get(sw.style);
    if (!mark && view.crowded) continue;
    // Ultimate and first pulse can share the same point. Spend a single
    // silhouette there while preserving separate impacts at other sites.
    const index = drawn.findIndex(p => (!view.highContrast || p.team === sw.team) && marks.get(p.style) === mark &&
      Math.abs(sw.x - p.x) < 52 && Math.abs(sw.y - p.y) < 52);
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
    ctx.globalAlpha = Math.min(1, 1.5 * u) * (quiet ? .62 : .97);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const hostile = view.highContrast && sw.team != null && sw.team !== view.team;
    if (hostile && !mark) spark(ctx, { radius: sw.radius, color: enemyColor(view) });
    else (mark || spark)(ctx, sw, 1 - u, quiet, view);
    ctx.restore();
  }
}
