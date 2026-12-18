/**
 * 《千番金筹 · GOLDHAND》零泄漏 WebAudio 合成器
 * 牌面轻弹、五声音阶连击攀升、重倍率铜锣低音、金币清响与琉璃碎裂音效。
 */

const SCALE_HZ = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

export class GoldhandAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
  }

  _ensure() {
    if (this.muted) return null;
    const AC = typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext);
    if (!AC) return null;
    if (!this.ctx) {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.48;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  unlock() { this._ensure(); }

  setMuted(m) {
    this.muted = Boolean(m);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.48, this.ctx.currentTime, 0.02);
    }
  }

  _tone(freq, dur, type = 'triangle', peak = 0.14, endFreq = freq, delay = 0) {
    const ctx = this._ensure();
    if (!ctx) return;
    const at = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.onended = () => {
      try { osc.disconnect(); g.disconnect(); } catch { /* ignore */ }
    };
    osc.start(at);
    osc.stop(at + dur + 0.03);
  }

  playCardTick(selected = true) {
    this._tone(selected ? 520 : 340, 0.055, 'triangle', 0.1, selected ? 680 : 250);
  }

  playDiscard() {
    this._tone(280, 0.09, 'sine', 0.12, 140);
    this._tone(210, 0.08, 'triangle', 0.08, 110, 0.04);
  }

  playScoreStep(stepIndex = 0, { isMult = false, isXMult = false, isRetrigger = false } = {}) {
    const idx = Math.min(SCALE_HZ.length - 1, stepIndex);
    const freq = SCALE_HZ[idx] * (stepIndex >= SCALE_HZ.length ? Math.pow(1.06, Math.min(8, stepIndex - SCALE_HZ.length + 1)) : 1);
    if (isXMult) {
      // Heavy resonant brass drop + shimmering octave
      this._tone(130, 0.28, 'sine', 0.3, 52);
      this._tone(freq, 0.24, 'triangle', 0.2);
      this._tone(freq * 1.5, 0.22, 'sine', 0.12, freq * 1.5, 0.03);
    } else if (isRetrigger) {
      this._tone(freq * 1.25, 0.14, 'sine', 0.14, freq * 1.5);
    } else if (isMult) {
      this._tone(freq, 0.16, 'triangle', 0.16);
      this._tone(freq * 0.5, 0.14, 'sine', 0.12);
    } else {
      this._tone(freq, 0.13, 'triangle', 0.13);
    }
  }

  playShatter() {
    this._tone(1850, 0.12, 'sawtooth', 0.1, 420);
    this._tone(1320, 0.16, 'triangle', 0.1, 290, 0.03);
  }

  playCoin() {
    this._tone(1046.5, 0.12, 'sine', 0.14);
    this._tone(1318.51, 0.2, 'sine', 0.16, 1318.51, 0.055);
  }

  playBlindClear() {
    [4, 6, 7, 9].forEach((idx, i) => {
      this._tone(SCALE_HZ[idx], 0.34, 'triangle', 0.16, SCALE_HZ[idx], i * 0.065);
    });
    this._tone(146.83, 0.45, 'sine', 0.22, 73.4, 0.04);
  }

  playGameOver() {
    this._tone(261.63, 0.24, 'triangle', 0.16, 196.0, 0);
    this._tone(196.0, 0.42, 'sine', 0.18, 130.81, 0.18);
  }

  dispose() {
    if (this.ctx) {
      try { this.ctx.close().catch(() => {}); } catch { /* ignore */ }
      this.ctx = null;
      this.master = null;
    }
  }
}
