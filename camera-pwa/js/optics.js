/**
 * TrueView Optical DSP & Computer Vision Kernel
 * Pure ES6+ image analysis (Histogram, Sobel Focus Peaking, Zebra Highlight Warning,
 * Optical Color Profiles, Aspect Framing, and ISO-inspired Optical Calibration Target).
 */

export const OPTICAL_PROFILES = Object.freeze([
  Object.freeze({
    id: 'true',
    label: '原彩直出',
    cssFilter: 'none',
    desc: '1:1 传感器原生色彩还原',
  }),
  Object.freeze({
    id: 'mono',
    label: '银盐黑白',
    cssFilter: 'grayscale(1) contrast(1.22) brightness(1.02)',
    desc: 'Rec.709 银盐高反差单色曲线',
  }),
  Object.freeze({
    id: 'brass',
    label: '暖金胶片',
    cssFilter: 'sepia(0.22) contrast(1.08) saturate(1.12) brightness(1.02)',
    desc: '黄铜暖调暗部与柔和金属高光',
  }),
  Object.freeze({
    id: 'cinema',
    label: '钛蓝映画',
    cssFilter: 'contrast(1.14) saturate(0.92) hue-rotate(-6deg)',
    desc: '冷冽钛蓝阴影与低饱和映画质感',
  }),
  Object.freeze({
    id: 'vivid',
    label: '澄澈通透',
    cssFilter: 'contrast(1.1) saturate(1.18) brightness(1.03)',
    desc: '微对比 S 曲线与纯净通透色彩',
  }),
]);

export const OPTICAL_PROFILE_MAP = Object.freeze(
  Object.fromEntries(OPTICAL_PROFILES.map((p) => [p.id, p]))
);

export const ASPECT_RATIOS = Object.freeze([
  Object.freeze({ id: 'full', label: '原幅', ratio: null }),
  Object.freeze({ id: '4:3', label: '4:3', ratio: 4 / 3 }),
  Object.freeze({ id: '16:9', label: '16:9', ratio: 16 / 9 }),
  Object.freeze({ id: '3:2', label: '3:2', ratio: 3 / 2 }),
  Object.freeze({ id: '1:1', label: '1:1', ratio: 1 }),
]);

export const ASPECT_RATIO_MAP = Object.freeze(
  Object.fromEntries(ASPECT_RATIOS.map((a) => [a.id, a]))
);

