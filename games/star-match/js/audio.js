/**
 * 《晶穹三消 · STAR MATCH》WebAudio 晶石音效合成器（零外链，100% Node 安全）
 */

const CASCADE_FREQS = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0,  // A5
  1046.5, // C6
  1174.66,// D6
  1318.51,// E6
  1567.98,// G6
];

export class StarMatchAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _ensureCtx() {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _tone({ type = 'sine', freq = 440, endFreq = null, duration = 0.14, gain = 0.12, delay = 0 }) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(gain, now + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playSelect() {
    this._tone({ type: 'triangle', freq: 680, endFreq: 860, duration: 0.065, gain: 0.07 });
  }

  playSwap() {
    this._tone({ type: 'sine', freq: 420, endFreq: 620, duration: 0.09, gain: 0.07 });
  }

  playInvalid() {
    this._tone({ type: 'triangle', freq: 240, endFreq: 185, duration: 0.08, gain: 0.09, delay: 0 });
    this._tone({ type: 'triangle', freq: 195, endFreq: 150, duration: 0.09, gain: 0.08, delay: 0.075 });
  }

  playMatch(chain = 1, count = 3) {
    const idx = Math.min(CASCADE_FREQS.length - 1, Math.max(0, chain - 1));
    const base = CASCADE_FREQS[idx];
    this._tone({ type: 'triangle', freq: base, endFreq: base * 1.02, duration: 0.18, gain: 0.11, delay: 0 });
    this._tone({ type: 'sine', freq: base * 1.5, duration: 0.15, gain: 0.065, delay: 0.035 });
    if (count >= 4 || chain >= 2) {
      this._tone({ type: 'sine', freq: base * 2, duration: 0.2, gain: 0.055, delay: 0.06 });
    }
  }

  playBeam() {
    this._tone({ type: 'sawtooth', freq: 1180, endFreq: 260, duration: 0.24, gain: 0.085, delay: 0 });
    this._tone({ type: 'sine', freq: 1560, endFreq: 780, duration: 0.2, gain: 0.07, delay: 0.02 });
  }

  playBomb() {
    this._tone({ type: 'sine', freq: 160, endFreq: 42, duration: 0.34, gain: 0.18, delay: 0 });
    this._tone({ type: 'triangle', freq: 340, endFreq: 78, duration: 0.26, gain: 0.11, delay: 0.015 });
    this._tone({ type: 'sine', freq: 920, endFreq: 1380, duration: 0.16, gain: 0.05, delay: 0.04 });
  }

  playCore() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, i) => {
      this._tone({ type: 'sine', freq: f, endFreq: f * 1.06, duration: 0.22, gain: 0.085, delay: i * 0.045 });
    });
    this._tone({ type: 'triangle', freq: 180, endFreq: 68, duration: 0.38, gain: 0.14, delay: 0.08 });
  }

  playHint() {
    this._tone({ type: 'sine', freq: 740, endFreq: 988, duration: 0.14, gain: 0.07 });
  }

  playShuffle() {
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((f, i) => {
      this._tone({ type: 'triangle', freq: f, duration: 0.12, gain: 0.075, delay: i * 0.055 });
    });
  }

  playFever() {
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, i) => {
      this._tone({ type: 'triangle', freq: f, duration: 0.36, gain: 0.09, delay: i * 0.04 });
    });
  }

  playStageClear() {
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 1174.66, 1567.98];
    fanfare.forEach((f, i) => {
      this._tone({ type: 'triangle', freq: f, duration: 0.28, gain: 0.095, delay: i * 0.065 });
    });
  }

  playGameOver() {
    const cadence = [523.25, 440, 392, 329.63];
    cadence.forEach((f, i) => {
      this._tone({ type: 'sine', freq: f, duration: 0.24, gain: 0.085, delay: i * 0.11 });
    });
  }
}
