import { waveConnected, WILD_IMPACT_SECONDS, WILD_STRIKES } from '../core/wild-strike.js';
import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { brush, ease, fleck } from './pigment.js';
import { clipReach } from './swing-cover.js';
import { ridgeCover } from './terrain-cover.js';
import { disk, enemyColor, halo, INK, polygon, stand, strokeDanger, TAU, telegraph } from './space.js';

// The shared ray test decides which side of a wall can be hit.
// The locked footprint itself determines the outer edge of danger.
function clipWildReach(ctx, camp, view, radius) {
  const d = Math.hypot(camp.strike.x - camp.x, camp.strike.y - camp.y);
  clipReach(ctx, camp, view, d + radius + 56);
}

// A capsule for a swept path, a circle for a single impact. The rim is
// stationary. A moving feather or descending claws time the impact.
export function drawWildWarning(ctx, camp, view) {
  // The drawing buffer can be several times wider than the display.
  // Scale the ink, never the footprint or the time to impact.
  const ink = Math.max(1, Math.min(2, .56 / (view.cssScale || 1)));
  if (camp.aoeWindup > 0) {
    ctx.save();
    clipReach(ctx, camp, view, camp.aoeRadius + 56);
    ctx.translate(camp.x, camp.y);
    ctx.scale(ink, ink);
    telegraph(ctx, 0, 0, camp.aoeRadius / ink, true, 1 - camp.aoeWindup / (camp.aoeWindupDur || .85), false, false, view);
    ctx.restore();
    return;
  }
  const { x, y, remaining } = camp.strike;
  if (remaining <= 0) return;
  const { radius, line, windup } = WILD_STRIKES[camp.kind];
  const progress = 1 - remaining / windup;
  const dx = x - camp.x, dy = y - camp.y;
  const length = line ? Math.hypot(dx, dy) : 0;
  ctx.save();
  clipWildReach(ctx, camp, view, radius);
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dy, dx));
  if (camp.kind === 'heluo') {
    drawCrest(ctx, length, radius, progress, ink, !view.world || waveConnected(view.world, camp), view);
    ctx.restore();
    return;
  }
  if (WILD_STRIKES[camp.kind].field) {
    drawUplift(ctx, radius, camp.kind === 'flood_ape', progress, ink, view);
    ctx.restore();
    return;
  }
  ctx.beginPath();
  if (line) {
    ctx.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2);
    ctx.arc(-length, 0, radius, Math.PI / 2, 1.5 * Math.PI);
    ctx.closePath();
  } else ctx.arc(0, 0, radius, 0, TAU);
  ctx.fillStyle = view.highContrast ? '#ffb62740' : '#f44c3033';
  ctx.fill();
  const rim = (camp.parentId ? 2.1 : 3.5) * ink;
  if (view.highContrast) strokeDanger(ctx, view, rim);
  else {
    // Break the ink, never the footprint. Each gap stays fixed as the
    // claws fall, including on a moving camera.
    const step = (TAU * radius + 2 * length) / (line ? 14 : 8);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.setLineDash([step * .65, step * .35]);
    ctx.strokeStyle = '#35191acc';
    ctx.lineWidth = rim + 2.5 * ink;
    ctx.stroke();
    ctx.strokeStyle = remaining < .15 ? '#ffe5ae' : enemyColor(view);
    ctx.lineWidth = rim;
    ctx.stroke();
    ctx.restore();
  }
  // Keep one edge. Let the approaching stroke hit the locked point.
  const t = Math.max(0, Math.min(1, progress));
  if (line) {
    const tip = camp.kind === 'tyrant' ? -length * (1 - t) : 0;
    const fall = Math.min(35, length * t + radius * .55);
    for (let side = -1; side <= 1; side += 2) {
      fleck(ctx, tip - fall * .48, side * 8, fall * .46, -side * 8, .42, INK);
      fleck(ctx, tip - fall * .46, side * 8, fall * .45, -side * 8, .28, '#ffefbe');
    }
  } else {
    ctx.rotate(-.42);
    const offset = radius * .67 * (1 - t);
    const span = radius * .27;
    for (let i = -1; i <= 1; i++) {
      const y = i * span;
      const x = -offset - i * i * 7;
      ctx.beginPath();
      ctx.moveTo(x - span, y + 4);
      ctx.quadraticCurveTo(x, y - 8, x + span, y + 2);
      ctx.quadraticCurveTo(x - 4, y + 2, x + 2, y + 7);
      ctx.quadraticCurveTo(x - 7, y + 2, x - span, y + 4);
      ctx.fillStyle = '#ffefbe';
      ctx.fill();
      ctx.strokeStyle = '#5a2122ba';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
  ctx.restore();
}

// A locked wake or a pair of furrows advances only during the wind-up.
// The four short edges bound damage. The gentler ground left after the
// strike extends farther, with no second hit.
// Two banks of foam describe the width of the strike. Warm edges
// advance towards the fixed tip and vanish when the waterway is cut.
function drawCrest(ctx, length, radius, t, ink, flowing, view) {
  const lead = -length * (1 - t);
  if (flowing) {
    ctx.beginPath();
    ctx.moveTo(-length, -radius);
    ctx.lineTo(0, -radius);
    ctx.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(-length, radius);
    ctx.arc(-length, 0, radius, Math.PI / 2, 1.5 * Math.PI);
    ctx.fillStyle = view.highContrast ? '#ffb62740' : '#f3573733';
    ctx.fill();
  }
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(1, side);
    if (flowing) {
      ctx.beginPath();
      ctx.moveTo(-length, radius);
      ctx.lineTo(0, radius);
      ctx.arc(0, 0, radius, Math.PI / 2, .17, true);
      if (view.highContrast) strokeDanger(ctx, view, 3.2 * ink);
      else {
        ctx.setLineDash([23, 13]);
        ctx.strokeStyle = t > .74 ? '#ffdeb1' : '#ff8560';
        ctx.lineWidth = 3.2 * ink;
        ctx.stroke();
      }
      const end = Math.min(radius * .62, lead + 18);
      const trailing = Math.max(-length, end - 79);
      ctx.beginPath();
      ctx.moveTo(trailing, radius * .82);
      ctx.quadraticCurveTo(end - 12, radius * .9, end, radius * .56);
      ctx.quadraticCurveTo(end - 14, radius * .63, trailing, radius * .82);
      ctx.fillStyle = '#95f5fac7';
      ctx.fill();
      fleck(ctx, end - 4, radius * .6, 10, -5, .76, '#edffff');
    } else {
      ctx.strokeStyle = '#ace7eeae';
      ctx.lineWidth = 2 * ink;
      ctx.beginPath();
      ctx.moveTo(-length, 10);
      ctx.quadraticCurveTo(-length + 10, 15, -length + 22, 27);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawUplift(ctx, radius, water, t, ink, view) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  disk(ctx, 0, 0, radius, view.highContrast ? '#ffb62740' : '#f5523640');
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = i * TAU / 4 + .22;
    ctx.moveTo(Math.cos(a) * radius, Math.sin(a) * radius);
    ctx.arc(0, 0, radius, a, a + 1.06);
  }
  if (view.highContrast) strokeDanger(ctx, view, 3.5 * ink);
  else {
    ctx.strokeStyle = '#572922';
    ctx.lineWidth = 6.4 * ink;
    ctx.stroke();
    ctx.strokeStyle = t > .8 ? '#fff1ac' : enemyColor(view);
    ctx.lineWidth = 3.5 * ink;
    ctx.stroke();
  }
  ctx.translate(-radius * (1 - t) * .83, 0);
  if (water) {
    for (let i = 0; i < 2; i++) {
      ctx.beginPath();
      ctx.moveTo(-16, -34);
      ctx.bezierCurveTo(12, -29, -10, -8, 14, 0);
      ctx.bezierCurveTo(-10, 8, 12, 29, -16, 34);
      ctx.strokeStyle = '#104459';
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = i ? '#a8ffff' : '#53d9df';
      ctx.lineWidth = 4.5;
      ctx.stroke();
      ctx.translate(17, 0);
    }
  } else {
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.scale(1, s);
      polygon(ctx, [-18,26, 4,24, 26,5, -2,13], '#ffe088', '#643222', 2.6);
      polygon(ctx, [-20,10, 0,5, -6,14], '#c26f38', '#552a1c', 2);
      ctx.restore();
    }
  }
  ctx.restore();
}

