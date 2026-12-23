import { gameStorage, getDailyStampDateKey, readJson, recordDailyStamp, writeJson } from '../../../shared/game-storage.js';
import { bindMuteToggle, createCanvasGame } from '../../../shared/game-shell.js';
import { celebrate } from '../../../shared/celebrate.js';
/**
 * 《星河调度 · STAR TRANSIT》前端交互控制器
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
import { OrbitMetroGame, OVERCROWD_LIMIT } from './engine.js';
import { OrbitMetroRenderer, screenToWorld } from './render.js';
import { OrbitMetroAudio } from './audio.js';
import {
  el,
  svgEl,
  bindDialogFallback,
  bindIds,
  bindRadioGroup,
  openDialog,
  closeDialog,
  isImeEvent,
  watchReducedMotion,
} from '../../../shared/app-kit.js';

export const STORAGE_KEY = 'orbit_metro_v1';
export const MAX_DAILY_BEST_ENTRIES = 45;
const CLOCK_CIRCUMFERENCE = 2 * Math.PI * 11;

export function extractDailyDateKey(dailyKey) {
  const match = typeof dailyKey === 'string' ? dailyKey.match(/\d{4}-\d{2}-\d{2}/) : null;
  return match ? match[0] : getDailyStampDateKey();
}

function sanitizeScoreMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const passengers = Number.isFinite(val.passengers) ? Math.max(0, Math.floor(val.passengers)) : 0;
    const days = Number.isFinite(val.days) ? Math.max(0, Math.floor(val.days)) : 0;
    out[key] = { passengers, days };
  }
  return out;
}

export function pruneDailyBest(dailyBest, maxEntries = MAX_DAILY_BEST_ENTRIES) {
  const sanitized = sanitizeScoreMap(dailyBest);
  const entries = Object.entries(sanitized);
  if (entries.length <= maxEntries) return sanitized;
  entries.sort((a, b) => b[0].localeCompare(a[0]));
  return Object.fromEntries(entries.slice(0, maxEntries));
}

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
  const parsed = readJson(STORAGE_KEY, null, { storage });
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return createDefaultCareer();
  return {
    bestPassengers: Number.isFinite(parsed.bestPassengers) ? Math.max(0, Math.floor(parsed.bestPassengers)) : 0,
    bestDays: Number.isFinite(parsed.bestDays) ? Math.max(0, Math.floor(parsed.bestDays)) : 0,
    bestByMap: sanitizeScoreMap(parsed.bestByMap),
    dailyBest: pruneDailyBest(parsed.dailyBest),
    gamesPlayed: Number.isFinite(parsed.gamesPlayed) ? Math.max(0, Math.floor(parsed.gamesPlayed)) : 0,
  };
}

export function saveCareer(career, storage = gameStorage()) {
  return writeJson(STORAGE_KEY, career, { storage });
}

export function recordRunResult(career, stats) {
  const next = {
    bestPassengers: Number.isFinite(career?.bestPassengers) ? Math.max(0, Math.floor(career.bestPassengers)) : 0,
    bestDays: Number.isFinite(career?.bestDays) ? Math.max(0, Math.floor(career.bestDays)) : 0,
    bestByMap: sanitizeScoreMap(career?.bestByMap),
    dailyBest: sanitizeScoreMap(career?.dailyBest),
    gamesPlayed: (Number.isFinite(career?.gamesPlayed) ? Math.max(0, Math.floor(career.gamesPlayed)) : 0) + 1,
  };

  const score = Number.isFinite(stats?.score) ? Math.max(0, Math.floor(stats.score)) : 0;
  const day = Number.isFinite(stats?.day) ? Math.max(0, Math.floor(stats.day)) : 0;

  let isNewBest = false;
  if (score > next.bestPassengers) {
    next.bestPassengers = score;
    isNewBest = true;
  }
  if (day > next.bestDays) {
    next.bestDays = day;
  }

  const prevMap = next.bestByMap[stats.mapId] || { passengers: 0, days: 0 };
  if (score > prevMap.passengers || day > prevMap.days) {
    if (score > prevMap.passengers) isNewBest = true;
    next.bestByMap[stats.mapId] = {
      passengers: Math.max(prevMap.passengers, score),
      days: Math.max(prevMap.days, day),
    };
  }

  if (stats.mode === 'daily' && stats.dailyKey) {
    const prevDaily = next.dailyBest[stats.dailyKey] || { passengers: 0, days: 0 };
    if (score > prevDaily.passengers) isNewBest = true;
    next.dailyBest[stats.dailyKey] = {
      passengers: Math.max(prevDaily.passengers, score),
      days: Math.max(prevDaily.days, day),
    };
    next.dailyBest = pruneDailyBest(next.dailyBest);
  }

  return { career: next, isNewBest };
}

function buildMiniMapSvg(map) {
  const svg = svgEl('svg', {
    viewBox: `0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}`,
    class: 'om-map-preview',
    'aria-hidden': 'true',
  });

  // 背景环线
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
        stroke: '#d1bef8',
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
        stroke: '#7a82d4',
        'stroke-width': ch.halfWidth * 1.75,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      })
    );
  }

  // 示例星路连线与初始三站
  const s = map.initialStations;
  if (s.length >= 3) {
    svg.appendChild(
      svgEl('path', {
        d: `M ${s[0].x} ${s[0].y} L ${s[1].x} ${s[1].y} L ${s[2].x} ${s[2].y}`,
        fill: 'none',
        stroke: '#e2a84b',
        'stroke-width': 19,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      })
    );
    for (const st of s) {
      svg.appendChild(
        svgEl('circle', {
          cx: st.x,
          cy: st.y,
          r: 34,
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
  const dom = bindIds('om-', `
    app zoom mapDetail mapName restart undo clear advisory stationInfo tour replay report
    draftEyebrow draftTakeover summaryTitle summaryEyebrow
    canvas stageWrap cityName modeBadge aiBadge score clockArc dayLabel pauseBtn aiBtn aiLabel hintBtn rulesBtn
    muteBtn menuBtn onboardingTip pausedBanner toast toastText applyHintBtn toastCloseBtn
    linesDock resTrainsBtn resTrainsVal resCarriagesBtn resCarriagesVal resTunnels
    resTunnelsVal menuOverlay menuRulesBtn menuMuteBtn careerStrip mapGrid startBtn dailyBtn dailyBtnLabel resumeBtn
    draftOverlay draftTitle draftSub draftCards rulesDialog summaryDialog summaryBestBadge
    summaryCause summaryGrid retryBtn summaryDailyBtn summaryMenuBtn
    aiCoach aiCoachText takeoverBtn demoBtn
  `, {
    speed1Btn: 'om-speed-1-btn', speed2Btn: 'om-speed-2-btn',
  });

  if (!dom.canvas || !dom.stageWrap) return;

  const audio = new OrbitMetroAudio();
  const renderer = new OrbitMetroRenderer(dom.canvas);
  let career = loadCareer();
  let selectedMapId = MAPS[0].id;
  let hasActiveRun = false;
  let toastTimer = null;
  let aiEnabled = false;
  let aiCooldown = 0;
  let restartArmedUntil = 0;
  let pendingRun = null;
  let armedLine = null;
  let clearTimeoutId = null;
  let pausedBeforeMenu = false;
  let lastReport = null;

  const uiState = {
    selectedStationId: null,
    keyboardStationId: null,
    center: null,
    pan: null,
    hoverStation: null,
    drag: null,
    preview: null,
  };

  const game = new OrbitMetroGame({
    onEvent: (evt) => handleEngineEvent(evt),
  });

  bindDialogFallback(dom.rulesDialog);
  bindDialogFallback(dom.summaryDialog);
  bindRadioGroup(dom.mapGrid);
  watchReducedMotion((reduced) => renderer.setReducedMotion(reduced));
  bindMuteToggle(dom.muteBtn, audio);
  function syncMenuMute() {
    if (!dom.menuMuteBtn || !dom.muteBtn) return;
    const muted = dom.muteBtn.getAttribute('aria-pressed') === 'true';
    dom.menuMuteBtn.setAttribute('aria-pressed', String(muted));
    dom.menuMuteBtn.textContent = dom.muteBtn.textContent;
  }
  syncMenuMute();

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
          showToast(`${LINE_PALETTE[evt.lineId].shortName} 环线闭合成功，双循环高速运行！`, {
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
        showToast(`桥梁不足（需要 ${evt.needed}，当前剩余 ${evt.available}），可绕行或等待每周补给`, {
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
        celebrate('milestone', { zIndex: 35 });
        uiState.drag = null;
        uiState.preview = null;
        uiState.selectedStationId = null;
        if (aiEnabled) aiCooldown = Math.max(aiCooldown, 0.85);
        renderWeeklyDraft(evt);
        break;
      case 'upgrade_applied':
        audio.playUpgrade();
        dom.draftOverlay.hidden = true;
        dom.app.inert = false;
        dom.canvas.focus({ preventScroll: true });
        showToast(evt.detail, { variant: 'success', duration: 3600 });
        syncHud();
        break;
      case 'gameover': {
        audio.playGameOver();
        uiState.drag = null;
        uiState.preview = null;
        uiState.selectedStationId = null;
        const isAiRun = Boolean(evt.stats?.usedAi || aiEnabled);
        let isNewBest = false;
        if (!isAiRun) {
          const recorded = recordRunResult(career, evt.stats);
          career = recorded.career;
          isNewBest = recorded.isNewBest;
          saveCareer(career);
          if (evt.stats.mode === 'daily') {
            recordDailyStamp('orbit-metro', {
              dateKey: extractDailyDateKey(evt.stats.dailyKey),
              score: evt.stats.score,
              label: `${evt.stats.score} 人`,
            });
          }
        }
        aiEnabled = false;
        syncAiUi();
        lastReport = { stats: { ...evt.stats, usedAi: isAiRun }, isNewBest };
        hideToast();
        renderMenuCards();
        openSummaryDialog(lastReport.stats, isNewBest);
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

  function getTrainsUnavailableReason(snap = game.getSnapshot()) {
    const res = snap.resources;
    const activeLine = snap.lines[snap.activeLineId];
    const activeLineOperational = Boolean(activeLine && activeLine.unlocked && activeLine.stationIds.length >= 2);
    if (!activeLineOperational) return '当前选中线路尚未开通，请先连接至少 2 座站点';
    if (res.availableTrains <= 0) return '暂无待命列车，每周日达标选卡可补充机车';
    return '';
  }

  function getCarriagesUnavailableReason(snap = game.getSnapshot()) {
    const res = snap.resources;
    const activeLine = snap.lines[snap.activeLineId];
    const activeLineOperational = Boolean(activeLine && activeLine.unlocked && activeLine.stationIds.length >= 2);
    if (res.availableCarriages <= 0) return '暂无待命车厢，每周日达标选卡可获得扩容车厢';
    if (!activeLineOperational || !activeLine.trains.length) return '当前选中线路暂无运行中列车';
    if (activeLine.trains.every((t) => t.carriages >= 3)) return '该线路所有列车均已满挂车厢（每列最多 3 节）';
    return '';
  }

  function syncHud(snap = game.getSnapshot()) {
    const finished = snap.phase === 'gameover';
    dom.app.classList.toggle('is-finished', finished);
    dom.tour.hidden = !finished;
    const canZoom = snap.stations.length >= 6 || renderer.viewport.scale < 0.72 || uiState.center;
    dom.zoom.hidden = finished || !canZoom;
    if (uiState.center && finished) uiState.center = null;
    if (!dom.stationInfo.hidden) describeStation(uiState.keyboardStationId ?? uiState.selectedStationId);
    dom.mapName.textContent = snap.map.name;
    const active = snap.lines[snap.activeLineId];
    const empty = !active.stationIds.length;
    dom.undo.disabled = empty;
    dom.clear.disabled = empty;
    if (armedLine !== null && (empty || armedLine !== snap.activeLineId)) disarmClear();
    dom.undo.title = '撤回' + active.shortName + '的末站';
    dom.clear.title = '清空' + active.shortName + '并退还列车和桥梁';
    const crowded = snap.stations.filter(st => st.rescueSeconds !== null)
      .sort((a, b) => a.rescueSeconds - b.rescueSeconds)[0];
    const note = !game.hasMainRoute() ? '甲站和乙站尚未通车，可以换乘接通'
      : game.weeklyDelivered
        ? `主站已通 · 本周送达 ${game.weeklyDelivered} 人次`
        : '主站已通 · 把旅客送到相同形状的车站';
    dom.advisory.textContent = crowded ? SHAPE_MAP[crowded.shape].name + '超载 · 剩 ' + crowded.rescueSeconds + ' 秒，暂停改线或派车'
      : (snap.usedAi ? '练习 · ' : snap.mode === 'daily' ? '每日 · ' : '') + note;
    dom.advisory.classList.toggle('is-warning', Boolean(crowded));
    dom.cityName.textContent = snap.map.name;
    const isDaily = snap.mode === 'daily';
    dom.modeBadge.hidden = !isDaily;
    if (isDaily) {
      const dailyRec = career.dailyBest[snap.dailyKey || getDailyKey()];
      dom.modeBadge.textContent = '每日';
      dom.modeBadge.title = dailyRec
        ? `今日挑战 · 最佳 ${dailyRec.passengers} 人次`
        : '今日挑战 · 尚无纪录';
    }
    if (dom.aiBadge) {
      if (aiEnabled && (snap.phase === 'playing' || snap.phase === 'draft')) {
        dom.aiBadge.hidden = false;
        dom.aiBadge.textContent = 'AI 托管';
        dom.aiBadge.classList.remove('is-practice');
        dom.aiBadge.title = 'AI 自动调度中（不覆盖个人纪录）';
      } else if (snap.usedAi && (snap.phase === 'playing' || snap.phase === 'draft')) {
        dom.aiBadge.hidden = false;
        dom.aiBadge.textContent = '已接管 · 练习';
        dom.aiBadge.classList.add('is-practice');
        dom.aiBadge.title = '本局曾开启 AI 示范，结束时不会覆盖个人纪录';
      } else {
        dom.aiBadge.hidden = true;
      }
    }
    dom.score.textContent = String(snap.score);
    const dayInWeek = (snap.day - 1) % 7;
    dom.dayLabel.textContent = '第 ' + snap.week + ' 周 · ' + (dayInWeek + 1) + '/7';
    dom.pauseBtn.setAttribute('aria-label', snap.paused ? '继续运行' : '暂停运行');

    // 圆形周期时钟进度
    const weekDayFrac = (dayInWeek + snap.dayProgress) / 7;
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
    if (snap.phase === 'playing' && crowded && !snap.paused && !aiEnabled && !toastVisible) {
      dom.onboardingTip.hidden = true;
    }

    // 底部资源池
    const res = snap.resources;
    const trainsReason = getTrainsUnavailableReason(snap);
    const carriagesReason = getCarriagesUnavailableReason(snap);

    dom.resTrainsVal.textContent = res.availableExpressTrains > 0
      ? `${res.availableTrains} (快${res.availableExpressTrains})`
      : String(res.availableTrains);
    dom.resTrainsBtn.setAttribute('aria-disabled', String(Boolean(trainsReason)));
    dom.resTrainsBtn.classList.toggle('is-unavailable', Boolean(trainsReason));
    dom.resTrainsBtn.title = trainsReason || '点击向当前选中线路增派待命列车';

    dom.resCarriagesVal.textContent = String(res.availableCarriages);
    dom.resCarriagesBtn.setAttribute('aria-disabled', String(Boolean(carriagesReason)));
    dom.resCarriagesBtn.classList.toggle('is-unavailable', Boolean(carriagesReason));
    dom.resCarriagesBtn.title = carriagesReason || '点击为当前选中线路加挂扩容车厢 (+6 座)';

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
      chip.dataset.line = String(line.id);
      chip.style.setProperty('--line-color', line.color);
      if (line.id === snap.activeLineId) chip.classList.add('is-selected');
      if (!line.unlocked) chip.classList.add('is-locked');

      const selBtn = el('button', 'om-line-select-btn');
      selBtn.type = 'button';
      selBtn.disabled = !line.unlocked;
      selBtn.title = line.unlocked ? `切换至${line.name}` : `${line.name}尚未解锁：每周日达标三选一时可解锁新线路`;
      selBtn.setAttribute('aria-pressed', String(line.id === snap.activeLineId));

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
          const trainTag = '·' + line.trains.length + '车';
          statStr = `${line.stationIds.length}站${loopTag}${trainTag}`;
        }
      }
      const statSpan = el('span', 'om-line-stat', statStr);
      if (line.trains.some(t => t.isExpress)) {
        statSpan.append(el('span', 'om-express', '⚡'));
        selBtn.title += '，含快车';
      }
      meta.append(nameSpan, statSpan);
      selBtn.append(swatch, meta);

      selBtn.addEventListener('click', () => {
        audio.unlock();
        if (!line.unlocked) {
          showToast(`${line.name}尚未解锁：每周日达标三选一时可解锁新线路`, { duration: 2400 });
          return;
        }
        game.selectLine(line.id);
        clearStationSelection();
        syncHud();
      });

      selBtn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (line.stationIds.length > 0) {
          game.removeLastStation(line.id);
        }
      });

      chip.appendChild(selBtn);

      frag.appendChild(chip);
    }
    const focusedLine = document.activeElement?.closest('.om-line-chip')?.dataset.line;
    dom.linesDock.replaceChildren(frag);
    if (focusedLine) dom.linesDock.children[Number(focusedLine)]?.querySelector('button')?.focus({ preventScroll: true });
  }

  // --------------------------------------------------------------------------
  // 地图选择菜单 & 每周三选一扩容 & 结算弹层
  // --------------------------------------------------------------------------
  function renderMenuCards() {
    const hadFocusInGrid = dom.mapGrid.contains(document.activeElement);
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
    dom.careerStrip.hidden = !career.gamesPlayed;

    // 今日挑战按钮文案
    const dailyMap = getMapById(getDailyMapId());
    dom.dailyBtnLabel.textContent = `每日 · ${dailyMap.name}`;

    // 三星图地图卡
    const frag = document.createDocumentFragment();
    let selectedCard = null;
    for (const map of MAPS) {
      const card = el('button', 'om-map-card');
      card.type = 'button';
      card.setAttribute('role', 'radio');
      const isSel = map.id === selectedMapId;
      card.setAttribute('aria-checked', String(isSel));
      card.tabIndex = isSel ? 0 : -1;
      if (isSel) {
        card.classList.add('is-selected');
        selectedCard = card;
      }

      const preview = buildMiniMapSvg(map);
      const head = el('div', 'om-map-head');
      head.append(el('strong', '', map.name), el('span', 'om-map-tag', map.difficulty));
      if (isSel) {
        const best = career.bestByMap[map.id];
        dom.mapDetail.textContent = map.description + ' 桥梁 ' + map.startingTunnels + ' 座'
          + (best ? ' · 最佳 ' + best.passengers + ' 人次' : '');
      }
      card.append(preview, head);
      card.addEventListener('click', () => {
        if (selectedMapId === map.id) return;
        selectedMapId = map.id;
        if (!hasActiveRun) {
          game.start({ mapId: selectedMapId, mode: 'classic' });
          game.setPaused(true);
          lastLinesSignature = '';
          syncHud();
        }
        renderMenuCards();
      });

      frag.appendChild(card);
    }
    dom.mapGrid.replaceChildren(frag);
    if (hadFocusInGrid && selectedCard) selectedCard.focus({ preventScroll: true });
    dom.resumeBtn.hidden = !(hasActiveRun && game.phase === 'playing');
  }

  function renderWeeklyDraft(evt) {
    const isTouchOrNarrow = Boolean(
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
      || window.innerWidth <= 900
    );
    dom.draftEyebrow.textContent = '第 ' + evt.completedWeek + ' 周 · 周末扩容';
    dom.draftTitle.textContent = evt.mainRouteOpen ? '主站通车 · 达标 ' + evt.connectedWeeks + ' 周' : '主站本周未达标';
    dom.draftSub.textContent = (evt.mainRouteOpen ? '本周平安送达 ' + evt.weeklyDelivered + ' 人次。' : '下周请连通甲、乙两站，并送达旅客。')
      + (aiEnabled ? 'AI 即将选择扩建。' : isTouchOrNarrow ? '选一项扩建，迎接下一周。' : '点击卡片或按 1 / 2 / 3 扩建路网。');
    dom.draftTakeover.hidden = !aiEnabled;
    if (aiEnabled) aiCooldown = Math.max(aiCooldown, 2.5);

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
    dom.app.inert = true;
    dom.draftOverlay.scrollTop = 0;
    dom.draftCards.querySelector('button')?.focus({ preventScroll: true });
  }

  function openSummaryDialog(stats, isNewBest) {
    dom.summaryTitle.textContent = stats.connectedWeeks ? '主站达标 ' + stats.connectedWeeks + ' 周' : '本次运营结束';
    dom.summaryEyebrow.textContent = stats.mapName + ' · ' + (stats.mode === 'daily' ? '每日调度' : '运营周报');
    dom.summaryDailyBtn.textContent = stats.mode === 'daily' ? '自由连线' : '每日调度';
    if (stats.usedAi) {
      dom.summaryBestBadge.textContent = 'AI 练习 · 不计纪录';
      dom.summaryBestBadge.hidden = false;
    } else {
      dom.summaryBestBadge.textContent = '✦ 新纪录';
      dom.summaryBestBadge.hidden = !isNewBest;
    }
    if (stats.failedStation) {
      const waiting = stats.failedStation.waiting;
      const tip = stats.activeLineCount ? '下次可暂停改线，或给繁忙的线路派车。' : '试试「三站起步」，先接通旅客去往的星站。';
      dom.summaryCause.textContent = stats.failedStation.shapeName + '有 ' + waiting + ' 人候车，超载倒计时已结束。' + tip;
    } else {
      dom.summaryCause.textContent = `${stats.mapName} 的列车已停运。`;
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
    openDialog(dom.summaryDialog);
  }

  // --------------------------------------------------------------------------
  // 开局入口
  // --------------------------------------------------------------------------
  function startNewRun({ mapId = selectedMapId, mode = 'classic', demo = false } = {}) {
    audio.unlock();
    hideToast();
    closeDialog(dom.summaryDialog);
    dom.draftOverlay.hidden = true;
    dom.menuOverlay.hidden = true;
    dom.app.inert = false;
    lastReport = null;
    uiState.center = uiState.pan = null;
    dom.zoom.textContent = '放大';
    dom.zoom.setAttribute('aria-pressed', 'false');
    disarmClear();
    clearStationSelection();
    uiState.selectedStationId = null;
    uiState.hoverStation = null;
    uiState.drag = null;
    uiState.preview = null;
    restartArmedUntil = 0;
    aiEnabled = Boolean(demo);

    selectedMapId = mode === 'daily' ? getDailyMapId() : mapId;
    game.start({ mapId: selectedMapId, mode });
    if (aiEnabled) {
      game.usedAi = true;
      aiCooldown = 0.25;
    }
    hasActiveRun = true;
    lastLinesSignature = '';
    syncAiUi();
    syncHud();
    renderMenuCards();
    // Keep shared daily links reproducible after the player changes modes.
    const url = new URL(location.href);
    if (mode === 'daily') {
      url.searchParams.set('mode', 'daily');
      url.searchParams.delete('map');
    } else {
      url.searchParams.delete('mode');
      url.searchParams.set('map', selectedMapId);
    }
    try { history.replaceState(null, '', url); } catch { /* standalone context */ }
    dom.canvas.focus({ preventScroll: true });
  }

  // --------------------------------------------------------------------------
  // Canvas 指针交互（拖拽连线 + 轻点两站连线 + 中段拖出插站 + 右键快速撤回）
  // --------------------------------------------------------------------------
  function getCanvasWorldPos(clientX, clientY) {
    const rect = dom.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return screenToWorld(sx, sy, renderer.viewport);
  }

  function findStationAt(worldPt, isTouch = false) {
    const minPixels = isTouch ? 22 : 14;
    const hitRadius = Math.max(23, minPixels / renderer.viewport.scale);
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

  function findSegmentAtPoint(worldPt, isTouch = false) {
    let best = null;
    let bestD = isTouch ? 24 : 16;
    for (const line of game.lines) {
      if (!line.unlocked || line.stationIds.length < 2) continue;
      for (let i = 0; i < line.segments.length; i += 1) {
        const seg = line.segments[i];
        const d = pointToPolylineDistance(worldPt, seg.points);
        if (d < bestD) {
          bestD = d;
          best = {
            lineId: line.id,
            segIndex: i,
            fromId: seg.fromId,
            toId: seg.toId,
          };
        }
      }
    }
    return best;
  }

  function findSweptStation(fromPt, toPt, excludeId, isTouch = false) {
    const hitRadius = isTouch ? 30 : 22;
    let best = null;
    let bestD = hitRadius;
    for (const st of game.stations) {
      if (st.id === excludeId) continue;
      const d = pointToPolylineDistance(st, [fromPt, toPt]);
      if (d <= bestD) {
        bestD = d;
        best = st;
      }
    }
    return best;
  }

  dom.canvas.addEventListener('pointerdown', (e) => {
    if (game.phase !== 'playing' || !dom.menuOverlay.hidden) return;
    if (e.button !== 0 || uiState.drag || uiState.pan) return;
    audio.unlock();

    const isTouch = e.pointerType === 'touch';
    uiState.keyboardStationId = null;
    dom.stationInfo.hidden = true;
    const wp = getCanvasWorldPos(e.clientX, e.clientY);
    const st = findStationAt(wp, isTouch);

    if (st) {
      if (aiEnabled) {
        aiEnabled = false;
        syncAiUi();
        showToast('已切回手动调度，可随时拖拽或点击调整线路', { variant: 'info', duration: 2200 });
      }
      dom.canvas.setPointerCapture(e.pointerId);
      uiState.drag = {
        pointerId: e.pointerId,
        mode: 'connect',
        fromStationId: st.id,
        startScreenX: e.clientX,
        startScreenY: e.clientY,
        lastWorldPoint: wp,
        worldPoint: wp,
        moved: false,
        snapStation: null,
        isTouch,
      };
      uiState.preview = null;
    } else {
      const segHit = findSegmentAtPoint(wp, isTouch);
      if (segHit) {
        if (aiEnabled) {
          aiEnabled = false;
          syncAiUi();
          showToast('已切回手动调度，可随时拖拽或点击调整线路', { variant: 'info', duration: 2200 });
        }
        game.selectLine(segHit.lineId);
        syncHud();
        dom.canvas.setPointerCapture(e.pointerId);
        uiState.selectedStationId = null;
        uiState.drag = {
          pointerId: e.pointerId,
          mode: 'insert',
          lineId: segHit.lineId,
          segIndex: segHit.segIndex,
          fromStationId: segHit.fromId,
          toStationId: segHit.toId,
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          lastWorldPoint: wp,
          worldPoint: wp,
          moved: false,
          snapStation: null,
          isTouch,
        };
        uiState.preview = { mode: 'insert', canAfford: true, tunnelDelta: 0 };
      } else {
        uiState.selectedStationId = null;
        uiState.preview = null;
        if (uiState.center) {
          uiState.pan = { id: e.pointerId, x: e.clientX, y: e.clientY, start: uiState.center };
          dom.canvas.setPointerCapture(e.pointerId);
        }
      }
    }
  });

  dom.canvas.addEventListener('pointermove', (e) => {
    if (game.phase !== 'playing') return;
    if (uiState.pan) {
      const pan = uiState.pan;
      if (pan.id === e.pointerId) {
        const { scale } = renderer.viewport;
        uiState.center = {
          x: Math.min(WORLD_WIDTH, Math.max(0, pan.start.x + (pan.x - e.clientX) / scale)),
          y: Math.min(WORLD_HEIGHT, Math.max(0, pan.start.y + (pan.y - e.clientY) / scale)),
        };
      }
      return;
    }
    if (uiState.keyboardStationId !== null && !uiState.drag) return;
    const isTouch = e.pointerType === 'touch';
    const wp = getCanvasWorldPos(e.clientX, e.clientY);
    const hovered = findStationAt(wp, isTouch);
    uiState.hoverStation = hovered;
    dom.canvas.style.cursor = hovered ? 'pointer' : 'crosshair';

    if (uiState.drag && uiState.drag.pointerId === e.pointerId) {
      const drag = uiState.drag;
      const moveDist = Math.hypot(
        e.clientX - drag.startScreenX,
        e.clientY - drag.startScreenY
      );
      if (moveDist > 10) {
        drag.moved = true;
        uiState.selectedStationId = null;
      }

      if (drag.mode === 'insert') {
        drag.lastWorldPoint = wp;
        drag.worldPoint = wp;
        const targetLine = game.getLine(drag.lineId);
        const canInsert = Boolean(hovered && targetLine && !targetLine.stationIds.includes(hovered.id));
        if (canInsert) {
          drag.snapStation = hovered;
          const nextIds = [...targetLine.stationIds];
          nextIds.splice(drag.segIndex + 1, 0, hovered.id);
          const built = game._buildSegmentsForSequence(nextIds, targetLine.isLoop);
          const tunnelDelta = Math.max(0, built.tunnelsUsed - targetLine.tunnelsUsed);
          uiState.preview = {
            mode: 'insert',
            tunnelDelta,
            canAfford: tunnelDelta <= game.availableTunnels,
          };
        } else {
          drag.snapStation = null;
          uiState.preview = { mode: 'insert', tunnelDelta: 0, canAfford: true };
        }
        return;
      }

      // 扫掠检测：快速拖过中间站点时顺势串接，避免跳站漏接
      if (drag.moved && drag.lastWorldPoint) {
        const swept = findSweptStation(drag.lastWorldPoint, wp, drag.fromStationId, isTouch);
        if (swept && swept.id !== hovered?.id) {
          const res = game.connectStations(game.activeLineId, drag.fromStationId, swept.id);
          if (res.ok && (res.action === 'create' || res.action === 'extend_tail' || res.action === 'extend_head')) {
            drag.fromStationId = swept.id;
            syncHud();
          }
        }
      }
      drag.lastWorldPoint = wp;
      drag.worldPoint = wp;
      if (hovered && hovered.id !== drag.fromStationId) {
        drag.snapStation = hovered;
        uiState.preview = game.previewConnection(game.activeLineId, drag.fromStationId, hovered.id);
      } else {
        drag.snapStation = null;
        uiState.preview = null;
      }
    } else if (uiState.selectedStationId && hovered && hovered.id !== uiState.selectedStationId) {
      uiState.preview = game.previewConnection(game.activeLineId, uiState.selectedStationId, hovered.id);
    } else {
      uiState.preview = null;
    }
  });

  function clearStationSelection() {
    uiState.keyboardStationId = null;
    uiState.pan = null;
    uiState.selectedStationId = null;
    uiState.preview = null;
    uiState.hoverStation = null;
    dom.stationInfo.hidden = true;
  }

  function selectStation(id) {
    if (aiEnabled) toggleAiMode(false);
    hideToast();
    game.clearHint();
    const from = uiState.selectedStationId;
    if (from === null || from === id) {
      uiState.selectedStationId = from === id ? null : id;
    } else {
      const res = game.connectStations(game.activeLineId, from, id);
      uiState.selectedStationId = res.ok && ['create', 'extend_head', 'extend_tail'].includes(res.action) ? id : null;
      if (!res.ok && res.reason !== 'no_tunnels') {
        showToast(res.reason === 'already_connected' ? '两站已经连通，换条线路试试。' : '从线路的一端接出，或选择一条空闲线路。');
      }
    }
    if (uiState.keyboardStationId !== null || uiState.selectedStationId !== null) describeStation(id);
    else dom.stationInfo.hidden = true;
    syncHud();
  }

  function describeStation(id) {
    const st = game.getStation(id);
    if (!st) {
      dom.stationInfo.hidden = true;
      return;
    }
    const destinations = new Map();
    for (const passenger of st.passengers) {
      const symbol = SHAPE_MAP[passenger.targetShape].symbol;
      destinations.set(symbol, (destinations.get(symbol) || 0) + 1);
    }
    const arrivals = Array.from(destinations, ([type, count]) => type + count).join(' ');
    const seconds = st.passengers.length > st.capacity ? ' · 剩 ' + Math.ceil(OVERCROWD_LIMIT - st.overcrowdTimer) + ' 秒' : '';
    const tip = uiState.keyboardStationId !== null
      ? (uiState.selectedStationId === null ? '回车选起点' : '回车连线') : '点下一站';
    const text = SHAPE_MAP[st.shape].name + ' ' + st.id + ' · ' + st.passengers.length + '/' + st.capacity
      + ' 人 ' + arrivals + (seconds || ' · ' + tip);
    if (dom.stationInfo.textContent !== text) dom.stationInfo.textContent = text;
    dom.stationInfo.hidden = false;
  }

  // Directional traversal follows the map. At a boundary, wrap to the far side.
  function focusStation(key) {
    if (!game.stations.length) return;
    const current = game.getStation(uiState.keyboardStationId);
    let next = game.stations[0];
    if (current) {
      const axis = key === 'ArrowUp' || key === 'ArrowDown' ? 'y' : 'x';
      const other = axis === 'x' ? 'y' : 'x';
      const dir = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1;
      const order = st => {
        const forward = dir * (st[axis] - current[axis]);
        const side = Math.abs(st[other] - current[other]);
        return (forward > 0 ? forward : 2400 + forward) + side * 1.8;
      };
      next = game.stations.filter(st => st.id !== current.id).sort((a,b) => order(a) - order(b))[0] || current;
    }
    if (aiEnabled) toggleAiMode(false);
    hideToast();
    uiState.keyboardStationId = next.id;
    uiState.hoverStation = next;
    if (uiState.center) uiState.center = { x: next.x, y: next.y };
    describeStation(next.id);
  }

  function finishPointer(e) {
    if (uiState.pan?.id === e.pointerId) uiState.pan = null;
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

    if (drag.mode === 'insert') {
      if (drag.moved && targetSt) {
        const targetLine = game.getLine(drag.lineId);
        if (targetLine && !targetLine.stationIds.includes(targetSt.id)) {
          const res = game.insertStationOnLine(drag.lineId, drag.segIndex, targetSt.id);
          if (res.ok) {
            audio.playConnect(false);
            showToast(`已将 #${targetSt.id} 插入 ${LINE_PALETTE[drag.lineId].shortName}`, {
              variant: 'success',
              duration: 2200,
            });
            syncHud();
          }
        }
      }
      uiState.drag = null;
      uiState.preview = null;
      return;
    }

    if (drag.moved) {
      if (targetSt && targetSt.id !== drag.fromStationId) {
        const res = game.connectStations(game.activeLineId, drag.fromStationId, targetSt.id);
        if (!res.ok && res.reason === 'already_connected') {
          showToast('这两座站点已在当前线路上；可切换其他颜色线路建立换乘', { duration: 2600 });
        }
      }
    } else {
      selectStation(drag.fromStationId);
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

  dom.zoom.addEventListener('click', () => {
    if (uiState.center) {
      uiState.center = null;
      hideToast();
    } else {
      const focus = game.getStation(uiState.keyboardStationId ?? uiState.selectedStationId)
        || game.stations.slice().sort((a,b) => b.overcrowdTimer - a.overcrowdTimer || b.passengers.length - a.passengers.length)[0];
      uiState.center = { x: focus.x, y: focus.y };
      showToast('拖动空白处平移，点「全图」回到全景。', { duration: 2200 });
    }
    dom.zoom.textContent = uiState.center ? '全图' : '放大';
    dom.zoom.setAttribute('aria-pressed', String(Boolean(uiState.center)));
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
    if (aiEnabled) toggleAiMode(false);
    clearStationSelection();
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
    if (aiEnabled) toggleAiMode(false);
    clearStationSelection();
    const res = game.applyConnectionHint();
    if (res.ok) {
      hideToast();
      showToast(`已采纳建议：${res.hint.reason}`, { variant: 'success', duration: 2600 });
    }
  }

  function syncAiCoach(msg) {
    if (!dom.aiCoach) return;
    const show = Boolean(aiEnabled && dom.menuOverlay.hidden && (game.phase === 'playing' || game.phase === 'draft'));
    if (dom.aiCoach.hidden === show) dom.aiCoach.hidden = !show;
    if (show && msg && dom.aiCoachText) dom.aiCoachText.textContent = msg;
  }

  function syncAiUi() {
    if (dom.aiBtn) dom.aiBtn.setAttribute('aria-pressed', String(aiEnabled));
    if (dom.aiLabel) dom.aiLabel.textContent = aiEnabled ? 'AI中' : 'AI';
    syncAiCoach(aiEnabled ? 'AI 示范调度中：观察线路如何接驳不同形状站点' : '');
  }

  function toggleAiMode(forceState) {
    audio.unlock();
    if (game.phase !== 'playing' && game.phase !== 'draft') return;
    const next = typeof forceState === 'boolean' ? forceState : !aiEnabled;
    if (next === aiEnabled && typeof forceState === 'boolean') return;
    aiEnabled = next;
    clearStationSelection();
    if (game.phase === 'draft') {
      if (aiEnabled) game.usedAi = true;
      syncAiUi();
      renderWeeklyDraft(game.weeklyDraft);
      return;
    }
    if (aiEnabled) {
      aiCooldown = 0.15;
      if (dom.menuOverlay.hidden && (game.phase === 'playing' || game.phase === 'draft')) {
        game.usedAi = true;
        if (game.phase === 'playing' && game.paused) game.setPaused(false);
      }
      showToast('AI 托管调度已开启（本局不覆盖人类纪录）', { variant: 'info', duration: 2800 });
    } else {
      showToast('已切回手动调度，可随时拖拽或点击调整线路', { variant: 'info', duration: 2200 });
    }
    syncAiUi();
    syncHud();
  }

  if (dom.aiBtn) dom.aiBtn.addEventListener('click', () => toggleAiMode());
  if (dom.takeoverBtn) dom.takeoverBtn.addEventListener('click', () => toggleAiMode(false));

  dom.draftTakeover.addEventListener('click', () => toggleAiMode(false));
  dom.hintBtn.addEventListener('click', triggerHint);
  dom.applyHintBtn.addEventListener('click', applyHintNow);
  dom.toastCloseBtn.addEventListener('click', () => {
    game.clearHint();
    hideToast();
    syncHud();
  });

  dom.rulesBtn.addEventListener('click', () => {
    audio.unlock();
    openDialog(dom.rulesDialog);
  });
  dom.menuRulesBtn?.addEventListener('click', () => {
    audio.unlock();
    openDialog(dom.rulesDialog);
  });
  dom.muteBtn?.addEventListener('click', syncMenuMute);
  dom.menuMuteBtn?.addEventListener('click', () => {
    dom.muteBtn?.click();
  });
  function disarmClear() {
    clearTimeout(clearTimeoutId);
    armedLine = null;
    dom.clear.textContent = '清空线路';
    dom.clear.classList.remove('is-armed');
  }

  dom.undo.addEventListener('click', () => {
    if (aiEnabled) toggleAiMode(false);
    disarmClear();
    clearStationSelection();
    game.removeLastStation(game.activeLineId);
    syncHud();
  });

  dom.clear.addEventListener('click', () => {
    if (aiEnabled) toggleAiMode(false);
    const id = game.activeLineId;
    if (armedLine !== id) {
      disarmClear();
      armedLine = id;
      dom.clear.textContent = '确认清空';
      dom.clear.classList.add('is-armed');
      showToast('再点一次，清空 ' + game.getLine(id).shortName + ' 并收回列车与桥梁。', { duration: 3000 });
      clearTimeoutId = setTimeout(disarmClear, 3000);
      return;
    }
    disarmClear();
    clearStationSelection();
    game.clearLine(id);
    hideToast();
    syncHud();
  });

  function showMenu() {
    audio.unlock();
    disarmClear();
    clearStationSelection();
    hideToast();
    if (game.phase === 'playing') {
      pausedBeforeMenu = game.paused;
      game.setPaused(true);
      syncHud();
    }
    renderMenuCards();
    dom.app.inert = true;
    dom.menuOverlay.hidden = false;
    dom.menuOverlay.scrollTop = 0;
    const target = dom.resumeBtn.hidden ? dom.mapGrid.querySelector('[aria-checked="true"]') : dom.resumeBtn;
    target?.focus({ preventScroll: true });
  }

  dom.menuBtn.addEventListener('click', showMenu);

  function launchRun(kind) {
    startNewRun({ mapId: selectedMapId, mode: kind === 'daily' ? 'daily' : 'classic', demo: kind === 'demo' });
    if (kind === 'demo' || kind === 'starter') {
      if (!game.buildStarterLine()) {
        game.setPaused(true);
        showToast('桥梁不足，已暂停。请手动连接两站后继续。');
      } else if (kind === 'demo') {
        syncAiCoach('AI 练习 · 已通车，点站可接管。');
      } else {
        showToast('三站已通车 · 点线路端点，再点新站延长。', { duration: 4300 });
      }
      syncHud();
    }
  }

  function requestRun(kind) {
    if (hasActiveRun && game.phase === 'playing' && (game.totalConnectionsEver || game.day >= 2)) {
      pendingRun = kind;
      dom.restart.returnValue = '';
      openDialog(dom.restart);
    } else {
      launchRun(kind);
    }
  }

  dom.restart.addEventListener('close', () => {
    const kind = pendingRun;
    pendingRun = null;
    if (dom.restart.returnValue === 'restart' && kind) launchRun(kind);
  });
  document.getElementById('om-starter-btn').addEventListener('click', () => requestRun('starter'));
  dom.demoBtn.addEventListener('click', () => requestRun('demo'));
  dom.startBtn.addEventListener('click', () => requestRun('manual'));
  dom.dailyBtn.addEventListener('click', () => requestRun('daily'));
  dom.resumeBtn.addEventListener('click', () => {
    dom.menuOverlay.hidden = true;
    dom.app.inert = false;
    selectedMapId = game.map.id;
    if (game.phase === 'playing') {
      game.setPaused(pausedBeforeMenu);
      syncHud();
    }
    dom.canvas.focus({ preventScroll: true });
  });

  const retry = () => startNewRun({ mapId: game.map.id, mode: game.mode });
  dom.retryBtn.addEventListener('click', retry);
  dom.replay.addEventListener('click', retry);
  dom.report.addEventListener('click', () => {
    if (lastReport) openSummaryDialog(lastReport.stats, lastReport.isNewBest);
  });
  dom.summaryDailyBtn.addEventListener('click', () => startNewRun({
    mapId: game.map.id, mode: game.mode === 'daily' ? 'classic' : 'daily',
  }));
  dom.summaryMenuBtn.addEventListener('click', () => {
    closeDialog(dom.summaryDialog);
    showMenu();
  });

  dom.resTrainsBtn.addEventListener('click', () => {
    audio.unlock();
    const reason = getTrainsUnavailableReason();
    if (reason) {
      showToast(reason, { duration: 2400 });
      return;
    }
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
    const reason = getCarriagesUnavailableReason();
    if (reason) {
      showToast(reason, { duration: 2400 });
      return;
    }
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
    if (e.metaKey || e.ctrlKey || e.altKey || isImeEvent(e) || dom.restart.open) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    // 每周三选一期间支持 1 / 2 / 3 快捷键与 I 切换 AI
    if (game.phase === 'draft' && game.weeklyDraft) {
      if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        toggleAiMode();
        return;
      }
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
      disarmClear();
      clearStationSelection();
      game.clearHint();
      hideToast();
      if (!dom.menuOverlay.hidden && hasActiveRun && game.phase === 'playing') {
        dom.menuOverlay.hidden = false;
        dom.resumeBtn.click();
      }
      return;
    }

    if (!dom.menuOverlay.hidden) return;

    if (game.phase === 'playing' && e.target === dom.canvas && e.key.startsWith('Arrow')) {
      e.preventDefault();
      focusStation(e.key);
      return;
    }
    if (game.phase === 'playing' && e.target === dom.canvas && e.key === 'Enter') {
      e.preventDefault();
      if (e.repeat) return;
      if (uiState.keyboardStationId === null) focusStation('ArrowRight');
      selectStation(uiState.keyboardStationId);
      return;
    }
    if (e.code === 'Space' && tag !== 'BUTTON' && game.phase === 'playing') {
      e.preventDefault();
      audio.unlock();
      game.togglePause();
      syncHud();
    } else if (e.key >= '1' && e.key <= '6') {
      const idx = Number(e.key) - 1;
      if (game.selectLine(idx)) {
        clearStationSelection();
        syncHud();
      }
    } else if (e.key === 'h' || e.key === 'H') {
      e.preventDefault();
      if (e.shiftKey) {
        applyHintNow();
      } else {
        triggerHint();
      }
    } else if (e.key === 'i' || e.key === 'I') {
      e.preventDefault();
      toggleAiMode();
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      const now = performance.now();
      if (game.phase === 'playing' && (game.totalConnectionsEver > 0 || game.day >= 2) && now > restartArmedUntil) {
        restartArmedUntil = now + 3000;
        showToast('再按一次 R 确认重新开始当前星图', { variant: 'info', duration: 3000 });
        return;
      }
      restartArmedUntil = 0;
      startNewRun({ mapId: game.map.id, mode: game.mode });
    } else if (e.key === 'm' || e.key === 'M') {
      dom.muteBtn.click();
    } else if (e.key === '?' || e.key === '/') {
      e.preventDefault();
      dom.rulesBtn.click();
    }
  });

  // 初始界面：检查 ?mode=daily 直达每日挑战，否则展示精致地图选择界面并在背后预热星图画布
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
    syncAiUi();
    syncHud();
    dom.menuOverlay.hidden = false;
    dom.menuOverlay.focus({ preventScroll: true });
  }

  let hudAccumulator = 0;

  function resizeMap() {
    const rect = dom.stageWrap.getBoundingClientRect();
    renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1);
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(resizeMap).observe(dom.stageWrap);

  createCanvasGame({
    canvas: dom.canvas,
    resizeTarget: dom.stageWrap,
    manageCanvasSize: false,
    onResize: resizeMap,
    isActive: () => dom.menuOverlay.hidden && !dom.rulesDialog.open && game.phase === 'playing' && !game.paused,
    onInputReset: () => {
      uiState.drag = uiState.preview = uiState.pan = null;
    },
    onVisibilityPause: () => {
      if (game.phase !== 'playing' || !dom.menuOverlay.hidden) return;
      game.setPaused(true);
      syncHud();
    },
    onFrame: (dt, now) => {
      if (!dom.menuOverlay.hidden || dom.rulesDialog.open) return;
      if (!dom.summaryDialog.open) {
        if (aiEnabled && (game.phase === 'draft' || (game.phase === 'playing' && !game.paused))) {
          aiCooldown -= dt;
          if (aiCooldown <= 0) {
            const action = game.stepAiDispatch();
            aiCooldown = action.ok ? (action.kind === 'upgrade' ? 0.55 : 0.6) : 0.5;
            if (action.ok) {
              const coachMap = {
                upgrade: 'AI 示范：每周达标，自动挑选最优扩容方案',
                connect_isolated: 'AI 示范：把孤立新站接入轨网，防止乘客积压',
                bridge_unreachable: 'AI 示范：为候车乘客打通对应形状站点线路',
                attach_carriage: 'AI 示范：给繁忙线路加挂车厢提升运力',
                deploy_train: 'AI 示范：增派待命列车加快发车频率',
                close_loop: 'AI 示范：闭合环线让列车双向高效巡航',
                relief_overcrowd: 'AI 示范：增开分流线缓解站点拥挤预警',
              };
              syncAiCoach(coachMap[action.kind] || 'AI 示范：自动调度轨网与列车（点站接管）');
              syncHud();
            }
          }
        }
        game.tick(dt);
      }

      if (!dom.draftOverlay.hidden) return;
      const snap = game.getSnapshot();
      renderer.render(snap, uiState, now / 1000);

      hudAccumulator += dt;
      if (hudAccumulator >= 0.12) {
        hudAccumulator = 0;
        syncHud(snap);
      }
    },
  });
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBrowserApp, { once: true });
  } else {
    initBrowserApp();
  }
}
