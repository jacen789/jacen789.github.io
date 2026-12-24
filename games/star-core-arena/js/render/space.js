import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';

export const TAU = 2 * Math.PI;
export const ALLY = '#6de8ff';
export const ENEMY = '#ff725d';
export const SELF = '#ffe07c';
export const INK = '#0b2026';

// Ground geometry lives in the tilted plane. Upright art and text are
// anchored by their footprint, with altitude independent of map depth.
export function stand(ctx, x, y, height = 0) {
  ctx.translate(x, y - height * RISE_SCALE / GROUND_SCALE);
  ctx.scale(1, 1 / GROUND_SCALE);
}

export function disk(ctx, x, y, radius, fill, stroke, width = 2) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

export function polygon(ctx, points, fill, stroke, width = 1.5) {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

export function gem(ctx, x, y, w, h, color, edge = '#ffefbb') {
  polygon(ctx, [x, y - h, x + w, y, x, y + h, x - w, y], color, edge);
  polygon(ctx, [x, y - h, x, y, x - w, y], '#ffffff99');
  polygon(ctx, [x, y + h, x, y, x + w, y], '#10183955');
}

const shadows = new Map();
function shadowTexture(color) {
  if (shadows.has(color)) return shadows.get(color);
  const c = document.createElement('canvas');
  c.width = c.height = 80;
  const g = c.getContext('2d');
  const tint = g.createRadialGradient(40, 40, 0, 40, 40, 40);
  tint.addColorStop(0, color);
  tint.addColorStop(.52, color + '77');
  tint.addColorStop(1, color + '00');
  g.fillStyle = tint;
  g.fillRect(0, 0, 80, 80);
  if (shadows.size >= 48) shadows.clear();
  shadows.set(color, c);
  return c;
}

export function halo(ctx, x, y, w, h, color, opacity = 1) {
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * opacity;
  ctx.drawImage(shadowTexture(color), x - w, y - h, w * 2, h * 2);
  ctx.globalAlpha = alpha;
}

// Same gilded, hooked silhouette in the lair, by the carrier and on the map.
export function drawFang(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.lineJoin = 'round';
  polygon(ctx, [-17, -18, -9, -26, 11, -25, 17, -18, 14, 2, 5, 17, -15, 26,
    -6, 9, -6, -4], '#f6b44c', '#503423', 4);
  polygon(ctx, [-14, -14, 5, -13, 6, 0, 0, 13, -15, 26, -6, 9, -6, -4], '#fff9d5');
  polygon(ctx, [-18, -20, -9, -27, 9, -26, 18, -20, 16, -12, -14, -12], '#d58c37', '#ffe588', 2);
  gem(ctx, 1, -18, 5, 6, '#205661', '#fff6ae');
  ctx.restore();
}

export function caption(ctx, text, x, y, fill = '#fff9dc', size = 14) {
  ctx.font = '700 ' + size + 'px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#07202adc';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

// Teethed red edges are hazards. Plain blue edges are allied casts.
// The moving inner stroke reaches the outer one at the moment of impact.
export function telegraph(ctx, x, y, r, hostile, progress, primary = false) {
  const color = hostile ? ENEMY : primary ? SELF : ALLY;
  ctx.save();
  ctx.translate(x, y);
  disk(ctx, 0, 0, r, hostile ? '#d02d2035' : '#3ee7fe13', '#13242d83', 5);
  disk(ctx, 0, 0, r, null, color, hostile ? 3.5 : 2);
  if (hostile) {
    for (let i = 0; i < 12; i++) {
      ctx.rotate(TAU / 12);
      polygon(ctx, [r - 1, -8, r - 1, 8, r - 13, 0], '#ffd09a');
    }
  }
  const t = Math.max(0, Math.min(1, progress));
  disk(ctx, 0, 0, r * t, null, hostile ? '#fff1cecb' : '#d6fffda1', 2.2);
  gem(ctx, 0, 0, 6, 9, color);
  ctx.restore();
}

export function beam(ctx, x1, y1, x2, y2, color, thickness, opacity) {
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineWidth = thickness;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.strokeStyle = '#fff8d5';
  ctx.lineWidth = thickness * .37;
  ctx.stroke();
  ctx.restore();
}
