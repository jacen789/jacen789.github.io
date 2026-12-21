// UNIT CALC · Pure Math, Conversion, Finance & Date Engine
// Zero DOM dependencies — 100% Node-importable and deterministic.
// Zero dynamic code execution: uses a strict recursive-descent expression parser.

const MAX_EXPRESSION_LENGTH = 512;
const MAX_PARSE_DEPTH = 64;

/**
 * Clean floating-point noise (e.g. 0.1 + 0.2 -> 0.3, -0 -> 0) without losing safe integers.
 */
export function cleanFloat(value) {
  if (!Number.isFinite(value)) return value;
  if (Object.is(value, -0) || Math.abs(value) < 1e-14) return 0;
  if (Number.isSafeInteger(value)) return value;
  if (Math.abs(value) >= 1e-13 && Math.abs(value) < 1e15) {
    const cleaned = Number(value.toPrecision(12));
    return Object.is(cleaned, -0) ? 0 : cleaned;
  }
  return value;
}

/**
 * Format numbers cleanly for calculator LCD, unit cards, and telemetry readouts.
 */
export function formatSmartNumber(value, options = {}) {
  const {
    maxDecimals = 8,
    grouping = true,
    sciUpper = 1e12,
    sciLower = 1e-6,
  } = options;

  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const cleaned = cleanFloat(value);
  if (cleaned === 0) return '0';

  const abs = Math.abs(cleaned);
  if (abs >= sciUpper || abs < sciLower) {
    const expStr = cleaned.toExponential(Math.min(maxDecimals, 8));
    return expStr.replace(/(\.\d*?[1-9])0+e/, '$1e').replace(/\.0+e/, 'e');
  }

  // Determine fixed decimal precision without overflowing significant digits
  const intDigits = abs >= 1 ? Math.floor(Math.log10(abs)) + 1 : 0;
  const decimals = Math.max(0, Math.min(maxDecimals, Math.max(0, 12 - intDigits)));
  let fixed = cleaned.toFixed(decimals);

  if (fixed.includes('.')) {
    fixed = fixed.replace(/0+$/, '').replace(/\.$/, '');
  }
  if (fixed === '-0') fixed = '0';

  if (!grouping) return fixed;

  const [intPart, decPart] = fixed.split('.');
  const neg = intPart.startsWith('-');
  const digits = neg ? intPart.slice(1) : intPart;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const signedInt = neg ? `-${grouped}` : grouped;
  return decPart !== undefined ? `${signedInt}.${decPart}` : signedInt;
}

/**
 * Format RMB currency amount cleanly (e.g. ¥12,345.67).
 */
export function formatCurrencyCNY(value, decimals = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const cleaned = cleanFloat(value);
  const neg = cleaned < 0;
  const absFixed = Math.abs(cleaned).toFixed(decimals);
  const [intPart, decPart] = absFixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = decPart !== undefined ? `${grouped}.${decPart}` : grouped;
  return `${neg ? '-' : ''}¥${body}`;
}

// ==================== 1. Safe Recursive-Descent Math Expression Parser ====================

const MATH_CONSTANTS = Object.freeze({
  pi: Math.PI,
  e: Math.E,
});

const MATH_FUNCTIONS = Object.freeze({
  sin: (x, angleMode) => {
    const rad = angleMode === 'DEG' ? (x * Math.PI) / 180 : x;
    const result = Math.sin(rad);
    return Math.abs(result) < 1e-14 ? 0 : result;
  },
  cos: (x, angleMode) => {
    const rad = angleMode === 'DEG' ? (x * Math.PI) / 180 : x;
    const result = Math.cos(rad);
    return Math.abs(result) < 1e-14 ? 0 : result;
  },
  tan: (x, angleMode) => {
    const rad = angleMode === 'DEG' ? (x * Math.PI) / 180 : x;
    const cosVal = Math.cos(rad);
    if (Math.abs(cosVal) < 1e-12) {
      throw new Error('正切值在该角度无定义');
    }
    const result = Math.sin(rad) / cosVal;
    return Math.abs(result) < 1e-14 ? 0 : result;
  },
  asin: (x, angleMode) => {
    if (x < -1 || x > 1) throw new Error('asin 定义域为 [-1, 1]');
    const rad = Math.asin(x);
    return angleMode === 'DEG' ? (rad * 180) / Math.PI : rad;
  },
  acos: (x, angleMode) => {
    if (x < -1 || x > 1) throw new Error('acos 定义域为 [-1, 1]');
    const rad = Math.acos(x);
    return angleMode === 'DEG' ? (rad * 180) / Math.PI : rad;
  },
  atan: (x, angleMode) => {
    const rad = Math.atan(x);
    return angleMode === 'DEG' ? (rad * 180) / Math.PI : rad;
  },
  sqrt: (x) => {
    if (x < 0) throw new Error('负数无法开平方');
    return Math.sqrt(x);
  },
  cbrt: (x) => Math.cbrt(x),
  log: (x) => {
    if (x <= 0) throw new Error('常用对数真数必须大于 0');
    return Math.log10(x);
  },
  ln: (x) => {
    if (x <= 0) throw new Error('自然对数真数必须大于 0');
    return Math.log(x);
  },
  abs: (x) => Math.abs(x),
  exp: (x) => Math.exp(x),
  round: (x) => Math.round(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
});

function computeFactorial(n) {
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
    throw new Error('阶乘仅支持非负整数');
  }
  if (n > 170) throw new Error('阶乘结果超出数值上限');
  let acc = 1;
  for (let i = 2; i <= n; i += 1) acc *= i;
  return acc;
}

function normalizeExpressionText(raw) {
  return String(raw ?? '')
    .replace(/,/g, '')
    .replace(/[×·✕]/g, '*')
    .replace(/[÷]/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/π/g, ' pi ')
    .replace(/√/g, ' sqrt ');
}

