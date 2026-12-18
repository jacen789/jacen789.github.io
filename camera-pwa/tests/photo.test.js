import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraMessage } from '../js/camera-app.js';
import {
  DEFAULT_CURVE,
  DEFAULT_GRADE,
  FRAMES,
  LOOKS,
  RATIOS,
  applyPixelLook,
  buildToneCurveLut,
  clampPan,
  cloneGrade,
  computeAutoGrade,
  computeHistogram,
  drawFramedExport,
  exportGradeAsCubeLut,
  extractDominantPalette,
  frameFor,
  inscribedScale,
  isDefaultGrade,
  processPixels,
  resolveGradeParams,
} from '../js/photo.js';
import {
  SAMPLE_EXIF,
  formatAperture,
  formatCameraTitle,
  formatExposureLine,
  formatShutter,
  parseExif,
} from '../js/exif.js';

function buildMinimalExifJpeg({ littleEndian = true } = {}) {
  const buf = new ArrayBuffer(128);
  const v = new DataView(buf);
  v.setUint16(0, 0xffd8, false); // SOI
  v.setUint16(2, 0xffe1, false); // APP1
  v.setUint16(4, 96, false);     // length
  // "Exif\0\0"
  v.setUint32(6, 0x45786966, false);
  v.setUint16(10, 0x0000, false);
  const tiff = 12;
  v.setUint16(tiff, littleEndian ? 0x4949 : 0x4d4d, false);
  v.setUint16(tiff + 2, 42, littleEndian);
  v.setUint32(tiff + 4, 8, littleEndian); // IFD0 offset
  // IFD0: 2 entries (Model "M11", ExifIFD pointer)
  const ifd0 = tiff + 8;
  v.setUint16(ifd0, 2, littleEndian);
  // Entry 1: Model (0x0110), ASCII (2), count 4 -> inline "M11\0"
  v.setUint16(ifd0 + 2, 0x0110, littleEndian);
  v.setUint16(ifd0 + 4, 2, littleEndian);
  v.setUint32(ifd0 + 6, 4, littleEndian);
  v.setUint8(ifd0 + 10, 0x4d);
  v.setUint8(ifd0 + 11, 0x31);
  v.setUint8(ifd0 + 12, 0x31);
  v.setUint8(ifd0 + 13, 0x00);
  // Entry 2: ExifIFD (0x8769), LONG (4), count 1 -> offset 38
  v.setUint16(ifd0 + 14, 0x8769, littleEndian);
  v.setUint16(ifd0 + 16, 4, littleEndian);
  v.setUint32(ifd0 + 18, 1, littleEndian);
  v.setUint32(ifd0 + 22, 38, littleEndian);
  // ExifIFD: 2 entries (ISO 400, ExposureTime 1/500)
  const exif = tiff + 38;
  v.setUint16(exif, 2, littleEndian);
  v.setUint16(exif + 2, 0x8827, littleEndian);
  v.setUint16(exif + 4, 3, littleEndian);
  v.setUint32(exif + 6, 1, littleEndian);
  v.setUint16(exif + 10, 400, littleEndian);
  v.setUint16(exif + 14, 0x829a, littleEndian);
  v.setUint16(exif + 16, 5, littleEndian);
  v.setUint32(exif + 18, 1, littleEndian);
  v.setUint32(exif + 22, 68, littleEndian); // rational at tiff+68
  v.setUint32(tiff + 68, 1, littleEndian);
  v.setUint32(tiff + 72, 500, littleEndian);
  v.setUint16(102, 0xffd9, false); // EOI
  return new Uint8Array(buf);
}

