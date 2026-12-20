import test from 'node:test';
import assert from 'node:assert/strict';

import {
  midiToFreq,
  frequencyToNote,
  estimateTapBpm,
  detectPitchHz,
} from '../js/engine.js';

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
