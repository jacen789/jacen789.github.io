import test from 'node:test';
import assert from 'node:assert/strict';
import { setupLightDismissFallback } from '../shared/dialog.js';

test('dialog fallback closes only on backdrop clicks and yields to native support', () => {
  const previous = globalThis.HTMLDialogElement;
  try {
    globalThis.HTMLDialogElement = class {};
    let click;
    let closed = 0;
    const dialog = {
      addEventListener(type, handler) {
        assert.equal(type, 'click');
        click = handler;
      },
      getBoundingClientRect: () => ({ top: 20, left: 10, width: 80, height: 90 }),
      close: () => { closed++; },
    };
    setupLightDismissFallback(dialog);
    click({ target: {}, clientX: 0, clientY: 0 });
    click({ target: dialog, clientX: 15, clientY: 30 });
    assert.equal(closed, 0);
    click({ target: dialog, clientX: 91, clientY: 30 });
    assert.equal(closed, 1);
    globalThis.HTMLDialogElement.prototype.closedBy = 'any';
    click = null;
    setupLightDismissFallback(dialog);
    assert.equal(click, null);
  } finally {
    if (previous === undefined) delete globalThis.HTMLDialogElement;
    else globalThis.HTMLDialogElement = previous;
  }
});
