/**
 * CHART CRAFT · Interactive Data Profiler & Vector Chart Studio Controller.
 * Zero .innerHTML assignments, PapaParse ingestion, interactive SVG tooltips, and SVG/2x PNG export.
 */

import {
  copyText,
  createToast,
  downloadBlob,
  downloadText,
  registerServiceWorker,
} from '../../../shared/app-kit.js';
import { runViewTransition } from '../../../shared/view-transition.js';
import {
  SAMPLE_DATASETS,
  extractChartData,
  formatStatValue,
  parseTabularInput,
} from './engine.js';
import { renderChartSvg, serializeSvg } from './render.js';

function boot() {
  const sampleSelect = document.getElementById('sample-select');
  const fileInput = document.getElementById('file-input');
  const rawInput = document.getElementById('raw-input');
  const dataBadge = document.getElementById('data-badge');
  const parseError = document.getElementById('parse-error');
  const chartTitle = document.getElementById('chart-title');
  const xColSelect = document.getElementById('x-col-select');
  const paletteSelect = document.getElementById('palette-select');
  const chkLegend = document.getElementById('chk-legend');
  const seriesChips = document.getElementById('series-chips');
  const chartStage = document.getElementById('chart-stage');
  const statsBody = document.getElementById('stats-body');
  const tooltip = document.getElementById('chart-tooltip');
  const typePills = [...document.querySelectorAll('.type-pill')];
  const showToast = createToast('#toast', 2200);

  let dataset = null;
  let currentSvg = null;
  const state = {
    chartType: 'bar',
    xCol: '',
    seriesCols: [],
    paletteKey: 'titanium',
    showLegend: true,
    title: SAMPLE_DATASETS[0].title,
  };

  function populateSamples() {
    const opts = SAMPLE_DATASETS.map((s) => {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.name;
      return opt;
    });
    sampleSelect.replaceChildren(...opts);
  }

  function handleHover(info) {
    if (!info || !info.show) {
      tooltip.hidden = true;
      return;
    }
    tooltip.hidden = false;
    tooltip.textContent = `${info.label}: ${info.value}`;
    tooltip.style.borderColor = info.color || '#5cc8ff';
    tooltip.style.left = `${Math.min(window.innerWidth - 200, info.x + 14)}px`;
    tooltip.style.top = `${Math.max(12, info.y - 34)}px`;
  }

  function syncTypePills() {
    for (const pill of typePills) {
      pill.setAttribute('aria-checked', String(pill.dataset.type === state.chartType));
    }
  }

  function renderControls() {
    if (!dataset) return;
    const xOpts = dataset.headers.map((h) => {
      const opt = document.createElement('option');
      opt.value = h;
      opt.textContent = h;
      opt.selected = h === state.xCol;
      return opt;
    });
    xColSelect.replaceChildren(...xOpts);

    const chips = dataset.numericCols.map((col) => {
      const lbl = document.createElement('label');
      lbl.className = 'series-chip';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = state.seriesCols.includes(col);
      cb.addEventListener('change', () => {
        if (cb.checked) {
          if (!state.seriesCols.includes(col)) state.seriesCols.push(col);
        } else if (state.seriesCols.length > 1) {
          state.seriesCols = state.seriesCols.filter((c) => c !== col);
        } else {
          cb.checked = true;
          showToast('至少保留 1 个数值系列');
          return;
        }
        redrawChart();
      });
      const text = document.createElement('span');
      text.textContent = col;
      lbl.append(cb, text);
      return lbl;
    });
    seriesChips.replaceChildren(...chips);
  }

  function renderStatsTable() {
    if (!dataset) {
      statsBody.replaceChildren();
      return;
    }
    const rows = dataset.columns.filter((c) => c.stats).map((col) => {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      th.textContent = col.name;
      tr.appendChild(th);

      const cells = [
        ['有效数', `${col.stats.count}${col.stats.missing ? ` (缺 ${col.stats.missing})` : ''}`],
        ['最小值', formatStatValue(col.stats.min)],
        ['中位数', formatStatValue(col.stats.median)],
        ['均值', formatStatValue(col.stats.mean)],
        ['最大值', formatStatValue(col.stats.max)],
        ['总计', formatStatValue(col.stats.sum)],
      ];
      for (const [label, val] of cells) {
        const td = document.createElement('td');
        td.dataset.label = label;
        td.textContent = val;
        tr.appendChild(td);
      }
      return tr;
    });
    statsBody.replaceChildren(...rows);
  }

  function redrawChart() {
    if (!dataset) return;
    const chartData = extractChartData(dataset, state.xCol, state.seriesCols);
    currentSvg = renderChartSvg(chartStage, chartData, state, handleHover);
  }

  function ingestRawText(resetSelection = false) {
    const res = parseTabularInput(rawInput.value);
    if (!res.ok) {
      parseError.textContent = res.error;
      parseError.hidden = false;
      dataBadge.textContent = '解析错误';
      return;
    }
    parseError.hidden = true;
    dataset = res;
    dataBadge.textContent = `${res.rows.length} 行 · ${res.headers.length} 列 (${res.format.toUpperCase()})`;

    if (resetSelection || !res.headers.includes(state.xCol)) {
      state.xCol = res.defaultX;
    }
    const kept = state.seriesCols.filter((c) => res.numericCols.includes(c));
    state.seriesCols = !resetSelection && kept.length ? kept : [...res.defaultSeries];

    renderControls();
    renderStatsTable();
    redrawChart();
  }

  function loadSample(id) {
    const sample = SAMPLE_DATASETS.find((s) => s.id === id) || SAMPLE_DATASETS[0];
    rawInput.value = sample.raw;
    state.title = sample.title;
    state.chartType = sample.chartType;
    chartTitle.value = sample.title;
    syncTypePills();
    ingestRawText(true);
  }

  async function exportPng2x() {
    if (!currentSvg) return;
    const svgText = serializeSvg(currentSvg);
    const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1520;
      canvas.height = 840;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0c1220';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) {
          showToast('PNG 导出失败');
          return;
        }
        downloadBlob(blob, `chart-craft-${state.chartType}.png`);
        showToast('已导出 1520×840 高清 PNG');
      }, 'image/png');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      showToast('PNG 渲染失败，请改用矢量 SVG 导出');
    };
    img.src = url;
  }

  // Event listeners
  sampleSelect.addEventListener('change', () => loadSample(sampleSelect.value));
  rawInput.addEventListener('input', () => ingestRawText(false));

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    rawInput.value = await file.text();
    state.title = file.name.replace(/\.(csv|tsv|json|txt)$/i, '');
    chartTitle.value = state.title;
    ingestRawText(true);
    showToast(`已载入 ${file.name}`);
  });

  for (const pill of typePills) {
    pill.addEventListener('click', () => {
      state.chartType = pill.dataset.type;
      syncTypePills();
      runViewTransition(() => redrawChart());
    });
  }

  chartTitle.addEventListener('input', () => {
    state.title = chartTitle.value;
    redrawChart();
  });
  xColSelect.addEventListener('change', () => {
    state.xCol = xColSelect.value;
    redrawChart();
  });
  paletteSelect.addEventListener('change', () => {
    state.paletteKey = paletteSelect.value;
    redrawChart();
  });
  chkLegend.addEventListener('change', () => {
    state.showLegend = chkLegend.checked;
    redrawChart();
  });

  document.getElementById('btn-export-svg').addEventListener('click', () => {
    if (!currentSvg) return;
    downloadText(serializeSvg(currentSvg), `chart-craft-${state.chartType}.svg`, 'image/svg+xml;charset=utf-8');
    showToast('已导出矢量 SVG 图表');
  });
  document.getElementById('btn-export-png').addEventListener('click', exportPng2x);

  document.getElementById('btn-export-json').addEventListener('click', () => {
    if (!dataset) return;
    downloadText(JSON.stringify(dataset.rows, null, 2), 'chart-craft-data.json', 'application/json;charset=utf-8');
    showToast('已导出清洗后 JSON');
  });

  document.getElementById('btn-copy-stats').addEventListener('click', async () => {
    if (!dataset) return;
    const summary = dataset.columns
      .filter((c) => c.stats)
      .map((c) => `${c.name}: 均值 ${formatStatValue(c.stats.mean)} · 中位数 ${formatStatValue(c.stats.median)} · 区间 [${formatStatValue(c.stats.min)}, ${formatStatValue(c.stats.max)}] · 总计 ${formatStatValue(c.stats.sum)}`)
      .join('\n');
    const ok = await copyText(summary);
    showToast(ok ? '已复制统计摘要到剪贴板' : '复制失败');
  });

  populateSamples();
  loadSample(SAMPLE_DATASETS[0].id);
  registerServiceWorker();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
