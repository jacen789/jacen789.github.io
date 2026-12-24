import { hashCoords } from '../../../../shared/rng.js';
import { MECHA_PICKUP_TYPES, RIVER_BANKS, WORLD_W, WORLD_H, riverPoint, riverWidth } from '../core/constants.js';
import { GROUND_SCALE, RISE_SCALE, VALLEY_MARGIN } from '../core/valley.js';
import { drawProp, terrainSheet } from './sprites.js';
import { ALLY, ENEMY, SELF, INK, TAU, stand, caption, disk, gem, halo, polygon } from './space.js';

function drawFord(ctx, t) {
  // Two fish remain below cast outlines and footprints.
  ctx.save();
  ctx.translate(WORLD_W / 2, WORLD_H / 2);
  ctx.rotate(t * .39);
  for (let i = 0; i < 2; i++) {
    ctx.rotate(Math.PI);
    ctx.save();
    ctx.translate(44, 0);
    ctx.rotate(Math.sin(t * 2.3) * .09);
    ctx.fillStyle = i ? '#dcfff290' : '#005362a3';
    ctx.beginPath();
    ctx.moveTo(2, 31);
    ctx.bezierCurveTo(-14, 22, -21, 4, -4, -25);
    ctx.lineTo(-11, -42);
    ctx.lineTo(0, -36);
    ctx.lineTo(12, -39);
    ctx.lineTo(1, -24);
    ctx.bezierCurveTo(1, -10, 22, 18, 2, 31);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// Follow the two sculpted cascades at the ends of Weak Water. Quick
// downward glints and slow foam share a clock with the ford and stop when
// the player pauses. No particle state or randomness enters simulation.
function drawCascade(ctx, time, outlet) {
  const rise = RISE_SCALE / GROUND_SCALE;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 42; i++) {
    const t = (hashCoords(i, 12) + time * (.75 + .74 * hashCoords(i, 24))) % 1;
    const x = outlet ? 2621 + (i * 53) % 158 : -117 + (i * 37) % 204;
    const y = outlet ? 2787 + Math.sin(x / 27) * 5 + Math.sin(x / 9) * 1.7 : 23;
    if (i % 3) {
      const k = t * (.38 + .62 * t);
      const top = -91 - rise * (225 + Math.sin(x / 50) * 27);
      const u = outlet ? x + k * 60 : x + k * 22;
      const v = outlet ? y + k * (80 + rise * 225) : top + k * (-66 - top);
      ctx.globalAlpha = .48 * Math.sin(t * Math.PI);
      ctx.strokeStyle = '#d2fffb';
      ctx.lineWidth = 1.6 + i % 4;
      ctx.beginPath();
      ctx.moveTo(u, v);
      ctx.lineTo(u + (outlet ? 5 : 2) * (1 + t), v + 17 + t * 29);
      ctx.stroke();
    } else {
      ctx.globalAlpha = .67 * (1 - t);
      disk(ctx, x + (outlet ? 0 : 24), y + 14 * t - Math.sin(TAU * .5 * t) * 19,
        2 + 3 * t, '#dcfffa');
    }
  }
  ctx.restore();
}

// The simulation starts immediately even on a slow connection. Keep the
// banks, collision contours and lane visible until the full ground decodes.
function drawSurvey(ctx, world) {
  ctx.fillStyle = '#315951';
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  ctx.lineWidth = 220;
  ctx.strokeStyle = '#81928a';
  ctx.beginPath();
  ctx.moveTo(190, WORLD_H - 190);
  ctx.lineTo(WORLD_W - 190, 190);
  ctx.stroke();
  ctx.beginPath();
  for (const p of RIVER_BANKS) ctx.lineTo(p.x, p.y);
  ctx.fillStyle = '#238993';
  ctx.fill();
  ctx.lineCap = 'round';
  for (const o of world.obstacles) {
    ctx.lineWidth = o.r * 2;
    ctx.strokeStyle = '#172f37';
    ctx.beginPath();
    ctx.moveTo(o.x1, o.y1);
    ctx.lineTo(o.x2, o.y2);
    ctx.stroke();
  }
}

export function drawArenaDeck(ctx, w, view) {
  const { inView, time } = view;
  const margin = VALLEY_MARGIN;
  const sheet = terrainSheet();
  ctx.save();
  if (sheet) {
    ctx.drawImage(sheet, -margin, -margin, WORLD_W + margin * 2, WORLD_H + margin * 2);
    if (time && inView(0, -145, 228)) drawCascade(ctx, time, false);
    if (time && inView(2715, 2950, 228)) drawCascade(ctx, time, true);
  } else {
    drawSurvey(ctx, w);
  }
  if (inView(1400, 1400, 158)) drawFord(ctx, time);
  if (time) {
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#c8fff5a0';
    ctx.beginPath();
    for (let i = 0; i < 170; i++) {
      const u = (i * 193 + time * 39) % 3700 - 1850;
      const v = (hashCoords(i, 45) - .5) * riverWidth(u) * 1.75;
      const start = riverPoint(u, v);
      if (!inView(start.x, start.y, 26)) continue;
      const end = riverPoint(u + 13 + 11 * Math.sin(i + time * 2), v);
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
    }
    ctx.stroke();
  }
  for (const d of w.groundDecals || []) {
    if (!inView(d.x, d.y, d.radius)) continue;
    const frost = d.style === 'frost';
    const rem = d.life / d.maxLife;
    halo(ctx, d.x, d.y, d.radius, d.radius, frost ? '#8bdcfa' : '#232126', .34 * rem);
  }
  ctx.restore();
}

// A patch of tall reeds has a fixed footprint. The upper fronds part for
// players standing inside it. Hidden enemies are never passed to this layer.
function drawReeds(ctx, b, local, time) {
  const inside = local && !local.dead && Math.hypot(local.x - b.x, local.y - b.y) < b.r;
  ctx.save();
  halo(ctx, b.x, b.y, b.r * 1.3, b.r * 1.3, '#09251d', .76);
  if (inside) disk(ctx, b.x, b.y, b.r, '#18463758', '#c8ffcda3', 1.6);
  stand(ctx, b.x, b.y);
  ctx.globalAlpha = inside ? .45 : 1;
  if (time) ctx.transform(1, 0, Math.sin(b.y + time * 1.75) * .022, 1, 0, 0);
  if (!drawProp(ctx, b.id % 2, b.r / 90)) {
    ctx.scale(1, GROUND_SCALE);
    disk(ctx, 0, 0, b.r, '#27543b', '#b3ce75', 2);
  }
  ctx.restore();
}

export function drawFieldObjects(ctx, w, view) {
  const { inView, local, team, time } = view;
  for (const b of w.bushes) if (inView(b.x, b.y, 180)) drawReeds(ctx, b, local, time);
  for (const f of w.fountains) {
    if (!inView(f.x, f.y, f.r + 110)) continue;
    const safe = f.team === team;
    const color = safe ? '#76ffe4' : ENEMY;
    ctx.save();
    disk(ctx, f.x, f.y, f.r, safe ? '#3af7c628' : '#ea342927', color, 3);
    for (let i = 0; i < 3; i++) {
      const p = (i / 3 + time * .44) % 1;
      ctx.globalAlpha = (1 - p) * .85;
      disk(ctx, f.x, f.y, f.r * (.3 + p * .7), null, color, 2);
    }
    ctx.globalAlpha = 1;
    stand(ctx, f.x, f.y, 15);
    caption(ctx, safe ? '归泉' : '禁地', 0, 0, '#fffbe0', 19);
    ctx.restore();
  }
  for (const node of [...w.boostRings, ...w.portals]) {
    if (!inView(node.x, node.y, 120)) continue;
    const locked = node.cd > 0;
    const gate = Boolean(node.color);
    const color = locked ? '#9bacb6' : gate ? SELF : ALLY;
    ctx.save();
    halo(ctx, node.x, node.y, 65, 62, INK, .75);
    stand(ctx, node.x, node.y);
    if (locked) ctx.globalAlpha *= .67;
    if (!drawProp(ctx, gate ? 2 : 3)) disk(ctx, 0, 0, node.r, '#142e39a8', color);
    ctx.globalAlpha = 1;
    if (gate) {
      if (!locked) {
        const lift = -40 + Math.sin(time * 3) * 3;
        const tint = node.id ? '#ffb657' : '#46e2f7';
        halo(ctx, 0, -40, 38, 29, tint, .98);
        gem(ctx, 0, lift, 8, 15, tint);
        for (let i = 0; i < 6; i++) {
          const a = i * TAU / 6 + time * 1.25;
          disk(ctx, 25 * Math.cos(a), 19 * Math.sin(a) - 40, i % 2 ? 1 : 2, '#fffbcd');
        }
      }
    } else if (!locked) {
      ctx.translate(0, -8);
      halo(ctx, 0, 0, 28, 16, '#1295b7', .6);
      for (const k of [-11, 0, 11]) {
        ctx.globalAlpha = time ? .8 + .2 * Math.cos(time * 5 - k / 8) : 1;
        polygon(ctx, [k - 5, -9, k + 6, 0, k - 5, 9, k, 0], color);
      }
    }
    if (locked) caption(ctx, String(Math.ceil(node.cd)), 0, gate ? -35 : -10, '#fff', 16);
    ctx.restore();
  }
  for (const pe of w.pendingSpawns || []) {
    if (inView(pe.x, pe.y)) disk(ctx, pe.x, pe.y, 26 + 4 * Math.sin(time * 4), null, SELF);
  }
  for (const orb of w.energyOrbs || []) {
    if (!inView(orb.x, orb.y, 50)) continue;
    const kind = orb.kind || (orb.isDrop ? 'salvage' : 'repair');
    const spec = MECHA_PICKUP_TYPES[kind] || MECHA_PICKUP_TYPES.repair;
    const col = orb.color || spec.color;
    const small = orb.isDrop || kind === 'salvage';
    ctx.save();
    if (small) ctx.globalAlpha = Math.min(1, .2 + (orb.life ?? 4) / 4);
    halo(ctx, orb.x, orb.y, small ? 12 : 20, small ? 10 : 15, INK, .6);
    stand(ctx, orb.x, orb.y, (small ? 10 : 18) + Math.sin(time * 3 + (orb.phase || 0)) * 2.4);
    if (small) gem(ctx, 0, 0, 6, 9, col);
    else {
      halo(ctx, 0, 0, 32, 32, col, .7);
      disk(ctx, 0, 0, 15, INK, col, 2.4);
      if (kind === 'shield') polygon(ctx, [-8, -6, 0, -9, 8, -6, 6, 4, 0, 9, -6, 4], col);
      else if (kind === 'overdrive') polygon(ctx, [1, -10, -8, 1, 0, 1, -3, 10, 8, -2, 3, -2], col);
      else if (kind === 'coolant') polygon(ctx, [-7, -9, 7, -9, -5, 9, 5, 9], col);
      else {
        ctx.fillStyle = '#9bffd1';
        ctx.fillRect(-2.5, -9, 5, 18);
        ctx.fillRect(-9, -2.5, 18, 5);
      }
    }
    ctx.restore();
  }
}
