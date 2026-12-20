import { Synth } from '../../../shared/synth.js';

export class ShutterAudio extends Synth {
  constructor() {
    super({ gain: 0.85 });
  }

  playShutter() {
    this.noise({ dur: 0.022, gain: 0.19, filterFreq: 3100, q: 1.5, attack: 0.002 });
    this.noise({ dur: 0.018, gain: 0.11, delay: 0.042, filterFreq: 2100, q: 1.2, attack: 0.002 });
    this.tone({ type: 'triangle', freq: 920, endFreq: 280, dur: 0.028, gain: 0.11, attack: 0.002 });
  }

  playDetent() {
    if (!this.throttle('detent', 45)) return;
    const ctx = this.ensure();
    if (!ctx || ctx.state !== 'running') return;
    this.noise({ dur: 0.012, gain: 0.045, filterFreq: 4200, q: 3.2, attack: 0.002 });
  }

  playTick(final = false) {
    this.tone({ type: 'sine', freq: final ? 1320 : 880, dur: 0.075, gain: final ? 0.09 : 0.06, attack: 0.004 });
  }
}
