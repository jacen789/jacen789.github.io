// PASS VAULT · Main Interactive Privacy Toolkit Controller
// Zero dependencies, 100% offline local processing, Node-safe exports.

import {
  PASSPHRASE_WORDS,
  RFC_DEMO_TOTP_URI,
  SAMPLE_PRIVACY_TEXT,
  generatePassword,
  generatePasswordBatch,
  generatePassphrase,
  generatePassphraseBatch,
  auditPasswordStrength,
  redactSensitiveText,
  encryptEnvelope,
  decryptEnvelope,
  generateTotp,
} from './crypto.js';

export const STORAGE_KEY = 'pass_vault_v1';

const VALID_TABS = new Set(['password', 'redact', 'encrypt', 'totp']);
const VALID_GEN_MODES = new Set(['random', 'passphrase']);
const VALID_SEPARATORS = new Set(['-', '_', '.', ' ']);
const VALID_REDACT_MODES = new Set(['keep-ends', 'full']);

// STRICTLY non-sensitive UI preferences & counters — NEVER stores passwords, plaintexts, ciphertexts, or 2FA secrets.
export function createDefaultPrefs() {
  return {
    activeTab: 'password',
    genMode: 'random',
    pwLength: 16,
    uppercase: true,
    lowercase: true,
    digits: true,
    symbols: true,
    excludeAmbiguous: false,
    ppWords: 5,
    ppSeparator: '-',
    ppCapitalize: true,
    ppIncludeNumber: true,
    redactMode: 'keep-ends',
    generatedCount: 0,
    encryptedCount: 0,
  };
}

function clampInt(val, min, max, fallback) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function sanitizePrefs(raw) {
  const defaults = createDefaultPrefs();
  if (!raw || typeof raw !== 'object') return defaults;

  const uppercase = raw.uppercase !== false;
  const lowercase = raw.lowercase !== false;
  const digits = raw.digits !== false;
  const symbols = raw.symbols !== false;
  const hasAnyCharset = uppercase || lowercase || digits || symbols;

  return {
    activeTab: VALID_TABS.has(raw.activeTab) ? raw.activeTab : defaults.activeTab,
    genMode: VALID_GEN_MODES.has(raw.genMode) ? raw.genMode : defaults.genMode,
    pwLength: clampInt(raw.pwLength, 8, 64, defaults.pwLength),
    uppercase: hasAnyCharset ? uppercase : true,
    lowercase: hasAnyCharset ? lowercase : true,
    digits: hasAnyCharset ? digits : true,
    symbols: hasAnyCharset ? symbols : true,
    excludeAmbiguous: Boolean(raw.excludeAmbiguous),
    ppWords: clampInt(raw.ppWords, 4, 8, defaults.ppWords),
    ppSeparator: VALID_SEPARATORS.has(raw.ppSeparator) ? raw.ppSeparator : defaults.ppSeparator,
    ppCapitalize: raw.ppCapitalize !== false,
    ppIncludeNumber: raw.ppIncludeNumber !== false,
    redactMode: VALID_REDACT_MODES.has(raw.redactMode) ? raw.redactMode : defaults.redactMode,
    generatedCount: clampInt(raw.generatedCount, 0, 1e9, 0),
    encryptedCount: clampInt(raw.encryptedCount, 0, 1e9, 0),
  };
}

export function loadPrefs(storage) {
  const defaults = createDefaultPrefs();
  if (!storage || typeof storage.getItem !== 'function') return defaults;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    return sanitizePrefs(JSON.parse(raw));
  } catch {
    return defaults;
  }
}

