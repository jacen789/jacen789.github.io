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
  const precision = decimals === 'adaptive' ? (idx === 0 ? (value >= 100 ? 0 : 1) : 2) : decimals;
  return `${value.toFixed(precision)} ${units[idx]}`;
}

export function formatClock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function createToast(target, defaultDurationMs = 2400, activeClass = 'show') {
  let timer = 0;
  const resolveEl = () => {
    if (typeof target !== 'string') return target;
    return typeof document !== 'undefined' && typeof document.querySelector === 'function'
      ? document.querySelector(target)
      : null;
  };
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

export function bindIds(prefix, keys, extra = null, root = typeof document !== 'undefined' ? document : null) {
  const out = {};
  if (!root || typeof root.getElementById !== 'function') return out;
  const list = typeof keys === 'string' ? keys.trim().split(/\s+/).filter(Boolean) : (Array.isArray(keys) ? keys : []);
  for (const key of list) {
    const kebab = key
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
      .toLowerCase();
    out[key] = root.getElementById(`${prefix}${kebab}`);
  }
  if (extra && typeof extra === 'object') {
    for (const [key, id] of Object.entries(extra)) {
      out[key] = typeof id === 'string' ? root.getElementById(id) : id;
    }
  }
  return out;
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
    if (tab.getAttribute?.('aria-selected') === 'true') tab.tabIndex = 0;
    else if (list.some((t) => t.getAttribute?.('aria-selected') === 'true')) tab.tabIndex = -1;
    tab.addEventListener('click', () => activate(tab, false));
    tab.addEventListener('keydown', (e) => {
      if (isImeEvent(e)) return;
      // Camera capabilities can reveal or hide a tab after initialization.
      const visible = list.filter((item) => !item.hidden && !item.disabled);
      const idx = visible.indexOf(tab);
      if (idx < 0) return;
      let next = -1;
      if (e.key === 'ArrowRight') next = (idx + 1) % visible.length;
      else if (e.key === 'ArrowLeft') next = (idx - 1 + visible.length) % visible.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = visible.length - 1;
      if (next >= 0) {
        e.preventDefault();
        activate(visible[next], true);
      }
    });
  }
  return activate;
}

export function bindRadioGroup(container, onSelect = null, itemSelector = '[role="radio"]') {
  if (!container || typeof container.addEventListener !== 'function') return () => {};
  const getItems = () => Array.from(container.querySelectorAll(itemSelector)).filter((el) => !el.disabled && !el.hidden);
  const syncTabindex = () => {
    const items = getItems();
    if (!items.length) return;
    const checked = items.find((el) => el.getAttribute('aria-checked') === 'true') || items[0];
    for (const item of items) item.tabIndex = item === checked ? 0 : -1;
  };
  const onKeyDown = (e) => {
    if (isImeEvent(e)) return;
    const items = getItems();
    if (items.length < 2) return;
    const idx = items.indexOf(e.target.closest?.(itemSelector));
    if (idx < 0) return;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % items.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const target = items[next];
    for (const item of items) item.tabIndex = item === target ? 0 : -1;
    target.focus();
    if (typeof onSelect === 'function') onSelect(target, next);
    else target.click();
  };
  syncTabindex();
  container.addEventListener('keydown', onKeyDown);
  return () => container.removeEventListener('keydown', onKeyDown);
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

export function createStateMachine(initial, transitions, onChange = null) {
  let current = initial;
  return {
    get state() { return current; },
    is(...states) { return states.includes(current); },
    can(next) { return Boolean(transitions[current]?.includes(next)); },
    transition(next, payload) {
      if (next === current || !transitions[current]?.includes(next)) return false;
      const prev = current;
      current = next;
      onChange?.(current, prev, payload);
      return true;
    },
    reset(state = initial) {
      const prev = current;
      current = state;
      if (prev !== current) onChange?.(current, prev);
    },
  };
}

export function createOverlayController(overlays = {}, onChange = null) {
  let active = null;
  const sync = (next) => {
    active = next && overlays[next] ? next : null;
    for (const [key, node] of Object.entries(overlays)) {
      if (node) node.hidden = key !== active;
    }
    onChange?.(active);
    return active;
  };
  return {
    get active() { return active; },
    isOpen(name) { return name ? active === name : active !== null; },
    open(name) { return sync(name); },
    close(name) { return (!name || active === name) ? sync(null) : active; },
    closeAll() { return sync(null); },
  };
}

export function watchAutoHideBar(bar) {
  if (!bar || typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  if (typeof CSS !== 'undefined' && CSS.supports?.('container-type', 'scroll-state')) return () => {};
  let lastY = Math.max(0, window.scrollY || 0);
  const onScroll = () => {
    const maxY = Math.max(0, (document.documentElement?.scrollHeight || 0) - (window.innerHeight || 0));
    const y = clamp(window.scrollY || 0, 0, maxY);
    if (y === lastY) return;
    bar.classList?.toggle('is-hidden', y > lastY && y > (bar.offsetHeight || 48));
    lastY = y;
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  return () => window.removeEventListener('scroll', onScroll);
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
        if (target) openDialog(target);
      });
    }
  }
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export async function compressToUrlToken(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'function' && typeof Blob !== 'undefined' && typeof Response !== 'undefined') {
    try {
      const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      const zipped = new Uint8Array(await new Response(stream).arrayBuffer());
      if (zipped.length < raw.length) return `z.${bytesToBase64Url(zipped)}`;
    } catch {
      // Fallback to raw Base64URL below
    }
  }
  return `u.${bytesToBase64Url(raw)}`;
}

