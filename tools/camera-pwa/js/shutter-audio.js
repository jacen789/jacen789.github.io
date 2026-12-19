/**
 * Zero-Leak Mechanical Leaf-Shutter, Dial Detent & Self-Timer WebAudio Synthesizer.
 */
export class ShutterAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this._noiseBuffer = null;
    this._lastDetent = 0;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  _ensureContext() {
    if (this.muted) return null;
    const AudioCtx =
      typeof globalThis !== 'undefined' &&
      (globalThis.AudioContext || globalThis.webkitAudioContext);
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      this.ctx.resume().catch(() => {});
    }
    if (!this._noiseBuffer) {
      const len = Math.max(256, Math.floor(this.ctx.sampleRate * 0.04));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp((-i / len) * 6.5);
      }
      this._noiseBuffer = buf;
    }
    return this.ctx;
  }

  _burst(ctx, at, freq, q, gainPeak, dur) {
    const noise = ctx.createBufferSource();
    noise.buffer = this._noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, at);
    filter.Q.setValueAtTime(q, at);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(gainPeak, at + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.onended = () => {
      try {
        noise.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {
        // ignore disconnected teardown
      }
    };
    noise.start(at);
    noise.stop(at + dur + 0.004);
  }

  /**
   * Two-stage rangefinder focal-plane / brass leaf shutter click (first + closing curtain).
   */
  playShutter() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Opening curtain crisp metallic snick
    this._burst(ctx, now, 3100, 1.5, 0.19, 0.022);
    // Closing curtain subtle damped settle
    this._burst(ctx, now + 0.042, 2100, 1.2, 0.11, 0.018);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.026);
    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.0001, now);
    oGain.gain.exponentialRampToValueAtTime(0.11, now + 0.002);
    oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        oGain.disconnect();
      } catch {
        // ignore
      }
    };
    osc.start(now);
    osc.stop(now + 0.032);
  }

  /**
   * Subtle machined brass dial detent click when stepping film stocks or framing.
   */
  playDetent() {
    const nowMs = Date.now();
    if (nowMs - this._lastDetent < 45) return;
    this._lastDetent = nowMs;
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    this._burst(ctx, ctx.currentTime, 4200, 3.2, 0.045, 0.009);
  }

  /**
   * Crisp countdown metronome beep for self-timer photography.
   */
  playTick(final = false) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(final ? 1320 : 880, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(final ? 0.09 : 0.06, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // ignore
      }
    };
    osc.start(now);
    osc.stop(now + 0.085);
  }

  close() {
    this._noiseBuffer = null;
    if (this.ctx) {
      try {
        this.ctx.close?.().catch?.(() => {});
      } catch {
        // ignore
      }
      this.ctx = null;
    }
  }
}
