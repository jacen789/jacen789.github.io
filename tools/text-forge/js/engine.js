// TEXT FORGE · Pure DOM-Free Text Processing Engine
// Backed by vendored jsdiff (BSD-3) & PapaParse (MIT) — 100% offline, Node & Browser ESM.

import { createTwoFilesPatch, diffArrays } from '../../../shared/vendor/diff.esm.js';
import Papa from '../../../shared/vendor/papaparse.esm.js';

// ==================== 1. Built-In Samples ====================

export const DIFF_SAMPLES = [
  {
    id: 'contract',
    label: '合同条款修订',
    textA: [
      '【云端协作软件服务协议 v2.3】',
      '1. 服务范围：乙方向甲方提供标准版团队协作平台，支持 50 名成员在线使用。',
      '2. 订阅费用：年度服务费为人民币 12,800 元（含 6% 增值税专用发票）。',
      '3. 可用性 SLA：核心服务月度可用率不低于 99.5%，计划维护需提前 24 小时通知。',
      '4. 数据归属：甲方对其上传及生成的全部业务数据享有完整所有权与控制权。',
      '5. 响应时效：工作日 9:00-18:00 提供工单支持，紧急故障 4 小时内响应。',
      '6. 付款周期：签署后 10 个工作日内一次性支付全部款项。',
      '附则：本协议一式两份，自双方加盖公章之日起正式生效。',
    ].join('\n'),
    textB: [
      '【云端协作软件服务协议 v2.4】',
      '1. 服务范围：乙方向甲方提供专业版团队协作平台，支持 120 名成员在线使用，含审计日志模块。',
      '2. 订阅费用：年度服务费为人民币 18,600 元（含 6% 增值税专用发票，首年赠送 1 个月）。',
      '3. 可用性 SLA：核心服务月度可用率不低于 99.9%，计划维护需提前 72 小时通知。',
      '4. 数据归属：甲方对其上传及生成的全部业务数据享有完整所有权与控制权。',
      '5. 响应时效：7×24 小时专属群与工单支持，P0 级紧急故障 30 分钟内响应。',
      '6. 付款周期：签署后 15 个工作日内支付 70%，验收上线后支付尾款 30%。',
      '7. 隐私承诺：所有客户数据仅存储于境内合规机房，严禁用于第三方模型训练。',
      '附则：本协议一式两份，自双方加盖公章之日起正式生效。',
    ].join('\n'),
  },
  {
    id: 'config',
    label: '配置变更对比',
    textA: [
      'service: text-gateway',
      'version: 2.4.0',
      'replicas: 2',
      'timeout_ms: 5000',
      'cache:',
      '  enabled: false',
      '  ttl_seconds: 60',
      'rate_limit:',
      '  requests_per_min: 300',
      'logging:',
      '  level: debug',
      '  format: plain',
    ].join('\n'),
    textB: [
      'service: text-gateway',
      'version: 2.5.1',
      'replicas: 4',
      'timeout_ms: 2500',
      'cache:',
      '  enabled: true',
      '  ttl_seconds: 300',
      '  max_entries: 10000',
      'rate_limit:',
      '  requests_per_min: 1200',
      'logging:',
      '  level: info',
      '  format: json',
    ].join('\n'),
  },
];

export const CLEANER_SAMPLE = [
  '  交接清单（示例）  ',
  '',
  '',
  '下周要用Excel整理6份表格，先核对首行。',
  '  林工 lin.dev@example.com  运营组 ops-team@example.org  ',
  '工具地址 https://jacen789.github.io/tools/text-forge/ 与备选地址 https://example.com/docs?lang=zh 。',
  '测试号码 13800138000，备用示例 +86 13912345678。',
  '',
  '待办事项：',
  '汇总周报',
  '将JSON转为CSV',
  '汇总周报',
  '核对表格编号',
  '   ',
].join('\n');

export const JSON_CSV_SAMPLE = JSON.stringify(
  [
    {
      id: 'TF-101',
      name: '轨道钛金工作站',
      category: '硬件, 办公',
      owner: '陈明',
      price: 4299,
      inStock: true,
      note: '含"防眩光"支架',
    },
    {
      id: 'TF-102',
      name: '静音机械键盘 75%',
      category: '外设',
      owner: '林溪',
      price: 689,
      inStock: true,
      note: '支持三模连接',
    },
    {
      id: 'TF-103',
      name: '便携 OLED 副屏',
      category: '显示, 移动',
      owner: '周远',
      price: 1599,
      inStock: false,
      note: '预计下周补货',
    },
    {
      id: 'TF-104',
      name: 'Type-C 雷电扩展坞',
      category: '配件',
      owner: '苏禾',
      price: 529,
      inStock: true,
      note: '100W PD 快充',
    },
  ],
  null,
  2
);

// ==================== 2. Text Diff Engine (Myers O(ND) + Inline Diff) ====================

export function normalizeLineForCompare(line, options = {}) {
  let out = String(line ?? '');
  if (options.ignoreWhitespace) {
    out = out.trim().replace(/\s+/g, ' ');
  }
  if (options.ignoreCase) {
    out = out.toLowerCase();
  }
  return out;
}

function splitLines(text) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n');
  if (normalized === '') return [];
  return normalized.split('\n');
}

/**
 * Shortest edit script over arrays `a` and `b`, delegated to vendored jsdiff (`diffArrays`).
 * Returns array of `{ type: 'equal' | 'delete' | 'insert', aIdx: number|null, bIdx: number|null }`.
 */
