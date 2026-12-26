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

// Projected type stays readable as the camera zooms out. Use the
// display scale here, never the adaptive backing-store resolution.
export function fieldTextSize(view, size, minPixels = 10) {
  return Math.max(size, Math.min(44, minPixels / (view.cssScale || 1)));
}

const captionFont = size => '700 ' + size + 'px system-ui, sans-serif';

export function captionWidth(ctx, text, size) {
  ctx.save();
  ctx.font = captionFont(size);
  const width = ctx.measureText(text).width;
  ctx.restore();
  return width;
}

export function caption(ctx, text, x, y, fill = '#fff9dc', size = 14) {
  ctx.font = captionFont(size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(4, size * .24);
  ctx.strokeStyle = '#07202adc';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

// Teethed red edges are hazards. Plain blue edges are allied casts.
// The moving inner stroke reaches the outer one at the moment of impact.
export function telegraph(ctx, x, y, r, hostile, progress, primary = false, charged = false) {
  const color = hostile ? ENEMY : primary ? SELF : ALLY;
  ctx.save();
  ctx.translate(x, y);
  const t = Math.max(0, Math.min(1, progress));
  if (hostile) {
    // Show the exact edge until impact. Short advances mark time and
    // point out of danger without adding a second apparent blast radius.
    disk(ctx, 0, 0, r, '#d02d2035', '#13242daf', 6);
    ctx.strokeStyle = t >= .85 ? '#ffe8aa' : color;
    ctx.lineWidth = 3.8;
    ctx.stroke();
  }
  const steps = hostile ? 8 : 5;
  const lead = r * (.28 + .72 * t);
  for (let i = 0; i < steps; i++) {
    ctx.rotate(TAU / steps);
    if (!hostile) {
      ctx.beginPath();
      ctx.arc(0, 0, r, -.19, .19);
      ctx.lineWidth = primary ? 3.6 : 2.5;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    const tail = Math.max(0, lead - Math.min(19, r * .35));
    polygon(ctx, [tail, -7, lead, 0, tail, 7, tail + 4, 0], hostile ? '#ffe8b8' : '#d6fffdbd');
  }
  if (charged) {
    // Three violet forks identify a loaded drum in motion.
    ctx.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      ctx.rotate(TAU / 3);
      ctx.beginPath();
      ctx.arc(0, 0, r - 9, -.28, .28);
      ctx.strokeStyle = '#a366ff';
      ctx.lineWidth = 6;
      ctx.stroke();
      polygon(ctx, [r - 1, -11, r - 32, -15, r - 25, -4, r - 60, -3, r - 15, 10, r - 20, 0, r - 1, 7],
        '#ffed83', '#613f93', 2.3);
    }
    halo(ctx, 0, 0, 58, 55, '#8f64f0', 1);
    polygon(ctx, [-1, -31, -16, 4, 0, 1, -6, 31, 20, -9, 4, -7, 14, -31],
      '#fff299', '#63368d', 3.4);
  } else gem(ctx, 0, 0, 6, 9, color);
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

// Only stroke arcs that are outside every other disk. Fill the circles
// together with nonzero winding, so overlaps don't paint over the targets.
export function exposedArcs(points, index, radius) {
  const p = points[index];
  const r = radius ?? p.r ?? p.radius;
  const covered = [];
  for (let j = 0; j < points.length; j++) {
    if (j === index) continue;
    const dx = points[j].x - p.x, dy = points[j].y - p.y;
    const d = Math.hypot(dx, dy);
    const other = radius ?? points[j].r ?? points[j].radius;
    if (d >= r + other || d + other <= r && other < r) continue;
    if (d + r <= other && r < other) return [];
    if (d < .01) {
      if (j < index) return [];
      continue;
    }
    const half = Math.acos((r * r + d * d - other * other) / (2 * r * d));
    const start = (Math.atan2(dy, dx) - half + TAU) % TAU;
    const end = start + 2 * half;
    covered.push([start, Math.min(end, TAU)]);
    if (end > TAU) covered.push([0, end - TAU]);
  }
  const arcs = [];
  let a = 0;
  for (const [start, end] of covered.sort((u, v) => u[0] - v[0])) {
    if (start > a) arcs.push([a, start]);
    a = Math.max(end, a);
  }
  if (a < TAU) arcs.push([a, TAU]);
  return arcs;
}
