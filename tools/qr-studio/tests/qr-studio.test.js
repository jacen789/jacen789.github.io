import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ECC_LEVELS,
  ALIGNMENT_POSITIONS,
  MAX_BYTES_BY_ECC,
  gfMul,
  gfPow,
  getRsGeneratorPoly,
  computeRsRemainder,
  getVersionSpec,
  computeFormatBits,
  computeVersionBits,
  shouldInvertMask,
  encodeQR,
  normalizeUrl,
  escapeWifiField,
  buildWifiPayload,
  buildVcardPayload,
  buildMailtoPayload,
  isSafeWebUrl,
  computeContrastRatio,
  checkScannability,
} from '../js/qr-encode.js';

import {
  DOT_STYLES,
  EYE_STYLES,
  COLOR_PRESETS,
  renderQrSvg,
  computeLayoutMetrics,
} from '../js/render.js';

import {
  STORAGE_KEY,
  MAX_HISTORY,
  createDefaultState,
  buildActivePayload,
  detectPayloadCategory,
  buildExportFilename,
  buildShareSummary,
  loadStorageState,
  saveStorageState,
  pushHistoryEntry,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

/**
 * Independent GF(256) polynomial evaluation C(x) using Horner's rule (independent from RS divider)
 * to confirm that every encoded RS block evaluates to 0 at all generator roots alpha^0..alpha^(e-1).
 */
function evalPolyGF256(coeffs, x) {
  let acc = 0;
  for (let i = 0; i < coeffs.length; i++) {
    acc = gfMul(acc, x) ^ coeffs[i];
  }
  return acc;
}

/**
 * Independent matrix round-trip reader:
 * Reads both format copies, unmasks non-function modules in ISO zigzag order, de-interleaves
 * Group 1 + Group 2 blocks, verifies EVERY block's RS syndromes == 0, and decodes UTF-8 Byte mode!
 */
function independentDecodeAndVerifyMatrix(qr) {
  const { size, version, ecc, mask, modules, isFunction } = qr;
  const spec = getVersionSpec(version, ecc);

  // 1. Verify both Format Info copies match expected BCH(15,5) value
  const expectedFmt = computeFormatBits(ecc, mask);
  let copy1 = 0;
  for (let i = 0; i <= 5; i++) copy1 |= modules[i][8] << i;
  copy1 |= modules[7][8] << 6;
  copy1 |= modules[8][8] << 7;
  copy1 |= modules[8][7] << 8;
  for (let i = 9; i < 15; i++) copy1 |= modules[8][14 - i] << i;

  let copy2 = 0;
  for (let i = 0; i < 8; i++) copy2 |= modules[8][size - 1 - i] << i;
  for (let i = 8; i < 15; i++) copy2 |= modules[size - 15 + i][8] << i;

  assert.equal(copy1, expectedFmt, `Format copy 1 mismatch on V${version}-${ecc}`);
  assert.equal(copy2, expectedFmt, `Format copy 2 mismatch on V${version}-${ecc}`);

  // 2. Read raw unmasked data + EC bits in zigzag order
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunction[r][c]) continue;
        let bit = modules[r][c];
        if (shouldInvertMask(mask, r, c)) bit ^= 1;
        bits.push(bit);
      }
    }
  }

  assert.ok(bits.length >= spec.totalCodewords * 8, 'Matrix must hold all total codewords');
  const interleaved = new Uint8Array(spec.totalCodewords);
  for (let i = 0; i < spec.totalCodewords; i++) {
    let val = 0;
    for (let b = 0; b < 8; b++) {
      val = (val << 1) | bits[i * 8 + b];
    }
    interleaved[i] = val;
  }

  // 3. De-interleave into dataBlocks and ecBlocks
  const dataBlocks = [];
  const ecBlocks = [];
  for (let b = 0; b < spec.numBlocks; b++) {
    const dLen = b < spec.numShortBlocks ? spec.shortBlockData : spec.longBlockData;
    dataBlocks.push(new Uint8Array(dLen));
    ecBlocks.push(new Uint8Array(spec.ecPerBlock));
  }

  let cursor = 0;
  for (let i = 0; i < spec.longBlockData; i++) {
    for (let b = 0; b < spec.numBlocks; b++) {
      if (i < dataBlocks[b].length) {
        dataBlocks[b][i] = interleaved[cursor++];
      }
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.numBlocks; b++) {
      ecBlocks[b][i] = interleaved[cursor++];
    }
  }
  assert.equal(cursor, spec.totalCodewords);

  // 4. Verify Reed-Solomon syndromes == 0 for every block and every root alpha^0..alpha^(e-1)
  for (let b = 0; b < spec.numBlocks; b++) {
    const codeword = new Uint8Array(dataBlocks[b].length + ecBlocks[b].length);
    codeword.set(dataBlocks[b], 0);
    codeword.set(ecBlocks[b], dataBlocks[b].length);
    for (let rootIdx = 0; rootIdx < spec.ecPerBlock; rootIdx++) {
      const syndrome = evalPolyGF256(codeword, gfPow(rootIdx));
      assert.equal(
        syndrome,
        0,
        `Non-zero RS syndrome on V${version}-${ecc} block ${b} root alpha^${rootIdx}`
      );
    }
  }

  // 5. Concatenate data blocks and decode Byte-mode UTF-8 payload
  const dataStream = new Uint8Array(spec.totalDataCodewords);
  let pos = 0;
  for (const blk of dataBlocks) {
    dataStream.set(blk, pos);
    pos += blk.length;
  }
  const dataBits = [];
  for (let i = 0; i < dataStream.length; i++) {
    for (let b = 7; b >= 0; b--) {
      dataBits.push((dataStream[i] >>> b) & 1);
    }
  }

  const readBits = (offset, len) => {
    let v = 0;
    for (let i = 0; i < len; i++) v = (v << 1) | dataBits[offset + i];
    return v;
  };

  const mode = readBits(0, 4);
  assert.equal(mode, 0b0100, 'Expected UTF-8 Byte mode (0100)');
  const charCount = readBits(4, spec.countBits);
  const outBytes = new Uint8Array(charCount);
  for (let i = 0; i < charCount; i++) {
    outBytes[i] = readBits(4 + spec.countBits + i * 8, 8);
  }
  return new TextDecoder().decode(outBytes);
}

