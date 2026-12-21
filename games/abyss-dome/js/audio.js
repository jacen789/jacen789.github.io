import { Synth } from '../../../shared/synth.js';

export class AbyssDomeAudio extends Synth {
  constructor() {
    super({ gain: 0.55 });
  }

  playDrillTick() {
    if (!this.throttle('drill', 95)) return;
    this.tone({ type: 'sawtooth', freq: 115, endFreq: 84, dur: 0.06, gain: 0.045, attack: 0.004 });
    this.noise({ dur: 0.055, gain: 0.035, filterFreq: 1350 });
  }

  playTileBreak(hasOre = false) {
    if (!this.throttle('tileBreak', 45)) return;
    this.noise({ dur: 0.11, gain: 0.085, filterFreq: 760, filterType: 'lowpass' });
    this.tone({ type: 'triangle', freq: 190, endFreq: 68, dur: 0.1, gain: 0.08 });
    if (hasOre) this.tone({ type: 'sine', freq: 660, endFreq: 980, dur: 0.12, gain: 0.065, delay: 0.03 });
  }

  playOrePickup() {
    if (!this.throttle('orePickup', 45)) return;
    this.tone({ type: 'triangle', freq: 580, endFreq: 860, dur: 0.08, gain: 0.07 });
  }

  playOreDeposit() {
    if (!this.throttle('oreDeposit', 55)) return;
    this.tone({ type: 'sine', freq: 523, endFreq: 784, dur: 0.1, gain: 0.08 });
    this.tone({ type: 'triangle', freq: 784, endFreq: 1046, dur: 0.12, gain: 0.06, delay: 0.055 });
  }

  playOreToss() {
    this.tone({ type: 'sine', freq: 280, endFreq: 640, dur: 0.12, gain: 0.07 });
  }

  playSonar(relicDetected = false) {
    this.tone({ type: 'sine', freq: 920, endFreq: 420, dur: 0.36, gain: 0.1 });
    this.tone({ type: 'triangle', freq: 1380, endFreq: 690, dur: 0.28, gain: 0.05, delay: 0.04 });
    if (relicDetected) {
      this.tone({ type: 'sine', freq: 880, endFreq: 1320, dur: 0.25, gain: 0.09, delay: 0.14 });
      this.tone({ type: 'sine', freq: 1320, endFreq: 1760, dur: 0.28, gain: 0.07, delay: 0.26 });
    }
  }

  playWarp() {
    this.tone({ type: 'sawtooth', freq: 220, endFreq: 1180, dur: 0.24, gain: 0.08 });
    this.tone({ type: 'sine', freq: 880, endFreq: 320, dur: 0.22, gain: 0.08, delay: 0.14 });
    this.noise({ dur: 0.22, gain: 0.055, filterFreq: 1800, filterType: 'bandpass' });
  }

  playEtaWarning() {
    this.tone({ type: 'square', freq: 740, dur: 0.11, gain: 0.065 });
    this.tone({ type: 'square', freq: 980, dur: 0.14, gain: 0.075, delay: 0.14 });
  }

  playWaveAlarm(isBoss = false) {
    this.tone({ type: 'sawtooth', freq: isBoss ? 140 : 220, endFreq: isBoss ? 92 : 165, dur: 0.32, gain: 0.1 });
    this.tone({ type: 'sawtooth', freq: isBoss ? 185 : 290, endFreq: isBoss ? 110 : 195, dur: 0.34, gain: 0.09, delay: 0.22 });
  }

  playLaserPulse() {
    if (!this.throttle('laser', 110)) return;
    this.tone({ type: 'sawtooth', freq: 420, endFreq: 520, dur: 0.08, gain: 0.032 });
  }

  playFlakFire() {
    this.tone({ type: 'triangle', freq: 185, endFreq: 68, dur: 0.14, gain: 0.1 });
    this.noise({ dur: 0.09, gain: 0.075, filterFreq: 620, filterType: 'lowpass' });
  }

  playFlakExplode() {
    if (!this.throttle('flakExplode', 55)) return;
    this.noise({ dur: 0.18, gain: 0.1, filterFreq: 480, filterType: 'lowpass' });
    this.tone({ type: 'sine', freq: 120, endFreq: 42, dur: 0.19, gain: 0.11 });
  }

  playArcZap() {
    this.tone({ type: 'sawtooth', freq: 980, endFreq: 380, dur: 0.09, gain: 0.065 });
    this.noise({ dur: 0.06, gain: 0.045, filterFreq: 2600 });
  }

  playParry() {
    if (!this.throttle('parry', 50)) return;
    this.tone({ type: 'triangle', freq: 920, endFreq: 1480, dur: 0.11, gain: 0.09 });
    this.tone({ type: 'sine', freq: 1480, endFreq: 1960, dur: 0.09, gain: 0.06, delay: 0.03 });
  }

  playOvercharge() {
    this.tone({ type: 'sawtooth', freq: 240, endFreq: 980, dur: 0.26, gain: 0.11 });
    this.tone({ type: 'triangle', freq: 620, endFreq: 1280, dur: 0.28, gain: 0.08, delay: 0.08 });
    this.noise({ dur: 0.22, gain: 0.07, filterFreq: 1400 });
  }

  playEnemyPop(isBoss = false) {
    if (!isBoss && !this.throttle('enemyPop', 45)) return;
    this.tone({
      type: 'triangle',
      freq: isBoss ? 180 : 340,
      endFreq: isBoss ? 52 : 120,
      dur: isBoss ? 0.48 : 0.12,
      gain: isBoss ? 0.14 : 0.065,
    });
    if (isBoss) this.noise({ dur: 0.45, gain: 0.13, filterFreq: 500, filterType: 'lowpass' });
  }

  playDomeHit() {
    if (!this.throttle('domeHit', 80)) return;
    this.tone({ type: 'sawtooth', freq: 150, endFreq: 56, dur: 0.18, gain: 0.12 });
    this.noise({ dur: 0.12, gain: 0.08, filterFreq: 620, filterType: 'lowpass' });
  }

  playUpgrade() {
    this.tone({ type: 'triangle', freq: 440, endFreq: 660, dur: 0.11, gain: 0.08 });
    this.tone({ type: 'triangle', freq: 660, endFreq: 880, dur: 0.14, gain: 0.085, delay: 0.07 });
  }

  playRelicFound() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone({ type: 'triangle', freq: f, endFreq: f * 1.02, dur: 0.26, gain: 0.095, delay: i * 0.085 });
    });
  }

  playWaveClear() {
    this.tone({ type: 'sine', freq: 440, endFreq: 554, dur: 0.16, gain: 0.08 });
    this.tone({ type: 'sine', freq: 554, endFreq: 659, dur: 0.18, gain: 0.085, delay: 0.1 });
    this.tone({ type: 'triangle', freq: 659, endFreq: 880, dur: 0.26, gain: 0.09, delay: 0.2 });
  }

  playVictory() {
    this.arp([523.25, 659.25, 783.99, 1046.5, 1318.5], { type: 'triangle', dur: 0.34, gain: 0.1, step: 0.09 });
  }

  playDefeat() {
    this.tone({ type: 'sawtooth', freq: 240, endFreq: 110, dur: 0.36, gain: 0.1 });
    this.tone({ type: 'sawtooth', freq: 165, endFreq: 72, dur: 0.5, gain: 0.1, delay: 0.22 });
  }
}
