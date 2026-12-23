/**
 * PDF FORGE · Node-Safe Canvas Sheet Compositor, Scan Filters, Watermark & Demo Generator
 * Pure geometry & pixel-filter functions run cleanly in Node tests; Canvas helpers run in browser.
 */

import { roundedRectPath as traceRoundRect } from '../../../shared/canvas-path.js';
import { PAGE_SIZES } from './pdf-writer.js';

export const LAYOUT_MODES = Object.freeze([
  Object.freeze({
    id: 'single-a4',
    name: '单页适配',
    shortName: '单页',
    desc: '每张图片独立成页，四周留白居中',
    itemsPerSheet: 1,
    usesPaperSize: true,
    usesMargin: true,
  }),
  Object.freeze({
    id: 'id-2up',
    name: '证件正反合一',
    shortName: '证件合一',
    desc: '每两张居中排入一页，证件框为 85.60 × 53.98 mm',
    itemsPerSheet: 2,
    usesPaperSize: true,
    usesMargin: true,
  }),
  Object.freeze({
    id: 'grid-4up',
    name: '四图拼页 2×2',
    shortName: '四图拼页',
    desc: '每 4 张票据/照片拼成一页接触印相',
    itemsPerSheet: 4,
    usesPaperSize: true,
    usesMargin: true,
  }),
  Object.freeze({
    id: 'full-bleed',
    name: '原图无边距',
    shortName: '原图无边',
    desc: '按原图纵横比满幅输出，零白边',
    itemsPerSheet: 1,
    usesPaperSize: false,
    usesMargin: false,
  }),
]);

export const LAYOUT_MAP = Object.freeze(
  Object.fromEntries(LAYOUT_MODES.map((m) => [m.id, m])),
);

export const FILTER_MODES = Object.freeze([
  Object.freeze({ id: 'original', name: '原色' }),
  Object.freeze({ id: 'bw-scan', name: '黑白扫描增强' }),
  Object.freeze({ id: 'grayscale', name: '柔和灰度' }),
]);

export const WATERMARK_PRESETS = Object.freeze([
  '仅供办理业务使用，他用无效',
  '仅供实名认证使用',
  '机密文件 严禁外传',
  '仅限租房签约使用，复印无效',
]);

export const WATERMARK_COLORS = Object.freeze([
  Object.freeze({ id: 'slate', name: '碳墨灰', hex: '#334155' }),
  Object.freeze({ id: 'crimson', name: '朱砂红', hex: '#dc2626' }),
  Object.freeze({ id: 'cobalt', name: '印章蓝', hex: '#1d4ed8' }),
  Object.freeze({ id: 'umber', name: '档案棕', hex: '#92400e' }),
]);

export const DPI_PRESETS = Object.freeze([
  Object.freeze({ dpi: 110, label: '轻量 110 DPI', hint: '体积最小，适合表单上传' }),
  Object.freeze({ dpi: 150, label: '标准 150 DPI', hint: '清晰与体积均衡推荐' }),
  Object.freeze({ dpi: 200, label: '高清 200 DPI', hint: '证件与合同精细打印' }),
]);

/**
 * Normalize rotation angle to 0, 90, 180, or 270 degrees.
 * @param {number} deg
 * @returns {0 | 90 | 180 | 270}
 */
export function normalizeRotation(deg) {
  const n = ((Math.round((Number(deg) || 0) / 90) * 90) % 360 + 360) % 360;
  return /** @type {0 | 90 | 180 | 270} */ (n);
}

/**
 * Return effective width and height after 90-degree multiples rotation.
 * @param {number} width
 * @param {number} height
 * @param {number} rotationDeg
 * @returns {{ width: number, height: number }}
 */
export function getRotatedDimensions(width, height, rotationDeg = 0) {
  const rot = normalizeRotation(rotationDeg);
  if (rot === 90 || rot === 270) {
    return { width: height, height: width };
  }
  return { width, height };
}

/**
 * Group an ordered list of source pages into composed PDF sheets for a layout mode.
 * @template T
 * @param {T[]} pages
 * @param {string} layoutId
 * @returns {Array<{ sheetIndex: number, totalSheets: number, items: T[] }>}
 */
export function groupPagesIntoSheets(pages, layoutId = 'single-a4') {
  if (!Array.isArray(pages) || pages.length === 0) return [];
  const mode = LAYOUT_MAP[layoutId] || LAYOUT_MAP['single-a4'];
  const perSheet = mode.itemsPerSheet;
  const totalSheets = Math.ceil(pages.length / perSheet);
  const sheets = [];
  for (let s = 0; s < totalSheets; s += 1) {
    const start = s * perSheet;
    sheets.push({
      sheetIndex: s,
      totalSheets,
      items: pages.slice(start, start + perSheet),
    });
  }
  return sheets;
}

