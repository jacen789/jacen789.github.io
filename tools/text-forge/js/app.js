// TEXT FORGE · Main Interactive Workbench Controller
// 100% offline local processing, Node-safe exports.

import { runViewTransition } from '../../../shared/view-transition.js';
import {
  DIFF_SAMPLES,
  CLEANER_SAMPLE,
  JSON_CSV_SAMPLE,
  computeLineDiff,
  formatUnifiedDiff,
  analyzeTextStats,
  cleanText,
  extractEntities,
  applyBatchReplace,
  formatJson,
  jsonToCsv,
  csvToJson,
  detectDelimiter,
  addUtf8Bom,
  encodeBase64Utf8,
  decodeBase64Utf8,
  encodeUrlSafe,
  decodeUrlSafe,
  escapeHtmlEntities,
  unescapeHtmlEntities,
  parseTimestamp,
  offsetTimestamp,
  formatTimestampInfo,
  computeHashes,
} from './engine.js';
import {
  bindDialogFallbacks,
  bindGlobalDropAndPaste,
  bindTablist,
  consumeLaunchFiles,
  copyText as copyToClipboard,
  createToast,
  downloadText,
  el as makeEl,
  formatBytes,
  handoffReceive,
  isImeEvent,
  registerServiceWorker,
} from '../../../shared/app-kit.js';
export { formatBytes };
import { gameStorage, readJson, writeJson } from '../../../shared/game-storage.js';

export const STORAGE_KEY = 'text_forge_v1';

const VALID_TABS = ['diff', 'cleaner', 'json-csv', 'encode'];
const VALID_DIFF_VIEWS = ['split', 'unified'];
const VALID_CODEC_MODES = ['base64', 'url', 'html'];

export function parseTabFromHash(hash) {
  const m = /^#tab=([a-z-]+)$/i.exec(String(hash || '').trim());
  if (!m) return null;
  const tab = m[1].toLowerCase();
  return VALID_TABS.includes(tab) ? tab : null;
}

export function resolveTextFileTab(fileName) {
  const ext = String(fileName || '').split('.').pop()?.toLowerCase() || '';
  return (ext === 'csv' || ext === 'tsv' || ext === 'json') ? 'json-csv' : 'cleaner';
}

export function createDefaultStorage() {
  return {
    activeTab: 'diff',
    diffView: 'split',
    diffIgnoreWs: false,
    diffIgnoreCase: false,
    csvUtf8Bom: true,
    csvInferTypes: true,
    codecMode: 'base64',
    hashUppercase: false,
    paperMode: true,
  };
}

export function loadStorageState(storage) {
  const defaults = createDefaultStorage();
  const parsed = readJson(STORAGE_KEY, null, { storage });
  if (!parsed || typeof parsed !== 'object') return defaults;
  return {
    activeTab: VALID_TABS.includes(parsed.activeTab) ? parsed.activeTab : defaults.activeTab,
    diffView: VALID_DIFF_VIEWS.includes(parsed.diffView) ? parsed.diffView : defaults.diffView,
    diffIgnoreWs: Boolean(parsed.diffIgnoreWs),
    diffIgnoreCase: Boolean(parsed.diffIgnoreCase),
    csvUtf8Bom: parsed.csvUtf8Bom === undefined ? defaults.csvUtf8Bom : Boolean(parsed.csvUtf8Bom),
    csvInferTypes: parsed.csvInferTypes === undefined ? defaults.csvInferTypes : Boolean(parsed.csvInferTypes),
    codecMode: VALID_CODEC_MODES.includes(parsed.codecMode) ? parsed.codecMode : defaults.codecMode,
    hashUppercase: Boolean(parsed.hashUppercase),
    paperMode: parsed.paperMode === undefined ? defaults.paperMode : Boolean(parsed.paperMode),
  };
}

export function saveStorageState(state, storage) {
  const defaults = createDefaultStorage();
  return writeJson(STORAGE_KEY, {
    activeTab: VALID_TABS.includes(state.activeTab) ? state.activeTab : defaults.activeTab,
    diffView: VALID_DIFF_VIEWS.includes(state.diffView) ? state.diffView : defaults.diffView,
    diffIgnoreWs: Boolean(state.diffIgnoreWs),
    diffIgnoreCase: Boolean(state.diffIgnoreCase),
    csvUtf8Bom: Boolean(state.csvUtf8Bom),
    csvInferTypes: Boolean(state.csvInferTypes),
    codecMode: VALID_CODEC_MODES.includes(state.codecMode) ? state.codecMode : defaults.codecMode,
    hashUppercase: Boolean(state.hashUppercase),
    paperMode: state.paperMode === undefined ? defaults.paperMode : Boolean(state.paperMode),
  }, { storage });
}

export function buildDownloadFilename(prefix, ext) {
  const now = new Date();
  const pad = (v) => String(v).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const safePrefix = String(prefix || 'text-forge').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
  const safeExt = String(ext || 'txt').replace(/[^a-z0-9]+/gi, '').toLowerCase();
  return `${safePrefix}-${stamp}.${safeExt}`;
}

// ==================== Browser Workbench Runtime ====================

