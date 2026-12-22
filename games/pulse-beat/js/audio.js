/**
 * PULSE BEAT · Procedural Electronic Synth Sequencer (extends shared/synth.js).
 * Generates tight Web Audio drums (kick/snare/hi-hat), sub-bass, pentatonic lead,
 * and tactile hit/miss confirmation cues with zero external audio assets.
 */

import { Synth, pentatonicFreq } from '../../../shared/synth.js';

export class PulseAudio extends Synth {
  constructor() {
    super({ gain: 0.42 });
  }

  playStep(step, track) {
    if (this.muted) return;
    const root = track?.rootHz || 261.63;

    if (step.kick) {
      this.tone({
        type: 'sine',
        freq: 148,
        endFreq: 42,
        dur: 0.14,
        gain: 0.46,
        attack: 0.004,
      });
    }
    if (step.snare) {
      this.noise({
        dur: 0.095,
        gain: 0.22,
        filterType: 'highpass',
        filterFreq: 1100,
      });
      this.tone({
        type: 'triangle',
        freq: 210,
        endFreq: 115,
        dur: 0.06,
        gain: 0.16,
      });
    }
    if (step.hat) {
      this.noise({
        dur: 0.032,
        gain: step.chorus ? 0.09 : 0.055,
        filterType: 'highpass',
        filterFreq: 5200,
      });
    }
    if (step.bassDeg >= 0) {
      const bassHz = pentatonicFreq(step.bassDeg, root / 2);
      this.tone({
        type: 'sawtooth',
        freq: bassHz,
        dur: 0.18,
        gain: 0.16,
        attack: 0.008,
        filterType: 'lowpass',
        filterFreq: 420,
      });
    }
    if (step.leadDeg >= 0) {
      const leadHz = pentatonicFreq(step.leadDeg, root);
      this.tone({
        type: 'triangle',
        freq: leadHz,
        dur: step.chorus ? 0.22 : 0.16,
        gain: step.chorus ? 0.14 : 0.10,
        attack: 0.01,
      });
    }
    if (step.padDeg >= 0) {
      const padHz = pentatonicFreq(step.padDeg, root);
      this.tone({
        type: 'triangle',
        freq: padHz,
        dur: 0.34,
        gain: 0.07,
        attack: 0.02,
        filterType: 'lowpass',
        filterFreq: 960,
      });
    }
    if (step.arpDeg >= 0) {
      const arpHz = pentatonicFreq(step.arpDeg + 5, root);
      this.tone({
        type: 'sine',
        freq: arpHz,
        dur: 0.085,
        gain: 0.055,
        attack: 0.005,
      });
    }
  }

  playPreview(track) {
    if (this.muted || !track) return;
    const root = track.rootHz || 261.63;
    const roots = track.chordRoots || [0, 2, 4, 3];
    const motif = [
      pentatonicFreq(roots[0], root),
      pentatonicFreq(roots[1] + 2, root),
      pentatonicFreq(roots[2] + 3, root),
      pentatonicFreq(roots[3] + 5, root),
    ];
    this.arp(motif, { step: 0.075, dur: 0.16, gain: 0.14, type: 'triangle' });
  }

  playHit(judge, pitchDeg, rootHz = 261.63, fever = false) {
    const freq = pentatonicFreq(pitchDeg + (fever ? 5 : 0), rootHz * 2);
    if (judge === 'perfect') {
      this.tone({ type: 'sine', freq, dur: 0.11, gain: 0.24, attack: 0.003 });
      this.tone({ type: 'triangle', freq: freq * 1.5, dur: 0.09, gain: 0.12, attack: 0.004 });
    } else if (judge === 'great') {
      this.tone({ type: 'triangle', freq, dur: 0.09, gain: 0.18, attack: 0.004 });
    } else {
      this.tone({ type: 'sine', freq: freq * 0.85, dur: 0.07, gain: 0.12, attack: 0.005 });
    }
  }

  playMiss() {
    this.tone({ type: 'sawtooth', freq: 130, endFreq: 86, dur: 0.11, gain: 0.15, filterType: 'lowpass', filterFreq: 500 });
  }

  playFinish(grade) {
    const notes = grade === 'S+' || grade === 'S'
      ? [523.25, 659.25, 783.99, 1046.5]
      : [440, 523.25, 659.25];
    this.arp(notes, { step: 0.085, dur: 0.28, gain: 0.24, type: 'triangle' });
  }
}
