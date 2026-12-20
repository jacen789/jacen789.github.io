// Keep the original controls mounted so switching panes preserves edits and files.
function installMobileLayout() {
  const phone = matchMedia('(max-width: 980px), (pointer: coarse) and (max-height: 540px)');
  const app = document.querySelector('script[data-mobile]').dataset.mobile;
  const layouts = {
    'chroma-lab': [['.studio-grid', '取色 色板 工作台', '.stage-card', '.palette-card', '.workbench-column']],
    'pixel-lab': [['.studio-body', '预览 尺寸与格式 隐私与导出', '.stage-column',
      '.panel-section:nth-child(-n+2)', '.panel-section:nth-child(n+3)']],
    'pdf-forge': [['.studio-grid', '预览 队列 版式 水印 导出', '.preview-stage', '.queue-rail',
      '.panel-card:nth-child(1)', '.panel-card:nth-child(2)', '.panel-card:nth-child(3), .export-dock']],
    'qr-studio': [['#panel-generate', '内容 样式 配色 历史 导出',
      '.controls-column > :first-child', '.controls-column > :nth-child(2) > :nth-child(-n+3)', '.style-block:nth-child(n+4)', '.controls-column > :nth-child(3)', '.stage-column']],
    'pass-vault': [
      ['#panel-password', '生成 参数 批量 审计', '.panel-grid > :first-child > :is(.card-head,.hero-secret-box)', '#random-controls, #passphrase-controls', '#batch-section', '.audit-card'],
      ['#panel-encrypt', '加密 解密', '.vault-card:first-child', '.vault-card:last-child'],
      ['#panel-totp', '设置 验证码', '.vault-card:first-child', '.vault-card:last-child']
    ],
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
    'pack-forge': [['.pf-main', '货舱 补给 详情 出战', '.pf-stage-col', '.pf-shop-panel', '.pf-inspector', '.pf-launch-panel, #pf-battle-console']],
    'tactical-breach': [['.tb-console', '机甲 武器 战况', '.tb-section-head, .tb-mech-roster', '.tb-weapon-panel', '.tb-intel-panel']],
    'lucky-vault': [['.lv-main', '转盘 遗物与记录', '.lv-vault-stage', '.lv-sidebar']]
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
        root.closest('.ad-main, .pf-main, .sc-main, .tb-console, .lv-main, .app-shell > main, .app-shell > .studio-body, .app-shell > .studio-grid').scrollTop = 0;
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
    if (app === 'pack-forge') {
      const arena = root.querySelector('.pf-arena');
      const syncBattle = () => {
        nav.children[0].textContent = arena.hidden ? "货舱" : "战斗";
        nav.children[3].textContent = arena.hidden ? "出战" : "统计";
        nav.children[1].hidden = nav.children[2].hidden = !arena.hidden;
        select(0);
      };
      new MutationObserver(syncBattle).observe(arena, { attributes: true, attributeFilter: ['hidden'] });
      syncBattle();
    }
  }

  if (location.pathname.includes('/games/')) installFullscreen(['astra-blade', 'orbit-survivor', 'star-core-arena'].includes(app));
}

function installFullscreen(landscape) {
  const root = document.documentElement;
  const active = () => document.fullscreenElement || document.webkitFullscreenElement ||
    matchMedia('(display-mode: fullscreen)').matches;
  const lockDirection = async () => {
    if (landscape && matchMedia('(pointer: coarse)').matches) {
      try {
        await screen.orientation?.lock?.('landscape');
      } catch {
        // Rotation may be disabled by the device.
      }
    }
  };
  if (active()) return void lockDirection();
  const request = root.requestFullscreen || root.webkitRequestFullscreen;
  if (!request || (document.fullscreenEnabled ?? document.webkitFullscreenEnabled) === false) return;

  // Stop after entry so Escape and the system back gesture remain effective.
  const listeners = new AbortController();
  let pending = false;
  async function enter(event) {
    if (listeners.signal.aborted || pending || active()) return;
    if (event) {
      if (!event.isTrusted || event.metaKey || event.ctrlKey || event.altKey ||
          event.repeat || ['Escape', 'F11', 'Tab'].includes(event.key)) return;
      // File pickers and other privileged controls need their own activation.
      if (event.target.closest?.('a[href], [data-fullscreen-toggle], input[type=file]') ||
          event.target.closest?.('label')?.querySelector('input[type=file]') ||
          navigator.userActivation?.isActive === false) return;
    }
    pending = true;
    try {
      if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' });
      else await root.webkitRequestFullscreen();
      if (!listeners.signal.aborted) onChange();
    } catch {
      // A denied automatic request can still succeed on a subsequent gesture.
    } finally {
      pending = false;
    }
  }
  function onChange() {
    if (!active()) return;
    listeners.abort();
    void lockDirection();
  }
  const options = { signal: listeners.signal, passive: true };
  document.addEventListener('fullscreenchange', onChange, options);
  document.addEventListener('webkitfullscreenchange', onChange, options);
  // Touch controls can suppress the synthetic click on a game canvas.
  window.addEventListener('touchend', enter, { ...options, capture: true });
  window.addEventListener('click', enter, options);
  window.addEventListener('keydown', enter, options);
  // Managed browsers can explicitly grant gesture-free fullscreen.
  navigator.permissions?.query({ name: 'fullscreen', allowWithoutGesture: true })
    .then(permission => {
      if (permission.state === 'granted') return enter();
    }).catch(() => {});
}

if (typeof document !== 'undefined') installMobileLayout();
