import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  cleanFloat,
  formatSmartNumber,
  formatCurrencyCNY,
  evaluateExpression,
  previewExpression,
  UNIT_CATEGORIES,
  convertUnitValue,
  convertAllUnits,
  parseUnitInput,
  calcMortgageComparison,
  COMPOUND_BOUNDS,
  calcCompoundGrowth,
  calcDiscountSplit,
  parseIsoDate,
  calcDateDiff,
  addDaysToDate,
  addWorkdaysToDate,
  WORLD_TIMEZONES,
  formatTimezoneSnapshot,
} from '../js/engine.js';

import {
  STORAGE_KEY,
  MAX_TAPE_ITEMS,
  MAX_EXPR_QUERY_LENGTH,
  createDefaultStorage,
  loadStorageState,
  saveStorageState,
  pushTapeEntry,
  buildCalcShareUrl,
  parseCalcShareParams,
  buildCompoundChartPayload,
} from '../js/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

// ==================== 1. Safe Recursive-Descent Expression Parser ====================

test('evaluateExpression handles precedence, parentheses, powers, unary ops, and float cleanup accurately', () => {
  assert.equal(evaluateExpression('2 + 3 * 4').value, 14);
  assert.equal(evaluateExpression('(2 + 3) * 4').value, 20);
  assert.equal(evaluateExpression('10 - 3 - 2').value, 5);
  assert.equal(evaluateExpression('20 / 4 / 2').value, 2.5);
  assert.equal(evaluateExpression('2^3^2').value, 512);
  assert.equal(evaluateExpression('-2^2').value, -4);
  assert.equal(evaluateExpression('(-2)^2').value, 4);
  assert.equal(evaluateExpression('2^-3').value, 0.125);
  assert.equal(evaluateExpression('0.1 + 0.2').value, 0.3);
  assert.equal(evaluateExpression('12 × 5 ÷ 3 − 4').value, 16);
});

test('evaluateExpression supports dual percent/modulo, implicit multiplication, scientific functions, DEG/RAD, and ANS', () => {
  // Postfix percent vs binary modulo
  assert.equal(evaluateExpression('50%').value, 0.5);
  assert.equal(evaluateExpression('200 * 15%').value, 30);
  assert.equal(evaluateExpression('50% + 25%').value, 0.75);
  assert.equal(evaluateExpression('10 % 3').value, 1);
  assert.equal(evaluateExpression('(17) % (5)').value, 2);

  // Implicit multiplication & constants
  assert.ok(Math.abs(evaluateExpression('2π').value - 2 * Math.PI) < 1e-10);
  assert.equal(evaluateExpression('2(3 + 4)').value, 14);
  assert.equal(evaluateExpression('(2 + 3)(4 + 5)').value, 45);
  assert.equal(evaluateExpression('2ANS + 5', { ans: 10 }).value, 25);
  assert.ok(Math.abs(evaluateExpression('2e').value - 2 * Math.E) < 1e-10);
  assert.equal(evaluateExpression('2e3').value, 2000);

  // Functions in DEG and RAD
  assert.equal(evaluateExpression('sin(30)', { angleMode: 'DEG' }).value, 0.5);
  assert.equal(evaluateExpression('cos(60)', { angleMode: 'DEG' }).value, 0.5);
  assert.equal(evaluateExpression('tan(45)', { angleMode: 'DEG' }).value, 1);
  assert.equal(evaluateExpression('sin(180)', { angleMode: 'DEG' }).value, 0);
  assert.equal(evaluateExpression('cos(90)', { angleMode: 'DEG' }).value, 0);
  assert.equal(evaluateExpression('sin(pi / 2)', { angleMode: 'RAD' }).value, 1);
  assert.equal(evaluateExpression('cos(pi)', { angleMode: 'RAD' }).value, -1);

  assert.equal(evaluateExpression('sqrt(16) + √9').value, 7);
  assert.equal(evaluateExpression('log(1000)').value, 3);
  assert.equal(evaluateExpression('ln(e)').value, 1);
  assert.equal(evaluateExpression('abs(-42.5)').value, 42.5);
  assert.equal(evaluateExpression('5!').value, 120);

  // Live preview auto-closes parens and trims dangling operators
  assert.equal(previewExpression('sin(30', { angleMode: 'DEG' }).value, 0.5);
  assert.equal(previewExpression('12 + ').value, 12);
});

