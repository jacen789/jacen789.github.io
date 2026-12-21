import { Synth } from '../../../shared/synth.js';

export class SurvivorAudio extends Synth {
  constructor() {
    super({ gain: 0.38 });
  }

  playXp(combo = 1, tier = 1) {
    if (!this.throttle('xp', 32)) return;
    const base = this.pentatonic(Math.min(11, Math.max(0, combo - 1)), 523.25) * (tier >= 3 ? 1.25 : 1);
    this.tone({ freq: Math.min(2800, base), endFreq: Math.min(3100, base * 1.06), dur: 0.12, type: 'triangle', gain: 0.11 });
    if (tier >= 2) this.tone({ freq: Math.min(3200, base * 1.5), dur: 0.09, type: 'sine', gain: 0.055, delay: 0.02 });
  }

  playBladeHit(evolved = false) {
    if (!this.throttle('blade', 55)) return;
    this.tone({ freq: evolved ? 760 : 580, endFreq: evolved ? 1240 : 880, dur: 0.065, type: 'triangle', gain: 0.065 });
  }

  playArc(evolved = false) {
    if (!this.throttle('arc', 70)) return;
    this.tone({ freq: evolved ? 1480 : 1220, endFreq: 310, dur: 0.11, type: 'sawtooth', gain: 0.075 });
    this.noise({ dur: 0.075, gain: 0.06, filterFreq: evolved ? 3400 : 2500, q: 2.2 });
  }

  playMissile() {
    if (!this.throttle('missile', 90)) return;
    this.tone({ freq: 260, endFreq: 520, dur: 0.11, type: 'triangle', gain: 0.07 });
    this.noise({ dur: 0.09, gain: 0.045, filterFreq: 950, q: 1.2 });
  }

  playExplosion(heavy = false) {
    if (!this.throttle('boom', 65)) return;
    this.tone({ freq: heavy ? 135 : 165, endFreq: 36, dur: heavy ? 0.24 : 0.16, type: 'sine', gain: heavy ? 0.2 : 0.12 });
    this.noise({ dur: heavy ? 0.16 : 0.1, gain: heavy ? 0.08 : 0.05, filterFreq: 520, q: 0.9 });
  }

  playNova(evolved = false) {
    if (!this.throttle('nova', 110)) return;
    this.tone({ freq: evolved ? 220 : 185, endFreq: 42, dur: 0.32, type: 'sine', gain: 0.22 });
    this.tone({ freq: 440, endFreq: 880, dur: 0.22, type: 'triangle', gain: 0.075, delay: 0.02 });
  }

  playLance(evolved = false) {
    if (!this.throttle('lance', 95)) return;
    this.tone({ freq: 1580, endFreq: 190, dur: 0.24, type: 'sawtooth', gain: 0.095 });
    this.tone({ freq: 180, endFreq: 55, dur: 0.26, type: 'sine', gain: 0.18 });
    if (evolved) this.noise({ dur: 0.22, gain: 0.07, filterFreq: 1800, q: 1.4 });
  }

  playDroneShot() {
    if (!this.throttle('drone', 60)) return;
    this.tone({ freq: 980, endFreq: 540, dur: 0.055, type: 'square', gain: 0.038 });
  }

  playEnemyKill() {
    if (!this.throttle('kill', 44)) return;
    this.tone({ freq: 290, endFreq: 110, dur: 0.075, type: 'sine', gain: 0.075 });
  }

  playPlayerHit() {
    if (!this.throttle('hurt', 120)) return;
    this.tone({ freq: 165, endFreq: 52, dur: 0.24, type: 'sawtooth', gain: 0.17 });
    this.noise({ dur: 0.13, gain: 0.08, filterFreq: 420, q: 1.1 });
  }

  playLevelUp(delayOffset = 0) {
    if (!this.throttle('levelup', 180)) return false;
    this.arp([523.25, 659.25, 783.99, 1046.5, 1174.66], { dur: 0.34, type: 'triangle', gain: 0.12, step: 0.055, delay: delayOffset });
    return true;
  }

