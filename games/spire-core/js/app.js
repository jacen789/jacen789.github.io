import { setupLightDismissFallback } from '../../../shared/dialog.js';
import { celebrate } from '../../../shared/celebrate.js';
// UI controller, stylized SVG artwork renderer, input bindings, and local career persistence
// for 《穹塔尖兵 · SPIRE CORE》. Zero innerHTML, zero banned purple hexes, Node-safe imports.

import { PILOT_ORDER } from './data.js';
import {
  ACT_META,
  FLAT_SHOP_REMOVE_PRICE,
  MIN_DECK_SIZE,
  PILOTS,
  RELIC_SPECS,
  ROOM_META,
  SpireCoreGame,
  TOTAL_ACTS,
  resolveCardSpec,
} from './engine.js';
import { SpireAudio } from './audio.js';

export const STORAGE_KEY = 'spire_core_v1';

export function createDefaultCareer() {
  return {
    bestFloor: 0,
    bestAct: 0,
    wins: 0,
    bestDamage: 0,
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
    return {
      bestFloor: Number.isFinite(parsed?.bestFloor) ? Math.max(0, Math.floor(parsed.bestFloor)) : 0,
      bestAct: Number.isFinite(parsed?.bestAct) ? Math.max(0, Math.floor(parsed.bestAct)) : 0,
      wins: Number.isFinite(parsed?.wins) ? Math.max(0, Math.floor(parsed.wins)) : 0,
      bestDamage: Number.isFinite(parsed?.bestDamage) ? Math.max(0, Math.floor(parsed.bestDamage)) : 0,
      dailyCleared: Array.isArray(parsed?.dailyCleared)
        ? parsed.dailyCleared.filter((x) => typeof x === 'string').slice(-30)
        : [],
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
  { floor = 0, act = 1, victory = false, maxSingleHit = 0, dailyKey = null } = {}
) {
  const prev = career || createDefaultCareer();
  const safeFloor = Math.max(0, Math.floor(floor));
  const safeAct = Math.max(1, Math.floor(act));
  const safeDmg = Math.max(0, Math.floor(maxSingleHit));
  const dailySet = new Set(Array.isArray(prev.dailyCleared) ? prev.dailyCleared : []);
  if (victory && dailyKey) {
    dailySet.add(String(dailyKey));
  }
  return {
    bestFloor: Math.max(prev.bestFloor, safeFloor),
    bestAct: Math.max(prev.bestAct, safeAct),
    wins: prev.wins + (victory ? 1 : 0),
    bestDamage: Math.max(prev.bestDamage, safeDmg),
    dailyCleared: [...dailySet].slice(-30),
  };
}

// ==================== PURE DOM & SVG HELPERS (ZERO innerHTML) ====================

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

function svgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (child) node.appendChild(child);
  }
  return node;
}

function buildPilotSvg(pilotId) {
  const svg = svgEl('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' });
  // Base orbital platform halo
  svg.appendChild(svgEl('ellipse', { cx: 60, cy: 104, rx: 40, ry: 8, fill: '#0b0f17', stroke: '#38bdf8', 'stroke-opacity': 0.35, 'stroke-width': 1.5 }));

  if (pilotId === 'vanguard') {
    // Heavy Brass Titan Mech with Hex Shield
    svg.appendChild(svgEl('rect', { x: 34, y: 36, width: 52, height: 48, rx: 10, fill: '#1e2c42', stroke: '#e2a84b', 'stroke-width': 3 }));
    svg.appendChild(svgEl('polygon', { points: '42,20 78,20 84,38 36,38', fill: '#e2a84b', stroke: '#f6c76b', 'stroke-width': 2 }));
    svg.appendChild(svgEl('rect', { x: 46, y: 26, width: 28, height: 7, rx: 3, fill: '#38bdf8' }));
    // Left armored shield
    svg.appendChild(svgEl('polygon', { points: '16,42 36,36 38,84 22,92 14,76', fill: '#142235', stroke: '#38bdf8', 'stroke-width': 2.5 }));
    svg.appendChild(svgEl('line', { x1: 26, y1: 45, x2: 26, y2: 80, stroke: '#7dd3fc', 'stroke-width': 2 }));
    // Chest core & legs
    svg.appendChild(svgEl('circle', { cx: 60, cy: 58, r: 10, fill: '#0b0f17', stroke: '#f6c76b', 'stroke-width': 2.5 }));
    svg.appendChild(svgEl('circle', { cx: 60, cy: 58, r: 5, fill: '#38bdf8' }));
    svg.appendChild(svgEl('rect', { x: 40, y: 84, width: 14, height: 18, rx: 3, fill: '#26364f', stroke: '#e2a84b', 'stroke-width': 1.8 }));
    svg.appendChild(svgEl('rect', { x: 66, y: 84, width: 14, height: 18, rx: 3, fill: '#26364f', stroke: '#e2a84b', 'stroke-width': 1.8 }));
  } else if (pilotId === 'phantom') {
    // Sleek Teal Stealth Striker with Twin Photon Shivs
    svg.appendChild(svgEl('polygon', { points: '60,16 78,34 72,82 48,82 42,34', fill: '#142334', stroke: '#2dd4bf', 'stroke-width': 2.6 }));
    svg.appendChild(svgEl('polygon', { points: '50,30 70,30 66,38 54,38', fill: '#34d399' }));
    // Twin energy blades
    svg.appendChild(svgEl('polygon', { points: '12,68 42,46 40,56 18,76', fill: '#2dd4bf', 'fill-opacity': 0.85 }));
    svg.appendChild(svgEl('polygon', { points: '108,68 78,46 80,56 102,76', fill: '#38bdf8', 'fill-opacity': 0.85 }));
    // Agile chevron core
    svg.appendChild(svgEl('polyline', { points: '50,52 60,64 70,52', fill: 'none', stroke: '#f6c76b', 'stroke-width': 3, 'stroke-linecap': 'round' }));
    svg.appendChild(svgEl('path', { d: 'M50 82 L42 102 M70 82 L78 102', stroke: '#2dd4bf', 'stroke-width': 5, 'stroke-linecap': 'round' }));
  } else {
    // Arc Savant Orbital Reactor Mech
    svg.appendChild(svgEl('circle', { cx: 60, cy: 54, r: 34, fill: 'none', stroke: '#38bdf8', 'stroke-dasharray': '8 5', 'stroke-width': 2 }));
    svg.appendChild(svgEl('polygon', { points: '60,18 82,48 60,88 38,48', fill: '#15253a', stroke: '#7dd3fc', 'stroke-width': 2.6 }));
    svg.appendChild(svgEl('polygon', { points: '60,32 72,48 60,66 48,48', fill: '#38bdf8', 'fill-opacity': 0.85 }));
    svg.appendChild(svgEl('circle', { cx: 60, cy: 48, r: 6, fill: '#f6c76b' }));
    // Orbiting capacitors
    svg.appendChild(svgEl('circle', { cx: 24, cy: 48, r: 7, fill: '#182334', stroke: '#e2a84b', 'stroke-width': 2 }));
    svg.appendChild(svgEl('circle', { cx: 96, cy: 48, r: 7, fill: '#182334', stroke: '#e2a84b', 'stroke-width': 2 }));
    svg.appendChild(svgEl('path', { d: 'M31 48 L44 48 M76 48 L89 48', stroke: '#7dd3fc', 'stroke-width': 2.2 }));
  }
  return svg;
}

