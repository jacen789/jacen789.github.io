// Hit tests for straight strikes share these endpoints with the guest.
// The flying stone and blessings travel in an arc, the barbs and hooks don't.
import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { gem, halo, polygon, stand } from './space.js';
import { pebble } from './spell-fields.js';

function stoneArc(ctx, a, t, quiet) {
  const x = a.x1 + (a.x2 - a.x1) * t;
  const y = a.y1 + (a.y2 - a.y1) * t;
  const z = (1 - t) * (37 + (quiet ? 190 : 435) * t);
  halo(ctx, x + z * .15, y + z * .1, 25 + z * .12, 17 + z * .12, '#16221f', .78);
  if (!quiet) {
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const u = Math.max(0, t - (8 - i) * .026);
      ctx.lineTo(a.x1 + (a.x2 - a.x1) * u,
        a.y1 + (a.y2 - a.y1) * u - (1 - u) * (37 + 435 * u) * RISE_SCALE / GROUND_SCALE);
    }
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffe3a2aa';
    ctx.stroke();
  }
  stand(ctx, x, y, z);
  ctx.rotate(t * 3);
  pebble(ctx, 0, 0, .66);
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
  const { style, x1, y1, x2, y2, color } = arc;
  const quiet = view.crowded || view.reduced;
  ctx.save();
  if (style === 'pebble') stoneArc(ctx, arc, t, quiet);
  else {
    const d = Math.hypot(x2 - x1, y2 - y1);
    ctx.translate(x1, y1 - 20 / GROUND_SCALE);
    ctx.rotate(Math.atan2(y2 - y1, x2 - x1));
    ctx.globalAlpha = Math.min(1, 1.65 * (1 - t)) * (quiet ? .7 : 1);
    if (style === 'spine') quill(ctx, d, t, color, quiet);
    else if (style === 'fork') twin(ctx, d, t, quiet);
    else hook(ctx, d, t, style === 'clawhook', color, quiet);
  }
  ctx.restore();
}
