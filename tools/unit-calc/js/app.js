// UNIT CALC · Main Interactive Application Controller
// Zero innerHTML assignments, 100% offline local processing, Node-safe exports.

import { runViewTransition } from '../../../shared/view-transition.js';
import {
  formatSmartNumber,
  formatCurrencyCNY,
  evaluateExpression,
  previewExpression,
  UNIT_CATEGORIES,
  getUnitCategory,
  parseUnitInput,
  convertAllUnits,
  calcMortgageComparison,
  calcCompoundGrowth,
  calcDiscountSplit,
  formatIsoDate,
  calcDateDiff,
  addDaysToDate,
  addWorkdaysToDate,
  WORLD_TIMEZONES,
  formatTimezoneSnapshot,
} from './engine.js';
import {
  bindDialogFallback,
  bindTablist,
  copyText as copyToClipboard,
  createToast,
  el as createEl,
  handoffSend,
  isImeEvent,
  registerServiceWorker,
  shareContent,
} from '../../../shared/app-kit.js';
import { gameStorage, readJson, writeJson } from '../../../shared/game-storage.js';

export const STORAGE_KEY = 'unit_calc_v1';
export const MAX_TAPE_ITEMS = 50;
export const MAX_EXPR_QUERY_LENGTH = 512;
export const TAB_IDS = Object.freeze(['calc', 'units', 'finance', 'date']);

export function buildCalcShareUrl(baseHref, expr, angleMode = 'DEG') {
  const url = new URL(baseHref);
  const cleanExpr = String(expr ?? '').trim().slice(0, MAX_EXPR_QUERY_LENGTH);
  if (cleanExpr) url.searchParams.set('expr', cleanExpr);
  else url.searchParams.delete('expr');
  url.searchParams.set('angle', angleMode === 'RAD' ? 'RAD' : 'DEG');
  return url.toString();
}

export function parseCalcShareParams(search) {
  const params = new URLSearchParams(search || '');
  const rawExpr = params.get('expr');
  const rawAngle = params.get('angle');
  const angleMode = rawAngle === 'RAD' ? 'RAD' : rawAngle === 'DEG' ? 'DEG' : null;
  const expr = rawExpr ? rawExpr.slice(0, MAX_EXPR_QUERY_LENGTH) : null;
  return { expr, angleMode };
}

export function buildCompoundChartPayload(res) {
  if (!res?.yearly?.length) return null;
  const lines = [
    '年份,期末总资产(元),累计本金(元),复利收益(元)',
    ...res.yearly.map((pt) => [
      `第${pt.year}年`,
      Math.round(pt.balance),
      Math.round(pt.principal),
      Math.round(pt.interest),
    ].join(',')),
  ];
  return {
    title: `定投复利曲线 (${res.annualRatePercent}% · ${res.years}年)`,
    raw: lines.join('\n'),
  };
}

export function createDefaultStorage() {
  return {
    lastTab: 'calc',
    angleMode: 'DEG',
    ans: 0,
    tape: [],
    lastUnitCategory: 'length',
    binaryData: true,
    lastFinanceMode: 'mortgage',
  };
}

function sanitizeTape(list) {
  if (!Array.isArray(list)) return [];
  const cleaned = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const expr = String(item.expr ?? '').trim().slice(0, MAX_EXPR_QUERY_LENGTH);
    const value = Number(item.value);
    if (!expr || !Number.isFinite(value)) continue;
    cleaned.push({
      expr,
      value,
      formatted: String(item.formatted || formatSmartNumber(value, { maxDecimals: 10, grouping: true })),
      angleMode: item.angleMode === 'RAD' ? 'RAD' : 'DEG',
      ts: Number.isFinite(item.ts) ? item.ts : Date.now(),
    });
    if (cleaned.length >= MAX_TAPE_ITEMS) break;
  }
  return cleaned;
}

export function loadStorageState(storage) {
  const defaults = createDefaultStorage();
  const parsed = readJson(STORAGE_KEY, null, { storage });
  if (!parsed || typeof parsed !== 'object') return defaults;
  const validTab = TAB_IDS.includes(parsed.lastTab) ? parsed.lastTab : defaults.lastTab;
  const validCat = getUnitCategory(parsed.lastUnitCategory) ? parsed.lastUnitCategory : defaults.lastUnitCategory;
  const validFin = ['mortgage', 'compound', 'discount'].includes(parsed.lastFinanceMode)
    ? parsed.lastFinanceMode
    : defaults.lastFinanceMode;
  return {
    lastTab: validTab,
    angleMode: parsed.angleMode === 'RAD' ? 'RAD' : 'DEG',
    ans: Number.isFinite(Number(parsed.ans)) ? Number(parsed.ans) : 0,
    tape: sanitizeTape(parsed.tape),
    lastUnitCategory: validCat,
    binaryData: parsed.binaryData !== false,
    lastFinanceMode: validFin,
  };
}

export function saveStorageState(state, storage) {
  return writeJson(STORAGE_KEY, {
    lastTab: TAB_IDS.includes(state.lastTab) ? state.lastTab : 'calc',
    angleMode: state.angleMode === 'RAD' ? 'RAD' : 'DEG',
    ans: Number.isFinite(Number(state.ans)) ? Number(state.ans) : 0,
    tape: sanitizeTape(state.tape),
    lastUnitCategory: getUnitCategory(state.lastUnitCategory) ? state.lastUnitCategory : 'length',
    binaryData: state.binaryData !== false,
    lastFinanceMode: ['mortgage', 'compound', 'discount'].includes(state.lastFinanceMode)
      ? state.lastFinanceMode
      : 'mortgage',
  }, { storage });
}

export function pushTapeEntry(tapeList, entry, maxItems = MAX_TAPE_ITEMS) {
  const next = sanitizeTape([entry, ...(Array.isArray(tapeList) ? tapeList : [])]);
  return next.slice(0, maxItems);
}

// ==================== Browser UI Controller ====================

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

const CAT_ICON_PATHS = Object.freeze({
  length: 'M3 12h18M6 9v6M10 10v4M14 9v6M18 10v4',
  weight: 'M6 9h12l2 11H4L6 9Zm3-2a3 3 0 1 1 6 0',
  area: 'M4 4h16v16H4V4Zm0 8h16M12 4v16',
  volume: 'M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5M12 12v9',
  temperature: 'M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0Z',
  speed: 'M12 14l4-4M4.6 17a9 9 0 1 1 14.8 0',
  data: 'M4 7c0 1.7 3.6 3 8 3s8-1.3 8-3-3.6-3-8-3-8 1.3-8 3Zm0 5c0 1.7 3.6 3 8 3s8-1.3 8-3M4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7',
  time: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z',
  pressure: 'M12 4v6m0 0-3-3m3 3 3-3M4 16h16M6 20h12',
  power: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z',
});

function createSvgIcon(pathD) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', pathD);
  svg.appendChild(p);
  return svg;
}

