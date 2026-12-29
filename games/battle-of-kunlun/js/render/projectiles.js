// Delayed attacks mark a footprint on the ground. Fired shots carry their
// own shadow, so their flight reads independently of the terrain texture.
import { STONE_SOURCE, SKILL_CONFIG } from '../core/constants.js';
import { GROUND_SCALE, RISE_SCALE, projectileHeight } from '../core/valley.js';
import { swoopProgress } from '../core/skill-targeting.js';
import { ridgeCover } from './terrain-cover.js';
import { INK, disk, enemyColor, halo, polygon, stand, strokeDanger } from './space.js';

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

// A low, incoming shot must be readable through a roof or reeds before
// contact. It still stops at a solid ridge. Work in team coordinates so a
// mirrored guest needs only the position and angle broadcast by the host.
function incoming(a, view) {
  const pilot = view.local;
  if (a.ownerTeam == null || a.ownerTeam === view.team || !pilot || pilot.dead) return false;
  const x = pilot.x - a.x, y = pilot.y - a.y;
  const angle = a.angle ?? Math.atan2(a.dirY, a.dirX);
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const ahead = x * dx + y * dy;
  return ahead >= -24 && ahead < 360 && Math.abs(x * dy - y * dx) < 70 + .25 * ahead;
}

// The ground takes the shadow. The same sample goes into the depth
// queue once, using the height sent by the host when spectating.
export function stageShots(ctx, arrows, view, bodies) {
  for (const a of arrows) {
    if (!view.inView(a.x, a.y, 120)) continue;
    const z = projectileHeight(a), fire = a.style === 'fireball';
    const reach = fire ? 70 : 52;
    const cover = a.wallPierce ? null : ridgeCover(a.x, a.y, view, reach, reach);
    if (!view.crowded || fire) halo(ctx, a.x, a.y, 14, 11, INK, .39);
    halo(ctx, a.x + .46 * z, a.y + .43 * z, fire ? 22 : 15, fire ? 15 : 8, INK, .51);
    const depth = a.wallPierce || incoming(a, view) ? Infinity : a.y + z * GROUND_SCALE / RISE_SCALE;
    bodies.push({ depth, body: a, draw: drawShot, motion: z, cover });
  }
}

// A short team-coloured wake and the two pale facets read at phone
// scale. One independent stone, with the real height from the host.
function drawStone(ctx, outline, height, quiet) {
  if (!quiet) {
    polygon(ctx, [-38,0, -8,-5, -4,5], outline + 'd0');
    halo(ctx, -4, 0, 14, 12, outline, .56);
  }
  ctx.rotate(height * .042);
  ctx.scale(1.21, 1.21);
  polygon(ctx, [-10,-3, -5,-9, 5,-8, 11,0, 5,8, -5,8], INK, INK, 5.7);
  polygon(ctx, [-10,-3, -5,-9, 5,-8, 11,0, 5,8, -5,8], '#283142', outline, 2.8);
  polygon(ctx, [-8,-3, -5,-8, 5,-7, 8,-1, 0,3], '#879f9d');
  polygon(ctx, [-6,-4, -4,-8, 4,-7, -1,-3], '#fffad6');
  polygon(ctx, [0,3, 8,-1, 4,6, -4,7], '#5e7580');
}

