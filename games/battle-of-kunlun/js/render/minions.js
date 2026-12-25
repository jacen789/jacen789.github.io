import { ledByFang } from '../core/battle-guide.js';
import { MINION_STRIKE_SECONDS } from '../core/constants.js';
import { GROUND_SCALE } from '../core/valley.js';
import { teamPalette } from '../core/roster.js';
import { drawSmallFigure, drawSmallShadow } from './sprites.js';
import { INK, disk, halo, polygon, stand } from './space.js';

function drawShot(ctx, unit, color, elapsed) {
  const { x, y, hitX, hitY } = unit;
  const dx = hitX - x, dy = hitY - y;
  if (!unit.ranged) {
    // Curved bronze saber crescent slash in front of the shield soldier
    const mx = x + dx * .56;
    const my = y + dy * .56 - 18 / GROUND_SCALE;
    const r = 16 + 7 * elapsed;
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.globalAlpha *= Math.max(0, 1 - elapsed);
    ctx.beginPath();
    ctx.arc(0, 0, r, -.84, .84);
    ctx.quadraticCurveTo(r * .42, 0, r * Math.cos(-.84), r * Math.sin(-.84));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#fff5cf';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
    return;
  }
  // The arrow follows a shallow arc with shaft, iron head, and tail fletching.
  const point = t => ({
    x: x + t * dx,
    y: y + t * dy - (24 - 8 * t + 26 * Math.sin(t * Math.PI)) / GROUND_SCALE,
  });
  const tHead = Math.min(1, .14 + elapsed);
  const tTail = Math.max(0, elapsed - .09);
  const tWake = Math.max(0, elapsed - .24);
  const tip = point(tHead);
  const tail = point(tTail);
  const wake = point(tWake);
  const mid = point((tWake + tHead) * .5);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(wake.x, wake.y);
  ctx.quadraticCurveTo(mid.x, mid.y, tip.x, tip.y);
  ctx.strokeStyle = color + 'aa';
  ctx.lineWidth = 1.7;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.translate(tip.x, tip.y);
  ctx.rotate(Math.atan2(tip.y - tail.y, tip.x - tail.x));
  halo(ctx, -3, 0, 12, 9, color, .65);
  for (const side of [-1, 1]) {
    polygon(ctx, [-19, side * .8, -14, side * 4.6, -10, side * 1], color, '#fff5cc', .9);
  }
  polygon(ctx, [-18, -1.2, -1, -1, -1, 1, -18, 1.2], '#52341e');
  polygon(ctx, [-3, -3.8, 6.5, 0, -3, 3.8, -1, 0], '#fff4c8', INK, 1.1);
  ctx.restore();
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
