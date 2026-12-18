/**
 * Pure optical QR Code renderer supporting both:
 *   1. Canvas 2D (`renderQrCanvas`) for live studio preview & crisp 1024px PNG export
 *   2. Standalone Vector SVG (`renderQrSvg`) — 100% zero-DOM, Node-importable
 *
 * Supports 4 module dot styles, 3 finder eye styles, curated Orbital Titanium palettes,
 * Brass-to-Ice foreground gradient, optional safe center emblem, and printable caption card.
 */

import { computeRelativeLuminance } from './qr-encode.js';

export const DOT_STYLES = Object.freeze([
  { id: 'square',  label: '精密方阵', desc: 'ISO 经典直角像素' },
  { id: 'dots',    label: '圆润晶点', desc: '光学点阵圆珠' },
  { id: 'rounded', label: '液态圆角', desc: '邻接连通柔化边' },
  { id: 'diamond', label: '钻石菱格', desc: '45° 晶体切面' },
]);

export const EYE_STYLES = Object.freeze([
  { id: 'sharp',   label: '锐角经典', desc: '标准直角定位眼' },
  { id: 'rounded', label: '钛金圆角', desc: '倒角精密框' },
  { id: 'circle',  label: '同心圆环', desc: '光学透镜环' },
]);

export const COLOR_PRESETS = Object.freeze([
  { id: 'ink-white',    name: '经典墨白', fg: '#0b0f17', bg: '#ffffff', useGradient: false },
  { id: 'warm-paper',   name: '暖金相纸', fg: '#181410', bg: '#faf6ee', useGradient: false },
  { id: 'titanium-ice', name: '深海钛蓝', fg: '#0c2a4d', bg: '#f0f8ff', useGradient: false },
  { id: 'brass-night',  name: '黑金暗夜', fg: '#f4c375', bg: '#0b0f16', useGradient: false },
  { id: 'emerald-mist', name: '翡翠森林', fg: '#0b3830', bg: '#f1fcf9', useGradient: false },
]);

export const DEFAULT_STYLE = Object.freeze({
  dotStyle: 'square',
  eyeStyle: 'sharp',
  fg: '#0b0f17',
  bg: '#ffffff',
  useGradient: false,
  quietZone: 4,
  emblem: '',
  caption: '',
  exportSize: 1024,
});

/**
 * Resolves optical Brass-to-Ice gradient endpoints adapted to background luminance
 * so the gradient stays high-contrast on both light cards and dark cards.
 */
export function getGradientColors(style = DEFAULT_STYLE) {
  const bgLum = computeRelativeLuminance(style.bg || '#ffffff');
  if (bgLum <= 0.35) {
    return { start: '#f4c375', end: '#38bdf8' };
  }
  return { start: '#9a5b13', end: '#0369a1' };
}

/**
 * Trims emblem input to at most 3 grapheme clusters (or up to 5 ASCII chars like "Wi-Fi").
 */
export function sanitizeEmblem(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const seg = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' });
    const graphemes = [...seg.segment(text)].map((s) => s.segment);
    // Allow short ASCII tokens like "Wi-Fi" (up to 5 chars) or up to 3 general graphemes
    const isShortAscii = /^[\x20-\x7e]+$/.test(text);
    const limit = isShortAscii ? 5 : 3;
    return graphemes.slice(0, limit).join('');
  }
  return Array.from(text).slice(0, 5).join('');
}

