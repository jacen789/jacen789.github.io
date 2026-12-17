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
    this._suspended = false;
    this._noiseBuf = null;
    this._ambBuf = null;
    this._ambSource = null;
    this._ambGain = null;
    this._ambFilter = null;
    this._ambStarted = false;
    this._bulletTime = false;
  }

  unlock() {
    if (this.muted || this._suspended) return;
    this._ensure();
  }

  setSuspended(suspended) {
    const next = Boolean(suspended);
    if (next === this._suspended) return;
    this._suspended = next;
    if (!this.ctx) return;
    if (next) {
      this.setBulletTime(false);
      if (this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
        this.ctx.suspend().catch(() => {});
      }
    } else if (!this.muted && this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.02);
    }
    if (this.ctx) {
      if (this.muted && this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
        this.ctx.suspend().catch(() => {});
      } else if (!this.muted && !this._suspended && this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        this.ctx.resume().catch(() => {});
      }
    }
  }

  setBulletTime(active) {
    const next = Boolean(active);
    if (next === this._bulletTime) return;
    this._bulletTime = next;
    if (!this.ctx || !this._ambFilter) return;
    const now = this.ctx.currentTime;
    this._ambFilter.frequency.setTargetAtTime(next ? 360 : 2600, now, next ? 0.035 : 0.08);
  }

  _ensure() {
    if (this.muted || this._suspended) return null;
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
    if (!this._ambStarted) {
      this._ambStarted = true;
      const ambLen = Math.max(2048, Math.floor(this.ctx.sampleRate * 2.0));
      const ambBuf = this.ctx.createBuffer(1, ambLen, this.ctx.sampleRate);
      const ch = ambBuf.getChannelData(0);
      let prev = 0;
      for (let i = 0; i < ambLen; i++) {
        const w = Math.random() * 2 - 1;
        prev = prev * 0.96 + w * 0.04;
        ch[i] = prev * 1.4;
      }
      this._ambBuf = ambBuf;

      const src = this.ctx.createBufferSource();
      src.buffer = this._ambBuf;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = this._bulletTime ? 360 : 2600;
      filter.Q.value = 0.7;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.036;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(this.ctx.currentTime);

      this._ambSource = src;
      this._ambFilter = filter;
      this._ambGain = gain;
    }
    return this.ctx;
  }

  dispose() {
    this._bulletTime = false;
    this._ambStarted = false;
    if (this._ambSource) {
      try {
        this._ambSource.stop();
        this._ambSource.disconnect();
      } catch {
        // ignore
      }
      this._ambSource = null;
    }
    try {
      this._ambFilter?.disconnect();
      this._ambGain?.disconnect();
      this.masterGain?.disconnect();
    } catch {
      // ignore
    }
    this._ambFilter = null;
    this._ambGain = null;
    this.masterGain = null;
    this._noiseBuf = null;
    this._ambBuf = null;
    if (this.ctx) {
      try {
        this.ctx.close?.().catch?.(() => {});
      } catch {
        // ignore
      }
      this.ctx = null;
    }
  }

  _pluckKoto(ctx, freq, at, peak = 0.12, decay = 1.05, brightness = 0.28) {
    const fund = ctx.createOscillator();
    fund.type = 'sine';
    fund.frequency.setValueAtTime(freq * 1.006, at);
    fund.frequency.exponentialRampToValueAtTime(freq, at + 0.045);

    const over = ctx.createOscillator();
    over.type = 'triangle';
    over.frequency.setValueAtTime(freq * 2, at);

    const overGain = ctx.createGain();
    overGain.gain.setValueAtTime(0.0001, at);
    overGain.gain.exponentialRampToValueAtTime(peak * brightness, at + 0.005);
    overGain.gain.exponentialRampToValueAtTime(0.0001, at + decay * 0.42);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(peak, at + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, at + decay);

    fund.connect(env);
    over.connect(overGain);
    overGain.connect(env);
    env.connect(this.masterGain);
    fund.onended = () => {
      try {
        fund.disconnect();
        over.disconnect();
        overGain.disconnect();
        env.disconnect();
      } catch { /* ignore */ }
    };
    fund.start(at);
    over.start(at);
    fund.stop(at + decay + 0.03);
    over.stop(at + decay * 0.46 + 0.02);
  }

  playLanterns(before, count, complete, delaysMs = null) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Soft silk-brush dash whisper
    if (this._noiseBuf) {
      const n = ctx.createBufferSource();
      n.buffer = this._noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(980, now);
      bp.frequency.exponentialRampToValueAtTime(2400, now + 0.14);
      bp.Q.value = 1.6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.exponentialRampToValueAtTime(0.045, now + 0.02);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.masterGain);
      n.onended = () => {
        try { n.disconnect(); bp.disconnect(); ng.disconnect(); } catch { /* ignore */ }
      };
      n.start(now);
      n.stop(now + 0.15);
    }

    let lastOffset = 0;
    for (let i = 0; i < count; i++) {
      const noteIdx = (before + i) % 8;
      const off = Array.isArray(delaysMs) && Number.isFinite(delaysMs[i])
        ? Math.max(0, delaysMs[i] / 1000)
        : i * 0.075;
      lastOffset = Math.max(lastOffset, off);
      this._pluckKoto(ctx, PENTATONIC_HZ[noteIdx], now + off, 0.115, 1.08, 0.34);
    }

    if (complete) {
      const base = now + lastOffset + 0.11;
      [4, 7, 9].forEach((n, idx) => {
        this._pluckKoto(ctx, PENTATONIC_HZ[n], base + idx * 0.09, 0.11, 1.55, 0.25);
      });
      // Distant warm bronze temple bell harmonic
      const bell = ctx.createOscillator();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(293.66, base + 0.06);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, base + 0.06);
      bg.gain.exponentialRampToValueAtTime(0.075, base + 0.09);
      bg.gain.exponentialRampToValueAtTime(0.0001, base + 2.1);
      bell.connect(bg);
      bg.connect(this.masterGain);
      bell.onended = () => {
        try { bell.disconnect(); bg.disconnect(); } catch { /* ignore */ }
      };
      bell.start(base + 0.06);
      bell.stop(base + 2.15);
    }
  }

  playLanternHover() {
    if (this.muted || this._suspended || !this.ctx || this.ctx.state !== 'running') return;
    const nowMs = Date.now();
    if (nowMs - (this._lastHoverMs || 0) < 70) return;
    this._lastHoverMs = nowMs;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1174.66, now);
    osc.frequency.exponentialRampToValueAtTime(1318.5, now + 0.04);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.022, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.onended = () => {
      try { osc.disconnect(); g.disconnect(); } catch { /* ignore */ }
    };
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playLanternUndo() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 392.0].forEach((freq, i) => {
      const at = now + i * 0.055;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, at);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, at + 0.11);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.055, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.onended = () => {
        try { osc.disconnect(); g.disconnect(); } catch { /* ignore */ }
      };
      osc.start(at);
      osc.stop(at + 0.18);
    });
  }

  playSealStamp() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime + 0.34;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(64, now + 0.11);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.14, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.onended = () => {
      try { osc.disconnect(); g.disconnect(); } catch { /* ignore */ }
    };
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playBulletTimeEnter() {
    this.setBulletTime(true);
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
    this.setBulletTime(false);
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

  playPerfectIaiGlint() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [1567.98, 2349.32].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.018);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + i * 0.018);
      g.gain.exponentialRampToValueAtTime(0.14 / (i + 1), now + i * 0.018 + 0.005);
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
      osc.start(now + i * 0.018);
      osc.stop(now + 0.36);
    });
  }

  playHyoshigi() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.14].forEach((offset) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1040, now + offset);
      osc.frequency.exponentialRampToValueAtTime(620, now + offset + 0.05);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1350;
      bp.Q.value = 2.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + offset);
      g.gain.exponentialRampToValueAtTime(0.18, now + offset + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.08);
      osc.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      osc.onended = () => {
        try {
          osc.disconnect();
          bp.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      osc.start(now + offset);
      osc.stop(now + offset + 0.09);
    });
  }

  playFinisher() {
    this.setBulletTime(false);
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Deep Kurosawa taiko sub-bass drop
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(105, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.42);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.exponentialRampToValueAtTime(0.36, now + 0.008);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
    sub.connect(sg);
    sg.connect(this.masterGain);
    sub.onended = () => {
      try {
        sub.disconnect();
        sg.disconnect();
      } catch {
        // ignore
      }
    };
    sub.start(now);
    sub.stop(now + 0.5);

    // Metallic katana sheath ring
    [1318.5, 1975.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + 0.04);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.14 / (idx + 1), now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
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
      osc.start(now + 0.04);
      osc.stop(now + 0.64);
    });
  }

  playKegBoom(delaySec = 0) {
    const ctx = this._ensure();
    if (!ctx) return;
    const at = ctx.currentTime + Math.max(0, delaySec);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, at);
    sub.frequency.exponentialRampToValueAtTime(32, at + 0.36);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, at);
    sg.gain.exponentialRampToValueAtTime(0.38, at + 0.008);
    sg.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
    sub.connect(sg);
    sg.connect(this.masterGain);
    sub.onended = () => {
      try { sub.disconnect(); sg.disconnect(); } catch { /* ignore */ }
    };
    sub.start(at);
    sub.stop(at + 0.44);

    if (this._noiseBuf) {
      const n = ctx.createBufferSource();
      n.buffer = this._noiseBuf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, at);
      lp.frequency.exponentialRampToValueAtTime(180, at + 0.28);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, at);
      ng.gain.exponentialRampToValueAtTime(0.32, at + 0.006);
      ng.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(this.masterGain);
      n.onended = () => {
        try { n.disconnect(); lp.disconnect(); ng.disconnect(); } catch { /* ignore */ }
      };
      n.start(at);
      n.stop(at + 0.32);
    }
  }

  playKnockback(delaySec = 0) {
    const ctx = this._ensure();
    if (!ctx) return;
    const at = ctx.currentTime + Math.max(0, delaySec);
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, at);
    osc.frequency.exponentialRampToValueAtTime(68, at + 0.11);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.24, at + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.onended = () => {
      try { osc.disconnect(); g.disconnect(); } catch { /* ignore */ }
    };
    osc.start(at);
    osc.stop(at + 0.14);
  }

  playBonusTurn() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime + 0.05;
    [4, 6, 7, 9].forEach((idx, i) => {
      this._pluckKoto(ctx, PENTATONIC_HZ[idx], now + i * 0.048, 0.14, 0.9, 0.42);
    });
  }

  playLightning(delaySec = 0) {
    const ctx = this._ensure();
    if (!ctx) return;
    const at = ctx.currentTime + Math.max(0, delaySec);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1480, at);
    osc.frequency.exponentialRampToValueAtTime(260, at + 0.12);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.18, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    osc.onended = () => {
      try { osc.disconnect(); bp.disconnect(); g.disconnect(); } catch { /* ignore */ }
    };
    osc.start(at);
    osc.stop(at + 0.14);
  }
}
