import test from 'node:test';
import assert from 'node:assert/strict';
import { setupLightDismissFallback } from '../shared/dialog.js';

test('dialog fallback closes only on genuine backdrop taps/clicks and yields to native support', () => {
  const previous = globalThis.HTMLDialogElement;
  try {
    globalThis.HTMLDialogElement = class {};
    let listeners = {};
    let closed = 0;
    const dialog = {
      addEventListener(type, handler) {
        listeners[type] = handler;
      },
      getBoundingClientRect: () => ({ top: 20, left: 10, width: 80, height: 90 }),
      close: () => { closed++; },
    };
    setupLightDismissFallback(dialog);
    // Synthetic clicks: inside or non-dialog target must not close; outside closes
    listeners.click({ target: {}, clientX: 0, clientY: 0 });
    listeners.click({ target: dialog, clientX: 15, clientY: 30 });
    assert.equal(closed, 0);
    listeners.click({ target: dialog, clientX: 91, clientY: 30 });
    assert.equal(closed, 1);

    // Drag starting inside and releasing on backdrop must NOT dismiss
    listeners.pointerdown({ target: dialog, clientX: 40, clientY: 40 });
    listeners.pointerup({ target: dialog, clientX: 95, clientY: 40 });
    listeners.click({ target: dialog, clientX: 95, clientY: 40 });
    assert.equal(closed, 1);

    // Press and release outside dismisses once (trailing click does not double-close)
    listeners.pointerdown({ target: dialog, clientX: 5, clientY: 40 });
    listeners.pointerup({ target: dialog, clientX: 5, clientY: 40 });
    listeners.click({ target: dialog, clientX: 5, clientY: 40 });
    assert.equal(closed, 2);

    globalThis.HTMLDialogElement.prototype.closedBy = 'any';
    listeners = {};
    setupLightDismissFallback(dialog);
    assert.deepEqual(Object.keys(listeners), []);
  } finally {
    if (previous === undefined) delete globalThis.HTMLDialogElement;
    else globalThis.HTMLDialogElement = previous;
  }
});
