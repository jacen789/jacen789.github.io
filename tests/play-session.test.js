import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import { STORAGE_KEYS } from '../shared/battle-of-kunlun-storage.js';
import { ScreenAwake } from '../shared/screen-awake.js';
import { CareerStore, CAREER_STORAGE_KEY } from '../games/battle-of-kunlun/js/platform/career.js';
import { exportRecords, restoreRecords } from '../portal/js/portal-records.js';

function fakePage() {
  const doc = new EventTarget();
  doc.defaultView = new EventTarget();
  doc.hidden = false;
  return doc;
}

test('wake lock follows play, page visibility, navigation and disposal', async () => {
  const doc = fakePage();
  let locks = 0;
  const controller = new ScreenAwake({ wakeLock: {
    async request(type) {
      assert.equal(type, 'screen');
      locks++;
      const token = new EventTarget();
      token.release = () => { locks--; };
      return token;
    }
  } }, doc);
  controller.setWanted(true);
  controller.setWanted(true);
  await settle();
  assert.equal(locks, 1);
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(locks, 0);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.equal(locks, 1);
  doc.defaultView.dispatchEvent(new Event('pagehide'));
  assert.equal(locks, 0);
  doc.defaultView.dispatchEvent(new Event('pageshow'));
  await settle();
  assert.equal(locks, 1);
  controller.setWanted(false);
  assert.equal(locks, 0);
  controller.destroy();
});

test('late wake requests release after pause and rejected requests do not spin', async () => {
  let complete;
  const doc = fakePage();
  let released = false;
  const control = new ScreenAwake({ wakeLock: {
    request: () => new Promise(resolve => { complete = resolve; })
  } }, doc);
  control.setWanted(true);
  control.setWanted(false);
  complete({ release() { released = true; } });
  await settle();
  assert.ok(released);
  assert.equal(control.status, 'off');
  let attempts = 0;
  control.navigator.wakeLock.request = async () => { attempts++; throw new Error('denied'); };
  control.setWanted(true);
  await settle();
  control.setWanted(true);
  assert.equal(control.status, 'unavailable');
  assert.equal(attempts, 1);
  control.destroy();
});

function memory() {
  const map = new Map();
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value)
  };
}

test('backups include mastery and best kills, omit private data and only restore missing records', () => {
  const source = memory();
  const { bestKills, prefs, profile } = STORAGE_KEYS;
  source.setItem(bestKills, '8');
  const arena = new CareerStore(source);
  arena.recordMatch({ heroIdx: 4, win: true, kills: 3, deaths: 1, assists: 2 });
  for (const key of [prefs, profile, 'unrelated_record']) source.setItem(key, '{"note":"private"}');
  const backup = exportRecords(source);
  assert.ok(!backup.includes('private'));
  assert.deepEqual(Object.keys(JSON.parse(backup).records).sort(), [CAREER_STORAGE_KEY, bestKills].sort());
  const target = memory();
  target.setItem(bestKills, '11');
  assert.deepEqual(restoreRecords(backup, target), { added: 1, skipped: 1 });
  assert.deepEqual(new CareerStore(target).data, arena.data);
  assert.equal(target.getItem(bestKills), '11');
  assert.deepEqual(restoreRecords(backup, target), { added: 0, skipped: 2 });
  const fresh = memory();
  assert.deepEqual(restoreRecords(backup, fresh), { added: 2, skipped: 0 });
  assert.equal(fresh.getItem(bestKills), '8');
});

test('reject unknown keys, bad versions and invalid records before writing anything', () => {
  const valid = { v: 1, matches: 3, wins: 2 };
  for (const [version, records] of [
    [1, { [CAREER_STORAGE_KEY]: valid, unexpected: {} }],
    [2, { [CAREER_STORAGE_KEY]: valid }],
    [1, { [STORAGE_KEYS.bestKills]: 3, [CAREER_STORAGE_KEY]: { ...valid, v: 99 } }],
    [1, { [STORAGE_KEYS.bestKills]: 3, [CAREER_STORAGE_KEY]: { ...valid, wins: 4 } }],
    [1, { [CAREER_STORAGE_KEY]: valid, [STORAGE_KEYS.bestKills]: -1 }],
    [1, { [CAREER_STORAGE_KEY]: valid, [STORAGE_KEYS.bestKills]: 'bad' }],
    [1, { [CAREER_STORAGE_KEY]: { ...valid, constructor: 'blocked' } }],
  ]) {
    const target = memory();
    const file = JSON.stringify({ format: 'jacen789-game-records', version, records });
    assert.throws(() => restoreRecords(file, target));
    assert.equal(target.getItem(CAREER_STORAGE_KEY), null);
    assert.equal(target.getItem(STORAGE_KEYS.bestKills), null);
  }
});
