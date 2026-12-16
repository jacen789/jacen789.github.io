/**
 * Zero-Leak Procedural WebAudio Synthesizer for 《一闪 · ISSEN》
 * Generates crisp katana cuts, pentatonic koto combo chimes, taiko multi-kill impacts,
 * shield clangs, projectile parries, and bronze temple gongs without external audio files.
 */

const PENTATONIC_HZ = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export class IssenAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.muted = false;
    this._noiseBuf = null;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.02);
    }
  }

  _ensure() {
    if (this.muted) return null;
    const AudioCtx =
      typeof globalThis !== 'undefined' &&
      (globalThis.AudioContext || globalThis.webkitAudioContext);
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.72;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      this.ctx.resume().catch(() => {});
    }
    if (!this._noiseBuf) {
      const len = Math.max(512, Math.floor(this.ctx.sampleRate * 0.14));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        ch[i] = (Math.random() * 2 - 1) * Math.exp((-i / len) * 5.2);
      }
      this._noiseBuf = buf;
    }
    return this.ctx;
  }

  playBulletTimeEnter() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.14);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.14, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.onended = () => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
    };
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playSlash({ kills = 0, combo = 1, parries = 0, iai = false } = {}) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Razor katana wind sweep
    const noise = ctx.createBufferSource();
    noise.buffer = this._noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(iai ? 1400 : 1900, now);
    bp.frequency.exponentialRampToValueAtTime(4200, now + 0.08);
    bp.Q.setValueAtTime(1.8, now);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.exponentialRampToValueAtTime(iai ? 0.28 : 0.2, now + 0.006);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    noise.connect(bp);
    bp.connect(ng);
    ng.connect(this.masterGain);
    noise.onended = () => {
      try {
        noise.disconnect();
        bp.disconnect();
        ng.disconnect();
      } catch {
        // ignore
      }
    };
    noise.start(now);
    noise.stop(now + 0.12);

    // 2. Pentatonic blade resonance note climbing with combo
    if (kills > 0) {
      const idx = Math.min(PENTATONIC_HZ.length - 1, Math.max(0, combo - 1));
      const freq = PENTATONIC_HZ[idx];
      const osc = ctx.createOscillator();
      osc.type = kills >= 2 || iai ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(Math.min(0.26, 0.13 + kills * 0.03), now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      osc.start(now);
      osc.stop(now + 0.29);

      // Multi-kill taiko thump
      if (kills >= 2) {
        const drum = ctx.createOscillator();
        drum.type = 'sine';
        drum.frequency.setValueAtTime(130, now);
        drum.frequency.exponentialRampToValueAtTime(46, now + 0.14);
        const dg = ctx.createGain();
        dg.gain.setValueAtTime(0.0001, now);
        dg.gain.exponentialRampToValueAtTime(0.28, now + 0.005);
        dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        drum.connect(dg);
        dg.connect(this.masterGain);
        drum.onended = () => {
          try {
            drum.disconnect();
            dg.disconnect();
          } catch {
            // ignore
          }
        };
        drum.start(now);
        drum.stop(now + 0.17);
      }
    }

    if (parries > 0) {
      this.playParry();
    }
  }

  playParry() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [1174.66, 1760.0];
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.015);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + i * 0.015);
      g.gain.exponentialRampToValueAtTime(0.18, now + i * 0.015 + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      osc.start(now + i * 0.015);
      osc.stop(now + 0.36);
    });
  }

  playClang() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [520, 775, 1180].forEach((f) => {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.86, now + 0.12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.06, now + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      osc.start(now);
      osc.stop(now + 0.15);
    });
  }

  playHurt() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.22, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.onended = () => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
    };
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playWaveGong() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [146.83, 220.0, 293.66].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.14 / (idx + 1), now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      osc.start(now);
      osc.stop(now + 0.88);
    });
  }
}
