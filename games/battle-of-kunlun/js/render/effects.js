import { isFieldCue } from '../core/field-cues.js';
import { brush, discharge, ease, fade, fleck } from './pigment.js';
import { spottedTail } from './spotted-tail.js';
import { paintStrike } from './strikes.js';
import { SWING_LIFT, clipSwing } from './swing-cover.js';
// Airborne effects use upright silhouettes. Only the position of a strike,
// its sweep and the path of a knockback are measured on the ground plane.
import { GROUND_SCALE } from '../core/valley.js';
import { caption, captionWidth, fieldTextSize, halo, stand, telegraph } from './space.js';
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
    if (f.life <= 0 || !view.inView(f.x, f.y, f.radius || 240)) continue;
    const u = f.life / f.maxLife;
    if (f.kind === 'landing') {
      if (view.world.mechs.some(m => m.motionSynced && m.team === f.team && m.heroIdx === f.heroIdx)) continue;
      telegraph(ctx, f.x, f.y, f.radius, f.team !== view.team, 1 - u, false, f.charged, view);
      continue;
    }
    if (view.reduced || view.crowded) continue;
    // A close volley can hit in three frames. Its parting feathers
    // carry the release through the follow-through, without another shot.
    if (f.kind === 'volley' && Number.isFinite(f.angle)) {
      const beat = 1 - u;
      ctx.save();
      ctx.translate(f.x, f.y - 24 / GROUND_SCALE);
      ctx.rotate(f.angle);
      ctx.globalAlpha *= ease(beat * 10) * fade(u * 1.21);
      for (let side = -1; side <= 1; side += 2) {
        const y = side * (19 + 52 * ease(beat));
        brush(ctx, 71 - 35 * beat, y, 46, -30 * side, f.color);
        fleck(ctx, 41 - 30 * beat, y * .87, 8 * u, -side * 3, .73, '#fff6ce');
      }
      ctx.restore();
      continue;
    }
    if (f.kind !== 'wake' && f.kind !== 'dash') continue;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.angle || 0);
    const t = 1 - u;
    const rush = ease(t * 1.55);
    ctx.globalAlpha *= ease(10 * t) * fade(u) * .94;
    for (let side = -1; side <= 1; side += 2) {
      if (f.kind === 'wake') {
        const d = rush * f.distance, y = side * (12 + 38 * t);
        brush(ctx, d, y * .54, Math.min(96, d), -y, '#7bf6f6');
        fleck(ctx, d * .66, y, 10 * u, -y * .13, .61, '#efffff');
        fleck(ctx, d * .43, y * 1.22, 3.5, -side, 1.34, '#a3fbf4');
      } else {
        brush(ctx, 36 + 46 * rush, side * 19, 38 + 74 * rush, -side * 27, f.color);
        fleck(ctx, 38 - 48 * t, side * (24 + 29 * t), 11 * u, -4 * side, .47, '#ffebbd');
      }
    }
    ctx.restore();
  }
}

// Five hot tips follow the turn of the hips. The middle is transparent,
// so we see the animal's own five tails rather than a second set of limbs.
function sweepTails(ctx, cut, r, a, t, quiet) {
  for (let i = -2; i <= 2; i++) {
    const beat = t - (i + 2) * .043;
    if (beat <= 0) continue;
    const swing = ease(beat * 2.48);
    const d = r * (1 - .06 * Math.abs(i)) * (.62 + .38 * swing);
    const span = Math.min(83, d * .86) * (.37 + .63 * swing) * fade((1 - beat) * 1.8);
    ctx.save();
    ctx.rotate(a * (i * .34 + .31 - .62 * swing));
    ctx.translate(d, 0);
    ctx.rotate(-.34 - .8 * swing);
    ctx.globalAlpha *= ease(beat * 8);
    const tint = cut.empowered ? '#ff9c31' : '#ef582e';
    brush(ctx, 0, 0, span * 1.52, 61, tint);
    ctx.beginPath();
    ctx.moveTo(-span, -13);
    ctx.quadraticCurveTo(-span * .39, -29, 0, 0);
    ctx.bezierCurveTo(-span * .33, -6, -span * .55, 4, -span, -13);
    ctx.fillStyle = tint;
    ctx.fill();
    fleck(ctx, -9, -5, span * .3, 8, .42, '#fff0ab');
    if (!quiet) fleck(ctx, 2 + beat * 15, -15 * beat, 5, 5, .77, '#ffcf76');
    ctx.restore();
  }
}

