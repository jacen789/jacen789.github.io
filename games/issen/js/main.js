import { IssenAudio } from './audio.js';
import { BLESSING_MAP, getDailyDateKey } from './constants.js';
import { IssenWorld } from './engine.js';
import { IssenRenderer } from './render.js';

const STORAGE_KEY = 'issen_records_v1';
const THEME_KEY = 'issen_theme';

function loadRecords() {
  const fallback = { bestScore: 0, bestWave: 1, bestCombo: 0, daily: {} };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      bestScore: Number.isFinite(Number(parsed.bestScore)) ? Number(parsed.bestScore) : 0,
      bestWave: Math.max(1, Number.isFinite(Number(parsed.bestWave)) ? Number(parsed.bestWave) : 1),
      bestCombo: Number.isFinite(Number(parsed.bestCombo)) ? Number(parsed.bestCombo) : 0,
      daily: parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : {},
    };
  } catch {
    return fallback;
  }
}

function saveRecords(rec) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {
    // ignore private browsing storage failures
  }
}

function createBlessingCardNode(b, idx, stackCount, onChoose) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'blessing-card';
  btn.dataset.blessingId = b.id;

  const head = document.createElement('div');
  head.className = 'blessing-head';

  const seal = document.createElement('span');
  seal.className = 'blessing-seal';
  seal.textContent = b.seal;

  const keyHint = document.createElement('span');
  keyHint.className = 'blessing-key';
  keyHint.textContent = `[${idx + 1}]`;
  head.append(seal, keyHint);

  const nameEl = document.createElement('strong');
  nameEl.className = 'blessing-name';
  nameEl.textContent = `${b.name}${stackCount > 0 ? ' II' : ''}`;

  const descEl = document.createElement('p');
  descEl.className = 'blessing-desc';
  descEl.textContent = b.desc;

  btn.append(head, nameEl, descEl);
  btn.addEventListener('click', () => onChoose(b.id));
  return btn;
}

