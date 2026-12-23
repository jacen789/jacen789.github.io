import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseJpegExif,
  formatExifSummary,
  formatBytes,
  buildExifApp1Segment,
  injectExifIntoJpeg,
} from '../js/exif.js';
import {
  computeOutputLayout,
  computeSavings,
  computeWatermarkPlacement,
  computeHistogramBins,
  buildExportFilename,
} from '../js/processor.js';
import {
  crc32,
  createZip,
  sanitizeZipEntryName,
  buildBatchZipFilename,
} from '../js/zip.js';
import { PREFS_STORAGE_KEY, loadPrefs, savePrefs, buildSettingsSignature } from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

/**
 * Hand-crafted standalone JPEG + APP1 EXIF synthesizer (independent from buildExifApp1Segment)
 * to verify little-endian ("II") and big-endian ("MM") binary parsing without circular logic.
 */
function craftRawJpegWithExif({ littleEndian, includeGps }) {
  const buf = new ArrayBuffer(1024);
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const encoder = new TextEncoder();

  // SOI 0xFFD8 + APP1 0xFFE1
  view.setUint16(0, 0xffd8, false);
  view.setUint16(2, 0xffe1, false);
  // Placeholder segment length at offset 4..5
  bytes.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6); // "Exif\0\0"

  const tiff = 12;
  view.setUint16(tiff, littleEndian ? 0x4949 : 0x4d4d, false);
  view.setUint16(tiff + 2, 0x002a, littleEndian);
  view.setUint32(tiff + 4, 8, littleEndian); // IFD0 offset = 8

  let heap = 400; // TIFF-relative heap cursor for strings & rationals
  const writeAscii = (str) => {
    const raw = encoder.encode(`${str}\0`);
    const pos = heap;
    bytes.set(raw, tiff + pos);
    heap += raw.length + (raw.length % 2);
    return { pos, count: raw.length };
  };
  const writeRationals = (pairs) => {
    const pos = heap;
    pairs.forEach(([n, d], idx) => {
      view.setUint32(tiff + pos + idx * 8, n, littleEndian);
      view.setUint32(tiff + pos + idx * 8 + 4, d, littleEndian);
    });
    heap += pairs.length * 8;
    return pos;
  };
  const writeEntry = (off, tag, type, count, valOrOffset, inlineAscii = null) => {
    view.setUint16(off, tag, littleEndian);
    view.setUint16(off + 2, type, littleEndian);
    view.setUint32(off + 4, count, littleEndian);
    if (inlineAscii) {
      bytes.set(encoder.encode(inlineAscii), off + 8);
    } else if (type === 3 && count === 1) {
      view.setUint16(off + 8, valOrOffset, littleEndian);
    } else {
      view.setUint32(off + 8, valOrOffset, littleEndian);
    }
  };

  // IFD0 at tiff + 8
  const ifd0Count = includeGps ? 5 : 4;
  const ifd0Abs = tiff + 8;
  view.setUint16(ifd0Abs, ifd0Count, littleEndian);

  const make = writeAscii('FUJIFILM');
  const model = writeAscii('X100VI');
  const exifIfdRel = 140;
  const gpsIfdRel = 260;

  let e = ifd0Abs + 2;
  writeEntry(e, 0x010f, 2, make.count, make.pos); e += 12;
  writeEntry(e, 0x0110, 2, model.count, model.pos); e += 12;
  writeEntry(e, 0x0112, 3, 1, 6); e += 12; // Orientation = 6
  writeEntry(e, 0x8769, 4, 1, exifIfdRel); e += 12;
  if (includeGps) {
    writeEntry(e, 0x8825, 4, 1, gpsIfdRel); e += 12;
  }
  view.setUint32(e, 0, littleEndian); // Next IFD = 0

  // Exif SubIFD at tiff + 140
  const exifAbs = tiff + exifIfdRel;
  view.setUint16(exifAbs, 5, littleEndian);
  const dto = writeAscii('2026:08:12 06:15:30');
  const expPos = writeRationals([[1, 500]]);
  const fnPos = writeRationals([[28, 10]]);
  const flPos = writeRationals([[230, 10]]);

  let ee = exifAbs + 2;
  writeEntry(ee, 0x829a, 5, 1, expPos); ee += 12;
  writeEntry(ee, 0x829d, 5, 1, fnPos); ee += 12;
  writeEntry(ee, 0x8827, 3, 1, 400); ee += 12; // ISO 400
  writeEntry(ee, 0x9003, 2, dto.count, dto.pos); ee += 12;
  writeEntry(ee, 0x920a, 5, 1, flPos); ee += 12;
  view.setUint32(ee, 0, littleEndian);

  // GPS SubIFD at tiff + 260 (Tokyo: 35° 40' 34.32" N, 139° 39' 1.08" E)
  if (includeGps) {
    const gpsAbs = tiff + gpsIfdRel;
    view.setUint16(gpsAbs, 4, littleEndian);
    const latPos = writeRationals([[35, 1], [40, 1], [3432, 100]]);
    const lngPos = writeRationals([[139, 1], [39, 1], [108, 100]]);
    let ge = gpsAbs + 2;
    writeEntry(ge, 0x0001, 2, 2, 0, 'N\0'); ge += 12;
    writeEntry(ge, 0x0002, 5, 3, latPos); ge += 12;
    writeEntry(ge, 0x0003, 2, 2, 0, 'E\0'); ge += 12;
    writeEntry(ge, 0x0004, 5, 3, lngPos); ge += 12;
    view.setUint32(ge, 0, littleEndian);
  }

  const totalTiff = heap;
  const segLen = 2 + 6 + totalTiff;
  view.setUint16(4, segLen, false);

  // Append EOI 0xFFD9 right after APP1
  const eoiOffset = 4 + segLen;
  view.setUint16(eoiOffset, 0xffd9, false);

  return buf.slice(0, eoiOffset + 2);
}

