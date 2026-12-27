import { meleeReach, nextBasicRange } from '../core/heroes.js';
import { hiddenFrom } from '../core/team-sight.js';
import { canTradeOutside, canTargetStructure, clearStructureShot, hasSiegeWave, towerApproach, waitForCover } from '../core/siege.js';
import { closestLane, laneWaypoint } from '../core/lanes.js';
import { leaveLastHit } from './team-play.js';
import { damageMinion, nearestMinion, pushMinion, pushNeutral } from './minions.js';
import { settleFooting } from '../core/footing.js';
import { battleGoal, openingHunt, inFangRing, isAssisted, STAR_HITS } from '../core/battle-guide.js';
import { lineBlockedByWalls } from '../core/math.js';
import { getHeroRole } from '../core/roster.js';
import { phaseThroughAngle } from '../core/skill-targeting.js';
import { aimAtUnit, getBasicAttackConfig, performBasicAttack } from './basic-attack.js';
import { approachAngle } from '../core/nav-graph.js';
import { deployInLane, isMechIntangible } from './unit.js';
import { activateRecover, woundedCompanion } from './skills.js';
import { damageNeutral, damageStructure, getTeamBase, getTeamTurret } from './objectives.js';
import { damageMech } from './damage.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function deployAtTowers(world) {
  // Leave the wave a path, with the escort one step behind the thrower.
  for (const unit of world.mechs) {
    const hunt = openingHunt(unit);
    const anchor = hunt || getTeamTurret(world, unit.team, unit.lane);
    if (hunt) deployInLane(unit, anchor, -203, 0);
    else if (unit.role === 'support') deployInLane(unit, anchor, -66, -88);
    else if (unit.lane === 'mid') deployInLane(unit, anchor, -20, Math.sqrt(110 ** 2 - 20 ** 2));
    else deployInLane(unit, anchor, 66, 88);
    settleFooting(world, unit);
  }
}

// Once per life the player has time to see danger and decide where to go.
// Only a continued, undirected press asks the pilot to retreat for them.
export function offerCover(world, unit) {
  if (!isAssisted(world, unit) || unit.coverUsed || unit.hp <= 0 || unit.hp > unit.maxHp * .32) return;
  unit.coverUsed = true;
  unit.coverUntil = world.simTime + 3.6;
  unit.slowUntil = world.simTime + .8;
  unit.shieldTimer = Math.max(unit.shieldTimer || 0, 2.4);
  unit.shieldCharges = Math.max(unit.shieldCharges || 0, 2);
  unit.hasteTimer = Math.max(unit.hasteTimer || 0, 2.4);
  world.addShockwave(unit.x, unit.y, 164, '#67edd4');
  world.addPopup(unit.x, unit.y, '紧急护盾', '#83ffdc', 1.35, 1.1);
  world.pushSound('heal');
}

// Count a volley once regardless of how many projectiles or targets it hits.
// Queue the reward until the next pilot step to avoid nested damage callbacks.
export function recordAssistHit(world, pilot, target) {
  if (!isAssisted(world, pilot) ||
      pilot.dead || pilot.team === target.team || world.simTime < (pilot.chargeAfter || 0)) return;
  pilot.chargeAfter = world.simTime + .34;
  pilot.starCharge = (pilot.starCharge || 0) + 1;
  if (pilot.starCharge >= STAR_HITS) {
    pilot.starCharge = 0;
    pilot.burstPoint = { x: target.x, y: target.y };
  }
}

function starburst(world, unit) {
  const point = unit.burstPoint;
  unit.burstPoint = null;
  unit.bursts = (unit.bursts || 0) + 1;
  unit.shieldTimer = Math.max(unit.shieldTimer || 0, 2.5);
  unit.shieldCharges = Math.max(unit.shieldCharges || 0, 1);
  world.addShockwave(point.x, point.y, 205, '#ffd581');
  world.spawnBurst(point.x, point.y, '#ffe1a4', 26);
  world.addVfxArc(unit.x, unit.y, point.x, point.y, '#ffce72', 'lightning', .38);
  world.addPopup(point.x, point.y, '灵爆护盾', '#ffde8c', 1.3, 1);
  world.pushSound('phaseShift');
  for (const s of [...world.mechs]) {
    if (!s.dead && s.team !== unit.team && distance(point, s) <= 205) {
      damageMech(world, s, 43, unit.id, '灵爆', { dmgSource: 'skill', ignoreBurstCap: true, starburst: true });
    }
  }
  for (const s of world.structures) {
    if (!s.destroyed && s.team !== unit.team && distance(point, s) <= 205 + s.r) {
      damageStructure(world, s, 135, unit.id, { starburst: true });
    }
  }
  for (const m of world.minions || []) {
    if (m.alive && m.team !== unit.team && distance(point, m) <= 205 + (m.r || 16)) {
      pushMinion(world, m, point, 92, 205 + (m.r || 16));
      damageMinion(world, m, 43, unit.team, unit);
    }
  }
  for (const camp of world.neutrals || []) {
    if (camp.alive && (camp.aggroTargetId != null || camp.combatDelay > 0) && distance(point, camp) <= 205 + (camp.r || 26)) {
      pushNeutral(world, camp, point, 92, 205 + (camp.r || 26));
      damageNeutral(world, camp, 43, unit.id, { ownerTeam: unit.team });
    }
  }
}

