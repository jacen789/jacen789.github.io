import {
  parseJpegExif,
  formatExifSummary,
  formatBytes,
  buildExifApp1Segment,
  injectExifIntoJpeg,
} from './exif.js';
import {
  OUTPUT_FORMATS,
  RESIZE_PRESETS,
  FRAME_STYLES,
  computeSavings,
  computeHistogramBins,
  buildExportFilename,
  detectSupportedFormats,
  renderProcessedCanvas,
} from './processor.js';
import { createZip, buildBatchZipFilename } from './zip.js';
import {
  bindGlobalDropAndPaste,
  bindIds,
  consumeLaunchFiles,
  createToast,
  downloadBlob as triggerBlobDownload,
  el,
  handoffReceive,
  handoffSend,
  isImeEvent,
  registerServiceWorker,
  shareContent,
} from '../../../shared/app-kit.js';
import { gameStorage, readJson, writeJson } from '../../../shared/game-storage.js';

export const PREFS_STORAGE_KEY = 'pixel_lab_prefs_v1';

export const DEFAULT_PREFS = Object.freeze({
  format: 'webp',
  quality: 82,
  resizePreset: 'original',
  customW: '',
  customH: '',
  frameStyle: 'none',
  watermarkEnabled: false,
  watermarkText: '© jacen789',
  watermarkPosition: 'bottom-right',
  watermarkOpacity: 72,
  watermarkScale: 100,
  compareMode: 'split',
  showHistogram: true,
});

export function loadPrefs(storage = gameStorage({ silent: true })) {
  const merged = { ...DEFAULT_PREFS };
  const parsed = readJson(PREFS_STORAGE_KEY, null, { storage });
  if (!parsed || typeof parsed !== 'object') return merged;

  if (parsed.format && OUTPUT_FORMATS[parsed.format]) merged.format = parsed.format;
  if (Number.isFinite(Number(parsed.quality))) {
    merged.quality = Math.min(100, Math.max(10, Math.round(Number(parsed.quality))));
  }
  if (parsed.resizePreset && RESIZE_PRESETS[parsed.resizePreset]) {
    merged.resizePreset = parsed.resizePreset;
  }
  if (typeof parsed.customW === 'string' || typeof parsed.customW === 'number') {
    merged.customW = String(parsed.customW);
  }
  if (typeof parsed.customH === 'string' || typeof parsed.customH === 'number') {
    merged.customH = String(parsed.customH);
  }
  if (parsed.frameStyle && FRAME_STYLES[parsed.frameStyle]) {
    merged.frameStyle = parsed.frameStyle;
  }
  merged.watermarkEnabled = Boolean(parsed.watermarkEnabled);
  if (typeof parsed.watermarkText === 'string') {
    merged.watermarkText = parsed.watermarkText.slice(0, 48);
  }
  if (['bottom-right', 'bottom-left', 'center'].includes(parsed.watermarkPosition)) {
    merged.watermarkPosition = parsed.watermarkPosition;
  }
  if (Number.isFinite(Number(parsed.watermarkOpacity))) {
    merged.watermarkOpacity = Math.min(100, Math.max(15, Math.round(Number(parsed.watermarkOpacity))));
  }
  if (Number.isFinite(Number(parsed.watermarkScale))) {
    merged.watermarkScale = Math.min(180, Math.max(60, Math.round(Number(parsed.watermarkScale))));
  }
  if (parsed.compareMode === 'split' || parsed.compareMode === 'side') {
    merged.compareMode = parsed.compareMode;
  }
  if (typeof parsed.showHistogram === 'boolean') {
    merged.showHistogram = parsed.showHistogram;
  }
  return merged;
}

export function savePrefs(prefs, storage = gameStorage({ silent: true })) {
  writeJson(PREFS_STORAGE_KEY, prefs, { storage });
}

export function buildSettingsSignature(prefs) {
  return JSON.stringify([
    prefs.format,
    prefs.quality,
    prefs.resizePreset,
    prefs.customW,
    prefs.customH,
    prefs.frameStyle,
    prefs.watermarkEnabled,
    prefs.watermarkText,
    prefs.watermarkPosition,
    prefs.watermarkOpacity,
    prefs.watermarkScale,
  ]);
}

/**
 * Procedurally synthesizes a crisp 1600x1067 golden-hour alpine observatory photograph
 * encoded as JPEG with an authentic binary APP1 EXIF + GPS segment.
 */
