import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  srgbToLinear,
  linearToSrgb,
  rgbToHex,
  hexToRgb,
  rgbToHsl,
  hslToRgb,
  rgbToOklab,
  oklabToRgb,
  rgbToOklch,
  oklchToRgb,
  relativeLuminance,
  contrastRatio,
  suggestReadableText,
  classifyContrast,
  extractPaletteOklab,
  buildContrastMatrix,
  CVD_MODES,
  simulateCvdRgb,
  applyCvdToImageData,
  formatPaletteCss,
  formatPaletteJson,
  formatPaletteGpl,
} from '../js/color-science.js';

import {
  DEFAULT_GRADE,
  GRADE_CONTROLS,
  LUT_PRESETS,
  gradeRgbNormalized,
  buildCubeLut,
  serializeCubeLut,
  parseCubeLut,
  sampleLut3D,
  applyLutToImageData,
  computeLutStats,
} from '../js/lut.js';

import {
  STUDIO_SAMPLES,
  CARD_LAYOUTS,
  computeCardDimensions,
} from '../js/card-render.js';

import {
  STORAGE_KEY,
  createDefaultStorage,
  loadStorageState,
  saveStorageState,
  buildDownloadFilename,
  blendLutWithIdentity,
} from '../js/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

// ==================== 1. Color Science Conversions ====================

test('sRGB <-> Linear RGB <-> OKLab <-> OKLCH <-> HSL <-> HEX round-trip accuracy', () => {
  const samples = [
    { r: 0, g: 0, b: 0 },
    { r: 255, g: 255, b: 255 },
    { r: 128, g: 128, b: 128 },
    { r: 226, g: 168, b: 75 },  // Orbital Brass
    { r: 56, g: 189, b: 248 },  // Orbital Ice
    { r: 45, g: 212, b: 191 },  // Glacial Teal
    { r: 214, g: 82, b: 58 },   // Sunset Coral
    { r: 22, g: 45, b: 74 },    // Harbor Navy
  ];

  for (const s of samples) {
    // sRGB <-> Linear
    const linR = srgbToLinear(s.r / 255);
    assert.ok(Math.abs(linearToSrgb(linR) * 255 - s.r) < 1e-6);

    // HEX round-trip
    const hex = rgbToHex(s.r, s.g, s.b);
    assert.deepEqual(hexToRgb(hex), s);

    // OKLab round-trip within <= 1 RGB unit
    const lab = rgbToOklab(s.r, s.g, s.b);
    const backLab = oklabToRgb(lab.L, lab.a, lab.b);
    assert.ok(Math.abs(backLab.r - s.r) <= 1, `OKLab R mismatch for ${hex}`);
    assert.ok(Math.abs(backLab.g - s.g) <= 1, `OKLab G mismatch for ${hex}`);
    assert.ok(Math.abs(backLab.b - s.b) <= 1, `OKLab B mismatch for ${hex}`);

    // OKLCH round-trip within <= 1 RGB unit
    const lch = rgbToOklch(s.r, s.g, s.b);
    assert.ok(lch.L >= -1e-6 && lch.L <= 1.0001);
    assert.ok(lch.C >= 0);
    assert.ok(lch.h >= 0 && lch.h < 360.001);
    const backLch = oklchToRgb(lch.L, lch.C, lch.h);
    assert.ok(Math.abs(backLch.r - s.r) <= 1, `OKLCH R mismatch for ${hex}`);
    assert.ok(Math.abs(backLch.g - s.g) <= 1, `OKLCH G mismatch for ${hex}`);
    assert.ok(Math.abs(backLch.b - s.b) <= 1, `OKLCH B mismatch for ${hex}`);

    // HSL round-trip within <= 3 RGB units (integer degree/percent quantization)
    const hsl = rgbToHsl(s.r, s.g, s.b);
    const backHsl = hslToRgb(hsl.h, hsl.s, hsl.l);
    assert.ok(Math.abs(backHsl.r - s.r) <= 3, `HSL R mismatch for ${hex}`);
    assert.ok(Math.abs(backHsl.g - s.g) <= 3, `HSL G mismatch for ${hex}`);
    assert.ok(Math.abs(backHsl.b - s.b) <= 3, `HSL B mismatch for ${hex}`);
  }
});

