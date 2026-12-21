import { gameStorage, readJson, writeJson } from '../../../shared/game-storage.js';
import { createCanvasGame } from '../../../shared/game-shell.js';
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
  getTowerStats,
} from './engine.js';
import { renderGame } from './render.js';
import { AegisAudio } from './audio.js';
import { el, resizeCanvasDpr, svgEl, bindIds, watchReducedMotion, bindRadioGroup, isImeEvent } from '../../../shared/app-kit.js';

export const STORAGE_KEY = 'aegis_defense_v1';

export function createDefaultProgress() {
  return {
    bestWaves: {},
    mapStars: {},
    clearedMaps: [],
    bestScore: 0,
  };
}

export function loadProgress(storage = gameStorage()) {
  const parsed = readJson(STORAGE_KEY, null, { storage });
  if (!parsed || typeof parsed !== 'object') return createDefaultProgress();
  return {
    bestWaves: parsed.bestWaves && typeof parsed.bestWaves === 'object' ? { ...parsed.bestWaves } : {},
    mapStars: parsed.mapStars && typeof parsed.mapStars === 'object' ? { ...parsed.mapStars } : {},
    clearedMaps: Array.isArray(parsed.clearedMaps) ? [...new Set(parsed.clearedMaps)] : [],
    bestScore: Number.isFinite(parsed.bestScore) ? parsed.bestScore : 0,
  };
}

