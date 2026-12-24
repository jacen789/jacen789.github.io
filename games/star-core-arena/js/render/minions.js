import { drawProp } from './sprites.js';
import { teamPalette } from '../core/roster.js';
import { INK, beam, halo, polygon, stand } from './space.js';
import { GROUND_SCALE } from '../core/valley.js';

// Stone guards march behind their shields. The archers carry short bows.
export function drawMinion(ctx, unit, view) {
  const { x, y, flash, ranged } = unit;
  const { color, dark: tint, id } = teamPalette(unit.team, view.team);
  const step = flash ? 0 : Math.sin(view.time * 12.6 + (unit.serial || 0) * 2.13);
  if (flash > 0 && Number.isFinite(unit.hitX)) {
    beam(ctx, x, y - 26 / GROUND_SCALE, unit.hitX, unit.hitY - 14 / GROUND_SCALE,
      color, ranged ? 3.8 : 6, Math.min(1, flash * 6));
  }
  ctx.save();
  halo(ctx, x, y, 26, 19, '#0b2022', .83);
  stand(ctx, x, y, 1 + Math.abs(step) * 2);
  const frame = (ranged ? 2 : 0) + (step > 0 ? 1 : 0);
  if (!drawProp(ctx, 6 + id, 1.08, frame)) {
    polygon(ctx, [-11, -4, 0, -33, 11, -4], tint, color);
  }
  polygon(ctx, [-7, 1, 0, 4, 7, 1, 0, 8], color, INK, 1.3);
  ctx.restore();
  if (unit.hp < unit.maxHp) {
    ctx.fillStyle = INK;
    ctx.fillRect(x - 16, y - 75, 32, 7);
    ctx.fillStyle = color;
    ctx.fillRect(x - 15, y - 74, Math.max(0, 30 * unit.hp / unit.maxHp), 5);
  }
}
