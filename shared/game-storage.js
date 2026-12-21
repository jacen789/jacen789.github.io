// Some embedded browsers throw SecurityError on the property access itself,
// before the game's getItem/setItem guards can run.
let warned = false;

export function gameStorage({ silent = false } = {}) {
  try {
    if (globalThis.localStorage) return globalThis.localStorage;
  } catch {
    // Play with this game's in-memory defaults.
  }
  if (!silent && !warned && typeof document !== 'undefined' && document.body) {
    warned = true;
    const notice = document.createElement('div');
    notice.setAttribute('role', 'status');
    notice.textContent = '浏览器禁用了本地存储，本次战绩不会保存。';
    notice.style.cssText = 'position:fixed;inset:12px 10px auto;z-index:9999;pointer-events:none;text-align:center;background:#172532;color:#fff;padding:8px;border-radius:8px;font:14px/1.5 system-ui';
    document.body.append(notice);
    setTimeout(() => notice.remove(), 5000);
  }
  return null;
}

export function readJson(key, fallback = null, opts) {
  const storage = opts && 'storage' in opts ? opts.storage : gameStorage(opts);
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeJson(key, value, opts) {
  const storage = opts && 'storage' in opts ? opts.storage : gameStorage(opts);
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const DAILY_STAMPS_KEY = 'jacen789_daily_stamps_v1';

export function getDailyStampDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return Number.isNaN(d.getTime()) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
}

function shiftUtcDateKey(dateKey, deltaDays) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function recordDailyStamp(slug, info = {}, opts = { silent: true }) {
  if (!slug || typeof slug !== 'string') return false;
  const dateKey = typeof info.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(info.dateKey)
    ? info.dateKey
    : getDailyStampDateKey();
  const prev = readJson(DAILY_STAMPS_KEY, null, opts);
  const days = prev && typeof prev.days === 'object' && prev.days ? { ...prev.days } : {};
  const dayMap = days[dateKey] && typeof days[dateKey] === 'object' ? { ...days[dateKey] } : {};
  const existing = dayMap[slug];
  const score = Number.isFinite(info.score) ? Math.round(info.score) : 0;
  const label = typeof info.label === 'string' ? info.label.slice(0, 48) : '';
  dayMap[slug] = {
    score: existing ? Math.max(Number(existing.score) || 0, score) : score,
    label: label || existing?.label || '',
    at: Date.now(),
  };
  days[dateKey] = dayMap;

  // Keep the most recent 45 calendar days so local storage stays tiny.
  const keys = Object.keys(days).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
  while (keys.length > 45) delete days[keys.shift()];

  return writeJson(DAILY_STAMPS_KEY, { v: 1, days }, opts);
}

export function readDailyStamps(dateKey = getDailyStampDateKey(), opts = { silent: true }) {
  const raw = readJson(DAILY_STAMPS_KEY, null, opts);
  const days = raw && typeof raw.days === 'object' && raw.days ? raw.days : {};
  const today = days[dateKey] && typeof days[dateKey] === 'object' ? days[dateKey] : {};
  const slugs = Object.keys(today);

  let totalStamps = 0;
  for (const map of Object.values(days)) {
    if (map && typeof map === 'object') totalStamps += Object.keys(map).length;
  }

  let streakDays = 0;
  let cursor = slugs.length > 0 ? dateKey : shiftUtcDateKey(dateKey, -1);
  while (days[cursor] && Object.keys(days[cursor]).length > 0 && streakDays < 45) {
    streakDays += 1;
    cursor = shiftUtcDateKey(cursor, -1);
  }

  return {
    dateKey,
    today,
    slugs,
    count: slugs.length,
    streakDays,
    totalStamps,
  };
}
