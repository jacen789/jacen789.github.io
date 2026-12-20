import { hashSeed as sharedHashSeed, createMulberry32, formatUtcDateKey } from '../../../shared/rng.js';

export function hashSeed(input) {
  return sharedHashSeed(input, { defaultInput: 'abyss-dome', zeroFallback: 1 });
}

export function createRng(seed) {
  const initial = typeof seed === 'number' ? (seed >>> 0) : hashSeed(seed);
  return createMulberry32(initial, 0x9e3779b9);
}

export function getDailyKey(date = new Date()) {
  return formatUtcDateKey(date);
}
