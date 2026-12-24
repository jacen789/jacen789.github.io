import { nearestMinion } from './minions.js';
import { hasSiegeWave } from '../core/battle-guide.js';
import {
  ARENA_OBSTACLES,
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_ROSTER,
  ROLE_BASIC_ATTACK,
  SKILL_CONFIG,
  SKILL_TYPES,
  TEAM_BLUE,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, lineBlockedByWalls } from '../core/math.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { findNavNextWaypoint } from './nav-graph.js';
import { collectLocalThreats, createThreatScratch } from './ai-perception.js';
import {
  computePredictiveAim,
  evalPointPenalty,
  evaluateSkills,
  pickBestAngle,
  selectStrategicTarget,
} from './ai-steering.js';

export class ArenaAI {
  constructor(random = Math.random) {
    this.random = random;
    this._mechState = new Map();
    this._threatScratch = createThreatScratch();
    this._anglesScratch = [];
    this._penScratch = { score: 0, danger: 0 };
    this._findWallDetourBound = this._findWallDetour.bind(this);
  }

  reset() {
    this._mechState.clear();
  }

  _getMechState(mechId) {
    const key = mechId ?? '__default__';
    let st = this._mechState.get(key);
    if (!st) {
      st = {
        roamAngle: this.random() * Math.PI * 2,
        roamTimer: 0,
        cachedPlan: null,
        cachedNav: null,
        cachedNavX: 0,
        cachedNavY: 0,
        cachedNavTx: 0,
        cachedNavTy: 0,
        cachedNavGhost: false,
      };
      this._mechState.set(key, st);
    }
    return st;
  }

  prune(activeIds) {
    if (!(activeIds instanceof Set)) return;
    for (const key of this._mechState.keys()) {
      if (key !== '__default__' && !activeIds.has(key)) {
        this._mechState.delete(key);
      }
    }
  }

  _findWallDetour(hx, hy, tx, ty, worldW, worldH, ghostActive = false) {
    if (ghostActive || !Array.isArray(ARENA_OBSTACLES) || ARENA_OBSTACLES.length === 0) {
      return { angle: Math.atan2(ty - hy, tx - hx), blockedByWall: false, wallDist: Infinity };
    }
    const nav = findNavNextWaypoint(hx, hy, tx, ty, ARENA_OBSTACLES, HEAD_R + 6);
    return {
      angle: nav.angle,
      blockedByWall: nav.blockedByWall,
      wallDist: nav.wallDist,
    };
  }

  _collectLocalThreats(snapshot, self, hx, hy, maxRange) {
    return collectLocalThreats(this._threatScratch, snapshot, self, hx, hy, maxRange);
  }

  _pointPenalty(px, py, stepIdx, worldW, worldH, ignoreHazards, threats) {
    evalPointPenalty(px, py, stepIdx, worldW, worldH, ignoreHazards, threats, this._penScratch);
    return { score: this._penScratch.score, dangerHits: this._penScratch.danger };
  }

  _pickBestAngle(hx, hy, curAngle, desiredAngle, worldW, worldH, ignoreHazards, threats, candidateCount = 18, dangerWeight = 1.0) {
    return pickBestAngle(
      hx,
      hy,
      curAngle,
      desiredAngle,
      worldW,
      worldH,
      ignoreHazards,
      threats,
      this._anglesScratch,
      this._penScratch,
      candidateCount,
      dangerWeight
    );
  }

  _selectStrategicTarget(snapshot, self, threats, botState, allowNavCache = false) {
    return selectStrategicTarget(snapshot, self, threats, botState, this._findWallDetourBound, allowNavCache);
  }

  _computePredictiveAim(self, target, projSpeed = 0, wallPierce = false) {
    return computePredictiveAim(self, target, projSpeed, wallPierce);
  }

