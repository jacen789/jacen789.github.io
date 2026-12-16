import { clamp } from './math.js';

/**
 * Tapered Calligraphic Curved Katana Slash Ribbon with outer golden glow and razor-white edge.
 */
export function drawCalligraphicSlash(ctx, arc, themeId = 'ink') {
  const progress = clamp(arc.life / arc.maxLife, 0, 1);
  if (progress <= 0) return;

  const isPaper = themeId === 'paper';
  const dx = arc.x2 - arc.x1;
  const dy = arc.y2 - arc.y1;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;

  const midX = (arc.x1 + arc.x2) * 0.5;
  const midY = (arc.y1 + arc.y2) * 0.5;
  const bow = Math.min(26, len * 0.08) * (arc.iai ? 1.35 : 1);
  const bellyW = (arc.width || 24) * 0.68 * progress;

  ctx.save();
  ctx.globalAlpha = progress;

  ctx.fillStyle = arc.iai
    ? isPaper
      ? '#d97706'
      : '#f59e0b'
    : isPaper
    ? '#b88224'
    : '#e2a84b';
  ctx.beginPath();
  ctx.moveTo(arc.x1, arc.y1);
  ctx.quadraticCurveTo(midX + nx * (bow + bellyW), midY + ny * (bow + bellyW), arc.x2, arc.y2);
  ctx.quadraticCurveTo(midX + nx * (bow - bellyW * 0.55), midY + ny * (bow - bellyW * 0.55), arc.x1, arc.y1);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = isPaper ? '#14151a' : '#fffbeb';
  ctx.lineWidth = Math.max(1.5, bellyW * 0.36);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(arc.x1, arc.y1);
  ctx.quadraticCurveTo(midX + nx * (bow + bellyW * 0.2), midY + ny * (bow + bellyW * 0.2), arc.x2, arc.y2);
  ctx.stroke();

  ctx.restore();
}
