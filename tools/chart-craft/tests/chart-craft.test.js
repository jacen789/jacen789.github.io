import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SAMPLE_DATASETS,
  parseTabularInput,
  extractChartData,
  formatStatValue,
} from '../js/engine.js';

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
