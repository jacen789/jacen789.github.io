/**
 * Pure image sizing, aspect crop, savings, watermark placement, histogram math,
 * and browser Canvas rendering/encoding helpers.
 * Cleanly importable in Node.js with zero top-level DOM access.
 */

export const OUTPUT_FORMATS = {
  webp: { key: 'webp', label: 'WebP', mime: 'image/webp', ext: 'webp', lossy: true },
  jpeg: { key: 'jpeg', label: 'JPEG', mime: 'image/jpeg', ext: 'jpg', lossy: true },
  png: { key: 'png', label: 'PNG', mime: 'image/png', ext: 'png', lossy: false },
  avif: { key: 'avif', label: 'AVIF', mime: 'image/avif', ext: 'avif', lossy: true },
};

export const RESIZE_PRESETS = {
  original: { key: 'original', label: '原尺寸', maxEdge: 0, aspect: null },
  max1920: { key: 'max1920', label: '长边 1920px', maxEdge: 1920, aspect: null },
  max1280: { key: 'max1280', label: '长边 1280px', maxEdge: 1280, aspect: null },
  max800: { key: 'max800', label: '长边 800px', maxEdge: 800, aspect: null },
  '1:1': { key: '1:1', label: '社交方图 1:1', maxEdge: 0, aspect: 1 },
  '3:4': { key: '3:4', label: '小红书 3:4', maxEdge: 0, aspect: 3 / 4 },
  '16:9': { key: '16:9', label: '宽银幕 16:9', maxEdge: 0, aspect: 16 / 9 },
  custom: { key: 'custom', label: '自定义', maxEdge: 0, aspect: null },
};

export const FRAME_STYLES = {
  none: { key: 'none', label: '无边框', borderPct: 0, bg: null, keyline: null },
  white: { key: 'white', label: '极简白边', borderPct: 4.5, bg: '#f4f2ec', keyline: 'rgba(15, 18, 24, 0.1)' },
  dark: { key: 'dark', label: '暗房黑边', borderPct: 4.5, bg: '#0e1117', keyline: 'rgba(255, 255, 255, 0.14)' },
};

const ASPECT_MAP = {
  '1:1': 1,
  square: 1,
  '3:4': 3 / 4,
  xhs: 3 / 4,
  '16:9': 16 / 9,
  wide: 16 / 9,
};

const PRESET_MAX_EDGE = {
  max1920: 1920,
  max1280: 1280,
  max800: 800,
};

/**
 * Computes source center-crop, scaled content dimensions, gallery border padding,
 * and final canvas output dimensions.
 */
export function computeOutputLayout({
  srcW,
  srcH,
  preset = 'original',
  maxEdge = 0,
  customW = 0,
  customH = 0,
  borderPct = 0,
} = {}) {
  const safeSrcW = Math.max(1, Math.round(Number(srcW) || 1));
  const safeSrcH = Math.max(1, Math.round(Number(srcH) || 1));

  // 1. Center crop for fixed-aspect presets
  const targetAspect = ASPECT_MAP[preset] || null;
  let cropX = 0;
  let cropY = 0;
  let cropW = safeSrcW;
  let cropH = safeSrcH;

  if (targetAspect) {
    const srcAspect = safeSrcW / safeSrcH;
    if (srcAspect > targetAspect) {
      cropH = safeSrcH;
      cropW = Math.max(1, Math.round(safeSrcH * targetAspect));
      cropX = Math.floor((safeSrcW - cropW) / 2);
      cropY = 0;
    } else if (srcAspect < targetAspect) {
      cropW = safeSrcW;
      cropH = Math.max(1, Math.round(safeSrcW / targetAspect));
      cropX = 0;
      cropY = Math.floor((safeSrcH - cropH) / 2);
    }
  }

  // 2. Scaling without upscaling past cropped resolution
  let scale = 1;
  const effectiveMaxEdge =
    Number(maxEdge) > 0
      ? Number(maxEdge)
      : PRESET_MAX_EDGE[preset] || 0;

  if (preset === 'custom') {
    const limW = Number(customW) > 0 ? Number(customW) : Infinity;
    const limH = Number(customH) > 0 ? Number(customH) : Infinity;
    if (Number.isFinite(limW) || Number.isFinite(limH)) {
      scale = Math.min(1, limW / cropW, limH / cropH);
    }
  } else if (effectiveMaxEdge > 0) {
    const longest = Math.max(cropW, cropH);
    if (longest > effectiveMaxEdge) {
      scale = effectiveMaxEdge / longest;
    }
  }

  const contentW = Math.max(1, Math.round(cropW * scale));
  const contentH = Math.max(1, Math.round(cropH * scale));

  // 3. Optional symmetric gallery border based on percentage of shortest edge
  const clampedBorderPct = Math.min(25, Math.max(0, Number(borderPct) || 0));
  const borderPx = clampedBorderPct > 0
    ? Math.max(4, Math.round(Math.min(contentW, contentH) * (clampedBorderPct / 100)))
    : 0;

  const outW = contentW + borderPx * 2;
  const outH = contentH + borderPx * 2;

  return {
    srcW: safeSrcW,
    srcH: safeSrcH,
    cropX,
    cropY,
    cropW,
    cropH,
    contentW,
    contentH,
    borderPx,
    drawX: borderPx,
    drawY: borderPx,
    outW,
    outH,
    scale: Number(scale.toFixed(4)),
  };
}

