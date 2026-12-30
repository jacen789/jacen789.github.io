import { GROUND_SCALE, RISE_SCALE } from '../core/valley.js';
import { drawSanctuary, GATE_TILE, gatePixels } from './sprites.js';
import { halo, polygon } from './space.js';

// Projected anchors on the 300-unit Blender tiles, from the centre of the
// footprint. Tile yaw is -0.16 rad for the local team and +0.16 for the foe.
const gates = {
  outer: { height: 160, post: 46, span: .92 },
  inner: { height: 204, post: 49, span: 1 },
  high: { height: 241, post: 52, span: 1.05 },
};
const gate = s => gates[s.role] || gates.outer;
export const beaconHeight = s => s.kind === 'base' ? 8 : gate(s).height * RISE_SCALE + 6;
export const beaconX = (s, enemy) => (enemy ? -1 : 1) * (s.kind === 'base' ? 12 : 2);

function eye(ctx, x, y, side, color, strength) {
  halo(ctx, x, y, 15, 10, color, strength);
  polygon(ctx, [x - side * 4, y, x + side * 5, y - 2.3, x + side * 3, y + 1.5, x, y + 1.8], '#fff9b3');
}

// The eight side faces remain still. The main face lights on a real lock.
// A pair of golden clasps at the threshold marks a siege wave, not a timer.
function guardian(ctx, s, enemy, view, exposed, color) {
  const { height, post, span } = gate(s);
  const night = view.light ?? view.world.weather?.night ?? 0;
  const direction = enemy ? -1 : 1;
  const armed = !s.obscured && (s.lockedTargetId != null || s.laserBeamTimer > 0);
  const hit = !s.obscured && s.hitFlashTimer > 0;
  const x = beaconX(s, enemy);
  const y = -beaconHeight(s);
  if (hit || armed) {
    const heat = Math.min(3, s.targetHeatStacks || 0);
    const glow = hit ? '#fff4b3' : armed && heat > 1 ? '#ff9d40' : color;
    halo(ctx, x, y, hit ? 40 : 24, 24, glow, hit ? .76 : .65);
    eye(ctx, x - 8 * span, y + 8 + direction, -1, glow, .88);
    eye(ctx, x + 8 * span, y + 8 - direction, 1, glow, .88);
  }
  if (night || exposed) {
    for (const side of [-1, 1]) {
      const px = side * post + 9 * direction;
      const py = 50 - (height - 108) * RISE_SCALE - side * direction * 6.7;
      if (night) {
        halo(ctx, px, py, 22, 28, '#ffa137', .84 * night);
        halo(ctx, px, py, 9, 13, '#ffe792', night);
      }
      if (exposed) {
        const edge = side * 30 + direction * 8;
        const foot = 27 - side * direction * 4;
        halo(ctx, edge, foot, 34, 16, '#ffae39', .72);
        polygon(ctx, [edge - side * 18, foot, edge + side * 9, foot - 3, edge + side * 14, foot - 14,
          edge + side * 16, foot + 2, edge + side * 1, foot + 6], '#ffe38b', '#724121');
      }
    }
  }
}

function treeGrain(ctx, s, enemy, view, shielded, color) {
  const x = beaconX(s, enemy);
  const y = -beaconHeight(s);
  const t = view.reduced ? 0 : view.time;
  const hit = s.obscured ? 0 : Math.min(1, (s.hitFlashTimer || 0) / .22);
  halo(ctx, x, y, 31, 36, hit ? '#ffeeb5' : shielded ? color : '#ff9f40',
    hit ? 1 : .42 + .1 * Math.cos(t * 2));
  if (shielded) {
    // Twin grain husks close around the seed. Losing a whole lane
    // permanently removes them, even if another gate is still alive.
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(side, 1);
      polygon(ctx, [0, 33, 14, 13, 23, -9, 21, -29, 33, -17, 32, 4, 21, 20],
        color, '#fff0ad', 2);
      polygon(ctx, [4, 28, 23, 1, 30, -15, 24, 6], '#fff8d6');
      ctx.restore();
    }
  }
  if (!hit || view.reduced) return;
  const u = 1 - hit;
  for (let i = -2; i <= 2; i++) {
    const px = -13 + i * (8 + u * 26);
    const py = -143 + u * u * 88 - Math.sin(u * 3.14) * (1 + i * i) * 5;
    ctx.save();
    ctx.globalAlpha *= hit;
    ctx.translate(px, py);
    ctx.rotate(i + u * 4);
    polygon(ctx, [-4, -5, 2, -3, 4, 5, -1, 3], '#ffdf66', '#fff9c0');
    ctx.restore();
  }
}

