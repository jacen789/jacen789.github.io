import { HERO_KITS } from '../core/skill-data.js';
import { dangerEdge, disk, enemyColor, exposedArcs, polygon, stand } from './space.js';

// Root and fang move independently. The neck uncoils between them
// even when the next head takes a shorter path behind a ridge.
export function serpent(ctx, x, y, side, scale, reach, quiet, lift = 1) {
  ctx.save();
  stand(ctx, x, y);
  ctx.scale(side * scale, scale);
  const u = 17 + 22 * reach;
  const v = -54 * lift + reach * 29;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-43, 6);
  ctx.bezierCurveTo(31, -15 * lift, -53, -43 * lift, u, v - 6);
  ctx.lineTo(u, v + 8);
  ctx.bezierCurveTo(-26, -42 * lift, 37, -6 * lift, -43, 6);
  ctx.fillStyle = '#29865f';
  ctx.fill();
  ctx.strokeStyle = '#123e33';
  ctx.lineWidth = 3;
  ctx.stroke();
  if (!quiet) {
    ctx.beginPath();
    ctx.moveTo(-32, 5);
    ctx.bezierCurveTo(29, -11 * lift, -41, -40 * lift, u, v - 4);
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = '#a6da69';
    ctx.stroke();
  }
  ctx.translate(u, v);
  ctx.rotate(.43 * reach - .15 * lift);
  polygon(ctx, [-9, 4, 7, 11, 18, 14, 10, 17, -13, 8], '#22453a');
  polygon(ctx, [-18, -5, 4, -12, 18, -3, 25, 7, 9, 6, -11, 9, -3, 2],
    '#75c856', '#c7ff9f', 2.5);
  polygon(ctx, [8, 6, 19, 6, 14, 16, 7, 24, 10, 14], '#fff7c1', '#584b24', 1.4);
  if (!quiet) {
    polygon(ctx, [-1, -7, 12, -3, 5, 2], '#173930');
    disk(ctx, 5, -3, 1.95, '#ffff9b');
    polygon(ctx, [-23, -5, -9, 4, -22, 2], '#dcffa1');
  }
  ctx.restore();
}

// Only footprint, countdown and remaining time travel to a guest.
// Signal the whole danger immediately, then raise each row in turn.
export function fangs(ctx, z, hostile, view, jaws) {
  const t = Math.max(0, 1 - z.delay / HERO_KITS.venom[2].windup);
  const open = z.delay > 0;
  if (open && hostile) {
    // A single soft tint per footprint. Drawing nine bright rims
    // would put apparent edges straight across safe retreat paths.
    const heat = ctx.createRadialGradient(0, 0, 0, 0, 0, z.radius);
    heat.addColorStop(0, t > .68 ? enemyColor(view, '#ff621e') + '58' : enemyColor(view, '#ff5632') + '2c');
    heat.addColorStop(.77, enemyColor(view, '#ec3719') + '22');
    heat.addColorStop(1, enemyColor(view, '#ec3719') + '00');
    ctx.fillStyle = heat;
    ctx.fillRect(-z.radius, -z.radius, z.radius * 2, z.radius * 2);
    for (const [a, b] of exposedArcs(jaws, jaws.indexOf(z))) {
      dangerEdge(ctx, view, 0, 0, z.radius, a, b);
    }
  }
  const side = Math.sin(Math.round(z.x) * .017 + Math.round(z.y) * .023) < 0 ? 1 : -1;
  const rise = Math.min(1, t * 2.1);
  const lunge = view.reduced ? (open ? 0 : 1) : Math.max(0, (t - .51) / .49) ** 2;
  const strength = open ? .63 + .37 * rise : z.life / z.maxLife;
  ctx.globalAlpha *= strength;
  ctx.save();
  ctx.scale(side, 1);
  polygon(ctx, [-61, 9, -22, -5, 36, 4, -17, 10], '#1028208c');
  polygon(ctx, [-56, 3, -25, -10, -4, -4, -32, -2], '#338454', '#b7e876', 2);
  if (open) polygon(ctx, [-9, 9, 1, 1, 14, 9, 1, 6],
    hostile ? '#ffe0a7' : '#edff9d', hostile ? enemyColor(view, '#aa392f') : '#385131', 2.2);
  ctx.restore();
  if (!rise) return;
  const size = (.45 + .55 * rise) * (view.crowded ? .56 : .77);
  serpent(ctx, -43 * size * side, 2, side, size, lunge, view.crowded, rise);
}