// ==================== ISO-18004 Matrix & Structural Tests ====================

test('encodeQR produces exact matrix sizes V1 (21x21) through V10 (57x57) with valid finders, timing, dark module, alignment, and version info', () => {
  // Craft payloads whose byte lengths hit every version 1..10 at ECC M
  const targetLengths = [10, 20, 35, 55, 75, 95, 115, 140, 170, 200];

  targetLengths.forEach((len, idx) => {
    const expectedVersion = idx + 1;
    const payload = 'A'.repeat(len);
    const qr = encodeQR(payload, 'M');
    const expectedSize = 17 + 4 * expectedVersion;

    assert.equal(qr.version, expectedVersion, `Expected version ${expectedVersion} for ${len} bytes`);
    assert.equal(qr.size, expectedSize, `Expected ${expectedSize}x${expectedSize} for V${expectedVersion}`);
    assert.equal(qr.modules.length, expectedSize);
    assert.equal(qr.modules[0].length, expectedSize);

    // 1. Verify 7x7 finder patterns at all 3 corners
    const finderOrigins = [
      [0, 0],
      [0, qr.size - 7],
      [qr.size - 7, 0],
    ];
    for (const [r0, c0] of finderOrigins) {
      for (let dr = 0; dr < 7; dr++) {
        for (let dc = 0; dc < 7; dc++) {
          const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
          const expectedBit = dist <= 1 || dist === 3 ? 1 : 0;
          assert.equal(
            qr.modules[r0 + dr][c0 + dc],
            expectedBit,
            `Finder mismatch at V${qr.version} (${r0 + dr},${c0 + dc})`
          );
        }
      }
    }

    // 2. Verify alternating timing patterns on row 6 and col 6
    for (let i = 8; i < qr.size - 8; i++) {
      const expectedTiming = i % 2 === 0 ? 1 : 0;
      assert.equal(qr.modules[6][i], expectedTiming, `Row timing mismatch at V${qr.version} col ${i}`);
      assert.equal(qr.modules[i][6], expectedTiming, `Col timing mismatch at V${qr.version} row ${i}`);
    }

    // 3. Verify dark module at (4*v + 9, 8)
    assert.equal(qr.modules[4 * qr.version + 9][8], 1, `Dark module missing on V${qr.version}`);

    // 4. Verify alignment patterns on V2..V10
    const alignPos = ALIGNMENT_POSITIONS[qr.version];
    for (let i = 0; i < alignPos.length; i++) {
      for (let j = 0; j < alignPos.length; j++) {
        const overlapsFinder =
          (i === 0 && j === 0) ||
          (i === 0 && j === alignPos.length - 1) ||
          (i === alignPos.length - 1 && j === 0);
        if (overlapsFinder) continue;
        const ar = alignPos[i];
        const ac = alignPos[j];
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const expectedBit = Math.max(Math.abs(dr), Math.abs(dc)) !== 1 ? 1 : 0;
            assert.equal(
              qr.modules[ar + dr][ac + dc],
              expectedBit,
              `Alignment mismatch at V${qr.version} center (${ar},${ac})`
            );
          }
        }
      }
    }

    // 5. Verify exact ISO Annex D BCH(18,6) version info bits for V7..V10
    const knownVersionBits = {
      7: 0x07c94,
      8: 0x085bc,
      9: 0x09a99,
      10: 0x0a4d3,
    };
    if (qr.version >= 7) {
      assert.equal(computeVersionBits(qr.version), knownVersionBits[qr.version]);
      const vBits = knownVersionBits[qr.version];
      for (let i = 0; i < 18; i++) {
        const bit = (vBits >>> i) & 1;
        const a = qr.size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        assert.equal(qr.modules[a][b], bit, `Version info BL mismatch V${qr.version} bit ${i}`);
        assert.equal(qr.modules[b][a], bit, `Version info TR mismatch V${qr.version} bit ${i}`);
      }
    }

    // 6. Full independent round-trip RS syndrome & payload decode verification
    const decoded = independentDecodeAndVerifyMatrix(qr);
    assert.equal(decoded, payload);
  });
});

