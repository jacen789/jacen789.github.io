import { gameStorage } from '../../../shared/game-storage.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { celebrate } from '../../../shared/celebrate.js';
import {
  MAP_LIST,
  TILE_SIZE,
  WORLD_W,
  WORLD_H,
  worldToTile,
} from './maps.js';
import {
  AegisDefenseGame,
  getWaveSpec,
  ENEMY_DEFS,
  TOWER_DEFS,
  TOWER_ORDER,
  TARGET_MODES,
  SELL_REFUND_RATE,
  getTowerStats,
} from './engine.js';
import { renderGame } from './render.js';
import { AegisAudio } from './audio.js';

export const STORAGE_KEY = 'aegis_defense_v1';
const SVG_NS = 'http://www.w3.org/2000/svg';

export function createDefaultProgress() {
  return {
    bestWaves: {},
    mapStars: {},
    clearedMaps: [],
    bestScore: 0,
  };
}

export function loadProgress(storage = gameStorage()) {
  const fallback = createDefaultProgress();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      bestWaves: parsed?.bestWaves && typeof parsed.bestWaves === 'object' ? { ...parsed.bestWaves } : {},
      mapStars: parsed?.mapStars && typeof parsed.mapStars === 'object' ? { ...parsed.mapStars } : {},
      clearedMaps: Array.isArray(parsed?.clearedMaps) ? [...new Set(parsed.clearedMaps)] : [],
      bestScore: Number.isFinite(parsed?.bestScore) ? parsed.bestScore : 0,
    };
  } catch {
    return fallback;
  }
}

