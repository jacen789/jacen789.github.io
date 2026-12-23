import { createToast, openDialog, watchAutoHideBar } from '../../shared/app-kit.js';
import { bindSmoothDialogExit, setupLightDismissFallback } from '../../shared/dialog.js';
import { readJson, writeJson } from '../../shared/game-storage.js';
import { runViewTransition } from '../../shared/view-transition.js';
import { bindWakePreference, wakeEnabled } from '../../shared/screen-awake.js';
import { bindBackup } from './portal-backup.js?v=39';
import { syncProgress } from './portal-records.js?v=42';
import { bindAppUpdates } from './portal-updates.js?v=30';
import { bindViews } from './portal-filters.js?v=13';
import { bindPortalPalette } from './portal-palette.js?v=8';
import { bindDailyTour } from './portal-daily.js?v=4';
import { bindFileImport } from './portal-files.js?v=2';

const STORAGE_KEY = 'jacen789.library';

function loadLibrary() {
  const saved = readJson(STORAGE_KEY, null, { silent: true });
  const ids = Array.isArray(saved?.favorites) ? saved.favorites.filter(id => typeof id === 'string') : [];
  return { favorites: new Set(ids), list: saved?.list === true };
}

function showDetails(id) {
  const dialog = document.getElementById(id + '-info');
  if (!dialog || dialog.open) return;
  const details = dialog.querySelector('.classic-mode');
  if (details) details.open = false;
  openDialog(dialog);
}

// Start the tactical map only when the classic section is actually visible.
// A close while the module loads must not start an invisible render loop.
function bindArenaPreview() {
  const dialog = document.getElementById('arena-info');
  const details = dialog.querySelector('.classic-mode');
  let current;
  const stop = () => {
    current?.abort();
    current = null;
  };
  dialog.addEventListener('close', stop);
  details.addEventListener('toggle', () => {
    stop();
    if (!dialog.open || !details.open) return;
    current = new AbortController();
    showMap(current.signal);
  });
}

async function showMap(signal) {
  const map = document.getElementById('arena-preview');
  const caption = document.getElementById('arena-stage-caption');
  caption.textContent = '正在加载战术地图…';
  signal.addEventListener('abort', () => {
    map.hidden = true;
    caption.textContent = '';
  }, { once: true });
  try {
    const { initArenaPreview } = await import('./portal-arena-preview.js?v=30');
    if (signal.aborted) return;
    map.hidden = false;
    const preview = initArenaPreview();
    if (!preview) {
      map.hidden = true;
      caption.textContent = '此浏览器无法绘制战术地图。';
      return;
    }
    signal.addEventListener('abort', () => preview.destroy(), { once: true });
  } catch {
    if (signal.aborted) return;
    map.hidden = true;
    caption.textContent = '地图加载失败。请检查网络，刷新页面后再试。';
  }
}

function readWork(card) {
  const link = card.querySelector('.card-link');
  return {
    card, link,
    id: card.dataset.id,
    slug: card.id,
    type: card.dataset.type,
    title: link.textContent.trim(),
    save: card.querySelector('.save'),
    badge: card.querySelector('.card-badge').textContent.trim(),
    desc: card.querySelector('.summary').textContent.trim(),
    tags: card.dataset.keywords,
  };
}

function readClassic({ slug, type, id }) {
  const section = document.querySelector('#' + id + '-info .classic-mode');
  const link = section.querySelector('.classic-link');
  const daily = section.querySelector('.daily-link');
  return {
    slug, type, link, daily,
    title: link.textContent.trim(),
    tags: section.dataset.keywords,
    badge: '经典',
    desc: section.querySelector('p').textContent.trim(),
    dailyHref: daily?.getAttribute('href'),
  };
}

function boot() {
  const header = document.querySelector('.top-bar');
  watchAutoHideBar(header);
  // At larger text sizes the navigation may wrap before the viewport breakpoint.
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--header-height', header.offsetHeight + 'px');
    });
    observer.observe(header);
  }
  const wake = document.getElementById('wake-play');
  bindWakePreference(wake);
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    setupLightDismissFallback(dialog);
    bindSmoothDialogExit(dialog);
  }
  // A history navigation can arrive while a different modal is open.
  window.addEventListener('hashchange', () => {
    document.querySelector('dialog[open]')?.close();
  });
  bindBackup();
  bindArenaPreview();

  const works = [...document.querySelectorAll('.works .card')].map(readWork);
  const games = works.filter(work => work.type === 'games');
  const views = [...document.querySelectorAll('.views button')];
  const library = loadLibrary();
  const filter = bindViews(works, library.favorites);
  const notify = createToast('#notice', 3200);
  const classics = games.map(readClassic);
  const syncDaily = bindDailyTour(classics.filter(work => work.daily));
  const pendingUpdate = bindAppUpdates();
  bindFileImport(pendingUpdate);

  function saveLibrary() {
    const data = { favorites: [...library.favorites], list: library.list };
    if (!writeJson(STORAGE_KEY, data, { silent: true })) {
      notify('浏览器无法保存偏好，本次更改仅在当前页面有效。');
    }
  }

  function applyLayout() {
    document.body.classList.toggle('list-view', library.list);
    views.forEach((button, i) => button.setAttribute('aria-pressed', String(library.list === (i === 1))));
  }

  function setLayout(list) {
    if (list === library.list) return;
    // Persist the intended mode synchronously, even if a transition is skipped.
    library.list = list;
    saveLibrary();
    runViewTransition(applyLayout);
  }

  bindPortalPalette({ works, classics, onToggleLayout: () => setLayout(!library.list) });
  document.getElementById('surprise').addEventListener('click', () => {
    games[Math.floor(Math.random() * games.length)].link.click();
  });
  for (const button of document.querySelectorAll('[data-detail]')) {
    button.addEventListener('click', () => showDetails(button.dataset.detail));
  }
  views.forEach((button, i) => button.addEventListener('click', () => setLayout(i === 1)));
  for (const { id, save } of works) {
    save.addEventListener('click', () => {
      if (!library.favorites.delete(id)) library.favorites.add(id);
      saveLibrary();
      filter(location.hash.startsWith('#saved'));
    });
  }

  function syncLibrary() {
    const saved = loadLibrary();
    library.favorites.clear();
    for (const id of saved.favorites) library.favorites.add(id);
    library.list = saved.list;
    applyLayout();
    filter();
  }
  function syncRecords() {
    syncProgress();
    syncDaily();
    wake.checked = wakeEnabled();
  }
  window.addEventListener('pageshow', event => {
    if (event.persisted) { syncLibrary(); syncRecords(); }
  });
  window.addEventListener('storage', event => {
    if (event.key === STORAGE_KEY || event.key === null) syncLibrary();
    if (event.key !== STORAGE_KEY) syncRecords();
  });
  applyLayout();
  syncRecords();
  document.querySelector('.controls').removeAttribute('inert');
  document.documentElement.classList.add('ready');
}

if (typeof document !== 'undefined') boot();
