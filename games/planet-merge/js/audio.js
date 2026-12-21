import { Synth } from '../../../shared/synth.js';

export class PlanetAudio extends Synth {
  constructor() {
    super({ gain: 0.42 });
  }

  playDrop(tier = 0) {
    const base = Math.max(210, 440 - tier * 36);
    this.tone({ freq: base * 1.18, endFreq: base * 0.62, dur: 0.11, type: 'sine', gain: 0.13, attack: 0.004 });
  }

  playBounce(intensity = 0.4, tier = 0) {
    if (!this.throttle('bounce', 46)) return;
    const gain = Math.min(0.11, 0.028 + intensity * 0.075);
    const freq = Math.max(320, 980 - tier * 58) + (Math.random() - 0.5) * 35;
    this.tone({ freq, endFreq: freq * 0.86, dur: 0.065, type: 'triangle', gain, attack: 0.003 });
  }

  playMerge(tier = 1, chain = 1) {
    if (!this.throttle('merge', 55)) return;
    const root = this.pentatonic(Math.min(14, tier + Math.min(4, Math.max(0, chain - 1))), 261.63);
    this.tone({ freq: root * 0.92, endFreq: root, dur: 0.22, type: 'triangle', gain: 0.17, attack: 0.004 });
    this.tone({ freq: root * 2, endFreq: root * 2.02, dur: 0.28, type: 'sine', gain: 0.085, delay: 0.014, attack: 0.005 });
    if (chain >= 2) {
      const fifth = Math.min(2400, root * 1.5);
      this.tone({ freq: fifth, endFreq: fifth * 1.03, dur: 0.26, type: 'sine', gain: 0.1, delay: 0.055 });
    }
    if (chain >= 3) {
      this.tone({ freq: Math.min(2800, root * 2), dur: 0.32, type: 'triangle', gain: 0.11, delay: 0.1 });
    }
  }

  playMilestone(isUltimate = false) {
    const notes = isUltimate
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98]
      : [440.0, 523.25, 659.25, 880.0];
    notes.forEach((freq, i) => {
      this.tone({
        freq,
        dur: isUltimate ? 0.55 : 0.36,
        type: i % 2 === 0 ? 'triangle' : 'sine',
        gain: isUltimate ? 0.14 : 0.12,
        delay: i * 0.068,
        attack: 0.008,
      });
    });
  }

  playSwap() {
    this.tone({ freq: 523.25, endFreq: 659.25, dur: 0.085, type: 'sine', gain: 0.1 });
    this.tone({ freq: 783.99, dur: 0.09, type: 'triangle', gain: 0.08, delay: 0.045 });
  }

  playShake() {
    this.tone({ freq: 145, endFreq: 54, dur: 0.32, type: 'sine', gain: 0.22 });
    this.tone({ freq: 240, endFreq: 110, dur: 0.22, type: 'triangle', gain: 0.1, delay: 0.04 });
    this.noise({ dur: 0.24, gain: 0.11, filterType: 'bandpass', filterFreq: 620, q: 2.2, attack: 0.02 });
  }

  playVaporize(count = 1) {
    const chimeNotes = [783.99, 1046.5, 1318.51, 1567.98, 2093.0];
    const voices = Math.min(chimeNotes.length, 3 + Math.min(2, count));
    for (let i = 0; i < voices; i += 1) {
      const freq = chimeNotes[i];
      this.tone({
        freq,
        endFreq: freq * 1.04,
        dur: 0.34,
        type: i % 2 === 0 ? 'sine' : 'triangle',
        gain: 0.11,
        delay: i * 0.042,
        attack: 0.004,
      });
    }
    this.noise({
      dur: 0.24,
      gain: 0.08,
      filterType: 'highpass',
      filterFreq: 1800,
      endFilterFreq: 5200,
      attack: 0.025,
    });
  }

  playDangerTick() {
    this.tone({ freq: 620, endFreq: 540, dur: 0.11, type: 'sine', gain: 0.085 });
  }

  playGameOver() {
    this.arp([440.0, 392.0, 329.63, 261.63], { dur: 0.34, type: 'triangle', gain: 0.12, step: 0.095 });
  }
}