/**
 * Compute target canvas pixel dimensions & physical PDF point dimensions for a sheet.
 *
 * @param {object} params
 * @param {string} params.layoutId
 * @param {string} [params.pageSizeId='a4']
 * @param {number} [params.dpi=150]
 * @param {number} [params.marginMm=12]
 * @param {{ width: number, height: number, rotation?: number } | null} [params.firstItem]
 * @param {number | null} [params.previewMaxEdge=null] - If set, downscales pixel dims for fast live preview
 * @returns {{
 *   widthPx: number,
 *   heightPx: number,
 *   pageWidthPt: number,
 *   pageHeightPt: number,
 *   pageSizeKey: string,
 *   marginPx: number,
 *   scaleToExport: number,
 * }}
 */
export function computeSheetSpec({
  layoutId = 'single-a4',
  pageSizeId = 'a4',
  dpi = 150,
  marginMm = 12,
  firstItem = null,
  previewMaxEdge = null,
}) {
  const safeDpi = Number.isFinite(dpi) && dpi > 0 ? dpi : 150;
  const mode = LAYOUT_MAP[layoutId] || LAYOUT_MAP['single-a4'];

  let pageWidthPt;
  let pageHeightPt;
  let exportWidthPx;
  let exportHeightPx;
  let pageSizeKey;

  if (!mode.usesPaperSize) {
    // Full-bleed original: match exact rotated aspect ratio of first item
    const rotDims = firstItem
      ? getRotatedDimensions(firstItem.width || 1200, firstItem.height || 1600, firstItem.rotation || 0)
      : { width: 1200, height: 1600 };
    // Clamp max dimension for memory safety while preserving exact ratio
    const maxAllowedPx = Math.round((safeDpi / 150) * 2400);
    const maxSide = Math.max(rotDims.width, rotDims.height);
    const clampScale = maxSide > maxAllowedPx ? maxAllowedPx / maxSide : 1;
    exportWidthPx = Math.max(1, Math.round(rotDims.width * clampScale));
    exportHeightPx = Math.max(1, Math.round(rotDims.height * clampScale));
    pageWidthPt = Math.round(((exportWidthPx * 72) / safeDpi) * 100) / 100;
    pageHeightPt = Math.round(((exportHeightPx * 72) / safeDpi) * 100) / 100;
    pageSizeKey = 'original';
  } else {
    const preset = PAGE_SIZES[pageSizeId] && PAGE_SIZES[pageSizeId].widthPt
      ? PAGE_SIZES[pageSizeId]
      : PAGE_SIZES.a4;
    pageWidthPt = preset.widthPt;
    pageHeightPt = preset.heightPt;
    exportWidthPx = Math.max(1, Math.round((pageWidthPt / 72) * safeDpi));
    exportHeightPx = Math.max(1, Math.round((pageHeightPt / 72) * safeDpi));
    pageSizeKey = preset.id;
  }

  let widthPx = exportWidthPx;
  let heightPx = exportHeightPx;
  let scaleToExport = 1;

  if (Number.isFinite(previewMaxEdge) && previewMaxEdge > 0) {
    const maxDim = Math.max(exportWidthPx, exportHeightPx);
    if (maxDim > previewMaxEdge) {
      const s = previewMaxEdge / maxDim;
      widthPx = Math.max(1, Math.round(exportWidthPx * s));
      heightPx = Math.max(1, Math.round(exportHeightPx * s));
      scaleToExport = exportWidthPx / widthPx;
    }
  }

  const safeMarginMm = mode.usesMargin ? Math.max(0, Math.min(30, Number(marginMm) || 0)) : 0;
  const marginPt = (safeMarginMm / 25.4) * 72;
  const marginPx = Math.round((marginPt / pageWidthPt) * widthPx);

  return {
    widthPx,
    heightPx,
    pageWidthPt,
    pageHeightPt,
    pageSizeKey,
    marginPx,
    scaleToExport,
  };
}

export const ID_WIDTH_MM = 85.60;
export const ID_HEIGHT_MM = 53.98;
export const ID_RATIO = ID_WIDTH_MM / ID_HEIGHT_MM;

