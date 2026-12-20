// CHROMA LAB · Main Interactive Studio Controller
// Zero dependencies, 100% offline local processing, Node-safe exports.

import {
  clamp01,
  hexToRgb,
  rgbToHex,
  formatColorSpaces,
  extractPaletteOklab,
  buildContrastMatrix,
  contrastRatio,
  classifyContrast,
  suggestReadableText,
  CVD_MODES,
  simulateCvdRgb,
  applyCvdToImageData,
  formatPaletteCss,
  formatPaletteJson,
  formatPaletteGpl,
} from './color-science.js';

import {
  DEFAULT_GRADE,
  GRADE_CONTROLS,
  LUT_PRESETS,
  getPresetById,
  formatControlValue,
  buildCubeLut,
  serializeCubeLut,
  parseCubeLut,
  applyLutToImageData,
  computeLutStats,
} from './lut.js';

import {
  STUDIO_SAMPLES,
  CARD_LAYOUTS,
  renderStudioSample,
  renderLutLattice,
  computeCardDimensions,
  renderFilmPaletteCard,
} from './card-render.js';

export const STORAGE_KEY = 'chroma_lab_v1';

export function createDefaultStorage() {
  return {
    exportsCount: 0,
    savedLutsCount: 0,
    lastPreset: 'teal-orange',
  };
}

export function loadStorageState(storage) {
  const defaults = createDefaultStorage();
  if (!storage || typeof storage.getItem !== 'function') return defaults;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    const presetValid = LUT_PRESETS.some((p) => p.id === parsed.lastPreset);
    return {
      exportsCount: Number.isFinite(parsed.exportsCount) && parsed.exportsCount >= 0 ? Math.floor(parsed.exportsCount) : 0,
      savedLutsCount: Number.isFinite(parsed.savedLutsCount) && parsed.savedLutsCount >= 0 ? Math.floor(parsed.savedLutsCount) : 0,
      lastPreset: presetValid ? parsed.lastPreset : defaults.lastPreset,
    };
  } catch {
    return defaults;
  }
}

export function saveStorageState(state, storage) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    const payload = {
      exportsCount: Math.max(0, Math.floor(Number(state.exportsCount) || 0)),
      savedLutsCount: Math.max(0, Math.floor(Number(state.savedLutsCount) || 0)),
      lastPreset: String(state.lastPreset || 'teal-orange'),
    };
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function buildDownloadFilename(base, suffix, ext) {
  const clean = (str) =>
    String(str || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 42);
  const parts = ['chroma-lab', clean(base), clean(suffix)].filter(Boolean);
  return `${parts.join('-')}.${ext}`;
}

export function blendLutWithIdentity(lut, intensity) {
  const mix = clamp01(intensity);
  if (mix >= 0.999) return lut;
  const { size, data, domainMin, domainMax, title } = lut;
  const out = new Float32Array(data.length);
  const denom = Math.max(1, size - 1);
  let ptr = 0;
  for (let b = 0; b < size; b++) {
    const bn = b / denom;
    for (let g = 0; g < size; g++) {
      const gn = g / denom;
      for (let r = 0; r < size; r++) {
        const rn = r / denom;
        out[ptr] = (1 - mix) * rn + mix * data[ptr];
        out[ptr + 1] = (1 - mix) * gn + mix * data[ptr + 1];
        out[ptr + 2] = (1 - mix) * bn + mix * data[ptr + 2];
        ptr += 3;
      }
    }
  }
  return { title, size, domainMin: [...domainMin], domainMax: [...domainMax], data: out };
}

// ==================== Browser Studio Runtime ====================

