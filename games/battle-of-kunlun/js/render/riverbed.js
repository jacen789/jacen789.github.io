import { hashCoords } from '../../../../shared/rng.js';
import { halo, polygon, TAU } from './space.js';

// Four small variations per material. Only settled pigment is cached,
// never neighbouring stones, light, life, foam or a hidden shoreline.
const textures = new Map();
function impression(ctx, paint, r, seed) {
  let variants = textures.get(paint);
  if (!variants) textures.set(paint, variants = []);
  const i = seed & 3;
  const edge = Math.ceil(r * 1.29);
  let tile = variants[i];
  if (!tile) {
    variants[i] = tile = document.createElement('canvas');
    tile.width = tile.height = edge * 2;
    const g = tile.getContext('2d');
    g.translate(edge, edge);
    paint(g, r, 23 + i * 119);
  }
  ctx.drawImage(tile, -edge, -edge, edge * 2, edge * 2);
}

// The steep face is downstream. Irregular banks and scattered sediment
// break up the silhouette without advertising another imminent strike.
function lip(ctx, r, seed, y, color) {
  const pts = [];
  for (let i = 0; i < 29; i++) {
    const a = TAU * i / 29;
    const reach = r * (.94 + .05 * Math.sin(5 * a) + .18 * (hashCoords(seed, i, 711) - .5));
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

function basin(ctx, r, seed) {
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
}

function backwater(ctx, r, seed, t) {
  impression(ctx, basin, r, seed);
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
    polygon(ctx, cell, ['#d39d68ba', '#ceab7dcc', '#b58662b5', '#d4a674d1', '#c89c6fc9'][i++ % 5], '#ffdc9270', .004);
  }
  ctx.restore();
  grains(ctx, r, seed, '#69482c4a', 215);
  for (let n = 0; n < 23; n++) {
    const u = (hashCoords(seed, n, 178) - .5) * r * 1.65;
    const v = (hashCoords(seed, n, 269) - .5) * r * 1.65;
    const d = 9 + 38 * hashCoords(seed, n, 431);
    ctx.fillStyle = n % 2 ? '#78452a33' : '#ffe3ad4a';
    ctx.beginPath();
    ctx.moveTo(u - d, v);
    ctx.quadraticCurveTo(u, v - 5, u + d, v + 11);
    ctx.quadraticCurveTo(u, v + 1, u - d, v);
    ctx.fill();
  }
  ctx.restore();
  stones(ctx, r, seed, false);
}

// All three sections of a causeway share a floor of rough masonry.
// Seed each facet in world space so a broken section leaves a clean gap
// and the stones on the other two sections stay exactly where they were.
function slab(ctx, x, y, size, seed, lift) {
  const width = size * 1.24;
  const height = size * .82;
  const tint = hashCoords(seed, 2, 13);
  const top = [
    x - width, y - height * .31, x - width * .61, y - height * .92,
    x + width * (.31 + tint * .42), y - height * (.84 + tint * .22), x + width, y - height * .27,
    x + width * .9, y + height * .55, x + width * .2, y + height,
    x - width * .68, y + height * .84, x - width, y + height * .39,
  ];
  polygon(ctx, top.map((v, i) => i % 2 ? v + lift : v), '#584b44');
  polygon(ctx, top, tint < .21 ? '#8c9185' : tint < .54 ? '#c6b58d' : tint < .83 ? '#a99c7e' : '#dccfa4', '#675e4c', 1.3);
  polygon(ctx, [...top.slice(0, 6), top[4] - 4, top[5] + 3, top[2] + 1, top[3] + 3], '#fff3c97d');
  polygon(ctx, [...top.slice(6, 12), x + width * .61, y + height * .34], '#443c342e');
}

function strand(ctx, r, seed) {
  halo(ctx, 1, 4, r * 1.24, r * 1.31, '#24695a', .57);
  lip(ctx, r, seed, 6, '#76543bd4');
  lip(ctx, r, seed, 3, '#b89a65');
  lip(ctx, r * .95, seed, 0, '#dcb978');
  halo(ctx, 0, 0, r, r, '#fff1bf', .95);
  grains(ctx, r, seed, '#a8704090', 99);
  stones(ctx, r, seed, true);
}

function foundation(ctx, r, seed) {
  halo(ctx, 1, 4, r * 1.18, r * 1.22, '#164336', .56);
  lip(ctx, r, seed, 7, '#504538');
  lip(ctx, r, seed, 2, '#7e6b55');
  lip(ctx, r * .95, seed, 0, '#b39973');
  stones(ctx, r * 1.07, seed, false);
}

function pave(ctx, x, y, r, seed) {
  // Interleaved rows of small weathered stones continue across the joints.
  const first = Math.floor((y - r) / 21);
  for (let j = first; j <= first + 9; j++) {
    for (let i = Math.floor((x - r) / 31) - 1; i <= Math.ceil((x + r) / 31); i++) {
      const a = hashCoords(i, j, 82), b = hashCoords(i, j, 68);
      const dx = i * 31 + a * 8 + 15 * (j & 1) - x, dy = j * 21 + b * 7 - y;
      const d = dx * dx + dy * dy;
      if (d > (r - 9) ** 2) continue;
      const edge = d > (r - 28) ** 2;
      slab(ctx, dx, dy, (edge ? 8 : 12) + b * 4, i + j * 151, edge ? 6 : 4);
    }
  }
  grains(ctx, r * .92, seed, '#54473256', 67);
}

// Preserve the world-aligned paving grid across a joint. The pool holds
// at most both sides’ three 3-stone spans, also when the camera rotates.
const paving = [];
let nextStone = 0;
function layStone(ctx, tile, seed) {
  const { x, y, radius: r } = tile;
  let slab;
  for (const entry of paving) {
    if (entry.x === x && entry.y === y) { slab = entry.tile; break; }
  }
  if (!slab) {
    const entry = paving[nextStone] ??= { tile: document.createElement('canvas') };
    nextStone = (nextStone + 1) % 18;
    entry.x = x;
    entry.y = y;
    slab = entry.tile;
    slab.width = slab.height = (r + 12) * 2;
    const g = slab.getContext('2d');
    g.translate(r + 12, r + 12);
    pave(g, x, y, r, seed);
  }
  ctx.drawImage(slab, -r - 12, -r - 12);
}

// Only the visible sections meet here. In particular, a hidden shore
// cannot fill a missing joint in the part that the camera can see.
export function paintCrossing(ctx, tiles, view, branch) {
  const night = view.world?.weather?.night || 0;
  for (let layer = 0; layer < 3; layer++) for (const tile of tiles) {
    const { x, y, radius: r } = tile;
    const seed = Math.round(x + y);
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha *= Math.min(1, tile.life);
    if (layer === 0) impression(ctx, foundation, r, seed);
    else if (layer === 1) layStone(ctx, tile, seed);
    else {
      reeds(ctx, -33, 57, view.reduced ? 0 : view.time, .49);
      let near = 0;
      for (const z of tiles) {
        if (z !== tile && (z.x - x) ** 2 + (z.y - y) ** 2 < 146 * 146) near++;
      }
      if (near === 2) {
        ctx.save();
        ctx.translate(7, 18);
        ctx.scale(.72, .72);
        branch(ctx);
        ctx.restore();
      }
      if (night > 0) halo(ctx, 0, 0, r * 1.38, r * 1.45, '#132f50', night * .57);
    }
    ctx.restore();
  }
}

// A wash leaves paired remnants and a run of foam, never a flat
// traversable-looking deck. The river, reflections and fish show through.
function brokenSlabs(ctx, seed, t) {
  for (const sign of [-1, 1]) {
    const x = (hashCoords(seed, sign, 81) - .5) * 34;
    const y = sign * 48;
    halo(ctx, x, y + 3, 39, 19, '#123e40', .65);
    slab(ctx, x - 13, y, 9, seed + sign, 3);
    slab(ctx, x + 6, y + 3, 11, seed, 3);
    slab(ctx, x + 19, y - 3, 5, seed + sign, 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#acffeed1';
    ctx.beginPath();
    for (let i = -3; i <= 3; i++) {
      ctx.lineTo(x + i * 10, y + sign * (12 + Math.sin(i + 3 * t) * 3));
    }
    ctx.stroke();
  }
}

export function paintRiverbed(ctx, tile, view, branch) {
  const { x, y, radius: r, artId } = tile;
  const seed = Math.round(x + y);
  const t = view.reduced ? 0 : view.time;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha *= Math.min(1, tile.life) * .94;
  if (artId === 'breach') brokenSlabs(ctx, seed, t);
  else if (artId === 'backwater') backwater(ctx, r, seed, t);
  else if (artId === 'parched') impression(ctx, driedMud, r, seed);
  else {
    impression(ctx, strand, r, seed);
    reeds(ctx, -28, -39, t, .72);
    ctx.save();
    ctx.scale(.7, .7);
    branch(ctx);
    ctx.restore();
  }
  const night = view.world?.weather?.night || 0;
  if (night > 0) halo(ctx, 0, 0, r * 1.38, r * 1.45, '#132f50', night * .58);
  ctx.restore();
}