/** Frame coordinates in the rotated image. Pan is a fraction of the excess on each axis. */
export function fitImage(width, height, slot, crop = null) {
  const scale = crop
    ? Math.max(slot.w / width, slot.h / height) * Math.min(5, Math.max(1, Number(crop.zoom) || 1))
    : Math.min(slot.w / width, slot.h / height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const fraction = v => Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5;
  return {
    w, h,
    x: Math.round((slot.w - w) * fraction(crop?.x)),
    y: Math.round((slot.h - h) * fraction(crop?.y)),
  };
}

/**
 * Compute content slot boxes [{ x, y, w, h }] on a composed sheet.
 * @param {object} params
 * @param {string} params.layoutId
 * @param {number} params.sheetW
 * @param {number} params.sheetH
 * @param {number} [params.pageWidthPt] - PDF MediaBox width, independent of the preview resolution
 * @param {number} [params.marginPx=0] - Gap between faces for ID layout, outer margins otherwise
 * @param {boolean} [params.hasPageNumber=false]
 * @returns {Array<{ x: number, y: number, w: number, h: number }>}
 */
export function computeSheetSlots({
  layoutId = 'single-a4',
  sheetW,
  sheetH,
  pageWidthPt = PAGE_SIZES.a4.widthPt,
  marginPx = 0,
  hasPageNumber = false,
}) {
  if (layoutId === 'full-bleed') {
    return [{ x: 0, y: 0, w: sheetW, h: sheetH }];
  }

  const pad = Math.max(0, Math.min(marginPx, Math.floor(Math.min(sheetW, sheetH) * 0.25)));
  const footerReserve = hasPageNumber ? Math.max(Math.round(sheetH * 0.036), 18) : 0;
  const innerX = pad;
  const innerY = pad;
  const innerW = Math.max(1, sheetW - pad * 2);
  const innerH = Math.max(1, sheetH - pad * 2 - footerReserve);

  if (layoutId === 'id-2up') {
    // ISO/IEC 7810 ID-1. A frame in millimetres, never a fraction of the paper.
    const pxPerMm = sheetW * 72 / (pageWidthPt * 25.4);
    const w = Math.round(ID_WIDTH_MM * pxPerMm);
    const h = Math.round(ID_HEIGHT_MM * pxPerMm);
    const gap = Math.min(pad, Math.max(0, sheetH - footerReserve - 2 * h));
    const x = Math.round((sheetW - w) / 2);
    const y = Math.round((sheetH - footerReserve - 2 * h - gap) / 2);
    return [{ x, y, w, h }, { x, y: y + h + gap, w, h }];
  }

  if (layoutId === 'grid-4up') {
    const gutter = Math.max(8, Math.round(Math.min(innerW, innerH) * 0.032));
    const cellW = Math.max(1, Math.floor((innerW - gutter) / 2));
    const cellH = Math.max(1, Math.floor((innerH - gutter) / 2));
    return [
      { x: innerX, y: innerY, w: cellW, h: cellH },
      { x: innerX + cellW + gutter, y: innerY, w: cellW, h: cellH },
      { x: innerX, y: innerY + cellH + gutter, w: cellW, h: cellH },
      { x: innerX + cellW + gutter, y: innerY + cellH + gutter, w: cellW, h: cellH },
    ];
  }

  // single-a4 (default)
  return [{ x: innerX, y: innerY, w: innerW, h: innerH }];
}

/**
 * Pure RGBA pixel filter for Document Scan Enhancement & Soft Grayscale.
 * Mutates and returns the provided Uint8ClampedArray (works identically in Node & Browser).
 *
 * @param {Uint8ClampedArray} rgba
 * @param {number} width
 * @param {number} height
 * @param {'original' | 'bw-scan' | 'grayscale'} filterMode
 * @returns {Uint8ClampedArray}
 */
export function applyScanFilterToRgba(rgba, width, height, filterMode = 'original') {
  if (!rgba || filterMode === 'original') return rgba;
  const totalPixels = Math.min(width * height, Math.floor(rgba.length / 4));
  if (totalPixels <= 0) return rgba;

  if (filterMode === 'grayscale') {
    for (let i = 0; i < totalPixels * 4; i += 4) {
      const lum = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
      // Subtle contrast lift for readable paper prints
      const lifted = Math.max(0, Math.min(255, Math.round((lum - 128) * 1.1 + 131)));
      rgba[i] = lifted;
      rgba[i + 1] = lifted;
      rgba[i + 2] = lifted;
    }
    return rgba;
  }

  if (filterMode === 'bw-scan') {
    // 1. Build Rec.709 luminance histogram
    const hist = new Uint32Array(256);
    const luma = new Uint8Array(totalPixels);
    for (let p = 0, i = 0; p < totalPixels; p += 1, i += 4) {
      const y = Math.round(0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]);
      luma[p] = y;
      hist[y] += 1;
    }

    // 2. Find adaptive black point (2.5%) and paper white point (76%)
    const lowTarget = Math.floor(totalPixels * 0.025);
    const highTarget = Math.floor(totalPixels * 0.76);
    let acc = 0;
    let blackPt = 0;
    let whitePt = 255;

    for (let v = 0; v < 256; v += 1) {
      acc += hist[v];
      if (acc >= lowTarget) {
        blackPt = v;
        break;
      }
    }
    acc = 0;
    for (let v = 0; v < 256; v += 1) {
      acc += hist[v];
      if (acc >= highTarget) {
        whitePt = v;
        break;
      }
    }

    // Guard against nearly uniform images (e.g., pure white/solid color)
    if (whitePt - blackPt < 24) {
      blackPt = Math.max(0, blackPt - 20);
      whitePt = Math.min(255, whitePt + 20);
    }
    const span = Math.max(1, whitePt - blackPt);

    // 3. Precompute 256-entry scanner transfer LUT (crisp paper whitening + dark ink boost)
    const lut = new Uint8Array(256);
    for (let v = 0; v < 256; v += 1) {
      const t = Math.max(0, Math.min(1, (v - blackPt) / span));
      let mapped;
      if (t >= 0.68) {
        // Push shadowed off-white paper cleanly toward crisp pure white
        const k = (t - 0.68) / 0.32;
        mapped = 0.9 + 0.1 * Math.sqrt(k);
        if (t >= 0.78) mapped = 1;
      } else if (t <= 0.40) {
        // Deepen pencil/print strokes toward high-contrast charcoal ink
        const k = t / 0.40;
        mapped = 0.2 * (k * k);
      } else {
        // Smooth anti-aliased midtone transition so letters stay crisp without jagged edges
        const k = (t - 0.40) / 0.28;
        const smooth = k * k * (3 - 2 * k);
        mapped = 0.2 + smooth * 0.7;
      }
      lut[v] = Math.max(0, Math.min(255, Math.round(mapped * 255)));
    }

    for (let p = 0, i = 0; p < totalPixels; p += 1, i += 4) {
      const out = lut[luma[p]];
      rgba[i] = out;
      rgba[i + 1] = out;
      rgba[i + 2] = out;
    }
    return rgba;
  }

  return rgba;
}

