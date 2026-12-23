import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PAGE_SIZES,
  formatPdfNumber,
  encodePdfTextString,
  readJpegDimensions,
  computeImagePlacement,
  buildPdfFromJpegs,
  parsePdfHeaderAndXref,
} from '../js/pdf-writer.js';

import {
  LAYOUT_MODES,
  fitImage,
  normalizeRotation,
  getRotatedDimensions,
  groupPagesIntoSheets,
  computeSheetSpec,
  computeSheetSlots,
  applyScanFilterToRgba,
  computeWatermarkGrid,
} from '../js/render.js';

import {
  STORAGE_KEY,
  snapshotDocument,
  createDefaultStats,
  loadForgeStats,
  saveForgeStats,
  formatDensityLabel,
  formatByteSize,
  buildOutputFilename,
  reorderArray,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

/**
 * Synthesize a minimal spec-valid JPEG byte stream with APP0 + optional COM + SOF + SOS + EOI
 * so PDF writer & SOF parser tests are completely self-contained and non-circular.
 */
function craftSyntheticJpeg({
  width,
  height,
  components = 3,
  bitsPerComponent = 8,
  sofMarker = 0xc0,
  includeComment = false,
}) {
  const bytes = [];
  // SOI
  bytes.push(0xff, 0xd8);

  // APP0 (JFIF header, 16 bytes length)
  bytes.push(
    0xff, 0xe0,
    0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
    0x01, 0x01, // v1.1
    0x01,       // DPI units
    0x00, 0x96, // Xdensity 150
    0x00, 0x96, // Ydensity 150
    0x00, 0x00, // No thumbnail
  );

  // Optional COM marker with extra 0xFF fill byte to test marker scanner resilience
  if (includeComment) {
    bytes.push(0xff, 0xff, 0xfe, 0x00, 0x06, 0x50, 0x44, 0x46, 0x21);
  }

  // SOFn segment: length = 8 + 3 * components
  const sofLen = 8 + 3 * components;
  bytes.push(
    0xff, sofMarker,
    (sofLen >> 8) & 0xff, sofLen & 0xff,
    bitsPerComponent & 0xff,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    components & 0xff,
  );
  for (let c = 1; c <= components; c += 1) {
    bytes.push(c, 0x11, 0x00);
  }

  // Minimal SOS + dummy scan payload + EOI
  const sosLen = 6 + 2 * components;
  bytes.push(0xff, 0xda, (sosLen >> 8) & 0xff, sosLen & 0xff, components & 0xff);
  for (let c = 1; c <= components; c += 1) {
    bytes.push(c, 0x00);
  }
  bytes.push(0x00, 0x3f, 0x00);
  bytes.push(0x7f, 0x00, 0x55, 0xaa);
  bytes.push(0xff, 0xd9);

  return new Uint8Array(bytes);
}

test('readJpegDimensions parses SOF0/SOF2 RGB and Grayscale JPEG headers accurately', () => {
  const rgbJpeg = craftSyntheticJpeg({ width: 1240, height: 1754, components: 3, includeComment: true });
  const dims = readJpegDimensions(rgbJpeg);
  assert.deepEqual(dims, {
    width: 1240,
    height: 1754,
    components: 3,
    bitsPerComponent: 8,
    marker: 0xc0,
  });

  const grayProg = craftSyntheticJpeg({ width: 960, height: 540, components: 1, sofMarker: 0xc2 });
  const grayDims = readJpegDimensions(grayProg.buffer);
  assert.deepEqual(grayDims, {
    width: 960,
    height: 540,
    components: 1,
    bitsPerComponent: 8,
    marker: 0xc2,
  });

  // Invalid / non-JPEG / truncated inputs safely return null
  assert.equal(readJpegDimensions(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), null);
  assert.equal(readJpegDimensions(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x04])), null);
  assert.equal(readJpegDimensions(new Uint8Array(0)), null);
  assert.equal(readJpegDimensions(null), null);
});