export function savePrefs(prefs, storage) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    const clean = sanitizePrefs(prefs);
    storage.setItem(STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

export function formatTotpDisplay(code) {
  const clean = String(code || '').replace(/\s+/g, '');
  if (clean.length === 6) return `${clean.slice(0, 3)} ${clean.slice(3)}`;
  if (clean.length === 8) return `${clean.slice(0, 4)} ${clean.slice(4)}`;
  return clean || '--- ---';
}

// ==================== Browser Runtime ====================

function initPassVault() {
  const storage = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();

  const prefs = loadPrefs(storage);

  // Ephemeral in-memory state (NEVER persisted to storage)
  const runtime = {
    currentGenerated: '',
    currentGeneratedContext: { mode: 'random' },
    batchItems: [],
    currentTotpCode: '',
    totpTimerId: null,
    toastTimerId: null,
  };

  // DOM Elements
  const toastEl = document.getElementById('toast');
  const securityDialog = document.getElementById('security-dialog');
  const vaultStatsLine = document.getElementById('vault-stats-line');
  const btnResetPrefs = document.getElementById('btn-reset-prefs');

  // Tab 1: Password & Passphrase Studio
  const genModeBtns = [...document.querySelectorAll('.seg-btn[data-gen-mode]')];
  const genModeTag = document.getElementById('gen-mode-tag');
  const genEntropyTag = document.getElementById('gen-entropy-tag');
  const generatedOutput = document.getElementById('generated-output');
  const btnCopyGenerated = document.getElementById('btn-copy-generated');
  const reveal = document.getElementById('reveal-secret');
  const placeholder = document.getElementById('secret-placeholder');
  function showGenerated(visible) {
    generatedOutput.hidden = !visible;
    placeholder.hidden = visible;
    reveal.textContent = visible ? '隐藏' : '显示';
    reveal.setAttribute('aria-pressed', String(visible));
  }
  reveal.onclick = () => showGenerated(generatedOutput.hidden);

  const btnRegenerate = document.getElementById('btn-regenerate');
  const btnGenerateBatch = document.getElementById('btn-generate-batch');
  const btnCopyBatchAll = document.getElementById('btn-copy-batch-all');
  const batchListEl = document.getElementById('batch-list');

  const randomControls = document.getElementById('random-controls');
  const passphraseControls = document.getElementById('passphrase-controls');

  const pwLengthSlider = document.getElementById('pw-length-slider');
  const pwLengthOutput = document.getElementById('pw-length-output');
  const quickLenBtns = [...document.querySelectorAll('.mini-pill[data-pw-len]')];
  const optUpper = document.getElementById('opt-upper');
  const optLower = document.getElementById('opt-lower');
  const optDigits = document.getElementById('opt-digits');
  const optSymbols = document.getElementById('opt-symbols');
  const optAmbiguous = document.getElementById('opt-ambiguous');

  const ppWordsSlider = document.getElementById('pp-words-slider');
  const ppWordsOutput = document.getElementById('pp-words-output');
  const sepBtns = [...document.querySelectorAll('.sep-btn[data-sep]')];
  const optPpCap = document.getElementById('opt-pp-cap');
  const optPpNum = document.getElementById('opt-pp-num');

  // Tab 1 Right: Auditor
  const auditInput = document.getElementById('audit-input');
  const btnSyncAudit = document.getElementById('btn-sync-audit');
  const btnAuditToggleVis = document.getElementById('btn-audit-toggle-vis');
  const btnAuditClear = document.getElementById('btn-audit-clear');
  const auditStrengthBox = document.getElementById('audit-strength-box');
  const auditTierBadge = document.getElementById('audit-tier-badge');
  const auditTierSymbol = document.getElementById('audit-tier-symbol');
  const auditTierLabel = document.getElementById('audit-tier-label');
  const auditMeter = document.getElementById('audit-meter');
  const auditSegBars = [...document.querySelectorAll('#audit-meter .seg-bar')];
  const auditEntropy = document.getElementById('audit-entropy');
  const auditPool = document.getElementById('audit-pool');
  const auditCrackTime = document.getElementById('audit-crack-time');
  const auditClassPills = [...document.querySelectorAll('#audit-class-grid .class-pill')];
  const auditWarnings = document.getElementById('audit-warnings');

  // Tab 2: Privacy Redactor
  const redPhone = document.getElementById('red-phone');
  const redIdCard = document.getElementById('red-idcard');
  const redBank = document.getElementById('red-bank');
  const redEmail = document.getElementById('red-email');
  const redIpv4 = document.getElementById('red-ipv4');
  const cntPhone = document.getElementById('cnt-phone');
  const cntIdCard = document.getElementById('cnt-idcard');
  const cntBank = document.getElementById('cnt-bank');
  const cntEmail = document.getElementById('cnt-email');
  const cntIpv4 = document.getElementById('cnt-ipv4');
  const redactModeBtns = [...document.querySelectorAll('.seg-btn[data-redact-mode]')];
  const redactTerms = document.getElementById('redact-terms');
  const redactInput = document.getElementById('redact-input');
  const redactOutput = document.getElementById('redact-output');
  const redactSrcLen = document.getElementById('redact-src-len');
  const redactTotalBadge = document.getElementById('redact-total-badge');
  const btnRedactSample = document.getElementById('btn-redact-sample');
  const btnRedactClear = document.getElementById('btn-redact-clear');
  const btnCopyRedacted = document.getElementById('btn-copy-redacted');

  // Tab 3: AES-256-GCM Envelope
  const encPlaintext = document.getElementById('enc-plaintext');
  const encPassphrase = document.getElementById('enc-passphrase');
  const encOutput = document.getElementById('enc-output');
  const encStatus = document.getElementById('enc-status');
  const btnEncFillSample = document.getElementById('btn-enc-fill-sample');
  const btnEncGenPass = document.getElementById('btn-enc-gen-pass');
  const btnEncVis = document.getElementById('btn-enc-vis');
  const btnDoEncrypt = document.getElementById('btn-do-encrypt');
  const btnCopyEnvelope = document.getElementById('btn-copy-envelope');
  const btnSendToDecrypt = document.getElementById('btn-send-to-decrypt');

  const decEnvelope = document.getElementById('dec-envelope');
  const decPassphrase = document.getElementById('dec-passphrase');
  const decOutput = document.getElementById('dec-output');
  const decStatus = document.getElementById('dec-status');
  const btnDecVis = document.getElementById('btn-dec-vis');
  const btnDoDecrypt = document.getElementById('btn-do-decrypt');
  const btnCopyDecrypted = document.getElementById('btn-copy-decrypted');
  const btnCryptoClear = document.getElementById('btn-crypto-clear');

  // Tab 4: Offline TOTP
  const totpInput = document.getElementById('totp-input');
  const btnTotpVis = document.getElementById('btn-totp-vis');
  const btnTotpDemo = document.getElementById('btn-totp-demo');
  const btnTotpClear = document.getElementById('btn-totp-clear');
  const totpError = document.getElementById('totp-error');
  const totpMetaIssuer = document.getElementById('totp-meta-issuer');
  const totpMetaAccount = document.getElementById('totp-meta-account');
  const totpMetaSpec = document.getElementById('totp-meta-spec');
  const totpMetaCounter = document.getElementById('totp-meta-counter');
  const totpRingArc = document.getElementById('totp-ring-arc');
  const totpCodeBtn = document.getElementById('totp-code-btn');
  const totpCountdownText = document.getElementById('totp-countdown-text');
  const totpBarFill = document.getElementById('totp-bar-fill');
  const btnCopyTotp = document.getElementById('btn-copy-totp');
  const totpNextCode = document.getElementById('totp-next-code');

  const RING_CIRCUMFERENCE = 2 * Math.PI * 78;

  // ==================== Utilities ====================

  function persistPrefs() {
    savePrefs(prefs, storage);
    updateVaultStatsText();
  }

  function updateVaultStatsText() {
    vaultStatsLine.textContent = `本机偏好档案：累计生成 ${prefs.generatedCount} 次 · 本地加密 ${prefs.encryptedCount} 次`;
  }

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.hidden = false;
    if (runtime.toastTimerId) {
      window.clearTimeout(runtime.toastTimerId);
    }
    runtime.toastTimerId = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 2400);
  }

  async function copyText(text, label) {
    if (!text) {
      showToast(`暂无可复制的${label}`);
      return false;
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      showToast(`已复制${label}`);
      return true;
    } catch {
      showToast(`复制失败，请手动选中${label}复制`);
      return false;
    }
  }

  // Sync native range slider CSS variables & aria-valuetext (Modern Web Guidance)
  function syncSliderVisual(slider, unitSuffix) {
    slider.style.setProperty('--attr-min', slider.min || '0');
    slider.style.setProperty('--attr-max', slider.max || '100');
    slider.style.setProperty('--control-value', slider.value);
    slider.setAttribute('aria-valuetext', `${slider.value} ${unitSuffix}`);
  }

  // Safe DOM-based syntax highlighting for generated password / passphrase (ZERO innerHTML)
  function renderColoredSecret(container, secret, isPassphrase, separator) {
    const frag = document.createDocumentFragment();
    for (const ch of secret) {
      const span = document.createElement('span');
      if (isPassphrase && ch === separator) {
        span.className = 'ch-sep';
      } else if (/[0-9]/.test(ch)) {
        span.className = 'ch-digit';
      } else if (/[A-Za-z]/.test(ch)) {
        span.className = 'ch-letter';
      } else {
        span.className = 'ch-symbol';
      }
      span.textContent = ch;
      frag.appendChild(span);
    }
    container.replaceChildren(frag);
  }

  // ==================== Accessible Tabs (Modern Web Guidance) ====================

  const tabs = [
    { id: 'password', btn: document.getElementById('tab-password'), panel: document.getElementById('panel-password') },
    { id: 'redact', btn: document.getElementById('tab-redact'), panel: document.getElementById('panel-redact') },
    { id: 'encrypt', btn: document.getElementById('tab-encrypt'), panel: document.getElementById('panel-encrypt') },
    { id: 'totp', btn: document.getElementById('tab-totp'), panel: document.getElementById('panel-totp') },
  ];

  function activateTab(tabId, shouldFocus = false) {
    const target = tabs.find((t) => t.id === tabId) || tabs[0];
    prefs.activeTab = target.id;
    persistPrefs();

    for (const item of tabs) {
      const selected = item.id === target.id;
      item.btn.setAttribute('aria-selected', String(selected));
      item.btn.tabIndex = selected ? 0 : -1;
      item.panel.hidden = !selected;
    }

    if (typeof target.btn.scrollIntoView === 'function') {
      target.btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    if (shouldFocus) {
      target.btn.focus();
    }

    if (target.id === 'totp') {
      refreshTotpUi();
      startTotpTicker();
    } else {
      stopTotpTicker();
    }
  }

  tabs.forEach((item, index) => {
    item.btn.addEventListener('click', () => activateTab(item.id, false));
    item.btn.addEventListener('keydown', (e) => {
      let nextIdx = null;
      if (e.key === 'ArrowRight') nextIdx = (index + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') nextIdx = (index - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = tabs.length - 1;
      if (nextIdx !== null) {
        e.preventDefault();
        activateTab(tabs[nextIdx].id, true);
      }
    });
  });

  // ==================== Tab 1: Password & Passphrase Studio ====================

  function getRandomOptions() {
    return {
      length: prefs.pwLength,
      uppercase: prefs.uppercase,
      lowercase: prefs.lowercase,
      digits: prefs.digits,
      symbols: prefs.symbols,
      excludeAmbiguous: prefs.excludeAmbiguous,
    };
  }

  function getPassphraseOptions() {
    return {
      wordCount: prefs.ppWords,
      separator: prefs.ppSeparator,
      capitalize: prefs.ppCapitalize,
      includeNumber: prefs.ppIncludeNumber,
    };
  }

  function syncGeneratorControlsFromPrefs() {
    const isPassphrase = prefs.genMode === 'passphrase';
    for (const btn of genModeBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.genMode === prefs.genMode));
    }
    randomControls.hidden = isPassphrase;
    passphraseControls.hidden = !isPassphrase;

    pwLengthSlider.value = String(prefs.pwLength);
    pwLengthOutput.textContent = `${prefs.pwLength} 位`;
    syncSliderVisual(pwLengthSlider, '位字符');
    for (const pill of quickLenBtns) {
      pill.setAttribute('aria-pressed', String(Number(pill.dataset.pwLen) === prefs.pwLength));
    }

    optUpper.checked = prefs.uppercase;
    optLower.checked = prefs.lowercase;
    optDigits.checked = prefs.digits;
    optSymbols.checked = prefs.symbols;
    optAmbiguous.checked = prefs.excludeAmbiguous;

    ppWordsSlider.value = String(prefs.ppWords);
    ppWordsOutput.textContent = `${prefs.ppWords} 词`;
    syncSliderVisual(ppWordsSlider, '个词组');
    for (const btn of sepBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.sep === prefs.ppSeparator));
    }
    optPpCap.checked = prefs.ppCapitalize;
    optPpNum.checked = prefs.ppIncludeNumber;
  }

  function renderAudit(password, context = {}) {
    const report = auditPasswordStrength(password, context);

    auditStrengthBox.dataset.tier = report.tier;
    auditTierBadge.dataset.tier = report.tier;
    auditTierSymbol.textContent = report.tierSymbol;
    auditTierLabel.textContent = report.tierLabel;

    auditMeter.setAttribute('aria-valuenow', String(report.score));
    auditMeter.setAttribute('aria-valuetext', `${report.tierLabel}（${report.entropyBits.toFixed(1)} bits）`);
    for (const seg of auditSegBars) {
      const idx = Number(seg.dataset.seg);
      seg.dataset.filled = String(idx <= report.score);
    }

    auditEntropy.textContent = `${report.entropyBits.toFixed(1)} bits`;
    auditPool.textContent = `${report.poolSize} 字符集 · ${report.length} 位`;
    auditCrackTime.textContent = report.crackTimeLabel;

    for (const pill of auditClassPills) {
      const cls = pill.dataset.class;
      const active = Boolean(report.classes[cls]);
      pill.dataset.active = String(active);
      const mark = pill.querySelector('.pill-mark');
      if (mark) mark.textContent = active ? '✓' : '—';
    }

    const frag = document.createDocumentFragment();
    for (const note of report.warnings) {
      const li = document.createElement('li');
      li.textContent = note;
      frag.appendChild(li);
    }
    auditWarnings.replaceChildren(frag);
    return report;
  }

  const revealBatch = document.getElementById('reveal-batch');
  function showBatch(visible) {
    revealBatch.setAttribute('aria-pressed', String(visible));
    revealBatch.textContent = visible ? '隐藏全部' : '显示全部';
    batchListEl.querySelectorAll('.batch-code').forEach((node, index) => {
      node.textContent = visible ? runtime.batchItems[index] : '••••••••';
    });
  }
  revealBatch.onclick = () => showBatch(revealBatch.getAttribute('aria-pressed') !== 'true');

  function renderBatchList(items, context) {
    revealBatch.setAttribute('aria-pressed', 'false');
    revealBatch.textContent = '显示全部';
    runtime.batchItems = items;
    const frag = document.createDocumentFragment();
    items.forEach((secret, idx) => {
      const audit = auditPasswordStrength(secret, context);
      const li = document.createElement('li');
      li.className = 'batch-item';

      const idxSpan = document.createElement('span');
      idxSpan.className = 'batch-idx mono-val';
      idxSpan.textContent = `#${idx + 1}`;

      const codeSpan = document.createElement('span');
      codeSpan.className = 'batch-code mono-val';
      codeSpan.textContent = '••••••••';

      const metaDiv = document.createElement('div');
      metaDiv.className = 'batch-meta';

      const bitsSpan = document.createElement('span');
      bitsSpan.className = 'batch-bits mono-val';
      bitsSpan.textContent = `${audit.entropyBits.toFixed(0)}b · ${audit.tierLabel}`;

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'batch-copy-btn';
      copyBtn.textContent = '复制';
      copyBtn.addEventListener('click', () => copyText(secret, `第 ${idx + 1} 组密码`));

      metaDiv.append(bitsSpan, copyBtn);
      li.append(idxSpan, codeSpan, metaDiv);
      frag.appendChild(li);
    });
    batchListEl.replaceChildren(frag);
  }

  function regenerateVaultSecret(countGeneration = true) {
    const isPassphrase = prefs.genMode === 'passphrase';
    let secret;
    let context;

    if (isPassphrase) {
      const opts = getPassphraseOptions();
      secret = generatePassphrase(opts);
      context = {
        mode: 'passphrase',
        wordCount: opts.wordCount,
        wordlistSize: PASSPHRASE_WORDS.length,
        includeNumber: opts.includeNumber,
      };
      genModeTag.textContent = `易记词组 · ${opts.wordCount} 词${opts.includeNumber ? ' + 数字' : ''}`;
    } else {
      const opts = getRandomOptions();
      secret = generatePassword(opts);
      context = { mode: 'random' };
      genModeTag.textContent = `CSPRNG · ${opts.length} 位${opts.excludeAmbiguous ? ' · 无易混字符' : ''}`;
    }

    runtime.currentGenerated = secret;
    runtime.currentGeneratedContext = context;
    renderColoredSecret(generatedOutput, secret, isPassphrase, prefs.ppSeparator);

    auditInput.value = secret;
    const report = renderAudit(secret, context);
    genEntropyTag.textContent = `${report.entropyBits.toFixed(1)} bits · ${report.tierLabel}`;

    const batch = isPassphrase
      ? generatePassphraseBatch(5, getPassphraseOptions())
      : generatePasswordBatch(5, getRandomOptions());
    renderBatchList(batch, context);

    if (countGeneration) {
      prefs.generatedCount += 1;
      persistPrefs();
    }
  }

  // Event wiring: Generator
  genModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      prefs.genMode = btn.dataset.genMode;
      syncGeneratorControlsFromPrefs();
      regenerateVaultSecret(true);
    });
  });

  pwLengthSlider.addEventListener('input', () => {
    prefs.pwLength = clampInt(pwLengthSlider.value, 8, 64, 16);
    syncGeneratorControlsFromPrefs();
    regenerateVaultSecret(false);
    persistPrefs();
  });

  quickLenBtns.forEach((pill) => {
    pill.addEventListener('click', () => {
      prefs.pwLength = clampInt(pill.dataset.pwLen, 8, 64, 16);
      syncGeneratorControlsFromPrefs();
      regenerateVaultSecret(true);
    });
  });

  function bindCharsetCheckbox(el, key) {
    el.addEventListener('change', () => {
      const next = {
        uppercase: optUpper.checked,
        lowercase: optLower.checked,
        digits: optDigits.checked,
        symbols: optSymbols.checked,
      };
      if (!next.uppercase && !next.lowercase && !next.digits && !next.symbols) {
        el.checked = true;
        showToast('至少保留一种字符类型');
        return;
      }
      prefs[key] = el.checked;
      regenerateVaultSecret(true);
    });
  }

  bindCharsetCheckbox(optUpper, 'uppercase');
  bindCharsetCheckbox(optLower, 'lowercase');
  bindCharsetCheckbox(optDigits, 'digits');
  bindCharsetCheckbox(optSymbols, 'symbols');

  optAmbiguous.addEventListener('change', () => {
    prefs.excludeAmbiguous = optAmbiguous.checked;
    regenerateVaultSecret(true);
  });

  ppWordsSlider.addEventListener('input', () => {
    prefs.ppWords = clampInt(ppWordsSlider.value, 4, 8, 5);
    syncGeneratorControlsFromPrefs();
    regenerateVaultSecret(false);
    persistPrefs();
  });

  sepBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      prefs.ppSeparator = btn.dataset.sep;
      syncGeneratorControlsFromPrefs();
      regenerateVaultSecret(true);
    });
  });

  optPpCap.addEventListener('change', () => {
    prefs.ppCapitalize = optPpCap.checked;
    regenerateVaultSecret(true);
  });

  optPpNum.addEventListener('change', () => {
    prefs.ppIncludeNumber = optPpNum.checked;
    regenerateVaultSecret(true);
  });

  btnRegenerate.addEventListener('click', () => {
    regenerateVaultSecret(true);
    showToast('已重新生成 CSPRNG 密码');
  });

  btnCopyGenerated.addEventListener('click', () => {
    copyText(runtime.currentGenerated, prefs.genMode === 'passphrase' ? '词组口令' : '强密码');
  });

  btnGenerateBatch.addEventListener('click', () => {
    const isPassphrase = prefs.genMode === 'passphrase';
    const batch = isPassphrase
      ? generatePassphraseBatch(5, getPassphraseOptions())
      : generatePasswordBatch(5, getRandomOptions());
    renderBatchList(batch, runtime.currentGeneratedContext);
    prefs.generatedCount += 5;
    persistPrefs();
    const batchTab = document.querySelector('#panel-password .mobile-pages button:nth-child(3)');
    if (batchTab?.offsetWidth) batchTab.click();
    batchListEl.scrollIntoView({ block: 'nearest' });
    showToast('已批量刷新 5 组候选密码');
  });

  btnCopyBatchAll.addEventListener('click', () => {
    copyText(runtime.batchItems.join('\n'), '全部 5 组候选密码');
  });

  // Auditor manual input
  auditInput.addEventListener('input', () => {
    const val = auditInput.value;
    const ctx = val === runtime.currentGenerated ? runtime.currentGeneratedContext : {};
    renderAudit(val, ctx);
  });

  btnSyncAudit.addEventListener('click', () => {
    auditInput.value = runtime.currentGenerated;
    renderAudit(runtime.currentGenerated, runtime.currentGeneratedContext);
    showToast('已同步当前生成的密码至审计器');
  });

  btnAuditClear.addEventListener('click', () => {
    auditInput.value = '';
    renderAudit('', {});
    auditInput.focus();
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    showGenerated(false);
    showBatch(false);
    if (auditInput.type === 'text') btnAuditToggleVis.click();
  });

  btnAuditToggleVis.addEventListener('click', () => {
    const currentlyText = auditInput.type === 'text';
    auditInput.type = currentlyText ? 'password' : 'text';
    btnAuditToggleVis.textContent = currentlyText ? '显示明文' : '隐藏明文';
    btnAuditToggleVis.setAttribute('aria-pressed', String(!currentlyText));
  });

  // ==================== Tab 2: 1-Click Privacy Redactor ====================

  function syncRedactModeUi() {
    for (const btn of redactModeBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.redactMode === prefs.redactMode));
    }
  }

  const selectionStatus = document.getElementById('selection-status');
  document.getElementById('redact-selection').addEventListener('click', () => {
    const term = redactInput.value.slice(redactInput.selectionStart, redactInput.selectionEnd).trim();
    if (!term || term.includes('\n')) {
      selectionStatus.textContent = '请先选中同一行内的文字。';
      return;
    }
    const lines = redactTerms.value.split('\n');
    if (lines.some(line => line.trim() === term)) {
      selectionStatus.textContent = '该选词已在遮盖列表中。';
      return;
    }
    redactTerms.value = [redactTerms.value.trimEnd(), term].filter(Boolean).join('\n');
    runRedaction();
    selectionStatus.textContent = '已加入遮盖列表，可删除对应行撤销。';
  });

  function runRedaction() {
    selectionStatus.textContent = '选中原文中的姓名或地址，即可一并遮盖。';
    const src = redactInput.value;
    redactSrcLen.textContent = `${src.length} 字符`;

    const result = redactSensitiveText(src, {
      terms: redactTerms.value,
      mode: prefs.redactMode,
      phone: redPhone.checked,
      idCard: redIdCard.checked,
      bankCard: redBank.checked,
      email: redEmail.checked,
      ipv4: redIpv4.checked,
    });

    document.getElementById('redact-term-count').textContent = `遮盖 ${result.counts.custom} 处`;
    redactOutput.value = result.redactedText;
    btnCopyRedacted.disabled = !src;
    if (src && !result.counts.total) {
      selectionStatus.textContent = '尚未遮盖任何内容。请复核原文，或选词后手动遮盖。';
    }
    cntPhone.textContent = String(result.counts.phone);
    cntIdCard.textContent = String(result.counts.idCard);
    cntBank.textContent = String(result.counts.bankCard);
    cntEmail.textContent = String(result.counts.email);
    cntIpv4.textContent = String(result.counts.ipv4);
    redactTotalBadge.textContent = `已命中 ${result.counts.total} 处`;
  }

  [redPhone, redIdCard, redBank, redEmail, redIpv4].forEach((el) => {
    el.addEventListener('change', runRedaction);
  });

  redactModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      prefs.redactMode = btn.dataset.redactMode;
      syncRedactModeUi();
      persistPrefs();
      runRedaction();
    });
  });

  redactTerms.addEventListener('input', runRedaction);
  redactInput.addEventListener('input', runRedaction);

  btnRedactSample.addEventListener('click', () => {
    redactInput.value = SAMPLE_PRIVACY_TEXT;
    runRedaction();
    showToast('已载入示例文本并完成本地脱敏');
  });

  btnRedactClear.addEventListener('click', () => {
    redactTerms.value = '';
    redactInput.value = '';
    runRedaction();
    redactInput.focus();
  });

  btnCopyRedacted.addEventListener('click', () => {
    if (redactOutput.value === redactInput.value && !confirm('结果与原文相同，确认复制未遮盖的文本？')) return;
    copyText(redactOutput.value, '处理结果');
  });

  // ==================== Tab 3: AES-256-GCM Local Envelope ====================

  function setStatusBanner(el, kind, message) {
    if (!message) {
      el.hidden = true;
      el.textContent = '';
      el.dataset.kind = 'idle';
      return;
    }
    el.hidden = false;
    el.dataset.kind = kind;
    el.textContent = message;
  }

  function bindPassToggle(btn, input) {
    btn.addEventListener('click', () => {
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.textContent = showing ? '显示' : '隐藏';
      btn.setAttribute('aria-pressed', String(!showing));
    });
  }

  bindPassToggle(btnEncVis, encPassphrase);
  bindPassToggle(btnDecVis, decPassphrase);

  btnEncFillSample.addEventListener('click', () => {
    encPlaintext.value = [
      '【家庭网络与备用恢复备忘】',
      'Wi-Fi SSID: Studio-5G-Mesh',
      'Wi-Fi 密码: Harbor-74-Compass-Tide',
      'NAS 局域网地址: 192.168.10.2',
    ].join('\n');
    if (!encPassphrase.value) {
      encPassphrase.value = generatePassphrase({ wordCount: 4, separator: '-', capitalize: true, includeNumber: true });
      encPassphrase.type = 'text';
      btnEncVis.textContent = '隐藏';
      btnEncVis.setAttribute('aria-pressed', 'true');
    }
    showToast('已填入示例明文与随机加密口令');
  });

  btnEncGenPass.addEventListener('click', () => {
    encPassphrase.value = generatePassphrase({ wordCount: 4, separator: '-', capitalize: true, includeNumber: true });
    encPassphrase.type = 'text';
    btnEncVis.textContent = '隐藏';
    btnEncVis.setAttribute('aria-pressed', 'true');
    showToast('已生成易记加密口令，请妥善另行传达给接收方');
  });

  btnDoEncrypt.addEventListener('click', async () => {
    btnDoEncrypt.disabled = true;
    setStatusBanner(encStatus, 'warn', '⏳ 正在本地执行 PBKDF2-SHA256（150,000 次）密钥派生与 AES-256-GCM 加密...');
    try {
      const result = await encryptEnvelope(encPlaintext.value, encPassphrase.value);
      encOutput.value = result.envelope;
      setStatusBanner(
        encStatus,
        'success',
        `✓ 加密完成 · 随机 Salt ${result.saltHex.slice(0, 8)}… · IV ${result.ivHex.slice(0, 8)}… · 明文 ${result.plaintextBytes} B`
      );
      prefs.encryptedCount += 1;
      persistPrefs();
      showToast('已生成 PV1 密文信封');
    } catch (err) {
      encOutput.value = '';
      setStatusBanner(encStatus, 'error', `! ${err.message || '加密失败'}`);
    } finally {
      btnDoEncrypt.disabled = false;
    }
  });

  btnCopyEnvelope.addEventListener('click', () => {
    copyText(encOutput.value, 'PV1 密文信封');
  });

  btnSendToDecrypt.addEventListener('click', () => {
    if (!encOutput.value) {
      showToast('请先在左侧生成 PV1 密文信封');
      return;
    }
    decEnvelope.value = encOutput.value;
    decPassphrase.value = encPassphrase.value;
    setStatusBanner(decStatus, 'idle', '');
    decOutput.value = '';
    decPassphrase.focus();
    showToast('已将 PV1 密文与口令填入右侧，可点击认证解密或修改字符测试篡改拦截');
  });

  btnDoDecrypt.addEventListener('click', async () => {
    btnDoDecrypt.disabled = true;
    setStatusBanner(decStatus, 'warn', '⏳ 正在校验信封完整性并执行 AES-256-GCM 解密...');
    try {
      const result = await decryptEnvelope(decEnvelope.value, decPassphrase.value);
      decOutput.value = result.plaintext;
      setStatusBanner(decStatus, 'success', '✓ GCM 128-bit 认证标签校验通过，明文已完整还原');
      showToast('认证通过并已解密明文');
    } catch (err) {
      decOutput.value = '';
      setStatusBanner(decStatus, 'error', `! ${err.message || '解密失败'}`);
    } finally {
      btnDoDecrypt.disabled = false;
    }
  });

  btnCopyDecrypted.addEventListener('click', () => {
    copyText(decOutput.value, '解密明文');
  });

  btnCryptoClear.addEventListener('click', () => {
    encPlaintext.value = '';
    encPassphrase.value = '';
    encOutput.value = '';
    decEnvelope.value = '';
    decPassphrase.value = '';
    decOutput.value = '';
    setStatusBanner(encStatus, 'idle', '');
    setStatusBanner(decStatus, 'idle', '');
    showToast('已清空加密与解密区域的全部内存内容');
  });

  // ==================== Tab 4: Offline TOTP 2FA Authenticator ====================

  function resetTotpReadout() {
    runtime.currentTotpCode = '';
    totpCodeBtn.textContent = '--- ---';
    totpNextCode.textContent = '--- ---';
    totpCountdownText.textContent = '等待输入密钥';
    totpCountdownText.dataset.urgent = 'false';
    totpRingArc.style.strokeDashoffset = String(RING_CIRCUMFERENCE.toFixed(2));
    totpRingArc.dataset.urgent = 'false';
    totpBarFill.style.width = '0%';
    totpBarFill.dataset.urgent = 'false';
    totpMetaIssuer.textContent = '—';
    totpMetaAccount.textContent = '—';
    totpMetaSpec.textContent = 'HMAC-SHA1 · 30s · 6 位';
    totpMetaCounter.textContent = '—';
  }

  function refreshTotpUi() {
    const raw = totpInput.value.trim();
    if (!raw) {
      setStatusBanner(totpError, 'idle', '');
      resetTotpReadout();
      return;
    }

    try {
      const res = generateTotp(raw, { timestampMs: Date.now() });
      runtime.currentTotpCode = res.code;
      totpCodeBtn.textContent = formatTotpDisplay(res.code);
      totpNextCode.textContent = formatTotpDisplay(res.nextCode);

      const urgent = res.remainingSec <= 5;
      totpCountdownText.textContent = `剩余 ${res.remainingSec} 秒`;
      totpCountdownText.dataset.urgent = String(urgent);

      const dashOffset = RING_CIRCUMFERENCE * (1 - res.progress);
      totpRingArc.style.strokeDasharray = RING_CIRCUMFERENCE.toFixed(2);
      totpRingArc.style.strokeDashoffset = dashOffset.toFixed(2);
      totpRingArc.dataset.urgent = String(urgent);

      totpBarFill.style.width = `${(res.progress * 100).toFixed(1)}%`;
      totpBarFill.dataset.urgent = String(urgent);

      totpMetaIssuer.textContent = res.issuer || '自定义 Base32 密钥';
      totpMetaAccount.textContent = res.account || '离线本地校验';
      totpMetaSpec.textContent = `HMAC-${res.algorithm} · ${res.period}s · ${res.digits} 位`;
      totpMetaCounter.textContent = String(res.counter);

      if (res.warning) {
        setStatusBanner(totpError, 'warn', `△ ${res.warning}`);
      } else {
        setStatusBanner(totpError, 'idle', '');
      }
    } catch (err) {
      resetTotpReadout();
      setStatusBanner(totpError, 'error', `! ${err.message || '密钥格式无效'}`);
    }
  }

  function startTotpTicker() {
    if (runtime.totpTimerId !== null) return;
    runtime.totpTimerId = window.setInterval(() => {
      if (!document.hidden && prefs.activeTab === 'totp' && totpInput.value.trim()) {
        refreshTotpUi();
      }
    }, 250);
  }

  function stopTotpTicker() {
    if (runtime.totpTimerId !== null) {
      window.clearInterval(runtime.totpTimerId);
      runtime.totpTimerId = null;
    }
  }

  totpInput.addEventListener('input', () => {
    refreshTotpUi();
    if (totpInput.value.trim()) {
      startTotpTicker();
    }
  });

  btnTotpVis.addEventListener('click', () => {
    const showing = totpInput.type === 'text';
    totpInput.type = showing ? 'password' : 'text';
    btnTotpVis.textContent = showing ? '显示密钥' : '隐藏密钥';
    btnTotpVis.setAttribute('aria-pressed', String(!showing));
  });

  btnTotpDemo.addEventListener('click', () => {
    totpInput.value = RFC_DEMO_TOTP_URI;
    totpInput.type = 'text';
    btnTotpVis.textContent = '隐藏密钥';
    btnTotpVis.setAttribute('aria-pressed', 'true');
    refreshTotpUi();
    startTotpTicker();
    showToast('已载入 RFC 6238 公开标准测试向量（非真实密钥）');
  });

  btnTotpClear.addEventListener('click', () => {
    totpInput.value = '';
    setStatusBanner(totpError, 'idle', '');
    resetTotpReadout();
    totpInput.focus();
  });

  const copyTotpHandler = () => {
    copyText(runtime.currentTotpCode, '6 位动态验证码');
  };
  btnCopyTotp.addEventListener('click', copyTotpHandler);
  totpCodeBtn.addEventListener('click', copyTotpHandler);

  // ==================== Native Light-Dismiss Dialog Fallbacks (Modern Web Guidance) ====================

  function bindDialogs() {
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e, dialog) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', (e) => {
          pressedOutside = outside(e, dialog);
        });
        dialog.addEventListener('pointerup', (e) => {
          if (pressedOutside && outside(e, dialog)) dialog.close();
        });
      }
    }

    if (!('commandForElement' in HTMLButtonElement.prototype)) {
      for (const btn of document.querySelectorAll('button[command="show-modal"][commandfor]')) {
        btn.addEventListener('click', () => {
          const target = document.getElementById(btn.getAttribute('commandfor'));
          if (target && typeof target.showModal === 'function' && !target.open) {
            target.showModal();
          }
        });
      }
    }

    if (securityDialog) {
      securityDialog.addEventListener('close', () => {
        securityDialog.returnValue = '';
      });
    }

    btnResetPrefs.addEventListener('click', () => {
      Object.assign(prefs, createDefaultPrefs());
      persistPrefs();
      syncGeneratorControlsFromPrefs();
      syncRedactModeUi();
      regenerateVaultSecret(false);
      showToast('已重置本地偏好与统计计数');
    });
  }

  // ==================== Bootstrap ====================

  syncGeneratorControlsFromPrefs();
  syncRedactModeUi();
  updateVaultStatsText();
  bindDialogs();
  regenerateVaultSecret(false);
  runRedaction();
  resetTotpReadout();
  activateTab(prefs.activeTab, false);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore registration errors in restricted or file:// contexts
      });
    });
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPassVault, { once: true });
  } else {
    initPassVault();
  }
}
