import { gameStorage, getDailyStampDateKey, readJson, recordDailyStamp, writeJson } from '../../../shared/game-storage.js';
import { bindMuteToggle, createCanvasGame } from '../../../shared/game-shell.js';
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
  const dom = bindIds('om-', `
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

  const uiState = {
    selectedStationId: null,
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
        renderMenuCards();
        openSummaryDialog({ ...evt.stats, usedAi: isAiRun }, isNewBest);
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

  function syncHud() {
    const snap = game.getSnapshot();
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
      chip.style.setProperty('--line-color', line.color);
      if (line.id === snap.activeLineId) chip.classList.add('is-selected');
      if (!line.unlocked) chip.classList.add('is-locked');

      const selBtn = el('button', 'om-line-select-btn');
      selBtn.type = 'button';
      selBtn.setAttribute('aria-disabled', String(!line.unlocked));
      selBtn.title = line.unlocked ? `切换至${line.name}` : `${line.name}尚未解锁：每周日达标三选一时可解锁新线路`;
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
        if (!line.unlocked) {
          showToast(`${line.name}尚未解锁：每周日达标三选一时可解锁新线路`, { duration: 2400 });
          return;
        }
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

    // 今日挑战按钮文案
    const dailyMap = getMapById(getDailyMapId());
    dom.dailyBtnLabel.textContent = `每日 · ${dailyMap.name}`;

    // 三城市地图卡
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
      const desc = el('p', 'om-map-desc', map.description);

      const best = career.bestByMap[map.id];
      const foot = el('div', 'om-map-foot');
      foot.append(
        el('span', '', `初始隧道 ${map.startingTunnels}`),
        el('span', 'om-num', best ? `最佳 ${best.passengers} 人 / ${best.days} 天` : '尚未纪录')
      );

      card.append(preview, head, desc, foot);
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
    if (hadFocusInGrid && selectedCard) selectedCard.focus();
    dom.resumeBtn.hidden = !(hasActiveRun && game.phase === 'playing');
  }

  function renderWeeklyDraft(evt) {
    const isTouchOrNarrow = Boolean(
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
      || window.innerWidth <= 900
    );
    dom.draftTitle.textContent = `第 ${evt.completedWeek} 周达标 · 选择扩容方案`;
    dom.draftSub.textContent = isTouchOrNarrow
      ? `本周安全运送 ${evt.weeklyDelivered} 人次 · 轻点卡片立即生效`
      : `本周安全运送 ${evt.weeklyDelivered} 人次 · 点击卡片或按键盘 1 / 2 / 3 立即生效`;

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
    if (stats.usedAi) {
      dom.summaryBestBadge.textContent = 'AI 托管（未覆盖纪录）';
      dom.summaryBestBadge.hidden = false;
    } else {
      dom.summaryBestBadge.textContent = '✦ 新纪录';
      dom.summaryBestBadge.hidden = !isNewBest;
    }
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
    if (e.button !== 0 || uiState.drag) return;
    audio.unlock();

    const isTouch = e.pointerType === 'touch';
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
      }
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

  function syncAiCoach(msg) {
    if (!dom.aiCoach) return;
    const show = Boolean(aiEnabled && dom.menuOverlay.hidden && (game.phase === 'playing' || game.phase === 'draft'));
    dom.aiCoach.hidden = !show;
    if (show && msg && dom.aiCoachText) dom.aiCoachText.textContent = msg;
  }

  function syncAiUi() {
    if (dom.aiBtn) dom.aiBtn.setAttribute('aria-pressed', String(aiEnabled));
    if (dom.aiLabel) dom.aiLabel.textContent = aiEnabled ? 'AI中' : 'AI';
    syncAiCoach(aiEnabled ? 'AI 示范调度中：观察线路如何接驳不同形状站点' : '');
  }

  function toggleAiMode(forceState) {
    audio.unlock();
    const next = typeof forceState === 'boolean' ? forceState : !aiEnabled;
    if (next === aiEnabled && typeof forceState === 'boolean') return;
    aiEnabled = next;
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
  dom.rulesDialog.addEventListener('close', () => {
    dom.rulesBtn?.blur();
    dom.menuRulesBtn?.blur();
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
  if (dom.demoBtn) {
    dom.demoBtn.addEventListener('click', () => {
      startNewRun({ mapId: selectedMapId, demo: true });
      game.buildStarterLine();
      syncAiCoach('AI 示范：已开通首条三站线，随时点站拖拽接管');
      syncHud();
    });
  }
  dom.startBtn.addEventListener('click', () => startNewRun({ mapId: selectedMapId, mode: 'classic' }));
  dom.dailyBtn.addEventListener('click', () => startNewRun({ mode: 'daily' }));
  dom.resumeBtn.addEventListener('click', () => {
    dom.menuOverlay.hidden = true;
    dom.menuBtn?.blur();
    if (game.phase === 'playing') {
      game.setPaused(false);
      syncHud();
    }
  });

  dom.retryBtn.addEventListener('click', () => startNewRun({ mapId: game.map.id, mode: game.mode }));
  dom.summaryDailyBtn.addEventListener('click', () => startNewRun({ mode: 'daily' }));
  dom.summaryMenuBtn.addEventListener('click', () => {
    closeDialog(dom.summaryDialog);
    renderMenuCards();
    dom.menuOverlay.hidden = false;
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
    if (e.metaKey || e.ctrlKey || e.altKey || isImeEvent(e)) return;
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
    } else if (e.key === 'i' || e.key === 'I') {
      e.preventDefault();
      toggleAiMode();
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      const now = performance.now();
      if (game.phase === 'playing' && (game.totalConnectionsEver > 0 || game.day >= 2) && now > restartArmedUntil) {
        restartArmedUntil = now + 3000;
        showToast('再按一次 R 确认重新开始当前城市', { variant: 'info', duration: 3000 });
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
    syncAiUi();
    syncHud();
    dom.menuOverlay.hidden = false;
  }

  let hudAccumulator = 0;

  createCanvasGame({
    canvas: dom.canvas,
    resizeTarget: dom.stageWrap,
    manageCanvasSize: false,
    onResize: () => {
      const rect = dom.stageWrap.getBoundingClientRect();
      renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1);
    },
    isActive: () => dom.menuOverlay.hidden && !dom.rulesDialog.open && game.phase === 'playing' && !game.paused,
    onInputReset: () => {
      uiState.drag = uiState.preview = null;
    },
    onVisibilityPause: () => {
      if (game.phase !== 'playing' || !dom.menuOverlay.hidden) return;
      game.setPaused(true);
      syncHud();
    },
    onFrame: (dt, now) => {
      if (dom.menuOverlay.hidden && !dom.rulesDialog.open) {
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
        syncAiCoach();
        game.tick(dt);
      }

      const snap = game.getSnapshot();
      renderer.render(snap, uiState, now / 1000);

      hudAccumulator += dt;
      if (hudAccumulator >= 0.12) {
        hudAccumulator = 0;
        syncHud();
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