export function tokenizeExpression(raw) {
  const src = normalizeExpressionText(raw).trim();
  if (!src) return [];
  if (src.length > MAX_EXPRESSION_LENGTH) {
    throw new Error('表达式过长（上限 512 字符）');
  }

  const tokens = [];
  let i = 0;

  while (i < src.length) {
    const ch = src[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Number literal (supports optional decimal and scientific notation when followed by digits)
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < src.length && /[0-9]/.test(src[i + 1]))) {
      let start = i;
      let hasDot = false;
      while (i < src.length && (/[0-9]/.test(src[i]) || (!hasDot && src[i] === '.'))) {
        if (src[i] === '.') hasDot = true;
        i += 1;
      }
      // Scientific notation only if e/E is followed by optional +/- and at least one digit
      if (i < src.length && (src[i] === 'e' || src[i] === 'E')) {
        let expPos = i + 1;
        if (expPos < src.length && (src[expPos] === '+' || src[expPos] === '-')) {
          expPos += 1;
        }
        if (expPos < src.length && /[0-9]/.test(src[expPos])) {
          i = expPos;
          while (i < src.length && /[0-9]/.test(src[i])) i += 1;
        }
      }
      const numText = src.slice(start, i);
      const numVal = Number(numText);
      if (!Number.isFinite(numVal)) {
        throw new Error(`无效数字：${numText}`);
      }
      tokens.push({ type: 'NUMBER', value: numVal, raw: numText });
      continue;
    }

    // Identifier (function name or constant — letters only so √9 or sqrt9 splits cleanly)
    if (/[a-zA-Z_]/.test(ch)) {
      let start = i;
      while (i < src.length && /[a-zA-Z_]/.test(src[i])) i += 1;
      const ident = src.slice(start, i).toLowerCase();
      tokens.push({ type: 'IDENT', value: ident });
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')' });
      i += 1;
      continue;
    }
    if ('+-*/^%!'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch });
      i += 1;
      continue;
    }

    throw new Error(`不支持的字符「${ch}」`);
  }

  return tokens;
}

function canStartPrimary(token) {
  if (!token) return false;
  return token.type === 'NUMBER' || token.type === 'IDENT' || token.type === 'LPAREN';
}

/**
 * Safely evaluate a mathematical expression using a recursive-descent parser.
 * Returns { ok: true, value, formatted } or { ok: false, error }.
 */
export function evaluateExpression(raw, options = {}) {
  const angleMode = options.angleMode === 'RAD' ? 'RAD' : 'DEG';
  const ans = Number.isFinite(options.ans) ? options.ans : 0;

  try {
    const tokens = tokenizeExpression(raw);
    if (tokens.length === 0) {
      return { ok: false, error: '请输入计算表达式' };
    }

    let pos = 0;
    let depth = 0;

    const peek = (offset = 0) => tokens[pos + offset] || null;
    const consume = () => tokens[pos++];

    const enter = () => {
      depth += 1;
      if (depth > MAX_PARSE_DEPTH) {
        throw new Error('括号或函数嵌套过深');
      }
    };
    const leave = () => {
      depth -= 1;
    };

    function parseExpression() {
      enter();
      let left = parseTerm();
      while (true) {
        const tok = peek();
        if (tok && tok.type === 'OP' && (tok.value === '+' || tok.value === '-')) {
          consume();
          const right = parseTerm();
          left = tok.value === '+' ? left + right : left - right;
        } else {
          break;
        }
      }
      leave();
      return left;
    }

    function parseTerm() {
      enter();
      let left = parseUnary();
      while (true) {
        const tok = peek();
        if (!tok) break;

        if (tok.type === 'OP' && (tok.value === '*' || tok.value === '/')) {
          consume();
          const right = parseUnary();
          if (tok.value === '*') {
            left *= right;
          } else {
            if (right === 0) throw new Error('除数不能为 0');
            left /= right;
          }
          continue;
        }

        // Binary modulo when '%' is followed by a value-starting token (e.g. 10 % 3)
        if (tok.type === 'OP' && tok.value === '%' && canStartPrimary(peek(1))) {
          consume();
          const right = parseUnary();
          if (right === 0) throw new Error('取模除数不能为 0');
          left %= right;
          continue;
        }

        // Reject adjacent numbers without an operator (e.g. "2 3" or "1.2.3")
        if (tok.type === 'NUMBER') {
          throw new Error(`数字「${tok.raw ?? tok.value}」前缺少运算符`);
        }

        // Implicit multiplication (e.g. 2pi, 2(3+4), (2+3)(4+5), 2sin(30))
        if (tok.type === 'IDENT' || tok.type === 'LPAREN') {
          const right = parseUnary();
          left *= right;
          continue;
        }

        break;
      }
      leave();
      return left;
    }

    function parseUnary() {
      enter();
      const tok = peek();
      if (tok && tok.type === 'OP' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const operand = parseUnary();
        leave();
        return tok.value === '-' ? -operand : operand;
      }
      const val = parsePower();
      leave();
      return val;
    }

    function parsePower() {
      enter();
      const base = parsePostfix();
      const tok = peek();
      if (tok && tok.type === 'OP' && tok.value === '^') {
        consume();
        // Right-associative power, allowing negative exponents like 2^-3
        const exponent = parseUnary();
        const result = Math.pow(base, exponent);
        if (!Number.isFinite(result)) {
          throw new Error('幂运算结果无效或超出范围');
        }
        leave();
        return result;
      }
      leave();
      return base;
    }

    function parsePostfix() {
      enter();
      let val = parsePrimary();
      while (true) {
        const tok = peek();
        if (!tok || tok.type !== 'OP') break;
        // Postfix percent when NOT followed by a primary starter (e.g. 50%, 200 * 15%, 50% + 1)
        if (tok.value === '%' && !canStartPrimary(peek(1))) {
          consume();
          val /= 100;
          continue;
        }
        if (tok.value === '!') {
          consume();
          val = computeFactorial(val);
          continue;
        }
        break;
      }
      leave();
      return val;
    }

    function parsePrimary() {
      enter();
      const tok = peek();
      if (!tok) {
        throw new Error('表达式不完整');
      }

      if (tok.type === 'NUMBER') {
        consume();
        leave();
        return tok.value;
      }

      if (tok.type === 'IDENT') {
        consume();
        const name = tok.value;

        if (name === 'ans') {
          leave();
          return ans;
        }
        if (Object.prototype.hasOwnProperty.call(MATH_CONSTANTS, name)) {
          leave();
          return MATH_CONSTANTS[name];
        }
        if (Object.prototype.hasOwnProperty.call(MATH_FUNCTIONS, name)) {
          let arg;
          const next = peek();
          if (next && next.type === 'LPAREN') {
            consume(); // '('
            if (peek() && peek().type === 'RPAREN') {
              throw new Error(`函数 ${name}() 缺少参数`);
            }
            arg = parseExpression();
            const close = peek();
            if (!close || close.type !== 'RPAREN') {
              throw new Error(`函数 ${name}() 缺少右括号`);
            }
            consume(); // ')'
          } else if (next && (canStartPrimary(next) || (next.type === 'OP' && (next.value === '+' || next.value === '-')))) {
            // Allows shorthand like √9 -> sqrt 9
            arg = parseUnary();
          } else {
            throw new Error(`函数 ${name}() 缺少参数`);
          }
          const result = MATH_FUNCTIONS[name](arg, angleMode);
          if (!Number.isFinite(result)) {
            throw new Error(`函数 ${name}() 计算结果超出范围`);
          }
          leave();
          return result;
        }

        throw new Error(`未知函数或常量「${name}」`);
      }

      if (tok.type === 'LPAREN') {
        consume();
        if (peek() && peek().type === 'RPAREN') {
          throw new Error('括号内不能为空');
        }
        const inner = parseExpression();
        const close = peek();
        if (!close || close.type !== 'RPAREN') {
          throw new Error('缺少匹配的右括号 )');
        }
        consume();
        leave();
        return inner;
      }

      throw new Error(`意外符号「${tok.value}」`);
    }

    const rawResult = parseExpression();
    if (pos < tokens.length) {
      throw new Error(`多余符号「${tokens[pos].value}」`);
    }
    if (!Number.isFinite(rawResult)) {
      throw new Error('计算结果溢出或无定义');
    }

    const value = cleanFloat(rawResult);
    return {
      ok: true,
      value,
      formatted: formatSmartNumber(value, { maxDecimals: 10, grouping: true }),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '表达式语法错误',
    };
  }
}