function initBrowserWorkbench() {
  const storage = gameStorage({ silent: true });
  const prefs = loadStorageState(storage);
  const showToast = createToast('#toast', 2100, 'hidden');
  // Acknowledgements should never linger over the next task.
  for (const type of ['pointerdown', 'input', 'keydown']) {
    document.addEventListener(type, () => { document.getElementById('toast').hidden = true; }, true);
  }

  async function copyText(text, successLabel = '已复制到剪贴板') {
    const content = String(text ?? '');
    if (!content) {
      showToast('当前没有可复制的内容');
      return false;
    }
    const ok = await copyToClipboard(content);
    showToast(ok ? successLabel : '复制失败，请手动选中复制');
    return ok;
  }

  const downloadFile = (content, filename, mimeType) => downloadText(content, filename, mimeType);
  const persistPrefs = () => saveStorageState(prefs, storage);

  // Workspaces and local actions

  const byId = id => document.getElementById(id);

  // Only application actions need snapshots. Native typing and composition keep
  // their own undo history. Each tool has a private, bounded, in-memory stack.
  function historyFor(button, capture, restore) {
    const undo = [];
    button.onclick = () => {
      if (!undo.length) return;
      restore(undo.pop());
      button.disabled = !undo.length;
    };
    return () => {
      undo.push(capture());
      if (undo.length > 16) undo.shift();
      button.disabled = false;
    };
  }

  const jobs = new Map();
  function cancelJob(type) {
    const job = jobs.get(type);
    if (!job) return;
    clearTimeout(job.timer);
    job.worker?.terminate();
    jobs.delete(type);
  }

  function runJob(type, args, onResult, onFailure) {
    cancelJob(type);
    const job = {};
    jobs.set(type, job);
    const finish = (fn, data) => {
      if (jobs.get(type) !== job) return;
      cancelJob(type);
      fn(data);
    };
    job.timer = setTimeout(() => {
      try {
        job.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        job.worker.onmessage = event => finish(onResult, event.data);
        job.worker.onerror = () => finish(onFailure, '后台处理不可用，请刷新页面后重试。');
        job.timer = setTimeout(() => finish(onFailure, '处理超时，请缩小范围或简化表达式。原文已保留。'),
          type === 'compare' ? 5500 : 1700);
        job.worker.postMessage({ type, args });
      } catch {
        finish(onFailure, '后台处理不可用，请使用新版浏览器。原文已保留。');
      }
    }, 110);
  }
  window.addEventListener('pagehide', event => {
    if (!event.persisted) for (const name of jobs.keys()) cancelJob(name);
  });

  // The only floating settings groups. Closing one returns focus to its trigger.
  let openOptions = null;
  function hideOptions(focus = false) {
    if (!openOptions) return;
    const { trigger, panel } = openOptions;
    trigger.setAttribute('aria-expanded', 'false');
    panel.hidden = true;
    openOptions = null;
    if (focus) trigger.focus({ preventScroll: true });
  }
  for (const anchor of document.querySelectorAll('.options-anchor')) {
    const trigger = anchor.querySelector('button');
    const panel = anchor.querySelector('.options');
    trigger.onclick = () => {
      const wasOpen = !panel.hidden;
      hideOptions();
      if (wasOpen) return;
      panel.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      openOptions = { anchor, trigger, panel };
      // Position relative to the viewport, even inside a scrolling editor.
      const box = trigger.getBoundingClientRect();
      panel.style.left = Math.max(7, Math.min(box.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 7)) + 'px';
      const top = box.bottom + 6;
      panel.style.top = Math.max(6, Math.min(top, innerHeight - panel.offsetHeight - 7)) + 'px';
    };
  }
  for (const type of ['pointerdown', 'focusin']) {
    document.addEventListener(type, event => {
      if (openOptions && !openOptions.anchor.contains(event.target)) hideOptions();
    });
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && openOptions) { event.preventDefault(); hideOptions(true); }
  });
  window.addEventListener('resize', () => {
    hideOptions();
    byId('toast').hidden = true;
  });

  function revealEditor(id) {
    const first = byId('panel-' + id)?.querySelector('.mobile-pages button');
    if (first?.getAttribute('aria-pressed') === 'false') first.click();
    byId('panel-' + id).scrollTop = 0;
  }


  const tabButtons = [...document.querySelectorAll('.forge-tab[role="tab"]')];
  const tabPanels = [...document.querySelectorAll('.forge-panel[role="tabpanel"]')];
  let syncClockTimer = () => {};

  function activateTab(tabId, { moveFocus = false, save = true, syncHash = true } = {}) {
    if (!VALID_TABS.includes(tabId)) return;
    hideOptions();
    const changed = prefs.activeTab !== tabId;
    prefs.activeTab = tabId;

    const applyDom = () => {
      for (const btn of tabButtons) {
        const selected = btn.dataset.tab === tabId;
        btn.setAttribute('aria-selected', String(selected));
        btn.tabIndex = selected ? 0 : -1;
        if (selected) {
          btn.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          if (moveFocus) btn.focus();
        }
      }
      for (const panel of tabPanels) {
        if (panel.dataset.panel === tabId) panel.removeAttribute('hidden');
        else panel.setAttribute('hidden', 'until-found');
      }
      if (changed) byId('panel-' + tabId).scrollTop = 0;
    };

    if (save && changed) runViewTransition(applyDom);
    else applyDom();
    if (syncHash) {
      const targetHash = `#tab=${tabId}`;
      if (window.location.hash !== targetHash) {
        try {
          window.history.replaceState(null, '', targetHash);
        } catch {
          // Ignore restricted history API contexts.
        }
      }
    }
    if (save) persistPrefs();
    syncClockTimer();
  }

  bindTablist(tabButtons, (btn) => activateTab(btn.dataset.tab));

  window.addEventListener('hashchange', () => {
    const targetTab = parseTabFromHash(window.location.hash);
    if (targetTab && targetTab !== prefs.activeTab) {
      activateTab(targetTab, { moveFocus: false, save: true, syncHash: false });
    }
  });

  // The native page finder must be able to reveal inactive tabs synchronously.
  const workbench = document.querySelector('.forge-main');
  for (const event of ['focusin', 'input']) {
    workbench.addEventListener(event, () => workbench.removeAttribute('data-finding'));
  }
  for (const panel of tabPanels) {
    panel.addEventListener('beforematch', () => {
      activateTab(panel.dataset.panel, { save: false });
      persistPrefs();
    });
  }

  // Global Alt+1..4 shortcuts (IME-safe)
  window.addEventListener('keydown', (event) => {
    if (isImeEvent(event) || document.querySelector('dialog[open]')) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      workbench.setAttribute('data-finding', '');
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const num = Number(event.key);
      if (num >= 1 && num <= tabButtons.length) {
        event.preventDefault();
        activateTab(tabButtons[num - 1].dataset.tab, { moveFocus: true });
      }
    }
  });

  // ==================== 2. Panel 1: Text Diff Workbench ====================

  const appShell = document.getElementById('app');
  const paperMode = document.getElementById('paper-mode');
  const syncPaperMode = () => {
    appShell?.classList.toggle('paper-mode', prefs.paperMode);
    document.documentElement.style.colorScheme = prefs.paperMode ? 'light' : 'dark';
    document.querySelector('meta[name=theme-color]').content = prefs.paperMode ? '#f8f7f3' : '#12171e';
    paperMode?.setAttribute('aria-pressed', String(prefs.paperMode));
  };
  syncPaperMode();
  paperMode.onclick = () => {
    prefs.paperMode = !prefs.paperMode;
    syncPaperMode();
    persistPrefs();
  };

  const diffInputA = document.getElementById('diff-input-a');
  const diffInputB = document.getElementById('diff-input-b');
  const diffMetaA = document.getElementById('diff-meta-a');
  const diffMetaB = document.getElementById('diff-meta-b');
  const diffIgnoreWs = document.getElementById('diff-ignore-ws');
  const diffIgnoreCase = document.getElementById('diff-ignore-case');
  const diffOnlyChanges = document.getElementById('diff-only-changes');
  const diffStatAdded = document.getElementById('diff-stat-added');
  const diffStatRemoved = document.getElementById('diff-stat-removed');
  const diffStatUnchanged = document.getElementById('diff-stat-unchanged');
  const diffOutput = document.getElementById('diff-output');
  const diffViewButtons = [...document.querySelectorAll('[data-diff-view]')];

  diffIgnoreWs.checked = prefs.diffIgnoreWs;
  diffIgnoreCase.checked = prefs.diffIgnoreCase;

  function syncDiffViewButtons() {
    for (const btn of diffViewButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.diffView === prefs.diffView));
    }
  }

  function appendHighlightedCode(container, text, segments, highlightClass) {
    if (!segments || segments.length === 0) {
      container.textContent = text === '' ? ' ' : text;
      return;
    }
    const frag = document.createDocumentFragment();
    for (const seg of segments) {
      if (seg.type === 'equal') {
        frag.appendChild(document.createTextNode(seg.text));
      } else {
        const mark = document.createElement('mark');
        mark.className = highlightClass;
        mark.textContent = seg.text;
        frag.appendChild(mark);
      }
    }
    container.appendChild(frag);
  }

  function updateDiffMeta() {
    const aVal = diffInputA.value;
    const bVal = diffInputB.value;
    const aLines = aVal === '' ? 0 : aVal.replace(/\r\n?/g, '\n').split('\n').length;
    const bLines = bVal === '' ? 0 : bVal.replace(/\r\n?/g, '\n').split('\n').length;
    diffMetaA.textContent = `${aLines} 行 · ${Array.from(aVal).length} 字符`;
    diffMetaB.textContent = `${bLines} 行 · ${Array.from(bVal).length} 字符`;
  }

  const jumps = byId('diff-jumps');
  const position = byId('diff-position');
  const diffSource = byId('diff-source');
  const copyPatch = byId('btn-diff-copy-unified');
  const summary = byId('change-summary');
  let patch = '';
  let comparison;
  let displayRows = [];
  let changes = [];
  let selected = -1;
  let visibleStart = 0;
  const pageLength = 360;

  function splitCell(side, cell, changed) {
    if (!cell) return makeEl('div', 'diff-cell is-empty');
    const code = makeEl('div', 'diff-code');
    appendHighlightedCode(code, cell.text, cell.segments, 'diff-mark-' + side);
    return makeEl('div', 'diff-cell ' + (changed ? 'is-' + side : 'is-equal'),
      makeEl('span', 'diff-ln', String(cell.lineNo)),
      makeEl('span', 'diff-sigil', changed ? side === 'delete' ? '−' : '+' : ' '),
      code);
  }

  function drawRows(first = 0) {
    const split = prefs.diffView === 'split';
    const frag = document.createDocumentFragment();
    visibleStart = first;
    const end = Math.min(first + pageLength, displayRows.length);
    if (split) frag.appendChild(makeEl('div', 'diff-split-header',
      makeEl('div', null, '原文 A'), makeEl('div', null, '修订 B')));
    const list = makeEl('div', split ? 'diff-split-table' : 'diff-unified-list');
    function more(offset, label) {
      return makeEl('button', { type: 'button', className: 'more-lines', onClick: () => {
        drawRows(offset);
        diffOutput.focus({ preventScroll: true });
      } }, label);
    }
    if (first) frag.append(more(Math.max(0, first - pageLength), '查看前面的内容'));
    for (let i = first; i < end; i++) {
      const { row, change } = displayRows[i];
      let line;
      if (split) {
        line = makeEl('div', 'diff-pair', splitCell('delete', row.left, change >= 0),
          splitCell('insert', row.right, change >= 0));
      } else {
        const code = makeEl('div', 'diff-code');
        appendHighlightedCode(code, row.text, row.segments, 'diff-mark-' + row.type);
        line = makeEl('div', 'diff-u-row is-' + row.type,
          makeEl('span', 'diff-ln', String(row.lineA ?? '')),
          makeEl('span', 'diff-ln', String(row.lineB ?? '')),
          makeEl('span', 'diff-sigil', row.type === 'insert' ? '+' : row.type === 'delete' ? '−' : ' '),
          code);
      }
      if (change >= 0) {
        line.dataset.change = String(change);
        line.classList.toggle('current-change', change === selected);
      }
      list.appendChild(line);
    }
    frag.append(list);
    if (end < displayRows.length) frag.append(more(end, '继续查看余下 ' + (displayRows.length - end) + ' 行'));
    diffOutput.replaceChildren(frag);
    diffOutput.scrollTop = 0;
  }

  function jumpToChange(step) {
    if (!changes.length) return;
    const start = selected === -1 && step < 0 ? 0 : selected;
    selected = (start + step + changes.length) % changes.length;
    position.textContent = (selected + 1) + ' / ' + changes.length + ' 处';
    const row = changes[selected];
    if (row < visibleStart || row >= visibleStart + pageLength) {
      drawRows(Math.floor(row / pageLength) * pageLength);
    }
    for (const line of diffOutput.querySelectorAll('.current-change')) line.classList.remove('current-change');
    const group = diffOutput.querySelectorAll(`[data-change="${selected}"]`);
    group.forEach(line => line.classList.add('current-change'));
    revealChange();
  }
  function revealChange() {
    const first = diffOutput.querySelector('.current-change');
    if (!first || !diffOutput.clientHeight) return;
    // Scroll only the results pane, keeping the next/previous controls steady.
    const box = diffOutput.getBoundingClientRect();
    diffOutput.scrollTop += first.getBoundingClientRect().top - box.top - Math.min(65, box.height * 0.2);
  }
  // Line wrapping and split/stacked rows change height on rotation.
  new ResizeObserver(revealChange).observe(diffOutput);
  byId('diff-next').onclick = () => jumpToChange(1);
  byId('diff-prev').onclick = () => jumpToChange(-1);

  function showComparison() {
    if (!comparison) return;
    changes = [];
    selected = -1;
    jumps.hidden = true;
    displayRows = [];
    const { stats } = comparison;
    const { added, removed, unchanged } = stats;
    summary.hidden = !added && !removed && !unchanged;
    [added, removed, unchanged].forEach((count, index) => {
      summary.children[index].style.flexGrow = count;
    });
    diffStatAdded.textContent = `+${added} 新增`;
    diffStatRemoved.textContent = `−${removed} 删除`;
    diffStatUnchanged.textContent = `${unchanged} 未变`;
    if (summary.hidden || stats.isIdentical) {
      diffOutput.replaceChildren(makeEl('div', 'diff-empty-banner', summary.hidden
        ? '在原文和修订区粘贴文字，或打开两份文件。'
        : patch ? '按当前规则没有差异。关闭忽略项可查看原始改动。' : '两份文本一致。'));
      return;
    }
    let changed = false;
    const rows = prefs.diffView === 'split' ? comparison.rows : comparison.ops;
    for (const row of rows) {
      const equal = (row.kind ?? row.type) === 'equal';
      if (!equal && !changed) changes.push(displayRows.length);
      changed = !equal;
      if (equal && diffOnlyChanges.checked) continue;
      displayRows.push({ row, change: equal ? -1 : changes.length - 1 });
    }
    jumps.hidden = false;
    position.textContent = '共 ' + changes.length + ' 处';
    drawRows();
  }

  let pendingFrame;
  function renderDiff() {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = null;
    cancelJob('compare');
    updateDiffMeta();
    const left = diffInputA.value;
    const right = diffInputB.value;
    byId('btn-diff-clear-a').disabled = !left;
    byId('btn-diff-clear-b').disabled = !right;
    byId('btn-diff-clear').disabled = !left && !right;
    byId('btn-diff-swap').disabled = left === right;
    const options = { ignoreWhitespace: diffIgnoreWs.checked, ignoreCase: diffIgnoreCase.checked };
    const rulesOn = options.ignoreWhitespace || options.ignoreCase;
    byId('comparison-settings').toggleAttribute('data-active', rulesOn);
    byId('comparison-settings').setAttribute('aria-label', rulesOn ? '比对规则已启用' : '比对规则');
    const receive = payload => {
      comparison = payload.result;
      patch = payload.patch;
      copyPatch.disabled = !patch;
      showComparison();
    };
    if (left.length + right.length < 3000) {
      receive({ result: computeLineDiff(left, right, options), patch: formatUnifiedDiff(left, right) });
      return;
    }
    comparison = null;
    changes = displayRows = [];
    patch = '';
    copyPatch.disabled = jumps.hidden = summary.hidden = true;
    diffStatAdded.textContent = diffStatRemoved.textContent = diffStatUnchanged.textContent = '';
    diffOutput.textContent = '正在本机对比…';
    runJob('compare', [left, right, options], receive, message => { diffOutput.textContent = message; });
  }

  function setPair(left, right, source = '可打开两份文件直接对照') {
    diffInputA.value = left;
    diffInputB.value = right;
    diffSource.textContent = source;
    renderDiff();
  }

  const rememberPair = historyFor(byId('diff-undo'),
    () => [diffInputA.value, diffInputB.value, diffSource.textContent], values => setPair(...values));
  function loadDiffSample(sample) {
    if (diffInputA.value === sample.textA && diffInputB.value === sample.textB) return;
    rememberPair();
    setPair(sample.textA, sample.textB);
  }

  for (const input of [diffInputA, diffInputB]) {
    input.addEventListener('input', event => {
      // Some input methods dispatch one event per inserted line. Never compute
      // intermediate documents, or let an old patch be copied in the meantime.
      if (pendingFrame != null) return;
      cancelJob('compare');
      copyPatch.disabled = true;
      if (!event.isComposing) pendingFrame = requestAnimationFrame(renderDiff);
    });
    input.addEventListener('compositionend', renderDiff);
  }
  for (const [box, pref] of [[diffIgnoreWs, 'diffIgnoreWs'], [diffIgnoreCase, 'diffIgnoreCase']]) {
    box.onchange = () => {
      prefs[pref] = box.checked;
      persistPrefs();
      renderDiff();
    };
  }
  diffOnlyChanges.onchange = showComparison;
  for (const btn of diffViewButtons) {
    btn.onclick = () => {
      prefs.diffView = btn.dataset.diffView;
      syncDiffViewButtons();
      persistPrefs();
      showComparison();
    };
  }
  for (const sample of DIFF_SAMPLES) {
    byId('btn-diff-sample-' + sample.id).onclick = () => loadDiffSample(sample);
  }
  byId('btn-diff-swap').onclick = () => {
    rememberPair();
    setPair(diffInputB.value, diffInputA.value, '已交换原文和修订');
  };
  byId('btn-diff-clear').onclick = () => { rememberPair(); setPair('', ''); diffInputA.focus(); };
  byId('btn-diff-clear-a').onclick = () => { rememberPair(); setPair('', diffInputB.value); diffInputA.focus(); };
  byId('btn-diff-clear-b').onclick = () => { rememberPair(); setPair(diffInputA.value, ''); diffInputB.focus(); };
  copyPatch.onclick = () => copyText(patch, '已复制完整补丁');

  // ==================== 3. Panel 2: Word Count & Cleaner ====================

  const cleanerInput = document.getElementById('cleaner-input');
  const cleanerUndoBtn = document.getElementById('btn-cleaner-undo');
  const cleanerUndoCount = document.getElementById('cleaner-undo-count');
  const cleanerLastOp = document.getElementById('cleaner-last-op');

  const statTotalChars = document.getElementById('stat-total-chars');
  const statNetChars = document.getElementById('stat-net-chars');
  const statCjkChars = document.getElementById('stat-cjk-chars');
  const statEnglishWords = document.getElementById('stat-english-words');
  const statLines = document.getElementById('stat-lines');
  const statParagraphs = document.getElementById('stat-paragraphs');
  const statReadTime = document.getElementById('stat-read-time');
  const statUtf8Bytes = document.getElementById('stat-utf8-bytes');

  const replaceFindInput = document.getElementById('replace-find-input');
  const replaceWithInput = document.getElementById('replace-with-input');
  const replaceUseRegex = document.getElementById('replace-use-regex');
  const replaceCaseSensitive = document.getElementById('replace-case-sensitive');
  const replaceMatchBadge = document.getElementById('replace-match-badge');
  const replaceError = document.getElementById('replace-error');

  const extractCard = document.getElementById('extract-result-card');
  const extractTitle = document.getElementById('extract-result-title');
  const extractCount = document.getElementById('extract-result-count');
  const extractPre = document.getElementById('extract-result-pre');

  const undoStack = [];
  const MAX_UNDO = 30;
  let lastExtractedText = '';

  function syncUndoUI() {
    cleanerUndoBtn.disabled = undoStack.length === 0;
    cleanerUndoCount.textContent = `(${undoStack.length})`;
  }

  function pushUndoSnapshot(prevValue) {
    if (undoStack[undoStack.length - 1] === prevValue) return;
    undoStack.push(prevValue);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    syncUndoUI();
  }

  const replaceRun = byId('btn-replace-run');
  const cleanSource = byId('clean-source');
  let replacement = null;

  function updateReplacePreview() {
    cancelJob('replace');
    replacement = null;
    replaceRun.disabled = true;
    replaceError.hidden = true;
    replaceMatchBadge.textContent = '';
    if (!replaceFindInput.value) return;
    const args = [cleanerInput.value, replaceFindInput.value, replaceWithInput.value, {
      useRegex: replaceUseRegex.checked,
      caseSensitive: replaceCaseSensitive.checked,
    }];
    const failure = message => {
      replaceMatchBadge.textContent = '无法替换';
      replaceError.textContent = message;
      replaceError.hidden = false;
    };
    const preview = result => {
      if (!result.ok) return failure('请检查表达式。' + result.error);
      replacement = result;
      replaceMatchBadge.textContent = `匹配 ${result.matchCount} 处`;
      replaceRun.disabled = !result.matchCount || result.result === cleanerInput.value;
    };
    if (replaceUseRegex.checked || cleanerInput.value.length > 50000) {
      replaceMatchBadge.textContent = '匹配中…';
      runJob('replace', args, preview, failure);
    } else {
      preview(applyBatchReplace(...args));
    }
  }

  function updateCleanerTelemetry() {
    lastExtractedText = '';
    extractCard.hidden = true;
    extractPre.textContent = '';
    const empty = !cleanerInput.value;
    for (const button of document.querySelectorAll('[data-clean-action], [data-extract-kind], #btn-cleaner-copy, #btn-cleaner-clear, #download-text')) {
      button.disabled = empty;
    }
    const stats = analyzeTextStats(cleanerInput.value);
    cleanSource.textContent = stats.totalChars.toLocaleString('zh-CN') + ' 字符 · ' + stats.lines.toLocaleString('zh-CN') + ' 行';
    statTotalChars.textContent = stats.totalChars.toLocaleString('en-US');
    statNetChars.textContent = stats.netChars.toLocaleString('en-US');
    statCjkChars.textContent = stats.cjkChars.toLocaleString('en-US');
    statEnglishWords.textContent = stats.englishWords.toLocaleString('en-US');
    statLines.textContent = stats.lines.toLocaleString('en-US');
    statParagraphs.textContent = stats.paragraphs.toLocaleString('en-US');
    statReadTime.textContent = stats.readTimeText;
    statUtf8Bytes.textContent = formatBytes(stats.utf8Bytes);
    updateReplacePreview();
  }

  const CLEAN_LABELS = {
    'remove-empty-lines': '已去除空行',
    'dedupe-lines': '已按顺序去重',
    'trim-lines': '已去除行首尾空格',
    'sort-asc': '已按 A→Z 排序',
    'sort-desc': '已按 Z→A 排序',
    'sort-length': '已按行长排序',
    'fullwidth-to-halfwidth': '已转半角标点与数字',
    'pangu-spacing': '已添加中英文间隔',
    'to-upper': '已转为全部大写',
    'to-lower': '已转为全部小写',
    'to-title': '已转为首字母大写',
  };

  cleanerInput.addEventListener('input', () => {
    cleanerLastOp.hidden = true;
    updateCleanerTelemetry();
  });
  byId('download-text').onclick = () => downloadFile(cleanerInput.value, buildDownloadFilename('text-forge','txt'), 'text/plain;charset=utf-8');
  const replacePanel = document.querySelector('.replace-card');
  replacePanel.ontoggle = () => {
    if (replacePanel.open) replacePanel.scrollIntoView({ block: 'nearest' });
  };
  replaceFindInput.addEventListener('input', updateReplacePreview);
  replaceWithInput.addEventListener('input', updateReplacePreview);
  replaceUseRegex.addEventListener('change', updateReplacePreview);
  replaceCaseSensitive.addEventListener('change', updateReplacePreview);

  document.querySelectorAll('[data-clean-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.cleanAction;
      const before = cleanerInput.value;
      const after = cleanText(before, action);
      if (after === before) {
        showToast('文本未发生变化');
        return;
      }
      pushUndoSnapshot(before);
      cleanerInput.value = after;
      const label = CLEAN_LABELS[action] || '清洗完成';
      cleanerLastOp.textContent = label;
      cleanerLastOp.hidden = false;
      updateCleanerTelemetry();
      revealEditor('cleaner');
    });
  });

  const EXTRACT_LABELS = {
    urls: '链接',
    emails: '邮箱',
    phones: '手机号',
  };

  document.querySelectorAll('[data-extract-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.extractKind;
      const items = extractEntities(cleanerInput.value, kind);
      extractTitle.textContent = EXTRACT_LABELS[kind] || '提取结果';
      extractCount.textContent = `${items.length} 项`;
      lastExtractedText = items.join('\n');
      extractPre.textContent = items.length > 0 ? lastExtractedText : '（未在当前文本中检测到匹配内容）';
      extractCard.hidden = false;
      byId('btn-extract-copy').disabled = byId('btn-extract-apply').disabled = !items.length;
      extractCard.scrollIntoView({ block: 'nearest' });
    });
  });

  document.getElementById('btn-extract-copy').addEventListener('click', () => {
    copyText(lastExtractedText, '已复制提取结果');
  });

  document.getElementById('btn-extract-apply').addEventListener('click', () => {
    if (!lastExtractedText) {
      showToast('没有可写入的提取内容');
      return;
    }
    pushUndoSnapshot(cleanerInput.value);
    cleanerInput.value = lastExtractedText;
    cleanerLastOp.textContent = '已替换为提取列表';
    cleanerLastOp.hidden = false;
    updateCleanerTelemetry();
    revealEditor('cleaner');
  });

  document.getElementById('btn-extract-close').addEventListener('click', () => {
    extractCard.hidden = true;
  });

  replaceRun.onclick = () => {
    if (!replacement?.matchCount) return;
    pushUndoSnapshot(cleanerInput.value);
    cleanerInput.value = replacement.result;
    cleanerLastOp.textContent = `已替换 ${replacement.matchCount} 处`;
    cleanerLastOp.hidden = false;
    updateCleanerTelemetry();
  };

  cleanerUndoBtn.addEventListener('click', () => {
    if (undoStack.length === 0) return;
    cleanerInput.value = undoStack.pop();
    syncUndoUI();
    cleanerLastOp.textContent = '已撤销一步';
    cleanerLastOp.hidden = false;
    updateCleanerTelemetry();
    revealEditor('cleaner');
  });

  document.getElementById('btn-cleaner-sample').addEventListener('click', () => {
    pushUndoSnapshot(cleanerInput.value);
    cleanerInput.value = CLEANER_SAMPLE;
    cleanerLastOp.hidden = true;
    extractCard.hidden = true;
    updateCleanerTelemetry();
    revealEditor('cleaner');
  });

  document.getElementById('btn-cleaner-copy').addEventListener('click', () => {
    copyText(cleanerInput.value, '已复制清洗后全文');
  });

  document.getElementById('btn-cleaner-clear').addEventListener('click', () => {
    pushUndoSnapshot(cleanerInput.value);
    cleanerInput.value = '';
    revealEditor('cleaner');
    cleanerInput.focus();
    cleanerLastOp.hidden = true;
    extractCard.hidden = true;
    updateCleanerTelemetry();
  });

  // ==================== 4. Panel 3: JSON / CSV Studio ====================

  const jsonInput = document.getElementById('json-input');
  const csvInput = document.getElementById('csv-input');
  const jsonStatusBadge = document.getElementById('json-status-badge');
  const csvStatusBadge = document.getElementById('csv-status-badge');
  const jsonErrorBox = document.getElementById('json-error-box');
  const jsonErrorTitle = document.getElementById('json-error-title');
  const jsonErrorSnippet = document.getElementById('json-error-snippet');
  const csvErrorBox = document.getElementById('csv-error-box');
  const csvErrorTitle = document.getElementById('csv-error-title');
  const csvInferTypes = document.getElementById('csv-infer-types');
  const csvUtf8Bom = document.getElementById('csv-utf8-bom');
  const tableFilterInput = document.getElementById('table-filter-input');
  const tablePreviewMeta = document.getElementById('table-preview-meta');
  const tableRegion = document.getElementById('csv-table-region');
  const tableHead = document.getElementById('csv-table-head');
  const tableBody = document.getElementById('csv-table-body');
  const tableEmptyState = document.getElementById('table-empty-state');

  csvInferTypes.checked = prefs.csvInferTypes;
  csvUtf8Bom.checked = prefs.csvUtf8Bom;

  let currentTableModel = { headers: [], rows: [] };

  function updatePreviewTable(result) {
    currentTableModel = result?.ok
      ? { headers: result.headers, rows: result.rows }
      : { headers: [], rows: [] };
    renderPreviewTable();
  }

  function renderPreviewTable() {
    const { headers, rows } = currentTableModel;
    const filter = tableFilterInput.value.trim().toLowerCase();
    const visibleRows = filter
      ? rows.filter((row) => row.some((cell) => String(cell).toLowerCase().includes(filter)))
      : rows;

    if (headers.length === 0) {
      tableHead.replaceChildren();
      tableBody.replaceChildren();
      tableRegion.hidden = true;
      tableEmptyState.hidden = false;
      tablePreviewMeta.textContent = '0 行 × 0 列';
      return;
    }

    tableRegion.hidden = false;
    tableEmptyState.hidden = true;
    tablePreviewMeta.textContent = filter
      ? `匹配 ${visibleRows.length} / ${rows.length} 行 × ${headers.length} 列`
      : `${rows.length} 行 × ${headers.length} 列`;

    tableHead.replaceChildren(makeEl('tr', null, headers.map((col) => makeEl('th', { scope: 'col' }, col))));

    const maxRender = Math.min(visibleRows.length, 500, Math.max(1, Math.floor(6000 / headers.length)));
    const bodyRows = visibleRows.slice(0, maxRender).map((row) =>
      makeEl(
        'tr',
        null,
        headers.map((col, c) => {
          const val = row[c] ?? '';
          return c === 0
            ? makeEl('th', { scope: 'row', title: val }, val)
            : makeEl('td', { dataset: { label: col }, title: val }, val);
        }),
      ),
    );
    if (visibleRows.length > maxRender) {
      bodyRows.push(makeEl('tr', null, makeEl('td', { colspan: headers.length }, `…已预览前 ${maxRender} 行（共 ${visibleRows.length} 行，导出文件将保留全部数据）`)));
    }
    if (!visibleRows.length) {
      bodyRows.push(makeEl('tr', null, makeEl('td', { colspan: headers.length }, '没有匹配行，试试其他关键词。')));
    }
    tableBody.replaceChildren(...bodyRows);
  }

  function setStatusPill(el, text, kind) {
    el.textContent = text;
    el.classList.remove('is-ok', 'is-error');
    if (kind === 'ok') el.classList.add('is-ok');
    if (kind === 'error') el.classList.add('is-error');
  }

  const delimiterMenu = byId('delimiter');
  const tableSource = byId('table-source');
  const tableNote = byId('table-note');
  const toCsv = byId('btn-json-to-csv');
  const toJson = byId('btn-csv-to-json');
  let dataSource = 'json';
  let separator = ',';
  let isConverted = false;
  let jsonError = null;

  function readSeparator() {
    return { comma: ',', tab: '\t', semicolon: ';' }[delimiterMenu.value] ?? detectDelimiter(csvInput.value);
  }

  function checkTable(source, linked = false) {
    dataSource = source;
    isConverted = linked;
    separator = readSeparator();
    const kind = separator === '\t' ? 'TSV' : 'CSV';
    const sourceLabel = source === 'json' ? 'JSON' : kind;
    const otherLabel = source === 'json' ? kind : 'JSON';
    byId('csv-label').textContent = kind;
    toCsv.textContent = 'JSON → ' + kind;
    toJson.textContent = kind + ' → JSON';

    const hasJson = Boolean(jsonInput.value.trim());
    const hasCsv = Boolean(csvInput.value.trim());
    const parsed = hasJson ? formatJson(jsonInput.value) : null;
    jsonError = parsed?.error;
    jsonErrorBox.hidden = !jsonError;
    jsonInput.setAttribute('aria-invalid', String(Boolean(jsonError)));
    jsonErrorTitle.textContent = jsonError
      ? `第 ${jsonError.line} 行，第 ${jsonError.column} 列。${jsonError.hint}` : '';
    jsonErrorTitle.title = jsonError?.message || '';
    jsonErrorSnippet.replaceChildren();
    if (jsonError) {
      const { line, column } = jsonError;
      const row = jsonInput.value.split('\n')[line - 1] || '';
      const columnIndex = Math.min(column - 1, row.length);
      const head = row.slice(0, columnIndex);
      const tail = Array.from(row.slice(columnIndex, columnIndex + 43));
      jsonErrorSnippet.append((head.length > 24 ? '…' : '') + head.slice(-24),
        makeEl('mark', 'error-point', tail.shift() || '↵'), tail.join(''),
        row.length > columnIndex + 43 ? '…' : '');
    }
    const model = parsed?.ok ? jsonToCsv(parsed.parsed, { delimiter: separator }) : null;
    const csv = hasCsv ? csvToJson(csvInput.value, {
      delimiter: separator, inferTypes: csvInferTypes.checked,
    }) : null;
    csvErrorBox.hidden = !csv?.error;
    csvInput.setAttribute('aria-invalid', String(Boolean(csv?.error)));
    csvErrorTitle.textContent = csv?.error || '';
    const pending = hasJson && hasCsv && !linked;
    const staleJson = pending && source === 'csv';
    const staleCsv = pending && !staleJson;
    const status = parsed?.stats;
    const jsonType = status?.type === 'array' ? `${status.count} 项` :
      status?.type === 'object' ? `${status.count} 个键` : '单值';
    setStatusPill(jsonStatusBadge, !hasJson ? '待输入' : jsonError ? '请检查' : staleJson ? '未更新' : jsonType,
      jsonError ? 'error' : hasJson && !staleJson ? 'ok' : 'idle');
    setStatusPill(csvStatusBadge, !hasCsv ? '待输入' : csv.error ? '请检查' : staleCsv ? '未更新' :
      `${csv.rowCount} 行 × ${csv.colCount} 列`, csv?.error ? 'error' : hasCsv && !staleCsv ? 'ok' : 'idle');
    toCsv.disabled = !model?.ok || !model.headers.length;
    toJson.disabled = !csv?.ok;
    byId('data-clear').disabled = !hasJson && !hasCsv;
    byId('btn-copy-json').disabled = byId('btn-download-json').disabled = !parsed?.ok || staleJson;
    byId('btn-copy-csv').disabled = byId('btn-download-csv').disabled = !csv?.ok || staleCsv;
    for (const control of document.querySelectorAll('.format-tools button')) control.disabled = !parsed?.ok;
    tableSource.textContent = pending ? `${otherLabel} 未更新` : '';
    tableNote.textContent = pending ? `${sourceLabel} 已修改。再次转换以更新 ${otherLabel}，原内容可撤销。`
      : source === 'json' && model?.error ? '请用对象或数组生成表格。'
      : separator === '\t' ? '制表符分列 · 第一行为表头' : separator === ';' ? '分号分列 · 第一行为表头' : '逗号分列 · 第一行为表头';
    byId('preview-title').textContent = sourceLabel + ' 预览';
    updatePreviewTable(source === 'json' ? model : csv);
  }

  function setData({ json, csv, mode, source, linked }) {
    jsonInput.value = json;
    csvInput.value = csv;
    delimiterMenu.value = mode || 'auto';
    tableFilterInput.value = '';
    checkTable(source, linked);
  }

  const rememberData = historyFor(byId('data-undo'), () => ({
    json: jsonInput.value, csv: csvInput.value, source: dataSource, linked: isConverted, mode: delimiterMenu.value,
  }), setData);

  function applyJsonFormat(options) {
    const result = formatJson(jsonInput.value, options);
    if (!result.ok || jsonInput.value === result.formatted) return;
    rememberData();
    jsonInput.value = result.formatted;
    checkTable('json', isConverted && !options.sortKeys);
  }

  function loadTableSample() {
    setData({ json: JSON_CSV_SAMPLE, csv: jsonToCsv(JSON_CSV_SAMPLE).csv, source: 'json', linked: true });
  }
  jsonInput.oninput = () => checkTable('json');
  csvInput.oninput = () => checkTable('csv');
  tableFilterInput.oninput = renderPreviewTable;
  delimiterMenu.onchange = () => checkTable(csvInput.value.trim() ? 'csv' : 'json');
  csvInferTypes.onchange = () => {
    prefs.csvInferTypes = csvInferTypes.checked;
    persistPrefs();
    if (dataSource === 'csv') checkTable('csv');
  };
  csvUtf8Bom.onchange = () => {
    prefs.csvUtf8Bom = csvUtf8Bom.checked;
    persistPrefs();
  };
  byId('btn-jc-sample').onclick = () => { rememberData(); loadTableSample(); };
  byId('data-clear').onclick = () => {
    rememberData();
    setData({ json: '', csv: '', source: 'json' });
    jsonInput.focus();
  };
  byId('locate-error').onclick = () => {
    if (!jsonError) return;
    const lines = jsonInput.value.split('\n');
    const line = jsonError.line - 1;
    const pos = lines.slice(0, line).reduce((sum, text) => sum + text.length + 1, 0) + jsonError.column - 1;
    jsonInput.focus();
    jsonInput.setSelectionRange(pos, pos + 1);
    jsonInput.scrollTop = Math.max(0, (line - 1) * parseFloat(getComputedStyle(jsonInput).lineHeight));
  };
  byId('btn-json-format-2').onclick = () => applyJsonFormat({ indent: 2 });
  byId('btn-json-format-4').onclick = () => applyJsonFormat({ indent: 4 });
  byId('btn-json-minify').onclick = () => applyJsonFormat({ minify: true });
  byId('btn-json-sort-keys').onclick = () => applyJsonFormat({ sortKeys: true });
  toCsv.onclick = () => {
    const result = jsonToCsv(jsonInput.value, { delimiter: separator });
    if (!result.ok) return;
    rememberData();
    csvInput.value = result.csv;
    checkTable('json', true);
    csvInput.scrollIntoView({ block: 'nearest' });
    showToast('已生成 ' + result.rowCount + ' 行表格');
  };
  toJson.onclick = () => {
    const result = csvToJson(csvInput.value, { delimiter: separator, inferTypes: csvInferTypes.checked });
    if (!result.ok) return;
    rememberData();
    jsonInput.value = result.json;
    checkTable('csv', true);
    jsonInput.scrollIntoView({ block: 'nearest' });
    showToast('已生成 ' + result.rowCount + ' 条记录');
  };
  byId('btn-copy-json').onclick = () => copyText(jsonInput.value, '已复制 JSON');
  byId('btn-copy-csv').onclick = () => copyText(csvInput.value, '已复制表格');
  byId('btn-download-json').onclick = () => {
    downloadFile(jsonInput.value, buildDownloadFilename('text-forge', 'json'), 'application/json;charset=utf-8');
  };
  byId('btn-download-csv').onclick = () => {
    const text = csvUtf8Bom.checked ? addUtf8Bom(csvInput.value) : csvInput.value;
    const tsv = separator === '\t';
    downloadFile(text, buildDownloadFilename('text-forge', tsv ? 'tsv' : 'csv'),
      tsv ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8');
  };

  const codecPlainInput = document.getElementById('codec-plain-input');
  const codecEncodedInput = document.getElementById('codec-encoded-input');
  const codecError = document.getElementById('codec-error');
  const codecModeButtons = [...document.querySelectorAll('[data-codec-mode]')];

  function syncCodecModeButtons() {
    for (const btn of codecModeButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.codecMode === prefs.codecMode));
    }
  }

  function encodeByMode(text, mode) {
    if (mode === 'url') return encodeUrlSafe(text);
    if (mode === 'html') return escapeHtmlEntities(text);
    return encodeBase64Utf8(text);
  }

  function decodeByMode(text, mode) {
    if (mode === 'url') return decodeUrlSafe(text);
    if (mode === 'html') return unescapeHtmlEntities(text);
    return decodeBase64Utf8(text);
  }

  const plainCopy = byId('btn-codec-copy-plain');
  const encodedCopy = byId('btn-codec-copy-encoded');
  function refreshCodecActions() {
    byId('codec-label').textContent = prefs.codecMode === 'base64' ? 'Base64' : prefs.codecMode.toUpperCase();
    plainCopy.disabled = !codecPlainInput.value;
    encodedCopy.disabled = !codecEncodedInput.value || !codecError.hidden;
    byId('btn-codec-clear').disabled = !codecPlainInput.value && !codecEncodedInput.value;
  }
  function syncFromPlain() {
    codecError.hidden = true;
    try {
      codecEncodedInput.value = encodeByMode(codecPlainInput.value, prefs.codecMode);
    } catch (err) {
      codecEncodedInput.value = '';
      codecError.textContent = '无法编码，请检查原文中的特殊字符。';
      codecError.hidden = false;
    }
    refreshCodecActions();
  }

  function syncFromEncoded() {
    codecError.hidden = true;
    try {
      codecPlainInput.value = decodeByMode(codecEncodedInput.value, prefs.codecMode);
    } catch (err) {
      codecPlainInput.value = '';
      codecError.textContent = '无法还原为 UTF-8 文字，请检查编码格式及输入是否完整。';
      codecError.hidden = false;
    }
    refreshCodecActions();
  }

  const rememberCodec = historyFor(byId('codec-undo'),
    () => [codecPlainInput.value, codecEncodedInput.value, prefs.codecMode, codecError.hidden],
    ([plain, encoded, mode, valid]) => {
      prefs.codecMode = mode;
      persistPrefs();
      syncCodecModeButtons();
      codecPlainInput.value = plain;
      codecEncodedInput.value = encoded;
      if (valid) { codecError.hidden = true; refreshCodecActions(); }
      else syncFromEncoded();
    });
  codecPlainInput.addEventListener('input', syncFromPlain);
  codecEncodedInput.addEventListener('input', syncFromEncoded);

  codecModeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (prefs.codecMode === btn.dataset.codecMode) return;
      rememberCodec();
      prefs.codecMode = btn.dataset.codecMode;
      syncCodecModeButtons();
      persistPrefs();
      if (codecError.hidden) syncFromPlain();
      else syncFromEncoded();
    });
  });

  byId('btn-codec-sample').addEventListener('click', () => {
    rememberCodec();
    codecPlainInput.value =
      prefs.codecMode === 'html'
        ? '<section class="forge" data-note="中文 & 符号">全能文本台 · 100% 本地</section>'
        : prefs.codecMode === 'url'
          ? 'https://jacen789.github.io/tools/text-forge/?q=全能文本台&mode=离线 100%'
          : '全能文本台 Text Forge · 100% 本地离线 UTF-8 安全编解码 🚀';
    syncFromPlain();
  });

  byId('btn-codec-clear').addEventListener('click', () => {
    rememberCodec();
    codecPlainInput.value = '';
    codecEncodedInput.value = '';
    codecError.hidden = true;
    refreshCodecActions();
    codecPlainInput.focus();
  });

  plainCopy.addEventListener('click', () => copyText(codecPlainInput.value, '已复制明文'));
  encodedCopy.addEventListener('click', () => copyText(codecEncodedInput.value, '已复制编码结果'));

  // ---- Timestamp Converter ----
  const clockLiveSec = document.getElementById('clock-live-sec');
  const clockLiveMs = document.getElementById('clock-live-ms');
  const clockLiveLocal = document.getElementById('clock-live-local');
  const clockDot = document.querySelector('.clock-dot');
  const btnTsPause = document.getElementById('btn-ts-pause');
  const tsInput = document.getElementById('ts-input');
  const tsPicker = document.getElementById('ts-datetime-picker');
  const tsDetectedBadge = document.getElementById('ts-detected-badge');
  const tsError = document.getElementById('ts-error');
  const tsOutSec = document.getElementById('ts-out-sec');
  const tsOutMs = document.getElementById('ts-out-ms');
  const tsOutLocal = document.getElementById('ts-out-local');
  const tsOutIso = document.getElementById('ts-out-iso');
  const tsOutExtra = document.getElementById('ts-out-extra');

  let clockPaused = false;
  let clockTimerId = 0;
  let currentTime = null;

  function tickClock() {
    if (clockPaused || document.hidden) return;
    const now = Date.now();
    const info = formatTimestampInfo(now, 'ms', now);
    clockLiveSec.textContent = String(info.seconds);
    clockLiveMs.textContent = String(info.ms);
    clockLiveLocal.textContent = `${info.localDate} ${info.localTime} ${info.weekday} · ${info.tzOffset}`;
  }

  function stopClockTimer() {
    if (clockTimerId) {
      window.clearInterval(clockTimerId);
      clockTimerId = 0;
    }
  }

  syncClockTimer = () => {
    const shouldRun = !clockPaused && !document.hidden && prefs.activeTab === 'encode';
    if (shouldRun) {
      tickClock();
      if (!clockTimerId) clockTimerId = window.setInterval(tickClock, 1000);
    } else {
      stopClockTimer();
    }
  };

  document.addEventListener('visibilitychange', syncClockTimer);
  window.addEventListener('pagehide', stopClockTimer);
  window.addEventListener('pageshow', syncClockTimer);

  const UNIT_LABELS = {
    s: '识别为 秒 (s)',
    ms: '识别为 毫秒 (ms)',
    us: '识别为 微秒 (µs)',
    ns: '识别为 纳秒 (ns)',
    date: '识别为 日期文本',
  };

  function updateTimestampOutput({ syncPicker = true } = {}) {
    const res = parseTimestamp(tsInput.value);
    currentTime = res.ok ? res : null;
    for (const button of document.querySelectorAll('[data-ts-offset], .ts-card [data-copy-target]')) {
      button.disabled = !res.ok;
    }
    tsInput.setAttribute('aria-invalid', String(!res.ok && !!tsInput.value.trim()));
    if (!res.ok) {
      tsError.textContent = res.error;
      tsError.hidden = !tsInput.value.trim();
      tsDetectedBadge.textContent = tsError.hidden ? '待输入' : '请检查日期';
      tsOutSec.textContent = tsOutMs.textContent = tsOutLocal.textContent = tsOutIso.textContent = '—';
      tsOutExtra.textContent = tsPicker.value = '';
      return;
    }
    tsError.hidden = true;
    tsDetectedBadge.textContent = UNIT_LABELS[res.detectedUnit] || '已解析';
    tsOutSec.textContent = String(res.seconds);
    tsOutMs.textContent = String(res.ms);
    tsOutLocal.textContent = `${res.localFormatted} · ${res.weekday}`;
    tsOutIso.textContent = res.isoUtc;
    tsOutExtra.textContent = `${res.nanoseconds} ns · ${res.relative}`;
    if (syncPicker && tsPicker) {
      tsPicker.value = res.localDatetimeInput + '.' + String(new Date(res.ms).getMilliseconds()).padStart(3, '0');
    }
  }

  tsInput.addEventListener('input', () => updateTimestampOutput({ syncPicker: true }));
  tsPicker.addEventListener('change', () => {
    if (!tsPicker.value) return;
    tsInput.value = tsPicker.value.replace('T', ' ');
    updateTimestampOutput({ syncPicker: false });
  });

  document.getElementById('btn-ts-use-now').addEventListener('click', () => {
    tsInput.value = String(Math.floor(Date.now() / 1000));
    updateTimestampOutput({ syncPicker: true });
  });

  document.querySelectorAll('[data-ts-offset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const deltaSec = Number(btn.dataset.tsOffset) || 0;
      const next = offsetTimestamp(currentTime, deltaSec);
      if (next == null) { showToast('超出可用日期范围'); return; }
      tsInput.value = next;
      updateTimestampOutput({ syncPicker: true });
    });
  });

  document.getElementById('btn-ts-today-start').addEventListener('click', () => {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    tsInput.value = String(Math.floor(start.getTime() / 1000));
    updateTimestampOutput({ syncPicker: true });
  });

  btnTsPause.addEventListener('click', () => {
    clockPaused = !clockPaused;
    btnTsPause.setAttribute('aria-pressed', String(clockPaused));
    btnTsPause.textContent = clockPaused ? '继续时钟' : '暂停时钟';
    if (clockDot) clockDot.classList.toggle('is-paused', clockPaused);
    syncClockTimer();
  });

  document.getElementById('btn-copy-now-sec').addEventListener('click', () => {
    copyText(clockLiveSec.textContent, '已复制当前秒级时间戳');
  });
  document.getElementById('btn-copy-now-ms').addEventListener('click', () => {
    copyText(clockLiveMs.textContent, '已复制当前毫秒时间戳');
  });

  // ---- Cryptographic Hashes ----
  const hashInput = document.getElementById('hash-input');
  const hashUppercase = document.getElementById('hash-uppercase');
  const hashEngineBadge = document.getElementById('hash-engine-badge');
  const hashOut256 = document.getElementById('hash-out-sha256');
  const hashOut1 = document.getElementById('hash-out-sha1');
  const hashOut512 = document.getElementById('hash-out-sha512');
  const hashCompareInput = document.getElementById('hash-compare-input');
  const hashCompareStatus = document.getElementById('hash-compare-status');

  hashUppercase.checked = prefs.hashUppercase;

  let currentHashes = { sha256: '', sha1: null, sha512: null };
  let hashJobSeq = 0;

  function renderHashComparison() {
    const target = hashCompareInput.value.trim().toLowerCase();
    const rows = [
      { algo: 'SHA-256', value: currentHashes.sha256, el: hashOut256.closest('.hash-row') },
      { algo: 'SHA-1', value: currentHashes.sha1, el: hashOut1.closest('.hash-row') },
      { algo: 'SHA-512', value: currentHashes.sha512, el: hashOut512.closest('.hash-row') },
    ];

    let matchedAlgo = null;
    for (const row of rows) {
      const matched = Boolean(target && row.value && target === row.value.toLowerCase());
      if (row.el) row.el.classList.toggle('is-match', matched);
      if (matched) matchedAlgo = row.algo;
    }

    if (!target || !currentHashes.sha256) {
      hashCompareStatus.hidden = true;
      return;
    }

    hashCompareStatus.hidden = false;
    hashCompareStatus.classList.remove('is-match', 'is-mismatch');
    if (matchedAlgo) {
      hashCompareStatus.textContent = `✓ 匹配 ${matchedAlgo}`;
      hashCompareStatus.classList.add('is-match');
    } else {
      hashCompareStatus.textContent = '✕ 摘要不匹配';
      hashCompareStatus.classList.add('is-mismatch');
    }
  }

  function displayHashes() {
    const fmt = (val) => {
      if (!val) return '需 HTTPS 安全上下文（SHA-256 已纯 JS 计算）';
      return hashUppercase.checked ? val.toUpperCase() : val.toLowerCase();
    };
    hashOut256.textContent = fmt(currentHashes.sha256);
    hashOut1.textContent = fmt(currentHashes.sha1);
    hashOut512.textContent = fmt(currentHashes.sha512);
    renderHashComparison();
  }

  async function refreshHashes() {
    const seq = ++hashJobSeq;
    currentHashes = {};
    for (const button of document.querySelectorAll('.hash-card [data-copy-target]')) button.disabled = true;
    hashOut256.textContent = hashOut1.textContent = hashOut512.textContent = '…';
    renderHashComparison();
    let res;
    try { res = await computeHashes(hashInput.value); }
    catch {
      if (hashJobSeq === seq) hashEngineBadge.textContent = '计算失败，请重新输入';
      return;
    }
    if (seq !== hashJobSeq) return;
    currentHashes = res;
    for (const algo of ['sha256', 'sha1', 'sha512']) {
      document.querySelector(`[data-copy-target="hash-out-${algo}"]`).disabled = !res[algo];
    }
    hashEngineBadge.textContent = res.engine;
    displayHashes();
  }

  hashInput.addEventListener('input', refreshHashes);
  hashUppercase.addEventListener('change', () => {
    prefs.hashUppercase = hashUppercase.checked;
    persistPrefs();
    if (currentHashes.sha256) displayHashes();
  });
  hashCompareInput.addEventListener('input', renderHashComparison);

  // Generic data-copy-target buttons (Timestamp + Hashes)
  document.querySelectorAll('[data-copy-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.copyTarget);
      if (target) copyText(target.textContent, '已复制到剪贴板');
    });
  });

  // ==================== 6. Native Dialog Fallbacks (Modern Web Guidance) ====================

  const helpDialog = document.getElementById('help-dialog');

  bindDialogFallbacks();

  if (helpDialog) {
    helpDialog.addEventListener('close', () => {
      helpDialog.returnValue = '';
    });
  }

  // ==================== 7. Initial Hydration & Service Worker ====================

  // Support optional hash deep link e.g. #tab=json-csv
  const hashTab = parseTabFromHash(window.location.hash);
  const initialTab = hashTab || prefs.activeTab;

  syncDiffViewButtons();
  syncCodecModeButtons();

  // Populate crisp default examples so every tab feels immediately responsive
  diffInputA.value = DIFF_SAMPLES[0].textA;
  diffInputB.value = DIFF_SAMPLES[0].textB;
  renderDiff();

  cleanerInput.value = CLEANER_SAMPLE;
  syncUndoUI();
  updateCleanerTelemetry();

  loadTableSample();

  codecPlainInput.value = '全能文本台 Text Forge · 100% 本地离线 UTF-8 安全编解码 🚀';
  syncFromPlain();

  tsInput.value = String(Math.floor(Date.now() / 1000));
  tickClock();
  updateTimestampOutput({ syncPicker: true });

  hashInput.value = 'Text Forge · 离线摘要校验';
  refreshHashes();

  function openTextContent(fileName, text) {
    const name = fileName || 'document.txt';
    const tab = resolveTextFileTab(name);
    if (tab === 'json-csv') {
      rememberData();
      const isJson = /\.json$/i.test(name);
      setData({
        json: isJson ? text : '',
        csv: isJson ? '' : text,
        mode: /\.tsv$/i.test(name) ? 'tab' : 'auto',
        source: isJson ? 'json' : 'csv',
      });
    } else {
      pushUndoSnapshot(cleanerInput.value);
      cleanerInput.value = text;
      cleanerLastOp.hidden = true;
      updateCleanerTelemetry();
    }
    activateTab(tab, { save: false });
    revealEditor(tab);
    showToast('已在本机打开 ' + name);
  }

  let fileGeneration = 0;
  const fileInput = byId('open-input');
  byId('open-file').onclick = () => { fileInput.value = ''; fileInput.click(); };
  fileInput.onchange = () => openTextFiles([...fileInput.files]);
  for (const type of ['input', 'click']) {
    document.querySelector('.forge-main').addEventListener(type, () => { fileGeneration++; }, true);
  }
  async function openTextFiles(files) {
    if (!files?.length) return;
    if (files.length > 2) {
      showToast('一次可选一个文件，或选两个文件对比。编辑内容已保留。');
      return;
    }
    const generation = ++fileGeneration;
    try {
      const sources = await Promise.all(Array.from(files, async file => {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
        if (text.includes('\0')) throw new Error('binary');
        return text;
      }));
      if (generation !== fileGeneration) return;
      if (sources.length === 2) {
        rememberPair();
        setPair(...sources, files[0].name + ' → ' + files[1].name);
        activateTab('diff', { save: false });
        revealEditor('diff');
        showToast('已按选择顺序加载两份文稿');
      } else {
        openTextContent(files[0].name, sources[0]);
      }
    } catch {
      if (generation === fileGeneration) showToast('读取失败，原内容已保留。请选 UTF-8 文本文件。');
    }
  }
  bindGlobalDropAndPaste({ onFiles: openTextFiles });
  consumeLaunchFiles(openTextFiles);

  const incoming = handoffReceive('text-forge');
  if (incoming && typeof incoming.text === 'string') {
    openTextContent(incoming.name || 'document.txt', incoming.text);
  } else {
    activateTab(initialTab, { moveFocus: false, save: false, syncHash: Boolean(hashTab) });
  }

  registerServiceWorker();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBrowserWorkbench, { once: true });
  } else {
    initBrowserWorkbench();
  }
}
