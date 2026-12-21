import { clamp, lerp } from '../../../shared/app-kit.js';
import { roundedRectPath } from '../../../shared/canvas-path.js';
import { formatCameraTitle, formatExifDate, formatExposureLine } from './exif.js';

const IDENTITY_MAT = Object.freeze([
  1, 0, 0,
  0, 1, 0,
  0, 0, 1,
]);

export const CURVE_X = Object.freeze([0, 0.25, 0.5, 0.75, 1]);

export const DEFAULT_CURVE = Object.freeze([0, 0.25, 0.5, 0.75, 1]);

export const DEFAULT_GRADE = Object.freeze({
  exposure: 0,      // -2.0 .. +2.0 EV
  contrast: 0,      // -100 .. +100
  highlights: 0,    // -100 .. +100
  shadows: 0,       // -100 .. +100
  fade: 0,          // 0 .. 100
  temp: 0,          // -100 .. +100
  tint: 0,          // -100 .. +100
  vibrance: 0,      // -100 .. +100
  saturation: 0,    // -100 .. +100
  shadowTint: 0,    // -100 .. +100 (-teal/cyan, +sepia/amber)
  highlightTint: 0, // -100 .. +100 (-silver/blue, +golden sunlight)
  grain: 0,         // 0 .. 100
  vignette: 0,      // 0 .. 100
  clarity: 0,       // 0 .. 100
  halation: 0,      // 0 .. 100 (CineStill-style red-orange highlight bloom)
  strength: 100,    // 0 .. 100 (film stock intensity)
  curve: DEFAULT_CURVE,
});

/**
 * Curated film simulations.
 * Indices 0–2 ('natural', 'mono', 'brass') preserve the original TrueView contract.
 */
export const LOOKS = Object.freeze([
  Object.freeze({
    id: 'natural',
    label: '原彩',
    code: 'STD',
    note: '忠实还原现场色彩与阶调',
    filter: 'none',
    swatch: ['#9aa6b2', '#d7dde3'],
    matrix: IDENTITY_MAT,
  }),
  Object.freeze({
    id: 'mono',
    label: '黑白',
    code: 'MONO',
    note: '干净利落的经典全色黑白',
    filter: 'grayscale(1) contrast(1.2) brightness(1.02)',
    swatch: ['#1f2226', '#e6e6e4'],
    mono: true,
    luma: [0.2126, 0.7152, 0.0722],
    contrast: 22,
    exposure: 0.05,
    highlights: -6,
    shadows: -4,
    matrix: IDENTITY_MAT,
  }),
  Object.freeze({
    id: 'brass',
    label: '暖金',
    code: 'GOLD 200',
    note: '日光午后的琥珀暖调',
    filter: 'sepia(0.24) contrast(1.08) saturate(1.1) brightness(1.02)',
    swatch: ['#8c5e2a', '#f2c77b'],
    exposure: 0.06,
    contrast: 10,
    temp: 24,
    saturation: 8,
    highlights: -8,
    shadows: 6,
    splitShadow: [0.02, 0.01, -0.02],
    splitHighlight: [0.05, 0.03, -0.03],
    matrix: [
      1.04, 0.04, -0.02,
      0.01, 1.00, -0.01,
      -0.02, -0.02, 0.90,
    ],
  }),
  Object.freeze({
    id: 'classic',
    label: '经典负片',
    code: 'NC 400',
    note: '胶片负片质感，青绿暗部与温润高光',
    filter: 'contrast(1.14) saturate(0.92) sepia(0.08)',
    swatch: ['#2d4d4b', '#d99a6c'],
    contrast: 18,
    highlights: -18,
    shadows: -8,
    fade: 10,
    temp: 6,
    vibrance: 8,
    saturation: -10,
    splitShadow: [-0.035, 0.02, 0.025],
    splitHighlight: [0.05, 0.018, -0.025],
    matrix: [
      1.06, -0.03, 0.00,
      -0.02, 0.97, 0.03,
      -0.03, 0.04, 0.92,
    ],
  }),
  Object.freeze({
    id: 'chrome',
    label: '正片铬黄',
    code: 'CC 100',
    note: '纪实杂志风，克制饱和与硬朗暗调',
    filter: 'contrast(1.12) saturate(0.78)',
    swatch: ['#364c59', '#c9a978'],
    contrast: 16,
    highlights: -14,
    shadows: -12,
    temp: -4,
    saturation: -22,
    vibrance: 10,
    splitShadow: [-0.015, 0.01, 0.03],
    splitHighlight: [0.02, 0.01, -0.015],
    matrix: [
      1.02, 0.00, -0.02,
      -0.01, 0.96, 0.02,
      0.00, 0.05, 0.94,
    ],
  }),
  Object.freeze({
    id: 'portra',
    label: '日光人像',
    code: 'P 400',
    note: '柔和高光滚落与奶油肤色过渡',
    filter: 'contrast(0.96) saturate(1.04) sepia(0.08) brightness(1.03)',
    swatch: ['#8a735e', '#f2d3b3'],
    exposure: 0.14,
    contrast: -6,
    highlights: -26,
    shadows: 24,
    fade: 12,
    temp: 14,
    tint: 6,
    vibrance: 12,
    saturation: -6,
    splitShadow: [0.015, 0.01, 0.02],
    splitHighlight: [0.035, 0.02, 0.00],
    matrix: [
      1.02, 0.03, -0.01,
      0.01, 1.00, -0.01,
      0.00, 0.02, 0.94,
    ],
  }),
  Object.freeze({
    id: 'cine',
    label: '夜色电影',
    code: '800T',
    note: '灯光型冷青阴影与琥珀街灯高光',
    filter: 'contrast(1.12) saturate(1.06) hue-rotate(-6deg)',
    swatch: ['#154a5c', '#e69c53'],
    contrast: 16,
    highlights: -10,
    shadows: 10,
    fade: 8,
    temp: -22,
    tint: -4,
    vibrance: 14,
    grain: 12,
    splitShadow: [-0.045, 0.025, 0.06],
    splitHighlight: [0.07, 0.025, -0.04],
    matrix: [
      1.03, -0.04, 0.02,
      -0.01, 1.01, 0.02,
      -0.02, 0.06, 1.04,
    ],
  }),
  Object.freeze({
    id: 'acros',
    label: '银盐精研',
    code: 'ACROS',
    note: '红滤镜倾向，深邃天空与细腻微粒',
    filter: 'grayscale(1) contrast(1.32) brightness(0.99)',
    swatch: ['#121417', '#cfcbc2'],
    mono: true,
    luma: [0.36, 0.56, 0.08],
    contrast: 32,
    highlights: -12,
    shadows: -16,
    fade: 6,
    grain: 16,
    splitShadow: [-0.008, 0.00, 0.012],
    splitHighlight: [0.015, 0.01, 0.00],
    matrix: IDENTITY_MAT,
  }),
  Object.freeze({
    id: 'velvia',
    label: '鲜明反转',
    code: 'RVP 50',
    note: '风光反转片，饱满明快与扎实反差',
    filter: 'contrast(1.18) saturate(1.28)',
    swatch: ['#1f6b52', '#e08b3e'],
    contrast: 22,
    highlights: -10,
    shadows: -10,
    vibrance: 24,
    saturation: 18,
    splitShadow: [-0.015, 0.00, 0.025],
    splitHighlight: [0.025, 0.01, -0.01],
    matrix: [
      1.08, -0.04, -0.02,
      -0.02, 1.05, -0.02,
      -0.02, 0.00, 1.06,
    ],
  }),
]);

export const LOOK_MAP = Object.freeze(Object.fromEntries(LOOKS.map((l) => [l.id, l])));

