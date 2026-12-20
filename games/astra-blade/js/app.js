import { setupLightDismissFallback } from '../../../shared/dialog.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { celebrate } from '../../../shared/celebrate.js';
import {
  ARENA_H,
  ARENA_W,
  BOONS,
  DUO_RESONANCES,
  FIXED_DT,
  HAMMER_MODS,
  PATRON_LIST,
  PATRONS,
  SLOT_LABELS,
  WEAPONS,
  WEAPON_LIST,
} from './data.js';
import { AstraBladeEngine, getDailyKey, getDailyWeaponId } from './engine.js';
import { AstraBladeRenderer } from './render.js';
import { AstraBladeAudio } from './audio.js';

export const STORAGE_KEY = 'astra_blade_v1';

export function createDefaultCareer() {
  return {
    bestRoom: 0,
    bestScore: 0,
    wins: 0,
    perfectDodges: 0,
    dailyCleared: [],
  };
}

function resolveStorage(storage) {
  if (storage) return storage;
  if (typeof window !== 'undefined') {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }
  return null;
}

export function loadCareer(storage = null) {
  const store = resolveStorage(storage);
  const base = createDefaultCareer();
  if (!store) return base;
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    const dailyCleared = Array.isArray(parsed?.dailyCleared)
      ? [...new Set(parsed.dailyCleared.filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)))].slice(-30)
      : [];
    return {
      bestRoom: Number.isFinite(parsed?.bestRoom) ? Math.max(0, Math.floor(parsed.bestRoom)) : 0,
      bestScore: Number.isFinite(parsed?.bestScore) ? Math.max(0, Math.floor(parsed.bestScore)) : 0,
      wins: Number.isFinite(parsed?.wins) ? Math.max(0, Math.floor(parsed.wins)) : 0,
      perfectDodges: Number.isFinite(parsed?.perfectDodges) ? Math.max(0, Math.floor(parsed.perfectDodges)) : 0,
      dailyCleared,
    };
  } catch {
    return base;
  }
}

export function saveCareer(career, storage = null) {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(career));
    return true;
  } catch {
    return false;
  }
}

export function recordRunResult(
  career,
  { room = 1, score = 0, victory = false, perfectDodges = 0, mode = 'standard', dailyKey = null } = {}
) {
  const prev = career || createDefaultCareer();
  const safeRoom = Math.max(1, Math.floor(room));
  const safeScore = Math.max(0, Math.floor(score));
  const safeDodges = Math.max(0, Math.floor(perfectDodges));
  const isNewBest = safeScore > prev.bestScore;
  const nextDaily = Array.isArray(prev.dailyCleared) ? [...prev.dailyCleared] : [];
  if (victory && mode === 'daily' && dailyKey && !nextDaily.includes(dailyKey)) {
    nextDaily.push(dailyKey);
  }
  const next = {
    bestRoom: Math.max(prev.bestRoom, safeRoom),
    bestScore: Math.max(prev.bestScore, safeScore),
    wins: prev.wins + (victory ? 1 : 0),
    perfectDodges: prev.perfectDodges + safeDodges,
    dailyCleared: nextDaily.slice(-30),
  };
  return { career: next, isNewBest };
}

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}


