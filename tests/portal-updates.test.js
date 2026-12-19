import test from 'node:test';
import assert from 'node:assert/strict';
import { activateUpdate } from '../portal/js/portal-updates.js';

function worker(state) {
  return Object.assign(new EventTarget(), {
    state,
    change(state) {
      this.state = state;
      this.dispatchEvent(new Event('statechange'));
    },
  });
}

test('links to new modes wait through installation and activation of an existing game', async () => {
  const next = worker('installing');
  let updates = 0;
  const registration = {
    active: worker('activated'),
    async update() { updates++; this.installing = next; },
  };
  let opened = false;
  const started = activateUpdate(registration).then(ok => { opened = ok; });
  await Promise.resolve();
  assert.equal(updates, 1);
  next.change('installed');
  next.change('activating');
  await Promise.resolve();
  assert.equal(opened, false);
  next.change('activated');
  await started;
  assert.equal(opened, true);
});

test('a failed update keeps the previous game available and never starts a competing install', async () => {
  const waiting = worker('installed');
  const registration = {
    active: worker('activated'),
    waiting,
    update: () => assert.fail('installation already in progress'),
  };
  const ready = activateUpdate(registration);
  waiting.change('redundant');
  assert.equal(await ready, false);
  assert.equal(registration.active.state, 'activated');
  assert.equal(await activateUpdate({ active: null }), false);
});
