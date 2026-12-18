/**
 * 《星屿拓境 · HEXA ISLE》WebAudio API 治愈系五声部合成音效引擎
 * 零外部音频文件、100% Node.js 安全可导入。
 */

// 温暖治愈 C 大调五声音阶（Hz）
const PENTATONIC_HZ = Object.freeze([
  261.63, // C4
  293.66, // D4
  329.63, // E4
  392.0,  // G4
  440.0,  // A4
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0,  // A5
  1046.5, // C6
]);

export class HexaIsleAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this._lastRotateAt = 0;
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

  unlock() {
    this._ensureContext();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  _tone(freq, {
    type = 'sine',
    duration = 0.28,
    gain = 0.075,
    delay = 0,
    freqEnd = null,
    attack = 0.01,
  } = {}) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    }

    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(gain, now + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  /**
   * 轻巧木质拨片旋转声
   */
  playRotate() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastRotateAt < 0.04) return;
    this._lastRotateAt = now;

    this._tone(420, { type: 'triangle', duration: 0.055, gain: 0.045, freqEnd: 290, attack: 0.004 });
    this._tone(840, { type: 'sine', duration: 0.035, gain: 0.018, delay: 0.005, attack: 0.003 });
  }

  /**
   * 落块音效：暖木落座 + 按匹配边数逐音攀升的五声音阶风铃
   */
  playPlace(matchedEdges = 0, chainBonus = 0) {
    // 温润木石落座底音
    this._tone(145, { type: 'triangle', duration: 0.11, gain: 0.08, freqEnd: 82, attack: 0.005 });

    if (matchedEdges <= 0) {
      this._tone(220, { type: 'sine', duration: 0.12, gain: 0.035, delay: 0.02, freqEnd: 185 });
      return;
    }

    const count = Math.min(6, matchedEdges);
    const startIdx = Math.min(5, Math.max(0, count >= 4 ? 4 : 3));
    for (let i = 0; i < count; i += 1) {
      const hz = PENTATONIC_HZ[Math.min(PENTATONIC_HZ.length - 1, startIdx + i)];
      const delay = 0.02 + i * 0.048;
      this._tone(hz, { type: 'sine', duration: 0.34, gain: 0.068, delay, attack: 0.008 });
      this._tone(hz * 2, { type: 'triangle', duration: 0.16, gain: 0.02, delay: delay + 0.012 });
    }

    // 4+ 边连契追加温暖共鸣泛音
    if (chainBonus > 0) {
      this._tone(523.25, { type: 'sine', duration: 0.48, gain: 0.05, delay: 0.12 });
      this._tone(783.99, { type: 'sine', duration: 0.52, gain: 0.045, delay: 0.18 });
    }
  }

  /**
   * 完美六契金色竖琴绽放和弦
   */
  playPerfectSix() {
    const notes = [392.0, 523.25, 659.25, 783.99, 987.77, 1046.5];
    notes.forEach((hz, i) => {
      this._tone(hz, {
        type: i % 2 === 0 ? 'sine' : 'triangle',
        duration: 0.58,
        gain: 0.062,
        delay: i * 0.052,
        attack: 0.012,
      });
    });
  }

  /**
   * 浮标任务达成暖金大九和弦涌动
   */
  playQuestComplete() {
    // 低音温暖铺底
    this._tone(261.63, { type: 'triangle', duration: 0.72, gain: 0.055, delay: 0.02, attack: 0.03 });
    this._tone(392.0, { type: 'sine', duration: 0.68, gain: 0.05, delay: 0.06, attack: 0.025 });
    // 高音雀跃风铃琶音
    const sparkle = [523.25, 659.25, 783.99, 880.0, 1046.5];
    sparkle.forEach((hz, i) => {
      this._tone(hz, {
        type: 'sine',
        duration: 0.44,
        gain: 0.058,
        delay: 0.08 + i * 0.058,
        attack: 0.01,
      });
    });
  }

  /**
   * 一步撤回柔和回溯音
   */
  playUndo() {
    this._tone(523.25, { type: 'sine', duration: 0.14, gain: 0.055, freqEnd: 392.0 });
    this._tone(392.0, { type: 'triangle', duration: 0.18, gain: 0.05, delay: 0.06, freqEnd: 293.66 });
  }

  /**
   * 一键最佳建议清脆星标脉冲
   */
  playHint() {
    this._tone(659.25, { type: 'sine', duration: 0.18, gain: 0.055, attack: 0.008 });
    this._tone(880.0, { type: 'sine', duration: 0.28, gain: 0.05, delay: 0.07, attack: 0.008 });
  }

  /**
   * 无效位置或配额耗尽轻柔提示音
   */
  playError() {
    this._tone(190, { type: 'triangle', duration: 0.09, gain: 0.045, freqEnd: 150 });
  }

  /**
   * 岛屿完工宁静黄昏终曲和弦
   */
  playGameOver() {
    const chord = [261.63, 329.63, 392.0, 523.25];
    chord.forEach((hz, i) => {
      this._tone(hz, {
        type: 'sine',
        duration: 0.95,
        gain: 0.055,
        delay: i * 0.09,
        attack: 0.03,
      });
    });
  }
}
