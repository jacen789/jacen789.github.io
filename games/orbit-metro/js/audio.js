import { Synth } from '../../../shared/synth.js';

const D_MAJOR_PENTATONIC = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0, 987.77];

export class OrbitMetroAudio extends Synth {
  constructor() {
    super({ gain: 0.65 });
  }

  playDeliver(lineId = 0, combo = 1) {
    if (!this.throttle('deliver', 45)) return;
    const base = D_MAJOR_PENTATONIC[(lineId + Math.min(4, Math.max(0, combo - 1))) % D_MAJOR_PENTATONIC.length];
    this.tone({ freq: base, type: 'sine', dur: 0.26, gain: 0.075, attack: 0.008 });
    this.tone({ freq: base * 2, type: 'triangle', dur: 0.14, gain: 0.024, delay: 0.015 });
  }

  playBoard(lineId = 0) {
    if (!this.throttle('board', 70)) return;
    const base = D_MAJOR_PENTATONIC[(lineId + 5) % D_MAJOR_PENTATONIC.length];
    this.tone({ freq: base, type: 'sine', dur: 0.08, gain: 0.028, attack: 0.005 });
  }

  playConnect(isLoop = false) {
    this.tone({ freq: 369.99, endFreq: 440, type: 'triangle', dur: 0.11, gain: 0.075 });
    this.tone({ freq: 587.33, type: 'sine', dur: 0.16, gain: 0.055, delay: 0.045 });
    if (isLoop) {
      this.tone({ freq: 739.99, type: 'sine', dur: 0.26, gain: 0.065, delay: 0.1 });
      this.tone({ freq: 880.0, type: 'sine', dur: 0.34, gain: 0.06, delay: 0.16 });
    }
  }

  playRemove() {
    this.tone({ freq: 340, endFreq: 195, type: 'triangle', dur: 0.13, gain: 0.06 });
  }

  playStationSpawn() {
    this.tone({ freq: 587.33, type: 'sine', dur: 0.24, gain: 0.055, attack: 0.012 });
    this.tone({ freq: 880.0, type: 'sine', dur: 0.32, gain: 0.035, delay: 0.07 });
  }

  playOvercrowdWarning(ratio = 0.7) {
    if (!this.throttle('overcrowd', 600)) return;
    const pitch = ratio >= 0.82 ? 220 : 185;
    this.tone({ freq: pitch, endFreq: pitch * 0.82, type: 'sine', dur: 0.16, gain: 0.06 });
    if (ratio >= 0.82) this.tone({ freq: pitch * 1.25, type: 'triangle', dur: 0.12, gain: 0.045, delay: 0.11 });
  }

  playClutchSave() {
    this.arp([440, 587.33, 739.99, 987.77], { type: 'sine', dur: 0.28, gain: 0.065, step: 0.055 });
  }

  playWeekComplete() {
    this.arp([293.66, 440, 587.33, 739.99], { type: 'triangle', dur: 0.42, gain: 0.055, step: 0.07 });
  }

  playUpgrade() {
    this.tone({ freq: 440, type: 'sine', dur: 0.16, gain: 0.065 });
    this.tone({ freq: 659.25, type: 'sine', dur: 0.24, gain: 0.065, delay: 0.065 });
    this.tone({ freq: 880, type: 'triangle', dur: 0.3, gain: 0.055, delay: 0.13 });
  }

  playError() {
    this.tone({ freq: 165, endFreq: 130, type: 'sawtooth', dur: 0.09, gain: 0.04 });
    this.tone({ freq: 145, endFreq: 110, type: 'sawtooth', dur: 0.12, gain: 0.04, delay: 0.1 });
  }

  playGameOver() {
    this.tone({ freq: 329.63, endFreq: 261.63, type: 'triangle', dur: 0.32, gain: 0.07 });
    this.tone({ freq: 246.94, endFreq: 146.83, type: 'sine', dur: 0.55, gain: 0.065, delay: 0.18 });
  }
}