  decideForMech(world, mech, { recomputeSteer = true } = {}) {
    if (!mech || mech.dead) {
      return { angle: mech?.angle || 0, boost: false, attack: false, skill1: false, skill2: false, phase: false, attackAim: null, skillAim1: null, skillAim2: null, ultAim: null, target: null, reason: '' };
    }
    const worldW = world.worldW || WORLD_W;
    const worldH = world.worldH || WORLD_H;
    const isHuman = mech.kind !== 'bot';
    const stance = isHuman ? (world.aiStance || 'balanced') : 'balanced';
    const sensorRange = isHuman ? 340 : 320;
    const hero = HERO_ROSTER[mech.heroIdx ?? DEFAULT_HERO_IDX] || HERO_ROSTER[DEFAULT_HERO_IDX];
    const role = mech.role || hero?.role || 'mage';
    const threats = this._collectLocalThreats(world, mech, mech.x, mech.y, sensorRange);
    const botState = this._getMechState(mech.id);
    const strat = this._selectStrategicTarget(world, mech, threats, botState, !recomputeSteer);
    const ignoreHazards = isMechIntangible(mech);

    const urgent =
      isHuman ||
      mech.x < 130 ||
      mech.x > worldW - 130 ||
      mech.y < 130 ||
      mech.y > worldH - 130 ||
      threats.sniperRays.length > 0 ||
      threats.arrows.length > 0 ||
      threats.bossAoes.length > 0 ||
      strat.nearestOppDist < 175;

    let steerInfo;
    if (!botState.cachedPlan || urgent || recomputeSteer) {
      const dangerWeight = stance === 'defensive' ? 1.18 : stance === 'aggressive' ? 0.9 : 1.0;
      steerInfo = this._pickBestAngle(
        mech.x,
        mech.y,
        mech.angle || 0,
        strat.desiredAngle,
        worldW,
        worldH,
        ignoreHazards,
        threats,
        isHuman ? 20 : 16,
        dangerWeight
      );
      botState.cachedPlan = steerInfo;
    } else {
      steerInfo = botState.cachedPlan;
    }

    const skills = evaluateSkills(world, mech, steerInfo, threats, strat, mech.angle || 0, stance);

    let reason = strat.reason;
    if (steerInfo.straightDanger > 0 && steerInfo.danger === 0) {
      reason = '急转避险';
    } else if (skills.wantsUlt) {
      reason = '开启大招';
    }

    const aaCfg = ROLE_BASIC_ATTACK[role] || ROLE_BASIC_ATTACK.mage;
    const aaPierceWalls = hero?.basicWallPierce ?? Boolean(aaCfg.wallPierce);
    const hpRatio = mech.maxHp > 0 ? clamp((mech.hp ?? mech.maxHp) / mech.maxHp, 0, 1) : 1;
    const hidingLowHp = hpRatio < 0.30 && Boolean(world?.isMechStealthedFrom?.(mech, 1 - (mech.team ?? TEAM_BLUE)));

    const oppVisible = Boolean(strat.nearestOpp && !strat.nearestOpp.intangible) &&
      strat.nearestOppDist <= aaCfg.range * 0.98 &&
      (aaPierceWalls || !lineBlockedByWalls(mech.x, mech.y, strat.nearestOpp.x, strat.nearestOpp.y, ARENA_OBSTACLES));

    const structInRange = Boolean(
      strat.primarySiegeStruct &&
      !strat.primarySiegeStruct.destroyed &&
      Math.hypot(strat.primarySiegeStruct.x - mech.x, strat.primarySiegeStruct.y - mech.y) <= aaCfg.range + (strat.primarySiegeStruct.r || 36) + 12
    );

    const campInRange = Boolean(
      strat.target?.campObj &&
      strat.target.campObj.alive &&
      Math.hypot(strat.target.campObj.x - mech.x, strat.target.campObj.y - mech.y) <= aaCfg.range + (strat.target.campObj.r || 28) + 12
    );

    const soldier = !oppVisible && !structInRange && nearestMinion(world, mech, aaCfg.range);
    const wantsAttack = !hidingLowHp && Boolean(oppVisible || structInRange || campInRange || soldier);
    const siegeWindow = structInRange && hasSiegeWave(strat.primarySiegeStruct, world.minions) &&
      (!oppVisible || strat.nearestOpp.hpPct > .28);
    const primaryTarget = oppVisible && !siegeWindow
      ? strat.nearestOpp
      : (structInRange ? strat.primarySiegeStruct : soldier || (campInRange ? strat.target.campObj : strat.nearestOpp));

    const attackAim = wantsAttack
      ? this._computePredictiveAim(mech, primaryTarget, aaCfg.melee ? 0 : (aaCfg.speed || 1040), aaPierceWalls)
      : null;
    const skillAim1 = skills.wantsS1 && (skills.sk0?.kind === 'volley' || skills.sk0?.kind === 'current')
      ? this._computePredictiveAim(mech, strat.nearestOpp || primaryTarget, skills.sk0.speed || 760, Boolean(skills.sk0.wallPierce))
      : null;
    let skillAim2 = skills.wantsS2 && skills.sk1?.kind === 'volley'
      ? this._computePredictiveAim(mech, strat.nearestOpp || primaryTarget, skills.sk1.speed || 760, Boolean(skills.sk1.wallPierce))
      : null;
    if (skills.wantsS2 && skills.sk1?.id === 'pulse_e' && strat.nearestOpp && strat.nearestOppDist <= 360) {
      skillAim2 = this._computePredictiveAim(mech, strat.nearestOpp, skills.sk1.dashDist / skills.sk1.dashDur, true);
    }
    const ultAim = skills.wantsUlt && (mech.ownSkill === 'barrage' || mech.ownSkill === 'sniper' || mech.ownSkill === 'decoy')
      ? this._computePredictiveAim(mech, strat.nearestOpp || primaryTarget, mech.ownSkill === 'barrage' ? (SKILL_CONFIG.barrageSpeed || 740) : 0, mech.ownSkill === 'sniper')
      : null;

    return {
      angle: steerInfo.angle,
      boost: false,
      attack: wantsAttack,
      skill1: skills.wantsS1,
      skill2: skills.wantsS2,
      phase: skills.wantsUlt,
      attackAim,
      skillAim1,
      skillAim2,
      ultAim,
      target: strat.target,
      reason,
    };
  }

