// Keep the original controls mounted so switching panes preserves edits and files.
function installMobileLayout() {
  const phone = matchMedia('(max-width: 980px), (pointer: coarse) and (max-height: 540px)');
  const { mobile: app = '', orientation = 'landscape' } = document.querySelector('script[data-mobile]')?.dataset || {};
  const layouts = {
    'pixel-lab': [['.studio-body', '预览 格式与尺寸 画框与水印 检查与导出', '.stage-column',
      '.compress-settings', '.frame-settings', '.privacy-settings, .panel-section--export']],
    'pdf-forge': [['.studio-grid', '预览 队列 版式 水印 导出', '.preview-stage', '.queue-rail',
      '.panel-card:nth-child(1)', '.panel-card:nth-child(2)', '.panel-card:nth-child(3), .export-dock']],
    'text-forge': [
      ['#panel-diff', '编辑 差异结果', '.editor-area', '.diff-results'],
      ['#panel-cleaner', '编辑 清洗 统计', '.cleaner-main-col', '.cleaner-deck-col', '.telemetry-grid'],
      ['#panel-json-csv', '编辑 表格', '.conversion-editor', '.table-preview-card'],
      ['#panel-encode', '编解码 时间戳 摘要', '.codec-card', '.ts-card', '.hash-card']
    ]
  };

  for (const [selector, labels, ...groups] of layouts[app] || []) {
    const root = document.querySelector(selector);
    if (!root) continue;
    const panes = groups.map(group => [...root.querySelectorAll(group)]);
    if (panes.some(nodes => !nodes.length)) continue;
    const nav = document.createElement('nav');
    nav.className = 'mobile-pages';
    nav.setAttribute('aria-label', '切换工作区');
    // The first inspector pane follows the always-visible desktop work area.
    const firstSetting = { 'pixel-lab': 1, 'pdf-forge': 2 }[app] ?? 0;
    function select(index) {
      panes.forEach((nodes, i) => {
        nav.children[i].setAttribute('aria-pressed', String(i === index));
        nodes.forEach(node => node.toggleAttribute('data-mobile-away', i !== index));
      });
      if (firstSetting) {
        for (const pane of root.querySelectorAll('.inspector, .inspector-rail, .inspector-scroll')) pane.scrollTop = 0;
      }
      if (phone.matches) {
        const scroller = root.closest('.app-shell > main, .app-shell > .studio-body, .app-shell > .studio-grid');
        if (scroller) scroller.scrollTop = 0;
        window.dispatchEvent(new Event('resize'));
      }
    }
    labels.split(' ').forEach((label, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => select(index));
      nav.append(button);
    });
    root.append(nav);
    document.documentElement.classList.add('has-mobile-pages');
    if (firstSetting) {
      phone.addEventListener?.('change', () => {
        const selected = nav.querySelector('[aria-pressed="true"]');
        if (!phone.matches && [...nav.children].indexOf(selected) < firstSetting) select(firstSetting);
        if (phone.matches && !root.closest('[data-has-pages="true"], [data-has-files="true"]')) select(0);
      });
    }
    select(phone.matches ? 0 : firstSetting);
  }

  installScreenMode({ orientation });
}

const SCREEN_PROMPT_DISMISS_KEY = 'jacen789_screen_prompt_dismissed_v1';