function myersDiffSequence(a, b, eq) {
  if (a.length === 0 && b.length === 0) return [];
  const parts = diffArrays(a, b, { comparator: eq });
  const out = [];
  let aIdx = 0;
  let bIdx = 0;
  for (const part of parts) {
    const count = part.value.length;
    if (part.removed) {
      for (let i = 0; i < count; i += 1) out.push({ type: 'delete', aIdx: aIdx++, bIdx: null });
    } else if (part.added) {
      for (let i = 0; i < count; i += 1) out.push({ type: 'insert', aIdx: null, bIdx: bIdx++ });
    } else {
      for (let i = 0; i < count; i += 1) out.push({ type: 'equal', aIdx: aIdx++, bIdx: bIdx++ });
    }
  }
  return out;
}

function tokenizeForInlineDiff(str) {
  if (!str) return [];
  // Keep Latin/digit words & whitespace runs intact; split CJK/punctuation char-by-char (surrogate safe)
  const matches = str.match(/[A-Za-z0-9_]+|\s+|[\uD800-\uDBFF][\uDC00-\uDFFF]|./g);
  return matches || [];
}

function mergeSegments(segments) {
  const merged = [];
  for (const seg of segments) {
    if (!seg.text) continue;
    const last = merged[merged.length - 1];
    if (last && last.type === seg.type) {
      last.text += seg.text;
    } else {
      merged.push({ type: seg.type, text: seg.text });
    }
  }
  return merged;
}

/**
 * Word/character-level inline diff for paired changed lines.
 * Returns `{ left, right, segments }` with merged typed spans.
 */
export function computeInlineDiff(strA, strB, options = {}) {
  const aTokens = tokenizeForInlineDiff(String(strA ?? ''));
  const bTokens = tokenizeForInlineDiff(String(strB ?? ''));

  const norm = (tok) => {
    let t = tok;
    if (options.ignoreWhitespace && /^\s+$/.test(t)) t = ' ';
    if (options.ignoreCase) t = t.toLowerCase();
    return t;
  };

  const seq = myersDiffSequence(aTokens, bTokens, (x, y) => norm(x) === norm(y));
  const left = [];
  const right = [];
  const segments = [];

  for (const step of seq) {
    if (step.type === 'equal') {
      left.push({ type: 'equal', text: aTokens[step.aIdx] });
      right.push({ type: 'equal', text: bTokens[step.bIdx] });
      segments.push({ type: 'equal', text: bTokens[step.bIdx] });
    } else if (step.type === 'delete') {
      left.push({ type: 'delete', text: aTokens[step.aIdx] });
      segments.push({ type: 'delete', text: aTokens[step.aIdx] });
    } else {
      right.push({ type: 'insert', text: bTokens[step.bIdx] });
      segments.push({ type: 'insert', text: bTokens[step.bIdx] });
    }
  }

  return {
    left: mergeSegments(left),
    right: mergeSegments(right),
    segments: mergeSegments(segments),
  };
}

/**
 * Line-by-line Myers diff with paired side-by-side rows and inline word highlights.
 */
export function computeLineDiff(textA, textB, options = {}) {
  const linesA = splitLines(textA);
  const linesB = splitLines(textB);
  const normA = linesA.map((l) => normalizeLineForCompare(l, options));
  const normB = linesB.map((l) => normalizeLineForCompare(l, options));

  const seq = myersDiffSequence(normA, normB, (x, y) => x === y);

  let added = 0;
  let removed = 0;
  let unchanged = 0;

  const ops = seq.map((step) => {
    if (step.type === 'equal') {
      unchanged++;
      return {
        type: 'equal',
        lineA: step.aIdx + 1,
        lineB: step.bIdx + 1,
        textA: linesA[step.aIdx],
        textB: linesB[step.bIdx],
        text: linesB[step.bIdx],
        segments: null,
      };
    }
    if (step.type === 'delete') {
      removed++;
      return {
        type: 'delete',
        lineA: step.aIdx + 1,
        lineB: null,
        textA: linesA[step.aIdx],
        textB: null,
        text: linesA[step.aIdx],
        segments: null,
      };
    }
    added++;
    return {
      type: 'insert',
      lineA: null,
      lineB: step.bIdx + 1,
      textA: null,
      textB: linesB[step.bIdx],
      text: linesB[step.bIdx],
      segments: null,
    };
  });

  // Pair consecutive delete + insert runs into side-by-side rows with inline diff
  const rows = [];
  let idx = 0;
  while (idx < ops.length) {
    const op = ops[idx];
    if (op.type === 'equal') {
      rows.push({
        kind: 'equal',
        left: { lineNo: op.lineA, text: op.textA, segments: null },
        right: { lineNo: op.lineB, text: op.textB, segments: null },
      });
      idx++;
      continue;
    }

    const deletes = [];
    const inserts = [];
    while (idx < ops.length && ops[idx].type !== 'equal') {
      if (ops[idx].type === 'delete') deletes.push(ops[idx]);
      else inserts.push(ops[idx]);
      idx++;
    }

    const pairCount = Math.min(deletes.length, inserts.length);
    for (let p = 0; p < pairCount; p++) {
      const delOp = deletes[p];
      const insOp = inserts[p];
      const inline = computeInlineDiff(delOp.textA, insOp.textB, options);
      delOp.segments = inline.left;
      insOp.segments = inline.right;
      rows.push({
        kind: 'replace',
        left: { lineNo: delOp.lineA, text: delOp.textA, segments: inline.left },
        right: { lineNo: insOp.lineB, text: insOp.textB, segments: inline.right },
      });
    }

    for (let d = pairCount; d < deletes.length; d++) {
      rows.push({
        kind: 'delete',
        left: { lineNo: deletes[d].lineA, text: deletes[d].textA, segments: null },
        right: null,
      });
    }
    for (let ins = pairCount; ins < inserts.length; ins++) {
      rows.push({
        kind: 'insert',
        left: null,
        right: { lineNo: inserts[ins].lineB, text: inserts[ins].textB, segments: null },
      });
    }
  }

  return {
    ops,
    rows,
    stats: {
      added,
      removed,
      unchanged,
      totalA: linesA.length,
      totalB: linesB.length,
      isIdentical: added === 0 && removed === 0,
    },
  };
}

