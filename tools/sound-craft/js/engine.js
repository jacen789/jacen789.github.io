/**
 * SOUND CRAFT · Pure Acoustic Math Engine (Node-safe, ~110 lines).
 * Equal-temperament pitch conversion, Tap-Tempo BPM estimator, and autocorrelation pitch detector.
 */

import { clamp } from '../../../shared/app-kit.js';

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const PIANO_KEYS = [
  { midi: 60, note: 'C4', key: 'A', black: false },
  { midi: 61, note: 'C#4', key: 'W', black: true },
  { midi: 62, note: 'D4', key: 'S', black: false },
  { midi: 63, note: 'D#4', key: 'E', black: true },
  { midi: 64, note: 'E4', key: 'D', black: false },
  { midi: 65, note: 'F4', key: 'F', black: false },
  { midi: 66, note: 'F#4', key: 'T', black: true },
  { midi: 67, note: 'G4', key: 'G', black: false },
  { midi: 68, note: 'G#4', key: 'Y', black: true },
  { midi: 69, note: 'A4', key: 'H', black: false },
  { midi: 70, note: 'A#4', key: 'U', black: true },
  { midi: 71, note: 'B4', key: 'J', black: false },
  { midi: 72, note: 'C5', key: 'K', black: false },
  { midi: 73, note: 'C#5', key: 'O', black: true },
  { midi: 74, note: 'D5', key: 'L', black: false },
  { midi: 75, note: 'D#5', key: 'P', black: true },
  { midi: 76, note: 'E5', key: ';', black: false },
];

export function midiToFreq(midi, refA4 = 440) {
  return refA4 * Math.pow(2, (midi - 69) / 12);
}

export function frequencyToNote(hz, refA4 = 440) {
  if (!Number.isFinite(hz) || hz <= 0) return null;
  const exactMidi = 69 + 12 * Math.log2(hz / refA4);
  const nearest = Math.round(exactMidi);
  const cents = Math.round((exactMidi - nearest) * 100);
  const name = NOTE_NAMES[((nearest % 12) + 12) % 12];
  const octave = Math.floor(nearest / 12) - 1;
  return {
    midi: nearest,
    note: `${name}${octave}`,
    cents,
    targetHz: midiToFreq(nearest, refA4),
    inTune: Math.abs(cents) <= 5,
  };
}

export function estimateTapBpm(timestampsMs) {
  if (!Array.isArray(timestampsMs) || timestampsMs.length < 2) return null;
  const intervals = [];
  for (let i = 1; i < timestampsMs.length; i += 1) {
    const dt = timestampsMs[i] - timestampsMs[i - 1];
    if (dt >= 180 && dt <= 2200) intervals.push(dt);
  }
  if (!intervals.length) return null;
  const avgMs = intervals.reduce((s, v) => s + v, 0) / intervals.length;
  return clamp(Math.round(60000 / avgMs), 30, 240);
}

export function formatTimeSignature(beatsPerBar) {
  const beats = [2, 3, 4, 6].includes(Number(beatsPerBar)) ? Number(beatsPerBar) : 4;
  const beatUnit = beats === 6 ? 8 : 4;
  return `${beats}/${beatUnit}`;
}

/**
 * Autocorrelation pitch detector with DC-offset removal, lag normalization,
 * and parabolic peak refinement (60 Hz – 1400 Hz).
 */
export function detectPitchHz(buffer, sampleRate = 44100) {
  const n = buffer?.length || 0;
  if (n < 256) return null;

  // 1. Remove DC bias so microphone offsets cannot pass the RMS gate or skew correlation
  let mean = 0;
  for (let i = 0; i < n; i += 1) mean += buffer[i];
  mean /= n;

  const centered = new Float32Array(n);
  let sqSum = 0;
  for (let i = 0; i < n; i += 1) {
    const v = buffer[i] - mean;
    centered[i] = v;
    sqSum += v * v;
  }
  const variance = sqSum / n;
  const rms = Math.sqrt(variance);
  if (rms < 0.012 || variance <= 1e-12) return null;

  const minLag = Math.max(8, Math.floor(sampleRate / 1400));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / 60));
  if (maxLag <= minLag + 1) return null;

  // 2. Lag-normalized autocorrelation r(lag) = (sum / (n - lag)) / variance
  const corr = new Float32Array(maxLag + 2);
  let passedZero = false;
  for (let lag = 1; lag <= maxLag + 1 && lag < n; lag += 1) {
    let sum = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i += 1) sum += centered[i] * centered[i + lag];
    const norm = (sum / limit) / variance;
    corr[lag] = norm;
    if (lag < minLag && norm < 0) passedZero = true;
  }

  // 3. Collect local peaks after first zero-crossing to avoid subharmonic (octave-down) lock
  const peaks = [];
  let maxPeak = 0;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    const v = corr[lag];
    if (v < 0) passedZero = true;
    if (passedZero && v > 0 && v >= corr[lag - 1] && v >= corr[lag + 1]) {
      peaks.push(lag);
      if (v > maxPeak) maxPeak = v;
    }
  }

  // Reject unpitched noise
  if (!peaks.length || maxPeak < 0.35) return null;

  // Pick the earliest strong fundamental peak (>= 90% of global maximum)
  const threshold = maxPeak * 0.9;
  const bestLag = peaks.find((lag) => corr[lag] >= threshold) ?? -1;
  if (bestLag <= minLag || bestLag >= maxLag) return null;

  // 4. Parabolic interpolation around bestLag for sub-sample cent precision
  const y0 = corr[bestLag - 1];
  const y1 = corr[bestLag];
  const y2 = corr[bestLag + 1];
  const denom = 2 * (2 * y1 - y0 - y2);
  const shift = Math.abs(denom) > 1e-6 ? clamp((y2 - y0) / denom, -0.5, 0.5) : 0;
  return sampleRate / (bestLag + shift);
}