// Auto-fire only on real, visible threats within reach. Never start a fight
// with a neutral camp just because the player passed by it.
function targets(world, unit, cfg, phasing) {
  const clear = s => cfg.wallPierce || !lineBlockedByWalls(unit.x, unit.y, s.x, s.y, world.obstacles);
  let prey = null, reach = cfg.range + 95;
  let threat = null;
  let closest = cfg.range + (unit.following ? 215 : 95);
  for (const s of world.mechs) {
    if (unit.team === s.team || isMechIntangible(s) || hiddenFrom(world, s, unit.team)) continue;
    const gap = distance(unit, s);
    if (phasing && gap < reach) {
      prey = s;
      reach = gap;
    }
    if (gap >= closest || !clear(s)) continue;
    closest = gap;
    threat = s;
  }
  // Do not waste the siege opening shooting the shielded jade behind a tower.
  const tower = getTeamTurret(world, 1 - unit.team, closestLane(unit));
  const inReach = s => !s.destroyed && s.team !== unit.team && distance(s, unit) <= cfg.range + s.r - 4 &&
    canTargetStructure(world, s, unit) && clearStructureShot(world, unit, s, cfg);
  const building = tower && inReach(tower) ? tower : world.structures.find(inReach);
  // A melee strike can already touch the near side of a hero. Do
  // not switch to a soldier while that opponent is still reachable.
  const inContact = cfg.melee && threat && closest <= meleeReach(nextBasicRange(unit, cfg));
  if (!building && !inContact && closest >= cfg.range) {
    const soldier = nearestMinion(world, unit, cfg.range);
    if (soldier && !leaveLastHit(world, unit, soldier)) return { threat: soldier, closest: distance(unit, soldier), building, prey };
    if (unit.following) {
      const hunt = !unit.moveThrottle && world.simTime < 18 && !unit.deaths && openingHunt(unit);
      for (const camp of world.neutrals || []) {
        if (!camp?.alive || (camp.aggroTargetId !== unit.id && camp.id !== hunt?.id) ||
            world.hasSight?.(unit.team, camp) === false) continue;
        const gap = distance(unit, camp);
        if (gap <= (camp.id === hunt?.id ? 320 : cfg.range + (camp.r || 26)) && clear(camp)) {
          return { threat: camp, closest: gap, building, prey };
        }
      }
    }
  }
  return { threat, closest, building, prey, inContact };
}

// Stay close enough to support allies who are fighting or need help.
// A healthy ally on a quiet detour should not pull a player out of lane.
function findCompanion(world, unit) {
  let chosen = null;
  let best = Infinity;
  for (const ally of world.mechs) {
    if (ally === unit || ally.team !== unit.team || ally.dead || ally.hp <= 0) continue;
    const gap = distance(unit, ally);
    if (gap > 640) continue;
    const injured = ally.hp < ally.maxHp * .85;
    if (!injured && !(ally.combatDelay > 0)) continue;
    const score = gap - (injured ? 160 : 0) - (ally.combatDelay > 0 ? 100 : 0);
    if (score >= best) continue;
    best = score;
    chosen = { ally, gap };
  }
  return chosen;
}

