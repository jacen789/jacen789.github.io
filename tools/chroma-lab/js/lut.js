// CHROMA LAB · Genuine Adobe .cube 3D LUT Engine (Zero DOM, Zero Dependencies)
// Supports real .cube parsing (LUT_3D_SIZE 2..65, DOMAIN_MIN/MAX, TITLE),
// tetrahedral 3D LUT interpolation, 6 signature cinematic presets,
// 8 precision film grading parameters, and standard 33x33x33 .cube export.

import {
  clamp01,
  clampByte,
  srgbToLinear,
  linearToSrgb,
  getCvdMatrix,
} from './color-science.js';

export const DEFAULT_GRADE = Object.freeze({
  exposure: 0,       // -1.5 .. +1.5 EV
  contrast: 0,       // -50 .. +50
  temperature: 0,    // -60 .. +60
  tint: 0,           // -60 .. +60
  shadowSplit: 0,    // -60 .. +60 (negative = cool teal, positive = warm sepia)
  highlightSplit: 0, // -60 .. +60 (negative = cool ice, positive = warm gold)
  saturation: 0,     // -100 .. +60
  fade: 0,           // 0 .. 40
});

export const GRADE_CONTROLS = Object.freeze([
  { key: 'exposure', label: '曝光', en: 'Exposure', min: -1.5, max: 1.5, step: 0.05, unit: 'EV', decimals: 2, signed: true },
  { key: 'contrast', label: '对比度', en: 'Contrast', min: -50, max: 50, step: 1, unit: '', decimals: 0, signed: true },
  { key: 'temperature', label: '色温', en: 'Temp', min: -60, max: 60, step: 1, unit: '', decimals: 0, signed: true },
  { key: 'tint', label: '色调', en: 'Tint', min: -60, max: 60, step: 1, unit: '', decimals: 0, signed: true },
  { key: 'shadowSplit', label: '阴影冷暖', en: 'Shadows', min: -60, max: 60, step: 1, unit: '', decimals: 0, signed: true },
  { key: 'highlightSplit', label: '高光冷暖', en: 'Highlights', min: -60, max: 60, step: 1, unit: '', decimals: 0, signed: true },
  { key: 'saturation', label: '饱和度', en: 'Saturation', min: -100, max: 60, step: 1, unit: '%', decimals: 0, signed: true },
  { key: 'fade', label: '胶片褪色', en: 'Film Fade', min: 0, max: 40, step: 1, unit: '%', decimals: 0, signed: false },
]);

export const LUT_PRESETS = Object.freeze([
  {
    id: 'neutral',
    name: '原片中性',
    en: 'Neutral',
    badge: '0 EV',
    swatches: ['#2b3444', '#607089', '#cbd5e1'],
    params: { ...DEFAULT_GRADE },
  },
  {
    id: 'teal-orange',
    name: '青橙电影',
    en: 'Teal & Orange',
    badge: 'Cinema',
    swatches: ['#0f4c5c', '#2dd4bf', '#e2a84b'],
    params: {
      exposure: 0.08,
      contrast: 18,
      temperature: 14,
      tint: -4,
      shadowSplit: -46,
      highlightSplit: 38,
      saturation: 14,
      fade: 8,
    },
  },
  {
    id: 'portra-warm',
    name: '柯达暖金',
    en: 'Portra Warm',
    badge: '400 NC',
    swatches: ['#5b4638', '#d49a6a', '#f5ddb8'],
    params: {
      exposure: 0.14,
      contrast: 8,
      temperature: 24,
      tint: 6,
      shadowSplit: 12,
      highlightSplit: 26,
      saturation: 8,
      fade: 12,
    },
  },
  {
    id: 'classic-chrome',
    name: '富士经典负片',
    en: 'Classic Chrome',
    badge: 'Chrome',
    swatches: ['#1d2e3d', '#687f8e', '#c9b492'],
    params: {
      exposure: -0.05,
      contrast: 22,
      temperature: -8,
      tint: -5,
      shadowSplit: -22,
      highlightSplit: 14,
      saturation: -22,
      fade: 10,
    },
  },
  {
    id: 'velvia-vivid',
    name: '胶片反转',
    en: 'Velvia Vivid',
    badge: 'RVP 50',
    swatches: ['#155e75', '#d97706', '#f43f5e'],
    params: {
      exposure: 0.05,
      contrast: 26,
      temperature: 6,
      tint: 4,
      shadowSplit: -14,
      highlightSplit: 16,
      saturation: 38,
      fade: 0,
    },
  },
  {
    id: 'silver-mono',
    name: '银盐暗房',
    en: 'Silver Mono',
    badge: 'Ilford',
    swatches: ['#12161d', '#6b7280', '#e5e2da'],
    params: {
      exposure: 0.06,
      contrast: 30,
      temperature: 0,
      tint: 0,
      shadowSplit: -6,
      highlightSplit: 8,
      saturation: -100,
      fade: 10,
    },
  },
]);