/**
 * Compute deterministic tiled watermark positions in rotated sheet-centered coordinates.
 * @param {number} sheetW
 * @param {number} sheetH
 * @param {object} config
 * @param {number} [config.fontSizePx=24]
 * @param {number} [config.textWidthPx=240]
 * @param {number} [config.density=2] - 1 (sparse), 2 (medium), 3 (dense)
 * @returns {{ stepX: number, stepY: number, halfSpan: number, points: Array<{ x: number, y: number }> }}
 */
export function computeWatermarkGrid(sheetW, sheetH, { fontSizePx = 24, textWidthPx = 240, density = 2 } = {}) {
  const safeDensity = Math.max(1, Math.min(3, Math.round(Number(density) || 2)));
  const xFactor = safeDensity === 1 ? 1.85 : safeDensity === 3 ? 1.2 : 1.48;
  const yFactor = safeDensity === 1 ? 6.8 : safeDensity === 3 ? 3.5 : 4.9;

  // Anchor a complete imprint at the centre, even for small scans or long phrases.
  const stepX = Math.max(textWidthPx * xFactor, fontSizePx * 7, 1);
  const stepY = Math.max(fontSizePx * yFactor, 1);
  const halfSpan = Math.ceil(Math.hypot(sheetW, sheetH) * 0.65);
  const points = [];
  const columns = Math.ceil(halfSpan / stepX);
  const rows = Math.ceil(halfSpan / stepY);
  for (let row = -rows; row <= rows; row += 1) {
    for (let col = -columns; col <= columns; col += 1) {
      points.push({ x: (col + Math.abs(row % 2) * 0.5) * stepX, y: row * stepY });
    }
  }
  return { stepX, stepY, halfSpan, points };
}

/**
 * Create an HTMLCanvasElement (browser only).
 * @param {number} w
 * @param {number} h
 * @returns {HTMLCanvasElement}
 */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/**
 * Draw a single page item into a target canvas slot with rotation and scan filter.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} item - { sourceCanvas | image, width, height, rotation, filter }
 * @param {{ x: number, y: number, w: number, h: number }} slot
 * @param {string} globalFilter
 * @param {boolean} isFullBleed
 */
export function drawItemIntoSlot(ctx, item, slot, globalFilter, layoutId) {
  const source = item.image || item.canvas;
  if (!source) throw new Error('缺少图片，请重新选择文件');
  const rot = normalizeRotation(item.rotation || 0);
  const dims = getRotatedDimensions(item.width, item.height, rot);
  const crop = layoutId === 'id-2up' && item.crop;
  const clip = crop || layoutId === 'full-bleed';
  const fit = fitImage(dims.width, dims.height, slot, crop);
  if (layoutId === 'full-bleed') Object.assign(fit, { w: slot.w, h: slot.h, x: 0, y: 0 });
  const bounds = clip ? slot : { x: slot.x + fit.x, y: slot.y + fit.y, w: fit.w, h: fit.h };
  const filter = item.filter && item.filter !== 'inherit' ? item.filter : globalFilter;
  // Memory use depends on the *visible* area, never on zoom or source dimensions.
  const tile = makeCanvas(bounds.w, bounds.h);
  try {
    const tctx = tile.getContext('2d', { willReadFrequently: filter !== 'original' });
    tctx.fillStyle = '#ffffff';
    tctx.fillRect(0, 0, bounds.w, bounds.h);
    tctx.imageSmoothingQuality = 'high';
    tctx.save();
    tctx.translate((clip ? fit.x : 0) + fit.w / 2, (clip ? fit.y : 0) + fit.h / 2);
    if (rot) tctx.rotate(rot * Math.PI / 180);
    const [w, h] = rot % 180 ? [fit.h, fit.w] : [fit.w, fit.h];
    tctx.drawImage(source, -w / 2, -h / 2, w, h);
    tctx.restore();
    if (filter !== 'original') {
      const pixels = tctx.getImageData(0, 0, bounds.w, bounds.h);
      applyScanFilterToRgba(pixels.data, bounds.w, bounds.h, filter);
      tctx.putImageData(pixels, 0, 0);
    }
    ctx.drawImage(tile, bounds.x, bounds.y);
    return bounds;
  } finally {
    tile.width = tile.height = 0;
  }
}

