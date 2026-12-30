// All coordinates are already in the observer's ground plane. Keep
// ambient marks behind actors, target guides, warnings and damage text.
import { VALLEY_MARGIN, WORLD_W, WORLD_H } from '../core/constants.js';
import { MOUNTAIN_PASSES } from '../core/mountain-passes.js';
import { SpriteSheet, sheetReady } from './sprite-sheet.js';
import { hashCoords } from '../../../../shared/rng.js';
import { snowCover, valleyWind } from '../core/river-weather.js';
import { mistDepth } from '../core/water-surface.js';
import { GROUND_SCALE, isOnWater } from '../core/valley.js';
import { halo, polygon } from './space.js';

// A fixed scatter of emitters, independent of the camera and combat RNG.
// Scrolling only changes which cells are visited, not the wind or lifetime.
function scatter(view, size, margin, draw) {
  const { camX, camY, camZoom } = view.camera;
  const width = view.width / (2 * camZoom) + margin;
  const height = view.height / (2 * camZoom * GROUND_SCALE) + margin;
  const right = Math.floor((camX + width) / size);
  const bottom = Math.floor((camY + height) / size);
  for (let j = Math.floor((camY - height) / size); j <= bottom; j++) {
    for (let i = Math.floor((camX - width) / size); i <= right; i++) {
      const x = (i + hashCoords(i, j, 23)) * size;
      const y = (j + hashCoords(i, j, 81)) * size;
      draw(x, y, hashCoords(i, j, 11), hashCoords(i, j, 13));
    }
  }
}

function breeze(ctx, world, view, t) {
  const sky = world.weather;
  scatter(view, 225, 260, (x, y, seed, weight) => {
    const flow = valleyWind(sky, x, y);
    if (Math.abs(flow) < .04) return;
    const f = (t * (.39 + .17 * weight) + seed) % 1;
    const progress = f * f * (3 - 2 * f);
    const travel = (progress - .5) * 271 * flow;
    const drift = Math.sin((progress + weight) * 5) * 14;
    const sway = Math.sin((f + seed) * 11);
    const scale = .62 + weight * .64;
    ctx.save();
    ctx.translate(x + travel + drift, y - travel + drift);
    ctx.rotate((flow < 0 ? .75 : -.25) * Math.PI);
    ctx.scale(scale, scale);
    ctx.globalAlpha *= Math.min(1, f * 6, (1 - f) * 6) * Math.abs(flow);
    if (weight > .47) {
      ctx.beginPath();
      ctx.moveTo(-4, 1);
      ctx.quadraticCurveTo(-34, 11 * sway, -69, 7 * sway);
      ctx.quadraticCurveTo(-94, 6 * sway, -130, -6 * sway);
      ctx.quadraticCurveTo(-94, 9 * sway, -67, 2 + 7 * sway);
      ctx.quadraticCurveTo(-36, 4 + 11 * sway, -4, 1);
      ctx.fillStyle = '#fff2b583';
      ctx.fill();
    }
    ctx.rotate(.7 * sway);
    ctx.scale(1, .65 + .29 * Math.cos(f * 16 + seed));
    polygon(ctx, [-13, 2, -6, -6, 4, -7, 15, -3, 6, 5, -7, 6],
      weight < .45 ? '#d7e998' : '#ffc45c', '#674b28', 1.2);
    polygon(ctx, [-17, 5, -12, 1, 11, -3, 1, 1], '#ffefac');
    ctx.restore();
  });
}

