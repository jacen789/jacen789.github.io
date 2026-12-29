// Hit tests for straight strikes share these endpoints with the guest.
// The flying stone and blessings travel in an arc, the barbs and hooks don't.
import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { enemyColor, gem, halo, polygon, stand, strokeDanger } from './space.js';
import { pebble } from './spell-fields.js';
import { ridgeCover } from './terrain-cover.js';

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
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const u = Math.max(0, t - (8 - i) * .026);
      ctx.lineTo(a.x1 + (a.x2 - a.x1) * u,
        a.y1 + (a.y2 - a.y1) * u - stoneHeight(u) * RISE_SCALE / GROUND_SCALE);
    }
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffe3a2aa';
    ctx.stroke();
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

function quill(ctx, d, t, color, quiet) {
  const head = d * Math.min(1, .54 + 1.7 * t);
  const start = head * t;
  if (!quiet && head - start > 18) {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(start, 0);
      ctx.quadraticCurveTo((start + head) * .55, side * 6.5, head - 10, side * 1.6);
      ctx.strokeStyle = color + '99';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
  polygon(ctx, [start, 0, head - 26, -3.4, head + 2, 0, head - 26, 3.4], color, '#3b1c2e', 1.2);
  const tail = Math.max(0, head - 52);
  polygon(ctx, [tail, 0, head - 24, -5.2, head + 3, 0, head - 24, 5.2], '#fff2da', '#462538', 1.9);
  polygon(ctx, [Math.max(tail, head - 36), -2.4, head - 20, -4.6, head - 13, 0, head - 20, 4.6, Math.max(tail, head - 36), 2.4], '#7d3656');
}

function hook(ctx, d, t, tiger, color, quiet) {
  const p = d * (1 - .6 * Math.max(0, t * 1.5 - .5));
  if (tiger) {
    for (const dir of [-1, 0, 1]) {
      const x = p - Math.abs(dir) * 10, y = dir * 20;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(x * .5, y * 1.55, x - 12, y - 2);
      ctx.lineTo(x - 35, y + 15);
      ctx.lineTo(x + 6, y + 2);
      ctx.quadraticCurveTo(x * .5, y, 0, 0);
      ctx.fillStyle = '#fff6c1';
      ctx.fill();
      ctx.strokeStyle = '#cc7426';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(p * .45, 28, p - 36, 1);
    ctx.bezierCurveTo(p + 8, -15, p + 7, 48, p - 35, 21);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#46214f';
    ctx.lineWidth = quiet ? 10 : 14;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = quiet ? 6 : 9;
    ctx.stroke();
    ctx.strokeStyle = '#ffdda2';
    ctx.setLineDash([6, 15]);
    ctx.stroke();
    gem(ctx, p - 36, 20, 10, 7, '#fff3c4', '#492054');
  }
}

function twin(ctx, d, t, quiet) {
  const curve = 2 * t - 1;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(d * .3, 18 * curve, d * .7, -16 * curve, d, 0);
  ctx.lineWidth = quiet ? 9 : 15;
  ctx.strokeStyle = '#923125';
  ctx.stroke();
  ctx.lineWidth = quiet ? 5 : 10;
  ctx.strokeStyle = '#ffa038';
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffb9';
  ctx.stroke();
  if (!quiet) for (let x = t * 39; x < d; x += 39) {
    polygon(ctx, [x, -10, x + 9, 0, x, 10, x + 3, 0], '#fff29f');
  }
}

export function paintStrike(ctx, arc, t, view) {
  const { style, x1, y1, x2, y2 } = arc;
  const marked = view.highContrast && arc.team != null && arc.team !== view.team;
  const color = marked ? enemyColor(view) : arc.color;
  const quiet = view.crowded || view.reduced;
  ctx.save();
  const d = Math.hypot(x2 - x1, y2 - y1);
  ctx.translate(x1, y1 - 20 / GROUND_SCALE);
  ctx.rotate(Math.atan2(y2 - y1, x2 - x1));
  ctx.globalAlpha = Math.min(1, 1.65 * (1 - t)) * (quiet ? .7 : 1);
  if (marked) {
    // Stamp the heading on the moving tip, not a beam across the lane.
    const tip = style === 'spine' ? d * Math.min(1, .54 + 1.7 * t) :
      style === 'fork' ? d : d * (1 - .6 * Math.max(0, t * 1.5 - .5));
    ctx.beginPath();
    ctx.moveTo(tip - 14, -13);
    ctx.lineTo(tip - 2, 0);
    ctx.lineTo(tip - 14, 13);
    strokeDanger(ctx, view);
  }
  if (style === 'spine') quill(ctx, d, t, color, quiet);
  else if (style === 'fork') twin(ctx, d, t, quiet);
  else hook(ctx, d, t, style === 'clawhook', color, quiet);
  ctx.restore();
}
