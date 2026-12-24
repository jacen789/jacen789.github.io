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
