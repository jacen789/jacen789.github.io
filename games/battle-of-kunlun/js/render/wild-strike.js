import { waveConnected, WILD_IMPACT_SECONDS, WILD_STRIKES } from '../core/wild-strike.js';
import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { disk, ENEMY, halo, INK, polygon, stand, TAU, telegraph } from './space.js';

// A capsule for a swept path, a circle for a single impact. The rim is
// stationary. A moving feather or descending claws time the impact.
export function drawWildWarning(ctx, camp, view) {
  // The drawing buffer can be several times wider than the display.
  // Scale the ink, never the footprint or the time to impact.
  const ink = Math.max(1, Math.min(2, .56 / (view.cssScale || 1)));
  if (camp.aoeWindup > 0) {
    ctx.save();
    ctx.translate(camp.x, camp.y);
    ctx.scale(ink, ink);
    telegraph(ctx, 0, 0, camp.aoeRadius / ink, true, 1 - camp.aoeWindup / (camp.aoeWindupDur || .85));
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
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dy, dx));
  if (camp.kind === 'heluo') {
    drawCrest(ctx, length, radius, progress, ink, !view.world || waveConnected(view.world, camp));
    ctx.restore();
    return;
  }
  if (WILD_STRIKES[camp.kind].field) {
    drawUplift(ctx, radius, camp.kind === 'flood_ape', progress, ink);
    ctx.restore();
    return;
  }
  const path = r => {
    ctx.beginPath();
    if (line) {
      ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
      ctx.arc(-length, 0, r, Math.PI / 2, 1.5 * Math.PI);
      ctx.closePath();
    } else ctx.arc(0, 0, r, 0, TAU);
  };
  path(radius);
  ctx.fillStyle = '#f44c303b';
  ctx.fill();
  ctx.strokeStyle = '#35191acc';
  const rim = (camp.parentId ? 2.1 : 3.5) * ink;
  ctx.lineWidth = rim + 2.5 * ink;
  ctx.stroke();
  ctx.strokeStyle = remaining < .15 ? '#ffe5ae' : ENEMY;
  ctx.lineWidth = rim;
  ctx.stroke();
  // Keep one edge. Let the approaching stroke hit the locked point.
  const t = Math.max(0, Math.min(1, progress));
  if (line) {
    const tip = camp.kind === 'tyrant' ? -length * (1 - t) : 0;
    const fall = Math.min(35, length * t + radius * .55);
    for (const side of [-1, 1]) {
      polygon(ctx, [tip - fall, side * 14, tip, 0, tip - fall * .52, side * 14], '#ffefbe', '#5a2122ba', 1.6);
    }
  } else {
    ctx.rotate(-.42);
    const offset = radius * .67 * (1 - t);
    const span = radius * .27;
    for (let i = -1; i <= 1; i++) {
      const y = i * span;
      polygon(ctx, [-offset - span, y + 1, -offset + span, y - 4, -offset + span * .25, y + 4],
        '#ffefbe', '#5a2122ba', 1.6);
    }
  }
  ctx.restore();
}

