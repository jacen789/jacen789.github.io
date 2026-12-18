/**
 * 《星脉巨蛇 · NEON SLITHER》Node 安全浏览器控制器
 * - 桌面端鼠标指针引导 / WASD 方向键 + 按住左键或空格超频冲刺
 * - 移动端画布任意处浮动虚拟转盘 + 独立右手超频冲刺键（支持双指同操与双击按住冲刺）
 * - P 暂停、R 零等待瞬开重来、M 静音、1/2/3 切换机甲蛇体
 * - localStorage 持久化 neon_slither_v1，纯 DOM API 安全构建，完整 closedby 降级回退
 */

import {
  MIN_BOOST_MASS,
  NeonSlitherGame,
  PLAYER_SKINS,
  PLAYER_SKIN_MAP,
} from './engine.js';
import { NeonSlitherRenderer } from './render.js';
import { NeonSlitherAudio } from './audio.js';

export const STORAGE_KEY = 'neon_slither_v1';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function createDefaultStats() {
  return {
    bestLength: 0,
    bestKills: 0,
    bestRank: 0,
    gamesPlayed: 0,
  };
}

export function loadStats(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const fallback = createDefaultStats();
  if (!storage || typeof storage.getItem !== 'function') return fallback;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      bestLength: Number.isFinite(parsed.bestLength) ? Math.max(0, Math.floor(parsed.bestLength)) : 0,
      bestKills: Number.isFinite(parsed.bestKills) ? Math.max(0, Math.floor(parsed.bestKills)) : 0,
      bestRank: Number.isFinite(parsed.bestRank) ? Math.max(0, Math.floor(parsed.bestRank)) : 0,
      gamesPlayed: Number.isFinite(parsed.gamesPlayed) ? Math.max(0, Math.floor(parsed.gamesPlayed)) : 0,
    };
  } catch {
    return fallback;
  }
}

export function saveStats(stats, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        bestLength: Math.max(0, Math.floor(stats.bestLength || 0)),
        bestKills: Math.max(0, Math.floor(stats.bestKills || 0)),
        bestRank: Math.max(0, Math.floor(stats.bestRank || 0)),
        gamesPlayed: Math.max(0, Math.floor(stats.gamesPlayed || 0)),
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function recordMatchResult(currentStats, summary) {
  const base = currentStats || createDefaultStats();
  const peakLen = Math.max(0, Math.floor(summary?.peakLength ?? summary?.finalLength ?? 0));
  const kills = Math.max(0, Math.floor(summary?.kills ?? 0));
  const rank = Math.max(0, Math.floor(summary?.bestRank ?? 0));

  const betterLength = peakLen > base.bestLength;
  const betterKills = kills > base.bestKills;
  const betterRank = rank > 0 && (base.bestRank === 0 || rank < base.bestRank);

  const next = {
    bestLength: betterLength ? peakLen : base.bestLength,
    bestKills: betterKills ? kills : base.bestKills,
    bestRank: betterRank ? rank : base.bestRank,
    gamesPlayed: (base.gamesPlayed || 0) + 1,
  };

  return {
    stats: next,
    isNewBest: betterLength || betterKills || (betterRank && rank <= 3),
  };
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = String(text);
  return el;
}

function createSkinPreviewSvg(skin) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 28');
  svg.setAttribute('class', 'ns-skin-svg');
  svg.setAttribute('aria-hidden', 'true');

  // 蛇身能量导轨底光
  const rail = document.createElementNS(SVG_NS, 'path');
  rail.setAttribute('d', 'M7 18 Q18 9 30 15 T52 14');
  rail.setAttribute('fill', 'none');
  rail.setAttribute('stroke', skin.core);
  rail.setAttribute('stroke-width', '8');
  rail.setAttribute('stroke-linecap', 'round');
  rail.setAttribute('opacity', '0.3');
  svg.appendChild(rail);

  // 金属鳞甲关节体
  const body = document.createElementNS(SVG_NS, 'path');
  body.setAttribute('d', 'M7 18 Q18 9 30 15 T52 14');
  body.setAttribute('fill', 'none');
  body.setAttribute('stroke', skin.primary);
  body.setAttribute('stroke-width', '6');
  body.setAttribute('stroke-linecap', 'round');
  svg.appendChild(body);

  // 关节缝隙纹理
  const joints = document.createElementNS(SVG_NS, 'path');
  joints.setAttribute('d', 'M7 18 Q18 9 30 15 T50 14');
  joints.setAttribute('fill', 'none');
  joints.setAttribute('stroke', '#0b0f17');
  joints.setAttribute('stroke-width', '6.2');
  joints.setAttribute('stroke-dasharray', '1.4 5');
  joints.setAttribute('opacity', '0.68');
  svg.appendChild(joints);

  // 装甲蛇头
  const head = document.createElementNS(SVG_NS, 'polygon');
  head.setAttribute('points', '46,8 59,14 46,20 49,14');
  head.setAttribute('fill', skin.secondary);
  head.setAttribute('stroke', '#070b12');
  head.setAttribute('stroke-width', '1');
  svg.appendChild(head);

  const eye = document.createElementNS(SVG_NS, 'circle');
  eye.setAttribute('cx', '53');
  eye.setAttribute('cy', '12.5');
  eye.setAttribute('r', '1.4');
  eye.setAttribute('fill', skin.eye);
  svg.appendChild(eye);

  return svg;
}

