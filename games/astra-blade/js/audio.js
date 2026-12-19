// Node-safe procedural WebAudio synthesizer for 《星殿斩魂 · ASTRA BLADE》

export class AstraBladeAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  ensureContext() {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone({ type = 'triangle', freq = 440, endFreq = null, duration = 0.12, gain = 0.12, delay = 0 } = {}) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freq), now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + duration);
    }
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(gain, now + Math.min(0.015, duration * 0.25));
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  noise({ duration = 0.09, gain = 0.09, filterFreq = 1600, q = 1.4, delay = 0 } = {}) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const sampleRate = ctx.sampleRate || 44100;
    const frames = Math.max(64, Math.floor(sampleRate * duration));
    const buffer = ctx.createBuffer(1, frames, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = q;

    const amp = ctx.createGain();
    const now = ctx.currentTime + delay;
    amp.gain.setValueAtTime(gain, now);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(amp);
    amp.connect(ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  playSlash(comboStep = 0, weaponId = 'twinblades') {
    const base = weaponId === 'gauntlets' ? 190 : weaponId === 'spear' ? 320 : 410;
    const pitch = base + comboStep * 85;
    this.noise({ duration: 0.08 + comboStep * 0.015, gain: 0.08, filterFreq: 1300 + comboStep * 520, q: 1.5 });
    this.tone({
      type: weaponId === 'gauntlets' ? 'sine' : 'triangle',
      freq: pitch,
      endFreq: pitch * 0.45,
      duration: 0.10 + comboStep * 0.02,
      gain: 0.09,
    });
  }

  playSpecial(weaponId = 'twinblades') {
    if (weaponId === 'gauntlets') {
      this.tone({ type: 'sine', freq: 170, endFreq: 42, duration: 0.28, gain: 0.18 });
      this.noise({ duration: 0.18, gain: 0.12, filterFreq: 520, q: 0.9 });
    } else if (weaponId === 'spear') {
      this.tone({ type: 'sawtooth', freq: 520, endFreq: 210, duration: 0.18, gain: 0.09 });
      this.tone({ type: 'triangle', freq: 760, endFreq: 980, duration: 0.14, gain: 0.07, delay: 0.05 });
    } else {
      this.noise({ duration: 0.2, gain: 0.11, filterFreq: 1900, q: 1.8 });
      this.tone({ type: 'triangle', freq: 480, endFreq: 760, duration: 0.18, gain: 0.1 });
    }
  }

  playCast() {
    this.tone({ type: 'sine', freq: 780, endFreq: 1240, duration: 0.12, gain: 0.09 });
    this.tone({ type: 'triangle', freq: 1180, endFreq: 660, duration: 0.09, gain: 0.06, delay: 0.03 });
  }

  playHit(isCrit = false, element = null) {
    this.tone({ type: 'sine', freq: isCrit ? 220 : 155, endFreq: 58, duration: 0.09, gain: isCrit ? 0.15 : 0.1 });
    if (isCrit) {
      this.tone({ type: 'triangle', freq: 920, endFreq: 1480, duration: 0.14, gain: 0.11 });
    }
    if (element === 'volt') {
      this.noise({ duration: 0.07, gain: 0.08, filterFreq: 3200, q: 2.2 });
    } else if (element === 'cryo') {
      this.tone({ type: 'sine', freq: 1320, endFreq: 1760, duration: 0.08, gain: 0.06 });
    } else if (element === 'pyro') {
      this.noise({ duration: 0.08, gain: 0.07, filterFreq: 850, q: 1.0 });
    }
  }

  playDash() {
    this.noise({ duration: 0.11, gain: 0.085, filterFreq: 2100, q: 1.6 });
    this.tone({ type: 'sine', freq: 520, endFreq: 260, duration: 0.1, gain: 0.065 });
  }

  playPerfectDodge() {
    this.tone({ type: 'sine', freq: 240, endFreq: 54, duration: 0.34, gain: 0.2 });
    this.tone({ type: 'triangle', freq: 660, endFreq: 990, duration: 0.22, gain: 0.11, delay: 0.03 });
    this.tone({ type: 'sine', freq: 1320, endFreq: 1580, duration: 0.26, gain: 0.09, delay: 0.06 });
  }

  playShatter() {
    this.tone({ type: 'triangle', freq: 1560, endFreq: 720, duration: 0.14, gain: 0.11 });
    this.tone({ type: 'sine', freq: 2040, endFreq: 1180, duration: 0.16, gain: 0.09, delay: 0.04 });
    this.noise({ duration: 0.12, gain: 0.09, filterFreq: 3400, q: 2.0 });
  }

  playLightning() {
    this.noise({ duration: 0.09, gain: 0.1, filterFreq: 3800, q: 2.5 });
    this.tone({ type: 'sawtooth', freq: 880, endFreq: 260, duration: 0.09, gain: 0.07 });
  }

  playPlayerHit() {
    this.tone({ type: 'sawtooth', freq: 165, endFreq: 68, duration: 0.2, gain: 0.15 });
    this.noise({ duration: 0.14, gain: 0.12, filterFreq: 620, q: 0.9 });
  }

  playBoonPick(isDuo = false) {
    const notes = isDuo ? [440, 554.37, 659.25, 880, 1108.73] : [440, 554.37, 659.25, 880];
    notes.forEach((f, idx) => {
      this.tone({
        type: 'triangle',
        freq: f,
        endFreq: f * 1.01,
        duration: isDuo ? 0.34 : 0.22,
        gain: isDuo ? 0.11 : 0.085,
        delay: idx * 0.055,
      });
    });
  }

  playGateOpen() {
    this.tone({ type: 'sine', freq: 140, endFreq: 220, duration: 0.3, gain: 0.12 });
    this.tone({ type: 'triangle', freq: 523.25, endFreq: 783.99, duration: 0.24, gain: 0.09, delay: 0.08 });
  }

  playShopBuy() {
    this.tone({ type: 'sine', freq: 880, endFreq: 1174.66, duration: 0.12, gain: 0.09 });
    this.tone({ type: 'triangle', freq: 1174.66, endFreq: 1396.91, duration: 0.16, gain: 0.09, delay: 0.07 });
  }

  playVictory() {
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    fanfare.forEach((f, idx) => {
      this.tone({ type: 'triangle', freq: f, duration: 0.36, gain: 0.11, delay: idx * 0.09 });
    });
  }

  playDefeat() {
    const notes = [392, 349.23, 311.13, 246.94];
    notes.forEach((f, idx) => {
      this.tone({ type: 'sawtooth', freq: f, duration: 0.28, gain: 0.08, delay: idx * 0.11 });
    });
  }
}
