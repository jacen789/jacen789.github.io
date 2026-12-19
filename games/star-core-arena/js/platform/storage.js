export function defaultStorage() {
  // In privacy mode even reading the window property may throw SecurityError.
  try { return globalThis.localStorage ?? null; }
  catch { return null; }
}

export function readStorageItem(key, storage = defaultStorage()) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    return storage.getItem(key);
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
