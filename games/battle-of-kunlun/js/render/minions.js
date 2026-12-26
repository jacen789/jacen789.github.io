import { MINION_STRIKE_SECONDS } from '../core/constants.js';
import { ledByFang } from '../core/battle-guide.js';
import { minionMotion } from '../core/field-motion.js';
import { GROUND_SCALE } from '../core/valley.js';
import { teamPalette } from '../core/roster.js';
import { drawSmallFigure, drawSmallShadow, smallFrame } from './sprites.js';
import { INK, disk, halo, polygon, stand } from './space.js';

// Paint the leading edge after the bodies. A hero in front of the
// soldier should not hide the blade that just made contact.
export function drawBlade(ctx, unit, view) {
  const { x, y, hitX, hitY } = unit;
  if (!Number.isFinite(hitX) || !Number.isFinite(hitY)) return;
  const elapsed = 1 - unit.flash / MINION_STRIKE_SECONDS;
  const color = ledByFang(unit, view.visible) ? '#ffe484' : teamPalette(unit.team, view.team).color;
  const dx = hitX - x, dy = hitY - y;
  const r = 18 + elapsed * 7;
  ctx.save();
  ctx.translate(x + dx * .59, y + dy * .59 - 18 / GROUND_SCALE);
  ctx.rotate(Math.atan2(dy, dx) + (view.reduced ? 0 : elapsed - .36));
  ctx.globalAlpha *= (view.crowded ? .74 : 1) * Math.max(0, 1 - elapsed);
  ctx.beginPath();
  ctx.arc(0, 0, r, -1.06, 1.06);
  ctx.quadraticCurveTo(r * .35, 0, r * Math.cos(-1.06), r * Math.sin(-1.06));
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#fff5cf';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();
}

export function drawMinion(ctx, unit, view) {
  const { x, y, ranged } = unit;
  const { color, dark, id } = teamPalette(unit.team, view.team);
  const led = ledByFang(unit, view.visible);
  const { angle, pose } = minionMotion(unit, view);
  const frame = smallFrame(2 + id * 2 + Number(ranged), angle, pose);
  ctx.save();
  drawSmallShadow(ctx, x, y, frame);
  halo(ctx, x, y, 31, 24, '#0b2022', .73);
  if (led) {
    disk(ctx, x, y, 28, '#ffbf2e40', '#ffdc63', 3.5);
    polygon(ctx, [x - 9, y + 28, x, y + 21, x + 9, y + 28, x, y + 38], '#fff5ae', '#92591a');
  }
  stand(ctx, x, y);
  if (!drawSmallFigure(ctx, frame)) {
    polygon(ctx, [-15, -5, 0, -40, 15, -5], dark, color);
  }
  if (unit.hp < unit.maxHp) {
    const top = ranged ? -61 : -70;
    ctx.fillStyle = INK;
    ctx.fillRect(-17, top, 34, 6);
    ctx.fillStyle = color;
    ctx.fillRect(-16, top + 1, Math.max(1, 32 * unit.hp / unit.maxHp), 4);
  }
  ctx.restore();
}
