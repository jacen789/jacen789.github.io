import { createMulberry32 } from '../../../shared/rng.js';
import { clamp, lerp } from '../../../shared/app-kit.js';

const TAU = 2 * Math.PI;
const layers = [];
let texture;
let sizeKey;

export function oval(c, color, x, y, rx, ry, angle = 0) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, rx, ry, angle, 0, TAU);
  c.fill();
}

export function stroke(c, color, width, ...points) {
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}

export function wash(c, height, ...colors) {
  const color = c.createLinearGradient(0, 0, 0, height);
  colors.forEach((stop, i) => color.addColorStop(i / (colors.length - 1), stop));
  return color;
}

export function grain(c, w, h) {
  if (!texture) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 272;
    const g = tile.getContext('2d');
    const rand = createMulberry32(7401);
    const { width, height } = tile;
    const pixels = g.createImageData(width, height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const ink = rand() > 0.44 ? 255 : 5;
      pixels.data.set([ink, ink * 0.91, ink * 0.74, rand() * 19], i);
    }
    g.putImageData(pixels, 0, 0);
    texture = tile;
  }
  c.fillStyle = c.createPattern(texture, 'repeat');
  c.fillRect(0, 0, w, h);
}

function rollCloud(c, x, y, width, color) {
  c.save();
  c.translate(x, y);
  c.scale(width / 240, Math.abs(width) / 240);
  c.beginPath();
  c.moveTo(0, 1);
  c.bezierCurveTo(38, -5, 47, 4, 84, -9);
  c.bezierCurveTo(117, -19, 143, -7, 148, -14);
  c.bezierCurveTo(165, -35, 183, -16, 188, -11);
  c.bezierCurveTo(207, -23, 211, 0, 240, 0);
  c.bezierCurveTo(188, 6, 167, -6, 125, -2);
  c.bezierCurveTo(80, 4, 45, 4, 0, 1);
  c.fillStyle = color;
  c.fill();
  c.strokeStyle = '#ffed9dad';
  c.lineWidth = 0.9;
  c.stroke();
  c.beginPath();
  c.moveTo(12, 5);
  c.bezierCurveTo(85, 10, 106, -3, 150, 2);
  c.bezierCurveTo(204, 10, 236, 6, 251, 1);
  c.stroke();
  c.beginPath();
  c.moveTo(156, -15);
  c.bezierCurveTo(168, -27, 188, -8, 173, -8);
  c.bezierCurveTo(166, -8, 167, -16, 173, -12);
  c.stroke();
  c.restore();
}

export function pine(c, x, y, size, color, seed = 616) {
  const r = createMulberry32(seed);
  c.save();
  c.translate(x, y);
  c.scale(size / 100, size / 100);
  c.lineCap = 'round';
  stroke(c, color, 5, 0, 2, 10, -46, 2, -62, 12, -91);
  for (let i = 0; i < 8; i++) {
    const side = i % 2 ? -1 : 1;
    const yy = -43 - i * 6;
    const xx = 8 + side * (25 + r() * 34 - i * 4);
    stroke(c, color, 2, 7, yy + 10, xx * 0.62, yy + 2, xx, yy - 12);
    for (let j = 0; j < 5; j++) {
      const k = xx + r() * 29 - 14;
      oval(c, color, k, yy - r() * 6 - 10, r() * 13 + 8, r() * 5 + 4, -0.14 * side);
    }
  }
  c.restore();
}