export function getPresetById(id) {
  return LUT_PRESETS.find((p) => p.id === id) || LUT_PRESETS[0];
}

export function formatControlValue(control, rawVal) {
  const num = Number(rawVal) || 0;
  const fixed = control.decimals > 0 ? num.toFixed(control.decimals) : String(Math.round(num));
  const prefix = control.signed && num > 0 ? '+' : '';
  const suffix = control.unit ? ` ${control.unit}` : '';
  return `${prefix}${fixed}${suffix}`;
}

/**
 * Film-like S-curve contrast around perceptual 0.5 midpoint.
 * Exact identity when contrast === 0.
 */
function applyFilmContrast(v, contrastNorm) {
  if (contrastNorm === 0) return v;
  const x = clamp01(v);
  // Smooth Hermite S-curve difference
  const sCurve = x * x * (3 - 2 * x);
  if (contrastNorm > 0) {
    return clamp01(x + (sCurve - x) * contrastNorm * 1.15);
  }
  // Negative contrast compresses gently toward 0.5
  return clamp01(x + (0.5 - x) * (-contrastNorm) * 0.55);
}

/**
 * Core parametric color grading transform on normalized sRGB [0..1]^3.
 * Mathematically exact identity when all parameters equal 0.
 */
export function gradeRgbNormalized(rIn, gIn, bIn, params = DEFAULT_GRADE) {
  let r = clamp01(rIn);
  let g = clamp01(gIn);
  let b = clamp01(bIn);

  const exposure = Number(params.exposure) || 0;
  const contrast = Number(params.contrast) || 0;
  const temperature = Number(params.temperature) || 0;
  const tint = Number(params.tint) || 0;
  const shadowSplit = Number(params.shadowSplit) || 0;
  const highlightSplit = Number(params.highlightSplit) || 0;
  const saturation = Number(params.saturation) || 0;
  const fade = Number(params.fade) || 0;

  // 1. Scene-referred linear exposure with gentle filmic highlight shoulder
  if (exposure !== 0) {
    const gain = Math.pow(2, exposure * 0.9);
    let lr = srgbToLinear(r) * gain;
    let lg = srgbToLinear(g) * gain;
    let lb = srgbToLinear(b) * gain;
    if (exposure > 0) {
      const shoulder = (x) => (x <= 0.85 ? x : 0.85 + (0.15 * (x - 0.85)) / (0.15 + (x - 0.85)));
      lr = shoulder(lr);
      lg = shoulder(lg);
      lb = shoulder(lb);
    }
    r = linearToSrgb(clamp01(lr));
    g = linearToSrgb(clamp01(lg));
    b = linearToSrgb(clamp01(lb));
  }

  // 2. White balance (Temperature & Tint) preserving midtone luminance
  if (temperature !== 0 || tint !== 0) {
    const t = temperature / 100; // -0.6 .. +0.6
    const tn = tint / 100;       // -0.6 .. +0.6
    const midMask = 0.25 + 0.75 * (1 - Math.abs(2 * (0.2126 * r + 0.7152 * g + 0.0722 * b) - 1));
    r = clamp01(r + (t * 0.26 + tn * 0.14) * midMask);
    g = clamp01(g + (t * 0.04 - tn * 0.22) * midMask);
    b = clamp01(b + (-t * 0.28 + tn * 0.14) * midMask);
  }

  // 3. Film S-curve Contrast
  if (contrast !== 0) {
    const cn = contrast / 50; // -1 .. +1
    r = applyFilmContrast(r, cn);
    g = applyFilmContrast(g, cn);
    b = applyFilmContrast(b, cn);
  }

  // 4. Saturation (-100 yields pure Rec.709 luminance monochrome)
  if (saturation !== 0) {
    const satFactor = Math.max(0, 1 + saturation / 100);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = clamp01(lum + (r - lum) * satFactor);
    g = clamp01(lum + (g - lum) * satFactor);
    b = clamp01(lum + (b - lum) * satFactor);
  }

  // 5. Shadow & Highlight Split Toning (cool teal/ice vs warm amber/gold)
  if (shadowSplit !== 0 || highlightSplit !== 0) {
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (shadowSplit !== 0) {
      const sNorm = shadowSplit / 60; // -1 .. +1
      const sWeight = Math.pow(1 - lum, 1.85) * (0.18 + 0.82 * Math.min(1, lum * 4.5));
      if (sNorm < 0) {
        // Cool cinematic teal-cyan shadows
        const k = -sNorm * sWeight * 0.26;
        r = clamp01(r - k * 0.72);
        g = clamp01(g + k * 0.34);
        b = clamp01(b + k * 0.88);
      } else {
        // Warm amber-sepia shadows
        const k = sNorm * sWeight * 0.24;
        r = clamp01(r + k * 0.82);
        g = clamp01(g + k * 0.28);
        b = clamp01(b - k * 0.68);
      }
    }
    if (highlightSplit !== 0) {
      const hNorm = highlightSplit / 60; // -1 .. +1
      const hWeight = Math.pow(lum, 1.65) * (0.22 + 0.78 * Math.min(1, (1 - lum) * 4.5));
      if (hNorm > 0) {
        // Warm sunlit golden highlights
        const k = hNorm * hWeight * 0.25;
        r = clamp01(r + k * 0.85);
        g = clamp01(g + k * 0.38);
        b = clamp01(b - k * 0.72);
      } else {
        // Crisp ice-blue highlights
        const k = -hNorm * hWeight * 0.24;
        r = clamp01(r - k * 0.58);
        g = clamp01(g + k * 0.22);
        b = clamp01(b + k * 0.88);
      }
    }
  }

  // 6. Matte Film Fade (lifted toe + gentle highlight compression)
  if (fade > 0) {
    const f = (fade / 100) * 0.34;
    const scale = 1 - f * 1.12;
    r = clamp01(f + r * scale);
    g = clamp01(f + g * scale);
    b = clamp01(f + b * scale);
  }

  return [r, g, b];
}