test('evaluateExpression safely rejects invalid syntax, domain errors, and code-injection attempts', () => {
  const badInputs = [
    '',
    '1 / 0',
    '10 % 0',
    'tan(90)',
    'sqrt(-9)',
    'log(0)',
    'ln(-1)',
    '(1 + 2',
    '1 + 2)',
    '()',
    'sin()',
    'unknownFunc(5)',
    'process.exit(1)',
    'constructor.constructor("return 1")()',
  ];
  for (const expr of badInputs) {
    const res = evaluateExpression(expr, { angleMode: 'DEG' });
    assert.equal(res.ok, false, `Expected error for "${expr}"`);
    assert.ok(typeof res.error === 'string' && res.error.length > 0);
  }
});

// ==================== 2. 10-Category Instant Multi-Unit Conversions ====================

test('All 10 unit categories exist and convert accurately (including °C/°F/K, 亩/㎡, and 1024/1000 data)', () => {
  const expectedCatIds = [
    'length', 'weight', 'area', 'volume', 'temperature',
    'speed', 'data', 'time', 'pressure', 'power',
  ];
  assert.deepEqual(UNIT_CATEGORIES.map((c) => c.id), expectedCatIds);

  // Length
  assert.equal(convertUnitValue('length', 'km', 'm', 10), 10000);
  assert.ok(Math.abs(convertUnitValue('length', 'in', 'cm', 1) - 2.54) < 1e-9);
  assert.ok(Math.abs(convertUnitValue('length', 'mi', 'km', 1) - 1.609344) < 1e-9);

  // Weight
  assert.equal(convertUnitValue('weight', 'kg', 'jin', 5), 10);
  assert.ok(Math.abs(convertUnitValue('weight', 'lb', 'kg', 1) - 0.45359237) < 1e-8);

  // Area (including 平方米 <-> 亩 <-> 公顷 <-> 平方英尺)
  assert.ok(Math.abs(convertUnitValue('area', 'ha', 'mu', 1) - 15) < 1e-9);
  assert.ok(Math.abs(convertUnitValue('area', 'mu', 'm2', 1) - 666.6666666667) < 1e-6);
  assert.ok(Math.abs(convertUnitValue('area', 'm2', 'ft2', 100) - 1076.39104167) < 1e-4);

  // Volume
  assert.equal(convertUnitValue('volume', 'm3', 'L', 1), 1000);
  assert.ok(Math.abs(convertUnitValue('volume', 'gal_us', 'L', 1) - 3.785411784) < 1e-6);

  // Temperature (°C <-> °F <-> K)
  assert.equal(convertUnitValue('temperature', 'C', 'F', 0), 32);
  assert.equal(convertUnitValue('temperature', 'C', 'K', 0), 273.15);
  assert.equal(convertUnitValue('temperature', 'C', 'F', 37), 98.6);
  assert.equal(convertUnitValue('temperature', 'C', 'F', 100), 212);
  assert.equal(convertUnitValue('temperature', 'C', 'F', -40), -40);
  assert.equal(convertUnitValue('temperature', 'F', 'C', 212), 100);
  assert.equal(convertUnitValue('temperature', 'K', 'C', 300.15), 27);

  const absZeroCheck = convertAllUnits('temperature', 'C', -300);
  assert.equal(absZeroCheck.belowAbsoluteZero, true);

  // Speed
  assert.equal(convertUnitValue('speed', 'kmh', 'mps', 36), 10);
  assert.ok(Math.abs(convertUnitValue('speed', 'kn', 'kmh', 1) - 1.852) < 1e-9);

  // Data (binary 1024 vs decimal 1000)
  assert.equal(convertUnitValue('data', 'GB', 'MB', 1, { binaryData: true }), 1024);
  assert.equal(convertUnitValue('data', 'GB', 'MB', 1, { binaryData: false }), 1000);
  assert.equal(convertUnitValue('data', 'B', 'bit', 1), 8);

  // Time
  assert.equal(convertUnitValue('time', 'd', 'h', 1), 24);
  assert.equal(convertUnitValue('time', 'h', 's', 1), 3600);

  // Pressure
  assert.ok(Math.abs(convertUnitValue('pressure', 'atm', 'kPa', 1) - 101.325) < 1e-9);
  assert.ok(Math.abs(convertUnitValue('pressure', 'bar', 'kPa', 1) - 100) < 1e-9);

  // Power
  assert.equal(convertUnitValue('power', 'kW', 'W', 1), 1000);
  assert.ok(Math.abs(convertUnitValue('power', 'hp', 'W', 1) - 745.69987158) < 1e-5);

  // Simultaneous multi-unit grid conversion returns every unit in category
  const allArea = convertAllUnits('area', 'm2', 100);
  assert.equal(allArea.items.length, UNIT_CATEGORIES.find((c) => c.id === 'area').units.length);
  assert.equal(allArea.items.find((u) => u.id === 'm2').isSource, true);
});

