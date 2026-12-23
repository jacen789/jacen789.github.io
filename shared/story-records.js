import { gameStorage, writeJson } from './game-storage.js';

// Keep the original game records and these new legends independent. Never infer
// progress across modes, including when restoring a backup from a second device.
export const STORY_KEYS = Object.freeze({
  'star-core-arena': 'star_core_arena_story_v1',
  'hexa-isle': 'hexa_isle_story_v1',
  'orbit-metro': 'orbit_metro_story_v1',
  'apex-drift': 'apex_drift_story_v1',
});

const counter = n => Number.isSafeInteger(n) && n >= 0;
export function validStory(record, key) {
  if (record?.grove !== undefined) {
    const { landing, radius } = record.grove || {};
    if ((key && key !== STORY_KEYS['apex-drift'])
      || !(Number.isFinite(landing) && landing > 0 && landing <= 256)
      || !(Number.isFinite(radius) && radius > 0 && radius <= 8)) return false;
  }
  return record?.v === 1 && counter(record.runs) && counter(record.best)
    && counter(record.chapters) && record.chapters <= 255;
}

export function readStory(slug, storage = gameStorage({ silent: true })) {
  const blank = { v: 1, runs: 0, best: 0, chapters: 0 };
  if (!storage || !Object.hasOwn(STORY_KEYS, slug)) return { ...blank, error: '存储不可用，本次进度仅供查看。' };
  try {
    const raw = storage.getItem(STORY_KEYS[slug]);
    if (raw === null) return blank;
    const record = JSON.parse(raw);
    if (validStory(record, STORY_KEYS[slug])) return record;
  } catch { /* A denied read must not look like an empty slot. */ }
  return { ...blank, error: '本机记录无法读取，已保留原数据。' };
}

export function saveStory(slug, result, storage = gameStorage({ silent: true })) {
  const prior = readStory(slug, storage);
  if (prior.error) return prior;
  const record = {
    v: 1,
    runs: prior.runs + 1,
    // Jingwei counts crossings to shelter a boat. Fewer trips are better.
    best: slug === 'hexa-isle' && prior.runs
      ? Math.min(prior.best, result.score)
      : Math.max(prior.best, result.score || 0),
    chapters: prior.chapters | (result.chapters || 0),
  };
  if (slug === 'apex-drift' && result.grove) {
    const { landing, radius } = result.grove;
    record.grove = { landing, radius };
  }
  if (validStory(record, STORY_KEYS[slug]) && writeJson(STORY_KEYS[slug], record, { storage })) return record;
  return { ...prior, error: '本机存储空间不足或不可用，进度未保存。' };
}
