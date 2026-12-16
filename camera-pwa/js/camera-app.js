import { ShutterAudio } from './shutter-audio.js';

const LOOKS = Object.freeze([
  Object.freeze({ id: 'natural', label: '原彩', filter: 'none' }),
  Object.freeze({ id: 'mono', label: '黑白', filter: 'grayscale(1) contrast(1.2) brightness(1.02)' }),
  Object.freeze({ id: 'brass', label: '暖金', filter: 'sepia(0.24) contrast(1.08) saturate(1.1) brightness(1.02)' }),
]);

const GRIDS = ['off', 'thirds', 'cross'];

/**
 * Compute source crop rectangle matching CSS `object-fit: cover` viewport aspect ratio
 * so exported photos match screen framing and composition guides 1:1.
 */
export function computeCoverCrop(videoWidth, videoHeight, viewWidth, viewHeight) {
  if (!videoWidth || !videoHeight) return { sx: 0, sy: 0, sw: 0, sh: 0 };
  if (!viewWidth || !viewHeight) {
    return { sx: 0, sy: 0, sw: videoWidth, sh: videoHeight };
  }
  const srcRatio = videoWidth / videoHeight;
  const viewRatio = viewWidth / viewHeight;
  if (Math.abs(srcRatio - viewRatio) < 1e-3) {
    return { sx: 0, sy: 0, sw: videoWidth, sh: videoHeight };
  }
  if (srcRatio > viewRatio) {
    const sw = Math.max(1, Math.round(videoHeight * viewRatio));
    const sx = Math.max(0, Math.round((videoWidth - sw) * 0.5));
    return { sx, sy: 0, sw, sh: videoHeight };
  }
  const sh = Math.max(1, Math.round(videoWidth / viewRatio));
  const sy = Math.max(0, Math.round((videoHeight - sh) * 0.5));
  return { sx: 0, sy, sw: videoWidth, sh };
}

function supportsCanvasFilter(ctx) {
  if (!ctx || !('filter' in ctx)) return false;
  try {
    const prev = ctx.filter;
    ctx.filter = 'grayscale(1)';
    const supported = ctx.filter === 'grayscale(1)';
    ctx.filter = prev || 'none';
    return supported;
  } catch {
    return false;
  }
}

export function applyPixelLook(ctx, width, height, lookId) {
  if (lookId === 'natural' || typeof ctx?.getImageData !== 'function' || typeof ctx?.putImageData !== 'function') {
    return false;
  }
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

  if (lookId === 'mono') {
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      const v = clampByte((lum * 1.02 - 128) * 1.2 + 128);
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    }
  } else if (lookId === 'brass') {
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const sr = r * 0.76 + (r * 0.393 + g * 0.769 + b * 0.189) * 0.24;
      const sg = g * 0.76 + (r * 0.349 + g * 0.686 + b * 0.168) * 0.24;
      const sb = b * 0.76 + (r * 0.272 + g * 0.534 + b * 0.131) * 0.24;
      d[i] = clampByte((sr * 1.02 - 128) * 1.08 + 128);
      d[i + 1] = clampByte((sg * 1.02 - 128) * 1.08 + 128);
      d[i + 2] = clampByte((sb * 1.0 - 128) * 1.06 + 128);
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return true;
}

/**
 * 实景相机 PWA 主控类 (TrueView)
 * 默认非镜像真实视角，支持所见即所得裁剪导出、像素级滤镜回退、构图网格与外设断连恢复。
 */
