/**
 * Lucky Vault (金库轮盘) — Procedural WebAudio Mechanical Vault Synthesizer.
 * 100% Node-safe: gracefully no-ops when AudioContext is unavailable.
 */

const PENTATONIC_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export class LuckyVaultAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _ensureCtx() {
    if (this.muted) return null;
    if (typeof globalThis === 'undefined') return null;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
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

  _tone({ freq = 440, endFreq = null, type = 'triangle', start = 0, duration = 0.1, gain = 0.08, attack = 0.008 }) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), now + duration);
    }

    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(gain, now + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.015);
  }

  /**
   * Mechanical brass ratchet clacks as the 5 vault reels spin up.
   */
  playReelSpin(fast = false) {
    const ticks = fast ? 5 : 9;
    const spacing = fast ? 0.024 : 0.036;
    for (let i = 0; i < ticks; i += 1) {
      this._tone({
        freq: 210 + i * 18,
        endFreq: 130,
        type: 'square',
        start: i * spacing,
        duration: 0.028,
        gain: 0.032,
        attack: 0.003,
      });
    }
  }

  /**
   * Heavy brass tumbler lock thunk as each reel column snaps into place.
   */
  playReelStop(colIndex = 0) {
    const base = 115 + colIndex * 16;
    this._tone({
      freq: base,
      endFreq: 58,
      type: 'triangle',
      duration: 0.075,
      gain: 0.095,
      attack: 0.004,
    });
    this._tone({
      freq: base * 3.1,
      endFreq: base * 2.2,
      type: 'sine',
      duration: 0.045,
      gain: 0.035,
      attack: 0.003,
    });
  }

  /**
   * Ascending metallic coin clink for cell payout cascade.
   */
  playCoinTick(stepIndex = 0) {
    const idx = Math.min(PENTATONIC_HZ.length - 1, Math.max(0, stepIndex));
    const f = PENTATONIC_HZ[idx];
    this._tone({
      freq: f * 2,
      endFreq: f * 2.04,
      type: 'sine',
      duration: 0.09,
      gain: 0.055,
      attack: 0.004,
    });
    this._tone({
      freq: f * 3,
      endFreq: f * 3.01,
      type: 'triangle',
      duration: 0.055,
      gain: 0.025,
      attack: 0.003,
    });
  }

  /**
   * Resonant bass boom + luminous harmonic chord when an adjacency synergy triggers!
   */
  playSynergyBoom(stepIndex = 0, { isMult = false, isExplosive = false } = {}) {
    const note = PENTATONIC_HZ[Math.min(PENTATONIC_HZ.length - 1, 2 + (stepIndex % 8))];
    // Warm sub-bass thump
    this._tone({
      freq: isExplosive ? 135 : 98,
      endFreq: 42,
      type: 'sine',
      duration: isExplosive ? 0.24 : 0.18,
      gain: isExplosive ? 0.14 : 0.1,
      attack: 0.006,
    });
    // Crystalline fifth chord
    this._tone({
      freq: note,
      endFreq: note * (isMult ? 1.5 : 1.02),
      type: 'triangle',
      duration: 0.2,
      gain: 0.07,
      attack: 0.006,
    });
    this._tone({
      freq: note * 1.5,
      endFreq: note * (isMult ? 2.0 : 1.52),
      type: 'sine',
      start: 0.015,
      duration: 0.22,
      gain: 0.05,
      attack: 0.008,
    });
  }

  /**
   * Big spin total payout flourish.
   */
  playPayoutFanfare(amount = 20) {
    const notes = amount >= 80 ? [523.25, 659.25, 783.99, 1046.5] : amount >= 30 ? [440, 554.37, 659.25] : [392, 523.25];
    notes.forEach((f, idx) => {
      this._tone({
        freq: f,
        endFreq: f * 1.01,
        type: 'triangle',
        start: idx * 0.055,
        duration: 0.2,
        gain: 0.075,
        attack: 0.008,
      });
    });
  }

  /**
   * Triumphant vault-latch & brass fanfare on successful Rent payment.
   */
  playRentPaid() {
    const chord = [261.63, 329.63, 392.0, 523.25, 659.25];
    chord.forEach((f, idx) => {
      this._tone({
        freq: f,
        type: idx < 2 ? 'triangle' : 'sine',
        start: idx * 0.065,
        duration: 0.36,
        gain: 0.085,
        attack: 0.01,
      });
    });
  }

  /**
   * Crisp UI confirmation when picking a drafted symbol or relic.
   */
  playDraftPick(isRelic = false) {
    this._tone({
      freq: isRelic ? 523.25 : 440,
      endFreq: isRelic ? 783.99 : 659.25,
      type: 'triangle',
      duration: 0.14,
      gain: 0.075,
      attack: 0.005,
    });
    if (isRelic) {
      this._tone({
        freq: 1046.5,
        type: 'sine',
        start: 0.07,
        duration: 0.24,
        gain: 0.065,
        attack: 0.008,
      });
    }
  }

  /**
   * Clean metallic snip when removing a symbol with a Removal Token.
   */
  playRemove() {
    this._tone({
      freq: 520,
      endFreq: 180,
      type: 'sawtooth',
      duration: 0.11,
      gain: 0.05,
      attack: 0.004,
    });
  }

  /**
   * Low mechanical power-down on bankruptcy.
   */
  playBankrupt() {
    [220, 196, 155.56, 110].forEach((f, idx) => {
      this._tone({
        freq: f,
        endFreq: f * 0.92,
        type: 'sawtooth',
        start: idx * 0.11,
        duration: 0.24,
        gain: 0.065,
        attack: 0.01,
      });
    });
  }
}
