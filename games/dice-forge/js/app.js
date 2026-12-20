import { gameStorage } from '../../../shared/game-storage.js';
import { celebrate } from '../../../shared/celebrate.js';
import { ArenaStage } from './arena-stage.js';
/**
 * 骰刃地牢 · DICEFORGE — UI 控制器、Canvas 2D 动态祭坛舞台、触控/拖拽与快捷键系统
 * 全部采用纯 DOM API 与 replaceChildren 渲染，Node 导入安全。
 */

import {
  HEROES,
  MAX_ACTIVE_SKILLS,
  RELICS,
  SKILLS,
  SLOT_RULES,
  STORAGE_KEY,
  getSkillSpec,
} from './data.js';
import { DiceForgeRun, getDailyKey } from './engine.js';
import { DiceForgeAudio } from './audio.js';

const PIP_LAYOUTS = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export function loadCareer() {
  const fallback = { bestFloor: 0, wins: 0, bestDamage: 0, daily: {} };
  const storage = gameStorage();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      bestFloor: Number(parsed.bestFloor) || 0,
      wins: Number(parsed.wins) || 0,
      bestDamage: Number(parsed.bestDamage) || 0,
      daily: parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : {},
    };
  } catch {
    return fallback;
  }
}

export function saveCareer(career) {
  const storage = gameStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(career));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * 构建 3×3 点数矩阵 DOM 节点（零 innerHTML）
 */
function buildPipsElement(value) {
  const grid = document.createElement('span');
  grid.className = 'df-pips';
  grid.setAttribute('aria-hidden', 'true');
  const active = new Set(PIP_LAYOUTS[value] || PIP_LAYOUTS[1]);
  for (let i = 0; i < 9; i++) {
    const cell = document.createElement('span');
    if (active.has(i)) {
      cell.className = 'df-pip';
    }
    grid.appendChild(cell);
  }
  return grid;
}

/**
 * 主前端控制器
 */
class DiceForgeApp {
  constructor() {
    this.run = new DiceForgeRun();
    this.audio = new DiceForgeAudio();
    this.career = loadCareer();

    this.selectedHeroId = 'ironclad';
    this.selectedMode = this._detectInitialMode();
    this.selectedDieId = null;
    this.hoverSkillIndex = null;
    this.recommendation = null;
    this.pendingReplaceSkillId = null;
    this.toastTimer = null;
    this.rollAnimTick = 0;

    // Pointer drag state
    this.drag = {
      active: false,
      moved: false,
      dieId: null,
      pointerId: null,
      startX: 0,
      startY: 0,
      overSkillIndex: null,
    };

    this._cacheDom();
    this.stage = new ArenaStage(this.el.canvas);
    this._bindEvents();
    this._renderTitleModal();
    this.stage.start();
    this._registerServiceWorker();
  }

  _detectInitialMode() {
    if (typeof window === 'undefined') return 'classic';
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'daily' ? 'daily' : 'classic';
  }

  _cacheDom() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      actLabel: $('df-act-label'),
      floorLabel: $('df-floor-label'),
      modeBadge: $('df-mode-badge'),
      relicsStrip: $('df-relics-strip'),
      menuBtn: $('df-menu-btn'),
      hintBtn: $('df-hint-btn'),
      helpBtn: $('df-help-btn'),
      muteBtn: $('df-mute-btn'),

      canvas: $('df-stage-canvas'),
      intentBanner: $('df-intent-banner'),
      intentText: $('df-intent-text'),
      toast: $('df-toast'),

      heroName: $('df-hero-name'),
      turnPill: $('df-turn-pill'),
      heroHpText: $('df-hero-hp-text'),
      heroHpBar: $('df-hero-hp-bar'),
      heroStatuses: $('df-hero-statuses'),

      enemyName: $('df-enemy-name'),
      enemySub: $('df-enemy-sub'),
      enemyHpText: $('df-enemy-hp-text'),
      enemyHpBar: $('df-enemy-hp-bar'),
      enemyStatuses: $('df-enemy-statuses'),

      selectionHint: $('df-selection-hint'),
      buffStrip: $('df-buff-strip'),
      skillGrid: $('df-skill-grid'),

      diceCount: $('df-dice-count'),
      diceTray: $('df-dice-tray'),
      limitBtn: $('df-limit-btn'),
      limitFill: $('df-limit-fill'),
      limitName: $('df-limit-name'),
      limitStatus: $('df-limit-status'),
      endBtn: $('df-end-btn'),
      endBtnTitle: $('df-end-btn-title'),
      endBtnSub: $('df-end-btn-sub'),
      dragGhost: $('df-drag-ghost'),

      // Overlays
      titleOverlay: $('df-title-overlay'),
      modeClassic: $('df-mode-classic'),
      modeDaily: $('df-mode-daily'),
      dailySeedLabel: $('df-daily-seed-label'),
      heroGrid: $('df-hero-grid'),
      careerStrip: $('df-career-strip'),
      startBtn: $('df-start-btn'),

      rewardOverlay: $('df-reward-overlay'),
      rewardEyebrow: $('df-reward-eyebrow'),
      rewardTitle: $('df-reward-title'),
      rewardDesc: $('df-reward-desc'),
      rewardGrid: $('df-reward-grid'),
      replacePanel: $('df-replace-panel'),
      replaceTitle: $('df-replace-title'),
      replaceGrid: $('df-replace-grid'),
      rewardVitalityBtn: $('df-reward-vitality-btn'),
      rewardSkipBtn: $('df-reward-skip-btn'),

      campfireOverlay: $('df-campfire-overlay'),
      campfireDesc: $('df-campfire-desc'),
      campRestBtn: $('df-camp-rest-btn'),
      campRestDesc: $('df-camp-rest-desc'),
      forgeList: $('df-forge-list'),

      endOverlay: $('df-end-overlay'),
      endEyebrow: $('df-end-eyebrow'),
      endTitle: $('df-end-title'),
      endDesc: $('df-end-desc'),
      summaryGrid: $('df-summary-grid'),
      retryBtn: $('df-retry-btn'),
      changeHeroBtn: $('df-change-hero-btn'),

