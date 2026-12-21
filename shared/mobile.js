// Keep the original controls mounted so switching panes preserves edits and files.
function installMobileLayout() {
  const phone = matchMedia('(max-width: 980px), (pointer: coarse) and (max-height: 540px)');
  const { mobile: app, orientation = 'landscape' } = document.querySelector('script[data-mobile]').dataset;
  const layouts = {
    'pixel-lab': [['.studio-body', '预览 尺寸与格式 隐私与导出', '.stage-column',
      '.panel-section:nth-child(-n+2)', '.panel-section:nth-child(n+3)']],
    'pdf-forge': [['.studio-grid', '预览 队列 版式 水印 导出', '.preview-stage', '.queue-rail',
      '.panel-card:nth-child(1)', '.panel-card:nth-child(2)', '.panel-card:nth-child(3), .export-dock']],
    'qr-studio': [['#panel-generate', '内容 样式 配色 历史 导出',
      '.controls-column > :first-child', '.controls-column > :nth-child(2) > :nth-child(-n+3)', '.style-block:nth-child(n+4)', '.controls-column > :nth-child(3)', '.stage-column']],
    'unit-calc': [
      ['#panel-calc', '计算器 记录', '.calc-chassis', '.tape-panel'],
      ['#panel-units', '输入 换算结果', '.units-console-card', '.unit-cards-grid'],
      ['#panel-date', '日期计算 日期推算 世界时钟', '.date-card:first-child', '.date-card:last-child', '.world-clock-card']
    ],
    'text-forge': [
      ['#panel-diff', '编辑 差异结果', '.dual-editor-grid', '.diff-result-card, .toolbar-group:nth-child(2)'],
      ['#panel-cleaner', '编辑 清洗 统计', '.cleaner-main-col', '.cleaner-deck-col', '.telemetry-grid'],
      ['#panel-json-csv', '编辑 表格', '.dual-editor-grid', '.table-preview-card'],
      ['#panel-encode', '编解码 时间戳 哈希', '.panel-body > :first-child', '.ts-card', '.hash-card']
    ],
    'abyss-dome': [['.ad-main', '掘进 控制台', '.ad-stage-col', '.ad-console']],
    'spire-core': [['#sc-view-map', '路线 情报', '.sc-map-card', '.sc-map-sidebar']],
    'tactical-breach': [['.tb-console', '机甲 武器 战况', '.tb-section-head, .tb-mech-roster', '.tb-weapon-panel', '.tb-intel-panel']]
  };

  for (const [selector, labels, ...groups] of layouts[app] || []) {
    const root = document.querySelector(selector);
    const panes = groups.map(group => [...root.querySelectorAll(group)]);
    if (panes.some(nodes => !nodes.length)) continue;
    const nav = document.createElement('nav');
    nav.className = 'mobile-pages';
    nav.setAttribute('aria-label', '切换工作区');
    function select(index) {
      panes.forEach((nodes, i) => {
        nav.children[i].setAttribute('aria-pressed', String(i === index));
        nodes.forEach(node => node.toggleAttribute('data-mobile-away', i !== index));
      });
      if (phone.matches) {
        root.closest('.ad-main, .sc-main, .tb-console, .app-shell > main, .app-shell > .studio-body, .app-shell > .studio-grid').scrollTop = 0;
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
    select(0);
  }

  installScreenModeBar({ orientation });
}

function injectScreenModeStyles() {
  if (document.getElementById('screen-mode-style')) return;
  const style = document.createElement('style');
  style.id = 'screen-mode-style';
  style.textContent = `
.screen-mode-bar {
  position: fixed;
  top: calc(env(safe-area-inset-top, 0px) + 52px);
  right: calc(env(safe-area-inset-right, 0px) + 10px);
  z-index: 9990;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  max-width: calc(100vw - 20px);
  padding: 5px 7px 5px 11px;
  border-radius: 999px;
  border: 1px solid rgba(226, 168, 75, 0.36);
  background: rgba(11, 17, 29, 0.9);
  color: #e6eef8;
  font: 600 12px/1.25 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.42);
  backdrop-filter: blur(10px);
  box-sizing: border-box;
}
.screen-mode-bar[hidden] { display: none; }
.screen-mode-bar[data-screen-state="compact"],
.screen-mode-bar[data-screen-state="active"] {
  padding: 3px;
  border-color: rgba(148, 163, 184, 0.3);
  background: rgba(11, 17, 29, 0.78);
}
.screen-mode-bar[data-screen-state="active"] {
  border-color: rgba(92, 200, 255, 0.48);
  background: rgba(11, 20, 34, 0.88);
}
.screen-mode-text {
  color: #cbd5e1;
  white-space: nowrap;
}
.screen-mode-status {
  color: #fde68a;
  font-weight: 500;
}
.screen-mode-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid transparent;
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
  touch-action: manipulation;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 120ms ease;
}
.screen-mode-btn:focus-visible {
  outline: 2px solid #5cc8ff;
  outline-offset: 2px;
}
.screen-mode-btn--primary {
  background: #e2a84b;
  color: #0b101b;
  font-weight: 700;
}
.screen-mode-btn--primary:hover { background: #f0bc68; }
.screen-mode-btn--compact {
  background: transparent;
  color: #dce8f5;
}
.screen-mode-btn--compact:hover {
  background: rgba(92, 200, 255, 0.14);
  color: #ffffff;
}
.screen-mode-btn--exit {
  background: rgba(92, 200, 255, 0.18);
  border-color: rgba(92, 200, 255, 0.55);
  color: #e0f2fe;
  font-weight: 700;
}
.screen-mode-btn--exit:hover {
  background: rgba(92, 200, 255, 0.3);
}
.screen-mode-btn--dismiss {
  background: rgba(148, 163, 184, 0.14);
  color: #cbd5e1;
  padding: 0 9px;
}
.screen-mode-btn--dismiss:hover {
  background: rgba(148, 163, 184, 0.26);
  color: #ffffff;
}
@media (pointer: coarse) {
  .screen-mode-btn { min-height: 36px; padding: 0 12px; }
}
@media (max-width: 520px) {
  .screen-mode-bar[data-screen-state="prompt"]:not(.screen-mode-bar--inline) {
    top: calc(env(safe-area-inset-top, 0px) + 50px);
    left: 50%;
    right: auto;
    transform: translateX(-50%);
    flex-wrap: nowrap;
    justify-content: space-between;
    padding: 5px 7px 5px 11px;
    border-radius: 16px;
  }
  .screen-mode-bar.screen-mode-bar--stage[data-screen-state="prompt"]:not(.screen-mode-bar--inline) {
    top: calc(env(safe-area-inset-top, 0px) + 106px);
  }
}
.screen-mode-bar--inline {
  position: relative;
  top: auto;
  right: auto;
  bottom: auto;
  left: auto;
  transform: none;
  flex-shrink: 0;
  display: flex;
  width: 100%;
  max-width: none;
  justify-content: space-between;
  padding: 5px max(10px, env(safe-area-inset-right, 0px)) 5px max(12px, env(safe-area-inset-left, 0px));
  border-radius: 0;
  border-width: 0 0 1px 0;
  box-shadow: none;
  z-index: 30;
}
.screen-mode-bar--inline .screen-mode-text {
  margin-right: auto;
}
.screen-mode-bar--corner {
  top: auto;
  bottom: calc(env(safe-area-inset-bottom, 0px) + 10px);
  right: calc(env(safe-area-inset-right, 0px) + 10px);
}
@media (max-width: 980px), (pointer: coarse) and (max-height: 540px) {
  .has-mobile-pages .screen-mode-bar--corner {
    bottom: calc(env(safe-area-inset-bottom, 0px) + 64px);
  }
}
@media (max-height: 440px) {
  .screen-mode-bar:not(.screen-mode-bar--inline):not(.screen-mode-bar--corner) {
    top: calc(env(safe-area-inset-top, 0px) + 46px);
    right: calc(env(safe-area-inset-right, 0px) + 8px);
  }
  .screen-mode-btn { min-height: 30px; padding: 0 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .screen-mode-btn { transition: none; }
}
`;
  (document.head || document.documentElement).append(style);
}

function installScreenModeBar({ orientation = 'landscape' } = {}) {
  const root = document.documentElement;
  if (!root || !document.body || document.querySelector('[data-screen-mode]')) return;

  const isToolShell = !location.pathname.includes('/games/')
    ? document.querySelector('.app-shell, .sound-shell')
    : null;
  const isStageCanvas = Boolean(document.querySelector('.ui-stage'));
  const isTouch = () =>
    Boolean(window.matchMedia?.('(pointer: coarse)')?.matches) || (navigator.maxTouchPoints || 0) > 0;
  const isPortrait = () => (window.innerHeight || 0) > (window.innerWidth || 0);
  const wantLandscape = orientation === 'landscape';
  const getRequestFn = () => root.requestFullscreen || root.webkitRequestFullscreen || null;
  const getExitFn = () => document.exitFullscreen || document.webkitExitFullscreen || null;
  const supportsFullscreen = () =>
    Boolean(getRequestFn()) && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled) !== false;
  const supportsOrientationLock = () => Boolean(isTouch() && screen.orientation?.lock);
  const isStandaloneFullscreen = () => Boolean(window.matchMedia?.('(display-mode: fullscreen)')?.matches);
  const isFullscreenActive = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);

  let orientationLocked = false;
  let dismissed = false;
  let pending = false;
  let statusTimer = 0;

  const canSwitch = () => supportsFullscreen() || supportsOrientationLock();
  const isActive = () => isFullscreenActive() || orientationLocked;

  if (isStandaloneFullscreen() && !supportsOrientationLock()) return;
  if (!canSwitch() && !(isTouch() && wantLandscape && isPortrait())) return;

  injectScreenModeStyles();

  const bar = document.createElement('aside');
  bar.className = isStageCanvas ? 'screen-mode-bar screen-mode-bar--stage' : 'screen-mode-bar';
  bar.setAttribute('data-screen-mode', '');
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', '横屏全屏控制');

  const promptEl = document.createElement('span');
  promptEl.className = 'screen-mode-text';
  promptEl.setAttribute('data-screen-prompt', '');

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'screen-mode-btn';
  toggleBtn.setAttribute('data-screen-toggle', '');
  toggleBtn.setAttribute('data-fullscreen-toggle', '');

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'screen-mode-btn screen-mode-btn--dismiss';
  dismissBtn.setAttribute('data-screen-dismiss', '');

  const statusEl = document.createElement('span');
  statusEl.className = 'screen-mode-status';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');
  statusEl.hidden = true;

  bar.append(promptEl, toggleBtn, dismissBtn, statusEl);
  document.body.append(bar);

  function showStatus(message) {
    window.clearTimeout(statusTimer);
    statusEl.textContent = message;
    statusEl.hidden = !message;
    if (message) {
      statusTimer = window.setTimeout(() => {
        statusEl.textContent = '';
        statusEl.hidden = true;
      }, 3600);
    }
  }

  function syncMountHost(state) {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl && fsEl !== root && fsEl !== document.body && fsEl.nodeType === 1) {
      bar.classList.remove('screen-mode-bar--inline', 'screen-mode-bar--corner');
      if (bar.parentNode !== fsEl) fsEl.append(bar);
      return;
    }
    if (isToolShell && state === 'prompt') {
      bar.classList.add('screen-mode-bar--inline');
      bar.classList.remove('screen-mode-bar--corner');
      if (bar.parentNode !== isToolShell) isToolShell.prepend(bar);
      return;
    }
    bar.classList.remove('screen-mode-bar--inline');
    bar.classList.toggle('screen-mode-bar--corner', Boolean(isToolShell && state === 'compact'));
    if (bar.parentNode !== document.body) document.body.append(bar);
  }

  function syncUI() {
    const active = isActive();
    const touch = isTouch();
    const portrait = isPortrait();
    const switchable = canSwitch();
    const landscapeLabel = touch && wantLandscape;

    if (!active && !switchable && !(touch && wantLandscape && portrait)) {
      bar.hidden = true;
      return;
    }
    if (!active && !switchable && dismissed) {
      bar.hidden = true;
      return;
    }

    bar.hidden = false;
    const state = active ? 'active' : (dismissed ? 'compact' : 'prompt');
    syncMountHost(state);
    bar.setAttribute('data-screen-state', state);

    if (state === 'active') {
      promptEl.hidden = true;
      dismissBtn.hidden = true;
      toggleBtn.hidden = false;
      const exitText = isFullscreenActive() ? '退出全屏' : '退出横屏';
      toggleBtn.className = 'screen-mode-btn screen-mode-btn--exit';
      toggleBtn.textContent = `⤢ ${exitText}`;
      toggleBtn.setAttribute('aria-pressed', 'true');
      toggleBtn.setAttribute('aria-label', exitText);
      return;
    }

    if (state === 'prompt') {
      promptEl.hidden = false;
      dismissBtn.hidden = false;
      if (!switchable) {
        promptEl.textContent = '建议横屏体验，请旋转设备';
        toggleBtn.hidden = true;
        dismissBtn.textContent = '知道了';
        dismissBtn.setAttribute('aria-label', '关闭横屏提示');
        return;
      }
      promptEl.textContent = landscapeLabel
        ? (portrait ? '建议横屏全屏体验' : '可切换横屏全屏')
        : '可切换全屏体验';
      const enterText = landscapeLabel ? (supportsFullscreen() ? '横屏全屏' : '切换横屏') : '进入全屏';
      toggleBtn.hidden = false;
      toggleBtn.className = 'screen-mode-btn screen-mode-btn--primary';
      toggleBtn.textContent = `⛶ ${enterText}`;
      toggleBtn.setAttribute('aria-pressed', 'false');
      toggleBtn.setAttribute('aria-label', `点击切换${enterText}`);
      dismissBtn.textContent = '暂不';
      dismissBtn.setAttribute('aria-label', '暂不切换，收起提示');
      return;
    }

    // Compact corner button after user dismissed the prompt or exited fullscreen
    promptEl.hidden = true;
    dismissBtn.hidden = true;
    toggleBtn.hidden = false;
    const compactText = landscapeLabel ? (supportsFullscreen() ? '横屏全屏' : '横屏') : '全屏';
    toggleBtn.className = 'screen-mode-btn screen-mode-btn--compact';
    toggleBtn.textContent = `⛶ ${compactText}`;
    toggleBtn.setAttribute('aria-pressed', 'false');
    toggleBtn.setAttribute('aria-label', `切换${compactText}`);
  }

  async function enterScreenMode() {
    let enteredFs = isFullscreenActive();
    let lockedDir = orientationLocked;

    if (!enteredFs && supportsFullscreen()) {
      try {
        if (root.requestFullscreen) {
          try { await root.requestFullscreen({ navigationUI: 'hide' }); }
          catch { await root.requestFullscreen(); }
        } else if (root.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen();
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
        // Orientation lock may be rejected on devices or browsers without system permission.
      }
    }

    if (enteredFs || lockedDir) {
      dismissed = true;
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
    dismissed = true;
    showStatus('');
    syncUI();
  }

  toggleBtn.addEventListener('click', async (event) => {
    if (pending) return;
    pending = true;
    try {
      if (isActive()) await exitScreenMode();
      else await enterScreenMode();
    } finally {
      pending = false;
      // Avoid leaving button focused after pointer clicks so Space in games never toggles fullscreen.
      if (event.detail > 0) toggleBtn.blur();
    }
  });

  dismissBtn.addEventListener('click', (event) => {
    dismissed = true;
    showStatus('');
    syncUI();
    if (event.detail > 0) dismissBtn.blur();
  });

  const onFullscreenChange = () => {
    if (!isFullscreenActive() && orientationLocked) {
      orientationLocked = false;
      try { screen.orientation?.unlock?.(); } catch {}
    }
    if (isFullscreenActive()) dismissed = true;
    syncUI();
  };

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  window.addEventListener('resize', syncUI, { passive: true });
  window.addEventListener('orientationchange', syncUI, { passive: true });

  syncUI();
}

if (typeof document !== 'undefined') installMobileLayout();
