import { Synth } from '../../../shared/synth.js';

export class DiceForgeAudio extends Synth {
  constructor() {
    super({ gain: 0.55 });
  }

  roll(count = 4) {
    if (!this.throttle('roll', 90) || !this.ensure()) return;
    const hits = Math.min(7, Math.max(3, count + 2));
    for (let i = 0; i < hits; i += 1) {
      const delay = i * 0.042 + (i % 2) * 0.01;
      const pitch = 680 + ((i * 197) % 520);
      this.noise({ filterType: 'bandpass', filterFreq: pitch * 2.2, q: 3.5, delay, dur: 0.036, gain: 0.13 });
      this.tone({ type: 'triangle', freq: pitch, endFreq: pitch * 0.62, delay, dur: 0.045, gain: 0.08 });
    }
  }

  select() {
    if (!this.throttle('select', 40)) return;
    this.tone({ type: 'sine', freq: 620, endFreq: 860, dur: 0.055, gain: 0.07 });
  }

  slot() {
    if (!this.throttle('slot', 45)) return;
    this.tone({ type: 'triangle', freq: 320, endFreq: 560, dur: 0.07, gain: 0.11 });
    this.noise({ filterType: 'highpass', filterFreq: 2400, q: 1.5, delay: 0.01, dur: 0.03, gain: 0.06 });
  }

  slash() {
    if (!this.throttle('slash', 50)) return;
    this.noise({ filterType: 'bandpass', filterFreq: 2100, q: 1.2, dur: 0.13, gain: 0.15 });
    this.tone({ type: 'sawtooth', freq: 520, endFreq: 140, dur: 0.14, gain: 0.09 });
  }

  heavy() {
    if (!this.throttle('heavy', 60)) return;
    this.tone({ type: 'sawtooth', freq: 185, endFreq: 52, dur: 0.28, gain: 0.16 });
    this.noise({ filterType: 'lowpass', filterFreq: 900, q: 0.9, dur: 0.22, gain: 0.18 });
    this.tone({ type: 'triangle', freq: 420, endFreq: 110, delay: 0.03, dur: 0.18, gain: 0.09 });
  }

  shield() {
    if (!this.throttle('shield', 50)) return;
    this.tone({ type: 'triangle', freq: 440, endFreq: 520, dur: 0.16, gain: 0.11 });
    this.tone({ type: 'sine', freq: 880, endFreq: 1120, delay: 0.025, dur: 0.18, gain: 0.08 });
  }

  heal() {
    if (!this.throttle('heal', 80)) return;
    this.arp([523.25, 659.25, 783.99], { type: 'sine', dur: 0.22, gain: 0.085, step: 0.055 });
  }

  fire() {
    if (!this.throttle('fire', 55)) return;
    this.noise({ filterType: 'bandpass', filterFreq: 1100, q: 0.8, dur: 0.24, gain: 0.16 });
    this.tone({ type: 'sawtooth', freq: 280, endFreq: 660, dur: 0.18, gain: 0.07 });
    this.tone({ type: 'sine', freq: 720, endFreq: 420, delay: 0.06, dur: 0.16, gain: 0.06 });
  }

  poison() {
    if (!this.throttle('poison', 55)) return;
    this.tone({ type: 'sine', freq: 340, endFreq: 520, dur: 0.09, gain: 0.09 });
    this.tone({ type: 'sine', freq: 490, endFreq: 260, delay: 0.07, dur: 0.14, gain: 0.08 });
  }

  frost() {
    if (!this.throttle('frost', 55)) return;
    this.tone({ type: 'sine', freq: 1180, endFreq: 1560, dur: 0.14, gain: 0.07 });
    this.tone({ type: 'triangle', freq: 1560, endFreq: 1040, delay: 0.04, dur: 0.16, gain: 0.06 });
  }

  unlockChain() {
    if (!this.throttle('unlockChain', 60)) return;
    this.noise({ filterType: 'highpass', filterFreq: 3200, q: 2.2, dur: 0.09, gain: 0.13 });
    this.tone({ type: 'triangle', freq: 920, endFreq: 1320, delay: 0.02, dur: 0.11, gain: 0.09 });
  }

  enemyHit(blockedAll = false) {
    if (!this.throttle('enemyHit', 65)) return;
    if (blockedAll) {
      this.tone({ type: 'triangle', freq: 580, endFreq: 420, dur: 0.12, gain: 0.11 });
      this.tone({ type: 'sine', freq: 980, endFreq: 860, delay: 0.015, dur: 0.12, gain: 0.07 });
    } else {
      this.tone({ type: 'sawtooth', freq: 160, endFreq: 58, dur: 0.2, gain: 0.15 });
      this.noise({ filterType: 'lowpass', filterFreq: 720, q: 1.0, dur: 0.14, gain: 0.14 });
    }
  }

  bossPhase2() {
    if (!this.throttle('bossPhase2', 200)) return;
    this.tone({ type: 'sawtooth', freq: 146.83, endFreq: 73.42, dur: 0.42, gain: 0.16, filterType: 'lowpass', filterFreq: 520 });
    this.noise({ filterType: 'bandpass', filterFreq: 860, q: 1.1, delay: 0.04, dur: 0.34, gain: 0.15 });
    this.arp([220, 207.65, 196], { type: 'triangle', delay: 0.1, dur: 0.28, gain: 0.11, step: 0.09 });
  }

  limitBreak() {
    [392, 493.88, 587.33, 783.99].forEach((f, i) => {
      this.tone({ type: 'triangle', freq: f, endFreq: f * 1.02, delay: i * 0.055, dur: 0.28, gain: 0.11 });
    });
    this.noise({ filterType: 'bandpass', filterFreq: 1600, q: 1.0, delay: 0.08, dur: 0.26, gain: 0.11 });
  }

  campfire() {
    this.arp([329.63, 392.0, 493.88, 659.25], { type: 'sine', dur: 0.34, gain: 0.08, step: 0.07 });
  }

  forge() {
    this.tone({ type: 'triangle', freq: 1046.5, endFreq: 987.77, dur: 0.24, gain: 0.12 });
    this.tone({ type: 'sine', freq: 2093, endFreq: 1975, dur: 0.2, gain: 0.06 });
    this.tone({ type: 'triangle', freq: 1318.5, endFreq: 1396.9, delay: 0.14, dur: 0.34, gain: 0.13 });
    this.tone({ type: 'sine', freq: 2637, delay: 0.14, dur: 0.28, gain: 0.06 });
  }

  relic() {
    this.arp([523.25, 659.25, 783.99, 1046.5], { type: 'triangle', dur: 0.26, gain: 0.1, step: 0.065 });
  }

  victory() {
    this.arp([392.0, 523.25, 659.25, 783.99, 1046.5], { type: 'triangle', dur: 0.38, gain: 0.11, step: 0.085 });
  }

  defeat() {
    [293.66, 261.63, 220.0, 164.81].forEach((f, i) => {
      this.tone({ type: 'sawtooth', freq: f, endFreq: f * 0.94, delay: i * 0.12, dur: 0.32, gain: 0.07 });
    });
  }
}