function getTodayLocalIso() {
  const now = new Date();
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatWanYuan(yuan) {
  if (!Number.isFinite(yuan)) return '—';
  if (Math.abs(yuan) >= 10000) {
    return `${formatSmartNumber(yuan / 10000, { maxDecimals: 2, grouping: true })} 万元`;
  }
  return formatCurrencyCNY(yuan, 2);
}

function formatTapeClock(ts) {
  try {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  } catch {
    return '';
  }
}

function initUnitCalcApp() {
  const storage = gameStorage({ silent: true });

  const persisted = loadStorageState(storage);

  const state = {
    activeTab: persisted.lastTab,
    angleMode: persisted.angleMode,
    ans: persisted.ans,
    tape: persisted.tape,
    justEvaluated: false,
    unitCategoryId: persisted.lastUnitCategory,
    unitSourceId: (getUnitCategory(persisted.lastUnitCategory) || UNIT_CATEGORIES[0]).defaultUnit,
    unitInputText: String((getUnitCategory(persisted.lastUnitCategory) || UNIT_CATEGORIES[0]).defaultValue),
    binaryData: persisted.binaryData,
    financeMode: persisted.lastFinanceMode,
    scheduleView: 'ei',
    offsetDir: 1,
    offsetMode: 'natural',
    lastTargetDateIso: '',
    lastDiscountResult: null,
  };

  const persist = () => {
    saveStorageState({
      lastTab: state.activeTab,
      angleMode: state.angleMode,
      ans: state.ans,
      tape: state.tape,
      lastUnitCategory: state.unitCategoryId,
      binaryData: state.binaryData,
      lastFinanceMode: state.financeMode,
    }, storage);
  };

  // --- Toast Helper (with optional non-blocking Undo action) ---
  const toastEl = document.getElementById('toast');
  const baseToast = createToast(toastEl, 2000, 'is-visible');
  let toastActionTimer = 0;

  function showToast(message, durationMs = 2000) {
    window.clearTimeout(toastActionTimer);
    toastActionTimer = 0;
    toastEl?.classList.remove('has-action');
    baseToast(message, durationMs);
  }

  function showUndoToast(message, onUndo, durationMs = 5000) {
    if (!toastEl) return;
    window.clearTimeout(toastActionTimer);
    baseToast(message, durationMs);
    toastEl.classList.add('has-action');
    const undoBtn = createEl('button', {
      type: 'button',
      class: 'toast-action-btn',
      text: '撤销',
      onClick: () => {
        window.clearTimeout(toastActionTimer);
        toastActionTimer = 0;
        toastEl.classList.remove('has-action');
        onUndo();
      },
    });
    toastEl.replaceChildren(createEl('span', '', message), undoBtn);
    toastActionTimer = window.setTimeout(() => {
      toastActionTimer = 0;
      toastEl.classList.remove('has-action');
    }, durationMs);
  }

  async function copyText(text, successMsg) {
    const payload = String(text ?? '').trim();
    if (!payload) return;
    const ok = await copyToClipboard(payload);
    showToast(ok ? (successMsg || `已复制：${payload}`) : '复制失败，请手动选中复制');
  }

  // --- Light-Dismiss Dialog & Command Invoker Fallbacks ---
  const helpDialog = document.getElementById('help-dialog');
  const helpBtn = document.getElementById('btn-open-help');
  bindDialogFallback(helpDialog, helpBtn);

  // --- Accessible Tabs Controller + Scroll Fade Fallback ---
  const tablist = document.getElementById('main-tablist');
  const tabs = [...document.querySelectorAll('#main-tablist [role="tab"]')];
  const panels = [...document.querySelectorAll('.panels-stage > [role="tabpanel"]')];
  let syncWorldClockTimer = () => {};

  function activateTab(tabId, { focusTab = false, save = true } = {}) {
    if (!TAB_IDS.includes(tabId)) return;
    const changed = state.activeTab !== tabId;
    state.activeTab = tabId;

    const applyDom = () => {
      for (const tab of tabs) {
        const selected = tab.dataset.tab === tabId;
        tab.setAttribute('aria-selected', selected ? 'true' : 'false');
        tab.tabIndex = selected ? 0 : -1;
        tab.toggleAttribute('focusgroupstart', selected);
        if (selected) {
          if (focusTab) tab.focus();
          try {
            tab.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
          } catch {
            tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }
        }
      }

      for (const panel of panels) {
        const active = panel.dataset.panel === tabId;
        if (active) {
          panel.removeAttribute('hidden');
        } else {
          panel.setAttribute('hidden', 'until-found');
        }
      }
    };

    if (save && changed) runViewTransition(applyDom);
    else applyDom();

    if (save) persist();
    syncWorldClockTimer();
  }

  bindTablist(tabs, (tab) => activateTab(tab.dataset.tab));

  if (tablist) {

    // Edge-fade fallback when scroll-driven animations are unavailable
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && !CSS.supports('animation-timeline', 'scroll()')) {
      const first = tablist.firstElementChild;
      const last = tablist.lastElementChild;
      if (first && last && typeof IntersectionObserver !== 'undefined') {
        const observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              tablist.classList.toggle(
                entry.target === first ? 'more-start' : 'more-end',
                entry.intersectionRatio < 1,
              );
            }
          },
          { root: tablist, threshold: 1, rootMargin: '1px' },
        );
        observer.observe(first);
        observer.observe(last);
      }
    }
  }

  // Sync tab selection automatically if native Find-in-Page matches hidden="until-found" panel
  for (const panel of panels) {
    panel.addEventListener('beforematch', () => {
      activateTab(panel.dataset.panel);
    });
  }

  // ==================== TAB 1: SCIENTIFIC CALCULATOR + LIVE TAPE ====================
  const exprInput = document.getElementById('calc-expr-input');
  const livePreview = document.getElementById('calc-live-preview');
  const statusNote = document.getElementById('calc-status-note');
  const ansPill = document.getElementById('calc-ans-pill');
  const btnDeg = document.getElementById('btn-angle-deg');
  const btnRad = document.getElementById('btn-angle-rad');
  const btnCalcCopy = document.getElementById('btn-calc-copy');
  const btnTapeClear = document.getElementById('btn-tape-clear');
  const tapeListEl = document.getElementById('tape-list');
  const tapeEmptyEl = document.getElementById('tape-empty');
  const tapeCountEl = document.getElementById('tape-count');

  function updateAngleUi() {
    if (btnDeg) btnDeg.setAttribute('aria-pressed', state.angleMode === 'DEG' ? 'true' : 'false');
    if (btnRad) btnRad.setAttribute('aria-pressed', state.angleMode === 'RAD' ? 'true' : 'false');
    if (ansPill) {
      ansPill.textContent = `ANS = ${formatSmartNumber(state.ans, { maxDecimals: 6, grouping: true })}`;
    }
  }

  const sendToUnits = document.getElementById('send-to-units');
  let displayedValue = null;

  function updateCalcPreview(mode = 'preview', evaluated = null) {
    displayedValue = null;
    sendToUnits.hidden = true;
    if (!exprInput || !livePreview || !statusNote) return;
    const expr = exprInput.value.trim();
    statusNote.classList.remove('is-error', 'is-done');
    livePreview.classList.remove('is-error');

    if (!expr) {
      statusNote.textContent = '实时预览';
      livePreview.textContent = '0';
      return;
    }

    // A committed expression containing ANS must keep its original operands.
    const res = evaluated ?? previewExpression(expr, { angleMode: state.angleMode, ans: state.ans });

    if (res.ok) {
      displayedValue = res.value;
      sendToUnits.hidden = false;
      statusNote.textContent = mode === 'strict' ? '已计算' : '实时预览';
      if (mode === 'strict') statusNote.classList.add('is-done');
      livePreview.textContent = `= ${res.formatted}`;
    } else if (mode === 'strict') {
      statusNote.textContent = '表达式错误';
      statusNote.classList.add('is-error');
      livePreview.classList.add('is-error');
      livePreview.textContent = res.error;
    } else {
      statusNote.textContent = '输入中…';
      livePreview.textContent = '…';
    }
  }

  function renderTape() {
    if (!tapeListEl || !tapeEmptyEl || !tapeCountEl) return;
    tapeCountEl.textContent = `${state.tape.length} / ${MAX_TAPE_ITEMS}`;
    tapeEmptyEl.hidden = state.tape.length > 0;

    const nodes = state.tape.map((item) => {
      const li = createEl('li', 'tape-item');

      const mainBtn = createEl('button', 'tape-main-btn');
      mainBtn.type = 'button';
      mainBtn.title = '点击将此结果插入当前算式';
      const exprSpan = createEl('span', 'tape-expr mono-val', `${item.expr}  [${item.angleMode}]`);
      const resSpan = createEl('span', 'tape-res mono-val', `= ${item.formatted}`);
      const metaSpan = createEl('span', 'tape-meta mono-val', formatTapeClock(item.ts));
      mainBtn.append(exprSpan, resSpan, metaSpan);
      mainBtn.addEventListener('click', () => {
        insertCalcText(formatSmartNumber(item.value, { maxDecimals: 10, grouping: false }));
        showToast(`已插入结果 ${item.formatted}`);
      });

      const copyBtn = createEl('button', 'tape-copy-btn', '复制');
      copyBtn.type = 'button';
      copyBtn.setAttribute('aria-label', `复制结果 ${item.formatted}`);
      copyBtn.addEventListener('click', () => {
        copyText(formatSmartNumber(item.value, { maxDecimals: 10, grouping: false }), `已复制结果 ${item.formatted}`);
      });

      li.append(mainBtn, copyBtn);
      return li;
    });

    tapeListEl.replaceChildren(...nodes);
  }

  function insertCalcText(snippet) {
    if (!exprInput) return;
    const trimmedSnippet = snippet.trim();
    const isBinaryOp = ['+', '-', '×', '÷', '*', '/', '^', '%'].includes(trimmedSnippet);

    if (state.justEvaluated) {
      if (isBinaryOp) {
        exprInput.value = `${formatSmartNumber(state.ans, { maxDecimals: 10, grouping: false })}${snippet}`;
      } else {
        exprInput.value = snippet;
      }
      state.justEvaluated = false;
      exprInput.focus();
      const len = exprInput.value.length;
      exprInput.setSelectionRange(len, len);
      updateCalcPreview('preview');
      return;
    }

    const start = exprInput.selectionStart ?? exprInput.value.length;
    const end = exprInput.selectionEnd ?? exprInput.value.length;
    const before = exprInput.value.slice(0, start);
    const after = exprInput.value.slice(end);
    exprInput.value = `${before}${snippet}${after}`;
    const caret = start + snippet.length;
    exprInput.focus();
    exprInput.setSelectionRange(caret, caret);
    updateCalcPreview('preview');
  }

  function backspaceCalc() {
    if (!exprInput) return;
    state.justEvaluated = false;
    const start = exprInput.selectionStart ?? exprInput.value.length;
    const end = exprInput.selectionEnd ?? exprInput.value.length;
    if (start !== end) {
      exprInput.value = exprInput.value.slice(0, start) + exprInput.value.slice(end);
      exprInput.setSelectionRange(start, start);
    } else if (start > 0) {
      // Remove trailing spaces around operators cleanly
      let delStart = start - 1;
      if (exprInput.value[delStart] === ' ' && delStart > 0) {
        delStart = Math.max(0, delStart - 2);
      }
      exprInput.value = exprInput.value.slice(0, delStart) + exprInput.value.slice(start);
      exprInput.setSelectionRange(delStart, delStart);
    }
    exprInput.focus();
    updateCalcPreview('preview');
  }

  function clearCalc() {
    if (!exprInput) return;
    exprInput.value = '';
    state.justEvaluated = false;
    exprInput.focus();
    updateCalcPreview('preview');
  }

  function toggleCalcNegate() {
    if (!exprInput) return;
    const val = exprInput.value.trim();
    if (!val) {
      insertCalcText('-');
      return;
    }
    if (val.startsWith('-(') && val.endsWith(')')) {
      exprInput.value = val.slice(2, -1);
    } else if (val.startsWith('-') && !/[+\-*/×÷]/.test(val.slice(1))) {
      exprInput.value = val.slice(1);
    } else if (/^[\d.]+$/.test(val)) {
      exprInput.value = `-${val}`;
    } else {
      exprInput.value = `-(${val})`;
    }
    state.justEvaluated = false;
    updateCalcPreview('preview');
  }

  function commitCalculation() {
    if (!exprInput) return;
    const expr = exprInput.value.trim();
    if (!expr) return;
    const res = evaluateExpression(expr, { angleMode: state.angleMode, ans: state.ans });
    if (!res.ok) {
      updateCalcPreview('strict', res);
      return;
    }

    state.ans = res.value;
    state.justEvaluated = true;
    state.tape = pushTapeEntry(state.tape, {
      expr,
      value: res.value,
      formatted: res.formatted,
      angleMode: state.angleMode,
      ts: Date.now(),
    });
    updateAngleUi();
    updateCalcPreview('strict', res);
    renderTape();
    persist();
  }

  if (exprInput) {
    exprInput.addEventListener('input', () => {
      state.justEvaluated = false;
      updateCalcPreview('preview');
    });
    exprInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === '=') {
        if (isImeEvent(event)) return;
        event.preventDefault();
        commitCalculation();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        clearCalc();
      }
    });
  }

  for (const btn of document.querySelectorAll('#panel-calc [data-insert]')) {
    btn.addEventListener('click', () => insertCalcText(btn.dataset.insert));
  }
  for (const btn of document.querySelectorAll('#panel-calc [data-action]')) {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      if (action === 'clear') clearCalc();
      else if (action === 'backspace') backspaceCalc();
      else if (action === 'negate') toggleCalcNegate();
      else if (action === 'evaluate') commitCalculation();
    });
  }

  for (const btn of document.querySelectorAll('[data-angle]')) {
    btn.addEventListener('click', () => {
      state.angleMode = btn.dataset.angle === 'RAD' ? 'RAD' : 'DEG';
      updateAngleUi();
      updateCalcPreview('preview');
      persist();
    });
  }

  if (btnCalcCopy) {
    btnCalcCopy.addEventListener('click', () => {
      const expr = exprInput ? exprInput.value.trim() : '';
      if (expr && displayedValue === null) return showToast('请先完成算式');
      const num = displayedValue ?? state.ans;
      const raw = formatSmartNumber(num, { maxDecimals: 10, grouping: false });
      copyText(raw, `已复制结果 ${raw}`);
    });
  }

  if (btnTapeClear) {
    btnTapeClear.addEventListener('click', () => {
      if (!state.tape.length) {
        showToast('历史纸带已为空');
        return;
      }
      const prevTape = state.tape.slice();
      state.tape = [];
      renderTape();
      persist();
      showUndoToast(`已清空 ${prevTape.length} 条历史纸带`, () => {
        state.tape = prevTape;
        renderTape();
        persist();
        showToast('已恢复历史纸带');
      });
    });
  }

  document.getElementById('btn-tape-markdeck')?.addEventListener('click', () => {
    if (!state.tape.length) return showToast('历史纸带为空，请先计算几笔算式');
    const lines = [
      '# 计算纸带汇总',
      '',
      '| 算式 | 结果 |',
      '| --- | ---: |',
      ...state.tape.map((item) => `| \`${item.expr}\` | **${item.formatted}** |`),
    ];
    if (handoffSend('mark-deck', { title: '全能换算器计算纸带', content: lines.join('\n') })) {
      window.location.href = '../mark-deck/';
    } else {
      showToast('当前环境禁止会话传递');
    }
  });

  for (const sampleBtn of document.querySelectorAll('[data-sample-expr]')) {
    sampleBtn.addEventListener('click', () => {
      if (!exprInput) return;
      exprInput.value = sampleBtn.dataset.sampleExpr;
      state.justEvaluated = false;
      updateCalcPreview('preview');
      commitCalculation();
    });
  }

  // Global keyboard shortcuts (Alt+1..4 for tabs, direct typing on Calculator tab)
  document.addEventListener('keydown', (event) => {
    if (helpDialog && helpDialog.open) return;
    if (isImeEvent(event)) return;

    if (event.altKey && !event.ctrlKey && !event.metaKey) {
      const tabIndex = ['1', '2', '3', '4'].indexOf(event.key);
      if (tabIndex >= 0) {
        event.preventDefault();
        activateTab(TAB_IDS[tabIndex]);
        return;
      }
    }

    if (state.activeTab !== 'calc') return;
    const active = document.activeElement;
    if (active === exprInput) return;
    const focusTarget = active || event.target;
    if (
      focusTarget
      && (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(focusTarget.tagName || '') || focusTarget.isContentEditable)
    ) {
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (/^[0-9.()^%!]$/.test(event.key)) {
      event.preventDefault();
      insertCalcText(event.key);
    } else if (event.key === '+') {
      event.preventDefault();
      insertCalcText(' + ');
    } else if (event.key === '-') {
      event.preventDefault();
      insertCalcText(' - ');
    } else if (event.key === '*') {
      event.preventDefault();
      insertCalcText(' × ');
    } else if (event.key === '/') {
      event.preventDefault();
      insertCalcText(' ÷ ');
    } else if (event.key === 'Enter' || event.key === '=') {
      event.preventDefault();
      commitCalculation();
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      backspaceCalc();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      clearCalc();
    }
  });

  // ==================== TAB 2: 10-CATEGORY MULTI-UNIT CONVERTER ====================
  const unitCatBar = document.getElementById('unit-cat-bar');
  const unitSourceBadge = document.getElementById('unit-source-badge');
  const unitValueInput = document.getElementById('unit-value-input');
  const unitPresetsBar = document.getElementById('unit-presets-bar');
  const unitCardsGrid = document.getElementById('unit-cards-grid');
  const unitHintBar = document.getElementById('unit-hint-bar');
  const unitDataModeWrap = document.getElementById('unit-data-mode-wrap');
  const btnUnitNegate = document.getElementById('btn-unit-negate');
  const btnUnitClear = document.getElementById('btn-unit-clear');

  function renderUnitCategoryBar() {
    if (!unitCatBar) return;
    const btns = UNIT_CATEGORIES.map((cat) => {
      const btn = createEl('button', 'unit-cat-btn');
      btn.type = 'button';
      btn.dataset.unitCat = cat.id;
      btn.setAttribute('aria-pressed', cat.id === state.unitCategoryId ? 'true' : 'false');
      const iconPath = CAT_ICON_PATHS[cat.id];
      if (iconPath) btn.appendChild(createSvgIcon(iconPath));
      btn.appendChild(createEl('span', '', cat.name));
      btn.addEventListener('click', () => selectUnitCategory(cat.id));
      return btn;
    });
    unitCatBar.replaceChildren(...btns);
  }

  function renderUnitPresets(category) {
    if (!unitPresetsBar) return;
    const chips = category.presets.map((preset) => {
      const btn = createEl('button', 'chip-btn mono-val', preset.label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        state.unitSourceId = preset.unit;
        state.unitInputText = String(preset.value);
        if (unitValueInput) unitValueInput.value = state.unitInputText;
        renderUnitConversion();
      });
      return btn;
    });
    unitPresetsBar.replaceChildren(...chips);
  }

  function selectUnitCategory(categoryId) {
    const category = getUnitCategory(categoryId) || UNIT_CATEGORIES[0];
    state.unitCategoryId = category.id;
    state.unitSourceId = category.defaultUnit;
    state.unitInputText = String(category.defaultValue);
    if (unitValueInput) unitValueInput.value = state.unitInputText;

    for (const btn of unitCatBar ? unitCatBar.querySelectorAll('[data-unit-cat]') : []) {
      btn.setAttribute('aria-pressed', btn.dataset.unitCat === category.id ? 'true' : 'false');
    }
    if (unitDataModeWrap) {
      unitDataModeWrap.hidden = !category.supportsBinaryToggle;
    }
    renderUnitPresets(category);
    renderUnitConversion();
    persist();
  }

  sendToUnits.onclick = () => {
    if (!Number.isFinite(displayedValue)) return;
    state.unitInputText = String(displayedValue);
    unitValueInput.value = state.unitInputText;
    activateTab('units', { focusTab: true });
    document.querySelector('#panel-units .mobile-pages button')?.click();
    renderUnitConversion();
    unitValueInput.scrollIntoView({ block: 'nearest' });
  };
  const from = document.getElementById('unit-from');
  const to = document.getElementById('unit-to');
  const swap = document.getElementById('unit-swap');
  const output = document.getElementById('pair-result');
  function renderPair(category, source, items) {
    if (from.dataset.category !== category.id) {
      from.dataset.category = category.id;
      for (const menu of [from, to]) {
        menu.replaceChildren(...category.units.map(unit => new Option(unit.name + ' (' + unit.symbol + ')', unit.id)));
      }
    }
    if (to.value === source.id) {
      to.value = from.value !== source.id ? from.value : items.find(item => !item.isSource).id;
    }
    from.value = source.id;
    const target = items.find(item => item.id === to.value);
    const usable = Number.isFinite(target.value) && !!target.rawFormatted;
    output.disabled = swap.disabled = !usable;
    output.textContent = usable ? target.formatted + ' ' + target.symbol + '  ·  复制' : '请输入有效数值';
    output.onclick = () => copyText(target.rawFormatted, '已复制 ' + target.symbol + ' 换算结果');
    swap.onclick = () => {
      state.unitSourceId = target.id;
      unitValueInput.value = state.unitInputText = target.rawFormatted;
      renderUnitConversion();
    };
  }
  from.onchange = () => {
    if (from.value === to.value) to.value = state.unitSourceId;
    state.unitSourceId = from.value;
    renderUnitConversion();
  };
  to.onchange = () => {
    if (to.value === from.value) {
      to.value = to.dataset.previous;
      if (!swap.disabled) swap.click();
    } else renderUnitConversion();
  };

  function renderUnitConversion() {
    const category = getUnitCategory(state.unitCategoryId) || UNIT_CATEGORIES[0];
    const sourceUnit = category.units.find((u) => u.id === state.unitSourceId) || category.units[0];
    state.unitSourceId = sourceUnit.id;

    if (unitSourceBadge) {
      unitSourceBadge.textContent = `${sourceUnit.name} (${sourceUnit.symbol})`;
    }

    const numericVal = parseUnitInput(state.unitInputText);
    const invalid = !!state.unitInputText.trim() && !Number.isFinite(numericVal);
    unitValueInput.setAttribute('aria-invalid', String(invalid));
    const result = convertAllUnits(category.id, sourceUnit.id, numericVal, { binaryData: state.binaryData });

    if (unitHintBar) {
      unitHintBar.classList.toggle('is-warn', invalid || result.belowAbsoluteZero);
      if (invalid) {
        unitHintBar.textContent = '请用小数点表示小数，逗号仅用于每三位分组，例如 1,234.56。';
      } else if (result.belowAbsoluteZero) {
        unitHintBar.textContent = '提示：当前温度低于绝对零度（-273.15 °C / 0 K），结果仅供数学参考。';
      } else if (category.id === 'data') {
        unitHintBar.textContent = state.binaryData
          ? '当前使用 1024 二进制（操作系统/内存标准）；切换为 1000 十进制可对照硬盘厂商标称容量。'
          : '当前使用 1000 十进制（硬盘/网络厂商标称标准）；切换为 1024 可对照系统显示容量。';
      } else {
        unitHintBar.textContent = '点击卡片数值即可一键复制；点击卡片右上角「设为基准」即可切换输入单位。';
      }
    }

    renderPair(category, sourceUnit, result.items);
    to.dataset.previous = to.value;
    if (!unitCardsGrid) return;
    const cards = result.items.map((item) => {
      const card = createEl('div', `unit-card${item.isSource ? ' is-source' : ''}`);

      const top = createEl('div', 'unit-card-top');
      top.appendChild(createEl('span', 'unit-card-name', item.name));

      const pinBtn = createEl('button', 'unit-pin-btn', item.isSource ? '当前基准' : '设为基准');
      pinBtn.type = 'button';
      pinBtn.addEventListener('click', () => {
        state.unitSourceId = item.id;
        if (item.rawFormatted) {
          state.unitInputText = item.rawFormatted;
          if (unitValueInput) unitValueInput.value = item.rawFormatted;
        }
        renderUnitConversion();
        if (unitValueInput) {
          unitValueInput.focus();
          unitValueInput.select();
        }
      });
      top.appendChild(pinBtn);

      const copyArea = createEl('button', 'unit-copy-area');
      copyArea.type = 'button';
      copyArea.disabled = !item.rawFormatted;
      copyArea.setAttribute('aria-label', `复制 ${item.name} 换算结果 ${item.formatted} ${item.symbol}`);
      copyArea.append(
        createEl('span', 'unit-card-val mono-val', item.formatted),
        createEl('span', 'unit-card-sym mono-val', item.symbol),
      );
      copyArea.addEventListener('click', () => {
        if (!item.rawFormatted) return;
        copyText(item.rawFormatted, `已复制 ${item.formatted} ${item.symbol}`);
      });

      card.append(top, copyArea);
      return card;
    });

    unitCardsGrid.replaceChildren(...cards);
  }

  if (unitValueInput) {
    unitValueInput.addEventListener('input', () => {
      state.unitInputText = unitValueInput.value;
      renderUnitConversion();
    });
  }

  if (btnUnitNegate) {
    btnUnitNegate.addEventListener('click', () => {
      const t = state.unitInputText.normalize('NFKC').trim().replace(/^−/, '-').replace(/^[+]/, '');
      state.unitInputText = t.startsWith('-') ? t.slice(1) : (t ? `-${t}` : '-');
      if (unitValueInput) unitValueInput.value = state.unitInputText;
      renderUnitConversion();
    });
  }

  if (btnUnitClear) {
    btnUnitClear.addEventListener('click', () => {
      state.unitInputText = '';
      if (unitValueInput) {
        unitValueInput.value = '';
        unitValueInput.focus();
      }
      renderUnitConversion();
    });
  }

  for (const binBtn of document.querySelectorAll('[data-binary]')) {
    binBtn.addEventListener('click', () => {
      state.binaryData = binBtn.dataset.binary === 'true';
      for (const b of document.querySelectorAll('[data-binary]')) {
        b.setAttribute('aria-pressed', (b.dataset.binary === 'true') === state.binaryData ? 'true' : 'false');
      }
      renderUnitConversion();
      persist();
    });
  }

  // ==================== TAB 3: LOAN, COMPOUND & DISCOUNT STUDIO ====================
  const finSubButtons = [...document.querySelectorAll('[data-fin-mode]')];
  const finPanels = {
    mortgage: document.getElementById('fin-panel-mortgage'),
    compound: document.getElementById('fin-panel-compound'),
    discount: document.getElementById('fin-panel-discount'),
  };

  function switchFinanceMode(mode, save = true) {
    if (!finPanels[mode]) return;
    state.financeMode = mode;
    for (const btn of finSubButtons) {
      btn.setAttribute('aria-pressed', btn.dataset.finMode === mode ? 'true' : 'false');
    }
    for (const [key, panel] of Object.entries(finPanels)) {
      if (panel) panel.hidden = key !== mode;
    }
    if (save) persist();
  }

  for (const btn of finSubButtons) {
    btn.addEventListener('click', () => switchFinanceMode(btn.dataset.finMode));
  }

  function updateSliderProgress(slider) {
    if (!slider) return;
    const min = Number(slider.min) || 0;
    const max = Number(slider.max) || 100;
    const val = Number(slider.value) || 0;
    const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
    slider.style.setProperty('--progress', `${pct.toFixed(1)}%`);
  }

  function bindSliderPair(rangeId, numId, onChange) {
    const rangeEl = document.getElementById(rangeId);
    const numEl = document.getElementById(numId);
    if (!rangeEl || !numEl) return;
    updateSliderProgress(rangeEl);

    rangeEl.addEventListener('input', () => {
      numEl.value = rangeEl.value;
      updateSliderProgress(rangeEl);
      onChange();
    });
    numEl.addEventListener('input', () => {
      const n = Number(numEl.value);
      if (Number.isFinite(n)) {
        const clamped = Math.max(Number(rangeEl.min), Math.min(Number(rangeEl.max), n));
        rangeEl.value = String(clamped);
        updateSliderProgress(rangeEl);
      }
      onChange();
    });
  }

  // --- 3A. Mortgage Comparison ---
  const loanWanInput = document.getElementById('loan-wan-input');
  const loanYearsInput = document.getElementById('loan-years-input');
  const loanRateInput = document.getElementById('loan-rate-input');
  const loanRateRange = document.getElementById('loan-rate-range');
  const mortgageTable = document.getElementById('mortgage-table');
  const mortgageThead = document.getElementById('mortgage-thead');
  const mortgageTbody = document.getElementById('mortgage-tbody');

  function renderMortgage() {
    const loanWan = Math.max(0, Number(loanWanInput?.value) || 0);
    const years = Math.max(1, Math.min(30, Math.round(Number(loanYearsInput?.value) || 1)));
    const annualRatePercent = Math.max(0, Math.min(20, Number(loanRateInput?.value) || 0));

    const res = calcMortgageComparison({ loanWan, years, annualRatePercent });
    const ei = res.equalInstallment;
    const ep = res.equalPrincipal;
    const cmp = res.comparison;

    setText('ei-monthly', formatCurrencyCNY(ei.monthlyPayment));
    setText('ei-interest', formatWanYuan(ei.totalInterest));
    setText('ei-total', formatWanYuan(ei.totalPayment));
    setText('ei-months', `${res.totalMonths} 期`);
    setText('ei-p-pct', `${ei.principalSharePct.toFixed(1)}%`);
    setText('ei-i-pct', `${ei.interestSharePct.toFixed(1)}%`);

    setText('ep-first-month', formatCurrencyCNY(ep.firstMonthPayment));
    setText('ep-decrease', `${formatCurrencyCNY(ep.monthlyDecrease)} / 月`);
    setText('ep-last-month', formatCurrencyCNY(ep.lastMonthPayment));
    setText('ep-interest', formatWanYuan(ep.totalInterest));
    setText('ep-total', formatWanYuan(ep.totalPayment));
    setText('ep-p-pct', `${ep.principalSharePct.toFixed(1)}%`);
    setText('ep-i-pct', `${ep.interestSharePct.toFixed(1)}%`);

    const setWidth = (id, pct) => {
      const el = document.getElementById(id);
      if (el) el.style.width = `${Math.max(0, Math.min(100, pct)).toFixed(2)}%`;
    };
    setWidth('ei-bar-principal', ei.principalSharePct);
    setWidth('ei-bar-interest', ei.interestSharePct);
    setWidth('ep-bar-principal', ep.principalSharePct);
    setWidth('ep-bar-interest', ep.interestSharePct);

    if (annualRatePercent === 0) {
      setText('mortgage-savings-text', '当前为 0% 免息贷款，两种还款方式总利息均为 ¥0.00，月供完全相同');
      setText('mortgage-crossover-text', `每月均还 ${formatCurrencyCNY(ei.monthlyPayment)}`);
    } else {
      setText(
        'mortgage-savings-text',
        `等额本金比等额本息累计少付利息 ${formatWanYuan(cmp.interestSavedByPrincipal)}`,
      );
      const crossYr = cmp.crossoverMonth ? Math.floor((cmp.crossoverMonth - 1) / 12) + 1 : null;
      const crossMo = cmp.crossoverMonth ? ((cmp.crossoverMonth - 1) % 12) + 1 : null;
      const crossNote = crossYr ? ` · 第 ${crossYr} 年第 ${crossMo} 月起月供反超省心` : '';
      setText('mortgage-crossover-text', `首月多还 ${formatCurrencyCNY(cmp.firstMonthDiff)}${crossNote}`);
    }

    state.lastMortgageRes = res;
    renderMortgageTable(res);
  }

  document.getElementById('btn-mortgage-chart')?.addEventListener('click', () => {
    const res = state.lastMortgageRes;
    if (!res?.comparison?.combinedYearly?.length) return showToast('请先计算房贷方案');
    const lines = [
      '年份,等额本息年还(元),等额本金年还(元),等额本息年利息(元),等额本金年利息(元)',
      ...res.comparison.combinedYearly.map((r) => [
        `第${r.year}年`,
        Math.round(r.eiPayment),
        Math.round(r.epPayment),
        Math.round(r.eiInterest),
        Math.round(r.epInterest),
      ].join(',')),
    ];
    if (handoffSend('chart-craft', {
      title: `房贷年度对比 (${loanWanInput?.value || 100}万 · ${loanYearsInput?.value || 30}年)`,
      raw: lines.join('\n'),
    })) {
      window.location.href = '../chart-craft/';
    } else {
      showToast('当前环境禁止会话传递');
    }
  });

  function renderMortgageTable(res) {
    if (!mortgageTable || !mortgageThead || !mortgageTbody) return;

    let headers = [];
    let rows = [];

    if (state.scheduleView === 'ei') {
      headers = ['年份', '当年还款总额', '偿还本金', '支付利息', '年末剩余本金'];
      rows = res.equalInstallment.yearlySchedule.map((r) => [
        `第 ${r.year} 年`,
        formatCurrencyCNY(r.payment),
        formatCurrencyCNY(r.principalPaid),
        formatCurrencyCNY(r.interestPaid),
        formatCurrencyCNY(r.remainingPrincipal),
      ]);
    } else if (state.scheduleView === 'ep') {
      headers = ['年份', '首月 / 末月月供', '当年还款总额', '支付利息', '年末剩余本金'];
      rows = res.equalPrincipal.yearlySchedule.map((r) => [
        `第 ${r.year} 年`,
        `${formatCurrencyCNY(r.firstMonthInYear, 0)} → ${formatCurrencyCNY(r.lastMonthInYear, 0)}`,
        formatCurrencyCNY(r.payment),
        formatCurrencyCNY(r.interestPaid),
        formatCurrencyCNY(r.remainingPrincipal),
      ]);
    } else {
      headers = ['年份', '本息年还', '本息利息', '本金年还', '本金利息', '当年差额'];
      rows = res.comparison.combinedYearly.map((r) => {
        const diff = r.epPayment - r.eiPayment;
        const sign = diff >= 0 ? '+' : '';
        return [
          `第 ${r.year} 年`,
          formatCurrencyCNY(r.eiPayment, 0),
          formatCurrencyCNY(r.eiInterest, 0),
          formatCurrencyCNY(r.epPayment, 0),
          formatCurrencyCNY(r.epInterest, 0),
          `${sign}${formatCurrencyCNY(diff, 0)}`,
        ];
      });
    }

    // Bind responsive mobile stacked card labels via CSS custom properties
    for (let i = 1; i < headers.length; i += 1) {
      mortgageTable.style.setProperty(`--label-${i + 1}`, JSON.stringify(headers[i]));
    }

    const headRow = document.createElement('tr');
    for (const label of headers) {
      const th = createEl('th', '', label);
      th.scope = 'col';
      headRow.appendChild(th);
    }
    mortgageThead.replaceChildren(headRow);

    const bodyRows = rows.map((cells) => {
      const tr = document.createElement('tr');
      cells.forEach((cellVal, idx) => {
        if (idx === 0) {
          const th = createEl('th', '', cellVal);
          th.scope = 'row';
          tr.appendChild(th);
        } else {
          tr.appendChild(createEl('td', '', cellVal));
        }
      });
      return tr;
    });
    mortgageTbody.replaceChildren(...bodyRows);
  }

  bindSliderPair('loan-wan-range', 'loan-wan-input', renderMortgage);
  bindSliderPair('loan-years-range', 'loan-years-input', renderMortgage);
  bindSliderPair('loan-rate-range', 'loan-rate-input', renderMortgage);

  for (const rateBtn of document.querySelectorAll('[data-rate-preset]')) {
    rateBtn.addEventListener('click', () => {
      const r = rateBtn.dataset.ratePreset;
      if (loanRateInput) loanRateInput.value = r;
      if (loanRateRange) {
        loanRateRange.value = r;
        updateSliderProgress(loanRateRange);
      }
      renderMortgage();
    });
  }

  for (const schedBtn of document.querySelectorAll('[data-sched-view]')) {
    schedBtn.addEventListener('click', () => {
      state.scheduleView = schedBtn.dataset.schedView;
      for (const b of document.querySelectorAll('[data-sched-view]')) {
        b.setAttribute('aria-pressed', b.dataset.schedView === state.scheduleView ? 'true' : 'false');
      }
      renderMortgage();
    });
  }

  // --- 3B. Compound Interest Growth ---
  const compInitialInput = document.getElementById('comp-initial-input');
  const compMonthlyInput = document.getElementById('comp-monthly-input');
  const compRateInput = document.getElementById('comp-rate-input');
  const compYearsInput = document.getElementById('comp-years-input');
  const compoundChartEl = document.getElementById('compound-chart');

  function renderCompound() {
    const res = calcCompoundGrowth({
      initial: Number(compInitialInput?.value) || 0,
      monthlyDeposit: Number(compMonthlyInput?.value) || 0,
      annualRatePercent: Number(compRateInput?.value) || 0,
      years: Number(compYearsInput?.value) || 1,
    });
    state.lastCompoundRes = res;

    setText('comp-final-wealth', formatCurrencyCNY(res.finalWealth, 0));
    setText('comp-total-principal', formatCurrencyCNY(res.totalPrincipal, 0));
    setText('comp-total-interest', formatCurrencyCNY(res.totalInterest, 0));
    setText('comp-multiple', `${res.multiple.toFixed(2)}×`);
    setText('comp-p-pct', `${res.principalRatioPct.toFixed(1)}%`);
    setText('comp-i-pct', `${res.interestRatioPct.toFixed(1)}%`);

    const pBar = document.getElementById('comp-bar-principal');
    const iBar = document.getElementById('comp-bar-interest');
    if (pBar) pBar.style.width = `${Math.max(0, Math.min(100, res.principalRatioPct)).toFixed(2)}%`;
    if (iBar) iBar.style.width = `${Math.max(0, Math.min(100, res.interestRatioPct)).toFixed(2)}%`;

    if (!compoundChartEl) return;
    const maxVal = Math.max(1, res.finalWealth);
    const cols = res.yearly.map((pt) => {
      const col = createEl('div', 'chart-col');
      col.title = `第 ${pt.year} 年：总资产 ${formatCurrencyCNY(pt.balance, 0)}（本金 ${formatCurrencyCNY(pt.principal, 0)} + 收益 ${formatCurrencyCNY(pt.interest, 0)}）`;

      const barWrap = createEl('div', 'chart-bar-wrap');
      const totalH = Math.max(4, (pt.balance / maxVal) * 100);
      const bar = createEl('div', 'chart-bar');
      bar.style.height = `${totalH.toFixed(1)}%`;

      const pShare = pt.balance > 0 ? (pt.principal / pt.balance) * 100 : 100;
      const segP = createEl('span', 'chart-seg-p');
      segP.style.height = `${Math.max(0, Math.min(100, pShare)).toFixed(1)}%`;
      const segI = createEl('span', 'chart-seg-i');
      segI.style.height = `${Math.max(0, Math.min(100, 100 - pShare)).toFixed(1)}%`;

      bar.append(segP, segI);
      barWrap.appendChild(bar);
      col.append(barWrap, createEl('span', 'chart-year mono-val', `${pt.year}Y`));
      return col;
    });
    compoundChartEl.replaceChildren(...cols);
  }

  document.getElementById('btn-compound-chart')?.addEventListener('click', () => {
    const payload = buildCompoundChartPayload(state.lastCompoundRes);
    if (!payload) return showToast('请先计算定投复利方案');
    if (handoffSend('chart-craft', payload)) {
      window.location.href = '../chart-craft/';
    } else {
      showToast('当前环境禁止会话传递');
    }
  });

  bindSliderPair('comp-initial-range', 'comp-initial-input', renderCompound);
  bindSliderPair('comp-monthly-range', 'comp-monthly-input', renderCompound);
  bindSliderPair('comp-rate-range', 'comp-rate-input', renderCompound);
  bindSliderPair('comp-years-range', 'comp-years-input', renderCompound);

  // --- 3C. Discount / Full Reduction / AA Split ---
  const discPriceInput = document.getElementById('disc-price-input');
  const discFoldInput = document.getElementById('disc-fold-input');
  const discFoldRange = document.getElementById('disc-fold-range');
  const discThreshInput = document.getElementById('disc-thresh-input');
  const discReduceInput = document.getElementById('disc-reduce-input');
  const discStackCheck = document.getElementById('disc-stack-check');
  const discPeopleInput = document.getElementById('disc-people-input');
  const discFeeInput = document.getElementById('disc-fee-input');
  const btnCopyBill = document.getElementById('btn-copy-bill');

  function renderDiscount() {
    const res = calcDiscountSplit({
      originalPrice: Number(discPriceInput?.value) || 0,
      discountFold: Number(discFoldInput?.value) || 10,
      fullThreshold: Number(discThreshInput?.value) || 0,
      fullReduction: Number(discReduceInput?.value) || 0,
      stackReduction: Boolean(discStackCheck?.checked),
      serviceFeePercent: Number(discFeeInput?.value) || 0,
      peopleCount: Number(discPeopleInput?.value) || 1,
    });
    state.lastDiscountResult = res;

    setText('disc-per-person', formatCurrencyCNY(res.perPerson));
    setText('disc-people-tag', `共 ${res.peopleCount} 人均摊`);
    setText('disc-final-total', formatCurrencyCNY(res.finalTotal));
    setText('disc-effective-fold', res.effectiveFold >= 9.99 ? '无折扣（原价）' : `综合约 ${res.effectiveFold.toFixed(2)} 折`);
    setText('disc-orig-show', formatCurrencyCNY(res.originalPrice));
    setText('disc-after-fold', formatCurrencyCNY(res.afterDiscount));
    setText('disc-reduction-show', `-${formatCurrencyCNY(res.reductionApplied)}`);
    setText('disc-fee-show', formatCurrencyCNY(res.serviceFee));
    setText('disc-saved-show', formatCurrencyCNY(res.savedAmount));
  }

  bindSliderPair('disc-fold-range', 'disc-fold-input', renderDiscount);
  bindSliderPair('disc-people-range', 'disc-people-input', renderDiscount);
  bindSliderPair('disc-fee-range', 'disc-fee-input', renderDiscount);

  for (const el of [discPriceInput, discThreshInput, discReduceInput, discStackCheck]) {
    if (el) el.addEventListener('input', renderDiscount);
    if (el && el.type === 'checkbox') el.addEventListener('change', renderDiscount);
  }

  for (const foldBtn of document.querySelectorAll('[data-fold-preset]')) {
    foldBtn.addEventListener('click', () => {
      const f = foldBtn.dataset.foldPreset;
      if (discFoldInput) discFoldInput.value = f;
      if (discFoldRange) {
        discFoldRange.value = f;
        updateSliderProgress(discFoldRange);
      }
      renderDiscount();
    });
  }

  if (btnCopyBill) {
    btnCopyBill.addEventListener('click', () => {
      const r = state.lastDiscountResult;
      if (!r) return;
      const lines = [
        '【AA 聚餐 / 折扣结算单】',
        `消费原价：${formatCurrencyCNY(r.originalPrice)}`,
        `折后小计（${r.discountFold}折）：${formatCurrencyCNY(r.afterDiscount)}`,
        r.reductionApplied > 0 ? `满减优惠：-${formatCurrencyCNY(r.reductionApplied)}` : null,
        r.serviceFee > 0 ? `服务费：${formatCurrencyCNY(r.serviceFee)}` : null,
        `实付总额：${formatCurrencyCNY(r.finalTotal)}（共省 ${formatCurrencyCNY(r.savedAmount)}）`,
        `AA 分摊（${r.peopleCount}人）：每人 ${formatCurrencyCNY(r.perPerson)}`,
      ].filter(Boolean);
      copyText(lines.join('\n'), '已复制 AA 结算账单');
    });
  }

  // ==================== TAB 4: DATE, WORKDAY & WORLD CLOCK ====================
  const dateStartInput = document.getElementById('date-start');
  const dateEndInput = document.getElementById('date-end');
  const dateStartWk = document.getElementById('date-start-wk');
  const dateEndWk = document.getElementById('date-end-wk');
  const btnDateSwap = document.getElementById('btn-date-swap');

  const dateOffsetBase = document.getElementById('date-offset-base');
  const dateOffsetCount = document.getElementById('date-offset-count');
  const btnOffsetToday = document.getElementById('btn-offset-today');
  const btnCopyTargetDate = document.getElementById('btn-copy-target-date');

  const todayIso = getTodayLocalIso();
  const plus30 = addDaysToDate(todayIso, 30);
  if (dateStartInput && !dateStartInput.value) dateStartInput.value = todayIso;
  if (dateEndInput && !dateEndInput.value) dateEndInput.value = plus30.ok ? plus30.dateIso : todayIso;
  if (dateOffsetBase && !dateOffsetBase.value) dateOffsetBase.value = todayIso;

  function renderDateDiff() {
    if (!dateStartInput || !dateEndInput) return;
    const res = calcDateDiff(dateStartInput.value, dateEndInput.value);
    if (!res.ok) {
      if (dateStartWk) dateStartWk.textContent = '';
      if (dateEndWk) dateEndWk.textContent = '';
      for (const id of ['diff-days-val', 'diff-workdays-val', 'diff-weeks-val', 'diff-ymd-val']) {
        setText(id, '—');
      }
      setText('diff-dir-note', res.error);
      setText('diff-weekend-note', '');
      setText('diff-approx-note', '');
      return;
    }

    if (dateStartWk) dateStartWk.textContent = res.startWeekday;
    if (dateEndWk) dateEndWk.textContent = res.endWeekday;

    setText('diff-days-val', `${formatSmartNumber(res.absDays, { maxDecimals: 0, grouping: true })} 天`);
    if (res.direction === 0) setText('diff-dir-note', '同一天');
    else if (res.direction > 0) setText('diff-dir-note', '目标日期在起始日之后（正数倒计时）');
    else setText('diff-dir-note', '目标日期早于起始日（已过去天数）');

    setText('diff-workdays-val', `${formatSmartNumber(res.workdays, { maxDecimals: 0, grouping: true })} 天`);
    setText('diff-weekend-note', `含首尾工作日 ${res.inclusiveWorkdays} 天 · 周末 ${res.weekendDays} 天`);

    setText('diff-weeks-val', `${res.weeks} 周 ${res.remDays} 天`);
    const span = res.calendarSpan;
    setText('diff-ymd-val', `${span.years} 年 ${span.months} 月 ${span.days} 天`);
    setText('diff-approx-note', `约 ${res.approxMonths.toFixed(1)} 个月 / ${res.approxYears.toFixed(2)} 年`);
  }

  function renderDateOffset() {
    if (!dateOffsetBase || !dateOffsetCount) return;
    const count = dateOffsetCount.valueAsNumber;
    const signed = state.offsetDir * count;
    const offset = state.offsetMode === 'workday' ? addWorkdaysToDate : addDaysToDate;
    const res = Number.isInteger(count) && dateOffsetCount.validity.valid
      ? offset(dateOffsetBase.value, signed)
      : { ok: false, error: '请输入 0 至 36500 之间的整数天数' };

    state.lastTargetDateIso = res.ok ? res.dateIso : '';
    if (btnCopyTargetDate) btnCopyTargetDate.disabled = !res.ok;
    if (!res.ok) {
      setText('offset-result-date', '—');
      setText('offset-result-weekday', '');
      setText('offset-result-meta', res.error);
      return;
    }
    const mm = String(res.month).padStart(2, '0');
    const dd = String(res.day).padStart(2, '0');

    setText('offset-result-date', `${res.year} 年 ${mm} 月 ${dd} 日`);
    setText('offset-result-weekday', `${res.weekdayLabel}${res.isWeekend ? ' · 周末' : ' · 工作日'}`);
    setText('offset-result-meta', state.offsetMode === 'workday'
      ? `相当于跨过 ${Math.abs(res.naturalDaysSpan)} 个自然日（${res.dateIso}）`
      : `区间包含 ${res.workdaysInSpan} 个工作日（${res.dateIso}）`);
  }

  if (dateStartInput) dateStartInput.addEventListener('input', renderDateDiff);
  if (dateEndInput) dateEndInput.addEventListener('input', renderDateDiff);
  if (btnDateSwap) {
    btnDateSwap.addEventListener('click', () => {
      if (!dateStartInput || !dateEndInput) return;
      const tmp = dateStartInput.value;
      dateStartInput.value = dateEndInput.value;
      dateEndInput.value = tmp;
      renderDateDiff();
    });
  }

  for (const presetBtn of document.querySelectorAll('[data-date-preset]')) {
    presetBtn.addEventListener('click', () => {
      if (!dateStartInput || !dateEndInput) return;
      const base = getTodayLocalIso();
      const [yr, mo] = base.split('-').map(Number);
      const kind = presetBtn.dataset.datePreset;
      if (kind === 'year-end') {
        dateStartInput.value = base;
        dateEndInput.value = `${yr}-12-31`;
      } else if (kind === 'plus-30') {
        dateStartInput.value = base;
        const target = addDaysToDate(base, 30);
        if (target.ok) dateEndInput.value = target.dateIso;
      } else if (kind === 'plus-100') {
        dateStartInput.value = base;
        const target = addDaysToDate(base, 100);
        if (target.ok) dateEndInput.value = target.dateIso;
      } else if (kind === 'month-span') {
        const lastDay = new Date(Date.UTC(yr, mo, 0));
        dateStartInput.value = `${String(yr).padStart(4, '0')}-${String(mo).padStart(2, '0')}-01`;
        dateEndInput.value = formatIsoDate(lastDay);
      }
      renderDateDiff();
    });
  }

  if (dateOffsetBase) dateOffsetBase.addEventListener('input', renderDateOffset);
  if (dateOffsetCount) dateOffsetCount.addEventListener('input', renderDateOffset);
  if (btnOffsetToday) {
    btnOffsetToday.addEventListener('click', () => {
      if (dateOffsetBase) dateOffsetBase.value = getTodayLocalIso();
      renderDateOffset();
    });
  }

  for (const dirBtn of document.querySelectorAll('[data-offset-dir]')) {
    dirBtn.addEventListener('click', () => {
      state.offsetDir = Number(dirBtn.dataset.offsetDir) < 0 ? -1 : 1;
      for (const b of document.querySelectorAll('[data-offset-dir]')) {
        b.setAttribute('aria-pressed', Number(b.dataset.offsetDir) === state.offsetDir ? 'true' : 'false');
      }
      renderDateOffset();
    });
  }

  for (const modeBtn of document.querySelectorAll('[data-offset-mode]')) {
    modeBtn.addEventListener('click', () => {
      state.offsetMode = modeBtn.dataset.offsetMode === 'workday' ? 'workday' : 'natural';
      for (const b of document.querySelectorAll('[data-offset-mode]')) {
        b.setAttribute('aria-pressed', b.dataset.offsetMode === state.offsetMode ? 'true' : 'false');
      }
      renderDateOffset();
    });
  }

  for (const stepBtn of document.querySelectorAll('[data-step-preset]')) {
    stepBtn.addEventListener('click', () => {
      if (dateOffsetCount) dateOffsetCount.value = stepBtn.dataset.stepPreset;
      renderDateOffset();
    });
  }

  if (btnCopyTargetDate) {
    btnCopyTargetDate.addEventListener('click', () => {
      if (state.lastTargetDateIso) {
        copyText(state.lastTargetDateIso, `已复制日期 ${state.lastTargetDateIso}`);
      }
    });
  }

  // --- World Timezone Clock Matrix ---
  const worldClockGrid = document.getElementById('world-clock-grid');
  const utcLivePill = document.getElementById('utc-live-pill');

  function renderWorldClocks() {
    const now = new Date();
    if (utcLivePill) {
      const hh = String(now.getUTCHours()).padStart(2, '0');
      const mm = String(now.getUTCMinutes()).padStart(2, '0');
      const ss = String(now.getUTCSeconds()).padStart(2, '0');
      utcLivePill.textContent = `UTC ${hh}:${mm}:${ss}`;
    }
    if (!worldClockGrid) return;

    const cards = WORLD_TIMEZONES.map((tz) => {
      const snap = formatTimezoneSnapshot(now, tz);
      const card = createEl('div', `tz-card${tz.id === 'beijing' ? ' is-ref' : ''}`);

      const top = createEl('div', 'tz-top');
      const nameWrap = createEl('div');
      nameWrap.append(
        createEl('span', 'tz-city', snap.city),
        createEl('span', 'tz-en', snap.enCity),
      );
      top.append(nameWrap, createEl('span', 'tz-offset mono-val', snap.offsetLabel));

      const timeRow = createEl('div', 'tz-time-row mono-val');
      timeRow.append(
        createEl('span', 'tz-hm', snap.hm),
        createEl('span', 'tz-sec', `:${snap.sec}`),
      );

      const foot = createEl('div', 'tz-foot');
      foot.append(
        createEl('span', '', `${snap.dateDisplay} ${snap.weekday} · ${snap.dayDeltaLabel}`),
        createEl(
          'span',
          `tz-solar ${snap.isDaytime ? 'tz-solar-day' : 'tz-solar-night'}`,
          snap.isDaytime ? '☀ 白昼' : '☾ 夜晚',
        ),
      );

      card.append(top, timeRow, foot);
      return card;
    });

    worldClockGrid.replaceChildren(...cards);
  }

  let worldClockTimerId = 0;

  function stopWorldClockTimer() {
    if (worldClockTimerId) {
      window.clearInterval(worldClockTimerId);
      worldClockTimerId = 0;
    }
  }

  syncWorldClockTimer = () => {
    const shouldRun = state.activeTab === 'date' && !document.hidden;
    if (shouldRun) {
      renderWorldClocks();
      if (!worldClockTimerId) {
        worldClockTimerId = window.setInterval(renderWorldClocks, 1000);
      }
    } else {
      stopWorldClockTimer();
    }
  };

  document.addEventListener('visibilitychange', syncWorldClockTimer);
  window.addEventListener('pagehide', stopWorldClockTimer);
  window.addEventListener('pageshow', syncWorldClockTimer);

  const btnShareCalc = document.getElementById('btn-share-calc');
  btnShareCalc?.addEventListener('click', async () => {
    const expr = exprInput?.value.trim() || '';
    if (!expr) { showToast('请先输入算式'); return; }
    const shareUrl = buildCalcShareUrl(window.location.href, expr, state.angleMode);
    window.history.replaceState(null, '', shareUrl);
    const resultText = livePreview?.textContent?.trim() || '';
    const res = await shareContent({
      title: '全能换算计算器',
      text: resultText ? `${expr} ${resultText}` : expr,
      url: shareUrl,
    });
    if (res === 'shared') showToast('已调起系统分享');
    else if (res === 'copied') showToast('已复制算式链接，打开即可复现');
  });

  const sharedParams = parseCalcShareParams(window.location.search);
  if (sharedParams.angleMode) state.angleMode = sharedParams.angleMode;
  if (sharedParams.expr && exprInput) {
    state.activeTab = 'calc';
    exprInput.value = sharedParams.expr;
  }

  // ==================== Initial Hydration ====================
  updateAngleUi();
  updateCalcPreview('preview');
  renderTape();

  renderUnitCategoryBar();
  for (const b of document.querySelectorAll('[data-binary]')) {
    b.setAttribute('aria-pressed', (b.dataset.binary === 'true') === state.binaryData ? 'true' : 'false');
  }
  selectUnitCategory(state.unitCategoryId);

  switchFinanceMode(state.financeMode, false);
  renderMortgage();
  renderCompound();
  renderDiscount();

  renderDateDiff();
  renderDateOffset();
  renderWorldClocks();

  activateTab(state.activeTab, { save: false });

  // Register Offline Service Worker
  registerServiceWorker();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUnitCalcApp);
  } else {
    initUnitCalcApp();
  }
}
