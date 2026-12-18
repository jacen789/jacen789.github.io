/**
 * 《星环幸存者 · ORBIT SURVIVOR》零泄漏 WebAudio 程序化音效合成器
 * - 连续拾取 XP 晶石触发五声音阶晶体上行连奏
 * - 全武器差异化脉冲、锯刃、导弹、震波、光矛与无人机音效
 * - 升级和弦、进化辉光、首领警报与黄金补给箱三连音效
 */

const PENTATONIC_HZ = [
  523.25, 587.33, 659.25, 783.99, 880.0,
  1046.5, 1174.66, 1318.51, 1567.98, 1760.0,
  2093.0, 2349.32,
];

function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

export class SurvivorAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this._last = Object.create(null);
    this._noiseBuffer = null;
  }

  isMuted() {
    return this.muted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.38, this.ctx.currentTime, 0.02);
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
      this.master.gain.value = 0.38;
      this.master.connect(this.ctx.destination);
      this._noiseBuffer = this._createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _createNoiseBuffer(ctx) {
    const length = Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _throttle(key, minGapMs) {
    const t = nowMs();
    if (t - (this._last[key] || 0) < minGapMs) return false;
    this._last[key] = t;
    return true;
  }

  _tone({ freq, endFreq = freq, dur = 0.14, type = 'sine', peak = 0.12, delay = 0, attack = 0.006 }) {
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

  _noise({ dur = 0.1, peak = 0.08, filterFreq = 1400, q = 1.4, delay = 0 }) {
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
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.008);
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
        /* ignore */
      }
    };
    src.start(start);
    src.stop(start + dur + 0.02);
  }

  playXp(combo = 1, tier = 1) {
    if (!this._throttle('xp', 32)) return;
    const idx = Math.min(PENTATONIC_HZ.length - 1, Math.max(0, combo - 1));
    const base = PENTATONIC_HZ[idx] * (tier >= 3 ? 1.25 : 1);
    this._tone({ freq: Math.min(2800, base), endFreq: Math.min(3100, base * 1.06), dur: 0.12, type: 'triangle', peak: 0.11 });
    if (tier >= 2) {
      this._tone({ freq: Math.min(3200, base * 1.5), dur: 0.09, type: 'sine', peak: 0.055, delay: 0.02 });
    }
  }

  playBladeHit(evolved = false) {
    if (!this._throttle('blade', 55)) return;
    this._tone({
      freq: evolved ? 760 : 580,
      endFreq: evolved ? 1240 : 880,
      dur: 0.065,
      type: 'triangle',
      peak: 0.065,
    });
  }

  playArc(evolved = false) {
    if (!this._throttle('arc', 70)) return;
    this._tone({ freq: evolved ? 1480 : 1220, endFreq: 310, dur: 0.11, type: 'sawtooth', peak: 0.075 });
    this._noise({ dur: 0.075, peak: 0.06, filterFreq: evolved ? 3400 : 2500, q: 2.2 });
  }

  playMissile() {
    if (!this._throttle('missile', 90)) return;
    this._tone({ freq: 260, endFreq: 520, dur: 0.11, type: 'triangle', peak: 0.07 });
    this._noise({ dur: 0.09, peak: 0.045, filterFreq: 950, q: 1.2 });
  }

  playExplosion(heavy = false) {
    if (!this._throttle('boom', 65)) return;
    this._tone({ freq: heavy ? 135 : 165, endFreq: 36, dur: heavy ? 0.24 : 0.16, type: 'sine', peak: heavy ? 0.2 : 0.12 });
    this._noise({ dur: heavy ? 0.16 : 0.1, peak: heavy ? 0.08 : 0.05, filterFreq: 520, q: 0.9 });
  }

  playNova(evolved = false) {
    if (!this._throttle('nova', 110)) return;
    this._tone({ freq: evolved ? 220 : 185, endFreq: 42, dur: 0.32, type: 'sine', peak: 0.22 });
    this._tone({ freq: 440, endFreq: 880, dur: 0.22, type: 'triangle', peak: 0.075, delay: 0.02 });
  }

  playLance(evolved = false) {
    if (!this._throttle('lance', 95)) return;
    this._tone({ freq: 1580, endFreq: 190, dur: 0.24, type: 'sawtooth', peak: 0.095 });
    this._tone({ freq: 180, endFreq: 55, dur: 0.26, type: 'sine', peak: 0.18 });
    if (evolved) {
      this._noise({ dur: 0.22, peak: 0.07, filterFreq: 1800, q: 1.4 });
    }
  }

  playDroneShot() {
    if (!this._throttle('drone', 60)) return;
    this._tone({ freq: 980, endFreq: 540, dur: 0.055, type: 'square', peak: 0.038 });
  }

  playEnemyKill() {
    if (!this._throttle('kill', 44)) return;
    this._tone({ freq: 290, endFreq: 110, dur: 0.075, type: 'sine', peak: 0.075 });
  }

  playPlayerHit() {
    if (!this._throttle('hurt', 120)) return;
    this._tone({ freq: 165, endFreq: 52, dur: 0.24, type: 'sawtooth', peak: 0.17 });
    this._noise({ dur: 0.13, peak: 0.08, filterFreq: 420, q: 1.1 });
  }

  playLevelUp() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1174.66];
    notes.forEach((f, i) => {
      this._tone({ freq: f, dur: 0.34, type: 'triangle', peak: 0.12, delay: i * 0.055 });
    });
  }

  playEvolution() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((f, i) => {
      this._tone({ freq: f, dur: 0.42, type: 'triangle', peak: 0.13, delay: i * 0.05 });
      this._tone({ freq: f * 0.5, dur: 0.38, type: 'sine', peak: 0.07, delay: i * 0.05 });
    });
  }

  playBossAlert() {
    this._tone({ freq: 146.83, endFreq: 138.59, dur: 0.42, type: 'sawtooth', peak: 0.16, delay: 0 });
    this._tone({ freq: 110.0, endFreq: 98.0, dur: 0.46, type: 'sawtooth', peak: 0.17, delay: 0.26 });
    this._tone({ freq: 293.66, endFreq: 277.18, dur: 0.38, type: 'triangle', peak: 0.09, delay: 0.26 });
  }

  playChestJackpot() {
    const notes = [587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0];
    notes.forEach((f, i) => {
      this._tone({ freq: f, dur: 0.32, type: 'triangle', peak: 0.125, delay: i * 0.048 });
    });
  }

  playRepair() {
    this._tone({ freq: 523.25, endFreq: 783.99, dur: 0.16, type: 'sine', peak: 0.11 });
    this._tone({ freq: 783.99, endFreq: 1046.5, dur: 0.2, type: 'triangle', peak: 0.1, delay: 0.07 });
  }

  playMagnet() {
    this._tone({ freq: 340, endFreq: 1280, dur: 0.36, type: 'sine', peak: 0.13 });
    this._tone({ freq: 510, endFreq: 1920, dur: 0.34, type: 'triangle', peak: 0.07, delay: 0.04 });
  }

  playVictory() {
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    chord.forEach((f, i) => {
      this._tone({ freq: f, dur: 0.55, type: 'triangle', peak: 0.12, delay: i * 0.07 });
    });
  }

  playGameOver() {
    const notes = [392.0, 349.23, 293.66, 220.0];
    notes.forEach((f, i) => {
      this._tone({ freq: f, endFreq: f * 0.94, dur: 0.36, type: 'triangle', peak: 0.12, delay: i * 0.1 });
    });
  }

  handleEvents(events) {
    if (!events || events.length === 0) return;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'xp_pickup':
          this.playXp(ev.combo, ev.tier);
          break;
        case 'weapon_blade':
          this.playBladeHit(ev.evolved);
          break;
        case 'weapon_arc':
          this.playArc(ev.evolved);
          break;
        case 'weapon_missile':
          this.playMissile();
          break;
        case 'explosion':
          this.playExplosion(ev.heavy);
          break;
        case 'weapon_nova':
          this.playNova(ev.evolved);
          break;
        case 'weapon_lance':
          this.playLance(ev.evolved);
          break;
        case 'weapon_drone':
          this.playDroneShot();
          break;
        case 'enemy_kill':
          this.playEnemyKill();
          break;
        case 'player_hit':
          this.playPlayerHit();
          break;
        case 'levelup':
          this.playLevelUp();
          break;
        case 'weapon_evolved':
          this.playEvolution();
          break;
        case 'boss_spawn':
          this.playBossAlert();
          break;
        case 'boss_killed':
          this.playExplosion(true);
          break;
        case 'chest_jackpot':
          this.playChestJackpot();
          break;
        case 'pickup_repair':
          this.playRepair();
          break;
        case 'pickup_magnet':
          this.playMagnet();
          break;
        case 'victory':
          this.playVictory();
          break;
        case 'gameover':
          this.playGameOver();
          break;
        default:
          break;
      }
    }
  }

  dispose() {
    if (this.ctx) {
      try {
        this.ctx.close().catch(() => {});
      } catch {
        /* ignore */
      }
      this.ctx = null;
      this.master = null;
      this._noiseBuffer = null;
    }
  }
}
