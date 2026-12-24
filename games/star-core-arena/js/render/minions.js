import { ledByFang } from '../core/battle-guide.js';
import { MINION_STRIKE_SECONDS } from '../core/constants.js';
import { GROUND_SCALE } from '../core/valley.js';
import { teamPalette } from '../core/roster.js';
import { drawSmallFigure, drawSmallShadow } from './sprites.js';
import { INK, beam, disk, halo, polygon, stand } from './space.js';

function drawShot(ctx, unit, color, elapsed) {
  const { x, y, hitX, hitY } = unit;
  const dx = hitX - x, dy = hitY - y;
  if (!unit.ranged) {
    beam(ctx, x + dx * .33, y - 22 / GROUND_SCALE + dy * .33,
      hitX, hitY - 13 / GROUND_SCALE, color, 5, 1 - elapsed);
    return;
  }
  // The arrow follows a shallow arc. The flight phase comes from the host,
  // so a guest never sees a fixed laser, even when two shots overlap.
  const point = t => ({
    x: x + t * dx,
    y: y + t * dy - (24 - 8 * t + 26 * Math.sin(t * Math.PI)) / GROUND_SCALE,
  });
  const tip = point(Math.min(1, .1 + elapsed));
  const tail = point(Math.max(0, elapsed - .12));
  beam(ctx, tail.x, tail.y, tip.x, tip.y, color, 3.5, .96);
  halo(ctx, tip.x, tip.y, 11, 12, color, .9);
}

export function drawMinion(ctx, unit, view) {
  const { x, y, flash, ranged } = unit;
  const { color, dark, id } = teamPalette(unit.team, view.team);
  const led = ledByFang(unit, view.visible);
  const striking = flash > 0 && Number.isFinite(unit.hitX);
  const elapsed = striking ? 1 - flash / MINION_STRIKE_SECONDS : 0;
  const moving = !view.reduced && (unit.moving ?? unit.lastSpeed > 0);
  const step = moving ? (view.time * 11 + unit.serial * .35) % 4 : 0;
  const pose = striking && elapsed < .72 ? 5 : moving ? Math.floor(step) : 4;
  ctx.save();
  const turned = striking && (unit.hitX - x) * (id ? -1 : 1) < -12;
  const row = 4 + id * 2 + Number(ranged);
  drawSmallShadow(ctx, x, y, row, pose, turned);
  halo(ctx, x, y, 31, 24, '#0b2022', .73);
  if (led) {
    disk(ctx, x, y, 28, '#ffbf2e40', '#ffdc63', 3.5);
    polygon(ctx, [x - 9, y + 28, x, y + 21, x + 9, y + 28, x, y + 38], '#fff5ae', '#92591a');
  }
  stand(ctx, x, y, Math.abs(Math.sin(step * Math.PI / 2)) * 2);
  if (turned) ctx.scale(-1, 1);
  if (!drawSmallFigure(ctx, row, pose)) {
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
  if (striking) drawShot(ctx, unit, led ? '#ffe484' : color, elapsed);
}
