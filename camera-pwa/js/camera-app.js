import { ShutterAudio } from './shutter-audio.js';
import { LOOKS, RATIOS, frameFor, encodePhoto } from './photo.js';

export { computeCoverCrop, applyPixelLook } from './photo.js';

const grids = ['off', 'thirds', 'cross'];
const delays = [0, 3, 10];
const byId = id => document.getElementById(id);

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
    this.facingMode = 'user';
    this.isMirrored = false;
    this.gridIndex = this.lookIndex = this.ratioIndex = this.delayIndex = 0;
    this.isRunning = this.isStarting = this.encoding = false;
    this.session = 0;
    this.audio = new ShutterAudio();
    this.listeners = new AbortController();
    this.bind();
    this.sync();
  }

  bind() {
    const listen = (el, event, fn) => el?.addEventListener?.(event, fn, { signal: this.listeners.signal });
    const actions = {
      'btn-idle-start': () => this.isStarting ? this.stopCamera() : this.startCamera(),
      'main-btn': () => this.shutter(),
      'btn-stop': () => this.stopCamera(),
      'btn-flip': () => this.flipCamera(),
      'btn-look': () => this.cycleLook(),
      'btn-grid': () => this.cycleGrid(),
      'mirror-btn': () => this.toggleMirror(),
      ratio: () => { this.ratioIndex = (this.ratioIndex + 1) % RATIOS.length; this.sync(); },
      timer: () => { this.delayIndex = (this.delayIndex + 1) % delays.length; this.sync(); },
      retake: () => this.resume(),
      import: () => byId('file').click(),
    };
    for (const [id, action] of Object.entries(actions)) listen(byId(id), 'click', action);
    listen(byId('file'), 'change', e => {
      const file = e.target.files[0];
      if (file) this.openFile(file);
      e.target.value = '';
    });
    listen(this.video, 'resize', () => this.fit());
    if (byId('workspace') && typeof ResizeObserver !== 'undefined') {
      this.resize = new ResizeObserver(() => this.fit());
      this.resize.observe(byId('workspace'));
    }
    listen(globalThis.window, 'keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const key = event.key.toLowerCase();
      if (key === 'escape') {
        if (this.timer) this.cancelTimer();
        else if (this.reviewUrl) this.resume();
        else this.stopCamera();
        return;
      }
      if (!this.isRunning || this.reviewUrl || this.encoding) return;
      if (key === ' ' && !event.target.closest('button,a,input')) {
        event.preventDefault();
        this.shutter();
      } else if (!this.timer) {
        const action = { g: 'btn-grid', l: 'btn-look', m: 'mirror-btn', f: 'btn-flip' }[key];
        if (action && !byId(action).hidden) actions[action]();
      }
    });
    listen(globalThis.document, 'visibilitychange', () => {
      if (document.hidden && (this.stream || this.isStarting)) this.disconnect();
    });
    listen(globalThis.window, 'pagehide', e => {
      if (e.persisted) this.disconnect();
      else this.destroy();
    });
  }

  async startCamera(switching = false) {
    if (this.isRunning || this.isStarting) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.status('请用支持摄像头的浏览器通过 HTTPS 打开，或导入照片。');
      return;
    }
    const session = ++this.session;
    this.isStarting = true;
    this.status('请允许浏览器访问摄像头。');
    this.sync();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1920 }, height: { ideal: 1080 },
          facingMode: switching ? { exact: this.facingMode } : { ideal: this.facingMode },
        },
        audio: false,
      });
      if (session !== this.session) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      const track = stream.getTracks()[0];
      this.facingMode = track.getSettings?.().facingMode || this.facingMode;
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
          this.sync();
          if (this.singleCamera) this.toast('仅检测到一个可用镜头');
          this.singleCamera = false;
        } catch (error) {
          if (session === this.session) this.handleError(error);
        }
      };
      this.video.srcObject = stream;
    } catch (error) {
      if (session !== this.session) return;
      this.handleError(error);
      if (switching && error.name === 'OverconstrainedError') {
        this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
        this.singleCamera = true;
        await this.startCamera();
      }
    }
  }

  async openFile(file) {
    this.stopCamera();
    const session = this.session;
    const url = URL.createObjectURL(file);
    this.fileUrl = url;
    this.image.src = url;
    try {
      await this.image.decode();
      if (session !== this.session) return;
      this.isRunning = true;
      this.sync();
    } catch {
      if (session !== this.session) return;
      this.stopCamera();
      this.status('无法读取这张图片，请尝试 JPEG 或 PNG 文件。');
    }
  }

  disconnect() {
    this.cancelTimer();
    if (this.fileUrl) return;
    this.session++;
    this.isStarting = this.isRunning = this.encoding = false;
    for (const track of this.stream?.getTracks() || []) {
      track.onended = null;
      track.stop();
    }
    this.stream = null;
    this.video.onloadedmetadata = this.video.onerror = null;
    this.video.srcObject = null;
    this.status('');
    this.sync();
  }

  stopCamera() {
    this.releaseReview();
    if (this.fileUrl) {
      URL.revokeObjectURL(this.fileUrl);
      this.image.removeAttribute('src');
      this.fileUrl = null;
    }
    this.disconnect();
  }

  async flipCamera() {
    if (!this.stream || this.reviewUrl) return;
    this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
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
    this.sync();
  }

  cycleLook() {
    this.lookIndex = (this.lookIndex + 1) % LOOKS.length;
    this.sync();
  }

  cycleGrid() {
    this.gridIndex = (this.gridIndex + 1) % grids.length;
    this.sync();
  }

  get crop() {
    if (this.reviewUrl) return this.reviewCrop;
    const width = this.fileUrl ? this.image.naturalWidth : this.video.videoWidth;
    const height = this.fileUrl ? this.image.naturalHeight : this.video.videoHeight;
    return frameFor(width, height, this.ratioIndex);
  }

  fit() {
    const workspace = byId('workspace');
    if (!workspace || workspace.hidden) return;
    const { sw, sh } = this.crop;
    if (!sw || !sh) return;
    const scale = Math.min(workspace.clientWidth / sw, workspace.clientHeight / sh);
    const stage = byId('stage');
    stage.style.width = sw * scale + 'px';
    stage.style.height = sh * scale + 'px';
    byId('dimensions').textContent = sw + ' × ' + sh;
    byId('result-size').textContent = 'JPEG · ' + sw + ' × ' + sh;
  }

  shutter() {
    if (this.timer) return this.cancelTimer();
    if (this.encoding || this.reviewUrl || !this.isRunning) return;
    let remaining = delays[this.delayIndex];
    if (!remaining || this.fileUrl) return this.takePhoto();
    const counter = byId('countdown');
    counter.hidden = false;
    counter.textContent = remaining;
    this.timer = setInterval(() => {
      counter.textContent = --remaining;
      if (!remaining) {
        this.cancelTimer();
        this.takePhoto();
      }
    }, 1000);
    this.sync();
  }

  cancelTimer() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    byId('countdown').hidden = true;
    this.sync();
  }

  async takePhoto() {
    const crop = this.crop;
    if (!this.isRunning || this.encoding || this.reviewUrl || !crop.sw || !crop.sh) return;
    const session = this.session;
    this.encoding = true;
    this.sync();
    try {
      const blob = await encodePhoto(this.fileUrl ? this.image : this.video, crop, this.isMirrored, LOOKS[this.lookIndex]);
      if (this.session !== session) return;
      this.reviewCrop = crop;
      this.reviewUrl = URL.createObjectURL(blob);
      byId('review').src = this.reviewUrl;
      const save = byId('save');
      save.href = this.reviewUrl;
      save.download = 'TrueView-' + Date.now() + '.jpg';
      if (!this.fileUrl) {
        byId('flash').animate?.([{ background: 'white' }, { background: 'transparent' }], 170);
        this.audio.playShutter();
      }
    } catch {
      this.toast('无法生成照片，请重试或选择较小的图片。');
    } finally {
      if (this.session === session) {
        this.encoding = false;
        this.sync();
        if (this.reviewUrl) byId('save').focus();
      }
    }
  }

  releaseReview() {
    if (!this.reviewUrl) return;
    URL.revokeObjectURL(this.reviewUrl);
    byId('review').removeAttribute('src');
    byId('save').removeAttribute('href');
    this.reviewUrl = null;
  }

  resume() {
    this.releaseReview();
    this.sync();
    if (!this.isRunning) this.startCamera();
    else this.mainBtn.focus();
  }

  sync() {
    const mode = this.reviewUrl ? 'review' : !this.isRunning ? 'idle' : this.fileUrl ? 'file' : 'live';
    const busy = !!this.timer || this.encoding;
    const setButton = (btn, label, active) => {
      if (!btn) return;
      btn.textContent = label;
      btn.disabled = busy;
      btn.setAttribute('aria-pressed', String(active));
    };
    const look = LOOKS[this.lookIndex];
    const source = this.fileUrl ? this.image : this.video;
    source.style.transform = this.isMirrored ? 'scaleX(-1)' : 'none';
    source.style.filter = look.filter;
    setButton(this.mirrorBtn, this.isMirrored ? '镜像' : '非镜像', this.isMirrored);
    setButton(this.lookBtn, look.label, !!this.lookIndex);
    setButton(this.gridBtn, ['网格', '三分法', '十字'][this.gridIndex], !!this.gridIndex);
    this.mainBtn.textContent = this.timer ? '取消' : mode === 'idle' ? '启动' : this.fileUrl ? '预览照片' : '拍照';
    this.mainBtn.disabled = this.encoding;
    this.mainBtn.setAttribute('aria-label', this.mainBtn.textContent);
    const root = byId('camera');
    if (!root) return;
    root.dataset.mode = mode;
    this.mainBtn.dataset.cancel = String(!!this.timer);
    byId('idle-stage').hidden = mode !== 'idle';
    byId('workspace').hidden = mode === 'idle';
    byId('start-label').textContent = this.isStarting ? '取消启动' : '开启镜头';
    byId('btn-stop').hidden = mode === 'idle';
    byId('btn-stop').textContent = this.fileUrl || this.reviewUrl ? '完成' : '关闭镜头';
    byId('result').hidden = mode !== 'review';
    byId('retake').textContent = this.fileUrl ? '继续调整' : '重新拍摄';
    this.video.hidden = mode !== 'live';
    this.image.hidden = mode !== 'file';
    byId('review').hidden = mode !== 'review';
    byId('tools').hidden = byId('dock').hidden = mode !== 'file' && mode !== 'live';
    byId('btn-flip').hidden = byId('timer').hidden = mode !== 'live';
    byId('btn-flip').disabled = busy;
    byId('grid-overlay').dataset.mode = this.reviewUrl ? 'off' : grids[this.gridIndex];
    const { sw, sh } = this.crop;
    const ratios = sw >= sh ? ['原图', '1:1', '4:3', '16:9'] : ['原图', '1:1', '3:4', '9:16'];
    setButton(byId('ratio'), ratios[this.ratioIndex], !!this.ratioIndex);
    setButton(byId('timer'), ['定时', '3 秒', '10 秒'][this.delayIndex], !!this.delayIndex);
    this.fit();
  }

  status(message) {
    const el = byId('idle-status');
    if (el) el.textContent = message;
  }

  toast(message) {
    const toast = byId('cam-toast');
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { toast.hidden = true; }, 2800);
  }

  destroy() {
    this.listeners.abort();
    this.resize?.disconnect();
    this.stopCamera();
    clearTimeout(this.toastTimer);
    this.audio.close();
  }
}

if (typeof document !== 'undefined') {
  window.__TRUEVIEW_CAMERA__ = new CameraApp();
  navigator.serviceWorker?.register('./sw.js').catch(() => {});
}
