import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import { ScreenAwake } from '../shared/screen-awake.js';
import { CareerStore, CAREER_STORAGE_KEY } from '../games/star-core-arena/js/platform/career.js';
import { exportRecords, restoreRecords } from '../portal/js/portal-records.js';
import { matchWorkQuery } from '../portal/js/portal-palette.js';
import { routeDroppedFile, isDroppableImageFile } from '../portal/js/portal-files.js';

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
  source.setItem('hexa_isle_v1', '{"bestScore":12}');
  source.setItem('orbit_metro_v1', '{"bestPassengers":30}');
  source.setItem('pdf_forge_v1', '{"exportedPdfs":2,"note":"private"}');
  source.setItem('text_forge_v1', '{"paperMode":true,"note":"secret-note"}');
  const backup = exportRecords(source);
  assert.ok(!backup.includes('private'));
  assert.ok(!backup.includes('secret-note'));
  const target = memory();
  target.setItem('hexa_isle_v1', '{"bestScore":7}');
  assert.deepEqual(restoreRecords(backup, target), { added: 1, skipped: 1 });
  assert.equal(target.getItem('hexa_isle_v1'), '{"bestScore":7}');
  assert.equal(target.getItem('orbit_metro_v1'), '{"bestPassengers":30}');
});

test('unknown keys and incompatible backup versions fail before any write', () => {
  const target = memory();
  const data = { format: 'jacen789-game-records', version: 1,
    records: { hexa_isle_v1: { bestScore: 1 }, unexpected: {} } };
  assert.throws(() => restoreRecords(JSON.stringify(data), target));
  delete data.records.unexpected;
  data.version++;
  assert.throws(() => restoreRecords(JSON.stringify(data), target));
  assert.equal(target.getItem('hexa_isle_v1'), null);
});

