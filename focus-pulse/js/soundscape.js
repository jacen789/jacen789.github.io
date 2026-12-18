/**
 * Focus Pulse — 100% Procedural WebAudio 6-Channel Ambient Soundscape Engine.
 * Zero external audio assets; synthesizes rain, wind, hearth fire, ocean waves,
 * orbital cabin drone, and Tibetan singing-bowl chimes live in the browser.
 * Safely importable in Node.js (AudioContext guarded until user playback).
 */

import { CHANNEL_IDS, PRESETS, clamp, normalizeChannelLevels } from './timer.js';

function getAudioContextCtor() {
  if (typeof globalThis === 'undefined') return null;
  return globalThis.AudioContext || globalThis.webkitAudioContext || null;
}

/**
 * Create a seamless looping stereo buffer by crossfading the tail into the head.
 */
function applySeamlessLoopFade(channelData, fadeSamples) {
  const len = channelData.length;
  const count = Math.min(fadeSamples, Math.floor(len / 4));
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const fadeIn = Math.sin(t * Math.PI * 0.5);
    const fadeOut = Math.cos(t * Math.PI * 0.5);
    const tailIdx = len - count + i;
    channelData[i] = channelData[i] * fadeIn + channelData[tailIdx] * fadeOut;
  }
  return channelData.subarray(0, len - count);
}

/**
 * Generate decorrelated stereo Pink Noise buffer (Paul Kellet 7-pole approximation).
 */
function createPinkNoiseBuffer(ctx, durationSec = 6) {
  const fadeSec = 0.28;
  const totalSamples = Math.floor(ctx.sampleRate * (durationSec + fadeSec));
  const fadeSamples = Math.floor(ctx.sampleRate * fadeSec);
  const outSamples = totalSamples - fadeSamples;
  const buffer = ctx.createBuffer(2, outSamples, ctx.sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(totalSamples);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < totalSamples; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
      raw[i] = pink * 0.11;
    }
    buffer.getChannelData(ch).set(applySeamlessLoopFade(raw, fadeSamples));
  }
  return buffer;
}

/**
 * Generate decorrelated stereo Brown Noise buffer (leaky integrator).
 */
function createBrownNoiseBuffer(ctx, durationSec = 6) {
  const fadeSec = 0.32;
  const totalSamples = Math.floor(ctx.sampleRate * (durationSec + fadeSec));
  const fadeSamples = Math.floor(ctx.sampleRate * fadeSec);
  const outSamples = totalSamples - fadeSamples;
  const buffer = ctx.createBuffer(2, outSamples, ctx.sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(totalSamples);
    let last = 0;
    for (let i = 0; i < totalSamples; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      raw[i] = clamp(last * 3.1, -0.95, 0.95);
    }
    buffer.getChannelData(ch).set(applySeamlessLoopFade(raw, fadeSamples));
  }
  return buffer;
}

/**
 * Generate short mono white-noise burst buffer for realistic fireplace crackles.
 */
function createCrackleNoiseBuffer(ctx) {
  const len = Math.floor(ctx.sampleRate * 0.09);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const env = Math.pow(1 - i / len, 2.2);
    data[i] = (Math.random() * 2 - 1) * env;
  }
  return buffer;
}

/**
 * Compute RMS meter level (0..1) from a tiny AnalyserNode time-domain frame.
 */
function sampleAnalyserRms(analyser, scratch) {
  if (!analyser) return 0;
  analyser.getByteTimeDomainData(scratch);
  let sumSq = 0;
  for (let i = 0; i < scratch.length; i++) {
    const centered = (scratch[i] - 128) / 128;
    sumSq += centered * centered;
  }
  const rms = Math.sqrt(sumSq / scratch.length);
  return clamp(rms * 4.2, 0, 1);
}

