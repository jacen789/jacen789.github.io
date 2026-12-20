import { Synth } from '../../../shared/synth.js';

export class TacticalBreachAudio extends Synth {
  constructor() {
    super({ gain: 0.55 });
  }

  playSelect() {
    this.tone({ type: 'triangle', freq: 520, endFreq: 740, dur: 0.06, gain: 0.07 });
  }

  playStep() {
    this.tone({ type: 'sine', freq: 118, endFreq: 48, dur: 0.13, gain: 0.16, attack: 0.004 });
    this.tone({ type: 'sawtooth', freq: 260, endFreq: 340, dur: 0.065, gain: 0.035, delay: 0.02 });
    this.noise({ dur: 0.08, gain: 0.05, filterFreq: 520, filterType: 'lowpass' });
  }

  playTitanSlam() {
    this.tone({ type: 'sine', freq: 145, endFreq: 38, dur: 0.24, gain: 0.22, attack: 0.003 });
    this.tone({ type: 'sawtooth', freq: 210, endFreq: 72, dur: 0.18, gain: 0.1, delay: 0.01 });
    this.noise({ dur: 0.19, gain: 0.14, filterFreq: 760, filterType: 'bandpass' });
  }

  playMortarFire() {
    this.tone({ type: 'sine', freq: 860, endFreq: 320, dur: 0.18, gain: 0.08, attack: 0.01 });
    this.tone({ type: 'sine', freq: 130, endFreq: 36, dur: 0.28, gain: 0.2, delay: 0.16, attack: 0.005 });
    this.noise({ dur: 0.24, gain: 0.14, delay: 0.16, filterFreq: 480, filterType: 'lowpass' });
  }

  playPulseBeam(isPull = false) {
    if (isPull) {
      this.tone({ type: 'sawtooth', freq: 340, endFreq: 780, dur: 0.16, gain: 0.08 });
      this.tone({ type: 'triangle', freq: 620, endFreq: 420, dur: 0.14, gain: 0.07, delay: 0.08 });
    } else {
      this.tone({ type: 'sawtooth', freq: 980, endFreq: 260, dur: 0.17, gain: 0.09 });
      this.tone({ type: 'sine', freq: 1480, endFreq: 520, dur: 0.12, gain: 0.06, delay: 0.01 });
    }
    this.noise({ dur: 0.1, gain: 0.06, filterFreq: 2200, filterType: 'highpass' });
  }

  playBump() {
    this.tone({ type: 'square', freq: 170, endFreq: 64, dur: 0.12, gain: 0.1, delay: 0.06 });
    this.noise({ dur: 0.1, gain: 0.08, delay: 0.06, filterFreq: 1100, filterType: 'bandpass' });
  }

  playChasmKill() {
    this.noise({ dur: 0.28, gain: 0.12, delay: 0.06, filterFreq: 680, filterType: 'bandpass' });
    this.tone({ type: 'sine', freq: 587.33, dur: 0.14, gain: 0.1, delay: 0.1 });
    this.tone({ type: 'triangle', freq: 880, dur: 0.22, gain: 0.11, delay: 0.17 });
  }

  playGridSaved() {
    this.arp([523.25, 659.25, 783.99, 1046.5], { type: 'triangle', dur: 0.16, gain: 0.07, delay: 0.08, step: 0.055 });
  }

  playEnemyHit(isBuilding = false) {
    if (isBuilding) {
      this.tone({ type: 'sawtooth', freq: 240, endFreq: 95, dur: 0.26, gain: 0.14 });
      this.tone({ type: 'square', freq: 165, endFreq: 110, dur: 0.22, gain: 0.08, delay: 0.12 });
    } else {
      this.tone({ type: 'sawtooth', freq: 180, endFreq: 75, dur: 0.16, gain: 0.12 });
    }
    this.noise({ dur: 0.14, gain: 0.09, filterFreq: 620, filterType: 'lowpass' });
  }

  playSpawnBlock() {
    this.tone({ type: 'triangle', freq: 220, endFreq: 140, dur: 0.14, gain: 0.12 });
    this.tone({ type: 'sine', freq: 440, endFreq: 520, dur: 0.1, gain: 0.07, delay: 0.07 });
  }

  playUndo() {
    this.tone({ type: 'triangle', freq: 620, endFreq: 380, dur: 0.12, gain: 0.07 });
  }

  playResetTurn() {
    this.arp([660, 520, 440, 587], { type: 'sine', dur: 0.12, gain: 0.08, step: 0.045 });
  }

  playHint() {
    this.tone({ type: 'sine', freq: 740, dur: 0.09, gain: 0.07 });
    this.tone({ type: 'sine', freq: 987.77, dur: 0.14, gain: 0.08, delay: 0.07 });
  }

  playUpgrade() {
    this.arp([440, 554.37, 659.25, 880], { type: 'triangle', dur: 0.28, gain: 0.09, step: 0.065 });
  }

  playVictory() {
    this.arp([523.25, 659.25, 783.99, 1046.5, 1318.5], { type: 'triangle', dur: 0.34, gain: 0.1, step: 0.08 });
  }

  playDefeat() {
    this.arp([392, 349.23, 293.66, 220], { type: 'sawtooth', dur: 0.28, gain: 0.08, step: 0.11 });
  }
}
