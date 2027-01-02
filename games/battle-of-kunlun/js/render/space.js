import { brush, discharge, fleck } from './pigment.js';
import { CONTRAST_ENEMY } from '../core/roster.js';
import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';

export const TAU = 2 * Math.PI;
export const ALLY = '#6de8ff';
export const ENEMY = '#ff725d';
export const SELF = '#ffe07c';
export const INK = '#0b2026';

// Keep each material's normal palette. Only danger cues change, locally.
export function enemyColor(view, normal = ENEMY) {
  return view?.highContrast ? CONTRAST_ENEMY.color : normal;
}

// Dark keyline and short gold dashes follow the existing path. Never join
// the hidden seams of overlapping fields or extend a strike past its stop.
export function strokeDanger(ctx, view, width = 3.5) {
  ctx.save();
  ctx.setLineDash?.([12, 8]);
  ctx.strokeStyle = '#281806';
  ctx.lineWidth = width + 3;
  ctx.stroke();
  ctx.strokeStyle = enemyColor(view);
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.restore();
}

export function dangerEdge(ctx, view, x, y, radius, start, end, normal) {
  if (view?.clean && !view.highContrast) return;
  if (!view?.highContrast) return markEdge(ctx, x, y, radius, start, end, normal ?? ENEMY, true);
  if (radius <= 1 || end <= start) return;
  ctx.beginPath();
  ctx.arc(x, y, radius, start, end);
  strokeDanger(ctx, view);
}

// Two short broken strokes distinguish a visible opponent even in
// grayscale. A dark keyline keeps both legible on snow and pale sand.
export function markOpponent(ctx, radius, weight) {
  ctx.save();
  for (const r of [radius, radius + 2.4 * weight]) {
    ctx.beginPath();
    ctx.setLineDash?.([TAU * r / 15, TAU * r / 30]);
    ctx.arc(0, 0, r, 0, TAU);
    ctx.lineWidth = weight * 2.2;
    ctx.strokeStyle = '#271700';
    ctx.stroke();
    ctx.lineWidth = weight;
    ctx.strokeStyle = CONTRAST_ENEMY.color;
    ctx.stroke();
  }
  ctx.restore();
}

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
  // A new light in a long battle should never evict every warm texture.
  if (shadows.size >= 48) shadows.delete(shadows.keys().next().value);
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

// Repeated gate and camp captions dominate text measurement. Avoid
// measuring every frame at the same CSS scale, but invalidate on zoom.
const metrics = new WeakMap();
export function captionWidth(ctx, text, size) {
  let table = metrics.get(ctx);
  if (!table) metrics.set(ctx, table = new Map());
  const cached = table.get(text);
  if (cached && cached.size === size) return cached.width;
  ctx.save();
  ctx.font = captionFont(size);
  const width = ctx.measureText(text).width;
  ctx.restore();
  if (cached) {
    cached.size = size;
    cached.width = width;
  } else {
    if (table.size >= 96) table.delete(table.keys().next().value);
    table.set(text, { size, width });
  }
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
// Tapered edge marks stay on the measured outer boundary. A warm,
// inward tooth distinguishes danger from a guide even without colour.
export function markEdge(ctx, x, y, r, a, b, color, hostile = false, fine = false) {
  const span = b - a;
  if (span <= 0 || r <= 1) return;
  // In a narrow gap a full-size tooth would be wider than the
  // exposed edge. Scale it into the dangerous side of the seam.
  const length = r * span;
  if (hostile && length < 34) {
    const h = Math.min(length * .24, 4);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((a + b) / 2);
    polygon(ctx, [r - Math.min(10, 2 + length * .39), 0, r - 1, -h, r, 0, r - 1, h],
      '#ffe5ae', '#913627', 1.2);
    ctx.restore();
    return;
  }
  if (span < .035) return;
  const n = Math.max(1, Math.ceil(span * Math.min(1.72, Math.max(.78, r / (hostile ? 100 : 142)))));
  const step = span / n;
  const width = Math.min(step * (hostile ? .165 : fine ? .14 : .21), .24, (hostile ? 22 : 32) / r);
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = fine ? 1.4 : 2.2;
  ctx.strokeStyle = INK + 'b8';
  ctx.fillStyle = color;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const at = a + (i + .5) * step;
    const u = Math.cos(at), v = Math.sin(at);
    const len = r * (1 - Math.cos(width)) + (fine ? 3.6 : hostile ? 8.2 : 5.2);
    ctx.moveTo(r * Math.cos(at - width), r * Math.sin(at - width));
    if (hostile) {
      ctx.lineTo(u * r, v * r);
      ctx.lineTo(r * Math.cos(at + width), r * Math.sin(at + width));
    } else {
      ctx.arc(0, 0, r, at - width, at + width);
    }
    ctx.quadraticCurveTo((r - len * 1.55) * u, (r - len * 1.55) * v,
      r * Math.cos(at - width), r * Math.sin(at - width));
    ctx.closePath();
  }
  ctx.stroke();
  ctx.fill();
  if (hostile) {
    for (let i = 0; i < n; i++) {
      const at = a + (i + .5) * step;
      const x = Math.cos(at), y = Math.sin(at);
      const tip = Math.max(0, r - 18), base = r - 3;
      polygon(ctx, [x * base - y * 6, y * base + x * 6, x * tip, y * tip, x * base + y * 6, y * base - x * 6], '#ffe5ae', '#913627', 1.5);
    }
  }
  ctx.restore();
}

