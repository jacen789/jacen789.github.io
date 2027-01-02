import { MINION_STRIKE_SECONDS } from '../core/constants.js';
import { FISH_WAKE, isWingfish } from '../core/lanes.js';
import { ledByFang } from '../core/battle-guide.js';
import { minionMotion } from '../core/field-motion.js';
import { GROUND_SCALE } from '../core/valley.js';
import { clipContact } from './terrain-cover.js';
import { teamPalette } from '../core/roster.js';
import { drawSmallFigure, drawSmallShadow, smallFrame } from './sprites.js';
import { INK, disk, halo, polygon, stand } from './space.js';

// Look for the actual, visible wake. A dry strike (or a later one)
// merely cuts air. The server need not transmit a separate splash cue.
function freshWake(view, unit) {
  const zones = view.world?.zones;
  if (!zones?.length) return false;
  const x = (unit.x + unit.hitX) / 2, y = (unit.y + unit.hitY) / 2;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    // The reel quantizes strike bearings. At melee reach the midpoint
    // can shift up to five units, well inside a single fish's footprint.
    if (z.artId === FISH_WAKE.id && z.maxLife - z.life <= MINION_STRIKE_SECONDS &&
        (x - z.x) ** 2 + (y - z.y) ** 2 <= 36) return true;
  }
  return false;
}

function wingbeat(ctx, t, quiet, angle, color, wet) {
  const lift = wet && !quiet ? 16 * Math.sin(Math.PI * t) : 0;
  // The spray rises vertically in the valley even for a turning fish.
  const dx = Math.sin(angle) * lift, dy = Math.cos(angle) * lift;
  for (let side = -1; side <= 1; side += 2) {
    const w = side * (quiet ? 15 : 9 + 19 * t);
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.bezierCurveTo(0, w * .31, -3, w * .82, 13, w);
    ctx.quadraticCurveTo(3, w * .94, -3, w * .93);
    ctx.quadraticCurveTo(-8, w * .55, -11, 0);
    ctx.fillStyle = wet ? '#84e5eb' : color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-3, w * .93);
    ctx.quadraticCurveTo(11, w * .76, 18, w * .45);
    ctx.quadraticCurveTo(12, w, -3, w * .93);
    ctx.fillStyle = '#edfffa';
    ctx.fill();
    if (wet && !quiet) disk(ctx, 10 + 12 * t - dx, w - dy, 2.3, '#c8ffff');
  }
}

// The leading scutes meet the target at shoulder height. This brief
// contact stays legible if the defender is painted in front of the ram.
export function drawMinionImpact(ctx, unit, view) {
  const { x, y, hitX, hitY } = unit;
  if (!Number.isFinite(hitX) || !Number.isFinite(hitY)) return;
  const t = 1 - unit.flash / MINION_STRIKE_SECONDS;
  const color = ledByFang(unit, view.visible) ? '#ffe484' : teamPalette(unit.team, view.team, view.highContrast).color;
  const dx = hitX - x, dy = hitY - y;
  const d = Math.min(39, Math.hypot(dx, dy) * .62);
  const angle = Math.atan2(dy, dx);
  const advance = d + (view.reduced ? 0 : 5 * t);
  const px = x + Math.cos(angle) * advance, py = y + Math.sin(angle) * advance;
  ctx.save();
  clipContact(ctx, view, px, py, 40, 32, 58);
  ctx.translate(px, py - 14 / GROUND_SCALE);
  ctx.rotate(angle);
  ctx.globalAlpha *= (view.crowded ? .74 : 1) * Math.max(0, 1 - t * t);
  if (isWingfish(unit)) {
    wingbeat(ctx, t, view.crowded || view.reduced, angle, color, freshWake(view, unit));
    ctx.restore();
    return;
  }
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.scale(1, s);
    ctx.beginPath();
    ctx.moveTo(-9, 15);
    ctx.quadraticCurveTo(0, 10, 3, 0);
    ctx.lineTo(8, 0);
    ctx.lineTo(3, 10);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#fff2cb';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    if (!view.crowded && !view.reduced) {
      ctx.translate(7 + 7 * t, 6 + 10 * t);
      polygon(ctx, [-3, 1, 0,-3, 8, 6], '#ffe3a0');
    }
    ctx.restore();
  }
  ctx.restore();
}

export function drawMinionShadow(ctx, unit, view) {
  const { x, y, ranged } = unit;
  const { color, dark, id } = teamPalette(unit.team, view.team, view.highContrast);
  const led = !view.clean && ledByFang(unit, view.visible);
  const { angle, pose, recoil } = minionMotion(unit, view);
  const frame = smallFrame(isWingfish(unit) ? 10 + id : 2 + id * 2 + Number(ranged), angle, pose);
  ctx.save();
  drawSmallShadow(ctx, x, y, frame);
  halo(ctx, x, y, 31, 24, '#0b2022', .73);
  if (led) {
    // A single small tooth keeps the charge legible even in a double wave.
    polygon(ctx, [x - 10, y + 20, x + 9, y + 20, x + 7, y + 31, x - 8, y + 41, x - 3, y + 29], '#fff6cc', '#683b27', 2.7);
    polygon(ctx, [x - 10, y + 20, x + 9, y + 20, x + 9, y + 25, x - 8, y + 26], '#ffc969');
  }
  ctx.restore();
  return { frame, angle, recoil, color, dark };
}

export function drawMinion(ctx, unit, view, motion = drawMinionShadow(ctx, unit, view)) {
  const { x, y, ranged } = unit;
  const { frame, angle, recoil, color, dark } = motion;
  ctx.save();
  stand(ctx, x, y);
  ctx.save();
  if (recoil > 0) {
    ctx.translate(-4 * recoil * Math.cos(angle), -4 * recoil * Math.sin(angle) * GROUND_SCALE);
    ctx.scale(1 + .066 * recoil, 1 - .15 * recoil);
  }
  if (!drawSmallFigure(ctx, frame)) {
    if (isWingfish(unit)) {
      polygon(ctx, [-26, -24, -8, -38, 5, -26, 22, -17, -3, -10], '#fcf1c7', dark);
      disk(ctx, 1, -24, 14, color, dark, 3);
      disk(ctx, 10, -27, 3, '#f9fbef');
    } else if (ranged) {
      disk(ctx, -6, -38, 9, '#a9bcbc', '#374860', 2);
      disk(ctx, 1, -19, 14, color, dark, 3);
      disk(ctx, 10, -25, 8, '#eab45e');
    } else {
      disk(ctx, 19 * Math.cos(angle), 15 * Math.sin(angle) - 8, 9, '#ea4023');
      disk(ctx, 0, -8, 19, color, '#f8f6e6', 4);
    }
  }
  ctx.restore();
  if ((!view.clean || view.director) && unit.hp < unit.maxHp) {
    const top = ranged ? -59 : isWingfish(unit) ? -54 : -45;
    ctx.fillStyle = INK;
    ctx.fillRect(-17, top, 34, 6);
    ctx.fillStyle = color;
    ctx.fillRect(-16, top + 1, Math.max(1, 32 * unit.hp / unit.maxHp), 4);
  }
  ctx.restore();
}
