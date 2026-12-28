// All coordinates are already in the observer's ground plane. Keep
// ambient marks behind actors, target guides, warnings and damage text.
import { VALLEY_MARGIN, WORLD_W, WORLD_H } from '../core/constants.js';
import { MOUNTAIN_PASSES } from '../core/mountain-passes.js';
import { SpriteSheet, sheetReady } from './sprite-sheet.js';
import { hashCoords } from '../../../../shared/rng.js';
import { valleyWind } from '../core/river-weather.js';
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

function silverRain(ctx, world, view, t) {
  // The light is reflected on water only. A long soft swell stays
  // distinct from the purple, branching drum strike. No screen flash.
  const wave = .64 + .24 * Math.sin(t * 1.83) + .12 * Math.sin(t * 2.74);
  const light = world.weather.strength;
  scatter(view, 109, 97, (x, y, seed, weight) => {
    const f = (t * .58 + seed) % 1;
    if (!isOnWater(world, { x, y })) return;
    ctx.save();
    ctx.globalAlpha *= light * wave * Math.sin(Math.PI * f);
    const length = 21 + 42 * weight;
    halo(ctx, x, y, length * 2.1, 54, '#8abdfc', .81);
    ctx.translate(x, y);
    ctx.scale(length / 60, .86);
    ctx.rotate(.06 * Math.sin(t * 4 + seed * 80));
    polygon(ctx, [-56, 3, -16, -2, -21, -5, 54, 0, 1, 1, 9, 4], '#e1fdff');
    if (weight > .34) polygon(ctx, [-17, 8, 22, 8, 51, 12, 27, 13], '#c1eafa');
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

function veil(ctx, world, view, t) {
  // Pools, tributaries and diverted water are also sources. Wind
  // sweeps loose layers past one another at different heights.
  scatter(view, 98, 231, (x, y, seed, weight) => {
    if (!isOnWater(world, { x, y })) return;
    const a = seed * 111 + t * (.37 + .17 * weight);
    const h = 38 + weight * 57;
    const width = 102 + seed * 93;
    const layer = (.68 + .18 * Math.sin(a)) * world.weather.strength;
    ctx.save();
    ctx.translate(x + Math.sin(a) * 54, y + Math.cos(a * .81) * 19 - 17);
    ctx.rotate(.26 * Math.sin(seed * 27 + .15 * t));
    halo(ctx, 0, 0, width * 1.16, h * 1.2, '#b0ccdc', .42 * layer);
    halo(ctx, 24, 4, width * .82, h * .73, '#def4f3', .27 * layer);
    if (weight > .46) {
      halo(ctx, -48, -12, width * .65, h * .35, '#e9f7ff', .31 * layer);
      halo(ctx, 4, 19, width * .43, 11, '#ebfafa', .26 * layer);
    }
    ctx.restore();
  });
}

const frost = new SpriteSheet(new URL('../../art/frost.webp?v=246', import.meta.url), { deferred: true });
const sideX = WORLD_W + 2 * VALLEY_MARGIN, sideY = WORLD_H + 2 * VALLEY_MARGIN;
const texelX = sideX / 2048, texelY = sideY / 1761;
const caps = MOUNTAIN_PASSES.map(({ x, y, bit, slot }) => ({
  bit, slot,
  x: (Math.round((x + 8 + VALLEY_MARGIN) / texelX) - 104) * texelX - VALLEY_MARGIN,
  y: (Math.round((y - 32 + VALLEY_MARGIN) / texelY) - 104) * texelY - VALLEY_MARGIN,
}));

// The coverage channel was baked from normals and elevations of the
// terrain meshes. Each reversible shoulder has a socket in the sheet.
function snowpack(ctx, world, view, density) {
  if (!sheetReady(frost) || view.survey) return;
  ctx.globalAlpha = density * .91;
  ctx.drawImage(frost.source, 0, 0, 2048, 1761, -VALLEY_MARGIN, -VALLEY_MARGIN, sideX, sideY);
  for (const { x, y, bit, slot } of caps) {
    if (!view.inView(x + 224, y + 260, 302)) continue;
    const row = world.openPasses & bit ? 1969 : 1761;
    // Leave a transparent gutter. A scaled draw can sample the last
    // white texel of the mountain rim just above the first socket.
    ctx.drawImage(frost.source, slot * 208 + 4, row + 4, 200, 200,
      x + 4 * texelX, y + 4 * texelY, 200 * texelX, 200 * texelY);
  }
}

function flurries(ctx, world, view, t) {
  const density = world.weather.strength;
  snowpack(ctx, world, view, density);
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
