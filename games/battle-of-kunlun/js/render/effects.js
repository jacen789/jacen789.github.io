import { isFieldCue } from '../core/field-cues.js';
import { paintStrike } from './strikes.js';
import { SWING_LIFT, clipSwing } from './swing-cover.js';
// Airborne effects use upright silhouettes. Only the position of a strike,
// its sweep and the path of a knockback are measured on the ground plane.
import { GROUND_SCALE } from '../core/valley.js';
import { caption, captionWidth, disk, fieldTextSize, gem, halo, polygon, stand, telegraph } from './space.js';
import { feather, leaves } from './impacts.js';
import { roomForLabel } from './nameplate.js';
export { drawShockwaves } from './impacts.js';

export { drawShotContacts, drawSwoops } from './projectiles.js';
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
      telegraph(ctx, f.x, f.y, f.radius, f.team !== view.team, 1 - u, false, f.charged, view);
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

function sweepTails(ctx, cut, r, a, u) {
  // Five tips in one fan, rooted together behind the shoulder. Stagger
  // their lengths so the negative space reads at thumb scale too.
  for (let i = -2; i <= 2; i++) {
    const d = r * (1 - .075 * Math.abs(i));
    ctx.save();
    ctx.rotate(i * a * .45 + (.5 - u) * .37);
    ctx.beginPath();
    ctx.moveTo(12, 2);
    ctx.bezierCurveTo(d * .53, -5, d * .59, -41, d, 0);
    ctx.bezierCurveTo(d * .61, -21, d * .58, 2, 12, 2);
    ctx.fillStyle = cut.empowered ? '#fc9949' : '#d44f36';
    ctx.fill();
    ctx.lineWidth = cut.empowered ? 2.7 : 1.7;
    ctx.strokeStyle = '#673627';
    ctx.stroke();
    polygon(ctx, [d - 32, -15, d + 2, 1, d - 20, -6, d - 17, -9], '#ffefc2');
    polygon(ctx, [d * .51, -9, d * .55, -12, d * .55, -3], '#753d30');
    ctx.restore();
  }
}

function lash(ctx, cut, r, a, u) {
  const curve = r * a * (u - .45);
  // Light on the raised side, dark spots echo the actual animal's tail.
  ctx.beginPath();
  ctx.moveTo(-14, 22);
  ctx.bezierCurveTo(r * .28, 46, r * .58, -curve - 43, r, -curve);
  ctx.bezierCurveTo(r * .6, -curve - 31, r * .27, 65, -14, 28);
  ctx.fillStyle = cut.empowered ? '#d394df' : '#9865b3';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#492b54';
  ctx.stroke();
  for (let i = 1; i <= 5; i++) {
    const t = i / 6, v = 1 - t;
    const x = -14 * v ** 3 + r * (3 * v * v * t * .28 + 3 * v * t * t * .58 + t ** 3);
    const y = 22 * v ** 3 + 3 * v * v * t * 46 - 3 * v * t * t * (curve + 43) - t ** 3 * curve;
    polygon(ctx, [x - 7, y, x + 2, y - 1, x + 7, y + 6, x + 1, y + 6], '#543350');
  }
  ctx.translate(r, -curve);
  ctx.rotate(.31);
  polygon(ctx, [-31, -4, -12, -10, 5, -3, -2, 3, 2, 8, -19, 7], '#ffdd87', '#612652', 2);
}

// Keep the jaws attached to the muzzle. Only actual contact makes
// sparks at the target, so a miss won't draw teeth around a bystander.
function bite(ctx, cut, r, u) {
  const close = Math.min(1, (1 - u) * 1.65);
  const gap = 1 + 14 * (1 - close) ** 2;
  const reach = r * (.40 + .13 * close);
  ctx.translate(reach, 0);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(1, side);
    ctx.translate(0, -gap);
    ctx.beginPath();
    ctx.moveTo(-17, -5);
    ctx.quadraticCurveTo(6, -15, 19, -5);
    ctx.quadraticCurveTo(16, 1, 10, 4);
    ctx.quadraticCurveTo(13, -8, -17, -5);
    ctx.fillStyle = '#fff5d8';
    ctx.fill();
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = '#583036';
    ctx.stroke();
    if (cut.empowered) {
      ctx.beginPath();
      ctx.moveTo(-12, -12);
      ctx.quadraticCurveTo(5, -19, 22, -9);
      doubleStroke(ctx, cut.color, 3.4);
    }
    ctx.restore();
  }
}

