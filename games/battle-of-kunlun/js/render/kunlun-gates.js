import { RISE_SCALE } from '../core/valley.js';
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
  const night = view.world.weather?.night || 0;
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
