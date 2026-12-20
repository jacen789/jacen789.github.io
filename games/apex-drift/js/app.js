/**
 * APEX DRIFT · Main Racing Controller.
 * Connects spline drift physics, Ghost Replay, procedural motorsport audio,
 * keyboard + dual-thumb touch controls, JuiceBox, ScreenAwake, and unified records.
 */

import { registerServiceWorker, resizeCanvasDpr } from '../../../shared/app-kit.js';
import { celebrate } from '../../../shared/celebrate.js';
import { readJson, writeJson } from '../../../shared/game-storage.js';
import { JuiceBox } from '../../../shared/juice.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { DriftAudio } from './audio.js';
import {
  CIRCUITS,
  STORAGE_KEY,
  applyRaceResult,
  createDailyCircuit,
  createDefaultRecords,
  createRaceSession,
  formatRaceTime,
  stepRace,
  summarizeRace,
} from './engine.js';
import { DriftRenderer } from './render.js';

function boot() {
  const canvas = document.getElementById('drift-canvas');
  const hudLap = document.getElementById('hud-lap');
  const hudTime = document.getElementById('hud-time');
  const hudSpeed = document.getElementById('hud-speed');
  const hudNitroFill = document.getElementById('hud-nitro-fill');
  const hudDrift = document.getElementById('hud-drift');
  const btnMute = document.getElementById('btn-mute');
  const btnRestart = document.getElementById('btn-restart');
  const btnLobby = document.getElementById('btn-lobby');
  const btnStart = document.getElementById('btn-start');
  const btnRetry = document.getElementById('btn-retry');
  const btnResLobby = document.getElementById('btn-res-lobby');
  const lobbyOverlay = document.getElementById('lobby-overlay');
  const resultOverlay = document.getElementById('result-overlay');
  const circuitGrid = document.getElementById('circuit-grid');
  const careerStrip = document.getElementById('career-strip');
  const drivePads = [...document.querySelectorAll('.drive-pad')];

  const audio = new DriftAudio();
  const juice = new JuiceBox({ maxParticles: 110 });
  const renderer = new DriftRenderer(canvas, juice);
  const screenAwake = new ScreenAwake();

  let records = { ...createDefaultRecords(), ...(readJson(STORAGE_KEY) || {}) };
  const params = new URLSearchParams(window.location.search);
  let selectedCircuitId = params.get('mode') === 'daily' ? 'daily' : CIRCUITS[0].id;
  let session = createRaceSession(selectedCircuitId, { ghostFrames: records.ghosts?.[selectedCircuitId] });
  session.phase = 'paused';
  renderer.resetCamera(session.car);

  const input = { left: false, right: false, brake: false, drift: false, nitro: false, throttle: true };
  let lastFrameMs = performance.now();

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const { width, height, dpr } = resizeCanvasDpr(canvas, rect.width, rect.height, 2);
    renderer.resize(width, height, dpr);
  }

  function renderLobby() {
    careerStrip.textContent = `最佳积分 ${records.bestScore.toLocaleString()} · 金牌 ${records.goldMedals} 枚 · 漂移王 ${records.bestDrift.toLocaleString()}`;
    const list = [...CIRCUITS, createDailyCircuit()];
    const cards = list.map((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'circuit-card';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(c.id === selectedCircuitId));

      const title = document.createElement('div');
      title.className = 'circuit-title';
      title.textContent = c.name;

      const meta = document.createElement('div');
      meta.className = 'circuit-meta';
      meta.textContent = `${c.difficulty} · 金牌 ≤ ${c.goldSec}s`;

      const bestTime = records.bestTimes?.[c.id];
      const best = document.createElement('div');
      best.className = 'circuit-best';
      best.textContent = bestTime
        ? `纪录 ${formatRaceTime(bestTime)}${records.ghosts?.[c.id] ? ' · 幽灵车就绪' : ''}`
        : c.subtitle;

      btn.append(title, meta, best);
      btn.addEventListener('click', () => {
        selectedCircuitId = c.id;
        session = createRaceSession(c.id, { ghostFrames: records.ghosts?.[c.id] });
        session.phase = 'paused';
        renderer.resetCamera(session.car);
        renderLobby();
      });
      return btn;
    });
    circuitGrid.replaceChildren(...cards);
  }

  function syncHud() {
    hudLap.textContent = `${session.lap} / ${session.totalLaps}`;
    hudTime.textContent = formatRaceTime(session.raceTimeSec);
    hudSpeed.textContent = `${Math.round(session.car.speed * 0.62)} km/h`;
    hudNitroFill.style.width = `${Math.round(session.car.nitro)}%`;
    hudDrift.textContent = session.driftScore.toLocaleString();
  }

  function startRace(circuitId = selectedCircuitId) {
    audio.unlock();
    selectedCircuitId = circuitId;
    session = createRaceSession(circuitId, { ghostFrames: records.ghosts?.[circuitId] });
    lastFrameMs = performance.now();
    renderer.resetCamera(session.car);
    juice.clear();
    audio.playCountdown(3);

    lobbyOverlay.hidden = true;
    resultOverlay.hidden = true;
    syncHud();
    screenAwake.setWanted(Boolean(session && (session.phase === 'racing' || session.phase === 'countdown')));
  }

  function openLobby() {
    session.phase = 'paused';
    renderLobby();
    resultOverlay.hidden = true;
    lobbyOverlay.hidden = false;
    screenAwake.setWanted(Boolean(session && (session.phase === 'racing' || session.phase === 'countdown')));
  }

  function finishRace() {
    const summary = summarizeRace(session);
    const updated = applyRaceResult(records, summary);
    records = updated.records;
    writeJson(STORAGE_KEY, records);

    audio.playLap(true);
    if (summary.medal === 'GOLD' || updated.isNewTrackBest) {
      celebrate(summary.medal === 'GOLD' ? 'epic' : 'win');
    }

    document.getElementById('res-circuit').textContent = `${session.circuit.subtitle} · 漂移分 ${summary.driftScore.toLocaleString()}`;
    document.getElementById('res-headline').textContent = updated.isNewTrackBest
      ? '刷新赛道纪录 · 幽灵车已更新！'
      : '完赛冲线';
    document.getElementById('res-medal').textContent = summary.medal;
    document.getElementById('res-time').textContent = formatRaceTime(summary.totalSec);
    document.getElementById('res-best-lap').textContent = formatRaceTime(summary.bestLapSec);
    document.getElementById('res-score').textContent = summary.score.toLocaleString();

    const lapEl = document.getElementById('res-laps');
    const items = summary.lapTimes.map((t, idx) => {
      const span = document.createElement('span');
      span.textContent = `第 ${idx + 1} 圈 ${formatRaceTime(t)}`;
      return span;
    });
    lapEl.replaceChildren(...items);

    resultOverlay.hidden = false;
    screenAwake.setWanted(Boolean(session && (session.phase === 'racing' || session.phase === 'countdown')));
  }

  // Keyboard bindings
  function setKeyState(code, down) {
    if (code === 'ArrowLeft' || code === 'KeyA') input.left = down;
    else if (code === 'ArrowRight' || code === 'KeyD') input.right = down;
    else if (code === 'ArrowDown' || code === 'KeyS') input.brake = down;
    else if (code === 'Space') input.drift = down;
    else if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyN') input.nitro = down;
  }

  window.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
      if (lobbyOverlay.hidden && resultOverlay.hidden) e.preventDefault();
    }
    if (e.code === 'KeyR' && !e.repeat && lobbyOverlay.hidden) {
      startRace(selectedCircuitId);
      return;
    }
    setKeyState(e.code, true);
  });

  window.addEventListener('keyup', (e) => {
    setKeyState(e.code, false);
  });

  // Multi-touch drive pads
  const pointerActions = new Map();
  for (const pad of drivePads) {
    const action = pad.dataset.action;
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      audio.unlock();
      pointerActions.set(e.pointerId, { action, pad });
      input[action] = true;
      pad.classList.add('is-active');
    });
  }

  const releasePad = (e) => {
    const entry = pointerActions.get(e.pointerId);
    if (!entry) return;
    pointerActions.delete(e.pointerId);
    entry.pad.classList.remove('is-active');
    input[entry.action] = false;
  };
  window.addEventListener('pointerup', releasePad);
  window.addEventListener('pointercancel', releasePad);

  btnStart.addEventListener('click', () => startRace(selectedCircuitId));
  btnRetry.addEventListener('click', () => startRace(selectedCircuitId));
  btnRestart.addEventListener('click', () => startRace(selectedCircuitId));
  btnLobby.addEventListener('click', openLobby);
  btnResLobby.addEventListener('click', openLobby);
  btnMute.addEventListener('click', () => {
    const muted = audio.toggleMute();
    btnMute.setAttribute('aria-pressed', String(muted));
    btnMute.textContent = muted ? '🔇' : '🔊';
  });

  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && session.phase === 'racing') openLobby();
  });

  function frame(nowMs) {
    const rawDt = Math.min(0.05, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    const dt = juice.step(rawDt);

    if (session.phase === 'countdown' || session.phase === 'racing') {
      const prevPhase = session.phase;
      stepRace(session, dt, input);

      for (const ev of session.events) {
        if (ev.type === 'countdown') audio.playCountdown(ev.value);
        else if (ev.type === 'go') audio.playCountdown(0);
        else if (ev.type === 'nitro') {
          audio.playNitro();
          juice.shake(0.28, 7);
          juice.ring(session.car.x, session.car.y, { color: '#fef08a', maxRadius: 56, life: 0.3 });
        } else if (ev.type === 'slingshot') {
          audio.playSlingshot(ev.tier);
          juice.burst(session.car.x, session.car.y, { count: 14, color: '#fef08a', speed: 165, life: 0.32 });
          juice.floatText(session.car.x, session.car.y - 24, `+${ev.points} SLINGSHOT!`, { color: '#fef08a', size: 14, life: 0.65 });
        } else if (ev.type === 'wall') {
          audio.playWall();
          juice.shake(0.22, 6);
          juice.burst(session.car.x, session.car.y, { count: 8, color: '#fb7185', speed: 130, life: 0.28 });
        } else if (ev.type === 'lap') {
          audio.playLap(false);
          juice.floatText(session.car.x, session.car.y - 30, `LAP ${ev.lap} · ${formatRaceTime(ev.lapSec)}`, { color: '#7dd3fc', size: 15, life: 0.9 });
        }
      }

      if (session.car.drifting && session.car.speed > 140) {
        audio.playDriftChirp(session.car.driftTier);
        if (Math.random() < 0.42) {
          juice.burst(session.car.x - Math.cos(session.car.heading) * 16, session.car.y - Math.sin(session.car.heading) * 16, {
            count: 2,
            color: session.car.driftTier >= 3 ? '#fef08a' : '#5cc8ff',
            speed: 75,
            life: 0.22,
            size: 2.5,
          });
        }
      }

      syncHud();
      if (prevPhase === 'racing' && session.phase === 'finished') {
        finishRace();
      }
    }

    renderer.render(session, rawDt);
    window.requestAnimationFrame(frame);
  }

  resize();
  renderLobby();
  registerServiceWorker();
  window.requestAnimationFrame(frame);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