/**
 * Aspect ratios (indices 0–3 preserve the original TrueView contract).
 */
export const RATIOS = Object.freeze([null, 1, 4 / 3, 16 / 9, 3 / 2, 5 / 4, 65 / 24]);

export const RATIO_LABELS = Object.freeze({
  landscape: ['原图', '1:1', '4:3', '16:9', '3:2', '5:4', 'XPAN'],
  portrait: ['原图', '1:1', '3:4', '9:16', '2:3', '4:5', '24:65'],
});

export const GRIDS = Object.freeze([
  Object.freeze({ id: 'off', label: '网格' }),
  Object.freeze({ id: 'thirds', label: '三分法' }),
  Object.freeze({ id: 'cross', label: '十字' }),
  Object.freeze({ id: 'golden', label: '黄金分割' }),
  Object.freeze({ id: 'spiral', label: '黄金螺旋' }),
  Object.freeze({ id: 'diagonal', label: '对角线' }),
  Object.freeze({ id: 'cinema', label: '2.39 安全框' }),
]);

export const FRAMES = Object.freeze([
  Object.freeze({ id: 'none', label: '无边框' }),
  Object.freeze({ id: 'gallery', label: '白边画廊' }),
  Object.freeze({ id: 'leica', label: '铭牌相纸' }),
  Object.freeze({ id: 'darkroom', label: '暗房黑框' }),
  Object.freeze({ id: 'film', label: '底片齿孔' }),
  Object.freeze({ id: 'palette', label: '色卡相纸' }),
]);

export const EXPORT_FORMATS = Object.freeze([
  Object.freeze({ id: 'jpeg', mime: 'image/jpeg', ext: 'jpg', label: 'JPEG' }),
  Object.freeze({ id: 'webp', mime: 'image/webp', ext: 'webp', label: 'WebP' }),
  Object.freeze({ id: 'png', mime: 'image/png', ext: 'png', label: 'PNG' }),
]);

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clampByte = (v) => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

export function cloneGrade(grade = DEFAULT_GRADE) {
  const g = { ...DEFAULT_GRADE, ...grade };
  const curve = Array.isArray(grade?.curve) && grade.curve.length === 5
    ? grade.curve.map((v, i) => clamp01(Number.isFinite(Number(v)) ? Number(v) : DEFAULT_CURVE[i]))
    : [...DEFAULT_CURVE];
  g.curve = curve;
  g.exposure = clamp(Number(g.exposure) || 0, -2, 2);
  g.contrast = clamp(Number(g.contrast) || 0, -100, 100);
  g.highlights = clamp(Number(g.highlights) || 0, -100, 100);
  g.shadows = clamp(Number(g.shadows) || 0, -100, 100);
  g.fade = clamp(Number(g.fade) || 0, 0, 100);
  g.temp = clamp(Number(g.temp) || 0, -100, 100);
  g.tint = clamp(Number(g.tint) || 0, -100, 100);
  g.vibrance = clamp(Number(g.vibrance) || 0, -100, 100);
  g.saturation = clamp(Number(g.saturation) || 0, -100, 100);
  g.shadowTint = clamp(Number(g.shadowTint) || 0, -100, 100);
  g.highlightTint = clamp(Number(g.highlightTint) || 0, -100, 100);
  g.grain = clamp(Number(g.grain) || 0, 0, 100);
  g.vignette = clamp(Number(g.vignette) || 0, 0, 100);
  g.clarity = clamp(Number(g.clarity) || 0, 0, 100);
  g.halation = clamp(Number(g.halation) || 0, 0, 100);
  g.strength = clamp(Number.isFinite(Number(g.strength)) ? Number(g.strength) : 100, 0, 100);
  return g;
}

export function isDefaultGrade(grade) {
  if (!grade) return true;
  for (const key of [
    'exposure', 'contrast', 'highlights', 'shadows', 'fade',
    'temp', 'tint', 'vibrance', 'saturation',
    'shadowTint', 'highlightTint', 'grain', 'vignette', 'clarity', 'halation',
  ]) {
    if (Math.abs(grade[key] || 0) > 1e-4) return false;
  }
  if (Array.isArray(grade.curve) && grade.curve.length === 5) {
    for (let i = 0; i < 5; i++) {
      if (Math.abs(grade.curve[i] - DEFAULT_CURVE[i]) > 0.002) return false;
    }
  }
  return true;
}

export function isNeutralLookAndGrade(lookId, grade) {
  const effectiveStrength = grade && Number.isFinite(grade.strength) ? grade.strength : 100;
  return (lookId === 'natural' || effectiveStrength <= 0.1) && isDefaultGrade(grade);
}

/**
 * Compute centered crop for a given ratio index, auto-matching source orientation
 * unless `flipOrientation` is true.
 */
export function frameFor(width, height, ratioIndex, flipOrientation = false) {
  const ratio = RATIOS[ratioIndex];
  if (!ratio) return computeCoverCrop(width, height, width, height);
  const landscape = flipOrientation ? width < height : width >= height;
  return computeCoverCrop(width, height, landscape ? ratio : 1, landscape ? 1 : ratio);
}

/**
 * Compute source crop rectangle matching CSS `object-fit: cover` viewport aspect ratio
 * so exported photos match screen framing and composition guides 1:1.
 */
export function computeCoverCrop(videoWidth, videoHeight, viewWidth, viewHeight) {
  if (!videoWidth || !videoHeight) return { sx: 0, sy: 0, sw: 0, sh: 0 };
  if (!viewWidth || !viewHeight) {
    return { sx: 0, sy: 0, sw: videoWidth, sh: videoHeight };
  }
  const srcRatio = videoWidth / videoHeight;
  const viewRatio = viewWidth / viewHeight;
  if (Math.abs(srcRatio - viewRatio) < 1e-3) {
    return { sx: 0, sy: 0, sw: videoWidth, sh: videoHeight };
  }
  if (srcRatio > viewRatio) {
    const sw = Math.max(1, Math.round(videoHeight * viewRatio));
    const sx = Math.max(0, Math.round((videoWidth - sw) * 0.5));
    return { sx, sy: 0, sw, sh: videoHeight };
  }
  const sh = Math.max(1, Math.round(videoWidth / viewRatio));
  const sy = Math.max(0, Math.round((videoHeight - sh) * 0.5));
  return { sx: 0, sy, sw: videoWidth, sh };
}

/**
 * Minimum uniform scale required so an output box of (boxW x boxH) fits cleanly
 * inside a (srcW x srcH) frame rotated by `angleDeg` without exposed corners.
 */
export function inscribedScale(srcW, srcH, boxW, boxH, angleDeg = 0) {
  if (!srcW || !srcH || !boxW || !boxH) return 1;
  const rad = Math.abs(angleDeg) * (Math.PI / 180);
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const needW = boxW * c + boxH * s;
  const needH = boxW * s + boxH * c;
  return Math.max(needW / srcW, needH / srcH, 1e-3);
}

/**
 * Clamp normalized pan offsets (in rotated-source pixels) so all 4 corners of the
 * output viewport remain strictly inside the source image.
 */
export function clampPan(srcW, srcH, boxW, boxH, angleDeg, zoom, panX, panY) {
  const baseScale = inscribedScale(srcW, srcH, boxW, boxH, angleDeg);
  const totalScale = baseScale / Math.max(1, zoom || 1);
  // Half extents of output box projected back into source axes
  const rad = Math.abs(angleDeg) * (Math.PI / 180);
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const projW = (boxW * c + boxH * s) * totalScale;
  const projH = (boxW * s + boxH * c) * totalScale;
  const maxX = Math.max(0, (srcW - projW) * 0.5);
  const maxY = Math.max(0, (srcH - projH) * 0.5);
  return {
    panX: clamp(panX || 0, -maxX, maxX) || 0,
    panY: clamp(panY || 0, -maxY, maxY) || 0,
    maxX,
    maxY,
    totalScale,
  };
}

