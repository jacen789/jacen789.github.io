import { MAX_RECIPES, loadRecipes, saveRecipes } from './recipes.js';
import { ShutterAudio } from './shutter-audio.js';
import {
  bindDialogFallback,
  bindGlobalDropAndPaste,
  bindRadioGroup,
  bindTablist,
  clamp,
  closeDialog,
  consumeLaunchFiles,
  copyText,
  createToast,
  downloadText,
  el,
  formatBytes,
  handoffSend,
  isImeEvent,
  openDialog,
  prefersReducedMotion,
  registerServiceWorker,
  shareContent,
  svgEl,
  watchReducedMotion,
} from '../../../shared/app-kit.js';
import { gameStorage } from '../../../shared/game-storage.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import {
  SAMPLE_EXIF,
  formatAperture,
  formatCameraTitle,
  formatExifDate,
  formatFocal,
  formatShutter,
  parseExif,
} from './exif.js';
import {
  CURVE_X,
  DEFAULT_CURVE,
  DEFAULT_GRADE,
  EXPORT_FORMATS,
  FRAMES,
  GRIDS,
  LOOKS,
  RATIO_LABELS,
  RATIOS,
  buildToneCurveLut,
  clampPan,
  cloneGrade,
  computeAutoGrade,
  computeHistogram,
  encodePhoto,
  exportGradeAsCubeLut,
  extractDominantPalette,
  frameFor,
  isDefaultGrade,
  reframePhoto,
  renderGradedCanvas,
} from './photo.js';
import { DarkroomPreview } from './gl-preview.js';

export { computeCoverCrop, applyPixelLook } from './photo.js';

const DELAYS = [0, 3, 10];
const MUTE_KEY = 'trueview_muted';
const MAX_ROLL = 12;

const CURVE_PRESETS = Object.freeze({
  linear: [0, 0.25, 0.5, 0.75, 1],
  scurve: [0, 0.19, 0.5, 0.81, 1],
  matte: [0.06, 0.24, 0.5, 0.78, 0.96],
});

const byId = (id) => document.getElementById(id);

function syncSlider(input, text) {
  if (!input) return;
  input.style?.setProperty?.('--attr-min', input.min || '0');
  input.style?.setProperty?.('--attr-max', input.max || '100');
  input.style?.setProperty?.('--control-value', input.value);
  if (text !== undefined) input.setAttribute?.('aria-valuetext', text);
}


export function cameraMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError': return '请在浏览器的网站设置中允许使用摄像头，然后重试。';
    case 'NotFoundError': return '没有找到摄像头。请连接设备，或导入本地照片。';
    case 'NotReadableError': return '摄像头可能正被占用，请关闭其他拍摄应用后再试。';
    case 'OverconstrainedError': return '无法切换到这个镜头，请使用原镜头。';
    default: return '无法开启镜头，请检查设备或导入照片。';
  }
}

export class CameraApp {
  constructor() {
    this.video = byId('video');
    this.image = byId('source');
    this.mainBtn = byId('main-btn');
    this.mirrorBtn = byId('mirror-btn');
    this.gridBtn = byId('btn-grid');
    this.lookBtn = byId('btn-look');
    this.previewCanvas = byId('preview-canvas');
    this.preview = this.previewCanvas
      ? new DarkroomPreview(this.previewCanvas, {
          onContextRestored: () => {
            this.dirty = true;
            this.renderPreview();
          },
        })
      : null;

    this.facingMode = 'user';
    this.deviceId = '';
    this.isMirrored = false;
    this.flipY = false;
    this.rotate90 = 0;
    this.straightenDeg = 0;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.swapRatio = false;

    this.gridIndex = 0;
    this.lookIndex = 0;
    this.ratioIndex = 0;
    this.delayIndex = 0;
    this.frameId = 'none';
    this.formatId = 'jpeg';
    this.quality = 0.94;
    this.caption = '';
    this.grade = cloneGrade(DEFAULT_GRADE);
    this.gradeHistory = [];
    this.recipes = loadRecipes();

    this.showHist = !globalThis.matchMedia?.('(max-width: 960px)').matches;
    this.zebra = false;
    this.peaking = false;
    this.compare = false;
    this.splitPos = 0.5;
    this.levelActive = false;
    this.activeTab = 'film';
    this.activeSubtab = 'light';
    this.drawerOpen = false;
    this.recipeDialogMode = 'save';

    this.isRunning = false;
    this.isStarting = false;
    this.encoding = false;
    this.session = 0;
    this.importNumber = 0;
    this.frameCounter = 1;
    this.fromRoll = false;
    this.panelAssist = false;
    this.exif = null;
    this.fileUrl = null;
    this.isOwnedFileUrl = false;
    this.reviewUrl = null;
    this.reviewBlob = null;
    this.reviewBaseBlob = null;
    this.reviewMeta = null;
    this.reviewEntry = null;
    this.roll = [];
    this.lastHist = null;
    this.lastHistAt = 0;
    this.rafId = null;
    this.dirty = false;
    this.dragCurveIdx = -1;
    this.filmThumbCanvases = new Map();
    this.reduceMotion = prefersReducedMotion();
    this._cleanups = [];

    this._cleanups.push(watchReducedMotion((reduced) => {
      this.reduceMotion = reduced;
    }));

    const awakeDoc = typeof document !== 'undefined' && typeof document.addEventListener === 'function' ? document : null;
    const awakeNav = typeof navigator !== 'undefined' ? navigator : null;
    this.screenAwake = new ScreenAwake(awakeNav, awakeDoc);

    this.audio = new ShutterAudio();
    try {
      this.audio.setMuted(gameStorage({ silent: true })?.getItem(MUTE_KEY) === 'true');
    } catch { /* ignore */ }
    this.listeners = new AbortController();

    this._buildStaticControls();
    this.bind();
    this.sync();
  }

  _buildStaticControls() {
    const signal = this.listeners.signal;
    const makeRadioBtn = (props, text, onClick) => {
      const btn = el('button', { type: 'button', className: 'mini-btn', role: 'radio', ...props }, text);
      btn.addEventListener('click', onClick, { signal });
      return btn;
    };

    const filmGrid = byId('film-grid');
    if (filmGrid) {
      filmGrid.replaceChildren(
        ...LOOKS.map((look, i) => {
          const c = el('canvas', { width: 96, height: 72 });
          this.filmThumbCanvases.set(look.id, c);
          const btn = el(
            'button',
            {
              type: 'button',
              className: 'film-card',
              role: 'radio',
              'aria-checked': String(i === this.lookIndex),
              dataset: { lookIndex: String(i) },
              title: look.note,
            },
            el('div', { className: 'film-thumb', style: { background: `linear-gradient(135deg, ${look.swatch[0]}, ${look.swatch[1]})` } }, c, el('span', 'film-code', look.code)),
            el('span', 'film-name', look.label),
          );
          btn.addEventListener('click', () => {
            if (this.lookIndex !== i) this._pushHistory();
            this.lookIndex = i;
            this.audio.playDetent();
            this.dirty = true;
            this.sync();
          }, { signal });
          return btn;
        }),
      );
      this._cleanups.push(bindRadioGroup(filmGrid));
    }

    const proofs = byId('film-samples')?.children;
    if (proofs?.length) {
      const photo = new Image();
      photo.onload = () => {
        const crop = { sx: 0, sy: 0, sw: photo.naturalWidth, sh: photo.naturalHeight };
        for (const button of proofs) {
          button.prepend(renderGradedCanvas(photo, crop, false, button.dataset.film, { maxEdge: 240 }));
        }
      };
      photo.src = new URL('../sample.webp', import.meta.url).href;
      for (const button of proofs) {
        button.addEventListener('click', () => this.openSample(LOOKS.findIndex((look) => look.id === button.dataset.film)), { signal });
      }
    }

    const ratioPills = byId('ratio-pills');
    ratioPills?.replaceChildren(
      ...RATIOS.map((_, i) => makeRadioBtn({ dataset: { ratioIndex: String(i) } }, null, () => {
        this.ratioIndex = i;
        this.panX = this.panY = 0;
        this.audio.playDetent();
        this.dirty = true;
        this.sync();
      })),
    );
    if (ratioPills) this._cleanups.push(bindRadioGroup(ratioPills));

    const gridPills = byId('grid-pills');
    gridPills?.replaceChildren(
      ...GRIDS.map((g, i) => makeRadioBtn({ dataset: { gridIndex: String(i) } }, g.id === 'off' ? '关闭' : g.label, () => {
        this.gridIndex = i;
        this.audio.playDetent();
        this.sync();
      })),
    );
    if (gridPills) this._cleanups.push(bindRadioGroup(gridPills));

    const buildFrameButtons = (container, liveReencode) => {
      container?.replaceChildren(
        ...FRAMES.map((f) => makeRadioBtn({ role: liveReencode ? 'button' : 'radio', dataset: { frameId: f.id } }, f.label, () => {
          if (this.frameId === f.id || this.encoding) return;
          const previous = this.frameId;
          this.frameId = f.id;
          this.audio.playDetent();
          this.sync();
          if (liveReencode && this.reviewUrl) this.reencodeReview(previous);
        })),
      );
    };
    const framePills = byId('frame-pills');
    buildFrameButtons(framePills, false);
    if (framePills) this._cleanups.push(bindRadioGroup(framePills));
    buildFrameButtons(byId('review-frames'), true);

    const formatPills = byId('format-pills');
    formatPills?.replaceChildren(
      ...EXPORT_FORMATS.map((fmt) => makeRadioBtn({ dataset: { formatId: fmt.id } }, fmt.label, () => {
        this.formatId = fmt.id;
        this.audio.playDetent();
        this.sync();
      })),
    );
    if (formatPills) this._cleanups.push(bindRadioGroup(formatPills));

    this._renderRecipes();
  }

