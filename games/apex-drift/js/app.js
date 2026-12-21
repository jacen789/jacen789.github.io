/**
 * APEX DRIFT · Slim Racing Controller powered by shared/game-shell.js & shared/app-kit.js.
 */

import { createOverlayController, createStateMachine, el, shareContent } from '../../../shared/app-kit.js';
import { celebrate } from '../../../shared/celebrate.js';
import { bindMuteToggle, bindTouchPads, createCanvasGame } from '../../../shared/game-shell.js';
import { readJson, recordDailyStamp, writeJson } from '../../../shared/game-storage.js';
import { JuiceBox } from '../../../shared/juice.js';
import { DriftAudio } from './audio.js';
import {
  CIRCUITS, STORAGE_KEY, applyRaceResult, createDailyCircuit,
  createDefaultRecords, createRaceSession, formatRaceTime, stepRace, summarizeRace,
} from './engine.js';
import { DriftRenderer } from './render.js';

function boot() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('drift-canvas');
  const overlays = createOverlayController({ lobby: $('lobby-overlay'), result: $('result-overlay') });

  const audio = new DriftAudio();
  const juice = new JuiceBox({ maxParticles: 110 });
  const renderer = new DriftRenderer(canvas, juice);

  let records = { ...createDefaultRecords(), ...(readJson(STORAGE_KEY) || {}) };
  let selectedCircuitId = new URLSearchParams(window.location.search).get('mode') === 'daily' ? 'daily' : CIRCUITS[0].id;
  let session = createRaceSession(selectedCircuitId, { ghostFrames: records.ghosts?.[selectedCircuitId] });
  session.phase = 'paused';
  renderer.resetCamera(session.car);

  const input = { left: false, right: false, brake: false, drift: false, nitro: false, throttle: true };
  const clearInputs = () => {
    input.left = false;
    input.right = false;
    input.brake = false;
    input.drift = false;
    input.nitro = false;
    document.querySelectorAll('.drive-pad.is-active').forEach((p) => p.classList.remove('is-active'));
  };

  const flow = createStateMachine('lobby', {
    lobby: ['active'],
    active: ['finished', 'lobby'],
    finished: ['active', 'lobby'],
  }, (next) => {
    if (next === 'lobby') overlays.open('lobby');
    else if (next === 'finished') overlays.open('result');
    else overlays.closeAll();
  });

  function renderLobby() {
    $('career-strip').textContent = `最佳积分 ${records.bestScore.toLocaleString()} · 金牌 ${records.goldMedals} 枚 · 漂移王 ${records.bestDrift.toLocaleString()}`;
    $('circuit-grid').replaceChildren(...[...CIRCUITS, createDailyCircuit()].map((c) => {
      const bestTime = records.bestTimes?.[c.id];
      return el('button', {
        type: 'button',
        class: 'circuit-card',
        role: 'radio',
        'aria-checked': String(c.id === selectedCircuitId),
        onClick: () => {
          selectedCircuitId = c.id;
          session = createRaceSession(c.id, { ghostFrames: records.ghosts?.[c.id] });
          session.phase = 'paused';
          renderer.resetCamera(session.car);
          renderLobby();
        },
      },
      el('div', { class: 'circuit-title', text: c.name }),
      el('div', { class: 'circuit-meta', text: `${c.difficulty} · 金牌 ≤ ${c.goldSec}s` }),
      el('div', { class: 'circuit-best', text: bestTime ? `纪录 ${formatRaceTime(bestTime)}${records.ghosts?.[c.id] ? ' · 幽灵车就绪' : ''}` : c.subtitle }));
    }));
  }

  function syncHud() {
    $('hud-lap').textContent = `${session.lap} / ${session.totalLaps}`;
    $('hud-time').textContent = formatRaceTime(session.raceTimeSec);
    $('hud-speed').textContent = `${Math.round(session.car.speed * 0.62)} km/h`;
    $('hud-nitro-fill').style.width = `${Math.round(session.car.nitro)}%`;
    $('hud-drift').textContent = session.driftScore.toLocaleString();
  }

  function startRace(circuitId = selectedCircuitId) {
    audio.unlock();
    clearInputs();
    selectedCircuitId = circuitId;
    session = createRaceSession(circuitId, { ghostFrames: records.ghosts?.[circuitId] });
    shell.resetClock();
    renderer.resetCamera(session.car);
    juice.clear();
    audio.playCountdown(3);
    flow.reset('active');
    syncHud();
    shell.syncAwake();
  }

  function openLobby() {
    clearInputs();
    session.phase = 'paused';
    renderLobby();
    flow.reset('lobby');
    shell.syncAwake();
  }

  function finishRace() {
    clearInputs();
    const summary = summarizeRace(session);
    const updated = applyRaceResult(records, summary);
    records = updated.records;
    writeJson(STORAGE_KEY, records);
    if (summary.dailyDate) recordDailyStamp('apex-drift', { dateKey: summary.dailyDate, score: summary.score, label: `${formatRaceTime(summary.totalSec)} · ${summary.medal}` });

    audio.playLap(true);
    if (summary.medal === 'GOLD' || updated.isNewTrackBest) {
      celebrate(summary.medal === 'GOLD' ? 'epic' : 'win');
    }

    $('res-circuit').textContent = `${session.circuit.subtitle} · 漂移分 ${summary.driftScore.toLocaleString()}${summary.apexClips ? ` · 贴弯 ×${summary.apexClips}` : ''}`;
    $('res-headline').textContent = updated.isNewTrackBest ? '刷新赛道纪录 · 幽灵车已更新！' : '完赛冲线';
    $('res-medal').textContent = summary.medal;
    $('res-time').textContent = formatRaceTime(summary.totalSec);
    $('res-best-lap').textContent = formatRaceTime(summary.bestLapSec);
    $('res-score').textContent = summary.score.toLocaleString();
    $('res-laps').replaceChildren(...summary.lapTimes.map((t, i) => el('span', { text: `第 ${i + 1} 圈 ${formatRaceTime(t)}` })));
    flow.transition('finished');
    shell.syncAwake();
  }

  const KEY_MAP = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    ArrowDown: 'brake', KeyS: 'brake', Space: 'drift',
    ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyN: 'nitro',
  };
  window.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code) && flow.is('active')) {
      e.preventDefault();
    }
    if (e.code === 'Escape' && !e.repeat && flow.is('active')) { openLobby(); return; }
    if ((e.code === 'KeyR' || (e.code === 'Enter' && flow.is('finished'))) && !e.repeat && !flow.is('lobby')) {
      startRace(selectedCircuitId);
      return;
    }
    if (KEY_MAP[e.code] && flow.is('active')) input[KEY_MAP[e.code]] = true;
  });
  window.addEventListener('keyup', (e) => {
    if (KEY_MAP[e.code]) input[KEY_MAP[e.code]] = false;
  });

  bindTouchPads(document.querySelectorAll('.drive-pad'), (pad, down) => {
    if (down) audio.unlock();
    input[pad.dataset.action] = down;
  });

  $('btn-start').addEventListener('click', () => startRace(selectedCircuitId));
  $('btn-retry').addEventListener('click', () => startRace(selectedCircuitId));
  $('btn-restart').addEventListener('click', () => startRace(selectedCircuitId));
  $('btn-lobby').addEventListener('click', openLobby);
  $('btn-res-lobby').addEventListener('click', openLobby);
  $('btn-share-score')?.addEventListener('click', async () => {
    const btn = $('btn-share-score');
    const url = selectedCircuitId === 'daily' ? new URL('./?mode=daily', window.location.href).href : window.location.href;
    const text = `《极弯漂移》${session.circuit.name} · ${$('res-medal').textContent} · 3 圈 ${$('res-time').textContent} (最快单圈 ${$('res-best-lap').textContent})`;
    const res = await shareContent({ title: '极弯漂移 · APEX DRIFT', text, url });
    if (res === 'copied' || res === 'shared') {
      btn.textContent = res === 'shared' ? '已分享' : '已复制';
      setTimeout(() => { btn.textContent = '分享战绩'; }, 1800);
    }
  });
  bindMuteToggle($('btn-mute'), audio);

  const shell = createCanvasGame({
    canvas,
    onResize: ({ width, height, dpr }) => renderer.resize(width, height, dpr),
    isActive: () => flow.is('active') && (session.phase === 'racing' || session.phase === 'countdown'),
    onVisibilityPause: openLobby,
    onInputReset: clearInputs,
    onFrame: (rawDt) => {
      const dt = juice.step(rawDt);
      if (flow.is('active') && (session.phase === 'countdown' || session.phase === 'racing')) {
        const prev = session.phase;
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
          } else if (ev.type === 'apex') {
            audio.playSlingshot(3);
            juice.ring(ev.x, ev.y, { color: '#f5b942', maxRadius: 68, life: 0.36 });
            juice.burst(ev.x, ev.y, { count: 12, color: '#fde68a', speed: 150, life: 0.3 });
            juice.floatText(ev.x, ev.y - 28, 'APEX CLIP! +25% NITRO', { color: '#fde68a', size: 14, life: 0.78 });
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
              count: 2, color: session.car.driftTier >= 3 ? '#fef08a' : '#5cc8ff', speed: 75, life: 0.22, size: 2.5,
            });
          }
        }
        syncHud();
        if (prev === 'racing' && session.phase === 'finished') finishRace();
      }
      renderer.render(session, rawDt);
    },
  });

  renderLobby();
  overlays.open('lobby');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
