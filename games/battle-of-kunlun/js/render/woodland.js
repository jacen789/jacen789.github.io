import { hashCoords } from '../../../../shared/rng.js';
import { FLOWER, RIPE } from '../core/reeds.js';
import { disk, polygon } from './space.js';

// Three depths of complete, rooted boughs. Blossom, fruit and snow
// share the same twig tips and follow the branches as they bend.
const plates = [];
const greens = ['#102e29', '#164438', '#23553a', '#316a3e', '#518748', '#80aa53', '#b6c766'];

// Close the vector drawing once. Replaying hundreds of individual
// leaves through each visible layer is costly on software canvases.
function surface(width, height) {
  if (typeof OffscreenCanvas === 'function' && OffscreenCanvas.prototype.transferToImageBitmap) {
    const tile = new OffscreenCanvas(width, height);
    if (tile.getContext('2d')) return tile;
  }
  const tile = document.createElement('canvas');
  tile.width = width;
  tile.height = height;
  return tile;
}

function texture(tile) {
  // Embedded browsers can expose the API but decline the transfer.
  try { return tile.transferToImageBitmap?.() ?? tile; }
  catch { return tile; }
}

function sheet() {
  const tile = surface(312, 198);
  const c = tile.getContext('2d');
  c.scale(1.5, 1.5);
  c.translate(104, 126);
  return tile;
}

function crown(ink, flowers, fruit, snow, x, top, radius, seed) {
  ink.save();
  ink.translate(x, top);
  // A dark core, projecting lobes and pairs of lighter leaves on
  // the upward side. Never generate a random shape in the draw loop.
  for (let i = 0; i < 42; i++) {
    const a = i * 2.4, d = radius * Math.sqrt(i / 52);
    const dx = Math.cos(a) * d, dy = Math.sin(a) * d * .7;
    disk(ink, dx, dy, radius * (.25 + .17 * hashCoords(seed, i)), dy < 0 ? greens[2] : greens[0]);
  }
  for (let i = 0; i < 108; i++) {
    const a = i * 2.4, d = radius * Math.sqrt(i / 112);
    const dx = Math.cos(a) * d, dy = Math.sin(a) * d * .74;
    const index = Math.min(6, Math.max(0, Math.floor(2.55 - (dx * .93 + dy * 3) / radius + 2 * hashCoords(i, seed))));
    ink.save();
    ink.translate(dx, dy);
    ink.rotate(a + hashCoords(seed, i, 2) * .8);
    polygon(ink, [-6, 2, -1, -4, 10, -1, 5, 3], greens[index]);
    if (index > 2) polygon(ink, [-4, 1, 3, -2, 10, -1], greens[Math.min(6, index + 1)]);
    ink.restore();
    if (index > 4 && i % 2) disk(snow, x + dx, top + dy - 2, 4.8, '#d5eceb');
  }
  // Isolated clusters near branch tips rather than horizontal rows.
  for (let i = 0; i < (seed % 3 ? 1 : 2); i++) {
    const dx = x + radius * (1.25 * hashCoords(i, seed, 19) - .65);
    const dy = top + radius * (hashCoords(seed, i, 4) - .34);
    for (let k = 0; k < 5; k++) {
      const a = k * 1.257;
      disk(flowers, dx + Math.cos(a) * 3, dy + Math.sin(a) * 3, 2.45, '#fff0c8');
    }
    disk(flowers, dx, dy, 2, '#e5993b');
    disk(fruit, dx, dy, 5.0, '#ae3120', '#5a2819', 1.5);
    disk(fruit, dx - .8, dy - 1, 3.8, '#f26a32');
    disk(fruit, dx - 2, dy - 2.5, 1.9, '#ffe177');
  }
  ink.restore();
}