  bind() {
    const signal = this.listeners.signal;
    const listen = (el, event, fn, opts) => el?.addEventListener?.(event, fn, { ...opts, signal });
    const actions = {
      'btn-idle-start': () => (this.isStarting ? this.stopCamera() : this.startCamera()),
      'main-btn': () => this.shutter(),
      'btn-stop': () => {
        this.stopCamera();
        byId('btn-idle-start')?.focus();
      },
      'idle-roll': () => this.openRollDialog(),
      'btn-optics': () => this.setOptics(!this.panelAssist),
      'btn-flip': () => this.flipCamera(),
      'btn-look': () => this.cycleLook(),
      'btn-grid': () => this.cycleGrid(),
      'mirror-btn': () => this.toggleMirror(),
      ratio: () => {
        this.ratioIndex = (this.ratioIndex + 1) % RATIOS.length;
        this.panX = this.panY = 0;
        this.audio.playDetent();
        this.dirty = true;
        this.sync();
      },
      timer: () => {
        this.delayIndex = (this.delayIndex + 1) % DELAYS.length;
        this.audio.playDetent();
        this.sync();
      },
      retake: () => this.resume(),
      import: () => byId('file')?.click(),
      'btn-import-more': () => byId('file')?.click(),
      'btn-hist': () => { this.showHist = !this.showHist; this.dirty = true; this.sync(); },
      'btn-zebra': () => { this.zebra = !this.zebra; this.dirty = true; this.sync(); this._scheduleLoop(); },
      'btn-peaking': () => { this.peaking = !this.peaking; this.dirty = true; this.sync(); },
      'btn-compare': () => { this.compare = !this.compare; this.dirty = true; this.sync(); },
      'btn-level': () => this.toggleLevel(),
      'btn-mute': () => {
        this.audio.setMuted(!this.audio.muted);
        try { gameStorage({ silent: true })?.setItem(MUTE_KEY, String(this.audio.muted)); } catch { /* ignore */ }
        this.sync();
      },
      'btn-drawer': () => this.setDrawer(true),
      'btn-panel-close': () => this.setDrawer(false),
      'btn-swap-ratio': () => {
        if (!this.ratioIndex || RATIOS[this.ratioIndex] === 1) return;
        this.swapRatio = !this.swapRatio;
        this.panX = this.panY = 0;
        this.audio.playDetent();
        this.dirty = true;
        this.sync();
      },
      'btn-rot-l': () => { this.rotate90 = (this.rotate90 + 270) % 360; this.panX = this.panY = 0; this.audio.playDetent(); this.dirty = true; this.sync(); },
      'btn-rot-r': () => { this.rotate90 = (this.rotate90 + 90) % 360; this.panX = this.panY = 0; this.audio.playDetent(); this.dirty = true; this.sync(); },
      'btn-flip-y': () => { this.flipY = !this.flipY; this.audio.playDetent(); this.dirty = true; this.sync(); },
      'btn-reset-geo': () => this.resetGeometry(),
      'btn-auto-tone': () => this.applyAutoTone(),
      'btn-undo-grade': () => this.undoGrade(),
      'btn-reset-grade': () => {
        this._pushHistory();
        this.grade = cloneGrade({ strength: this.grade.strength });
        this.dirty = true;
        this.sync();
        this.toast('已还原调色参数');
      },
      'btn-save-recipe': () => this.openRecipeDialog('save'),
      'btn-load-recipe': () => this.openRecipeDialog('import'),
      'btn-share-recipe': () => this.copyRecipeCode(),
      'btn-export-lut': () => this.exportCubeLut(),
      'btn-roll-toggle': () => this.openRollDialog(),
      'copy-photo': () => this.copyReviewPhoto(),
      'share-photo': () => this.shareReviewPhoto(),
      'send-pixel': () => this.sendReviewToTool('pixel-lab', '../pixel-lab/'),
      'send-pdf': () => this.sendReviewToTool('pdf-forge', '../pdf-forge/'),
      'btn-torch': () => this.toggleTorch(),
    };
    for (const [id, action] of Object.entries(actions)) listen(byId(id), 'click', action);

    listen(globalThis.document, 'pointerdown', (event) => {
      if (this.panelAssist && !byId('assist-bar')?.contains(event.target)) this.setOptics(false);
    });
    listen(globalThis.document, 'focusin', (event) => {
      if (this.panelAssist && !byId('assist-bar')?.contains(event.target)) this.setOptics(false);
    });
    listen(byId('save'), 'click', (event) => {
      if (this.encoding || !this.reviewBlob) event.preventDefault();
      else this.toast('已请求下载，请在浏览器的下载记录中查看');
    });
    const recipeForm = byId('recipe-form');
    if (recipeForm) {
      listen(recipeForm, 'submit', (e) => {
        e.preventDefault();
        this.confirmRecipeDialog();
      });
    } else {
      listen(byId('recipe-confirm'), 'click', () => this.confirmRecipeDialog());
    }
    listen(byId('recipe-input'), 'keydown', (e) => {
      if (e.key === 'Enter' && isImeEvent(e)) {
        e.preventDefault();
      }
    });

    listen(byId('file'), 'change', (e) => {
      const file = e.target.files?.[0];
      if (file) this.openFile(file);
      e.target.value = '';
    });

    // Main panel tabs & tone subtabs
    bindTablist(document.querySelectorAll?.('.panel-tabs [role="tab"]'), (tab) => {
      this.activeTab = tab.dataset.tab;
      this.sync();
      const body = document.querySelector('.panel-body');
      if (body) body.scrollTop = 0;
      if (this.activeTab === 'tone') {
        this.drawCurve();
        this.updateHistogram(true);
      }
    });
    bindTablist(document.querySelectorAll?.('.subtabs [role="tab"]'), (tab) => {
      this.activeSubtab = tab.dataset.subtab;
      this.sync();
    });
    for (const btn of document.querySelectorAll?.('[data-curve]') || []) {
      listen(btn, 'click', () => {
        const preset = CURVE_PRESETS[btn.dataset.curve];
        if (!preset) return;
        this._pushHistory();
        this.grade.curve = [...preset];
        this.dirty = true;
        this.drawCurve();
        this.sync();
      });
    }

    // Grade sliders
    let historyPushedInDrag = false;
    for (const input of document.querySelectorAll?.('input[data-grade]') || []) {
      const key = input.dataset.grade;
      const defaultVal = DEFAULT_GRADE[key];
      listen(input, 'pointerdown', () => { historyPushedInDrag = false; });
      listen(input, 'input', () => {
        if (!historyPushedInDrag) {
          this._pushHistory();
          historyPushedInDrag = true;
        }
        this.grade[key] = Number(input.value);
        this.dirty = true;
        this._syncSliderOutputs();
        this.renderPreview();
      });
      listen(input, 'change', () => {
        historyPushedInDrag = false;
        this.updateHistogram(true);
      });
      const label = input.previousElementSibling;
      listen(label, 'dblclick', () => {
        this._pushHistory();
        this.grade[key] = defaultVal;
        this.dirty = true;
        this.sync();
      });
    }

    // Geometry & export sliders
    const bindSimpleSlider = (id, def, onVal) => {
      const el = byId(id);
      if (!el) return;
      listen(el, 'input', () => onVal(Number(el.value)));
      listen(el.previousElementSibling, 'dblclick', () => onVal(def));
    };
    bindSimpleSlider('sl-straighten', 0, (v) => {
      this.straightenDeg = v;
      this.dirty = true;
      this.sync();
    });
    bindSimpleSlider('sl-zoom', 1, (v) => {
      this.zoom = v;
      this.dirty = true;
      this.sync();
    });
    bindSimpleSlider('sl-quality', 94, (v) => {
      this.quality = v / 100;
      this.sync();
    });
    bindSimpleSlider('sl-hw-zoom', 1, (v) => this.applyTrackConstraint({ zoom: v }));
    bindSimpleSlider('sl-hw-ev', 0, (v) => this.applyTrackConstraint({ exposureCompensation: v }));
    bindSimpleSlider('sl-hw-iso', 100, (v) => this.applyTrackConstraint({ exposureMode: 'manual', iso: v }));

    listen(byId('frame-caption'), 'input', (e) => {
      this.caption = e.target.value;
    });
    listen(byId('camera-select'), 'change', async (e) => {
      this.deviceId = e.target.value;
      if (this.stream) {
        this.stopCamera();
        await this.startCamera(false);
      }
    });

    this._bindStageInteractions(listen);
    this._bindSplitHandle(listen);
    this._bindCurveCanvas(listen);
    bindDialogFallback(byId('roll-dialog'), null, signal);
    bindDialogFallback(byId('recipe-dialog'), null, signal);

    // Drag & drop visual cue + shared global drop/paste photo import
    let dragDepth = 0;
    const dropHint = byId('drop-hint');
    listen(globalThis.window, 'dragenter', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      dragDepth++;
      if (dropHint) dropHint.hidden = false;
    });
    listen(globalThis.window, 'dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth && dropHint) dropHint.hidden = true;
    });
    listen(globalThis.window, 'drop', () => {
      dragDepth = 0;
      if (dropHint) dropHint.hidden = true;
    });
    this._cleanups.push(bindGlobalDropAndPaste({
      onFiles: (files) => {
        dragDepth = 0;
        if (dropHint) dropHint.hidden = true;
        const img = files.find((f) => f.type?.startsWith('image/'));
        if (img) this.openFile(img);
      },
    }));
    consumeLaunchFiles((files) => {
      const img = files.find((f) => f.type?.startsWith('image/')) || files[0];
      if (img) this.openFile(img);
    });

    listen(this.video, 'resize', () => { this.dirty = true; this.fit(); });
    if (byId('workspace') && typeof ResizeObserver !== 'undefined') {
      // Moving the single film strip changes the space available for the
      // preview. Defer layout writes to avoid recursively notifying WebKit.
      this.resize = new ResizeObserver(() => {
        if (this.resizeFrame) return;
        this.resizeFrame = requestAnimationFrame(() => {
          this.resizeFrame = 0;
          this.dirty = true;
          this.fit();
        });
      });
      this.resize.observe(byId('workspace'));
    }

    listen(globalThis.window, 'keydown', (event) => {
      if (isImeEvent(event) || event.repeat) return;
      if (byId('roll-dialog')?.open || byId('recipe-dialog')?.open) return;
      const inEditable = Boolean(event.target?.closest?.('input[type="text"],textarea,select'));
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === 'z') {
        if (inEditable) return;
        if (this.isRunning && !this.reviewUrl && this.gradeHistory.length) {
          event.preventDefault();
          this.undoGrade();
          this.toast('已撤销上一步调色');
        }
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (inEditable) return;
      if (key === 'escape') {
        if (this.panelAssist) {
          this.setOptics(false);
          byId('btn-optics')?.focus();
        } else if (this.timer) this.cancelTimer();
        else if (this.drawerOpen) this.setDrawer(false);
        else if (this.reviewUrl && (this.fileUrl || this.fromRoll)) this.resume();
        else this.stopCamera();
        return;
      }
      if (!this.isRunning || this.reviewUrl || this.encoding) return;
      if (key === ' ' && !event.target?.closest?.('button,a,input')) {
        event.preventDefault();
        this.shutter();
      } else if (!this.timer) {
        const map = {
          g: 'btn-grid', l: 'btn-look', m: 'mirror-btn', f: 'btn-flip',
          r: 'ratio', h: 'btn-hist', z: 'btn-zebra', p: 'btn-peaking',
          c: 'btn-compare', '\\': 'btn-compare',
        };
        const id = map[key];
        const el = id && byId(id);
        if (id && (!el || !el.hidden)) actions[id]();
      }
    });

    listen(globalThis.document, 'visibilitychange', () => {
      if (document.hidden) {
        this.screenAwake?.setWanted(false);
        if (this.stream || this.isStarting) this.disconnect();
        else {
          this._stopLevel();
          this.levelActive = false;
          this._stopLoop();
          this.sync();
        }
        if (this.audio?.ctx?.state === 'running') this.audio.ctx.suspend().catch(() => {});
      } else {
        this._syncScreenAwake();
        this._scheduleLoop();
      }
    });
    listen(globalThis.window, 'pagehide', (e) => {
      this.screenAwake?.setWanted(false);
      this._stopLevel();
      this.levelActive = false;
      if (e?.persisted) {
        this.disconnect();
        if (this.audio?.ctx?.state === 'running') {
          this.audio.ctx.suspend().catch(() => {});
        }
      } else {
        this.destroy();
      }
    });
  }

  setOptics(open) {
    this.panelAssist = Boolean(open);
    byId('btn-optics')?.setAttribute('aria-expanded', String(this.panelAssist));
  }

  setDrawer(open) {
    this.drawerOpen = open;
    this.sync();
    const focused = open ? byId('tab-' + this.activeTab) : byId('btn-drawer');
    focused?.focus({ preventScroll: true });
    if (open && this.activeTab === 'tone') this.drawCurve();
  }

  _bindStageInteractions(listen) {
    const stage = byId('stage');
    if (!stage) return;
    const pointers = new Map();
    const span = () => {
      const [a, b] = pointers.values();
      return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
    };
    let pinchScale = 1;
    let startX = 0;
    let startY = 0;
    let startPanX = 0;
    let startPanY = 0;
    let moved = false;

    listen(stage, 'pointerdown', (e) => {
      if (e.button !== 0 || this.reviewUrl || !this.isRunning) return;
      if (e.target.closest?.('#split-handle')) return;
      if (pointers.size >= 2) return;
      pointers.set(e.pointerId, e);
      stage.setPointerCapture?.(e.pointerId);
      if (pointers.size === 2) {
        pinchScale = this.zoom / span();
        moved = true;
        return;
      }
      startX = e.clientX;
      startY = e.clientY;
      startPanX = this.panX;
      startPanY = this.panY;
      moved = false;
      stage.classList.add('is-dragging');
    });
    listen(stage, 'pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, e);
      if (pointers.size === 2) {
        this.zoom = Math.round(clamp(span() * pinchScale, 1, 3) * 50) / 50;
        this.dirty = true;
        this.sync();
        return;
      }
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > 4) moved = true;
      if (!moved) return;
      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const { sw, sh } = this.crop;
      const { effW, effH } = this.effectiveSourceSize;
      const fit = clampPan(effW, effH, sw, sh, this.straightenDeg, this.zoom, startPanX, startPanY);
      const sx = (sw / rect.width) * fit.totalScale * (this.isMirrored ? -1 : 1);
      const sy = (sh / rect.height) * fit.totalScale * (this.flipY ? -1 : 1);
      const clamped = clampPan(effW, effH, sw, sh, this.straightenDeg, this.zoom, startPanX - dx * sx, startPanY - dy * sy);
      this.panX = clamped.panX;
      this.panY = clamped.panY;
      this.dirty = true;
      this.renderPreview();
    });
    const finish = (e) => {
      if (!pointers.delete(e.pointerId)) return;
      if (pointers.size) {
        const [remaining] = pointers.values();
        startX = remaining.clientX;
        startY = remaining.clientY;
        startPanX = this.panX;
        startPanY = this.panY;
        return;
      }
      stage.classList.remove('is-dragging');
      if (e.type === 'pointerup' && !moved && this.stream) {
        this._tapFocus(e, stage);
      }
    };
    listen(stage, 'pointerup', finish);
    listen(stage, 'pointercancel', finish);
    listen(stage, 'lostpointercapture', finish);
    listen(stage, 'dblclick', () => {
      if (this.reviewUrl || !this.isRunning) return;
      this.panX = this.panY = 0;
      this.zoom = 1;
      this.dirty = true;
      this.sync();
      this.toast('构图已居中复位');
    });
    listen(stage, 'wheel', (e) => {
      if (this.reviewUrl || !this.isRunning) return;
      e.preventDefault();
      const next = clamp(this.zoom * (e.deltaY < 0 ? 1.08 : 0.92), 1, 3);
      if (Math.abs(next - this.zoom) > 0.002) {
        this.zoom = Math.round(next * 50) / 50;
        this.dirty = true;
        this.sync();
      }
    }, { passive: false });
  }

  _tapFocus(e, stage) {
    const rect = stage.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / rect.width, 0.05, 0.95);
    const ny = clamp((e.clientY - rect.top) / rect.height, 0.05, 0.95);
    const reticle = byId('focus-reticle');
    if (reticle) {
      reticle.style.left = nx * 100 + '%';
      reticle.style.top = ny * 100 + '%';
      reticle.hidden = false;
      reticle.animate?.([
        { transform: 'translate(-50%, -50%) scale(1.38)', opacity: 0.4 },
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
      ], { duration: 180, easing: 'ease-out' });
      clearTimeout(this.focusTimer);
      this.focusTimer = setTimeout(() => { reticle.hidden = true; }, 1100);
    }
    this.applyTrackConstraint({ pointsOfInterest: [{ x: nx, y: ny }] });
  }

  _bindSplitHandle(listen) {
    const handle = byId('split-handle');
    const stage = byId('stage');
    if (!handle || !stage) return;
    let dragging = null;
    const setPos = (clientX) => {
      const rect = stage.getBoundingClientRect();
      if (!rect.width) return;
      this.splitPos = clamp((clientX - rect.left) / rect.width, 0.05, 0.95);
      handle.style.left = this.splitPos * 100 + '%';
      handle.setAttribute('aria-valuenow', String(Math.round(this.splitPos * 100)));
      this.dirty = true;
      this.renderPreview();
    };
    listen(handle, 'pointerdown', (e) => {
      e.stopPropagation();
      dragging = e.pointerId;
      handle.setPointerCapture?.(dragging);
    });
    listen(handle, 'pointermove', (e) => {
      if (e.pointerId === dragging) setPos(e.clientX);
    });
    const end = (e) => {
      if (e.pointerId !== dragging) return;
      handle.releasePointerCapture?.(dragging);
      dragging = null;
    };
    listen(handle, 'pointerup', end);
    listen(handle, 'pointercancel', end);
    listen(handle, 'keydown', (e) => {
      const change = { ArrowLeft: -0.04, ArrowRight: 0.04, ArrowUp: 0.04, ArrowDown: -0.04, Home: -1, End: 1 }[e.key];
      if (change) {
        e.preventDefault();
        this.splitPos = clamp(this.splitPos + change, 0.05, 0.95);
        handle.style.left = this.splitPos * 100 + '%';
        handle.setAttribute('aria-valuenow', String(Math.round(this.splitPos * 100)));
        this.dirty = true;
        this.renderPreview();
      }
    });
  }

  _bindCurveCanvas(listen) {
    const canvas = byId('curve-canvas');
    if (!canvas) return;
    // Numeric equivalents keep fine adjustments available without dragging.
    const controls = byId('curve-controls');
    if (controls) {
      const points = ['黑点', '暗部', '中间调', '亮部', '白点'];
      controls.replaceChildren(...points.map((label, i) => {
        const slider = el('input', { type: 'range', id: 'curve-at-' + i, min: '0', max: '100', step: '1', 'aria-label': label });
        let dragging = false;
        listen(slider, 'input', () => {
          if (!dragging) this._pushHistory();
          dragging = true;
          this.grade.curve[i] = Number(slider.value) / 100;
          this.dirty = true;
          this.drawCurve();
          this.renderPreview();
        });
        listen(slider, 'change', () => { dragging = false; this.sync(); this.updateHistogram(true); });
        return el('label', { for: slider.id }, label, slider, el('span', { id: 'curve-value-' + i, 'aria-hidden': 'true' }));
      }));
    }
    const pad = 10;
    const coords = (e) => {
      const r = canvas.getBoundingClientRect();
      return {
        nx: clamp((e.clientX - r.left - pad) / Math.max(1, r.width - pad * 2), 0, 1),
        ny: clamp(1 - (e.clientY - r.top - pad) / Math.max(1, r.height - pad * 2), 0, 1),
      };
    };
    listen(canvas, 'pointerdown', (e) => {
      const { nx } = coords(e);
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < 5; i++) {
        const d = Math.abs(CURVE_X[i] - nx);
        if (d < bestD) { bestD = d; best = i; }
      }
      this.dragCurveIdx = best;
      this._pushHistory();
      canvas.setPointerCapture?.(e.pointerId);
      const { ny } = coords(e);
      this.grade.curve[best] = Math.round(ny * 100) / 100;
      this.dirty = true;
      this.drawCurve();
      this.renderPreview();
    });
    listen(canvas, 'pointermove', (e) => {
      if (this.dragCurveIdx < 0) return;
      const { ny } = coords(e);
      this.grade.curve[this.dragCurveIdx] = Math.round(ny * 100) / 100;
      this.dirty = true;
      this.drawCurve();
      this.renderPreview();
    });
    const end = (e) => {
      if (this.dragCurveIdx < 0) return;
      canvas.releasePointerCapture?.(e.pointerId);
      this.dragCurveIdx = -1;
      this.updateHistogram(true);
    };
    listen(canvas, 'pointerup', end);
    listen(canvas, 'pointercancel', end);
    listen(canvas, 'dblclick', () => {
      this._pushHistory();
      this.grade.curve = [...DEFAULT_CURVE];
      this.dirty = true;
      this.drawCurve();
      this.renderPreview();
      this.updateHistogram(true);
    });
  }

  _pushHistory() {
    this.gradeHistory.push({ lookIndex: this.lookIndex, grade: cloneGrade(this.grade) });
    if (this.gradeHistory.length > 20) this.gradeHistory.shift();
    const undoBtn = byId('btn-undo-grade');
    if (undoBtn) undoBtn.disabled = !this.gradeHistory.length;
  }

  undoGrade() {
    const prev = this.gradeHistory.pop();
    if (!prev) return;
    this.lookIndex = prev.lookIndex;
    this.grade = cloneGrade(prev.grade);
    this.dirty = true;
    this.sync();
  }

  applyAutoTone() {
    const src = this.activeSource;
    if (!src || !this.isRunning) return;
    const raw = this._sampleSourceHistogram(src, true);
    if (!raw) return;
    this._pushHistory();
    this.grade = computeAutoGrade(raw, this.grade.strength);
    this.dirty = true;
    this.sync();
    this.toast('已根据画面光影自动平衡');
  }

  resetGeometry() {
    this.rotate90 = 0;
    this.straightenDeg = 0;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.isMirrored = false;
    this.flipY = false;
    this.swapRatio = false;
    this.dirty = true;
    this.sync();
  }

  async toggleLevel() {
    const session = this.session;
    if (this.levelActive) {
      this.levelActive = false;
      this._stopLevel();
      this.sync();
      return;
    }
    if (typeof DeviceOrientationEvent === 'undefined') {
      this.toast('当前设备不支持电子水平仪');
      return;
    }
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') {
          this.toast('未授予方向传感器权限');
          return;
        }
      } catch {
        this.toast('无法启用电子水平仪');
        return;
      }
    }
    if (this.session !== session || !this.isRunning || this.reviewUrl || document.hidden) return;
    this.levelActive = true;
    this._onOrient = (ev) => {
      const tilt = Number.isFinite(ev.gamma) ? ev.gamma : 0;
      const el = byId('level-indicator');
      if (!el) return;
      const clamped = clamp(tilt, -45, 45);
      el.firstElementChild.style.transform = `rotate(${-clamped.toFixed(1)}deg)`;
      const isLevel = Math.abs(clamped) <= 0.9;
      el.classList.toggle('is-level', isLevel);
      el.lastElementChild.textContent = isLevel ? '0.0°' : `${clamped > 0 ? '+' : ''}${clamped.toFixed(1)}°`;
    };
    window.addEventListener('deviceorientation', this._onOrient);
    this.sync();
  }

  _stopLevel() {
    if (this._onOrient) {
      globalThis.window?.removeEventListener?.('deviceorientation', this._onOrient);
      this._onOrient = null;
    }
  }

  async startCamera(switching = false) {
    if (this.isRunning || this.isStarting) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.status('请用支持摄像头的浏览器通过 HTTPS 打开，或导入照片 / 试调样片。');
      return;
    }
    const session = ++this.session;
    this.isStarting = true;
    this.status('请允许浏览器访问摄像头。');
    this.sync();
    try {
      const videoConstraint = {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      };
      if (this.deviceId && !switching) {
        videoConstraint.deviceId = { exact: this.deviceId };
      } else {
        videoConstraint.facingMode = switching ? { exact: this.facingMode } : { ideal: this.facingMode };
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: false });
      if (session !== this.session) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;
      const track = stream.getTracks()[0];
      this.facingMode = track.getSettings?.().facingMode || this.facingMode;
      this.deviceId = track.getSettings?.().deviceId || '';
      this.exif = {
        make: 'TRUEVIEW',
        model: this.facingMode === 'environment' ? 'REAR LENS' : 'FRONT LENS',
        dateTime: new Date().toISOString().replace('T', ' ').replace(/-/g, ':').slice(0, 19),
      };
      track.onended = () => {
        if (session !== this.session) return;
        this.disconnect();
        this.status('摄像头已断开，请重新连接。');
      };
      this.video.onerror = () => {
        if (session === this.session) this.handleError(this.video.error);
      };
      this.video.onloadedmetadata = async () => {
        if (session !== this.session) return;
        this.video.onloadedmetadata = null;
        try {
          await this.video.play();
          if (session !== this.session) return;
          this.isStarting = false;
          this.isRunning = true;
          this.status('');
          this._inspectHardwareCapabilities(track);
          this.dirty = true;
          this.sync();
          this.refreshFilmThumbnails();
          this._scheduleLoop();
          if (this.singleCamera) this.toast('仅检测到一个可用镜头');
          this.singleCamera = false;
        } catch (error) {
          if (session === this.session) this.handleError(error);
        }
      };
      this.video.srcObject = stream;
    } catch (error) {
      if (session !== this.session) return;
      this.deviceId = '';
      this.handleError(error);
      if (switching && error.name === 'OverconstrainedError') {
        this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
        this.singleCamera = true;
        await this.startCamera();
      }
    }
  }

  async _inspectHardwareCapabilities(track) {
    const activeTrack = () => this.stream?.getTracks().includes(track);
    const caps = track?.getCapabilities?.() || {};
    const settings = track?.getSettings?.() || {};
    let hasAny = false;
    const setupRange = (rowId, slId, valId, range, current, fmt) => {
      const row = byId(rowId);
      const sl = byId(slId);
      if (!row || !sl) return;
      if (range && Number.isFinite(range.min) && Number.isFinite(range.max) && range.max > range.min) {
        row.hidden = false;
        sl.min = String(range.min);
        sl.max = String(range.max);
        sl.step = String(range.step || (range.max - range.min) / 20);
        sl.value = String(Number.isFinite(current) ? current : range.min);
        const text = fmt(Number(sl.value));
        const out = byId(valId);
        if (out) out.textContent = text;
        syncSlider(sl, text);
        hasAny = true;
      } else {
        row.hidden = true;
      }
    };
    setupRange('hw-zoom-row', 'sl-hw-zoom', 'val-hw-zoom', caps.zoom, settings.zoom, (v) => v.toFixed(1) + '×');
    setupRange('hw-ev-row', 'sl-hw-ev', 'val-hw-ev', caps.exposureCompensation, settings.exposureCompensation, (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} EV`);
    setupRange('hw-iso-row', 'sl-hw-iso', 'val-hw-iso', caps.iso, settings.iso, (v) => String(Math.round(v)));

    const torchBtn = byId('btn-torch');
    if (torchBtn) {
      torchBtn.hidden = !caps.torch;
      torchBtn.setAttribute('aria-pressed', 'false');
      torchBtn.textContent = '补光灯：关';
      if (caps.torch) hasAny = true;
    }

    const selectRow = byId('camera-select-row');
    const select = byId('camera-select');
    if (selectRow && select && navigator.mediaDevices?.enumerateDevices) {
      try {
        const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        if (!activeTrack()) return;
        if (cams.length >= 2) {
          const opts = cams.map((cam, idx) => {
            const o = document.createElement('option');
            o.value = cam.deviceId;
            o.textContent = cam.label || `镜头 ${idx + 1}`;
            if (cam.deviceId === this.deviceId) o.selected = true;
            return o;
          });
          select.replaceChildren(...opts);
          selectRow.hidden = false;
          hasAny = true;
        } else {
          selectRow.hidden = true;
        }
      } catch {
        selectRow.hidden = true;
      }
    }

    if (!activeTrack()) return;
    const lensTab = byId('tab-lens');
    if (lensTab) lensTab.hidden = !hasAny;
    if (!hasAny && this.activeTab === 'lens') {
      this.activeTab = 'film';
      this.sync();
    }
  }

  async applyTrackConstraint(advanced) {
    const track = this.stream?.getTracks?.()[0];
    if (!track?.applyConstraints) return;
    try {
      await track.applyConstraints({ advanced: [advanced] });
      const s = track.getSettings?.() || {};
      if ('zoom' in advanced && byId('val-hw-zoom')) {
        const t = (s.zoom ?? advanced.zoom).toFixed(1) + '×';
        byId('val-hw-zoom').textContent = t;
        syncSlider(byId('sl-hw-zoom'), t);
      }
      if ('exposureCompensation' in advanced && byId('val-hw-ev')) {
        const v = s.exposureCompensation ?? advanced.exposureCompensation;
        const t = `${v >= 0 ? '+' : ''}${v.toFixed(1)} EV`;
        byId('val-hw-ev').textContent = t;
        syncSlider(byId('sl-hw-ev'), t);
      }
      if ('iso' in advanced && byId('val-hw-iso')) {
        const t = String(Math.round(s.iso ?? advanced.iso));
        byId('val-hw-iso').textContent = t;
        syncSlider(byId('sl-hw-iso'), t);
      }
    } catch {
      // Silently ignore unsupported constraint combinations
    }
  }

  async toggleTorch() {
    const btn = byId('btn-torch');
    if (!btn || btn.hidden) return;
    const next = btn.getAttribute('aria-pressed') !== 'true';
    await this.applyTrackConstraint({ torch: next });
    btn.setAttribute('aria-pressed', String(next));
    btn.textContent = next ? '补光灯：开' : '补光灯：关';
  }

  async openSample(index = 0) {
    this.stopCamera();
    const session = this.session;
    const url = new URL('../sample.webp', import.meta.url).href;
    this.fileUrl = url;
    this.isOwnedFileUrl = false;
    this.exif = { ...SAMPLE_EXIF };
    this.image.src = url;
    try {
      await this.image.decode();
      if (session !== this.session) return;
      this.resetGeometry();
      this.lookIndex = index;
      this.isRunning = true;
      this.preview?.invalidateSource();
      this.dirty = true;
      this.sync();
      this.refreshFilmThumbnails();
      this.updateHistogram(true);
      this.mainBtn?.focus({ preventScroll: true });
    } catch {
      if (session !== this.session) return;
      this.stopCamera();
      this.status('无法载入样片，请导入本地照片。');
    }
  }

  async openFile(file) {
    // Decode the replacement before discarding the image being edited. An
    // invalid file, or a late decode after another selection, must be harmless.
    const attempt = ++this.importNumber;
    const prior = this.session;
    const url = URL.createObjectURL(file);
    if ((this.isRunning && this.fileUrl) || this.reviewUrl) {
      const probe = new Image();
      probe.src = url;
      try {
        await probe.decode();
      } catch {
        URL.revokeObjectURL(url);
        if (attempt === this.importNumber && prior === this.session) {
          this.toast('无法读取这张图片，已保留当前照片。请尝试 JPEG、PNG 或 WebP。');
        }
        return;
      }
      if (attempt !== this.importNumber || prior !== this.session) {
        URL.revokeObjectURL(url);
        return;
      }
    }
    this.stopCamera();
    const session = this.session;
    this.fileUrl = url;
    this.isOwnedFileUrl = true;
    this.exif = null;
    if (typeof file.slice === 'function') {
      try {
        const buf = await file.slice(0, 196608).arrayBuffer();
        if (session === this.session) this.exif = parseExif(buf);
      } catch { /* ignore EXIF read failure */ }
    }
    // A second import can finish reading EXIF before the first one.
    if (session !== this.session) return;
    this.image.src = url;
    try {
      await this.image.decode();
      if (session !== this.session) return;
      this.resetGeometry();
      this.isRunning = true;
      this.preview?.invalidateSource();
      this.dirty = true;
      this.sync();
      this.refreshFilmThumbnails();
      this.updateHistogram(true);
      this.mainBtn?.focus({ preventScroll: true });
    } catch {
      if (session !== this.session) return;
      this.stopCamera();
      this.status('无法读取这张图片，请尝试 JPEG、PNG 或 WebP 文件。');
    }
  }

  disconnect() {
    this.cancelTimer();
    this._stopLoop();
    this._stopLevel();
    this.levelActive = false;
    this.screenAwake?.setWanted(false);
    if (this.fileUrl) {
      this.sync();
      return;
    }
    this.session++;
    this.encoding = false;
    this._releaseCapture();
    this.status('');
    this.sync();
  }

  _releaseCapture() {
    this.isStarting = this.isRunning = false;
    for (const track of this.stream?.getTracks() || []) {
      track.onended = null;
      track.stop();
    }
    this.stream = null;
    if (this.video) {
      this.video.onloadedmetadata = this.video.onerror = null;
      this.video.srcObject = null;
    }
    const lensTab = byId('tab-lens');
    if (lensTab) lensTab.hidden = true;
    if (this.activeTab === 'lens') this.activeTab = 'film';
  }

  stopCamera() {
    this.releaseReview();
    if (this.fileUrl) {
      if (this.isOwnedFileUrl) URL.revokeObjectURL(this.fileUrl);
      this.image?.removeAttribute('src');
      this.fileUrl = null;
      this.isOwnedFileUrl = false;
    }
    this.exif = null;
    this.drawerOpen = false;
    this.panelAssist = false;
    this.fromRoll = false;
    this.compare = false;
    this.disconnect();
  }

  async flipCamera() {
    if (!this.stream || this.reviewUrl) return;
    this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
    this.deviceId = '';
    this.stopCamera();
    await this.startCamera(true);
  }

  handleError(error) {
    this.stopCamera();
    this.status(cameraMessage(error));
  }

  toggleMirror() {
    if (!this.isRunning) return;
    this.isMirrored = !this.isMirrored;
    this.audio.playDetent();
    this.dirty = true;
    this.sync();
  }

  cycleLook() {
    this.lookIndex = (this.lookIndex + 1) % LOOKS.length;
    this.audio.playDetent();
    this.dirty = true;
    this.sync();
  }

  cycleGrid() {
    this.gridIndex = (this.gridIndex + 1) % GRIDS.length;
    this.audio.playDetent();
    this.sync();
  }

  get activeSource() {
    return this.fileUrl ? this.image : this.video;
  }

  get effectiveSourceSize() {
    const src = this.activeSource;
    const rawW = src ? (this.fileUrl ? src.naturalWidth : src.videoWidth) || 0 : 0;
    const rawH = src ? (this.fileUrl ? src.naturalHeight : src.videoHeight) || 0 : 0;
    const turns = ((Math.round(this.rotate90 / 90) % 4) + 4) % 4;
    return turns % 2 ? { effW: rawH, effH: rawW } : { effW: rawW, effH: rawH };
  }

  get crop() {
    if (this.reviewUrl && this.reviewCrop) return this.reviewCrop;
    const { effW, effH } = this.effectiveSourceSize;
    return frameFor(effW, effH, this.ratioIndex, this.swapRatio);
  }

  // Reuse the darkroom's actual radio group in portrait letterboxing. Never
  // shrink the photo to make space for it, or create a second set of inputs.
  _fitFilmShelf(workspace, w, h) {
    const grid = byId('film-grid');
    const shelf = byId('film-shelf');
    const pane = byId('pane-film');
    if (!grid || !shelf || !pane) return;
    const showing = grid.parentElement === shelf;
    const free = workspace.clientHeight + (showing ? shelf.offsetHeight + 6 : 0);
    const quick = !this.reviewUrl && this.isRunning && !this.drawerOpen && w > 0 && h > 0 &&
      getComputedStyle(workspace).getPropertyValue('--quick-film').trim() === '1' &&
      free - (workspace.clientWidth - 10) * h / w >= 128;
    if (quick !== showing) {
      if (quick) shelf.append(grid);
      else pane.prepend(grid);
    }
    if (!quick) return;
    const current = grid.querySelector('[aria-checked="true"]');
    if (!current) return;
    const box = current.getBoundingClientRect();
    const view = grid.getBoundingClientRect();
    if (box.left < view.left || box.right > view.right) {
      grid.scrollLeft += box.left - view.left + (box.width - view.width) / 2;
    }
  }

  fit() {
    const workspace = byId('workspace');
    const stage = byId('stage');
    if (!workspace || !stage || byId('studio-shell')?.hidden) return;
    let w = 0;
    let h = 0;
    if (this.reviewUrl && this.reviewMeta?.width && this.reviewMeta?.height) {
      w = this.reviewMeta.width;
      h = this.reviewMeta.height;
    } else {
      const c = this.crop;
      w = c.sw;
      h = c.sh;
    }
    if (!w || !h) return;
    this._fitFilmShelf(workspace, w, h);
    const pad = workspace.clientWidth < 500 ? 10 : 20;
    const availW = Math.max(1, workspace.clientWidth - pad);
    const availH = Math.max(1, workspace.clientHeight - pad);
    const scale = Math.min(availW / w, availH / h);
    const dw = Math.max(1, Math.round(w * scale));
    const dh = Math.max(1, Math.round(h * scale));
    stage.style.width = dw + 'px';
    stage.style.height = dh + 'px';
    this._stageW = dw;
    this._stageH = dh;

    const dims = byId('dimensions');
    if (dims) dims.textContent = `${this.crop.sw} × ${this.crop.sh}`;
    this._drawGridOverlay(dw, dh);
    if (!this.reviewUrl) this.renderPreview();
  }

  _drawGridOverlay(w, h) {
    const svg = byId('grid-overlay');
    if (!svg) return;
    const mode = this.reviewUrl ? 'off' : GRIDS[this.gridIndex].id;
    svg.dataset.mode = mode;
    if (mode === 'off') {
      svg.replaceChildren();
      return;
    }
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const nodes = [];
    const line = (x1, y1, x2, y2, cls = '') => {
      const el = svgEl('line', { x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1) });
      if (cls) el.setAttribute('class', cls);
      nodes.push(el);
    };

    if (mode === 'thirds') {
      line(w / 3, 0, w / 3, h);
      line((2 * w) / 3, 0, (2 * w) / 3, h);
      line(0, h / 3, w, h / 3);
      line(0, (2 * h) / 3, w, (2 * h) / 3);
    } else if (mode === 'cross') {
      line(w / 2, h * 0.14, w / 2, h * 0.86);
      line(w * 0.14, h / 2, w * 0.86, h / 2);
      const c = svgEl('circle', { cx: (w / 2).toFixed(1), cy: (h / 2).toFixed(1), r: Math.max(8, Math.min(w, h) * 0.035).toFixed(1), class: 'guide-accent' });
      c.setAttribute('fill', 'none');
      c.setAttribute('stroke', 'rgba(240,192,112,0.72)');
      nodes.push(c);
    } else if (mode === 'golden') {
      const phi = 0.381966;
      line(w * phi, 0, w * phi, h, 'guide-accent');
      line(w * (1 - phi), 0, w * (1 - phi), h, 'guide-accent');
      line(0, h * phi, w, h * phi, 'guide-accent');
      line(0, h * (1 - phi), w, h * (1 - phi), 'guide-accent');
    } else if (mode === 'spiral') {
      let x = 0, y = 0, rw = w, rh = h;
      let d = `M 0 ${h.toFixed(1)}`;
      for (let i = 0; i < 6; i++) {
        const dir = i % 4;
        if (dir === 0) {
          const s = rw * 0.618;
          d += ` Q ${x.toFixed(1)} ${y.toFixed(1)} ${(x + s).toFixed(1)} ${y.toFixed(1)}`;
          line(x + s, y, x + s, y + rh);
          x += s; rw -= s;
        } else if (dir === 1) {
          const s = rh * 0.618;
          d += ` Q ${(x + rw).toFixed(1)} ${y.toFixed(1)} ${(x + rw).toFixed(1)} ${(y + s).toFixed(1)}`;
          line(x, y + s, x + rw, y + s);
          y += s; rh -= s;
        } else if (dir === 2) {
          const s = rw * 0.618;
          d += ` Q ${(x + rw).toFixed(1)} ${(y + rh).toFixed(1)} ${(x + rw - s).toFixed(1)} ${(y + rh).toFixed(1)}`;
          line(x + rw - s, y, x + rw - s, y + rh);
          rw -= s;
        } else {
          const s = rh * 0.618;
          d += ` Q ${x.toFixed(1)} ${(y + rh).toFixed(1)} ${x.toFixed(1)} ${(y + rh - s).toFixed(1)}`;
          line(x, y + rh - s, x + rw, y + rh - s);
          rh -= s;
        }
      }
      nodes.push(svgEl('path', { d, class: 'guide-accent' }));
    } else if (mode === 'diagonal') {
      line(0, 0, w, h);
      line(w, 0, 0, h);
      const sq = Math.min(w, h);
      line(0, 0, sq, sq, 'guide-accent');
      line(w, 0, w - sq, sq, 'guide-accent');
      line(0, h, sq, h - sq, 'guide-accent');
      line(w, h, w - sq, h - sq, 'guide-accent');
    } else if (mode === 'cinema') {
      const target = 2.39;
      if (w / h > target) {
        const bw = (w - h * target) * 0.5;
        nodes.push(svgEl('rect', { x: 0, y: 0, width: bw, height: h, class: 'guide-mask' }));
        nodes.push(svgEl('rect', { x: w - bw, y: 0, width: bw, height: h, class: 'guide-mask' }));
        line(bw, 0, bw, h, 'guide-accent');
        line(w - bw, 0, w - bw, h, 'guide-accent');
      } else {
        const bh = (h - w / target) * 0.5;
        nodes.push(svgEl('rect', { x: 0, y: 0, width: w, height: bh, class: 'guide-mask' }));
        nodes.push(svgEl('rect', { x: 0, y: h - bh, width: w, height: bh, class: 'guide-mask' }));
        line(0, bh, w, bh, 'guide-accent');
        line(0, h - bh, w, h - bh, 'guide-accent');
      }
    }
    svg.replaceChildren(...nodes);
  }

  renderPreview(now = 0) {
    if (!this.preview || !this.isRunning || this.reviewUrl) return;
    const src = this.activeSource;
    const crop = this.crop;
    if (!src || !crop.sw || !crop.sh) return;
    const look = LOOKS[this.lookIndex];
    this.preview.render(src, {
      crop,
      mirrored: this.isMirrored,
      flipY: this.flipY,
      rotate90: this.rotate90,
      straightenDeg: this.straightenDeg,
      zoom: this.zoom,
      panX: this.panX,
      panY: this.panY,
      lookId: look.id,
      grade: this.grade,
      splitX: this.compare ? this.splitPos : -1,
      zebra: this.zebra,
      peaking: this.peaking,
      time: this.reduceMotion ? 0 : now * 0.001,
      isVideo: Boolean(this.stream),
      displayW: this._stageW || 640,
      displayH: this._stageH || 480,
    });
    this.dirty = false;
  }

  _needsLoop() {
    if (!this.preview || typeof requestAnimationFrame !== 'function') return false;
    if (!this.isRunning || this.reviewUrl || document.hidden) return false;
    return Boolean(this.stream || (this.zebra && !this.reduceMotion));
  }

  _scheduleLoop() {
    if (!this._needsLoop()) {
      this._stopLoop();
      return;
    }
    if (this.rafId !== null) return;
    const step = (now) => {
      this.rafId = null;
      if (!this._needsLoop()) return;
      this.renderPreview(now);
      if (this.stream && this.showHist && now - this.lastHistAt > 180) {
        this.lastHistAt = now;
        this.updateHistogram(false);
      }
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  _stopLoop() {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
  }

  _sampleSourceHistogram(src, rawOnly = false) {
    const crop = this.crop;
    if (!src || !crop.sw || !crop.sh) return null;
    const sample = renderGradedCanvas(
      src,
      crop,
      this.isMirrored,
      rawOnly ? 'natural' : LOOKS[this.lookIndex].id,
      {
        grade: rawOnly ? DEFAULT_GRADE : this.grade,
        flipY: this.flipY,
        rotate90: this.rotate90,
        straightenDeg: this.straightenDeg,
        zoom: this.zoom,
        panX: this.panX,
        panY: this.panY,
        maxEdge: 160,
      }
    );
    const ctx = sample.getContext('2d', { willReadFrequently: true });
    const data = ctx.getImageData(0, 0, sample.width, sample.height).data;
    sample.width = 0;
    return computeHistogram(data, 64);
  }

  updateHistogram(force = false) {
    if (!this.isRunning || this.reviewUrl || (!this.showHist && this.activeTab !== 'tone')) return;
    if (!force && !byId('hist-canvas')) return;
    const src = this.activeSource;
    if (!src) return;
    const hist = this._sampleSourceHistogram(src, false);
    if (!hist) return;
    this.lastHist = hist;
    this._drawHistogram(hist);
    if (this.activeTab === 'tone') this.drawCurve();
  }

  _drawHistogram(hist) {
    const canvas = byId('hist-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle zone-system vertical guides
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75]) {
      const x = Math.round(w * frac) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    const peak = Math.max(1, hist.maxBin);
    const drawChannel = (arr, color, fill) => {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < hist.bins; i++) {
        const x = (i / (hist.bins - 1)) * w;
        const y = h - clamp(arr[i] / peak, 0, 1) * (h - 3);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    };

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    drawChannel(hist.r, 'rgba(239,106,91,0.7)', 'rgba(239,106,91,0.22)');
    drawChannel(hist.g, 'rgba(116,214,158,0.7)', 'rgba(116,214,158,0.22)');
    drawChannel(hist.b, 'rgba(112,186,245,0.7)', 'rgba(112,186,245,0.22)');
    ctx.restore();
    drawChannel(hist.luma, 'rgba(246,240,224,0.86)', 'rgba(246,240,224,0.14)');

    const lowDot = byId('clip-low');
    const highDot = byId('clip-high');
    const readout = byId('hist-readout');
    if (lowDot) {
      lowDot.classList.toggle('is-hot', hist.clipLowPct >= 1.5);
      lowDot.title = `暗部死黑 ${hist.clipLowPct.toFixed(1)}%`;
    }
    if (highDot) {
      highDot.classList.toggle('is-hot', hist.clipHighPct >= 1.0);
      highDot.title = `高光溢白 ${hist.clipHighPct.toFixed(1)}%`;
    }
    if (readout) {
      const pct = Math.round((hist.meanL / 255) * 100);
      readout.textContent = `L ${pct}%`;
    }
  }

  drawCurve() {
    const canvas = byId('curve-canvas');
    if (!canvas) return;
    for (const [i, value] of this.grade.curve.entries()) {
      const slider = byId('curve-at-' + i);
      const percent = String(Math.round(value * 100));
      if (slider && slider.getAttribute('aria-valuetext') !== percent + '%') {
        slider.value = percent;
        syncSlider(slider, percent + '%');
        byId('curve-value-' + i).textContent = percent + '%';
      }
    }
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const pad = 10;
    const iw = w - pad * 2;
    const ih = h - pad * 2;
    ctx.clearRect(0, 0, w, h);

    // Subtle faint histogram backdrop
    if (this.lastHist) {
      const hist = this.lastHist;
      ctx.beginPath();
      ctx.moveTo(pad, pad + ih);
      for (let i = 0; i < hist.bins; i++) {
        const x = pad + (i / (hist.bins - 1)) * iw;
        const y = pad + ih - clamp(hist.luma[i] / hist.maxBin, 0, 1) * ih * 0.85;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(pad + iw, pad + ih);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fill();
    }

    // Grid & diagonal reference
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const f = i / 4;
      ctx.beginPath();
      ctx.moveTo(pad + iw * f, pad);
      ctx.lineTo(pad + iw * f, pad + ih);
      ctx.moveTo(pad, pad + ih * f);
      ctx.lineTo(pad + iw, pad + ih * f);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(pad, pad + ih);
    ctx.lineTo(pad + iw, pad);
    ctx.stroke();
    ctx.setLineDash([]);

    // Monotonic spline curve
    const lut = buildToneCurveLut(this.grade.curve);
    ctx.strokeStyle = '#f0c070';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 256; i += 2) {
      const x = pad + (i / 255) * iw;
      const y = pad + (1 - lut[i]) * ih;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Control handles
    for (let i = 0; i < 5; i++) {
      const x = pad + CURVE_X[i] * iw;
      const y = pad + (1 - this.grade.curve[i]) * ih;
      ctx.beginPath();
      ctx.arc(x, y, this.dragCurveIdx === i ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = this.dragCurveIdx === i ? '#f0c070' : '#0f1218';
      ctx.fill();
      ctx.strokeStyle = '#f6e7c5';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  refreshFilmThumbnails() {
    if (!this.filmThumbCanvases.size || !this.isRunning) return;
    const src = this.activeSource;
    const crop = this.crop;
    if (!src || !crop.sw || !crop.sh) return;
    const base = renderGradedCanvas(src, crop, this.isMirrored, 'natural', {
      flipY: this.flipY, rotate90: this.rotate90, maxEdge: 96,
    });
    const baseCrop = { sx: 0, sy: 0, sw: base.width, sh: base.height };
    for (const look of LOOKS) {
      const target = this.filmThumbCanvases.get(look.id);
      if (!target) continue;
      const rendered = renderGradedCanvas(base, baseCrop, false, look.id, { maxEdge: 96 });
      const ctx = target.getContext('2d');
      ctx.clearRect(0, 0, target.width, target.height);
      const s = Math.max(target.width / rendered.width, target.height / rendered.height);
      const dw = rendered.width * s;
      const dh = rendered.height * s;
      ctx.drawImage(rendered, (target.width - dw) * 0.5, (target.height - dh) * 0.5, dw, dh);
      rendered.width = 0;
    }
    base.width = 0;
  }

  shutter() {
    if (this.timer) return this.cancelTimer();
    if (this.encoding || this.reviewUrl || !this.isRunning) return;
    let remaining = DELAYS[this.delayIndex];
    if (!remaining || this.fileUrl) return this.takePhoto();
    const counter = byId('countdown');
    counter.hidden = false;
    counter.textContent = String(remaining);
    this.audio.playTick(remaining === 1);
    this.timer = setInterval(() => {
      remaining--;
      counter.textContent = String(remaining);
      if (!remaining) {
        this.cancelTimer();
        this.takePhoto();
      } else {
        this.audio.playTick(remaining === 1);
      }
    }, 1000);
    this.sync();
  }

  cancelTimer() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    const c = byId('countdown');
    if (c) c.hidden = true;
    this.sync();
  }

  _encodeOptions() {
    return {
      grade: this.grade,
      flipY: this.flipY,
      rotate90: this.rotate90,
      straightenDeg: this.straightenDeg,
      zoom: this.zoom,
      panX: this.panX,
      panY: this.panY,
      frameId: this.frameId,
      exif: this.exif,
      caption: this.caption,
      frameNo: this.frameCounter,
      format: this.formatId,
      quality: this.quality,
      withMeta: true,
      withBase: true,
    };
  }

  _loadBlobImage(blob) {
    return new Promise((resolve, reject) => {
      if (!blob) {
        reject(new Error('missing blob'));
        return;
      }
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('无法解码图片'));
      };
      img.src = url;
    });
  }

  async _blobToPng(blob) {
    if (!blob) throw new Error('missing blob');
    if (blob.type === 'image/png') return blob;
    const img = await this._loadBlobImage(blob);
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    if (!w || !h) throw new Error('无效图片尺寸');
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    return new Promise((resolve, reject) => {
      canvas.toBlob((pngBlob) => {
        canvas.width = 0;
        if (pngBlob) resolve(pngBlob);
        else reject(new Error('PNG 转码失败'));
      }, 'image/png');
    });
  }

  async _blobToDataUrl(blob, maxBytes = 3_200_000) {
    let targetBlob = blob;
    if (targetBlob.size > maxBytes) {
      const img = await this._loadBlobImage(targetBlob);
      const maxEdge = 1920;
      const w = img.naturalWidth || img.width || 1;
      const h = img.naturalHeight || img.height || 1;
      const scale = Math.min(1, maxEdge / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      targetBlob = await new Promise((resolve, reject) => {
        canvas.toBlob((b) => {
          canvas.width = 0;
          if (b) resolve(b);
          else reject(new Error('压缩失败'));
        }, 'image/jpeg', 0.9);
      });
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取失败'));
      reader.readAsDataURL(targetBlob);
    });
  }

  async sendPhotoToTool(blob, target, href, filename = 'trueview-photo.jpg') {
    if (!blob) return false;
    try {
      const dataUrl = await this._blobToDataUrl(blob);
      if (handoffSend(target, { name: filename, dataUrl })) {
        globalThis.window.location.href = href;
        return true;
      }
      this.toast('照片体积较大或当前环境禁止会话传递，请先保存照片');
      return false;
    } catch {
      this.toast('跨工具发送失败，请先保存照片');
      return false;
    }
  }

  sendReviewToTool(target, href) {
    if (!this.reviewBlob) return Promise.resolve(false);
    const lookId = this.reviewEntry?.lookId || LOOKS[this.lookIndex]?.id || 'natural';
    const ext = this.reviewMeta?.format?.ext || 'jpg';
    return this.sendPhotoToTool(this.reviewBlob, target, href, `TrueView-${lookId}-${Date.now()}.${ext}`);
  }

  async takePhoto() {
    const crop = this.crop;
    if (!this.isRunning || this.encoding || this.reviewUrl || !crop.sw || !crop.sh) return;
    const session = this.session;
    this.encoding = true;
    this.drawerOpen = false;
    this.sync();
    try {
      const look = LOOKS[this.lookIndex];
      const frameNo = this.frameCounter;
      const res = await encodePhoto(this.activeSource, crop, this.isMirrored, look, this._encodeOptions());
      if (this.session !== session) return;
      const entry = this._appendToRoll(res.blob, res, {
        baseBlob: res.baseBlob || res.blob,
        frameId: this.frameId,
        exif: this.exif ? { ...this.exif } : null,
        caption: this.caption,
        frameNo,
      });
      this.fromRoll = false;
      this.reviewEntry = entry || null;
      this.reviewBaseBlob = res.baseBlob || res.blob;
      this._setReview(res.blob, crop, res);
      if (!this.fileUrl) {
        if (!this.reduceMotion) byId('flash')?.animate?.([{ background: 'rgba(255,255,255,0.92)' }, { background: 'transparent' }], 180);
        this.audio.playShutter();
      }
    } catch {
      this.toast('无法生成照片，请重试或选择较小的图片。');
    } finally {
      if (this.session === session) {
        this.encoding = false;
        this.sync();
        if (this.reviewUrl) byId('save')?.focus();
      }
    }
  }

  async reencodeReview(previousFrame = this.frameId) {
    if (!this.reviewCrop || this.encoding) return;
    const selectedBlob = this.reviewEntry?.baseBlob || this.reviewBaseBlob || this.reviewEntry?.blob || null;
    if (!selectedBlob && !this.activeSource) return;
    const session = this.session;
    const trigger = globalThis.document?.activeElement;
    this.encoding = true;
    this.sync();
    try {
      let res;
      if (selectedBlob) {
        const img = await this._loadBlobImage(selectedBlob);
        if (this.session !== session) return;
        const entry = this.reviewEntry;
        const look = LOOKS.find((l) => l.id === entry?.lookId) || LOOKS[this.lookIndex];
        res = await reframePhoto(img, look, {
          frameId: this.frameId,
          exif: entry ? entry.exif : this.exif,
          caption: entry ? entry.caption : this.caption,
          frameNo: entry?.frameNo || this.frameCounter,
          format: this.formatId,
          quality: this.quality,
          withMeta: true,
        });
      } else {
        const look = LOOKS[this.lookIndex];
        res = await encodePhoto(this.activeSource, this.reviewCrop, this.isMirrored, look, this._encodeOptions());
      }
      if (this.session !== session) return;
      this._setReview(res.blob, this.reviewCrop, res);
    } catch {
      if (session === this.session) {
        this.frameId = previousFrame;
        this.toast('切换画框失败，已保留原照片');
      }
    } finally {
      if (this.session === session) {
        this.encoding = false;
        this.sync();
        if (trigger?.matches?.('#review-frames button') && document.activeElement === document.body) {
          trigger.focus({ preventScroll: true });
        }
      }
    }
  }

  _setReview(blob, crop, meta) {
    if (this.reviewUrl) URL.revokeObjectURL(this.reviewUrl);
    this.reviewCrop = crop;
    this.reviewBlob = blob;
    this.reviewMeta = meta;
    this.reviewUrl = URL.createObjectURL(blob);
    const review = byId('review');
    if (review) review.src = this.reviewUrl;
    const save = byId('save');
    const look = LOOKS.find((l) => l.id === this.reviewEntry?.lookId) || LOOKS[this.lookIndex];
    const ext = meta?.format?.ext || 'jpg';
    if (save) {
      save.href = this.reviewUrl;
      save.download = `TrueView-${look.id}-${Date.now()}.${ext}`;
    }
    const sizeEl = byId('result-size');
    if (sizeEl) {
      const label = meta?.format?.label || 'JPEG';
      sizeEl.textContent = `${label} · ${meta.width} × ${meta.height} · ${formatBytes(blob.size)}`;
    }
    // Stop the hardware itself. Pausing rendering alone leaves the live camera
    // indicator on and the stream capturing while the user reviews a photo.
    this.cancelTimer();
    this._stopLoop();
    this._stopLevel();
    this.levelActive = false;
    this.drawerOpen = false;
    this.panelAssist = false;
    if (this.stream) this._releaseCapture();
    this._syncScreenAwake();
  }

  _appendToRoll(blob, meta, extra = {}) {
    const url = URL.createObjectURL(blob);
    const frameNo = extra.frameNo || this.frameCounter;
    const label = String(this.frameCounter++).padStart(2, '0') + 'A';
    const entry = {
      url,
      blob,
      baseBlob: extra.baseBlob || blob,
      label,
      meta,
      lookId: LOOKS[this.lookIndex].id,
      frameId: extra.frameId ?? this.frameId,
      exif: extra.exif !== undefined ? extra.exif : (this.exif ? { ...this.exif } : null),
      caption: extra.caption !== undefined ? extra.caption : this.caption,
      frameNo,
      isSample: Boolean(this.fileUrl && !this.isOwnedFileUrl),
    };
    this.roll.unshift(entry);
    while (this.roll.length > MAX_ROLL) {
      const old = this.roll.pop();
      URL.revokeObjectURL(old.url);
    }
    return entry;
  }

  openRollDialog() {
    const dialog = byId('roll-dialog');
    const grid = byId('roll-grid');
    if (!dialog || !grid || !this.roll.length) return;
    grid.replaceChildren(
      ...this.roll.map((entry) => {
        const ext = entry.meta?.format?.ext || 'jpg';
        const fileName = `TrueView-${entry.lookId || 'photo'}-${entry.label}.${ext}`;
        return el(
          'div',
          { className: 'roll-card' },
          el(
            'button',
            {
              type: 'button',
              className: 'roll-item',
              onClick: () => {
                closeDialog(dialog);
                this.fromRoll = true;
                this.reviewEntry = entry;
                this.reviewBaseBlob = entry.baseBlob || entry.blob;
                this.frameId = entry.frameId || 'none';
                this._setReview(entry.blob, { sx: 0, sy: 0, sw: entry.meta.width, sh: entry.meta.height }, entry.meta);
                this.sync();
                byId('save')?.focus();
              },
            },
            el('img', { src: entry.url, alt: `底片 ${entry.label}` }),
            el('span', null, `${entry.label} · ${entry.meta.format.label}`),
          ),
          el(
            'div',
            { className: 'roll-item-actions' },
            el('button', {
              type: 'button',
              className: 'mini-btn',
              title: '将此底片直送光影工坊',
              onClick: () => {
                closeDialog(dialog);
                this.sendPhotoToTool(entry.blob, 'pixel-lab', '../pixel-lab/', fileName);
              },
            }, '光影 ↗'),
            el('button', {
              type: 'button',
              className: 'mini-btn',
              title: '将此底片直送快印 PDF',
              onClick: () => {
                closeDialog(dialog);
                this.sendPhotoToTool(entry.blob, 'pdf-forge', '../pdf-forge/', fileName);
              },
            }, 'PDF ↗'),
          ),
        );
      }),
    );
    openDialog(dialog);
  }

  async copyReviewPhoto() {
    if (!this.reviewBlob || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      this.toast('当前浏览器不支持直接复制图片，请点击保存。');
      return;
    }
    try {
      const pngBlob = await this._blobToPng(this.reviewBlob);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      this.toast('照片已复制到剪贴板');
    } catch {
      this.toast('复制失败，请使用保存照片按钮');
    }
  }

  async shareReviewPhoto() {
    if (!this.reviewBlob) return;
    const ext = this.reviewMeta?.format?.ext || 'jpg';
    const file = new File([this.reviewBlob], `TrueView-${Date.now()}.${ext}`, { type: this.reviewBlob.type || 'image/jpeg' });
    const status = await shareContent({ title: 'TrueView 照片', files: [file] });
    if (status === 'unsupported') this.toast('当前浏览器不支持系统分享，请点击保存照片');
  }

  openRecipeDialog(mode) {
    const dialog = byId('recipe-dialog');
    const input = byId('recipe-input');
    const title = byId('recipe-dialog-title');
    const label = byId('recipe-field-label');
    if (!dialog || !input) return;
    this.recipeDialogMode = mode;
    if (mode === 'save') {
      title.textContent = '保存当前配方';
      label.textContent = '为当前胶片与调色参数命名';
      input.value = `${LOOKS[this.lookIndex].label} ${this.recipes.length + 1}`;
      input.placeholder = '例如：暮色京都';
    } else {
      title.textContent = '导入配方码';
      label.textContent = '粘贴朋友分享的 TrueView 配方 JSON';
      input.value = '';
      input.placeholder = '{"lookId":"classic","grade":{...}}';
    }
    openDialog(dialog);
    input.select();
  }

  confirmRecipeDialog() {
    const dialog = byId('recipe-dialog');
    const input = byId('recipe-input');
    if (!dialog || !input) return;
    const raw = input.value.trim();
    if (!raw) return;
    if (this.recipeDialogMode === 'save') {
      const name = raw.slice(0, 18);
      this.recipes = this.recipes.filter((r) => r.name !== name);
      this.recipes.unshift({ name, lookId: LOOKS[this.lookIndex].id, grade: cloneGrade(this.grade) });
      this.recipes = this.recipes.slice(0, MAX_RECIPES);
      saveRecipes(this.recipes);
      this._renderRecipes();
      closeDialog(dialog);
      this.toast(`已保存配方「${name}」`);
    } else {
      try {
        const parsed = JSON.parse(raw);
        const idx = LOOKS.findIndex((l) => l.id === parsed.lookId);
        if (idx < 0) throw new Error('invalid');
        this._pushHistory();
        this.lookIndex = idx;
        this.grade = cloneGrade(parsed.grade);
        this.dirty = true;
        this.sync();
        closeDialog(dialog);
        this.toast(`已套用导入配方（${LOOKS[idx].label}）`);
      } catch {
        this.toast('配方码格式不正确');
      }
    }
  }

  async copyRecipeCode() {
    const payload = JSON.stringify({ lookId: LOOKS[this.lookIndex].id, grade: this.grade });
    if (await copyText(payload)) {
      this.toast('配方码已复制，可发送给好友导入');
      return;
    }
    this.openRecipeDialog('import');
    const input = byId('recipe-input');
    if (input) {
      input.value = payload;
      input.select();
    }
    this.toast('请手动复制输入框中的配方码');
  }

  _renderRecipes() {
    const list = byId('recipe-list');
    if (!list) return;
    if (!this.recipes.length) {
      list.replaceChildren(el('span', 'recipe-empty', '微调后点「+ 保存」，可随时一键复用。'));
      return;
    }
    list.replaceChildren(
      ...this.recipes.map((r, idx) =>
        el(
          'span',
          'recipe-chip',
          el('button', {
            type: 'button',
            onClick: () => {
              const li = LOOKS.findIndex((l) => l.id === r.lookId);
              this._pushHistory();
              this.lookIndex = li >= 0 ? li : 0;
              this.grade = cloneGrade(r.grade);
              this.dirty = true;
              this.sync();
              this.toast(`已载入配方「${r.name}」`);
            },
          }, r.name),
          el('button', {
            type: 'button',
            className: 'del',
            'aria-label': `删除配方 ${r.name}`,
            onClick: () => {
              this.recipes.splice(idx, 1);
              saveRecipes(this.recipes);
              this._renderRecipes();
            },
          }, '×'),
        ),
      ),
    );
  }

  exportCubeLut() {
    const look = LOOKS[this.lookIndex] || LOOKS[0];
    const cubeText = exportGradeAsCubeLut(look, this.grade, {
      size: 17,
      title: `TrueView ${look.code || look.id}`,
    });
    downloadText(cubeText, `TrueView-${look.id}-17.cube`, 'text/plain;charset=utf-8');
    this.audio.playDetent();
    this.toast(`已导出 ${look.code || look.label} 3D LUT (.cube)`);
    return cubeText;
  }

  _updatePalettePreview() {
    const host = byId('frame-palette-preview');
    if (!host) return;
    const show = this.isRunning && !this.reviewUrl && this.activeTab === 'frame' && this.frameId === 'palette';
    host.hidden = !show;
    if (!show) return;
    const src = this.activeSource;
    const crop = this.crop;
    if (!src || !crop.sw || !crop.sh) return;
    const sample = renderGradedCanvas(src, crop, this.isMirrored, LOOKS[this.lookIndex].id, {
      grade: this.grade,
      flipY: this.flipY,
      rotate90: this.rotate90,
      straightenDeg: this.straightenDeg,
      zoom: this.zoom,
      panX: this.panX,
      panY: this.panY,
      maxEdge: 120,
    });
    const ctx = sample.getContext?.('2d', { willReadFrequently: true });
    const imgData = ctx?.getImageData?.(0, 0, sample.width, sample.height);
    const sw = sample.width;
    const sh = sample.height;
    sample.width = 0;
    if (!imgData?.data) return;
    const swatches = extractDominantPalette(imgData.data, sw, sh, 5);
    host.replaceChildren(
      ...swatches.map((hex) => el('div', 'palette-chip', el('i', { style: { background: hex } }), el('span', null, hex.toUpperCase()))),
    );
  }

  releaseReview() {
    if (!this.reviewUrl) return;
    URL.revokeObjectURL(this.reviewUrl);
    byId('review')?.removeAttribute('src');
    byId('save')?.removeAttribute('href');
    this.reviewUrl = null;
    this.reviewBlob = null;
    this.reviewBaseBlob = null;
    this.reviewMeta = null;
    this.reviewEntry = null;
    this.reviewCrop = null;
  }

  _syncScreenAwake() {
    const liveActive = Boolean(this.isRunning && !this.fileUrl && !this.reviewUrl);
    const active = Boolean(liveActive || this.timer);
    const hidden = typeof document !== 'undefined' && Boolean(document.hidden);
    this.screenAwake?.setWanted(active && !hidden);
  }

  resume() {
    if (this.encoding) return;
    const fromRoll = this.fromRoll;
    this.fromRoll = false;
    this.releaseReview();
    this.dirty = true;
    this.sync();
    if (fromRoll) this.openRollDialog();
    else if (!this.isRunning) this.startCamera();
    else {
      this._scheduleLoop();
      this.mainBtn?.focus();
    }
  }

  _syncSliderOutputs() {
    const fmt = {
      exposure: (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`,
      strength: (v) => `${Math.round(v)}%`,
      halation: (v) => `${Math.round(v)}%`,
    };
    const ariaFmt = {
      shadowTint: (v) => {
        const n = Math.round(v);
        return n < 0 ? `冷青 ${n}` : n > 0 ? `暖琥珀 +${n}` : '中性 0';
      },
      highlightTint: (v) => {
        const n = Math.round(v);
        return n < 0 ? `银蓝 ${n}` : n > 0 ? `暖金 +${n}` : '中性 0';
      },
      halation: (v) => `红晕 ${Math.round(v)}%`,
    };
    for (const input of document.querySelectorAll?.('input[data-grade]') || []) {
      const key = input.dataset.grade;
      const val = this.grade[key];
      input.value = String(val);
      const text = fmt[key] ? fmt[key](val) : `${val > 0 ? '+' : ''}${Math.round(val)}`;
      const out = byId(input.id.replace(/^sl-/, 'val-'));
      if (out) out.textContent = text;
      syncSlider(input, ariaFmt[key] ? ariaFmt[key](val) : text);
    }
    const slStr = byId('sl-straighten');
    if (slStr) {
      slStr.value = String(this.straightenDeg);
      const t = `${this.straightenDeg > 0 ? '+' : ''}${this.straightenDeg.toFixed(1)}°`;
      if (byId('val-straighten')) byId('val-straighten').textContent = t;
      syncSlider(slStr, t);
    }
    const slZoom = byId('sl-zoom');
    if (slZoom) {
      slZoom.value = String(this.zoom);
      const t = `${this.zoom.toFixed(2)}×`;
      if (byId('val-zoom')) byId('val-zoom').textContent = t;
      syncSlider(slZoom, t);
    }
    const slQ = byId('sl-quality');
    if (slQ) {
      const pct = Math.round(this.quality * 100);
      slQ.value = String(pct);
      if (byId('val-quality')) byId('val-quality').textContent = pct + '%';
      syncSlider(slQ, pct + '%');
    }
    const qRow = byId('quality-row');
    if (qRow) qRow.hidden = this.formatId === 'png';
  }

  _syncExif() {
    const banner = byId('exif-banner');
    const dl = byId('exif-details');
    const mode = this.reviewUrl ? 'review' : !this.isRunning ? 'idle' : this.fileUrl ? 'file' : 'live';
    if (banner) {
      if (mode === 'idle') {
        banner.hidden = true;
      } else {
        banner.textContent = mode === 'review'
          ? '成片回看'
          : mode === 'live'
            ? (this.facingMode === 'environment' ? '后置镜头' : '前置镜头')
            : (this.isOwnedFileUrl ? '本地照片' : '京都样片');
        banner.hidden = false;
      }
    }
    if (!dl) return;
    const rows = [
      ['机型', formatCameraTitle(this.exif)],
      ['镜头', this.exif?.lens || '—'],
      ['焦距', formatFocal(this.exif?.focalLength, this.exif?.focalLength35) || '—'],
      ['光圈 / 快门', [formatAperture(this.exif?.fNumber), formatShutter(this.exif?.exposureTime)].filter(Boolean).join(' · ') || '—'],
      ['ISO', this.exif?.iso ? `ISO ${Math.round(this.exif.iso)}` : '—'],
      ['拍摄时间', formatExifDate(this.exif?.dateTime) || '—'],
      ['像素尺寸', this.crop.sw ? `${this.crop.sw} × ${this.crop.sh}` : '—'],
    ];
    dl.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', null, k), el('dd', null, v)]));
  }

  sync() {
    const mode = this.reviewUrl ? 'review' : !this.isRunning ? 'idle' : this.fileUrl ? 'file' : 'live';
    const busy = Boolean(this.timer) || this.encoding;
    const setButton = (btn, label, active) => {
      if (!btn) return;
      btn.textContent = label;
      btn.disabled = busy;
      btn.setAttribute('aria-pressed', String(active));
    };
    const look = LOOKS[this.lookIndex];
    const source = this.activeSource;
    if (source?.style && !this.preview) {
      source.style.transform = this.isMirrored ? 'scaleX(-1)' : 'none';
      source.style.filter = look.filter;
    }
    setButton(this.mirrorBtn, this.isMirrored ? '镜像' : '非镜像', this.isMirrored);
    setButton(this.lookBtn, look.label, Boolean(this.lookIndex) || !isDefaultGrade(this.grade));
    setButton(this.gridBtn, GRIDS[this.gridIndex].label, Boolean(this.gridIndex));
    if (this.mainBtn) {
      this.mainBtn.textContent = this.timer ? '取消' : mode === 'idle' ? '启动' : this.fileUrl ? (this.encoding ? '生成中…' : '查看成片') : '拍照';
      this.mainBtn.disabled = this.encoding;
      this.mainBtn.setAttribute('aria-label', this.mainBtn.textContent);
    }

    this._syncScreenAwake();

    const root = byId('camera');
    if (!root) return;
    root.dataset.mode = mode;
    if (this.mainBtn) this.mainBtn.dataset.cancel = String(Boolean(this.timer));

    const editing = mode === 'live' || mode === 'file';
    byId('idle-stage').hidden = mode !== 'idle';
    byId('studio-shell').hidden = mode === 'idle';
    byId('start-label').textContent = this.isStarting ? '取消启动' : '开启镜头';
    const stopBtn = byId('btn-stop');
    stopBtn.hidden = mode === 'idle';
    stopBtn.textContent = mode === 'review' ? '关闭成片' : mode === 'file' ? '退出修图' : '关闭镜头';
    byId('studio-title').hidden = mode === 'idle';
    byId('studio-title').textContent = mode === 'review' ? '实景相机 · 保存成片' : mode === 'file' ? '实景相机 · 胶片调色' : '实景相机 · 取景';
    const idleRoll = byId('idle-roll');
    idleRoll.hidden = !this.roll.length || mode !== 'idle';
    idleRoll.textContent = `胶卷 ${this.roll.length}`;
    byId('btn-level').hidden = mode !== 'live';
    byId('btn-mute').hidden = mode !== 'live';
    this.setOptics(editing && this.panelAssist);
    byId('assist-bar').hidden = !editing;
    byId('studio-panel').hidden = !editing;
    byId('studio-panel').classList.toggle('is-open', this.drawerOpen && editing);

    byId('result').hidden = mode !== 'review';
    byId('retake').textContent = this.fromRoll ? '回到胶卷' : this.fileUrl ? '继续调整' : '重新拍摄';
    if (mode === 'review') {
      const chosen = LOOKS.find((l) => l.id === this.reviewEntry?.lookId) || look;
      byId('review-origin').textContent = `${this.reviewEntry?.label || '成片'}　/　${chosen.label}`;
    }
    byId('btn-roll-toggle').disabled = busy;
    byId('result').setAttribute('aria-busy', String(this.encoding));
    for (const btn of document.querySelectorAll('#result button')) btn.disabled = this.encoding;
    const save = byId('save');
    save.setAttribute('aria-disabled', String(this.encoding));
    if (this.encoding) save.removeAttribute('href');
    else if (this.reviewUrl && save.href !== this.reviewUrl) save.href = this.reviewUrl;
    save.textContent = this.encoding ? '生成中…' : '保存照片';

    if (this.video) {
      this.video.hidden = mode !== 'live';
      this.video.classList.toggle('offscreen-src', Boolean(this.preview));
    }
    if (this.image) this.image.hidden = Boolean(this.preview) || mode !== 'file';
    if (this.previewCanvas) this.previewCanvas.hidden = !editing;
    byId('review').hidden = mode !== 'review';

    byId('tools').hidden = byId('dock').hidden = !editing;
    byId('btn-flip').hidden = byId('timer').hidden = mode !== 'live';
    byId('btn-flip').disabled = busy;
    byId('btn-import-more').hidden = mode !== 'file';

    const { sw, sh } = this.crop;
    const landscape = sw >= sh;
    const labels = landscape ? RATIO_LABELS.landscape : RATIO_LABELS.portrait;
    setButton(byId('ratio'), labels[this.ratioIndex] || '原图', Boolean(this.ratioIndex));
    setButton(byId('timer'), ['定时', '3 秒', '10 秒'][this.delayIndex], Boolean(this.delayIndex));

    const setPressed = (id, on) => byId(id)?.setAttribute('aria-pressed', String(Boolean(on)));
    setPressed('btn-hist', this.showHist);
    setPressed('btn-zebra', this.zebra);
    setPressed('btn-peaking', this.peaking);
    setPressed('btn-compare', this.compare);
    setPressed('btn-level', this.levelActive);
    setPressed('btn-mute', this.audio.muted);
    setPressed('btn-flip-y', this.flipY);

    const drawerBtn = byId('btn-drawer');
    if (drawerBtn) {
      drawerBtn.setAttribute('aria-expanded', String(this.drawerOpen));
    }

    byId('hist-hud').hidden = !editing || !this.showHist;
    const split = byId('split-handle');
    if (split) {
      split.hidden = !editing || !this.compare;
      split.style.left = this.splitPos * 100 + '%';
    }
    byId('level-indicator').hidden = !editing || !this.levelActive;

    const badge = byId('corner-badge');
    if (badge) {
      const notes = [];
      if (this.zebra) notes.push('斑马线');
      if (this.peaking) notes.push('峰值对焦');
      if (this.zoom > 1.01) notes.push(`${this.zoom.toFixed(1)}×`);
      if (Math.abs(this.straightenDeg) >= 0.1) notes.push(`${this.straightenDeg > 0 ? '+' : ''}${this.straightenDeg.toFixed(1)}°`);
      badge.textContent = notes.join(' · ');
      badge.hidden = !editing || !notes.length;
    }

    // Tabs & panes
    for (const tab of document.querySelectorAll('.panel-tabs [role="tab"]')) {
      const active = tab.dataset.tab === this.activeTab;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    for (const pane of document.querySelectorAll('.panel-body .pane')) {
      pane.hidden = pane.id !== 'pane-' + this.activeTab;
    }
    for (const sub of document.querySelectorAll('.subtabs [role="tab"]')) {
      sub.setAttribute('aria-selected', String(sub.dataset.subtab === this.activeSubtab));
    }
    for (const grp of document.querySelectorAll('.slider-group')) {
      grp.hidden = grp.dataset.group !== this.activeSubtab;
    }

    for (const card of document.querySelectorAll('.film-card')) {
      const checked = Number(card.dataset.lookIndex) === this.lookIndex;
      card.setAttribute('aria-checked', String(checked));
      card.tabIndex = checked ? 0 : -1;
    }
    const filmNote = byId('film-note');
    if (filmNote) filmNote.textContent = `${look.code} · ${look.note}`;

    for (const btn of document.querySelectorAll('#ratio-pills button')) {
      const i = Number(btn.dataset.ratioIndex);
      const checked = i === this.ratioIndex;
      btn.textContent = labels[i];
      btn.setAttribute('aria-checked', String(checked));
      btn.tabIndex = checked ? 0 : -1;
    }
    for (const btn of document.querySelectorAll('#grid-pills button')) {
      const checked = Number(btn.dataset.gridIndex) === this.gridIndex;
      btn.setAttribute('aria-checked', String(checked));
      btn.tabIndex = checked ? 0 : -1;
    }
    for (const btn of document.querySelectorAll('[data-frame-id]')) {
      const on = btn.dataset.frameId === this.frameId;
      if (btn.getAttribute('role') === 'radio') {
        btn.setAttribute('aria-checked', String(on));
        btn.tabIndex = on ? 0 : -1;
      } else btn.setAttribute('aria-pressed', String(on));
    }
    for (const btn of document.querySelectorAll('[data-format-id]')) {
      const checked = btn.dataset.formatId === this.formatId;
      btn.setAttribute('aria-checked', String(checked));
      btn.tabIndex = checked ? 0 : -1;
    }

    const undoBtn = byId('btn-undo-grade');
    if (undoBtn) undoBtn.disabled = !this.gradeHistory.length;
    const resetBtn = byId('btn-reset-grade');
    if (resetBtn) resetBtn.disabled = isDefaultGrade(this.grade);

    // Session film roll pill
    const rollBtn = byId('btn-roll-toggle');
    if (rollBtn) {
      rollBtn.hidden = !this.roll.length || !editing;
      if (this.roll.length) {
        byId('roll-thumb-preview').src = this.roll[0].url;
        byId('roll-count').textContent = this.roll[0].label;
        rollBtn.setAttribute('aria-label', `查看胶卷 · 最新底片 ${this.roll[0].label} · 共 ${this.roll.length} 张`);
      }
    }

    // Share, copy & handoff availability in review
    const copyBtn = byId('copy-photo');
    if (copyBtn) copyBtn.hidden = mode !== 'review' || !navigator.clipboard?.write;
    const shareBtn = byId('share-photo');
    if (shareBtn) {
      const canShare = mode === 'review' && typeof navigator.canShare === 'function';
      shareBtn.hidden = !canShare;
    }
    const sendPixelBtn = byId('send-pixel');
    if (sendPixelBtn) sendPixelBtn.hidden = mode !== 'review';
    const sendPdfBtn = byId('send-pdf');
    if (sendPdfBtn) sendPdfBtn.hidden = mode !== 'review';

    const wasDirty = this.dirty;
    this._syncSliderOutputs();
    this._syncExif();
    this._updatePalettePreview();
    this.fit();
    if (editing && this.dirty) this.renderPreview();
    if (editing && this.fileUrl && (wasDirty || !this.lastHist)) this.updateHistogram(false);
  }

  status(message) {
    const el = byId('idle-status');
    if (el) el.textContent = message;
  }

  toast(message) {
    if (!this._showToast) this._showToast = createToast('#cam-toast', 2600, 'hidden');
    this._showToast(message);
  }

  destroy() {
    this.listeners.abort();
    while (this._cleanups.length) {
      try { this._cleanups.pop()(); } catch { /* ignore */ }
    }
    this.screenAwake?.destroy();
    this.resize?.disconnect();
    if (this.resizeFrame) cancelAnimationFrame(this.resizeFrame);
    this._stopLevel();
    this._stopLoop();
    this.stopCamera();
    for (const entry of this.roll) URL.revokeObjectURL(entry.url);
    this.roll.length = 0;
    this.preview?.destroy();
    clearTimeout(this.focusTimer);
    this.audio.dispose();
  }
}

if (typeof document !== 'undefined') {
  window.__TRUEVIEW_CAMERA__ = new CameraApp();
  registerServiceWorker();
}
