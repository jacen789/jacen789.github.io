/**
 * 《合星物语 · PLANET MERGE》零泄漏 WebAudio 五声音阶晶体合成器
 */

// C 大调五声音阶跨三八度，兼顾清脆马林巴与星辰钟声
const PENTATONIC_HZ = [
  261.63, 293.66, 329.63, 392.0, 440.0,
  523.25, 587.33, 659.25, 783.99, 880.0,
  1046.5, 1174.66, 1318.51, 1567.98, 1760.0,
];

export class PlanetAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this._lastBounceMs = 0;
    this._noiseBuffer = null;
  }

  _ensure() {
    if (this.muted) return null;
    const AC = typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext);
    if (!AC) return null;
    if (!this.ctx) {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.42;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this._ensure();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.02);
    }
  }

  _tone({ freq, endFreq = freq, dur = 0.16, type = 'sine', peak = 0.14, delay = 0, attack = 0.006 }) {
    const ctx = this._ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freq), t0);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t0 + dur);
    }

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc.connect(gain);
    gain.connect(this.master);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        /* ignore already disconnected */
      }
    };
    osc.start(t0);
    osc.stop(t0 + dur + 0.025);
  }

  _getNoiseBuffer(ctx) {
    if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) {
      return this._noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.45));
    }
    this._noiseBuffer = buf;
    return buf;
  }

  playDrop(tier = 0) {
    const base = Math.max(210, 440 - tier * 36);
    this._tone({
      freq: base * 1.18,
      endFreq: base * 0.62,
      dur: 0.11,
      type: 'sine',
      peak: 0.13,
      attack: 0.004,
    });
  }

  playBounce(intensity = 0.4, tier = 0) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this._lastBounceMs < 46) return;
    this._lastBounceMs = nowMs;

    const vol = Math.min(0.11, 0.028 + intensity * 0.075);
    const freq = Math.max(320, 980 - tier * 58) + (Math.random() - 0.5) * 35;
    this._tone({
      freq,
      endFreq: freq * 0.86,
      dur: 0.065,
      type: 'triangle',
      peak: vol,
      attack: 0.003,
    });
  }

  playMerge(tier = 1, chain = 1) {
    const idx = Math.min(PENTATONIC_HZ.length - 1, tier + Math.min(4, Math.max(0, chain - 1)));
    const root = PENTATONIC_HZ[idx];

    // Warm marimba fundamental pop
    this._tone({
      freq: root * 0.92,
      endFreq: root,
      dur: 0.22,
      type: 'triangle',
      peak: 0.17,
      attack: 0.004,
    });

    // Bell overtone glint
    this._tone({
      freq: root * 2,
      endFreq: root * 2.02,
      dur: 0.28,
      type: 'sine',
      peak: 0.085,
      delay: 0.014,
      attack: 0.005,
    });

    // Chain-merge ascending sparkle
    if (chain >= 2) {
      const fifth = Math.min(2400, root * 1.5);
      this._tone({
        freq: fifth,
        endFreq: fifth * 1.03,
        dur: 0.26,
        type: 'sine',
        peak: 0.1,
        delay: 0.055,
      });
    }
    if (chain >= 3) {
      const oct = Math.min(2800, root * 2);
      this._tone({
        freq: oct,
        dur: 0.32,
        type: 'triangle',
        peak: 0.11,
        delay: 0.1,
      });
    }
  }

  playMilestone(isUltimate = false) {
    const notes = isUltimate
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98]
      : [440.0, 523.25, 659.25, 880.0];
    notes.forEach((freq, i) => {
      this._tone({
        freq,
        dur: isUltimate ? 0.55 : 0.36,
        type: i % 2 === 0 ? 'triangle' : 'sine',
        peak: isUltimate ? 0.14 : 0.12,
        delay: i * 0.068,
        attack: 0.008,
      });
    });
  }

  playSwap() {
    this._tone({ freq: 523.25, endFreq: 659.25, dur: 0.085, type: 'sine', peak: 0.1 });
    this._tone({ freq: 783.99, dur: 0.09, type: 'triangle', peak: 0.08, delay: 0.045 });
  }

  playShake() {
    const ctx = this._ensure();
    if (!ctx) return;

    // Low resonant chamber thump
    this._tone({ freq: 145, endFreq: 54, dur: 0.32, type: 'sine', peak: 0.22 });
    this._tone({ freq: 240, endFreq: 110, dur: 0.22, type: 'triangle', peak: 0.1, delay: 0.04 });

    // Filtered metallic rattle burst
    const src = ctx.createBufferSource();
    src.buffer = this._getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 620;
    filter.Q.value = 2.2;
    const g = ctx.createGain();
    const t0 = ctx.currentTime;
    g.gain.setValueAtTime(0.001, t0);
    g.gain.exponentialRampToValueAtTime(0.11, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.onended = () => {
      try {
        src.disconnect();
        filter.disconnect();
        g.disconnect();
      } catch {
        /* ignore */
      }
    };
    src.start(t0);
    src.stop(t0 + 0.25);
  }

  playVaporize(count = 1) {
    const ctx = this._ensure();
    if (!ctx) return;

    // Sparkling ascending pentatonic stardust shimmer
    const chimeNotes = [783.99, 1046.5, 1318.51, 1567.98, 2093.0];
    const voices = Math.min(chimeNotes.length, 3 + Math.min(2, count));
    for (let i = 0; i < voices; i++) {
      const freq = chimeNotes[i];
      this._tone({
        freq,
        endFreq: freq * 1.04,
        dur: 0.34,
        type: i % 2 === 0 ? 'sine' : 'triangle',
        peak: 0.11,
        delay: i * 0.042,
        attack: 0.004,
      });
    }

    // Airy high-passed stardust sweep
    const src = ctx.createBufferSource();
    src.buffer = this._getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1800, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(5200, ctx.currentTime + 0.22);
    const g = ctx.createGain();
    const t0 = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.08, t0 + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.onended = () => {
      try {
        src.disconnect();
        filter.disconnect();
        g.disconnect();
      } catch {
        /* ignore */
      }
    };
    src.start(t0);
    src.stop(t0 + 0.25);
  }

  playDangerTick() {
    this._tone({ freq: 620, endFreq: 540, dur: 0.11, type: 'sine', peak: 0.085 });
  }

  playGameOver() {
    [440.0, 392.0, 329.63, 261.63].forEach((freq, i) => {
      this._tone({
        freq,
        dur: 0.34,
        type: 'triangle',
        peak: 0.12,
        delay: i * 0.095,
      });
    });
  }

  dispose() {
    if (this.ctx) {
      try {
        this.ctx.close().catch(() => {});
      } catch {
        /* ignore */
      }
      this.ctx = null;
      this.master = null;
      this._noiseBuffer = null;
    }
  }
}
