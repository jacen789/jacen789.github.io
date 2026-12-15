import {
  computeCircularVelocity,
  predictOrbitPath,
} from '../physics/integrator.js';
import { BODY_PALETTE, MASS_PROFILES, getPreset, radiusForMass } from '../physics/presets.js';
import {
  findStringEndpointNear,
  findStringNear,
  stringLength,
} from '../physics/strings.js';
import { OrbitalWorld } from '../physics/world.js';
import { SCALES } from '../audio/scales.js';
import { SynthEngine } from '../audio/synth-engine.js';
import { OrbitalRenderer } from '../render/renderer.js';
import { decodeScene, encodeScene } from '../io/serializer.js';
import { exportScenePoster } from '../io/poster.js';

const MASS_ORDER = ['comet', 'planet', 'giant', 'star'];

export class OrbitalSynthApp {
  constructor() {
    this.world = new OrbitalWorld();
    this.synth = new SynthEngine();
    this.canvas = document.getElementById('orbital-canvas');
    this.renderer = new OrbitalRenderer(this.canvas);

    this.oscCanvas = document.getElementById('oscilloscope-canvas');
    this.oscCtx = this.oscCanvas ? this.oscCanvas.getContext('2d') : null;
    this.waveBuffer = new Uint8Array(128);

    this.sparkCanvas = document.getElementById('energy-sparkline');
    this.sparkCtx = this.sparkCanvas ? this.sparkCanvas.getContext('2d') : null;

    this.activeTool = 'launch';
    this.massKey = 'planet';
    this.circularAssist = false;
    this.anchorPending = false;
    this.speedMultiplier = 1.0;
    this.reversed = false;
    this.userMuted = false;

    this.dragState = null;
    this.hoverWorld = null;
    this.hoveredPin = null;
    this.hoveredStringId = null;
    this.spaceDown = false;
    this.spacePanned = false;
    this.pointers = new Map();
    this.pinchDist = 0;

    this._rafId = null;
    this._lastTime = 0;
    this._toastTimer = null;
    this._telemetryCounter = 0;

    this._bindDOM();
    this._bindCanvasInput();
    this._bindKeyboard();
    this._initInitialScene();
  }

  _getViewInsets() {
    const mobile = window.innerWidth <= 760;
    const inspectorOpen = this.els.inspector?.classList.contains('is-open');
    return {
      top: mobile ? 58 : 64,
      bottom: mobile ? 66 : 78,
      left: 24,
      right: !mobile && inspectorOpen ? 328 : 24,
    };
  }

  _updateCursor() {
    if (!this.canvas) return;
    if (this.dragState?.kind === 'pan') {
      this.canvas.style.cursor = 'grabbing';
    } else if (this.spaceDown || this.hoveredPin) {
      this.canvas.style.cursor = 'grab';
    } else if (this.anchorPending) {
      this.canvas.style.cursor = 'cell';
    } else {
      this.canvas.style.cursor = 'crosshair';
    }
  }