function clampByte(v) {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/**
 * Compute centered crop geometry for a given aspect ratio preset inside source dimensions.
 */
export function computeAspectCrop(srcW, srcH, aspectId = 'full') {
  const w = Math.max(1, Math.floor(srcW));
  const h = Math.max(1, Math.floor(srcH));
  const spec = ASPECT_RATIO_MAP[aspectId];
  if (!spec || !spec.ratio) {
    return { sx: 0, sy: 0, sw: w, sh: h, outW: w, outH: h };
  }
  const srcRatio = w / h;
  let sw = w;
  let sh = h;
  if (srcRatio > spec.ratio) {
    sh = h;
    sw = Math.max(1, Math.min(w, Math.round(h * spec.ratio)));
  } else {
    sw = w;
    sh = Math.max(1, Math.min(h, Math.round(w / spec.ratio)));
  }
  const sx = Math.floor((w - sw) * 0.5);
  const sy = Math.floor((h - sh) * 0.5);
  return { sx, sy, sw, sh, outW: sw, outH: sh };
}

/**
 * Compute real-time RGB & Rec.709 Luminance Histogram + EV & clipping telemetry.
 */
export function computeHistogram(rgba, width, height, bins = 64) {
  const totalPixels = Math.max(1, Math.floor(width) * Math.floor(height));
  const r = new Uint32Array(bins);
  const g = new Uint32Array(bins);
  const b = new Uint32Array(bins);
  const luma = new Uint32Array(bins);

  const len = Math.min(rgba.length, totalPixels * 4);
  const scale = (bins - 1) / 255;
  let sumLuma = 0;
  let shadowClip = 0;
  let highlightClip = 0;
  let counted = 0;

  for (let i = 0; i + 3 < len; i += 4) {
    const rv = rgba[i];
    const gv = rgba[i + 1];
    const bv = rgba[i + 2];
    const y = 0.2126 * rv + 0.7152 * gv + 0.0722 * bv;

    sumLuma += y;
    if (y <= 6) shadowClip++;
    if (y >= 245) highlightClip++;

    r[Math.round(rv * scale)]++;
    g[Math.round(gv * scale)]++;
    b[Math.round(bv * scale)]++;
    luma[Math.round((y < 0 ? 0 : y > 255 ? 255 : y) * scale)]++;
    counted++;
  }

  const denom = Math.max(1, counted);
  let maxBin = 1;
  for (let k = 0; k < bins; k++) {
    if (luma[k] > maxBin) maxBin = luma[k];
    if (r[k] > maxBin) maxBin = r[k];
    if (g[k] > maxBin) maxBin = g[k];
    if (b[k] > maxBin) maxBin = b[k];
  }

  const meanLuma = sumLuma / denom;
  const evRaw = Math.log2(Math.max(1, meanLuma) / 118);
  const evOffset = Math.max(-4, Math.min(4, evRaw));

  return {
    bins,
    r,
    g,
    b,
    luma,
    maxBin,
    meanLuma,
    evOffset,
    shadowClipPct: (shadowClip / denom) * 100,
    highlightClipPct: (highlightClip / denom) * 100,
    pixelCount: counted,
  };
}

/**
 * Compute Sobel 3x3 Focus Peaking (cyan #38bdf8) & Zebra Highlight Warning (brass #e2a84b).
 */
export function computeOpticalAssists(
  srcRgba,
  width,
  height,
  {
    peaking = false,
    zebra = false,
    peakingThreshold = 135,
    zebraThreshold = 242,
    phase = 0,
  } = {}
) {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const total = w * h;
  const overlay = new Uint8ClampedArray(total * 4);
  if (!peaking && !zebra) {
    return { overlay, peakedPixels: 0, clippedPixels: 0 };
  }

  const lum = new Float32Array(total);
  const avail = Math.min(total, Math.floor(srcRgba.length / 4));
  for (let idx = 0; idx < avail; idx++) {
    const p = idx * 4;
    lum[idx] = 0.2126 * srcRgba[p] + 0.7152 * srcRgba[p + 1] + 0.0722 * srcRgba[p + 2];
  }

  let peakedPixels = 0;
  let clippedPixels = 0;
  const phaseInt = Math.floor(phase) & 7;

  if (zebra) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        if (lum[idx] >= zebraThreshold) {
          clippedPixels++;
          if (((x + y + phaseInt) & 7) < 3) {
            const o = idx * 4;
            overlay[o] = 226;
            overlay[o + 1] = 168;
            overlay[o + 2] = 75;
            overlay[o + 3] = 225;
          }
        }
      }
    }
  }

  if (peaking && w >= 3 && h >= 3) {
    for (let y = 1; y < h - 1; y++) {
      const r0 = (y - 1) * w;
      const r1 = y * w;
      const r2 = (y + 1) * w;
      for (let x = 1; x < w - 1; x++) {
        const tl = lum[r0 + x - 1];
        const tc = lum[r0 + x];
        const tr = lum[r0 + x + 1];
        const ml = lum[r1 + x - 1];
        const mr = lum[r1 + x + 1];
        const bl = lum[r2 + x - 1];
        const bc = lum[r2 + x];
        const br = lum[r2 + x + 1];

        const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const mag = (gx < 0 ? -gx : gx) + (gy < 0 ? -gy : gy);

        if (mag >= peakingThreshold) {
          peakedPixels++;
          const o = (r1 + x) * 4;
          overlay[o] = 56;
          overlay[o + 1] = 189;
          overlay[o + 2] = 248;
          overlay[o + 3] = 228;
        }
      }
    }
  }

  return { overlay, peakedPixels, clippedPixels };
}

/**
 * Deterministically apply an Optical Color Profile to an ImageData-compatible buffer
 * so exported JPG/PNG matches live optical styling cleanly without browser filter quirks.
 */
