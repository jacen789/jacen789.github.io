import { MOUNTAIN_PASSES } from '../core/mountain-passes.js';
import { VALLEY_MARGIN, WORLD_W } from '../core/constants.js';
import { RISE_SCALE, GROUND_SCALE } from '../core/valley.js';
import { hashCoords } from '../../../../shared/rng.js';
import { polygon } from './space.js';

// Same projected camera, crop origin and rounding as the Blender ground.
// The complete ridge already lives in the valley. Only stamp the cuts.
// After a repair the next terrain pass restores the exact original face.
const PHOTO = 416;
const span = WORLD_W + 2 * VALLEY_MARGIN;
const pixelX = span / 4096, pixelY = span / 3523;
const tiles = MOUNTAIN_PASSES.map(({ x, y }) => ({
  x: (Math.round((x + 8 + VALLEY_MARGIN) / pixelX) - PHOTO / 2) * pixelX - VALLEY_MARGIN,
  y: (Math.round((y - 32 + VALLEY_MARGIN) / pixelY) - PHOTO / 2) * pixelY - VALLEY_MARGIN,
}));

// Fragments fly along the fractured ridge and fall under gravity. On
// repair two streams converge on the joint without obscuring the path.
function chips(ctx, pass, open, t) {
  ctx.save();
  const { dx, dy, x, y } = pass;
  for (let i = 0; i < 17; i++) {
    const seed = hashCoords(i, pass.slot + 91);
    const p = (t - seed * .085) / (.36 + seed * .24);
    if (p <= 0 || p >= 1) continue;
    const sign = i % 2 ? 1 : -1;
    const along = sign * (open ? p : 1 - p) * (62 + 70 * seed);
    const side = (hashCoords(i, 6) - .5) * (open ? 86 : 45);
    const lift = (open ? 52 * (1 - p) : 62 * p) + (70 + seed * 280) * p * (1 - p);
    const a = x + dx * along - dy * side;
    const b = y + dy * along + dx * side - lift * RISE_SCALE / GROUND_SCALE;
    const r = (3 + seed * 7) * (1 - p * .53);
    ctx.globalAlpha = Math.min(.96, 4 * (1 - p));
    polygon(ctx, [a - r, b, a + r * .35, b - r, a + r, b + r * .37, a, b + r],
      i % 4 ? '#9d8361' : '#ffda84', '#423a33', 1.3);
    polygon(ctx, [a - r, b, a + r * .35, b - r, a + r * .53, b - r * .38], '#f9e8b8');
  }
  ctx.restore();
}

export function drawPasses(ctx, world, view, atlas) {
  const mask = world.openPasses || 0;
  const { passMotion: motion, time, inView, reduced } = view;
  const changed = motion?.mask != null && !reduced ? mask ^ motion.mask : 0;
  if (motion) motion.mask = mask;
  for (const pass of MOUNTAIN_PASSES) {
    const { bit, slot, x, y } = pass;
    const open = !!(mask & bit);
    if (changed & bit) motion.times[slot] = time;
    if (!inView(x, y, 342)) continue;
    if (open && atlas) {
      const tile = tiles[slot];
      ctx.drawImage(atlas, slot % 4 * PHOTO, (slot >> 2) * PHOTO, PHOTO, PHOTO,
        tile.x, tile.y, PHOTO * pixelX, PHOTO * pixelY);
    } else if (!open && view.survey) {
      // A low-bandwidth connection can still identify the active face.
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(pass.dy, pass.dx));
      ctx.strokeStyle = '#ffe5a6';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, -39);
      ctx.lineTo(8, -7);
      ctx.lineTo(-9, 6);
      ctx.lineTo(1, 38);
      ctx.stroke();
      ctx.restore();
    }
    const age = time - motion?.times[slot];
    if (age >= 0 && age < .7 && !reduced) chips(ctx, pass, open, age);
  }
}