export function sanitizeCaption(raw) {
  return String(raw ?? '').trim().slice(0, 48);
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmt(n) {
  return Number(n.toFixed(3));
}

function isFinderCell(r, c, size) {
  if (r < 7 && c < 7) return true;
  if (r < 7 && c >= size - 7) return true;
  if (r >= size - 7 && c < 7) return true;
  return false;
}

/**
 * Computes safe center emblem clearing radius (in integer modules from matrix center)
 * while guaranteeing zero collision with V1 format information at (8, 8).
 */
export function getEmblemMetrics(size, emblemText) {
  const clean = sanitizeEmblem(emblemText);
  if (!clean) {
    return { active: false, text: '', clearRadius: 0, badgeModules: 0 };
  }
  let clearRadius = 2;
  let badgeModules = 4.8;
  if (size <= 21) {
    clearRadius = 1;
    badgeModules = 3.9;
  } else if (size <= 29) {
    clearRadius = 2;
    badgeModules = 4.8;
  } else if (size <= 41) {
    clearRadius = 3;
    badgeModules = 6.4;
  } else {
    clearRadius = 4;
    badgeModules = 8.0;
  }
  return { active: true, text: clean, clearRadius, badgeModules };
}

function isEmblemCleared(r, c, size, emblemMetrics) {
  if (!emblemMetrics.active) return false;
  const center = (size - 1) / 2;
  return (
    Math.abs(r - center) <= emblemMetrics.clearRadius &&
    Math.abs(c - center) <= emblemMetrics.clearRadius
  );
}

/**
 * Computes exact card geometry (width, height, module size, quiet zone, caption area).
 */
export function computeLayoutMetrics(qr, rawStyle = {}) {
  const style = { ...DEFAULT_STYLE, ...rawStyle };
  const quietZone = Math.max(2, Math.min(6, Math.round(Number(style.quietZone ?? 4))));
  const width = Math.max(240, Math.round(Number(style.exportSize ?? 1024)));
  const totalModules = qr.size + quietZone * 2;
  const moduleSize = width / totalModules;
  const caption = sanitizeCaption(style.caption);
  const captionHeight = caption ? Math.round(width * 0.14) : 0;
  const height = width + captionHeight;
  const emblemMetrics = getEmblemMetrics(qr.size, style.emblem);

  return {
    style: {
      ...style,
      quietZone,
      caption,
      emblem: emblemMetrics.text,
      exportSize: width,
    },
    width,
    height,
    qrHeight: width,
    captionHeight,
    totalModules,
    moduleSize,
    offset: quietZone * moduleSize,
    emblemMetrics,
  };
}

function getNeighborMask(modules, r, c, size, emblemMetrics) {
  const isDataDark = (nr, nc) => {
    if (nr < 0 || nc < 0 || nr >= size || nc >= size) return false;
    if (isFinderCell(nr, nc, size)) return false;
    if (isEmblemCleared(nr, nc, size, emblemMetrics)) return false;
    return modules[nr][nc] === 1;
  };
  return {
    up: isDataDark(r - 1, c),
    right: isDataDark(r, c + 1),
    down: isDataDark(r + 1, c),
    left: isDataDark(r, c - 1),
  };
}

/**
 * Builds an SVG path string for a rectangle with independent corner radii (tl, tr, br, bl).
 */
function svgRoundedRectPath(x, y, w, h, tl, tr, br, bl) {
  const rTL = Math.min(tl, w / 2, h / 2);
  const rTR = Math.min(tr, w / 2, h / 2);
  const rBR = Math.min(br, w / 2, h / 2);
  const rBL = Math.min(bl, w / 2, h / 2);
  return [
    `M${fmt(x + rTL)},${fmt(y)}`,
    `H${fmt(x + w - rTR)}`,
    rTR > 0 ? `A${fmt(rTR)},${fmt(rTR)} 0 0 1 ${fmt(x + w)},${fmt(y + rTR)}` : '',
    `V${fmt(y + h - rBR)}`,
    rBR > 0 ? `A${fmt(rBR)},${fmt(rBR)} 0 0 1 ${fmt(x + w - rBR)},${fmt(y + h)}` : '',
    `H${fmt(x + rBL)}`,
    rBL > 0 ? `A${fmt(rBL)},${fmt(rBL)} 0 0 1 ${fmt(x)},${fmt(y + h - rBL)}` : '',
    `V${fmt(y + rTL)}`,
    rTL > 0 ? `A${fmt(rTL)},${fmt(rTL)} 0 0 1 ${fmt(x + rTL)},${fmt(y)}` : '',
    'Z',
  ].join('');
}

function traceCanvasRoundedRect(ctx, x, y, w, h, tl, tr, br, bl) {
  const rTL = Math.min(tl, w / 2, h / 2);
  const rTR = Math.min(tr, w / 2, h / 2);
  const rBR = Math.min(br, w / 2, h / 2);
  const rBL = Math.min(bl, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rTL, y);
  ctx.lineTo(x + w - rTR, y);
  if (rTR > 0) ctx.arcTo(x + w, y, x + w, y + rTR, rTR);
  ctx.lineTo(x + w, y + h - rBR);
  if (rBR > 0) ctx.arcTo(x + w, y + h, x + w - rBR, y + h, rBR);
  ctx.lineTo(x + rBL, y + h);
  if (rBL > 0) ctx.arcTo(x, y + h, x, y + h - rBL, rBL);
  ctx.lineTo(x, y + rTL);
  if (rTL > 0) ctx.arcTo(x, y, x + rTL, y, rTL);
  ctx.closePath();
}

// ==================== Standalone Vector SVG Renderer (Zero-DOM) ====================

function renderSvgFinderEye(x, y, m, eyeStyle, fillRef) {
  const parts = [];
  if (eyeStyle === 'circle') {
    const cx = x + 3.5 * m;
    const cy = y + 3.5 * m;
    parts.push(
      `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(3 * m)}" fill="none" stroke="${fillRef}" stroke-width="${fmt(m)}"/>`
    );
    parts.push(
      `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(1.5 * m)}" fill="${fillRef}"/>`
    );
  } else if (eyeStyle === 'rounded') {
    parts.push(
      `<rect x="${fmt(x + 0.5 * m)}" y="${fmt(y + 0.5 * m)}" width="${fmt(6 * m)}" height="${fmt(6 * m)}" rx="${fmt(1.55 * m)}" fill="none" stroke="${fillRef}" stroke-width="${fmt(m)}"/>`
    );
    parts.push(
      `<rect x="${fmt(x + 2 * m)}" y="${fmt(y + 2 * m)}" width="${fmt(3 * m)}" height="${fmt(3 * m)}" rx="${fmt(0.8 * m)}" fill="${fillRef}"/>`
    );
  } else {
    // 'sharp' classic ISO finder eye
    parts.push(
      `<rect x="${fmt(x + 0.5 * m)}" y="${fmt(y + 0.5 * m)}" width="${fmt(6 * m)}" height="${fmt(6 * m)}" fill="none" stroke="${fillRef}" stroke-width="${fmt(m)}"/>`
    );
    parts.push(
      `<rect x="${fmt(x + 2 * m)}" y="${fmt(y + 2 * m)}" width="${fmt(3 * m)}" height="${fmt(3 * m)}" fill="${fillRef}"/>`
    );
  }
  return parts.join('');
}

/**
 * Generates a clean, self-contained vector SVG string for the given QR matrix & style.
 * Works identically in Node.js and the browser with zero DOM dependencies.
 */
export function renderQrSvg(qr, rawStyle = {}) {
  const layout = computeLayoutMetrics(qr, rawStyle);
  const { style, width, height, qrHeight, captionHeight, moduleSize: m, offset, emblemMetrics } = layout;
  const size = qr.size;
  const fg = style.fg || '#0b0f17';
  const bg = style.bg || '#ffffff';
  const fillRef = style.useGradient ? 'url(#qr-brass-ice)' : fg;
  const gradColors = getGradientColors(style);

  const defs = [];
  if (style.useGradient) {
    defs.push(
      `<linearGradient id="qr-brass-ice" x1="0" y1="0" x2="${width}" y2="${qrHeight}" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0%" stop-color="${escapeXml(gradColors.start)}"/>` +
      `<stop offset="100%" stop-color="${escapeXml(gradColors.end)}"/>` +
      `</linearGradient>`
    );
  }

  // 1. Data & non-finder modules combined into a single clean vector <path>
  const pathSegments = [];
  for (let r = 0; r < size; r++) {
    const row = qr.modules[r];
    for (let c = 0; c < size; c++) {
      if (row[c] !== 1) continue;
      if (isFinderCell(r, c, size)) continue;
      if (isEmblemCleared(r, c, size, emblemMetrics)) continue;

      const x = offset + c * m;
      const y = offset + r * m;

      if (style.dotStyle === 'dots') {
        const rad = m * 0.43;
        const cx = x + m / 2;
        const cy = y + m / 2;
        pathSegments.push(
          `M${fmt(cx - rad)},${fmt(cy)}a${fmt(rad)},${fmt(rad)} 0 1,0 ${fmt(rad * 2)},0a${fmt(rad)},${fmt(rad)} 0 1,0 ${fmt(-rad * 2)},0`
        );
      } else if (style.dotStyle === 'diamond') {
        const half = m * 0.49;
        const cx = x + m / 2;
        const cy = y + m / 2;
        pathSegments.push(
          `M${fmt(cx)},${fmt(cy - half)}L${fmt(cx + half)},${fmt(cy)}L${fmt(cx)},${fmt(cy + half)}L${fmt(cx - half)},${fmt(cy)}Z`
        );
      } else if (style.dotStyle === 'rounded') {
        const n = getNeighborMask(qr.modules, r, c, size, emblemMetrics);
        const rad = m * 0.42;
        const tl = !n.up && !n.left ? rad : 0;
        const tr = !n.up && !n.right ? rad : 0;
        const br = !n.down && !n.right ? rad : 0;
        const bl = !n.down && !n.left ? rad : 0;
        const pad = 0.015 * m;
        pathSegments.push(svgRoundedRectPath(x - pad, y - pad, m + pad * 2, m + pad * 2, tl, tr, br, bl));
      } else {
        // 'square' precision matrix
        const pad = 0.012 * m;
        pathSegments.push(
          `M${fmt(x - pad)},${fmt(y - pad)}h${fmt(m + pad * 2)}v${fmt(m + pad * 2)}h${fmt(-(m + pad * 2))}Z`
        );
      }
    }
  }

  // 2. Three Finder Eyes
  const eyePositions = [
    [offset, offset],
    [offset + (size - 7) * m, offset],
    [offset, offset + (size - 7) * m],
  ];
  const eyesMarkup = eyePositions
    .map(([ex, ey]) => renderSvgFinderEye(ex, ey, m, style.eyeStyle, fillRef))
    .join('');

  // 3. Optional Center Emblem Badge
  let emblemMarkup = '';
  if (emblemMetrics.active) {
    const badgeSize = emblemMetrics.badgeModules * m;
    const bx = width / 2 - badgeSize / 2;
    const by = qrHeight / 2 - badgeSize / 2;
    const br = badgeSize * 0.24;
    const strokeW = Math.max(1.5, m * 0.24);
    const charCount = Array.from(emblemMetrics.text).length;
    const fontScale = charCount <= 1 ? 0.56 : charCount <= 2 ? 0.42 : charCount <= 3 ? 0.34 : 0.27;
    const fontSize = badgeSize * fontScale;
    emblemMarkup =
      `<g class="qr-emblem">` +
      `<rect x="${fmt(bx)}" y="${fmt(by)}" width="${fmt(badgeSize)}" height="${fmt(badgeSize)}" rx="${fmt(br)}" fill="${escapeXml(bg)}" stroke="${fillRef}" stroke-width="${fmt(strokeW)}"/>` +
      `<text x="${fmt(width / 2)}" y="${fmt(qrHeight / 2)}" text-anchor="middle" dominant-baseline="central" fill="${fillRef}" font-family="system-ui, -apple-system, 'PingFang SC', 'Segoe UI Emoji', sans-serif" font-weight="700" font-size="${fmt(fontSize)}">${escapeXml(emblemMetrics.text)}</text>` +
      `</g>`;
  }

  // 4. Optional Printable Desk-Card Caption Footer
  let captionMarkup = '';
  if (style.caption && captionHeight > 0) {
    const lineY = qrHeight + Math.round(captionHeight * 0.06);
    const textY = qrHeight + captionHeight * 0.54;
    const baseSize = Math.round(width * 0.044);
    const len = style.caption.length;
    const fontSize = len > 24 ? Math.round(baseSize * 0.72) : len > 16 ? Math.round(baseSize * 0.84) : baseSize;
    captionMarkup =
      `<g class="qr-caption">` +
      `<line x1="${fmt(offset)}" y1="${fmt(lineY)}" x2="${fmt(width - offset)}" y2="${fmt(lineY)}" stroke="${fillRef}" stroke-opacity="0.18" stroke-width="${fmt(Math.max(1, width * 0.002))}"/>` +
      `<text x="${fmt(width / 2)}" y="${fmt(textY)}" text-anchor="middle" dominant-baseline="central" fill="${fillRef}" font-family="system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif" font-weight="600" letter-spacing="0.03em" font-size="${fmt(fontSize)}">${escapeXml(style.caption)}</text>` +
      `</g>`;
  }

  const titleText = style.caption ? `QR Code: ${style.caption}` : `QR Code (Version ${qr.version}, ECC ${qr.ecc})`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(titleText)}" shape-rendering="geometricPrecision">`,
    `<title>${escapeXml(titleText)}</title>`,
    defs.length > 0 ? `<defs>${defs.join('')}</defs>` : '',
    `<rect width="${width}" height="${height}" fill="${escapeXml(bg)}"/>`,
    pathSegments.length > 0 ? `<path d="${pathSegments.join('')}" fill="${fillRef}"/>` : '',
    eyesMarkup,
    emblemMarkup,
    captionMarkup,
    `</svg>`,
  ].filter(Boolean).join('\n');
}

