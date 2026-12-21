import { Synth } from '../../../shared/synth.js';

export class SpireAudio extends Synth {
  constructor() {
    super({ gain: 0.55 });
  }

  playSelect() {
    if (!this.throttle('select', 40)) return;
    this.tone({ type: 'triangle', freq: 520, endFreq: 720, dur: 0.055, gain: 0.06 });
  }

  playCardDraw() {
    if (!this.throttle('cardDraw', 50)) return;
    this.noise({ dur: 0.075, gain: 0.06, filterFreq: 2100, filterType: 'bandpass' });
    this.tone({ type: 'sine', freq: 420, endFreq: 680, dur: 0.06, gain: 0.04 });
  }

  playMulligan() {
    if (!this.throttle('mulligan', 70)) return;
    this.noise({ dur: 0.09, gain: 0.07, filterFreq: 1800, filterType: 'bandpass' });
    this.tone({ type: 'triangle', freq: 380, endFreq: 760, dur: 0.12, gain: 0.075 });
    this.tone({ type: 'sine', freq: 620, endFreq: 930, dur: 0.1, gain: 0.06, delay: 0.06 });
  }

  playAttack() {
    if (!this.throttle('attack', 45)) return;
    this.noise({ dur: 0.11, gain: 0.1, filterFreq: 1500, filterType: 'bandpass' });
    this.tone({ type: 'sawtooth', freq: 240, endFreq: 92, dur: 0.12, gain: 0.09 });
  }

  playHeavyHit() {
    if (!this.throttle('heavyHit', 60)) return;
    this.tone({ type: 'sine', freq: 140, endFreq: 42, dur: 0.22, gain: 0.16, attack: 0.004 });
    this.tone({ type: 'sawtooth', freq: 290, endFreq: 68, dur: 0.18, gain: 0.11 });
    this.noise({ dur: 0.16, gain: 0.12, filterFreq: 640, filterType: 'lowpass' });
  }

  playShield() {
    if (!this.throttle('shield', 50)) return;
    this.tone({ type: 'triangle', freq: 320, endFreq: 540, dur: 0.14, gain: 0.1 });
    this.tone({ type: 'sine', freq: 640, endFreq: 860, dur: 0.16, gain: 0.07, delay: 0.04 });
  }

  playPower() {
    if (!this.throttle('power', 70)) return;
    this.tone({ type: 'triangle', freq: 280, endFreq: 560, dur: 0.22, gain: 0.09 });
    this.tone({ type: 'sine', freq: 420, endFreq: 840, dur: 0.26, gain: 0.08, delay: 0.08 });
    this.tone({ type: 'sine', freq: 630, endFreq: 1120, dur: 0.25, gain: 0.06, delay: 0.15 });
  }

  playPoison() {
    if (!this.throttle('poison', 55)) return;
    this.noise({ dur: 0.17, gain: 0.075, filterFreq: 2600, filterType: 'highpass' });
    this.tone({ type: 'sine', freq: 520, endFreq: 260, dur: 0.16, gain: 0.05 });
  }

  playZap() {
    if (!this.throttle('zap', 45)) return;
    this.tone({ type: 'sawtooth', freq: 880, endFreq: 220, dur: 0.11, gain: 0.08 });
    this.tone({ type: 'square', freq: 640, endFreq: 1240, dur: 0.08, gain: 0.05, delay: 0.03 });
  }

  playEnemyHit() {
    if (!this.throttle('enemyHit', 55)) return;
    this.tone({ type: 'sawtooth', freq: 165, endFreq: 55, dur: 0.18, gain: 0.13, attack: 0.005 });
    this.noise({ dur: 0.12, gain: 0.09, filterFreq: 480, filterType: 'lowpass' });
  }

  playRelic() {
    if (!this.throttle('relic', 70)) return;
    this.tone({ type: 'sine', freq: 523.25, dur: 0.16, gain: 0.09 });
    this.tone({ type: 'sine', freq: 659.25, dur: 0.18, gain: 0.09, delay: 0.08 });
    this.tone({ type: 'triangle', freq: 1046.5, dur: 0.28, gain: 0.09, delay: 0.16 });
  }

  playForge() {
    if (!this.throttle('forge', 80)) return;
    this.tone({ type: 'triangle', freq: 920, endFreq: 460, dur: 0.24, gain: 0.11, attack: 0.003 });
    this.tone({ type: 'sine', freq: 1380, endFreq: 1100, dur: 0.3, gain: 0.07, delay: 0.02 });
    this.noise({ dur: 0.08, gain: 0.08, filterFreq: 3000, filterType: 'highpass' });
  }

  playCoin() {
    if (!this.throttle('coin', 50)) return;
    this.tone({ type: 'sine', freq: 987.77, dur: 0.09, gain: 0.08 });
    this.tone({ type: 'sine', freq: 1318.51, dur: 0.14, gain: 0.08, delay: 0.065 });
  }

  playBossRoar() {
    if (!this.throttle('bossRoar', 180)) return;
    this.tone({ type: 'sawtooth', freq: 98, endFreq: 54, dur: 0.45, gain: 0.14 });
    this.tone({ type: 'triangle', freq: 146, endFreq: 73, dur: 0.4, gain: 0.1, delay: 0.05 });
    this.noise({ dur: 0.35, gain: 0.09, filterFreq: 380, filterType: 'lowpass' });
  }

  playVictory() {
    this.arp([523.25, 659.25, 783.99, 1046.5], { type: 'triangle', dur: 0.28, gain: 0.095, step: 0.095 });
  }

  playDefeat() {
    this.arp([392.0, 349.23, 311.13, 246.94], { type: 'sawtooth', dur: 0.32, gain: 0.08, step: 0.12 });
  }
}