export class CameraApp {
  constructor() {
    this.video = document.getElementById('video');
    this.mainBtn = document.getElementById('main-btn');
    this.mirrorBtn = document.getElementById('mirror-btn');

    this.idleStage = document.getElementById('idle-stage');
    this.idleStatus = document.getElementById('idle-status');
    this.idleStartBtn = document.getElementById('btn-idle-start');
    this.gridOverlay = document.getElementById('grid-overlay');
    this.gridBtn = document.getElementById('btn-grid');
    this.lookBtn = document.getElementById('btn-look');
    this.flipBtn = document.getElementById('btn-flip');
    this.stopBtn = document.getElementById('btn-stop');
    this.toastEl = document.getElementById('cam-toast');

    this.stream = null;
    this.isMirrored = false;
    this.isRunning = false;
    this.isStarting = false;
    this._startSession = 0;

    this.facingMode = 'user';
    this.lookIndex = 0;
    this.gridIndex = 0;
    this._audio = new ShutterAudio();
    this._toastTimer = null;
    this._flashTimer = null;
    this._exportCanvas = null;
    this._trackCleanup = [];

    this._onKeyDown = null;
    this.init();
  }

  init() {
    this.bindEvents();
    this.checkBrowserSupport();
    this._syncUiState();
  }

  bindEvents() {
    this.mainBtn?.addEventListener?.('click', () => this.handleMainButtonClick());
    this.mirrorBtn?.addEventListener?.('click', (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      this.toggleMirror();
    });
    this.idleStartBtn?.addEventListener?.('click', () => this.startCamera());
    this.gridBtn?.addEventListener?.('click', () => this.cycleGrid());
    this.lookBtn?.addEventListener?.('click', () => this.cycleLook());
    this.flipBtn?.addEventListener?.('click', () => this.flipCamera());
    this.stopBtn?.addEventListener?.('click', () => this.stopCamera());

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this._onKeyDown = (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
        const k = String(e.key || '').toLowerCase();
        if (k === ' ') {
          if (e.target?.closest?.('button, a, input, select, textarea')) return;
          e.preventDefault?.();
          this.handleMainButtonClick();
        } else if (k === 'm') {
          this.toggleMirror();
        } else if (k === 'g') {
          this.cycleGrid();
        } else if (k === 'f') {
          this.flipCamera();
        }
      };
      window.addEventListener('keydown', this._onKeyDown);
    }
  }

  checkBrowserSupport() {
    if (!navigator?.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      console.error('浏览器不支持摄像头功能');
      if (this.idleStatus) {
        this.idleStatus.textContent = '当前浏览器或无权限访问摄像头，请使用 HTTPS 或现代浏览器开启权限。';
      }
    }
  }

  async handleMainButtonClick() {
    if (this.isRunning) {
      await this.takePhoto();
    } else {
      await this.startCamera();
    }
  }

  _clearTrackListeners() {
    for (const off of this._trackCleanup) off();
    this._trackCleanup = [];
  }

  async startCamera() {
    if (this.isRunning || this.isStarting) return;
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

      this._clearTrackListeners();
      for (const track of stream.getTracks()) {
        if (typeof track.addEventListener === 'function') {
          const onEnded = () => {
            if (session !== this._startSession) return;
            this.stopCamera();
            this._showToast('摄像头连接已断开');
          };
          track.addEventListener('ended', onEnded, { once: true });
          this._trackCleanup.push(() => track.removeEventListener?.('ended', onEnded));
        }
      }

      this.stream = stream;
      let metadataHandled = false;

      // Bind metadata and error handlers BEFORE assigning srcObject to eliminate race
      this.video.onloadedmetadata = async () => {
        if (metadataHandled || session !== this._startSession) return;
        metadataHandled = true;
        try {
          await this.video.play();
          if (session !== this._startSession) return;
          this.isRunning = true;
          this.isStarting = false;
          this.updateMainButton('拍照', false);
          if (this.mirrorBtn) this.mirrorBtn.disabled = false;
          this._applyTransforms();
          this._syncUiState();
          this._showToast('实景取景已就绪');
        } catch (err) {
          if (session !== this._startSession) return;
          this.stopCamera();
          this.handleError(err);
        }
      };

      this.video.onerror = () => {
        if (session !== this._startSession) return;
        this.stopCamera();
        this.handleError(new Error('视频流加载失败'));
      };

      this.video.srcObject = this.stream;
      if (Number(this.video.readyState) >= 1) {
        await this.video.onloadedmetadata();
      }
    } catch (error) {
      if (session !== this._startSession) return;
      this.isStarting = false;
      this.handleError(error);
    }
  }

  stopCamera() {
    this._startSession++;
    this.isStarting = false;
    this._clearTrackListeners();
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.onloadedmetadata = null;
      this.video.onerror = null;
      this.video.srcObject = null;
    }
    this.isRunning = false;
    this.updateMainButton('启动', false);
    if (this.mirrorBtn) this.mirrorBtn.disabled = true;
    this._syncUiState();
  }

  async flipCamera() {
    this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
    if (!this.isRunning && !this.isStarting) {
      this._showToast(`默认镜头已切换为：${this.facingMode === 'user' ? '前置' : '后置'}`);
      return;
    }
    this.stopCamera();
    await this.startCamera();
  }

  handleError(error) {
    console.error('摄像头错误:', error);
    this.updateMainButton('启动', false);
    if (this.idleStatus) {
      this.idleStatus.textContent = '未能获取摄像头权限或未检测到可用摄像头，请检查浏览器权限设置后重试。';
    }
    this._showToast('无法访问摄像头，请检查权限');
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
    if (!this.isRunning) return;
    this.isMirrored = !this.isMirrored;

    if (this.isMirrored) {
      if (this.video?.style) this.video.style.transform = 'scaleX(-1)';
      if (this.mirrorBtn) {
        this.mirrorBtn.textContent = '镜像';
        this.mirrorBtn.classList?.add('is-mirrored');
        this.mirrorBtn.setAttribute?.('aria-pressed', 'true');
      }
    } else {
      if (this.video?.style) this.video.style.transform = 'scaleX(1)';
      if (this.mirrorBtn) {
        this.mirrorBtn.textContent = '非镜像';
        this.mirrorBtn.classList?.remove('is-mirrored');
        this.mirrorBtn.setAttribute?.('aria-pressed', 'false');
      }
    }
  }

  cycleLook() {
    this.lookIndex = (this.lookIndex + 1) % LOOKS.length;
    this._applyTransforms();
    this._syncUiState();
  }

  cycleGrid() {
    this.gridIndex = (this.gridIndex + 1) % GRIDS.length;
    this._renderGrid();
    this._syncUiState();
  }

  async takePhoto() {
    if (!this.isRunning || !this.video?.videoWidth || !this.video?.videoHeight) return;

    try {
      const crop = computeCoverCrop(
        this.video.videoWidth,
        this.video.videoHeight,
        this.video.clientWidth || 0,
        this.video.clientHeight || 0
      );
      const canvas = this.createCanvas();
      const ctx = canvas.getContext('2d');

      canvas.width = crop.sw || this.video.videoWidth;
      canvas.height = crop.sh || this.video.videoHeight;

      this.drawVideoFrame(ctx, canvas, crop);
      this.downloadPhoto(canvas);
      this.showFlash();
      this._audio.playShutter();
    } catch (error) {
      console.error('拍照失败:', error);
    }
  }

  createCanvas() {
    if (!this._exportCanvas) {
      this._exportCanvas = document.createElement('canvas');
    }
    return this._exportCanvas;
  }

  drawVideoFrame(ctx, canvas, crop = null) {
    const src = crop || { sx: 0, sy: 0, sw: this.video.videoWidth, sh: this.video.videoHeight };
    const look = LOOKS[this.lookIndex] || LOOKS[0];
    const hasNativeFilter = look.filter === 'none' || supportsCanvasFilter(ctx);

    ctx.save();
    if (hasNativeFilter && look.filter !== 'none') {
      ctx.filter = look.filter;
    }

    if (this.isMirrored) {
      ctx.scale(-1, 1);
      ctx.drawImage(
        this.video,
        src.sx,
        src.sy,
        src.sw,
        src.sh,
        -canvas.width,
        0,
        canvas.width,
        canvas.height
      );
    } else {
      ctx.drawImage(
        this.video,
        src.sx,
        src.sy,
        src.sw,
        src.sh,
        0,
        0,
        canvas.width,
        canvas.height
      );
    }

    ctx.restore();

    if (!hasNativeFilter && look.id !== 'natural') {
      applyPixelLook(ctx, canvas.width, canvas.height, look.id);
    }
  }

  downloadPhoto(canvas) {
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const canCreateUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
        if (!canCreateUrl || typeof document?.createElement !== 'function') return;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `photo_${Date.now()}.jpg`;
        link.style.display = 'none';
        document.body?.appendChild?.(link);
        link.click?.();
        link.remove?.();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        this._showToast('照片已本地保存');
      },
      'image/jpeg',
      0.92
    );
  }

  showFlash() {
    const flashEl = typeof document?.getElementById === 'function' ? document.getElementById('flash') : null;
    if (!flashEl?.style) return;
    if (this._flashTimer) clearTimeout(this._flashTimer);
    flashEl.style.opacity = '1';
    this._flashTimer = setTimeout(() => {
      flashEl.style.opacity = '0';
      this._flashTimer = null;
    }, 100);
  }

  _applyTransforms() {
    if (!this.video?.style) return;
    const look = LOOKS[this.lookIndex] || LOOKS[0];
    this.video.style.transform = this.isMirrored ? 'scaleX(-1)' : 'scaleX(1)';
    this.video.style.filter = look.filter;
  }

  _renderGrid() {
    if (!this.gridOverlay || typeof document?.createElementNS !== 'function') return;
    const mode = GRIDS[this.gridIndex];
    const svgNs = 'http://www.w3.org/2000/svg';
    const lines = [];

    const makeLine = (x1, y1, x2, y2) => {
      const line = document.createElementNS(svgNs, 'line');
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      return line;
    };

    if (mode === 'thirds') {
      lines.push(
        makeLine(33.33, 0, 33.33, 100),
        makeLine(66.67, 0, 66.67, 100),
        makeLine(0, 33.33, 100, 33.33),
        makeLine(0, 66.67, 100, 66.67)
      );
    } else if (mode === 'cross') {
      lines.push(makeLine(50, 20, 50, 80), makeLine(20, 50, 80, 50));
    }

    this.gridOverlay.replaceChildren?.(...lines);
  }

  _syncUiState() {
    this.idleStage?.classList?.toggle('is-hidden', this.isRunning);
    if (this.stopBtn) this.stopBtn.hidden = !this.isRunning;

    if (this.mirrorBtn) {
      this.mirrorBtn.setAttribute?.('aria-pressed', String(this.isMirrored));
    }

    const look = LOOKS[this.lookIndex] || LOOKS[0];
    if (this.lookBtn) {
      this.lookBtn.textContent = look.label;
      this.lookBtn.setAttribute?.('aria-pressed', String(this.lookIndex !== 0));
    }

    const mode = GRIDS[this.gridIndex];
    if (this.gridBtn) {
      this.gridBtn.textContent = mode === 'thirds' ? '三分法' : mode === 'cross' ? '十字' : '网格';
      this.gridBtn.setAttribute?.('aria-pressed', String(mode !== 'off'));
    }
  }

  _showToast(msg) {
    if (!this.toastEl) return;
    this.toastEl.textContent = msg;
    this.toastEl.classList?.add('is-visible');
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.toastEl?.classList?.remove('is-visible');
    }, 2200);
  }

  destroy() {
    this.stopCamera();
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    if (this._flashTimer) {
      clearTimeout(this._flashTimer);
      this._flashTimer = null;
    }
    if (this._onKeyDown && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('keydown', this._onKeyDown);
      this._onKeyDown = null;
    }
    this._exportCanvas = null;
    this._audio.close();
  }
}

if (typeof document !== 'undefined') {
  const bootCamera = () => {
    const app = new CameraApp();
    if (typeof window !== 'undefined') {
      window.__TRUEVIEW_CAMERA__ = app;
      window.addEventListener('pagehide', () => app.destroy(), { once: true });
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootCamera, { once: true });
  } else {
    bootCamera();
  }
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    if (/^https?:$/.test(window.location?.protocol || '')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  });
}
