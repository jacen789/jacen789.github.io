import { hashCoords } from '../../../../shared/rng.js';
import { SpriteSheet, sheetReady } from './sprite-sheet.js';
import { FORD, fordOutline, fordTip } from '../core/stone-ford.js';
import { DRIFT_SLOTS, FEED_AT, driftDistance } from '../core/field-motion.js';
import { GULLY, POOL, RUN, basin } from '../core/river-weather.js';
import { VALLEY_MARGIN, WORLD_H, WORLD_W, riverPoint } from '../core/constants.js';
import { halo } from './space.js';
import { GROUND_SCALE, hasWaterPath, isOnWater } from '../core/valley.js';

const shelf = new SpriteSheet(new URL('../../art/stone-ford.webp?v=211', import.meta.url), { deferred: true });
const relief = new SpriteSheet(new URL('../../art/headwater.webp?v=207', import.meta.url), { deferred: true });
const angle = Math.atan2(GULLY.y - POOL.y, GULLY.x - POOL.x);

// Warm the two views when a match opens. Waiting for camera contact
// would briefly replace the stone with a flat patch on a cold device.
export function prepareRiver() {
  shelf.prepare();
  relief.prepare();
}

// Small rafts of leaves come down with the last runoff. They belong
// to the surface: neither their timing nor their colour reads the fish.
function drift(ctx, world, side, time, heading) {
  const pool = side > 0 ? POOL : { x: WORLD_W - POOL.x, y: WORLD_H - POOL.y };
  if (!isOnWater(world, pool)) return;
  const dx = Math.cos(heading), dy = Math.sin(heading);
  const at = {};
  const opacity = ctx.globalAlpha * world.weather.foraging;
  ctx.save();
  for (let i = 0; i < DRIFT_SLOTS; i++) {
    const x = driftDistance(time, i);
    const y = 7 * Math.sin((x - 24) / 26) + 8 * Math.sin(i * 2.4 + x * .043);
    at.x = pool.x + dx * x - dy * y;
    at.y = pool.y + dy * x + dx * y;
    if (!hasWaterPath(world, pool, at)) continue;
    ctx.save();
    ctx.globalAlpha = opacity * Math.min(1, (x + 22) / 18, (RUN + 17 - x) / 20);
    ctx.translate(x, y);
    ctx.rotate(i * 2 + .7 * Math.sin(time * 2 + i));
    ctx.fillStyle = '#193f40';
    ctx.beginPath();
    ctx.ellipse(-.6, 1, 7.8, 3.9, .25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = i % 2 ? '#bfdf8c' : '#e7bd61';
    ctx.beginPath();
    ctx.ellipse(0, 0, 7, 3.1, .25, 0, Math.PI * 2);
    ctx.fill();
    if (i % 3 === 0 && x < FEED_AT) {
      ctx.fillStyle = '#ff8e43';
      ctx.beginPath();
      ctx.arc(4, -2.6, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe4a4';
      ctx.fillRect(3, -5, 2, 2);
    }
    ctx.restore();
  }
  ctx.restore();
}

function channel(ctx, world, side, time) {
  const sky = world.weather;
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
  if (sky.foraging > 0) drift(ctx, world, side, time, heading);
  ctx.restore();
}

// Clip both sides of the baked rock at the exact wet/dry boundary.
// Leave a faint submerged silhouette to predict the next ebb.
function drawShelf(ctx, sky, side, x, y, time) {
  ctx.save();
  const rim = fordOutline(sky, side);
  const mid = rim.length / 2;
  if (sheetReady(shelf)) {
    const cut = fordTip(sky);
    ctx.save();
    ctx.translate(x, y);
    const angle = Math.atan2(.8 * side, -.6 * side);
    for (const wet of [false, true]) {
      if (wet ? sky.level <= .08 : !mid) continue;
      ctx.save();
      if (mid && sky.level > .08) {
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.rect(cut, -300, wet ? 480 : -480, 600);
        ctx.clip();
        ctx.rotate(-angle);
      }
      if (wet) ctx.globalAlpha *= .36;
      ctx.drawImage(shelf.source, wet ? 600 : 0, side > 0 ? 0 : 516, 600, 516, -150, -150, 300, 300);
      ctx.restore();
    }
    ctx.restore();
  } else if (mid) {
    ctx.fillStyle = '#abac8a';
    ctx.beginPath();
    for (const p of rim) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.fill();
  }
  if (mid && sky.level > .08) {
    const a = rim[mid - 1], b = rim[mid];
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#c4fff1';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    for (let i = 1; i <= 9; i++) {
      const wave = Math.sin(2 * i + 3 * time) * 2;
      ctx.lineTo(a.x + (b.x - a.x) * i / 9 + wave, a.y + (b.y - a.y) * i / 9 - wave);
    }
    ctx.stroke();
  }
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
    const x = side > 0 ? FORD.x : WORLD_W - FORD.x;
    const y = side > 0 ? FORD.y : WORLD_H - FORD.y;
    if (view.inView(x, y, 175)) drawShelf(ctx, sky, side, x, y, time);
    if (view.inView(side > 0 ? POOL.x : WORLD_W - POOL.x, side > 0 ? POOL.y : WORLD_H - POOL.y, 230)) {
      channel(ctx, w, side, time);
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