/**
 * Computes compression savings between original and exported byte sizes.
 */
export function computeSavings(originalBytes, outputBytes) {
  const orig = Math.max(0, Number(originalBytes) || 0);
  const out = Math.max(0, Number(outputBytes) || 0);
  const savedBytes = orig - out;
  const rawPct = orig > 0 ? (savedBytes / orig) * 100 : 0;
  const percent = Number(rawPct.toFixed(1));
  const ratio = orig > 0 ? Number((out / orig).toFixed(4)) : 1;
  const isSmaller = out < orig;
  const isLarger = out > orig;

  let label = '体积不变 0.0%';
  if (isSmaller) {
    label = `节省 ${percent.toFixed(1)}%`;
  } else if (isLarger) {
    label = `增加 ${Math.abs(percent).toFixed(1)}%`;
  }

  return {
    originalBytes: orig,
    outputBytes: out,
    savedBytes,
    percent,
    ratio,
    isSmaller,
    isLarger,
    label,
  };
}

/**
 * Computes watermark typography and anchor coordinates inside the photo bounds.
 */
export function computeWatermarkPlacement({
  outW,
  outH,
  drawX = 0,
  drawY = 0,
  contentW = outW,
  contentH = outH,
  position = 'bottom-right',
  scale = 1,
} = {}) {
  const safeW = Math.max(1, Number(contentW) || 1);
  const safeH = Math.max(1, Number(contentH) || 1);
  const clampedScale = Math.min(2.5, Math.max(0.5, Number(scale) || 1));
  const minEdge = Math.min(safeW, safeH);
  const fontSize = Math.max(1, Math.min(Math.floor(minEdge * 0.33), Math.max(12, Math.round(minEdge * 0.028 * clampedScale))));
  const margin = Math.min(Math.floor(minEdge * 0.12), Math.max(12, Math.round(minEdge * 0.032)));
  const maxWidth = Math.max(1, safeW - 2 * margin);

  if (position === 'bottom-left') {
    return {
      x: drawX + margin,
      y: drawY + safeH - margin,
      fontSize,
      maxWidth,
      textAlign: 'left',
      textBaseline: 'bottom',
    };
  }
  if (position === 'center') {
    return {
      x: drawX + Math.round(safeW / 2),
      y: drawY + Math.round(safeH / 2),
      fontSize: Math.round(fontSize * 1.45),
      maxWidth,
      textAlign: 'center',
      textBaseline: 'middle',
    };
  }
  return {
    x: drawX + safeW - margin,
    y: drawY + safeH - margin,
    fontSize,
    maxWidth,
    textAlign: 'right',
    textBaseline: 'bottom',
  };
}

/**
 * Computes normalized RGB + Luminance histogram bins (0..1) and exposure clipping stats.
 */