export async function decompressFromUrlToken(token, maxBytes = 2 * 1024 * 1024) {
  if (typeof token !== 'string' || token.length < 3) return null;
  const mode = token.slice(0, 2);
  const body = token.slice(2);
  if (mode !== 'z.' && mode !== 'u.') return null;
  try {
    const bytes = base64UrlToBytes(body);
    if (bytes.byteLength > maxBytes) return null;
    if (mode === 'u.') return new TextDecoder().decode(bytes);
    if (typeof DecompressionStream !== 'function' || typeof Blob === 'undefined') {
      return null;
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    }
    const inflated = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      inflated.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(inflated);
  } catch {
    return null;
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

const HANDOFF_PREFIX = 'jacen789_handoff_v1:';

export function handoffSend(target, payload) {
  try {
    if (typeof sessionStorage === 'undefined') return false;
    sessionStorage.setItem(HANDOFF_PREFIX + target, JSON.stringify({ ...payload, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function handoffReceive(target, maxAgeMs = 120000) {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const key = HANDOFF_PREFIX + target;
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    sessionStorage.removeItem(key);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const age = Date.now() - parsed.at;
    if (!Number.isFinite(parsed.at) || age < 0 || age > maxAgeMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

// Only decode FileReader data URLs. A malformed or old session entry must
// never turn a local import into an HTTP request.
export async function readImageHandoff(target) {
  const payload = handoffReceive(target);
  if (!payload) return null;
  const { dataUrl, name } = payload;
  if (typeof dataUrl !== 'string' || !/^data:(?:image\/[a-z0-9.+-]+|application\/octet-stream);base64,/i.test(dataUrl)) {
    throw new TypeError('无法识别本机图片');
  }
  const blob = await (await fetch(dataUrl)).blob();
  if (!blob.size) throw new TypeError('图片为空');
  const type = blob.type === 'application/octet-stream' ? '' : blob.type;
  return new File([blob], typeof name === 'string' && name ? name : 'handoff.png', { type });
}

export function bindGlobalDropAndPaste({ onFiles = null, onText = null, target = typeof document !== 'undefined' ? document : null } = {}) {
  if (!target || typeof target.addEventListener !== 'function') return () => {};
  const isEditable = (el) => Boolean(el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable));
  const onDragOver = (e) => {
    if (onFiles && e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
    }
  };
  const onDrop = (e) => {
    if (!onFiles || !e.dataTransfer?.files?.length) return;
    e.preventDefault();
    onFiles(Array.from(e.dataTransfer.files));
  };
  const onPaste = (e) => {
    if (isEditable(e.target)) return;
    let files = e.clipboardData?.files ? Array.from(e.clipboardData.files) : [];
    if (!files.length && e.clipboardData?.items) {
      files = Array.from(e.clipboardData.items)
        .filter((item) => item?.kind === 'file')
        .map((item) => item.getAsFile?.())
        .filter(Boolean);
    }
    if (files.length && onFiles) {
      e.preventDefault();
      onFiles(files);
      return;
    }
    const text = e.clipboardData?.getData?.('text/plain');
    if (text && onText) {
      e.preventDefault();
      onText(text);
    }
  };
  target.addEventListener('dragover', onDragOver);
  target.addEventListener('drop', onDrop);
  target.addEventListener('paste', onPaste);
  return () => {
    target.removeEventListener('dragover', onDragOver);
    target.removeEventListener('drop', onDrop);
    target.removeEventListener('paste', onPaste);
  };
}

export function consumeLaunchFiles(onFiles) {
  if (typeof window === 'undefined' || typeof onFiles !== 'function') return;
  if (!window.launchQueue || typeof window.launchQueue.setConsumer !== 'function') return;
  window.launchQueue.setConsumer(async (params) => {
    if (!params?.files?.length) return;
    const files = [];
    for (const handle of params.files) {
      try {
        if (typeof handle?.getFile === 'function') files.push(await handle.getFile());
      } catch {
        // Ignore unreadable file handles cleanly
      }
    }
    if (files.length) onFiles(files);
  });
}
