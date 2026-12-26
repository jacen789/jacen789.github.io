import { lairShape } from '../../../../shared/kunlun-diagram.js';
import { ARENA_NEUTRAL_CAMPS, ARENA_OBSTACLES, BOSS_WARNING_SECONDS } from '../core/constants.js';
import { GROUND_SCALE } from '../core/valley.js';
import { halo, polygon, stand } from './space.js';

const paths = new Map();
const recesses = new Map();

// Find the long face of the wall behind each public nest, in both
// projections. A resting beast can move, the cut in the wall cannot.
for (const camp of ARENA_NEUTRAL_CAMPS) {
  if (!camp.isBoss) continue;
  const wall = ARENA_OBSTACLES.find(w => Math.abs(w.x2 - w.x1) > 4 * Math.abs(w.y2 - w.y1) &&
    Math.hypot(w.x2 - camp.x, w.y2 - camp.y) < camp.leashDist);
  if (wall) recesses.set(camp.x, {
    x: wall.x1 * .42 + wall.x2 * .58, y: wall.y1 * .42 + wall.y2 * .58,
    angle: Math.atan(GROUND_SCALE * (wall.y2 - wall.y1) / (wall.x2 - wall.x1)),
    side: Math.sign(camp.y - wall.y2),
  });
}

export function drawLairMark(ctx, camp, x, y, radius, color) {
  const shape = lairShape(camp.kind);
  if (!shape) return;
  const d = camp.alive ? shape.open : shape.shut;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(radius / 18, radius / 18);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#081924';
  ctx.fillStyle = color || (camp.alive ? shape.light : '#92a5a7');
  ctx.lineWidth = 4.5;
  if (typeof Path2D !== 'undefined') {
    if (!paths.has(d)) paths.set(d, new Path2D(d));
    const path = paths.get(d);
    ctx.stroke(path);
    ctx.fill(path, 'evenodd');
  } else {
    // Legacy canvases distinguish a wide eye from a forked wing.
    const outline = camp.kind === 'tyrant'
      ? [-17, 0, 0, -10, 17, 0, 0, 10]
      : [-17, -10, 0, -3, 17, -10, 10, 3, 0, 10, -10, 3];
    if (!camp.alive) ctx.scale(1, .32);
    polygon(ctx, outline, ctx.fillStyle, ctx.strokeStyle, 4);
  }
  ctx.restore();
}

function reflection(ctx, face, color, time, strength) {
  ctx.save();
  ctx.translate(face.x, face.y);
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  for (let i = 0; i < 8; i++) {
    const t = (i * .125 + time * .32) % 1;
    const x = face.side * (t * 46 - 4) + 8 * Math.sin(t * 23 + time * 2);
    const y = face.side * (43 + 68 * t);
    const w = (1 - t) * (18 + 16 * Math.cos(t * 33 + time * 3));
    ctx.beginPath();
    ctx.moveTo(x - w, y + 1);
    ctx.lineTo(x + w, y - 1);
    ctx.lineWidth = 2 + (1 - t) * 3;
    ctx.globalAlpha = .65 * (1 - t) * strength;
    ctx.stroke();
  }
  ctx.restore();
}

export function drawLairReliefs(ctx, camps, view) {
  for (const camp of camps || []) {
    if (!camp.isBoss) continue;
    const face = recesses.get(camp.homeX ?? camp.x);
    if (!face || !view.inView(face.x, face.y, 145)) continue;
    const dragon = camp.kind === 'tyrant';
    const color = dragon ? '#ff9719' : '#45eaf5';
    const left = camp.respawnTimer ?? camp.firstSpawn;
    const light = camp.alive ? 1 : Math.max(0, 1 - left / BOSS_WARNING_SECONDS) * .66;
    const t = view.reduced ? 0 : view.time;
    if (light) reflection(ctx, face, color, t, light);
    ctx.save();
    stand(ctx, face.x, face.y, face.side < 0 ? 15 : 0);
    ctx.rotate(face.angle);
    // Two shoulders hold the carving in the courses of the wall.
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      polygon(ctx, [19,-21, 49,-17, 82,-24, 73,-6, 52,2, 61,6, 32,20, 16,13], '#203a3a', '#142e30', 3);
      polygon(ctx, [21,-21, 51,-19, 80,-24, 62,-13, 46,-11], '#9d9f72');
      polygon(ctx, [34,-10, 52,-10, 74,-18, 64,-8, 37,2], '#536b55');
      polygon(ctx, [36,6, 53,4, 29,19], '#57725e');
      if (light) {
        ctx.globalAlpha *= light * .82;
        polygon(ctx, [36,-7, 50,-6, 66,-13, 54,-3, 38,0], color);
      }
      ctx.restore();
    }
    polygon(ctx, [-49,-3, -27,-22, 5,-26, 29,-21, 49,-5, 26,15, 0,22, -26,16],
      '#1b3337', '#152a2f', 3);
    polygon(ctx, [-48,-3, -27,-22, 5,-26, 29,-21, 48,-5, 24,-15, 4,-19, -26,-14], '#71836c');
    polygon(ctx, [-43,2, 0,17, 38,3, 20,16, 1,23, -18,17], '#425a4c');
    if (light) halo(ctx, 0, -2, 74, 39, color, light * (.78 + .12 * Math.sin(t * 2.6)));
    let fill = light > 0 ? color : '#9caa85';
    if (camp.alive) {
      // Bright cut above, amber or aquamarine in the lower facets.
      fill = ctx.createLinearGradient(0, -17, 0, 17);
      fill.addColorStop(0, dragon ? '#ffae35' : '#26bccc');
      fill.addColorStop(.42, dragon ? '#fff8b0' : '#e5fffa');
      fill.addColorStop(1, dragon ? '#f4790a' : '#1cabc6');
    }
    drawLairMark(ctx, camp, 0, -2, 33, fill);
    ctx.restore();
  }
}
