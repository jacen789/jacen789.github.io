import { gameStorage } from '../../../shared/game-storage.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { celebrate } from '../../../shared/celebrate.js';
/**
 * 《星轨地铁 · ORBIT METRO》前端交互控制器
 * 负责 Canvas 指针拖拽/点选连线、键盘快捷键、HUD 同步、本地持久化与离线 SW 注册。
 * 100% Node.js 安全可导入；全量使用标准 DOM API 与 SVG 节点构建视图。
 */

import {
  MAPS,
  LINE_PALETTE,
  SHAPE_MAP,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  getMapById,
  getDailyKey,
  getDailyMapId,
  distance,
  pointToPolylineDistance,
} from './maps.js';
import { OrbitMetroGame } from './engine.js';
import { OrbitMetroRenderer, screenToWorld } from './render.js';
import { OrbitMetroAudio } from './audio.js';

export const STORAGE_KEY = 'orbit_metro_v1';
const SVG_NS = 'http://www.w3.org/2000/svg';
const CLOCK_CIRCUMFERENCE = 2 * Math.PI * 11;

export function createDefaultCareer() {
  return {
    bestPassengers: 0,
    bestDays: 0,
    bestByMap: {},
    dailyBest: {},
    gamesPlayed: 0,
  };
}

export function loadCareer(storage = gameStorage()) {
  const base = createDefaultCareer();
  if (!storage) return base;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;
    return {
      bestPassengers: Number.isFinite(parsed.bestPassengers) ? parsed.bestPassengers : 0,
      bestDays: Number.isFinite(parsed.bestDays) ? parsed.bestDays : 0,
      bestByMap: parsed.bestByMap && typeof parsed.bestByMap === 'object' ? { ...parsed.bestByMap } : {},
      dailyBest: parsed.dailyBest && typeof parsed.dailyBest === 'object' ? { ...parsed.dailyBest } : {},
      gamesPlayed: Number.isFinite(parsed.gamesPlayed) ? parsed.gamesPlayed : 0,
    };
  } catch {
    return base;
  }
}

export function saveCareer(career, storage = gameStorage()) {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(career));
    return true;
  } catch {
    return false;
  }
}

export function recordRunResult(career, stats) {
  const next = {
    bestPassengers: career.bestPassengers || 0,
    bestDays: career.bestDays || 0,
    bestByMap: { ...(career.bestByMap || {}) },
    dailyBest: { ...(career.dailyBest || {}) },
    gamesPlayed: (career.gamesPlayed || 0) + 1,
  };

  let isNewBest = false;
  if (stats.score > next.bestPassengers) {
    next.bestPassengers = stats.score;
    isNewBest = true;
  }
  if (stats.day > next.bestDays) {
    next.bestDays = stats.day;
  }

  const prevMap = next.bestByMap[stats.mapId] || { passengers: 0, days: 0 };
  if (stats.score > prevMap.passengers || stats.day > prevMap.days) {
    if (stats.score > prevMap.passengers) isNewBest = true;
    next.bestByMap[stats.mapId] = {
      passengers: Math.max(prevMap.passengers, stats.score),
      days: Math.max(prevMap.days, stats.day),
    };
  }

  if (stats.mode === 'daily' && stats.dailyKey) {
    const prevDaily = next.dailyBest[stats.dailyKey] || { passengers: 0, days: 0 };
    if (stats.score > prevDaily.passengers) isNewBest = true;
    next.dailyBest[stats.dailyKey] = {
      passengers: Math.max(prevDaily.passengers, stats.score),
      days: Math.max(prevDaily.days, stats.day),
    };
  }

  return { career: next, isNewBest };
}

// ============================================================================
// 纯 DOM / SVG 辅助构建工具（零 innerHTML）
// ============================================================================

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function buildMiniMapSvg(map) {
  const svg = svgEl('svg', {
    viewBox: `0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}`,
    class: 'om-map-preview',
    'aria-hidden': 'true',
  });

  // 背景星环
  for (const r of map.orbitalRings || [160, 280]) {
    svg.appendChild(
      svgEl('circle', {
        cx: WORLD_WIDTH / 2,
        cy: WORLD_HEIGHT / 2,
        r,
        fill: 'none',
        stroke: 'rgba(148,163,184,0.16)',
        'stroke-width': 3,
      })
    );
  }

  // 蓝宝石水系
  for (const ch of map.channels) {
    const d = ch.points.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
    svg.appendChild(
      svgEl('path', {
        d,
        fill: 'none',
        stroke: '#1d4ed8',
        'stroke-width': ch.halfWidth * 2.1,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'stroke-opacity': '0.65',
      })
    );
    svg.appendChild(
      svgEl('path', {
        d,
        fill: 'none',
        stroke: '#132a46',
        'stroke-width': ch.halfWidth * 1.75,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      })
    );
  }

  // 示例星轨连线与初始三站
  const s = map.initialStations;
  if (s.length >= 3) {
    svg.appendChild(
      svgEl('path', {
        d: `M ${s[0].x} ${s[0].y} L ${s[1].x} ${s[1].y} L ${s[2].x} ${s[2].y}`,
        fill: 'none',
        stroke: '#e2a84b',
        'stroke-width': 12,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      })
    );
    for (const st of s) {
      svg.appendChild(
        svgEl('circle', {
          cx: st.x,
          cy: st.y,
          r: 22,
          fill: '#0b0f17',
          stroke: '#f8fafc',
          'stroke-width': 9,
        })
      );
    }
  }

  return svg;
}

