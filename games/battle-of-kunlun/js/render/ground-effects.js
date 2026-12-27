import { SKILL_CONFIG } from '../core/constants.js';
import { HERO_KITS } from '../core/skill-data.js';
import { GROUND_SCALE, RISE_SCALE, submergedEmber } from '../core/valley.js';
import { ALLY, ENEMY, INK, TAU, disk, exposedArcs, halo, polygon, stand, telegraph } from './space.js';
import { flame } from './projectiles.js';

function breaker(ctx, stream, dx, dy, view) {
  const { radius: r, x2, y2 } = stream;
  const hostile = stream.team !== view.team;
  ctx.save();
  ctx.translate(x2, y2);
  // A half-cylinder. Project the lip vertically even if the current
  // travels horizontally, and keep its warning rim on the floor.
  const a = Math.atan2(dy, dx);
  ctx.beginPath();
  ctx.arc(0, 0, r, a - Math.PI / 2, a + Math.PI / 2);
  ctx.strokeStyle = INK + 'ab';
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.strokeStyle = hostile ? ENEMY : '#c4fff9';
  ctx.lineWidth = 4;
  ctx.stroke();
  const rim = [], lip = [];
  for (let i = -8; i <= 8; i++) {
    const b = Math.PI * i / 16;
    const u = r * Math.cos(b), v = r * Math.sin(b);
    const h = Math.cos(b) * (36 + 5 * Math.sin(2 * i + view.time * 14));
    const x = dx * u - dy * v, y = dy * u + dx * v;
    rim.unshift(x, y);
    lip.push(x - dx * 19, y - dy * 19 - h * RISE_SCALE / GROUND_SCALE);
  }
  polygon(ctx, [...lip, ...rim], '#0491add4');
  ctx.beginPath();
  for (let i = 0; i < lip.length; i += 2) ctx.lineTo(lip[i], lip[i + 1]);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#58eddf';
  ctx.lineWidth = 12;
  ctx.stroke();
  ctx.strokeStyle = '#effffe';
  ctx.lineWidth = 5;
  ctx.stroke();
  if (!view.crowded) {
    for (let i = 2; i < 32; i += 6) {
      const t = (i * .098 + view.time * 3) % 1;
      disk(ctx, lip[i] + 24 * dx * t, lip[i + 1] + 24 * dy * t - 24 * Math.sin(t * Math.PI),
        5 - 3 * t, '#eefffd');
    }
  }
  ctx.restore();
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
    ctx.globalAlpha = .54 + .46 * Math.min(1, s.life * 2);
    ctx.beginPath();
    ctx.arc(0, 0, r, Math.PI / 2, 1.5 * Math.PI);
    ctx.arc(length, 0, r, -Math.PI / 2, Math.PI / 2);
    ctx.closePath();
    const body = ctx.createLinearGradient(0, -r, 0, r);
    body.addColorStop(0, '#3ec7c693');
    body.addColorStop(.24, '#037ca9bc');
    body.addColorStop(.73, '#0794b6ca');
    body.addColorStop(1, '#52d5ca95');
    ctx.fillStyle = body;
    ctx.fill();
    ctx.strokeStyle = '#b8fff5b0';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.clip();
    // Two flowing banks with broken foam, clipped to the measured edge.
    // The advancing lip is the only high, bright part of the water.
    const { time, crowded, reduced } = view;
    const repeat = r * 3.7;
    for (const side of [-1, 1]) {
      const phase = (time * (136 + 20 * side) + repeat * (1 + side * .23)) % repeat;
      const edge = r * side;
      for (let u = phase - repeat * 2; u < length + r; u += repeat) {
        const mid = u + repeat * .48;
        ctx.beginPath();
        ctx.moveTo(u, edge);
        ctx.bezierCurveTo(u + 62, edge * .96, mid, edge * .22, u + repeat, edge);
        ctx.bezierCurveTo(mid + 18, edge * .59, u + 76, edge * 1.08, u, edge);
        ctx.fillStyle = '#82fced83';
        ctx.fill();
        if (crowded || reduced) continue;
        ctx.beginPath();
        ctx.moveTo(u, edge * .85);
        ctx.quadraticCurveTo(mid - 13, edge * .55, mid + 24, edge * .58);
        ctx.quadraticCurveTo(mid - 7, edge * .36, u, edge * .85);
        ctx.fillStyle = '#e6fffbca';
        ctx.fill();
        disk(ctx, mid + 36, edge * .6, 2.7, '#ecfffa');
      }
    }
    if (!crowded) {
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#dbffffa5';
      ctx.beginPath();
      for (let i = 0; i < 7; i++) {
        const u = (i * 194 + time * 210) % (length + 185) - 114;
        const v = Math.sin(i * 2.38 + 3) * r * .36;
        ctx.moveTo(u, v);
        ctx.quadraticCurveTo(u + 25, v - 9, u + 37 + i * 6, v + 2);
      }
      ctx.stroke();
    }
    ctx.restore();
    if (s.moving || s.remaining > 0) breaker(ctx, s, dx, dy, view);
  }
}