test('one backup covers every game including arena achievements and mastery', () => {
  const source = memory();
  source.setItem('star_core_arena_best_kills', '8');
  const arena = new CareerStore(source);
  arena.recordMatch({ heroIdx: 4, win: true, kills: 3, deaths: 1, assists: 2 });
  const fields = {
    orbit_metro: 'bestPassengers',
    hexa_isle: 'bestScore',
    apex_drift: 'bestScore',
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
  const records = { hexa_isle_v1: { bestScore: 3 }, [CAREER_STORAGE_KEY]: { v: 99, matches: 1 } };
  const file = JSON.stringify({ format: 'jacen789-game-records', version: 1, records });
  assert.throws(() => restoreRecords(file, target), /版本/);
  assert.equal(target.getItem('hexa_isle_v1'), null);
  assert.equal(target.getItem(CAREER_STORAGE_KEY), null);

  const badScore = JSON.stringify({
    format: 'jacen789-game-records',
    version: 1,
    records: { hexa_isle_v1: { bestScore: 5 }, apex_drift_v1: { bestScore: 'bad' } }
  });
  assert.throws(() => restoreRecords(badScore, target));
  assert.equal(target.getItem('hexa_isle_v1'), null);
  assert.equal(target.getItem('apex_drift_v1'), null);
});

test('portal palette query matching and file drop router dispatch cleanly', () => {
  const item = { title: '星河调度', slug: 'orbit-metro', badge: '轨道调度', desc: '跨河架桥多线换乘', tags: '星轨地铁 模拟经营 策略' };
  assert.equal(matchWorkQuery(item, ''), true);
  assert.equal(matchWorkQuery(item, '星轨 换乘'), true);
  assert.equal(matchWorkQuery(item, '星河 换乘'), true);
  assert.equal(matchWorkQuery(item, 'METRO'), true);
  assert.equal(matchWorkQuery(item, '星轨 竞速'), false);

  const csvRoute = routeDroppedFile('sales.csv', 'a,b\n1,2');
  assert.equal(csvRoute.target, 'text-forge');
  assert.equal(csvRoute.payload.name, 'sales.csv');
  assert.equal(csvRoute.payload.text, 'a,b\n1,2');

  const mdRoute = routeDroppedFile('notes.md', '# Hello');
  assert.equal(mdRoute.target, 'text-forge');
  assert.equal(mdRoute.payload.name, 'notes.md');
  assert.equal(mdRoute.payload.text, '# Hello');

  assert.equal(routeDroppedFile('archive.zip', 'bin'), null);
  assert.equal(isDroppableImageFile('photo.jpg', ''), true);
  assert.equal(isDroppableImageFile('unnamed', 'image/webp'), true);
  assert.equal(isDroppableImageFile('archive.zip', 'application/zip'), false);
});

test('portal search combines category, daily, full-width and case-insensitive terms', () => {
  const game = { type: 'games', slug: 'orbit-metro', title: '星河调度', daily: true };
  const tool = { type: 'tools', slug: 'pdf-forge', title: '快印 PDF' };
  assert.ok(matchWorkQuery(game, ' 游戏　每日 ｍＥＴＲＯ '));
  assert.ok(matchWorkQuery(tool, '离线工具 ＰＤＦ'));
  assert.equal(matchWorkQuery(tool, '每日'), false);
  assert.equal(matchWorkQuery(game, '工具'), false);
});

test('daily tour uses the corresponding local or UTC day at a date boundary', async () => {
  const { buildDailyTourState } = await import('../portal/js/portal-daily.js');
  const works = [
    { slug: 'hexa-isle', dailyHref: 'isle' },
    { slug: 'orbit-metro', dailyHref: 'metro' },
    { slug: 'apex-drift', dailyHref: 'race', clock: 'utc' },
  ];
  const local = { dateKey: '2026-12-21', today: { 'hexa-isle': { label: '新岛' } } };
  const utc = { dateKey: '2026-12-20', today: { 'orbit-metro': {}, 'apex-drift': { label: '完赛' } } };
  const tour = buildDailyTourState(works, local, utc);
  assert.deepEqual(tour.items.map(item => item.done), [true, false, true]);
  assert.equal(tour.next.href, 'metro');
  assert.equal(tour.items[2].label, '完赛');
  assert.equal(tour.dateKey, local.dateKey);
  assert.equal(tour.doneCount, 2);
  const previous = buildDailyTourState(works, utc, local);
  assert.deepEqual(previous.items.map(item => item.done), [false, true, false]);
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

  recordDailyStamp('hexa-isle', { dateKey: '2026-12-19', score: 1200, label: '完美六契' }, { storage });
  recordDailyStamp('orbit-metro', { dateKey: '2026-12-20', score: 1500, label: '满载通车' }, { storage });
  recordDailyStamp('hexa-isle', { dateKey: '2026-12-21', score: 1850, label: '完美六契' }, { storage });

  const stamps = readDailyStamps('2026-12-21', { storage });
  assert.equal(stamps.streakDays, 3);
  assert.equal(stamps.today['hexa-isle'].score, 1850);
  assert.ok(storage.getItem(DAILY_STAMPS_KEY));

  // Verify game record backup export ignores daily stamps key when no game records exist
  assert.throws(() => exportRecords(storage));

  const tour = buildDailyTourState([
    { slug: 'hexa-isle', title: '群岛拼图', dailyHref: './games/hexa-isle/?mode=daily' },
    { slug: 'orbit-metro', title: '星河调度', dailyHref: './games/orbit-metro/?mode=daily' },
  ], stamps);
  assert.equal(tour.doneCount, 1);
  assert.equal(tour.total, 2);
  assert.equal(tour.next.slug, 'orbit-metro');
  const share = formatDailyShareText(tour);
  assert.ok(share.includes('◆◇ 1/2') && share.includes('连续 3 天') && share.includes('群岛拼图'));
});

test('shared/mobile.js enforces single-entry screen controls across portrait/landscape/desktop, sessionStorage & custom targets', async () => {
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
      this.parentElement = null;
      this.className = '';
      this.textContent = '';
      this.hidden = false;
      this.id = '';
      this.dataset = {};
      this.classList = {
        add: (...cls) => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...cls])].join(' '); },
        remove: (...cls) => { this.className = this.className.split(/\s+/).filter((c) => c && !cls.includes(c)).join(' '); },
        contains: (c) => this.className.split(/\s+/).includes(c),
        toggle: (c, f) => {
          const has = this.classList.contains(c);
          const next = f === undefined ? !has : Boolean(f);
          if (next) this.classList.add(c);
          else this.classList.remove(c);
        },
      };
      this.blurred = false;
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    toggleAttribute(k, f) { if (f === false) this.attrs.delete(k); else this.attrs.set(k, ''); }
    closest(sel) {
      if (sel !== '[hidden]') return null;
      let cur = this;
      while (cur) {
        if (cur.hidden) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n.parentNode) n.parentNode.children = n.parentNode.children.filter((c) => c !== n);
        n.parentNode = this;
        n.parentElement = this;
        this.children.push(n);
      }
    }
    prepend(...nodes) {
      for (const n of [...nodes].reverse()) {
        if (n.parentNode) n.parentNode.children = n.parentNode.children.filter((c) => c !== n);
        n.parentNode = this;
        n.parentElement = this;
        this.children.unshift(n);
      }
    }
    blur() { this.blurred = true; }
    querySelectorAll(sel) {
      const m = sel.match(/^\[([a-z0-9-]+)\]$/i);
      const out = [];
      for (const c of this.children) {
        if (m && c.attrs.has(m[1])) out.push(c);
        out.push(...c.querySelectorAll(sel));
      }
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  function createEnv({ width, height, touch, sessionMap = new Map(), throwSession = false }) {
    let fsRequested = 0;
    let fsExited = 0;
    let lockCalls = [];
    let unlockCalls = 0;

    const doc = new EventTarget();
    const root = new FakeEl('html');
    const head = new FakeEl('head');
    const body = new FakeEl('body');
    const overlaySlot = new FakeEl('header');
    overlaySlot.setAttribute('data-screen-slot', 'overlay');
    const hudSlot = new FakeEl('nav');
    hudSlot.setAttribute('data-screen-slot', '');
    const deckPane = new FakeEl('section');
    body.append(overlaySlot, hudSlot, deckPane);

    const scriptEl = new FakeEl('script');
    scriptEl.dataset = { mobile: 'apex-drift', orientation: 'landscape' };
    doc.documentElement = root;
    doc.head = head;
    doc.body = body;
    doc.fullscreenEnabled = true;
    doc.fullscreenElement = null;
    doc.createElement = (tag) => new FakeEl(tag);
    doc.getElementById = (id) => (head.children.find((c) => c.id === id) || null);
    doc.querySelector = (sel) => (sel === 'script[data-mobile]' ? scriptEl : body.querySelector(sel));
    doc.querySelectorAll = (sel) => body.querySelectorAll(sel);

    const makeReqFs = (el) => async () => {
      fsRequested += 1;
      doc.fullscreenElement = el;
      doc.dispatchEvent(new Event('fullscreenchange'));
    };
    root.requestFullscreen = makeReqFs(root);
    deckPane.requestFullscreen = makeReqFs(deckPane);
    doc.exitFullscreen = async () => {
      fsExited += 1;
      doc.fullscreenElement = null;
      doc.dispatchEvent(new Event('fullscreenchange'));
    };

    const win = new EventTarget();
    win.innerWidth = width;
    win.innerHeight = height;
    win.matchMedia = (q) => ({ matches: touch && q.includes('pointer: coarse') });
    win.setTimeout = setTimeout;
    win.clearTimeout = clearTimeout;
    win.location = { pathname: '/games/apex-drift/' };
    win.navigator = { maxTouchPoints: touch ? 5 : 0 };
    win.screen = {
      orientation: {
        lock: async (dir) => { lockCalls.push(dir); },
        unlock: () => { unlockCalls += 1; },
      },
    };
    if (throwSession) {
      Object.defineProperty(win, 'sessionStorage', {
        get() { throw new Error('SecurityError'); },
      });
    } else {
      win.sessionStorage = {
        getItem: (k) => (sessionMap.has(k) ? sessionMap.get(k) : null),
        setItem: (k, v) => { sessionMap.set(k, String(v)); },
      };
    }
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

    const visibleControls = () =>
      doc.querySelectorAll('[data-screen-control]').filter((el) => !el.hidden && !el.closest('[hidden]'));

    return {
      win, doc, root, body, overlaySlot, hudSlot, deckPane,
      get fsRequested() { return fsRequested; },
      get fsExited() { return fsExited; },
      get lockCalls() { return lockCalls; },
      get unlockCalls() { return unlockCalls; },
      visibleControls,
    };
  }

  // Case 1: Mobile portrait -> prompt shown, topbar toggle hidden (strictly 1 visible control), zero silent hijack
  const session = new Map();
  const mob = createEnv({ width: 360, height: 640, touch: true, sessionMap: session });
  assert.equal(mob.root.dataset.screenMode, 'prompt');
  assert.equal(mob.fsRequested, 0);
  assert.deepEqual(mob.lockCalls, []);
  mob.win.dispatchEvent(new Event('click'));
  mob.win.dispatchEvent(new Event('touchend'));
  mob.win.dispatchEvent(new Event('pointerup'));
  mob.win.dispatchEvent(new Event('keydown'));
  await settle();
  assert.equal(mob.fsRequested, 0, 'gameplay gestures must never hijack into fullscreen');
  assert.deepEqual(mob.lockCalls, [], 'gameplay gestures must never silently lock orientation');

  const promptBar = mob.body.querySelector('[data-screen-prompt-bar]');
  const toggleBtn = mob.body.querySelector('[data-screen-toggle]');
  const dismissBtn = mob.body.querySelector('[data-screen-dismiss]');
  assert.equal(promptBar.hidden, false);
  assert.equal(toggleBtn.hidden, true, 'topbar toggle must stay hidden while portrait prompt is open');
  assert.equal(mob.visibleControls().length, 1, 'strictly 1 visible fullscreen control in prompt state');

  // Dismiss persists in sessionStorage and switches cleanly to single topbar button in overlay slot
  dismissBtn.dispatchEvent(new Event('click'));
  assert.equal(mob.root.dataset.screenMode, 'idle');
  assert.equal(promptBar.hidden, true);
  assert.equal(toggleBtn.hidden, false);
  assert.equal(toggleBtn.parentNode, mob.overlaySlot);
  assert.equal(mob.visibleControls().length, 1);

  // Dual-slot migration when overlay hides -> same single button moves into gameplay HUD slot
  mob.overlaySlot.hidden = true;
  mob.win.screenMode.sync();
  assert.equal(toggleBtn.parentNode, mob.hudSlot);
  assert.equal(mob.visibleControls().length, 1);

  // Custom element target: button reparents into deckPane on fullscreen & returns on exit
  mob.win.screenMode.setTarget({ element: mob.deckPane, enterLabel: '全屏放映', exitLabel: '退出放映' });
  assert.ok(toggleBtn.textContent.includes('全屏放映'));
  toggleBtn.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(mob.fsRequested, 1);
  assert.deepEqual(mob.lockCalls, ['landscape']);
  assert.equal(mob.doc.fullscreenElement, mob.deckPane);
  assert.equal(toggleBtn.parentNode, mob.deckPane);
  assert.ok(toggleBtn.textContent.includes('退出放映'));
  assert.equal(mob.visibleControls().length, 1);

  toggleBtn.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(mob.fsExited, 1);
  assert.equal(mob.unlockCalls, 1, 'orientation.unlock must run once on exit');
  assert.equal(toggleBtn.parentNode, mob.hudSlot);
  assert.equal(mob.root.dataset.screenMode, 'idle');
  assert.equal(mob.visibleControls().length, 1);

  // Case 2: Next page in same session remembers dismissal -> starts directly in idle without re-prompting
  const mobNext = createEnv({ width: 360, height: 640, touch: true, sessionMap: session });
  assert.equal(mobNext.root.dataset.screenMode, 'idle');
  assert.equal(mobNext.body.querySelector('[data-screen-prompt-bar]').hidden, true);
  assert.equal(mobNext.visibleControls().length, 1);

  // Case 3: Desktop & Mobile landscape start directly in idle (no prompt banner)
  const desk = createEnv({ width: 1366, height: 768, touch: false });
  assert.equal(desk.root.dataset.screenMode, 'idle');
  assert.equal(desk.body.querySelector('[data-screen-prompt-bar]').hidden, true);
  assert.equal(desk.visibleControls().length, 1);

  const land = createEnv({ width: 640, height: 360, touch: true });
  assert.equal(land.root.dataset.screenMode, 'idle');
  assert.equal(land.body.querySelector('[data-screen-prompt-bar]').hidden, true);
  assert.equal(land.visibleControls().length, 1);

  // Case 4: Restricted browser throwing SecurityError on sessionStorage still boots & dismisses cleanly
  const restricted = createEnv({ width: 360, height: 640, touch: true, throwSession: true });
  assert.equal(restricted.root.dataset.screenMode, 'prompt');
  restricted.body.querySelector('[data-screen-dismiss]').dispatchEvent(new Event('click'));
  assert.equal(restricted.root.dataset.screenMode, 'idle');
  assert.equal(restricted.visibleControls().length, 1);
});
