export class AegisAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.muted = false;
    this._lastPlay = Object.create(null);
  }

  unlock() {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.32;
      this.master.connect(this.ctx.destination);
      this._buildNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  _buildNoiseBuffer() {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * 0.45);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.32, this.ctx.currentTime, 0.015);
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  _canPlay(key, minGapMs) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
    const now = performance.now();
    const prev = this._lastPlay[key] || 0;
    if (now - prev < minGapMs) return false;
    this._lastPlay[key] = now;
    return true;
  }

  _tone({ type = 'sine', freqStart, freqEnd, duration, gain = 0.18, delay = 0 }) {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd != null && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
  }

  _noise({ duration = 0.14, gain = 0.14, filterType = 'bandpass', freq = 1400, q = 1.4, delay = 0 }) {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t0);
    filter.Q.value = q;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      g.disconnect();
    };
  }

  playRailgun(heavy = false) {
    if (!this._canPlay('railgun', heavy ? 80 : 48)) return;
    this._tone({
      type: heavy ? 'sawtooth' : 'triangle',
      freqStart: heavy ? 420 : 760,
      freqEnd: heavy ? 110 : 210,
      duration: heavy ? 0.11 : 0.06,
      gain: heavy ? 0.18 : 0.1,
    });
    this._noise({ duration: 0.045, gain: heavy ? 0.12 : 0.06, freq: heavy ? 1100 : 2400 });
  }

  playCryo(deepFreeze = false) {
    if (!this._canPlay('cryo', 120)) return;
    this._tone({
      type: 'sine',
      freqStart: deepFreeze ? 1320 : 980,
      freqEnd: deepFreeze ? 540 : 1480,
      duration: deepFreeze ? 0.28 : 0.18,
      gain: deepFreeze ? 0.18 : 0.11,
    });
    this._noise({ duration: 0.16, gain: 0.07, filterType: 'highpass', freq: 3200, q: 0.8 });
  }

  playTesla(highVoltage = false) {
    if (!this._canPlay('tesla', 90)) return;
    this._noise({ duration: 0.12, gain: highVoltage ? 0.2 : 0.13, filterType: 'bandpass', freq: 2800, q: 2.2 });
    this._tone({
      type: 'sawtooth',
      freqStart: highVoltage ? 540 : 880,
      freqEnd: 180,
      duration: 0.1,
      gain: highVoltage ? 0.15 : 0.09,
    });
  }

  playBeamTick(ramp = 1) {
    if (!this._canPlay('beam', 210)) return;
    const pitch = 210 + Math.min(2, ramp - 1) * 140;
    this._tone({
      type: 'sine',
      freqStart: pitch,
      freqEnd: pitch * 1.06,
      duration: 0.16,
      gain: 0.07,
    });
  }

  playMortarFire() {
    if (!this._canPlay('mortar_fire', 110)) return;
    this._tone({ type: 'sine', freqStart: 190, freqEnd: 58, duration: 0.16, gain: 0.2 });
  }

  playMortarBoom() {
    if (!this._canPlay('mortar_boom', 95)) return;
    this._tone({ type: 'sine', freqStart: 115, freqEnd: 34, duration: 0.3, gain: 0.26 });
    this._noise({ duration: 0.26, gain: 0.2, filterType: 'lowpass', freq: 620, q: 0.7 });
  }

  playBuild() {
    if (!this._canPlay('build', 40)) return;
    this._tone({ type: 'triangle', freqStart: 320, freqEnd: 520, duration: 0.09, gain: 0.16 });
    this._tone({ type: 'triangle', freqStart: 520, freqEnd: 680, duration: 0.11, gain: 0.14, delay: 0.06 });
  }

  playUpgrade() {
    if (!this._canPlay('upgrade', 50)) return;
    const notes = [440, 554, 659, 880];
    notes.forEach((f, idx) => {
      this._tone({ type: 'triangle', freqStart: f, freqEnd: f * 1.01, duration: 0.13, gain: 0.13, delay: idx * 0.045 });
    });
  }

  playCoin() {
    if (!this._canPlay('coin', 55)) return;
    this._tone({ type: 'sine', freqStart: 1046, freqEnd: 1318, duration: 0.08, gain: 0.08 });
  }

  playOrbitalStrike() {
    if (!this._canPlay('orbital', 200)) return;
    this._tone({ type: 'sawtooth', freqStart: 880, freqEnd: 110, duration: 0.26, gain: 0.2 });
    this._tone({ type: 'sine', freqStart: 150, freqEnd: 32, duration: 0.62, gain: 0.34, delay: 0.08 });
    this._noise({ duration: 0.5, gain: 0.28, filterType: 'lowpass', freq: 900, q: 0.6, delay: 0.08 });
  }

  playWaveHorn(isBoss = false) {
    if (!this._canPlay('horn', 200)) return;
    if (isBoss) {
      this._tone({ type: 'sawtooth', freqStart: 130, freqEnd: 122, duration: 0.55, gain: 0.2 });
      this._tone({ type: 'sawtooth', freqStart: 196, freqEnd: 185, duration: 0.55, gain: 0.16, delay: 0.05 });
    } else {
      this._tone({ type: 'triangle', freqStart: 294, freqEnd: 440, duration: 0.24, gain: 0.16 });
      this._tone({ type: 'triangle', freqStart: 440, freqEnd: 587, duration: 0.26, gain: 0.14, delay: 0.14 });
    }
  }

  playLeak() {
    if (!this._canPlay('leak', 100)) return;
    this._tone({ type: 'sawtooth', freqStart: 240, freqEnd: 92, duration: 0.26, gain: 0.22 });
  }

  playVictory() {
    if (!this._canPlay('victory', 300)) return;
    [523, 659, 784, 1046].forEach((f, idx) => {
      this._tone({ type: 'triangle', freqStart: f, freqEnd: f, duration: 0.28, gain: 0.16, delay: idx * 0.09 });
    });
  }

  playDefeat() {
    if (!this._canPlay('defeat', 300)) return;
    [330, 277, 220, 165].forEach((f, idx) => {
      this._tone({ type: 'sawtooth', freqStart: f, freqEnd: f * 0.96, duration: 0.28, gain: 0.14, delay: idx * 0.1 });
    });
  }

  handleEvents(events) {
    for (const ev of events) {
      switch (ev.type) {
        case 'build':
          this.playBuild();
          break;
        case 'upgrade':
          this.playUpgrade();
          break;
        case 'sell':
          this.playCoin();
          break;
        case 'fire':
          if (ev.towerType === 'railgun') this.playRailgun(ev.branch === 'B');
          else if (ev.towerType === 'mortar') this.playMortarFire();
          break;
        case 'cryo_pulse':
          this.playCryo(ev.deepFreeze);
          break;
        case 'tesla_arc':
          this.playTesla(ev.branch === 'A');
          break;
        case 'beam_tick':
          this.playBeamTick(ev.ramp);
          break;
        case 'mortar_boom':
          this.playMortarBoom();
          break;
        case 'enemy_kill':
          this.playCoin();
          break;
        case 'orbital_strike':
          this.playOrbitalStrike();
          break;
        case 'wave_start':
          this.playWaveHorn(ev.isBossWave);
          break;
        case 'enemy_leak':
          this.playLeak();
          break;
        case 'victory':
          this.playVictory();
          break;
        case 'gameover':
          this.playDefeat();
          break;
        default:
          break;
      }
    }
  }
}