export function saveProgress(progress, storage = gameStorage()) {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

export function recordRunProgress(progress, { mapId, wave, score, stars = 0, cleared = false }) {
  const next = {
    bestWaves: { ...progress.bestWaves },
    mapStars: { ...progress.mapStars },
    clearedMaps: [...progress.clearedMaps],
    bestScore: progress.bestScore || 0,
  };
  let isNewRecord = false;

  const prevWave = next.bestWaves[mapId] || 0;
  if (wave > prevWave) {
    next.bestWaves[mapId] = wave;
    isNewRecord = true;
  }
  const prevStars = next.mapStars[mapId] || 0;
  if (stars > prevStars) {
    next.mapStars[mapId] = stars;
    isNewRecord = true;
  }
  if (cleared && !next.clearedMaps.includes(mapId)) {
    next.clearedMaps.push(mapId);
    isNewRecord = true;
  }
  if (score > next.bestScore) {
    next.bestScore = score;
    isNewRecord = true;
  }
  return { progress: next, isNewRecord };
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function buildTowerIconSvg(type) {
  const svg = svgEl('svg', {
    viewBox: '0 0 32 32',
    class: 'ad-tower-svg',
    'aria-hidden': 'true',
  });

  if (type === 'railgun') {
    svg.append(
      svgEl('polygon', { points: '16,4 26,10 26,22 16,28 6,22 6,10', fill: '#152840', stroke: '#7dd3fc', 'stroke-width': '1.6' }),
      svgEl('rect', { x: '11', y: '10', width: '16', height: '4', rx: '1.5', fill: '#cbd5e1' }),
      svgEl('rect', { x: '11', y: '18', width: '16', height: '4', rx: '1.5', fill: '#cbd5e1' }),
      svgEl('rect', { x: '13', y: '14.6', width: '12', height: '2.8', fill: '#38bdf8' }),
      svgEl('circle', { cx: '13', cy: '16', r: '4.5', fill: '#1e3a5f', stroke: '#7dd3fc', 'stroke-width': '1.3' }),
    );
  } else if (type === 'cryo') {
    svg.append(
      svgEl('circle', { cx: '16', cy: '16', r: '11', fill: 'none', stroke: '#38bdf8', 'stroke-width': '1.5', 'stroke-dasharray': '5 3' }),
      svgEl('polygon', { points: '16,5 23,16 16,27 9,16', fill: '#7dd3fc', stroke: '#f0f9ff', 'stroke-width': '1.4' }),
      svgEl('circle', { cx: '16', cy: '16', r: '2.8', fill: '#ffffff' }),
    );
  } else if (type === 'tesla') {
    svg.append(
      svgEl('circle', { cx: '16', cy: '16', r: '10.5', fill: '#102438', stroke: '#22d3ee', 'stroke-width': '1.6' }),
      svgEl('path', { d: 'M17 6 L11 16 H16 L14 26 L22 14 H17 Z', fill: '#67e8f9', stroke: '#ffffff', 'stroke-width': '1', 'stroke-linejoin': 'round' }),
    );
  } else if (type === 'beam') {
    svg.append(
      svgEl('rect', { x: '6', y: '9', width: '14', height: '14', rx: '3.5', fill: '#9a6b2f', stroke: '#ffe4a8', 'stroke-width': '1.5' }),
      svgEl('rect', { x: '17', y: '12', width: '10', height: '8', rx: '1.5', fill: '#f5c16c' }),
      svgEl('line', { x1: '25', y1: '16', x2: '31', y2: '16', stroke: '#fffbeb', 'stroke-width': '3', 'stroke-linecap': 'round' }),
      svgEl('circle', { cx: '13', cy: '16', r: '3.4', fill: '#ffe4a8' }),
    );
  } else if (type === 'mortar') {
    svg.append(
      svgEl('circle', { cx: '14', cy: '18', r: '9', fill: '#3b2d26', stroke: '#fb923c', 'stroke-width': '1.6' }),
      svgEl('rect', { x: '11', y: '6', width: '16', height: '9', rx: '2.5', transform: 'rotate(-24 14 16)', fill: '#64748b', stroke: '#fdba74', 'stroke-width': '1.4' }),
      svgEl('circle', { cx: '25', cy: '9', r: '2.8', fill: '#fde047' }),
    );
  }
  return svg;
}

function buildMiniMapSvg(map) {
  const svg = svgEl('svg', {
    viewBox: `0 0 ${WORLD_W} ${WORLD_H}`,
    class: 'ad-map-preview',
    'aria-hidden': 'true',
  });

  // Plot the same prime pads highlighted on the battlefield.
  for (const { col, row } of map.primePads) {
    svg.append(svgEl('rect', {
      x: (col + 0.25) * TILE_SIZE,
      y: (row + 0.25) * TILE_SIZE,
      width: TILE_SIZE / 2,
      height: TILE_SIZE / 2,
      rx: 5,
      fill: '#89ebdf',
      opacity: .7,
    }));
  }
  const ptsAttr = map.points.map((p) => `${p.x},${p.y}`).join(' ');
  svg.append(
    svgEl('polyline', {
      points: ptsAttr,
      fill: 'none',
      stroke: map.theme.roadEdge,
      'stroke-width': '44',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
    svgEl('polyline', {
      points: ptsAttr,
      fill: 'none',
      stroke: map.theme.chevron,
      'stroke-width': '12',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'stroke-dasharray': '18 16',
    }),
  );

  const start = map.points[0];
  const end = map.points[map.points.length - 1];
  svg.append(
    svgEl('circle', { cx: start.x, cy: start.y, r: '22', fill: '#ef4444' }),
    svgEl('circle', { cx: end.x, cy: end.y, r: '24', fill: '#38bdf8', stroke: '#f5c16c', 'stroke-width': '7' }),
  );
  return svg;
}

function formatTowerStatsText(tower, stats) {
  const parts = [];
  if (tower.type === 'beam') {
    const curDps = Math.round(stats.baseDps * (tower.beamRamp || 1));
    parts.push(`秒伤 ${curDps} (最高 ${Math.round(stats.baseDps * stats.maxRamp)})`);
  } else {
    parts.push(`伤害 ${stats.damage}`);
    parts.push(`攻速 ${stats.fireRate.toFixed(1)}/s`);
  }
  parts.push(`射程 ${stats.range}`);
  parts.push(`击杀 ${tower.kills}`);
  return parts.join(' · ');
}

function bootAegisDefense() {
  const screenAwake = new ScreenAwake();
  const canvas = document.getElementById('ad-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const els = {
    mapName: document.getElementById('ad-map-name'),
    waveLabel: document.getElementById('ad-wave-label'),
    lives: document.getElementById('ad-lives'),
    livesWrap: document.querySelector('.ad-stat--lives'),
    credits: document.getElementById('ad-credits'),
    score: document.getElementById('ad-score'),
    speedBtn: document.getElementById('ad-speed-btn'),
    pauseBtn: document.getElementById('ad-pause-btn'),
    muteBtn: document.getElementById('ad-mute-btn'),
    menuBtn: document.getElementById('ad-menu-btn'),
    banner: document.getElementById('ad-banner'),
    modePill: document.getElementById('ad-mode-pill'),
    buildPanel: document.getElementById('ad-build-panel'),
    towerBar: document.getElementById('ad-tower-bar'),
    orbitalBtn: document.getElementById('ad-orbital-btn'),
    orbitalFill: document.getElementById('ad-orbital-fill'),
    orbitalStatus: document.getElementById('ad-orbital-status'),
    waveBtn: document.getElementById('ad-wave-btn'),
    waveBtnTitle: document.getElementById('ad-wave-btn-title'),
    waveBtnSub: document.getElementById('ad-wave-btn-sub'),
    inspector: document.getElementById('ad-inspector'),
    inspLv: document.getElementById('ad-insp-lv'),
    inspName: document.getElementById('ad-insp-name'),
    inspStats: document.getElementById('ad-insp-stats'),
    inspPriority: document.getElementById('ad-insp-priority'),
    inspUpgrades: document.getElementById('ad-insp-upgrades'),
    inspClose: document.getElementById('ad-insp-close'),
    sellBtn: document.getElementById('ad-sell-btn'),
    titleOverlay: document.getElementById('ad-title-overlay'),
    mapGrid: document.getElementById('ad-map-grid'),
    recordStrip: document.getElementById('ad-record-strip'),
    startBtn: document.getElementById('ad-start-btn'),
    pauseOverlay: document.getElementById('ad-pause-overlay'),
    resumeBtn: document.getElementById('ad-resume-btn'),
    pauseRestartBtn: document.getElementById('ad-pause-restart-btn'),
    pauseMapsBtn: document.getElementById('ad-pause-maps-btn'),
    resultOverlay: document.getElementById('ad-result-overlay'),
    resultEyebrow: document.getElementById('ad-result-eyebrow'),
    resultTitle: document.getElementById('ad-result-title'),
    resultStars: document.getElementById('ad-result-stars'),
    resWave: document.getElementById('ad-res-wave'),
    resKills: document.getElementById('ad-res-kills'),
    resScore: document.getElementById('ad-res-score'),
    resRecord: document.getElementById('ad-res-record'),
    endlessBtn: document.getElementById('ad-endless-btn'),
    retryBtn: document.getElementById('ad-retry-btn'),
    resultMapsBtn: document.getElementById('ad-result-maps-btn'),
  };

  let progress = loadProgress();
  let chosenMapId = MAP_LIST[0].id;
  const game = new AegisDefenseGame({ mapId: chosenMapId });
  const audio = new AegisAudio();

  const ui = {
    started: false,
    selectedBuildType: 'railgun',
    selectedTowerId: null,
    armedOrbital: false,
    hoverTile: null,
    hoverWorld: null,
    bannerTimer: 0,
    bannerText: '',
    bannerBoss: false,
    resultShown: false,
    lastInspectorKey: '',
  };

  // HiDPI canvas setup
  function syncCanvasDpr() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(WORLD_W * dpr);
    const targetH = Math.round(WORLD_H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  syncCanvasDpr();
  window.addEventListener('resize', syncCanvasDpr);

  function showBanner(text, { boss = false, duration = 2.6 } = {}) {
    ui.bannerText = text;
    ui.bannerBoss = boss;
    ui.bannerTimer = duration;
    els.banner.textContent = text;
    els.banner.classList.toggle('is-boss', boss);
    els.banner.hidden = false;
  }

  function renderMapSelector() {
    const cards = MAP_LIST.map((map) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ad-map-card';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(map.id === chosenMapId));
      btn.dataset.mapId = map.id;

      const preview = buildMiniMapSvg(map);

      const top = document.createElement('div');
      top.className = 'ad-map-card-top';
      const title = document.createElement('strong');
      title.textContent = map.name;
      const diff = document.createElement('span');
      diff.className = 'ad-diff-tag';
      diff.textContent = `${'★'.repeat(map.difficulty)}${'☆'.repeat(3 - map.difficulty)} ${map.difficultyLabel}`;
      top.append(title, diff);

      const desc = document.createElement('p');
      desc.textContent = map.subtitle;

      const rec = document.createElement('span');
      rec.className = 'ad-map-card-rec';
      const bestWave = progress.bestWaves[map.id] || 0;
      const stars = progress.mapStars[map.id] || 0;
      if (stars > 0) {
        rec.textContent = `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} · 最高波次 ${bestWave}`;
      } else if (bestWave > 0) {
        rec.textContent = `最高抵达第 ${bestWave} 波`;
      } else {
        rec.textContent = `初始能源 $${map.startCredits} · 尚未通关`;
      }

      btn.append(preview, top, desc, rec);
      btn.addEventListener('click', () => {
        audio.unlock();
        chosenMapId = map.id;
        game.reset(chosenMapId);
        renderMapSelector();
        updateHud(true);
      });
      return btn;
    });

    els.mapGrid.replaceChildren(...cards);

    const clearedCount = progress.clearedMaps.length;
    els.recordStrip.textContent = progress.bestScore > 0
      ? `战区通关 ${clearedCount}/${MAP_LIST.length} · 历史最高战绩 ${progress.bestScore.toLocaleString()}`
      : '点击地图卡片切换战区，通关全部 20 波可解锁无尽模式';
  }

  const towerButtons = new Map();
  function buildTowerDock() {
    const nodes = TOWER_ORDER.map((type) => {
      const def = TOWER_DEFS[type];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ad-tower-card';
      btn.dataset.type = type;
      btn.title = `${def.name} ($${def.cost}) — ${def.desc} [快捷键 ${def.hotkey}]`;

      const kbd = document.createElement('span');
      kbd.className = 'ad-tower-key';
      kbd.textContent = def.hotkey;

      const icon = buildTowerIconSvg(type);

      const title = document.createElement('span');
      title.className = 'ad-tower-title';
      title.textContent = def.name;

      const sub = document.createElement('span');
      sub.className = 'ad-tower-sub';
      const cost = document.createElement('span');
      cost.className = 'ad-tower-cost';
      cost.textContent = `$${def.cost}`;
      const tag = document.createElement('span');
      tag.className = 'ad-tower-tag';
      tag.textContent = def.shortTag;
      sub.append(cost, tag);

      btn.append(kbd, icon, title, sub);
      btn.addEventListener('click', () => {
        audio.unlock();
        selectBuildType(ui.selectedBuildType === type ? null : type);
      });

      towerButtons.set(type, btn);
      return btn;
    });
    els.towerBar.replaceChildren(...nodes);
  }

  function selectBuildType(type) {
    ui.selectedBuildType = type;
    ui.selectedTowerId = null;
    ui.armedOrbital = false;
    updateHud(true);
  }

  function selectTower(towerId) {
    ui.selectedTowerId = towerId;
    ui.selectedBuildType = null;
    ui.armedOrbital = false;
    ui.lastInspectorKey = '';
    updateHud(true);
  }

  function toggleOrbitalArm() {
    if (game.status !== 'playing' || !ui.started) return;
    if (game.orbitalCooldown > 0) {
      showBanner(`轨道空袭充能中 (${Math.ceil(game.orbitalCooldown)}s)`, { duration: 1.6 });
      return;
    }
    ui.armedOrbital = !ui.armedOrbital;
    if (ui.armedOrbital) {
      ui.selectedBuildType = null;
      ui.selectedTowerId = null;
    }
    updateHud(true);
  }

  function startMatch(mapId = chosenMapId) {
    audio.unlock();
    chosenMapId = mapId;
    game.reset(chosenMapId);
    ui.started = true;
    ui.resultShown = false;
    ui.selectedBuildType = 'railgun';
    ui.selectedTowerId = null;
    ui.armedOrbital = false;
    ui.lastInspectorKey = '';
    els.titleOverlay.hidden = true;
    els.pauseOverlay.hidden = true;
    els.resultOverlay.hidden = true;
    showBanner(`${game.map.name} · 点击高亮六边形布防，按空格出击！`, { duration: 3.2 });
    updateHud(true);
  }

  function openMapSelect() {
    game.setPaused(true);
    ui.started = false;
    ui.armedOrbital = false;
    ui.selectedTowerId = null;
    els.pauseOverlay.hidden = true;
    els.resultOverlay.hidden = true;
    renderMapSelector();
    els.titleOverlay.hidden = false;
    els.startBtn.focus();
  }

  function togglePause(forceState = null) {
    if (!ui.started || game.status !== 'playing') return;
    const next = forceState === null ? !game.paused : Boolean(forceState);
    game.setPaused(next);
    els.pauseOverlay.hidden = !next;
    els.pauseBtn.setAttribute('aria-pressed', String(next));
    els.pauseBtn.textContent = next ? '继续' : '暂停';
    if (next) els.resumeBtn.focus();
  }

  function renderInspector(tower, forceRebuild = false) {
    if (!tower) {
      els.inspector.hidden = true;
      els.buildPanel.hidden = false;
      ui.lastInspectorKey = '';
      return;
    }

    els.buildPanel.hidden = true;
    els.inspector.hidden = false;

    const stats = getTowerStats(tower);
    const refund = Math.round(tower.totalSpent * SELL_REFUND_RATE);
    const options = game.getUpgradeOptions(tower.id);
    const key = `${tower.id}|${tower.level}|${tower.branch || ''}|${tower.targeting}|${options.map((o) => game.credits >= o.cost ? '1' : '0').join('')}`;

    els.inspLv.textContent = tower.level === 3 ? `Lv.3${tower.branch}` : `Lv.${tower.level}`;
    els.inspName.textContent = stats.name;
    els.inspStats.textContent = formatTowerStatsText(tower, stats);
    els.sellBtn.textContent = `拆除 +$${refund}`;

    if (!forceRebuild && key === ui.lastInspectorKey) return;
    ui.lastInspectorKey = key;

    // Target priority pills
    const prioBtns = TARGET_MODES.map((m) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ad-prio-btn';
      b.textContent = m.label;
      b.setAttribute('aria-pressed', String(tower.targeting === m.id));
      b.addEventListener('click', () => {
        audio.unlock();
        game.setTargeting(tower.id, m.id);
        updateHud(true);
      });
      return b;
    });
    els.inspPriority.replaceChildren(...prioBtns);

    // Upgrade button(s)
    if (options.length === 0) {
      const badge = document.createElement('div');
      badge.className = 'ad-max-badge';
      badge.textContent = `★ ${stats.name} · 最高专精`;
      els.inspUpgrades.replaceChildren(badge);
    } else {
      const upgNodes = options.map((opt) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ad-upg-btn';
        if (opt.branch === 'A') b.classList.add('is-branch-a');
        if (opt.branch === 'B') b.classList.add('is-branch-b');
        b.disabled = game.credits < opt.cost;

        const top = document.createElement('div');
        top.className = 'ad-upg-top';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = opt.branch
          ? `路线 ${opt.branch} · ${opt.name}`
          : `升级 Lv.${opt.level} · ${opt.name}`;
        const costSpan = document.createElement('span');
        costSpan.className = 'ad-upg-cost';
        costSpan.textContent = `$${opt.cost}`;
        top.append(nameSpan, costSpan);

        const desc = document.createElement('span');
        desc.className = 'ad-upg-desc';
        desc.textContent = opt.shortDesc;

        b.append(top, desc);
        b.addEventListener('click', () => {
          audio.unlock();
          const res = game.upgradeTower(tower.id, opt.branch);
          if (res.ok) {
            processGameEvents();
            showBanner(`升级完成 · ${getTowerStats(res.tower).name}`, { duration: 1.8 });
          }
          updateHud(true);
        });
        return b;
      });
      els.inspUpgrades.replaceChildren(...upgNodes);
    }
  }

  function updateHud(forceInspector = false) {
    const snap = game.getSnapshot();

    els.mapName.textContent = snap.map.name;
    els.waveLabel.textContent = snap.endless
      ? `无尽 ${snap.wave}`
      : `波次 ${snap.wave}/${snap.maxWaves}`;
    els.lives.textContent = `${snap.lives}/${snap.maxLives}`;
    els.livesWrap.classList.toggle('is-danger', snap.lives <= Math.ceil(snap.maxLives * 0.3));
    els.credits.textContent = `$${snap.credits}`;
    els.score.textContent = snap.score.toLocaleString();

    els.speedBtn.textContent = `${snap.speed}×`;
    els.pauseBtn.setAttribute('aria-pressed', String(snap.paused));
    els.pauseBtn.textContent = snap.paused ? '继续' : '暂停';
    els.muteBtn.setAttribute('aria-pressed', String(audio.muted));
    els.muteBtn.textContent = audio.muted ? '✕' : '♪';

    // Update 5 tower cards
    for (const [type, btn] of towerButtons.entries()) {
      const def = TOWER_DEFS[type];
      const affordable = snap.credits >= def.cost;
      btn.classList.toggle('is-selected', ui.selectedBuildType === type);
      btn.classList.toggle('is-cant-afford', !affordable);
      btn.setAttribute('aria-pressed', String(ui.selectedBuildType === type));
    }

    // Orbital strike button
    const ready = snap.orbitalCooldown <= 0;
    const chargeRatio = ready ? 1 : 1 - snap.orbitalCooldown / snap.orbitalMaxCooldown;
    els.orbitalFill.style.transform = `scaleX(${Math.max(0, Math.min(1, chargeRatio)).toFixed(3)})`;
    els.orbitalBtn.disabled = !ready || snap.status !== 'playing';
    els.orbitalBtn.classList.toggle('is-ready', ready);
    els.orbitalBtn.setAttribute('aria-pressed', String(ui.armedOrbital));
    els.orbitalStatus.textContent = ui.armedOrbital
      ? '点击战场轰炸'
      : ready
        ? '就绪 · E'
        : `充能 ${Math.ceil(snap.orbitalCooldown)}s`;

    // Next wave / Call wave early button
    els.waveBtn.disabled = !snap.canCallNextWave;
    if (!snap.canCallNextWave) {
      els.waveBtnTitle.textContent = '第' + snap.wave + '波交战中';
      els.waveBtnSub.textContent = snap.waveTitle;
    }

    // Only rebuild the roster when the next available wave changes.
    const next = snap.canCallNextWave ? snap.wave + 1 : 0;
    if (els.waveBtn.dataset.next !== String(next)) {
      els.waveBtn.dataset.next = String(next);
      const spec = next && getWaveSpec(next);
      const groups = spec ? spec.groups : [];
      els.waveBtn.dataset.boss = String(groups.some(g => g.type === 'boss'));
      els.waveBtn.title = spec ? spec.title + ' · ' +
        groups.map(g => ENEMY_DEFS[g.type].name + '×' + g.count).join('、') + '（空格）' : snap.waveTitle;
      els.waveBtn.dataset.scout = spec ? (spec.isBossWave ? '首领 ' :
        groups.some(g => g.type === 'carrier') ? '护盾 ' :
        groups.some(g => g.type === 'crab') ? '重甲 ' : '来袭 ') +
        groups.reduce((sum, g) => sum + g.count, 0) + '台' : '';
    }
    if (next) {
      els.waveBtnTitle.textContent = (snap.earlyCallBonus ? '提前' : '开始') + '第' + next + '波';
      els.waveBtnSub.textContent = els.waveBtn.dataset.scout + (snap.earlyCallBonus ? ' +$' + snap.earlyCallBonus : '');
    }

    // Floating hint pill on canvas
    if (ui.armedOrbital) {
      els.modePill.textContent = '轨道空袭已锁定 · 点击敌群释放金色轰炸 (Esc 取消)';
      els.modePill.classList.add('is-orbital');
      els.modePill.hidden = false;
    } else if (ui.selectedBuildType && ui.started && snap.wave === 0 && snap.towers.length === 0) {
      const def = TOWER_DEFS[ui.selectedBuildType];
      els.modePill.textContent = `已选 ${def.name} ($${def.cost}) · 点击空位或高亮六边形建造`;
      els.modePill.classList.remove('is-orbital');
      els.modePill.hidden = false;
    } else {
      els.modePill.hidden = true;
    }

    // Inspector bar
    const selectedTower = ui.selectedTowerId != null ? game.getTowerById(ui.selectedTowerId) : null;
    if (!selectedTower && ui.selectedTowerId != null) {
      ui.selectedTowerId = null;
    }
    renderInspector(selectedTower, forceInspector);
  }

  function showResultOverlay(isVictory) {
    ui.resultShown = true;
    ui.armedOrbital = false;
    ui.selectedTowerId = null;

    const { progress: updated, isNewRecord } = recordRunProgress(progress, {
      mapId: game.map.id,
      wave: game.wave,
      score: game.score,
      stars: isVictory ? game.stars : 0,
      cleared: isVictory,
    });
    progress = updated;
    saveProgress(progress);

    els.resultEyebrow.textContent = isVictory ? 'SECTOR SECURED · VICTORY' : 'CORE BREACHED · DEFEAT';
    els.resultTitle.textContent = isVictory ? `${game.map.name} · 防线凯旋` : '星核防线失守';
    els.resultStars.textContent = isVictory
      ? `${'★'.repeat(game.stars)}${'☆'.repeat(3 - game.stars)}`
      : '☆☆☆';
    els.resWave.textContent = game.endless ? `无尽 ${game.wave}` : `${game.wave}/${game.maxWaves || 20}`;
    els.resKills.textContent = String(game.kills);
    els.resScore.textContent = game.score.toLocaleString();
    els.resRecord.hidden = !isNewRecord;
    els.endlessBtn.hidden = !isVictory;
    els.resultOverlay.hidden = false;
    (isVictory ? els.endlessBtn : els.retryBtn).focus();
  }

  function pointerToWorld(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * WORLD_W;
    const y = ((ev.clientY - rect.top) / rect.height) * WORLD_H;
    return { x, y };
  }

  canvas.addEventListener('pointermove', (ev) => {
    const pt = pointerToWorld(ev);
    ui.hoverWorld = pt;
    ui.hoverTile = worldToTile(pt.x, pt.y);
  });

  canvas.addEventListener('pointerleave', () => {
    ui.hoverWorld = null;
    ui.hoverTile = null;
  });

  canvas.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    ui.armedOrbital = false;
    ui.selectedBuildType = null;
    ui.selectedTowerId = null;
    updateHud(true);
  });

  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || !ui.started || game.paused || game.status !== 'playing') return;
    audio.unlock();
    const pt = pointerToWorld(ev);
    ui.hoverWorld = pt;
    const tile = worldToTile(pt.x, pt.y);
    ui.hoverTile = tile;

    if (ui.armedOrbital) {
      const res = game.triggerOrbitalStrike(pt.x, pt.y);
      ui.armedOrbital = false;
      if (res.ok) {
        processGameEvents();
        showBanner(
          res.hits > 0
            ? `轨道空袭命中 ${res.hits} 目标${res.kills > 0 ? ` · 摧毁 ${res.kills}` : ''}`
            : '轨道空袭已释放',
          { duration: 2.0 }
        );
      }
      updateHud(true);
      return;
    }

    const existing = game.getTowerAt(tile.col, tile.row);
    if (existing) {
      selectTower(existing.id);
      return;
    }

    if (ui.selectedBuildType) {
      const res = game.buildTower(ui.selectedBuildType, tile.col, tile.row);
      if (res.ok) {
        processGameEvents();
        if (game.credits < TOWER_DEFS[ui.selectedBuildType].cost) {
          ui.selectedBuildType = null;
        }
        updateHud(true);
      } else if (res.reason === 'insufficient_credits') {
        showBanner('能源不足，击毁敌军或提前召唤波次获取能源', { duration: 1.8 });
      } else if (res.reason === 'blocked_tile') {
        showBanner('无法在行军通道上部署防卫塔', { duration: 1.5 });
      }
      return;
    }

    if (ui.selectedTowerId != null) {
      ui.selectedTowerId = null;
      updateHud(true);
    }
  });

  // Button bindings
  document.getElementById('ad-starter-btn').addEventListener('click', () => {
    startMatch(chosenMapId);
    if (game.deployStarterDefense()) {
      selectBuildType(null);
      showBanner('霜冻减速，机炮集火 · 点「开始第 1 波」迎敌', { duration: 5 });
      updateHud(true);
    }
  });
  els.startBtn.addEventListener('click', () => startMatch(chosenMapId));
  els.menuBtn.addEventListener('click', openMapSelect);
  els.speedBtn.addEventListener('click', () => {
    audio.unlock();
    game.cycleSpeed();
    updateHud();
  });
  els.pauseBtn.addEventListener('click', () => {
    audio.unlock();
    togglePause();
  });
  els.muteBtn.addEventListener('click', () => {
    audio.unlock();
    audio.toggleMute();
    updateHud();
  });
  els.orbitalBtn.addEventListener('click', () => {
    audio.unlock();
    toggleOrbitalArm();
  });
  els.waveBtn.addEventListener('click', () => {
    audio.unlock();
    if (!ui.started || game.paused) return;
    const res = game.startNextWave();
    if (res.ok) {
      processGameEvents();
      updateHud(true);
    }
  });
  els.inspClose.addEventListener('click', () => {
    ui.selectedTowerId = null;
    updateHud(true);
  });
  els.sellBtn.addEventListener('click', () => {
    audio.unlock();
    if (ui.selectedTowerId == null) return;
    const res = game.sellTower(ui.selectedTowerId);
    if (res.ok) {
      processGameEvents();
      ui.selectedTowerId = null;
      updateHud(true);
    }
  });

  els.resumeBtn.addEventListener('click', () => togglePause(false));
  els.pauseRestartBtn.addEventListener('click', () => startMatch(chosenMapId));
  els.pauseMapsBtn.addEventListener('click', openMapSelect);

  els.endlessBtn.addEventListener('click', () => {
    audio.unlock();
    if (game.continueEndless().ok) {
      ui.resultShown = false;
      els.resultOverlay.hidden = true;
      showBanner('进入无尽模式 · 抵御第 21 波及以上精英攻势！', { duration: 2.8 });
      updateHud(true);
    }
  });
  els.retryBtn.addEventListener('click', () => startMatch(chosenMapId));
  els.resultMapsBtn.addEventListener('click', openMapSelect);

  // Keyboard shortcuts
  window.addEventListener('keydown', (ev) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const key = ev.key.toLowerCase();

    if (key === 'escape') {
      if (!els.pauseOverlay.hidden) {
        togglePause(false);
      } else if (ui.armedOrbital || ui.selectedBuildType || ui.selectedTowerId != null) {
        ui.armedOrbital = false;
        ui.selectedBuildType = null;
        ui.selectedTowerId = null;
        updateHud(true);
      }
      return;
    }

    if (!ui.started) return;

    if (key === 'm') {
      audio.unlock();
      audio.toggleMute();
      updateHud();
      return;
    }

    if (key === 'p' && game.status === 'playing') {
      togglePause();
      return;
    }

    if (key === 'r' && (game.paused || game.status !== 'playing')) {
      startMatch(chosenMapId);
      return;
    }

    if (game.paused || game.status !== 'playing') return;

    if (key >= '1' && key <= '5') {
      audio.unlock();
      const type = TOWER_ORDER[Number(key) - 1];
      if (type) selectBuildType(ui.selectedBuildType === type ? null : type);
      return;
    }

    if (key === 'e') {
      audio.unlock();
      toggleOrbitalArm();
      return;
    }

    if (key === 'v') {
      audio.unlock();
      game.cycleSpeed();
      updateHud();
      return;
    }

    if (ev.code === 'Space') {
      ev.preventDefault();
      audio.unlock();
      if (game.canCallNextWave()) {
        game.startNextWave();
        processGameEvents();
        updateHud(true);
      }
    }
  });

  function processGameEvents() {
    const events = game.drainEvents();
    if (events.length === 0) return;

    audio.handleEvents(events);
    for (const ev of events) {
      if (ev.type === 'wave_start') {
        if (ev.isBossWave) {
          showBanner(`⚠ BOSS 来袭 · 第 ${ev.wave} 波 · ${ev.bossName}`, { boss: true, duration: 3.6 });
        } else if (ev.earlyBonus > 0) {
          showBanner(`第 ${ev.wave} 波 · ${ev.title}（提前奖励 +$${ev.earlyBonus}）`, { duration: 2.4 });
        } else {
          showBanner(`第 ${ev.wave} 波 · ${ev.title}`, { duration: 2.2 });
        }
      } else if (ev.type === 'wave_clear' && game.status === 'playing') {
        showBanner(`第 ${ev.wave} 波肃清 · 奖励 +$${ev.bonus}`, { duration: 2.0 });
      } else if (ev.type === 'victory' && !ui.resultShown) {
        celebrate('win');
        showResultOverlay(true);
      } else if (ev.type === 'gameover' && !ui.resultShown) {
        showResultOverlay(false);
      }
    }
  }

  buildTowerDock();
  renderMapSelector();
  updateHud(true);

  let lastTs = performance.now();
  let hudAccum = 0;

  function frame(ts) {
    screenAwake.setWanted(ui.started && game.waveActive && !game.paused && game.status === 'playing');
    const rawDt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    if (ui.started && !game.paused && game.status === 'playing') {
      game.step(rawDt * game.speed);
      processGameEvents();
    } else if (!ui.started) {
      // Gentle ambient animation on background battlefield behind title overlay
      game.time += rawDt;
    }

    if (ui.bannerTimer > 0) {
      ui.bannerTimer = Math.max(0, ui.bannerTimer - rawDt);
      if (ui.bannerTimer === 0) els.banner.hidden = true;
    }

    const snap = game.getSnapshot();
    const selTower = ui.selectedTowerId != null ? game.getTowerById(ui.selectedTowerId) : null;
    const selStats = selTower ? getTowerStats(selTower) : null;
    const buildDef = ui.selectedBuildType ? TOWER_DEFS[ui.selectedBuildType] : null;

    renderGame(ctx, snap, {
      selectedBuildType: ui.selectedBuildType,
      buildPreviewRange: buildDef ? buildDef.levels[0].range : 0,
      canAffordSelected: buildDef ? snap.credits >= buildDef.cost : false,
      selectedTowerId: ui.selectedTowerId,
      selectedTowerRange: selStats ? selStats.range : 0,
      armedOrbital: ui.armedOrbital,
      hoverTile: ui.hoverTile,
      hoverWorld: ui.hoverWorld,
    });

    hudAccum += rawDt;
    if (hudAccum >= 0.1) {
      hudAccum = 0;
      updateHud(false);
    }

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Register scoped offline Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootAegisDefense, { once: true });
  } else {
    bootAegisDefense();
  }
}
