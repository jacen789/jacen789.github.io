import { paintStrike } from './strikes.js';
// Airborne effects use upright silhouettes. Only the position of a strike,
// its sweep and the path of a knockback are measured on the ground plane.
import { GROUND_SCALE } from '../core/valley.js';
import { caption, captionWidth, disk, fieldTextSize, gem, halo, polygon, stand, telegraph } from './space.js';
import { feather, leaves } from './impacts.js';
import { roomForLabel } from './nameplate.js';
export { drawShockwaves } from './impacts.js';

export { drawBarrageArrows, drawShotContacts, drawSniperBeams } from './projectiles.js';
export { drawAimGuides, planAim } from './aim-guides.js';

function doubleStroke(ctx, color, width, line = '#fff7d2') {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.lineWidth = width * .35;
  ctx.strokeStyle = line;
  ctx.stroke();
}

export function drawCastFlares(ctx, flares, view) {
  for (const f of flares) {
    if (!view.inView(f.x, f.y, f.radius || 240)) continue;
    const u = f.life / f.maxLife;
    if (f.kind === 'landing') {
      if (view.world.mechs.some(m => m.motionSynced && m.team === f.team && m.heroIdx === f.heroIdx)) continue;
      telegraph(ctx, f.x, f.y, f.radius, f.team !== view.team, 1 - u, false, f.charged);
      continue;
    }
    if (f.kind !== 'wake' && f.kind !== 'dash') continue;
    if (view.reduced || view.crowded) continue;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.angle || 0);
    ctx.globalAlpha = u;
    if (f.kind === 'wake') {
      const d = Math.min(1, (1 - u) * 2) * f.distance;
      for (const side of [-1, 1]) {
        const w = side * (22 + 30 * (1 - u));
        ctx.beginPath();
        ctx.moveTo(0, w * .24);
        ctx.quadraticCurveTo(d * .28, w * 1.45, d, 0);
        ctx.quadraticCurveTo(d * .33, w, 0, w * .24);
        ctx.fillStyle = '#d2fffe';
        ctx.fill();
        disk(ctx, d * .62, w * .85, 5, '#f5ffee');
        disk(ctx, d * .41, w * 1.05, 3, '#75f9f8');
      }
    } else {
      for (const side of [-1, 1]) {
        polygon(ctx, [-18, side * 28, 80, side * 12, 0, side * 37], f.color, '#fffbe4');
      }
    }
    ctx.restore();
  }
}

export function drawSlashArcs(ctx, cuts, view) {
  for (const cut of cuts) {
    if (!view.inView(cut.x, cut.y, cut.radius)) continue;
    const u = cut.life / cut.maxLife;
    const r = cut.radius * (.84 + .16 * (1 - u));
    const a = .5 * cut.spread;
    ctx.save();
    ctx.translate(cut.x, cut.y - 21 / GROUND_SCALE);
    ctx.rotate(cut.angle);
    ctx.globalAlpha = Math.min(1, u * 1.45);
    ctx.beginPath();
    ctx.arc(0, 0, r, -a, a);
    ctx.quadraticCurveTo(r * (1.18 + .24 * (1 - u)), 0, r * Math.cos(a), -r * Math.sin(a));
    ctx.fillStyle = cut.color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, r, -a, a);
    doubleStroke(ctx, cut.color, cut.empowered ? 9 : 5);
    ctx.restore();
  }
}