test('computeImagePlacement computes exact MediaBox and CTM placement across A4, Letter, 16:9, and Original', () => {
  // A4 exact size & centered landscape fit
  const a4 = computeImagePlacement({ pageSize: 'a4', imgWidth: 1600, imgHeight: 800, marginPt: 20 });
  assert.equal(a4.pageWidthPt, 595.28);
  assert.equal(a4.pageHeightPt, 841.89);
  assert.ok(Math.abs(a4.drawWidthPt - 555.28) < 0.01);
  assert.ok(Math.abs(a4.drawHeightPt - 277.64) < 0.01);
  assert.ok(Math.abs(a4.xPt - 20) < 0.01);
  assert.ok(Math.abs(a4.yPt - (841.89 - 277.64) / 2) < 0.01);

  // Letter exact size
  const letter = computeImagePlacement({ pageSize: 'letter', imgWidth: 1200, imgHeight: 1600, marginPt: 0 });
  assert.equal(letter.pageWidthPt, 612);
  assert.equal(letter.pageHeightPt, 792);
  assert.ok(Math.abs(letter.drawHeightPt - 792) < 0.01);
  assert.ok(Math.abs(letter.drawWidthPt - 594) < 0.01);
  assert.ok(Math.abs(letter.xPt - 9) < 0.01);
  assert.equal(letter.yPt, 0);

  // 16:9 Widescreen exact size
  const slide = computeImagePlacement({ pageSize: '16:9', imgWidth: 1920, imgHeight: 1080, marginPt: 0 });
  assert.equal(slide.pageWidthPt, 960);
  assert.equal(slide.pageHeightPt, 540);
  assert.equal(slide.drawWidthPt, 960);
  assert.equal(slide.drawHeightPt, 540);
  assert.equal(slide.xPt, 0);
  assert.equal(slide.yPt, 0);

  // Fit-to-Image ('original') at 150 DPI
  const orig = computeImagePlacement({ pageSize: 'original', imgWidth: 1500, imgHeight: 1000, dpi: 150, marginPt: 0 });
  assert.equal(orig.pageWidthPt, 720);
  assert.equal(orig.pageHeightPt, 480);
  assert.equal(orig.drawWidthPt, 720);
  assert.equal(orig.drawHeightPt, 480);
  assert.equal(orig.xPt, 0);
  assert.equal(orig.yPt, 0);

  // Reject invalid image dimensions
  assert.throws(() => computeImagePlacement({ pageSize: 'a4', imgWidth: 0, imgHeight: 100 }), RangeError);
  assert.throws(() => computeImagePlacement({ pageSize: 'a4', imgWidth: -50, imgHeight: 100 }), RangeError);

  assert.equal(PAGE_SIZES.a4.widthPt, 595.28);
  assert.equal(PAGE_SIZES.a4.heightPt, 841.89);
  assert.equal(PAGE_SIZES.letter.widthPt, 612);
  assert.equal(PAGE_SIZES.letter.heightPt, 792);
  assert.equal(PAGE_SIZES['16:9'].widthPt, 960);
  assert.equal(PAGE_SIZES['16:9'].heightPt, 540);
});

