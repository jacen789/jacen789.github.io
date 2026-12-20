import { setupLightDismissFallback } from '../../../shared/dialog.js';
import { celebrate } from '../../../shared/celebrate.js';
import {
  ENEMY_SPECS,
  MECH_SPECS,
  SKILL_SPECS,
  TERRAIN,
  TacticalBreachGame,
  getDailyKey,
} from './engine.js';
import { TacticalBreachRenderer } from './render.js';
import { TacticalBreachAudio } from './audio.js';

export const STORAGE_KEY = 'tactical_breach_v1';

export function createDefaultCareer() {
  return {
    bestScore: 0,
    bestSector: 0,
    wins: 0,
    totalKills: 0,
    gamesPlayed: 0,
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
      bestScore: Number.isFinite(parsed?.bestScore) ? Math.max(0, Math.floor(parsed.bestScore)) : 0,
      bestSector: Number.isFinite(parsed?.bestSector) ? Math.max(0, Math.floor(parsed.bestSector)) : 0,
      wins: Number.isFinite(parsed?.wins) ? Math.max(0, Math.floor(parsed.wins)) : 0,
      totalKills: Number.isFinite(parsed?.totalKills) ? Math.max(0, Math.floor(parsed.totalKills)) : 0,
      gamesPlayed: Number.isFinite(parsed?.gamesPlayed) ? Math.max(0, Math.floor(parsed.gamesPlayed)) : 0,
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

export function recordRunResult(career, { score = 0, sector = 1, victory = false, kills = 0 } = {}) {
  const prev = career || createDefaultCareer();
  const safeScore = Math.max(0, Math.floor(score));
  const safeSector = Math.max(1, Math.floor(sector));
  const safeKills = Math.max(0, Math.floor(kills));
  const isNewBest = safeScore > prev.bestScore;
  const next = {
    bestScore: Math.max(prev.bestScore, safeScore),
    bestSector: Math.max(prev.bestSector, safeSector),
    wins: prev.wins + (victory ? 1 : 0),
    totalKills: prev.totalKills + safeKills,
    gamesPlayed: prev.gamesPlayed + 1,
  };
  return { career: next, isNewBest };
}

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}


function boot() {
  const canvas = document.getElementById('tb-canvas');
  const canvasWrap = document.getElementById('tb-canvas-wrap');
  if (!canvas || !canvasWrap) return;

  const game = new TacticalBreachGame();
  const renderer = new TacticalBreachRenderer(canvas);
  const audio = new TacticalBreachAudio();

  // DOM references
  const dom = {
    dailyTag: document.getElementById('tb-daily-tag'),
    sectorName: document.getElementById('tb-sector-name'),
    turnVal: document.getElementById('tb-turn-val'),
    gridPill: document.getElementById('tb-grid-pill'),
    gridPips: document.getElementById('tb-grid-pips'),
    gridVal: document.getElementById('tb-grid-val'),
    scoreVal: document.getElementById('tb-score-val'),
    modeStandard: document.getElementById('tb-mode-standard'),
    modeDaily: document.getElementById('tb-mode-daily'),
    restartBtn: document.getElementById('tb-restart-btn'),
    rulesBtn: document.getElementById('tb-rules-btn'),
    muteBtn: document.getElementById('tb-mute-btn'),
    banner: document.getElementById('tb-banner'),
    bannerBadge: document.getElementById('tb-banner-badge'),
    bannerText: document.getElementById('tb-banner-text'),
    reopenUpgradeBtn: document.getElementById('tb-reopen-upgrade-btn'),
    readyCount: document.getElementById('tb-ready-count'),
    mechRoster: document.getElementById('tb-mech-roster'),
    weaponTitle: document.getElementById('tb-weapon-title'),
    weaponDesc: document.getElementById('tb-weapon-desc'),
    skillList: document.getElementById('tb-skill-list'),
    stanceMove: document.getElementById('tb-stance-move'),
    stanceAim: document.getElementById('tb-stance-aim'),
    intelLabel: document.getElementById('tb-intel-label'),
    intelThreat: document.getElementById('tb-intel-threat'),
    intelBody: document.getElementById('tb-intel-body'),
    intelTags: document.getElementById('tb-intel-tags'),
    undoMoveBtn: document.getElementById('tb-undo-move-btn'),
    resetTurnBtn: document.getElementById('tb-reset-turn-btn'),
    resetLabel: document.getElementById('tb-reset-label'),
    hintBtn: document.getElementById('tb-hint-btn'),
    endTurnBtn: document.getElementById('tb-end-turn-btn'),
    rulesDialog: document.getElementById('tb-rules-dialog'),
    rulesRecords: document.getElementById('tb-rules-records'),
    upgradeDialog: document.getElementById('tb-upgrade-dialog'),
    upgradeEyebrow: document.getElementById('tb-upgrade-eyebrow'),
    upgradeNote: document.getElementById('tb-upgrade-note'),
    upgradeGrid: document.getElementById('tb-upgrade-grid'),
    summaryDialog: document.getElementById('tb-summary-dialog'),
    summaryEyebrow: document.getElementById('tb-summary-eyebrow'),
    summaryTitle: document.getElementById('tb-summary-title'),
    summaryBadges: document.getElementById('tb-summary-badges'),
    summaryNote: document.getElementById('tb-summary-note'),
    summaryGrid: document.getElementById('tb-summary-grid'),
    summaryRetryBtn: document.getElementById('tb-summary-retry-btn'),
    summaryDailyBtn: document.getElementById('tb-summary-daily-btn'),
  };

  setupLightDismissFallback(dom.rulesDialog);
  setupLightDismissFallback(dom.upgradeDialog);
  setupLightDismissFallback(dom.summaryDialog);

  let career = loadCareer();
  let selectedMechId = 'vanguard';
  let aimMode = false;
  let hoverTile = null;
  let armedTarget = null; // Used on touch devices for 2-tap preview -> confirm
  let activeHint = null;
  let runRecorded = false;
  let currentMode = new URLSearchParams(window.location.search).get('mode') === 'daily' ? 'daily' : 'standard';

  function setBanner(badge, text, tone = 'idle') {
    dom.banner.dataset.tone = tone;
    dom.bannerBadge.textContent = badge;
    dom.bannerText.textContent = text;
  }

  function pickDefaultReadyMech() {
    const ready = game.mechs.find((m) => !m.disabled && !m.acted);
    if (ready) {
      selectedMechId = ready.id;
      aimMode = Boolean(ready.moved);
    } else {
      const alive = game.mechs.find((m) => !m.disabled) || game.mechs[0];
      selectedMechId = alive ? alive.id : 'vanguard';
      aimMode = false;
    }
    armedTarget = null;
  }

  function getSelectedMech() {
    return game.getMech(selectedMechId) || game.mechs[0] || null;
  }

  function computeUiOverlay(renderState) {
    const mech = getSelectedMech();
    const isPlayer = renderState.phase === 'player';
    let reachableTiles = [];
    let attackTargets = [];
    let movePath = [];
    let preview = null;

    if (isPlayer && mech && !mech.disabled && !mech.acted) {
      const validAttacks = game.getValidAttackTargets(mech.id, mech.selectedSkill);
      if (aimMode) {
        attackTargets = validAttacks;
      } else {
        reachableTiles = game.getReachableTiles(mech.id);
        // Also softly show attack targets that currently contain enemies for 1-click quick attacks
        attackTargets = validAttacks.filter((t) => {
          const occ = game.getUnitAt(t.r, t.c);
          return Boolean(occ && occ.kind === 'enemy');
        });
      }

      const activeTarget = armedTarget || hoverTile;
      if (activeTarget) {
        const isAttackHover =
          aimMode
            ? validAttacks.some((t) => t.r === activeTarget.r && t.c === activeTarget.c)
            : attackTargets.some((t) => t.r === activeTarget.r && t.c === activeTarget.c);

        if (isAttackHover) {
          preview = game.previewAttack(mech.id, mech.selectedSkill, activeTarget.r, activeTarget.c);
        } else if (!aimMode && reachableTiles.some((t) => t.r === activeTarget.r && t.c === activeTarget.c)) {
          movePath = game.getMovePath(mech.id, activeTarget.r, activeTarget.c);
        }
      }
    }

    return {
      selectedMechId,
      aimMode,
      hoverTile,
      reachableTiles,
      attackTargets,
      movePath,
      preview,
      hint: activeHint,
    };
  }

  function processEvents(events) {
    renderer.triggerEvents(events);
    for (const ev of events) {
      if (ev.type === 'mech_move') {
        audio.playStep();
      } else if (ev.type === 'mech_undo_move') {
        audio.playUndo();
      } else if (ev.type === 'mech_attack') {
        if (ev.skillId === 'titan_fist') audio.playTitanSlam();
        else if (ev.skillId === 'shock_mortar') audio.playMortarFire();
        else audio.playPulseBeam(ev.skillId === 'pulse_pull');

        if ((ev.pushes || []).some((p) => p.bumpTarget)) audio.playBump();
        if (ev.chasmKills > 0) audio.playChasmKill();
        if (ev.gridSaved > 0) audio.playGridSaved();
      } else if (ev.type === 'enemy_attack') {
        const hitBuilding = (ev.damageEvents || []).some((d) => d.targetKind === 'building' && d.amount > 0);
        if ((ev.damageEvents || []).length > 0) audio.playEnemyHit(hitBuilding);
      } else if (ev.type === 'spawn_blocked') {
        audio.playSpawnBlock();
      } else if (ev.type === 'turn_reset') {
        audio.playResetTurn();
      } else if (ev.type === 'upgrade_applied') {
        audio.playUpgrade();
      } else if (ev.type === 'victory') {
        audio.playVictory();
        celebrate('win');
      } else if (ev.type === 'defeat') {
        audio.playDefeat();
      }
    }
  }

  function renderRecordsStrip() {
    dom.rulesRecords.replaceChildren();
    const cells = [
      ['最高积分', String(career.bestScore)],
      ['最远防区', `${career.bestSector}/4`],
      ['通关胜利', String(career.wins)],
      ['累计击杀', String(career.totalKills)],
    ];
    for (const [label, val] of cells) {
      const box = el('div', 'tb-record-cell');
      box.append(el('span', 'tb-record-label', label), el('strong', 'tb-record-val', val));
      dom.rulesRecords.append(box);
    }
  }

  function openUpgradeModal(renderState) {
    dom.upgradeEyebrow.textContent = `SECTOR ${renderState.sector}/4 SECURED · 防区肃清`;
    dom.upgradeNote.textContent = `「${renderState.sectorName}」防守成功！电力网格自动修复 +1（当前 ${renderState.powerGrid}/${renderState.maxPowerGrid}），机甲全员修复满甲。请选择 1 项战地强化进入第 ${renderState.sector + 1} 防区：`;
    dom.upgradeGrid.replaceChildren();

    for (const choice of renderState.upgradeChoices) {
      const btn = el('button', 'tb-upgrade-choice');
      btn.type = 'button';
      btn.append(
        el('span', 'tb-upgrade-tag', choice.tag),
        el('span', 'tb-upgrade-name', choice.name),
        el('span', 'tb-upgrade-desc', choice.desc)
      );
      btn.addEventListener('click', () => {
        const res = game.chooseUpgrade(choice.id);
        if (res.ok) {
          processEvents(game.consumeEvents());
          activeHint = null;
          pickDefaultReadyMech();
          if (dom.upgradeDialog.open) dom.upgradeDialog.close();
          setBanner('强化就绪', `已装配「${choice.name}（${choice.tag}）」，进入第 ${res.nextSector} 防区！`, 'good');
          syncUi();
        }
      });
      dom.upgradeGrid.append(btn);
    }

    if (!dom.upgradeDialog.open) {
      dom.upgradeDialog.showModal();
    }
  }

  function openSummaryModal(renderState) {
    const victory = renderState.phase === 'victory';
    let isNewBest = false;
    if (!runRecorded) {
      runRecorded = true;
      const recorded = recordRunResult(career, {
        score: renderState.score,
        sector: renderState.sector,
        victory,
        kills: renderState.totalKills,
      });
      career = recorded.career;
      isNewBest = recorded.isNewBest;
      saveCareer(career);
      renderRecordsStrip();
    }

    dom.summaryEyebrow.textContent = victory
      ? 'ALL SECTORS SECURED · 四防区全境肃清'
      : 'POWER GRID OFFLINE · 电力网格崩溃';
    dom.summaryTitle.textContent = victory ? '防线全胜 · 断轨凯旋' : '电网失守 · 战术撤离';

    dom.summaryBadges.replaceChildren();
    if (renderState.mode === 'daily') {
      dom.summaryBadges.append(el('span', 'tb-tag', `✦ 每日种子 ${getDailyKey().slice(-10)}`));
    }
    if (isNewBest) {
      dom.summaryBadges.append(el('span', 'tb-tag tb-tag--kill', '★ 刷新最高分纪录'));
    }
    if (renderState.chasmKills > 0) {
      dom.summaryBadges.append(el('span', 'tb-tag tb-tag--kill', `☠ 裂谷秒杀 ×${renderState.chasmKills}`));
    }
    if (renderState.friendlyFireKills > 0) {
      dom.summaryBadges.append(el('span', 'tb-tag tb-tag--good', `⚡ 友军误伤击杀 ×${renderState.friendlyFireKills}`));
    }
    if (renderState.spawnsBlockedCount > 0) {
      dom.summaryBadges.append(el('span', 'tb-tag', `阻断虫巢 ×${renderState.spawnsBlockedCount}`));
    }

    dom.summaryNote.textContent = victory
      ? `三台黄铜机甲成功击溃领主母虫，以 ${renderState.powerGrid}/${renderState.maxPowerGrid} 剩余电力守住全部 4 座轨道防区！`
      : `在第 ${renderState.sector} 防区（回合 ${renderState.turn}/${renderState.turnsPerSector}）电力网格耗尽。善用「裂谷秒杀」「撞壁 +1」与「友军误伤」可无伤化解危机！`;

    dom.summaryGrid.replaceChildren();
    const metrics = [
      ['最终积分', String(renderState.score)],
      ['抵达防区', `${renderState.sector}/${renderState.totalSectors}`],
      ['击杀异虫', String(renderState.totalKills)],
      ['剩余电力', `${renderState.powerGrid}/${renderState.maxPowerGrid}`],
    ];
    for (const [label, val] of metrics) {
      const box = el('div', 'tb-record-cell');
      box.append(el('span', 'tb-record-label', label), el('strong', 'tb-record-val', val));
      dom.summaryGrid.append(box);
    }

    if (!dom.summaryDialog.open) {
      dom.summaryDialog.showModal();
    }
  }

  function updateIntelCard(renderState, overlay) {
    dom.intelTags.replaceChildren();

    if (overlay.preview && overlay.preview.valid) {
      const p = overlay.preview;
      const skill = SKILL_SPECS[p.skillId];
      dom.intelLabel.textContent = `实时推演 · ${skill.name}`;
      dom.intelThreat.textContent =
        p.directBuildingDamage > 0
          ? `误伤电网 -${p.directBuildingDamage}`
          : p.gridSaved > 0
            ? `挽救电网 +${p.gridSaved}`
            : p.kills > 0
              ? `预计击杀 ×${p.kills}`
              : '位移推演';
      dom.intelThreat.className = `tb-intel-threat tb-mono${p.directBuildingDamage > 0 ? ' is-warn' : ''}`;
      dom.intelBody.textContent = p.summary;

      if (p.chasmKills > 0) dom.intelTags.append(el('span', 'tb-tag tb-tag--kill', `☠ 裂谷秒杀 ×${p.chasmKills}`));
      if (p.bumpCount > 0) dom.intelTags.append(el('span', 'tb-tag tb-tag--kill', `+1 撞击 ×${p.bumpCount}`));
      if (p.savedBuildings.length > 0) {
        dom.intelTags.append(el('span', 'tb-tag tb-tag--good', `✓ 保全建筑 ×${p.savedBuildings.length}`));
      }
      if (p.friendlyFireHits.length > 0) {
        dom.intelTags.append(el('span', 'tb-tag tb-tag--good', `⚡ 友军误伤 ×${p.friendlyFireHits.length}`));
      }
      if (p.directBuildingDamage > 0) {
        dom.intelTags.append(el('span', 'tb-tag tb-tag--warn', `⚠ 会伤及电力中枢`));
      }
      return;
    }

    if (hoverTile) {
      const occ = game.getUnitAt(hoverTile.r, hoverTile.c);
      const tile = renderState.grid[hoverTile.r][hoverTile.c];
      if (occ && occ.kind === 'enemy') {
        const e = renderState.enemies.find((x) => x.id === occ.unit.id);
        const spec = ENEMY_SPECS[occ.unit.type];
        dom.intelLabel.textContent = `敌情侦察 · #${e?.order ?? ''} ${spec.name}`;
        dom.intelThreat.textContent = `HP ${occ.unit.hp}/${occ.unit.maxHp}`;
        dom.intelThreat.className = 'tb-intel-threat tb-mono is-warn';
        dom.intelBody.textContent = spec.desc;
        dom.intelTags.append(
          el('span', 'tb-tag tb-tag--warn', `预告伤害 ${spec.damage}`),
          el('span', 'tb-tag', `移动力 ${spec.moveRange}`)
        );
        return;
      }
      if (tile.terrain === TERRAIN.CHASM) {
        dom.intelLabel.textContent = '地形 · 熔岩裂谷';
        dom.intelThreat.textContent = '秒杀地形';
        dom.intelThreat.className = 'tb-intel-threat tb-mono';
        dom.intelBody.textContent = '深渊熔岩裂隙。将任何异虫（包括领主母虫）推入或拉入此格即可直接秒杀！';
        return;
      }
      if (tile.terrain === TERRAIN.BUILDING) {
        dom.intelLabel.textContent = '地形 · 电力中枢';
        dom.intelThreat.textContent = tile.shielded ? '护盾保护' : `建筑耐久 ${tile.hp}/${tile.maxHp}`;
        dom.intelThreat.className = 'tb-intel-threat tb-mono';
        dom.intelBody.textContent = '为防区提供共享电力网格。受击将扣除电力网格；切勿把异虫撞向电力中枢！';
        return;
      }
      if (tile.terrain === TERRAIN.MOUNTAIN) {
        dom.intelLabel.textContent = '地形 · 黑曜岩壁';
        dom.intelThreat.textContent = tile.hp === 1 ? '已裂开 (1 HP)' : '坚固 (2 HP)';
        dom.intelThreat.className = 'tb-intel-threat tb-mono';
        dom.intelBody.textContent = '不可通行的岩壁。将异虫推撞岩壁会触发额外 +1 撞击伤害，连撞两次岩壁会崩塌为碎石。';
        return;
      }
    }

    // Default battle threat overview
    const dmg = renderState.projectedGridDamage;
    dom.intelLabel.textContent = `防区态势 · ${renderState.sectorName}`;
    dom.intelThreat.textContent = dmg > 0 ? `预警电网 -${dmg}` : '当前电网安全';
    dom.intelThreat.className = `tb-intel-threat tb-mono${dmg > 0 ? ' is-warn' : ''}`;
    dom.intelBody.textContent =
      dmg > 0
        ? `敌方回合预计造成 ${dmg} 点电力损失！用位移、撞击或熔岩裂谷化解红框建筑威胁。`
        : '所有电力中枢目前均未受直接威胁，可积极清理异虫或踩踏虫巢阻断下回合增援！';

    dom.intelTags.append(
      el('span', 'tb-tag', `存活异虫 ${renderState.enemies.length}`),
      el('span', 'tb-tag', `待出土虫巢 ${renderState.spawns.length}`),
      el('span', 'tb-tag tb-tag--good', `累计击杀 ${renderState.totalKills}`)
    );
  }

  let confirmPass = false;
  function syncUi() {
    confirmPass = false;
    dom.endTurnBtn.querySelector('span').textContent = '结束回合';
    dom.endTurnBtn.classList.remove('is-confirming');
    const state = game.getRenderState();
    const overlay = computeUiOverlay(state);

    // Top bar telemetry
    dom.dailyTag.hidden = state.mode !== 'daily';
    dom.modeStandard.classList.toggle('is-active', state.mode === 'standard');
    dom.modeStandard.setAttribute('aria-pressed', String(state.mode === 'standard'));
    dom.modeDaily.classList.toggle('is-active', state.mode === 'daily');
    dom.modeDaily.setAttribute('aria-pressed', String(state.mode === 'daily'));

    dom.sectorName.textContent = `防区 ${state.sector}/${state.totalSectors}`;
    dom.turnVal.textContent = `回合 ${state.turn}/${state.turnsPerSector}`;
    dom.gridVal.textContent = `${state.powerGrid}/${state.maxPowerGrid}`;
    dom.scoreVal.textContent = String(state.score);

    const dangerGrid = state.powerGrid <= 2 || state.projectedGridDamage > 0;
    dom.gridPill.classList.toggle('is-danger', dangerGrid);

    dom.gridPips.replaceChildren();
    const threatenedCount = Math.min(state.powerGrid, state.projectedGridDamage);
    for (let i = 0; i < state.maxPowerGrid; i += 1) {
      const pip = el('span', 'tb-grid-pip');
      if (i < state.powerGrid) {
        if (i >= state.powerGrid - threatenedCount) pip.classList.add('is-threat');
        else pip.classList.add('is-active');
      }
      dom.gridPips.append(pip);
    }

    // Reopen upgrade button visibility
    dom.reopenUpgradeBtn.hidden = !(state.phase === 'upgrade' && !dom.upgradeDialog.open);

    // Mech roster cards
    const readyCount = state.mechs.filter((m) => !m.disabled && !m.acted).length;
    dom.readyCount.textContent = `${readyCount}/3 待命`;
    dom.mechRoster.replaceChildren();

    for (const m of state.mechs) {
      const spec = MECH_SPECS[m.id];
      const btn = el('button', 'tb-mech-card');
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(selectedMechId === m.id));
      if (selectedMechId === m.id) btn.classList.add('is-selected');
      if (m.acted) btn.classList.add('is-acted');
      if (m.disabled) btn.classList.add('is-disabled');

      const keyBadge = el('span', 'tb-mech-key', spec.key);
      const info = el('div', 'tb-mech-info');
      const nameRow = el('div', 'tb-mech-name-row');
      nameRow.append(el('span', '', m.name), el('span', 'tb-mech-role', m.role));

      const statsRow = el('div', 'tb-mech-stats');
      const hpPips = el('span', 'tb-mech-hp-pips');
      for (let i = 0; i < m.maxHp; i += 1) {
        const pip = el('span', `tb-hp-pip${i < m.hp ? ' is-filled' : ''}`);
        hpPips.append(pip);
      }
      statsRow.append(hpPips, el('span', 'tb-mono', `移${m.moveRange}`));
      if (m.shielded) statsRow.append(el('span', '', '◈护盾'));
      if (m.bonusDamage > 0) statsRow.append(el('span', 'tb-mono', `伤+${m.bonusDamage}`));
      info.append(nameRow, statsRow);

      const status = el(
        'span',
        `tb-mech-status ${m.disabled ? 'is-down' : m.acted ? 'is-done' : 'is-ready'}`,
        m.disabled ? '瘫痪' : m.acted ? '已开火' : m.moved ? '待开火' : '待命'
      );

      btn.append(keyBadge, info, status);
      btn.addEventListener('click', () => {
        activeHint = null;
        selectedMechId = m.id;
        aimMode = Boolean(m.moved && !m.acted);
        armedTarget = null;
        audio.playSelect();
        syncUi();
      });
      dom.mechRoster.append(btn);
    }

    // Weapon & stance panel
    const selMech = getSelectedMech();
    if (selMech) {
      const mSpec = MECH_SPECS[selMech.id];
      const activeSkillSpec = SKILL_SPECS[selMech.selectedSkill];
      const dmg = activeSkillSpec.baseDamage + (selMech.bonusDamage || 0);
      dom.weaponTitle.textContent = `${activeSkillSpec.name} · ${dmg} 伤`;
      dom.weaponDesc.textContent = activeSkillSpec.shortDesc;

      dom.stanceMove.classList.toggle('is-active', !aimMode);
      dom.stanceMove.setAttribute('aria-pressed', String(!aimMode));
      dom.stanceAim.classList.toggle('is-active', aimMode);
      dom.stanceAim.setAttribute('aria-pressed', String(aimMode));
      dom.stanceMove.disabled = selMech.acted || selMech.disabled || state.phase !== 'player';
      dom.stanceAim.disabled = selMech.acted || selMech.disabled || state.phase !== 'player';

      dom.skillList.replaceChildren();
      for (const sId of mSpec.skills) {
        const sSpec = SKILL_SPECS[sId];
        const sBtn = el('button', `tb-skill-btn${selMech.selectedSkill === sId ? ' is-active' : ''}`, sSpec.name);
        sBtn.type = 'button';
        sBtn.disabled = selMech.acted || selMech.disabled || state.phase !== 'player';
        sBtn.addEventListener('click', () => {
          activeHint = null;
          game.setMechSkill(selMech.id, sId);
          aimMode = true;
          armedTarget = null;
          audio.playSelect();
          setBanner('武器锁定', `${selMech.name} 已切换「${sSpec.name}」，点击金色目标格发射。`, 'idle');
          syncUi();
        });
        dom.skillList.append(sBtn);
      }
    }

    // Action buttons
    dom.undoMoveBtn.disabled =
      state.phase !== 'player' || !selMech || !selMech.moved || selMech.acted || selMech.disabled;
    dom.resetTurnBtn.disabled = state.phase !== 'player' || state.resetCharges <= 0;
    dom.resetLabel.textContent = `↺ 回溯回合 (${state.resetCharges})`;
    dom.hintBtn.querySelector('span').textContent = !activeHint ? '✦ 战术推荐'
      : armedTarget ? '确认开火' : '采纳移动';
    dom.hintBtn.disabled = state.phase !== 'player' || readyCount === 0;
    dom.endTurnBtn.disabled = state.phase !== 'player';
    dom.endTurnBtn.classList.toggle('is-pulse', state.phase === 'player' && readyCount === 0);

    updateIntelCard(state, overlay);
  }

  function startNewCampaign(mode = currentMode) {
    currentMode = mode === 'daily' ? 'daily' : 'standard';
    runRecorded = false;
    activeHint = null;
    armedTarget = null;
    hoverTile = null;
    if (dom.upgradeDialog.open) dom.upgradeDialog.close();
    if (dom.summaryDialog.open) dom.summaryDialog.close();

    game.start({ mode: currentMode });
    processEvents(game.consumeEvents());
    pickDefaultReadyMech();
    setBanner(
      currentMode === 'daily' ? '每日推演' : '防区 1/4',
      '敌军攻击意图已 100% 标红！点击蓝色格移动，再点击金色目标格推撞或推入熔岩裂谷。',
      'idle'
    );
    syncUi();
  }

  function handleExecuteAttack(mech, targetR, targetC) {
    const res = game.executeAttack(mech.id, mech.selectedSkill, targetR, targetC);
    if (!res.ok) return;
    activeHint = null;
    armedTarget = null;
    processEvents(game.consumeEvents());

    const p = res.preview;
    const tone = p.directBuildingDamage > 0 ? 'warn' : p.gridSaved > 0 || p.kills > 0 ? 'good' : 'idle';
    setBanner('打击完成', `${mech.name} 施放「${SKILL_SPECS[p.skillId].name}」：${p.summary}`, tone);

    if (game.phase === 'defeat') {
      syncUi();
      openSummaryModal(game.getRenderState());
      return;
    }

    pickDefaultReadyMech();
    syncUi();
  }

  function handleEndTurn() {
    if (game.phase !== 'player') return;
    const preview = game.getRenderState();
    const ready = preview.mechs.filter(m => !m.disabled && !m.acted).length;
    if (ready && !confirmPass) {
      const loss = Math.min(preview.powerGrid, preview.projectedGridDamage);
      setBanner('还有 ' + ready + ' 台待命', '预计电网 -' + loss + '，再次结束将跳过待命机甲。', 'warn');
      dom.endTurnBtn.querySelector('span').textContent = '确认跳过';
      dom.endTurnBtn.classList.add('is-confirming');
      confirmPass = true;
      return;
    }
    activeHint = null;
    armedTarget = null;
    const res = game.endTurn();
    if (!res.ok) return;
    processEvents(game.consumeEvents());

    const state = game.getRenderState();
    if (state.phase === 'victory' || state.phase === 'defeat') {
      setBanner(
        state.phase === 'victory' ? '战役胜利' : '电网崩溃',
        state.phase === 'victory' ? '4 座防区全部肃清，断轨行动完美收官！' : '电力网格耗尽，查看终盘战报或重新部署。',
        state.phase === 'victory' ? 'good' : 'warn'
      );
      syncUi();
      openSummaryModal(state);
      return;
    }

    if (state.phase === 'upgrade') {
      setBanner('防区肃清', `防区 ${state.sector} 守卫成功！电力网格修复 +1，请选择强化模块。`, 'good');
      syncUi();
      openUpgradeModal(state);
      return;
    }

    pickDefaultReadyMech();
    const { phaseLog } = res;
    if (phaseLog.friendlyFireHits.length > 0) {
      setBanner('友军误伤!', `异虫自相残杀 ×${phaseLog.friendlyFireHits.length}！进入回合 ${state.turn}/${state.turnsPerSector}。`, 'good');
    } else if (phaseLog.gridDamage > 0) {
      setBanner('电网受损', `敌方回合造成 ${phaseLog.gridDamage} 点电力损失，当前剩余 ${state.powerGrid}/${state.maxPowerGrid}！`, 'warn');
    } else if (phaseLog.spawnsBlocked.length > 0) {
      setBanner('阻断增援', `成功压制 ${phaseLog.spawnsBlocked.length} 处虫巢！进入回合 ${state.turn}/${state.turnsPerSector}。`, 'good');
    } else {
      setBanner(`回合 ${state.turn}/${state.turnsPerSector}`, '敌军已锁定新一轮攻击预警，请指挥三台机甲破局！', 'idle');
    }
    syncUi();
  }

  function handleHint() {
    if (game.phase !== 'player') return;
    if (activeHint) {
      const { mechId, moveTo, target, preview } = activeHint;
      const mech = game.getMech(mechId);
      if (armedTarget && target) {
        handleExecuteAttack(mech, target.r, target.c);
        return;
      }
      const moved = game.moveMech(mechId, moveTo.r, moveTo.c);
      if (moved.ok) {
        processEvents(game.consumeEvents());
        aimMode = Boolean(target);
        armedTarget = target;
        if (target) {
          setBanner('瞄准就绪', preview.summary + ' · 确认开火或撤销移动', 'hint');
        } else {
          activeHint = null;
          setBanner('阻断增援', '保持站位至回合结束即可压制虫巢。', 'good');
        }
        syncUi();
        return;
      }
      activeHint = null;
    }
    const hint = game.findBestTacticalAction();
    if (!hint.found) {
      setBanner('战术推演', '当前暂无更优打击，可直接点击「结束回合 (E)」推进战局。', 'idle');
      activeHint = null;
      syncUi();
      return;
    }
    activeHint = hint;
    selectedMechId = hint.mechId;
    game.setMechSkill(hint.mechId, hint.skillId);
    const mech = getSelectedMech();
    const inPosition = mech.r === hint.moveTo.r && mech.c === hint.moveTo.c;
    armedTarget = inPosition ? hint.target : null;
    aimMode = Boolean(armedTarget);
    if (inPosition && !hint.target) activeHint = null;
    audio.playHint();
    setBanner('战术推荐', hint.reason, 'hint');
    syncUi();
  }

  function getCanvasTileFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    return renderer.pixelToTile(px, py);
  }

  canvas.addEventListener('pointermove', (event) => {
    const tile = getCanvasTileFromEvent(event);
    const changed =
      (tile?.r ?? -1) !== (hoverTile?.r ?? -1) || (tile?.c ?? -1) !== (hoverTile?.c ?? -1);
    if (changed) {
      hoverTile = tile;
      syncUi();
    }
  });

  canvas.addEventListener('pointerleave', () => {
    if (hoverTile) {
      hoverTile = null;
      syncUi();
    }
  });

  canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (game.phase !== 'player') return;
    if (aimMode || activeHint) {
      activeHint = null;
      aimMode = false;
      armedTarget = null;
      syncUi();
    } else {
      const mech = getSelectedMech();
      if (mech && mech.moved && !mech.acted) {
        const u = game.undoMove(mech.id);
        if (u.ok) {
          processEvents(game.consumeEvents());
          setBanner('已撤销移动', `${mech.name} 返回本回合初始站位。`, 'idle');
          syncUi();
        }
      }
    }
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button === 2) return;
    if (game.phase !== 'player') return;
    const tile = getCanvasTileFromEvent(event);
    if (!tile) return;
    hoverTile = tile;

    const mech = getSelectedMech();
    const isTouch = event.pointerType === 'touch';
    const occ = game.getUnitAt(tile.r, tile.c);

    // 1) Clicking an allied mech selects it (unless we are deliberately aiming at an empty/ally tile with mortar/etc.)
    if (occ && occ.kind === 'mech' && (!aimMode || occ.unit.id === selectedMechId)) {
      activeHint = null;
      selectedMechId = occ.unit.id;
      aimMode = Boolean(occ.unit.moved && !occ.unit.acted);
      armedTarget = null;
      audio.playSelect();
      setBanner('已选中机甲', `${occ.unit.name}（${occ.unit.role}）· 移动力 ${occ.unit.moveRange} 格`, 'idle');
      syncUi();
      return;
    }

    if (!mech || mech.disabled || mech.acted) return;

    const validAttacks = game.getValidAttackTargets(mech.id, mech.selectedSkill);
    const isValidAttackTile = validAttacks.some((t) => t.r === tile.r && t.c === tile.c);
    const isEnemyTile = Boolean(occ && occ.kind === 'enemy');

    // 2) Attack execution (in aimMode for any valid target, OR quick-attack directly onto an enemy in range)
    if (isValidAttackTile && (aimMode || isEnemyTile)) {
      if (isTouch) {
        if (armedTarget && armedTarget.r === tile.r && armedTarget.c === tile.c) {
          handleExecuteAttack(mech, tile.r, tile.c);
        } else {
          activeHint = null;
          aimMode = true;
          armedTarget = { r: tile.r, c: tile.c };
          const p = game.previewAttack(mech.id, mech.selectedSkill, tile.r, tile.c);
          audio.playSelect();
          setBanner('再次点击确认', p.valid ? `${p.summary}（再次点按该格发射）` : '再次点按确认发射', 'hint');
          syncUi();
        }
      } else {
        handleExecuteAttack(mech, tile.r, tile.c);
      }
      return;
    }

    // 3) Movement onto a reachable tile
    const reachable = game.getReachableTiles(mech.id);
    if (!aimMode && reachable.some((t) => t.r === tile.r && t.c === tile.c)) {
      if (activeHint && activeHint.moveTo.r === tile.r && activeHint.moveTo.c === tile.c) {
        handleHint();
        return;
      }
      const moved = game.moveMech(mech.id, tile.r, tile.c);
      if (moved.ok && !moved.unchanged) {
        activeHint = null;
        processEvents(game.consumeEvents());
        aimMode = true;
        armedTarget = null;
        setBanner('机动就位', `${mech.name} 机动完成，已切换瞄准状态（按 U 可随时撤销移动）。`, 'idle');
        syncUi();
      }
      return;
    }

    // Clicking elsewhere cancels the pending action.
    if (aimMode || activeHint) {
      activeHint = null;
      aimMode = false;
      armedTarget = null;
      syncUi();
    }
  });

  // UI Button Bindings
  dom.modeStandard.addEventListener('click', () => startNewCampaign('standard'));
  dom.modeDaily.addEventListener('click', () => startNewCampaign('daily'));
  dom.restartBtn.addEventListener('click', () => startNewCampaign(currentMode));
  dom.rulesBtn.addEventListener('click', () => {
    renderRecordsStrip();
    dom.rulesDialog.showModal();
  });
  dom.muteBtn.addEventListener('click', () => {
    const next = !audio.isMuted();
    audio.setMuted(next);
    dom.muteBtn.setAttribute('aria-pressed', String(next));
    dom.muteBtn.textContent = next ? '✕' : '♪';
  });

  dom.stanceMove.addEventListener('click', () => {
    activeHint = null;
    aimMode = false;
    armedTarget = null;
    audio.playSelect();
    syncUi();
  });

  dom.stanceAim.addEventListener('click', () => {
    activeHint = null;
    aimMode = true;
    armedTarget = null;
    audio.playSelect();
    syncUi();
  });

  dom.undoMoveBtn.addEventListener('click', () => {
    activeHint = null;
    const mech = getSelectedMech();
    if (!mech) return;
    const res = game.undoMove(mech.id);
    if (res.ok) {
      processEvents(game.consumeEvents());
      aimMode = false;
      armedTarget = null;
      setBanner('撤销移动', `${mech.name} 已返回本回合起始位置。`, 'idle');
      syncUi();
    }
  });

  dom.resetTurnBtn.addEventListener('click', () => {
    const res = game.resetTurn();
    if (res.ok) {
      processEvents(game.consumeEvents());
      activeHint = null;
      pickDefaultReadyMech();
      setBanner('时光回溯', '已回溯至本回合起始状态！（本场防区战回溯次数已耗尽）', 'hint');
      syncUi();
    }
  });

  dom.hintBtn.addEventListener('click', handleHint);
  dom.endTurnBtn.addEventListener('click', handleEndTurn);

  dom.reopenUpgradeBtn.addEventListener('click', () => {
    if (game.phase === 'upgrade') openUpgradeModal(game.getRenderState());
  });
  dom.upgradeDialog.addEventListener('close', () => syncUi());

  dom.summaryRetryBtn.addEventListener('click', () => startNewCampaign(currentMode));
  dom.summaryDailyBtn.addEventListener('click', () => startNewCampaign('daily'));

  // Keyboard shortcuts: 1/2/3, Q/Space, U, H, Z, E, R, M, ?
  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const anyDialogOpen = dom.rulesDialog.open || dom.upgradeDialog.open || dom.summaryDialog.open;
    if (anyDialogOpen) return;

    const key = event.key.toLowerCase();
    if (key === '1' || key === '2' || key === '3') {
      const idx = Number(key) - 1;
      const targetMech = game.mechs[idx];
      if (targetMech) {
        activeHint = null;
        selectedMechId = targetMech.id;
        aimMode = Boolean(targetMech.moved && !targetMech.acted);
        armedTarget = null;
        audio.playSelect();
        syncUi();
      }
    } else if (key === 'q' || key === ' ') {
      event.preventDefault();
      const mech = getSelectedMech();
      if (!mech || mech.acted || mech.disabled) return;
      activeHint = null;
      const skills = MECH_SPECS[mech.id].skills;
      if (aimMode && skills.length > 1) {
        const nextIdx = (skills.indexOf(mech.selectedSkill) + 1) % skills.length;
        game.setMechSkill(mech.id, skills[nextIdx]);
      } else {
        aimMode = !aimMode;
      }
      armedTarget = null;
      audio.playSelect();
      syncUi();
    } else if (key === 'u' || key === 'backspace') {
      const mech = getSelectedMech();
      if (mech && mech.moved && !mech.acted) {
        event.preventDefault();
        dom.undoMoveBtn.click();
      }
    } else if (key === 'h') {
      if (!event.repeat) handleHint();
    } else if (key === 'z') {
      dom.resetTurnBtn.click();
    } else if (key === 'e') {
      if (!event.repeat) handleEndTurn();
    } else if (key === 'r') {
      startNewCampaign(currentMode);
    } else if (key === 'm') {
      dom.muteBtn.click();
    } else if (event.key === '?') {
      dom.rulesBtn.click();
    }
  });

  // Responsive canvas sizing + 60fps diorama animation loop
  function resizeCanvas() {
    const rect = canvasWrap.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1);
    }
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => resizeCanvas());
    ro.observe(canvasWrap);
  }
  window.addEventListener('resize', resizeCanvas);

  let lastTs = 0;
  function frame(ts) {
    const dt = lastTs ? (ts - lastTs) / 1000 : 0.016;
    lastTs = ts;
    renderer.step(dt);
    const state = game.getRenderState();
    const overlay = computeUiOverlay(state);
    renderer.render(state, overlay);
    window.requestAnimationFrame(frame);
  }

  // Register Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  renderRecordsStrip();
  resizeCanvas();
  startNewCampaign(currentMode);
  window.requestAnimationFrame(frame);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