/**
 * Build an Adobe .cube standard 3D LUT structure.
 * Red index varies fastest, Green middle, Blue slowest:
 * offset = ((b * size + g) * size + r) * 3
 */
export function buildCubeLut(params = DEFAULT_GRADE, size = 33, title = 'CHROMA LAB Custom LUT') {
  const n = Math.max(2, Math.min(65, Math.floor(size)));
  const data = new Float32Array(n * n * n * 3);
  const denom = n - 1;
  let ptr = 0;

  for (let b = 0; b < n; b++) {
    const bn = b / denom;
    for (let g = 0; g < n; g++) {
      const gn = g / denom;
      for (let r = 0; r < n; r++) {
        const rn = r / denom;
        const [ro, go, bo] = gradeRgbNormalized(rn, gn, bn, params);
        data[ptr++] = ro;
        data[ptr++] = go;
        data[ptr++] = bo;
      }
    }
  }

  return {
    title: String(title || 'CHROMA LAB Custom LUT').replace(/[\r\n"]+/g, ' ').trim(),
    size: n,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    data,
  };
}

/**
 * Serialize a 3D LUT object into an Adobe .cube specification 1.0 text file,
 * ready for direct import into Lightroom, Photoshop, DaVinci Resolve, Premiere Pro, etc.
 */
export function serializeCubeLut(lut) {
  if (!lut || !lut.data || !Number.isInteger(lut.size) || lut.size < 2) {
    throw new Error('Invalid 3D LUT object');
  }
  const { size, data } = lut;
  const expected = size * size * size * 3;
  if (data.length !== expected) {
    throw new Error(`Expected ${expected} floats for LUT_3D_SIZE ${size}, got ${data.length}`);
  }
  const safeTitle = String(lut.title || 'CHROMA LAB LUT').replace(/[\r\n"]+/g, ' ').trim();
  const dMin = lut.domainMin || [0, 0, 0];
  const dMax = lut.domainMax || [1, 1, 1];

  const lines = [
    '# Generated by CHROMA LAB (https://jacen789.github.io/chroma-lab/)',
    '# Compatible with Adobe Lightroom, Photoshop, DaVinci Resolve, Premiere Pro, Final Cut Pro',
    `TITLE "${safeTitle}"`,
    `DOMAIN_MIN ${dMin[0].toFixed(6)} ${dMin[1].toFixed(6)} ${dMin[2].toFixed(6)}`,
    `DOMAIN_MAX ${dMax[0].toFixed(6)} ${dMax[1].toFixed(6)} ${dMax[2].toFixed(6)}`,
    `LUT_3D_SIZE ${size}`,
    '',
  ];

  const totalTriples = size * size * size;
  for (let i = 0; i < totalTriples; i++) {
    const o = i * 3;
    lines.push(`${data[o].toFixed(6)} ${data[o + 1].toFixed(6)} ${data[o + 2].toFixed(6)}`);
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Parse a standard Adobe .cube 3D LUT text file.
 * Supports LUT_3D_SIZE (2..65), TITLE, DOMAIN_MIN, DOMAIN_MAX, and comments.
 */
export function parseCubeLut(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('LUT 文件内容为空');
  }

  const lines = text.split(/\r?\n/);
  let title = 'Imported 3D LUT';
  let size = 0;
  let domainMin = [0, 0, 0];
  let domainMax = [1, 1, 1];
  const values = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].split('#')[0].trim();
    if (!rawLine) continue;

    if (/^TITLE\b/i.test(rawLine)) {
      const rest = rawLine.slice(5).trim();
      const quoted = rest.match(/^"([^"]*)"$/);
      title = (quoted ? quoted[1] : rest).trim() || title;
      continue;
    }

    if (/^LUT_1D_SIZE\b/i.test(rawLine)) {
      throw new Error('暂不支持 1D LUT，请导入标准 3D .cube LUT 文件（包含 LUT_3D_SIZE）');
    }

    if (/^LUT_3D_SIZE\b/i.test(rawLine)) {
      const parts = rawLine.split(/\s+/);
      const parsed = Number.parseInt(parts[1], 10);
      if (!Number.isInteger(parsed) || parsed < 2 || parsed > 65) {
        throw new Error(`LUT_3D_SIZE 超出支持范围 (2..65): ${parts[1]}`);
      }
      size = parsed;
      continue;
    }

    if (/^DOMAIN_MIN\b/i.test(rawLine)) {
      const parts = rawLine.split(/\s+/).slice(1).map(Number);
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
        throw new Error(`DOMAIN_MIN 格式无效（第 ${i + 1} 行）`);
      }
      domainMin = parts;
      continue;
    }

    if (/^DOMAIN_MAX\b/i.test(rawLine)) {
      const parts = rawLine.split(/\s+/).slice(1).map(Number);
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
        throw new Error(`DOMAIN_MAX 格式无效（第 ${i + 1} 行）`);
      }
      domainMax = parts;
      continue;
    }

    // Ignore other optional metadata keywords
    if (/^[A-Za-z_]/.test(rawLine)) {
      continue;
    }

    // Numeric RGB triple
    const nums = rawLine.split(/\s+/);
    if (nums.length < 3) {
      throw new Error(`色彩采样数据列数不足（第 ${i + 1} 行）`);
    }
    const r = Number.parseFloat(nums[0]);
    const g = Number.parseFloat(nums[1]);
    const b = Number.parseFloat(nums[2]);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      throw new Error(`检测到无效浮点数值（第 ${i + 1} 行）`);
    }
    values.push(r, g, b);
  }

  if (!size) {
    throw new Error('未找到 LUT_3D_SIZE 声明，请确认为标准 3D .cube 文件');
  }

  const expectedFloats = size * size * size * 3;
  if (values.length !== expectedFloats) {
    throw new Error(`采样点数量不匹配：需要 ${size ** 3} 行，实际解析到 ${Math.floor(values.length / 3)} 行`);
  }

  for (let c = 0; c < 3; c++) {
    if (domainMax[c] <= domainMin[c]) {
      throw new Error('DOMAIN_MAX 必须大于 DOMAIN_MIN');
    }
  }

  return {
    title,
    size,
    domainMin,
    domainMax,
    data: new Float32Array(values),
  };
}

