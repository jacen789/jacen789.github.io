/**
 * Courtyard Backdrop & Calligraphic Watermark for 《一闪 · ISSEN》
 */

export function drawKanjiWatermark(ctx, kanji, themeId = 'ink', alphaOverride = null) {
  if (!kanji) return;
  ctx.save();
  ctx.font = '800 176px "Noto Serif SC", "Songti SC", "STSong", "PingFang SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle =
    themeId === 'paper'
      ? `rgba(20, 21, 26, ${alphaOverride ?? 0.045})`
      : `rgba(244, 241, 234, ${alphaOverride ?? 0.032})`;
  ctx.fillText(kanji, 0, 8);
  ctx.restore();
}

// Bake once per size/theme. Rotate the floor for a vertical field instead of stretching it.
export function createCourtyardBackdrop(pxW, pxH, dpr, camX, camY, halfW, halfH, scale, themeId, court) {
  const off = document.createElement('canvas');
  off.width = Math.round(pxW * dpr);
  off.height = Math.round(pxH * dpr);
  const ctx = off.getContext('2d');
  if (!ctx) return null;
  const paper = themeId === 'paper';
  const w = halfW * scale;
  const h = halfH * scale;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = paper ? '#f1ebde' : '#0a0e14';
  ctx.fillRect(0, 0, pxW, pxH);
  ctx.translate(camX, camY);
  ctx.beginPath();
  ctx.roundRect(-w, -h, 2 * w, 2 * h, 6);
  ctx.fillStyle = paper ? '#fff8e8' : '#151e27';
  ctx.fill();
  if (court?.naturalWidth) {
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = paper ? .23 : .82;
    if (paper) ctx.filter = 'grayscale(1) sepia(.45)';
    if (h > w) ctx.rotate(Math.PI / 2);
    const x = Math.max(w, h);
    const y = Math.min(w, h);
    ctx.drawImage(court, -x, -y, 2 * x, 2 * y);
    ctx.restore();
  }
  ctx.strokeStyle = paper ? '#b79861' : '#cbaf7355';
  ctx.stroke();
  ctx.strokeStyle = paper ? '#aa6a27' : '#dfba73';
  ctx.lineWidth = 2;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sx * (w - 26), sy * (h - 6));
      ctx.lineTo(sx * (w - 6), sy * (h - 6));
      ctx.lineTo(sx * (w - 6), sy * (h - 26));
      ctx.stroke();
    }
  }
  return off;
}
