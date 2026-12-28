import { createMulberry32 } from '../../../../shared/rng.js';

// Short mono textures synthesised in small slices. Never borrow
// the simulation's random stream, even when sound is switched on mid-match.
export const FIELD_RATE = 22050;
const seconds = { river: 3.7, rain: 4.3, reeds: 5.6, splash: .43, bark: .32, hoof: .28, chick: .18, cub: .27, scree: .24 };
const turn = Math.PI * 2;

function* water(data, rand, kind) {
  const splash = kind === 'splash';
  const rain = kind === 'rain';
  let slow = 0, fast = 0, wake = 0, surface = 0;
  for (let i = 0; i < data.length; i++) {
    if (i && !(i % 4096)) yield;
    const noise = rand() * 2 - 1;
    slow += (noise - slow) * .028;
    fast += (noise - fast) * (rain ? .51 : splash ? .57 : .196);
    wake += (fast - wake) * (rain ? .72 : splash ? .82 : .54);
    if (i % 132 === 0) surface = surface * .84 + rand() - .5;
    const t = i / FIELD_RATE;
    const crest = Math.min(1, t * 45) * Math.max(0, 1 - t / .43);
    const gust = splash ? crest * (.75 + .64 * Math.sin(33 * t)) : 1;
    data[i] = (wake - slow) * (1 + .21 * surface) * gust * (rain ? .31 : splash ? .4 : .43);
  }
  // A bubble is loudest on arrival, then narrows and rises in pitch.
  // Fine rain, a tumbling current and a paw use different scales.
  const drops = splash ? 108 : rain ? 650 : 420;
  for (let j = 0; j < drops; j++) {
    if (!(j % 12)) yield;
    const offset = Math.floor(splash ? FIELD_RATE * (.02 + rand() ** 1.8 * .32) : rand() * data.length);
    const hz = rain ? 840 + 2540 * rand() : splash ? 430 + 2340 * rand() : 328 + 1520 * rand() ** 2;
    const length = Math.round(FIELD_RATE * (.015 + rand() * (rain ? .018 : .047)));
    const volume = (splash ? .11 : rain ? .142 : .09) * (.38 + rand() * .62);
    for (let i = 0; i < length; i++) {
      const u = i / length;
      const envelope = Math.min(1, u * 16) * (1 - u) ** 3;
      data[(i + offset) % data.length] += volume * envelope * Math.sin(turn * hz * (1 + .19 * u) * i / FIELD_RATE);
    }
  }
}

function* reeds(data, rand) {
  // Wing beats in loose clusters hide the seam.
  for (const start of [.39, 2.24, 3.38]) {
    const hz = 3310 + rand() * 1584;
    const rubs = 8 + Math.floor(rand() * 14);
    let at = Math.floor(start * FIELD_RATE);
    for (let n = 0; n < rubs; n++) {
      yield;
      const length = Math.floor(FIELD_RATE * (.012 + rand() * .017));
      const peak = (.088 + .15 * rand()) * Math.sin(Math.PI * (n + .5) / rubs);
      const f = hz + rand() * 190;
      for (let i = 0; i < length; i++) {
        const u = i / length;
        data[at + i] = peak * Math.sin(Math.PI * u) ** 2 *
          (Math.sin(turn * i * f / FIELD_RATE * (1 + .047 * u)) + .61 * Math.sin(turn * i * f * .877 / FIELD_RATE) + .43 * (rand() * 2 - 1));
      }
      at += length + Math.floor(FIELD_RATE * (.003 + rand() * .054));
    }
  }
}

// A short rough call, as in the description of the one-headed fish.
// A closing throat drives two moving resonances, followed by a breath.
function* bark(data, rand) {
  let phase = 0, lip = 0, low = 0, a = 0, b = 0, c = 0, d = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / FIELD_RATE;
    if (i && !(i % 768)) yield;
    const rise = Math.min(1, t * 29);
    const open = rise * Math.exp(-Math.max(0, t - .052) * 13);
    const pitch = (143 + 206 * open) * (1 + .11 * Math.sin(t * 117) + .18 * (rand() - .5));
    phase += pitch / FIELD_RATE;
    const noise = rand() * 2 - 1;
    const throat = (phase % 1 < .15 ? 1 : -.16) * (Math.floor(phase) % 2 ? .42 : 1);
    const drive = throat * Math.min(1, 2 * open) + noise * (.24 + .48 * (1 - open));
    const lower = drive + 1.93 * Math.cos(turn * (434 + 429 * open) / FIELD_RATE) * a - .94 * b;
    const upper = drive + 1.88 * Math.cos(turn * (1170 + 622 * open) / FIELD_RATE) * c - .9 * d;
    b = a; a = lower;
    d = c; c = upper;
    lip += (.84 * lower + upper - lip) * .6;
    const pressure = (Math.tanh(.15 * lip) * .66 + noise * .075) * rise *
      Math.exp(-Math.max(0, t - .057) * 16) * Math.min(1, (data.length - i) / 400);
    low += (pressure - low) * .018;
    data[i] = pressure - low;
  }
}

