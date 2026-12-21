/**
 * MARK DECK · Offline Markdown & Slide Deck Engine (Node-safe).
 * Powered by vendored marked (MIT) + DOMPurify (Apache-2.0/MPL-2.0) with native
 * Element.prototype.setHTML() progressive enhancement for zero-innerHTML XSS safety.
 */

import DOMPurify from '../../../shared/vendor/dompurify.esm.js';
import { marked } from '../../../shared/vendor/marked.esm.js';

export const STORAGE_KEY = 'mark_deck_v1';

marked.setOptions({
  gfm: true,
  breaks: true,
});

export const TEMPLATES = [
  {
    id: 'product-deck',
    title: '产品方案与演示',
    content: `# 星舰架构演进方案

> 纯静态 · 零运营成本 · 离线优先

用 \`---\` 分隔段落，点击右上角 **演示** 即可瞬间切换为幻灯片模式。

---

## 核心设计原则

1. **打开即用**：无需登录注册，所有文档 100% 保存在本机浏览器。
2. **安全渲染**：基于 \`marked\` + \`DOMPurify\` / 原生 Sanitizer API 自动过滤脚本风险。
3. **一键交付**：随时导出 \`.md\`、独立 \`.html\` 或直接打印为 PDF。

---

## 里程碑排期

| 阶段 | 核心交付 | 状态 |
| --- | --- | --- |
| Phase 1 | 共享基础库抽离与代码瘦身 | 已完成 |
| Phase 2 | 离线 Markdown + 幻灯片工作台 | 进行中 |
| Phase 3 | 本地数据可视化与图表工坊 | 已规划 |

---

## 行动清单

- [x] 验证离线 Service Worker 预缓存
- [x] 支持键盘 \`←\` \`→\` 切换演示页
- [ ] 导出独立暗色 HTML 发给团队审阅
`,
  },
  {
    id: 'meeting-notes',
    title: '高效会议纪要',
    content: `# 周度同步会议纪要

- **日期**：2026-12-20
- **主题**：Q1 体验优化与工具库扩充
- **结论**：优先交付高复玩游戏与零后端效率工具

---

## 关键决议

1. 所有离线工具默认不上传任何用户数据。
2. 新作品统一使用深钛黑、黄铜金、冰蓝视觉系统。

## 后续跟进

- [x] 整理跨作品重复逻辑到 \`shared/app-kit.js\`
- [ ] 完成横屏与桌面端双端回归检查
`,
  },
  {
    id: 'tech-spec',
    title: '技术设计 RFC',
    content: `# RFC: 前端无构建模块架构

## 背景与目标

在 GitHub Pages 静态托管下，直接使用标准 ES Modules 与精选单文件第三方库，避免构建链膨胀。

\`\`\`js
// 标准 ES Modules 无构建直接运行
const summary = computeDocStats('# Hello World');
console.log(summary.words);
\`\`\`

## 权衡评估

- **优势**：零编译等待、极低维护负担、完整离线 PWA 缓存。
- **约束**：第三方库需逐一检查开源协议与旧浏览器兼容性。
`,
  },
];

export function splitSlides(markdown) {
  const source = String(markdown ?? '').replace(/\r\n/g, '\n');
  const lines = source.split('\n');
  const slides = [];
  let buf = [];
  let inFence = false;

  for (const line of lines) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      buf.push(line);
      continue;
    }
    if (!inFence && /^\s*-{3,}\s*$/.test(line)) {
      const part = buf.join('\n').trim();
      if (part) slides.push(part);
      buf = [];
      continue;
    }
    buf.push(line);
  }
  const tail = buf.join('\n').trim();
  if (tail) slides.push(tail);
  return slides.length ? slides : [''];
}

export function extractOutline(markdown) {
  const source = String(markdown ?? '').replace(/\r\n/g, '\n');
  const lines = source.split('\n');
  const items = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^(#{1,3})\s+(.+?)\s*#*$/);
    if (m) {
      items.push({ level: m[1].length, text: m[2].trim(), line: i + 1 });
    }
  }
  return items;
}

export function computeDocStats(markdown) {
  const text = String(markdown ?? '');
  const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  const latinWords = (text.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[A-Za-z0-9_]+/g) || []).length;
  const words = cjk + latinWords;
  const lines = text ? text.split(/\r?\n/).length : 0;
  const slides = splitSlides(text).length;
  const readMin = Math.max(1, Math.ceil(words / 260));
  return { chars: text.length, words, lines, slides, readMin };
}