test('parseJpegExif parses Little-Endian (II) JPEG APP1 with Make, Model, exposure, ISO, and GPS IFD', () => {
  const buf = craftRawJpegWithExif({ littleEndian: true, includeGps: true });
  const exif = parseJpegExif(buf);

  assert.equal(exif.hasExif, true);
  assert.equal(exif.byteOrder, 'II');
  assert.equal(exif.make, 'FUJIFILM');
  assert.equal(exif.model, 'X100VI');
  assert.equal(exif.orientation, 6);
  assert.equal(exif.dateTimeOriginal, '2026:08:12 06:15:30');
  assert.equal(exif.iso, 400);
  assert.equal(exif.exposureTimeText, '1/500 s');
  assert.equal(exif.fNumberText, 'f/2.8');
  assert.equal(exif.focalLengthText, '23 mm');
  assert.equal(exif.hasGps, true);
  assert.ok(exif.gps);
  assert.ok(Math.abs(exif.gps.lat - 35.6762) < 0.001);
  assert.ok(Math.abs(exif.gps.lng - 139.6503) < 0.001);

  const summary = formatExifSummary(exif);
  assert.equal(summary.camera, 'FUJIFILM X100VI');
  assert.equal(summary.dateTime, '2026-08-12 06:15:30');
  assert.equal(summary.gpsAlert, true);
  assert.ok(summary.settings.includes('ISO 400'));
  assert.ok(summary.settings.includes('f/2.8'));
});

test('parseJpegExif parses Big-Endian (MM) JPEG APP1 without GPS IFD', () => {
  const buf = craftRawJpegWithExif({ littleEndian: false, includeGps: false });
  const exif = parseJpegExif(buf);

  assert.equal(exif.hasExif, true);
  assert.equal(exif.byteOrder, 'MM');
  assert.equal(exif.make, 'FUJIFILM');
  assert.equal(exif.model, 'X100VI');
  assert.equal(exif.iso, 400);
  assert.equal(exif.fNumberText, 'f/2.8');
  assert.equal(exif.hasGps, false);
  assert.equal(exif.gps, null);

  const summary = formatExifSummary(exif);
  assert.equal(summary.gpsAlert, false);
});

