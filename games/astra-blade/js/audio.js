import { Synth } from '../../../shared/synth.js';

export class AstraBladeAudio extends Synth {
  constructor() {
    super({ gain: 0.55 });
  }

  ensureContext() {
    return this.ensure();
  }

  playSlash(comboStep = 0, weaponId = 'twinblades') {
    const base = weaponId === 'gauntlets' ? 190 : weaponId === 'spear' ? 320 : 410;
    const pitch = base + comboStep * 85;
    this.noise({ dur: 0.08 + comboStep * 0.015, gain: 0.08, filterFreq: 1300 + comboStep * 520, q: 1.5 });
    this.tone({
      type: weaponId === 'gauntlets' ? 'sine' : 'triangle',
      freq: pitch,
      endFreq: pitch * 0.45,
      dur: 0.1 + comboStep * 0.02,
      gain: 0.09,
    });
  }

  playSpecial(weaponId = 'twinblades') {
    if (weaponId === 'gauntlets') {
      this.tone({ type: 'sine', freq: 170, endFreq: 42, dur: 0.28, gain: 0.18 });
      this.noise({ dur: 0.18, gain: 0.12, filterFreq: 520, q: 0.9 });
    } else if (weaponId === 'spear') {
      this.tone({ type: 'sawtooth', freq: 520, endFreq: 210, dur: 0.18, gain: 0.09 });
      this.tone({ type: 'triangle', freq: 760, endFreq: 980, dur: 0.14, gain: 0.07, delay: 0.05 });
    } else {
      this.noise({ dur: 0.2, gain: 0.11, filterFreq: 1900, q: 1.8 });
      this.tone({ type: 'triangle', freq: 480, endFreq: 760, dur: 0.18, gain: 0.1 });
    }
  }

  playCast() {
    this.tone({ type: 'sine', freq: 780, endFreq: 1240, dur: 0.12, gain: 0.09 });
    this.tone({ type: 'triangle', freq: 1180, endFreq: 660, dur: 0.09, gain: 0.06, delay: 0.03 });
  }

  playHit(isCrit = false, element = null) {
    if (!this.throttle('hit', 42)) return;
    this.tone({ type: 'sine', freq: isCrit ? 220 : 155, endFreq: 58, dur: 0.09, gain: isCrit ? 0.15 : 0.1 });
    if (isCrit) this.tone({ type: 'triangle', freq: 920, endFreq: 1480, dur: 0.14, gain: 0.11 });
    if (element === 'volt') this.noise({ dur: 0.07, gain: 0.08, filterFreq: 3200, q: 2.2 });
    else if (element === 'cryo') this.tone({ type: 'sine', freq: 1320, endFreq: 1760, dur: 0.08, gain: 0.06 });
    else if (element === 'pyro') this.noise({ dur: 0.08, gain: 0.07, filterFreq: 850, q: 1.0 });
  }

  playDash() {
    this.noise({ dur: 0.11, gain: 0.085, filterFreq: 2100, q: 1.6 });
    this.tone({ type: 'sine', freq: 520, endFreq: 260, dur: 0.1, gain: 0.065 });
  }

  playPerfectDodge() {
    this.tone({ type: 'sine', freq: 240, endFreq: 54, dur: 0.34, gain: 0.2 });
    this.tone({ type: 'triangle', freq: 660, endFreq: 990, dur: 0.22, gain: 0.11, delay: 0.03 });
    this.tone({ type: 'sine', freq: 1320, endFreq: 1580, dur: 0.26, gain: 0.09, delay: 0.06 });
  }

  playShatter() {
    if (!this.throttle('shatter', 65)) return;
    this.tone({ type: 'triangle', freq: 1560, endFreq: 720, dur: 0.14, gain: 0.11 });
    this.tone({ type: 'sine', freq: 2040, endFreq: 1180, dur: 0.16, gain: 0.09, delay: 0.04 });
    this.noise({ dur: 0.12, gain: 0.09, filterFreq: 3400, q: 2.0 });
  }

  playLightning() {
    if (!this.throttle('lightning', 55)) return;
    this.noise({ dur: 0.09, gain: 0.1, filterFreq: 3800, q: 2.5 });
    this.tone({ type: 'sawtooth', freq: 880, endFreq: 260, dur: 0.09, gain: 0.07 });
  }

  playPlayerHit() {
    this.tone({ type: 'sawtooth', freq: 165, endFreq: 68, dur: 0.2, gain: 0.15 });
    this.noise({ dur: 0.14, gain: 0.12, filterFreq: 620, q: 0.9 });
  }

  playBoonPick(isDuo = false) {
    const notes = isDuo ? [440, 554.37, 659.25, 880, 1108.73] : [440, 554.37, 659.25, 880];
    this.arp(notes, { type: 'triangle', dur: isDuo ? 0.34 : 0.22, gain: isDuo ? 0.11 : 0.085, step: 0.055 });
  }

  playGateOpen() {
    this.tone({ type: 'sine', freq: 140, endFreq: 220, dur: 0.3, gain: 0.12 });
    this.tone({ type: 'triangle', freq: 523.25, endFreq: 783.99, dur: 0.24, gain: 0.09, delay: 0.08 });
  }

  playShopBuy() {
    this.tone({ type: 'sine', freq: 880, endFreq: 1174.66, dur: 0.12, gain: 0.09 });
    this.tone({ type: 'triangle', freq: 1174.66, endFreq: 1396.91, dur: 0.16, gain: 0.09, delay: 0.07 });
  }

  playVictory() {
    this.arp([523.25, 659.25, 783.99, 1046.5, 1318.5], { type: 'triangle', dur: 0.36, gain: 0.11, step: 0.09 });
  }

  playDefeat() {
    this.arp([392, 349.23, 311.13, 246.94], { type: 'sawtooth', dur: 0.28, gain: 0.08, step: 0.11 });
  }
}