export const SEQ_STEPS = 8;

export const SEQ_TRACKS = [
  { id: 'e5', label: 'E5', kind: 'tone', midi: 76 },
  { id: 'd5', label: 'D5', kind: 'tone', midi: 74 },
  { id: 'c5', label: 'C5', kind: 'tone', midi: 72 },
  { id: 'g4', label: 'G4', kind: 'tone', midi: 67 },
  { id: 'kick', label: '底鼓', kind: 'kick', midi: 0 },
];

export const SEQ_PRESETS = {
  orbit: [
    [1, 0, 0, 0, 0, 0, 1, 0],
    [0, 0, 1, 0, 0, 1, 0, 0],
    [0, 1, 0, 0, 1, 0, 0, 1],
    [1, 0, 0, 1, 0, 0, 0, 0],
    [1, 0, 0, 0, 1, 0, 1, 0],
  ],
  pulse: [
    [0, 0, 1, 0, 0, 0, 1, 0],
    [0, 1, 0, 1, 0, 1, 0, 1],
    [1, 0, 0, 0, 1, 0, 0, 0],
    [1, 0, 1, 0, 0, 0, 1, 0],
    [1, 0, 1, 0, 1, 0, 1, 0],
  ],
  clear: [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0],
  ],
};

function oscSample(wave, phase) {
  const frac = phase - Math.floor(phase);
  if (wave === 'square') return frac < 0.5 ? 1 : -1;
  if (wave === 'sawtooth') return 2 * frac - 1;
  if (wave === 'triangle') return 4 * Math.abs(frac - 0.5) - 1;
  return Math.sin(frac * Math.PI * 2);
}

/**
 * Pure offline 16-bit mono PCM WAV synthesizer for the 5×8 step sequencer (Node-safe).
 */
export function encodeSequencerWav(grid, { bpm = 120, wave = 'triangle', loops = 2, sampleRate = 22050 } = {}) {
  const safeBpm = clamp(Number(bpm) || 120, 30, 240);
  const stepSec = 60 / safeBpm / 2; // 8th-note steps
  const totalSteps = SEQ_STEPS * Math.max(1, loops);
  const totalSamples = Math.ceil((totalSteps * stepSec + 0.35) * sampleRate);
  const mix = new Float32Array(totalSamples);

  for (let step = 0; step < totalSteps; step += 1) {
    const col = step % SEQ_STEPS;
    const startSample = Math.floor(step * stepSec * sampleRate);
    for (let row = 0; row < SEQ_TRACKS.length; row += 1) {
      if (!grid?.[row]?.[col]) continue;
      const track = SEQ_TRACKS[row];
      if (track.kind === 'kick') {
        const dur = Math.floor(0.18 * sampleRate);
        let phase = 0;
        for (let i = 0; i < dur && startSample + i < totalSamples; i += 1) {
          const t = i / sampleRate;
          const freq = 140 * Math.exp(-t * 22) + 46;
          phase += freq / sampleRate;
          const env = Math.exp(-t * 18);
          mix[startSample + i] += Math.sin(phase * Math.PI * 2) * env * 0.48;
        }
      } else {
        const freq = midiToFreq(track.midi);
        const dur = Math.floor(Math.min(0.32, stepSec * 1.4) * sampleRate);
        for (let i = 0; i < dur && startSample + i < totalSamples; i += 1) {
          const t = i / sampleRate;
          const attack = Math.min(1, t / 0.008);
          const env = attack * Math.exp(-t * 8.5);
          mix[startSample + i] += oscSample(wave, freq * t) * env * 0.24;
        }
      }
    }
  }

  const dataBytes = totalSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeStr = (off, str) => { for (let i = 0; i < str.length; i += 1) view.setUint8(off + i, str.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < totalSamples; i += 1) {
    const s = clamp(mix[i], -1, 1);
    view.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return new Uint8Array(buf);
}
