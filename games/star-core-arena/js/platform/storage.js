export function defaultStorage() {
  // In privacy mode even reading the window property may throw SecurityError.
  try { return globalThis.localStorage ?? null; }
  catch { return null; }
}

export function readStorageItem(key, legacyKey = null, storage = defaultStorage()) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const val = storage.getItem(key);
    if (val != null) return val;
    if (legacyKey && legacyKey !== key) {
      const legacyVal = storage.getItem(legacyKey);
      if (legacyVal != null) {
        try {
          storage.setItem?.(key, legacyVal);
        } catch {}
        return legacyVal;
      }
    }
  } catch {}
  return null;
}

export function writeStorageItem(key, value, storage = defaultStorage()) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}

export function removeStorageItem(key, storage = defaultStorage()) {
  if (!storage || typeof storage.removeItem !== 'function') return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