const reflection = {};
const glint = [-56, 3, -16, -2, -21, -5, 54, 0, 1, 1, 9, 4];
const echo = [-17, 8, 22, 8, 51, 12, 27, 13];
function silverRain(ctx, world, view, t) {
  // The light is reflected on water only. A long soft swell stays
  // distinct from the purple, branching drum strike. No screen flash.
  const wave = .64 + .24 * Math.sin(t * 1.83) + .12 * Math.sin(t * 2.74);
  const light = world.weather.strength;
  scatter(view, 109, 97, (x, y, seed, weight) => {
    const f = (t * .58 + seed) % 1;
    reflection.x = x;
    reflection.y = y;
    if (!isOnWater(world, reflection)) return;
    ctx.save();
    // Leave the shape of the reach and its pale wakes legible in a storm.
    ctx.globalAlpha *= light * wave * Math.sin(Math.PI * f) * .53;
    const length = 14 + 26 * weight;
    halo(ctx, x, y, length * 2.1, 54, '#8abdfc', .81);
    ctx.translate(x, y);
    ctx.scale(length / 60, .86);
    ctx.rotate(.06 * Math.sin(t * 4 + seed * 80));
    polygon(ctx, glint, '#e1fdff');
    if (weight > .34) polygon(ctx, echo, '#c1eafa');
    ctx.restore();
  });
  if (view.reduced) return;
  ctx.globalAlpha *= light * .46;
  ctx.strokeStyle = '#b0dbfa';
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  scatter(view, 134, 132, (x, y, seed, weight) => {
    const drop = ((t * (.99 + weight * .23) + seed) % 1 - .5) * 240;
    ctx.moveTo(x - drop * .32, y + drop);
    ctx.lineTo(x - drop * .32 + 7, y + drop - 22);
  });
  ctx.stroke();
}

// Cache the two profiles. Each plume has its own scale, tilt and drift,
// while the soft light and trailing wisp travel together.
const plumes = [];
function plume(dense) {
  const key = dense ? 1 : 0;
  if (plumes[key]) return plumes[key];
  const stamp = document.createElement('canvas');
  stamp.width = 96;
  stamp.height = 48;
  const brush = stamp.getContext('2d');
  halo(brush, 48, 24, 47, 23, '#b0ccdc', .31);
  halo(brush, 54, 25, 33, 14, '#def4f3', .20);
  if (dense) {
    halo(brush, 35, 21, 26, 7, '#e9f7ff', .23);
    halo(brush, 49, 29, 17, 3, '#ebfafa', .19);
  }
  return plumes[key] = stamp;
}

const fogSample = { x: 0, y: 0 };
function mistBanks(ctx, world, view, t) {
  // Pools, tributaries and diverted water are also sources. Wind
  // sweeps loose layers past one another at different heights.
  scatter(view, 98, 231, (x, y, seed, weight) => {
    fogSample.x = x;
    fogSample.y = y;
    const depth = mistDepth(world, fogSample);
    if (!depth) return;
    const a = seed * 111 + t * (.37 + .17 * weight);
    const h = 38 + weight * 57;
    const width = 102 + seed * 93;
    const layer = (.68 + .18 * Math.sin(a)) * world.weather.strength * depth;
    ctx.save();
    ctx.translate(x + Math.sin(a) * 54, y + Math.cos(a * .81) * 19 - 17);
    ctx.rotate(.26 * Math.sin(seed * 27 + .15 * t));
    ctx.globalAlpha *= Math.min(1, layer * 1.35);
    ctx.drawImage(plume(weight > .46), -width * 1.2, -h * 1.25, width * 2.4, h * 2.5);
    ctx.restore();
  });
}

