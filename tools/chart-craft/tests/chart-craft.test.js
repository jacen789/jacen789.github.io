import test from 'node:test';
import assert from 'node:assert/strict';

import { compressToUrlToken, decompressFromUrlToken } from '../../../shared/app-kit.js';
import {
  MAX_SHARE_TOKEN_LEN,
  SAMPLE_DATASETS,
  buildMarkdownReport,
  escapeMarkdownTableCell,
  extractChartData,
  formatStatValue,
  parseTabularInput,
} from '../js/engine.js';
import { renderChartSvg } from '../js/render.js';

function makeFakeSvgDocument() {
  function makeNode(tag) {
    const attrs = new Map();
    const children = [];
    return {
      tag,
      attrs,
      children,
      style: {},
      textContent: '',
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      append(...nodes) { children.push(...nodes); },
      appendChild(node) { children.push(node); return node; },
      replaceChildren(...nodes) { children.length = 0; children.push(...nodes); },
      addEventListener() {},
    };
  }
  return {
    createElementNS: (_ns, tag) => makeNode(tag),
    makeNode,
  };
}

function collectNodes(root, tag, out = []) {
  if (!root || typeof root !== 'object') return out;
  if (root.tag === tag) out.push(root);
  for (const child of root.children || []) collectNodes(child, tag, out);
  return out;
}

test('chart-craft parses CSV, TSV, and JSON datasets with accurate descriptive statistics', () => {
  const csvRes = parseTabularInput(SAMPLE_DATASETS[0].raw);
  assert.equal(csvRes.ok, true);
  assert.equal(csvRes.format, 'csv');
  assert.equal(csvRes.rows.length, 4);
  assert.deepEqual(csvRes.numericCols, ['营收', '净利润', '研发投入']);

  const revCol = csvRes.columns.find((c) => c.name === '营收');
  assert.equal(revCol.stats.min, 420);
  assert.equal(revCol.stats.max, 790);
  assert.equal(revCol.stats.sum, 2363);
  assert.equal(revCol.stats.median, 576.5);

  const jsonRes = parseTabularInput(SAMPLE_DATASETS[2].raw);
  assert.equal(jsonRes.ok, true);
  assert.equal(jsonRes.format, 'json');
  assert.equal(jsonRes.defaultX, '渠道');

  const tsvRes = parseTabularInput('项目\t得分\nA\t10\nB\t30');
  assert.equal(tsvRes.ok, true);
  assert.equal(tsvRes.format, 'tsv');
});

test('chart-craft trims CSV headers, flattens nested JSON without [object Object], and escapes Markdown pipes/newlines', () => {
  const paddedCsv = parseTabularInput(' 季度 , 营收 , 净利 \n Q1 , 420 , -35 \n Q2 , 510 , 80 ');
  assert.equal(paddedCsv.ok, true);
  assert.deepEqual(paddedCsv.headers, ['季度', '营收', '净利']);
  const extractedCsv = extractChartData(paddedCsv, '季度', ['营收', '净利']);
  assert.deepEqual(extractedCsv.labels, ['Q1', 'Q2']);
  assert.deepEqual(extractedCsv.series[0].values, [420, 510]);
  assert.deepEqual(extractedCsv.series[1].values, [-35, 80]);

  const nestedJson = parseTabularInput(JSON.stringify([
    { 渠道: '搜索', 指标: { 访问: 1200, 转化: 4.5 }, 标签: ['自然', '核心'] },
    { 渠道: '直达', 指标: { 访问: 800, 转化: 6.2 }, 标签: ['书签'] },
  ]));
  assert.equal(nestedJson.ok, true);
  assert.ok(nestedJson.headers.includes('指标.访问'));
  assert.ok(nestedJson.headers.includes('指标.转化'));
  assert.equal(JSON.stringify(nestedJson.rows).includes('[object Object]'), false);
  assert.equal(nestedJson.rows[0]['标签'], '自然, 核心');

  assert.equal(escapeMarkdownTableCell('营收 | 万元\n含税'), '营收 \\| 万元 含税');
  const pipeCsv = parseTabularInput('分类,"营收|净额\n(万)"\nA,100\nB,250');
  assert.equal(pipeCsv.ok, true);
  const report = buildMarkdownReport(pipeCsv, { title: '季度|汇报', chartType: 'bar' });
  assert.ok(report.includes('| 营收\\|净额 (万) | 2 |'), 'Markdown table cells must escape pipes and flatten newlines');
});

