import { gameStorage } from '../../../shared/game-storage.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { celebrate } from '../../../shared/celebrate.js';
/**
 * 《星环幸存者 · ORBIT SURVIVOR》UI 控制器、主循环与触控/键盘输入
 * - 支持桌面 WASD / 方向键 与 任意位置按住拖拽浮动虚拟摇杆
 * - 升级快捷键 1 / 2 / 3，暂停 P / Esc，静音 M
 * - 本地持久化 orbit_survivor_v1，严禁使用 innerHTML
 */

import {
  MAX_WEAPON_LEVEL,
  PASSIVES,
  SHIPS,
  SPRINT_DURATION,
  SurvivorEngine,
  WEAPON_MAP,
  WEAPONS,
} from './engine.js';
import { SurvivorRenderer } from './render.js';
import { SurvivorAudio } from './audio.js';

export const STORAGE_KEY = 'orbit_survivor_v1';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_PATHS = Object.freeze({
  blades: 'M12 2a10 10 0 1 0 10 10M12 6l4 4-4 2-4-2 4-4zm6 6-4 4-2-4 2-4 4 4zm-6 6-4-4 4-2 4 2-4 4zm-6-6 4-4 2 4-2 4-4-4z',
  arc: 'M13 2 4 14h6l-1 8 9-12h-6l1-8z',
  missiles: 'M19 5 9 15l-4 1 1-4L16 2l3 3zm-8 10-3 3m-1-5-3 3m8-1-3 3',
  nova: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 12m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0M12 2v2m0 16v2M2 12h2m16 0h2',
  lance: 'M12 2v16m-4-6 4 6 4-6M6 21h12',
  drone: 'M12 5l6 3.5v7L12 19l-6-3.5v-7L12 5zm0 4v6m-3-3h6',
  magnet: 'M6 4v8a6 6 0 0 0 12 0V4h-3.5v8a2.5 2.5 0 0 1-5 0V4H6z',
  armor: 'M12 3 5 6v6c0 4.5 3 8 7 9 4-1 7-4.5 7-9V6l-7-3zm0 5v8m-4-4h8',
  cooldown: 'M12 6v6l4 2m6-2a10 10 0 1 1-3-7.1',
  engine: 'M5 12h9m0 0-4-4m4 4-4 4m8-10v12',
  fury: 'M12 2l2.8 6.2L21 9l-4.8 4.4L17.5 20 12 16.6 6.5 20l1.3-6.6L3 9l6.2-.8L12 2z',
});

export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function loadRecords() {
  const fallback = { bestTime: 0, bestKills: 0, bestLevel: 1, wins: 0 };
  const storage = gameStorage();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      bestTime: Number.isFinite(parsed.bestTime) ? parsed.bestTime : 0,
      bestKills: Number.isFinite(parsed.bestKills) ? parsed.bestKills : 0,
      bestLevel: Number.isFinite(parsed.bestLevel) ? parsed.bestLevel : 1,
      wins: Number.isFinite(parsed.wins) ? parsed.wins : 0,
    };
  } catch {
    return fallback;
  }
}

export function saveRecords(records) {
  const storage = gameStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({
      bestTime: Math.max(0, Math.floor(records.bestTime || 0)),
      bestKills: Math.max(0, Math.floor(records.bestKills || 0)),
      bestLevel: Math.max(1, Math.floor(records.bestLevel || 1)),
      wins: Math.max(0, Math.floor(records.wins || 0)),
    }));
  } catch {
    /* ignore quota errors */
  }
}