/** The patch always reconstructs B from the original A, independent of display filters. */
export function formatUnifiedDiff(textA, textB, options = {}) {
  const before = String(textA ?? '');
  const after = String(textB ?? '');
  if (before === after) return '';
  const context = Number.isInteger(options.context) && options.context >= 0 ? options.context : 3;
  const patch = createTwoFilesPatch(options.labelA || 'a/source.txt', options.labelB || 'b/revised.txt',
    before, after, '', '', { context });
  // jsdiff prefixes the two filenames with a visual separator.
  return patch.replace(/^=+\r?\n/, '');
}

// ==================== 3. Word Count, Text Cleaner & Extractor ====================

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function analyzeTextStats(text) {
  const src = String(text ?? '');
  const codePoints = Array.from(src);
  const totalChars = codePoints.length;
  const netChars = Array.from(src.replace(/\s+/g, '')).length;

  const cjkMatches = src.match(/\p{Script=Han}/gu);
  const cjkChars = cjkMatches ? cjkMatches.length : 0;

  const engMatches = src.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g);
  const englishWords = engMatches ? engMatches.length : 0;

  const normalized = src.replace(/\r\n?/g, '\n');
  const rawLines = normalized === '' ? [] : normalized.split('\n');
  const lines = rawLines.length;
  const nonEmptyLines = rawLines.filter((l) => l.trim().length > 0).length;

  const paragraphs = normalized.trim()
    ? normalized.split(/\n\s*\n+/).filter((block) => block.trim().length > 0).length
    : 0;

  const utf8Bytes = TEXT_ENCODER.encode(src).length;

  // Reading speed: ~350 Chinese chars/min, ~220 English words/min
  const rawMinutes = cjkChars / 350 + englishWords / 220;
  const readTimeSeconds = rawMinutes === 0 ? 0 : Math.max(1, Math.ceil(rawMinutes * 60));

  let readTimeText;
  if (readTimeSeconds === 0) {
    readTimeText = '0 秒';
  } else if (readTimeSeconds < 60) {
    readTimeText = `${readTimeSeconds} 秒`;
  } else {
    const mins = Math.ceil(readTimeSeconds / 60);
    readTimeText = `约 ${mins} 分钟`;
  }

  return {
    totalChars,
    netChars,
    cjkChars,
    englishWords,
    lines,
    nonEmptyLines,
    paragraphs,
    utf8Bytes,
    readTimeSeconds,
    readTimeText,
  };
}

const FULLWIDTH_PUNCT_MAP = new Map([
  ['\u3000', ' '],
  ['。', '.'],
  ['，', ','],
  ['、', ','],
  ['；', ';'],
  ['：', ':'],
  ['？', '?'],
  ['！', '!'],
  ['（', '('],
  ['）', ')'],
  ['【', '['],
  ['】', ']'],
  ['「', '"'],
  ['」', '"'],
  ['“', '"'],
  ['”', '"'],
  ['‘', "'"],
  ['’', "'"],
  ['《', '<'],
  ['》', '>'],
  ['—', '-'],
  ['～', '~'],
]);

function toHalfwidthPunctuation(text) {
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0xff01 && code <= 0xff5e) {
      out += String.fromCharCode(code - 0xfee0);
    } else if (FULLWIDTH_PUNCT_MAP.has(ch)) {
      out += FULLWIDTH_PUNCT_MAP.get(ch);
    } else {
      out += ch;
    }
  }
  return out;
}

const CJK_CLASS =
  '[\u2E80-\u2EFF\u2F00-\u2FDF\u3040-\u309F\u30A0-\u30FF\u3100-\u312F\u3200-\u32FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]';
const RE_CJK_ANS = new RegExp(`(${CJK_CLASS})([A-Za-z0-9@#\\$%&+=])`, 'g');
const RE_ANS_CJK = new RegExp(`([A-Za-z0-9%~])(${CJK_CLASS})`, 'g');
const RE_CJK_OPEN_BRACKET = new RegExp(`(${CJK_CLASS})([(\\[{])([A-Za-z0-9])`, 'g');
const RE_CLOSE_BRACKET_CJK = new RegExp(`([A-Za-z0-9])([\\])}])(${CJK_CLASS})`, 'g');

/**
 * Pangu spacing: inserts a single half-width space between CJK and Latin/digit tokens.
 */
export function applyPanguSpacing(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .replace(RE_CJK_ANS, '$1 $2')
        .replace(RE_ANS_CJK, '$1 $2')
        .replace(RE_CJK_OPEN_BRACKET, '$1 $2$3')
        .replace(RE_CLOSE_BRACKET_CJK, '$1$2 $3')
    )
    .join('\n');
}

