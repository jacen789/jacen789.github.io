import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import { ScreenAwake } from '../shared/screen-awake.js';
import { CareerStore, CAREER_STORAGE_KEY } from '../games/star-core-arena/js/platform/career.js';
import { exportRecords, restoreRecords } from '../portal/js/portal-records.js';
import { matchWorkQuery, routeDroppedFile } from '../portal/js/portal-palette.js';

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
  source.setItem('star_match_v1', '{"bestScore":12}');
  source.setItem('goldhand_records_v1', '{"bestHand":30}');
  source.setItem('qr_studio_v1', '{"text":"private"}');
  source.setItem('focus_pulse_v1', '{"totalRounds":5,"tasks":[{"title":"secret-note"}]}');
  const backup = exportRecords(source);
  assert.ok(!backup.includes('private'));
  assert.ok(!backup.includes('secret-note'));
  const target = memory();
  target.setItem('star_match_v1', '{"bestScore":7}');
  assert.deepEqual(restoreRecords(backup, target), { added: 1, skipped: 1 });
  assert.equal(target.getItem('star_match_v1'), '{"bestScore":7}');
  assert.equal(target.getItem('goldhand_records_v1'), '{"bestHand":30}');
});

test('unknown keys and incompatible backup versions fail before any write', () => {
  const target = memory();
  const data = { format: 'jacen789-game-records', version: 1,
    records: { star_match_v1: { bestScore: 1 }, unexpected: {} } };
  assert.throws(() => restoreRecords(JSON.stringify(data), target));
  delete data.records.unexpected;
  data.version++;
  assert.throws(() => restoreRecords(JSON.stringify(data), target));
  assert.equal(target.getItem('star_match_v1'), null);
});