// A locked wake or a pair of furrows advances only during the wind-up.
// The four short edges bound damage. The gentler ground left after the
// strike extends farther, with no second hit.
// Two banks of foam describe the width of the strike. Warm edges
// advance towards the fixed tip and vanish when the waterway is cut.
function drawCrest(ctx, length, radius, t, ink, flowing) {
  const lead = -length * (1 - t);
  if (flowing) {
    ctx.beginPath();
    ctx.moveTo(-length, -radius);
    ctx.lineTo(0, -radius);
    ctx.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(-length, radius);
    ctx.arc(-length, 0, radius, Math.PI / 2, 1.5 * Math.PI);
    ctx.fillStyle = '#f3573733';
    ctx.fill();
  }
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(1, side);
    if (flowing) {
      ctx.lineWidth = 3.2 * ink;
      ctx.strokeStyle = t > .74 ? '#ffdeb1' : '#ff8560';
      ctx.beginPath();
      ctx.moveTo(-length, radius);
      ctx.lineTo(0, radius);
      ctx.arc(0, 0, radius, Math.PI / 2, .17, true);
      ctx.stroke();
      const end = Math.min(radius * .62, lead + 18);
      polygon(ctx, [-length, radius * .8, end, radius * .89, end + 6, radius * .62,
        end - 4, radius * .71, lead - 9, radius * .46], '#59d9faad', '#f0fffc', 1.5 * ink);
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

function drawUplift(ctx, radius, water, t, ink) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  disk(ctx, 0, 0, radius, '#f5523640');
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = i * TAU / 4 + .22;
    ctx.moveTo(Math.cos(a) * radius, Math.sin(a) * radius);
    ctx.arc(0, 0, radius, a, a + 1.06);
  }
  ctx.strokeStyle = '#572922';
  ctx.lineWidth = 6.4 * ink;
  ctx.stroke();
  ctx.strokeStyle = t > .8 ? '#fff1ac' : ENEMY;
  ctx.lineWidth = 3.5 * ink;
  ctx.stroke();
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

function flingBank(ctx, camp, x, y, t, view) {
  const water = camp.kind === 'flood_ape';
  const a = Math.atan2(y - camp.y, x - camp.x);
  const v = view.reduced ? .48 : t;
  ctx.save();
  ctx.globalAlpha *= 1 - t * t;
  // Each fragment leaves the ground plane and falls back onto its own
  // shadow. The mouth of the spray always faces away from the caster.
  for (let k = 0; k < (view.crowded ? 4 : 8); k++) {
    const angle = a + (k - 3.5) * .71;
    const r = 11 + (46 + k % 3 * 13) * v;
    const u = x + Math.cos(angle) * r, w = y + Math.sin(angle) * r;
    const height = 4 * v * (1 - v) * (water ? 58 : 40) * (.54 + .18 * (k % 4));
    const d = k % 2 ? 6 : 9;
    disk(ctx, u, w, d * .74, '#14312e59');
    ctx.save();
    stand(ctx, u, w, height);
    ctx.rotate(angle + (water ? -.4 : v * 2.6));
    if (water) {
      polygon(ctx, [-15,0, 1,-6, 10,-2, 7,4, -2,5], '#4dcfdc', '#ceffff', 1.9);
    } else {
      polygon(ctx, [-d,1, -2,-d, d,-3, d,6, -2,8], '#a86337', '#673c2a', 2);
      polygon(ctx, [-d,1, -2,-d, d,-3, 0,2], '#ffe2a0');
    }
    ctx.restore();
  }
  ctx.restore();
}

// Keep the falling stone legible over the melee. Only its shadow can
// land under a body, a gate or a ridge. A close slam has no flight.
export function stageWildStone(ctx, camp, view) {
  if (camp.kind !== 'red_buff' || view.reduced || !(camp.strike?.remaining > 0)) return;
  const { x, y, remaining } = camp.strike;
  const { windup, reach } = WILD_STRIKES.red_buff;
  const t = 1 - remaining / windup;
  if (t <= .16 || Math.hypot(x - camp.x, y - camp.y) <= reach + 25) return;
  const u = (t - .16) / .84;
  const sx = camp.x + u * (x - camp.x), sy = camp.y + u * (y - camp.y);
  disk(ctx, sx, sy, 10, '#1420278c');
  return { sx, sy, u };
}

function drawStone(ctx, { sx, sy, u }) {
  stand(ctx, sx, sy, 47 * (1 - u) + 86 * 4 * u * (1 - u));
  ctx.rotate(4 * u);
  polygon(ctx, [-10, -4, -5, -12, 7, -9, 12, 1, 5, 10, -7, 9], '#6f4234', '#ffe3a2', 2);
  polygon(ctx, [-10, -4, -5, -12, 7, -9, 2, -1], '#efb36a');
}

// The same locked path carries a fan from the adult or one flight
// feather from the young. Shadows stay inside the true damage strip.
function drawQuills(ctx, camp, x, y, flight, fade) {
  const dx = x - camp.x, dy = y - camp.y;
  const length = Math.max(1, Math.hypot(dx, dy));
  const lift = camp.parentId ? 28 : 42;
  const peak = camp.parentId ? 16 : 23;
  const height = (1 - flight) * (lift + peak * 4 * flight);
  const fall = (lift + peak * 4 * (2 * flight - 1)) * RISE_SCALE;
  const fan = camp.parentId ? 0 : 1;
  for (let i = -fan; i <= fan; i++) {
    const spread = i * (21 * flight + fade * 6);
    const sx = camp.x + dx * flight - dy / length * spread;
    const sy = camp.y + dy * flight + dx / length * spread;
    const size = i || camp.parentId ? .75 : 1;
    ctx.save();
    ctx.globalAlpha *= 1 - fade;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.scale(size, size);
    polygon(ctx, [-30, 0, -14, -5, 0, 0, -18, 5], '#15252766');
    ctx.restore();
    stand(ctx, sx, sy, height);
    ctx.rotate(Math.atan2(dy * GROUND_SCALE + fall, dx) + i * (.13 + fade * .32));
    ctx.scale(size, size);
    ctx.lineJoin = 'round';
    polygon(ctx, [0, 0, -13, -7, -28, -8, -23, -4, -39, -5, -29, 1, -34, 7, -15, 5],
      '#78dce7', '#154b65', 2);
    polygon(ctx, [0, 0, -13, -7, -28, -8, -23, -4, -39, -5, -25, 0], '#effffe');
    polygon(ctx, [0, 0, -13, -2, -34, 1, -15, 1], '#ffecad');
    ctx.restore();
  }
}

function drawFire(ctx, camp, x, y, opacity) {
  const dx = x - camp.x, dy = y - camp.y;
  const lift = 80 * RISE_SCALE / GROUND_SCALE;
  ctx.translate(camp.x, camp.y - lift);
  ctx.rotate(Math.atan2(dy + lift, dx));
  const reach = Math.hypot(dx, dy + lift);
  ctx.globalAlpha *= opacity;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(reach * .5, side * 24, reach, 0);
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#ffa23d99';
    ctx.stroke();
  }
  polygon(ctx, [0, 0, reach * .67, -9, reach, 0, reach * .67, 9], '#ffffce', '#ffa23d');
}