/**
 * Draw full-sheet diagonal tiled anti-theft watermark.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sheetW
 * @param {number} sheetH
 * @param {number} pageWidthPt
 * @param {object} wm
 */
function drawWatermarkOverlay(ctx, sheetW, sheetH, pageWidthPt, wm) {
  if (!wm || !wm.enabled) return;
  const text = String(wm.text || '').trim();
  if (!text) return;

  const ptToPx = sheetW / Math.max(1, pageWidthPt);
  const angle = Number.isFinite(wm.angleDeg) ? wm.angleDeg : -30;
  const rad = Math.max(-75, Math.min(75, angle)) * Math.PI / 180;
  const unit = 64;
  ctx.save();
  ctx.font = `600 ${unit}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif`;
  ctx.fillStyle = wm.colorHex || '#334155';
  ctx.globalAlpha = Math.max(0.04, Math.min(0.6, Number(wm.opacity) || 0.18));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Measure once in stable type units. Keep the centre label entirely inside the
  // picture, wrapping long Chinese text instead of silently clipping its purpose.
  const chars = [...text];
  const perLine = Math.ceil(chars.length / Math.ceil(chars.length / 16));
  const lines = [];
  for (let i = 0; i < chars.length; i += perLine) lines.push(chars.slice(i, i + perLine).join(''));
  const textWidth = Math.max(unit, ...lines.map(line => ctx.measureText(line).width));
  const textHeight = lines.length * unit * 1.25;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const scale = Math.min(
    (Number(wm.fontSizePt) || 22) * ptToPx / unit,
    0.91 * sheetW / (textWidth * cos + textHeight * sin),
    0.91 * sheetH / (textWidth * sin + textHeight * cos),
  );
  const grid = computeWatermarkGrid(sheetW, sheetH, {
    fontSizePx: Math.max(unit * scale, Math.max(sheetW, sheetH) / 150),
    textWidthPx: textWidth * scale,
    density: wm.density,
  });
  const rowStep = grid.stepY + (lines.length - 1) * unit * scale * 1.25;
  ctx.translate(sheetW / 2, sheetH / 2);
  ctx.rotate(rad);
  ctx.scale(scale, scale);
  for (const pt of grid.points) {
    const y = pt.y * rowStep / grid.stepY;
    if (Math.abs(y) > grid.halfSpan + textHeight * scale) continue;
    lines.forEach((line, i) => {
      ctx.fillText(line, pt.x / scale, y / scale + (i - (lines.length - 1) / 2) * unit * 1.25);
    });
  }
  ctx.restore();
}

/**
 * Draw centered archival footer page stamp (`1 / 3`).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sheetW
 * @param {number} sheetH
 * @param {number} pageWidthPt
 * @param {number} sheetIndex
 * @param {number} totalSheets
 */
function drawPageNumberStamp(ctx, sheetW, sheetH, pageWidthPt, sheetIndex, totalSheets) {
  const ptToPx = sheetW / Math.max(1, pageWidthPt);
  const fontSizePx = Math.max(9, Math.round(10.5 * ptToPx));
  const label = `${sheetIndex + 1} / ${totalSheets}`;
  const bottomOffset = Math.max(Math.round(sheetH * 0.022), fontSizePx + 4);

  ctx.save();
  ctx.font = `500 ${fontSizePx}px ui-monospace, "SF Mono", "JetBrains Mono", monospace`;
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, sheetW / 2, sheetH - bottomOffset);
  ctx.restore();
}

/**
 * Render a complete composed PDF sheet onto a Canvas element (used for both live preview and PDF export).
 *
 * @param {HTMLCanvasElement} canvas
 * @param {{ sheetIndex: number, totalSheets: number, items: Array<object> }} sheet
 * @param {object} options
 * @param {string} options.layoutId
 * @param {string} options.pageSizeId
 * @param {number} options.dpi
 * @param {number} options.marginMm
 * @param {string} options.globalFilter
 * @param {object} options.watermark
 * @param {boolean} options.showPageNumbers
 * @param {number | null} [options.previewMaxEdge]
 * @returns {{ widthPx: number, heightPx: number, pageWidthPt: number, pageHeightPt: number, pageSizeKey: string }}
 */
