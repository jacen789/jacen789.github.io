/**
 * QR Studio (星码工坊) application controller.
 * Pure helpers are exported at module scope and DOM bootstrapping is strictly guarded
 * with `typeof document !== 'undefined'` so this module imports cleanly in Node.js.
 */
import { runViewTransition } from '../../../shared/view-transition.js';

import {
  encodeQR,
  MAX_BYTES_BY_ECC,
  getUtf8ByteLength,
  normalizeUrl,
  buildWifiPayload,
  buildVcardPayload,
  buildMailtoPayload,
  isSafeWebUrl,
  checkScannability,
} from './qr-encode.js';
import {
  COLOR_PRESETS,
  DEFAULT_STYLE,
  getGradientColors,
  sanitizeEmblem,
  sanitizeCaption,
  renderQrCanvas,
  renderQrSvg,
} from './render.js';
import {
  bindDialogFallback,
  bindGlobalDropAndPaste,
  bindTablist,
  closeDialog,
  copyText,
  createToast,
  downloadBlob,
  handoffReceive,
  isImeEvent,
  openDialog,
  registerServiceWorker,
  shareContent,
} from '../../../shared/app-kit.js';
import { gameStorage } from '../../../shared/game-storage.js';

export const STORAGE_KEY = 'qr_studio_v1';
export const MAX_HISTORY = 10;

export const TEMPLATE_LABELS = Object.freeze({
  url: '网址',
  wifi: 'Wi-Fi',
  vcard: '名片',
  text: '文本',
  mailto: '邮件',
});

export function createDefaultState() {
  return {
    template: 'url',
    ecc: 'M',
    fields: {
      url: 'https://jacen789.github.io/',
      wifiSsid: '',
      wifiPass: '',
      wifiSecurity: 'WPA',
      wifiHidden: false,
      vcName: '',
      vcOrg: '',
      vcPhone: '',
      vcEmail: '',
      vcUrl: '',
      plainText: '',
      mailTo: '',
      mailSubject: '',
      mailBody: '',
    },
    style: { ...DEFAULT_STYLE },
    history: [],
  };
}

export function buildActivePayload(template, fields) {
  switch (template) {
    case 'url':
      return normalizeUrl(fields.url);
    case 'wifi':
      return buildWifiPayload({
        ssid: fields.wifiSsid,
        password: fields.wifiPass,
        security: fields.wifiSecurity,
        hidden: Boolean(fields.wifiHidden),
      });
    case 'vcard':
      return buildVcardPayload({
        name: fields.vcName,
        org: fields.vcOrg,
        phone: fields.vcPhone,
        email: fields.vcEmail,
        url: fields.vcUrl,
      });
    case 'mailto':
      return buildMailtoPayload({
        to: fields.mailTo,
        subject: fields.mailSubject,
        body: fields.mailBody,
      });
    case 'text':
    default:
      return String(fields.plainText ?? '');
  }
}

export function detectPayloadCategory(text) {
  const s = String(text ?? '').trim();
  if (!s) return '空内容';
  if (/^WIFI:/i.test(s)) return 'Wi-Fi 配置';
  if (/^BEGIN:VCARD/i.test(s)) return '电子名片';
  if (/^mailto:/i.test(s)) return '邮件链接';
  if (isSafeWebUrl(s)) return '网址链接';
  return '纯文本';
}

export function buildExportFilename(template, caption, ext) {
  const baseSlug = String(caption || template || 'qrcode')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28) || 'qrcode';
  return `qr-studio-${baseSlug}.${ext}`;
}

export function buildShareSummary(state, payload = '') {
  const raw = String(payload ?? '').trim();
  const template = state?.template;
  const caption = sanitizeCaption(state?.style?.caption ?? state?.caption ?? '');
  if (template === 'wifi' || /^WIFI:/i.test(raw)) {
    const ssidMatch = raw.match(/(?:^|;)S:((?:\\.|[^;])*)/i);
    const parsedSsid = ssidMatch ? ssidMatch[1].replace(/\\([\\;:,"])/g, '$1') : '';
    const ssid = String(state?.fields?.wifiSsid || parsedSsid || '').trim();
    const networkLabel = ssid ? `Wi-Fi · ${ssid}` : 'Wi-Fi 二维码';
    return caption ? `${caption}（${networkLabel}，密码已隐藏）` : `${networkLabel}（密码已隐藏）`;
  }
  return raw || caption || '星码工坊二维码';
}

function withoutWifiPassword(fields) {
  return { ...fields, wifiPass: '' };
}

function historySnapshot(item) {
  const fields = withoutWifiPassword(item.fields);
  if (item.template !== 'wifi') return { ...item, fields };
  // Older records embedded the full payload in their deduplication key too.
  const payload = buildActivePayload('wifi', fields);
  return { ...item, fields, payload, sig: historyKey(item, payload), label: 'Wi-Fi · ' + fields.wifiSsid };
}

export function loadStorageState(storage = null) {
  const defaults = createDefaultState();
  const store = storage || gameStorage({ silent: true });
  if (!store) return defaults;
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      template: TEMPLATE_LABELS[parsed.template] ? parsed.template : defaults.template,
      ecc: ['L', 'M', 'Q', 'H'].includes(parsed.ecc) ? parsed.ecc : defaults.ecc,
      fields: withoutWifiPassword({ ...defaults.fields, ...parsed.fields }),
      style: { ...defaults.style, ...(parsed.style || {}) },
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY).map(historySnapshot) : [],
    };
  } catch {
    return defaults;
  }
}