// Resolve each airborne piece once. Incoming feathers and stones
// stay readable over a melee. Spent feathers, spray and soil can pass
// behind a body. Their shadows have already landed on the ground.
function airborne(bodies, view, draw, piece, incoming = false) {
  const { x, y, z } = piece;
  const cover = ridgeCover(x, y, view, 48, 64, 64 + z * RISE_SCALE / GROUND_SCALE);
  const depth = incoming ? Infinity : y + z * GROUND_SCALE / RISE_SCALE;
  bodies.push({ depth, cover, draw, body: piece });
}

function stageBank(ctx, camp, view, bodies, t) {
  const water = camp.kind === 'flood_ape';
  const a = Math.atan2(camp.strike.y - camp.y, camp.strike.x - camp.x);
  const v = view.reduced ? .48 : t;
  const alpha = (1 - t * t) * (view.crowded ? .74 : 1);
  ctx.globalAlpha *= alpha;
  for (let k = 0; k < (view.crowded ? 4 : 8); k++) {
    const angle = a + (k - 3.5) * .71;
    const r = 11 + (46 + k % 3 * 13) * v;
    const x = camp.strike.x + Math.cos(angle) * r, y = camp.strike.y + Math.sin(angle) * r;
    const z = 4 * v * (1 - v) * (water ? 58 : 40) * (.54 + .18 * (k % 4));
    const d = k % 2 ? 6 : 9;
    disk(ctx, x, y, d * .74, '#14312e59');
    airborne(bodies, view, drawChip, { x, y, z, d, alpha, water, angle: angle + (water ? -.4 : v * 2.6) });
  }
}