// ==================== 2. Deterministic OKLab K-Means++ Palette Extractor ====================

test('extractPaletteOklab deterministically recovers 6 distinct colors and exact coverage shares', () => {
  const width = 100;
  const height = 100;
  const rgba = new Uint8ClampedArray(width * height * 4);

  // 6 vertical color bands with known area percentages: 30%, 24%, 18%, 13%, 9%, 6%
  const bands = [
    { endX: 30, rgb: [16, 48, 66] },    // 30% Deep Ocean Teal
    { endX: 54, rgb: [232, 168, 76] },  // 24% Golden Brass
    { endX: 72, rgb: [45, 206, 186] },  // 18% Glacial Jade
    { endX: 85, rgb: [216, 86, 56] },   // 13% Sunset Coral
    { endX: 94, rgb: [244, 236, 218] }, // 9% Horizon Ivory
    { endX: 100, rgb: [12, 16, 24] },   // 6% Obsidian Titanium
  ];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const band = bands.find((b) => x < b.endX);
      const idx = (y * width + x) * 4;
      rgba[idx] = band.rgb[0];
      rgba[idx + 1] = band.rgb[1];
      rgba[idx + 2] = band.rgb[2];
      rgba[idx + 3] = 255;
    }
  }

  const run1 = extractPaletteOklab(rgba, width, height, { count: 6, maxSamples: 10000 });
  const run2 = extractPaletteOklab(rgba, width, height, { count: 6, maxSamples: 10000 });

  assert.equal(run1.length, 6);
  // Strict determinism check
  assert.deepEqual(
    run1.map((s) => [s.hex, s.share]),
    run2.map((s) => [s.hex, s.share]),
  );

  // Coverage shares sum to 100%
  const totalShare = run1.reduce((acc, s) => acc + s.share, 0);
  assert.ok(Math.abs(totalShare - 100) <= 0.2, `Expected shares sum ~100, got ${totalShare}`);

  // All 6 band colors recovered closely in descending share order
  const expectedShares = [30, 24, 18, 13, 9, 6];
  for (let i = 0; i < 6; i++) {
    assert.ok(Math.abs(run1[i].r - bands[i].rgb[0]) <= 2, `Band ${i} R mismatch`);
    assert.ok(Math.abs(run1[i].g - bands[i].rgb[1]) <= 2, `Band ${i} G mismatch`);
    assert.ok(Math.abs(run1[i].b - bands[i].rgb[2]) <= 2, `Band ${i} B mismatch`);
    assert.ok(Math.abs(run1[i].share - expectedShares[i]) <= 1.0, `Band ${i} share mismatch`);
  }

  // Locked swatch preservation check
  const lockedInput = run1.map((s, idx) =>
    idx === 2 ? { ...s, r: 255, g: 200, b: 0, hex: '#ffc800', locked: true } : { ...s, locked: false },
  );
  const runLocked = extractPaletteOklab(rgba, width, height, {
    count: 6,
    maxSamples: 4000,
    lockedSwatches: lockedInput,
  });
  assert.equal(runLocked[2].locked, true);
  assert.equal(runLocked[2].hex, '#ffc800');
});

// ==================== 3. WCAG Contrast Matrix & CVD Vision Simulator ====================

test('WCAG 2.1 contrast ratios, grading badges, and pairwise matrix work accurately', () => {
  assert.equal(relativeLuminance(0, 0, 0), 0);
  assert.ok(Math.abs(relativeLuminance(255, 255, 255) - 1) < 1e-6);
  assert.ok(Math.abs(contrastRatio('#000000', '#ffffff') - 21) < 0.01);
  assert.ok(Math.abs(contrastRatio('#ffffff', '#ffffff') - 1) < 0.01);

  assert.equal(classifyContrast(8.2).grade, 'AAA');
  assert.equal(classifyContrast(5.1).grade, 'AA');
  assert.equal(classifyContrast(3.5).grade, 'AA+');
  assert.equal(classifyContrast(2.1).grade, 'FAIL');

  const swatches = [
    { r: 11, g: 14, b: 19, hex: '#0b0e13', luminance: relativeLuminance(11, 14, 19) },
    { r: 243, g: 241, b: 235, hex: '#f3f1eb', luminance: relativeLuminance(243, 241, 235) },
    { r: 226, g: 168, b: 75, hex: '#e2a84b', luminance: relativeLuminance(226, 168, 75) },
  ];
  const report = buildContrastMatrix(swatches);
  assert.equal(report.matrix.length, 3);
  assert.equal(report.matrix[0][0].ratio, 1);
  assert.ok(report.matrix[0][1].ratio > 16);
  assert.equal(report.matrix[0][1].passAAA, true);
  assert.ok(report.aaaCount >= 2);
  assert.ok(report.bestPairs.length >= 2);
  assert.ok(report.bestPairs[0].ratio >= report.bestPairs[1].ratio);
});