export const MAX_SHARE_RAW_LEN = 60000;
export const MAX_SHARE_TOKEN_LEN = 16000;

export function renderMarkdownHtml(markdown) {
  const raw = marked.parse(String(markdown ?? ''));
  return typeof raw === 'string' ? raw : '';
}

export function stripUnsafeHtmlFallback(html) {
  // Deterministic Node-side fallback when no browser DOM exists (browser uses setHTML / DOMPurify)
  let out = String(html ?? '');
  for (let pass = 0; pass < 3; pass += 1) {
    const next = out
      .replace(/<(script|iframe|svg|object|embed|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<\/?(script|iframe|svg|object|embed|style)\b[^>]*\/?>/gi, '')
      .replace(/\s(?:on[a-z]+|srcdoc)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\s(?:on[a-z]+|srcdoc)\b(?=[\s/>])/gi, '')
      .replace(/(?:javascript|vbscript)\s*:/gi, 'blocked:')
      .replace(/data\s*:\s*text\/html/gi, 'blocked:');
    if (next === out) break;
    out = next;
  }
  return out;
}

export function sanitizeHtmlString(rawHtml) {
  const html = String(rawHtml ?? '');
  if (typeof window !== 'undefined' && DOMPurify && typeof DOMPurify.sanitize === 'function') {
    return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
  }
  return stripUnsafeHtmlFallback(html);
}

/**
 * Safely renders sanitized HTML into a DOM container without touching .innerHTML.
 * Uses native Element.prototype.setHTML() when available, else DOMPurify RETURN_DOM_FRAGMENT.
 */
export function renderSafeMarkdownInto(container, markdown) {
  if (!container) return;
  const rawHtml = renderMarkdownHtml(markdown);
  if (typeof Element !== 'undefined' && 'setHTML' in Element.prototype && typeof container.setHTML === 'function') {
    container.setHTML(rawHtml);
    return;
  }
  if (typeof window !== 'undefined' && DOMPurify && typeof DOMPurify.sanitize === 'function') {
    const frag = DOMPurify.sanitize(rawHtml, {
      USE_PROFILES: { html: true },
      RETURN_DOM_FRAGMENT: true,
    });
    container.replaceChildren(frag);
    return;
  }
  container.textContent = String(markdown ?? '');
}

export function buildStandaloneHtml(title, markdown) {
  const safeTitle = String(title || 'Mark Deck 文档').replace(/[<>&"]/g, (ch) => (
    { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch]
  ));
  const bodyHtml = sanitizeHtmlString(renderMarkdownHtml(markdown));
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${safeTitle}</title>
<style>
:root{color-scheme:dark;--bg:#090c14;--card:#111827;--text:#f1f5f9;--muted:#94a3b8;--accent:#d9a74a;--ice:#5cc8ff}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.75 system-ui,-apple-system,sans-serif;padding:40px 20px}
main{max-width:780px;margin:0 auto;background:var(--card);border:1px solid rgba(148,163,184,.2);border-radius:16px;padding:32px 36px}
h1,h2,h3{color:#f8fafc;line-height:1.25}h1{border-bottom:1px solid rgba(217,167,74,.35);padding-bottom:10px}
a{color:var(--ice)}code{background:rgba(15,23,42,.9);padding:2px 6px;border-radius:6px;font-size:.9em}
pre{background:#0b101b;padding:14px 16px;border-radius:12px;overflow:auto;border:1px solid rgba(148,163,184,.2)}
pre code{background:none;padding:0}blockquote{margin:16px 0;padding:8px 16px;border-left:3px solid var(--accent);background:rgba(217,167,74,.08);color:#e2e8f0}
table{width:100%;border-collapse:collapse;margin:16px 0}th,td{border:1px solid rgba(148,163,184,.24);padding:8px 10px;text-align:left}
th{background:rgba(15,23,42,.8);color:var(--accent)}hr{border:0;border-top:1px dashed rgba(148,163,184,.3);margin:24px 0}
</style>
</head>
<body><main>${bodyHtml}</main></body>
</html>`;
}

export function createInitialNotebook() {
  const now = Date.now();
  return {
    activeId: TEMPLATES[0].id,
    docs: TEMPLATES.map((tpl, idx) => ({
      id: tpl.id,
      title: tpl.title,
      content: tpl.content,
      updatedAt: now - idx * 1000,
    })),
  };
}