export function drawVfxArcs(ctx, arcs, view) {
  for (const arc of arcs) {
    const { x1, y1, x2, y2 } = arc;
    const alpha = arc.life / arc.maxLife;
    const t = 1 - alpha;
    if (arc.style === 'pebble' || arc.style === 'hook' || arc.style === 'clawhook' ||
        arc.style === 'fork' || arc.style === 'spine') {
      paintStrike(ctx, arc, t, view);
      continue;
    }
    const support = arc.style === 'song' || arc.style === 'feather' || arc.style === 'blessing';
    if (!support && view.crowded) continue;
    const lightning = arc.style === 'lightning';
    const siphon = arc.style === 'siphon';
    const span = Math.hypot(x2 - x1, y2 - y1);
    const rise = view.reduced ? 28 : Math.min(103, span * .49);
    ctx.save();
    ctx.globalAlpha = Math.min(1, alpha * (support ? 1.9 : .92)) * (view.crowded ? .72 : 1);
    ctx.translate(0, -19 / GROUND_SCALE);
    if (lightning || siphon) {
      const sign = Math.sin(arc.seed || 1) >= 0 ? 1 : -1;
      const nx = span > 1 ? -(y2 - y1) / span : 0;
      const ny = span > 1 ? (x2 - x1) / span : -1;
      const sway = sign * Math.min(44, span * .22 + 14);
      const c1x = x1 + (x2 - x1) * .33 + nx * sway;
      const c1y = y1 + (y2 - y1) * .33 + ny * sway - rise * .42;
      const c2x = x1 + (x2 - x1) * .67 - nx * sway * .75;
      const c2y = y1 + (y2 - y1) * .67 - ny * sway * .75 - rise * .32;

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x2, y2);
      doubleStroke(ctx, arc.color, lightning ? 5.5 : 4, lightning ? '#fff6c7' : '#d7fff1');

      const u = t;
      const iu = 1 - u;
      const mx = iu * iu * iu * x1 + 3 * iu * iu * u * c1x + 3 * iu * u * u * c2x + u * u * u * x2;
      const my = iu * iu * iu * y1 + 3 * iu * iu * u * c1y + 3 * iu * u * u * c2y + u * u * u * y2;
      ctx.save();
      stand(ctx, mx, my);
      ctx.rotate(Math.atan2((y2 - y1) * GROUND_SCALE, x2 - x1));
      halo(ctx, 0, 0, 26, 20, arc.color, .78);
      gem(ctx, 0, 0, lightning ? 11 : 9, lightning ? 6 : 5, lightning ? '#fff5be' : arc.color, '#ffe89c');
      ctx.restore();
    } else {
      // The marker follows the same quadratic arc.
      ctx.save();
      stand(ctx, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t - 2 * t * alpha * rise);
      ctx.rotate(Math.atan2((y2 - y1 + (4 * t - 2) * rise) * GROUND_SCALE, x2 - x1));
      halo(ctx, 0, 0, 30, 24, arc.color, .75);
      if (arc.style === 'song') leaves(ctx, '#ffd75e');
      else if (arc.style === 'blessing') gem(ctx, 0, 0, 10, 5, '#fffad0', '#e7ac4e');
      else if (support) {
        ctx.scale(.62, .62);
        feather(ctx, arc.color);
      } else gem(ctx, 0, 0, 10, 5, arc.color);
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 - rise, x2, y2);
      doubleStroke(ctx, arc.color, support ? 5 : 3.5);
    }
    ctx.restore();
  }
}

export function drawParticles(ctx, particles, view) {
  if (view.reduced || view.crowded) return;
  ctx.save();
  let budget = 28;
  for (const p of particles) {
    if (!view.inView(p.x, p.y, 40)) continue;
    if (budget-- <= 0) break;
    const u = p.life / p.maxLife;
    const r = p.size * (.5 + .5 * u);
    ctx.globalAlpha = Math.min(1, u * 1.65);
    ctx.fillStyle = p.color;
    const y = p.y - (10 + Math.sin(u * Math.PI) * 24);
    if (p.shape === 'cross') {
      ctx.fillRect(p.x - r * .8, y - 2.5, r * 1.6, 5);
      ctx.fillRect(p.x - 1.6, y - r * 1.2, 3.2, r * 2.4);
    } else {
      const dx = Math.cos(p.rot) * r, dy = Math.sin(p.rot) * r;
      polygon(ctx, [p.x - 2 * dx, y - 2 * dy, p.x - dy * .5, y + dx * .5,
        p.x + 1.3 * dx, y + 1.3 * dy, p.x + dy * .5, y - dx * .5], p.color);
    }
  }
  ctx.restore();
}

export function drawPopups(ctx, pops, view) {
  const seen = new Set();
  const occupied = [];
  const scale = view.textScale;
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i];
    if (!view.inView(p.x, p.y)) continue;
    const key = p.channel ? p.channel + p.targetId : 'notice';
    if (seen.has(key) || (p.channel && seen.size >= 4)) continue;
    const u = p.life / p.maxLife;
    const side = p.channel === 'heal' || p.channel === 'taken' ? -1 : 1;
    const x = p.channel ? p.x + side * 57 * scale : p.x;
    // A number rises above its ground anchor in either viewing direction.
    const y = (p.y - (p.rise || 0)) * GROUND_SCALE + (p.channel === 'heal' ? -5 : p.channel ? -21 : 40);
    const base = (p.channel ? 16 : 14) * Math.min(1.24, p.scale || 1);
    const font = fieldTextSize(view, base * scale, p.channel ? 9.5 : 10.5);
    const w = captionWidth(ctx, p.text, font) / 2 + font * .16;
    const h = font * .67;
    const top = [0, 1, -1, 2, -2].map(d => y + d * (h * 2 + scale)).find(v =>
      roomForLabel(view, x, v, w / scale, h / scale, h / scale) &&
      !occupied.some(a => Math.abs(x - a.x) < w + a.w && Math.abs(v - a.y) < h + a.h + scale));
    if (top == null) continue;
    seen.add(key);
    occupied.push({ x, y: top, w, h });
    ctx.save();
    ctx.globalAlpha = Math.min(1, 4 * u);
    stand(ctx, x, top / GROUND_SCALE);
    caption(ctx, p.text, 0, 0, p.channel === 'dealt' ? '#fff0a8' : p.channel === 'taken' ? '#ffaca3' : p.color, font);
    ctx.restore();
  }
}