/**
 * Live-typing preview evaluator: auto-closes open parentheses and trims dangling binary operators
 * so the user sees a real-time result before hitting '='.
 */
export function previewExpression(raw, options = {}) {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: false, empty: true, error: '' };

  const direct = evaluateExpression(text, options);
  if (direct.ok) return direct;

  // Attempt non-destructive preview completion: trim trailing binary operator and balance parens
  let candidate = normalizeExpressionText(text).trim();
  candidate = candidate.replace(/[+\-*/^]+$/, '').trim();
  if (!candidate) return { ok: false, empty: true, error: '' };

  let openCount = 0;
  for (const ch of candidate) {
    if (ch === '(') openCount += 1;
    else if (ch === ')') openCount -= 1;
  }
  if (openCount > 0) {
    candidate += ')'.repeat(openCount);
  }
  return evaluateExpression(candidate, options);
}

// ==================== 2. 10-Category Instant Multi-Unit Converter ====================

export const UNIT_CATEGORIES = Object.freeze([
  {
    id: 'length',
    name: '长度',
    enName: 'Length',
    defaultUnit: 'km',
    defaultValue: 10,
    presets: [
      { label: '10 km', unit: 'km', value: 10 },
      { label: '1.8 m', unit: 'm', value: 1.8 },
      { label: '6.7 in', unit: 'in', value: 6.7 },
      { label: '42.195 km', unit: 'km', value: 42.195 },
    ],
    units: [
      { id: 'km', name: '千米 / 公里', symbol: 'km', factor: 1000 },
      { id: 'm', name: '米', symbol: 'm', factor: 1 },
      { id: 'cm', name: '厘米', symbol: 'cm', factor: 0.01 },
      { id: 'mm', name: '毫米', symbol: 'mm', factor: 0.001 },
      { id: 'um', name: '微米', symbol: 'μm', factor: 1e-6 },
      { id: 'mi', name: '英里', symbol: 'mi', factor: 1609.344 },
      { id: 'yd', name: '码', symbol: 'yd', factor: 0.9144 },
      { id: 'ft', name: '英尺', symbol: 'ft', factor: 0.3048 },
      { id: 'in', name: '英寸', symbol: 'in', factor: 0.0254 },
      { id: 'nmi', name: '海里', symbol: 'nmi', factor: 1852 },
      { id: 'chi', name: '市尺', symbol: '尺', factor: 1 / 3 },
    ],
  },
  {
    id: 'weight',
    name: '重量',
    enName: 'Weight',
    defaultUnit: 'kg',
    defaultValue: 1,
    presets: [
      { label: '1 kg', unit: 'kg', value: 1 },
      { label: '500 g', unit: 'g', value: 500 },
      { label: '150 lb', unit: 'lb', value: 150 },
      { label: '1 t', unit: 't', value: 1 },
    ],
    units: [
      { id: 't', name: '公吨', symbol: 't', factor: 1000 },
      { id: 'kg', name: '千克 / 公斤', symbol: 'kg', factor: 1 },
      { id: 'jin', name: '市斤', symbol: '斤', factor: 0.5 },
      { id: 'g', name: '克', symbol: 'g', factor: 0.001 },
      { id: 'mg', name: '毫克', symbol: 'mg', factor: 1e-6 },
      { id: 'lb', name: '磅', symbol: 'lb', factor: 0.45359237 },
      { id: 'oz', name: '盎司', symbol: 'oz', factor: 0.028349523125 },
      { id: 'ct', name: '克拉', symbol: 'ct', factor: 0.0002 },
    ],
  },
  {
    id: 'area',
    name: '面积',
    enName: 'Area',
    defaultUnit: 'm2',
    defaultValue: 100,
    presets: [
      { label: '100 ㎡', unit: 'm2', value: 100 },
      { label: '1 亩', unit: 'mu', value: 1 },
      { label: '1 公顷', unit: 'ha', value: 1 },
      { label: '1000 ft²', unit: 'ft2', value: 1000 },
    ],
    units: [
      { id: 'm2', name: '平方米', symbol: '㎡', factor: 1 },
      { id: 'mu', name: '市亩', symbol: '亩', factor: 2000 / 3 },
      { id: 'ha', name: '公顷', symbol: 'ha', factor: 10000 },
      { id: 'km2', name: '平方千米', symbol: 'km²', factor: 1e6 },
      { id: 'ft2', name: '平方英尺', symbol: 'ft²', factor: 0.09290304 },
      { id: 'acre', name: '英亩', symbol: 'acre', factor: 4046.8564224 },
      { id: 'ping', name: '坪', symbol: '坪', factor: 400 / 121 },
      { id: 'cm2', name: '平方厘米', symbol: 'cm²', factor: 1e-4 },
      { id: 'in2', name: '平方英寸', symbol: 'in²', factor: 0.00064516 },
    ],
  },
  {
    id: 'volume',
    name: '体积',
    enName: 'Volume',
    defaultUnit: 'L',
    defaultValue: 1,
    presets: [
      { label: '1 L', unit: 'L', value: 1 },
      { label: '500 mL', unit: 'mL', value: 500 },
      { label: '1 gal', unit: 'gal_us', value: 1 },
      { label: '1 m³', unit: 'm3', value: 1 },
    ],
    units: [
      { id: 'm3', name: '立方米', symbol: 'm³', factor: 1000 },
      { id: 'L', name: '升', symbol: 'L', factor: 1 },
      { id: 'mL', name: '毫升', symbol: 'mL', factor: 0.001 },
      { id: 'gal_us', name: '美制加仑', symbol: 'gal', factor: 3.785411784 },
      { id: 'fl_oz', name: '美制液盎司', symbol: 'fl oz', factor: 0.0295735295625 },
      { id: 'cup', name: '标准量杯', symbol: 'cup', factor: 0.2365882365 },
      { id: 'ft3', name: '立方英尺', symbol: 'ft³', factor: 28.316846592 },
      { id: 'bbl', name: '石油桶', symbol: 'bbl', factor: 158.987294928 },
    ],
  },
  {
    id: 'temperature',
    name: '温度',
    enName: 'Temperature',
    defaultUnit: 'C',
    defaultValue: 37,
    isAffine: true,
    presets: [
      { label: '0 °C 冰点', unit: 'C', value: 0 },
      { label: '37 °C 体温', unit: 'C', value: 37 },
      { label: '100 °C 沸点', unit: 'C', value: 100 },
      { label: '72 °F 室温', unit: 'F', value: 72 },
    ],
    units: [
      {
        id: 'C',
        name: '摄氏度',
        symbol: '°C',
        toBase: (v) => v,
        fromBase: (c) => c,
      },
      {
        id: 'F',
        name: '华氏度',
        symbol: '°F',
        toBase: (v) => ((v - 32) * 5) / 9,
        fromBase: (c) => (c * 9) / 5 + 32,
      },
      {
        id: 'K',
        name: '开尔文',
        symbol: 'K',
        toBase: (v) => v - 273.15,
        fromBase: (c) => c + 273.15,
      },
      {
        id: 'R',
        name: '兰氏度',
        symbol: '°R',
        toBase: (v) => ((v - 491.67) * 5) / 9,
        fromBase: (c) => ((c + 273.15) * 9) / 5,
      },
    ],
  },
  {
    id: 'speed',
    name: '速度',
    enName: 'Speed',
    defaultUnit: 'kmh',
    defaultValue: 100,
    presets: [
      { label: '120 km/h', unit: 'kmh', value: 120 },
      { label: '10 m/s', unit: 'mps', value: 10 },
      { label: '60 mph', unit: 'mph', value: 60 },
      { label: '30 kn', unit: 'kn', value: 30 },
    ],
    units: [
      { id: 'kmh', name: '千米/时', symbol: 'km/h', factor: 1 / 3.6 },
      { id: 'mps', name: '米/秒', symbol: 'm/s', factor: 1 },
      { id: 'mph', name: '英里/时', symbol: 'mph', factor: 0.44704 },
      { id: 'kn', name: '海里/时 · 节', symbol: 'kn', factor: 1852 / 3600 },
      { id: 'fts', name: '英尺/秒', symbol: 'ft/s', factor: 0.3048 },
      { id: 'mach', name: '马赫 (海平面)', symbol: 'Ma', factor: 340.29 },
    ],
  },
  {
    id: 'data',
    name: '数据存储',
    enName: 'Data',
    defaultUnit: 'GB',
    defaultValue: 1,
    supportsBinaryToggle: true,
    presets: [
      { label: '1 GB', unit: 'GB', value: 1 },
      { label: '512 GB', unit: 'GB', value: 512 },
      { label: '1 TB', unit: 'TB', value: 1 },
      { label: '100 MB', unit: 'MB', value: 100 },
    ],
    units: [
      { id: 'bit', name: '比特', symbol: 'bit', factor: 0.125, decFactor: 0.125 },
      { id: 'B', name: '字节', symbol: 'B', factor: 1, decFactor: 1 },
      { id: 'KB', name: '千字节', symbol: 'KB', factor: 1024, decFactor: 1e3 },
      { id: 'MB', name: '兆字节', symbol: 'MB', factor: 1024 ** 2, decFactor: 1e6 },
      { id: 'GB', name: '吉字节', symbol: 'GB', factor: 1024 ** 3, decFactor: 1e9 },
      { id: 'TB', name: '太字节', symbol: 'TB', factor: 1024 ** 4, decFactor: 1e12 },
      { id: 'PB', name: '拍字节', symbol: 'PB', factor: 1024 ** 5, decFactor: 1e15 },
    ],
  },
  {
    id: 'time',
    name: '时间',
    enName: 'Time',
    defaultUnit: 'h',
    defaultValue: 24,
    presets: [
      { label: '1 天', unit: 'd', value: 1 },
      { label: '24 小时', unit: 'h', value: 24 },
      { label: '1 周', unit: 'wk', value: 1 },
      { label: '1 年', unit: 'yr', value: 1 },
    ],
    units: [
      { id: 'ms', name: '毫秒', symbol: 'ms', factor: 0.001 },
      { id: 's', name: '秒', symbol: 's', factor: 1 },
      { id: 'min', name: '分钟', symbol: 'min', factor: 60 },
      { id: 'h', name: '小时', symbol: 'h', factor: 3600 },
      { id: 'd', name: '天', symbol: 'd', factor: 86400 },
      { id: 'wk', name: '周', symbol: 'wk', factor: 604800 },
      { id: 'mo', name: '平均月', symbol: 'mo', factor: 2629746 },
      { id: 'yr', name: '儒略年', symbol: 'yr', factor: 31557600 },
    ],
  },
  {
    id: 'pressure',
    name: '压强',
    enName: 'Pressure',
    defaultUnit: 'atm',
    defaultValue: 1,
    presets: [
      { label: '1 atm', unit: 'atm', value: 1 },
      { label: '1 bar', unit: 'bar', value: 1 },
      { label: '35 psi 胎压', unit: 'psi', value: 35 },
      { label: '100 kPa', unit: 'kPa', value: 100 },
    ],
    units: [
      { id: 'Pa', name: '帕斯卡', symbol: 'Pa', factor: 1 },
      { id: 'kPa', name: '千帕', symbol: 'kPa', factor: 1000 },
      { id: 'MPa', name: '兆帕', symbol: 'MPa', factor: 1e6 },
      { id: 'bar', name: '巴', symbol: 'bar', factor: 1e5 },
      { id: 'psi', name: '磅/平方英寸', symbol: 'psi', factor: 6894.757293168 },
      { id: 'atm', name: '标准大气压', symbol: 'atm', factor: 101325 },
      { id: 'mmHg', name: '毫米汞柱', symbol: 'mmHg', factor: 133.322387415 },
    ],
  },
  {
    id: 'power',
    name: '功率',
    enName: 'Power',
    defaultUnit: 'kW',
    defaultValue: 100,
    presets: [
      { label: '1 kW', unit: 'kW', value: 1 },
      { label: '100 kW 车机', unit: 'kW', value: 100 },
      { label: '200 HP 马力', unit: 'hp', value: 200 },
      { label: '1500 W 家电', unit: 'W', value: 1500 },
    ],
    units: [
      { id: 'W', name: '瓦特', symbol: 'W', factor: 1 },
      { id: 'kW', name: '千瓦', symbol: 'kW', factor: 1000 },
      { id: 'MW', name: '兆瓦', symbol: 'MW', factor: 1e6 },
      { id: 'hp_m', name: '公制马力', symbol: 'PS', factor: 735.49875 },
      { id: 'hp', name: '英制马力', symbol: 'HP', factor: 745.6998715822702 },
      { id: 'btu_h', name: '英热/时', symbol: 'BTU/h', factor: 0.2930710701722222 },
      { id: 'kcal_h', name: '千卡/时', symbol: 'kcal/h', factor: 1.163 },
    ],
  },
]);