// ==================== 3. Mortgage, Compound Growth & Discount Finance Math ====================

test('calcMortgageComparison matches analytical Equal Installment & Equal Principal formulas and handles 0% edge case', () => {
  // 100 万, 30 年, 3.1% 年利率
  const res = calcMortgageComparison({ loanWan: 100, years: 30, annualRatePercent: 3.1 });
  const P = 1000000;
  const r = 0.031 / 12;
  const n = 360;
  const expectedEiMonthly = (P * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  const expectedEpFirst = P / n + P * r;
  const expectedEpTotalInterest = (P * r * (n + 1)) / 2;

  assert.ok(Math.abs(res.equalInstallment.monthlyPayment - expectedEiMonthly) < 0.01);
  assert.ok(Math.abs(res.equalPrincipal.firstMonthPayment - expectedEpFirst) < 0.01);
  assert.ok(Math.abs(res.equalPrincipal.totalInterest - expectedEpTotalInterest) < 0.05);
  assert.ok(res.equalPrincipal.totalInterest < res.equalInstallment.totalInterest);
  assert.ok(res.comparison.interestSavedByPrincipal > 60000);
  assert.ok(res.comparison.crossoverMonth > 100 && res.comparison.crossoverMonth < 200);

  // Schedules span all 30 years and amortize principal completely to 0
  assert.equal(res.equalInstallment.yearlySchedule.length, 30);
  assert.equal(res.equalPrincipal.yearlySchedule.length, 30);
  assert.equal(res.equalInstallment.yearlySchedule[29].remainingPrincipal, 0);
  assert.equal(res.equalPrincipal.yearlySchedule[29].remainingPrincipal, 0);

  const eiPrincipalSum = res.equalInstallment.yearlySchedule.reduce((acc, row) => acc + row.principalPaid, 0);
  const epPrincipalSum = res.equalPrincipal.yearlySchedule.reduce((acc, row) => acc + row.principalPaid, 0);
  assert.ok(Math.abs(eiPrincipalSum - P) < 0.1);
  assert.ok(Math.abs(epPrincipalSum - P) < 0.1);

  // 0% interest edge case
  const zero = calcMortgageComparison({ loanWan: 60, years: 10, annualRatePercent: 0 });
  assert.equal(zero.equalInstallment.monthlyPayment, 5000);
  assert.equal(zero.equalPrincipal.firstMonthPayment, 5000);
  assert.equal(zero.equalPrincipal.monthlyDecrease, 0);
  assert.equal(zero.equalInstallment.totalInterest, 0);
  assert.equal(zero.equalPrincipal.totalInterest, 0);
  assert.equal(zero.comparison.interestSavedByPrincipal, 0);
  assert.equal(zero.comparison.crossoverMonth, null);
});

test('calcCompoundGrowth and calcDiscountSplit compute accurate financial figures', () => {
  // Lump sum 100,000 at 6% APR compounded monthly for 1 year
  const lump = calcCompoundGrowth({ initial: 100000, monthlyDeposit: 0, annualRatePercent: 6, years: 1 });
  const expectedLump = 100000 * Math.pow(1 + 0.06 / 12, 12);
  assert.ok(Math.abs(lump.finalWealth - expectedLump) < 0.01);
  assert.equal(lump.totalPrincipal, 100000);

  // 0% yield with monthly deposit
  const zeroYield = calcCompoundGrowth({ initial: 10000, monthlyDeposit: 1000, annualRatePercent: 0, years: 5 });
  assert.equal(zeroYield.totalPrincipal, 70000);
  assert.equal(zeroYield.finalWealth, 70000);
  assert.equal(zeroYield.totalInterest, 0);

  // Discount + stackable full reduction + AA split
  const bill = calcDiscountSplit({
    originalPrice: 1000,
    discountFold: 8,
    fullThreshold: 300,
    fullReduction: 50,
    stackReduction: true,
    serviceFeePercent: 10,
    peopleCount: 4,
  });
  // 1000 * 0.8 = 800 -> floor(800 / 300) = 2 tiers -> -100 -> 700 -> +10% fee = 770 -> /4 = 192.5
  assert.equal(bill.afterDiscount, 800);
  assert.equal(bill.reductionApplied, 100);
  assert.equal(bill.serviceFee, 70);
  assert.equal(bill.finalTotal, 770);
  assert.equal(bill.perPerson, 192.5);
});

// ==================== 4. Date Diff, Workdays & World Clock Engine ====================

test('calcDateDiff, addDaysToDate, addWorkdaysToDate, and WORLD_TIMEZONES work with zero DST drift', () => {
  // Invalid calendar dates rejected
  assert.equal(parseIsoDate('2026-02-30'), null);
  assert.equal(parseIsoDate('2025-02-29'), null);
  assert.ok(parseIsoDate('2024-02-29') !== null);

  // Leap year check
  assert.equal(calcDateDiff('2024-02-28', '2024-03-01').absDays, 2);
  assert.equal(calcDateDiff('2025-02-28', '2025-03-01').absDays, 1);

  // Exact Mon -> next Mon span (7 calendar days, 5 workdays, 2 weekend days)
  const weekDiff = calcDateDiff('2026-01-05', '2026-01-12');
  assert.equal(weekDiff.ok, true);
  assert.equal(weekDiff.absDays, 7);
  assert.equal(weekDiff.weeks, 1);
  assert.equal(weekDiff.remDays, 0);
  assert.equal(weekDiff.workdays, 5);
  assert.equal(weekDiff.weekendDays, 2);
  assert.equal(weekDiff.inclusiveWorkdays, 6);

  // Reversed direction
  const rev = calcDateDiff('2026-01-12', '2026-01-05');
  assert.equal(rev.direction, -1);
  assert.equal(rev.signedDays, -7);
  assert.equal(rev.workdays, 5);

  // Add natural days & workdays across weekend boundary
  const friPlus1Work = addWorkdaysToDate('2026-01-09', 1); // Fri -> Mon
  assert.equal(friPlus1Work.dateIso, '2026-01-12');
  assert.equal(friPlus1Work.weekdayLabel, '星期一');
  assert.equal(friPlus1Work.naturalDaysSpan, 3);

  const monMinus1Work = addWorkdaysToDate('2026-01-12', -1); // Mon -> Fri
  assert.equal(monMinus1Work.dateIso, '2026-01-09');
  assert.equal(monMinus1Work.weekdayLabel, '星期五');

  const added30 = addDaysToDate('2026-01-01', 30);
  assert.equal(added30.dateIso, '2026-01-31');

  // Round-trip consistency between addWorkdaysToDate and calcDateDiff
  const target15 = addWorkdaysToDate('2026-03-02', 15);
  assert.equal(calcDateDiff('2026-03-02', target15.dateIso).workdays, 15);

  // 6 World timezones snapshot
  assert.equal(WORLD_TIMEZONES.length, 6);
  const fixedNow = new Date('2026-06-15T04:30:15Z');
  for (const tz of WORLD_TIMEZONES) {
    const snap = formatTimezoneSnapshot(fixedNow, tz);
    assert.match(snap.timeFull, /^\d{2}:\d{2}:\d{2}$/);
    assert.ok(snap.offsetLabel.startsWith('UTC'));
    assert.equal(typeof snap.isDaytime, 'boolean');
  }
  const bj = formatTimezoneSnapshot(fixedNow, WORLD_TIMEZONES[0]);
  assert.equal(bj.timeFull, '12:30:15');
  assert.equal(bj.isDaytime, true);
});

// ==================== 5. Formatting & localStorage Persistence ====================

test('formatSmartNumber, formatCurrencyCNY, and unit_calc_v1 localStorage tape persistence work cleanly', () => {
  assert.equal(cleanFloat(-0), 0);
  assert.equal(formatSmartNumber(1234567.5), '1,234,567.5');
  assert.equal(formatSmartNumber(0.00000005), '5e-8');
  assert.equal(formatCurrencyCNY(12345.6), '¥12,345.60');

  assert.equal(STORAGE_KEY, 'unit_calc_v1');
  assert.equal(MAX_TAPE_ITEMS, 50);

  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  assert.deepEqual(loadStorageState(mockStorage), createDefaultStorage());

  let tape = [];
  for (let i = 1; i <= 55; i += 1) {
    tape = pushTapeEntry(tape, { expr: `${i} + 1`, value: i + 1, formatted: String(i + 1), angleMode: 'DEG', ts: i });
  }
  assert.equal(tape.length, 50);
  assert.equal(tape[0].value, 56);

  saveStorageState({
    lastTab: 'finance',
    angleMode: 'RAD',
    ans: 56,
    tape,
    lastUnitCategory: 'temperature',
    binaryData: false,
    lastFinanceMode: 'compound',
  }, mockStorage);

  const loaded = loadStorageState(mockStorage);
  assert.equal(loaded.lastTab, 'finance');
  assert.equal(loaded.angleMode, 'RAD');
  assert.equal(loaded.ans, 56);
  assert.equal(loaded.tape.length, 50);
  assert.equal(loaded.lastUnitCategory, 'temperature');
  assert.equal(loaded.binaryData, false);
  assert.equal(loaded.lastFinanceMode, 'compound');
});

// ==================== 6. Static Hygiene, Security, SW Precache & Modern Web Guidance ====================

test('unit-calc passes zero eval/Function, zero innerHTML="", SW precache, and Modern Web Guidance checks', () => {
  const expectedFiles = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'css/unit-calc.css',
    'icons/icon.svg',
    'js/engine.js',
    'js/app.js',
  ];

  assert.ok(fs.existsSync(path.join(APP_ROOT, 'cover.webp')), 'cover.webp must be preserved');

  for (const rel of expectedFiles) {
    const abs = path.join(APP_ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing file: ${rel}`);
    const content = fs.readFileSync(abs, 'utf8');


    if (rel.endsWith('.js')) {
      assert.equal(/\beval\s*\(/.test(content), false, `${rel} must not call eval()`);
      assert.equal(/\bnew\s+Function\b/.test(content), false, `${rel} must not use new Function`);
      assert.equal(/\.innerHTML\s*=/.test(content), false, `${rel} must not assign .innerHTML`);
    }
  }

  // index.html compliance
  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'));
  assert.ok(html.includes('closedby="any"'));
  assert.ok(html.includes('role="tablist"'));
  assert.ok(html.includes('role="tabpanel"'));
  assert.ok(html.includes('role="region"'));
  assert.ok(html.includes('<table'));
  assert.ok(html.includes('type="range"'));
  assert.ok(html.includes('src="./js/app.js?v=2"'));
  assert.equal(/maximum-scale\s*=\s*1|user-scalable\s*=\s*no/i.test(html), false, 'Viewport must not block zoom');
  assert.equal(/(?:href|src)=["']\/(?!\/)/.test(html), false, 'index.html must not use root-absolute paths');

  // CSS Modern Web Guidance checks (shared/fx.css + local stylesheet)
  assert.ok(html.includes('../../shared/fx.css'));
  const css = fs.readFileSync(path.join(APP_ROOT, '../../shared/fx.css'), 'utf8') + '\n' + fs.readFileSync(path.join(APP_ROOT, 'css/unit-calc.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark;'));
  assert.ok(css.includes('accent-color: var(--brass);'));
  assert.ok(css.includes('container-type: inline-size;'));
  assert.ok(css.includes('@container (width < 580px)'));
  assert.ok(css.includes('position: sticky;'));
  assert.ok(css.includes('dialog:modal'));
  assert.ok(css.includes('dialog)::backdrop') || css.includes('dialog::backdrop'));
  assert.ok(css.includes('overscroll-behavior: contain;'));

  // app.js Modern Web Guidance & Node-safety checks
  const appJs = fs.readFileSync(path.join(APP_ROOT, 'js/app.js'), 'utf8');
  assert.ok(appJs.includes('bindDialogFallback('));
  assert.ok(appJs.includes("if (typeof window !== 'undefined' && typeof document !== 'undefined')"));
  assert.ok(appJs.includes('registerServiceWorker('));

  // Service Worker checks
  const swSrc = fs.readFileSync(path.join(APP_ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_PREFIX = 'unit-calc-';"));
  assert.equal(/\bcaches\.match\s*\(/.test(swSrc), false, 'sw.js must not use unscoped caches.match()');
  for (const precached of [
    "'./'",
    "'./index.html'",
    "'./manifest.webmanifest'",
    "'./cover.webp'",
    "'./icons/icon.svg'",
    "'./css/unit-calc.css'",
    "'./js/engine.js'",
    "'./js/app.js'",
  ]) {
    assert.ok(swSrc.includes(precached), `sw.js must precache ${precached}`);
  }

  // Manifest checks
  const manifest = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.icons[0].src, './icons/icon.svg');
});

test('calendar spans clamp anniversaries to short months in either direction', () => {
  for (const [start, end, years, months, days] of [
    ['2025-01-31', '2025-03-01', 0, 1, 1],
    ['2024-01-31', '2024-02-29', 0, 1, 0],
    ['2024-02-29', '2025-02-28', 1, 0, 0],
    ['2024-12-31', '2025-02-27', 0, 1, 27],
    ['0099-12-31', '0100-01-01', 0, 0, 1],
  ]) {
    assert.deepEqual(calcDateDiff(start, end).calendarSpan, { years, months, days });
    assert.deepEqual(calcDateDiff(end, start).calendarSpan, { years, months, days });
  }
});

test('date offsets skip weekends in either direction and reject overflow', () => {
  assert.equal(addWorkdaysToDate('2025-03-01', 5).dateIso, '2025-03-07');
  assert.equal(addWorkdaysToDate('2025-03-02', -5).dateIso, '2025-02-24');
  assert.equal(addWorkdaysToDate('2025-03-02', 0).dateIso, '2025-03-02');
  for (const offset of [addDaysToDate, addWorkdaysToDate]) {
    assert.equal(offset('9999-12-31', 1).ok, false);
    assert.equal(offset('0001-01-01', -1).ok, false);
  }
});

test('discount tiers include exact decimal thresholds despite floating point noise', () => {
  const price = { originalPrice: 100, discountFold: 8.7, fullThreshold: 87, fullReduction: 10 };
  assert.equal(calcDiscountSplit(price).finalTotal, 77);
  assert.equal(calcDiscountSplit({ ...price, originalPrice: 99.99 }).reductionApplied, 0);
  assert.equal(calcDiscountSplit({ ...price, fullThreshold: 29 }).reductionApplied, 30);
});

test('unit input accepts full-width decimals and rejects misplaced separators', () => {
  assert.equal(parseUnitInput('−１，２３４．５６'), -1234.56);
  assert.equal(parseUnitInput('+.5e-2'), 0.005);
  for (const value of ['', '1,2', '1,,000', '12.5,00', '0x10', '1e999']) {
    assert.ok(Number.isNaN(parseUnitInput(value)));
  }
  const items = convertAllUnits('length', 'm', 0.00123456789).items;
  for (const item of items) assert.equal(parseUnitInput(item.rawFormatted), item.value);
});

test('evaluateExpression rejects adjacent numbers without an operator while keeping implicit multiplication', () => {
  for (const bad of ['2 3', '12 34', '10 + 2 3', '(2 3)', '1.2.3', '2..3', '2^3 4']) {
    const res = evaluateExpression(bad);
    assert.equal(res.ok, false, `Expected adjacent-number syntax error for "${bad}"`);
  }
  // Legitimate implicit multiplication still succeeds
  assert.equal(evaluateExpression('2(3+4)').value, 14);
  assert.equal(evaluateExpression('(2+3)(4+5)').value, 45);
  assert.equal(evaluateExpression('2sin(30)', { angleMode: 'DEG' }).value, 1);
});

test('calcCompoundGrowth clamps negative rates cleanly and aligns rate/year bounds with UI', () => {
  assert.deepEqual(COMPOUND_BOUNDS, { minRate: 0, maxRate: 30, minYears: 1, maxYears: 40 });

  const neg = calcCompoundGrowth({ initial: 50000, monthlyDeposit: 1000, annualRatePercent: -15, years: 5 });
  assert.equal(neg.annualRatePercent, 0);
  assert.equal(neg.totalPrincipal, 110000);
  assert.equal(neg.finalWealth, 110000);
  assert.equal(neg.totalInterest, 0);
  assert.equal(neg.principalRatioPct, 100);
  assert.equal(neg.interestRatioPct, 0);

  const high = calcCompoundGrowth({ initial: 10000, monthlyDeposit: 0, annualRatePercent: 99, years: 99 });
  assert.equal(high.annualRatePercent, 30);
  assert.equal(high.years, 40);
  assert.equal(high.yearly.length, 40);
  assert.ok(high.principalRatioPct >= 0 && high.principalRatioPct <= 100);
  assert.ok(high.interestRatioPct >= 0 && high.interestRatioPct <= 100);

  const chartPayload = buildCompoundChartPayload(neg);
  assert.ok(chartPayload);
  assert.ok(chartPayload.title.includes('定投复利曲线'));
  assert.ok(chartPayload.raw.startsWith('年份,期末总资产(元),累计本金(元),复利收益(元)\n'));
  assert.equal(chartPayload.raw.split('\n').length, 6);
});

test('URL sharing round-trips ?angle=DEG explicitly and accepts up to 512-char expressions', () => {
  assert.equal(MAX_EXPR_QUERY_LENGTH, 512);
  const degUrl = buildCalcShareUrl('https://jacen789.github.io/tools/unit-calc/', 'sin(30)', 'DEG');
  const parsedDegUrl = new URL(degUrl);
  assert.equal(parsedDegUrl.searchParams.get('angle'), 'DEG');
  assert.equal(parsedDegUrl.searchParams.get('expr'), 'sin(30)');
  assert.deepEqual(parseCalcShareParams(parsedDegUrl.search), { expr: 'sin(30)', angleMode: 'DEG' });

  const radUrl = buildCalcShareUrl('https://jacen789.github.io/tools/unit-calc/', 'sin(pi/2)', 'RAD');
  assert.deepEqual(parseCalcShareParams(new URL(radUrl).search), { expr: 'sin(pi/2)', angleMode: 'RAD' });

  // Incoming expression longer than old 200-char cap up to 512 chars is preserved
  const longExpr = '1+'.repeat(150) + '1'; // 301 chars
  const longUrl = buildCalcShareUrl('https://jacen789.github.io/tools/unit-calc/', longExpr, 'DEG');
  assert.equal(parseCalcShareParams(new URL(longUrl).search).expr, longExpr);

  // Over-512-char query is cleanly capped at 512
  const tooLong = '9'.repeat(600);
  assert.equal(parseCalcShareParams(`?expr=${tooLong}`).expr.length, 512);

  // Verify HTML ARIA controls and Chart Craft button
  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  for (const panelId of ['panel-calc', 'panel-units', 'panel-finance', 'panel-date']) {
    assert.ok(html.includes(`aria-controls="${panelId}"`), `missing aria-controls="${panelId}"`);
  }
  assert.ok(html.includes('id="btn-compound-chart"'));
});