test('camera and imported photos preserve native pixels and center each crop', () => {
  assert.deepEqual(frameFor(1920, 1080, 0), { sx: 0, sy: 0, sw: 1920, sh: 1080 });
  assert.deepEqual(frameFor(1920, 1080, 1), { sx: 420, sy: 0, sw: 1080, sh: 1080 });
  assert.deepEqual(frameFor(1080, 1920, 2), { sx: 0, sy: 240, sw: 1080, sh: 1440 });
  assert.deepEqual(frameFor(1200, 1600, 3), { sx: 150, sy: 0, sw: 900, sh: 1600 });
  assert.deepEqual(frameFor(0, 0, 3), { sx: 0, sy: 0, sw: 0, sh: 0 });
  // Extended photography ratios (3:2, 5:4, XPan) and orientation swap
  assert.equal(RATIOS.length, 7);
  const swapped = frameFor(1500, 1000, 4, true);
  assert.ok(swapped.sh > swapped.sw && Math.abs(swapped.sh / swapped.sw - 1.5) < 0.01);
});

test('without canvas filters the pixel fallback preserves alpha and supports all film stocks', () => {
  const data = new Uint8ClampedArray([200, 50, 25, 90]);
  const ctx = { getImageData: () => ({ data }), putImageData: (out) => assert.equal(out.data, data) };
  assert.equal(applyPixelLook(ctx, 1, 1, 'natural'), false);
  assert.equal(data[0], 200);
  applyPixelLook(ctx, 1, 1, 'mono');
  assert.equal(data[0], data[1]);
  assert.equal(data[1], data[2]);
  applyPixelLook(ctx, 1, 1, 'brass');
  assert.ok(data[0] > data[2]);
  assert.equal(data[3], 90);

  assert.equal(LOOKS.length, 9);
  for (const look of LOOKS.slice(1)) {
    const px = new Uint8ClampedArray([140, 110, 95, 211]);
    const c = { getImageData: () => ({ data: px }), putImageData: () => {} };
    assert.equal(applyPixelLook(c, 1, 1, look.id), true, look.id);
    assert.equal(px[3], 211, `${look.id} preserves alpha`);
  }
});

test('tone curve LUT stays monotonic without overshoot and rotation scale guards all corners', () => {
  const linear = buildToneCurveLut(DEFAULT_CURVE);
  assert.equal(linear[0], 0);
  assert.equal(linear[255], 1);
  assert.ok(Math.abs(linear[128] - 128 / 255) < 0.01);

  const scurve = buildToneCurveLut([0.05, 0.12, 0.5, 0.88, 0.98]);
  for (let i = 1; i < 256; i++) {
    assert.ok(scurve[i] >= scurve[i - 1] - 1e-6, `monotonic at ${i}`);
    assert.ok(scurve[i] >= 0 && scurve[i] <= 1);
  }

  assert.equal(inscribedScale(1000, 1000, 1000, 1000, 0), 1);
  assert.ok(inscribedScale(1600, 900, 1600, 900, 10) > 1.25);
  const clamped = clampPan(1500, 1000, 1500, 1000, 8, 1, 999, -999);
  assert.equal(clamped.panX, 0);
  assert.equal(clamped.panY, 0);
});

test('histogram statistics and auto-tone brighten dark frames gently and recover highlights', () => {
  const dark = new Uint8ClampedArray(64 * 4);
  for (let i = 0; i < dark.length; i += 4) {
    dark[i] = 30; dark[i + 1] = 28; dark[i + 2] = 26; dark[i + 3] = 255;
  }
  const hDark = computeHistogram(dark, 64);
  assert.equal(hDark.total, 64);
  assert.ok(hDark.meanL < 35);
  const auto = computeAutoGrade(hDark);
  assert.ok(auto.exposure > 0.25 && auto.exposure <= 0.75);

  const bright = new Uint8ClampedArray(64 * 4);
  for (let i = 0; i < bright.length; i += 4) {
    bright[i] = 252; bright[i + 1] = 250; bright[i + 2] = 250; bright[i + 3] = 255;
  }
  const hBright = computeHistogram(bright, 64);
  assert.ok(hBright.clipHighPct > 99);
  assert.ok(computeAutoGrade(hBright).highlights < -20);
});

