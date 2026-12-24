import test from 'node:test';
import assert from 'node:assert/strict';
import { activateUpdate, hasRelease } from '../portal/js/portal-updates.js';

function worker(state) {
  return Object.assign(new EventTarget(), {
    state,
    change(state) {
      this.state = state;
      this.dispatchEvent(new Event('statechange'));
    },
  });
}

test('links to the game wait through installation and activation of an existing game', async () => {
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

test('offline release checks isolate works, handle older tabs and reject incomplete installs', async () => {
  const release = { scope: 'https://library.test/games/star-core-arena/', slug: 'star-core-arena', version: 12 };
  const names = ['unrelated-v24', 'star-core-arena-v8', 'star-core-arena-v12'];
  const filled = new Set(['unrelated-v24', 'star-core-arena-v8']);
  const lookup = {
    keys: async () => names,
    match: async (url, { cacheName }) => {
      assert.equal(url, release.scope);
      assert.ok(cacheName.startsWith('star-core-arena-'));
      return filled.has(cacheName);
    },
  };
  assert.equal(await hasRelease(lookup, release), false);
  filled.add('star-core-arena-v12');
  assert.equal(await hasRelease(lookup, release), true);
  assert.equal(await hasRelease(lookup, { ...release, version: 11 }), true);
  assert.equal(await hasRelease(lookup, { ...release, version: 13 }), false);
});
