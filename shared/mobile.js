// One fullscreen control follows the visible panel. Orientation is always
// measured from the actual viewport, including split windows and installed PWAs.
function installScreenMode() {
  const root = document.documentElement;
  const stage = document.querySelector('[data-screen-stage]');
  const gate = document.querySelector('[data-landscape-only]');
  if (!stage || !gate || window.screenMode) return;

  const actions = gate.querySelector('[data-landscape-actions]');
  const message = gate.querySelector('[data-landscape-status]');
  const slots = [...document.querySelectorAll('[data-screen-slot]')];
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.setAttribute('data-screen-toggle', '');
  toggle.setAttribute('data-screen-control', '');
  const toast = document.createElement('div');
  toast.className = 'screen-mode-toast';
  toast.setAttribute('data-screen-status', '');
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  document.body.append(toast);

  let blocked = false;
  let locked = false;
  let pending = false;
  let timer;
  const touch = () => Boolean(window.matchMedia?.('(pointer: coarse)')?.matches || navigator.maxTouchPoints);
  const fullscreen = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  const isActive = () => fullscreen() || locked;
  const canLock = () => touch() && typeof screen.orientation?.lock === 'function';
  const canEnter = () => Boolean(root.requestFullscreen || root.webkitRequestFullscreen)
    && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled) !== false
    && !window.matchMedia?.('(display-mode: fullscreen)')?.matches;
  const tooNarrow = () => window.innerWidth <= window.innerHeight;

  function notify(text) {
    window.clearTimeout(timer);
    message.textContent = blocked ? text : '';
    toast.textContent = blocked ? '' : text;
    toast.hidden = !toast.textContent;
    if (text) timer = window.setTimeout(() => notify(''), 4600);
  }

  function visible(node) {
    if (node.closest('[hidden],[inert],[aria-hidden="true"],dialog:not([open])')) return false;
    for (let p = node; p && p !== root; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return getComputedStyle(node).pointerEvents !== 'none';
  }

  function placeButton() {
    const active = isActive();
    const available = canEnter() || canLock();
    const dialog = document.querySelector('[data-screen-stage] dialog[open]');
    const slot = blocked ? actions : dialog?.querySelector('[data-screen-slot]')
      || slots.find(node => node.dataset.screenSlot && visible(node)) || slots.find(visible) || document.body;
    if (toggle.parentElement !== slot) slot.append(toggle);
    const exit = fullscreen() ? '退出全屏' : '退出横屏';
    const enter = canLock() ? (canEnter() ? '横屏全屏' : '切换横屏') : '进入全屏';
    const label = active ? exit : enter;
    // Fullscreen alone cannot rotate a phone with no orientation API.
    toggle.hidden = !active && (!available || (blocked && touch() && !canLock()));
    toggle.className = 'screen-mode-btn' + (active ? ' screen-mode-btn--exit' : '')
      + (slot.dataset.screenSlot === 'overlay-corner' || slot === document.body ? ' screen-mode-btn--corner' : '');
    toggle.textContent = active || blocked ? label : '⛶';
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('aria-pressed', String(active));
    toggle.title = active ? label + ' (Esc)' : label;
    root.dataset.screenMode = blocked ? 'blocked' : active ? 'active' : available ? 'idle' : 'unsupported';
  }

  function sync() {
    const previous = blocked;
    blocked = tooNarrow();
    if (blocked !== previous) {
      stage.inert = blocked;
      notify('');
    }
    if (blocked) {
      gate.dataset.touch = String(touch());
      placeButton();
      if (!gate.open) {
        if (gate.showModal) gate.showModal();
        else gate.setAttribute('open', '');
      }
    } else {
      if (gate.open) {
        if (gate.close) gate.close();
        else gate.removeAttribute('open');
      }
      placeButton();
    }
    if (blocked !== previous) window.dispatchEvent(new CustomEvent('screen-block-change', { detail: { blocked } }));
  }

  function unlock() {
    if (!locked) return;
    locked = false;
    try { screen.orientation?.unlock?.(); } catch { /* already released by the system */ }
  }

  async function switchMode() {
    if (pending) return;
    pending = true;
    notify('');
    try {
      if (isActive()) {
        unlock();
        if (fullscreen()) {
          const exit = document.exitFullscreen || document.webkitExitFullscreen;
          try { await exit?.call(document); } catch { notify('请用系统手势或 Esc 退出全屏'); }
        }
      } else {
        if (canEnter()) {
          try {
            if (root.requestFullscreen) await root.requestFullscreen();
            else await root.webkitRequestFullscreen();
          } catch { /* The orientation API may still work in standalone mode. */ }
        }
        if (canLock()) {
          const inFullscreen = fullscreen();
          try {
            await screen.orientation.lock('landscape');
            locked = true;
            if (inFullscreen && !fullscreen()) unlock();
          } catch { /* Manual rotation stays available. */ }
        }
        if (!isActive() || (!locked && tooNarrow())) {
          notify(touch() ? '浏览器未能切换，请手动横持设备。' : '请手动加宽窗口。');
        }
      }
    } finally {
      pending = false;
      sync();
    }
  }

  toggle.addEventListener('click', switchMode);
  gate.addEventListener('cancel', event => {
    event.preventDefault();
    if (isActive()) switchMode();
  });
  gate.addEventListener('close', () => { if (tooNarrow()) sync(); });
  for (const type of ['keydown', 'keyup']) {
    window.addEventListener(type, event => {
      if (blocked) event.stopImmediatePropagation();
      else if (type === 'keydown' && event.key === 'Escape' && locked && !fullscreen()
        && !document.querySelector('dialog[open]')) switchMode();
    }, true);
  }
  for (const type of ['fullscreenchange', 'webkitfullscreenchange']) {
    document.addEventListener(type, () => {
      if (!fullscreen()) unlock();
      sync();
    });
  }
  for (const type of ['resize', 'orientationchange', 'pageshow']) {
    window.addEventListener(type, sync, { passive: true });
  }
  // Ignore changes on the button itself to avoid re-entrant observer callbacks.
  const observer = new MutationObserver(sync);
  const watched = new Set();
  for (const slot of slots) {
    for (let p = slot; p && p !== document.body; p = p.parentElement) {
      if (watched.has(p)) break;
      watched.add(p);
      observer.observe(p, { attributes: true, attributeFilter: ['hidden', 'open', 'inert', 'aria-hidden', 'class', 'style', 'data-state'] });
    }
  }
  window.screenMode = {
    sync, isActive,
    get blocked() { return blocked; },
    whenReady(start) {
      if (!blocked) return start();
      window.addEventListener('screen-block-change', start, { once: true });
    },
  };
  sync();
}

if (typeof document !== 'undefined') installScreenMode();