/**
 * Monotone Fritsch-Carlson cubic Hermite spline -> 256-entry normalized LUT [0..1].
 * Prevents overshoot/ringing on aggressive tone curves.
 */
export function buildToneCurveLut(ys = DEFAULT_CURVE) {
  const lut = new Float32Array(256);
  const n = 5;
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) y[i] = clamp01(ys?.[i] ?? DEFAULT_CURVE[i]);
  const h = 0.25;
  const d = new Float64Array(n - 1);
  for (let i = 0; i < n - 1; i++) d[i] = (y[i + 1] - y[i]) / h;
  const m = new Float64Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) * 0.5;
  }
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-8) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const sq = a * a + b * b;
      if (sq > 9) {
        const t = 3 / Math.sqrt(sq);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
  }
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    const seg = Math.min(n - 2, Math.floor(x / h));
    const t = (x - seg * h) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    lut[i] = clamp01(h00 * y[seg] + h10 * h * m[seg] + h01 * y[seg + 1] + h11 * h * m[seg + 1]);
  }
  return lut;
}

/**
 * Resolve combined uniforms shared identically by CPU `processPixels`,
 * `.cube` 3D LUT export, and WebGL preview.
 */
export function resolveGradeParams(lookId = 'natural', rawGrade = DEFAULT_GRADE) {
  const id = typeof lookId === 'string' ? lookId : lookId?.id || 'natural';
  const look = LOOK_MAP[id] || LOOKS[0];
  const g = rawGrade || DEFAULT_GRADE;
  const s = clamp01((Number.isFinite(g.strength) ? g.strength : 100) / 100);

  const matrix = new Float32Array(9);
  for (let i = 0; i < 9; i++) {
    matrix[i] = lerp(IDENTITY_MAT[i], look.matrix ? look.matrix[i] : IDENTITY_MAT[i], s);
  }

  const shadowTint = clamp((g.shadowTint || 0) + (look.shadowTint || 0) * s, -100, 100) / 100;
  const highlightTint = clamp((g.highlightTint || 0) + (look.highlightTint || 0) * s, -100, 100) / 100;
  const halation = clamp((g.halation || 0) + (look.halation || 0) * s, 0, 100) / 100;

  // User split-toning shifts:
  // shadowTint: negative -> cinematic teal-cyan, positive -> warm sepia-amber
  const userShadowRgb = shadowTint === 0
    ? [0, 0, 0]
    : shadowTint > 0
      ? [shadowTint * 0.105, shadowTint * 0.025, -shadowTint * 0.085]
      : [shadowTint * 0.095, -shadowTint * 0.045, -shadowTint * 0.105];

  // highlightTint: negative -> crisp silver-blue, positive -> golden sunlight
  const userHighlightRgb = highlightTint === 0
    ? [0, 0, 0]
    : highlightTint > 0
      ? [highlightTint * 0.10, highlightTint * 0.04, -highlightTint * 0.095]
      : [highlightTint * 0.075, -highlightTint * 0.008, -highlightTint * 0.095];

  const splitShadow = [
    (look.splitShadow ? look.splitShadow[0] * s : 0) + userShadowRgb[0],
    (look.splitShadow ? look.splitShadow[1] * s : 0) + userShadowRgb[1],
    (look.splitShadow ? look.splitShadow[2] * s : 0) + userShadowRgb[2],
  ];
  const splitHighlight = [
    (look.splitHighlight ? look.splitHighlight[0] * s : 0) + userHighlightRgb[0],
    (look.splitHighlight ? look.splitHighlight[1] * s : 0) + userHighlightRgb[1],
    (look.splitHighlight ? look.splitHighlight[2] * s : 0) + userHighlightRgb[2],
  ];

  const exposure = (g.exposure || 0) + (look.exposure || 0) * s;
  const contrast = clamp((g.contrast || 0) + (look.contrast || 0) * s, -100, 120);
  const highlights = clamp((g.highlights || 0) + (look.highlights || 0) * s, -100, 100);
  const shadows = clamp((g.shadows || 0) + (look.shadows || 0) * s, -100, 100);
  const fade = clamp((g.fade || 0) + (look.fade || 0) * s, 0, 100);
  const temp = clamp((g.temp || 0) + (look.temp || 0) * s, -120, 120);
  const tint = clamp((g.tint || 0) + (look.tint || 0) * s, -100, 100);
  const vibrance = clamp((g.vibrance || 0) + (look.vibrance || 0) * s, -100, 100);
  const saturation = clamp((g.saturation || 0) + (look.saturation || 0) * s, -100, 120);
  const grain = clamp((g.grain || 0) + (look.grain || 0) * s, 0, 100);
  const vignette = clamp(g.vignette || 0, 0, 100);
  const clarity = clamp(g.clarity || 0, 0, 100);
  const monoMix = look.mono ? s : 0;
  const luma = look.luma || [0.2126, 0.7152, 0.0722];

  const tempNorm = temp / 100;
  const tintNorm = tint / 100;
  const wbR = 1 + tempNorm * 0.16 + tintNorm * 0.05;
  const wbG = 1 - tintNorm * 0.08 + tempNorm * 0.02;
  const wbB = 1 - tempNorm * 0.18 + tintNorm * 0.05;

  // Build composite 1D tone LUT (user curve + fade matte lift)
  const curveLut = buildToneCurveLut(g.curve);
  const fadeLift = (fade / 100) * 0.14;
  if (fadeLift > 0) {
    for (let i = 0; i < 256; i++) {
      curveLut[i] = fadeLift + curveLut[i] * (1 - fadeLift * 1.15);
    }
  }

  return {
    look,
    strength: s,
    exposureMult: Math.pow(2, exposure),
    contrastFactor: 1 + contrast / 100,
    highlights: highlights / 100,
    shadows: shadows / 100,
    fadeLift,
    temp: tempNorm,
    tint: tintNorm,
    wbR,
    wbG,
    wbB,
    vibrance: vibrance / 100,
    saturation: 1 + saturation / 100,
    shadowTint,
    highlightTint,
    grain: grain / 100,
    vignette: vignette / 100,
    clarity: clarity / 100,
    halation,
    monoMix,
    luma,
    matrix,
    splitShadow,
    splitHighlight,
    curveLut,
  };
}

function sampleLut(lut, x) {
  const f = clamp01(x) * 255;
  const i = f | 0;
  const frac = f - i;
  return i >= 255 ? lut[255] : lut[i] + (lut[i + 1] - lut[i]) * frac;
}

/**
 * Deterministic fast hash for tactile organic film grain (matches GLSL preview).
 */
function grainHash(x, y) {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295 - 0.5;
}

function highlightEnergy(r, g, b, exposureMult, wbR, wbG, wbB) {
  const er = clamp01(r * exposureMult * wbR);
  const eg = clamp01(g * exposureMult * wbG);
  const eb = clamp01(b * exposureMult * wbB);
  const lum = 0.2126 * er + 0.7152 * eg + 0.0722 * eb;
  if (lum <= 0.72) return 0;
  const t = (lum - 0.72) / 0.28;
  return t * t;
}

