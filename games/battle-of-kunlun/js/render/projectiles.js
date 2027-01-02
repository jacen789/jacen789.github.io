// Delayed attacks mark a footprint on the ground. Fired shots carry their
// own shadow, so their flight reads independently of the terrain texture.
import { STONE_SOURCE, SKILL_CONFIG } from '../core/constants.js';
import { GROUND_SCALE, RISE_SCALE, projectileHeight } from '../core/valley.js';
import { swoopProgress } from '../core/skill-targeting.js';
import { brush, ease, fade, fleck } from './pigment.js';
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
  ctx.beginPath();
  ctx.moveTo(-.16, -.09);
  ctx.quadraticCurveTo(-.15, -.24, tilt * .53, -.63);
  ctx.bezierCurveTo(tilt * .14, -.25, .23, -.18, .02, 0);
  ctx.quadraticCurveTo(-.11, -.02, -.16, -.09);
  ctx.fillStyle = '#ffefab';
  ctx.fill();
  fleck(ctx, tilt - .16, -.76, tilt * .24, -.12, .56, '#ffce6b');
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

// A river stone like the one in the thrower's hand. The mineral seam
// catches light at the turn, with the army colour on the trailing face.
const pebble = [-12,-2, -6,-9, 1,-10, 10,-6, 13,1, 9,7, 0,10, -9,6];
const glint = [-11,-3, -5,-9, 2,-9, 9,-5, 6,1, -4,3];
const seam = [-8,0, -4,-3, -2,-3, 1,-7, 6,-7, 1,-5, -1,-1];
const chip = [6,1, 9,-5, 12,1, 8,6, 0,9];
const facet = [-11,-2, -4,3, 6,1, -1,8, -9,5];
function drawStone(ctx, outline, height, quiet, marked) {
  if (!quiet) {
    brush(ctx, -5, 0, 38, 9, outline);
    halo(ctx, -6, 0, 23, 15, outline, .63);
    ctx.rotate((height - 7) * .038);
  }
  polygon(ctx, pebble, '#293845', INK, marked ? 6 : 3.3);
  polygon(ctx, glint, '#acbdbe');
  polygon(ctx, facet, '#687d85');
  polygon(ctx, chip, '#4b5763');
  polygon(ctx, seam, '#fff1cc');
  if (marked) polygon(ctx, pebble, null, outline, 2.8);
  else fleck(ctx, -9, 3, 5, 5, .46, outline);
}

// Give a scale a bright leading edge and a single team-coloured notch.
// Its tip stays centred on the projectile even in a dense fan.
function flyingScale(ctx, hostile, outline, compact, view) {
  const r = compact ? .8 : 1;
  ctx.scale(r, r);
  if (!compact) brush(ctx, -4, 0, 42, -16, outline);
  fleck(ctx, -13, 0, 12, -2, .94, hostile ? enemyColor(view, '#ff7756') : '#77ffff');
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
  ctx.beginPath();
  ctx.moveTo(-28, -10);
  ctx.bezierCurveTo(-17, -10, 10, -9, 16, 4);
  ctx.quadraticCurveTo(-2, 10, -14, 6);
  ctx.lineTo(-10, 3);
  ctx.quadraticCurveTo(-20, 4, -28, -10);
  ctx.closePath();
  ctx.fillStyle = '#243653';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  fleck(ctx, 0, -2, 20, 5, .24, '#effcfc');
  ctx.beginPath();
  ctx.moveTo(6, -3);
  ctx.quadraticCurveTo(20, -2, 16, 9);
  ctx.quadraticCurveTo(14, 3, 6, 3);
  ctx.fillStyle = '#ffbf68';
  ctx.fill();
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
    fleck(ctx, 1, 0, 27, 0, .42, rim);
    fleck(ctx, -7, 0, 12, -.7, .8, '#703449');
    fleck(ctx, -7, -2, 9, 0, .42, color);
  } else if (skill === 'venom' || skill === 'drought') {
    // Two fangs close at the tip. A double body opens behind the head.
    for (let side = -1; side <= 1; side += 2) {
      const bend = side * (skill === 'venom' ? 12 : -11);
      ctx.beginPath();
      ctx.moveTo(-22, bend);
      ctx.quadraticCurveTo(0, -side * 8, 12, 0);
      ctx.quadraticCurveTo(-4, side * 8, -22, bend);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = rim;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    if (skill === 'drought') disk(ctx, 5, 0, 6, '#ffb234', rim, 1.5);
  } else if (skill === 'blaze') {
    ctx.rotate(-Math.PI / 2);
    flame(ctx, 0, .4, 34, .6, color);
    disk(ctx, 0, -2, 6, '#fff8ad');
  } else {
    // Leaf, paired pinions, four wings, scale, mist and river pearl.
    if (skill === 'greed') {
      fleck(ctx, -12, 6, 10, -5, 1, '#aff57b');
      fleck(ctx, -3, 0, 13, 8, .95, '#ffdf66');
    } else if (skill === 'frenzy' || skill === 'dance') {
      for (let side = -1; side <= 1; side += 2) {
        fleck(ctx, -5, side * 5, 18, -side * 8, .55, side === 1 ? '#ffb231' : color);
        if (skill === 'dance') fleck(ctx, -1, side * 8, 6, -side * 8, .69, '#fff7bb');
      }
    } else if (skill === 'longevity') {
      fleck(ctx, -3, -4, 20, 3, .52, '#f6c452');
      fleck(ctx, -5, 5, 15, -7, .55, '#ffefa5');
    } else if (skill === 'decoy' || skill === 'frost') {
      brush(ctx, 3, 0, 28, skill === 'decoy' ? 17 : -17, color);
    } else if (skill === 'barrage') {
      fleck(ctx, -7, 3, 17, -4, .75, '#aff57b');
    }
    disk(ctx, 2, 0, 8, color, rim, 1.8);
    disk(ctx, 4, -2, 2.7, '#fff');
  }
}

