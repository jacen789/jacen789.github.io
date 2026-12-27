import { hashCoords } from '../../../../shared/rng.js';
import { SpriteSheet, sheetReady } from './sprite-sheet.js';
import { GULLY, POOL, basin } from '../core/river-weather.js';
import { WORLD_H, WORLD_W } from '../core/constants.js';
import { isOnWater } from '../core/valley.js';

const relief = new SpriteSheet(new URL('../../art/headwater.webp?v=207', import.meta.url), { deferred: true });
const angle = Math.atan2(GULLY.y - POOL.y, GULLY.x - POOL.x);

function channel(ctx, sky, side, time) {
  ctx.save();
  const heading = angle + (side < 0 ? Math.PI : 0);
  ctx.translate(side > 0 ? POOL.x : WORLD_W - POOL.x, side > 0 ? POOL.y : WORLD_H - POOL.y);
  if (sheetReady(relief)) {
    // Each seat has its own orthographic lighting. Clip upstream and
    // downstream separately so translucent reeds never darken twice.
    for (const wet of [false, true]) {
      if (wet ? sky.level === 0 : sky.level === 1) continue;
      ctx.save();
      if (sky.level > 0 && sky.level < 1) {
        ctx.rotate(heading);
        ctx.beginPath();
        ctx.rect(sky.front, -300, wet ? -480 : 480, 600);
        ctx.clip();
        ctx.rotate(-heading);
      }
      ctx.drawImage(relief.source, wet ? 640 : 0, side > 0 ? 0 : 516, 640, 516,
        -160, 30 * side - 150, 320, 300);
      ctx.restore();
    }
  } else {
    // A late or unavailable texture must not hide a usable crossing.
    ctx.fillStyle = '#34bbb6';
    for (let y = -40; y <= 120; y += 6) {
      let left, right;
      for (let x = -100; x < 80; x += 5) {
        if (basin(POOL.x + x, POOL.y + y, sky.front) > 0) continue;
        left ??= x;
        right = x;
      }
      if (left != null) ctx.fillRect(left * side, y * side, (right - left + 4) * side, 6 * side);
    }
  }
  ctx.rotate(heading);
  ctx.beginPath();
  for (let i = 0; i < 15; i++) {
    const x = (i * 23 + time * 45) % (sky.front + 20) - 23;
    const y = (hashCoords(i, 93) - .47) * 23;
    ctx.moveTo(x, y);
    ctx.lineTo(x + 6 + i % 6, y - 2);
  }
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#defff5b0';
  ctx.stroke();
  ctx.restore();
}

export function drawRiverWeather(ctx, w, view) {
  const sky = w.practice.weather;
  const time = view.reduced ? 0 : view.time;
  for (const side of [1, -1]) {
    if (view.inView(side > 0 ? POOL.x : WORLD_W - POOL.x, side > 0 ? POOL.y : WORLD_H - POOL.y, 230)) {
      channel(ctx, sky, side, time);
    }
  }

  // Grade only the ground. Keep actors, telegraphs, team colours,
  // cast previews and text at daylight contrast throughout the night.
  ctx.save();
  const { camX, camY } = view.camera;
  if (sky.night || sky.rain) {
    ctx.fillStyle = '#071947';
    ctx.globalAlpha = sky.night * .34 + sky.rain * .08;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    ctx.globalAlpha = sky.night * .22;
    const moon = ctx.createRadialGradient(camX, camY, 6, camX, camY, 520);
    moon.addColorStop(0, '#8be4ff');
    moon.addColorStop(1, '#8be4ff00');
    ctx.fillStyle = moon;
    ctx.fillRect(camX - 520, camY - 520, 1040, 1040);
  }
  if (sky.rain && !view.reduced) {
    // Anchor drops to the ground so panning does not drag the spray.
    ctx.globalAlpha = sky.rain * .48;
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#d0f6ff';
    ctx.beginPath();
    for (let i = 0; i < 230; i++) {
      const fall = time * 1.8 + hashCoords(i, 238), lap = Math.floor(fall);
      const f = fall - lap;
      const x = camX + ((hashCoords(i, lap) * 1500 - camX) % 1500 + 2250) % 1500 - 750;
      const y = camY + ((hashCoords(lap, i) * 1120 - camY) % 1120 + 1680) % 1120 - 560;
      if (!view.inView(x, y, 160)) continue;
      if (f < .76) {
        const h = (.76 - f) * 240;
        ctx.moveTo(x + h * .32, y - h);
        ctx.lineTo(x + h * .32 + 4, y - h - 12);
      } else if (isOnWater(w, { x, y })) {
        ctx.moveTo(x - 3, y);
        ctx.lineTo(x - 6, y - 3);
        ctx.moveTo(x + 2, y);
        ctx.lineTo(x + 5, y - 4);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}
