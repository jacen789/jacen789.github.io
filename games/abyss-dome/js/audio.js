// Node-safe procedural WebAudio synthesizer for Abyss Dome (穹渊矿卫 · ABYSS DOME).

export class AbyssDomeAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this._lastDrillAt = 0;
    this._lastLaserAt = 0;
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
    gain = 0.1,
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

  _noise({ duration = 0.14, gain = 0.09, delay = 0, filterFreq = 900, filterType = 'bandpass' }) {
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

  playDrillTick() {
    const nowMs = Date.now();
    if (nowMs - this._lastDrillAt < 95) return;
    this._lastDrillAt = nowMs;
    this._tone({ type: 'sawtooth', freq: 115, endFreq: 84, duration: 0.06, gain: 0.045, attack: 0.004 });
    this._noise({ duration: 0.055, gain: 0.035, filterFreq: 1350 });
  }

  playTileBreak(hasOre = false) {
    this._noise({ duration: 0.11, gain: 0.085, filterFreq: 760, filterType: 'lowpass' });
    this._tone({ type: 'triangle', freq: 190, endFreq: 68, duration: 0.1, gain: 0.08 });
    if (hasOre) {
      this._tone({ type: 'sine', freq: 660, endFreq: 980, duration: 0.12, gain: 0.065, delay: 0.03 });
    }
  }

  playOrePickup() {
    this._tone({ type: 'triangle', freq: 580, endFreq: 860, duration: 0.08, gain: 0.07 });
  }

  playOreDeposit() {
    this._tone({ type: 'sine', freq: 523, endFreq: 784, duration: 0.1, gain: 0.08 });
    this._tone({ type: 'triangle', freq: 784, endFreq: 1046, duration: 0.12, gain: 0.06, delay: 0.055 });
  }

  playOreToss() {
    this._tone({ type: 'sine', freq: 280, endFreq: 640, duration: 0.12, gain: 0.07 });
  }

  playSonar(relicDetected = false) {
    this._tone({ type: 'sine', freq: 920, endFreq: 420, duration: 0.36, gain: 0.1 });
    this._tone({ type: 'triangle', freq: 1380, endFreq: 690, duration: 0.28, gain: 0.05, delay: 0.04 });
    if (relicDetected) {
      this._tone({ type: 'sine', freq: 880, endFreq: 1320, duration: 0.25, gain: 0.09, delay: 0.14 });
      this._tone({ type: 'sine', freq: 1320, endFreq: 1760, duration: 0.28, gain: 0.07, delay: 0.26 });
    }
  }

  playWarp() {
    this._tone({ type: 'sawtooth', freq: 220, endFreq: 1180, duration: 0.24, gain: 0.08 });
    this._tone({ type: 'sine', freq: 880, endFreq: 320, duration: 0.22, gain: 0.08, delay: 0.14 });
    this._noise({ duration: 0.22, gain: 0.055, filterFreq: 1800, filterType: 'bandpass' });
  }

  playEtaWarning() {
    this._tone({ type: 'square', freq: 740, endFreq: 740, duration: 0.11, gain: 0.065 });
    this._tone({ type: 'square', freq: 980, endFreq: 980, duration: 0.14, gain: 0.075, delay: 0.14 });
  }

  playWaveAlarm(isBoss = false) {
    this._tone({ type: 'sawtooth', freq: isBoss ? 140 : 220, endFreq: isBoss ? 92 : 165, duration: 0.32, gain: 0.1 });
    this._tone({ type: 'sawtooth', freq: isBoss ? 185 : 290, endFreq: isBoss ? 110 : 195, duration: 0.34, gain: 0.09, delay: 0.22 });
  }

  playLaserPulse() {
    const nowMs = Date.now();
    if (nowMs - this._lastLaserAt < 110) return;
    this._lastLaserAt = nowMs;
    this._tone({ type: 'sawtooth', freq: 420, endFreq: 520, duration: 0.08, gain: 0.032 });
  }

  playFlakFire() {
    this._tone({ type: 'triangle', freq: 185, endFreq: 68, duration: 0.14, gain: 0.1 });
    this._noise({ duration: 0.09, gain: 0.075, filterFreq: 620, filterType: 'lowpass' });
  }

  playFlakExplode() {
    this._noise({ duration: 0.18, gain: 0.1, filterFreq: 480, filterType: 'lowpass' });
    this._tone({ type: 'sine', freq: 120, endFreq: 42, duration: 0.19, gain: 0.11 });
  }

  playArcZap() {
    this._tone({ type: 'sawtooth', freq: 980, endFreq: 380, duration: 0.09, gain: 0.065 });
    this._noise({ duration: 0.06, gain: 0.045, filterFreq: 2600 });
  }

  playOvercharge() {
    this._tone({ type: 'sawtooth', freq: 240, endFreq: 980, duration: 0.26, gain: 0.11 });
    this._tone({ type: 'triangle', freq: 620, endFreq: 1280, duration: 0.28, gain: 0.08, delay: 0.08 });
    this._noise({ duration: 0.22, gain: 0.07, filterFreq: 1400 });
  }

  playEnemyPop(isBoss = false) {
    this._tone({
      type: 'triangle',
      freq: isBoss ? 180 : 340,
      endFreq: isBoss ? 52 : 120,
      duration: isBoss ? 0.48 : 0.12,
      gain: isBoss ? 0.14 : 0.065,
    });
    if (isBoss) {
      this._noise({ duration: 0.45, gain: 0.13, filterFreq: 500, filterType: 'lowpass' });
    }
  }

  playDomeHit() {
    this._tone({ type: 'sawtooth', freq: 150, endFreq: 56, duration: 0.18, gain: 0.12 });
    this._noise({ duration: 0.12, gain: 0.08, filterFreq: 620, filterType: 'lowpass' });
  }

  playUpgrade() {
    this._tone({ type: 'triangle', freq: 440, endFreq: 660, duration: 0.11, gain: 0.08 });
    this._tone({ type: 'triangle', freq: 660, endFreq: 880, duration: 0.14, gain: 0.085, delay: 0.07 });
  }

  playRelicFound() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this._tone({ type: 'triangle', freq: f, endFreq: f * 1.02, duration: 0.26, gain: 0.095, delay: idx * 0.085 });
    });
  }

  playWaveClear() {
    this._tone({ type: 'sine', freq: 440, endFreq: 554, duration: 0.16, gain: 0.08 });
    this._tone({ type: 'sine', freq: 554, endFreq: 659, duration: 0.18, gain: 0.085, delay: 0.1 });
    this._tone({ type: 'triangle', freq: 659, endFreq: 880, duration: 0.26, gain: 0.09, delay: 0.2 });
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, idx) => {
      this._tone({ type: 'triangle', freq: f, duration: 0.34, gain: 0.1, delay: idx * 0.09 });
    });
  }

  playDefeat() {
    this._tone({ type: 'sawtooth', freq: 240, endFreq: 110, duration: 0.36, gain: 0.1 });
    this._tone({ type: 'sawtooth', freq: 165, endFreq: 72, duration: 0.5, gain: 0.1, delay: 0.22 });
  }
}
