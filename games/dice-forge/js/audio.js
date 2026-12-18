/**
 * 骰刃地牢 · DICEFORGE — 零泄漏 WebAudio 程序化音效合成器
 * 首次用户交互解锁 AudioContext，复用噪声缓冲，所有节点在包络结束时自动停止。
 */

export class DiceForgeAudio {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.muted = false;
  }

  unlock() {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const length = Math.floor(this.ctx.sampleRate * 0.45);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    return this.muted;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _ready() {
    if (this.muted) return false;
    this.unlock();
    return Boolean(this.ctx && this.ctx.state !== 'closed');
  }

  _tone({ type = 'triangle', freq = 440, endFreq = null, delay = 0, dur = 0.14, gain = 0.12 }) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freq), now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + Math.min(0.014, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  _noise({ filterType = 'bandpass', freq = 1400, q = 1.8, delay = 0, dur = 0.08, gain = 0.12 }) {
    if (!this._ready() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  /** 清脆象牙黄铜骰子滚落敲击声 */
  roll(count = 4) {
    if (!this._ready()) return;
    const hits = Math.min(7, Math.max(3, count + 2));
    for (let i = 0; i < hits; i++) {
      const delay = i * 0.042 + (i % 2) * 0.01;
      const pitch = 680 + ((i * 197) % 520);
      this._noise({ filterType: 'bandpass', freq: pitch * 2.2, q: 3.5, delay, dur: 0.036, gain: 0.13 });
      this._tone({ type: 'triangle', freq: pitch, endFreq: pitch * 0.62, delay, dur: 0.045, gain: 0.08 });
    }
  }

  /** 选中骰子轻点 */
  select() {
    this._tone({ type: 'sine', freq: 620, endFreq: 860, dur: 0.055, gain: 0.07 });
  }

  /** 骰子落槽清脆卡扣 */
  slot() {
    this._tone({ type: 'triangle', freq: 320, endFreq: 560, dur: 0.07, gain: 0.11 });
    this._noise({ filterType: 'highpass', freq: 2400, q: 1.5, delay: 0.01, dur: 0.03, gain: 0.06 });
  }

  /** 利刃斩击 */
  slash() {
    this._noise({ filterType: 'bandpass', freq: 2100, q: 1.2, dur: 0.13, gain: 0.15 });
    this._tone({ type: 'sawtooth', freq: 520, endFreq: 140, dur: 0.14, gain: 0.09 });
  }

  /** 重型劈砍 / 陨星爆发 */
  heavy() {
    this._tone({ type: 'sawtooth', freq: 185, endFreq: 52, dur: 0.28, gain: 0.16 });
    this._noise({ filterType: 'lowpass', freq: 900, q: 0.9, dur: 0.22, gain: 0.18 });
    this._tone({ type: 'triangle', freq: 420, endFreq: 110, delay: 0.03, dur: 0.18, gain: 0.09 });
  }

  /** 护盾铿锵 */
  shield() {
    this._tone({ type: 'triangle', freq: 440, endFreq: 520, dur: 0.16, gain: 0.11 });
    this._tone({ type: 'sine', freq: 880, endFreq: 1120, delay: 0.025, dur: 0.18, gain: 0.08 });
  }

  /** 星焰灼烧 */
  fire() {
    this._noise({ filterType: 'bandpass', freq: 1100, q: 0.8, dur: 0.24, gain: 0.16 });
    this._tone({ type: 'sawtooth', freq: 280, endFreq: 660, dur: 0.18, gain: 0.07 });
    this._tone({ type: 'sine', freq: 720, endFreq: 420, delay: 0.06, dur: 0.16, gain: 0.06 });
  }

  /** 剧毒侵蚀 */
  poison() {
    this._tone({ type: 'sine', freq: 340, endFreq: 520, dur: 0.09, gain: 0.09 });
    this._tone({ type: 'sine', freq: 490, endFreq: 260, delay: 0.07, dur: 0.14, gain: 0.08 });
  }

  /** 寒霜冰晶 */
  frost() {
    this._tone({ type: 'sine', freq: 1180, endFreq: 1560, dur: 0.14, gain: 0.07 });
    this._tone({ type: 'triangle', freq: 1560, endFreq: 1040, delay: 0.04, dur: 0.16, gain: 0.06 });
  }

  /** 破锁碎链 */
  unlockChain() {
    this._noise({ filterType: 'highpass', freq: 3200, q: 2.2, dur: 0.09, gain: 0.13 });
    this._tone({ type: 'triangle', freq: 920, endFreq: 1320, delay: 0.02, dur: 0.11, gain: 0.09 });
  }

  /** 敌方受击 / 格挡反馈 */
  enemyHit(blockedAll = false) {
    if (blockedAll) {
      this._tone({ type: 'triangle', freq: 580, endFreq: 420, dur: 0.12, gain: 0.11 });
      this._tone({ type: 'sine', freq: 980, endFreq: 860, delay: 0.015, dur: 0.12, gain: 0.07 });
    } else {
      this._tone({ type: 'sawtooth', freq: 160, endFreq: 58, dur: 0.2, gain: 0.15 });
      this._noise({ filterType: 'lowpass', freq: 720, q: 1.0, dur: 0.14, gain: 0.14 });
    }
  }

  /** 极限技释放号角 */
  limitBreak() {
    const notes = [392, 493.88, 587.33, 783.99];
    notes.forEach((f, idx) => {
      this._tone({ type: 'triangle', freq: f, endFreq: f * 1.02, delay: idx * 0.055, dur: 0.28, gain: 0.11 });
    });
    this._noise({ filterType: 'bandpass', freq: 1600, q: 1.0, delay: 0.08, dur: 0.26, gain: 0.11 });
  }

  /** 篝火休整温暖和弦 */
  campfire() {
    const notes = [329.63, 392.0, 493.88, 659.25];
    notes.forEach((f, idx) => {
      this._tone({ type: 'sine', freq: f, delay: idx * 0.07, dur: 0.34, gain: 0.08 });
    });
  }

  /** 铁砧黄金锻造双锤音 */
  forge() {
    this._tone({ type: 'triangle', freq: 1046.5, endFreq: 987.77, delay: 0, dur: 0.24, gain: 0.12 });
    this._tone({ type: 'sine', freq: 2093, endFreq: 1975, delay: 0, dur: 0.2, gain: 0.06 });
    this._tone({ type: 'triangle', freq: 1318.5, endFreq: 1396.9, delay: 0.14, dur: 0.34, gain: 0.13 });
    this._tone({ type: 'sine', freq: 2637, endFreq: 2637, delay: 0.14, dur: 0.28, gain: 0.06 });
  }

  /** 圣物宝箱庆典 */
  relic() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this._tone({ type: 'triangle', freq: f, delay: idx * 0.065, dur: 0.26, gain: 0.1 });
    });
  }

  /** 胜利凯旋号角 */
  victory() {
    const notes = [392.0, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this._tone({ type: 'triangle', freq: f, delay: idx * 0.085, dur: 0.38, gain: 0.11 });
    });
  }

  /** 战败低鸣 */
  defeat() {
    const notes = [293.66, 261.63, 220.0, 164.81];
    notes.forEach((f, idx) => {
      this._tone({ type: 'sawtooth', freq: f, endFreq: f * 0.94, delay: idx * 0.12, dur: 0.32, gain: 0.07 });
    });
  }
}