// A mirrored, fractal silhouette with a second faceted wash. Cache this at
// viewport resolution and scroll layers separately; no paths rebuilt per frame.
function makeRange(w, h, level, main, edge, rock, seed, trees) {
  const tile = document.createElement('canvas');
  const ratio = Math.min(1, 2304 / w);
  const top = Math.max(0, Math.floor(h * (level - 0.14)));
  tile.width = Math.ceil(w * ratio);
  tile.height = Math.ceil((h * 0.85 - top) * ratio);
  const c = tile.getContext('2d', { willReadFrequently: true });
  c.scale(ratio, ratio);
  c.translate(0,-top);
  const rand = createMulberry32(seed);
  const peaks = [0.44];
  function cut(a, b, depth, spread) {
    if (!depth) {
      peaks.push(b);
      return;
    }
    const mid = (a + b) / 2 + (rand() - 0.5) * spread;
    cut(a, mid, depth - 1, spread * 0.58);
    cut(mid, b, depth - 1, spread * 0.58);
  }
  for (const p of [0.17,0.69,0.43,0.79,0.23,0.51,0.61,0.28,0.52,0.85,0.4,0.44]) {
    cut(peaks[peaks.length - 1], p, 7, 0.45);
  }
  const line = peaks.map((p,i) => [i * w / (peaks.length - 1), h * (level + p * 0.205)]);
  c.fillStyle = main;
  c.beginPath();
  c.moveTo(0, h);
  for (const pt of line) c.lineTo(...pt);
  c.lineTo(w, h);
  c.fill();
  c.save();
  c.clip();
  const dx = h * 0.16;
  for (let i = 1; i < line.length; i += 4) {
    const [x,y] = line[i];
    const sign = line[i-1][1] > y ? 1 : -1;
    c.beginPath();
    c.moveTo(x - 5, y);
    c.lineTo(x + dx * 0.32 * sign, y + h * 0.07);
    c.lineTo(x + dx * sign, y + dx * (1 + rand()));
    c.lineTo(x + dx * (sign * 0.4 + rand() * 0.5), y + dx * 0.8);
    c.lineTo(x + 12, y - 30);
    c.fillStyle = sign > 0 ? '#190f210d' : rock;
    c.fill();
  }
  c.restore();
  for (let i = 1; i < line.length; i++) {
    const [x,y] = line[i];
    if (y >= line[i-1][1]) stroke(c, edge, 0.45 + rand(), ...line[i-1], x, y + 0.5);
    if (trees && rand() < 0.09) pine(c, x, y + 1, (0.009 + rand() * 0.031) * h, main, i);
  }
  const fade = c.createLinearGradient(0, h * (level + 0.053), 0, h * (level + 0.208));
  fade.addColorStop(0,'#ffb15a00');
  fade.addColorStop(1,trees ? '#ef784739' : '#ffba6285');
  c.fillStyle = fade;
  c.fillRect(0, top, w, h - top);
  // Flush the many paths once, so drawing a range doesn't replay thousands of
  // individual strokes into the destination in software canvas implementations.
  c.getImageData(0, 0, 1, 1);
  return { tile, top };
}

function mountains(c, w, h, distance) {
  const width = Math.ceil(Math.max(1.72 * h, w * 1.04));
  const key = [Math.round(width), Math.round(h)].join('/');
  if (sizeKey !== key) {
    for (const { tile } of layers) tile.width = tile.height = 0;
    layers.length = 0;
    sizeKey = key;
    layers.push(makeRange(width, h, 0.352, '#cb6240', '#ffcb77', '#ffcf6c2a', 115, false));
    layers.push(makeRange(width, h, 0.433, '#96433c', '#ffb565', '#ff8d4920', 77, false));
    layers.push(makeRange(width, h, 0.506, '#5f3040', '#d27850', '#ee884518', 833, true));
    layers.push(makeRange(width, h, 0.607, '#392236', '#b75638', '#c04b321a', 1783, true));
  }
  for (let i = 0; i < layers.length; i++) {
    const x = -Math.round((distance * [0.02,0.09,0.18,0.38][i] + width * [0.12,0.3,0.6,0.93][i]) % width);
    const { tile, top } = layers[i];
    const height = Math.round(tile.height * width / tile.width);
    c.drawImage(tile, x, top, width, height);
    if (x + width < w) c.drawImage(tile, x + width, top, width, height);
  }
}