export function drawGuardLights(ctx, s, enemy, view, exposed, shielded, color) {
  if (s.destroyed || s.hp <= 0) return;
  if (s.kind === 'base') treeGrain(ctx, s, enemy, view, shielded, color);
  else guardian(ctx, s, enemy, view, exposed, color);
}

// Dim the whole strip so a crossing cannot look like lost health.
// Only quiet friendly gates yield to other passers-by. Engaged targets
// keep enough contrast to judge their remaining health over the pilot.
export function objectiveOpacity(view, strip, quiet) {
  let opacity = 1;
  for (const box of view.bars) {
    if (!box.body || box.body.parentId || (!quiet && box.body !== view.local)) continue;
    const dx = Math.max(0, Math.abs(strip.x - box.x) / view.textScale - strip.halfWidth);
    const dy = Math.abs((strip.y - box.y) / view.textScale + 3);
    const gap = Math.max(dx / box.halfWidth, dy / Math.max(box.above, box.below));
    opacity = Math.min(opacity, Math.max(0, (gap - .42) / .78));
  }
  return quiet ? opacity : .32 + .68 * opacity;
}

// Anchored to the same posts and grain as the painted architecture, so
// the roof cutout also removes smoke and cracks in front of the pilot.
export function drawWear(ctx, s, enemy, view) {
  const grain = s.kind === 'base';
  if (s.obscured || s.destroyed || !(s.hp > 0 && s.hp < s.maxHp * (grain ? .3 : .5))) return;
  const sign = enemy ? -1 : 1;
  const t = view.reduced ? 0 : view.time;
  ctx.save();
  if (grain) ctx.translate(sign * 6, -74);
  else ctx.translate(sign * (gate(s).post + 9), 29 - (gate(s).height - 108) * RISE_SCALE);
  ctx.scale(sign, 1);
  const ink = grain ? '#fff0ad' : '#ff973f';
  halo(ctx, 0, 0, grain ? 29 : 17, 34, grain ? '#ffdf72' : '#ff9c34', .55 + .12 * Math.sin(t * 2));
  ctx.beginPath();
  ctx.moveTo(-8, -21);
  ctx.lineTo(4, -9);
  ctx.lineTo(-3, -3);
  ctx.lineTo(6, 6);
  ctx.lineTo(2, 20);
  ctx.moveTo(6, 6);
  ctx.lineTo(15, 3);
  ctx.strokeStyle = '#411d14';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.9;
  ctx.stroke();
  if (!view.reduced && (view.cinema || view.detail && !view.crowded)) {
    for (let i = 0; i < (grain ? 6 : 4); i++) {
      const age = (t * (grain ? .32 : .43) + i * .27) % 1;
      const opacity = Math.sin(age * Math.PI);
      if (grain) {
        const x = Math.sin(i * 5 + age * 6) * 16 + 25 * age + (i - 2) * 22;
        ctx.save();
        ctx.translate(x, -52 + 161 * age);
        ctx.rotate(Math.sin(t * 2.4 + i) + i + age * 3);
        ctx.globalAlpha *= opacity;
        ctx.beginPath();
        ctx.moveTo(-9, 0);
        ctx.quadraticCurveTo(0, -7, 8, 1);
        ctx.quadraticCurveTo(-2, 5, -9, 0);
        ctx.fillStyle = i % 2 ? '#ffe687' : '#ffbc34';
        ctx.fill();
        ctx.restore();
      } else {
        const x = 18 * age + Math.sin(t * 2 + i) * 6;
        const y = -98 * age;
        const size = 9 + age * 22;
        halo(ctx, x, y, size, size * 1.32, '#3d3836', opacity * .57);
        halo(ctx, x - 6, y + 6, size * .66, size, '#d8c9ab', opacity * .28);
        halo(ctx, x + 4, y * .53, 3, 5, '#ff9c34', opacity);
      }
    }
  }
  ctx.restore();
}

