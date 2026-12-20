/**
 * MARK DECK · Offline Markdown & Slide Deck Studio Controller.
 * Zero .innerHTML assignments, accessible tab navigation, View Transitions, and localStorage persistence.
 */

import {
  copyText,
  createToast,
  downloadText,
  registerServiceWorker,
} from '../../../shared/app-kit.js';
import { runViewTransition } from '../../../shared/view-transition.js';
import {
  STORAGE_KEY,
  buildStandaloneHtml,
  computeDocStats,
  createInitialNotebook,
  extractOutline,
  renderSafeMarkdownInto,
  splitSlides,
} from './engine.js';

function loadNotebook() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialNotebook();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.docs) && parsed.docs.length > 0) return parsed;
  } catch {
    // Fallback to starter templates on storage corruption
  }
  return createInitialNotebook();
}

function saveNotebook(nb) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nb));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function boot() {
  const workspace = document.getElementById('workspace');
  const docSelect = document.getElementById('doc-select');
  const docTitleInput = document.getElementById('doc-title-input');
  const editor = document.getElementById('md-editor');
  const preview = document.getElementById('md-preview');
  const outlineList = document.getElementById('outline-list');
  const telemetry = document.getElementById('doc-telemetry');
  const deckPane = document.getElementById('deck-pane');
  const slideContent = document.getElementById('slide-content');
  const slideCounter = document.getElementById('slide-counter');
  const fileImport = document.getElementById('file-import');
  const modeTabs = [...document.querySelectorAll('.mode-tab')];
  const showToast = createToast('#toast', 2200);

  let notebook = loadNotebook();
  let mode = 'split';
  let slideIdx = 0;

  function activeDoc() {
    return notebook.docs.find((d) => d.id === notebook.activeId) || notebook.docs[0];
  }

  function renderDocSelector() {
    const options = notebook.docs.map((doc) => {
      const opt = document.createElement('option');
      opt.value = doc.id;
      opt.textContent = doc.title || '未命名文档';
      opt.selected = doc.id === notebook.activeId;
      return opt;
    });
    docSelect.replaceChildren(...options);
  }

  function renderOutline(md) {
    const items = extractOutline(md);
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'outline-item';
      empty.textContent = '使用 # / ## 标题自动生成大纲';
      outlineList.replaceChildren(empty);
      return;
    }
    const nodes = items.map((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `outline-item level-${item.level}`;
      btn.textContent = item.text;
      btn.addEventListener('click', () => {
        const lines = editor.value.split('\n');
        const offset = lines.slice(0, item.line - 1).join('\n').length;
        editor.focus();
        editor.setSelectionRange(offset, offset);
      });
      return btn;
    });
    outlineList.replaceChildren(...nodes);
  }

  function renderSlide() {
    const slides = splitSlides(editor.value);
    slideIdx = Math.max(0, Math.min(slides.length - 1, slideIdx));
    renderSafeMarkdownInto(slideContent, slides[slideIdx]);
    slideCounter.textContent = `${slideIdx + 1} / ${slides.length}`;
  }

  function syncPreviewAndStats() {
    const md = editor.value;
    const stats = computeDocStats(md);
    telemetry.textContent = `${stats.words} 字 · ${stats.lines} 行 · ${stats.slides} 页幻灯片 · 约 ${stats.readMin} 分钟阅读`;
    renderSafeMarkdownInto(preview, md);
    renderOutline(md);
    if (mode === 'deck') {
      renderSlide();
    } else {
      slideIdx = Math.max(0, Math.min(stats.slides - 1, slideIdx));
      slideCounter.textContent = `${slideIdx + 1} / ${stats.slides}`;
    }
  }

  function loadActiveDoc() {
    const doc = activeDoc();
    notebook.activeId = doc.id;
    docTitleInput.value = doc.title;
    editor.value = doc.content;
    slideIdx = 0;
    renderDocSelector();
    syncPreviewAndStats();
  }

  function setMode(nextMode) {
    mode = nextMode;
    if (mode === 'deck') renderSlide();
    runViewTransition(() => {
      workspace.dataset.mode = mode;
      deckPane.hidden = mode !== 'deck';
      for (const tab of modeTabs) {
        const active = tab.dataset.mode === mode;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
      }
    });
  }

  function insertSnippet(snippet, wrapToken = '') {
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const selected = editor.value.slice(start, end);
    const inserted = wrapToken
      ? `${wrapToken}${selected || '重点内容'}${wrapToken}`
      : snippet;
    editor.setRangeText(inserted, start, end, 'end');
    editor.focus();
    const doc = activeDoc();
    doc.content = editor.value;
    doc.updatedAt = Date.now();
    saveNotebook(notebook);
    syncPreviewAndStats();
  }

  // Event wiring
  editor.addEventListener('input', () => {
    const doc = activeDoc();
    doc.content = editor.value;
    doc.updatedAt = Date.now();
    saveNotebook(notebook);
    syncPreviewAndStats();
  });

  docTitleInput.addEventListener('input', () => {
    const doc = activeDoc();
    doc.title = docTitleInput.value.trim() || '未命名文档';
    doc.updatedAt = Date.now();
    saveNotebook(notebook);
    renderDocSelector();
  });

  docSelect.addEventListener('change', () => {
    notebook.activeId = docSelect.value;
    saveNotebook(notebook);
    loadActiveDoc();
  });

  document.getElementById('btn-new-doc').addEventListener('click', () => {
    const id = `doc-${Date.now()}`;
    const doc = {
      id,
      title: `新星笺 ${notebook.docs.length + 1}`,
      content: `# 新星笺\n\n在这里记录想法，用 \`---\` 分隔即可切为幻灯片。\n\n---\n\n## 第二页\n\n- 要点一\n- 要点二\n`,
      updatedAt: Date.now(),
    };
    notebook.docs.unshift(doc);
    notebook.activeId = id;
    saveNotebook(notebook);
    loadActiveDoc();
    showToast('已创建本地新文档');
  });

  document.getElementById('btn-delete-doc').addEventListener('click', () => {
    if (notebook.docs.length <= 1) {
      showToast('至少保留 1 份文档');
      return;
    }
    notebook.docs = notebook.docs.filter((d) => d.id !== notebook.activeId);
    notebook.activeId = notebook.docs[0].id;
    saveNotebook(notebook);
    loadActiveDoc();
    showToast('已删除当前文档');
  });

  for (const btn of document.querySelectorAll('.fmt-btn[data-insert], .fmt-btn[data-wrap]')) {
    btn.addEventListener('click', () => {
      insertSnippet(btn.dataset.insert || '', btn.dataset.wrap || '');
    });
  }

  fileImport.addEventListener('change', async () => {
    const file = fileImport.files?.[0];
    fileImport.value = '';
    if (!file) return;
    const text = await file.text();
    const id = `import-${Date.now()}`;
    const title = file.name.replace(/\.(md|markdown|txt)$/i, '') || '导入文档';
    notebook.docs.unshift({ id, title, content: text, updatedAt: Date.now() });
    notebook.activeId = id;
    saveNotebook(notebook);
    loadActiveDoc();
    showToast(`已导入 ${file.name}`);
  });

  // Accessible tablist navigation (selection follows focus)
  for (const tab of modeTabs) {
    tab.addEventListener('click', () => setMode(tab.dataset.mode));
    tab.addEventListener('keydown', (e) => {
      const idx = modeTabs.indexOf(tab);
      let next = -1;
      if (e.key === 'ArrowRight') next = (idx + 1) % modeTabs.length;
      else if (e.key === 'ArrowLeft') next = (idx - 1 + modeTabs.length) % modeTabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = modeTabs.length - 1;
      if (next >= 0) {
        e.preventDefault();
        modeTabs[next].focus();
        setMode(modeTabs[next].dataset.mode);
      }
    });
  }

  document.getElementById('btn-prev-slide').addEventListener('click', () => {
    slideIdx -= 1;
    renderSlide();
  });
  document.getElementById('btn-next-slide').addEventListener('click', () => {
    slideIdx += 1;
    renderSlide();
  });
  document.getElementById('btn-fullscreen').addEventListener('click', () => {
    if (!document.fullscreenElement) {
      deckPane.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  window.addEventListener('keydown', (e) => {
    if (mode !== 'deck') return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
      e.preventDefault();
      slideIdx += 1;
      renderSlide();
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      slideIdx -= 1;
      renderSlide();
    }
  });

  document.getElementById('btn-copy-md').addEventListener('click', async () => {
    const ok = await copyText(editor.value);
    showToast(ok ? '已复制 Markdown 到剪贴板' : '复制失败，请手动选中');
  });

  document.getElementById('btn-export-md').addEventListener('click', () => {
    const doc = activeDoc();
    const safeName = (doc.title || 'mark-deck').replace(/[\\/:*?"<>|]/g, '-');
    downloadText(editor.value, `${safeName}.md`, 'text/markdown;charset=utf-8');
    showToast(`已导出 ${safeName}.md`);
  });

  document.getElementById('btn-export-html').addEventListener('click', () => {
    const doc = activeDoc();
    const safeName = (doc.title || 'mark-deck').replace(/[\\/:*?"<>|]/g, '-');
    const html = buildStandaloneHtml(doc.title, editor.value);
    downloadText(html, `${safeName}.html`, 'text/html;charset=utf-8');
    showToast(`已导出独立网页 ${safeName}.html`);
  });

  document.getElementById('btn-print').addEventListener('click', () => {
    window.print();
  });

  loadActiveDoc();
  registerServiceWorker();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