export function applyProfileToImageData(imageData, profileId = 'true') {
  if (!imageData?.data || profileId === 'true' || !OPTICAL_PROFILE_MAP[profileId]) {
    return imageData;
  }
  const data = imageData.data;

  for (let i = 0; i + 3 < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (profileId === 'mono') {
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const boosted = (y * 1.02 - 128) * 1.22 + 128;
      const v = clampByte(boosted);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
    } else if (profileId === 'brass') {
      const sr = r * 0.87 + g * 0.16 + b * 0.04;
      const sg = r * 0.07 + g * 0.88 + b * 0.04;
      const sb = r * 0.05 + g * 0.1 + b * 0.76;
      const lum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
      const satR = lum + (sr - lum) * 1.1;
      const satG = lum + (sg - lum) * 1.1;
      const satB = lum + (sb - lum) * 1.05;
      data[i] = clampByte((satR - 128) * 1.08 + 131);
      data[i + 1] = clampByte((satG - 128) * 1.08 + 130);
      data[i + 2] = clampByte((satB - 128) * 1.08 + 127);
    } else if (profileId === 'cinema') {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const coolR = lum + (r - lum) * 0.9 - 6;
      const coolG = lum + (g - lum) * 0.94 + 2;
      const coolB = lum + (b - lum) * 0.96 + 10;
      data[i] = clampByte((coolR - 128) * 1.14 + 128);
      data[i + 1] = clampByte((coolG - 128) * 1.14 + 128);
      data[i + 2] = clampByte((coolB - 128) * 1.14 + 128);
    } else if (profileId === 'vivid') {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const vr = lum + (r - lum) * 1.18;
      const vg = lum + (g - lum) * 1.18;
      const vb = lum + (b - lum) * 1.18;
      data[i] = clampByte((vr - 128) * 1.1 + 131);
      data[i + 1] = clampByte((vg - 128) * 1.1 + 131);
      data[i + 2] = clampByte((vb - 128) * 1.1 + 131);
    }
  }

  return imageData;
}

/**
 * Render an ISO-inspired Orbital Titanium Optical Calibration Target onto a Canvas 2D context.
 * Features high-contrast Siemens Star resolution wedges (for Sobel peaking), asymmetric
 * direction signage (for Real vs Mirror clarity), calibrated color swatches, and a sweeping
 * specular highlight strip (for Zebra highlight inspection).
 */