function paintRow(index) {
  const art = { leaf: sheet(), flowers: sheet(), fruit: sheet(), snow: sheet() };
  const ink = art.leaf.getContext('2d'), flowers = art.flowers.getContext('2d');
  const fruit = art.fruit.getContext('2d'), snow = art.snow.getContext('2d');
  const middle = index === 3;
  const x = middle ? 31 : 19, h = index === 1 ? 68 : middle ? 58 : 33;
  for (let side = -1; side <= 1; side += 2) {
    const foot = x * side;
    const lean = index === 1 ? 13 : middle ? -9 : 6;
    polygon(ink, [foot - 8, 2, foot - 4, -h * .63, foot - 19, -h, foot + 1, -h * .72,
      foot + 16, -h, foot + 4, -h * .52, foot + 5, 0], '#402e28', '#1e3024');
    polygon(ink, [foot - 5, -1, foot - 3, -h * .56, foot + 1, -h * .67, foot, -6], '#896642');
    crown(ink, flowers, fruit, snow, foot * 1.41, -h + lean * side,
      (middle ? 37 : 28) + side * 4, 2 * index + side);
  }
  if (index !== 5) crown(ink, flowers, fruit, snow, -7, -h + 12, middle ? 32 : 24, 13 + index);
  // Composite the two seasonal plates once. This also fades leaves
  // and fruit as a single silhouette when an animal walks underneath.
  for (const c of [flowers, fruit]) {
    c.globalCompositeOperation = 'destination-over';
    c.drawImage(art.leaf, -104, -126, 208, 132);
  }
  for (const key of Object.keys(art)) art[key] = texture(art[key]);
  return art;
}

export function drawBoughs(ctx, row) {
  if (typeof document === 'undefined') return;
  const art = plates[row.index] ??= paintRow(row.index);
  const plate = row.growth === RIPE ? art.fruit : row.growth >= FLOWER ? art.flowers : art.leaf;
  ctx.drawImage(plate, -104, -126, 208, 132);
  if (row.pack > 0) {
    ctx.globalAlpha *= row.pack * .81;
    ctx.drawImage(art.snow, -104, -126, 208, 132);
  }
}

// Browsing or trampling leaves a bed of bent leaves. Reserve the
// blackened root art for fire. Regrowth rises from the same stems.
const beds = [];
function bed(stage, wood) {
  const tile = surface(242, 192);
  const c = tile.getContext('2d');
  c.translate(121, 100);
  const height = .08 + .24 * stage;
  for (let i = 0; i < 168; i++) {
    const a = i * 2.4, d = Math.sqrt((i + 1) / 168);
    const x = Math.cos(a) * d * 87, y = Math.sin(a) * d * 66;
    const side = hashCoords(i, 3) > .5 ? 1 : -1;
    c.save();
    c.translate(x, y);
    c.rotate(.38 * Math.sin(a + i));
    const end = (1 - height) * side * (8 + hashCoords(i, 46) * 13);
    const tip = -height * (12 + 19 * hashCoords(i, 10));
    polygon(c, [-5, 1, end, 2, end * 1.12, 4, 1, 5], '#16281caf');
    polygon(c, [-3, 2, end * .4 - 4, tip * .6 - 3, end, tip, end * .44, tip * .4 + 2],
      stage || i % 4 ? greens[2 + (i % 3)] : '#9b834a');
    polygon(c, [0, 0, end * .35 - 2, tip * .55, end, tip], i % 2 ? '#8aa145' : '#cec976');
    c.restore();
  }
  if (wood) for (let i = -1; i <= 1; i++) {
    const x = i * 45, y = i * 19;
    polygon(c, [x - 8, y, x - 5, y - 21, x - 14, y - 38, x, y - 26,
      x + 12, y - 41, x + 5, y - 18, x + 5, y], '#624632', '#29382c');
    polygon(c, [x - 4, y - 7, x - 2, y - 25, x + 4, y - 21], '#baa164');
    polygon(c, [x - 11, y - 32, x - 19, y - 31, x - 28, y - 41, x - 17, y - 40], '#90b551');
  }
  return texture(tile);
}

export function drawShoots(ctx, root, amount) {
  if (typeof document === 'undefined') return;
  const size = root.r / 90;
  const stage = Math.min(3, amount >> 5);
  const key = stage + (root.wood ? 4 : 0);
  const art = beds[key] ??= bed(stage, root.wood);
  ctx.scale((root.id & 1 ? -1 : 1) * size, size);
  ctx.drawImage(art, -121, -100);
}

export function releaseWoodland() {
  for (const art of plates) if (art) {
    for (const image of Object.values(art)) image.close?.();
  }
  for (const tile of beds) tile?.close?.();
  plates.length = beds.length = 0;
}