test('CVD simulation matrices preserve neutral white/gray and transform chromatic colors properly', () => {
  assert.equal(CVD_MODES.length, 5);

  for (const mode of CVD_MODES) {
    // Pure white and mid gray remain neutral under every CVD matrix
    const white = simulateCvdRgb(255, 255, 255, mode.id);
    assert.ok(Math.abs(white.r - 255) <= 1 && Math.abs(white.g - 255) <= 1 && Math.abs(white.b - 255) <= 1);

    const gray = simulateCvdRgb(128, 128, 128, mode.id);
    assert.ok(Math.abs(gray.r - gray.g) <= 1 && Math.abs(gray.g - gray.b) <= 1);
  }

  // Protanopia attenuates pure red significantly
  const protRed = simulateCvdRgb(255, 0, 0, 'protanopia');
  assert.ok(protRed.r < 140);

  // Deuteranopia shifts pure green toward warm yellow-olive (increases R channel)
  const deutGreen = simulateCvdRgb(0, 220, 0, 'deuteranopia');
  assert.ok(deutGreen.r > 150);

  // Tritanopia compresses blue-yellow distinction
  const tritBlue = simulateCvdRgb(0, 60, 255, 'tritanopia');
  assert.ok(tritBlue.b < 200);

  // Monochromacy yields exact equal RGB channels
  const mono = simulateCvdRgb(226, 168, 75, 'achromatopsia');
  assert.equal(mono.r, mono.g);
  assert.equal(mono.g, mono.b);

  // Buffer transform preserves alpha
  const src = new Uint8ClampedArray([226, 168, 75, 199, 56, 189, 248, 255]);
  const dst = new Uint8ClampedArray(src.length);
  applyCvdToImageData(src, dst, 'achromatopsia');
  assert.equal(dst[0], dst[1]);
  assert.equal(dst[1], dst[2]);
  assert.equal(dst[3], 199);
  assert.equal(dst[7], 255);
});

// ==================== 4. Genuine Adobe .cube 3D LUT Engine & Tetrahedral Interpolation ====================

test('DEFAULT_GRADE is exact identity and 6 cinematic presets & 8 grading controls are configured', () => {
  assert.equal(LUT_PRESETS.length, 6);
  assert.equal(GRADE_CONTROLS.length, 8);

  const testPts = [
    [0, 0, 0],
    [1, 1, 1],
    [0.25, 0.5, 0.75],
    [0.88, 0.42, 0.19],
  ];
  for (const [r, g, b] of testPts) {
    const [ro, go, bo] = gradeRgbNormalized(r, g, b, DEFAULT_GRADE);
    assert.ok(Math.abs(ro - r) < 1e-12);
    assert.ok(Math.abs(go - g) < 1e-12);
    assert.ok(Math.abs(bo - b) < 1e-12);
  }

  // Silver Mono with zero split yields pure neutral monochrome
  const [mr, mg, mb] = gradeRgbNormalized(0.85, 0.35, 0.15, { ...DEFAULT_GRADE, saturation: -100 });
  assert.ok(Math.abs(mr - mg) < 1e-6 && Math.abs(mg - mb) < 1e-6);
});