export function computeHistogramBins(rgbaData, { bins = 64, pixelStride = 4 } = {}) {
  const rBins = new Float32Array(bins);
  const gBins = new Float32Array(bins);
  const bBins = new Float32Array(bins);
  const lBins = new Float32Array(bins);

  if (!rgbaData || rgbaData.length < 4) {
    return { r: rBins, g: gBins, b: bBins, luma: lBins, meanLuma: 0, shadowClipPct: 0, highlightClipPct: 0 };
  }

  const step = Math.max(1, Math.floor(pixelStride)) * 4;
  const scale = (bins - 1) / 255;
  let count = 0;
  let lumaSum = 0;
  let shadowClips = 0;
  let highlightClips = 0;

  for (let i = 0; i + 3 < rgbaData.length; i += step) {
    const a = rgbaData[i + 3];
    if (a < 16) continue;
    const r = rgbaData[i];
    const g = rgbaData[i + 1];
    const b = rgbaData[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    rBins[Math.round(r * scale)] += 1;
    gBins[Math.round(g * scale)] += 1;
    bBins[Math.round(b * scale)] += 1;
    lBins[Math.round(l * scale)] += 1;

    lumaSum += l;
    if (l <= 4) shadowClips += 1;
    if (l >= 251) highlightClips += 1;
    count += 1;
  }

  if (count === 0) {
    return { r: rBins, g: gBins, b: bBins, luma: lBins, meanLuma: 0, shadowClipPct: 0, highlightClipPct: 0 };
  }

  let peak = 1;
  for (let i = 0; i < bins; i += 1) {
    if (rBins[i] > peak) peak = rBins[i];
    if (gBins[i] > peak) peak = gBins[i];
    if (bBins[i] > peak) peak = bBins[i];
    if (lBins[i] > peak) peak = lBins[i];
  }

  for (let i = 0; i < bins; i += 1) {
    rBins[i] /= peak;
    gBins[i] /= peak;
    bBins[i] /= peak;
    lBins[i] /= peak;
  }

  return {
    r: rBins,
    g: gBins,
    b: bBins,
    luma: lBins,
    meanLuma: Math.round((lumaSum / (count * 255)) * 100),
    shadowClipPct: Number(((shadowClips / count) * 100).toFixed(1)),
    highlightClipPct: Number(((highlightClips / count) * 100).toFixed(1)),
  };
}

/**
 * Generates a clean export filename for a processed image.
 */
export function buildExportFilename(originalName = 'image', formatKey = 'webp') {
  const fmt = OUTPUT_FORMATS[formatKey] || OUTPUT_FORMATS.webp;
  const cleanBase = String(originalName || 'image')
    .replace(/\.[^.]+$/, '')
    .replace(/[^\w\u4e00-\u9fa5-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'image';
  return `${cleanBase}-pixellab.${fmt.ext}`;
}

/**
 * Detects which output formats the current browser canvas can actually encode.
 */
export async function detectSupportedFormats() {
  const support = { webp: true, jpeg: true, png: true, avif: false };
  if (typeof document === 'undefined') return support;

  const probe = (mime) =>
    new Promise((resolve) => {
      try {
        const c = document.createElement('canvas');
        c.width = 4;
        c.height = 4;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#e2a84b';
          ctx.fillRect(0, 0, 4, 4);
        }
        c.toBlob((blob) => {
          resolve(Boolean(blob && blob.type === mime));
        }, mime, 0.8);
      } catch {
        resolve(false);
      }
    });

  const [webpOk, avifOk] = await Promise.all([probe('image/webp'), probe('image/avif')]);
  support.webp = webpOk;
  support.avif = avifOk;
  return support;
}

function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error(`Canvas failed to encode ${mimeType}`));
      },
      mimeType,
      quality,
    );
  });
}

/**
 * Renders pixels onto a fresh canvas without copying source EXIF or GPS tags,
 * applies resize/crop/gallery frame/watermark, and encodes to the requested format Blob.
 * Also optionally produces an aligned lossless reference canvas (without watermark or lossy encoding)
 * for pixel-accurate Before/After split-screen comparison.
 */