function horns(ctx, cut, r) {
  for (let i = 0; i < 4; i++) {
    const angle = (i - 1.5) * .46;
    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(31, 10);
    ctx.quadraticCurveTo(r * .62, -21, r, 4);
    ctx.quadraticCurveTo(r * .6, -4, 31, 10);
    ctx.fillStyle = '#e6ffff';
    ctx.fill();
    ctx.lineWidth = cut.empowered ? 4 : 2;
    ctx.strokeStyle = cut.color;
    ctx.stroke();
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
    clipSwing(ctx, cut, view);
    ctx.translate(cut.x, cut.y - SWING_LIFT);
    ctx.rotate(cut.angle);
    ctx.globalAlpha = Math.min(1, u * 1.45);
    if (cut.style === 'ghost' || cut.style === 'coil' || cut.style === 'hunt' || cut.style === 'flood') {
      if (cut.style === 'ghost') sweepTails(ctx, cut, r, a, u);
      if (cut.style === 'coil') lash(ctx, cut, r, a, u);
      if (cut.style === 'hunt') bite(ctx, cut, r, u);
      if (cut.style === 'flood') horns(ctx, cut, r);
      ctx.restore();
      continue;
    }
    if (cut.style === 'pulse') {
      ctx.translate(r * .47, 0);
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(1, side);
        const d = r * .56;
        polygon(ctx, [-24, 0, 3, 3, d * .49, 24, d * .42, 7, d, d * .28, d * .56, 18, d * .65, 36],
          '#ffefb3', '#6948a9', 2);
        polygon(ctx, [-14, 0, d * .24, d * .47, 0, d * .51, d * .15, d * .93, -11, d * .46, 4, d * .42],
          '#fff5d9', '#8a70c5', 2);
        ctx.restore();
      }
      ctx.restore();
      continue;
    }
    if (cut.style === 'shield') {
      const h = r * .36;
      ctx.translate(r * .52, 0);
      ctx.lineJoin = 'round';
      polygon(ctx, [-h * .2, -h, h * .55, -h * .78, h, 0, h * .55, h * .78, -h * .2, h,
        h * .29, h * .55, h * .65, 0, h * .29, -h * .55], '#603721a8', '#f2bb64', 3);
      for (let i = -1; i <= 1; i++) {
        const y = h * i * .46;
        const x = h * (1 - Math.abs(i) * .28);
        polygon(ctx, [x - 18, y - 9, x + 12, y, x - 16, y + 7, x - 8, y], '#fff6c6', '#865f31', 1.7);
      }
      ctx.restore();
      continue;
    }
    if (cut.style === 'warden') {
      for (let i = -1; i <= 1; i++) {
        const y = i * 31;
        ctx.beginPath();
        ctx.moveTo(21, y + 29);
        ctx.quadraticCurveTo(r * .51, y - 12, r, y - 22);
        ctx.quadraticCurveTo(r * .6, y + 8, 21, y + 29);
        ctx.fillStyle = '#ffe7a4';
        ctx.fill();
        ctx.strokeStyle = cut.color;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }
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
    if (arc.style === 'pebble' || isFieldCue(arc)) continue; // Drawn on the ground or in depth order.
    if (arc.style === 'hook' || arc.style === 'clawhook' ||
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

// Pick the launch point once. Leave room ahead for the rise and on
// either side for a volley to add digits. An obstruction can hide the
// whole amount, but must never nudge a number already in flight.
function popupPosition(view, p, occupied, w, h) {
  const scale = view.textScale;
  const origin = (p.y - (p.rise || 0)) * GROUND_SCALE;
  const source = p.worldActor ?? p;
  const path = view.popupTracks?.get(source);
  const clear = (x, y) => roomForLabel(view, x, y, w / scale, h / scale, h / scale) &&
    !occupied.some(a => Math.abs(x - a.x) < w + a.w && Math.abs(y - a.y) < h + a.h + scale);
  if (path) {
    const x = p.x + path.dx, y = origin + path.dy;
    if (!clear(x, y)) {
      path.coveredAt = view.now;
      return null;
    }
    // One clear frame between two crossing bodies should not flash at full brightness.
    const opacity = path.coveredAt == null ? 1 : Math.min(1, (view.now - path.coveredAt) / .1);
    return { x, y, opacity };
  }

  const side = p.channel === 'dealt' ? 1 : -1;
  const start = p.channel === 'heal' ? 46 : p.channel ? 10 : 82;
  const lift = Math.max(0, -(p.vy ?? -36)) * GROUND_SCALE * .32;
  let choice = null;
  search: for (const sign of p.channel ? [side, -side] : [0]) {
    const x = p.x + sign * 76 * scale;
    for (const line of [0, 1, -1, 2, -2]) {
      const y = origin + start + line * (h * 2 + scale);
      if (!clear(x, y)) continue;
      choice ??= { x, y };
      if (roomForLabel(view, x, y, w / scale + 17, (h + lift) / scale + 12, h / scale + 12)) {
        choice = { x, y };
        break search;
      }
    }
  }
  if (choice) view.popupTracks?.set(source, { dx: choice.x - p.x, dy: choice.y - origin });
  return choice;
}

// In a scrum a fan should read as one decisive hit, not hide the
// pilot's incoming damage and healing behind the last four pellets.
function strongestHit(pops, view) {
  let pick, best = 0;
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i];
    if (p.channel !== 'dealt' || !view.inView(p.x, p.y)) continue;
    const weight = Math.abs(p.amount || 1) * Math.min(1, 4 * p.life / p.maxLife);
    if (weight > best) { best = weight; pick = p; }
  }
  return pick;
}

export function drawPopups(ctx, pops, view) {
  const focus = view.crowded && pops.length > 1 && strongestHit(pops, view);
  const seen = new Set();
  const occupied = [];
  const scale = view.textScale;
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i];
    if (!view.inView(p.x, p.y)) continue;
    if (focus && p.channel === 'dealt' && p !== focus) continue;
    const key = p.channel ? p.channel + p.targetId : 'notice';
    if (seen.has(key) || (p.channel && occupied.length >= 4)) continue;
    seen.add(key);
    const base = (p.channel ? 16 : 14) * Math.min(1.24, p.scale || 1);
    const font = fieldTextSize(view, base * scale, p.channel ? 9.5 : 10.5);
    const w = captionWidth(ctx, p.text, font) / 2 + font * .16;
    const h = font * .67;
    const point = popupPosition(view, p, occupied, w, h);
    if (!point) continue;
    occupied.push({ x: point.x, y: point.y, w, h });
    ctx.save();
    ctx.globalAlpha = Math.min(1, point.opacity ?? 1, 4 * p.life / p.maxLife);
    stand(ctx, point.x, point.y / GROUND_SCALE);
    caption(ctx, p.text, 0, 0, p.channel === 'dealt' ? '#fff0a8' : p.channel === 'taken' ? '#ffaca3' : p.color, font);
    ctx.restore();
  }
}