export function getUnitCategory(categoryId) {
  return UNIT_CATEGORIES.find((cat) => cat.id === categoryId) || null;
}

function getUnitFactor(unit, binaryData) {
  if (binaryData === false && typeof unit.decFactor === 'number') {
    return unit.decFactor;
  }
  return unit.factor;
}

/**
 * Convert a single value from one unit to another inside the same category.
 */
export function convertUnitValue(categoryId, fromUnitId, toUnitId, value, options = {}) {
  const category = getUnitCategory(categoryId);
  if (!category) throw new Error(`未知单位分类：${categoryId}`);
  const fromUnit = category.units.find((u) => u.id === fromUnitId);
  const toUnit = category.units.find((u) => u.id === toUnitId);
  if (!fromUnit || !toUnit) throw new Error('未知单位编号');
  if (!Number.isFinite(value)) return Number.NaN;

  if (fromUnit.id === toUnit.id) return cleanFloat(value);

  if (category.isAffine) {
    const base = fromUnit.toBase(value);
    return cleanFloat(toUnit.fromBase(base));
  }

  const binaryData = options.binaryData !== false;
  const base = value * getUnitFactor(fromUnit, binaryData);
  return cleanFloat(base / getUnitFactor(toUnit, binaryData));
}

// Accept decimal input and pasted, consistently grouped thousands.
export function parseUnitInput(text) {
  const input = String(text).normalize('NFKC').trim().replace(/^−/, '-');
  if (!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(input)) {
    return Number.NaN;
  }
  const value = Number(input.replace(/,/g, ''));
  return Number.isFinite(value) ? value : Number.NaN;
}