function boxBlur1D(src, dst, len, stride, offset, radius) {
  const win = radius * 2 + 1;
  const invWin = 1 / win;
  let sum = 0;
  for (let k = -radius; k <= radius; k++) {
    const idx = k < 0 ? 0 : k >= len ? len - 1 : k;
    sum += src[offset + idx * stride];
  }
  dst[offset] = sum > 0 ? sum * invWin : 0;
  for (let i = 1; i < len; i++) {
    const addIdx = i + radius >= len ? len - 1 : i + radius;
    const subIdx = i - radius - 1 < 0 ? 0 : i - radius - 1;
    sum += src[offset + addIdx * stride] - src[offset + subIdx * stride];
    dst[offset + i * stride] = sum > 0 ? sum * invWin : 0;
  }
}

function blurSeparable(field, tmp, w, h, radius) {
  for (let y = 0; y < h; y++) {
    boxBlur1D(field, tmp, w, 1, y * w, radius);
  }
  for (let x = 0; x < w; x++) {
    boxBlur1D(tmp, field, h, w, x, radius);
  }
}

/**
 * Build a smooth dual-radius specular bloom field for CineStill-style optical halation.
 */
function computeHalationField(data, width, height, exposureMult, wbR, wbG, wbB) {
  const maxDim = Math.max(width, height);
  const scale = maxDim > 384 ? 384 / maxDim : 1;
  const bw = Math.max(1, Math.round(width * scale));
  const bh = Math.max(1, Math.round(height * scale));
  const field = new Float32Array(bw * bh);

  if (bw === width && bh === height) {
    for (let i = 0, p = 0; i < field.length; i++, p += 4) {
      field[i] = highlightEnergy(data[p] / 255, data[p + 1] / 255, data[p + 2] / 255, exposureMult, wbR, wbG, wbB);
    }
  } else {
    const sums = new Float32Array(bw * bh);
    const maxes = new Float32Array(bw * bh);
    const counts = new Uint32Array(bw * bh);
    for (let y = 0; y < height; y++) {
      const by = Math.min(bh - 1, Math.floor((y * bh) / height));
      const rowOff = by * bw;
      for (let x = 0; x < width; x++) {
        const bx = Math.min(bw - 1, Math.floor((x * bw) / width));
        const p = (y * width + x) << 2;
        const e = highlightEnergy(data[p] / 255, data[p + 1] / 255, data[p + 2] / 255, exposureMult, wbR, wbG, wbB);
        const bi = rowOff + bx;
        sums[bi] += e;
        if (e > maxes[bi]) maxes[bi] = e;
        counts[bi]++;
      }
    }
    for (let i = 0; i < field.length; i++) {
      const avg = counts[i] ? sums[i] / counts[i] : 0;
      field[i] = avg * 0.65 + maxes[i] * 0.35;
    }
  }

  if (bw * bh > 1) {
    const tmp = new Float32Array(bw * bh);
    const radOuter = clamp(Math.round(Math.min(bw, bh) * 0.022), 2, 18);
    const radInner = Math.max(1, Math.round(radOuter * 0.45));
    blurSeparable(field, tmp, bw, bh, radInner);
    const inner = field.slice();
    blurSeparable(field, tmp, bw, bh, radOuter);
    for (let i = 0; i < field.length; i++) {
      field[i] = clamp01(inner[i] * 0.55 + field[i] * 0.75);
    }
  }

  return { field, bw, bh };
}

function sampleHalationField(halo, x, y, width, height) {
  const { field, bw, bh } = halo;
  if (bw === width && bh === height) return field[y * bw + x];
  const fx = clamp(((x + 0.5) * bw) / width - 0.5, 0, bw - 1);
  const fy = clamp(((y + 0.5) * bh) / height - 0.5, 0, bh - 1);
  const x0 = fx | 0;
  const y0 = fy | 0;
  const x1 = Math.min(bw - 1, x0 + 1);
  const y1 = Math.min(bh - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const r0 = field[y0 * bw + x0] * (1 - tx) + field[y0 * bw + x1] * tx;
  const r1 = field[y1 * bw + x0] * (1 - tx) + field[y1 * bw + x1] * tx;
  return r0 * (1 - ty) + r1 * ty;
}

function applyHalationColor(r, g, b, bloom, halation, out) {
  const haloAmt = bloom * halation * 0.85;
  out[0] = clamp01(r + (1 - r * 0.45) * haloAmt);
  out[1] = clamp01(g + (1 - g * 0.55) * haloAmt * 0.28);
  out[2] = clamp01(b + (1 - b * 0.65) * haloAmt * 0.05);
}

/**
 * Shared pointwise color-grading math (steps 1-8) used identically by
 * CPU `processPixels` and `.cube` 3D LUT generation.
 */
function evaluatePointGrade(r, g, b, p, out) {
  const {
    exposureMult, wbR, wbG, wbB, contrastFactor, highlights, shadows,
    vibrance, saturation, monoMix, luma, matrix, splitShadow, splitHighlight, curveLut,
  } = p;

  // 1. Exposure + White Balance
  r = clamp01(r * exposureMult * wbR);
  g = clamp01(g * exposureMult * wbG);
  b = clamp01(b * exposureMult * wbB);

  // 2. Highlights & shadows luminance-masked recovery
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const shadowMask = (1 - lum) * (1 - lum);
  const hiMask = lum * lum;
  const lift = shadows * 0.34 * shadowMask * (1 - lum * 0.4) + highlights * 0.34 * hiMask * (0.4 + lum * 0.6);
  if (lift !== 0) {
    r = clamp01(r + lift);
    g = clamp01(g + lift);
    b = clamp01(b + lift);
  }

  // 3. Contrast around perceptual pivot (0.48)
  r = clamp01((r - 0.48) * contrastFactor + 0.48);
  g = clamp01((g - 0.48) * contrastFactor + 0.48);
  b = clamp01((b - 0.48) * contrastFactor + 0.48);

  // 4. Film 3x3 color matrix
  const mr = clamp01(r * matrix[0] + g * matrix[1] + b * matrix[2]);
  const mg = clamp01(r * matrix[3] + g * matrix[4] + b * matrix[5]);
  const mb = clamp01(r * matrix[6] + g * matrix[7] + b * matrix[8]);
  r = mr; g = mg; b = mb;

  // 5. Vibrance (protects already saturated tones) + Saturation
  const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (vibrance !== 0) {
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const satNow = mx > 0.001 ? (mx - mn) / mx : 0;
    const vibFactor = 1 + vibrance * 0.55 * (1 - satNow);
    r = gray + (r - gray) * vibFactor;
    g = gray + (g - gray) * vibFactor;
    b = gray + (b - gray) * vibFactor;
  }
  if (saturation !== 1) {
    r = gray + (r - gray) * saturation;
    g = gray + (g - gray) * saturation;
    b = gray + (b - gray) * saturation;
  }

  // 6. Monochrome film stock blend (using filter-weighted luminance)
  if (monoMix > 0) {
    const mLum = clamp01(r * luma[0] + g * luma[1] + b * luma[2]);
    r += (mLum - r) * monoMix;
    g += (mLum - g) * monoMix;
    b += (mLum - b) * monoMix;
  }

  // 7. Split toning (film look + shadowTint & highlightTint)
  const lum2 = clamp01(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const sm = (1 - lum2) * (1 - lum2);
  const hm = lum2 * lum2;
  r = clamp01(r + splitShadow[0] * sm + splitHighlight[0] * hm);
  g = clamp01(g + splitShadow[1] * sm + splitHighlight[1] * hm);
  b = clamp01(b + splitShadow[2] * sm + splitHighlight[2] * hm);

  // 8. Tone curve + matte fade LUT
  out[0] = sampleLut(curveLut, r);
  out[1] = sampleLut(curveLut, g);
  out[2] = sampleLut(curveLut, b);
  out[3] = lum2;
}

/**
 * Exact CPU pixel grading pipeline operating in-place on RGBA Uint8ClampedArray.
 * Preserves alpha channel strictly.
 */
export function processPixels(data, width, height, lookId = 'natural', grade = DEFAULT_GRADE, { skipGrain = false } = {}) {
  const p = resolveGradeParams(lookId, grade);
  const {
    exposureMult, wbR, wbG, wbB, grain, vignette, clarity, halation,
  } = p;

  const invW = width > 1 ? 1 / (width - 1) : 0;
  const invH = height > 1 ? 1 / (height - 1) : 0;
  const useGrain = !skipGrain && grain > 0.005;
  const grainAmp = grain * 0.13;
  const useVig = vignette > 0.005;
  const useClarity = clarity > 0.01 && width >= 3 && height >= 3;
  const useHalation = halation > 0.005;

  // Lightweight 3x3 cross luminance cache for crisp micro-contrast/sharpen
  let blurLuma = null;
  if (useClarity) {
    blurLuma = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(height - 1, y + 1);
      for (let x = 0; x < width; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(width - 1, x + 1);
        const lumAt = (px, py) => {
          const idx = (py * width + px) << 2;
          return (0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2]) / 255;
        };
        blurLuma[y * width + x] = (
          lumAt(x, y) * 4 + lumAt(xm, y) + lumAt(xp, y) + lumAt(x, ym) + lumAt(x, yp)
        ) * 0.125;
      }
    }
  }

  const halo = useHalation ? computeHalationField(data, width, height, exposureMult, wbR, wbG, wbB) : null;
  const graded = new Float64Array(4);

  let idx = 0;
  for (let y = 0; y < height; y++) {
    const ny = y * invH * 2 - 1;
    const ny2 = ny * ny;
    for (let x = 0; x < width; x++, idx += 4) {
      let r = data[idx] / 255;
      let g = data[idx + 1] / 255;
      let b = data[idx + 2] / 255;

      // Subtle micro-contrast sharpening on original luma
      if (blurLuma) {
        const lum0 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const delta = (lum0 - blurLuma[y * width + x]) * clarity * 0.95;
        r += delta;
        g += delta;
        b += delta;
      }

      evaluatePointGrade(r, g, b, p, graded);
      r = graded[0];
      g = graded[1];
      b = graded[2];
      const lum2 = graded[3];

      // 8.5. CineStill-style warm red-orange optical halation bloom
      if (halo) {
        const bloom = sampleHalationField(halo, x, y, width, height);
        if (bloom > 1e-4) {
          applyHalationColor(r, g, b, bloom, halation, graded);
          r = graded[0];
          g = graded[1];
          b = graded[2];
        }
      }

      // 9. Optical radial vignette
      if (useVig) {
        const nx = x * invW * 2 - 1;
        const d2 = nx * nx + ny2;
        const vig = 1 - clamp01((d2 - 0.32) * 0.62) * vignette * 0.72;
        r *= vig;
        g *= vig;
        b *= vig;
      }

      // 10. Midtone-weighted organic film grain
      if (useGrain) {
        const midWeight = 0.35 + 0.65 * (1 - Math.abs(lum2 * 2 - 1));
        const n = grainHash(x, y) * grainAmp * midWeight;
        r += n;
        g += n;
        b += n;
      }

      data[idx] = clampByte(r * 255);
      data[idx + 1] = clampByte(g * 255);
      data[idx + 2] = clampByte(b * 255);
    }
  }
  return true;
}

