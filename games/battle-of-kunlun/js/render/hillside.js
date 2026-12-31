import { hashCoords } from '../../../../shared/rng.js';
import { DEPOSITS, depositProfile, fanScale, moisture } from '../core/hillside.js';
import { RAIN_BREADTH, RAIN_REACH, SKY_RIDGES, SOLAR_BREADTH, shadowLength } from '../core/river-weather.js';

// Four small ink washes shared by every alluvial fan. The same irregular
// bank profile sets the taper of a footprint and the lip of the painting.
const plates = [];
function depositPlate(sand, damp) {
  const key = Number(sand) * 2 + Number(damp);
  if (plates[key]) return plates[key];
  const canvas = document.createElement('canvas');
  const width = canvas.width = 218;
  const height = canvas.height = 106;
  const ink = canvas.getContext('2d');
  if (!ink?.createImageData) return null;
  const pixels = ink.createImageData(width, height);
  const color = sand ? damp ? [98, 87, 59] : [197, 152, 87] : damp ? [94, 64, 44] : [124, 96, 65];
  for (let i = 0; i < width; i++) {
    const u = 2 * i / width - 1;
    const bank = depositProfile(u);
    for (let j = 0; j < height; j++) {
      const v = 2 * j / height - 1;
      const depth = bank - v * v;
      if (depth <= 0) continue;
      const p = 4 * (i + width * j);
      const grain = hashCoords(i, j, key);
      const ridge = Math.sin((sand ? u * 1.3 : v) * 41 + 4 * Math.cos(6 * v + 8 * u) + v * v * 9);
      const gleam = damp && !sand && ridge > .94 && grain > .36;
      const value = (grain - .5) * 37 + ridge * 15 + (grain > .99 ? 38 : 0);
      pixels.data[p] = color[0] + value + (gleam ? 78 : 0);
      pixels.data[p + 1] = color[1] + value + (gleam ? 109 : 0);
      pixels.data[p + 2] = color[2] + value + (gleam ? 121 : 0);
      pixels.data[p + 3] = Math.min(1, 3 * depth) * (gleam ? 215 : 123 + grain * 63);
    }
  }
  ink.putImageData(pixels, 0, 0);
  plates[key] = canvas;
  return canvas;
}

// A soft-edged shadow is sheared along the same solar ray used by
// roots. A pale, stationary lee remains visible when rain stops dancing
// under reduced motion. Project on the ground, below bodies and aims.
const masks = [];
function shadeMask(rain) {
  const key = Number(rain);
  if (masks[key]) return masks[key];
  const image = document.createElement('canvas');
  image.width = 96;
  image.height = 64;
  const pen = image.getContext('2d');
  if (!pen?.createLinearGradient) return null;
  const shade = pen.createLinearGradient(0, 0, 0, 64);
  const hex = rain ? '#e2bf72' : '#0a1732';
  shade.addColorStop(0, hex + '00');
  shade.addColorStop(.22, hex);
  shade.addColorStop(.46, hex + 'ee');
  shade.addColorStop(1, hex + '00');
  pen.fillStyle = shade;
  pen.fillRect(0, 0, 96, 64);
  pen.globalCompositeOperation = 'destination-in';
  const side = pen.createLinearGradient(0, 0, 96, 0);
  side.addColorStop(0, '#0000');
  side.addColorStop(.24, '#000');
  side.addColorStop(.76, '#000');
  side.addColorStop(1, '#0000');
  pen.fillStyle = side;
  pen.fillRect(0, 0, 96, 64);
  masks[key] = image;
  return image;
}

function project(ctx, ridge, tilt, rain, opacity, inView) {
  if (!(opacity >= .01)) return;
  const w = ridge.wall;
  const d = ridge.depth * (rain ? RAIN_REACH : shadowLength(tilt)) * Math.SQRT1_2 * Math.sign(w.y - w.x);
  const across = Math.sign(ridge.du + tilt * ridge.dv) * w.r * (rain ? RAIN_BREADTH : SOLAR_BREADTH);
  // Cull the actual tilted shadow, including its far end when the
  // rock itself is offscreen. Leave room for the camera's impact shake.
  const ux = w.x2 - w.x1 + 2 * across, uy = w.y2 - w.y1 + 2 * across;
  const vx = d * (tilt + 1), vy = d * (tilt - 1);
  const x = w.x1 - across, y = w.y1 - across;
  if (!inView(x + (ux + vx) / 2, y + (uy + vy) / 2,
    (Math.abs(ux) + Math.abs(vx)) / 2 + 24, (Math.abs(uy) + Math.abs(vy)) / 2 + 24)) return;
  const mask = shadeMask(rain);
  if (!mask) return;
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.transform(ux, uy, vx, vy, x, y);
  ctx.drawImage(mask, 0, 0, 1, 1);
  ctx.restore();
}

export function drawHillsides(ctx, sky, view) {
  if (!sky || !ctx.drawImage || typeof document === 'undefined') return;
  const rain = sky.rain || 0;
  const light = .36 * (1 - (sky.night || 0)) * (1 - rain);
  for (const ridge of SKY_RIDGES) {
    if (!view.inView(ridge.wall.x, ridge.wall.y, 530)) continue;
    project(ctx, ridge, sky.sunTilt || 0, false, light, view.inView);
    project(ctx, ridge, 0, true, rain * .17, view.inView);
  }
  for (const f of DEPOSITS) {
    if (!view.inView(f.x, f.y, f.bound)) continue;
    const dry = depositPlate(f.sand, false);
    if (!dry) continue;
    ctx.save();
    ctx.transform(f.c, f.s, -f.s, f.c, f.x, f.y);
    const scale = fanScale(f, sky);
    ctx.translate((scale - 1) * f.length, 0);
    ctx.scale(scale, scale);
    ctx.globalAlpha *= f.sand ? .72 : .42;
    ctx.drawImage(dry, -f.length, -f.width, f.length * 2, f.width * 2);
    const wet = moisture(sky, f.x, f.y, f.sand);
    if (wet > .01) {
      ctx.globalAlpha = Math.min(.94, wet * 1.2);
      const damp = depositPlate(f.sand, true);
      if (damp) ctx.drawImage(damp, -f.length, -f.width, f.length * 2, f.width * 2);
    }
    ctx.restore();
  }
}