export function renderSheetToCanvas(canvas, sheet, options) {
  const firstItem = sheet?.items?.[0] || null;
  const spec = computeSheetSpec({
    layoutId: options.layoutId,
    pageSizeId: options.pageSizeId,
    dpi: options.dpi,
    marginMm: options.marginMm,
    firstItem,
    previewMaxEdge: options.previewMaxEdge ?? null,
  });

  if (canvas.width !== spec.widthPx || canvas.height !== spec.heightPx) {
    canvas.width = spec.widthPx;
    canvas.height = spec.heightPx;
  }

  const ctx = canvas.getContext('2d');
  // Pure archival paper base
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, spec.widthPx, spec.heightPx);

  const isFullBleed = options.layoutId === 'full-bleed';
  const showFooterNum = Boolean(options.showPageNumbers) && !isFullBleed;
  const slots = computeSheetSlots({
    layoutId: options.layoutId,
    sheetW: spec.widthPx,
    sheetH: spec.heightPx,
    marginPx: spec.marginPx,
    pageWidthPt: spec.pageWidthPt,
    hasPageNumber: showFooterNum,
  });

  const items = sheet?.items || [];
  for (let i = 0; i < Math.min(items.length, slots.length); i += 1) {
    const rect = drawItemIntoSlot(ctx, items[i], slots[i], options.globalFilter || 'original', options.layoutId);
    if (i === 0) spec.firstImage = rect;
    if (options.layoutId === 'id-2up' && options.watermark?.enabled) {
      ctx.save();
      ctx.translate(rect.x, rect.y);
      ctx.beginPath();
      ctx.rect(0, 0, rect.w, rect.h);
      ctx.clip();
      drawWatermarkOverlay(ctx, rect.w, rect.h, spec.pageWidthPt * rect.w / spec.widthPx, options.watermark);
      ctx.restore();
    }
  }
  if (options.layoutId !== 'id-2up') {
    drawWatermarkOverlay(ctx, spec.widthPx, spec.heightPx, spec.pageWidthPt, options.watermark);
  }

  if (showFooterNum && sheet) {
    drawPageNumberStamp(
      ctx,
      spec.widthPx,
      spec.heightPx,
      spec.pageWidthPt,
      sheet.sheetIndex,
      sheet.totalSheets,
    );
  }

  return spec;
}


/**
 * Generate 3 crisp, realistic synthetic demo document canvases (100% offline procedural Canvas art):
 * 1. 证件示例正面 (CR80 ID Specimen Front)
 * 2. 证件示例反面 (CR80 ID Specimen Back)
 * 3. 会议白板与票据样张 (Warm desk-shot receipt + meeting sketch to showcase B&W scan filter)
 *
 * @returns {Array<{ name: string, canvas: HTMLCanvasElement, width: number, height: number }>}
 */