test('buildExifApp1Segment + injectExifIntoJpeg round-trips cleanly in both endian modes', () => {
  const minimalJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  for (const littleEndian of [true, false]) {
    const app1 = buildExifApp1Segment(
      {
        make: 'LEICA CAMERA AG',
        model: 'LEICA Q3',
        orientation: 1,
        dateTimeOriginal: '2026:10:18 17:42:09',
        exposureTime: [1, 640],
        fNumber: [28, 10],
        iso: 100,
        focalLength: [280, 10],
        gps: { lat: -33.8688, lng: 151.2093 },
      },
      { littleEndian },
    );
    const jpeg = injectExifIntoJpeg(minimalJpeg, app1);
    const parsed = parseJpegExif(jpeg);

    assert.equal(parsed.hasExif, true);
    assert.equal(parsed.byteOrder, littleEndian ? 'II' : 'MM');
    assert.equal(parsed.make, 'LEICA CAMERA AG');
    assert.equal(parsed.model, 'LEICA Q3');
    assert.equal(parsed.iso, 100);
    assert.equal(parsed.exposureTimeText, '1/640 s');
    assert.equal(parsed.focalLengthText, '28 mm');
    assert.equal(parsed.hasGps, true);
    assert.ok(parsed.gps.lat < -33.8 && parsed.gps.lat > -33.9);
    assert.ok(parsed.gps.lng > 151.2 && parsed.gps.lng < 151.22);

    const summary = formatExifSummary(parsed);
    // Avoid duplicated "LEICA CAMERA AG LEICA Q3"
    assert.equal(summary.camera, 'LEICA Q3');
  }
});

test('parseJpegExif safely handles non-JPEG, empty, and truncated buffers without throwing', () => {
  const pngSig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  assert.equal(parseJpegExif(pngSig).hasExif, false);
  assert.equal(parseJpegExif(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x04])).hasExif, false);
  assert.equal(parseJpegExif(new ArrayBuffer(0)).hasExif, false);
  assert.equal(parseJpegExif(null).hasExif, false);
  assert.equal(formatExifSummary(null).hasExif, false);
});

test('computeOutputLayout handles original, maxEdge, 1:1, 3:4, 16:9, custom, and borderPct accurately', () => {
  // Original
  const orig = computeOutputLayout({ srcW: 3000, srcH: 2000, preset: 'original' });
  assert.equal(orig.outW, 3000);
  assert.equal(orig.outH, 2000);
  assert.equal(orig.cropX, 0);
  assert.equal(orig.borderPx, 0);

  // max1280 landscape (downscale)
  const m1280 = computeOutputLayout({ srcW: 2560, srcH: 1920, preset: 'max1280' });
  assert.equal(m1280.outW, 1280);
  assert.equal(m1280.outH, 960);

  // max1920 portrait (no upscale when source is smaller)
  const noUpscale = computeOutputLayout({ srcW: 900, srcH: 1200, preset: 'max1920' });
  assert.equal(noUpscale.outW, 900);
  assert.equal(noUpscale.outH, 1200);

  // Explicit maxEdge overrides preset
  const explicitEdge = computeOutputLayout({ srcW: 1600, srcH: 1000, preset: 'original', maxEdge: 800 });
  assert.equal(explicitEdge.outW, 800);
  assert.equal(explicitEdge.outH, 500);

  // 1:1 center square crop
  const sq = computeOutputLayout({ srcW: 1600, srcH: 1000, preset: '1:1' });
  assert.equal(sq.cropW, 1000);
  assert.equal(sq.cropH, 1000);
  assert.equal(sq.cropX, 300);
  assert.equal(sq.cropY, 0);
  assert.equal(sq.outW, 1000);
  assert.equal(sq.outH, 1000);

  // 3:4 vertical Xiaohongshu crop from landscape source
  const xhs = computeOutputLayout({ srcW: 1600, srcH: 1200, preset: '3:4' });
  assert.equal(xhs.cropW, 900);
  assert.equal(xhs.cropH, 1200);
  assert.equal(xhs.cropX, 350);
  assert.equal(xhs.outW, 900);
  assert.equal(xhs.outH, 1200);

  // 16:9 widescreen crop from 4:3 source
  const wide = computeOutputLayout({ srcW: 1600, srcH: 1200, preset: '16:9' });
  assert.equal(wide.cropW, 1600);
  assert.equal(wide.cropH, 900);
  assert.equal(wide.cropY, 150);
  assert.equal(wide.outW, 1600);
  assert.equal(wide.outH, 900);

  // Custom max bounds (preserves aspect ratio)
  const custom = computeOutputLayout({ srcW: 2000, srcH: 1000, preset: 'custom', customW: 1000, customH: 800 });
  assert.equal(custom.outW, 1000);
  assert.equal(custom.outH, 500);

  // Gallery border padding (5% of shortest edge = 50px per side)
  const bordered = computeOutputLayout({ srcW: 1600, srcH: 1000, preset: 'original', borderPct: 5 });
  assert.equal(bordered.borderPx, 50);
  assert.equal(bordered.drawX, 50);
  assert.equal(bordered.drawY, 50);
  assert.equal(bordered.contentW, 1600);
  assert.equal(bordered.contentH, 1000);
  assert.equal(bordered.outW, 1700);
  assert.equal(bordered.outH, 1100);
});

