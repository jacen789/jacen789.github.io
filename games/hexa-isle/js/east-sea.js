/** 东海的晨光与海鸟。底图只在棋盘大小改变时绘制。 */
import { hashCoords } from '../../../shared/rng.js';

function peak(ctx, x, shore, width, height, color) {
  ctx.save();
  ctx.translate(x, shore);
  ctx.scale(width, height);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-1, 0);
  ctx.bezierCurveTo(-0.49, -0.06, -0.33, -0.88, -0.19, -0.82);
  ctx.bezierCurveTo(-0.15, -0.77, -0.08, -1.17, 0.08, -0.96);
  ctx.bezierCurveTo(0.34, -0.66, 0.27, -0.28, 0.54, -0.23);
  ctx.lineTo(0.62, -0.27);
  ctx.lineTo(1, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function tide(ctx, x, y, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#cfffea38';
  // 层层回卷的浪尖
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(-85, 6 * i);
    ctx.bezierCurveTo(-36, 6 * i, -25, -34 + 7 * i, 7, -34 + 4 * i);
    ctx.bezierCurveTo(24, -34 + 4 * i, 21 - i, -12, 9 - i, -15);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-20 + 12 * i, 1 + i * 4);
    ctx.bezierCurveTo(16, 6 + i * 2, 45, -14 + i * 4, 80, -7 + i * 3);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawEastSea(ctx, width, height) {
  const horizon = Math.min(86, height * 0.13);
  const dawn = ctx.createLinearGradient(0, 0, 0, height);
  dawn.addColorStop(0, '#f9dab2');
  dawn.addColorStop(horizon / height, '#a4d1ba');
  dawn.addColorStop(0.27, '#469c98');
  dawn.addColorStop(0.58, '#207477');
  dawn.addColorStop(1, '#0c494e');
  ctx.fillStyle = dawn;
  ctx.fillRect(0, 0, width, height);
  const sunX = width * 0.21;
  const sunY = horizon * 0.59;
  const light = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, height * 0.65);
  light.addColorStop(0, '#ffedbe');
  light.addColorStop(1, '#ffe9b300');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#fffadb';
  ctx.beginPath();
  ctx.arc(sunX, sunY, horizon * 0.32, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 12; i++) {
    const x = i * 0.09 * width;
    const proximity = Math.min(1, Math.abs(sunX - x) / (horizon * 1.9));
    const h = (0.1 + hashCoords(i, 17, 3) * 0.73) * proximity;
    peak(ctx, x, horizon, width * 0.13, horizon * h, '#4d989447');
  }
  for (const [x, h] of [[0.56, 0.32], [0.92, 0.63], [1.02, 0.89], [0, 0.54], [0.09, 0.26]]) {
    peak(ctx, x * width, horizon, width * 0.13, horizon * h, '#226b6982');
  }
  // 金色水路
  for (let i = 0; i < 100; i++) {
    const depth = hashCoords(i, 67, 59);
    const x = sunX + (hashCoords(i, 39, 7) - 0.5) * (1.8 + depth) * horizon;
    const y = horizon + depth * depth * height * 0.53;
    ctx.fillStyle = 'rgba(255,248,199,' + (0.8 * (1 - depth)) + ')';
    ctx.fillRect(x, y, hashCoords(i, 19, 13) * horizon * 0.56, 0.5 + depth);
  }
  for (let i = 0; i < Math.min(500, width); i++) {
    const depth = hashCoords(i, 51, 19);
    const x = width * hashCoords(i, 6, 31);
    const y = horizon + (height - horizon) * depth;
    ctx.fillStyle = i % 2 ? '#ddf9ea25' : '#00393c17';
    ctx.fillRect(x, y, 3 + hashCoords(i, 14, 13) * 35, 0.6 + depth);
  }
  const unit = Math.min(1.45, width / 620, height / 380);
  for (const [nx, ny, size] of [[0.05, 0.51, 0.6], [0.12, 0.82, 1.2], [0.25, 0.93, 0.73],
    [1, 0.44, 0.82], [0.87, 0.7, 0.72], [0.95, 0.89, 1.25], [0.7, 0.96, 0.65]]) {
    tide(ctx, nx * width, ny * height, unit * size);
  }
}

/** 白喙、赤足、文首。翼尖绕翼根转动，落石后空喙飞走。 */
export function drawSeabird(ctx, x, y, scale, phase = 0, carrying = true) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const ink = '#162e43';
  function wing(t, color) {
    ctx.save();
    ctx.rotate(t);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 1);
    ctx.quadraticCurveTo(-5, -18, -37, -22);
    ctx.quadraticCurveTo(-31, -16, -24, -13);
    ctx.lineTo(-33, -14);
    ctx.quadraticCurveTo(-30, -9, -20, -6);
    ctx.lineTo(-25, -6);
    ctx.quadraticCurveTo(-17, 2, 0, 1);
    ctx.fill();
    ctx.restore();
  }
  const flap = Math.sin(phase) * 0.6;
  wing(0.72 + flap, '#45566d');
  ctx.lineWidth = 2.3;
  ctx.strokeStyle = '#ce4725';
  ctx.beginPath();
  ctx.moveTo(-7, 6);
  ctx.lineTo(-13, 10);
  ctx.lineTo(-10, 10);
  ctx.moveTo(-1, 6);
  ctx.lineTo(-6, 11);
  ctx.lineTo(-3, 11);
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(-34, 1);
  ctx.quadraticCurveTo(-18, 1, -5, -4);
  ctx.lineTo(18, -5);
  ctx.bezierCurveTo(13, 7, 1, 14, -21, 6);
  ctx.lineTo(-33, 8);
  ctx.lineTo(-26, 4);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(11, -5, 9, 0, Math.PI * 2);
  ctx.fill();
  wing(flap, '#243f59');
  ctx.fillStyle = '#dd5221';
  ctx.beginPath();
  ctx.moveTo(17, -11);
  ctx.bezierCurveTo(9, -19, 4, -12, -3, -21);
  ctx.quadraticCurveTo(-2, -13, 6, -11);
  ctx.lineTo(1, -12);
  ctx.quadraticCurveTo(6, -6, 17, -11);
  ctx.fill();
  ctx.fillStyle = '#fffbe2';
  ctx.beginPath();
  ctx.moveTo(18, -6);
  ctx.quadraticCurveTo(26, -6, 29, 1);
  ctx.lineTo(18, -1);
  ctx.fill();
  for (const [s, color] of [[2.6, '#ffd786'], [1.5, '#142637']]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(14, -6, s, 0, Math.PI * 2);
    ctx.fill();
  }
  if (carrying) {
    ctx.fillStyle = '#f2a32c';
    ctx.strokeStyle = '#fff0a6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(25, 4, 6, 4, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
