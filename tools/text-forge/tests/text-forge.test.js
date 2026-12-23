import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import diff from '../../../shared/vendor/diff.esm.js';

import {
  DIFF_SAMPLES,
  CLEANER_SAMPLE,
  JSON_CSV_SAMPLE,
  computeLineDiff,
  computeInlineDiff,
  formatUnifiedDiff,
  analyzeTextStats,
  applyPanguSpacing,
  cleanText,
  extractEntities,
  applyBatchReplace,
  formatJson,
  sortJsonKeys,
  jsonToCsv,
  csvToJson,
  addUtf8Bom,
  encodeBase64Utf8,
  decodeBase64Utf8,
  encodeUrlSafe,
  decodeUrlSafe,
  escapeHtmlEntities,
  unescapeHtmlEntities,
  parseTimestamp,
  offsetTimestamp,
  detectDelimiter,
  sha256Hex,
  computeHashes,
} from '../js/engine.js';

import {
  STORAGE_KEY,
  createDefaultStorage,
  loadStorageState,
  saveStorageState,
  formatBytes,
  buildDownloadFilename,
  parseTabFromHash,
  resolveTextFileTab,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

// ==================== 1. Text Diff & Inline Word Diff ====================

test('computeLineDiff and computeInlineDiff accurately compute Myers line & inline differences', () => {
  const textA = ['第一行保持不变', '月费 299 元', '将被删除的行', '结尾行'].join('\n');
  const textB = ['第一行保持不变', '月费 399 元', '结尾行', '新增补充条款'].join('\n');

  const diff = computeLineDiff(textA, textB);
  assert.equal(diff.stats.unchanged, 2);
  assert.equal(diff.stats.removed, 2);
  assert.equal(diff.stats.added, 2);
  assert.equal(diff.stats.isIdentical, false);

  const replaceRow = diff.rows.find((r) => r.kind === 'replace');
  assert.ok(replaceRow, 'Should pair changed line into side-by-side replace row');
  assert.ok(replaceRow.left.segments.some((s) => s.type === 'delete' && s.text.includes('299')));
  assert.ok(replaceRow.right.segments.some((s) => s.type === 'insert' && s.text.includes('399')));

  // Inline diff direct check (Chinese + English mixed)
  const inline = computeInlineDiff('版本 v2.4.0 稳定发布', '版本 v2.5.1 正式发布');
  assert.equal(inline.left.map((s) => s.text).join(''), '版本 v2.4.0 稳定发布');
  assert.equal(inline.right.map((s) => s.text).join(''), '版本 v2.5.1 正式发布');
  assert.ok(inline.left.some((s) => s.type === 'delete' && s.text === '4'));
  assert.ok(inline.right.some((s) => s.type === 'insert' && s.text === '5'));

  // Ignore whitespace & ignore case toggles
  const wsDiff = computeLineDiff('  Hello   World  ', 'hello world', {
    ignoreWhitespace: true,
    ignoreCase: true,
  });
  assert.equal(wsDiff.stats.isIdentical, true);
  assert.equal(wsDiff.stats.unchanged, 1);

  // Unified diff format & built-in samples
  const udiff = formatUnifiedDiff(DIFF_SAMPLES[0].textA, DIFF_SAMPLES[0].textB);
  assert.ok(udiff.startsWith('--- a/'));
  assert.ok(udiff.includes('+++ b/'));
  assert.ok(udiff.includes('@@ -'));
  assert.ok(udiff.includes('\n-'));
  assert.ok(udiff.includes('\n+'));
  assert.equal(formatUnifiedDiff('same\nline', 'same\nline'), '');
});

// ==================== 2. Word Count Telemetry & Cleaner Engine ====================

test('analyzeTextStats counts mixed Chinese, English words, lines, paragraphs, bytes & reading time', () => {
  const sample = '你好世界 Hello world!\n\n第二段包含 TextForge 和 2026 🚀';
  const stats = analyzeTextStats(sample);

  assert.equal(stats.cjkChars, 10); // 你好世界(4) + 第二段包含(5) + 和(1)
  assert.equal(stats.englishWords, 3); // Hello, world, TextForge
  assert.equal(stats.lines, 3);
  assert.equal(stats.paragraphs, 2);
  assert.ok(stats.netChars < stats.totalChars);
  assert.equal(stats.utf8Bytes, Buffer.byteLength(sample, 'utf8'));
  assert.ok(stats.readTimeSeconds >= 1);

  const emptyStats = analyzeTextStats('');
  assert.equal(emptyStats.totalChars, 0);
  assert.equal(emptyStats.lines, 0);
  assert.equal(emptyStats.paragraphs, 0);
  assert.equal(emptyStats.utf8Bytes, 0);
  assert.equal(emptyStats.readTimeText, '0 秒');
});

test('cleanText handles dedup, empty lines, sorting, fullwidth->halfwidth, Pangu spacing, case, extractors & regex replace', () => {
  // Remove empty lines
  assert.equal(cleanText('a\n\n  \nb\n', 'remove-empty-lines'), 'a\nb');

  // Dedup preserving first-seen order
  assert.equal(cleanText('beta\nalpha\nbeta\ngamma\nalpha', 'dedupe-lines'), 'beta\nalpha\ngamma');

  // Trim lines
  assert.equal(cleanText('  foo  \n\tbar\t', 'trim-lines'), 'foo\nbar');

  // Sorting
  assert.equal(cleanText('c\na\nb', 'sort-asc'), 'a\nb\nc');
  assert.equal(cleanText('c\na\nb', 'sort-desc'), 'c\nb\na');
  assert.equal(cleanText('longline\na\nmid', 'sort-length'), 'a\nmid\nlongline');

  // Fullwidth to halfwidth
  assert.equal(
    cleanText('价格：１２８０元，含（税）！　测试。', 'fullwidth-to-halfwidth'),
    '价格:1280元,含(税)! 测试.'
  );

  // Pangu spacing (盘古之白) + idempotency
  const panguOnce = applyPanguSpacing('本周完成TextForge离线文本台v1.0开发，支持100%纯前端运行！');
  assert.equal(panguOnce, '本周完成 TextForge 离线文本台 v1.0 开发，支持 100% 纯前端运行！');
  assert.equal(cleanText(panguOnce, 'pangu-spacing'), panguOnce);

  // Case transforms
  assert.equal(cleanText('hello Text Forge', 'to-upper'), 'HELLO TEXT FORGE');
  assert.equal(cleanText('HELLO Text Forge', 'to-lower'), 'hello text forge');
  assert.equal(cleanText("hello WORLD don't text_forge", 'to-title'), "Hello World Don't Text_Forge");

  // Entity extractors on CLEANER_SAMPLE
  const urls = extractEntities(CLEANER_SAMPLE, 'urls');
  assert.deepEqual(urls, [
    'https://jacen789.github.io/tools/text-forge/',
    'https://example.com/docs?lang=zh',
  ]);
  const emails = extractEntities(CLEANER_SAMPLE, 'emails');
  assert.deepEqual(emails, ['lin.dev@example.com', 'ops-team@example.org']);
  const phones = extractEntities(CLEANER_SAMPLE, 'phones');
  assert.deepEqual(phones, ['13800138000', '+86 13912345678']);

  // Batch find & replace (literal + regex + invalid regex)
  const lit = applyBatchReplace('foo FOO bar', 'foo', 'baz', { useRegex: false, caseSensitive: false });
  assert.equal(lit.ok, true);
  assert.equal(lit.matchCount, 2);
  assert.equal(lit.result, 'baz baz bar');

  const reg = applyBatchReplace('order-102 order-205', 'order-(\\d+)', '#$1', { useRegex: true });
  assert.equal(reg.ok, true);
  assert.equal(reg.matchCount, 2);
  assert.equal(reg.result, '#102 #205');

  const badReg = applyBatchReplace('abc', '[unclosed', 'x', { useRegex: true });
  assert.equal(badReg.ok, false);
  assert.ok(badReg.error.length > 0);
});

// ==================== 3. JSON / CSV RFC 4180 Round-Trip & Error Diagnostics ====================

test('formatJson formats, minifies, recursively sorts keys, and pinpoints syntax error line & column', () => {
  const raw = '{"z":1,"a":{"d":4,"b":2}}';
  const sorted = formatJson(raw, { indent: 2, sortKeys: true });
  assert.equal(sorted.ok, true);
  assert.deepEqual(Object.keys(sorted.parsed), ['a', 'z']);
  assert.deepEqual(Object.keys(sorted.parsed.a), ['b', 'd']);
  assert.deepEqual(sortJsonKeys([{ b: 1, a: 2 }]), [{ a: 2, b: 1 }]);

  const minified = formatJson(JSON_CSV_SAMPLE, { minify: true });
  assert.equal(minified.ok, true);
  assert.equal(minified.formatted.includes('\n'), false);

  const broken = '{\n  "name": "Text Forge",\n  "count": 42\n  "missingComma": true\n}';
  const errRes = formatJson(broken);
  assert.equal(errRes.ok, false);
  assert.ok(errRes.error.line >= 3, `Expected error line >= 3, got ${errRes.error.line}`);
  assert.ok(errRes.error.column >= 1);
  assert.ok(errRes.error.snippet.includes('^'));
});

test('jsonToCsv and csvToJson perform lossless RFC 4180 round-trip with commas, quotes, newlines & UTF-8 BOM', () => {
  const original = [
    {
      id: 'R-01',
      title: '轨道钛金, "旗舰版"',
      notes: '第一行说明\n第二行带"引号", 和逗号',
      empty: '',
    },
    {
      id: 'R-02',
      title: '纯文本常规条目',
      notes: '无特殊符号',
      empty: 'OK',
    },
  ];

  const csvRes = jsonToCsv(original);
  assert.equal(csvRes.ok, true);
  assert.equal(csvRes.rowCount, 2);
  assert.equal(csvRes.colCount, 4);
  assert.ok(csvRes.csv.includes('"轨道钛金, ""旗舰版"""'));

  // Add Excel UTF-8 BOM and verify csvToJson strips BOM cleanly on round-trip
  const withBom = addUtf8Bom(csvRes.csv);
  assert.equal(withBom.charCodeAt(0), 0xfeff);
  assert.equal(addUtf8Bom(withBom), withBom, 'addUtf8Bom must be idempotent');

  const back = csvToJson(withBom, { inferTypes: false });
  assert.equal(back.ok, true);
  assert.deepEqual(back.data, original);

  // Type inference check
  const typed = csvToJson('name,price,active\n键盘,689,true\n鼠标,0,false', { inferTypes: true });
  assert.equal(typed.ok, true);
  assert.deepEqual(typed.data, [
    { name: '键盘', price: 689, active: true },
    { name: '鼠标', price: 0, active: false },
  ]);

  // Unterminated quote error check
  const badCsv = 'a,b\n"unterminated,2';
  const badRes = csvToJson(badCsv);
  assert.equal(badRes.ok, false);
  assert.ok(badRes.error.includes('引号'));
});

// ==================== 4. UTF-8 Base64, URL, HTML, Timestamp & SHA-256 ====================

test('UTF-8 Base64, URL, and HTML entity codecs round-trip Chinese and emoji losslessly', () => {
  const chineseText = '全能文本台 Text Forge · 100% 本地离线 🚀 中文测试';
  const b64 = encodeBase64Utf8(chineseText);
  assert.equal(b64, Buffer.from(chineseText, 'utf8').toString('base64'));
  assert.equal(decodeBase64Utf8(b64), chineseText);

  // URL-safe & unpadded Base64 tolerance
  const urlSafeNoPad = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(decodeBase64Utf8(urlSafeNoPad), chineseText);
  assert.equal(decodeBase64Utf8(''), '');
  assert.throws(() => decodeBase64Utf8('!!!not-base64!!!'));

  // URL codec
  const urlSrc = '关键词=中文 空格&a=1+2';
  const urlEnc = encodeUrlSafe(urlSrc);
  assert.ok(urlEnc.includes('%E4%B8%AD%E6%96%87'));
  assert.equal(decodeUrlSafe(urlEnc), urlSrc);
  assert.throws(() => decodeUrlSafe('%E0%A4%A'));

  // HTML entities
  const htmlSrc = `<div data-x="1 & 2">'全能文本台'</div>`;
  const escaped = escapeHtmlEntities(htmlSrc);
  assert.equal(escaped, '&lt;div data-x=&quot;1 &amp; 2&quot;&gt;&#39;全能文本台&#39;&lt;/div&gt;');
  assert.equal(unescapeHtmlEntities(escaped), htmlSrc);
  assert.equal(unescapeHtmlEntities('&#x4E2D;&#25991;'), '中文');
});

test('parseTimestamp converts Unix seconds, milliseconds, microseconds, ISO-8601 and local dates', () => {
  const fixedNow = Date.UTC(2026, 11, 18, 18, 0, 0);

  // 10-digit Unix seconds
  const secRes = parseTimestamp('1700000000', { nowMs: fixedNow });
  assert.equal(secRes.ok, true);
  assert.equal(secRes.detectedUnit, 's');
  assert.equal(secRes.seconds, 1700000000);
  assert.equal(secRes.ms, 1700000000000);
  assert.equal(secRes.isoUtc, '2023-11-14T22:13:20.000Z');

  // 13-digit Unix milliseconds
  const msRes = parseTimestamp('1700000000123', { nowMs: fixedNow });
  assert.equal(msRes.ok, true);
  assert.equal(msRes.detectedUnit, 'ms');
  assert.equal(msRes.ms, 1700000000123);
  assert.equal(msRes.isoUtc, '2023-11-14T22:13:20.123Z');

  // ISO-8601 UTC string
  const isoRes = parseTimestamp('2026-12-18T18:05:00Z', { nowMs: fixedNow });
  assert.equal(isoRes.ok, true);
  assert.equal(isoRes.detectedUnit, 'date');
  assert.equal(isoRes.isoUtc, '2026-12-18T18:05:00.000Z');

  // Local space-separated datetime
  const localRes = parseTimestamp('2026-12-18 09:30:45', { nowMs: fixedNow });
  assert.equal(localRes.ok, true);
  assert.equal(localRes.localDate, '2026-12-18');
  assert.equal(localRes.localTime, '09:30:45');

  // Invalid input
  const badTs = parseTimestamp('not-a-timestamp');
  assert.equal(badTs.ok, false);
});

test('sha256Hex matches canonical NIST FIPS 180-4 test vectors and Web Crypto API', async () => {
  assert.equal(
    sha256Hex(''),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  );
  assert.equal(
    sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  assert.equal(
    sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'
  );

  // Verify Chinese UTF-8 parity between pure-JS sha256Hex and native Web Crypto computeHashes
  const utf8Sample = '全能文本台 · TEXT FORGE 2026 🚀';
  const hashes = await computeHashes(utf8Sample);
  assert.equal(hashes.sha256, sha256Hex(utf8Sample));
  assert.equal(hashes.sha1.length, 40);
  assert.equal(hashes.sha512.length, 128);
});

// ==================== 5. App Storage & Utility Helpers ====================

test('app.js storage persistence under text_forge_v1 and helper utilities work cleanly in Node', () => {
  assert.equal(STORAGE_KEY, 'text_forge_v1');

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };

  assert.deepEqual(loadStorageState(mockStorage), createDefaultStorage());

  saveStorageState(
    {
      activeTab: 'json-csv',
      diffView: 'unified',
      diffIgnoreWs: true,
      diffIgnoreCase: true,
      csvUtf8Bom: false,
      csvInferTypes: false,
      codecMode: 'url',
      hashUppercase: true,
    },
    mockStorage
  );

  const loaded = loadStorageState(mockStorage);
  assert.equal(loaded.activeTab, 'json-csv');
  assert.equal(loaded.diffView, 'unified');
  assert.equal(loaded.diffIgnoreWs, true);
  assert.equal(loaded.csvUtf8Bom, false);
  assert.equal(loaded.codecMode, 'url');
  assert.equal(loaded.hashUppercase, true);

  // Resilient against malformed localStorage JSON
  store.set(STORAGE_KEY, '{broken');
  assert.deepEqual(loadStorageState(mockStorage), createDefaultStorage());

  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.match(buildDownloadFilename('text-forge', 'csv'), /^text-forge-\d{8}-\d{4}\.csv$/);
});

// ==================== 6. Static Hygiene, Modern Web Guidance & SW Compliance ====================

test('text-forge assets satisfy zero innerHTML="", SW precache, and Modern Web Guidance', () => {
  const expectedFiles = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'css/text-forge.css',
    'icons/icon.svg',
    'js/engine.js',
    'js/app.js',
  ];

  assert.ok(fs.existsSync(path.join(APP_ROOT, 'cover.webp')), 'cover.webp must be preserved');

  for (const rel of expectedFiles) {
    const abs = path.join(APP_ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing file: ${rel}`);
    const content = fs.readFileSync(abs, 'utf8');
    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=\s*(['"])\1/.test(content), false, `${rel} must not use .innerHTML = ""`);
      assert.equal(/\.innerHTML\s*=/.test(content), false, `${rel} must not assign .innerHTML`);
    }
  }

  // index.html compliance
  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'));
  assert.ok(html.includes('<meta name="color-scheme" content="light dark">'));
  assert.ok(html.includes('role="tablist"'));
  assert.ok(html.includes('aria-selected="true"'));
  assert.ok(html.includes('hidden="until-found"'));
  assert.ok(html.includes('role="region"'));
  assert.ok(html.includes('<table id="csv-preview-table"'));
  assert.ok(html.includes('closedby="any"'));
  assert.match(html, /src="\.\/js\/app\.js\?v=\d+"/);
  assert.equal(/maximum-scale\s*=\s*1|user-scalable\s*=\s*no/i.test(html), false, 'Viewport must not block zoom');
  assert.equal(/(?:href|src)=["']\/(?!\/)/.test(html), false, 'index.html must not use root-absolute paths');

  // CSS Modern Web Guidance compliance (shared/fx.css + local stylesheet)
  assert.ok(html.includes('../../shared/fx.css'));
  const css = fs.readFileSync(path.join(APP_ROOT, '../../shared/fx.css'), 'utf8') + '\n' + fs.readFileSync(path.join(APP_ROOT, 'css/text-forge.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark;'));
  assert.ok(css.includes('@property --fade-start'));
  assert.ok(css.includes('@property --fade-end'));
  assert.ok(css.includes('border-block-end: 3px solid var(--brass);'));
  assert.ok(css.includes('container-type: inline-size;'));
  assert.ok(css.includes('@container (width < 460px)'));
  assert.ok(css.includes('dialog:modal'));
  assert.ok(css.includes('dialog)::backdrop') || css.includes('dialog::backdrop'));
  assert.ok(css.includes('overscroll-behavior: contain;'));

  // app.js accessibility, dialog fallback & SW compliance
  const appJs = fs.readFileSync(path.join(APP_ROOT, 'js/app.js'), 'utf8');
  assert.ok(appJs.includes('bindDialogFallbacks('));
  assert.ok(appJs.includes("if (typeof window !== 'undefined' && typeof document !== 'undefined')"));
  assert.ok(appJs.includes('registerServiceWorker('));
  assert.ok(appJs.includes('bindTablist('));

  // Service Worker compliance
  const swSrc = fs.readFileSync(path.join(APP_ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_PREFIX = 'text-forge-';"));
  assert.equal(/\bcaches\.match\s*\(/.test(swSrc), false, 'sw.js must not use unscoped caches.match()');
  for (const precached of [
    "'./'",
    "'./index.html'",
    "'./manifest.webmanifest'",
    "'./cover.webp'",
    "'./icons/icon.svg'",
    "'./css/text-forge.css'",
    "'./js/engine.js'",
    "'./js/app.js'",
    "'./js/worker.js'",
  ]) {
    assert.ok(swSrc.includes(precached), `sw.js must precache ${precached}`);
  }

  // Manifest compliance
  const manifest = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.icons[0].src, './icons/icon.svg');
});

test('CSV import keeps colliding headers, extra columns and large identifiers', () => {
  const result = csvToJson('id,id,id_2,__proto__\n9007199254740993,2,3,value,4.5', { inferTypes: true });
  assert.equal(new Set(result.headers).size, 5);
  assert.deepEqual(Object.values(JSON.parse(result.json)[0]), ['9007199254740993', 2, 3, 'value', 4.5]);
  assert.equal(Object.getPrototypeOf(result.data[0]), Object.prototype);
  assert.deepEqual(csvToJson('x,x\na,b').headers, ['x', 'x_2']);
});

test('JSON sorting and sparse CSV export only use own fields', () => {
  const raw = '{"__proto__":{"name":"test"},"constructor":"x"}';
  assert.deepEqual(sortJsonKeys(JSON.parse(raw)), JSON.parse(raw));
  assert.deepEqual(jsonToCsv([JSON.parse(raw), {}]).rows[1], ['', '']);
});

test('CSV preserves explicit empty records but ignores trailing blank lines', () => {
  assert.deepEqual(csvToJson('a,b\r\n,\r\n\r\n').rows, [['', '']]);
  assert.deepEqual(csvToJson('a\n""').rows, [['']]);
  const values = [{ name: 'first' }, { name: '' }];
  assert.deepEqual(csvToJson(jsonToCsv(values).csv).data, values);
});

test('formatJson preserves leading blank lines and indentation when reporting syntax error line/column', () => {
  const withLeadingBlanks = '\n\n{\n  "name": "Text Forge",\n  "count": 42\n  "missingComma": true\n}';
  const errRes = formatJson(withLeadingBlanks);
  assert.equal(errRes.ok, false);
  assert.equal(errRes.error.line, 6);
  assert.equal(errRes.error.column, 3);
  assert.ok(errRes.error.snippet.startsWith('6 | '));

  const leadingBlankAndSpaces = '\n\n    {"a": 1 "b": 2}';
  const spaceErr = formatJson(leadingBlankAndSpaces);
  assert.equal(spaceErr.ok, false);
  assert.equal(spaceErr.error.line, 3);
  assert.equal(spaceErr.error.column, 13);
  assert.ok(spaceErr.error.snippet.startsWith('3 | '));
});

test('decodeBase64Utf8 rejects malformed mid-string or invalid "=" padding', () => {
  assert.equal(decodeBase64Utf8('YQ=='), 'a');
  assert.equal(decodeBase64Utf8('YQ'), 'a');
  for (const bad of ['YQ==YQ==', 'abc=defg', 'Y=Q==', 'YQ=A', 'YQ=', '====', 'YQ===']) {
    assert.throws(() => decodeBase64Utf8(bad), `Expected Base64 error for "${bad}"`);
  }
});

test('parseTimestamp rejects invalid H/M/S rollover and preserves 19-digit nanosecond precision', () => {
  for (const invalid of [
    '2026-12-18 25:99:99',
    '2026-12-18 01:99:99',
    '2026-12-18 24:00:00',
    '2026-12-18 12:60:00',
    '2026-12-18 12:00:60',
    '2026-12-18T25:99:99Z',
    '2026-02-30T10:00:00Z',
  ]) {
    const res = parseTimestamp(invalid);
    assert.equal(res.ok, false, `Expected parseTimestamp to reject "${invalid}"`);
  }

  // 19-digit nanosecond string precision without IEEE-754 rounding loss
  const ns1 = parseTimestamp('1700000000123456789');
  assert.equal(ns1.ok, true);
  assert.equal(ns1.detectedUnit, 'ns');
  assert.equal(ns1.seconds, 1700000000);
  assert.equal(ns1.ms, 1700000000123);
  assert.equal(ns1.nanoseconds, '1700000000123456789');
  assert.equal(ns1.isoUtc, '2023-11-14T22:13:20.123456789Z');

  // IEEE-754 trap: Number('1700000000999999999') rounds to 1700000001000000000 (+1 second!)
  const nsTrap = parseTimestamp('1700000000999999999');
  assert.equal(nsTrap.ok, true);
  assert.equal(nsTrap.detectedUnit, 'ns');
  assert.equal(nsTrap.seconds, 1700000000);
  assert.equal(nsTrap.ms, 1700000000999);
  assert.equal(nsTrap.nanoseconds, '1700000000999999999');
  assert.equal(nsTrap.isoUtc, '2023-11-14T22:13:20.999999999Z');
});

test('text-forge persists paperMode, parses tab hashes, and exposes tab aria-controls and hash status live region', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };
  saveStorageState({ ...createDefaultStorage(), paperMode: false }, mockStorage);
  assert.equal(loadStorageState(mockStorage).paperMode, false);

  assert.equal(parseTabFromHash('#tab=encode'), 'encode');
  assert.equal(parseTabFromHash('#tab=JSON-CSV'), 'json-csv');
  assert.equal(parseTabFromHash('#tab=unknown'), null);

  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  for (const panelId of ['panel-diff', 'panel-cleaner', 'panel-json-csv', 'panel-encode']) {
    assert.ok(html.includes(`aria-controls="${panelId}"`), `missing aria-controls="${panelId}"`);
  }
  assert.match(html, /id="hash-compare-status"[^>]*aria-live="polite"/);
});

test('text-forge resolveTextFileTab routes CSV/TSV/JSON to json-csv and text to cleaner with handoffReceive wired', () => {
  assert.equal(resolveTextFileTab('sales.csv'), 'json-csv');
  assert.equal(resolveTextFileTab('metrics.TSV'), 'json-csv');
  assert.equal(resolveTextFileTab('config.json'), 'json-csv');
  assert.equal(resolveTextFileTab('notes.md'), 'cleaner');
  assert.equal(resolveTextFileTab('draft.txt'), 'cleaner');
  assert.equal(resolveTextFileTab(''), 'cleaner');

  const appSrc = fs.readFileSync(path.join(APP_ROOT, 'js/app.js'), 'utf8');
  assert.ok(appSrc.includes("handoffReceive('text-forge')"), 'app.js must wire handoffReceive("text-forge")');
});


test('complete patches apply to the actual source, including EOF changes and empty inputs', () => {
  for (const [left, right] of [
    ['', '第一行'], ['空白\n', ''], ['hello', 'hello\n'], ['hello\n', 'hello'],
    ['\n\nx\n', 'x\n\n'], ['A  b\n结束', 'a b\n结束了'], ['a\nb\n', 'a\nc\n'],
  ]) {
    for (const context of [0, 3]) {
      const patch = formatUnifiedDiff(left, right, { ignoreCase: true, context });
      assert.equal(diff.applyPatch(left, patch), right);
    }
  }
});

test('formatting and CSV conversion preserve long JSON numbers even inside nested values', () => {
  const source = '[{"z":9007199254740993123,"n":1.234567890123456789,"a":[-0,1e400,-99999999999999999]}]';
  const sorted = formatJson(source, { sortKeys: true, minify: true });
  if (typeof JSON.rawJSON !== 'function') {
    assert.equal(sorted.ok, false);
    assert.match(sorted.error.message, /长编号/);
    return;
  }
  assert.equal(sorted.formatted, '[{"a":[-0,1e400,-99999999999999999],"n":1.234567890123456789,"z":9007199254740993123}]');
  assert.equal(sorted.stats.depth, 3);
  assert.deepEqual(jsonToCsv(source).rows[0], ['9007199254740993123', '1.234567890123456789', '[-0,1e400,-99999999999999999]']);
  assert.deepEqual(jsonToCsv('[9007199254740993123,2]').rows, [['9007199254740993123'], ['2']]);
});

test('detects TSV and quoted CSV delimiters without coercing identifiers or precise decimals', () => {
  const tsv = '编号\t姓名\t费用\n002\t沙沙\t0.1234567890123456789';
  assert.equal(detectDelimiter(tsv), '\t');
  assert.equal(detectDelimiter('x,y', 'data.TSV'), '\t');
  assert.equal(detectDelimiter('a;b\n"tt,ff";gg'), ';');
  assert.equal(detectDelimiter('a,b\n"tt;ff",gg'), ',');
  const res = csvToJson(tsv, { delimiter: detectDelimiter(tsv), inferTypes: true });
  assert.deepEqual(res.data, [{ 编号: '002', 姓名: '沙沙', 费用: '0.1234567890123456789' }]);
});

test('day offsets, fractional instants and pre-epoch times round-trip to the nanosecond', () => {
  const late = parseTimestamp('1704067200123456789');
  assert.equal(offsetTimestamp(late, -86400), '1703980800123456789');
  assert.equal(offsetTimestamp(parseTimestamp('bad input'), 30), null);
  for (const value of ['1704067200.123456789', '-0.000000001', '2024-01-01T00:00:00.999999999Z',
    '2024-01-01 08:00:01.999888777', '99999999999', '100000000000000000']) {
    const info = parseTimestamp(value);
    assert.equal(info.ok, true, value);
    const shifted = parseTimestamp(offsetTimestamp(info, -1));
    assert.equal(BigInt(shifted.nanoseconds), BigInt(info.nanoseconds) - 1000000000n, value);
  }
  assert.equal(parseTimestamp('1970-01-01T00:00:00.000000001Z').nanoseconds, '1');
  assert.equal(parseTimestamp('1704067200.1234567891').ok, false);
  assert.equal(parseTimestamp('-0.000000001').isoUtc, '1969-12-31T23:59:59.999999999Z');
  assert.equal(parseTimestamp('0099-01-01T00:00:00Z').isoUtc, '0099-01-01T00:00:00.000Z');
});

test('preserves actual Unicode text including an initial BOM and non-BMP Han codepoints', () => {
  const text = '\uFEFF𠀀山川𠮷☕';
  assert.equal(decodeBase64Utf8(encodeBase64Utf8(text)), text);
  assert.equal(analyzeTextStats(text).cjkChars, 4);
});

test('formatJson returns a repair hint and a bounded excerpt next to a late syntax error', () => {
  const text = '\n\n[{"备注":"' + '山'.repeat(50000) + '",}]';
  const { error } = formatJson(text);
  assert.equal(error.line, 3);
  assert.equal(error.column, text.length - 3);
  assert.match(error.hint, /逗号/);
  assert.ok(error.snippet.length < 180);
});