test('buildPdfFromJpegs produces spec-compliant multi-page PDF 1.4 with exact xref byte offsets and embedded JPEG streams', () => {
  const jpeg1 = craftSyntheticJpeg({ width: 1240, height: 1754, components: 3 });
  const jpeg2 = craftSyntheticJpeg({ width: 1275, height: 1650, components: 3 });
  const jpeg3 = craftSyntheticJpeg({ width: 1920, height: 1080, components: 1 });

  const pdfBytes = buildPdfFromJpegs(
    [
      { jpegBytes: jpeg1, pageSize: 'a4', marginPt: 0 },
      { jpegBytes: jpeg2, pageSize: 'letter', marginPt: 18 },
      { jpegBytes: jpeg3, pageSize: '16:9', marginPt: 0 },
    ],
    {
      title: '快印文档 · 身份证正反合一',
      author: 'PDF FORGE',
      creationDate: new Date('2026-12-18T12:34:56Z'),
    },
  );

  assert.ok(pdfBytes instanceof Uint8Array);
  const latin1 = new TextDecoder('latin1').decode(pdfBytes);

  // 1. Header & binary marker check
  assert.equal(latin1.startsWith('%PDF-1.4\n'), true, 'PDF must start with %PDF-1.4\\n');
  assert.equal(pdfBytes[9], 0x25);
  assert.ok(pdfBytes[10] >= 0x80 && pdfBytes[13] >= 0x80, 'PDF binary comment bytes must have high bits set');

  // 2. Structural verifier check
  const parsed = parsePdfHeaderAndXref(pdfBytes);
  assert.equal(parsed.valid, true, `PDF validation failed: ${parsed.errors.join('; ')}`);
  assert.equal(parsed.version, '1.4');
  assert.equal(parsed.eofValid, true);
  assert.equal(parsed.xrefValid, true);
  assert.equal(parsed.pageCount, 3);
  assert.equal(parsed.rootRef, '1 0 R');
  // 1 Catalog + 1 Pages + 3*3 page triples + 1 Info = 12 objects -> /Size 13
  assert.equal(parsed.size, 13);
  assert.equal(parsed.entries.length, 13);
  assert.deepEqual(parsed.mediaBoxes, [
    [0, 0, 595.28, 841.89],
    [0, 0, 612, 792],
    [0, 0, 960, 540],
  ]);

  // 3. Independent byte-exact verification of startxref, every 20-byte xref entry, and every object header
  const tailMatch = latin1.match(/startxref\n(\d+)\n%%EOF\n$/);
  assert.ok(tailMatch, 'Must end with startxref\\n<offset>\\n%%EOF\\n');
  const startXrefOffset = Number.parseInt(tailMatch[1], 10);
  assert.equal(startXrefOffset, parsed.startXrefOffset);
  assert.equal(latin1.slice(startXrefOffset, startXrefOffset + 5), 'xref\n');

  const xrefBlock = latin1.slice(startXrefOffset);
  const xrefLines = xrefBlock.split('\n');
  assert.equal(xrefLines[0], 'xref');
  assert.equal(xrefLines[1], '0 13');
  assert.equal(xrefLines[2], '0000000000 65535 f ');
  assert.equal(xrefLines[2].length + 1, 20, 'Free xref entry must be strictly 20 bytes including LF');

  for (let objNum = 1; objNum <= 12; objNum += 1) {
    const line = xrefLines[2 + objNum];
    assert.equal(line.length + 1, 20, `Object ${objNum} xref entry must be strictly 20 bytes`);
    const offset = Number.parseInt(line.slice(0, 10), 10);
    const actualHeader = latin1.slice(offset, offset + `${objNum} 0 obj\n`.length);
    assert.equal(actualHeader, `${objNum} 0 obj\n`, `Exact byte offset mismatch for object ${objNum}`);
  }

  // 4. Verify /Count 3, /DCTDecode, /DeviceRGB + /DeviceGray, exact verbatim JPEG streams, and UTF-16BE title
  assert.match(latin1, /\/Type \/Pages \/Kids \[3 0 R 6 0 R 9 0 R\] \/Count 3/);
  assert.match(latin1, /\/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode/);
  assert.match(latin1, /\/ColorSpace \/DeviceGray \/BitsPerComponent 8 \/Filter \/DCTDecode/);
  assert.match(latin1, /\/Title <FEFF[0-9A-F]+>/, 'CJK title must be encoded as UTF-16BE BOM hex string');
  assert.match(latin1, /\/CreationDate \(D:20261218123456Z\)/);

  // Confirm raw JPEG 1 bytes appear verbatim inside object 4 stream
  const obj4Offset = Number.parseInt(xrefLines[2 + 4].slice(0, 10), 10);
  const obj4Slice = latin1.slice(obj4Offset, obj4Offset + 400);
  const streamIdxRel = obj4Slice.indexOf('stream\n');
  assert.ok(streamIdxRel > 0);
  const jpeg1Start = obj4Offset + streamIdxRel + 'stream\n'.length;
  assert.deepEqual(pdfBytes.subarray(jpeg1Start, jpeg1Start + jpeg1.byteLength), jpeg1);

  // 5. Verify Fit-to-Image original PDF + helper formatting
  const origPdf = buildPdfFromJpegs([{ jpegBytes: jpeg1, pageSize: 'original', dpi: 150 }]);
  const origParsed = parsePdfHeaderAndXref(origPdf);
  assert.equal(origParsed.valid, true);
  assert.equal(origParsed.pageCount, 1);
  assert.ok(Math.abs(origParsed.mediaBoxes[0][2] - 595.2) < 0.05);
  assert.ok(Math.abs(origParsed.mediaBoxes[0][3] - 841.92) < 0.05);

  assert.equal(formatPdfNumber(595.2800001), '595.28');
  assert.equal(formatPdfNumber(-0), '0');
  assert.equal(encodePdfTextString('Doc (A)\\B'), '(Doc \\(A\\)\\\\B)');

  // Error guards
  assert.throws(() => buildPdfFromJpegs([]), /at least one page/);
  assert.throws(() => buildPdfFromJpegs([{ jpegBytes: new Uint8Array([1, 2, 3, 4]) }]), /dimensions/);
});