export function saveStorageState(state, storage = null) {
  const store = storage || gameStorage({ silent: true });
  if (!store) return false;
  try {
    const snapshot = {
      template: state.template,
      ecc: state.ecc,
      fields: withoutWifiPassword(state.fields),
      style: state.style,
      history: (state.history || []).slice(0, MAX_HISTORY).map(historySnapshot),
    };
    store.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

function historyKey(entry, cleanPayload) {
  return `${entry.template}|${cleanPayload}|${entry.style?.fg}|${entry.style?.bg}|${entry.style?.dotStyle}|${entry.style?.eyeStyle}|${entry.style?.caption || ''}`;
}

export function pushHistoryEntry(historyList, entry) {
  entry = historySnapshot(entry);
  const cleanPayload = String(entry.payload ?? '').trim();
  if (!cleanPayload) return historyList.slice(0, MAX_HISTORY);
  const sig = historyKey(entry, cleanPayload);
  const filtered = (historyList || []).filter((item) => item.sig !== sig);
  const record = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    sig,
    template: entry.template,
    ecc: entry.ecc,
    payload: cleanPayload,
    label: entry.label || cleanPayload.slice(0, 40),
    fields: { ...entry.fields },
    style: { ...entry.style },
    savedAt: entry.savedAt || new Date().toISOString(),
  };
  return [record, ...filtered].slice(0, MAX_HISTORY);
}

// ==================== Browser Studio Controller ====================

function initQrStudioApp() {
  const state = loadStorageState();
  let currentQr = null;
  let currentPayload = '';

  // Decoder runtime state
  let barcodeDetector = null;
  let detectorReady = false;
  let cameraStream = null;
  let cameraTimer = null;
  let lastDecodedText = '';

  const $ = (id) => document.getElementById(id);

  // Mode Tabs
  const tabGenerate = $('tab-generate');
  const tabDecode = $('tab-decode');
  const panelGenerate = $('panel-generate');
  const panelDecode = $('panel-decode');
  const modeTabs = [tabGenerate, tabDecode];

  // Template Controls
  const tplButtons = [...document.querySelectorAll('.tpl-btn')];
  const tplPanels = [...document.querySelectorAll('.tpl-fields')];

  const urlInput = $('url-input');
  const btnUrlHttps = $('btn-url-https');
  const btnUrlSample = $('btn-url-sample');

  const wifiSsid = $('wifi-ssid');
  const wifiPass = $('wifi-pass');
  const btnToggleWifiPass = $('btn-toggle-wifi-pass');
  const wifiHidden = $('wifi-hidden');
  const wifiSecRadios = [...document.querySelectorAll('input[name="wifiSecurity"]')];

  const vcName = $('vc-name');
  const vcOrg = $('vc-org');
  const vcPhone = $('vc-phone');
  const vcEmail = $('vc-email');
  const vcUrl = $('vc-url');

  const textInput = $('text-input');
  const mailTo = $('mail-to');
  const mailSubject = $('mail-subject');
  const mailBody = $('mail-body');

  // Telemetry & ECC
  const headerByteBadge = $('header-byte-badge');
  const capacityText = $('capacity-text');
  const capacityFill = $('capacity-fill');
  const payloadPreview = $('payload-preview');
  const encodeError = $('encode-error');
  const encodeErrorText = $('encode-error-text');
  const eccButtons = [...document.querySelectorAll('.ecc-btn')];

  // Styling Controls
  const dotButtons = [...document.querySelectorAll('.dot-btn')];
  const eyeButtons = [...document.querySelectorAll('.eye-btn')];
  const presetButtons = [...document.querySelectorAll('.preset-chip')];
  const colorFg = $('color-fg');
  const colorBg = $('color-bg');
  const colorFgHex = $('color-fg-hex');
  const colorBgHex = $('color-bg-hex');
  const btnSwapColors = $('btn-swap-colors');
  const styleGradient = $('style-gradient');
  const styleQuiet = $('style-quiet');
  const styleQuietVal = $('style-quiet-val');
  const styleEmblem = $('style-emblem');
  const styleCaption = $('style-caption');
  const btnResetStyle = $('btn-reset-style');

  // Preview Pedestal & Scannability
  const canvas = $('qr-preview-canvas');
  const proof = $('proof');
  const proofStatus = $('proof-status');
  const showcase = $('showcase');
  const presentation = $('showcase-code');
  const showButtons = document.querySelectorAll('.show-code');
  bindDialogFallback(showcase);
  for (const button of showButtons) {
    button.onclick = () => {
      if (!currentQr) return;
      presentation.width = canvas.width;
      presentation.height = canvas.height;
      presentation.getContext('2d').drawImage(canvas, 0, 0);
      openDialog(showcase);
    };
  }
  showcase.onclose = () => {
    presentation.width = 0;
    presentation.height = 0;
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (showcase.open) closeDialog(showcase);
      stopCamera();
    }
  });
  const previewIssue = $('preview-issue');
  $('proof-open').onclick = () => {
    const tab = document.querySelector('#panel-generate .mobile-pages button:last-child');
    tab?.click();
    canvas.scrollIntoView({ block: 'center' });
    tab?.focus({ preventScroll: true });
  };
  const specPill = $('spec-pill');
  const metaVersion = $('meta-version');
  const metaEccMask = $('meta-ecc-mask');
  const metaBytes = $('meta-bytes');
  const scanBox = $('scannability-box');
  const scanIcon = $('scan-icon');
  const scanVerdict = $('scan-verdict');
  const scanBarFill = $('scan-bar-fill');
  const scanWarnings = $('scan-warnings');
  const btnFixEccH = $('btn-fix-ecc-h');

  // Export & History
  const btnExportPng = $('btn-export-png');
  const btnExportSvg = $('btn-export-svg');
  const btnCopyPng = $('btn-copy-png');
  const btnPrintCard = $('btn-print-card');
  const historyCount = $('history-count');
  const historyEmpty = $('history-empty');
  const historyList = $('history-list');
  const btnSaveHistory = $('btn-save-history');
  const btnClearHistory = $('btn-clear-history');

  // Decoder DOM
  const decoderEnginePill = $('decoder-engine-pill');
  const decoderUnsupportedBanner = $('decoder-unsupported-banner');
  const decodeDropzone = $('decode-dropzone');
  const decodeFileInput = $('decode-file-input');
  const btnCameraToggle = $('btn-camera-toggle');
  const btnCameraLabel = $('btn-camera-label');
  const btnDecodeCurrent = $('btn-decode-current');
  const cameraStage = $('camera-stage');
  const cameraVideo = $('camera-video');
  const cameraHint = $('camera-hint');
  const decodePreviewWrap = $('decode-preview-wrap');
  const decodePreviewImg = $('decode-preview-img');
  const decodeEmpty = $('decode-empty');
  const decodeResultBox = $('decode-result-box');
  const decodeResultText = $('decode-result-text');
  const decodeTypePill = $('decode-type-pill');
  const btnDecodeCopy = $('btn-decode-copy');
  const btnDecodeOpen = $('btn-decode-open');
  const btnDecodeRedesign = $('btn-decode-redesign');
  const toastEl = $('studio-toast');
  const showToast = createToast(toastEl, 2400, 'is-visible');

  // ==================== Sync Inputs <-> State ====================

  function hydrateControlsFromState() {
    urlInput.value = state.fields.url || '';
    wifiSsid.value = state.fields.wifiSsid || '';
    wifiPass.value = state.fields.wifiPass || '';
    wifiHidden.checked = Boolean(state.fields.wifiHidden);
    for (const r of wifiSecRadios) {
      r.checked = r.value === (state.fields.wifiSecurity || 'WPA');
    }
    vcName.value = state.fields.vcName || '';
    vcOrg.value = state.fields.vcOrg || '';
    vcPhone.value = state.fields.vcPhone || '';
    vcEmail.value = state.fields.vcEmail || '';
    vcUrl.value = state.fields.vcUrl || '';
    textInput.value = state.fields.plainText || '';
    mailTo.value = state.fields.mailTo || '';
    mailSubject.value = state.fields.mailSubject || '';
    mailBody.value = state.fields.mailBody || '';

    colorFg.value = state.style.fg || '#0b0f17';
    colorBg.value = state.style.bg || '#ffffff';
    colorFgHex.textContent = colorFg.value.toLowerCase();
    colorBgHex.textContent = colorBg.value.toLowerCase();
    styleGradient.checked = Boolean(state.style.useGradient);
    styleQuiet.value = String(state.style.quietZone ?? 4);
    styleQuiet.setAttribute('aria-valuetext', `${styleQuiet.value} 格`);
    styleQuietVal.textContent = `${styleQuiet.value} 格`;
    styleEmblem.value = state.style.emblem || '';
    styleCaption.value = state.style.caption || '';

    syncActiveButtons();
  }

  function syncActiveButtons() {
    for (const btn of tplButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.template === state.template));
    }
    for (const panel of tplPanels) {
      panel.hidden = panel.dataset.tplPanel !== state.template;
    }
    for (const btn of eccButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.ecc === state.ecc));
    }
    for (const btn of dotButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.dot === state.style.dotStyle));
    }
    for (const btn of eyeButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.eye === state.style.eyeStyle));
    }
    const fgLow = (state.style.fg || '').toLowerCase();
    const bgLow = (state.style.bg || '').toLowerCase();
    for (const btn of presetButtons) {
      const preset = COLOR_PRESETS.find((p) => p.id === btn.dataset.preset);
      const matched = Boolean(
        preset &&
        !state.style.useGradient &&
        preset.fg.toLowerCase() === fgLow &&
        preset.bg.toLowerCase() === bgLow
      );
      btn.setAttribute('aria-pressed', String(matched));
    }
  }

  function collectFieldsFromInputs() {
    const selectedSec = wifiSecRadios.find((r) => r.checked)?.value || 'WPA';
    state.fields = {
      url: urlInput.value,
      wifiSsid: wifiSsid.value,
      wifiPass: wifiPass.value,
      wifiSecurity: selectedSec,
      wifiHidden: wifiHidden.checked,
      vcName: vcName.value,
      vcOrg: vcOrg.value,
      vcPhone: vcPhone.value,
      vcEmail: vcEmail.value,
      vcUrl: vcUrl.value,
      plainText: textInput.value,
      mailTo: mailTo.value,
      mailSubject: mailSubject.value,
      mailBody: mailBody.value,
    };
    wifiPass.disabled = selectedSec === 'nopass';
    btnToggleWifiPass.disabled = wifiPass.disabled;
    if (wifiPass.disabled || state.template !== 'wifi') {
      wifiPass.type = 'password';
      btnToggleWifiPass.setAttribute('aria-pressed', 'false');
      btnToggleWifiPass.textContent = '显示密码';
      btnToggleWifiPass.setAttribute('aria-label', '显示 Wi-Fi 密码');
    }
  }

  // ==================== Core Render Pipeline ====================

  function updateScannabilityUI() {
    const grad = getGradientColors(state.style);
    const hasEmblem = Boolean(sanitizeEmblem(state.style.emblem));
    const check = checkScannability({
      fg: state.style.useGradient ? grad.start : state.style.fg,
      bg: state.style.bg,
      fgEnd: state.style.useGradient ? grad.end : null,
      useGradient: Boolean(state.style.useGradient),
      hasEmblem,
      ecc: state.ecc,
      quietZone: Number(state.style.quietZone ?? 4),
    });

    scanBox.dataset.level = check.level;
    scanIcon.textContent =
      check.level === 'excellent' || check.level === 'good'
        ? '✓'
        : check.level === 'danger'
          ? '✕'
          : '!';
    scanVerdict.textContent = `${check.formattedRatio} · ${check.label}`;

    const pct = Math.min(100, Math.max(8, Math.round((check.ratio / 21) * 100)));
    scanBarFill.style.width = `${pct}%`;

    scanWarnings.replaceChildren();
    if (check.warnings.length > 0) {
      for (const msg of check.warnings) {
        const li = document.createElement('li');
        li.textContent = msg;
        scanWarnings.appendChild(li);
      }
      scanWarnings.hidden = false;
    } else {
      scanWarnings.hidden = true;
    }

    btnFixEccH.hidden = !check.suggestEccH;
  }

  function renderStudio({ persist = true } = {}) {
    collectFieldsFromInputs();
    const rawPayload = buildActivePayload(state.template, state.fields);
    currentPayload = rawPayload;

    const byteLen = getUtf8ByteLength(rawPayload);
    const maxCap = MAX_BYTES_BY_ECC[state.ecc];
    headerByteBadge.textContent = `${byteLen} / ${maxCap} 字节`;
    const protectedWifi = state.template === 'wifi' && !wifiPass.disabled;
    const visiblePayload = protectedWifi && wifiPass.value && wifiPass.type === 'password'
      ? buildActivePayload('wifi', { ...state.fields, wifiPass: '••••••' }) : rawPayload;
    payloadPreview.textContent = visiblePayload || '（等待输入内容）';

    const pct = Math.min(100, Math.round((byteLen / maxCap) * 100));
    capacityFill.style.width = `${Math.max(byteLen > 0 ? 4 : 0, pct)}%`;
    capacityFill.dataset.state = byteLen > maxCap ? 'overflow' : pct >= 82 ? 'warn' : 'ok';

    try {
      if (!rawPayload) throw new Error('请先填写内容，再生成二维码。');
      if (protectedWifi && !wifiPass.value) throw new Error('请填写 Wi-Fi 密码，或选择无密码网络。');
      const qr = encodeQR(rawPayload, state.ecc);
      currentQr = qr;
      encodeError.hidden = true;

      renderQrCanvas(canvas, qr, state.style);
      proof.height = Math.round(proof.width * canvas.height / canvas.width);
      proof.getContext('2d').drawImage(canvas, 0, 0, proof.width, proof.height);

      specPill.textContent = `V${qr.version} · ${qr.size}×${qr.size} · ${qr.ecc}`;
      metaVersion.textContent = `V${qr.version} (${qr.size}×${qr.size})`;
      metaEccMask.textContent = `${qr.ecc} · #${qr.mask}`;
      metaBytes.textContent = `${byteLen} B`;
      capacityText.textContent = `${byteLen} / ${maxCap} 字节 · V${qr.version}`;

      setExportsDisabled(false);
    } catch (err) {
      currentQr = null;
      encodeErrorText.textContent = err instanceof Error ? err.message : '编码超出当前容错容量上限';
      encodeError.hidden = !rawPayload;
      previewIssue.textContent = encodeErrorText.textContent;
      specPill.textContent = '暂无可导出的二维码';
      metaVersion.textContent = metaEccMask.textContent = '—';
      metaBytes.textContent = byteLen + ' B';
      capacityText.textContent = `${byteLen} / ${maxCap} 字节`;
      setExportsDisabled(true);
    }

    canvas.hidden = proof.hidden = $('proof-open').hidden = !currentQr;
    previewIssue.hidden = !!currentQr;
    updateScannabilityUI();
    for (const button of showButtons) button.disabled = !currentQr;
    proofStatus.textContent = currentQr ? scanVerdict.textContent : previewIssue.textContent;
    if (persist) {
      saveStorageState(state);
    }
  }

  function setExportsDisabled(disabled) {
    btnExportPng.disabled = disabled;
    btnExportSvg.disabled = disabled;
    btnCopyPng.disabled = disabled;
    btnPrintCard.disabled = disabled;
    const btnShare = $('btn-share-qr');
    if (btnShare) btnShare.disabled = disabled;
  }

  // ==================== History Rendering ====================

  function formatTimeShort(iso) {
    try {
      const d = new Date(iso);
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const mi = String(d.getMinutes()).padStart(2, '0');
      return `${mm}-${dd} ${hh}:${mi}`;
    } catch {
      return '';
    }
  }

  function buildHistoryLabel() {
    const cap = sanitizeCaption(state.style.caption);
    if (cap) return cap;
    if (state.template === 'wifi' && state.fields.wifiSsid) return `Wi-Fi · ${state.fields.wifiSsid}`;
    if (state.template === 'vcard' && state.fields.vcName) return `名片 · ${state.fields.vcName}`;
    if (state.template === 'mailto' && state.fields.mailTo) return `邮件 · ${state.fields.mailTo}`;
    return (currentPayload || '星码记录').slice(0, 42);
  }

  function saveCurrentToHistory({ announce = false } = {}) {
    if (!currentQr || !currentPayload) {
      if (announce) showToast('请先输入有效内容再存入记录');
      return;
    }
    state.history = pushHistoryEntry(state.history, {
      template: state.template,
      ecc: state.ecc,
      payload: currentPayload,
      label: buildHistoryLabel(),
      fields: state.fields,
      style: state.style,
    });
    saveStorageState(state);
    renderHistoryList();
    if (announce) showToast('已存入本地记录');
  }

  function renderHistoryList() {
    const items = state.history || [];
    historyCount.textContent = `${items.length} / ${MAX_HISTORY}`;
    historyList.replaceChildren();

    if (items.length === 0) {
      historyEmpty.hidden = false;
      historyList.hidden = true;
      return;
    }

    historyEmpty.hidden = true;
    historyList.hidden = false;

    for (const item of items) {
      const li = document.createElement('li');
      li.className = 'history-item';

      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'history-restore-btn';

      const swatch = document.createElement('span');
      swatch.className = 'history-swatch';
      swatch.setAttribute('aria-hidden', 'true');
      const fg = item.style?.fg || '#0b0f17';
      const bg = item.style?.bg || '#ffffff';
      swatch.style.background = `linear-gradient(135deg, ${fg} 50%, ${bg} 50%)`;

      const meta = document.createElement('span');
      meta.className = 'history-meta';

      const title = document.createElement('span');
      title.className = 'history-title';
      title.textContent = item.label || item.payload;

      const sub = document.createElement('span');
      sub.className = 'history-sub';
      const tplTag = TEMPLATE_LABELS[item.template] || '内容';
      sub.textContent = `${tplTag} · ECC ${item.ecc || 'M'} · ${formatTimeShort(item.savedAt)}`;

      meta.appendChild(title);
      meta.appendChild(sub);
      restoreBtn.appendChild(swatch);
      restoreBtn.appendChild(meta);

      restoreBtn.addEventListener('click', () => {
        state.template = TEMPLATE_LABELS[item.template] ? item.template : 'text';
        state.ecc = ['L', 'M', 'Q', 'H'].includes(item.ecc) ? item.ecc : 'M';
        state.fields = { ...createDefaultState().fields, ...(item.fields || {}) };
        state.style = { ...DEFAULT_STYLE, ...(item.style || {}) };
        hydrateControlsFromState();
        renderStudio();
        showToast('已恢复历史方案');
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'history-del-btn';
      delBtn.setAttribute('aria-label', `删除记录：${item.label || item.payload}`);
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => {
        state.history = state.history.filter((entry) => entry.id !== item.id);
        saveStorageState(state);
        renderHistoryList();
      });

      li.appendChild(restoreBtn);
      li.appendChild(delBtn);
      historyList.appendChild(li);
    }
  }

  // ==================== Exports (PNG, SVG, Clipboard, Print) ====================

  function triggerDownload(blob, filename) {
    downloadBlob(blob, filename, 1000);
  }

  function exportPng() {
    if (!currentQr) return;
    renderQrCanvas(canvas, currentQr, { ...state.style, exportSize: 1024 });
    canvas.toBlob((blob) => {
      if (!blob) {
        showToast('PNG 生成失败，请重试');
        return;
      }
      const filename = buildExportFilename(state.template, state.style.caption, 'png');
      triggerDownload(blob, filename);
      saveCurrentToHistory();
      showToast(`已下载 ${filename}`);
    }, 'image/png');
  }

  function exportSvg() {
    if (!currentQr) return;
    const svgString = renderQrSvg(currentQr, { ...state.style, exportSize: 1024 });
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const filename = buildExportFilename(state.template, state.style.caption, 'svg');
    triggerDownload(blob, filename);
    saveCurrentToHistory();
    showToast(`已下载矢量 ${filename}`);
  }

  async function copyPngToClipboard() {
    if (!currentQr) return;
    if (!navigator.clipboard || typeof navigator.clipboard.write !== 'function' || typeof ClipboardItem === 'undefined') {
      showToast('当前浏览器不支持复制图片，请直接下载 PNG');
      return;
    }
    try {
      renderQrCanvas(canvas, currentQr, { ...state.style, exportSize: 1024 });
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('toBlob failed');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      saveCurrentToHistory();
      showToast('已复制 1024px 二维码图片到剪贴板');
    } catch {
      showToast('剪贴板写入被拦截，请改用「下载 PNG」');
    }
  }

  // ==================== Mode Tabs & Keyboard Navigation ====================

  function switchMode(mode) {
    const isGenerate = mode === 'generate';
    runViewTransition(() => {
      tabGenerate.setAttribute('aria-selected', String(isGenerate));
      tabGenerate.tabIndex = isGenerate ? 0 : -1;
      tabDecode.setAttribute('aria-selected', String(!isGenerate));
      tabDecode.tabIndex = isGenerate ? -1 : 0;

      panelGenerate.hidden = !isGenerate;
      panelDecode.hidden = isGenerate;
    });

    if (isGenerate) {
      stopCamera();
    }
  }

  bindTablist(modeTabs, (tab) => switchMode(tab === tabGenerate ? 'generate' : 'decode'));

  // ==================== Local Decoder (BarcodeDetector + Camera) ====================

  async function initDecoderEngine() {
    if (typeof globalThis.BarcodeDetector === 'undefined') {
      detectorReady = false;
      decoderEnginePill.dataset.state = 'unsupported';
      decoderEnginePill.textContent = '浏览器未开放原生解码 API';
      decoderUnsupportedBanner.hidden = false;
      return;
    }
    try {
      if (typeof globalThis.BarcodeDetector.getSupportedFormats === 'function') {
        const formats = await globalThis.BarcodeDetector.getSupportedFormats();
        if (!formats.includes('qr_code')) {
          throw new Error('qr_code format unavailable');
        }
      }
      barcodeDetector = new globalThis.BarcodeDetector({ formats: ['qr_code'] });
      detectorReady = true;
      decoderEnginePill.dataset.state = 'ready';
      decoderEnginePill.textContent = '原生离线解码引擎就绪';
      decoderUnsupportedBanner.hidden = true;
    } catch {
      detectorReady = false;
      decoderEnginePill.dataset.state = 'unsupported';
      decoderEnginePill.textContent = '不支持 qr_code 原生解码';
      decoderUnsupportedBanner.hidden = false;
    }
  }

  function showDecodedResult(text) {
    lastDecodedText = text;
    decodeEmpty.hidden = true;
    decodeResultBox.hidden = false;
    decodeResultText.textContent = text;

    const category = detectPayloadCategory(text);
    decodeTypePill.textContent = category;
    decodeTypePill.hidden = false;

    if (isSafeWebUrl(text)) {
      btnDecodeOpen.href = text.trim();
      btnDecodeOpen.hidden = false;
    } else {
      btnDecodeOpen.removeAttribute('href');
      btnDecodeOpen.hidden = true;
    }
  }

  async function decodeImageSource(source, previewUrl = null) {
    if (previewUrl) {
      decodePreviewImg.src = previewUrl;
      decodePreviewWrap.hidden = false;
    }
    if (!detectorReady || !barcodeDetector) {
      showToast('当前浏览器不支持原生 BarcodeDetector，仅预览图像');
      return false;
    }
    try {
      const results = await barcodeDetector.detect(source);
      if (results && results.length > 0 && results[0].rawValue) {
        showDecodedResult(results[0].rawValue);
        showToast('二维码识别成功');
        return true;
      }
      showToast('未在图像中检测到清晰的二维码，请尝试裁剪或提高对比度');
      return false;
    } catch {
      showToast('图像识别失败，请确认图片格式完整');
      return false;
    }
  }

  function loadDecodePreview(url) {
    return new Promise((resolve) => {
      const done = () => resolve();
      decodePreviewImg.addEventListener('load', done, { once: true });
      decodePreviewImg.addEventListener('error', done, { once: true });
      decodePreviewImg.src = url;
      decodePreviewWrap.hidden = false;
    });
  }

  async function handleDecodeFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('请提供有效的图片文件');
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      if (typeof createImageBitmap === 'function') {
        try {
          const bitmap = await createImageBitmap(file);
          try {
            await Promise.all([
              loadDecodePreview(url),
              decodeImageSource(bitmap, null),
            ]);
          } finally {
            bitmap.close?.();
          }
          return;
        } catch {
          // Fallback to HTMLImageElement below
        }
      }
      await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = async () => {
          try {
            await Promise.all([
              loadDecodePreview(url),
              decodeImageSource(img, null),
            ]);
            resolve();
          } catch (err) {
            reject(err);
          }
        };
        img.onerror = () => reject(new Error('decode image load failed'));
        img.src = url;
      });
    } catch {
      showToast('图像识别失败，请确认图片格式完整');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function stopCamera() {
    if (cameraTimer) {
      clearInterval(cameraTimer);
      cameraTimer = null;
    }
    if (cameraStream) {
      for (const track of cameraStream.getTracks()) {
        track.stop();
      }
      cameraStream = null;
    }
    cameraVideo.srcObject = null;
    cameraStage.hidden = true;
    btnCameraLabel.textContent = '启动摄像头扫码';
  }

  async function toggleCameraScanner() {
    if (cameraStream) {
      stopCamera();
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      showToast('当前浏览器环境不支持调用摄像头');
      return;
    }
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      cameraVideo.srcObject = cameraStream;
      await cameraVideo.play();
      cameraStage.hidden = false;
      btnCameraLabel.textContent = '停止摄像头';

      if (!detectorReady || !barcodeDetector) {
        cameraHint.textContent = '摄像头已开启，但当前浏览器不支持原生 BarcodeDetector 自动解码';
        return;
      }

      cameraHint.textContent = '将二维码置于取景框内，自动离线扫描…';
      let busy = false;
      cameraTimer = setInterval(async () => {
        if (busy || !cameraStream || cameraVideo.readyState < 2) return;
        busy = true;
        try {
          const hits = await barcodeDetector.detect(cameraVideo);
          if (hits && hits.length > 0 && hits[0].rawValue) {
            showDecodedResult(hits[0].rawValue);
            showToast('摄像头识别成功！');
            stopCamera();
          }
        } catch {
          // Ignore transient video frame errors
        } finally {
          busy = false;
        }
      }, 280);
    } catch {
      showToast('无法访问摄像头，请检查权限或使用图片导入');
      stopCamera();
    }
  }

  // ==================== Wire Event Listeners ====================

  for (const btn of tplButtons) {
    btn.addEventListener('click', () => {
      state.template = btn.dataset.template;
      syncActiveButtons();
      renderStudio();
    });
  }

  $('content-form').addEventListener('input', () => renderStudio());
  $('content-form').addEventListener('change', () => renderStudio());
  $('content-form').addEventListener('submit', (e) => e.preventDefault());

  btnUrlHttps.addEventListener('click', () => {
    urlInput.value = normalizeUrl(urlInput.value);
    renderStudio();
    showToast('已规范化为 https://');
  });

  btnUrlSample.addEventListener('click', () => {
    urlInput.value = 'https://jacen789.github.io/';
    renderStudio();
  });

  btnToggleWifiPass.addEventListener('click', () => {
    const showing = wifiPass.type === 'text';
    wifiPass.type = showing ? 'password' : 'text';
    btnToggleWifiPass.setAttribute('aria-pressed', String(!showing));
    btnToggleWifiPass.textContent = showing ? '显示密码' : '隐藏密码';
    btnToggleWifiPass.setAttribute('aria-label', showing ? '显示 Wi-Fi 密码' : '隐藏 Wi-Fi 密码');
    renderStudio({ persist: false });
  });

  for (const btn of eccButtons) {
    btn.addEventListener('click', () => {
      state.ecc = btn.dataset.ecc;
      syncActiveButtons();
      renderStudio();
    });
  }

  btnFixEccH.addEventListener('click', () => {
    state.ecc = 'H';
    syncActiveButtons();
    renderStudio();
    showToast('已切换至 H (30%) 最高容错等级');
  });

  for (const btn of dotButtons) {
    btn.addEventListener('click', () => {
      state.style.dotStyle = btn.dataset.dot;
      syncActiveButtons();
      renderStudio();
    });
  }

  for (const btn of eyeButtons) {
    btn.addEventListener('click', () => {
      state.style.eyeStyle = btn.dataset.eye;
      syncActiveButtons();
      renderStudio();
    });
  }

  for (const btn of presetButtons) {
    btn.addEventListener('click', () => {
      const preset = COLOR_PRESETS.find((p) => p.id === btn.dataset.preset);
      if (!preset) return;
      state.style.fg = preset.fg;
      state.style.bg = preset.bg;
      state.style.useGradient = false;
      colorFg.value = preset.fg;
      colorBg.value = preset.bg;
      colorFgHex.textContent = preset.fg;
      colorBgHex.textContent = preset.bg;
      styleGradient.checked = false;
      syncActiveButtons();
      renderStudio();
    });
  }

  colorFg.addEventListener('input', () => {
    state.style.fg = colorFg.value;
    colorFgHex.textContent = colorFg.value.toLowerCase();
    syncActiveButtons();
    renderStudio();
  });

  colorBg.addEventListener('input', () => {
    state.style.bg = colorBg.value;
    colorBgHex.textContent = colorBg.value.toLowerCase();
    syncActiveButtons();
    renderStudio();
  });

  btnSwapColors.addEventListener('click', () => {
    const prevFg = state.style.fg;
    state.style.fg = state.style.bg;
    state.style.bg = prevFg;
    colorFg.value = state.style.fg;
    colorBg.value = state.style.bg;
    colorFgHex.textContent = state.style.fg.toLowerCase();
    colorBgHex.textContent = state.style.bg.toLowerCase();
    syncActiveButtons();
    renderStudio();
  });

  styleGradient.addEventListener('change', () => {
    state.style.useGradient = styleGradient.checked;
    syncActiveButtons();
    renderStudio();
  });

  styleQuiet.addEventListener('input', () => {
    state.style.quietZone = Number(styleQuiet.value);
    styleQuiet.setAttribute('aria-valuetext', `${state.style.quietZone} 格`);
    styleQuietVal.textContent = `${state.style.quietZone} 格`;
    renderStudio();
  });

  styleEmblem.addEventListener('input', () => {
    state.style.emblem = styleEmblem.value;
    renderStudio();
  });

  for (const chip of document.querySelectorAll('.emblem-chip')) {
    chip.addEventListener('click', () => {
      const val = chip.dataset.emblem || '';
      styleEmblem.value = val;
      state.style.emblem = val;
      renderStudio();
    });
  }

  styleCaption.addEventListener('input', () => {
    state.style.caption = styleCaption.value;
    renderStudio();
  });

  for (const chip of document.querySelectorAll('.caption-chip')) {
    chip.addEventListener('click', () => {
      const val = chip.dataset.caption || '';
      styleCaption.value = val;
      state.style.caption = val;
      renderStudio();
    });
  }

  btnResetStyle.addEventListener('click', () => {
    state.style = { ...DEFAULT_STYLE };
    hydrateControlsFromState();
    renderStudio();
    showToast('已恢复默认光学样式');
  });

  btnExportPng.addEventListener('click', exportPng);
  btnExportSvg.addEventListener('click', exportSvg);
  btnCopyPng.addEventListener('click', copyPngToClipboard);
  btnPrintCard.addEventListener('click', () => {
    if (!currentQr) return;
    saveCurrentToHistory();
    window.print();
  });

  let clearHistoryArmed = false;
  let clearHistoryTimer = 0;
  function disarmClearHistory() {
    clearHistoryArmed = false;
    clearTimeout(clearHistoryTimer);
    clearHistoryTimer = 0;
    btnClearHistory.textContent = '清空';
    delete btnClearHistory.dataset.armed;
  }

  btnSaveHistory.addEventListener('click', () => {
    disarmClearHistory();
    saveCurrentToHistory({ announce: true });
  });
  btnClearHistory.addEventListener('click', () => {
    if (!state.history.length) {
      disarmClearHistory();
      showToast('当前暂无本地历史记录');
      return;
    }
    if (!clearHistoryArmed) {
      clearHistoryArmed = true;
      btnClearHistory.textContent = '确认清空？';
      btnClearHistory.dataset.armed = 'true';
      clearTimeout(clearHistoryTimer);
      clearHistoryTimer = setTimeout(disarmClearHistory, 4000);
      showToast('再次点击「确认清空？」清空全部本地记录');
      return;
    }
    disarmClearHistory();
    state.history = [];
    saveStorageState(state);
    renderHistoryList();
    showToast('已清空本地历史记录');
  });
  btnClearHistory.addEventListener('blur', disarmClearHistory);

  // Decoder Interactions (file drops & clipboard pastes flow once via bindGlobalDropAndPaste)
  decodeDropzone.addEventListener('click', () => decodeFileInput.click());
  decodeDropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !isImeEvent(e)) decodeFileInput.click();
    if (e.key === ' ') e.preventDefault();
  });
  decodeDropzone.addEventListener('keyup', (e) => {
    if (e.key === ' ') decodeFileInput.click();
  });

  decodeFileInput.addEventListener('change', () => {
    const file = decodeFileInput.files?.[0];
    if (file) handleDecodeFile(file);
    decodeFileInput.value = '';
  });

  decodeDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    decodeDropzone.classList.add('is-dragover');
  });
  decodeDropzone.addEventListener('dragleave', () => {
    decodeDropzone.classList.remove('is-dragover');
  });
  decodeDropzone.addEventListener('drop', () => {
    decodeDropzone.classList.remove('is-dragover');
  });

  btnCameraToggle.addEventListener('click', toggleCameraScanner);

  btnDecodeCurrent.addEventListener('click', async () => {
    if (!currentQr) {
      showToast('工坊尚未生成有效二维码');
      return;
    }
    const previewDataUrl = canvas.toDataURL('image/png');
    await decodeImageSource(canvas, previewDataUrl);
  });

  btnDecodeCopy.addEventListener('click', async () => {
    if (!lastDecodedText) return;
    const ok = await copyText(lastDecodedText);
    showToast(ok ? '已复制识别内容' : '复制失败，请手动选中文本复制');
  });

  btnDecodeRedesign.addEventListener('click', () => {
    if (!lastDecodedText) return;
    if (isSafeWebUrl(lastDecodedText)) {
      state.template = 'url';
      state.fields.url = lastDecodedText.trim();
    } else {
      state.template = 'text';
      state.fields.plainText = lastDecodedText;
    }
    hydrateControlsFromState();
    renderStudio();
    switchMode('generate');
    showToast('已导入工坊，可自由定制配色与样式');
  });

  const btnShareQr = $('btn-share-qr');
  if (btnShareQr) {
    btnShareQr.addEventListener('click', async () => {
      if (!currentQr) return;
      saveCurrentToHistory();
      const filename = buildExportFilename(state.template, state.style.caption, 'png');
      let files = null;
      if (typeof File === 'function' && typeof canvas.toBlob === 'function') {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (blob) files = [new File([blob], filename, { type: 'image/png' })];
      }
      const shareText = buildShareSummary(state, currentPayload);
      const res = await shareContent({ title: '星码工坊二维码', text: shareText, files });
      if (res === 'shared') showToast('已调起系统分享');
      else if (res === 'copied') {
        showToast(state.template === 'wifi' ? '已复制 Wi-Fi 分享摘要（密码未明文复制）' : '已复制二维码内容到剪贴板');
      }
    });
  }

  window.addEventListener('pagehide', stopCamera);

  function applyIncomingText(rawText) {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) return false;
    if (isSafeWebUrl(trimmed)) {
      state.template = 'url';
      state.fields.url = trimmed;
    } else {
      state.template = 'text';
      state.fields.plainText = trimmed;
    }
    return true;
  }

  // Support cross-work incoming ?text= / ?url= or local handoff
  const params = new URLSearchParams(window.location.search);
  applyIncomingText(params.get('text') || params.get('url') || handoffReceive('qr-studio')?.text || '');

  bindGlobalDropAndPaste({
    onFiles: (files) => {
      const img = files.find((f) => f.type?.startsWith('image/'));
      if (!img) return;
      switchMode('decode');
      handleDecodeFile(img);
    },
    onText: (text) => {
      if (!applyIncomingText(text)) return;
      switchMode('generate');
      hydrateControlsFromState();
      renderStudio();
      showToast('已从剪贴板生成二维码');
    },
  });

  // Register Service Worker
  registerServiceWorker();

  // Boot initial state
  hydrateControlsFromState();
  renderStudio({ persist: false });
  renderHistoryList();
  initDecoderEngine();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initQrStudioApp, { once: true });
  } else {
    initQrStudioApp();
  }
}
