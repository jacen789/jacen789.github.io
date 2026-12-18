// Node-safe procedural WebAudio synthesizer for Tactical Breach.

export class TacticalBreachAudio {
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
    gain = 0.12,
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

  _noise({ duration = 0.15, gain = 0.1, delay = 0, filterFreq = 900, filterType = 'bandpass' }) {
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
    this._tone({ type: 'triangle', freq: 520, endFreq: 740, duration: 0.06, gain: 0.07 });
  }

  playStep() {
    // Hydraulic mech footstep thump + brief servo whirr
    this._tone({ type: 'sine', freq: 118, endFreq: 48, duration: 0.13, gain: 0.16, attack: 0.004 });
    this._tone({ type: 'sawtooth', freq: 260, endFreq: 340, duration: 0.065, gain: 0.035, delay: 0.02 });
    this._noise({ duration: 0.08, gain: 0.05, filterFreq: 520, filterType: 'lowpass' });
  }

  playTitanSlam() {
    // Heavy sub-bass shield bash + metallic crunch
    this._tone({ type: 'sine', freq: 145, endFreq: 38, duration: 0.24, gain: 0.22, attack: 0.003 });
    this._tone({ type: 'sawtooth', freq: 210, endFreq: 72, duration: 0.18, gain: 0.1, delay: 0.01 });
    this._noise({ duration: 0.19, gain: 0.14, filterFreq: 760, filterType: 'bandpass' });
  }

  playMortarFire() {
    // Parabolic whistle followed by shockwave boom
    this._tone({ type: 'sine', freq: 860, endFreq: 320, duration: 0.18, gain: 0.08, attack: 0.01 });
    this._tone({ type: 'sine', freq: 130, endFreq: 36, duration: 0.28, gain: 0.2, delay: 0.16, attack: 0.005 });
    this._noise({ duration: 0.24, gain: 0.14, delay: 0.16, filterFreq: 480, filterType: 'lowpass' });
  }

  playPulseBeam(isPull = false) {
    if (isPull) {
      // Magnetic grapple tether reel-in
      this._tone({ type: 'sawtooth', freq: 340, endFreq: 780, duration: 0.16, gain: 0.08 });
      this._tone({ type: 'triangle', freq: 620, endFreq: 420, duration: 0.14, gain: 0.07, delay: 0.08 });
    } else {
      // High-energy cyan rail-lance pulse
      this._tone({ type: 'sawtooth', freq: 980, endFreq: 260, duration: 0.17, gain: 0.09 });
      this._tone({ type: 'sine', freq: 1480, endFreq: 520, duration: 0.12, gain: 0.06, delay: 0.01 });
    }
    this._noise({ duration: 0.1, gain: 0.06, filterFreq: 2200, filterType: 'highpass' });
  }

  playBump() {
    this._tone({ type: 'square', freq: 170, endFreq: 64, duration: 0.12, gain: 0.1, delay: 0.06 });
    this._noise({ duration: 0.1, gain: 0.08, delay: 0.06, filterFreq: 1100, filterType: 'bandpass' });
  }

  playChasmKill() {
    // Molten lava splash hiss + crystalline kill chime
    this._noise({ duration: 0.28, gain: 0.12, delay: 0.06, filterFreq: 680, filterType: 'bandpass' });
    this._tone({ type: 'sine', freq: 587.33, duration: 0.14, gain: 0.1, delay: 0.1 });
    this._tone({ type: 'triangle', freq: 880, duration: 0.22, gain: 0.11, delay: 0.17 });
  }

  playGridSaved() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this._tone({
        type: 'triangle',
        freq: f,
        duration: 0.16,
        gain: 0.07,
        delay: 0.08 + idx * 0.055,
      });
    });
  }

  playEnemyHit(isBuilding = false) {
    if (isBuilding) {
      this._tone({ type: 'sawtooth', freq: 240, endFreq: 95, duration: 0.26, gain: 0.14 });
      this._tone({ type: 'square', freq: 165, endFreq: 110, duration: 0.22, gain: 0.08, delay: 0.12 });
    } else {
      this._tone({ type: 'sawtooth', freq: 180, endFreq: 75, duration: 0.16, gain: 0.12 });
    }
    this._noise({ duration: 0.14, gain: 0.09, filterFreq: 620, filterType: 'lowpass' });
  }

  playSpawnBlock() {
    this._tone({ type: 'triangle', freq: 220, endFreq: 140, duration: 0.14, gain: 0.12 });
    this._tone({ type: 'sine', freq: 440, endFreq: 520, duration: 0.1, gain: 0.07, delay: 0.07 });
  }

  playUndo() {
    this._tone({ type: 'triangle', freq: 620, endFreq: 380, duration: 0.12, gain: 0.07 });
  }

  playResetTurn() {
    const notes = [660, 520, 440, 587];
    notes.forEach((f, idx) => {
      this._tone({ type: 'sine', freq: f, duration: 0.12, gain: 0.08, delay: idx * 0.045 });
    });
  }

  playHint() {
    this._tone({ type: 'sine', freq: 740, duration: 0.09, gain: 0.07 });
    this._tone({ type: 'sine', freq: 987.77, duration: 0.14, gain: 0.08, delay: 0.07 });
  }

  playUpgrade() {
    const chord = [440, 554.37, 659.25, 880];
    chord.forEach((f, idx) => {
      this._tone({ type: 'triangle', freq: f, duration: 0.28, gain: 0.09, delay: idx * 0.065 });
    });
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, idx) => {
      this._tone({ type: 'triangle', freq: f, duration: 0.34, gain: 0.1, delay: idx * 0.08 });
    });
  }

  playDefeat() {
    const notes = [392, 349.23, 293.66, 220];
    notes.forEach((f, idx) => {
      this._tone({ type: 'sawtooth', freq: f, duration: 0.28, gain: 0.08, delay: idx * 0.11 });
    });
  }
}
