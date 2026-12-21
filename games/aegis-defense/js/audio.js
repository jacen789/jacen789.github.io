import { Synth } from '../../../shared/synth.js';

export class AegisAudio extends Synth {
  constructor() {
    super({ gain: 0.32 });
  }

  playRailgun(heavy = false) {
    if (this.muted || !this.throttle('railgun', heavy ? 80 : 48)) return;
    this.tone({
      type: heavy ? 'sawtooth' : 'triangle',
      freq: heavy ? 420 : 760,
      endFreq: heavy ? 110 : 210,
      dur: heavy ? 0.11 : 0.06,
      gain: heavy ? 0.18 : 0.1,
    });
    this.noise({ dur: 0.045, gain: heavy ? 0.12 : 0.06, filterFreq: heavy ? 1100 : 2400, q: 1.4 });
  }

  playCryo(deepFreeze = false) {
    if (this.muted || !this.throttle('cryo', 120)) return;
    this.tone({
      type: 'sine',
      freq: deepFreeze ? 1320 : 980,
      endFreq: deepFreeze ? 540 : 1480,
      dur: deepFreeze ? 0.28 : 0.18,
      gain: deepFreeze ? 0.18 : 0.11,
    });
    this.noise({ dur: 0.16, gain: 0.07, filterType: 'highpass', filterFreq: 3200, q: 0.8 });
  }

  playTesla(highVoltage = false) {
    if (this.muted || !this.throttle('tesla', 90)) return;
    this.noise({ dur: 0.12, gain: highVoltage ? 0.2 : 0.13, filterType: 'bandpass', filterFreq: 2800, q: 2.2 });
    this.tone({
      type: 'sawtooth',
      freq: highVoltage ? 540 : 880,
      endFreq: 180,
      dur: 0.1,
      gain: highVoltage ? 0.15 : 0.09,
    });
  }

  playBeamTick(ramp = 1) {
    if (this.muted || !this.throttle('beam', 210)) return;
    const pitch = 210 + Math.min(2, ramp - 1) * 140;
    this.tone({ type: 'sine', freq: pitch, endFreq: pitch * 1.06, dur: 0.16, gain: 0.07 });
  }

  playMortarFire() {
    if (this.muted || !this.throttle('mortar_fire', 110)) return;
    this.tone({ type: 'sine', freq: 190, endFreq: 58, dur: 0.16, gain: 0.2 });
  }

  playMortarBoom() {
    if (this.muted || !this.throttle('mortar_boom', 95)) return;
    this.tone({ type: 'sine', freq: 115, endFreq: 34, dur: 0.3, gain: 0.26 });
    this.noise({ dur: 0.26, gain: 0.2, filterType: 'lowpass', filterFreq: 620, q: 0.7 });
  }

  playBuild() {
    if (this.muted || !this.throttle('build', 40)) return;
    this.tone({ type: 'triangle', freq: 320, endFreq: 520, dur: 0.09, gain: 0.16 });
    this.tone({ type: 'triangle', freq: 520, endFreq: 680, dur: 0.11, gain: 0.14, delay: 0.06 });
  }

  playUpgrade() {
    if (this.muted || !this.throttle('upgrade', 50)) return;
    this.arp([440, 554, 659, 880], { type: 'triangle', dur: 0.13, gain: 0.13, step: 0.045 });
  }

  playCoin() {
    if (this.muted || !this.throttle('coin', 55)) return;
    this.tone({ type: 'sine', freq: 1046, endFreq: 1318, dur: 0.08, gain: 0.08 });
  }

  playOrbitalStrike() {
    if (this.muted || !this.throttle('orbital', 200)) return;
    this.tone({ type: 'sawtooth', freq: 880, endFreq: 110, dur: 0.26, gain: 0.2 });
    this.tone({ type: 'sine', freq: 150, endFreq: 32, dur: 0.62, gain: 0.34, delay: 0.08 });
    this.noise({ dur: 0.5, gain: 0.28, filterType: 'lowpass', filterFreq: 900, q: 0.6, delay: 0.08 });
  }

  playWaveHorn(isBoss = false) {
    if (this.muted || !this.throttle('horn', 200)) return;
    if (isBoss) {
      this.tone({ type: 'sawtooth', freq: 130, endFreq: 122, dur: 0.55, gain: 0.2 });
      this.tone({ type: 'sawtooth', freq: 196, endFreq: 185, dur: 0.55, gain: 0.16, delay: 0.05 });
    } else {
      this.tone({ type: 'triangle', freq: 294, endFreq: 440, dur: 0.24, gain: 0.16 });
      this.tone({ type: 'triangle', freq: 440, endFreq: 587, dur: 0.26, gain: 0.14, delay: 0.14 });
    }
  }

  playLeak() {
    if (this.muted || !this.throttle('leak', 100)) return;
    this.tone({ type: 'sawtooth', freq: 240, endFreq: 92, dur: 0.26, gain: 0.22 });
  }

  playVictory() {
    if (this.muted || !this.throttle('victory', 300)) return;
    this.arp([523, 659, 784, 1046], { type: 'triangle', dur: 0.28, gain: 0.16, step: 0.09 });
  }

  playDefeat() {
    if (this.muted || !this.throttle('defeat', 300)) return;
    [330, 277, 220, 165].forEach((f, i) => {
      this.tone({ type: 'sawtooth', freq: f, endFreq: f * 0.96, dur: 0.28, gain: 0.14, delay: i * 0.1 });
    });
  }

  handleEvents(events) {
    for (const ev of events) {
      switch (ev.type) {
        case 'build': this.playBuild(); break;
        case 'upgrade': this.playUpgrade(); break;
        case 'sell':
        case 'enemy_kill': this.playCoin(); break;
        case 'fire':
          if (ev.towerType === 'railgun') this.playRailgun(ev.branch === 'B');
          else if (ev.towerType === 'mortar') this.playMortarFire();
          break;
        case 'cryo_pulse': this.playCryo(ev.deepFreeze); break;
        case 'tesla_arc': this.playTesla(ev.branch === 'A'); break;
        case 'beam_tick': this.playBeamTick(ev.ramp); break;
        case 'mortar_boom': this.playMortarBoom(); break;
        case 'orbital_strike': this.playOrbitalStrike(); break;
        case 'wave_start': this.playWaveHorn(ev.isBossWave); break;
        case 'enemy_leak': this.playLeak(); break;
        case 'victory': this.playVictory(); break;
        case 'gameover': this.playDefeat(); break;
        default: break;
      }
    }
  }
}
