// These marks are spent attacks, never forthcoming damage. Their contours
// are open, unlike the solid ground warnings. Work in ground coordinates
// until a piece of a crest, claw, feather or bolt rises above the surface.
import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { spellBursts } from './spell-bursts.js';
import { TAU, disk, halo, polygon, stand } from './space.js';
import { flame } from './effects-projectiles.js';

const rise = RISE_SCALE / GROUND_SCALE;
const plume = ['#ff6857', '#ffbd4f', '#78dfa4', '#5ad5ff', '#e8adff'];
const light = '#fffad5';

function stroke(ctx, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function horizon(ctx, r, a, b, color, width) {
  ctx.beginPath();
  ctx.arc(0, 0, r, a, b);
  stroke(ctx, color, width);
}

// A single descending branch, with the large fork reserved for the
// drum-and-leap combination. The aftershock outruns the stone fragments.
function thunder(ctx, { radius: r, charged }, t, quiet) {
  const size = charged ? 1.26 : 1;
  const h = (quiet ? 118 : 215) * size;
  halo(ctx, 0, 0, 98, 83, '#9971ff', .86);
  for (let i = 0; i < 3; i++) {
    const a = i * TAU / 3 + .12;
    horizon(ctx, r, a, a + 1.73, '#9068e7', 10 * size);
    horizon(ctx, r + 2, a, a + 1.63, '#fff3cb', 3.7);
    if (quiet) continue;
    ctx.save();
    ctx.rotate(a + .36);
    const d = r * .66;
    polygon(ctx, [18, -5, d * .55, 7, d * .44, -9, d, 6, d * .58, -2, d * .63, 14, 18, 1],
      '#362960', '#ddcaff', 1.7);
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

// A low, connected parapet rises just outside the shell. The individual
// shields on recipients communicate coverage, even on a long team cast.
function carapace(ctx, { radius }, t, quiet) {
  const r = Math.min(quiet ? 79 : 111, radius * .87 + 21);
  const h = (quiet ? 39 : 61) * rise * Math.sin(Math.PI * (.16 + t * .84));
  const sides = 8;
  const delta = Math.PI / sides;
  // Back first, with a visible foot and a gilded bevel on each panel.
  for (let i = 0; i < sides; i++) {
    const q = (i + .5) * delta * 2 + Math.PI;
    const x = Math.cos(q) * r, y = Math.sin(q) * r;
    const u = -y * Math.sin(delta), v = x * Math.sin(delta);
    const a = x * Math.cos(delta), b = y * Math.cos(delta);
    const front = y > 0;
    ctx.save();
    ctx.translate(a, b);
    polygon(ctx, [-u, -v, -u, -v - h * .77, 0, -h, u, v - h * .77, u, v],
      front ? '#8542107d' : '#ffc75c75', '#ffe78e', quiet ? 1.5 : 2.4);
    polygon(ctx, [-u, -v - h * .77, 0, -h, u, v - h * .77, 0, -h * .85], light);
    polygon(ctx, [-u, -v - h * .77, 0, -h * .85, 0, -h * .26, -u, -v],
      front ? '#ffbb32b1' : '#fffaba55');
    if (!quiet && Math.abs(v) < Math.abs(u)) {
      polygon(ctx, [0, -h * .72, 7, -h * .54, 0, -h * .38, -7, -h * .54], light);
    }
    ctx.restore();
  }
}

// An open travelling crest with a white rim. Each splinter starts at
// water level and rises in screen vertical, not along a flattened ray.
function surge(ctx, { radius: r, style }, t, quiet) {
  const large = style === 'frost' && r > 100;
  const n = quiet ? 3 : large ? 6 : 4;
  const h = (large ? 49 : 32) * Math.sin(Math.PI * (.16 + .84 * t));
  for (let i = 0; i < n; i++) {
    const a = i * TAU / n + t * .41;
    const extent = TAU * .77 / n;
    const face = [], lip = [];
    for (let j = 0; j <= 8; j++) {
      const q = a + j * extent / 8;
      const dx = Math.cos(q), dy = Math.sin(q);
      const z = h * (.3 + .7 * Math.sin(j * Math.PI / 8)) * (1 + .25 * Math.cos(1.65 * j + i));
      face.unshift(dx * (r - 12), dy * (r - 12));
      lip.push(dx * (r + 5), dy * (r + 5) - rise * z);
    }
    polygon(ctx, [...face, ...lip], dyTint(a), '#60ecf9', 1.6);
    ctx.beginPath();
    for (let j = 0; j < lip.length; j += 2) ctx.lineTo(lip[j], lip[j + 1]);
    stroke(ctx, '#e0ffff', 4.8);
    if (!quiet) {
      disk(ctx, lip[8], lip[9] - h * .46, 4, '#f2ffff');
      disk(ctx, lip[10] + 5, lip[11] - h * .78, 2.6, '#9dffff');
    }
  }
}

function dyTint(angle) {
  return Math.sin(angle) < 0 ? '#65e2f2b0' : '#0689c7b8';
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

function wisps(ctx, { radius, maxRadius, style }, t, quiet) {
  const pull = style === 'whorl';
  const r = pull ? Math.max(23, (1 - t) * maxRadius) : radius;
  const count = quiet ? 3 : pull ? 3 : 9;
  const color = pull ? '#d997ff' : '#41ebd4';
  for (let i = 0; i < count; i++) {
    const a = i * TAU / count + (pull ? -1.5 : .84) * t;
    const x = r * Math.cos(a), y = r * Math.sin(a);
    ctx.save();
    stand(ctx, x, y, 14 + 14 * Math.sin(t * Math.PI));
    ctx.rotate(Math.atan2(Math.sin(a) * GROUND_SCALE, Math.cos(a)) + (pull ? Math.PI + .72 : .92));
    ctx.scale(quiet ? .7 : 1, quiet ? .7 : 1);
    halo(ctx, 0, 0, 28, 21, color, .82);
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

// A pair of expanding song ribbons. The same little double leaf moves
// along the real relay path to the wounded ally.
export function leaves(ctx, color) {
  polygon(ctx, [0, 0, -13, -2, -22, -17, -8, -13], '#78cf82', light, 1.6);
  polygon(ctx, [1, -1, 1, -10, 14, -19, 12, -6], color, light, 1.6);
  polygon(ctx, [-7, 4, 0, -6, 13, 2, 0, 8], '#fff8a9');
}

function song(ctx, { radius, style }, t, quiet) {
  const green = style === 'heal';
  const color = green ? '#83fdad' : '#ffcb51';
  const r = Math.min(224, radius);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(-r * .41, r * .55);
    ctx.bezierCurveTo(r * .28, r * .77, r * 1.46, r * .17, r * .68, -r * .92);
    ctx.bezierCurveTo(r * 1.62, r * .18, r * .22, r * .9, -r * .41, r * .55);
    ctx.fillStyle = color;
    ctx.fill();
    stroke(ctx, light, 1.6);
    ctx.translate(r * .77, -r * .79);
    leaves(ctx, color);
    if (!quiet) {
      ctx.translate(r * -.33, r * 1.32);
      ctx.rotate(t - 1);
      leaves(ctx, color);
    }
    ctx.restore();
  }
}

function fire(ctx, { radius: r }, t, quiet) {
  const h = (quiet ? 68 : 104) * Math.sin(Math.PI * (.21 + t * .79));
  const d = Math.min(r, 102);
  halo(ctx, 0, 0, d * 1.33, d, '#fb5d21', .88);
  for (let i = -2; i <= 2; i++) {
    if (quiet && Math.abs(i) === 1) continue;
    ctx.save();
    const k = Math.abs(i) * .5;
    stand(ctx, i * d * .41, (k - .5) * d * .42);
    ctx.rotate(i * .24);
    const size = h * (1 - k * .55);
    halo(ctx, 0, -size * .32, size * .44, size * .84, '#ff6933', .9);
    flame(ctx, 0, 0, size, i + t * .54, '#ff531d');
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
  for (let i = 0; i < 3; i++) {
    const a = TAU * i / 3 + t * 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, a, a + 1.57);
    ctx.arc(0, 0, r - (1 - t) * 13, a + 1.57, a, true);
    ctx.fillStyle = '#b6f9ff87';
    ctx.fill();
    horizon(ctx, r, a + .4, a + 1.57, '#d9ffff', 3.7);
  }
}

function spark(ctx, { radius, color }) {
  const r = Math.min(66, radius);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(TAU / 4);
    polygon(ctx, [r * .32, 0, r - 18, -5, r + 7, 0, r - 18, 5], color, light, 1.5);
  }
}

const marks = new Map([
  ...spellBursts,
  ['flood', surge], ['flood_q', surge], ['flood_e', surge],
  ['warden', carapace], ['warden_e', carapace],
  ['haste', tailwind], ['thunder', thunder], ['pulse', thunder], ['frost', surge], ['tide', surge],
  ['shadow', wisps], ['whorl', wisps], ['blaze', fire], ['shield', carapace],
  ['claw', rake], ['talon', rake], ['plume', wings], ['pinion', wings],
  ['gold', song], ['heal', song], ['scale', scales],
]);

export function drawShockwaves(ctx, waves, view) {
  const drawn = [];
  for (const sw of waves) {
    if (!view.inView(sw.x, sw.y, Math.max(275, sw.maxRadius))) continue;
    const mark = marks.get(sw.style);
    if (!mark && view.crowded) continue;
    // Ultimate and first pulse can share the same point. Spend a single
    // silhouette there while preserving separate impacts at other sites.
    const index = drawn.findIndex(p => marks.get(p.style) === mark &&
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
    ctx.translate(sw.x, sw.y);
    ctx.globalAlpha = Math.min(1, 1.5 * u) * (quiet ? .62 : .97);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    (mark || spark)(ctx, sw, 1 - u, quiet);
    ctx.restore();
  }
}
