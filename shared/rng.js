// Stable terrain details and reproducible practice sessions.

export function hashSeed(input, options = {}) {
  const { defaultInput = '', zeroFallback = 0 } = options;
  const str = String(input ?? defaultInput);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || zeroFallback;
}

export function hashCoords(a, b, c = 0) {
  let n = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1442695041)) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function createMulberry32(seed, zeroFallback = 0x9e3779b9) {
  let state = typeof seed === 'number' && Number.isFinite(seed)
    ? (seed >>> 0)
    : hashSeed(seed);
  if (state === 0) state = zeroFallback >>> 0;

  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