function buildEnemySvg(art, role) {
  const svg = svgEl('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' });
  const accent = role === 'boss' ? '#f43f5e' : role === 'elite' ? '#fb923c' : '#e2a84b';
  const secondary = role === 'boss' ? '#f6c76b' : '#38bdf8';

  svg.appendChild(svgEl('ellipse', { cx: 60, cy: 105, rx: 38, ry: 7, fill: '#0b0f17', stroke: accent, 'stroke-opacity': 0.4, 'stroke-width': 1.5 }));

  if (art === 'furnace_boss') {
    // Act 1 Boss: Furnace Guardian
    svg.appendChild(svgEl('polygon', { points: '24,26 96,26 106,64 88,96 32,96 14,64', fill: '#221820', stroke: '#fb923c', 'stroke-width': 3.2 }));
    svg.appendChild(svgEl('rect', { x: 36, y: 40, width: 48, height: 22, rx: 5, fill: '#f43f5e', 'fill-opacity': 0.88 }));
    svg.appendChild(svgEl('line', { x1: 44, y1: 40, x2: 44, y2: 62, stroke: '#0b0f17', 'stroke-width': 3 }));
    svg.appendChild(svgEl('line', { x1: 60, y1: 40, x2: 60, y2: 62, stroke: '#0b0f17', 'stroke-width': 3 }));
    svg.appendChild(svgEl('line', { x1: 76, y1: 40, x2: 76, y2: 62, stroke: '#0b0f17', 'stroke-width': 3 }));
    svg.appendChild(svgEl('polygon', { points: '42,14 60,26 78,14 72,30 48,30', fill: '#f6c76b' }));
    svg.appendChild(svgEl('circle', { cx: 60, cy: 78, r: 9, fill: '#fb923c', stroke: '#fde68a', 'stroke-width': 2 }));
  } else if (art === 'twin_alpha' || art === 'twin_beta') {
    // Act 2 Boss: Twin Magnets
    const poleColor = art === 'twin_alpha' ? '#f43f5e' : '#38bdf8';
    svg.appendChild(svgEl('circle', { cx: 60, cy: 56, r: 34, fill: '#151e2e', stroke: poleColor, 'stroke-width': 3.2 }));
    svg.appendChild(svgEl('path', { d: 'M32 30 A38 38 0 0 1 88 30', fill: 'none', stroke: '#f6c76b', 'stroke-width': 3.5 }));
    svg.appendChild(svgEl('path', { d: 'M32 82 A38 38 0 0 0 88 82', fill: 'none', stroke: poleColor, 'stroke-width': 3.5 }));
    svg.appendChild(svgEl('polygon', { points: '60,34 78,56 60,78 42,56', fill: poleColor, 'fill-opacity': 0.85 }));
    svg.appendChild(svgEl('circle', { cx: 60, cy: 56, r: 8, fill: '#0b0f17', stroke: '#f6c76b', 'stroke-width': 2.5 }));
  } else if (art === 'overmind_boss') {
    // Act 3 Final Boss: Spire Core Overmind
    svg.appendChild(svgEl('polygon', { points: '60,8 104,34 104,84 60,108 16,84 16,34', fill: '#191926', stroke: '#f43f5e', 'stroke-width': 3.2 }));
    svg.appendChild(svgEl('polygon', { points: '60,20 92,39 92,77 60,96 28,77 28,39', fill: '#111827', stroke: '#e2a84b', 'stroke-width': 2.2 }));
    svg.appendChild(svgEl('circle', { cx: 60, cy: 58, r: 20, fill: '#f43f5e', 'fill-opacity': 0.25, stroke: '#f43f5e', 'stroke-width': 2.5 }));
    svg.appendChild(svgEl('polygon', { points: '60,42 74,58 60,74 46,58', fill: '#f6c76b' }));
    svg.appendChild(svgEl('circle', { cx: 60, cy: 58, r: 6, fill: '#38bdf8' }));
  } else if (art === 'warden' || art === 'executioner' || art === 'colossus') {
    // Elite heavy chassis
    svg.appendChild(svgEl('polygon', { points: '34,20 86,20 98,48 84,92 36,92 22,48', fill: '#1b2434', stroke: accent, 'stroke-width': 3 }));
    svg.appendChild(svgEl('polygon', { points: '42,38 78,38 72,50 48,50', fill: '#f43f5e' }));
    svg.appendChild(svgEl('path', { d: 'M16 40 L30 66 M104 40 L90 66', stroke: '#f6c76b', 'stroke-width': 4, 'stroke-linecap': 'round' }));
    svg.appendChild(svgEl('rect', { x: 46, y: 60, width: 28, height: 18, rx: 4, fill: '#0b0f17', stroke: secondary, 'stroke-width': 2 }));
  } else if (art === 'hound' || art === 'stalker' || art === 'beetle') {
    // Predatory fast silhouette
    svg.appendChild(svgEl('polygon', { points: '22,64 46,30 88,36 102,60 76,84 34,84', fill: '#1a2538', stroke: accent, 'stroke-width': 2.6 }));
    svg.appendChild(svgEl('circle', { cx: 48, cy: 52, r: 6, fill: '#f43f5e' }));
    svg.appendChild(svgEl('circle', { cx: 68, cy: 52, r: 6, fill: '#f43f5e' }));
    svg.appendChild(svgEl('path', { d: 'M32 84 L22 98 M54 84 L50 98 M78 84 L92 98', stroke: secondary, 'stroke-width': 3.5, 'stroke-linecap': 'round' }));
  } else {
    // Orbital drones / turrets / sentinels / weavers
    svg.appendChild(svgEl('circle', { cx: 60, cy: 54, r: 28, fill: '#162235', stroke: accent, 'stroke-width': 2.8 }));
    svg.appendChild(svgEl('circle', { cx: 60, cy: 54, r: 13, fill: '#0b0f17', stroke: '#f43f5e', 'stroke-width': 2.5 }));
    svg.appendChild(svgEl('circle', { cx: 60, cy: 54, r: 5, fill: '#f43f5e' }));
    svg.appendChild(svgEl('path', { d: 'M20 54 L32 54 M88 54 L100 54 M60 16 L60 26', stroke: secondary, 'stroke-width': 3, 'stroke-linecap': 'round' }));
  }

  return svg;
}

