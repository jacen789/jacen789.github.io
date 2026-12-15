export const ROOT_NOTES = {
  C: { key: 'C', label: 'C', midi: 48 },
  D: { key: 'D', label: 'D', midi: 50 },
  E: { key: 'E', label: 'E', midi: 52 },
  F: { key: 'F', label: 'F', midi: 53 },
  G: { key: 'G', label: 'G', midi: 55 },
  A: { key: 'A', label: 'A', midi: 57 },
};

export const SCALES = {
  pentatonic: {
    id: 'pentatonic',
    name: '五声音阶',
    subtitle: 'Pentatonic',
    intervals: [0, 2, 4, 7, 9],
  },
  lydian: {
    id: 'lydian',
    name: '利底亚调式',
    subtitle: 'Lydian',
    intervals: [0, 2, 4, 6, 7, 9, 11],
  },
  dorian: {
    id: 'dorian',
    name: '多利亚调式',
    subtitle: 'Dorian',
    intervals: [0, 2, 3, 5, 7, 9, 10],
  },
  hirajoshi: {
    id: 'hirajoshi',
    name: '平调子',
    subtitle: 'Hirajoshi',
    intervals: [0, 2, 3, 7, 8],
  },
  harmonic: {
    id: 'harmonic',
    name: '自然泛音列',
    subtitle: 'Just Harmonics',
    ratios: [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2, 3, 15 / 4, 4],
  },
};

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq) {
  return 69 + 12 * Math.log2(Math.max(20, freq) / 440);
}

export function midiToNoteName(midi) {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

function buildMidiPool(scaleId, rootKey) {
  const root = ROOT_NOTES[rootKey] || ROOT_NOTES.D;
  const scale = SCALES[scaleId] || SCALES.pentatonic;
  const intervals = scale.intervals || [0, 2, 4, 7, 9];
  const pool = [];
  for (let oct = 0; oct < 3; oct++) {
    for (const step of intervals) {
      const midi = root.midi + oct * 12 + step;
      if (midi <= root.midi + 30) {
        pool.push(midi);
      }
    }
  }
  return pool;
}

/**
 * Map a cosmic string's geometric length onto a quantized musical pitch.
 * Shorter strings produce higher notes; longer strings produce deeper fundamentals.
 */
export function mapLengthToNote(length, scaleId = 'pentatonic', rootKey = 'D', minLen = 70, maxLen = 520) {
  const clamped = Math.max(minLen, Math.min(maxLen, Number(length) || 200));
  const degreeNorm = 1 - (clamped - minLen) / Math.max(1, maxLen - minLen);
  const scale = SCALES[scaleId] || SCALES.pentatonic;
  const root = ROOT_NOTES[rootKey] || ROOT_NOTES.D;

  if (Array.isArray(scale.ratios)) {
    const idx = Math.round(degreeNorm * (scale.ratios.length - 1));
    const ratio = scale.ratios[idx];
    const freq = midiToFreq(root.midi) * ratio;
    const approxMidi = freqToMidi(freq);
    return {
      freq,
      midi: Math.round(approxMidi),
      label: midiToNoteName(approxMidi),
      degreeNorm,
    };
  }

  const pool = buildMidiPool(scale.id, root.key);
  const idx = Math.round(degreeNorm * (pool.length - 1));
  const midi = pool[idx];
  return {
    freq: midiToFreq(midi),
    midi,
    label: midiToNoteName(midi),
    degreeNorm,
  };
}

/**
 * Map an orbital radius (periapsis or merger) onto an upper harmonic scale degree.
 */
export function mapRadiusToNote(radius, scaleId = 'pentatonic', rootKey = 'D') {
  const clamped = Math.max(60, Math.min(520, Number(radius) || 200));
  const norm = 1 - (clamped - 60) / 460;
  const root = ROOT_NOTES[rootKey] || ROOT_NOTES.D;
  const pool = buildMidiPool(scaleId, root.key);
  const idx = Math.min(pool.length - 1, Math.max(0, Math.round(norm * (pool.length - 1))));
  const midi = pool[idx] + 12;
  return {
    freq: midiToFreq(midi),
    midi,
    label: midiToNoteName(midi),
  };
}