function readSessionDismissed() {
  try {
    return window.sessionStorage?.getItem(SCREEN_PROMPT_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSessionDismissed() {
  try {
    window.sessionStorage?.setItem(SCREEN_PROMPT_DISMISS_KEY, '1');
  } catch {
    // Restricted WebViews may throw SecurityError when accessing sessionStorage.
  }
}

function injectScreenModeStyles() {
  if (document.getElementById('screen-mode-style')) return;
  const style = document.createElement('style');
  style.id = 'screen-mode-style';
  style.textContent = `
/* Reserve a separate strip. Full-viewport games and fixed overlays share its inset. */
html[data-screen-mode="prompt"] {
  --screen-prompt-height: calc(53px + env(safe-area-inset-top, 0px));
}
html[data-screen-mode="prompt"] [data-screen-stage] {
  position: relative;
  top: var(--screen-prompt-height);
  height: calc(100vh - var(--screen-prompt-height));
  height: calc(100dvh - var(--screen-prompt-height));
}
html[data-screen-mode="prompt"] [data-screen-layer] {
  top: var(--screen-prompt-height);
}
.screen-mode-prompt {
  position: fixed;
  inset: 0 0 auto;
  z-index: 9990;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: var(--screen-prompt-height);
  padding: calc(4px + env(safe-area-inset-top, 0px)) max(8px, env(safe-area-inset-right)) 4px max(12px, env(safe-area-inset-left));
  border-bottom: 1px solid #34404f;
  background: #101a28;
  color: #e6eef8;
  font: 600 13px/1.3 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  box-sizing: border-box;
}
.screen-mode-prompt[hidden] { display: none !important; }
.screen-mode-prompt--inline {
  position: relative;
  flex-shrink: 0;
  width: 100%;
  z-index: 30;
}
.screen-mode-text {
  min-width: 0;
  color: #dbe7f3;
  text-wrap: balance;
}
.screen-mode-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  flex-shrink: 0;
  min-width: 30px;
  min-height: 30px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(15, 23, 38, 0.72);
  color: #dce8f5;
  font: 600 12px/1.2 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  cursor: pointer;
  white-space: nowrap;
  touch-action: manipulation;
  box-sizing: border-box;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 120ms ease;
}
.screen-mode-btn[hidden] { display: none !important; }
.screen-mode-btn:hover {
  background: rgba(92, 200, 255, 0.16);
  border-color: rgba(92, 200, 255, 0.45);
  color: #ffffff;
}
.screen-mode-btn:focus-visible {
  outline: 2px solid #5cc8ff;
  outline-offset: 2px;
}
.screen-mode-btn--icon {
  padding: 0;
  width: 30px;
  height: 30px;
  font-size: 14px;
}
.screen-mode-btn--primary {
  padding: 0 11px;
  border-color: transparent;
  background: #e2a84b;
  color: #0b101b;
  font-weight: 700;
}
.screen-mode-btn--primary:hover {
  background: #f0bc68;
  border-color: transparent;
  color: #0b101b;
}
.screen-mode-btn--accent {
  padding: 0 11px;
  border-color: rgba(226, 168, 75, 0.52);
  background: rgba(226, 168, 75, 0.18);
  color: #fde68a;
  font-weight: 700;
}
.screen-mode-btn--accent:hover {
  background: rgba(226, 168, 75, 0.3);
  border-color: rgba(226, 168, 75, 0.78);
  color: #fffbeb;
}
.screen-mode-btn--exit {
  padding: 0 10px;
  background: rgba(92, 200, 255, 0.2);
  border-color: rgba(92, 200, 255, 0.58);
  color: #e0f2fe;
  font-weight: 700;
}
.screen-mode-btn--exit:hover {
  background: rgba(92, 200, 255, 0.32);
  border-color: rgba(92, 200, 255, 0.85);
  color: #ffffff;
}
.screen-mode-btn--dismiss {
  padding: 0 9px;
  border-color: transparent;
  background: rgba(148, 163, 184, 0.16);
  color: #cbd5e1;
}
.screen-mode-btn--dismiss:hover {
  background: rgba(148, 163, 184, 0.28);
  border-color: transparent;
  color: #ffffff;
}
.screen-mode-btn--float {
  position: fixed;
  top: calc(env(safe-area-inset-top, 0px) + 12px);
  right: calc(env(safe-area-inset-right, 0px) + 12px);
  z-index: 9992;
  min-height: 34px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.42);
  backdrop-filter: blur(10px);
}
.screen-mode-btn--overlay-corner {
  position: absolute;
  top: calc(env(safe-area-inset-top, 0px) + 12px);
  right: calc(env(safe-area-inset-right, 0px) + 12px);
  z-index: 25;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.4);
  backdrop-filter: blur(8px);
}
.screen-mode-toast {
  position: fixed;
  bottom: calc(env(safe-area-inset-bottom, 0px) + 16px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 9995;
  max-width: calc(100vw - 24px);
  padding: 7px 14px;
  border-radius: 999px;
  border: 1px solid rgba(226, 168, 75, 0.36);
  background: rgba(11, 17, 29, 0.92);
  color: #fde68a;
  font: 500 12px/1.35 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  pointer-events: none;
  white-space: nowrap;
}
.screen-mode-toast[hidden] { display: none !important; }
.screen-mode-prompt .screen-mode-btn {
  min-width: 48px;
  min-height: 44px;
  font-size: 13px;
  padding-inline: 12px;
  border-radius: 10px;
}
.screen-mode-btn--icon { width: 40px; height: 40px; font-size: 17px; }
.screen-mode-btn--exit { min-height: 40px; }
@media (pointer: coarse) {
  .screen-mode-btn--icon { width: 44px; height: 44px; }
  .screen-mode-btn--exit { min-height: 44px; }
}
@media (max-width: 380px) {
  .screen-mode-btn--exit { padding: 0 6px; font-size: 12px; }
  .screen-mode-prompt { gap: 5px; }
  .screen-mode-prompt .screen-mode-btn { padding-inline: 8px; }
}
@media (prefers-reduced-motion: reduce) {
  .screen-mode-btn { transition: none; }
}
`;
  (document.head || document.documentElement).append(style);
}

function isElementVisible(el) {
  if (!el || el.nodeType !== 1) return false;
  if (typeof el.closest === 'function' && (el.closest('[hidden]') || el.closest('[inert]'))) return false;
  if (typeof window.getComputedStyle === 'function') {
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {
      if (cur.hidden) return false;
      const cs = window.getComputedStyle(cur);
      if (cs) {
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
        if (cur === el && cs.pointerEvents === 'none') return false;
      }
      cur = cur.parentElement;
    }
  }
  return true;
}

function installScreenMode({ orientation = 'landscape' } = {}) {
  const root = document.documentElement;
  if (!root || !document.body || document.querySelector('[data-screen-toggle]')) return;

  const isToolShell = !location.pathname.includes('/games/')
    ? document.querySelector('.app-shell')
    : null;
  const isTouch = () =>
    Boolean(window.matchMedia?.('(pointer: coarse)')?.matches) || (navigator.maxTouchPoints || 0) > 0;
  const isPortrait = () => (window.innerHeight || 0) > (window.innerWidth || 0);
  const wantLandscape = orientation === 'landscape';

  let targetConfig = null;
  let orientationLocked = false;
  let dismissed = readSessionDismissed();
  let pending = false;
  let statusTimer = 0;

  const getTargetEl = () => targetConfig?.element || root;
  const getRequestFn = (el = getTargetEl()) => el?.requestFullscreen || el?.webkitRequestFullscreen || null;
  const getExitFn = () => document.exitFullscreen || document.webkitExitFullscreen || null;
  const supportsFullscreen = () =>
    Boolean(getRequestFn()) && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled) !== false;
  const supportsOrientationLock = () => Boolean(isTouch() && screen.orientation?.lock);
  const isStandaloneFullscreen = () => Boolean(window.matchMedia?.('(display-mode: fullscreen)')?.matches);
  const isFullscreenActive = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  const canSwitch = () => supportsFullscreen() || supportsOrientationLock();
  const isActive = () => isFullscreenActive() || orientationLocked;

  if (isStandaloneFullscreen() && !supportsOrientationLock()) return;

  injectScreenModeStyles();

  // 1. Portrait prompt banner (shown ONLY on mobile portrait when not dismissed in session)
  const promptBar = document.createElement('aside');
  promptBar.className = 'screen-mode-prompt';
  promptBar.setAttribute('data-screen-prompt-bar', '');
  promptBar.setAttribute('role', 'region');
  promptBar.setAttribute('aria-label', '横屏全屏提示');
  promptBar.hidden = true;

  const promptText = document.createElement('span');
  promptText.className = 'screen-mode-text';
  promptText.setAttribute('data-screen-prompt', '');

  const promptEnterBtn = document.createElement('button');
  promptEnterBtn.type = 'button';
  promptEnterBtn.className = 'screen-mode-btn screen-mode-btn--primary';
  promptEnterBtn.setAttribute('data-screen-prompt-toggle', '');
  promptEnterBtn.setAttribute('data-screen-control', '');

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'screen-mode-btn screen-mode-btn--dismiss';
  dismissBtn.setAttribute('data-screen-dismiss', '');

  promptBar.append(promptText, promptEnterBtn, dismissBtn);
  if (isToolShell) {
    promptBar.classList.add('screen-mode-prompt--inline');
    isToolShell.prepend(promptBar);
  } else {
    document.body.append(promptBar);
  }

  // 2. The ONE AND ONLY persistent toggle/exit button (mounted in the active topbar slot)
  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'screen-mode-btn screen-mode-btn--icon';
  toggleBtn.setAttribute('data-screen-toggle', '');
  toggleBtn.setAttribute('data-screen-control', '');
  toggleBtn.hidden = true;

  // 3. Polite status toast for restricted browser feedback
  const statusToast = document.createElement('div');
  statusToast.className = 'screen-mode-toast';
  statusToast.setAttribute('data-screen-status', '');
  statusToast.setAttribute('role', 'status');
  statusToast.setAttribute('aria-live', 'polite');
  statusToast.hidden = true;
  document.body.append(statusToast);

  function showStatus(message) {
    window.clearTimeout(statusTimer);
    statusToast.textContent = message;
    statusToast.hidden = !message;
    if (message) {
      statusTimer = window.setTimeout(() => {
        statusToast.textContent = '';
        statusToast.hidden = true;
      }, 3600);
    }
  }

  function findActiveSlot() {
    const slots = typeof document.querySelectorAll === 'function'
      ? [...document.querySelectorAll('[data-screen-slot]')]
      : [];
    if (!slots.length) return null;
    // Overlay/priority slots take precedence when visible (e.g. title/lobby overlay over gameplay topbar).
    slots.sort((a, b) => {
      const av = a.getAttribute('data-screen-slot') || '';
      const bv = b.getAttribute('data-screen-slot') || '';
      const pa = av === 'overlay' || av === 'overlay-corner' ? 1 : 0;
      const pb = bv === 'overlay' || bv === 'overlay-corner' ? 1 : 0;
      return pb - pa;
    });
    return slots.find(isElementVisible) || null;
  }

  function syncToggleHost() {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl && fsEl !== root && fsEl !== document.body && fsEl.nodeType === 1) {
      if (toggleBtn.parentNode !== fsEl) fsEl.append(toggleBtn);
      return ' screen-mode-btn--float';
    }
    const slot = findActiveSlot();
    if (slot) {
      if (toggleBtn.parentNode !== slot) slot.append(toggleBtn);
      return slot.getAttribute('data-screen-slot') === 'overlay-corner'
        ? ' screen-mode-btn--overlay-corner'
        : '';
    }
    if (toggleBtn.parentNode !== document.body) document.body.append(toggleBtn);
    return ' screen-mode-btn--float';
  }

  function syncUI() {
    const active = isActive();
    const touch = isTouch();
    const portrait = isPortrait();
    const switchable = canSwitch();
    const shouldPrompt = !active && !dismissed && touch && wantLandscape && portrait;

    const placement = syncToggleHost();

    if (active) {
      root.dataset.screenMode = 'active';
      promptBar.hidden = true;
      const exitLabel = targetConfig?.exitLabel || (isFullscreenActive() ? '退出全屏' : '退出横屏');
      toggleBtn.hidden = false;
      toggleBtn.className = `screen-mode-btn screen-mode-btn--exit${placement}`;
      toggleBtn.textContent = `⤢ ${exitLabel}`;
      toggleBtn.setAttribute('aria-pressed', 'true');
      toggleBtn.setAttribute('aria-label', exitLabel);
      toggleBtn.title = `${exitLabel} (Esc)`;
      return;
    }

    if (shouldPrompt) {
      root.dataset.screenMode = 'prompt';
      // Strict single-entry rule: hide the topbar button while the portrait prompt banner is open.
      toggleBtn.hidden = true;
      promptBar.hidden = false;
      if (!switchable) {
        promptText.textContent = '建议横持手机体验';
        promptEnterBtn.hidden = true;
        dismissBtn.textContent = '知道了';
        dismissBtn.setAttribute('aria-label', '知道了，关闭横屏提示');
        return;
      }
      const enterText = supportsFullscreen() ? '横屏全屏' : '切换横屏';
      promptText.textContent = '横屏视野更宽';
      promptEnterBtn.hidden = false;
      promptEnterBtn.textContent = `⛶ ${enterText}`;
      promptEnterBtn.setAttribute('aria-pressed', 'false');
      promptEnterBtn.setAttribute('aria-label', enterText);
      dismissBtn.textContent = '暂不';
      dismissBtn.setAttribute('aria-label', '暂不切换，本次会话不再提示');
      return;
    }

    promptBar.hidden = true;
    if (!switchable) {
      root.dataset.screenMode = 'unsupported';
      toggleBtn.hidden = true;
      return;
    }

    root.dataset.screenMode = 'idle';
    toggleBtn.hidden = false;
    const customEnter = targetConfig?.enterLabel || '';
    if (customEnter) {
      toggleBtn.className = `screen-mode-btn screen-mode-btn--accent${placement}`;
      toggleBtn.textContent = `⛶ ${customEnter}`;
      toggleBtn.setAttribute('aria-label', customEnter);
      toggleBtn.title = customEnter;
    } else {
      const tip = touch && wantLandscape
        ? (supportsFullscreen() ? '切换横屏全屏' : '切换横屏')
        : '进入全屏';
      toggleBtn.className = `screen-mode-btn screen-mode-btn--icon${placement}`;
      toggleBtn.textContent = '⛶';
      toggleBtn.setAttribute('aria-label', tip);
      toggleBtn.title = tip;
    }
    toggleBtn.setAttribute('aria-pressed', 'false');
  }

  function markDismissed() {
    dismissed = true;
    writeSessionDismissed();
  }

  async function enterScreenMode() {
    let enteredFs = isFullscreenActive();
    let lockedDir = orientationLocked;
    const targetEl = getTargetEl();
    const reqFn = getRequestFn(targetEl);

    if (!enteredFs && reqFn && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled) !== false) {
      try {
        if (targetEl.requestFullscreen) {
          try { await targetEl.requestFullscreen({ navigationUI: 'hide' }); }
          catch { await targetEl.requestFullscreen(); }
        } else if (targetEl.webkitRequestFullscreen) {
          await targetEl.webkitRequestFullscreen();
        }
        enteredFs = isFullscreenActive();
      } catch {
        enteredFs = isFullscreenActive();
      }
    }

    if (supportsOrientationLock()) {
      try {
        await screen.orientation.lock(orientation);
        lockedDir = true;
        orientationLocked = true;
      } catch {
        // Orientation lock may be rejected on devices or browsers without permission.
      }
    }

    if (enteredFs || lockedDir) {
      markDismissed();
      showStatus('');
    } else {
      showStatus('当前浏览器受限，可手动横屏或全屏');
    }
    syncUI();
  }

  async function exitScreenMode() {
    let unlocked = false;
    if (isFullscreenActive()) {
      const exitFn = getExitFn();
      if (exitFn) {
        const hadLock = orientationLocked;
        try { await exitFn.call(document); } catch {}
        if (hadLock && !orientationLocked) unlocked = true;
      }
    }
    if (!unlocked && (orientationLocked || isTouch())) {
      orientationLocked = false;
      try { screen.orientation?.unlock?.(); } catch {}
    }
    markDismissed();
    showStatus('');
    syncUI();
  }

  async function handleToggleClick(event) {
    if (pending) return;
    pending = true;
    try {
      if (isActive()) await exitScreenMode();
      else await enterScreenMode();
    } finally {
      pending = false;
      if (event?.detail > 0) event.currentTarget?.blur?.();
    }
  }

  toggleBtn.addEventListener('click', handleToggleClick);
  promptEnterBtn.addEventListener('click', handleToggleClick);
  dismissBtn.addEventListener('click', (event) => {
    markDismissed();
    showStatus('');
    syncUI();
    if (event?.detail > 0) dismissBtn.blur();
  });

  const onFullscreenChange = () => {
    if (!isFullscreenActive() && orientationLocked) {
      orientationLocked = false;
      try { screen.orientation?.unlock?.(); } catch {}
    }
    if (isFullscreenActive()) markDismissed();
    syncUI();
  };

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  window.addEventListener('resize', syncUI, { passive: true });
  window.addEventListener('orientationchange', syncUI, { passive: true });

  // Automatically migrate the single button across dual-view headers (e.g. lobby <-> gameplay).
  const initialSlots = typeof document.querySelectorAll === 'function'
    ? [...document.querySelectorAll('[data-screen-slot]')]
    : [];
  if (initialSlots.length > 1 && typeof MutationObserver !== 'undefined') {
    const observed = new Set();
    const observer = new MutationObserver(() => syncUI());
    for (const slot of initialSlots) {
      let cur = slot;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (!observed.has(cur)) {
          observed.add(cur);
          observer.observe(cur, { attributes: true, attributeFilter: ['hidden', 'inert', 'class', 'style', 'data-state'] });
        }
        cur = cur.parentElement;
      }
    }
  }

  window.screenMode = {
    setTarget(config) {
      targetConfig = config && config.element ? config : null;
      syncUI();
    },
    sync: syncUI,
    isActive,
  };

  syncUI();
}

if (typeof document !== 'undefined') installMobileLayout();
