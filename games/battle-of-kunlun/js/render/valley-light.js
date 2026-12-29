import { WORLD_H, WORLD_W } from '../core/constants.js';
import { GROUND_SCALE } from '../core/valley.js';

// Small premultiplied colour plates. One soft edge, a cool shadow and
// three feathered shafts baked at load rather than blurred on each frame.
function plate(light, dark, sun) {
  const image = document.createElement('canvas');
  image.width = 320;
  image.height = 180;
  const ctx = image.getContext('2d');
  if (!ctx?.createLinearGradient || !ctx.createRadialGradient) return null;
  const sky = ctx.createLinearGradient(38, 0, 240, 180);
  sky.addColorStop(0, light + '6b');
  sky.addColorStop(.48, light + '0b');
  sky.addColorStop(1, dark + '72');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 320, 180);
  if (sun) {
    ctx.save();
    ctx.transform(1, 0, -.64, 1, 0, 0);
    for (const [x, width, alpha] of [[114, 38, .48], [159, 11, .32], [259, 29, .23]]) {
      const ray = ctx.createLinearGradient(x - width, 0, x + width, 0);
      ray.addColorStop(0, '#fff5cd00');
      ray.addColorStop(.43, '#fff1bf');
      ray.addColorStop(1, '#ffe5b300');
      ctx.fillStyle = ray;
      ctx.globalAlpha = alpha;
      ctx.fillRect(x - width, 0, width * 2, 180);
    }
    ctx.restore();
  }
  ctx.scale(1, .5625);
  const rim = ctx.createRadialGradient(160, 160, 57, 160, 160, 216);
  rim.addColorStop(0, '#030e1c00');
  rim.addColorStop(.55, '#0411224d');
  rim.addColorStop(1, '#020815f0');
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, 320, 320);
  return image;
}

let plates;
export function prepareLight() {
  if (plates || typeof document === 'undefined') return;
  plates = {
    clear: plate('#ffe293', '#004257', true),
    dawn: plate('#ffb36e', '#502b54', true),
    moon: plate('#a7dbec', '#092b5a', false),
    storm: plate('#96c8f2', '#2b1853', false),
    snow: plate('#f6f9ff', '#477a9c', false),
  };
}

// Between the terrain and the bodies. At reduced resolution or in a
// crowd, leave all the player's fill-rate to the existing weather cues.
export function drawLight(ctx, view, sky) {
  if (!plates || !sky || !view.cinema && (!view.detail || view.crowded || view.highContrast)) return;
  const { camZoom, camX, camY } = view.camera;
  const w = view.width / camZoom;
  const h = view.height / (camZoom * GROUND_SCALE);
  const rain = Math.max(sky.rain || 0, sky.night || 0);
  const snow = sky.condition === 'snow' ? sky.strength : 0;
  const storm = sky.condition === 'storm' ? sky.strength : 0;
  const cold = Math.max(rain, snow, storm);
  const dawn = sky.dawn || 0;
  const warmth = Math.max(1 - cold, dawn);
  const amount = view.cinema ? .53 : .105;
  const alpha = ctx.globalAlpha;
  const x = camX - w * .56, y = camY - h * .53;
  if (warmth > 0) {
    const drift = view.reduced ? 0 : (camX - WORLD_W / 2) * .000018 + (camY - WORLD_H / 2) * .000008
      + Math.sin(view.time * .096) * .009;
    const start = x + drift * w;
    if (dawn < 1 && plates.clear) {
      ctx.globalAlpha = alpha * amount * warmth * (1 - dawn);
      ctx.drawImage(plates.clear, start, y, w * 1.12, h * 1.06);
    }
    if (dawn && plates.dawn) {
      ctx.globalAlpha = alpha * amount * warmth * dawn;
      ctx.drawImage(plates.dawn, start, y, w * 1.12, h * 1.06);
    }
  }
  if (warmth < 1) {
    const layer = snow > 0 ? plates.snow : plates.storm;
    const front = Math.max(snow, storm);
    if (front < 1 && plates.moon) {
      ctx.globalAlpha = alpha * amount * (1 - warmth) * (1 - front);
      ctx.drawImage(plates.moon, x, y, w * 1.12, h * 1.06);
    }
    if (front && layer) {
      ctx.globalAlpha = alpha * amount * (1 - warmth) * front;
      ctx.drawImage(layer, x, y, w * 1.12, h * 1.06);
    }
  }
  ctx.globalAlpha = alpha;
}