export class SoundscapeEngine {
  constructor({
    initialLevels = PRESETS[0].levels,
    masterVolume = 0.78,
  } = {}) {
    this.levels = normalizeChannelLevels(initialLevels);
    this.muted = Object.fromEntries(CHANNEL_IDS.map((id) => [id, false]));
    this.masterVolume = clamp(masterVolume, 0, 1);
    this.isPlaying = false;

    this.ctx = null;
    this.masterGain = null;
    this.chimeOutputGain = null;
    this.analyser = null;
    this._channels = new Map();
    this._buffers = null;
    this._timers = {
      rainDrop: null,
      fireCrackle: null,
      chimeBowl: null,
    };
    this._meterScratch = new Uint8Array(64);
    this._lastBowlIndex = -1;
  }

  isSupported() {
    return Boolean(getAudioContextCtor());
  }

  getState() {
    return {
      isPlaying: this.isPlaying,
      masterVolume: this.masterVolume,
      levels: { ...this.levels },
      muted: { ...this.muted },
    };
  }

  hasAudibleChannel() {
    return CHANNEL_IDS.some((id) => !this.muted[id] && this.levels[id] > 0.005);
  }

  _effectiveChannelGain(id) {
    if (this.muted[id]) return 0;
    const raw = clamp(this.levels[id] ?? 0, 0, 1);
    // Gentle musical curve so lower slider values remain nuanced and subtle.
    return Math.pow(raw, 1.35);
  }

  _ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Mastering bus for continuous ambient layers
    const mixBus = ctx.createGain();
    mixBus.gain.value = 1;

    // Subtle analog high-shelf softening to prevent ear fatigue during multi-hour focus
    const airTamer = ctx.createBiquadFilter();
    airTamer.type = 'highshelf';
    airTamer.frequency.value = 6200;
    airTamer.gain.value = -2.8;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -11;
    limiter.knee.value = 18;
    limiter.ratio.value = 3.2;
    limiter.attack.value = 0.018;
    limiter.release.value = 0.24;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;

    // Separate chime bus so timer completion & task check chimes still sound when ambient bed is paused
    const chimeOutputGain = ctx.createGain();
    chimeOutputGain.gain.value = clamp(this.masterVolume, 0.25, 1);

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.84;

    mixBus.connect(airTamer);
    airTamer.connect(limiter);
    limiter.connect(masterGain);
    masterGain.connect(analyser);
    chimeOutputGain.connect(analyser);
    analyser.connect(ctx.destination);

    this.masterGain = masterGain;
    this.chimeOutputGain = chimeOutputGain;
    this.analyser = analyser;

    this._buffers = {
      pink: createPinkNoiseBuffer(ctx, 6),
      brown: createBrownNoiseBuffer(ctx, 6),
      crackle: createCrackleNoiseBuffer(ctx),
    };

    this._buildRainChannel(ctx, mixBus);
    this._buildWindChannel(ctx, mixBus);
    this._buildFireChannel(ctx, mixBus);
    this._buildOceanChannel(ctx, mixBus);
    this._buildCabinChannel(ctx, mixBus);
    this._buildChimeChannel(ctx, mixBus);

    // Sync initial gains
    const now = ctx.currentTime;
    for (const id of CHANNEL_IDS) {
      const ch = this._channels.get(id);
      if (ch) {
        ch.gainNode.gain.setValueAtTime(this._effectiveChannelGain(id), now);
      }
    }

