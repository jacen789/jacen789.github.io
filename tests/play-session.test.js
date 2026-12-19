import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import { ScreenAwake } from '../shared/screen-awake.js';
import { CareerStore, CAREER_STORAGE_KEY } from '../games/star-core-arena/js/platform/career.js';
import { exportRecords, restoreLegacyCode, restoreRecords } from '../js/portal-records.js';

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

test('record backups omit unrelated data, restore missing records and preserve conflicts', () => {
  const source = memory();
  source.setItem('tile_zen_v1', '{"bestScore":12}');
  source.setItem('goldhand_records_v1', '{"bestHand":30}');
  source.setItem('qr_studio_v1', '{"text":"private"}');
  const backup = exportRecords(source);
  assert.ok(!backup.includes('private'));
  const target = memory();
  target.setItem('tile_zen_v1', '{"bestScore":7}');
  assert.deepEqual(restoreRecords(backup, target), { added: 1, skipped: 1 });
  assert.equal(target.getItem('tile_zen_v1'), '{"bestScore":7}');
  assert.equal(target.getItem('goldhand_records_v1'), '{"bestHand":30}');
});

test('unknown keys and incompatible backup versions fail before any write', () => {
  const target = memory();
  const data = { format: 'jacen789-game-records', version: 1,
    records: { tile_zen_v1: { bestScore: 1 }, unexpected: {} } };
  assert.throws(() => restoreRecords(JSON.stringify(data), target));
  delete data.records.unexpected;
  data.version++;
  assert.throws(() => restoreRecords(JSON.stringify(data), target));
  assert.equal(target.getItem('tile_zen_v1'), null);
});

test('one backup covers every game including arena achievements and mastery', () => {
  const source = memory();
  source.setItem('star_core_arena_best_kills', '8');
  const arena = new CareerStore(source);
  arena.recordMatch({ heroIdx: 4, win: true, kills: 3, deaths: 1, assists: 2 });
  const fields = {
    goldhand_records: 'bestHand', pack_forge: 'bestRound', spire_core: 'bestFloor',
    abyss_dome: 'bestWave', astra_blade: 'bestRoom', dice_forge: 'bestFloor',
    lucky_vault: 'bestCoins', orbit_metro: 'bestPassengers', orbit_survivor: 'bestTime',
    tactical_breach: 'bestScore', hexa_isle: 'bestScore', tile_zen: 'bestScore',
    star_match: 'bestScore', planet_merge: 'bestScore', aegis_defense: 'bestScore'
  };
  for (const [key, field] of Object.entries(fields)) source.setItem(key + '_v1', JSON.stringify({ [field]: 2 }));
  const backup = exportRecords(source);
  const target = memory();
  const added = Object.keys(fields).length + 1;
  assert.deepEqual(restoreRecords(backup, target), { added, skipped: 0 });
  assert.deepEqual(new CareerStore(target).data, arena.data);
  assert.equal(target.getItem('star_core_arena_best_kills'), '8');
  assert.deepEqual(restoreRecords(backup, target), { added: 0, skipped: added });
});

test('old career records and migration codes follow the same conflict policy as files', async () => {
  const old = memory();
  const legacy = 'prism_snake_career_v1';
  old.setItem(legacy, '{"v":1,"matches":2,"wins":1}');
  const exported = exportRecords(old);
  assert.equal(old.getItem(CAREER_STORAGE_KEY), null);
  assert.equal(JSON.parse(exported).records[CAREER_STORAGE_KEY].matches, 2);
  const store = new CareerStore(null);
  store.recordMatch({ heroIdx: 2, win: true, kills: 1, deaths: 0 });
  for (const prefix of ['SC1-', 'PS1-']) {
    const code = store.exportCode().replace(/^SC1-/, prefix);
    const fresh = memory();
    await assert.rejects(restoreLegacyCode(code + 'x', fresh));
    assert.equal(fresh.getItem(CAREER_STORAGE_KEY), null);
    assert.equal((await restoreLegacyCode(code, fresh)).added, 1);
    assert.equal(new CareerStore(fresh).data.matches, 1);
    assert.equal((await restoreLegacyCode(code, old)).skipped, 1);
    assert.equal(restoreRecords(exported, old).skipped, 1);
    assert.equal(old.getItem(CAREER_STORAGE_KEY), null);
  }
});
