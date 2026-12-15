import { mapLengthToNote, mapRadiusToNote } from './scales.js';

export const TIMBRES = [
  { id: 'harp', name: '星铜竖琴', subtitle: 'Cosmic Harp' },
  { id: 'bell', name: '冰晶钟鸣', subtitle: 'Crystal Bell' },
  { id: 'pluck', name: '脉冲合成', subtitle: 'Analog Pluck' },
  { id: 'pad', name: '深空共鸣', subtitle: 'Ambient Pad' },
];

const MAX_ACTIVE_VOICES = 24;

export class SynthEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.72;
    this.reverbMix = 0.42;
    this.timbre = 'harp';
    this.scaleId = 'pentatonic';
    this.rootKey = 'D';
    this.activeVoices = 0;

    this.masterGain = null;
    this.dryGain = null;
    this.reverbSend = null;
    this.delaySend = null;
    this.compressor = null;
    this.analyser = null;
    this.pluckNoiseBuffer = null;
  }

  isReady() {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  async unlock() {
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this._buildMasterBus();
    }
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        return false;
      }
    }
    return this.ctx.state === 'running';
  }

  _buildMasterBus() {
    const ctx = this.ctx;
    if (!ctx) return;

    this.dryGain = ctx.createGain();
    this.reverbSend = ctx.createGain();
    this.delaySend = ctx.createGain();
    this.masterGain = ctx.createGain();
    this.compressor = ctx.createDynamicsCompressor();
    this.analyser = ctx.createAnalyser();

    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.82;

    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.18;

    this.dryGain.gain.value = 0.85;
    this.reverbSend.gain.value = this.reverbMix * 0.65;
    this.delaySend.gain.value = this.reverbMix * 0.3;
    this.masterGain.gain.value = this.enabled ? this.volume : 0;

    // Tiny reusable 16ms noise buffer for tactile plucked-string attack
    const noiseLen = Math.max(128, Math.floor(ctx.sampleRate * 0.016));
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const nData = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      const env = 1 - i / noiseLen;
      nData[i] = (Math.random() * 2 - 1) * env * env;
    }
    this.pluckNoiseBuffer = noiseBuf;

    // Procedural stereo hall impulse response (2.2s smooth exponential tail)
    const convolver = ctx.createConvolver();
    const irLen = Math.floor(ctx.sampleRate * 2.2);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < irLen; i++) {
        const t = i / ctx.sampleRate;
        const env = Math.exp(-t * 2.65) * (1 - Math.exp(-t * 48));
        const white = Math.random() * 2 - 1;
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * env * 0.65;
      }
    }
    convolver.buffer = ir;

    // Stereo ping-pong rhythmic echo
    const delayL = ctx.createDelay(1.0);
    const delayR = ctx.createDelay(1.0);
    delayL.delayTime.value = 0.27;
    delayR.delayTime.value = 0.41;

    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    fbL.gain.value = 0.26;
    fbR.gain.value = 0.24;

    const echoFilter = ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.value = 2600;

    const merger = ctx.createChannelMerger(2);

    this.dryGain.connect(this.compressor);
    this.reverbSend.connect(convolver);
    convolver.connect(this.compressor);

    this.delaySend.connect(delayL);
    delayL.connect(echoFilter);
    echoFilter.connect(fbL);
    fbL.connect(delayR);
    delayR.connect(fbR);
    fbR.connect(delayL);

    delayL.connect(merger, 0, 0);
    delayR.connect(merger, 0, 1);
    merger.connect(this.compressor);

    this.compressor.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(ctx.destination);
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.03);
    }
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val) || 0));
    if (this.masterGain && this.ctx && this.enabled) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  setReverbMix(val) {
    this.reverbMix = Math.max(0, Math.min(1, Number(val) || 0));
    if (this.ctx && this.reverbSend && this.delaySend) {
      this.reverbSend.gain.setTargetAtTime(this.reverbMix * 0.65, this.ctx.currentTime, 0.04);
      this.delaySend.gain.setTargetAtTime(this.reverbMix * 0.3, this.ctx.currentTime, 0.04);
    }
  }

  setTimbre(timbreId) {
    if (TIMBRES.some((t) => t.id === timbreId)) {
      this.timbre = timbreId;
    }
  }

  setScale(scaleId) {
    this.scaleId = scaleId;
  }

  setRoot(rootKey) {
    this.rootKey = rootKey;
  }

  noteForStringLength(len) {
    return mapLengthToNote(len, this.scaleId, this.rootKey);
  }

  noteForRadius(radius) {
    return mapRadiusToNote(radius, this.scaleId, this.rootKey);
  }

  /**
   * Wire voice output through optional StereoPannerNode and wet reverb/delay send,
   * returning a deterministic cleanup function that disconnects all temporary nodes.
   */
  _connectVoice(voiceOut, pan = 0, sendScale = 1.0) {
    const ctx = this.ctx;
    if (!ctx || !this.dryGain) return () => {};

    let panner = null;
    let sendGain = null;
    let targetNode = voiceOut;

    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      voiceOut.connect(panner);
      targetNode = panner;
    }

    targetNode.connect(this.dryGain);
    if (this.reverbSend) {
      sendGain = ctx.createGain();
      sendGain.gain.value = sendScale;
      targetNode.connect(sendGain);
      sendGain.connect(this.reverbSend);
      if (this.delaySend) sendGain.connect(this.delaySend);
    }

    return () => {
      try {
        voiceOut.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
      if (panner) {
        try {
          panner.disconnect();
        } catch {
          // Ignore
        }
      }
      if (sendGain) {
        try {
          sendGain.disconnect();
        } catch {
          // Ignore
        }
      }
    };
  }

  playStringPluck({ freq, intensity = 0.6, pan = 0, brightness = 0.5 }) {
    if (!this.enabled || !this.isReady()) return;
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const vel = Math.max(0.12, Math.min(1.0, intensity));
    const bright = Math.max(0.15, Math.min(1.0, Number(brightness) || 0.5));
    const safeFreq = Math.max(55, Math.min(4200, freq));

    this.activeVoices++;
    const cleanupDelay = this.timbre === 'pad' ? 2.3 : 1.65;

    if (this.timbre === 'bell') {
      this._triggerBell(safeFreq, vel, pan, bright, now, cleanupDelay);
    } else if (this.timbre === 'pluck') {
      this._triggerAnalogPluck(safeFreq, vel, pan, bright, now, cleanupDelay);
    } else if (this.timbre === 'pad') {
      this._triggerPad(safeFreq, vel, pan, bright, now, cleanupDelay);
    } else {
      this._triggerHarp(safeFreq, vel, pan, bright, now, cleanupDelay);
    }
  }

  /**
   * Play a gentle root + fifth audition interval when changing timbre, scale, or root key.
   */
  playAuditionInterval() {
    if (!this.enabled || !this.isReady()) return;
    const rootNote = this.noteForStringLength(410);
    const fifthNote = this.noteForStringLength(245);
    this.playStringPluck({ freq: rootNote.freq, intensity: 0.42, pan: -0.22, brightness: 0.4 });
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        this.playStringPluck({ freq: fifthNote.freq, intensity: 0.38, pan: 0.22, brightness: 0.65 });
      }, 90);
    }
  }

  _triggerHarp(freq, vel, pan, bright, now, dur) {
    const ctx = this.ctx;
    const bScale = 0.65 + bright * 0.85;
    const vGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.35 + bright * 0.9;
    filter.frequency.setValueAtTime(Math.min(11000, freq * (3.6 + vel * 4.5) * bScale), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 1.35), now + 0.85);

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);
    const overtoneGain = ctx.createGain();
    overtoneGain.gain.setValueAtTime((0.18 + bright * 0.2) * vel, now);
    overtoneGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    vGain.gain.setValueAtTime(0.0001, now);
    vGain.gain.linearRampToValueAtTime(0.22 * vel, now + 0.007);
    vGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    vGain.gain.linearRampToValueAtTime(0, now + dur + 0.02);

    osc1.connect(filter);
    osc2.connect(overtoneGain);
    overtoneGain.connect(filter);

    // Tactile 16ms plucked string transient burst
    let noiseSrc = null;
    let noiseFilter = null;
    let noiseGain = null;
    if (this.pluckNoiseBuffer && typeof ctx.createBufferSource === 'function') {
      noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.pluckNoiseBuffer;
      noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.Q.value = 2.0;
      noiseFilter.frequency.setValueAtTime(Math.min(7200, freq * (2.4 + bright * 3.2)), now);
      noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.14 * vel * bScale, now);
      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(vGain);
      noiseSrc.start(now);
    }

    filter.connect(vGain);
    const cleanup = this._connectVoice(vGain, pan, 1.0);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + dur + 0.04);
    osc2.stop(now + dur + 0.04);
    osc1.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      try {
        osc1.disconnect();
        osc2.disconnect();
        overtoneGain.disconnect();
        filter.disconnect();
        noiseSrc?.disconnect();
        noiseFilter?.disconnect();
        noiseGain?.disconnect();
      } catch {
        // Ignore
      }
      cleanup();
    };
  }

  _triggerBell(freq, vel, pan, bright, now, dur) {
    const ctx = this.ctx;
    const bScale = 0.65 + bright * 0.85;
    const vGain = ctx.createGain();
    vGain.gain.setValueAtTime(0.0001, now);
    vGain.gain.linearRampToValueAtTime(0.18 * vel, now + 0.004);
    vGain.gain.exponentialRampToValueAtTime(0.0006, now + dur);
    vGain.gain.linearRampToValueAtTime(0, now + dur + 0.02);

    const partials = [
      { ratio: 1, amp: 0.72, decay: dur },
      { ratio: 2.0, amp: 0.22 * bScale, decay: dur * 0.7 },
      { ratio: 2.756, amp: 0.1 * bScale, decay: dur * 0.42 },
    ];

    const createdOscs = [];
    const createdGains = [];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      const pGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * p.ratio, now);
      pGain.gain.setValueAtTime(p.amp, now);
      pGain.gain.exponentialRampToValueAtTime(0.001, now + p.decay);
      osc.connect(pGain);
      pGain.connect(vGain);
      osc.start(now);
      osc.stop(now + dur + 0.04);
      createdOscs.push(osc);
      createdGains.push(pGain);
    }

    const cleanup = this._connectVoice(vGain, pan, 1.15);
    createdOscs[0].onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      for (let i = 0; i < createdOscs.length; i++) {
        try {
          createdOscs[i].disconnect();
          createdGains[i].disconnect();
        } catch {
          // Ignore
        }
      }
      cleanup();
    };
  }

  _triggerAnalogPluck(freq, vel, pan, bright, now, dur) {
    const ctx = this.ctx;
    const bScale = 0.65 + bright * 0.85;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2.8 + bright * 1.4;
    filter.frequency.setValueAtTime(Math.min(9200, freq * 5.8 * bScale), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(140, freq * 1.3), now + 0.52);

    const actualDur = dur * 0.72;
    const vGain = ctx.createGain();
    vGain.gain.setValueAtTime(0.0001, now);
    vGain.gain.linearRampToValueAtTime(0.16 * vel, now + 0.005);
    vGain.gain.exponentialRampToValueAtTime(0.0008, now + actualDur);
    vGain.gain.linearRampToValueAtTime(0, now + actualDur + 0.02);

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscB.type = 'sawtooth';
    oscA.frequency.setValueAtTime(freq, now);
    oscB.frequency.setValueAtTime(freq, now);
    oscA.detune.value = -4.5;
    oscB.detune.value = 4.5;

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(vGain);
    const cleanup = this._connectVoice(vGain, pan, 0.9);

    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + actualDur + 0.04);
    oscB.stop(now + actualDur + 0.04);
    oscA.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      try {
        oscA.disconnect();
        oscB.disconnect();
        filter.disconnect();
      } catch {
        // Ignore
      }
      cleanup();
    };
  }

  _triggerPad(freq, vel, pan, bright, now, dur) {
    const ctx = this.ctx;
    const bScale = 0.7 + bright * 0.7;
    const vGain = ctx.createGain();
    vGain.gain.setValueAtTime(0.0001, now);
    vGain.gain.linearRampToValueAtTime(0.14 * vel, now + 0.08);
    vGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    vGain.gain.linearRampToValueAtTime(0, now + dur + 0.02);

    const oscRoot = ctx.createOscillator();
    const oscFifth = ctx.createOscillator();
    const fifthGain = ctx.createGain();
    oscRoot.type = 'triangle';
    oscFifth.type = 'sine';
    oscRoot.frequency.setValueAtTime(freq, now);
    oscFifth.frequency.setValueAtTime(freq * 1.5, now);
    fifthGain.gain.value = 0.28 * bScale;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(5400, freq * 3.0 * bScale), now);

    oscRoot.connect(lp);
    oscFifth.connect(fifthGain);
    fifthGain.connect(lp);
    lp.connect(vGain);
    const cleanup = this._connectVoice(vGain, pan, 1.25);

    oscRoot.start(now);
    oscFifth.start(now);
    oscRoot.stop(now + dur + 0.04);
    oscFifth.stop(now + dur + 0.04);
    oscRoot.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      try {
        oscRoot.disconnect();
        oscFifth.disconnect();
        fifthGain.disconnect();
        lp.disconnect();
      } catch {
        // Ignore
      }
      cleanup();
    };
  }

  playPeriapsisChime({ freq, intensity = 0.28, pan = 0 }) {
    if (!this.enabled || !this.isReady()) return;
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const safeFreq = Math.max(180, Math.min(4800, freq));

    this.activeVoices++;
    const dur = 0.72;
    const osc = ctx.createOscillator();
    const vGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(safeFreq, now);
    vGain.gain.setValueAtTime(0.0001, now);
    vGain.gain.linearRampToValueAtTime(0.055 * intensity, now + 0.012);
    vGain.gain.exponentialRampToValueAtTime(0.0005, now + dur);
    vGain.gain.linearRampToValueAtTime(0, now + dur + 0.02);

    osc.connect(vGain);
    const cleanup = this._connectVoice(vGain, pan, 1.15);
    osc.start(now);
    osc.stop(now + dur + 0.04);
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      try {
        osc.disconnect();
      } catch {
        // Ignore
      }
      cleanup();
    };
  }

  playMergerChord({ freq, pan = 0 }) {
    if (!this.enabled || !this.isReady()) return;
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const root = Math.max(70, Math.min(880, freq * 0.5));
    const chord = [root, root * 1.5, root * 2];

    this.activeVoices++;
    const dur = 1.75;
    const vGain = ctx.createGain();
    vGain.gain.setValueAtTime(0.0001, now);
    vGain.gain.linearRampToValueAtTime(0.18, now + 0.016);
    vGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    vGain.gain.linearRampToValueAtTime(0, now + dur + 0.02);

    const oscs = [];
    for (const f of chord) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.connect(vGain);
      osc.start(now);
      osc.stop(now + dur + 0.04);
      oscs.push(osc);
    }

    const cleanup = this._connectVoice(vGain, pan, 1.3);
    oscs[0].onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      for (const osc of oscs) {
        try {
          osc.disconnect();
        } catch {
          // Ignore
        }
      }
      cleanup();
    };
  }

  getWaveformData(targetArray) {
    if (!this.analyser || !this.enabled || !this.isReady()) {
      targetArray.fill(128);
      return false;
    }
    this.analyser.getByteTimeDomainData(targetArray);
    return true;
  }
}
