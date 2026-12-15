import {
  ASPECT_RATIO_MAP,
  OPTICAL_PROFILE_MAP,
  applyProfileToImageData,
  computeAspectCrop,
  computeHistogram,
  computeOpticalAssists,
  drawHistogramSparkline,
  renderOpticalTestCard,
} from './optics.js';
import { ShutterAudio } from './shutter-audio.js';

const GRID_MODES = ['off', 'thirds', 'golden', 'crosshair'];
const GRID_LABELS = {
  off: '网格',
  thirds: '三分法',
  golden: '黄金比例',
  crosshair: '十字',
};

const TIMER_SECONDS = [0, 3, 10];
const MAX_ROLL_ITEMS = 18;

/**
 * 光影实景相机 PWA 主控类 (TrueView Optical Rangefinder)
 * 保持完全兼容原有 CameraApp 公共 API（含无 DOM / 单元测试沙箱保护），
 * 并提供非镜像校准、64阶实时直方图、Sobel 峰值对焦、斑马纹过曝提示与 EXIF 剥离本地导出。
 */
export class CameraApp {
  constructor() {
    this.video = document.getElementById('video');
    this.mainBtn = document.getElementById('main-btn');
    this.mirrorBtn = document.getElementById('mirror-btn');

    // Optional rangefinder DOM nodes (gracefully null in unit tests)
    this.demoCanvas = document.getElementById('demo-canvas');
    this.assistCanvas = document.getElementById('assist-canvas');
    this.histCanvas = document.getElementById('histogram-canvas');
    this.gridOverlay = document.getElementById('grid-overlay');
    this.aspectFrame = document.getElementById('aspect-frame');
    this.idleStage = document.getElementById('idle-stage');
    this.idleStatus = document.getElementById('idle-status');
    this.telemetryEl = document.getElementById('cam-telemetry');
    this.statusDot = document.getElementById('cam-status-dot');
    this.drawer = document.getElementById('camera-drawer');
    this.rollDrawer = document.getElementById('roll-drawer');
    this.rollListEl = document.getElementById('roll-list');
    this.rollThumbImg = document.getElementById('roll-thumb-img');
    this.rollEmptyIcon = document.getElementById('roll-empty-icon');
    this.rollCountEl = document.getElementById('roll-count');
    this.toastEl = document.getElementById('cam-toast');
    this.countdownEl = document.getElementById('timer-countdown');
    this.meterEvEl = document.getElementById('meter-ev');
    this.meterClipEl = document.getElementById('meter-clip');
    this.horizonIndicator = document.getElementById('horizon-indicator');
    this.horizonBar = document.getElementById('horizon-bar');

    this.gridBtn = document.getElementById('btn-grid');
    this.drawerBtn = document.getElementById('btn-drawer');
    this.closeDrawerBtn = document.getElementById('btn-close-drawer');
    this.rollBtn = document.getElementById('btn-roll');
    this.closeRollBtn = document.getElementById('btn-close-roll');
    this.clearRollBtn = document.getElementById('btn-clear-roll');
    this.flipBtn = document.getElementById('btn-flip');
    this.stopBtn = document.getElementById('btn-stop');
    this.peakingBtn = document.getElementById('btn-peaking');
    this.zebraBtn = document.getElementById('btn-zebra');
    this.soundBtn = document.getElementById('btn-shutter-sound');
    this.timerBtn = document.getElementById('btn-timer');
    this.formatBtn = document.getElementById('btn-format');
    this.demoBtn = document.getElementById('btn-demo-mode');
    this.zenBtn = document.getElementById('btn-zen-mode');
    this.zenExitBtn = document.getElementById('btn-zen-exit');
    this.idleStartBtn = document.getElementById('btn-idle-start');
    this.idleDemoBtn = document.getElementById('btn-idle-demo');

    // Core compatibility state
    this.stream = null;
    this.isMirrored = false;
    this.isRunning = false;
    this.isStarting = false;
    this._startSession = 0;

    // Extended optical rangefinder state
    this.isDemoMode = false;
    this.facingMode = 'user';
    this.profile = 'true';
    this.aspectRatio = 'full';
    this.gridMode = 'off';
    this.peakingEnabled = false;
    this.zebraEnabled = false;
    this.soundEnabled = true;
    this.timerSeconds = 0;
    this.exportFormat = 'jpeg';
    this.isZen = false;
    this.roll = [];

    this._audio = new ShutterAudio();
    this._rafId = null;
    this._lastAnalyzeAt = 0;
    this._toastTimer = null;
    this._countdownInterval = null;
    this._analysisCanvas = null;
    this._analysisCtx = null;
    this._lastTelemetry = null;
    this._boundListeners = [];

    this.init();
  }