function toTitleCase(text) {
  return String(text ?? '').replace(/([A-Za-z])([A-Za-z']*)/g, (_, first, rest) => {
    return first.toUpperCase() + rest.toLowerCase();
  });
}

function uniqueOrdered(list) {
  const seen = new Set();
  const res = [];
  for (const item of list) {
    if (!seen.has(item)) {
      seen.add(item);
      res.push(item);
    }
  }
  return res;
}

/**
 * Extracts unique URLs, emails, or mobile phone numbers from text preserving order.
 */
export function extractEntities(text, kind) {
  const src = String(text ?? '');
  if (kind === 'urls') {
    const raw = src.match(/https?:\/\/[^\s<>"'()，。；：！？】）]+/gi) || [];
    const cleaned = raw.map((u) => u.replace(/[.,;:!?)\]]+$/, '')).filter(Boolean);
    return uniqueOrdered(cleaned);
  }
  if (kind === 'emails') {
    const raw = src.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
    return uniqueOrdered(raw);
  }
  if (kind === 'phones') {
    const raw =
      src.match(/(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d(?:[-\s]?\d{4}){2}(?!\d)/g) || [];
    const cleaned = raw.map((p) => p.trim());
    return uniqueOrdered(cleaned);
  }
  return [];
}

/**
 * One-click everyday text cleaning & transformation actions.
 */
export function cleanText(text, action) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const lines = src === '' ? [] : src.split('\n');

  switch (action) {
    case 'remove-empty-lines':
      return lines.filter((l) => l.trim().length > 0).join('\n');

    case 'dedupe-lines': {
      const seen = new Set();
      const out = [];
      for (const line of lines) {
        if (!seen.has(line)) {
          seen.add(line);
          out.push(line);
        }
      }
      return out.join('\n');
    }

    case 'trim-lines':
      return lines.map((l) => l.trim()).join('\n');

    case 'sort-asc':
      return [...lines].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true })).join('\n');

    case 'sort-desc':
      return [...lines].sort((a, b) => b.localeCompare(a, 'zh-CN', { numeric: true })).join('\n');

    case 'sort-length':
      return [...lines]
        .sort((a, b) => {
          const diff = Array.from(a).length - Array.from(b).length;
          return diff !== 0 ? diff : a.localeCompare(b, 'zh-CN');
        })
        .join('\n');

    case 'fullwidth-to-halfwidth':
      return toHalfwidthPunctuation(src);

    case 'pangu-spacing':
      return applyPanguSpacing(src);

    case 'to-upper':
      return src.toUpperCase();

    case 'to-lower':
      return src.toLowerCase();

    case 'to-title':
      return toTitleCase(src);

    case 'extract-urls':
      return extractEntities(src, 'urls').join('\n');

    case 'extract-emails':
      return extractEntities(src, 'emails').join('\n');

    case 'extract-phones':
      return extractEntities(src, 'phones').join('\n');

    default:
      return src;
  }
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Batch find & replace with literal or regular expression mode.
 */
export function applyBatchReplace(text, find, replaceStr, options = {}) {
  const src = String(text ?? '');
  const query = String(find ?? '');
  const replacement = String(replaceStr ?? '');
  if (!query) {
    return { ok: true, result: src, matchCount: 0, error: null };
  }

  const flags = `${options.global === false ? '' : 'g'}${options.caseSensitive ? '' : 'i'}${options.multiline ? 'm' : ''}`;

  try {
    const regex = options.useRegex
      ? new RegExp(query, flags)
      : new RegExp(escapeRegExp(query), flags);

    let matchCount = 0;
    // Count matches safely (handle zero-length matches cleanly)
    const counterRe = new RegExp(regex.source, regex.flags);
    let m;
    while ((m = counterRe.exec(src)) !== null) {
      matchCount++;
      if (m[0].length === 0) counterRe.lastIndex++;
      if (!counterRe.global) break;
    }

    const result = options.useRegex
      ? src.replace(regex, replacement)
      : src.replace(regex, () => replacement);

    return { ok: true, result, matchCount, error: null };
  } catch (err) {
    return {
      ok: false,
      result: src,
      matchCount: 0,
      error: err instanceof Error ? err.message : '正则表达式语法错误',
    };
  }
}

// ==================== 4. JSON / CSV Studio (RFC 4180 Compliant) ====================

// JSON.parse converts numeric literals to doubles *before* invoking a reviver.
// Keep the original token if writing the double would change the value.
function keepExactNumber(_key, value, context) {
  if (typeof value !== 'number') return value;
  if (context?.source && typeof JSON.rawJSON === 'function') {
    return context.source === String(value) ? value : JSON.rawJSON(context.source);
  }
  if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
    throw new RangeError('浏览器无法无损处理长编号，请用双引号包住编号，或更新浏览器');
  }
  return value;
}

function isRawNumber(value) {
  return typeof JSON.isRawJSON === 'function' && JSON.isRawJSON(value);
}

export function sortJsonKeys(value) {
  if (isRawNumber(value)) return value;
  if (Array.isArray(value)) {
    return value.map((item) => sortJsonKeys(item));
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort((a, b) => a.localeCompare(b))
        .map((key) => [key, sortJsonKeys(value[key])])
    );
  }
  return value;
}

function offsetToLineColumn(text, offset) {
  const clamped = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let column = 1;
  for (let i = 0; i < clamped; i++) {
    if (text[i] === '\n') {
      line++;
      column = 1;
    } else {
      column++;
    }
  }
  return { line, column };
}

function buildErrorSnippet(text, line, column) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const rawLine = lines[line - 1] ?? '';
  const caretPos = Math.max(0, Math.min(column - 1, rawLine.length));
  const start = Math.max(0, caretPos - 50);
  const prefix = `${line} | ${start ? '…' : ''}`;
  const shown = rawLine.slice(start, caretPos + 60);
  return `${prefix}${shown}\n${' '.repeat(prefix.length + caretPos - start)}^`;
}

function locateJsonError(text, message) {
  // 1. Check "(line L column C)" (Chrome/V8/Node 20+) or "line L column C" (Firefox)
  const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message);
  if (lineColMatch) {
    return {
      line: Number(lineColMatch[1]),
      column: Number(lineColMatch[2]),
    };
  }
  // 2. Check "position N" (older V8)
  const posMatch = /position\s+(\d+)/i.exec(message);
  if (posMatch) {
    return offsetToLineColumn(text, Number(posMatch[1]));
  }
  // WebKit can omit the position. Use its first trailing comma outside strings
  // if present. Otherwise identify the end of the document as a starting point.
  const visible = text.replace(/"(?:[^"\\]|\\.)*"/g, token => ' '.repeat(token.length));
  const comma = /,\s*[}\]]/.exec(visible);
  return offsetToLineColumn(text, comma ? comma.index + comma[0].length - 1 : text.length);
}

