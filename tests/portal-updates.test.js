import test from 'node:test';
import { getEventListeners } from 'node:events';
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

test('the background check reports readiness only after the installed worker activates', async () => {
  const next = worker('installing');
  let updates = 0;
  const registration = {
    active: worker('activated'),
    async update() { updates++; this.installing = next; },
  };
  let ready = false;
  let waiting = 0;
  const started = activateUpdate(registration, undefined, () => waiting++).then(ok => { ready = ok; });
  await Promise.resolve();
  assert.equal(updates, 1);
  assert.equal(waiting, 0);
  next.change('installed');
  assert.equal(waiting, 1);
  next.change('activating');
  await Promise.resolve();
  assert.equal(ready, false);
  next.change('activated');
  await started;
  assert.equal(ready, true);
  assert.equal(waiting, 1);
});

test('a failed update keeps the previous game available and never starts a competing install', async () => {
  const waiting = worker('installed');
  const registration = {
    active: worker('activated'),
    waiting,
    update: () => assert.fail('installation already in progress'),
  };
  let notified = false;
  const ready = activateUpdate(registration, undefined, () => { notified = true; });
  assert.equal(notified, true);
  waiting.change('redundant');
  assert.equal(await ready, false);
  assert.equal(registration.active.state, 'activated');
  assert.equal(await activateUpdate({ active: null }), false);
});

test('ending the hint detaches a stalled worker without interrupting the installation', async () => {
  for (const state of ['installing', 'installed', 'activating']) {
    const pending = worker(state);
    const active = worker('activated');
    const reg = state === 'activating' ? { active: pending } :
      { active, [state === 'installed' ? 'waiting' : 'installing']: pending };
    const controller = new AbortController();
    const ready = activateUpdate(reg, controller.signal);
    assert.equal(getEventListeners(pending, 'statechange').length, 1);
    controller.abort();
    assert.equal(await ready, false);
    assert.equal(getEventListeners(pending, 'statechange').length, 0);
    assert.equal(pending.state, state);
    assert.equal(active.state, 'activated');
  }
});

test('a late registration update cannot reattach after the page has left', async () => {
  const controller = new AbortController();
  const pending = worker('installing');
  let finish;
  const reg = {
    active: worker('activated'),
    async update() {
      await new Promise(resolve => { finish = resolve; });
      this.installing = pending;
    },
  };
  const ready = activateUpdate(reg, controller.signal);
  controller.abort();
  finish();
  assert.equal(await ready, false);
  assert.equal(getEventListeners(pending, 'statechange').length, 0);
});

test('offline release checks isolate works, handle older tabs and reject incomplete installs', async () => {
  const release = { scope: 'https://library.test/games/battle-of-kunlun/', slug: 'battle-of-kunlun', version: 12 };
  const names = ['unrelated-v24', 'battle-of-kunlun-v8', 'battle-of-kunlun-v12'];
  const filled = new Set(['unrelated-v24', 'battle-of-kunlun-v8']);
  const lookup = {
    keys: async () => names,
    match: async (url, { cacheName }) => {
      assert.equal(url, release.scope);
      assert.ok(cacheName.startsWith('battle-of-kunlun-'));
      return filled.has(cacheName);
    },
  };
  assert.equal(await hasRelease(lookup, release), false);
  filled.add('battle-of-kunlun-v12');
  assert.equal(await hasRelease(lookup, release), true);
  assert.equal(await hasRelease(lookup, { ...release, version: 11 }), true);
  assert.equal(await hasRelease(lookup, { ...release, version: 13 }), false);
});