// ==================== Browser Canvas 2D Renderer ====================

function drawCanvasFinderEye(ctx, x, y, m, eyeStyle, fillStyle) {
  ctx.save();
  ctx.strokeStyle = fillStyle;
  ctx.fillStyle = fillStyle;
  ctx.lineWidth = m;
  ctx.lineJoin = 'miter';

  if (eyeStyle === 'circle') {
    const cx = x + 3.5 * m;
    const cy = y + 3.5 * m;
    ctx.beginPath();
    ctx.arc(cx, cy, 3 * m, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 1.5 * m, 0, Math.PI * 2);
    ctx.fill();
  } else if (eyeStyle === 'rounded') {
    const outerR = 1.55 * m;
    traceCanvasRoundedRect(ctx, x + 0.5 * m, y + 0.5 * m, 6 * m, 6 * m, outerR, outerR, outerR, outerR);
    ctx.stroke();
    const innerR = 0.8 * m;
    traceCanvasRoundedRect(ctx, x + 2 * m, y + 2 * m, 3 * m, 3 * m, innerR, innerR, innerR, innerR);
    ctx.fill();
  } else {
    ctx.strokeRect(x + 0.5 * m, y + 0.5 * m, 6 * m, 6 * m);
    ctx.fillRect(x + 2 * m, y + 2 * m, 3 * m, 3 * m);
  }
  ctx.restore();
}

