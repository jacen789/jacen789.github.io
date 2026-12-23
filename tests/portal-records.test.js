import test from 'node:test';
import assert from 'node:assert/strict';
import { syncProgress } from '../portal/js/portal-records.js';

test('portal restores default card text when a record is removed or unreadable', (t) => {
  function textElement(textContent = '') {
    return {
      textContent,
      replaceChildren(...items) {
        this.textContent = items.map(item => item.textContent ?? item).join('');
      },
    };
  }
  const stats = textElement('游戏介绍');
  const action = textElement('开始拓境');
  const elements = { 'stat-hexa-isle': stats, 'cta-hexaisle': action };
  let record;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    delete globalThis.document;
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  globalThis.document = { getElementById: id => elements[id], createElement: () => textElement() };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => key === 'hexa_isle_v1' ? record : null },
  });

  for (const invalid of [null, '{', '{"bestScore":0}']) {
    record = JSON.stringify({ bestScore: 99, bestPerfects: 4 });
    syncProgress();
    assert.equal(stats.textContent, '最高 99 完美六契 4');
    assert.equal(action.textContent, '继续拓境');
    record = invalid;
    syncProgress();
    assert.equal(stats.textContent, '游戏介绍');
    assert.equal(action.textContent, '开始拓境');
  }
});