/**
 * Convert one value in a source unit to ALL units in its category simultaneously.
 */
export function convertAllUnits(categoryId, fromUnitId, value, options = {}) {
  const category = getUnitCategory(categoryId);
  if (!category) throw new Error(`未知单位分类：${categoryId}`);
  const fromUnit = category.units.find((u) => u.id === fromUnitId) || category.units[0];
  const binaryData = options.binaryData !== false;
  const validNumber = typeof value === 'number' && Number.isFinite(value);

  let baseValue = Number.NaN;
  if (validNumber) {
    baseValue = category.isAffine
      ? fromUnit.toBase(value)
      : value * getUnitFactor(fromUnit, binaryData);
  }

  const belowAbsoluteZero = Boolean(category.id === 'temperature' && validNumber && baseValue < -273.15 - 1e-9);

  const items = category.units.map((unit) => {
    let converted = Number.NaN;
    if (validNumber) {
      if (unit.id === fromUnit.id) {
        converted = cleanFloat(value);
      } else if (category.isAffine) {
        converted = cleanFloat(unit.fromBase(baseValue));
      } else {
        converted = cleanFloat(baseValue / getUnitFactor(unit, binaryData));
      }
    }
    return {
      id: unit.id,
      name: unit.name,
      symbol: unit.symbol,
      isSource: unit.id === fromUnit.id,
      value: converted,
      formatted: validNumber ? formatSmartNumber(converted, { maxDecimals: 7, grouping: true }) : '—',
      rawFormatted: Number.isFinite(converted) ? String(converted) : '',
    };
  });

  return {
    categoryId: category.id,
    categoryName: category.name,
    fromUnitId: fromUnit.id,
    inputValue: validNumber ? cleanFloat(value) : Number.NaN,
    binaryData,
    belowAbsoluteZero,
    items,
  };
}

// ==================== 3. Loan, Compound Interest & Discount/Split Finance Engine ====================

/**
 * Compare Equal Installment (等额本息) vs Equal Principal (等额本金) mortgages
 * with exact month-by-month amortization aggregated by year. Handles 0% interest cleanly.
 */
