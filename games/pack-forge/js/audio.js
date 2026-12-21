import { Synth } from '../../../shared/synth.js';

export class PackForgeAudio extends Synth {
  constructor() {
    super({ gain: 0.55 });
  }

  playPickup() {
    this.tone({ type: 'triangle', freq: 420, endFreq: 660, dur: 0.06, gain: 0.07 });
  }

  playSnap(synergyLit = false) {
    this.tone({ type: 'sine', freq: 185, endFreq: 74, dur: 0.08, gain: 0.14, attack: 0.003 });
    this.noise({ dur: 0.045, gain: 0.06, filterFreq: 1650, filterType: 'bandpass' });
    if (synergyLit) {
      this.tone({ type: 'triangle', freq: 784, endFreq: 1046, dur: 0.11, gain: 0.075, delay: 0.03 });
    }
  }

  playRotate() {
    this.tone({ type: 'triangle', freq: 620, endFreq: 860, dur: 0.055, gain: 0.06 });
  }

  playExpand() {
    this.tone({ type: 'sine', freq: 330, endFreq: 495, dur: 0.12, gain: 0.1 });
    this.tone({ type: 'triangle', freq: 495, endFreq: 740, dur: 0.15, gain: 0.09, delay: 0.07 });
  }

  playBuy() {
    this.tone({ type: 'triangle', freq: 587, endFreq: 880, dur: 0.08, gain: 0.08 });
    this.tone({ type: 'sine', freq: 880, endFreq: 1175, dur: 0.1, gain: 0.07, delay: 0.055 });
  }

  playSell() {
    this.tone({ type: 'triangle', freq: 680, endFreq: 520, dur: 0.08, gain: 0.07 });
    this.tone({ type: 'sine', freq: 920, endFreq: 1080, dur: 0.09, gain: 0.06, delay: 0.05 });
  }

  playReroll() {
    this.tone({ type: 'sine', freq: 340, endFreq: 560, dur: 0.07, gain: 0.065 });
    this.tone({ type: 'sine', freq: 460, endFreq: 720, dur: 0.07, gain: 0.06, delay: 0.045 });
  }

  playError() {
    this.tone({ type: 'sawtooth', freq: 190, endFreq: 120, dur: 0.11, gain: 0.07 });
  }

  playForge() {
    this.arp([523.25, 659.25, 783.99], { type: 'triangle', dur: 0.3, gain: 0.105, step: 0.07 });
    this.tone({ type: 'sine', freq: 1046.5, endFreq: 1318.5, dur: 0.38, gain: 0.09, delay: 0.2 });
    this.noise({ dur: 0.12, gain: 0.05, delay: 0.02, filterFreq: 2400, filterType: 'highpass' });
  }

  playHit(isCrit = false, isEnergy = false) {
    if (!this.throttle(isCrit ? 'crit' : 'hit', isCrit ? 65 : 55)) return;
    if (isCrit) {
      this.tone({ type: 'sawtooth', freq: 880, endFreq: 220, dur: 0.15, gain: 0.095 });
      this.tone({ type: 'sine', freq: 1320, endFreq: 660, dur: 0.14, gain: 0.08, delay: 0.02 });
      this.noise({ dur: 0.1, gain: 0.08, filterFreq: 1400, filterType: 'bandpass' });
      return;
    }
    if (isEnergy) {
      this.tone({ type: 'sawtooth', freq: 760, endFreq: 310, dur: 0.09, gain: 0.055 });
    } else {
      this.tone({ type: 'triangle', freq: 260, endFreq: 95, dur: 0.08, gain: 0.075 });
      this.noise({ dur: 0.05, gain: 0.045, filterFreq: 1100, filterType: 'bandpass' });
    }
  }

  playShield() {
    if (!this.throttle('shield', 75)) return;
    this.tone({ type: 'sine', freq: 360, endFreq: 520, dur: 0.09, gain: 0.065 });
  }

  playHeal() {
    if (!this.throttle('heal', 85)) return;
    this.tone({ type: 'sine', freq: 520, endFreq: 780, dur: 0.11, gain: 0.055 });
  }

  playStatus(kind = 'burn') {
    if (!this.throttle('status', 95)) return;
    if (kind === 'frost') {
      this.tone({ type: 'sine', freq: 920, endFreq: 620, dur: 0.08, gain: 0.045 });
    } else if (kind === 'poison') {
      this.tone({ type: 'triangle', freq: 310, endFreq: 210, dur: 0.09, gain: 0.045 });
    } else {
      this.noise({ dur: 0.06, gain: 0.04, filterFreq: 1800, filterType: 'bandpass' });
    }
  }

  playVictory() {
    this.arp([523.25, 659.25, 783.99, 1046.5], { type: 'triangle', dur: 0.24, gain: 0.1, step: 0.085 });
  }

  playDefeat() {
    this.arp([392, 349.23, 293.66, 220], { type: 'sawtooth', dur: 0.22, gain: 0.07, step: 0.095 });
  }
}
