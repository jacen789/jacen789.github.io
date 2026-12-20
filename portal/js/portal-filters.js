import { CATALOG, categoryCounts } from './portal-categories.js?v=3';
import { runViewTransition } from '../../shared/view-transition.js';

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

function addReservations(group, type, missing) {
  if (!missing.length) return;
  const panel = element('div', 'reservations');
  panel.id = type + '-reservations';
  panel.hidden = true;
  panel.append(element('p', '', '以下类型尚无作品，示例仅供选题参考。'));
  const slots = element('ul', 'reserve-grid');
  for (const [label, example] of missing) {
    const slot = element('li', 'reserve-slot');
    slot.append(element('strong', '', label), element('span', '', example));
    slots.append(slot);
  }
  panel.append(slots);
  const toggle = element('button', 'reserve-toggle', '待开发');
  toggle.type = 'button';
  toggle.append(element('span', '', String(missing.length)));
  toggle.setAttribute('aria-controls', panel.id);
  toggle.setAttribute('aria-expanded', 'false');
  function setOpen(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }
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
  const counts = categoryCounts(type, cards.map(card => card.id));
  const filters = element('div', 'category-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', type === 'games' ? '按玩法筛选游戏' : '按用途筛选工具');

  function addFilter(key, name, count) {
    const link = element('a', 'category-filter', name);
    link.href = '#' + type + (key ? '/' + key : '');
    link.dataset.category = key;
    link.append(element('span', '', String(count)));
    filters.append(link);
  }

  addFilter('', '全部', cards.length);
  const missing = [];
  for (const [key, count] of counts) {
    if (count) addFilter(key, categories[key][0], count);
    else missing.push(categories[key]);
  }

  for (const card of cards) {
    if (card.id) card.style.viewTransitionName = 'card-' + card.id;
    const tags = element('div', 'work-tags');
    for (const key of works[card.id] || []) {
      const label = categories[key][0];
      const tag = element('a', 'work-tag', label);
      tag.href = '#' + type + '/' + key;
      tag.setAttribute('aria-label', '筛选' + label);
      tags.append(tag);
    }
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