// A transparent centre keeps the fight legible. The feathered band
// tapers to zero at the actual limit without covering it in a hard line.
export function warnGround(ctx, x, y, r, hostile, progress, color = '#ffe19b', view) {
  if (view?.clean && !view.highContrast) return;
  const g = ctx.createRadialGradient(x, y, r * .12, x, y, r);
  const ink = hostile ? enemyColor(view, '#fb492c') : color;
  g.addColorStop(0, ink + '02');
  g.addColorStop(.68, ink + (hostile ? '22' : '0e'));
  g.addColorStop(.9, ink + (hostile ? (progress > .77 ? '52' : '38') : '1e'));
  g.addColorStop(1, ink + '00');
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

// The advancing tips reach the boundary at the moment of impact.
export function telegraph(ctx, x, y, r, hostile, progress, primary = false, charged = false, view) {
  // Keep the actual forks of the thunderbolt, drop the tactical arrows.
  if (!charged && view?.clean && !view.highContrast) return;
  const color = hostile ? enemyColor(view) : primary ? SELF : ALLY;
  ctx.save();
  ctx.translate(x, y);
  const t = Math.max(0, Math.min(1, progress));
  if (hostile) {
    warnGround(ctx, 0, 0, r, true, t, color, view);
    dangerEdge(ctx, view, 0, 0, r, 0, TAU, t >= .85 ? '#ffc577' : color);
  }
  const lead = r * (.28 + .72 * t);
  if (!charged) {
    const steps = hostile ? 6 : 4;
    for (let i = 0; i < steps; i++) {
      ctx.rotate(TAU / steps);
      const span = Math.min(19, r * .35);
      if (!hostile) {
        ctx.beginPath();
        ctx.moveTo(r - 9, -13);
        ctx.quadraticCurveTo(r, -3, r, 0);
        ctx.quadraticCurveTo(r - 1, 7, r - 10, 13);
        ctx.quadraticCurveTo(r - 4, 0, r - 9, -13);
        ctx.fillStyle = primary ? SELF : color;
        ctx.fill();
      }
      fleck(ctx, lead - span * .4, 0, span * .72, 0, .87, hostile ? '#ffe8b8' : '#d6fffdbd');
    }
    gem(ctx, 0, 0, 6, 9, color);
  } else {
    ctx.save();
    ctx.rotate(.48);
    for (let i = 0; i < 3; i++) {
      const sign = i === 1 ? -1 : 1;
      const span = Math.min(lead, 82);
      ctx.save();
      ctx.translate(lead - span, 0);
      brush(ctx, span, 0, span, 32 * sign, '#9e6dff', .9);
      discharge(ctx, span, (9 + i) * sign, 4, view?.crowded || view?.reduced);
      ctx.restore();
      if (!hostile && !view?.clean) {
        fleck(ctx, r - 6, 0, 10, 1, 1.07, '#ffe98f');
      }
      ctx.rotate(TAU / 3);
    }
    ctx.restore();
    halo(ctx, 0, 0, 58, 55, '#8f64f0', .89);
    fleck(ctx, 0, 0, -8, 31, .55, '#ffffc5');
  }
  ctx.restore();
}

// Return only the parts of a boundary outside all neighbouring fields.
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
