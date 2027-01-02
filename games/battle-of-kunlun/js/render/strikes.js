// Hit tests for straight strikes share these endpoints with the guest.
// The flying stone and blessings travel in an arc, the barbs and hooks don't.
import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { enemyColor, halo, polygon, stand, strokeDanger } from './space.js';
import { spottedTail } from './spotted-tail.js';
import { pebble } from './spell-fields.js';
import { ridgeCover } from './terrain-cover.js';
import { brush, ease, fade, fleck } from './pigment.js';

// Density can change halfway through the flight. Only the trail can
// disappear. Both the stone and its shadow follow the same throw.
const stoneHeight = t => (1 - t) * (37 + 435 * t);

export function stagePebble(ctx, arc, view, bodies) {
  const t = 1 - arc.life / arc.maxLife;
  const x = arc.x1 + (arc.x2 - arc.x1) * t;
  const y = arc.y1 + (arc.y2 - arc.y1) * t;
  const z = stoneHeight(t);
  if (!view.inView(x, y, 185)) return;
  halo(ctx, x + z * .15, y + z * .1, 25 + z * .12, 17 + z * .12, '#16221f', .78);
  const cover = ridgeCover(x, y, view, 115, 118, 195);
  bodies.push({ depth: y + z * GROUND_SCALE / RISE_SCALE, body: arc,
    draw: drawPebble, motion: { t, x, y, z }, cover });
}

function drawPebble(ctx, a, view, { t, x, y, z }) {
  ctx.save();
  if (!view.reduced && !view.crowded) {
    const dx = a.x2 - a.x1, dy = a.y2 - a.y1;
    for (let i = 1; i <= 4; i++) {
      const u = t - i * .043;
      if (u <= 0) break;
      const r = 5 - .78 * i;
      const h = stoneHeight(u) * RISE_SCALE / GROUND_SCALE - i * i;
      ctx.globalAlpha = 1 - i * .17;
      fleck(ctx, a.x1 + dx * u, a.y1 + dy * u - h, r, -r * .64, 1.4, '#ffdb94');
    }
    ctx.globalAlpha = 1;
  }
  stand(ctx, x, y, z);
  if (!view.reduced) ctx.rotate(t * 3);
  pebble(ctx, 0, 0, .66);
  if (view.highContrast && a.team != null && a.team !== view.team) {
    ctx.beginPath();
    ctx.arc(0, 0, 14, -.8, 2.4);
    strokeDanger(ctx, view);
  }
  ctx.restore();
}

// Hits were already resolved by the simulation. Give the fast stroke a
// short attack and a longer release. Both directions use the same curve.
function quill(ctx, head, t, color, quiet) {
  const length = Math.min(head, 64);
  if (!quiet) brush(ctx, head - 23, 0, Math.min(head - 23, 112), 15 * (1 - t), color, .86);
  ctx.translate(head, 0);
  ctx.scale(length / 64, 1);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-18, -4, -32, -7, -64, 2);
  ctx.quadraticCurveTo(-38, 5, 0, 0);
  ctx.closePath();
  ctx.fillStyle = '#fff4dc';
  ctx.fill();
  ctx.strokeStyle = '#542638';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  polygon(ctx, [-48, -.8, -36, -3.6, -26, 1, -35, 3.1], '#903653');
  fleck(ctx, -38, -.7, 19, -.5, .12, '#ffb0ab');
}

function rake(ctx, head, t, color, quiet) {
  const span = Math.min(head, 123) * (1 - .56 * t);
  for (let i = -1; i <= 1; i++) {
    const x = head - Math.abs(i) * span * .12;
    const y = i * Math.min(head * .22, 17 + t * 8);
    if (!quiet) brush(ctx, x - 3, y, span, -24, color, .82);
    ctx.beginPath();
    ctx.moveTo(x - span, y + 8);
    ctx.quadraticCurveTo(x - span * .22, y - 16, x, y + 3);
    ctx.bezierCurveTo(x, y + 7, x - 5, y + 13, x - 15, y + 15);
    ctx.quadraticCurveTo(x - 2, y - 6, x - span, y + 8);
    ctx.fillStyle = '#fff4be';
    ctx.fill();
  }
}

// Keep a bow even at full extension, then let the bend travel back
// towards the rump as the barb draws in.
function hook(ctx, head, t, color, quiet) {
  const scale = Math.min(head * .41, 96);
  const tension = quiet ? .3 : fade(t / .39) - fade((t - .42) / .52);
  spottedTail(ctx, head, scale * (1.17 - tension * .49), -scale * (.52 + tension * .64),
    quiet, color);
}

function heat(ctx, head, t, quiet) {
  const span = Math.min(head, 159) * (1 - .65 * t);
  const opening = quiet ? 6 : 3 + 14 * Math.sin(t * 4.8);
  halo(ctx, head - span * .29, 0, span * .64, 26, '#fc6414', .66);
  for (let side = -1; side <= 1; side += 2) {
    const y = opening * side;
    brush(ctx, head, 0, span, y * 2 + 7 * side, side < 0 ? '#ed4d17' : '#ffb333');
    ctx.beginPath();
    ctx.moveTo(head - span, y);
    ctx.bezierCurveTo(head - span * .58, -y * 2, head - span * .38, y - 9, head, 0);
    ctx.bezierCurveTo(head - span * .52, y + 8, head - span * .51, -y * 1.6, head - span, y);
    ctx.fillStyle = side < 0 ? '#ff8f43' : '#ffdc73';
    ctx.fill();
    if (!quiet) fleck(ctx, head - span * .7, y * 1.38, 8, -y * .21, .48, '#ffdc7b');
  }
  fleck(ctx, head - 10, 0, 19, -1, .66, '#fffbbd');
}

export function paintStrike(ctx, arc, t, view) {
  const { style, x1, y1, x2, y2 } = arc;
  const marked = view.highContrast && arc.team != null && arc.team !== view.team;
  const color = marked ? enemyColor(view) : style === 'hook' ? '#9666b7' : arc.color;
  const quiet = view.crowded || view.reduced;
  const d = Math.hypot(x2 - x1, y2 - y1);
  const pulls = style === 'hook' || style === 'clawhook';
  const reach = ease(t / (pulls ? .36 : .52));
  const head = d * reach * (pulls ? 1 - .84 * fade((t - .43) / .61) : 1);
  if (head < 1 || t >= 1) return;
  ctx.save();
  ctx.translate(x1, y1 - 20 / GROUND_SCALE);
  ctx.rotate(Math.atan2(y2 - y1, x2 - x1));
  ctx.globalAlpha *= ease(t * 11) * fade((1 - t) / .57) * (view.crowded ? .84 : 1);
  if (style === 'spine') {
    ctx.save();
    quill(ctx, head, t, color, quiet);
    ctx.restore();
  } else if (style === 'fork') heat(ctx, head, t, quiet);
  else if (style === 'clawhook') rake(ctx, head, t, color, quiet);
  else hook(ctx, head, t, color, quiet);
  if (marked) {
    // High contrast follows the actual moving front, even in a crowd.
    ctx.beginPath();
    ctx.moveTo(head - 14, -13);
    ctx.lineTo(head - 2, 0);
    ctx.lineTo(head - 14, 13);
    strokeDanger(ctx, view);
  }
  ctx.restore();
}
