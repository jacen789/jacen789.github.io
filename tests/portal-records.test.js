import test from 'node:test';
import assert from 'node:assert/strict';
import { syncProgress } from '../portal/js/portal-records.js';
import { STORY_KEYS } from '../shared/story-records.js';

test('portal labels classic scores, prioritizes story results and clears removed records', (t) => {
  function textElement() {
    return {
      textContent: '',
      replaceChildren(...items) {
        this.textContent = items.map(item => item.textContent ?? item).join('');
      },
    };
  }
  const card = textElement();
  const classic = textElement();
  const elements = { 'stat-hexa-isle': card, 'classic-stat-hexa-isle': classic };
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

  const key = STORY_KEYS['hexa-isle'];
  for (const invalid of [null, '{', '{"bestScore":0}']) {
    records.set('hexa_isle_v1', JSON.stringify({ bestScore: 99, bestPerfects: 4 }));
    records.set(key, JSON.stringify({ v: 1, runs: 5, best: 3, chapters: 1 }));
    syncProgress();
    assert.equal(card.textContent, '护舟 5 艘 最少往返 3 趟');
    assert.equal(classic.textContent, '最高 99 完美六契 4');
    records.set(key, invalid);
    syncProgress();
    assert.equal(card.textContent, '经典 · 最高 99 完美六契 4');
    records.set('hexa_isle_v1', invalid);
    syncProgress();
    assert.equal(card.textContent, '');
    assert.equal(classic.textContent, '');
  }
});