// ==================== Known ISO-18004 Reed-Solomon & Format Vector Tests ====================

test('ISO-18004 GF(256) RS generator polynomial, "HELLO WORLD" byte-mode codewords, and BCH format info match spec', () => {
  // Known V1-L 7-EC generator polynomial: [1, 127, 122, 154, 164, 11, 68, 117]
  assert.deepEqual([...getRsGeneratorPoly(7)], [1, 127, 122, 154, 164, 11, 68, 117]);

  // Known ISO format bits: M(00)+mask 0 => 0x5412, L(01)+mask 0 => 0x77c4
  assert.equal(computeFormatBits('M', 0), 0x5412);
  assert.equal(computeFormatBits('L', 0), 0x77c4);

  // Known ISO Annex I single-block V1-M RS remainder vector (alphanumeric "HELLO WORLD" data codewords)
  // Data codewords from ISO/IEC 18004 tutorial: [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]
  // Expected 10 EC codewords: [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]
  const isoData = new Uint8Array([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]);
  const isoExpectedEc = [196, 35, 39, 119, 235, 215, 231, 226, 93, 23];
  assert.deepEqual([...computeRsRemainder(isoData, 10)], isoExpectedEc);

  // Encode "HELLO WORLD" across all 4 ECC levels and verify 0 RS syndromes + exact decode
  for (const ecc of ECC_LEVELS) {
    const qr = encodeQR('HELLO WORLD', ecc);
    const decoded = independentDecodeAndVerifyMatrix(qr);
    assert.equal(decoded, 'HELLO WORLD');
  }
});

