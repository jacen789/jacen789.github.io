import { runViewTransition } from '../../shared/view-transition.js';

const VIEW_TITLES = {
  all: '全部作品',
  games: '独立游戏',
  tools: '离线工具',
  saved: '我的收藏',
};

const VIEW_NOTES = {
  games: '精选独立网页游戏，打开浏览器即刻开局。',
  tools: '纯本地离线实用工坊，文件与数据全程不上传。',
};

export function bindViews(favorites) {
  const groups = [...document.querySelectorAll('section.group')];
  for (const group of groups) {
    for (const card of group.querySelectorAll('.card')) {
      if (card.id) card.style.viewTransitionName = 'card-' + card.id;
    }
  }

  const nav = [...document.querySelectorAll('.top-bar nav a')];
  const note = document.querySelector('.intro-note');
  const defaultNote = note?.textContent || '';
  const heading = document.getElementById('heading');
  const introBar = document.querySelector('.intro-bar');
  const countEl = document.getElementById('count');
  const emptyEl = document.querySelector('.empty');

  function applyView() {
    const route = location.hash.slice(1).split('/')[0];
    const section = nav.some((link) => link.hash === '#' + route) ? route : 'all';
    const saved = section === 'saved';

    for (const link of nav) {
      if (link.hash === '#' + section) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }

    let total = 0;
    for (const group of groups) {
      const type = group.dataset.type;
      const cards = [...group.querySelectorAll('.card')];
      let shown = 0;
      for (const card of cards) {
        const favorite = favorites.has(card.dataset.id);
        card.querySelector('.save')?.setAttribute('aria-pressed', String(favorite));
        card.hidden = saved ? !favorite : (section !== 'all' && section !== type);
        if (!card.hidden) shown++;
      }
      group.hidden = shown === 0;
      group.querySelector('.group-count').textContent = String(shown).padStart(2, '0');
      group.classList.toggle('favorites', saved);
      total += shown;
    }

    if (heading) heading.textContent = VIEW_TITLES[section];
    if (introBar) introBar.dataset.section = section;
    if (note) {
      note.textContent = section === 'all' ? defaultNote : (VIEW_NOTES[section] || '');
      note.hidden = saved;
    }
    if (countEl) countEl.textContent = String(total).padStart(2, '0');
    if (emptyEl) emptyEl.hidden = total > 0;
  }

  function render(animated = false) {
    if (animated) runViewTransition(applyView);
    else applyView();
  }

  window.addEventListener('hashchange', () => {
    render(true);
    if (/^#(games|tools|all|saved)(\/|$)/.test(location.hash)) window.scrollTo(0, 0);
  });
  applyView();
  return render;
}