function initBrowserStudio() {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const makeSvgIcon = (paths, viewBox = '0 0 24 24') => {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('aria-hidden', 'true');
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    return svg;
  };

  // DOM Elements
  const stageViewport = document.getElementById('stage-viewport');
  const photoCanvas = document.getElementById('photo-canvas');
  const photoCtx = photoCanvas.getContext('2d');
  const splitDivider = document.getElementById('split-divider');
  const badgeBefore = document.getElementById('badge-before');
  const stageLutBadge = document.getElementById('stage-lut-badge');
  const stageCvdBadge = document.getElementById('stage-cvd-badge');
  const stageDropOverlay = document.getElementById('stage-drop-overlay');
  const stagePhotoMeta = document.getElementById('stage-photo-meta');
  const activeLutMeta = document.getElementById('active-lut-meta');

  const intensitySlider = document.getElementById('lut-intensity-slider');
  const intensityOutput = document.getElementById('lut-intensity-value');
  const btnToggleSplit = document.getElementById('btn-toggle-split');
  const btnClearImportedLut = document.getElementById('btn-clear-imported-lut');
  const btnUploadPhoto = document.getElementById('btn-upload-photo');
  const btnImportCube = document.getElementById('btn-import-cube');
  const btnImportCubePanel = document.getElementById('btn-import-cube-panel');
  const photoFileInput = document.getElementById('photo-file-input');
  const cubeFileInput = document.getElementById('cube-file-input');

  const paletteRibbon = document.getElementById('palette-ribbon');
  const paletteGrid = document.getElementById('palette-grid');
  const btnReextract = document.getElementById('btn-reextract');
  const btnCopyCss = document.getElementById('btn-copy-css');

  const presetGrid = document.getElementById('preset-grid');
  const presetActiveLabel = document.getElementById('preset-active-label');
  const importedLutBanner = document.getElementById('imported-lut-banner');
  const importedLutTitle = document.getElementById('imported-lut-title');
  const importedLutGrid = document.getElementById('imported-lut-grid');
  const gradeSlidersContainer = document.getElementById('grade-sliders-container');
  const btnResetGrade = document.getElementById('btn-reset-grade');
  const btnExportCube = document.getElementById('btn-export-cube');

  const latticeCanvas = document.getElementById('lattice-canvas');
  const latticeCtx = latticeCanvas.getContext('2d');
  const btnResetLattice = document.getElementById('btn-reset-lattice');
  const latticeStatGrid = document.getElementById('lattice-stat-grid');
  const latticeStatShift = document.getElementById('lattice-stat-shift');
  const latticeStatBlack = document.getElementById('lattice-stat-black');

  const cardPreviewCanvas = document.getElementById('card-preview-canvas');
  const cardPreviewCtx = cardPreviewCanvas.getContext('2d');
  const cardDimsBadge = document.getElementById('card-dims-badge');
  const cardLayoutGrid = document.getElementById('card-layout-grid');
  const cardTitleInput = document.getElementById('card-title-input');
  const cardSubtitleInput = document.getElementById('card-subtitle-input');
  const btnSyncSampleTitle = document.getElementById('btn-sync-sample-title');
  const btnExportCardPng = document.getElementById('btn-export-card-png');

  const cvdModeGrid = document.getElementById('cvd-mode-grid');
  const cvdDesc = document.getElementById('cvd-desc');
  const cvdPaletteCompare = document.getElementById('cvd-palette-compare');
  const wcagSummary = document.getElementById('wcag-summary');
  const wcagMatrixTable = document.getElementById('wcag-matrix-table');
  const wcagBestPairs = document.getElementById('wcag-best-pairs');

  const exportDialog = document.getElementById('export-dialog');
  const helpDialog = document.getElementById('help-dialog');
  const exportCodePreview = document.getElementById('export-code-preview');
  const btnDialogCopyCode = document.getElementById('btn-dialog-copy-code');
  const btnDialogDownloadCode = document.getElementById('btn-dialog-download-code');
  const btnDialogExportCube = document.getElementById('btn-dialog-export-cube');
  const btnDialogExportPng = document.getElementById('btn-dialog-export-png');
  const storageStatsLine = document.getElementById('storage-stats-line');
  const toastEl = document.getElementById('toast');

  // Offscreen working canvases for 60fps compositing
  const originalCanvas = document.createElement('canvas');
  const originalCtx = originalCanvas.getContext('2d', { willReadFrequently: true });
  const originalCvdCanvas = document.createElement('canvas');
  const originalCvdCtx = originalCvdCanvas.getContext('2d');
  const gradedCanvas = document.createElement('canvas');
  const gradedCtx = gradedCanvas.getContext('2d', { willReadFrequently: true });
  const gradedCleanCanvas = document.createElement('canvas');
  const gradedCleanCtx = gradedCleanCanvas.getContext('2d');

  // Application State
  const persisted = loadStorageState(window.localStorage);
  const initialPreset = getPresetById(persisted.lastPreset);

  const state = {
    storage: persisted,
    sampleId: 'golden-coast',
    sourceImage: null, // HTMLImageElement if local photo loaded, null if procedural sample
    sourceName: STUDIO_SAMPLES[0].name,
    naturalWidth: 960,
    naturalHeight: 600,
    previewWidth: 960,
    previewHeight: 600,
    originalImageData: null,

    presetId: initialPreset.id,
    grade: { ...initialPreset.params },
    importedLut: null, // parsed .cube 3D LUT object if loaded
    previewLut: null,  // 17^3 fast LUT or importedLut
    intensity: 100,

    splitEnabled: true,
    splitRatio: 0.5,
    cvdMode: 'normal',

    swatches: [],
    activeTab: 'lut',
    cardLayout: 'gallery-strip',
    cardTitle: STUDIO_SAMPLES[0].defaultTitle,
    cardSubtitle: STUDIO_SAMPLES[0].subtitle,

    exportFormat: 'css',
    latticeYaw: 0.62,
    latticePitch: 0.42,
  };

  let toastTimer = null;
  let paletteTimer = null;
  const sliderRefs = new Map();

  // ==================== Helpers ====================

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2600);
  }

  function persistStats() {
    state.storage.lastPreset = state.presetId;
    saveStorageState(state.storage, window.localStorage);
    updateStorageStatsText();
  }

  function updateStorageStatsText() {
    storageStatsLine.textContent =
      `本机离线档案：已导出色板/色卡 ${state.storage.exportsCount} 次 · 已生成 .cube LUT ${state.storage.savedLutsCount} 次`;
  }

  function syncRangeVisual(input, valuetext) {
    input.style.setProperty('--attr-min', input.min === '' ? '0' : input.min);
    input.style.setProperty('--attr-max', input.max === '' ? '100' : input.max);
    input.style.setProperty('--control-value', input.value);
    if (valuetext) {
      input.setAttribute('aria-valuetext', valuetext);
    }
  }

  async function copyTextToClipboard(text, label) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast(`已复制 ${label}`);
    } catch {
      showToast(`复制失败，请手动选中复制 ${label}`);
    }
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function getActiveLutDisplayName() {
    if (state.importedLut) {
      return state.importedLut.title || 'External .cube';
    }
    const preset = LUT_PRESETS.find((p) => p.id === state.presetId);
    return preset ? preset.name : '自定义调色';
  }

  // ==================== Photo & Grading Pipeline ====================

  function loadStudioSample(sampleId) {
    const meta = STUDIO_SAMPLES.find((s) => s.id === sampleId) || STUDIO_SAMPLES[0];
    state.sampleId = meta.id;
    state.sourceImage = null;
    state.sourceName = meta.name;
    state.naturalWidth = 960;
    state.naturalHeight = 600;
    state.previewWidth = 960;
    state.previewHeight = 600;
    state.cardTitle = meta.defaultTitle;
    state.cardSubtitle = meta.subtitle;
    cardTitleInput.value = state.cardTitle;
    cardSubtitleInput.value = state.cardSubtitle;

    // Update sample button pressed states
    document.querySelectorAll('.sample-pill[data-sample]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.sample === meta.id));
    });

    originalCanvas.width = state.previewWidth;
    originalCanvas.height = state.previewHeight;
    renderStudioSample(originalCtx, state.previewWidth, state.previewHeight, meta.id);
    commitOriginalBuffer();
  }

  function loadLocalPhotoFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('请选择有效的图片文件（JPEG / PNG / WebP / AVIF）');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        state.sourceImage = img;
        const cleanName = (file.name || 'LOCAL PHOTO').replace(/\.[^.]+$/, '');
        state.sourceName = cleanName;
        state.naturalWidth = img.naturalWidth || img.width;
        state.naturalHeight = img.naturalHeight || img.height;

        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(state.naturalWidth, state.naturalHeight));
        state.previewWidth = Math.max(64, Math.round(state.naturalWidth * scale));
        state.previewHeight = Math.max(64, Math.round(state.naturalHeight * scale));

        state.cardTitle = cleanName.toUpperCase().slice(0, 40) || 'LOCAL PHOTOGRAPH';
        state.cardSubtitle = `${state.naturalWidth}×${state.naturalHeight} · OKLab 6-Color · 33³ LUT`;
        cardTitleInput.value = state.cardTitle;
        cardSubtitleInput.value = state.cardSubtitle;

        document.querySelectorAll('.sample-pill[data-sample]').forEach((btn) => {
          btn.setAttribute('aria-pressed', 'false');
        });

        originalCanvas.width = state.previewWidth;
        originalCanvas.height = state.previewHeight;
        originalCtx.clearRect(0, 0, state.previewWidth, state.previewHeight);
        originalCtx.drawImage(img, 0, 0, state.previewWidth, state.previewHeight);
        commitOriginalBuffer();
        showToast(`已载入本地照片：${file.name || '剪贴板图片'} (${state.naturalWidth}×${state.naturalHeight})`);
      };
      img.onerror = () => showToast('无法解码该图片格式，请尝试 JPEG / PNG / WebP');
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function commitOriginalBuffer() {
    const w = state.previewWidth;
    const h = state.previewHeight;
    photoCanvas.width = w;
    photoCanvas.height = h;
    originalCvdCanvas.width = w;
    originalCvdCanvas.height = h;
    gradedCanvas.width = w;
    gradedCanvas.height = h;
    gradedCleanCanvas.width = w;
    gradedCleanCanvas.height = h;

    state.originalImageData = originalCtx.getImageData(0, 0, w, h);
    stagePhotoMeta.textContent = `${state.sourceName} · ${state.naturalWidth}×${state.naturalHeight} · 拖放或 Ctrl+V 导入`;
    rebuildActiveLutAndRender(true);
  }

  function rebuildActiveLutAndRender(immediatePalette = false) {
    if (state.importedLut) {
      state.previewLut = state.importedLut;
    } else {
      state.previewLut = buildCubeLut(state.grade, 17, getActiveLutDisplayName());
    }

    renderGradedPixels();
    compositeStageCanvas();
    renderLatticePreview();
    updateStageTelemetry();

    if (immediatePalette) {
      if (paletteTimer) clearTimeout(paletteTimer);
      reextractPalette();
    } else {
      if (paletteTimer) clearTimeout(paletteTimer);
      paletteTimer = setTimeout(() => {
        reextractPalette();
      }, 110);
    }
  }

  function renderGradedPixels() {
    if (!state.originalImageData) return;
    const w = state.previewWidth;
    const h = state.previewHeight;
    const src = state.originalImageData.data;
    const mix = state.intensity / 100;

    // 1. Clean graded buffer (without CVD) for OKLab extraction & Film Card preview
    const cleanImg = gradedCleanCtx.createImageData(w, h);
    applyLutToImageData(src, cleanImg.data, state.previewLut, mix, 'normal');
    gradedCleanCtx.putImageData(cleanImg, 0, 0);

    // 2. Display graded buffer (with optional CVD vision simulation)
    if (state.cvdMode === 'normal') {
      gradedCtx.putImageData(cleanImg, 0, 0);
      originalCvdCtx.putImageData(state.originalImageData, 0, 0);
    } else {
      const simGraded = gradedCtx.createImageData(w, h);
      applyCvdToImageData(cleanImg.data, simGraded.data, state.cvdMode);
      gradedCtx.putImageData(simGraded, 0, 0);

      const simOrig = originalCvdCtx.createImageData(w, h);
      applyCvdToImageData(src, simOrig.data, state.cvdMode);
      originalCvdCtx.putImageData(simOrig, 0, 0);
    }
  }

  function compositeStageCanvas() {
    const w = photoCanvas.width;
    const h = photoCanvas.height;
    photoCtx.clearRect(0, 0, w, h);

    if (!state.splitEnabled) {
      photoCtx.drawImage(gradedCanvas, 0, 0);
      splitDivider.hidden = true;
      badgeBefore.hidden = true;
      return;
    }

    splitDivider.hidden = false;
    badgeBefore.hidden = false;
    const splitX = Math.round(w * state.splitRatio);

    // Left: Original (with active CVD mode if any)
    photoCtx.save();
    photoCtx.beginPath();
    photoCtx.rect(0, 0, splitX, h);
    photoCtx.clip();
    photoCtx.drawImage(originalCvdCanvas, 0, 0);
    photoCtx.restore();

    // Right: Graded
    photoCtx.save();
    photoCtx.beginPath();
    photoCtx.rect(splitX, 0, w - splitX, h);
    photoCtx.clip();
    photoCtx.drawImage(gradedCanvas, 0, 0);
    photoCtx.restore();

    const pct = Math.round(state.splitRatio * 100);
    splitDivider.style.setProperty('--split-pct', `${pct}%`);
    splitDivider.setAttribute('aria-valuenow', String(pct));
    splitDivider.setAttribute('aria-valuetext', `原片与调色分割位置 ${pct}%`);
  }

  function updateStageTelemetry() {
    const lutName = getActiveLutDisplayName();
    stageLutBadge.textContent = `${lutName} · ${state.intensity}%`;

    const cvdInfo = CVD_MODES.find((m) => m.id === state.cvdMode);
    if (cvdInfo && cvdInfo.id !== 'normal') {
      stageCvdBadge.hidden = false;
      stageCvdBadge.textContent = `色觉模拟：${cvdInfo.name}`;
    } else {
      stageCvdBadge.hidden = true;
    }

    if (state.importedLut) {
      const sz = state.importedLut.size;
      activeLutMeta.textContent = `外部 .cube · ${sz}×${sz}×${sz} 四面体插值`;
      btnClearImportedLut.hidden = false;
      importedLutBanner.hidden = false;
      importedLutTitle.textContent = state.importedLut.title;
      importedLutGrid.textContent = `${sz}×${sz}×${sz}`;
      presetActiveLabel.textContent = '外部 .cube';
    } else {
      activeLutMeta.textContent = '四面体插值 · 17³ 实时 / 33³ 导出';
      btnClearImportedLut.hidden = true;
      importedLutBanner.hidden = true;
      presetActiveLabel.textContent = lutName;
    }
  }

  function renderLatticePreview() {
    if (!state.previewLut) return;
    renderLutLattice(latticeCtx, latticeCanvas.width, latticeCanvas.height, state.previewLut, {
      yaw: state.latticeYaw,
      pitch: state.latticePitch,
      intensity: state.intensity / 100,
      grid: 5,
    });
    const stats = computeLutStats(blendLutWithIdentity(state.previewLut, state.intensity / 100));
    latticeStatGrid.textContent = state.importedLut ? `外部 ${stats.size}³` : '导出 33³ (35,937点)';
    latticeStatShift.textContent = `色域偏移 ${stats.meanShift}%`;
    latticeStatBlack.textContent = `黑场 ${stats.blackLift}%`;
  }

  // ==================== OKLab Palette Extraction & Rendering ====================

  function reextractPalette() {
    if (!state.originalImageData) return;
    const w = gradedCleanCanvas.width;
    const h = gradedCleanCanvas.height;
    const imgData = gradedCleanCtx.getImageData(0, 0, w, h);
    state.swatches = extractPaletteOklab(imgData.data, w, h, {
      count: 6,
      maxSamples: 3600,
      maxIterations: 22,
      lockedSwatches: state.swatches,
    });
    renderPaletteUi();
    renderA11yPanel();
    renderCardPreview();
    if (exportDialog.open) refreshExportCodePreview();
  }

  function renderPaletteUi() {
    // 1. Proportional spectrum ribbon
    const ribbonNodes = state.swatches.map((s) => {
      const seg = document.createElement('span');
      seg.className = 'palette-ribbon-seg';
      seg.style.width = `${Math.max(2, s.share)}%`;
      seg.style.backgroundColor = s.hex;
      seg.title = `${s.name} ${s.hex.toUpperCase()} (${s.share}%)`;
      return seg;
    });
    paletteRibbon.replaceChildren(...ribbonNodes);
    const colors = document.getElementById('proof-colors');
    colors.replaceChildren(...state.swatches.map(({ hex, name }) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.style.background = hex;
      chip.style.color = contrastRatio(hex, '#fff') > contrastRatio(hex, '#000') ? '#fff' : '#101010';
      chip.textContent = hex.toUpperCase();
      chip.setAttribute('aria-label', '复制' + name + ' ' + chip.textContent);
      chip.onclick = () => copyTextToClipboard(chip.textContent, chip.textContent);
      return chip;
    }));

    // 2. 6 Swatch cards (zero innerHTML = "")
    const cards = state.swatches.map((s, idx) => {
      const card = document.createElement('article');
      card.className = `swatch-card${s.locked ? ' is-locked' : ''}`;
      card.setAttribute('role', 'listitem');

      const surfaceWrap = document.createElement('div');
      surfaceWrap.style.position = 'relative';

      const chipBtn = document.createElement('button');
      chipBtn.type = 'button';
      chipBtn.className = 'swatch-chip-surface';
      chipBtn.style.setProperty('--swatch-bg', s.hex);
      chipBtn.style.width = '100%';
      chipBtn.setAttribute('aria-label', `复制 ${s.name} ${s.hex.toUpperCase()}，占比 ${s.share}%`);
      chipBtn.addEventListener('click', () => copyTextToClipboard(s.hex.toUpperCase(), s.hex.toUpperCase()));

      const topRow = document.createElement('div');
      topRow.className = 'swatch-chip-top';
      const shareSpan = document.createElement('span');
      shareSpan.className = 'swatch-share';
      shareSpan.textContent = `${s.share.toFixed(1)}%`;
      topRow.appendChild(shareSpan);

      const botCol = document.createElement('div');
      botCol.className = 'swatch-chip-bottom';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'swatch-name';
      nameSpan.textContent = s.name;
      const hintSpan = document.createElement('span');
      hintSpan.className = 'swatch-copy-hint';
      hintSpan.textContent = '点击复制';
      botCol.append(nameSpan, hintSpan);

      chipBtn.append(topRow, botCol);

      // Lock button overlay
      const ctrlBar = document.createElement('div');
      ctrlBar.className = 'swatch-controls-bar';
      const lockBtn = document.createElement('button');
      lockBtn.type = 'button';
      lockBtn.className = 'swatch-lock-btn';
      lockBtn.setAttribute('aria-pressed', String(s.locked));
      lockBtn.setAttribute('aria-label', s.locked ? `解锁第 ${idx + 1} 号色块` : `锁定第 ${idx + 1} 号色块`);
      lockBtn.title = s.locked ? '已锁定（点击解锁）' : '锁定该色块';
      lockBtn.appendChild(
        makeSvgIcon(
          s.locked
            ? ['M7 11V7a5 5 0 0 1 10 0v4', 'M5 11h14v10H5z']
            : ['M7 11V7a5 5 0 0 1 9.5-2', 'M5 11h14v10H5z'],
        ),
      );
      lockBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.swatches[idx].locked = !state.swatches[idx].locked;
        renderPaletteUi();
        showToast(state.swatches[idx].locked ? `已锁定色块 ${s.hex.toUpperCase()}` : `已解锁第 ${idx + 1} 号色块`);
      });
      ctrlBar.appendChild(lockBtn);
      surfaceWrap.append(chipBtn, ctrlBar);

      // Metadata block (HEX + tweak picker, OKLCH, RGB, HSL)
      const meta = document.createElement('div');
      meta.className = 'swatch-meta';

      const hexRow = document.createElement('div');
      hexRow.className = 'swatch-hex-row';

      const hexBtn = document.createElement('button');
      hexBtn.type = 'button';
      hexBtn.className = 'swatch-code-btn swatch-hex-btn';
      hexBtn.textContent = s.hex.toUpperCase();
      hexBtn.title = '点击复制 HEX';
      hexBtn.addEventListener('click', () => copyTextToClipboard(s.hex.toUpperCase(), s.hex.toUpperCase()));

      const tweakWrap = document.createElement('label');
      tweakWrap.className = 'swatch-tweak-wrap';
      tweakWrap.title = '微调该色块颜色（自动锁定）';
      const tweakInput = document.createElement('input');
      tweakInput.type = 'color';
      tweakInput.className = 'swatch-tweak-input';
      tweakInput.value = s.hex;
      tweakInput.setAttribute('aria-label', `微调第 ${idx + 1} 号色块 ${s.hex}`);
      tweakInput.addEventListener('input', () => {
        const rgb = hexToRgb(tweakInput.value);
        if (!rgb) return;
        const formatted = formatColorSpaces(rgb.r, rgb.g, rgb.b);
        state.swatches[idx] = {
          ...state.swatches[idx],
          ...formatted,
          locked: true,
        };
        renderPaletteUi();
        renderA11yPanel();
        renderCardPreview();
        if (exportDialog.open) refreshExportCodePreview();
      });
      tweakWrap.appendChild(tweakInput);
      hexRow.append(hexBtn, tweakWrap);

      const oklchBtn = document.createElement('button');
      oklchBtn.type = 'button';
      oklchBtn.className = 'swatch-code-btn swatch-sub-code';
      oklchBtn.textContent = `L${(s.oklch.L * 100).toFixed(0)} C${s.oklch.C.toFixed(2)} H${Math.round(s.oklch.h)}°`;
      oklchBtn.title = `复制 ${s.oklchText}`;
      oklchBtn.addEventListener('click', () => copyTextToClipboard(s.oklchText, s.oklchText));

      const rgbBtn = document.createElement('button');
      rgbBtn.type = 'button';
      rgbBtn.className = 'swatch-code-btn swatch-sub-code';
      rgbBtn.textContent = `${s.r},${s.g},${s.b} · H${s.hsl.h}°`;
      rgbBtn.title = `复制 ${s.rgbText} / ${s.hslText}`;
      rgbBtn.addEventListener('click', () => copyTextToClipboard(`${s.rgbText} | ${s.hslText}`, 'RGB & HSL'));

      meta.append(hexRow, oklchBtn, rgbBtn);
      card.append(surfaceWrap, meta);
      return card;
    });

    paletteGrid.replaceChildren(...cards);
  }

  // ==================== Presets & Sliders UI ====================

  function renderPresetsUi() {
    const buttons = LUT_PRESETS.map((preset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn';
      btn.dataset.preset = preset.id;
      btn.setAttribute('aria-pressed', String(!state.importedLut && state.presetId === preset.id));

      const top = document.createElement('div');
      top.className = 'preset-top';
      const name = document.createElement('span');
      name.className = 'preset-name';
      name.textContent = preset.name;
      const badge = document.createElement('span');
      badge.className = 'preset-badge';
      badge.textContent = preset.badge;
      top.append(name, badge);

      const bar = document.createElement('div');
      bar.className = 'preset-swatch-bar';
      for (const hex of preset.swatches) {
        const dot = document.createElement('span');
        dot.className = 'preset-swatch-dot';
        dot.style.backgroundColor = hex;
        bar.appendChild(dot);
      }

      btn.append(top, bar);
      btn.addEventListener('click', () => applyPreset(preset.id));
      return btn;
    });
    presetGrid.replaceChildren(...buttons);
  }

  function applyPreset(presetId) {
    const preset = getPresetById(presetId);
    state.importedLut = null;
    state.presetId = preset.id;
    state.grade = { ...preset.params };
    syncAllGradeSliders();
    renderPresetsUi();
    persistStats();
    rebuildActiveLutAndRender(true);
    showToast(`已切换调色预设：${preset.name}`);
  }

  function renderGradeSlidersUi() {
    sliderRefs.clear();
    const items = GRADE_CONTROLS.map((ctrl) => {
      const wrap = document.createElement('div');
      wrap.className = 'slider-item';

      const head = document.createElement('div');
      head.className = 'slider-head';

      const label = document.createElement('label');
      label.className = 'field-label';
      label.htmlFor = `grade-${ctrl.key}`;
      label.textContent = ctrl.label;

      const output = document.createElement('output');
      output.className = 'mono-val value-pill';
      output.setAttribute('for', `grade-${ctrl.key}`);
      output.title = '双击归零该项参数';
      output.addEventListener('dblclick', () => {
        state.importedLut = null;
        state.presetId = 'custom';
        state.grade[ctrl.key] = 0;
        syncSingleGradeSlider(ctrl);
        renderPresetsUi();
        rebuildActiveLutAndRender(true);
        showToast(`已重置${ctrl.label}`);
      });

      head.append(label, output);

      const input = document.createElement('input');
      input.type = 'range';
      input.id = `grade-${ctrl.key}`;
      input.className = 'chroma-slider';
      input.min = String(ctrl.min);
      input.max = String(ctrl.max);
      input.step = String(ctrl.step);

      input.addEventListener('input', () => {
        state.importedLut = null;
        state.presetId = 'custom';
        state.grade[ctrl.key] = Number(input.value);
        const formatted = formatControlValue(ctrl, state.grade[ctrl.key]);
        output.textContent = formatted;
        syncRangeVisual(input, `${ctrl.label} ${formatted}`);
        renderPresetsUi();
        rebuildActiveLutAndRender(false);
      });

      sliderRefs.set(ctrl.key, { ctrl, input, output });
      wrap.append(head, input);
      return wrap;
    });

    gradeSlidersContainer.replaceChildren(...items);
    syncAllGradeSliders();
  }

  function syncSingleGradeSlider(ctrl) {
    const ref = sliderRefs.get(ctrl.key);
    if (!ref) return;
    const val = state.grade[ctrl.key];
    ref.input.value = String(val);
    const formatted = formatControlValue(ctrl, val);
    ref.output.textContent = formatted;
    syncRangeVisual(ref.input, `${ctrl.label} ${formatted}`);
  }

  function syncAllGradeSliders() {
    for (const ctrl of GRADE_CONTROLS) {
      syncSingleGradeSlider(ctrl);
    }
  }

  // ==================== Museum Film Palette Card UI ====================

  function renderCardLayoutsUi() {
    const buttons = CARD_LAYOUTS.map((layout) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'layout-btn';
      btn.dataset.layout = layout.id;
      btn.setAttribute('aria-pressed', String(state.cardLayout === layout.id));

      const name = document.createElement('span');
      name.className = 'layout-name';
      name.textContent = layout.name;
      const desc = document.createElement('span');
      desc.className = 'layout-desc';
      desc.textContent = layout.desc;

      btn.append(name, desc);
      btn.addEventListener('click', () => {
        state.cardLayout = layout.id;
        renderCardLayoutsUi();
        renderCardPreview();
      });
      return btn;
    });
    cardLayoutGrid.replaceChildren(...buttons);
  }

  function renderCardPreview() {
    if (!state.swatches.length) return;
    const exportDims = computeCardDimensions(state.cardLayout, state.naturalWidth, state.naturalHeight, 1600);
    cardDimsBadge.textContent = `${exportDims.width}×${exportDims.height} PNG`;

    const previewDims = computeCardDimensions(state.cardLayout, state.naturalWidth, state.naturalHeight, 640);
    cardPreviewCanvas.width = previewDims.width;
    cardPreviewCanvas.height = previewDims.height;

    renderFilmPaletteCard(cardPreviewCtx, gradedCleanCanvas, state.swatches, {
      layoutId: state.cardLayout,
      title: state.cardTitle,
      subtitle: state.cardSubtitle,
      lutLabel: getActiveLutDisplayName(),
      width: previewDims.width,
      height: previewDims.height,
    });
  }

  function exportHighResFilmCard() {
    if (!state.swatches.length) return;
    const exportWidth = 1600;
    const dims = computeCardDimensions(state.cardLayout, state.naturalWidth, state.naturalHeight, exportWidth);

    // Prepare crisp high-res graded photograph source
    const photoScale = Math.min(1, 1600 / Math.max(state.naturalWidth, state.naturalHeight));
    const hiW = state.sourceImage ? Math.max(64, Math.round(state.naturalWidth * photoScale)) : 1600;
    const hiH = state.sourceImage ? Math.max(64, Math.round(state.naturalHeight * photoScale)) : 1000;

    const hiPhotoCanvas = document.createElement('canvas');
    hiPhotoCanvas.width = hiW;
    hiPhotoCanvas.height = hiH;
    const hiCtx = hiPhotoCanvas.getContext('2d', { willReadFrequently: true });

    if (state.sourceImage) {
      hiCtx.drawImage(state.sourceImage, 0, 0, hiW, hiH);
    } else {
      renderStudioSample(hiCtx, hiW, hiH, state.sampleId);
    }

    const hiLut = state.importedLut || buildCubeLut(state.grade, 33, getActiveLutDisplayName());
    const hiImgData = hiCtx.getImageData(0, 0, hiW, hiH);
    applyLutToImageData(hiImgData.data, hiImgData.data, hiLut, state.intensity / 100, 'normal');
    hiCtx.putImageData(hiImgData, 0, 0);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = dims.width;
    outCanvas.height = dims.height;
    const outCtx = outCanvas.getContext('2d');
    renderFilmPaletteCard(outCtx, hiPhotoCanvas, state.swatches, {
      layoutId: state.cardLayout,
      title: state.cardTitle,
      subtitle: state.cardSubtitle,
      lutLabel: getActiveLutDisplayName(),
      width: dims.width,
      height: dims.height,
    });

    outCanvas.toBlob((blob) => {
      if (!blob) {
        showToast('PNG 色卡渲染失败');
        return;
      }
      const filename = buildDownloadFilename(state.cardTitle || state.sourceName, state.cardLayout, 'png');
      triggerBlobDownload(blob, filename);
      state.storage.exportsCount += 1;
      persistStats();
      showToast(`已导出高清胶片色卡：${filename} (${dims.width}×${dims.height})`);
    }, 'image/png');
  }

  // ==================== WCAG Contrast & CVD Vision UI ====================

  function renderCvdButtonsUi() {
    const buttons = CVD_MODES.map((mode) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cvd-btn';
      btn.dataset.cvd = mode.id;
      btn.setAttribute('aria-pressed', String(state.cvdMode === mode.id));

      const name = document.createElement('span');
      name.className = 'cvd-name';
      name.textContent = mode.name;
      const en = document.createElement('span');
      en.className = 'cvd-en';
      en.textContent = mode.en;
      btn.append(name, en);

      btn.addEventListener('click', () => {
        state.cvdMode = mode.id;
        renderCvdButtonsUi();
        renderGradedPixels();
        compositeStageCanvas();
        updateStageTelemetry();
        renderA11yPanel();
        showToast(`色觉模拟已切换为：${mode.name}`);
      });
      return btn;
    });
    cvdModeGrid.replaceChildren(...buttons);
  }

  function renderA11yPanel() {
    if (!state.swatches.length) return;

    // 1. CVD description & side-by-side swatch comparison
    const modeInfo = CVD_MODES.find((m) => m.id === state.cvdMode) || CVD_MODES[0];
    cvdDesc.textContent = modeInfo.desc;

    const compareNodes = state.swatches.map((s, idx) => {
      const sim = simulateCvdRgb(s.r, s.g, s.b, state.cvdMode);
      const simHex = rgbToHex(sim.r, sim.g, sim.b);
      const pair = document.createElement('div');
      pair.className = 'cvd-chip-pair';
      pair.title = `原色 ${s.hex.toUpperCase()} → ${modeInfo.name} ${simHex.toUpperCase()}`;

      const top = document.createElement('span');
      top.className = 'cvd-chip-orig';
      top.style.backgroundColor = s.hex;
      const bot = document.createElement('span');
      bot.className = 'cvd-chip-sim';
      bot.style.backgroundColor = simHex;
      const lbl = document.createElement('span');
      lbl.className = 'cvd-chip-label';
      lbl.textContent = `0${idx + 1}`;

      pair.append(top, bot, lbl);
      return pair;
    });
    cvdPaletteCompare.replaceChildren(...compareNodes);

    // 2. WCAG 2.1 Contrast Matrix
    const report = buildContrastMatrix(state.swatches);
    wcagSummary.textContent = `AAA ${report.aaaCount} 组 · AA ${report.aaCount} 组`;

    const caption = document.createElement('caption');
    caption.className = 'sr-only';
    caption.textContent = '提取色盘两两之间的 WCAG 2.1 对比度比值与达标等级';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const cornerTh = document.createElement('th');
    cornerTh.scope = 'col';
    cornerTh.textContent = '色块';
    headRow.appendChild(cornerTh);

    state.swatches.forEach((s, idx) => {
      const th = document.createElement('th');
      th.scope = 'col';
      const dot = document.createElement('span');
      dot.className = 'matrix-swatch-dot';
      dot.style.backgroundColor = s.hex;
      dot.title = `0${idx + 1} ${s.hex.toUpperCase()}`;
      th.appendChild(dot);
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);

    const tbody = document.createElement('tbody');
    report.matrix.forEach((row, rIdx) => {
      const tr = document.createElement('tr');
      const rowTh = document.createElement('th');
      rowTh.scope = 'row';
      const dot = document.createElement('span');
      dot.className = 'matrix-swatch-dot';
      dot.style.backgroundColor = state.swatches[rIdx].hex;
      dot.title = `0${rIdx + 1} ${state.swatches[rIdx].hex.toUpperCase()}`;
      rowTh.appendChild(dot);
      tr.appendChild(rowTh);

      row.forEach((cell, cIdx) => {
        const td = document.createElement('td');
        if (rIdx === cIdx) {
          td.className = 'wcag-cell-self';
          td.textContent = '—';
        } else {
          if (cell.grade === 'AAA') td.className = 'wcag-cell-aaa';
          else if (cell.grade === 'AA') td.className = 'wcag-cell-aa';
          else if (cell.grade === 'AA+') td.className = 'wcag-cell-large';
          else td.className = 'wcag-cell-fail';

          const ratioTxt = document.createTextNode(`${cell.ratio.toFixed(1)}`);
          const badge = document.createElement('span');
          badge.className = 'wcag-grade-mini';
          badge.textContent = `${cell.symbol} ${cell.grade}`;
          td.append(ratioTxt, badge);
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });

    wcagMatrixTable.replaceChildren(caption, thead, tbody);

    // 3. Best AA / AAA Pairings (with both symbol & text badge per WCAG 1.4.1)
    if (report.bestPairs.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'field-hint';
      empty.textContent = '当前 6 色亮度接近，暂无达到 AA (≥4.5:1) 的组合，可微调单色亮度或提高对比度。';
      wcagBestPairs.replaceChildren(empty);
    } else {
      const pairNodes = report.bestPairs.map((pair) => {
        const row = document.createElement('div');
        row.className = 'pair-row';

        const sample = document.createElement('span');
        sample.className = 'pair-sample';
        sample.style.backgroundColor = pair.bg.hex;
        sample.style.color = pair.fg.hex;
        sample.textContent = 'Aa 样例文字';

        const meta = document.createElement('div');
        meta.className = 'pair-meta';

        const hexes = document.createElement('span');
        hexes.className = 'pair-hexes';
        hexes.textContent = `${pair.fg.hex.toUpperCase()} / ${pair.bg.hex.toUpperCase()}`;

        const badge = document.createElement('span');
        badge.className = `grade-badge ${pair.passAAA ? 'grade-badge-aaa' : 'grade-badge-aa'}`;
        badge.textContent = `${pair.symbol} ${pair.grade} · ${pair.ratio.toFixed(1)}:1`;

        meta.append(hexes, badge);
        row.append(sample, meta);
        return row;
      });
      wcagBestPairs.replaceChildren(...pairNodes);
    }
  }

  // ==================== .cube LUT Import & Export ====================

  function handleCubeFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseCubeLut(String(reader.result || ''));
        if (!parsed.title || parsed.title === 'Imported 3D LUT') {
          parsed.title = file.name.replace(/\.cube$/i, '');
        }
        state.importedLut = parsed;
        renderPresetsUi();
        rebuildActiveLutAndRender(true);
        showToast(`已导入 3D LUT：${parsed.title} (${parsed.size}×${parsed.size}×${parsed.size})`);
      } catch (err) {
        showToast(`LUT 解析失败：${err.message}`);
      }
    };
    reader.readAsText(file);
  }

  function exportStandardCubeLut() {
    const label = getActiveLutDisplayName();
    const rawLut = state.importedLut
      ? state.importedLut
      : buildCubeLut(state.grade, 33, `CHROMA LAB - ${label}`);
    const finalLut = blendLutWithIdentity(rawLut, state.intensity / 100);
    const cubeText = serializeCubeLut(finalLut);
    const blob = new Blob([cubeText], { type: 'text/plain;charset=utf-8' });
    const filename = buildDownloadFilename(label, `${finalLut.size}x${finalLut.size}x${finalLut.size}`, 'cube');
    triggerBlobDownload(blob, filename);
    state.storage.savedLutsCount += 1;
    persistStats();
    showToast(`已导出标准 ${finalLut.size}³ .cube 3D LUT：${filename}`);
  }

  // ==================== Palette Export Dialog ====================

  function buildCurrentExportCode() {
    const title = state.cardTitle || state.sourceName || 'CHROMA LAB Palette';
    if (state.exportFormat === 'json') {
      return {
        text: formatPaletteJson(state.swatches, { title, preset: getActiveLutDisplayName() }),
        ext: 'json',
        mime: 'application/json;charset=utf-8',
      };
    }
    if (state.exportFormat === 'gpl') {
      return {
        text: formatPaletteGpl(state.swatches, title),
        ext: 'gpl',
        mime: 'text/plain;charset=utf-8',
      };
    }
    return {
      text: formatPaletteCss(state.swatches, title),
      ext: 'css',
      mime: 'text/css;charset=utf-8',
    };
  }

  function refreshExportCodePreview() {
    const { text } = buildCurrentExportCode();
    exportCodePreview.textContent = text;
    updateStorageStatsText();
  }

  // ==================== Interactive Split Divider & 3D Lattice Orbit ====================

  function bindSplitDivider() {
    let dragging = false;

    const updateSplitFromClientX = (clientX) => {
      const rect = stageViewport.getBoundingClientRect();
      if (rect.width <= 0) return;
      state.splitRatio = Math.max(0.02, Math.min(0.98, (clientX - rect.left) / rect.width));
      compositeStageCanvas();
    };

    const startDrag = (e) => {
      if (!state.splitEnabled) return;
      dragging = true;
      splitDivider.classList.add('is-dragging');
      if (splitDivider.setPointerCapture) {
        try {
          splitDivider.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer ids
        }
      }
      updateSplitFromClientX(e.clientX);
    };

    splitDivider.addEventListener('pointerdown', startDrag);
    photoCanvas.addEventListener('pointerdown', (e) => {
      if (!state.splitEnabled) return;
      dragging = true;
      splitDivider.classList.add('is-dragging');
      updateSplitFromClientX(e.clientX);
    });

    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      updateSplitFromClientX(e.clientX);
    });

    window.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = false;
      splitDivider.classList.remove('is-dragging');
    });

    splitDivider.addEventListener('keydown', (e) => {
      if (!state.splitEnabled) return;
      const step = e.shiftKey ? 0.1 : 0.02;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        state.splitRatio = Math.max(0.02, state.splitRatio - step);
        compositeStageCanvas();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        state.splitRatio = Math.min(0.98, state.splitRatio + step);
        compositeStageCanvas();
      } else if (e.key === 'Home') {
        e.preventDefault();
        state.splitRatio = 0.05;
        compositeStageCanvas();
      } else if (e.key === 'End') {
        e.preventDefault();
        state.splitRatio = 0.95;
        compositeStageCanvas();
      }
    });
  }

  function bindLatticeOrbit() {
    let orbiting = false;
    let lastX = 0;
    let lastY = 0;

    latticeCanvas.addEventListener('pointerdown', (e) => {
      orbiting = true;
      lastX = e.clientX;
      lastY = e.clientY;
      if (latticeCanvas.setPointerCapture) {
        try {
          latticeCanvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
    });

    latticeCanvas.addEventListener('pointermove', (e) => {
      if (!orbiting) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      state.latticeYaw += dx * 0.012;
      state.latticePitch = Math.max(-1.1, Math.min(1.1, state.latticePitch + dy * 0.01));
      renderLatticePreview();
    });

    const stopOrbit = () => {
      orbiting = false;
    };
    latticeCanvas.addEventListener('pointerup', stopOrbit);
    latticeCanvas.addEventListener('pointercancel', stopOrbit);
  }

  // ==================== Workbench Tabs (Accessible Roving Tabindex) ====================

  function bindWorkbenchTabs() {
    const tabs = [
      { id: 'lut', btn: document.getElementById('tab-lut'), panel: document.getElementById('panel-lut') },
      { id: 'card', btn: document.getElementById('tab-card'), panel: document.getElementById('panel-card') },
      { id: 'a11y', btn: document.getElementById('tab-a11y'), panel: document.getElementById('panel-a11y') },
    ];

    const activate = (targetId) => {
      state.activeTab = targetId;
      for (const t of tabs) {
        const active = t.id === targetId;
        t.btn.setAttribute('aria-selected', String(active));
        t.btn.tabIndex = active ? 0 : -1;
        t.panel.hidden = !active;
      }
      if (targetId === 'card') renderCardPreview();
      if (targetId === 'a11y') renderA11yPanel();
    };

    tabs.forEach((t, idx) => {
      t.btn.addEventListener('click', () => activate(t.id));
      t.btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const dir = e.key === 'ArrowRight' ? 1 : -1;
          const next = tabs[(idx + dir + tabs.length) % tabs.length];
          activate(next.id);
          next.btn.focus();
        }
      });
    });
  }

  // ==================== Native Dialog Fallbacks (Modern Web Guidance) ====================

  function bindDialogs() {
    // 1. Progressive enhancement fallback for closedby="any" (Safari etc.)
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

    // 2. Progressive enhancement fallback for declarative command="show-modal"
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

    // 3. Always refresh code preview when opening Export Center & reset returnValue on close
    for (const trigger of document.querySelectorAll('[commandfor="export-dialog"]')) {
      trigger.addEventListener('click', () => {
        refreshExportCodePreview();
      });
    }

    for (const dialog of [exportDialog, helpDialog]) {
      dialog.addEventListener('close', () => {
        dialog.returnValue = '';
      });
    }
  }

  // ==================== Event Wiring ====================

  function bindContrastCheck() {
    const text = document.getElementById('contrast-text');
    const background = document.getElementById('contrast-bg');
    const sample = document.getElementById('contrast-sample');
    const status = document.getElementById('contrast-status');
    const fix = document.getElementById('contrast-fix');
    const copy = document.getElementById('contrast-copy');
    const aaa = document.getElementById('contrast-aaa');
    const restore = document.getElementById('contrast-restore');
    let original = null;
    function update() {
      restore.disabled = original === null;
      const fg = hexToRgb(text.value);
      const bg = hexToRgb(background.value);
      text.setAttribute('aria-invalid', String(!fg));
      background.setAttribute('aria-invalid', String(!bg));
      copy.disabled = !fg || !bg;
      sample.hidden = copy.disabled;
      if (copy.disabled) {
        aaa.disabled = fix.disabled = true;
        status.textContent = '请输入 3 或 6 位 HEX 色值，例如 #FFF。';
        return;
      }
      sample.style.color = rgbToHex(fg.r, fg.g, fg.b);
      sample.style.backgroundColor = rgbToHex(bg.r, bg.g, bg.b);
      const ratio = contrastRatio(fg, bg);
      const grade = classifyContrast(ratio);
      status.textContent = `${ratio.toFixed(2)}:1 · ${grade.label} · 正文 AA 需 4.5:1`;
      fix.disabled = grade.passAA;
      const maximum = Math.max(contrastRatio('#000', bg), contrastRatio('#fff', bg));
      aaa.disabled = grade.passAAA || maximum < 7;
      status.textContent += maximum < 7
        ? ' · 当前背景最高 ' + maximum.toFixed(2) + ':1，需更换背景才能达到 AAA'
        : ' · AAA 需 7:1';
    }
    function resetOriginal() {
      original = null;
      update();
    }
    text.addEventListener('input', resetOriginal);
    background.addEventListener('input', resetOriginal);
    document.getElementById('contrast-swap').addEventListener('click', () => {
      [text.value, background.value] = [background.value, text.value];
      resetOriginal();
    });
    function correct(target) {
      const color = suggestReadableText(text.value, background.value, target);
      if (!color) return;
      original ??= text.value;
      text.value = color;
      update();
    }
    fix.addEventListener('click', () => correct(4.5));
    aaa.addEventListener('click', () => correct(7));
    restore.addEventListener('click', () => {
      text.value = original;
      resetOriginal();
    });
    copy.addEventListener('click', () => {
      copyTextToClipboard(`color: ${sample.style.color}; background-color: ${sample.style.backgroundColor};`, '文字与背景 CSS');
    });
    update();
  }

  function bindEvents() {
    bindContrastCheck();
    // Sample selectors
    document.querySelectorAll('.sample-pill[data-sample]').forEach((btn) => {
      const preview = document.createElement('canvas');
      preview.width = 128;
      preview.height = 80;
      preview.setAttribute('aria-hidden', 'true');
      renderStudioSample(preview.getContext('2d'), preview.width, preview.height, btn.dataset.sample);
      btn.prepend(preview);
      btn.addEventListener('click', () => loadStudioSample(btn.dataset.sample));
    });

    // File pickers
    btnUploadPhoto.addEventListener('click', () => photoFileInput.click());
    photoFileInput.addEventListener('change', () => {
      if (photoFileInput.files && photoFileInput.files[0]) {
        loadLocalPhotoFile(photoFileInput.files[0]);
      }
      photoFileInput.value = '';
    });

    const openCubePicker = () => cubeFileInput.click();
    btnImportCube.addEventListener('click', openCubePicker);
    btnImportCubePanel.addEventListener('click', openCubePicker);
    cubeFileInput.addEventListener('change', () => {
      if (cubeFileInput.files && cubeFileInput.files[0]) {
        handleCubeFile(cubeFileInput.files[0]);
      }
      cubeFileInput.value = '';
    });

    // Drag & Drop on stage viewport (supports both photos and .cube files)
    let dragDepth = 0;
    stageViewport.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragDepth++;
      stageViewport.classList.add('is-dragover');
      stageDropOverlay.hidden = false;
    });
    stageViewport.addEventListener('dragover', (e) => {
      e.preventDefault();
    });
    stageViewport.addEventListener('dragleave', (e) => {
      e.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        stageViewport.classList.remove('is-dragover');
        stageDropOverlay.hidden = true;
      }
    });
    stageViewport.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      stageViewport.classList.remove('is-dragover');
      stageDropOverlay.hidden = true;
      const files = e.dataTransfer?.files;
      if (!files || !files.length) return;
      for (const file of files) {
        if (/\.cube$/i.test(file.name)) {
          handleCubeFile(file);
        } else if (file.type.startsWith('image/')) {
          loadLocalPhotoFile(file);
        }
      }
    });

    // Clipboard Paste (Ctrl+V) for local images
    window.addEventListener('paste', (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            loadLocalPhotoFile(file);
            return;
          }
        }
      }
    });

    // LUT Intensity slider
    syncRangeVisual(intensitySlider, `LUT 混合强度 ${state.intensity}%`);
    intensitySlider.addEventListener('input', () => {
      state.intensity = Number(intensitySlider.value);
      intensityOutput.textContent = `${state.intensity}%`;
      syncRangeVisual(intensitySlider, `LUT 混合强度 ${state.intensity}%`);
      renderGradedPixels();
      compositeStageCanvas();
      renderLatticePreview();
      updateStageTelemetry();
      if (paletteTimer) clearTimeout(paletteTimer);
      paletteTimer = setTimeout(reextractPalette, 120);
    });

    // Split wipe toggle
    btnToggleSplit.addEventListener('click', () => {
      state.splitEnabled = !state.splitEnabled;
      btnToggleSplit.setAttribute('aria-pressed', String(state.splitEnabled));
      compositeStageCanvas();
    });

    // Clear imported external LUT
    btnClearImportedLut.addEventListener('click', () => {
      state.importedLut = null;
      renderPresetsUi();
      rebuildActiveLutAndRender(true);
      showToast('已卸载外部 .cube LUT，恢复内置调色引擎');
    });

    // Reset all grading sliders
    btnResetGrade.addEventListener('click', () => applyPreset('neutral'));

    // Reset 3D lattice angle
    btnResetLattice.addEventListener('click', () => {
      state.latticeYaw = 0.62;
      state.latticePitch = 0.42;
      renderLatticePreview();
    });

    // Re-extract palette & copy CSS
    btnReextract.addEventListener('click', () => {
      reextractPalette();
      showToast('已重新执行 OKLab K-Means++ 聚类');
    });

    btnCopyCss.addEventListener('click', () => {
      const css = formatPaletteCss(state.swatches, state.cardTitle || state.sourceName);
      copyTextToClipboard(css, 'CSS 色板变量');
    });

    // Card title & subtitle inputs
    cardTitleInput.addEventListener('input', () => {
      state.cardTitle = cardTitleInput.value;
      renderCardPreview();
    });
    cardSubtitleInput.addEventListener('input', () => {
      state.cardSubtitle = cardSubtitleInput.value;
      renderCardPreview();
    });
    btnSyncSampleTitle.addEventListener('click', () => {
      const meta = STUDIO_SAMPLES.find((s) => s.id === state.sampleId) || STUDIO_SAMPLES[0];
      state.cardTitle = state.sourceImage ? state.sourceName.toUpperCase() : meta.defaultTitle;
      state.cardSubtitle = state.sourceImage
        ? `${state.naturalWidth}×${state.naturalHeight} · ${getActiveLutDisplayName()} · OKLab`
        : `${meta.subtitle} · ${getActiveLutDisplayName()}`;
      cardTitleInput.value = state.cardTitle;
      cardSubtitleInput.value = state.cardSubtitle;
      renderCardPreview();
      showToast('已同步作品标题与参数标注');
    });

    // Primary export triggers
    btnExportCube.addEventListener('click', exportStandardCubeLut);
    btnExportCardPng.addEventListener('click', exportHighResFilmCard);
    btnDialogExportCube.addEventListener('click', exportStandardCubeLut);
    btnDialogExportPng.addEventListener('click', exportHighResFilmCard);

    // Export dialog format switcher
    document.querySelectorAll('.fmt-btn[data-export-format]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.exportFormat = btn.dataset.exportFormat;
        document.querySelectorAll('.fmt-btn[data-export-format]').forEach((b) => {
          b.setAttribute('aria-pressed', String(b.dataset.exportFormat === state.exportFormat));
        });
        refreshExportCodePreview();
      });
    });

    btnDialogCopyCode.addEventListener('click', () => {
      const { text, ext } = buildCurrentExportCode();
      copyTextToClipboard(text, `${ext.toUpperCase()} 色板代码`);
    });

    btnDialogDownloadCode.addEventListener('click', () => {
      const { text, ext, mime } = buildCurrentExportCode();
      const filename = buildDownloadFilename(state.cardTitle || state.sourceName, 'palette', ext);
      triggerBlobDownload(new Blob([text], { type: mime }), filename);
      state.storage.exportsCount += 1;
      persistStats();
      showToast(`已下载色板文件：${filename}`);
    });
  }

  // ==================== Bootstrap ====================

  renderPresetsUi();
  renderGradeSlidersUi();
  renderCardLayoutsUi();
  renderCvdButtonsUi();
  bindWorkbenchTabs();
  bindSplitDivider();
  bindLatticeOrbit();
  bindDialogs();
  bindEvents();
  updateStorageStatsText();
  loadStudioSample('golden-coast');

  // Register scoped offline Service Worker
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
    document.addEventListener('DOMContentLoaded', initBrowserStudio, { once: true });
  } else {
    initBrowserStudio();
  }
}
