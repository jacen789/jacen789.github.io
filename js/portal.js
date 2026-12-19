import { bindBackup } from './portal-backup.js?v=26';
import { bindWakePreference } from '../shared/screen-awake.js';
import { syncHeroRecordBadge, syncProgress } from './portal-records.js?v=26';
import { bindGameUpdates } from './portal-updates.js?v=23';
import { initArenaPreview } from './portal-arena-preview.js?v=23';
import { HAND_TYPES } from '../games/goldhand/js/hands.js';
import { WORLD_H, WORLD_W } from '../games/star-core-arena/js/core/config.js';

const categories = { all: '全部作品', games: '独立游戏', tools: '离线工具', saved: '我的收藏' };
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
  bindGameUpdates();
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      dialog.addEventListener('click', (event) => {
        if (event.target !== dialog) return;
        const r = dialog.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) {
          dialog.close();
        }
      });
    }
  }

  const library = loadLibrary();
  const cards = [...document.querySelectorAll('.works article.card')];
  const groups = [...document.querySelectorAll('section.group')];
  const views = [...document.querySelectorAll('.views button')];
  const nav = [...document.querySelectorAll('nav a')];

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ favorites: [...library.favorites], list: library.list }));
    } catch { /* Keep selection in memory in private mode. */ }
  }

  function filter() {
    const category = nav.find((link) => link.hash === location.hash)?.hash.slice(1) || 'all';
    nav.forEach((link) => {
      if (link.hash === '#' + category) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });

    let totalVisible = 0;
    for (const card of cards) {
      const saved = library.favorites.has(card.dataset.id);
      const hidden = category === 'saved' ? !saved : category !== 'all' && category !== card.dataset.type;
      card.hidden = hidden;
      if (!hidden) totalVisible++;
      card.querySelector('.save')?.setAttribute('aria-pressed', String(saved));
    }

    for (const group of groups) {
      const groupCards = [...group.querySelectorAll('article.card')];
      const shown = groupCards.filter((c) => !c.hidden).length;
      group.hidden = shown === 0;
      const badge = group.querySelector('.group-count');
      if (badge) badge.textContent = String(shown).padStart(2, '0');
    }

    document.getElementById('heading').textContent = categories[category];
    document.getElementById('count').textContent = String(totalVisible).padStart(2, '0');
    document.querySelector('.empty').hidden = totalVisible > 0;
  }

  function setLayout(list) {
    library.list = list;
    document.body.classList.toggle('list-view', list);
    views.forEach((button, i) => button.setAttribute('aria-pressed', String(list === (i === 1))));
  }

  for (const button of document.querySelectorAll('[data-detail]')) {
    button.addEventListener('click', () => showDetails(button.dataset.detail));
  }
  views.forEach((button, i) => {
    button.addEventListener('click', () => { setLayout(i === 1); save(); });
  });
  for (const card of cards) {
    const { id } = card.dataset;
    const button = card.querySelector('.save');
    button?.addEventListener('click', () => {
      if (!library.favorites.delete(id)) library.favorites.add(id);
      save();
      if (location.hash === '#saved') filter();
      else button.setAttribute('aria-pressed', String(library.favorites.has(id)));
    });
  }

  setLayout(library.list);
  window.addEventListener('hashchange', filter);
  window.addEventListener('pageshow', syncProgress);
  window.addEventListener('storage', syncProgress);
  syncProgress();
  filter();
}

if (typeof document !== 'undefined') boot();
