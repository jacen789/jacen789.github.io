import { GROUND_SCALE, viewSign } from '../core/valley.js';
import { ENEMY, INK, SELF, TAU, beam, disk, exposedArcs, gem, polygon } from './space.js';

export function arrow(ctx, start, end, color, width = 7, dryReach = null) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const d = Math.hypot(dx, dy);
  if (d < 10) return;
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(Math.atan2(dy, dx));
  const extra = dryReach != null;
  const tip = Math.min(d * .6, 20, extra ? Math.max(8, d - dryReach) : Infinity);
  const tail = Math.min(26, d * .29);
  beam(ctx, tail, 0, d - tip * .5, 0, INK, width + 3, .8);
  beam(ctx, tail, 0, d - tip * .5, 0, color, width, 1);
  if (extra) {
    beam(ctx, tail, 0, dryReach, 0, SELF, width, 1);
    beam(ctx, dryReach, -9, dryReach, 9, INK, 6, 1);
    beam(ctx, dryReach, -8, dryReach, 8, SELF, 3, 1);
  }
  polygon(ctx, [d - tip, -.56 * tip, d, 0, d - tip, .56 * tip, d - tip * .74, 0], color, INK, 1.8);
  ctx.restore();
}

export function outline(ctx, center, radius, color, supporting) {
  if (supporting) ctx.setLineDash([10, 11]);
  disk(ctx, center.x, center.y, radius, supporting ? null : '#ffdc5712', '#102c37a6', supporting ? 3.8 : 5.4);
  disk(ctx, center.x, center.y, radius, null, color, supporting ? 2.2 : 3.4);
  ctx.setLineDash([]);
}

export function outlineEchoes(ctx, points, radius, color = '#eed7ff') {
  ctx.beginPath();
  for (const p of points) {
    ctx.moveTo(p.x + radius, p.y);
    ctx.arc(p.x, p.y, radius, 0, TAU);
  }
  ctx.fillStyle = color + '20';
  ctx.fill();
  ctx.beginPath();
  points.forEach((point, i) => {
    for (const [start, end] of exposedArcs(points, i, radius)) {
      ctx.moveTo(point.x + radius * Math.cos(start), point.y + radius * Math.sin(start));
      ctx.arc(point.x, point.y, radius, start, end);
    }
  });
  ctx.lineWidth = 6;
  ctx.strokeStyle = INK + 'bf';
  ctx.stroke();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = color;
  ctx.stroke();
  for (const point of points) gem(ctx, point.x, point.y, 7, 11, color, INK);
}

export function landingMarker(ctx, end, team, danger) {
  if (!danger) {
    disk(ctx, end.x, end.y, 24, '#08203268', SELF, 2.5);
    gem(ctx, end.x, end.y, 8, 14, SELF, INK);
    return;
  }
  ctx.save();
  ctx.translate(end.x, end.y);
  const sign = viewSign(team);
  ctx.scale(sign, sign / GROUND_SCALE);
  polygon(ctx, [0, -23, 22, 15, -22, 15], '#671e24', '#fff2be', 2.6);
  polygon(ctx, [0, -18, 18, 13, -18, 13], '#ce3426', ENEMY, 2);
  ctx.fillStyle = '#fffde8';
  ctx.fillRect(-2.5, -8, 5, 11);
  disk(ctx, 0, 8, 2.7, '#fffde8');
  ctx.restore();
}

export function landingDanger(world, pilot, end) {
  // Mark entry into range, not a guaranteed hit. A minion may still tank.
  const inReach = s => s.team !== pilot.team && !s.destroyed &&
    Math.hypot(end.x - s.x, end.y - s.y) <= (s.attackRange ?? s.r);
  return Boolean(world.structures?.some(inReach) || world.fountains?.some(inReach));
}

export function markPushes(ctx, pushes, amount, pilot) {
  const strength = Math.abs(amount);
  for (const { target, dest } of pushes) {
    const extra = dest.wet && Math.hypot(dest.x - target.x, dest.y - target.y) > strength + 2;
    const crush = dest.wall && pilot?.role === 'warrior';
    const color = crush ? '#ffbc69' : extra ? '#5efff8' : SELF;
    disk(ctx, target.x, target.y, 28, null, color, 3);
    arrow(ctx, target, dest, color, 8, extra ? strength : null);
    if (crush) {
      ctx.save();
      ctx.translate(dest.x, dest.y);
      ctx.rotate(dest.angle);
      polygon(ctx, [0, -7, 7, -17, 7, -5, 16, 0, 7, 5, 7, 17, 0, 7, -5, 0], color, INK, 2);
      ctx.restore();
    }
  }
}
