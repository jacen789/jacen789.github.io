import { runViewTransition } from '../../shared/view-transition.js';

const VIEW_TITLES = {
  all: '全部作品',
  games: '独立游戏',
  tools: '离线工具',
  saved: '我的收藏',
};

export function bindViews(works, favorites) {
  const groups = [...document.querySelectorAll('section.group')];
  const nav = [...document.querySelectorAll('.top-bar nav a')];
  const intro = document.querySelector('.intro');
  const heading = document.getElementById('heading');
  const count = document.getElementById('count');
  const savedCount = document.getElementById('saved-count');
  const empty = document.querySelector('.empty');
  const homeTitle = document.title;
  for (const work of works) work.card.style.viewTransitionName = 'card-' + work.slug;

  function applyView() {
    const route = location.hash.slice(1).split('/')[0];
    const section = Object.hasOwn(VIEW_TITLES, route) ? route : 'all';
    const saved = section === 'saved';
    const all = section === 'all';
    const oldSelection = works.filter(w => !w.card.hidden);
    const focusIndex = oldSelection.findIndex(w => w.card.contains(document.activeElement));

    for (const link of nav) {
      if (link.hash === '#' + section) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    intro.hidden = !all;
    heading.hidden = all;
    heading.textContent = VIEW_TITLES[section];
    document.title = all ? homeTitle : VIEW_TITLES[section] + ' · Jacen 的作品集';

    let savedTotal = 0;
    const visible = [];
    for (const { card, id, save, type } of works) {
      const favorite = favorites.has(id);
      if (favorite) savedTotal++;
      save.setAttribute('aria-pressed', String(favorite));
      save.title = favorite ? '取消收藏' : '收藏';
      card.hidden = saved ? !favorite : !all && section !== type;
      if (!card.hidden) visible.push(card);
    }
    for (const group of groups) {
      const shown = visible.filter(card => card.dataset.type === group.dataset.type).length;
      group.hidden = shown === 0;
      group.querySelector('.group-count').textContent = String(shown).padStart(2, '0');
      group.classList.toggle('favorites', saved);
    }
    savedCount.hidden = !savedTotal;
    savedCount.textContent = savedTotal || '';
    if (count.textContent !== String(visible.length)) count.textContent = visible.length;
    empty.hidden = visible.length > 0;

    // Keep keyboard users in the collection when they remove the focused item.
    if (saved && focusIndex >= 0 && oldSelection[focusIndex].card.hidden) {
      const next = visible[Math.min(focusIndex, visible.length - 1)];
      (next || empty).querySelector(next ? '.save' : 'a').focus();
    }
  }

  function render(animated = false) {
    if (animated) runViewTransition(applyView);
    else applyView();
  }

  document.querySelector('.skip').addEventListener('click', event => {
    event.preventDefault();
    const target = document.getElementById('works');
    target.focus({ preventScroll: true });
    target.scrollIntoView();
  });
  window.addEventListener('hashchange', () => {
    render(true);
    if (/^#(games|tools|all|saved)(\/|$)/.test(location.hash)) window.scrollTo(0, 0);
  });
  applyView();
  return render;
}