function drawChip(ctx, { x, y, z, d, water, angle, alpha }) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  stand(ctx, x, y, z);
  ctx.rotate(angle);
  if (water) {
    polygon(ctx, [-15,0, 1,-6, 10,-2, 7,4, -2,5], '#4dcfdc', '#ceffff', 1.9);
  } else {
    polygon(ctx, [-d,1, -2,-d, d,-3, d,6, -2,8], '#a86337', '#673c2a', 2);
    polygon(ctx, [-d,1, -2,-d, d,-3, 0,2], '#ffe2a0');
  }
  ctx.restore();
}

function drawStone(ctx, { x, y, z, u }) {
  ctx.save();
  stand(ctx, x, y, z);
  ctx.rotate(4 * u);
  polygon(ctx, [-10, -4, -5, -12, 7, -9, 12, 1, 5, 10, -7, 9], '#6f4234', '#ffe3a2', 2);
  polygon(ctx, [-10, -4, -5, -12, 7, -9, 2, -1], '#efb36a');
  ctx.restore();
}

function stageQuills(ctx, camp, view, bodies, flight, fade) {
  const dx = camp.strike.x - camp.x, dy = camp.strike.y - camp.y;
  const length = Math.max(1, Math.hypot(dx, dy));
  const lift = camp.parentId ? 28 : 42;
  const peak = camp.parentId ? 16 : 23;
  const z = (1 - flight) * (lift + peak * 4 * flight);
  const fall = (lift + peak * 4 * (2 * flight - 1)) * RISE_SCALE;
  const fan = camp.parentId ? 0 : 1;
  const alpha = (1 - fade) * (view.crowded && flight === 1 ? .74 : 1);
  ctx.globalAlpha *= alpha;
  for (let i = -fan; i <= fan; i++) {
    const spread = i * (21 * flight + fade * 6);
    const x = camp.x + dx * flight - dy / length * spread;
    const y = camp.y + dy * flight + dx / length * spread;
    const size = i || camp.parentId ? .75 : 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.scale(size, size);
    polygon(ctx, [-30, 0, -14, -5, 0, 0, -18, 5], '#15252766');
    ctx.restore();
    const angle = Math.atan2(dy * GROUND_SCALE + fall, dx) + i * (.13 + fade * .32);
    airborne(bodies, view, drawQuill, { x, y, z, angle, size, alpha }, flight < 1);
  }
}