// A mist bank has no detail smaller than a dozen steps. Composite
// its overlapping translucent layers at ground resolution, then make
// a single pass across the screen. The grid is fixed to the valley so
// a slow pan never makes stationary fog wobble over the shoreline.
const step = 6;
let fog;
function veil(ctx, world, view, t) {
  const { camX, camY, camZoom } = view.camera;
  const width = view.width / camZoom;
  const height = view.height / (camZoom * GROUND_SCALE);
  const left = Math.floor((camX - width * .5) / step) - 1;
  const top = Math.floor((camY - height * .5) / step) - 1;
  const cols = Math.ceil(width / step) + 4;
  const rows = Math.ceil(height / step) + 4;
  fog ??= document.createElement('canvas').getContext('2d');
  if (!fog) return mistBanks(ctx, world, view, t);
  const { canvas } = fog;
  if (canvas.width < cols) canvas.width = Math.ceil(cols / 64) * 64;
  if (canvas.height < rows) canvas.height = Math.ceil(rows / 64) * 64;
  fog.setTransform(1, 0, 0, 1, 0, 0);
  fog.clearRect(0, 0, cols, rows);
  fog.setTransform(1 / step, 0, 0, 1 / step, -left, -top);
  mistBanks(fog, world, view, t);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(canvas, 0, 0, cols, rows, left * step, top * step, cols * step, rows * step);
}

const frost = new SpriteSheet(new URL('../../art/frost.webp?v=312', import.meta.url), { deferred: true });
const sideX = WORLD_W + 2 * VALLEY_MARGIN, sideY = WORLD_H + 2 * VALLEY_MARGIN;
const texelX = sideX / 2048, texelY = sideY / 1761;
// The coverage channel comes from the terrain normals and heights.
// Pixel-aligned sockets let a reversible shoulder change independently.
const caps = MOUNTAIN_PASSES.map(({ x, y, bit, slot }) => ({
  bit, slot,
  x: Math.round((x + 8 + VALLEY_MARGIN) / texelX) - 100,
  y: Math.round((y - 32 + VALLEY_MARGIN) / texelY) - 100,
}));

// Keep a little over one camera's worth of the snow on the renderer.
// Referencing the full atlas on every frame can force a synchronous
// flush of the other terrain sheets on memory-constrained canvases.
function snowpack(ctx, world, view, density) {
  if (!sheetReady(frost) || view.survey || !view.snow) return;
  const { camX, camY, camZoom } = view.camera;
  const width = view.width / (camZoom * texelX);
  const height = view.height / (camZoom * GROUND_SCALE * texelY);
  const x = (camX + VALLEY_MARGIN) / texelX - width * .5;
  const y = (camY + VALLEY_MARGIN) / texelY - height * .5;
  let tile = view.snow.tile;
  if (!tile || tile.gates !== world.openPasses || x < tile.x + 3 || y < tile.y + 3 ||
      x + width > tile.x + tile.canvas.width - 3 || y + height > tile.y + tile.canvas.height - 3) {
    const canvas = tile?.canvas || document.createElement('canvas');
    const left = Math.floor(x - 120), top = Math.floor(y - 120);
    const cols = Math.ceil((width + 240) / 64) * 64;
    const rows = Math.ceil((height + 240) / 64) * 64;
    if (canvas.width !== cols) canvas.width = cols;
    if (canvas.height !== rows) canvas.height = rows;
    const brush = canvas.getContext('2d');
    if (!brush || brush.isContextLost?.()) return;
    brush.clearRect(0, 0, cols, rows);
    brush.drawImage(frost.source, 0, 0, 2048, 1761, -left, -top, 2048, 1761);
    for (const cap of caps) {
      const row = world.openPasses & cap.bit ? 1969 : 1761;
      // The four transparent pixels around the socket are a gutter.
      brush.drawImage(frost.source, cap.slot * 208 + 4, row + 4, 200, 200,
        cap.x - left, cap.y - top, 200, 200);
    }
    tile = view.snow.tile = { x: left, y: top, gates: world.openPasses, canvas };
  }
  ctx.globalAlpha = density * .91;
  ctx.drawImage(tile.canvas, tile.x * texelX - VALLEY_MARGIN, tile.y * texelY - VALLEY_MARGIN,
    tile.canvas.width * texelX, tile.canvas.height * texelY);
}

