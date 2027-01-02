// The river is odd under a half turn. Paint one strip in river coordinates
// only on first exposure, then turn the same silt and gravel upstream.
// This layer sits below the surveyed ledges, actors and any new water.
import { hashCoords } from '../../../../shared/rng.js';
import { riverWidth, riverBend, WORLD_W, WORLD_H } from '../core/config.js';
import { GROUND_SCALE } from '../core/valley.js';
import { FORD_LIP, inletEdge } from '../core/river-current.js';

const reach = Math.ceil(Math.hypot(WORLD_W, WORLD_H) / 2) + 150;
const rim = 298;
const scale = .75;
let bed, inlet;

function contour(ctx, edge, side, seed) {
  for (let i = 0; i <= reach + 10; i += 9) {
    const u = side > 0 ? i : reach - i;
    const ragged = 6 * (hashCoords(u, seed) - .5) + 4 * Math.sin(u / 23 + seed);
    ctx.lineTo(u, riverBend(u) + riverWidth(u) * edge + ragged);
  }
}

function layer(ctx, from, to, tint, seed) {
  ctx.fillStyle = tint;
  ctx.beginPath();
  contour(ctx, from, 1, seed);
  contour(ctx, to, -1, seed + 11);
  ctx.fill();
}

function gravel(ctx, x, y, size, n) {
  ctx.fillStyle = '#422f2188';
  ctx.beginPath();
  ctx.ellipse(x + size * .4, y + size * .47, size * 1.18, size * .68, -.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = n % 3 ? '#766950' : '#4d5450';
  ctx.beginPath();
  ctx.moveTo(x - size, y + size * .24);
  ctx.lineTo(x - size * .47, y - size * .52);
  ctx.lineTo(x + size * .6, y - size * .72);
  ctx.lineTo(x + size, y + size * .15);
  ctx.lineTo(x - size * .15, y + size * .66);
  ctx.fill();
  ctx.fillStyle = n % 3 ? '#edcf96' : '#9fa389';
  ctx.beginPath();
  ctx.moveTo(x - size, y + size * .22);
  ctx.lineTo(x - size * .43, y - size * .53);
  ctx.lineTo(x + size * .6, y - size * .72);
  ctx.lineTo(x + size * .32, y - size * .13);
  ctx.fill();
}

function paintBed() {
  bed = document.createElement('canvas');
  bed.width = Math.ceil(reach * scale);
  bed.height = rim * 2 * scale;
  const ctx = bed.getContext('2d');
  ctx.scale(scale, scale);
  ctx.translate(0, rim);
  layer(ctx, -1.04, 1.04, '#b99e686b', 3);
  layer(ctx, -.97, .97, '#c3a679dc', 17);
  layer(ctx, -.81, .85, '#8b774e4d', 7);
  layer(ctx, -.68, .63, '#ceb27d99', 41);
  layer(ctx, -.35, .39, '#7066574d', 28);
  layer(ctx, -.28, .25, '#645e523d', 11);
  // Old flow lines, alternating dark silty hollows and pale quartz.
  for (let i = 0; i < 380; i++) {
    const u = hashCoords(i, 10) * reach;
    const v = (hashCoords(i, 59) - .5) * 1.83;
    const d = 20 + hashCoords(i, 73) * 85;
    const mid = u + d / 2;
    const y = riverBend(mid) + v * riverWidth(mid);
    const r = .8 + hashCoords(i, 70) * 5;
    ctx.fillStyle = i % 3 ? '#fff0ba36' : '#4d483d2b';
    ctx.beginPath();
    ctx.moveTo(u, riverBend(u) + v * riverWidth(u));
    ctx.quadraticCurveTo(mid, y - r, u + d, riverBend(u + d) + v * riverWidth(u + d));
    ctx.quadraticCurveTo(mid, y + r, u, riverBend(u) + v * riverWidth(u));
    ctx.fill();
  }
  for (let i = 0; i < 430; i++) {
    const u = hashCoords(i, 49) * reach;
    const edge = (i % 2 ? 1 : -1) * (1 - hashCoords(i, 83) ** 2) * .98;
    const y = riverBend(u) + riverWidth(u) * edge;
    const s = 1.5 + hashCoords(i, 8) ** 3 * (Math.abs(edge) > .78 ? 12 : 5);
    gravel(ctx, u, y, s, i);
    if (i % 4 === 1) gravel(ctx, u - s * 1.6, y + s * .45, s * .6, i + 1);
  }
  // The ford seal normally lies under the moving fish.
  // Leave a worn impression in the silt, visible from either bank.
  ctx.save();
  ctx.fillStyle = '#65553e51';
  ctx.beginPath();
  ctx.arc(0, 0, 119, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d5b98c96';
  ctx.beginPath();
  ctx.arc(0, 0, 110, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate(Math.PI * (i + .5) / 4);
    for (let j = 0; j < 3; j++) {
      ctx.fillStyle = '#6d51376e';
      ctx.fillRect(93 + j * 6, -13, 3, 26);
      ctx.fillStyle = '#ffe3a370';
      ctx.fillRect(96 + j * 6, -13, 1.7, 26);
    }
    ctx.restore();
  }
  ctx.restore();
  for (let i = 0; i < 1600; i++) {
    const u = hashCoords(i, 312) * reach;
    const y = riverBend(u) + riverWidth(u) * (hashCoords(i, 631) - .5) * 1.96;
    ctx.fillStyle = i % 3 ? '#68513255' : '#fff2bf88';
    ctx.fillRect(u, y, 1.4 + hashCoords(i, 341) * 4, 1.6);
  }

  // Clip only the receding edge of a single reach. The curved wet lip
  // disappears with the last remaining inlet when both sides close.
  inlet = document.createElement('canvas');
  inlet.width = 96 * scale;
  inlet.height = bed.height;
  const shore = inlet.getContext('2d');
  const start = FORD_LIP - 64;
  shore.scale(scale, scale);
  shore.translate(-start, rim);
  shore.beginPath();
  for (let v = -rim; v <= rim; v += 4) shore.lineTo(inletEdge(v), v);
  shore.lineTo(start + 100, rim);
  shore.lineTo(start + 100, -rim);
  shore.closePath();
  shore.clip();
  shore.drawImage(bed, 0, -rim, reach, 2 * rim);
  shore.beginPath();
  for (let v = -56; v <= 141; v += 4) shore.lineTo(inletEdge(v), v);
  shore.lineWidth = 17;
  shore.strokeStyle = '#52412f4d';
  shore.stroke();
  shore.lineWidth = 6;
  shore.strokeStyle = '#ebd7aab8';
  shore.stroke();
}

export function drawExposedBed(ctx, mask, view) {
  if (!mask || typeof document === 'undefined') return;
  const start = mask === 3 ? 0 : FORD_LIP + 32;
  // In river coordinates the camera projects equally far along and
  // across the current. Cull whole reaches before even baking the bed.
  const { camX, camY, camZoom } = view.camera;
  const u = (camX + camY - WORLD_W) * Math.SQRT1_2;
  const half = (view.width + view.height / GROUND_SCALE) / camZoom * .5 * Math.SQRT1_2 + 4;
  if (Math.abs(camY - camX) * Math.SQRT1_2 > half + rim) return;
  if (u + half < start - 96) mask &= 1;
  if (u - half > 96 - start) mask &= 2;
  if (!mask) return;
  if (!bed) paintBed();
  ctx.save();
  ctx.translate(WORLD_W / 2, WORLD_H / 2);
  ctx.rotate(Math.PI / 4);
  for (let bit = 2; bit; bit >>= 1) {
    if (mask & bit) {
      if (start) ctx.drawImage(inlet, start - 96, -rim, 96, 2 * rim);
      ctx.drawImage(bed, start * scale, 0, bed.width - start * scale, bed.height,
        start - .5, -rim, reach - start + .5, 2 * rim);
    }
    ctx.rotate(Math.PI);
  }
  ctx.restore();
}
