export const STORAGE_KEY = 'pack_forge_v1';

export function createDefaultCareer() {
  return {
    bestWins: 0,
    bestRound: 0,
    bestDps: 0,
    wins: 0,
    forgedCount: 0,
    dailyCleared: false,
  };
}

function resolveStorage(storage) {
  if (storage) return storage;
  if (typeof window !== 'undefined') {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }
  return null;
}

export function loadCareer(storage = null) {
  const store = resolveStorage(storage);
  const base = createDefaultCareer();
  if (!store) return base;
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    return {
      bestWins: Number.isFinite(parsed?.bestWins) ? Math.max(0, Math.floor(parsed.bestWins)) : 0,
      bestRound: Number.isFinite(parsed?.bestRound) ? Math.max(0, Math.floor(parsed.bestRound)) : 0,
      bestDps: Number.isFinite(parsed?.bestDps) ? Math.max(0, Number(parsed.bestDps.toFixed(1))) : 0,
      wins: Number.isFinite(parsed?.wins) ? Math.max(0, Math.floor(parsed.wins)) : 0,
      forgedCount: Number.isFinite(parsed?.forgedCount) ? Math.max(0, Math.floor(parsed.forgedCount)) : 0,
      dailyCleared: Boolean(parsed?.dailyCleared),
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
  { runWins = 0, round = 1, peakDps = 0, forgedCount = 0, victory = false, daily = false } = {}
) {
  const prev = career || createDefaultCareer();
  const safeWins = Math.max(0, Math.floor(runWins));
  const safeRound = Math.max(1, Math.floor(round));
  const safeDps = Math.max(0, Number((peakDps || 0).toFixed(1)));
  const safeForged = Math.max(0, Math.floor(forgedCount));
  const next = {
    bestWins: Math.max(prev.bestWins, safeWins),
    bestRound: Math.max(prev.bestRound, safeRound),
    bestDps: Math.max(prev.bestDps, safeDps),
    wins: prev.wins + (victory ? 1 : 0),
    forgedCount: prev.forgedCount + safeForged,
    dailyCleared: Boolean(prev.dailyCleared || (victory && daily)),
  };
  return {
    career: next,
    isNewBestWins: safeWins > prev.bestWins,
    isNewBestDps: safeDps > prev.bestDps,
  };
}
