import { el, openDialog, closeDialog, isImeEvent } from '../../shared/app-kit.js';

const CATEGORIES = {
  games: '独立游戏 网页游戏',
  tools: '离线工具 本地工具',
};

export function matchWorkQuery(item, rawQuery) {
  const query = String(rawQuery || '').normalize('NFKC').trim().toLowerCase();
  if (!query) return true;
  const haystack = [item.title, item.slug, item.badge, item.desc, item.tags, CATEGORIES[item.type], item.daily && '每日挑战 daily']
    .filter(Boolean).join(' ').normalize('NFKC').toLowerCase();
  return query.split(/\s+/).every(token => haystack.includes(token));
}

export function bindPortalPalette({ works, classics, onToggleLayout }) {
  const dialog = document.getElementById('portal-palette');
  const input = document.getElementById('palette-input');
  const clear = document.getElementById('palette-clear');
  const list = document.getElementById('palette-list');
  const status = document.getElementById('palette-status');
  const dailyHint = document.getElementById('palette-daily-hint');
  const dailyWorks = classics.filter(work => work.daily);
  let active = -1;
  let entries = [];

  const commands = [
    {
      title: '随机每日挑战', badge: '每日', tags: 'daily 手气 游戏',
      desc: '从三款经典模式里随机选一局',
      run: () => dailyWorks[Math.floor(Math.random() * dailyWorks.length)].daily.click(),
    },
    {
      title: '切换网格或列表', badge: '视图', tags: 'view grid list',
      desc: '切换封面网格与紧凑列表',
      run: onToggleLayout,
    },
    {
      title: '备份与恢复战绩', badge: '存档', tags: 'backup export import 导入 JSON',
      desc: '导出游戏记录或补齐缺失的战绩',
      run: () => document.getElementById('backup-open').click(),
    },
    {
      title: '打开本地文件', badge: '工具', tags: '导入 选择 粘贴 拖入 文件 图片 文本',
      desc: '将图片或文本交给对应的离线工具',
      run: () => document.getElementById('import-open').click(),
    },
  ];

  function select(index, scroll = false) {
    list.children[active]?.setAttribute('aria-selected', 'false');
    active = index;
    const option = list.children[active];
    dailyHint.hidden = !entries[active]?.daily;
    if (!option) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    if (scroll) option.scrollIntoView({ block: 'nearest' });
  }

  function execute(item, preferDaily = false) {
    if (!item) return;
    closeDialog(dialog);
    if (item.run) item.run();
    else (preferDaily && item.daily ? item.daily : item.link).click();
  }

  function renderResults() {
    const q = input.value;
    clear.hidden = !q;
    const catalog = q.trim() ? [...works, ...classics] : works;
    entries = [...catalog, ...commands].filter(item => matchWorkQuery(item, q));
    active = -1;
    list.replaceChildren(...entries.map((item, index) => el('li', {
      role: 'option', id: 'option-' + index, class: 'palette-item', 'aria-selected': 'false',
      // Enter/leave can fire while keyboard navigation scrolls a stationary pointer.
      onPointermove: e => {
        if (e.pointerType === 'mouse' && active !== index) select(index);
      },
      onMousedown: e => e.preventDefault(),
      onClick: e => execute(item, e.shiftKey),
    },
      el('span', {}, el('strong', { text: item.title }), el('small', { text: item.desc })),
      el('span', { class: 'palette-item-badge', text: item.run || classics.includes(item) ? item.badge : item.type === 'games' ? '游戏' : '工具' }),
    )));
    list.hidden = !entries.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
    list.scrollTop = 0;
    select(entries.length ? 0 : -1);
    status.textContent = entries.length
      ? `${entries.length} 项结果`
      : '没有找到匹配项。试试“照片”“鹊桥”或“备份”。';
  }

  // A phone keyboard can shrink the visual viewport without changing CSS viewport units.
  const viewport = window.visualViewport;
  function fitVisibleArea() {
    if (!viewport || !dialog.open) return;
    const zoomed = viewport.scale > 1.01;
    const height = zoomed ? window.innerHeight : Math.floor(viewport.height);
    dialog.style.setProperty('--visible-height', height + 'px');
    dialog.style.setProperty('--visible-top', (zoomed ? 0 : viewport.offsetTop) + 'px');
    dialog.classList.toggle('is-short', height < 300);
  }

  function openPalette() {
    input.value = '';
    renderResults();
    openDialog(dialog);
    fitVisibleArea();
    viewport?.addEventListener('resize', fitVisibleArea);
    viewport?.addEventListener('scroll', fitVisibleArea);
    input.focus();
  }
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    viewport?.removeEventListener('resize', fitVisibleArea);
    viewport?.removeEventListener('scroll', fitVisibleArea);
  });

  document.getElementById('palette-open').addEventListener('click', openPalette);
  clear.addEventListener('click', () => {
    input.value = '';
    renderResults();
    input.focus();
  });
  input.addEventListener('input', renderResults);
  input.addEventListener('keydown', e => {
    if (isImeEvent(e) || !entries.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const offset = e.key === 'ArrowDown' ? 1 : -1;
      select((active + offset + entries.length) % entries.length, true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(entries[active], e.shiftKey);
    }
  });
  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.repeat || e.altKey || isImeEvent(e)) return;
    if (document.querySelector('dialog[open]:not(#portal-palette)')) return;
    const chord = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
    const slash = e.key === '/' && !e.ctrlKey && !e.metaKey &&
      !e.target.closest?.('input, textarea, select, [contenteditable]') && !dialog.open;
    if (chord || slash) {
      e.preventDefault();
      if (dialog.open) closeDialog(dialog);
      else openPalette();
    }
  });
}