  decide(rawState) {
    const worldW = rawState.worldW || WORLD_W;
    const worldH = rawState.worldH || WORLD_H;
    const head = rawState.head || { x: worldW * 0.5, y: worldH * 0.5 };
    const curAngle = rawState.angle || 0;
    const self = {
      id: rawState.selfOwner || 'player',
      kind: 'local',
      x: head.x,
      y: head.y,
      angle: curAngle,
      team: rawState.team ?? TEAM_BLUE,
      heroIdx: rawState.heroIdx ?? DEFAULT_HERO_IDX,
      ownSkill: rawState.ownSkill || 'frost',
      role: SKILL_TYPES[rawState.ownSkill]?.role,
      hp: rawState.hp,
      maxHp: rawState.maxHp,
      skillCooldowns: rawState.skillCooldowns || [0, 0, rawState.phaseCooldown ?? 0],
      ghostTimer: rawState.ghostTimer || 0,
      shieldTimer: rawState.shieldTimer || 0,
      frenzyTimer: rawState.frenzyTimer || 0,
      greedTimer: rawState.greedTimer || 0,
      frostTimer: rawState.frostTimer || 0,
      blazeTimer: rawState.blazeTimer || 0,
      pulseTimer: rawState.pulseTimer || 0,
      decoyTimer: rawState.decoyTimer || 0,
      barrageTimer: rawState.barrageTimer || 0,
      sniperTimer: rawState.sniperTimer || 0,
      spawnProtectTimer: rawState.spawnProtectTimer || 0,
      voltStunTimer: rawState.voltStunTimer || 0,
      woundTimer: rawState.woundTimer || 0,
      blueBuffTimer: rawState.blueBuffTimer || 0,
      redBuffTimer: rawState.redBuffTimer || 0,
      overlordBuffTimer: rawState.overlordBuffTimer || 0,
    };
    return this.decideForMech({
      worldW,
      worldH,
      mechs: rawState.mechs || rawState.enemies || rawState.ghosts || [],
      structures: rawState.structures,
      minions: rawState.minions,
      neutrals: rawState.neutrals,
      playerHead: rawState.playerHead,
      portals: rawState.portals,
      aiStance: rawState.aiStance,
      isMechStealthedFrom: rawState.isMechStealthedFrom,
      blazeZones: rawState.blazeZones,
      decoys: rawState.decoys,
      barrageArrows: rawState.barrageArrows,
      sniperBeams: rawState.sniperBeams,
    }, self, { recomputeSteer: true });
  }
}
