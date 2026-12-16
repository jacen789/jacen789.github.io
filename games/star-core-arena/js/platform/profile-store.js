import {
  CORE_MODULES,
  HERO_ROSTER,
  LEGACY_STORAGE_KEYS,
  STORAGE_KEYS,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { readStorageItem, writeStorageItem } from './storage.js';

export function sanitizeProfileName(raw, fallback = '') {
  return String(raw || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 12) || fallback;
}

function readRawProfileObject(storage) {
  try {
    const parsed = JSON.parse(readStorageItem(STORAGE_KEYS.profile, LEGACY_STORAGE_KEYS.profile, storage) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return {};
  }
}

export function loadPlayerProfile(
  storage = typeof globalThis !== 'undefined' ? globalThis.localStorage : null
) {
  const raw = readRawProfileObject(storage);
  const rawIdx = Number.isInteger(raw.hero) ? raw.hero : raw.color;
  const heroIdx = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < HERO_ROSTER.length ? rawIdx : null;
  const team = raw.team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
  const modCount = CORE_MODULES?.length || 3;
  const coreMod = Number.isInteger(raw.coreMod) && raw.coreMod >= 0 && raw.coreMod < modCount ? raw.coreMod : 0;
  const name = sanitizeProfileName(raw.name, '');
  return { name, heroIdx, color: heroIdx, team, coreMod };
}

export function savePlayerProfile(
  patch = {},
  storage = typeof globalThis !== 'undefined' ? globalThis.localStorage : null
) {
  const raw = readRawProfileObject(storage);
  const next = {};

  if (typeof raw.name === 'string') next.name = sanitizeProfileName(raw.name, '');
  const curHero = Number.isInteger(raw.hero) ? raw.hero : raw.color;
  if (Number.isInteger(curHero) && curHero >= 0 && curHero < HERO_ROSTER.length) {
    next.hero = curHero;
    next.color = curHero;
  }
  if (raw.team === TEAM_BLUE || raw.team === TEAM_RED) {
    next.team = raw.team;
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
    if (patch.team === TEAM_BLUE || patch.team === TEAM_RED) {
      next.team = patch.team;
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
    team: next.team === TEAM_RED ? TEAM_RED : TEAM_BLUE,
    coreMod: Number.isInteger(next.coreMod) ? next.coreMod : 0,
  };
}