function openDialogSafe(dialog) {
  if (!dialog) return;
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}

function closeDialogSafe(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === 'function') {
    if (dialog.open) dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

function installDialogClosedByFallback() {
  if (typeof HTMLDialogElement === 'undefined') return;
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e, dialog)) {
          dialog.close();
        }
      });
    }
  }
}

function bootstrap() {
  const canvas = document.getElementById('ns-canvas');
  if (!canvas) return;

  installDialogClosedByFallback();

  const ui = {
    hud: document.getElementById('ns-hud'),
    lengthVal: document.getElementById('ns-length'),
    killsVal: document.getElementById('ns-kills'),
    rankVal: document.getElementById('ns-rank'),
    boostTag: document.getElementById('ns-boost-tag'),
    boostFill: document.getElementById('ns-boost-fill'),
    shieldPill: document.getElementById('ns-shield-pill'),
    rulesBtn: document.getElementById('ns-rules-btn'),
    muteBtn: document.getElementById('ns-mute-btn'),
    restartBtn: document.getElementById('ns-restart-btn'),
    pauseBtn: document.getElementById('ns-pause-btn'),
    lbCount: document.getElementById('ns-lb-count'),
    lbList: document.getElementById('ns-lb-list'),

    boostDock: document.getElementById('ns-boost-dock'),
    boostBtn: document.getElementById('ns-boost-btn'),

    titleOverlay: document.getElementById('ns-title-overlay'),
    titleRulesIcon: document.getElementById('ns-title-rules-icon'),
    titleMuteBtn: document.getElementById('ns-title-mute-btn'),
    titleRulesBtn: document.getElementById('ns-title-rules-btn'),
    skinGrid: document.getElementById('ns-skin-grid'),
    startBtn: document.getElementById('ns-start-btn'),
    titleRecords: document.getElementById('ns-title-records'),

    rulesDialog: document.getElementById('ns-rules-dialog'),
    rulesCloseX: document.getElementById('ns-rules-close-x'),
    rulesOkBtn: document.getElementById('ns-rules-ok-btn'),

    pauseDialog: document.getElementById('ns-pause-dialog'),
    pauseCloseX: document.getElementById('ns-pause-close-x'),
    pauseStats: document.getElementById('ns-pause-stats'),
    resumeBtn: document.getElementById('ns-resume-btn'),
    pauseRestartBtn: document.getElementById('ns-pause-restart-btn'),
    pauseTitleBtn: document.getElementById('ns-pause-title-btn'),

    summaryDialog: document.getElementById('ns-summary-dialog'),
    summaryCloseX: document.getElementById('ns-summary-close-x'),
    summaryEyebrow: document.getElementById('ns-summary-eyebrow'),
    summaryTitle: document.getElementById('ns-summary-title'),
    summaryCause: document.getElementById('ns-summary-cause'),
    summaryNewBest: document.getElementById('ns-summary-newbest'),
    summaryStats: document.getElementById('ns-summary-stats'),
    retryBtn: document.getElementById('ns-retry-btn'),
    summaryTitleBtn: document.getElementById('ns-summary-title-btn'),
  };

  const game = new NeonSlitherGame();
  const renderer = new NeonSlitherRenderer(canvas);
  const audio = new NeonSlitherAudio();

  let careerStats = loadStats();
  let selectedSkinId = PLAYER_SKINS[0].id;
  let pausedByRules = false;
  let hudSyncTimer = 0;

  // 多模态输入状态（鼠标指针 / 键盘 WASD / 触控浮动遥杆 / 独立冲刺键）
  const keysHeld = new Set();
  const pointer = {
    active: false,
    x: 0,
    y: 0,
    lastMouseX: 0,
    lastMouseY: 0,
    mouseBoost: false,
    keyBoost: false,
    btnBoost: false,
    btnPointerId: null,
    useKeyboardSteer: false,
  };
  const touchPad = {
    active: false,
    pointerId: null,
    originX: 0,
    originY: 0,
    knobX: 0,
    knobY: 0,
    radius: 52,
    lastTapAt: 0,
    doubleTapBoost: false,
  };

  function syncBoostState() {
    const wantBoost = pointer.mouseBoost || pointer.keyBoost || pointer.btnBoost || touchPad.doubleTapBoost;
    game.setPlayerBoost(wantBoost);
  }

  function clearInputs() {
    keysHeld.clear();
    pointer.mouseBoost = false;
    pointer.keyBoost = false;
    pointer.btnBoost = false;
    pointer.btnPointerId = null;
    touchPad.active = false;
    touchPad.pointerId = null;
    touchPad.doubleTapBoost = false;
    ui.boostBtn?.classList.remove('is-active');
    syncBoostState();
    audio.setBoosting(false);
  }

  function updateCanvasSize() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width || window.innerWidth));
    const h = Math.max(320, Math.round(rect.height || window.innerHeight));
    renderer.resize(w, h, window.devicePixelRatio || 1);
  }

  function renderSkinSelector() {
    if (!ui.skinGrid) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < PLAYER_SKINS.length; i++) {
      const skin = PLAYER_SKINS[i];
      const selected = skin.id === selectedSkinId;
      const btn = createEl('button', selected ? 'ns-skin-card is-selected' : 'ns-skin-card');
      btn.type = 'button';
      btn.dataset.skinId = skin.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');

      const head = createEl('div', 'ns-skin-card-head');
      head.appendChild(createSkinPreviewSvg(skin));
      const tag = createEl('span', 'ns-skin-tag', skin.tag);
      tag.style.background = skin.primary;
      head.appendChild(tag);

      btn.appendChild(head);
      btn.appendChild(createEl('strong', 'ns-skin-name', skin.name));
      btn.appendChild(createEl('span', 'ns-skin-bonus', skin.bonusText));
      btn.appendChild(createEl('span', 'ns-skin-desc', skin.desc));

      btn.addEventListener('click', () => {
        audio.unlock();
        audio.playUiClick();
        selectSkin(skin.id);
      });
      frag.appendChild(btn);
    }
    ui.skinGrid.replaceChildren(frag);
  }

  function selectSkin(skinId) {
    if (!PLAYER_SKIN_MAP[skinId]) return;
    selectedSkinId = skinId;
    if (!ui.skinGrid) return;
    for (const card of ui.skinGrid.querySelectorAll('.ns-skin-card')) {
      const isMatch = card.dataset.skinId === skinId;
      card.classList.toggle('is-selected', isMatch);
      card.setAttribute('aria-checked', isMatch ? 'true' : 'false');
    }
  }

  function renderCareerStrip() {
    if (!ui.titleRecords) return;
    const items = [
      { label: '历史最长', val: careerStats.bestLength > 0 ? String(careerStats.bestLength) : '--' },
      { label: '最高截杀', val: careerStats.bestKills > 0 ? String(careerStats.bestKills) : '--' },
      { label: '最佳排名', val: careerStats.bestRank > 0 ? `#${careerStats.bestRank}` : '--' },
      { label: '总对局数', val: String(careerStats.gamesPlayed) },
    ];
    const frag = document.createDocumentFragment();
    for (const item of items) {
      const cell = createEl('div', 'ns-record-cell');
      cell.appendChild(createEl('span', 'ns-record-label', item.label));
      cell.appendChild(createEl('strong', 'ns-record-val', item.val));
      frag.appendChild(cell);
    }
    ui.titleRecords.replaceChildren(frag);
  }

  function populateStatGrid(container, entries) {
    if (!container) return;
    const frag = document.createDocumentFragment();
    for (const item of entries) {
      const box = createEl('div', 'ns-stat-box');
      box.appendChild(createEl('span', 'ns-stat-box-label', item.label));
      const valCls = item.accent === 'gold'
        ? 'ns-stat-box-val ns-stat-box-val--gold'
        : item.accent === 'cyan'
          ? 'ns-stat-box-val ns-stat-box-val--cyan'
          : 'ns-stat-box-val';
      box.appendChild(createEl('strong', valCls, item.val));
      frag.appendChild(box);
    }
    container.replaceChildren(frag);
  }

  function syncMuteButtons() {
    const muted = audio.isMuted();
    for (const btn of [ui.muteBtn, ui.titleMuteBtn]) {
      if (!btn) continue;
      btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      btn.textContent = muted ? '✕' : '♪';
    }
  }

  function syncHud() {
    const player = game.getPlayer();
    if (!player) return;

    const len = Math.floor(player.mass);
    if (ui.lengthVal) ui.lengthVal.textContent = String(len);
    if (ui.killsVal) ui.killsVal.textContent = String(player.kills);
    if (ui.rankVal) {
      ui.rankVal.textContent = game.playerRank === 1 ? '👑 #1' : `#${game.playerRank}`;
    }

    // 冲刺能量储备条（高于 MIN_BOOST_MASS 即可超频冲刺）
    const reserve = Math.max(0, player.mass - MIN_BOOST_MASS);
    const pct = Math.min(100, Math.round((reserve / 70) * 100));
    const canBoost = player.mass > MIN_BOOST_MASS + 0.1;

    if (ui.boostFill) {
      ui.boostFill.style.width = `${canBoost ? Math.max(12, pct) : 4}%`;
      ui.boostFill.classList.toggle('is-boosting', player.boosting);
      ui.boostFill.classList.toggle('is-low', !canBoost);
    }
    if (ui.boostTag) {
      ui.boostTag.textContent = player.boosting
        ? '超频中'
        : canBoost
          ? '超频就绪'
          : '能量不足';
      ui.boostTag.classList.toggle('is-active', player.boosting);
      ui.boostTag.classList.toggle('is-low', !canBoost);
    }
    if (ui.boostBtn) {
      ui.boostBtn.classList.toggle('is-active', player.boosting);
      ui.boostBtn.classList.toggle('is-depleted', !canBoost);
    }

    // 击杀瞬时相位护盾指示条
    if (ui.shieldPill) {
      if (player.shieldTimer > 0) {
        ui.shieldPill.hidden = false;
        ui.shieldPill.textContent = `相位护盾 ${player.shieldTimer.toFixed(1)}s`;
      } else if (player.spawnShield > 0) {
        ui.shieldPill.hidden = false;
        ui.shieldPill.textContent = `入场保护 ${player.spawnShield.toFixed(1)}s`;
      } else {
        ui.shieldPill.hidden = true;
      }
    }

    // 实时 Top-5 榜单
    const top5 = game.getLeaderboard(5);
    if (ui.lbCount) {
      ui.lbCount.textContent = `${game.leaderboard.length} 机在场`;
    }
    if (ui.lbList) {
      const frag = document.createDocumentFragment();
      for (let i = 0; i < top5.length; i++) {
        const entry = top5[i];
        const rowClass = [
          'ns-lb-row',
          entry.rank === 1 ? 'is-leader' : '',
          entry.isPlayer ? 'is-player' : '',
        ].filter(Boolean).join(' ');
        const li = createEl('li', rowClass);

        const rankSpan = createEl('span', 'ns-lb-rank', entry.rank === 1 ? '👑' : `#${entry.rank}`);
        const dot = createEl('span', 'ns-lb-dot');
        dot.style.background = entry.primaryColor || '#38bdf8';
        const nameSpan = createEl('span', 'ns-lb-name', entry.name);
        const massSpan = createEl('span', 'ns-lb-mass', String(entry.mass));

        li.appendChild(rankSpan);
        li.appendChild(dot);
        li.appendChild(nameSpan);
        li.appendChild(massSpan);
        frag.appendChild(li);
      }
      ui.lbList.replaceChildren(frag);
    }
  }

  function showTitleScreen() {
    clearInputs();
    closeDialogSafe(ui.pauseDialog);
    closeDialogSafe(ui.summaryDialog);
    game.initAttract(Date.now());
    const leader = game.getLeader();
    renderer.resetCamera(leader ? leader.x : 0, leader ? leader.y : 0);
    if (ui.hud) ui.hud.hidden = true;
    if (ui.boostDock) ui.boostDock.hidden = true;
    if (ui.titleOverlay) ui.titleOverlay.hidden = false;
    renderCareerStrip();
  }

  function startMatch() {
    audio.unlock();
    clearInputs();
    closeDialogSafe(ui.rulesDialog);
    closeDialogSafe(ui.pauseDialog);
    closeDialogSafe(ui.summaryDialog);
    pausedByRules = false;

    game.start({
      skinId: selectedSkinId,
      playerName: '你',
      seed: Date.now(),
    });
    const player = game.getPlayer();
    renderer.resetCamera(player ? player.x : 0, player ? player.y : 0);

    if (ui.titleOverlay) ui.titleOverlay.hidden = true;
    if (ui.hud) ui.hud.hidden = false;
    if (ui.boostDock) ui.boostDock.hidden = false;
    syncHud();
  }

  function openRules() {
    audio.unlock();
    audio.playUiClick();
    if (game.state === 'playing') {
      game.pause();
      audio.setBoosting(false);
      pausedByRules = true;
    }
    openDialogSafe(ui.rulesDialog);
  }

  function openPauseMenu() {
    if (game.state !== 'playing') return;
    game.pause();
    clearInputs();
    const player = game.getPlayer();
    populateStatGrid(ui.pauseStats, [
      { label: '当前长度', val: String(player ? Math.floor(player.mass) : 0), accent: 'gold' },
      { label: '本局截杀', val: String(player ? player.kills : 0), accent: 'cyan' },
      { label: '当前排名', val: `#${game.playerRank}` },
      { label: '存活时长', val: formatDuration(game.elapsed) },
    ]);
    openDialogSafe(ui.pauseDialog);
  }

  function resumeFromPause() {
    if (game.state === 'paused') {
      game.resume();
    }
    closeDialogSafe(ui.pauseDialog);
  }

  function handleGameOver(summary) {
    clearInputs();
    audio.playDeath();

    const result = recordMatchResult(careerStats, summary);
    careerStats = result.stats;
    saveStats(careerStats);
    renderCareerStrip();

    const reachedTop = summary.bestRank === 1;
    if (ui.summaryEyebrow) {
      ui.summaryEyebrow.textContent = reachedTop ? 'CROWNED CHAMPION · 王冠加冕' : 'ARENA DEBRIEF';
    }
    if (ui.summaryTitle) {
      ui.summaryTitle.textContent = reachedTop ? '星脉霸主 · 荣耀战报' : '机甲解体 · 战局结算';
    }
    if (ui.summaryCause) {
      if (summary.deathReason === 'boundary') {
        ui.summaryCause.textContent = '解体原因：高速冲出外圈冰蓝星脉边界力场';
      } else if (summary.killedByName) {
        ui.summaryCause.textContent = `解体原因：撞入宿敌「${summary.killedByName}」装甲蛇身`;
      } else {
        ui.summaryCause.textContent = '解体原因：星脉竞技场激烈交锋解体';
      }
    }
    if (ui.summaryNewBest) {
      ui.summaryNewBest.hidden = !result.isNewBest;
    }

    populateStatGrid(ui.summaryStats, [
      { label: '峰值长度', val: String(summary.peakLength), accent: 'gold' },
      { label: '单局截杀', val: String(summary.kills), accent: 'cyan' },
      { label: '最佳排名', val: summary.bestRank === 1 ? '👑 #1' : `#${summary.bestRank}` },
      { label: '存活时长', val: formatDuration(summary.survivalSec) },
    ]);

    openDialogSafe(ui.summaryDialog);
  }

  function handleEngineEvents() {
    const events = game.drainEvents();
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'orb_eat') {
        audio.playOrbPickup({ combo: ev.combo, isDeathOrb: ev.isDeathOrb });
      } else if (ev.type === 'snake_kill') {
        if (ev.killerIsPlayer) {
          audio.playKill({ isPlayerKill: true, killStreak: ev.killStreak });
        } else if (ev.nearPlayer && !ev.victimIsPlayer) {
          audio.playKill({ isPlayerKill: false });
        }
      } else if (ev.type === 'rank_crown') {
        audio.playCrownClaim();
      } else if (ev.type === 'gameover') {
        handleGameOver(ev.summary);
      }
    }
  }

  function applySteeringFromInputs() {
    if (game.state !== 'playing') return;
    const player = game.getPlayer();
    if (!player || !player.alive) return;

    // 1. 触控浮动虚拟转盘优先
    if (touchPad.active) {
      const dx = touchPad.knobX - touchPad.originX;
      const dy = touchPad.knobY - touchPad.originY;
      if (Math.hypot(dx, dy) > 8) {
        game.setPlayerTargetAngle(Math.atan2(dy, dx));
      }
      return;
    }

    // 2. 键盘 WASD / 方向键转向
    let kx = 0;
    let ky = 0;
    if (keysHeld.has('KeyA') || keysHeld.has('ArrowLeft')) kx -= 1;
    if (keysHeld.has('KeyD') || keysHeld.has('ArrowRight')) kx += 1;
    if (keysHeld.has('KeyW') || keysHeld.has('ArrowUp')) ky -= 1;
    if (keysHeld.has('KeyS') || keysHeld.has('ArrowDown')) ky += 1;
    if (kx !== 0 || ky !== 0) {
      pointer.useKeyboardSteer = true;
      game.setPlayerTargetAngle(Math.atan2(ky, kx));
      return;
    }

    // 3. 桌面鼠标指针丝滑指向（相对于玩家蛇头在屏幕上的实时投影位置）
    if (pointer.active && !pointer.useKeyboardSteer) {
      const rect = canvas.getBoundingClientRect();
      const cam = renderer.getCamera();
      const headScreenX = rect.width * 0.5 + (player.x - cam.x) * cam.zoom;
      const headScreenY = rect.height * 0.5 + (player.y - cam.y) * cam.zoom;
      const dx = pointer.x - headScreenX;
      const dy = pointer.y - headScreenY;
      if (Math.hypot(dx, dy) > 10) {
        game.setPlayerTargetAngle(Math.atan2(dy, dx));
      }
    }
  }

  // ===== 指针与触控事件绑定 =====
  canvas.addEventListener('pointerdown', (e) => {
    audio.unlock();
    if (game.state !== 'playing') return;

    if (e.pointerType === 'mouse') {
      const rect = canvas.getBoundingClientRect();
      pointer.active = true;
      pointer.useKeyboardSteer = false;
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      if (e.button === 0) {
        pointer.mouseBoost = true;
        syncBoostState();
      }
      return;
    }

    // 触控端：唤出浮动虚拟转盘，双击按住可单拇指超频冲刺
    if (touchPad.pointerId === null) {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const now = performance.now();
      touchPad.doubleTapBoost = now - touchPad.lastTapAt < 280;
      touchPad.lastTapAt = now;
      touchPad.active = true;
      touchPad.pointerId = e.pointerId;
      touchPad.originX = x;
      touchPad.originY = y;
      touchPad.knobX = x;
      touchPad.knobY = y;
      if (typeof canvas.setPointerCapture === 'function') {
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          /* ignore capture failure */
        }
      }
      syncBoostState();
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (e.pointerType === 'mouse') {
      const moved = Math.hypot(x - pointer.lastMouseX, y - pointer.lastMouseY);
      pointer.lastMouseX = x;
      pointer.lastMouseY = y;
      pointer.x = x;
      pointer.y = y;
      pointer.active = true;
      if (moved > 8) {
        pointer.useKeyboardSteer = false;
      }
      return;
    }

    if (touchPad.active && e.pointerId === touchPad.pointerId) {
      const dx = x - touchPad.originX;
      const dy = y - touchPad.originY;
      const dist = Math.hypot(dx, dy);
      const maxR = touchPad.radius;
      if (dist > maxR && dist > 1e-4) {
        touchPad.knobX = touchPad.originX + (dx / dist) * maxR;
        touchPad.knobY = touchPad.originY + (dy / dist) * maxR;
      } else {
        touchPad.knobX = x;
        touchPad.knobY = y;
      }
    }
  });

  function endCanvasPointer(e) {
    if (e.pointerType === 'mouse') {
      if (e.button === 0) {
        pointer.mouseBoost = false;
        syncBoostState();
      }
      return;
    }
    if (touchPad.active && e.pointerId === touchPad.pointerId) {
      touchPad.active = false;
      touchPad.pointerId = null;
      touchPad.doubleTapBoost = false;
      syncBoostState();
    }
  }

  canvas.addEventListener('pointerup', endCanvasPointer);
  canvas.addEventListener('pointercancel', endCanvasPointer);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // 右手独立超频冲刺按键（支持双指同操）
  if (ui.boostBtn) {
    ui.boostBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      audio.unlock();
      if (game.state !== 'playing') return;
      pointer.btnBoost = true;
      pointer.btnPointerId = e.pointerId;
      if (typeof ui.boostBtn.setPointerCapture === 'function') {
        try {
          ui.boostBtn.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
      syncBoostState();
    });

    const releaseBoostBtn = (e) => {
      if (pointer.btnPointerId !== null && e.pointerId !== pointer.btnPointerId) return;
      pointer.btnBoost = false;
      pointer.btnPointerId = null;
      syncBoostState();
    };
    ui.boostBtn.addEventListener('pointerup', releaseBoostBtn);
    ui.boostBtn.addEventListener('pointercancel', releaseBoostBtn);
  }

  // ===== 键盘快捷键绑定 =====
  window.addEventListener('keydown', (e) => {
    const code = e.code;

    // 静音 M
    if (code === 'KeyM' && !e.repeat) {
      audio.toggleMuted();
      syncMuteButtons();
      return;
    }

    // 规则弹窗开启时仅交由浏览器原生 Esc 关闭
    if (ui.rulesDialog?.open) return;

    // 启动界面快捷键：1/2/3 选择机甲蛇体，Enter / Space 立即开战
    if (game.state === 'title') {
      if (code === 'Digit1') selectSkin(PLAYER_SKINS[0].id);
      else if (code === 'Digit2') selectSkin(PLAYER_SKINS[1].id);
      else if (code === 'Digit3') selectSkin(PLAYER_SKINS[2].id);
      else if ((code === 'Enter' || code === 'Space') && !e.repeat) {
        e.preventDefault();
        startMatch();
      }
      return;
    }

    // 零等待瞬开重来 R（对局中、暂停中、结算页均可一键瞬开）
    if (code === 'KeyR' && !e.repeat) {
      e.preventDefault();
      startMatch();
      return;
    }

    // 结算弹窗：Enter / Space 同样瞬开重来
    if (game.state === 'gameover') {
      if ((code === 'Enter' || code === 'Space') && !e.repeat) {
        e.preventDefault();
        startMatch();
      }
      return;
    }

    // 暂停 / 恢复：P 或 Esc（暂停时按 Space 也可快速恢复）
    if (code === 'KeyP' && !e.repeat) {
      e.preventDefault();
      if (game.state === 'playing') openPauseMenu();
      else if (game.state === 'paused') resumeFromPause();
      return;
    }
    if (code === 'Escape' && !e.repeat && game.state === 'playing') {
      e.preventDefault();
      openPauseMenu();
      return;
    }
    if (code === 'Space' && game.state === 'paused' && !e.repeat) {
      e.preventDefault();
      resumeFromPause();
      return;
    }

    // 游戏进行中方向键与超频冲刺
    if (game.state === 'playing') {
      if (
        code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
        code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight'
      ) {
        e.preventDefault();
        keysHeld.add(code);
        pointer.useKeyboardSteer = true;
      } else if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
        e.preventDefault();
        audio.unlock();
        pointer.keyBoost = true;
        syncBoostState();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    const code = e.code;
    keysHeld.delete(code);
    if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
      pointer.keyBoost = false;
      syncBoostState();
    }
  });

  window.addEventListener('blur', () => {
    clearInputs();
    if (game.state === 'playing') {
      openPauseMenu();
    }
  });

  window.addEventListener('resize', updateCanvasSize);

  // ===== 按钮与弹窗生命周期绑定 =====
  ui.startBtn?.addEventListener('click', () => startMatch());
  ui.rulesBtn?.addEventListener('click', () => openRules());
  ui.titleRulesBtn?.addEventListener('click', () => openRules());
  ui.titleRulesIcon?.addEventListener('click', () => openRules());
  ui.rulesCloseX?.addEventListener('click', () => closeDialogSafe(ui.rulesDialog));
  ui.rulesOkBtn?.addEventListener('click', () => closeDialogSafe(ui.rulesDialog));

  ui.rulesDialog?.addEventListener('close', () => {
    ui.rulesDialog.returnValue = '';
    if (pausedByRules && game.state === 'paused') {
      pausedByRules = false;
      game.resume();
    }
  });

  for (const btn of [ui.muteBtn, ui.titleMuteBtn]) {
    btn?.addEventListener('click', () => {
      audio.unlock();
      audio.toggleMuted();
      syncMuteButtons();
    });
  }

  ui.restartBtn?.addEventListener('click', () => startMatch());
  ui.pauseBtn?.addEventListener('click', () => {
    if (game.state === 'playing') openPauseMenu();
    else if (game.state === 'paused') resumeFromPause();
  });

  ui.pauseCloseX?.addEventListener('click', () => resumeFromPause());
  ui.resumeBtn?.addEventListener('click', () => resumeFromPause());
  ui.pauseRestartBtn?.addEventListener('click', () => startMatch());
  ui.pauseTitleBtn?.addEventListener('click', () => showTitleScreen());
  ui.pauseDialog?.addEventListener('close', () => {
    ui.pauseDialog.returnValue = '';
    if (game.state === 'paused' && !ui.rulesDialog?.open) {
      game.resume();
    }
  });

  ui.summaryCloseX?.addEventListener('click', () => showTitleScreen());
  ui.retryBtn?.addEventListener('click', () => startMatch());
  ui.summaryTitleBtn?.addEventListener('click', () => showTitleScreen());
  ui.summaryDialog?.addEventListener('close', () => {
    ui.summaryDialog.returnValue = '';
  });

  // ===== 主循环（固定物理步长 + 60fps 丝滑渲染） =====
  updateCanvasSize();
  renderSkinSelector();
  syncMuteButtons();
  showTitleScreen();

  let lastTs = performance.now();
  let accumulator = 0;
  const FIXED_DT = 1 / 60;

  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    if (game.state === 'playing' || game.state === 'title') {
      applySteeringFromInputs();
      accumulator += dt;
      let steps = 0;
      while (accumulator >= FIXED_DT && steps < 4) {
        game.step(FIXED_DT);
        accumulator -= FIXED_DT;
        steps++;
      }
      if (game.state === 'playing') {
        handleEngineEvents();
        const player = game.getPlayer();
        audio.setBoosting(Boolean(player && player.alive && player.boosting));
        hudSyncTimer += dt;
        if (hudSyncTimer >= 0.08) {
          hudSyncTimer = 0;
          syncHud();
        }
      } else {
        game.drainEvents();
        audio.setBoosting(false);
      }
    } else {
      accumulator = 0;
      audio.setBoosting(false);
    }

    renderer.render(game, dt, { touchPad });
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);

  // 注册作用域隔离的离线 Service Worker
  if (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
  ) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
}
