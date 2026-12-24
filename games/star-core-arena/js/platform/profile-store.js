import {
  CORE_MODULES,
  HERO_ROSTER,
  STORAGE_KEYS,
} from '../core/constants.js';
import { defaultStorage, readStorageItem, writeStorageItem } from './storage.js';

export function sanitizeProfileName(raw, fallback = '') {
  return String(raw || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 12) || fallback;
}

function readRawProfileObject(storage) {
  try {
    const parsed = JSON.parse(readStorageItem(STORAGE_KEYS.profile, storage) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return {};
  }
}

export function loadPlayerProfile(storage = defaultStorage()) {
  const raw = readRawProfileObject(storage);
  const rawIdx = Number.isInteger(raw.hero) ? raw.hero : raw.color;
  const heroIdx = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < HERO_ROSTER.length ? rawIdx : null;
  const modCount = CORE_MODULES?.length || 3;
  const coreMod = Number.isInteger(raw.coreMod) && raw.coreMod >= 0 && raw.coreMod < modCount ? raw.coreMod : 0;
  const name = sanitizeProfileName(raw.name, '');
  return { name, heroIdx, color: heroIdx, coreMod };
}

export function savePlayerProfile(patch = {}, storage = defaultStorage()) {
  const raw = readRawProfileObject(storage);
  const next = {};

  if (typeof raw.name === 'string') next.name = sanitizeProfileName(raw.name, '');
  const curHero = Number.isInteger(raw.hero) ? raw.hero : raw.color;
  if (Number.isInteger(curHero) && curHero >= 0 && curHero < HERO_ROSTER.length) {
    next.hero = curHero;
    next.color = curHero;
  }
  const modCount = CORE_MODULES?.length || 3;
  if (Number.isInteger(raw.coreMod) && raw.coreMod >= 0 && raw.coreMod < modCount) {
    next.coreMod = raw.coreMod;
  }

  if (patch && typeof patch === 'object') {
    if (patch.name !== undefined) {
      next.name = sanitizeProfileName(patch.name, '');
    }
    const patchHero = patch.hero !== undefined ? patch.hero : patch.color;
    if (Number.isInteger(patchHero) && patchHero >= 0 && patchHero < HERO_ROSTER.length) {
      next.hero = patchHero;
      next.color = patchHero;
    }
    if (Number.isInteger(patch.coreMod) && patch.coreMod >= 0 && patch.coreMod < modCount) {
      next.coreMod = patch.coreMod;
    }
  }

  writeStorageItem(STORAGE_KEYS.profile, JSON.stringify(next), storage);
  return {
    name: next.name || '',
    heroIdx: Number.isInteger(next.hero) ? next.hero : null,
    color: Number.isInteger(next.color) ? next.color : null,
    coreMod: Number.isInteger(next.coreMod) ? next.coreMod : 0,
  };
}
