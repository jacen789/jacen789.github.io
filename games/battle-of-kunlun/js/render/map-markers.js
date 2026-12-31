import { HERO_ROSTER, WORLD_W, WORLD_H } from '../core/constants.js';
import { clamp } from '../core/math.js';
import { teamPalette } from '../core/roster.js';
import { markOpponent } from './space.js';
import { drawBeast } from './sprites.js';

const INK = '#051421';
const GOLD = '#ffe37b';
const TAU = Math.PI * 2;

// The padded scenery outside the valley is not part of the minimap.
// Clip each edge independently, including at the two fountains.
export function mapViewport(left, top, width, height, size) {
  const x = clamp(left / WORLD_W, 0, 1) * size;
  const y = clamp(top / WORLD_H, 0, 1) * size;
  const right = clamp((left + width) / WORLD_W, 0, 1) * size;
  const bottom = clamp((top + height) / WORLD_H, 0, 1) * size;
  return { x, y, w: right - x, h: bottom - y };
}

export function drawViewport(ctx, frame, size, peek) {
  const { x, y, w, h } = mapViewport(...frame, size);
  ctx.save();
  ctx.fillStyle = peek ? '#ffda7214' : '#ceffff0a';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = peek ? '#ffdf8f' : '#d8fbffc2';
  ctx.lineWidth = peek ? 2.2 : 1.5;
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}

function disc(ctx, r, fill, border, weight) {
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = weight;
  ctx.stroke();
}

function pointer(ctx, angle, r) {
  ctx.save();
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(-r * .62, -r * .71);
  ctx.lineTo(-r * .26, 0);
  ctx.lineTo(-r * .62, r * .71);
  ctx.closePath();
  ctx.fillStyle = GOLD;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// Keep the exact ground points. A tightly grouped squad must not look
// as if it is already across a wall. Draw the pilot last.
function paintToken(ctx, m, self, allied, palette, detail) {
  const bearing = m.strideAngle ?? m.angle ?? 0;
  if (m.overlordBuffTimer > 0) disc(ctx, detail ? 18 : 10, '#ffdc8242', GOLD, 1.8);
  if (detail) {
    disc(ctx, 15, palette.dark, INK, 3.4);
    const beast = HERO_ROSTER[m.heroIdx];
    if (beast) drawBeast(ctx, 12.5, beast, palette.color);
    ctx.beginPath();
    ctx.arc(0, 0, 15, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(m.hp / (m.maxHp || 1), 0, 1));
    ctx.strokeStyle = self ? GOLD : palette.color;
    ctx.lineWidth = 3.6;
    ctx.stroke();
    if (self) {
      ctx.rotate(bearing);
      ctx.translate(21, 0);
      pointer(ctx, 0, 8.2);
    }
  } else if (self) {
    disc(ctx, 10, allied ? '#095678' : palette.dark, allied ? '#d7faff' : palette.color, 1.5);
    pointer(ctx, bearing, 9.6);
  } else if (allied) {
    disc(ctx, 6.3, palette.color, INK, 2.3);
    disc(ctx, 4.6, palette.dark, palette.light, 1.6);
  } else {
    // Shape as well as colour distinguishes an opponent from a friend.
    ctx.beginPath();
    ctx.moveTo(0, 8.5);
    ctx.lineTo(-7.3, -5.5);
    ctx.lineTo(7.3, -5.5);
    ctx.closePath();
    ctx.fillStyle = palette.color;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = palette.light;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

export function drawMapHeroes(ctx, world, myTeam, size, detail, highContrast = false) {
  // The caller passes only the scouted, camera-oriented field.
  for (let layer = 0; layer < 3; layer++) for (const m of world.mechs || []) {
    if (!m || m.dead) continue;
    const allied = m.team === myTeam;
    const self = m.id === world.localMechId;
    if ((self ? 2 : allied ? 0 : 1) !== layer) continue;
    const marked = highContrast && !allied;
    const inset = detail ? 15 : 7;
    const x = clamp(m.x / WORLD_W * size, inset, size - inset);
    const y = clamp(m.y / WORLD_H * size, inset, size - inset);
    ctx.save();
    ctx.translate(x, y);
    paintToken(ctx, m, self, allied, teamPalette(m.team, myTeam, highContrast), detail);
    if (marked) markOpponent(ctx, detail ? 18 : 9, detail ? 1.9 : 1.45);
    ctx.restore();
  }
}
