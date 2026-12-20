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
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  if (anchor.style) anchor.style.display = 'none';
  document.body?.appendChild?.(anchor);
  anchor.click?.();
  anchor.remove?.();
  const timer = setTimeout(() => URL.revokeObjectURL?.(url), revokeMs);
  timer?.unref?.();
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

export function createToast(target, defaultDurationMs = 2400, activeClass = 'show') {
  let timer = 0;
  const resolveEl = () => (typeof target === 'string' && typeof document !== 'undefined'
    ? document.querySelector(target)
    : target);
  return function showToast(message, durationMs = defaultDurationMs, tone = '') {
    const node = resolveEl();
    if (!node) return;
    node.textContent = String(message ?? '');
    if (tone) node.dataset.tone = tone;
    else delete node.dataset.tone;
    if (activeClass === 'hidden') node.hidden = false;
    else node.classList.add(activeClass);
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (activeClass === 'hidden') node.hidden = true;
      else node.classList.remove(activeClass);
    }, durationMs);
  };
}

export function isImeEvent(event) {
  return Boolean(event && (event.isComposing || event.keyCode === 229));
}

export function isOutsideDialog(dialog, event) {
  if (!dialog || !event || event.target !== dialog) return false;
  const r = dialog.getBoundingClientRect();
  return event.clientY < r.top || event.clientY > r.top + r.height
    || event.clientX < r.left || event.clientX > r.left + r.width;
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

export function el(tag, props = null, ...children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, val] of Object.entries(props)) {
      if (val === undefined || val === null || val === false) continue;
      if (key === 'className' || key === 'class') node.className = String(val);
      else if (key === 'text') node.textContent = String(val);
      else if (key === 'dataset' && typeof val === 'object') {
        for (const [dk, dv] of Object.entries(val)) node.dataset[dk] = String(dv);
      } else if (key.startsWith('on') && typeof val === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (val === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(val));
      }
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' || typeof child === 'number' ? String(child) : child);
  }
  return node;
}

export function bindTablist(tabs, onSelect) {
  const list = Array.from(tabs || []);
  const activate = (tab, moveFocus = false) => {
    for (const item of list) {
      const selected = item === tab;
      item.setAttribute('aria-selected', String(selected));
      item.tabIndex = selected ? 0 : -1;
    }
    if (moveFocus) tab.focus();
    onSelect(tab, list.indexOf(tab));
  };

  for (const tab of list) {
    tab.addEventListener('click', () => activate(tab, false));
    tab.addEventListener('keydown', (e) => {
      const idx = list.indexOf(tab);
      let next = -1;
      if (e.key === 'ArrowRight') next = (idx + 1) % list.length;
      else if (e.key === 'ArrowLeft') next = (idx - 1 + list.length) % list.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = list.length - 1;
      if (next >= 0) {
        e.preventDefault();
        activate(list[next], true);
      }
    });
  }
  return activate;
}

export function watchReducedMotion(onChange) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (typeof onChange === 'function') onChange(mq.matches);
  const handler = (e) => onChange?.(e.matches);
  mq.addEventListener?.('change', handler);
  return () => mq.removeEventListener?.('change', handler);
}

export function bindDialogFallback(dialog, triggerBtn = null, signal = undefined) {
  if (!dialog) return;
  const opts = signal ? { signal } : undefined;
  if (triggerBtn && typeof HTMLButtonElement !== 'undefined' && !('commandForElement' in HTMLButtonElement.prototype)) {
    triggerBtn.addEventListener('click', () => {
      if (!dialog.open) dialog.showModal();
    }, opts);
  }
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (isOutsideDialog(dialog, event)) dialog.close();
    }, opts);
  }
}

export function bindDialogFallbacks(root = typeof document !== 'undefined' ? document : null) {
  if (!root) return;
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    for (const dialog of root.querySelectorAll('dialog[closedby="any"]')) {
      bindDialogFallback(dialog);
    }
  }
  if (typeof HTMLButtonElement !== 'undefined' && !('commandForElement' in HTMLButtonElement.prototype)) {
    for (const btn of root.querySelectorAll('button[command="show-modal"][commandfor]')) {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.getAttribute('commandfor'));
        if (target && typeof target.showModal === 'function' && !target.open) target.showModal();
      });
    }
  }
}