test('computeSavings calculates compression reductions, expansions, and edge cases accurately', () => {
  const saved = computeSavings(1_840_000, 246_000);
  assert.equal(saved.isSmaller, true);
  assert.equal(saved.isLarger, false);
  assert.equal(saved.percent, 86.6);
  assert.equal(saved.label, '节省 86.6%');

  const larger = computeSavings(100_000, 125_000);
  assert.equal(larger.isSmaller, false);
  assert.equal(larger.isLarger, true);
  assert.equal(larger.percent, -25);
  assert.equal(larger.label, '增加 25.0%');

  const same = computeSavings(50_000, 50_000);
  assert.equal(same.percent, 0);
  assert.equal(same.label, '体积不变 0.0%');

  const zero = computeSavings(0, 0);
  assert.equal(zero.percent, 0);
});

test('formatBytes formats byte sizes cleanly across B, KB, MB, and GB', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(-50), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(251904), '246 KB');
  assert.equal(formatBytes(1_929_379), '1.84 MB');
  assert.equal(formatBytes(1024 ** 3), '1.00 GB');
});

test('watermark placement, histogram bins, filename builder, and prefs storage helpers work cleanly', () => {
  const br = computeWatermarkPlacement({ outW: 1200, outH: 800, position: 'bottom-right', scale: 1 });
  assert.equal(br.textAlign, 'right');
  assert.ok(br.x < 1200 && br.y < 800);

  const ctr = computeWatermarkPlacement({ outW: 1200, outH: 800, position: 'center', scale: 1.2 });
  assert.equal(ctr.textAlign, 'center');
  assert.equal(ctr.x, 600);
  assert.equal(ctr.y, 400);

  const rgba = new Uint8ClampedArray([
    0, 0, 0, 255,
    255, 255, 255, 255,
    128, 128, 128, 255,
    255, 0, 0, 255,
  ]);
  const hist = computeHistogramBins(rgba, { bins: 32, pixelStride: 1 });
  assert.equal(hist.luma.length, 32);
  assert.equal(hist.shadowClipPct, 25);
  assert.equal(hist.highlightClipPct, 25);

  assert.equal(buildExportFilename('DSC01234.JPG', 'webp'), 'DSC01234-pixellab.webp');
  assert.equal(buildExportFilename('alpine sample.png', 'jpeg'), 'alpine-sample-pixellab.jpg');

  // Mock localStorage round-trip
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  const prefs = loadPrefs(mockStorage);
  assert.equal(prefs.format, 'webp');
  prefs.format = 'jpeg';
  prefs.quality = 90;
  prefs.watermarkEnabled = true;
  savePrefs(prefs, mockStorage);
  assert.ok(store.has(PREFS_STORAGE_KEY));
  const reloaded = loadPrefs(mockStorage);
  assert.equal(reloaded.format, 'jpeg');
  assert.equal(reloaded.quality, 90);
  assert.equal(reloaded.watermarkEnabled, true);
  assert.notEqual(buildSettingsSignature({ ...reloaded, quality: 80 }), buildSettingsSignature(reloaded));
});

