/**
 * CHART CRAFT · Offline Tabular Data Parser & Statistical Profiler (Node-safe).
 * Powered by vendored PapaParse (MIT) for RFC 4180 CSV/TSV plus JSON array ingestion.
 */

import Papa from '../../../shared/vendor/papaparse.esm.js';

export const PALETTES = {
  titanium: {
    name: '星舰金蓝',
    colors: ['#5cc8ff', '#d9a74a', '#34d399', '#fb7185', '#f59e0b', '#38bdf8'],
  },
  aurora: {
    name: '极光翡翠',
    colors: ['#2dd4bf', '#60a5fa', '#fbbf24', '#f472b6', '#a3e635', '#38bdf8'],
  },
  ember: {
    name: '暖砂珊瑚',
    colors: ['#f59e0b', '#fb7185', '#38bdf8', '#facc15', '#4ade80', '#fb923c'],
  },
};

export const SAMPLE_DATASETS = [
  {
    id: 'revenue',
    name: '季度营收与利润 (CSV)',
    title: '2026 季度营收与净利润对比（万元）',
    chartType: 'bar',
    raw: `季度,营收,净利润,研发投入
Q1,420,96,72
Q2,538,132,86
Q3,615,168,94
Q4,790,228,118`,
  },
  {
    id: 'perf',
    name: '前端 Core Web Vitals 趋势 (CSV)',
    title: '版本演进加载耗时趋势（ms）',
    chartType: 'area',
    raw: `版本,LCP耗时,INP响应,包体KB
v1.0,2180,145,420
v1.2,1760,118,365
v1.4,1320,86,298
v1.6,980,62,240
v2.0,740,42,192`,
  },
  {
    id: 'channels',
    name: '流量渠道占比 (JSON)',
    title: '自然流量来源占比分布',
    chartType: 'donut',
    raw: JSON.stringify([
      { 渠道: '搜索引擎', 访问量: 4680, 转化率: 4.2 },
      { 渠道: 'GitHub 直达', 访问量: 3120, 转化率: 6.8 },
      { 渠道: '社区推荐', 访问量: 2240, 转化率: 5.1 },
      { 渠道: 'PWA 桌面打开', 访问量: 1890, 转化率: 8.4 },
      { 渠道: '其他引荐', 访问量: 740, 转化率: 2.9 },
    ], null, 2),
  },
];

function parseNumericCell(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value === null || value === undefined) return null;
  const cleaned = String(value).trim().replace(/[,¥$%]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function parseTabularInput(rawText) {
  const trimmed = String(rawText ?? '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { ok: false, error: '请输入或粘贴 CSV / TSV / JSON 数据。' };
  }

  let headers = [];
  let rows = [];
  let format = 'csv';

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      if (!list.length || typeof list[0] !== 'object' || list[0] === null) {
        return { ok: false, error: 'JSON 必须是对象数组，例如 [{"项目":"A","数值":10}]。' };
      }
      const keySet = new Set();
      for (const obj of list) {
        if (obj && typeof obj === 'object') {
          for (const k of Object.keys(obj)) keySet.add(k);
        }
      }
      headers = [...keySet];
      rows = list.map((obj) => {
        const rec = {};
        for (const h of headers) rec[h] = obj && Object.prototype.hasOwnProperty.call(obj, h) ? obj[h] : '';
        return rec;
      });
      format = 'json';
    } catch (err) {
      return { ok: false, error: `JSON 解析失败：${err.message}` };
    }
  } else {
    const res = Papa.parse(trimmed, {
      header: true,
      skipEmptyLines: 'greedy',
      dynamicTyping: false,
    });
    headers = (res.meta?.fields || []).map((f) => String(f).trim()).filter(Boolean);
    if (!headers.length || !res.data.length) {
      return { ok: false, error: '未识别到有效表头与数据行，请确保首行为列名。' };
    }
    rows = res.data;
    format = res.meta?.delimiter === '\t' ? 'tsv' : 'csv';
  }

  const columns = headers.map((name) => {
    const nums = [];
    let missing = 0;
    for (const r of rows) {
      const val = r[name];
      if (val === '' || val === null || val === undefined) {
        missing += 1;
        continue;
      }
      const num = parseNumericCell(val);
      if (num !== null) nums.push(num);
    }
    const nonEmpty = rows.length - missing;
    const isNumeric = nonEmpty > 0 && nums.length / nonEmpty >= 0.7;

    let stats = null;
    if (isNumeric && nums.length) {
      const sorted = nums.slice().sort((a, b) => a - b);
      const sum = sorted.reduce((acc, v) => acc + v, 0);
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 === 0
        ? (sorted[mid - 1] + sorted[mid]) / 2
        : sorted[mid];
      stats = {
        count: sorted.length,
        missing,
        min: sorted[0],
        max: sorted[sorted.length - 1],
        mean: sum / sorted.length,
        median,
        sum,
      };
    }

    return {
      name,
      type: isNumeric ? 'number' : 'category',
      missing,
      stats,
    };
  });

  const numericCols = columns.filter((c) => c.type === 'number').map((c) => c.name);
  const categoryCols = columns.filter((c) => c.type === 'category').map((c) => c.name);

  if (!numericCols.length) {
    return { ok: false, error: '数据中至少需要包含 1 列数值字段才能绘制图表。' };
  }

  return {
    ok: true,
    format,
    headers,
    rows,
    columns,
    numericCols,
    categoryCols,
    defaultX: categoryCols[0] || headers[0],
    defaultSeries: numericCols.slice(0, 3),
  };
}

export function extractChartData(dataset, xCol, seriesCols) {
  const safeSeries = (seriesCols && seriesCols.length ? seriesCols : dataset.defaultSeries)
    .filter((col) => dataset.numericCols.includes(col));
  const activeSeries = safeSeries.length ? safeSeries : [dataset.numericCols[0]];

  const labels = dataset.rows.map((r, idx) => {
    const v = r[xCol];
    return v === '' || v === null || v === undefined ? `#${idx + 1}` : String(v);
  });

  const series = activeSeries.map((col) => ({
    name: col,
    values: dataset.rows.map((r) => {
      const n = parseNumericCell(r[col]);
      return n === null ? 0 : n;
    }),
  }));

  return { labels, series };
}

export function formatStatValue(n) {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  return Number.isInteger(n) ? n.toLocaleString() : Number(n.toFixed(2)).toLocaleString();
}
