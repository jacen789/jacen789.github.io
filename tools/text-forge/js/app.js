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
  addUtf8Bom,
  encodeBase64Utf8,
  decodeBase64Utf8,
  encodeUrlSafe,
  decodeUrlSafe,
  escapeHtmlEntities,
  unescapeHtmlEntities,
  parseTimestamp,
  formatTimestampInfo,
  computeHashes,
} from './engine.js';

export const STORAGE_KEY = 'text_forge_v1';

const VALID_TABS = ['diff', 'cleaner', 'json-csv', 'encode'];
const VALID_DIFF_VIEWS = ['split', 'unified'];
const VALID_CODEC_MODES = ['base64', 'url', 'html'];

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
  };
}

export function loadStorageState(storage) {
  const defaults = createDefaultStorage();
  if (!storage || typeof storage.getItem !== 'function') return defaults;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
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
    };
  } catch {
    return defaults;
  }
}

export function saveStorageState(state, storage) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    const defaults = createDefaultStorage();
    const payload = {
      activeTab: VALID_TABS.includes(state.activeTab) ? state.activeTab : defaults.activeTab,
      diffView: VALID_DIFF_VIEWS.includes(state.diffView) ? state.diffView : defaults.diffView,
      diffIgnoreWs: Boolean(state.diffIgnoreWs),
      diffIgnoreCase: Boolean(state.diffIgnoreCase),
      csvUtf8Bom: Boolean(state.csvUtf8Bom),
      csvInferTypes: Boolean(state.csvInferTypes),
      codecMode: VALID_CODEC_MODES.includes(state.codecMode) ? state.codecMode : defaults.codecMode,
      hashUppercase: Boolean(state.hashUppercase),
    };
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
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
  const prefs = loadStorageState(window.localStorage);

  // Toast helper
  const toastEl = document.getElementById('toast');
  let toastTimer = null;

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2400);
  }

  async function copyText(text, successLabel = '已复制到剪贴板') {
    const content = String(text ?? '');
    if (!content) {
      showToast('当前没有可复制的内容');
      return false;
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(content);
      } else {
        const area = document.createElement('textarea');
        area.value = content;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      showToast(successLabel);
      return true;
    } catch {
      showToast('复制失败，请手动选中复制');
      return false;
    }
  }

  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function persistPrefs() {
    saveStorageState(prefs, window.localStorage);
  }

  // ==================== 1. Accessible Tabs & Scroll Fade ====================

  const tablist = document.getElementById('forge-tablist');
  const tabButtons = [...document.querySelectorAll('.forge-tab[role="tab"]')];
  const tabPanels = [...document.querySelectorAll('.forge-panel[role="tabpanel"]')];

  function activateTab(tabId, { moveFocus = false, save = true } = {}) {
    if (!VALID_TABS.includes(tabId)) return;
    const changed = prefs.activeTab !== tabId;
    prefs.activeTab = tabId;

    const applyDom = () => {
      for (const btn of tabButtons) {
        const selected = btn.dataset.tab === tabId;
        btn.setAttribute('aria-selected', String(selected));
        btn.tabIndex = selected ? 0 : -1;
        if (selected) {
          if (typeof btn.scrollIntoView === 'function') {
            btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }
          if (moveFocus) btn.focus();
        }
      }

      for (const panel of tabPanels) {
        const active = panel.dataset.panel === tabId;
        if (active) {
          panel.hidden = false;
        } else {
          panel.hidden = 'until-found';
        }
      }
    };

    if (save && changed) runViewTransition(applyDom);
    else applyDom();

    if (save) persistPrefs();
  }

  tabButtons.forEach((btn, idx) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
    btn.addEventListener('keydown', (event) => {
      let nextIdx = null;
      if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabButtons.length;
      else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabButtons.length) % tabButtons.length;
      else if (event.key === 'Home') nextIdx = 0;
      else if (event.key === 'End') nextIdx = tabButtons.length - 1;

      if (nextIdx !== null) {
        event.preventDefault();
        activateTab(tabButtons[nextIdx].dataset.tab, { moveFocus: true });
      }
    });
  });

  // Sync tab selection when native Find-in-Page reveals a hidden="until-found" panel
  for (const panel of tabPanels) {
    panel.addEventListener('beforematch', () => {
      activateTab(panel.dataset.panel, { moveFocus: false });
    });
  }

  // Global Alt+1..4 shortcuts
  window.addEventListener('keydown', (event) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const num = Number(event.key);
      if (num >= 1 && num <= tabButtons.length) {
        event.preventDefault();
        activateTab(tabButtons[num - 1].dataset.tab, { moveFocus: true });
      }
    }
  });

  // Fallback for tablist edge fades when scroll-driven animations are unsupported
  if (
    tablist &&
    typeof IntersectionObserver !== 'undefined' &&
    (!window.CSS || !CSS.supports('animation-timeline', 'scroll()'))
  ) {
    const firstTab = tablist.firstElementChild;
    const lastTab = tablist.lastElementChild;
    if (firstTab && lastTab) {
      const fadeObserver = new IntersectionObserver(
        (entries) => {
          for (const { target, intersectionRatio } of entries) {
            tablist.classList.toggle(target === firstTab ? 'more-start' : 'more-end', intersectionRatio < 1);
          }
        },
        { root: tablist, threshold: 1, rootMargin: '1px' }
      );
      fadeObserver.observe(firstTab);
      fadeObserver.observe(lastTab);
    }
  }

  // ==================== 2. Panel 1: Text Diff Workbench ====================

  const paperMode = document.getElementById('paper-mode');
  paperMode.onclick = () => {
    const active = document.getElementById('app').classList.toggle('paper-mode');
    paperMode.setAttribute('aria-pressed', String(active));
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

  const jumps = document.getElementById('diff-jumps');
  const position = document.getElementById('diff-position');
  const changes = [];
  let selected = -1;

  function jumpToChange(step) {
    if (!changes.length) return;
    changes[selected]?.forEach(el => el.classList.remove('current-change'));
    const start = selected === -1 && step < 0 ? 0 : selected;
    selected = (start + step + changes.length) % changes.length;
    const group = changes[selected];
    group.forEach(el => el.classList.add('current-change'));
    position.textContent = (selected + 1) + ' / ' + changes.length + ' 处';
    const target = group.find(el => !el.classList.contains('is-empty'));
    target.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  document.getElementById('diff-next').onclick = () => jumpToChange(1);
  document.getElementById('diff-prev').onclick = () => jumpToChange(-1);

  function renderDiff() {
    changes.length = 0;
    selected = -1;
    jumps.hidden = true;
    let inChange = false;
    function recordChange(...elements) {
      if (!inChange) changes.push([]);
      changes[changes.length - 1].push(...elements);
      inChange = true;
    }
    updateDiffMeta();
    const textA = diffInputA.value;
    const textB = diffInputB.value;
    const options = {
      ignoreWhitespace: diffIgnoreWs.checked,
      ignoreCase: diffIgnoreCase.checked,
    };
    const onlyChanges = diffOnlyChanges.checked;

    const result = computeLineDiff(textA, textB, options);
    const summary = document.getElementById('change-summary');
    const { added, removed, unchanged } = result.stats;
    summary.hidden = !textA && !textB;
    [added, removed, unchanged].forEach((count, index) => {
      summary.children[index].style.flexGrow = count;
    });
    diffStatAdded.textContent = `+${result.stats.added} 新增`;
    diffStatRemoved.textContent = `-${result.stats.removed} 删除`;
    diffStatUnchanged.textContent = `=${result.stats.unchanged} 未变`;

    if (textA === '' && textB === '') {
      const banner = document.createElement('div');
      banner.className = 'diff-empty-banner';
      banner.textContent = '在上方输入原文本与新文本，或点击「载入示例对比」立即查看差异。';
      diffOutput.replaceChildren(banner);
      return;
    }

    if (result.stats.isIdentical && onlyChanges) {
      const banner = document.createElement('div');
      banner.className = 'diff-empty-banner is-match';
      banner.textContent = '✓ 两份文本在当前比对规则下完全一致，没有任何差异行。';
      diffOutput.replaceChildren(banner);
      return;
    }

    const frag = document.createDocumentFragment();

    if (prefs.diffView === 'split') {
      const header = document.createElement('div');
      header.className = 'diff-split-header';
      const hLeft = document.createElement('div');
      hLeft.textContent = '原文本 · Version A (- 删除)';
      const hRight = document.createElement('div');
      hRight.textContent = '新文本 · Version B (+ 新增)';
      header.append(hLeft, hRight);
      frag.appendChild(header);

      const grid = document.createElement('div');
      grid.className = 'diff-split-table';

      for (const row of result.rows) {
        if (row.kind === 'equal') {
          inChange = false;
          if (onlyChanges) continue;
        }
        // Left Cell
        const leftCell = document.createElement('div');
        leftCell.className = 'diff-cell diff-cell-left';
        if (row.left) {
          const isDel = row.kind === 'delete' || row.kind === 'replace';
          leftCell.classList.add(isDel ? 'is-delete' : 'is-equal');
          const ln = document.createElement('span');
          ln.className = 'diff-ln';
          ln.textContent = String(row.left.lineNo);
          const sigil = document.createElement('span');
          sigil.className = 'diff-sigil';
          sigil.textContent = isDel ? '-' : '=';
          const code = document.createElement('div');
          code.className = 'diff-code';
          appendHighlightedCode(code, row.left.text, row.left.segments, 'diff-mark-del');
          leftCell.append(ln, sigil, code);
        } else {
          leftCell.classList.add('is-empty');
        }

        // Right Cell
        const rightCell = document.createElement('div');
        rightCell.className = 'diff-cell diff-cell-right';
        if (row.right) {
          const isIns = row.kind === 'insert' || row.kind === 'replace';
          rightCell.classList.add(isIns ? 'is-insert' : 'is-equal');
          const ln = document.createElement('span');
          ln.className = 'diff-ln';
          ln.textContent = String(row.right.lineNo);
          const sigil = document.createElement('span');
          sigil.className = 'diff-sigil';
          sigil.textContent = isIns ? '+' : '=';
          const code = document.createElement('div');
          code.className = 'diff-code';
          appendHighlightedCode(code, row.right.text, row.right.segments, 'diff-mark-ins');
          rightCell.append(ln, sigil, code);
        } else {
          rightCell.classList.add('is-empty');
        }

        if (row.kind !== 'equal') recordChange(leftCell, rightCell);
        grid.append(leftCell, rightCell);
      }

      frag.appendChild(grid);
    } else {
      const list = document.createElement('div');
      list.className = 'diff-unified-list';

      for (const op of result.ops) {
        if (op.type === 'equal') {
          inChange = false;
          if (onlyChanges) continue;
        }
        const lineEl = document.createElement('div');
        lineEl.className = `diff-u-row is-${op.type}`;
        const lnA = document.createElement('span');
        lnA.className = 'diff-ln';
        lnA.textContent = op.lineA !== null ? String(op.lineA) : '';
        const lnB = document.createElement('span');
        lnB.className = 'diff-ln';
        lnB.textContent = op.lineB !== null ? String(op.lineB) : '';
        const sigil = document.createElement('span');
        sigil.className = 'diff-sigil';
        sigil.textContent = op.type === 'insert' ? '+' : op.type === 'delete' ? '-' : '=';
        const code = document.createElement('div');
        code.className = 'diff-code';
        const markClass = op.type === 'delete' ? 'diff-mark-del' : 'diff-mark-ins';
        appendHighlightedCode(code, op.text, op.segments, markClass);
        lineEl.append(lnA, lnB, sigil, code);
        if (op.type !== 'equal') recordChange(lineEl);
        list.appendChild(lineEl);
      }

      frag.appendChild(list);
    }

    diffOutput.replaceChildren(frag);
    jumps.hidden = !changes.length;
    position.textContent = '共 ' + changes.length + ' 处';
  }

  function loadDiffSample(sampleId) {
    const sample = DIFF_SAMPLES.find((s) => s.id === sampleId) || DIFF_SAMPLES[0];
    diffInputA.value = sample.textA;
    diffInputB.value = sample.textB;
    renderDiff();
    showToast(`已载入示例：${sample.label}`);
  }

  diffInputA.addEventListener('input', renderDiff);
  diffInputB.addEventListener('input', renderDiff);
  diffIgnoreWs.addEventListener('change', () => {
    prefs.diffIgnoreWs = diffIgnoreWs.checked;
    persistPrefs();
    renderDiff();
  });
  diffIgnoreCase.addEventListener('change', () => {
    prefs.diffIgnoreCase = diffIgnoreCase.checked;
    persistPrefs();
    renderDiff();
  });
  diffOnlyChanges.addEventListener('change', renderDiff);

  diffViewButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      prefs.diffView = btn.dataset.diffView;
      syncDiffViewButtons();
      persistPrefs();
      renderDiff();
    });
  });

  document.getElementById('btn-diff-sample-contract').addEventListener('click', () => loadDiffSample('contract'));
  document.getElementById('btn-diff-sample-config').addEventListener('click', () => loadDiffSample('config'));
  document.getElementById('btn-diff-swap').addEventListener('click', () => {
    const tmp = diffInputA.value;
    diffInputA.value = diffInputB.value;
    diffInputB.value = tmp;
    renderDiff();
    showToast('已交换原文本与新文本');
  });
  document.getElementById('btn-diff-clear').addEventListener('click', () => {
    diffInputA.value = '';
    diffInputB.value = '';
    renderDiff();
  });
  document.getElementById('btn-diff-clear-a').addEventListener('click', () => {
    diffInputA.value = '';
    renderDiff();
  });
  document.getElementById('btn-diff-clear-b').addEventListener('click', () => {
    diffInputB.value = '';
    renderDiff();
  });
  document.getElementById('btn-diff-copy-unified').addEventListener('click', () => {
    const udiff = formatUnifiedDiff(diffInputA.value, diffInputB.value, {
      ignoreWhitespace: diffIgnoreWs.checked,
      ignoreCase: diffIgnoreCase.checked,
    });
    if (!udiff) {
      showToast('两份文本完全一致，无 Unified Diff 差异');
      return;
    }
    copyText(udiff, '已复制标准 Unified Diff');
  });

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

  function updateReplacePreview() {
    const query = replaceFindInput.value;
    if (!query) {
      replaceMatchBadge.textContent = '命中 0 处';
      replaceError.hidden = true;
      return;
    }
    const probe = applyBatchReplace(cleanerInput.value, query, replaceWithInput.value, {
      useRegex: replaceUseRegex.checked,
      caseSensitive: replaceCaseSensitive.checked,
    });
    if (!probe.ok) {
      replaceMatchBadge.textContent = '正则无效';
      replaceError.textContent = `正则表达式错误：${probe.error}`;
      replaceError.hidden = false;
    } else {
      replaceMatchBadge.textContent = `命中 ${probe.matchCount} 处`;
      replaceError.hidden = true;
    }
  }

  function updateCleanerTelemetry() {
    const stats = analyzeTextStats(cleanerInput.value);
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
    'pangu-spacing': '已完成盘古中英文加空格',
    'to-upper': '已转为全部大写',
    'to-lower': '已转为全部小写',
    'to-title': '已转为首字母大写',
  };

  cleanerInput.addEventListener('input', updateCleanerTelemetry);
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
      showToast(label);
    });
  });

  const EXTRACT_LABELS = {
    urls: '提取全部链接 (URL)',
    emails: '提取全部电子邮箱',
    phones: '提取全部手机号',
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
      showToast(`已提取 ${items.length} 条记录`);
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
    showToast('已将提取结果写入编辑区（可撤销）');
  });

  document.getElementById('btn-extract-close').addEventListener('click', () => {
    extractCard.hidden = true;
  });

  document.getElementById('btn-replace-run').addEventListener('click', () => {
    const query = replaceFindInput.value;
    if (!query) {
      showToast('请输入要查找的内容');
      return;
    }
    const res = applyBatchReplace(cleanerInput.value, query, replaceWithInput.value, {
      useRegex: replaceUseRegex.checked,
      caseSensitive: replaceCaseSensitive.checked,
    });
    if (!res.ok) {
      replaceError.textContent = `正则表达式错误：${res.error}`;
      replaceError.hidden = false;
      return;
    }
    replaceError.hidden = true;
    if (res.matchCount === 0) {
      showToast('未找到匹配项');
      return;
    }
    pushUndoSnapshot(cleanerInput.value);
    cleanerInput.value = res.result;
    cleanerLastOp.textContent = `批量替换 ${res.matchCount} 处`;
    cleanerLastOp.hidden = false;
    updateCleanerTelemetry();
    showToast(`已完成替换，共命中 ${res.matchCount} 处`);
  });

  cleanerUndoBtn.addEventListener('click', () => {
    if (undoStack.length === 0) return;
    cleanerInput.value = undoStack.pop();
    syncUndoUI();
    cleanerLastOp.textContent = '已撤销一步';
    cleanerLastOp.hidden = false;
    updateCleanerTelemetry();
    showToast('已撤销上一步清洗操作');
  });

  document.getElementById('btn-cleaner-sample').addEventListener('click', () => {
    if (cleanerInput.value) pushUndoSnapshot(cleanerInput.value);
    cleanerInput.value = CLEANER_SAMPLE;
    cleanerLastOp.hidden = true;
    extractCard.hidden = true;
    updateCleanerTelemetry();
    showToast('已载入办公排版清洗示例');
  });

  document.getElementById('btn-cleaner-copy').addEventListener('click', () => {
    copyText(cleanerInput.value, '已复制清洗后全文');
  });

  document.getElementById('btn-cleaner-clear').addEventListener('click', () => {
    if (cleanerInput.value) pushUndoSnapshot(cleanerInput.value);
    cleanerInput.value = '';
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

    // Build semantic thead
    const trHead = document.createElement('tr');
    for (const col of headers) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = col;
      trHead.appendChild(th);
    }
    tableHead.replaceChildren(trHead);

    // Build semantic tbody (first column uses <th scope="row"> for sticky row header + mobile card header)
    const bodyFrag = document.createDocumentFragment();
    const maxRender = Math.min(visibleRows.length, 500);

    for (let r = 0; r < maxRender; r++) {
      const row = visibleRows[r];
      const tr = document.createElement('tr');
      for (let c = 0; c < headers.length; c++) {
        const val = row[c] ?? '';
        if (c === 0) {
          const th = document.createElement('th');
          th.scope = 'row';
          th.textContent = val;
          th.title = val;
          tr.appendChild(th);
        } else {
          const td = document.createElement('td');
          td.dataset.label = headers[c];
          td.textContent = val;
          td.title = val;
          tr.appendChild(td);
        }
      }
      bodyFrag.appendChild(tr);
    }

    if (visibleRows.length > maxRender) {
      const trNote = document.createElement('tr');
      const tdNote = document.createElement('td');
      tdNote.colSpan = headers.length;
      tdNote.textContent = `…已预览前 ${maxRender} 行（共 ${visibleRows.length} 行，导出文件将保留全部数据）`;
      trNote.appendChild(tdNote);
      bodyFrag.appendChild(trNote);
    }

    tableBody.replaceChildren(bodyFrag);
  }

  function setStatusPill(el, text, kind) {
    el.textContent = text;
    el.classList.remove('is-ok', 'is-error');
    if (kind === 'ok') el.classList.add('is-ok');
    if (kind === 'error') el.classList.add('is-error');
  }

  function validateJsonLive({ syncTable = true } = {}) {
    const raw = jsonInput.value;
    if (!raw.trim()) {
      setStatusPill(jsonStatusBadge, '待输入', 'idle');
      jsonErrorBox.hidden = true;
      if (syncTable) updatePreviewTable();
      return null;
    }

    const res = formatJson(raw);
    if (!res.ok) {
      setStatusPill(jsonStatusBadge, `语法错误 L${res.error.line}:C${res.error.column}`, 'error');
      jsonErrorTitle.textContent = `JSON 语法错误（第 ${res.error.line} 行，第 ${res.error.column} 列）：${res.error.message}`;
      jsonErrorSnippet.textContent = res.error.snippet;
      jsonErrorBox.hidden = false;
      if (syncTable) updatePreviewTable();
      return null;
    }

    jsonErrorBox.hidden = true;
    const typeLabel = res.stats.type === 'array' ? `数组 ${res.stats.count} 项` : `${res.stats.type} · ${res.stats.count} 键`;
    setStatusPill(jsonStatusBadge, `JSON 合法 · ${typeLabel}`, 'ok');

    if (syncTable) updatePreviewTable(jsonToCsv(res.parsed));
    return res;
  }

  function validateCsvLive({ syncTable = true } = {}) {
    const raw = csvInput.value;
    if (!raw.trim()) {
      setStatusPill(csvStatusBadge, '待输入', 'idle');
      csvErrorBox.hidden = true;
      if (syncTable) updatePreviewTable();
      return null;
    }

    const res = csvToJson(raw, { inferTypes: csvInferTypes.checked });
    if (!res.ok) {
      setStatusPill(csvStatusBadge, 'CSV 格式错误', 'error');
      csvErrorTitle.textContent = res.error;
      csvErrorBox.hidden = false;
      if (syncTable) updatePreviewTable();
      return null;
    }

    csvErrorBox.hidden = true;
    setStatusPill(csvStatusBadge, `CSV 合法 · ${res.rowCount} 行 × ${res.colCount} 列`, 'ok');

    if (syncTable) updatePreviewTable(res);
    return res;
  }

  function convertJsonToCsv() {
    const res = jsonToCsv(jsonInput.value);
    if (!res.ok) {
      validateJsonLive({ syncTable: false });
      showToast(res.error);
      return;
    }
    csvInput.value = res.csv;
    validateJsonLive({ syncTable: false });
    validateCsvLive({ syncTable: true });
    showToast(`已转换 ${res.rowCount} 行 × ${res.colCount} 列为标准 CSV`);
  }

  function convertCsvToJson() {
    const res = validateCsvLive();
    if (!res) {
      showToast(csvInput.value.trim() ? csvErrorTitle.textContent : '请先输入 CSV 数据');
      return;
    }
    jsonInput.value = res.json;
    validateJsonLive({ syncTable: false });
    showToast(`已解析 ${res.rowCount} 条 CSV 记录为 JSON 数组`);
  }

  function applyJsonFormat(options, label) {
    const res = formatJson(jsonInput.value, options);
    if (!res.ok) {
      validateJsonLive({ syncTable: false });
      showToast(`第 ${res.error.line} 行第 ${res.error.column} 列存在语法错误`);
      return;
    }
    jsonInput.value = res.formatted;
    validateJsonLive({ syncTable: true });
    showToast(label);
  }

  jsonInput.addEventListener('input', () => validateJsonLive({ syncTable: true }));
  csvInput.addEventListener('input', () => validateCsvLive({ syncTable: true }));
  tableFilterInput.addEventListener('input', renderPreviewTable);

  csvInferTypes.addEventListener('change', () => {
    prefs.csvInferTypes = csvInferTypes.checked;
    persistPrefs();
  });
  csvUtf8Bom.addEventListener('change', () => {
    prefs.csvUtf8Bom = csvUtf8Bom.checked;
    persistPrefs();
  });

  document.getElementById('btn-jc-sample').addEventListener('click', () => {
    jsonInput.value = JSON_CSV_SAMPLE;
    convertJsonToCsv();
  });
  document.getElementById('btn-json-format-2').addEventListener('click', () => applyJsonFormat({ indent: 2 }, '已格式化为 2 空格 JSON'));
  document.getElementById('btn-json-format-4').addEventListener('click', () => applyJsonFormat({ indent: 4 }, '已格式化为 4 空格 JSON'));
  document.getElementById('btn-json-minify').addEventListener('click', () => applyJsonFormat({ minify: true }, '已压缩为单行 JSON'));
  document.getElementById('btn-json-sort-keys').addEventListener('click', () => applyJsonFormat({ indent: 2, sortKeys: true }, '已按字母序递归排列所有 Key'));
  document.getElementById('btn-json-to-csv').addEventListener('click', convertJsonToCsv);
  document.getElementById('btn-csv-to-json').addEventListener('click', convertCsvToJson);
  document.getElementById('btn-copy-json').addEventListener('click', () => copyText(jsonInput.value, '已复制 JSON'));
  document.getElementById('btn-copy-csv').addEventListener('click', () => copyText(csvInput.value, '已复制 CSV'));

  document.getElementById('btn-download-json').addEventListener('click', () => {
    if (!jsonInput.value.trim()) {
      showToast('JSON 区域为空');
      return;
    }
    downloadFile(jsonInput.value, buildDownloadFilename('text-forge', 'json'), 'application/json;charset=utf-8');
    showToast('已下载 .json 文件');
  });

  document.getElementById('btn-download-csv').addEventListener('click', () => {
    if (!csvInput.value.trim()) {
      showToast('CSV 区域为空');
      return;
    }
    const payload = csvUtf8Bom.checked ? addUtf8Bom(csvInput.value) : csvInput.value;
    downloadFile(payload, buildDownloadFilename('text-forge', 'csv'), 'text/csv;charset=utf-8');
    showToast(csvUtf8Bom.checked ? '已下载 .csv（含 Excel UTF-8 BOM）' : '已下载 .csv 文件');
  });

  // ==================== 5. Panel 4: Codec, Timestamp & Hash ====================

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

  function syncFromPlain() {
    codecError.hidden = true;
    try {
      codecEncodedInput.value = encodeByMode(codecPlainInput.value, prefs.codecMode);
    } catch (err) {
      codecError.textContent = err instanceof Error ? err.message : '编码失败';
      codecError.hidden = false;
    }
  }

  function syncFromEncoded() {
    codecError.hidden = true;
    try {
      codecPlainInput.value = decodeByMode(codecEncodedInput.value, prefs.codecMode);
    } catch (err) {
      codecError.textContent = err instanceof Error ? err.message : '解码失败';
      codecError.hidden = false;
    }
  }

  codecPlainInput.addEventListener('input', syncFromPlain);
  codecEncodedInput.addEventListener('input', syncFromEncoded);

  codecModeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      prefs.codecMode = btn.dataset.codecMode;
      syncCodecModeButtons();
      persistPrefs();
      syncFromPlain();
    });
  });

  document.getElementById('btn-codec-sample').addEventListener('click', () => {
    codecPlainInput.value =
      prefs.codecMode === 'html'
        ? '<section class="forge" data-note="中文 & 符号">全能文本台 · 100% 本地</section>'
        : prefs.codecMode === 'url'
          ? 'https://jacen789.github.io/text-forge/?q=全能文本台&mode=离线 100%'
          : '全能文本台 Text Forge · 100% 本地离线 UTF-8 安全编解码 🚀';
    syncFromPlain();
  });

  document.getElementById('btn-codec-clear').addEventListener('click', () => {
    codecPlainInput.value = '';
    codecEncodedInput.value = '';
    codecError.hidden = true;
  });

  document.getElementById('btn-codec-copy-plain').addEventListener('click', () => copyText(codecPlainInput.value, '已复制明文'));
  document.getElementById('btn-codec-copy-encoded').addEventListener('click', () => copyText(codecEncodedInput.value, '已复制编码结果'));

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
  let lastValidTimestampMs = Date.now();

  function tickClock() {
    if (clockPaused) return;
    const now = Date.now();
    const info = formatTimestampInfo(now, 'ms', now);
    clockLiveSec.textContent = String(info.seconds);
    clockLiveMs.textContent = String(info.ms);
    clockLiveLocal.textContent = `${info.localDate} ${info.localTime} ${info.weekday} · ${info.tzOffset}`;
  }

  const UNIT_LABELS = {
    s: '识别为 秒 (s)',
    ms: '识别为 毫秒 (ms)',
    us: '识别为 微秒 (µs)',
    ns: '识别为 纳秒 (ns)',
    date: '识别为 日期文本',
  };

  function updateTimestampOutput({ syncPicker = true } = {}) {
    const res = parseTimestamp(tsInput.value);
    if (!res.ok) {
      tsError.textContent = res.error;
      tsError.hidden = false;
      tsDetectedBadge.textContent = '格式待修正';
      return;
    }

    tsError.hidden = true;
    lastValidTimestampMs = res.ms;
    tsDetectedBadge.textContent = UNIT_LABELS[res.detectedUnit] || '已解析';
    tsOutSec.textContent = String(res.seconds);
    tsOutMs.textContent = String(res.ms);
    tsOutLocal.textContent = `${res.localFormatted} · ${res.weekday}`;
    tsOutIso.textContent = res.isoUtc;
    tsOutExtra.textContent = `UTC: ${res.utcString} ｜ 相对当前：${res.relative}`;
    if (syncPicker && tsPicker) {
      tsPicker.value = res.localDatetimeInput;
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
      const nextSec = Math.floor(lastValidTimestampMs / 1000) + deltaSec;
      tsInput.value = String(nextSec);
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
    if (!clockPaused) tickClock();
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

    if (!target) {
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
    const res = await computeHashes(hashInput.value);
    if (seq !== hashJobSeq) return;
    currentHashes = res;
    hashEngineBadge.textContent = res.engine;
    displayHashes();
  }

  hashInput.addEventListener('input', refreshHashes);
  hashUppercase.addEventListener('change', () => {
    prefs.hashUppercase = hashUppercase.checked;
    persistPrefs();
    displayHashes();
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

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      dialog.addEventListener('click', (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const isDialogContent =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (isDialogContent) return;
        dialog.close();
      });
    }
  }

  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    for (const btn of document.querySelectorAll('button[command="show-modal"][commandfor]')) {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.getAttribute('commandfor'));
        if (target && typeof target.showModal === 'function' && !target.open) {
          target.showModal();
        }
      });
    }
  }

  if (helpDialog) {
    helpDialog.addEventListener('close', () => {
      helpDialog.returnValue = '';
    });
  }

  // ==================== 7. Initial Hydration & Service Worker ====================

  // Support optional hash deep link e.g. #tab=json-csv
  const hashMatch = /^#tab=([a-z-]+)$/i.exec(window.location.hash || '');
  const initialTab = hashMatch && VALID_TABS.includes(hashMatch[1]) ? hashMatch[1] : prefs.activeTab;

  syncDiffViewButtons();
  syncCodecModeButtons();

  // Populate crisp default examples so every tab feels immediately responsive
  diffInputA.value = DIFF_SAMPLES[0].textA;
  diffInputB.value = DIFF_SAMPLES[0].textB;
  renderDiff();

  cleanerInput.value = CLEANER_SAMPLE;
  syncUndoUI();
  updateCleanerTelemetry();

  jsonInput.value = JSON_CSV_SAMPLE;
  const initCsv = jsonToCsv(JSON_CSV_SAMPLE);
  if (initCsv.ok) {
    csvInput.value = initCsv.csv;
  }
  validateJsonLive({ syncTable: true });
  validateCsvLive({ syncTable: false });

  codecPlainInput.value = '全能文本台 Text Forge · 100% 本地离线 UTF-8 安全编解码 🚀';
  syncFromPlain();

  tsInput.value = String(Math.floor(Date.now() / 1000));
  tickClock();
  updateTimestampOutput({ syncPicker: true });
  setInterval(tickClock, 1000);

  hashInput.value = 'Text Forge · 离线摘要校验';
  refreshHashes();

  activateTab(initialTab, { moveFocus: false, save: false });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBrowserWorkbench, { once: true });
  } else {
    initBrowserWorkbench();
  }
}