/**
 * Exact Tetrahedral 3D LUT Interpolation (6-tetrahedra subdivision sharing main diagonal).
 * Artifact-free, preserves smooth skin tones and neutral grays, reproduces affine transforms exactly.
 */
export function sampleLut3D(lut, rIn, gIn, bIn, out = [0, 0, 0]) {
  const { size, data, domainMin, domainMax } = lut;
  const dMin0 = domainMin[0], dMin1 = domainMin[1], dMin2 = domainMin[2];
  const inv0 = 1 / (domainMax[0] - dMin0);
  const inv1 = 1 / (domainMax[1] - dMin1);
  const inv2 = 1 / (domainMax[2] - dMin2);

  const maxIdx = size - 1;
  const fr = clamp01((rIn - dMin0) * inv0) * maxIdx;
  const fg = clamp01((gIn - dMin1) * inv1) * maxIdx;
  const fb = clamp01((bIn - dMin2) * inv2) * maxIdx;

  const r0 = Math.floor(fr);
  const g0 = Math.floor(fg);
  const b0 = Math.floor(fb);
  const r1 = r0 < maxIdx ? r0 + 1 : maxIdx;
  const g1 = g0 < maxIdx ? g0 + 1 : maxIdx;
  const b1 = b0 < maxIdx ? b0 + 1 : maxIdx;

  const dr = fr - r0;
  const dg = fg - g0;
  const db = fb - b0;

  const s2 = size * size;
  const i000 = (b0 * s2 + g0 * size + r0) * 3;
  const i111 = (b1 * s2 + g1 * size + r1) * 3;

  let iA, iB;
  let w000, wA, wB, w111;

  if (dr >= dg) {
    if (dg >= db) {
      // Tetrahedron 1: dr >= dg >= db -> (000, 100, 110, 111)
      iA = (b0 * s2 + g0 * size + r1) * 3;
      iB = (b0 * s2 + g1 * size + r1) * 3;
      w000 = 1 - dr;
      wA = dr - dg;
      wB = dg - db;
      w111 = db;
    } else if (dr >= db) {
      // Tetrahedron 2: dr >= db > dg -> (000, 100, 101, 111)
      iA = (b0 * s2 + g0 * size + r1) * 3;
      iB = (b1 * s2 + g0 * size + r1) * 3;
      w000 = 1 - dr;
      wA = dr - db;
      wB = db - dg;
      w111 = dg;
    } else {
      // Tetrahedron 3: db > dr >= dg -> (000, 001, 101, 111)
      iA = (b1 * s2 + g0 * size + r0) * 3;
      iB = (b1 * s2 + g0 * size + r1) * 3;
      w000 = 1 - db;
      wA = db - dr;
      wB = dr - dg;
      w111 = dg;
    }
  } else {
    if (db > dg) {
      // Tetrahedron 6: db > dg > dr -> (000, 001, 011, 111)
      iA = (b1 * s2 + g0 * size + r0) * 3;
      iB = (b1 * s2 + g1 * size + r0) * 3;
      w000 = 1 - db;
      wA = db - dg;
      wB = dg - dr;
      w111 = dr;
    } else if (db > dr) {
      // Tetrahedron 5: dg >= db > dr -> (000, 010, 011, 111)
      iA = (b0 * s2 + g1 * size + r0) * 3;
      iB = (b1 * s2 + g1 * size + r0) * 3;
      w000 = 1 - dg;
      wA = dg - db;
      wB = db - dr;
      w111 = dr;
    } else {
      // Tetrahedron 4: dg > dr >= db -> (000, 010, 110, 111)
      iA = (b0 * s2 + g1 * size + r0) * 3;
      iB = (b0 * s2 + g1 * size + r1) * 3;
      w000 = 1 - dg;
      wA = dg - dr;
      wB = dr - db;
      w111 = db;
    }
  }

  out[0] = clamp01(w000 * data[i000] + wA * data[iA] + wB * data[iB] + w111 * data[i111]);
  out[1] = clamp01(w000 * data[i000 + 1] + wA * data[iA + 1] + wB * data[iB + 1] + w111 * data[i111 + 1]);
  out[2] = clamp01(w000 * data[i000 + 2] + wA * data[iA + 2] + wB * data[iB + 2] + w111 * data[i111 + 2]);
  return out;
}

