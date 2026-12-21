import { Synth } from '../../../shared/synth.js';

export class HexaIsleAudio extends Synth {
  constructor() {
    super({ gain: 0.65 });
  }

  playRotate() {
    if (!this.throttle('rotate', 40)) return;
    this.tone({ freq: 420, endFreq: 290, type: 'triangle', dur: 0.055, gain: 0.045, attack: 0.004 });
    this.tone({ freq: 840, type: 'sine', dur: 0.035, gain: 0.018, delay: 0.005, attack: 0.003 });
  }

  playPlace(matchedEdges = 0, chainBonus = 0) {
    if (!this.throttle('place', 60)) return;
    this.tone({ freq: 145, endFreq: 82, type: 'triangle', dur: 0.11, gain: 0.08, attack: 0.005 });
    if (matchedEdges <= 0) {
      this.tone({ freq: 220, endFreq: 185, type: 'sine', dur: 0.12, gain: 0.035, delay: 0.02 });
      return;
    }
    const count = Math.min(6, matchedEdges);
    const startIdx = count >= 4 ? 4 : 3;
    for (let i = 0; i < count; i += 1) {
      const hz = this.pentatonic(Math.min(10, startIdx + i), 261.63);
      const delay = 0.02 + i * 0.048;
      this.tone({ freq: hz, type: 'sine', dur: 0.34, gain: 0.068, delay, attack: 0.008 });
      this.tone({ freq: hz * 2, type: 'triangle', dur: 0.16, gain: 0.02, delay: delay + 0.012 });
    }
    if (chainBonus > 0) {
      this.tone({ freq: 523.25, type: 'sine', dur: 0.48, gain: 0.05, delay: 0.12 });
      this.tone({ freq: 783.99, type: 'sine', dur: 0.52, gain: 0.045, delay: 0.18 });
    }
  }

  playPerfectSix(delayOffset = 0) {
    if (!this.throttle('perfect', 180)) return;
    const d = Math.max(0, Number(delayOffset) || 0);
    [392.0, 523.25, 659.25, 783.99, 987.77, 1046.5].forEach((freq, i) => {
      this.tone({ freq, type: i % 2 === 0 ? 'sine' : 'triangle', dur: 0.58, gain: 0.062, delay: d + i * 0.052, attack: 0.012 });
    });
  }

  playQuestComplete(delayOffset = 0) {
    if (!this.throttle('quest', 180)) return;
    const d = Math.max(0, Number(delayOffset) || 0);
    this.tone({ freq: 261.63, type: 'triangle', dur: 0.72, gain: 0.055, delay: d + 0.02, attack: 0.03 });
    this.tone({ freq: 392.0, type: 'sine', dur: 0.68, gain: 0.05, delay: d + 0.06, attack: 0.025 });
    this.arp([523.25, 659.25, 783.99, 880.0, 1046.5], { type: 'sine', dur: 0.44, gain: 0.058, delay: d + 0.08, step: 0.058, attack: 0.01 });
  }

  playUndo() {
    if (!this.throttle('undo', 80)) return;
    this.tone({ freq: 523.25, endFreq: 392.0, type: 'sine', dur: 0.14, gain: 0.055 });
    this.tone({ freq: 392.0, endFreq: 293.66, type: 'triangle', dur: 0.18, gain: 0.05, delay: 0.06 });
  }

  playHint() {
    if (!this.throttle('hint', 80)) return;
    this.tone({ freq: 659.25, type: 'sine', dur: 0.18, gain: 0.055, attack: 0.008 });
    this.tone({ freq: 880.0, type: 'sine', dur: 0.28, gain: 0.05, delay: 0.07, attack: 0.008 });
  }

  playError() {
    if (!this.throttle('error', 100)) return;
    this.tone({ freq: 190, endFreq: 150, type: 'triangle', dur: 0.09, gain: 0.045 });
  }

  playGameOver() {
    this.arp([261.63, 329.63, 392.0, 523.25], { type: 'sine', dur: 0.95, gain: 0.055, step: 0.09, attack: 0.03 });
  }
}
