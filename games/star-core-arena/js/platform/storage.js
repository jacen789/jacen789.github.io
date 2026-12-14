export function readStorageItem(key, legacyKey = null, storage = typeof globalThis !== 'undefined' ? globalThis.localStorage : null) {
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

export function writeStorageItem(key, value, storage = typeof globalThis !== 'undefined' ? globalThis.localStorage : null) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}
