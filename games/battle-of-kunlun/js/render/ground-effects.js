import { SKILL_CONFIG } from '../core/constants.js';
import { HERO_KITS } from '../core/skill-data.js';
import { GROUND_SCALE, RISE_SCALE, submergedEmber } from '../core/valley.js';
import { ALLY, INK, dangerEdge, enemyColor, exposedArcs, warnGround, halo, polygon, stand, telegraph } from './space.js';
import { brush, discharge, ease, fade, fleck } from './pigment.js';
import { flame } from './projectiles.js';

// The ground side of a breaking wave is on the exact collision arc.
// Three separate curls rise vertically, even with a reversed camera.
const crests = [[-9, -4, 37], [-3, 3, 61], [4, 9, 28]];

function breaker(ctx, stream, dx, dy, view) {
  const { radius: r, x2, y2 } = stream;
  ctx.save();
  ctx.translate(x2, y2);
  const a = Math.atan2(dy, dx);
  const time = view.reduced ? 0 : view.time || 0;
  for (const [start, end, lift] of crests) {
    const at = a + (start + end) * Math.PI / 36;
    const h = (lift + 12 * Math.sin(2.4 * start + time * 9)) * RISE_SCALE / GROUND_SCALE;
    const x = r * Math.cos(at), y = r * Math.sin(at);
    const left = a + Math.PI * start / 18, right = a + Math.PI * end / 18;
    const x0 = r * Math.cos(left), y0 = r * Math.sin(left);
    const x1 = r * Math.cos(right), y1 = r * Math.sin(right);
    const u = x - dx * 15, v = y - dy * 15 - h;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    for (let i = end - 1; i >= start; i--) {
      const b = a + Math.PI * i / 18;
      ctx.lineTo(r * Math.cos(b), r * Math.sin(b));
    }
    ctx.bezierCurveTo(x0 - dx * 62, y0 - 19 - dy * 62, u - dy * 26, v + dx * 26, x1, y1);
    ctx.fillStyle = '#007aaad9';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x0 - dx * 35, y0 - dy * 35);
    ctx.bezierCurveTo(u + 21 * dy, v - 21 * dx, u - 16 * dy, v + 16 * dx, x1, y1);
    ctx.quadraticCurveTo(u - 17 * dy, v + 17 * dx + 26, x0 - dx * 35, y0 - dy * 35);
    ctx.fillStyle = '#69edec';
    ctx.fill();
    fleck(ctx, u, v + 4, -dy * 22 + dx * 11, dx * 18 + dy * 12 + h * .23, .53, '#ebfffa');
    if (!view.crowded && !view.reduced) {
      for (let i = 0; i < 3; i++) {
        const t = (lift * .23 + i * .37 + time * 2.5) % 1;
        const px = u + dx * 26 * t + dy * (i - 1) * 22;
        const py = v + dy * 26 * t - dx * (i - 1) * 22 - 19 * Math.sin(t * Math.PI);
        fleck(ctx, px, py, dx * 4, dy * 4 + 9 * (t - .52), 1.15, '#eefffd');
      }
    }
  }
  if (stream.team !== view.team) dangerEdge(ctx, view, 0, 0, r, a - Math.PI / 2, a + Math.PI / 2);
  ctx.restore();
}

// Stretch only the middle of the wash. Both round ends fall to zero at
// the same radius as the banks. The wet ground is shared by both teams.
let water;
function riverWash(ctx, length, r) {
  if (!water) {
    water = document.createElement('canvas');
    water.width = 204;
    water.height = 200;
    const g = water.getContext('2d');
    for (const cap of [true, false]) {
      const tint = cap ? g.createRadialGradient(100, 100, 0, 100, 100, 100) :
        g.createLinearGradient(200, 100, 200, 200);
      tint.addColorStop(0, '#065b96b3');
      tint.addColorStop(.49, '#0085afbc');
      tint.addColorStop(.81, '#41e1d695');
      tint.addColorStop(.93, '#7defe65e');
      tint.addColorStop(1, '#6eeedd00');
      g.fillStyle = tint;
      if (cap) g.fillRect(0, 0, 200, 200);
      else {
        g.fillRect(200, 100, 4, 100);
        g.translate(0, 200);
        g.scale(1, -1);
        g.fillRect(200, 100, 4, 100);
      }
    }
  }
  ctx.drawImage(water, 0, 0, 100, 200, -r, -r, r, 2 * r);
  ctx.drawImage(water, 100, 0, 100, 200, length, -r, r, 2 * r);
  if (length < .1) return;
  ctx.drawImage(water, 201, 0, 2, 200, 0, -r, length, 2 * r);
}

