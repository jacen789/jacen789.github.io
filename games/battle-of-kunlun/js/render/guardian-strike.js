import { WILD_SHOCK_WINDUP } from '../core/wild-strike.js';
import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { brush, ease, fade, fleck } from './pigment.js';
import { flame } from './projectiles.js';
import { clipReach } from './swing-cover.js';
import { halo, TAU } from './space.js';

// Each shoulder spreads a fan of dark pinions with a pale leading edge.
function pinion(ctx) {
  ctx.beginPath();
  ctx.moveTo(-34, 9);
  ctx.quadraticCurveTo(-24, -7, -12, -9);
  ctx.lineTo(-16, -4);
  ctx.quadraticCurveTo(-7, -9, 7, -4);
  ctx.quadraticCurveTo(-7, 7, -18, 4);
  ctx.lineTo(-14, 1);
  ctx.quadraticCurveTo(-24, 2, -34, 9);
  ctx.fillStyle = '#312459';
  ctx.fill();
  fleck(ctx, -8, -2, 13, -3, .42, '#87cefc');
  fleck(ctx, -1, -3, 10, -1, .41, '#fff3bb');
}

// Four small brush tips, baked once on first use. Only the placement,
// curl and reach of each fragment change. Clip the moving fan afterwards.
const tips = [];
function tip(fire, inward) {
  const id = (fire ? 2 : 0) + (inward ? 1 : 0);
  if (tips[id]) return tips[id];
  const tile = document.createElement('canvas');
  tile.width = inward ? 104 : 248;
  tile.height = inward ? 88 : 160;
  const ctx = tile.getContext('2d');
  ctx.translate(inward ? 72 : 164, tile.height / 2);
  ctx.scale(1.5, 1.5);
  if (!inward) {
    halo(ctx, -10, 0, 61, 44, fire ? '#fc4718' : '#6347bf', .86);
    brush(ctx, 0, 0, 102, 45, fire ? '#ff7525' : '#63c5ff');
    if (fire) {
      brush(ctx, -8, -7, 79, -28, '#ffad34', .72);
      fleck(ctx, -19, -8, 15, 4, .48, '#fff2a1');
    }
  }
  if (fire) {
    ctx.rotate(1.88);
    flame(ctx, -4, 8, inward ? 24 : 41, .38, '#ff692a');
  } else pinion(ctx);
  tips[id] = tile;
  return tile;
}

function gust(ctx, radius, t, drawingIn, quiet) {
  const feather = tip(false, drawingIn);
  const d = drawingIn ? 1 - fade(t) : .38 + .52 * ease(t * 2.1) + .1 * t;
  const span = radius * (.31 + .63 * d);
  for (let side = -1; side <= 1; side += 2) {
    ctx.save();
    ctx.scale(1, side);
    const count = quiet ? 3 : 5;
    for (let i = 0; i < count; i++) {
      const size = 1 - .092 * i;
      const r = span * size;
      ctx.save();
      ctx.rotate(.31 + (i + .5) * 2.68 / count + (side * .13 - .26) * d);
      ctx.translate(r, 0);
      ctx.rotate(-.31 - i * .15);
      const scale = size * (drawingIn ? .59 : .77);
      ctx.scale(scale, scale);
      ctx.drawImage(feather, drawingIn ? -72 : -164, -feather.height / 2 - 8 + 6 * i);
      ctx.restore();
    }
    ctx.restore();
  }
}

function sunlight(ctx, radius, t, drawingIn, quiet) {
  const ember = tip(true, drawingIn);
  const v = drawingIn ? 1 - fade(t) : .37 + .54 * ease(t * 2.15) + .09 * t;
  const span = radius * (.24 + v * .69);
  const count = quiet ? 5 : 8;
  halo(ctx, 0, 0, span * 1.34, span * 1.34, '#ff7525', drawingIn ? .47 : .78);
  // Licks follow a turning front. The uneven lengths and the offset
  // roots keep open sky between them, even in the last hot frame.
  for (let i = 0; i < count; i++) {
    const a = TAU * (i + .24 * Math.sin(i * 2.82)) / count + .53 * v;
    const r = span * (.67 + ((i * 3) % 5) * .081);
    const x = r * Math.cos(a), y = r * Math.sin(a);
    const size = 1 - (i % 4) * .094;
    const k = size * (drawingIn ? .55 + .2 * t : .75 - .12 * t);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a + .33 + .3 * Math.sin(i * 4 + v * 4) + (drawingIn ? Math.PI : 0));
    ctx.scale(k, k);
    ctx.drawImage(ember, drawingIn ? -72 : -164, -ember.height / 2);
    if (!quiet) fleck(ctx, 34 + 13 * Math.cos(i + t * 5), 11, 8, -5, .73, '#ffe598');
    ctx.restore();
  }
}