test('crc32 matches canonical IEEE 802.3 test vectors, empty inputs, and subarray views', () => {
  const encoder = new TextEncoder();
  assert.equal(crc32(encoder.encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0x00000000);

  // Verify subarray with non-zero byteOffset hashes only its slice
  const padded = new Uint8Array([0xaa, 0xbb, ...encoder.encode('123456789'), 0xcc, 0xdd]);
  const slice = padded.subarray(2, 11);
  assert.equal(crc32(slice), 0xcbf43926);

  // ArrayBuffer input matches Uint8Array
  assert.equal(crc32(encoder.encode('123456789').buffer), 0xcbf43926);
});

test('createZip builds spec-compliant PKZIP (Store + UTF-8), deduplicates names, and parses cleanly', () => {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });

  const bin256 = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) bin256[i] = i;

  const entries = [
    { name: 'photo.webp', data: encoder.encode('WEBP-PAYLOAD-ONE') },
    { name: 'photo.webp', data: encoder.encode('WEBP-PAYLOAD-TWO') },
    { name: 'photo-2.webp', data: encoder.encode('PREEXISTING-SUFFIX') },
    { name: 'photo.webp', data: encoder.encode('WEBP-PAYLOAD-THREE') },
    { name: '光影工坊-雪山日落.webp', data: bin256 },
    { name: '相册/中文照片 01.jpg', data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) },
    { name: 'README', data: new Uint8Array(0) },
    { name: 'README', data: encoder.encode('second readme') },
  ];

  const expectedNames = [
    'photo.webp',
    'photo-2.webp',
    'photo-2-2.webp',
    'photo-3.webp',
    '光影工坊-雪山日落.webp',
    '相册/中文照片 01.jpg',
    'README',
    'README-2',
  ];

  const zipBytes = createZip(entries, { mtime: new Date(2026, 11, 18, 14, 30, 10) });
  assert.ok(zipBytes instanceof Uint8Array);

  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);

  // Locate and verify End of Central Directory Record (EOCD) at tail (comment length = 0)
  const eocdOffset = zipBytes.byteLength - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50, 'EOCD signature PK\\x05\\x06');
  assert.equal(view.getUint16(eocdOffset + 8, true), entries.length, 'EOCD disk entry count');
  assert.equal(view.getUint16(eocdOffset + 10, true), entries.length, 'EOCD total entry count');
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  assert.equal(cdOffset + cdSize, eocdOffset, 'Central directory ends exactly at EOCD');

  // Parse all Central Directory records and verify corresponding Local File Headers & payloads
  let cdCursor = cdOffset;
  const parsedNames = [];
  for (let i = 0; i < entries.length; i += 1) {
    assert.equal(view.getUint32(cdCursor, true), 0x02014b50, `CDH[${i}] signature PK\\x01\\x02`);
    assert.equal(view.getUint16(cdCursor + 8, true), 0x0800, `CDH[${i}] UTF-8 bit flag`);
    assert.equal(view.getUint16(cdCursor + 10, true), 0, `CDH[${i}] Store method 0`);
    const cdCrc = view.getUint32(cdCursor + 16, true);
    const cdCompSize = view.getUint32(cdCursor + 20, true);
    const cdUncompSize = view.getUint32(cdCursor + 24, true);
    const cdNameLen = view.getUint16(cdCursor + 28, true);
    const localOffset = view.getUint32(cdCursor + 42, true);

    const cdName = decoder.decode(zipBytes.subarray(cdCursor + 46, cdCursor + 46 + cdNameLen));
    parsedNames.push(cdName);
    cdCursor += 46 + cdNameLen;

    // Cross-check Local File Header at localOffset
    assert.equal(view.getUint32(localOffset, true), 0x04034b50, `LFH[${i}] signature PK\\x03\\x04`);
    assert.equal(view.getUint16(localOffset + 6, true), 0x0800, `LFH[${i}] UTF-8 bit flag`);
    assert.equal(view.getUint16(localOffset + 8, true), 0, `LFH[${i}] Store method 0`);
    assert.equal(view.getUint32(localOffset + 14, true), cdCrc, `LFH[${i}] CRC matches CDH`);
    assert.equal(view.getUint32(localOffset + 18, true), cdCompSize);
    assert.equal(view.getUint32(localOffset + 22, true), cdUncompSize);
    const lfhNameLen = view.getUint16(localOffset + 26, true);
    assert.equal(lfhNameLen, cdNameLen);
    const lfhName = decoder.decode(zipBytes.subarray(localOffset + 30, localOffset + 30 + lfhNameLen));
    assert.equal(lfhName, cdName);

    const payloadStart = localOffset + 30 + lfhNameLen;
    const payload = zipBytes.subarray(payloadStart, payloadStart + cdUncompSize);
    assert.deepEqual(payload, entries[i].data, `Payload[${i}] matches byte-for-byte`);
    assert.equal(crc32(payload), cdCrc, `Payload[${i}] CRC-32 matches header`);
  }

  assert.equal(cdCursor, eocdOffset);
  assert.deepEqual(parsedNames, expectedNames);

  // Verify empty ZIP archive produces a valid 22-byte EOCD-only archive
  const emptyZip = createZip([]);
  assert.equal(emptyZip.byteLength, 22);
  const emptyView = new DataView(emptyZip.buffer);
  assert.equal(emptyView.getUint32(0, true), 0x06054b50);
  assert.equal(emptyView.getUint16(10, true), 0);

  // Verify filename sanitizer & dated batch archive naming helper
  assert.equal(sanitizeZipEntryName('../evil\\nested//photo.webp'), 'evil/nested/photo.webp');
  assert.equal(sanitizeZipEntryName('///'), 'file');
  assert.equal(buildBatchZipFilename(new Date(2026, 11, 18)), 'pixel-lab-batch-20261218.zip');
  assert.equal(buildBatchZipFilename(new Date(2026, 0, 5)), 'pixel-lab-batch-20260105.zip');
});

