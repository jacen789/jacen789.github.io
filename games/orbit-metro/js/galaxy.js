/** The star chart is painted once per camera position, in CSS pixels. */
import { hashCoords } from '../../../shared/rng.js';

function silkCloud(ctx, x, y, width, reverse) {
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(reverse ? -width : width, width);
  ctx.lineWidth = 1.25 / width;
  ctx.fillStyle = '#a779a844';
  ctx.strokeStyle = '#ffcc9488';
  for (let j = 0; j < 3; j++) {
    ctx.beginPath();
    ctx.moveTo(-0.09, 0.22);
    ctx.lineTo(-0.09, -0.14);
    ctx.bezierCurveTo(0.22, -0.28, 0.15, -0.03, 0.36, -0.1);
    ctx.bezierCurveTo(0.61, -0.19, 0.45, 0.08, 0.76, -0.01);
    ctx.quadraticCurveTo(0.83, -0.03, 1, 0.02);
    ctx.bezierCurveTo(0.7, 0, 0.51, 0.25, 0, 0.2);
    ctx.fill();
    ctx.stroke();
    ctx.translate(0,0.032);
  }
  ctx.restore();
}

export function magpie(ctx, x, y, scale, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-22, -7);
  ctx.quadraticCurveTo(-13, -9, -4, -2);
  ctx.quadraticCurveTo(-3, -11, 9, -14);
  ctx.lineTo(4, -7);
  ctx.lineTo(6, -7);
  ctx.lineTo(3, -2);
  ctx.quadraticCurveTo(7, -6, 11, -3);
  ctx.lineTo(17, -3);
  ctx.lineTo(9, 0);
  ctx.quadraticCurveTo(3, 6, -6, 3);
  ctx.lineTo(-24, 10);
  ctx.lineTo(-10, 0);
  ctx.lineTo(-18, -3);
  ctx.lineTo(-15, -4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawStarChart(ctx, width, height) {
  const sky = ctx.createLinearGradient(0, 0, width * 0.4, height);
  sky.addColorStop(0, '#242147');
  sky.addColorStop(0.48, '#171f46');
  sky.addColorStop(1, '#111835');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  const size = Math.min(width, height);
  const x = width * 0.15;
  const y = height * 0.17;
  const r = Math.min(65, size * 0.1);
  const twilight = ctx.createRadialGradient(x, y, 0, x, y, Math.max(1, 4 * r));
  twilight.addColorStop(0, '#eb8e8370');
  twilight.addColorStop(1, '#dc7f7a00');
  ctx.fillStyle = twilight;
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.fillStyle = '#f5c39a47';
  ctx.strokeStyle = '#fde6b365';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fill();
  ctx.stroke();
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(x - r * 1.4 + i * r * 0.47, y + r * (0.46 + 0.12 * i), r, 1);
  }
  magpie(ctx, x + r * 0.45, y - r * 0.06, r / 35, '#131e40c7');
  magpie(ctx, x - r * 0.34, y + r * 0.39, r / 59, '#131e40bb');
  magpie(ctx, x + r * 1.19, y - r * 0.57, r / 56, '#ffdea888');
  ctx.restore();
  for (let i = 0; i < Math.min(450, 75 + width * height / 2100); i++) {
    const px = hashCoords(i, 83, 37) * width;
    const py = hashCoords(i, 47, 17) * height;
    const length = Math.max(0.4, hashCoords(i, 67, 11) * 1.3);
    ctx.fillStyle = i % 3 ? '#a7b9fe85' : '#ffdfa8c4';
    if (i % 16 === 0) {
      ctx.fillRect(px - 3, py, 6, 0.8);
      ctx.fillRect(px, py - 3, 0.8, 6);
    } else ctx.fillRect(px, py, length, length);
  }
  const band = Math.min(width * 0.35, size * 0.47);
  silkCloud(ctx, 0, height * 0.95, band, false);
  silkCloud(ctx, width, height * 0.9, band * 1.12, true);
  silkCloud(ctx, width, 0, band * 0.76, true);
}