export function calcMortgageComparison({ loanWan = 100, years = 30, annualRatePercent = 3.1 } = {}) {
  const safeLoanWan = Math.max(0, Number(loanWan) || 0);
  const safeYears = Math.max(1, Math.min(50, Math.round(Number(years) || 1)));
  const safeRate = Math.max(0, Math.min(30, Number(annualRatePercent) || 0));

  const principal = safeLoanWan * 10000;
  const totalMonths = safeYears * 12;
  const monthlyRate = safeRate / 100 / 12;

  // --- Equal Installment (等额本息) ---
  let eiMonthlyPayment = 0;
  if (principal > 0) {
    if (monthlyRate === 0) {
      eiMonthlyPayment = principal / totalMonths;
    } else {
      const factor = Math.pow(1 + monthlyRate, totalMonths);
      eiMonthlyPayment = (principal * monthlyRate * factor) / (factor - 1);
    }
  }

  let eiRemaining = principal;
  let eiTotalInterest = 0;
  let eiTotalPayment = 0;
  const eiYearly = [];

  for (let year = 1; year <= safeYears; year += 1) {
    let yearPayment = 0;
    let yearPrincipal = 0;
    let yearInterest = 0;
    for (let m = 1; m <= 12; m += 1) {
      const monthIdx = (year - 1) * 12 + m;
      const interest = eiRemaining * monthlyRate;
      let principalPaid = eiMonthlyPayment - interest;
      let payment = eiMonthlyPayment;
      if (monthIdx === totalMonths || principalPaid > eiRemaining) {
        principalPaid = Math.max(0, eiRemaining);
        payment = principalPaid + interest;
      }
      eiRemaining = Math.max(0, eiRemaining - principalPaid);
      yearPayment += payment;
      yearPrincipal += principalPaid;
      yearInterest += interest;
      eiTotalInterest += interest;
      eiTotalPayment += payment;
    }
    eiYearly.push({
      year,
      monthlyAvg: cleanFloat(yearPayment / 12),
      payment: cleanFloat(yearPayment),
      principalPaid: cleanFloat(yearPrincipal),
      interestPaid: cleanFloat(yearInterest),
      remainingPrincipal: cleanFloat(eiRemaining),
    });
  }

  // --- Equal Principal (等额本金) ---
  const epMonthlyPrincipal = principal / totalMonths;
  const epFirstMonthPayment = epMonthlyPrincipal + principal * monthlyRate;
  const epLastMonthPayment = epMonthlyPrincipal + epMonthlyPrincipal * monthlyRate;
  const epMonthlyDecrease = epMonthlyPrincipal * monthlyRate;

  let epRemaining = principal;
  let epTotalInterest = 0;
  let epTotalPayment = 0;
  let crossoverMonth = null;
  const epYearly = [];

  for (let year = 1; year <= safeYears; year += 1) {
    let yearPayment = 0;
    let yearPrincipal = 0;
    let yearInterest = 0;
    let firstMonthInYear = 0;
    let lastMonthInYear = 0;

    for (let m = 1; m <= 12; m += 1) {
      const monthIdx = (year - 1) * 12 + m;
      const interest = epRemaining * monthlyRate;
      const principalPaid = monthIdx === totalMonths ? Math.max(0, epRemaining) : epMonthlyPrincipal;
      const payment = principalPaid + interest;

      if (m === 1) firstMonthInYear = payment;
      if (m === 12) lastMonthInYear = payment;
      if (crossoverMonth === null && monthlyRate > 0 && payment <= eiMonthlyPayment) {
        crossoverMonth = monthIdx;
      }

      epRemaining = Math.max(0, epRemaining - principalPaid);
      yearPayment += payment;
      yearPrincipal += principalPaid;
      yearInterest += interest;
      epTotalInterest += interest;
      epTotalPayment += payment;
    }

    epYearly.push({
      year,
      firstMonthInYear: cleanFloat(firstMonthInYear),
      lastMonthInYear: cleanFloat(lastMonthInYear),
      payment: cleanFloat(yearPayment),
      principalPaid: cleanFloat(yearPrincipal),
      interestPaid: cleanFloat(yearInterest),
      remainingPrincipal: cleanFloat(epRemaining),
    });
  }

  const eiPrincipalShare = eiTotalPayment > 0 ? (principal / eiTotalPayment) * 100 : 100;
  const epPrincipalShare = epTotalPayment > 0 ? (principal / epTotalPayment) * 100 : 100;

  const combinedYearly = eiYearly.map((eiRow, idx) => {
    const epRow = epYearly[idx];
    return {
      year: eiRow.year,
      eiPayment: eiRow.payment,
      eiInterest: eiRow.interestPaid,
      eiRemaining: eiRow.remainingPrincipal,
      epPayment: epRow.payment,
      epInterest: epRow.interestPaid,
      epRemaining: epRow.remainingPrincipal,
      epFirstMonth: epRow.firstMonthInYear,
      epLastMonth: epRow.lastMonthInYear,
    };
  });

  return {
    loanWan: safeLoanWan,
    principal: cleanFloat(principal),
    years: safeYears,
    totalMonths,
    annualRatePercent: safeRate,
    equalInstallment: {
      monthlyPayment: cleanFloat(eiMonthlyPayment),
      totalInterest: cleanFloat(eiTotalInterest),
      totalPayment: cleanFloat(eiTotalPayment),
      principalSharePct: cleanFloat(eiPrincipalShare),
      interestSharePct: cleanFloat(100 - eiPrincipalShare),
      yearlySchedule: eiYearly,
    },
    equalPrincipal: {
      firstMonthPayment: cleanFloat(epFirstMonthPayment),
      lastMonthPayment: cleanFloat(epLastMonthPayment),
      monthlyDecrease: cleanFloat(epMonthlyDecrease),
      monthlyPrincipal: cleanFloat(epMonthlyPrincipal),
      totalInterest: cleanFloat(epTotalInterest),
      totalPayment: cleanFloat(epTotalPayment),
      principalSharePct: cleanFloat(epPrincipalShare),
      interestSharePct: cleanFloat(100 - epPrincipalShare),
      yearlySchedule: epYearly,
    },
    comparison: {
      interestSavedByPrincipal: cleanFloat(Math.max(0, eiTotalInterest - epTotalInterest)),
      firstMonthDiff: cleanFloat(epFirstMonthPayment - eiMonthlyPayment),
      crossoverMonth,
      combinedYearly,
    },
  };
}

export const COMPOUND_BOUNDS = Object.freeze({
  minRate: 0,
  maxRate: 30,
  minYears: 1,
  maxYears: 40,
});

/**
 * Calculate regular investment compound growth with monthly compounding (end-of-month deposit).
 */
export function calcCompoundGrowth({
  initial = 50000,
  monthlyDeposit = 3000,
  annualRatePercent = 6,
  years = 15,
} = {}) {
  const safeInitial = Math.max(0, Number(initial) || 0);
  const safeMonthly = Math.max(0, Number(monthlyDeposit) || 0);
  const safeRate = Math.max(COMPOUND_BOUNDS.minRate, Math.min(COMPOUND_BOUNDS.maxRate, Number(annualRatePercent) || 0));
  const safeYears = Math.max(
    COMPOUND_BOUNDS.minYears,
    Math.min(COMPOUND_BOUNDS.maxYears, Math.round(Number(years) || COMPOUND_BOUNDS.minYears)),
  );

  const monthlyRate = safeRate / 100 / 12;
  let balance = safeInitial;
  let totalPrincipal = safeInitial;
  const yearly = [];

  for (let year = 1; year <= safeYears; year += 1) {
    for (let m = 1; m <= 12; m += 1) {
      balance = balance * (1 + monthlyRate) + safeMonthly;
      totalPrincipal += safeMonthly;
    }
    const interest = balance - totalPrincipal;
    yearly.push({
      year,
      principal: cleanFloat(totalPrincipal),
      interest: cleanFloat(interest),
      balance: cleanFloat(balance),
    });
  }

  const finalWealth = cleanFloat(balance);
  const cleanPrincipal = cleanFloat(totalPrincipal);
  const totalInterest = cleanFloat(finalWealth - cleanPrincipal);
  const principalRatioPct = finalWealth > 0
    ? cleanFloat(Math.max(0, Math.min(100, (cleanPrincipal / finalWealth) * 100)))
    : 100;
  const interestRatioPct = cleanFloat(Math.max(0, Math.min(100, 100 - principalRatioPct)));
  const multiple = cleanPrincipal > 0 ? cleanFloat(finalWealth / cleanPrincipal) : 1;

  return {
    initial: safeInitial,
    monthlyDeposit: safeMonthly,
    annualRatePercent: safeRate,
    years: safeYears,
    finalWealth,
    totalPrincipal: cleanPrincipal,
    totalInterest,
    principalRatioPct,
    interestRatioPct,
    multiple,
    yearly,
  };
}