export function assistPilot(world, unit, dt) {
  if (unit.burstPoint) starburst(world, unit);
  if (world.state !== 'playing') return null;
  const input = unit.input;
  const held = Boolean(input.attackHeld && !Number.isFinite(input.attackAimAngle));
  // A ranged pilot holding the circle must not kite out of it. A
  // deliberate movement or knockback still leaves the ring as usual.
  if (held && !unit.huntTarget) {
    unit.huntTarget = world.neutrals.find(camp => inFangRing(camp, unit)) ?? null;
  }
  unit.assistHold = held ? (unit.assistHold || 0) + dt : 0;
  unit.following = Boolean((unit.autoFollow || (held && !unit.huntTarget && unit.assistHold >= .32)) && !unit.aimingSkill);
  const walking = unit.moveThrottle > 0;
  if ((!walking && !unit.following) || unit.aimingSkill || (unit.aimingAttack && !input.attackHeld)) return null;
  if (unit.recoverCd <= 0 && unit.hp < unit.maxHp * .46) activateRecover(world, unit);
  // A manual approach through reeds is an ambush, not permission to
  // reveal the pilot to a passing wave. The attack button still fires.
  if (!unit.following && (input.attackHeld || unit.attackCd > 0 ||
      world.isMechStealthedFrom(unit, 1 - unit.team))) return null;

  const cfg = getBasicAttackConfig(unit);
  const { threat, closest, building, prey, inContact } = targets(world, unit, cfg, unit._ghostUltTimer > 0 && unit.ghostTimer > 0);
  const threatReach = cfg.range + (threat && !threat.body && threat.kind !== 'minion' ? (threat.r || 26) : 0);
  const engaged = inContact || (threat && closest < threatReach);
  const withdrawing = unit.following && !walking && unit.coverUntil > world.simTime;
  const companion = unit.following && !walking && !withdrawing && getHeroRole(unit.heroIdx) === 'support'
    ? findCompanion(world, unit) : null;
  // Following must never spend a combat skill. Lushu can share the
  // existing emergency recovery with a wounded ally, at its usual cost.
  if (companion && unit.recoverCd <= 0 && woundedCompanion(world, unit)?.ratio < .46) {
    activateRecover(world, unit);
  }
  if ((engaged || building) && unit.attackCd <= 0 && world.state === 'playing') {
    const focus = building && (!engaged || building.hp < 170 ||
      (building.kind === 'turret' && hasSiegeWave(world, building) && threat.hp > 45));
    const aim = focus ? Math.atan2(building.y - unit.y, building.x - unit.x)
      : aimAtUnit(unit, threat, cfg.melee ? 0 : cfg.speed);
    performBasicAttack(world, unit, aim);
  }
  // Movement and releasing the button take effect on the next simulation tick.
  if (walking || !unit.following || world.state !== 'playing') return null;
  if (withdrawing) {
    const base = getTeamBase(world, unit.team);
    return { angle: approachAngle(world, unit, base), throttle: distance(unit, base) > 130 ? 1 : 0 };
  }
  // Only the active ultimate steers through an opponent. A plain dash
  // or cloak never opts a player into automatic pursuit.
  if (prey) return { angle: phaseThroughAngle(unit, prey), throttle: 1 };
  const goal = battleGoal(world.structures, unit)?.target;
  const approach = !threat && !companion && towerApproach(world, goal, unit);
  const wait = waitForCover(world, goal, unit, { rejoining: Boolean(approach) });
  const isCampThreat = Boolean(threat && !threat.body && threat.kind !== 'minion');
  const kiteFloor = threat?.kind === 'minion'
    ? cfg.range * .45
    : isCampThreat
      ? Math.min((threat.leashDist || 260) - 55, cfg.range * .56)
      : cfg.range * .56;
  if (wait) {
    const canKite = !cfg.melee && threat && closest < kiteFloor;
    const canTrade = threat?.body && canTradeOutside(world, unit, threat, cfg.range * .84);
    if (wait.throttle || !(canKite || canTrade)) return wait;
  }
  // Dijiang dances closer than the three longer-range supports. Leave
  // room to rescue a teammate, and never spend the skill for the pilot.
  if (companion && !building && closest > kiteFloor && !(getTeamBase(world, unit.team)?.underAttackCd > 0)) {
    const reach = unit.ownSkill === 'dance' ? 175 : 255;
    if (companion.gap > reach) return { angle: approachAngle(world, unit, companion.ally), throttle: 1 };
  }
  if (threat) {
    const angle = Math.atan2(threat.y - unit.y, threat.x - unit.x);
    if (!cfg.melee && closest < kiteFloor) return { angle: angle + Math.PI, throttle: .8 };
    // A short swing should not walk into a target already inside its fan.
    // Reserve enough space for the victim to take a step before release.
    const preferred = cfg.range * (cfg.melee ? .88 : .84);
    const holdDist = isCampThreat ? Math.min((threat.leashDist || 260) - 18, preferred) : preferred;
    return { angle, throttle: closest < holdDist ? 0 : 1 };
  }
  if (!goal) return null;
  if (goal.team === unit.team && distance(unit, goal) < 460) {
    // A ranged attacker can stand beyond the pilot's reach. Intercept
    // visible attackers instead of walking into the crystal's footprint.
    let attacker = nearestMinion(world, goal, goal.attackRange);
    let nearest = attacker ? distance(unit, attacker) : 700;
    for (const enemy of world.mechs) {
      if (enemy.team === unit.team || isMechIntangible(enemy) ||
          hiddenFrom(world, enemy, unit.team) || distance(enemy, goal) > 520) continue;
      const gap = distance(unit, enemy);
      if (gap < nearest) {
        nearest = gap;
        attacker = enemy;
      }
    }
    if (attacker) return { angle: approachAngle(world, unit, attacker), throttle: 1 };
  }
  // A long-range pilot can enter the attack circle on the far side of a
  // ridge. Keep routing around it until the attack can actually reach.
  const inPosition = goal.team === unit.team
    ? distance(unit, goal) < 160
    : building === goal && distance(unit, goal) < cfg.range + goal.r - 24;
  const next = approach || (goal.lane && !inPosition ? laneWaypoint(unit, goal) : goal);
  const exposedJade = goal.kind === 'base' && goal.team !== unit.team && !world.practice;
  return { angle: approachAngle(world, unit, next, Boolean(approach || exposedJade)), throttle: inPosition ? 0 : 1 };
}
