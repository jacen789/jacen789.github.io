import test from 'node:test';
import assert from 'node:assert/strict';
import { syncProgress } from '../portal/js/portal-records.js';

test('portal restores default card text when a record is removed or unreadable', (t) => {
  const stats = { textContent: '游戏介绍' };
  const action = { textContent: '开始合星' };
  const elements = { 'stat-planet-merge': stats, 'cta-planetmerge': action };
  let record;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    delete globalThis.document;
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  globalThis.document = { getElementById: (id) => elements[id] };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => key === 'planet_merge_v1' ? record : null },
  });

  for (const invalid of [null, '{', '{"bestScore":0}']) {
    record = JSON.stringify({ bestScore: 99, bestTier: 4 });
    syncProgress();
    assert.match(stats.textContent, /99/);
    assert.equal(action.textContent, '继续合星');
    record = invalid;
    syncProgress();
    assert.equal(stats.textContent, '游戏介绍');
    assert.equal(action.textContent, '开始合星');
  }
});
