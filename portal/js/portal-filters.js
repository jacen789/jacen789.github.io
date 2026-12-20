import { CATALOG, categoryCounts } from './portal-categories.js?v=4';
import { el } from '../../shared/app-kit.js';
import { runViewTransition } from '../../shared/view-transition.js';

function addReservations(group, type, missing) {
  if (!missing.length) return;
  const slots = el('ul', { class: 'reserve-grid' },
    missing.map(([label, example]) => el('li', { class: 'reserve-slot' }, el('strong', { text: label }), el('span', { text: example }))));
  const panel = el('div', { class: 'reservations', id: type + '-reservations', hidden: true },
    el('p', { text: '以下类型尚无作品，示例仅供选题参考。' }), slots);
  const toggle = el('button', {
    class: 'reserve-toggle',
    type: 'button',
    'aria-controls': panel.id,
    'aria-expanded': 'false',
  }, '待开发', el('span', { text: String(missing.length) }));
  const setOpen = (open) => {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => setOpen(panel.hidden));
  const header = group.querySelector('.group-head');
  header.append(toggle);
  header.after(panel);
  return () => setOpen(false);
}

function setupGroup(group, favorites) {
  const type = group.dataset.type;
  const { categories, works } = CATALOG[type];
  const cards = [...group.querySelectorAll('.card')];
  const counts = categoryCounts(type, cards.map((card) => card.id));
  const filters = el('div', {
    class: 'category-filters',
    role: 'group',
    'aria-label': type === 'games' ? '按玩法筛选游戏' : '按用途筛选工具',
  });

  const addFilter = (key, name, count) => {
    filters.append(el('a', {
      class: 'category-filter',
      href: '#' + type + (key ? '/' + key : ''),
      dataset: { category: key },
    }, name, el('span', { text: String(count) })));
  };

  addFilter('', '全部', cards.length);
  const missing = [];
  for (const [key, count] of counts) {
    if (count) addFilter(key, categories[key][0], count);
    else missing.push(categories[key]);
  }

  for (const card of cards) {
    if (card.id) card.style.viewTransitionName = 'card-' + card.id;
    const tags = el('div', { class: 'work-tags' },
      (works[card.id] || []).map((key) => el('a', {
        class: 'work-tag',
        href: '#' + type + '/' + key,
        'aria-label': '筛选' + categories[key][0],
        text: categories[key][0],
      })));
    card.querySelector('.card-head').append(tags);
  }
  group.querySelector('.works').before(filters);
  const closeReservations = addReservations(group, type, missing);

  return function render(section, requested) {
    closeReservations?.();
    const saved = section === 'saved';
    const selected = counts.get(requested) ? requested : '';
    let shown = 0;
    for (const card of cards) {
      const favorite = favorites.has(card.dataset.id);
      card.querySelector('.save')?.setAttribute('aria-pressed', String(favorite));
      card.hidden = saved ? !favorite : (section !== 'all' && section !== type) ||
        Boolean(selected && !works[card.id]?.includes(selected));
      if (!card.hidden) shown++;
    }
    group.hidden = shown === 0;
    group.querySelector('.group-count').textContent = String(shown).padStart(2, '0');
    group.classList.toggle('favorites', saved);
    for (const link of filters.children) {
      if (link.dataset.category === selected) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
    return shown;
  };
}

export function bindCategories(favorites) {
  const groups = [...document.querySelectorAll('section.group')].map(group => setupGroup(group, favorites));
  const titles = { all: '全部作品', games: '独立游戏', tools: '离线工具', saved: '我的收藏' };
  const note = document.querySelector('.intro-note');
  const notes = { all: note.textContent, games: '选择玩法，看看每局需要做哪些决定。', tools: '选一项任务，文件和输入都在本机处理。' };
  const nav = document.querySelectorAll('.top-bar nav a');

  function applyFilter() {
    const [route, key] = location.hash.slice(1).split('/');
    const section = [...nav].some(link => link.hash === '#' + route) ? route : 'all';
    const tag = section === 'games' || section === 'tools' ? key : '';
    for (const link of nav) {
      if (link.hash === '#' + section) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    let total = 0;
    for (const render of groups) total += render(section, tag);
    const active = tag && document.querySelector('.group:not([hidden]) .category-filter[aria-current][data-category]:not([data-category=""])');
    const category = active && CATALOG[section].categories[active.dataset.category];
    document.getElementById('heading').textContent = category ? category[0] : titles[section];
    document.querySelector('.intro-bar').dataset.section = section;
    note.textContent = category ? category[1] : notes[section] || '';
    document.getElementById('count').textContent = String(total).padStart(2, '0');
    document.querySelector('.empty').hidden = total > 0;
    note.hidden = section === 'saved';
  }

  function filter(animated = false) {
    if (animated) runViewTransition(applyFilter);
    else applyFilter();
  }

  window.addEventListener('hashchange', () => {
    filter(true);
    if (/^#(games|tools|all|saved)(\/|$)/.test(location.hash)) window.scrollTo(0, 0);
  });
  applyFilter();
  return filter;
}
