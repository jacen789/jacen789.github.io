import { MINION_STRIKE_SECONDS } from '../core/constants.js';
import { ledByFang } from '../core/battle-guide.js';
import { minionMotion } from '../core/field-motion.js';
import { GROUND_SCALE } from '../core/valley.js';
import { clipContact } from './terrain-cover.js';
import { teamPalette } from '../core/roster.js';
import { drawSmallFigure, drawSmallShadow, smallFrame } from './sprites.js';
import { INK, disk, halo, polygon, stand } from './space.js';

// The leading scutes meet the target at shoulder height. This brief
// contact stays legible if the defender is painted in front of the ram.
export function drawShellImpact(ctx, unit, view) {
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
  const frame = smallFrame(2 + id * 2 + Number(ranged), angle, pose);
  ctx.save();
  drawSmallShadow(ctx, x, y, frame);
  halo(ctx, x, y, 31, 24, '#0b2022', .73);
  if (led) {
    disk(ctx, x, y, 28, '#ffbf2e40', '#ffdc63', 3.5);
    polygon(ctx, [x - 9, y + 28, x, y + 21, x + 9, y + 28, x, y + 38], '#fff5ae', '#92591a');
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
    if (ranged) {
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
    const top = ranged ? -59 : -45;
    ctx.fillStyle = INK;
    ctx.fillRect(-17, top, 34, 6);
    ctx.fillStyle = color;
    ctx.fillRect(-16, top + 1, Math.max(1, 32 * unit.hp / unit.maxHp), 4);
  }
  ctx.restore();
}