function jsonRepairHint(source, line, column, message) {
  if (/浏览器/.test(message)) return message;
  const row = source.split('\n')[line - 1] || '';
  if (/[,][\t ]*[}\]]$/.test(row.slice(0, column))) return '请删除右括号前多余的逗号。';
  if (/quoted|property name|object key/i.test(message)) return '请用双引号包住键名，并检查前一项的逗号。';
  if (/escape/i.test(message)) return '请检查反斜杠后的转义字符。';
  if (/stack|recursion/i.test(message)) return '嵌套层级过深，请拆分数据后重试。';
  if (/end|unterminated/i.test(message)) return '请检查引号和括号是否成对闭合。';
  return '请检查标记处及其前面的引号、逗号或括号。';
}

function computeJsonDepth(value, current = 0) {
  if (value === null || typeof value !== 'object' || isRawNumber(value)) return current;
  const children = Array.isArray(value) ? value : Object.values(value);
  if (children.length === 0) return current + 1;
  let maxDepth = current + 1;
  for (const child of children) {
    const d = computeJsonDepth(child, current + 1);
    if (d > maxDepth) maxDepth = d;
  }
  return maxDepth;
}

export function formatJson(input, options = {}) {
  const source = String(input ?? '').replace(/\r\n?/g, '\n');
  if (!source.trim()) {
    return { ok: false, error: { message: '输入内容为空', line: 1, column: 1, snippet: '' } };
  }

  try {
    let parsed = JSON.parse(source, keepExactNumber);
    if (options.sortKeys) {
      parsed = sortJsonKeys(parsed);
    }
    const indent = options.minify ? 0 : (options.indent ?? 2);
    const formatted = indent > 0 ? JSON.stringify(parsed, null, indent) : JSON.stringify(parsed);

    const type = isRawNumber(parsed) ? 'number' : Array.isArray(parsed) ? 'array' : parsed === null ? 'null' : typeof parsed;
    const count = Array.isArray(parsed)
      ? parsed.length
      : parsed && typeof parsed === 'object'
        ? Object.keys(parsed).length
        : 1;

    return {
      ok: true,
      parsed,
      formatted,
      stats: {
        type,
        count,
        depth: computeJsonDepth(parsed),
        bytes: TEXT_ENCODER.encode(formatted).length,
      },
      error: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'JSON 语法错误';
    const { line, column } = locateJsonError(source, message);
    return {
      ok: false,
      parsed: null,
      formatted: null,
      stats: null,
      error: {
        message,
        line,
        column,
        hint: jsonRepairHint(source, line, column, message),
        snippet: buildErrorSnippet(source, line, column),
      },
    };
  }
}

function formatCsvValue(value) {
  if (value === null || value === undefined) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/**
 * Converts JSON (string or parsed value) into RFC 4180 compliant CSV + table model via PapaParse.
 */
export function jsonToCsv(input, options = {}) {
  const delimiter = options.delimiter || ',';
  const eol = options.eol || '\r\n';

  let parsed = input;
  if (typeof input === 'string') {
    const check = formatJson(input);
    if (!check.ok) {
      return { ok: false, error: `JSON 解析失败（第 ${check.error.line} 行 第 ${check.error.column} 列）：${check.error.message}` };
    }
    parsed = check.parsed;
  }

  let list;
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (parsed && typeof parsed === 'object' && !isRawNumber(parsed)) {
    list = [parsed];
  } else {
    return { ok: false, error: 'JSON 根节点需为对象数组（如 [{...}, {...}]）或单个对象' };
  }

  if (list.length === 0) {
    return { ok: true, csv: '', headers: [], rows: [], rowCount: 0, colCount: 0, error: null };
  }

  const allObjects = list.every((item) => item !== null && typeof item === 'object' && !Array.isArray(item) && !isRawNumber(item));
  const allArrays = list.every((item) => Array.isArray(item));

  let headers = [];
  let rows = [];

  if (allObjects) {
    const headerSet = new Set();
    for (const item of list) {
      for (const key of Object.keys(item)) headerSet.add(key);
    }
    headers = [...headerSet];
    rows = list.map((item) => headers.map((key) =>
      Object.hasOwn(item, key) ? formatCsvValue(item[key]) : ''
    ));
  } else if (allArrays) {
    const maxCols = list.reduce((acc, row) => Math.max(acc, row.length), 0);
    headers = Array.from({ length: maxCols }, (_, i) => `col_${i + 1}`);
    rows = list.map((row) => headers.map((_, i) => formatCsvValue(row[i])));
  } else {
    headers = ['value'];
    rows = list.map((value) => [formatCsvValue(value)]);
  }

  const serializeRow = (row) => (row.length === 1 && row[0] === ''
    ? '""'
    : Papa.unparse([row], { delimiter, newline: eol }));
  const csv = [serializeRow(headers), ...rows.map(serializeRow)].join(eol);

  return {
    ok: true,
    csv,
    headers,
    rows,
    rowCount: rows.length,
    colCount: headers.length,
    error: null,
  };
}

function inferCsvScalar(raw) {
  if (raw === '') return '';
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw === 'null') return null;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw)) {
    const num = Number(raw);
    // An account number or exact decimal must survive type inference.
    if (Number.isSafeInteger(num) && String(num) === raw) return num;
    if (Number.isFinite(num) && !Number.isInteger(num) && String(num) === raw) return num;
  }
  return raw;
}

/**
 * Full RFC 4180 CSV parser backed by vendored PapaParse (MIT).
 */
export function detectDelimiter(csvText, fileName = '') {
  if (/\.tsv$/i.test(fileName)) return '\t';
  const sample = String(csvText ?? '').slice(0, 64000);
  if (!sample) return ',';
  // Inspect complete records, ignoring delimiters inside quoted fields.
  const choices = [',', '\t', ';'];
  const result = Papa.parse(sample, { preview: 12, delimitersToGuess: choices });
  return choices.includes(result.meta.delimiter) ? result.meta.delimiter : ',';
}