test('createZip output extracts identically via Python standard library zipfile', () => {
  const encoder = new TextEncoder();
  const binaryImage = new Uint8Array(4096);
  for (let i = 0; i < binaryImage.length; i += 1) {
    binaryImage[i] = (i * 73 + 19) & 0xff;
  }

  const inputEntries = [
    { name: 'alpine-pixellab.webp', data: binaryImage },
    { name: 'alpine-pixellab.webp', data: encoder.encode('duplicate-second-copy') },
    { name: '光影工坊-无损压缩样片.jpg', data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]) },
    { name: 'empty-file.png', data: new Uint8Array(0) },
  ];

  const zipBytes = createZip(inputEntries);

  const pyScript = [
    'import io, json, sys, base64, zipfile',
    'raw = sys.stdin.buffer.read()',
    'with zipfile.ZipFile(io.BytesIO(raw), "r") as zf:',
    '    bad = zf.testzip()',
    '    assert bad is None, f"CRC mismatch on {bad}"',
    '    out = []',
    '    for info in zf.infolist():',
    '        out.append({',
    '            "name": info.filename,',
    '            "compress_type": info.compress_type,',
    '            "flag_bits": info.flag_bits,',
    '            "crc": info.CRC,',
    '            "data_b64": base64.b64encode(zf.read(info.filename)).decode("ascii"),',
    '        })',
    'print(json.dumps(out))',
  ].join('\n');

  const stdout = execFileSync('python3', ['-c', pyScript], {
    input: Buffer.from(zipBytes),
    encoding: 'utf8',
  });
  const extracted = JSON.parse(stdout);

  assert.equal(extracted.length, 4);
  assert.deepEqual(
    extracted.map((e) => e.name),
    [
      'alpine-pixellab.webp',
      'alpine-pixellab-2.webp',
      '光影工坊-无损压缩样片.jpg',
      'empty-file.png',
    ],
  );

  for (let i = 0; i < extracted.length; i += 1) {
    assert.equal(extracted[i].compress_type, 0, 'Store method 0');
    assert.notEqual(extracted[i].flag_bits & 0x0800, 0, 'UTF-8 filename flag 0x0800');
    assert.equal(extracted[i].crc, crc32(inputEntries[i].data));
    const decoded = new Uint8Array(Buffer.from(extracted[i].data_b64, 'base64'));
    assert.deepEqual(decoded, inputEntries[i].data);
  }

  // Also verify empty ZIP passes Python zipfile validation
  const emptyStdout = execFileSync('python3', ['-c', pyScript], {
    input: Buffer.from(createZip([])),
    encoding: 'utf8',
  });
  assert.deepEqual(JSON.parse(emptyStdout), []);
});

