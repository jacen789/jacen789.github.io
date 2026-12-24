// Delayed attacks mark a footprint on the ground. Fired shots carry their
// own shadow, so their flight reads independently of the terrain texture.
import { GROUND_SCALE } from '../core/valley.js';
import { INK, beam, disk, halo, polygon, stand, telegraph } from './space.js';

export function drawBlazeZones(ctx, zones, view) {
  for (const z of zones) {
    if (!view.inView(z.x, z.y, z.r + 48)) continue;
    const team = z.ownerTeam ?? view.world.getOwnerTeam(z.owner);
    const enemy = team !== view.team;
    const t = 1 - (z.fuse ?? z.life ?? 0) / (z.maxFuse || z.maxLife || 1.2);
    const r = z.r || 96;
    telegraph(ctx, z.x, z.y, r, enemy, t);
    ctx.save();
    stand(ctx, z.x, z.y);
    halo(ctx, 0, -13, 23, 33, enemy ? '#fb4a26' : '#5daffa', .91);
    flame(ctx, 0, 0, 25 + 20 * t, view.time + z.x, enemy ? '#f85426' : '#269cd2');
    ctx.restore();
  }
}

export function flame(ctx, x, y, height, phase, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(height, height);
  const tilt = Math.sin(phase * 9) * .18;
  ctx.beginPath();
  ctx.moveTo(0, .06);
  ctx.bezierCurveTo(-.45, -.06, -.22, -.56, -.08, -.68);
  ctx.quadraticCurveTo(-.16, -.4, -.04, -.41);
  ctx.quadraticCurveTo(.03, -.52, tilt, -1);
  ctx.bezierCurveTo(.15, -.78, .5, -.22, 0, .06);
  ctx.fillStyle = color;
  ctx.fill();
  polygon(ctx, [-.13, -.12, .03, -.61, .11, -.23, 0, 0], '#ffefab');
  ctx.restore();
}

export function drawBarrageArrows(ctx, arrows, view) {
  for (const a of arrows) {
    if (!view.inView(a.x, a.y, 120)) continue;
    const hostile = a.ownerTeam !== view.team;
    const outline = hostile ? '#ff4c38' : '#76edff';
    const style = a.style;
    const main = a.color || outline;
    const heavy = a.empowered || style === 'aa_heavy';
    const fire = style === 'fireball';
    const ice = style === 'ice';
    const tilt = a.angle ?? Math.atan2(a.dirY, a.dirX);
    const u = Math.min(1, (a.dist || 0) / Math.max(1, a.maxRange || 500));
    const height = 21 + (a.wallPierce ? 38 : 12) * Math.sin(u * Math.PI);
    ctx.save();
    halo(ctx, a.x, a.y, 17, 13, INK, .53);
    stand(ctx, a.x, a.y, height);
    ctx.rotate(Math.atan2(Math.sin(tilt) * GROUND_SCALE, Math.cos(tilt)));
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const trail = fire ? 68 : ice ? 48 : heavy ? 41 : 29;
    polygon(ctx, [-trail, 0, -4, -5, 6, 0, -4, 5], outline);
    if (hostile) polygon(ctx, [-12, -5, -23, -10, -16, 0, -23, 10, -12, 5], '#ff8b61', '#83242a', 1);
    if (fire || ice || heavy) halo(ctx, -3, 0, 32, 19, outline, .9);
    if (fire) {
      ctx.rotate(-Math.PI / 2);
      for (let i = -1; i <= 1; i++) {
        flame(ctx, i * 6, -3, 51 - 18 * Math.abs(i), view.time + i, i ? '#ff6829' : '#ffab21');
      }
      disk(ctx, 0, 0, 10, '#fff292', '#ff9037', 2);
    } else if (ice) {
      polygon(ctx, [-24, 0, -5, -8, 17, 0, -5, 8], '#71dffb', '#dcffff', 1.8);
      polygon(ctx, [-19, 0, -5, -6, 16, 0], '#fff');
      polygon(ctx, [-22, 0, -6, 0, -5, 6], '#2382e4');
    } else if (style === 'aa_orb' || style === 'aa_bolt') {
      disk(ctx, 2, 0, heavy ? 8 : 5.7, main, '#fff8d5', 1.8);
      disk(ctx, 4, -1, 2.5, '#fff');
    } else if (style === 'arrow') {
      // Flying fish scatter scales. Retain the team-coloured tail so
      // hostile volleys read even against pale river water.
      polygon(ctx, [-29, -11, -9, -7, 1, 0, -9, 7, -29, 11, -16, 0], outline, '#faffee', 1);
      polygon(ctx, [-17, 0, 0, -10, 9, -7, 14, 0, 9, 7, 0, 10], main, '#ffffcd', 1.7);
      polygon(ctx, [-12, 0, 1, -8, 9, 0], '#fffc9d');
    } else if (style === 'javelin') {
      polygon(ctx, [-32, 0, -11, -9, -8, -5, -7, -10, 19, 0, -12, 9], '#ffc852', '#fff5c8', 1.6);
      polygon(ctx, [-46, 0, -13, -2, 14, 0, -13, 2], '#fff');
    } else {
      polygon(ctx, [-22, -2, -4, -2, -8, -7, 10, 0, -8, 7, -4, 2, -22, 2],
        style === 'poison' ? '#86f686' : main, '#fff8dd', 1.6);
    }
    ctx.restore();
  }
}

export function drawSniperBeams(ctx, beams, view) {
  for (const shot of beams) {
    const { x1, x2, y1, y2 } = shot;
    const enemy = shot.ownerTeam !== view.team;
    const color = enemy ? '#ff4a38' : '#63e5ff';
    const waiting = !shot.fired && shot.windup > 0;
    const progress = waiting ? 1 - shot.windup / (shot.maxWindup || .45) : 1;
    const lift = 22 / GROUND_SCALE;
    ctx.save();
    if (waiting) {
      ctx.setLineDash([12, 9]);
      ctx.lineDashOffset = -view.time * 60;
      beam(ctx, x1, y1, x2, y2, color, 4.2, .89);
      ctx.setLineDash([]);
      const px = x1 + (x2 - x1) * progress;
      const py = y1 + (y2 - y1) * progress;
      beam(ctx, x1, y1, px, py, color, 7, .7);
      disk(ctx, x2, y2, 13 + 24 * (1 - progress), null, color, 3);
      halo(ctx, x1, y1 - lift, 31, 38, color, progress);
    } else {
      const ratio = Math.min(1, shot.life / (shot.maxLife || .25));
      beam(ctx, x1, y1 - lift, x2, y2 - lift, color, 12 + ratio * 14, ratio * .45);
      beam(ctx, x1, y1 - lift, x2, y2 - lift, '#fff297', 2 + 7 * ratio, ratio);
      halo(ctx, x2, y2 - lift, 37, 55, '#ffd063', ratio);
    }
    ctx.restore();
  }
}