function lash(ctx, cut, r, a, u, quiet) {
  ctx.translate(-14, 17);
  ctx.rotate(a * (.45 - u));
  spottedTail(ctx, r + 14, 36, -52, quiet, cut.empowered ? '#d394df' : '#9865b3');
}

// Keep the jaws attached to the muzzle. Only actual contact makes
// sparks at the target, so a miss won't draw teeth around a bystander.
function bite(ctx, cut, r, u) {
  const close = ease((1 - u) * 1.9);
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

function horns(ctx, cut, r, t) {
  for (let i = 0; i < 4; i++) {
    const angle = (i - 1.5) * (.29 + .2 * ease(t * 2));
    ctx.save();
    ctx.rotate(angle);
    brush(ctx, r, 0, r * .85, i > 1 ? 31 : -31, cut.color);
    ctx.beginPath();
    ctx.moveTo(24, 7);
    ctx.quadraticCurveTo(r * .62, -19, r, 4);
    ctx.quadraticCurveTo(r * .63, -6, 24, 7);
    ctx.fillStyle = '#e6ffff';
    ctx.fill();
    ctx.restore();
  }
}

function bash(ctx, r, t, quiet) {
  ctx.translate(r * .85, 0);
  const h = r * (.28 + .27 * t);
  ctx.beginPath();
  ctx.moveTo(-22, -h);
  ctx.bezierCurveTo(13, -h * .45, 15, h * .42, -19, h);
  ctx.quadraticCurveTo(4 - 13 * (1 - t), 0, -22, -h);
  ctx.fillStyle = '#fff3af';
  ctx.fill();
  if (quiet) return;
  for (let i = -1; i <= 1; i++) {
    const x = -27 + 35 * t - i * i * 9;
    brush(ctx, x, i * h * .63, r * .52, i === 1 ? -20 : 20, '#ffb63e');
    fleck(ctx, x + 5, i * h * .74, 10, i * 8, .71, '#fff3af');
  }
}

export function drawSlashArcs(ctx, cuts, view) {
  for (const cut of cuts) {
    if (cut.life <= 0 || !view.inView(cut.x, cut.y, cut.radius)) continue;
    const u = cut.life / cut.maxLife, t = 1 - u;
    const r = cut.radius * (.45 + .55 * ease(t * 2.8) - .12 * fade((t - .6) * 2.5));
    const a = .5 * cut.spread, quiet = view.reduced || view.crowded;
    ctx.save();
    clipSwing(ctx, cut, view);
    ctx.translate(cut.x, cut.y - SWING_LIFT);
    ctx.rotate(cut.angle);
    ctx.globalAlpha *= (.52 + .48 * ease(t * 6)) * fade(u * 1.47);
    if (cut.style === 'ghost') sweepTails(ctx, cut, r, a, t, quiet);
    else if (cut.style === 'coil') lash(ctx, cut, r, a, u, quiet);
    else if (cut.style === 'hunt') bite(ctx, cut, r, u);
    else if (cut.style === 'flood') horns(ctx, cut, r, t);
    else if (cut.style === 'pulse') {
      ctx.translate(r * .47, 0);
      halo(ctx, 6, 0, r * .62, r * .48, '#814dc3', .77);
      for (let side = -1; side <= 1; side += 2) {
        ctx.save();
        ctx.rotate(side * (.44 + .71 * t));
        brush(ctx, r * .51, 0, r * .55, side * 28, '#aa8fff');
        discharge(ctx, r * .51, side * 9, 4, quiet);
        ctx.restore();
      }
    } else if (cut.style === 'shield') bash(ctx, r, t, quiet);
    else {
      const n = cut.style === 'warden' ? 1 : 0;
      for (let i = -n; i <= n; i++) {
        const reach = r * (.92 - i * i * .07);
        ctx.save();
        ctx.translate(reach, i * 24 + 26 * (.42 - t));
        ctx.rotate(-.36 + t * .43);
        brush(ctx, 0, 0, reach * .88, 34, cut.color);
        if (!quiet) fleck(ctx, -6, -2, 14, 4, .38, '#ffe6a3');
        ctx.restore();
      }
    }
    ctx.restore();
  }
}

// A moving, short-lived packet reads in both directions. Its tail uses
// the tangent at the tip. No path is painted between the two actors.
function spirit(ctx, arc, t, view, support) {
  const { x1, y1, style, color } = arc;
  const dx = arc.x2 - x1, dy = arc.y2 - y1, span = Math.hypot(dx, dy);
  if (span < 2) return;
  const quiet = view.crowded || view.reduced;
  const u = Math.min(1, t / .88);
  const phase = .6 * u + .4 * fade(u);
  const lift = Math.min(view.reduced ? 12 : 56, span * .25);
  const curl = quiet || support ? 0 : (Math.sin(arc.seed || 1) >= 0 ? 1 : -1) * Math.min(32, span * .14);
  const offset = Math.sin(phase * Math.PI * 2) * curl / span;
  const slope = Math.cos(phase * Math.PI * 2) * Math.PI * 2 * curl / span;
  const x = x1 + phase * dx - dy * offset;
  const y = y1 + phase * dy + dx * offset - 4 * lift * phase * (1 - phase);
  ctx.save();
  ctx.globalAlpha *= ease(9 * t) * fade((1 - t) * 4) * (view.crowded ? .74 : 1);
  stand(ctx, x, y - 19 / GROUND_SCALE);
  ctx.rotate(Math.atan2((dy + dx * slope + (8 * phase - 4) * lift) * GROUND_SCALE, dx - dy * slope));
  const length = Math.min(quiet ? 36 : 91, span * phase, span * .35) * fade((1 - t) * 3);
  halo(ctx, 0, 0, quiet ? 17 : 32, quiet ? 14 : 26, color, .86);
  if (!view.reduced) brush(ctx, 0, 0, length, support ? 17 : -22, color);
  if (style === 'song') leaves(ctx, '#ffd75e');
  else if (style === 'feather') {
    ctx.scale(.59, .59);
    feather(ctx, color);
  } else if (style === 'lightning') {
    ctx.translate(-length * .7, 0);
    discharge(ctx, length * .7, -9, 3, quiet);
    fleck(ctx, length * .7, 0, 11, 1, .94, '#fffae1');
  } else {
    fleck(ctx, 0, 0, 16, 0, .93, color);
    fleck(ctx, 3, -1, 11, 1, .88, style === 'siphon' ? '#d4fff5' : '#fffade');
  }
  if (!quiet && length > 24) {
    fleck(ctx, -length * .47, 8 + 6 * u, 6, -3, .8, '#ffefb4');
    fleck(ctx, -length * .79, -9 - 6 * u, 3, 1, 1.5, color);
  }
  ctx.restore();
}

export function drawVfxArcs(ctx, arcs, view) {
  for (const arc of arcs) {
    if (arc.life <= 0 || arc.style === 'pebble' || isFieldCue(arc)) continue; // In depth order or on the ground.
    const t = 1 - arc.life / arc.maxLife;
    if (arc.style === 'hook' || arc.style === 'clawhook' ||
        arc.style === 'fork' || arc.style === 'spine') {
      paintStrike(ctx, arc, t, view);
      continue;
    }
    const support = arc.style === 'song' || arc.style === 'feather' || arc.style === 'blessing';
    if (support || !view.crowded) spirit(ctx, arc, t, view, support);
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
    const r = p.size * (.37 + .63 * u);
    ctx.globalAlpha = fade(u * 1.8) * .84;
    const y = p.y - (10 + Math.sin(u * Math.PI) * 24);
    if (p.shape === 'cross') {
      fleck(ctx, p.x, y, r, -r * .58, .96, p.color);
      fleck(ctx, p.x + r * .55, y + r * .35, .5, r * .6, 1.05, '#fffbda');
    } else {
      const dx = Math.cos(p.rot) * r, dy = Math.sin(p.rot) * r;
      fleck(ctx, p.x, y, dx * 1.8, dy * 1.8, p.shape === 'shard' ? .83 : .48, p.color);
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

// A volley can change both size and amount on the same frame. Reserve
// space for its sign and digits without a synchronous canvas measurement
// for every new number. Words (including named restores) still use real
// glyph metrics, as do map labels. Keep the same margin for the outline.
const signedAmount = /^[+-]\d+$/;
function popupHalfWidth(ctx, popup, size) {
  if (popup.channel && signedAmount.test(popup.text)) return size * (.46 + .36 * (popup.text.length - 1));
  return captionWidth(ctx, popup.text, size) / 2 + size * .16;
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
    const w = popupHalfWidth(ctx, p, font);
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
