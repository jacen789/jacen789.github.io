import { gameStorage } from './game-storage.js';

const key = 'jacen789.wakeDuringPlay';

export function wakeEnabled() {
  try { return gameStorage({ silent: true })?.getItem(key) !== 'off'; }
  catch { return true; }
}

export function bindWakePreference(input) {
  input.checked = wakeEnabled();
  input.addEventListener('change', () => {
    try {
      const storage = gameStorage({ silent: true });
      if (!storage) throw new Error('storage unavailable');
      storage.setItem(key, input.checked ? 'on' : 'off');
    } catch {
      input.checked = wakeEnabled();
      input.parentElement.querySelector('small').textContent = '浏览器禁止存储，偏好未保存';
    }
  });
}

export class ScreenAwake {
  constructor(
    navigatorObject = typeof navigator !== 'undefined' ? navigator : undefined,
    documentObject = typeof document !== 'undefined' ? document : undefined,
    onStatus = () => {}
  ) {
    this.navigator = navigatorObject;
    this.document = documentObject;
    this.onStatus = onStatus;
    this.wanted = false;
    this.sentinel = null;
    this.pending = false;
    this.generation = 0;
    this.status = 'off';
    this.window = this.document?.defaultView;
    this.enabled = wakeEnabled();
    this.hiddenPage = false;
    this._onVisibilityChange = (event) => {
      if (event?.type === 'storage' && event.key !== null && event.key !== key) return;
      if (event?.type === 'pagehide') this.hiddenPage = true;
      if (event?.type === 'pageshow') this.hiddenPage = false;
      this.enabled = wakeEnabled();
      this.generation++;
      this.sync();
    };
    this.document?.addEventListener('visibilitychange', this._onVisibilityChange);
    for (const type of ['storage', 'pagehide', 'pageshow']) {
      this.window?.addEventListener(type, this._onVisibilityChange);
    }
  }

  report(status) {
    if (this.status === status) return;
    this.status = status;
    this.onStatus(status);
  }

  setWanted(wanted) {
    if (this.wanted === Boolean(wanted)) return;
    this.wanted = Boolean(wanted);
    this.generation++;
    this.sync();
  }

  release() {
    const sentinel = this.sentinel;
    this.sentinel = null;
    if (sentinel) Promise.resolve(sentinel.release()).catch(() => {});
  }

  destroy() {
    this.wanted = false;
    this.generation++;
    this.document?.removeEventListener('visibilitychange', this._onVisibilityChange);
    for (const type of ['storage', 'pagehide', 'pageshow']) {
      this.window?.removeEventListener(type, this._onVisibilityChange);
    }
    this.release();
    this.report('off');
  }

  canHold() {
    return this.wanted && this.enabled && !this.hiddenPage && !this.document?.hidden;
  }

  async sync() {
    if (!this.canHold()) {
      this.release();
      this.report('off');
      return;
    }
    if (!this.navigator?.wakeLock?.request) {
      this.report('unsupported');
      return;
    }
    if (this.sentinel || this.pending) return;
    this.pending = true;
    const generation = this.generation;
    this.report('pending');
    try {
      const sentinel = await this.navigator.wakeLock.request('screen');
      if (generation !== this.generation || !this.canHold()) {
        await sentinel.release();
        return;
      }
      if (sentinel.released) {
        this.report('unavailable');
        return;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.sentinel !== sentinel) return;
        this.sentinel = null;
        this.report(this.canHold() ? 'unavailable' : 'off');
      });
      this.report('active');
    } catch {
      if (generation === this.generation && this.canHold()) {
        this.report('unavailable');
      }
    } finally {
      this.pending = false;
      if (generation !== this.generation && this.canHold()) {
        this.sync();
      }
    }
  }
}
