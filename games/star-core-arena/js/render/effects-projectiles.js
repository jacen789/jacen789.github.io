// Delayed attacks mark a footprint on the ground. Fired shots carry their
// own shadow, so their flight reads independently of the terrain texture.
import { GROUND_SCALE, projectileHeight } from '../core/valley.js';
import { INK, beam, disk, halo, polygon, stand } from './space.js';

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

// Shadows belong to the ground pass. A volley must never paint a row of
// dark spots across the pilot, even when it is coming down from behind.
export function drawArrowShadows(ctx, arrows, view) {
  for (const a of arrows) {
    if (!view.inView(a.x, a.y, 120)) continue;
    const z = projectileHeight(a), fire = a.style === 'fireball';
    if (!view.crowded || fire) halo(ctx, a.x, a.y, 14, 11, INK, .39);
    halo(ctx, a.x + .46 * z, a.y + .43 * z, fire ? 22 : 15, fire ? 15 : 8, INK, .51);
  }
}

// Give a scale a bright leading edge and a single team-coloured notch.
// Its tip stays centred on the projectile even in a dense fan.
function flyingScale(ctx, hostile, outline, compact) {
  const r = compact ? .8 : 1;
  ctx.scale(r, r);
  polygon(ctx, [-25, -7, 2, -2, 2, 2, -25, 7, -15, 0], outline, hostile ? '#982f24' : '#186477', 1.2);
  ctx.beginPath();
  ctx.moveTo(-13, 0);
  ctx.quadraticCurveTo(-5, -12, 11, -5);
  ctx.quadraticCurveTo(17, 0, 11, 5);
  ctx.quadraticCurveTo(-5, 12, -13, 0);
  ctx.fillStyle = '#73b627';
  ctx.fill();
  ctx.strokeStyle = '#ffffcd';
  ctx.lineWidth = 1.7;
  ctx.stroke();
  polygon(ctx, [-8, 0, 4, -5, 12, -2, 2, 0], '#e7ff90');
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
    const scute = style === 'scute', claw = style === 'claw';
    const tilt = a.angle ?? Math.atan2(a.dirY, a.dirX);
    const height = projectileHeight(a);
    ctx.save();
    stand(ctx, a.x, a.y, height);
    ctx.rotate(Math.atan2(Math.sin(tilt) * GROUND_SCALE, Math.cos(tilt)));
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (style === 'arrow') {
      flyingScale(ctx, hostile, outline, view.crowded || view.reduced);
      ctx.restore();
      continue;
    }
    if (view.crowded && !heavy && !fire && !scute) ctx.scale(.88, .88);
    const trail = fire ? 68 : claw ? 60 : scute ? 48 : heavy ? 41 : 29;
    polygon(ctx, [-trail, 0, -4, -5, 6, 0, -4, 5], outline);
    if (hostile) polygon(ctx, [-12, -5, -23, -10, -16, 0, -23, 10, -12, 5], '#ff8b61', '#83242a', 1);
    if (fire || scute || heavy) halo(ctx, -3, 0, 32, 19, outline, .9);
    if (fire) {
      ctx.rotate(-Math.PI / 2);
      for (let i = -1; i <= 1; i++) {
        flame(ctx, i * 6, -3, 51 - 18 * Math.abs(i), view.time + i, i ? '#ff6829' : '#ffab21');
      }
      disk(ctx, 0, 0, 10, '#fff292', '#ff9037', 2);
    } else if (scute) {
      polygon(ctx, [-35, -2, -12, -7, -5, -14, 12, -8, 17, 0, 9, 10, -6, 13, -12, 6], '#d88727', '#fff8bb', 2);
      polygon(ctx, [-9, 0, -3, -9, 10, -5, 12, 1, 4, 7, -5, 6], '#ffcf60', '#fff7cd');
      polygon(ctx, [-6, -2, 4, -7, 8, -3], '#fff');
    } else if (claw) {
      // One broad cutting edge, with a taper back towards the tail.
      ctx.beginPath();
      ctx.moveTo(-40, -7);
      ctx.quadraticCurveTo(-2, -15, 20, 2);
      ctx.quadraticCurveTo(4, 2, -18, 8);
      ctx.quadraticCurveTo(-9, 0, -40, -7);
      ctx.fillStyle = '#eb5036';
      ctx.fill();
      ctx.strokeStyle = '#ffedc2';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      polygon(ctx, [-25, -6, -8, -7, 10, -1, -3, -3], '#fffdf5');
    } else if (style === 'aa_orb' || style === 'aa_bolt') {
      disk(ctx, 2, 0, heavy ? 8 : 5.7, main, '#fff8d5', 1.8);
      disk(ctx, 4, -1, 2.5, '#fff');
    } else if (style === 'javelin') {
      polygon(ctx, [-32, 0, -11, -9, -8, -5, -7, -10, 19, 0, -12, 9], '#ffc852', '#fff5c8', 1.6);
      polygon(ctx, [-46, 0, -13, -2, 14, 0, -13, 2], '#fff');
    } else {
      polygon(ctx, [-22, -2, -4, -2, -8, -7, 10, 0, -8, 7, -4, 2, -22, 2],
        main, '#fff8dd', 1.6);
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
