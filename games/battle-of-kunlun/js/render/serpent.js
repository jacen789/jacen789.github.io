import { HERO_KITS } from '../core/skill-data.js';
import { ease, fleck } from './pigment.js';
import { dangerEdge, disk, enemyColor, exposedArcs, halo, polygon, stand } from './space.js';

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
  ctx.lineWidth = 2;
  ctx.stroke();
  if (!quiet) {
    ctx.beginPath();
    ctx.moveTo(-32, 5);
    ctx.bezierCurveTo(29, -11 * lift, -41, -40 * lift, u, v - 4);
    ctx.bezierCurveTo(-35, -35 * lift, 32, -6 * lift, -32, 5);
    ctx.fillStyle = '#a6da69';
    ctx.fill();
    fleck(ctx, -11, -13 * lift, -2, 4, 1.2, '#153c36');
    halo(ctx, u, v, 31, 22, '#bfe377', .48);
  }
  ctx.translate(u, v);
  ctx.rotate(.43 * reach - .15 * lift);
  const gape = 5 + 12 * Math.sin(Math.PI * reach);
  ctx.beginPath();
  ctx.moveTo(-12, 2);
  ctx.quadraticCurveTo(-4, 9 + gape, 20, 8 + gape);
  ctx.quadraticCurveTo(6, 19 + gape, -12, 9);
  ctx.fillStyle = '#22453a';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-19, -6);
  ctx.bezierCurveTo(-7, -7, 4, -19, 15, -6);
  ctx.quadraticCurveTo(26, 3, 24, 7);
  ctx.quadraticCurveTo(12, 4, -11, 9);
  ctx.quadraticCurveTo(-3, 0, -19, -6);
  ctx.fillStyle = '#75c856';
  ctx.fill();
  ctx.strokeStyle = '#c7ff9f';
  ctx.lineWidth = 1.85;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(8, 6);
  ctx.lineTo(18, 6);
  ctx.quadraticCurveTo(17, 19, 6, 24);
  ctx.quadraticCurveTo(12, 13, 8, 6);
  ctx.fillStyle = '#fff7c1';
  ctx.fill();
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
  const rise = ease(t * 1.68);
  const lunge = view.reduced ? (open ? 0 : 1) : Math.max(0, (t - .51) / .49) ** 2;
  const strength = open ? .63 + .37 * rise : z.life / z.maxLife;
  ctx.globalAlpha *= strength;
  ctx.save();
  ctx.scale(side, 1);
  halo(ctx, -21, 2, 54, 23, '#174333', .72);
  fleck(ctx, -22, 2, 39, -6, .32, '#77ca66');
  if (open) polygon(ctx, [-9, 9, 1, 1, 14, 9, 1, 6],
    hostile ? '#ffe0a7' : '#edff9d', hostile ? enemyColor(view, '#aa392f') : '#385131', 2.2);
  ctx.restore();
  if (!rise) return;
  const size = (.45 + .55 * rise) * (view.crowded ? .56 : .77);
  serpent(ctx, -43 * size * side, 2, side, size, lunge, view.crowded, rise);
}
