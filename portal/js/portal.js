import { openDialog, watchAutoHideBar } from '../../shared/app-kit.js';
import { bindSmoothDialogExit, setupLightDismissFallback } from '../../shared/dialog.js';
import { readJson, writeJson } from '../../shared/game-storage.js';
import { runViewTransition } from '../../shared/view-transition.js';
import { bindBackup } from './portal-backup.js?v=33';
import { bindWakePreference } from '../../shared/screen-awake.js';
import { syncHeroRecordBadge, syncProgress } from './portal-records.js?v=36';
import { bindAppUpdates } from './portal-updates.js?v=28';
import { initArenaPreview } from './portal-arena-preview.js?v=29';
import { HAND_TYPES } from '../../shared/hand-types.js';
import { WORLD_H, WORLD_W } from '../../shared/arena-map.js';
import { bindCategories } from './portal-filters.js?v=7';
import { bindPortalPalette } from './portal-palette.js?v=1';
import { bindDailyTour } from './portal-daily.js?v=1';

const STORAGE_KEY = 'jacen789.library';

function loadLibrary() {
  const saved = readJson(STORAGE_KEY, null, { silent: true });
  return { favorites: new Set(saved?.favorites), list: saved?.list === true };
}

function showDetails(id) {
  const dialog = document.getElementById(id + '-info');
  if (!dialog) return;
  openDialog(dialog);
  if (id === 'goldhand') {
    syncHeroRecordBadge(HAND_TYPES.length);
    return;
  }
  if (id !== 'arena') return;

  dialog.querySelector('canvas')?.setAttribute('aria-label', WORLD_W + ' × ' + WORLD_H + ' 战术地图');
  const preview = initArenaPreview();
  dialog.addEventListener('close', () => {
    preview?.destroy();
  }, { once: true });
}

function boot() {
  watchAutoHideBar(document.querySelector('.top-bar'));
  bindBackup();
  bindWakePreference(document.getElementById('wake-play'));
  bindAppUpdates();
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    setupLightDismissFallback(dialog);
    bindSmoothDialogExit(dialog);
  }

  const library = loadLibrary();
  const cards = [...document.querySelectorAll('.works article.card')];
  const filter = bindCategories(library.favorites);
  const views = [...document.querySelectorAll('.views button')];
  const save = () => writeJson(STORAGE_KEY, { favorites: [...library.favorites], list: library.list }, { silent: true });

  function setLayout(list, animated = false) {
    const apply = () => {
      library.list = list;
      document.body.classList.toggle('list-view', list);
      views.forEach((button, i) => button.setAttribute('aria-pressed', String(list === (i === 1))));
    };
    if (animated) runViewTransition(apply);
    else apply();
  }

  bindPortalPalette({
    cards,
    onToggleLayout: () => { setLayout(!library.list, true); save(); },
  });
  const syncDaily = bindDailyTour(cards);

  for (const button of document.querySelectorAll('[data-detail]')) {
    button.addEventListener('click', () => showDetails(button.dataset.detail));
  }
  views.forEach((button, i) => {
    button.addEventListener('click', () => { setLayout(i === 1, true); save(); });
  });
  for (const card of cards) {
    const { id } = card.dataset;
    const button = card.querySelector('.save');
    button?.addEventListener('click', () => {
      if (!library.favorites.delete(id)) library.favorites.add(id);
      save();
      if (location.hash === '#saved') filter(true);
      else button.setAttribute('aria-pressed', String(library.favorites.has(id)));
    });
  }

  setLayout(library.list);
  const syncAll = () => {
    syncProgress();
    syncDaily();
  };
  window.addEventListener('pageshow', syncAll);
  window.addEventListener('storage', syncAll);
  syncAll();
}

if (typeof document !== 'undefined') boot();
