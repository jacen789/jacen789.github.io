// Delayed attacks mark a footprint on the ground. Fired shots carry their
// own shadow, so their flight reads independently of the terrain texture.
import { ARCHER_SOURCE, SKILL_CONFIG } from '../core/constants.js';
import { GROUND_SCALE, projectileHeight } from '../core/valley.js';
import { INK, TAU, disk, gem, halo, polygon, stand } from './space.js';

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

// The projectile's origin is the iron tip. Its shaft and wake trail
// the collision point, even when the defender moves into its path.
function drawShaft(ctx, outline, compact) {
  if (!compact) {
    polygon(ctx, [-63, 0, -12, -4, -12, 4], outline + '8c');
    halo(ctx, -5, 0, 14, 10, outline, .78);
  }
  polygon(ctx, [-34, -1.8, -5, -1.8, -5, 1.8, -34, 1.8], '#693621', '#ffe4ab', 1);
  for (const side of [-1, 1]) {
    polygon(ctx, [-27, 0, -40, 6 * side, -34, 0], outline, '#fff3be', 1);
  }
  polygon(ctx, [-12, -5, 0, 0, -12, 5, -10, 0], '#fff8df', INK, 1.6);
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

// Small silhouettes sit inside the common team trail. No extra particles
// or ground rings for a basic attack. A third shot has the larger tip.
function drawBasic(ctx, skill, color, heavy) {
  const rim = '#fff9df';
  if (!heavy) ctx.scale(.77, .77);
  if (skill === 'stone') {
    polygon(ctx, [-9, -4, -3, -9, 6, -7, 11, 0, 4, 8, -6, 6], '#765849', rim, 1.8);
    polygon(ctx, [-6, -3, 0, -7, 7, -4, 1, 0, -5, 1], color);
  } else if (skill === 'quill' || skill === 'sniper') {
    polygon(ctx, [-22, 0, -5, -5, 17, 0, -5, 5], color, rim, 1.6);
    polygon(ctx, [-6, 0, -17, -8, -22, -5, -16, 0, -22, 5, -17, 8], skill === 'quill' ? '#50323a' : color, rim);
  } else if (skill === 'barrage') {
    polygon(ctx, [-17, -9, 0, -8, 11, 0, 0, 8, -17, 9, -10, 0], color, rim, 1.8);
    polygon(ctx, [-16, -1, 7, 0, -16, 1], rim);
  } else if (skill === 'venom' || skill === 'drought') {
    // Paired fangs close in front. Twin bodies join at the head instead.
    for (const side of [-1, 1]) {
      const wing = skill === 'venom' ? side : -side;
      polygon(ctx, [-20, 10 * wing, -2, side, 12, 0, -3, 8 * side],
        color, rim, 1.6);
    }
    if (skill === 'drought') disk(ctx, 5, 0, 6, '#ffb234', rim, 1.5);
  } else if (skill === 'coil' || skill === 'ghost' || skill === 'hunt') {
    polygon(ctx, [-24, -2, 1, -8, 14, -3, 2, 4, -17, 7, -6, 1], color, rim, 1.7);
    if (skill === 'hunt') polygon(ctx, [-12, 10, 9, 3, 13, 6, -3, 11], rim);
  } else {
    if (skill === 'longevity' || skill === 'dance' || skill === 'frenzy') {
      const span = skill === 'dance' ? 13 : 10;
      polygon(ctx, [-21, -span, 1, -7, 8, 0, 1, 7, -21, span, -6, 0], color, rim, 1.5);
    }
    disk(ctx, 2, 0, 8, color, rim, 1.8);
    disk(ctx, 4, -2, 2.7, '#fff');
  }
}

export function drawShotContacts(ctx, flares, view) {
  for (const f of flares) {
    if (f.kind !== 'contact' || !view.inView(f.x, f.y, 160)) continue;
    // The corresponding snapshot can still be in the interpolation buffer.
    if (view.world.barrageArrows.some(a => a.aaHeroIdx === f.aaHeroIdx && a.ownerTeam === f.ownerTeam)) continue;
    const t = f.life / f.maxLife;
    const dx = Math.cos(f.angle), dy = Math.sin(f.angle) * GROUND_SCALE;
    const span = Math.max(20, Math.hypot(dx, dy) * f.distance);
    ctx.save();
    stand(ctx, f.x, f.y, 29);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.globalAlpha = Math.min(1, t * 1.4);
    polygon(ctx, [-span * t, 0, -2, -4, 6, 0, -2, 4], f.ownerTeam === view.team ? '#76edff' : '#ff4c38');
    ctx.scale(.55 + .45 * t, .55 + .45 * t);
    drawBasic(ctx, f.aaHero, f.color, f.empowered);
    ctx.restore();
  }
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
      if (a.ownerIdx === ARCHER_SOURCE) drawShaft(ctx, a.empowered ? '#ffe484' : outline, view.crowded || view.reduced);
      else flyingScale(ctx, hostile, outline, view.crowded || view.reduced);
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
    } else if (a.aaHero) {
      drawBasic(ctx, a.aaHero, main, heavy);
    } else if (style === 'aa_orb' || style === 'aa_bolt') {
      disk(ctx, 2, 0, heavy ? 8 : 5.7, main, '#fff8d5', 1.8);
      disk(ctx, 4, -1, 2.5, '#fff');
    } else if (style === 'javelin') {
      // Carved Kunlun raptor pinion spear: swept tail fletching, bronze shaft, gilded leaf tip.
      for (const side of [-1, 1]) {
        polygon(ctx, [-33, side * 2, -25, side * 10, -14, side * 3], main, '#fff2c4', 1.1);
      }
      polygon(ctx, [-27, -2.2, 6, -1.6, 6, 1.6, -27, 2.2], '#7c4a21', '#ffe8a3', 1);
      polygon(ctx, [-5, 0, 2, -8.5, 21, 0, 2, 8.5], '#ffd15c', '#fff9dc', 1.6);
      polygon(ctx, [-1, 0, 5, -3.5, 16, 0, 5, 3.5], '#fffdf0');
    } else {
      polygon(ctx, [-22, -2, -4, -2, -8, -7, 10, 0, -8, 7, -4, 2, -22, 2],
        main, '#fff8dd', 1.6);
    }
    ctx.restore();
  }
}

