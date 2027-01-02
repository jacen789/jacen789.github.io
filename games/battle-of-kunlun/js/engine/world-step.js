import { canFinishHunt, waitForPounce } from './beast-tactics.js';
import { audience, screenSubject, watchingActor } from '../core/director.js';
import { updateMatchWeather } from '../core/river-weather.js';
import { stepRoamSky } from './roaming.js';
import { stepWeatherTrial } from './weather-trial.js';
import { wallAttacker } from './hero-combat.js';
import { stepRecall } from './recall.js';
import { brushAt, coverAt, hasSteam } from '../core/world-reactions.js';
import { publishField } from '../core/field-events.js';
import { isBrushExposed, nearbyScout } from '../core/team-sight.js';
import { attackCountdown, lineBlockedByWalls } from '../core/math.js';
import { stepBeastSkills } from './beast-skills.js';
import {
  CONTROL_TUNING,
  HERO_ROSTER,
  MOBA_BUFF_CONFIG,
  SKILL_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import {
  advancePulseKnockback,
  stepBotUltWindup,
  stepMechTurnAndMove,
  stepUnitDash,
} from './unit.js';
import {
  checkGraze,
  damageMech,
  resolveMechCollision,
  respawnHumanMech,
} from './combat.js';
import { stepGroundSkills } from './ground-skills.js';
import { stepBarrageArrows, stepSwoops } from './projectiles.js';
import { finishLanding } from './skill-executors.js';
import { performBasicAttack, basicAttackPlan } from './basic-attack.js';
import { inFront } from './melee.js';
import { assistPilot } from './solo-assist.js';
import { isAssisted } from '../core/battle-guide.js';
import { stepBlazeZones, stepDecoys } from './hazards.js';
import {
  activateHeroSkill,
  activateRecover,
  getFrostEffect,
  stepMechSkillTimers,
} from './skills.js';
import { checkClosingPhase, getTeamBase, stepStructuresAndNeutrals } from './objectives.js';

// The landing marks prey. Spending the empowered bite in the air
// usually consumes it before contact. Manual input remains immediate.
function computerAttack(world, mech, plan) {
  if (!plan.attack || mech.attackCd > 0 || waitForPounce(world, mech, plan.preyId)) return;
  if (plan.preyId != null && mech.spellbladeTimer > 0) {
    const bite = basicAttackPlan(world, mech, plan.attackAim ?? null);
    const first = inFront(world, mech, bite, mech.team)[0];
    if (first?.kind === 'field' && first.target.pushTime > 0) return;
  }
  performBasicAttack(world, mech, plan.attackAim ?? null);
}

// Multiple remote presses can arrive between two host steps. Treat
// simultaneous takeoff and drum as one airborne combo, preserving
// previously committed casts and the ordinary cooldown buffer.
const skillInputs = [
  ['s1Queued', 's1AimAngle', 's1Distance'], ['s2Queued', 's2AimAngle', 's2Distance'], ['fQueued', 'fAimAngle', 'fDistance'],
];
const drumOrder = [1, 0, 2], regularOrder = [0, 1, 2];

function playQueuedSkills(world, mech, input) {
  for (const slot of mech.ownSkill === 'pulse' ? drumOrder : regularOrder) {
    const [key, aim, distance] = skillInputs[slot];
    if (!input[key]) continue;
    const cd = mech.skillCooldowns[slot];
    if (cd > 0 && cd <= CONTROL_TUNING.phaseBuffer) continue;
    input[key] = false;
    if (cd <= 0) world.requestSkill(mech, slot, input[aim] ?? null, input[distance]);
    input[aim] = input[distance] = null;
    if (world.state !== 'playing' || mech.dead) break;
  }
}

export function isWorldMechInBush(world, mech) {
  return brushAt(world, mech);
}

export function isWorldMechStealthedFrom(world, mech, viewerTeam) {
  if (!mech || mech.dead || (mech.team ?? TEAM_RED) === viewerTeam) return false;
  if (mech.masked) return true;
  if (isBrushExposed(mech)) return false;
  const air = coverAt(world, mech);
  const cover = air || world.isMechInBush(mech);
  if (!cover || nearbyScout(world, mech, cover, viewerTeam)) return false;
  if (air) return true;
  for (const s of world.structures || []) {
    if (s.team !== viewerTeam || s.destroyed) continue;
    if ((s.x - mech.x) ** 2 + (s.y - mech.y) ** 2 <= s.attackRange ** 2 &&
        !lineBlockedByWalls(s.x, s.y, mech.x, mech.y, world.obstacles)) return false;
  }
  return true;
}

export function recordWorldHeroKill(world, mechId) {
  const sn = world.getMechById(mechId);
  const hIdx = sn?.heroIdx;
  if (!Number.isInteger(hIdx) || hIdx < 0 || hIdx >= HERO_ROSTER.length) return;
  const st = world.getHeroStat(sn?.team, hIdx);
  if (!st) return;
  st.kills += 1;
  if (world.heroStats?.[hIdx] && world.heroStats[hIdx] !== st) {
    world.heroStats[hIdx].kills += 1;
  }
  if (sn && sn.kind === 'bot') {
    sn.kills = st.kills;
  }
}

export function recordWorldHeroDeath(world, heroIdx, team = null) {
  if (!Number.isInteger(heroIdx) || heroIdx < 0 || heroIdx >= HERO_ROSTER.length) return;
  const st = world.getHeroStat(team, heroIdx);
  if (!st) return;
  st.deaths += 1;
  if (world.heroStats?.[heroIdx] && world.heroStats[heroIdx] !== st) {
    world.heroStats[heroIdx].deaths += 1;
  }
}

export function triggerWorldBaseVictory(world, winTeam) {
  if (world.state === 'gameover') return false;
  const resolvedWin = winTeam === TEAM_RED ? TEAM_RED : TEAM_BLUE;
  // The projection ends before the report opens. Retain its viewpoint
  // without transferring control, editing the roster or changing the win.
  world.reportSubject = audience(world)?.automatic === false ? screenSubject(world) : null;
  const localTeam = (world.reportSubject ?? world.getLocalMech())?.team ?? world.preferredTeam;
  world.winnerTeam = resolvedWin;
  world.gameoverReason = resolvedWin === localTeam ? '我方斩断敌方木禾' : '我方木禾失守';
  world.gameoverVictory = resolvedWin === localTeam;
  world.state = 'gameover';
  world.pendingReport = !world.duelMode && !world.practice;
  world.barrageArrows = [];
  world.swoops = [];
  world.pushSound(world.gameoverVictory ? 'victory' : 'gameover');
  world.pushVibrate(world.gameoverVictory ? [25, 25, 50] : [45, 30, 60]);
  world.pushShake(12, 0.4);
  world.uiDirty = true;
  return true;
}

export function checkWorldTeamVictory(world) {
  if (world.state !== 'playing') return false;
  const blueBase = getTeamBase(world, TEAM_BLUE);
  const redBase = getTeamBase(world, TEAM_RED);
  if (redBase && (redBase.destroyed || redBase.hp <= 0)) {
    return world.triggerBaseVictory(TEAM_BLUE);
  }
  if (blueBase && (blueBase.destroyed || blueBase.hp <= 0)) {
    return world.triggerBaseVictory(TEAM_RED);
  }
  return false;
}

export function simulateWorldStep(world, dt, orders = null) {
  if (world.awaitingPilot) {
    const pilot = world.getLocalMech();
    if (isAssisted(world, pilot) && !pilot.moveThrottle && !pilot.input.attackHeld) return;
    world.awaitingPilot = false;
  }
  world.elapsed += dt;
  world.stepVFX(dt);
  if (world.state !== 'playing') return;
  world.stepSeconds = dt;
  world.simTime += dt;
  checkClosingPhase(world);
  if (world.practice?.weather) stepWeatherTrial(world, dt);
  else if (world.practice?.roam) stepRoamSky(world, dt);
  else if (world.weather && !world.practice) updateMatchWeather(world.weather, world.simTime);

  for (const po of world.portals) {
    if (po.cd > 0) po.cd = Math.max(0, po.cd - dt);
  }

  if (world.comboTimer > 0) {
    world.comboTimer = Math.max(0, world.comboTimer - dt);
    if (world.comboTimer === 0 && world.comboCount > 0) {
      world.comboCount = 0;
      const local = world.getLocalMech();
      if (local) local.streak = 0;
      world.uiDirty = true;
    }
  }
  for (const ds of world.duelStats) {
    if (ds.comboTimer > 0) {
      ds.comboTimer = Math.max(0, ds.comboTimer - dt);
      if (ds.comboTimer === 0) ds.comboCount = 0;
    }
  }

  stepBeastSkills(world, dt);
  if (world.state !== 'playing') return;
  stepGroundSkills(world, dt);
  if (world.state !== 'playing') return;
  stepBlazeZones(world, dt);
  if (world.state !== 'playing') return;

  stepBarrageArrows(world, dt);
  if (world.state !== 'playing') return;
  stepSwoops(world, dt);
  if (world.state !== 'playing') return;

  stepDecoys(world, dt);
  if (world.state !== 'playing') return;

  world._stepPendingSpawns(dt);

  world._steerTick += 1;
  const baseSpeed = world.getBaseSpeedPx();
  const snapshot = [...world.mechs];
  // Alternate initiative, keeping the original slot for steering. In an
  // even roster a reversed index changes parity on every step, cancelling
  // the tick parity and starving half the bots of regular course updates.
  const reverse = world.duelMode && world._reverseDuelStep;
  if (world.duelMode) world._reverseDuelStep = !reverse;

  for (let turn = 0; turn < snapshot.length; turn++) {
    const slot = reverse ? snapshot.length - 1 - turn : turn;
    const mech = snapshot[slot];
    if (!world.mechs.includes(mech) || world.state !== 'playing') continue;

    if (mech.dead) {
      mech.respawnTimer = Math.max(0, (mech.respawnTimer || 0) - dt);
      if (mech.respawnTimer === 0) {
        respawnHumanMech(world, mech);
        world.leaderboardDirty = true;
      }
      continue;
    }

    const frostFx = getFrostEffect(world, mech);
    const blueBuffMult = (mech.blueBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG.wingCdRateMult) : 1;
    const maxCdRate = MOBA_BUFF_CONFIG?.maxCdRate || 2.4;
    // Dancing speeds up the bird's two small skills. Its ultimate
    // cannot accelerate itself, even during a kill extension.
    const pace = (frostFx.frosted ? Math.max(.35, 1 - (frostFx.cdSlow || .35)) : 1) * blueBuffMult;
    const ultRate = Math.min(maxCdRate, pace);
    const cdRate = mech.frenzyTimer > 0 ? Math.min(maxCdRate, pace * SKILL_CONFIG.frenzyCdRate) : ultRate;

    let botPlan = null;
    // The pilot always chooses the opener. Once hit, the expert uses
    // normal combat decisions and cooldowns. Lessons keep their script.
    const duel = world.practice?.exchange;
    const computer = mech.kind === 'bot' || mech.linkPilot ||
      (duel?.rival === mech && duel.difficulty === 'expert' && duel.hits > 0);
    if (computer) {
      mech.skillCooldowns[0] = Math.max(0, (mech.skillCooldowns[0] || 0) - dt * cdRate);
      mech.skillCooldowns[1] = Math.max(0, (mech.skillCooldowns[1] || 0) - dt * cdRate);
      mech.recoverCd = Math.max(0, (mech.recoverCd || 0) - dt);
      botPlan = world.ai.decideForMech(world, mech, {
        recomputeSteer: ((world._steerTick + slot) & 1) === 0,
        // Stable seat order even when initiative reverses. Overrides from
        // a lesson or a pilot always get a fresh decision.
        followThrough: !orders && (world._steerTick + slot) % 3 !== 0 && attackCountdown(mech.attackCd, dt) > 0,
      });
      if (orders) orders.direct(mech, botPlan);
      // Between full decisions the bot can return just a movement vector.
      if (world.cinema && botPlan.reason && watchingActor(world, mech)) world.aiPlan = botPlan;
      // The windup already spent its cooldown, including a baited leap.
      if (stepBotUltWindup(mech, dt, ultRate, Boolean(botPlan.phase)) &&
          (mech.ownSkill !== 'hunt' || (botPlan.phase && canFinishHunt(world, mech)))) {
        mech.skillCooldowns[2] = 0;
        mech.abilityCooldown = 0;
        activateHeroSkill(world, mech, 2, botPlan?.ultAim ?? null, botPlan?.ultDistance ?? null);
        if (world.state !== 'playing') return;
      }
    } else {
      for (let slot = 0; slot < 3; slot++) {
        const prev = mech.skillCooldowns[slot] || 0;
        mech.skillCooldowns[slot] = Math.max(0, prev - dt * (slot === 2 ? ultRate : cdRate));
        if (prev > 0 && mech.skillCooldowns[slot] === 0) {
          mech.skillReadyTimers[slot] = 1.1;
          if (mech.id === world.localMechId) {
            world.pushSound('skillReady');
          }
          if (slot === 2 && mech.kind === 'remote') {
            world.pushNetFx('phaseReady', mech.playerId, mech.x, mech.y);
          }
        }
        mech.skillReadyTimers[slot] = Math.max(0, (mech.skillReadyTimers[slot] || 0) - dt);
        mech.skillDeniedTimers[slot] = Math.max(0, (mech.skillDeniedTimers[slot] || 0) - dt);
      }
      const prevRec = mech.recoverCd || 0;
      mech.recoverCd = Math.max(0, prevRec - dt);
      if (prevRec > 0 && mech.recoverCd === 0) {
        mech.recoverReadyTimer = 1.1;
      }
      mech.recoverReadyTimer = Math.max(0, (mech.recoverReadyTimer || 0) - dt);
      mech.recoverDeniedTimer = Math.max(0, (mech.recoverDeniedTimer || 0) - dt);
    }

    const nextAttack = attackCountdown(mech.attackCd, dt);
    mech.attackCd = Math.max(0, nextAttack);
    if (mech.attackAnimTimer > 0) mech.attackAnimTimer = Math.max(0, mech.attackAnimTimer - dt);

    stepMechSkillTimers(world, mech, dt);
    if (mech.dead || !world.mechs.includes(mech) || world.state !== 'playing') continue;

    advancePulseKnockback(mech, dt, world.mechs, world.structures, world);
    const striker = wallAttacker(world, mech);
    if (striker) {
      damageMech(world, mech, 13, striker.id, '被击退撞上山墙', {
        mode: 'cut', color: '#ffbd72', ownerTeam: striker.team,
      });
      if (mech.dead || !world.mechs.includes(mech) || world.state !== 'playing') continue;
    }

    let desiredAngle = mech.kind === 'remote' ? (mech.input?.angle ?? mech.angle) : mech.targetAngle;
    let moveThrottle = 0;

    // Both pilots may queue the next leap while a landing is in flight.
    // Never replace a committed impact or lose a guest's chosen endpoint.
    if (!computer && (mech.kind === 'remote' || (mech.kind === 'local' && !world.aiEnabled))) {
      for (let slot = 0; slot < 3; slot++) {
        if (mech.skillBuffers[slot] > 0 && mech.skillCooldowns[slot] <= 0) {
          const bufAim = mech.skillBufferAims?.[slot] ?? null;
          activateHeroSkill(world, mech, slot, bufAim, mech.skillBufferDistances[slot]);
        }
        mech.skillBuffers[slot] = Math.max(0, (mech.skillBuffers[slot] || 0) - dt);
        if (mech.skillBuffers[slot] === 0 && mech.skillBufferAims) {
          mech.skillBufferAims[slot] = mech.skillBufferDistances[slot] = null;
        }
      }
    }

    if (mech.kind === 'local' && world.aiEnabled) {
      const plan = world.ai.decideForMech(world, mech, { recomputeSteer: true });
      if (orders) orders.direct(mech, plan);
      moveThrottle = mech.moveThrottle = plan.throttle ?? 1;
      if (watchingActor(world, mech)) world.aiPlan = plan;
      if (plan.recall) world.requestRecall(mech, true);
      if (Number.isFinite(plan.angle)) {
        mech.targetAngle = plan.angle;
        desiredAngle = plan.angle;
      }
      if (plan.skill1 && mech.skillCooldowns[0] <= 0) activateHeroSkill(world, mech, 0, plan.skillAim1 ?? null, plan.skillDistance1 ?? null);
      if (plan.skill2 && mech.skillCooldowns[1] <= 0) activateHeroSkill(world, mech, 1, plan.skillAim2 ?? null, plan.skillDistance2 ?? null);
      if (plan.phase && mech.skillCooldowns[2] <= 0) activateHeroSkill(world, mech, 2, plan.ultAim ?? null, plan.ultDistance ?? null);
      computerAttack(world, mech, plan);
      const hpRatio = mech.maxHp > 0 ? mech.hp / mech.maxHp : 1;
      const recThreshold = world.aiStance === 'defensive' ? 0.62 : world.aiStance === 'aggressive' ? 0.48 : 0.55;
      const inCombat = (mech.combatDelay || 0) > 0;
      const shouldRecover = (inCombat && hpRatio <= recThreshold) || hpRatio <= 0.35 || ((mech.voltStunTimer || 0) > 0.25 && hpRatio <= 0.72);
      if (!plan.holdRecovery && (mech.recoverCd || 0) <= 0 && shouldRecover) {
        activateRecover(world, mech);
      }
    } else if (computer) {
      moveThrottle = botPlan?.throttle ?? 1;
      if (botPlan) {
        if (botPlan.recall) world.requestRecall(mech, true);
        if (botPlan.portal != null && world.requestPortal(mech, botPlan.portal)) continue;
        if (Number.isFinite(botPlan.angle)) {
          mech.targetAngle = botPlan.angle;
          desiredAngle = botPlan.angle;
        }
        const first = botPlan.skill1 && mech.skillCooldowns[0] <= 0 &&
          activateHeroSkill(world, mech, 0, botPlan.skillAim1 ?? null, botPlan.skillDistance1 ?? null);
        const second = botPlan.skill2 && mech.skillCooldowns[1] <= 0 &&
          activateHeroSkill(world, mech, 1, botPlan.skillAim2 ?? null, botPlan.skillDistance2 ?? null);
        if (botPlan.spaced && (first || second)) mech.nextTactic = world.simTime + .8;
        computerAttack(world, mech, botPlan);
        const hpRatio = mech.maxHp > 0 ? mech.hp / mech.maxHp : 1;
        const inCombat = (mech.combatDelay || 0) > 0;
        if (!botPlan.holdRecovery && (mech.recoverCd || 0) <= 0 && ((inCombat && hpRatio <= 0.50) || hpRatio <= 0.32 || ((mech.voltStunTimer || 0) > 0.25 && hpRatio <= 0.68))) {
          activateRecover(world, mech);
        }
      }
    } else if (mech.kind === 'remote') {
      moveThrottle = Number.isFinite(mech.input?.moveThrottle) ? mech.input.moveThrottle : 0;
      const inp = mech.input || {};
      playQueuedSkills(world, mech, inp);
      if (inp.recQueued) {
        inp.recQueued = false;
        if ((mech.recoverCd || 0) <= 0) activateRecover(world, mech);
      }
      if ((inp.attackHeld || inp.attackQueued) && (mech.attackCd || 0) <= 0) {
        inp.attackQueued = false;
        performBasicAttack(world, mech, inp.attackAimAngle ?? null);
        if (!inp.attackHeld) inp.attackAimAngle = null;
      }
    } else {
      moveThrottle = Number.isFinite(mech.moveThrottle) ? mech.moveThrottle : 0;
      if ((world.soloAssist || world.soloBlessing) && !world.duelMode && !(mech.recallTimer > 0)) {
        const guidance = assistPilot(world, mech, dt);
        if (guidance) {
          desiredAngle = guidance.angle;
          moveThrottle = guidance.throttle;
        }
      }
      if (((mech.input?.attackHeld && !mech.following) || mech.input?.attackQueued) && (mech.attackCd || 0) <= 0) {
        const aaAim = mech.input?.attackAimAngle ?? null;
        if (mech.input) mech.input.attackQueued = false;
        performBasicAttack(world, mech, aaAim);
        if (!mech.input.attackHeld) mech.input.attackAimAngle = null;
      }
    }

    if (mech.dead || !world.mechs.includes(mech) || world.state !== 'playing') continue;

    if (moveThrottle > .001 || mech.input?.attackHeld || mech.input?.attackQueued) mech.recallTimer = 0;
    if (nextAttack < 0 && mech.attackCd > 0) mech.attackCd = Math.max(0, mech.attackCd + nextAttack);
    const fromX = mech.x, fromY = mech.y;
    const dashed = stepUnitDash(world, mech, dt);
    if (dashed) {
      if (mech.dashTimer === 0 && mech.landing) finishLanding(world, mech);
      if (world.state !== 'playing') return;
    } else {
      stepMechTurnAndMove(mech, dt, baseSpeed, frostFx, desiredAngle, moveThrottle, world.structures, world);
    }
    if (mech.kind !== 'bot') checkGraze(world, mech, dt, dashed ? null : fromX, fromY);
    resolveMechCollision(world, mech);
    if (world.state !== 'playing') return;
  }

  // Record a change once, never from a renderer, sight query or AI probe.
  const steam = hasSteam(world);
  if (steam || world.hadCover) {
    world.hadCover = false;
    for (const unit of world.mechs) {
      const air = steam && !unit.dead && !isBrushExposed(unit) && coverAt(world, unit);
      const concealed = air && !nearbyScout(world, unit, air, 1 - unit.team);
      if (concealed && !unit.underCover) publishField(world, 'conceal', unit, 1, unit);
      unit.underCover = !!concealed;
      if (concealed) world.hadCover = true;
    }
  }
  stepStructuresAndNeutrals(world, dt);
  if (world.state !== 'playing') return;

  for (const unit of world.mechs) if (unit.recallTimer > 0) stepRecall(world, unit, dt);

  world._aiPruneAcc += dt;
  if (world._aiPruneAcc >= 5.0) {
    world._aiPruneAcc = 0;
    world.ai.prune(new Set(world.mechs.map((s) => s.id)));
  }

  world.updateCamera(dt);
  world.uiDirty = true;
}
