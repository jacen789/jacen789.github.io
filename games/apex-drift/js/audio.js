/**
 * SUN CHASERS · Continuous Procedural Motorsport Synthesizer (extends shared/synth.js).
 * Zero external audio assets: synthesizes real-time speed-modulated engine harmonics,
 * slip-angle filtered tire screech, and pentatonic inner-apex chime chains.
 */

import { clamp } from '../../../shared/app-kit.js';
import { Synth } from '../../../shared/synth.js';

export class DriftAudio extends Synth {
  constructor() {
    super({ gain: 0.36 });
    this._continuous = null;
  }

  _ensureContinuous() {
    if (this._continuous || this.muted) return this._continuous;
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== 'running') return null;

    try {
      const now = ctx.currentTime;

      // 1. Dual-oscillator velvety GT synth engine drone
      const oscMain = ctx.createOscillator();
      const oscSub = ctx.createOscillator();
      const engineFilter = ctx.createBiquadFilter();
      const engineGain = ctx.createGain();
      oscMain.type = 'sawtooth';
      oscSub.type = 'triangle';
      oscMain.frequency.setValueAtTime(58, now);
      oscSub.frequency.setValueAtTime(29, now);
      engineFilter.type = 'lowpass';
      engineFilter.frequency.setValueAtTime(220, now);
      engineFilter.Q.value = 1.6;
      engineGain.gain.setValueAtTime(0.0001, now);
      oscMain.connect(engineFilter);
      oscSub.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(this.master);
      oscMain.start(now);
      oscSub.start(now);

      // 2. Looping filtered noise for slip-angle tire screech
      if (!this._noiseBuf || this._noiseBuf.sampleRate !== ctx.sampleRate) {
        const len = Math.max(1, Math.floor(ctx.sampleRate * 0.8));
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
        this._noiseBuf = buf;
      }
      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = this._noiseBuf;
      screechSrc.loop = true;
      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.setValueAtTime(1400, now);
      screechFilter.Q.value = 4.2;
      const screechGain = ctx.createGain();
      screechGain.gain.setValueAtTime(0.0001, now);
      screechSrc.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(this.master);
      screechSrc.start(now);

      this._continuous = {
        oscMain,
        oscSub,
        engineFilter,
        engineGain,
        screechSrc,
        screechFilter,
        screechGain,
      };
    } catch {
      this._continuous = null;
    }
    return this._continuous;
  }

  updateTelemetry(car, active = false) {
    if (!active || this.muted || !car || !this.ctx || this.ctx.state !== 'running') {
      this.silenceContinuous();
      return;
    }
    const nodes = this._ensureContinuous();
    if (!nodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const speedRatio = clamp(car.speed / 440, 0, 1.38);
    const nitroBoost = car.nitroActiveSec > 0 ? 1 : 0;

    // Engine pitch & lowpass filter open organically with velocity and nitro
    const baseFreq = 54 + speedRatio * 116 + nitroBoost * 36;
    const cutoff = 190 + speedRatio * 680 + nitroBoost * 340;
    const engVol = 0.032 + speedRatio * 0.052 + nitroBoost * 0.025;
    nodes.oscMain.frequency.setTargetAtTime(baseFreq, now, 0.04);
    nodes.oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);
    nodes.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.05);
    nodes.engineGain.gain.setTargetAtTime(engVol, now, 0.05);

    // Tire scrub / screech rises continuously with drift slip angle & tier
    const slip = clamp(Math.abs(car.slipAngle || 0), 0, 1.2);
    const screechIntensity = car.drifting && car.speed > 120
      ? clamp((slip * 1.45 + (car.driftTier || 1) * 0.14) * clamp(speedRatio, 0.35, 1.1), 0, 1)
      : 0;
    const screechFreq = 1280 + slip * 780 + (car.driftTier || 0) * 190;
    const screechVol = screechIntensity * 0.068;
    nodes.screechFilter.frequency.setTargetAtTime(screechFreq, now, 0.04);
    nodes.screechGain.gain.setTargetAtTime(Math.max(0.0001, screechVol), now, 0.04);
  }

  silenceContinuous() {
    if (!this._continuous || !this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      this._continuous.engineGain.gain.setTargetAtTime(0.0001, now, 0.025);
      this._continuous.screechGain.gain.setTargetAtTime(0.0001, now, 0.025);
    } catch {
      // Ignore disposed AudioContext race
    }
  }

  setMuted(muted) {
    const next = super.setMuted(muted);
    if (next) this.silenceContinuous();
    return next;
  }

  dispose() {
    if (this._continuous) {
      const n = this._continuous;
      this._continuous = null;
      for (const node of [n.oscMain, n.oscSub, n.screechSrc]) {
        try { node.stop(); } catch { /* ignore */ }
      }
      for (const node of [n.oscMain, n.oscSub, n.engineFilter, n.engineGain, n.screechSrc, n.screechFilter, n.screechGain]) {
        try { node.disconnect(); } catch { /* ignore */ }
      }
    }
    super.dispose();
  }

  playCountdown(n) {
    this.tone({ type: 'triangle', freq: n === 0 ? 880 : 440, dur: n === 0 ? 0.24 : 0.12, gain: 0.26 });
  }

  playDriftChirp(tier = 1) {
    if (!this.throttle('drift', 110)) return;
    this.noise({ dur: 0.08, gain: 0.07 + tier * 0.02, filterType: 'bandpass', filterFreq: 1600 + tier * 420 });
  }

  playApexClip(combo = 1) {
    const f1 = this.pentatonic(Math.max(0, combo - 1), 523.25);
    const f2 = this.pentatonic(Math.max(0, combo + 1), 523.25);
    this.arp([f1, f2], { step: 0.05, dur: 0.19, gain: 0.22, type: 'triangle' });
  }

  playSlingshot(tier = 1, chain = 1) {
    const lift = Math.min(4, Math.max(0, chain - 1)) * 45;
    this.tone({
      type: 'sawtooth',
      freq: 240 + tier * 60 + lift,
      endFreq: 560 + tier * 90 + lift * 1.4,
      dur: 0.19,
      gain: 0.2,
      filterType: 'lowpass',
      filterFreq: 1500,
    });
  }

  playNitro() {
    this.noise({ dur: 0.32, gain: 0.22, filterType: 'bandpass', filterFreq: 950 });
    this.tone({ type: 'sawtooth', freq: 180, endFreq: 480, dur: 0.28, gain: 0.22, filterType: 'lowpass', filterFreq: 1200 });
  }

  playWall() {
    if (!this.throttle('wall', 160)) return;
    this.tone({ type: 'sine', freq: 115, endFreq: 52, dur: 0.1, gain: 0.24 });
  }

  playLap(isFinish = false) {
    this.arp(isFinish ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880], {
      step: 0.08,
      dur: 0.22,
      gain: 0.24,
      type: 'triangle',
    });
  }

  playBoostPad() {
    if (!this.throttle('pad', 180)) return;
    this.tone({ type: 'sawtooth', freq: 260, endFreq: 760, dur: 0.22, gain: 0.19, filterType: 'lowpass', filterFreq: 1800 });
  }

  playItemPickup() {
    this.arp([659.25, 783.99, 1046.5], { step: 0.045, dur: 0.14, gain: 0.2, type: 'triangle' });
  }

  playItemUse(itemId) {
    if (itemId === 'turbo') {
      this.playNitro();
    } else if (itemId === 'shield') {
      this.arp([440, 659.25, 880], { step: 0.05, dur: 0.2, gain: 0.2, type: 'sine' });
    } else if (itemId === 'magnet') {
      this.arp([523.25, 659.25, 987.77, 1318.5], { step: 0.045, dur: 0.16, gain: 0.19, type: 'triangle' });
    } else if (itemId === 'missile') {
      this.tone({ type: 'sawtooth', freq: 780, endFreq: 210, dur: 0.24, gain: 0.22, filterType: 'bandpass', filterFreq: 1100 });
    } else if (itemId === 'oil') {
      this.tone({ type: 'sine', freq: 220, endFreq: 110, dur: 0.14, gain: 0.2 });
    }
  }

  playHit(blocked = false) {
    if (blocked) {
      this.tone({ type: 'triangle', freq: 920, endFreq: 520, dur: 0.16, gain: 0.22 });
    } else {
      this.noise({ dur: 0.18, gain: 0.2, filterType: 'lowpass', filterFreq: 720 });
      this.tone({ type: 'sine', freq: 160, endFreq: 48, dur: 0.22, gain: 0.26 });
    }
  }
}