test('one backup covers every game including arena achievements and mastery', () => {
  const source = memory();
  source.setItem('star_core_arena_best_kills', '8');
  const arena = new CareerStore(source);
  arena.recordMatch({ heroIdx: 4, win: true, kills: 3, deaths: 1, assists: 2 });
  const fields = {
    goldhand_records: 'bestHand', pack_forge: 'bestRound', spire_core: 'bestFloor',
    abyss_dome: 'bestWave', astra_blade: 'bestRoom', dice_forge: 'bestFloor',
    orbit_metro: 'bestPassengers', orbit_survivor: 'bestTime',
    tactical_breach: 'bestScore', hexa_isle: 'bestScore',
    star_match: 'bestScore', planet_merge: 'bestScore', aegis_defense: 'bestScore',
    pulse_beat: 'bestScore', apex_drift: 'bestScore', zen_orbit: 'bestScore',
    shadow_step: 'bestScore', prism_runner: 'bestScore',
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

test('reject unsupported career data and invalid scores before writing any records', () => {
  const target = memory();
  const records = { star_match_v1: { bestScore: 3 }, [CAREER_STORAGE_KEY]: { v: 99, matches: 1 } };
  const file = JSON.stringify({ format: 'jacen789-game-records', version: 1, records });
  assert.throws(() => restoreRecords(file, target), /版本/);
  assert.equal(target.getItem('star_match_v1'), null);
  assert.equal(target.getItem(CAREER_STORAGE_KEY), null);

  const badScore = JSON.stringify({
    format: 'jacen789-game-records',
    version: 1,
    records: { star_match_v1: { bestScore: 5 }, planet_merge_v1: { bestScore: 'bad' } }
  });
  assert.throws(() => restoreRecords(badScore, target));
  assert.equal(target.getItem('star_match_v1'), null);
  assert.equal(target.getItem('planet_merge_v1'), null);
});

test('portal palette query matching and file drop router dispatch cleanly', () => {
  const item = { title: '暗影潜行', slug: 'shadow-step', badge: '潜行解谜', desc: '光学射线潜行', tags: '潜行 益智' };
  assert.equal(matchWorkQuery(item, ''), true);
  assert.equal(matchWorkQuery(item, '暗影 射线'), true);
  assert.equal(matchWorkQuery(item, 'SHADOW'), true);
  assert.equal(matchWorkQuery(item, '暗影 竞速'), false);

  const csvRoute = routeDroppedFile('sales.csv', 'a,b\n1,2');
  assert.equal(csvRoute.target, 'chart-craft');
  assert.equal(csvRoute.payload.raw, 'a,b\n1,2');

  const mdRoute = routeDroppedFile('notes.md', '# Hello');
  assert.equal(mdRoute.target, 'mark-deck');
  assert.equal(mdRoute.payload.content, '# Hello');

  assert.equal(routeDroppedFile('archive.zip', 'bin'), null);
});

test('daily stamp ledger tracks consecutive UTC streaks, builds portal daily tour, and stays isolated from game record backups', async () => {
  const { recordDailyStamp, readDailyStamps, DAILY_STAMPS_KEY } = await import('../shared/game-storage.js');
  const { buildDailyTourState, formatDailyShareText } = await import('../portal/js/portal-daily.js');
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };

  recordDailyStamp('zen-orbit', { dateKey: '2026-12-19', score: 1200, label: '一杆入港' }, { storage });
  recordDailyStamp('shadow-step', { dateKey: '2026-12-20', score: 1500, label: '三星幽灵' }, { storage });
  recordDailyStamp('zen-orbit', { dateKey: '2026-12-21', score: 1850, label: '一杆入港' }, { storage });

  const stamps = readDailyStamps('2026-12-21', { storage });
  assert.equal(stamps.streakDays, 3);
  assert.equal(stamps.today['zen-orbit'].score, 1850);
  assert.ok(storage.getItem(DAILY_STAMPS_KEY));

  // Verify game record backup export ignores daily stamps key when no game records exist
  assert.throws(() => exportRecords(storage));

  const tour = buildDailyTourState([
    { slug: 'zen-orbit', title: '引力弦', dailyHref: './games/zen-orbit/?mode=daily' },
    { slug: 'shadow-step', title: '暗影潜行', dailyHref: './games/shadow-step/?mode=daily' },
  ], stamps);
  assert.equal(tour.doneCount, 1);
  assert.equal(tour.total, 2);
  assert.equal(tour.next.slug, 'shadow-step');
  const share = formatDailyShareText(tour);
  assert.ok(share.includes('◆◇ 1/2') && share.includes('连续 3 天') && share.includes('引力弦'));
});

test('shared/mobile.js shows explicit prompt + switch/exit buttons and never hijacks gameplay gestures', async () => {
  const fs = await import('node:fs');
  const vm = await import('node:vm');
  const src = fs.readFileSync(new URL('../shared/mobile.js', import.meta.url), 'utf8');

  class FakeEl extends EventTarget {
    constructor(tag) {
      super();
      this.tagName = tag.toUpperCase();
      this.nodeType = 1;
      this.attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.className = '';
      this.textContent = '';
      this.hidden = false;
      this.id = '';
      this.dataset = {};
      this.classList = { add() {}, remove() {}, toggle() {} };
      this.blurred = false;
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    toggleAttribute(k, f) { if (f === false) this.attrs.delete(k); else this.attrs.set(k, ''); }
    append(...nodes) {
      for (const n of nodes) {
        if (n.parentNode) n.parentNode.children = n.parentNode.children.filter((c) => c !== n);
        n.parentNode = this;
        this.children.push(n);
      }
    }
    blur() { this.blurred = true; }
    querySelector(sel) {
      const m = sel.match(/^\[([a-z0-9-]+)\]$/i);
      for (const c of this.children) {
        if (m && c.attrs.has(m[1])) return c;
        const found = c.querySelector(sel);
        if (found) return found;
      }
      return null;
    }
  }

  let fsRequested = 0;
  let fsExited = 0;
  let lockCalls = [];
  let unlockCalls = 0;

  const doc = new EventTarget();
  const root = new FakeEl('html');
  const head = new FakeEl('head');
  const body = new FakeEl('body');
  const scriptEl = new FakeEl('script');
  scriptEl.dataset = { mobile: 'zen-orbit', orientation: 'landscape' };
  doc.documentElement = root;
  doc.head = head;
  doc.body = body;
  doc.fullscreenEnabled = true;
  doc.fullscreenElement = null;
  doc.createElement = (tag) => new FakeEl(tag);
  doc.getElementById = (id) => (head.children.find((c) => c.id === id) || null);
  doc.querySelector = (sel) => {
    if (sel === 'script[data-mobile]') return scriptEl;
    return body.querySelector(sel);
  };
  root.requestFullscreen = async () => {
    fsRequested += 1;
    doc.fullscreenElement = root;
    doc.dispatchEvent(new Event('fullscreenchange'));
  };
  doc.exitFullscreen = async () => {
    fsExited += 1;
    doc.fullscreenElement = null;
    doc.dispatchEvent(new Event('fullscreenchange'));
  };

  const win = new EventTarget();
  win.innerWidth = 360;
  win.innerHeight = 640;
  win.matchMedia = (q) => ({ matches: q.includes('pointer: coarse') });
  win.setTimeout = setTimeout;
  win.clearTimeout = clearTimeout;
  win.location = { pathname: '/games/zen-orbit/' };
  win.navigator = { maxTouchPoints: 5 };
  win.screen = {
    orientation: {
      lock: async (dir) => { lockCalls.push(dir); },
      unlock: () => { unlockCalls += 1; },
    },
  };
  win.document = doc;
  win.window = win;

  vm.runInNewContext(src, {
    window: win,
    document: doc,
    screen: win.screen,
    navigator: win.navigator,
    location: win.location,
    matchMedia: win.matchMedia,
    Event,
    setTimeout,
    clearTimeout,
  });

  // 1. No silent lock or fullscreen on load or gameplay gestures
  assert.equal(fsRequested, 0);
  assert.deepEqual(lockCalls, []);
  win.dispatchEvent(new Event('click'));
  win.dispatchEvent(new Event('touchend'));
  win.dispatchEvent(new Event('pointerup'));
  win.dispatchEvent(new Event('keydown'));
  await settle();
  assert.equal(fsRequested, 0, 'gameplay gestures must never hijack into fullscreen');
  assert.deepEqual(lockCalls, [], 'gameplay gestures must never silently lock orientation');

  // 2. Visible prompt bar with explicit switch and dismiss buttons
  const bar = body.querySelector('[data-screen-mode]');
  assert.ok(bar);
  assert.equal(bar.getAttribute('data-screen-state'), 'prompt');
  const promptEl = bar.querySelector('[data-screen-prompt]');
  const toggleBtn = bar.querySelector('[data-screen-toggle]');
  const dismissBtn = bar.querySelector('[data-screen-dismiss]');
  assert.equal(promptEl.hidden, false);
  assert.ok(promptEl.textContent.includes('横屏全屏'));
  assert.equal(toggleBtn.hidden, false);
  assert.equal(dismissBtn.hidden, false);

  // 3. Dismiss collapses prompt to compact button without switching screen
  dismissBtn.dispatchEvent(new Event('click'));
  assert.equal(bar.getAttribute('data-screen-state'), 'compact');
  assert.equal(promptEl.hidden, true);
  assert.equal(toggleBtn.hidden, false);
  assert.equal(fsRequested, 0);

  // 4. Explicit switch enters fullscreen + landscape lock and exposes Exit button
  toggleBtn.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(fsRequested, 1);
  assert.deepEqual(lockCalls, ['landscape']);
  assert.equal(bar.getAttribute('data-screen-state'), 'active');
  assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true');
  assert.ok(toggleBtn.textContent.includes('退出全屏'));

  // 5. Explicit exit leaves fullscreen + unlocks orientation
  toggleBtn.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(fsExited, 1);
  assert.equal(unlockCalls, 1);
  assert.equal(bar.getAttribute('data-screen-state'), 'compact');
  assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false');
});