const LIGHTNING_BENDS = [[0, 0], [.11, -6], [.19, 8], [.29, 1], [.36, 9],
  [.47, -11], [.53, 3], [.67, 2], [.7, -10], [.8, 6], [.94, -4], [1, 0]];

// Lightning branches out along the water. The last fork advances to
// a fixed footprint, even if the original target has already moved.
function drawWaterEcho(ctx, mark, view) {
  const { x, y, source, team, radius } = mark;
  const t = Math.max(0, Math.min(1, 1 - mark.life / SKILL_CONFIG.waterEcho.windup));
  const hostile = team !== view.team;
  const edge = hostile ? '#fe573b' : '#49cdff';
  const length = Math.hypot(x - source.x, y - source.y);
  ctx.save();
  ctx.translate(source.x, source.y);
  ctx.rotate(Math.atan2(y - source.y, x - source.x));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const front = length * t;
  // The bends stay in place as the head advances. No twitching behind it.
  ctx.moveTo(0, 0);
  for (let i = 1; i < LIGHTNING_BENDS.length; i++) {
    const [u, v] = LIGHTNING_BENDS[i];
    if (u > t) break;
    const x = u * length;
    ctx.lineTo(x, v);
    if (view.reduced || i !== 4 && i !== 8 || x > front - 14) continue;
    ctx.lineTo(x + 4, v * 2.3);
    ctx.lineTo(x + 14, v * 2.1);
    ctx.moveTo(x, v);
  }
  ctx.lineTo(front, 0);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 5.5;
  ctx.stroke();
  ctx.strokeStyle = '#fffbd0';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  disk(ctx, front, 0, 4.8, '#fffbd0', edge, 2);
  ctx.translate(length, 0);
  // Four outward-facing cracks stay visible around the feet. No halo
  // or targeting reticle obscures a stone patch laid over the path.
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.moveTo(radius - 5, -17);
    ctx.lineTo(radius - 11, -2);
    ctx.lineTo(radius, -6);
    ctx.lineTo(radius - 7, 15);
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 4;
  ctx.stroke();
  if (t > .55) {
    ctx.strokeStyle = '#fffbd0';
    ctx.lineWidth = 1.8;
    ctx.stroke();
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
    telegraph(ctx, x, y, radius, hostile, progress);
    ctx.save();
    stand(ctx, x, y, (view.reduced ? 50 : 174) * (1 - progress * progress));
    ctx.globalAlpha = .68 + .32 * progress;
    ctx.rotate(-.36);
    for (let i = -1; i <= 1; i++) {
      const u = i * 21, v = -Math.abs(i) * 12;
      polygon(ctx, [u - 5, v - 40, u + 7, v - 34, u + 5, v - 12, u - 3, v, u, v - 18],
        hostile ? '#f85735' : '#e89a36', '#fff4c5', 2);
    }
    ctx.restore();
  }
}

// The pilot can see a footprint's reach without drawing a second
// danger contour. Scatter the sparks only on outward-facing edges.
function fireSparks(ctx, spots, time) {
  spots.forEach(({ x, y, r }, i) => {
    for (const [a, b] of exposedArcs(spots, i)) {
      for (let t = a + .21; t < b - .11; t += .84) {
        const u = Math.cos(t), v = Math.sin(t);
        const h = time ? 2 + 4 * Math.sin(4 * time + t * 5 + x) : 2;
        const px = x + u * (r - 3), py = y + v * (r - 3);
        polygon(ctx, [px - v * 4, py + u * 4, px + v * 4, py - u * 4,
          px - u * 6, py - v * 6 - h], '#ffe2a9', '#74341d', 1.5);
      }
    }
  });
}