function buildCardArtSvg(spec) {
  const svg = svgEl('svg', { viewBox: '0 0 48 48', 'aria-hidden': 'true' });
  const color =
    spec.type === 'attack' ? '#f43f5e' : spec.type === 'power' ? '#f6c76b' : '#38bdf8';
  const hi = spec.upgraded ? '#f6c76b' : '#7dd3fc';

  if (spec.effects?.poison || spec.effects?.poisonPerTurn || spec.effects?.poisonMult) {
    svg.appendChild(svgEl('path', { d: 'M24 8 C32 18 36 25 36 31 A12 12 0 1 1 12 31 C12 25 16 18 24 8 Z', fill: '#34d399', 'fill-opacity': 0.25, stroke: '#34d399', 'stroke-width': 2.5 }));
    svg.appendChild(svgEl('circle', { cx: 20, cy: 30, r: 3, fill: '#34d399' }));
    svg.appendChild(svgEl('circle', { cx: 28, cy: 33, r: 2, fill: '#2dd4bf' }));
  } else if (spec.effects?.charge || spec.effects?.chargePerTurn || spec.effects?.thermalVent || spec.effects?.chargeDamagePer) {
    svg.appendChild(svgEl('polygon', { points: '27,6 12,26 23,26 20,42 36,21 25,21', fill: '#38bdf8', 'fill-opacity': 0.28, stroke: '#7dd3fc', 'stroke-width': 2.2 }));
  } else if (spec.type === 'attack') {
    svg.appendChild(svgEl('path', { d: 'M10 38 L36 10 L39 13 L15 39 Z', fill: color, 'fill-opacity': 0.35, stroke: color, 'stroke-width': 2.2 }));
    svg.appendChild(svgEl('path', { d: 'M12 28 L22 38', stroke: hi, 'stroke-width': 3, 'stroke-linecap': 'round' }));
    if ((spec.effects?.hits || 1) > 1 || spec.target === 'all_enemies') {
      svg.appendChild(svgEl('path', { d: 'M9 18 L39 30', stroke: '#f6c76b', 'stroke-width': 2, 'stroke-dasharray': '4 3' }));
    }
  } else if (spec.type === 'power') {
    svg.appendChild(svgEl('polygon', { points: '24,6 38,16 34,36 14,36 10,16', fill: '#e2a84b', 'fill-opacity': 0.22, stroke: '#f6c76b', 'stroke-width': 2.3 }));
    svg.appendChild(svgEl('circle', { cx: 24, cy: 23, r: 6, fill: '#38bdf8' }));
  } else {
    // Shield / Utility Skill
    svg.appendChild(svgEl('path', { d: 'M24 7 L38 13 L35 29 L24 41 L13 29 L10 13 Z', fill: '#38bdf8', 'fill-opacity': 0.22, stroke: hi, 'stroke-width': 2.3 }));
    svg.appendChild(svgEl('path', { d: 'M24 14 L24 33 M17 22 L31 22', stroke: '#2dd4bf', 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
  }
  return svg;
}


function formatTypeLabel(type) {
  if (type === 'attack') return '攻击';
  if (type === 'power') return '能力';
  return '技能';
}

function formatRarityLabel(rarity) {
  if (rarity === 'rare') return '稀有';
  if (rarity === 'uncommon') return '精良';
  if (rarity === 'special') return '衍生';
  if (rarity === 'starter') return '基础';
  return '普通';
}

function buildCardButton(game, cardInstance, {
  staticCard = false,
  keyIndex = null,
  playable = true,
  mulliganMode = false,
  hinted = false,
  onClick = null,
  onContextMenu = null,
  onHoverChange = null,
} = {}) {
  const eff = game.computeEffectiveCard(cardInstance);
  const spec = eff.spec;

  const btn = el('button', 'sc-card');
  btn.type = 'button';
  btn.dataset.type = spec.type;
  btn.dataset.upgraded = String(spec.upgraded);
  if (staticCard) btn.classList.add('sc-card--static');
  if (mulliganMode) {
    btn.classList.add('is-mulligan-pick');
  } else if (!staticCard) {
    btn.classList.add(playable ? 'is-playable' : 'is-unplayable');
  }
  if (hinted) btn.classList.add('is-hinted');

  // Accessible name
  btn.setAttribute(
    'aria-label',
    `${spec.name}，${spec.cost}能量，${formatTypeLabel(spec.type)}，${eff.description}`
  );

  // Top row: Cost + Type + Shortcut key
  const top = el('div', 'sc-card-top');
  const costGem = el('span', 'sc-card-cost sc-mono', spec.cost);
  if (spec.cost === 0) costGem.classList.add('is-cost-free');
  else if (!staticCard && !playable && !mulliganMode) costGem.classList.add('is-cost-high');
  top.appendChild(costGem);

  const typeBadge = el('span', 'sc-card-type', formatTypeLabel(spec.type));
  top.appendChild(typeBadge);

  if (keyIndex !== null && keyIndex < 9) {
    const k = el('kbd', 'sc-card-kbd', String(keyIndex + 1));
    top.appendChild(k);
  }
  btn.appendChild(top);

  // Geometric emblem art
  const artBox = el('div', 'sc-card-art');
  artBox.appendChild(buildCardArtSvg(spec));
  btn.appendChild(artBox);

  // Name & dynamic description
  const body = el('div');
  body.appendChild(el('div', 'sc-card-name', spec.name));
  const descP = el('p', 'sc-card-desc');
  for (const part of eff.parts) {
    if (part.tone === 'boosted') {
      descP.appendChild(el('span', 'sc-val-boosted', part.text));
    } else if (part.tone === 'weakened') {
      descP.appendChild(el('span', 'sc-val-weakened', part.text));
    } else if (part.tone === 'muted') {
      descP.appendChild(el('span', 'sc-val-muted', part.text));
    } else {
      descP.appendChild(document.createTextNode(part.text));
    }
  }
  body.appendChild(descP);
  btn.appendChild(body);

  // Footer
  const foot = el('div', 'sc-card-foot');
  const rarityEl = el('span', 'sc-card-rarity', formatRarityLabel(spec.rarity));
  rarityEl.dataset.rarity = spec.rarity;
  foot.appendChild(rarityEl);
  foot.appendChild(
    el(
      'span',
      '',
      mulliganMode ? '点击免费换牌' : spec.target === 'all_enemies' ? '全体' : spec.target === 'enemy' ? '单体' : '自身'
    )
  );
  btn.appendChild(foot);

  if (onClick) {
    btn.addEventListener('click', () => onClick(cardInstance));
  }
  if (onContextMenu) {
    btn.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      onContextMenu(cardInstance);
    });
  }
  if (onHoverChange) {
    btn.addEventListener('mouseenter', () => onHoverChange(cardInstance));
    btn.addEventListener('focus', () => onHoverChange(cardInstance));
    btn.addEventListener('mouseleave', () => onHoverChange(null));
    btn.addEventListener('blur', () => onHoverChange(null));
  }

  return btn;
}

// ==================== MAIN APPLICATION BOOT ====================

function boot() {
  const root = document.getElementById('sc-app');
  if (!root) return;

  const game = new SpireCoreGame();
  const audio = new SpireAudio();
  let career = loadCareer();
  let runRecorded = false;
  let mulliganMode = false;
  let activeHint = null;
  let hoveredCard = null;
  let campfirePickMode = null; // null | 'upgrade' | 'remove'
  let shopPickMode = null; // null | 'remove' | 'upgrade'
  let eventPickChoiceId = null; // null | 'free_remove' | 'duplicate_best' | 'shrine_upgrade'
  let currentPileTab = 'deck';

  const dom = {
    dailyTag: document.getElementById('sc-daily-tag'),
    pilotName: document.getElementById('sc-pilot-name'),
    floorVal: document.getElementById('sc-floor-val'),
    hpPill: document.getElementById('sc-hp-pill'),
    hpVal: document.getElementById('sc-hp-val'),
    goldVal: document.getElementById('sc-gold-val'),
    deckBtn: document.getElementById('sc-deck-btn'),
    deckCount: document.getElementById('sc-deck-count'),
    modeStandard: document.getElementById('sc-mode-standard'),
    modeDaily: document.getElementById('sc-mode-daily'),
    pilotBtn: document.getElementById('sc-pilot-btn'),
    rulesBtn: document.getElementById('sc-rules-btn'),
    muteBtn: document.getElementById('sc-mute-btn'),
    relicList: document.getElementById('sc-relic-list'),
    banner: document.getElementById('sc-banner'),
    bannerBadge: document.getElementById('sc-banner-badge'),
    bannerText: document.getElementById('sc-banner-text'),
    // Views
    viewMap: document.getElementById('sc-view-map'),
    viewCombat: document.getElementById('sc-view-combat'),
    viewReward: document.getElementById('sc-view-reward'),
    viewCampfire: document.getElementById('sc-view-campfire'),
    viewShop: document.getElementById('sc-view-shop'),
    viewEvent: document.getElementById('sc-view-event'),
    // Map
    mapEn: document.getElementById('sc-map-en'),
    mapTitle: document.getElementById('sc-map-title'),
    actStepper: document.getElementById('sc-act-stepper'),
    mapEdges: document.getElementById('sc-map-edges'),
    mapNodes: document.getElementById('sc-map-nodes'),
    // Combat
    arena: document.getElementById('sc-arena'),
    vfxLayer: document.getElementById('sc-vfx-layer'),
    playerBox: document.getElementById('sc-player-box'),
    playerTitle: document.getElementById('sc-player-title'),
    turnBadge: document.getElementById('sc-turn-badge'),
    playerArt: document.getElementById('sc-player-art'),
    playerHpText: document.getElementById('sc-player-hp-text'),
    playerBlockBadge: document.getElementById('sc-player-block-badge'),
    playerHpFill: document.getElementById('sc-player-hp-fill'),
    playerHpShadow: document.getElementById('sc-player-hp-shadow'),
    threatBadge: document.getElementById('sc-threat-badge'),
    playerStatuses: document.getElementById('sc-player-statuses'),
    enemiesGrid: document.getElementById('sc-enemies-grid'),
    energyOrb: document.getElementById('sc-energy-orb'),
    drawBtn: document.getElementById('sc-draw-btn'),
    drawCount: document.getElementById('sc-draw-count'),
    discardBtn: document.getElementById('sc-discard-btn'),
    discardCount: document.getElementById('sc-discard-count'),
    exhaustBtn: document.getElementById('sc-exhaust-btn'),
    exhaustCount: document.getElementById('sc-exhaust-count'),
    mulliganBtn: document.getElementById('sc-mulligan-btn'),
    mulliganLabel: document.getElementById('sc-mulligan-label'),
    hintBtn: document.getElementById('sc-hint-btn'),
    targetBtn: document.getElementById('sc-target-btn'),
    endTurnBtn: document.getElementById('sc-end-turn-btn'),
    handWrap: document.getElementById('sc-hand-wrap'),
    hand: document.getElementById('sc-hand'),
    // Dialogs
    pilotDialog: document.getElementById('sc-pilot-dialog'),
    pilotGrid: document.getElementById('sc-pilot-grid'),
    rulesDialog: document.getElementById('sc-rules-dialog'),
    rulesRecords: document.getElementById('sc-rules-records'),
    pileDialog: document.getElementById('sc-pile-dialog'),
    pileTitle: document.getElementById('sc-pile-title'),
    pileTabs: document.getElementById('sc-pile-tabs'),
    pileGrid: document.getElementById('sc-pile-grid'),
    summaryDialog: document.getElementById('sc-summary-dialog'),
    summaryEyebrow: document.getElementById('sc-summary-eyebrow'),
    summaryTitle: document.getElementById('sc-summary-title'),
    summaryNote: document.getElementById('sc-summary-note'),
    summaryStats: document.getElementById('sc-summary-stats'),
    summaryRetryBtn: document.getElementById('sc-summary-retry-btn'),
    summaryDailyBtn: document.getElementById('sc-summary-daily-btn'),
    summaryPilotBtn: document.getElementById('sc-summary-pilot-btn'),
  };

  [dom.pilotDialog, dom.rulesDialog, dom.pileDialog, dom.summaryDialog].forEach(setupLightDismissFallback);

  // ==================== VFX POPUPS & SHAKE ====================

  function spawnPopup(text, variant = 'dmg', xPercent = 65, yPercent = 42) {
    if (!dom.vfxLayer) return;
    const pop = el('div', `sc-float-num sc-float-num--${variant}`, text);
    pop.style.left = `${xPercent}%`;
    pop.style.top = `${yPercent}%`;
    dom.vfxLayer.appendChild(pop);
    window.setTimeout(() => pop.remove(), 920);
  }

  function triggerShake(node) {
    if (!node) return;
    node.classList.remove('sc-shake');
    void node.offsetWidth;
    node.classList.add('sc-shake');
  }

  function playCombatEventsVfx(events) {
    if (!Array.isArray(events) || events.length === 0) return;
    let enemyDamaged = false;
    let playerDamaged = false;
    let offset = 0;

    for (const ev of events) {
      if (ev.kind === 'enemy_damage') {
        enemyDamaged = true;
        const txt = ev.amount > 0 ? `-${ev.amount}` : '格挡!';
        spawnPopup(txt, ev.source === 'poison' ? 'poison' : 'dmg', 68 + (offset % 3) * 8, 34 + offset * 5);
        offset += 1;
        if (ev.source === 'poison') audio.playPoison();
        else if (ev.source === 'zap') audio.playZap();
        else if (ev.amount >= 14) audio.playHeavyHit();
        else audio.playAttack();
      } else if (ev.kind === 'player_block') {
        spawnPopup(`+${ev.amount} 🛡`, 'block', 24, 34 + offset * 4);
        offset += 1;
        audio.playShield();
      } else if (ev.kind === 'player_damage') {
        if (ev.amount > 0) {
          playerDamaged = true;
          spawnPopup(`-${ev.amount} HP`, 'dmg', 24, 42 + offset * 4);
          audio.playEnemyHit();
        } else {
          spawnPopup('完全格挡!', 'block', 24, 38);
          audio.playShield();
        }
        offset += 1;
      } else if (ev.kind === 'enemy_poison') {
        spawnPopup(`☣ +${ev.amount}`, 'poison', 72, 28 + offset * 4);
        audio.playPoison();
        offset += 1;
      } else if (ev.kind === 'player_buff' || ev.kind === 'relic_trigger' || ev.kind === 'echo') {
        spawnPopup(ev.label || '回响双发!', 'buff', 26, 26 + offset * 4);
        audio.playPower();
        offset += 1;
      } else if (ev.kind === 'player_heal') {
        spawnPopup(`+${ev.amount} ♥`, 'heal', 24, 30);
        audio.playRelic();
      }
    }

    if (playerDamaged) triggerShake(dom.playerBox);
    if (enemyDamaged) {
      dom.enemiesGrid.querySelectorAll('.sc-enemy-card.is-targeted').forEach(triggerShake);
    }
  }

  // ==================== START NEW RUN / MODE ====================

  function startNewRun(pilotId = game.pilotId, mode = game.mode) {
    runRecorded = false;
    mulliganMode = false;
    activeHint = null;
    hoveredCard = null;
    campfirePickMode = null;
    shopPickMode = null;
    eventPickChoiceId = null;

    game.startRun(pilotId, { mode });
    syncUrlMode(mode);
    audio.playSelect();
    renderAll();
  }

  function syncUrlMode(mode) {
    try {
      const url = new URL(window.location.href);
      if (mode === 'daily') url.searchParams.set('mode', 'daily');
      else url.searchParams.delete('mode');
      window.history.replaceState({}, '', url);
    } catch {
      // Ignore in sandboxed/file URLs
    }
  }

  function maybeFinalizeRun() {
    if (runRecorded) return;
    if (game.phase !== 'victory' && game.phase !== 'defeat') return;
    runRecorded = true;
    const victory = game.phase === 'victory';
    career = recordRunResult(career, {
      floor: game.floor,
      act: game.act,
      victory,
      maxSingleHit: game.stats.maxSingleHit,
      dailyKey: game.mode === 'daily' ? game.dailyKey : null,
    });
    saveCareer(career);
    if (victory) {
      audio.playVictory();
      celebrate('win');
    } else audio.playDefeat();
    openSummaryDialog(victory);
  }

  // ==================== RENDERERS ====================

  function renderTopBar() {
    const snap = game.getSnapshot();
    dom.dailyTag.hidden = snap.mode !== 'daily';
    if (snap.mode === 'daily') {
      dom.dailyTag.textContent = `✦ 每日星塔 ${snap.dailyKey}`;
    }

    dom.modeStandard.classList.toggle('is-active', snap.mode === 'standard');
    dom.modeStandard.setAttribute('aria-pressed', String(snap.mode === 'standard'));
    dom.modeDaily.classList.toggle('is-active', snap.mode === 'daily');
    dom.modeDaily.setAttribute('aria-pressed', String(snap.mode === 'daily'));

    dom.pilotName.textContent = snap.pilot.name;
    dom.floorVal.textContent = `幕${snap.act} · ${snap.floor}/${snap.totalFloors}层`;
    dom.hpVal.textContent = `${snap.player.hp}/${snap.player.maxHp}`;
    dom.hpPill.classList.toggle('is-low', snap.player.hp <= snap.player.maxHp * 0.3);
    dom.goldVal.textContent = `${snap.player.gold} 金`;
    dom.deckCount.textContent = String(snap.deck.length);

    // Relics
    dom.relicList.replaceChildren();
    for (const r of snap.relics) {
      const chip = el('span', 'sc-relic-chip');
      chip.dataset.tier = r.tier;
      chip.title = `${r.name}：${r.desc}`;
      chip.appendChild(el('span', '', r.glyph));
      chip.appendChild(el('span', '', r.name));
      dom.relicList.appendChild(chip);
    }

    // Banner
    dom.banner.dataset.tone = snap.banner.tone || 'idle';
    const badgeMap = {
      idle: '星塔星图',
      active: '战术指令',
      brass: '核心强化',
      teal: '战术响应',
      danger: '高危预警',
    };
    dom.bannerBadge.textContent = badgeMap[snap.banner.tone] || '星塔遥测';
    dom.bannerText.textContent = snap.banner.text;
  }

  function renderMapView() {
    const snap = game.getSnapshot();
    const map = snap.map;
    if (!map) return;

    dom.mapEn.textContent = map.meta.en;
    dom.mapTitle.textContent = map.meta.name;

    // Act stepper
    dom.actStepper.replaceChildren();
    for (let a = 1; a <= TOTAL_ACTS; a += 1) {
      const step = el('span', 'sc-act-step', `幕 ${a}`);
      if (a < snap.act) step.classList.add('is-done');
      else if (a === snap.act) step.classList.add('is-active');
      dom.actStepper.appendChild(step);
    }

    // Node coordinates (bottom-to-top climbing!)
    const rowY = { 0: 86, 1: 62, 2: 38, 3: 14 }; // percentage top
    const availableSet = new Set(snap.availableNodes);
    const nodeById = new Map(map.nodes.map((n) => [n.id, n]));

    // Render SVG connecting edges
    dom.mapEdges.replaceChildren();
    for (const node of map.nodes) {
      for (const nextId of node.next) {
        const dst = nodeById.get(nextId);
        if (!dst) continue;
        const x1 = node.laneX * 1000;
        const y1 = rowY[node.row] * 5;
        const x2 = dst.laneX * 1000;
        const y2 = rowY[dst.row] * 5;
        const midY = (y1 + y2) / 2;
        const path = svgEl('path', {
          d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
          class: 'sc-map-edge',
        });
        if (availableSet.has(node.id)) path.classList.add('is-option');
        if (node.id === map.currentNodeId && availableSet.has(dst.id)) {
          path.classList.add('is-available');
        } else if (node.visited && dst.visited) {
          path.classList.add('is-visited');
        }
        dom.mapEdges.appendChild(path);
      }
    }

    // Render clickable node buttons
    dom.mapNodes.replaceChildren();
    for (const node of map.nodes) {
      const meta = ROOM_META[node.type];
      const isAvail = availableSet.has(node.id);
      const btn = el('button', 'sc-map-node');
      btn.type = 'button';
      btn.dataset.type = node.type;
      btn.style.setProperty('--lane', `${node.laneX * 100}%`);
      btn.style.setProperty('--floor', `${rowY[node.row]}%`);
      if (isAvail) btn.classList.add('is-available');
      if (node.visited) btn.classList.add('is-visited');
      if (node.id === map.currentNodeId) btn.classList.add('is-current');
      btn.disabled = !isAvail;
      btn.title = `${meta.name}（第 ${node.floor} 层）：${meta.desc}`;
      btn.setAttribute('aria-label', `第 ${node.floor} 层 ${meta.name}${isAvail ? '，点击进入' : node.visited ? '，已探索' : '，未解锁'}`);

      btn.appendChild(el('span', 'sc-map-node-icon', node.visited ? '✓' : meta.icon));
      btn.appendChild(el('span', 'sc-map-node-label', node.type === 'boss' ? ACT_META[snap.act].bossName : meta.name));
      // Show the consequence of each choice before entering the room.
      const destinations = node.next.map(id => ROOM_META[nodeById.get(id).type].name);
      if (isAvail && destinations.length) {
        const route = '→ ' + destinations.map(name => name.replace(/^(星塔|星轨|幕末)/, '')).join(' / ');
        btn.appendChild(el('span', 'sc-route', route));
        btn.setAttribute('aria-label', btn.getAttribute('aria-label') + '，下层通往' + destinations.join('或'));
      } else btn.appendChild(el('span', 'sc-map-node-floor sc-mono', `第 ${node.floor} 层`));

      if (isAvail) {
        btn.addEventListener('click', () => {
          const res = game.enterNode(node.id);
          if (res.ok) {
            mulliganMode = false;
            activeHint = null;
            hoveredCard = null;
            campfirePickMode = null;
            shopPickMode = null;
            eventPickChoiceId = null;
            if (res.roomType === 'boss') audio.playBossRoar();
            else audio.playSelect();
            renderAll();
          }
        });
      }
      dom.mapNodes.appendChild(btn);
    }
  }

  function renderCombatView() {
    const snap = game.getSnapshot();
    const c = snap.combat;
    const threat = snap.threat;
    if (!c) return;

    // Player Panel
    dom.playerTitle.textContent = `${snap.pilot.name}`;
    dom.turnBadge.textContent = `回合 ${c.turn}`;
    dom.playerArt.replaceChildren(buildPilotSvg(snap.pilot.id));

    dom.playerHpText.textContent = `HP ${snap.player.hp} / ${snap.player.maxHp}`;
    dom.playerBlockBadge.textContent = c.barricade ? `🛡 ${c.block} (保留)` : `🛡 ${c.block}`;
    dom.playerBlockBadge.classList.toggle('is-barricade', c.barricade);

    // Live HP Bar + Crimson Incoming-Damage Shadow
    const maxHp = Math.max(1, snap.player.maxHp);
    const remainPct = (threat.remainingHp / maxHp) * 100;
    const lossPct = (Math.min(snap.player.hp, threat.netHpLoss) / maxHp) * 100;
    dom.playerHpFill.style.width = `${remainPct}%`;
    dom.playerHpShadow.style.left = `${remainPct}%`;
    dom.playerHpShadow.style.width = `${lossPct}%`;

    if (threat.rawIncoming === 0) {
      dom.threatBadge.dataset.state = 'idle';
      dom.threatBadge.textContent = '本回合无敌方攻击来袭';
    } else if (threat.isLethal) {
      dom.threatBadge.dataset.state = 'lethal';
      dom.threatBadge.textContent = `⚠ 致死预警！来伤 ${threat.rawIncoming} / 护盾 ${threat.projectedBlock} → 实扣 ${threat.netHpLoss} HP`;
    } else if (threat.isFullyBlocked) {
      dom.threatBadge.dataset.state = 'safe';
      dom.threatBadge.textContent = `✓ 完整防住！来伤 ${threat.rawIncoming} ≤ 护盾 ${threat.projectedBlock}${threat.autoEndBlock > 0 ? `（含回合末+${threat.autoEndBlock}）` : ''}`;
    } else {
      dom.threatBadge.dataset.state = 'damage';
      dom.threatBadge.textContent = `来伤 ${threat.rawIncoming} / 护盾 ${threat.projectedBlock} → 预计实扣 -${threat.netHpLoss} HP`;
    }

    // Player Statuses
    dom.playerStatuses.replaceChildren();
    const pStatuses = [];
    if (c.strength) pStatuses.push({ text: `▲ 力量 +${c.strength}`, cls: 'buff' });
    if (c.dexterity) pStatuses.push({ text: `◆ 敏捷 +${c.dexterity}`, cls: 'buff' });
    if (c.charge) pStatuses.push({ text: `⚡ 过载 ${c.charge}（回合末电击）`, cls: 'charge' });
    if (c.metallicize) pStatuses.push({ text: `🛡 镀层 +${c.metallicize}/回合`, cls: 'buff' });
    if (c.barricade) pStatuses.push({ text: `⬡ 绝对壁垒`, cls: 'buff' });
    if (c.poisonPerTurn) pStatuses.push({ text: `☣ 蚀毒 +${c.poisonPerTurn}/回合`, cls: 'poison' });
    if (c.shivBonus) pStatuses.push({ text: `✦ 短刃 +${c.shivBonus}伤`, cls: 'buff' });
    if (c.chargePerTurn) pStatuses.push({ text: `⚡ 通量 +${c.chargePerTurn}/回合`, cls: 'charge' });
    if (c.echoRemaining > 0) pStatuses.push({ text: `◈ 回响就绪 ×${c.echoRemaining}`, cls: 'charge' });
    if (c.nextTurnEnergy > 0) pStatuses.push({ text: `下回合 +${c.nextTurnEnergy}⚡`, cls: 'charge' });
    if (c.vulnerable > 0) pStatuses.push({ text: `⚠ 易伤 ${c.vulnerable}（+50%受伤）`, cls: 'debuff' });
    if (c.weak > 0) pStatuses.push({ text: `↓ 虚弱 ${c.weak}（-25%伤害）`, cls: 'debuff' });
    for (const st of pStatuses) {
      dom.playerStatuses.appendChild(el('span', `sc-status-chip sc-status-chip--${st.cls}`, st.text));
    }

    // Enemies Grid
    dom.enemiesGrid.replaceChildren();
    const livingEnemies = c.enemies.filter((e) => e.alive);
    for (const enemy of c.enemies) {
      const card = el('button', 'sc-enemy-card');
      card.type = 'button';
      const isTargeted = enemy.alive && enemy.uid === c.selectedTargetUid;
      if (isTargeted) card.classList.add('is-targeted');
      if (!enemy.alive) {
        card.classList.add('is-dead');
        card.disabled = true;
      }

      // Check hovered card lethal kill preview!
      let isLethalPreview = false;
      if (enemy.alive && hoveredCard) {
        const hEff = game.computeEffectiveCard(hoveredCard, enemy);
        if (
          hEff.totalDamage >= enemy.hp + enemy.block &&
          hEff.totalDamage > 0 &&
          (hEff.spec.target === 'all_enemies' || (hEff.spec.target === 'enemy' && isTargeted))
        ) {
          isLethalPreview = true;
          card.classList.add('is-lethal-preview');
        }
      }

      // Header
      const head = el('div', 'sc-actor-head');
      head.appendChild(el('span', 'sc-actor-name', enemy.name));
      const tags = el('div', 'sc-bar-group');
      if (enemy.role === 'boss') tags.appendChild(el('span', 'sc-actor-role sc-actor-role--boss', '领主'));
      else if (enemy.role === 'elite') tags.appendChild(el('span', 'sc-actor-role sc-actor-role--elite', '精英'));
      if (isTargeted && livingEnemies.length > 1) tags.appendChild(el('span', 'sc-target-tag', '◎ 锁定'));
      const killTag = el('span', 'sc-kill-tag', '⚔ 可斩杀');
      killTag.hidden = !isLethalPreview;
      tags.appendChild(killTag);
      head.appendChild(tags);
      card.appendChild(head);

      // Intent pill (exact real-time calculated attack damage!)
      const intentPill = el('div', 'sc-intent-pill');
      if (!enemy.alive) {
        intentPill.appendChild(el('span', '', '✕ 已击毁'));
      } else {
        const dmg = threat.perEnemy.find(entry => entry.uid === enemy.uid);
        const intent = enemy.intent;
        const segments = [];
        if (dmg.total > 0) {
          intentPill.dataset.kind = 'attack';
          segments.push(dmg.hits > 1 ? `⚔ ${dmg.perHit}×${dmg.hits} = ${dmg.total}` : `⚔ ${dmg.total}`);
        } else {
          intentPill.dataset.kind = 'buff';
        }
        if (intent.block) segments.push(`🛡 +${intent.block}`);
        if (intent.strength) segments.push(`▲ 力量+${intent.strength}`);
        if (intent.vulnerable) segments.push(`⚠ 易伤${intent.vulnerable}`);
        if (intent.weak) segments.push(`↓ 虚弱${intent.weak}`);
        if (dmg.defeatedBy) {
          intentPill.appendChild(el('span', 'sc-mono', dmg.defeatedBy + '击毁 · 无法行动'));
        } else {
          intentPill.appendChild(el('span', 'sc-mono', segments.join(' · ')));
          intentPill.appendChild(el('span', 'sc-intent-name', intent.label));
        }
      }
      card.appendChild(intentPill);

      // Stylized Enemy SVG
      const art = el('div', 'sc-actor-art');
      art.appendChild(buildEnemySvg(enemy.art, enemy.role));
      card.appendChild(art);

      // HP Bar
      const hpWrap = el('div', 'sc-hp-wrap');
      const hpRow = el('div', 'sc-hp-row');
      hpRow.appendChild(el('strong', 'sc-mono', `HP ${enemy.hp} / ${enemy.maxHp}`));
      if (enemy.block > 0) {
        hpRow.appendChild(el('span', 'sc-block-badge sc-mono', `🛡 ${enemy.block}`));
      }
      hpWrap.appendChild(hpRow);

      const track = el('div', 'sc-hp-track');
      const fill = el('div', 'sc-hp-fill sc-hp-fill--enemy');
      fill.style.width = `${(enemy.hp / Math.max(1, enemy.maxHp)) * 100}%`;
      track.appendChild(fill);
      hpWrap.appendChild(track);
      card.appendChild(hpWrap);

      // Enemy statuses
      const eStatus = el('div', 'sc-status-row');
      if (enemy.strength) eStatus.appendChild(el('span', 'sc-status-chip sc-status-chip--buff', `▲ 力量 +${enemy.strength}`));
      if (enemy.vulnerable) eStatus.appendChild(el('span', 'sc-status-chip sc-status-chip--debuff', `⚠ 易伤 ${enemy.vulnerable}`));
      if (enemy.weak) eStatus.appendChild(el('span', 'sc-status-chip sc-status-chip--debuff', `↓ 虚弱 ${enemy.weak}`));
      if (enemy.poison) eStatus.appendChild(el('span', 'sc-status-chip sc-status-chip--poison', `☣ 剧毒 ${enemy.poison}`));
      card.appendChild(eStatus);

      if (enemy.alive) {
        card.addEventListener('click', () => {
          game.selectTarget(enemy.uid);
          audio.playSelect();
          renderCombatView();
        });
      }
      dom.enemiesGrid.appendChild(card);
    }

    // Combat Bar
    dom.energyOrb.textContent = `⚡ ${c.energy} / ${c.maxEnergy}`;
    dom.energyOrb.classList.toggle('is-empty', c.energy <= 0);
    dom.drawCount.textContent = String(c.drawPile.length);
    dom.discardCount.textContent = String(c.discardPile.length);
    dom.exhaustCount.textContent = String(c.exhaustPile.length);
    dom.exhaustBtn.hidden = c.exhaustPile.length === 0;

    dom.mulliganBtn.disabled = c.mulligansLeft <= 0 || c.hand.length === 0;
    dom.mulliganBtn.classList.toggle('is-active', mulliganMode);
    dom.mulliganLabel.textContent = mulliganMode
      ? '取消调牌'
      : `↻ 战术调牌 (${c.mulligansLeft})`;

    dom.targetBtn.hidden = livingEnemies.length < 2;
    dom.endTurnBtn.classList.toggle('is-hinted', activeHint?.kind === 'end_turn');

    // Hand
    dom.handWrap.classList.toggle('is-mulligan-mode', mulliganMode);
    dom.hand.replaceChildren();
    const total = c.hand.length;
    c.hand.forEach((cardInstance, idx) => {
      const playable = game.canPlayCard(cardInstance.uid);
      const isHinted =
        (activeHint?.kind === 'play' || activeHint?.kind === 'mulligan') &&
        activeHint.cardUid === cardInstance.uid;

      const cardBtn = buildCardButton(game, cardInstance, {
        keyIndex: idx,
        playable,
        mulliganMode,
        hinted: isHinted,
        onClick: (ci) => handleCardActivate(ci),
        onContextMenu: (ci) => handleQuickMulligan(ci),
        onHoverChange: (ci) => {
          hoveredCard = ci;
          updateEnemyKillPreviews();
        },
      });

      // Gentle fan curve
      const spread = Math.min(total - 1, 7);
      const mid = (total - 1) / 2;
      const offset = idx - mid;
      const rot = total > 2 ? offset * (spread > 5 ? 2.1 : 2.8) : 0;
      const liftY = Math.abs(offset) * Math.abs(offset) * 1.6;
      cardBtn.style.setProperty('--fan-rot', `${rot.toFixed(1)}deg`);
      cardBtn.style.setProperty('--fan-y', `${liftY.toFixed(1)}px`);
      dom.hand.appendChild(cardBtn);
    });
  }

  function updateEnemyKillPreviews() {
    const c = game.combat;
    if (!c) return;
    const cards = dom.enemiesGrid.querySelectorAll('.sc-enemy-card');
    c.enemies.forEach((enemy, idx) => {
      const node = cards[idx];
      if (!node || !enemy.alive) return;
      const isTargeted = enemy.uid === c.selectedTargetUid;
      let lethal = false;
      if (hoveredCard) {
        const eff = game.computeEffectiveCard(hoveredCard, enemy);
        if (
          eff.totalDamage >= enemy.hp + enemy.block &&
          eff.totalDamage > 0 &&
          (eff.spec.target === 'all_enemies' || (eff.spec.target === 'enemy' && isTargeted))
        ) {
          lethal = true;
        }
      }
      node.classList.toggle('is-lethal-preview', lethal);
      const killTag = node.querySelector('.sc-kill-tag');
      if (killTag) killTag.hidden = !lethal;
    });
  }

  function handleCardActivate(cardInstance) {
    if (game.phase !== 'combat') return;
    activeHint = null;
    if (mulliganMode) {
      handleQuickMulligan(cardInstance);
      return;
    }
    const res = game.playCard(cardInstance.uid);
    if (!res.ok) {
      dom.banner.dataset.tone = 'danger';
      dom.bannerText.textContent = res.reason;
      return;
    }
    hoveredCard = null;
    playCombatEventsVfx(res.events);
    if (res.combatEnded) {
      maybeFinalizeRun();
    }
    renderAll();
  }

  function handleQuickMulligan(cardInstance) {
    if (game.phase !== 'combat' || !game.combat) return;
    if (game.combat.mulligansLeft <= 0) {
      dom.banner.dataset.tone = 'danger';
      dom.bannerText.textContent = '本回合免费战术调牌已用完。';
      return;
    }
    const res = game.tacticalMulligan(cardInstance.uid);
    if (res.ok) {
      mulliganMode = false;
      activeHint = null;
      hoveredCard = null;
      audio.playMulligan();
      renderAll();
    }
  }

  function handleEndTurn() {
    if (game.phase !== 'combat') return;
    mulliganMode = false;
    activeHint = null;
    hoveredCard = null;
    const res = game.endTurn();
    if (!res.ok) return;
    playCombatEventsVfx(res.events);
    if (res.combatEnded) {
      maybeFinalizeRun();
    } else {
      audio.playCardDraw();
    }
    renderAll();
  }

  // ==================== REWARD / CAMPFIRE / SHOP / EVENT VIEWS ====================

  function renderRewardView() {
    const r = game.reward;
    dom.viewReward.replaceChildren();
    if (!r) return;

    const panel = el('div', 'sc-room-panel');
    const head = el('div', 'sc-room-head');
    const titleBox = el('div');
    titleBox.appendChild(el('span', 'sc-eyebrow', r.roomType === 'boss' ? 'ACT BOSS DEFEATED · 领主击破' : 'COMBAT VICTORY · 战利品整备'));
    titleBox.appendChild(el('h2', '', r.roomType === 'boss' ? `第 ${game.act} 幕领主已击破！` : '战斗胜利 · 挑选战利品'));
    head.appendChild(titleBox);
    panel.appendChild(head);

    const chips = el('div', 'sc-reward-banner');
    chips.appendChild(el('span', 'sc-reward-chip', `◈ 已入账 +${r.gold} 金币`));
    if (r.eliteRelic) {
      chips.appendChild(el('span', 'sc-reward-chip', `${r.eliteRelic.glyph} 精英遗物：${r.eliteRelic.name}（${r.eliteRelic.desc}）`));
    }
    if (r.roomType === 'boss') {
      chips.appendChild(el('span', 'sc-reward-chip', '♥ 进入下一幕将自动修复至满血！'));
    }
    panel.appendChild(chips);

    // Card pick section
    const cardHeading = el('p', 'sc-room-note', r.cardPicked ? `卡牌奖励状态：${r.pickedCardName}` : '选择 1 张新卡牌编入牌组（或跳过以维持精炼卡组）：');
    panel.appendChild(cardHeading);

    if (!r.cardPicked) {
      const grid = el('div', 'sc-card-offer-grid');
      r.cards.forEach((ci, idx) => {
        const cardBtn = buildCardButton(game, ci, {
          staticCard: true,
          onClick: () => {
            const res = game.pickRewardCard(idx);
            if (res.ok) {
              audio.playRelic();
              renderAll();
            }
          },
        });
        grid.appendChild(cardBtn);
      });
      panel.appendChild(grid);
    }

    // Boss Relic 3-pick
    if (r.bossRelics && r.bossRelics.length > 0) {
      panel.appendChild(
        el(
          'p',
          'sc-room-note',
          r.bossRelicPicked
            ? `领主遗物已装备：${r.pickedBossRelicName}`
            : '选择 1 件强力领主遗物（核心能量/抽牌规则进化）：'
        )
      );
      if (!r.bossRelicPicked) {
        const bGrid = el('div', 'sc-choice-grid');
        for (const relic of r.bossRelics) {
          const btn = el('button', 'sc-choice-btn');
          btn.type = 'button';
          btn.dataset.tone = 'brass';
          btn.appendChild(el('span', 'sc-choice-title', `${relic.glyph} ${relic.name}`));
          btn.appendChild(el('span', 'sc-choice-detail', relic.desc));
          btn.addEventListener('click', () => {
            const res = game.pickBossRelic(relic.id);
            if (res.ok) {
              audio.playRelic();
              renderAll();
            }
          });
          bGrid.appendChild(btn);
        }
        panel.appendChild(bGrid);
      }
    }

    const footer = el('div', 'sc-room-footer');
    if (!r.cardPicked) {
      const skipBtn = el('button', 'sc-ghost-btn', '跳过选牌（保持牌组精炼）');
      skipBtn.type = 'button';
      skipBtn.addEventListener('click', () => {
        game.skipRewardCard();
        audio.playSelect();
        renderAll();
      });
      footer.appendChild(skipBtn);
    }
    const nextBtn = el(
      'button',
      'sc-primary-btn',
      r.roomType === 'boss' ? `进入第 ${game.act + 1} 幕 →` : '返回星塔星图 →'
    );
    nextBtn.type = 'button';
    nextBtn.disabled = r.roomType === 'boss' && !r.bossRelicPicked;
    nextBtn.addEventListener('click', () => {
      const res = game.proceedFromReward();
      if (res.ok) {
        audio.playSelect();
        renderAll();
      }
    });
    footer.appendChild(nextBtn);
    panel.appendChild(footer);

    dom.viewReward.appendChild(panel);
  }

  function renderCampfireView() {
    const cf = game.campfire;
    dom.viewCampfire.replaceChildren();
    if (!cf) return;

    const panel = el('div', 'sc-room-panel');
    const head = el('div', 'sc-room-head');
    const titleBox = el('div');
    titleBox.appendChild(el('span', 'sc-eyebrow', 'STAR CAMPFIRE · 营火休整与免费熔解'));
    titleBox.appendChild(el('h2', '', '星塔营火 · 选择 1 项整备方案'));
    head.appendChild(titleBox);
    panel.appendChild(head);

    if (cf.hammerUpgraded) {
      panel.appendChild(el('p', 'sc-room-note', `⚒ 便携锻锤已自动免费升格了「${cf.hammerUpgraded}」！`));
    }

    const grid = el('div', 'sc-choice-grid');

    // 1. Rest
    const restBtn = el('button', 'sc-choice-btn');
    restBtn.type = 'button';
    restBtn.dataset.tone = 'teal';
    restBtn.appendChild(el('span', 'sc-choice-title', `♥ 休整修复 (+${cf.healAmount} HP)`));
    restBtn.appendChild(el('span', 'sc-choice-detail', `恢复 35% 最大生命值（当前 ${game.player.hp}/${game.player.maxHp}）。`));
    restBtn.addEventListener('click', () => {
      const res = game.campfireRest();
      if (res.ok) {
        audio.playRelic();
        campfirePickMode = null;
        renderAll();
      }
    });
    grid.appendChild(restBtn);

    // 2. Forge Upgrade
    const upgradable = game.deck.filter((c) => !c.upgraded);
    const forgeBtn = el('button', 'sc-choice-btn');
    forgeBtn.type = 'button';
    forgeBtn.dataset.tone = 'brass';
    forgeBtn.disabled = upgradable.length === 0;
    forgeBtn.appendChild(el('span', 'sc-choice-title', '⚒ 锻造升格 (+)'));
    forgeBtn.appendChild(el('span', 'sc-choice-detail', `挑选牌组中任意 1 张未升级卡牌强化为金色 + 版本（可升格 ${upgradable.length} 张）。`));
    forgeBtn.addEventListener('click', () => {
      campfirePickMode = campfirePickMode === 'upgrade' ? null : 'upgrade';
      audio.playSelect();
      renderCampfireView();
    });
    grid.appendChild(forgeBtn);

    // 3. FREE Melt-Remove!
    const meltBtn = el('button', 'sc-choice-btn');
    meltBtn.type = 'button';
    meltBtn.dataset.tone = 'teal';
    meltBtn.disabled = !cf.canRemove;
    meltBtn.appendChild(el('span', 'sc-choice-tag', '痛点革新 · 0 金免费删牌'));
    meltBtn.appendChild(el('span', 'sc-choice-title', '✦ 熔解精炼（免费删牌）'));
    meltBtn.appendChild(el('span', 'sc-choice-detail', `永久移除牌组中 1 张冗余卡牌（如基础斩击/壁垒），彻底消除牌组膨胀！`));
    meltBtn.addEventListener('click', () => {
      campfirePickMode = campfirePickMode === 'remove' ? null : 'remove';
      audio.playSelect();
      renderCampfireView();
    });
    grid.appendChild(meltBtn);

    panel.appendChild(grid);

    if (campfirePickMode) {
      const picker = el('div', 'sc-picker-box');
      const pHead = el('div', 'sc-picker-head');
      pHead.appendChild(
        el(
          'strong',
          '',
          campfirePickMode === 'upgrade'
            ? '点击要锻造升格(+)的卡牌：'
            : '点击要永久免费熔解移除的卡牌：'
        )
      );
      const cancelBtn = el('button', 'sc-ghost-btn', '取消');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => {
        campfirePickMode = null;
        renderCampfireView();
      });
      pHead.appendChild(cancelBtn);
      picker.appendChild(pHead);

      const list = el('div', 'sc-picker-grid');
      const cards = campfirePickMode === 'upgrade' ? upgradable : game.deck;
      for (const ci of cards) {
        const previewCard = campfirePickMode === 'upgrade' ? { ...ci, upgraded: true } : ci;
        const cardBtn = buildCardButton(game, previewCard, {
          staticCard: true,
          onClick: () => {
            const res =
              campfirePickMode === 'upgrade'
                ? game.campfireUpgrade(ci.uid)
                : game.campfireRemove(ci.uid);
            if (res.ok) {
              audio.playForge();
              campfirePickMode = null;
              renderAll();
            }
          },
        });
        list.appendChild(cardBtn);
      }
      picker.appendChild(list);
      panel.appendChild(picker);
    }

    dom.viewCampfire.appendChild(panel);
  }

  function renderShopView() {
    const sh = game.shop;
    dom.viewShop.replaceChildren();
    if (!sh) return;

    const panel = el('div', 'sc-room-panel');
    const head = el('div', 'sc-room-head');
    const titleBox = el('div');
    titleBox.appendChild(el('span', 'sc-eyebrow', 'STAR WORKSHOP · 星轨工坊'));
    titleBox.appendChild(el('h2', '', `星轨补给工坊 · 持有 ${game.player.gold} 金`));
    head.appendChild(titleBox);

    const leaveTop = el('button', 'sc-primary-btn', '离开工坊 →');
    leaveTop.type = 'button';
    leaveTop.addEventListener('click', () => {
      shopPickMode = null;
      game.leaveShop();
      audio.playSelect();
      renderAll();
    });
    head.appendChild(leaveTop);
    panel.appendChild(head);

    // 5 Shop Cards
    panel.appendChild(el('p', 'sc-room-note', '战术卡牌货架（点击直接购买入组）：'));
    const cardRow = el('div', 'sc-card-offer-grid');
    sh.cards.forEach((slot, idx) => {
      const wrap = el('div', 'sc-offer-wrap');
      const cardBtn = buildCardButton(game, slot.card, {
        staticCard: true,
        onClick: () => {
          const res = game.shopBuyCard(idx);
          if (res.ok) {
            audio.playCoin();
            renderAll();
          } else {
            dom.banner.dataset.tone = 'danger';
            dom.bannerText.textContent = res.reason;
          }
        },
      });
      if (slot.sold || game.player.gold < slot.price) {
        cardBtn.classList.add('is-unplayable');
      }
      if (slot.sold) cardBtn.disabled = true;
      wrap.appendChild(cardBtn);
      const priceEl = el('span', `sc-price-tag${slot.sold ? ' is-sold' : ''}`, slot.sold ? '已售罄' : `◈ ${slot.price} 金`);
      wrap.appendChild(priceEl);
      cardRow.appendChild(wrap);
    });
    panel.appendChild(cardRow);

    // 2 Shop Relics
    if (sh.relics.length > 0) {
      const rGrid = el('div', 'sc-choice-grid');
      sh.relics.forEach((slot, idx) => {
        const btn = el('button', 'sc-choice-btn');
        btn.type = 'button';
        btn.dataset.tone = 'brass';
        btn.disabled = slot.sold || game.player.gold < slot.price;
        btn.appendChild(el('span', 'sc-choice-title', `${slot.relic.glyph} ${slot.relic.name} · ${slot.sold ? '已售罄' : `${slot.price} 金`}`));
        btn.appendChild(el('span', 'sc-choice-detail', slot.relic.desc));
        btn.addEventListener('click', () => {
          const res = game.shopBuyRelic(idx);
          if (res.ok) {
            audio.playRelic();
            renderAll();
          }
        });
        rGrid.appendChild(btn);
      });
      panel.appendChild(rGrid);
    }

    // 3 Workshop Services (including Flat 50g Card Removal!)
    const services = el('div', 'sc-shop-services');

    const remBtn = el('button', 'sc-choice-btn');
    remBtn.type = 'button';
    remBtn.dataset.tone = 'teal';
    remBtn.disabled = sh.removeUsed || game.player.gold < sh.removePrice || game.deck.length <= MIN_DECK_SIZE;
    remBtn.appendChild(el('span', 'sc-choice-tag', `恒定 ${FLAT_SHOP_REMOVE_PRICE} 金 · 永不涨价`));
    remBtn.appendChild(el('span', 'sc-choice-title', `✦ 平价删牌 · ${sh.removeUsed ? '已使用' : `${sh.removePrice} 金`}`));
    remBtn.appendChild(el('span', 'sc-choice-detail', '永久移除牌组中任意 1 张卡牌。'));
    remBtn.addEventListener('click', () => {
      shopPickMode = shopPickMode === 'remove' ? null : 'remove';
      audio.playSelect();
      renderShopView();
    });
    services.appendChild(remBtn);

    const healBtn = el('button', 'sc-choice-btn');
    healBtn.type = 'button';
    healBtn.dataset.tone = 'teal';
    healBtn.disabled = sh.healUsed || game.player.gold < sh.healPrice || game.player.hp >= game.player.maxHp;
    healBtn.appendChild(el('span', 'sc-choice-title', `♥ 战地急救 (+${sh.healAmount} HP) · ${sh.healUsed ? '已使用' : `${sh.healPrice} 金`}`));
    healBtn.appendChild(el('span', 'sc-choice-detail', `立即修复尖兵装甲生命值（当前 ${game.player.hp}/${game.player.maxHp}）。`));
    healBtn.addEventListener('click', () => {
      const res = game.shopHeal();
      if (res.ok) {
        audio.playRelic();
        renderAll();
      }
    });
    services.appendChild(healBtn);

    const upgradable = game.deck.filter((c) => !c.upgraded);
    const upBtn = el('button', 'sc-choice-btn');
    upBtn.type = 'button';
    upBtn.dataset.tone = 'brass';
    upBtn.disabled = sh.upgradeUsed || game.player.gold < sh.upgradePrice || upgradable.length === 0;
    upBtn.appendChild(el('span', 'sc-choice-title', `⚒ 即时锻造(+) · ${sh.upgradeUsed ? '已使用' : `${sh.upgradePrice} 金`}`));
    upBtn.appendChild(el('span', 'sc-choice-detail', '挑选牌组中 1 张未升级卡牌立刻升格。'));
    upBtn.addEventListener('click', () => {
      shopPickMode = shopPickMode === 'upgrade' ? null : 'upgrade';
      audio.playSelect();
      renderShopView();
    });
    services.appendChild(upBtn);

    panel.appendChild(services);

    if (shopPickMode) {
      const picker = el('div', 'sc-picker-box');
      const pHead = el('div', 'sc-picker-head');
      pHead.appendChild(
        el(
          'strong',
          '',
          shopPickMode === 'remove'
            ? `选择要花费 ${sh.removePrice} 金移除的卡牌：`
            : `选择要花费 ${sh.upgradePrice} 金升格(+)的卡牌：`
        )
      );
      const cancelBtn = el('button', 'sc-ghost-btn', '取消');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => {
        shopPickMode = null;
        renderShopView();
      });
      pHead.appendChild(cancelBtn);
      picker.appendChild(pHead);

      const list = el('div', 'sc-picker-grid');
      const cards = shopPickMode === 'upgrade' ? upgradable : game.deck;
      for (const ci of cards) {
        const preview = shopPickMode === 'upgrade' ? { ...ci, upgraded: true } : ci;
        list.appendChild(
          buildCardButton(game, preview, {
            staticCard: true,
            onClick: () => {
              const res =
                shopPickMode === 'remove'
                  ? game.shopRemoveCard(ci.uid)
                  : game.shopUpgradeCard(ci.uid);
              if (res.ok) {
                audio.playForge();
                shopPickMode = null;
                renderAll();
              }
            },
          })
        );
      }
      picker.appendChild(list);
      panel.appendChild(picker);
    }

    dom.viewShop.appendChild(panel);
  }

  function renderEventView() {
    const evState = game.eventState;
    dom.viewEvent.replaceChildren();
    if (!evState) return;

    const ev = evState.event;
    const panel = el('div', 'sc-room-panel');
    const head = el('div', 'sc-room-head');
    const titleBox = el('div');
    titleBox.appendChild(el('span', 'sc-eyebrow', `STAR EVENT · ${ev.en}`));
    titleBox.appendChild(el('h2', '', ev.title));
    head.appendChild(titleBox);
    panel.appendChild(head);

    panel.appendChild(el('p', 'sc-room-note', ev.text));

    if (!evState.resolved) {
      const grid = el('div', 'sc-choice-grid');
      const needsPicker = new Set(['free_remove', 'duplicate_best', 'shrine_upgrade']);

      for (const choice of ev.choices) {
        const btn = el('button', 'sc-choice-btn');
        btn.type = 'button';
        btn.dataset.tone = choice.tone || 'cyan';
        const cantAfford = Boolean(choice.costGold && game.player.gold < choice.costGold);
        btn.disabled = cantAfford;
        btn.appendChild(el('span', 'sc-choice-title', choice.label));
        btn.appendChild(el('span', 'sc-choice-detail', cantAfford ? `${choice.detail}（金币不足）` : choice.detail));
        btn.addEventListener('click', () => {
          if (needsPicker.has(choice.id) && game.deck.length > 0) {
            const eligible = choice.id === 'shrine_upgrade' ? game.deck.filter((c) => !c.upgraded) : game.deck;
            if (eligible.length > 0 && !(choice.id === 'free_remove' && game.deck.length <= MIN_DECK_SIZE)) {
              eventPickChoiceId = choice.id;
              audio.playSelect();
              renderEventView();
              return;
            }
          }
          const res = game.chooseEventOption(choice.id);
          if (res.ok) {
            audio.playRelic();
            eventPickChoiceId = null;
            renderAll();
          }
        });
        grid.appendChild(btn);
      }
      panel.appendChild(grid);

      if (eventPickChoiceId) {
        const picker = el('div', 'sc-picker-box');
        const pHead = el('div', 'sc-picker-head');
        const promptMap = {
          free_remove: '选择要免费熔解移除的卡牌：',
          duplicate_best: '选择要相位复制 1 份的卡牌：',
          shrine_upgrade: '选择要星辉锻造升格(+)的卡牌：',
        };
        pHead.appendChild(el('strong', '', promptMap[eventPickChoiceId] || '选择一张卡牌：'));
        const cancelBtn = el('button', 'sc-ghost-btn', '取消');
        cancelBtn.type = 'button';
        cancelBtn.addEventListener('click', () => {
          eventPickChoiceId = null;
          renderEventView();
        });
        pHead.appendChild(cancelBtn);
        picker.appendChild(pHead);

        const list = el('div', 'sc-picker-grid');
        const cards =
          eventPickChoiceId === 'shrine_upgrade'
            ? game.deck.filter((c) => !c.upgraded)
            : game.deck;
        for (const ci of cards) {
          const preview = eventPickChoiceId === 'shrine_upgrade' ? { ...ci, upgraded: true } : ci;
          list.appendChild(
            buildCardButton(game, preview, {
              staticCard: true,
              onClick: () => {
                const res = game.chooseEventOption(eventPickChoiceId, ci.uid);
                if (res.ok) {
                  audio.playForge();
                  eventPickChoiceId = null;
                  renderAll();
                }
              },
            })
          );
        }
        picker.appendChild(list);
        panel.appendChild(picker);
      }
    } else {
      const outcomeBox = el('div', 'sc-reward-banner');
      outcomeBox.appendChild(el('span', 'sc-reward-chip', `✦ ${evState.outcomeText}`));
      panel.appendChild(outcomeBox);

      const footer = el('div', 'sc-room-footer');
      const contBtn = el('button', 'sc-primary-btn', '返回星塔星图 →');
      contBtn.type = 'button';
      contBtn.addEventListener('click', () => {
        game.finishEvent();
        audio.playSelect();
        renderAll();
      });
      footer.appendChild(contBtn);
      panel.appendChild(footer);
    }

    dom.viewEvent.appendChild(panel);
  }

  function renderAll() {
    renderTopBar();
    const p = game.phase;
    dom.viewMap.hidden = p !== 'map' && p !== 'victory' && p !== 'defeat';
    dom.viewCombat.hidden = p !== 'combat';
    dom.viewReward.hidden = p !== 'reward';
    dom.viewCampfire.hidden = p !== 'campfire';
    dom.viewShop.hidden = p !== 'shop';
    dom.viewEvent.hidden = p !== 'event';

    if (!dom.viewMap.hidden) renderMapView();
    if (!dom.viewCombat.hidden) renderCombatView();
    if (!dom.viewReward.hidden) renderRewardView();
    if (!dom.viewCampfire.hidden) renderCampfireView();
    if (!dom.viewShop.hidden) renderShopView();
    if (!dom.viewEvent.hidden) renderEventView();
  }

  // ==================== DIALOGS ====================

  function openPilotDialog() {
    dom.pilotGrid.replaceChildren();
    for (const pid of PILOT_ORDER) {
      const pilot = PILOTS[pid];
      const card = el('div', 'sc-pilot-card');
      if (pid === game.pilotId) card.classList.add('is-current');

      const head = el('div', 'sc-actor-head');
      head.appendChild(el('h3', '', pilot.name));
      head.appendChild(el('span', 'sc-eyebrow', pilot.en));
      card.appendChild(head);

      const art = el('div', 'sc-actor-art');
      art.appendChild(buildPilotSvg(pid));
      card.appendChild(art);

      const meta = el('div', 'sc-pilot-meta');
      meta.appendChild(el('span', 'sc-mono', `♥ ${pilot.maxHp} HP`));
      meta.appendChild(el('span', 'sc-mono', `⚡ ${pilot.baseEnergy} 能量`));
      meta.appendChild(el('span', '', pilot.title));
      card.appendChild(meta);

      card.appendChild(el('p', 'sc-pilot-desc', pilot.desc));

      const relicSpec = RELIC_SPECS[pilot.startRelic];
      card.appendChild(
        el(
          'div',
          'sc-pilot-relic',
          `起手遗物 · ${relicSpec.glyph} ${relicSpec.name}：${relicSpec.desc}`
        )
      );

      const deployBtn = el('button', 'sc-primary-btn', `部署 ${pilot.name} 出击`);
      deployBtn.type = 'button';
      deployBtn.addEventListener('click', () => {
        dom.pilotDialog.close();
        startNewRun(pid, game.mode);
      });
      card.appendChild(deployBtn);

      dom.pilotGrid.appendChild(card);
    }
    if (!dom.pilotDialog.open) dom.pilotDialog.showModal();
  }

  function renderCareerStats(container, extraStats = []) {
    container.replaceChildren();
    const rows = [
      ...extraStats,
      { label: '最高抵达层数', val: `${career.bestFloor} / 12` },
      { label: '最高抵达幕数', val: `第 ${career.bestAct} 幕` },
      { label: '通关星塔次数', val: `${career.wins} 次` },
      { label: '单次最高伤害', val: `${career.bestDamage}` },
      { label: '每日通关天数', val: `${career.dailyCleared.length} 天` },
    ];
    for (const row of rows) {
      const box = el('div', 'sc-stat-box');
      box.appendChild(el('span', 'sc-stat-label', row.label));
      box.appendChild(el('strong', 'sc-stat-val sc-mono', row.val));
      container.appendChild(box);
    }
  }

  function openRulesDialog() {
    renderCareerStats(dom.rulesRecords);
    if (!dom.rulesDialog.open) dom.rulesDialog.showModal();
  }

  function openPileDialog(tab = 'deck') {
    currentPileTab = tab;
    renderPileDialogContent();
    if (!dom.pileDialog.open) dom.pileDialog.showModal();
  }

  function renderPileDialogContent() {
    const c = game.combat;
    const tabs = [{ id: 'deck', label: `完整牌组 (${game.deck.length})`, cards: game.deck }];
    if (c) {
      tabs.push({ id: 'draw', label: `抽牌堆 (${c.drawPile.length})`, cards: c.drawPile });
      tabs.push({ id: 'discard', label: `弃牌堆 (${c.discardPile.length})`, cards: c.discardPile });
      tabs.push({ id: 'exhaust', label: `消耗堆 (${c.exhaustPile.length})`, cards: c.exhaustPile });
    }
    if (!tabs.some((t) => t.id === currentPileTab)) currentPileTab = 'deck';

    dom.pileTabs.replaceChildren();
    for (const t of tabs) {
      const btn = el('button', `sc-btn${t.id === currentPileTab ? ' sc-secondary-btn' : ''}`, t.label);
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(t.id === currentPileTab));
      btn.addEventListener('click', () => {
        currentPileTab = t.id;
        renderPileDialogContent();
      });
      dom.pileTabs.appendChild(btn);
    }

    const activeTab = tabs.find((t) => t.id === currentPileTab) || tabs[0];
    dom.pileTitle.textContent =
      activeTab.id === 'draw'
        ? `${activeTab.label}（已按费用/名称排序，非实际抽牌顺序）`
        : activeTab.label;

    const sorted = [...activeTab.cards].sort((a, b) => {
      const sa = resolveCardSpec(a);
      const sb = resolveCardSpec(b);
      if (sa.cost !== sb.cost) return sa.cost - sb.cost;
      return sa.name.localeCompare(sb.name, 'zh-CN');
    });

    dom.pileGrid.replaceChildren();
    if (sorted.length === 0) {
      dom.pileGrid.appendChild(el('p', 'sc-room-note', '当前牌堆为空。'));
      return;
    }
    for (const ci of sorted) {
      dom.pileGrid.appendChild(buildCardButton(game, ci, { staticCard: true }));
    }
  }

  function openSummaryDialog(victory) {
    dom.summaryEyebrow.textContent = victory ? 'SPIRE CONQUERED · 星塔通关' : 'SIGNAL LOST · 尖兵失联';
    dom.summaryTitle.textContent = victory ? '♛ 三幕星塔全破！' : `征程止步于第 ${game.floor} 层`;
    dom.summaryNote.textContent = victory
      ? `你率领「${PILOTS[game.pilotId].name}」瓦解了穹顶主脑核心！最终牌组 ${game.deck.length} 张、遗物 ${game.relics.length} 件。`
      : `「${PILOTS[game.pilotId].name}」在第 ${game.act} 幕（第 ${game.floor}/12 层）陷入苦战。善用营火免费熔解删牌与每回合免费战术调牌，卷土重来！`;

    renderCareerStats(dom.summaryStats, [
      { label: '本局抵达层数', val: `${game.floor} / 12` },
      { label: '击破战斗 / 精英', val: `${game.stats.combatsWon} / ${game.stats.elitesDefeated}` },
      { label: '本局最高单伤', val: `${game.stats.maxSingleHit}` },
      { label: '升格 / 精简删牌', val: `${game.stats.cardsUpgraded} / ${game.stats.cardsRemoved}` },
      { label: '战术调牌使用', val: `${game.stats.mulligansUsed} 次` },
    ]);

    if (!dom.summaryDialog.open) dom.summaryDialog.showModal();
  }

  // ==================== BUTTON & KEYBOARD EVENTS ====================

  dom.modeStandard.addEventListener('click', () => {
    if (game.mode !== 'standard') startNewRun(game.pilotId, 'standard');
  });
  dom.modeDaily.addEventListener('click', () => {
    if (game.mode !== 'daily') startNewRun(game.pilotId, 'daily');
  });
  dom.pilotBtn.addEventListener('click', openPilotDialog);
  dom.rulesBtn.addEventListener('click', openRulesDialog);
  dom.deckBtn.addEventListener('click', () => openPileDialog('deck'));
  dom.drawBtn.addEventListener('click', () => openPileDialog('draw'));
  dom.discardBtn.addEventListener('click', () => openPileDialog('discard'));
  dom.exhaustBtn.addEventListener('click', () => openPileDialog('exhaust'));

  dom.muteBtn.addEventListener('click', () => {
    const next = !audio.isMuted();
    audio.setMuted(next);
    dom.muteBtn.setAttribute('aria-pressed', String(next));
    dom.muteBtn.textContent = next ? '✕' : '♪';
  });

  dom.mulliganBtn.addEventListener('click', () => {
    if (!game.combat || game.combat.mulligansLeft <= 0) return;
    mulliganMode = !mulliganMode;
    activeHint = null;
    audio.playSelect();
    if (mulliganMode) {
      dom.banner.dataset.tone = 'teal';
      dom.bannerText.textContent = '战术调牌模式已开启：点击任意 1 张手牌免费弃置并抽 1 张新牌（按 Esc 取消）。';
    }
    renderCombatView();
  });

  dom.hintBtn.addEventListener('click', () => {
    if (game.phase !== 'combat') return;
    const rec = game.recommendAction();
    activeHint = rec;
    if (rec?.targetUid) game.selectTarget(rec.targetUid);
    if (rec) {
      dom.banner.dataset.tone = 'brass';
      dom.bannerText.textContent = `✦ 战术提示：${rec.reason}`;
      audio.playSelect();
    }
    renderCombatView();
  });

  dom.targetBtn.addEventListener('click', () => {
    game.cycleTarget();
    audio.playSelect();
    renderCombatView();
  });

  dom.endTurnBtn.addEventListener('click', handleEndTurn);

  dom.summaryRetryBtn.addEventListener('click', () => {
    dom.summaryDialog.close();
    startNewRun(game.pilotId, game.mode);
  });
  dom.summaryDailyBtn.addEventListener('click', () => {
    dom.summaryDialog.close();
    startNewRun(game.pilotId, 'daily');
  });
  dom.summaryPilotBtn.addEventListener('click', () => {
    dom.summaryDialog.close();
    openPilotDialog();
  });

  window.addEventListener('keydown', (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const anyDialogOpen = [dom.pilotDialog, dom.rulesDialog, dom.pileDialog, dom.summaryDialog].some((d) => d?.open);
    if (anyDialogOpen) return;

    const key = ev.key;
    if (key === '?' || (key === '/' && ev.shiftKey)) {
      ev.preventDefault();
      openRulesDialog();
      return;
    }
    if (key === 'd' || key === 'D') {
      ev.preventDefault();
      openPileDialog('deck');
      return;
    }

    if (game.phase !== 'combat' || !game.combat) return;

    if (key === 'Escape' && mulliganMode) {
      ev.preventDefault();
      mulliganMode = false;
      renderCombatView();
      return;
    }
    if (key === 'Tab') {
      const living = game.combat.enemies.filter((e) => e.alive);
      if (living.length >= 2) {
        ev.preventDefault();
        game.cycleTarget();
        audio.playSelect();
        renderCombatView();
      }
      return;
    }
    if (key === 'm' || key === 'M') {
      if (game.combat.mulligansLeft > 0) {
        ev.preventDefault();
        dom.mulliganBtn.click();
      }
      return;
    }
    if (key === 'h' || key === 'H') {
      ev.preventDefault();
      dom.hintBtn.click();
      return;
    }
    if (key === 'e' || key === 'E') {
      ev.preventDefault();
      handleEndTurn();
      return;
    }
    if (key >= '1' && key <= '9') {
      const idx = Number(key) - 1;
      const card = game.combat.hand[idx];
      if (card) {
        ev.preventDefault();
        handleCardActivate(card);
      }
    }
  });

  // Boot mode detection (?mode=daily)
  const params = new URLSearchParams(window.location.search);
  const initialMode = params.get('mode') === 'daily' ? 'daily' : 'standard';
  const initialPilot = PILOTS[params.get('pilot')] ? params.get('pilot') : 'vanguard';
  game.startRun(initialPilot, { mode: initialMode });
  renderAll();

  // Register scoped Service Worker
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js?v=1').catch(() => {});
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}