function formatClock(sec) {
  const total = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(total / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function boot() {
  const screenAwake = new ScreenAwake();
  const canvas = document.getElementById('ab-canvas');
  const canvasWrap = document.getElementById('ab-canvas-wrap');
  if (!canvas || !canvasWrap) return;

  const params = new URLSearchParams(window.location.search);
  let currentMode = params.get('mode') === 'daily' ? 'daily' : 'standard';
  let selectedWeaponId = currentMode === 'daily' ? getDailyWeaponId(getDailyKey()) : 'twinblades';
  let career = loadCareer();
  let runRecorded = false;
  let manualPaused = false;
  let hoveredGateIndex = -1;
  let lastPointerArena = null;
  let returnToBoonAfterCodex = false;

  const engine = new AstraBladeEngine({ mode: currentMode, weaponId: selectedWeaponId });
  const renderer = new AstraBladeRenderer(canvas);
  const audio = new AstraBladeAudio();

  const reduceMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  if (reduceMotionQuery) {
    renderer.setReducedMotion(reduceMotionQuery.matches);
    reduceMotionQuery.addEventListener?.('change', (e) => renderer.setReducedMotion(e.matches));
  }

  const dom = {
    dailyTag: document.getElementById('ab-daily-tag'),
    actLabel: document.getElementById('ab-act-label'),
    roomVal: document.getElementById('ab-room-val'),
    hpPill: document.getElementById('ab-hp-pill'),
    hpFill: document.getElementById('ab-hp-fill'),
    hpVal: document.getElementById('ab-hp-val'),
    shieldVal: document.getElementById('ab-shield-val'),
    dashPips: document.getElementById('ab-dash-pips'),
    castPips: document.getElementById('ab-cast-pips'),
    goldVal: document.getElementById('ab-gold-val'),
    rerollVal: document.getElementById('ab-reroll-val'),

    modeStandard: document.getElementById('ab-mode-standard'),
    modeDaily: document.getElementById('ab-mode-daily'),
    autoAimBtn: document.getElementById('ab-autoaim-btn'),
    weaponBtn: document.getElementById('ab-weapon-btn'),
    codexBtn: document.getElementById('ab-codex-btn'),
    pauseBtn: document.getElementById('ab-pause-btn'),
    muteBtn: document.getElementById('ab-mute-btn'),

    reopenBoonBtn: document.getElementById('ab-reopen-boon-btn'),
    reopenShopBtn: document.getElementById('ab-reopen-shop-btn'),
    rerollGatesBtn: document.getElementById('ab-reroll-gates-btn'),
    rerollGatesCount: document.getElementById('ab-reroll-gates-count'),
    pauseOverlay: document.getElementById('ab-pause-overlay'),
    resumeBtn: document.getElementById('ab-resume-btn'),
    pauseWeaponBtn: document.getElementById('ab-pause-weapon-btn'),
    pauseCodexBtn: document.getElementById('ab-pause-codex-btn'),

    buildWeapon: document.getElementById('ab-build-weapon'),
    buildDuos: document.getElementById('ab-build-duos'),
    buildBoons: document.getElementById('ab-build-boons'),

    boonDialog: document.getElementById('ab-boon-dialog'),
    boonEyebrow: document.getElementById('ab-boon-eyebrow'),
    boonTitle: document.getElementById('ab-boon-title'),
    boonGrid: document.getElementById('ab-boon-grid'),
    boonRerollBtn: document.getElementById('ab-boon-reroll-btn'),
    boonRerollCount: document.getElementById('ab-boon-reroll-count'),
    boonOpenCodexBtn: document.getElementById('ab-boon-open-codex-btn'),

    weaponDialog: document.getElementById('ab-weapon-dialog'),
    weaponGrid: document.getElementById('ab-weapon-grid'),
    weaponRecords: document.getElementById('ab-weapon-records'),
    startStandardBtn: document.getElementById('ab-start-standard-btn'),
    startDailyBtn: document.getElementById('ab-start-daily-btn'),

    shopDialog: document.getElementById('ab-shop-dialog'),
    shopGold: document.getElementById('ab-shop-gold'),
    shopHp: document.getElementById('ab-shop-hp'),
    shopGrid: document.getElementById('ab-shop-grid'),

    codexDialog: document.getElementById('ab-codex-dialog'),
    tabDuos: document.getElementById('ab-tab-duos'),
    tabBoons: document.getElementById('ab-tab-boons'),
    tabGuide: document.getElementById('ab-tab-guide'),
    panelDuos: document.getElementById('ab-panel-duos'),
    panelBoons: document.getElementById('ab-panel-boons'),
    panelGuide: document.getElementById('ab-panel-guide'),
    duoCodexGrid: document.getElementById('ab-duo-codex-grid'),
    patronCodexList: document.getElementById('ab-patron-codex-list'),
    codexRecords: document.getElementById('ab-codex-records'),

    summaryDialog: document.getElementById('ab-summary-dialog'),
    summaryEyebrow: document.getElementById('ab-summary-eyebrow'),
    summaryTitle: document.getElementById('ab-summary-title'),
    summaryBadges: document.getElementById('ab-summary-badges'),
    summaryNote: document.getElementById('ab-summary-note'),
    summaryGrid: document.getElementById('ab-summary-grid'),
    summaryBuild: document.getElementById('ab-summary-build'),
    summaryRetryBtn: document.getElementById('ab-summary-retry-btn'),
    summaryWeaponBtn: document.getElementById('ab-summary-weapon-btn'),
    summaryDailyBtn: document.getElementById('ab-summary-daily-btn'),

    joystickZone: document.getElementById('ab-joystick-zone'),
    joystickKnob: document.getElementById('ab-joystick-knob'),
    touchAttack: document.getElementById('ab-touch-attack'),
    touchSpecial: document.getElementById('ab-touch-special'),
    touchDash: document.getElementById('ab-touch-dash'),
    touchCast: document.getElementById('ab-touch-cast'),
  };

  const allDialogs = [
    dom.boonDialog,
    dom.weaponDialog,
    dom.shopDialog,
    dom.codexDialog,
    dom.summaryDialog,
  ].filter(Boolean);

  allDialogs.forEach((dlg) => {
    setupLightDismissFallback(dlg);
    dlg.addEventListener('close', () => {
      if (dlg === dom.codexDialog && returnToBoonAfterCodex) {
        returnToBoonAfterCodex = false;
        if (engine.phase === 'reward_choice' && !dom.boonDialog.open) {
          renderBoonDialog();
          dom.boonDialog.showModal();
        }
      }
      syncPauseState();
      syncHud();
    });
  });

  function isAnyDialogOpen() {
    return allDialogs.some((d) => d.open);
  }

  function syncPauseState() {
    engine.paused = manualPaused || isAnyDialogOpen();
    if (engine.paused) clearMovement();
    dom.pauseOverlay.hidden = !manualPaused || isAnyDialogOpen();
    dom.pauseBtn.textContent = manualPaused ? '▶' : '⏸';
    if (manualPaused && engine.player) {
      const p = engine.player;
      dom.pauseOverlay.querySelector('h2').textContent =
        '生命 ' + Math.ceil(p.hp) + ' / ' + p.maxHp + ' · 闪避 ' + p.dashCharges + ' 次';
    }
  }

  function renderRecordsInto(container) {
    if (!container) return;
    const todayCleared = career.dailyCleared.includes(getDailyKey());
    const items = [
      { label: '最高抵达', val: `${career.bestRoom}/9 室` },
      { label: '最高评分', val: String(career.bestScore) },
      { label: '通关次数', val: String(career.wins) },
      { label: '累计极限闪避', val: `${career.perfectDodges}${todayCleared ? ' · 今日已破' : ''}` },
    ];
    container.replaceChildren(
      ...items.map((item) => {
        const box = el('div', 'ab-rec-box');
        box.append(el('span', 'ab-rec-label', item.label), el('strong', 'ab-rec-val ab-mono', item.val));
        return box;
      })
    );
  }

  function renderWeaponDialog() {
    dom.weaponGrid.replaceChildren(
      ...WEAPON_LIST.map((w) => {
        const card = el('button', `ab-weapon-card${selectedWeaponId === w.id ? ' is-selected' : ''}`);
        card.type = 'button';

        const head = el('div', 'ab-weapon-card-head');
        const title = el('h3', '', w.name);
        title.style.color = w.color;
        head.append(title, el('span', 'ab-eyebrow', w.enName));

        const stats = el('div', 'ab-weapon-stat-row ab-mono');
        stats.append(
          el('span', '', `♥ ${w.maxHp}`),
          el('span', '', `移速 ${w.moveSpeed}`),
          el('span', '', `三段 ${w.combo.map((c) => c.damage).join('/')}`)
        );

        const desc = el('p', '', w.desc);
        const special = el('div', 'ab-weapon-special-note', `战技「${w.special.name}」：${w.special.desc}`);

        card.append(head, stats, desc, special);
        card.addEventListener('click', () => {
          selectedWeaponId = w.id;
          renderWeaponDialog();
        });
        return card;
      })
    );
    renderRecordsInto(dom.weaponRecords);
  }

  function renderBoonDialog() {
    const snap = engine.getSnapshot();
    const pending = snap.pendingReward;
    if (!pending) return;

    dom.boonEyebrow.textContent =
      pending.kind === 'hammer' ? 'DAEDALUS HAMMER · 兵器星锤锻造' : 'STAR PATRON BOONS · 星殿赐福';
    dom.boonTitle.textContent = pending.title;
    dom.boonRerollCount.textContent = String(snap.player.rerolls);
    dom.boonRerollBtn.disabled = snap.player.rerolls <= 0;

    dom.boonGrid.replaceChildren(
      ...pending.choices.map((choice, idx) => {
        if (choice.kind === 'hammer') {
          const card = el('button', 'ab-boon-card is-duo-unlock');
          card.type = 'button';
          const top = el('div', 'ab-boon-top');
          const pat = el('span', 'ab-boon-patron', `⚒ 锻造星锤 [${idx + 1}]`);
          pat.style.color = '#fbbf24';
          const badge = el('span', 'ab-boon-rarity', '兵器质变');
          badge.style.color = '#fde68a';
          top.append(pat, badge);

          card.append(
            top,
            el('h3', 'ab-boon-name', choice.hammer.name),
            el('p', 'ab-boon-desc', choice.hammer.desc),
            el('div', 'ab-synergy-badge ab-synergy-badge--unlock', `✦ 永久改变【${WEAPONS[choice.hammer.weapon].name}】战斗机制`)
          );
          card.addEventListener('click', () => pickRewardIndex(idx));
          return card;
        }

        const isUnlockNow = choice.synergy?.kind === 'unlock_now';
        const card = el('button', `ab-boon-card${isUnlockNow ? ' is-duo-unlock' : ''}`);
        card.type = 'button';

        const top = el('div', 'ab-boon-top');
        const pat = el('span', 'ab-boon-patron', `${choice.patron.symbol} ${choice.patron.name} [${idx + 1}]`);
        pat.style.color = choice.patron.color;
        const rar = el('span', 'ab-boon-rarity', `${choice.rarityMeta.label}${choice.isUpgrade ? ` Lv.${choice.nextLevel}` : ''}`);
        rar.style.color = choice.rarityMeta.color;
        top.append(pat, rar);

        const title = el('h3', 'ab-boon-name', choice.boon.name);
        const slot = el('span', 'ab-boon-slot', SLOT_LABELS[choice.boon.slot] || choice.boon.slot);
        const desc = el('p', 'ab-boon-desc', choice.boon.desc);

        card.append(top, title, slot, desc);

        if (choice.synergy && choice.synergy.badgeText) {
          const badgeCls =
            choice.synergy.kind === 'unlock_now'
              ? 'ab-synergy-badge ab-synergy-badge--unlock'
              : choice.synergy.kind === 'synergy_path'
                ? 'ab-synergy-badge ab-synergy-badge--path'
                : 'ab-synergy-badge ab-synergy-badge--deepen';
          card.append(el('div', badgeCls, choice.synergy.badgeText));
        }

        card.addEventListener('click', () => pickRewardIndex(idx));
        return card;
      })
    );
  }

  function pickRewardIndex(idx) {
    const res = engine.choosePendingReward(idx);
    if (!res.ok) return;
    audio.playBoonPick(res.unlockedDuos && res.unlockedDuos.length > 0);
    if (dom.boonDialog.open) dom.boonDialog.close();
    if (engine.phase === 'shop' && !dom.shopDialog.open) {
      renderShopDialog();
      dom.shopDialog.showModal();
    }
    syncPauseState();
    syncHud();
  }

  function renderShopDialog() {
    const snap = engine.getSnapshot();
    dom.shopGold.textContent = `◈ ${snap.player.gold}`;
    dom.shopHp.textContent = `♥ ${Math.ceil(snap.player.hp)}/${snap.player.maxHp}`;

    dom.shopGrid.replaceChildren(
      ...snap.shopStock.map((item) => {
        const cantAfford = snap.player.gold < item.cost;
        const btn = el('button', 'ab-shop-item');
        btn.type = 'button';
        btn.disabled = item.sold || cantAfford;

        const head = el('div', 'ab-shop-item-head');
        const name = el('span', '', `${item.symbol} ${item.name}`);
        name.style.color = item.color;
        const price = el('span', 'ab-shop-price', item.sold ? '已售罄' : `◈ ${item.cost}`);
        head.append(name, price);

        btn.append(head, el('p', '', item.desc));
        btn.addEventListener('click', () => {
          const r = engine.buyShopItem(item.id);
          if (r.ok) {
            audio.playShopBuy();
            if (engine.phase === 'reward_choice') {
              dom.shopDialog.close();
              renderBoonDialog();
              dom.boonDialog.showModal();
            } else {
              renderShopDialog();
            }
            syncHud();
          }
        });
        return btn;
      })
    );
  }

  function renderCodexDialog() {
    const snap = engine.getSnapshot();
    const ownedBoonIds = new Set(Object.keys(snap.player.boons));
    const unlockedDuoIds = new Set(snap.player.duos);
    const ownedHammers = new Set(snap.player.hammers);

    dom.duoCodexGrid.replaceChildren(
      ...DUO_RESONANCES.map((duo) => {
        const unlocked = unlockedDuoIds.has(duo.id);
        const card = el('article', `ab-duo-card${unlocked ? ' is-unlocked' : ''}`);
        const head = el('div', 'ab-duo-card-head');
        const reqLabels = duo.reqPatrons.map((p) => `${PATRONS[p].symbol}${PATRONS[p].shortName}`).join(' + ');
        const title = el('h3', '', `${duo.name}（${reqLabels}）`);
        title.style.color = duo.color;
        const status = el('span', 'ab-tag', unlocked ? '✦ 已激活' : '待合成');
        head.append(title, status);
        card.append(head, el('p', '', duo.desc));
        return card;
      })
    );

    const sections = PATRON_LIST.map((patron) => {
      const sec = el('div', 'ab-patron-section');
      const h3 = el('h3', '', `${patron.symbol} ${patron.name} · ${patron.tag}`);
      h3.style.color = patron.color;
      const grid = el('div', 'ab-mini-boon-grid');
      const pBoons = BOONS.filter((b) => b.patron === patron.id);
      grid.replaceChildren(
        ...pBoons.map((b) => {
          const item = el('div', `ab-mini-boon${ownedBoonIds.has(b.id) ? ' is-owned' : ''}`);
          item.append(
            el('strong', '', `${b.name} (${SLOT_LABELS[b.slot]})`),
            document.createElement('br'),
            el('span', '', b.desc)
          );
          return item;
        })
      );
      sec.append(h3, grid);
      return sec;
    });

    // Append current weapon's Hammer Mods
    const hammerSec = el('div', 'ab-patron-section');
    const hh = el('h3', '', `⚒ 当前兵器「${snap.weapon.name}」锻造星锤改造`);
    hh.style.color = '#fbbf24';
    const hGrid = el('div', 'ab-mini-boon-grid');
    hGrid.replaceChildren(
      ...HAMMER_MODS.filter((h) => h.weapon === snap.weapon.id).map((h) => {
        const item = el('div', `ab-mini-boon${ownedHammers.has(h.id) ? ' is-owned' : ''}`);
        item.append(el('strong', '', h.name), document.createElement('br'), el('span', '', h.desc));
        return item;
      })
    );
    hammerSec.append(hh, hGrid);
    sections.push(hammerSec);

    dom.patronCodexList.replaceChildren(...sections);
    renderRecordsInto(dom.codexRecords);
  }

  function showSummaryDialog(isVictory) {
    const snap = engine.getSnapshot();
    let isNewBest = false;
    if (!runRecorded) {
      runRecorded = true;
      const rec = recordRunResult(career, {
        room: snap.room,
        score: snap.stats.score,
        victory: isVictory,
        perfectDodges: snap.stats.perfectDodges,
        mode: snap.mode,
        dailyKey: snap.dailyKey,
      });
      career = rec.career;
      isNewBest = rec.isNewBest;
      saveCareer(career);
    }

    dom.summaryEyebrow.textContent = isVictory ? 'VICTORY · 星殿通关凯旋' : 'RUN ENDED · 星殿斩魂结算';
    dom.summaryTitle.textContent = isVictory ? '★ 穹顶剑圣陨落 · 星殿通关！' : `止步于第 ${snap.room} 室 · ${snap.actName}`;
    dom.summaryNote.textContent = isVictory
      ? `你手持【${snap.weapon.name}】在 ${formatClock(snap.elapsed)} 内突破全部 9 室三幕，完美演绎星殿斩魂！`
      : `手持【${snap.weapon.name}】奋战至第 ${snap.room} 室。多利用清晰红圈前摇触发「极限闪避子弹时间」，或借助命运重骰凑齐双重共振！`;

    const badges = [el('span', 'ab-tag', `⚔ ${snap.weapon.name}`)];
    if (snap.mode === 'daily') badges.push(el('span', 'ab-tag ab-tag--hammer', `✦ 每日试炼 ${snap.dailyKey}`));
    if (isNewBest) badges.push(el('span', 'ab-tag ab-tag--duo', '★ 刷新最高分纪录'));
    dom.summaryBadges.replaceChildren(...badges);

    const metrics = [
      { label: '最终评分', val: String(snap.stats.score) },
      { label: '通关用时', val: formatClock(snap.elapsed) },
      { label: '击杀敌军', val: String(snap.stats.kills) },
      { label: '极限闪避', val: `${snap.stats.perfectDodges} 次` },
    ];
    dom.summaryGrid.replaceChildren(
      ...metrics.map((m) => {
        const box = el('div', 'ab-rec-box');
        box.append(el('span', 'ab-rec-label', m.label), el('strong', 'ab-rec-val ab-mono', m.val));
        return box;
      })
    );

    const buildTags = [];
    for (const d of snap.unlockedDuos) {
      buildTags.push(el('span', 'ab-tag ab-tag--duo', `✦ ${d.name}`));
    }
    for (const h of snap.ownedHammers) {
      buildTags.push(el('span', 'ab-tag ab-tag--hammer', `⚒ ${h.name}`));
    }
    for (const b of snap.ownedBoons) {
      const t = el('span', 'ab-tag', `${b.patronMeta.symbol} ${b.spec.name}${b.level > 1 ? ` Lv.${b.level}` : ''}`);
      t.style.borderColor = b.patronMeta.color;
      buildTags.push(t);
    }
    dom.summaryBuild.replaceChildren(...buildTags);

    if (!dom.summaryDialog.open) {
      dom.summaryDialog.showModal();
      syncPauseState();
    }
  }

  function syncHud() {
    const snap = engine.getSnapshot();
    const p = snap.player;

    dom.dailyTag.hidden = snap.mode !== 'daily';
    dom.modeStandard.classList.toggle('is-active', snap.mode === 'standard');
    dom.modeStandard.setAttribute('aria-pressed', String(snap.mode === 'standard'));
    dom.modeDaily.classList.toggle('is-active', snap.mode === 'daily');
    dom.modeDaily.setAttribute('aria-pressed', String(snap.mode === 'daily'));

    dom.actLabel.textContent = `第 ${snap.act} 幕 · ${snap.actName}`;
    dom.roomVal.textContent = `${snap.room}/${snap.totalRooms} 室`;

    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    dom.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    dom.hpVal.textContent = `${Math.ceil(p.hp)}/${p.maxHp}`;
    dom.hpPill.classList.toggle('is-low', hpPct <= 30);
    dom.shieldVal.hidden = p.shield <= 0;
    dom.shieldVal.textContent = `+${Math.ceil(p.shield)}盾`;

    // Keep touch targets active for buffered inputs while showing actual readiness.
    const seconds = p.specialCooldown > 0 ? (Math.ceil(p.specialCooldown * 10) / 10).toFixed(1) + 's' : '';
    for (const [button, label, detail, ready] of [
      [dom.touchSpecial, '战技', seconds, !seconds],
      [dom.touchDash, '闪避', String(p.dashCharges), p.dashCharges > 0],
      [dom.touchCast, '星标', String(p.castAmmo), p.castAmmo > 0 && !p.castCooldown],
    ]) {
      button.classList.toggle('is-spent', !ready);
      if (button.dataset.detail !== detail) {
        button.dataset.detail = detail;
        button.setAttribute('aria-label', label + (detail ? ' 剩余 ' + detail : ' 就绪'));
      }
    }

    // Dash & Cast pips
    const dashNodes = [];
    for (let i = 0; i < p.maxDashCharges; i++) {
      dashNodes.push(el('span', `ab-pip ab-pip--dash${i < p.dashCharges ? ' is-ready' : ''}`));
    }
    dom.dashPips.replaceChildren(...dashNodes);

    const castNodes = [];
    for (let i = 0; i < p.maxCastAmmo; i++) {
      castNodes.push(el('span', `ab-pip ab-pip--cast${i < p.castAmmo ? ' is-ready' : ''}`));
    }
    dom.castPips.replaceChildren(...castNodes);

    dom.goldVal.textContent = `◈ ${p.gold}`;
    dom.rerollVal.textContent = `🎲 ${p.rerolls}`;

    dom.autoAimBtn.textContent = `锁敌: ${engine.autoAimEnabled ? '开' : '关'}`;
    dom.autoAimBtn.classList.toggle('is-on', engine.autoAimEnabled);
    dom.autoAimBtn.setAttribute('aria-pressed', String(engine.autoAimEnabled));

    // Floating contextual arena prompts
    dom.reopenBoonBtn.hidden = !(snap.phase === 'reward_choice' && !dom.boonDialog.open);
    dom.reopenShopBtn.hidden = !(snap.phase === 'shop' && !dom.shopDialog.open);
    const canRerollGates = (snap.phase === 'gate_select' || snap.phase === 'shop') && snap.gates.length > 1 && p.rerolls > 0;
    dom.rerollGatesBtn.hidden = !canRerollGates;
    dom.rerollGatesCount.textContent = String(p.rerolls);

    // Active Build Bar
    dom.buildWeapon.textContent = `⚔ ${snap.weapon.name}`;
    dom.buildDuos.replaceChildren(
      ...snap.unlockedDuos.map((d) => el('span', 'ab-tag ab-tag--duo', `✦ ${d.name}`))
    );

    const boonNodes = [];
    for (const h of snap.ownedHammers) {
      boonNodes.push(el('span', 'ab-tag ab-tag--hammer', `⚒ ${h.name}`));
    }
    for (const b of snap.ownedBoons) {
      const node = el('span', 'ab-tag', `${b.patronMeta.symbol} ${b.spec.name}${b.level > 1 ? ` ×${b.level}` : ''}`);
      node.style.borderColor = b.patronMeta.color;
      boonNodes.push(node);
    }
    if (boonNodes.length === 0) {
      boonNodes.push(el('span', 'ab-tag', '肃清首室解锁众神祝福'));
    }
    dom.buildBoons.replaceChildren(...boonNodes);
  }

  function startNewRun(mode = currentMode, weaponId = selectedWeaponId) {
    currentMode = mode === 'daily' ? 'daily' : 'standard';
    const resolvedWeapon = mode === 'daily' ? (weaponId || getDailyWeaponId(getDailyKey())) : weaponId;
    selectedWeaponId = resolvedWeapon;
    runRecorded = false;
    manualPaused = false;
    allDialogs.forEach((d) => {
      if (d.open) d.close();
    });
    engine.startRun({ mode: currentMode, weaponId: resolvedWeapon });
    syncPauseState();
    syncHud();
  }

  // Event wiring: Top bar & Modals
  dom.modeStandard.addEventListener('click', () => startNewRun('standard', selectedWeaponId));
  dom.modeDaily.addEventListener('click', () => startNewRun('daily', getDailyWeaponId(getDailyKey())));
  dom.autoAimBtn.addEventListener('click', () => {
    engine.autoAimEnabled = !engine.autoAimEnabled;
    syncHud();
  });

  dom.weaponBtn.addEventListener('click', () => {
    selectedWeaponId = engine.player.weaponId;
    renderWeaponDialog();
    dom.weaponDialog.showModal();
    syncPauseState();
  });

  dom.startStandardBtn.addEventListener('click', () => startNewRun('standard', selectedWeaponId));
  dom.startDailyBtn.addEventListener('click', () => startNewRun('daily', selectedWeaponId));

  dom.codexBtn.addEventListener('click', () => {
    renderCodexDialog();
    dom.codexDialog.showModal();
    syncPauseState();
  });

  dom.pauseBtn.addEventListener('click', () => {
    manualPaused = !manualPaused;
    syncPauseState();
  });

  dom.resumeBtn.addEventListener('click', () => {
    manualPaused = false;
    syncPauseState();
  });

  dom.pauseWeaponBtn.addEventListener('click', () => {
    manualPaused = false;
    selectedWeaponId = engine.player.weaponId;
    renderWeaponDialog();
    dom.weaponDialog.showModal();
    syncPauseState();
  });

  dom.pauseCodexBtn.addEventListener('click', () => {
    manualPaused = false;
    renderCodexDialog();
    dom.codexDialog.showModal();
    syncPauseState();
  });

  dom.muteBtn.addEventListener('click', () => {
    const next = !audio.muted;
    audio.setMuted(next);
    dom.muteBtn.setAttribute('aria-pressed', String(next));
    dom.muteBtn.textContent = next ? '✕' : '♪';
  });

  dom.reopenBoonBtn.addEventListener('click', () => {
    if (engine.phase === 'reward_choice') {
      renderBoonDialog();
      dom.boonDialog.showModal();
      syncPauseState();
    }
  });

  dom.reopenShopBtn.addEventListener('click', () => {
    if (engine.phase === 'shop') {
      renderShopDialog();
      dom.shopDialog.showModal();
      syncPauseState();
    }
  });

  dom.rerollGatesBtn.addEventListener('click', () => {
    const res = engine.rerollGates();
    if (res.ok) {
      audio.playBoonPick(false);
      syncHud();
    }
  });

  dom.boonRerollBtn.addEventListener('click', () => {
    const res = engine.rerollPendingChoice();
    if (res.ok) {
      audio.playBoonPick(false);
      renderBoonDialog();
      syncHud();
    }
  });

  dom.boonOpenCodexBtn.addEventListener('click', () => {
    returnToBoonAfterCodex = true;
    dom.boonDialog.close();
    renderCodexDialog();
    dom.codexDialog.showModal();
    syncPauseState();
  });

  // Codex tab switching
  const tabPairs = [
    [dom.tabDuos, dom.panelDuos],
    [dom.tabBoons, dom.panelBoons],
    [dom.tabGuide, dom.panelGuide],
  ];
  tabPairs.forEach(([tab, panel]) => {
    tab.addEventListener('click', () => {
      tabPairs.forEach(([t, p]) => {
        const active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
        p.hidden = !active;
      });
    });
  });

  dom.summaryRetryBtn.addEventListener('click', () => startNewRun(currentMode, engine.player.weaponId));
  dom.summaryWeaponBtn.addEventListener('click', () => {
    dom.summaryDialog.close();
    selectedWeaponId = engine.player.weaponId;
    renderWeaponDialog();
    dom.weaponDialog.showModal();
    syncPauseState();
  });
  dom.summaryDailyBtn.addEventListener('click', () => startNewRun('daily', getDailyWeaponId(getDailyKey())));

  // Keyboard Controls
  const keys = new Set();
  function updateMoveFromKeys() {
    if (stickPointerId !== null) return;
    let dx = 0;
    let dy = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
    engine.setMoveInput(dx, dy);
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (dom.boonDialog.open) {
      if (event.key === '1') {
        event.preventDefault();
        pickRewardIndex(0);
      } else if (event.key === '2') {
        event.preventDefault();
        pickRewardIndex(1);
      } else if (event.key === '3') {
        event.preventDefault();
        pickRewardIndex(2);
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        dom.boonRerollBtn.click();
      }
      return;
    }

    if (isAnyDialogOpen()) return;

    const code = event.code;
    if (code === 'KeyP' && event.repeat) return;
    if (manualPaused && !['KeyP', 'KeyM'].includes(code)) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
      event.preventDefault();
      keys.add(code);
      updateMoveFromKeys();
      return;
    }

    if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
      event.preventDefault();
      engine.performDash();
    } else if (code === 'KeyJ') {
      event.preventDefault();
      engine.performAttack(null);
    } else if (code === 'KeyK') {
      event.preventDefault();
      engine.performSpecial(null);
    } else if (code === 'KeyQ' || code === 'KeyL') {
      event.preventDefault();
      engine.performCast(null);
    } else if (code === 'KeyP') {
      event.preventDefault();
      manualPaused = !manualPaused;
      syncPauseState();
    } else if (code === 'KeyM') {
      dom.muteBtn.click();
    } else if (event.key === '?') {
      dom.codexBtn.click();
    }
  });

  window.addEventListener('keyup', (event) => {
    if (keys.delete(event.code)) {
      updateMoveFromKeys();
    }
  });

  function clearMovement() {
    keys.clear();
    resetStick();
  }
  window.addEventListener('blur', clearMovement);
  // Suspending a tab must not queue a dash or leave a held attack running.
  function suspendCombat() {
    clearMovement();
    if (engine.phase !== 'combat' || engine.paused) return;
    engine.player.buffer = { action: null, timer: 0, aimAngle: null };
    manualPaused = true;
    syncPauseState();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) suspendCombat(); });
  window.addEventListener('pagehide', suspendCombat);

  // Mouse & Pointer Controls on Arena Canvas
  function getAimFromEvent(event) {
    const pos = renderer.screenToArena(event.clientX, event.clientY);
    lastPointerArena = pos;
    return Math.atan2(pos.y - engine.player.y, pos.x - engine.player.x);
  }

  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    const pos = renderer.screenToArena(event.clientX, event.clientY);
    lastPointerArena = pos;
    if (!engine.paused) {
      engine.setAimAngle(Math.atan2(pos.y - engine.player.y, pos.x - engine.player.x));
    }
    // Highlight hovered Chamber Gate
    hoveredGateIndex = -1;
    if (engine.phase === 'gate_select' || engine.phase === 'shop') {
      for (const g of engine.gates) {
        if (Math.hypot(pos.x - g.x, pos.y - g.y) <= g.radius + 10) {
          hoveredGateIndex = g.index;
          break;
        }
      }
    }
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (engine.paused) return;
    audio.ensureContext();
    const pos = renderer.screenToArena(event.clientX, event.clientY);

    // Direct click/tap on an open Chamber Gate or Merchant Pedestal (Desktop & Mobile!)
    if ((event.button === 0 || event.pointerType === 'touch') && (engine.phase === 'gate_select' || engine.phase === 'shop')) {
      for (const g of engine.gates) {
        if (Math.hypot(pos.x - g.x, pos.y - g.y) <= g.radius + 16) {
          engine.selectGate(g.index);
          audio.playGateOpen();
          syncHud();
          return;
        }
      }
      if (engine.phase === 'shop' && Math.hypot(pos.x - ARENA_W * 0.5, pos.y - ARENA_H * 0.52) <= 48) {
        renderShopDialog();
        dom.shopDialog.showModal();
        syncPauseState();
        return;
      }
    }

    if (event.pointerType === 'touch') return;

    const angle = getAimFromEvent(event);
    if (event.button === 0) {
      engine.performAttack(angle);
    } else if (event.button === 2) {
      event.preventDefault();
      engine.performSpecial(angle);
    }
  });

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  // Touch Virtual Thumbstick + 4 Action Buttons
  let stickPointerId = null;
  let stickCenter = { x: 0, y: 0 };
  const stickMaxRadius = 34;

  function resetStick() {
    stickPointerId = null;
    dom.joystickKnob.style.transform = 'translate(0px, 0px)';
    updateMoveFromKeys();
  }

  dom.joystickZone.addEventListener('pointerdown', (event) => {
    if (engine.paused || stickPointerId !== null || event.button !== 0) return;
    event.preventDefault();
    audio.ensureContext();
    stickPointerId = event.pointerId;
    const rect = dom.joystickZone.getBoundingClientRect();
    stickCenter = { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
    dom.joystickZone.setPointerCapture?.(event.pointerId);
    moveStick(event);
  });

  function moveStick(event) {
    if (event.pointerId !== stickPointerId) return;
    event.preventDefault();
    const dx = event.clientX - stickCenter.x;
    const dy = event.clientY - stickCenter.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(stickMaxRadius, dist);
    const nx = dist > 2 ? (dx / dist) * (clamped / stickMaxRadius) : 0;
    const ny = dist > 2 ? (dy / dist) * (clamped / stickMaxRadius) : 0;
    dom.joystickKnob.style.transform = `translate(${(nx * stickMaxRadius).toFixed(1)}px, ${(ny * stickMaxRadius).toFixed(1)}px)`;
    engine.setMoveInput(nx, ny);
  }

  dom.joystickZone.addEventListener('pointermove', moveStick);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    dom.joystickZone.addEventListener(type, event => {
      if (event.pointerId === stickPointerId) resetStick();
    });
  }

  const bindTouchAction = (btn, fn) => {
    btn.addEventListener('pointerdown', (event) => {
      if (engine.paused || event.button !== 0) return;
      event.preventDefault();
      audio.ensureContext();
      fn();
    });
    btn.addEventListener('click', event => {
      if (!engine.paused && event.detail === 0) fn();
    });
  };
  bindTouchAction(dom.touchAttack, () => engine.performAttack(null));
  bindTouchAction(dom.touchSpecial, () => engine.performSpecial(null));
  bindTouchAction(dom.touchDash, () => engine.performDash());
  bindTouchAction(dom.touchCast, () => engine.performCast(null));

  // Audio & UI Reaction to Engine Events
  function processEngineEvents() {
    const events = engine.drainEvents();
    let hudDirty = false;
    for (const ev of events) {
      hudDirty = true;
      if (ev.type === 'attack') audio.playSlash(ev.comboStep, ev.weaponId);
      else if (ev.type === 'special') audio.playSpecial(ev.weaponId);
      else if (ev.type === 'cast') audio.playCast();
      else if (ev.type === 'hit') audio.playHit(ev.isCrit, ev.element);
      else if (ev.type === 'dash') audio.playDash();
      else if (ev.type === 'perfect_dodge') audio.playPerfectDodge();
      else if (ev.type === 'shatter') audio.playShatter();
      else if (ev.type === 'lightning') audio.playLightning();
      else if (ev.type === 'player_hit') audio.playPlayerHit();
      else if (ev.type === 'gate_open') audio.playGateOpen();
      else if (ev.type === 'reward_ready') {
        renderBoonDialog();
        if (!dom.boonDialog.open) {
          dom.boonDialog.showModal();
          syncPauseState();
        }
      } else if (ev.type === 'shop_enter') {
        renderShopDialog();
        if (!dom.shopDialog.open) {
          dom.shopDialog.showModal();
          syncPauseState();
        }
      } else if (ev.type === 'victory') {
        audio.playVictory();
        celebrate('win');
        showSummaryDialog(true);
      } else if (ev.type === 'defeat') {
        audio.playDefeat();
        showSummaryDialog(false);
      }
    }
    if (hudDirty) syncHud();
  }

  // Responsive Canvas Sizing + Fixed-Timestep 60fps Loop
  const touchControls = canvasWrap.querySelector('.ab-touch-controls');
  function resizeCanvas() {
    const rect = canvasWrap.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      renderer.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1,
        touchControls?.offsetHeight || 0);
    }
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => resizeCanvas());
    ro.observe(canvasWrap);
  }
  window.addEventListener('resize', resizeCanvas);

  let lastTs = 0;
  let accum = 0;
  let hudTick = 0;

  function frame(ts) {
    screenAwake.setWanted(!engine.paused && engine.phase === 'combat');
    const rawDt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : FIXED_DT;
    lastTs = ts;

    if (!engine.paused) {
      accum += rawDt;
      while (accum >= FIXED_DT) {
        engine.step(FIXED_DT);
        accum -= FIXED_DT;
      }
      processEngineEvents();
      hudTick += rawDt;
      if (hudTick >= 0.12) {
        hudTick = 0;
        syncHud();
      }
    }

    renderer.render(engine.getSnapshot(), { hoveredGateIndex, pointer: lastPointerArena });
    window.requestAnimationFrame(frame);
  }

  // Register Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  resizeCanvas();
  syncHud();
  syncPauseState();
  renderer.render(engine.getSnapshot(), { hoveredGateIndex, pointer: lastPointerArena });
  window.requestAnimationFrame(frame);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