function buildUpgradeIconSvg(iconType) {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', width: 22, height: 22, fill: 'none', 'aria-hidden': 'true' });
  const stroke = { stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };

  if (iconType === 'line') {
    svg.appendChild(svgEl('path', { d: 'M4 18 L10 12 L15 12 L20 6', ...stroke }));
    svg.appendChild(svgEl('circle', { cx: 4, cy: 18, r: 2.3, fill: 'currentColor' }));
    svg.appendChild(svgEl('circle', { cx: 20, cy: 6, r: 2.3, fill: 'currentColor' }));
  } else if (iconType === 'express') {
    svg.appendChild(svgEl('path', { d: 'M3 12 H15 M11 7 L17 12 L11 17', ...stroke }));
    svg.appendChild(svgEl('path', { d: 'M16 7 L21 12 L16 17', ...stroke }));
  } else if (iconType === 'carriage') {
    svg.appendChild(svgEl('rect', { x: 2.5, y: 7.5, width: 8.5, height: 9, rx: 2, ...stroke }));
    svg.appendChild(svgEl('rect', { x: 13, y: 7.5, width: 8.5, height: 9, rx: 2, ...stroke }));
    svg.appendChild(svgEl('path', { d: 'M11 12 H13', ...stroke }));
  } else if (iconType === 'interchange') {
    svg.appendChild(svgEl('circle', { cx: 12, cy: 12, r: 8.5, ...stroke }));
    svg.appendChild(svgEl('circle', { cx: 12, cy: 12, r: 4, ...stroke }));
    svg.appendChild(svgEl('path', { d: 'M12 1.8 V4.2 M12 19.8 V22.2 M1.8 12 H4.2 M19.8 12 H22.2', ...stroke }));
  } else {
    svg.appendChild(svgEl('path', { d: 'M3 16 C6 12, 18 12, 21 16', ...stroke }));
    svg.appendChild(svgEl('path', { d: 'M6 19 V12 A6 6 0 0 1 18 12 V19', ...stroke }));
  }
  return svg;
}

// ============================================================================
// 浏览器端主控制器
// ============================================================================

