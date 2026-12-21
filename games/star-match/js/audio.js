import { Synth } from '../../../shared/synth.js';

export class StarMatchAudio extends Synth {
  constructor() {
    super({ gain: 0.55 });
  }

  playSelect() {
    if (!this.throttle('select', 40)) return;
    this.tone({ type: 'triangle', freq: 680, endFreq: 860, dur: 0.065, gain: 0.07 });
  }

  playSwap() {
    if (!this.throttle('swap', 50)) return;
    this.tone({ type: 'sine', freq: 420, endFreq: 620, dur: 0.09, gain: 0.07 });
  }

  playInvalid() {
    if (!this.throttle('invalid', 120)) return;
    this.tone({ type: 'triangle', freq: 240, endFreq: 185, dur: 0.08, gain: 0.09 });
    this.tone({ type: 'triangle', freq: 195, endFreq: 150, dur: 0.09, gain: 0.08, delay: 0.075 });
  }

  playMatch(chain = 1, count = 3) {
    if (!this.throttle('match', 65)) return;
    const base = this.pentatonic(Math.min(8, Math.max(0, chain - 1)), 523.25);
    this.tone({ type: 'triangle', freq: base, endFreq: base * 1.02, dur: 0.18, gain: 0.11 });
    this.tone({ type: 'sine', freq: base * 1.5, dur: 0.15, gain: 0.065, delay: 0.035 });
    if (count >= 4 || chain >= 2) {
      this.tone({ type: 'sine', freq: base * 2, dur: 0.2, gain: 0.055, delay: 0.06 });
    }
  }

  playBeam() {
    if (!this.throttle('beam', 80)) return;
    this.tone({ type: 'sawtooth', freq: 1180, endFreq: 260, dur: 0.24, gain: 0.085 });
    this.tone({ type: 'sine', freq: 1560, endFreq: 780, dur: 0.2, gain: 0.07, delay: 0.02 });
  }

  playBomb() {
    if (!this.throttle('bomb', 90)) return;
    this.tone({ type: 'sine', freq: 160, endFreq: 42, dur: 0.34, gain: 0.18 });
    this.tone({ type: 'triangle', freq: 340, endFreq: 78, dur: 0.26, gain: 0.11, delay: 0.015 });
    this.tone({ type: 'sine', freq: 920, endFreq: 1380, dur: 0.16, gain: 0.05, delay: 0.04 });
  }

  playCore() {
    if (!this.throttle('core', 120)) return;
    [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => {
      this.tone({ type: 'sine', freq: f, endFreq: f * 1.06, dur: 0.22, gain: 0.085, delay: i * 0.045 });
    });
    this.tone({ type: 'triangle', freq: 180, endFreq: 68, dur: 0.38, gain: 0.14, delay: 0.08 });
  }

  playHint() {
    if (!this.throttle('hint', 80)) return;
    this.tone({ type: 'sine', freq: 740, endFreq: 988, dur: 0.14, gain: 0.07 });
  }

  playShuffle() {
    this.arp([440, 554.37, 659.25, 880], { type: 'triangle', dur: 0.12, gain: 0.075, step: 0.055 });
  }

  playFever() {
    this.arp([523.25, 659.25, 783.99, 1046.5], { type: 'triangle', dur: 0.36, gain: 0.09, step: 0.04 });
  }

  playStageClear() {
    this.arp([523.25, 659.25, 783.99, 1046.5, 1174.66, 1567.98], { type: 'triangle', dur: 0.28, gain: 0.095, step: 0.065 });
  }

  playGameOver() {
    this.arp([523.25, 440, 392, 329.63], { type: 'sine', dur: 0.24, gain: 0.085, step: 0.11 });
  }
}
