import { gameStorage } from '../../../shared/game-storage.js';
/**
 * Lucky Vault (金库轮盘) — Browser Controller & SVG Synergy Tether Renderer.
 * 100% Node-safe imports · Pure DOM node construction · Native <dialog closedby="any"> with fallback.
 */

import {
  COMBO_GUIDES,
  GRID_COLS,
  GRID_SIZE,
  RARITY_META,
  RELICS,
  RELIC_LIST,
  RENT_SCHEDULE,
  SPINS_PER_CYCLE,
  SYMBOLS,
  SYMBOL_LIST,
  getDailyKey,
} from './data.js';
import { LuckyVaultGame } from './engine.js';
import { LuckyVaultAudio } from './audio.js';

export const STORAGE_KEY = 'lucky_vault_v1';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ARC_COLORS = Object.freeze({
  gold: '#f5c96b',
  cyan: '#38bdf8',
  teal: '#2dd4bf',
  crimson: '#f43f5e',
});

export function defaultCareer() {
  return {
    bestCoins: 0,
    bestSpin: 0,
    bestRent: 0,
    wins: 0,
    gamesPlayed: 0,
  };
}

export function loadCareer(storage = gameStorage()) {
  const base = defaultCareer();
  if (!storage) return base;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    return {
      bestCoins: Math.max(0, Number(parsed.bestCoins) || 0),
      bestSpin: Math.max(0, Number(parsed.bestSpin) || 0),
      bestRent: Math.max(0, Number(parsed.bestRent) || 0),
      wins: Math.max(0, Number(parsed.wins) || 0),
      gamesPlayed: Math.max(0, Number(parsed.gamesPlayed) || 0),
    };
  } catch {
    return base;
  }
}

export function saveCareer(career, storage = gameStorage()) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(career));
  } catch {
    // Ignore quota or privacy mode errors
  }
}

export function recordRunStats(career, snapshot, { isNewRun = false, isVictory = false } = {}) {
  const next = { ...career };
  if (isNewRun) next.gamesPlayed += 1;
  if (isVictory) next.wins += 1;
  if (snapshot.coins > next.bestCoins) next.bestCoins = snapshot.coins;
  if (snapshot.bestSpin > next.bestSpin) next.bestSpin = snapshot.bestSpin;
  if (snapshot.rentsPaid > next.bestRent) next.bestRent = snapshot.rentsPaid;
  return next;
}

/**
 * Pure DOM factory for custom inline SVG glyphs using createElementNS.
 */
function buildGlyphSvg(primitives, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  for (const shape of primitives || []) {
    const node = document.createElementNS(SVG_NS, shape.tag);
    for (const [k, v] of Object.entries(shape.attrs || {})) {
      node.setAttribute(k, String(v));
    }
    svg.appendChild(node);
  }
  return svg;
}

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Binds Safari / legacy browser light-dismiss fallback for <dialog closedby="any">.
 */
function bindDialogLightDismiss(dialog) {
  if (!dialog) return;
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isDialogContent =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (isDialogContent) return;
      dialog.close();
    });
  }
}

class LuckyVaultApp {
  constructor() {
    this.game = new LuckyVaultGame();
    this.audio = new LuckyVaultAudio();
    this.career = loadCareer();

    this.selectedMode = 'classic';
    this.fastMode = false;
    this.isAnimating = false;
    this.selectedCellIdx = null;
    this.displayedCoins = 0;
    this.toastTimer = null;
    this.coinRafId = null;

    this.dom = this._queryDom();
    this.cellEls = [];
    this._initGrid();
    this._initDialogs();
    this._initCodexStatic();
    this._bindEvents();
    this._detectInitialMode();
    this._renderTitleCareer();
    this._registerServiceWorker();
  }

  _queryDom() {
    const byId = (id) => document.getElementById(id);
    return {
      menuBtn: byId('lv-menu-btn'),
      modePill: byId('lv-mode-pill'),
      coinsVal: byId('lv-coins-val'),
      coinsPill: document.querySelector('.lv-stat-pill--coins'),
      cycleLabel: byId('lv-cycle-label'),
      rentTarget: byId('lv-rent-target'),
      rentBar: byId('lv-rent-bar'),
      spinPips: byId('lv-spin-pips'),
      deckBtn: byId('lv-deck-btn'),
      deckCount: byId('lv-deck-count'),
      tokenPill: byId('lv-token-pill'),
      relicsBtn: byId('lv-relics-btn'),
      relicCount: byId('lv-relic-count'),
      speedBtn: byId('lv-speed-btn'),
      speedLabel: byId('lv-speed-label'),
      codexBtn: byId('lv-codex-btn'),
      muteBtn: byId('lv-mute-btn'),

      cabinet: byId('lv-cabinet'),
      statusText: byId('lv-status-text'),
      luckBadge: byId('lv-luck-badge'),
      boardFrame: byId('lv-board-frame'),
      grid: byId('lv-grid'),
      tetherSvg: byId('lv-tether-svg'),
      popupLayer: byId('lv-popup-layer'),

      lastPayout: byId('lv-last-payout'),
      payoutChips: byId('lv-payout-chips'),
      spinBtn: byId('lv-spin-btn'),
      spinBtnTitle: byId('lv-spin-btn-title'),
      spinBtnSub: byId('lv-spin-btn-sub'),

      openRelicsLink: byId('lv-open-relics-link'),
      relicRack: byId('lv-relic-rack'),
      inspectorBody: byId('lv-inspector-body'),
      feedCount: byId('lv-feed-count'),
      feedList: byId('lv-feed-list'),
      bestSpinRun: byId('lv-best-spin-run'),
      tokensSide: byId('lv-tokens-side'),
      totalSpins: byId('lv-total-spins'),
      toast: byId('lv-toast'),

      titleOverlay: byId('lv-title-overlay'),
      modeClassicBtn: byId('lv-mode-classic'),
      modeDailyBtn: byId('lv-mode-daily'),
      dailySeedLabel: byId('lv-daily-seed-label'),
      careerStrip: byId('lv-career-strip'),
      scheduleLabel: byId('lv-schedule-label'),
      rents: byId('lv-rents'),
      startBtn: byId('lv-start-btn'),
      titleCodexBtn: byId('lv-title-codex-btn'),

      draftOverlay: byId('lv-draft-overlay'),
      draftEyebrow: byId('lv-draft-eyebrow'),
      draftCoins: byId('lv-draft-coins'),
      draftDeckSize: byId('lv-draft-deck-size'),
      draftGrid: byId('lv-draft-grid'),
      rerollBtn: byId('lv-reroll-btn'),
      draftDeckBtn: byId('lv-draft-deck-btn'),
      skipBtn: byId('lv-skip-btn'),

      relicOverlay: byId('lv-relic-overlay'),
      relicSummary: byId('lv-relic-summary'),
      relicDraftGrid: byId('lv-relic-draft-grid'),

      endOverlay: byId('lv-end-overlay'),
      endEyebrow: byId('lv-end-eyebrow'),
      endTitle: byId('lv-end-title'),
      endDesc: byId('lv-end-desc'),
      summaryGrid: byId('lv-summary-grid'),
      endlessBtn: byId('lv-endless-btn'),
      retryBtn: byId('lv-retry-btn'),
      backTitleBtn: byId('lv-back-title-btn'),

      deckDialog: byId('lv-deck-dialog'),
      deckModalCount: byId('lv-deck-modal-count'),
      deckModalTokens: byId('lv-deck-modal-tokens'),
      deckList: byId('lv-deck-list'),

      relicsDialog: byId('lv-relics-dialog'),
      relicGallery: byId('lv-relic-gallery'),

      codexDialog: byId('lv-codex-dialog'),
      codexCombos: byId('lv-codex-combos'),
      codexSymbols: byId('lv-codex-symbols'),
      codexRules: byId('lv-codex-rules'),
    };
  }