  _bindDOM() {
    this.els = {
      btnPresetMenu: document.getElementById('btn-preset-menu'),
      presetMenuLabel: document.getElementById('preset-menu-label'),
      presetPopover: document.getElementById('preset-popover'),
      presetItems: Array.from(document.querySelectorAll('.os-preset-item')),
      presetSubtitle: document.getElementById('preset-subtitle'),
      presetDesc: document.getElementById('preset-desc'),
      btnAudio: document.getElementById('btn-audio'),
      audioStatusLabel: document.getElementById('audio-status-label'),
      btnInspector: document.getElementById('btn-inspector'),
      btnCloseInspector: document.getElementById('btn-close-inspector'),
      inspector: document.getElementById('inspector-drawer'),
      btnCircularAssist: document.getElementById('btn-circular-assist'),
      btnPlaceAnchor: document.getElementById('btn-place-anchor'),
      btnUndo: document.getElementById('btn-undo'),
      btnShare: document.getElementById('btn-share'),
      btnPoster: document.getElementById('btn-poster'),
      btnHelp: document.getElementById('btn-help'),
      shortcutsModal: document.getElementById('shortcuts-modal'),
      btnCloseShortcuts: document.getElementById('btn-close-shortcuts'),
      reverseBanner: document.getElementById('reverse-banner'),
      btnReverseRestore: document.getElementById('btn-reverse-restore'),
      bodyFocusPill: document.getElementById('body-focus-pill'),
      focusBodyLabel: document.getElementById('focus-body-label'),
      btnFocusBoost: document.getElementById('btn-focus-boost'),
      btnFocusRelease: document.getElementById('btn-focus-release'),
      hudTelemetryLine: document.getElementById('hud-telemetry-line'),
      toolBtns: Array.from(document.querySelectorAll('.os-seg-btn')),
      btnMassCycle: document.getElementById('btn-mass-cycle'),
      massCycleDot: document.getElementById('mass-cycle-dot'),
      massCycleLabel: document.getElementById('mass-cycle-label'),
      btnPlay: document.getElementById('btn-play'),
      btnStep: document.getElementById('btn-step'),
      btnReverse: document.getElementById('btn-reverse'),
      speedSlider: document.getElementById('speed-slider'),
      speedValue: document.getElementById('speed-value'),
      btnFit: document.getElementById('btn-fit'),
      btnReset: document.getElementById('btn-reset'),
      btnClear: document.getElementById('btn-clear'),
      btnZenExit: document.getElementById('btn-zen-exit'),
      timbreBtns: Array.from(document.querySelectorAll('.os-chip[data-timbre]')),
      scaleSelect: document.getElementById('scale-select'),
      rootBtns: Array.from(document.querySelectorAll('.os-root-btn')),
      reverbSlider: document.getElementById('reverb-slider'),
      reverbValue: document.getElementById('reverb-value'),
      volumeSlider: document.getElementById('volume-slider'),
      volumeValue: document.getElementById('volume-value'),
      togglePeriapsis: document.getElementById('toggle-periapsis'),
      gravitySlider: document.getElementById('gravity-slider'),
      gravityValue: document.getElementById('gravity-value'),
      toggleMergers: document.getElementById('toggle-mergers'),
      toggleField: document.getElementById('toggle-field'),
      toggleTrails: document.getElementById('toggle-trails'),
      toggleVectors: document.getElementById('toggle-vectors'),
      toggleBarycenter: document.getElementById('toggle-barycenter'),
      statNotes: document.getElementById('stat-notes'),
      statKinetic: document.getElementById('stat-kinetic'),
      statPotential: document.getElementById('stat-potential'),
      statTotal: document.getElementById('stat-total'),
      statDrift: document.getElementById('stat-drift'),
      statTime: document.getElementById('stat-time'),
      toast: document.getElementById('os-toast'),
    };

    // Less is more: drawer ALWAYS starts closed so 95% of viewport is pure cosmos
    this._setInspectorOpen(false);
    this._syncAudioPill();
    this.setMassKey(this.massKey);

    // Preset menu popover
    this.els.btnPresetMenu?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isHidden = this.els.presetPopover?.classList.contains('is-hidden');
      this._setPresetMenuOpen(Boolean(isHidden));
    });

    for (const item of this.els.presetItems) {
      item.addEventListener('click', () => {
        this._unlockAudioOnGesture();
        this._setPresetMenuOpen(false);
        this.applyPreset(item.dataset.preset);
      });
    }

    document.addEventListener('pointerdown', (e) => {
      if (
        this.els.presetPopover &&
        !this.els.presetPopover.classList.contains('is-hidden') &&
        !this.els.presetPopover.contains(e.target) &&
        !this.els.btnPresetMenu?.contains(e.target)
      ) {
        this._setPresetMenuOpen(false);
      }
    });

    this.els.btnAudio?.addEventListener('click', async () => {
      if (!this.synth.isReady()) {
        this.userMuted = false;
        this.synth.setEnabled(true);
        await this.synth.unlock();
        this.showToast('WebAudio 声景合成器已激活');
      } else {
        this.userMuted = !this.userMuted;
        this.synth.setEnabled(!this.userMuted);
        this.showToast(this.userMuted ? '声景已静音' : '声景已恢复');
      }
      this._syncAudioPill();
    });

    this.els.btnInspector?.addEventListener('click', () => {
      const isOpen = this.els.inspector?.classList.contains('is-open');
      this._setInspectorOpen(!isOpen);
    });
    this.els.btnCloseInspector?.addEventListener('click', () => {
      this._setInspectorOpen(false);
    });
    this.els.hudTelemetryLine?.addEventListener('click', () => {
      const isOpen = this.els.inspector?.classList.contains('is-open');
      this._setInspectorOpen(!isOpen);
    });

    this.els.btnUndo?.addEventListener('click', () => {
      if (this.world.undo()) {
        this.showToast('已撤销上一步操作');
      } else {
        this.showToast('没有可撤销的操作');
      }
    });

    this.els.btnShare?.addEventListener('click', async () => {
      const hashToken = encodeScene(this.world, {
        scaleId: this.synth.scaleId,
        rootKey: this.synth.rootKey,
        timbre: this.synth.timbre,
      });
      const url = `${window.location.origin}${window.location.pathname}#${hashToken}`;
      window.history.replaceState(null, '', `#${hashToken}`);
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
          this.showToast('已更新网址并复制场景分享链接');
          return;
        }
      } catch {
        // Clipboard permission denied; URL hash still updated
      }
      this.showToast('场景编码已写入当前网址栏');
    });

    this.els.btnPoster?.addEventListener('click', () => {
      const preset = getPreset(this.world.presetId);
      const scaleObj = SCALES[this.synth.scaleId] || SCALES.pentatonic;
      exportScenePoster(this.canvas, {
        presetName: this.world.presetId === 'custom' ? '自定义引力乐章' : preset.name,
        bodiesCount: this.world.bodies.length,
        stringsCount: this.world.strings.length,
        scaleName: scaleObj.name,
        rootKey: this.synth.rootKey,
        energyDrift: this.world.energyDrift,
      });
      this.showToast('正在导出高分天体海报 PNG');
    });

    this.els.btnHelp?.addEventListener('click', () => {
      this._toggleShortcutsModal();
    });
    this.els.btnCloseShortcuts?.addEventListener('click', () => {
      this._toggleShortcutsModal(false);
    });
    this.els.shortcutsModal?.addEventListener('click', (e) => {
      if (e.target === this.els.shortcutsModal) this._toggleShortcutsModal(false);
    });

    this.els.btnReverseRestore?.addEventListener('click', () => {
      if (this.reversed) this.toggleReverse();
    });

    this.els.btnFocusBoost?.addEventListener('click', () => {
      const body = this.world.bodies.find((b) => b.id === this.renderer.camera.followBodyId);
      if (!body) return;
      this.world.snapshotForUndo();
      body.mass = Math.min(4000, body.mass * 1.5);
      body.r = radiusForMass(body.mass);
      this.world.resetEnergyBaseline();
      this.showToast('已提升锁定天体质量 ×1.5');
    });

    this.els.btnFocusRelease?.addEventListener('click', () => {
      this.renderer.camera.followBodyId = null;
      this._syncFocusPill();
    });

    for (const btn of this.els.toolBtns) {
      btn.addEventListener('click', () => this.setTool(btn.dataset.tool));
    }

    this.els.btnMassCycle?.addEventListener('click', () => {
      const idx = MASS_ORDER.indexOf(this.massKey);
      const nextKey = MASS_ORDER[(idx + 1) % MASS_ORDER.length];
      this.setMassKey(nextKey);
      const prof = MASS_PROFILES[nextKey];
      this.showToast(`发射质量：${prof.label} (m=${prof.mass})`);
    });

    this.els.btnCircularAssist?.addEventListener('click', () => {
      this.circularAssist = !this.circularAssist;
      this.els.btnCircularAssist.setAttribute('aria-pressed', String(this.circularAssist));
      this.showToast(this.circularAssist ? '已开启圆轨切线锁定' : '已切换为自由弹弓瞄准');
    });

    this.els.btnPlaceAnchor?.addEventListener('click', () => {
      this.anchorPending = !this.anchorPending;
      this.els.btnPlaceAnchor.setAttribute('aria-pressed', String(this.anchorPending));
      if (this.anchorPending) {
        this._setInspectorOpen(false);
        this.showToast('点击画布任意位置放置固定恒星锚点');
      }
      this._updateCursor();
    });

    this.els.btnPlay?.addEventListener('click', () => this.togglePlay());
    this.els.btnStep?.addEventListener('click', () => {
      this.world.paused = false;
      const events = this.world.step(1 / 60);
      this._handleWorldEvents(events);
      this.world.paused = true;
      this._syncTransportUI();
    });
    this.els.btnReverse?.addEventListener('click', () => this.toggleReverse());

    this.els.speedSlider?.addEventListener('input', (e) => {
      this.speedMultiplier = Number(e.target.value) || 1;
      this._syncTransportUI();
    });

    this.els.btnFit?.addEventListener('click', () => {
      this.renderer.camera.followBodyId = null;
      this.renderer.fitToWorld(this.world.bodies, this.world.strings, null, this._getViewInsets());
      this._syncFocusPill();
    });

    this.els.btnReset?.addEventListener('click', () => {
      if (this.world.presetId === 'custom') {
        this.applyPreset('laplace');
      } else {
        this.applyPreset(this.world.presetId);
      }
      this.showToast('已重置为初始谐振状态');
    });

    this.els.btnClear?.addEventListener('click', () => {
      this.world.clearAll();
      this.renderer.camera.followBodyId = null;
      this._syncFocusPill();
      this.showToast('已清空画布，可随时绘制星体与星弦');
    });

    this.els.btnZenExit?.addEventListener('click', () => {
      document.body.classList.remove('is-zen');
    });

    for (const btn of this.els.timbreBtns) {
      btn.addEventListener('click', async () => {
        await this._unlockAudioOnGesture();
        this.synth.setTimbre(btn.dataset.timbre);
        for (const b of this.els.timbreBtns) {
          b.classList.toggle('is-active', b === btn);
        }
        this.synth.playAuditionInterval();
      });
    }

    this.els.scaleSelect?.addEventListener('change', async (e) => {
      await this._unlockAudioOnGesture();
      this.synth.setScale(e.target.value);
      this.synth.playAuditionInterval();
    });

    for (const btn of this.els.rootBtns) {
      btn.addEventListener('click', async () => {
        await this._unlockAudioOnGesture();
        this.synth.setRoot(btn.dataset.root);
        for (const b of this.els.rootBtns) {
          b.classList.toggle('is-active', b === btn);
        }
        this.synth.playAuditionInterval();
      });
    }

    this.els.reverbSlider?.addEventListener('input', (e) => {
      const pct = Number(e.target.value) || 0;
      this.synth.setReverbMix(pct / 100);
      if (this.els.reverbValue) this.els.reverbValue.textContent = `${pct}%`;
    });

    this.els.volumeSlider?.addEventListener('input', (e) => {
      const pct = Number(e.target.value) || 0;
      this.synth.setVolume(pct / 100);
      if (this.els.volumeValue) this.els.volumeValue.textContent = `${pct}%`;
    });

    this.els.togglePeriapsis?.addEventListener('change', (e) => {
      this.world.periapsisChimes = Boolean(e.target.checked);
    });

    this.els.gravitySlider?.addEventListener('input', (e) => {
      const g = Number(e.target.value) || 4500;
      this.world.G = g;
      this.world.resetEnergyBaseline();
      if (this.els.gravityValue) this.els.gravityValue.textContent = String(g);
    });

    this.els.toggleMergers?.addEventListener('change', (e) => {
      this.world.mergers = Boolean(e.target.checked);
    });

    this.els.toggleField?.addEventListener('change', (e) => {
      this.renderer.showField = Boolean(e.target.checked);
    });

    this.els.toggleTrails?.addEventListener('change', (e) => {
      this.renderer.showTrails = Boolean(e.target.checked);
    });

    this.els.toggleVectors?.addEventListener('change', (e) => {
      this.renderer.showVectors = Boolean(e.target.checked);
    });

    this.els.toggleBarycenter?.addEventListener('change', (e) => {
      this.renderer.camera.lockBarycenter = Boolean(e.target.checked);
      if (e.target.checked) this.renderer.camera.followBodyId = null;
      this._syncFocusPill();
    });

    window.addEventListener('resize', () => this.renderer.resize());
    window.addEventListener('hashchange', () => {
      const decoded = decodeScene(window.location.hash);
      if (decoded) {
        this._loadDecodedScene(decoded);
        this.showToast('已从链接加载自定义场景');
      }
    });
  }

  _setPresetMenuOpen(open) {
    this.els.presetPopover?.classList.toggle('is-hidden', !open);
    this.els.btnPresetMenu?.setAttribute('aria-expanded', String(open));
  }

  _toggleShortcutsModal(force) {
    if (!this.els.shortcutsModal) return;
    const isHidden = this.els.shortcutsModal.classList.contains('is-hidden');
    const nextOpen = force === undefined ? isHidden : Boolean(force);
    this.els.shortcutsModal.classList.toggle('is-hidden', !nextOpen);
    this.els.btnHelp?.setAttribute('aria-expanded', String(nextOpen));
  }

  _bindCanvasInput() {
    if (!this.canvas) return;

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('pointerdown', (e) => {
      this._unlockAudioOnGesture();
      this._setPresetMenuOpen(false);
      this.canvas.setPointerCapture?.(e.pointerId);

      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      this.pointers.set(e.pointerId, { sx, sy });

      if (this.pointers.size === 2) {
        this.dragState = null;
        const pts = Array.from(this.pointers.values());
        this.pinchDist = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy);
        return;
      }

      if (e.button === 1 || e.button === 2 || this.spaceDown) {
        if (this.spaceDown) this.spacePanned = true;
        this.dragState = {
          kind: 'pan',
          pointerId: e.pointerId,
          lastSx: sx,
          lastSy: sy,
        };
        this._updateCursor();
        return;
      }

      const wpt = this.renderer.screenToWorld(sx, sy);

      // One-shot fixed star placement
      if (this.anchorPending) {
        this.anchorPending = false;
        this.els.btnPlaceAnchor?.setAttribute('aria-pressed', 'false');
        this.world.addBody({
          x: wpt.x,
          y: wpt.y,
          vx: 0,
          vy: 0,
          mass: 480,
          r: 23,
          color: '#e2a84b',
          fixed: true,
        });
        this._updateCursor();
        this.showToast('已放置固定恒星锚点');
        return;
      }

      if (this.activeTool === 'erase') {
        this.world.removeNear(wpt.x, wpt.y, 26 / this.renderer.camera.zoom);
        this.dragState = { kind: 'erase', pointerId: e.pointerId };
        return;
      }

      // Direct manipulation: drag any string endpoint cleanly in BOTH launch & string modes
      const hitPin = findStringEndpointNear(
        this.world.strings,
        wpt.x,
        wpt.y,
        16 / this.renderer.camera.zoom
      );
      if (hitPin) {
        this.world.snapshotForUndo();
        this.hoveredPin = hitPin;
        this.dragState = {
          kind: 'tunePin',
          pointerId: e.pointerId,
          string: hitPin.string,
          end: hitPin.end,
        };
        this._updateCursor();
        return;
      }

      if (this.activeTool === 'string') {
        this.dragState = {
          kind: 'string',
          pointerId: e.pointerId,
          x1: wpt.x,
          y1: wpt.y,
          x2: wpt.x,
          y2: wpt.y,
        };
        return;
      }

      // Default 'launch' mode: check if clicking on an existing body (toggle lock on short click)
      const hitBody = this.world.bodies.find(
        (b) => Math.hypot(b.x - wpt.x, b.y - wpt.y) <= b.r + 12 / this.renderer.camera.zoom
      );

      const profile = MASS_PROFILES[this.massKey] || MASS_PROFILES.planet;
      const circ = computeCircularVelocity(wpt.x, wpt.y, this.world.bodies, this.world.G, this.world.softening);
      const useCirc = this.circularAssist || e.shiftKey;
      const vx = useCirc ? circ.vx : 0;
      const vy = useCirc ? circ.vy : 0;
      this.dragState = {
        kind: 'launch',
        pointerId: e.pointerId,
        startX: wpt.x,
        startY: wpt.y,
        curX: wpt.x,
        curY: wpt.y,
        dragPx: 0,
        vx,
        vy,
        circularMode: useCirc,
        clockwise: e.altKey,
        hitBodyId: hitBody ? hitBody.id : null,
        massProfile: profile,
        prediction: predictOrbitPath(
          this.world.bodies,
          { x: wpt.x, y: wpt.y, vx, vy, mass: profile.mass },
          { G: this.world.G, softening: this.world.softening, strings: this.world.strings }
        ),
      };
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const wpt = this.renderer.screenToWorld(sx, sy);
      this.hoverWorld = wpt;

      if (this.pointers.has(e.pointerId)) {
        const prevPt = this.pointers.get(e.pointerId);
        this.pointers.set(e.pointerId, { sx, sy });

        if (this.pointers.size === 2) {
          const pts = Array.from(this.pointers.values());
          const nextDist = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy);
          if (this.pinchDist > 8 && nextDist > 8) {
            const factor = nextDist / this.pinchDist;
            this.renderer.camera.targetZoom = Math.max(
              0.24,
              Math.min(3.2, this.renderer.camera.targetZoom * factor)
            );
          }
          this.pinchDist = nextDist;
          if (prevPt) {
            this.renderer.camera.x -= (sx - prevPt.sx) / this.renderer.camera.zoom;
            this.renderer.camera.y -= (sy - prevPt.sy) / this.renderer.camera.zoom;
          }
          return;
        }
      }

      if (!this.dragState) {
        if (this.activeTool !== 'erase') {
          this.hoveredPin = findStringEndpointNear(
            this.world.strings,
            wpt.x,
            wpt.y,
            16 / this.renderer.camera.zoom
          );
          const nearStr = this.hoveredPin
            ? null
            : findStringNear(this.world.strings, wpt.x, wpt.y, 14 / this.renderer.camera.zoom);
          this.hoveredStringId = nearStr ? nearStr.string.id : null;
        } else {
          this.hoveredPin = null;
          this.hoveredStringId = null;
        }
        this._updateCursor();
        return;
      }

      if (this.dragState.pointerId !== e.pointerId) return;

      if (this.dragState.kind === 'pan') {
        this.renderer.camera.followBodyId = null;
        this.renderer.camera.x -= (sx - this.dragState.lastSx) / this.renderer.camera.zoom;
        this.renderer.camera.y -= (sy - this.dragState.lastSy) / this.renderer.camera.zoom;
        this.dragState.lastSx = sx;
        this.dragState.lastSy = sy;
        this._syncFocusPill();
      } else if (this.dragState.kind === 'tunePin') {
        const { string, end } = this.dragState;
        this.world.moveStringEndpoint(string.id, end, wpt.x, wpt.y);
        this.hoveredStringId = string.id;
      } else if (this.dragState.kind === 'launch') {
        const d = this.dragState;
        d.curX = wpt.x;
        d.curY = wpt.y;
        const startScreen = this.renderer.worldToScreen(d.startX, d.startY);
        d.dragPx = Math.hypot(sx - startScreen.x, sy - startScreen.y);

        const useCirc = this.circularAssist || e.shiftKey;
        d.circularMode = useCirc;
        d.clockwise = e.altKey;
        if (useCirc) {
          const circ = computeCircularVelocity(
            d.startX,
            d.startY,
            this.world.bodies,
            this.world.G,
            this.world.softening,
            d.clockwise
          );
          d.vx = circ.vx;
          d.vy = circ.vy;
        } else {
          d.vx = (d.curX - d.startX) * 2.1;
          d.vy = (d.curY - d.startY) * 2.1;
        }
        d.prediction = predictOrbitPath(
          this.world.bodies,
          { x: d.startX, y: d.startY, vx: d.vx, vy: d.vy, mass: d.massProfile.mass },
          { G: this.world.G, softening: this.world.softening, strings: this.world.strings }
        );
      } else if (this.dragState.kind === 'string') {
        this.dragState.x2 = wpt.x;
        this.dragState.y2 = wpt.y;
      } else if (this.dragState.kind === 'erase') {
        this.world.removeNear(wpt.x, wpt.y, 26 / this.renderer.camera.zoom);
      }
    });

    const endPointer = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchDist = 0;

      if (!this.dragState || this.dragState.pointerId !== e.pointerId) return;
      const d = this.dragState;
      this.dragState = null;
      this._updateCursor();

      if (d.kind === 'tunePin') {
        const len = stringLength(d.string);
        const note = this.synth.noteForStringLength(len);
        d.string.lastNote = note.label;
        d.string.vibration = 0.65;
        d.string.glow = 1.0;
        d.string.pluckU = 0.5;
        this.synth.playStringPluck({
          freq: note.freq,
          intensity: 0.5,
          pan: this._panForWorldX((d.string.x1 + d.string.x2) * 0.5),
          brightness: 0.45,
        });
        this.world.addFloatingNote(
          (d.string.x1 + d.string.x2) * 0.5,
          (d.string.y1 + d.string.y2) * 0.5 - 10,
          note.label,
          d.string.color
        );
      } else if (d.kind === 'launch') {
        // Short click on an existing body toggles camera lock-follow
        if (d.dragPx < 7 && d.hitBodyId !== null) {
          this.renderer.camera.followBodyId =
            this.renderer.camera.followBodyId === d.hitBodyId ? null : d.hitBodyId;
          if (this.renderer.camera.followBodyId) {
            this.renderer.camera.lockBarycenter = false;
            if (this.els.toggleBarycenter) this.els.toggleBarycenter.checked = false;
          }
          this._syncFocusPill();
          return;
        }

        let vx = d.vx;
        let vy = d.vy;
        if (d.dragPx < 8 && !d.circularMode) {
          const circ = computeCircularVelocity(
            d.startX,
            d.startY,
            this.world.bodies,
            this.world.G,
            this.world.softening
          );
          vx = circ.vx;
          vy = circ.vy;
        }
        this.world.addBody({
          x: d.startX,
          y: d.startY,
          vx,
          vy,
          mass: d.massProfile.mass,
          r: d.massProfile.radius,
          color: d.massProfile.color,
          fixed: false,
        });
      } else if (d.kind === 'string') {
        const len = stringLength(d);
        if (len >= 28) {
          const color = BODY_PALETTE[(this.world.strings.length + 1) % BODY_PALETTE.length];
          const str = this.world.addString({
            x1: d.x1,
            y1: d.y1,
            x2: d.x2,
            y2: d.y2,
            color,
          });
          str.vibration = 0.72;
          str.glow = 1.0;
          const note = this.synth.noteForStringLength(len);
          str.lastNote = note.label;
          this.synth.playStringPluck({ freq: note.freq, intensity: 0.55, pan: 0, brightness: 0.5 });
          this.world.addFloatingNote((d.x1 + d.x2) * 0.5, (d.y1 + d.y2) * 0.5, note.label, color);
        }
      }
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const before = this.renderer.screenToWorld(sx, sy);

        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        const nextZoom = Math.max(0.24, Math.min(3.2, this.renderer.camera.targetZoom * factor));
        this.renderer.camera.targetZoom = nextZoom;
        this.renderer.camera.zoom = nextZoom;

        const after = this.renderer.screenToWorld(sx, sy);
        this.renderer.camera.x += before.x - after.x;
        this.renderer.camera.y += before.y - after.y;
      },
      { passive: false }
    );
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this._setPresetMenuOpen(false);
        this._toggleShortcutsModal(false);
        this.anchorPending = false;
        this.els.btnPlaceAnchor?.setAttribute('aria-pressed', 'false');
        this._updateCursor();
        return;
      }
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) {
          this.spaceDown = true;
          this.spacePanned = false;
          this._updateCursor();
        }
      } else if (e.key === '1') {
        this.setTool('launch');
      } else if (e.key === '2') {
        this.setTool('string');
      } else if (e.key === '3') {
        this.setTool('erase');
      } else if (e.key === 'r' || e.key === 'R') {
        this.toggleReverse();
      } else if (e.key === 'f' || e.key === 'F') {
        this.renderer.camera.followBodyId = null;
        this.renderer.fitToWorld(this.world.bodies, this.world.strings, null, this._getViewInsets());
        this._syncFocusPill();
      } else if ((e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
        this.world.undo();
      } else if (e.key === 'c' || e.key === 'C') {
        this.els.btnCircularAssist?.click();
      } else if (e.key === 'g' || e.key === 'G') {
        if (this.els.toggleField) {
          this.els.toggleField.checked = !this.els.toggleField.checked;
          this.renderer.showField = this.els.toggleField.checked;
        }
      } else if (e.key === 'm' || e.key === 'M') {
        this.els.btnAudio?.click();
      } else if (e.key === 'h' || e.key === 'H') {
        document.body.classList.toggle('is-zen');
      } else if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        this._toggleShortcutsModal();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
        const didPan = this.spacePanned;
        this.spaceDown = false;
        this.spacePanned = false;
        this._updateCursor();
        if (!didPan) this.togglePlay();
      }
    });
  }

  _initInitialScene() {
    this.renderer.resize();
    const decoded = decodeScene(window.location.hash);
    if (decoded) {
      this._loadDecodedScene(decoded);
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const reqPreset = params.get('preset') || 'laplace';
    this.applyPreset(reqPreset);
  }

  _loadDecodedScene(decoded) {
    this.world.loadSerializedScene(decoded);
    this.synth.setScale(decoded.scaleId);
    this.synth.setRoot(decoded.rootKey);
    this.synth.setTimbre(decoded.timbre);
    if (this.els.presetMenuLabel) this.els.presetMenuLabel.textContent = '自定义场景';
    this._syncInspectorControls({
      subtitle: 'URL 共享自定义场景',
      description: '从网址编码即时重建的 N 体系统与星弦编排，可继续编辑并导出。',
    });
    this.renderer.fitToWorld(this.world.bodies, this.world.strings, null, this._getViewInsets());
  }

  applyPreset(presetId) {
    const preset = this.world.loadPreset(presetId);
    this.reversed = false;
    this.speedMultiplier = 1.0;
    this.world.paused = false;
    this.renderer.camera.followBodyId = null;

    this.synth.setScale(preset.scale);
    this.synth.setRoot(preset.root);
    this.synth.setTimbre(preset.timbre);

    if (this.els.presetMenuLabel) {
      this.els.presetMenuLabel.textContent = preset.name;
    }
    for (const item of this.els.presetItems) {
      item.classList.toggle('is-active', item.dataset.preset === preset.id);
    }

    this._syncInspectorControls({
      subtitle: preset.subtitle,
      description: preset.description,
    });
    this._syncTransportUI();
    this._syncFocusPill();
    this.renderer.fitToWorld(this.world.bodies, this.world.strings, preset.cameraZoom, this._getViewInsets());
  }

  _syncInspectorControls({ subtitle, description }) {
    if (this.els.presetSubtitle) this.els.presetSubtitle.textContent = subtitle;
    if (this.els.presetDesc) this.els.presetDesc.textContent = description;

    if (this.els.scaleSelect) this.els.scaleSelect.value = this.synth.scaleId;
    for (const btn of this.els.timbreBtns) {
      btn.classList.toggle('is-active', btn.dataset.timbre === this.synth.timbre);
    }
    for (const btn of this.els.rootBtns) {
      btn.classList.toggle('is-active', btn.dataset.root === this.synth.rootKey);
    }
    if (this.els.gravitySlider) this.els.gravitySlider.value = String(this.world.G);
    if (this.els.gravityValue) this.els.gravityValue.textContent = String(Math.round(this.world.G));
    if (this.els.toggleMergers) this.els.toggleMergers.checked = this.world.mergers;
  }

  setTool(tool) {
    this.activeTool = tool;
    this.dragState = null;
    this.hoveredPin = null;
    this.hoveredStringId = null;
    this.anchorPending = false;
    this.els.btnPlaceAnchor?.setAttribute('aria-pressed', 'false');
    for (const btn of this.els.toolBtns) {
      btn.classList.toggle('is-active', btn.dataset.tool === tool);
    }
    this.els.btnMassCycle?.classList.toggle('is-hidden', tool !== 'launch');
    this._updateCursor();
  }

  setMassKey(key) {
    const profile = MASS_PROFILES[key];
    if (!profile) return;
    this.massKey = key;
    if (this.els.massCycleLabel) this.els.massCycleLabel.textContent = profile.label;
    if (this.els.massCycleDot) this.els.massCycleDot.style.background = profile.color;
  }

  togglePlay() {
    this.world.paused = !this.world.paused;
    this._syncTransportUI();
  }

  toggleReverse() {
    this.reversed = !this.reversed;
    this._syncTransportUI();
    this.showToast(this.reversed ? '时间反演启动 (-1× 辛积分逆向回溯)' : '已恢复正向时间流动');
  }

  _syncTransportUI() {
    this.world.timeScale = (this.reversed ? -1 : 1) * this.speedMultiplier;
    if (this.els.btnPlay) {
      this.els.btnPlay.textContent = this.world.paused ? '继续' : '暂停';
    }
    if (this.els.btnReverse) {
      this.els.btnReverse.setAttribute('aria-pressed', String(this.reversed));
      this.els.btnReverse.textContent = this.reversed ? '反演 -1×' : '反演';
    }
    this.els.reverseBanner?.classList.toggle('is-hidden', !this.reversed);
    if (this.els.speedSlider) {
      this.els.speedSlider.value = String(this.speedMultiplier);
    }
    if (this.els.speedValue) {
      const sign = this.reversed ? '-' : '';
      this.els.speedValue.textContent = `${sign}${this.speedMultiplier.toFixed(2).replace(/\.00$/, '.0')}×`;
    }
  }

  _syncFocusPill() {
    const body = this.renderer.camera.followBodyId
      ? this.world.bodies.find((b) => b.id === this.renderer.camera.followBodyId)
      : null;
    if (!body) {
      this.els.bodyFocusPill?.classList.add('is-hidden');
      return;
    }
    this.els.bodyFocusPill?.classList.remove('is-hidden');
    if (this.els.focusBodyLabel) {
      const spd = Math.round(Math.hypot(body.vx, body.vy));
      this.els.focusBodyLabel.textContent = `追踪 #${body.id} · v=${spd} · m=${Math.round(body.mass)}`;
    }
  }

  _setInspectorOpen(open) {
    this.els.inspector?.classList.toggle('is-open', open);
    this.els.inspector?.setAttribute('aria-hidden', String(!open));
    this.els.btnInspector?.setAttribute('aria-expanded', String(open));
  }

  async _unlockAudioOnGesture() {
    if (this.userMuted || this.synth.isReady()) return;
    await this.synth.unlock();
    this._syncAudioPill();
  }

  _syncAudioPill() {
    const active = this.synth.isReady() && !this.userMuted;
    this.els.btnAudio?.setAttribute('aria-pressed', String(active));
    if (this.els.audioStatusLabel) {
      this.els.audioStatusLabel.textContent = this.userMuted
        ? '静音'
        : this.synth.isReady()
          ? '声景'
          : '开启声景';
    }
  }

  _panForWorldX(wx) {
    const span = Math.max(180, (this.renderer.width * 0.45) / this.renderer.camera.zoom);
    return Math.max(-0.85, Math.min(0.85, (wx - this.renderer.camera.x) / span));
  }

  _handleWorldEvents({ stringEvents, periEvents, mergerEvents }) {
    for (const ev of stringEvents) {
      const len = stringLength(ev.string);
      const note = this.synth.noteForStringLength(len);
      ev.string.lastNote = note.label;
      this.synth.playStringPluck({
        freq: note.freq,
        intensity: ev.intensity,
        pan: this._panForWorldX(ev.x),
        brightness: ev.brightness ?? 0.5,
      });
      this.world.spawnCrossingRipple(ev.x, ev.y, ev.string.color);
      this.world.addFloatingNote(ev.x, ev.y - 10, note.label, ev.string.color);
    }

    for (const ev of periEvents) {
      const note = this.synth.noteForRadius(ev.radius);
      this.synth.playPeriapsisChime({
        freq: note.freq,
        intensity: 0.42,
        pan: this._panForWorldX(ev.body.x),
      });
    }

    for (const ev of mergerEvents) {
      const note = this.synth.noteForRadius(Math.hypot(ev.x, ev.y) + 90);
      this.synth.playMergerChord({
        freq: note.freq,
        pan: this._panForWorldX(ev.x),
      });
      this.world.addFloatingNote(ev.x, ev.y - 16, `${note.label} 吸积`, '#fde68a');
    }
  }

  _updateTelemetryDOM() {
    const t = this.world.telemetry;
    const driftStr = this.world.energyDrift.toExponential(2);

    if (this.els.hudTelemetryLine) {
      const dir = this.reversed ? ' · REV' : '';
      this.els.hudTelemetryLine.textContent = `YOSHIDA-4 · ΔE/E₀ ${driftStr} · ${this.world.bodies.length} 星 ${this.world.strings.length} 弦${dir}`;
    }

    if (this.els.statNotes) {
      this.els.statNotes.textContent = String(this.world.noteCount);
    }
    if (this.els.statKinetic) {
      this.els.statKinetic.textContent = formatSci(t.kinetic);
    }
    if (this.els.statPotential) {
      this.els.statPotential.textContent = formatSci(t.potential);
    }
    if (this.els.statTotal) {
      this.els.statTotal.textContent = formatSci(t.total);
    }
    if (this.els.statDrift) {
      this.els.statDrift.textContent = driftStr;
      this.els.statDrift.classList.toggle('is-good', this.world.energyDrift < 0.005);
      this.els.statDrift.classList.toggle('is-warn', this.world.energyDrift >= 0.005);
    }
    if (this.els.statTime) {
      const dir = this.reversed ? 'REV' : 'FWD';
      this.els.statTime.textContent = `${this.world.simTime.toFixed(1)}s ${dir}`;
    }
    this._syncFocusPill();
    this._drawEnergySparkline();
  }

  _drawEnergySparkline() {
    const ctx = this.sparkCtx;
    if (!ctx || !this.sparkCanvas) return;
    const w = this.sparkCanvas.width;
    const h = this.sparkCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const hist = this.world.energyHistory;
    if (!hist || hist.length < 2) return;

    let maxMag = 1;
    for (const pt of hist) {
      maxMag = Math.max(maxMag, pt.k, Math.abs(pt.u), Math.abs(pt.total));
    }

    const mapY = (val) => h - 4 - (Math.max(0, val) / maxMag) * (h - 8);
    const drawLine = (getter, color, dash = null) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      if (dash) ctx.setLineDash(dash);
      ctx.beginPath();
      for (let i = 0; i < hist.length; i++) {
        const x = (i / (hist.length - 1)) * w;
        const y = mapY(getter(hist[i]));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    drawLine((p) => Math.abs(p.u), 'rgba(226, 168, 75, 0.8)');
    drawLine((p) => p.k, 'rgba(56, 189, 248, 0.9)');
    drawLine((p) => Math.abs(p.total), 'rgba(45, 212, 191, 0.85)', [3, 3]);
  }

  _drawOscilloscope() {
    const ctx = this.oscCtx;
    if (!ctx || !this.oscCanvas) return;
    const w = this.oscCanvas.width;
    const h = this.oscCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const active = this.synth.getWaveformData(this.waveBuffer);
    ctx.strokeStyle = active ? '#7dd3fc' : 'rgba(226, 168, 75, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const step = w / this.waveBuffer.length;
    for (let i = 0; i < this.waveBuffer.length; i++) {
      const v = (this.waveBuffer[i] - 128) / 128;
      const x = i * step;
      const y = h * 0.5 + v * (h * 0.44);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  showToast(msg) {
    if (!this.els.toast) return;
    this.els.toast.textContent = msg;
    this.els.toast.classList.add('is-visible');
    if (this._toastTimer) window.clearTimeout(this._toastTimer);
    this._toastTimer = window.setTimeout(() => {
      this.els.toast?.classList.remove('is-visible');
      this._toastTimer = null;
    }, 2200);
  }

  start() {
    if (this._rafId !== null) return;
    this._lastTime = performance.now();
    const frame = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) * 0.001));
      this._lastTime = now;

      const events = this.world.step(dt);
      this._handleWorldEvents(events);
      this.renderer.updateCamera(this.world, dt);

      if (this.dragState?.kind === 'launch' && !this.world.paused && (this._telemetryCounter & 1) === 0) {
        const d = this.dragState;
        if (d.circularMode) {
          const circ = computeCircularVelocity(
            d.startX,
            d.startY,
            this.world.bodies,
            this.world.G,
            this.world.softening,
            d.clockwise
          );
          d.vx = circ.vx;
          d.vy = circ.vy;
        }
        d.prediction = predictOrbitPath(
          this.world.bodies,
          { x: d.startX, y: d.startY, vx: d.vx, vy: d.vy, mass: d.massProfile.mass },
          { G: this.world.G, softening: this.world.softening, strings: this.world.strings }
        );
      }

      const overlay = {
        strings: this.world.strings,
        hoveredPin: this.hoveredPin,
        hoveredStringId: this.hoveredStringId,
      };
      if (this.dragState?.kind === 'launch') overlay.launch = this.dragState;
      else if (this.dragState?.kind === 'string') overlay.stringDraft = this.dragState;
      if (this.activeTool === 'erase' && this.hoverWorld) {
        overlay.eraseCursor = {
          x: this.hoverWorld.x,
          y: this.hoverWorld.y,
          radius: 26 / this.renderer.camera.zoom,
        };
      }

      this.renderer.render(this.world, overlay, this.synth);
      this._drawOscilloscope();

      if ((this._telemetryCounter++ & 3) === 0) {
        this._updateTelemetryDOM();
      }

      this._rafId = window.requestAnimationFrame(frame);
    };
    this._rafId = window.requestAnimationFrame(frame);
  }
}

function formatSci(val) {
  if (!Number.isFinite(val)) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e6 || (abs > 0 && abs < 1e-2)) {
    return val.toExponential(2);
  }
  return Math.round(val).toLocaleString('en-US');
}
