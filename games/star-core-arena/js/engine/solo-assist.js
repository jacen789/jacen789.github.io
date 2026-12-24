import { closestLane, laneWaypoint } from '../core/lanes.js';
import { nearestMinion } from './minions.js';
import { battleGoal, hasSiegeWave, inFangRing, isAssisted, STAR_HITS } from '../core/battle-guide.js';
import { lineBlockedByWalls, normalizeAngle } from '../core/math.js';
import { HEAD_R, SKILL_CONFIG } from '../core/constants.js';
import { aimAtUnit, getBasicAttackConfig, performBasicAttack } from './basic-attack.js';
import { findNavNextWaypoint } from './nav-graph.js';
import { deployInLane, isMechIntangible } from './unit.js';
import { activateRecover, woundedCompanion } from './skills.js';
import { damageStructure, getTeamBase, getTeamTurret } from './objectives.js';
import { damageMech } from './damage.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function deployAtTowers(world) {
  // Split the team around the eaves. Both sides use the same formation,
  // rotated 180 degrees. Preserve the pilot's original 110-unit start.
  const slots = [[-20, Math.sqrt(110 ** 2 - 20 ** 2)], [34, -230], [104, 246]];
  const count = [0, 0];
  for (const unit of world.mechs) {
    const [advance, offset] = unit.lane === 'mid' ? slots[count[unit.team]++] : [112, 0];
    const anchor = getTeamTurret(world, unit.team, unit.lane);
    deployInLane(unit, anchor, advance, offset);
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
}

// The central lane goes straight through allied buildings. Take a tangent
// around the first blocking structure as well as navigating the arena walls.
function approachAngle(world, unit, target) {
  const waypoint = findNavNextWaypoint(unit.x, unit.y, target.x, target.y, world.obstacles);
  const angle = waypoint.angle;
  let nearest = distance(unit, waypoint);
  let turn = angle;
  for (const s of world.structures) {
    if (s.destroyed || s === target) continue;
    const d = distance(s, unit);
    if (d >= nearest || d > 240) continue;
    const center = Math.atan2(s.y - unit.y, s.x - unit.x);
    const delta = normalizeAngle(angle - center);
    const offset = Math.asin(Math.min(1, (s.r + HEAD_R + 8) / Math.max(1, d)));
    if (Math.abs(delta) >= offset) continue;
    turn = center + (delta < 0 ? -offset : offset);
    nearest = d;
  }
  return turn;
}

// Auto-fire only on real, visible threats within reach. Never start a fight
// with a neutral camp just because the player passed by it.
function targets(world, unit, cfg, phasing) {
  const clear = s => cfg.wallPierce || !lineBlockedByWalls(unit.x, unit.y, s.x, s.y, world.obstacles);
  let prey = null, reach = cfg.range + 95;
  let threat = null;
  let closest = cfg.range + 95;
  for (const s of world.mechs) {
    if (unit.team === s.team || isMechIntangible(s) || world.isMechStealthedFrom(s, unit.team)) continue;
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
  const inReach = s => !s.destroyed && s.team !== unit.team && distance(s, unit) <= cfg.range + s.r - 4 && clear(s);
  const building = tower && inReach(tower) ? tower : world.structures.find(inReach);
  if (!building && closest >= cfg.range) {
    const soldier = nearestMinion(world, unit, cfg.range);
    if (soldier) return { threat: soldier, closest: distance(unit, soldier), building, prey };
  }
  return { threat, closest, building, prey };
}

// Lushu can aid a wounded companion before an opponent enters attack range.
// Prefer a nearby injured ally, but don't chase anyone across the entire map.
function findCompanion(world, unit) {
  let chosen = null;
  let best = Infinity;
  for (const ally of world.mechs) {
    if (ally === unit || ally.team !== unit.team || ally.dead || ally.hp <= 0) continue;
    const gap = distance(unit, ally);
    if (gap > 640) continue;
    const injured = ally.hp < ally.maxHp * .85;
    const score = gap - (injured ? 160 : 0);
    if (score >= best) continue;
    best = score;
    chosen = { ally, gap, injured };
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
  if ((!walking && !unit.following) || unit.aimingSkill) return null;
  if (unit.recoverCd <= 0 && unit.hp < unit.maxHp * .46) activateRecover(world, unit);
  if (!unit.following && (input.attackHeld || unit.attackCd > 0)) return null;

  const cfg = getBasicAttackConfig(unit);
  const { threat, closest, building, prey } = targets(world, unit, cfg, unit._ghostUltTimer > 0 && unit.ghostTimer > 0);
  const engaged = threat && closest < cfg.range;
  const withdrawing = unit.following && !walking && unit.coverUntil > world.simTime;
  const companion = unit.following && !withdrawing && unit.ownSkill === 'greed'
    ? findCompanion(world, unit) : null;
  // Following must never spend a combat skill. Lushu can share the
  // existing emergency recovery with a wounded ally, at its usual cost.
  if (companion && unit.recoverCd <= 0 && woundedCompanion(world, unit)?.ratio < .46) {
    activateRecover(world, unit);
  }
  if ((engaged || building) && unit.attackCd <= 0 && world.state === 'playing') {
    const focus = building && (!engaged || building.hp < 170 ||
      (building.kind === 'turret' && hasSiegeWave(building, world.minions) && threat.hp > 45));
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
  // The five tails have to cross a body. Carry the current stride out
  // through the far side before turning, even if the target stops moving.
  // Ordinary stealth (including Q) never opts the player into a pursuit.
  if (prey) {
    const crossing = unit.ghostSiphonCd > 0 && distance(unit, prey) < SKILL_CONFIG.ghostContactRadius * 2;
    const angle = crossing ? Math.atan2(unit.dirY, unit.dirX) : Math.atan2(prey.y - unit.y, prey.x - unit.x);
    return { angle, throttle: 1 };
  }
  // Stay inside the 330-unit healing radius when the frontline splits.
  // Dodging a point-blank attack and answering a base alarm take precedence.
  if (companion && companion.gap > 255 && !building && closest > cfg.range * .45 &&
      !(getTeamBase(world, unit.team)?.underAttackCd > 0)) {
    return { angle: approachAngle(world, unit, companion.ally), throttle: 1 };
  }
  if (threat) {
    const angle = Math.atan2(threat.y - unit.y, threat.x - unit.x);
    if (!cfg.melee && closest < cfg.range * .45) return { angle: angle + Math.PI, throttle: .75 };
    return { angle, throttle: closest < cfg.range * .8 ? 0 : 1 };
  }
  const goal = battleGoal(world.structures, unit)?.target;
  if (!goal) return null;
  if (goal.team === unit.team && distance(unit, goal) < 460) {
    // A ranged attacker can stand beyond the pilot's reach. Intercept
    // visible attackers instead of walking into the crystal's footprint.
    let attacker = nearestMinion(world, goal, goal.attackRange);
    let nearest = attacker ? distance(unit, attacker) : 700;
    for (const enemy of world.mechs) {
      if (enemy.team === unit.team || isMechIntangible(enemy) ||
          world.isMechStealthedFrom(enemy, unit.team) || distance(enemy, goal) > 520) continue;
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
  const next = goal.lane && !inPosition ? laneWaypoint(unit, goal) : goal;
  return { angle: approachAngle(world, unit, next), throttle: inPosition ? 0 : 1 };
}
