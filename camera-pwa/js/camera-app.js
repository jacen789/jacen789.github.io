import { ShutterAudio } from './shutter-audio.js';

const LOOKS = Object.freeze([
  Object.freeze({ id: 'natural', label: '原彩', filter: 'none' }),
  Object.freeze({ id: 'mono', label: '黑白', filter: 'grayscale(1) contrast(1.2) brightness(1.02)' }),
  Object.freeze({ id: 'brass', label: '暖金', filter: 'sepia(0.24) contrast(1.08) saturate(1.1) brightness(1.02)' }),
]);

const GRIDS = ['off', 'thirds', 'cross'];

/**
 * 实景相机 PWA 主控类 (TrueView)
 * 默认非镜像真实视角，支持极简构图网格、三档胶片色彩、前后镜头切换与本地去 EXIF 拍照导出。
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

    // Preserved core state
    this.stream = null;
    this.isMirrored = false;
    this.isRunning = false;
    this.isStarting = false;
    this._startSession = 0;

    // Minimal creative controls
    this.facingMode = 'user';
    this.lookIndex = 0;
    this.gridIndex = 0;
    this._audio = new ShutterAudio();
    this._toastTimer = null;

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
      window.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const k = String(e.key || '').toLowerCase();
        if (k === ' ') {
          e.preventDefault?.();
          this.handleMainButtonClick();
        } else if (k === 'm') {
          this.toggleMirror();
        } else if (k === 'g') {
          this.cycleGrid();
        } else if (k === 'f') {
          this.flipCamera();
        }
      });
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
          this._applyTransforms();
          this._syncUiState();
          this._showToast('实景取景已就绪');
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

  stopCamera() {
    this._startSession++;
    this.isStarting = false;
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.onloadedmetadata = null;
      this.video.srcObject = null;
    }
    this.isRunning = false;
    this.updateMainButton('启动', false);
    if (this.mirrorBtn) this.mirrorBtn.disabled = true;
    this._syncUiState();
  }

  async flipCamera() {
    this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
    if (!this.isRunning) {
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
      }
    } else {
      if (this.video?.style) this.video.style.transform = 'scaleX(1)';
      if (this.mirrorBtn) {
        this.mirrorBtn.textContent = '非镜像';
        this.mirrorBtn.classList?.remove('is-mirrored');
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
      const canvas = this.createCanvas();
      const ctx = canvas.getContext('2d');

      canvas.width = this.video.videoWidth;
      canvas.height = this.video.videoHeight;

      this.drawVideoFrame(ctx, canvas);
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

  drawVideoFrame(ctx, canvas) {
    ctx.save();
    const look = LOOKS[this.lookIndex] || LOOKS[0];
    if ('filter' in ctx && look.filter !== 'none') {
      ctx.filter = look.filter;
    }

    if (this.isMirrored) {
      ctx.scale(-1, 1);
      ctx.drawImage(this.video, -canvas.width, 0, canvas.width, canvas.height);
    } else {
      ctx.drawImage(this.video, 0, 0, canvas.width, canvas.height);
    }

    ctx.restore();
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
        link.click?.();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this._showToast('照片已本地保存');
      },
      'image/jpeg',
      0.92
    );
  }

  showFlash() {
    const flashEl = typeof document?.getElementById === 'function' ? document.getElementById('flash') : null;
    if (!flashEl?.style) return;
    flashEl.style.opacity = '1';
    setTimeout(() => {
      flashEl.style.opacity = '0';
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
    this.gridOverlay.innerHTML = '';
    if (mode === 'off') return;

    const addLine = (x1, y1, x2, y2) => {
      const line = document.createElementNS(svgNs, 'line');
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      this.gridOverlay.appendChild(line);
    };

    if (mode === 'thirds') {
      addLine(33.33, 0, 33.33, 100);
      addLine(66.67, 0, 66.67, 100);
      addLine(0, 33.33, 100, 33.33);
      addLine(0, 66.67, 100, 66.67);
    } else if (mode === 'cross') {
      addLine(50, 20, 50, 80);
      addLine(20, 50, 80, 50);
    }
  }

  _syncUiState() {
    this.idleStage?.classList?.toggle('is-hidden', this.isRunning);
    if (this.stopBtn) this.stopBtn.hidden = !this.isRunning;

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
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const app = new CameraApp();
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => app.stopCamera());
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
