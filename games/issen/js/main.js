import { IssenAudio } from './audio.js';
import { BLESSING_MAP, getDailyDateKey } from './constants.js';
import { IssenWorld } from './engine.js';
import { IssenRenderer } from './render.js';

const STORAGE_KEY = 'issen_records_v1';
const THEME_KEY = 'issen_theme';

function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : { bestScore: 0, bestWave: 1, bestCombo: 0, daily: {} };
  } catch {
    return { bestScore: 0, bestWave: 1, bestCombo: 0, daily: {} };
  }
}

function saveRecords(rec) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {
    // ignore private browsing storage failures
  }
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
  let lastHudKey = '';
  let lastState = '';
  let recordUpdatedForRun = false;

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
  if (qTheme === 'paper' || qTheme === 'ink') {
    applyTheme(qTheme, false);
  } else {
    applyTheme(savedTheme, false);
  }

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

  const startMode = (mode) => {
    recordUpdatedForRun = false;
    activePointerId = null;
    renderer.resize(world);
    world.startRun({ mode, dailyKey: getDailyDateKey() });
    syncOverlays();
    syncHud();
  };

  const syncBlessingCards = () => {
    if (!els.blessingCards) return;
    els.blessingCards.innerHTML = '';
    world.blessingChoices.forEach((b, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'blessing-card';
      btn.dataset.blessingId = b.id;

      const cur = world.getBlessing(b.id);
      const stackTag = cur > 0 ? ' II' : '';

      btn.innerHTML = `
        <div class="blessing-head">
          <span class="blessing-seal">${b.seal}</span>
          <span class="blessing-key">[${idx + 1}]</span>
        </div>
        <strong class="blessing-name">${b.name}${stackTag}</strong>
        <p class="blessing-desc">${b.desc}</p>
      `;
      btn.addEventListener('click', () => {
        world.chooseBlessing(b.id);
        syncOverlays();
        syncHud();
      });
      els.blessingCards.appendChild(btn);
    });
  };

  const syncOverlays = () => {
    if (world.state === lastState) return;
    lastState = world.state;

    els.titleOverlay?.classList.toggle('is-hidden', world.state !== 'title');
    els.blessingOverlay?.classList.toggle('is-hidden', world.state !== 'blessing');
    els.blessingOverlay?.setAttribute('aria-hidden', String(world.state !== 'blessing'));
    els.pauseOverlay?.classList.toggle('is-hidden', world.state !== 'paused');
    els.pauseOverlay?.setAttribute('aria-hidden', String(world.state !== 'paused'));
    els.gameoverOverlay?.classList.toggle('is-hidden', world.state !== 'gameover');
    els.gameoverOverlay?.setAttribute('aria-hidden', String(world.state !== 'gameover'));

    if (world.state === 'blessing') {
      syncBlessingCards();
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
    }
  };

  const syncHud = () => {
    const bList = Object.entries(world.blessings)
      .filter(([, count]) => count > 0)
      .map(([id, c]) => `${id}:${c}`)
      .join(',');
    const key = `${world.player.hp}/${world.player.maxHp}|${world.wave}|${world.score}|${world.combo}|${bList}`;
    if (key !== lastHudKey) {
      lastHudKey = key;
      if (els.hearts) {
        els.hearts.innerHTML = '';
        for (let i = 0; i < world.player.maxHp; i++) {
          const s = document.createElement('span');
          s.className = `hp-seal${i < world.player.hp ? '' : ' is-lost'}`;
          els.hearts.appendChild(s);
        }
      }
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
      if (els.blessings) {
        els.blessings.innerHTML = '';
        for (const [id] of Object.entries(world.blessings)) {
          const def = BLESSING_MAP[id];
          if (!def) continue;
          const pip = document.createElement('span');
          pip.className = 'blessing-pip';
          pip.textContent = def.seal;
          pip.title = `${def.name}：${def.desc}`;
          els.blessings.appendChild(pip);
        }
      }
    }

    if (els.banner) {
      if (world.waveBannerTimer > 0 && world.state === 'playing') {
        const isBoss = world.wave % 5 === 0;
        els.banner.textContent = isBoss
          ? `第 ${world.wave} 阵 · 机巧鬼面现身`
          : world.mode === 'daily' && world.wave === 1
          ? `每日一闪 · ${world.dailyKey}`
          : `第 ${world.wave} 阵`;
        els.banner.classList.remove('is-hidden');
      } else {
        els.banner.classList.add('is-hidden');
      }
    }
  };

  // Input Bindings (supports drawing directly from open title courtyard!)
  const toWorldPoint = (e) => {
    const rect = canvas.getBoundingClientRect();
    return renderer.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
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
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!world.aim.active || e.pointerId !== activePointerId) return;
    const pt = toWorldPoint(e);
    world.updateAim(pt.x, pt.y);
  });

  const finishSlash = (e) => {
    if (e.pointerId !== activePointerId) return;
    activePointerId = null;
    if (world.aim.active) {
      const pt = toWorldPoint(e);
      world.updateAim(pt.x, pt.y);
      world.releaseSlash();
    }
  };

  canvas.addEventListener('pointerup', finishSlash);
  canvas.addEventListener('pointercancel', (e) => {
    if (e.pointerId === activePointerId) {
      activePointerId = null;
      world.cancelAim();
    }
  });

  els.startEndless?.addEventListener('click', () => startMode('endless'));
  els.startDaily?.addEventListener('click', () => startMode('daily'));
  els.resumeBtn?.addEventListener('click', () => {
    if (world.state === 'paused') {
      world.state = 'playing';
      syncOverlays();
    }
  });
  els.restartPauseBtn?.addEventListener('click', () => startMode(world.mode));
  els.retryBtn?.addEventListener('click', () => startMode(world.mode));
  els.switchDailyBtn?.addEventListener('click', () => startMode(world.mode === 'daily' ? 'endless' : 'daily'));

  els.themeBtn?.addEventListener('click', () => {
    applyTheme(renderer.themeId === 'ink' ? 'paper' : 'ink');
  });

  const toggleMute = () => {
    audio.setMuted(!audio.muted);
    els.muteBtn?.classList.toggle('is-muted', audio.muted);
    els.muteBtn?.setAttribute('aria-pressed', String(audio.muted));
  };

  els.muteBtn?.addEventListener('click', toggleMute);

  els.pauseBtn?.addEventListener('click', () => {
    if (world.state === 'playing') {
      world.cancelAim();
      audio.setBulletTime(false);
      world.state = 'paused';
      syncOverlays();
    } else if (world.state === 'paused') {
      world.state = 'playing';
      syncOverlays();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = String(e.key || '').toLowerCase();
    if (k === 't') {
      applyTheme(renderer.themeId === 'ink' ? 'paper' : 'ink');
    } else if (k === 'm') {
      toggleMute();
    } else if (k === 'p' || k === 'escape') {
      if (world.state === 'playing') {
        world.cancelAim();
        audio.setBulletTime(false);
        world.state = 'paused';
        syncOverlays();
      } else if (world.state === 'paused') {
        world.state = 'playing';
        syncOverlays();
      }
    } else if (k === 'r' && (world.state === 'gameover' || world.state === 'paused')) {
      startMode(world.mode);
    } else if ((k === ' ' || k === 'enter') && world.state === 'title') {
      e.preventDefault();
      startMode('endless');
    } else if ((k === '1' || k === '2' || k === '3') && world.state === 'blessing') {
      const idx = Number(k) - 1;
      const choice = world.blessingChoices[idx];
      if (choice) {
        world.chooseBlessing(choice.id);
        syncOverlays();
        syncHud();
      }
    }
  });

  window.addEventListener('resize', () => renderer.resize(world));
  renderer.resize(world);
  syncTitleRecords();

  if (urlParams.get('mode') === 'daily') {
    startMode('daily');
  } else if (urlParams.get('play') === '1') {
    startMode('endless');
  }

  let lastTs = performance.now();
  const loop = (now) => {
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
    } else {
      audio.setBulletTime(false);
    }

    for (const ev of world.drainEvents()) {
      if (ev.type === 'bullet_time') audio.playBulletTimeEnter();
      else if (ev.type === 'perfect_iai') audio.playPerfectIaiGlint();
      else if (ev.type === 'finisher') audio.playFinisher();
      else if (ev.type === 'slash') audio.playSlash(ev);
      else if (ev.type === 'wave') {
        if (ev.boss) audio.playWaveGong();
        else audio.playHyoshigi();
      }
      else if (ev.type === 'clang') audio.playClang();
      else if (ev.type === 'hurt') audio.playHurt();
    }

    renderer.render(world);
    syncOverlays();
    syncHud();
    requestAnimationFrame(loop);
  };

  requestAnimationFrame(loop);

  window.__ISSEN__ = { world, renderer, startMode };
  return { world, renderer, startMode };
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
      navigator.serviceWorker.register('./sw.js');
    }
  });
}