// The long wet section is a shared water surface. Only the advancing
// front can deal damage, so red never lingers on the spent wake.
export function drawStreams(ctx, streams, view) {
  for (const s of streams) {
    const { x1, y1, x2, y2, radius: r } = s;
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (!view.inView(x1, y1, length + r + 50)) continue;
    const dx = length ? (x2 - x1) / length : s.dx || 1;
    const dy = length ? (y2 - y1) / length : s.dy || 0;
    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.globalAlpha *= .56 + .44 * fade(s.life * .63);
    riverWash(ctx, length, r);
    ctx.beginPath();
    ctx.arc(0, 0, r, Math.PI / 2, 1.5 * Math.PI);
    ctx.arc(length, 0, r, -Math.PI / 2, Math.PI / 2);
    ctx.closePath();
    ctx.clip();
    const quiet = view.crowded || view.reduced;
    const time = view.reduced ? 0 : view.time || 0;
    // Two different cadences keep the foam from forming parallel rails.
    for (let side = -1; side <= 1; side += 2) {
      const repeat = Math.max(95, r * (2.13 + side * .37));
      const phase = (time * (122 + 34 * side) + repeat * (1 + side * .18)) % repeat;
      for (let u = phase - repeat; u < length + repeat + r; u += repeat) {
        const flow = Math.sin(time * 3.7 + u * .016);
        const edge = r * side * (.69 + .09 * flow);
        brush(ctx, u, edge, repeat * (.77 + .12 * flow), side * r * .51, '#64edef', .68);
        if (quiet) continue;
        fleck(ctx, u - 26, edge * .92, 13 + 8 * flow, -side * 4, .26, '#cffff4c7');
        fleck(ctx, u - 42, edge * .78, 4, .4, .84, '#edfffbda');
        brush(ctx, u + 32, -edge * .41, 77, side * 19, '#83eafa', .47);
      }
    }
    ctx.restore();
    if (s.moving || s.remaining > 0) breaker(ctx, s, dx, dy, view);
  }
}

// A moving fork has a fixed destination. Leave the seams in the water
// visible behind the front so a player can see where to break the chain.
function drawWaterEcho(ctx, mark, view) {
  const { x, y, source, team, radius } = mark;
  const t = Math.max(0, Math.min(1, 1 - mark.life / SKILL_CONFIG.waterEcho.windup));
  const hostile = team !== view.team;
  const edge = hostile ? enemyColor(view, '#fe573b') : '#6de0fc';
  const length = Math.hypot(x - source.x, y - source.y);
  const front = length * t;
  const span = Math.min(front, view.reduced ? 37 : 89);
  ctx.save();
  ctx.translate(source.x, source.y);
  ctx.rotate(Math.atan2(y - source.y, x - source.x));
  ctx.translate(front - span, 0);
  if (span > 0) {
    brush(ctx, span, 0, span, 27, edge, .91);
    discharge(ctx, span, 9, 3.5, view.crowded || view.reduced);
    halo(ctx, span, 0, 23, 19, edge, .77);
    fleck(ctx, span - 2, 0, 8, 2, 1.1, '#fff8bf');
  }
  ctx.translate(length - front + span, 0);
  if (hostile) dangerEdge(ctx, view, 0, 0, radius, 0, Math.PI * 2);
  for (let i = 0; i < 3; i++) {
    ctx.rotate(Math.PI * 2 / 3);
    const d = radius - 11 + 6 * t;
    fleck(ctx, d, 0, -5, 12, .94, edge);
    fleck(ctx, d - 2, 3, 2, 8, .58, '#fffacc');
  }
  ctx.restore();
}

export function drawGroundMarks(ctx, groundMarks, view) {
  for (const mark of groundMarks) {
    const { x, y, radius, team, life } = mark;
    if (!view.inView(x, y, radius + 220)) continue;
    if (mark.source) {
      drawWaterEcho(ctx, mark, view);
      continue;
    }
    const progress = 1 - life / HERO_KITS.sniper[1].windup;
    const hostile = team !== view.team;
    telegraph(ctx, x, y, radius, hostile, progress, false, false, view);
    ctx.save();
    stand(ctx, x, y, (view.reduced ? 50 : 174) * (1 - progress * progress));
    ctx.globalAlpha = .68 + .32 * progress;
    ctx.rotate(-.36);
    for (let i = -1; i <= 1; i++) {
      const u = i * 21, v = -Math.abs(i) * 12;
      const color = hostile ? enemyColor(view, '#f85735') : '#e89a36';
      const h = (30 + 12 * progress) * (i === 0 ? 1 : .79);
      ctx.beginPath();
      ctx.moveTo(u, v);
      ctx.quadraticCurveTo(u + 16, v - h * .41, u - 2, v - h);
      ctx.quadraticCurveTo(u + 1, v - h * .29, u, v);
      ctx.fillStyle = color;
      ctx.fill();
      fleck(ctx, u + 3, v - h * .4, -1, -h * .38, .31, '#fff4c5');
    }
    ctx.restore();
  }
}