// Reuse the radial haze, solar rings and brush bands at any position. Only
// this circle moves as the day passes; the rest of the sky stays in place.
let disc;
function solarDisc() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 1080;
  const c = tile.getContext('2d',{ willReadFrequently: true });
  const x = 540, y = 540, radius = 200;
  const glow = c.createRadialGradient(x, y, radius * 0.5, x, y, radius * 2.7);
  glow.addColorStop(0, '#fff89d');
  glow.addColorStop(0.25, '#ffbc17c9');
  glow.addColorStop(0.6, '#ff64107d');
  glow.addColorStop(1, '#e7340b00');
  c.fillStyle = glow;
  c.fillRect(0, 0, tile.width, tile.height);
  c.save();
  c.translate(x, y);
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.arc(0, 0, radius * (1.042 + i * 0.108), 0, TAU);
    c.strokeStyle = i ? '#fff79c46' : '#ffef9299';
    c.lineWidth = i ? 0.82 : 1.8;
    c.stroke();
  }
  c.fillStyle = wash(c, radius, '#fff9ad', '#ffde54', '#ffac33');
  c.beginPath();
  c.arc(0, 0, radius, 0, TAU);
  c.fill();
  c.clip();
  for (let i = -22; i < 56; i++) {
    const yy = radius * (i / 54);
    stroke(c, '#ffeb8c66', radius / 200, -radius, yy, lerp(0, radius, (Math.sin(i * 24) + 1) / 2), yy);
  }
  c.restore();
  c.getImageData(0, 0, 1, 1);
  return tile;
}

const strips = new Map();
export function paintWash(c, key, w, h, y, colors) {
  if (!strips.has(key)) {
    const source = document.createElement('canvas');
    source.width = 12;
    source.height = 640;
    const context = source.getContext('2d',{ willReadFrequently: true });
    context.fillStyle = wash(context, source.height, ...colors);
    context.fillRect(0,0,source.width,source.height);
    context.getImageData(0,0,1,1);
    strips.set(key,source);
  }
  c.drawImage(strips.get(key),0,y,w,h);
}

export function valley(c, { width: w, height: h, clock }, state) {
  const { x, y, radius, travel, faded } = state;
  paintWash(c, 'sky', w, h, 0, ['#721727', '#f4431b', '#ffad40', '#f8c376', '#8b3d2e']);
  if (!disc) disc = solarDisc();
  const spread = radius * 2.7;
  c.drawImage(disc, x - spread, y - spread, spread * 2, spread * 2);
  const wind = Math.sin(clock * 0.19) * 0.009;
  rollCloud(c, x - radius * 0.92 + w * wind, y - radius * 0.47, -h * 0.53, '#ffbe61d9');
  rollCloud(c, x + radius * 0.48 + w * wind, y + radius * 0.36, h * 0.52, '#ffdf7a');
  rollCloud(c, -0.03 * w + w * wind, 0.31 * h, 0.48 * h, '#ff9934');
  rollCloud(c, 0.2 * w, 0.395 * h, 0.36 * h, '#ffbe64');
  mountains(c, w, h, travel);
  for (let i = 0; i < 6; i++) {
    const bx = w * (0.45 + i * 0.026 - wind * 2);
    const by = h * (0.35 + 0.025 * Math.sin(i * 2.7 + wind * 3) - i * 0.018);
    const spread = h * (i % 2 ? 0.009 : 0.015);
    const up = spread * (0.51 + Math.sin(clock * 3 + i * 1.7) * 0.4);
    stroke(c, '#541e24ad', h * 0.0025, bx - spread, by - up, bx, by, bx + spread, by - up * 0.8);
  }
  if (faded > 0) {
    c.save();
    c.globalAlpha = clamp(faded,0,0.72);
    paintWash(c, 'dusk',w,h,0,['#2b1b54','#65305a','#ea553a46']);
    c.restore();
  }
}
