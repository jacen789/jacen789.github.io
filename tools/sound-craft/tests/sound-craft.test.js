import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  midiToFreq,
  frequencyToNote,
  estimateTapBpm,
  formatTimeSignature,
  detectPitchHz,
  SEQ_PRESETS,
  encodeSequencerWav,
} from '../js/engine.js';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('sound-craft converts MIDI notes, frequencies, and cents accurately', () => {
  assert.ok(Math.abs(midiToFreq(69) - 440) < 0.001);
  assert.ok(Math.abs(midiToFreq(60) - 261.6256) < 0.01);

  const a4 = frequencyToNote(440);
  assert.equal(a4.note, 'A4');
  assert.equal(a4.cents, 0);
  assert.equal(a4.inTune, true);

  const sharp = frequencyToNote(448);
  assert.equal(sharp.note, 'A4');
  assert.ok(sharp.cents > 20 && sharp.cents < 40);
  assert.equal(sharp.inTune, false);
});

test('sound-craft estimates tap tempo BPM and detects pure sine pitch via autocorrelation', () => {
  assert.equal(estimateTapBpm([0, 500, 1000, 1500]), 120);
  assert.equal(estimateTapBpm([100]), null);

  const sampleRate = 44100;
  const targetHz = 440;
  const buf = new Float32Array(2048);
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] = Math.sin((2 * Math.PI * targetHz * i) / sampleRate) * 0.5;
  }
  const detected = detectPitchHz(buf, sampleRate);
  assert.ok(detected && Math.abs(detected - targetHz) < 1.5, `Expected ~440Hz, got ${detected}`);
  assert.equal(detectPitchHz(new Float32Array(2048), sampleRate), null);
});

test('sound-craft detectPitchHz removes DC offset and normalizes lags accurately across low and high pitches', () => {
  const sampleRate = 44100;

  // Pure DC offset without AC signal must be treated as silence
  const pureDc = new Float32Array(2048).fill(0.45);
  assert.equal(detectPitchHz(pureDc, sampleRate), null);

  // 440 Hz sine with strong +0.42 DC bias
  const biased440 = new Float32Array(2048);
  for (let i = 0; i < biased440.length; i += 1) {
    biased440[i] = 0.42 + Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.3;
  }
  const hz440 = detectPitchHz(biased440, sampleRate);
  assert.ok(hz440 && Math.abs(hz440 - 440) < 1.2, `Expected ~440Hz with DC offset, got ${hz440}`);

  // Low A2 (110 Hz) with -0.35 DC bias (long lag tests lag normalization)
  const biased110 = new Float32Array(2048);
  for (let i = 0; i < biased110.length; i += 1) {
    biased110[i] = -0.35 + Math.sin((2 * Math.PI * 110 * i) / sampleRate) * 0.35;
  }
  const hz110 = detectPitchHz(biased110, sampleRate);
  assert.ok(hz110 && Math.abs(hz110 - 110) < 1.0, `Expected ~110Hz with DC offset, got ${hz110}`);

  // High pitch (1046.5 Hz / C6) whose half-period is shorter than minLag
  const highC6 = new Float32Array(2048);
  for (let i = 0; i < highC6.length; i += 1) {
    highC6[i] = 0.15 + Math.sin((2 * Math.PI * 1046.5 * i) / sampleRate) * 0.4;
  }
  const hzC6 = detectPitchHz(highC6, sampleRate);
  assert.ok(hzC6 && Math.abs(hzC6 - 1046.5) < 3.0, `Expected ~1046.5Hz, got ${hzC6}`);
});

test('sound-craft formats 2/4, 3/4, 4/4, and 6/8 time signatures accurately', () => {
  assert.equal(formatTimeSignature(2), '2/4');
  assert.equal(formatTimeSignature(3), '3/4');
  assert.equal(formatTimeSignature(4), '4/4');
  assert.equal(formatTimeSignature(6), '6/8');
  assert.equal(formatTimeSignature(99), '4/4');
});

test('sound-craft offline 5x8 sequencer renders valid 16-bit PCM RIFF/WAVE binary', () => {
  const preset = SEQ_PRESETS.orbit;
  const wav = encodeSequencerWav(preset, { bpm: 120, loops: 1, sampleRate: 22050 });
  assert.ok(wav instanceof Uint8Array && wav.byteLength > 44);
  const header = String.fromCharCode(...wav.slice(0, 4), ...wav.slice(8, 12), ...wav.slice(36, 40));
  assert.equal(header, 'RIFFWAVEdata');
  // Verify non-silent audio waveform in PCM payload
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let peak = 0;
  for (let off = 44; off < wav.byteLength; off += 2) {
    const sample = Math.abs(view.getInt16(off, true));
    if (sample > peak) peak = sample;
  }
  assert.ok(peak > 1000, `Expected audible PCM peak > 1000, got ${peak}`);
});

test('sound-craft isolates mic stream from speaker output and maintains accessible markup', () => {
  const appSrc = fs.readFileSync(path.join(APP_ROOT, 'js/app.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  assert.equal(/micSource\.connect\(\s*analyser\s*\)/.test(appSrc), false, 'micSource must not connect to speaker-bound analyser');
  assert.match(appSrc, /micAnalyser/);
  assert.match(htmlSrc, /<h1\b/);
  assert.match(htmlSrc, /aria-controls="panel-metro"/);
  assert.match(htmlSrc, /aria-live="polite"/);
});
