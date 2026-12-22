/**
 * Portal Command Palette (⌘K / /) + Global File Drop Router + Random Daily Challenge.
 * Ultra-lean zero-dependency quick launcher built purely on native <dialog> and shared/app-kit.js.
 */

import {
  el, openDialog, closeDialog, handoffSend, bindGlobalDropAndPaste, isImeEvent,
} from '../../shared/app-kit.js';

export function matchWorkQuery(item, rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return true;
  const hay = `${item.title} ${item.slug} ${item.badge} ${item.desc} ${item.tags}`.toLowerCase();
  return q.split(/\s+/).every((tok) => hay.includes(tok));
}

export function routeDroppedFile(name, text) {
  const lower = String(name || '').toLowerCase();
  if (/\.(csv|tsv|json|md|markdown|txt)$/.test(lower)) {
    return { target: 'text-forge', href: './tools/text-forge/', payload: { name, text } };
  }
  return null;
}

export function isDroppableImageFile(name, type = '') {
  if (String(type).toLowerCase().startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(String(name || ''));
}

export function bindPortalPalette({ cards, onToggleLayout }) {
  const dialog = document.getElementById('portal-palette');
  const openBtn = document.getElementById('palette-open');
  const input = document.getElementById('palette-input');
  const list = document.getElementById('palette-list');
  const statusEl = document.getElementById('palette-status');
  if (!dialog || !input || !list) return;

  const works = cards.map((card) => ({
    slug: card.id,
    type: card.dataset.type,
    title: card.querySelector('h3 a')?.textContent?.trim() || card.id,
    href: card.querySelector('h3 a')?.getAttribute('href') || './',
    dailyHref: card.querySelector('a[href*="mode=daily"]')?.getAttribute('href') || null,
    badge: card.querySelector('.card-badge')?.textContent?.trim() || '',
    desc: card.querySelector('.card-desc')?.textContent?.trim() || '',
    tags: [...card.querySelectorAll('.work-tag')].map((t) => t.textContent).join(' '),
  }));

  const dailyWorks = works.filter((w) => w.dailyHref);
  let activeIndex = 0;
  let currentEntries = [];

  const quickActions = [
    {
      kind: 'action',
      title: '今日每日挑战 · 手气直达',
      badge: '每日',
      desc: `从 ${dailyWorks.length} 款每日同局游戏中随机开启一局`,
      tags: 'daily 每日 随机 手气 挑战',
      run: () => {
        if (!dailyWorks.length) return;
        const pick = dailyWorks[Math.floor(Math.random() * dailyWorks.length)];
        location.href = pick.dailyHref;
      },
    },
    {
      kind: 'action',
      title: '切换网格 / 列表视图',
      badge: '视图',
      desc: '在紧凑列表与封面网格间一键切换',
      tags: 'view grid list 视图 列表 网格',
      run: () => { closeDialog(dialog); onToggleLayout?.(); },
    },
    {
      kind: 'action',
      title: '备份与恢复游戏战绩',
      badge: '存档',
      desc: '导出或合并本机全部独立游戏战绩 JSON',
      tags: 'backup export import 备份 恢复 战绩 存档',
      run: () => {
        closeDialog(dialog);
        document.getElementById('game-backup')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      },
    },
  ];

  function renderResults() {
    const q = input.value;
    const matchedWorks = works.filter((w) => matchWorkQuery(w, q)).slice(0, 12);
    const matchedActions = quickActions.filter((a) => matchWorkQuery(a, q));
    currentEntries = [...(q.trim() ? matchedWorks : matchedActions), ...(q.trim() ? matchedActions : matchedWorks.slice(0, 8))];
    activeIndex = Math.min(activeIndex, Math.max(0, currentEntries.length - 1));
    if (statusEl) statusEl.textContent = `${currentEntries.length} 项匹配 · ↑↓ 选择 · Enter 直达`;

    if (!currentEntries.length) {
      list.replaceChildren(el('li', { class: 'palette-empty', text: '未找到匹配的作品或快捷命令' }));
      return;
    }

    list.replaceChildren(
      ...currentEntries.map((item, idx) => el('li', {},
        el('button', {
          type: 'button',
          class: `palette-item${idx === activeIndex ? ' is-active' : ''}`,
          onMouseenter: () => {
            activeIndex = idx;
            for (let i = 0; i < list.children.length; i += 1) {
              list.children[i].firstChild?.classList.toggle('is-active', i === activeIndex);
            }
          },
          onClick: () => execute(item, false),
        },
          el('span', { class: 'palette-item-main' },
            el('strong', { text: item.title }),
            el('small', { text: item.desc }),
          ),
          el('span', { class: 'palette-item-badge', text: item.badge || (item.type === 'games' ? '游戏' : '工具') }),
        ),
      )),
    );
  }

  function execute(item, preferDaily = false) {
    if (!item) return;
    if (item.kind === 'action') {
      item.run();
      return;
    }
    closeDialog(dialog);
    location.href = (preferDaily && item.dailyHref) ? item.dailyHref : item.href;
  }

  function openPalette() {
    input.value = '';
    activeIndex = 0;
    renderResults();
    openDialog(dialog);
    requestAnimationFrame(() => input.focus());
  }

  openBtn?.addEventListener('click', openPalette);
  input.addEventListener('input', () => { activeIndex = 0; renderResults(); });
  input.addEventListener('keydown', (e) => {
    if (isImeEvent(e)) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentEntries.length) {
        activeIndex = (activeIndex + 1) % currentEntries.length;
        renderResults();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentEntries.length) {
        activeIndex = (activeIndex - 1 + currentEntries.length) % currentEntries.length;
        renderResults();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(currentEntries[activeIndex], e.shiftKey);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (isImeEvent(e)) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (dialog.open) closeDialog(dialog);
      else openPalette();
    } else if (e.key === '/' && !dialog.open && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) {
      e.preventDefault();
      openPalette();
    }
  });

  // Zero-friction global file drop & URL paste router on portal
  bindGlobalDropAndPaste({
    onFiles: async (files) => {
      const file = files[0];
      if (!file) return;
      const lower = (file.name || '').toLowerCase();
      if (/\.(csv|tsv|json|md|markdown|txt)$/.test(lower)) {
        const text = await file.text().catch(() => '');
        const route = routeDroppedFile(file.name, text);
        if (route && handoffSend(route.target, route.payload)) {
          location.href = route.href;
        }
      } else if (isDroppableImageFile(file.name, file.type) && file.size <= 2.5 * 1024 * 1024) {
        const dataUrl = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(file);
        });
        if (dataUrl && handoffSend('pixel-lab', { name: file.name || 'image.png', dataUrl })) {
          location.href = './tools/pixel-lab/';
        }
      }
    },
    onText: (text) => {
      const clean = String(text || '').trim();
      if (/^https?:\/\/\S+$/i.test(clean) && handoffSend('qr-studio', { text: clean })) {
        location.href = './tools/qr-studio/';
      }
    },
  });
}
