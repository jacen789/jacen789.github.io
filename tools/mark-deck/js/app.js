/**
 * MARK DECK · Slim Offline Markdown & Slide Deck Studio Controller.
 */

import {
  bindGlobalDropAndPaste, bindTablist, compressToUrlToken, consumeLaunchFiles, copyText,
  createToast, decompressFromUrlToken, downloadText, el, handoffReceive, handoffSend, isImeEvent,
  registerServiceWorker, shareContent,
} from '../../../shared/app-kit.js';
import { readJson, writeJson } from '../../../shared/game-storage.js';
import { runViewTransition } from '../../../shared/view-transition.js';
import {
  MAX_SHARE_RAW_LEN, MAX_SHARE_TOKEN_LEN, STORAGE_KEY, buildStandaloneHtml, computeDocStats,
  createInitialNotebook, extractOutline, renderSafeMarkdownInto, splitSlides,
} from './engine.js';

function loadNotebook() {
  const parsed = readJson(STORAGE_KEY, null, { silent: true });
  return Array.isArray(parsed?.docs) && parsed.docs.length > 0 ? parsed : createInitialNotebook();
}

function saveNotebook(nb) {
  writeJson(STORAGE_KEY, nb, { silent: true });
}

function boot() {
  const $ = (id) => document.getElementById(id);
  const workspace = $('workspace');
  const docSelect = $('doc-select');
  const docTitleInput = $('doc-title-input');
  const editor = $('md-editor');
  const preview = $('md-preview');
  const outlineList = $('outline-list');
  const deckPane = $('deck-pane');
  const slideContent = $('slide-content');
  const slideCounter = $('slide-counter');
  const fileImport = $('file-import');
  const deleteBtn = $('btn-delete-doc');
  const showToast = createToast('#toast', 2200);

  let notebook = loadNotebook();
  let mode = 'split';
  let slideIdx = 0;
  let deleteArmed = false;
  let deleteArmTimer = 0;

  const activeDoc = () => notebook.docs.find((d) => d.id === notebook.activeId) || notebook.docs[0];
  const safeFile = () => (activeDoc().title || 'mark-deck').replace(/[\\/:*?"<>|]/g, '-');

  function disarmDelete() {
    deleteArmed = false;
    clearTimeout(deleteArmTimer);
    deleteArmTimer = 0;
    if (deleteBtn) {
      deleteBtn.textContent = '删除当前';
      delete deleteBtn.dataset.armed;
    }
  }

  function renderDocSelector() {
    docSelect.replaceChildren(...notebook.docs.map((doc) => el('option', {
      value: doc.id,
      text: doc.title || '未命名文档',
      selected: doc.id === notebook.activeId,
    })));
    if (deleteBtn) deleteBtn.disabled = notebook.docs.length <= 1;
    if (notebook.docs.length <= 1) disarmDelete();
  }

  function renderOutline(md) {
    const items = extractOutline(md);
    if (!items.length) {
      outlineList.replaceChildren(el('p', { class: 'outline-item', text: '使用 # / ## 标题自动生成大纲' }));
      return;
    }
    outlineList.replaceChildren(...items.map((item) => el('button', {
      type: 'button',
      class: `outline-item level-${item.level}`,
      text: item.text,
      onClick: () => {
        const offset = editor.value.split('\n').slice(0, item.line - 1).join('\n').length;
        editor.focus();
        editor.setSelectionRange(offset, offset);
      },
    })));
  }

  function syncSlideControls(total) {
    slideIdx = Math.max(0, Math.min(total - 1, slideIdx));
    slideCounter.textContent = `${slideIdx + 1} / ${total}`;
    $('btn-prev-slide').disabled = slideIdx <= 0;
    $('btn-next-slide').disabled = slideIdx >= total - 1;
  }

  function renderSlide() {
    const slides = splitSlides(editor.value);
    syncSlideControls(slides.length);
    renderSafeMarkdownInto(slideContent, slides[slideIdx]);
  }

  function syncPreviewAndStats() {
    const md = editor.value;
    const stats = computeDocStats(md);
    $('doc-telemetry').textContent = `${stats.words} 字 · ${stats.lines} 行 · ${stats.slides} 页幻灯片 · 约 ${stats.readMin} 分钟阅读`;
    renderSafeMarkdownInto(preview, md);
    renderOutline(md);
    if (mode === 'deck') renderSlide();
    else syncSlideControls(stats.slides);
  }

  function loadActiveDoc() {
    disarmDelete();
    const doc = activeDoc();
    notebook.activeId = doc.id;
    docTitleInput.value = doc.title;
    editor.value = doc.content;
    slideIdx = 0;
    renderDocSelector();
    syncPreviewAndStats();
  }

  function addIncomingDoc(title, content, prefix = 'import', dedupe = false) {
    const cleanTitle = title || '导入文档';
    if (dedupe) {
      const existing = notebook.docs.find((d) => d.title === cleanTitle && d.content === content);
      if (existing) {
        notebook.activeId = existing.id;
        saveNotebook(notebook);
        loadActiveDoc();
        return false;
      }
    }
    const id = `${prefix}-${Date.now()}`;
    notebook.docs.unshift({ id, title: cleanTitle, content, updatedAt: Date.now() });
    notebook.activeId = id;
    saveNotebook(notebook);
    loadActiveDoc();
    return true;
  }

  async function importMarkdownFile(file) {
    if (!file) return;
    addIncomingDoc(file.name.replace(/\.(md|markdown|txt)$/i, '') || '导入文档', await file.text());
    showToast(`已导入 ${file.name}`);
  }

  function commitEdit() {
    disarmDelete();
    const doc = activeDoc();
    doc.content = editor.value;
    doc.updatedAt = Date.now();
    saveNotebook(notebook);
    syncPreviewAndStats();
  }

  editor.addEventListener('input', commitEdit);
  docTitleInput.addEventListener('input', () => {
    disarmDelete();
    const doc = activeDoc();
    doc.title = docTitleInput.value.trim() || '未命名文档';
    doc.updatedAt = Date.now();
    saveNotebook(notebook);
    renderDocSelector();
  });
  docSelect.addEventListener('change', () => { notebook.activeId = docSelect.value; saveNotebook(notebook); loadActiveDoc(); });

  $('btn-new-doc').addEventListener('click', () => {
    addIncomingDoc(
      `新星笺 ${notebook.docs.length + 1}`,
      '# 新星笺\n\n在这里记录想法，用 `---` 分隔即可切为幻灯片。\n\n---\n\n## 第二页\n\n- 要点一\n- 要点二\n',
      'doc',
    );
    showToast('已创建本地新文档');
  });

  deleteBtn?.addEventListener('click', () => {
    if (notebook.docs.length <= 1) return;
    if (!deleteArmed) {
      deleteArmed = true;
      deleteBtn.textContent = '确认删除？';
      deleteBtn.dataset.armed = 'true';
      clearTimeout(deleteArmTimer);
      deleteArmTimer = setTimeout(disarmDelete, 4000);
      showToast('再次点击「确认删除」以移除当前文档（4 秒后取消）');
      return;
    }
    disarmDelete();
    notebook.docs = notebook.docs.filter((d) => d.id !== notebook.activeId);
    notebook.activeId = notebook.docs[0].id;
    saveNotebook(notebook);
    loadActiveDoc();
    showToast('已删除当前文档');
  });

  for (const btn of document.querySelectorAll('.fmt-btn[data-insert], .fmt-btn[data-wrap]')) {
    btn.addEventListener('click', () => {
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      const wrap = btn.dataset.wrap || '';
      const text = wrap ? `${wrap}${editor.value.slice(start, end) || '重点内容'}${wrap}` : (btn.dataset.insert || '');
      editor.setRangeText(text, start, end, 'end');
      editor.focus();
      commitEdit();
    });
  }

  $('btn-import-md')?.addEventListener('click', () => fileImport.click());
  fileImport.addEventListener('change', async () => {
    const file = fileImport.files?.[0];
    fileImport.value = '';
    await importMarkdownFile(file);
  });

  const syncScreenTarget = () => {
    window.screenMode?.setTarget(
      mode === 'deck'
        ? { element: deckPane, enterLabel: '全屏放映', exitLabel: '退出放映' }
        : null
    );
  };

  const activateTab = bindTablist(document.querySelectorAll('.mode-tab'), (tab) => {
    mode = tab.dataset.mode;
    if (mode === 'deck') renderSlide();
    runViewTransition(() => {
      workspace.dataset.mode = mode;
      deckPane.hidden = mode !== 'deck';
    });
    syncScreenTarget();
  });

  $('btn-prev-slide').addEventListener('click', () => { slideIdx -= 1; renderSlide(); });
  $('btn-next-slide').addEventListener('click', () => { slideIdx += 1; renderSlide(); });
  syncScreenTarget();
  window.addEventListener('keydown', (e) => {
    if (mode !== 'deck' || isImeEvent(e)) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (e.key === 'Escape' && !document.fullscreenElement) { activateTab($('tab-split')); return; }
    if (e.key === ' ' && e.target?.closest?.('button,a')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
      e.preventDefault();
      slideIdx += 1;
      renderSlide();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
      e.preventDefault();
      slideIdx -= 1;
      renderSlide();
    }
  });

  $('btn-share-link')?.addEventListener('click', async () => {
    const doc = activeDoc();
    if (editor.value.length > MAX_SHARE_RAW_LEN) {
      showToast('文档内容过长，超出离线链接上限，请改为导出 .md / HTML');
      return;
    }
    const token = await compressToUrlToken({ title: doc.title, content: editor.value, mode });
    if (token.length > MAX_SHARE_TOKEN_LEN) {
      showToast('压缩后链接超出浏览器长度限制，请改为导出 .md / HTML');
      return;
    }
    const shareUrl = new URL(window.location.href);
    shareUrl.search = '';
    shareUrl.hash = `share=${token}`;
    const res = await shareContent({ title: doc.title || '星笺文档', text: `${doc.title || 'Markdown 文档'}（打开即阅）`, url: shareUrl.href });
    if (res === 'shared') showToast('已调起系统分享');
    else if (res === 'copied') showToast('已复制离线文档链接（零后端可直达）');
  });

  $('btn-send-qr')?.addEventListener('click', async () => {
    const doc = activeDoc();
    const token = await compressToUrlToken({ title: doc.title, content: editor.value, mode });
    const shareUrl = new URL(window.location.href);
    shareUrl.search = '';
    shareUrl.hash = `share=${token}`;
    const payload = shareUrl.href.length <= 1600
      ? shareUrl.href
      : `${doc.title || '星笺文档'}\n\n${editor.value.slice(0, 600)}`;
    if (handoffSend('qr-studio', { text: payload })) {
      window.location.href = '../qr-studio/';
    } else {
      showToast('当前环境禁止会话传递');
    }
  });

  $('btn-copy-md').addEventListener('click', async () => showToast(await copyText(editor.value) ? '已复制 Markdown 到剪贴板' : '复制失败'));
  $('btn-export-md').addEventListener('click', () => { downloadText(editor.value, `${safeFile()}.md`, 'text/markdown;charset=utf-8'); showToast(`已导出 ${safeFile()}.md`); });
  $('btn-export-html').addEventListener('click', () => { downloadText(buildStandaloneHtml(activeDoc().title, editor.value), `${safeFile()}.html`, 'text/html;charset=utf-8'); showToast(`已导出独立网页 ${safeFile()}.html`); });
  $('btn-print').addEventListener('click', () => window.print());

  bindGlobalDropAndPaste({ onFiles: (files) => importMarkdownFile(files[0]) });
  consumeLaunchFiles((files) => importMarkdownFile(files[0]));

  async function hydrateInitial() {
    const shareMatch = /^#share=(.+)$/.exec(window.location.hash || '');
    if (shareMatch) {
      const clearHash = () => window.history.replaceState(null, '', window.location.pathname + window.location.search);
      if (shareMatch[1].length > MAX_SHARE_TOKEN_LEN) {
        clearHash();
        showToast('分享链接超出安全长度限制');
      } else {
        const jsonText = await decompressFromUrlToken(shareMatch[1]);
        if (jsonText) {
          try {
            const shared = JSON.parse(jsonText);
            if (typeof shared?.content === 'string') {
              const created = addIncomingDoc(shared.title || '分享星笺', shared.content, 'shared', true);
              clearHash();
              if (shared.mode === 'deck') activateTab($('tab-deck'));
              showToast(created ? '已从离线链接恢复星笺文档' : '已切换到同名分享星笺');
              return;
            }
          } catch {
            // Fall through cleanly
          }
        }
      }
    }
    const incoming = handoffReceive('mark-deck');
    if (incoming?.content) {
      addIncomingDoc(incoming.title || '跨工具导入', String(incoming.content), 'handoff');
      if (incoming.mode === 'deck') activateTab($('tab-deck'));
      showToast('已接收跨工具数据页');
      return;
    }
    loadActiveDoc();
  }

  hydrateInitial();
  registerServiceWorker();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