// The pilot can see a footprint's reach without drawing a second
// danger contour. Scatter the sparks only on outward-facing edges.
function fireSparks(ctx, spots, time, step) {
  spots.forEach(({ x, y, r }, i) => {
    for (const [a, b] of exposedArcs(spots, i)) {
      for (let t = a + .21; t < b - .11; t += step) {
        const u = Math.cos(t), v = Math.sin(t);
        const h = time ? 2 + 4 * Math.sin(4 * time + t * 5 + x) : 2;
        const px = x + u * (r - 3), py = y + v * (r - 3);
        fleck(ctx, px, py - h, v * 3, -u * 3 - h, 1.1, '#ffe2a9');
      }
    }
  });
}

function fireLine(ctx, spots, view) {
  spots.forEach(({ x, y, r }, i) => {
    warnGround(ctx, x, y, r, true, 1, undefined, view);
    for (const [a, b] of exposedArcs(spots, i)) dangerEdge(ctx, view, x, y, r, a, b);
  });
}

// A smouldering seed is still a target for its owner. No hot perimeter
// until the water recedes or a feather strikes. The charred ends show
// the remaining time, and wisps stay below a passing beast's head.
export function drawEmber(ctx, x, y, life, hostile, time, view) {
  ctx.save();
  ctx.translate(x, y);
  const rim = hostile ? enemyColor(view) : ALLY;
  halo(ctx, 0, 1, 31, 16, '#173840', .83);
  fleck(ctx, 4, 0, 26, -3, 1, '#193844');
  fleck(ctx, 6, -1, 19, -3, .87, rim);
  fleck(ctx, 3, -2, 13 * ease(life), -3, .66, '#ffb670');
  stand(ctx, 0, 0);
  for (let side = -1; side <= 1; side += 2) {
    const phase = side * 1.3 + time * 4.6;
    const drift = Math.sin(phase) * 7, u = side * 6;
    const end = -32 + Math.cos(phase) * 6;
    ctx.beginPath();
    ctx.moveTo(u, -2);
    ctx.bezierCurveTo(u - 13, -15, u + drift + 8, -23, u + drift, end - 8);
    ctx.bezierCurveTo(u + drift + 16, -13, u - 6, -18, u, -2);
    ctx.fillStyle = '#e2fffdd9';
    ctx.fill();
    if (!view?.crowded && !view?.reduced) halo(ctx, u + drift, end + 5, 14, 24, '#ecffff', .47);
  }
  ctx.restore();
}

export function drawBlazeZones(ctx, zones, view) {
  const friends = [], foes = [];
  for (const z of zones) {
    if (!view.inView(z.x, z.y, z.r + 56)) continue;
    const team = z.ownerTeam ?? view.world.getOwnerTeam(z.owner);
    if (submergedEmber(view.world, z)) {
      drawEmber(ctx, z.x, z.y, z.fuse / z.maxFuse, team !== view.team, view.reduced ? 0 : view.time, view);
    } else (team === view.team ? friends : foes).push(z);
  }
  ctx.save();
  // Only a dangerous flame needs a full, toothed outline.
  const clock = view.reduced ? 0 : view.time;
  if (friends.length) fireSparks(ctx, friends, clock, view.crowded && !view.cinema ? 1.5 : .84);
  if (foes.length && (!view.clean || view.highContrast)) fireLine(ctx, foes, view);
  for (const spots of [friends, foes]) {
    const hostile = spots === foes;
    const color = hostile ? enemyColor(view, '#ff5033') : '#ff9c40';
    for (const z of spots) {
      const t = 1 - z.fuse / z.maxFuse;
      ctx.save();
      ctx.translate(z.x, z.y);
      if (view.cinema) view.embers = true;
      if (view.light && (view.cinema || !view.crowded && view.detail)) {
        halo(ctx, 0, 4, 94, 63, '#ff932f', view.light * (view.cinema ? .6 : .27));
      }
      // Bi Fang's single three-toed print carries the team colour.
      // The lit quill shortens towards the heel as the delay runs out.
      const edge = hostile ? enemyColor(view) : ALLY;
      halo(ctx, 0, 0, 36, 28, INK, .8);
      polygon(ctx, [-4, 6, -23, -7, -20, -11, -6, -6, 0, -23, 5, -6,
        20, -11, 23, -7, 4, 6, 0, 11], edge, INK, 2.5);
      if (!view.clean) {
        const length = Math.max(2, 36 * (1 - t));
        polygon(ctx, [-19, 10, 19, 10, 15, 16, -15, 16], INK);
        polygon(ctx, [-length / 2, 11, length / 2, 11, length / 2 - 1, 15,
          1 - length / 2, 15], '#fff2bd');
      }
      stand(ctx, 0, 0);
      halo(ctx, 0, -17, 33, 38, color, .86);
      flame(ctx, 0, 1, 30 + 22 * t, clock + z.x, color);
      ctx.restore();
    }
  }
  ctx.restore();
}