function drawQuill(ctx, { x, y, z, size, angle, alpha }) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  stand(ctx, x, y, z);
  ctx.rotate(angle);
  ctx.scale(size, size);
  ctx.lineJoin = 'round';
  polygon(ctx, [0, 0, -13, -7, -28, -8, -23, -4, -39, -5, -29, 1, -34, 7, -15, 5],
    '#78dce7', '#154b65', 2);
  polygon(ctx, [0, 0, -13, -7, -28, -8, -23, -4, -39, -5, -25, 0], '#effffe');
  polygon(ctx, [0, 0, -13, -2, -34, 1, -15, 1], '#ffecad');
  ctx.restore();
}

// Only the ground receives the impact light. The point is locked at
// wind-up. Breaking or repairing a pass can still change the clear area.
export function stageWildStrike(ctx, camp, view, bodies) {
  if (!camp.strike) return;
  const { x, y, remaining } = camp.strike;
  const { radius, windup, reach, field } = WILD_STRIKES[camp.kind];
  const t = 1 - remaining / windup;
  const quill = camp.kind === 'blue_buff' || camp.kind === 'fledgling';
  if (remaining > 0) {
    if (camp.kind === 'heluo') return;
    if (!view.reduced && camp.kind === 'red_buff' && t > .16 && Math.hypot(x - camp.x, y - camp.y) > reach + 25) {
      const u = (t - .16) / .84;
      const sx = camp.x + u * (x - camp.x), sy = camp.y + u * (y - camp.y);
      const z = (1 - u) * (47 + 344 * u);
      disk(ctx, sx, sy, 10, '#1420278c');
      airborne(bodies, view, drawStone, { x: sx, y: sy, z, u }, true);
    } else if (!view.reduced && quill && t > .2) {
      ctx.save();
      stageQuills(ctx, camp, view, bodies, (t - .2) / .8, 0);
      ctx.restore();
    } else bodies.push({ depth: Infinity, body: camp, draw: drawWildRelease });
    return;
  }
  if (!quill && !field) bodies.push({ depth: Infinity, body: camp, draw: drawWildRelease });
  if (camp.kind === 'heluo') return;
  const fade = Math.min(1, -remaining / WILD_IMPACT_SECONDS);
  ctx.save();
  clipWildReach(ctx, camp, view, radius);
  halo(ctx, x, y, radius * 1.22, radius, camp.accent, (1 - fade) * (view.crowded ? .74 : 1));
  if (quill) stageQuills(ctx, camp, view, bodies, 1, fade);
  if (field) stageBank(ctx, camp, view, bodies, fade);
  ctx.restore();
}

function drawFire(ctx, camp, x, y, opacity, view) {
  const lift = 80 * RISE_SCALE / GROUND_SCALE;
  const dx = x - camp.x, dy = y - camp.y + lift;
  const reach = Math.hypot(dx, dy);
  ctx.translate(camp.x, camp.y - lift);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.globalAlpha *= opacity;
  const front = reach * (view.reduced ? 1 : ease((1 - opacity) * 2.6));
  const length = Math.min(front, view.crowded || view.reduced ? 68 : 134);
  const color = enemyColor(view, '#fa6028');
  halo(ctx, front - length * .21, 0, length * .6, 43, color, .8);
  for (let side = -1; side <= 1; side += 2) {
    brush(ctx, front, 0, length, side * 45, color);
    fleck(ctx, front - 12, side * 6, 19, -side * 6, .75, '#ffdf73');
    if (!view.reduced) fleck(ctx, front - length * .8, side * 26, 8, side * 4, .65, '#ffc350');
  }
}