export function drawShotContacts(ctx, flares, view) {
  for (const f of flares) {
    if (f.kind !== 'contact' || f.life <= 0 || !view.inView(f.x, f.y, 160)) continue;
    // The corresponding snapshot can still be in the interpolation buffer.
    if (view.world.barrageArrows.some(a => a.aaHeroIdx === f.aaHeroIdx && a.ownerTeam === f.ownerTeam)) continue;
    const t = f.life / f.maxLife;
    const dx = Math.cos(f.angle), dy = Math.sin(f.angle) * GROUND_SCALE;
    const span = Math.min(58, Math.hypot(dx, dy) * f.distance);
    ctx.save();
    stand(ctx, f.x, f.y, 29);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.globalAlpha = fade(t * 1.34);
    const color = f.ownerTeam === view.team ? '#76edff' : enemyColor(view, '#ff4c38');
    const kick = ease((1 - t) * 1.7);
    if (!view.reduced) {
      if (!view.crowded) {
        brush(ctx, 0, 0, span * t, -16 * t, color);
        for (let side = -1; side <= 1; side += 2) {
          fleck(ctx, 8 * kick, side * 21 * kick, 4, side * 9, .47, '#fff3b2');
        }
      }
      halo(ctx, 0, 0, 14 + 15 * kick, 16 + 19 * kick, color, .85 * t);
    }
    ctx.scale(.42 + .71 * t, .9 + .21 * kick);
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
    if (a.ownerIdx === STONE_SOURCE) drawStone(ctx, a.empowered && !marked ? '#ffe484' : outline, height, view.crowded || view.reduced, marked);
    else flyingScale(ctx, hostile, outline, view.crowded || view.reduced, view);
    ctx.restore();
    return;
  }
  if (view.crowded && !heavy && !fire && !scute) ctx.scale(.88, .88);
  const trail = fire ? 74 : claw ? 62 : scute ? 49 : heavy || style === 'javelin' ? 50 : 34;
  const length = Math.min(trail, (a.dist ?? trail) + 12);
  if (!view.reduced && !view.crowded) {
    const wave = Math.sin((a.dist || 0) * .027);
    brush(ctx, 0, 0, length, (fire ? 33 : 17) * (1 + .28 * wave), fire && !marked ? '#ff6d27' : outline);
  }
  fleck(ctx, -11, 0, 15, 0, .69, outline);
  if (hostile && !marked) {
    fleck(ctx, -19, -4, 9, 4, .78, '#ff7955');
    fleck(ctx, -19, 4, 10, -4, .78, '#ff7955');
  }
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
    fleck(ctx, -7, -4, 18, 4, .2, '#fffdf5');
  } else if (a.aaHero) {
    drawBasic(ctx, a.aaHero, main, heavy);
  } else if (style === 'aa_orb' || style === 'aa_bolt') {
    disk(ctx, 2, 0, heavy ? 8 : 5.7, main, '#fff8d5', 1.8);
    disk(ctx, 4, -1, 2.5, '#fff');
  } else if (style === 'javelin') {
    hookedFeather(ctx, outline, true);
  } else {
    fleck(ctx, -3, 0, 19, 0, .97, main);
    fleck(ctx, 3, -1, 11, -.5, .64, '#fff8dd');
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
  ctx.lineJoin = 'round';
  ctx.globalAlpha *= locked ? .94 : .65;
  ctx.beginPath();
  for (let x = length - 12; x > Math.max(12, offset + 8); x -= gap) {
    for (const side of [-1, 1]) {
      const y = width * side;
      ctx.moveTo(x - 16, y + side * 3);
      ctx.quadraticCurveTo(x - 2, y, x + 6, y - side * 6);
      ctx.quadraticCurveTo(x + 1, y + side * 4, x - 16, y + side * 3);
      ctx.closePath();
      if (!locked) continue;
      ctx.moveTo(x - 7, y + side * 7);
      ctx.quadraticCurveTo(x + 2, y + side * 4, x + 7, y);
      ctx.quadraticCurveTo(x + 4, y + side * 7, x - 7, y + side * 7);
      ctx.closePath();
    }
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

// The wrist leads the downstroke. Outer primaries sweep back behind it
// as the feet reach forward. Keep the beak over the simulated leading edge.
function drawHuntingShadow(ctx, color, span, fold, quiet) {
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(1, side);
    if (!quiet) {
      brush(ctx, -16, 18 * span, 78, -37 * span, color, .73);
      fleck(ctx, -62, 36 * span, 13, -7, .42, '#bce6f2');
    }
    ctx.save();
    ctx.scale(1, span);
    const wrist = 4 - 17 * fold;
    const tip = -19 - 37 * fold;
    ctx.beginPath();
    ctx.moveTo(-12, 2);
    ctx.bezierCurveTo(-11, 11, wrist, 15, wrist - 4, 26);
    ctx.quadraticCurveTo(wrist - 6, 39, tip, 58);
    ctx.quadraticCurveTo(tip + 4, 49, tip + 5, 41);
    ctx.quadraticCurveTo(tip - 1, 51, tip - 14, 55);
    ctx.quadraticCurveTo(tip - 6, 44, tip - 5, 36);
    ctx.quadraticCurveTo(tip - 11, 44, tip - 23, 45);
    ctx.quadraticCurveTo(tip - 12, 34, tip - 12, 30);
    ctx.quadraticCurveTo(-48 - 20 * fold, 35, -48 - 22 * fold, 31);
    ctx.quadraticCurveTo(-35 - 14 * fold, 25, -34, 19);
    ctx.quadraticCurveTo(-40, 20, -46, 17);
    ctx.quadraticCurveTo(-34, 14, -27, 4);
    ctx.closePath();
    ctx.fillStyle = '#14263b';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Pale coverts follow the bend of the leading edge.
    ctx.beginPath();
    ctx.moveTo(-21, 7);
    ctx.quadraticCurveTo(wrist + 12, 21, tip + 7, 44);
    ctx.quadraticCurveTo(wrist - 6, 29, -19, 17);
    ctx.quadraticCurveTo(-24, 14, -31, 14);
    ctx.fillStyle = '#7ea5ba';
    ctx.fill();
    fleck(ctx, wrist - 12, 13, 10, 9, .38, '#e1f9fa');
    fleck(ctx, tip - 3, 33, tip * .38, 13, .22, '#446483');
    ctx.restore();
    const foot = 10 * fold - 4;
    ctx.beginPath();
    ctx.moveTo(-18, 6);
    ctx.quadraticCurveTo(foot - 4, 17, foot + 2, 7);
    ctx.bezierCurveTo(foot + 1, 19, -9, 17, -18, 9);
    ctx.closePath();
    ctx.fillStyle = '#eca340';
    ctx.fill();
    ctx.strokeStyle = '#ffeab0';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    fleck(ctx, -41, 4, -19, 6, .34, '#263b51');
    ctx.restore();
  }
  fleck(ctx, -14, 0, 32, 0, .63, '#132d41');
  fleck(ctx, -13, 0, 21, 0, .51, '#6993ad');
  fleck(ctx, -7, 0, 14, 0, .68, '#e9f9ff');
  fleck(ctx, 2, 0, 10, 0, .62, '#ffb134');
  fleck(ctx, -3, 0, 8, 0, .35, '#ffffdf');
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
    if (!view.clean || view.highContrast) {
      swoopTracks(ctx, { x: x1, y: y1 }, { x: x2, y: y2 }, width, color, locked, progress * length + (attack.fired ? 26 : 0));
    }
    if (!attack.fired) continue;
    const x = x1 + dx * progress, y = y1 + dy * progress;
    if (!view.inView(x, y, 120)) continue;
    const quiet = view.crowded || view.reduced;
    const beat = progress * length / 74;
    const fold = quiet ? .39 : .5 - .5 * Math.cos(beat * 2.2);
    const span = 1.03 - fold * .41;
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
    drawHuntingShadow(ctx, color, span, fold, quiet);
    ctx.restore();
  }
}