    return ctx;
  }

  _createChannelStage(ctx, dest) {
    const input = ctx.createGain();
    input.gain.value = 1;

    const gainNode = ctx.createGain();
    gainNode.gain.value = 0;

    const meter = ctx.createAnalyser();
    meter.fftSize = 64;
    meter.smoothingTimeConstant = 0.78;

    input.connect(gainNode);
    gainNode.connect(meter);
    meter.connect(dest);

    return { input, gainNode, meter };
  }

  _createLoopingNoise(ctx, buffer, playbackRate = 1) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = playbackRate;
    src.start(0, Math.random() * Math.max(0.1, buffer.duration - 0.1));
    return src;
  }

  _buildRainChannel(ctx, dest) {
    const stage = this._createChannelStage(ctx, dest);

    // Steady rain curtain
    const bedSrc = this._createLoopingNoise(ctx, this._buffers.pink, 1.0);
    const bedHp = ctx.createBiquadFilter();
    bedHp.type = 'highpass';
    bedHp.frequency.value = 230;
    const bedLp = ctx.createBiquadFilter();
    bedLp.type = 'lowpass';
    bedLp.frequency.value = 3300;
    bedLp.Q.value = 0.55;
    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.58;
    bedSrc.connect(bedHp).connect(bedLp).connect(bedGain).connect(stage.input);

    // Windowpane gentle mid-shimmer with slow atmospheric drift
    const paneSrc = this._createLoopingNoise(ctx, this._buffers.pink, 0.92);
    const paneBp = ctx.createBiquadFilter();
    paneBp.type = 'bandpass';
    paneBp.frequency.value = 1280;
    paneBp.Q.value = 0.95;
    const paneGain = ctx.createGain();
    paneGain.gain.value = 0.24;

    const driftLfo = ctx.createOscillator();
    driftLfo.type = 'sine';
    driftLfo.frequency.value = 0.075;
    const driftDepth = ctx.createGain();
    driftDepth.gain.value = 240;
    driftLfo.connect(driftDepth).connect(paneBp.frequency);
    driftLfo.start();

    paneSrc.connect(paneBp).connect(paneGain).connect(stage.input);

    this._channels.set('rain', stage);
  }

  _buildWindChannel(ctx, dest) {
    const stage = this._createChannelStage(ctx, dest);

    const buildBand = ({ rate, baseFreq, q, lfoHz, sweepHz, panVal, amp, ampLfoHz }) => {
      const src = this._createLoopingNoise(ctx, this._buffers.pink, rate);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = baseFreq;
      bp.Q.value = q;

      const freqLfo = ctx.createOscillator();
      freqLfo.type = 'sine';
      freqLfo.frequency.value = lfoHz;
      const freqDepth = ctx.createGain();
      freqDepth.gain.value = sweepHz;
      freqLfo.connect(freqDepth).connect(bp.frequency);
      freqLfo.start();

      const gustGain = ctx.createGain();
      gustGain.gain.value = amp;
      const ampLfo = ctx.createOscillator();
      ampLfo.type = 'sine';
      ampLfo.frequency.value = ampLfoHz;
      const ampDepth = ctx.createGain();
      ampDepth.gain.value = amp * 0.42;
      ampLfo.connect(ampDepth).connect(gustGain.gain);
      ampLfo.start();

      const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.value = panVal;
        src.connect(bp).connect(gustGain).connect(panner).connect(stage.input);
      } else {
        src.connect(bp).connect(gustGain).connect(stage.input);
      }
    };

    buildBand({ rate: 0.98, baseFreq: 390, q: 2.6, lfoHz: 0.085, sweepHz: 210, panVal: -0.4, amp: 0.56, ampLfoHz: 0.06 });
    buildBand({ rate: 1.05, baseFreq: 760, q: 3.4, lfoHz: 0.125, sweepHz: 310, panVal: 0.4, amp: 0.34, ampLfoHz: 0.095 });

    this._channels.set('wind', stage);
  }

  _buildFireChannel(ctx, dest) {
    const stage = this._createChannelStage(ctx, dest);

    // Warm low hearth rumble
    const rumbleSrc = this._createLoopingNoise(ctx, this._buffers.brown, 0.94);
    const rumbleLp = ctx.createBiquadFilter();
    rumbleLp.type = 'lowpass';
    rumbleLp.frequency.value = 185;
    rumbleLp.Q.value = 0.7;

    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.85;
    const flickerLfo = ctx.createOscillator();
    flickerLfo.type = 'sine';
    flickerLfo.frequency.value = 0.29;
    const flickerDepth = ctx.createGain();
    flickerDepth.gain.value = 0.14;
    flickerLfo.connect(flickerDepth).connect(rumbleGain.gain);
    flickerLfo.start();

    rumbleSrc.connect(rumbleLp).connect(rumbleGain).connect(stage.input);

    // Soft ember warmth bed
    const emberSrc = this._createLoopingNoise(ctx, this._buffers.pink, 1.0);
    const emberBp = ctx.createBiquadFilter();
    emberBp.type = 'bandpass';
    emberBp.frequency.value = 460;
    emberBp.Q.value = 1.1;
    const emberGain = ctx.createGain();
    emberGain.gain.value = 0.15;
    emberSrc.connect(emberBp).connect(emberGain).connect(stage.input);

    this._channels.set('fire', stage);
  }

  _buildOceanChannel(ctx, dest) {
    const stage = this._createChannelStage(ctx, dest);

    // Deep rolling tide body
    const swellSrc = this._createLoopingNoise(ctx, this._buffers.brown, 0.88);
    const swellLp = ctx.createBiquadFilter();
    swellLp.type = 'lowpass';
    swellLp.frequency.value = 340;
    const swellGain = ctx.createGain();
    swellGain.gain.value = 0.56;

    // Foamy surf wash modulated by 0.11 Hz wave cycle
    const surfSrc = this._createLoopingNoise(ctx, this._buffers.pink, 0.96);
    const surfLp = ctx.createBiquadFilter();
    surfLp.type = 'lowpass';
    surfLp.frequency.value = 980;
    surfLp.Q.value = 0.65;
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0.42;

    // 0.11 Hz primary wave cycle (~9.1s)
    const waveLfo = ctx.createOscillator();
    waveLfo.type = 'sine';
    waveLfo.frequency.value = 0.11;

    const surfAmpDepth = ctx.createGain();
    surfAmpDepth.gain.value = 0.30;
    waveLfo.connect(surfAmpDepth).connect(surfGain.gain);

    const surfFreqDepth = ctx.createGain();
    surfFreqDepth.gain.value = 680;
    waveLfo.connect(surfFreqDepth).connect(surfLp.frequency);

    const swellAmpDepth = ctx.createGain();
    swellAmpDepth.gain.value = 0.24;
    waveLfo.connect(swellAmpDepth).connect(swellGain.gain);

    waveLfo.start();

    // Subtle slower second tide harmonic for organic wave variation
    const driftLfo = ctx.createOscillator();
    driftLfo.type = 'sine';
    driftLfo.frequency.value = 0.037;
    const driftDepth = ctx.createGain();
    driftDepth.gain.value = 180;
    driftLfo.connect(driftDepth).connect(surfLp.frequency);
    driftLfo.start();

    swellSrc.connect(swellLp).connect(swellGain).connect(stage.input);
    surfSrc.connect(surfLp).connect(surfGain).connect(stage.input);

    this._channels.set('ocean', stage);
  }

  _buildCabinChannel(ctx, dest) {
    const stage = this._createChannelStage(ctx, dest);

    // Deep Orbital Titanium cabin hull drone
    const hullSrc = this._createLoopingNoise(ctx, this._buffers.brown, 0.82);
    const hullLp = ctx.createBiquadFilter();
    hullLp.type = 'lowpass';
    hullLp.frequency.value = 135;
    hullLp.Q.value = 0.85;
    const hullGain = ctx.createGain();
    hullGain.gain.value = 0.78;
    hullSrc.connect(hullLp).connect(hullGain).connect(stage.input);

    // Gentle pressurized airflow
    const airSrc = this._createLoopingNoise(ctx, this._buffers.pink, 0.9);
    const airBp = ctx.createBiquadFilter();
    airBp.type = 'bandpass';
    airBp.frequency.value = 285;
    airBp.Q.value = 1.45;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.11;
    airSrc.connect(airBp).connect(airGain).connect(stage.input);

    // Ultra-subtle harmonic 110Hz / 165Hz fifth warmth
    const harmonicLp = ctx.createBiquadFilter();
    harmonicLp.type = 'lowpass';
    harmonicLp.frequency.value = 340;
    const harmonicGain = ctx.createGain();
    harmonicGain.gain.value = 0.052;

    const breathLfo = ctx.createOscillator();
    breathLfo.type = 'sine';
    breathLfo.frequency.value = 0.055;
    const breathDepth = ctx.createGain();
    breathDepth.gain.value = 0.014;
    breathLfo.connect(breathDepth).connect(harmonicGain.gain);
    breathLfo.start();

    const oscRoot = ctx.createOscillator();
    oscRoot.type = 'sine';
    oscRoot.frequency.value = 110;
    const rootGain = ctx.createGain();
    rootGain.gain.value = 0.65;

    const oscFifth = ctx.createOscillator();
    oscFifth.type = 'sine';
    oscFifth.frequency.value = 165;
    const fifthGain = ctx.createGain();
    fifthGain.gain.value = 0.36;

    oscRoot.connect(rootGain).connect(harmonicLp);
    oscFifth.connect(fifthGain).connect(harmonicLp);
    harmonicLp.connect(harmonicGain).connect(stage.input);

    oscRoot.start();
    oscFifth.start();

    this._channels.set('cabin', stage);
  }

  _buildChimeChannel(ctx, dest) {
    // Periodic Tibetan singing-bowl & wooden pulse events feed directly into stage.input
    const stage = this._createChannelStage(ctx, dest);
    this._channels.set('chime', stage);
  }

  _startSchedulers() {
    this._stopSchedulers();
    this._scheduleRainDrop();
    this._scheduleFireCrackle();
    this._scheduleChimeBowl(true);
  }

  _stopSchedulers() {
    for (const key of Object.keys(this._timers)) {
      if (this._timers[key] !== null) {
        clearTimeout(this._timers[key]);
        this._timers[key] = null;
      }
    }
  }

  _scheduleRainDrop() {
    if (!this.isPlaying) return;
    const delay = 140 + Math.random() * 520;
    this._timers.rainDrop = setTimeout(() => {
      if (!this.isPlaying) return;
      if (this._effectiveChannelGain('rain') > 0.02) {
        this._triggerRainDrop();
      }
      this._scheduleRainDrop();
    }, delay);
  }

  _triggerRainDrop() {
    const ctx = this.ctx;
    const stage = this._channels.get('rain');
    if (!ctx || !stage || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    const startFreq = 920 + Math.random() * 1450;
    const dur = 0.042 + Math.random() * 0.036;
    const peak = 0.022 + Math.random() * 0.045;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 1.22, now + dur);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = (Math.random() * 2 - 1) * 0.72;
      osc.connect(env).connect(panner).connect(stage.input);
    } else {
      osc.connect(env).connect(stage.input);
    }

    osc.start(now);
    osc.stop(now + dur + 0.015);
  }

  _scheduleFireCrackle() {
    if (!this.isPlaying) return;
    const delay = 55 + Math.random() * 340;
    this._timers.fireCrackle = setTimeout(() => {
      if (!this.isPlaying) return;
      if (this._effectiveChannelGain('fire') > 0.02) {
        this._triggerFireCrackle();
      }
      this._scheduleFireCrackle();
    }, delay);
  }

  _triggerFireCrackle() {
    const ctx = this.ctx;
    const stage = this._channels.get('fire');
    if (!ctx || !stage || !this._buffers || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._buffers.crackle;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800 + Math.random() * 3800;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100 + Math.random() * 2900;
    bp.Q.value = 1.6 + Math.random() * 2.2;

    const env = ctx.createGain();
    const isSnap = Math.random() < 0.24;
    const peak = isSnap ? 0.22 + Math.random() * 0.24 : 0.06 + Math.random() * 0.11;
    const dur = isSnap ? 0.022 + Math.random() * 0.02 : 0.008 + Math.random() * 0.012;

    env.gain.setValueAtTime(peak, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = (Math.random() * 2 - 1) * 0.6;
      src.connect(hp).connect(bp).connect(env).connect(panner).connect(stage.input);
    } else {
      src.connect(hp).connect(bp).connect(env).connect(stage.input);
    }

    src.start(now);
    src.stop(now + dur + 0.015);
  }

  _scheduleChimeBowl(isInitial = false) {
    if (!this.isPlaying) return;
    // Periodically strike every 10-18s (quick introductory bloom on first start if chime is raised)
    const delay = isInitial ? 2200 + Math.random() * 1400 : 10000 + Math.random() * 8000;
    this._timers.chimeBowl = setTimeout(() => {
      if (!this.isPlaying) return;
      if (this._effectiveChannelGain('chime') > 0.02) {
        this._triggerAmbientBowl();
      }
      this._scheduleChimeBowl(false);
    }, delay);
  }

  _triggerAmbientBowl() {
    const ctx = this.ctx;
    const stage = this._channels.get('chime');
    if (!ctx || !stage || ctx.state !== 'running') return;

    const fundamentals = [216, 256, 288, 324, 384];
    let idx = Math.floor(Math.random() * fundamentals.length);
    if (idx === this._lastBowlIndex) {
      idx = (idx + 1) % fundamentals.length;
    }
    this._lastBowlIndex = idx;

    // 75% singing bowl overtone resonance, 25% soft temple woodblock pulse
    if (Math.random() < 0.78) {
      this._synthesizeSingingBowl(ctx, stage.input, {
        fundamental: fundamentals[idx],
        gainScale: 0.42,
        duration: 6.4,
        pan: (Math.random() * 2 - 1) * 0.28,
      });
    } else {
      this._synthesizeWoodblock(ctx, stage.input, {
        freq: 540 + Math.random() * 140,
        gainScale: 0.34,
        pan: (Math.random() * 2 - 1) * 0.25,
      });
    }
  }

  _synthesizeSingingBowl(ctx, destination, {
    fundamental = 256,
    gainScale = 0.45,
    duration = 5.5,
    pan = 0,
  } = {}) {
    const now = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(gainScale, now + 0.045);
    out.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = pan;
      out.connect(panner).connect(destination);
    } else {
      out.connect(destination);
    }

    // Authentic bronze singing-bowl partials with subtle slow shimmer beating
    const partials = [
      { ratio: 1.0, amp: 0.55, decay: duration, detuneHz: 0 },
      { ratio: 1.0, amp: 0.22, decay: duration * 0.92, detuneHz: 0.55 },
      { ratio: 2.756, amp: 0.24, decay: duration * 0.68, detuneHz: -0.4 },
      { ratio: 5.404, amp: 0.09, decay: duration * 0.42, detuneHz: 0.8 },
    ];

    for (const part of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(fundamental * part.ratio + part.detuneHz, now);

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(part.amp, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + part.decay);

      osc.connect(g).connect(out);
      osc.start(now);
      osc.stop(now + part.decay + 0.08);
    }
  }

  _synthesizeWoodblock(ctx, destination, { freq = 620, gainScale = 0.32, pan = 0 } = {}) {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const bp = ctx.createBiquadFilter();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.15, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.025);

    bp.type = 'bandpass';
    bp.frequency.value = freq * 1.08;
    bp.Q.value = 5.5;

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gainScale, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = pan;
      osc.connect(bp).connect(env).connect(panner).connect(destination);
    } else {
      osc.connect(bp).connect(env).connect(destination);
    }

    osc.start(now);
    osc.stop(now + 0.2);
  }

  async play() {
    const ctx = this._ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    this.isPlaying = true;
    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(this.masterVolume, now, 0.12);
    this._startSchedulers();
    return true;
  }

  pause() {
    this.isPlaying = false;
    this._stopSchedulers();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(0, now, 0.09);
  }

  async toggle() {
    if (this.isPlaying) {
      this.pause();
      return false;
    }
    return this.play();
  }

  setMasterVolume(volume) {
    this.masterVolume = clamp(volume, 0, 1);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.chimeOutputGain) {
      this.chimeOutputGain.gain.setTargetAtTime(clamp(this.masterVolume, 0.25, 1), now, 0.04);
    }
    if (this.isPlaying && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, now, 0.05);
    }
  }

  setChannelLevel(id, level) {
    if (!CHANNEL_IDS.includes(id)) return;
    const prevLevel = this.levels[id] ?? 0;
    const nextLevel = clamp(level, 0, 1);
    this.levels[id] = nextLevel;

    // Auto-unmute if user drags a muted channel slider upward intentionally
    if (nextLevel > 0 && this.muted[id]) {
      this.muted[id] = false;
    }

    if (this.ctx) {
      const stage = this._channels.get(id);
      if (stage) {
        stage.gainNode.gain.setTargetAtTime(this._effectiveChannelGain(id), this.ctx.currentTime, 0.045);
      }
      // Give immediate gentle singing-bowl feedback when user raises chime from 0 while playing
      if (id === 'chime' && this.isPlaying && prevLevel <= 0.01 && nextLevel > 0.05) {
        this._triggerAmbientBowl();
      }
    }
  }

  setChannelMuted(id, muted) {
    if (!CHANNEL_IDS.includes(id)) return;
    this.muted[id] = Boolean(muted);
    if (this.ctx) {
      const stage = this._channels.get(id);
      if (stage) {
        stage.gainNode.gain.setTargetAtTime(this._effectiveChannelGain(id), this.ctx.currentTime, 0.04);
      }
    }
  }

  applyPreset(levels) {
    const normalized = normalizeChannelLevels(levels);
    for (const id of CHANNEL_IDS) {
      this.levels[id] = normalized[id];
      if (normalized[id] > 0) {
        this.muted[id] = false;
      }
      if (this.ctx) {
        const stage = this._channels.get(id);
        if (stage) {
          stage.gainNode.gain.setTargetAtTime(this._effectiveChannelGain(id), this.ctx.currentTime, 0.11);
        }
      }
    }
  }

  /**
   * Play a ceremonial Tibetan Singing Bowl completion chime (works even when ambient bed is paused).
   */
  async playCompletionChime(completedPhase = 'focus') {
    const ctx = this._ensureContext();
    if (!ctx || !this.chimeOutputGain) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }

    const baseFreq = completedPhase === 'focus' ? 256 : 216;
    const harmonicFreq = completedPhase === 'focus' ? 384 : 324;

    this._synthesizeSingingBowl(ctx, this.chimeOutputGain, {
      fundamental: baseFreq,
      gainScale: 0.42,
      duration: 5.4,
      pan: -0.14,
    });

    setTimeout(() => {
      if (!this.ctx || !this.chimeOutputGain) return;
      this._synthesizeSingingBowl(this.ctx, this.chimeOutputGain, {
        fundamental: harmonicFreq,
        gainScale: 0.28,
        duration: 4.8,
        pan: 0.16,
      });
    }, 420);

    return true;
  }

  /**
   * Play a crisp warm brass confirmation sparkle when checking off a task.
   */
  async playTaskCheckChime() {
    const ctx = this._ensureContext();
    if (!ctx || !this.chimeOutputGain) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }

    const now = ctx.currentTime;
    const notes = [528, 792];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.085;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(0.14 - idx * 0.03, start + 0.014);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
      osc.connect(env).connect(this.chimeOutputGain);
      osc.start(start);
      osc.stop(start + 0.6);
    });
    return true;
  }

  /**
   * Read frequency & time-domain snapshots for the live concentric ring visualizer.
   */
  sampleMasterAnalyser(freqOut, waveOut) {
    if (!this.analyser) return false;
    if (freqOut) this.analyser.getByteFrequencyData(freqOut);
    if (waveOut) this.analyser.getByteTimeDomainData(waveOut);
    return true;
  }

  /**
   * Read per-channel real-time acoustic RMS meters (0..1).
   */
  sampleChannelMeters() {
    const levels = {};
    for (const id of CHANNEL_IDS) {
      if (!this.isPlaying || this.muted[id] || this.levels[id] <= 0.005) {
        levels[id] = 0;
        continue;
      }
      const stage = this._channels.get(id);
      levels[id] = stage ? sampleAnalyserRms(stage.meter, this._meterScratch) : 0;
    }
    return levels;
  }

  dispose() {
    this._stopSchedulers();
    this.isPlaying = false;
    if (this.ctx) {
      try {
        this.ctx.close();
      } catch {
        // Ignore close error on detached context
      }
      this.ctx = null;
    }
    this._channels.clear();
  }
}
