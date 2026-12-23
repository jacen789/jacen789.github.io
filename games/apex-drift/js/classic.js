/**
 * SUNSET CIRCUIT · Slim 2.5D Racing Controller powered by shared/game-shell.js & shared/app-kit.js.
 */

import {
  bindRadioGroup, createOverlayController, createStateMachine, downloadBlob,
  el, isImeEvent, openDialog, shareContent, svgEl, watchReducedMotion,
} from '../../../shared/app-kit.js';
import { celebrate } from '../../../shared/celebrate.js';
import { bindMuteToggle, bindTouchPads, createCanvasGame } from '../../../shared/game-shell.js';
import { readJson, recordDailyStamp, writeJson } from '../../../shared/game-storage.js';
import { JuiceBox } from '../../../shared/juice.js';
import { DriftAudio } from './audio.js';
import {
  CIRCUITS, ITEM_TYPES, MEDAL_NAMES, STORAGE_KEY, applyRaceResult, buildTrackGeometry,
  computeAiDriverInput, createDailyCircuit, sunlight,
  createRaceSession, decodeGhostChallenge, encodeGhostChallenge, formatRaceTime,
  normalizeRecords, stepRace, summarizeRace,
} from './engine.js';
import { DriftRenderer } from './render.js';

function coursePreview(circuit) {
  const { bounds, samples } = buildTrackGeometry(circuit);
  const w = bounds.maxX - bounds.minX;
  const h = bounds.maxY - bounds.minY;
  const d = 'M' + samples.map(({ x, y }) => `${Math.round(x)} ${Math.round(y)}`).join('L') + 'Z';
  return svgEl('svg', {
    viewBox: `${bounds.minX - 360} ${bounds.minY - 360} ${w + 720} ${h + 720}`, 'aria-hidden': 'true',
  }, svgEl('path', { d }), svgEl('circle', { cx: samples[0].x, cy: samples[0].y, r: 325 }));
}

