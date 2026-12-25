import test from 'node:test';
import assert from 'node:assert/strict';
import { syncProgress } from '../portal/js/portal-records.js';
import { STORAGE_KEYS } from '../shared/battle-of-kunlun-storage.js';

test('portal shows real progress and clears invalid counters', (t) => {
  function textElement() {
    return {
      textContent: '',
      replaceChildren(...items) {
        this.textContent = items.map(item => item.textContent ?? item).join('');
      },
    };
  }
  const card = textElement();
  const elements = { 'stat-battle-of-kunlun': card };
  const records = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    delete globalThis.document;
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  globalThis.document = { getElementById: id => elements[id], createElement: () => textElement() };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: key => records.get(key) ?? null },
  });

  const key = STORAGE_KEYS.career;
  records.set(key, JSON.stringify({ v: 1, matches: 8, wins: 6 }));
  syncProgress();
  assert.equal(card.textContent, '已完成 8 场 获胜 6 场');
  for (const invalid of ['{', '{"v":1,"matches":5,"wins":6}', '{"v":2,"matches":8,"wins":1}', null]) {
    records.set(key, invalid);
    syncProgress();
    assert.equal(card.textContent, '');
  }
  syncProgress();
});