function flurries(ctx, world, view, t) {
  const density = world.weather.strength;
  snowpack(ctx, world, view, snowCover(world.weather));
  ctx.fillStyle = '#f2fbff';
  scatter(view, 78, 132, (x, y, seed, weight) => {
    const f = (seed + t * (.32 + .31 * weight)) % 1;
    const u = x - f * 39 + 16 * Math.sin(7 * f + 50 * weight);
    const v = y + (f - .5) * 219;
    const r = 1.45 + 2.45 * weight;
    ctx.globalAlpha = density * (.62 + .38 * weight) * Math.min(1, 8 * f, 8 * (1 - f));
    ctx.beginPath();
    ctx.moveTo(u - r, v);
    ctx.lineTo(u - r * .4, v - r);
    ctx.lineTo(u + r, v - .32 * r);
    ctx.lineTo(u + .4 * r, v + 1.3 * r);
    ctx.lineTo(u - .81 * r, v + .72 * r);
    ctx.fill();
  });
}

const paint = { wind: breeze, storm: silverRain, mist: veil, snow: flurries };

export function drawWeatherEffects(ctx, world, view) {
  const sky = world.weather;
  if (sky?.incoming === 'snow' && sky.arrival < 6 && !frost.source) frost.prepare();
  if (!sky?.strength || !paint[sky.condition]) return;
  ctx.save();
  paint[sky.condition](ctx, world, view, view.reduced ? 0 : view.time);
  ctx.restore();
}

// A distant wisp and a few near seeds. Wrap on an oversized strip so
// no sprite can jump between visible edges. The centre stays clear.
export function drawForeground(ctx, view) {
  if (!view.cinema || view.reduced) return;
  const { camX, camY, camZoom } = view.camera;
  const { width, height, time } = view;
  const sky = view.world.weather;
  const snow = sky?.condition === 'snow';
  const breeze = sky?.condition === 'wind';
  const veil = sky?.condition === 'mist';
  const count = view.detail ? 8 : 4;
  const travelX = (camX - WORLD_W * .5) * camZoom * 1.25;
  const travelY = (camY - WORLD_H * .5) * camZoom * GROUND_SCALE * 1.25;
  const span = width * 1.34, depth = height * 1.58;
  ctx.save();
  for (let i = 0; i < count; i++) {
    const cloud = i < 2;
    const ember = !cloud && view.embers && (i & 1);
    const wind = cloud ? 17 : 34 + 6 * i + (breeze ? 62 : 0);
    const fall = cloud ? -4 : ember ? -126 : snow ? 85 : 44;
    const u = .12 + i * .618 + (wind * time - travelX) / span;
    const v = .31 + i * .373 + (fall * time - travelY) / depth;
    const x = (u - Math.floor(u) - .5) * span;
    const y = (v - Math.floor(v) - .5) * depth;
    const edge = Math.max(Math.abs(x) / width, Math.abs(y) / height);
    if (edge < .32 || edge > .64) continue;
    const fade = Math.min(1, (edge - .32) * 8, (.64 - edge) * 11);
    ctx.save();
    ctx.translate(width / 2 + x, height / 2 + y);
    if (cloud) {
      ctx.rotate(-.18);
      ctx.globalAlpha = fade * (veil ? .8 : .45);
      ctx.drawImage(plume(i === 0), -.19 * width, -.16 * height, .38 * width, .32 * height);
    } else {
      ctx.rotate(i * 2 + time * (ember ? .3 : .92));
      const r = height * (.011 + (i % 3) * .004);
      if (ember) halo(ctx, 0, 0, r * .45, r * 1.62, '#ffb85e', fade * .84);
      else if (snow) halo(ctx, 0, 0, r, r, '#f6feff', fade * .65 * sky.strength);
      else if (!sky?.rain) {
        halo(ctx, 0, 0, r * 1.7, r * .68, '#d98821', fade * .54);
        halo(ctx, -r * .32, -r * .16, r, r * .4, '#ffdf65', fade * .55);
      }
    }
    ctx.restore();
  }
  ctx.restore();
}