// Give a scale a bright leading edge and a single team-coloured notch.
// Its tip stays centred on the projectile even in a dense fan.
function flyingScale(ctx, hostile, outline, compact, view) {
  const r = compact ? .8 : 1;
  ctx.scale(r, r);
  polygon(ctx, [-25, -7, 2, -2, 2, 2, -25, 7, -15, 0], outline, hostile ? enemyColor(view, '#982f24') : '#186477', 1.2);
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
function hookedFeather(ctx, color, skimming) {
  ctx.save();
  if (skimming) ctx.scale(1.45, 1.45);
  polygon(ctx, [-24, -7, -9, -8, -13, -4, -2, -6, 12, -1, 17, 6, 6, 2,
    -5, 6, -1, 3, -12, 4], '#294158', color, 1.9);
  polygon(ctx, [-20, -5, -6, 0, 11, 0, 0, 2, -10, 1], '#effcfc');
  polygon(ctx, [8, -3, 16, 0, 18, 7, 11, 3, 13, 2], '#eea242', '#fff1bd');
  ctx.restore();
}

function drawBasic(ctx, skill, color, heavy) {
  const rim = '#fff9df';
  if (!heavy) ctx.scale(.77, .77);
  if (skill === 'stone') {
    polygon(ctx, [-9, -4, -3, -9, 6, -7, 11, 0, 4, 8, -6, 6], '#765849', rim, 1.8);
    polygon(ctx, [-6, -3, 0, -7, 7, -4, 1, 0, -5, 1], color);
  } else if (skill === 'sniper') {
    hookedFeather(ctx, color, false);
  } else if (skill === 'quill') {
    polygon(ctx, [-22, 0, -5, -5, 17, 0, -5, 5], color, rim, 1.6);
    polygon(ctx, [-6, 0, -17, -8, -22, -5, -16, 0, -22, 5, -17, 8], '#50323a', rim);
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
    polygon(ctx, [-span * t, 0, -2, -4, 6, 0, -2, 4], f.ownerTeam === view.team ? '#76edff' : enemyColor(view, '#ff4c38'));
    ctx.scale(.55 + .45 * t, .55 + .45 * t);
    drawBasic(ctx, f.aaHero, f.ownerTeam === view.team ? f.color : enemyColor(view, f.color), f.empowered);
    ctx.restore();
  }
}

export function drawShot(ctx, a, view, height = projectileHeight(a)) {
  const hostile = a.ownerTeam !== view.team;
  const outline = hostile ? enemyColor(view, '#ff4c38') : '#76edff';
  const marked = hostile && view.highContrast;
  const style = a.style;
  const main = marked ? outline : a.color || outline;
  const heavy = a.empowered || style === 'aa_heavy';
  const fire = style === 'fireball';
  const scute = style === 'scute', claw = style === 'claw';
  const tilt = a.angle ?? Math.atan2(a.dirY, a.dirX);
  ctx.save();
  stand(ctx, a.x, a.y, height);
  ctx.rotate(Math.atan2(Math.sin(tilt) * GROUND_SCALE, Math.cos(tilt)));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (marked) {
    // Two short fletchings read at a glance even behind a white crest.
    ctx.beginPath();
    for (const x of [-36, -26]) {
      ctx.moveTo(x, -10);
      ctx.lineTo(x + 7, 0);
      ctx.lineTo(x, 10);
    }
    strokeDanger(ctx, view);
  }
  if (a.ownerIdx === STONE_SOURCE || style === 'arrow') {
    if (a.ownerIdx === STONE_SOURCE) drawStone(ctx, a.empowered && !marked ? '#ffe484' : outline, height, view.crowded || view.reduced);
    else flyingScale(ctx, hostile, outline, view.crowded || view.reduced, view);
    ctx.restore();
    return;
  }
  if (view.crowded && !heavy && !fire && !scute) ctx.scale(.88, .88);
  const trail = fire ? 68 : claw ? 60 : scute ? 48 : heavy ? 41 : 29;
  polygon(ctx, [-trail, 0, -4, -5, 6, 0, -4, 5], outline);
  if (hostile) polygon(ctx, [-12, -5, -23, -10, -16, 0, -23, 10, -12, 5], enemyColor(view, '#ff8b61'), marked ? INK : '#83242a', 1);
  if (fire || scute || heavy) halo(ctx, -3, 0, 32, 19, outline, .9);
  if (fire) {
    ctx.rotate(-Math.PI / 2);
    for (let i = -1; i <= 1; i++) {
      flame(ctx, i * 6, -3, 51 - 18 * Math.abs(i), view.time + i, i ? (marked ? outline : '#ff6829') : '#ffab21');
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
    ctx.fillStyle = marked ? outline : '#eb5036';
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
    hookedFeather(ctx, outline, true);
  } else {
    polygon(ctx, [-22, -2, -4, -2, -8, -7, 10, 0, -8, 7, -4, 2, -22, 2],
      main, '#fff8dd', 1.6);
  }
  ctx.restore();
}

// Pairs of short gouges outline the *actual* wing width without painting
// over the ground in between. Reuse the same tracks when aiming by hand.
export function swoopTracks(ctx, start, end, width, color, locked = true, offset = 0) {
  const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy);
  if (length - offset < 24) return;
  const gap = length / Math.max(1, Math.round(length / 90));
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.lineCap = 'round';
  ctx.globalAlpha *= locked ? .94 : .65;
  ctx.beginPath();
  for (let x = length - 12; x > Math.max(12, offset + 8); x -= gap) {
    for (const side of [-1, 1]) {
      const y = width * side;
      ctx.moveTo(x - 15, y + side * 3);
      ctx.quadraticCurveTo(x - 2, y, x + 4, y - side * 5);
      if (!locked) continue;
      ctx.moveTo(x - 7, y + side * 7);
      ctx.quadraticCurveTo(x + 1, y + side * 5, x + 6, y);
    }
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = locked ? 5 : 4;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = locked ? 3 : 2;
  ctx.stroke();
  ctx.restore();
}

function drawHuntingShadow(ctx, color, span, quiet) {
  // Wings fold on the downstroke. The talons are at the leading edge.
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(1, side);
    if (!quiet) {
      ctx.beginPath();
      ctx.moveTo(-8, 16);
      ctx.quadraticCurveTo(-42, 41 * span, -90, 25 * span);
      ctx.quadraticCurveTo(-37, 35 * span, -8, 16);
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.save();
    ctx.scale(1, span);
    polygon(ctx, [-11, 3, -6, 21, -12, 38, -31, 54, -25, 38, -42, 49,
      -33, 30, -46, 37, -37, 21, -46, 24, -35, 10, -27, 4], '#182439', color, 2.3);
    polygon(ctx, [-22, 8, -10, 19, -17, 36, -24, 42, -22, 28, -30, 36, -27, 20, -34, 24, -30, 14], '#557990');
    polygon(ctx, [-14, 6, -8, 21, -14, 33, -15, 19, -24, 10], '#e4f9f6');
    ctx.restore();
    polygon(ctx, [-13, 6, 1, 10, 7, 7, 3, 14, -5, 15, -19, 9], '#e7883d', '#ffe494', 1.6);
    ctx.restore();
  }
  polygon(ctx, [-18, 0, -54, -13, -52, -5, -60, 0, -52, 5, -54, 13], '#213043', color, 1.8);
  polygon(ctx, [3, 0, -6, -7, -19, -11, -34, -7, -44, 0, -34, 7, -19, 11, -6, 7], '#20364b', '#eef4de', 1.8);
  polygon(ctx, [7, 0, 2, -5, -11, -7, -17, -4, -12, 0, -17, 4, -11, 7, 2, 5], '#f7bd4e', '#fff2c2');
  polygon(ctx, [-1, 0, -26, -4, -17, 0, -26, 4], '#ffffea');
}

export function drawSwoops(ctx, attacks, view) {
  for (const attack of attacks) {
    const { x1, x2, y1, y2, width } = attack;
    const dx = x2 - x1, dy = y2 - y1, length = Math.hypot(dx, dy);
    if (length < 2) continue;
    const hostile = attack.ownerTeam !== view.team;
    const progress = swoopProgress(attack);
    const color = hostile ? enemyColor(view, '#ff7556') : '#7eecff';
    const locked = attack.fired || attack.windup <= SKILL_CONFIG.sniperLockTail;
    swoopTracks(ctx, { x: x1, y: y1 }, { x: x2, y: y2 }, width, color, locked, progress * length + (attack.fired ? 26 : 0));
    if (!attack.fired) continue;
    const x = x1 + dx * progress, y = y1 + dy * progress;
    if (!view.inView(x, y, 120)) continue;
    const quiet = view.crowded || view.reduced;
    const span = quiet ? .93 : .95 + .18 * Math.sin(progress * 10);
    const size = Math.min(1.38, Math.max(1.12, width / 17));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy, dx));
    halo(ctx, -18, 1, 38 * size, 13, INK, .7);
    halo(ctx, -24, 1, 13, span * 48 * size, INK, .44);
    ctx.restore();
    ctx.save();
    stand(ctx, x, y, quiet ? 9 : 21 - 17 * progress);
    ctx.rotate(Math.atan2(dy * GROUND_SCALE, dx));
    ctx.lineJoin = 'round';
    ctx.scale(size, size);
    drawHuntingShadow(ctx, color, span, quiet);
    ctx.restore();
  }
}