// An outward shove hits the entire clear floor at once. The falling
// embers and feathers after it have no continuing danger border.
export function drawWildShock(ctx, camp, view, { angle, shock }) {
  const gathering = camp.aoeWindup > 0;
  const r = camp.aoeRadius;
  const progress = gathering ? 1 - camp.aoeWindup / (camp.aoeWindupDur || WILD_SHOCK_WINDUP) : shock;
  const t = view.reduced ? (gathering ? .46 : .62) : progress;
  const quiet = view.crowded || view.reduced || view.detail === false;
  ctx.save();
  clipReach(ctx, camp, view, r + 56);
  ctx.translate(camp.x, camp.y);
  ctx.globalAlpha *= (quiet ? .8 : 1) * (gathering ? .44 + .49 * progress : fade((1 - progress) * 1.35));
  if (camp.kind === 'tyrant') sunlight(ctx, r, t, gathering, quiet);
  else {
    ctx.rotate(angle);
    gust(ctx, r, t, gathering, quiet);
  }
  ctx.restore();
}

// The head rises above the feet. Start the breath at the muzzle and
// reach the locked foot on the impact frame, then peel back into sparks.
export function dragonBreath(ctx, distance, angle, t, preparing, quiet) {
  const jaw = Math.min(54, distance * .47);
  const height = 74 * RISE_SCALE / GROUND_SCALE;
  const offset = height * Math.cos(angle);
  const forward = jaw - height * Math.sin(angle);
  const gap = Math.hypot(distance - forward, offset);
  ctx.translate(forward, -offset);
  ctx.rotate(Math.atan2(offset, distance - forward));
  const opening = preparing ? fade((t - .57) / .43) : 1;
  const tip = gap * opening;
  const heat = preparing ? .3 + .7 * t : 1 - t;
  const length = Math.min(tip, quiet ? 76 : 132, 26 + heat * 124);
  halo(ctx, tip, 0, 21 + 39 * heat, 20 + 32 * heat, '#ff5722', .92);
  for (let side = -1; side <= 1; side += 2) {
    const glow = (1 - opening) * (14 + 32 * (1 - t));
    const curl = side * (7 + 9 * heat);
    if (preparing && !quiet) fleck(ctx, glow, curl * 1.37, -11, -curl * .4, .64, '#ffe89a');
    brush(ctx, tip, -curl * .45, length, curl * 3.3, '#ff5722', .91);
    if (opening > 0) brush(ctx, tip + 7, curl * .21, length * .74, curl * 1.6, '#ffbf3d');
    fleck(ctx, tip - 4, curl * .42, 11 + 9 * heat, -curl * .53, .73, '#fff0ae');
    if (!quiet && !preparing) {
      fleck(ctx, tip + t * 37, side * (11 + 22 * t), 9, side * 5, .72, '#ffb547');
      fleck(ctx, tip - length * .51, curl * 2, -8, -4, .57, '#ffdc76');
    }
  }
}

export function tigerClaws(ctx, distance, t, preparing, quiet) {
  // A planted paw draws back, reaches the quarry, and hooks through.
  const start = Math.min(61, distance * .44);
  const reach = preparing ? fade((t - .6) / .4) : 1;
  const back = preparing ? 13 * Math.sin(Math.PI * Math.min(1, t / .71)) : 0;
  ctx.translate(start - back + (distance - start) * reach, -back * .8);
  ctx.rotate(-.75 + reach * .3 + (preparing ? 0 : t * .7));
  for (let i = -1; i <= 1; i++) {
    const cut = preparing ? (1 - i * i * .13) * (11 + t * 7 + reach * 38) : 54 + 45 * ease(t * 2.5 - i * .12);
    const head = preparing ? -13 * i * i : 52 * ease(t * 2.1) - (i * i * 13);
    const y = i * (preparing ? 16 + 6 * t : 22 + 7 * t);
    if (!quiet) halo(ctx, head - 9, y, 42, 26, '#604ed9', .62);
    brush(ctx, head - 2, y + 3, cut + 8, -41, '#382454');
    brush(ctx, head, y, cut, -32, '#72d8ff');
    fleck(ctx, head - 5, y + 3, 12, -7, .52, '#fff1bd');
    if (!quiet && !preparing) fleck(ctx, head + 5 + 9 * i, y - 13, 4, -6, .6, '#f8d57a');
  }
}
