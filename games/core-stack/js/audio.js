/**
 * 《星铸方块 · CORE STACK》零泄漏 WebAudio 合成音效
 * 木钛落块脆响、五声卡林巴连消和弦、十字爆破共鸣、完美清盘钟鸣、熔毁锤重击
 */

const KALIMBA_HZ = [
  293.66, // D4
  329.63, // E4
  369.99, // F#4
  440.0,  // A4
  493.88, // B4
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.0,  // A5
  987.77, // B5
  1174.66, // D6
  1318.51, // E6
  1479.98, // F#6
  1760.0,  // A6
];

export class CoreStackAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.muted = false;
    this._noiseBuf = null;
  }

  _ensure() {
    if (this.muted) return null;
    const AC = typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext);
    if (!AC) return null;
    if (!this.ctx) {
      this.ctx = new AC();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.14;

      this.master = this.ctx.createGain();
      this.master.gain.value = 0.46;
      this.master.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _getNoiseBuffer(ctx) {
    if (this._noiseBuf && this._noiseBuf.sampleRate === ctx.sampleRate) {
      return this._noiseBuf;
    }
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuf = buf;
    return buf;
  }

  unlock() {
    this._ensure();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.46, this.ctx.currentTime, 0.02);
    }
  }

  isMuted() {
    return this.muted;
  }

  _tone({
    freq,
    endFreq = freq,
    dur = 0.16,
    delay = 0,
    type = 'sine',
    peak = 0.16,
    attack = 0.005,
  }) {
    const ctx = this._ensure();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(24, freq), start);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), start + dur);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(gain);
    gain.connect(this.master);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        /* ignore */
      }
    };
    osc.start(start);
    osc.stop(start + dur + 0.025);
  }

  _kalimbaNote(freq, delay = 0, peak = 0.15, dur = 0.34) {
    // Fundamental body + gentle woody 2nd/3rd overtone pluck
    this._tone({ freq, dur, delay, type: 'sine', peak, attack: 0.004 });
    this._tone({ freq: freq * 2, dur: dur * 0.48, delay, type: 'triangle', peak: peak * 0.34, attack: 0.003 });
    this._tone({ freq: freq * 3, dur: Math.min(0.08, dur * 0.2), delay, type: 'sine', peak: peak * 0.14, attack: 0.002 });
  }

  playPickup() {
    this._tone({ freq: 540, endFreq: 720, dur: 0.055, type: 'triangle', peak: 0.09, attack: 0.003 });
  }

  playPlace(cellCount = 3) {
    const pitchBoost = Math.min(6, Math.max(1, cellCount)) * 22;
    // Tactile titanium-wood socket snap
    this._tone({ freq: 185, endFreq: 86, dur: 0.085, type: 'sine', peak: 0.24, attack: 0.003 });
    this._tone({ freq: 460 + pitchBoost, endFreq: 310 + pitchBoost, dur: 0.055, type: 'triangle', peak: 0.12, attack: 0.002 });
    this._tone({ freq: 920 + pitchBoost * 1.4, dur: 0.04, delay: 0.008, type: 'sine', peak: 0.05, attack: 0.002 });
  }

  playInvalid() {
    this._tone({ freq: 145, endFreq: 98, dur: 0.09, type: 'triangle', peak: 0.12, attack: 0.004 });
  }

  playClear(lineCount = 1, streak = 1, isCrossBlast = false) {
    const baseIdx = Math.min(KALIMBA_HZ.length - 5, Math.max(0, (streak - 1) * 2));
    const noteCount = Math.min(5, Math.max(2, lineCount + 1));

    for (let i = 0; i < noteCount; i++) {
      const idx = Math.min(KALIMBA_HZ.length - 1, baseIdx + i);
      const freq = KALIMBA_HZ[idx];
      this._kalimbaNote(freq, i * 0.042, 0.15 + Math.min(0.05, lineCount * 0.012), 0.36 + i * 0.04);
    }

    if (isCrossBlast) {
      // Resonant golden cross-blast forge impact + crystalline shimmer chord
      this._tone({ freq: 132, endFreq: 54, dur: 0.26, type: 'sine', peak: 0.28, attack: 0.004 });
      const topFreq = KALIMBA_HZ[Math.min(KALIMBA_HZ.length - 1, baseIdx + 4)];
      this._kalimbaNote(topFreq, 0.09, 0.14, 0.48);
      this._tone({ freq: topFreq * 1.5, dur: 0.34, delay: 0.12, type: 'sine', peak: 0.08, attack: 0.006 });
    }
  }

  playPerfectClear() {
    const chord = [587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0];
    chord.forEach((freq, i) => {
      this._kalimbaNote(freq, 0.06 + i * 0.055, 0.15, 0.56);
    });
  }

  playRotate() {
    this._tone({ freq: 440, endFreq: 587.33, dur: 0.07, type: 'triangle', peak: 0.13, attack: 0.003 });
    this._tone({ freq: 659.25, endFreq: 880, dur: 0.08, delay: 0.045, type: 'sine', peak: 0.11, attack: 0.003 });
  }

  playHammer() {
    const ctx = this._ensure();
    if (!ctx) return;

    // Deep forge anvil impact
    this._tone({ freq: 165, endFreq: 38, dur: 0.3, type: 'sine', peak: 0.34, attack: 0.003 });
    this._tone({ freq: 290, endFreq: 68, dur: 0.18, type: 'triangle', peak: 0.18, attack: 0.002 });

    // Filtered metallic noise shatter burst
    const start = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100, start);
    filter.frequency.exponentialRampToValueAtTime(340, start + 0.18);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.24, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.onended = () => {
      try {
        src.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {
        /* ignore */
      }
    };
    src.start(start);
    src.stop(start + 0.22);

    // Crystal shard pings
    this._tone({ freq: 1174.66, dur: 0.12, delay: 0.03, type: 'sine', peak: 0.09 });
    this._tone({ freq: 1479.98, dur: 0.14, delay: 0.065, type: 'sine', peak: 0.07 });
  }

  playToolReady() {
    this._kalimbaNote(880, 0.04, 0.11, 0.24);
    this._kalimbaNote(1174.66, 0.11, 0.12, 0.32);
  }

  playUndo() {
    this._tone({ freq: 739.99, endFreq: 587.33, dur: 0.075, type: 'triangle', peak: 0.12, attack: 0.003 });
    this._tone({ freq: 587.33, endFreq: 440.0, dur: 0.1, delay: 0.055, type: 'sine', peak: 0.11, attack: 0.003 });
  }

  playHint() {
    this._kalimbaNote(880.0, 0, 0.1, 0.22);
    this._kalimbaNote(1318.51, 0.055, 0.12, 0.28);
  }

  playFever() {
    const chord = [587.33, 739.99, 880.0, 1174.66, 1479.98];
    chord.forEach((freq, i) => {
      this._kalimbaNote(freq, i * 0.045, 0.14, 0.44);
    });
    this._tone({ freq: 1760.0, endFreq: 1780.0, dur: 0.38, delay: 0.18, type: 'sine', peak: 0.08, attack: 0.008 });
  }

  playGameOver() {
    const notes = [440, 369.99, 293.66];
    notes.forEach((freq, i) => {
      this._tone({ freq, endFreq: freq * 0.96, dur: 0.32, delay: i * 0.12, type: 'triangle', peak: 0.13, attack: 0.008 });
    });
  }
}
