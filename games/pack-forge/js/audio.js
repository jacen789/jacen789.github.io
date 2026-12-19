// Node-safe procedural WebAudio synthesizer for Pack Forge (星舱乱斗).

export class PackForgeAudio {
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
    duration = 0.12,
    gain = 0.1,
    delay = 0,
    attack = 0.006,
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

  _noise({ duration = 0.1, gain = 0.08, delay = 0, filterFreq = 1000, filterType = 'bandpass' }) {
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

  playPickup() {
    this._tone({ type: 'triangle', freq: 420, endFreq: 660, duration: 0.06, gain: 0.07 });
  }

  playSnap(synergyLit = false) {
    // Tactile titanium magnetic clack + optional star chime
    this._tone({ type: 'sine', freq: 185, endFreq: 74, duration: 0.08, gain: 0.14, attack: 0.003 });
    this._noise({ duration: 0.045, gain: 0.06, filterFreq: 1650, filterType: 'bandpass' });
    if (synergyLit) {
      this._tone({ type: 'triangle', freq: 784, endFreq: 1046, duration: 0.11, gain: 0.075, delay: 0.03 });
    }
  }

  playRotate() {
    this._tone({ type: 'triangle', freq: 620, endFreq: 860, duration: 0.055, gain: 0.06 });
  }

  playExpand() {
    this._tone({ type: 'sine', freq: 330, endFreq: 495, duration: 0.12, gain: 0.1 });
    this._tone({ type: 'triangle', freq: 495, endFreq: 740, duration: 0.15, gain: 0.09, delay: 0.07 });
  }

  playBuy() {
    this._tone({ type: 'triangle', freq: 587, endFreq: 880, duration: 0.08, gain: 0.08 });
    this._tone({ type: 'sine', freq: 880, endFreq: 1175, duration: 0.1, gain: 0.07, delay: 0.055 });
  }

  playSell() {
    this._tone({ type: 'triangle', freq: 680, endFreq: 520, duration: 0.08, gain: 0.07 });
    this._tone({ type: 'sine', freq: 920, endFreq: 1080, duration: 0.09, gain: 0.06, delay: 0.05 });
  }

  playReroll() {
    this._tone({ type: 'sine', freq: 340, endFreq: 560, duration: 0.07, gain: 0.065 });
    this._tone({ type: 'sine', freq: 460, endFreq: 720, duration: 0.07, gain: 0.06, delay: 0.045 });
  }

  playError() {
    this._tone({ type: 'sawtooth', freq: 190, endFreq: 120, duration: 0.11, gain: 0.07 });
  }

  playForge() {
    // Rich brass anvil chime + ascending resonance chord
    this._tone({ type: 'triangle', freq: 523.25, endFreq: 523.25, duration: 0.28, gain: 0.11 });
    this._tone({ type: 'triangle', freq: 659.25, endFreq: 659.25, duration: 0.28, gain: 0.1, delay: 0.07 });
    this._tone({ type: 'triangle', freq: 783.99, endFreq: 783.99, duration: 0.32, gain: 0.1, delay: 0.14 });
    this._tone({ type: 'sine', freq: 1046.5, endFreq: 1318.5, duration: 0.38, gain: 0.09, delay: 0.2 });
    this._noise({ duration: 0.12, gain: 0.05, delay: 0.02, filterFreq: 2400, filterType: 'highpass' });
  }

  playHit(isCrit = false, isEnergy = false) {
    if (isCrit) {
      this._tone({ type: 'sawtooth', freq: 880, endFreq: 220, duration: 0.15, gain: 0.095 });
      this._tone({ type: 'sine', freq: 1320, endFreq: 660, duration: 0.14, gain: 0.08, delay: 0.02 });
      this._noise({ duration: 0.1, gain: 0.08, filterFreq: 1400, filterType: 'bandpass' });
      return;
    }
    if (isEnergy) {
      this._tone({ type: 'sawtooth', freq: 760, endFreq: 310, duration: 0.09, gain: 0.055 });
    } else {
      this._tone({ type: 'triangle', freq: 260, endFreq: 95, duration: 0.08, gain: 0.075 });
      this._noise({ duration: 0.05, gain: 0.045, filterFreq: 1100, filterType: 'bandpass' });
    }
  }

  playShield() {
    this._tone({ type: 'sine', freq: 360, endFreq: 520, duration: 0.09, gain: 0.065 });
  }

  playHeal() {
    this._tone({ type: 'sine', freq: 520, endFreq: 780, duration: 0.11, gain: 0.055 });
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this._tone({ type: 'triangle', freq, duration: 0.24, gain: 0.1, delay: idx * 0.085 });
    });
  }

  playDefeat() {
    const notes = [392, 349.23, 293.66, 220];
    notes.forEach((freq, idx) => {
      this._tone({ type: 'sawtooth', freq, duration: 0.22, gain: 0.07, delay: idx * 0.095 });
    });
  }
}