export async function renderProcessedCanvas(sourceImage, options = {}) {
  if (typeof document === 'undefined') {
    throw new Error('renderProcessedCanvas requires a browser DOM environment');
  }

  const {
    format = 'webp',
    quality = 82,
    resizePreset = 'original',
    maxEdge = 0,
    customW = 0,
    customH = 0,
    frameStyle = 'none',
    watermarkEnabled = false,
    watermarkText = '© jacen789',
    watermarkPosition = 'bottom-right',
    watermarkOpacity = 70,
    watermarkScale = 1,
    includeReference = false,
  } = options;

  const srcW = sourceImage.naturalWidth || sourceImage.width;
  const srcH = sourceImage.naturalHeight || sourceImage.height;
  const frame = FRAME_STYLES[frameStyle] || FRAME_STYLES.none;
  const fmt = OUTPUT_FORMATS[format] || OUTPUT_FORMATS.webp;

  const layout = computeOutputLayout({
    srcW,
    srcH,
    preset: resizePreset,
    maxEdge,
    customW,
    customH,
    borderPct: frame.borderPct,
  });

  const canvas = document.createElement('canvas');
  let referenceCanvas = null;
  try {
    canvas.width = layout.outW;
    canvas.height = layout.outH;
    const ctx = canvas.getContext('2d');

    // Fill background when framed or flattening alpha for JPEG
    if (frame.bg) {
      ctx.fillStyle = frame.bg;
      ctx.fillRect(0, 0, layout.outW, layout.outH);
    } else if (fmt.mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, layout.outW, layout.outH);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      sourceImage,
      layout.cropX,
      layout.cropY,
      layout.cropW,
      layout.cropH,
      layout.drawX,
      layout.drawY,
      layout.contentW,
      layout.contentH,
    );

    // Crisp subtle keyline inside gallery border
    if (frame.keyline && layout.borderPx > 0) {
      ctx.save();
      ctx.strokeStyle = frame.keyline;
      ctx.lineWidth = Math.max(1, Math.round(Math.min(layout.outW, layout.outH) * 0.0012));
      ctx.strokeRect(layout.drawX + 0.5, layout.drawY + 0.5, layout.contentW - 1, layout.contentH - 1);
      ctx.restore();
    }

    // Optional aligned reference canvas (pre-watermark, pre-lossy encode)
    if (includeReference) {
      referenceCanvas = document.createElement('canvas');
      referenceCanvas.width = layout.outW;
      referenceCanvas.height = layout.outH;
      const rctx = referenceCanvas.getContext('2d');
      rctx.drawImage(canvas, 0, 0);
    }

    // Optional photographer watermark
    const wmText = String(watermarkText || '').trim();
    if (watermarkEnabled && wmText) {
      const wm = computeWatermarkPlacement({
        outW: layout.outW,
        outH: layout.outH,
        drawX: layout.drawX,
        drawY: layout.drawY,
        contentW: layout.contentW,
        contentH: layout.contentH,
        position: watermarkPosition,
        scale: watermarkScale,
      });
      const alpha = Math.min(1, Math.max(0.08, (Number(watermarkOpacity) || 70) / 100));

      ctx.save();
      ctx.font = `600 ${wm.fontSize}px system-ui, "PingFang SC", -apple-system, sans-serif`;
      const textWidth = ctx.measureText(wmText).width;
      if (textWidth > wm.maxWidth) {
        const fitted = Math.max(1, Math.floor(wm.fontSize * wm.maxWidth / textWidth));
        ctx.font = `600 ${fitted}px system-ui, "PingFang SC", -apple-system, sans-serif`;
      }
      ctx.textAlign = wm.textAlign;
      ctx.textBaseline = wm.textBaseline;
      ctx.shadowColor = `rgba(0, 0, 0, ${(alpha * 0.65).toFixed(2)})`;
      ctx.shadowBlur = Math.max(4, Math.round(wm.fontSize * 0.35));
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(1, Math.round(wm.fontSize * 0.08));
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
      ctx.fillText(wmText, wm.x, wm.y, wm.maxWidth);
      ctx.restore();
    }

    const quality01 = fmt.lossy ? Math.min(1, Math.max(0.1, (Number(quality) || 82) / 100)) : undefined;
    let blob = await canvasToBlob(canvas, fmt.mime, quality01);
    let actualMime = blob.type || fmt.mime;

    // Fallback to JPEG if browser silently returned PNG when AVIF/WebP was requested
    if (fmt.lossy && actualMime === 'image/png' && fmt.mime !== 'image/png') {
      blob = await canvasToBlob(canvas, 'image/jpeg', quality01);
      actualMime = blob.type || 'image/jpeg';
    }

    return {
      canvas,
      referenceCanvas,
      blob,
      layout,
      mimeType: actualMime,
    };
  } catch (error) {
    canvas.width = canvas.height = 0;
    if (referenceCanvas) referenceCanvas.width = referenceCanvas.height = 0;
    throw error;
  }
}
