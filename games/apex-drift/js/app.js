/**
 * APEX DRIFT · Slim 2.5D Racing Controller powered by shared/game-shell.js & shared/app-kit.js.
 */

import {
  bindRadioGroup, createOverlayController, createStateMachine, downloadBlob,
  el, handoffSend, isImeEvent, shareContent, watchReducedMotion,
} from '../../../shared/app-kit.js';
import { celebrate } from '../../../shared/celebrate.js';
import { bindMuteToggle, bindTouchPads, createCanvasGame } from '../../../shared/game-shell.js';
import { readJson, recordDailyStamp, writeJson } from '../../../shared/game-storage.js';
import { JuiceBox } from '../../../shared/juice.js';
import { DriftAudio } from './audio.js';
import {
  CIRCUITS, ITEM_TYPES, STORAGE_KEY, applyRaceResult, computeAiDriverInput, createDailyCircuit,
  createRaceSession, decodeGhostChallenge, encodeGhostChallenge, formatRaceTime,
  normalizeRecords, stepRace, summarizeRace,
} from './engine.js';
import { DriftRenderer } from './render.js';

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

  const makeDemoSession = (circuitId) => {
    const dateKey = activeChallenge?.circuitId === 'daily' && circuitId === 'daily'
      ? activeChallenge.dailyDate
      : undefined;
    return createRaceSession(circuitId, { dateKey, isDemo: true });
  };

  let session = makeDemoSession(selectedCircuitId);
  renderer.resetCamera(session.car);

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
    btn.textContent = aiEnabled ? 'AI中' : 'AI';
    btn.setAttribute('aria-pressed', String(aiEnabled));
    btn.setAttribute('aria-label', `${aiEnabled ? '关闭' : '开启'} AI 领航托管（快捷键 I）`);
    syncAiCoach(aiEnabled ? 'AI 示范：入弯按住漂移侧滑蓄能' : '');
  };

  const toggleAiMode = (forceState) => {
    const next = typeof forceState === 'boolean' ? forceState : !aiEnabled;
    if (next === aiEnabled && typeof forceState === 'boolean') return;
    aiEnabled = next;
    if (aiEnabled && flow.is('active') && !session.isDemo) session.usedAi = true;
    lastCoachMsg = '';
    clearInputs();
    syncAiBtn();
    announce(aiEnabled ? '已开启 AI 领航托管（不覆盖个人纪录）' : '已切换为手动驾驶');
  };

  const syncCameraBtn = () => {
    const btn = $('btn-camera');
    if (!btn) return;
    const is25d = cameraMode === 'chase25d';
    btn.textContent = is25d ? '2.5D' : '俯视';
    btn.setAttribute('aria-pressed', String(is25d));
    btn.setAttribute('aria-label', `切换视角（当前${is25d ? '2.5D 斜俯视' : '经典俯视'}，快捷键 C）`);
  };

  const toggleCameraMode = () => {
    cameraMode = cameraMode === 'chase25d' ? 'overhead' : 'chase25d';
    renderer.setCameraMode(cameraMode);
    renderer.resetCamera(session.car);
    records = normalizeRecords({ ...records, cameraMode });
    writeJson(STORAGE_KEY, records);
    syncCameraBtn();
    announce(cameraMode === 'chase25d' ? '已切换至 2.5D 斜俯视视角' : '已切换至经典俯视视角');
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
    if (hud) hud.hidden = next === 'lobby';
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
    $('challenge-text').textContent = `幽灵踢馆 · 对手 2 圈 ${formatRaceTime(activeChallenge.totalSec)} · 最快单圈 ${formatRaceTime(activeChallenge.bestLapSec)} (${activeChallenge.medal})`;
  }

  function selectCircuit(circuitId, { keepChallenge = false } = {}) {
    records = normalizeRecords(records);
    selectedCircuitId = circuitId;
    if (!keepChallenge && activeChallenge && activeChallenge.circuitId !== circuitId) {
      activeChallenge = null;
    }
    session = makeDemoSession(circuitId);
    renderer.clearEffects();
    renderer.resetCamera(session.car);
    renderLobby();
  }

  function renderLobby() {
    records = normalizeRecords(records);
    syncChallengeBanner();
    $('career-strip').textContent = `最佳积分 ${records.bestScore.toLocaleString()} · 金牌 ${records.goldMedals} 枚 · 漂移王 ${records.bestDrift.toLocaleString()}`;
    const dailyCard = activeChallenge?.circuitId === 'daily' && activeChallenge.dailyDate
      ? createDailyCircuit(activeChallenge.dailyDate)
      : createDailyCircuit();
    $('circuit-grid').replaceChildren(...[...CIRCUITS, dailyCard].map((c) => {
      const bestTime = records.bestTimes?.[c.id];
      const isRivalTrack = activeChallenge?.circuitId === c.id;
      const bestLabel = isRivalTrack
        ? `挑战幽灵 · ${formatRaceTime(activeChallenge.totalSec)}`
        : (bestTime ? `纪录 ${formatRaceTime(bestTime)}${records.ghosts?.[c.id] ? ' · 幽灵车就绪' : ''}` : c.subtitle);
      return el('button', {
        type: 'button',
        class: 'circuit-card',
        role: 'radio',
        'data-circuit': c.id,
        'aria-checked': String(c.id === selectedCircuitId),
        tabindex: c.id === selectedCircuitId ? '0' : '-1',
        onClick: () => selectCircuit(c.id),
      },
      el('div', { class: 'circuit-title', text: c.name }),
      el('div', { class: 'circuit-meta', text: `${c.difficulty} · 金牌 ≤ ${c.goldSec}s` }),
      el('div', { class: 'circuit-best', text: bestLabel }));
    }));
    const startBtn = $('btn-start');
    if (startBtn) startBtn.textContent = activeChallenge ? '迎战幽灵车' : '发车冲刺';
  }

  bindRadioGroup($('circuit-grid'), (card) => {
    if (card?.dataset?.circuit) selectCircuit(card.dataset.circuit);
  }, '.circuit-card');

  function syncHud() {
    const rankNode = $('hud-rank');
    if (rankNode) rankNode.textContent = `${session.playerRank || 1} / ${session.totalRacers || 5}`;
    $('hud-lap').textContent = `${session.lap} / ${session.totalLaps}`;
    $('hud-time').textContent = formatRaceTime(session.raceTimeSec);
    $('hud-speed').textContent = `${Math.round(session.car.speed * 0.66)} km/h`;
    $('hud-nitro-fill').style.width = `${Math.round(session.car.nitro)}%`;
    const driftNode = $('hud-drift');
    if (driftNode) driftNode.textContent = session.driftScore.toLocaleString();
    $('pad-nitro')?.classList.toggle('is-ready', session.car.nitro >= 25);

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
    if (nameEl) nameEl.textContent = itemDef ? itemDef.name : '无道具';
    if (padItem) {
      padItem.classList.toggle('is-ready', isArmed);
      padItem.textContent = isArmed ? itemDef.icon : '道具';
    }
  }

  function startRace(circuitId = selectedCircuitId, { demo = false } = {}) {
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
    announce('继续比赛');
    shell.syncAwake();
  }

  function openLobby() {
    clearInputs();
    audio.silenceContinuous();
    session = makeDemoSession(selectedCircuitId);
    renderer.clearEffects();
    renderer.resetCamera(session.car);
    renderLobby();
    flow.reset('lobby');
    shell.syncAwake();
  }

  async function buildChallengeShareUrl({ qrSafe = false } = {}) {
    if (!qrSafe && cachedShareUrl) return cachedShareUrl;
    const base = new URL('./', window.location.href);
    if (selectedCircuitId === 'daily' && !lastSummary?.bestLapGhost) {
      base.searchParams.set('mode', 'daily');
      return base.href;
    }
    if (qrSafe && lastSummary) {
      for (const [maxFrames, quantStep] of [[24, 8], [18, 10], [12, 12], [8, 16]]) {
        const tok = await encodeGhostChallenge(lastSummary, { maxFrames, quantStep });
        if (!tok) break;
        const candidate = new URL('./', window.location.href);
        candidate.hash = `ghost=${tok}`;
        if (candidate.href.length <= 210) return candidate.href;
      }
      if (selectedCircuitId === 'daily') base.searchParams.set('mode', 'daily');
      return base.href;
    }
    const token = lastSummary ? await encodeGhostChallenge(lastSummary) : null;
    if (token) {
      base.hash = `ghost=${token}`;
      cachedShareUrl = base.href;
      return cachedShareUrl;
    }
    return base.href;
  }

  function finishRace() {
    clearInputs();
    audio.silenceContinuous();
    const summary = summarizeRace(session);
    lastSummary = summary;
    cachedShareUrl = '';
    let isNewTrackBest = false;
    if (!summary.usedAi) {
      const updated = applyRaceResult(records, summary);
      records = updated.records;
      isNewTrackBest = updated.isNewTrackBest;
      writeJson(STORAGE_KEY, records);
      if (summary.dailyDate) {
        recordDailyStamp('apex-drift', {
          dateKey: summary.dailyDate,
          score: summary.score,
          label: `${formatRaceTime(summary.totalSec)} · ${summary.medal}`,
        });
      }
    }

    audio.playLap(true);
    const beatRival = !summary.usedAi && summary.challengeDeltaSec !== null && summary.challengeDeltaSec < 0;
    const isPodium = summary.rank <= 3;
    if ((isPodium && (summary.medal === 'GOLD' || isNewTrackBest)) || beatRival) {
      celebrate(summary.medal === 'GOLD' || beatRival ? 'epic' : 'win');
    }

    const aiTag = summary.usedAi ? ' · AI 领航' : '';
    const rankTag = `第 ${summary.rank} / ${summary.totalRacers} 名`;
    $('res-circuit').textContent = `${session.circuit.subtitle}${aiTag} · ${rankTag} · 漂移分 ${summary.driftScore.toLocaleString()}${summary.apexClips ? ` · 内弯贴心 ×${summary.apexClips}` : ''}`;
    let headline = summary.usedAi
      ? `AI 领航完赛 · ${rankTag}`
      : (summary.rank === 1
        ? `第 1 名 · 夺冠冲线！${isNewTrackBest ? '（刷新纪录）' : ''}`
        : (isPodium
          ? `${rankTag} · ${isNewTrackBest ? '刷新赛道纪录！' : '登上领奖台！'}`
          : `${rankTag} · 完赛冲线`));
    if (!summary.usedAi && summary.challengeDeltaSec !== null) {
      const sign = summary.challengeDeltaSec <= 0 ? '' : '+';
      headline = summary.challengeDeltaSec <= 0
        ? `击败挑战幽灵 ${sign}${summary.challengeDeltaSec.toFixed(2)}s！`
        : `距挑战幽灵 ${sign}${summary.challengeDeltaSec.toFixed(2)}s · 再来一局！`;
    }
    $('res-headline').textContent = headline;
    $('res-medal').textContent = summary.medal;
    $('res-time').textContent = formatRaceTime(summary.totalSec);
    $('res-best-lap').textContent = formatRaceTime(summary.bestLapSec);
    $('res-score').textContent = summary.score.toLocaleString();
    $('res-laps').replaceChildren(...summary.lapTimes.map((t, i) => el('span', { text: `第 ${i + 1} 圈 ${formatRaceTime(t)}` })));
    const retryBtn = $('btn-retry');
    if (retryBtn) retryBtn.textContent = activeChallenge ? '再战幽灵' : '挑战幽灵车';
    flow.transition('finished');
    retryBtn?.focus();
    announce(`完赛冲线，${rankTag}，用时 ${formatRaceTime(summary.totalSec)}，评级 ${summary.medal}`);
    shell.syncAwake();
  }

  async function loadChallengeFromHash() {
    const hash = window.location.hash || '';
    const match = hash.match(/ghost=([A-Za-z0-9._-]+)/);
    if (!match) return;
    const decoded = await decodeGhostChallenge(match[1]);
    if (!decoded) {
      announce('幽灵挑战链接无效，已加载本地赛道');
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
  const muteCtrl = bindMuteToggle($('btn-mute'), audio);
  window.addEventListener('keydown', (e) => {
    if (isImeEvent(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyM' && !e.repeat) {
      audio.setMuted(!audio.muted);
      muteCtrl.sync();
      return;
    }
    if (e.code === 'KeyC' && !e.repeat) {
      toggleCameraMode();
      return;
    }
    if (e.code === 'KeyI' && !e.repeat && flow.is('active')) {
      toggleAiMode();
      return;
    }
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
    if (down) {
      audio.unlock();
      if (aiEnabled && flow.is('active')) toggleAiMode(false);
    }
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
    if (window.location.hash.includes('ghost=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    renderLobby();
    announce('已切换回本地个人幽灵模式');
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
    const url = await buildChallengeShareUrl();
    const rankTxt = lastSummary ? `第 ${lastSummary.rank} 名` : '';
    const text = `《极弯漂移》${session.circuit.name} · ${rankTxt} · ${$('res-medal').textContent} · 2 圈 ${$('res-time').textContent}（最快单圈 ${$('res-best-lap').textContent}），点链接同场挑战我的幽灵车！`;
    const res = await shareContent({ title: '极弯漂移 · 幽灵车挑战', text, url });
    if (res === 'copied' || res === 'shared') {
      btn.textContent = res === 'shared' ? '已分享挑战' : '已复制链接';
      setTimeout(() => { btn.textContent = '分享幽灵挑战'; }, 1800);
    }
  });

  $('btn-share-qr')?.addEventListener('click', async () => {
    const url = await buildChallengeShareUrl({ qrSafe: true });
    if (handoffSend('qr-studio', { text: url })) {
      window.location.href = '../../tools/qr-studio/?from=apex-drift';
    }
  });

  $('btn-export-poster')?.addEventListener('click', async () => {
    if (!lastSummary) return;
    const btn = $('btn-export-poster');
    const blob = await renderer.exportPosterBlob(lastSummary, session.geometry);
    if (!blob) return;
    const slug = `${lastSummary.circuitId}-${Math.round(lastSummary.totalSec * 100)}`;
    downloadBlob(blob, `apex-drift-poster-${slug}.png`);
    btn.textContent = '已导出海报';
    setTimeout(() => { btn.textContent = '胎痕海报'; }, 1800);
  });

  const shell = createCanvasGame({
    canvas,
    onResize: ({ width, height, dpr }) => renderer.resize(width, height, dpr),
    isActive: () => flow.is('active') && (session.phase === 'racing' || session.phase === 'countdown'),
    onVisibilityPause: () => {
      audio.silenceContinuous();
      pauseRace();
    },
    onInputReset: clearInputs,
    onFrame: (rawDt) => {
      const dt = juice.step(rawDt);
      if (flow.is('lobby') && session.isDemo) {
        const demoInp = computeAiDriverInput(session);
        if (session.car.heldItem && session.car.rouletteSec <= 0) demoInp.useItem = true;
        stepRace(session, dt, demoInp);
        if (session.car.drifting && !reducedMotion && Math.random() < 0.35) {
          const rearX = session.car.x - Math.cos(session.car.heading) * 16;
          const rearY = session.car.y - Math.sin(session.car.heading) * 16;
          renderer.spawnSmoke(rearX, rearY, session.car.vx, session.car.vy, session.car.driftTier);
        }
        renderer.render(session, rawDt);
        return;
      }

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
            if (aiEnabled) syncAiCoach('AI 示范：直道引爆氮气冲刺！');
          } else if (ev.type === 'boostPad') {
            audio.playBoostPad();
            if (!reducedMotion) juice.shake(0.18, 4.5);
            juice.ring(session.car.x, session.car.y, { color: '#5cc8ff', maxRadius: 64, life: 0.28 });
            renderer.addCallout(session.car.x, session.car.y, '加速带冲刺!', '#5cc8ff');
            if (aiEnabled) syncAiCoach('AI 示范：踩上路面加速带爆发提速！');
          } else if (ev.type === 'itemPickup') {
            audio.playItemPickup();
            const def = ITEM_TYPES[ev.itemId];
            if (def) {
              renderer.addCallout(session.car.x, session.car.y, `获得 ${def.icon} ${def.name}`, def.color);
              announce(`获得道具：${def.name}`);
              if (aiEnabled) syncAiCoach(`AI 示范：获得 ${def.name}，择机释放！`);
            }
          } else if (ev.type === 'itemUse') {
            const def = ITEM_TYPES[ev.itemId];
            if (ev.isPlayer) {
              audio.playItemUse(ev.itemId);
              if (def) {
                juice.ring(session.car.x, session.car.y, { color: def.color, maxRadius: 66, life: 0.34 });
                renderer.addCallout(session.car.x, session.car.y, `${def.icon} ${def.name}!`, def.color);
                if (aiEnabled) syncAiCoach(`AI 示范：释放 ${def.name}！`);
              }
            }
          } else if (ev.type === 'shieldBlock') {
            audio.playHit(true);
            if (ev.isPlayer) {
              juice.ring(session.car.x, session.car.y, { color: '#38bdf8', maxRadius: 70, life: 0.35 });
              renderer.addCallout(session.car.x, session.car.y, '🛡️ 护盾格挡！', '#7dd3fc');
            }
          } else if (ev.type === 'playerHit') {
            audio.playHit(false);
            if (!reducedMotion) juice.shake(0.32, 8.5);
            juice.burst(session.car.x, session.car.y, { count: 14, color: '#fb7185', speed: 165, life: 0.36 });
            renderer.addCallout(session.car.x, session.car.y, '受击减速!', '#fb7185');
          } else if (ev.type === 'hit') {
            audio.playHit(false);
            if (ev.ownerId === 'player') {
              renderer.addCallout(session.car.x, session.car.y, `命中 ${ev.targetName}!`, '#f472b6');
            }
          } else if (ev.type === 'slingshot') {
            audio.playSlingshot(ev.tier, ev.chain);
            juice.burst(session.car.x, session.car.y, { count: 14, color: '#fef08a', speed: 165, life: 0.32 });
            const chainTag = ev.chain >= 2 ? ` ×${ev.chain}` : '';
            renderer.addCallout(session.car.x, session.car.y, `出弯弹射 +${ev.points}${chainTag}!`, '#fef08a');
            if (aiEnabled) syncAiCoach(`AI 示范：松开漂移触发出弯弹射${chainTag}！`);
          } else if (ev.type === 'apex') {
            audio.playApexClip(ev.combo);
            juice.ring(ev.x, ev.y, { color: '#f5b942', maxRadius: 68, life: 0.36 });
            juice.burst(ev.x, ev.y, { count: 12, color: '#fde68a', speed: 150, life: 0.3 });
            const streakTag = ev.combo >= 2 ? ` ×${ev.combo}` : '';
            renderer.addCallout(ev.x, ev.y, `贴内弯 +25% 氮气${streakTag}!`, '#fde68a');
            if (aiEnabled) syncAiCoach('AI 示范：贴内弯路肩触发 +25% 氮气！');
          } else if (ev.type === 'wall') {
            audio.playWall();
            if (!reducedMotion) juice.shake(0.22, 6);
            juice.burst(session.car.x, session.car.y, { count: 8, color: '#fb7185', speed: 130, life: 0.28 });
          } else if (ev.type === 'lap') {
            audio.playLap(false);
            renderer.addCallout(session.car.x, session.car.y, `第 ${ev.lap} 圈 · ${formatRaceTime(ev.lapSec)}`, '#7dd3fc');
          }
        }
        if (aiEnabled && session.phase === 'racing') {
          if (session.car.nitroActiveSec > 0) {
            syncAiCoach('AI 示范：氮气直道冲刺！（随时按键接管）');
          } else if (session.car.drifting) {
            syncAiCoach('AI 示范：入弯按住漂移侧滑蓄能，出弯松手弹射');
          } else if (session.car.speed > 100 && !session.events.some((ev) => ev.type === 'slingshot' || ev.type === 'apex')) {
            syncAiCoach('AI 示范：寻迹切向弯心准备起漂（随时按键接管）');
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