function drawPlumedGreatArrow(ctx, x, scale, plumeColor, enemy) {
  ctx.save();
  ctx.translate(x, 0);
  ctx.scale(scale, scale);
  const fletchFill = enemy ? '#e04f38' : '#3ec7e8';
  const shaftFill = enemy ? '#5e241b' : '#4f3820';
  for (const side of [-1, 1]) {
    polygon(ctx, [-58, side * 2, -46, side * 14, -24, side * 10, -30, side * 2], fletchFill, '#fff2c6', 1.3);
    polygon(ctx, [-42, side * 2, -33, side * 9, -18, side * 6, -22, side * 1.8], '#f6b94d');
  }
  polygon(ctx, [-48, -2.4, 4, -1.8, 4, 1.8, -48, 2.4], shaftFill, '#ffe6a3', 1.1);
  polygon(ctx, [-8, 0, 1, -11, 24, 0, 1, 11], plumeColor, '#fff9de', 1.7);
  polygon(ctx, [-2, 0, 5, -4.6, 18, 0, 5, 4.6], '#fffef2');
  ctx.restore();
}

export function drawSniperBeams(ctx, beams, view) {
  for (const shot of beams) {
    const { x1, x2, y1, y2 } = shot;
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 2) continue;
    const ang = Math.atan2(dy, dx);
    const enemy = shot.ownerTeam !== view.team;
    const color = enemy ? '#ff5a43' : '#63e5ff';
    const gold = enemy ? '#ffb36b' : '#ffd86b';
    const waiting = !shot.fired && shot.windup > 0;
    const progress = waiting ? 1 - shot.windup / (shot.maxWindup || SKILL_CONFIG.sniperWindup) : 1;
    const lift = 22 / GROUND_SCALE;
    const halfW = shot.width || SKILL_CONFIG.sniperWidth || 16;
    const quiet = Boolean(view.crowded || view.reduced);

    ctx.save();
    if (waiting) {
      const locked = shot.windup <= SKILL_CONFIG.sniperLockTail;
      // Grounded wind-corridor telegraph: soft corridor band + feathered wind chevrons.
      ctx.save();
      ctx.translate(x1, y1);
      ctx.rotate(ang);
      ctx.fillStyle = color;
      ctx.globalAlpha *= locked ? (enemy ? .20 : .13) : (enemy ? .11 : .08);
      ctx.fillRect(0, -halfW, len, halfW * 2);

      ctx.globalAlpha = (locked ? .82 : .56);
      ctx.strokeStyle = color;
      ctx.lineWidth = locked ? 2.2 : 1.6;
      ctx.setLineDash(locked ? [] : [14, 12]);
      ctx.lineDashOffset = -(view.time || 0) * 58;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, side * halfW * .86);
        ctx.lineTo(len, side * halfW * .86);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Sweeping wind-plume chevrons advancing along the corridor
      const step = quiet ? 160 : 112;
      const reach = Math.max(48, len * progress);
      const drift = ((view.time || 0) * 140) % step;
      for (let d = drift; d < reach - 20; d += step) {
        const w = halfW * .66;
        polygon(ctx, [d - 12, -w, d + 6, 0, d - 12, w, d - 4, 0], gold, INK + '66', 1);
      }
      ctx.restore();

      // Tightening raptor-talon target seal at end of wind corridor
      ctx.save();
      ctx.translate(x2, y2);
      const sealR = 14 + 22 * (1 - progress);
      disk(ctx, 0, 0, sealR, null, color, locked ? 2.8 : 2.1);
      ctx.rotate((view.time || 0) * 1.6);
      for (let i = 0; i < 3; i++) {
        ctx.rotate(TAU / 3);
        polygon(ctx, [sealR + 5, -5, sealR + 5, 5, sealR - 7, 0], gold, INK, 1.2);
      }
      ctx.restore();

      // Gathered bow-wind halo & nocked golden arrow at caster
      halo(ctx, x1, y1 - lift, 30, 34, gold, .45 + .45 * progress);
      ctx.save();
      ctx.translate(x1, y1 - lift);
      ctx.rotate(ang);
      ctx.globalAlpha *= .55 + .45 * progress;
      drawPlumedGreatArrow(ctx, 12 + 10 * progress, .76, gold, enemy);
      ctx.restore();
    } else {
      // Fired: streaking golden-plumed great arrow parting curved wind-silk ribbons + drifting feathers.
      const ratio = Math.max(0, Math.min(1, shot.life / (shot.maxLife || .26)));
      const elapsed = 1 - ratio;
      const headX = len * Math.min(1, .42 + elapsed * 2.1);
      const tailX = Math.max(0, headX - Math.min(len * .78, 290));

      ctx.save();
      ctx.translate(x1, y1 - lift);
      ctx.rotate(ang);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Parted wind-silk slipstream curves (bowed airflow, never a straight neon laser cylinder)
      for (const side of [-1, 1]) {
        const bow = side * (halfW * (.62 + .75 * elapsed));
        ctx.beginPath();
        ctx.moveTo(Math.max(0, tailX - 36), side * 2);
        ctx.quadraticCurveTo((tailX + headX) * .5, bow, headX, side * 1.5);
        ctx.strokeStyle = color;
        ctx.globalAlpha = ratio * .68;
        ctx.lineWidth = 3.2 * ratio + 1.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(tailX, side * 1.2);
        ctx.quadraticCurveTo(tailX + (headX - tailX) * .62, bow * .52, headX + 6, 0);
        ctx.strokeStyle = '#fff5c8';
        ctx.globalAlpha = ratio * .82;
        ctx.lineWidth = 1.6 * ratio + .7;
        ctx.stroke();
      }

      // Tapered golden-sun banner wake immediately behind the great arrow
      ctx.globalAlpha = Math.min(1, ratio * 1.25);
      polygon(ctx, [
        tailX, 0,
        headX - 24, -4.5 * ratio - 1.5,
        headX + 8, 0,
        headX - 24, 4.5 * ratio + 1.5,
      ], gold);

      // Drifting raptor feathers in the arrow's wake
      if (!quiet) {
        const feathers = 4;
        for (let k = 1; k <= feathers; k++) {
          const fx = len * (k / (feathers + 1));
          if (fx > headX) continue;
          const side = k % 2 ? 1 : -1;
          const fy = side * (6 + elapsed * 18 + k * 2);
          ctx.save();
          ctx.translate(fx, fy);
          ctx.rotate(side * (.35 + elapsed * 1.1));
          ctx.globalAlpha = ratio * .85;
          polygon(ctx, [-11, 0, -2, -4.2, 10, 0, -2, 4.2], k % 2 ? gold : color, '#fff6d1', 1);
          ctx.restore();
        }
      }

      // Leading golden-plumed great arrow
      ctx.globalAlpha = Math.min(1, ratio * 1.45);
      drawPlumedGreatArrow(ctx, headX, 1.05, '#ffd45e', enemy);
      ctx.restore();

      // Sun-burst seal flare at terminus
      halo(ctx, x2, y2 - lift, 36, 48, '#ffd063', ratio * .9);
      ctx.save();
      ctx.translate(x2, y2 - lift);
      ctx.globalAlpha *= ratio;
      gem(ctx, 0, 0, 9 + 6 * elapsed, 14 + 8 * elapsed, gold, '#fffbe0');
      ctx.restore();
    }
    ctx.restore();
  }
}
