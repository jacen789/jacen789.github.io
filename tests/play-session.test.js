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
    removeItem: key => map.delete(key),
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

test('optional recent summaries round-trip without names, room codes or settings and only retain the latest ten', () => {
  const source = memory();
  const store = new CareerStore(source);
  for (let i = 0; i < 13; i++) {
    store.recordMatch({
      heroIdx: i, kills: i + 1, assists: i, durationSec: i + .6, win: i % 2 === 0, usedAI: i === 11,
      damageDealt: 1400.4 + i, healingDone: 300.6 + i, teamKills: 21 + i, coreMod: i % 3,
      difficulty: 'expert', isMultiplayer: i > 9, cooperative: i === 12, nickname: 'private', roomCode: 'ABCD',
    });
  }
  const saved = exportRecords(source);
  const target = memory();
  assert.doesNotMatch(saved, /private|ABCD|roomCode|nickname/);
  restoreRecords(saved, target);
  const recent = new CareerStore(target).getSummary().recentMatches;
  assert.deepEqual(recent.map(m => m.heroIdx), [12,11,10,9,8,7,6,5,4,3]);
  assert.equal(recent[0].mode, 'coop');
  assert.equal(recent[0].durationSec, 13);
  assert.equal(recent[1].mode, 'versus');
  assert.equal(recent[1].usedAI, true);
  assert.equal(recent[3].mode, 'solo');
  assert.deepEqual(recent, store.data.recentMatches);
  const row = recent[0];
  assert.deepEqual([row.damageDealt, row.healingDone, row.teamKills, recent[1].coreMod], [1412, 313, 33, 2]);
  assert.ok(Buffer.byteLength(JSON.stringify(recent)) < 4096);
  const old = { ...recent[1] };
  for (const key of ['coreMod', 'damageDealt', 'healingDone', 'teamKills']) delete old[key];
  const mixed = JSON.parse(saved);
  mixed.records[CAREER_STORAGE_KEY].recentMatches[1] = old;
  const restored = memory();
  restoreRecords(JSON.stringify(mixed), restored);
  assert.deepEqual(new CareerStore(restored).getSummary().recentMatches[1], old);
  for (const invalid of [
    [{ ...row, coreMod: 3 }], [{ ...row, teamKills: -1 }], [{ ...old, healingDone: 0 }],
    [{ ...row, damageDealt: '3' }], [{ ...row, healingDone: .2 }],
    [row, ...recent], [{ ...row, heroIdx: 20 }], [{ ...row, room: 'private' }],
    [{ ...row, deaths: -1 }], [{ ...row, mode: 'unknown' }], [{ ...row, win: 1 }],
    [{ ...row, durationSec: .4 }], Array(8).fill(row), {}, null,
  ]) {
    const backup = JSON.parse(saved);
    const career = backup.records[CAREER_STORAGE_KEY];
    delete career.soloLevels;
    career.recentMatches = invalid;
    const other = memory();
    assert.throws(() => restoreRecords(JSON.stringify(backup), other), /最近战绩/);
    assert.equal(other.getItem(CAREER_STORAGE_KEY), null);
    other.setItem(CAREER_STORAGE_KEY, JSON.stringify(career));
    const repaired = new CareerStore(other).getSummary();
    assert.equal(repaired.matches, 13);
    assert.deepEqual(repaired.recentMatches, []);
  }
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

test('only wins and losses accounted for in the career can be restored in solo levels', () => {
  const { career, bestKills } = STORAGE_KEYS;
  const target = memory();
  const previous = JSON.stringify({ v: 1, matches: 3, wins: 1 });
  target.setItem(career, previous);
  const file = soloLevels => JSON.stringify({ format: 'jacen789-game-records', version: 1,
    records: { [bestKills]: 4, [career]: { v: 1, matches: 9, wins: 6, soloLevels } } });
  for (const levels of [null, [], { expert: null }, { expert: { matches: 450, wins: 450 } },
    { expert: { matches: 4, wins: 5 } }, { casual: { matches: 4, wins: 0 } },
    { expert: { matches: 4, wins: 4 }, standard: { matches: 4, wins: 3 } }]) {
    assert.throws(() => restoreRecords(file(levels), target, assert.fail), /难度/);
    assert.equal(target.getItem(career), previous);
    assert.equal(target.getItem(bestKills), null);
  }
  const valid = { expert: { matches: 3, wins: 2 }, standard: { matches: 2, wins: 0 } };
  const plan = restoreRecords(file(valid), target, plan => plan);
  assert.deepEqual(plan.comparison[1], { name: '单人强敌', local: '未分档', backup: '3 场 2 胜' });
  plan.replace();
  assert.deepEqual(JSON.parse(exportRecords(target)).records[career].soloLevels, valid);
  const sameTotals = restoreRecords(file({ ...valid, expert: { matches: 3, wins: 3 } }), target, p => p);
  assert.deepEqual(sameTotals.comparison[1], { name: '单人强敌', local: '3 场 2 胜', backup: '3 场 3 胜' });
});

test('a conflict compares matches, waits for a choice and cannot overwrite a newer result', () => {
  const store = memory();
  const { career, bestKills, prefs } = STORAGE_KEYS;
  const backup = JSON.stringify({ format: 'jacen789-game-records', version: 1,
    records: { [career]: { v: 1, matches: 8, wins: 4 }, [bestKills]: 7 } });
  const old = JSON.stringify({ v: 1, matches: 11, wins: 6 });
  store.setItem(career, old);
  store.setItem(prefs, 'private');
  const preview = () => restoreRecords(backup, store, plan => plan);
  let plan = preview();
  assert.equal(plan.missing, 1);
  assert.equal(plan.comparison[0].local, '11 场 6 胜');
  assert.equal(plan.comparison[0].backup, '8 场 4 胜');
  assert.equal(store.getItem(bestKills), null);
  assert.equal(store.getItem(career), old);
  store.setItem(bestKills, '12');
  assert.throws(plan.replace, /已变化/);
  assert.equal(store.getItem(career), old);
  assert.deepEqual(preview().keep(), { added: 0, skipped: 2 });
  assert.equal(store.getItem(bestKills), '12');
  plan = preview();
  assert.deepEqual(plan.replace(), { added: 0, skipped: 0, replaced: 2 });
  assert.equal(JSON.parse(store.getItem(career)).matches, 8);
  assert.equal(store.getItem(bestKills), '7');
  assert.equal(store.getItem(prefs), 'private');
  assert.deepEqual(restoreRecords(backup, store, assert.fail), { added: 0, skipped: 2 });
});

test('a failed replacement rolls back changes, including freshly filled gaps', () => {
  const { career, bestKills } = STORAGE_KEYS;
  for (const original of [null, 'unreadable']) {
    const store = memory();
    if (original !== null) store.setItem(career, original);
    store.setItem(bestKills, '9');
    const backup = JSON.stringify({ format: 'jacen789-game-records', version: 1,
      records: { [career]: { v: 1, matches: 3, wins: 2 }, [bestKills]: 7 } });
    const write = store.setItem;
    store.setItem = (key, value) => {
      if (key === bestKills) throw new Error('quota');
      write(key, value);
    };
    const plan = restoreRecords(backup, store, plan => plan);
    assert.throws(plan.replace, /未更改/);
    assert.equal(store.getItem(career), original);
    assert.equal(store.getItem(bestKills), '9');
  }
});