// A single hide impact. A short scrape and two inharmonic modes share
// a falling tension envelope. No recording or score is used.
function* hoof(data, rand) {
  for (let i = 0; i < data.length; i++) {
    if (!(i % 1024)) yield;
    const t = i / FIELD_RATE;
    const bend = 1 - Math.exp(-42 * t);
    const body = Math.sin(turn * (99 * t + 1.14 * bend)) * .54;
    const rim = Math.sin(turn * (242 * t + .82 * bend)) * .29 * Math.exp(-29 * t);
    const tap = (rand() * 2 - 1) * .27 * Math.exp(-135 * t);
    data[i] = (body + rim + tap) * Math.exp(-17 * t) * Math.min(1, t * 510, (data.length - i) / 240);
  }
}

// One small breath at the beak or throat. The airier nestling peep
// bends up and drops away. A soft, rougher grunt closes into the nose.
function* answer(data, rand, chick) {
  let phase = 0, breath = 0, last = 0;
  for (let i = 0; i < data.length; i++) {
    if (i && !(i % 768)) yield;
    const u = i / data.length;
    const t = i / FIELD_RATE;
    const noise = rand() * 2 - 1;
    breath += (noise - breath) * .36;
    const bend = Math.sin(Math.PI * u ** .74);
    const throat = chick ? 2180 + 1100 * bend - 730 * u : 415 + 215 * bend - 140 * u;
    phase += turn * throat / FIELD_RATE *
      (1 + .019 * Math.sin(134 * t) + breath * (chick ? .022 : .084));
    const pulse = Math.sin(phase + .28 * breath);
    const tone = chick ? .47 * pulse + .095 * Math.sin(phase * 1.989) + .14 * (noise - breath) :
      .29 * pulse + .15 * Math.sin(2 * phase) + .17 * Math.sin(3 * phase + 2.2 * u) + .27 * breath;
    const pressure = tone * (1 + .16 * Math.sin(172 * t)) * bend ** 1.6;
    last += (pressure - last) * .017;
    data[i] = pressure - last;
  }
}

// Short dry scrape followed by three smaller chips. A non-tonal
// contact sound, with independent envelopes for the sliding grains.
function* scree(data, rand) {
  let prev = 0, mid = 0;
  const delays = [.015, .039, .107];
  for (let i = 0; i < data.length; i++) {
    if (i && !(i % 2048)) yield;
    const t = i / FIELD_RATE;
    const raw = rand() * 2 - 1;
    mid += (raw - mid) * .29;
    const initial = Math.min(1, 460 * t) * Math.exp(-39 * t);
    let grains = 0;
    for (const delay of delays) {
      if (t > delay) grains += Math.exp(-137 * (t - delay));
    }
    const impact = (raw - prev) * .19 + mid * .48;
    data[i] = initial * impact * .87 + grains * ((raw - mid) * .108 + mid * .34);
    prev = raw;
  }
}

export function* fieldSamples(kind) {
  const data = new Float32Array(Math.round(FIELD_RATE * seconds[kind]));
  const rand = createMulberry32(2617 + data.length);
  if (kind === 'bark') yield* bark(data, rand);
  else if (kind === 'hoof') yield* hoof(data, rand);
  else if (kind === 'scree') yield* scree(data, rand);
  else if (kind === 'chick' || kind === 'cub') yield* answer(data, rand, kind === 'chick');
  else if (kind === 'reeds') yield* reeds(data, rand);
  else yield* water(data, rand, kind);
  if (kind === 'river' || kind === 'rain') {
    // Fold both ends across the seam, preserving power on a looping bed.
    const overlap = 640;
    for (let i = 0; i < overlap; i++) {
      const f = (i + .5) / overlap;
      data[i] = data[i] * Math.sqrt(f) + data[data.length - overlap + i] * Math.sqrt(1 - f);
    }
    return data.subarray(0, data.length - overlap);
  }
  return data;
}