function drawClaws(ctx, x, y, angle, opacity, view) {
  ctx.translate(x, y);
  ctx.rotate(angle - .35);
  ctx.globalAlpha *= opacity;
  for (let i = -1; i <= 1; i++) {
    const head = view.reduced ? 46 : 98 * ease((1 - opacity) * 2.8 - i * .1) - 42;
    brush(ctx, head, i * 22, 48 + head, -32, '#49c8f4');
    fleck(ctx, head, i * 22, 17, -6, .54, '#faffea');
  }
}

function drawWildRelease(ctx, camp, view) {
  const { x, y, remaining } = camp.strike;
  const { radius, reach } = WILD_STRIKES[camp.kind];
  if (camp.kind === 'heluo') {
    ctx.save();
    clipWildReach(ctx, camp, view, radius);
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(y - camp.y, x - camp.x));
    const fade = Math.max(0, 1 + remaining / WILD_IMPACT_SECONDS);
    ctx.globalAlpha *= fade;
    const reach = view.reduced ? radius * .7 : radius * (1.4 - fade);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(1, side);
      ctx.translate(reach, 0);
      polygon(ctx, [-39, 31, -11, 25, 7, 15, 12, 2, -8, 12, -7, 4, -20, 19],
        '#0babc6e6', '#d3fffa', 2.5);
      polygon(ctx, [-8, 34, 17, 18, 13, 27], '#b7faff');
      ctx.restore();
    }
    ctx.restore();
    return;
  }
  const slam = camp.kind === 'red_buff' && Math.hypot(x - camp.x, y - camp.y) <= reach + 25;
  ctx.save();
  if (remaining > 0) {
    const h = camp.isBoss ? 40 : camp.parentId ? 15 : 22;
    const t = 1 - remaining / WILD_STRIKES[camp.kind].windup;
    const size = camp.parentId ? 6 + t * 12 : 12 + t * 20;
    halo(ctx, camp.x, camp.y - h, size, size, camp.accent, .74);
  } else {
    const opacity = Math.max(0, 1 + remaining / WILD_IMPACT_SECONDS);
    ctx.globalAlpha *= view.crowded ? .74 : 1;
    clipWildReach(ctx, camp, view, radius);
    if (camp.kind === 'tyrant') drawFire(ctx, camp, x, y, opacity, view);
    else if (camp.kind === 'young_ape') {
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(y - camp.y, x - camp.x));
      ctx.globalAlpha *= opacity;
      for (const d of [-1, 0, 1]) {
        const h = d * 12;
        fleck(ctx, 4, h, 24, -3, .46, '#ffdd93');
        fleck(ctx, 7, h - 1, 18, -2, .28, '#fff1c1');
      }
    } else if (camp.kind === 'overlord') drawClaws(ctx, x, y, Math.atan2(y - camp.y, x - camp.x), opacity, view);
    else {
      ctx.globalAlpha *= opacity;
      for (let i = 0; i < 5; i++) {
        ctx.translate(x, y);
        ctx.rotate(TAU / 5);
        ctx.translate(-x, -y);
        if (slam) {
          polygon(ctx, [x, y, x + 22, y - 8, x + 17, y, x + 45, y - 4, x + 12, y + 5, x + 16, y - 2], '#ffe5b8', '#6f4234');
        }
        const r = view.reduced ? 33 : 44 - opacity * 27;
        polygon(ctx, [x + r, y - 5, x + r + 7, y + 2, x + r - 3, y + 6], '#dc944e', INK);
      }
    }
  }
  ctx.restore();
}