test('multi-block interleaving (Group 1 short + Group 2 long blocks) passes full RS syndrome & decode across L/M/Q/H', () => {
  // V5-Q (2 short + 2 long), V7-H (4 short + 1 long), V9-M (3 short + 2 long), V10-L (2 short + 2 long)
  const cases = [
    { ecc: 'Q', text: 'Q'.repeat(58), expectedVersion: 5 },
    { ecc: 'H', text: 'H'.repeat(62), expectedVersion: 7 },
    { ecc: 'M', text: 'M'.repeat(175), expectedVersion: 9 },
    { ecc: 'L', text: 'L'.repeat(271), expectedVersion: 10 },
    { ecc: 'H', text: 'X'.repeat(119), expectedVersion: 10 },
  ];

  for (const c of cases) {
    const qr = encodeQR(c.text, c.ecc);
    assert.equal(qr.version, c.expectedVersion);
    assert.equal(independentDecodeAndVerifyMatrix(qr), c.text);
  }
});

test('multi-byte UTF-8 Chinese encoding ("你好世界") and V10 capacity overflow boundaries work cleanly', () => {
  const cn = '你好世界';
  const qrM = encodeQR(cn, 'M');
  assert.equal(qrM.byteLength, 12);
  assert.equal(qrM.version, 1); // 12 <= 14 (V1-M byte capacity)
  assert.equal(independentDecodeAndVerifyMatrix(qrM), cn);

  const qrQ = encodeQR(cn, 'Q');
  assert.equal(qrQ.version, 2); // 12 > 11 (V1-Q), fits V2-Q (max 20)
  assert.equal(independentDecodeAndVerifyMatrix(qrQ), cn);

  // Exact V10 boundary checks
  assert.equal(MAX_BYTES_BY_ECC.L, 271);
  assert.equal(MAX_BYTES_BY_ECC.M, 213);
  assert.equal(MAX_BYTES_BY_ECC.Q, 151);
  assert.equal(MAX_BYTES_BY_ECC.H, 119);

  assert.throws(() => encodeQR('A'.repeat(272), 'L'), RangeError);
  assert.throws(() => encodeQR('A'.repeat(120), 'H'), RangeError);
  assert.throws(() => encodeQR('测试'.repeat(46), 'L'), RangeError); // 46*6 = 276 > 271 bytes
});

test('UTF-8 Chinese overflow throws RangeError cleanly at >271 bytes', () => {
  // Each Chinese char is 3 UTF-8 bytes: 90 chars = 270 bytes (ok), 91 chars = 273 bytes (overflow)
  const okCn = '星'.repeat(90);
  const qrOk = encodeQR(okCn, 'L');
  assert.equal(qrOk.version, 10);
  assert.equal(independentDecodeAndVerifyMatrix(qrOk), okCn);

  assert.throws(() => encodeQR('星'.repeat(91), 'L'), RangeError);
});

// ==================== Payload Builders & WCAG Contrast Tests ====================

test('buildWifiPayload escapes special chars (\\, ;, :, ,, ") and handles security & hidden flags', () => {
  assert.equal(escapeWifiField('My;Net:1\\2,3"x'), 'My\\;Net\\:1\\\\2\\,3\\"x');

  const wpa = buildWifiPayload({
    ssid: 'Studio;5G:Lab',
    password: 'p@ss\\word;1',
    security: 'WPA',
    hidden: true,
  });
  assert.equal(wpa, 'WIFI:T:WPA;S:Studio\\;5G\\:Lab;P:p@ss\\\\word\\;1;H:true;;');

  const openNet = buildWifiPayload({
    ssid: 'CafeGuest',
    password: 'ignored',
    security: 'nopass',
    hidden: false,
  });
  assert.equal(openNet, 'WIFI:T:nopass;S:CafeGuest;;');
});

