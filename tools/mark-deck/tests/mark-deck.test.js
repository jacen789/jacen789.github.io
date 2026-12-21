import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TEMPLATES,
  splitSlides,
  extractOutline,
  computeDocStats,
  renderMarkdownHtml,
  sanitizeHtmlString,
  stripUnsafeHtmlFallback,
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

test('mark-deck hardened stripUnsafeHtmlFallback strips svg, object, embed, style, srcdoc, and data:text/html URIs', () => {
  const nasty = [
    '<p>Safe</p>',
    '<svg onload="alert(1)"><circle r="5"/></svg>',
    '<svg/onload=alert(2)>',
    '<object data="data:text/html,<script>alert(3)</script>"></object>',
    '<embed src="evil.swf" type="application/x-shockwave-flash">',
    '<style>body { display: none !important; }</style>',
    '<iframe srcdoc="<script>alert(4)</script>"></iframe>',
    '<div srcdoc="payload" onclick="hack()">Keep</div>',
    '<a href="data:text/html;base64,PHNjcmlwdD4=">bad</a>',
    '<a href="javascript:alert(5)">js</a>',
  ].join('');

  const cleaned = stripUnsafeHtmlFallback(nasty);
  assert.ok(cleaned.includes('<p>Safe</p>'));
  assert.equal(/<svg\b/i.test(cleaned), false, 'must strip <svg>');
  assert.equal(/<object\b/i.test(cleaned), false, 'must strip <object>');
  assert.equal(/<embed\b/i.test(cleaned), false, 'must strip <embed>');
  assert.equal(/<style\b/i.test(cleaned), false, 'must strip <style>');
  assert.equal(/<iframe\b/i.test(cleaned), false, 'must strip <iframe>');
  assert.equal(/\bsrcdoc\b/i.test(cleaned), false, 'must strip srcdoc attribute');
  assert.equal(/data\s*:\s*text\/html/i.test(cleaned), false, 'must block data:text/html URI');
  assert.equal(/javascript\s*:/i.test(cleaned), false, 'must block javascript: URI');
  assert.equal(/\bon[a-z]+\s*=/i.test(cleaned), false, 'must strip inline event handlers');
});
