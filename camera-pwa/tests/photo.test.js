import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraMessage } from '../js/camera-app.js';
import {
  DEFAULT_CURVE,
  LOOKS,
  RATIOS,
  applyPixelLook,
  buildToneCurveLut,
  clampPan,
  computeAutoGrade,
  computeHistogram,
  frameFor,
  inscribedScale,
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
