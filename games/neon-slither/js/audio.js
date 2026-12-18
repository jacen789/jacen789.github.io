/**
 * 《星脉巨蛇 · NEON SLITHER》零泄漏、Node 安全 WebAudio 程序化音效合成器
 * - 吞噬光球：清脆马林巴晶体音，随连吃 combo 沿五声音阶顺滑爬升
 * - 超频冲刺：低频滤波涡轮持续嗡鸣，平滑淡入淡出无爆音
 * - 截杀宿敌：次低频爆裂重击 + 能量碎屑噪声 + 连杀凯旋和弦
 * - 登顶王冠 / 阵亡坍缩 / UI 金属反馈音
 */

const MARIMBA_SCALE_HZ = [
  523.25, 587.33, 659.25, 783.99, 880.0,
  1046.5, 1174.66, 1318.51, 1567.98, 1760.0,
  2093.0, 2349.32,
];

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export class NeonSlitherAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this._noiseBuffer = null;
    this._last = Object.create(null);

    // 持久涡轮冲刺通道（按需唤醒，零节点泄漏）
    this._boostGain = null;
    this._boostOscA = null;
    this._boostOscB = null;
    this._boostFilter = null;
    this._boosting = false;
  }

  isMuted() {
    return this.muted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.36, this.ctx.currentTime, 0.025);
    }
    if (this.muted) {
      this.setBoosting(false);
    }
  }

  toggleMuted() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  unlock() {
    this._ensure();
  }

  _ensure() {
    if (this.muted) return null;
    const AC = typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext);
    if (!AC) return null;
    if (!this.ctx) {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.36;
      this.master.connect(this.ctx.destination);
      this._noiseBuffer = this._createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _createNoiseBuffer(ctx) {
    const len = Math.floor(ctx.sampleRate * 0.32);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  _throttle(key, minMs) {
    const t = nowMs();
    if (t - (this._last[key] || 0) < minMs) return false;
    this._last[key] = t;
    return true;
  }

  _tone({ freq, endFreq = freq, dur = 0.12, type = 'sine', peak = 0.12, delay = 0, attack = 0.005 }) {
    const ctx = this._ensure();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(28, freq), start);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(28, endFreq), start + dur);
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
        /* ignore cleanup race */
      }
    };
    osc.start(start);
    osc.stop(start + dur + 0.025);
  }

  _noise({ dur = 0.16, peak = 0.09, filterFreq = 1100, q = 1.2, delay = 0 }) {
    const ctx = this._ensure();
    if (!ctx || !this._noiseBuffer) return;
    const start = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, start);
    filter.Q.setValueAtTime(q, start);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.onended = () => {
      try {
        src.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {
        /* ignore cleanup race */
      }
    };
    src.start(start);
    src.stop(start + dur + 0.02);
  }

  _ensureBoostChannel(ctx) {
    if (this._boostGain) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    filter.Q.value = 2.4;

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 84;

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = 126.5;

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);

    oscA.start();
    oscB.start();

    this._boostFilter = filter;
    this._boostGain = gain;
    this._boostOscA = oscA;
    this._boostOscB = oscB;
  }

  setBoosting(active) {
    const next = Boolean(active) && !this.muted;
    if (next === this._boosting) return;
    this._boosting = next;

    if (!next) {
      if (this._boostGain && this.ctx) {
        const t = this.ctx.currentTime;
        this._boostGain.gain.setTargetAtTime(0.0001, t, 0.045);
        this._boostFilter.frequency.setTargetAtTime(220, t, 0.06);
      }
      return;
    }

    const ctx = this._ensure();
    if (!ctx) return;
    this._ensureBoostChannel(ctx);
    const t = ctx.currentTime;
    this._boostGain.gain.setTargetAtTime(0.085, t, 0.05);
    this._boostFilter.frequency.setTargetAtTime(520, t, 0.08);
    this._boostOscA.frequency.setTargetAtTime(98, t, 0.06);
    this._boostOscB.frequency.setTargetAtTime(147, t, 0.06);
  }

  playOrbPickup({ combo = 1, isDeathOrb = false } = {}) {
    if (this.muted) return;
    if (!this._throttle('orb', isDeathOrb ? 32 : 44)) return;
    const idx = Math.min(MARIMBA_SCALE_HZ.length - 1, Math.max(0, (combo - 1) % MARIMBA_SCALE_HZ.length));
    const base = MARIMBA_SCALE_HZ[idx];
    // 马林巴基频 + 轻盈四倍/二倍泛音晶体敲击
    this._tone({
      freq: base,
      endFreq: base * 1.03,
      dur: isDeathOrb ? 0.13 : 0.085,
      type: 'sine',
      peak: isDeathOrb ? 0.14 : 0.09,
      attack: 0.003,
    });
    this._tone({
      freq: base * 2,
      endFreq: base * 2.02,
      dur: isDeathOrb ? 0.08 : 0.05,
      type: 'triangle',
      peak: isDeathOrb ? 0.065 : 0.036,
      attack: 0.002,
    });
  }

  playKill({ isPlayerKill = true, killStreak = 1 } = {}) {
    if (this.muted) return;
    if (!this._throttle(isPlayerKill ? 'pkill' : 'nkill', 90)) return;

    if (!isPlayerKill) {
      // 远处宿敌爆裂的轻微低频回响
      this._tone({ freq: 120, endFreq: 42, dur: 0.18, type: 'sine', peak: 0.08 });
      return;
    }

    // 1. 强力次低频爆裂重击 + 金属能量碎屑噪声
    this._tone({ freq: 145, endFreq: 34, dur: 0.34, type: 'sine', peak: 0.28, attack: 0.004 });
    this._tone({ freq: 210, endFreq: 68, dur: 0.22, type: 'triangle', peak: 0.16, attack: 0.004 });
    this._noise({ dur: 0.24, peak: 0.14, filterFreq: 980, q: 0.9 });

    // 2. 凯旋铜管晶体和弦（随连杀升高音阶）
    const shift = Math.min(4, Math.max(0, killStreak - 1));
    const chord = [523.25, 659.25, 783.99, 1046.5];
    const pitchMul = Math.pow(1.06, shift);
    for (let i = 0; i < chord.length; i++) {
      this._tone({
        freq: chord[i] * pitchMul,
        endFreq: chord[i] * pitchMul * 1.01,
        dur: 0.24,
        type: i === 0 ? 'triangle' : 'sine',
        peak: 0.11,
        delay: 0.04 + i * 0.052,
        attack: 0.006,
      });
    }
  }

  playCrownClaim() {
    if (this.muted) return;
    if (!this._throttle('crown', 600)) return;
    const notes = [587.33, 880.0, 1174.66, 1760.0];
    for (let i = 0; i < notes.length; i++) {
      this._tone({
        freq: notes[i],
        dur: 0.3,
        type: 'triangle',
        peak: 0.11,
        delay: i * 0.07,
        attack: 0.006,
      });
    }
  }

  playDeath() {
    this.setBoosting(false);
    if (this.muted) return;
    this._tone({ freq: 220, endFreq: 38, dur: 0.52, type: 'sawtooth', peak: 0.2, attack: 0.006 });
    this._tone({ freq: 140, endFreq: 32, dur: 0.58, type: 'sine', peak: 0.24, attack: 0.006 });
    this._noise({ dur: 0.32, peak: 0.14, filterFreq: 680, q: 0.8 });
  }

  playUiClick() {
    if (this.muted) return;
    if (!this._throttle('ui', 40)) return;
    this._tone({ freq: 720, endFreq: 960, dur: 0.055, type: 'triangle', peak: 0.07, attack: 0.002 });
  }
}