  playEvolution(delayOffset = 0) {
    if (!this.throttle('evolution', 220)) return false;
    [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((f, i) => {
      this.tone({ freq: f, dur: 0.42, type: 'triangle', gain: 0.13, delay: delayOffset + i * 0.05 });
      this.tone({ freq: f * 0.5, dur: 0.38, type: 'sine', gain: 0.07, delay: delayOffset + i * 0.05 });
    });
    return true;
  }

  playBossAlert() {
    if (!this.throttle('boss_alert', 250)) return;
    this.tone({ freq: 146.83, endFreq: 138.59, dur: 0.42, type: 'sawtooth', gain: 0.16 });
    this.tone({ freq: 110.0, endFreq: 98.0, dur: 0.46, type: 'sawtooth', gain: 0.17, delay: 0.26 });
    this.tone({ freq: 293.66, endFreq: 277.18, dur: 0.38, type: 'triangle', gain: 0.09, delay: 0.26 });
  }

  playChestJackpot(delayOffset = 0) {
    if (!this.throttle('chest', 220)) return false;
    this.arp([587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0], { dur: 0.32, type: 'triangle', gain: 0.125, step: 0.048, delay: delayOffset });
    return true;
  }

  playRepair() {
    if (!this.throttle('repair', 120)) return;
    this.tone({ freq: 523.25, endFreq: 783.99, dur: 0.16, type: 'sine', gain: 0.11 });
    this.tone({ freq: 783.99, endFreq: 1046.5, dur: 0.2, type: 'triangle', gain: 0.1, delay: 0.07 });
  }

  playMagnet() {
    if (!this.throttle('magnet', 160)) return;
    this.tone({ freq: 340, endFreq: 1280, dur: 0.36, type: 'sine', gain: 0.13 });
    this.tone({ freq: 510, endFreq: 1920, dur: 0.34, type: 'triangle', gain: 0.07, delay: 0.04 });
  }

  playVictory() {
    if (!this.throttle('victory', 300)) return;
    this.arp([523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98], { dur: 0.55, type: 'triangle', gain: 0.12, step: 0.07 });
  }

  playGameOver() {
    if (!this.throttle('gameover', 300)) return;
    [392.0, 349.23, 293.66, 220.0].forEach((f, i) => {
      this.tone({ freq: f, endFreq: f * 0.94, dur: 0.36, type: 'triangle', gain: 0.12, delay: i * 0.1 });
    });
  }

  handleEvents(events) {
    if (!events || events.length === 0) return;
    let fanfareDelay = 0;
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      switch (ev.type) {
        case 'xp_pickup': this.playXp(ev.combo, ev.tier); break;
        case 'weapon_blade': this.playBladeHit(ev.evolved); break;
        case 'weapon_arc': this.playArc(ev.evolved); break;
        case 'weapon_missile': this.playMissile(); break;
        case 'explosion': this.playExplosion(ev.heavy); break;
        case 'weapon_nova': this.playNova(ev.evolved); break;
        case 'weapon_lance': this.playLance(ev.evolved); break;
        case 'weapon_drone': this.playDroneShot(); break;
        case 'enemy_kill': this.playEnemyKill(); break;
        case 'player_hit': this.playPlayerHit(); break;
        case 'levelup':
          if (this.playLevelUp(fanfareDelay)) fanfareDelay += 0.24;
          break;
        case 'weapon_evolved':
          if (this.playEvolution(fanfareDelay)) fanfareDelay += 0.26;
          break;
        case 'boss_spawn': this.playBossAlert(); break;
        case 'boss_killed': this.playExplosion(true); break;
        case 'chest_jackpot':
          if (this.playChestJackpot(fanfareDelay)) fanfareDelay += 0.26;
          break;
        case 'pickup_repair': this.playRepair(); break;
        case 'pickup_magnet': this.playMagnet(); break;
        case 'victory': this.playVictory(); break;
        case 'gameover': this.playGameOver(); break;
        default: break;
      }
    }
  }
}
