import { fieldAim } from './field-aim.js';
import { chargeJoint, playRiver, saveBreakSkill } from './river-tactics.js';
import { readGround } from './terrain-tactics.js';
import { readCounter } from './expert-counter.js';
import { drawPursuit } from './counterplay.js';
import { openShortcut, vaultRidge, closeBehind } from './pass-tactics.js';
import { drumReach, escapeGlide, fanFire, pressureAngle, riskyLanding, waveCast } from './ai-skills.js';
import { retreatPounce } from './beast-tactics.js';
import { canStartRecall, inHomeSpring } from './recall.js';
import { fieldMeal, recoveringInTime } from './field-recovery.js';
import { lureStep, shoreRoute } from './shore-tactics.js';
import { canFlyOverWall } from '../core/skill-targeting.js';
import { canTargetStructure, hasSiegeWave } from '../core/siege.js';
import { routePastGate, towerFooting, veilStep } from './tower-footing.js';
import { heroFiringRange } from './team-play.js';
import { nearestMinion } from './minions.js';
import { planCrossing } from './crossings.js';
import {
  AI_READY_HP_RATIO,
  ARENA_OBSTACLES,
  BEAST_SPACING,
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_ROSTER,
  currentBasicAttack,
  SKILL_CONFIG,
  SKILL_TYPES,
  TEAM_BLUE,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { findNavNextWaypoint } from '../core/nav-graph.js';
import { collectLocalThreats, createThreatScratch, shelterAhead } from './ai-perception.js';
import {
  computePredictiveAim,
  evaluateSkills,
  pickBestAngle,
  nearLiveGun,
  selectStrategicTarget,
} from './ai-steering.js';

export { planCrossing };

function turningIntoFire(world, unit) {
  const x = unit.x + 28 * Math.cos(unit.angle), y = unit.y + 28 * Math.sin(unit.angle);
  for (const s of world.structures || []) {
    if (s.destroyed || s.team === unit.team) continue;
    const r2 = s.attackRange ** 2;
    if ((s.x - x) ** 2 + (s.y - y) ** 2 <= r2 &&
        (s.x - unit.x) ** 2 + (s.y - unit.y) ** 2 > r2) return true;
  }
  return false;
}

function inLineOfFire({ x, y }, threats, trading = false) {
  return threats.arrows.some(a => !(trading && a.stone) && pointToSegmentDistSq(x, y, a.x, a.y, a.nx2, a.ny2) < a.r ** 2) ||
    threats.sniperRays.some(r => pointToSegmentDistSq(x, y, r.x1, r.y1, r.x2, r.y2) < r.w ** 2);
}

function warned(point, threats, trading) {
  const covers = z => (point.x - z.x) ** 2 + (point.y - z.y) ** 2 < (z.r + HEAD_R + 18) ** 2;
  return inLineOfFire(point, threats, trading) || threats.bossAoes.some(covers) ||
    threats.mineZones.some(covers) || threats.frostZones.some(covers);
}

// Commit to one short sidestep. Don't alternate left and right when
// consecutive arrows disagree on the best way around a stationary ally.
// A new obstacle or a safer exit cancels the step immediately.
function dodgeStep(world, unit, state, threats, steering, trading) {
  const warning = warned(unit, threats, trading);
  const now = world.simTime || 0;
  if (!warning && !(state.stepUntil > now)) return null;
  const step = angle => ({ x: unit.x + Math.cos(angle) * 38, y: unit.y + Math.sin(angle) * 38 });
  if (state.stepUntil > now && now > state.steppedAt) {
    const next = step(state.stepAngle);
    if (!lineBlockedByWalls(unit.x, unit.y, next.x, next.y, world.obstacles || [], HEAD_R - .01) &&
        !threats.blockers.some(b => (b.x - next.x) ** 2 + (b.y - next.y) ** 2 < BEAST_SPACING ** 2) &&
        (!warned(next, threats, trading) || (warning && warned(step(steering.angle), threats, trading)))) {
      return state.stepAngle;
    }
  }
  state.steppedAt = now;
  state.stepUntil = warning ? now + .16 : 0;
  state.stepAngle = steering.angle;
  return warning ? steering.angle : null;
}

// In a retreat the line to the waypoint may pass straight through a
// teammate. Keep to one shoulder until clear. This is a preference for
// the hazard scan, never a forced step through a wall or an incoming hit.
function passAlly(mech, state, blockers, angle) {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  let distance = BEAST_SPACING + 52, ally = null, cross = 0;
  for (const other of blockers) {
    if (other.team !== mech.team) continue;
    const dx = other.x - mech.x, dy = other.y - mech.y;
    const side = sa * dx - ca * dy;
    if (dx * ca + dy * sa <= 0 || Math.abs(side) >= BEAST_SPACING) continue;
    const d = Math.hypot(dx, dy);
    if (d >= distance) continue;
    ally = other;
    distance = d;
    cross = side;
  }
  if (!ally) {
    state.companion = null;
    return angle;
  }
  const around = Math.atan2(ally.y - mech.y, ally.x - mech.x);
  if (state.companion !== ally || state.shoulder * cross < -BEAST_SPACING * .7) {
    state.companion = ally;
    const turn = Math.abs(cross) > 9 ? cross : Math.sin((mech.strideAngle ?? mech.angle) - around);
    state.shoulder = turn < 0 ? -1 : 1;
  }
  return around + state.shoulder * Math.asin(Math.min(1, (BEAST_SPACING + 4) / distance));
}

// A clear bend is enough. Never stop for a channel under a tower,
// beside a hunting pack, or on an incoming line of fire.
function restPlan(world, unit, strat, threats) {
  const target = strat.target;
  if (target?.kind !== 'fountain') return null;
  const { x, y } = unit;
  const channel = unit.recallTimer > 0;
  // Step away from a newly visible threat, without dropping the spring
  // as our destination. Finish a recall already inside its last beat.
  if (!target.home && (!channel || unit.recallTimer > .18) && threats.enemies.some(e => e.hook)) return null;
  if (channel && unit.recallTimer > .18 && (
    threats.enemies.some(e => e.dist < 420 && !lineBlockedByWalls(x, y, e.x, e.y, world.obstacles)) ||
    threats.bossAoes.some(a => Math.hypot(a.x - x, a.y - y) < a.r + HEAD_R) || inLineOfFire(unit, threats)
  )) return null;
  if (!target.home && !channel) {
    if (target.dist < 760 || !canStartRecall(unit) || unit.attackAnimTimer > 0 ||
        unit.combatDelay > 1.8 || strat.nearestOppDist < 450 || strat.passingShot ||
        threats.bossAoes.length || threats.mineZones.some(m => Math.hypot(m.x - x, m.y - y) < m.r + HEAD_R) ||
        inLineOfFire(unit, threats) || nearestMinion(world, unit, 265) ||
        world.structures?.some(s => s.team !== unit.team && !s.destroyed && Math.hypot(s.x - x, s.y - y) <= s.attackRange) ||
        world.neutrals?.some(c => c.alive && Math.hypot(c.x - x, c.y - y) < 255 &&
          !lineBlockedByWalls(x, y, c.x, c.y, world.obstacles))) return null;
  }
  const resting = !channel && !target.home && recoveringInTime(world, unit);
  return { angle: unit.angle, throttle: 0, boost: false, attack: false, phase: false, skill1: false, skill2: false,
    target, reason: target.home ? '泉内疗伤' : resting ? '就地调息' : '回城中',
    recall: !channel && !target.home && !resting, holdRecovery: !resting };
}

export function botDifficulty(world, mech) {
  if (world.practice?.exchange?.rival === mech) return world.practice.exchange.difficulty;
  if (mech.kind !== 'bot' || world.practice) return 'standard';
  const friendly = world.duelMode ? world.coopTeam : world.preferredTeam;
  return mech.team === friendly ? 'standard' : world.difficulty;
}

function readySlots(mech) {
  const cd = mech.skillCooldowns;
  return (cd[0] <= 0 ? 1 : 0) | (cd[1] <= 0 ? 2 : 0) | (cd[2] <= 0 ? 4 : 0);
}

function nearEnemyGate(world, mech) {
  // A defender crossing the ring or the last guard falling can reverse
  // a siege decision even while the next shot is still cooling down.
  for (const s of world.structures || []) {
    if (s.destroyed || s.team === mech.team) continue;
    if (s.lockedTargetId === mech.id ||
        (s.x - mech.x) ** 2 + (s.y - mech.y) ** 2 <= (s.attackRange + BEAST_SPACING) ** 2) return true;
  }
  return false;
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

  _collectLocalThreats(snapshot, self, hx, hy, maxRange, expert) {
    return collectLocalThreats(this._threatScratch, snapshot, self, hx, hy, maxRange, expert);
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

  decideForMech(world, mech, { recomputeSteer = true, followThrough = false } = {}) {
    if (!mech || mech.dead) {
      return { angle: mech?.angle || 0, boost: false, attack: false, skill1: false, skill2: false, phase: false, attackAim: null, skillAim1: null, skillAim2: null, ultAim: null, target: null, reason: '' };
    }
    const level = botDifficulty(world, mech);
    const state = this._getMechState(mech.id);
    const walk = mech.skillCooldowns && mech.kind === 'bot' && !mech.linkPilot && !world.practice && level !== 'expert';
    // Between swings only the feet may carry on. Never replay a target,
    // aim, cast, recall or portal order across a visibility boundary.
    if (walk && followThrough && state.stride && state.obstacles === world.obstacles &&
        world.simTime > state.readAt && world.simTime - state.readAt <= 1 / 30 + 1e-8 &&
        state.signal === world.teamSignals?.[mech.team] && state.hp === mech.hp &&
        !mech.abilityWindup && !mech.impulse && !mech.dashTimer && !mech.recallTimer &&
        !mech.returningToSpring && !mech.voltStunTimer &&
        state.ready === readySlots(mech) && !nearEnemyGate(world, mech)) return state.stride;

    const plan = this._readField(world, mech, state, level, recomputeSteer);
    // A lure must notice the exact step where the pursuer stops.
    if (walk && !state.coverRoute && !plan.recall && plan.portal == null) {
      state.readAt = world.simTime;
      state.hp = mech.hp;
      state.signal = world.teamSignals?.[mech.team];
      state.ready = readySlots(mech);
      const motion = state.stride ??= {};
      motion.angle = plan.angle;
      motion.throttle = plan.throttle;
      motion.holdRecovery = plan.holdRecovery;
    } else state.readAt = -Infinity;
    return plan;
  }

  _readField(world, mech, botState, opponentLevel, recomputeSteer) {
    const worldW = world.worldW || WORLD_W;
    const worldH = world.worldH || WORLD_H;
    const obstacles = world.obstacles || ARENA_OBSTACLES;
    const isHuman = mech.kind !== 'bot';
    if (opponentLevel === 'expert') recomputeSteer = true;
    const stance = isHuman ? (world.aiStance || 'balanced') : 'balanced';
    const sensorRange = isHuman ? 340 : 320;
    const hero = HERO_ROSTER[mech.heroIdx ?? DEFAULT_HERO_IDX] || HERO_ROSTER[DEFAULT_HERO_IDX];
    const role = mech.role || hero?.role || 'mage';
    const threats = this._collectLocalThreats(world, mech, mech.x, mech.y, sensorRange, opponentLevel === 'expert');
    if (botState.obstacles !== obstacles) {
      botState.obstacles = obstacles;
      botState.cachedPlan = null;
      recomputeSteer = true;
    }
    const strat = this._selectStrategicTarget(world, mech, threats, botState, !recomputeSteer);
    drawPursuit(world, mech, threats, strat, botState);
    if (mech.landing && chargeJoint(world, mech)) {
      return { angle: mech.angle, throttle: 0, skill1: true, target: strat.target, reason: '合鼓破堤' };
    }
    if (mech.ownSkill === 'quill') {
      const foe = strat.nearestOpp;
      const now = world.simTime;
      // Appearing from brush should not provoke a perfect dodge
      // on the discovery frame, even after a long unseen windup.
      if (!foe?.hook) botState.tail = null;
      else {
        const last = botState.tail;
        if (!last || last.id !== foe.id || now - last.at > .1 || now < last.at) {
          botState.tail = { id: foe.id, since: now, at: now };
        }
        botState.tail.at = now;
        foe.readTail = now - botState.tail.since >= .13;
      }
    }
    const retreat = strat.target?.kind === 'fountain' || strat.target?.kind === 'withdraw';
    threats.escaping = retreat && nearLiveGun(mech.x, mech.y, threats);
    threats.strafing = strat.kiting || (strat.target?.kind === 'intercept' && !currentBasicAttack(mech).melee);
    threats.waypoint = strat.waypoint;
    threats.home = retreat && strat.target.dist < 490 ? strat.target : null;
    if (!(mech.combatDelay > 0)) {
      botState.feedUntil = undefined;
    } else if (mech.hp < mech.maxHp * AI_READY_HP_RATIO && !world.practice &&
               !threats.escaping && !warned(mech, threats, false) &&
               !threats.enemies.some(e => e.hook)) {
      const meal = fieldMeal(world, mech, botState, strat);
      if (meal) return meal;
    }
    if (retreat) {
      const rest = restPlan(world, mech, strat, threats);
      if (rest) return rest;
    }
    // A screen on a safe retreat line can break pursuit. Never replace
    // the destination or steer a wounded beast back into a firing line.
    const breakingAway = retreat && !strat.target.home && strat.nearestOppDist < 560;
    const veil = threats.cover || (breakingAway && shelterAhead(world, mech, threats.enemies, strat.desiredAngle));
    if (retreat && veil && !strat.target.home && !warned(veil, threats, false)) {
      const dx = veil.x - mech.x, dy = veil.y - mech.y;
      const bearing = Math.atan2(dy, dx);
      if (dx * dx + dy * dy <= (veil.radius ?? veil.r) ** 2) strat.silent = true;
      else if (Math.cos(bearing - strat.desiredAngle) > .57 &&
               ((veil.kind === 'steam' && threats.escaping) || !nearLiveGun(veil.x, veil.y, threats))) {
        strat.desiredAngle = bearing;
        strat.silent = true;
      }
    }
    const counter = threats.expert && readCounter(world, mech, threats, botState, warned);
    if (counter?.reason) return { ...counter, target: strat.target };
    if (threats.cover && !world.practice && !warned(mech, threats, false) && !warned(threats.cover, threats, false)) {
      const escape = veilStep(world, mech, threats.cover, threats);
      if (escape) { escape.target = strat.target; return escape; }
    }
    const path = planCrossing(world, mech, strat.target, strat.nearestOppDist, threats.enemies);
    // A shortcut never takes precedence over dodging an observed attack.
    const crossing = path && !warned(mech, threats) &&
      !world.portals.some(site => warned(site, threats)) ? path : null;
    const passingCamp = botState.saveBreakUntil > world.simTime && world.dryBanks &&
      strat.nearestOppDist > 550 && strat.target?.kind === 'neutral_buff' &&
      !counter && !warned(mech, threats);
    const shortcut = !counter && !crossing && !passingCamp && strat.target?.kind !== 'river' &&
      (openShortcut(world, mech, strat, threats) || vaultRidge(world, mech, strat, threats, retreat));
    if (shortcut) return shortcut;
    const ignoreHazards = isMechIntangible(mech);
    const goal = strat.target;
    const aaCfg = currentBasicAttack(mech);
    const hunting = !ignoreHazards && !crossing && goal?.campObj;
    const lure = hunting && lureStep(world, mech, botState, strat, threats, aaCfg);
    if (!hunting) botState.shore = null;
    if (!ignoreHazards && !crossing && !hunting && threats.water.zones.length) {
      shoreRoute(world, mech, hero, strat, threats, retreat);
    }
    threats.avoidNests = Boolean(threats.nests?.length && goal && !goal.campObj &&
      !goal.inPosition && !crossing && !goal.kind?.startsWith('neutral') &&
      (retreat || strat.nearestOppDist > 360) && !world.isMechStealthedFrom?.(mech, -1) &&
      !threats.nests.some(n => Math.hypot(goal.x - n.x, goal.y - n.y) < n.r));

    if ((!isHuman || world.aiEnabled) && !world.practice && !crossing && !ignoreHazards && !lure && !botState.coverRoute &&
        !warned(mech, threats, false)) readGround(world, mech, hero, strat, threats, retreat);

    const changedOrder = botState.order !== goal?.kind || botState.crossing !== Boolean(crossing);
    botState.crossing = Boolean(crossing);
    botState.order = goal?.kind;
    if (!retreat || crossing || ignoreHazards) botState.companion = null;
    const urgent =
      crossing || changedOrder || isHuman || retreat || lure ||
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
        crossing?.angle ?? (retreat && !ignoreHazards
          ? passAlly(mech, botState, threats.blockers, strat.desiredAngle) : strat.desiredAngle),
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

    const aaPierceWalls = hero?.basicWallPierce ?? Boolean(aaCfg.wallPierce);
    const canReach = en => en && !en.intangible && en.dist <= heroFiringRange(mech, aaCfg, world.weather, en) &&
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
    // Save rescue spells for allies who cannot safely recover in the spring.
    // Keep the real HP and position for formation, relays and manual casts.
    if (role === 'support') {
      for (const ally of threats.allies) {
        if (ally.hpPct >= .85 || !inHomeSpring(ally)) continue;
        ally.resting = !warned(ally, threats) && !nearestMinion(world, ally, 265) &&
          !threats.enemies.some(e => Math.hypot(e.x - ally.x, e.y - ally.y) < 520);
      }
    }
    const skills = evaluateSkills(world, mech, steerInfo, threats, combat, mech.angle || 0, stance);

    let reason = crossing ? '借道传送' : steerInfo.terrain || strat.reason;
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

    const soldier = strat.soldier;
    const wantsAttack = !hidingLowHp && Boolean(oppVisible || structInRange || campInRange || soldier);
    const siegeWindow = structInRange && hasSiegeWave(world, strat.primarySiegeStruct) &&
      (!oppVisible || opponent.hpPct > .28);
    const clearing = soldier && !siegeWindow && (goal?.kind === 'clear_wave' ||
      goal?.kind === 'defend_tower' || goal?.kind === 'defend_base') &&
      (!opponent || (opponent.hpPct > .32 && opponent.dist > 210 && soldier.hp <= aaCfg.dmg));
    const primaryTarget = clearing ? soldier : oppVisible && !siegeWindow
      ? opponent
      : (structInRange ? strat.primarySiegeStruct : soldier || (campInRange ? camp : strat.nearestOpp));

    const attackAim = wantsAttack
      ? this._computePredictiveAim(mech, primaryTarget, aaCfg.melee ? 0 : (aaCfg.speed || 1040), aaPierceWalls, obstacles)
      : null;
    const rangedTarget = skills.siegeAim || focus || primaryTarget;
    const skillAim1 = skills.wantsS1 && (skills.siegeAim || skills.sk0?.kind === 'volley' || skills.sk0?.kind === 'current')
      ? this._computePredictiveAim(mech, rangedTarget, skills.sk0.speed || 760,
        skills.sk0.loft > 0 || canFlyOverWall(threats.water, mech, skills.sk0), obstacles)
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
      const glide = skills.glide || escapeGlide(world, mech, focus, threats, skills.sk1);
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
    // A healthy pilot can trade a small stone for a confirmed shot.
    // Shielding, recall, larger projectiles and low health still react.
    const trading = hpRatio >= .62 && wantsAttack && !oppVisible;
    // A passing arrow cannot hit a shade. Start checking the lane again
    // before materialising, while there is still time to move aside.
    const phasing = mech.ghostTimer > .3;
    if (phasing) botState.stepUntil = 0;
    const sidestep = retreat || crossing || phasing || goal?.campObj ? null
      : dodgeStep(world, mech, botState, threats, steerInfo, trading);
    const warning = sidestep != null;
    if (warning && sidestep !== steerInfo.angle) steerInfo = { ...steerInfo, angle: sidestep };
    let wait = null;
    // The hunter has already swept this short sidestep for bodies,
    // walls and gunfire. A long steering ray beyond the safe rim can
    // turn it back into the animal. At a sharp bend pivot first.
    if (lure?.tell && !goal.inPosition) {
      const angle = strat.desiredAngle;
      wait = { angle, throttle: Math.cos(angle - mech.angle) < .45 ? 0 : 1 };
      reason = strat.reason;
    }
    if (Number.isFinite(strat.target?.guardAngle) && uncontested && !warning && !steerInfo.danger) {
      wait = { angle: strat.target.guardAngle, throttle: 0 };
      reason = strat.reason;
    }
    if (!wait && !crossing && !ignoreHazards && (retreat || goal?.kind === 'escort') &&
        !warning && (!retreat || !warned(mech, threats))) {
      wait = routePastGate(world, mech, goal, botState, threats);
    }
    if (!wait && !crossing && !retreat) {
      const footing = towerFooting(world, mech, botState, strat, steerInfo, threats, attackAim,
        oppVisible || Boolean(soldier), warning ? point => warned(point, threats, trading) : null);
      if (footing) {
        wait = footing;
        if (warning && footing.throttle) botState.stepAngle = footing.angle;
        if (footing.reason) reason = footing.reason;
      }
    }

    // Pivot between shots before moving. A full-speed U-turn would
    // first step into the pursuer's melee reach.
    if ((botState.coverRoute || strat.openGap) && !wait && !warning && !crossing && !isHuman &&
        Math.cos(steerInfo.angle - mech.angle) < 0) {
      wait = { angle: steerInfo.angle, throttle: 0 };
    }
    const canPlant = !strat.kiting && !warning;
    // At the far limit, follow a fleeing defender for a few steps
    // before stopping. A narrow change of range can't toggle our feet.
    const shooter = !aaCfg.melee && (role === 'marksman' || role === 'mage');
    const holding = shooter && botState.firingAt != null && botState.firingAt === opponent?.id;
    const heroReach = heroFiringRange(mech, aaCfg, world.weather, opponent);
    const settled = shooter ? primaryTarget === opponent && opponent?.dist <= heroReach - (holding ? 4 : 46)
      : goal?.inPosition || opponent?.dist < heroReach - 18;
    botState.firingAt = null;
    if (!wait && goal?.kind === 'intercept' && !ignoreHazards && canPlant && opponent && settled && Number.isFinite(attackAim)) {
      wait = { angle: attackAim, throttle: 0 };
      if (shooter) botState.firingAt = opponent.id;
    }
    // Once the feet are in place, don't step back and forth across a
    // computed firing point. A defender, warning or loss of cover breaks
    // the stance immediately. Re-evaluate the lock even between shots.
    if (!wait && structInRange && strat.target?.inPosition && primaryTarget === strat.target.structObj &&
        Number.isFinite(attackAim) && canPlant && strat.nearestOppDist > 285 && !steerInfo.danger &&
        !world.structures.some(s => !s.destroyed && s.lockedTargetId === mech.id)) {
      wait = { angle: attackAim, throttle: 0 };
      reason = strat.reason;
    }
    if (!wait && campInRange && strat.target?.inPosition && primaryTarget === strat.target.campObj &&
        Number.isFinite(attackAim) && !strat.kiting && strat.nearestOppDist > Math.max(220, aaCfg.range * 0.65) &&
        !steerInfo.danger && !threats.sniperRays.length && (!threats.bossAoes.length || lure?.tell)) {
      wait = { angle: attackAim, throttle: 0 };
      reason = strat.reason;
    }
    if (!wait && goal?.kind === 'clear_wave' && goal.inPosition && soldier && canPlant && !opponent) {
      wait = { angle: attackAim ?? mech.angle, throttle: 0 };
    }
    if (!wait && goal?.kind === 'rally' && goal.inPosition && !warning && !steerInfo.danger &&
        !strat.kiting && !threats.bossAoes.length && !threats.sniperRays.length) {
      wait = { angle: attackAim ?? mech.angle, throttle: 0 };
    }
    // A bot walks along its current heading while turning. Take a gentle
    // curve at speed, but pivot before reversing into another tower ring.
    // Use the final footing, including a step away from the first gun.
    if (!isHuman && uncontested && !crossing && (strat.target?.rejoining || wait?.throttle > 0)) {
      const angle = wait?.angle ?? steerInfo.angle;
      if (Math.cos(angle - mech.angle) < .55 && (strat.target?.rejoining || turningIntoFire(world, mech))) {
        wait = { angle, throttle: 0 };
      }
    }
    if (retreat) {
      // Keep the route when striking a pursuer. Do not dash back into
      // a camp, spend a spell on a tower or stop to wait for an escort.
      const rear = opponent || strat.passingShot;
      const attack = !strat.silent && !hidingLowHp && !!rear;
      const angle = wait?.angle ?? steerInfo.angle;
      const hunter = mech.ownSkill === 'hunt' && !hidingLowHp;
      const guard = hunter && skills.wantsS2 && threats.arrows.some(a => a.blockable);
      const dash = hunter && counter?.reserve !== 0 && !guard && retreatPounce(world, mech, strat, threats, angle);
      return { angle, throttle: wait?.throttle ?? 1, boost: false, target: strat.target,
        attack, attackAim: attack ? this._computePredictiveAim(mech, rear, aaCfg.melee ? 0 : aaCfg.speed, aaPierceWalls, obstacles) : null,
        phase: skills.wantsUlt && ['ghost', 'shield', 'decoy'].includes(mech.ownSkill),
        skill1: dash, skillAim1: angle, skill2: guard, reason: !wait && steerInfo.terrain || strat.reason,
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
    const sweep = !warning && !siegeWindow && waveCast(world, mech, strat, skills);
    let qAim = sweep?.angle ?? skills.aim ?? skillAim1;
    let qDistance = sweep?.distance ?? skills.distance;
    let eAim = skills.sk1.aim ? skills.aim : skillAim2;
    if (!isHuman && !hold && !warning && !sweep && !clearing && !siegeWindow && focus &&
        !world.practice && !mech.landing && !(mech.dashTimer > 0 || mech.castAnimTimer > 0)) {
      const q = skills.wantsS1 && counter?.reserve !== 0;
      const e = !q && skills.wantsS2 && counter?.reserve !== 1;
      const option = q || e ? pressureAngle(world, mech, focus, threats, q ? skills.sk0 : skills.sk1,
        q ? qAim : eAim, q ? qDistance : skillDistance2) : null;
      if (option && !warned(option, threats, false)) {
        if (q) { qAim = option.angle; qDistance = option.distance; }
        else { eAim = option.angle; skillDistance2 = option.distance; }
      }
    }
    const first = counter?.reserve !== 0 && !hold && (skills.wantsS1 || Boolean(sweep)) &&
      !riskyLanding(world, mech, 0, skills.sk0, qAim, qDistance);
    const second = counter?.reserve !== 1 && !hold && skills.wantsS2 && !(casual && first) &&
      !riskyLanding(world, mech, 1, skills.sk1, eAim, skillDistance2);
    if (second && !warning && !world.practice && focus?.dist < 450 && !skills.siegeAim && skills.sk1?.kind === 'mine_cluster') {
      const fire = fanFire(world, mech, world.getMechById?.(focus?.id) ?? focus, skills.sk1, eAim);
      if (fire != null) { eAim = fire; reason = '点燃退路'; }
    }
    const plan = {
      angle: wait?.angle ?? steerInfo.angle,
      throttle: wait?.throttle ?? skills.throttle ?? 1,
      boost: false,
      attack: wantsAttack && (!oppVisible || reaction >= .32),
      preyId: mech.ownSkill === 'hunt' && !siegeWindow && !clearing ? opponent?.id : undefined,
      skill1: first,
      skill2: second,
      phase: counter?.reserve !== 2 && skills.wantsUlt && (!casual || (!hold && !first && !second)),
      spaced: casual,
      attackAim,
      skillDistance1: qDistance,
      skillDistance2,
      skillAim1: qAim,
      skillAim2: eAim,
      ultAim: skills.sk0.aim ? skills.aim : ultAim,
      portal: crossing?.portal,
      coverReason: !warning && !wait && reason === strat.reason ? strat.coverReason : undefined,
      target: strat.target,
      reason,
    };
    const adjustField = (first || second || plan.phase) && !counter && !sweep && !siegeWindow &&
      !skills.siegeAim && !skills.ultSiegeAim && !crossing && (!(warning || clearing) || mech.abilityWindup > 0);
    if (passingCamp && !crossing && !warning && !siegeWindow) saveBreakSkill(mech, plan);
    else if (goal?.kind === 'river' && !counter && !crossing && !warning && !siegeWindow && !hold &&
        !(opponent?.hpPct < .32)) playRiver(world, mech, plan, threats, warned);
    else if (adjustField || (mech.ownSkill === 'stone' && (plan.phase || mech.abilityWindup > 0))) {
      fieldAim(world, mech, focus, threats, plan);
    }
    return plan;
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
