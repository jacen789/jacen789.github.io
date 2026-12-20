import { loadCareer, saveCareer, recordRunResult } from './career.js';
export { STORAGE_KEY, createDefaultCareer, loadCareer, saveCareer, recordRunResult } from './career.js';
import { setupLightDismissFallback } from '../../../shared/dialog.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { celebrate } from '../../../shared/celebrate.js';
// DOM controller, dual drag-and-drop / click-place interaction, SVG synergy & blueprint beams,
// animated battle loop, and localStorage persistence for Pack Forge (星舱乱斗).
// Safe to import in Node.js (DOM boot is strictly guarded).

import {
  BATTLE_TICK_DT,
  BENCH_SIZE,
  COMMANDERS,
  COMMANDER_MAP,
  FATIGUE_START_TIME,
  GRID_COLS,
  GRID_ROWS,
  ITEMS,
  MAX_LIVES,
  RARITY_META,
  RECIPES,
  RECIPE_MAP,
  REROLL_COST,
  VICTORY_WINS,
} from './data.js';
import {
  PackForgeGame,
  canApplyBag,
  canPlaceItem,
  computeBuildStats,
  computeStaminaTelemetry,
  countUnlockedCells,
  findSynthesisPairs,
  getBlueprintStatuses,
  getItemFootprint,
  getMissingBaseIngredients,
  getRotatedShape,
  getSellValue,
  normalizeRotation,
} from './engine.js';
import { PackForgeAudio } from './audio.js';

// =========================================================================
// Safe DOM & SVG Builders (strictly replaceChildren + createElement / createElementNS)
// =========================================================================

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function createItemIconSvg(itemDef, size = 26) {
  const accent = itemDef?.accent || '#e2a84b';
  const icon = itemDef?.icon || 'gem';
  const svg = svgEl('svg', {
    viewBox: '0 0 32 32',
    width: size,
    height: size,
    class: 'pf-mod-svg',
    'aria-hidden': 'true',
  });

  const add = (tag, attrs) => svg.appendChild(svgEl(tag, attrs));

  if (icon === 'blade' || icon === 'blade_gold' || icon === 'blade_cryo' || icon === 'blade_flame' || icon === 'saber' || icon === 'reaper') {
    add('path', { d: 'M16 3 L21 12 L18 23 L14 23 L11 12 Z', fill: accent, stroke: '#f8fafc', 'stroke-width': 1.2 });
    add('path', { d: 'M16 5 L17.5 14 L16 21 L14.5 14 Z', fill: '#0b0f17', opacity: 0.45 });
    add('rect', { x: 11, y: 22, width: 10, height: 2.8, rx: 1.2, fill: '#cbd5e1' });
    add('rect', { x: 14.5, y: 24.8, width: 3, height: 4.5, rx: 1, fill: '#94a3b8' });
  } else if (icon === 'twinblades') {
    add('path', { d: 'M10 4 L14 11 L13 24 L9 24 L8 11 Z', fill: '#38bdf8', stroke: '#e0f2fe', 'stroke-width': 1.1 });
    add('path', { d: 'M22 4 L24 11 L23 24 L19 24 L18 11 Z', fill: '#fb923c', stroke: '#fef08a', 'stroke-width': 1.1 });
    add('circle', { cx: 16, cy: 15, r: 3.5, fill: '#fde047' });
  } else if (icon === 'spear' || icon === 'thunder_lance') {
    add('path', { d: 'M16 2 L21 11 L16 14 L11 11 Z', fill: accent, stroke: '#fef9c3', 'stroke-width': 1.2 });
    add('rect', { x: 14.8, y: 13, width: 2.4, height: 16, rx: 1, fill: '#cbd5e1' });
    if (icon === 'thunder_lance') {
      add('path', { d: 'M8 14 L13 17 L9 22', fill: 'none', stroke: '#38bdf8', 'stroke-width': 1.8, 'stroke-linecap': 'round' });
      add('path', { d: 'M24 14 L19 17 L23 22', fill: 'none', stroke: '#fde047', 'stroke-width': 1.8, 'stroke-linecap': 'round' });
    }
  } else if (icon === 'axe') {
    add('rect', { x: 14.5, y: 7, width: 3, height: 21, rx: 1, fill: '#94a3b8' });
    add('path', { d: 'M6 9 Q16 5 26 9 L24 19 Q16 16 8 19 Z', fill: accent, stroke: '#fed7aa', 'stroke-width': 1.3 });
  } else if (icon === 'flame' || icon === 'furnace') {
    add('path', { d: 'M16 4 C21 10 25 14 23 21 C21 26 11 26 9 21 C7 15 11 11 13 8 C13 11 15 12 16 4 Z', fill: accent, stroke: '#fef08a', 'stroke-width': 1.2 });
    add('path', { d: 'M16 13 C19 16 20 20 18 23 C16 24.5 14 24.5 13 22 C12 19 14 16 16 13 Z', fill: '#fde047' });
  } else if (icon === 'venom' || icon === 'venom_cannon') {
    add('path', { d: 'M16 4 C20 11 24 16 22 22 C20 27 12 27 10 22 C8 16 12 11 16 4 Z', fill: accent, stroke: '#d1fae5', 'stroke-width': 1.2 });
    add('circle', { cx: 14, cy: 19, r: 2.2, fill: '#0b0f17' });
    add('circle', { cx: 19, cy: 17, r: 1.6, fill: '#0b0f17' });
  } else if (icon === 'shield' || icon === 'aegis' || icon === 'thorns' || icon === 'bastion' || icon === 'immortal_shield') {
    add('path', { d: 'M7 6 L16 3.5 L25 6 L24 17 C23.5 22.5 19.5 26.5 16 28.5 C12.5 26.5 8.5 22.5 8 17 Z', fill: accent, 'fill-opacity': 0.88, stroke: '#e0f2fe', 'stroke-width': 1.4 });
    add('path', { d: 'M11 10 L16 8 L21 10 L20.2 17 C19.8 20.4 17.8 22.6 16 24 C14.2 22.6 12.2 20.4 11.8 17 Z', fill: '#0b0f17', 'fill-opacity': 0.5 });
    if (icon === 'thorns' || icon === 'bastion') {
      add('path', { d: 'M4 12 L8 14 L4 16 M28 12 L24 14 L28 16', fill: 'none', stroke: '#fde047', 'stroke-width': 1.8, 'stroke-linecap': 'round' });
    } else if (icon === 'immortal_shield') {
      add('path', { d: 'M16 12 L16 20 M12 16 L20 16', stroke: '#a7f3d0', 'stroke-width': 2.4, 'stroke-linecap': 'round' });
    }
  } else if (icon === 'battery' || icon === 'cryo' || icon === 'reactor') {
    add('rect', { x: 9, y: 6, width: 14, height: 21, rx: 3.5, fill: '#121a28', stroke: accent, 'stroke-width': 1.8 });
    add('rect', { x: 13, y: 3, width: 6, height: 3, rx: 1, fill: accent });
    add('rect', { x: 12, y: 10, width: 8, height: 13, rx: 2, fill: accent, opacity: 0.85 });
    add('path', { d: 'M17 11 L13.5 16.5 L16.5 16.5 L15 22 L19 15.8 L16 15.8 Z', fill: '#0b0f17' });
  } else if (icon === 'coil') {
    add('circle', { cx: 16, cy: 16, r: 10, fill: 'none', stroke: accent, 'stroke-width': 2.2, 'stroke-dasharray': '5 3' });
    add('circle', { cx: 16, cy: 16, r: 4.5, fill: '#fde047' });
    add('path', { d: 'M16 4 L16 10 M16 22 L16 28 M4 16 L10 16 M22 16 L28 16', stroke: accent, 'stroke-width': 1.8 });
  } else if (icon === 'flask' || icon === 'heal') {
    add('rect', { x: 13, y: 4, width: 6, height: 4, rx: 1, fill: '#cbd5e1' });
    add('path', { d: 'M12 8 L20 8 L24 23 C24.5 25.5 22.8 27 20.5 27 L11.5 27 C9.2 27 7.5 25.5 8 23 Z', fill: accent, 'fill-opacity': 0.85, stroke: '#ecfdf5', 'stroke-width': 1.2 });
    add('path', { d: 'M16 14 L16 22 M12 18 L20 18', stroke: '#0b0f17', 'stroke-width': 2.4, 'stroke-linecap': 'round' });
  } else if (icon === 'drone' || icon === 'swarm') {
    add('polygon', { points: '16,5 26,16 16,27 6,16', fill: '#121a28', stroke: accent, 'stroke-width': 1.8 });
    add('circle', { cx: 16, cy: 16, r: 4.2, fill: accent });
    if (icon === 'swarm') {
      add('circle', { cx: 7, cy: 8, r: 2.5, fill: '#fde047' });
      add('circle', { cx: 25, cy: 8, r: 2.5, fill: '#fde047' });
      add('circle', { cx: 25, cy: 24, r: 2.5, fill: '#38bdf8' });
    }
  } else if (icon === 'fang') {
    add('path', { d: 'M9 6 C14 14 14 21 11 27 C17 22 21 15 23 6 C18 9 14 9 9 6 Z', fill: accent, stroke: '#fecdd3', 'stroke-width': 1.3 });
  } else if (icon === 'pouch' || icon === 'pouch_long') {
    add('rect', { x: 5, y: 6, width: 22, height: 20, rx: 4, fill: '#10292b', stroke: accent, 'stroke-width': 1.8, 'stroke-dasharray': '4 2' });
    add('path', { d: 'M16 11 L16 21 M11 16 L21 16', stroke: accent, 'stroke-width': 2.4, 'stroke-linecap': 'round' });
  } else {
    // gem / core / catalyst
    add('polygon', { points: '16,3 27,13 22,27 10,27 5,13', fill: accent, stroke: '#f8fafc', 'stroke-width': 1.3 });
    add('polygon', { points: '16,8 22,14 19,22 13,22 10,14', fill: '#0b0f17', opacity: 0.35 });
  }

  return svg;
}

function createShapeMiniGrid(itemDef, rotation = 0) {
  const shape = getRotatedShape(itemDef, rotation);
  const cellSet = new Set(shape.cells.map(([cx, cy]) => `${cx},${cy}`));
  const wrap = el('div', 'pf-shape-mini');
  wrap.style.gridTemplateColumns = `repeat(${shape.width}, 6px)`;
  wrap.style.setProperty('--dot-color', itemDef.accent || '#38bdf8');
  for (let y = 0; y < shape.height; y += 1) {
    for (let x = 0; x < shape.width; x += 1) {
      const dot = el('span', cellSet.has(`${x},${y}`) ? 'pf-shape-dot is-on' : 'pf-shape-dot');
      wrap.appendChild(dot);
    }
  }
  return wrap;
}


// =========================================================================
// Main Browser Application Controller
// =========================================================================