test('EXIF parser reads little-endian and big-endian JPEGs safely and rejects malformed input', () => {
  for (const littleEndian of [true, false]) {
    const meta = parseExif(buildMinimalExifJpeg({ littleEndian }));
    assert.ok(meta);
    assert.equal(meta.model, 'M11');
    assert.equal(meta.iso, 400);
    assert.ok(Math.abs(meta.exposureTime - 1 / 500) < 1e-6);
  }
  assert.equal(parseExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
  assert.equal(parseExif(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff])), null);
  assert.equal(formatShutter(1 / 250), '1/250s');
  assert.equal(formatShutter(2), '2s');
  assert.equal(formatAperture(2.8), 'f/2.8');
  assert.equal(formatCameraTitle(SAMPLE_EXIF), 'TRUEVIEW M35 · SAMPLE');
  assert.match(formatExposureLine(SAMPLE_EXIF), /35mm · f\/2 · 1\/250s · ISO 200/);
});

test('camera error guidance distinguishes blocked, missing and busy devices', () => {
  assert.match(cameraMessage({ name: 'NotAllowedError' }), /允许/);
  assert.match(cameraMessage({ name: 'NotFoundError' }), /没有找到/);
  assert.match(cameraMessage({ name: 'NotReadableError' }), /占用/);
});

test('shadowTint and highlightTint apply split-toning cleanly with full backward compatibility', () => {
  assert.equal(DEFAULT_GRADE.shadowTint, 0);
  assert.equal(DEFAULT_GRADE.highlightTint, 0);
  assert.equal(DEFAULT_GRADE.halation, 0);
  assert.equal(isDefaultGrade(cloneGrade({})), true);
  assert.equal(isDefaultGrade(cloneGrade({ shadowTint: -40 })), false);
  assert.equal(isDefaultGrade(cloneGrade({ highlightTint: 40 })), false);
  assert.equal(isDefaultGrade(cloneGrade({ halation: 25 })), false);

  // Backward compatibility: legacy recipe lacking new fields defaults to 0
  const legacy = cloneGrade({ exposure: 0.2, temp: 12 });
  assert.equal(legacy.shadowTint, 0);
  assert.equal(legacy.highlightTint, 0);
  assert.equal(legacy.halation, 0);

  // Negative shadowTint -> deep shadows shift toward teal-cyan (B > G > R); highlights stay neutral
  const shCool = new Uint8ClampedArray([45, 45, 45, 255, 232, 232, 232, 255]);
  processPixels(shCool, 2, 1, 'natural', cloneGrade({ shadowTint: -85 }), { skipGrain: true });
  assert.ok(shCool[2] > shCool[1] && shCool[1] > shCool[0], `expected teal-cyan shadow, got ${[shCool[0], shCool[1], shCool[2]]}`);
  assert.ok(Math.abs(shCool[4] - shCool[6]) <= 2, 'shadowTint should leave bright highlights nearly untouched');

  // Positive shadowTint -> deep shadows shift toward warm sepia-amber (R > G > B)
  const shWarm = new Uint8ClampedArray([45, 45, 45, 255]);
  processPixels(shWarm, 1, 1, 'natural', cloneGrade({ shadowTint: 85 }), { skipGrain: true });
  assert.ok(shWarm[0] > shWarm[1] && shWarm[1] > shWarm[2], `expected warm sepia shadow, got ${[shWarm[0], shWarm[1], shWarm[2]]}`);

  // Negative highlightTint -> highlights shift toward crisp silver-blue (B > G > R); shadows stay neutral
  const hiCool = new Uint8ClampedArray([35, 35, 35, 255, 215, 215, 215, 255]);
  processPixels(hiCool, 2, 1, 'natural', cloneGrade({ highlightTint: -85 }), { skipGrain: true });
  assert.ok(hiCool[6] > hiCool[5] && hiCool[5] > hiCool[4], `expected silver-blue highlight, got ${[hiCool[4], hiCool[5], hiCool[6]]}`);
  assert.ok(Math.abs(hiCool[0] - hiCool[2]) <= 2, 'highlightTint should leave deep shadows nearly untouched');

  // Positive highlightTint -> highlights shift toward golden sunlight (R > G > B)
  const hiWarm = new Uint8ClampedArray([215, 215, 215, 255]);
  processPixels(hiWarm, 1, 1, 'natural', cloneGrade({ highlightTint: 85 }), { skipGrain: true });
  assert.ok(hiWarm[0] > hiWarm[1] && hiWarm[1] > hiWarm[2], `expected golden highlight, got ${[hiWarm[0], hiWarm[1], hiWarm[2]]}`);

  // resolveGradeParams propagates split-toning & halation consistently for WebGL + CPU
  const resolved = resolveGradeParams('natural', cloneGrade({ shadowTint: -50, highlightTint: 60, halation: 75 }));
  assert.ok(resolved.splitShadow[2] > 0 && resolved.splitShadow[0] < 0);
  assert.ok(resolved.splitHighlight[0] > 0 && resolved.splitHighlight[2] < 0);
  assert.equal(resolved.halation, 0.75);
});

