import { gameStorage } from '../../../shared/game-storage.js';
import { formatUtcDateKey } from '../../../shared/rng.js';

export const STORAGE_KEY = 'pack_forge_v1';

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalizeDateKey(value) {
  return typeof value === 'string' && DATE_KEY_RE.test(value) ? value : null;
}

export function createDefaultCareer() {
  return {
    bestWins: 0,
    bestRound: 0,
    bestDps: 0,
    wins: 0,
    forgedCount: 0,
    dailyClearedDate: null,
  };
}

export function isDailyCleared(career, dateKey = formatUtcDateKey()) {
  const target = normalizeDateKey(dateKey);
  return Boolean(target && career?.dailyClearedDate === target);
}

const resolveStorage = (storage) => storage || gameStorage();

export function loadCareer(storage = null) {
  const store = resolveStorage(storage);
  const base = createDefaultCareer();
  if (!store) return base;
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return base;
    return {
      bestWins: Number.isFinite(parsed.bestWins) ? Math.max(0, Math.floor(parsed.bestWins)) : 0,
      bestRound: Number.isFinite(parsed.bestRound) ? Math.max(0, Math.floor(parsed.bestRound)) : 0,
      bestDps: Number.isFinite(parsed.bestDps) ? Math.max(0, Number(parsed.bestDps.toFixed(1))) : 0,
      wins: Number.isFinite(parsed.wins) ? Math.max(0, Math.floor(parsed.wins)) : 0,
      forgedCount: Number.isFinite(parsed.forgedCount) ? Math.max(0, Math.floor(parsed.forgedCount)) : 0,
      dailyClearedDate: normalizeDateKey(parsed.dailyClearedDate),
    };
  } catch {
    return base;
  }
}

export function saveCareer(career, storage = null) {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(career));
    return true;
  } catch {
    return false;
  }
}

export function recordRunResult(
  career,
  {
    runWins = 0,
    round = 1,
    peakDps = 0,
    forgedCount = 0,
    victory = false,
    daily = false,
    dailyKey = null,
    alreadyRecorded = false,
  } = {}
) {
  const prev = career || createDefaultCareer();
  const safeWins = Math.max(0, Math.floor(runWins));
  const safeRound = Math.max(1, Math.floor(round));
  const safeDps = Math.max(0, Number((peakDps || 0).toFixed(1)));
  const safeForged = Math.max(0, Math.floor(forgedCount));
  const prevDailyDate = normalizeDateKey(prev.dailyClearedDate);
  const resolvedDailyDate = normalizeDateKey(dailyKey) || (victory && daily ? formatUtcDateKey() : null);
  const next = {
    bestWins: Math.max(prev.bestWins, safeWins),
    bestRound: Math.max(prev.bestRound, safeRound),
    bestDps: Math.max(prev.bestDps, safeDps),
    wins: alreadyRecorded ? prev.wins : prev.wins + (victory ? 1 : 0),
    forgedCount: alreadyRecorded ? prev.forgedCount : prev.forgedCount + safeForged,
    dailyClearedDate: !alreadyRecorded && victory && daily && resolvedDailyDate
      ? resolvedDailyDate
      : prevDailyDate,
  };
  return {
    career: next,
    isNewBestWins: safeWins > prev.bestWins,
    isNewBestDps: safeDps > prev.bestDps,
  };
}