test('33x33x33 .cube build -> serialize -> parse round-trip matches every LUT node', () => {
  const tealOrange = LUT_PRESETS.find((p) => p.id === 'teal-orange');
  const lut = buildCubeLut(tealOrange.params, 33, 'CHROMA LAB Teal Orange');
  assert.equal(lut.size, 33);
  assert.equal(lut.data.length, 33 * 33 * 33 * 3);

  const text = serializeCubeLut(lut);
  assert.ok(text.includes('TITLE "CHROMA LAB Teal Orange"'));
  assert.ok(text.includes('LUT_3D_SIZE 33'));
  assert.ok(text.includes('DOMAIN_MIN 0.000000 0.000000 0.000000'));
  assert.ok(text.includes('DOMAIN_MAX 1.000000 1.000000 1.000000'));

  const reparsed = parseCubeLut(text);
  assert.equal(reparsed.size, 33);
  assert.equal(reparsed.title, 'CHROMA LAB Teal Orange');
  assert.equal(reparsed.data.length, lut.data.length);

  for (let i = 0; i < lut.data.length; i++) {
    assert.ok(Math.abs(reparsed.data[i] - lut.data[i]) < 1e-5, `Mismatch at float index ${i}`);
  }

  const stats = computeLutStats(reparsed);
  assert.equal(stats.nodes, 35937);
  assert.ok(stats.meanShift > 2);
});

test('parseCubeLut handles CRLF, comments, custom domain, and rejects malformed or 1D LUT files', () => {
  const miniCube = [
    '# Custom Studio LUT',
    'TITLE "Mini Warm Shift"',
    'DOMAIN_MIN 0.0 0.0 0.0',
    'DOMAIN_MAX 1.0 1.0 1.0',
    'LUT_3D_SIZE 2',
    '',
    '0.05 0.00 0.00 # black',
    '1.00 0.00 0.00',
    '0.00 1.00 0.00',
    '1.00 1.00 0.00',
    '0.00 0.00 0.90',
    '1.00 0.00 0.90',
    '0.00 1.00 0.90',
    '1.00 0.98 0.92',
  ].join('\r\n');

  const parsed = parseCubeLut(miniCube);
  assert.equal(parsed.title, 'Mini Warm Shift');
  assert.equal(parsed.size, 2);
  assert.ok(Math.abs(parsed.data[0] - 0.05) < 1e-6);

  assert.throws(() => parseCubeLut(''), /空/);
  assert.throws(() => parseCubeLut('LUT_1D_SIZE 32\n0 0 0'), /1D LUT/);
  assert.throws(() => parseCubeLut('LUT_3D_SIZE 2\n0 0 0\n1 1 1'), /数量不匹配/);
});

test('sampleLut3D tetrahedral interpolation is exact across all 6 tetrahedra for identity & affine LUTs', () => {
  // Build an affine 3D LUT: out = [0.1 + 0.7*r + 0.1*g, 0.05 + 0.1*r + 0.75*g + 0.05*b, 0.08 + 0.12*g + 0.72*b]
  const size = 9;
  const data = new Float32Array(size * size * size * 3);
  const affine = (r, g, b) => [
    0.1 + 0.7 * r + 0.1 * g,
    0.05 + 0.1 * r + 0.75 * g + 0.05 * b,
    0.08 + 0.12 * g + 0.72 * b,
  ];
  let ptr = 0;
  for (let bi = 0; bi < size; bi++) {
    const b = bi / (size - 1);
    for (let gi = 0; gi < size; gi++) {
      const g = gi / (size - 1);
      for (let ri = 0; ri < size; ri++) {
        const r = ri / (size - 1);
        const [ro, go, bo] = affine(r, g, b);
        data[ptr++] = ro;
        data[ptr++] = go;
        data[ptr++] = bo;
      }
    }
  }
  const affineLut = { title: 'Affine', size, domainMin: [0, 0, 0], domainMax: [1, 1, 1], data };

  // Test interior points hitting all 6 strict orderings of (dr, dg, db) inside cell [2/8..3/8]^3
  const cellBase = 2 / 8;
  const step = 1 / 8;
  const permutations = [
    [0.81, 0.52, 0.19], // dr > dg > db
    [0.83, 0.21, 0.57], // dr > db > dg
    [0.48, 0.17, 0.79], // db > dr > dg
    [0.53, 0.84, 0.22], // dg > dr > db
    [0.18, 0.86, 0.54], // dg > db > dr
    [0.16, 0.49, 0.82], // db > dg > dr
  ];

  for (const [dr, dg, db] of permutations) {
    const r = cellBase + dr * step;
    const g = cellBase + dg * step;
    const b = cellBase + db * step;
    const expected = affine(r, g, b);
    const actual = sampleLut3D(affineLut, r, g, b);
    assert.ok(Math.abs(actual[0] - expected[0]) < 1e-5, `Tetra R error at ${dr},${dg},${db}`);
    assert.ok(Math.abs(actual[1] - expected[1]) < 1e-5, `Tetra G error at ${dr},${dg},${db}`);
    assert.ok(Math.abs(actual[2] - expected[2]) < 1e-5, `Tetra B error at ${dr},${dg},${db}`);
  }

  // Verify applyLutToImageData intensity blending (0 -> unchanged, 1 -> full LUT)
  const src = new Uint8ClampedArray([120, 160, 200, 255]);
  const dstZero = new Uint8ClampedArray(4);
  const dstFull = new Uint8ClampedArray(4);
  applyLutToImageData(src, dstZero, affineLut, 0, 'normal');
  applyLutToImageData(src, dstFull, affineLut, 1, 'normal');
  assert.deepEqual([...dstZero], [120, 160, 200, 255]);
  assert.notDeepEqual([...dstFull], [120, 160, 200, 255]);
  assert.equal(dstFull[3], 255);
});