/**
 * Apply a 3D LUT with tetrahedral interpolation, intensity blend [0..1],
 * and optional CVD color-blindness simulation onto an RGBA pixel buffer.
 */
export function applyLutToImageData(srcRgba, dstRgba, lut, intensity = 1, cvdMode = 'normal') {
  const len = srcRgba.length;
  const mix = clamp01(intensity);
  const invMix = 1 - mix;
  const hasCvd = Boolean(cvdMode && cvdMode !== 'normal');
  const cvdM = hasCvd ? getCvdMatrix(cvdMode) : null;
  const tmp = [0, 0, 0];

  for (let i = 0; i < len; i += 4) {
    const r0 = srcRgba[i] / 255;
    const g0 = srcRgba[i + 1] / 255;
    const b0 = srcRgba[i + 2] / 255;

    let r = r0;
    let g = g0;
    let b = b0;

    if (lut && mix > 0) {
      sampleLut3D(lut, r0, g0, b0, tmp);
      r = invMix * r0 + mix * tmp[0];
      g = invMix * g0 + mix * tmp[1];
      b = invMix * b0 + mix * tmp[2];
    }

    if (hasCvd) {
      const lr = srgbToLinear(r);
      const lg = srgbToLinear(g);
      const lb = srgbToLinear(b);
      r = linearToSrgb(clamp01(cvdM[0] * lr + cvdM[1] * lg + cvdM[2] * lb));
      g = linearToSrgb(clamp01(cvdM[3] * lr + cvdM[4] * lg + cvdM[5] * lb));
      b = linearToSrgb(clamp01(cvdM[6] * lr + cvdM[7] * lg + cvdM[8] * lb));
    }

    dstRgba[i] = clampByte(r * 255);
    dstRgba[i + 1] = clampByte(g * 255);
    dstRgba[i + 2] = clampByte(b * 255);
    dstRgba[i + 3] = srcRgba[i + 3];
  }

  return dstRgba;
}

/**
 * Compute diagnostic telemetry for the active 3D LUT (mean warp delta, black lift, white peak).
 */
export function computeLutStats(lut) {
  const { size, data } = lut;
  const denom = Math.max(1, size - 1);
  let sumDelta = 0;
  let count = 0;

  for (let b = 0; b < size; b++) {
    const bn = b / denom;
    for (let g = 0; g < size; g++) {
      const gn = g / denom;
      for (let r = 0; r < size; r++) {
        const rn = r / denom;
        const o = ((b * size + g) * size + r) * 3;
        const dr = data[o] - rn;
        const dg = data[o + 1] - gn;
        const db = data[o + 2] - bn;
        sumDelta += Math.hypot(dr, dg, db);
        count++;
      }
    }
  }

  const last = (size * size * size - 1) * 3;
  const blackLift = Math.round(((data[0] + data[1] + data[2]) / 3) * 100);
  const whitePeak = Math.round(((data[last] + data[last + 1] + data[last + 2]) / 3) * 100);

  return {
    size,
    nodes: size * size * size,
    meanShift: Number(((sumDelta / Math.max(1, count)) * 100).toFixed(1)),
    blackLift,
    whitePeak,
  };
}
