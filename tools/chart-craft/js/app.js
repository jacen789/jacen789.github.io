/**
 * CHART CRAFT · Slim Interactive Data Profiler & Vector Chart Controller.
 */

import {
  bindGlobalDropAndPaste, bindRadioGroup, compressToUrlToken, consumeLaunchFiles, copyText, createToast,
  decompressFromUrlToken, downloadBlob, downloadText, el, handoffReceive, handoffSend,
  registerServiceWorker, shareContent,
} from '../../../shared/app-kit.js';
import { runViewTransition } from '../../../shared/view-transition.js';
import {
  MAX_SHARE_RAW_LEN, MAX_SHARE_TOKEN_LEN, SAMPLE_DATASETS,
  buildMarkdownReport, extractChartData, formatStatValue, parseTabularInput,
} from './engine.js';
import { renderChartSvg, serializeSvg } from './render.js';

function boot() {
  const $ = (id) => document.getElementById(id);
  const sampleSelect = $('sample-select');
  const fileInput = $('file-input');
  const rawInput = $('raw-input');
  const parseError = $('parse-error');
  const parseErrorText = $('parse-error-text');
  const chartTitle = $('chart-title');
  const xColSelect = $('x-col-select');
  const paletteSelect = $('palette-select');
  const chkLegend = $('chk-legend');
  const tooltip = $('chart-tooltip');
  const typePillsGroup = document.querySelector('.type-pills');
  const typePills = [...document.querySelectorAll('.type-pill')];
  const showToast = createToast('#toast', 2200);

  let dataset = null;
  let currentSvg = null;
  const state = {
    chartType: 'bar', xCol: '', seriesCols: [], paletteKey: 'titanium', showLegend: true, title: SAMPLE_DATASETS[0].title,
  };

  sampleSelect.replaceChildren(...SAMPLE_DATASETS.map((s) => el('option', { value: s.id, text: s.name })));

  const handleHover = (info) => {
    tooltip.hidden = !info?.show;
    if (!info?.show) return;
    tooltip.textContent = `${info.label}: ${info.value}`;
    tooltip.style.borderColor = info.color || '#5cc8ff';
    tooltip.style.left = `${Math.min(window.innerWidth - 200, info.x + 14)}px`;
    tooltip.style.top = `${Math.max(12, info.y - 34)}px`;
  };

  const exportBtns = ['btn-export-svg', 'btn-export-png', 'btn-export-json', 'btn-copy-stats', 'btn-share-link', 'btn-send-deck'].map($);
  const setExportEnabled = (ok) => exportBtns.forEach((btn) => { if (btn) btn.disabled = !ok; });

  const hideTooltip = () => { tooltip.hidden = true; };
  window.addEventListener('blur', hideTooltip);
  window.addEventListener('scroll', hideTooltip, { passive: true });

  const syncTypePills = () => typePills.forEach((p) => {
    const active = p.dataset.type === state.chartType;
    p.setAttribute('aria-checked', String(active));
    p.tabIndex = active ? 0 : -1;
  });
  const redrawChart = () => {
    hideTooltip();
    if (dataset) currentSvg = renderChartSvg($('chart-stage'), extractChartData(dataset, state.xCol, state.seriesCols), state, handleHover);
  };

  function renderControls() {
    xColSelect.replaceChildren(...dataset.headers.map((h) => el('option', { value: h, text: h, selected: h === state.xCol })));
    const lockSingle = state.seriesCols.length <= 1;
    $('series-chips').replaceChildren(...dataset.numericCols.map((col) => {
      const checked = state.seriesCols.includes(col);
      const cb = el('input', { type: 'checkbox', checked, disabled: lockSingle && checked });
      cb.addEventListener('change', () => {
        if (cb.checked) { if (!state.seriesCols.includes(col)) state.seriesCols.push(col); }
        else if (state.seriesCols.length > 1) state.seriesCols = state.seriesCols.filter((c) => c !== col);
        renderControls();
        redrawChart();
      });
      return el('label', { class: 'series-chip' }, cb, el('span', { text: col }));
    }));
  }

  function renderStatsTable() {
    $('stats-body').replaceChildren(...dataset.columns.filter((c) => c.stats).map((col) => el('tr', null,
      el('th', { text: col.name }),
      ...[
        ['有效数', `${col.stats.count}${col.stats.missing ? ` (缺 ${col.stats.missing})` : ''}`],
        ['最小值', formatStatValue(col.stats.min)],
        ['中位数', formatStatValue(col.stats.median)],
        ['均值', formatStatValue(col.stats.mean)],
        ['最大值', formatStatValue(col.stats.max)],
        ['总计', formatStatValue(col.stats.sum)],
      ].map(([label, text]) => el('td', { dataset: { label }, text })))));
  }

  function ingestRawText(resetSelection = false) {
    const res = parseTabularInput(rawInput.value);
    if (!res.ok) {
      dataset = null;
      currentSvg = null;
      hideTooltip();
      renderChartSvg($('chart-stage'), { labels: [], series: [] }, state);
      $('stats-body').replaceChildren();
      if (parseErrorText) parseErrorText.textContent = res.error;
      else parseError.textContent = res.error;
      parseError.hidden = false;
      $('data-badge').textContent = '解析错误';
      setExportEnabled(false);
      return;
    }
    parseError.hidden = true;
    dataset = res;
    setExportEnabled(true);
    $('data-badge').textContent = `${res.rows.length} 行 · ${res.headers.length} 列 (${res.format.toUpperCase()})`;
    if (resetSelection || !res.headers.includes(state.xCol)) state.xCol = res.defaultX;
    const kept = state.seriesCols.filter((c) => res.numericCols.includes(c));
    state.seriesCols = !resetSelection && kept.length ? kept : [...res.defaultSeries];
    renderControls();
    renderStatsTable();
    redrawChart();
  }

  function loadSample(id) {
    const sample = SAMPLE_DATASETS.find((s) => s.id === id) || SAMPLE_DATASETS[0];
    sampleSelect.value = sample.id;
    rawInput.value = sample.raw;
    state.title = sample.title;
    state.chartType = sample.chartType;
    chartTitle.value = sample.title;
    syncTypePills();
    ingestRawText(true);
  }

  async function ingestFile(file) {
    if (!file) return;
    rawInput.value = await file.text();
    state.title = file.name.replace(/\.(csv|tsv|json|txt)$/i, '') || '导入数据';
    chartTitle.value = state.title;
    ingestRawText(true);
    showToast(`已载入 ${file.name}`);
  }

  function exportPng2x() {
    if (!currentSvg) return;
    const url = URL.createObjectURL(new Blob([serializeSvg(currentSvg)], { type: 'image/svg+xml;charset=utf-8' }));
    const img = new Image();
    img.onload = () => {
      const canvas = el('canvas', { width: 1520, height: 840 });
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0c1220';
      ctx.fillRect(0, 0, 1520, 840);
      ctx.drawImage(img, 0, 0, 1520, 840);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) { showToast('PNG 导出失败'); return; }
        downloadBlob(blob, `chart-craft-${state.chartType}.png`);
        showToast('已导出 1520×840 高清 PNG');
      }, 'image/png');
    };
    img.onerror = () => { URL.revokeObjectURL(url); showToast('PNG 渲染失败，请改用 SVG'); };
    img.src = url;
  }

  sampleSelect.addEventListener('change', () => loadSample(sampleSelect.value));
  $('btn-import-file')?.addEventListener('click', () => fileInput.click());
  $('btn-recover-sample')?.addEventListener('click', () => {
    loadSample(sampleSelect.value || SAMPLE_DATASETS[0].id);
    showToast('已恢复示例数据集');
  });
  rawInput.addEventListener('input', () => ingestRawText(false));
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    await ingestFile(file);
  });
  typePills.forEach((pill) => pill.addEventListener('click', () => {
    state.chartType = pill.dataset.type;
    syncTypePills();
    runViewTransition(redrawChart);
  }));
  bindRadioGroup(typePillsGroup);
  chartTitle.addEventListener('input', () => { state.title = chartTitle.value; redrawChart(); });
  xColSelect.addEventListener('change', () => { state.xCol = xColSelect.value; redrawChart(); });
  paletteSelect.addEventListener('change', () => { state.paletteKey = paletteSelect.value; redrawChart(); });
  chkLegend.addEventListener('change', () => { state.showLegend = chkLegend.checked; redrawChart(); });

  $('btn-share-link')?.addEventListener('click', async () => {
    if (!dataset) return;
    if (rawInput.value.length > MAX_SHARE_RAW_LEN) {
      showToast('数据量过大，超出离线链接上限，请改为导出 SVG / PNG / JSON');
      return;
    }
    const token = await compressToUrlToken({
      raw: rawInput.value, title: state.title, chartType: state.chartType,
      paletteKey: state.paletteKey, xCol: state.xCol, seriesCols: state.seriesCols, showLegend: state.showLegend,
    });
    if (token.length > MAX_SHARE_TOKEN_LEN) {
      showToast('压缩后链接仍超出浏览器长度限制，请改为导出文件分享');
      return;
    }
    const shareUrl = new URL(window.location.href);
    shareUrl.search = '';
    shareUrl.hash = `share=${token}`;
    window.history.replaceState(null, '', shareUrl.hash);
    const res = await shareContent({ title: state.title || '星图工坊', text: `${state.title || '数据图表'}（打开即看）`, url: shareUrl.href });
    if (res === 'shared') showToast('已调起系统分享');
    else if (res === 'copied') showToast('已复制离线图表链接（零后端可直达）');
  });

  $('btn-send-deck')?.addEventListener('click', () => {
    if (!dataset) return;
    const md = buildMarkdownReport(dataset, { title: state.title, chartType: state.chartType });
    handoffSend('mark-deck', { title: state.title || '星图数据汇报', content: md, mode: 'deck' });
    window.location.href = '../mark-deck/?from=chart-craft';
  });

  $('btn-export-svg').addEventListener('click', () => { if (currentSvg) { downloadText(serializeSvg(currentSvg), `chart-craft-${state.chartType}.svg`, 'image/svg+xml;charset=utf-8'); showToast('已导出矢量 SVG 图表'); } });
  $('btn-export-png').addEventListener('click', exportPng2x);
  $('btn-export-json').addEventListener('click', () => { if (dataset) { downloadText(JSON.stringify(dataset.rows, null, 2), 'chart-craft-data.json', 'application/json;charset=utf-8'); showToast('已导出清洗后 JSON'); } });
  $('btn-copy-stats').addEventListener('click', async () => {
    if (!dataset) return;
    const txt = dataset.columns.filter((c) => c.stats)
      .map((c) => `${c.name}: 均值 ${formatStatValue(c.stats.mean)} · 中位数 ${formatStatValue(c.stats.median)} · [${formatStatValue(c.stats.min)}, ${formatStatValue(c.stats.max)}] · 总计 ${formatStatValue(c.stats.sum)}`)
      .join('\n');
    showToast(await copyText(txt) ? '已复制统计摘要到剪贴板' : '复制失败');
  });

  bindGlobalDropAndPaste({
    onFiles: (files) => ingestFile(files[0]),
    onText: (text) => {
      if (!parseTabularInput(text).ok) return;
      rawInput.value = text;
      ingestRawText(true);
      showToast('已从剪贴板导入表格数据');
    },
  });
  consumeLaunchFiles((files) => ingestFile(files[0]));

  async function hydrateInitial() {
    const shareMatch = /^#share=(.+)$/.exec(window.location.hash || '');
    if (shareMatch) {
      if (shareMatch[1].length > MAX_SHARE_TOKEN_LEN) {
        showToast('分享链接超出安全长度限制，已载入默认示例');
      } else {
        const jsonText = await decompressFromUrlToken(shareMatch[1]);
        if (jsonText) {
          try {
            const shared = JSON.parse(jsonText);
            if (shared?.raw) {
              rawInput.value = String(shared.raw);
              state.title = String(shared.title || '分享图表');
              state.chartType = shared.chartType || 'bar';
              state.paletteKey = shared.paletteKey || 'titanium';
              state.showLegend = shared.showLegend !== false;
              if (shared.xCol) state.xCol = shared.xCol;
              if (Array.isArray(shared.seriesCols)) state.seriesCols = shared.seriesCols;
              chartTitle.value = state.title;
              paletteSelect.value = state.paletteKey;
              chkLegend.checked = state.showLegend;
              syncTypePills();
              ingestRawText(false);
              showToast('已从离线链接恢复交互图表');
              return;
            }
          } catch {
            // Fall through cleanly to default dataset
          }
        }
      }
    }
    const incoming = handoffReceive('chart-craft');
    if (incoming?.raw) {
      rawInput.value = String(incoming.raw);
      state.title = String(incoming.title || '导入表格');
      chartTitle.value = state.title;
      syncTypePills();
      ingestRawText(true);
      showToast('已接收跨工具表格数据');
      return;
    }
    loadSample(SAMPLE_DATASETS[0].id);
  }

  hydrateInitial();
  registerServiceWorker();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
