import { gameStorage } from '../../../../shared/game-storage.js';

export function defaultStorage() {
  return gameStorage({ silent: true });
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