export function bootIssen() {
  if (typeof document === 'undefined') return null;
  const canvas = document.getElementById('issen-canvas');
  if (!canvas) return null;

  const world = new IssenWorld();
  const renderer = new IssenRenderer(canvas);
  const audio = new IssenAudio();
  const records = loadRecords();

  const els = {
    hud: document.getElementById('issen-hud'),
    hearts: document.getElementById('hud-hearts'),
    wave: document.getElementById('hud-wave'),
    score: document.getElementById('hud-score'),
    rankSeal: document.getElementById('hud-rank-seal'),
    combo: document.getElementById('hud-combo'),
    blessings: document.getElementById('hud-blessings'),
    banner: document.getElementById('wave-banner'),
    themeBtn: document.getElementById('btn-theme'),
    muteBtn: document.getElementById('btn-mute'),
    pauseBtn: document.getElementById('btn-pause'),
    titleOverlay: document.getElementById('overlay-title'),
    titleBest: document.getElementById('title-best'),
    startEndless: document.getElementById('btn-start-endless'),
    startDaily: document.getElementById('btn-start-daily'),
    blessingOverlay: document.getElementById('overlay-blessing'),
    blessingCards: document.getElementById('blessing-cards'),
    pauseOverlay: document.getElementById('overlay-pause'),
    resumeBtn: document.getElementById('btn-resume'),
    restartPauseBtn: document.getElementById('btn-restart-pause'),
    gameoverOverlay: document.getElementById('overlay-gameover'),
    goModeLabel: document.getElementById('go-mode-label'),
    goRank: document.getElementById('go-rank'),
    goScore: document.getElementById('go-score'),
    goNewBest: document.getElementById('go-new-best'),
    goWave: document.getElementById('go-wave'),
    goCombo: document.getElementById('go-combo'),
    goParries: document.getElementById('go-parries'),
    retryBtn: document.getElementById('btn-retry'),
    switchDailyBtn: document.getElementById('btn-switch-daily'),
  };

  let activePointerId = null;
  let canvasRect = null;
  let lastHeartsKey = '';
  let lastBlessingsKey = '';
  let lastStatsKey = '';
  let lastBannerText = '';
  let lastBannerHidden = true;
  let lastState = '';
  let recordUpdatedForRun = false;
  let rafId = null;
  let lastTs = performance.now();
  let lastFocusedBeforeModal = null;
  let destroyed = false;

  const isLoopActive = () =>
    !destroyed &&
    !document.hidden &&
    (world.state === 'playing' || world.state === 'title');

  const syncAudioSuspension = () => {
    const shouldSuspend = Boolean(document.hidden || world.state === 'paused' || world.state === 'gameover');
    audio.setSuspended(shouldSuspend);
  };

  const renderStaticFrame = () => {
    if (destroyed) return;
    renderer.render(world);
    syncOverlays();
    syncHud();
  };

  const ensureLoop = () => {
    syncAudioSuspension();
    if (!isLoopActive()) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      renderStaticFrame();
      return;
    }
    if (rafId === null) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  };

  const applyTheme = (id, persist = true) => {
    const valid = id === 'paper' ? 'paper' : 'ink';
    document.body.dataset.theme = valid;
    renderer.setTheme(valid);
    if (els.themeBtn) els.themeBtn.textContent = valid === 'paper' ? '纸' : '墨';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', valid === 'paper' ? '#f2ece0' : '#0c0d11');
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, valid);
      } catch {
        // ignore
      }
    }
    if (!isLoopActive()) {
      renderer.render(world);
    }
  };

  const urlParams = new URLSearchParams(window.location?.search || '');
  const qTheme = urlParams.get('theme');
  const savedTheme = (() => {
    try {
      return localStorage.getItem(THEME_KEY) || 'ink';
    } catch {
      return 'ink';
    }
  })();
  applyTheme(qTheme === 'paper' || qTheme === 'ink' ? qTheme : savedTheme, false);

  const syncTitleRecords = () => {
    if (!els.titleBest) return;
    if (records.bestScore > 0) {
      els.titleBest.textContent = `最高试炼 ${records.bestScore.toLocaleString()} · 第 ${records.bestWave} 阵 · 最高 ${records.bestCombo} 连斩`;
    }
    const dailyKey = getDailyDateKey();
    if (els.startDaily) {
      const dBest = records.daily?.[dailyKey]?.score;
      els.startDaily.textContent = dBest ? `每日一闪 (${dBest})` : '每日一闪';
    }
  };

  const handleChooseBlessing = (id) => {
    audio.unlock();
    if (world.chooseBlessing(id)) {
      syncOverlays();
      syncHud();
      ensureLoop();
    }
  };

  const syncBlessingCards = () => {
    if (!els.blessingCards) return;
    const nodes = world.blessingChoices.map((b, idx) =>
      createBlessingCardNode(b, idx, world.getBlessing(b.id), handleChooseBlessing)
    );
    els.blessingCards.replaceChildren(...nodes);
  };

  const syncOverlays = () => {
    if (world.state === lastState) return;
    const prevState = lastState;
    lastState = world.state;

    const isModal = world.state === 'blessing' || world.state === 'paused' || world.state === 'gameover';
    if (isModal && prevState !== 'blessing' && prevState !== 'paused' && prevState !== 'gameover') {
      lastFocusedBeforeModal = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }

    canvas.inert = isModal;
    if (els.hud) els.hud.inert = isModal;

    els.titleOverlay?.classList.toggle('is-hidden', world.state !== 'title');
    els.titleOverlay?.setAttribute('aria-hidden', String(world.state !== 'title'));
    els.blessingOverlay?.classList.toggle('is-hidden', world.state !== 'blessing');
    els.blessingOverlay?.setAttribute('aria-hidden', String(world.state !== 'blessing'));
    els.pauseOverlay?.classList.toggle('is-hidden', world.state !== 'paused');
    els.pauseOverlay?.setAttribute('aria-hidden', String(world.state !== 'paused'));
    els.gameoverOverlay?.classList.toggle('is-hidden', world.state !== 'gameover');
    els.gameoverOverlay?.setAttribute('aria-hidden', String(world.state !== 'gameover'));

    if (world.state === 'blessing') {
      syncBlessingCards();
      els.blessingCards?.querySelector('button')?.focus?.();
    } else if (world.state === 'paused') {
      els.resumeBtn?.focus?.();
    } else if (world.state === 'gameover') {
      let isNewBest = false;
      if (!recordUpdatedForRun) {
        recordUpdatedForRun = true;
        if (world.score > records.bestScore) {
          records.bestScore = world.score;
          isNewBest = true;
        }
        if (world.wave > records.bestWave) records.bestWave = world.wave;
        if (world.maxCombo > records.bestCombo) records.bestCombo = world.maxCombo;
        if (world.mode === 'daily') {
          records.daily = records.daily || {};
          const prev = records.daily[world.dailyKey]?.score || 0;
          if (world.score > prev) {
            records.daily[world.dailyKey] = { score: world.score, wave: world.wave };
            isNewBest = true;
          }
        }
        saveRecords(records);
        syncTitleRecords();
      }

      if (els.goModeLabel) {
        els.goModeLabel.textContent = world.mode === 'daily' ? `每日一闪 · ${world.dailyKey}` : '无尽试炼 · 终局印记';
      }
      if (els.goRank) els.goRank.textContent = world.getRank();
      if (els.goScore) els.goScore.textContent = world.score.toLocaleString();
      if (els.goWave) els.goWave.textContent = `第 ${world.wave} 阵`;
      if (els.goCombo) els.goCombo.textContent = `×${world.maxCombo}`;
      if (els.goParries) els.goParries.textContent = String(world.parries);
      els.goNewBest?.classList.toggle('is-hidden', !isNewBest);
      if (els.switchDailyBtn) {
        els.switchDailyBtn.textContent = world.mode === 'daily' ? '无尽试炼' : '每日一闪';
      }
      els.retryBtn?.focus?.();
    } else if (prevState === 'blessing' || prevState === 'paused' || prevState === 'gameover') {
      lastFocusedBeforeModal?.focus?.();
      lastFocusedBeforeModal = null;
    }

    syncAudioSuspension();
  };

  const syncHud = () => {
    const heartsKey = `${world.player.hp}/${world.player.maxHp}`;
    if (heartsKey !== lastHeartsKey && els.hearts) {
      lastHeartsKey = heartsKey;
      const seals = [];
      for (let i = 0; i < world.player.maxHp; i++) {
        const s = document.createElement('span');
        s.className = `hp-seal${i < world.player.hp ? '' : ' is-lost'}`;
        seals.push(s);
      }
      els.hearts.replaceChildren(...seals);
    }

    const blessingsKey = Object.entries(world.blessings)
      .filter(([, count]) => count > 0)
      .map(([id, c]) => `${id}:${c}`)
      .join(',');
    if (blessingsKey !== lastBlessingsKey && els.blessings) {
      lastBlessingsKey = blessingsKey;
      const pips = [];
      for (const [id, count] of Object.entries(world.blessings)) {
        if (count <= 0) continue;
        const def = BLESSING_MAP[id];
        if (!def) continue;
        const pip = document.createElement('span');
        pip.className = 'blessing-pip';
        pip.textContent = def.seal;
        pip.title = `${def.name}${count > 1 ? ' II' : ''}：${def.desc}`;
        pips.push(pip);
      }
      els.blessings.replaceChildren(...pips);
    }

    const statsKey = `${world.wave}|${world.score}|${world.combo}`;
    if (statsKey !== lastStatsKey) {
      lastStatsKey = statsKey;
      if (els.wave) {
        els.wave.textContent = world.wave % 5 === 0 ? `第 ${world.wave} 阵 · 鬼面` : `第 ${world.wave} 阵`;
      }
      if (els.score) els.score.textContent = world.score.toLocaleString();
      const comboRank = world.getComboRank();
      if (els.rankSeal) {
        els.rankSeal.textContent = comboRank.kanji;
        els.rankSeal.title = comboRank.label;
        els.rankSeal.classList.toggle('is-hidden', world.combo < 2);
      }
      if (els.combo) {
        els.combo.textContent =
          world.combo >= 3 ? `×${world.combo} · ${comboRank.label}` : `×${world.combo} 连斩`;
        els.combo.classList.toggle('is-hidden', world.combo < 2);
      }
    }

    if (els.banner) {
      const hidden = !(world.waveBannerTimer > 0 && world.state === 'playing');
      if (!hidden) {
        const isBoss = world.wave % 5 === 0;
        const text = isBoss
          ? `第 ${world.wave} 阵 · 机巧鬼面现身`
          : world.mode === 'daily' && world.wave === 1
          ? `每日一闪 · ${world.dailyKey}`
          : `第 ${world.wave} 阵`;
        if (text !== lastBannerText) {
          lastBannerText = text;
          els.banner.textContent = text;
        }
      }
      if (hidden !== lastBannerHidden) {
        lastBannerHidden = hidden;
        els.banner.classList.toggle('is-hidden', hidden);
      }
    }
  };

  const startMode = (mode) => {
    audio.unlock();
    recordUpdatedForRun = false;
    activePointerId = null;
    renderer.resize(world);
    canvasRect = canvas.getBoundingClientRect();
    world.startRun({ mode, dailyKey: getDailyDateKey() });
    syncOverlays();
    syncHud();
    ensureLoop();
  };

  const toWorldPoint = (e) => {
    if (!canvasRect) canvasRect = canvas.getBoundingClientRect();
    return renderer.screenToWorld(e.clientX - canvasRect.left, e.clientY - canvasRect.top);
  };

  const onPointerDown = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    audio.unlock();
    if (world.state === 'title') {
      e.preventDefault();
      startMode('endless');
      activePointerId = e.pointerId;
      canvas.setPointerCapture?.(e.pointerId);
      const pt = toWorldPoint(e);
      world.beginAim(pt.x, pt.y, { isTouch: e.pointerType === 'touch' });
      return;
    }
    if (world.state !== 'playing') return;
    e.preventDefault();
    activePointerId = e.pointerId;
    canvas.setPointerCapture?.(e.pointerId);
    const pt = toWorldPoint(e);
    world.beginAim(pt.x, pt.y, { isTouch: e.pointerType === 'touch' });
  };

  const onPointerMove = (e) => {
    if (!world.aim.active || e.pointerId !== activePointerId) return;
    const pt = toWorldPoint(e);
    world.updateAim(pt.x, pt.y);
  };

  const finishSlash = (e) => {
    if (e.pointerId !== activePointerId) return;
    activePointerId = null;
    if (world.aim.active) {
      const pt = toWorldPoint(e);
      world.updateAim(pt.x, pt.y);
      world.releaseSlash();
    }
  };

  const onPointerCancel = (e) => {
    if (e.pointerId === activePointerId) {
      activePointerId = null;
      world.cancelAim();
    }
  };

  const pauseActiveRun = () => {
    activePointerId = null;
    if (world.state === 'playing') {
      world.cancelAim();
      audio.setBulletTime(false);
      world.state = 'paused';
      syncOverlays();
      ensureLoop();
    }
  };

  const togglePause = () => {
    audio.unlock();
    if (world.state === 'playing') {
      pauseActiveRun();
    } else if (world.state === 'paused') {
      world.state = 'playing';
      syncOverlays();
      ensureLoop();
    }
  };

  const toggleMute = () => {
    audio.setMuted(!audio.muted);
    if (!audio.muted) audio.unlock();
    els.muteBtn?.classList.toggle('is-muted', audio.muted);
    els.muteBtn?.setAttribute('aria-pressed', String(audio.muted));
  };

  const onStartEndless = () => startMode('endless');
  const onStartDaily = () => startMode('daily');
  const onResume = () => {
    audio.unlock();
    if (world.state === 'paused') {
      world.state = 'playing';
      syncOverlays();
      ensureLoop();
    }
  };
  const onRestart = () => startMode(world.mode);
  const onSwitchDaily = () => startMode(world.mode === 'daily' ? 'endless' : 'daily');
  const onToggleTheme = () => applyTheme(renderer.themeId === 'ink' ? 'paper' : 'ink');

  const onKeyDown = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = String(e.key || '').toLowerCase();
    if (k === 't') {
      onToggleTheme();
    } else if (k === 'm') {
      toggleMute();
    } else if (k === 'p' || k === 'escape') {
      togglePause();
    } else if (k === 'r' && (world.state === 'gameover' || world.state === 'paused')) {
      startMode(world.mode);
    } else if (
      (k === ' ' || k === 'enter') &&
      world.state === 'title' &&
      !e.target?.closest?.('button, a, input, select, textarea, [tabindex]')
    ) {
      e.preventDefault();
      startMode('endless');
    } else if ((k === '1' || k === '2' || k === '3') && world.state === 'blessing') {
      const idx = Number(k) - 1;
      const choice = world.blessingChoices[idx];
      if (choice) handleChooseBlessing(choice.id);
    }
  };

  const onResize = () => {
    renderer.resize(world);
    canvasRect = canvas.getBoundingClientRect();
    if (!isLoopActive()) {
      renderer.render(world);
    }
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      pauseActiveRun();
      syncAudioSuspension();
    } else {
      ensureLoop();
    }
  };

  const onWindowBlur = () => {
    pauseActiveRun();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', finishSlash);
  canvas.addEventListener('pointercancel', onPointerCancel);
  els.startEndless?.addEventListener('click', onStartEndless);
  els.startDaily?.addEventListener('click', onStartDaily);
  els.resumeBtn?.addEventListener('click', onResume);
  els.restartPauseBtn?.addEventListener('click', onRestart);
  els.retryBtn?.addEventListener('click', onRestart);
  els.switchDailyBtn?.addEventListener('click', onSwitchDaily);
  els.themeBtn?.addEventListener('click', onToggleTheme);
  els.muteBtn?.addEventListener('click', toggleMute);
  els.pauseBtn?.addEventListener('click', togglePause);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);

  renderer.resize(world);
  canvasRect = canvas.getBoundingClientRect();
  syncTitleRecords();

  if (urlParams.get('mode') === 'daily') {
    startMode('daily');
  } else if (urlParams.get('play') === '1') {
    startMode('endless');
  }

  function drainAudioEvents() {
    for (const ev of world.drainEvents()) {
      if (ev.type === 'bullet_time') audio.playBulletTimeEnter();
      else if (ev.type === 'perfect_iai') audio.playPerfectIaiGlint();
      else if (ev.type === 'finisher') audio.playFinisher();
      else if (ev.type === 'slash') audio.playSlash(ev);
      else if (ev.type === 'wave') {
        if (ev.boss) audio.playWaveGong();
        else audio.playHyoshigi();
      } else if (ev.type === 'clang') audio.playClang();
      else if (ev.type === 'hurt') audio.playHurt();
    }
  }

  function loop(now) {
    rafId = null;
    if (!isLoopActive()) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001));
    lastTs = now;

    if (world.state === 'playing') {
      world.step(dt);
      if (!world.aim.active || world.player.focus <= 0) {
        audio.setBulletTime(false);
      }
    } else if (world.state === 'title') {
      world.simTime += dt;
      world._stepPetals(dt);
    }

    drainAudioEvents();
    renderer.render(world);
    syncOverlays();
    syncHud();

    if (isLoopActive()) {
      rafId = requestAnimationFrame(loop);
    }
  }

  ensureLoop();

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', finishSlash);
    canvas.removeEventListener('pointercancel', onPointerCancel);
    els.startEndless?.removeEventListener('click', onStartEndless);
    els.startDaily?.removeEventListener('click', onStartDaily);
    els.resumeBtn?.removeEventListener('click', onResume);
    els.restartPauseBtn?.removeEventListener('click', onRestart);
    els.retryBtn?.removeEventListener('click', onRestart);
    els.switchDailyBtn?.removeEventListener('click', onSwitchDaily);
    els.themeBtn?.removeEventListener('click', onToggleTheme);
    els.muteBtn?.removeEventListener('click', toggleMute);
    els.pauseBtn?.removeEventListener('click', togglePause);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('blur', onWindowBlur);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    audio.dispose();
  };

  window.__ISSEN__ = { world, renderer, startMode, destroy };
  return { world, renderer, startMode, destroy };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootIssen, { once: true });
  } else {
    bootIssen();
  }
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    if (/^https?:$/.test(window.location?.protocol || '')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  });
}