/**
 * Renders the QR matrix onto a Canvas 2D element at crisp exact pixel resolution.
 */
export function renderQrCanvas(canvas, qr, rawStyle = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new TypeError('renderQrCanvas requires a valid HTMLCanvasElement');
  }
  const layout = computeLayoutMetrics(qr, rawStyle);
  const { style, width, height, qrHeight, captionHeight, moduleSize: m, offset, emblemMetrics } = layout;
  const size = qr.size;

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return layout;

  const bg = style.bg || '#ffffff';
  const fg = style.fg || '#0b0f17';

  // Background card fill
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Resolve foreground fill (solid or Brass-to-Ice diagonal gradient)
  let fillStyle = fg;
  if (style.useGradient) {
    const gradColors = getGradientColors(style);
    const grad = ctx.createLinearGradient(0, 0, width, qrHeight);
    grad.addColorStop(0, gradColors.start);
    grad.addColorStop(1, gradColors.end);
    fillStyle = grad;
  }

  ctx.fillStyle = fillStyle;

  // 1. Draw data & non-finder modules
  for (let r = 0; r < size; r++) {
    const row = qr.modules[r];
    for (let c = 0; c < size; c++) {
      if (row[c] !== 1) continue;
      if (isFinderCell(r, c, size)) continue;
      if (isEmblemCleared(r, c, size, emblemMetrics)) continue;

      const x = offset + c * m;
      const y = offset + r * m;

      if (style.dotStyle === 'dots') {
        ctx.beginPath();
        ctx.arc(x + m / 2, y + m / 2, m * 0.43, 0, Math.PI * 2);
        ctx.fill();
      } else if (style.dotStyle === 'diamond') {
        const cx = x + m / 2;
        const cy = y + m / 2;
        const half = m * 0.49;
        ctx.beginPath();
        ctx.moveTo(cx, cy - half);
        ctx.lineTo(cx + half, cy);
        ctx.lineTo(cx, cy + half);
        ctx.lineTo(cx - half, cy);
        ctx.closePath();
        ctx.fill();
      } else if (style.dotStyle === 'rounded') {
        const n = getNeighborMask(qr.modules, r, c, size, emblemMetrics);
        const rad = m * 0.42;
        const tl = !n.up && !n.left ? rad : 0;
        const tr = !n.up && !n.right ? rad : 0;
        const br = !n.down && !n.right ? rad : 0;
        const bl = !n.down && !n.left ? rad : 0;
        const pad = 0.02 * m;
        traceCanvasRoundedRect(ctx, x - pad, y - pad, m + pad * 2, m + pad * 2, tl, tr, br, bl);
        ctx.fill();
      } else {
        const pad = 0.02 * m;
        ctx.fillRect(x - pad, y - pad, m + pad * 2, m + pad * 2);
      }
    }
  }

  // 2. Draw three Finder Eyes
  drawCanvasFinderEye(ctx, offset, offset, m, style.eyeStyle, fillStyle);
  drawCanvasFinderEye(ctx, offset + (size - 7) * m, offset, m, style.eyeStyle, fillStyle);
  drawCanvasFinderEye(ctx, offset, offset + (size - 7) * m, m, style.eyeStyle, fillStyle);

  // 3. Draw Center Emblem Badge
  if (emblemMetrics.active) {
    const badgeSize = emblemMetrics.badgeModules * m;
    const bx = width / 2 - badgeSize / 2;
    const by = qrHeight / 2 - badgeSize / 2;
    const br = badgeSize * 0.24;
    const strokeW = Math.max(1.5, m * 0.24);

    ctx.save();
    traceCanvasRoundedRect(ctx, bx, by, badgeSize, badgeSize, br, br, br, br);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = strokeW;
    ctx.strokeStyle = fillStyle;
    ctx.stroke();

    const charCount = Array.from(emblemMetrics.text).length;
    const fontScale = charCount <= 1 ? 0.56 : charCount <= 2 ? 0.42 : charCount <= 3 ? 0.34 : 0.27;
    const fontSize = Math.round(badgeSize * fontScale);
    ctx.fillStyle = fillStyle;
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, "PingFang SC", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emblemMetrics.text, width / 2, qrHeight / 2 + fontSize * 0.04, badgeSize * 0.84);
    ctx.restore();
  }

  // 4. Draw Printable Caption Footer
  if (style.caption && captionHeight > 0) {
    const lineY = qrHeight + Math.round(captionHeight * 0.06);
    const textY = qrHeight + captionHeight * 0.54;
    const baseSize = Math.round(width * 0.044);
    const len = style.caption.length;
    const fontSize = len > 24 ? Math.round(baseSize * 0.72) : len > 16 ? Math.round(baseSize * 0.84) : baseSize;

    ctx.save();
    ctx.globalAlpha = 0.2;
    ctx.strokeStyle = fillStyle;
    ctx.lineWidth = Math.max(1, width * 0.002);
    ctx.beginPath();
    ctx.moveTo(offset, lineY);
    ctx.lineTo(width - offset, lineY);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = fillStyle;
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(style.caption, width / 2, textY, width - offset * 2);
    ctx.restore();
  }

  return layout;
}
