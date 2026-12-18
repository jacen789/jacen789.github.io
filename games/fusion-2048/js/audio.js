/**
 * 《星能合阵 · FUSION 2048》WebAudio 程序化晶石音效引擎（Node 安全）
 * 提供顺滑滑移气音、随 log2(合成值) 递增的晶石和弦铃音、道具反馈与 2048 耀阳凯旋号角。
 */

// 13 阶五声/利底亚明亮音阶（Hz），对应 4 -> 8 -> 16 -> ... -> 8192+
const MERGE_SCALE_HZ = [
  261.63, // 2 (fallback)
  293.66, // 4   D4
  329.63, // 8   E4
  392.0,  // 16  G4
  440.0,  // 32  A4
  523.25, // 64  C5
  587.33, // 128 D5
  659.25, // 256 E5
  783.99, // 512 G5
  880.0,  // 1024 A5
  1046.5, // 2048 C6
  1174.66,// 4096 D6
  1318.51,// 8192 E6
];

export function computeMergeFrequency(mergedValue, comboChain = 1) {
  const rank = Math.max(1, Math.round(Math.log2(Math.max(2, mergedValue))));
  const idx = Math.min(MERGE_SCALE_HZ.length - 1, rank - 1);
  const baseHz = MERGE_SCALE_HZ[idx];
  // 连续回合合阵时叠加轻微上扬泛音（封顶 +12%，保持清脆悦耳）
  const comboBoost = 1 + Math.min(6, Math.max(0, comboChain - 1)) * 0.02;
  return Number((baseHz * comboBoost).toFixed(2));
}

export class Fusion2048Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  isAvailable() {
    return (
      typeof window !== 'undefined' &&
      (typeof window.AudioContext === 'function' ||
        typeof window.webkitAudioContext === 'function')
    );
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
    return this.muted;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _ensureContext() {
    if (this.muted || !this.isAvailable()) return null;
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      try {
        this.ctx = new Ctx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * 轻盈的星轨滑移气音。
   */
  playSlide() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.055);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /**
   * 随 log2(合成值) 递增的晶石共鸣铃音，高阶/多重合阵叠加清透五度泛音。
   */
  playMerge(mergedValue, comboChain = 1, multiCount = 1) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freq = computeMergeFrequency(mergedValue, comboChain);

    // 主晶石音
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = mergedValue >= 128 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq * 0.96, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.025);

    const peak = Math.min(0.14, 0.075 + Math.log2(Math.max(4, mergedValue)) * 0.005);
    const dur = mergedValue >= 256 ? 0.34 : 0.22;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    // 晶莹高次谐波（高阶或多重连合）
    if (mergedValue >= 32 || multiCount >= 2) {
      const shimmer = ctx.createOscillator();
      const sGain = ctx.createGain();
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(freq * 1.5, now + 0.015);
      sGain.gain.setValueAtTime(0.001, now + 0.015);
      sGain.gain.linearRampToValueAtTime(peak * 0.42, now + 0.04);
      sGain.gain.exponentialRampToValueAtTime(0.0008, now + dur + 0.08);

      shimmer.connect(sGain);
      sGain.connect(ctx.destination);
      shimmer.start(now + 0.015);
      shimmer.stop(now + dur + 0.1);
    }

    if (multiCount >= 2) {
      const spark = ctx.createOscillator();
      const spGain = ctx.createGain();
      spark.type = 'sine';
      spark.frequency.setValueAtTime(freq * 2, now + 0.055);
      spGain.gain.setValueAtTime(0.001, now + 0.055);
      spGain.gain.linearRampToValueAtTime(0.045, now + 0.08);
      spGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);
      spark.connect(spGain);
      spGain.connect(ctx.destination);
      spark.start(now + 0.055);
      spark.stop(now + 0.3);
    }
  }

  playBlocked() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(86, now + 0.08);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playUndo() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [440, 349.23].forEach((hz, i) => {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.065, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  playPurge() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [587.33, 783.99, 1046.5].forEach((hz, i) => {
      const t = now + i * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      osc.frequency.exponentialRampToValueAtTime(hz * 1.18, t + 0.14);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.075, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  playSwap() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [493.88, 659.25].forEach((hz, i) => {
      const t = now + i * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.075, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  playHint() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(659.25, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.11);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  /**
   * 达成 2048 耀阳星核时的璀璨黄金凯旋和弦。
   */
  play2048Fanfare() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((hz, i) => {
      const t = now + i * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i >= 3 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(hz, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.095, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.68);
    });
  }

  playGameOver() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [329.63, 261.63, 196.0].forEach((hz, i) => {
      const t = now + i * 0.11;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.07, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }
}