function boot() {
  const screenAwake = new ScreenAwake();
  const gridCellsEl = document.getElementById('pf-grid-cells');
  if (!gridCellsEl) return;

  const game = new PackForgeGame();
  const audio = new PackForgeAudio();
  let career = loadCareer();

  const dom = {
    intel: document.getElementById('pf-intel'),
    intelDialog: document.getElementById('pf-intel-dialog'),
    intelBtn: document.getElementById('pf-intel-btn'),
    cancelBtn: document.getElementById('pf-cancel-btn'),
    dailyTag: document.getElementById('pf-daily-tag'),
    roundLabel: document.getElementById('pf-round-label'),
    winsVal: document.getElementById('pf-wins-val'),
    livesPill: document.getElementById('pf-lives-pill'),
    lifePips: document.getElementById('pf-life-pips'),
    livesVal: document.getElementById('pf-lives-val'),
    goldVal: document.getElementById('pf-gold-val'),
    cargoVal: document.getElementById('pf-cargo-val'),
    commanderBtn: document.getElementById('pf-commander-btn'),
    cmdDot: document.getElementById('pf-cmd-dot'),
    cmdName: document.getElementById('pf-cmd-name'),
    blueprintsBtn: document.getElementById('pf-blueprints-btn'),
    bpBadge: document.getElementById('pf-bp-badge'),
    modeStandard: document.getElementById('pf-mode-standard'),
    modeDaily: document.getElementById('pf-mode-daily'),
    restartBtn: document.getElementById('pf-restart-btn'),
    rulesBtn: document.getElementById('pf-rules-btn'),
    muteBtn: document.getElementById('pf-mute-btn'),

    staminaStrip: document.getElementById('pf-stamina-strip'),
    stamBadge: document.getElementById('pf-stam-badge'),
    stamSupply: document.getElementById('pf-stam-supply'),
    stamDemand: document.getElementById('pf-stam-demand'),
    stamEff: document.getElementById('pf-stam-eff'),
    stamFill: document.getElementById('pf-stam-fill'),
    stamMsg: document.getElementById('pf-stam-msg'),
    forgeNowBtn: document.getElementById('pf-forge-now-btn'),
    forgeReadyCount: document.getElementById('pf-forge-ready-count'),

    arena: document.getElementById('pf-arena'),
    fighterPlayer: document.getElementById('pf-fighter-player'),
    fighterRival: document.getElementById('pf-fighter-rival'),
    pName: document.getElementById('pf-p-name'),
    pHpText: document.getElementById('pf-p-hp-text'),
    pHpBar: document.getElementById('pf-p-hp-bar'),
    pBlockBar: document.getElementById('pf-p-block-bar'),
    pBlockText: document.getElementById('pf-p-block-text'),
    pStamBar: document.getElementById('pf-p-stam-bar'),
    pStamText: document.getElementById('pf-p-stam-text'),
    pStatus: document.getElementById('pf-p-status'),
    rName: document.getElementById('pf-r-name'),
    rHpText: document.getElementById('pf-r-hp-text'),
    rHpBar: document.getElementById('pf-r-hp-bar'),
    rBlockBar: document.getElementById('pf-r-block-bar'),
    rBlockText: document.getElementById('pf-r-block-text'),
    rStamBar: document.getElementById('pf-r-stam-bar'),
    rStamText: document.getElementById('pf-r-stam-text'),
    rStatus: document.getElementById('pf-r-status'),
    battleClock: document.getElementById('pf-battle-clock'),
    fatigueTag: document.getElementById('pf-fatigue-tag'),
    skipBattleBtn: document.getElementById('pf-skip-battle-btn'),
    fxStage: document.getElementById('pf-fx-stage'),
    battleResult: document.getElementById('pf-battle-result'),
    resultTitle: document.getElementById('pf-result-title'),
    resultSub: document.getElementById('pf-result-sub'),
    nextRoundBtn: document.getElementById('pf-next-round-btn'),

    stageBanner: document.getElementById('pf-stage-banner'),
    bannerBadge: document.getElementById('pf-banner-badge'),
    bannerText: document.getElementById('pf-banner-text'),
    synergyChip: document.getElementById('pf-synergy-chip'),
    forgeChip: document.getElementById('pf-forge-chip'),

    gridStage: document.getElementById('pf-grid-stage'),
    gridCells: gridCellsEl,
    gridItems: document.getElementById('pf-grid-items'),
    gridSvg: document.getElementById('pf-grid-svg'),
    gridStars: document.getElementById('pf-grid-stars'),
    gridGhost: document.getElementById('pf-grid-ghost'),

    benchSlots: document.getElementById('pf-bench-slots'),
    rotateBtn: document.getElementById('pf-rotate-btn'),
    sellBtn: document.getElementById('pf-sell-btn'),
    sellLabel: document.getElementById('pf-sell-label'),

    shopConsole: document.getElementById('pf-shop-console'),
    battleConsole: document.getElementById('pf-battle-console'),
    inspRarity: document.getElementById('pf-insp-rarity'),
    inspName: document.getElementById('pf-insp-name'),
    inspCost: document.getElementById('pf-insp-cost'),
    inspStats: document.getElementById('pf-insp-stats'),
    inspDesc: document.getElementById('pf-insp-desc'),
    inspSynergies: document.getElementById('pf-insp-synergies'),
    inspRecipes: document.getElementById('pf-insp-recipes'),

    wishPill: document.getElementById('pf-wish-pill'),
    wishText: document.getElementById('pf-wish-text'),
    wishClear: document.getElementById('pf-wish-clear'),
    shopSlots: document.getElementById('pf-shop-slots'),
    rerollBtn: document.getElementById('pf-reroll-btn'),
    rerollLabel: document.getElementById('pf-reroll-label'),
    shopBpBtn: document.getElementById('pf-shop-bp-btn'),
    nextRivalTag: document.getElementById('pf-next-rival-tag'),
    nextRivalName: document.getElementById('pf-next-rival-name'),
    nextRivalSub: document.getElementById('pf-next-rival-sub'),
    nextRivalChips: document.getElementById('pf-next-rival-chips'),
    battleBtn: document.getElementById('pf-battle-btn'),
    battleBtnLabel: document.getElementById('pf-battle-btn-label'),

    dpsTotal: document.getElementById('pf-dps-total'),
    dpsList: document.getElementById('pf-dps-list'),
    rivalItemCount: document.getElementById('pf-rival-item-count'),
    rivalList: document.getElementById('pf-rival-list'),

    dragFloat: document.getElementById('pf-drag-float'),
    liveRegion: document.getElementById('pf-live-region'),

    commanderDialog: document.getElementById('pf-commander-dialog'),
    cmdGrid: document.getElementById('pf-cmd-grid'),
    blueprintDialog: document.getElementById('pf-blueprint-dialog'),
    bpList: document.getElementById('pf-bp-list'),
    bpForgeBtn: document.getElementById('pf-bp-forge-btn'),
    rulesDialog: document.getElementById('pf-rules-dialog'),
    rulesRecords: document.getElementById('pf-rules-records'),
    summaryDialog: document.getElementById('pf-summary-dialog'),
    summaryEyebrow: document.getElementById('pf-summary-eyebrow'),
    summaryTitle: document.getElementById('pf-summary-title'),
    summaryBadges: document.getElementById('pf-summary-badges'),
    summaryNote: document.getElementById('pf-summary-note'),
    summaryGrid: document.getElementById('pf-summary-grid'),
    summaryEndlessBtn: document.getElementById('pf-summary-endless-btn'),
    summaryNewBtn: document.getElementById('pf-summary-new-btn'),
    summaryDailyBtn: document.getElementById('pf-summary-daily-btn'),
  };

  // Setup Safari closedby light-dismiss fallback on all native dialogs
  [dom.commanderDialog, dom.blueprintDialog, dom.rulesDialog, dom.summaryDialog, dom.intelDialog].forEach(setupLightDismissFallback);

  // Interactive UI State
  const ui = {
    held: null, // { source, itemId, rotation, clickMode }
    selected: null, // { zone: 'grid'|'bench'|'shop', instanceId?, benchIndex?, slotIndex?, itemId }
    hovered: null, // { itemId, instanceId?, zone }
    hoverCell: null, // { x, y }
    pendingDrag: null, // { source, itemId, rotation, startX, startY, pointerId }
    isPointerDragging: false,
    battleSpeed: 1,
    battleRafId: null,
    lastFrameTs: 0,
    simAccum: 0,
    firingUntil: new Map(), // instanceId -> timestamp ms
    bannerTone: 'idle',
    bannerBadge: '整备阶段',
    bannerText: dom.bannerText.textContent,
    careerRecordedThisRun: false,
  };

  function announce(message) {
    if (!dom.liveRegion) return;
    dom.liveRegion.textContent = message;
  }

  function setBanner(badge, text, tone = 'idle') {
    ui.bannerBadge = badge;
    ui.bannerText = text;
    ui.bannerTone = tone;
    dom.stageBanner.dataset.tone = tone;
    dom.bannerBadge.textContent = badge;
    dom.bannerText.textContent = text;
  }

  function getCellAtClientPoint(clientX, clientY) {
    const rect = dom.gridCells.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
      return null;
    }
    const x = Math.min(GRID_COLS - 1, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * GRID_COLS)));
    const y = Math.min(GRID_ROWS - 1, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * GRID_ROWS)));
    return { x, y };
  }

  function getAnchorForHoverCell(itemId, rotation, cell) {
    if (!cell) return null;
    const shape = getRotatedShape(itemId, rotation);
    const ox = Math.floor((shape.width - 1) / 2);
    const oy = Math.floor((shape.height - 1) / 2);
    return {
      x: Math.max(0, Math.min(GRID_COLS - shape.width, cell.x - ox)),
      y: Math.max(0, Math.min(GRID_ROWS - shape.height, cell.y - oy)),
    };
  }

  function findGridItemAt(x, y) {
    for (const item of game.state.gridItems) {
      const cells = getItemFootprint(item.itemId, item.x, item.y, item.rotation);
      if (cells.some((c) => c.x === x && c.y === y)) return item;
    }
    return null;
  }

  function getPreviewCandidate() {
    if (game.state.phase !== 'shop' || !ui.held || !ui.hoverCell) return null;
    const def = ITEMS[ui.held.itemId];
    if (!def || def.category === 'bag') return null;
    const anchor = getAnchorForHoverCell(ui.held.itemId, ui.held.rotation, ui.hoverCell);
    if (!anchor) return null;
    const ignoreInstanceId = ui.held.source.zone === 'grid' ? ui.held.source.instanceId : null;
    const check = canPlaceItem(
      game.state.unlocked,
      game.state.gridItems,
      def,
      anchor.x,
      anchor.y,
      ui.held.rotation,
      ignoreInstanceId
    );
    if (!check.valid) return null;
    return {
      instanceId: '__preview__',
      itemId: ui.held.itemId,
      x: anchor.x,
      y: anchor.y,
      rotation: ui.held.rotation,
      ignoreInstanceId,
    };
  }

  function clearHeld() {
    ui.held = null;
    ui.hovered = null;
    ui.hoverCell = null;
    ui.pendingDrag = null;
    ui.isPointerDragging = false;
    dom.dragFloat.hidden = true;
    dom.sellBtn.classList.remove('is-drop-ready');
  }

  function updateDragFloat(clientX, clientY) {
    if (!ui.held || !ui.isPointerDragging) {
      dom.dragFloat.hidden = true;
      return;
    }
    const def = ITEMS[ui.held.itemId];
    dom.dragFloat.replaceChildren(
      createItemIconSvg(def, 22),
      el('span', 'pf-drag-float-name', def.name),
      el('span', 'pf-drag-float-hint', 'R 旋转')
    );
    dom.dragFloat.style.left = `${clientX}px`;
    dom.dragFloat.style.top = `${clientY - 26}px`;
    dom.dragFloat.hidden = false;
  }

  // =========================================================================
  // Core Render Pipeline
  // =========================================================================

  function renderAll() {
    screenAwake.setWanted(game.state.phase === 'battle');
    const s = game.state;
    const isShop = s.phase === 'shop';
    const preview = getPreviewCandidate();
    const build = computeBuildStats(s.gridItems, s.commanderId, preview);
    const stamina = computeStaminaTelemetry(s.gridItems, s.commanderId, preview);
    const readyPairs = findSynthesisPairs(s.gridItems, s.unlocked, preview);
    const realReadyPairs = preview ? findSynthesisPairs(s.gridItems, s.unlocked) : readyPairs;
    const blueprints = getBlueprintStatuses(s);

    renderTopHud(s, blueprints);
    renderStaminaBar(stamina, realReadyPairs, isShop);
    renderGrid(s, build, readyPairs);
    renderBench(s);

    dom.cancelBtn.hidden = !ui.held || ui.isPointerDragging;
    document.getElementById('pf-bench-panel').hidden = !isShop;
    document.getElementById('pf-main').classList.toggle('is-shopping', isShop);
    dom.shopConsole.hidden = !isShop;
    dom.battleConsole.hidden = isShop;
    dom.arena.hidden = isShop;
    dom.stageBanner.hidden = !isShop;

    if (isShop) {
      renderInspector(s, build);
      renderShop(s, blueprints);
      renderNextRival(s, realReadyPairs);
    } else {
      renderBattleArena();
      renderBattleBreakdown();
    }
  }

  function renderTopHud(s, blueprints) {
    const cmd = game.getCommander();
    dom.dailyTag.hidden = s.mode !== 'daily';
    dom.modeStandard.classList.toggle('is-active', s.mode === 'standard');
    dom.modeStandard.setAttribute('aria-pressed', String(s.mode === 'standard'));
    dom.modeDaily.classList.toggle('is-active', s.mode === 'daily');
    dom.modeDaily.setAttribute('aria-pressed', String(s.mode === 'daily'));

    dom.roundLabel.textContent = s.endless ? `无尽 R${s.round}` : `第 ${s.round} 轮`;
    dom.winsVal.textContent = s.endless ? `胜 ${s.wins}` : `胜 ${s.wins}/${VICTORY_WINS}`;

    dom.livesVal.textContent = `${s.lives}/${s.maxLives}`;
    dom.livesPill.classList.toggle('is-danger', s.lives <= 2);
    const pips = [];
    for (let i = 0; i < MAX_LIVES; i += 1) {
      pips.push(el('span', i < s.lives ? 'pf-life-pip' : 'pf-life-pip is-lost'));
    }
    dom.lifePips.replaceChildren(...pips);

    dom.goldVal.textContent = String(s.gold);
    dom.cargoVal.textContent = `${countUnlockedCells(s.unlocked)}/${GRID_COLS * GRID_ROWS}`;

    dom.cmdName.textContent = cmd.name;
    dom.cmdDot.style.background = cmd.accent;
    dom.cmdDot.style.color = cmd.accent;

    const actionableBpCount = blueprints.filter((b) => b.status === 'ready' || b.status === 'owned_both' || b.status === 'one_away').length;
    dom.bpBadge.textContent = String(actionableBpCount);
    dom.bpBadge.hidden = actionableBpCount === 0;
  }

  function renderStaminaBar(stamina, realReadyPairs, isShop) {
    dom.staminaStrip.dataset.status = stamina.status;
    dom.stamBadge.textContent = stamina.status === 'overload' ? '⚠ 耐力过载' : `⚡ ${stamina.label}`;
    dom.stamSupply.textContent = `${stamina.totalSupply.toFixed(1)}/s`;
    dom.stamDemand.textContent = `${stamina.totalDemand.toFixed(1)}/s`;
    dom.stamEff.textContent = `效率 ${stamina.efficiency}%`;
    dom.stamMsg.textContent = stamina.warningText;

    // Bar scale: 75% width = 100% of supply (so demand > supply pushes past the white marker line!)
    const ratio = stamina.totalSupply > 0 ? stamina.totalDemand / stamina.totalSupply : 0;
    const widthPct = Math.min(100, Math.max(4, Math.round(ratio * 75)));
    dom.stamFill.style.width = `${widthPct}%`;

    const canForgeNow = isShop && realReadyPairs.length > 0;
    dom.forgeNowBtn.hidden = !canForgeNow;
    dom.forgeReadyCount.textContent = String(realReadyPairs.length);
  }

  function renderGrid(s, build, readyPairs) {
    const isShop = s.phase === 'shop';
    const heldDef = ui.held ? ITEMS[ui.held.itemId] : null;
    const holdingBag = Boolean(heldDef && heldDef.category === 'bag');
    const now = performance.now();

    // Update synergy & forge chips in header
    const activeLinkCount = build.links.filter((l) => !l.isPreview).length;
    dom.synergyChip.textContent = `⭐ ${activeLinkCount} 共振`;
    const realReady = readyPairs.filter((p) => !p.isPreview);
    dom.forgeChip.hidden = realReady.length === 0;
    dom.forgeChip.textContent = `✦ ${realReady.length} 组可合成`;

    // 1. Render 48 base grid cells
    const occSet = new Set();
    for (const item of s.gridItems) {
      for (const c of getItemFootprint(item.itemId, item.x, item.y, item.rotation)) {
        occSet.add(`${c.x},${c.y}`);
      }
    }

    // Show valid tap targets before the player commits a purchase.
    const targets = new Set();
    if (heldDef && !ui.isPointerDragging) {
      const rot = ui.held.rotation;
      const ignore = ui.held.source.instanceId;
      for (let y = 0; y < GRID_ROWS; y++) {
        for (let x = 0; x < GRID_COLS; x++) {
          const anchor = getAnchorForHoverCell(heldDef.id, rot, { x, y });
          const check = holdingBag
            ? canApplyBag(s.unlocked, heldDef, anchor.x, anchor.y, rot)
            : canPlaceItem(s.unlocked, s.gridItems, heldDef, anchor.x, anchor.y, rot, ignore);
          if (check.valid) targets.add(y * GRID_COLS + x);
        }
      }
    }
    const cellNodes = [];
    for (let y = 0; y < GRID_ROWS; y += 1) {
      for (let x = 0; x < GRID_COLS; x += 1) {
        const unlocked = s.unlocked[y][x];
        const cell = el('div', 'pf-cell');
        cell.dataset.x = String(x);
        cell.dataset.y = String(y);
        cell.setAttribute('role', 'gridcell');
        cell.classList.add(unlocked ? 'is-unlocked' : 'is-locked');
        if (targets.has(y * GRID_COLS + x)) cell.classList.add('is-target');
        if (occSet.has(`${x},${y}`)) cell.classList.add('is-occupied');
        cellNodes.push(cell);
      }
    }
    dom.gridCells.replaceChildren(...cellNodes);

    // 2. Render polyomino module tiles + battle cooldown sweeps
    const forgePairIds = new Set();
    for (const p of readyPairs) {
      forgePairIds.add(p.itemA.instanceId);
      forgePairIds.add(p.itemB.instanceId);
    }

    // Highlight recipe partners on grid when hovering/holding an ingredient
    const activeInspectItemId = ui.held?.itemId || ui.hovered?.itemId || ui.selected?.itemId || null;
    const partnerItemIds = new Set();
    if (activeInspectItemId && isShop) {
      for (const r of RECIPES) {
        if (r.ingredients[0] === activeInspectItemId) partnerItemIds.add(r.ingredients[1]);
        if (r.ingredients[1] === activeInspectItemId) partnerItemIds.add(r.ingredients[0]);
      }
    }

    const battleModMap = new Map();
    if (game.battle) {
      for (const m of game.battle.player.modules) {
        battleModMap.set(m.instanceId, m);
      }
    }

    const itemFragments = [];
    const cellW = 100 / GRID_COLS;
    const cellH = 100 / GRID_ROWS;

    for (const item of s.gridItems) {
      const def = ITEMS[item.itemId];
      if (!def) continue;
      const footprint = getItemFootprint(def, item.x, item.y, item.rotation);
      const fpSet = new Set(footprint.map((c) => `${c.x},${c.y}`));
      const stat = build.itemStats[item.instanceId];
      const bMod = battleModMap.get(item.instanceId);
      const isHeldSelf = Boolean(ui.held && ui.held.source.zone === 'grid' && ui.held.source.instanceId === item.instanceId);
      const isSelected = Boolean(ui.selected && ui.selected.zone === 'grid' && ui.selected.instanceId === item.instanceId);
      const isForgePartner = forgePairIds.has(item.instanceId) || partnerItemIds.has(item.itemId);
      const isFiring = (ui.firingUntil.get(item.instanceId) || 0) > now;
      const isStarved = Boolean(bMod && bMod.starved);
      const cdPct = bMod && bMod.cd > 0 ? Math.min(100, Math.round((bMod.timer / bMod.cd) * 100)) : 0;

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (const c of footprint) {
        if (c.x < minX) minX = c.x;
        if (c.x > maxX) maxX = c.x;
        if (c.y < minY) minY = c.y;
        if (c.y > maxY) maxY = c.y;

        const tile = el('div', `pf-mod-cell is-rarity-${def.rarity}`);
        tile.style.left = `calc(${c.x * cellW}% + 1.5px)`;
        tile.style.top = `calc(${c.y * cellH}% + 1.5px)`;
        tile.style.width = `calc(${cellW}% - 3px)`;
        tile.style.height = `calc(${cellH}% - 3px)`;
        tile.style.setProperty('--mod-border', RARITY_META[def.rarity]?.border || 'rgba(148,163,184,0.5)');

        if (fpSet.has(`${c.x},${c.y - 1}`)) tile.classList.add('conn-t');
        if (fpSet.has(`${c.x},${c.y + 1}`)) tile.classList.add('conn-b');
        if (fpSet.has(`${c.x - 1},${c.y}`)) tile.classList.add('conn-l');
        if (fpSet.has(`${c.x + 1},${c.y}`)) tile.classList.add('conn-r');

        if (isHeldSelf) tile.classList.add('is-dimmed');
        if (isSelected) tile.classList.add('is-selected');
        if (isForgePartner) tile.classList.add('is-forge-pair');
        if (isFiring) tile.classList.add('is-firing');
        if (isStarved) tile.classList.add('is-starved');

        if (!isShop && bMod && bMod.cd > 0) {
          const fill = el('div', 'pf-cd-fill');
          fill.style.height = `${cdPct}%`;
          tile.appendChild(fill);
        }

        itemFragments.push(tile);
      }

      // Anchor icon + label cleanly onto the centroid occupied cell (works for L-shapes too!)
      const anchorCell = footprint[Math.floor(footprint.length / 2)] || footprint[0];
      const anchorBox = el('div', 'pf-mod-anchor');
      const isRect = footprint.length === (maxX - minX + 1) * (maxY - minY + 1);
      if (isRect) {
        anchorBox.style.left = `${minX * cellW}%`;
        anchorBox.style.top = `${minY * cellH}%`;
        anchorBox.style.width = `${(maxX - minX + 1) * cellW}%`;
        anchorBox.style.height = `${(maxY - minY + 1) * cellH}%`;
      } else {
        anchorBox.style.left = `${anchorCell.x * cellW}%`;
        anchorBox.style.top = `${anchorCell.y * cellH}%`;
        anchorBox.style.width = `${cellW}%`;
        anchorBox.style.height = `${cellH}%`;
      }
      if (isHeldSelf) anchorBox.style.opacity = '0.35';

      anchorBox.appendChild(createItemIconSvg(def, isRect && footprint.length >= 4 ? 32 : 24));
      anchorBox.appendChild(el('span', 'pf-mod-label', def.name));

      if (stat && stat.litStars > 0) {
        anchorBox.appendChild(el('span', 'pf-mod-star-pill', `⭐${stat.litStars}`));
      }
      if (isStarved) {
        anchorBox.appendChild(el('span', 'pf-mod-starved-tag', '⚡缺耐'));
      }

      itemFragments.push(anchorBox);
    }
    dom.gridItems.replaceChildren(...itemFragments);

    // 3. Render SVG Star Synergy Beams & Synthesis Forge Beams
    const svgNodes = [];
    const focusId =
      ui.held ? '__preview__' : ui.hovered?.instanceId || ui.selected?.instanceId || null;

    for (const link of build.links) {
      const relevant = !focusId || link.fromId === focusId || link.toId === focusId || link.isPreview;
      if (!relevant && !isShop) continue;
      const x1 = (link.fromX + 0.5) * 100;
      const y1 = (link.fromY + 0.5) * 100;
      const x2 = (link.toX + 0.5) * 100;
      const y2 = (link.toY + 0.5) * 100;
      const line = svgEl('line', {
        x1,
        y1,
        x2,
        y2,
        class: 'pf-beam-synergy',
        stroke: link.color || '#f6c76b',
        opacity: relevant ? '0.88' : '0.26',
      });
      svgNodes.push(line);
      svgNodes.push(
        svgEl('circle', {
          cx: (link.starX + 0.5) * 100,
          cy: (link.starY + 0.5) * 100,
          r: relevant ? 7 : 4,
          fill: '#fde047',
          opacity: relevant ? '0.9' : '0.35',
        })
      );
    }

    // Glowing amber blueprint synthesis beams between adjacent recipe pairs
    if (isShop) {
      for (const pair of readyPairs) {
        const [cA, cB] = pair.touchCells;
        const x1 = (cA.x + 0.5) * 100;
        const y1 = (cA.y + 0.5) * 100;
        const x2 = (cB.x + 0.5) * 100;
        const y2 = (cB.y + 0.5) * 100;
        svgNodes.push(svgEl('line', { x1, y1, x2, y2, class: 'pf-beam-forge' }));
        svgNodes.push(
          svgEl('circle', {
            cx: (x1 + x2) / 2,
            cy: (y1 + y2) / 2,
            r: 10,
            fill: '#fb923c',
            stroke: '#fef08a',
            'stroke-width': 2.5,
          })
        );
      }
    }
    dom.gridSvg.replaceChildren(...svgNodes);

    // 4. Render Star Badges on hovered/selected/held module's projected stars
    const starNodes = [];
    if (isShop) {
      const targetStarSource =
        (ui.held && ui.hoverCell ? '__preview__' : null) ||
        ui.hovered?.instanceId ||
        (ui.selected?.zone === 'grid' ? ui.selected.instanceId : null);

      for (const st of build.starStates) {
        if (st.x < 0 || st.x >= GRID_COLS || st.y < 0 || st.y >= GRID_ROWS) continue;
        if (targetStarSource && st.sourceId !== targetStarSource) continue;
        if (!targetStarSource && !st.lit) continue;
        const badge = el('div', st.lit ? 'pf-star-badge is-lit' : 'pf-star-badge', st.lit ? '★' : '☆');
        badge.style.left = `${st.x * cellW}%`;
        badge.style.top = `${st.y * cellH}%`;
        badge.style.width = `${cellW}%`;
        badge.style.height = `${cellH}%`;
        starNodes.push(badge);
      }
    }
    dom.gridStars.replaceChildren(...starNodes);

    // 5. Render Placement Ghost Preview
    const ghostNodes = [];
    if (isShop && ui.held && ui.hoverCell) {
      const def = ITEMS[ui.held.itemId];
      const anchor = getAnchorForHoverCell(ui.held.itemId, ui.held.rotation, ui.hoverCell);
      if (def && anchor) {
        const fp = getItemFootprint(def, anchor.x, anchor.y, ui.held.rotation);
        const ignoreId = ui.held.source.zone === 'grid' ? ui.held.source.instanceId : null;
        const check =
          def.category === 'bag'
            ? canApplyBag(s.unlocked, def, anchor.x, anchor.y, ui.held.rotation)
            : canPlaceItem(s.unlocked, s.gridItems, def, anchor.x, anchor.y, ui.held.rotation, ignoreId);

        const canSwap =
          !check.valid &&
          ui.held.source.zone !== 'shop' &&
          check.reason === 'collision' &&
          check.collidingIds?.length === 1 &&
          (ui.held.source.zone === 'bench' || game.findEmptyBenchIndex() !== -1);

        fp.forEach((c, idx) => {
          if (c.x < 0 || c.x >= GRID_COLS || c.y < 0 || c.y >= GRID_ROWS) return;
          const g = el('div', 'pf-ghost-cell');
          g.style.left = `calc(${c.x * cellW}% + 1px)`;
          g.style.top = `calc(${c.y * cellH}% + 1px)`;
          g.style.width = `calc(${cellW}% - 2px)`;
          g.style.height = `calc(${cellH}% - 2px)`;
          if (def.category === 'bag' && check.valid) {
            g.classList.add('is-bag');
            if (idx === 0) g.textContent = `+${check.newCells.length}格`;
          } else if (!check.valid && !canSwap) {
            g.classList.add('is-invalid');
          } else if (canSwap && idx === 0) {
            g.textContent = '⇄ 换位';
          }
          ghostNodes.push(g);
        });
      }
    }
    dom.gridGhost.replaceChildren(...ghostNodes);
  }

  function renderBench(s) {
    const isShop = s.phase === 'shop';
    const slots = [];
    for (let i = 0; i < BENCH_SIZE; i += 1) {
      const item = s.bench[i];
      const slot = el('div', 'pf-bench-slot');
      slot.dataset.benchIndex = String(i);
      slot.setAttribute('role', 'button');
      slot.setAttribute('tabindex', '0');

      if (item) {
        const def = ITEMS[item.itemId];
        slot.classList.add('has-item');
        slot.style.setProperty('--slot-border', RARITY_META[def.rarity]?.border || 'rgba(148,163,184,0.5)');
        const isSel =
          (ui.held && ui.held.source.zone === 'bench' && ui.held.source.benchIndex === i) ||
          (ui.selected && ui.selected.zone === 'bench' && ui.selected.benchIndex === i);
        if (isSel) slot.classList.add('is-selected');
        slot.setAttribute('aria-label', `暂存槽 ${i + 1}：${def.name}`);
        slot.appendChild(createItemIconSvg(def, 22));
        slot.appendChild(el('span', 'pf-bench-name', def.name));
        const shape = getRotatedShape(def, item.rotation);
        slot.appendChild(el('span', 'pf-bench-shape pf-mono', `${shape.width}×${shape.height}`));
      } else {
        slot.setAttribute('aria-label', `空暂存槽 ${i + 1}`);
        slot.appendChild(el('span', 'pf-bench-empty', `暂存 ${i + 1}`));
      }
      slots.push(slot);
    }
    dom.benchSlots.replaceChildren(...slots);

    // Update Rotate & Sell buttons
    const activeTarget = ui.held ? ui.held.source : ui.selected;
    const canSell = isShop && activeTarget && (activeTarget.zone === 'grid' || activeTarget.zone === 'bench');
    dom.rotateBtn.disabled = !isShop || (!ui.held && (!ui.selected || ui.selected.zone !== 'grid'));
    dom.sellBtn.disabled = !canSell;
    if (canSell) {
      const itemId = ui.held?.itemId || ui.selected?.itemId;
      const refund = getSellValue(itemId);
      dom.sellLabel.textContent = `💰 出售 (+${refund}金)`;
    } else {
      dom.sellLabel.textContent = '💰 出售';
    }
  }

  function renderInspector(s, build) {
    const inspectId = ui.held?.itemId || ui.hovered?.itemId || ui.selected?.itemId || null;
    const inspectInstId =
      (ui.held && ui.hoverCell ? '__preview__' : null) ||
      ui.hovered?.instanceId ||
      (ui.selected?.zone === 'grid' ? ui.selected.instanceId : null);

    if (!inspectId || !ITEMS[inspectId]) {
      dom.inspRarity.textContent = '操作提示';
      dom.inspRarity.style.color = '#cbd5e1';
      dom.inspRarity.style.borderColor = 'rgba(148,163,184,0.4)';
      dom.inspName.textContent = '悬停或选中任意模块';
      dom.inspCost.textContent = '';
      dom.inspStats.replaceChildren();
      dom.inspDesc.textContent =
        '拖拽或点击模块放入 8×6 钛金货舱，按 R 或右键旋转。紧邻摆放配对材料自动亮起金色蓝图光束，点击「✦ 蓝图」可对缺件商店许愿！';
      dom.inspSynergies.replaceChildren();
      dom.inspRecipes.replaceChildren();
      return;
    }

    const def = ITEMS[inspectId];
    const rar = RARITY_META[def.rarity] || RARITY_META.common;
    const stat = inspectInstId ? build.itemStats[inspectInstId] : null;

    dom.inspRarity.textContent = rar.label;
    dom.inspRarity.style.color = rar.color;
    dom.inspRarity.style.borderColor = rar.border;
    dom.inspName.textContent = def.name;
    dom.inspCost.textContent = def.forgedOnly ? `售 +${getSellValue(def)}金` : `◈ ${def.cost} · 售 +${getSellValue(def)}`;

    const chips = [];
    const dmg = stat ? stat.damage : def.damage || 0;
    const blk = stat ? stat.block : def.block || 0;
    const heal = stat ? stat.heal : def.heal || 0;
    const cd = stat ? stat.effectiveCd : def.cd || 0;
    const crit = stat ? stat.critChance : def.critChance || 0;
    const ls = stat ? stat.lifesteal : def.lifesteal || 0;
    const burn = stat ? stat.burn : def.burn || 0;
    const frost = stat ? stat.frost : def.frost || 0;
    const poison = stat ? stat.poison : def.poison || 0;
    const thorns = stat ? stat.thorns : def.thorns || 0;

    if (dmg > 0) {
      const hitStr = (def.hits || 1) > 1 ? `×${def.hits}` : '';
      chips.push(el('span', 'pf-stat-chip pf-stat-chip--dmg', `⚔ ${dmg}${hitStr}`));
    }
    if (blk > 0) chips.push(el('span', 'pf-stat-chip pf-stat-chip--block', `🛡 ${blk}`));
    if (heal > 0) chips.push(el('span', 'pf-stat-chip pf-stat-chip--heal', `💚 ${heal}`));
    if (cd > 0) chips.push(el('span', 'pf-stat-chip', `⏱ ${cd}s`));
    if (def.staminaCost > 0) {
      const rate = cd > 0 ? (def.staminaCost / cd).toFixed(2) : def.staminaCost;
      chips.push(el('span', 'pf-stat-chip pf-stat-chip--warn', `⚡ 耗耐 ${def.staminaCost} (${rate}/s)`));
    } else if (def.category === 'weapon' || def.category === 'drone') {
      chips.push(el('span', 'pf-stat-chip pf-stat-chip--stam', '⚡ 零耗耐'));
    }
    if (def.staminaRegen > 0) chips.push(el('span', 'pf-stat-chip pf-stat-chip--stam', `🔋 回耐 +${def.staminaRegen}/s`));
    if (crit > 0) chips.push(el('span', 'pf-stat-chip pf-stat-chip--dmg', `💥 暴击 ${Math.round(crit * 100)}%`));
    if (ls > 0) chips.push(el('span', 'pf-stat-chip pf-stat-chip--warn', `🩸 吸血 ${Math.round(ls * 100)}%`));
    if (burn > 0) chips.push(el('span', 'pf-stat-chip', `🔥 灼烧 +${burn}`));
    if (frost > 0) chips.push(el('span', 'pf-stat-chip', `❄ 寒霜 +${frost}`));
    if (poison > 0) chips.push(el('span', 'pf-stat-chip', `☠ 剧毒 +${poison}`));
    if (thorns > 0) chips.push(el('span', 'pf-stat-chip', `🌵 荆棘 +${thorns}`));

    dom.inspStats.replaceChildren(...chips);
    dom.inspDesc.textContent = def.desc;

    // Star Synergy descriptions (show active received/given bonuses or base star descriptions)
    const synLines = [];
    if (stat && (stat.receivedBonuses.length > 0 || stat.givenBonuses.length > 0)) {
      for (const txt of [...stat.receivedBonuses, ...stat.givenBonuses].slice(0, 3)) {
        synLines.push(el('div', 'pf-insp-syn-line', txt));
      }
    } else if (def.stars && def.stars.length > 0) {
      const uniqueDesc = [...new Set(def.stars.map((st) => st.desc))];
      for (const txt of uniqueDesc.slice(0, 2)) {
        synLines.push(el('div', 'pf-insp-syn-line', `⭐ ${txt}`));
      }
    }
    dom.inspSynergies.replaceChildren(...synLines);

    // Related Synthesis Recipes with 1-click Wish button!
    const relatedRecipes = RECIPES.filter((r) => r.ingredients.includes(def.id));
    const recipeRows = relatedRecipes.map((r) => {
      const otherId = r.ingredients[0] === def.id ? r.ingredients[1] : r.ingredients[0];
      const otherDef = ITEMS[otherId];
      const resDef = ITEMS[r.result];
      const row = el('div', 'pf-insp-recipe-row');
      row.appendChild(el('span', '', `✦ + ${otherDef.name} → ${resDef.name}`));
      const isWished = s.wishedRecipeId === r.id;
      const wishBtn = el('button', isWished ? 'pf-mini-wish-btn is-wished' : 'pf-mini-wish-btn', isWished ? '★ 已许愿' : '★ 许愿');
      wishBtn.type = 'button';
      wishBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        game.setWishedRecipe(r.id);
        audio.playPickup();
        renderAll();
      });
      row.appendChild(wishBtn);
      return row;
    });
    dom.inspRecipes.replaceChildren(...recipeRows);
  }

  function renderShop(s, blueprints) {
    // Active Wish pill
    if (s.wishedRecipeId && RECIPE_MAP[s.wishedRecipeId]) {
      const resDef = ITEMS[RECIPE_MAP[s.wishedRecipeId].result];
      dom.wishText.textContent = `★ 许愿：${resDef.name}`;
      dom.wishPill.hidden = false;
    } else {
      dom.wishPill.hidden = true;
    }

    // Track missing ingredients for 1-away recipes & wished recipe
    const allOwned = [
      ...s.gridItems.map((i) => i.itemId),
      ...s.bench.filter(Boolean).map((i) => i.itemId),
    ];
    const wishedMissing = s.wishedRecipeId ? new Set(getMissingBaseIngredients(s.wishedRecipeId, allOwned)) : new Set();
    const oneAwayMissing = new Set();
    for (const bp of blueprints) {
      if (bp.status === 'one_away') {
        for (const id of bp.missingBase) oneAwayMissing.add(id);
      }
    }

    const cards = s.shop.map((slot, idx) => {
      const card = el('div', 'pf-shop-card');
      card.dataset.shopIndex = String(idx);

      if (!slot || slot.sold) {
        card.classList.add('is-sold');
        card.appendChild(el('span', 'pf-bench-empty', '已售罄'));
        return card;
      }

      const def = ITEMS[slot.itemId];
      const rar = RARITY_META[def.rarity] || RARITY_META.common;
      card.style.setProperty('--card-border', rar.border);
      card.dataset.rarity = def.rarity;

      const isWished = wishedMissing.has(def.id);
      const isRecipeHit = !isWished && oneAwayMissing.has(def.id);
      if (isWished) card.classList.add('is-wished');
      else if (isRecipeHit) card.classList.add('is-recipe-match');
      if (s.gold < slot.cost) card.classList.add('is-unaffordable');
      if (ui.held && ui.held.source.zone === 'shop' && ui.held.source.slotIndex === idx) {
        card.classList.add('is-selected');
      }

      const topRow = el('div', 'pf-shop-top-tags');
      const lockBtn = el('button', slot.locked ? 'pf-shop-lock-btn is-locked' : 'pf-shop-lock-btn', slot.locked ? '🔒' : '🔓');
      lockBtn.type = 'button';
      lockBtn.title = slot.locked ? '取消锁定' : '锁定货架保留至下轮';
      lockBtn.setAttribute('aria-label', slot.locked ? `解锁 ${def.name}` : `锁定 ${def.name}`);
      lockBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
      lockBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        game.toggleShopLock(idx);
        audio.playPickup();
        renderAll();
      });
      topRow.appendChild(lockBtn);

      if (isWished) {
        topRow.appendChild(el('span', 'pf-shop-match-dot is-wish', '★许愿'));
      } else if (isRecipeHit) {
        topRow.appendChild(el('span', 'pf-shop-match-dot', '✦可合'));
      } else if (def.category === 'bag') {
        topRow.appendChild(el('span', 'pf-shop-match-dot', '扩容'));
      }

      card.appendChild(topRow);
      card.appendChild(createItemIconSvg(def, 26));
      card.appendChild(el('span', 'pf-shop-name', def.name));
      card.appendChild(createShapeMiniGrid(def, 0));
      const plan = game.previewEquip(idx);
      const action = !plan ? '已满' : plan.gain ? '+' + plan.gain + '格' : plan.zone === 'bench' ? '暂存' : '装备';
      const short = slot.cost - s.gold;
      const buy = el('button', 'pf-shop-price', short > 0 ? '差 ◈' + short : action + ' ◈' + slot.cost);
      buy.type = 'button';
      buy.disabled = !plan || short > 0;
      buy.setAttribute('aria-label', `${slot.cost} 星币购买${def.name} · ${action}${short > 0 ? '，还差' + short + '星币' : ''}`);
      buy.addEventListener('click', () => quickBuy(idx));
      card.appendChild(buy);

      return card;
    });
    dom.shopSlots.replaceChildren(...cards);

    // Reroll button
    if (s.freeRerollAvailable) {
      dom.rerollBtn.classList.add('is-free');
      dom.rerollBtn.disabled = false;
      dom.rerollLabel.textContent = '↻ 免费刷新';
    } else {
      dom.rerollBtn.classList.remove('is-free');
      dom.rerollBtn.disabled = s.gold < REROLL_COST;
      dom.rerollLabel.textContent = `↻ 刷新 ◈${REROLL_COST}`;
    }
  }

  function renderNextRival(s, realReadyPairs) {
    const rival = game.getRivalForRound(s.round);
    dom.nextRivalTag.textContent = s.endless
      ? `无尽模式 · 第 ${s.round} 轮`
      : `第 ${s.wins + 1} 关 · ${rival.isBoss ? '首领战' : '敌舰情报'}`;
    dom.nextRivalName.textContent = `${rival.name} · ${rival.title}`;
    dom.nextRivalSub.textContent = `生命 ${rival.maxHp} · ${rival.items.length} 件武装`;

    const chips = rival.items.map((it) => {
      const def = ITEMS[it.itemId];
      return el('span', 'pf-mini-chip', def ? def.name : it.itemId);
    });
    dom.nextRivalChips.replaceChildren(...chips);

    if (realReadyPairs.length > 0) {
      dom.battleBtnLabel.textContent = `锻造并出战 · ${s.round}`;
    } else {
      dom.battleBtnLabel.textContent = `开始第 ${s.round} 轮`;
    }
  }

  // =========================================================================
  // Battle Arena Rendering & Deterministic Animation Loop
  // =========================================================================

  function renderStatusPills(container, fighter) {
    const pills = [];
    if (fighter.burn > 0) pills.push(el('span', 'pf-status-chip pf-status-chip--burn', `🔥 ${fighter.burn}`));
    if (fighter.frost > 0) pills.push(el('span', 'pf-status-chip pf-status-chip--frost', `❄ ${fighter.frost}`));
    if (fighter.poison > 0) pills.push(el('span', 'pf-status-chip pf-status-chip--poison', `☠ ${fighter.poison}`));
    if (fighter.thorns > 0) pills.push(el('span', 'pf-status-chip pf-status-chip--thorns', `🌵 ${fighter.thorns}`));
    if (fighter.regen > 0) pills.push(el('span', 'pf-status-chip pf-status-chip--regen', `💚 ${fighter.regen}`));
    container.replaceChildren(...pills);
  }

  function renderBattleArena() {
    const b = game.battle;
    if (!b) return;
    const p = b.player;
    const r = b.rival;

    dom.pName.textContent = p.name;
    dom.pHpText.textContent = `${p.hp} / ${p.maxHp}`;
    dom.pHpBar.style.width = `${Math.max(0, Math.round((p.hp / p.maxHp) * 100))}%`;
    dom.pBlockBar.style.width = `${Math.min(100, Math.round((p.block / Math.max(30, p.maxHp * 0.5)) * 100))}%`;
    dom.pBlockText.textContent = `盾 ${p.block}`;
    dom.pStamBar.style.width = `${Math.min(100, Math.round((p.stamina / p.maxStamina) * 100))}%`;
    dom.pStamText.textContent = `耐 ${p.stamina.toFixed(1)}`;
    renderStatusPills(dom.pStatus, p);

    dom.rName.textContent = r.name;
    dom.rHpText.textContent = `${r.hp} / ${r.maxHp}`;
    dom.rHpBar.style.width = `${Math.max(0, Math.round((r.hp / r.maxHp) * 100))}%`;
    dom.rBlockBar.style.width = `${Math.min(100, Math.round((r.block / Math.max(30, r.maxHp * 0.5)) * 100))}%`;
    dom.rBlockText.textContent = `盾 ${r.block}`;
    dom.rStamBar.style.width = `${Math.min(100, Math.round((r.stamina / r.maxStamina) * 100))}%`;
    dom.rStamText.textContent = `耐 ${r.stamina.toFixed(1)}`;
    renderStatusPills(dom.rStatus, r);

    dom.battleClock.textContent = `${b.time.toFixed(1)}s`;
    dom.fatigueTag.hidden = b.time < FATIGUE_START_TIME;
    dom.skipBattleBtn.hidden = b.finished;

    // Speed buttons
    document.querySelectorAll('.pf-speed-btn').forEach((btn) => {
      const spd = Number(btn.dataset.speed);
      const active = spd === ui.battleSpeed;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    if (b.finished && game.state.lastBattleSummary) {
      const sum = game.state.lastBattleSummary;
      dom.battleResult.hidden = false;
      dom.battleResult.classList.toggle('is-defeat', !sum.victory);
      dom.resultTitle.textContent = sum.victory ? `✦ 第 ${game.state.round} 轮大捷！` : `⚠ 第 ${game.state.round} 轮受创 (-1 生命)`;
      dom.resultSub.textContent = `耗时 ${sum.duration}s · 秒伤 ${sum.dps} DPS · 获得 +${sum.rewardGold} 星币`;
      if (game.state.phase === 'gameover' || game.state.phase === 'victory_choice') {
        dom.nextRoundBtn.textContent = '查看航程结算 →';
      } else {
        dom.nextRoundBtn.textContent = `进入第 ${game.state.round + 1} 轮补给 →`;
      }
    } else {
      dom.battleResult.hidden = true;
    }
  }

  function renderBattleBreakdown() {
    const b = game.battle;
    if (!b) return;
    const elapsed = Math.max(0.1, b.time);
    const totalDps = (b.player.totalDamage / elapsed).toFixed(1);
    dom.dpsTotal.textContent = `总秒伤 ${totalDps} DPS`;

    const breakdown = b.getBreakdown();
    const maxScore = Math.max(1, ...breakdown.map((row) => row.damage + row.block + row.heal));

    const rows = breakdown.map((row) => {
      const item = el('div', 'pf-dps-row');
      const head = el('div', 'pf-dps-row-head');
      const nameWrap = el('span', 'pf-dps-name');
      const def = ITEMS[row.itemId];
      if (def) nameWrap.appendChild(createItemIconSvg(def, 16));
      nameWrap.appendChild(el('span', '', row.name));
      head.appendChild(nameWrap);

      const nums = el('span', 'pf-dps-nums');
      if (row.damage > 0) nums.appendChild(el('span', 'pf-stat-chip--dmg', `伤 ${row.damage} (${row.dps}/s)`));
      if (row.block > 0) nums.appendChild(el('span', 'pf-stat-chip--block', `盾 ${row.block}`));
      if (row.heal > 0) nums.appendChild(el('span', 'pf-stat-chip--heal', `疗 ${row.heal}`));
      head.appendChild(nums);
      item.appendChild(head);

      const track = el('div', 'pf-dps-bar-track');
      if (row.damage > 0) {
        const seg = el('div', 'pf-dps-seg-dmg');
        seg.style.width = `${Math.round((row.damage / maxScore) * 100)}%`;
        track.appendChild(seg);
      }
      if (row.block > 0) {
        const seg = el('div', 'pf-dps-seg-block');
        seg.style.width = `${Math.round((row.block / maxScore) * 100)}%`;
        track.appendChild(seg);
      }
      if (row.heal > 0) {
        const seg = el('div', 'pf-dps-seg-heal');
        seg.style.width = `${Math.round((row.heal / maxScore) * 100)}%`;
        track.appendChild(seg);
      }
      item.appendChild(track);

      const sub = el('div', 'pf-dps-sub');
      sub.appendChild(el('span', '', `触发 ${row.triggers} 次${row.crits > 0 ? ` · 💥暴击 ${row.crits}` : ''}`));
      if (row.starvedSec >= 0.15) {
        sub.appendChild(el('span', 'pf-dps-starve', `⚡ 缺耐停顿 ${row.starvedSec.toFixed(1)}s`));
      }
      item.appendChild(sub);
      return item;
    });
    dom.dpsList.replaceChildren(...rows);

    // Rival loadout summary
    dom.rivalItemCount.textContent = `${b.rival.modules.length} 模块`;
    const rivalChips = b.rival.modules.map((m) => el('span', 'pf-mini-chip', m.name));
    dom.rivalList.replaceChildren(...rivalChips);
  }

  function spawnFloatNumber(side, text, kind = 'dmg') {
    if (dom.fxStage.childElementCount > 18) {
      dom.fxStage.firstElementChild?.remove();
    }
    const node = el('span', `pf-float-num pf-float-num--${kind}`, text);
    const baseLeft = side === 'player' ? 22 : 78;
    const jitterX = (Math.random() - 0.5) * 16;
    const jitterY = 26 + Math.random() * 28;
    node.style.left = `${baseLeft + jitterX}%`;
    node.style.top = `${jitterY}%`;
    dom.fxStage.appendChild(node);
    setTimeout(() => node.remove(), 740);
  }

  function handleBattleEvents(events) {
    const now = performance.now();
    let playedSoundThisTick = false;

    for (const ev of events) {
      if (ev.sourceId && ev.side === 'player') {
        ui.firingUntil.set(ev.sourceId, now + 180);
      }

      if (ev.type === 'attack') {
        const label = ev.crit ? `💥 -${ev.value}` : `-${ev.value}`;
        spawnFloatNumber(ev.targetSide, label, ev.crit ? 'crit' : 'dmg');
        const targetCard = ev.targetSide === 'player' ? dom.fighterPlayer : dom.fighterRival;
        targetCard.classList.add('is-hit');
        setTimeout(() => targetCard.classList.remove('is-hit'), 120);
        if (!playedSoundThisTick) {
          audio.playHit(ev.crit, ev.category === 'drone');
          playedSoundThisTick = true;
        }
      } else if (ev.type === 'block') {
        spawnFloatNumber(ev.side, `🛡 +${ev.value}`, 'block');
        if (!playedSoundThisTick && ev.side === 'player') {
          audio.playShield();
          playedSoundThisTick = true;
        }
      } else if (ev.type === 'heal' && ev.value >= 2) {
        spawnFloatNumber(ev.side, `+${ev.value}`, 'heal');
        if (!playedSoundThisTick && ev.side === 'player') {
          audio.playHeal();
          playedSoundThisTick = true;
        }
      } else if (ev.type === 'special') {
        spawnFloatNumber(ev.targetSide, `${ev.label} -${ev.value}`, 'special');
        if (!playedSoundThisTick) {
          audio.playHit(true, true);
          playedSoundThisTick = true;
        }
      } else if (ev.type === 'burn_tick' || ev.type === 'poison_tick') {
        if (ev.value >= 3) {
          spawnFloatNumber(ev.targetSide, `${ev.type === 'burn_tick' ? '🔥' : '☠'} -${ev.value}`, 'dot');
        }
      }
    }
  }

  function stopBattleLoop() {
    if (ui.battleRafId !== null) {
      cancelAnimationFrame(ui.battleRafId);
      ui.battleRafId = null;
    }
  }

  function finishBattleFlow() {
    stopBattleLoop();
    const summary = game.completeBattle();
    if (!summary) return;

    if (summary.victory) {
      audio.playVictory();
      if (game.state.phase === 'victory_choice') celebrate('win');
    } else {
      audio.playDefeat();
    }

    renderAll();

    if (game.state.phase === 'gameover' || game.state.phase === 'victory_choice') {
      persistCareerIfNeeded();
      openSummaryDialog();
    }
  }

  function persistCareerIfNeeded() {
    if (ui.careerRecordedThisRun && game.state.phase !== 'gameover') return;
    const s = game.state;
    const victory = s.wins >= VICTORY_WINS;
    const res = recordRunResult(career, {
      runWins: s.wins,
      round: s.round,
      peakDps: s.peakDps,
      forgedCount: s.forgedCount,
      victory,
      daily: s.mode === 'daily',
    });
    career = res.career;
    saveCareer(career);
    ui.careerRecordedThisRun = true;
  }

  function startBattleFlow() {
    if (game.state.phase !== 'shop') return;
    if (game.state.gridItems.length === 0) {
      audio.playError();
      setBanner('货舱为空', '请至少在钛金货舱中放置 1 件模块后再出击！', 'warn');
      return;
    }

    clearHeld();
    ui.selected = null;
    const res = game.startBattle();
    if (!res.ok) return;

    if (res.forgedEvents.length > 0) {
      audio.playForge();
      const names = res.forgedEvents.map((f) => f.resultDef.name).join('、');
      announce(`开战前自动锻造完成：${names}`);
    } else {
      audio.playPickup();
    }

    ui.firingUntil.clear();
    ui.simAccum = 0;
    ui.lastFrameTs = performance.now();
    dom.fxStage.replaceChildren();
    renderAll();

    window.scrollTo(0, 0);
    const build = computeBuildStats(game.state.gridItems, game.state.commanderId);
    let lastStatsTs = -Infinity;
    const tickLoop = (ts) => {
      if (game.state.phase !== 'battle' || !game.battle) return;
      const elapsedSec = Math.min(0.1, (ts - ui.lastFrameTs) / 1000);
      ui.lastFrameTs = ts;
      ui.simAccum += elapsedSec * ui.battleSpeed;

      const allEvents = [];
      let safety = 0;
      while (ui.simAccum >= BATTLE_TICK_DT && !game.battle.finished && safety < 12) {
        ui.simAccum -= BATTLE_TICK_DT;
        allEvents.push(...game.battle.step(BATTLE_TICK_DT));
        safety += 1;
      }

      if (allEvents.length > 0) {
        handleBattleEvents(allEvents);
      }

      // The loadout is fixed for the round. Avoid rebuilding all tiles and
      // contribution rows on every display frame, especially on phones.
      if (ts - lastStatsTs >= 100) {
        lastStatsTs = ts;
        renderBattleArena();
        renderBattleBreakdown();
        renderGrid(game.state, build, []);
      }

      if (game.battle.finished) {
        finishBattleFlow();
        return;
      }
      ui.battleRafId = requestAnimationFrame(tickLoop);
    };

    ui.battleRafId = requestAnimationFrame(tickLoop);
  }

  function advanceRoundFlow() {
    if (game.state.phase === 'gameover' || game.state.phase === 'victory_choice') {
      openSummaryDialog();
      return;
    }
    const res = game.advanceToNextShop();
    if (!res.ok) return;
    window.scrollTo(0, 0);
    audio.playReroll();
    if (res.bonusGranted) {
      setBanner('舰长补给', `铁壁重工被动触发：获赠【${res.bonusGranted.name}】（已放入暂存台）！`, 'bag');
    } else if (!game.state.endless && !game.state.lastBattleSummary?.victory) {
      setBanner('再次挑战', `补给已到账，调整装备再战${game.getRivalForRound().name}。`, 'bag');
    } else {
      setBanner('整备阶段', `第 ${res.round} 轮补给就绪！首刷免费，查看蓝图可对缺失材料许愿。`, 'idle');
    }
    renderAll();
  }

  // =========================================================================
  // Modals: Commander Select, Synthesis Blueprints, Rules, Run Summary
  // =========================================================================

  function openCommanderDialog() {
    const currentId = game.state.commanderId;
    const cards = COMMANDERS.map((cmd) => {
      const btn = el('button', cmd.id === currentId ? 'pf-cmd-choice is-active' : 'pf-cmd-choice');
      btn.type = 'button';
      const tag = el('span', 'pf-cmd-tag', cmd.enName);
      tag.style.color = cmd.accent;
      tag.style.borderColor = cmd.accent;
      btn.appendChild(tag);
      btn.appendChild(el('strong', 'pf-cmd-title', cmd.name));
      btn.appendChild(el('span', 'pf-cmd-desc', cmd.tagline));
      btn.appendChild(el('span', 'pf-cmd-desc', `天赋：${cmd.passiveDesc}`));

      const gear = el('div', 'pf-cmd-gear');
      gear.appendChild(el('span', 'pf-mini-chip', `HP ${cmd.startHp}`));
      for (const st of cmd.starterItems) {
        const def = ITEMS[st.itemId];
        if (def) gear.appendChild(el('span', 'pf-mini-chip', def.name));
      }
      btn.appendChild(gear);

      btn.addEventListener('click', () => {
        stopBattleLoop();
        clearHeld();
        ui.selected = null;
        ui.hovered = null;
        ui.careerRecordedThisRun = false;
        game.startRun({ commanderId: cmd.id, mode: game.state.mode });
        audio.playForge();
        dom.commanderDialog.close();
        setBanner('舰长就绪', `已部署【${cmd.name}】！初始货舱 5×4，首刷商店免费。`, 'idle');
        renderAll();
      });
      return btn;
    });
    dom.cmdGrid.replaceChildren(...cards);
    dom.commanderDialog.showModal();
  }

  function openBlueprintsDialog() {
    const statuses = getBlueprintStatuses(game.state);
    const hasReady = statuses.some((b) => b.status === 'ready');
    dom.bpForgeBtn.hidden = !(hasReady && game.state.phase === 'shop');

    const cards = statuses.map((entry) => {
      const item = el('div', entry.wished ? 'pf-bp-item is-wished' : 'pf-bp-item');
      item.dataset.status = entry.status;

      const top = el('div', 'pf-bp-top');
      top.appendChild(el('span', 'pf-bp-status', entry.statusLabel));
      const wishBtn = el(
        'button',
        entry.wished ? 'pf-wish-btn is-wished' : 'pf-wish-btn',
        entry.wished ? '★ 已设为商店许愿' : '★ 商店许愿'
      );
      wishBtn.type = 'button';
      wishBtn.addEventListener('click', () => {
        game.setWishedRecipe(entry.recipe.id);
        audio.playPickup();
        openBlueprintsDialog();
        renderAll();
      });
      top.appendChild(wishBtn);
      item.appendChild(top);

      const formula = el('div', 'pf-bp-formula');
      entry.ingredientDefs.forEach((ingDef, idx) => {
        if (idx > 0) formula.appendChild(el('span', 'pf-muted', '+'));
        const tag = el('span', entry.hasFlags[idx] ? 'pf-bp-ing is-owned' : 'pf-bp-ing', `${entry.hasFlags[idx] ? '✓ ' : ''}${ingDef.name}`);
        formula.appendChild(tag);
      });
      formula.appendChild(el('span', 'pf-muted', '→'));
      formula.appendChild(el('span', 'pf-bp-result', entry.resultDef.name));
      item.appendChild(formula);

      item.appendChild(el('p', 'pf-bp-summary', entry.recipe.summary));
      return item;
    });

    dom.bpList.replaceChildren(...cards);
    if (!dom.blueprintDialog.open) {
      dom.blueprintDialog.showModal();
    }
  }

  function openRulesDialog() {
    const cells = [
      ['最高胜场', `${career.bestWins} 胜`],
      ['最高轮次', `第 ${career.bestRound} 轮`],
      ['峰值秒伤', `${career.bestDps} DPS`],
      ['累计锻造', `${career.forgedCount} 件`],
    ].map(([label, val]) => {
      const cell = el('div', 'pf-record-cell');
      cell.appendChild(el('span', 'pf-record-label', label));
      cell.appendChild(el('span', 'pf-record-val', val));
      return cell;
    });
    dom.rulesRecords.replaceChildren(...cells);
    dom.rulesDialog.showModal();
  }

  function openSummaryDialog() {
    const s = game.state;
    const isVictory = s.wins >= VICTORY_WINS;
    const canEndless = s.phase === 'victory_choice';
    const cmd = game.getCommander();

    dom.summaryEyebrow.textContent = isVictory
      ? 'VICTORY · 10 胜制霸星海'
      : 'VOYAGE ENDED · 舰体能源耗尽';
    dom.summaryTitle.textContent = canEndless
      ? '星海制霸 · 10 胜达成！'
      : isVictory
        ? `无尽星海止步第 ${s.round} 轮`
        : `航程止步第 ${s.round} 轮`;

    const badges = [
      el('span', 'pf-synergy-chip', `舰长：${cmd.name}`),
      el('span', 'pf-synergy-chip', `锻造 ${s.forgedCount} 件`),
      el('span', 'pf-synergy-chip', `货舱 ${countUnlockedCells(s.unlocked)}/48`),
    ];
    if (s.mode === 'daily') badges.push(el('span', 'pf-daily-tag', `✦ 每日星域 ${s.dailyKey}`));
    dom.summaryBadges.replaceChildren(...badges);

    dom.summaryNote.textContent = canEndless
      ? '你已击败全部 10 艘敌舰！可选择继续踏入【无尽星海】挑战极限配装，或更换舰长流派开启全新航程。'
      : `本局共获胜 ${s.wins} 场、锻造 ${s.forgedCount} 件高阶模块，峰值输出达到 ${s.peakDps.toFixed(1)} DPS。`;

    const stats = [
      ['本局胜场', `${s.wins}`],
      ['抵达轮次', `R${s.round}`],
      ['峰值秒伤', `${s.peakDps.toFixed(1)}`],
      ['生涯最高胜', `${career.bestWins}`],
    ].map(([label, val]) => {
      const cell = el('div', 'pf-record-cell');
      cell.appendChild(el('span', 'pf-record-label', label));
      cell.appendChild(el('span', 'pf-record-val', val));
      return cell;
    });
    dom.summaryGrid.replaceChildren(...stats);
    dom.summaryEndlessBtn.hidden = !canEndless;
    dom.summaryDialog.showModal();
  }

  // =========================================================================
  // Placement, Forge, Rotate & Dual Interaction Handlers
  // =========================================================================

  function executeForgeNow() {
    if (game.state.phase !== 'shop') return;
    clearHeld();
    ui.selected = null;
    const forged = game.forgeAllReady();
    if (forged.length === 0) {
      audio.playError();
      renderAll();
      return;
    }
    audio.playForge();
    const names = forged.map((f) => f.resultDef.name).join('、');
    setBanner('锻造完成', `✦ 成功锻造【${names}】！可立即调整星位共振。`, 'forge');
    announce(`成功锻造 ${names}`);
    if (dom.blueprintDialog.open) {
      openBlueprintsDialog();
    }
    renderAll();
  }

  function tryDropHeldAtGrid(cell) {
    if (!ui.held || !cell) return false;
    const def = ITEMS[ui.held.itemId];
    const anchor = getAnchorForHoverCell(ui.held.itemId, ui.held.rotation, cell);
    if (!anchor) return false;

    const res = game.placeOnGrid(ui.held.source, anchor.x, anchor.y, ui.held.rotation);
    if (res.ok) {
      if (res.action === 'expand') {
        ui.selected = null;
        audio.playExpand();
        setBanner('货舱扩容', `永久解锁 +${res.expandedCells} 格钛金货舱空间！`, 'bag');
        announce(`解锁 ${res.expandedCells} 格货舱`);
      } else {
        const build = computeBuildStats(game.state.gridItems, game.state.commanderId);
        const lit = res.instance ? (build.itemStats[res.instance.instanceId]?.litStars || 0) > 0 : false;
        audio.playSnap(lit);
        const pairs = findSynthesisPairs(game.state.gridItems, game.state.unlocked);
        if (pairs.length > 0) {
          setBanner('蓝图就绪', `✦ 检测到 ${pairs.length} 组相邻合成！可点「立即锻造」或开战自动合成。`, 'forge');
        } else if (res.action === 'swapped') {
          setBanner('智能换位', `已置入【${def.name}】，原模块已移入暂存台。`, 'idle');
        } else {
          setBanner('已部署', `【${def.name}】已装入钛金货舱。`, 'idle');
        }
        if (res.instance) {
          ui.selected = { zone: 'grid', instanceId: res.instance.instanceId, itemId: res.instance.itemId };
        }
      }
      clearHeld();
      renderAll();
      return true;
    }

    audio.playError();
    if (res.reason === 'insufficient_gold') {
      setBanner('星币不足', `购买【${def.name}】需要 ◈ ${def.cost} 星币。`, 'warn');
    } else if (res.reason === 'locked_cell') {
      setBanner('区域未解锁', '请将模块放入已解锁货舱格，或先购买扩展货舱扩容！', 'warn');
    } else if (res.reason === 'disconnected' || res.reason === 'no_locked_cells') {
      setBanner('扩容位置无效', '扩展货舱必须紧贴已解锁边界并覆盖至少 1 格未解锁区域。', 'warn');
    } else {
      setBanner('无法放置', '目标格位空间不足或被阻挡，可按 R 旋转或先移至暂存台。', 'warn');
    }
    return false;
  }

  function tryDropHeldAtBench(benchIdx) {
    if (!ui.held) return false;
    const def = ITEMS[ui.held.itemId];
    const res = game.moveToBench(ui.held.source, benchIdx);
    if (res.ok) {
      ui.selected = null;
      audio.playSnap(false);
      setBanner('已暂存', `【${def.name}】已移入暂存台（不参与当前战斗）。`, 'idle');
      clearHeld();
      renderAll();
      return true;
    }
    audio.playError();
    if (res.reason === 'insufficient_gold') {
      setBanner('星币不足', `购买【${def.name}】需要 ◈ ${def.cost} 星币。`, 'warn');
    } else {
      setBanner('暂存台已满', '该暂存槽已被占用，请选择空槽或出售闲置模块。', 'warn');
    }
    return false;
  }

  function handleRotateAction() {
    if (game.state.phase !== 'shop') return;
    if (ui.held) {
      ui.held.rotation = normalizeRotation(ui.held.rotation + 1);
      audio.playRotate();
      renderAll();
      return;
    }
    if (ui.selected && ui.selected.zone === 'grid') {
      const res = game.rotateGridItem(ui.selected.instanceId);
      if (res.ok) {
        audio.playRotate();
        renderAll();
      } else {
        audio.playError();
        setBanner('无法原地旋转', '周围空间受阻，可点击拾起该模块旋转后再放入空位。', 'warn');
      }
    }
  }

  function handleSellAction() {
    if (game.state.phase !== 'shop') return;
    const source = ui.held ? ui.held.source : ui.selected;
    if (!source || (source.zone !== 'grid' && source.zone !== 'bench')) return;
    const res = game.sellItem(source);
    if (res.ok) {
      audio.playSell();
      clearHeld();
      ui.selected = null;
      setBanner('已出售', `出售【${ITEMS[res.itemId].name}】，返还 +${res.refund} 星币。`, 'idle');
      renderAll();
    }
  }

  // =========================================================================
  // Pointer & Click Event Binding (Grid + Bench + Shop)
  // =========================================================================

  dom.gridStage.addEventListener('pointerdown', (event) => {
    if (ui.pendingDrag) return;
    if (game.state.phase !== 'shop') return;
    if (event.button === 2) return; // Right-click handled by contextmenu rotate
    if (event.button !== 0) return;

    const cell = getCellAtClientPoint(event.clientX, event.clientY);
    if (!cell) return;
    ui.hoverCell = cell;

    // If already click-holding an item, try placing immediately on pointerdown!
    if (ui.held && !ui.isPointerDragging) {
      tryDropHeldAtGrid(cell);
      return;
    }

    const item = findGridItemAt(cell.x, cell.y);
    if (!item) {
      ui.selected = null;
      renderAll();
      return;
    }

    ui.selected = { zone: 'grid', instanceId: item.instanceId, itemId: item.itemId };
    ui.pendingDrag = {
      source: { zone: 'grid', instanceId: item.instanceId },
      itemId: item.itemId,
      rotation: item.rotation,
      startX: event.clientX,
      startY: event.clientY,
      pointerId: event.pointerId,
    };
    renderAll();
  });

  dom.gridStage.addEventListener('pointermove', (event) => {
    if (game.state.phase !== 'shop') return;
    if (ui.isPointerDragging || (ui.pendingDrag && ui.pendingDrag.pointerId !== event.pointerId)) return;
    const cell = getCellAtClientPoint(event.clientX, event.clientY);
    const prevCell = ui.hoverCell;
    ui.hoverCell = cell;

    if (!ui.isPointerDragging && !ui.held) {
      const item = cell ? findGridItemAt(cell.x, cell.y) : null;
      const nextHovId = item?.instanceId || null;
      const prevHovId = ui.hovered?.instanceId || null;
      if (nextHovId !== prevHovId) {
        ui.hovered = item ? { zone: 'grid', instanceId: item.instanceId, itemId: item.itemId } : null;
        renderAll();
      }
    } else if (ui.held && (!prevCell || !cell || prevCell.x !== cell.x || prevCell.y !== cell.y)) {
      renderAll();
    }
  });

  dom.gridStage.addEventListener('pointerleave', () => {
    if (game.state.phase !== 'shop') return;
    if (!ui.isPointerDragging) {
      ui.hoverCell = null;
      if (ui.hovered?.zone === 'grid') ui.hovered = null;
      renderAll();
    }
  });

  dom.gridStage.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (game.state.phase !== 'shop') return;
    if (ui.held) {
      handleRotateAction();
      return;
    }
    const cell = getCellAtClientPoint(event.clientX, event.clientY);
    const item = cell ? findGridItemAt(cell.x, cell.y) : null;
    if (item) {
      ui.selected = { zone: 'grid', instanceId: item.instanceId, itemId: item.itemId };
      handleRotateAction();
    }
  });

  // Bench Slot Interactions
  dom.benchSlots.addEventListener('pointerdown', (event) => {
    if (ui.pendingDrag) return;
    if (game.state.phase !== 'shop' || event.button !== 0) return;
    const slotEl = event.target.closest('.pf-bench-slot');
    if (!slotEl) return;
    const idx = Number(slotEl.dataset.benchIndex);

    if (ui.held && !ui.isPointerDragging) {
      if (ui.held.source.zone === 'bench' && ui.held.source.benchIndex === idx) {
        clearHeld();
        renderAll();
        return;
      }
      tryDropHeldAtBench(idx);
      return;
    }

    const item = game.state.bench[idx];
    if (!item) return;

    ui.selected = { zone: 'bench', benchIndex: idx, itemId: item.itemId };
    ui.pendingDrag = {
      source: { zone: 'bench', benchIndex: idx },
      itemId: item.itemId,
      rotation: item.rotation || 0,
      startX: event.clientX,
      startY: event.clientY,
      pointerId: event.pointerId,
    };
    renderAll();
  });

  dom.benchSlots.addEventListener('pointerover', (event) => {
    if (ui.held) return;
    const slotEl = event.target.closest('.pf-bench-slot');
    if (!slotEl) return;
    const idx = Number(slotEl.dataset.benchIndex);
    const item = game.state.bench[idx];
    if (item) {
      ui.hovered = { zone: 'bench', benchIndex: idx, itemId: item.itemId };
      renderInspector(game.state, computeBuildStats(game.state.gridItems, game.state.commanderId));
    }
  });

  dom.benchSlots.addEventListener('pointerleave', () => {
    if (ui.hovered?.zone === 'bench') {
      ui.hovered = null;
      renderInspector(game.state, computeBuildStats(game.state.gridItems, game.state.commanderId));
    }
  });

  function quickBuy(idx) {
    const slot = game.state.shop[idx];
    if (!slot || slot.sold || ui.pendingDrag || game.state.phase !== 'shop') return;
    const name = ITEMS[slot.itemId].name;
    const res = game.equipShopSlot(idx);
    if (!res.ok) {
      audio.playError();
      const reason = res.reason === 'no_locked_cells' ? '货舱已全部解锁' :
        res.reason === 'insufficient_gold' ? '星币不足' : '货舱和暂存台已满';
      setBanner('未购买', reason + '，未扣费。', 'warn');
      return;
    }
    clearHeld();
    ui.selected = res.instance ? {
      zone: res.zone, instanceId: res.instance.instanceId, itemId: slot.itemId, benchIndex: res.benchIndex,
    } : null;
    if (res.action === 'expand') {
      audio.playExpand();
      setBanner('扩容成功', `新增 ${res.expandedCells} 格，花费 ${slot.cost} 星币。`, 'bag');
    } else {
      audio.playBuy();
      const parked = res.zone === 'bench';
      setBanner(parked ? '已暂存' : '已装备', name + (parked ? '放入暂存台，移入货舱才参战。' : '已装入货舱，可拖动调整位置。'));
    }
    renderAll();
  }

  // Shop Card Interactions
  dom.shopSlots.addEventListener('pointerdown', (event) => {
    if (ui.pendingDrag) return;
    if (game.state.phase !== 'shop' || event.button !== 0) return;
    if (event.target.closest('button')) return;
    const cardEl = event.target.closest('.pf-shop-card');
    if (!cardEl) return;
    const idx = Number(cardEl.dataset.shopIndex);
    const slot = game.state.shop[idx];
    if (!slot || slot.sold) return;

    if (ui.held?.source.zone === 'shop' && ui.held.source.slotIndex === idx) {
      cancelSelection();
      return;
    }
    clearHeld();

    if (game.state.gold < slot.cost) {
      audio.playError();
      setBanner('星币不足', `购买【${ITEMS[slot.itemId].name}】需要 ◈ ${slot.cost} 星币。`, 'warn');
      ui.selected = { zone: 'shop', slotIndex: idx, itemId: slot.itemId };
      renderAll();
      return;
    }

    ui.selected = { zone: 'shop', slotIndex: idx, itemId: slot.itemId };
    ui.pendingDrag = {
      source: { zone: 'shop', slotIndex: idx },
      itemId: slot.itemId,
      rotation: 0,
      startX: event.clientX,
      startY: event.clientY,
      pointerId: event.pointerId,
    };
    renderAll();
  });

  dom.shopSlots.addEventListener('pointerover', (event) => {
    if (ui.held || event.pointerType === 'touch') return;
    const cardEl = event.target.closest('.pf-shop-card');
    if (!cardEl) return;
    const idx = Number(cardEl.dataset.shopIndex);
    const slot = game.state.shop[idx];
    if (slot && !slot.sold) {
      if (ui.hovered?.zone === 'shop' && ui.hovered.slotIndex === idx) return;
      ui.hovered = { zone: 'shop', slotIndex: idx, itemId: slot.itemId };
      renderInspector(game.state, computeBuildStats(game.state.gridItems, game.state.commanderId));
    }
  });

  dom.shopSlots.addEventListener('pointerleave', () => {
    if (ui.hovered?.zone === 'shop') {
      ui.hovered = null;
      renderInspector(game.state, computeBuildStats(game.state.gridItems, game.state.commanderId));
    }
  });

  // Document-level pointer move/up for buttery smooth cross-zone dragging & click-pickup
  document.addEventListener('pointermove', (event) => {
    if (ui.pendingDrag && ui.pendingDrag.pointerId !== event.pointerId) return;
    if (ui.pendingDrag && !ui.isPointerDragging) {
      const dx = event.clientX - ui.pendingDrag.startX;
      const dy = event.clientY - ui.pendingDrag.startY;
      if (Math.hypot(dx, dy) >= 6) {
        ui.isPointerDragging = true;
        ui.held = {
          source: ui.pendingDrag.source,
          itemId: ui.pendingDrag.itemId,
          rotation: ui.pendingDrag.rotation,
        };
        audio.playPickup();
        const canSell = ui.held.source.zone === 'grid' || ui.held.source.zone === 'bench';
        dom.sellBtn.classList.toggle('is-drop-ready', canSell);
        updateDragFloat(event.clientX, event.clientY);
        renderAll();
      }
    }

    if (ui.isPointerDragging && ui.held) {
      updateDragFloat(event.clientX, event.clientY);
      const cell = getCellAtClientPoint(event.clientX, event.clientY);
      const changed =
        (cell === null) !== (ui.hoverCell === null) ||
        (cell && ui.hoverCell && (cell.x !== ui.hoverCell.x || cell.y !== ui.hoverCell.y));
      ui.hoverCell = cell;
      if (changed) renderAll();
    }
  });

  document.addEventListener('pointerup', (event) => {
    if (ui.pendingDrag && ui.pendingDrag.pointerId !== event.pointerId) return;
    if (ui.isPointerDragging && ui.held) {
      const cell = getCellAtClientPoint(event.clientX, event.clientY);
      if (cell) {
        if (!tryDropHeldAtGrid(cell)) {
          clearHeld();
          renderAll();
        }
        return;
      }

      const targetEl = document.elementFromPoint(event.clientX, event.clientY);
      const benchEl = targetEl?.closest?.('.pf-bench-slot');
      if (benchEl) {
        const idx = Number(benchEl.dataset.benchIndex);
        if (!tryDropHeldAtBench(idx)) {
          clearHeld();
          renderAll();
        }
        return;
      }

      if (targetEl?.closest?.('#pf-sell-btn')) {
        if (ui.held.source.zone === 'shop') { cancelSelection(); return; }
        handleSellAction();
        return;
      }

      clearHeld();
      renderAll();
      return;
    }

    // Was a clean click (moved < 6px): toggle click-hold for click-to-place ergonomics!
    if (ui.pendingDrag) {
      const pd = ui.pendingDrag;
      ui.pendingDrag = null;
      const def = ITEMS[pd.itemId];
      ui.held = {
        source: pd.source,
        itemId: pd.itemId,
        rotation: pd.rotation,
      };
      audio.playPickup();
      if (def.category === 'bag' && pd.source.zone === 'shop') {
        setBanner('扩容就绪', `${def.name} · 点绿点扩容，点价格自动扩容。`, 'bag');
      } else if (pd.source.zone === 'shop') {
        setBanner('选购中', `${def.name} · 点绿点放置，点价格自动装备。`, 'idle');
      } else {
        setBanner('已拾起', `${def.name} · 点绿点或暂存槽放下。`, 'idle');
      }
      renderAll();
    }
  });

  function cancelDrag(event) {
    if (!ui.pendingDrag) return;
    if (event.type === 'pointercancel' && event.pointerId !== ui.pendingDrag.pointerId) return;
    clearHeld();
    renderAll();
  }
  document.addEventListener('pointercancel', cancelDrag);
  window.addEventListener('blur', cancelDrag);

  // =========================================================================
  // Controls & Keyboard Bindings
  // =========================================================================

  function cancelSelection() {
    clearHeld();
    ui.selected = null;
    setBanner('已取消', '点价格自动装备，或把商品拖进亮格。');
    renderAll();
  }

  dom.cancelBtn.addEventListener('click', cancelSelection);
  dom.intelBtn.addEventListener('click', () => {
    document.getElementById('pf-intel-body').append(dom.intel);
    dom.intelDialog.showModal();
  });
  dom.intelDialog.addEventListener('close', () => dom.shopConsole.append(dom.intel));
  dom.rotateBtn.addEventListener('click', handleRotateAction);
  dom.sellBtn.addEventListener('click', handleSellAction);
  dom.forgeNowBtn.addEventListener('click', executeForgeNow);
  dom.bpForgeBtn.addEventListener('click', executeForgeNow);

  dom.rerollBtn.addEventListener('click', () => {
    if (game.state.phase !== 'shop') return;
    const res = game.rollShop({ free: false, initial: false });
    if (res.ok) {
      clearHeld();
      ui.selected = null;
      setBanner('补给更新', '锁定商品已保留，点价格可自动装备。');
      audio.playReroll();
      renderAll();
    } else {
      audio.playError();
      setBanner('星币不足', `刷新商店需要 ◈ ${REROLL_COST} 星币。`, 'warn');
    }
  });

  dom.wishClear.addEventListener('click', () => {
    game.setWishedRecipe(null);
    audio.playPickup();
    renderAll();
  });

  dom.blueprintsBtn.addEventListener('click', openBlueprintsDialog);
  dom.shopBpBtn.addEventListener('click', openBlueprintsDialog);
  dom.commanderBtn.addEventListener('click', openCommanderDialog);
  dom.rulesBtn.addEventListener('click', openRulesDialog);
  dom.restartBtn.addEventListener('click', openCommanderDialog);

  dom.muteBtn.addEventListener('click', () => {
    const next = !audio.isMuted();
    audio.setMuted(next);
    dom.muteBtn.setAttribute('aria-pressed', String(next));
    dom.muteBtn.textContent = next ? '✕' : '♪';
  });

  dom.modeStandard.addEventListener('click', () => {
    if (game.state.mode === 'standard') return;
    stopBattleLoop();
    clearHeld();
    ui.selected = null;
    ui.careerRecordedThisRun = false;
    game.startRun({ commanderId: game.state.commanderId, mode: 'standard' });
    audio.playReroll();
    setBanner('标准航程', '已切换至标准星域模式。', 'idle');
    renderAll();
  });

  dom.modeDaily.addEventListener('click', () => {
    if (game.state.mode === 'daily') return;
    stopBattleLoop();
    clearHeld();
    ui.selected = null;
    ui.careerRecordedThisRun = false;
    game.startRun({ commanderId: game.state.commanderId, mode: 'daily' });
    audio.playForge();
    setBanner('每日星域', `今日固定种子 ${game.state.dailyKey} 已载入，商店与敌舰序列全网一致！`, 'forge');
    renderAll();
  });

  dom.battleBtn.addEventListener('click', startBattleFlow);
  dom.nextRoundBtn.addEventListener('click', advanceRoundFlow);

  dom.skipBattleBtn.addEventListener('click', () => {
    if (game.state.phase !== 'battle' || !game.battle) return;
    game.battle.resolveAll();
    finishBattleFlow();
  });

  document.querySelectorAll('.pf-speed-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.battleSpeed = Number(btn.dataset.speed) || 1;
      audio.playPickup();
      renderBattleArena();
    });
  });

  dom.summaryEndlessBtn.addEventListener('click', () => {
    dom.summaryDialog.close();
    const res = game.enterEndlessMode();
    if (res.ok) {
      audio.playForge();
      setBanner('无尽星海', `欢迎进入无尽星海第 ${res.round} 轮！挑战极限传说配装。`, 'forge');
      renderAll();
    }
  });

  dom.summaryNewBtn.addEventListener('click', () => {
    dom.summaryDialog.close();
    openCommanderDialog();
  });

  dom.summaryDailyBtn.addEventListener('click', () => {
    dom.summaryDialog.close();
    stopBattleLoop();
    clearHeld();
    ui.selected = null;
    ui.careerRecordedThisRun = false;
    game.startRun({ commanderId: game.state.commanderId, mode: 'daily' });
    audio.playForge();
    renderAll();
  });

  // Global Keyboard Shortcuts
  document.addEventListener('keydown', (event) => {
    const anyDialogOpen = [
      dom.commanderDialog,
      dom.blueprintDialog,
      dom.rulesDialog,
      dom.summaryDialog,
      dom.intelDialog,
    ].some((d) => d && d.open);

    if (event.key === 'Escape' && !anyDialogOpen && ui.held) {
      cancelSelection();
      return;
    }

    if (anyDialogOpen || event.repeat) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.code === 'Space' && event.target.matches('button:focus-visible')) return;

    const key = event.key.toLowerCase();
    if (key === 'r') {
      event.preventDefault();
      handleRotateAction();
    } else if (key === 's' || key === 'delete' || key === 'backspace') {
      if (game.state.phase === 'shop' && (ui.held || ui.selected)) {
        event.preventDefault();
        handleSellAction();
      }
    } else if (key === 'b') {
      event.preventDefault();
      openBlueprintsDialog();
    } else if (key === 'm') {
      dom.muteBtn.click();
    } else if (event.key === '?') {
      openRulesDialog();
    } else if (event.code === 'Space') {
      event.preventDefault();
      if (game.state.phase === 'shop') {
        startBattleFlow();
      } else if (game.state.phase === 'battle_done') {
        advanceRoundFlow();
      }
    } else if (game.state.phase === 'battle' && (key === '1' || key === '2' || key === '4')) {
      ui.battleSpeed = Number(key);
      renderBattleArena();
    }
  });

  // Boot initial run (respecting ?mode=daily query param)
  const params = new URLSearchParams(window.location.search);
  const initialMode = params.get('mode') === 'daily' ? 'daily' : 'standard';
  game.startRun({ commanderId: 'volt_striker', mode: initialMode });
  if (initialMode === 'daily') {
    setBanner('每日星域', `今日固定种子 ${game.state.dailyKey} 已就绪！可点击顶部舰长按钮切换流派。`, 'forge');
  }
  renderAll();

  // Register offline Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}
