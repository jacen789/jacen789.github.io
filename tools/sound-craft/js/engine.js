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

/**
 * Autocorrelation pitch detector with parabolic peak refinement (60 Hz – 1400 Hz).
 */
export function detectPitchHz(buffer, sampleRate = 44100) {
  const n = buffer.length;
  if (n < 256) return null;

  let rms = 0;
  for (let i = 0; i < n; i += 1) rms += buffer[i] * buffer[i];
  rms = Math.sqrt(rms / n);
  if (rms < 0.012) return null;

  const minLag = Math.max(8, Math.floor(sampleRate / 1400));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / 60));

  const corr = new Float32Array(maxLag + 2);
  let bestLag = -1;
  let bestVal = 0;
  let passedZero = false;

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0;
    for (let i = 0; i < n - lag; i += 1) sum += buffer[i] * buffer[i + lag];
    corr[lag] = sum;
    if (sum < 0) passedZero = true;
    if (passedZero && sum > bestVal) {
      bestVal = sum;
      bestLag = lag;
    }
  }

  // Fallback when signal has no negative lobe within [minLag, maxLag]
  if (bestLag < 0) {
    for (let lag = minLag; lag <= maxLag; lag += 1) {
      if (corr[lag] > bestVal) {
        bestVal = corr[lag];
        bestLag = lag;
      }
    }
  }
  if (bestLag <= minLag || bestLag >= maxLag) return null;

  // Parabolic interpolation around bestLag for sub-sample cent precision
  const y0 = corr[bestLag - 1];
  const y1 = corr[bestLag];
  const y2 = corr[bestLag + 1];
  const denom = 2 * (2 * y1 - y0 - y2);
  const shift = Math.abs(denom) > 1e-6 ? clamp((y2 - y0) / denom, -0.5, 0.5) : 0;
  return sampleRate / (bestLag + shift);
}
