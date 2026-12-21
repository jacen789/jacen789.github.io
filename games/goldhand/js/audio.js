import { Synth } from '../../../shared/synth.js';

const SCALE_HZ = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

export class GoldhandAudio extends Synth {
  constructor() {
    super({ gain: 0.48 });
  }

  playCardTick(selected = true) {
    if (!this.throttle('cardTick', 35)) return;
    this.tone({ freq: selected ? 520 : 340, endFreq: selected ? 680 : 250, dur: 0.055, type: 'triangle', gain: 0.1 });
  }

  playDiscard() {
    if (!this.throttle('discard', 60)) return;
    this.tone({ freq: 280, endFreq: 140, dur: 0.09, type: 'sine', gain: 0.12 });
    this.tone({ freq: 210, endFreq: 110, dur: 0.08, type: 'triangle', gain: 0.08, delay: 0.04 });
  }

  playScoreStep(stepIndex = 0, { isMult = false, isXMult = false, isRetrigger = false } = {}) {
    if (!this.throttle('scoreStep', 25)) return;
    const idx = Math.min(SCALE_HZ.length - 1, stepIndex);
    const freq = SCALE_HZ[idx] * (stepIndex >= SCALE_HZ.length ? Math.pow(1.06, Math.min(8, stepIndex - SCALE_HZ.length + 1)) : 1);
    if (isXMult) {
      this.tone({ freq: 130, endFreq: 52, dur: 0.28, type: 'sine', gain: 0.3 });
      this.tone({ freq, dur: 0.24, type: 'triangle', gain: 0.2 });
      this.tone({ freq: freq * 1.5, dur: 0.22, type: 'sine', gain: 0.12, delay: 0.03 });
    } else if (isRetrigger) {
      this.tone({ freq: freq * 1.25, endFreq: freq * 1.5, dur: 0.14, type: 'sine', gain: 0.14 });
    } else if (isMult) {
      this.tone({ freq, dur: 0.16, type: 'triangle', gain: 0.16 });
      this.tone({ freq: freq * 0.5, dur: 0.14, type: 'sine', gain: 0.12 });
    } else {
      this.tone({ freq, dur: 0.13, type: 'triangle', gain: 0.13 });
    }
  }

  playShatter() {
    if (!this.throttle('shatter', 60)) return;
    this.tone({ freq: 1850, endFreq: 420, dur: 0.12, type: 'sawtooth', gain: 0.1 });
    this.tone({ freq: 1320, endFreq: 290, dur: 0.16, type: 'triangle', gain: 0.1, delay: 0.03 });
  }

  playCoin() {
    if (!this.throttle('coin', 50)) return;
    this.tone({ freq: 1046.5, dur: 0.12, type: 'sine', gain: 0.14 });
    this.tone({ freq: 1318.51, dur: 0.2, type: 'sine', gain: 0.16, delay: 0.055 });
  }

  playBlindClear() {
    if (!this.throttle('blindClear', 150)) return;
    this.arp([4, 6, 7, 9].map((i) => SCALE_HZ[i]), { type: 'triangle', dur: 0.34, gain: 0.16, step: 0.065 });
    this.tone({ freq: 146.83, endFreq: 73.4, dur: 0.45, type: 'sine', gain: 0.22, delay: 0.04 });
  }

  playGameOver() {
    if (!this.throttle('gameOver', 150)) return;
    this.tone({ freq: 261.63, endFreq: 196.0, dur: 0.24, type: 'triangle', gain: 0.16 });
    this.tone({ freq: 196.0, endFreq: 130.81, dur: 0.42, type: 'sine', gain: 0.18, delay: 0.18 });
  }
}