function initBrowserApp() {
  const screenAwake = new ScreenAwake();
  const dom = {
    canvas: document.getElementById('om-canvas'),
    stageWrap: document.getElementById('om-stage-wrap'),
    cityName: document.getElementById('om-city-name'),
    modeBadge: document.getElementById('om-mode-badge'),
    score: document.getElementById('om-score'),
    clockArc: document.getElementById('om-clock-arc'),
    dayLabel: document.getElementById('om-day-label'),
    pauseBtn: document.getElementById('om-pause-btn'),
    speed1Btn: document.getElementById('om-speed-1-btn'),
    speed2Btn: document.getElementById('om-speed-2-btn'),
    hintBtn: document.getElementById('om-hint-btn'),
    rulesBtn: document.getElementById('om-rules-btn'),
    muteBtn: document.getElementById('om-mute-btn'),
    menuBtn: document.getElementById('om-menu-btn'),
    onboardingTip: document.getElementById('om-onboarding-tip'),
    pausedBanner: document.getElementById('om-paused-banner'),
    toast: document.getElementById('om-toast'),
    toastText: document.getElementById('om-toast-text'),
    applyHintBtn: document.getElementById('om-apply-hint-btn'),
    toastCloseBtn: document.getElementById('om-toast-close-btn'),
    linesDock: document.getElementById('om-lines-dock'),
    resTrainsBtn: document.getElementById('om-res-trains-btn'),
    resTrainsVal: document.getElementById('om-res-trains-val'),
    resCarriagesBtn: document.getElementById('om-res-carriages-btn'),
    resCarriagesVal: document.getElementById('om-res-carriages-val'),
    resTunnels: document.getElementById('om-res-tunnels'),
    resTunnelsVal: document.getElementById('om-res-tunnels-val'),
    menuOverlay: document.getElementById('om-menu-overlay'),
    careerStrip: document.getElementById('om-career-strip'),
    mapGrid: document.getElementById('om-map-grid'),
    startBtn: document.getElementById('om-start-btn'),
    dailyBtn: document.getElementById('om-daily-btn'),
    dailyBtnLabel: document.getElementById('om-daily-btn-label'),
    resumeBtn: document.getElementById('om-resume-btn'),
    draftOverlay: document.getElementById('om-draft-overlay'),
    draftTitle: document.getElementById('om-draft-title'),
    draftSub: document.getElementById('om-draft-sub'),
    draftCards: document.getElementById('om-draft-cards'),
    rulesDialog: document.getElementById('om-rules-dialog'),
    summaryDialog: document.getElementById('om-summary-dialog'),
    summaryBestBadge: document.getElementById('om-summary-best-badge'),
    summaryCause: document.getElementById('om-summary-cause'),
    summaryGrid: document.getElementById('om-summary-grid'),
    retryBtn: document.getElementById('om-retry-btn'),
    summaryDailyBtn: document.getElementById('om-summary-daily-btn'),
    summaryMenuBtn: document.getElementById('om-summary-menu-btn'),
  };

  if (!dom.canvas || !dom.stageWrap) return;

  const audio = new OrbitMetroAudio();
  const renderer = new OrbitMetroRenderer(dom.canvas);
  let career = loadCareer();
  let selectedMapId = MAPS[0].id;
  let hasActiveRun = false;
  let toastTimer = null;

  const uiState = {
    selectedStationId: null,
    hoverStation: null,
    drag: null,
    preview: null,
  };

  const game = new OrbitMetroGame({
    onEvent: (evt) => handleEngineEvent(evt),
  });

  // --------------------------------------------------------------------------
  // <dialog closedby="any"> 兼容回退（Safari 等尚未支持 closedBy 的浏览器）
  // --------------------------------------------------------------------------
  function attachDialogBackdropFallback(dialog) {
    if (!dialog || typeof HTMLDialogElement === 'undefined') return;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dialog.addEventListener('click', (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) {
          dialog.close();
        }
      });
    }
  }
  attachDialogBackdropFallback(dom.rulesDialog);
  attachDialogBackdropFallback(dom.summaryDialog);

  // --------------------------------------------------------------------------
  // Toast / 提示反馈
  // --------------------------------------------------------------------------
  function showToast(message, { variant = 'info', showApplyHint = false, duration = 3600 } = {}) {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    dom.toastText.textContent = message;
    dom.toast.classList.remove('om-toast--danger', 'om-toast--success');
    if (variant === 'danger') dom.toast.classList.add('om-toast--danger');
    if (variant === 'success') dom.toast.classList.add('om-toast--success');
    dom.applyHintBtn.hidden = !showApplyHint;
    dom.toast.hidden = false;
    dom.onboardingTip.hidden = true;

    if (duration > 0) {
      toastTimer = setTimeout(() => {
        dom.toast.hidden = true;
        dom.applyHintBtn.hidden = true;
        syncHud();
      }, duration);
    }
  }

  function hideToast() {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    dom.toast.hidden = true;
    dom.applyHintBtn.hidden = true;
  }

  // --------------------------------------------------------------------------
  // 引擎事件处理（音效、弹窗、战绩记录）
  // --------------------------------------------------------------------------
  function handleEngineEvent(evt) {
    switch (evt.type) {
      case 'passenger_delivered':
        audio.playDeliver(evt.lineId, evt.combo);
        break;
      case 'passenger_boarded':
        audio.playBoard(evt.lineId);
        break;
      case 'station_spawned':
        audio.playStationSpawn();
        break;
      case 'line_connected':
        audio.playConnect(evt.action === 'loop');
        if (evt.action === 'loop') {
          showToast(`${LINE_PALETTE[evt.lineId].shortName} 星环闭合成功，双循环高速运行！`, {
            variant: 'success',
            duration: 2800,
          });
        } else if (!dom.applyHintBtn.hidden) {
          hideToast();
        }
        syncHud();
        break;
      case 'line_modified':
      case 'line_cleared':
        audio.playRemove();
        syncHud();
        break;
      case 'error_no_tunnels':
        audio.playError();
        showToast(`跨河隧道不足（需要 ${evt.needed}，当前剩余 ${evt.available}），可绕行或等待每周补给`, {
          variant: 'danger',
          duration: 3800,
        });
        break;
      case 'overcrowd_warning':
        audio.playOvercrowdWarning(evt.ratio);
        break;
      case 'clutch_save':
        audio.playClutchSave();
        showToast('险情解除！高峰客流已成功疏导', { variant: 'success', duration: 2400 });
        break;
      case 'week_complete':
        audio.playWeekComplete();
        celebrate('milestone');
        uiState.drag = null;
        uiState.preview = null;
        uiState.selectedStationId = null;
        renderWeeklyDraft(evt);
        break;
      case 'upgrade_applied':
        audio.playUpgrade();
        dom.draftOverlay.hidden = true;
        showToast(evt.detail, { variant: 'success', duration: 3600 });
        syncHud();
        break;
      case 'gameover': {
        audio.playGameOver();
        uiState.drag = null;
        uiState.preview = null;
        uiState.selectedStationId = null;
        const recorded = recordRunResult(career, evt.stats);
        career = recorded.career;
        saveCareer(career);
        renderMenuCards();
        openSummaryDialog(evt.stats, recorded.isNewBest);
        syncHud();
        break;
      }
      default:
        break;
    }
  }

  // --------------------------------------------------------------------------
  // HUD 与底部线路面板同步
  // --------------------------------------------------------------------------
  let lastLinesSignature = '';

  function syncHud() {
    const snap = game.getSnapshot();
    dom.cityName.textContent = snap.map.name;
    dom.modeBadge.hidden = snap.mode !== 'daily';
    dom.score.textContent = String(snap.score);
    dom.dayLabel.textContent = `第 ${snap.week} 周 · ${snap.dayName}`;

    // 圆形周期时钟进度
    const weekDayFrac = (((snap.day - 1) % 7) + snap.dayProgress) / 7;
    const dashOffset = CLOCK_CIRCUMFERENCE * (1 - Math.min(1, weekDayFrac));
    dom.clockArc.setAttribute('stroke-dashoffset', dashOffset.toFixed(2));

    // 暂停与速度按钮状态
    dom.pauseBtn.setAttribute('aria-pressed', String(snap.paused));
    dom.pauseBtn.classList.toggle('is-active', snap.paused);
    dom.pauseBtn.textContent = snap.paused ? '▶' : '❚❚';
    dom.speed1Btn.classList.toggle('is-active', !snap.paused && snap.speed === 1);
    dom.speed1Btn.setAttribute('aria-pressed', String(!snap.paused && snap.speed === 1));
    dom.speed2Btn.classList.toggle('is-active', !snap.paused && snap.speed === 2);
    dom.speed2Btn.setAttribute('aria-pressed', String(!snap.paused && snap.speed === 2));

    // 新手引导与暂停横幅（Toast 出现时自动避让，零重叠）
    const menuVisible = !dom.menuOverlay.hidden;
    const toastVisible = !dom.toast.hidden;
    dom.onboardingTip.hidden = menuVisible || toastVisible || snap.phase !== 'playing' || snap.totalConnectionsEver > 0;
    dom.pausedBanner.hidden = menuVisible || toastVisible || snap.phase !== 'playing' || !snap.paused;

    // 底部资源池
    const res = snap.resources;
    const activeLine = snap.lines[snap.activeLineId];
    const activeLineOperational = Boolean(activeLine && activeLine.unlocked && activeLine.stationIds.length >= 2);

    dom.resTrainsVal.textContent = res.availableExpressTrains > 0
      ? `${res.availableTrains} (快${res.availableExpressTrains})`
      : String(res.availableTrains);
    dom.resTrainsBtn.disabled = !(res.availableTrains > 0 && activeLineOperational);

    dom.resCarriagesVal.textContent = String(res.availableCarriages);
    dom.resCarriagesBtn.disabled = !(res.availableCarriages > 0 && activeLineOperational);

    dom.resTunnelsVal.textContent = `${res.availableTunnels}/${res.totalTunnels}`;
    dom.resTunnels.classList.toggle('is-empty', res.availableTunnels <= 0);

    // 仅在线路拓扑、选线或编组变化时重建底部 6 线路槽（零无谓 DOM 抖动）
    const sig = snap.lines
      .map((l) => `${l.id}:${l.unlocked ? 1 : 0}:${l.stationIds.length}:${l.isLoop ? 1 : 0}:${l.trains.length}:${l.trains.reduce((a, t) => a + t.carriages, 0)}`)
      .join('|') + `#${snap.activeLineId}`;

    if (sig !== lastLinesSignature) {
      lastLinesSignature = sig;
      renderLinesDock(snap);
    }
  }

  function renderLinesDock(snap) {
    const frag = document.createDocumentFragment();
    for (const line of snap.lines) {
      const chip = el('div', 'om-line-chip');
      chip.style.setProperty('--line-color', line.color);
      if (line.id === snap.activeLineId) chip.classList.add('is-selected');
      if (!line.unlocked) chip.classList.add('is-locked');

      const selBtn = el('button', 'om-line-select-btn');
      selBtn.type = 'button';
      selBtn.disabled = !line.unlocked;
      selBtn.setAttribute('aria-label', line.unlocked ? `选择${line.name}` : `${line.name}（待每周解锁）`);

      const swatch = el('span', 'om-line-swatch');
      swatch.setAttribute('aria-hidden', 'true');
      const meta = el('span', 'om-line-meta');
      const nameSpan = el('span', 'om-line-name', line.shortName);
      let statStr = '待解锁';
      if (line.unlocked) {
        if (line.stationIds.length === 0) {
          statStr = '空闲';
        } else {
          const loopTag = line.isLoop ? '↻' : '';
          const expCount = line.trains.filter((t) => t.isExpress).length;
          const trainTag = expCount > 0 ? `·快${expCount}` : `·${line.trains.length}车`;
          statStr = `${line.stationIds.length}站${loopTag}${trainTag}`;
        }
      }
      const statSpan = el('span', 'om-line-stat', statStr);
      meta.append(nameSpan, statSpan);
      selBtn.append(swatch, meta);

      selBtn.addEventListener('click', () => {
        audio.unlock();
        game.selectLine(line.id);
        uiState.selectedStationId = null;
        syncHud();
      });

      selBtn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (line.stationIds.length > 0) {
          game.removeLastStation(line.id);
        }
      });

      chip.appendChild(selBtn);

      if (line.unlocked && line.stationIds.length > 0) {
        const mini = el('div', 'om-line-mini-actions');

        const undoBtn = el('button', 'om-line-mini-btn', '↶');
        undoBtn.type = 'button';
        undoBtn.title = `撤回${line.shortName}末站`;
        undoBtn.setAttribute('aria-label', `撤回${line.shortName}末站`);
        undoBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          audio.unlock();
          game.removeLastStation(line.id);
        });

        const clearBtn = el('button', 'om-line-mini-btn om-line-mini-btn--danger', '×');
        clearBtn.type = 'button';
        clearBtn.title = `清空${line.shortName}并退还隧道与列车`;
        clearBtn.setAttribute('aria-label', `清空${line.shortName}`);
        clearBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          audio.unlock();
          game.clearLine(line.id);
        });

        mini.append(undoBtn, clearBtn);
        chip.appendChild(mini);
      }

      frag.appendChild(chip);
    }
    dom.linesDock.replaceChildren(frag);
  }

  // --------------------------------------------------------------------------
  // 地图选择菜单 & 每周三选一扩容 & 结算弹层
  // --------------------------------------------------------------------------
  function renderMenuCards() {
    // 生涯纪录条
    const dailyKey = getDailyKey();
    const dailyRec = career.dailyBest[dailyKey];
    const stripFrag = document.createDocumentFragment();
    const pills = [
      ['最高运客', `${career.bestPassengers} 人次`],
      ['最长运营', `${career.bestDays} 天`],
      ['今日挑战', dailyRec ? `${dailyRec.passengers} 人次` : '未挑战'],
      ['总运营局数', `${career.gamesPlayed} 局`],
    ];
    for (const [label, val] of pills) {
      const p = el('span', 'om-career-pill');
      p.append(document.createTextNode(`${label} `), el('strong', '', val));
      stripFrag.appendChild(p);
    }
    dom.careerStrip.replaceChildren(stripFrag);

    // 今日挑战按钮文案
    const dailyMap = getMapById(getDailyMapId());
    dom.dailyBtnLabel.textContent = `每日 · ${dailyMap.name}`;

    // 三城市地图卡
    const frag = document.createDocumentFragment();
    for (const map of MAPS) {
      const card = el('button', 'om-map-card');
      card.type = 'button';
      card.setAttribute('role', 'radio');
      const isSel = map.id === selectedMapId;
      card.setAttribute('aria-checked', String(isSel));
      if (isSel) card.classList.add('is-selected');

      const preview = buildMiniMapSvg(map);
      const head = el('div', 'om-map-head');
      head.append(el('strong', '', map.name), el('span', 'om-map-tag', map.difficulty));
      const desc = el('p', 'om-map-desc', map.description);

      const best = career.bestByMap[map.id];
      const foot = el('div', 'om-map-foot');
      foot.append(
        el('span', '', `初始隧道 ${map.startingTunnels}`),
        el('span', 'om-num', best ? `最佳 ${best.passengers} 人 / ${best.days} 天` : '尚未纪录')
      );

      card.append(preview, head, desc, foot);
      card.addEventListener('click', () => {
        selectedMapId = map.id;
        renderMenuCards();
      });

      frag.appendChild(card);
    }
    dom.mapGrid.replaceChildren(frag);
    dom.resumeBtn.hidden = !(hasActiveRun && game.phase === 'playing');
  }

  function renderWeeklyDraft(evt) {
    dom.draftTitle.textContent = `第 ${evt.completedWeek} 周顺利达标 · 选择一项扩容方案`;
    dom.draftSub.textContent = `本周安全运送 ${evt.weeklyDelivered} 人次 · 点击卡片或按键盘 1 / 2 / 3 立即生效`;

    const frag = document.createDocumentFragment();
    evt.choices.forEach((choice, idx) => {
      const card = el('button', 'om-upgrade-card');
      card.type = 'button';
      card.style.setProperty('--card-accent', choice.accent);

      const top = el('div', 'om-upgrade-top');
      const iconWrap = el('span', 'om-upgrade-icon');
      iconWrap.appendChild(buildUpgradeIconSvg(choice.icon));
      const keyBadge = el('kbd', 'om-kbd', String(idx + 1));
      top.append(iconWrap, keyBadge);

      const title = el('strong', 'om-upgrade-title', choice.title);
      const badge = el('span', 'om-upgrade-badge', choice.badge);
      const desc = el('p', 'om-upgrade-desc', choice.description);
      const target = el('span', 'om-upgrade-target', choice.targetPreview || '立即生效');

      card.append(top, title, badge, desc, target);
      card.addEventListener('click', () => {
        audio.unlock();
        game.applyWeeklyUpgrade(choice.id);
      });

      frag.appendChild(card);
    });

    dom.draftCards.replaceChildren(frag);
    dom.draftOverlay.hidden = false;
  }

  function openSummaryDialog(stats, isNewBest) {
    dom.summaryBestBadge.hidden = !isNewBest;
    if (stats.failedStation) {
      dom.summaryCause.textContent = `#${stats.failedStation.id} ${stats.failedStation.shapeName} 候车人数达 ${stats.failedStation.waiting} 人，超过容载倒计时上限。`;
    } else {
      dom.summaryCause.textContent = `${stats.mapName} 星轨网运营结束。`;
    }

    const tiles = [
      ['总送达乘客', `${stats.score} 人次`],
      ['坚持运营', `${stats.day} 天（第 ${stats.week} 周）`],
      ['峰值运力', `${stats.peakPassengersPerMinute} 人/分`],
      ['险情挽救', `${stats.clutchSaves} 次`],
      ['运行线路', `${stats.activeLineCount} 条（${stats.loopLineCount} 环线）`],
      ['站点 / 枢纽', `${stats.stationCount} 站 / ${stats.interchangeCount} 枢纽`],
    ];
    const frag = document.createDocumentFragment();
    for (const [label, value] of tiles) {
      const tile = el('div', 'om-summary-tile');
      tile.append(el('span', '', label), el('strong', '', value));
      frag.appendChild(tile);
    }
    dom.summaryGrid.replaceChildren(frag);

    if (typeof dom.summaryDialog.showModal === 'function' && !dom.summaryDialog.open) {
      dom.summaryDialog.showModal();
    }
  }

  // --------------------------------------------------------------------------
  // 开局入口
  // --------------------------------------------------------------------------
  function startNewRun({ mapId = selectedMapId, mode = 'classic' } = {}) {
    audio.unlock();
    hideToast();
    if (dom.summaryDialog.open) dom.summaryDialog.close();
    dom.draftOverlay.hidden = true;
    dom.menuOverlay.hidden = true;
    uiState.selectedStationId = null;
    uiState.drag = null;
    uiState.preview = null;

    selectedMapId = mode === 'daily' ? getDailyMapId() : mapId;
    game.start({ mapId: selectedMapId, mode });
    hasActiveRun = true;
    lastLinesSignature = '';
    syncHud();
    renderMenuCards();
  }

  // --------------------------------------------------------------------------
  // Canvas 指针交互（拖拽连线 + 轻点两站连线 + 右键快速撤回）
  // --------------------------------------------------------------------------
  function getCanvasWorldPos(clientX, clientY) {
    const rect = dom.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return screenToWorld(sx, sy, renderer.viewport);
  }

  function findStationAt(worldPt, isTouch = false) {
    const hitRadius = isTouch ? 38 : 28;
    let best = null;
    let bestD = hitRadius;
    for (const st of game.stations) {
      const d = distance(worldPt, st);
      if (d <= bestD) {
        bestD = d;
        best = st;
      }
    }
    return best;
  }

  function findLineAtPoint(worldPt) {
    let bestLineId = null;
    let bestD = 18;
    for (const line of game.lines) {
      for (const seg of line.segments) {
        const d = pointToPolylineDistance(worldPt, seg.points);
        if (d < bestD) {
          bestD = d;
          bestLineId = line.id;
        }
      }
    }
    return bestLineId;
  }

  dom.canvas.addEventListener('pointerdown', (e) => {
    if (game.phase !== 'playing' || !dom.menuOverlay.hidden) return;
    if (e.button !== 0 || uiState.drag) return;
    audio.unlock();

    const isTouch = e.pointerType === 'touch';
    const wp = getCanvasWorldPos(e.clientX, e.clientY);
    const st = findStationAt(wp, isTouch);

    if (st) {
      dom.canvas.setPointerCapture(e.pointerId);
      uiState.drag = {
        pointerId: e.pointerId,
        fromStationId: st.id,
        startScreenX: e.clientX,
        startScreenY: e.clientY,
        worldPoint: wp,
        moved: false,
        snapStation: null,
        isTouch,
      };
      uiState.preview = null;
    } else {
      uiState.selectedStationId = null;
      uiState.preview = null;
    }
  });

  dom.canvas.addEventListener('pointermove', (e) => {
    if (game.phase !== 'playing') return;
    const isTouch = e.pointerType === 'touch';
    const wp = getCanvasWorldPos(e.clientX, e.clientY);
    const hovered = findStationAt(wp, isTouch);
    uiState.hoverStation = hovered;
    dom.canvas.style.cursor = hovered ? 'pointer' : 'crosshair';

    if (uiState.drag && uiState.drag.pointerId === e.pointerId) {
      const moveDist = Math.hypot(
        e.clientX - uiState.drag.startScreenX,
        e.clientY - uiState.drag.startScreenY
      );
      if (moveDist > 10) {
        uiState.drag.moved = true;
        uiState.selectedStationId = null;
      }
      uiState.drag.worldPoint = wp;
      if (hovered && hovered.id !== uiState.drag.fromStationId) {
        uiState.drag.snapStation = hovered;
        uiState.preview = game.previewConnection(game.activeLineId, uiState.drag.fromStationId, hovered.id);
      } else {
        uiState.drag.snapStation = null;
        uiState.preview = null;
      }
    } else if (uiState.selectedStationId && hovered && hovered.id !== uiState.selectedStationId) {
      uiState.preview = game.previewConnection(game.activeLineId, uiState.selectedStationId, hovered.id);
    } else {
      uiState.preview = null;
    }
  });

  function finishPointer(e) {
    const drag = uiState.drag;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.type !== 'pointerup' || game.phase !== 'playing' || !dom.menuOverlay.hidden) {
      uiState.drag = null;
      uiState.preview = null;
      return;
    }
    if (dom.canvas.hasPointerCapture(e.pointerId)) {
      dom.canvas.releasePointerCapture(e.pointerId);
    }

    const wp = getCanvasWorldPos(e.clientX, e.clientY);
    const targetSt = findStationAt(wp, drag.isTouch);

    if (drag.moved) {
      if (targetSt && targetSt.id !== drag.fromStationId) {
        const res = game.connectStations(game.activeLineId, drag.fromStationId, targetSt.id);
        if (!res.ok && res.reason === 'already_connected') {
          showToast('这两座站点已在当前线路上；可切换其他颜色线路建立换乘', { duration: 2600 });
        }
      }
    } else {
      // 轻点两站模式（触控与无障碍鼠标操作极度友好）
      const tappedId = drag.fromStationId;
      if (uiState.selectedStationId === null) {
        uiState.selectedStationId = tappedId;
      } else if (uiState.selectedStationId === tappedId) {
        uiState.selectedStationId = null;
      } else {
        const res = game.connectStations(game.activeLineId, uiState.selectedStationId, tappedId);
        if (res.ok && (res.action === 'create' || res.action === 'extend_tail' || res.action === 'extend_head')) {
          uiState.selectedStationId = tappedId; // 顺手继续点选下一站延伸
        } else {
          uiState.selectedStationId = null;
          if (!res.ok && res.reason === 'already_connected') {
            showToast('这两座站点已在当前线路上；可切换其他颜色线路建立换乘', { duration: 2600 });
          }
        }
      }
    }

    uiState.drag = null;
    uiState.preview = null;
  }

  dom.canvas.addEventListener('pointerup', finishPointer);
  dom.canvas.addEventListener('pointercancel', finishPointer);
  dom.canvas.addEventListener('lostpointercapture', finishPointer);

  dom.canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (game.phase !== 'playing') return;
    audio.unlock();
    uiState.selectedStationId = null;
    const wp = getCanvasWorldPos(e.clientX, e.clientY);
    const hitLineId = findLineAtPoint(wp);
    const lineId = hitLineId !== null ? hitLineId : game.activeLineId;
    game.removeLastStation(lineId);
  });

  // --------------------------------------------------------------------------
  // 按钮与快捷键绑定
  // --------------------------------------------------------------------------
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || game.phase !== 'playing' || !dom.menuOverlay.hidden) return;
    uiState.drag = uiState.preview = null;
    game.setPaused(true);
    syncHud();
  });

  dom.pauseBtn.addEventListener('click', () => {
    audio.unlock();
    game.togglePause();
    syncHud();
  });

  dom.speed1Btn.addEventListener('click', () => {
    audio.unlock();
    game.setPaused(false);
    game.setSpeed(1);
    syncHud();
  });

  dom.speed2Btn.addEventListener('click', () => {
    audio.unlock();
    game.setPaused(false);
    game.setSpeed(2);
    syncHud();
  });

  function triggerHint() {
    audio.unlock();
    if (game.phase !== 'playing') return;
    const hint = game.findBestConnectionHint();
    if (!hint) {
      showToast('当前路网结构非常均衡，暂无需紧急调整！', { variant: 'success', duration: 2600 });
      return;
    }
    game.selectLine(hint.lineId);
    syncHud();
    showToast(`建议：${hint.reason}`, {
      variant: 'info',
      showApplyHint: true,
      duration: 0,
    });
  }

  function applyHintNow() {
    audio.unlock();
    if (game.phase !== 'playing') return;
    const res = game.applyConnectionHint();
    if (res.ok) {
      hideToast();
      showToast(`已采纳建议：${res.hint.reason}`, { variant: 'success', duration: 2600 });
    }
  }

  dom.hintBtn.addEventListener('click', triggerHint);
  dom.applyHintBtn.addEventListener('click', applyHintNow);
  dom.toastCloseBtn.addEventListener('click', () => {
    game.clearHint();
    hideToast();
    syncHud();
  });

  dom.rulesBtn.addEventListener('click', () => {
    audio.unlock();
    if (typeof dom.rulesDialog.showModal === 'function' && !dom.rulesDialog.open) {
      dom.rulesDialog.showModal();
    }
  });

  dom.muteBtn.addEventListener('click', () => {
    const muted = audio.toggleMute();
    dom.muteBtn.setAttribute('aria-pressed', String(muted));
    dom.muteBtn.textContent = muted ? '✕' : '♪';
  });

  dom.menuBtn.addEventListener('click', () => {
    audio.unlock();
    if (game.phase === 'playing') {
      game.setPaused(true);
      syncHud();
    }
    renderMenuCards();
    dom.menuOverlay.hidden = false;
  });

  document.getElementById('om-starter-btn').addEventListener('click', () => {
    startNewRun({ mapId: selectedMapId });
    if (game.buildStarterLine()) {
      showToast('已通车 · 点线路端点再点新站即可延长', { duration: 6000 });
    } else {
      game.setPaused(true);
      showToast('隧道不足，已暂停。请手动连接两站后继续。');
    }
    syncHud();
  });
  dom.startBtn.addEventListener('click', () => startNewRun({ mapId: selectedMapId, mode: 'classic' }));
  dom.dailyBtn.addEventListener('click', () => startNewRun({ mode: 'daily' }));
  dom.resumeBtn.addEventListener('click', () => {
    dom.menuOverlay.hidden = true;
    if (game.phase === 'playing') {
      game.setPaused(false);
      syncHud();
    }
  });

  dom.retryBtn.addEventListener('click', () => startNewRun({ mapId: game.map.id, mode: game.mode }));
  dom.summaryDailyBtn.addEventListener('click', () => startNewRun({ mode: 'daily' }));
  dom.summaryMenuBtn.addEventListener('click', () => {
    if (dom.summaryDialog.open) dom.summaryDialog.close();
    renderMenuCards();
    dom.menuOverlay.hidden = false;
  });

  dom.resTrainsBtn.addEventListener('click', () => {
    audio.unlock();
    const res = game.assignTrainToLine(game.activeLineId, true);
    if (res.ok) {
      audio.playUpgrade();
      const label = res.isExpress ? '高速快车' : '标准列车';
      showToast(`已向 ${LINE_PALETTE[res.lineId].shortName} 增派 1 列${label}`, { variant: 'success', duration: 2400 });
      syncHud();
    }
  });

  dom.resCarriagesBtn.addEventListener('click', () => {
    audio.unlock();
    const res = game.attachCarriageToLine(game.activeLineId);
    if (res.ok) {
      audio.playUpgrade();
      showToast(`已为 ${LINE_PALETTE[res.lineId].shortName} 加挂车厢（单列上限 ${res.capacity} 人）`, {
        variant: 'success',
        duration: 2400,
      });
      syncHud();
    }
  });

  // 全局快捷键
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    // 每周三选一期间支持 1 / 2 / 3 快捷键
    if (game.phase === 'draft' && game.weeklyDraft) {
      if (e.key === '1' || e.key === '2' || e.key === '3') {
        const idx = Number(e.key) - 1;
        const choice = game.weeklyDraft.choices[idx];
        if (choice) {
          e.preventDefault();
          audio.unlock();
          game.applyWeeklyUpgrade(choice.id);
        }
      }
      return;
    }

    if (dom.rulesDialog.open || dom.summaryDialog.open) {
      if (e.key.toLowerCase() === 'r' && dom.summaryDialog.open) {
        e.preventDefault();
        startNewRun({ mapId: game.map.id, mode: game.mode });
      }
      return;
    }

    if (e.key === 'Escape') {
      uiState.selectedStationId = null;
      game.clearHint();
      hideToast();
      if (!dom.menuOverlay.hidden && hasActiveRun && game.phase === 'playing') {
        dom.menuOverlay.hidden = false;
        dom.resumeBtn.click();
      }
      return;
    }

    if (!dom.menuOverlay.hidden) return;

    if (e.code === 'Space') {
      e.preventDefault();
      audio.unlock();
      game.togglePause();
      syncHud();
    } else if (e.key >= '1' && e.key <= '6') {
      const idx = Number(e.key) - 1;
      if (game.selectLine(idx)) {
        uiState.selectedStationId = null;
        syncHud();
      }
    } else if (e.key === 'h' || e.key === 'H') {
      e.preventDefault();
      if (e.shiftKey) {
        applyHintNow();
      } else {
        triggerHint();
      }
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      startNewRun({ mapId: game.map.id, mode: game.mode });
    } else if (e.key === 'm' || e.key === 'M') {
      dom.muteBtn.click();
    } else if (e.key === '?' || e.key === '/') {
      e.preventDefault();
      dom.rulesBtn.click();
    }
  });

  // --------------------------------------------------------------------------
  // Canvas 自适应尺寸 & 60fps 渲染主循环
  // --------------------------------------------------------------------------
  function handleResize() {
    const rect = dom.stageWrap.getBoundingClientRect();
    renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1);
  }

  handleResize();
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(handleResize);
    ro.observe(dom.stageWrap);
  } else {
    window.addEventListener('resize', handleResize);
  }

  let lastFrame = performance.now();
  let hudAccumulator = 0;

  function frame(now) {
    screenAwake.setWanted(dom.menuOverlay.hidden && !dom.rulesDialog.open && game.phase === 'playing' && !game.paused);
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;

    if (dom.menuOverlay.hidden && !dom.rulesDialog.open) {
      game.tick(dt);
    }

    const snap = game.getSnapshot();
    renderer.render(snap, uiState, now / 1000);

    hudAccumulator += dt;
    if (hudAccumulator >= 0.12) {
      hudAccumulator = 0;
      syncHud();
    }

    requestAnimationFrame(frame);
  }

  // 初始界面：检查 ?mode=daily 直达每日挑战，否则展示精致地图选择界面并在背后预热城市画布
  const params = new URLSearchParams(window.location.search);
  const queryMode = params.get('mode');
  const queryMap = params.get('map');

  if (queryMode === 'daily') {
    startNewRun({ mode: 'daily' });
  } else {
    if (queryMap && MAPS.some((m) => m.id === queryMap)) {
      selectedMapId = queryMap;
    }
    game.start({ mapId: selectedMapId, mode: 'classic' });
    game.setPaused(true);
    renderMenuCards();
    syncHud();
    dom.menuOverlay.hidden = false;
  }

  requestAnimationFrame(frame);

  // 注册作用域离线 Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBrowserApp, { once: true });
  } else {
    initBrowserApp();
  }
}
