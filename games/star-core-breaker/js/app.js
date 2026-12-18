/**
 * 《星核弹射 · STAR CORE BREAKER》UI 控制器与五声音阶晶体音效合成器
 */
import {
  BREAKER_UPGRADE_MAP,
  BreakerGame,
  OVERDRIVE_COST,
  STARTER_CORES,
  getDailyKey,
} from './engine.js';
import { BreakerRenderer } from './render.js';

export const BREAKER_STORAGE_KEY = 'star_core_breaker_v1';

const CHIME_HZ = [329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.5, 1567.98];

class BreakerAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.lastHitMs = 0;
    this.lastLaserMs = 0;
    this.lastLockMs = 0;
  }

  _ensure() {
    if (this.muted) return null;
    const AC = typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext);
    if (!AC) return null;
    if (!this.ctx) {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.42;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  unlock() { this._ensure(); }

  setMuted(m) {
    this.muted = Boolean(m);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.02);
    }
  }

  _tone(freq, dur, type = 'sine', peak = 0.14, endFreq = freq) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peak, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.onended = () => {
      try { osc.disconnect(); g.disconnect(); } catch { /* ignore */ }
    };
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playHit(combo = 1) {
    const nowMs = performance.now();
    if (nowMs - this.lastHitMs < 28) return;
    this.lastHitMs = nowMs;
    const idx = Math.min(CHIME_HZ.length - 1, Math.floor((combo - 1) / 2) % CHIME_HZ.length);
    const oct = combo > 24 ? 1.5 : 1;
    this._tone(Math.min(2200, CHIME_HZ[idx] * oct), 0.13, 'triangle', 0.11);
  }

  playShatter() {
    this._tone(190, 0.14, 'sine', 0.16, 62);
  }

  playBomb() {
    this._tone(145, 0.34, 'sine', 0.28, 34);
    this._tone(320, 0.2, 'triangle', 0.14, 70);
  }

  playLaser() {
    const nowMs = performance.now();
    if (nowMs - this.lastLaserMs < 42) return;
    this.lastLaserMs = nowMs;
    this._tone(1280, 0.1, 'sawtooth', 0.06, 420);
  }

  playOrb() {
    this._tone(659.25, 0.16, 'sine', 0.14, 987.77);
  }

  playLock() {
    const nowMs = performance.now();
    if (nowMs - this.lastLockMs < 95) return;
    this.lastLockMs = nowMs;
    this._tone(987.77, 0.06, 'sine', 0.055, 1318.5);
  }

  playBreach() {
    this._tone(180, 0.38, 'sawtooth', 0.18, 48);
  }

  playFanfare() {
    const ctx = this._ensure();
    if (!ctx) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      setTimeout(() => this._tone(f, 0.28, 'triangle', 0.13), i * 55);
    });
  }

  dispose() {
    if (this.ctx) {
      try { this.ctx.close().catch(() => {}); } catch { /* ignore */ }
      this.ctx = null;
      this.master = null;
    }
  }
}

export function loadBreakerRecords() {
  const fallback = { bestScore: 0, bestWave: 1, bestCombo: 0, daily: {} };
  try {
    const raw = localStorage.getItem(BREAKER_STORAGE_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw);
    if (!p || typeof p !== 'object') return fallback;
    return {
      bestScore: Math.max(0, Number(p.bestScore) || 0),
      bestWave: Math.max(1, Number(p.bestWave) || 1),
      bestCombo: Math.max(0, Number(p.bestCombo) || 0),
      daily: p.daily && typeof p.daily === 'object' ? p.daily : {},
    };
  } catch {
    return fallback;
  }
}

function saveBreakerRecords(rec) {
  try {
    localStorage.setItem(BREAKER_STORAGE_KEY, JSON.stringify(rec));
  } catch { /* ignore */ }
}

