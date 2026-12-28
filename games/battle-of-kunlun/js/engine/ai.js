import { openShortcut, closeBehind } from './pass-tactics.js';
import { drumReach, escapeGlide } from './ai-skills.js';
import { retreatPounce } from './beast-tactics.js';
import { canStartRecall } from './recall.js';
import { canFlyOverWall } from '../core/skill-targeting.js';
import { canTargetStructure, hasSiegeWave, waitForCover } from '../core/siege.js';
import { leaveLastHit } from './team-play.js';
import { nearestMinion } from './minions.js';
import { canTravel, portalAt } from '../core/battle-guide.js';
import {
  ARENA_OBSTACLES,
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_ROSTER,
  currentBasicAttack,
  meleeReach,
  nextBasicRange,
  SKILL_CONFIG,
  SKILL_TYPES,
  TEAM_BLUE,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { findNavNextWaypoint } from '../core/nav-graph.js';
import { collectLocalThreats, createThreatScratch } from './ai-perception.js';
import {
  computePredictiveAim,
  evalPointPenalty,
  evaluateSkills,
  pickBestAngle,
  selectStrategicTarget,
} from './ai-steering.js';

// Only an independent teammate may choose a gate. Following and AI
// takeover retain the player's right to decide. Save the shared crossing
// for an approaching player and don't abandon a fight at the near lair.
export function planCrossing(world, mech, target, nearestOppDist = Infinity) {
  if (mech.kind !== 'bot' || mech.combatDelay > 0 || !target || nearestOppDist < 320 ||
      (target.kind !== 'defend_tower' && target.kind !== 'neutral_boss' && target.kind !== 'escort')) return;
  if (world.portals?.length !== 2) return;
  const here = portalAt(world, mech);
  const entry = here || world.portals.find(g => Math.hypot(mech.x - g.x, mech.y - g.y) < g.r + 320);
  if (!canTravel(mech, entry)) return;
  const exit = world.portals[1 - entry.id];
  const walk = here ? 0 : Math.hypot(mech.x - entry.x, mech.y - entry.y) - entry.r;
  const saving = Math.hypot(mech.x - target.x, mech.y - target.y) -
    Math.hypot(exit.x - target.x, exit.y - target.y) - walk;
  if (exit.cd > 0 || saving < 700 || world.mechs.some(u => !u.dead && u.kind !== 'bot' && u.team === mech.team &&
      (Math.hypot(u.x - entry.x, u.y - entry.y) < 280 || Math.hypot(u.x - exit.x, u.y - exit.y) < 280))) return;
  if (here) return { portal: entry.id };
  if (lineBlockedByWalls(mech.x, mech.y, entry.x, entry.y, world.obstacles || ARENA_OBSTACLES, HEAD_R)) return;
  // Do not reserve a gate. Recheck the crossing before stepping through.
  return { angle: Math.atan2(entry.y - mech.y, entry.x - mech.x) };
}

// A clear bend is enough. Never stop for a channel under a tower,
// beside a hunting pack, or on an incoming line of fire.
function restPlan(world, unit, strat, threats) {
  const target = strat.target;
  if (target?.kind !== 'fountain') return null;
  const { x, y } = unit;
  const channel = unit.recallTimer > 0;
  const inLineOfFire = () =>
    threats.arrows.some(a => pointToSegmentDistSq(x, y, a.x, a.y, a.nx2, a.ny2) < a.r ** 2) ||
    threats.sniperRays.some(r => pointToSegmentDistSq(x, y, r.x1, r.y1, r.x2, r.y2) < r.w ** 2);
  // Step away from a newly visible threat, without dropping the spring
  // as our destination. Finish a recall already inside its last beat.
  if (channel && unit.recallTimer > .18 && (
    threats.enemies.some(e => e.dist < 420 && !lineBlockedByWalls(x, y, e.x, e.y, world.obstacles)) ||
    threats.bossAoes.some(a => Math.hypot(a.x - x, a.y - y) < a.r + HEAD_R) || inLineOfFire()
  )) return null;
  if (!target.home && !channel) {
    if (target.dist < 760 || !canStartRecall(unit) || unit.attackAnimTimer > 0 ||
        unit.combatDelay > 1.8 || strat.nearestOppDist < 450 || strat.passingShot ||
        threats.bossAoes.length || threats.mineZones.some(m => Math.hypot(m.x - x, m.y - y) < m.r + HEAD_R) ||
        inLineOfFire() || nearestMinion(world, unit, 265) ||
        world.structures?.some(s => s.team !== unit.team && !s.destroyed && Math.hypot(s.x - x, s.y - y) <= s.attackRange) ||
        world.neutrals?.some(c => c.alive && Math.hypot(c.x - x, c.y - y) < 255 &&
          !lineBlockedByWalls(x, y, c.x, c.y, world.obstacles))) return null;
  }
  return { angle: unit.angle, throttle: 0, boost: false, attack: false, phase: false, skill1: false, skill2: false,
    target, reason: target.home ? '泉内疗伤' : '回城中', recall: !channel && !target.home, holdRecovery: true };
}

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

  _findWallDetour(hx, hy, tx, ty, worldW, worldH, ghostActive = false, obstacles = ARENA_OBSTACLES) {
    if (ghostActive || !Array.isArray(obstacles) || obstacles.length === 0) {
      return { angle: Math.atan2(ty - hy, tx - hx), blockedByWall: false, wallDist: Infinity };
    }
    return findNavNextWaypoint(hx, hy, tx, ty, obstacles, HEAD_R + 6);
  }

  _collectLocalThreats(snapshot, self, hx, hy, maxRange) {
    return collectLocalThreats(this._threatScratch, snapshot, self, hx, hy, maxRange);
  }

  _pointPenalty(px, py, stepIdx, worldW, worldH, ignoreHazards, threats) {
    evalPointPenalty(px, py, stepIdx, worldW, worldH, ignoreHazards, threats, this._penScratch);
    return { score: this._penScratch.score, dangerHits: this._penScratch.danger };
  }

  _pickBestAngle(hx, hy, curAngle, desiredAngle, worldW, worldH, ignoreHazards, threats, candidateCount = 18, dangerWeight = 1.0, obstacles) {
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
      dangerWeight,
      obstacles
    );
  }

  _selectStrategicTarget(snapshot, self, threats, botState, allowNavCache = false) {
    return selectStrategicTarget(snapshot, self, threats, botState, this._findWallDetourBound, allowNavCache);
  }

  _computePredictiveAim(self, target, projSpeed = 0, wallPierce = false, obstacles = ARENA_OBSTACLES) {
    return computePredictiveAim(self, target, projSpeed, wallPierce, obstacles);
  }

  decideForMech(world, mech, { recomputeSteer = true } = {}) {
    if (!mech || mech.dead) {
      return { angle: mech?.angle || 0, boost: false, attack: false, skill1: false, skill2: false, phase: false, attackAim: null, skillAim1: null, skillAim2: null, ultAim: null, target: null, reason: '' };
    }
    const worldW = world.worldW || WORLD_W;
    const worldH = world.worldH || WORLD_H;
    const obstacles = world.obstacles || ARENA_OBSTACLES;
    const isHuman = mech.kind !== 'bot';
    const opponentLevel = !isHuman && !world.duelMode && !world.practice && mech.team !== world.preferredTeam
      ? world.difficulty : 'standard';
    if (opponentLevel === 'expert') recomputeSteer = true;
    const stance = isHuman ? (world.aiStance || 'balanced') : 'balanced';
    const sensorRange = isHuman ? 340 : 320;
    const hero = HERO_ROSTER[mech.heroIdx ?? DEFAULT_HERO_IDX] || HERO_ROSTER[DEFAULT_HERO_IDX];
    const role = mech.role || hero?.role || 'mage';
    const threats = this._collectLocalThreats(world, mech, mech.x, mech.y, sensorRange);
    const botState = this._getMechState(mech.id);
    if (botState.obstacles !== obstacles) {
      botState.obstacles = obstacles;
      botState.cachedPlan = null;
      recomputeSteer = true;
    }
    const strat = this._selectStrategicTarget(world, mech, threats, botState, !recomputeSteer);
    const retreat = strat.target?.kind === 'fountain' || strat.target?.kind === 'withdraw';
    threats.home = retreat && strat.target.dist < 490 ? strat.target : null;
    if (retreat) {
      const rest = restPlan(world, mech, strat, threats);
      if (rest) return rest;
    }
    const crossing = planCrossing(world, mech, strat.target, strat.nearestOppDist);
    const shortcut = !crossing && openShortcut(world, mech, strat, threats);
    if (shortcut) return shortcut;
    const ignoreHazards = isMechIntangible(mech);
    const goal = strat.target;
    threats.avoidNests = Boolean(threats.nests?.length && goal && !goal.campObj &&
      !goal.inPosition && !crossing && !goal.kind?.startsWith('neutral') &&
      (retreat || strat.nearestOppDist > 360) && !world.isMechStealthedFrom?.(mech, -1) &&
      !threats.nests.some(n => Math.hypot(goal.x - n.x, goal.y - n.y) < n.r));

    const urgent =
      isHuman || retreat ||
      mech.x < 130 ||
      mech.x > worldW - 130 ||
      mech.y < 130 ||
      mech.y > worldH - 130 ||
      threats.sniperRays.length > 0 ||
      threats.arrows.length > 0 ||
      threats.bossAoes.length > 0 ||
      strat.nearestOppDist < 175 ||
      Boolean(strat.kiting) ||
      Boolean(strat.target?.inPosition);

    let steerInfo;
    if (!botState.cachedPlan || urgent || recomputeSteer) {
      const dangerWeight = stance === 'defensive' ? 1.18 : stance === 'aggressive' ? 0.9 : 1.0;
      steerInfo = this._pickBestAngle(
        mech.x,
        mech.y,
        mech.angle || 0,
        crossing?.angle ?? strat.desiredAngle,
        worldW,
        worldH,
        ignoreHazards,
        threats,
        isHuman ? 20 : 16,
        dangerWeight,
        obstacles
      );
      botState.cachedPlan = steerInfo;
    } else {
      steerInfo = botState.cachedPlan;
    }

    const aaCfg = currentBasicAttack(mech);
    const aaPierceWalls = hero?.basicWallPierce ?? Boolean(aaCfg.wallPierce);
    const heroReach = aaCfg.melee ? meleeReach(nextBasicRange(mech, aaCfg)) : aaCfg.range * .98;
    const canReach = en => en && !en.intangible && en.dist <= heroReach &&
      (aaPierceWalls || !lineBlockedByWalls(mech.x, mech.y, en.x, en.y, obstacles));
    let focus = strat.target?.foe || strat.nearestOpp;
    if (opponentLevel === 'expert' && !retreat) {
      // Every ally can independently identify the same vulnerable target.
      // Use only the filtered list and keep the original shot on a tie.
      for (const foe of threats.enemies) {
        if (foe.hpPct > .5 || foe.shield || !canReach(foe)) continue;
        if (!canReach(focus) || focus.shield || foe.hpPct < focus.hpPct) focus = foe;
      }
    }
    const combat = focus === strat.nearestOpp ? strat : { ...strat, nearestOpp: focus, nearestOppDist: focus.dist };
    const skills = evaluateSkills(world, mech, steerInfo, threats, combat, mech.angle || 0, stance);

    let reason = strat.reason;
    if (steerInfo.straightDanger > 0 && steerInfo.danger === 0) {
      reason = '急转避险';
    } else if (skills.wantsUlt) {
      reason = '开启大招';
    }

    const hpRatio = mech.maxHp > 0 ? clamp((mech.hp ?? mech.maxHp) / mech.maxHp, 0, 1) : 1;
    const hidingLowHp = hpRatio < 0.30 && Boolean(world?.isMechStealthedFrom?.(mech, 1 - (mech.team ?? TEAM_BLUE)));

    const opponent = canReach(focus) ? focus : threats.enemies.find(canReach);
    const oppVisible = Boolean(opponent);

    const structInRange = Boolean(
      strat.primarySiegeStruct &&
      !strat.primarySiegeStruct.destroyed &&
      strat.canShootStructure &&
      canTargetStructure(world, strat.primarySiegeStruct, mech)
    );

    const camp = strat.target?.campObj || strat.passingShot;
    const campInRange = Boolean(
      camp?.alive &&
      Math.hypot(camp.x - mech.x, camp.y - mech.y) <= aaCfg.range + (camp.r || 28) + 12 &&
      (aaPierceWalls || !lineBlockedByWalls(mech.x, mech.y, camp.x, camp.y, obstacles))
    );

    const minion = !oppVisible && !structInRange && nearestMinion(world, mech, aaCfg.range);
    const soldier = minion && !leaveLastHit(world, mech, minion) && minion;
    const wantsAttack = !hidingLowHp && Boolean(oppVisible || structInRange || campInRange || soldier);
    const siegeWindow = structInRange && hasSiegeWave(world, strat.primarySiegeStruct) &&
      (!oppVisible || opponent.hpPct > .28);
    const primaryTarget = oppVisible && !siegeWindow
      ? opponent
      : (structInRange ? strat.primarySiegeStruct : soldier || (campInRange ? camp : strat.nearestOpp));

    const attackAim = wantsAttack
      ? this._computePredictiveAim(mech, primaryTarget, aaCfg.melee ? 0 : (aaCfg.speed || 1040), aaPierceWalls, obstacles)
      : null;
    const rangedTarget = skills.siegeAim || focus || primaryTarget;
    const skillAim1 = skills.wantsS1 && (skills.siegeAim || skills.sk0?.kind === 'volley' || skills.sk0?.kind === 'current')
      ? this._computePredictiveAim(mech, rangedTarget, skills.sk0.speed || 760, canFlyOverWall(world, mech, skills.sk0), obstacles)
      : null;
    let skillDistance2 = null;
    let skillAim2 = skills.wantsS2 && skills.sk1?.kind === 'volley'
      ? this._computePredictiveAim(mech, rangedTarget, skills.sk1.speed || 760, Boolean(skills.sk1.wallPierce), obstacles)
      : null;
    if (skills.wantsS2 && skills.sk1?.id === 'pulse_e' && focus && focus.dist <= 360) {
      skillAim2 = this._computePredictiveAim(mech, focus, skills.sk1.dashDist / skills.sk1.dashDur, true, obstacles);
      skillDistance2 = drumReach(world, mech, focus, skills.sk1, skillAim2);
    }
    if (skills.wantsS2 && skills.sk1?.id === 'barrage_e') {
      const glide = escapeGlide(world, mech, focus, threats, skills.sk1);
      if (glide) {
        skillAim2 = glide.angle;
        skillDistance2 = glide.distance;
      } else skills.wantsS2 = false;
    }
    const ultAim = skills.wantsUlt && (mech.ownSkill === 'barrage' || mech.ownSkill === 'sniper' || mech.ownSkill === 'decoy')
      ? this._computePredictiveAim(mech, skills.ultSiegeAim || focus || primaryTarget, mech.ownSkill === 'barrage' ? (SKILL_CONFIG.barrageSpeed || 740) : 0, mech.ownSkill === 'sniper', obstacles)
      : null;

    const uncontested = strat.nearestOppDist > 500 && !threats.arrows.length &&
      !threats.sniperRays.length && !threats.bossAoes.length &&
      !threats.mineZones.length && !threats.frostZones.length;
    let wait = null;
    if (Number.isFinite(strat.target?.guardAngle) && uncontested && !steerInfo.danger) {
      wait = { angle: strat.target.guardAngle, throttle: 0 };
    }
    if (strat.target?.kind === 'siege_turret' && !crossing && (!steerInfo.danger || uncontested)) {
      const tower = strat.primarySiegeStruct;
      const lead = role === 'warrior' && threats.allies.some(a => a.dist < 280);
      wait = waitForCover(world, tower, mech, { lead, rejoining: strat.target.rejoining });
      if (wait && strat.kiting && !wait.throttle) wait = null;
      if (wait) reason = wait.throttle ? '退出射程' : '等兵进圈';
    }
    if (!wait && strat.target?.kind !== 'siege_turret' && !crossing) {
      const gun = world.structures?.find(s => !s.destroyed && s.kind === 'turret' &&
        s.team !== mech.team && s.lockedTargetId === mech.id);
      if (gun) {
        wait = waitForCover(world, gun, mech);
        if (wait) reason = '退出射程';
      }
    }
    // Once the feet are in place, don't step back and forth across a
    // computed firing point. A defender, warning or loss of cover breaks
    // the stance immediately. Re-evaluate the lock even between shots.
    if (!wait && structInRange && strat.target?.inPosition && primaryTarget === strat.target.structObj &&
        Number.isFinite(attackAim) && uncontested && !steerInfo.danger &&
        !world.structures.some(s => !s.destroyed && s.lockedTargetId === mech.id)) {
      wait = { angle: attackAim, throttle: 0 };
      reason = strat.reason;
    }
    if (!wait && campInRange && strat.target?.inPosition && primaryTarget === strat.target.campObj &&
        Number.isFinite(attackAim) && !strat.kiting && strat.nearestOppDist > Math.max(220, aaCfg.range * 0.65) &&
        !steerInfo.danger && !threats.sniperRays.length && !threats.bossAoes.length) {
      wait = { angle: attackAim, throttle: 0 };
      reason = strat.reason;
    }
    if (!wait && goal?.kind === 'rally' && goal.inPosition && !steerInfo.danger &&
        !strat.kiting && !threats.bossAoes.length && !threats.sniperRays.length) {
      wait = { angle: attackAim ?? mech.angle, throttle: 0 };
    }
    // Bots move along the actual turn, so brake on a sharp bend before
    // taking the next safe segment. Player controls never wait to turn.
    if (!wait && !isHuman && uncontested && strat.target?.rejoining && !crossing &&
        Math.cos(steerInfo.angle - mech.angle) < .95) {
      wait = { angle: steerInfo.angle, throttle: 0 };
    }
    if (retreat) {
      // Keep the route when striking a pursuer. Do not dash back into
      // a camp, spend a spell on a tower or stop to wait for an escort.
      const rear = opponent || strat.passingShot;
      const attack = !hidingLowHp && !!rear;
      const angle = wait?.angle ?? steerInfo.angle;
      const hunter = mech.ownSkill === 'hunt' && !hidingLowHp;
      const guard = hunter && skills.wantsS2 && threats.arrows.some(a => a.blockable);
      const dash = hunter && !guard && retreatPounce(world, mech, strat, threats, angle);
      return { angle, throttle: 1, boost: false, target: strat.target,
        attack, attackAim: attack ? this._computePredictiveAim(mech, rear, aaCfg.melee ? 0 : aaCfg.speed, aaPierceWalls, obstacles) : null,
        phase: skills.wantsUlt && ['ghost', 'shield', 'decoy'].includes(mech.ownSkill),
        skill1: dash, skillAim1: angle, skill2: guard, reason: strat.reason,
        ...closeBehind(world, mech, strat.nearestOpp) };
    }
    // In a relaxed solo match, leave a beat between offensive skills.
    // Healing, recall, last-hitting and dodging keep their normal timing.
    const casual = opponentLevel === 'casual' && !siegeWindow && focus?.dist <= 430;
    if (casual) {
      if (!(botState.lastContact >= world.simTime - .9)) botState.noticedAt = world.simTime;
      botState.lastContact = world.simTime;
    }
    const reaction = casual ? world.simTime - botState.noticedAt : Infinity;
    const hold = casual && (reaction < .6 || mech.nextTactic > world.simTime);
    const first = !hold && skills.wantsS1;
    const second = !hold && skills.wantsS2 && !(casual && first);
    return {
      angle: wait?.angle ?? steerInfo.angle,
      throttle: wait?.throttle ?? skills.throttle ?? 1,
      boost: false,
      attack: wantsAttack && (!oppVisible || reaction >= .32),
      preyId: mech.ownSkill === 'hunt' && !siegeWindow ? opponent?.id : undefined,
      skill1: first,
      skill2: second,
      phase: skills.wantsUlt && (!casual || (!hold && !first && !second)),
      spaced: casual,
      attackAim,
      skillDistance1: skills.distance,
      skillDistance2,
      skillAim1: skills.sk0.aim ? skills.aim : skillAim1,
      skillAim2: skills.sk1.aim ? skills.aim : skillAim2,
      ultAim: skills.sk0.aim ? skills.aim : ultAim,
      portal: crossing?.portal,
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
      tailReadyTimer: rawState.tailReadyTimer || 0,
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
      shellGuardTimer: rawState.shellGuardTimer || 0,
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
      weather: rawState.weather,
      blazeZones: rawState.blazeZones,
      decoys: rawState.decoys,
      barrageArrows: rawState.barrageArrows,
      swoops: rawState.swoops,
      groundMarks: rawState.groundMarks,
      streams: rawState.streams,
      zones: rawState.zones,
    }, self, { recomputeSteer: true });
  }
}
