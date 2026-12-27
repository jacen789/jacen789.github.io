import { hashCoords } from '../../../../shared/rng.js';
import { halo, polygon, TAU } from './space.js';

// The steep face is downstream. Irregular banks and scattered sediment
// break up the silhouette without advertising another imminent strike.
function lip(ctx, r, seed, y, color) {
  const pts = [];
  for (let i = 0; i < 29; i++) {
    const a = TAU * i / 29;
    const reach = r * (.95 + .04 * Math.sin(5 * a) + .14 * (hashCoords(seed, i, 711) - .5));
    pts.push(Math.cos(a) * reach, y + Math.sin(a) * reach);
  }
  polygon(ctx, pts, color);
}

function stones(ctx, r, seed, sand) {
  for (let i = 0; i < 28; i++) {
    const angle = i * 2.4;
    const d = r * (sand ? .33 + .68 * hashCoords(seed, i, 781) : .8 + .19 * hashCoords(seed, i, 782));
    const x = d * Math.cos(angle), y = d * Math.sin(angle);
    const s = 1.8 + 5.4 * hashCoords(seed, i, 783);
    polygon(ctx, [x - s, y + s, x - s, y, x, y - s * .56, x + s, y, x + s, y + s * .61, x, y + s * 1.1], '#504538a9');
    polygon(ctx, [x - s, y, x, y - s * .73, x + s, y, x, y + s * .66],
      i % 3 === 0 ? '#b99768' : i % 2 ? '#eee0ab' : '#988873');
  }
}

// Sand washes over the last stone. A few low grains and wet facets
// keep the waterline legible without drawing a perfect ring around it.
function grains(ctx, r, seed, tint, count) {
  for (let i = 0; i < count; i++) {
    const a = i * 2.4, d = Math.sqrt(hashCoords(i, seed, 486)) * r;
    const x = d * Math.cos(a), y = d * Math.sin(a);
    const size = .8 + hashCoords(i, seed, 341) * 3;
    ctx.fillStyle = i % 3 ? tint : '#fff3cc66';
    ctx.fillRect(x, y, size * 1.83, size * .77);
  }
}

function reeds(ctx, x, y, t, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const sway = Math.sin(t * 1.7 + x) * 4;
  for (let k = 0; k < 8; k++) {
    const tip = k * 6 - 21 + sway;
    const height = k % 2 ? 16 + k : 36 - k;
    polygon(ctx, [0, 0, tip * .29, -13, tip, -height, 4 + tip * .3, -10, 4, 0],
      ['#225c46', '#96b548', '#417756', '#cfdb72'][k % 4]);
  }
  ctx.restore();
}

function backwater(ctx, r, seed, t) {
  halo(ctx, 0, 0, r * 1.33, r * 1.31, '#104e50', .64);
  lip(ctx, r, seed, -3, '#4d4531b0');
  const pool = ctx.createLinearGradient(0, -r, 0, r);
  pool.addColorStop(0, '#264e50ea');
  pool.addColorStop(.39, '#14768cf4');
  pool.addColorStop(.8, '#3fa99ee0');
  pool.addColorStop(1, '#78d6bbbe');
  lip(ctx, r * .96, seed, 3, pool);
  halo(ctx, -21, 43, r * .85, .53 * r, '#adf8cb', .33);
  grains(ctx, r * .91, seed, '#36786569', 22);
  stones(ctx, r, seed, false);
  for (let i = 0; i < 7; i++) {
    const x = Math.sin(i * 7 + t * .45) * r * .45, y = (i - 3) * r * .19;
    ctx.beginPath();
    ctx.moveTo(x - 14, y);
    ctx.quadraticCurveTo(x, y + 3, x + (i % 3 + 1) * 9, y - 1);
    ctx.strokeStyle = '#adeee9ab';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
  reeds(ctx, -r * .68, r * .48, t, 1);
  reeds(ctx, r * .5, -r * .64, t, .77);
  reeds(ctx, r * .78, -r * .38, t, .56);
}

// Clip irregular cells around scattered points once in local coordinates.
// A few large plates remain toward the centre, with finer cracks at the edge.
function clayCells() {
  const points = [];
  for (let i = 0; i < 87; i++) {
    const a = i * 2.4 + .4 * hashCoords(i, 4, 29);
    const r = (i / 70) ** .42 * (.89 + .22 * hashCoords(i, 49, 6));
    points.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return points.map(([a, b], i) => {
    let cell = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [p, q] of points) {
      const dx = p - a, dy = q - b;
      if (!(dx || dy) || !cell.length) continue;
      const mid = (p * p + q * q - a * a - b * b) / 2;
      const keep = [];
      let [u, v] = cell[cell.length - 1];
      for (const [x, y] of cell) {
        const start = u * dx + v * dy - mid;
        const end = x * dx + y * dy - mid;
        if ((start < 0) !== (end < 0)) {
          const f = start / (start - end);
          keep.push([u + f * (x - u), v + f * (y - v)]);
        }
        if (end < 0) keep.push([x, y]);
        u = x; v = y;
      }
      cell = keep;
    }
    const p = .028 + .083 * hashCoords(i, 66, 182);
    return cell.flatMap(([x, y]) => [x + p * (a - x), y + p * (b - y)]);
  }).filter(cell => cell.length >= 6);
}
let clay;

function driedMud(ctx, r, seed) {
  halo(ctx, 0, 1, r * 1.24, r * 1.27, '#8e5b34', .58);
  lip(ctx, r, seed, 3, '#74482eb5');
  const earth = ctx.createRadialGradient(-18, -14, 5, 0, 0, r);
  earth.addColorStop(0, '#dfb277e9');
  earth.addColorStop(.64, '#c89056e4');
  earth.addColorStop(1, '#987146bf');
  lip(ctx, r * .98, seed, 0, earth);
  ctx.save();
  ctx.clip();
  ctx.save();
  ctx.scale(r, r);
  ctx.rotate(.47);
  clay ??= clayCells();
  ctx.fillStyle = '#73412cca';
  ctx.fillRect(-1.1, -1.1, 2.2, 2.2);
  let i = 0;
  for (const cell of clay) {
    polygon(ctx, cell, ['#e0a971bb', '#deb482cc', '#c89362b5', '#dda265d1', '#d59f6fc9'][i++ % 5], '#ffdc9270', .004);
  }
  ctx.restore();
  grains(ctx, r, seed, '#69482c4a', 115);
  ctx.restore();
  stones(ctx, r, seed, false);
}

export function paintRiverbed(ctx, tile, view, branch) {
  const { x, y, radius: r, artId } = tile;
  const seed = Math.round(x + y);
  const t = view.reduced ? 0 : view.time;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha *= Math.min(1, tile.life) * .94;
  if (artId === 'backwater') backwater(ctx, r, seed, t);
  else if (artId === 'parched') driedMud(ctx, r, seed);
  else {
    halo(ctx, 1, 4, r * 1.24, r * 1.31, '#24695a', .57);
    lip(ctx, r, seed, 6, '#76543bd4');
    lip(ctx, r, seed, 3, '#b89a65');
    lip(ctx, r * .95, seed, 0, '#dcb978');
    halo(ctx, 0, 0, r, r, '#fff1bf', .95);
    grains(ctx, r, seed, '#a8704090', 99);
    stones(ctx, r, seed, true);
    reeds(ctx, -28, -39, t, .72);
    ctx.scale(.7, .7);
    branch(ctx);
  }
  ctx.restore();
}