export function parseCsvRecords(csvText, delimiter = ',') {
  const src = String(csvText ?? '').replace(/^\uFEFF/, '');
  if (src === '') return { ok: true, records: [], error: null };

  // Trim trailing physical newlines before parsing so quoted empty rows ("") stay intact
  const trimmed = src.replace(/(?:\r\n|\r|\n)+$/, '');
  if (trimmed === '') return { ok: true, records: [], error: null };

  const result = Papa.parse(trimmed, {
    delimiter,
    header: false,
    skipEmptyLines: false,
  });

  if (result.errors.some((e) => e.type === 'Quotes' || e.code === 'MissingQuotes' || e.code === 'InvalidQuotes')) {
    return { ok: false, records: [], error: 'CSV 引号未闭合：检测到未配对的双引号 (")' };
  }

  return { ok: true, records: result.data, error: null };
}

export function csvToJson(csvText, options = {}) {
  const delimiter = options.delimiter || ',';
  const inferTypes = Boolean(options.inferTypes);
  const indent = options.indent ?? 2;

  const parsed = parseCsvRecords(csvText, delimiter);
  if (!parsed.ok) {
    return { ok: false, data: null, json: '', headers: [], rows: [], rowCount: 0, colCount: 0, error: parsed.error };
  }

  const { records } = parsed;
  if (records.length === 0) {
    return { ok: true, data: [], json: '[]', headers: [], rows: [], rowCount: 0, colCount: 0, error: null };
  }

  const columnCount = records.reduce((max, row) => Math.max(max, row.length), 0);
  const used = new Set();
  const nextSuffix = new Map();
  const headers = Array.from({ length: columnCount }, (_, i) => {
    const base = records[0][i]?.trim() || `col_${i + 1}`;
    let name = base;
    let suffix = nextSuffix.get(base) ?? 2;
    while (used.has(name)) name = `${base}_${suffix++}`;
    nextSuffix.set(base, suffix);
    used.add(name);
    return name;
  });

  const rows = records.slice(1).map((rec) => headers.map((_, i) => rec[i] ?? ''));
  const data = rows.map((row) => Object.fromEntries(
    headers.map((name, i) => [name, inferTypes ? inferCsvScalar(row[i]) : row[i]])
  ));

  return {
    ok: true,
    data,
    json: JSON.stringify(data, null, indent),
    headers,
    rows,
    rowCount: rows.length,
    colCount: headers.length,
    error: null,
  };
}

export function addUtf8Bom(text) {
  const str = String(text ?? '');
  return str.startsWith('\uFEFF') ? str : `\uFEFF${str}`;
}

// ==================== 5. Encode / Decode, Timestamp & Pure-JS SHA-256 ====================

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function encodeBase64Utf8(input) {
  const bytes = TEXT_ENCODER.encode(String(input ?? ''));
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHABET[(triplet >> 18) & 63];
    out += B64_ALPHABET[(triplet >> 12) & 63];
    out += has1 ? B64_ALPHABET[(triplet >> 6) & 63] : '=';
    out += has2 ? B64_ALPHABET[triplet & 63] : '=';
  }
  return out;
}

const B64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64_ALPHABET.length; i++) {
    table[B64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

export function decodeBase64Utf8(base64Input) {
  let clean = String(base64Input ?? '').replace(/\s+/g, '');
  if (clean === '') return '';
  // Accept URL-safe Base64 variant (- and _) and auto-pad missing '='
  clean = clean.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[^=]*={0,2}$/.test(clean)) {
    throw new Error('包含非法 Base64 字符或错误填充');
  }
  const mod = clean.length % 4;
  if (clean.includes('=') && mod !== 0) {
    throw new Error('Base64 填充长度无效');
  }
  if (mod === 1) {
    throw new Error('Base64 长度无效（不能为 4n+1）');
  }
  if (mod > 0) {
    clean += '='.repeat(4 - mod);
  }

  const outBytes = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const c2 = clean.charCodeAt(i + 2);
    const c3 = clean.charCodeAt(i + 3);

    const v0 = c0 < 128 ? B64_LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? B64_LOOKUP[c1] : -1;
    const pad2 = c2 === 61; // '='
    const pad3 = c3 === 61;
    const v2 = pad2 ? 0 : c2 < 128 ? B64_LOOKUP[c2] : -1;
    const v3 = pad3 ? 0 : c3 < 128 ? B64_LOOKUP[c3] : -1;

    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0 || (pad2 && !pad3) || ((pad2 || pad3) && i + 4 < clean.length)) {
      throw new Error('包含非法 Base64 字符或错误填充');
    }

    const triplet = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    outBytes.push((triplet >> 16) & 255);
    if (!pad2) outBytes.push((triplet >> 8) & 255);
    if (!pad3) outBytes.push(triplet & 255);
  }

  return TEXT_DECODER.decode(new Uint8Array(outBytes));
}

export function encodeUrlSafe(str) {
  return encodeURIComponent(String(str ?? ''));
}

export function decodeUrlSafe(str) {
  try {
    return decodeURIComponent(String(str ?? '').replace(/\+/g, '%20'));
  } catch {
    throw new Error('URL 编码序列格式有误（包含不完整的 % 转义）');
  }
}

export function escapeHtmlEntities(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
};

export function unescapeHtmlEntities(str) {
  return String(str ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (full, body) => {
    const lower = body.toLowerCase();
    if (lower in NAMED_ENTITIES) return NAMED_ENTITIES[lower];
    if (lower.startsWith('#x')) {
      const cp = parseInt(lower.slice(2), 16);
      if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
        return String.fromCodePoint(cp);
      }
    } else if (lower.startsWith('#')) {
      const cp = parseInt(lower.slice(1), 10);
      if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
        return String.fromCodePoint(cp);
      }
    }
    return full;
  });
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function pad3(n) {
  return String(n).padStart(3, '0');
}

