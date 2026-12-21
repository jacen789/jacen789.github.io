/**
 * PDF FORGE · Main Offline Studio Controller
 * 100% client-side, zero external dependencies, Node-safe exports.
 */

import { buildPdfFromJpegs, PAGE_SIZES } from './pdf-writer.js';
import {
  LAYOUT_MAP,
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
  consumeLaunchFiles,
  createToast,
  downloadBlob as triggerBlobDownload,
  el,
  formatBytes,
  handoffReceive,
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
  inherit: '滤镜: 全局',
  original: '滤镜: 原色',
  'bw-scan': '滤镜: 黑白扫描',
  grayscale: '滤镜: 柔和灰度',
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
async function decodeImageBlobToCanvas(blob, trackedUrls = null) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0);
      if (typeof bitmap.close === 'function') bitmap.close();
      return { canvas, width: canvas.width, height: canvas.height };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    trackedUrls?.add(url);
    const cleanup = () => {
      URL.revokeObjectURL(url);
      trackedUrls?.delete(url);
    };
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        cleanup();
        resolve({ canvas, width: w, height: h });
      } catch (err) {
        cleanup();
        reject(err);
      }
    };
    img.onerror = () => {
      cleanup();
      reject(new Error('无法解码图片文件'));
    };
    img.src = url;
  });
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

  const state = {
    pages: [],
    activeSheetIndex: 0,
    layoutId: stats.lastLayout || 'single-a4',
    pageSizeId: 'a4',
    marginMm: 12,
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
  const queueEmpty = document.getElementById('queue-empty');
  const pageListEl = document.getElementById('page-list');

  const welcomeStage = document.getElementById('welcome-stage');
  const previewWorkspace = document.getElementById('preview-workspace');
  const previewCanvas = document.getElementById('preview-canvas');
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

  const showToast = createToast(toastEl, 3200, 'hidden');

  function updateStatsReadout() {
    if (!localStatsLine) return;
    localStatsLine.textContent = `本机累计导出 ${stats.exportedPdfs} 份 PDF · 共 ${stats.totalPagesExported} 页`;
  }

  function getSheets() {
    return groupPagesIntoSheets(state.pages, state.layoutId);
  }

  function getRenderOptions(previewMaxEdge = null) {
    return {
      layoutId: state.layoutId,
      pageSizeId: state.pageSizeId,
      dpi: state.dpi,
      marginMm: state.marginMm,
      globalFilter: state.globalFilter,
      watermark: state.watermark,
      showPageNumbers: state.showPageNumbers,
      previewMaxEdge,
    };
  }

  function syncAllSliders() {
    rangeMargin.value = String(state.marginMm);
    valMargin.textContent = `${state.marginMm} mm`;
    rangeMargin.setAttribute('aria-valuetext', `${state.marginMm} 毫米`);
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
    wmControlsBody.dataset.disabled = String(!state.watermark.enabled);
    wmControlsBody.inert = !state.watermark.enabled;
    chkWmEnabled.checked = state.watermark.enabled;
    chkPageNumbers.checked = state.showPageNumbers;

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
    queueEmpty.hidden = hasPages;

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
              if (targetSheet !== state.activeSheetIndex) {
                state.activeSheetIndex = targetSheet;
                updateAllViews();
              }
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
              if (fromIdx !== -1 && toIdx !== -1 && fromIdx !== toIdx) movePage(fromIdx, toIdx);
            },
          },
          el(
            'div',
            'page-item-top',
            el('div', 'page-thumb-wrap', el('img', { className: 'page-thumb-img', alt: `${page.name} 缩略图`, src: page.thumbUrl }), el('span', 'page-idx-tag', `#${idx + 1}`)),
            el(
              'div',
              'page-info',
              el('span', { className: 'page-name', title: page.name }, page.name),
              el('span', 'page-meta mono-val', `${rotDims.width}×${rotDims.height}${page.rotation ? ` · ${page.rotation}°` : ''}`),
              el('button', {
                type: 'button',
                className: 'page-filter-btn',
                dataset: { override: String(page.filter !== 'inherit') },
                title: '点击切换此页独立扫描滤镜',
                onClick: (e) => { e.stopPropagation(); cyclePageFilter(page.id); },
              }, FILTER_SHORT_LABELS[page.filter] || FILTER_SHORT_LABELS.inherit),
            ),
          ),
          el(
            'div',
            'page-actions',
            mkBtn('↑', `上移第 ${idx + 1} 张`, idx === 0, () => movePage(idx, idx - 1)),
            mkBtn('↓', `下移第 ${idx + 1} 张`, idx === state.pages.length - 1, () => movePage(idx, idx + 1)),
            mkBtn('↻', `顺时针旋转第 ${idx + 1} 张 90°`, false, () => rotatePage(page.id)),
            mkBtn('⧉', `复制第 ${idx + 1} 张`, false, () => duplicatePage(page.id)),
            mkBtn('✕', `删除第 ${idx + 1} 张`, false, () => removePage(page.id), 'mini-icon-btn--danger'),
          ),
        );
        return li;
      }),
    );
  }

  function renderSheetStrip(sheets) {
    if (sheets.length <= 1) {
      sheetStrip.hidden = true;
      sheetStrip.replaceChildren();
      return;
    }
    sheetStrip.hidden = false;
    const tabs = sheets.map((_, idx) =>
      el('button', {
        type: 'button',
        className: 'sheet-pill',
        role: 'tab',
        'aria-controls': 'sheet-viewport',
        'aria-selected': String(idx === state.activeSheetIndex),
        tabindex: idx === state.activeSheetIndex ? '0' : '-1',
      }, String(idx + 1)),
    );
    sheetStrip.replaceChildren(...tabs);
    bindTablist(tabs, (_, idx) => {
      if (idx !== state.activeSheetIndex) {
        state.activeSheetIndex = idx;
        updateAllViews();
      }
    });
  }

  function schedulePreviewRender() {
    if (renderRafId) cancelAnimationFrame(renderRafId);
    renderRafId = requestAnimationFrame(() => {
      renderRafId = null;
      renderPreviewNow();
    });
  }

  function renderPreviewNow() {
    const sheets = getSheets();
    const hasPages = sheets.length > 0;

    welcomeStage.hidden = hasPages;
    previewWorkspace.hidden = !hasPages;
    btnExportPdf.disabled = !hasPages || isExporting;
    btnExportPng.disabled = !hasPages || isExporting;
    if (btnSharePdf) btnSharePdf.disabled = !hasPages || isExporting;

    const layoutInfo = LAYOUT_MAP[state.layoutId] || LAYOUT_MAP['single-a4'];

    if (!hasPages) {
      telemetryText.textContent = '本机生成 · 文件不上传';
      btnExportPdfLabel.textContent = '导出标准多页 PDF (.pdf)';
      estSizeTag.textContent = '就绪';
      sheetStrip.hidden = true;
      return;
    }

    state.activeSheetIndex = Math.max(0, Math.min(state.activeSheetIndex, sheets.length - 1));
    const activeSheet = sheets[state.activeSheetIndex];

    const spec = renderSheetToCanvas(previewCanvas, activeSheet, getRenderOptions(960));

    // Readouts & pagination
    sheetIndicator.textContent = `成页 ${state.activeSheetIndex + 1} / ${sheets.length}`;
    btnPrevSheet.disabled = state.activeSheetIndex <= 0;
    btnNextSheet.disabled = state.activeSheetIndex >= sheets.length - 1;

    const sizeLabel = spec.pageSizeKey === 'original'
      ? '原图无边距'
      : (PAGE_SIZES[spec.pageSizeKey]?.name || 'A4');
    sheetSpecReadout.textContent =
      `${sizeLabel} · ${spec.pageWidthPt.toFixed(0)}×${spec.pageHeightPt.toFixed(0)} pt · ${state.dpi} DPI`;

    // Rough byte estimate based on DPI, quality & sheet count
    const exportSpec = computeSheetSpec({
      layoutId: state.layoutId,
      pageSizeId: state.pageSizeId,
      dpi: state.dpi,
      marginMm: state.marginMm,
      firstItem: activeSheet.items[0] || null,
      previewMaxEdge: null,
    });
    const megapixels = (exportSpec.widthPx * exportSpec.heightPx) / 1e6;
    const bppFactor = 0.045 + ((state.jpegQuality - 65) / 31) * 0.14;
    const estBytes = Math.round(megapixels * 1e6 * bppFactor * sheets.length * (state.globalFilter === 'bw-scan' ? 0.68 : 1));
    estSizeTag.textContent = `约 ${formatBytes(estBytes, 'adaptive')}`;

    telemetryText.textContent =
      `共 ${sheets.length} 张成页 · ${state.pages.length} 张源图 · ${layoutInfo.shortName} · 100% 本地离线`;
    btnExportPdfLabel.textContent = isExporting
      ? '正在本地封装 PDF...'
      : `导出 ${sheets.length} 页标准 PDF (.pdf)`;

    renderSheetStrip(sheets);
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

  function rotatePage(pageId) {
    const page = state.pages.find((p) => p.id === pageId);
    if (!page) return;
    page.rotation = normalizeRotation(page.rotation + 90);
    page.thumbUrl = generatePageThumbnailUrl(page, state.globalFilter);
    updateAllViews();
  }

  function cyclePageFilter(pageId) {
    const page = state.pages.find((p) => p.id === pageId);
    if (!page) return;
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
      canvas: src.canvas,
      width: src.width,
      height: src.height,
      rotation: src.rotation,
      filter: src.filter,
      thumbUrl: src.thumbUrl,
    };
    state.pages.splice(idx + 1, 0, clone);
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
    showToast('已清空所有页面，可点击「撤销清空」恢复');
  }

  async function importImageFiles(fileList) {
    const files = [...(fileList || [])].filter((f) => f && (!f.type || f.type.startsWith('image/')));
    if (files.length === 0) {
      showToast('未检测到有效图片文件（支持 JPEG / PNG / WebP / AVIF）');
      return;
    }
    disarmClearQueue();

    let added = 0;
    for (const file of files) {
      try {
        const decoded = await decodeImageBlobToCanvas(file, activeObjectUrls);
        const page = {
          id: nextPageSeq++,
          name: file.name || `粘贴图片-${nextPageSeq}.png`,
          canvas: decoded.canvas,
          width: decoded.width,
          height: decoded.height,
          rotation: 0,
          filter: 'inherit',
          thumbUrl: '',
        };
        page.thumbUrl = generatePageThumbnailUrl(page, state.globalFilter);
        state.pages.push(page);
        added += 1;
      } catch {
        // Skip unreadable image gracefully
      }
    }

    if (added > 0) {
      const sheets = getSheets();
      state.activeSheetIndex = Math.max(0, sheets.length - 1);
      updateAllViews();
      showToast(`已离线导入 ${added} 张图片`);
    } else {
      showToast('图片解码失败，请确认文件未损坏');
    }
  }

  function loadDemoDocuments() {
    disarmClearQueue();
    const demos = createDemoDocumentCanvases();
    lastRemoval = null;
    state.pages = demos.map((d) => {
      const page = {
        id: nextPageSeq++,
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
    updateAllViews();
    showToast('已载入 3 页示例文档，可切换「证件正反合一」或「黑白扫描增强」体验');
  }

  async function buildPdfExportBundle(sheets) {
    const exportCanvas = document.createElement('canvas');
    try {
      const pdfPages = [];
      const quality01 = state.jpegQuality / 100;

      for (let i = 0; i < sheets.length; i += 1) {
        btnExportPdfLabel.textContent = `本地渲染第 ${i + 1} / ${sheets.length} 页...`;
        // Yield briefly so UI stays responsive during multi-page encoding
        await new Promise((r) => setTimeout(r, 0));

        const spec = renderSheetToCanvas(exportCanvas, sheets[i], getRenderOptions(null));
        const jpegBytes = await canvasToJpegBytes(exportCanvas, quality01);
        pdfPages.push({
          jpegBytes,
          width: spec.widthPx,
          height: spec.heightPx,
          pageSize: { widthPt: spec.pageWidthPt, heightPt: spec.pageHeightPt },
          marginPt: 0,
        });
      }

      const filename = buildOutputFilename(state.filename, 'pdf');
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
    const sheets = getSheets();
    if (sheets.length === 0 || isExporting) return;

    isExporting = true;
    btnExportPdf.disabled = true;
    btnExportPng.disabled = true;
    if (btnSharePdf) btnSharePdf.disabled = true;
    btnExportPdfLabel.textContent = '正在本地封装 PDF...';

    try {
      const { blob, pdfBytes, filename } = await buildPdfExportBundle(sheets);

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
      renderPreviewNow();
    }
  }

  async function exportActiveSheetPng() {
    const sheets = getSheets();
    if (sheets.length === 0 || isExporting) return;

    isExporting = true;
    btnExportPdf.disabled = true;
    btnExportPng.disabled = true;
    if (btnSharePdf) btnSharePdf.disabled = true;

    const exportCanvas = document.createElement('canvas');
    try {
      const activeSheet = sheets[state.activeSheetIndex] || sheets[0];
      renderSheetToCanvas(exportCanvas, activeSheet, getRenderOptions(null));
      const pngBlob = await canvasToPngBlob(exportCanvas);
      const filename = buildOutputFilename(state.filename, 'png', state.activeSheetIndex + 1);
      triggerBlobDownload(pngBlob, filename);
      showToast(`已导出当前成页 PNG（${formatBytes(pngBlob.size, 'adaptive')}）`);
    } catch (err) {
      showToast(`导出 PNG 失败：${err?.message || '未知错误'}`);
    } finally {
      exportCanvas.width = 0;
      exportCanvas.height = 0;
      isExporting = false;
      renderPreviewNow();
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

  document.getElementById('btn-header-demo')?.addEventListener('click', loadDemoDocuments);
  document.getElementById('btn-welcome-demo')?.addEventListener('click', loadDemoDocuments);
  document.getElementById('btn-queue-demo')?.addEventListener('click', loadDemoDocuments);

  btnQueueUndo.addEventListener('click', () => {
    if (!lastRemoval) return;
    disarmClearQueue();
    if (lastRemoval.type === 'clear') {
      state.pages = lastRemoval.pages.slice();
      for (const page of state.pages) {
        page.thumbUrl = generatePageThumbnailUrl(page, state.globalFilter);
      }
      state.activeSheetIndex = lastRemoval.activeSheetIndex || 0;
      const restoredCount = state.pages.length;
      lastRemoval = null;
      updateAllViews();
      showToast(`已恢复全部 ${restoredCount} 张源图`);
      return;
    }
    const { page, idx } = lastRemoval;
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
      state.layoutId = nextLayout;
      state.activeSheetIndex = 0;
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
    state.marginMm = Number(rangeMargin.value);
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
      state.activeSheetIndex -= 1;
      updateAllViews();
    }
  });

  btnNextSheet?.addEventListener('click', () => {
    const sheets = getSheets();
    if (state.activeSheetIndex < sheets.length - 1) {
      state.activeSheetIndex += 1;
      updateAllViews();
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
  });

  // Keyboard sheet pagination shortcuts `[` and `]` (guarded against IME & form inputs)
  window.addEventListener('keydown', (e) => {
    if (isImeEvent(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (guideDialog?.open) return;
    const sheets = getSheets();
    if (sheets.length <= 1) return;
    if (e.key === '[' && state.activeSheetIndex > 0) {
      state.activeSheetIndex -= 1;
      updateAllViews();
    } else if (e.key === ']' && state.activeSheetIndex < sheets.length - 1) {
      state.activeSheetIndex += 1;
      updateAllViews();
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
  updateStatsReadout();
  updateAllViews();

  bindGlobalDropAndPaste({
    onFiles: (files) => {
      if (draggingPageId !== null) return;
      const imgs = files.filter((f) => f.type?.startsWith('image/'));
      if (imgs.length) importImageFiles(imgs);
    },
  });
  consumeLaunchFiles(importImageFiles);
  const incomingHandoff = handoffReceive('pdf-forge');
  if (incomingHandoff?.dataUrl) {
    fetch(incomingHandoff.dataUrl)
      .then((res) => res.blob())
      .then((blob) => {
        const file = new File([blob], incomingHandoff.name || 'handoff.png', { type: blob.type || 'image/png' });
        importImageFiles([file]);
        showToast('已接收跨工具图像，可直接排版导出 PDF');
      })
      .catch(() => {});
  }
  registerServiceWorker();
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPdfForgeApp, { once: true });
  } else {
    initPdfForgeApp();
  }
}