function createGlyphSvg(iconName, strokeColor, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', strokeColor || '#38bdf8');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICON_PATHS[iconName] || ICON_PATHS.blades);
  svg.appendChild(path);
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

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function bootstrap() {
  const screenAwake = new ScreenAwake();
  const canvas = document.getElementById('sv-canvas');
  if (!canvas) return;

  const ui = {
    hud: document.getElementById('sv-hud'),
    loadout: document.getElementById('sv-loadout'),
    hpWrap: document.querySelector('.sv-hp-wrap'),
    hpFill: document.getElementById('sv-hp-fill'),
    hpText: document.getElementById('sv-hp-text'),
    clock: document.getElementById('sv-clock'),
    modePill: document.getElementById('sv-mode-pill'),
    kills: document.getElementById('sv-kills'),
    muteBtn: document.getElementById('sv-mute'),
    titleMuteBtn: document.getElementById('sv-title-mute'),
    pauseBtn: document.getElementById('sv-pause-btn'),
    lvBadge: document.getElementById('sv-lv-badge'),
    xpFill: document.getElementById('sv-xp-fill'),
    bossBar: document.getElementById('sv-boss-bar'),
    bossName: document.getElementById('sv-boss-name'),
    bossHpText: document.getElementById('sv-boss-hp-text'),
    bossFill: document.getElementById('sv-boss-fill'),
    bossAlert: document.getElementById('sv-boss-alert'),
    alertName: document.getElementById('sv-alert-name'),
    alertSub: document.getElementById('sv-alert-sub'),
    jackpot: document.getElementById('sv-jackpot'),
    jackpotList: document.getElementById('sv-jackpot-list'),
    weaponChips: document.getElementById('sv-weapon-chips'),
    passiveChips: document.getElementById('sv-passive-chips'),

    titleOverlay: document.getElementById('sv-title'),
    shipGrid: document.getElementById('sv-ship-grid'),
    modeGroup: document.getElementById('sv-mode-group'),
    startBtn: document.getElementById('sv-start-btn'),
    titleRecords: document.getElementById('sv-title-records'),

    levelUpDialog: document.getElementById('sv-levelup'),
    lvSub: document.getElementById('sv-lv-sub'),
    lvTitle: document.getElementById('sv-lv-title'),
    upgradeGrid: document.getElementById('sv-upgrade-grid'),

    pauseDialog: document.getElementById('sv-pause'),
    pauseStats: document.getElementById('sv-pause-stats'),
    resumeBtn: document.getElementById('sv-resume-btn'),
    pauseRestartBtn: document.getElementById('sv-pause-restart'),
    pauseTitleBtn: document.getElementById('sv-pause-title-btn'),

    endDialog: document.getElementById('sv-end'),
    endEyebrow: document.getElementById('sv-end-eyebrow'),
    endTitle: document.getElementById('sv-end-title'),
    endTime: document.getElementById('sv-end-time'),
    endNewBest: document.getElementById('sv-end-newbest'),
    endStats: document.getElementById('sv-end-stats'),
    endWeapons: document.getElementById('sv-end-weapons'),
    continueEndlessBtn: document.getElementById('sv-continue-endless'),
    retryBtn: document.getElementById('sv-retry-btn'),
    backTitleBtn: document.getElementById('sv-back-title-btn'),
  };

  const engine = new SurvivorEngine();
  const renderer = new SurvivorRenderer(canvas);
  const audio = new SurvivorAudio();

  const params = new URLSearchParams(window.location.search);
  let selectedShipId = SHIPS[0].id;
  let selectedMode = params.get('mode') === 'endless' ? 'endless' : 'sprint';
  let records = loadRecords();
  let lastLoadoutSig = '';
  let lastJackpotRef = null;
  let endCommitted = false;

  const keys = new Set();
  const stick = {
    active: false,
    pointerId: null,
    originX: 0,
    originY: 0,
    knobX: 0,
    knobY: 0,
    maxR: 54,
    vx: 0,
    vy: 0,
  };

  function syncCanvasSize() {
    const w = window.innerWidth || 800;
    const h = window.innerHeight || 600;
    renderer.resize(w, h, window.devicePixelRatio || 1);
    engine.setViewportSize(w, h);
  }

  function updateMuteUi() {
    const muted = audio.isMuted();
    for (const btn of [ui.muteBtn, ui.titleMuteBtn]) {
      if (!btn) continue;
      btn.setAttribute('aria-pressed', String(muted));
      btn.classList.toggle('is-muted', muted);
      btn.textContent = muted ? '✕' : '♪';
    }
  }

  function renderTitleRecords() {
    const items = [
      `最长生存 ${formatClock(records.bestTime)}`,
      `最高击毁 ${records.bestKills}`,
      `最高等级 LV ${records.bestLevel}`,
      `极速通关 ${records.wins} 次`,
    ];
    const nodes = items.map((txt) => createEl('span', '', txt));
    ui.titleRecords.replaceChildren(...nodes);
  }

  function renderShipSelector() {
    const cards = SHIPS.map((ship) => {
      const btn = createEl('button', 'sv-ship-card');
      btn.type = 'button';
      btn.dataset.shipId = ship.id;
      btn.style.setProperty('--hull', ship.accent);
      btn.setAttribute('role', 'radio');
      const selected = ship.id === selectedShipId;
      btn.setAttribute('aria-checked', String(selected));
      btn.classList.toggle('is-selected', selected);

      const head = createEl('div', 'sv-ship-head');
      const name = createEl('span', 'sv-ship-name', ship.name);
      const weapon = WEAPON_MAP[ship.starterWeapon];
      const badge = createEl('span', 'sv-ship-badge', weapon ? weapon.name : '');
      head.append(name, badge);
      name.prepend(createGlyphSvg(weapon.icon, ship.accent, 'sv-ship-icon'));

      const trait = createEl('span', 'sv-ship-trait', ship.trait.replace(weapon.name + ' · ', ''));
      btn.append(head, trait);
      btn.addEventListener('click', () => {
        audio.unlock();
        selectedShipId = ship.id;
        renderShipSelector();
      });
      return btn;
    });
    ui.shipGrid.replaceChildren(...cards);
    const ship = SHIPS.find(item => item.id === selectedShipId);
    const weapon = WEAPON_MAP[ship.starterWeapon];
    renderer.drawShipPreview(document.getElementById('sv-preview'), ship);
    document.getElementById('sv-spec').textContent = '生命 ' + ship.stats.maxHp + '  ·  移速 ' + ship.stats.speed + '  ·  拾取半径 ' + ship.stats.magnetRadius;
    document.getElementById('sv-evolution').textContent = weapon.name + ' → ' + weapon.evolvedName;
  }

  function syncModeButtons() {
    const buttons = ui.modeGroup.querySelectorAll('.sv-mode-btn');
    for (const btn of buttons) {
      const active = btn.dataset.mode === selectedMode;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-checked', String(active));
    }
  }

  function updateInputVector() {
    let ix = 0;
    let iy = 0;
    if (stick.active) {
      ix = stick.vx;
      iy = stick.vy;
    } else {
      if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) iy -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) iy += 1;
    }
    engine.setInput(ix, iy);
  }

  function releaseStick() {
    stick.active = false;
    stick.pointerId = null;
    stick.vx = 0;
    stick.vy = 0;
    updateInputVector();
  }

  function startRun() {
    audio.unlock();
    keys.clear();
    releaseStick();
    closeDialogSafe(ui.levelUpDialog);
    closeDialogSafe(ui.pauseDialog);
    closeDialogSafe(ui.endDialog);

    endCommitted = false;
    lastLoadoutSig = '';
    lastJackpotRef = null;
    ui.titleOverlay.hidden = true;
    ui.hud.hidden = false;
    ui.loadout.hidden = false;

    engine.start({ shipId: selectedShipId, mode: selectedMode, seed: Date.now() ^ (Math.random() * 0xffffffff) });
    syncCanvasSize();
    syncHud(engine.getSnapshot());
  }

  function returnToTitle() {
    releaseStick();
    keys.clear();
    closeDialogSafe(ui.levelUpDialog);
    closeDialogSafe(ui.pauseDialog);
    closeDialogSafe(ui.endDialog);
    engine.state = 'title';
    ui.hud.hidden = true;
    ui.loadout.hidden = true;
    ui.titleOverlay.hidden = false;
    renderTitleRecords();
    ui.startBtn.focus();
  }

  function openLevelUpModal() {
    releaseStick();
    const choices = engine.upgradeChoices;
    ui.lvSub.textContent = `LEVEL ${engine.player.level} · 三选一超频装配`;
    const hasEvo = choices.some((c) => c.isEvolution);
    ui.lvTitle.textContent = hasEvo ? '★ 终极武装进化就绪' : '选择一项星环强化';

    const cards = choices.map((choice, idx) => {
      const card = createEl('button', 'sv-up-card');
      card.type = 'button';
      if (choice.isEvolution) card.classList.add('is-evolution');
      if (idx === 0) card.autofocus = true;

      const head = createEl('div', 'sv-up-head');
      const iconBox = createEl('div', 'sv-up-icon');
      iconBox.appendChild(createGlyphSvg(choice.icon, choice.accent));

      const meta = createEl('div', 'sv-up-meta');
      const lvTag = choice.isEvolution
        ? '★进化'
        : choice.kind === 'overdrive'
          ? '超频'
          : choice.isNew
            ? 'NEW · Lv.1'
            : `Lv.${choice.currentLevel} → Lv.${choice.nextLevel}`;
      meta.append(
        createEl('span', 'sv-up-tag', lvTag),
        createEl('span', 'sv-up-key', String(idx + 1))
      );
      head.append(iconBox, meta);

      const titleRow = createEl('div', 'sv-up-title-row');
      titleRow.append(
        createEl('strong', 'sv-up-name', choice.isEvolution ? `★ ${choice.name}` : choice.name),
        createEl('span', 'sv-up-sub', choice.kind === 'weapon' && !choice.isEvolution
          ? '再升 ' + (MAX_WEAPON_LEVEL - choice.nextLevel) + ' 级 → ' + WEAPON_MAP[choice.targetId].evolvedName
          : choice.subName)
      );

      const desc = createEl('p', 'sv-up-desc', choice.desc);
      card.append(head, titleRow, desc);

      card.addEventListener('click', () => chooseUpgradeByIndex(idx));
      return card;
    });

    const reroll = document.getElementById('sv-reroll');
    reroll.hidden = !engine.rerollPool().length;
    reroll.onclick = () => {
      if (engine.rerollUpgrades()) openLevelUpModal();
    };
    ui.upgradeGrid.replaceChildren(...cards);
    openDialogSafe(ui.levelUpDialog);
    if (cards[0]) cards[0].focus();
  }

  function chooseUpgradeByIndex(idx) {
    if (engine.state !== 'levelup') return;
    const choice = engine.upgradeChoices[idx];
    if (!choice) return;
    audio.unlock();
    if (engine.pickUpgrade(choice.id)) {
      closeDialogSafe(ui.levelUpDialog);
      syncHud(engine.getSnapshot());
    }
  }

  function openPauseModal() {
    releaseStick();
    const cells = [
      ['生存时长', formatClock(engine.elapsed)],
      ['击毁敌机', String(engine.kills)],
      ['当前等级', `LV ${engine.player.level}`],
    ].map(([label, val]) => {
      const cell = createEl('div', 'sv-stat-cell');
      cell.append(createEl('span', '', label), createEl('strong', '', val));
      return cell;
    });
    ui.pauseStats.replaceChildren(...cells);
    openDialogSafe(ui.pauseDialog);
  }

  function commitRecords(isVictory) {
    if (endCommitted && !isVictory) return false;
    const prevBestTime = records.bestTime;
    const prevBestKills = records.bestKills;
    const prevBestLevel = records.bestLevel;
    const curTime = Math.floor(engine.elapsed);
    let isNewBest = false;

    if (curTime > prevBestTime) {
      records.bestTime = curTime;
      isNewBest = true;
    }
    if (engine.kills > prevBestKills) {
      records.bestKills = engine.kills;
      isNewBest = true;
    }
    if (engine.player.level > prevBestLevel) {
      records.bestLevel = engine.player.level;
    }
    if (isVictory && !endCommitted) {
      records.wins += 1;
    }
    endCommitted = true;
    saveRecords(records);
    return isNewBest;
  }

  function openEndModal(isVictory) {
    releaseStick();
    const isNewBest = commitRecords(isVictory);
    ui.endEyebrow.textContent = isVictory ? '3-MIN SPRINT CLEAR · 极速通关' : 'MISSION TERMINATED · 战机坠毁';
    ui.endTitle.textContent = isVictory ? '★ 星环突围成功' : '航程终结';
    ui.endTime.textContent = formatClock(engine.elapsed);
    ui.endNewBest.hidden = !isNewBest;
    ui.continueEndlessBtn.hidden = !isVictory;
    ui.retryBtn.className = isVictory ? 'sv-secondary-btn' : 'sv-primary-btn';

    const cells = [
      ['击毁敌机', String(engine.kills)],
      ['最终等级', `LV ${engine.player.level}`],
      ['击败首领', String(engine.bossesDefeated)],
    ].map(([label, val]) => {
      const cell = createEl('div', 'sv-stat-cell');
      cell.append(createEl('span', '', label), createEl('strong', '', val));
      return cell;
    });
    ui.endStats.replaceChildren(...cells);

    const chips = [];
    for (const w of WEAPONS) {
      const lv = engine.getWeaponLevel(w.id);
      if (lv <= 0) continue;
      const evolved = lv >= MAX_WEAPON_LEVEL;
      const chip = createEl('span', evolved ? 'sv-chip is-evolved' : 'sv-chip');
      chip.append(
        createGlyphSvg(w.icon, evolved ? '#fde68a' : w.accent, 'sv-chip-svg'),
        createEl('span', '', evolved ? w.evolvedName : w.name),
        createEl('span', 'sv-chip-lv', evolved ? '★进化' : `Lv.${lv}`)
      );
      chips.push(chip);
    }
    ui.endWeapons.replaceChildren(...chips);

    openDialogSafe(ui.endDialog);
    if (isVictory) ui.continueEndlessBtn.focus();
    else ui.retryBtn.focus();
  }

  function syncLoadoutChips(snap) {
    const sig = JSON.stringify([snap.weapons, snap.passives]);
    if (sig === lastLoadoutSig) return;
    lastLoadoutSig = sig;

    const wNodes = [];
    for (const w of WEAPONS) {
      const lv = snap.weapons[w.id] || 0;
      if (lv <= 0) continue;
      const evolved = lv >= MAX_WEAPON_LEVEL;
      const chip = createEl('span', evolved ? 'sv-chip is-evolved' : 'sv-chip');
      chip.append(
        createGlyphSvg(w.icon, evolved ? '#fde68a' : w.accent, 'sv-chip-svg'),
        createEl('span', '', evolved ? w.evolvedName : w.name),
        createEl('span', 'sv-chip-lv', evolved ? '★进化' : `Lv.${lv}`)
      );
      wNodes.push(chip);
    }
    ui.weaponChips.replaceChildren(...wNodes);

    const pNodes = [];
    for (const p of PASSIVES) {
      const lv = snap.passives[p.id] || 0;
      if (lv <= 0) continue;
      const chip = createEl('span', 'sv-chip');
      chip.append(
        createGlyphSvg(p.icon, p.accent, 'sv-chip-svg'),
        createEl('span', '', p.name),
        createEl('span', 'sv-chip-lv', `Lv.${lv}`)
      );
      pNodes.push(chip);
    }
    ui.passiveChips.replaceChildren(...pNodes);
  }

  function syncHud(snap) {
    const hpRatio = snap.player.maxHp > 0 ? Math.max(0, Math.min(1, snap.player.hp / snap.player.maxHp)) : 0;
    ui.hpFill.style.width = `${(hpRatio * 100).toFixed(1)}%`;
    ui.hpText.textContent = `${Math.ceil(snap.player.hp)} / ${snap.player.maxHp}`;
    ui.hpWrap.classList.toggle('is-low', hpRatio < 0.32);

    ui.clock.textContent = formatClock(snap.elapsed);
    const isEndless = snap.mode === 'endless';
    ui.modePill.textContent = isEndless
      ? '无尽生存'
      : `极速 ${formatClock(Math.max(0, SPRINT_DURATION - snap.elapsed))}`;
    ui.modePill.classList.toggle('is-endless', isEndless);
    ui.kills.textContent = String(snap.kills);

    ui.lvBadge.textContent = `LV ${snap.player.level}`;
    const xpRatio = snap.player.xpNext > 0 ? Math.max(0, Math.min(1, snap.player.xp / snap.player.xpNext)) : 0;
    ui.xpFill.style.width = `${(xpRatio * 100).toFixed(1)}%`;

    if (snap.activeBoss) {
      ui.bossBar.hidden = false;
      ui.bossName.textContent = snap.activeBoss.name;
      ui.bossHpText.textContent = `${Math.max(0, Math.ceil(snap.activeBoss.hp))} / ${snap.activeBoss.maxHp}`;
      const bossPct = Math.max(0, Math.min(100, (snap.activeBoss.hp / snap.activeBoss.maxHp) * 100));
      ui.bossFill.style.width = `${bossPct.toFixed(1)}%`;
    } else {
      ui.bossBar.hidden = true;
    }

    if (snap.bossAlertBanner) {
      ui.bossAlert.hidden = false;
      ui.alertName.textContent = snap.bossAlertBanner.name;
      ui.alertSub.textContent = snap.bossAlertBanner.sub;
    } else {
      ui.bossAlert.hidden = true;
    }

    if (snap.jackpotBanner) {
      ui.jackpot.hidden = false;
      if (snap.jackpotBanner !== lastJackpotRef) {
        lastJackpotRef = snap.jackpotBanner;
        const pills = snap.jackpotBanner.items.map((it) =>
          createEl('span', 'sv-jackpot-pill', `${it.name} ${it.levelTag}`)
        );
        ui.jackpotList.replaceChildren(...pills);
      }
    } else {
      ui.jackpot.hidden = true;
      lastJackpotRef = null;
    }

    syncLoadoutChips(snap);
  }

  // ===== Pointer / Touch Floating Joystick =====
  canvas.addEventListener('pointerdown', (e) => {
    if (engine.state !== 'playing' || stick.active) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    audio.unlock();
    canvas.setPointerCapture?.(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    stick.active = true;
    stick.pointerId = e.pointerId;
    stick.originX = x;
    stick.originY = y;
    stick.knobX = x;
    stick.knobY = y;
    stick.vx = 0;
    stick.vy = 0;
    updateInputVector();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!stick.active || e.pointerId !== stick.pointerId) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let dx = x - stick.originX;
    let dy = y - stick.originY;
    const dist = Math.hypot(dx, dy);

    // Smooth dynamic anchor follow when thumb stretches far
    if (dist > stick.maxR * 1.38) {
      const shift = dist - stick.maxR * 1.38;
      stick.originX += (dx / dist) * shift;
      stick.originY += (dy / dist) * shift;
      dx = x - stick.originX;
      dy = y - stick.originY;
    }

    const clampedDist = Math.min(Math.hypot(dx, dy), stick.maxR);
    const ang = Math.atan2(dy, dx);
    stick.knobX = stick.originX + Math.cos(ang) * clampedDist;
    stick.knobY = stick.originY + Math.sin(ang) * clampedDist;

    if (clampedDist < 6) {
      stick.vx = 0;
      stick.vy = 0;
    } else {
      const mag = (clampedDist - 6) / (stick.maxR - 6);
      stick.vx = Math.cos(ang) * mag;
      stick.vy = Math.sin(ang) * mag;
    }
    updateInputVector();
  });

  const onPointerRelease = (e) => {
    if (!stick.active || e.pointerId !== stick.pointerId) return;
    releaseStick();
  };
  canvas.addEventListener('pointerup', onPointerRelease);
  canvas.addEventListener('pointercancel', onPointerRelease);
  canvas.addEventListener('lostpointercapture', onPointerRelease);

  // ===== Keyboard Controls =====
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.repeat && ['KeyM', 'KeyP', 'Escape'].includes(e.code)) return;
    if (e.code === 'KeyM') {
      audio.toggleMuted();
      updateMuteUi();
      return;
    }

    if (engine.state === 'levelup') {
      if (e.repeat) return;
      if (e.key === '1' || e.key === '2' || e.key === '3') {
        e.preventDefault();
        chooseUpgradeByIndex(Number(e.key) - 1);
      }
      return;
    }

    if (engine.state === 'playing') {
      if (e.code === 'KeyP' || e.code === 'Escape') {
        e.preventDefault();
        if (engine.setPaused(true)) openPauseModal();
        return;
      }
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
        audio.unlock();
        keys.add(e.code);
        updateInputVector();
      }
      return;
    }

    if (engine.state === 'paused' && e.code === 'KeyP') {
      e.preventDefault();
      closeDialogSafe(ui.pauseDialog);
      engine.setPaused(false);
    }
  });

  window.addEventListener('keyup', (e) => {
    if (keys.delete(e.code)) {
      updateInputVector();
    }
  });

  window.addEventListener('blur', () => {
    keys.clear();
    releaseStick();
    if (engine.state === 'playing') {
      engine.setPaused(true);
      openPauseModal();
    }
  });

  // ===== Dialog & Button Events =====
  ui.levelUpDialog.addEventListener('cancel', (e) => e.preventDefault());
  ui.endDialog.addEventListener('cancel', (e) => e.preventDefault());
  ui.pauseDialog.addEventListener('close', () => {
    if (engine.state === 'paused') {
      engine.setPaused(false);
    }
  });

  ui.modeGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.sv-mode-btn');
    if (!btn) return;
    audio.unlock();
    selectedMode = btn.dataset.mode === 'endless' ? 'endless' : 'sprint';
    syncModeButtons();
  });

  ui.startBtn.addEventListener('click', startRun);
  ui.muteBtn.addEventListener('click', () => {
    audio.toggleMuted();
    updateMuteUi();
  });
  ui.titleMuteBtn.addEventListener('click', () => {
    audio.toggleMuted();
    updateMuteUi();
  });
  ui.pauseBtn.addEventListener('click', () => {
    if (engine.state === 'playing' && engine.setPaused(true)) {
      openPauseModal();
    }
  });
  ui.resumeBtn.addEventListener('click', () => {
    closeDialogSafe(ui.pauseDialog);
    engine.setPaused(false);
  });
  ui.pauseRestartBtn.addEventListener('click', startRun);
  ui.pauseTitleBtn.addEventListener('click', returnToTitle);

  ui.continueEndlessBtn.addEventListener('click', () => {
    audio.unlock();
    if (engine.continueEndless()) {
      endCommitted = false;
      closeDialogSafe(ui.endDialog);
      syncHud(engine.getSnapshot());
    }
  });
  ui.retryBtn.addEventListener('click', startRun);
  ui.backTitleBtn.addEventListener('click', returnToTitle);

  window.addEventListener('resize', syncCanvasSize);

  // ===== Fixed-Timestep Animation Loop =====
  const FIXED_DT = 1 / 60;
  let accum = 0;
  let lastTs = performance.now();

  function frame(ts) {
    screenAwake.setWanted(engine.state === 'playing');
    const rawDt = Math.min(0.08, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    if (engine.state === 'playing') {
      accum += rawDt;
      while (accum >= FIXED_DT && engine.state === 'playing') {
        engine.step(FIXED_DT);
        accum -= FIXED_DT;
      }
      if (engine.state !== 'playing') {
        accum = 0;
      }

      const events = engine.drainEvents();
      audio.handleEvents(events);

      const snap = engine.getSnapshot();
      syncHud(snap);

      if (engine.state === 'levelup') {
        openLevelUpModal();
      } else if (engine.state === 'victory') {
        celebrate('win');
        openEndModal(true);
      } else if (engine.state === 'gameover') {
        openEndModal(false);
      }
      renderer.render(snap, rawDt, stick);
    } else {
      const events = engine.drainEvents();
      if (events.length > 0) audio.handleEvents(events);
      renderer.render(engine.getSnapshot(), rawDt, null);
    }

    requestAnimationFrame(frame);
  }

  // Initial setup
  syncCanvasSize();
  renderShipSelector();
  syncModeButtons();
  renderTitleRecords();
  updateMuteUi();
  requestAnimationFrame(frame);

  // Register scoped Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
}