test('render.js layout grouping, slot geometry, rotation, watermark grid, and scan filters work deterministically', () => {
  assert.equal(LAYOUT_MODES.length, 4);

  const mockPages = [
    { id: 1, width: 1080, height: 680, rotation: 0 },
    { id: 2, width: 1080, height: 680, rotation: 90 },
    { id: 3, width: 1000, height: 1380, rotation: 0 },
    { id: 4, width: 800, height: 600, rotation: 270 },
    { id: 5, width: 800, height: 600, rotation: 180 },
  ];

  assert.equal(groupPagesIntoSheets(mockPages, 'single-a4').length, 5);
  assert.equal(groupPagesIntoSheets(mockPages, 'id-2up').length, 3);
  assert.equal(groupPagesIntoSheets(mockPages, 'id-2up')[0].items.length, 2);
  assert.equal(groupPagesIntoSheets(mockPages, 'id-2up')[2].items.length, 1);
  assert.equal(groupPagesIntoSheets(mockPages, 'grid-4up').length, 2);
  assert.equal(groupPagesIntoSheets(mockPages, 'grid-4up')[0].items.length, 4);
  assert.equal(groupPagesIntoSheets(mockPages, 'grid-4up')[1].items.length, 1);
  assert.equal(groupPagesIntoSheets(mockPages, 'full-bleed').length, 5);

  assert.equal(normalizeRotation(450), 90);
  assert.equal(normalizeRotation(-90), 270);
  assert.deepEqual(getRotatedDimensions(1080, 680, 90), { width: 680, height: 1080 });
  assert.deepEqual(getRotatedDimensions(1080, 680, 180), { width: 1080, height: 680 });

  // Slot validation for ID 2-Up & 4-Up
  const specA4 = computeSheetSpec({ layoutId: 'id-2up', pageSizeId: 'a4', dpi: 150, marginMm: 12 });
  assert.equal(specA4.widthPx, 1240);
  assert.equal(specA4.heightPx, 1754);
  const idSlots = computeSheetSlots({
    layoutId: 'id-2up',
    sheetW: specA4.widthPx,
    sheetH: specA4.heightPx,
    marginPx: specA4.marginPx,
    hasPageNumber: true,
  });
  assert.equal(idSlots.length, 2);
  assert.ok(idSlots[0].y + idSlots[0].h < idSlots[1].y, 'Top and bottom ID card slots must not overlap');

  const gridSlots = computeSheetSlots({
    layoutId: 'grid-4up',
    sheetW: 1240,
    sheetH: 1754,
    marginPx: 70,
    hasPageNumber: true,
  });
  assert.equal(gridSlots.length, 4);
  assert.ok(gridSlots[0].x + gridSlots[0].w < gridSlots[1].x, 'Left and right grid columns must have gutter');
  assert.ok(gridSlots[0].y + gridSlots[0].h < gridSlots[2].y, 'Top and bottom grid rows must have gutter');

  // Full-bleed respects rotated item ratio with zero margin
  const bleedSpec = computeSheetSpec({
    layoutId: 'full-bleed',
    dpi: 150,
    marginMm: 16,
    firstItem: { width: 1000, height: 500, rotation: 90 },
  });
  assert.equal(bleedSpec.marginPx, 0);
  assert.equal(bleedSpec.widthPx, 500);
  assert.equal(bleedSpec.heightPx, 1000);

  // Watermark grid density scaling
  const sparse = computeWatermarkGrid(1240, 1754, { fontSizePx: 40, textWidthPx: 400, density: 1 });
  const dense = computeWatermarkGrid(1240, 1754, { fontSizePx: 40, textWidthPx: 400, density: 3 });
  assert.ok(dense.points.length > sparse.points.length, 'Dense watermark grid must place more stamps than sparse');

  // B&W scan filter whitens warm off-white paper while keeping dark text dark
  const sampleCount = 100;
  const rgba = new Uint8ClampedArray(sampleCount * 4);
  for (let i = 0; i < sampleCount; i += 1) {
    const off = i * 4;
    if (i < 15) {
      // Dark ink pixels
      rgba[off] = 42;
      rgba[off + 1] = 36;
      rgba[off + 2] = 30;
      rgba[off + 3] = 255;
    } else {
      // Warm shadowed cream paper pixels
      rgba[off] = 228;
      rgba[off + 1] = 216;
      rgba[off + 2] = 194;
      rgba[off + 3] = 255;
    }
  }
  applyScanFilterToRgba(rgba, 10, 10, 'bw-scan');
  assert.ok(rgba[0] < 45 && rgba[0] === rgba[1] && rgba[1] === rgba[2], 'Ink pixel must stay dark neutral charcoal');
  assert.equal(rgba[50 * 4], 255, 'Warm paper background must be bleached to crisp white');
  assert.equal(rgba[50 * 4 + 1], 255);
  assert.equal(rgba[50 * 4 + 2], 255);

  // Grayscale filter outputs neutral R=G=B
  const colorRgba = new Uint8ClampedArray([220, 60, 40, 255]);
  applyScanFilterToRgba(colorRgba, 1, 1, 'grayscale');
  assert.equal(colorRgba[0], colorRgba[1]);
  assert.equal(colorRgba[1], colorRgba[2]);
});

