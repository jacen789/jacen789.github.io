import { syncHeroRecordBadge, syncProgress } from './portal-records.js?v=11';
import { bindGameUpdates } from './portal-updates.js?v=11';

const categories = { all: '全部作品', games: '游戏', tools: '工具', saved: '我的收藏' };
const storageKey = 'jacen789.library';

function loadLibrary() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    return { favorites: new Set(saved?.favorites), list: saved?.list === true };
  } catch {
    return { favorites: new Set(), list: false };
  }
}

// Only load the simulations while the visitor is exploring a game.
async function showDetails(id) {
  const dialog = document.getElementById(id + '-info');
  dialog.showModal();
  if (id === 'camera') return;
  let preview;
  const session = new AbortController();
  dialog.addEventListener('close', () => {
    session.abort();
    preview?.destroy();
  }, { once: true });
  if (id === 'issen') {
    syncHeroRecordBadge();
    const [{ initIssenHero }, { IssenWorld }, art] = await Promise.all([
      import('./portal-issen-hero.js?v=11'),
      import('../games/issen/js/engine.js'),
      import('../games/issen/js/art.js'),
    ]);
    if (!session.signal.aborted && dialog.open) preview = initIssenHero(new IssenWorld(), art);
  } else {
    const [{ initArenaPreview }, config] = await Promise.all([
      import('./portal-arena-preview.js'),
      import('../games/star-core-arena/js/core/config.js'),
    ]);
    if (!session.signal.aborted && dialog.open) {
      dialog.querySelector('canvas').setAttribute('aria-label', config.WORLD_W + ' × ' + config.WORLD_H + ' 战术地图');
      preview = initArenaPreview();
    }
  }
}

function boot() {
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
  const feature = document.querySelector('.feature');
  const slides = [...document.querySelectorAll('.slide')];
  const cards = [...document.querySelectorAll('.works article')];
  const views = [...document.querySelectorAll('.views button')];
  const steps = document.querySelector('.steps');
  const nav = [...document.querySelectorAll('nav a')];
  let visible = [];
  let current = 0;

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ favorites: [...library.favorites], list: library.list }));
    } catch { /* Keep the current selection in memory in private mode. */ }
  }

  function showSlide(index) {
    if (!visible.length) return;
    current = (index + visible.length) % visible.length;
    slides.forEach(slide => { slide.hidden = slide !== visible[current]; });
    [...steps.children].forEach((btn, i) => btn.setAttribute('aria-pressed', String(i === current)));
  }

  function filter() {
    const category = nav.find(link => link.hash === location.hash)?.hash.slice(1) || 'all';
    nav.forEach(link => {
      if (link.hash === '#' + category) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    for (const card of cards) {
      const saved = library.favorites.has(card.dataset.id);
      card.hidden = category === 'saved' ? !saved : category !== 'all' && category !== card.dataset.type;
      card.querySelector('.save').setAttribute('aria-pressed', String(saved));
    }
    visible = slides.filter(slide => cards.some(card => !card.hidden && card.dataset.id === slide.dataset.id));
    document.getElementById('heading').textContent = categories[category];
    document.getElementById('count').textContent = String(visible.length).padStart(2, '0');
    feature.hidden = !visible.length;
    document.querySelector('.empty').hidden = visible.length > 0;
    steps.hidden = document.querySelector('.pager').hidden = visible.length < 2;
    steps.replaceChildren(...visible.map((slide, i) => {
      const button = document.createElement('button');
      button.setAttribute('aria-label', '查看' + (slide.querySelector('h1 img')?.alt || slide.querySelector('h1').textContent));
      button.onclick = () => showSlide(i);
      return button;
    }));
    showSlide(0);
  }

  function setLayout(list) {
    library.list = list;
    document.querySelector('.works').classList.toggle('list', list);
    views.forEach((button, i) => button.setAttribute('aria-pressed', String(list === (i === 1))));
  }

  document.querySelector('.prev').onclick = () => showSlide(current - 1);
  document.querySelector('.next').onclick = () => showSlide(current + 1);
  feature.onkeydown = event => {
    if (event.key === 'ArrowRight') showSlide(current + 1);
    if (event.key === 'ArrowLeft') showSlide(current - 1);
  };
  for (const button of document.querySelectorAll('[data-detail]')) {
    button.onclick = () => showDetails(button.dataset.detail);
  }
  views.forEach((button, i) => {
    button.onclick = () => { setLayout(i === 1); save(); };
  });
  for (const card of cards) {
    const { id } = card.dataset;
    const button = card.querySelector('.save');
    button.onclick = () => {
      if (!library.favorites.delete(id)) library.favorites.add(id);
      save();
      if (location.hash === '#saved') filter();
      else button.setAttribute('aria-pressed', String(library.favorites.has(id)));
    };
  }
  setLayout(library.list);
  window.addEventListener('hashchange', filter);
  window.addEventListener('pageshow', syncProgress);
  window.addEventListener('storage', syncProgress);
  filter();
}

if (typeof document !== 'undefined') boot();