// ==================== 5. Palette Export Formats, Card Dimensions & App Helpers ====================

test('CSS, JSON, and GIMP .gpl palette formatters produce valid outputs', () => {
  const mockSwatches = [
    { r: 226, g: 168, b: 75, hex: '#e2a84b', hsl: { h: 37, s: 72, l: 59 }, oklch: { L: 0.76, C: 0.13, h: 74 }, oklchText: 'oklch(76.0% 0.130 74°)', luminance: 0.43, share: 55.5, name: '黄铜金' },
    { r: 16, g: 48, b: 66, hex: '#103042', hsl: { h: 202, s: 61, l: 16 }, oklch: { L: 0.30, C: 0.05, h: 228 }, oklchText: 'oklch(30.0% 0.050 228°)', luminance: 0.03, share: 44.5, name: '深海黛青' },
  ];

  const css = formatPaletteCss(mockSwatches, 'Golden Coast');
  assert.ok(css.includes(':root {'));
  assert.ok(css.includes('--chroma-1: #e2a84b;'));
  assert.ok(css.includes('--chroma-2: #103042;'));

  const jsonStr = formatPaletteJson(mockSwatches, { title: 'Golden Coast', preset: 'teal-orange' });
  const parsed = JSON.parse(jsonStr);
  assert.equal(parsed.title, 'Golden Coast');
  assert.equal(parsed.colors.length, 2);
  assert.equal(parsed.colors[0].hex, '#e2a84b');
  assert.equal(parsed.colors[0].coveragePercent, 55.5);

  const gpl = formatPaletteGpl(mockSwatches, 'Golden Coast');
  assert.ok(gpl.startsWith('GIMP Palette\nName: Golden Coast\nColumns: 2\n'));
  assert.ok(gpl.includes('226 168  75\t黄铜金 (#E2A84B)'));
  assert.ok(gpl.includes(' 16  48  66\t深海黛青 (#103042)'));
});

test('Studio samples, 4 card layouts, localStorage persistence, and blendLutWithIdentity work properly', () => {
  assert.equal(STUDIO_SAMPLES.length, 3);
  assert.equal(CARD_LAYOUTS.length, 4);

  for (const layout of CARD_LAYOUTS) {
    const dims = computeCardDimensions(layout.id, 1280, 800, 1600);
    assert.ok(dims.width >= 1000 && dims.width <= 1600, `Unexpected width for ${layout.id}`);
    assert.ok(dims.height >= 600 && dims.height <= 2200, `Unexpected height for ${layout.id}`);
  }

  assert.equal(STORAGE_KEY, 'chroma_lab_v1');
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  const defaults = loadStorageState(mockStorage);
  assert.deepEqual(defaults, createDefaultStorage());

  saveStorageState({ exportsCount: 4, savedLutsCount: 2, lastPreset: 'classic-chrome' }, mockStorage);
  const loaded = loadStorageState(mockStorage);
  assert.deepEqual(loaded, { exportsCount: 4, savedLutsCount: 2, lastPreset: 'classic-chrome' });

  assert.equal(buildDownloadFilename('Golden Coast', '33x33x33', 'cube'), 'chroma-lab-golden-coast-33x33x33.cube');

  const shifted = buildCubeLut({ ...DEFAULT_GRADE, fade: 30 }, 5, 'Fade');
  const blendedZero = blendLutWithIdentity(shifted, 0);
  assert.ok(Math.abs(blendedZero.data[0]) < 1e-6);
});