export function renderOpticalTestCard(
  ctx,
  width,
  height,
  timeSec = 0,
  { mirrored = false, compact = false } = {}
) {
  ctx.save();

  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const cx = w * 0.5;
  const cy = h * 0.5;

  // Ambient studio backdrop with subtle breathing exposure
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 0.9);
  const bg = ctx.createRadialGradient(cx, cy * 0.88, Math.min(w, h) * 0.06, cx, cy, Math.max(w, h) * 0.72);
  bg.addColorStop(0, `rgba(${Math.round(22 + pulse * 6)}, ${Math.round(38 + pulse * 8)}, ${Math.round(62 + pulse * 10)}, 1)`);
  bg.addColorStop(0.65, '#091220');
  bg.addColorStop(1, '#04080f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (mirrored) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }

  // Optical millimetric grid ticks
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  const gridStep = Math.max(24, Math.round(Math.min(w, h) / 10));
  for (let gx = cx % gridStep; gx < w; gx += gridStep) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = cy % gridStep; gy < h; gy += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  const minDim = Math.min(w, h);
  const isPortrait = h > w * 1.05;
  const scale = isPortrait ? w / 380 : minDim / 360;

  if (isPortrait) {
    // Portrait studio composition: Top (Siemens Star + 100 IRE strip) -> Center (REAL orientation plate) -> Bottom (6-patch bar)
    const starR = Math.max(32, w * 0.145);
    const starX = w * 0.34;
    const starY = h * 0.25;
    ctx.save();
    ctx.translate(starX, starY);
    ctx.fillStyle = '#070f1b';
    ctx.beginPath();
    ctx.arc(0, 0, starR + 6 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.5)';
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.stroke();

    const wedges = 24;
    const stepAng = (Math.PI * 2) / wedges;
    const rot = timeSec * 0.18;
    for (let i = 0; i < wedges; i++) {
      if (i % 2 !== 0) continue;
      const a0 = rot + i * stepAng;
      const a1 = a0 + stepAng;
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, starR, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(4, starR * 0.14), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const specW = Math.max(22, w * 0.085);
    const specH = Math.max(82, starR * 2);
    const specX = w * 0.72 - specW * 0.5;
    const specY = starY - specH * 0.5;
    const specGrad = ctx.createLinearGradient(specX, specY, specX, specY + specH);
    const hotPos = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(timeSec * 1.15));
    specGrad.addColorStop(0, '#475569');
    specGrad.addColorStop(Math.max(0.05, hotPos - 0.18), '#e2e8f0');
    specGrad.addColorStop(hotPos, '#ffffff');
    specGrad.addColorStop(Math.min(0.95, hotPos + 0.18), '#f8fafc');
    specGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = specGrad;
    ctx.beginPath();
    ctx.roundRect(specX, specY, specW, specH, 6 * scale);
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.55)';
    ctx.lineWidth = Math.max(1, 1.2 * scale);
    ctx.stroke();

    if (!compact) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = `600 ${Math.max(9, Math.round(10 * scale))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.fillText('100 IRE', specX + specW * 0.5, specY + specH + 14 * scale);
    }

    const plateW = Math.min(w * 0.86, 330 * scale);
    const plateH = Math.max(114, 130 * scale);
    const plateX = cx - plateW * 0.5;
    const plateY = h * 0.44;
    ctx.fillStyle = 'rgba(12, 22, 38, 0.88)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = Math.max(1.2, 1.6 * scale);
    ctx.beginPath();
    ctx.roundRect(plateX, plateY, plateW, plateH, 14 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.font = `${Math.max(10, Math.round(11.5 * scale))}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#7dd3fc';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText('L ◀ 真实左侧', plateX + 14 * scale, plateY + 12 * scale);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e2a84b';
    ctx.fillText('真实右侧 ▶ R', plateX + plateW - 14 * scale, plateY + 12 * scale);

    const markX = plateX + 40 * scale;
    const markY = plateY + plateH * 0.58;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(1.5, 2.2 * scale);
    ctx.beginPath();
    ctx.roundRect(markX - 18 * scale, markY - 12 * scale, 36 * scale, 24 * scale, 5 * scale);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(markX - 2 * scale, markY, 6.5 * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#e2a84b';
    ctx.beginPath();
    ctx.arc(markX + 11 * scale, markY - 6 * scale, 2.3 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 ${Math.max(20, Math.round(30 * scale))}px "JetBrains Mono", monospace`;
    ctx.fillText('REAL', markX + 30 * scale, markY - 5 * scale);
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 ${Math.max(10, Math.round(11.5 * scale))}px "Plus Jakarta Sans", "PingFang SC", sans-serif`;
    ctx.fillText('文字与左右方向保持一致', markX + 30 * scale, markY + 18 * scale);

    const patches = ['#38bdf8', '#2dd4bf', '#e2a84b', '#f43f5e', '#94a3b8', '#ffffff'];
    const barW = Math.min(w * 0.78, 300 * scale);
    const patchGap = 6 * scale;
    const patchW = (barW - patchGap * (patches.length - 1)) / patches.length;
    const patchH = Math.max(9, 12 * scale);
    const barX = cx - barW * 0.5;
    const barY = plateY + plateH + 26 * scale;
    patches.forEach((color, idx) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(barX + idx * (patchW + patchGap), barY, patchW, patchH, 3 * scale);
      ctx.fill();
    });

    ctx.restore();
    return;
  }

  // Left: High-contrast Siemens Star resolution target (triggers Sobel edge peaking)
  const starR = Math.max(30, minDim * 0.165);
  const starX = w * 0.21;
  const starY = h * 0.48;
  ctx.save();
  ctx.translate(starX, starY);
  ctx.fillStyle = '#070f1b';
  ctx.beginPath();
  ctx.arc(0, 0, starR + 7 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.5)';
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  ctx.stroke();

  const wedges = 24;
  const stepAng = (Math.PI * 2) / wedges;
  const rot = timeSec * 0.18;
  for (let i = 0; i < wedges; i++) {
    if (i % 2 !== 0) continue;
    const a0 = rot + i * stepAng;
    const a1 = a0 + stepAng;
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, starR, a0, a1);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(4, starR * 0.14), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Centerplate: Asymmetric REAL orientation badge (unmistakable under horizontal mirror)
  const plateW = Math.min(w * 0.44, 290 * scale);
  const plateH = Math.min(h * 0.44, 148 * scale);
  const plateX = w * 0.52 - plateW * 0.42;
  const plateY = cy - plateH * 0.52;
  const radius = 14 * scale;

  ctx.fillStyle = 'rgba(12, 22, 38, 0.88)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = Math.max(1.2, 1.6 * scale);
  ctx.beginPath();
  ctx.roundRect(plateX, plateY, plateW, plateH, radius);
  ctx.fill();
  ctx.stroke();

  // Axis markers inside plate
  const fontMono = `${Math.max(10, Math.round(12 * scale))}px "JetBrains Mono", monospace`;
  ctx.font = fontMono;
  ctx.fillStyle = '#7dd3fc';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText('L ◀ 真实左侧', plateX + 14 * scale, plateY + 12 * scale);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#e2a84b';
  ctx.fillText('真实右侧 ▶ R', plateX + plateW - 14 * scale, plateY + 12 * scale);

  // Asymmetric lens mark + crisp wordmark "REAL"
  const markX = plateX + 36 * scale;
  const markY = plateY + plateH * 0.56;
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = Math.max(1.5, 2.2 * scale);
  ctx.beginPath();
  ctx.roundRect(markX - 18 * scale, markY - 12 * scale, 36 * scale, 24 * scale, 5 * scale);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(markX - 2 * scale, markY, 6.5 * scale, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#e2a84b';
  ctx.beginPath();
  ctx.arc(markX + 11 * scale, markY - 6 * scale, 2.3 * scale, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 ${Math.max(18, Math.round(30 * scale))}px "JetBrains Mono", monospace`;
  ctx.fillText('REAL', markX + 30 * scale, markY - 5 * scale);
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 ${Math.max(10, Math.round(11.5 * scale))}px "Plus Jakarta Sans", "PingFang SC", sans-serif`;
  ctx.fillText('文字与左右方向保持一致', markX + 30 * scale, markY + 18 * scale);

  // Specular Highlight Calibration Strip (sweeps into >245 luma to trigger Zebra stripes)
  const specW = Math.max(18, w * 0.065);
  const specH = Math.max(70, h * 0.46);
  const specX = w * 0.855;
  const specY = cy - specH * 0.52;
  const specGrad = ctx.createLinearGradient(specX, specY, specX, specY + specH);
  const hotPos = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(timeSec * 1.15));
  specGrad.addColorStop(0, '#475569');
  specGrad.addColorStop(Math.max(0.05, hotPos - 0.18), '#e2e8f0');
  specGrad.addColorStop(hotPos, '#ffffff');
  specGrad.addColorStop(Math.min(0.95, hotPos + 0.18), '#f8fafc');
  specGrad.addColorStop(1, '#1e293b');
  ctx.fillStyle = specGrad;
  ctx.beginPath();
  ctx.roundRect(specX, specY, specW, specH, 6 * scale);
  ctx.fill();
  ctx.strokeStyle = 'rgba(226, 168, 75, 0.55)';
  ctx.lineWidth = Math.max(1, 1.2 * scale);
  ctx.stroke();

  if (!compact) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `600 ${Math.max(9, Math.round(10 * scale))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillText('100 IRE', specX + specW * 0.5, specY + specH + 14 * scale);
  }

  // Bottom 6-patch Orbital Titanium color + grayscale step bar
  const patches = ['#38bdf8', '#2dd4bf', '#e2a84b', '#f43f5e', '#94a3b8', '#ffffff'];
  const barW = Math.min(w * 0.52, 310 * scale);
  const patchGap = 5 * scale;
  const patchW = (barW - patchGap * (patches.length - 1)) / patches.length;
  const patchH = Math.max(8, 12 * scale);
  const barX = cx - barW * 0.5;
  const barY = h - Math.max(24, h * 0.13);

  patches.forEach((color, idx) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(barX + idx * (patchW + patchGap), barY, patchW, patchH, 3 * scale);
    ctx.fill();
  });

  ctx.restore();
}

/**
 * Draw compact real-time RGB/Luma sparkline histogram onto a mini HUD canvas.
 */
export function drawHistogramSparkline(ctx, width, height, hist) {
  if (!ctx || !hist) return;
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  ctx.clearRect(0, 0, w, h);

  const n = hist.bins;
  const stepX = w / Math.max(1, n - 1);
  const maxVal = Math.max(1, hist.maxBin);

  // Subtle highlight clipping threshold bar on far right if clipped
  if (hist.highlightClipPct >= 1.5) {
    ctx.fillStyle = 'rgba(226, 168, 75, 0.25)';
    ctx.fillRect(w - 6, 0, 6, h);
  }

  const drawChannel = (arr, fill, stroke) => {
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < n; i++) {
      const norm = Math.sqrt(arr[i] / maxVal);
      const y = h - norm * (h - 3);
      ctx.lineTo(i * stepX, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  };

  drawChannel(hist.r, null, 'rgba(244, 63, 94, 0.35)');
  drawChannel(hist.b, null, 'rgba(56, 189, 248, 0.45)');
  drawChannel(hist.luma, 'rgba(226, 232, 240, 0.24)', 'rgba(248, 250, 252, 0.82)');
}