export function saveProgress(progress, storage = gameStorage()) {
  return writeJson(STORAGE_KEY, progress, { storage });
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

const TOWER_ICON_SHAPES = {
  railgun: [
    ['polygon', { points: '16,4 26,10 26,22 16,28 6,22 6,10', fill: '#152840', stroke: '#7dd3fc', 'stroke-width': '1.6' }],
    ['rect', { x: '11', y: '10', width: '16', height: '4', rx: '1.5', fill: '#cbd5e1' }],
    ['rect', { x: '11', y: '18', width: '16', height: '4', rx: '1.5', fill: '#cbd5e1' }],
    ['rect', { x: '13', y: '14.6', width: '12', height: '2.8', fill: '#38bdf8' }],
    ['circle', { cx: '13', cy: '16', r: '4.5', fill: '#1e3a5f', stroke: '#7dd3fc', 'stroke-width': '1.3' }],
  ],
  cryo: [
    ['circle', { cx: '16', cy: '16', r: '11', fill: 'none', stroke: '#38bdf8', 'stroke-width': '1.5', 'stroke-dasharray': '5 3' }],
    ['polygon', { points: '16,5 23,16 16,27 9,16', fill: '#7dd3fc', stroke: '#f0f9ff', 'stroke-width': '1.4' }],
    ['circle', { cx: '16', cy: '16', r: '2.8', fill: '#ffffff' }],
  ],
  tesla: [
    ['circle', { cx: '16', cy: '16', r: '10.5', fill: '#102438', stroke: '#22d3ee', 'stroke-width': '1.6' }],
    ['path', { d: 'M17 6 L11 16 H16 L14 26 L22 14 H17 Z', fill: '#67e8f9', stroke: '#ffffff', 'stroke-width': '1', 'stroke-linejoin': 'round' }],
  ],
  beam: [
    ['rect', { x: '6', y: '9', width: '14', height: '14', rx: '3.5', fill: '#9a6b2f', stroke: '#ffe4a8', 'stroke-width': '1.5' }],
    ['rect', { x: '17', y: '12', width: '10', height: '8', rx: '1.5', fill: '#f5c16c' }],
    ['line', { x1: '25', y1: '16', x2: '31', y2: '16', stroke: '#fffbeb', 'stroke-width': '3', 'stroke-linecap': 'round' }],
    ['circle', { cx: '13', cy: '16', r: '3.4', fill: '#ffe4a8' }],
  ],
  mortar: [
    ['circle', { cx: '14', cy: '18', r: '9', fill: '#3b2d26', stroke: '#fb923c', 'stroke-width': '1.6' }],
    ['rect', { x: '11', y: '6', width: '16', height: '9', rx: '2.5', transform: 'rotate(-24 14 16)', fill: '#64748b', stroke: '#fdba74', 'stroke-width': '1.4' }],
    ['circle', { cx: '25', cy: '9', r: '2.8', fill: '#fde047' }],
  ],
};

function buildTowerIconSvg(type) {
  return svgEl(
    'svg',
    { viewBox: '0 0 32 32', class: 'ad-tower-svg', 'aria-hidden': 'true' },
    ...(TOWER_ICON_SHAPES[type] || []).map(([tag, attrs]) => svgEl(tag, attrs)),
  );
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
  const canvas = document.getElementById('ad-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const els = bindIds('ad-', `
    mapName waveLabel lives credits score speedBtn pauseBtn muteBtn menuBtn banner modePill
    buildPanel towerBar orbitalBtn orbitalFill orbitalStatus waveBtn waveBtnTitle waveBtnSub
    inspector inspLv inspName inspStats inspPriority inspUpgrades inspClose sellBtn
    titleOverlay mapGrid recordStrip titleResumeBtn startBtn pauseOverlay resumeBtn pauseRestartBtn
    pauseMapsBtn resultOverlay resultEyebrow resultTitle resultStars resWave resKills
    resScore resRecord endlessBtn retryBtn resultMapsBtn
  `, {
    livesWrap: document.querySelector('.ad-stat--lives'),
  });

  let progress = loadProgress();
  let chosenMapId = MAP_LIST[0].id;
  const game = new AegisDefenseGame({ mapId: chosenMapId });
  const audio = new AegisAudio();

  const ui = {
    started: false,
    hasLiveRun: false,
    reducedMotion: false,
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

  watchReducedMotion((reduced) => {
    ui.reducedMotion = Boolean(reduced);
  });

  // HiDPI canvas setup
  function syncCanvasDpr() {
    const { dpr } = resizeCanvasDpr(canvas, WORLD_W, WORLD_H, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  syncCanvasDpr();

  function showBanner(text, { boss = false, duration = 2.6 } = {}) {
    ui.bannerText = text;
    ui.bannerBoss = boss;
    ui.bannerTimer = duration;
    els.banner.textContent = text;
    els.banner.classList.toggle('is-boss', boss);
    els.banner.hidden = false;
  }

  function renderMapSelector() {
    const hadFocus = typeof document !== 'undefined' && document.activeElement && els.mapGrid.contains(document.activeElement);
    els.mapGrid.replaceChildren(
      ...MAP_LIST.map((map) => {
        const bestWave = progress.bestWaves[map.id] || 0;
        const stars = progress.mapStars[map.id] || 0;
        const recText = stars > 0
          ? `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} · 最高波次 ${bestWave}`
          : bestWave > 0
            ? `最高抵达第 ${bestWave} 波`
            : `初始能源 $${map.startCredits} · 尚未通关`;
        const isSelected = map.id === chosenMapId;
        return el(
          'button',
          {
            type: 'button',
            className: 'ad-map-card',
            role: 'radio',
            tabindex: isSelected ? '0' : '-1',
            'aria-checked': String(isSelected),
            dataset: { mapId: map.id },
            onClick: () => {
              audio.unlock();
              chosenMapId = map.id;
              if (!ui.hasLiveRun) {
                game.reset(chosenMapId);
              }
              renderMapSelector();
              updateHud(true);
            },
          },
          buildMiniMapSvg(map),
          el('div', 'ad-map-card-top', el('strong', null, map.name), el('span', 'ad-diff-tag', `${'★'.repeat(map.difficulty)}${'☆'.repeat(3 - map.difficulty)} ${map.difficultyLabel}`)),
          el('p', null, map.subtitle),
          el('span', 'ad-map-card-rec', recText),
        );
      }),
    );
    if (hadFocus) {
      els.mapGrid.querySelector('[role="radio"][aria-checked="true"]')?.focus();
    }

    const clearedCount = progress.clearedMaps.length;
    els.recordStrip.textContent = progress.bestScore > 0
      ? `战区通关 ${clearedCount}/${MAP_LIST.length} · 历史最高战绩 ${progress.bestScore.toLocaleString()}`
      : '点击地图卡片切换战区，通关全部 20 波可解锁无尽模式';
  }

  const towerButtons = new Map();
  function buildTowerDock() {
    els.towerBar.replaceChildren(
      ...TOWER_ORDER.map((type) => {
        const def = TOWER_DEFS[type];
        const btn = el(
          'button',
          {
            type: 'button',
            className: 'ad-tower-card',
            dataset: { type },
            title: `${def.name} ($${def.cost}) — ${def.desc} [快捷键 ${def.hotkey}]`,
            onClick: () => {
              audio.unlock();
              selectBuildType(ui.selectedBuildType === type ? null : type);
            },
          },
          el('span', 'ad-tower-key', def.hotkey),
          buildTowerIconSvg(type),
          el('span', 'ad-tower-title', def.name),
          el('span', 'ad-tower-sub', el('span', 'ad-tower-cost', `$${def.cost}`), el('span', 'ad-tower-tag', def.shortTag)),
        );
        towerButtons.set(type, btn);
        return btn;
      }),
    );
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
    ui.hasLiveRun = true;
    ui.resultShown = false;
    ui.selectedBuildType = 'railgun';
    ui.selectedTowerId = null;
    ui.armedOrbital = false;
    ui.lastInspectorKey = '';
    els.titleResumeBtn.hidden = true;
    els.titleOverlay.hidden = true;
    els.pauseOverlay.hidden = true;
    els.resultOverlay.hidden = true;
    showBanner(`${game.map.name} · 点击高亮六边形布防，按空格出击！`, { duration: 3.2 });
    updateHud(true);
  }

  function resumeCurrentMatch() {
    if (!ui.hasLiveRun || game.status !== 'playing') return;
    audio.unlock();
    chosenMapId = game.map.id;
    ui.started = true;
    game.setPaused(false);
    els.titleOverlay.hidden = true;
    els.pauseOverlay.hidden = true;
    updateHud(true);
  }

  function openMapSelect() {
    const canResume = ui.hasLiveRun && game.status === 'playing';
    game.setPaused(true);
    ui.started = false;
    ui.armedOrbital = false;
    ui.selectedTowerId = null;
    els.pauseOverlay.hidden = true;
    els.resultOverlay.hidden = true;
    els.titleResumeBtn.hidden = !canResume;
    renderMapSelector();
    els.titleOverlay.hidden = false;
    (canResume ? els.titleResumeBtn : els.startBtn).focus();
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
    const refund = game.getSellRefund(tower);
    const options = game.getUpgradeOptions(tower.id);
    const key = `${tower.id}|${tower.level}|${tower.branch || ''}|${tower.targeting}|${options.map((o) => game.credits >= o.cost ? '1' : '0').join('')}`;

    els.inspLv.textContent = tower.level === 3 ? `Lv.3${tower.branch}` : `Lv.${tower.level}`;
    els.inspName.textContent = stats.name;
    els.inspStats.textContent = formatTowerStatsText(tower, stats);
    els.sellBtn.textContent = `拆除 +$${refund}`;

    if (!forceRebuild && key === ui.lastInspectorKey) return;
    ui.lastInspectorKey = key;

    els.inspPriority.replaceChildren(
      ...TARGET_MODES.map((m) =>
        el('button', {
          type: 'button',
          className: 'ad-prio-btn',
          'aria-pressed': String(tower.targeting === m.id),
          onClick: () => {
            audio.unlock();
            game.setTargeting(tower.id, m.id);
            updateHud(true);
          },
        }, m.label),
      ),
    );

    els.inspUpgrades.replaceChildren(
      ...(options.length === 0
        ? [el('div', 'ad-max-badge', `★ ${stats.name} · 最高专精`)]
        : options.map((opt) =>
            el(
              'button',
              {
                type: 'button',
                className: ['ad-upg-btn', opt.branch === 'A' && 'is-branch-a', opt.branch === 'B' && 'is-branch-b'].filter(Boolean).join(' '),
                disabled: game.credits < opt.cost,
                onClick: () => {
                  audio.unlock();
                  const res = game.upgradeTower(tower.id, opt.branch);
                  if (res.ok) {
                    processGameEvents();
                    showBanner(`升级完成 · ${getTowerStats(res.tower).name}`, { duration: 1.8 });
                  }
                  updateHud(true);
                },
              },
              el(
                'div',
                'ad-upg-top',
                el('span', null, opt.branch ? `路线 ${opt.branch} · ${opt.name}` : `升级 Lv.${opt.level} · ${opt.name}`),
                el('span', 'ad-upg-cost', `$${opt.cost}`),
              ),
              el('span', 'ad-upg-desc', opt.shortDesc),
            ),
          )),
    );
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
    ui.hasLiveRun = false;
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
      processGameEvents();
      selectBuildType(null);
      showBanner('霜冻减速，机炮集火 · 点「开始第 1 波」迎敌', { duration: 5 });
      updateHud(true);
    }
  });
  els.titleResumeBtn.addEventListener('click', resumeCurrentMatch);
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
      ui.hasLiveRun = true;
      els.resultOverlay.hidden = true;
      showBanner('进入无尽模式 · 抵御第 21 波及以上精英攻势！', { duration: 2.8 });
      updateHud(true);
    }
  });
  els.retryBtn.addEventListener('click', () => startMatch(chosenMapId));
  els.resultMapsBtn.addEventListener('click', openMapSelect);

  // Keyboard shortcuts
  window.addEventListener('keydown', (ev) => {
    if (isImeEvent(ev) || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const key = ev.key.toLowerCase();

    if (key === 'escape') {
      if (!els.titleOverlay.hidden && ui.hasLiveRun && game.status === 'playing') {
        resumeCurrentMatch();
      } else if (!els.pauseOverlay.hidden) {
        togglePause(false);
      } else if (ui.armedOrbital || ui.selectedBuildType || ui.selectedTowerId != null) {
        ui.armedOrbital = false;
        ui.selectedBuildType = null;
        ui.selectedTowerId = null;
        updateHud(true);
      } else if (ui.started && game.status === 'playing') {
        togglePause(true);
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
  bindRadioGroup(els.mapGrid);
  updateHud(true);

  let hudAccum = 0;

  createCanvasGame({
    canvas,
    manageCanvasSize: false,
    onResize: syncCanvasDpr,
    isActive: () => ui.started && game.waveActive && !game.paused && game.status === 'playing',
    onVisibilityPause: () => {
      if (ui.started && game.status === 'playing' && !game.paused) togglePause(true);
    },
    onInputReset: () => {
      ui.hoverTile = null;
      ui.hoverWorld = null;
      ui.armedOrbital = false;
    },
    onFrame: (rawDt) => {
      if (ui.started && !game.paused && game.status === 'playing') {
        game.step(rawDt * game.speed);
        processGameEvents();
      } else if (!ui.started) {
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
        reducedMotion: ui.reducedMotion,
      });

      hudAccum += rawDt;
      if (hudAccum >= 0.1) {
        hudAccum = 0;
        updateHud(false);
      }
    },
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootAegisDefense, { once: true });
  } else {
    bootAegisDefense();
  }
}