test('pixel-lab SW precache covers 100% of shell assets with a versioned cache key', () => {
  const swSource = fs.readFileSync(path.join(APP_ROOT, 'sw.js'), 'utf8');
  const htmlSource = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');

  assert.match(swSource, /const CACHE_NAME = `\$\{CACHE_PREFIX\}v\d+`;/, 'sw.js must declare a versioned CACHE_NAME');
  assert.match(htmlSource, /href="\.\/css\/pixel-lab\.css\?v=\d+"/, 'index.html CSS must carry a release version');
  assert.match(htmlSource, /src="\.\/js\/app\.js\?v=\d+"/, 'index.html app.js must carry a release version');
  assert.match(htmlSource, /id="btn-export-all"[\s\S]*?批量打包 ZIP/, 'index.html batch button must show 批量打包 ZIP');

  // Extract APP_SHELL entries from sw.js and confirm every runtime asset in pixel-lab/ is cached
  const shellMatch = swSource.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  assert.ok(shellMatch, 'sw.js must declare APP_SHELL array');
  const cachedEntries = new Set(
    [...shellMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]),
  );

  const requiredAssets = [
    './',
    './index.html',
    './manifest.webmanifest',
    './cover.webp',
    './css/pixel-lab.css',
    './js/exif.js',
    './js/processor.js',
    './js/zip.js',
    './js/app.js',
    './icons/icon.svg',
  ];
  for (const asset of requiredAssets) {
    assert.equal(cachedEntries.has(asset), true, `APP_SHELL must precache ${asset}`);
  }

});