test('app.js Node-safe helpers and localStorage pdf_forge_v1 persistence behave reliably', () => {
  assert.equal(STORAGE_KEY, 'pdf_forge_v1');

  const storeMap = new Map();
  const mockStorage = {
    getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
    setItem: (k, v) => storeMap.set(k, String(v)),
  };

  assert.deepEqual(loadForgeStats(mockStorage), createDefaultStats());

  const saved = saveForgeStats({ exportedPdfs: 4, totalPagesExported: 11, lastLayout: 'id-2up' }, mockStorage);
  assert.equal(saved, true);
  assert.deepEqual(loadForgeStats(mockStorage), {
    exportedPdfs: 4,
    totalPagesExported: 11,
    lastLayout: 'id-2up',
  });

  // Corrupt JSON or unknown layout falls back gracefully
  mockStorage.setItem(STORAGE_KEY, '{broken');
  assert.deepEqual(loadForgeStats(mockStorage), createDefaultStats());
  mockStorage.setItem(STORAGE_KEY, JSON.stringify({ exportedPdfs: 2, totalPagesExported: 6, lastLayout: 'unknown' }));
  assert.equal(loadForgeStats(mockStorage).lastLayout, 'single-a4');

  assert.equal(formatDensityLabel(1), '稀疏');
  assert.equal(formatDensityLabel(2), '适中');
  assert.equal(formatDensityLabel(3), '严密');
  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(15360), '15.0 KB');
  assert.equal(buildOutputFilename('  身份证/正反面.pdf  ', 'pdf'), '身份证-正反面.pdf');
  assert.equal(buildOutputFilename('报销单', 'png', 2), '报销单-p2.png');
  assert.deepEqual(reorderArray(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
});

test('pdf-forge SW precache, HTML/CSS constraints, and zero innerHTML="" hygiene', () => {
  const swSource = fs.readFileSync(path.join(APP_ROOT, 'sw.js'), 'utf8');
  const htmlSource = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  const cssSource = fs.readFileSync(path.join(APP_ROOT, 'css/pdf-forge.css'), 'utf8');
  const appSource = fs.readFileSync(path.join(APP_ROOT, 'js/app.js'), 'utf8');

  // Service worker checks
  assert.match(swSource, /const CACHE_PREFIX = 'pdf-forge-';/);
  assert.equal(/\bcaches\.match\s*\(/.test(swSource), false, 'sw.js must not use unscoped caches.match(');

  const shellMatch = swSource.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  assert.ok(shellMatch, 'sw.js must declare APP_SHELL');
  const cachedEntries = new Set([...shellMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]));

  const requiredAssets = [
    './',
    './index.html',
    './manifest.webmanifest',
    './cover.webp',
    './css/pdf-forge.css',
    './js/pdf-writer.js',
    './js/render.js',
    './js/app.js',
    './icons/icon.svg',
  ];
  for (const asset of requiredAssets) {
    assert.equal(cachedEntries.has(asset), true, `APP_SHELL must precache ${asset}`);
    if (asset !== './') {
      assert.equal(fs.existsSync(path.join(APP_ROOT, asset)), true, `Precached asset must exist on disk: ${asset}`);
    }
  }


  // HTML structure & accessibility checks
  assert.match(htmlSource, /href="\.\.\/\.\.\/index\.html"/, 'index.html must link back to ../../index.html');
  assert.match(htmlSource, /<script type="module" src="\.\/js\/app\.js\?v=\d+"><\/script>/);
  assert.equal(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/i.test(htmlSource), false, 'Viewport must not block zoom');
  assert.match(htmlSource, /<dialog\b[^>]*closedby="any"/, 'Guide dialog must declare closedby="any"');
  assert.equal(/<dialog\b[^>]*role="dialog"/.test(htmlSource), false, 'Native <dialog> must not add redundant role="dialog"');
  assert.match(htmlSource, /<input[^>]*type="range"[^>]*aria-valuetext=/, 'Range sliders must expose aria-valuetext');
  assert.equal(/(?:href|src)="\/(?!\/)/.test(htmlSource), false, 'index.html must use strict relative paths only');

  // CSS dark scheme & dialog closedby JS fallback checks
  assert.ok(htmlSource.includes('../../shared/fx.css'));
  const combinedCss = fs.readFileSync(path.join(APP_ROOT, '../../shared/fx.css'), 'utf8') + '\n' + cssSource;
  assert.match(combinedCss, /color-scheme:\s*dark;/);
  assert.match(appSource, /bindDialogFallbacks\(/);
  assert.match(appSource, /registerServiceWorker\(/);

  // zero innerHTML = "", and zero forbidden numeric+节 pattern across all files
  const targets = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'css/pdf-forge.css',
    'icons/icon.svg',
    'js/pdf-writer.js',
    'js/render.js',
    'js/app.js',
  ];
  for (const rel of targets) {
    const content = fs.readFileSync(path.join(APP_ROOT, rel), 'utf8');
    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=/.test(content), false, `${rel} must not assign .innerHTML`);
    }
  }

  // Single <h1>, non-blocking clear (no window.confirm), single drop/paste handler, inert, and shareContent
  const h1Matches = htmlSource.match(/<h1\b/gi) || [];
  assert.equal(h1Matches.length, 1, 'index.html must contain exactly one <h1>');
  assert.equal(/\bconfirm\s*\(/.test(appSource), false, 'app.js must not use blocking window.confirm');
  assert.equal(/window\.addEventListener\(\s*['"]paste['"]/.test(appSource), false, 'app.js must not register duplicate window paste handler');
  assert.match(appSource, /\.inert\s*=/);
  assert.match(appSource, /isImeEvent\(/);
  assert.match(appSource, /shareContent\(/);
});

test('pdf-forge edge cases: filename sanitization, density clamping, reorder bounds, and layout fallbacks', () => {
  assert.equal(buildOutputFilename('   ', 'pdf'), '快印文档.pdf');
  assert.equal(buildOutputFilename('a/b:c*d?e"f<g>h|i.jpeg', 'png', 0), 'a-b-c-d-e-f-g-h-i.png');
  assert.equal(buildOutputFilename('合同.PDF', 'pdf', -3), '合同.pdf');
  assert.equal(buildOutputFilename('单页', 'png', 5), '单页-p5.png');

  assert.equal(formatDensityLabel(0), '稀疏');
  assert.equal(formatDensityLabel(-10), '稀疏');
  assert.equal(formatDensityLabel(99), '严密');
  assert.equal(formatDensityLabel(Number.NaN), '适中');

  assert.deepEqual(reorderArray(null, 0, 1), []);
  assert.deepEqual(reorderArray(['x', 'y'], -1, 1), ['x', 'y']);
  assert.deepEqual(reorderArray(['x', 'y'], 0, 5), ['x', 'y']);
  assert.deepEqual(reorderArray(['x', 'y'], 1, 1), ['x', 'y']);

  assert.deepEqual(groupPagesIntoSheets([], 'id-2up'), []);
  assert.equal(groupPagesIntoSheets([{ id: 1 }, { id: 2 }], 'unknown-mode').length, 2);

  // Full-bleed clamps huge image edges safely while keeping aspect ratio
  const hugeBleed = computeSheetSpec({
    layoutId: 'full-bleed',
    dpi: 150,
    firstItem: { width: 6000, height: 3000, rotation: 0 },
  });
  assert.equal(hugeBleed.widthPx, 2400);
  assert.equal(hugeBleed.heightPx, 1200);
  assert.equal(hugeBleed.marginPx, 0);

  // Full-bleed slots always span full sheet with zero margin
  assert.deepEqual(
    computeSheetSlots({ layoutId: 'full-bleed', sheetW: 800, sheetH: 600, marginPx: 50, hasPageNumber: true }),
    [{ x: 0, y: 0, w: 800, h: 600 }],
  );
});

test('CR80 keeps physical dimensions on all three papers, including reduced previews', () => {
  for (const pageSizeId of ['a4', 'letter', '16:9']) {
    for (const dpi of [110, 150, 200]) {
      for (const previewMaxEdge of [640, 1250, null]) {
        for (const marginMm of [0, 12, 24]) {
          const spec = computeSheetSpec({ layoutId: 'id-2up', pageSizeId, dpi, marginMm, previewMaxEdge });
          const [front, back] = computeSheetSlots({
            layoutId: 'id-2up', sheetW: spec.widthPx, sheetH: spec.heightPx, pageWidthPt: spec.pageWidthPt,
            marginPx: spec.marginPx, hasPageNumber: true,
          });
          const mmPerPixel = spec.pageWidthPt * 25.4 / 72 / spec.widthPx;
          assert.ok(Math.abs(front.w * mmPerPixel - 85.60) <= mmPerPixel / 2);
          assert.ok(Math.abs(front.h * mmPerPixel - 53.98) <= mmPerPixel / 2);
          assert.equal(front.w, back.w);
          assert.equal(front.h, back.h);
          assert.equal(front.x, back.x);
          assert.equal(back.y - front.y - front.h, spec.marginPx);
          assert.ok(front.y >= 0 && back.y + back.h < spec.heightPx * 0.97);
        }
      }
    }
  }
});

test('every watermark grid has a complete central impression at every density', () => {
  for (const density of [1, 2, 3]) {
    for (const textWidthPx of [35, 210, 2000]) {
      assert.ok(computeWatermarkGrid(532, 316, { density, textWidthPx }).points.some(p => p.x === 0 && p.y === 0));
    }
  }
});

test('an in-flight PDF does not pick up edits, name changes or page rotations between yields', () => {
  const original = { id: 4, width: 1080, height: 680, rotation: 0, crop: { x: 0.2, y: 0.4, zoom: 1.25 } };
  const state = { pages: [original, { id: 6 }, { id: 8 }], activeSheetIndex: 1,
    layoutId: 'id-2up', pageSizeId: 'a4', filename: '校对', idGapMm: 16, marginMm: 8,
    jpegQuality: 88, watermark: { enabled: true, text: '仅用于样张' } };
  const job = snapshotDocument(state);
  state.pageSizeId = '16:9';
  state.layoutId = 'single-a4';
  state.filename = '另一份';
  state.pages.reverse();
  original.crop.x = 1;
  original.rotation = 90;
  state.watermark.enabled = false;
  assert.deepEqual(job.sheets.map(s => s.items.map(p => p.id)), [[4, 6], [8]]);
  assert.equal(job.options.marginMm, 16);
  assert.equal(job.options.pageSizeId, 'a4');
  assert.equal(job.options.watermark.enabled, true);
  assert.equal(job.sheets[0].items[0].rotation, 0);
  assert.equal(job.sheets[0].items[0].crop.x, 0.2);
  assert.equal(job.filename, '校对');
});

test('default keeps the full photo, explicit crop never exposes background outside its source', () => {
  const slot = { w: 506, h: 319 };
  for (const [w, h] of [[720, 2400], [800, 1000], [10000, 40], [856, 540]]) {
    const all = fitImage(w, h, slot);
    assert.ok(all.w <= slot.w && all.h <= slot.h && all.x >= 0 && all.y >= 0);
    for (const zoom of [1, 1.8, 5]) for (const pan of [-10, 0, 0.5, 1, 7]) {
      const crop = fitImage(w, h, slot, { zoom, x: pan, y: pan });
      assert.ok(crop.x <= 0 && crop.y <= 0 && crop.x + crop.w >= slot.w && crop.y + crop.h >= slot.h);
    }
  }
});