export function mountBreaker({ onOpenClassic, hidePortalLink = false } = {}) {
  const root = document.getElementById('breaker-app');
  const canvas = document.getElementById('bk-canvas');
  if (!root || !canvas) return null;

  const els = {
    backLink: document.getElementById('bk-back'),
    wave: document.getElementById('bk-wave'),
    score: document.getElementById('bk-score'),
    shields: document.getElementById('bk-shields'),
    modeTag: document.getElementById('bk-mode-tag'),
    muteBtn: document.getElementById('bk-mute'),
    classicBtn: document.getElementById('bk-classic-btn'),
    restartBtn: document.getElementById('bk-restart'),
    smartBtn: document.getElementById('bk-smart-btn'),
    odBtn: document.getElementById('bk-overdrive'),
    odFill: document.getElementById('bk-od-fill'),
    odLabel: document.getElementById('bk-od-label'),
    speedBtn: document.getElementById('bk-speed'),
    recallBtn: document.getElementById('bk-recall'),
    tip: document.getElementById('bk-tip'),
    upgrades: document.getElementById('bk-upgrades'),
    titleOverlay: document.getElementById('bk-title'),
    coreBar: document.getElementById('bk-core-bar'),
    coreDesc: document.getElementById('bk-core-desc'),
    titleBest: document.getElementById('bk-title-best'),
    startBtn: document.getElementById('bk-start'),
    dailyBtn: document.getElementById('bk-daily'),
    titleClassicBtn: document.getElementById('bk-title-classic'),
    draftModal: document.getElementById('bk-draft'),
    draftSub: document.getElementById('bk-draft-sub'),
    draftCards: document.getElementById('bk-draft-cards'),
    overModal: document.getElementById('bk-over'),
    overLabel: document.getElementById('bk-over-label'),
    overScore: document.getElementById('bk-over-score'),
    overBest: document.getElementById('bk-over-best'),
    overWave: document.getElementById('bk-over-wave'),
    overCombo: document.getElementById('bk-over-combo'),
    overBalls: document.getElementById('bk-over-balls'),
    overRetry: document.getElementById('bk-over-retry'),
    overTitle: document.getElementById('bk-over-title'),
  };

  if (hidePortalLink && els.backLink) els.backLink.hidden = true;

  const reduceMotion = typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const game = new BreakerGame();
  const renderer = new BreakerRenderer(canvas, { reduceMotion });
  const audio = new BreakerAudio();
  let records = loadBreakerRecords();
  let selectedCoreId = STARTER_CORES[0].id;
  let active = true;
  let rafId = null;
  let lastTs = 0;
  let pointerId = null;
  let savedForRun = false;
  let lastHudKey = '';
  let lastState = 'title';
  let lastLockId = null;

  try {
    if (localStorage.getItem('star_core_breaker_muted') === 'true') {
      audio.setMuted(true);
      els.muteBtn?.classList.add('is-muted');
      els.muteBtn?.setAttribute('aria-pressed', 'true');
    }
  } catch { /* ignore */ }

  // Render live shimmering Wave 1 behind the title overlay
  game.start({ coreId: selectedCoreId, mode: 'endless', seed: 101 });
  game.state = 'title';

  const renderCorePicker = () => {
    if (!els.coreBar) return;
    const btns = STARTER_CORES.map((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `bk-core-pill${c.id === selectedCoreId ? ' is-selected' : ''}`;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(c.id === selectedCoreId));
      b.textContent = c.name;
      b.addEventListener('click', () => {
        selectedCoreId = c.id;
        renderCorePicker();
      });
      return b;
    });
    els.coreBar.replaceChildren(...btns);
    const activeCore = STARTER_CORES.find((c) => c.id === selectedCoreId) || STARTER_CORES[0];
    if (els.coreDesc) els.coreDesc.textContent = activeCore.summary;
  };

  const syncTitleRecords = () => {
    records = loadBreakerRecords();
    if (!els.titleBest) return;
    const parts = [];
    if (records.bestScore > 0) {
      parts.push(`最高 ${records.bestScore.toLocaleString()} · 第 ${records.bestWave} 波 · 最高连击 ×${records.bestCombo}`);
    }
    const today = records.daily[getDailyKey()]?.score || 0;
    if (today > 0) parts.push(`今日最高 ${today.toLocaleString()}`);
    els.titleBest.textContent = parts.length > 0
      ? parts.join('　')
      : '瞄准时不限时 · 激光 / 新星爆破 / 分裂连锁 · 每 3 波三选一强化。';
  };

  const syncUpgrades = () => {
    if (!els.upgrades) return;
    const nodes = [];
    for (const [id, count] of Object.entries(game.upgrades)) {
      const def = BREAKER_UPGRADE_MAP[id];
      if (!def || count <= 0) continue;
      const chip = document.createElement('span');
      chip.className = 'bk-up-pip';
      chip.textContent = count > 1 ? `${def.seal}×${count}` : def.seal;
      chip.title = `${def.name}：${def.desc}`;
      nodes.push(chip);
    }
    els.upgrades.replaceChildren(...nodes);
    els.upgrades.hidden = nodes.length === 0;
  };

  const syncHud = () => {
    const recallNudge = game.state === 'firing' && !game.recalling && game.volleyTime >= 7;
    const key = [
      game.state,
      game.wave,
      game.score,
      game.shields,
      game.ballCount,
      game.overdriveCharge,
      game.overdriveArmed,
      game.speedMult,
      game.autoBoosted,
      game.recalling,
      recallNudge,
      game.bumperLeft,
      game.mode,
    ].join('|');
    if (key === lastHudKey) return;
    lastHudKey = key;

    if (els.wave) {
      els.wave.textContent = game.wave % 10 === 0 ? `第 ${game.wave} 波 · 母舰` : `第 ${game.wave} 波`;
    }
    if (els.score) els.score.textContent = game.score.toLocaleString();
    if (els.modeTag) {
      els.modeTag.hidden = game.mode !== 'daily';
      if (game.mode === 'daily') els.modeTag.textContent = `每日 · ${game.dailyKey.slice(5)}`;
    }
    if (els.shields) {
      const dots = [];
      for (let i = 0; i < Math.max(3, game.shields); i++) {
        const d = document.createElement('span');
        d.className = `bk-shield${i < game.shields ? '' : ' is-lost'}`;
        dots.push(d);
      }
      els.shields.replaceChildren(...dots);
    }
    if (els.smartBtn) {
      els.smartBtn.disabled = game.state !== 'aim';
    }
    if (els.odBtn) {
      const ready = game.isOverdriveReady();
      const pct = Math.min(100, Math.round((game.overdriveCharge / OVERDRIVE_COST) * 100));
      els.odBtn.disabled = !ready || game.state !== 'aim';
      els.odBtn.classList.toggle('is-ready', ready);
      els.odBtn.classList.toggle('is-armed', game.overdriveArmed);
      els.odBtn.setAttribute('aria-pressed', String(game.overdriveArmed));
      if (els.odFill) els.odFill.style.width = `${pct}%`;
      if (els.odLabel) {
        els.odLabel.textContent = game.overdriveArmed
          ? '超载已装填 · 双倍穿刺'
          : ready
          ? '星核超载 · 就绪 (E)'
          : `超载 ${game.overdriveCharge}/${OVERDRIVE_COST}`;
      }
    }
    if (els.speedBtn) {
      els.speedBtn.textContent = `${game.speedMult}×`;
      els.speedBtn.classList.toggle('is-boost', game.speedMult > 1);
    }
    if (els.recallBtn) {
      els.recallBtn.disabled = game.state !== 'firing' || game.recalling;
      els.recallBtn.classList.toggle('is-nudge', recallNudge);
    }
    if (els.tip) {
      if (game.state === 'aim') {
        if (game.wave === 1 && game.guidedTarget) {
          els.tip.textContent = '拖动自动磁吸激光，松手发射，或一键按 Q 智能齐射！';
        } else if (game.hasDangerBlock()) {
          els.tip.textContent = '⚠ 敌块逼近底线！按 Q 智能齐射或优先击碎最下方方块保住护盾。';
        } else if (game.overdriveArmed) {
          els.tip.textContent = '★ 星核超载就绪：本轮全弹双倍伤害并穿透首个目标！';
        } else {
          const nextDraft = 3 - ((game.wave - 1) % 3);
          els.tip.textContent = `星核 ×${game.ballCount} · 再过 ${nextDraft} 波解锁超频三选一 · 拖曳磁吸或按 Q 智能齐射`;
        }
      } else if (game.state === 'firing') {
        if (game.autoBoosted) {
          els.tip.textContent = `⚡ 已自动提速至 ${game.speedMult}× · 可点收回或按空格立刻结束本轮`;
        } else {
          els.tip.textContent = game.bumperLeft > 0
            ? `底线弹板剩余反弹 ${game.bumperLeft} 球 · 可点 ${game.speedMult}× 加速或收回`
            : '弹射中 · 可随时切换倍速或按空格直接收回星核';
        }
      } else {
        els.tip.textContent = '';
      }
    }
  };

  const openDraft = () => {
    if (!els.draftModal || !els.draftCards) return;
    audio.playFanfare();
    if (els.draftSub) els.draftSub.textContent = `抵达第 ${game.wave} 波 · 挑选一项星核超频 (1 / 2 / 3)`;
    const cards = game.draftChoices.map((def, idx) => {
      const stack = game.getUpgrade(def.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bk-draft-card';

      const head = document.createElement('div');
      head.className = 'bk-draft-head';
      const seal = document.createElement('span');
      seal.className = 'bk-draft-seal';
      seal.textContent = def.seal;
      const key = document.createElement('span');
      key.className = 'bk-draft-key';
      key.textContent = `[${idx + 1}]`;
      head.append(seal, key);

      const title = document.createElement('strong');
      title.textContent = stack > 0 ? `${def.name} Lv.${stack + 1}` : def.name;
      const desc = document.createElement('p');
      desc.textContent = def.desc;

      btn.append(head, title, desc);
      btn.addEventListener('click', () => pickUpgrade(def.id));
      return btn;
    });
    els.draftCards.replaceChildren(...cards);
    els.draftModal.hidden = false;
    cards[0]?.focus({ preventScroll: true });
  };

  const pickUpgrade = (id) => {
    audio.unlock();
    if (!game.chooseUpgrade(id)) return;
    if (els.draftModal) els.draftModal.hidden = true;
    audio.playOrb();
    syncUpgrades();
    lastHudKey = '';
    syncHud();
  };

  const openGameOver = () => {
    if (!els.overModal) return;
    let isNewBest = false;
    if (!savedForRun) {
      savedForRun = true;
      if (game.mode === 'daily') {
        const prev = records.daily[game.dailyKey]?.score || 0;
        if (game.score > prev) {
          records.daily[game.dailyKey] = { score: game.score, wave: game.wave };
          isNewBest = true;
        }
      } else {
        if (game.score > records.bestScore) {
          records.bestScore = game.score;
          isNewBest = true;
        }
        records.bestWave = Math.max(records.bestWave, game.wave);
        records.bestCombo = Math.max(records.bestCombo, game.maxCombo);
      }
      saveBreakerRecords(records);
      syncTitleRecords();
    }
    if (els.overLabel) {
      els.overLabel.textContent = game.mode === 'daily' ? `每日同局 · ${game.dailyKey}` : '星核弹射 · 结算';
    }
    if (els.overScore) els.overScore.textContent = game.score.toLocaleString();
    if (els.overBest) els.overBest.hidden = !isNewBest;
    if (els.overWave) els.overWave.textContent = `第 ${game.wave} 波`;
    if (els.overCombo) els.overCombo.textContent = `×${game.maxCombo}`;
    if (els.overBalls) els.overBalls.textContent = `×${game.ballCount}`;
    els.overModal.hidden = false;
    els.overRetry?.focus({ preventScroll: true });
  };

  const startRun = (mode = 'endless') => {
    audio.unlock();
    savedForRun = false;
    if (els.titleOverlay) els.titleOverlay.hidden = true;
    if (els.draftModal) els.draftModal.hidden = true;
    if (els.overModal) els.overModal.hidden = true;
    renderer.clearFx();
    game.start({ coreId: selectedCoreId, mode, dailyKey: getDailyKey() });
    game.drainEvents();
    renderer.resize();
    syncUpgrades();
    lastHudKey = '';
    lastState = game.state;
    lastLockId = null;
    syncHud();
  };

  const toTitle = () => {
    if (els.draftModal) els.draftModal.hidden = true;
    if (els.overModal) els.overModal.hidden = true;
    if (els.titleOverlay) els.titleOverlay.hidden = false;
    game.start({ coreId: selectedCoreId, mode: 'endless', seed: 101 });
    game.state = 'title';
    game.drainEvents();
    renderer.clearFx();
    syncTitleRecords();
    lastHudKey = '';
    lastState = 'title';
    lastLockId = null;
    syncHud();
  };

  const handleEvents = (events) => {
    for (const ev of events) {
      if (ev.type === 'hit') audio.playHit(ev.combo);
      else if (ev.type === 'shatter') audio.playShatter();
      else if (ev.type === 'bomb') audio.playBomb();
      else if (ev.type === 'laser' || ev.type === 'orbital') audio.playLaser();
      else if (ev.type === 'orb') audio.playOrb();
      else if (ev.type === 'breach') audio.playBreach();
      else if (ev.type === 'boss_kill' || ev.type === 'all_clear') audio.playFanfare();
    }
  };

  const loop = (now) => {
    rafId = null;
    if (!active) return;
    const dt = lastTs ? Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001)) : 0.016;
    lastTs = now;

    if (game.state !== 'title') {
      game.step(dt);
      const evs = game.drainEvents();
      if (evs.length > 0) {
        renderer.pushEvents(evs);
        handleEvents(evs);
      }
      if (game.state !== lastState) {
        lastState = game.state;
        if (game.state === 'draft') openDraft();
        else if (game.state === 'gameover') openGameOver();
      }
    }
    renderer.step(dt);
    const previewPts = game.state === 'aim' ? game.computeAimPreview(game.aimAngle) : null;
    renderer.render(game, previewPts);
    syncHud();
    rafId = requestAnimationFrame(loop);
  };

  const show = () => {
    active = true;
    root.hidden = false;
    renderer.resize();
    if (rafId === null) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  };

  const hide = () => {
    active = false;
    root.hidden = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const updateAimFromPointer = (clientX, clientY) => {
    const p = renderer.clientToBoard(clientX, clientY);
    game.setAimPoint(p.x, p.y);
    const nextLockId = game.lockedTarget ? game.lockedTarget.id : null;
    if (nextLockId !== null && nextLockId !== lastLockId) {
      audio.playLock();
    }
    lastLockId = nextLockId;
  };

  const previewSmartAim = () => {
    if (!active || game.state !== 'aim') return null;
    const best = game.findBestAimAngle();
    game.aimAngle = best.angle;
    game.lockedTarget = best.targetPos
      ? { id: -1, kind: best.targetKind, x: best.targetPos.x, y: best.targetPos.y, angle: best.angle }
      : null;
    lastLockId = game.lockedTarget ? game.lockedTarget.id : null;
    return best;
  };

  const fireSmartSalvo = () => {
    if (!active || game.state !== 'aim') return false;
    audio.unlock();
    const best = game.findBestAimAngle();
    game.aimAngle = best.angle;
    if (best.targetPos) {
      renderer.pushEvents([{
        type: 'smart_lock',
        x: best.targetPos.x,
        y: best.targetPos.y,
        kind: best.targetKind,
      }]);
      audio.playLock();
    }
    lastLockId = null;
    game.fire(best.angle);
    lastHudKey = '';
    syncHud();
    return true;
  };

  const onPointerDown = (e) => {
    if (!active || game.state !== 'aim' || e.button > 0) return;
    audio.unlock();
    pointerId = e.pointerId;
    canvas.setPointerCapture?.(e.pointerId);
    updateAimFromPointer(e.clientX, e.clientY);
  };

  const onPointerMove = (e) => {
    if (!active || game.state !== 'aim') return;
    if (e.pointerType === 'touch' && pointerId !== e.pointerId) return;
    updateAimFromPointer(e.clientX, e.clientY);
  };

  const onPointerUp = (e) => {
    if (!active || game.state !== 'aim') return;
    if (pointerId !== null && pointerId !== e.pointerId) return;
    pointerId = null;
    updateAimFromPointer(e.clientX, e.clientY);
    lastLockId = null;
    game.fire(game.aimAngle);
    lastHudKey = '';
    syncHud();
  };

  const onToggleMute = () => {
    audio.setMuted(!audio.muted);
    els.muteBtn?.classList.toggle('is-muted', audio.muted);
    els.muteBtn?.setAttribute('aria-pressed', String(audio.muted));
    try { localStorage.setItem('star_core_breaker_muted', String(audio.muted)); } catch { /* ignore */ }
  };

  const onKeyDown = (e) => {
    if (!active || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = String(e.key || '').toLowerCase();
    if (game.state === 'draft' && (k === '1' || k === '2' || k === '3')) {
      const def = game.draftChoices[Number(k) - 1];
      if (def) pickUpgrade(def.id);
    } else if (game.state === 'aim') {
      if (k === 'q') {
        e.preventDefault();
        fireSmartSalvo();
      } else if (k === 'e') {
        game.toggleOverdrive();
        lastHudKey = '';
        syncHud();
      } else if (k === 'v') {
        game.cycleSpeed();
        lastHudKey = '';
        syncHud();
      } else if (k === 'arrowleft' || k === 'a') {
        game.setAimAngle(game.aimAngle - 0.08);
        lastLockId = null;
      } else if (k === 'arrowright' || k === 'd') {
        game.setAimAngle(game.aimAngle + 0.08);
        lastLockId = null;
      } else if (k === ' ' || k === 'enter') {
        if (!e.target?.closest?.('button, a')) {
          e.preventDefault();
          lastLockId = null;
          game.fire(game.aimAngle);
        }
      }
    } else if (game.state === 'firing') {
      if (k === ' ' || k === 's') {
        e.preventDefault();
        game.recall();
      } else if (k === 'v') {
        game.cycleSpeed();
      }
    } else if (game.state === 'gameover' && k === 'r') {
      startRun(game.mode);
    }
    if (k === 'm') onToggleMute();
  };

  const onResize = () => {
    if (active) renderer.resize();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', () => { pointerId = null; });
  els.startBtn?.addEventListener('click', () => startRun('endless'));
  els.dailyBtn?.addEventListener('click', () => startRun('daily'));
  els.restartBtn?.addEventListener('click', () => startRun(game.mode));
  els.overRetry?.addEventListener('click', () => startRun(game.mode));
  els.overTitle?.addEventListener('click', toTitle);
  els.smartBtn?.addEventListener('pointerenter', previewSmartAim);
  els.smartBtn?.addEventListener('focus', previewSmartAim);
  els.smartBtn?.addEventListener('click', fireSmartSalvo);
  els.odBtn?.addEventListener('click', () => {
    audio.unlock();
    if (game.toggleOverdrive()) audio.playOrb();
    lastHudKey = '';
    syncHud();
  });
  els.speedBtn?.addEventListener('click', () => {
    game.cycleSpeed();
    lastHudKey = '';
    syncHud();
  });
  els.recallBtn?.addEventListener('click', () => {
    game.recall();
    lastHudKey = '';
    syncHud();
  });
  els.muteBtn?.addEventListener('click', onToggleMute);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);

  renderCorePicker();
  syncTitleRecords();
  syncHud();
  show();

  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location?.search || '') : null;
  if (params?.get('mode') === 'daily') {
    startRun('daily');
  }

  return {
    game,
    renderer,
    show,
    hide,
    startRun,
    toTitle,
    fireSmartSalvo,
    destroy() {
      hide();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      audio.dispose();
    },
  };
}

if (typeof document !== 'undefined') {
  const app = mountBreaker();
  if (app && typeof window !== 'undefined') {
    window.__STAR_CORE_BREAKER__ = app;
  }
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    if (/^https?:$/.test(window.location?.protocol || '')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  });
}