/**
 * Backward-compatible canvas pixel look fallback.
 */
export function applyPixelLook(ctx, width, height, lookId, grade = DEFAULT_GRADE) {
  if (isNeutralLookAndGrade(lookId, grade)) return false;
  if (typeof ctx?.getImageData !== 'function' || typeof ctx?.putImageData !== 'function') {
    return false;
  }
  const imgData = ctx.getImageData(0, 0, width, height);
  processPixels(imgData.data, width, height, lookId, grade, {
    // Keep deterministic 1x1 test lookups clean
    skipGrain: width * height <= 4,
  });
  ctx.putImageData(imgData, 0, 0);
  return true;
}

/**
 * Serialize the current film simulation + grading pipeline as a standard Adobe `.cube` 3D LUT.
 * Evaluates a size×size×size RGB lattice (default 17×17×17 = 4,913 entries) in Adobe spec order
 * (R fastest, G middle, B slowest) for Lightroom, DaVinci Resolve, Premiere, and Final Cut.
 */
export function exportGradeAsCubeLut(look = 'natural', grade = DEFAULT_GRADE, { size = 17, title } = {}) {
  const p = resolveGradeParams(look, grade);
  const n = clamp(Math.round(Number(size) || 17), 2, 65);
  const rawTitle = typeof title === 'string' && title.trim()
    ? title.trim()
    : `TrueView ${p.look.code || p.look.id}`;
  const safeTitle = rawTitle.replace(/["\r\n]+/g, ' ').replace(/\s+/g, ' ').trim() || 'TrueView LUT';

  const lines = [
    '# Generated by TrueView Darkroom',
    `TITLE "${safeTitle}"`,
    `LUT_3D_SIZE ${n}`,
    'DOMAIN_MIN 0.0 0.0 0.0',
    'DOMAIN_MAX 1.0 1.0 1.0',
  ];

  const inv = 1 / (n - 1);
  const out = new Float64Array(4);
  const useHalation = p.halation > 0.005;

  for (let bi = 0; bi < n; bi++) {
    const b = bi * inv;
    for (let gi = 0; gi < n; gi++) {
      const g = gi * inv;
      for (let ri = 0; ri < n; ri++) {
        const r = ri * inv;
        evaluatePointGrade(r, g, b, p, out);
        if (useHalation) {
          const bloom = highlightEnergy(r, g, b, p.exposureMult, p.wbR, p.wbG, p.wbB);
          if (bloom > 1e-4) {
            applyHalationColor(out[0], out[1], out[2], bloom, p.halation, out);
          }
        }
        lines.push(`${out[0].toFixed(6)} ${out[1].toFixed(6)} ${out[2].toFixed(6)}`);
      }
    }
  }
  return lines.join('\n') + '\n';
}

/**
 * Compute 64-bin RGB + Luminance histogram and clipping statistics from RGBA pixels.
 */
export function computeHistogram(data, bins = 64) {
  const luma = new Uint32Array(bins);
  const r = new Uint32Array(bins);
  const g = new Uint32Array(bins);
  const b = new Uint32Array(bins);
  const scale = (bins - 1) / 255;
  let total = 0;
  let clipLow = 0;
  let clipHigh = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumL = 0;

  for (let i = 0; i < data.length; i += 4) {
    const rv = data[i];
    const gv = data[i + 1];
    const bv = data[i + 2];
    const lv = 0.2126 * rv + 0.7152 * gv + 0.0722 * bv;
    r[Math.round(rv * scale)]++;
    g[Math.round(gv * scale)]++;
    b[Math.round(bv * scale)]++;
    luma[Math.round(lv * scale)]++;
    if (lv <= 6) clipLow++;
    else if (lv >= 247) clipHigh++;
    sumR += rv;
    sumG += gv;
    sumB += bv;
    sumL += lv;
    total++;
  }

  const maxBin = Math.max(1, ...luma.slice(1, bins - 1), ...luma);
  return {
    bins,
    luma,
    r,
    g,
    b,
    maxBin,
    total: Math.max(1, total),
    clipLowPct: total ? (clipLow / total) * 100 : 0,
    clipHighPct: total ? (clipHigh / total) * 100 : 0,
    meanR: total ? sumR / total : 128,
    meanG: total ? sumG / total : 128,
    meanB: total ? sumB / total : 128,
    meanL: total ? sumL / total : 128,
  };
}

/**
 * Derive a balanced, tasteful one-tap Auto Tone starting point from a histogram.
 */
export function computeAutoGrade(hist, currentStrength = 100) {
  if (!hist || !hist.total) return cloneGrade({ strength: currentStrength });
  const percentile = (p) => {
    const target = hist.total * p;
    let acc = 0;
    for (let i = 0; i < hist.bins; i++) {
      acc += hist.luma[i];
      if (acc >= target) return i / (hist.bins - 1);
    }
    return 1;
  };
  const p02 = percentile(0.02);
  const p50 = percentile(0.5);
  const p98 = percentile(0.98);
  const span = Math.max(0.18, p98 - p02);

  // Nudge median gently toward balanced 0.46 without wiping out moody scenes
  const exposure = clamp((0.46 - p50) * 1.15, -0.75, 0.75);
  const contrast = clamp((0.78 - span) * 48, -12, 26);
  const highlights = p98 > 0.88 ? clamp(-(p98 - 0.86) * 210, -34, 0) : 0;
  const shadows = p02 < 0.10 ? clamp((0.12 - p02) * 190, 0, 32) : 0;

  // Subtle gray-world color cast relaxation (30% strength so golden hour keeps warmth)
  const avg = (hist.meanR + hist.meanG + hist.meanB) / 3 || 1;
  const temp = clamp(((hist.meanB - hist.meanR) / avg) * 28, -16, 16);
  const tint = clamp(((hist.meanG - avg) / avg) * 28, -12, 12);

  return cloneGrade({
    exposure: Math.round(exposure * 20) / 20,
    contrast: Math.round(contrast),
    highlights: Math.round(highlights),
    shadows: Math.round(shadows),
    temp: Math.round(temp),
    tint: Math.round(tint),
    vibrance: 10,
    clarity: 8,
    strength: currentStrength,
  });
}

function rgbToHex(r, g, b) {
  const hex = (v) => clampByte(v).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function perceptualDistSq(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const rMean = (r1 + r2) * 0.5;
  return (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
}

/**
 * Extract `count` (default 5) representative hex color swatches from RGBA pixels
 * using deterministic perceptual k-means++ clustering, sorted by luminance & chroma.
 */
export function extractDominantPalette(rgba, width, height, count = 5) {
  const k = clamp(Math.round(Number(count) || 5), 1, 12);
  if (!rgba || !rgba.length || width <= 0 || height <= 0) return [];

  const totalPx = Math.min(width * height, Math.floor(rgba.length / 4));
  if (totalPx <= 0) return [];

  const step = Math.max(1, Math.floor(Math.sqrt(totalPx / 4096)));
  const collectBuckets = (ignoreAlpha) => {
    const map = new Map();
    for (let y = 0; y < height; y += step) {
      const row = y * width;
      for (let x = 0; x < width; x += step) {
        const i = (row + x) << 2;
        if (i + 3 >= rgba.length) continue;
        if (!ignoreAlpha && rgba[i + 3] < 128) continue;
        const r = rgba[i];
        const g = rgba[i + 1];
        const b = rgba[i + 2];
        const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        let entry = map.get(key);
        if (!entry) {
          entry = { sr: 0, sg: 0, sb: 0, w: 0 };
          map.set(key, entry);
        }
        entry.sr += r;
        entry.sg += g;
        entry.sb += b;
        entry.w += 1;
      }
    }
    return [...map.values()].map((e) => {
      const r = e.sr / e.w;
      const g = e.sg / e.w;
      const b = e.sb / e.w;
      const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
      return { r, g, b, w: e.w, chroma };
    });
  };

  let buckets = collectBuckets(false);
  if (!buckets.length) buckets = collectBuckets(true);
  if (!buckets.length) return [];

  buckets.sort((a, b) => (b.w - a.w) || (a.r - b.r) || (a.g - b.g) || (a.b - b.b));

  const centroids = [{ r: buckets[0].r, g: buckets[0].g, b: buckets[0].b }];
  const used = new Set([0]);

  while (centroids.length < k && centroids.length < buckets.length) {
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < buckets.length; i++) {
      if (used.has(i)) continue;
      const bk = buckets[i];
      let minD2 = Infinity;
      for (const c of centroids) {
        const d2 = perceptualDistSq(bk.r, bk.g, bk.b, c.r, c.g, c.b);
        if (d2 < minD2) minD2 = d2;
      }
      const score = minD2 * Math.pow(bk.w, 0.35) * (1 + 0.4 * bk.chroma);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    used.add(bestIdx);
    centroids.push({ r: buckets[bestIdx].r, g: buckets[bestIdx].g, b: buckets[bestIdx].b });
  }

  const cCount = centroids.length;
  const sumR = new Float64Array(cCount);
  const sumG = new Float64Array(cCount);
  const sumB = new Float64Array(cCount);
  const sumW = new Float64Array(cCount);

  for (let iter = 0; iter < 8; iter++) {
    sumR.fill(0);
    sumG.fill(0);
    sumB.fill(0);
    sumW.fill(0);
    for (let i = 0; i < buckets.length; i++) {
      const bk = buckets[i];
      let best = 0;
      let bestD2 = Infinity;
      for (let j = 0; j < cCount; j++) {
        const c = centroids[j];
        const d2 = perceptualDistSq(bk.r, bk.g, bk.b, c.r, c.g, c.b);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = j;
        }
      }
      sumR[best] += bk.r * bk.w;
      sumG[best] += bk.g * bk.w;
      sumB[best] += bk.b * bk.w;
      sumW[best] += bk.w;
    }
    let moved = 0;
    for (let j = 0; j < cCount; j++) {
      if (sumW[j] > 0) {
        const nr = sumR[j] / sumW[j];
        const ng = sumG[j] / sumW[j];
        const nb = sumB[j] / sumW[j];
        moved += Math.abs(nr - centroids[j].r) + Math.abs(ng - centroids[j].g) + Math.abs(nb - centroids[j].b);
        centroids[j].r = nr;
        centroids[j].g = ng;
        centroids[j].b = nb;
      }
    }
    if (moved < 0.25) break;
  }

  while (centroids.length < k) {
    const src = centroids[centroids.length % cCount];
    centroids.push({ r: src.r, g: src.g, b: src.b });
  }

  centroids.sort((a, b) => {
    const la = 0.2126 * a.r + 0.7152 * a.g + 0.0722 * a.b;
    const lb = 0.2126 * b.r + 0.7152 * b.g + 0.0722 * b.b;
    if (Math.abs(la - lb) > 0.5) return la - lb;
    const ca = Math.max(a.r, a.g, a.b) - Math.min(a.r, a.g, a.b);
    const cb = Math.max(b.r, b.g, b.b) - Math.min(b.r, b.g, b.b);
    return ca - cb;
  });

  return centroids.map((c) => rgbToHex(c.r, c.g, c.b));
}

export function drawFramedExport(
  photoCanvas,
  frameId,
  { look, exif, caption, frameNo = 1, palette } = {},
  createCanvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
) {
  if (!frameId || frameId === 'none') return photoCanvas;
  const pw = photoCanvas.width;
  const ph = photoCanvas.height;
  const unit = Math.max(36, Math.round(Math.min(pw, ph) * 0.048));
  const title = (caption?.trim()) || formatCameraTitle(exif);
  const exposureLine = formatExposureLine(exif);
  const dateLine = formatExifDate(exif?.dateTime) || new Date().toISOString().slice(0, 10).replace(/-/g, '.');
  const filmTag = look?.code ? `${look.code}` : 'STD';

  let padTop = unit;
  let padSide = unit;
  let padBottom = unit;
  let bg = '#f7f5f0';
  let ink = '#141518';
  let muted = '#676b73';
  let accent = '#b88224';

  if (frameId === 'gallery') {
    padTop = Math.round(unit * 1.15);
    padSide = Math.round(unit * 1.15);
    padBottom = Math.round(unit * 1.55);
  } else if (frameId === 'leica') {
    padTop = Math.round(unit * 0.9);
    padSide = Math.round(unit * 0.9);
    padBottom = Math.max(76, Math.round(unit * 2.55));
    accent = '#c0392b';
  } else if (frameId === 'darkroom') {
    padTop = Math.round(unit * 1.05);
    padSide = Math.round(unit * 1.05);
    padBottom = Math.max(72, Math.round(unit * 2.35));
    bg = '#0c0d10';
    ink = '#f3efe6';
    muted = '#979ca6';
    accent = '#e6b86a';
  } else if (frameId === 'film') {
    padTop = Math.max(48, Math.round(unit * 1.55));
    padSide = Math.round(unit * 0.72);
    padBottom = Math.max(48, Math.round(unit * 1.55));
    bg = '#0a0b0d';
    ink = '#e6b35c';
    muted = '#b98f4a';
    accent = '#e6b35c';
  } else if (frameId === 'palette') {
    padTop = Math.round(unit * 1.05);
    padSide = Math.round(unit * 1.05);
    padBottom = Math.max(112, Math.round(unit * 3.45));
    bg = '#f6f3ec';
    ink = '#17191e';
    muted = '#6c707a';
    accent = '#b88224';
  }

  const out = createCanvas(pw + padSide * 2, ph + padTop + padBottom);
  const ctx = out.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, out.width, out.height);

  if (frameId === 'film') {
    // 35mm sprocket perforations
    const holeW = Math.round(padTop * 0.42);
    const holeH = Math.round(padTop * 0.56);
    const pitch = Math.round(holeW * 2.25);
    const radius = Math.max(2, Math.round(holeW * 0.22));
    ctx.fillStyle = '#1b1d22';
    const drawHole = (x, y) => {
      roundedRectPath(ctx, x, y, holeW, holeH, radius);
      ctx.fill();
    };
    const topY = Math.round((padTop - holeH) * 0.38);
    const botY = out.height - topY - holeH;
    for (let x = Math.round(pitch * 0.35); x < out.width - holeW; x += pitch) {
      drawHole(x, topY);
      drawHole(x, botY);
    }
    const fontSize = Math.max(11, Math.round(padTop * 0.22));
    ctx.font = `700 ${fontSize}px ui-monospace, "SF Mono", monospace`;
    ctx.fillStyle = ink;
    ctx.textBaseline = 'middle';
    const stampTop = `TRUEVIEW  ${filmTag}  SAFETY FILM`;
    ctx.textAlign = 'left';
    ctx.fillText(stampTop, padSide, padTop - fontSize * 0.65);
    ctx.textAlign = 'right';
    ctx.fillText(`${String(frameNo).padStart(2, '0')}A  ▸`, out.width - padSide, padTop - fontSize * 0.65);
    ctx.textAlign = 'left';
    ctx.fillStyle = muted;
    ctx.fillText(exposureLine || dateLine, padSide, ph + padTop + fontSize * 0.65);
    ctx.textAlign = 'right';
    ctx.fillText(title.toUpperCase(), out.width - padSide, ph + padTop + fontSize * 0.65);
  }

  // Subtle hairline mat border around the print
  ctx.drawImage(photoCanvas, padSide, padTop);
  ctx.strokeStyle = frameId === 'darkroom' ? 'rgba(230, 184, 106, 0.28)' : 'rgba(15, 18, 22, 0.12)';
  ctx.lineWidth = Math.max(1, Math.round(Math.min(pw, ph) / 900));
  ctx.strokeRect(padSide + 0.5, padTop + 0.5, pw - 1, ph - 1);

  if (frameId === 'leica' || frameId === 'darkroom') {
    const midY = padTop + ph + padBottom * 0.5;
    const titleSize = Math.max(14, Math.round(padBottom * 0.25));
    const subSize = Math.max(11, Math.round(padBottom * 0.175));
    ctx.textBaseline = 'middle';

    // Left: camera/title + lens
    ctx.textAlign = 'left';
    ctx.fillStyle = ink;
    ctx.font = frameId === 'darkroom'
      ? `600 ${titleSize}px "Songti SC", "Noto Serif CJK SC", Georgia, serif`
      : `700 ${titleSize}px system-ui, "PingFang SC", sans-serif`;
    const subLeft = exif?.lens || (look?.label ? `${look.label} · ${filmTag}` : 'TRUEVIEW');
    ctx.fillText(title, padSide, midY - subSize * 0.58);
    ctx.fillStyle = muted;
    ctx.font = `500 ${subSize}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(subLeft, padSide, midY + subSize * 0.72);

    // Right: exposure telemetry + date, separated by refined accent bar
    const rightTop = exposureLine || `${look?.label || '原彩'} · ${filmTag}`;
    const rightBot = `${dateLine}${exposureLine ? ` · ${filmTag}` : ''}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = ink;
    ctx.font = `600 ${Math.round(titleSize * 0.86)}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(rightTop, out.width - padSide, midY - subSize * 0.58);
    ctx.fillStyle = muted;
    ctx.font = `500 ${subSize}px ui-monospace, "SF Mono", monospace`;
    ctx.fillText(rightBot, out.width - padSide, midY + subSize * 0.72);

    // Tiny signature mark dot / rule
    if (frameId === 'leica') {
      const rightW = Math.max(ctx.measureText(rightBot).width, rightTop.length * titleSize * 0.54);
      const barX = Math.max(padSide + title.length * titleSize * 0.8 + 20, out.width - padSide - rightW - 22);
      if (barX < out.width - padSide - 40) {
        ctx.fillStyle = accent;
        ctx.fillRect(barX, midY - titleSize * 0.65, Math.max(2, Math.round(titleSize * 0.14)), titleSize * 1.3);
      }
    }
  } else if (frameId === 'palette') {
    let swatches = Array.isArray(palette) && palette.length ? palette.slice(0, 5) : [];
    if (!swatches.length) {
      try {
        const srcCtx = photoCanvas.getContext?.('2d', { willReadFrequently: true }) || photoCanvas.getContext?.('2d');
        const imgData = srcCtx?.getImageData?.(0, 0, pw, ph);
        if (imgData?.data) {
          swatches = extractDominantPalette(imgData.data, pw, ph, 5);
        }
      } catch {
        // use neutral fallback palette below
      }
    }
    if (!swatches.length) {
      swatches = ['#1a1e26', '#46505e', '#8b7e6b', '#c9a978', '#ebe5d8'];
    }

    const y0 = padTop + ph;
    const count = swatches.length;
    const gap = Math.max(6, Math.round(unit * 0.24));
    const chipW = Math.max(14, (pw - gap * (count - 1)) / count);
    const swatchY = y0 + Math.round(padBottom * 0.15);
    const swatchH = Math.max(18, Math.round(padBottom * 0.27));
    const chipRadius = Math.max(2, Math.round(swatchH * 0.14));
    const hexY = swatchY + swatchH + Math.round(padBottom * 0.125);
    const hexSize = Math.max(8, Math.min(Math.round(padBottom * 0.105), Math.floor(chipW / 5.5)));

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.font = `600 ${hexSize}px ui-monospace, "SF Mono", monospace`;

    for (let i = 0; i < count; i++) {
      const hex = swatches[i];
      const cx = padSide + i * (chipW + gap);
      ctx.fillStyle = hex;
      roundedRectPath(ctx, cx, swatchY, chipW, swatchH, chipRadius);
      ctx.fill();
      ctx.strokeStyle = 'rgba(20, 22, 26, 0.14)';
      ctx.lineWidth = Math.max(1, Math.round(Math.min(pw, ph) / 1000));
      ctx.stroke();

      ctx.fillStyle = muted;
      ctx.fillText(hex.toUpperCase(), cx + chipW * 0.5, hexY);
    }

    // Subtle archival hairline divider
    const ruleY = y0 + Math.round(padBottom * 0.67);
    ctx.fillStyle = 'rgba(20, 22, 26, 0.11)';
    ctx.fillRect(padSide, ruleY, pw, Math.max(1, Math.round(padBottom / 120)));

    // Camera & EXIF metadata line
    const metaY = y0 + Math.round(padBottom * 0.84);
    const titleSize = Math.max(11, Math.round(padBottom * 0.145));
    const subSize = Math.max(10, Math.round(padBottom * 0.115));

    ctx.textAlign = 'left';
    ctx.fillStyle = ink;
    ctx.font = `700 ${titleSize}px system-ui, "PingFang SC", sans-serif`;
    ctx.fillText(`${title} · ${filmTag}`, padSide, metaY);

    ctx.textAlign = 'right';
    ctx.fillStyle = muted;
    ctx.font = `500 ${subSize}px ui-monospace, "SF Mono", monospace`;
    const rightLabel = exposureLine ? `${exposureLine} · ${dateLine}` : `${look?.label || '原彩'} · ${dateLine}`;
    ctx.fillText(rightLabel, out.width - padSide, metaY);
  }

  return out;
}

/**
 * Render source into a target canvas applying 90° rotation, straighten, mirror,
 * flipY, pan/zoom, and exact pixel color grading.
 */
export function renderGradedCanvas(source, crop, mirrored, lookOrId, options = {}) {
  const {
    grade = DEFAULT_GRADE,
    flipY = false,
    rotate90 = 0,
    straightenDeg = 0,
    zoom = 1,
    panX = 0,
    panY = 0,
    maxEdge = 0,
    createCanvas = (w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    },
  } = options;

  const { sw, sh } = crop;
  const lookId = typeof lookOrId === 'string' ? lookOrId : lookOrId?.id || 'natural';
  const rawW = source.naturalWidth || source.videoWidth || source.width || sw;
  const rawH = source.naturalHeight || source.videoHeight || source.height || sh;
  const turns = ((Math.round(rotate90 / 90) % 4) + 4) % 4;
  const effSrcW = turns % 2 ? rawH : rawW;
  const effSrcH = turns % 2 ? rawW : rawH;

  let outW = sw;
  let outH = sh;
  if (maxEdge > 0 && Math.max(outW, outH) > maxEdge) {
    const k = maxEdge / Math.max(outW, outH);
    outW = Math.max(1, Math.round(outW * k));
    outH = Math.max(1, Math.round(outH * k));
  }

  const canvas = createCanvas(outW, outH);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#090b0f';
  ctx.fillRect(0, 0, outW, outH);

  const fit = clampPan(effSrcW, effSrcH, sw, sh, straightenDeg, zoom, panX, panY);
  const drawScale = (outW / sw) / fit.totalScale;

  ctx.save();
  ctx.translate(outW * 0.5, outH * 0.5);
  ctx.scale(mirrored ? -1 : 1, flipY ? -1 : 1);
  if (straightenDeg) ctx.rotate((straightenDeg * Math.PI) / 180);
  ctx.scale(drawScale, drawScale);
  ctx.translate(-fit.panX, -fit.panY);
  if (turns) ctx.rotate((turns * Math.PI) / 2);
  ctx.drawImage(source, -rawW * 0.5, -rawH * 0.5, rawW, rawH);
  ctx.restore();

  if (!isNeutralLookAndGrade(lookId, grade)) {
    const imgData = ctx.getImageData(0, 0, outW, outH);
    processPixels(imgData.data, outW, outH, lookId, grade);
    ctx.putImageData(imgData, 0, 0);
  }
  return canvas;
}

export function encodePhoto(source, crop, mirrored, look, options = {}) {
  const createCanvas = options.createCanvas || ((w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });
  const lookObj = typeof look === 'string' ? LOOK_MAP[look] || LOOKS[0] : look || LOOKS[0];
  const photoCanvas = renderGradedCanvas(source, crop, mirrored, lookObj, { ...options, createCanvas });
  const frameId = options.frameId || 'none';
  const finalCanvas = drawFramedExport(
    photoCanvas,
    frameId,
    {
      look: lookObj,
      exif: options.exif,
      caption: options.caption,
      frameNo: options.frameNo || 1,
    },
    createCanvas
  );

  const format = EXPORT_FORMATS.find((f) => f.id === options.format) || EXPORT_FORMATS[0];
  const quality = format.id === 'png' ? undefined : clamp(options.quality ?? 0.94, 0.5, 1);

  const canvasToBlob = (canvas) => new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b || null), format.mime, quality);
  });

  const needsSeparateBase = Boolean(options.withBase && finalCanvas !== photoCanvas);
  const basePromise = needsSeparateBase ? canvasToBlob(photoCanvas) : Promise.resolve(null);
  if (!needsSeparateBase && finalCanvas !== photoCanvas) photoCanvas.width = 0;

  return Promise.all([canvasToBlob(finalCanvas), basePromise]).then(([blob, baseBlob]) => {
    const width = finalCanvas.width;
    const height = finalCanvas.height;
    finalCanvas.width = 0;
    if (needsSeparateBase) photoCanvas.width = 0;
    if (!blob) throw new Error('无法编码照片');
    if (options.withMeta) {
      return { blob, baseBlob: baseBlob || blob, width, height, format };
    }
    return blob;
  });
}

export function reframePhoto(source, look, options = {}) {
  const createCanvas = options.createCanvas || ((w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  });
  const rawW = source?.naturalWidth || source?.videoWidth || source?.width || 0;
  const rawH = source?.naturalHeight || source?.videoHeight || source?.height || 0;
  if (!rawW || !rawH) return Promise.reject(new Error('无效的照片来源'));

  const lookObj = typeof look === 'string' ? LOOK_MAP[look] || LOOKS[0] : look || LOOKS[0];
  const photoCanvas = createCanvas(rawW, rawH);
  const ctx = photoCanvas.getContext('2d');
  ctx.drawImage(source, 0, 0, rawW, rawH);

  const finalCanvas = drawFramedExport(
    photoCanvas,
    options.frameId || 'none',
    {
      look: lookObj,
      exif: options.exif,
      caption: options.caption,
      frameNo: options.frameNo || 1,
    },
    createCanvas
  );
  if (finalCanvas !== photoCanvas) photoCanvas.width = 0;

  const format = EXPORT_FORMATS.find((f) => f.id === options.format) || EXPORT_FORMATS[0];
  const quality = format.id === 'png' ? undefined : clamp(options.quality ?? 0.94, 0.5, 1);

  return new Promise((resolve, reject) => {
    finalCanvas.toBlob((blob) => {
      const width = finalCanvas.width;
      const height = finalCanvas.height;
      finalCanvas.width = 0;
      if (blob) {
        if (options.withMeta) resolve({ blob, width, height, format });
        else resolve(blob);
      } else {
        reject(new Error('无法编码照片'));
      }
    }, format.mime, quality);
  });
}
