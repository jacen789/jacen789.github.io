/**
 * 《深空扫雷 · SWEEP ZERO》WebAudio 战术声效合成器（零外部音频资产，Node 安全导入）
 */

const CASCADE_SCALE_HZ = [440, 493.88, 554.37, 659.25, 739.99, 880, 987.77, 1108.73];

export class SweepZeroAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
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

  _tone(ctx, {
    freq = 520,
    endFreq = null,
    type = 'sine',
    start = 0,
    duration = 0.09,
    gain = 0.08,
  }) {
    const t0 = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), t0 + duration);
    }

    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.linearRampToValueAtTime(gain, t0 + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  playReveal(revealedCount = 1, maxWave = 0) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    if (revealedCount <= 1) {
      // 清脆冰蓝雷达点测音
      this._tone(ctx, { freq: 620, endFreq: 740, type: 'sine', duration: 0.075, gain: 0.065 });
      this._tone(ctx, { freq: 1240, endFreq: 1320, type: 'triangle', duration: 0.045, gain: 0.02 });
      return;
    }

    // 连锁/涟漪上行五声谐波琶音
    const steps = Math.min(7, Math.max(3, Math.ceil(Math.min(revealedCount, 28) / 4) + (maxWave > 2 ? 1 : 0)));
    for (let i = 0; i < steps; i += 1) {
      const freq = CASCADE_SCALE_HZ[i % CASCADE_SCALE_HZ.length];
      this._tone(ctx, {
        freq,
        endFreq: freq * 1.015,
        type: i % 2 === 0 ? 'sine' : 'triangle',
        start: i * 0.036,
        duration: 0.13,
        gain: 0.052 - i * 0.004,
      });
    }
  }

  playChord(revealedCount = 1, maxWave = 1) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    // 先一声清脆锁定音，再叠加涟漪上行琶音
    this._tone(ctx, { freq: 523.25, endFreq: 783.99, type: 'triangle', duration: 0.08, gain: 0.055 });
    this.playReveal(Math.max(2, revealedCount), Math.max(1, maxWave));
  }

  playFlag(placed = true) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (placed) {
      this._tone(ctx, { freq: 780, endFreq: 1180, type: 'triangle', duration: 0.055, gain: 0.06 });
      this._tone(ctx, { freq: 1560, endFreq: 1760, type: 'sine', start: 0.028, duration: 0.05, gain: 0.035 });
    } else {
      this._tone(ctx, { freq: 720, endFreq: 480, type: 'triangle', duration: 0.06, gain: 0.05 });
    }
  }

  playHint(type = 'safe') {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (type === 'contradiction') {
      this._tone(ctx, { freq: 340, endFreq: 260, type: 'sawtooth', duration: 0.09, gain: 0.045 });
      this._tone(ctx, { freq: 280, endFreq: 220, type: 'sawtooth', start: 0.1, duration: 0.1, gain: 0.045 });
      return;
    }
    if (type === 'mine') {
      this._tone(ctx, { freq: 587.33, endFreq: 698.46, type: 'triangle', duration: 0.08, gain: 0.055 });
      this._tone(ctx, { freq: 880, endFreq: 932.33, type: 'sine', start: 0.08, duration: 0.1, gain: 0.05 });
      return;
    }
    // 声呐逻辑锁定扫描音
    this._tone(ctx, { freq: 523.25, endFreq: 783.99, type: 'sine', duration: 0.1, gain: 0.055 });
    this._tone(ctx, { freq: 1046.5, endFreq: 1174.66, type: 'sine', start: 0.07, duration: 0.12, gain: 0.045 });
  }

  playShieldAbsorb() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    // 能量护盾破裂 + 自动标雷保护提示
    this._tone(ctx, { freq: 920, endFreq: 280, type: 'sawtooth', duration: 0.18, gain: 0.065 });
    this._tone(ctx, { freq: 440, endFreq: 659.25, type: 'triangle', start: 0.12, duration: 0.16, gain: 0.06 });
    this._tone(ctx, { freq: 880, endFreq: 1046.5, type: 'sine', start: 0.22, duration: 0.16, gain: 0.05 });
  }

  playDetonate() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    // 深空冲击波低频震颤
    this._tone(ctx, { freq: 135, endFreq: 34, type: 'sawtooth', duration: 0.34, gain: 0.11 });
    this._tone(ctx, { freq: 96, endFreq: 28, type: 'triangle', start: 0.04, duration: 0.38, gain: 0.1 });

    // 短促金属破片噪声脉冲
    try {
      const len = Math.floor(ctx.sampleRate * 0.22);
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.32));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(920, ctx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(140, ctx.currentTime + 0.22);
      const amp = ctx.createGain();
      amp.gain.setValueAtTime(0.085, ctx.currentTime);
      amp.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.22);
      noise.connect(filter);
      filter.connect(amp);
      amp.connect(ctx.destination);
      noise.start();
    } catch {
      // 静默忽略
    }
  }

  playVictory() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98];
    notes.forEach((freq, idx) => {
      this._tone(ctx, {
        freq,
        endFreq: freq * 1.006,
        type: idx < 3 ? 'triangle' : 'sine',
        start: idx * 0.068,
        duration: idx === notes.length - 1 ? 0.38 : 0.18,
        gain: 0.065,
      });
    });
  }

  playError() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._tone(ctx, { freq: 240, endFreq: 190, type: 'triangle', duration: 0.075, gain: 0.04 });
  }
}
