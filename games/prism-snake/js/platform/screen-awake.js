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
    this._onVisibilityChange = () => {
      this.generation++;
      this.sync();
    };
    this.document?.addEventListener('visibilitychange', this._onVisibilityChange);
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
    this.release();
    this.report('off');
  }

  async sync() {
    if (!this.wanted || this.document?.hidden) {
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
      if (generation !== this.generation || !this.wanted || this.document?.hidden) {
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
        this.report(this.wanted && !this.document?.hidden ? 'unavailable' : 'off');
      });
      this.report('active');
    } catch {
      if (generation === this.generation && this.wanted && !this.document?.hidden) {
        this.report('unavailable');
      }
    } finally {
      this.pending = false;
      if (generation !== this.generation && this.wanted && !this.document?.hidden) {
        this.sync();
      }
    }
  }
}