async function generateDemoSampleFile() {
  const width = 1600;
  const height = 1067;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // 1. Golden-hour twilight sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, height * 0.66);
  sky.addColorStop(0, '#0c1a30');
  sky.addColorStop(0.32, '#1c3352');
  sky.addColorStop(0.64, '#5b6679');
  sky.addColorStop(0.84, '#cf8849');
  sky.addColorStop(1, '#f7c87e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Solar radial glow near the alpine saddle
  const sunGlow = ctx.createRadialGradient(width * 0.69, height * 0.52, 14, width * 0.69, height * 0.52, 540);
  sunGlow.addColorStop(0, 'rgba(255, 241, 200, 0.92)');
  sunGlow.addColorStop(0.24, 'rgba(246, 189, 102, 0.45)');
  sunGlow.addColorStop(0.65, 'rgba(226, 146, 68, 0.12)');
  sunGlow.addColorStop(1, 'rgba(226, 146, 68, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, width, height * 0.72);

  // Subtle deterministic high-altitude stars & cirrus clouds
  let seed = 42197;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 75; i += 1) {
    const sx = rand() * width;
    const sy = rand() * height * 0.34;
    const sr = 0.6 + rand() * 1.1;
    ctx.fillStyle = `rgba(240, 246, 255, ${(0.25 + rand() * 0.55).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 9; i += 1) {
    const cx = 120 + i * 185;
    const cy = 140 + (i % 3) * 62;
    const cg = ctx.createLinearGradient(cx - 170, cy, cx + 170, cy + 16);
    cg.addColorStop(0, 'rgba(255, 224, 178, 0)');
    cg.addColorStop(0.5, 'rgba(255, 214, 162, 0.22)');
    cg.addColorStop(1, 'rgba(255, 224, 178, 0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 175, 11 + (i % 4) * 3, -0.04, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Distant blue-slate mountain range
  ctx.fillStyle = '#253954';
  ctx.beginPath();
  ctx.moveTo(0, height * 0.64);
  const farPeaks = [
    [0, 0.52], [150, 0.45], [310, 0.50], [490, 0.39], [660, 0.48],
    [880, 0.36], [1080, 0.46], [1260, 0.40], [1440, 0.47], [1600, 0.43],
  ];
  for (const [px, py] of farPeaks) ctx.lineTo(px, height * py);
  ctx.lineTo(width, height * 0.72);
  ctx.lineTo(0, height * 0.72);
  ctx.closePath();
  ctx.fill();

  // Atmospheric valley haze
  const haze = ctx.createLinearGradient(0, height * 0.42, 0, height * 0.68);
  haze.addColorStop(0, 'rgba(232, 185, 134, 0)');
  haze.addColorStop(0.65, 'rgba(214, 172, 132, 0.28)');
  haze.addColorStop(1, 'rgba(32, 49, 72, 0.55)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, height * 0.42, width, height * 0.28);

  // 3. Hero Alpine Peak (Craggy Shadowed West Face + Sunlit Golden East Face)
  const apexX = width * 0.49;
  const apexY = height * 0.145;

  // Shadowed west face with natural jagged alpine ridge
  const westGrad = ctx.createLinearGradient(width * 0.08, apexY, apexX, height * 0.68);
  westGrad.addColorStop(0, '#4a688d');
  westGrad.addColorStop(0.35, '#253a57');
  westGrad.addColorStop(0.75, '#162438');
  westGrad.addColorStop(1, '#0e1724');
  ctx.fillStyle = westGrad;
  ctx.beginPath();
  ctx.moveTo(width * 0.02, height * 0.68);
  ctx.lineTo(width * 0.14, height * 0.54);
  ctx.lineTo(width * 0.21, height * 0.47);
  ctx.lineTo(width * 0.26, height * 0.49);
  ctx.lineTo(width * 0.34, height * 0.37);
  ctx.lineTo(width * 0.39, height * 0.34);
  ctx.lineTo(width * 0.44, height * 0.23);
  ctx.lineTo(apexX, apexY);
  ctx.lineTo(width * 0.475, height * 0.27);
  ctx.lineTo(width * 0.505, height * 0.39);
  ctx.lineTo(width * 0.47, height * 0.52);
  ctx.lineTo(width * 0.51, height * 0.68);
  ctx.closePath();
  ctx.fill();

  // Sunlit east face catching golden-hour alpenglow
  const eastGrad = ctx.createLinearGradient(apexX, apexY, width * 0.94, height * 0.68);
  eastGrad.addColorStop(0, '#fff4d6');
  eastGrad.addColorStop(0.24, '#f0b96b');
  eastGrad.addColorStop(0.56, '#b86d31');
  eastGrad.addColorStop(0.84, '#5a3824');
  eastGrad.addColorStop(1, '#1f1b1d');
  ctx.fillStyle = eastGrad;
  ctx.beginPath();
  ctx.moveTo(apexX, apexY);
  ctx.lineTo(width * 0.54, height * 0.21);
  ctx.lineTo(width * 0.59, height * 0.31);
  ctx.lineTo(width * 0.64, height * 0.33);
  ctx.lineTo(width * 0.71, height * 0.44);
  ctx.lineTo(width * 0.78, height * 0.48);
  ctx.lineTo(width * 0.96, height * 0.68);
  ctx.lineTo(width * 0.51, height * 0.68);
  ctx.lineTo(width * 0.47, height * 0.52);
  ctx.lineTo(width * 0.505, height * 0.39);
  ctx.lineTo(width * 0.475, height * 0.27);
  ctx.closePath();
  ctx.fill();

  // Secondary sunlit alpine facets & shadowed rock buttresses for realistic depth
  const facets = [
    { color: 'rgba(255, 246, 224, 0.9)', pts: [[0.49, 0.145], [0.535, 0.215], [0.51, 0.29], [0.48, 0.25]] },
    { color: 'rgba(255, 232, 188, 0.72)', pts: [[0.54, 0.21], [0.59, 0.31], [0.555, 0.35], [0.518, 0.29]] },
    { color: 'rgba(244, 198, 130, 0.5)', pts: [[0.59, 0.31], [0.64, 0.33], [0.68, 0.43], [0.60, 0.40]] },
    { color: 'rgba(34, 24, 22, 0.32)', pts: [[0.505, 0.39], [0.58, 0.45], [0.56, 0.57], [0.47, 0.52]] },
    { color: 'rgba(176, 210, 242, 0.48)', pts: [[0.485, 0.165], [0.44, 0.23], [0.455, 0.29], [0.478, 0.25]] },
    { color: 'rgba(148, 188, 226, 0.34)', pts: [[0.39, 0.34], [0.435, 0.37], [0.39, 0.45], [0.34, 0.37]] },
    { color: 'rgba(130, 174, 214, 0.26)', pts: [[0.21, 0.47], [0.27, 0.51], [0.23, 0.58], [0.16, 0.54]] },
  ];
  for (const facet of facets) {
    ctx.fillStyle = facet.color;
    ctx.beginPath();
    facet.pts.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(x * width, y * height);
      else ctx.lineTo(x * width, y * height);
    });
    ctx.closePath();
    ctx.fill();
  }

  // Fine rock ridge veins & snow gullies
  ctx.lineWidth = 1.25;
  for (let i = 0; i < 64; i += 1) {
    const t = i / 64;
    const rx = apexX + (t - 0.48) * 680;
    const ry = apexY + Math.abs(t - 0.48) * 430 + 28 + rand() * 36;
    ctx.strokeStyle = t > 0.48 ? 'rgba(255, 224, 170, 0.28)' : 'rgba(138, 182, 228, 0.22)';
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + (t > 0.48 ? 38 + rand() * 24 : -(38 + rand() * 24)), ry + 54 + rand() * 44);
    ctx.stroke();
  }

  // 4. Secondary Foreground Ridge & Modernist Alpine Observatory (architectural fine lines!)
  ctx.fillStyle = '#121822';
  ctx.beginPath();
  ctx.moveTo(0, height * 0.7);
  ctx.lineTo(width * 0.18, height * 0.56);
  ctx.lineTo(width * 0.32, height * 0.61);
  ctx.lineTo(width * 0.44, height * 0.69);
  ctx.lineTo(0, height * 0.72);
  ctx.closePath();
  ctx.fill();

  // Observatory complex on the left promontory (210..390 x 520..610)
  const ox = 250;
  const oy = 562;
  // Concrete cantilevered deck
  ctx.fillStyle = '#242d3b';
  ctx.fillRect(ox - 28, oy + 26, 174, 14);
  ctx.fillStyle = '#e2a84b';
  ctx.fillRect(ox - 28, oy + 26, 174, 2);

  // Main glass pavilion
  ctx.fillStyle = '#18202c';
  ctx.fillRect(ox, oy - 16, 126, 42);
  // Warm illuminated window bays
  const winGlow = ctx.createLinearGradient(ox, oy - 10, ox, oy + 20);
  winGlow.addColorStop(0, '#ffd891');
  winGlow.addColorStop(1, '#c77f2f');
  ctx.fillStyle = winGlow;
  ctx.fillRect(ox + 8, oy - 8, 110, 26);

  // Razor-sharp 1.5px architectural mullions & steel trusses
  ctx.strokeStyle = '#11161f';
  ctx.lineWidth = 2;
  for (let mx = ox + 8; mx <= ox + 118; mx += 11) {
    ctx.beginPath();
    ctx.moveTo(mx, oy - 8);
    ctx.lineTo(mx, oy + 18);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(ox + 8, oy + 5);
  ctx.lineTo(ox + 118, oy + 5);
  ctx.stroke();

  // Geodesic Observatory Dome
  ctx.fillStyle = '#cfd8e4';
  ctx.beginPath();
  ctx.arc(ox + 92, oy - 16, 26, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#798da7';
  ctx.beginPath();
  ctx.arc(ox + 92, oy - 16, 26, Math.PI, Math.PI * 1.48);
  ctx.lineTo(ox + 92, oy - 16);
  ctx.closePath();
  ctx.fill();
  // Dome aperture slit & ribs
  ctx.strokeStyle = '#1c2635';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(ox + 92, oy - 42);
  ctx.lineTo(ox + 92, oy - 16);
  ctx.moveTo(ox + 72, oy - 28);
  ctx.lineTo(ox + 112, oy - 28);
  ctx.stroke();

  // Thin telemetry antenna mast & guy wires
  ctx.strokeStyle = '#dce7f5';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(ox + 18, oy - 16);
  ctx.lineTo(ox + 18, oy - 78);
  ctx.moveTo(ox + 8, oy - 62);
  ctx.lineTo(ox + 28, oy - 62);
  ctx.stroke();
  ctx.fillStyle = '#f43f5e';
  ctx.beginPath();
  ctx.arc(ox + 18, oy - 79, 2.6, 0, Math.PI * 2);
  ctx.fill();

  // 5. Reflective Glacial Lake (bottom 32%)
  const lakeTop = Math.round(height * 0.68);
  const lakeGrad = ctx.createLinearGradient(0, lakeTop, 0, height);
  lakeGrad.addColorStop(0, '#2a3748');
  lakeGrad.addColorStop(0.28, '#192638');
  lakeGrad.addColorStop(0.68, '#101a28');
  lakeGrad.addColorStop(1, '#090e16');
  ctx.fillStyle = lakeGrad;
  ctx.fillRect(0, lakeTop, width, height - lakeTop);

  // Golden mountain reflection shimmer in lake
  const reflGrad = ctx.createLinearGradient(width * 0.48, lakeTop, width * 0.72, height);
  reflGrad.addColorStop(0, 'rgba(244, 185, 96, 0.36)');
  reflGrad.addColorStop(0.55, 'rgba(218, 140, 62, 0.14)');
  reflGrad.addColorStop(1, 'rgba(15, 24, 38, 0)');
  ctx.fillStyle = reflGrad;
  ctx.beginPath();
  ctx.moveTo(width * 0.44, lakeTop);
  ctx.lineTo(width * 0.86, lakeTop);
  ctx.lineTo(width * 0.68, height);
  ctx.lineTo(width * 0.48, height);
  ctx.closePath();
  ctx.fill();

  // Crisp horizontal water ripples
  for (let i = 0; i < 160; i += 1) {
    const ry = lakeTop + 4 + rand() * (height - lakeTop - 8);
    const rw = 24 + rand() * 190;
    const rx = rand() * (width - rw);
    const warm = rx > width * 0.42 && rx < width * 0.84;
    ctx.fillStyle = warm
      ? `rgba(248, 206, 134, ${(0.06 + rand() * 0.16).toFixed(2)})`
      : `rgba(120, 175, 225, ${(0.04 + rand() * 0.11).toFixed(2)})`;
    ctx.fillRect(rx, ry, rw, 1.3);
  }

  // 6. Subtle foreground shoreline pine silhouettes
  ctx.fillStyle = '#090d14';
  ctx.beginPath();
  ctx.moveTo(0, height);
  ctx.lineTo(0, height * 0.86);
  ctx.quadraticCurveTo(width * 0.14, height * 0.89, width * 0.28, height);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(width, height);
  ctx.lineTo(width, height * 0.84);
  ctx.quadraticCurveTo(width * 0.86, height * 0.89, width * 0.74, height);
  ctx.closePath();
  ctx.fill();

  // Micro pine needles on right shore for sharpness inspection
  for (let i = 0; i < 18; i += 1) {
    const tx = width * 0.77 + i * 21;
    const ty = height * (0.88 - (i % 5) * 0.018);
    const th = 42 + (i % 4) * 18;
    ctx.beginPath();
    ctx.moveTo(tx, ty - th);
    ctx.lineTo(tx - 11, ty);
    ctx.lineTo(tx + 11, ty);
    ctx.closePath();
    ctx.fill();
  }

  // 7. Delicate organic sensor grain (creates authentic photographic entropy for compression testing)
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = ((rand() - 0.5) * 9) | 0;
    data[i] = Math.min(255, Math.max(0, data[i] + n));
    data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + n));
    data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + n));
  }
  ctx.putImageData(imgData, 0, 0);

  // Encode high-quality source JPEG and inject genuine binary APP1 EXIF + GPS header
  let rawJpegBlob;
  try {
    rawJpegBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.96));
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
  const rawBuf = new Uint8Array(await rawJpegBlob.arrayBuffer());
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
      lensModel: 'SUMMILUX 1:1.7/28 ASPH.',
      gps: { lat: 45.97657, lng: 7.65845 },
    },
    { littleEndian: true },
  );
  const exifJpeg = injectExifIntoJpeg(rawBuf, app1);

  return new File([exifJpeg], 'alpine-observatory-sample.jpg', {
    type: 'image/jpeg',
    lastModified: Date.now(),
  });
}

function zeroCanvas(canvas) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片数据失败'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(objectUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法解码图片文件'));
    img.src = objectUrl;
  });
}

function createThumbnailUrl(img, maxDim = 112) {
  const w = img.naturalWidth || img.width || 1;
  const h = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  try {
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.76);
  } finally {
    zeroCanvas(c);
  }
}

function initPixelLabStudio() {
  const appEl = document.getElementById('app');
  if (!appEl) return;

  const els = bindIds('', `
    fileInput welcomeStage loupeWorkspace telemetryBar telemetrySizes telemetrySavings
    telemetryDims telemetryFmt privacyIdlePill btnQueueUndo btnHeaderImport btnHeaderSample
    btnHeaderExport btnWelcomeImport btnWelcomeSample btnModeSplit btnModeSide
    btnHoldOriginal btnToggleHist btnResetView compareViewport splitStage sideStage
    imgBefore imgAfter imgSideBefore imgSideAfter labelOrigSize labelOutSize sideOrigSize
    sideOutSize splitDivider peekBanner processingPill histogramHud histogramCanvas histMean
    histShadow histHighlight queueSummary queueStrip btnQueueAdd btnQueueClear formatHint
    btnFmtAvif avifStatus qualityControl qualitySlider qualityValue pngLosslessNote
    resizeReadout inputCustomW inputCustomH exifByteOrder gpsAlertBanner gpsCoordsText
    exifList watermarkToggle watermarkOptions watermarkText watermarkOpacity
    watermarkOpacityVal watermarkScale watermarkScaleVal btnExportCurrent btnExportAll
    btnExportAllLabel btnCopyClipboard btnShareCurrent btnSendPdf dropOverlay toast
  `, {
    zoomBtns: [...document.querySelectorAll('.zoom-btn')],
    fmtBtns: [...document.querySelectorAll('.fmt-btn')],
    qualityPresets: [...document.querySelectorAll('.quality-preset')],
    resizeBtns: [...document.querySelectorAll('.preset-tile')],
    frameBtns: [...document.querySelectorAll('.frame-btn')],
    wmPosBtns: [...document.querySelectorAll('.wm-pos-btn')],
  });

  const state = {
    prefs: loadPrefs(),
    supportedFormats: { webp: true, jpeg: true, png: true, avif: false },
    items: [],
    activeId: null,
    nextId: 1,
    splitPct: 50,
    zoomMode: 'fit', // 'fit' | '1' | '2'
    panX: 0,
    panY: 0,
    peeking: false,
    renderTimer: null,
    renderEpoch: 0,
    batchEpoch: 0,
    dragDepth: 0,
    activeCanvas: null,
    isBatchExporting: false,
    clearArmTimer: null,
    clearedBackup: null,
  };

  // ================= Utility UI Helpers =================
  const _toast = createToast(els.toast, 2600, 'hidden');
  const showToast = (message, tone = 'info', duration = 2600) => _toast(message, duration, tone);

  function syncRangeSlider(input) {
    input.style.setProperty('--attr-min', input.min || '0');
    input.style.setProperty('--attr-max', input.max || '100');
    input.style.setProperty('--control-value', input.value);
  }

  function getActiveItem() {
    return state.items.find((item) => item.id === state.activeId) || null;
  }

  function revokeItemUrls(item) {
    if (!item) return;
    if (item.originalUrl) URL.revokeObjectURL(item.originalUrl);
    if (item.processedUrl) URL.revokeObjectURL(item.processedUrl);
    if (item.referenceUrl) URL.revokeObjectURL(item.referenceUrl);
  }

  function disarmClearQueue() {
    if (state.clearArmTimer) {
      clearTimeout(state.clearArmTimer);
      state.clearArmTimer = null;
    }
    if (els.btnQueueClear) {
      delete els.btnQueueClear.dataset.armed;
      els.btnQueueClear.textContent = '清空队列';
    }
  }

  function discardClearedBackup() {
    if (state.clearedBackup) {
      for (const item of state.clearedBackup.items) {
        revokeItemUrls(item);
      }
      state.clearedBackup = null;
    }
    if (els.btnQueueUndo) els.btnQueueUndo.hidden = true;
  }

  function clearActivePreview() {
    setPeekingOriginal(false);
    zeroCanvas(state.activeCanvas);
    state.activeCanvas = null;
    for (const imgEl of [els.imgBefore, els.imgAfter, els.imgSideBefore, els.imgSideAfter]) {
      if (imgEl) imgEl.removeAttribute('src');
    }
    const histCtx = els.histogramCanvas?.getContext('2d');
    if (histCtx) {
      histCtx.clearRect(0, 0, els.histogramCanvas.width, els.histogramCanvas.height);
    }
    if (els.histMean) els.histMean.textContent = 'L —';
    if (els.histShadow) {
      els.histShadow.textContent = '暗部 0%';
      els.histShadow.dataset.warn = 'false';
    }
    if (els.histHighlight) {
      els.histHighlight.textContent = '高光 0%';
      els.histHighlight.dataset.warn = 'false';
    }
  }

  // ================= Sync Controls from Prefs =================
  function syncControlsFromPrefs() {
    const p = state.prefs;

    // Format buttons
    for (const btn of els.fmtBtns) {
      const active = btn.dataset.format === p.format;
      btn.setAttribute('aria-pressed', String(active));
    }
    const fmtMeta = OUTPUT_FORMATS[p.format] || OUTPUT_FORMATS.webp;
    els.formatHint.textContent =
      p.format === 'webp'
        ? '体积小 · 现代主流'
        : p.format === 'jpeg'
          ? '通用摄影格式'
          : p.format === 'png'
            ? '无损保留透明通道'
            : '极高压缩比';

    const isLossy = fmtMeta.lossy;
    els.qualityControl.hidden = !isLossy;
    document.querySelector('.quality-launch').hidden = !isLossy;
    document.getElementById('output-info').textContent =
      '导出为 ' + p.format.toUpperCase() + (isLossy ? ' · 质量 ' + p.quality + '%' : ' · 无损') + ' · 清除 EXIF 与定位';
    els.pngLosslessNote.hidden = isLossy;

    // Quality slider & presets
    els.qualitySlider.value = String(p.quality);
    els.qualitySlider.setAttribute('aria-valuetext', `${p.quality}%`);
    els.qualityValue.textContent = `${p.quality}%`;
    syncRangeSlider(els.qualitySlider);
    for (const btn of els.qualityPresets) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.quality) === p.quality));
    }

    // Resize buttons & custom fields
    for (const btn of els.resizeBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.resize === p.resizePreset));
    }
    els.inputCustomW.value = p.customW;
    els.inputCustomH.value = p.customH;
    const presetMeta = RESIZE_PRESETS[p.resizePreset] || RESIZE_PRESETS.original;
    els.resizeReadout.textContent = presetMeta.label;

    // Frame style buttons
    for (const btn of els.frameBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.frame === p.frameStyle));
    }

    // Watermark controls
    els.watermarkToggle.checked = p.watermarkEnabled;
    els.watermarkOptions.hidden = !p.watermarkEnabled;
    els.watermarkText.value = p.watermarkText;
    for (const btn of els.wmPosBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.pos === p.watermarkPosition));
    }
    els.watermarkOpacity.value = String(p.watermarkOpacity);
    els.watermarkOpacity.setAttribute('aria-valuetext', `${p.watermarkOpacity}%`);
    els.watermarkOpacityVal.textContent = `${p.watermarkOpacity}%`;
    syncRangeSlider(els.watermarkOpacity);

    const scaleDisplay = (p.watermarkScale / 100).toFixed(1);
    els.watermarkScale.value = String(p.watermarkScale);
    els.watermarkScale.setAttribute('aria-valuetext', `${scaleDisplay} 倍`);
    els.watermarkScaleVal.textContent = `${scaleDisplay}×`;
    syncRangeSlider(els.watermarkScale);

    // Compare mode & histogram visibility
    const isSplit = p.compareMode !== 'side';
    els.btnModeSplit.setAttribute('aria-pressed', String(isSplit));
    els.btnModeSide.setAttribute('aria-pressed', String(!isSplit));
    els.compareViewport.dataset.mode = isSplit ? 'split' : 'side';
    els.splitStage.hidden = !isSplit;
    els.sideStage.hidden = isSplit;

    els.btnToggleHist.setAttribute('aria-pressed', String(p.showHistogram));
    els.histogramHud.hidden = !p.showHistogram;
  }

  // ================= Viewport Sizing, Split & Pan =================
  function setSplitPct(pct) {
    const clamped = Math.min(100, Math.max(0, Math.round(pct * 10) / 10));
    state.splitPct = clamped;
    els.compareViewport.style.setProperty('--split', `${clamped}%`);
    els.splitDivider.setAttribute('aria-valuenow', String(Math.round(clamped)));
    els.splitDivider.setAttribute('aria-valuetext', `分屏位置 ${Math.round(clamped)}%`);
  }

  function updateStageGeometry() {
    const item = getActiveItem();
    if (!item || !item.layout) return;
    const outW = item.layout.outW;
    const outH = item.layout.outH;
    const vpW = Math.max(120, els.compareViewport.clientWidth - 20);
    const vpH = Math.max(120, els.compareViewport.clientHeight - 20);
    const sidePaneW = Math.max(80, els.compareViewport.clientWidth / 2 - 14);

    els.compareViewport.dataset.zoom = state.zoomMode;

    if (state.zoomMode === 'fit') {
      const fitScale = Math.min(vpW / outW, vpH / outH, 1);
      const dispW = Math.max(1, Math.round(outW * fitScale));
      const dispH = Math.max(1, Math.round(outH * fitScale));

      const sideScale = Math.min(sidePaneW / outW, vpH / outH, 1);
      const sDispW = Math.max(1, Math.round(outW * sideScale));
      const sDispH = Math.max(1, Math.round(outH * sideScale));

      state.panX = 0;
      state.panY = 0;
      els.compareViewport.style.setProperty('--img-w', `${dispW}px`);
      els.compareViewport.style.setProperty('--img-h', `${dispH}px`);
      els.compareViewport.style.setProperty('--side-img-w', `${sDispW}px`);
      els.compareViewport.style.setProperty('--side-img-h', `${sDispH}px`);
      els.compareViewport.style.setProperty('--img-scale', '1');
      els.compareViewport.style.setProperty('--pan-x', '0px');
      els.compareViewport.style.setProperty('--pan-y', '0px');
    } else {
      const factor = state.zoomMode === '2' ? 2 : 1;
      const pane = state.prefs.compareMode === 'side'
        ? els.sideStage.querySelector('.side-pane-inner') : els.splitStage;
      const maxPanX = Math.max(0, (outW * factor - pane.clientWidth) / 2);
      const maxPanY = Math.max(0, (outH * factor - pane.clientHeight) / 2);
      state.panX = Math.min(maxPanX, Math.max(-maxPanX, state.panX));
      state.panY = Math.min(maxPanY, Math.max(-maxPanY, state.panY));

      els.compareViewport.style.setProperty('--img-w', `${outW}px`);
      els.compareViewport.style.setProperty('--img-h', `${outH}px`);
      els.compareViewport.style.setProperty('--side-img-w', `${outW}px`);
      els.compareViewport.style.setProperty('--side-img-h', `${outH}px`);
      els.compareViewport.style.setProperty('--img-scale', String(factor));
      els.compareViewport.style.setProperty('--pan-x', `${Math.round(state.panX)}px`);
      els.compareViewport.style.setProperty('--pan-y', `${Math.round(state.panY)}px`);
    }
  }

  function setZoomMode(mode) {
    if (mode !== 'fit' && state.zoomMode !== 'fit') {
      const ratio = Number(mode) / Number(state.zoomMode);
      state.panX *= ratio;
      state.panY *= ratio;
    }
    state.zoomMode = mode;
    if (mode === 'fit') {
      state.panX = 0;
      state.panY = 0;
    }
    for (const btn of els.zoomBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.zoom === mode));
    }
    updateStageGeometry();
  }

  function setPeekingOriginal(active) {
    if (active && !getActiveItem()) return;
    state.peeking = Boolean(active);
    els.compareViewport.classList.toggle('peeking-original', state.peeking);
    els.peekBanner.hidden = !state.peeking;
    els.btnHoldOriginal.setAttribute('aria-pressed', String(state.peeking));
  }

  // ================= Histogram Rendering =================
  function drawHistogram(canvasSource) {
    if (!canvasSource) return;
    const histCanvas = els.histogramCanvas;
    const ctx = histCanvas.getContext('2d');
    if (!ctx) return;

    const srcCtx = canvasSource.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return;

    // Sample efficiently by downscaling large images into a small analysis buffer
    const maxSample = 240;
    const sw = canvasSource.width;
    const sh = canvasSource.height;
    const scale = Math.min(1, maxSample / Math.max(sw, sh));
    const aw = Math.max(1, Math.round(sw * scale));
    const ah = Math.max(1, Math.round(sh * scale));

    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = aw;
    sampleCanvas.height = ah;
    let rgba;
    try {
      const sctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
      sctx.drawImage(canvasSource, 0, 0, aw, ah);
      rgba = sctx.getImageData(0, 0, aw, ah).data;
    } finally {
      zeroCanvas(sampleCanvas);
    }

    const stats = computeHistogramBins(rgba, { bins: 64, pixelStride: 1 });
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = histCanvas.clientWidth || 216;
    const cssH = histCanvas.clientHeight || 62;
    if (histCanvas.width !== Math.round(cssW * dpr) || histCanvas.height !== Math.round(cssH * dpr)) {
      histCanvas.width = Math.round(cssW * dpr);
      histCanvas.height = Math.round(cssH * dpr);
    }

    const w = histCanvas.width;
    const h = histCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle quarter-tone guide ticks
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let q = 1; q <= 3; q += 1) {
      const gx = Math.round((w * q) / 4) + 0.5;
      ctx.beginPath();
      ctx.moveTo(gx, 2);
      ctx.lineTo(gx, h - 2);
      ctx.stroke();
    }

    const drawChannel = (bins, fillStyle, strokeStyle) => {
      const n = bins.length;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < n; i += 1) {
        const x = (i / (n - 1)) * w;
        const y = h - bins[i] * (h - 5 * dpr) - 1;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = fillStyle;
      ctx.fill();
      if (strokeStyle) {
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = 1.15 * dpr;
        ctx.stroke();
      }
    };

    drawChannel(stats.r, 'rgba(244, 63, 94, 0.34)', null);
    drawChannel(stats.g, 'rgba(45, 212, 191, 0.28)', null);
    drawChannel(stats.b, 'rgba(56, 189, 248, 0.36)', null);
    drawChannel(stats.luma, 'rgba(243, 241, 235, 0.14)', 'rgba(243, 241, 235, 0.85)');

    els.histMean.textContent = `L ${stats.meanLuma}%`;
    els.histShadow.textContent = `暗部 ${stats.shadowClipPct.toFixed(1)}%`;
    els.histShadow.dataset.warn = String(stats.shadowClipPct > 5);
    els.histHighlight.textContent = `高光 ${stats.highlightClipPct.toFixed(1)}%`;
    els.histHighlight.dataset.warn = String(stats.highlightClipPct > 5);
  }

  // ================= EXIF Panel Rendering =================
  function renderExifPanel(item) {
    if (!item) {
      els.exifByteOrder.hidden = true;
      els.gpsAlertBanner.hidden = true;
      els.exifList.replaceChildren(el('div', 'exif-empty', '导入图片后将自动解析 JPEG 二进制 EXIF 与 GPS 标签'));
      return;
    }

    const exif = item.exif;
    const summary = formatExifSummary(exif);
    els.exifByteOrder.hidden = !exif?.byteOrder;
    if (exif?.byteOrder) els.exifByteOrder.textContent = exif.byteOrder === 'II' ? 'TIFF · LE' : 'TIFF · BE';

    els.gpsAlertBanner.hidden = !summary.gpsAlert;
    if (summary.gpsAlert) {
      els.gpsCoordsText.textContent = summary.gpsText
        ? `${summary.gpsText} · 导出时将自动彻底剥离`
        : '原图含 GPS 地理位置元数据，导出时将自动清除';
    }

    const rows = [];
    const addRow = (label, value, isGpsWarn = false) => {
      if (value) rows.push(el('dt', null, label), el('dd', isGpsWarn ? 'is-gps-warn' : '', value));
    };

    if (summary.hasExif) {
      addRow('机身型号', summary.camera);
      addRow('镜头信息', exif.lensModel);
      addRow('拍摄时间', summary.dateTime);
      addRow('曝光参数', summary.settings);
      addRow('方向标记', summary.orientationLabel);
      addRow('GPS 隐私', summary.gpsAlert ? summary.gpsText || '已检测到坐标（将剥离）' : '未检测到 GPS', summary.gpsAlert);
    }

    els.exifList.replaceChildren(
      ...(rows.length ? rows : [el('div', 'exif-empty', '未检测到 EXIF 元数据（当前文件无拍摄隐私标签）')]),
    );
  }

  // ================= Telemetry & Queue Strip Rendering =================
  function syncBatchExportButton() {
    const count = state.items.length;
    els.btnExportAll.disabled = state.isBatchExporting || count === 0;
    if (count >= 2) {
      els.btnExportAll.title = `将队列中 ${count} 张无 EXIF 图片一键打包为单个 ZIP 文件`;
      els.btnExportAll.setAttribute('aria-label', `批量打包 ZIP（共 ${count} 张图片）`);
    } else if (count === 1) {
      els.btnExportAll.title = '当前队列仅 1 张图片，将直接导出单图';
      els.btnExportAll.setAttribute('aria-label', '批量打包 ZIP（当前 1 张，直接导出单图）');
    } else {
      els.btnExportAll.removeAttribute('title');
      els.btnExportAll.removeAttribute('aria-label');
    }
  }

  function updateHeaderTelemetry(item) {
    const hasFiles = state.items.length > 0;
    appEl.dataset.hasFiles = String(hasFiles);
    els.welcomeStage.hidden = hasFiles;
    els.loupeWorkspace.hidden = !hasFiles;
    els.telemetryBar.hidden = !hasFiles;
    els.privacyIdlePill.hidden = hasFiles;
    els.btnHeaderExport.hidden = !hasFiles;

    const hasProcessed = Boolean(item && item.processedBlob);
    els.btnExportCurrent.disabled = !hasProcessed;
    syncBatchExportButton();
    els.btnCopyClipboard.disabled = !hasProcessed;
    if (els.btnShareCurrent) els.btnShareCurrent.disabled = !hasProcessed;
    if (els.btnSendPdf) els.btnSendPdf.disabled = !hasProcessed;

    if (!item) return;

    const origText = formatBytes(item.originalSize);
    const outText = item.processedSize ? formatBytes(item.processedSize) : '…';
    els.telemetrySizes.textContent = `原图 ${origText} → 导出 ${outText}`;
    const meter = els.telemetryBar.querySelector('.size-meter');
    const maxSize = Math.max(item.originalSize, item.processedSize || 0, 1);
    meter.hidden = !item.processedSize || !item.originalSize;
    meter.style.setProperty('--source', item.originalSize / maxSize * 100 + '%');
    meter.style.setProperty('--result', (item.processedSize || 0) / maxSize * 100 + '%');
    els.labelOrigSize.textContent = origText;
    els.sideOrigSize.textContent = origText;
    els.labelOutSize.textContent = outText;
    els.sideOutSize.textContent = outText;

    if (item.processedSize) {
      const sav = computeSavings(item.originalSize, item.processedSize);
      els.telemetrySavings.textContent = sav.label;
      els.telemetrySavings.dataset.state = sav.isSmaller ? 'saved' : sav.isLarger ? 'larger' : 'same';
    } else {
      els.telemetrySavings.textContent = '计算中…';
      els.telemetrySavings.dataset.state = 'same';
    }

    if (item.layout) {
      els.telemetryDims.textContent = `${item.layout.outW} × ${item.layout.outH}`;
    } else {
      els.telemetryDims.textContent = `${item.srcW} × ${item.srcH}`;
    }

    const fmtKey = Object.keys(OUTPUT_FORMATS).find(
      (k) => OUTPUT_FORMATS[k].mime === item.mimeType,
    ) || state.prefs.format;
    els.telemetryFmt.textContent = (OUTPUT_FORMATS[fmtKey] || OUTPUT_FORMATS.webp).label;
  }

  function renderQueueStrip() {
    syncBatchExportButton();
    const count = state.items.length;
    const totalOrig = state.items.reduce((acc, it) => acc + it.originalSize, 0);
    const allProcessed = state.items.every((it) => it.processedSize > 0);
    const totalOut = state.items.reduce((acc, it) => acc + (it.processedSize || 0), 0);

    if (count === 0) {
      els.queueSummary.textContent = '0 张图片';
      els.queueStrip.replaceChildren();
      return;
    }

    if (allProcessed && totalOrig > 0) {
      const totalSav = computeSavings(totalOrig, totalOut);
      els.queueSummary.textContent = `${count} 张 · 共 ${formatBytes(totalOrig)} → ${formatBytes(totalOut)}（${totalSav.label}）`;
    } else {
      els.queueSummary.textContent = `${count} 张 · 原图共 ${formatBytes(totalOrig)}`;
    }

    els.queueStrip.replaceChildren(
      ...state.items.map((item) => {
        const sav = item.processedSize ? computeSavings(item.originalSize, item.processedSize) : null;
        const isActive = item.id === state.activeId;
        return el(
          'div',
          {
            className: 'queue-card',
            role: 'listitem',
            dataset: { id: String(item.id), active: String(isActive) },
          },
          el(
            'button',
            {
              type: 'button',
              className: 'queue-select',
              'aria-current': String(isActive),
              'aria-label': `选择 ${item.name}`,
              onClick: () => selectItem(item.id),
            },
            el(
              'span',
              'queue-thumb-wrap',
              el('img', { className: 'queue-thumb', src: item.thumbUrl, alt: '' }),
              item.exif?.hasGps ? el('span', { className: 'queue-gps-dot', title: '检测到 GPS 坐标（导出将剥离）' }) : null,
            ),
            el(
              'span',
              'queue-info',
              el('span', 'queue-name', item.name),
              el('span', 'queue-sizes', item.processedSize ? `${formatBytes(item.originalSize)} → ${formatBytes(item.processedSize)}` : `${formatBytes(item.originalSize)} → 待处理`),
              el('span', { className: 'queue-badge', dataset: { state: sav ? (sav.isSmaller ? 'saved' : sav.isLarger ? 'larger' : 'same') : 'pending' } }, sav ? sav.label : '队列等待中'),
            ),
          ),
          el('button', {
            type: 'button',
            className: 'queue-remove',
            'aria-label': `移除 ${item.name}`,
            onClick: () => removeQueueItem(item.id),
          }, '×'),
        );
      }),
    );
  }

  // ================= Processing Pipeline =================
  function getRenderOptions(includeReference = false) {
    const p = state.prefs;
    return {
      format: p.format,
      quality: p.quality,
      resizePreset: p.resizePreset,
      customW: Number(p.customW) || 0,
      customH: Number(p.customH) || 0,
      frameStyle: p.frameStyle,
      watermarkEnabled: p.watermarkEnabled,
      watermarkText: p.watermarkText,
      watermarkPosition: p.watermarkPosition,
      watermarkOpacity: p.watermarkOpacity,
      watermarkScale: p.watermarkScale / 100,
      includeReference,
    };
  }

  async function processItem(item, { includeReference = false, keepCanvas = false } = {}) {
    const sig = buildSettingsSignature(state.prefs);
    const needsRef =
      includeReference &&
      (state.prefs.frameStyle !== 'none' || ['1:1', '3:4', '16:9'].includes(state.prefs.resizePreset));

    const result = await renderProcessedCanvas(item.img, getRenderOptions(needsRef));

    if (item.processedUrl) URL.revokeObjectURL(item.processedUrl);
    if (item.referenceUrl) {
      URL.revokeObjectURL(item.referenceUrl);
      item.referenceUrl = null;
    }

    item.processedBlob = result.blob;
    item.processedSize = result.blob.size;
    item.processedUrl = URL.createObjectURL(result.blob);
    item.layout = result.layout;
    item.mimeType = result.mimeType;
    item.settingsSignature = sig;

    if (result.referenceCanvas) {
      try {
        if (needsRef) {
          const refMime = state.supportedFormats.webp ? 'image/webp' : 'image/png';
          const refBlob = await new Promise((resolve) => result.referenceCanvas.toBlob(resolve, refMime, 0.99));
          if (refBlob) {
            item.referenceUrl = URL.createObjectURL(refBlob);
          }
        }
      } finally {
        zeroCanvas(result.referenceCanvas);
      }
    }

    if (!keepCanvas) {
      zeroCanvas(result.canvas);
      return null;
    }
    return result.canvas;
  }

  async function renderActiveItem() {
    const item = getActiveItem();
    if (!item) {
      clearActivePreview();
      updateHeaderTelemetry(null);
      renderExifPanel(null);
      renderQueueStrip();
      return;
    }

    const epoch = ++state.renderEpoch;
    els.processingPill.hidden = false;

    try {
      const renderedCanvas = await processItem(item, { includeReference: true, keepCanvas: true });
      if (epoch !== state.renderEpoch) {
        zeroCanvas(renderedCanvas);
        return;
      }

      if (state.activeCanvas && state.activeCanvas !== renderedCanvas) {
        zeroCanvas(state.activeCanvas);
      }
      state.activeCanvas = renderedCanvas;
      const beforeSrc = item.referenceUrl || item.originalUrl;
      const afterSrc = item.processedUrl;

      els.imgBefore.src = beforeSrc;
      els.imgAfter.src = afterSrc;
      els.imgSideBefore.src = beforeSrc;
      els.imgSideAfter.src = afterSrc;

      updateHeaderTelemetry(item);
      renderExifPanel(item);
      updateStageGeometry();
      drawHistogram(renderedCanvas);
      renderQueueStrip();
      scheduleBackgroundBatchProcess();
    } catch (err) {
      showToast(`处理图片失败：${err.message || '未知错误'}`, 'error');
    } finally {
      if (epoch === state.renderEpoch) {
        els.processingPill.hidden = true;
      }
    }
  }

  function scheduleBackgroundBatchProcess() {
    const batchId = ++state.batchEpoch;
    const sig = buildSettingsSignature(state.prefs);
    const pending = state.items.filter((it) => it.id !== state.activeId && it.settingsSignature !== sig);
    if (pending.length === 0) return;

    const runNext = async (index) => {
      if (batchId !== state.batchEpoch || index >= pending.length) return;
      const target = pending[index];
      if (!state.items.includes(target)) {
        runNext(index + 1);
        return;
      }
      try {
        await processItem(target, { includeReference: false, keepCanvas: false });
        if (batchId === state.batchEpoch) {
          renderQueueStrip();
        }
      } catch {
        // Ignore individual background failures; active view surfaces errors directly
      }
      setTimeout(() => runNext(index + 1), 30);
    };

    setTimeout(() => runNext(0), 60);
  }

  function scheduleActiveRender(delayMs = 55) {
    savePrefs(state.prefs);
    syncControlsFromPrefs();
    if (!getActiveItem()) return;
    if (state.renderTimer) clearTimeout(state.renderTimer);
    state.renderTimer = setTimeout(() => {
      state.renderTimer = null;
      renderActiveItem();
    }, delayMs);
  }

  // ================= Queue Operations =================
  async function ingestFiles(fileList) {
    const incoming = [...fileList].filter(
      (f) => f && (f.type?.startsWith('image/') || /\.(jpe?g|png|webp|avif|gif|bmp)$/i.test(f.name || '')),
    );
    if (incoming.length === 0) {
      showToast('未检测到受支持的图片格式（支持 JPG / PNG / WebP / AVIF）', 'error');
      return;
    }

    const added = [];
    for (const file of incoming) {
      let originalUrl = '';
      try {
        const buffer = await file.arrayBuffer();
        const exif = parseJpegExif(buffer);
        originalUrl = URL.createObjectURL(file);
        const img = await loadImageElement(originalUrl);
        const thumbUrl = createThumbnailUrl(img);
        const item = {
          id: state.nextId++,
          name: file.name || `photo-${Date.now()}.jpg`,
          originalFile: file,
          originalSize: file.size || buffer.byteLength,
          originalUrl,
          img,
          srcW: img.naturalWidth || img.width,
          srcH: img.naturalHeight || img.height,
          exif,
          thumbUrl,
          processedBlob: null,
          processedUrl: null,
          processedSize: 0,
          referenceUrl: null,
          layout: null,
          mimeType: null,
          settingsSignature: null,
        };
        state.items.push(item);
        added.push(item);
      } catch {
        if (originalUrl) URL.revokeObjectURL(originalUrl);
        showToast(`无法读取文件：${file.name}`, 'error');
      }
    }

    if (added.length > 0) {
      disarmClearQueue();
      discardClearedBackup();
      selectItem(added[0].id);
      const gpsCount = added.filter((it) => it.exif?.hasGps).length;
      if (gpsCount > 0) {
        showToast(`已导入 ${added.length} 张图片，发现 ${gpsCount} 张含 GPS 坐标（导出时自动清除）`, 'info', 3400);
      } else {
        showToast(`已导入 ${added.length} 张图片至本地工作台`, 'success');
      }
    }
  }

  function selectItem(id) {
    const exists = state.items.find((it) => it.id === id);
    if (!exists) return;
    state.activeId = id;
    setZoomMode('fit');
    renderActiveItem();
  }

  function removeQueueItem(id) {
    disarmClearQueue();
    const idx = state.items.findIndex((it) => it.id === id);
    if (idx < 0) return;
    const [removed] = state.items.splice(idx, 1);
    revokeItemUrls(removed);

    if (state.items.length === 0) {
      if (state.renderTimer) {
        clearTimeout(state.renderTimer);
        state.renderTimer = null;
      }
      state.renderEpoch += 1;
      state.batchEpoch += 1;
      els.processingPill.hidden = true;
      state.activeId = null;
      clearActivePreview();
      updateHeaderTelemetry(null);
      renderExifPanel(null);
      renderQueueStrip();
      return;
    }

    if (state.activeId === id) {
      const nextItem = state.items[Math.min(idx, state.items.length - 1)];
      selectItem(nextItem.id);
    } else {
      renderQueueStrip();
    }
  }

  function clearQueue() {
    if (state.items.length === 0) return;
    if (els.btnQueueClear?.dataset.armed !== 'true') {
      if (state.clearArmTimer) clearTimeout(state.clearArmTimer);
      els.btnQueueClear.dataset.armed = 'true';
      els.btnQueueClear.textContent = '确认清空？';
      state.clearArmTimer = setTimeout(disarmClearQueue, 4000);
      showToast(`再次点击确认清空全部 ${state.items.length} 张图片（清空后可撤销）`, 'info', 2800);
      return;
    }
    disarmClearQueue();

    if (state.renderTimer) {
      clearTimeout(state.renderTimer);
      state.renderTimer = null;
    }
    state.renderEpoch += 1;
    state.batchEpoch += 1;
    els.processingPill.hidden = true;
    clearActivePreview();

    discardClearedBackup();
    state.clearedBackup = {
      items: state.items,
      activeId: state.activeId,
    };
    state.items = [];
    state.activeId = null;
    if (els.btnQueueUndo) els.btnQueueUndo.hidden = false;
    updateHeaderTelemetry(null);
    renderExifPanel(null);
    renderQueueStrip();
    showToast('已清空批量队列，可点击顶部「撤销清空」恢复', 'info', 3400);
  }

  function undoClearQueue() {
    if (!state.clearedBackup || state.clearedBackup.items.length === 0) return;
    const backup = state.clearedBackup;
    state.clearedBackup = null;
    if (els.btnQueueUndo) els.btnQueueUndo.hidden = true;
    state.items = backup.items;
    const targetId = state.items.some((it) => it.id === backup.activeId)
      ? backup.activeId
      : state.items[0].id;
    selectItem(targetId);
    showToast(`已恢复 ${state.items.length} 张图片到批量队列`, 'success');
  }

  async function loadDemoSample() {
    els.btnWelcomeSample.disabled = true;
    els.btnHeaderSample.disabled = true;
    try {
      const sampleFile = await generateDemoSampleFile();
      await ingestFiles([sampleFile]);
    } catch (err) {
      showToast(`生成测试样片失败：${err.message || '未知错误'}`, 'error');
    } finally {
      els.btnWelcomeSample.disabled = false;
      els.btnHeaderSample.disabled = false;
    }
  }

  // ================= Export & Clipboard Actions =================
  async function ensureActiveProcessed() {
    const item = getActiveItem();
    if (!item) return null;
    const sig = buildSettingsSignature(state.prefs);
    if (!item.processedBlob || item.settingsSignature !== sig) {
      await processItem(item, { includeReference: true, keepCanvas: false });
      updateHeaderTelemetry(item);
      renderQueueStrip();
    }
    const fmtKey =
      Object.keys(OUTPUT_FORMATS).find((k) => OUTPUT_FORMATS[k].mime === item.mimeType) ||
      state.prefs.format;
    const filename = buildExportFilename(item.name, fmtKey);
    return { item, filename };
  }

  async function exportCurrentItem() {
    const prepared = await ensureActiveProcessed();
    if (!prepared) return;
    const { item, filename } = prepared;
    triggerBlobDownload(item.processedBlob, filename);
    const sav = computeSavings(item.originalSize, item.processedSize);
    showToast(`已导出 ${filename}（${formatBytes(item.processedSize)}，${sav.label}，EXIF 已清除）`, 'success', 3200);
  }

  async function shareCurrentItem() {
    try {
      const prepared = await ensureActiveProcessed();
      if (!prepared) return;
      const { item, filename } = prepared;
      const file = new File([item.processedBlob], filename, {
        type: item.mimeType || item.processedBlob.type || 'image/webp',
      });
      if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        const result = await shareContent({
          title: filename,
          text: '由光影工坊本地无 EXIF 导出',
          files: [file],
        });
        if (result === 'shared') {
          showToast(`已调起系统分享：${filename}`, 'success');
          return;
        }
        if (result === 'cancelled') return;
      }
      triggerBlobDownload(item.processedBlob, filename);
      showToast(`当前环境不支持系统文件分享，已直接下载 ${filename}`, 'info', 3000);
    } catch (err) {
      showToast(`分享失败：${err.message || '未知错误'}`, 'error');
    }
  }

  async function sendCurrentToPdfForge() {
    try {
      const prepared = await ensureActiveProcessed();
      if (!prepared) return;
      const { item, filename } = prepared;
      const dataUrl = await blobToDataUrl(item.processedBlob);
      const ok = handoffSend('pdf-forge', { dataUrl, name: filename });
      if (!ok) {
        showToast('单图体积超出浏览器跨工具中转上限，请先调低质量或下载后拖入快印 PDF', 'error', 3600);
        return;
      }
      window.location.href = '../pdf-forge/index.html';
    } catch (err) {
      showToast(`送入快印 PDF 失败：${err.message || '未知错误'}`, 'error');
    }
  }

  async function exportAllItems() {
    if (state.items.length === 0 || state.isBatchExporting) return;
    const queueSnapshot = [...state.items];
    const total = queueSnapshot.length;
    const sig = buildSettingsSignature(state.prefs);
    state.isBatchExporting = true;
    syncBatchExportButton();
    if (els.btnExportAllLabel) {
      els.btnExportAllLabel.textContent = total === 1 ? '导出中…' : '打包中…';
    }

    try {
      // Single-file shortcut: download the processed file directly without wrapping in ZIP
      if (total === 1) {
        const [item] = queueSnapshot;
        if (!item.processedBlob || item.settingsSignature !== sig) {
          await processItem(item, { includeReference: item.id === state.activeId, keepCanvas: false });
          renderQueueStrip();
          if (item.id === state.activeId) {
            updateHeaderTelemetry(item);
          }
        }
        const fmtKey =
          Object.keys(OUTPUT_FORMATS).find((k) => OUTPUT_FORMATS[k].mime === item.mimeType) ||
          state.prefs.format;
        const filename = buildExportFilename(item.name, fmtKey);
        triggerBlobDownload(item.processedBlob, filename);
        const sav = computeSavings(item.originalSize, item.processedSize);
        showToast(`已导出 ${filename}（${formatBytes(item.processedSize)}，${sav.label}，EXIF 已清除）`, 'success', 3200);
        return;
      }

      // 2+ files: convert all items cleanly and pack into a single standard PKZIP archive
      const zipEntries = [];
      for (let i = 0; i < total; i += 1) {
        const item = queueSnapshot[i];
        if (!item.processedBlob || item.settingsSignature !== sig) {
          showToast(`正在编码队列：${i + 1} / ${total}（${item.name}）`, 'info', 2200);
          await processItem(item, { includeReference: false, keepCanvas: false });
          renderQueueStrip();
        }
        const fmtKey =
          Object.keys(OUTPUT_FORMATS).find((k) => OUTPUT_FORMATS[k].mime === item.mimeType) ||
          state.prefs.format;
        const filename = buildExportFilename(item.name, fmtKey);
        const data = new Uint8Array(await item.processedBlob.arrayBuffer());
        zipEntries.push({ name: filename, data });
      }

      const zipBytes = createZip(zipEntries);
      const zipBlob = new Blob([zipBytes], { type: 'application/zip' });
      const zipFilename = buildBatchZipFilename();
      triggerBlobDownload(zipBlob, zipFilename);
      showToast(`已打包 ${zipEntries.length} 张图片为 ZIP（总计 ${formatBytes(zipBlob.size)}）`, 'success', 3600);
    } catch (err) {
      showToast(`批量打包失败：${err.message || '未知错误'}`, 'error');
    } finally {
      state.isBatchExporting = false;
      if (els.btnExportAllLabel) {
        els.btnExportAllLabel.textContent = '批量打包 ZIP';
      }
      syncBatchExportButton();
    }
  }

  async function copyProcessedToClipboard() {
    const item = getActiveItem();
    if (!item || !state.activeCanvas) return;
    if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') {
      showToast('当前浏览器环境不支持写入图片到剪贴板，请使用导出按钮', 'error');
      return;
    }
    try {
      const pngBlob = await new Promise((resolve, reject) => {
        state.activeCanvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('PNG 编码失败'));
        }, 'image/png');
      });
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': pngBlob })]);
      showToast('已复制无 EXIF 导出图片到剪贴板', 'success');
    } catch {
      showToast('剪贴板写入被浏览器拦截，请点击导出当前图保存', 'error');
    }
  }

  // ================= Interactive Split Divider & Panning =================
  function bindSplitAndPanInteractions() {
    let draggingDivider = false;

    const updateFromClientX = (clientX) => {
      const rect = els.splitStage.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((clientX - rect.left) / rect.width) * 100;
      setSplitPct(pct);
    };

    els.splitDivider.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      draggingDivider = true;
      els.splitDivider.classList.add('is-dragging');
      els.splitDivider.setPointerCapture(e.pointerId);
      updateFromClientX(e.clientX);
    });

    els.splitDivider.addEventListener('pointermove', (e) => {
      if (!draggingDivider) return;
      updateFromClientX(e.clientX);
    });

    const endDividerDrag = (e) => {
      if (!draggingDivider) return;
      draggingDivider = false;
      els.splitDivider.classList.remove('is-dragging');
      if (els.splitDivider.hasPointerCapture(e.pointerId)) {
        els.splitDivider.releasePointerCapture(e.pointerId);
      }
    };
    els.splitDivider.addEventListener('pointerup', endDividerDrag);
    els.splitDivider.addEventListener('pointercancel', endDividerDrag);

    // Keyboard accessibility for split slider
    els.splitDivider.addEventListener('keydown', (e) => {
      if (isImeEvent(e)) return;
      const step = e.shiftKey ? 10 : 2;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSplitPct(state.splitPct - step);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setSplitPct(state.splitPct + step);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setSplitPct(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setSplitPct(100);
      }
    });

    // Panning when zoomed to 100% / 200%
    els.compareViewport.addEventListener('keydown', (event) => {
      if (isImeEvent(event) || event.target !== els.compareViewport || state.zoomMode === 'fit') return;
      const step = event.shiftKey ? 64 : 8;
      switch (event.key) {
        case 'ArrowLeft': state.panX += step; break;
        case 'ArrowRight': state.panX -= step; break;
        case 'ArrowUp': state.panY += step; break;
        case 'ArrowDown': state.panY -= step; break;
        case 'Home': state.panX = state.panY = 0; break;
        default: return;
      }
      event.preventDefault();
      updateStageGeometry();
    });

    let panPointer = null;
    let panStartX = 0;
    let panStartY = 0;
    let originPanX = 0;
    let originPanY = 0;

    els.compareViewport.addEventListener('pointerdown', (e) => {
      if (state.zoomMode === 'fit') return;
      if (e.target.closest('#split-divider')) return;
      e.preventDefault();
      if (panPointer !== null) return;
      panPointer = e.pointerId;
      panStartX = e.clientX;
      panStartY = e.clientY;
      originPanX = state.panX;
      originPanY = state.panY;
      els.compareViewport.classList.add('is-panning');
      els.compareViewport.setPointerCapture(e.pointerId);
    });

    els.compareViewport.addEventListener('pointermove', (e) => {
      if (panPointer !== e.pointerId) return;
      state.panX = originPanX + (e.clientX - panStartX);
      state.panY = originPanY + (e.clientY - panStartY);
      updateStageGeometry();
    });

    const endPan = (e) => {
      if (panPointer !== e.pointerId) return;
      panPointer = null;
      els.compareViewport.classList.remove('is-panning');
      if (els.compareViewport.hasPointerCapture(e.pointerId)) {
        els.compareViewport.releasePointerCapture(e.pointerId);
      }
    };
    els.compareViewport.addEventListener('pointerup', endPan);
    els.compareViewport.addEventListener('pointercancel', endPan);
    els.compareViewport.addEventListener('lostpointercapture', endPan);

    // Double-click viewport toggles Fit <-> 100%
    els.compareViewport.addEventListener('dblclick', (e) => {
      if (e.target.closest('#split-divider')) return;
      setZoomMode(state.zoomMode === 'fit' ? '1' : 'fit');
    });

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => updateStageGeometry());
      ro.observe(els.compareViewport);
    }
  }

  // ================= Event Wiring =================
  const openFilePicker = () => els.fileInput.click();
  els.btnHeaderImport.addEventListener('click', openFilePicker);
  els.btnWelcomeImport.addEventListener('click', openFilePicker);
  els.btnQueueAdd.addEventListener('click', openFilePicker);

  els.fileInput.addEventListener('change', () => {
    if (els.fileInput.files && els.fileInput.files.length > 0) {
      ingestFiles(els.fileInput.files);
      els.fileInput.value = '';
    }
  });

  els.btnWelcomeSample.addEventListener('click', loadDemoSample);
  els.btnHeaderSample.addEventListener('click', loadDemoSample);
  els.btnQueueClear.addEventListener('click', clearQueue);
  els.btnQueueClear.addEventListener('blur', disarmClearQueue);
  els.btnQueueUndo?.addEventListener('click', undoClearQueue);

  // Format selector
  for (const btn of els.fmtBtns) {
    btn.addEventListener('click', () => {
      const fmt = btn.dataset.format;
      if (!fmt || btn.disabled) return;
      state.prefs.format = fmt;
      scheduleActiveRender(20);
    });
  }

  // Quality slider & presets
  els.qualitySlider.addEventListener('input', () => {
    state.prefs.quality = Number(els.qualitySlider.value);
    syncControlsFromPrefs();
    scheduleActiveRender(65);
  });

  for (const btn of els.qualityPresets) {
    btn.addEventListener('click', () => {
      state.prefs.quality = Number(btn.dataset.quality);
      scheduleActiveRender(20);
    });
  }

  // Resize presets & custom dimensions
  for (const btn of els.resizeBtns) {
    btn.addEventListener('click', () => {
      state.prefs.resizePreset = btn.dataset.resize;
      scheduleActiveRender(20);
    });
  }

  const handleCustomDimInput = () => {
    state.prefs.customW = els.inputCustomW.value.trim();
    state.prefs.customH = els.inputCustomH.value.trim();
    if (state.prefs.customW || state.prefs.customH) {
      state.prefs.resizePreset = 'custom';
    }
    scheduleActiveRender(140);
  };
  els.inputCustomW.addEventListener('input', handleCustomDimInput);
  els.inputCustomH.addEventListener('input', handleCustomDimInput);

  // Gallery frame buttons
  for (const btn of els.frameBtns) {
    btn.addEventListener('click', () => {
      state.prefs.frameStyle = btn.dataset.frame;
      scheduleActiveRender(20);
    });
  }

  // Watermark controls
  els.watermarkToggle.addEventListener('change', () => {
    state.prefs.watermarkEnabled = els.watermarkToggle.checked;
    scheduleActiveRender(20);
  });
  els.watermarkText.addEventListener('input', () => {
    state.prefs.watermarkText = els.watermarkText.value.slice(0, 48);
    scheduleActiveRender(100);
  });
  for (const btn of els.wmPosBtns) {
    btn.addEventListener('click', () => {
      state.prefs.watermarkPosition = btn.dataset.pos;
      scheduleActiveRender(20);
    });
  }
  els.watermarkOpacity.addEventListener('input', () => {
    state.prefs.watermarkOpacity = Number(els.watermarkOpacity.value);
    syncControlsFromPrefs();
    scheduleActiveRender(60);
  });
  els.watermarkScale.addEventListener('input', () => {
    state.prefs.watermarkScale = Number(els.watermarkScale.value);
    syncControlsFromPrefs();
    scheduleActiveRender(60);
  });

  // View mode, zoom, histogram, hold-original
  const setCompareMode = (mode) => {
    state.prefs.compareMode = mode;
    savePrefs(state.prefs);
    syncControlsFromPrefs();
    updateStageGeometry();
  };
  els.btnModeSplit.addEventListener('click', () => setCompareMode('split'));
  els.btnModeSide.addEventListener('click', () => setCompareMode('side'));

  for (const btn of els.zoomBtns) {
    btn.addEventListener('click', () => setZoomMode(btn.dataset.zoom));
  }

  els.btnToggleHist.addEventListener('click', () => {
    state.prefs.showHistogram = !state.prefs.showHistogram;
    savePrefs(state.prefs);
    syncControlsFromPrefs();
  });

  els.btnResetView.addEventListener('click', () => {
    setSplitPct(50);
    setZoomMode('fit');
  });

  // Hold button to peek original (pointer + touch + keyboard)
  const releasePeek = () => {
    if (state.peeking) setPeekingOriginal(false);
  };
  els.btnHoldOriginal.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    setPeekingOriginal(true);
  });
  els.btnHoldOriginal.addEventListener('keydown', (e) => {
    if (isImeEvent(e)) return;
    if (e.code === 'Space' || e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) setPeekingOriginal(true);
    }
  });
  els.btnHoldOriginal.addEventListener('keyup', (e) => {
    if (e.code === 'Space' || e.key === 'Enter') {
      releasePeek();
    }
  });
  els.btnHoldOriginal.addEventListener('blur', releasePeek);
  window.addEventListener('pointerup', releasePeek);
  window.addEventListener('pointercancel', releasePeek);
  window.addEventListener('blur', releasePeek);

  // Export, share, and cross-tool handoff buttons
  els.btnHeaderExport.addEventListener('click', exportCurrentItem);
  els.btnExportCurrent.addEventListener('click', exportCurrentItem);
  els.btnExportAll.addEventListener('click', exportAllItems);
  els.btnCopyClipboard.addEventListener('click', copyProcessedToClipboard);
  els.btnShareCurrent?.addEventListener('click', shareCurrentItem);
  els.btnSendPdf?.addEventListener('click', sendCurrentToPdfForge);

  // Visual drag overlay only (file ingestion handled once via bindGlobalDropAndPaste)
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    state.dragDepth += 1;
    els.dropOverlay.hidden = false;
  });
  window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
  });
  window.addEventListener('dragleave', () => {
    state.dragDepth = Math.max(0, state.dragDepth - 1);
    if (state.dragDepth === 0) {
      els.dropOverlay.hidden = true;
    }
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    state.dragDepth = 0;
    els.dropOverlay.hidden = true;
  });

  // Keyboard Shortcuts: C toggle compare mode, Space hold to peek original
  window.addEventListener('keydown', (e) => {
    if (isImeEvent(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    const isEditing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable;
    if (isEditing) return;

    if ((e.key === 'c' || e.key === 'C') && getActiveItem()) {
      e.preventDefault();
      setCompareMode(state.prefs.compareMode === 'split' ? 'side' : 'split');
    } else if (e.code === 'Space' && getActiveItem() && tag !== 'BUTTON' && tag !== 'A') {
      e.preventDefault();
      if (!e.repeat) setPeekingOriginal(true);
    }
  });

  window.addEventListener('keyup', (e) => {
    if (isImeEvent(e)) return;
    if (e.code === 'Space' && state.peeking) {
      setPeekingOriginal(false);
    }
  });

  window.addEventListener('pagehide', (e) => {
    if (state.renderTimer) {
      clearTimeout(state.renderTimer);
      state.renderTimer = null;
    }
    state.renderEpoch += 1;
    state.batchEpoch += 1;
    disarmClearQueue();
    releasePeek();
    if (!e.persisted) {
      for (const item of state.items) {
        revokeItemUrls(item);
      }
      discardClearedBackup();
      zeroCanvas(state.activeCanvas);
      state.activeCanvas = null;
      zeroCanvas(els.histogramCanvas);
    }
  });

  // Detect browser encoding capabilities (WebP / AVIF)
  detectSupportedFormats().then((support) => {
    state.supportedFormats = support;
    if (support.avif) {
      els.btnFmtAvif.disabled = false;
      els.avifStatus.textContent = '极高压缩';
    } else {
      els.btnFmtAvif.disabled = true;
      els.avifStatus.textContent = '暂不支持';
      if (state.prefs.format === 'avif') {
        state.prefs.format = support.webp ? 'webp' : 'jpeg';
      }
    }
    if (!support.webp && state.prefs.format === 'webp') {
      state.prefs.format = 'jpeg';
    }
    syncControlsFromPrefs();
  });

  // Initialize UI
  bindSplitAndPanInteractions();
  setSplitPct(50);
  syncControlsFromPrefs();
  updateHeaderTelemetry(null);
  renderExifPanel(null);

  // Register global clipboard paste/drop (single ingestion path), OS file handler, and Service Worker
  bindGlobalDropAndPaste({
    onFiles: (files) => {
      const normalized = files
        .filter((f) => f && (f.type?.startsWith('image/') || /\.(jpe?g|png|webp|avif|gif|bmp)$/i.test(f.name || '')))
        .map((file, idx) => {
          if (file.name) return file;
          const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
          return new File([file], `clipboard-${Date.now()}-${idx + 1}.${ext}`, { type: file.type || 'image/png' });
        });
      if (normalized.length) ingestFiles(normalized);
    },
  });
  consumeLaunchFiles(ingestFiles);
  const incomingHandoff = handoffReceive('pixel-lab');
  if (incomingHandoff?.dataUrl) {
    fetch(incomingHandoff.dataUrl)
      .then((res) => res.blob())
      .then((blob) => {
        const file = new File([blob], incomingHandoff.name || 'handoff.png', { type: blob.type || 'image/png' });
        ingestFiles([file]);
        showToast('已接收跨工具画作，可直接压缩、裁切或加框');
      })
      .catch(() => {});
  }
  registerServiceWorker();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPixelLabStudio, { once: true });
  } else {
    initPixelLabStudio();
  }
}
