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

export function createCourtyardBackdrop(pxW, pxH, dpr, camX, camY, halfW, halfH, scale, themeId = 'ink') {
  if (typeof document === 'undefined') return null;
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.round(pxW * dpr));
  off.height = Math.max(1, Math.round(pxH * dpr));
  const ctx = off.getContext('2d');
  if (!ctx) return null;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const isPaper = themeId === 'paper';

  const sky = ctx.createRadialGradient(
    camX + pxW * 0.14,
    camY - pxH * 0.18,
    30,
    camX,
    camY,
    Math.max(pxW, pxH) * 0.85
  );
  if (isPaper) {
    sky.addColorStop(0, '#f7f1e3');
    sky.addColorStop(0.65, '#eee5d1');
    sky.addColorStop(1, '#e1d5bc');
  } else {
    sky.addColorStop(0, '#181a24');
    sky.addColorStop(0.58, '#0c0d12');
    sky.addColorStop(1, '#06070a');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, pxW, pxH);

  const moonX = pxW * 0.74;
  const moonY = Math.max(92, pxH * 0.24);
  const moonR = Math.min(pxW, pxH) * 0.16;

  const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.3, moonX, moonY, moonR * 2.5);
  if (isPaper) {
    halo.addColorStop(0, 'rgba(200, 43, 48, 0.16)');
    halo.addColorStop(1, 'rgba(200, 43, 48, 0)');
  } else {
    halo.addColorStop(0, 'rgba(244, 232, 198, 0.17)');
    halo.addColorStop(0.55, 'rgba(226, 168, 75, 0.06)');
    halo.addColorStop(1, 'rgba(226, 168, 75, 0)');
  }
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR * 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isPaper ? 'rgba(200, 43, 48, 0.22)' : 'rgba(244, 238, 222, 0.16)';
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();

  const drawRidge = (baseY, amp, freqShift, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, pxH);
    ctx.lineTo(0, baseY);
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const x = (pxW * i) / steps;
      const y =
        baseY -
        Math.sin(i * 0.7 + freqShift) * amp -
        Math.cos(i * 1.3 + freqShift * 2) * (amp * 0.45);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(pxW, pxH);
    ctx.closePath();
    ctx.fill();
  };

  drawRidge(
    moonY + moonR * 0.55,
    38,
    0.8,
    isPaper ? 'rgba(40, 36, 30, 0.065)' : 'rgba(18, 22, 32, 0.55)'
  );
  drawRidge(
    moonY + moonR * 0.95,
    26,
    2.4,
    isPaper ? 'rgba(40, 36, 30, 0.095)' : 'rgba(13, 15, 22, 0.78)'
  );

  const toriiX = moonX - moonR * 0.95;
  const toriiY = moonY + moonR * 0.62;
  ctx.save();
  ctx.translate(toriiX, toriiY);
  ctx.fillStyle = isPaper ? 'rgba(30, 26, 22, 0.16)' : 'rgba(10, 11, 16, 0.72)';
  ctx.fillRect(-16, -24, 3.2, 24);
  ctx.fillRect(12.8, -24, 3.2, 24);
  ctx.fillRect(-20, -19, 40, 2.8);
  ctx.beginPath();
  ctx.moveTo(-24, -26);
  ctx.quadraticCurveTo(0, -23, 24, -26);
  ctx.lineTo(22, -23);
  ctx.quadraticCurveTo(0, -20.5, -22, -23);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Single organic paper / charcoal fiber grain pass baked into offscreen backdrop
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 128;
  gCanvas.height = 128;
  const gCtx = gCanvas.getContext('2d');
  if (gCtx) {
    const img = gCtx.createImageData(128, 128);
    let seed = 881723;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const n = (seed >>> 24) & 255;
      img.data[i] = isPaper ? 36 : 248;
      img.data[i + 1] = isPaper ? 30 : 242;
      img.data[i + 2] = isPaper ? 22 : 225;
      img.data[i + 3] = n > 195 ? (isPaper ? 10 : 7) : 0;
    }
    gCtx.putImageData(img, 0, 0);
    const pat = ctx.createPattern(gCanvas, 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, pxW, pxH);
    }
  }

  ctx.save();
  ctx.translate(camX, camY);
  ctx.scale(scale, scale);

  const aw = halfW * 2;
  const ah = halfH * 2;

  ctx.fillStyle = isPaper ? 'rgba(248, 243, 232, 0.78)' : 'rgba(17, 19, 25, 0.82)';
  ctx.beginPath();
  ctx.roundRect(-halfW, -halfH, aw, ah, 10);
  ctx.fill();

  ctx.fillStyle = isPaper ? 'rgba(20, 21, 26, 0.028)' : 'rgba(244, 241, 234, 0.022)';
  for (let s = -halfW + 44; s < halfW - 30; s += 68) {
    ctx.fillRect(s, -16, 46, 32);
  }
  for (let s = -halfH + 44; s < halfH - 30; s += 68) {
    ctx.fillRect(-16, s, 32, 46);
  }

  ctx.strokeStyle = isPaper ? 'rgba(20, 21, 26, 0.065)' : 'rgba(226, 168, 75, 0.065)';
  ctx.lineWidth = 1.1;
  const maxRippleR = Math.min(halfW, halfH) * 0.82;
  for (let r = 82; r <= maxRippleR; r += 36) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = isPaper ? 'rgba(20, 21, 26, 0.22)' : 'rgba(226, 168, 75, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-halfW, -halfH, aw, ah, 10);
  ctx.stroke();

  const bLen = 18;
  ctx.strokeStyle = isPaper ? 'rgba(184, 130, 36, 0.55)' : 'rgba(226, 168, 75, 0.55)';
  ctx.lineWidth = 2.2;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cxCorner = sx * (halfW - 6);
      const cyCorner = sy * (halfH - 6);
      ctx.beginPath();
      ctx.moveTo(cxCorner - sx * bLen, cyCorner);
      ctx.lineTo(cxCorner, cyCorner);
      ctx.lineTo(cxCorner, cyCorner - sy * bLen);
      ctx.stroke();
    }
  }

  const lx = halfW - 30;
  const ly = halfH - 30;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const px = sx * lx;
      const py = sy * ly;
      const glow = ctx.createRadialGradient(px, py, 3, px, py, 82);
      glow.addColorStop(0, isPaper ? 'rgba(226, 168, 75, 0.22)' : 'rgba(226, 168, 75, 0.24)');
      glow.addColorStop(1, 'rgba(226, 168, 75, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(px, py, 82, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isPaper ? '#57534e' : '#262933';
      ctx.beginPath();
      ctx.roundRect(px - 8, py - 8, 16, 16, 3);
      ctx.fill();

      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
  return off;
}
