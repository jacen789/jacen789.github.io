import test from 'node:test';
import assert from 'node:assert/strict';
import { readStory, saveStory, STORY_KEYS } from '../shared/story-records.js';
import { exportRecords, restoreRecords } from '../portal/js/portal-records.js';

function memoryStore() {
  const data = new Map();
  return {
    getItem(key) { return data.get(key) ?? null; },
    setItem(key, value) { data.set(key, value); },
  };
}

test('story records co-exist with classic games and fill missing keys without resetting existing ones', () => {
  const src = memoryStore();
  const dst = memoryStore();
  assert.equal(Object.keys(STORY_KEYS).length, 4);
  for (const slug of Object.keys(STORY_KEYS)) {
    saveStory(slug, { score: 8, chapters: 1 }, src);
    saveStory(slug, { score: 2, chapters: 4 }, src);
    assert.deepEqual(readStory(slug, src), { v: 1, best: slug === 'hexa-isle' ? 2 : 8, runs: 2, chapters: 5 });
  }
  src.setItem('apex_drift_v1', '{"bestScore":705}');
  src.setItem('camera_pwa_v1', '{"private":1}');
  const exported = exportRecords(src);
  assert.equal(Object.keys(JSON.parse(exported).records).length, 5);
  assert.equal(exported.includes('private'), false);
  dst.setItem('apex_drift_v1', '{"bestScore":923}');
  saveStory('star-core-arena', { score: 4, chapters: 3 }, dst);
  assert.deepEqual(restoreRecords(exported,dst), { added: 3, skipped: 1 });
  assert.equal(readStory('star-core-arena',dst).best, 4);
  assert.equal(readStory('apex-drift',dst).best, 8);
  assert.equal(saveStory('hexa-isle', { score: 5 }, dst).best, 2);
  assert.equal(JSON.parse(dst.getItem('apex_drift_v1')).bestScore, 923);
  assert.deepEqual(restoreRecords(exported,dst), { added: 0, skipped: 4 });
});

test('an unreadable story or a malformed backup never silently discards a playthrough', () => {
  const storage = memoryStore();
  const slug = 'orbit-metro';
  const key = STORY_KEYS[slug];
  storage.setItem(key,'!');
  assert.ok(saveStory(slug,{score: 8},storage).error);
  assert.equal(storage.getItem(key), '!');
  assert.ok(saveStory(slug,{score: 8},null).error);
  assert.ok(readStory(slug,{ getItem() { throw Error(); } }).error);
  const records = { hexa_isle_v1: { bestScore: 66 }, [key]: { v: 1, runs: 2, best: -8, chapters: 1 } };
  assert.throws(() => restoreRecords(JSON.stringify({ format: 'jacen789-game-records', version: 1, records }),storage));
  assert.equal(storage.getItem('hexa_isle_v1'),null);
});

test('only the latest planting is carried across reload and backup and invalid groves are rejected before restore', () => {
  const storage = memoryStore();
  const other = memoryStore();
  const slug = 'apex-drift';
  const first = { landing: 126, radius: 6 };
  const last = { landing: 175.5, radius: 7.36 };
  saveStory(slug, { score: 7, grove: first }, storage);
  saveStory(slug, { score: 4, grove: { ...last, private: 'omit' } }, storage);
  const text = exportRecords(storage);
  assert.equal(text.includes('private'), false);
  restoreRecords(text, other);
  assert.deepEqual(readStory(slug,other), { v: 1, runs: 2, best: 7, chapters: 0, grove: last });
  for (const grove of [null, { ...last, radius: 9 }, { ...last, landing: -5 }, { ...last, landing: '75' }]) {
    const broken = JSON.parse(text);
    broken.records[STORY_KEYS[slug]].grove = grove;
    assert.throws(() => restoreRecords(JSON.stringify(broken),memoryStore()));
  }
});