test('film halation creates CineStill-style red-orange bloom around bright specular highlights without muddying dark scenes', () => {
  // 17x17 dark frame with a 3x3 bright white specular light in the center
  const w = 17;
  const h = 17;
  const img = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) << 2;
      const bright = Math.abs(x - 8) <= 1 && Math.abs(y - 8) <= 1;
      img[i] = bright ? 255 : 22;
      img[i + 1] = bright ? 255 : 22;
      img[i + 2] = bright ? 255 : 22;
      img[i + 3] = 200;
    }
  }
  processPixels(img, w, h, 'natural', cloneGrade({ halation: 90 }), { skipGrain: true });

  // Adjacent dark pixel (10, 8) next to the 3x3 highlight should pick up a red-orange halo (R > G > B)
  const adj = (8 * w + 10) << 2;
  assert.ok(img[adj] > 45, `expected strong red halation bloom, got R=${img[adj]}`);
  assert.ok(img[adj] > img[adj + 1] && img[adj + 1] > img[adj + 2], `expected red-orange tint R>G>B, got ${[img[adj], img[adj + 1], img[adj + 2]]}`);
  assert.equal(img[adj + 3], 200, 'halation must preserve alpha');

  // Far corner pixel (0, 0) stays dark
  assert.ok(img[0] < 28, `expected far corner to remain dark, got R=${img[0]}`);

  // Completely dark frame with no highlights > threshold stays untouched
  const darkOnly = new Uint8ClampedArray(8 * 8 * 4);
  for (let i = 0; i < darkOnly.length; i += 4) {
    darkOnly[i] = 40; darkOnly[i + 1] = 45; darkOnly[i + 2] = 50; darkOnly[i + 3] = 255;
  }
  processPixels(darkOnly, 8, 8, 'natural', cloneGrade({ halation: 100 }), { skipGrain: true });
  assert.equal(darkOnly[0], 40);
  assert.equal(darkOnly[1], 45);
  assert.equal(darkOnly[2], 50);

  // Downsampled large-edge halation path (> 384px) executes cleanly without NaN or out-of-bounds
  const lw = 420;
  const lh = 24;
  const wide = new Uint8ClampedArray(lw * lh * 4);
  for (let y = 0; y < lh; y++) {
    for (let x = 0; x < lw; x++) {
      const i = (y * lw + x) << 2;
      const hot = Math.abs(x - 210) <= 3 && Math.abs(y - 12) <= 2;
      wide[i] = hot ? 255 : 20;
      wide[i + 1] = hot ? 255 : 20;
      wide[i + 2] = hot ? 255 : 20;
      wide[i + 3] = 255;
    }
  }
  processPixels(wide, lw, lh, 'natural', cloneGrade({ halation: 80 }), { skipGrain: true });
  const near = (12 * lw + 215) << 2;
  assert.ok(wide[near] > wide[near + 1] && wide[near + 1] > wide[near + 2]);
});

