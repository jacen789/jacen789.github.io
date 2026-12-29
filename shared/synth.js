/**
 * Zero-leak Web Audio procedural synthesizer base class.
 * Centralizes AudioContext lifecycle, master gain, mute toggles, noise buffer caching,
 * throttling, oscillators, arpeggios, and pentatonic combo scaling for all games and tools.
 */

import { gameStorage } from './game-storage.js';

export const AUDIO_MUTE_KEY = 'jacen789_audio_muted_v1';

const PENTATONIC_SEMITONES = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

export function pentatonicFreq(step = 0, baseHz = 261.63) {
  const n = Math.max(0, Math.floor(step));
  const oct = Math.floor(n / 5);
  const idx = n % 5;
  const semi = PENTATONIC_SEMITONES[idx] + oct * 12;
  return baseHz * Math.pow(2, semi / 12);
}

// A trusted click may precede a dynamic import. Keep that same context
// for the eventual synth rather than trying to unlock a second one.
export function openAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  try { return new Ctx(); } catch { return null; }
}

export class Synth {
  constructor(options = {}) {
    if (typeof options === 'boolean') {
      options = { muted: options };
    }
    this._persistKey = options.persist === false
      ? null
      : (typeof options.persistKey === 'string' && options.persistKey ? options.persistKey : AUDIO_MUTE_KEY);
    if (options.muted !== undefined) {
      this.muted = Boolean(options.muted);
    } else if (this._persistKey) {
      const storage = gameStorage({ silent: true });
      this.muted = storage ? storage.getItem(this._persistKey) === '1' : false;
    } else {
      this.muted = false;
    }
    this.masterGain = Number.isFinite(options.gain) ? options.gain : 0.34;
    this.ctx = null;
    this.master = null;
    this._noiseBuf = null;
    this._lastPlayed = new Map();
    this._onLifecycleBound = null;
  }

  _bindLifecycle() {
    if (this._onLifecycleBound || typeof window === 'undefined' || typeof document === 'undefined') return;
    const onSuspend = () => {
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    };
    const onVis = () => {
      if (document.hidden) onSuspend();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onSuspend);
    this._onLifecycleBound = () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onSuspend);
    };
  }

  isMuted() {
    return this.muted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this._persistKey) {
      const storage = gameStorage({ silent: true });
      try {
        storage?.setItem(this._persistKey, this.muted ? '1' : '0');
      } catch {
        // Ignore quota / SecurityError.
      }
    }
    if (this.master && this.ctx) {
      try {
        this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterGain, this.ctx.currentTime, 0.015);
        if (!this.muted && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      } catch {
        // Ignore disposed context errors.
      }
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  toggleMuted() {
    return this.setMuted(!this.muted);
  }

  ensure(context = null) {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      try {
        this.ctx = context || openAudioContext();
        if (!this.ctx) return null;
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.masterGain;
        this.master.connect(this.ctx.destination);
        this._bindLifecycle();
      } catch {
        this.ctx = null;
        this.master = null;
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    const ctx = this.ensure();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  throttle(key, minMs = 45) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this._lastPlayed.get(key);
    if (prev !== undefined && now - prev < minMs) return false;
    this._lastPlayed.set(key, now);
    return true;
  }

  ready(key, minMs = 45) {
    return !this.muted && this.ctx?.state === 'running' && this.throttle(key, minMs);
  }

  pentatonic(step = 0, baseHz = 261.63) {
    return pentatonicFreq(step, baseHz);
  }

  tone(opts = {}) {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const {
      freq = 440,
      endFreq = null,
      type = 'sine',
      dur: rawDur,
      duration,
      gain = 0.16,
      delay = 0,
      attack = 0.005,
      ramp = 'exp',
      detune = 0,
      filterFreq = null,
      filterType = 'lowpass',
      q = 1,
    } = opts;
    const dur = rawDur ?? duration ?? 0.12;

    const start = ctx.currentTime + Math.max(0, delay);
    const stop = start + Math.max(0.015, dur);
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    let filter = null;

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (detune) osc.detune.setValueAtTime(detune, start);
    if (endFreq && endFreq > 0) {
      const safeEnd = Math.max(20, endFreq);
      if (ramp === 'lin') osc.frequency.linearRampToValueAtTime(safeEnd, stop);
      else osc.frequency.exponentialRampToValueAtTime(safeEnd, stop);
    }

    const peak = Math.max(0.0002, gain);
    const attEnd = Math.min(stop - 0.005, start + Math.max(0.002, attack));
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(peak, attEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, stop);

    if (filterFreq && filterFreq > 0) {
      filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(filterFreq, start);
      filter.Q.value = q;
      osc.connect(filter);
      filter.connect(env);
    } else {
      osc.connect(env);
    }
    env.connect(this.master);

    osc.onended = () => {
      try {
        osc.disconnect();
        if (filter) filter.disconnect();
        env.disconnect();
      } catch {
        // Ignore teardown race.
      }
    };
    osc.start(start);
    osc.stop(stop + 0.015);
  }

  noise(opts = {}) {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const {
      dur: rawDur,
      duration,
      gain = 0.12,
      delay = 0,
      attack = 0.003,
      filterFreq = 1400,
      endFilterFreq = null,
      filterType = 'bandpass',
      q = 1.1,
    } = opts;
    const dur = rawDur ?? duration ?? 0.08;

    if (!this._noiseBuf || this._noiseBuf.sampleRate !== ctx.sampleRate) {
      const length = Math.max(1, Math.floor(ctx.sampleRate * 0.6));
      const buf = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuf = buf;
    }

    const start = ctx.currentTime + Math.max(0, delay);
    const stop = start + Math.max(0.015, dur);
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, filterFreq), start);
    if (endFilterFreq && endFilterFreq > 0) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFilterFreq), stop);
    }
    filter.Q.value = q;

    const env = ctx.createGain();
    const peak = Math.max(0.0002, gain);
    const attEnd = Math.min(stop - 0.004, start + Math.max(0.001, attack));
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(peak, attEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, stop);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.master);

    src.onended = () => {
      try {
        src.disconnect();
        filter.disconnect();
        env.disconnect();
      } catch {
        // Ignore teardown race.
      }
    };
    src.start(start);
    src.stop(stop + 0.015);
  }

  arp(notes, opts = {}) {
    const { step = 0.06, delay = 0, ...rest } = opts;
    for (let i = 0; i < notes.length; i++) {
      this.tone({ ...rest, freq: notes[i], delay: delay + i * step });
    }
  }

  dispose() {
    this._onLifecycleBound?.();
    this._onLifecycleBound = null;
    if (!this.ctx) return;
    try {
      this.ctx.close();
    } catch {
      // Ignore already closed context.
    }
    this.ctx = null;
    this.master = null;
    this._noiseBuf = null;
    this._lastPlayed.clear();
  }

  close() {
    this.dispose();
  }
}