// ==================== 6. Static Hygiene, Modern Web Guidance & Repo Compliance ====================

test('chroma-lab assets pass zero innerHTML="", SW precache, and Modern Web Guidance checks', () => {
  const expectedFiles = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'css/chroma-lab.css',
    'icons/icon.svg',
    'js/color-science.js',
    'js/lut.js',
    'js/card-render.js',
    'js/app.js',
  ];

  assert.ok(fs.existsSync(path.join(APP_ROOT, 'cover.webp')), 'cover.webp must be preserved');

  for (const rel of expectedFiles) {
    const abs = path.join(APP_ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing file: ${rel}`);
    const content = fs.readFileSync(abs, 'utf8');
    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=\s*(['"])\1/.test(content), false, `${rel} must not use .innerHTML = ""`);
    }
  }

  // index.html compliance
  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'));
  assert.ok(html.includes('closedby="any"'));
  assert.ok(html.includes('src="./js/app.js?v=1"'));
  assert.equal(/maximum-scale\s*=\s*1|user-scalable\s*=\s*no/i.test(html), false, 'Viewport must not block zoom');
  assert.equal(/(?:href|src)=["']\/(?!\/)/.test(html), false, 'index.html must not use root-absolute paths');

  // CSS Modern Web Guidance checks
  const css = fs.readFileSync(path.join(APP_ROOT, 'css/chroma-lab.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark;'));
  assert.ok(css.includes('contrast-color(var(--swatch-bg))'));
  assert.ok(css.includes('@supports (color: color(from red xyz x y z))'));
  assert.ok(css.includes('forced-color-adjust: none;'));
  assert.ok(css.includes('@supports not (opacity: progress(1, 0, 100))'));
  assert.ok(css.includes('::-webkit-slider-thumb'));
  assert.ok(css.includes('::-moz-range-thumb'));
  assert.ok(css.includes('dialog:modal'));
  assert.ok(css.includes('dialog::backdrop'));
  assert.ok(css.includes('overscroll-behavior: contain;'));

  // app.js dialog fallback & browser guard checks
  const appJs = fs.readFileSync(path.join(APP_ROOT, 'js/app.js'), 'utf8');
  assert.ok(appJs.includes("if (!('closedBy' in HTMLDialogElement.prototype))"));
  assert.ok(appJs.includes("if (typeof window !== 'undefined' && typeof document !== 'undefined')"));
  assert.ok(appJs.includes("navigator.serviceWorker.register('./sw.js')"));

  // Service Worker checks
  const swSrc = fs.readFileSync(path.join(APP_ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_PREFIX = 'chroma-lab-';"));
  assert.equal(/\bcaches\.match\s*\(/.test(swSrc), false, 'sw.js must not use unscoped caches.match()');
  for (const precached of [
    "'./'",
    "'./index.html'",
    "'./manifest.webmanifest'",
    "'./cover.webp'",
    "'./icons/icon.svg'",
    "'./css/chroma-lab.css'",
    "'./js/color-science.js'",
    "'./js/lut.js'",
    "'./js/card-render.js'",
    "'./js/app.js'",
  ]) {
    assert.ok(swSrc.includes(precached), `sw.js must precache ${precached}`);
  }

  // Manifest checks
  const manifest = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.icons[0].src, './icons/icon.svg');
});

test('text contrast correction keeps accessible colors and meets AA on light and dark surfaces', () => {
  assert.equal(suggestReadableText('#fff', '#000').toLowerCase(), '#ffffff');
  assert.equal(suggestReadableText('bad color', '#fff'), null);
  for (const surface of ['#fff', '#000', '#777', '#2172ba']) {
    const corrected = suggestReadableText(surface, surface);
    assert.ok(contrastRatio(corrected, surface) >= 4.5);
  }
});

test('AAA correction respects the maximum contrast of the background', () => {
  for (const bg of ['#fff', '#000']) {
    assert.ok(contrastRatio(suggestReadableText('#aaa', bg, 7), bg) >= 7);
  }
  assert.equal(suggestReadableText('#aaa', '#777', 7), null);
});
