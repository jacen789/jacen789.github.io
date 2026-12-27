import { hashCoords } from '../../../../shared/rng.js';
import { SpriteSheet, sheetReady } from './sprite-sheet.js';
import { GULLY, POOL, basin } from '../core/river-weather.js';
import { VALLEY_MARGIN, WORLD_H, WORLD_W, riverPoint } from '../core/constants.js';
import { halo } from './space.js';
import { GROUND_SCALE, isOnWater } from '../core/valley.js';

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

function firstDrop(position, start, period) {
  return position + Math.ceil((start - position) / period) * period;
}

// Moonlight breaks on the moving surface. Anchor each group to a bend,
// leaving the middle of the road clear. No marker follows a hidden unit.
function moonlight(ctx, w, view, time) {
  const still = view.reduced || view.crowded;
  const level = w.weather.night * (1 - .9 * w.weather.rain);
  if (level < .05) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#caefff';
  for (let i = -6; i <= 6; i++) {
    const u = i * 372 + 132;
    const spot = riverPoint(u, 26 * Math.sin(i));
    if (!view.inView(spot.x, spot.y, 135)) continue;
    if (!isOnWater(w, spot)) continue;
    ctx.globalAlpha = level;
    halo(ctx, spot.x, spot.y, 103, 120, '#84dbff', .21);
    for (let j = 0; j < (still ? 10 : 21); j++) {
      const a = hashCoords(i, j, 937);
      const b = hashCoords(j, 15, i);
      const t = (still ? 0 : time * 2.1) + a * 39;
      const x = spot.x + (a - .5) * 77 + Math.sin(t) * 3;
      const y = spot.y + (b - .5) * 148 + Math.cos(t) * 3;
      if (!isOnWater(w, { x, y })) continue;
      ctx.globalAlpha = level * (.36 + .26 * Math.sin(t)) * (1 - .7 * Math.abs(2 * b - 1));
      ctx.lineWidth = 1.8 + b * 1.5;
      ctx.beginPath();
      ctx.moveTo(x - 3, y);
      ctx.lineTo(x + 15 + 7 * Math.cos(t), y - 1.6);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawRiverWeather(ctx, w, view) {
  const sky = w.weather;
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
    // Moonlight follows the river, not the camera. Include the terrain
    // outside the playable square at the two starting fountains.
    const night = ctx.createLinearGradient(0, WORLD_H, WORLD_W, 0);
    night.addColorStop(0, '#10143c');
    night.addColorStop(.42, '#081341');
    night.addColorStop(.5, '#153666');
    night.addColorStop(.58, '#081341');
    night.addColorStop(1, '#10143c');
    ctx.fillStyle = night;
    ctx.globalAlpha = sky.night * .58 + sky.rain * .084;
    ctx.fillRect(-VALLEY_MARGIN, -VALLEY_MARGIN, WORLD_W + VALLEY_MARGIN * 2, WORLD_H + VALLEY_MARGIN * 2);
  }
  if (sky.dawn) {
    const dawn = ctx.createLinearGradient(0, WORLD_H, WORLD_W, 0);
    dawn.addColorStop(0, '#ffd88e');
    dawn.addColorStop(.5, '#ffcfa0');
    dawn.addColorStop(1, '#ffaca2');
    ctx.globalAlpha = sky.dawn * .19;
    ctx.fillStyle = dawn;
    ctx.fillRect(-VALLEY_MARGIN, -VALLEY_MARGIN, WORLD_W + VALLEY_MARGIN * 2, WORLD_H + VALLEY_MARGIN * 2);
  }
  moonlight(ctx, w, view, time);
  if (sky.rain && !view.reduced) {
    // Anchor drops to the ground so panning does not drag the spray.
    ctx.globalAlpha = sky.rain * .48;
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#d0f6ff';
    ctx.beginPath();
    // Repeat across the entire projected ground on wide screens and
    // when a long skill pulls the camera out. Only the visible tiles draw.
    const halfW = view.width / (2 * view.camera.camZoom);
    const halfH = view.height / (2 * view.camera.camZoom * GROUND_SCALE);
    for (let i = 0; i < 190; i++) {
      const fall = time * 1.8 + hashCoords(i, 238), lap = Math.floor(fall);
      const f = fall - lap;
      const x0 = firstDrop(hashCoords(i, lap) * 1500, camX - halfW - 74, 1500);
      const y0 = firstDrop(hashCoords(lap, i) * 1120, camY - halfH, 1120);
      for (let x = x0; x <= camX + halfW + 10; x += 1500) {
        for (let y = y0; y <= camY + halfH + 205; y += 1120) {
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
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}
