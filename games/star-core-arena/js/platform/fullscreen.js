export class FullscreenController {
  constructor({
    windowObject = typeof window !== 'undefined' ? window : undefined,
    documentObject = typeof document !== 'undefined' ? document : undefined,
    screenObject = typeof screen !== 'undefined' ? screen : undefined,
    navigatorObject = typeof navigator !== 'undefined' ? navigator : undefined,
    autoEnter = true,
    onChange = () => {},
  } = {}) {
    this.window = windowObject;
    this.document = documentObject;
    this.screen = screenObject;
    this.navigator = navigatorObject;
    this.autoEnter = Boolean(autoEnter);
    this.onChange = onChange;

    this.pending = false;
    this.userOptedOut = false;
    this._wasActive = this.isActive();
    this._cleanups = [];

    this._onFullscreenChange = () => {
      const active = this.isActive();
      if (this._wasActive && !active) {
        this.userOptedOut = true;
      }
      this._wasActive = active;
      this.document?.documentElement?.classList?.toggle('is-fullscreen', active);
      this.onChange(active, this.isSupported());
    };

    this._onFirstGesture = (e) => {
      if (!this.autoEnter || this.userOptedOut || this.pending || this.isActive()) return;
      if (e?.type === 'keydown' && (e.key === 'Escape' || e.key === 'Esc')) return;
      const target = e?.target;
      if (target && typeof target.closest === 'function' && target.closest('[data-fullscreen-toggle]')) {
        return;
      }
      this.enter({ fromAuto: true });
    };

    this._bindEvents();
  }

  _listen(target, type, fn, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, fn, options);
    this._cleanups.push(() => target.removeEventListener(type, fn, options));
  }

  _bindEvents() {
    this._listen(this.document, 'fullscreenchange', this._onFullscreenChange);
    this._listen(this.document, 'webkitfullscreenchange', this._onFullscreenChange);
    this._listen(this.document, 'mozfullscreenchange', this._onFullscreenChange);

    if (this.autoEnter) {
      this._listen(this.window, 'click', this._onFirstGesture, { capture: true, passive: true });
      this._listen(this.window, 'touchend', this._onFirstGesture, { capture: true, passive: true });
      this._listen(this.window, 'keydown', this._onFirstGesture, { capture: true, passive: true });
    }
  }

  _getTargetElement() {
    return this.document?.documentElement || this.document?.body || null;
  }

  _getRequestFn(el) {
    if (!el) return null;
    if (typeof el.requestFullscreen === 'function') return (opts) => el.requestFullscreen(opts);
    if (typeof el.webkitRequestFullscreen === 'function') return () => el.webkitRequestFullscreen();
    if (typeof el.mozRequestFullScreen === 'function') return () => el.mozRequestFullScreen();
    return null;
  }

  _getExitFn() {
    const doc = this.document;
    if (!doc) return null;
    if (typeof doc.exitFullscreen === 'function') return () => doc.exitFullscreen();
    if (typeof doc.webkitExitFullscreen === 'function') return () => doc.webkitExitFullscreen();
    if (typeof doc.mozCancelFullScreen === 'function') return () => doc.mozCancelFullScreen();
    return null;
  }

  isStandalone() {
    return Boolean(
      this.window?.matchMedia?.('(display-mode: fullscreen)')?.matches ||
      this.window?.matchMedia?.('(display-mode: standalone)')?.matches ||
      this.navigator?.standalone ||
      this.window?.Capacitor?.isNativePlatform?.()
    );
  }

  isSupported() {
    const doc = this.document;
    if (!doc) return false;
    if (doc.fullscreenEnabled === false || doc.webkitFullscreenEnabled === false) return false;
    return Boolean(this._getRequestFn(this._getTargetElement()));
  }

  isActive() {
    const doc = this.document;
    if (!doc) return false;
    return Boolean(
      doc.fullscreenElement ||
      doc.webkitFullscreenElement ||
      doc.mozFullScreenElement ||
      this.isStandalone()
    );
  }

  _tryLockLandscape() {
    const isTouch =
      (this.navigator?.maxTouchPoints || 0) > 0 ||
      Boolean(this.window?.matchMedia?.('(pointer: coarse)')?.matches);
    if (!isTouch) return;
    try {
      const p = this.screen?.orientation?.lock?.('landscape');
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  }

  async enter({ fromAuto = false, lockLandscape = true } = {}) {
    if (!this.isSupported()) return false;
    if (this.isActive()) {
      if (lockLandscape) this._tryLockLandscape();
      return true;
    }
    if (this.pending) return false;
    if (!fromAuto) this.userOptedOut = false;

    const el = this._getTargetElement();
    const req = this._getRequestFn(el);
    if (!req) return false;

    this.pending = true;
    try {
      let res;
      try {
        res = req({ navigationUI: 'hide' });
      } catch {
        res = req();
      }
      if (res && typeof res.then === 'function') {
        await res;
      }
      if (lockLandscape) this._tryLockLandscape();
      this._wasActive = this.isActive();
      this.document?.documentElement?.classList?.toggle('is-fullscreen', this._wasActive);
      this.onChange(this._wasActive, this.isSupported());
      return true;
    } catch {
      return false;
    } finally {
      this.pending = false;
    }
  }

  async exit() {
    this.userOptedOut = true;
    const exitFn = this._getExitFn();
    if (!exitFn || !this.isActive()) return false;
    try {
      const res = exitFn();
      if (res && typeof res.then === 'function') {
        await res;
      }
      this._wasActive = this.isActive();
      this.document?.documentElement?.classList?.toggle('is-fullscreen', this._wasActive);
      this.onChange(this._wasActive, this.isSupported());
      return true;
    } catch {
      return false;
    }
  }

  toggle() {
    if (this.isActive()) return this.exit();
    return this.enter({ fromAuto: false });
  }

  tryAutoEnterOnLoad() {
    if (!this.autoEnter || this.userOptedOut || this.isActive()) return Promise.resolve(this.isActive());
    return this.enter({ fromAuto: true });
  }

  destroy() {
    for (const off of this._cleanups) off();
    this._cleanups.length = 0;
  }
}