function paintGate(ctx, s, view, red, exposed, shielded, color) {
  const base = s.kind === 'base';
  const ruined = s.destroyed || s.hp <= 0;
  if (drawSanctuary(ctx, red ? 1 : 0, s, ruined)) {
    drawGuardLights(ctx, s, red, view, exposed, shielded, color);
  } else {
    // Loading or degraded mode still distinguishes the crop from a gate.
    if (base) {
      polygon(ctx, [0, 14, -39, -42, -10, -30, 0, -80, 10, -30, 39, -42], ruined ? '#545e6f' : color);
    } else {
      polygon(ctx, [-46, 18, -46, -52, 0, -70, 46, -52, 46, 18, 20, 18, 20, -32, -20, -32, -20, 18],
        ruined ? '#545e6f' : color);
    }
  }
  drawWear(ctx, s, red, view);
}

// Reuse one tile in the projection of the building. A soft cutout
// keeps the pilot readable. A whole wave passing behind the gate
// should leave the roof intact.
let roof;
function clearRoof() {
  const pixels = gatePixels() || GATE_TILE.size;
  if (!roof) {
    const sheet = document.createElement('canvas');
    sheet.width = sheet.height = pixels;
    roof = sheet.getContext('2d');
  }
  if (!roof || roof.isContextLost?.()) return null;
  if (roof.canvas.width !== pixels) roof.canvas.width = roof.canvas.height = pixels;
  roof.clearRect(0, 0, pixels, pixels);
  roof.save();
  const ratio = pixels / GATE_TILE.size;
  roof.scale(ratio, ratio);
  roof.translate(-GATE_TILE.left, -GATE_TILE.top);
  return roof;
}

// Reuse the intact wood above its ruin, in the gate's own depth plane.
// The two halves pivot out from the same jagged cut before falling.
function splitTree(ctx, s, red, time) {
  const t = Math.min(1, Math.max(0, time - .42) / .97);
  if (t === 1) return;
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * (12 * t + 26 * t * t), 52 * t * t);
    ctx.rotate(side * (.08 * t + .54 * t * t));
    ctx.globalAlpha *= 1 - t ** 3;
    ctx.beginPath();
    ctx.moveTo(0, -205);
    ctx.lineTo(-11, -124);
    ctx.lineTo(12, -96);
    ctx.lineTo(-7, -66);
    ctx.lineTo(3, -36);
    ctx.lineTo(0, 25);
    ctx.lineTo(side * 151, 25);
    ctx.lineTo(side * 151, -205);
    ctx.clip();
    drawSanctuary(ctx, red ? 1 : 0, s, false);
    ctx.restore();
  }
}

export function drawGate(ctx, s, view, red, exposed, shielded, color) {
  if (view.world.finale && s.kind === 'base' && view.world.finale.base.team === s.team) {
    paintGate(ctx, s, view, red, exposed, shielded, color);
    splitTree(ctx, s, red, view.world.finale.time);
    return;
  }
  let layer;
  if (!s.destroyed && s.hp > 0) for (const actor of view.behindGate || []) {
    const { target: unit, size: scale } = actor;
    const x = unit.x - s.x;
    const y = (unit.y - s.y) * GROUND_SCALE - actor.height * RISE_SCALE;
    if (Math.abs(x) > 160 || y < (s.role === 'outer' ? -160 : -214)) continue;
    if (!layer) {
      layer = clearRoof();
      if (!layer) break;
      paintGate(layer, s, view, red, exposed, shielded, color);
      layer.globalCompositeOperation = 'destination-out';
    }
    const reveal = actor.self ? .53 : .18;
    halo(layer, x, y - 29 * scale, 84 * scale, 79 * scale, '#000000', reveal);
  }
  if (layer) {
    layer.restore();
    const { left, top, size } = GATE_TILE;
    ctx.drawImage(layer.canvas, left, top, size, size);
  } else {
    paintGate(ctx, s, view, red, exposed, shielded, color);
  }
}
