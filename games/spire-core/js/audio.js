// Node-safe procedural WebAudio synthesizer for 《穹塔尖兵 · SPIRE CORE》.

export class SpireAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  isMuted() {
    return this.muted;
  }

  _ensureContext() {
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

  _tone({
    type = 'sine',
    freq = 440,
    endFreq = null,
    duration = 0.14,
    gain = 0.11,
    delay = 0,
    attack = 0.008,
  }) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freq), now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + duration);
    }
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(gain, now + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  _noise({ duration = 0.12, gain = 0.09, delay = 0, filterFreq = 1200, filterType = 'bandpass' }) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const sampleRate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }
    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(gain, now);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter);
    filter.connect(amp);
    amp.connect(ctx.destination);
    src.start(now);
  }

  playSelect() {
    this._tone({ type: 'triangle', freq: 520, endFreq: 720, duration: 0.055, gain: 0.06 });
  }

  playCardDraw() {
    this._noise({ duration: 0.075, gain: 0.06, filterFreq: 2100, filterType: 'bandpass' });
    this._tone({ type: 'sine', freq: 420, endFreq: 680, duration: 0.06, gain: 0.04 });
  }

  playMulligan() {
    this._noise({ duration: 0.09, gain: 0.07, filterFreq: 1800, filterType: 'bandpass' });
    this._tone({ type: 'triangle', freq: 380, endFreq: 760, duration: 0.12, gain: 0.075 });
    this._tone({ type: 'sine', freq: 620, endFreq: 930, duration: 0.1, gain: 0.06, delay: 0.06 });
  }

  playAttack() {
    this._noise({ duration: 0.11, gain: 0.1, filterFreq: 1500, filterType: 'bandpass' });
    this._tone({ type: 'sawtooth', freq: 240, endFreq: 92, duration: 0.12, gain: 0.09 });
  }

  playHeavyHit() {
    this._tone({ type: 'sine', freq: 140, endFreq: 42, duration: 0.22, gain: 0.16, attack: 0.004 });
    this._tone({ type: 'sawtooth', freq: 290, endFreq: 68, duration: 0.18, gain: 0.11 });
    this._noise({ duration: 0.16, gain: 0.12, filterFreq: 640, filterType: 'lowpass' });
  }

  playShield() {
    this._tone({ type: 'triangle', freq: 320, endFreq: 540, duration: 0.14, gain: 0.1 });
    this._tone({ type: 'sine', freq: 640, endFreq: 860, duration: 0.16, gain: 0.07, delay: 0.04 });
  }

  playPower() {
    this._tone({ type: 'triangle', freq: 280, endFreq: 560, duration: 0.22, gain: 0.09 });
    this._tone({ type: 'sine', freq: 420, endFreq: 840, duration: 0.26, gain: 0.08, delay: 0.08 });
    this._tone({ type: 'sine', freq: 630, endFreq: 1120, duration: 0.25, gain: 0.06, delay: 0.15 });
  }

  playPoison() {
    this._noise({ duration: 0.17, gain: 0.075, filterFreq: 2600, filterType: 'highpass' });
    this._tone({ type: 'sine', freq: 520, endFreq: 260, duration: 0.16, gain: 0.05 });
  }

  playZap() {
    this._tone({ type: 'sawtooth', freq: 880, endFreq: 220, duration: 0.11, gain: 0.08 });
    this._tone({ type: 'square', freq: 640, endFreq: 1240, duration: 0.08, gain: 0.05, delay: 0.03 });
  }

  playEnemyHit() {
    this._tone({ type: 'sawtooth', freq: 165, endFreq: 55, duration: 0.18, gain: 0.13, attack: 0.005 });
    this._noise({ duration: 0.12, gain: 0.09, filterFreq: 480, filterType: 'lowpass' });
  }

  playRelic() {
    this._tone({ type: 'sine', freq: 523.25, duration: 0.16, gain: 0.09, delay: 0 });
    this._tone({ type: 'sine', freq: 659.25, duration: 0.18, gain: 0.09, delay: 0.08 });
    this._tone({ type: 'triangle', freq: 1046.5, duration: 0.28, gain: 0.09, delay: 0.16 });
  }

  playForge() {
    this._tone({ type: 'triangle', freq: 920, endFreq: 460, duration: 0.24, gain: 0.11, attack: 0.003 });
    this._tone({ type: 'sine', freq: 1380, endFreq: 1100, duration: 0.3, gain: 0.07, delay: 0.02 });
    this._noise({ duration: 0.08, gain: 0.08, filterFreq: 3000, filterType: 'highpass' });
  }

  playCoin() {
    this._tone({ type: 'sine', freq: 987.77, duration: 0.09, gain: 0.08 });
    this._tone({ type: 'sine', freq: 1318.51, duration: 0.14, gain: 0.08, delay: 0.065 });
  }

  playBossRoar() {
    this._tone({ type: 'sawtooth', freq: 98, endFreq: 54, duration: 0.45, gain: 0.14 });
    this._tone({ type: 'triangle', freq: 146, endFreq: 73, duration: 0.4, gain: 0.1, delay: 0.05 });
    this._noise({ duration: 0.35, gain: 0.09, filterFreq: 380, filterType: 'lowpass' });
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this._tone({ type: 'triangle', freq: f, duration: 0.28, gain: 0.095, delay: idx * 0.095 });
    });
  }

  playDefeat() {
    const notes = [392.0, 349.23, 311.13, 246.94];
    notes.forEach((f, idx) => {
      this._tone({ type: 'sawtooth', freq: f, duration: 0.32, gain: 0.08, delay: idx * 0.12 });
    });
  }
}
