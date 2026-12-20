/**
 * Shared application utility kit (Node-safe, zero runtime dependencies).
 * Eliminates repeated browser plumbing across games, tools, and portal:
 * SW registration, Blob/text downloads, clipboard copy, byte formatting,
 * accessible status toasts, DPR canvas sizing, and numeric helpers.
 */

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function registerServiceWorker(path = './sw.js', scope = './') {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  if (window.location?.protocol === 'file:') return;
  const register = () => {
    navigator.serviceWorker.register(path, { scope }).catch(() => {});
  };
  if (typeof document !== 'undefined' && document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}

export function downloadBlob(blob, filename, revokeMs = 1500) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), revokeMs);
  return true;
}

export function downloadText(text, filename, mime = 'text/plain;charset=utf-8') {
  if (typeof Blob === 'undefined') return false;
  return downloadBlob(new Blob([text], { type: mime }), filename);
}

export async function copyText(text) {
  const value = String(text ?? '');
  if (!value) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback below when clipboard permission is denied or context is restricted.
    }
  }
  if (typeof document === 'undefined') return false;
  const area = document.createElement('textarea');
  area.value = value;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;inset:0;opacity:0;pointer-events:none;';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = typeof document.execCommand === 'function' && document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

export function formatBytes(bytes, decimals = 1) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${Math.round(n)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(decimals)} ${units[idx]}`;
}

export function createToast(target, defaultDurationMs = 2400) {
  let timer = 0;
  const resolveEl = () => (typeof target === 'string' && typeof document !== 'undefined'
    ? document.querySelector(target)
    : target);
  return function showToast(message, durationMs = defaultDurationMs, tone = '') {
    const el = resolveEl();
    if (!el) return;
    el.textContent = String(message ?? '');
    if (tone) el.dataset.tone = tone;
    else delete el.dataset.tone;
    el.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => {
      el.classList.remove('show');
    }, durationMs);
  };
}

export function resizeCanvasDpr(canvas, width, height, maxDpr = 2) {
  const dpr = typeof window !== 'undefined'
    ? Math.min(maxDpr, Math.max(1, window.devicePixelRatio || 1))
    : 1;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const pixelW = Math.round(w * dpr);
  const pixelH = Math.round(h * dpr);
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }
  return { width: w, height: h, dpr };
}