function drawClaws(ctx, x, y, angle, opacity) {
  ctx.translate(x, y);
  ctx.rotate(angle - .35);
  ctx.globalAlpha *= opacity;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(-46, i * 22 - 8);
    ctx.quadraticCurveTo(0, i * 22 + 12, 57, i * 22 - 3);
    ctx.quadraticCurveTo(3, i * 22 + 32, -46, i * 22 - 8);
    ctx.fillStyle = '#f8fff1';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#46daf5';
    ctx.stroke();
  }
}

export function drawWildRelease(ctx, camp, view, stone) {
  const { x, y, remaining } = camp.strike;
  const { radius, line, windup, reach } = WILD_STRIKES[camp.kind];
  if (camp.kind === 'heluo') {
    if (remaining > 0) return;
    ctx.save();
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
    const t = 1 - remaining / windup;
    if (line && camp.kind !== 'tyrant' && !view.reduced && t > .2) {
      drawQuills(ctx, camp, x, y, (t - .2) / .8, 0);
    } else if (stone) {
      drawStone(ctx, stone);
    } else {
      const h = camp.isBoss ? 40 : camp.parentId ? 15 : 22;
      const size = camp.parentId ? 6 + t * 12 : 12 + t * 20;
      halo(ctx, camp.x, camp.y - h, size, size, camp.accent, .74);
    }
  } else {
    const opacity = Math.max(0, 1 + remaining / WILD_IMPACT_SECONDS);
    ctx.globalAlpha *= view.crowded ? .74 : 1;
    halo(ctx, x, y, radius * 1.22, radius, camp.accent, opacity);
    if (camp.kind === 'tyrant') drawFire(ctx, camp, x, y, opacity);
    else if (line) drawQuills(ctx, camp, x, y, 1, 1 - opacity);
    else if (camp.kind === 'young_ape') {
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(y - camp.y, x - camp.x));
      ctx.globalAlpha *= opacity;
      for (const d of [-1, 0, 1]) {
        const h = d * 12;
        polygon(ctx, [-18, h, 14, h - 4, 24, h, 12, h + 2], '#fff1c1', '#643727');
      }
    }
    else if (WILD_STRIKES[camp.kind].field) flingBank(ctx, camp, x, y, 1 - opacity, view);
    else if (camp.kind === 'overlord') drawClaws(ctx, x, y, Math.atan2(y - camp.y, x - camp.x), opacity);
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
