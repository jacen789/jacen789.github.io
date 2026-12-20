import { bindSmoothDialogExit, setupLightDismissFallback } from '../../shared/dialog.js';
import { runViewTransition } from '../../shared/view-transition.js';
import { bindBackup } from './portal-backup.js?v=31';
import { bindWakePreference } from '../../shared/screen-awake.js';
import { syncHeroRecordBadge, syncProgress } from './portal-records.js?v=32';
import { bindAppUpdates } from './portal-updates.js?v=28';
import { initArenaPreview } from './portal-arena-preview.js?v=28';
import { HAND_TYPES } from '../../shared/hand-types.js';
import { WORLD_H, WORLD_W } from '../../shared/arena-map.js';
import { bindCategories } from './portal-filters.js?v=4';

const storageKey = 'jacen789.library';

function loadLibrary() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    return { favorites: new Set(saved?.favorites), list: saved?.list === true };
  } catch {
    return { favorites: new Set(), list: false };
  }
}

function showDetails(id) {
  const dialog = document.getElementById(id + '-info');
  if (!dialog) return;
  dialog.showModal();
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

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ favorites: [...library.favorites], list: library.list }));
    } catch { /* Keep selection in memory in private mode. */ }
  }

  function setLayout(list, animated = false) {
    const apply = () => {
      library.list = list;
      document.body.classList.toggle('list-view', list);
      views.forEach((button, i) => button.setAttribute('aria-pressed', String(list === (i === 1))));
    };
    if (animated) runViewTransition(apply);
    else apply();
  }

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
  window.addEventListener('pageshow', syncProgress);
  window.addEventListener('storage', syncProgress);
  syncProgress();
}

if (typeof document !== 'undefined') boot();