/**
 * Calculate everyday discount (打折), threshold reduction (满减), service fee, and AA per-person split.
 */
export function calcDiscountSplit({
  originalPrice = 680,
  discountFold = 8.5,
  fullThreshold = 300,
  fullReduction = 40,
  stackReduction = true,
  serviceFeePercent = 0,
  peopleCount = 4,
} = {}) {
  const safeOriginal = Math.max(0, Number(originalPrice) || 0);
  const safeFold = Math.max(0.1, Math.min(10, Number(discountFold) || 10));
  const safeThreshold = Math.max(0, Number(fullThreshold) || 0);
  const safeReduction = Math.max(0, Number(fullReduction) || 0);
  const safeFeePct = Math.max(0, Math.min(50, Number(serviceFeePercent) || 0));
  const safePeople = Math.max(1, Math.min(200, Math.round(Number(peopleCount) || 1)));

  const afterDiscount = safeOriginal * (safeFold / 10);
  let reductionApplied = 0;
  if (safeThreshold > 0 && safeReduction > 0) {
    // A threshold such as 100 × 0.87 can be just below the integer tier.
    const ratio = afterDiscount / safeThreshold;
    const fullTiers = Math.floor(ratio + Number.EPSILON * ratio * 2);
    const tiers = stackReduction ? fullTiers : Math.min(1, fullTiers);
    reductionApplied = Math.min(afterDiscount, tiers * safeReduction);
  }

  const netSubtotal = Math.max(0, afterDiscount - reductionApplied);
  const serviceFee = netSubtotal * (safeFeePct / 100);
  const finalTotal = netSubtotal + serviceFee;
  const savedAmount = Math.max(0, safeOriginal - netSubtotal);
  const effectiveFold = safeOriginal > 0 ? (netSubtotal / safeOriginal) * 10 : 10;
  const perPerson = finalTotal / safePeople;

  return {
    originalPrice: cleanFloat(safeOriginal),
    discountFold: cleanFloat(safeFold),
    afterDiscount: cleanFloat(afterDiscount),
    reductionApplied: cleanFloat(reductionApplied),
    serviceFee: cleanFloat(serviceFee),
    finalTotal: cleanFloat(finalTotal),
    savedAmount: cleanFloat(savedAmount),
    effectiveFold: cleanFloat(effectiveFold),
    peopleCount: safePeople,
    perPerson: cleanFloat(perPerson),
  };
}

// ==================== 4. Location-Agnostic Date, Workday & World Clock Engine ====================

const MS_PER_DAY = 86400000;
const WEEKDAY_LABELS = Object.freeze(['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']);
const WEEKDAY_SHORT = Object.freeze(['周日', '周一', '周二', '周三', '周四', '周五', '周六']);

// Date.UTC treats years 0–99 as 1900–1999. Preserve the entered year instead.
function utcMidnight(year, monthIndex, day) {
  const date = new Date(0);
  return date.setUTCFullYear(year, monthIndex, day);
}

export function parseIsoDate(isoStr) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoStr ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;

  const utcMs = utcMidnight(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year
    || check.getUTCMonth() !== month - 1
    || check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, utcMs, date: check };
}