export function createDemoDocumentCanvases() {
  // === Demo 1: Specimen ID Card Front (1080 × 680) ===
  const idFront = makeCanvas(1080, 680);
  {
    const ctx = idFront.getContext('2d');
    // Subtle neutral paper surface behind card edge
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 1080, 680);

    // Card shell with subtle elevation
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.14)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    traceRoundRect(ctx, 28, 26, 1024, 628, 34);
    const bgGrad = ctx.createLinearGradient(28, 26, 1052, 654);
    bgGrad.addColorStop(0, '#eef7fc');
    bgGrad.addColorStop(0.45, '#f8fafc');
    bgGrad.addColorStop(1, '#e6f2f5');
    ctx.fillStyle = bgGrad;
    ctx.fill();
    ctx.restore();

    // Clip to card interior for guilloché security waves
    ctx.save();
    traceRoundRect(ctx, 28, 26, 1024, 628, 34);
    ctx.clip();

    // Fine security wave arcs
    ctx.strokeStyle = 'rgba(14, 116, 144, 0.10)';
    ctx.lineWidth = 1.6;
    for (let k = 0; k < 14; k += 1) {
      ctx.beginPath();
      for (let x = 20; x <= 1060; x += 18) {
        const y = 390 + k * 20 + Math.sin(x * 0.011 + k * 0.35) * 26;
        if (x === 20) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Subtle sun/wave geometric watermark circle
    ctx.strokeStyle = 'rgba(180, 130, 52, 0.14)';
    ctx.lineWidth = 2;
    for (let r = 46; r <= 170; r += 26) {
      ctx.beginPath();
      ctx.arc(380, 340, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Top specimen banner strip
    ctx.fillStyle = 'rgba(15, 118, 110, 0.08)';
    ctx.fillRect(28, 26, 1024, 72);
    ctx.fillStyle = '#0f766e';
    ctx.font = '700 24px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('示例证件 · 本地排版演示样卡', 74, 71);
    ctx.fillStyle = '#64748b';
    ctx.font = '600 17px ui-monospace, "SF Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('DEMO SPECIMEN · NON-OFFICIAL', 1006, 70);
    ctx.textAlign = 'left';

    // Fields
    const drawField = (label, value, x, y, valSize = 32) => {
      ctx.fillStyle = '#0284c7';
      ctx.font = '600 22px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      ctx.fillText(label, x, y);
      ctx.fillStyle = '#0f172a';
      ctx.font = `600 ${valSize}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
      ctx.fillText(value, x + 98, y);
    };

    drawField('姓  名', '林致远', 76, 174, 34);
    drawField('性  别', '男', 76, 238, 28);
    drawField('类  别', '演示样本', 284, 238, 28);
    drawField('出  生', '1996 年 08 月 18 日', 76, 302, 28);

    ctx.fillStyle = '#0284c7';
    ctx.font = '600 22px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('住  址', 76, 372);
    ctx.fillStyle = '#0f172a';
    ctx.font = '500 26px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('云海市静安新区星港路 88 号', 174, 372);
    ctx.fillText('轨道钛金大厦 12 室（虚拟示例）', 174, 412);

    // Portrait frame on right
    const px = 720;
    const py = 136;
    const pw = 270;
    const ph = 330;
    traceRoundRect(ctx, px, py, pw, ph, 16);
    const pGrad = ctx.createLinearGradient(px, py, px, py + ph);
    pGrad.addColorStop(0, '#dbeafe');
    pGrad.addColorStop(1, '#f1f5f9');
    ctx.fillStyle = pGrad;
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Stylized clean portrait silhouette
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(px + pw / 2, py + 126, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(px + pw / 2, py + 292, 96, 102, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(px + pw / 2 - 22, py + 194);
    ctx.lineTo(px + pw / 2, py + 232);
    ctx.lineTo(px + pw / 2 + 22, py + 194);
    ctx.closePath();
    ctx.fill();

    // Bottom ID number strip
    ctx.fillStyle = '#0284c7';
    ctx.font = '600 22px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('示例编号', 76, 566);
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 33px ui-monospace, "SF Mono", "JetBrains Mono", monospace';
    ctx.fillText('000000 19960818 001X', 216, 567);

    // Border outline
    traceRoundRect(ctx, 29, 27, 1022, 626, 33);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // === Demo 2: Specimen ID Card Back (1080 × 680) ===
  const idBack = makeCanvas(1080, 680);
  {
    const ctx = idBack.getContext('2d');
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 1080, 680);

    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.14)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    traceRoundRect(ctx, 28, 26, 1024, 628, 34);
    const bgGrad = ctx.createLinearGradient(28, 26, 1052, 654);
    bgGrad.addColorStop(0, '#f3f7fa');
    bgGrad.addColorStop(0.5, '#fbfbfa');
    bgGrad.addColorStop(1, '#ecf4f8');
    ctx.fillStyle = bgGrad;
    ctx.fill();
    ctx.restore();

    ctx.save();
    traceRoundRect(ctx, 28, 26, 1024, 628, 34);
    ctx.clip();

    // Fine curved wave lattice
    ctx.strokeStyle = 'rgba(2, 132, 199, 0.08)';
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 16; k += 1) {
      ctx.beginPath();
      for (let x = 20; x <= 1060; x += 20) {
        const y = 70 + k * 38 + Math.cos(x * 0.009 + k * 0.4) * 20;
        if (x === 20) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Geometric archival brass medallion emblem (inspired by cover.webp)
    const cx = 212;
    const cy = 224;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#c58a2d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 8; i += 1) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.beginPath();
      ctx.ellipse(0, 0, 74, 34, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#e2a84b';
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Title block on upper right
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 44px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('本地隐私示例证件', 366, 198);
    ctx.fillStyle = '#475569';
    ctx.font = '600 28px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('反面 · 证件正反合一 A4 测试样张', 366, 256);

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(92, 370);
    ctx.lineTo(988, 370);
    ctx.stroke();

    // Issuing metadata
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 27px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('签发机关', 152, 466);
    ctx.font = '500 28px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('快印工坊本地浏览器离线中心（示例）', 310, 466);

    ctx.font = '700 27px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('有效期限', 152, 540);
    ctx.font = '600 29px ui-monospace, "SF Mono", monospace';
    ctx.fillText('2026.01.01 - 2036.01.01', 310, 540);

    traceRoundRect(ctx, 29, 27, 1022, 626, 33);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // === Demo 3: Warm Desk-Shot Expense Receipt & Whiteboard Notes (1000 × 1380) ===
  // Intentionally rendered with warm cream ambient desk tint so toggling "黑白扫描增强"
  // vividly demonstrates auto-levels paper whitening and crisp charcoal ink recovery!
  const memoSheet = makeCanvas(1000, 1380);
  {
    const ctx = memoSheet.getContext('2d');
    const paperGrad = ctx.createLinearGradient(0, 0, 1000, 1380);
    paperGrad.addColorStop(0, '#eee6d6');
    paperGrad.addColorStop(0.55, '#e7decb');
    paperGrad.addColorStop(1, '#d9ceb8');
    ctx.fillStyle = paperGrad;
    ctx.fillRect(0, 0, 1000, 1380);

    // Subtle soft shadow gradient on right edge like an overhead smartphone capture
    const shadowGrad = ctx.createRadialGradient(260, 260, 140, 680, 920, 1120);
    shadowGrad.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    shadowGrad.addColorStop(1, 'rgba(65, 52, 36, 0.16)');
    ctx.fillStyle = shadowGrad;
    ctx.fillRect(0, 0, 1000, 1380);

    // Header
    ctx.fillStyle = '#27231e';
    ctx.font = '700 42px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('差旅报销凭证与会议白板纪要', 76, 122);
    ctx.fillStyle = '#5c5346';
    ctx.font = '500 22px ui-monospace, "SF Mono", monospace';
    ctx.fillText('DOC #PF-2026-1218   ·   LOCAL SAMPLE RECEIPT & MEMO', 76, 166);

    ctx.strokeStyle = '#3f3830';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(76, 198);
    ctx.lineTo(924, 198);
    ctx.stroke();

    // Receipt table
    const rows = [
      ['项目明细', '日期', '数量', '金额 (CNY)'],
      ['城际高铁二等座（往返）', '2026-12-14', '2 张', '¥ 618.00'],
      ['项目评审会议室租赁', '2026-12-15', '3 小时', '¥ 450.00'],
      ['图纸装订与档案耗材', '2026-12-16', '1 批', '¥ 128.50'],
      ['市内公务交通票据汇总', '2026-12-16', '4 笔', '¥ 163.50'],
    ];

    let ry = 256;
    rows.forEach((cols, rIdx) => {
      if (rIdx === 0) {
        ctx.fillStyle = 'rgba(42, 36, 30, 0.08)';
        ctx.fillRect(76, ry - 34, 848, 52);
        ctx.fillStyle = '#1f1c18';
        ctx.font = '700 23px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      } else {
        ctx.fillStyle = '#2c2721';
        ctx.font = '500 23px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      }
      ctx.textAlign = 'left';
      ctx.fillText(cols[0], 96, ry);
      ctx.fillText(cols[1], 470, ry);
      ctx.fillText(cols[2], 656, ry);
      ctx.textAlign = 'right';
      ctx.fillText(cols[3], 904, ry);
      ctx.textAlign = 'left';

      ctx.strokeStyle = 'rgba(60, 52, 42, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(76, ry + 20);
      ctx.lineTo(924, ry + 20);
      ctx.stroke();
      ry += 68;
    });

    // Total line
    ctx.fillStyle = '#1a1714';
    ctx.font = '700 30px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('报销合计金额', 96, ry + 16);
    ctx.textAlign = 'right';
    ctx.font = '700 34px ui-monospace, "SF Mono", monospace';
    ctx.fillText('¥ 1,360.00', 904, ry + 16);
    ctx.textAlign = 'left';

    // Red circular specimen stamp
    ctx.save();
    ctx.translate(788, 568);
    ctx.rotate(-0.18);
    ctx.strokeStyle = 'rgba(185, 28, 28, 0.78)';
    ctx.fillStyle = 'rgba(185, 28, 28, 0.78)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 74, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = '700 20px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('报销样张', 0, -10);
    ctx.fillText('核验专用章', 0, 20);
    ctx.font = '600 13px ui-monospace, monospace';
    ctx.fillText('2026.12.18', 0, 44);
    ctx.restore();

    // Whiteboard architecture diagram section
    ctx.fillStyle = '#27231e';
    ctx.font = '700 28px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillText('附：会议白板流程草图（开启「黑白扫描增强」对比背景漂白效果）', 76, 738);

    traceRoundRect(ctx, 76, 770, 848, 498, 16);
    ctx.fillStyle = 'rgba(255, 252, 245, 0.45)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(55, 48, 38, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Three clean flow nodes
    const nodes = [
      { x: 120, y: 860, title: '1. 手机拍照 / 拖入', sub: '多张证件与票据原图' },
      { x: 394, y: 860, title: '2. 本地排版 & 水印', sub: '正反合一 · 防盗保护' },
      { x: 668, y: 860, title: '3. 原生 PDF 1.4', sub: '纯浏览器内存离线封装' },
    ];
    nodes.forEach((n, idx) => {
      traceRoundRect(ctx, n.x, n.y, 212, 134, 14);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
      ctx.fill();
      ctx.strokeStyle = '#2f2a24';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = '#1f1c18';
      ctx.font = '700 22px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      ctx.fillText(n.title, n.x + 18, n.y + 54);
      ctx.fillStyle = '#4a433a';
      ctx.font = '500 18px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      ctx.fillText(n.sub, n.x + 18, n.y + 96);

      if (idx < nodes.length - 1) {
        const ax = n.x + 216;
        const ay = n.y + 67;
        ctx.strokeStyle = '#2f2a24';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(ax + 6, ay);
        ctx.lineTo(ax + 52, ay);
        ctx.lineTo(ax + 40, ay - 9);
        ctx.moveTo(ax + 52, ay);
        ctx.lineTo(ax + 40, ay + 9);
        ctx.stroke();
      }
    });

    // Checklist lines on whiteboard
    ctx.fillStyle = '#2c2721';
    ctx.font = '600 23px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    const bullets = [
      '✓ 隐私零上传：所有图片像素处理与 PDF 封装 100% 本地完成',
      '✓ 防盗水印：支持自定义业务用途文字、角度、透明度与排布密度',
      '✓ 一键扫描：自动提亮偏暗纸面背景并锐化文字与印章边缘',
    ];
    bullets.forEach((line, idx) => {
      ctx.fillText(line, 126, 1084 + idx * 54);
    });

    ctx.fillStyle = '#6b6052';
    ctx.font = '500 18px ui-monospace, "SF Mono", monospace';
    ctx.fillText('GENERATED LOCALLY ON CANVAS · PDF FORGE OFFLINE STUDIO', 76, 1326);
  }

  return [
    { name: '证件示例正面.png', canvas: idFront, width: idFront.width, height: idFront.height },
    { name: '证件示例反面.png', canvas: idBack, width: idBack.width, height: idBack.height },
    { name: '会议白板与票据样张.png', canvas: memoSheet, width: memoSheet.width, height: memoSheet.height },
  ];
}
