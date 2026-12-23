/**
 * PDF FORGE · Main Offline Studio Controller
 * 100% client-side, zero external dependencies, Node-safe exports.
 */

import { buildPdfFromJpegs, PAGE_SIZES } from './pdf-writer.js';
import {
  LAYOUT_MAP,
  ID_RATIO,
  fitImage,
  drawItemIntoSlot,
  WATERMARK_COLORS,
  normalizeRotation,
  getRotatedDimensions,
  groupPagesIntoSheets,
  computeSheetSpec,
  applyScanFilterToRgba,
  renderSheetToCanvas,
  createDemoDocumentCanvases,
} from './render.js';
import {
  bindDialogFallbacks,
  bindGlobalDropAndPaste,
  bindTablist,
  clamp,
  closeDialog,
  consumeLaunchFiles,
  createToast,
  downloadBlob as triggerBlobDownload,
  el,
  formatBytes,
  readImageHandoff,
  isImeEvent,
  openDialog,
  registerServiceWorker,
  shareContent,
} from '../../../shared/app-kit.js';
import { gameStorage, readJson, writeJson } from '../../../shared/game-storage.js';

export const STORAGE_KEY = 'pdf_forge_v1';

const DENSITY_LABELS = Object.freeze({
  1: '稀疏',
  2: '适中',
  3: '严密',
});

const FILTER_CYCLE = Object.freeze(['inherit', 'original', 'bw-scan', 'grayscale']);
const FILTER_SHORT_LABELS = Object.freeze({
  inherit: '跟随全局滤镜',
  original: '仅此图 · 原色',
  'bw-scan': '仅此图 · 黑白',
  grayscale: '仅此图 · 灰度',
});

/**
 * Create default localStorage stats payload.
 * @returns {{ exportedPdfs: number, totalPagesExported: number, lastLayout: string }}
 */
export function createDefaultStats() {
  return {
    exportedPdfs: 0,
    totalPagesExported: 0,
    lastLayout: 'single-a4',
  };
}

/**
 * Safely load persisted stats from a Storage-like object under `pdf_forge_v1`.
 * @param {Storage | null | undefined} storage
 * @returns {{ exportedPdfs: number, totalPagesExported: number, lastLayout: string }}
 */
export function loadForgeStats(storage) {
  const defaults = createDefaultStats();
  const parsed = readJson(STORAGE_KEY, null, { storage });
  if (!parsed || typeof parsed !== 'object') return defaults;
  const exportedPdfs = Number.isFinite(parsed.exportedPdfs) && parsed.exportedPdfs >= 0
    ? Math.floor(parsed.exportedPdfs)
    : 0;
  const totalPagesExported = Number.isFinite(parsed.totalPagesExported) && parsed.totalPagesExported >= 0
    ? Math.floor(parsed.totalPagesExported)
    : 0;
  const lastLayout = typeof parsed.lastLayout === 'string' && LAYOUT_MAP[parsed.lastLayout]
    ? parsed.lastLayout
    : defaults.lastLayout;
  return { exportedPdfs, totalPagesExported, lastLayout };
}

/**
 * Safely persist stats payload to a Storage-like object under `pdf_forge_v1`.
 * @param {{ exportedPdfs: number, totalPagesExported: number, lastLayout: string }} stats
 * @param {Storage | null | undefined} storage
 * @returns {boolean}
 */
export function saveForgeStats(stats, storage) {
  const safeLayout = stats && LAYOUT_MAP[stats.lastLayout] ? stats.lastLayout : 'single-a4';
  return writeJson(STORAGE_KEY, {
    exportedPdfs: Math.max(0, Math.floor(Number(stats?.exportedPdfs) || 0)),
    totalPagesExported: Math.max(0, Math.floor(Number(stats?.totalPagesExported) || 0)),
    lastLayout: safeLayout,
  }, { storage });
}

/**
 * Human-readable watermark density label.
 * @param {number} level
 * @returns {string}
 */
export function formatDensityLabel(level) {
  const raw = typeof level === 'number' || (typeof level === 'string' && level.trim() !== '') ? Number(level) : Number.NaN;
  const clamped = Number.isFinite(raw) ? Math.max(1, Math.min(3, Math.round(raw))) : 2;
  return DENSITY_LABELS[clamped];
}

export { formatBytes as formatByteSize };

/**
 * Sanitize user-entered export filename and enforce target extension.
 * @param {string} rawName
 * @param {'pdf' | 'png'} ext
 * @param {number | null} [pageSuffix=null]
 * @returns {string}
 */
export function buildOutputFilename(rawName, ext = 'pdf', pageSuffix = null) {
  const safeExt = ext === 'png' ? 'png' : 'pdf';
  const stripped = String(rawName || '')
    .trim()
    .replace(/\.(pdf|png|jpe?g)$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  const base = stripped || '快印文档';
  const suffix = Number.isInteger(pageSuffix) && pageSuffix > 0 ? `-p${pageSuffix}` : '';
  return `${base}${suffix}.${safeExt}`;
}

/**
 * Reorder helper returning a new array with element moved by delta (-1 / +1) or to targetIndex.
 * @template T
 * @param {T[]} list
 * @param {number} fromIndex
 * @param {number} toIndex
 * @returns {T[]}
 */
export function reorderArray(list, fromIndex, toIndex) {
  if (!Array.isArray(list)) return [];
  if (fromIndex < 0 || fromIndex >= list.length || toIndex < 0 || toIndex >= list.length || fromIndex === toIndex) {
    return list.slice();
  }
  const copy = list.slice();
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

/* ============================================================================
 * Browser Controller (guarded so Node tests can import pure helpers cleanly)
 * ========================================================================== */

function syncRangeCssProgress(slider) {
  if (!slider) return;
  slider.style.setProperty('--attr-min', slider.min || '0');
  slider.style.setProperty('--attr-max', slider.max || '100');
  slider.style.setProperty('--control-value', slider.value);
}

function installDialogClosedByFallback() {
  bindDialogFallbacks();
}

/**
 * Decode an uploaded/pasted image File or Blob into a Canvas element for fast zero-CORS manipulation.
 * @param {Blob} blob
 * @param {Set<string>} [trackedUrls]
 * @returns {Promise<{ canvas: HTMLCanvasElement, width: number, height: number }>}
 */

// Keep compressed local files and small queue thumbnails. Decode the active sheet
// only, so turning 30 phone photos into one PDF doesn't pin 30 full-size bitmaps.
async function decodeImageBlobToCanvas(blob, trackedUrls, maxEdge = 192) {
  const draw = (image, width, height) => {
    if (!width || !height) throw new Error('无法读取图片尺寸');
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, width, height };
  };

  if (typeof createImageBitmap === 'function') {
    let image;
    try {
      image = await createImageBitmap(blob);
      return draw(image, image.width, image.height);
    } catch {
      // Some platforms only support a subset of image formats in ImageBitmap.
    } finally {
      image?.close?.();
    }
  }
  const url = URL.createObjectURL(blob);
  trackedUrls.add(url);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return draw(image, image.naturalWidth, image.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
    trackedUrls.delete(url);
  }
}

/** Snapshot every editable field, retaining read-only local file/canvas references. */
export function snapshotDocument(state) {
  const pages = state.pages.map(item => ({
    ...item, crop: item.crop ? { ...item.crop } : null,
  }));
  return {
    sheets: groupPagesIntoSheets(pages, state.layoutId),
    index: state.activeSheetIndex,
    quality: state.jpegQuality / 100,
    filename: state.filename,
    options: {
      layoutId: state.layoutId,
      pageSizeId: state.pageSizeId,
      dpi: state.dpi,
      marginMm: state.layoutId === 'id-2up' ? state.idGapMm : state.marginMm,
      globalFilter: state.globalFilter,
      watermark: { ...state.watermark },
      showPageNumbers: state.showPageNumbers,
    },
  };
}

/**
 * Build a crisp lightweight thumbnail data URL reflecting current page rotation and filter.
 * @param {object} page
 * @param {string} globalFilter
 * @returns {string}
 */
function generatePageThumbnailUrl(page, globalFilter) {
  const rot = normalizeRotation(page.rotation || 0);
  const rotDims = getRotatedDimensions(page.width, page.height, rot);
  const maxEdge = 112;
  const scale = Math.min(maxEdge / rotDims.width, maxEdge / rotDims.height, 1);
  const w = Math.max(1, Math.round(rotDims.width * scale));
  const h = Math.max(1, Math.round(rotDims.height * scale));

  const thumb = document.createElement('canvas');
  thumb.width = w;
  thumb.height = h;
  try {
    const effectiveFilter = page.filter !== 'inherit' ? page.filter : globalFilter;
    const ctx = thumb.getContext('2d', { willReadFrequently: effectiveFilter !== 'original' });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    if (rot !== 0) ctx.rotate((rot * Math.PI) / 180);
    const innerW = rot === 90 || rot === 270 ? h : w;
    const innerH = rot === 90 || rot === 270 ? w : h;
    ctx.drawImage(page.canvas, -innerW / 2, -innerH / 2, innerW, innerH);
    ctx.restore();

    if (effectiveFilter !== 'original') {
      const imgData = ctx.getImageData(0, 0, w, h);
      applyScanFilterToRgba(imgData.data, w, h, effectiveFilter);
      ctx.putImageData(imgData, 0, 0);
    }
    return thumb.toDataURL('image/jpeg', 0.78);
  } finally {
    thumb.width = 0;
    thumb.height = 0;
  }
}

/**
 * Encode a Canvas element to raw JPEG Uint8Array bytes.
 * @param {HTMLCanvasElement} canvas
 * @param {number} quality01
 * @returns {Promise<Uint8Array>}
 */
function canvasToJpegBytes(canvas, quality01) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error('JPEG 编码失败'));
          return;
        }
        try {
          const buf = await blob.arrayBuffer();
          resolve(new Uint8Array(buf));
        } catch (err) {
          reject(err);
        }
      },
      'image/jpeg',
      Math.max(0.5, Math.min(0.98, quality01)),
    );
  });
}

