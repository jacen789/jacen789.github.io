/**
 * 《星轨地铁 · ORBIT METRO》WebAudio API 过程合成五声部音效引擎
 * 零外部音频文件、100% Node.js 安全可导入。
 */

// 空灵星轨 D 大调五声音阶频率（Hz）
const PENTATONIC_HZ = Object.freeze([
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
]);

export class OrbitMetroAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this._lastDeliverAt = 0;
    this._lastBoardAt = 0;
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
    duration = 0.22,
    gain = 0.08,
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
    osc.stop(now + duration + 0.02);
  }

  /**
   * 乘客送达五声部水晶钟声（每条线路对应各自音高声部）
   */
  playDeliver(lineId = 0, combo = 1) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastDeliverAt < 0.045) return;
    this._lastDeliverAt = now;

    const idx = (lineId + Math.min(4, Math.max(0, combo - 1))) % PENTATONIC_HZ.length;
    const base = PENTATONIC_HZ[idx];
    this._tone(base, { type: 'sine', duration: 0.26, gain: 0.075, attack: 0.008 });
    this._tone(base * 2, { type: 'triangle', duration: 0.14, gain: 0.024, delay: 0.015 });
  }

  /**
   * 乘客登车轻盈玻璃滴答
   */
  playBoard(lineId = 0) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastBoardAt < 0.07) return;
    this._lastBoardAt = now;

    const base = PENTATONIC_HZ[(lineId + 5) % PENTATONIC_HZ.length];
    this._tone(base, { type: 'sine', duration: 0.08, gain: 0.028, attack: 0.005 });
  }

  /**
   * 铺设轨道吸合声（闭合星环追加温暖五度和弦）
   */
  playConnect(isLoop = false) {
    this._tone(369.99, { type: 'triangle', duration: 0.11, gain: 0.075, freqEnd: 440 });
    this._tone(587.33, { type: 'sine', duration: 0.16, gain: 0.055, delay: 0.045 });
    if (isLoop) {
      this._tone(739.99, { type: 'sine', duration: 0.26, gain: 0.065, delay: 0.1 });
      this._tone(880.0, { type: 'sine', duration: 0.34, gain: 0.06, delay: 0.16 });
    }
  }

  /**
   * 撤回站点 / 清空线路柔和阻尼音
   */
  playRemove() {
    this._tone(340, { type: 'triangle', duration: 0.13, gain: 0.06, freqEnd: 195 });
  }

  /**
   * 新站点落成星轨声呐脉冲
   */
  playStationSpawn() {
    this._tone(587.33, { type: 'sine', duration: 0.24, gain: 0.055, attack: 0.012 });
    this._tone(880.0, { type: 'sine', duration: 0.32, gain: 0.035, delay: 0.07 });
  }

  /**
   * 拥挤站点低频心跳预警
   */
  playOvercrowdWarning(ratio = 0.7) {
    const pitch = ratio >= 0.82 ? 220 : 185;
    this._tone(pitch, { type: 'sine', duration: 0.16, gain: 0.06, freqEnd: pitch * 0.82 });
    if (ratio >= 0.82) {
      this._tone(pitch * 1.25, { type: 'triangle', duration: 0.12, gain: 0.045, delay: 0.11 });
    }
  }

  /**
   * 危机解除爽感大九和弦琶音
   */
  playClutchSave() {
    const notes = [440, 587.33, 739.99, 987.77];
    notes.forEach((hz, i) => {
      this._tone(hz, { type: 'sine', duration: 0.28, gain: 0.065, delay: i * 0.055 });
    });
  }

  /**
   * 每周里程碑达成柔和号角
   */
  playWeekComplete() {
    const chord = [293.66, 440, 587.33, 739.99];
    chord.forEach((hz, i) => {
      this._tone(hz, { type: 'triangle', duration: 0.42, gain: 0.055, delay: i * 0.07 });
    });
  }

  /**
   * 采纳扩容升级音效
   */
  playUpgrade() {
    this._tone(440, { type: 'sine', duration: 0.16, gain: 0.065 });
    this._tone(659.25, { type: 'sine', duration: 0.24, gain: 0.065, delay: 0.065 });
    this._tone(880, { type: 'triangle', duration: 0.3, gain: 0.055, delay: 0.13 });
  }

  /**
   * 隧道不足或不可操作柔和低沉双顿音
   */
  playError() {
    this._tone(165, { type: 'sawtooth', duration: 0.09, gain: 0.04, freqEnd: 130 });
    this._tone(145, { type: 'sawtooth', duration: 0.12, gain: 0.04, delay: 0.1, freqEnd: 110 });
  }

  /**
   * 站点过载结束和弦
   */
  playGameOver() {
    this._tone(329.63, { type: 'triangle', duration: 0.32, gain: 0.07, freqEnd: 261.63 });
    this._tone(246.94, { type: 'sine', duration: 0.55, gain: 0.065, delay: 0.18, freqEnd: 146.83 });
  }
}