      helpOverlay: $('df-help-overlay'),
      helpCloseBtn: $('df-help-close-btn'),
      helpOkBtn: $('df-help-ok-btn'),
    };
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.stage.resize());

    // Title controls
    this.el.modeClassic.addEventListener('click', () => {
      this.audio.select();
      this.selectedMode = 'classic';
      this._renderTitleModal();
    });
    this.el.modeDaily.addEventListener('click', () => {
      this.audio.select();
      this.selectedMode = 'daily';
      this._renderTitleModal();
    });
    this.el.startBtn.addEventListener('click', () => this.startNewRun());

    // Header actions
    this.el.menuBtn.addEventListener('click', () => {
      this.audio.select();
      this._renderTitleModal();
      this.el.titleOverlay.hidden = false;
    });
    this.el.hintBtn.addEventListener('click', () => this.triggerRecommendation());
    this.el.helpBtn.addEventListener('click', () => {
      this.audio.select();
      this.el.helpOverlay.hidden = false;
    });
    this.el.helpCloseBtn.addEventListener('click', () => {
      this.el.helpOverlay.hidden = true;
    });
    this.el.helpOkBtn.addEventListener('click', () => {
      this.el.helpOverlay.hidden = true;
    });
    this.el.muteBtn.addEventListener('click', () => {
      const muted = this.audio.toggleMute();
      this.el.muteBtn.setAttribute('aria-pressed', String(muted));
      this.el.muteBtn.textContent = muted ? '✕' : '♪';
      this.showToast(muted ? '音效已静音' : '音效已开启');
    });

    // Combat actions
    this.el.limitBtn.addEventListener('click', () => this.handleLimitBreak());
    this.el.endBtn.addEventListener('click', () => this.handleEndTurn());

    // Reward actions
    this.el.rewardVitalityBtn.addEventListener('click', () => this.handlePickSkill('vitality'));
    this.el.rewardSkipBtn.addEventListener('click', () => {
      if (!this.run.skillDraftDone) {
        this.handlePickSkill(null);
      } else if (!this.run.relicDraftDone) {
        this.handlePickRelic(null);
      }
    });

    // Campfire rest
    this.el.campRestBtn.addEventListener('click', () => {
      const res = this.run.campfireRest();
      if (res.ok) {
        this.audio.campfire();
        this.showToast(`🔥 篝火休整，回复 ${res.healed} 点生命！`);
        this._syncAfterTransition();
      }
    });

    // End modal actions
    this.el.retryBtn.addEventListener('click', () => this.startNewRun());
    this.el.changeHeroBtn.addEventListener('click', () => {
      this.audio.select();
      this.el.endOverlay.hidden = true;
      this._renderTitleModal();
      this.el.titleOverlay.hidden = false;
    });

    // Global Pointer Move / Up for smooth touch & desktop drag-and-drop
    window.addEventListener('pointermove', (e) => this._onPointerMove(e));
    window.addEventListener('pointerup', (e) => this._onPointerUp(e));
    window.addEventListener('pointercancel', e => {
      if (e.pointerId === this.drag.pointerId) this._cancelDrag();
    });
    window.addEventListener('blur', () => this._cancelDrag());

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => this._onKeyDown(e));
  }

  _onKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();

    if (key === 'm') {
      this.el.muteBtn.click();
      return;
    }
    if (key === '?' || (e.shiftKey && e.key === '/')) {
      this.el.helpOverlay.hidden = !this.el.helpOverlay.hidden;
      return;
    }
    if (key === 'escape') {
      if (!this.el.helpOverlay.hidden) {
        this.el.helpOverlay.hidden = true;
        return;
      }
      if (this.selectedDieId !== null) {
        this.selectedDieId = null;
        this.recommendation = null;
        this._renderCombat();
      }
      return;
    }

    // Only process combat shortcuts when no overlay is open
    const modalOpen =
      !this.el.titleOverlay.hidden ||
      !this.el.rewardOverlay.hidden ||
      !this.el.campfireOverlay.hidden ||
      !this.el.endOverlay.hidden ||
      !this.el.helpOverlay.hidden;
    if (modalOpen || this.run.phase !== 'combat') return;

    if (key >= '1' && key <= '6') {
      const idx = Number(key) - 1;
      const die = this.run.dice[idx];
      if (die) {
        e.preventDefault();
        this._handleDieClick(die.id);
      }
      return;
    }
    if (key === 'h') {
      e.preventDefault();
      this.triggerRecommendation();
      return;
    }
    if (key === 'l') {
      e.preventDefault();
      this.handleLimitBreak();
      return;
    }
    if (key === 'e' || (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON')) {
      e.preventDefault();
      this.handleEndTurn();
    }
  }

  showToast(message, durationMs = 2600) {
    this.el.toast.textContent = message;
    this.el.toast.hidden = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.el.toast.hidden = true;
    }, durationMs);
  }

  _updateCareer(isVictory = false) {
    let changed = false;
    if (this.run.floor > this.career.bestFloor) {
      this.career.bestFloor = this.run.floor;
      changed = true;
    }
    if (this.run.stats.bestSingleHit > this.career.bestDamage) {
      this.career.bestDamage = this.run.stats.bestSingleHit;
      changed = true;
    }
    if (isVictory) {
      this.career.wins += 1;
      changed = true;
    }
    if (this.run.mode === 'daily' && this.run.dailyKey) {
      const prev = this.career.daily[this.run.dailyKey] || { cleared: false, bestFloor: 0 };
      const nextBest = Math.max(prev.bestFloor || 0, this.run.floor);
      const nextCleared = Boolean(prev.cleared || isVictory);
      if (nextBest !== prev.bestFloor || nextCleared !== prev.cleared) {
        this.career.daily[this.run.dailyKey] = { cleared: nextCleared, bestFloor: nextBest };
        changed = true;
      }
    }
    if (changed) saveCareer(this.career);
  }

  startNewRun() {
    this.audio.unlock();
    this.selectedDieId = null;
    this.recommendation = null;
    this.pendingReplaceSkillId = null;
    this.rollAnimTick += 1;

    this.run.start({
      heroId: this.selectedHeroId,
      mode: this.selectedMode,
    });

    this.el.titleOverlay.hidden = true;
    this.el.endOverlay.hidden = true;
    this.el.rewardOverlay.hidden = true;
    this.el.campfireOverlay.hidden = true;

    this.audio.roll(this.run.dice.length);
    this.showToast(`踏入黑曜地牢！遭遇 ${this.run.enemy.name}`);
    this._renderAll();
  }

  _syncAfterTransition() {
    this.selectedDieId = null;
    this.recommendation = null;
    this.pendingReplaceSkillId = null;
    this.rollAnimTick += 1;
    this._updateCareer(this.run.phase === 'victory');

    if (this.run.phase === 'combat') {
      this.audio.roll(this.run.dice.length);
    } else if (this.run.phase === 'victory') {
      this.audio.victory();
      this.stage.spawnConfetti();
      celebrate('win');
    } else if (this.run.phase === 'gameover') {
      this.audio.defeat();
    }
    this._renderAll();
  }

  _applyCombatEvents(events = []) {
    let playedSound = false;
    for (const ev of events) {
      if (ev.type === 'damage') {
        this.stage.spawnVfx(ev.target, ev.vfx || 'slash');
        this.stage.spawnFloater(
          ev.target,
          `-${ev.amount}!`,
          ev.vfx === 'poison' ? '#2dd4bf' : ev.vfx === 'fire' ? '#fb923c' : '#f6ce7c',
          ev.amount >= 14
        );
        if (ev.amount >= 12) this.stage.triggerShake(10);
        else this.stage.triggerShake(5);

        if (!playedSound) {
          if (ev.vfx === 'heavy') this.audio.heavy();
          else if (ev.vfx === 'fire') this.audio.fire();
          else if (ev.vfx === 'poison') this.audio.poison();
          else this.audio.slash();
          playedSound = true;
        }
      } else if (ev.type === 'armor') {
        this.stage.spawnVfx(ev.target, 'shield');
        this.stage.spawnFloater(ev.target, `+${ev.amount} 护甲`, '#38bdf8', false);
        if (!playedSound) {
          this.audio.shield();
          playedSound = true;
        }
      } else if (ev.type === 'heal') {
        this.stage.spawnFloater('player', `+${ev.amount} 生命`, '#2dd4bf', false);
      } else if (ev.type === 'status') {
        if (ev.status === 'burn') {
          this.stage.spawnFloater(ev.target, `🔥+${ev.amount}`, '#fb923c', false);
          if (!playedSound) {
            this.audio.fire();
            playedSound = true;
          }
        } else if (ev.status === 'poison') {
          this.stage.spawnFloater(ev.target, `☠+${ev.amount}`, '#2dd4bf', false);
          if (!playedSound) {
            this.audio.poison();
            playedSound = true;
          }
        } else if (ev.status === 'frost') {
          this.stage.spawnVfx(ev.target, 'frost');
          this.stage.spawnFloater(ev.target, `❄+${ev.amount}`, '#bae6fd', false);
          if (!playedSound) {
            this.audio.frost();
            playedSound = true;
          }
        } else if (ev.status === 'lock') {
          this.stage.spawnFloater('player', `⛓ 锁骰 ${ev.amount}`, '#f43f5e', false);
        }
      } else if (ev.type === 'dot') {
        this.stage.spawnVfx(ev.target, ev.status === 'burn' ? 'fire' : 'poison');
        this.stage.spawnFloater(
          ev.target,
          `${ev.status === 'burn' ? '灼烧' : '剧毒'} -${ev.amount}`,
          ev.status === 'burn' ? '#fb923c' : '#2dd4bf',
          false
        );
      } else if (ev.type === 'enemy_attack') {
        const blockedAll = ev.hpLost === 0 && ev.blocked > 0;
        this.audio.enemyHit(blockedAll);
        this.stage.spawnVfx('player', blockedAll ? 'shield' : 'heavy');
        this.stage.triggerShake(blockedAll ? 4 : 11);
        this.stage.spawnFloater(
          'player',
          blockedAll ? `格挡 ${ev.blocked}!` : `-${ev.hpLost}`,
          blockedAll ? '#38bdf8' : '#f43f5e',
          ev.hpLost >= 10
        );
      } else if (ev.type === 'boss_phase2') {
        this.stage.triggerShake(14);
        this.stage.spawnVfx('enemy', 'fire');
        this.showToast(`🔥 ${ev.text}`, 3600);
      } else if (ev.type === 'limit_break') {
        this.audio.limitBreak();
        this.stage.spawnVfx('player', 'limit');
        this.stage.triggerShake(10);
        playedSound = true;
      } else if (ev.type === 'unlock_die') {
        this.audio.unlockChain();
        playedSound = true;
      } else if (ev.type === 'spawn_die' && !playedSound) {
        this.audio.slot();
        playedSound = true;
      }
    }
  }

  _handleDieClick(dieId) {
    if (this.suppressNextDieClick) {
      this.suppressNextDieClick = false;
      return;
    }
    const die = this.run.dice.find((d) => d.id === dieId);
    if (!die) return;

    // Locked die interaction
    if (die.locked) {
      if (this.selectedDieId !== null && this.selectedDieId !== dieId) {
        const res = this.run.unlockDie(dieId, this.selectedDieId);
        if (res.ok) {
          this.selectedDieId = dieId;
          this.recommendation = null;
          this._applyCombatEvents(res.events);
          this.showToast(res.summary);
          this._renderCombat();
        } else {
          this.showToast(res.reason);
        }
        return;
      }
      // Direct click on locked die pays 3 HP to break chain
      const res = this.run.unlockDie(dieId, null);
      if (res.ok) {
        this.selectedDieId = dieId;
        this.recommendation = null;
        this._applyCombatEvents(res.events);
        this.showToast(res.summary);
        this._renderCombat();
      } else {
        this.showToast(`${res.reason}（可先选中一颗普通骰再点击锁定骰破锁）`);
      }
      return;
    }

    this.audio.select();
    this.selectedDieId = this.selectedDieId === dieId ? null : dieId;
    this.recommendation = null;
    this._renderCombat();
  }

  _handleSkillClick(skillIndex) {
    if (this.run.phase !== 'combat') return;

    // If user clicked the recommended skill without selecting the die yet, auto-use recommended die!
    let targetDieId = this.selectedDieId;
    if (
      targetDieId === null &&
      this.recommendation?.type === 'slot' &&
      this.recommendation.skillIndex === skillIndex
    ) {
      targetDieId = this.recommendation.dieId;
    }

    if (targetDieId === null) {
      // Friendly auto-pick if exactly 1 unlocked die is compatible with this card!
      const compatible = this.run.dice.filter((d) => this.run.canSlotDie(d.id, skillIndex).ok);
      if (compatible.length === 1) {
        targetDieId = compatible[0].id;
      } else {
        this.showToast('请先点击下方一颗黄铜骰，或直接将骰子拖入该技能槽');
        return;
      }
    }

    this._executeSlot(targetDieId, skillIndex);
  }

  _executeSlot(dieId, skillIndex) {
    const check = this.run.canSlotDie(dieId, skillIndex);
    if (!check.ok) {
      this.showToast(`无法投入：${check.reason}`);
      return;
    }

    this.audio.slot();
    const res = this.run.useDieOnSkill(dieId, skillIndex);
    if (!res.ok) {
      this.showToast(res.reason || '投入失败');
      return;
    }

    this.selectedDieId = null;
    this.recommendation = null;
    this._applyCombatEvents(res.events);
    this.showToast(res.summary);
    this._updateCareer(this.run.phase === 'victory');

    if (this.run.phase === 'victory') {
      this.audio.victory();
      this.stage.spawnConfetti();
      celebrate('win');
    } else if (this.run.phase === 'reward') {
      this.audio.relic();
    }
    this._renderAll();
  }

  handleLimitBreak() {
    if (!this.run.canTriggerLimitBreak()) {
      this.showToast('极限技充能尚未满 100%');
      return;
    }
    const res = this.run.triggerLimitBreak();
    if (!res.ok) return;
    this.selectedDieId = null;
    this.recommendation = null;
    this._applyCombatEvents(res.events);
    this.showToast(res.summary, 3200);
    this._updateCareer(this.run.phase === 'victory');

    if (this.run.phase === 'victory') {
      this.audio.victory();
      this.stage.spawnConfetti();
      celebrate('win');
    } else if (this.run.phase === 'reward') {
      this.audio.relic();
    }
    this._renderAll();
  }

  handleEndTurn() {
    if (this.run.phase !== 'combat') return;
    const res = this.run.endPlayerTurn();
    if (!res.ok) return;

    this.selectedDieId = null;
    this.recommendation = null;
    this._applyCombatEvents(res.events);
    this._updateCareer(this.run.phase === 'victory');

    if (this.run.phase === 'combat') {
      this.rollAnimTick += 1;
      this.audio.roll(this.run.dice.length);
    } else if (this.run.phase === 'victory') {
      this.audio.victory();
      this.stage.spawnConfetti();
      celebrate('win');
    } else if (this.run.phase === 'reward') {
      this.audio.relic();
    } else if (this.run.phase === 'gameover') {
      this.audio.defeat();
    }
    this._renderAll();
  }

  triggerRecommendation() {
    if (this.run.phase !== 'combat') return;
    this.audio.select();
    const rec = this.run.getRecommendedMove();
    if (!rec) return;

    this.recommendation = rec;
    if (rec.type === 'slot') {
      this.selectedDieId = rec.dieId;
    } else if (rec.type === 'unlock' && rec.sacrificeDieId) {
      this.selectedDieId = rec.sacrificeDieId;
    } else {
      this.selectedDieId = null;
    }
    this.showToast(`✦ ${rec.reason}`, 3400);
    this._renderCombat();
  }

  handlePickSkill(skillId, replaceIndex = null) {
    if (skillId && skillId !== 'vitality' && this.run.player.skills.length >= MAX_ACTIVE_SKILLS && replaceIndex === null) {
      this.audio.select();
      this.pendingReplaceSkillId = skillId;
      this._renderRewardModal();
      return;
    }

    const res = this.run.pickRewardSkill(skillId, replaceIndex);
    if (!res.ok) {
      this.showToast(res.reason);
      return;
    }
    this.audio.slot();
    this.pendingReplaceSkillId = null;
    if (res.advanced) {
      this._syncAfterTransition();
    } else {
      this._renderAll();
    }
  }

  handlePickRelic(relicId) {
    const res = this.run.pickRewardRelic(relicId);
    if (!res.ok) {
      this.showToast(res.reason);
      return;
    }
    this.audio.relic();
    if (res.advanced) {
      this._syncAfterTransition();
    } else {
      this._renderAll();
    }
  }

  // =========================================================================
  // Smooth Pointer Drag-and-Drop (Desktop Mouse + Touch)
  // =========================================================================

  _onDiePointerDown(e, die) {
    if (this.drag.active) return;
    if (e.button !== undefined && e.button !== 0) return;
    if (die.locked) return; // Locked dice use click interaction directly
    this.drag = {
      active: true,
      moved: false,
      dieId: die.id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      overSkillIndex: null,
    };
  }

  _onPointerMove(e) {
    if (!this.drag.active || e.pointerId !== this.drag.pointerId) return;
    const dx = e.clientX - this.drag.startX;
    const dy = e.clientY - this.drag.startY;
    if (!this.drag.moved && Math.hypot(dx, dy) > 8) {
      this.drag.moved = true;
      this.selectedDieId = this.drag.dieId;
      this.recommendation = null;
      const die = this.run.dice.find((d) => d.id === this.drag.dieId);
      if (die) {
        this._showDragGhost(die, e.clientX, e.clientY);
        this._renderCombat();
      }
    }
    if (!this.drag.moved) return;

    this.el.dragGhost.style.left = `${e.clientX}px`;
    this.el.dragGhost.style.top = `${e.clientY}px`;

    // Hit-test skill card under pointer
    const hitEl = document.elementFromPoint(e.clientX, e.clientY);
    const cardEl = hitEl?.closest?.('[data-skill-index]');
    const nextIdx = cardEl ? Number(cardEl.dataset.skillIndex) : null;
    if (nextIdx !== this.drag.overSkillIndex) {
      this.drag.overSkillIndex = nextIdx;
      this._updateDropTargetVisuals();
    }
  }

  _onPointerUp(e) {
    if (!this.drag.active || e.pointerId !== this.drag.pointerId) return;
    const wasMoved = this.drag.moved;
    const dieId = this.drag.dieId;
    this._cancelDrag();

    if (!wasMoved) {
      return; // Native click event handles 1-tap toggle cleanly
    }
    this.suppressNextDieClick = true;
    setTimeout(() => {
      this.suppressNextDieClick = false;
    }, 60);

    const hitEl = document.elementFromPoint(e.clientX, e.clientY);
    const cardEl = hitEl?.closest?.('[data-skill-index]');
    if (cardEl) {
      const idx = Number(cardEl.dataset.skillIndex);
      if (this.run.canSlotDie(dieId, idx).ok) {
        this._executeSlot(dieId, idx);
        return;
      }
      const check = this.run.canSlotDie(dieId, idx);
      this.showToast(`无法投入：${check.reason}`);
      return;
    }

    // Drop onto locked die -> sacrifice to unlock!
    const lockedDieEl = hitEl?.closest?.('[data-die-id]');
    if (lockedDieEl) {
      const targetId = Number(lockedDieEl.dataset.dieId);
      const targetDie = this.run.dice.find((d) => d.id === targetId);
      if (targetDie && targetDie.locked && targetId !== dieId) {
        const res = this.run.unlockDie(targetId, dieId);
        if (res.ok) {
          this.selectedDieId = targetId;
          this._applyCombatEvents(res.events);
          this.showToast(res.summary);
          this._renderCombat();
        }
      }
    }
  }

  _cancelDrag() {
    this.drag.active = false;
    this.drag.moved = false;
    this.drag.dieId = null;
    this.drag.overSkillIndex = null;
    this.el.dragGhost.hidden = true;
    this.el.dragGhost.replaceChildren();
    this._updateDropTargetVisuals();
  }

  _showDragGhost(die, x, y) {
    const ghostDie = document.createElement('div');
    ghostDie.className = `df-die${die.golden ? ' is-golden' : ''}`;
    ghostDie.dataset.value = String(die.value);
    ghostDie.appendChild(buildPipsElement(die.value));
    this.el.dragGhost.replaceChildren(ghostDie);
    this.el.dragGhost.style.left = `${x}px`;
    this.el.dragGhost.style.top = `${y}px`;
    this.el.dragGhost.hidden = false;
  }

  _updateDropTargetVisuals() {
    const cards = this.el.skillGrid.querySelectorAll('[data-skill-index]');
    for (const card of cards) {
      const idx = Number(card.dataset.skillIndex);
      const isOver =
        this.drag.active &&
        this.drag.moved &&
        this.drag.overSkillIndex === idx &&
        this.run.canSlotDie(this.drag.dieId, idx).ok;
      card.classList.toggle('is-drop-target', Boolean(isOver));
    }
  }

  // =========================================================================
  // Rendering Methods (100% DOM API + replaceChildren, ZERO innerHTML)
  // =========================================================================

  _renderAll() {
    const snap = this.run.getSnapshot();
    this.stage.syncState(snap);

    this._renderHeader(snap);
    this._renderCombat();

    this.el.rewardOverlay.hidden = snap.phase !== 'reward';
    this.el.campfireOverlay.hidden = snap.phase !== 'campfire';
    this.el.endOverlay.hidden = snap.phase !== 'victory' && snap.phase !== 'gameover';

    if (snap.phase === 'reward') this._renderRewardModal();
    if (snap.phase === 'campfire') this._renderCampfireModal();
    if (snap.phase === 'victory' || snap.phase === 'gameover') this._renderEndModal(snap);
  }

  _renderHeader(snap) {
    this.el.actLabel.textContent = snap.actName || '第 1 幕';
    this.el.floorLabel.textContent = `${snap.floor} / ${snap.totalFloors} 层 · ${snap.floorTitle}`;
    this.el.modeBadge.hidden = snap.mode !== 'daily';
    if (snap.mode === 'daily') {
      this.el.modeBadge.textContent = `每日 ${snap.dailyKey}`;
    }

    // Relics strip
    const relicNodes = [];
    const relics = snap.player?.relics || [];
    if (relics.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'df-relic-empty';
      empty.textContent = '击败精英获取圣物';
      relicNodes.push(empty);
    } else {
      for (const rId of relics) {
        const def = RELICS[rId];
        if (!def) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'df-relic-chip';
        btn.title = `${def.name}：${def.desc}`;
        btn.textContent = `${def.icon} ${def.name}`;
        btn.addEventListener('click', () => {
          this.audio.select();
          this.showToast(`${def.icon}【${def.name}】${def.desc}`, 3800);
        });
        relicNodes.push(btn);
      }
    }
    this.el.relicsStrip.replaceChildren(...relicNodes);
  }

  _renderCombat() {
    const snap = this.run.getSnapshot();
    if (!snap.player || !snap.hero) return;
    this.stage.syncState(snap);

    // Player HUD
    this.el.heroName.textContent = snap.hero.name;
    this.el.turnPill.textContent = `回合 ${snap.turn} · 骰容 ${snap.player.diceCount}`;
    this.el.heroHpText.textContent = `${snap.player.hp} / ${snap.player.maxHp}`;
    const heroPct = Math.max(0, Math.min(100, (snap.player.hp / snap.player.maxHp) * 100));
    this.el.heroHpBar.style.width = `${heroPct}%`;

    const heroPills = [];
    if (snap.player.armor > 0) heroPills.push(this._makeStatPill(`🛡 ${snap.player.armor}`, 'armor'));
    if (snap.player.nextMultiplier > 1) {
      heroPills.push(this._makeStatPill(`✦ 下张 ×${snap.player.nextMultiplier}`, 'mult'));
    }
    if (snap.player.burn > 0) heroPills.push(this._makeStatPill(`🔥 ${snap.player.burn}`, 'burn'));
    if (snap.player.poison > 0) heroPills.push(this._makeStatPill(`☠ ${snap.player.poison}`, 'poison'));
    this.el.heroStatuses.replaceChildren(...heroPills);

    // Buff strip near skills header
    const buffNodes = [];
    if (snap.player.nextMultiplier > 1) {
      buffNodes.push(this._makeStatPill(`⚡ 倍增激活：下张技能 ×${snap.player.nextMultiplier}`, 'mult'));
    }
    this.el.buffStrip.replaceChildren(...buffNodes);

    // Enemy HUD & Intent Banner
    if (snap.enemy) {
      this.el.enemyName.textContent = snap.enemy.name;
      this.el.enemySub.textContent = snap.enemy.phase === 2 ? '第二阶段 · 熔核暴走' : snap.enemy.title;
      this.el.enemySub.classList.toggle('is-phase2', snap.enemy.phase === 2);
      this.el.enemyHpText.textContent = `${snap.enemy.hp} / ${snap.enemy.maxHp}`;
      const enemyPct = Math.max(0, Math.min(100, (snap.enemy.hp / snap.enemy.maxHp) * 100));
      this.el.enemyHpBar.style.width = `${enemyPct}%`;

      this.el.intentBanner.hidden = false;
      this.el.intentText.textContent = snap.enemy.intentText;
      const intentType = snap.enemy.intent?.type || 'attack';
      this.el.intentBanner.classList.toggle('is-defensive', intentType === 'charge');
      this.el.intentBanner.classList.toggle('is-heavy', intentType === 'heavy' || intentType === 'burn_burst');

      const enemyPills = [];
      if (snap.enemy.armor > 0) enemyPills.push(this._makeStatPill(`🛡 ${snap.enemy.armor}`, 'armor'));
      if (snap.enemy.burn > 0) enemyPills.push(this._makeStatPill(`🔥 灼烧 ${snap.enemy.burn}`, 'burn'));
      if (snap.enemy.poison > 0) enemyPills.push(this._makeStatPill(`☠ 剧毒 ${snap.enemy.poison}`, 'poison'));
      if (snap.enemy.frost > 0) enemyPills.push(this._makeStatPill(`❄ 冰霜 ${snap.enemy.frost}`, 'frost'));
      this.el.enemyStatuses.replaceChildren(...enemyPills);
    } else {
      this.el.intentBanner.hidden = true;
    }

    // Selection hint
    const selectedDie = snap.dice.find((d) => d.id === this.selectedDieId) || null;
    if (selectedDie) {
      this.el.selectionHint.textContent = `已选中 [${selectedDie.value}] 点骰 — 点击亮起的金色技能卡立即投入！`;
    } else if (snap.dice.some((d) => d.locked)) {
      this.el.selectionHint.textContent = '存在锁定骰 (⛓)：可选普通骰献祭破锁，或直接点锁定骰付 3 生命破锁';
    } else {
      this.el.selectionHint.textContent = '点选或拖拽下方黄铜骰投入技能槽（悬停可看精确数值预览）';
    }

    // Skill Cards Grid
    const skillNodes = snap.player.skills.map((inst, idx) => this._buildSkillCard(inst, idx, selectedDie));
    this.el.skillGrid.replaceChildren(...skillNodes);

    // Dice Tray
    this.el.diceCount.textContent = String(snap.dice.length);
    if (snap.dice.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'df-dice-empty';
      empty.textContent = '本回合骰子已全部投入 — 点击右侧【结束回合】迎接敌方行动！';
      this.el.diceTray.replaceChildren(empty);
    } else {
      const dieNodes = snap.dice.map((die, idx) => this._buildDieButton(die, idx));
      this.el.diceTray.replaceChildren(...dieNodes);
    }

    // Limit Break Button
    const maxCharge = snap.hero.limitBreak.maxCharge;
    const chargePct = Math.min(100, Math.round((snap.player.limitCharge / maxCharge) * 100));
    const ready = this.run.canTriggerLimitBreak();
    this.el.limitName.textContent = snap.hero.limitBreak.name;
    this.el.limitFill.style.width = `${chargePct}%`;
    this.el.limitStatus.textContent = ready ? '⚡ 就绪 · 点击或按 L 释放！' : `充能 ${chargePct}% · L`;
    this.el.limitBtn.disabled = !ready;
    this.el.limitBtn.classList.toggle('is-ready', ready);
    this.el.limitBtn.title = `${snap.hero.limitBreak.name}：${snap.hero.limitBreak.desc}`;

    // End Turn Button
    const hasUnlocked = snap.dice.some((d) => !d.locked);
    this.el.endBtn.disabled = snap.phase !== 'combat';
    this.el.endBtn.classList.toggle('is-highlight', !hasUnlocked || this.recommendation?.type === 'end_turn');
    const forecast = this.run.forecastTurn();
    this.el.endBtn.classList.toggle('is-lethal', !!forecast?.lethal);
    this.el.endBtnTitle.textContent = forecast?.lethal ? '⚠ 结束将阵亡' : '结束回合';
    const cost = forecast?.victory ? '持续伤害收割' : forecast?.loss ? '生命 −' + forecast.loss : '无损';
    this.el.endBtnSub.textContent = (hasUnlocked ? '余' + snap.dice.length + '骰 · ' : '') + cost;
  }

  _makeStatPill(text, variant) {
    const span = document.createElement('span');
    span.className = `df-stat-pill df-stat-pill--${variant}`;
    span.textContent = text;
    return span;
  }

  _buildSkillCard(inst, idx, selectedDie) {
    const spec = getSkillSpec(inst.id, inst.upgraded);
    const exhausted = !spec.reusable && inst.usedCount >= spec.maxUses;
    const check = selectedDie ? this.run.canSlotDie(selectedDie.id, idx) : null;
    const isCompat = Boolean(check && check.ok);
    const isIncompat = Boolean(selectedDie && !isCompat && !exhausted);
    const isRec = this.recommendation?.type === 'slot' && this.recommendation.skillIndex === idx;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'df-skill-card';
    btn.dataset.skillIndex = String(idx);
    btn.dataset.cat = spec.category;

    if (inst.upgraded) btn.classList.add('is-upgraded');
    if (exhausted) btn.classList.add('is-used');
    if (isCompat) btn.classList.add('is-compatible');
    if (isIncompat) btn.classList.add('is-incompatible');
    if (isRec) btn.classList.add('is-recommended');

    // Top row: Icon + Name + Slot Well
    const top = document.createElement('div');
    top.className = 'df-card-top';

    const nameWrap = document.createElement('div');
    nameWrap.className = 'df-card-name-wrap';

    const iconSpan = document.createElement('span');
    iconSpan.className = 'df-card-icon';
    iconSpan.setAttribute('aria-hidden', 'true');
    iconSpan.textContent = spec.icon;

    const titleSpan = document.createElement('strong');
    titleSpan.className = 'df-card-title';
    titleSpan.textContent = spec.name;

    nameWrap.append(iconSpan, titleSpan);

    const slotWell = document.createElement('span');
    slotWell.className = 'df-slot-well';
    slotWell.textContent =
      spec.slotRule === 'countdown' ? `⏳ ${inst.countdownLeft}` : SLOT_RULES[spec.slotRule]?.label || '任意';

    top.append(nameWrap, slotWell);

    // Description
    const desc = document.createElement('p');
    desc.className = 'df-card-desc';
    desc.textContent = spec.desc;

    // Footer: tags OR live numeric preview when die selected
    const foot = document.createElement('div');
    foot.className = 'df-card-foot';

    if (isCompat && selectedDie) {
      const preview = this.run.previewDieOnSkill(selectedDie.id, idx);
      const badge = document.createElement('span');
      badge.className = 'df-card-preview';
      badge.textContent = `▶ ${preview.summary}`;
      foot.appendChild(badge);
    } else {
      const tags = document.createElement('div');
      tags.className = 'df-card-tags';

      if (exhausted) {
        const t = document.createElement('span');
        t.className = 'df-tag df-tag--used';
        t.textContent = '本回合已触发';
        tags.appendChild(t);
      } else if (spec.reusable) {
        const t = document.createElement('span');
        t.className = 'df-tag df-tag--reusable';
        t.textContent = spec.slotRule === 'countdown' ? '可连续充能' : '∞ 可无限连击';
        tags.appendChild(t);
      } else if (spec.maxUses > 1) {
        const t = document.createElement('span');
        t.className = 'df-tag';
        t.textContent = `剩余 ${spec.maxUses - inst.usedCount}/${spec.maxUses} 次`;
        tags.appendChild(t);
      }

      if (spec.slotRule === 'countdown') {
        const cd = document.createElement('span');
        cd.className = 'df-tag df-tag--countdown';
        cd.textContent = `进度 ${spec.countdown - inst.countdownLeft}/${spec.countdown}`;
        tags.appendChild(cd);
      }

      foot.appendChild(tags);
    }

    btn.append(top, desc, foot);
    btn.addEventListener('click', () => this._handleSkillClick(idx));
    return btn;
  }

  _buildDieButton(die, idx) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'df-die';
    btn.dataset.dieId = String(die.id);
    btn.dataset.value = String(die.value);
    btn.setAttribute(
      'aria-label',
      `${die.locked ? '锁定' : ''}${die.golden ? '黄金' : ''}骰子 ${die.value} 点（快捷键 ${idx + 1}）`
    );
    btn.setAttribute('aria-pressed', String(this.selectedDieId === die.id));

    if (die.golden) btn.classList.add('is-golden');
    if (die.locked) btn.classList.add('is-locked');
    if (this.selectedDieId === die.id) btn.classList.add('is-selected');
    if (
      (this.recommendation?.type === 'slot' && this.recommendation.dieId === die.id) ||
      (this.recommendation?.type === 'unlock' &&
        (this.recommendation.dieId === die.id || this.recommendation.sacrificeDieId === die.id))
    ) {
      btn.classList.add('is-recommended');
    }

    if (die.fresh) {
      btn.classList.add('is-rolling');
      btn.style.animationDelay = `${idx * 48}ms`;
      die.fresh = false;
    }

    const keyTag = document.createElement('span');
    keyTag.className = 'df-die-key';
    keyTag.textContent = String(idx + 1);

    btn.append(keyTag, buildPipsElement(die.value));

    if (die.locked) {
      const lock = document.createElement('span');
      lock.className = 'df-die-lock-badge';
      lock.setAttribute('aria-hidden', 'true');
      lock.textContent = '⛓';
      btn.appendChild(lock);
    }

    btn.addEventListener('pointerdown', (e) => this._onDiePointerDown(e, die));
    btn.addEventListener('click', () => this._handleDieClick(die.id));
    return btn;
  }

  _renderTitleModal() {
    const today = getDailyKey();
    this.el.dailySeedLabel.textContent = `今日种子 ${today} · 固定骰运`;
    this.el.modeClassic.classList.toggle('is-active', this.selectedMode === 'classic');
    this.el.modeClassic.setAttribute('aria-checked', String(this.selectedMode === 'classic'));
    this.el.modeDaily.classList.toggle('is-active', this.selectedMode === 'daily');
    this.el.modeDaily.setAttribute('aria-checked', String(this.selectedMode === 'daily'));

    // Hero cards
    const heroNodes = HEROES.map((h) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'df-hero-card';
      btn.role = 'radio';
      btn.setAttribute('aria-checked', String(h.id === this.selectedHeroId));
      btn.style.setProperty('--hero-accent', h.accent);
      if (h.id === this.selectedHeroId) btn.classList.add('is-selected');

      const head = document.createElement('div');
      head.className = 'df-hero-card-head';
      const title = document.createElement('strong');
      title.textContent = h.name;
      const badge = document.createElement('span');
      badge.className = 'df-hero-badge';
      badge.textContent = h.badge;
      head.append(title, badge);

      const stats = document.createElement('div');
      stats.className = 'df-hero-stats';
      const hpSpan = document.createElement('span');
      hpSpan.textContent = `❤ ${h.maxHp} 生命`;
      const diceSpan = document.createElement('span');
      diceSpan.textContent = `🎲 ${h.baseDice}→${h.maxDice} 骰`;
      stats.append(hpSpan, diceSpan);

      const lb = document.createElement('div');
      lb.className = 'df-hero-lb';
      lb.textContent = `⚡ ${h.limitBreak.name}：${h.limitBreak.shortDesc}`;

      const skRow = document.createElement('div');
      skRow.className = 'df-hero-skills';
      for (const skId of h.starterSkills) {
        const pill = document.createElement('span');
        pill.className = 'df-mini-pill';
        pill.textContent = SKILLS[skId]?.name || skId;
        skRow.appendChild(pill);
      }

      btn.append(head, stats, lb, skRow);
      btn.addEventListener('click', () => {
        this.audio.select();
        this.selectedHeroId = h.id;
        this._renderTitleModal();
      });
      return btn;
    });
    this.el.heroGrid.replaceChildren(...heroNodes);

    // Career strip
    const todayRec = this.career.daily[today];
    const dailyText = todayRec?.cleared
      ? '已通关'
      : todayRec?.bestFloor
        ? `第 ${todayRec.bestFloor} 层`
        : '未挑战';
    const items = [
      ['最高层数', `${this.career.bestFloor} / 9 层`],
      ['通关次数', `${this.career.wins} 次`],
      ['单次最高伤', `${this.career.bestDamage}`],
      ['今日每日', dailyText],
    ];
    const careerNodes = items.map(([k, v]) => {
      const box = document.createElement('div');
      box.className = 'df-career-item';
      const label = document.createElement('span');
      label.textContent = k;
      const val = document.createElement('strong');
      val.textContent = v;
      box.append(label, val);
      return box;
    });
    this.el.careerStrip.replaceChildren(...careerNodes);
  }

  _renderRewardModal() {
    const snap = this.run.getSnapshot();
    const pickingSkill = !snap.skillDraftDone;

    if (pickingSkill) {
      this.el.rewardEyebrow.textContent = 'BATTLE VICTORY · 技能三选一';
      this.el.rewardTitle.textContent = '凯旋！挑选一张新战技卡';
      this.el.rewardDesc.textContent =
        snap.player.skills.length >= MAX_ACTIVE_SKILLS
          ? '你的技能槽已满（6/6），点选新卡后可指定替换旧卡，或选择熔铸精魄。'
          : '从以下 3 张铭文技能卡中择一加入你的战斗构筑。';
      this.el.rewardVitalityBtn.hidden = false;

      const cards = snap.pendingSkillChoices.map((skillId) => {
        const spec = getSkillSpec(skillId, false);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'df-reward-card';
        if (this.pendingReplaceSkillId === skillId) btn.classList.add('is-picked');

        const head = document.createElement('div');
        head.className = 'df-reward-card-head';
        const title = document.createElement('strong');
        title.textContent = `${spec.icon} ${spec.name}`;
        const rule = document.createElement('span');
        rule.className = 'df-slot-well';
        rule.textContent =
          spec.slotRule === 'countdown' ? `⏳ ${spec.countdown}` : SLOT_RULES[spec.slotRule]?.label || '任意';
        head.append(title, rule);

        const desc = document.createElement('p');
        desc.textContent = spec.desc;

        btn.append(head, desc);
        btn.addEventListener('click', () => this.handlePickSkill(skillId));
        return btn;
      });
      this.el.rewardGrid.replaceChildren(...cards);

      // Optional skill replacement picker when full
      if (this.pendingReplaceSkillId && snap.player.skills.length >= MAX_ACTIVE_SKILLS) {
        this.el.replacePanel.hidden = false;
        const incoming = SKILLS[this.pendingReplaceSkillId];
        this.el.replaceTitle.textContent = `请选择要被【${incoming.name}】替换的现有技能：`;
        const repNodes = snap.player.skills.map((inst, idx) => {
          const spec = getSkillSpec(inst.id, inst.upgraded);
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'df-replace-btn';
          b.textContent = `替换：${spec.icon} ${spec.name}`;
          b.addEventListener('click', () => this.handlePickSkill(this.pendingReplaceSkillId, idx));
          return b;
        });
        this.el.replaceGrid.replaceChildren(...repNodes);
      } else {
        this.el.replacePanel.hidden = true;
      }
    } else {
      // Relic Chest 3-choose-1
      this.el.rewardEyebrow.textContent = 'ELITE TREASURE · 圣物宝箱';
      this.el.rewardTitle.textContent = '开启黄金宝箱！择一圣物';
      this.el.rewardDesc.textContent = '每件圣物都将永久改写你在本次地牢中的战斗法则！';
      this.el.rewardVitalityBtn.hidden = true;
      this.el.replacePanel.hidden = true;

      const cards = snap.pendingRelicChoices.map((relicId) => {
        const def = RELICS[relicId];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'df-reward-card';

        const head = document.createElement('div');
        head.className = 'df-reward-card-head';
        const title = document.createElement('strong');
        title.textContent = `${def.icon} ${def.name}`;
        head.appendChild(title);

        const desc = document.createElement('p');
        desc.textContent = def.desc;

        btn.append(head, desc);
        btn.addEventListener('click', () => this.handlePickRelic(relicId));
        return btn;
      });
      this.el.rewardGrid.replaceChildren(...cards);
    }
  }

  _renderCampfireModal() {
    const snap = this.run.getSnapshot();
    const healAmt = Math.max(1, Math.round(snap.player.maxHp * 0.35));
    const plan = this.run.getCurrentFloorInfo();

    this.el.campfireDesc.textContent = plan?.grantDiceOnExit
      ? '整备完毕跨入下一幕时，你的每回合骰子上限还将永久 +1！'
      : '在迎战黑曜熔炉领主前做好最后整备：回复生命或锻造一张黄金 + 技能！';

    this.el.campRestDesc.textContent = `回复 35% 最大生命（+${healAmt} HP，当前 ${snap.player.hp}/${snap.player.maxHp}）`;

    const forgeNodes = snap.player.skills.map((inst, idx) => {
      const baseSpec = getSkillSpec(inst.id, false);
      const upSpec = getSkillSpec(inst.id, true);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'df-forge-item';
      btn.disabled = inst.upgraded;

      const title = document.createElement('strong');
      title.textContent = inst.upgraded
        ? `${upSpec.icon} ${upSpec.name}（已锻造）`
        : `${baseSpec.icon} ${baseSpec.name} → ${upSpec.name}`;

      const detail = document.createElement('small');
      detail.textContent = inst.upgraded ? upSpec.desc : `升级后：${upSpec.desc}`;

      btn.append(title, detail);
      if (!inst.upgraded) {
        btn.addEventListener('click', () => {
          const res = this.run.forgeUpgradeSkill(idx);
          if (res.ok) {
            this.audio.forge();
            this.showToast(`⚒ 锻造完成！【${res.skillName}】焕发黄金光辉！`);
            this._syncAfterTransition();
          }
        });
      }
      return btn;
    });
    this.el.forgeList.replaceChildren(...forgeNodes);
  }

  _renderEndModal(snap) {
    const isWin = snap.phase === 'victory';
    this.el.endEyebrow.textContent = isWin ? 'VICTORY · 熔炉征服者' : 'DEFEATED · 祭坛陷落';
    this.el.endTitle.textContent = isWin ? '征服黑曜熔炉！' : '止步于黑曜深渊';
    this.el.endDesc.textContent = isWin
      ? `${snap.hero.name} 击溃了黑曜熔炉领主，成功通关全部 9 层地牢！`
      : `${snap.hero.name} 在第 ${snap.floor} 层倒在了 ${snap.enemy?.name || '强敌'} 面前，调整构筑再来一战！`;

    const summaryItems = [
      ['出战英雄', snap.hero.name],
      ['抵达层数', `${snap.floor} / ${snap.totalFloors} 层`],
      ['击败强敌', `${snap.stats.enemiesDefeated} 名`],
      ['单击最高伤', `${snap.stats.bestSingleHit}`],
      ['累计伤害', `${snap.stats.totalDamageDealt}`],
      ['收集圣物', `${snap.player.relics.length} 件`],
    ];
    const nodes = summaryItems.map(([k, v]) => {
      const box = document.createElement('div');
      box.className = 'df-career-item';
      const label = document.createElement('span');
      label.textContent = k;
      const val = document.createElement('strong');
      val.textContent = v;
      box.append(label, val);
      return box;
    });
    this.el.summaryGrid.replaceChildren(...nodes);
  }

  _registerServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js?v=1', { scope: './' }).catch(() => {});
    });
  }
}

if (typeof document !== 'undefined') {
  const boot = () => {
    window.__diceForgeApp = new DiceForgeApp();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