/**
 * Encode a Canvas element to a PNG Blob.
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<Blob>}
 */
function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error('PNG 编码失败'));
      else resolve(blob);
    }, 'image/png');
  });
}

function initPdfForgeApp() {
  const storage = gameStorage({ silent: true });
  const stats = loadForgeStats(storage);

  let nextPageSeq = 1;
  let renderRafId = null;
  let dragDepth = 0;
  let draggingPageId = null;
  let isExporting = false;
  let importCount = 0;
  let pendingImport = Promise.resolve();
  let previewGeneration = 0;
  let previewPending = false;
  const previews = new Map();

  const state = {
    pages: [],
    activeSheetIndex: 0,
    layoutId: stats.lastLayout || 'single-a4',
    pageSizeId: 'a4',
    marginMm: 12,
    idGapMm: 12,
    globalFilter: 'original',
    showPageNumbers: true,
    zoomMode: 'fit',
    dpi: 150,
    jpegQuality: 88,
    filename: '快印文档',
    watermark: {
      enabled: true,
      text: '仅供办理业务使用，他用无效',
      colorHex: WATERMARK_COLORS[0].hex,
      opacity: 0.18,
      fontSizePt: 22,
      angleDeg: -30,
      density: 2,
    },
  };

  // DOM References
  const appEl = document.getElementById('app');
  const fileInput = document.getElementById('file-input');
  const telemetryText = document.getElementById('telemetry-text');
  const queueCountBadge = document.getElementById('queue-count-badge');
  const btnQueueUndo = document.getElementById('btn-queue-undo');
  let lastRemoval = null;
  const btnQueueClear = document.getElementById('btn-queue-clear');

  const pageListEl = document.getElementById('page-list');

  const welcomeStage = document.getElementById('welcome-stage');
  const previewWorkspace = document.getElementById('preview-workspace');
  const previewCanvas = document.getElementById('preview-canvas');
  const proof = document.getElementById('proof-image');
  const proofCaption = document.getElementById('proof-caption');
  let centerZoom = false;
  const sheetViewport = document.getElementById('sheet-viewport');
  const sheetIndicator = document.getElementById('sheet-indicator');
  const sheetSpecReadout = document.getElementById('sheet-spec-readout');
  const sheetStrip = document.getElementById('sheet-strip');
  const btnPrevSheet = document.getElementById('btn-prev-sheet');
  const btnNextSheet = document.getElementById('btn-next-sheet');
  const btnQuickWm = document.getElementById('btn-quick-wm');
  const btnQuickPageNum = document.getElementById('btn-quick-pagenum');
  const btnQuickZoom = document.getElementById('btn-quick-zoom');

  const layoutSummaryTag = document.getElementById('layout-summary-tag');
  const paperOptionsGroup = document.getElementById('paper-options-group');
  const rangeMargin = document.getElementById('range-margin');
  const valMargin = document.getElementById('val-margin');
  const chkPageNumbers = document.getElementById('chk-page-numbers');

  const chkWmEnabled = document.getElementById('chk-wm-enabled');
  const wmControlsBody = document.getElementById('wm-controls-body');
  const inputWmText = document.getElementById('input-wm-text');
  const rangeWmOpacity = document.getElementById('range-wm-opacity');
  const valWmOpacity = document.getElementById('val-wm-opacity');
  const rangeWmSize = document.getElementById('range-wm-size');
  const valWmSize = document.getElementById('val-wm-size');
  const rangeWmAngle = document.getElementById('range-wm-angle');
  const valWmAngle = document.getElementById('val-wm-angle');
  const rangeWmDensity = document.getElementById('range-wm-density');
  const valWmDensity = document.getElementById('val-wm-density');

  const inputFilename = document.getElementById('input-filename');
  const rangeJpegQuality = document.getElementById('range-jpeg-quality');
  const valJpegQuality = document.getElementById('val-jpeg-quality');
  const estSizeTag = document.getElementById('est-size-tag');
  const btnExportPdf = document.getElementById('btn-export-pdf');
  const btnExportPdfLabel = document.getElementById('btn-export-pdf-label');
  const btnExportPng = document.getElementById('btn-export-png');
  const btnSharePdf = document.getElementById('btn-share-pdf');
  const localStatsLine = document.getElementById('local-stats-line');
  const outputOptions = document.querySelector('.output-options');
  outputOptions.ontoggle = () => {
    if (outputOptions.open) outputOptions.scrollIntoView({ block: 'nearest' });
  };
  const activeObjectUrls = new Set();

  const dropOverlay = document.getElementById('drop-overlay');
  const guideDialog = document.getElementById('guide-dialog');
  const toastEl = document.getElementById('toast');

  const layoutButtons = [...document.querySelectorAll('.layout-card[data-layout]')];
  const pageSizeButtons = [...document.querySelectorAll('.seg-btn[data-pagesize]')];
  const filterButtons = [...document.querySelectorAll('.seg-btn[data-filter]')];
  const dpiButtons = [...document.querySelectorAll('.seg-btn[data-dpi]')];
  const wmPresetButtons = [...document.querySelectorAll('.preset-chip[data-wm-preset]')];
  const wmColorButtons = [...document.querySelectorAll('.color-swatch[data-wm-color]')];

  const showToast = createToast(toastEl, 2100, 'hidden');

  function updateStatsReadout() {
    if (!localStatsLine) return;
    localStatsLine.textContent = `本机累计导出 ${stats.exportedPdfs} 份 PDF · 共 ${stats.totalPagesExported} 页`;
  }

  function getSheets() {
    return groupPagesIntoSheets(state.pages, state.layoutId);
  }

  async function drawSheet(target, sheet, options, isPreview = false) {
    const items = [];
    const temporary = new Map();
    const images = isPreview ? previews : temporary;
    const maxEdge = options.previewMaxEdge ? 1280 : (options.layoutId === 'grid-4up' ? 1600 : 3200);
    if (isPreview) {
      for (const [file, entry] of previews) {
        if (entry.maxEdge !== maxEdge || !sheet.items.some(item => item.file === file)) {
          entry.canvas.width = entry.canvas.height = 0;
          previews.delete(file);
        }
      }
    }
    try {
      for (const item of sheet.items) {
        if (!item.file) {
          items.push(item);
          continue;
        }
        if (!images.has(item.file)) {
          const { canvas } = await decodeImageBlobToCanvas(item.file, activeObjectUrls, maxEdge);
          images.set(item.file, { canvas, maxEdge });
        }
        items.push({ ...item, image: images.get(item.file).canvas });
      }
      return renderSheetToCanvas(target, { ...sheet, items }, options);
    } finally {
      for (const { canvas } of temporary.values()) canvas.width = canvas.height = 0;
    }
  }

  function syncAllSliders() {
    document.getElementById('quality-summary').textContent = `${state.dpi} DPI · ${state.jpegQuality}%`;
    const isId = state.layoutId === 'id-2up';
    const spacing = isId ? state.idGapMm : state.marginMm;
    document.getElementById('spacing-label').textContent = isId ? '两面间距' : '四周页边距';
    rangeMargin.value = String(spacing);
    valMargin.textContent = `${spacing} mm`;
    rangeMargin.setAttribute('aria-valuetext', `${spacing} 毫米`);
    syncRangeCssProgress(rangeMargin);

    const opacityPct = Math.round(state.watermark.opacity * 100);
    rangeWmOpacity.value = String(opacityPct);
    valWmOpacity.textContent = `${opacityPct}%`;
    rangeWmOpacity.setAttribute('aria-valuetext', `${opacityPct}%`);
    syncRangeCssProgress(rangeWmOpacity);

    rangeWmSize.value = String(state.watermark.fontSizePt);
    valWmSize.textContent = `${state.watermark.fontSizePt} pt`;
    rangeWmSize.setAttribute('aria-valuetext', `${state.watermark.fontSizePt} 磅`);
    syncRangeCssProgress(rangeWmSize);

    rangeWmAngle.value = String(state.watermark.angleDeg);
    valWmAngle.textContent = `${state.watermark.angleDeg}°`;
    rangeWmAngle.setAttribute('aria-valuetext', `${state.watermark.angleDeg} 度`);
    syncRangeCssProgress(rangeWmAngle);

    const densityText = formatDensityLabel(state.watermark.density);
    rangeWmDensity.value = String(state.watermark.density);
    valWmDensity.textContent = densityText;
    rangeWmDensity.setAttribute('aria-valuetext', densityText);
    syncRangeCssProgress(rangeWmDensity);

    rangeJpegQuality.value = String(state.jpegQuality);
    valJpegQuality.textContent = `${state.jpegQuality}%`;
    rangeJpegQuality.setAttribute('aria-valuetext', `${state.jpegQuality}%`);
    syncRangeCssProgress(rangeJpegQuality);
  }

  const sheetOptions = document.querySelectorAll('[data-sheet]');
  const paperStack = document.querySelector('.paper-stack');
  for (const option of sheetOptions) {
    const control = layoutButtons.find(button => button.dataset.layout === option.dataset.sheet);
    option.prepend(control.querySelector('svg').cloneNode(true));
    option.onclick = () => control.click();
  }

  function syncControlStates() {
    paperStack.dataset.mode = state.layoutId;
    for (const option of sheetOptions) {
      option.setAttribute('aria-pressed', String(option.dataset.sheet === state.layoutId));
    }
    const layoutInfo = LAYOUT_MAP[state.layoutId] || LAYOUT_MAP['single-a4'];
    layoutSummaryTag.textContent = layoutInfo.shortName;

    for (const btn of layoutButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.layout === state.layoutId));
    }
    for (const btn of pageSizeButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.pagesize === state.pageSizeId));
    }
    for (const btn of filterButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.filter === state.globalFilter));
    }
    for (const btn of dpiButtons) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.dpi) === state.dpi));
    }
    for (const btn of wmPresetButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.wmPreset === state.watermark.text));
    }
    for (const btn of wmColorButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.wmColor === state.watermark.colorHex));
    }

    paperOptionsGroup.dataset.disabled = String(!layoutInfo.usesPaperSize);
    paperOptionsGroup.inert = !layoutInfo.usesPaperSize;
    paperOptionsGroup.hidden = !layoutInfo.usesPaperSize;
    document.getElementById('id-advice').hidden = state.layoutId !== 'id-2up';
    document.getElementById('wm-advice').textContent = state.layoutId === 'id-2up'
      ? '每一面都印上完整用途。字数多时自动折行、缩小。'
      : '印在页面上，不能单独选中。长文字会自动折行、缩小。';
    wmControlsBody.dataset.disabled = String(!state.watermark.enabled);
    wmControlsBody.inert = !state.watermark.enabled;
    wmControlsBody.hidden = !state.watermark.enabled;
    if (!state.watermark.enabled) document.getElementById('wm-advice').textContent = '当前文档不会加印用途文字。';
    chkWmEnabled.checked = state.watermark.enabled;
    chkPageNumbers.checked = layoutInfo.usesPaperSize && state.showPageNumbers;
    chkPageNumbers.disabled = !layoutInfo.usesPaperSize;
    chkPageNumbers.closest('label').hidden = !layoutInfo.usesPaperSize;
    btnQuickZoom.textContent = state.zoomMode === 'fit' ? '放大' : '整页';

    btnQuickWm.setAttribute('aria-pressed', String(state.watermark.enabled));
    btnQuickPageNum.setAttribute('aria-pressed', String(state.showPageNumbers && layoutInfo.usesPaperSize));
    btnQuickPageNum.disabled = !layoutInfo.usesPaperSize;
    btnQuickZoom.setAttribute('aria-pressed', String(state.zoomMode === 'detail'));
    sheetViewport.dataset.zoom = state.zoomMode;
  }

  function renderPageList() {
    const hasPages = state.pages.length > 0;
    appEl.dataset.hasPages = String(hasPages);
    queueCountBadge.textContent = `${state.pages.length} 张`;
    btnQueueClear.hidden = !hasPages;
    btnQueueUndo.hidden = !lastRemoval;
    if (lastRemoval) {
      btnQueueUndo.textContent = lastRemoval.type === 'clear' ? '撤销清空' : '撤销删除';
    }
    appEl.dataset.demo = String(state.pages.some(page => page.demo));
    const restoreEmpty = document.getElementById('restore-empty');
    restoreEmpty.hidden = hasPages || !lastRemoval;
    restoreEmpty.textContent = btnQueueUndo.textContent;
    const demo = appEl.dataset.demo === 'true';
    document.getElementById('add-label').textContent = demo ? '换图片' : '加图';
    document.querySelector('.dropzone-copy').textContent = demo ? '替换示例' : '添加图片';
    if (!hasPages) goToPreview();

    const sheets = getSheets();
    const activeSheet = sheets[state.activeSheetIndex] || null;
    const activeIds = new Set(activeSheet ? activeSheet.items.map((p) => p.id) : []);

    const mkBtn = (label, ariaLabel, disabled, onClick, extraClass = '') =>
      el('button', {
        type: 'button',
        className: `mini-icon-btn${extraClass ? ` ${extraClass}` : ''}`,
        'aria-label': ariaLabel,
        title: ariaLabel,
        disabled,
        onClick: (e) => { e.stopPropagation(); onClick(); },
      }, label);

    const previous = document.activeElement?.closest?.('[data-page-id]');
    const actionIndex = previous ? [...previous.querySelectorAll('button')].indexOf(document.activeElement) : -1;
    const previousIndex = [...pageListEl.children].indexOf(previous);
    pageListEl.replaceChildren(
      ...state.pages.map((page, idx) => {
        const rotDims = getRotatedDimensions(page.width, page.height, page.rotation);
        const li = el(
          'li',
          {
            className: 'page-item',
            dataset: { pageId: String(page.id), activeSheet: String(activeIds.has(page.id)) },
            draggable: 'true',
            onClick: () => {
              const mode = LAYOUT_MAP[state.layoutId] || LAYOUT_MAP['single-a4'];
              const targetSheet = Math.floor(idx / mode.itemsPerSheet);
              chooseSheet(targetSheet);
              goToPreview();
            },
            onDragstart: (e) => {
              draggingPageId = page.id;
              li.dataset.dragging = 'true';
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(page.id));
              }
            },
            onDragend: () => {
              draggingPageId = null;
              li.dataset.dragging = 'false';
            },
            onDragover: (e) => {
              if (draggingPageId === null) return;
              e.preventDefault();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            },
            onDrop: (e) => {
              if (draggingPageId === null) return;
              e.preventDefault();
              e.stopPropagation();
              const fromIdx = state.pages.findIndex((p) => p.id === draggingPageId);
              const toIdx = state.pages.findIndex((p) => p.id === page.id);
              draggingPageId = null;
              if (fromIdx !== -1 && toIdx !== -1 && fromIdx !== toIdx) movePage(fromIdx, toIdx);
            },
          },
          el(
            'div',
            'page-item-top',
            el('button', { type: 'button', className: 'page-thumb-wrap',
              'aria-label': `预览第 ${idx + 1} 张，${page.name}` },
            el('img', { className: 'page-thumb-img', alt: '', src: page.thumbUrl, draggable: 'false' }), el('span', 'page-idx-tag', `#${idx + 1}`)),
            el(
              'div',
              'page-info',
              el('span', { className: 'page-name', title: page.name }, page.name),
              el('span', 'page-meta mono-val', `${rotDims.width}×${rotDims.height}${page.rotation ? ` · ${page.rotation}°` : ''}`),
              el('button', {
                type: 'button',
                className: 'page-filter-btn',
                dataset: { override: String(page.filter !== 'inherit') },
                title: '点击切换此图滤镜',
                'aria-label': `${FILTER_SHORT_LABELS[page.filter]}，切换第 ${idx + 1} 张滤镜`,
                onClick: (e) => { e.stopPropagation(); cyclePageFilter(page.id); },
              }, FILTER_SHORT_LABELS[page.filter] || FILTER_SHORT_LABELS.inherit),
            ),
          ),
          el(
            'div',
            'page-actions',
            mkBtn('↑', `上移第 ${idx + 1} 张`, idx === 0, () => movePage(idx, idx - 1)),
            mkBtn('↓', `下移第 ${idx + 1} 张`, idx === state.pages.length - 1, () => movePage(idx, idx + 1)),
            mkBtn('旋转', `顺时针旋转第 ${idx + 1} 张 90°`, false, () => rotatePage(page.id)),
            mkBtn('复制', `复制第 ${idx + 1} 张`, false, () => duplicatePage(page.id)),
            mkBtn('删除', `删除第 ${idx + 1} 张`, false, () => removePage(page.id), 'mini-icon-btn--danger'),
          ),
        );
        if (state.layoutId === 'id-2up') {
          li.append(mkBtn(page.crop ? '调整裁切' : '裁到证件框', `${page.crop ? '调整裁切' : '裁到证件框'}，第 ${idx + 1} 张`,
            false, () => openCrop(page), 'crop-action'));
        }
        return li;
      }),
    );
    if (previous && actionIndex >= 0 && pageListEl.children.length) {
      const row = pageListEl.querySelector(`[data-page-id="${previous.dataset.pageId}"]`)
        || pageListEl.children[Math.min(previousIndex, pageListEl.children.length - 1)];
      const controls = row.querySelectorAll('button');
      const focus = controls[actionIndex];
      (focus && !focus.disabled ? focus : controls[0]).focus({ preventScroll: true });
    }
  }

  function chooseSheet(index) {
    state.activeSheetIndex = index;
    centerZoom = state.zoomMode === 'detail';
    const perSheet = LAYOUT_MAP[state.layoutId].itemsPerSheet;
    [...pageListEl.children].forEach((row, i) => {
      row.dataset.activeSheet = String(Math.floor(i / perSheet) === index);
    });
    schedulePreviewRender();
  }

  function renderSheetStrip(sheets) {
    sheetStrip.hidden = sheets.length <= 1;
    if (sheetStrip.children.length !== sheets.length) {
      const tabs = sheets.map((_, idx) =>
        el('button', {
          type: 'button', className: 'sheet-pill', role: 'tab',
          'aria-label': `第 ${idx + 1} 页`, 'aria-controls': 'sheet-viewport',
        }, String(idx + 1)),
      );
      sheetStrip.replaceChildren(...tabs);
      bindTablist(tabs, (_, idx) => chooseSheet(idx));
    }
    [...sheetStrip.children].forEach((tab, idx) => {
      const active = idx === state.activeSheetIndex;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active && !sheetStrip.hidden && sheetStrip.clientWidth) {
        sheetStrip.scrollLeft = tab.offsetLeft - (sheetStrip.clientWidth - tab.offsetWidth) / 2;
      }
    });
  }

  function missingWatermark() {
    return state.watermark.enabled && !state.watermark.text.trim();
  }

  function schedulePreviewRender() {
    previewGeneration++;
    if (renderRafId || previewPending) return;
    renderRafId = requestAnimationFrame(async () => {
      renderRafId = null;
      previewPending = true;
      const current = previewGeneration;
      try {
        await renderPreviewNow(current);
      } catch (error) {
        if (current === previewGeneration) {
          previewCanvas.width = previewCanvas.height = 0;
          showToast('无法生成本页，请检查图片或重新导入');
        }
      } finally {
        previewPending = false;
        if (current !== previewGeneration) schedulePreviewRender();
      }
    });
  }

  async function renderPreviewNow(current) {
    const { sheets, options } = snapshotDocument(state);
    const hasPages = sheets.length > 0;
    const incomplete = missingWatermark();
    welcomeStage.hidden = hasPages;
    previewWorkspace.hidden = !hasPages;
    for (const btn of [btnExportPdf, btnExportPng, btnSharePdf]) {
      btn.disabled = !hasPages || isExporting || Boolean(importCount) || incomplete;
    }
    inputWmText.setAttribute('aria-invalid', String(incomplete));
    document.getElementById('wm-warning').hidden = !incomplete;

    const layout = LAYOUT_MAP[options.layoutId];
    const id = options.layoutId === 'id-2up';
    document.getElementById('start-hint').textContent = layout.desc;
    if (!hasPages) {
      telemetryText.textContent = '照片仅在本机处理';
      sheetStrip.hidden = true;
      previewCanvas.width = previewCanvas.height = 0;
      proof.width = proof.height = 0;
      for (const { canvas } of previews.values()) canvas.width = canvas.height = 0;
      previews.clear();
      return;
    }
    state.activeSheetIndex = Math.max(0, Math.min(state.activeSheetIndex, sheets.length - 1));
    const sheet = sheets[state.activeSheetIndex];
    const spec = computeSheetSpec({ ...options, firstItem: sheet.items[0] });
    const sizeLabel = PAGE_SIZES[spec.pageSizeKey]?.name === 'Original'
      ? '原比例' : PAGE_SIZES[spec.pageSizeKey].name;
    const mm = pt => +(pt * 25.4 / 72).toFixed(1);
    const quality = `${sizeLabel} · ${mm(spec.pageWidthPt)} × ${mm(spec.pageHeightPt)} mm`;
    const index = state.activeSheetIndex + 1;
    sheetIndicator.textContent = `${index} / ${sheets.length}`;
    btnPrevSheet.disabled = index === 1;
    btnNextSheet.disabled = index === sheets.length;
    sheetSpecReadout.textContent = quality + ' · ' + options.dpi + ' DPI';
    previewCanvas.setAttribute('aria-label', `第 ${index} 页，${quality}，${sheet.items.map(p => p.name).join('、')}`);
    telemetryText.textContent = `${state.pages.length} 张图片 · ${sheets.length} 页 · 本机处理`;
    estSizeTag.textContent = `${sheets.length} 页`;
    document.getElementById('print-paper').textContent =
      options.layoutId === 'full-bleed' ? '逐页匹配原图比例' : quality;
    document.getElementById('print-layout').textContent = layout.name
      + (id ? ' · 85.60 × 53.98 mm' : '');
    document.getElementById('print-watermark').textContent = !options.watermark.enabled
      ? '已关闭' : incomplete ? '请填写水印或关闭水印' : options.watermark.text;
    const note = document.getElementById('print-note');
    note.hidden = !id;
    if (id) {
      const unmatched = state.pages.filter(page => {
        const { width, height } = getRotatedDimensions(page.width, page.height, page.rotation);
        return !page.crop && Math.abs(width / height / ID_RATIO - 1) > 0.02;
      }).length;
      note.textContent = (state.pages.length % 2 ? '末页只有一面。' : '')
        + (unmatched ? `${unmatched} 张图片与证件比例不符，可能留白。可在队列中裁切。` : '')
        + '按实际大小（100%）打印，避免纸张缩放。';
    }
    if (!isExporting) {
      btnExportPdfLabel.textContent = incomplete ? '请先填写或关闭水印'
        : importCount ? '正在导入…' : `导出 PDF · ${sheets.length} 页`;
    }
    renderSheetStrip(sheets);
    const staging = document.createElement('canvas');
    try {
      const result = await drawSheet(staging, sheet, {
        ...options, previewMaxEdge: state.zoomMode === 'detail' ? null : 1250,
      }, true);
      if (current !== previewGeneration) return;
      previewCanvas.width = staging.width;
      previewCanvas.height = staging.height;
      previewCanvas.getContext('2d').drawImage(staging, 0, 0);
      sheetViewport.style.setProperty('--paper-ratio', String(staging.width / staging.height));
      sheetViewport.style.setProperty('--detail-width', staging.width + 'px');
      // Use actual printed pixels, including the first side of an ID in a pair.
      const area = id ? result.firstImage : { x: 0, y: 0, w: staging.width, h: staging.height };
      const width = Math.min(area.w, 960);
      const height = Math.min(area.h, Math.round(width * 0.65));
      proof.width = width;
      proof.height = height;
      const x = area.x + (area.w - width) / 2;
      const y = area.y + (area.h - height) / 2;
      proof.getContext('2d').drawImage(staging, Math.round(x), Math.round(y), width, height, 0, 0, width, height);
      proofCaption.textContent = `第 ${index} 页 · ${id ? '第一面' : '局部'}`;
      if (centerZoom) {
        centerZoom = false;
        sheetViewport.scrollTop = ((area.y + area.h / 2) / staging.height) * sheetViewport.scrollHeight
          - sheetViewport.clientHeight / 2;
        sheetViewport.scrollLeft = (sheetViewport.scrollWidth - sheetViewport.clientWidth) / 2;
      }
    } finally {
      staging.width = staging.height = 0;
    }
  }

  function updateAllViews({ rebuildThumbs = false } = {}) {
    if (rebuildThumbs) {
      for (const p of state.pages) {
        p.thumbUrl = generatePageThumbnailUrl(p, state.globalFilter);
      }
    }
    syncControlStates();
    syncAllSliders();
    renderPageList();
    schedulePreviewRender();
  }

  function movePage(fromIdx, toIdx) {
    state.pages = reorderArray(state.pages, fromIdx, toIdx);
    const mode = LAYOUT_MAP[state.layoutId] || LAYOUT_MAP['single-a4'];
    state.activeSheetIndex = Math.floor(toIdx / mode.itemsPerSheet);
    updateAllViews();
  }

  // The crop is a local draft. Restoring the full image never mutates the file.
  const cropDialog = document.getElementById('crop-dialog');
  const cropCanvas = document.getElementById('crop-image');
  const cropZoom = document.getElementById('crop-zoom');
  const cropFactor = document.getElementById('crop-factor');
  const cropApply = document.getElementById('crop-apply');
  const cropRestore = document.getElementById('crop-restore');
  let draft = null;
  let drag = null;
  let cropFrame = 0;

  function refreshCrop() {
    if (!draft?.image || cropFrame) return;
    cropFrame = requestAnimationFrame(() => {
      cropFrame = 0;
      if (!draft?.image) return;
      const { page, image, crop, slot } = draft;
      // Work in the original colours so that a scan filter cannot erase an edge.
      drawItemIntoSlot(cropCanvas.getContext('2d'), {
        ...page, image, crop, filter: 'original',
      }, slot, 'original', 'id-2up');
    });
  }

  async function openCrop(page) {
    if (draft || !state.pages.includes(page)) return;
    const crop = { zoom: 1, x: 0.5, y: 0.5, ...page.crop };
    cropCanvas.width = 856;
    cropCanvas.height = Math.round(cropCanvas.width / ID_RATIO);
    const session = {
      page, crop,
      slot: { x: 0, y: 0, w: cropCanvas.width, h: cropCanvas.height },
      dims: getRotatedDimensions(page.width, page.height, page.rotation),
    };
    draft = session;
    cropZoom.value = String(Math.round(crop.zoom * 100));
    updateCropZoom();
    cropApply.disabled = cropZoom.disabled = true;
    cropDialog.setAttribute('aria-busy', 'true');
    openDialog(cropDialog);
    try {
      const image = page.file ? (await decodeImageBlobToCanvas(page.file, activeObjectUrls, 2400)).canvas : page.canvas;
      if (draft !== session || !cropDialog.open) {
        if (page.file) image.width = image.height = 0;
        return;
      }
      draft.image = image;
      cropApply.disabled = cropZoom.disabled = false;
      cropDialog.setAttribute('aria-busy', 'false');
      refreshCrop();
      cropCanvas.focus({ preventScroll: true });
    } catch {
      if (draft !== session) return;
      closeDialog(cropDialog);
      showToast('无法读取图片，已保留原来的裁切。请重新选图。');
    }
  }

  function updateCropZoom() {
    if (!draft) return;
    draft.crop.zoom = Number(cropZoom.value) / 100;
    cropFactor.textContent = draft.crop.zoom.toFixed(2) + ' ×';
    cropZoom.setAttribute('aria-valuetext', draft.crop.zoom + ' 倍');
    syncRangeCssProgress(cropZoom);
    refreshCrop();
  }

  function panCrop(start, dx, dy) {
    const { dims, slot, crop } = draft;
    const fit = fitImage(dims.width, dims.height, slot, crop);
    if (fit.w > slot.w) crop.x = clamp(start.x - dx / (fit.w - slot.w), 0, 1);
    if (fit.h > slot.h) crop.y = clamp(start.y - dy / (fit.h - slot.h), 0, 1);
    refreshCrop();
  }

  function commitCrop(value) {
    if (!draft) return;
    const { page } = draft;
    closeDialog(cropDialog);
    const index = state.pages.indexOf(page);
    if (index < 0) return;
    page.crop = value;
    state.activeSheetIndex = Math.floor(index / LAYOUT_MAP[state.layoutId].itemsPerSheet);
    updateAllViews();
    goToPreview();
    showToast(value ? '已按证件框裁切，可在队列中恢复' : '已恢复整图');
  }

  cropZoom.oninput = updateCropZoom;
  cropRestore.onclick = () => commitCrop(null);
  cropApply.onclick = () => commitCrop({ ...draft.crop });
  cropCanvas.onkeydown = event => {
    if (!draft?.image || event.altKey || event.ctrlKey || event.metaKey) return;
    const delta = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }[event.key];
    if (!delta) return;
    event.preventDefault();
    const step = event.shiftKey ? 28 : 4;
    panCrop(draft.crop, delta[0] * step, delta[1] * step);
  };
  cropCanvas.onpointerdown = event => {
    if (!draft?.image || drag || event.button !== 0) return;
    cropCanvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY, ...draft.crop };
  };
  cropCanvas.onpointermove = event => {
    if (drag?.id !== event.pointerId) return;
    const rect = cropCanvas.getBoundingClientRect();
    panCrop(drag, (event.clientX - drag.clientX) * cropCanvas.width / rect.width,
      (event.clientY - drag.clientY) * cropCanvas.height / rect.height);
  };
  cropCanvas.onlostpointercapture = () => { drag = null; };
  cropDialog.addEventListener('close', () => {
    if (draft?.page.file && draft.image) draft.image.width = draft.image.height = 0;
    draft = drag = null;
    cancelAnimationFrame(cropFrame);
    cropFrame = 0;
    cropCanvas.width = cropCanvas.height = 0;
    cropDialog.returnValue = '';
  });

  function rotatePage(pageId) {
    const page = state.pages.find((p) => p.id === pageId);
    if (!page) return;
    page.rotation = normalizeRotation(page.rotation + 90);
    if (page.crop) {
      page.crop = null;
      showToast('方向已变，已恢复整张图片');
    }
    state.activeSheetIndex = Math.floor(state.pages.indexOf(page) / LAYOUT_MAP[state.layoutId].itemsPerSheet);
    page.thumbUrl = generatePageThumbnailUrl(page, state.globalFilter);
    updateAllViews();
  }

  function cyclePageFilter(pageId) {
    const page = state.pages.find((p) => p.id === pageId);
    if (!page) return;
    state.activeSheetIndex = Math.floor(state.pages.indexOf(page) / LAYOUT_MAP[state.layoutId].itemsPerSheet);
    const curIdx = FILTER_CYCLE.indexOf(page.filter);
    page.filter = FILTER_CYCLE[(curIdx + 1) % FILTER_CYCLE.length];
    page.thumbUrl = generatePageThumbnailUrl(page, state.globalFilter);
    updateAllViews();
  }

  function duplicatePage(pageId) {
    const idx = state.pages.findIndex((p) => p.id === pageId);
    if (idx === -1) return;
    const src = state.pages[idx];
    const clone = {
      id: nextPageSeq++,
      name: `${src.name.replace(/\s*\(副本\)$/, '')} (副本)`,
      demo: src.demo,
      file: src.file,
      crop: src.crop ? { ...src.crop } : null,
      canvas: src.canvas,
      width: src.width,
      height: src.height,
      rotation: src.rotation,
      filter: src.filter,
      thumbUrl: src.thumbUrl,
    };
    state.pages.splice(idx + 1, 0, clone);
    state.activeSheetIndex = Math.floor((idx + 1) / LAYOUT_MAP[state.layoutId].itemsPerSheet);
    updateAllViews();
    showToast('已复制该页面');
  }

  function removePage(pageId) {
    const idx = state.pages.findIndex((p) => p.id === pageId);
    if (idx === -1) return;
    disarmClearQueue();
    lastRemoval = { type: 'single', page: state.pages[idx], idx };
    state.pages.splice(idx, 1);
    const sheets = getSheets();
    state.activeSheetIndex = Math.max(0, Math.min(state.activeSheetIndex, Math.max(0, sheets.length - 1)));
    updateAllViews();
  }

  let clearQueueArmed = false;
  let clearQueueTimer = 0;

  function disarmClearQueue() {
    clearQueueArmed = false;
    clearTimeout(clearQueueTimer);
    clearQueueTimer = 0;
    if (btnQueueClear) {
      btnQueueClear.textContent = '清空';
      delete btnQueueClear.dataset.armed;
    }
  }

  function clearAllPages() {
    if (state.pages.length === 0) return;
    if (!clearQueueArmed) {
      clearQueueArmed = true;
      if (btnQueueClear) {
        btnQueueClear.textContent = '确认清空？';
        btnQueueClear.dataset.armed = 'true';
      }
      clearTimeout(clearQueueTimer);
      clearQueueTimer = setTimeout(disarmClearQueue, 4000);
      showToast(`再次点击「确认清空？」清空全部 ${state.pages.length} 张源图`);
      return;
    }
    disarmClearQueue();
    lastRemoval = { type: 'clear', pages: state.pages.slice(), activeSheetIndex: state.activeSheetIndex };
    state.pages = [];
    state.activeSheetIndex = 0;
    previewCanvas.width = 0;
    previewCanvas.height = 0;
    updateAllViews();

  }

  function goToPreview() {
    const button = document.querySelector('.mobile-pages button:first-child');
    if (button && matchMedia('(max-width: 980px), (pointer: coarse) and (max-height: 540px)').matches && button.getAttribute('aria-pressed') !== 'true') button.click();
  }

  function importImageFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    disarmClearQueue();
    importCount++;
    appEl.setAttribute('aria-busy', 'true');
    document.getElementById('btn-welcome-demo').disabled = true;
    schedulePreviewRender();
    // Keep batches in selection order even when a later file decodes sooner.
    pendingImport = pendingImport.then(async () => {
      const incoming = [];
      for (const [index, file] of files.entries()) {
        document.getElementById('import-status').textContent = `正在读取第 ${index + 1} / ${files.length} 张`;
        if (file.type && !file.type.startsWith('image/')) continue;
        try {
          const decoded = await decodeImageBlobToCanvas(file, activeObjectUrls);
          incoming.push({
            id: nextPageSeq++, file, name: file.name || '粘贴图片.png', ...decoded,
            rotation: 0, filter: 'inherit', thumbUrl: '',
          });
        } catch {
          // Report unreadable inputs in the batch summary and keep prior work.
        }
      }
      const skipped = files.length - incoming.length;
      if (!incoming.length) {
        showToast('未能读取图片，原队列已保留');
        return;
      }
      for (const page of incoming) page.thumbUrl = generatePageThumbnailUrl(page, state.globalFilter);
      // Demo documents must never be included in a user's print job.
      state.pages = state.pages.filter(page => !page.demo);
      if (lastRemoval?.page?.demo || lastRemoval?.pages?.some(p => p.demo)) lastRemoval = null;
      state.activeSheetIndex = Math.floor(state.pages.length / LAYOUT_MAP[state.layoutId].itemsPerSheet);
      state.pages.push(...incoming);
      document.querySelector('.queue-content').scrollTop = 0;
      state.zoomMode = 'fit';
      goToPreview();
      updateAllViews();
      if (skipped) showToast(`已导入 ${incoming.length} 张，有 ${skipped} 张无法读取`, 4200);
    }).catch(() => showToast('导入失败，请重新选择文件')).finally(() => {
      importCount--;
      appEl.setAttribute('aria-busy', String(Boolean(importCount)));
      if (!importCount) {
        document.getElementById('import-status').textContent = '';
        document.getElementById('btn-welcome-demo').disabled = false;
      }
      schedulePreviewRender();
    });
    return pendingImport;
  }

  function loadDemoDocuments() {
    if (state.pages.length || importCount) return;
    disarmClearQueue();
    if (lastRemoval?.page?.demo || lastRemoval?.pages?.some(p => p.demo)) lastRemoval = null;
    const demos = createDemoDocumentCanvases();
    state.pages = demos.map((d) => {
      const page = {
        id: nextPageSeq++,
        demo: true,
        name: d.name,
        canvas: d.canvas,
        width: d.width,
        height: d.height,
        rotation: 0,
        filter: 'inherit',
        thumbUrl: '',
      };
      page.thumbUrl = generatePageThumbnailUrl(page, state.globalFilter);
      return page;
    });
    state.activeSheetIndex = 0;
    state.zoomMode = 'fit';
    goToPreview();
    updateAllViews();
  }

  async function buildPdfExportBundle({ sheets, options, quality, filename: rawName }) {
    const exportCanvas = document.createElement('canvas');
    try {
      const pdfPages = [];


      for (let i = 0; i < sheets.length; i += 1) {
        btnExportPdfLabel.textContent = `本地渲染第 ${i + 1} / ${sheets.length} 页...`;
        // Yield briefly so UI stays responsive during multi-page encoding
        await new Promise((r) => setTimeout(r, 0));

        const spec = await drawSheet(exportCanvas, sheets[i], options);
        const jpegBytes = await canvasToJpegBytes(exportCanvas, quality);
        pdfPages.push({
          jpegBytes,
          width: spec.widthPx,
          height: spec.heightPx,
          pageSize: { widthPt: spec.pageWidthPt, heightPt: spec.pageHeightPt },
          marginPt: 0,
        });
      }

      const filename = buildOutputFilename(rawName, 'pdf');
      const pdfBytes = buildPdfFromJpegs(pdfPages, {
        title: filename.replace(/\.pdf$/i, ''),
        creator: '快印 PDF · PDF FORGE (100% Local Offline)',
        producer: 'PDF FORGE Pure JS PDF 1.4 Writer',
      });
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      return { blob, pdfBytes, filename };
    } finally {
      exportCanvas.width = 0;
      exportCanvas.height = 0;
    }
  }

  function recordExportStats(sheetCount) {
    stats.exportedPdfs += 1;
    stats.totalPagesExported += sheetCount;
    stats.lastLayout = state.layoutId;
    saveForgeStats(stats, storage);
    updateStatsReadout();
  }

  async function exportMultiPagePdf({ preferShare = false } = {}) {
    const job = snapshotDocument(state);
    const { sheets } = job;
    if (sheets.length === 0 || isExporting || importCount || missingWatermark()) return;

    isExporting = true;
    btnExportPdf.disabled = true;
    btnExportPng.disabled = true;
    if (btnSharePdf) btnSharePdf.disabled = true;
    btnExportPdfLabel.textContent = '正在本地封装 PDF...';

    try {
      const { blob, pdfBytes, filename } = await buildPdfExportBundle(job);

      if (preferShare && typeof File === 'function') {
        const pdfFile = new File([blob], filename, { type: 'application/pdf' });
        const canSharePdfFile = typeof navigator !== 'undefined'
          && typeof navigator.canShare === 'function'
          && navigator.canShare({ files: [pdfFile] });
        if (canSharePdfFile) {
          const shareRes = await shareContent({
            title: filename.replace(/\.pdf$/i, ''),
            text: `快印 PDF · ${sheets.length} 页文档`,
            files: [pdfFile],
          });
          if (shareRes === 'shared') {
            recordExportStats(sheets.length);
            showToast(`已调起系统分享 ${sheets.length} 页 PDF（${formatBytes(pdfBytes.byteLength, 'adaptive')}）`);
            return;
          }
          if (shareRes === 'cancelled') {
            showToast('已取消系统分享');
            return;
          }
        }
        triggerBlobDownload(blob, filename);
        recordExportStats(sheets.length);
        showToast(`当前环境不支持直接分享文件，已改为下载 PDF（${formatBytes(pdfBytes.byteLength, 'adaptive')}）`);
        return;
      }

      triggerBlobDownload(blob, filename);
      recordExportStats(sheets.length);
      showToast(`已离线生成 ${sheets.length} 页标准 PDF（${formatBytes(pdfBytes.byteLength, 'adaptive')}）`);
    } catch (err) {
      showToast(`导出 PDF 失败：${err?.message || '未知错误'}`);
    } finally {
      isExporting = false;
      schedulePreviewRender();
    }
  }

  async function exportActiveSheetPng() {
    const job = snapshotDocument(state);
    const { sheets } = job;
    if (sheets.length === 0 || isExporting || importCount || missingWatermark()) return;

    isExporting = true;
    btnExportPdf.disabled = true;
    btnExportPng.disabled = true;
    if (btnSharePdf) btnSharePdf.disabled = true;

    const exportCanvas = document.createElement('canvas');
    try {
      const activeSheet = sheets[job.index] || sheets[0];
      await drawSheet(exportCanvas, activeSheet, job.options);
      const pngBlob = await canvasToPngBlob(exportCanvas);
      const filename = buildOutputFilename(job.filename, 'png', activeSheet.sheetIndex + 1);
      triggerBlobDownload(pngBlob, filename);
      showToast(`已导出当前成页 PNG（${formatBytes(pngBlob.size, 'adaptive')}）`);
    } catch (err) {
      showToast(`导出 PNG 失败：${err?.message || '未知错误'}`);
    } finally {
      exportCanvas.width = 0;
      exportCanvas.height = 0;
      isExporting = false;
      schedulePreviewRender();
    }
  }

  // ================= Event Bindings =================
  const openFilePicker = () => {
    fileInput.value = '';
    fileInput.click();
  };

  document.getElementById('btn-header-add')?.addEventListener('click', openFilePicker);
  document.getElementById('btn-welcome-add')?.addEventListener('click', openFilePicker);
  document.getElementById('dropzone-trigger')?.addEventListener('click', openFilePicker);

  document.getElementById('btn-welcome-demo')?.addEventListener('click', loadDemoDocuments);
  document.getElementById('restore-empty').addEventListener('click', () => btnQueueUndo.click());

  btnQueueUndo.addEventListener('click', () => {
    if (!lastRemoval) return;
    disarmClearQueue();
    if (lastRemoval.type === 'clear') {
      const appended = state.pages.filter(page => !page.demo);
      const count = lastRemoval.pages.length;
      state.pages = [...lastRemoval.pages, ...appended];
      for (const page of state.pages) {
        page.thumbUrl = generatePageThumbnailUrl(page, state.globalFilter);
      }
      state.activeSheetIndex = lastRemoval.activeSheetIndex || 0;
      const restoredCount = count;
      lastRemoval = null;
      updateAllViews();
      showToast(`已恢复全部 ${restoredCount} 张源图`);
      return;
    }
    const { page, idx } = lastRemoval;
    if (!page.demo) state.pages = state.pages.filter(p => !p.demo);
    page.thumbUrl = generatePageThumbnailUrl(page, state.globalFilter);
    state.pages.splice(idx, 0, page);
    lastRemoval = null;
    const mode = LAYOUT_MAP[state.layoutId] || LAYOUT_MAP['single-a4'];
    state.activeSheetIndex = Math.floor(idx / mode.itemsPerSheet);
    updateAllViews();
    showToast('已还原第 ' + (idx + 1) + ' 张源图');
  });
  btnQueueClear?.addEventListener('click', clearAllPages);
  btnQueueClear?.addEventListener('blur', disarmClearQueue);

  fileInput?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
      importImageFiles(e.target.files);
      e.target.value = '';
    }
  });

  // Visual drag curtain only — actual drop & paste file import runs once via bindGlobalDropAndPaste
  window.addEventListener('dragenter', (e) => {
    if (draggingPageId !== null) return;
    if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepth += 1;
    dropOverlay.hidden = false;
  });

  window.addEventListener('dragover', (e) => {
    if (draggingPageId !== null) return;
    if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });

  window.addEventListener('dragleave', () => {
    if (draggingPageId !== null) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      dropOverlay.hidden = true;
    }
  });

  window.addEventListener('drop', () => {
    if (draggingPageId !== null) return;
    dragDepth = 0;
    dropOverlay.hidden = true;
  });

  // Layout mode selector
  for (const btn of layoutButtons) {
    btn.addEventListener('click', () => {
      const nextLayout = btn.dataset.layout;
      if (!nextLayout || !LAYOUT_MAP[nextLayout]) return;
      const first = state.activeSheetIndex * LAYOUT_MAP[state.layoutId].itemsPerSheet;
      state.layoutId = nextLayout;
      state.activeSheetIndex = Math.floor(first / LAYOUT_MAP[nextLayout].itemsPerSheet);
      stats.lastLayout = nextLayout;
      saveForgeStats(stats, storage);
      updateAllViews();
    });
  }

  // Paper size selector
  for (const btn of pageSizeButtons) {
    btn.addEventListener('click', () => {
      const nextSize = btn.dataset.pagesize;
      if (!nextSize || !PAGE_SIZES[nextSize]) return;
      state.pageSizeId = nextSize;
      updateAllViews();
    });
  }

  // Global scan filter selector
  for (const btn of filterButtons) {
    btn.addEventListener('click', () => {
      const nextFilter = btn.dataset.filter;
      if (!nextFilter) return;
      state.globalFilter = nextFilter;
      updateAllViews({ rebuildThumbs: true });
    });
  }

  // DPI preset selector
  for (const btn of dpiButtons) {
    btn.addEventListener('click', () => {
      const nextDpi = Number(btn.dataset.dpi);
      if (!Number.isFinite(nextDpi) || nextDpi <= 0) return;
      state.dpi = nextDpi;
      updateAllViews();
    });
  }

  // Range sliders
  rangeMargin?.addEventListener('input', () => {
    state[state.layoutId === 'id-2up' ? 'idGapMm' : 'marginMm'] = Number(rangeMargin.value);
    syncAllSliders();
    schedulePreviewRender();
  });

  chkPageNumbers?.addEventListener('change', () => {
    state.showPageNumbers = chkPageNumbers.checked;
    syncControlStates();
    schedulePreviewRender();
  });

  // Watermark controls
  chkWmEnabled?.addEventListener('change', () => {
    state.watermark.enabled = chkWmEnabled.checked;
    syncControlStates();
    schedulePreviewRender();
  });

  for (const btn of wmPresetButtons) {
    btn.addEventListener('click', () => {
      const phrase = btn.dataset.wmPreset || '';
      state.watermark.text = phrase;
      state.watermark.enabled = true;
      inputWmText.value = phrase;
      syncControlStates();
      schedulePreviewRender();
    });
  }

  inputWmText?.addEventListener('input', () => {
    state.watermark.text = inputWmText.value;
    for (const btn of wmPresetButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.wmPreset === state.watermark.text));
    }
    schedulePreviewRender();
  });

  for (const btn of wmColorButtons) {
    btn.addEventListener('click', () => {
      const hex = btn.dataset.wmColor;
      if (!hex) return;
      state.watermark.colorHex = hex;
      syncControlStates();
      schedulePreviewRender();
    });
  }

  rangeWmOpacity?.addEventListener('input', () => {
    state.watermark.opacity = Number(rangeWmOpacity.value) / 100;
    syncAllSliders();
    schedulePreviewRender();
  });

  rangeWmSize?.addEventListener('input', () => {
    state.watermark.fontSizePt = Number(rangeWmSize.value);
    syncAllSliders();
    schedulePreviewRender();
  });

  rangeWmAngle?.addEventListener('input', () => {
    state.watermark.angleDeg = Number(rangeWmAngle.value);
    syncAllSliders();
    schedulePreviewRender();
  });

  rangeWmDensity?.addEventListener('input', () => {
    state.watermark.density = Number(rangeWmDensity.value);
    syncAllSliders();
    schedulePreviewRender();
  });

  inputFilename?.addEventListener('input', () => {
    state.filename = inputFilename.value;
  });

  rangeJpegQuality?.addEventListener('input', () => {
    state.jpegQuality = Number(rangeJpegQuality.value);
    syncAllSliders();
    schedulePreviewRender();
  });

  // Preview toolbar quick actions
  btnPrevSheet?.addEventListener('click', () => {
    if (state.activeSheetIndex > 0) {
      chooseSheet(state.activeSheetIndex - 1);
    }
  });

  btnNextSheet?.addEventListener('click', () => {
    const sheets = getSheets();
    if (state.activeSheetIndex < sheets.length - 1) {
      chooseSheet(state.activeSheetIndex + 1);
    }
  });

  btnQuickWm?.addEventListener('click', () => {
    state.watermark.enabled = !state.watermark.enabled;
    syncControlStates();
    schedulePreviewRender();
  });

  btnQuickPageNum?.addEventListener('click', () => {
    state.showPageNumbers = !state.showPageNumbers;
    syncControlStates();
    schedulePreviewRender();
  });

  btnQuickZoom?.addEventListener('click', () => {
    state.zoomMode = state.zoomMode === 'fit' ? 'detail' : 'fit';
    syncControlStates();
    schedulePreviewRender();
    centerZoom = state.zoomMode === 'detail';
    if (!centerZoom) sheetViewport.scrollTo(0, 0);
  });

  // Keyboard sheet pagination shortcuts `[` and `]` (guarded against IME & form inputs)
  window.addEventListener('keydown', (e) => {
    if (isImeEvent(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (document.querySelector('dialog[open]')) return;
    const sheets = getSheets();
    if (sheets.length <= 1) return;
    if (e.key === '[' && state.activeSheetIndex > 0) {
      chooseSheet(state.activeSheetIndex - 1);
    } else if (e.key === ']' && state.activeSheetIndex < sheets.length - 1) {
      chooseSheet(state.activeSheetIndex + 1);
    }
  });

  // Export & share buttons
  btnExportPdf?.addEventListener('click', () => exportMultiPagePdf({ preferShare: false }));
  btnSharePdf?.addEventListener('click', () => exportMultiPagePdf({ preferShare: true }));
  btnExportPng?.addEventListener('click', exportActiveSheetPng);

  // Guide modal dialog + Modern Web Guidance closedby fallback & returnValue reset
  installDialogClosedByFallback();
  document.getElementById('btn-open-guide')?.addEventListener('click', () => {
    openDialog(guideDialog);
  });
  guideDialog?.addEventListener('close', () => {
    guideDialog.returnValue = '';
  });

  window.addEventListener('pagehide', (e) => {
    if (renderRafId) {
      cancelAnimationFrame(renderRafId);
      renderRafId = null;
    }
    disarmClearQueue();
    for (const url of activeObjectUrls) URL.revokeObjectURL(url);
    activeObjectUrls.clear();
    if (!e.persisted) {
      for (const { canvas } of previews.values()) canvas.width = canvas.height = 0;
      previews.clear();
      previewCanvas.width = 0;
      previewCanvas.height = 0;
      for (const page of state.pages) {
        if (page.canvas) {
          page.canvas.width = 0;
          page.canvas.height = 0;
        }
      }
      if (lastRemoval?.type === 'single' && lastRemoval.page?.canvas) {
        lastRemoval.page.canvas.width = 0;
        lastRemoval.page.canvas.height = 0;
      } else if (lastRemoval?.type === 'clear') {
        for (const page of lastRemoval.pages) {
          if (page.canvas) {
            page.canvas.width = 0;
            page.canvas.height = 0;
          }
        }
      }
    }
  });

  // Initialize UI & Service Worker
  window.addEventListener('pageshow', event => {
    if (event.persisted) schedulePreviewRender();
  });
  updateStatsReadout();
  updateAllViews();

  bindGlobalDropAndPaste({
    onFiles: (files) => {
      if (draggingPageId !== null || document.querySelector('dialog[open]')) return;
      const imgs = files.filter((f) => f.type?.startsWith('image/'));
      if (imgs.length) importImageFiles(imgs);
      else if (files.length) showToast('请选择图片文件，例如 JPG、PNG 或 WebP');
    },
  });
  consumeLaunchFiles(importImageFiles);
  readImageHandoff('pdf-forge')
    .then(file => file && importImageFiles([file]))
    .catch(() => showToast('接收失败，请重新选择图片'));
  registerServiceWorker();
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPdfForgeApp, { once: true });
  } else {
    initPdfForgeApp();
  }
}
