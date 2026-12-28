// Browser helpers shared by the landing page and the game.

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export async function registerServiceWorker(path = './sw.js', scope = './') {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  if (window.location?.protocol === 'file:') return;
  if (typeof document !== 'undefined' && document.readyState !== 'complete') {
    await new Promise(resolve => window.addEventListener('load', resolve, { once: true }));
  }
  try {
    return await navigator.serviceWorker.register(path, { scope });
  } catch {
    return null;
  }
}

export function downloadBlob(blob, filename, revokeMs = 15000) {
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

export function isOutsideDialog(dialog, event) {
  if (!dialog || !event || event.target !== dialog) return false;
  const r = dialog.getBoundingClientRect();
  return event.clientY < r.top || event.clientY > r.top + r.height
    || event.clientX < r.left || event.clientX > r.left + r.width;
}

export function el(tag, props = null, ...children) {
  const node = document.createElement(tag);
  if (typeof props === 'string') {
    if (props) node.className = props;
  } else if (props) {
    for (const [key, val] of Object.entries(props)) {
      if (val === undefined || val === null || val === false) continue;
      if (key === 'className' || key === 'class') node.className = String(val);
      else if (key === 'text') node.textContent = String(val);
      else if (key === 'dataset' && typeof val === 'object') {
        for (const [dk, dv] of Object.entries(val)) {
          if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
        }
      } else if (key === 'style' && typeof val === 'object') {
        for (const [sk, sv] of Object.entries(val)) {
          if (sv === undefined || sv === null) continue;
          if (sk.startsWith('--')) node.style.setProperty(sk, String(sv));
          else node.style[sk] = String(sv);
        }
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

export const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgEl(tag, attrs = null, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  if (typeof attrs === 'string') {
    if (attrs) node.setAttribute('class', attrs);
  } else if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === undefined || val === null || val === false) continue;
      if (key === 'text') node.textContent = String(val);
      else if (key === 'className') node.setAttribute('class', String(val));
      else node.setAttribute(key, String(val));
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' || typeof child === 'number' ? String(child) : child);
  }
  return node;
}

export function watchReducedMotion(onChange) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (typeof onChange === 'function') onChange(mq.matches);
  const handler = (e) => onChange?.(e.matches);
  mq.addEventListener?.('change', handler);
  return () => mq.removeEventListener?.('change', handler);
}

export function openDialog(dialog, options = {}) {
  if (!dialog) return;
  // A pointer released over the backdrop must not dismiss a dialog that
  // opened mid-drag. Restore light dismissal on the next deliberate press.
  if (options?.duringDrag && dialog.closedBy === 'any') {
    dialog.closedBy = 'closerequest';
    const restore = () => {
      window.removeEventListener('pointerdown', restore, true);
      dialog.removeEventListener('close', restore);
      dialog.closedBy = 'any';
    };
    window.addEventListener('pointerdown', restore, true);
    dialog.addEventListener('close', restore);
  }
  if ('returnValue' in dialog) dialog.returnValue = '';
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute?.('open', '');
  }
}

export function closeDialog(dialog, returnValue) {
  if (!dialog) return;
  if (typeof dialog.close === 'function') {
    if (dialog.open !== false) {
      if (returnValue !== undefined) dialog.close(returnValue);
      else dialog.close();
    }
  } else {
    dialog.removeAttribute?.('open');
  }
}

export function bindDialogFallback(dialog, triggerBtn = null, signal = undefined) {
  if (!dialog) return;
  const opts = signal ? { signal } : undefined;
  if (triggerBtn && typeof HTMLButtonElement !== 'undefined' && !('commandForElement' in HTMLButtonElement.prototype)) {
    triggerBtn.addEventListener('click', () => openDialog(dialog), opts);
  }
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    let pressedOutside = false;
    let sawPointerDown = false;
    dialog.addEventListener('pointerdown', (event) => {
      sawPointerDown = true;
      pressedOutside = isOutsideDialog(dialog, event);
    }, opts);
    dialog.addEventListener('pointerup', (event) => {
      if (pressedOutside && isOutsideDialog(dialog, event)) closeDialog(dialog);
      pressedOutside = false;
    }, opts);
    dialog.addEventListener('click', (event) => {
      if (sawPointerDown) {
        sawPointerDown = false;
        return;
      }
      if (isOutsideDialog(dialog, event)) closeDialog(dialog);
    }, opts);
  }
}

export async function shareContent({ title = '', text = '', url = '', files = null } = {}) {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const payload = {};
    if (title) payload.title = String(title);
    if (text) payload.text = String(text);
    if (url) payload.url = String(url);
    if (Array.isArray(files) && files.length && typeof navigator.canShare === 'function' && navigator.canShare({ files })) {
      payload.files = files;
    }
    try {
      await navigator.share(payload);
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
    }
  }
  const fallback = url || text || title;
  if (fallback && await copyText(fallback)) return 'copied';
  return 'unsupported';
}