  init() {
    this.bindEvents();
    this.checkBrowserSupport();
    this._syncUiState();
  }

  _on(el, type, fn, opts) {
    if (!el || typeof el.addEventListener !== 'function') return;
    el.addEventListener(type, fn, opts);
    this._boundListeners.push({ el, type, fn, opts });
  }

  bindEvents() {
    this._on(this.mainBtn, 'click', () => this.handleMainButtonClick());
    this._on(this.mirrorBtn, 'click', (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      this.toggleMirror();
    });

    this._on(this.idleStartBtn, 'click', () => this.startCamera());
    this._on(this.idleDemoBtn, 'click', () => this.startDemoMode());
    this._on(this.demoBtn, 'click', () => {
      if (this.isDemoMode) {
        this.stopCamera();
      } else {
        this.startDemoMode();
      }
    });

    this._on(this.stopBtn, 'click', () => this.stopCamera());
    this._on(this.flipBtn, 'click', () => this.flipCamera());
    this._on(this.gridBtn, 'click', () => this.cycleGridMode());
    this._on(this.peakingBtn, 'click', () => this.togglePeaking());
    this._on(this.zebraBtn, 'click', () => this.toggleZebra());
    this._on(this.soundBtn, 'click', () => {
      this.soundEnabled = !this.soundEnabled;
      this._audio.setEnabled(this.soundEnabled);
      this._syncUiState();
    });
    this._on(this.timerBtn, 'click', () => this.cycleTimer());
    this._on(this.formatBtn, 'click', () => this.toggleExportFormat());
    this._on(this.zenBtn, 'click', () => this.setZenMode(true));
    this._on(this.zenExitBtn, 'click', () => this.setZenMode(false));

    this._on(this.drawerBtn, 'click', () => this.toggleDrawer('inspector'));
    this._on(this.closeDrawerBtn, 'click', () => this.closeDrawers());
    this._on(this.rollBtn, 'click', () => this.toggleDrawer('roll'));
    this._on(this.closeRollBtn, 'click', () => this.closeDrawers());
    this._on(this.clearRollBtn, 'click', () => this.clearRoll());

    if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('[data-profile]').forEach((btn) => {
        this._on(btn, 'click', () => this.setProfile(btn.dataset.profile));
      });
      document.querySelectorAll('[data-aspect]').forEach((btn) => {
        this._on(btn, 'click', () => this.setAspectRatio(btn.dataset.aspect));
      });
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this._on(window, 'keydown', (e) => this._handleKeydown(e));
      this._on(window, 'resize', () => {
        this._syncAspectMask();
        this._sizeDemoCanvas();
        this._syncUiState();
      });
      this._on(window, 'deviceorientation', (e) => this._handleOrientation(e));
    }
  }

  _sizeDemoCanvas() {
    if (!this.demoCanvas) return;
    if (typeof window === 'undefined' || !window.innerWidth || !window.innerHeight) {
      this.demoCanvas.width = 960;
      this.demoCanvas.height = 540;
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vw >= vh) {
      this.demoCanvas.width = 960;
      this.demoCanvas.height = Math.max(420, Math.round(960 * (vh / vw)));
    } else {
      this.demoCanvas.width = Math.max(360, Math.round(960 * (vw / vh)));
      this.demoCanvas.height = 960;
    }
  }

  checkBrowserSupport() {
    if (!navigator?.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      console.error('浏览器不支持摄像头功能');
      if (this.idleStatus) {
        this.idleStatus.textContent = '当前环境未检测到实时摄像头 API，可直接启动「光学测试卡预览」体验全部视觉辅助功能。';
      }
    }
  }

  async handleMainButtonClick() {
    if (this.isRunning || this.isDemoMode) {
      await this.triggerShutterWithTimer();
    } else {
      await this.startCamera();
    }
  }

  async triggerShutterWithTimer() {
    if (!this.isRunning && !this.isDemoMode) return;
    if (this._countdownInterval) return;

    if (this.timerSeconds <= 0) {
      await this.takePhoto();
      return;
    }

    let remaining = this.timerSeconds;
    const renderCount = (n) => {
      if (this.countdownEl) {
        this.countdownEl.hidden = false;
        this.countdownEl.textContent = String(n);
      }
      this._audio.playTimerBeep(n <= 1);
    };

    renderCount(remaining);
    this._countdownInterval = setInterval(async () => {
      remaining--;
      if (remaining > 0) {
        renderCount(remaining);
      } else {
        clearInterval(this._countdownInterval);
        this._countdownInterval = null;
        if (this.countdownEl) this.countdownEl.hidden = true;
        await this.takePhoto();
      }
    }, 1000);
  }

  async startCamera() {
    if (this.isRunning || this.isStarting) return;
    if (this.isDemoMode) {
      this.stopDemoMode({ updateUi: false });
    }
    const getUserMedia = navigator?.mediaDevices?.getUserMedia;
    if (typeof getUserMedia !== 'function') {
      this.handleError(new Error('浏览器不支持摄像头功能'));
      return;
    }
    const session = ++this._startSession;
    this.isStarting = true;
    try {
      this.updateMainButton('启动中...', true);

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: this.facingMode,
        },
        audio: false,
      });

      if (session !== this._startSession) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      this.stream = stream;
      this.video.srcObject = this.stream;
      this.video.onloadedmetadata = async () => {
        if (session !== this._startSession) return;
        try {
          await this.video.play();
          if (session !== this._startSession) return;
          this.isRunning = true;
          this.isStarting = false;
          this.updateMainButton('拍照', false);
          if (this.mirrorBtn) this.mirrorBtn.disabled = false;
          this._applyLiveTransforms();
          this._syncUiState();
          this._startAnalysisLoop();
          this._showToast('实景镜头已就绪（默认非镜像）');
        } catch (err) {
          if (session !== this._startSession) return;
          this.stopCamera();
          this.handleError(err);
        }
      };
    } catch (error) {
      if (session !== this._startSession) return;
      this.isStarting = false;
      this.handleError(error);
    }
  }

  startDemoMode() {
    if (this.isRunning || this.stream) {
      this.stopCamera();
    }
    this._startSession++;
    this.isStarting = false;
    this.isDemoMode = true;
    this.isRunning = true;
    if (this.demoCanvas) {
      this.demoCanvas.hidden = false;
      this._sizeDemoCanvas();
    }
    if (this.video) this.video.hidden = true;
    this.updateMainButton('拍照', false);
    if (this.mirrorBtn) this.mirrorBtn.disabled = false;
    this._applyLiveTransforms();
    this._syncUiState();
    this._startAnalysisLoop();
    this._showToast('已进入光学测试卡校准模式');
  }

  stopDemoMode({ updateUi = true } = {}) {
    this.isDemoMode = false;
    if (this.demoCanvas) this.demoCanvas.hidden = true;
    if (this.video) this.video.hidden = false;
    if (updateUi) this._syncUiState();
  }

  stopCamera() {
    this._startSession++;
    this.isStarting = false;
    if (this._countdownInterval) {
      clearInterval(this._countdownInterval);
      this._countdownInterval = null;
      if (this.countdownEl) this.countdownEl.hidden = true;
    }
    this._stopAnalysisLoop();
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.onloadedmetadata = null;
      this.video.srcObject = null;
      this.video.hidden = false;
    }
    this.stopDemoMode({ updateUi: false });
    this.isRunning = false;
    this.updateMainButton('启动', false);
    if (this.mirrorBtn) this.mirrorBtn.disabled = true;
    this._clearAssistCanvas();
    this._syncUiState();
  }

  async flipCamera() {
    this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
    if (this.isDemoMode) {
      this._showToast(`已切换镜头朝向预设：${this.facingMode === 'user' ? '前置' : '后置'}`);
      return;
    }
    if (!this.isRunning) {
      this._showToast(`默认镜头已设为：${this.facingMode === 'user' ? '前置' : '后置'}`);
      return;
    }
    this.stopCamera();
    await this.startCamera();
  }

  handleError(error) {
    console.error('摄像头错误:', error);
    this.updateMainButton('启动', false);
    if (this.idleStatus) {
      this.idleStatus.textContent = '无法访问摄像头（可能被拒绝或无可用硬件）。可点击右侧「光学测试卡预览」离线体验全套光学与导出功能。';
    }
    this._showToast('未能打开摄像头，可一键体验光学测试卡');
  }

  updateMainButton(text, disabled) {
    if (!this.mainBtn) return;
    this.mainBtn.textContent = text;
    this.mainBtn.disabled = disabled;

    if (text === '启动中...') {
      this.mainBtn.classList?.add('loading');
    } else {
      this.mainBtn.classList?.remove('loading');
    }
  }

  toggleMirror() {
    if (!this.isRunning && !this.isDemoMode) {
      return;
    }

    this.isMirrored = !this.isMirrored;

    if (this.isMirrored) {
      if (this.video?.style) this.video.style.transform = 'scaleX(-1)';
      if (this.mirrorBtn) {
        this.mirrorBtn.textContent = '镜像';
        this.mirrorBtn.classList?.add('is-mirrored');
      }
    } else {
      if (this.video?.style) this.video.style.transform = 'scaleX(1)';
      if (this.mirrorBtn) {
        this.mirrorBtn.textContent = '非镜像';
        this.mirrorBtn.classList?.remove('is-mirrored');
      }
    }
    this._applyLiveTransforms();
    this._syncUiState();
  }

  setProfile(profileId) {
    if (!OPTICAL_PROFILE_MAP[profileId]) return;
    this.profile = profileId;
    this._applyLiveTransforms();
    this._syncUiState();
    this._showToast(`色彩方案：${OPTICAL_PROFILE_MAP[profileId].label}`);
  }

  setAspectRatio(aspectId) {
    if (!ASPECT_RATIO_MAP[aspectId]) return;
    this.aspectRatio = aspectId;
    this._syncAspectMask();
    this._syncUiState();
  }

  cycleGridMode() {
    const idx = GRID_MODES.indexOf(this.gridMode);
    this.gridMode = GRID_MODES[(idx + 1) % GRID_MODES.length];
    this._renderGridOverlay();
    this._syncUiState();
  }

  togglePeaking() {
    this.peakingEnabled = !this.peakingEnabled;
    if (!this.peakingEnabled && !this.zebraEnabled) this._clearAssistCanvas();
    this._syncUiState();
    this._showToast(this.peakingEnabled ? '已开启 Sobel 峰值对焦辅助' : '已关闭峰值对焦');
  }

  toggleZebra() {
    this.zebraEnabled = !this.zebraEnabled;
    if (!this.peakingEnabled && !this.zebraEnabled) this._clearAssistCanvas();
    this._syncUiState();
    this._showToast(this.zebraEnabled ? '已开启斑马纹过曝提示' : '已关闭斑马纹提示');
  }

  cycleTimer() {
    const idx = TIMER_SECONDS.indexOf(this.timerSeconds);
    this.timerSeconds = TIMER_SECONDS[(idx + 1) % TIMER_SECONDS.length];
    this._syncUiState();
  }

  toggleExportFormat() {
    this.exportFormat = this.exportFormat === 'jpeg' ? 'png' : 'jpeg';
    this._syncUiState();
  }

  setZenMode(enabled) {
    this.isZen = Boolean(enabled);
    if (typeof document !== 'undefined' && document.body?.classList) {
      document.body.classList.toggle('is-zen', this.isZen);
    }
    if (this.isZen) this.closeDrawers();
  }

  toggleDrawer(which) {
    const openInspector = which === 'inspector' && !this.drawer?.classList?.contains('is-open');
    const openRoll = which === 'roll' && !this.rollDrawer?.classList?.contains('is-open');

    this.drawer?.classList?.toggle('is-open', openInspector);
    this.drawer?.setAttribute?.('aria-hidden', String(!openInspector));
    this.drawerBtn?.setAttribute?.('aria-expanded', String(openInspector));

    this.rollDrawer?.classList?.toggle('is-open', openRoll);
    this.rollDrawer?.setAttribute?.('aria-hidden', String(!openRoll));
    if (openRoll) this._renderRollList();
  }

  closeDrawers() {
    this.drawer?.classList?.remove('is-open');
    this.drawer?.setAttribute?.('aria-hidden', 'true');
    this.drawerBtn?.setAttribute?.('aria-expanded', 'false');
    this.rollDrawer?.classList?.remove('is-open');
    this.rollDrawer?.setAttribute?.('aria-hidden', 'true');
  }

  _getActiveSourceSize() {
    if (this.isDemoMode && this.demoCanvas) {
      return {
        source: this.demoCanvas,
        width: this.demoCanvas.width || 960,
        height: this.demoCanvas.height || 540,
      };
    }
    if (this.isRunning && this.video?.videoWidth && this.video?.videoHeight) {
      return {
        source: this.video,
        width: this.video.videoWidth,
        height: this.video.videoHeight,
      };
    }
    return null;
  }

  async takePhoto() {
    const active = this._getActiveSourceSize();
    if (!active) return;

    try {
      const crop = computeAspectCrop(active.width, active.height, this.aspectRatio);
      const canvas = this.createCanvas();
      const ctx = canvas.getContext('2d');

      canvas.width = crop.outW;
      canvas.height = crop.outH;

      this.drawVideoFrame(ctx, canvas, active, crop);
      this.downloadPhoto(canvas);
      this.showFlash();
      this._audio.playShutter();
    } catch (error) {
      console.error('拍照失败:', error);
    }
  }

  createCanvas() {
    return document.createElement('canvas');
  }

  drawVideoFrame(ctx, canvas, active = null, crop = null) {
    const source = active?.source || (this.isDemoMode ? this.demoCanvas : this.video);
    const srcW = active?.width || (this.isDemoMode ? this.demoCanvas?.width : this.video?.videoWidth) || canvas.width;
    const srcH = active?.height || (this.isDemoMode ? this.demoCanvas?.height : this.video?.videoHeight) || canvas.height;
    const resolvedCrop = crop || computeAspectCrop(srcW, srcH, this.aspectRatio);

    ctx.save();
    if (this.isMirrored && !this.isDemoMode) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      // Center-aligned mirror slice
      const mirroredSx = srcW - resolvedCrop.sx - resolvedCrop.sw;
      ctx.drawImage(
        source,
        mirroredSx,
        resolvedCrop.sy,
        resolvedCrop.sw,
        resolvedCrop.sh,
        0,
        0,
        canvas.width,
        canvas.height
      );
    } else if (resolvedCrop.sx !== 0 || resolvedCrop.sy !== 0 || resolvedCrop.sw !== srcW || resolvedCrop.sh !== srcH) {
      ctx.drawImage(
        source,
        resolvedCrop.sx,
        resolvedCrop.sy,
        resolvedCrop.sw,
        resolvedCrop.sh,
        0,
        0,
        canvas.width,
        canvas.height
      );
    } else {
      if (this.isMirrored && !this.isDemoMode) {
        ctx.scale(-1, 1);
        ctx.drawImage(source, -canvas.width, 0, canvas.width, canvas.height);
      } else {
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      }
    }
    ctx.restore();

    if (this.profile !== 'true' && typeof ctx.getImageData === 'function' && typeof ctx.putImageData === 'function') {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      applyProfileToImageData(imgData, this.profile);
      ctx.putImageData(imgData, 0, 0);
    }
  }

  downloadPhoto(canvas) {
    const mime = this.exportFormat === 'png' ? 'image/png' : 'image/jpeg';
    const ext = this.exportFormat === 'png' ? 'png' : 'jpg';
    const quality = this.exportFormat === 'png' ? undefined : 0.92;
    const filename = `trueview_${Date.now()}.${ext}`;

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const canCreateUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
        const url = canCreateUrl ? URL.createObjectURL(blob) : '';
        if (url && typeof document?.createElement === 'function') {
          const link = document.createElement('a');
          link.href = url;
          link.download = filename;
          link.click?.();
          this._recordToRoll({
            url,
            filename,
            width: canvas.width,
            height: canvas.height,
            profile: this.profile,
            mirrored: this.isMirrored,
          });
        }
        this._showToast(`已导出 ${canvas.width}×${canvas.height} ${ext.toUpperCase()}（EXIF 已剥离）`);
      },
      mime,
      quality
    );
  }

  _recordToRoll(entry) {
    this.roll.unshift(entry);
    while (this.roll.length > MAX_ROLL_ITEMS) {
      const removed = this.roll.pop();
      if (removed?.url && typeof URL?.revokeObjectURL === 'function') {
        URL.revokeObjectURL(removed.url);
      }
    }
    this._syncRollThumb();
  }

  clearRoll() {
    for (const item of this.roll) {
      if (item?.url && typeof URL?.revokeObjectURL === 'function') {
        URL.revokeObjectURL(item.url);
      }
    }
    this.roll = [];
    this._syncRollThumb();
    this._renderRollList();
  }

  _syncRollThumb() {
    if (this.rollCountEl) {
      this.rollCountEl.textContent = String(this.roll.length);
    }
    if (this.rollThumbImg && this.rollEmptyIcon) {
      if (this.roll.length > 0 && this.roll[0].url) {
        this.rollThumbImg.src = this.roll[0].url;
        this.rollThumbImg.hidden = false;
        this.rollEmptyIcon.hidden = true;
      } else {
        this.rollThumbImg.removeAttribute?.('src');
        this.rollThumbImg.hidden = true;
        this.rollEmptyIcon.hidden = false;
      }
    }
  }

  _renderRollList() {
    if (!this.rollListEl || typeof document?.createElement !== 'function') return;
    this.rollListEl.innerHTML = '';
    if (this.roll.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'cam-roll-empty';
      empty.textContent = '本次暂未拍摄照片；按下快门后，本地 EXIF 剥离成片将显示于此。';
      this.rollListEl.appendChild(empty);
      return;
    }

    for (const item of this.roll) {
      const card = document.createElement('div');
      card.className = 'cam-roll-item';

      const img = document.createElement('img');
      img.src = item.url;
      img.alt = item.filename;

      const meta = document.createElement('div');
      meta.className = 'cam-roll-meta';

      const span = document.createElement('span');
      span.textContent = `${item.width}×${item.height}`;

      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'cam-roll-dl';
      dlBtn.textContent = '下载';
      dlBtn.addEventListener('click', () => {
        const a = document.createElement('a');
        a.href = item.url;
        a.download = item.filename;
        a.click?.();
      });

      meta.appendChild(span);
      meta.appendChild(dlBtn);
      card.appendChild(img);
      card.appendChild(meta);
      this.rollListEl.appendChild(card);
    }
  }

  showFlash() {
    const flashEl = typeof document?.getElementById === 'function' ? document.getElementById('flash') : null;
    if (!flashEl || !flashEl.style) return;
    flashEl.style.opacity = '1';
    setTimeout(() => {
      flashEl.style.opacity = '0';
    }, 100);
  }

  _applyLiveTransforms() {
    const filterCss = OPTICAL_PROFILE_MAP[this.profile]?.cssFilter || 'none';
    if (this.video?.style) {
      this.video.style.transform = this.isMirrored ? 'scaleX(-1)' : 'scaleX(1)';
      this.video.style.filter = filterCss;
    }
    if (this.demoCanvas?.style) {
      this.demoCanvas.style.filter = filterCss;
    }
  }

  _renderGridOverlay() {
    if (!this.gridOverlay) return;
    const svgNs = 'http://www.w3.org/2000/svg';
    this.gridOverlay.innerHTML = '';
    if (this.gridMode === 'off') return;

    const addLine = (x1, y1, x2, y2, cls = '') => {
      const line = document.createElementNS(svgNs, 'line');
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      if (cls) line.setAttribute('class', cls);
      this.gridOverlay.appendChild(line);
    };

    if (this.gridMode === 'thirds') {
      addLine(33.33, 0, 33.33, 100);
      addLine(66.67, 0, 66.67, 100);
      addLine(0, 33.33, 100, 33.33);
      addLine(0, 66.67, 100, 66.67);
    } else if (this.gridMode === 'golden') {
      addLine(38.2, 0, 38.2, 100);
      addLine(61.8, 0, 61.8, 100);
      addLine(0, 38.2, 100, 38.2);
      addLine(0, 61.8, 100, 61.8);
    } else if (this.gridMode === 'crosshair') {
      addLine(50, 12, 50, 88);
      addLine(12, 50, 88, 50);
      const c = document.createElementNS(svgNs, 'circle');
      c.setAttribute('cx', '50');
      c.setAttribute('cy', '50');
      c.setAttribute('r', '9');
      c.setAttribute('class', 'grid-accent');
      this.gridOverlay.appendChild(c);
    }
  }

  _syncAspectMask() {
    if (!this.aspectFrame) return;
    const spec = ASPECT_RATIO_MAP[this.aspectRatio];
    if (!spec || !spec.ratio || typeof window === 'undefined') {
      this.aspectFrame.classList?.remove('is-cropped');
      this.aspectFrame.style.width = '100%';
      this.aspectFrame.style.height = '100%';
      return;
    }

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const viewRatio = vw / vh;
    let w = vw;
    let h = vh;
    if (viewRatio > spec.ratio) {
      w = Math.round(vh * spec.ratio);
    } else {
      h = Math.round(vw / spec.ratio);
    }
    this.aspectFrame.style.width = `${w}px`;
    this.aspectFrame.style.height = `${h}px`;
    this.aspectFrame.classList?.add('is-cropped');
  }

  _syncUiState() {
    const active = this.isRunning || this.isDemoMode;
    this.idleStage?.classList?.toggle('is-hidden', active);

    if (this.stopBtn) {
      this.stopBtn.hidden = !active;
    }
    if (this.statusDot) {
      this.statusDot.classList?.toggle('is-live', this.isRunning && !this.isDemoMode);
      this.statusDot.classList?.toggle('is-demo', this.isDemoMode);
    }
    if (this.telemetryEl) {
      const compact = typeof window !== 'undefined' && window.innerWidth <= 520;
      if (this.isDemoMode) {
        const res = `${this.demoCanvas?.width || 960}×${this.demoCanvas?.height || 540}`;
        this.telemetryEl.textContent = compact
          ? `${this.isMirrored ? '镜像' : '真实'} · 校准靶`
          : `${this.isMirrored ? '镜像' : '真实'} · TEST CARD · ${res}`;
      } else if (this.isRunning) {
        const res = this.video?.videoWidth ? `${this.video.videoWidth}×${this.video.videoHeight}` : 'HD';
        this.telemetryEl.textContent = compact
          ? `${this.isMirrored ? '镜像' : '真实'} · ${this.video?.videoHeight || 720}p`
          : `${this.isMirrored ? '镜像' : '真实'} · ${res}`;
      } else {
        this.telemetryEl.textContent = compact ? '待命 · 实景' : '待命 · 非镜像实景';
      }
    }

    if (this.gridBtn) {
      this.gridBtn.textContent = GRID_LABELS[this.gridMode] || '网格';
      this.gridBtn.setAttribute?.('aria-pressed', String(this.gridMode !== 'off'));
    }
    this.peakingBtn?.setAttribute?.('aria-pressed', String(this.peakingEnabled));
    this.zebraBtn?.setAttribute?.('aria-pressed', String(this.zebraEnabled));
    this.soundBtn?.setAttribute?.('aria-pressed', String(this.soundEnabled));
    this.demoBtn?.setAttribute?.('aria-pressed', String(this.isDemoMode));
    if (this.timerBtn) {
      this.timerBtn.textContent = this.timerSeconds > 0 ? `倒计时: ${this.timerSeconds}s` : '倒计时: 关';
      this.timerBtn.setAttribute?.('aria-pressed', String(this.timerSeconds > 0));
    }
    if (this.formatBtn) {
      this.formatBtn.textContent = `格式: ${this.exportFormat === 'png' ? 'PNG' : 'JPG'}`;
    }

    if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('[data-profile]').forEach((btn) => {
        btn.classList?.toggle('is-active', btn.dataset.profile === this.profile);
      });
      document.querySelectorAll('[data-aspect]').forEach((btn) => {
        btn.classList?.toggle('is-active', btn.dataset.aspect === this.aspectRatio);
      });
    }
  }

  _startAnalysisLoop() {
    if (this._rafId !== null || typeof requestAnimationFrame !== 'function') return;
    const step = (now) => {
      if (!this.isRunning && !this.isDemoMode) {
        this._rafId = null;
        return;
      }
      if (this.isDemoMode && this.demoCanvas) {
        const dCtx = this.demoCanvas.getContext('2d');
        if (dCtx) {
          renderOpticalTestCard(dCtx, this.demoCanvas.width, this.demoCanvas.height, now * 0.001, {
            mirrored: this.isMirrored,
          });
        }
      }
      if (now - this._lastAnalyzeAt >= 70) {
        this._lastAnalyzeAt = now;
        this._analyzeFrame(now * 0.001);
      }
      this._rafId = requestAnimationFrame(step);
    };
    this._rafId = requestAnimationFrame(step);
  }

  _stopAnalysisLoop() {
    if (this._rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  _clearAssistCanvas() {
    if (!this.assistCanvas) return;
    const ctx = this.assistCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, this.assistCanvas.width, this.assistCanvas.height);
    }
  }

  _analyzeFrame(timeSec) {
    const active = this._getActiveSourceSize();
    if (!active || typeof document?.createElement !== 'function') return;

    const targetW = active.width >= active.height ? 240 : Math.max(96, Math.round(240 * (active.width / active.height)));
    const targetH = active.height > active.width ? 240 : Math.max(96, Math.round(240 * (active.height / active.width)));

    if (!this._analysisCanvas) {
      this._analysisCanvas = this.createCanvas();
      this._analysisCtx = this._analysisCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (this._analysisCanvas.width !== targetW || this._analysisCanvas.height !== targetH) {
      this._analysisCanvas.width = targetW;
      this._analysisCanvas.height = targetH;
    }
    const aW = this._analysisCanvas.width;
    const aH = this._analysisCanvas.height;
    const aCtx = this._analysisCtx;
    if (!aCtx) return;

    aCtx.save();
    aCtx.clearRect(0, 0, aW, aH);
    if (this.isMirrored && !this.isDemoMode) {
      aCtx.translate(aW, 0);
      aCtx.scale(-1, 1);
    }
    aCtx.drawImage(active.source, 0, 0, aW, aH);
    aCtx.restore();

    const frame = aCtx.getImageData(0, 0, aW, aH);
    const hist = computeHistogram(frame.data, aW, aH, 64);
    this._lastTelemetry = hist;

    if (this.histCanvas) {
      const hCtx = this.histCanvas.getContext('2d');
      drawHistogramSparkline(hCtx, this.histCanvas.width, this.histCanvas.height, hist);
    }
    if (this.meterEvEl) {
      const sign = hist.evOffset >= 0 ? '+' : '';
      this.meterEvEl.textContent = `${sign}${hist.evOffset.toFixed(2)} EV`;
    }
    if (this.meterClipEl) {
      this.meterClipEl.textContent = `${hist.shadowClipPct.toFixed(1)}% / ${hist.highlightClipPct.toFixed(1)}%`;
    }

    if ((this.peakingEnabled || this.zebraEnabled) && this.assistCanvas) {
      if (this.assistCanvas.width !== aW || this.assistCanvas.height !== aH) {
        this.assistCanvas.width = aW;
        this.assistCanvas.height = aH;
      }
      const { overlay } = computeOpticalAssists(frame.data, aW, aH, {
        peaking: this.peakingEnabled,
        zebra: this.zebraEnabled,
        phase: timeSec * 12,
      });
      const oCtx = this.assistCanvas.getContext('2d');
      if (oCtx) {
        const outImg = oCtx.createImageData(aW, aH);
        outImg.data.set(overlay);
        oCtx.putImageData(outImg, 0, 0);
      }
    }
  }

  _handleOrientation(ev) {
    if (!this.horizonIndicator || !this.horizonBar) return;
    if (typeof ev?.gamma !== 'number' || !this.isRunning) return;
    this.horizonIndicator.classList?.remove('is-hidden');
    const clamped = Math.max(-25, Math.min(25, ev.gamma));
    this.horizonBar.style.transform = `rotate(${(-clamped).toFixed(1)}deg)`;
    this.horizonBar.classList?.toggle('is-level', Math.abs(clamped) < 1.5);
  }

  _handleKeydown(e) {
    if (!e || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const k = String(e.key || '').toLowerCase();
    if (k === ' ') {
      e.preventDefault?.();
      this.handleMainButtonClick();
    } else if (k === 'm') {
      this.toggleMirror();
    } else if (k === 'g') {
      this.cycleGridMode();
    } else if (k === 'p') {
      this.togglePeaking();
    } else if (k === 'z') {
      this.toggleZebra();
    } else if (k === 't') {
      this.cycleTimer();
    } else if (k === 'f') {
      this.flipCamera();
    } else if (k === 'h') {
      this.setZenMode(!this.isZen);
    } else if (k === 'escape') {
      this.setZenMode(false);
      this.closeDrawers();
    }
  }

  _showToast(msg) {
    if (!this.toastEl) return;
    this.toastEl.textContent = msg;
    this.toastEl.classList?.add('is-visible');
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.toastEl?.classList?.remove('is-visible');
    }, 2400);
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const app = new CameraApp();
    if (typeof window !== 'undefined') {
      window.__TRUEVIEW_CAMERA__ = app;
      window.addEventListener('pagehide', () => app.stopCamera());
      const params = new URLSearchParams(window.location?.search || '');
      if (params.get('demo') === '1' || params.get('demo') === 'true') {
        app.startDemoMode();
      }
    }
  });
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    if (/^https?:$/.test(window.location?.protocol || '')) {
      navigator.serviceWorker.register('./sw.js');
    }
  });
}