test('exportGradeAsCubeLut generates valid 17x17x17 Adobe .cube LUT with exact identity and monotonic gray ramp', () => {
  const idCube = exportGradeAsCubeLut('natural', DEFAULT_GRADE);
  const lines = idCube.trim().split('\n');
  assert.ok(lines.some((l) => l === 'TITLE "TrueView STD"'));
  assert.ok(lines.some((l) => l === 'LUT_3D_SIZE 17'));
  assert.ok(lines.some((l) => l === 'DOMAIN_MIN 0.0 0.0 0.0'));
  assert.ok(lines.some((l) => l === 'DOMAIN_MAX 1.0 1.0 1.0'));

  const entries = lines
    .filter((l) => !l.startsWith('#') && !/^[A-Z]/.test(l))
    .map((l) => l.split(' ').map(Number));
  assert.equal(entries.length, 17 * 17 * 17);

  // Verify Adobe .cube order (R fastest, G middle, B slowest) and identity accuracy
  let idx = 0;
  for (let bi = 0; bi < 17; bi++) {
    for (let gi = 0; gi < 17; gi++) {
      for (let ri = 0; ri < 17; ri++, idx++) {
        const [r, g, b] = entries[idx];
        assert.ok(r >= 0 && r <= 1 && g >= 0 && g <= 1 && b >= 0 && b <= 1);
        assert.ok(Math.abs(r - ri / 16) < 1e-5, `identity R mismatch at ${idx}`);
        assert.ok(Math.abs(g - gi / 16) < 1e-5, `identity G mismatch at ${idx}`);
        assert.ok(Math.abs(b - bi / 16) < 1e-5, `identity B mismatch at ${idx}`);
      }
    }
  }

  // Graded LUT with film stock + split toning + S-curve + halation stays monotonic along neutral diagonal
  const gradedCube = exportGradeAsCubeLut(
    LOOKS.find((l) => l.id === 'cine'),
    cloneGrade({
      exposure: 0.15,
      contrast: 12,
      shadowTint: -40,
      highlightTint: 45,
      halation: 50,
      curve: [0.02, 0.2, 0.5, 0.82, 0.99],
    }),
    { size: 9, title: 'Night "Kyoto"\nGrade' }
  );
  assert.match(gradedCube, /TITLE "Night Kyoto Grade"/);
  assert.match(gradedCube, /LUT_3D_SIZE 9/);
  const gEntries = gradedCube
    .trim()
    .split('\n')
    .filter((l) => !l.startsWith('#') && !/^[A-Z]/.test(l))
    .map((l) => l.split(' ').map(Number));
  assert.equal(gEntries.length, 9 * 9 * 9);

  let prevLuma = -1;
  for (let k = 0; k < 9; k++) {
    const diagIdx = k * 81 + k * 9 + k;
    const [r, g, b] = gEntries[diagIdx];
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    assert.ok(luma >= prevLuma - 1e-4, `diagonal luma should be monotonic at step ${k}: ${luma} < ${prevLuma}`);
    prevLuma = luma;
  }
  // Shadow diagonal (k=1) shifts cool/teal and highlight diagonal (k=7) shifts warm
  const shDiag = gEntries[1 * 81 + 1 * 9 + 1];
  const hiDiag = gEntries[7 * 81 + 7 * 9 + 7];
  assert.ok(shDiag[2] > shDiag[0], 'cine + cool shadowTint should push shadows blue/teal');
  assert.ok(hiDiag[0] > hiDiag[2], 'cine + warm highlightTint + halation should push highlights warm');
});

