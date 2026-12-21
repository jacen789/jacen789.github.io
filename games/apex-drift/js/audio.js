/**
 * APEX DRIFT · Procedural Motorsport Synthesizer (extends shared/synth.js).
 */

import { Synth } from '../../../shared/synth.js';

export class DriftAudio extends Synth {
  constructor() {
    super({ gain: 0.36 });
  }

  playCountdown(n) {
    this.tone({ type: 'triangle', freq: n === 0 ? 880 : 440, dur: n === 0 ? 0.24 : 0.12, gain: 0.26 });
  }

  playDriftChirp(tier = 1) {
    if (!this.throttle('drift', 110)) return;
    this.noise({ dur: 0.08, gain: 0.08 + tier * 0.025, filterType: 'bandpass', filterFreq: 1600 + tier * 420 });
  }

  playSlingshot(tier = 1) {
    this.tone({ type: 'sawtooth', freq: 240 + tier * 60, endFreq: 560 + tier * 90, dur: 0.18, gain: 0.2, filterType: 'lowpass', filterFreq: 1400 });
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
}