  _initGrid() {
    const frag = document.createDocumentFragment();
    this.cellEls = [];
    for (let i = 0; i < GRID_SIZE; i += 1) {
      const cell = el('button', 'lv-cell is-empty');
      cell.type = 'button';
      cell.dataset.index = String(i);
      cell.setAttribute('role', 'gridcell');
      cell.setAttribute('aria-label', `轮盘槽位 ${i + 1}：空置`);
      cell.appendChild(el('span', 'lv-empty-socket'));

      cell.addEventListener('mouseenter', () => {
        if (!this.isAnimating) this._inspectCell(i, false);
      });
      cell.addEventListener('click', () => {
        if (!this.isAnimating) this._inspectCell(i, true);
      });

      this.cellEls.push(cell);
      frag.appendChild(cell);
    }
    this.dom.grid.replaceChildren(frag);
  }

  _initDialogs() {
    const dialogs = [this.dom.deckDialog, this.dom.relicsDialog, this.dom.codexDialog];
    for (const dlg of dialogs) {
      bindDialogLightDismiss(dlg);
    }

    document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-close-dialog');
        const dlg = document.getElementById(targetId);
        if (dlg && dlg.open) dlg.close();
      });
    });

    // Codex tab switching
    document.querySelectorAll('[data-codex-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const target = tabBtn.getAttribute('data-codex-tab');
        document.querySelectorAll('[data-codex-tab]').forEach((b) => {
          const active = b === tabBtn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        this.dom.codexCombos.hidden = target !== 'combos';
        this.dom.codexSymbols.hidden = target !== 'symbols';
        this.dom.codexRules.hidden = target !== 'rules';
      });
    });
  }

  _initCodexStatic() {
    // 1. Combo Archetypes
    const comboGrid = el('div', 'lv-combo-grid');
    for (const guide of COMBO_GUIDES) {
      const card = el('article', 'lv-combo-card');
      const title = el('h3', '', guide.title);
      title.style.color = guide.accent;
      card.appendChild(title);

      const iconsRow = el('div', 'lv-combo-icons');
      for (const symId of guide.symbols) {
        const spec = SYMBOLS[symId];
        if (!spec) continue;
        const pill = el('span', 'lv-combo-pill');
        pill.appendChild(buildGlyphSvg(spec.glyph));
        pill.appendChild(el('span', '', spec.name));
        iconsRow.appendChild(pill);
      }
      card.appendChild(iconsRow);
      card.appendChild(el('p', '', guide.tip));
      comboGrid.appendChild(card);
    }
    this.dom.codexCombos.replaceChildren(comboGrid);

    // 2. All 24 Symbols Codex
    const symGrid = el('div', 'lv-symbol-codex-grid');
    for (const spec of SYMBOL_LIST) {
      const card = el('article', 'lv-relic-card');
      const head = el('div', 'lv-relic-card-head');
      head.appendChild(buildGlyphSvg(spec.glyph));

      const meta = el('div', 'lv-insp-titles');
      const nameRow = el('div', 'lv-insp-name-row');
      nameRow.appendChild(el('strong', 'lv-insp-name', spec.name));
      const rMeta = RARITY_META[spec.rarity];
      const tag = el('span', 'lv-rarity-tag', rMeta.label);
      tag.style.color = rMeta.color;
      nameRow.appendChild(tag);
      nameRow.appendChild(el('span', 'lv-meta-chip lv-meta-chip--gold', `基础 +${spec.baseValue}`));
      meta.appendChild(nameRow);
      meta.appendChild(el('span', 'lv-panel-hint', spec.synergySummary));
      head.appendChild(meta);

      card.appendChild(head);
      card.appendChild(el('p', '', spec.desc));
      symGrid.appendChild(card);
    }
    this.dom.codexSymbols.replaceChildren(symGrid);
  }

  _bindEvents() {
    this.dom.modeClassicBtn.addEventListener('click', () => this._setSelectedMode('classic'));
    this.dom.modeDailyBtn.addEventListener('click', () => this._setSelectedMode('daily'));
    this.dom.startBtn.addEventListener('click', () => this._startRun(this.selectedMode));
    this.dom.titleCodexBtn.addEventListener('click', () => this._openCodex());

    this.dom.menuBtn.addEventListener('click', () => {
      if (this.isAnimating) return;
      this._renderTitleCareer();
      this.dom.titleOverlay.hidden = false;
    });

    this.dom.spinBtn.addEventListener('click', () => this._handlePrimaryAction());
    this.dom.deckBtn.addEventListener('click', () => this._openDeckDialog());
    this.dom.draftDeckBtn.addEventListener('click', () => this._openDeckDialog());
    this.dom.relicsBtn.addEventListener('click', () => this._openRelicsDialog());
    this.dom.openRelicsLink.addEventListener('click', () => this._openRelicsDialog());
    this.dom.codexBtn.addEventListener('click', () => this._openCodex());

    this.dom.speedBtn.addEventListener('click', () => this._toggleSpeed());
    this.dom.muteBtn.addEventListener('click', () => this._toggleMute());

    this.dom.rerollBtn.addEventListener('click', () => this._handleReroll());
    this.dom.skipBtn.addEventListener('click', () => this._handleSkipDraft());

    this.dom.endlessBtn.addEventListener('click', () => this._handleEnterEndless());
    this.dom.retryBtn.addEventListener('click', () => this._startRun(this.selectedMode));
    this.dom.backTitleBtn.addEventListener('click', () => {
      this.dom.endOverlay.hidden = true;
      this._renderTitleCareer();
      this.dom.titleOverlay.hidden = false;
    });

    window.addEventListener('resize', () => {
      if (this.game.lastSpinResult && !this.isAnimating) {
        this._drawTetherArcs(this.game.lastSpinResult.synergyArcs, false);
      }
    });

    window.addEventListener('keydown', (e) => this._handleKeydown(e));
  }

  _detectInitialMode() {
    const today = getDailyKey();
    this.dom.dailySeedLabel.textContent = `今日种子 ${today} · 每日唯一序列`;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('mode') === 'daily') {
        this._setSelectedMode('daily');
      }
    } catch {
      // ignore
    }
  }

  _setSelectedMode(mode) {
    this.selectedMode = mode === 'daily' ? 'daily' : 'classic';
    this.dom.modeClassicBtn.classList.toggle('is-active', this.selectedMode === 'classic');
    this.dom.modeClassicBtn.setAttribute('aria-checked', String(this.selectedMode === 'classic'));
    this.dom.modeDailyBtn.classList.toggle('is-active', this.selectedMode === 'daily');
    this.dom.modeDailyBtn.setAttribute('aria-checked', String(this.selectedMode === 'daily'));
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }

  _hasOpenDialog() {
    return (
      (this.dom.deckDialog && this.dom.deckDialog.open) ||
      (this.dom.relicsDialog && this.dom.relicsDialog.open) ||
      (this.dom.codexDialog && this.dom.codexDialog.open)
    );
  }

  _handleKeydown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (this._hasOpenDialog()) return;

    const key = e.key.toLowerCase();

    if (key === 'm') {
      e.preventDefault();
      this._toggleMute();
      return;
    }
    if (key === 'f') {
      e.preventDefault();
      this._toggleSpeed();
      return;
    }
    if (key === '?' || (e.shiftKey && key === '/')) {
      e.preventDefault();
      this._openCodex();
      return;
    }

    if (!this.dom.titleOverlay.hidden) {
      if (key === ' ' || key === 'enter') {
        e.preventDefault();
        this._startRun(this.selectedMode);
      }
      return;
    }

    if (key === 'd') {
      e.preventDefault();
      this._openDeckDialog();
      return;
    }
    if (key === 'i') {
      e.preventDefault();
      this._openRelicsDialog();
      return;
    }

    if (this.isAnimating) return;

    if (!this.dom.draftOverlay.hidden && this.game.phase === 'draft') {
      if (key === '1' || key === '2' || key === '3') {
        e.preventDefault();
        this._handlePickSymbol(Number(key) - 1);
      } else if (key === 'r') {
        e.preventDefault();
        this._handleReroll();
      } else if (key === 's') {
        e.preventDefault();
        this._handleSkipDraft();
      }
      return;
    }

    if (!this.dom.relicOverlay.hidden && this.game.phase === 'relic_draft') {
      if (key === '1' || key === '2' || key === '3') {
        const relicId = this.game.relicChoices[Number(key) - 1];
        if (relicId) {
          e.preventDefault();
          this._handlePickRelic(relicId);
        }
      }
      return;
    }

    if (key === ' ' || key === 'enter') {
      if (!this.dom.endOverlay.hidden) return;
      e.preventDefault();
      this._handlePrimaryAction();
    }
  }

  _toggleSpeed() {
    this.fastMode = !this.fastMode;
    this.dom.speedLabel.textContent = this.fastMode ? '2×' : '1×';
    this.dom.speedBtn.setAttribute('aria-pressed', String(this.fastMode));
    this._showToast(this.fastMode ? '已切换至 2× 极速结算' : '已切换至 1× 标准节奏');
  }

  _toggleMute() {
    const muted = this.audio.toggleMute();
    this.dom.muteBtn.setAttribute('aria-pressed', String(muted));
    this.dom.muteBtn.textContent = muted ? '✕' : '♪';
    this._showToast(muted ? '游戏音效已静音' : '游戏音效已开启');
  }

  _showToast(message) {
    this.dom.toast.textContent = message;
    this.dom.toast.hidden = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.dom.toast.hidden = true;
    }, 2400);
  }

  _startRun(mode) {
    this.game.start({ mode });
    this.career = recordRunStats(this.career, this.game.getSnapshot(), { isNewRun: true });
    saveCareer(this.career);

    this.displayedCoins = 0;
    this.selectedCellIdx = null;
    this.dom.titleOverlay.hidden = true;
    this.dom.draftOverlay.hidden = true;
    this.dom.relicOverlay.hidden = true;
    this.dom.endOverlay.hidden = true;
    this._clearTethers();
    this.dom.popupLayer.replaceChildren();
    this.dom.cabinet.classList.remove('is-high-combo');

    this._renderAll();
    this.dom.statusText.textContent =
      mode === 'daily'
        ? `每日种子 ${this.game.dailyKey} 已就绪 · 按 Space 启动首轮旋转`
        : '机械金库已上膛 · 按 Space 或点击右侧黄铜拉杆启动！';
    this.audio.playDraftPick(false);
  }

  _handlePrimaryAction() {
    if (this.isAnimating) return;
    if (this.game.phase === 'ready') {
      this._runSpinSequence();
    } else if (this.game.phase === 'rent') {
      this._handlePayRent();
    }
  }

  async _runSpinSequence() {
    this.isAnimating = true;
    this.selectedCellIdx = null;
    this._clearTethers();
    this.dom.popupLayer.replaceChildren();
    this.dom.cabinet.classList.remove('is-high-combo');
    this.dom.spinBtn.disabled = true;
    this.dom.spinBtnTitle.textContent = '轮盘旋转中…';
    this.dom.spinBtnSub.textContent = '正在锁定 5×4 符文舱';
    this.dom.statusText.textContent = '黄铜轮盘高速运转中…';

    const prevCoins = this.game.coins;
    const res = this.game.spin();
    if (!res.ok) {
      this.isAnimating = false;
      this._renderControls();
      return;
    }

    const speed = this.fastMode ? 0.45 : 1;
    this.audio.playReelSpin(this.fastMode);

    // Phase 1: Spin blur animation across all 20 slots
    for (const cellEl of this.cellEls) {
      cellEl.classList.remove('is-locked', 'is-synergy-gold', 'is-synergy-cyan', 'is-synergy-crimson', 'is-highlighted');
      cellEl.classList.add('is-spinning');
    }

    // Staggered column lock-in (5 mechanical columns)
    await sleep(Math.round(110 * speed));
    for (let col = 0; col < GRID_COLS; col += 1) {
      for (let row = 0; row < 4; row += 1) {
        const idx = row * GRID_COLS + col;
        this._renderSingleCell(idx, res.cells[idx], false);
        const cellEl = this.cellEls[idx];
        cellEl.classList.remove('is-spinning');
        cellEl.classList.add('is-locked');
      }
      this.audio.playReelStop(col);
      await sleep(Math.round(58 * speed));
    }

    // Phase 2: Sequential luminous synergy tether arcs + popups!
    const arcs = res.synergyArcs;
    if (arcs.length > 0) {
      this.dom.statusText.textContent = `触发 ${arcs.length} 条联携能量链路！`;
      if (arcs.length >= 4 || res.totalPayout >= 40) {
        this.dom.cabinet.classList.add('is-high-combo');
      }

      const shownArcs = [];
      const maxSteps = Math.min(arcs.length, this.fastMode ? 8 : 14);
      const batchSize = Math.ceil(arcs.length / maxSteps);

      for (let i = 0; i < arcs.length; i += batchSize) {
        const batch = arcs.slice(i, i + batchSize);
        for (const arc of batch) {
          shownArcs.push(arc);
          this._pulseCellsForArc(arc);
          this._spawnArcPopup(arc);
        }
        this._drawTetherArcs(shownArcs, true);
        const lead = batch[0];
        this.audio.playSynergyBoom(Math.floor(i / batchSize), {
          isMult: lead.mult > 1,
          isExplosive: lead.type === 'destroy' || lead.type === 'unlock' || lead.type === 'detonate',
        });
        await sleep(Math.round((this.fastMode ? 75 : 150)));
      }
    }

    // Phase 3: Reveal final cell payouts & destroyed states
    let tickIdx = 0;
    for (let idx = 0; idx < GRID_SIZE; idx += 1) {
      const cellData = res.cells[idx];
      if (!cellData) continue;
      this._renderSingleCell(idx, cellData, true);
      if (cellData.payout > 0) {
        if (tickIdx < 6) {
          this.audio.playCoinTick(tickIdx);
        }
        if (cellData.payout >= 8) {
          this._spawnCellPopup(idx, `+${cellData.payout}`, cellData.multiplier > 1 ? 'cyan' : 'gold');
        }
        tickIdx += 1;
      }
    }

    // Roll coins counter & persist career records
    this._animateCoinsCounter(prevCoins, this.game.coins);
    this.career = recordRunStats(this.career, this.game.getSnapshot());
    saveCareer(this.career);

    if (res.totalPayout >= 25) {
      this.audio.playPayoutFanfare(res.totalPayout);
    }

    this._renderHud();
    this._renderFeed(res);
    this._renderPayoutSummary(res);
    this._renderRelicRack();
    this._renderQuickStats();

    if (res.spawnedCount > 0) {
      const names = res.spawnedIds.map((id) => SYMBOLS[id]?.name || id).join('、');
      this._showToast(`矿脉产出新宝石加入牌库：${names}！`);
    } else if (res.relicNotes.length > 0) {
      this._showToast(res.relicNotes.join(' · '));
    }

    // Hold briefly so player savors the glowing energy grid & final numbers
    await sleep(Math.round(this.fastMode ? 240 : 480));
    this.isAnimating = false;
    this._renderControls();

    if (this.game.phase === 'draft') {
      this.dom.statusText.textContent =
        arcs.length > 0
          ? `本旋爆发 +${res.totalPayout} 金币（${arcs.length} 条联携）· 请挑选新符文！`
          : `本旋结算 +${res.totalPayout} 金币 · 挑选互补符文以激活高倍联携！`;
      this._openDraftOverlay();
    } else if (this.game.phase === 'rent') {
      const met = this.game.coins >= this.game.getRentTarget();
      this.dom.statusText.textContent = met
        ? `本周期结束！金库余额已达标，点击按钮上缴周期配额 ${this.game.getRentTarget()} 金币！`
        : `本周期结束！距离本轮租金目标 ${this.game.getRentTarget()} 还差 ${this.game.getRentTarget() - this.game.coins} 金币。`;
    }
  }

  _animateCoinsCounter(fromVal, toVal) {
    if (this.coinRafId) cancelAnimationFrame(this.coinRafId);
    const start = performance.now();
    const duration = this.fastMode ? 220 : 420;
    this.dom.coinsPill.classList.add('is-bump');

    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      this.displayedCoins = Math.round(fromVal + (toVal - fromVal) * eased);
      this.dom.coinsVal.textContent = String(this.displayedCoins);
      if (t < 1) {
        this.coinRafId = requestAnimationFrame(step);
      } else {
        this.displayedCoins = toVal;
        this.dom.coinsVal.textContent = String(toVal);
        setTimeout(() => this.dom.coinsPill.classList.remove('is-bump'), 160);
      }
    };
    this.coinRafId = requestAnimationFrame(step);
  }

  _pulseCellsForArc(arc) {
    const cls =
      arc.color === 'cyan' || arc.color === 'teal'
        ? 'is-synergy-cyan'
        : arc.color === 'crimson'
          ? 'is-synergy-crimson'
          : 'is-synergy-gold';

    for (const idx of [arc.fromIdx, arc.toIdx]) {
      const cellEl = this.cellEls[idx];
      if (!cellEl) continue;
      cellEl.classList.remove('is-synergy-gold', 'is-synergy-cyan', 'is-synergy-crimson');
      void cellEl.offsetWidth;
      cellEl.classList.add(cls);
    }
  }

  _spawnArcPopup(arc) {
    let text = '';
    if (arc.mult > 1) {
      text = `×${arc.mult}!`;
    } else if (arc.permGain) {
      text = `永久 +${arc.permGain}`;
    } else if (arc.delta > 0) {
      text = `+${arc.delta}`;
    } else if (arc.type === 'luck') {
      text = '幸运 +12%';
    }
    if (!text) return;
    this._spawnCellPopup(arc.toIdx, text, arc.color || 'gold');
  }

  _spawnCellPopup(cellIndex, text, tone = 'gold') {
    const cellEl = this.cellEls[cellIndex];
    if (!cellEl) return;
    const frameRect = this.dom.boardFrame.getBoundingClientRect();
    const cellRect = cellEl.getBoundingClientRect();
    if (frameRect.width === 0 || cellRect.width === 0) return;

    const x = cellRect.left - frameRect.left + cellRect.width * 0.5;
    const y = cellRect.top - frameRect.top + cellRect.height * 0.3;

    const badge = el('span', `lv-popup lv-popup--${tone}`, text);
    badge.style.left = `${x}px`;
    badge.style.top = `${y}px`;
    this.dom.popupLayer.appendChild(badge);
    setTimeout(() => badge.remove(), 1000);
  }

  _clearTethers() {
    this.dom.tetherSvg.replaceChildren();
  }

  /**
   * Draws luminous golden & cyan SVG energy tether arcs between interacting cells on the 5×4 grid.
   */
  _drawTetherArcs(arcs, animate = true) {
    const svg = this.dom.tetherSvg;
    svg.replaceChildren();
    if (!arcs || arcs.length === 0) return;

    const frameRect = this.dom.boardFrame.getBoundingClientRect();
    if (frameRect.width === 0 || frameRect.height === 0) return;

    svg.setAttribute('viewBox', `0 0 ${frameRect.width} ${frameRect.height}`);

    const getCenter = (idx) => {
      const cellEl = this.cellEls[idx];
      if (!cellEl) return null;
      const r = cellEl.getBoundingClientRect();
      return {
        x: r.left - frameRect.left + r.width / 2,
        y: r.top - frameRect.top + r.height / 2,
        w: r.width,
        h: r.height,
      };
    };

    const frag = document.createDocumentFragment();
    const pairCounts = new Map();

    for (const arc of arcs) {
      const p1 = getCenter(arc.fromIdx);
      const p2 = getCenter(arc.toIdx);
      if (!p1 || !p2) continue;

      const strokeColor = ARC_COLORS[arc.color] || ARC_COLORS.gold;

      if (arc.fromIdx === arc.toIdx) {
        // Self-scaling halo ring (Safe / Clover)
        const ring = document.createElementNS(SVG_NS, 'circle');
        ring.setAttribute('cx', String(p1.x));
        ring.setAttribute('cy', String(p1.y));
        ring.setAttribute('r', String(Math.min(p1.w, p1.h) * 0.42));
        ring.setAttribute('fill', 'none');
        ring.setAttribute('stroke', strokeColor);
        ring.setAttribute('stroke-width', '2.6');
        ring.setAttribute('stroke-dasharray', '6 4');
        ring.setAttribute('opacity', '0.88');
        frag.appendChild(ring);
        continue;
      }

      const pairKey = `${Math.min(arc.fromIdx, arc.toIdx)}-${Math.max(arc.fromIdx, arc.toIdx)}`;
      const count = pairCounts.get(pairKey) || 0;
      pairCounts.set(pairKey, count + 1);

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;
      const bend = (count % 2 === 0 ? 1 : -1) * (14 + count * 8);
      const cx = (p1.x + p2.x) / 2 + nx * bend;
      const cy = (p1.y + p2.y) / 2 + ny * bend;

      const pathD = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;

      const glow = document.createElementNS(SVG_NS, 'path');
      glow.setAttribute('d', pathD);
      glow.setAttribute('class', 'lv-tether-glow');
      glow.setAttribute('stroke', strokeColor);
      frag.appendChild(glow);

      const core = document.createElementNS(SVG_NS, 'path');
      core.setAttribute('d', pathD);
      core.setAttribute('class', 'lv-tether-core');
      core.setAttribute('stroke', strokeColor);
      if (!animate) core.style.animation = 'none';
      frag.appendChild(core);

      for (const pt of [p1, p2]) {
        const node = document.createElementNS(SVG_NS, 'circle');
        node.setAttribute('cx', pt.x.toFixed(1));
        node.setAttribute('cy', pt.y.toFixed(1));
        node.setAttribute('r', '4.2');
        node.setAttribute('fill', strokeColor);
        node.setAttribute('class', 'lv-tether-node');
        frag.appendChild(node);
      }
    }

    svg.appendChild(frag);
  }

  _renderSingleCell(idx, cellData, showPayout = true) {
    const cellEl = this.cellEls[idx];
    if (!cellEl) return;

    cellEl.classList.remove('is-empty', 'is-selected');
    cellEl.removeAttribute('data-rarity');

    if (!cellData) {
      cellEl.classList.add('is-empty');
      cellEl.setAttribute('aria-label', `轮盘槽位 ${idx + 1}：空置`);
      cellEl.replaceChildren(el('span', 'lv-empty-socket'));
      return;
    }

    const spec = SYMBOLS[cellData.id];
    cellEl.dataset.rarity = spec.rarity;
    cellEl.setAttribute(
      'aria-label',
      `${spec.name}，基础 ${cellData.baseVal}${cellData.multiplier > 1 ? `，倍率 ×${cellData.multiplier}` : ''}，本旋收益 ${cellData.payout}`
    );

    const frag = document.createDocumentFragment();
    frag.appendChild(buildGlyphSvg(spec.glyph, 'lv-cell-glyph'));
    frag.appendChild(el('span', 'lv-cell-name', spec.name));

    if (cellData.permBonus > 0) {
      frag.appendChild(el('span', 'lv-cell-perm lv-num', `★+${cellData.permBonus}`));
    }

    if (showPayout && cellData.multiplier > 1) {
      frag.appendChild(el('span', 'lv-cell-mult lv-num', `×${cellData.multiplier}`));
    }

    if (showPayout && cellData.payout > 0) {
      frag.appendChild(el('span', 'lv-cell-payout lv-num', `+${cellData.payout}`));
    }

    if (showPayout && cellData.destroyed) {
      const label =
        cellData.id === 'ore' || cellData.id === 'crystal_vein'
          ? '已开采'
          : cellData.id === 'chest' || cellData.id === 'key'
            ? '已开启'
            : cellData.id === 'milk'
              ? '已饮用'
              : cellData.id === 'pearl'
                ? '已采集'
                : '已清理';
      frag.appendChild(el('span', 'lv-cell-destroyed-tag', label));
    }

    cellEl.replaceChildren(frag);
    if (this.selectedCellIdx === idx) {
      cellEl.classList.add('is-selected');
    }
  }

  _inspectCell(idx, lockSelection = false) {
    const cellData = this.game.grid[idx];
    if (!cellData) return;
    if (lockSelection) {
      this.selectedCellIdx = idx;
      this.cellEls.forEach((c, i) => c.classList.toggle('is-selected', i === idx));
    }

    const spec = SYMBOLS[cellData.id];
    const rMeta = RARITY_META[spec.rarity];
    const frag = document.createDocumentFragment();

    const head = el('div', 'lv-insp-head');
    head.appendChild(buildGlyphSvg(spec.glyph, 'lv-insp-icon'));
    const titles = el('div', 'lv-insp-titles');

    const nameRow = el('div', 'lv-insp-name-row');
    nameRow.appendChild(el('strong', 'lv-insp-name', spec.name));
    const rTag = el('span', 'lv-rarity-tag', rMeta.label);
    rTag.style.color = rMeta.color;
    nameRow.appendChild(rTag);
    nameRow.appendChild(
      el(
        'span',
        'lv-meta-chip lv-meta-chip--gold lv-num',
        `当前基础 +${cellData.baseVal}${cellData.permBonus > 0 ? ` (含成长 +${cellData.permBonus})` : ''}`
      )
    );
    titles.appendChild(nameRow);

    const spinStat = el(
      'span',
      'lv-panel-hint lv-num',
      `本旋结算：+${cellData.payout}${cellData.multiplier > 1 ? `（×${cellData.multiplier}）` : ''}${cellData.destroyed ? ' · 已消耗移除' : ''}`
    );
    titles.appendChild(spinStat);
    head.appendChild(titles);
    frag.appendChild(head);

    frag.appendChild(el('p', 'lv-insp-desc', spec.desc));

    if (spec.synergyPartners.length > 0) {
      const partnersRow = el('div', 'lv-insp-partners');
      partnersRow.appendChild(el('span', 'lv-panel-hint', '最佳搭档：'));
      for (const pid of spec.synergyPartners) {
        if (!SYMBOLS[pid]) continue;
        partnersRow.appendChild(el('span', 'lv-meta-chip lv-meta-chip--cyan', SYMBOLS[pid].name));
      }
      frag.appendChild(partnersRow);
    }

    this.dom.inspectorBody.replaceChildren(frag);

    // Highlight arcs involving this cell!
    if (this.game.lastSpinResult && this.game.lastSpinResult.synergyArcs.length > 0) {
      const related = this.game.lastSpinResult.synergyArcs.filter(
        (a) => a.fromIdx === idx || a.toIdx === idx
      );
      if (related.length > 0) {
        this._drawTetherArcs(related, true);
      } else {
        this._drawTetherArcs(this.game.lastSpinResult.synergyArcs, false);
      }
    }
  }

  _renderAll() {
    this._renderHud();
    this._renderControls();
    this._renderRelicRack();
    this._renderQuickStats();
    for (let i = 0; i < GRID_SIZE; i += 1) {
      this._renderSingleCell(i, this.game.grid[i], true);
    }
    if (this.game.lastSpinResult) {
      this._renderFeed(this.game.lastSpinResult);
      this._renderPayoutSummary(this.game.lastSpinResult);
    } else {
      this.dom.feedCount.textContent = '0 条';
      this.dom.feedList.replaceChildren(
        el('li', 'lv-empty-note', '按下旋转金库，触发相邻联携后将在此实时列出每条能量链路。')
      );
      this.dom.lastPayout.textContent = '+0';
      this.dom.payoutChips.replaceChildren(
        el('span', 'lv-meta-chip', '基础 +0'),
        el('span', 'lv-meta-chip', '联携 0 次')
      );
    }
  }

  _renderHud() {
    const snap = this.game.getSnapshot();
    this.dom.coinsVal.textContent = String(snap.coins);
    this.displayedCoins = snap.coins;

    if (snap.endless) {
      this.dom.modePill.textContent = `无尽模式 · 周期 #${snap.rentIndex + 1}`;
      this.dom.cycleLabel.textContent = `无尽 #${snap.rentIndex + 1}`;
    } else {
      this.dom.modePill.textContent = snap.mode === 'daily' ? `每日种子 ${snap.dailyKey}` : '经典模式';
      this.dom.cycleLabel.textContent = `租金 ${snap.rentIndex + 1} / ${RENT_SCHEDULE.length}`;
    }

    this.dom.rentTarget.textContent = `目标 ${snap.rentTarget}`;
    const pct = Math.min(100, Math.round((snap.coins / Math.max(1, snap.rentTarget)) * 100));
    this.dom.rentBar.style.width = `${pct}%`;
    this.dom.rentBar.classList.toggle('is-met', snap.coins >= snap.rentTarget);

    // Render 5 visual spin pips
    const pipsFrag = document.createDocumentFragment();
    for (let i = 0; i < SPINS_PER_CYCLE; i += 1) {
      const active = i < snap.spinsLeft;
      const isLast = active && snap.spinsLeft === 1 && i === 0;
      const pip = el('span', `lv-pip${active ? ' is-active' : ''}${isLast ? ' is-last' : ''}`);
      pipsFrag.appendChild(pip);
    }
    this.dom.spinPips.replaceChildren(pipsFrag);

    this.dom.deckCount.textContent = String(snap.deckCount);
    this.dom.tokenPill.textContent = `✂ ${snap.removalTokens}`;
    this.dom.relicCount.textContent = String(snap.relics.length);

    // Luck badge
    const totalLuckPct = Math.round(
      (this.game.nextDraftLuckBonus + (this.game.hasRelic('lucky_compass') ? 0.25 : 0)) * 100
    );
    if (totalLuckPct > 0) {
      this.dom.luckBadge.textContent = `🍀 幸运 +${totalLuckPct}%`;
      this.dom.luckBadge.hidden = false;
    } else {
      this.dom.luckBadge.hidden = true;
    }
  }

  _renderControls() {
    const btn = this.dom.spinBtn;
    btn.classList.remove('is-rent-ready', 'is-rent-danger');

    if (this.game.phase === 'ready') {
      btn.disabled = false;
      this.dom.spinBtnTitle.textContent = '旋转金库';
      this.dom.spinBtnSub.textContent = `Space · 本周期剩余 ${this.game.spinsLeft} 旋`;
    } else if (this.game.phase === 'rent') {
      const target = this.game.getRentTarget();
      const canPay = this.game.coins >= target;
      btn.disabled = false;
      btn.classList.add(canPay ? 'is-rent-ready' : 'is-rent-danger');
      this.dom.spinBtnTitle.textContent = canPay ? `上缴周期配额 (${target})` : `配额不足 (${this.game.coins}/${target})`;
      this.dom.spinBtnSub.textContent = canPay ? 'Space · 达标解锁遗物三选一!' : 'Space · 查看本局结算';
    } else {
      btn.disabled = true;
      this.dom.spinBtnTitle.textContent = this.game.phase === 'draft' ? '请先完成三选一' : '等待选择';
      this.dom.spinBtnSub.textContent = '完成后即可继续旋转';
    }
  }

  _renderPayoutSummary(res) {
    this.dom.lastPayout.textContent = `+${res.totalPayout}`;
    const chips = [
      el('span', 'lv-meta-chip lv-num', `基础 +${res.baseTotal}`),
      el('span', 'lv-meta-chip lv-meta-chip--gold lv-num', `联携 ${res.synergyArcs.length} 次`),
    ];
    if (res.maxMult > 1) {
      chips.push(el('span', 'lv-meta-chip lv-meta-chip--cyan lv-num', `最高 ×${res.maxMult}`));
    }
    if (res.relicBonus > 0) {
      chips.push(el('span', 'lv-meta-chip lv-meta-chip--gold lv-num', `遗物 +${res.relicBonus}`));
    }
    this.dom.payoutChips.replaceChildren(...chips);
  }

  _renderFeed(res) {
    const arcs = res.synergyArcs || [];
    this.dom.feedCount.textContent = `${arcs.length} 条`;

    if (arcs.length === 0) {
      this.dom.feedList.replaceChildren(
        el('li', 'lv-empty-note', '本次旋转未触发相邻联携；挑选互补符文并用移除券清理杂项，可迅速提高联携爆发率！')
      );
      return;
    }

    const frag = document.createDocumentFragment();
    arcs.forEach((arc) => {
      const li = el('li', 'lv-feed-item');
      li.tabIndex = 0;
      li.appendChild(el('span', '', arc.label));

      let badgeText = '';
      if (arc.mult > 1) badgeText = `×${arc.mult}`;
      else if (arc.permGain) badgeText = `★+${arc.permGain}`;
      else if (arc.delta > 0) badgeText = `+${arc.delta}`;
      else badgeText = '触发';

      const badge = el('strong', `lv-feed-badge lv-feed-badge--${arc.color || 'gold'} lv-num`, badgeText);
      li.appendChild(badge);

      const highlightArc = () => {
        this._drawTetherArcs([arc], true);
        this.cellEls.forEach((c, idx) =>
          c.classList.toggle('is-highlighted', idx === arc.fromIdx || idx === arc.toIdx)
        );
      };
      const restoreAll = () => {
        this.cellEls.forEach((c) => c.classList.remove('is-highlighted'));
        if (this.game.lastSpinResult) {
          this._drawTetherArcs(this.game.lastSpinResult.synergyArcs, false);
        }
      };

      li.addEventListener('mouseenter', highlightArc);
      li.addEventListener('focus', highlightArc);
      li.addEventListener('mouseleave', restoreAll);
      li.addEventListener('blur', restoreAll);
      li.addEventListener('click', () => {
        highlightArc();
        this._inspectCell(arc.toIdx, true);
      });

      frag.appendChild(li);
    });
    this.dom.feedList.replaceChildren(frag);
  }

  _renderRelicRack() {
    if (this.game.relics.length === 0) {
      this.dom.relicRack.replaceChildren(
        el('p', 'lv-empty-note', '支付首轮租金（25 金币）后即可挑选首件规则遗物！')
      );
      return;
    }
    const frag = document.createDocumentFragment();
    for (const rid of this.game.relics) {
      const r = RELICS[rid];
      if (!r) continue;
      const chip = el('button', 'lv-relic-token');
      chip.type = 'button';
      chip.title = `${r.name}：${r.desc}`;
      chip.appendChild(buildGlyphSvg(r.glyph));
      chip.appendChild(el('span', '', r.name));
      chip.addEventListener('click', () => this._openRelicsDialog());
      frag.appendChild(chip);
    }
    this.dom.relicRack.replaceChildren(frag);
  }

  _renderQuickStats() {
    this.dom.bestSpinRun.textContent = String(this.game.bestSpin);
    this.dom.tokensSide.textContent = String(this.game.removalTokens);
    this.dom.totalSpins.textContent = String(this.game.totalSpins);
  }

  /* ------------------------------------------------------------------------
     Symbol 1-of-3 Draft Flow
     ------------------------------------------------------------------------ */
  _openDraftOverlay() {
    this.dom.draftCoins.textContent = String(this.game.coins);
    this.dom.draftDeckSize.textContent = String(this.game.deck.length);

    const cost = this.game.getRerollCost();
    this.dom.rerollBtn.textContent = cost === 0 ? '免费刷新选牌 (R)' : `刷新选牌 (${cost} 金币 · R)`;
    this.dom.rerollBtn.disabled = this.game.coins < cost;

    const luckPct = Math.round(
      (this.game.nextDraftLuckBonus + (this.game.hasRelic('lucky_compass') ? 0.25 : 0)) * 100
    );
    this.dom.draftEyebrow.textContent =
      luckPct > 0 ? `VAULT DRAFT · 幸运加权 +${luckPct}%` : 'VAULT DRAFT · 符文三选一';

    const { gap, current, needed, choices } = this.game.getDraftForecast();
    const budget = gap ? `差 ${gap} 金 · 剩 ${this.game.spinsLeft} 转，每转约需 ${needed} 金` : '本期租金已备齐';
    document.getElementById('lv-draft-desc').textContent =
      `${budget}。当前每转基础均值 ${Number(current.toFixed(2))} 金，不含联携。`;
    const frag = document.createDocumentFragment();
    this.game.draftChoices.forEach((symbolId, idx) => {
      const spec = SYMBOLS[symbolId];
      const rMeta = RARITY_META[spec.rarity];
      const { base, change, matches } = choices[idx];

      const card = el('button', 'lv-draft-card');
      card.type = 'button';
      card.dataset.rarity = spec.rarity;

      card.appendChild(el('span', 'lv-draft-hotkey', String(idx + 1)));

      const top = el('div', 'lv-draft-card-top');
      top.appendChild(buildGlyphSvg(spec.glyph, 'lv-draft-svg'));

      const titleCol = el('div', 'lv-draft-title-col');
      titleCol.appendChild(el('strong', 'lv-draft-name', spec.name));
      const badges = el('div', 'lv-draft-badges');
      const rTag = el('span', 'lv-rarity-tag', rMeta.label);
      rTag.style.color = rMeta.color;
      badges.appendChild(rTag);
      const delta = Number(change.toFixed(2));
      const income = el('span', 'lv-meta-chip lv-meta-chip--gold lv-num', `每转 ${delta > 0 ? '+' : ''}${delta}`);
      income.title = `符文基础产出 ${base} 金，已计入遗物和牌库抽取概率`;
      badges.appendChild(income);
      titleCol.appendChild(badges);
      top.appendChild(titleCol);
      card.appendChild(top);

      card.appendChild(el('p', 'lv-draft-desc', spec.desc));

      if (matches.length > 0) {
        card.appendChild(el('div', 'lv-synergy-hit', `⚡ 联携命中：${matches.slice(0, 3).join(' / ')}`));
      } else {
        card.appendChild(el('div', 'lv-synergy-hint', spec.synergySummary));
      }

      card.addEventListener('click', () => this._handlePickSymbol(idx));
      frag.appendChild(card);
    });

    this.dom.draftGrid.replaceChildren(frag);
    this.dom.draftOverlay.hidden = false;
  }

  _handlePickSymbol(choiceIndex) {
    const res = this.game.draftSymbol(choiceIndex);
    if (!res.ok) return;
    this.audio.playDraftPick(false);
    this.dom.draftOverlay.hidden = true;
    this._renderHud();
    this._renderControls();
    this._showToast(`已加入【${res.spec.name}】至金库牌库！`);
  }

  _handleSkipDraft() {
    const res = this.game.skipDraft();
    if (!res.ok) return;
    this.dom.draftOverlay.hidden = true;
    this._renderHud();
    this._renderControls();
    this._showToast('已跳过选牌，保持牌库精简！');
  }

  _handleReroll() {
    const res = this.game.rerollDraft();
    if (!res.ok) {
      this._showToast(res.reason || '无法刷新');
      return;
    }
    this.audio.playCoinTick(4);
    this._renderHud();
    this._openDraftOverlay();
    this._showToast(res.cost === 0 ? '发条重掷轮：免费刷新选牌！' : `花费 ${res.cost} 金币刷新选牌`);
  }

  /* ------------------------------------------------------------------------
     Rent Payment, Relic Draft, Victory & Endless Mode
     ------------------------------------------------------------------------ */
  _handlePayRent() {
    const res = this.game.payRent();
    if (!res.ok) return;

    this.career = recordRunStats(this.career, this.game.getSnapshot(), {
      isVictory: Boolean(res.victory),
    });
    saveCareer(this.career);
    this._renderHud();
    this._renderQuickStats();

    if (res.bankrupt) {
      this.audio.playBankrupt();
      this._openEndOverlay(false, res);
      return;
    }

    this.audio.playRentPaid();

    const bonusParts = [`租金 -${res.rentPaid}`, `移除券 +${res.tokensGranted}`];
    if (res.phoenixScaled > 0) {
      bonusParts.push(`涅槃金羽 ×${res.phoenixScaled} 永久 +${res.phoenixGain}`);
    }
    if (res.interestEarned > 0) {
      bonusParts.push(`复利账簿利息 +${res.interestEarned}`);
    }
    const summaryText = bonusParts.join(' · ');

    if (res.victory) {
      this._openEndOverlay(true, res, summaryText);
      return;
    }

    if (this.game.phase === 'relic_draft') {
      this._openRelicDraftOverlay(summaryText);
    } else {
      this._renderControls();
      this._showToast(`租金结清！${summaryText} · 已集齐全部遗物，奖励 +150 金币与 +2 移除券！`);
    }
  }

  _openRelicDraftOverlay(summaryText) {
    this.dom.relicSummary.textContent = `${summaryText} ｜ 下一周期目标：${this.game.getRentTarget()} 金币`;
    const frag = document.createDocumentFragment();

    this.game.relicChoices.forEach((relicId, idx) => {
      const r = RELICS[relicId];
      const card = el('button', 'lv-draft-card');
      card.type = 'button';
      card.dataset.rarity = 'legendary';
      card.appendChild(el('span', 'lv-draft-hotkey', String(idx + 1)));

      const top = el('div', 'lv-draft-card-top');
      top.appendChild(buildGlyphSvg(r.glyph, 'lv-draft-svg'));
      const titleCol = el('div', 'lv-draft-title-col');
      titleCol.appendChild(el('strong', 'lv-draft-name', r.name));
      titleCol.appendChild(el('span', 'lv-meta-chip lv-meta-chip--cyan', r.tagline));
      top.appendChild(titleCol);
      card.appendChild(top);

      card.appendChild(el('p', 'lv-draft-desc', r.desc));
      card.addEventListener('click', () => this._handlePickRelic(relicId));
      frag.appendChild(card);
    });

    this.dom.relicDraftGrid.replaceChildren(frag);
    this.dom.relicOverlay.hidden = false;
  }

  _handlePickRelic(relicId) {
    const res = this.game.pickRelic(relicId);
    if (!res.ok) return;
    this.audio.playDraftPick(true);
    this.dom.relicOverlay.hidden = true;
    this._renderAll();
    const extra = res.immediate && res.immediate.length > 0 ? `（${res.immediate.join('，')}）` : '';
    this._showToast(`已激活遗物【${res.relic.name}】${extra}`);
  }

  _openEndOverlay(victory, rentRes, extraLine = '') {
    const snap = this.game.getSnapshot();
    this.dom.endEyebrow.textContent = victory ? 'VAULT MASTERED · 8 轮租金全数通关' : 'VAULT SEALED · 租金违约';
    this.dom.endTitle.textContent = victory ? '恭喜买断黄金金库！' : '本轮租金结算未达标';
    this.dom.endDesc.textContent = victory
      ? `你以精妙的联携构筑征服了全部 8 轮递进租金！${extraLine ? `（${extraLine}）` : ''} 现在可以开启无尽模式继续冲刺天文数字！`
      : `本周期需要 ${rentRes.rentTarget} 金币，尚差 ${rentRes.shortfall} 金币。尝试善用移除券精简牌库或围绕核心倍率符文构筑！`;

    this.dom.endlessBtn.hidden = !victory;

    const stats = [
      ['通关租金周期', `${snap.rentsPaid} 轮`],
      ['单旋最高爆发', `+${snap.bestSpin}`],
      ['累计产出金币', `${snap.totalCoinsEarned}`],
      ['触发联携次数', `${snap.totalSynergies} 次`],
    ];
    const frag = document.createDocumentFragment();
    for (const [label, val] of stats) {
      const box = el('div', 'lv-career-cell');
      box.appendChild(el('span', '', label));
      box.appendChild(el('strong', 'lv-num', val));
      frag.appendChild(box);
    }
    this.dom.summaryGrid.replaceChildren(frag);
    this.dom.endOverlay.hidden = false;
  }

  _handleEnterEndless() {
    const res = this.game.enterEndless();
    if (!res.ok) return;
    this.dom.endOverlay.hidden = true;
    this._renderHud();
    if (this.game.phase === 'relic_draft') {
      this._openRelicDraftOverlay(`进入无尽模式！下一周期租金目标 ${res.nextRentTarget} 金币`);
    } else {
      this._renderControls();
      this._showToast(`进入无尽模式！下期租金目标 ${res.nextRentTarget} 金币！`);
    }
  }

  /* ------------------------------------------------------------------------
     Native Top-Layer <dialog closedby="any"> Openers
     ------------------------------------------------------------------------ */
  _openDeckDialog() {
    this._renderDeckDialog();
    if (!this.dom.deckDialog.open) {
      this.dom.deckDialog.showModal();
    }
  }

  _renderDeckDialog() {
    this.dom.deckModalCount.textContent = String(this.game.deck.length);
    this.dom.deckModalTokens.textContent = String(this.game.removalTokens);

    const frag = document.createDocumentFragment();
    const sorted = [...this.game.deck].sort((a, b) => {
      const va = this.game.getEffectiveBaseValue(a);
      const vb = this.game.getEffectiveBaseValue(b);
      return va - vb || a.id.localeCompare(b.id);
    });

    const forecast = this.game.getRemovalForecast();
    let pending = null;
    const canRemoveAny =
      this.game.removalTokens > 0 &&
      this.game.deck.length > 1 &&
      this.game.phase !== 'gameover' &&
      this.game.phase !== 'idle';

    for (const inst of sorted) {
      const spec = SYMBOLS[inst.id];
      const item = el('div', 'lv-deck-item');
      item.appendChild(buildGlyphSvg(spec.glyph));

      const info = el('div', 'lv-deck-item-info');
      const eff = this.game.getEffectiveBaseValue(inst);
      info.appendChild(
        el('strong', '', `${spec.name}${inst.permBonus > 0 ? ` ★+${inst.permBonus}` : ''}`)
      );
      info.appendChild(el('span', 'lv-num', `当前基础 +${eff} · ${spec.synergySummary}`));
      item.appendChild(info);

      const change = forecast.get(inst.uid);
      if (canRemoveAny) {
        const value = (change > 0 ? '+' : '') + Number(change.toFixed(2));
        info.appendChild(el('span', 'lv-num', '移除后每转基础均值 ' + value + ' 金（不含联携）'));
      }
      const rmBtn = el('button', 'lv-remove-btn', '✂ 移除');
      rmBtn.type = 'button';
      rmBtn.disabled = !canRemoveAny;
      rmBtn.title = canRemoveAny ? `消耗 1 张移除券永久移除【${spec.name}】` : '移除券不足或至少需保留 1 枚符文';
      rmBtn.addEventListener('click', () => {
        if (pending !== rmBtn) {
          if (pending) pending.textContent = '✂ 移除';
          pending = rmBtn;
          rmBtn.textContent = '确认扣 1 券';
          return;
        }
        const res = this.game.removeSymbol(inst.uid);
        if (!res.ok) {
          this._showToast(res.reason || '无法移除');
          return;
        }
        this.audio.playRemove();
        this._renderDeckDialog();
        this._renderHud();
        this._renderQuickStats();
        if (!this.dom.draftOverlay.hidden) {
          this._openDraftOverlay();
        }
        this._showToast(`已消耗 1 张移除券，永久清理【${res.spec.name}】！`);
      });

      item.appendChild(rmBtn);
      frag.appendChild(item);
    }

    this.dom.deckList.replaceChildren(frag);
  }

  _openRelicsDialog() {
    const frag = document.createDocumentFragment();
    for (const r of RELIC_LIST) {
      const owned = this.game.hasRelic(r.id);
      const card = el('article', `lv-relic-card${owned ? ' is-owned' : ''}`);
      const head = el('div', 'lv-relic-card-head');
      head.appendChild(buildGlyphSvg(r.glyph));

      const titles = el('div', 'lv-insp-titles');
      const row = el('div', 'lv-insp-name-row');
      row.appendChild(el('strong', 'lv-insp-name', r.name));
      row.appendChild(
        el(
          'span',
          `lv-meta-chip${owned ? ' lv-meta-chip--gold' : ''}`,
          owned ? '已激活' : '未获得'
        )
      );
      titles.appendChild(row);
      titles.appendChild(el('span', 'lv-panel-hint', r.tagline));
      head.appendChild(titles);

      card.appendChild(head);
      card.appendChild(el('p', '', r.desc));
      frag.appendChild(card);
    }
    this.dom.relicGallery.replaceChildren(frag);
    if (!this.dom.relicsDialog.open) {
      this.dom.relicsDialog.showModal();
    }
  }

  _openCodex() {
    if (!this.dom.codexDialog.open) {
      this.dom.codexDialog.showModal();
    }
  }

  _renderTitleCareer() {
    const c = this.career;
    const entries = [
      ['最高余额', `${c.bestCoins}`],
      ['最高单旋', `+${c.bestSpin}`],
      ['最高租金周期', `${c.bestRent} 轮`],
      ['通关 / 局数', `${c.wins} / ${c.gamesPlayed}`],
    ];
    const frag = document.createDocumentFragment();
    for (const [label, val] of entries) {
      const cell = el('div', 'lv-career-cell');
      cell.appendChild(el('span', '', label));
      cell.appendChild(el('strong', 'lv-num', val));
      frag.appendChild(cell);
    }
    this.dom.careerStrip.replaceChildren(frag);
    this.dom.scheduleLabel.textContent = '基础租金 · 每轮旋转 ' + SPINS_PER_CYCLE + ' 次';
    this.dom.rents.replaceChildren(...RENT_SCHEDULE.map((amount, index) => {
      const cell = el('li', 'lv-num', amount);
      cell.setAttribute('aria-label', '第 ' + (index + 1) + ' 轮 ' + amount + ' 金币');
      return cell;
    }));
  }
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    window.__luckyVaultApp = new LuckyVaultApp();
  });
}