test('chart-craft rejects non-numeric or malformed input cleanly and builds chart series', () => {
  assert.equal(parseTabularInput('').ok, false);
  assert.equal(parseTabularInput('{bad json').ok, false);
  assert.equal(parseTabularInput('名称,备注\nA,文本\nB,无数值').ok, false);

  const ds = parseTabularInput('月份,销量,退货\n1月,"1,200",12\n2月,"1,800",8');
  assert.equal(ds.ok, true);
  const extracted = extractChartData(ds, '月份', ['销量']);
  assert.deepEqual(extracted.labels, ['1月', '2月']);
  assert.deepEqual(extracted.series[0].values, [1200, 1800]);
  assert.equal(formatStatValue(1500000), '1.50M');
});

test('chart-craft render.js plots negative values accurately below true zero baseline and renders single-slice donut as full circle', () => {
  const hadDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevDoc = hadDoc ? Object.getOwnPropertyDescriptor(globalThis, 'document') : null;
  const fakeDoc = makeFakeSvgDocument();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDoc });

  try {
    const container = fakeDoc.makeNode('div');
    const signedData = {
      labels: ['Q1', 'Q2', 'Q3'],
      series: [{ name: '净现金流', values: [-100, 0, 100] }],
    };

    // Bar chart: positive bar extends UP from zero baseline; negative bar extends DOWN from zero baseline
    const barSvg = renderChartSvg(container, signedData, { chartType: 'bar', title: '负值柱状图', showLegend: false });
    const rects = collectNodes(barSvg, 'rect').slice(1); // skip backdrop rect
    assert.equal(rects.length, 3);
    const negBarY = Number(rects[0].getAttribute('y'));
    const negBarH = Number(rects[0].getAttribute('height'));
    const posBarY = Number(rects[2].getAttribute('y'));
    const posBarH = Number(rects[2].getAttribute('height'));
    assert.ok(negBarH > 20, 'negative bar must have true proportional height, not clamped to 2px');
    assert.ok(negBarY > posBarY, 'negative bar must start at zero baseline below positive bar top');
    assert.ok(Math.abs((posBarY + posBarH) - negBarY) < 1, 'positive bar bottom and negative bar top must meet at shared zero baseline');

    // Line & area charts: negative data point plots strictly lower (larger SVG y) than zero and positive points
    const areaSvg = renderChartSvg(container, signedData, { chartType: 'area', showLegend: false });
    const dots = collectNodes(areaSvg, 'circle');
    assert.equal(dots.length, 3);
    const yNeg = Number(dots[0].getAttribute('cy'));
    const yZero = Number(dots[1].getAttribute('cy'));
    const yPos = Number(dots[2].getAttribute('cy'));
    assert.ok(yNeg > yZero && yZero > yPos, `expected yNeg(${yNeg}) > yZero(${yZero}) > yPos(${yPos})`);

    // Single-slice donut (and 1-positive + 0-slice donut) renders a full <circle> ring
    const singleDonut = renderChartSvg(container, {
      labels: ['唯一渠道', '零流量'],
      series: [{ name: '访问量', values: [500, 0] }],
    }, { chartType: 'donut', showLegend: true });
    const circles = collectNodes(singleDonut, 'circle');
    const paths = collectNodes(singleDonut, 'path');
    assert.equal(circles.length, 1, 'single 100% slice donut must render as full <circle>');
    assert.equal(paths.length, 0, 'single 100% slice donut must not emit degenerate SVG arc <path>');
    assert.ok(Number(circles[0].getAttribute('stroke-width')) > 10);
  } finally {
    if (hadDoc && prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
  }
});

test('chart-craft #share= URL payload round-trips cleanly within MAX_SHARE_TOKEN_LEN', async () => {
  const payload = {
    raw: SAMPLE_DATASETS[0].raw,
    title: SAMPLE_DATASETS[0].title,
    chartType: 'line',
    paletteKey: 'aurora',
    xCol: '季度',
    seriesCols: ['营收', '净利润'],
    showLegend: true,
  };
  const token = await compressToUrlToken(payload);
  assert.ok(token.length > 10 && token.length <= MAX_SHARE_TOKEN_LEN);
  const inflated = await decompressFromUrlToken(token);
  assert.deepEqual(JSON.parse(inflated), payload);
});
