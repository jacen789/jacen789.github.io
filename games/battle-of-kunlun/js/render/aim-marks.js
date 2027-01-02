import { GROUND_SCALE, viewSign } from '../core/valley.js';
import { enemyColor, INK, GUIDE, TAU, disk, exposedArcs, gem, markEdge, polygon, warnGround } from './space.js';

// Long guides breathe between marks. Only small contact ticks are
// solid. Keep the clipped endpoint and dash spacing independent of zoom.
const DASH = [17, 15];
export function guideStroke(ctx, x1, y1, x2, y2, color, width, opacity, dash = DASH) {
  ctx.save();
  ctx.globalAlpha *= opacity;
  const d = Math.hypot(x2 - x1, y2 - y1);
  if (d > 52) ctx.setLineDash(dash);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = '#102236ba';
  ctx.lineWidth = width + 3;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.restore();
}

export function arrow(ctx, start, end, color, width = 7, dryReach = null, dash = DASH) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const d = Math.hypot(dx, dy);
  if (d < 10) return;
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(Math.atan2(dy, dx));
  const extra = dryReach != null;
  const tip = Math.min(d * .6, 20, extra ? Math.max(8, d - dryReach) : Infinity);
  const tail = Math.min(26, d * .29);
  const weight = Math.min(6, width * .76);
  if (extra) {
    guideStroke(ctx, tail, 0, dryReach, 0, GUIDE, weight, 1);
    guideStroke(ctx, dryReach, -9, dryReach, 9, GUIDE, 3, 1);
  }
  guideStroke(ctx, extra ? dryReach : tail, 0, d - tip * .5, 0, color, weight, 1, dash);
  polygon(ctx, [d - tip, -.56 * tip, d, 0, d - tip, .56 * tip, d - tip * .74, 0], color, INK, 1.8);
  ctx.restore();
}

export function outline(ctx, center, radius, color, supporting) {
  if (!supporting) warnGround(ctx, center.x, center.y, radius, false, 0);
  markEdge(ctx, center.x, center.y, radius, 0, TAU, color, false, supporting);
}

export function outlineEchoes(ctx, points, radius, color = '#eed7ff') {
  points.forEach((point, i) => {
    warnGround(ctx, point.x, point.y, radius, false, 0);
    for (const [start, end] of exposedArcs(points, i, radius)) {
      markEdge(ctx, point.x, point.y, radius, start, end, color);
    }
  });
  for (const point of points) gem(ctx, point.x, point.y, 7, 11, color, INK);
}

export function landingMarker(ctx, end, team, danger, view) {
  if (!danger) {
    markEdge(ctx, end.x, end.y, 24, 0, TAU, GUIDE);
    gem(ctx, end.x, end.y, 8, 14, GUIDE, INK);
    return;
  }
  ctx.save();
  ctx.translate(end.x, end.y);
  const sign = viewSign(team);
  ctx.scale(sign, sign / GROUND_SCALE);
  polygon(ctx, [0, -23, 22, 15, -22, 15], view?.highContrast ? INK : '#671e24', '#fff2be', 2.6);
  polygon(ctx, [0, -18, 18, 13, -18, 13], enemyColor(view, '#ce3426'), enemyColor(view), 2);
  ctx.fillStyle = view?.highContrast ? INK : '#fffde8';
  ctx.fillRect(-2.5, -8, 5, 11);
  disk(ctx, 0, 8, 2.7, ctx.fillStyle);
  ctx.restore();
}

export function landingDanger(world, pilot, end) {
  // Mark entry into range, not a guaranteed hit. A minion may still tank.
  const inReach = s => s.team !== pilot.team && !s.destroyed &&
    Math.hypot(end.x - s.x, end.y - s.y) <= (s.attackRange ?? s.r);
  return Boolean(world.structures?.some(inReach) || world.fountains?.some(inReach));
}

// Two bent leaf tips on the existing arrow, using the same forecast
// as the collision sweep. Wall and breach warnings take precedence.
function splitLeaves(ctx, end) {
  if (!end.tramples || end.wall) return;
  ctx.save();
  ctx.translate(end.x, end.y);
  ctx.rotate(end.angle);
  for (let i = 0; i < 2; i++) {
    polygon(ctx, [2, 4, 14, 8, 19, 20, 5, 15], '#c6ed85', INK, 2);
    ctx.scale(1, -1);
  }
  ctx.restore();
}

export function markPushes(ctx, pushes, amount, pilot) {
  const strength = Math.abs(amount);
  for (const { target, dest } of pushes) {
    const extra = (dest.wet || dest.soil > 0) && Math.hypot(dest.x - target.x, dest.y - target.y) > strength + 2;
    const crush = dest.wall;
    const color = crush ? '#ffbc69' : Math.abs(dest.soil) > .2 ? '#f7d595' : extra ? '#5efff8' : GUIDE;
    markEdge(ctx, target.x, target.y, 28, 0, TAU, GUIDE);
    arrow(ctx, target, dest, color, 8, extra ? strength : null);
    splitLeaves(ctx, dest);
    if (dest.transfer) {
      const next = dest.transfer;
      arrow(ctx, dest.blocker, next, next.wall ? '#ffbc69' : '#ffe0a3', 5, null);
      splitLeaves(ctx, next);
    }
    const seam = dest.breach || dest.transfer?.breach;
    if (seam) {
      // Continue the existing preview just across the lip that would open.
      const hit = dest.breach ? dest : dest.transfer;
      arrow(ctx, hit, seam, '#9bffeb', 5);
    }
    if (crush) {
      ctx.save();
      ctx.translate(dest.x, dest.y);
      ctx.rotate(dest.angle);
      polygon(ctx, [0, -7, 7, -17, 7, -5, 16, 0, 7, 5, 7, 17, 0, 7, -5, 0], color, INK, 2);
      ctx.restore();
    }
  }
}