export function formatIsoDate(utcDate) {
  const d = utcDate instanceof Date ? utcDate : new Date(utcDate);
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getWeekdayInfo(isoStr) {
  const parsed = parseIsoDate(isoStr);
  if (!parsed) return null;
  const idx = parsed.date.getUTCDay();
  return {
    index: idx,
    label: WEEKDAY_LABELS[idx],
    shortLabel: WEEKDAY_SHORT[idx],
    isWeekend: idx === 0 || idx === 6,
  };
}

function isUtcWeekday(utcMs) {
  const dow = new Date(utcMs).getUTCDay();
  return dow !== 0 && dow !== 6;
}

function computeCalendarYMD(earlier, later) {
  // Clamp the original day to the target month before counting leftover days.
  function anniversary(months) {
    const monthIndex = earlier.month - 1 + months;
    const lastDay = new Date(utcMidnight(earlier.year, monthIndex + 1, 0)).getUTCDate();
    return utcMidnight(earlier.year, monthIndex, Math.min(earlier.day, lastDay));
  }

  let months = (later.year - earlier.year) * 12 + later.month - earlier.month;
  if (anniversary(months) > later.utcMs) months -= 1;
  return {
    years: Math.floor(months / 12),
    months: months % 12,
    days: (later.utcMs - anniversary(months)) / MS_PER_DAY,
  };
}

function countWorkdays(startMs, days) {
  let count = Math.floor(days / 7) * 5;
  for (let i = 1; i <= days % 7; i += 1) {
    if (isUtcWeekday(startMs + i * MS_PER_DAY)) count += 1;
  }
  return count;
}

/**
 * Calculate exact calendar span, weeks+days, approximate months/years, and Mon-Fri workdays
 * between two YYYY-MM-DD dates using pure UTC arithmetic (zero DST drift).
 */
export function calcDateDiff(startIso, endIso) {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (!start || !end) {
    return { ok: false, error: '请输入有效的 YYYY-MM-DD 日期' };
  }

  const signedDays = Math.round((end.utcMs - start.utcMs) / MS_PER_DAY);
  const direction = signedDays === 0 ? 0 : signedDays > 0 ? 1 : -1;
  const absDays = Math.abs(signedDays);

  const earlier = signedDays >= 0 ? start : end;
  const later = signedDays >= 0 ? end : start;

  // Count workdays in (earlier, later] so workdays + weekendDays === absDays,
  // and also compute inclusive [earlier, later] workdays for schedule planning.
  const workdays = countWorkdays(earlier.utcMs, absDays);
  const weekendDays = absDays - workdays;
  const startIsWeekday = isUtcWeekday(earlier.utcMs);
  const inclusiveWorkdays = workdays + (startIsWeekday ? 1 : 0);
  const calendarSpan = computeCalendarYMD(earlier, later);

  return {
    ok: true,
    startIso: formatIsoDate(start.date),
    endIso: formatIsoDate(end.date),
    startWeekday: WEEKDAY_LABELS[start.date.getUTCDay()],
    endWeekday: WEEKDAY_LABELS[end.date.getUTCDay()],
    direction,
    signedDays,
    absDays,
    weeks: Math.floor(absDays / 7),
    remDays: absDays % 7,
    calendarSpan,
    approxMonths: cleanFloat(absDays / 30.436875),
    approxYears: cleanFloat(absDays / 365.25),
    workdays,
    weekendDays,
    inclusiveWorkdays,
  };
}

function dateOffsetResult(start, targetMs) {
  const date = new Date(targetMs);
  const year = date.getUTCFullYear();
  if (!Number.isFinite(year) || year < 1 || year > 9999) {
    return { ok: false, error: '推算日期超出 0001 至 9999 年范围，请调整天数' };
  }
  const dow = date.getUTCDay();
  return {
    ok: true,
    startIso: formatIsoDate(start.date),
    dateIso: formatIsoDate(date),
    year,
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    weekdayIndex: dow,
    weekdayLabel: WEEKDAY_LABELS[dow],
    isWeekend: dow === 0 || dow === 6,
  };
}

export function addDaysToDate(startIso, deltaDays) {
  const start = parseIsoDate(startIso);
  if (!start) return { ok: false, error: '请输入有效起始日期' };

  const safeDelta = Math.trunc(Number(deltaDays) || 0);
  const targetMs = start.utcMs + safeDelta * MS_PER_DAY;
  const result = dateOffsetResult(start, targetMs);
  if (!result.ok) return result;
  return {
    ...result,
    deltaDays: safeDelta,
    workdaysInSpan: countWorkdays(Math.min(start.utcMs, targetMs), Math.abs(safeDelta)),
  };
}

export function addWorkdaysToDate(startIso, deltaWorkdays) {
  const start = parseIsoDate(startIso);
  if (!start) return { ok: false, error: '请输入有效起始日期' };

  const safeDelta = Math.trunc(Number(deltaWorkdays) || 0);
  const step = safeDelta >= 0 ? 1 : -1;
  if (!Number.isSafeInteger(safeDelta)) return { ok: false, error: '请输入有效工作日数' };
  let remaining = Math.abs(safeDelta);
  let cursorMs = start.utcMs;

  // Leave at least one day to walk so weekend starts always land on a weekday.
  if (remaining > 5) {
    const weeks = Math.floor((remaining - 1) / 5);
    cursorMs += step * weeks * 7 * MS_PER_DAY;
    remaining -= weeks * 5;
  }
  while (remaining > 0) {
    cursorMs += step * MS_PER_DAY;
    if (isUtcWeekday(cursorMs)) remaining -= 1;
  }

  const result = dateOffsetResult(start, cursorMs);
  if (!result.ok) return result;
  return {
    ...result,
    deltaWorkdays: safeDelta,
    naturalDaysSpan: (cursorMs - start.utcMs) / MS_PER_DAY,
  };
}

export const WORLD_TIMEZONES = Object.freeze([
  { id: 'beijing', city: '北京', enCity: 'Beijing', region: '中国', iana: 'Asia/Shanghai', standardOffset: 'UTC+8' },
  { id: 'tokyo', city: '东京', enCity: 'Tokyo', region: '日本', iana: 'Asia/Tokyo', standardOffset: 'UTC+9' },
  { id: 'london', city: '伦敦', enCity: 'London', region: '英国', iana: 'Europe/London', standardOffset: 'UTC+0' },
  { id: 'newyork', city: '纽约', enCity: 'New York', region: '美国', iana: 'America/New_York', standardOffset: 'UTC-5' },
  { id: 'sf', city: '旧金山', enCity: 'San Francisco', region: '美国', iana: 'America/Los_Angeles', standardOffset: 'UTC-8' },
  { id: 'sydney', city: '悉尼', enCity: 'Sydney', region: '澳大利亚', iana: 'Australia/Sydney', standardOffset: 'UTC+10' },
]);

const TIMEZONE_FORMATTERS = new Map();

function getTimezoneFormatter(iana) {
  let fmt = TIMEZONE_FORMATTERS.get(iana);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: iana,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'shortOffset',
    });
    TIMEZONE_FORMATTERS.set(iana, fmt);
  }
  return fmt;
}

/**
 * Format a live world-clock snapshot for a given IANA time zone using cached Intl.DateTimeFormat.
 */
export function formatTimezoneSnapshot(nowDate, tzItem, refIana = 'Asia/Shanghai') {
  const date = nowDate instanceof Date ? nowDate : new Date(nowDate);

  const getParts = (iana) => {
    const fmt = getTimezoneFormatter(iana);
    const map = {};
    for (const part of fmt.formatToParts(date)) {
      map[part.type] = part.value;
    }
    return map;
  };

  const parts = getParts(tzItem.iana);
  const refParts = tzItem.iana === refIana ? parts : getParts(refIana);

  const isoDay = `${parts.year}-${parts.month}-${parts.day}`;
  const refIsoDay = `${refParts.year}-${refParts.month}-${refParts.day}`;
  const dayDiff = calcDateDiff(refIsoDay, isoDay);
  let dayDeltaLabel = '与北京同日';
  if (tzItem.iana === refIana) {
    dayDeltaLabel = '基准时区';
  } else if (dayDiff.ok) {
    if (dayDiff.signedDays > 0) dayDeltaLabel = '比北京快 1 天';
    else if (dayDiff.signedDays < 0) dayDeltaLabel = '比北京慢 1 天';
  }

  const weekdayInfo = getWeekdayInfo(isoDay);
  const hourNum = Number(parts.hour);
  const isDaytime = hourNum >= 6 && hourNum < 18;
  const offsetRaw = String(parts.timeZoneName || tzItem.standardOffset).replace(/^GMT/, 'UTC');
  const offsetLabel = offsetRaw === 'UTC' ? 'UTC+0' : offsetRaw;

  return {
    id: tzItem.id,
    city: tzItem.city,
    enCity: tzItem.enCity,
    region: tzItem.region,
    iana: tzItem.iana,
    hm: `${parts.hour}:${parts.minute}`,
    sec: parts.second,
    timeFull: `${parts.hour}:${parts.minute}:${parts.second}`,
    dateIso: isoDay,
    dateDisplay: `${parts.month}月${parts.day}日`,
    weekday: weekdayInfo ? weekdayInfo.shortLabel : '',
    offsetLabel,
    dayDeltaLabel,
    isDaytime,
  };
}
