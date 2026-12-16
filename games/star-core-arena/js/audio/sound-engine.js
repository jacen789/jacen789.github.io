import { FX_PALETTE, RAINBOW } from '../core/constants.js';

// 4-Bar Dm - Bb - F - C progression (16th-note grid, 64 steps)
const BGM_CHORDS = [
  { bass: 146.83, arp: [293.66, 349.23, 440.0, 587.33] },
  { bass: 116.54, arp: [233.08, 293.66, 349.23, 466.16] },
  { bass: 174.61, arp: [349.23, 440.0, 523.25, 698.46] },
  { bass: 130.81, arp: [261.63, 329.63, 392.0, 523.25] },
];

const BGM_MELODY = [
  587.33, 0, 0, 698.46, 0, 0, 659.25, 0, 587.33, 0, 523.25, 0, 440.0, 0, 0, 0,
  466.16, 0, 0, 587.33, 0, 0, 523.25, 0, 466.16, 0, 440.0, 0, 349.23, 0, 0, 0,
  523.25, 0, 0, 698.46, 0, 0, 659.25, 0, 587.33, 0, 698.46, 0, 880.0, 0, 0, 0,
  783.99, 0, 0, 659.25, 0, 0, 587.33, 0, 523.25, 0, 587.33, 0, 659.25, 0, 0, 0,
];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.bgmEnabled = true;

    this._sfxBus = null;
    this._sfxCompressor = null;
    this._bgmGain = null;
    this._bgmFilter = null;
    this._noiseBuffer = null;
    this._emberNoiseBuffer = null;
    this._iosUnlocked = false;
    this._lastExplosionAt = -1;
    this._lastArrowAt = -1;

    this._bgmTimer = null;
    this._bgmWanted = false;
    this._bgmStep = 0;
    this._bgmNextTime = 0;
    this._bgmDanger = false;
    this._bgmBoosting = false;
  }

  _ensureGraph() {
    if (!this.ctx) return;
    if (!this._sfxBus) {
      const sfxGain = this.ctx.createGain();
      sfxGain.gain.value = 1.0;
      if (typeof this.ctx.createDynamicsCompressor === 'function') {
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -12;
        comp.knee.value = 12;
        comp.ratio.value = 6;
        comp.attack.value = 0.004;
        comp.release.value = 0.12;
        sfxGain.connect(comp);
        comp.connect(this.ctx.destination);
        this._sfxCompressor = comp;
      } else {
        sfxGain.connect(this.ctx.destination);
      }
      this._sfxBus = sfxGain;
    }
    if (!this._bgmFilter || !this._bgmGain) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = this._bgmDanger ? 2300 : 1900;
      filter.Q.value = 0.7;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      filter.connect(gain);
      gain.connect(this.ctx.destination);
      this._bgmFilter = filter;
      this._bgmGain = gain;
    }
    if (!this._noiseBuffer) {
      const sampleRate = this.ctx.sampleRate || 44100;
      const len = Math.floor(sampleRate * 0.08);
      const buf = this.ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this._noiseBuffer = buf;
    }
    if (!this._emberNoiseBuffer) {
      const sampleRate = this.ctx.sampleRate || 44100;
      const len = Math.floor(sampleRate * 0.14);
      const buf = this.ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.4);
      }
      this._emberNoiseBuffer = buf;
    }
  }

  _getSfxDestination() {
    this._ensureGraph();
    return this._sfxBus || this.ctx?.destination;
  }

  unlock() {
    if (!this.enabled && !this.bgmEnabled) return;
    try {
      if (!this.ctx && typeof window !== 'undefined') {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (!this.ctx) return;
      this._ensureGraph();

      if (this.ctx.state !== 'running' && typeof this.ctx.resume === 'function') {
        const p = this.ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }

      if (!this._iosUnlocked) {
        this._iosUnlocked = true;
        const silentBuf = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(this.ctx.destination);
        src.start(0);
      }
    } catch (_) {}
  }

  setEnabled(val) {
    this.enabled = Boolean(val);
    return this.enabled;
  }

  toggle() {
    this.enabled = !this.enabled;
    return this.enabled;
  }

  setBGMEnabled(val) {
    this.bgmEnabled = Boolean(val);
    if (!this.bgmEnabled) {
      const wasWanted = this._bgmWanted;
      this.stopBGM(0.12);
      this._bgmWanted = wasWanted;
    } else if (this._bgmWanted) {
      this.startBGM();
    }
    return this.bgmEnabled;
  }

  toggleBGM() {
    return this.setBGMEnabled(!this.bgmEnabled);
  }

  setBGMMood({ danger = false, boosting = false } = {}) {
    const nextDanger = Boolean(danger);
    const nextBoosting = Boolean(boosting);
    if (nextDanger === this._bgmDanger && nextBoosting === this._bgmBoosting) return;
    this._bgmDanger = nextDanger;
    this._bgmBoosting = nextBoosting;

    if (this.ctx && this._bgmFilter) {
      try {
        const targetFreq = (nextDanger ? 2300 : 1900) + (nextBoosting ? 450 : 0);
        this._bgmFilter.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.08);
      } catch (_) {}
    }
  }

  startBGM() {
    this._bgmWanted = true;
    if (!this.bgmEnabled) return;
    this.unlock();
    if (!this.ctx) return;
    this._ensureGraph();

    try {
      const now = this.ctx.currentTime;
      this._bgmGain.gain.cancelScheduledValues(now);
      this._bgmGain.gain.setValueAtTime(Math.max(0.0001, this._bgmGain.gain.value), now);
      this._bgmGain.gain.linearRampToValueAtTime(0.55, now + 0.25);
    } catch (_) {}

    if (this._bgmTimer) return;
    this._bgmNextTime = this.ctx.currentTime + 0.05;
    this._bgmTimer = setInterval(() => this._tickBGM(), 50);
  }

  stopBGM(fadeSec = 0.16) {
    this._bgmWanted = false;
    if (this._bgmTimer) {
      clearInterval(this._bgmTimer);
      this._bgmTimer = null;
    }
    if (this.ctx && this._bgmGain) {
      try {
        const now = this.ctx.currentTime;
        this._bgmGain.gain.cancelScheduledValues(now);
        this._bgmGain.gain.setValueAtTime(Math.max(0.0001, this._bgmGain.gain.value), now);
        this._bgmGain.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.04, fadeSec));
      } catch (_) {}
    }
  }

  pauseForHidden() {
    this._hiddenPaused = true;
    if (this._bgmTimer) {
      clearInterval(this._bgmTimer);
      this._bgmTimer = null;
    }
    if (this.ctx && typeof this.ctx.suspend === 'function' && this.ctx.state === 'running') {
      try {
        Promise.resolve(this.ctx.suspend()).catch(() => {});
      } catch (_) {}
    }
  }

  resumeFromHidden() {
    if (!this._hiddenPaused) return;
    this._hiddenPaused = false;
    if (!this.ctx) return;
    if (
      typeof this.ctx.resume === 'function' &&
      this.ctx.state === 'suspended' &&
      (this.enabled || (this.bgmEnabled && this._bgmWanted))
    ) {
      try {
        Promise.resolve(this.ctx.resume()).catch(() => {});
      } catch (_) {}
    }
    if (this.bgmEnabled && this._bgmWanted && !this._bgmTimer) {
      this._ensureGraph();
      try {
        const now = this.ctx.currentTime;
        this._bgmGain.gain.cancelScheduledValues(now);
        this._bgmGain.gain.setValueAtTime(Math.max(0.0001, this._bgmGain.gain.value), now);
        this._bgmGain.gain.linearRampToValueAtTime(0.55, now + 0.18);
      } catch (_) {}
      this._bgmNextTime = this.ctx.currentTime + 0.05;
      this._bgmTimer = setInterval(() => this._tickBGM(), 50);
    }
  }

  _canPlaySfx() {
    return Boolean(this.enabled && this.ctx && (!this.ctx.state || this.ctx.state === 'running'));
  }

  _tickBGM() {
    if (!this._bgmWanted || !this.bgmEnabled || !this.ctx || !this._bgmFilter) return;
    if (this.ctx.state !== 'running') return;

    const bpm = (this._bgmDanger ? 124 : 116) + (this._bgmBoosting ? 6 : 0);
    const stepDur = 60 / bpm / 4;
    const horizon = this.ctx.currentTime + 0.14;

    if (this._bgmNextTime < this.ctx.currentTime - 0.2) {
      this._bgmNextTime = this.ctx.currentTime + 0.02;
    }

    while (this._bgmNextTime < horizon) {
      this._scheduleBGMStep(this._bgmStep, this._bgmNextTime, stepDur);
      this._bgmStep = (this._bgmStep + 1) % 64;
      this._bgmNextTime += stepDur;
    }
  }

  _scheduleBGMStep(step, time, stepDur) {
    const bar = Math.floor(step / 16);
    const beatStep = step % 16;
    const chord = BGM_CHORDS[bar];

    if (step % 2 === 0) {
      const oct = beatStep === 6 || beatStep === 14 ? 2 : 1;
      this._playBGMNote(chord.bass * oct, time, stepDur * 1.65, 'triangle', 0.11);
    }

    const arpFreq = chord.arp[step % chord.arp.length];
    this._playBGMNote(arpFreq, time, stepDur * 0.9, 'sine', 0.045);

    const melFreq = BGM_MELODY[step];
    if (melFreq > 0) {
      this._playBGMNote(melFreq, time, stepDur * 2.2, 'triangle', 0.068);
    }

    if (beatStep % 4 === 0) {
      this._playBGMKick(time);
    }
    if (beatStep % 4 === 2 || (this._bgmDanger && beatStep % 2 === 1)) {
      this._playBGMHat(time, beatStep % 4 === 2 ? 0.026 : 0.013);
    }
  }

  _playBGMNote(freq, time, duration, type, volume) {
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, time);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(volume, time + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
      osc.connect(gain);
      gain.connect(this._bgmFilter);
      osc.start(time);
      osc.stop(time + duration + 0.02);
    } catch (_) {}
  }

  _playBGMKick(time) {
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(128, time);
      osc.frequency.exponentialRampToValueAtTime(46, time + 0.09);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.16, time + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);
      osc.connect(gain);
      gain.connect(this._bgmFilter);
      osc.start(time);
      osc.stop(time + 0.13);
    } catch (_) {}
  }

  _playBGMHat(time, volume) {
    if (!this._noiseBuffer) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this._noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(6500, time);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(volume, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
      src.connect(hp);
      hp.connect(gain);
      gain.connect(this._bgmFilter);
      src.start(time);
      src.stop(time + 0.06);
    } catch (_) {}
  }

  playTone(freq, duration = 0.12, type = 'sine', volume = 0.12, slideTo = null, delay = 0) {
    if (!this.enabled || !this.ctx || (this.ctx.state && this.ctx.state !== 'running')) return;
    try {
      const dest = this._getSfxDestination();
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch (_) {}
  }

  playBoostStart() {
    if (!this._canPlaySfx()) return;
    this.playTone(360, 0.09, 'triangle', 0.08, 720);
  }

  playEat(color) {
    if (!this._canPlaySfx()) return;
    const base = color === RAINBOW ? 880 : (FX_PALETTE[color] || FX_PALETTE[0]).freq;
    this.playTone(base, 0.08, 'triangle', 0.1, base * 1.15);
  }

  playGhostSlay() {
    if (!this._canPlaySfx()) return;
    this.playTone(523.25, 0.12, 'square', 0.11, 783.99);
    this.playTone(783.99, 0.16, 'triangle', 0.14, 1046.5, 0.07);
    this.playTone(1046.5, 0.26, 'sine', 0.13, 1318.5, 0.14);
  }

  playVictory() {
    if (!this._canPlaySfx()) return;
    this.playTone(523.25, 0.14, 'triangle', 0.12);
    this.playTone(659.25, 0.16, 'triangle', 0.13, null, 0.08);
    this.playTone(783.99, 0.2, 'sine', 0.14, null, 0.16);
    this.playTone(1046.5, 0.36, 'sine', 0.15, 1174.66, 0.25);
  }

  playGameOver() {
    if (!this._canPlaySfx()) return;
    this.playTone(310, 0.22, 'sawtooth', 0.12, 220);
    this.playTone(215, 0.32, 'sawtooth', 0.11, 110, 0.14);
  }

  playPhaseShift() {
    if (!this._canPlaySfx()) return;
    this.playTone(760, 0.09, 'sawtooth', 0.11, 280);
    this.playTone(1240, 0.13, 'triangle', 0.08, 460, 0.02);
  }

  playSlashCut() {
    if (!this._canPlaySfx()) return;
    this.playTone(1180, 0.07, 'sawtooth', 0.12, 340);
    this.playTone(540, 0.11, 'triangle', 0.10, 180, 0.02);
  }

  playPhaseWarning() {
    if (!this._canPlaySfx()) return;
    this.playTone(880, 0.07, 'sine', 0.08, 660);
  }

  playExplosion(intensity = 1) {
    const volScale = Math.max(0, Math.min(1, Number.isFinite(intensity) ? intensity : 1));
    if (volScale < 0.08 || !this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this._lastExplosionAt < 0.14) return;
    this._lastExplosionAt = now;

    this.playTone(146.83, 0.18, 'sine', 0.068 * volScale, 58.27);
    this.playTone(293.66, 0.13, 'triangle', 0.036 * volScale, 146.83, 0.01);
    try {
      if (!this._emberNoiseBuffer) this._ensureGraph();
      if (!this._emberNoiseBuffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this._emberNoiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.1;
      filter.frequency.setValueAtTime(750, now);
      filter.frequency.exponentialRampToValueAtTime(260, now + 0.14);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.042 * volScale, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this._getSfxDestination());
      src.start(now);
      src.stop(now + 0.15);
    } catch (_) {}
  }

  playWarp() {
    if (!this._canPlaySfx()) return;
    this.playTone(260, 0.18, 'sine', 0.11, 980);
    this.playTone(390, 0.22, 'triangle', 0.08, 1280, 0.04);
  }

  playArrow() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this._lastArrowAt < 0.08) return;
    this._lastArrowAt = now;
    this.playTone(880, 0.06, 'triangle', 0.065, 523.25);
  }

  playSniper() {
    if (!this._canPlaySfx()) return;
    this.playTone(1174.66, 0.15, 'triangle', 0.085, 293.66);
    this.playTone(587.33, 0.12, 'sine', 0.055, 293.66, 0.015);
  }

  playMeteor() {
    if (!this._canPlaySfx()) return;
    this.playTone(120, 0.3, 'triangle', 0.15, 38);
    this.playTone(659.25, 0.16, 'sine', 0.1, 880, 0.04);
    this.playTone(987.77, 0.22, 'sine', 0.1, 1318.5, 0.1);
  }

  playGraze() {
    if (!this._canPlaySfx()) return;
    this.playTone(1180, 0.06, 'sine', 0.05, 1560);
  }

  playStreak(combo) {
    if (!this._canPlaySfx()) return;
    const base = combo >= 8 ? 659.25 : combo >= 5 ? 587.33 : 523.25;
    this.playTone(base, 0.1, 'triangle', 0.1);
    this.playTone(base * 1.25, 0.12, 'triangle', 0.1, null, 0.06);
    this.playTone(base * 1.5, 0.18, 'sine', 0.11, base * 2, 0.12);
  }

  playHit(isHeavy = false) {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - (this._lastHitAt || -1) < 0.07) return;
    this._lastHitAt = now;
    if (isHeavy) {
      this.playTone(142, 0.16, 'triangle', 0.13, 52);
      this.playTone(88, 0.14, 'sine', 0.11, 42);
      this.playTone(320, 0.09, 'sawtooth', 0.07, 110, 0.01);
    } else {
      this.playTone(230, 0.08, 'triangle', 0.09, 105);
    }
  }

  isBGMPlaying() {
    return Boolean(this._bgmWanted && this._bgmTimer);
  }

  playTurretLock() {
    if (!this._canPlaySfx()) return;
    this.playTone(880, 0.06, 'sawtooth', 0.085, 620);
    this.playTone(1046.5, 0.08, 'sine', 0.075, 740, 0.045);
  }

  playShutdown() {
    if (!this._canPlaySfx()) return;
    this.playTone(587.33, 0.12, 'triangle', 0.13, 880);
    this.playTone(880, 0.18, 'sine', 0.14, 1174.66, 0.08);
    this.playTone(1174.66, 0.28, 'sine', 0.15, 1567.98, 0.16);
  }

  playSpellblade() {
    if (!this._canPlaySfx()) return;
    this.playTone(987.77, 0.055, 'sine', 0.042, 1318.5);
  }

  playBossSpawn() {
    if (!this._canPlaySfx()) return;
    this.playTone(146.83, 0.28, 'triangle', 0.12, 98);
    this.playTone(440, 0.22, 'sine', 0.10, 587.33, 0.06);
    this.playTone(659.25, 0.30, 'triangle', 0.11, 880, 0.14);
  }

  playShieldBlock() {
    if (!this._canPlaySfx()) return;
    this.playTone(698.46, 0.11, 'sine', 0.10, 1046.5);
    this.playTone(1318.5, 0.16, 'triangle', 0.08, 1567.98, 0.03);
  }

  playHeal() {
    if (!this._canPlaySfx()) return;
    this.playTone(523.25, 0.10, 'sine', 0.085, 659.25);
    this.playTone(659.25, 0.13, 'triangle', 0.085, 783.99, 0.05);
  }

  playFrost() {
    if (!this._canPlaySfx()) return;
    this.playTone(1396.91, 0.13, 'sine', 0.085, 1760);
    this.playTone(1046.5, 0.16, 'triangle', 0.06, 698.46, 0.03);
  }

  playGhost() {
    if (!this._canPlaySfx()) return;
    this.playTone(440, 0.16, 'sine', 0.09, 180);
    this.playTone(660, 0.14, 'triangle', 0.06, 260, 0.02);
  }

  playDash() {
    if (!this._canPlaySfx()) return;
    this.playTone(340, 0.10, 'sine', 0.085, 780);
    this.playTone(640, 0.08, 'triangle', 0.055, 290, 0.02);
  }

  playPickup() {
    if (!this._canPlaySfx()) return;
    this.playTone(783.99, 0.08, 'sine', 0.08, 1046.5);
    this.playTone(1046.5, 0.11, 'triangle', 0.07, 1318.5, 0.045);
  }

  playSkillReady() {
    if (!this._canPlaySfx()) return;
    this.playTone(880, 0.05, 'sine', 0.048, null);
    this.playTone(1318.5, 0.07, 'sine', 0.055, null, 0.045);
  }

  playCancel() {
    if (!this._canPlaySfx()) return;
    this.playTone(420, 0.07, 'sine', 0.058, 240);
  }

  playFire() {
    if (!this._canPlaySfx()) return;
    this.playTone(195, 0.13, 'sawtooth', 0.075, 92);
    this.playTone(460, 0.09, 'triangle', 0.06, 180, 0.02);
  }

  playEmp() {
    if (!this._canPlaySfx()) return;
    this.playTone(920, 0.10, 'triangle', 0.08, 360);
    this.playTone(1480, 0.11, 'sine', 0.065, 620, 0.015);
  }

  playEvent(ev) {
    if (!ev) return;
    switch (ev) {
      case 'boost': this.playBoostStart(); break;
      case 'slay': this.playGhostSlay(); break;
      case 'victory': this.playVictory(); break;
      case 'gameover': this.playGameOver(); break;
      case 'cut':
      case 'slashCut': this.playSlashCut(); break;
      case 'phase':
      case 'phaseShift': this.playPhaseShift(); break;
      case 'warn': this.playPhaseWarning(); break;
      case 'warp': this.playWarp(); break;
      case 'arrow': this.playArrow(); break;
      case 'sniper': this.playSniper(); break;
      case 'meteor': this.playMeteor(); break;
      case 'graze': this.playGraze(); break;
      case 'hit': this.playHit(false); break;
      case 'hitHeavy': this.playHit(true); break;
      case 'turretLock': this.playTurretLock(); break;
      case 'shutdown': this.playShutdown(); break;
      case 'spellblade': this.playSpellblade(); break;
      case 'bossSpawn': this.playBossSpawn(); break;
      case 'shieldBlock': this.playShieldBlock(); break;
      case 'heal': this.playHeal(); break;
      case 'frost': this.playFrost(); break;
      case 'ghost': this.playGhost(); break;
      case 'dash': this.playDash(); break;
      case 'pickup': this.playPickup(); break;
      case 'skillReady': this.playSkillReady(); break;
      case 'cancel': this.playCancel(); break;
      case 'fire': this.playFire(); break;
      case 'emp': this.playEmp(); break;
      default: break;
    }
  }
}