function fireLine(ctx, spots) {
  ctx.beginPath();
  for (const z of spots) {
    ctx.moveTo(z.x + z.r, z.y);
    ctx.arc(z.x, z.y, z.r, 0, TAU);
  }
  ctx.fillStyle = '#de3f2647';
  ctx.fill();
  const teeth = [];
  ctx.beginPath();
  spots.forEach(({ x, y, r }, i) => {
    for (const [a, b] of exposedArcs(spots, i)) {
      ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      ctx.arc(x, y, r, a, b);
      for (let t = a + .22; t < b - .1; t += .68) {
        const u = Math.cos(t), v = Math.sin(t);
        teeth.push([x + u * r + v * 7, y + v * r - u * 7, x + u * r - v * 7, y + v * r + u * 7,
          x + u * (r - 14), y + v * (r - 14)]);
      }
    }
  });
  ctx.lineWidth = 7;
  ctx.strokeStyle = INK + '9a';
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.strokeStyle = ENEMY;
  ctx.stroke();
  for (const tri of teeth) polygon(ctx, tri, '#ffebb5');
}

// A smouldering seed is still a target for its owner. No hot perimeter
// until the water recedes or a feather strikes. The charred ends show
// the remaining time, and wisps stay below a passing beast's head.
export function drawEmber(ctx, x, y, life, hostile, time) {
  ctx.save();
  ctx.translate(x, y);
  const rim = hostile ? ENEMY : ALLY;
  polygon(ctx, [-22, 1, -11, -9, 4, -6, 16, -9, 22, 1, 2, 12], '#253745', rim, 2.5);
  const width = 16 * Math.max(.06, life);
  polygon(ctx, [-width, 0, 1, -4, width, 0, 0, 4], '#ffc27c');
  ctx.strokeStyle = '#dffbff';
  ctx.lineCap = 'round';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(-24, 5);
  ctx.quadraticCurveTo(-12, 8, -8, 12);
  ctx.moveTo(11, 10);
  ctx.quadraticCurveTo(20, 9, 25, 3);
  ctx.stroke();
  stand(ctx, 0, 0);
  for (const side of [-1, 1]) {
    const phase = side * 1.3 + time * 5;
    const drift = Math.sin(phase) * 5, x0 = side * 6;
    const end = -32 + Math.cos(phase) * 4;
    ctx.beginPath();
    ctx.moveTo(x0, -6);
    ctx.bezierCurveTo(x0 - 8, -15, x0 + drift + 9, -18, x0 + drift, end);
    ctx.strokeStyle = '#233442b5';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = '#eefbffdf';
    ctx.lineWidth = 3.6;
    ctx.stroke();
  }
  ctx.restore();
}

export function drawBlazeZones(ctx, zones, view) {
  const friends = [], foes = [];
  for (const z of zones) {
    if (!view.inView(z.x, z.y, z.r + 56)) continue;
    const team = z.ownerTeam ?? view.world.getOwnerTeam(z.owner);
    if (submergedEmber(view.world, z)) {
      drawEmber(ctx, z.x, z.y, z.fuse / z.maxFuse, team !== view.team, view.reduced ? 0 : view.time);
    } else (team === view.team ? friends : foes).push(z);
  }
  ctx.save();
  // Only a dangerous flame needs a full, toothed outline.
  const clock = view.reduced ? 0 : view.time;
  if (friends.length) fireSparks(ctx, friends, clock);
  if (foes.length) fireLine(ctx, foes);
  for (const spots of [friends, foes]) {
    const hostile = spots === foes;
    const color = hostile ? '#ff5033' : '#ff9c40';
    for (const z of spots) {
      const t = 1 - z.fuse / z.maxFuse;
      ctx.save();
      ctx.translate(z.x, z.y);
      // Bi Fang's single three-toed print carries the team colour.
      // The lit quill shortens towards the heel as the delay runs out.
      const edge = hostile ? ENEMY : ALLY;
      halo(ctx, 0, 0, 36, 28, INK, .8);
      polygon(ctx, [-4, 6, -23, -7, -20, -11, -6, -6, 0, -23, 5, -6,
        20, -11, 23, -7, 4, 6, 0, 11], edge, INK, 2.5);
      const length = Math.max(2, 36 * (1 - t));
      polygon(ctx, [-19, 10, 19, 10, 15, 16, -15, 16], INK);
      polygon(ctx, [-length / 2, 11, length / 2, 11, length / 2 - 1, 15,
        1 - length / 2, 15], '#fff2bd');
      stand(ctx, 0, 0);
      halo(ctx, 0, -17, 33, 38, color, .86);
      flame(ctx, 0, 1, 30 + 22 * t, clock + z.x, color);
      ctx.restore();
    }
  }
  ctx.restore();
}