test('extractDominantPalette returns 5 sorted hex swatches representing photo colors and handles edge cases', () => {
  const paletteRgb = [
    [20, 34, 48],    // #142230 (deep navy)
    [45, 106, 79],   // #2d6a4f (forest pine)
    [200, 75, 49],   // #c84b31 (terracotta)
    [232, 184, 109], // #e8b86d (amber gold)
    [242, 237, 228], // #f2ede4 (paper cream)
  ];
  const w = 50;
  const h = 10;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const band = Math.min(4, Math.floor(x / 10));
      const [r, g, b] = paletteRgb[band];
      const i = (y * w + x) << 2;
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
    }
  }

  const swatches = extractDominantPalette(rgba, w, h, 5);
  assert.equal(swatches.length, 5);
  for (const hex of swatches) {
    assert.match(hex, /^#[0-9a-f]{6}$/);
  }
  // Sorted ascending by Rec.709 luminance
  const hexLuma = (hex) => {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (let i = 1; i < swatches.length; i++) {
    assert.ok(hexLuma(swatches[i]) >= hexLuma(swatches[i - 1]) - 0.5, 'swatches sorted by luminance');
  }
  // All 5 distinct bands recovered accurately
  assert.deepEqual(swatches, ['#142230', '#2d6a4f', '#c84b31', '#e8b86d', '#f2ede4']);
  // Deterministic
  assert.deepEqual(extractDominantPalette(rgba, w, h, 5), swatches);

  // Single-color image pads cleanly to 5 hex swatches; empty buffer returns []
  const solid = new Uint8ClampedArray([120, 80, 40, 255, 120, 80, 40, 255]);
  const solidPalette = extractDominantPalette(solid, 2, 1, 5);
  assert.equal(solidPalette.length, 5);
  assert.ok(solidPalette.every((h) => h === '#785028'));
  assert.deepEqual(extractDominantPalette(new Uint8ClampedArray(0), 0, 0, 5), []);
});

test('palette (色卡相纸) frame option renders 5 extracted swatches and EXIF metadata cleanly', () => {
  const paletteFrame = FRAMES.find((f) => f.id === 'palette');
  assert.deepEqual(paletteFrame, { id: 'palette', label: '色卡相纸' });

  const pw = 200;
  const ph = 150;
  const rgba = new Uint8ClampedArray(pw * ph * 4);
  const bands = [[18, 30, 42], [44, 96, 82], [190, 84, 52], [228, 178, 96], [244, 240, 232]];
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const [r, g, b] = bands[Math.min(4, Math.floor((x / pw) * 5))];
      const i = (y * pw + x) << 2;
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
    }
  }
  const photoCanvas = {
    width: pw,
    height: ph,
    getContext: () => ({ getImageData: () => ({ data: rgba }) }),
  };

  const fills = [];
  const texts = [];
  let drawnImage = false;
  const createStubCanvas = (width, height) => ({
    width,
    height,
    getContext: () => {
      let curFill = '';
      return {
        get fillStyle() { return curFill; },
        set fillStyle(v) { curFill = v; },
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: '',
        textBaseline: '',
        fillRect: () => {},
        strokeRect: () => {},
        beginPath: () => {},
        roundRect: () => {},
        rect: () => {},
        fill: () => { fills.push(curFill); },
        stroke: () => {},
        drawImage: () => { drawnImage = true; },
        fillText: (str) => { texts.push(str); },
        measureText: (str) => ({ width: str.length * 8 }),
      };
    },
  });

  const out = drawFramedExport(
    photoCanvas,
    'palette',
    { look: LOOKS[2], exif: SAMPLE_EXIF, caption: 'KYOTO DUSK', frameNo: 3 },
    createStubCanvas
  );

  assert.equal(drawnImage, true);
  assert.ok(out.width > pw && out.height > ph + 100, 'palette frame adds generous museum swatch mat');
  assert.equal(fills.length, 5, 'draws 5 extracted color swatches');
  for (const hex of fills) assert.match(hex, /^#[0-9a-f]{6}$/);
  assert.ok(texts.some((t) => t.includes('KYOTO DUSK') && t.includes('GOLD 200')), 'stamps title + film code');
  assert.ok(texts.some((t) => t.includes('35mm') && t.includes('ISO 200')), 'stamps EXIF telemetry');
  for (const hex of fills) {
    assert.ok(texts.includes(hex.toUpperCase()), `stamps uppercase hex code ${hex.toUpperCase()}`);
  }
});