function boot() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('drift-canvas');
  const overlays = createOverlayController({
    lobby: $('lobby-overlay'),
    pause: $('pause-overlay'),
    result: $('result-overlay'),
  });

  const audio = new DriftAudio();
  const juice = new JuiceBox({ maxParticles: 110 });
  const renderer = new DriftRenderer(canvas, juice);
  let reducedMotion = false;
  watchReducedMotion((enabled) => {
    reducedMotion = enabled;
    renderer.setReducedMotion(enabled);
  });

  let records = normalizeRecords(readJson(STORAGE_KEY));
  let cameraMode = records.cameraMode || 'chase25d';
  renderer.setCameraMode(cameraMode);

  let selectedCircuitId = new URLSearchParams(window.location.search).get('mode') === 'daily' ? 'daily' : CIRCUITS[0].id;
  let activeChallenge = null;
  let lastSummary = null;
  let cachedShareUrl = '';
  let pausedPhase = 'racing';
  let aiEnabled = false;

  let session = null;
  let pendingChallenge = null;
  let loadingGhost = false;

  const announce = (msg) => {
    const live = $('status-live');
    if (live) live.textContent = msg;
  };

  let lastCoachMsg = '';
  const syncAiCoach = (msg) => {
    const bar = $('ai-coach-bar');
    const txt = $('ai-coach-text');
    const show = Boolean(aiEnabled && flow.is('active') && !session?.isDemo);
    if (bar) bar.hidden = !show;
    if (show && msg && msg !== lastCoachMsg && txt) {
      lastCoachMsg = msg;
      txt.textContent = msg;
    }
  };

  const syncAiBtn = () => {
    const btn = $('btn-ai');
    if (!btn) return;
    btn.hidden = aiEnabled;
    btn.textContent = 'AI';
    $('pause-ai').textContent = aiEnabled ? '手动接管' : 'AI 示范';
    $('pause-ai').setAttribute('aria-pressed', String(aiEnabled));
    btn.setAttribute('aria-pressed', String(aiEnabled));
    btn.setAttribute('aria-label', `${aiEnabled ? '接管并关闭' : '开启'} AI 领航托管（快捷键 I）`);
    syncAiCoach(aiEnabled ? '入弯按住漂移蓄力' : '');
  };

  const toggleAiMode = (forceState) => {
    const next = typeof forceState === 'boolean' ? forceState : !aiEnabled;
    if (next === aiEnabled && typeof forceState === 'boolean') return;
    aiEnabled = next;
    if (aiEnabled && session && !session.isDemo) session.usedAi = true;
    lastCoachMsg = '';
    clearInputs();
    syncAiBtn();
    announce(aiEnabled ? '已开启 AI 领航托管（不覆盖个人纪录）' : '已切换为手动驾驶');
  };

  const syncCameraBtn = () => {
    const btn = $('btn-camera');
    if (!btn) return;
    const is25d = cameraMode === 'chase25d';
    btn.textContent = is25d ? '追尾' : '俯视';
    $('pause-camera').textContent = is25d ? '切到俯视' : '切到追尾';
    btn.setAttribute('aria-pressed', String(is25d));
    btn.setAttribute('aria-label', `${btn.textContent}视角，按 C 切换`);
  };

  const toggleCameraMode = () => {
    cameraMode = cameraMode === 'chase25d' ? 'overhead' : 'chase25d';
    renderer.setCameraMode(cameraMode);
    if (session) renderer.resetCamera(session.car);
    records = normalizeRecords({ ...records, cameraMode });
    writeJson(STORAGE_KEY, records);
    syncCameraBtn();
    announce(cameraMode === 'chase25d' ? '已切换至 2.5D 追尾视角' : '已切换至经典俯视视角');
  };

  const input = { left: false, right: false, brake: false, drift: false, nitro: false, useItem: false, throttle: true };
  const clearInputs = () => {
    input.left = false;
    input.right = false;
    input.brake = false;
    input.drift = false;
    input.nitro = false;
    input.useItem = false;
    document.querySelectorAll('.drive-pad.is-active').forEach((p) => p.classList.remove('is-active'));
  };

  const flow = createStateMachine('lobby', {
    lobby: ['active'],
    active: ['paused', 'finished', 'lobby'],
    paused: ['active', 'lobby'],
    finished: ['active', 'lobby'],
  }, (next) => {
    if (next === 'lobby') overlays.open('lobby');
    else if (next === 'paused') overlays.open('pause');
    else if (next === 'finished') overlays.open('result');
    else overlays.closeAll();

    const hud = $('race-hud');
    hud.hidden = next !== 'active';
    $('drift-stage').dataset.state = next;
    if (next !== 'active') shell.stop();
    else shell.start();
    const pauseBtn = $('btn-pause');
    if (pauseBtn) pauseBtn.hidden = next !== 'active';
    const touch = $('touch-controls');
    if (touch) {
      touch.hidden = next !== 'active';
      touch.inert = next !== 'active';
    }
    syncAiCoach();
    if (next !== 'active') audio.silenceContinuous();
  });

  function syncChallengeBanner() {
    const banner = $('challenge-banner');
    if (!banner) return;
    if (!activeChallenge) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    $('challenge-text').textContent = `好友幽灵 · 两圈 ${formatRaceTime(activeChallenge.totalSec)} · 最快圈 ${formatRaceTime(activeChallenge.bestLapSec)}`;
  }

  function clearHash() {
    if (location.hash.includes('ghost=')) history.replaceState(null, '', location.pathname + location.search);
  }

  function selectCircuit(circuitId, { keepChallenge = false } = {}) {
    selectedCircuitId = circuitId;
    if (!keepChallenge && activeChallenge && activeChallenge.circuitId !== circuitId) {
      activeChallenge = null;
      clearHash();
    }
    renderLobby();
  }

  function renderLobby() {
    records = normalizeRecords(records);
    syncChallengeBanner();
    const grid = $('circuit-grid');
    const restoreFocus = grid.contains(document.activeElement);
    $('career-strip').textContent = records.races || records.bestScore
      ? `最高 ${records.bestScore.toLocaleString()} 分　·　金牌 ${records.goldMedals} 枚　·　漂移 ${records.bestDrift.toLocaleString()} 分`
      : '五车竞速　 /　 两圈计时';
    const dailyCard = createDailyCircuit(activeChallenge?.circuitId === 'daily' ? activeChallenge.dailyDate : undefined);
    const choices = [...CIRCUITS, dailyCard];
    const current = choices.find((c) => c.id === selectedCircuitId);
    $('track-intro').textContent = current.subtitle;
    grid.replaceChildren(...choices.map((c) => {
      const bestTime = c.dailyDate && c.dailyDate !== records.dailyDate ? 0 : records.bestTimes?.[c.id];
      const bestLabel = activeChallenge?.circuitId === c.id
        ? '好友幽灵'
        : (bestTime ? `最佳 ${formatRaceTime(bestTime)}` : c.difficulty);
      const selected = c.id === selectedCircuitId;
      return el('button', {
        type: 'button',
        class: 'circuit-card',
        role: 'radio',
        'data-circuit': c.id,
        'aria-checked': String(selected),
        tabindex: selected ? '0' : '-1',
        onClick: () => selectCircuit(c.id),
      },
      coursePreview(c),
      el('span', { class: 'circuit-title', text: c.name }),
      el('span', { class: 'circuit-meta', text: `金牌 ≤ ${c.goldSec} 秒` }),
      el('span', { class: 'circuit-best', text: bestLabel }));
    }));
    if (restoreFocus) grid.querySelector('[aria-checked="true"]')?.focus();
    $('btn-start').textContent = activeChallenge ? '迎战幽灵' : '开始比赛';
  }

  bindRadioGroup($('circuit-grid'), (card) => {
    if (card?.dataset?.circuit) selectCircuit(card.dataset.circuit);
  }, '.circuit-card');

  const setText = (id, text) => {
    const node = $(id);
    if (node.textContent !== text) node.textContent = text;
  };
  let lastItem = '';
  function syncHud() {
    setText('hud-rank', `${session.playerRank || 1} / ${session.totalRacers || 5}`);
    setText('hud-lap', `${session.lap} / ${session.totalLaps}`);
    setText('hud-time', formatRaceTime(session.raceTimeSec));
    const sunset = sunlight(session.circuit, session.raceTimeSec);
    setText('sun-due', sunset.label);
    $('sun-due').parentElement.classList.toggle('after-dark', !sunset.day);
    setText('hud-speed', `${Math.round(session.car.speed * 0.66)} km/h`);
    const fill = `${Math.round(session.car.nitro)}%`;
    if ($('hud-nitro-fill').style.width !== fill) $('hud-nitro-fill').style.width = fill;
    setText('hud-drift', session.driftScore.toLocaleString());
    $('pad-nitro').classList.toggle('is-ready', session.car.nitro >= 25);
    const item = session.car.rouletteSec > 0 ? 'roll-' + session.car.rouletteDisplay : session.car.heldItem || 'empty';
    if (lastItem === item) return;
    lastItem = item;
    const slot = $('hud-item-slot');
    const iconEl = $('hud-item-icon');
    const nameEl = $('hud-item-name');
    const padItem = $('pad-item');
    const isRoulette = session.car.rouletteSec > 0 && session.car.rouletteDisplay;
    const itemDef = isRoulette
      ? ITEM_TYPES[session.car.rouletteDisplay]
      : (session.car.heldItem ? ITEM_TYPES[session.car.heldItem] : null);
    const isArmed = Boolean(itemDef && !isRoulette);
    if (slot) {
      slot.classList.toggle('is-roulette', Boolean(isRoulette));
      slot.classList.toggle('is-armed', isArmed);
      slot.disabled = !isArmed;
    }
    if (iconEl) iconEl.textContent = itemDef ? itemDef.icon : '?';
    if (nameEl) nameEl.textContent = itemDef ? itemDef.hint : '道具';
    if (padItem) {
      padItem.classList.toggle('is-ready', isArmed);
      const description = isArmed ? `释放${itemDef.name} · ${itemDef.hint}` : '尚未取得道具';
      slot.setAttribute('aria-label', description);
      padItem.setAttribute('aria-label', description);
      padItem.setAttribute('aria-disabled', String(!isArmed));
      padItem.textContent = isArmed ? itemDef.name : '道具';
    }
  }

  function startRace(circuitId = selectedCircuitId, { demo = false } = {}) {
    if (loadingGhost || $('race-guide').open) return;
    audio.unlock();
    clearInputs();
    records = normalizeRecords(records);
    selectedCircuitId = circuitId;
    aiEnabled = Boolean(demo);
    lastCoachMsg = '';
    const challenge = activeChallenge && activeChallenge.circuitId === circuitId ? activeChallenge : null;
    const dateKey = challenge?.circuitId === 'daily' && challenge.dailyDate ? challenge.dailyDate : undefined;
    session = createRaceSession(circuitId, {
      ghostFrames: records.ghosts?.[circuitId],
      challenge,
      dateKey,
    });
    if (aiEnabled) session.usedAi = true;
    $('ghost-url').parentElement.hidden = true;
    lastSummary = null;
    cachedShareUrl = '';
    shell.resetClock();
    renderer.clearEffects();
    renderer.resetCamera(session.car);
    juice.clear();
    audio.playCountdown(3);
    flow.reset('active');
    syncAiBtn();
    syncHud();
    canvas.focus({ preventScroll: true });
    announce(aiEnabled ? `正在播放 ${session.circuit.name} AI 示范` : `开始挑战 ${session.circuit.name}`);
    shell.syncAwake();
  }

  function pauseRace() {
    if (!flow.is('active')) return;
    clearInputs();
    audio.silenceContinuous();
    pausedPhase = session.phase === 'countdown' ? 'countdown' : 'racing';
    session.phase = 'paused';
    $('pause-circuit').textContent = `${session.circuit.name} · 第 ${session.lap} / ${session.totalLaps} 圈`;
    $('pause-time').textContent = formatRaceTime(session.raceTimeSec);
    $('pause-goal').textContent = `${sunlight(session.circuit, session.raceTimeSec).label}　·　金牌 ${session.circuit.goldSec} 秒内${session.usedAi ? '　·　练习局' : ''}`;
    syncMute();
    flow.transition('paused');
    $('btn-resume')?.focus();
    announce('比赛已暂停');
    shell.syncAwake();
  }

  function resumeRace() {
    if (!flow.is('paused')) return;
    audio.unlock();
    clearInputs();
    session.phase = pausedPhase;
    shell.resetClock();
    flow.transition('active');
    syncAiBtn();
    announce('继续比赛');
    shell.syncAwake();
  }

  function openLobby() {
    clearInputs();
    audio.silenceContinuous();
    session = null;
    renderer.clearEffects();
    aiEnabled = false;
    if (pendingChallenge) {
      activeChallenge = pendingChallenge;
      selectedCircuitId = activeChallenge.circuitId;
      pendingChallenge = null;
    }
    renderLobby();
    flow.reset('lobby');
    $('btn-start').focus();
    shell.syncAwake();
  }

  async function buildChallengeShareUrl(summary) {
    if (cachedShareUrl) return cachedShareUrl;
    const token = await encodeGhostChallenge(summary);
    if (!token || lastSummary !== summary) return '';
    const base = new URL('./', window.location.href);
    base.hash = `ghost=${token}`;
    cachedShareUrl = base.href;
    return cachedShareUrl;
  }

  function finishRace() {
    clearInputs();
    audio.silenceContinuous();
    const summary = summarizeRace(session);
    lastSummary = summary;
    cachedShareUrl = '';
    let isNewTrackBest = false;
    const updated = applyRaceResult(records, summary);
    if (!updated.practice) {
      records = updated.records;
      isNewTrackBest = updated.isNewTrackBest;
      writeJson(STORAGE_KEY, records);
      if (summary.dailyDate) {
        recordDailyStamp('apex-drift', {
          dateKey: summary.dailyDate,
          score: summary.score,
          label: `${formatRaceTime(summary.totalSec)} · ${MEDAL_NAMES[summary.medal]}`,
        });
      }
    }

    audio.playLap(true);
    const beatRival = !summary.usedAi && summary.challengeDeltaSec !== null && summary.challengeDeltaSec < 0;
    const isPodium = summary.rank <= 3;
    if ((isPodium && (summary.medal === 'GOLD' || isNewTrackBest)) || beatRival) {
      celebrate(summary.medal === 'GOLD' || beatRival ? 'gold' : 'win');
    }

    const rankTag = `第 ${summary.rank} / ${summary.totalRacers} 名`;
    const practice = summary.usedAi ? 'AI 练习' : (updated.practice ? '往期挑战' : '');
    const gap = summary.totalSec - session.circuit.goldSec;
    const day = summary.medal === 'GOLD';
    const ending = day ? '日落前冲线' : '完成两圈';
    const finish = day ? `余晖尚在，提前 ${Math.abs(gap).toFixed(2)} 秒冲线` : `距金牌还差 ${gap.toFixed(2)} 秒`;
    $('res-circuit').textContent = `${session.circuit.name} · ${rankTag}`;
    let headline = `${ending}${isNewTrackBest ? ' · 新纪录' : ''}`;
    if (!summary.usedAi && summary.challengeDeltaSec !== null) {
      const delta = summary.challengeDeltaSec;
      headline = delta === 0 ? '与幽灵同时冲线' : `${delta < 0 ? '领先' : '落后'}幽灵 ${Math.abs(delta).toFixed(2)} 秒`;
    }
    $('res-headline').textContent = headline;
    $('result-story').textContent = `${finish}。${practice ? practice + '，未计入生涯。' : ''}`;
    $('res-medal').textContent = MEDAL_NAMES[summary.medal];
    $('res-medal').dataset.medal = summary.medal;
    $('btn-share-score').hidden = !!summary.usedAi;
    $('res-time').textContent = formatRaceTime(summary.totalSec);
    $('res-best-lap').textContent = formatRaceTime(summary.bestLapSec);
    $('res-score').textContent = summary.score.toLocaleString();
    $('res-laps').replaceChildren(...summary.lapTimes.map((t, i) => el('span', { text: `${i + 1} 圈 ${formatRaceTime(t)}` })),
      el('span', { text: `漂移 ${summary.driftScore.toLocaleString()}` }));
    const retryBtn = $('btn-retry');
    if (retryBtn) retryBtn.textContent = summary.usedAi ? '亲自发车' : (activeChallenge ? '再战幽灵' : '挑战幽灵车');
    flow.transition('finished');
    retryBtn?.focus();
    announce(`完赛冲线，${rankTag}，用时 ${formatRaceTime(summary.totalSec)}，评级 ${MEDAL_NAMES[summary.medal]}`);
    shell.syncAwake();
  }

  async function loadChallengeFromHash() {
    const hash = location.hash;
    const match = hash.match(/ghost=([A-Za-z0-9._-]+)/);
    pendingChallenge = null;
    if (!match) {
      if (activeChallenge && flow.is('lobby')) {
        activeChallenge = null;
        renderLobby();
      }
      return;
    }
    loadingGhost = flow.is('lobby');
    $('btn-start').disabled = $('btn-demo').disabled = loadingGhost;
    const decoded = await decodeGhostChallenge(match[1]).catch(() => null);
    loadingGhost = false;
    $('btn-start').disabled = $('btn-demo').disabled = false;
    if (hash !== location.hash) return;
    if (!decoded) {
      clearHash();
      if (flow.is('lobby')) {
        activeChallenge = null;
        renderLobby();
        $('challenge-text').textContent = '链接无效，可选择本地赛道。';
        $('btn-clear-challenge').textContent = '知道了';
        $('challenge-banner').hidden = false;
      }
      announce('幽灵挑战链接无效');
      return;
    }
    $('btn-clear-challenge').textContent = '退出挑战';
    if (!flow.is('lobby')) {
      pendingChallenge = decoded;
      announce('已收到幽灵挑战，返回选道时载入');
      return;
    }
    activeChallenge = decoded;
    selectCircuit(decoded.circuitId, { keepChallenge: true });
    announce(`已载入好友幽灵挑战：${formatRaceTime(decoded.totalSec)}`);
  }

  const KEY_MAP = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    ArrowDown: 'brake', KeyS: 'brake', Space: 'drift',
    ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyN: 'nitro',
    ArrowUp: 'useItem', KeyW: 'useItem', KeyE: 'useItem', KeyF: 'useItem',
  };
  const updateMute = bindMuteToggle($('btn-mute'), audio);
  const syncMute = () => {
    const muted = updateMute();
    $('pause-mute').textContent = muted ? '开启音效' : '关闭音效';
  };
  $('pause-mute').addEventListener('click', () => {
    audio.toggleMute();
    syncMute();
  });
  $('pause-camera').addEventListener('click', toggleCameraMode);
  $('pause-ai').addEventListener('click', () => {
    toggleAiMode();
    resumeRace();
  });
  window.addEventListener('keydown', (e) => {
    if ($('race-guide').open || isImeEvent(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyM' && !e.repeat) {
      audio.setMuted(!audio.muted);
      syncMute();
      return;
    }
    if (e.code === 'KeyC' && session && !e.repeat) {
      toggleCameraMode();
      return;
    }
    if (e.code === 'KeyI' && !e.repeat && flow.is('active')) {
      toggleAiMode();
      return;
    }
    if (e.code === 'Space' && e.target?.matches?.('button:focus-visible, a:focus-visible')) return;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code) && flow.is('active')) {
      e.preventDefault();
    }
    if (e.code === 'Escape' && !e.repeat) {
      if (flow.is('active')) pauseRace();
      else if (flow.is('paused')) resumeRace();
      return;
    }
    if (e.code === 'Enter' && !e.repeat) {
      const tag = document.activeElement?.tagName;
      if (flow.is('lobby') && tag !== 'A' && tag !== 'BUTTON') {
        e.preventDefault();
        startRace(selectedCircuitId);
        return;
      }
      if (flow.is('paused') && tag !== 'BUTTON') {
        e.preventDefault();
        resumeRace();
        return;
      }
      if (flow.is('finished') && tag !== 'BUTTON') {
        e.preventDefault();
        startRace(selectedCircuitId);
        return;
      }
    }
    if (e.code === 'KeyR' && !e.repeat && !flow.is('lobby')) {
      startRace(selectedCircuitId);
      return;
    }
    if (KEY_MAP[e.code] && flow.is('active')) {
      if (aiEnabled) toggleAiMode(false);
      input[KEY_MAP[e.code]] = true;
    }
  });
  window.addEventListener('keyup', (e) => {
    if (KEY_MAP[e.code]) input[KEY_MAP[e.code]] = false;
  });
  window.addEventListener('hashchange', () => {
    loadChallengeFromHash();
  });

  bindTouchPads(document.querySelectorAll('.drive-pad'), (pad, down) => {
    if (down && pad.getAttribute('aria-disabled') === 'true') return;
    if (down) {
      audio.unlock();
      if (aiEnabled && flow.is('active')) toggleAiMode(false);
    }
    if (pad.dataset.action === 'useItem' && !down) return;
    input[pad.dataset.action] = down;
  });

  $('hud-item-slot')?.addEventListener('click', () => {
    if (!flow.is('active') || session.phase !== 'racing') return;
    audio.unlock();
    if (aiEnabled) toggleAiMode(false);
    input.useItem = true;
  });
  $('btn-ai')?.addEventListener('click', () => toggleAiMode());
  $('btn-demo')?.addEventListener('click', () => startRace(selectedCircuitId, { demo: true }));
  $('btn-takeover')?.addEventListener('click', () => toggleAiMode(false));
  $('btn-camera')?.addEventListener('click', toggleCameraMode);
  $('btn-clear-challenge')?.addEventListener('click', () => {
    activeChallenge = null;
    clearHash();
    renderLobby();
    announce('已切换回本地个人幽灵模式');
  });
  $('item-list').replaceChildren(...Object.values(ITEM_TYPES).flatMap((item) => [
    el('dt', { text: item.name }), el('dd', { text: item.hint }),
  ]));
  $('btn-guide').addEventListener('click', () => {
    openDialog($('race-guide'));
    $('race-guide').scrollTop = 0;
  });
  $('btn-start').addEventListener('click', () => startRace(selectedCircuitId));
  $('btn-resume').addEventListener('click', resumeRace);
  $('btn-pause').addEventListener('click', pauseRace);
  $('btn-pause-restart').addEventListener('click', () => startRace(selectedCircuitId));
  $('btn-pause-lobby').addEventListener('click', openLobby);
  $('btn-retry').addEventListener('click', () => startRace(selectedCircuitId));
  $('btn-restart').addEventListener('click', () => startRace(selectedCircuitId));
  $('btn-lobby').addEventListener('click', openLobby);
  $('btn-res-lobby').addEventListener('click', openLobby);

  $('btn-share-score')?.addEventListener('click', async () => {
    const btn = $('btn-share-score');
    const summary = lastSummary;
    if (!summary || summary.usedAi) return;
    const url = await buildChallengeShareUrl(summary).catch(() => '');
    if (!flow.is('finished') || lastSummary !== summary) return;
    if (!url) {
      btn.textContent = '生成失败，重试';
      return;
    }
    const rankTxt = `第 ${summary.rank} 名`;
    const text = `《环道竞速》${session.circuit.name} · ${rankTxt} · ${$('res-medal').textContent} · 2 圈 ${$('res-time').textContent}（最快单圈 ${$('res-best-lap').textContent}），点链接同场挑战我的幽灵车！`;
    const res = await shareContent({ title: '环道竞速 · 幽灵车挑战', text, url });
    if (!flow.is('finished') || lastSummary !== summary) return;
    if (res === 'unsupported') {
      const fallback = $('ghost-url');
      fallback.parentElement.hidden = false;
      fallback.value = url;
      fallback.select();
    }
    if (res === 'copied' || res === 'shared') {
      btn.textContent = res === 'shared' ? '已分享挑战' : '已复制链接';
      setTimeout(() => { btn.textContent = '分享幽灵挑战'; }, 1800);
    }
  });

  $('btn-export-poster')?.addEventListener('click', async () => {
    if (!lastSummary) return;
    const btn = $('btn-export-poster');
    const summary = lastSummary;
    const blob = await renderer.exportPosterBlob(summary, session.geometry).catch(() => null);
    if (summary !== lastSummary || !flow.is('finished')) return;
    if (!blob) {
      btn.textContent = '导出失败，重试';
      return;
    }
    const slug = `${lastSummary.circuitId}-${Math.round(lastSummary.totalSec * 100)}`;
    downloadBlob(blob, `apex-drift-poster-${slug}.png`);
    btn.textContent = '已导出海报';
    setTimeout(() => { btn.textContent = '胎痕海报'; }, 1800);
  });

  const shell = createCanvasGame({
    canvas,
    autoStart: false,
    onResize: ({ width, height, dpr }) => {
      renderer.resize(width, height, dpr);
      if (session && !flow.is('active')) renderer.render(session, 0);
    },
    isActive: () => flow.is('active') && (session.phase === 'racing' || session.phase === 'countdown'),
    onVisibilityPause: () => {
      audio.silenceContinuous();
      pauseRace();
    },
    onInputReset: clearInputs,
    onFrame: (rawDt) => {
      const dt = juice.step(rawDt);
      if (flow.is('active') && (session.phase === 'countdown' || session.phase === 'racing')) {
        const prev = session.phase;
        let stepInput = input;
        if (aiEnabled && session.phase === 'racing') {
          session.usedAi = true;
          stepInput = computeAiDriverInput(session);
          if (session.car.heldItem && session.car.rouletteSec <= 0) stepInput.useItem = true;
        }
        stepRace(session, dt, stepInput);
        input.useItem = false;
        for (const ev of session.events) {
          if (ev.type === 'countdown') audio.playCountdown(ev.value);
          else if (ev.type === 'go') audio.playCountdown(0);
          else if (ev.type === 'nitro') {
            audio.playNitro();
            if (!reducedMotion) juice.shake(0.26, 6.5);
            juice.ring(session.car.x, session.car.y, { color: '#fef08a', maxRadius: 56, life: 0.3 });
            if (aiEnabled) syncAiCoach('直道引爆氮气冲刺！');
          } else if (ev.type === 'boostPad') {
            audio.playBoostPad();
            if (!reducedMotion) juice.shake(0.18, 4.5);
            juice.ring(session.car.x, session.car.y, { color: '#5cc8ff', maxRadius: 64, life: 0.28 });
            renderer.addCallout('加速带冲刺', '#5cc8ff');
            if (aiEnabled) syncAiCoach('踩上路面加速带爆发提速！');
          } else if (ev.type === 'itemPickup') {
            audio.playItemPickup();
            const def = ITEM_TYPES[ev.itemId];
            if (def) {
              renderer.addCallout(`${def.name} · ${def.hint}`, def.color);
              announce(`获得${def.name}，${def.hint}`);
              if (aiEnabled) syncAiCoach(`获得 ${def.name}，择机释放！`);
            }
          } else if (ev.type === 'itemUse') {
            const def = ITEM_TYPES[ev.itemId];
            if (ev.isPlayer) {
              audio.playItemUse(ev.itemId);
              if (def) {
                juice.ring(session.car.x, session.car.y, { color: def.color, maxRadius: 66, life: 0.34 });
                renderer.addCallout(`${def.name} · ${def.hint}`, def.color);
                if (aiEnabled) syncAiCoach(`释放 ${def.name}！`);
              }
            }
          } else if (ev.type === 'shieldBlock') {
            audio.playHit(true);
            if (ev.isPlayer) {
              juice.ring(session.car.x, session.car.y, { color: '#38bdf8', maxRadius: 70, life: 0.35 });
              renderer.addCallout('玄盾格挡', '#7dd3fc');
            }
          } else if (ev.type === 'playerHit') {
            audio.playHit(false);
            if (!reducedMotion) juice.shake(0.32, 8.5);
            juice.burst(session.car.x, session.car.y, { count: 14, color: '#fb7185', speed: 165, life: 0.36 });
            renderer.addCallout('受击减速!', '#fb7185');
          } else if (ev.type === 'hit') {
            audio.playHit(false);
            if (ev.ownerId === 'player') {
              renderer.addCallout(`命中 ${ev.targetName}!`, '#f472b6');
            }
          } else if (ev.type === 'slingshot') {
            audio.playSlingshot(ev.tier, ev.chain);
            juice.burst(session.car.x, session.car.y, { count: 14, color: '#fef08a', speed: 165, life: 0.32 });
            const chainTag = ev.chain >= 2 ? ` ×${ev.chain}` : '';
            renderer.addCallout(`出弯弹射 +${ev.points}${chainTag}!`, '#fef08a');
            if (aiEnabled) syncAiCoach(`松开漂移触发出弯弹射${chainTag}！`);
          } else if (ev.type === 'apex') {
            audio.playApexClip(ev.combo);
            juice.ring(ev.x, ev.y, { color: '#f5b942', maxRadius: 68, life: 0.36 });
            juice.burst(ev.x, ev.y, { count: 12, color: '#fde68a', speed: 150, life: 0.3 });
            const streakTag = ev.combo >= 2 ? ` ×${ev.combo}` : '';
            renderer.addCallout(`贴内弯 +25% 氮气${streakTag}!`, '#fde68a');
            if (aiEnabled) syncAiCoach('贴内弯路肩触发 +25% 氮气！');
          } else if (ev.type === 'wall') {
            audio.playWall();
            if (!reducedMotion) juice.shake(0.22, 6);
            juice.burst(session.car.x, session.car.y, { count: 8, color: '#fb7185', speed: 130, life: 0.28 });
          } else if (ev.type === 'lap') {
            audio.playLap(false);
            renderer.addCallout(`进入最后一圈 · ${formatRaceTime(ev.lapSec)}`, '#7dd3fc');
          }
        }
        if (aiEnabled && session.phase === 'racing') {
          if (session.car.nitroActiveSec > 0) {
            syncAiCoach('直道用氮气冲刺');
          } else if (session.car.drifting) {
            syncAiCoach('入弯按住漂移，出弯松手弹射');
          } else if (session.car.speed > 100 && !session.events.some((ev) => ev.type === 'slingshot' || ev.type === 'apex')) {
            syncAiCoach('靠近内弯，准备起漂');
          }
        }

        const racingNow = session.phase === 'racing';
        audio.updateTelemetry(session.car, racingNow);
        if (racingNow && session.car.drifting && session.car.speed > 135) {
          if (!reducedMotion) {
            const rearX = session.car.x - Math.cos(session.car.heading) * 16;
            const rearY = session.car.y - Math.sin(session.car.heading) * 16;
            if (Math.random() < 0.55) {
              renderer.spawnSmoke(rearX, rearY, session.car.vx, session.car.vy, session.car.driftTier);
            }
            if (Math.random() < 0.38) {
              juice.burst(rearX, rearY, {
                count: 2,
                color: session.car.driftTier >= 3 ? '#fef08a' : '#5cc8ff',
                speed: 75,
                life: 0.22,
                size: 2.5,
              });
            }
          }
        }
        syncHud();
        if (prev === 'racing' && session.phase === 'finished') finishRace();
      } else {
        audio.silenceContinuous();
      }
      renderer.render(session, rawDt);
    },
  });

  syncAiBtn();
  syncCameraBtn();
  renderLobby();
  overlays.open('lobby');
  loadChallengeFromHash();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
