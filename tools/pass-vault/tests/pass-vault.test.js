import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AMBIGUOUS_CHARS,
  ENVELOPE_PREFIX,
  PASSPHRASE_WORDS,
  PBKDF2_ITERATIONS,
  RFC_DEMO_TOTP_SECRET,
  RFC_DEMO_TOTP_URI,
  SAMPLE_PRIVACY_TEXT,
  randomInt,
  generatePassword,
  generatePasswordBatch,
  generatePassphrase,
  generatePassphraseBatch,
  auditPasswordStrength,
  redactSensitiveText,
  encryptEnvelope,
  decryptEnvelope,
  base32Decode,
  parseOtpAuthUri,
  hmacSha1,
  generateHotp,
  generateTotp,
} from '../js/crypto.js';

import {
  STORAGE_KEY,
  createDefaultPrefs,
  loadPrefs,
  savePrefs,
  formatTotpDisplay,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

// ==================== 1. CSPRNG Password & Passphrase Studio ====================

test('CSPRNG password generator enforces length, charsets, ambiguous-char exclusion, and batch creation', () => {
  for (let i = 0; i < 40; i++) {
    const v = randomInt(37);
    assert.ok(Number.isInteger(v) && v >= 0 && v < 37);
  }
  assert.throws(() => randomInt(0), RangeError);

  // Full charset guaranteed inclusion
  const pw = generatePassword({
    length: 20,
    uppercase: true,
    lowercase: true,
    digits: true,
    symbols: true,
    excludeAmbiguous: false,
  });
  assert.equal(pw.length, 20);
  assert.match(pw, /[A-Z]/);
  assert.match(pw, /[a-z]/);
  assert.match(pw, /[0-9]/);
  assert.match(pw, /[^A-Za-z0-9]/);

  // Ambiguous character exclusion (0O1lI) across large sample
  for (let i = 0; i < 50; i++) {
    const clean = generatePassword({
      length: 40,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: false,
      excludeAmbiguous: true,
    });
    assert.equal(clean.length, 40);
    for (const bad of AMBIGUOUS_CHARS) {
      assert.equal(clean.includes(bad), false, `Generated password must exclude ambiguous char "${bad}"`);
    }
  }

  // Length clamping (8..64) & single-charset mode
  assert.equal(generatePassword({ length: 3, uppercase: false, lowercase: false, digits: true, symbols: false }).length, 8);
  assert.equal(generatePassword({ length: 120, uppercase: true, lowercase: false, digits: false, symbols: false }).length, 64);

  // Rejects empty charset selection
  assert.throws(() =>
    generatePassword({ uppercase: false, lowercase: false, digits: false, symbols: false })
  );

  // Batch of 5
  const batch = generatePasswordBatch(5, { length: 16 });
  assert.equal(batch.length, 5);
  assert.equal(new Set(batch).size, 5, '5 CSPRNG 16-char passwords must be unique');
});

test('Curated passphrase wordlist has 512 unique clean words and generates configurable passphrases', () => {
  assert.equal(PASSPHRASE_WORDS.length, 512);
  assert.equal(new Set(PASSPHRASE_WORDS).size, 512, 'All 512 passphrase words must be unique');
  for (const w of PASSPHRASE_WORDS) {
    assert.match(w, /^[a-z]{3,10}$/, `Word "${w}" must be clean lowercase ASCII letters`);
  }

  const phrase = generatePassphrase({
    wordCount: 5,
    separator: '-',
    capitalize: true,
    includeNumber: true,
  });
  const tokens = phrase.split('-');
  assert.equal(tokens.length, 6, '5 words + 1 two-digit number = 6 hyphen-separated tokens');
  assert.equal(tokens.filter((t) => /^\d{2}$/.test(t)).length, 1);
  assert.equal(tokens.filter((t) => /^[A-Z][a-z]+$/.test(t)).length, 5);

  const lowerPhrase = generatePassphrase({
    wordCount: 4,
    separator: '_',
    capitalize: false,
    includeNumber: false,
  });
  const lowerTokens = lowerPhrase.split('_');
  assert.equal(lowerTokens.length, 4);
  for (const t of lowerTokens) {
    assert.match(t, /^[a-z]+$/);
  }

  const batch = generatePassphraseBatch(5, { wordCount: 5, separator: '.' });
  assert.equal(batch.length, 5);
  for (const p of batch) {
    assert.equal(p.split('.').length, 6);
  }
});

// ==================== 2. Live Entropy & Strength Auditor ====================

test('Password strength auditor grades empty, weak, sequential, strong, and military-grade passwords accurately', () => {
  const empty = auditPasswordStrength('');
  assert.equal(empty.tier, 'empty');
  assert.equal(empty.score, 0);
  assert.equal(empty.entropyBits, 0);

  const weakCommon = auditPasswordStrength('123456');
  assert.equal(weakCommon.tier, 'very-weak');
  assert.equal(weakCommon.tierLabel, '极弱');
  assert.equal(weakCommon.score, 1);
  assert.ok(weakCommon.warnings.some((w) => w.includes('弱口令')));

  const weakRepeat = auditPasswordStrength('aaaaaaaaaaaa');
  assert.equal(weakRepeat.tier, 'very-weak');
  assert.ok(weakRepeat.entropyBits < 20);

  const seqReport = auditPasswordStrength('abcd1234');
  assert.ok(seqReport.score <= 2, 'Sequential pattern should be graded weak or very-weak');

  const strong = auditPasswordStrength('K9#mP2!xQ7@v');
  assert.ok(strong.score >= 4, `Expected strong (>=4), got ${strong.score} (${strong.entropyBits} bits)`);
  assert.equal(strong.classes.uppercase, true);
  assert.equal(strong.classes.lowercase, true);
  assert.equal(strong.classes.digits, true);
  assert.equal(strong.classes.symbols, true);

  const military = auditPasswordStrength('R8$kL2#pW9@vN4!zT6^m');
  assert.equal(military.tier, 'military');
  assert.equal(military.tierLabel, '军工级');
  assert.equal(military.score, 5);
  assert.ok(military.entropyBits >= 120);
  assert.ok(military.crackTimeLabel.includes('138 亿年'));

  // Passphrase combinatorial entropy check (6 words * 9 bits + number > 60 bits)
  const pp = generatePassphrase({ wordCount: 7, separator: '-', capitalize: true, includeNumber: true });
  const ppAudit = auditPasswordStrength(pp, { mode: 'passphrase', wordCount: 7, wordlistSize: 512, includeNumber: true });
  assert.ok(ppAudit.entropyBits >= 70 && ppAudit.entropyBits <= 75, `Unexpected passphrase entropy: ${ppAudit.entropyBits}`);
  assert.equal(ppAudit.tier, 'strong');
});

// ==================== 3. 1-Click Privacy Redactor ====================

test('Privacy redactor detects and masks phone, ID card, bank card, email, and IPv4 cleanly in both modes', () => {
  // Exact keep-ends format checks
  const sampleLine = [
    '手机: 13812345678',
    '身份证: 110101199001011234',
    '银行卡: 6222 0210 0112 8899',
    '邮箱: zhang@example.com',
    '内网: 192.168.1.42',
  ].join(' | ');

  const keepEnds = redactSensitiveText(sampleLine, { mode: 'keep-ends' });
  assert.equal(keepEnds.counts.phone, 1);
  assert.equal(keepEnds.counts.idCard, 1);
  assert.equal(keepEnds.counts.bankCard, 1);
  assert.equal(keepEnds.counts.email, 1);
  assert.equal(keepEnds.counts.ipv4, 1);
  assert.equal(keepEnds.counts.total, 5);
  assert.ok(keepEnds.redactedText.includes('138****5678'));
  assert.ok(keepEnds.redactedText.includes('110101********1234'));
  assert.ok(keepEnds.redactedText.includes('6222 **** **** 8899'));
  assert.ok(keepEnds.redactedText.includes('z***@example.com'));
  assert.ok(keepEnds.redactedText.includes('192.168.***.***'));

  // Full asterisk replacement mode
  const fullMask = redactSensitiveText(sampleLine, { mode: 'full' });
  assert.equal(fullMask.counts.total, 5);
  assert.equal(fullMask.redactedText.includes('138'), false);
  assert.equal(fullMask.redactedText.includes('110101'), false);
  assert.equal(fullMask.redactedText.includes('6222'), false);
  assert.equal(fullMask.redactedText.includes('example.com'), false);
  assert.equal(fullMask.redactedText.includes('192.168'), false);

  // Built-in SAMPLE_PRIVACY_TEXT covers all 5 PII types
  const sampleRes = redactSensitiveText(SAMPLE_PRIVACY_TEXT, { mode: 'keep-ends' });
  assert.ok(sampleRes.counts.phone >= 2);
  assert.ok(sampleRes.counts.idCard >= 1);
  assert.ok(sampleRes.counts.bankCard >= 2);
  assert.ok(sampleRes.counts.email >= 2);
  assert.ok(sampleRes.counts.ipv4 >= 2);

  // Non-overlapping priority: numeric email should be masked as email, not phone
  const numericEmail = redactSensitiveText('联系 13812345678@example.com 确认');
  assert.equal(numericEmail.counts.email, 1);
  assert.equal(numericEmail.counts.phone, 0);
  assert.equal(numericEmail.redactedText, '联系 1***@example.com 确认');

  // Category disabling
  const noPhone = redactSensitiveText('手机 13812345678 邮箱 a@b.co', { phone: false, email: true });
  assert.equal(noPhone.counts.phone, 0);
  assert.equal(noPhone.counts.email, 1);
  assert.ok(noPhone.redactedText.includes('13812345678'));
  assert.ok(noPhone.redactedText.includes('a***@b.co'));
});

// ==================== 4. Real PBKDF2 + AES-256-GCM Local Envelope ====================

test('AES-256-GCM PV1 envelope round-trips UTF-8 plaintext and rejects wrong passphrase or tampering', async () => {
  assert.equal(PBKDF2_ITERATIONS, 150000);
  const plaintext = '家庭 Wi-Fi：Solar-Harbor-74\n恢复码：A1B2-C3D4-E5F6 🔐';
  const pass = 'Amber-Compass-42-Tide';

  const enc1 = await encryptEnvelope(plaintext, pass);
  const enc2 = await encryptEnvelope(plaintext, pass);

  assert.ok(enc1.envelope.startsWith(ENVELOPE_PREFIX));
  assert.ok(enc2.envelope.startsWith(ENVELOPE_PREFIX));
  assert.notEqual(enc1.envelope, enc2.envelope, 'Random salt & IV must yield distinct ciphertexts');
  assert.notEqual(enc1.saltHex, enc2.saltHex);
  assert.notEqual(enc1.ivHex, enc2.ivHex);

  // Clean decrypt + whitespace tolerance
  const formattedEnvelope = `${enc1.envelope.slice(0, 24)}\n  ${enc1.envelope.slice(24)}`;
  const dec = await decryptEnvelope(formattedEnvelope, pass);
  assert.equal(dec.plaintext, plaintext);
  assert.equal(dec.verified, true);

  // Wrong passphrase MUST fail
  await assert.rejects(
    () => decryptEnvelope(enc1.envelope, 'Wrong-Passphrase-99'),
    /解密失败/
  );

  // Tampering a single character in ciphertext MUST fail (GCM tag check)
  const chars = enc1.envelope.split('');
  const flipIdx = chars.length - 4;
  chars[flipIdx] = chars[flipIdx] === 'A' ? 'B' : 'A';
  const tamperedCipher = chars.join('');
  await assert.rejects(
    () => decryptEnvelope(tamperedCipher, pass),
    /解密失败/
  );

  // Tampering a single character in salt/IV header MUST fail (AAD check)
  const headerChars = enc1.envelope.split('');
  headerChars[8] = headerChars[8] === 'A' ? 'B' : 'A';
  await assert.rejects(
    () => decryptEnvelope(headerChars.join(''), pass),
    /解密失败/
  );

  // Invalid prefix / truncated payload rejection
  await assert.rejects(() => decryptEnvelope('NOTPV1:abcd', pass), /PV1:/);
  await assert.rejects(() => decryptEnvelope('PV1:AAAA', pass), /长度不完整/);
});

// ==================== 5. Pure-JS Base32 + RFC 4226 / RFC 6238 TOTP ====================

test('Pure-JS Base32, HMAC-SHA1, RFC 4226 HOTP, RFC 6238 TOTP vectors, and otpauth URI parser pass exactly', () => {
  // RFC 4648 Base32 decode check for JBSWY3DPEHPK3PXP ("Hello!\xde\xad\xbe\xef")
  const demoBytes = base32Decode(RFC_DEMO_TOTP_SECRET);
  assert.deepEqual(
    [...demoBytes],
    [0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x21, 0xde, 0xad, 0xbe, 0xef]
  );
  // Ignores spaces, hyphens, lowercase, padding
  assert.deepEqual(
    [...base32Decode('jbsw-y3dp ehpk 3pxp===')],
    [...demoBytes]
  );
  assert.throws(() => base32Decode('INVALID0189'), /非法 Base32/);
  assert.throws(() => base32Decode('   '), /有效的 Base32/);

  // RFC 2202 HMAC-SHA1 sanity check (key = 0x0b * 20, data = "Hi There")
  const key20 = new Uint8Array(20).fill(0x0b);
  const hiThere = new TextEncoder().encode('Hi There');
  const macHex = [...hmacSha1(key20, hiThere)].map((b) => b.toString(16).padStart(2, '0')).join('');
  assert.equal(macHex, 'b617318655057264e28bc0b6fb378c8ef146be00');

  // RFC 4226 Appendix D official HOTP test vectors (secret = ASCII "12345678901234567890")
  const rfcSecretBytes = new TextEncoder().encode('12345678901234567890');
  const expectedHotp = [
    '755224', '287082', '359152', '969429', '338314',
    '254676', '287922', '162583', '399871', '520489',
  ];
  for (let counter = 0; counter < expectedHotp.length; counter++) {
    assert.equal(generateHotp(rfcSecretBytes, counter, 6), expectedHotp[counter]);
  }

  // RFC 6238 Appendix B official SHA-1 TOTP test vectors (Base32 of "12345678901234567890")
  const rfcSecretBase32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  const rfc6238Vectors = [
    { sec: 59, code8: '94287082', code6: '287082' },
    { sec: 1111111109, code8: '07081804', code6: '081804' },
    { sec: 1111111111, code8: '14050471', code6: '050471' },
    { sec: 1234567890, code8: '89005924', code6: '005924' },
    { sec: 2000000000, code8: '69279037', code6: '279037' },
    { sec: 20000000000, code8: '65353130', code6: '353130' },
  ];
  for (const vec of rfc6238Vectors) {
    const res8 = generateTotp(rfcSecretBase32, { timestampMs: vec.sec * 1000, period: 30, digits: 8 });
    assert.equal(res8.code, vec.code8, `RFC 6238 8-digit mismatch at T=${vec.sec}`);
    const res6 = generateTotp(rfcSecretBase32, { timestampMs: vec.sec * 1000, period: 30, digits: 6 });
    assert.equal(res6.code, vec.code6, `RFC 6238 6-digit mismatch at T=${vec.sec}`);
  }

  // parseOtpAuthUri + generateTotp URI parity
  const parsed = parseOtpAuthUri(RFC_DEMO_TOTP_URI);
  assert.equal(parsed.type, 'totp');
  assert.equal(parsed.issuer, 'PassVault');
  assert.equal(parsed.account, 'rfc-demo@example.com');
  assert.equal(parsed.secret, RFC_DEMO_TOTP_SECRET);
  assert.equal(parsed.period, 30);
  assert.equal(parsed.digits, 6);
  assert.equal(parsed.algorithm, 'SHA1');

  const fixedTs = 1700000005000;
  const fromRaw = generateTotp(RFC_DEMO_TOTP_SECRET, { timestampMs: fixedTs });
  const fromUri = generateTotp(RFC_DEMO_TOTP_URI, { timestampMs: fixedTs });
  assert.equal(fromUri.code, fromRaw.code);
  assert.equal(fromUri.nextCode, fromRaw.nextCode);
  assert.equal(fromUri.issuer, 'PassVault');
  assert.ok(fromUri.remainingSec >= 1 && fromUri.remainingSec <= 30);
  assert.ok(fromUri.progress >= 0 && fromUri.progress <= 1);
});

// ==================== 6. Node-Safe App Prefs Persistence (Zero-Secret Guarantee) ====================

test('App preferences storage uses pass_vault_v1 and never persists secrets', () => {
  assert.equal(STORAGE_KEY, 'pass_vault_v1');
  assert.equal(formatTotpDisplay('123456'), '123 456');
  assert.equal(formatTotpDisplay('94287082'), '9428 7082');

  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  assert.deepEqual(loadPrefs(mockStorage), createDefaultPrefs());

  // Attempt to pass sensitive fields alongside prefs -> MUST be stripped before storing!
  savePrefs(
    {
      activeTab: 'totp',
      genMode: 'passphrase',
      pwLength: 24,
      ppWords: 6,
      generatedCount: 12,
      encryptedCount: 3,
      password: 'SECRET_PASSWORD',
      passphrase: 'SECRET_PASSPHRASE',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      plaintext: 'PRIVATE_NOTE',
    },
    mockStorage
  );

  const rawStored = mockStorage.getItem(STORAGE_KEY);
  assert.equal(rawStored.includes('SECRET_PASSWORD'), false);
  assert.equal(rawStored.includes('SECRET_PASSPHRASE'), false);
  assert.equal(rawStored.includes('JBSWY3DPEHPK3PXP'), false);
  assert.equal(rawStored.includes('PRIVATE_NOTE'), false);

  const loaded = loadPrefs(mockStorage);
  assert.equal(loaded.activeTab, 'totp');
  assert.equal(loaded.genMode, 'passphrase');
  assert.equal(loaded.pwLength, 24);
  assert.equal(loaded.ppWords, 6);
  assert.equal(loaded.generatedCount, 12);
  assert.equal(loaded.encryptedCount, 3);
});

// ==================== 7. Static Hygiene, Modern Web Guidance & Repo Compliance ====================

test('pass-vault assets satisfy zero innerHTML="", SW precache, and Modern Web Guidance', () => {
  const expectedFiles = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'css/pass-vault.css',
    'icons/icon.svg',
    'js/crypto.js',
    'js/app.js',
  ];

  assert.ok(fs.existsSync(path.join(APP_ROOT, 'cover.webp')), 'cover.webp must be preserved');

  for (const rel of expectedFiles) {
    const abs = path.join(APP_ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing file: ${rel}`);
    const content = fs.readFileSync(abs, 'utf8');
    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=\s*(['"])\1/.test(content), false, `${rel} must not use .innerHTML = ""`);
      assert.equal(/\.innerHTML\b/.test(content), false, `${rel} should avoid .innerHTML completely`);
    }
  }

  // index.html compliance
  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'));
  assert.ok(html.includes('<meta name="color-scheme" content="dark">'));
  assert.ok(html.includes('role="tablist"'));
  assert.ok(html.includes('role="tab"'));
  assert.ok(html.includes('role="tabpanel"'));
  assert.ok(html.includes('closedby="any"'));
  assert.ok(html.includes('src="./js/app.js?v=1"'));
  assert.equal(/maximum-scale\s*=\s*1|user-scalable\s*=\s*no/i.test(html), false, 'Viewport must not block zoom');
  assert.equal(/(?:href|src)=["']\/(?!\/)/.test(html), false, 'index.html must not use root-absolute paths');

  // CSS Modern Web Guidance checks
  const css = fs.readFileSync(path.join(APP_ROOT, 'css/pass-vault.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark;'));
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
  assert.ok(swSrc.includes("const CACHE_PREFIX = 'pass-vault-';"));
  assert.equal(/\bcaches\.match\s*\(/.test(swSrc), false, 'sw.js must not use unscoped caches.match()');
  for (const precached of [
    "'./'",
    "'./index.html'",
    "'./manifest.webmanifest'",
    "'./cover.webp'",
    "'./icons/icon.svg'",
    "'./css/pass-vault.css'",
    "'./js/crypto.js'",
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

test('custom privacy terms are literal and mask entire overlapping spans, including preserved ends', () => {
  const result = redactSensitiveText('小林 A+B 小林 13812345678 ababa', {
    terms: '小林\r\nA+B\n小林\n138\naba\n',
  });
  assert.equal(result.redactedText, '*** *** *** *** ***');
  assert.equal(result.counts.custom, 5);
  assert.equal(result.counts.total, 5);
  assert.equal(redactSensitiveText('小林 A+B').redactedText, '小林 A+B');
});