test('normalizeUrl, buildVcardPayload, buildMailtoPayload, and isSafeWebUrl behave safely', () => {
  assert.equal(normalizeUrl('jacen789.github.io'), 'https://jacen789.github.io');
  assert.equal(normalizeUrl('https://jacen789.github.io/qr-studio/'), 'https://jacen789.github.io/qr-studio/');

  const vcard = buildVcardPayload({
    name: '林星河',
    org: '星码光学',
    phone: '+86-13800000000',
    email: 'lin@example.com',
    url: 'jacen789.github.io',
  });
  assert.ok(vcard.startsWith('BEGIN:VCARD\nVERSION:3.0\n'));
  assert.ok(vcard.includes('FN:林星河'));
  assert.ok(vcard.includes('ORG:星码光学'));
  assert.ok(vcard.includes('URL:https://jacen789.github.io'));
  assert.ok(vcard.endsWith('\nEND:VCARD'));

  const mail = buildMailtoPayload({
    to: 'studio@example.com',
    subject: '合作咨询',
    body: '你好',
  });
  assert.equal(mail, 'mailto:studio@example.com?subject=%E5%90%88%E4%BD%9C%E5%92%A8%E8%AF%A2&body=%E4%BD%A0%E5%A5%BD');

  assert.equal(isSafeWebUrl('https://jacen789.github.io/'), true);
  assert.equal(isSafeWebUrl('javascript:alert(1)'), false);
  assert.equal(isSafeWebUrl('data:text/html,hi'), false);
});

test('computeContrastRatio and checkScannability detect WCAG ratios, inverted dark themes, and emblem ECC advice', () => {
  assert.ok(Math.abs(computeContrastRatio('#000000', '#ffffff') - 21) < 0.01);
  assert.ok(Math.abs(computeContrastRatio('#ffffff', '#ffffff') - 1) < 0.01);

  const classic = checkScannability({ fg: '#0b0f17', bg: '#ffffff', ecc: 'M' });
  assert.equal(classic.level, 'excellent');
  assert.ok(classic.ratio > 18);
  assert.equal(classic.isInverted, false);
  assert.equal(classic.warnings.length, 0);

  const darkTheme = checkScannability({ fg: '#f4c375', bg: '#0b0f16', ecc: 'M' });
  assert.equal(darkTheme.isInverted, true);
  assert.equal(darkTheme.level, 'caution');
  assert.ok(darkTheme.warnings.some((w) => w.includes('反色')));

  const lowContrast = checkScannability({ fg: '#9ca3af', bg: '#ffffff', ecc: 'M' });
  assert.ok(lowContrast.ratio < 4.5);
  assert.ok(lowContrast.level === 'warn' || lowContrast.level === 'danger');

  const emblemWarn = checkScannability({ fg: '#0b0f17', bg: '#ffffff', hasEmblem: true, ecc: 'M' });
  assert.equal(emblemWarn.suggestEccH, true);
  assert.ok(emblemWarn.warnings.some((w) => w.includes('H (30%)')));
});

// ==================== Optical SVG Renderer Tests ====================

