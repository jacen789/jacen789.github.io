import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TEMPLATES,
  splitSlides,
  extractOutline,
  computeDocStats,
  renderMarkdownHtml,
  sanitizeHtmlString,
  buildStandaloneHtml,
  createInitialNotebook,
} from '../js/engine.js';

test('mark-deck splits slides cleanly while ignoring horizontal rules inside code fences', () => {
  const md = '# Slide 1\n```md\n---\n```\n---\n## Slide 2\n---\n### Slide 3';
  const slides = splitSlides(md);
  assert.equal(slides.length, 3);
  assert.ok(slides[0].includes('```md'));
  assert.ok(slides[2].includes('Slide 3'));
});

test('mark-deck extracts heading outline and computes mixed Chinese/English telemetry', () => {
  const md = '# 标题一\n正文 hello world\n## 子标题\n```\n# 忽略代码内标题\n```\n### 三级标题';
  const outline = extractOutline(md);
  assert.deepEqual(
    outline.map((h) => [h.level, h.text]),
    [[1, '标题一'], [2, '子标题'], [3, '三级标题']],
  );
  const stats = computeDocStats(md);
  assert.ok(stats.words >= 8);
  assert.equal(stats.slides, 1);
  assert.ok(stats.readMin >= 1);
});

test('mark-deck renders GFM tables/tasks and strips script/event XSS payloads in standalone HTML', () => {
  const raw = renderMarkdownHtml('# Hi\n- [x] Done\n<script>alert(1)</script><img src=x onerror="alert(2)">');
  assert.ok(raw.includes('<h1>Hi</h1>'));
  const clean = sanitizeHtmlString(raw);
  assert.equal(clean.includes('<script'), false);
  assert.equal(/onerror\s*=/i.test(clean), false);

  const html = buildStandaloneHtml('测试<Doc>', TEMPLATES[0].content);
  assert.ok(html.includes('测试&lt;Doc&gt;'));
  assert.ok(html.includes('<table>'));
  assert.equal(createInitialNotebook().docs.length, TEMPLATES.length);
});
