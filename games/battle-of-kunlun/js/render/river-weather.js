import { hashCoords } from '../../../../shared/rng.js';
import { SpriteSheet, sheetReady } from './sprite-sheet.js';
import { FORD, JOINT, fordOutline, fordTip, hasNotch } from '../core/stone-ford.js';
import { DRIFT_SLOTS, FEED_AT, driftDistance } from '../core/field-motion.js';
import { GULLY, POOL, RUN, basin, rainExposure } from '../core/river-weather.js';
import { VALLEY_MARGIN, WORLD_H, WORLD_W, riverPoint } from '../core/constants.js';
import { halo, polygon } from './space.js';
import { GROUND_SCALE, hasWaterPath, isOnWater } from '../core/valley.js';

const shelf = new SpriteSheet(new URL('../../art/stone-ford.webp?v=333', import.meta.url), { deferred: true });
const relief = new SpriteSheet(new URL('../../art/headwater.webp?v=333', import.meta.url), { deferred: true });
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

// The joint is a crack in the exposed stone, not a radius around it.
// After a drum strike the two broken faces flank the live water texture.
function drawJoint(ctx, side, x, y, tip, split, time) {
  if (tip <= JOINT.start) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(.8 * side, -.6 * side));
  if (split) {
    for (const end of [JOINT.start, JOINT.end]) {
      if (end > tip) continue;
      const direction = end === JOINT.start ? 1 : -1;
      const far = side * direction > 0;
      for (let j = -4; j < 4; j++) {
        const v = j * 10;
        const l = 2 + hashCoords(j, end, 54) * 5;
        const a = end - direction * l;
        const b = end + direction * (far ? 6 : 2);
        polygon(ctx, [a, v, end, v + 1, b, v + 4, b, v + 10, a, v + 11],
          far ? '#685047' : '#8b8570', '#504438', 1.1);
        polygon(ctx, [a, v, end, v + 1, end, v + 8, a, v + 11],
          j % 2 ? '#c2b798' : '#edd7ac');
      }
      ctx.lineWidth = 2.3;
      ctx.strokeStyle = '#d9ffffcd';
      ctx.beginPath();
      for (let i = 0; i < 9; i++) {
        const s = end + direction * (8 + 2.8 * Math.sin(i + 3 * time));
        ctx.lineTo(s, -40 + 10 * i);
      }
      ctx.stroke();
    }
    // Foam streams across the gap. Frozen time keeps the cut readable
    // under reduced motion, and the water still rises over the lower lip.
    for (let i = 0; i < 5; i++) {
      const u = ((time * .7 + hashCoords(i, 5, 19)) % 1);
      const v = u * 104 - 52;
      const a = -16 + i * 9 + 2 * Math.sin(u * 5 + i);
      ctx.strokeStyle = '#c6fffc99';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(a, v);
      ctx.lineTo(a - 2, v + 10);
      ctx.lineTo(a + 1, v + 15);
      ctx.stroke();
    }
  } else if (tip > 9) {
    for (const line of [-1, 0]) {
      ctx.beginPath();
      for (let i = -4; i <= 4; i++) ctx.lineTo((i % 2 ? -3 : 4) + line * 3, i * 9);
      ctx.strokeStyle = line ? '#ffefc2' : '#4f493fb0';
      ctx.lineWidth = line ? 1.8 : 3;
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Clip both sides of the baked rock at the exact wet/dry boundary.
// Leave a faint submerged silhouette to predict the next ebb.
function drawShelf(ctx, world, side, x, y, time) {
  const { weather: sky } = world;
  const split = hasNotch(world.zones, side);
  ctx.save();
  if (split) {
    // Clip the dry and submerged sprites, the fallback silhouette and the
    // tide line together. Leave the river underneath the notch untouched.
    const angle = Math.atan2(.8 * side, -.6 * side);
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.rect(-250, -250, 500, 500);
    ctx.rect(JOINT.start, -220, JOINT.end - JOINT.start, 440);
    ctx.clip('evenodd');
    ctx.rotate(-angle);
    ctx.translate(-x, -y);
  }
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
  drawJoint(ctx, side, x, y, fordTip(sky), split, time);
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

// Gradients use world coordinates, so pans and device-pixel changes
// need no new colour stops. Keep one pair per canvas context.
const valleyLight = new WeakMap();
function lightAt(ctx) {
  let pair = valleyLight.get(ctx);
  if (!pair) {
    const night = ctx.createLinearGradient(0, WORLD_H, WORLD_W, 0);
    night.addColorStop(0, '#10143c');
    night.addColorStop(.42, '#081341');
    night.addColorStop(.5, '#153666');
    night.addColorStop(.58, '#081341');
    night.addColorStop(1, '#10143c');
    const dawn = ctx.createLinearGradient(0, WORLD_H, WORLD_W, 0);
    dawn.addColorStop(0, '#ffd88e');
    dawn.addColorStop(.5, '#ffcfa0');
    dawn.addColorStop(1, '#ffaca2');
    pair = { night, dawn };
    valleyLight.set(ctx, pair);
  }
  return pair;
}

export function drawRiverWeather(ctx, w, view) {
  const sky = w.weather;
  const time = view.reduced ? 0 : view.time;
  for (const side of [1, -1]) {
    const x = side > 0 ? FORD.x : WORLD_W - FORD.x;
    const y = side > 0 ? FORD.y : WORLD_H - FORD.y;
    if (view.inView(x, y, 175)) drawShelf(ctx, w, side, x, y, time);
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
    ctx.fillStyle = lightAt(ctx).night;
    ctx.globalAlpha = sky.night * .58 + sky.rain * .084;
    ctx.fillRect(-VALLEY_MARGIN, -VALLEY_MARGIN, WORLD_W + VALLEY_MARGIN * 2, WORLD_H + VALLEY_MARGIN * 2);
  }
  if (sky.dawn) {
    ctx.globalAlpha = sky.dawn * .19;
    ctx.fillStyle = lightAt(ctx).dawn;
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
    const drops = view.crowded || view.detail === false ? 84 : 190;
    for (let i = 0; i < drops; i++) {
      const fall = time * 1.8 + hashCoords(i, 238), lap = Math.floor(fall);
      const f = fall - lap;
      const x0 = firstDrop(hashCoords(i, lap) * 1500, camX - halfW - 74, 1500);
      const y0 = firstDrop(hashCoords(lap, i) * 1120, camY - halfH, 1120);
      for (let x = x0; x <= camX + halfW + 10; x += 1500) {
        for (let y = y0; y <= camY + halfH + 205; y += 1120) {
          if (hashCoords(i, lap, 75) > rainExposure(x, y)) continue;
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