test('renderQrSvg produces valid SVG markup for all 4 dot styles x 3 eye styles, gradient, emblem, and escaped caption', () => {
  const qr = encodeQR('https://jacen789.github.io/qr-studio/', 'H');

  for (const dot of DOT_STYLES) {
    for (const eye of EYE_STYLES) {
      const svg = renderQrSvg(qr, {
        dotStyle: dot.id,
        eyeStyle: eye.id,
        fg: '#0c2a4d',
        bg: '#f0f8ff',
      });
      assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), `Missing svg root for ${dot.id}/${eye.id}`);
      assert.ok(svg.endsWith('</svg>'), `Missing closing svg tag for ${dot.id}/${eye.id}`);
      assert.ok(svg.includes('<path d="'), `Missing module path for ${dot.id}/${eye.id}`);
      assert.equal(svg.includes('NaN'), false, `Found NaN coordinates in ${dot.id}/${eye.id}`);
    }
  }

  // Verify gradient + center emblem + XML-escaped bottom caption card
  const styledSvg = renderQrSvg(qr, {
    dotStyle: 'rounded',
    eyeStyle: 'circle',
    fg: '#0b0f17',
    bg: '#ffffff',
    useGradient: true,
    emblem: '⚡',
    caption: '扫码连接 <Wi-Fi> & 访客',
    exportSize: 1024,
  });
  const metrics = computeLayoutMetrics(qr, { caption: '扫码连接 <Wi-Fi> & 访客', exportSize: 1024 });
  assert.ok(metrics.height > 1024);
  assert.ok(styledSvg.includes('id="qr-brass-ice"'));
  assert.ok(styledSvg.includes('url(#qr-brass-ice)'));
  assert.ok(styledSvg.includes('class="qr-emblem"'));
  assert.ok(styledSvg.includes('⚡'));
  assert.ok(styledSvg.includes('class="qr-caption"'));
  assert.ok(styledSvg.includes('&lt;Wi-Fi&gt; &amp; 访客'));
  assert.equal(styledSvg.includes('<Wi-Fi>'), false);
});

// ==================== App Helpers, History & Repo Asset Integrity ====================

test('app.js pure helpers manage payload building, categorization, export naming, and localStorage history cap', () => {
  const state = createDefaultState();
  assert.equal(buildActivePayload('url', { ...state.fields, url: 'example.com' }), 'https://example.com');
  assert.equal(detectPayloadCategory('WIFI:T:WPA;S:Lab;;'), 'Wi-Fi 配置');
  assert.equal(detectPayloadCategory('https://jacen789.github.io/'), '网址链接');
  assert.equal(buildExportFilename('wifi', '扫码连接 Wi-Fi', 'png'), 'qr-studio-扫码连接-wi-fi.png');

  // Mock storage round-trip + MAX_HISTORY cap (10)
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  let history = [];
  for (let i = 0; i < 14; i++) {
    history = pushHistoryEntry(history, {
      template: 'text',
      ecc: 'M',
      payload: `Entry #${i}`,
      fields: { plainText: `Entry #${i}` },
      style: { fg: '#0b0f17', bg: '#ffffff', dotStyle: 'square', eyeStyle: 'sharp' },
    });
  }
  assert.equal(history.length, MAX_HISTORY);
  assert.equal(history[0].payload, 'Entry #13');

  saveStorageState({ ...state, history }, mockStorage);
  assert.ok(mem.has(STORAGE_KEY));
  const restored = loadStorageState(mockStorage);
  assert.equal(restored.history.length, MAX_HISTORY);
  assert.equal(restored.history[0].payload, 'Entry #13');
});