test('pixel-lab static hygiene: zero innerHTML=""', () => {
  const targets = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'css/pixel-lab.css',
    'icons/icon.svg',
    'js/exif.js',
    'js/processor.js',
    'js/zip.js',
    'js/app.js',
  ];
  for (const rel of targets) {
    const content = fs.readFileSync(path.join(APP_ROOT, rel), 'utf8');
    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=\s*(['"])\1/.test(content), false, `${rel} must not use .innerHTML = ""`);
    }
  }

  const appSource = fs.readFileSync(path.join(APP_ROOT, 'js/app.js'), 'utf8');
  assert.equal(/window\.addEventListener\(\s*['"]paste['"]/.test(appSource), false, 'app.js must not register duplicate window paste listener');
  assert.match(appSource, /className:\s*'queue-select'/, 'queue-card must use sibling select button instead of nested interactive elements');
  assert.match(appSource, /isImeEvent\(/);
  assert.match(appSource, /handoffSend\(\s*'pdf-forge'/);
  assert.match(appSource, /shareContent\(/);
  assert.match(appSource, /window\.addEventListener\(\s*'pagehide'/);
});

test('pixel-lab edge cases: loadPrefs clamping, layout bounds, empty histograms, and filename fallback', () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };

  // Corrupted JSON falls back cleanly
  mockStorage.setItem(PREFS_STORAGE_KEY, '{invalid-json');
  assert.equal(loadPrefs(mockStorage).format, 'webp');

  // Out-of-bounds and unknown values are clamped/sanitized
  mockStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
    format: 'bmp',
    quality: 999,
    resizePreset: 'unknown',
    frameStyle: 'neon',
    watermarkPosition: 'top-left',
    watermarkOpacity: 3,
    watermarkScale: 500,
    watermarkText: 'A'.repeat(120),
    compareMode: 'invalid',
  }));
  const sanitized = loadPrefs(mockStorage);
  assert.equal(sanitized.format, 'webp');
  assert.equal(sanitized.quality, 100);
  assert.equal(sanitized.resizePreset, 'original');
  assert.equal(sanitized.frameStyle, 'none');
  assert.equal(sanitized.watermarkPosition, 'bottom-right');
  assert.equal(sanitized.watermarkOpacity, 15);
  assert.equal(sanitized.watermarkScale, 180);
  assert.equal(sanitized.watermarkText.length, 48);
  assert.equal(sanitized.compareMode, 'split');

  // Layout clamping for zero dims, custom single-axis, and excessive borderPct
  const zeroLayout = computeOutputLayout({ srcW: 0, srcH: -50, preset: 'original' });
  assert.equal(zeroLayout.outW, 1);
  assert.equal(zeroLayout.outH, 1);

  const customWidthOnly = computeOutputLayout({ srcW: 2000, srcH: 1000, preset: 'custom', customW: 500, customH: 0 });
  assert.equal(customWidthOnly.outW, 500);
  assert.equal(customWidthOnly.outH, 250);

  const clampedBorder = computeOutputLayout({ srcW: 400, srcH: 200, preset: 'original', borderPct: 80 });
  assert.equal(clampedBorder.borderPx, 50); // capped at 25% of 200

  // Empty & fully transparent buffers produce zeroed histogram with no NaN
  const emptyHist = computeHistogramBins(new Uint8ClampedArray(0));
  assert.equal(emptyHist.meanLuma, 0);
  assert.equal(emptyHist.shadowClipPct, 0);

  const transparentHist = computeHistogramBins(new Uint8ClampedArray([255, 255, 255, 0, 0, 0, 0, 5]), { pixelStride: 1 });
  assert.equal(transparentHist.meanLuma, 0);
  assert.equal(Number.isNaN(transparentHist.highlightClipPct), false);

  // Filename fallback on empty / punctuation-only names
  assert.equal(buildExportFilename('   ', 'webp'), 'image-pixellab.webp');
  assert.equal(buildExportFilename('***.png', 'png'), 'image-pixellab.png');
});

test('Tiny photos keep the text watermark and its full width inside the image', () => {
  for (const position of ['center', 'bottom-left', 'bottom-right']) {
    for (const w of [8, 32, 75, 1920]) {
      const stamp = computeWatermarkPlacement({ contentW: w, contentH: 32, drawX: 4, drawY: 4, scale: 1.8, position });
      assert.ok(stamp.y <= 36 && stamp.y >= 4 + stamp.fontSize / 2);
      const left = stamp.x - stamp.maxWidth * (position === 'center' ? 0.5 : position === 'bottom-right' ? 1 : 0);
      assert.ok(left >= 4 && left + stamp.maxWidth <= 4 + w);
    }
  }
});

test('Corrupt dimensions and inherited property names cannot become output settings', () => {
  const prefs = loadPrefs({ getItem: () => JSON.stringify({
    format: 'constructor', frameStyle: 'toString', resizePreset: '__proto__',
    customW: '-90', customH: '1e12', watermarkEnabled: 'false',
  }) });
  assert.deepEqual([prefs.format, prefs.frameStyle, prefs.resizePreset], ['webp', 'none', 'original']);
  assert.deepEqual([prefs.customW, prefs.customH, prefs.watermarkEnabled], ['32', '12000', false]);
});