const WEEKDAYS_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const MAX_DATE_MS_BIG = 8640000000000000n;
const NS_PER_MS_BIG = 1000000n;
const NS_PER_SEC_BIG = 1000000000n;

function formatRelativeTime(targetMs, nowMs) {
  const diffSec = Math.round((targetMs - nowMs) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 5) return '刚刚';
  const suffix = diffSec >= 0 ? '后' : '前';
  if (abs < 60) return `${abs} 秒${suffix}`;
  if (abs < 3600) return `${Math.round(abs / 60)} 分钟${suffix}`;
  if (abs < 86400) return `${Math.round(abs / 3600)} 小时${suffix}`;
  if (abs < 86400 * 365) return `${Math.round(abs / 86400)} 天${suffix}`;
  return `${(abs / (86400 * 365)).toFixed(1)} 年${suffix}`;
}

export function formatTimestampInfo(ms, detectedUnit = 'ms', nowMs = Date.now(), extra = {}) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) {
    return { ok: false, error: '时间戳超出有效日期范围' };
  }

  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absOff = Math.abs(offsetMin);
  const tzOffset = `UTC${sign}${pad2(Math.floor(absOff / 60))}:${pad2(absOff % 60)}`;

  const localDate = `${String(d.getFullYear()).padStart(4, '0')}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const localTime = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  const localDatetimeInput = `${localDate}T${localTime}`;
  const localFormatted = `${localDate} ${localTime}.${pad3(d.getMilliseconds())} (${tzOffset})`;
  const baseIso = d.toISOString();
  const isoUtc = extra.subSecNs ? baseIso.replace(/\.\d{3}Z$/, `.${extra.subSecNs}Z`) : baseIso;
  const nanoseconds = extra.nanoseconds ?? (BigInt(d.getTime()) * NS_PER_MS_BIG).toString();

  return {
    ok: true,
    ms: d.getTime(),
    seconds: Math.floor(d.getTime() / 1000),
    nanoseconds,
    isoUtc,
    utcString: d.toUTCString(),
    localDate,
    localTime,
    localDatetimeInput,
    localFormatted,
    tzOffset,
    weekday: WEEKDAYS_ZH[d.getDay()],
    relative: formatRelativeTime(d.getTime(), nowMs),
    detectedUnit,
    error: null,
  };
}

function floorDivBig(n, d) {
  let q = n / d;
  if (n % d < 0n) q -= 1n;
  return q;
}

function posModBig(n, d) {
  const r = n % d;
  return r < 0n ? r + d : r;
}

/**
 * Parses Unix timestamp (s/ms/us/ns) or ISO/local date strings into structured time info.
 */
export function parseTimestamp(input, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const forceUnit = options.unit || 'auto';
  const raw = String(input ?? '').trim();

  if (!raw) {
    return { ok: false, error: '请输入 Unix 时间戳或日期时间字符串' };
  }

  if (raw.toLowerCase() === 'now') {
    return formatTimestampInfo(nowMs, 'ms', nowMs);
  }

  // Parse the integral and fractional digits separately, including negative
  // pre-epoch instants. Converting via Number would destroy sub-ms precision.
  const numeric = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (numeric) {
    const integer = BigInt(numeric[2]);
    const fraction = numeric[3] || '';
    const unit = forceUnit !== 'auto' ? forceUnit
      : integer >= 100000000000000000n ? 'ns'
      : integer >= 100000000000000n ? 'us'
      : integer >= 100000000000n ? 'ms' : 's';
    const places = { s: 9, ms: 6, us: 3, ns: 0 }[unit];
    if (places === undefined || fraction.slice(places).replace(/0/g, '')) {
      return { ok: false, error: '最小精度为 1 纳秒，请检查单位与小数位数' };
    }
    const digits = fraction.slice(0, places).padEnd(places, '0');
    const nanos = BigInt(numeric[1] + integer.toString() + digits);
    const millis = floorDivBig(nanos, NS_PER_MS_BIG);
    if (millis < -MAX_DATE_MS_BIG || millis > MAX_DATE_MS_BIG) {
      return { ok: false, error: '时间戳超出有效日期范围' };
    }
    const subSecNs = unit === 'ns' || nanos % NS_PER_MS_BIG
      ? posModBig(nanos, NS_PER_SEC_BIG).toString().padStart(9, '0') : undefined;
    return formatTimestampInfo(Number(millis), unit, nowMs, { nanoseconds: nanos.toString(), subSecNs });
  }

  // Strict ISO-8601 with explicit timezone (reject calendar or H/M/S rollover and keep sub-ms ns)
  const isoTzMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})$/i.exec(
    raw
  );
  if (isoTzMatch) {
    const year = Number(isoTzMatch[1]);
    const month = Number(isoTzMatch[2]) - 1;
    const day = Number(isoTzMatch[3]);
    const hour = Number(isoTzMatch[4]);
    const minute = Number(isoTzMatch[5]);
    const second = Number(isoTzMatch[6] || 0);
    const fracRaw = isoTzMatch[7] || '';
    const milli = Number(fracRaw.slice(0, 3).padEnd(3, '0'));
    const tzRaw = isoTzMatch[8].toUpperCase();

    if (hour > 23 || minute > 59 || second > 59) {
      return { ok: false, error: '时间数值超出有效范围（时 0–23、分 0–59、秒 0–59）' };
    }
    if (month < 0 || month > 11 || day < 1 || day > 31) {
      return { ok: false, error: '日期数值超出日历范围' };
    }
    const utcCheck = new Date(0);
    utcCheck.setUTCFullYear(year, month, day);
    utcCheck.setUTCHours(hour, minute, second, milli);
    if (
      utcCheck.getUTCFullYear() !== year ||
      utcCheck.getUTCMonth() !== month ||
      utcCheck.getUTCDate() !== day
    ) {
      return { ok: false, error: '日期数值超出日历范围' };
    }

    let offsetMs = 0;
    if (tzRaw !== 'Z') {
      const tzSign = tzRaw[0] === '-' ? -1 : 1;
      const tzDigits = tzRaw.slice(1).replace(':', '');
      const tzHour = Number(tzDigits.slice(0, 2));
      const tzMin = Number(tzDigits.slice(2, 4));
      if (tzHour > 23 || tzMin > 59) {
        return { ok: false, error: '时区偏移量超出有效范围' };
      }
      offsetMs = tzSign * (tzHour * 60 + tzMin) * 60 * 1000;
    }

    const epochMs = utcCheck.getTime() - offsetMs;
    const extra = fracRaw.length > 3
      ? {
          subSecNs: fracRaw.padEnd(9, '0'),
          nanoseconds: (
            BigInt(Math.floor(epochMs / 1000)) * NS_PER_SEC_BIG
            + BigInt(fracRaw.padEnd(9, '0'))
          ).toString(),
        }
      : {};
    return formatTimestampInfo(epochMs, 'date', nowMs, extra);
  }

  // Support "YYYY-MM-DD HH:mm:ss" and "YYYY/MM/DD HH:mm:ss" as local time cleanly (strict range check)
  const localMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,9}))?)?)?$/.exec(
    raw
  );
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]) - 1;
    const day = Number(localMatch[3]);
    const hour = Number(localMatch[4] || 0);
    const minute = Number(localMatch[5] || 0);
    const second = Number(localMatch[6] || 0);
    const fracRaw = localMatch[7] || '';
    const milli = Number(fracRaw.slice(0, 3).padEnd(3, '0'));

    if (hour > 23 || minute > 59 || second > 59) {
      return { ok: false, error: '时间数值超出有效范围（时 0–23、分 0–59、秒 0–59）' };
    }
    if (month < 0 || month > 11 || day < 1 || day > 31) {
      return { ok: false, error: '日期数值超出日历范围' };
    }
    const d = new Date(0);
    d.setFullYear(year, month, day);
    d.setHours(hour, minute, second, milli);
    if (
      d.getFullYear() === year &&
      d.getMonth() === month &&
      d.getDate() === day &&
      d.getHours() === hour &&
      d.getMinutes() === minute &&
      d.getSeconds() === second &&
      d.getMilliseconds() === milli
    ) {
      if (fracRaw.length <= 3) return formatTimestampInfo(d.getTime(), 'date', nowMs);
      const subSecNs = fracRaw.padEnd(9, '0');
      const nanos = BigInt(Math.floor(d.getTime() / 1000)) * NS_PER_SEC_BIG + BigInt(subSecNs);
      return formatTimestampInfo(d.getTime(), 'date', nowMs, { nanoseconds: nanos.toString(), subSecNs });
    }
    return { ok: false, error: '日期数值超出日历范围' };
  }

  const parsedMs = Date.parse(raw);
  if (Number.isNaN(parsedMs)) {
    return { ok: false, error: '无法识别该时间格式，支持时间戳或 YYYY-MM-DD HH:mm:ss / ISO-8601' };
  }

  return formatTimestampInfo(parsedMs, 'date', nowMs);
}

/** Keep the input unit when possible, including a negative subsecond remainder. */
export function offsetTimestamp(info, deltaSeconds) {
  if (!info?.ok || !Number.isSafeInteger(deltaSeconds)) return null;
  const nanos = BigInt(info.nanoseconds) + BigInt(deltaSeconds) * NS_PER_SEC_BIG;
  const resolved = parseTimestamp(nanos.toString(), { unit: 'ns' });
  if (!resolved.ok) return null;
  const scale = { ns: 1n, us: 1000n, ms: NS_PER_MS_BIG, s: NS_PER_SEC_BIG }[info.detectedUnit];
  if (scale && nanos % scale === 0n) {
    const raw = (nanos / scale).toString();
    if (parseTimestamp(raw).nanoseconds === nanos.toString()) return raw;
  }
  // Crossing a detection boundary must not silently change a unit.
  return resolved.isoUtc;
}

// ==================== Pure-JS FIPS 180-4 SHA-256 Fallback ====================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(x, n) {
  return (x >>> n) | (x << (32 - n));
}

/**
 * Pure-JS FIPS 180-4 SHA-256 over UTF-8 string, returning 64-char lowercase hex.
 */
export function sha256Hex(input) {
  const bytes = TEXT_ENCODER.encode(String(input ?? ''));
  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000);
  const bitLenLo = (bytes.length * 8) >>> 0;

  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

function bufferToHex(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Computes SHA-256, SHA-1, and SHA-512 using native Web Crypto API,
 * falling back to pure-JS SHA-256 when crypto.subtle is unavailable (e.g. non-HTTPS context).
 */
export async function computeHashes(input) {
  const src = String(input ?? '');
  const subtle = globalThis.crypto && globalThis.crypto.subtle;

  if (subtle && typeof subtle.digest === 'function') {
    const bytes = TEXT_ENCODER.encode(src);
    const [b256, b1, b512] = await Promise.all([
      subtle.digest('SHA-256', bytes),
      subtle.digest('SHA-1', bytes),
      subtle.digest('SHA-512', bytes),
    ]);
    return {
      engine: 'Web Crypto API',
      sha256: bufferToHex(b256),
      sha1: bufferToHex(b1),
      sha512: bufferToHex(b512),
    };
  }

  return {
    engine: '纯 JS 离线引擎',
    sha256: sha256Hex(src),
    sha1: null,
    sha512: null,
  };
}