test('qr-studio assets satisfy zero innerHTML="", cover.webp precache, and relative paths', () => {
  const files = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'css/qr-studio.css',
    'icons/icon.svg',
    'js/qr-encode.js',
    'js/render.js',
    'js/app.js',
  ];

  for (const rel of files) {
    const abs = path.join(APP_ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing file ${rel}`);
    const content = fs.readFileSync(abs, 'utf8');
    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=\s*(['"])\1/.test(content), false, `${rel} must not use .innerHTML = ""`);
    }
  }

  assert.ok(fs.existsSync(path.join(APP_ROOT, 'cover.webp')), 'cover.webp must be preserved');
  const swSrc = fs.readFileSync(path.join(APP_ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_PREFIX = 'qr-studio-';"));
  assert.ok(swSrc.includes("'./cover.webp'"));
  assert.equal(/\bcaches\.match\s*\(/.test(swSrc), false);

  for (const { fg, bg } of COLOR_PRESETS) assert.notEqual(fg, bg);
});

test('Wi-Fi passwords stay out of stored drafts, labels, history keys and payloads', () => {
  const state = createDefaultState();
  const secret = 'test-pass-42';
  Object.assign(state.fields, { wifiSsid: 'example', wifiPass: secret });
  const entry = { ...state, template: 'wifi', payload: buildActivePayload('wifi', state.fields) };
  assert.ok(entry.payload.includes(secret));
  state.history = pushHistoryEntry([], entry);
  assert.ok(!JSON.stringify(state.history).includes(secret));
  let data;
  const storage = { setItem: (_, v) => { data = v; }, getItem: () => data };
  state.history.push({ ...entry, history: undefined, sig: secret, label: secret });
  assert.ok(saveStorageState(state, storage));
  assert.ok(!data.includes(secret));
  assert.equal(loadStorageState(storage).history[0].fields.wifiSsid, 'example');
  assert.equal(state.fields.wifiPass, secret);
});

test('buildShareSummary redacts Wi-Fi passwords in both wifi template and raw WIFI: payloads', () => {
  const secret = 'UltraSecret#2026!';
  const state = createDefaultState();
  state.template = 'wifi';
  state.fields.wifiSsid = 'Studio_5G';
  state.fields.wifiPass = secret;
  state.style.caption = '访客无线网络';
  const payload = buildActivePayload('wifi', state.fields);
  assert.ok(payload.includes(secret));

  const summary = buildShareSummary(state, payload);
  assert.equal(summary.includes(secret), false, 'Wi-Fi password must never leak into share summary');
  assert.equal(summary.includes('P:'), false, 'Raw WIFI password field must not appear in share summary');
  assert.ok(summary.includes('Studio_5G'));
  assert.ok(summary.includes('访客无线网络'));

  // Raw WIFI: payload pasted under plain text template must also be redacted
  const textState = createDefaultState();
  textState.template = 'text';
  const rawWifiSummary = buildShareSummary(textState, `WIFI:T:WPA;S:Guest\\;Net;P:${secret};;`);
  assert.equal(rawWifiSummary.includes(secret), false);
  assert.ok(rawWifiSummary.includes('Guest;Net'));

  // Non-Wi-Fi URL template preserves safe URL
  const urlState = createDefaultState();
  assert.equal(buildShareSummary(urlState, 'https://jacen789.github.io/'), 'https://jacen789.github.io/');

  // Export filename uses 3 args (template, caption, ext) and never leaks password
  const pngName = buildExportFilename(state.template, state.style.caption, 'png');
  assert.ok(pngName.endsWith('.png'));
  assert.equal(pngName.includes(secret), false);
});

test('qr-studio uses closedby="any" dialog, tab aria-controls, single paste/drop handler, and redacted share', () => {
  const htmlSrc = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(APP_ROOT, 'js/app.js'), 'utf8');
  assert.match(htmlSrc, /<dialog\b[^>]*id="showcase"[^>]*closedby="any"/);
  assert.match(htmlSrc, /id="tab-generate"[^>]*aria-controls="panel-generate"/);
  assert.match(htmlSrc, /id="tab-decode"[^>]*aria-controls="panel-decode"/);
  assert.match(htmlSrc, /id="style-quiet"[^>]*aria-valuetext=/);
  assert.equal(/window\.addEventListener\(\s*['"]paste['"]/.test(appSrc), false, 'Must not register duplicate window paste listener');
  assert.match(appSrc, /bindDialogFallback\(\s*showcase\s*\)/);
  assert.match(appSrc, /buildShareSummary\(/);
  assert.match(appSrc, /buildExportFilename\(\s*state\.template\s*,\s*state\.style\.caption\s*,\s*'png'\s*\)/);
});
