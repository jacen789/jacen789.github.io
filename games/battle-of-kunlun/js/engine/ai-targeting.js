import { riverOrder } from './river-tactics.js';
import { crossingRoute } from './crossings.js';
import { onMark, respondToSignal, signalFor } from './team-signals.js';
import { atRiskFromWind } from '../core/world-reactions.js';
import { valleyWind } from '../core/river-weather.js';
import { nearGateFire, reliableCover } from './ai-perception.js';
import { cancelRecoveredReturn } from './recall.js';
import { bearingPastStructures, findNavNextWaypoint, siegeObstacles } from '../core/nav-graph.js';
import { clearStructureShot, hasSiegeWave, inTowerFire, isTankingTower, towerApproach, TOWER_APPROACH_RANGE } from '../core/siege.js';
import {
  ARENA_BASES,
  ARENA_FOUNTAINS,
  ARENA_OBSTACLES,
  HEAD_R,
  HERO_ROSTER,
  currentBasicAttack,
  SKILL_TYPES,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
  laneName,
} from '../core/constants.js';
import {
  clamp,
  lineBlockedByWalls,
  normalizeAngle,
  pointToSegmentDistSq,
  solveBallisticIntercept,
} from '../core/math.js';
import { phaseThroughAngle } from '../core/skill-targeting.js';
import { farming, scoutLairs } from './farming.js';
import { getTeamBase, getTeamTurret } from './objectives.js';
import { activeLane, blocksOpenLane, clearLane, contestLane, heroFiringRange, readWave, meetWave, supportShooter } from './team-play.js';
import { openingHunt, breachedLane, escortSoldier, guardDistanceSq, leaveCampToAlly, visibleApproachingWave } from '../core/battle-guide.js';
import { structureSight } from '../core/team-sight.js';
import { lanePoint, laneProjection, laneWaypoint, onTowerRoad } from '../core/lanes.js';

// Everyone makes the same choice from the visible field. Account for a
// player already on site before sending a bot. A single defender cannot
// cover a second pass while the first one still needs them.
function assignGuards(world, self, building, assigned, enemies, count = 1) {
  const radiusSq = structureSight(building) ** 2;
  while (count-- > 0) {
    let chosen = null, least = Infinity;
    for (const ally of world.mechs || []) {
      if (ally.team !== self.team || ally.dead || ally.returningToSpring || ally.recallTimer > 0 || assigned.includes(ally)) continue;
      if (building.kind === 'turret' && ally.hp <= ally.maxHp * .28) continue;
      const automatic = ally.kind === 'bot' || (ally.kind === 'local' ? world.aiEnabled : ally.aiAuto);
      if (!automatic && (ally.x - building.x) ** 2 + (ally.y - building.y) ** 2 > radiusSq) continue;
      let cost = automatic ? guardDistanceSq(ally, building) : -1;
      if (cost > 700 ** 2) {
        const route = crossingRoute(world, ally, building, enemies);
        if (route) cost = (route.distance + 80) ** 2;
      }
      if (!chosen || cost < least || (cost === least && ally.id < chosen.id)) {
        chosen = ally;
        least = cost;
      }
    }
    if (!chosen) break;
    assigned.push(chosen);
    if (chosen.id === self.id) return true;
  }
  return false;
}

// Close on the soldier enabling the siege, without forcing a shot at
// its armour or giving up a wounded raider. Both targets are in sight.
function interception(world, building, raider, wave, expert) {
  if (expert && wave && raider?.hpPct > .32 && inTowerFire(building, wave, world.obstacles)) return wave;
  return raider || wave || building;
}

function defendJade(world, base, self, { enemies, expert }, assigned, consider) {
  const hit = base.combatDelay > 0 || base.underAttackCd > 0;
  const exposed = !world.practice && breachedLane(world.structures, self.team);
  if (!world.practice && !exposed && !hit) return;
  const radius = structureSight(base);
  const wounded = exposed && base.hp <= base.maxHp * .25;
  const approach = world.practice ? (hit ? 760 : 650) : wounded ? 650 : radius;
  let nearest = null, gap = approach, attackers = 0;
  // Perception already removed enemies hidden by distance, walls or brush.
  for (const enemy of enemies) {
    const d = Math.hypot(enemy.x - base.x, enemy.y - base.y);
    if (d > approach) continue;
    attackers++;
    if (!nearest || d < gap) {
      nearest = enemy;
      gap = d;
    }
  }
  const wave = exposed && visibleApproachingWave(world, base);
  if (!nearest && !wave && !hit && !wounded) return;
  const needed = nearest ? attackers + (wave || hit ? 1 : 0) : 1;
  if (!world.practice && !assignGuards(world, self, base, assigned, enemies, needed)) return;
  const watch = !nearest && !wave && !hit;
  const target = watch ? lanePoint(exposed, self.team, base.attackRange * .65) : interception(world, base, nearest, wave, expert);
  const dist = Math.hypot(target.x - self.x, target.y - self.y);
  const label = (watch || target === base) ? (dist > radius ? '赶回高地' : '驻守高地')
    : target === wave ? '清理兵线' : '拦截来敌';
  const score = nearest
    ? (hit ? 2250 : 1850) - dist * .25 + (650 - Math.min(650, gap)) * .65
    : 1820 - dist * .22;
  consider({
    x: target.x, y: target.y, dist, kind: 'defend_base', label,
    guardAngle: watch && dist <= HEAD_R * 2 ? Math.atan2(target.y - base.y, target.x - base.x) : null,
  }, world.practice ? score : 1910);
}

function defendNextTower(world, self, { enemies, expert }, assigned, consider) {
  const structures = world.structures || [];
  for (const tower of structures) {
    if (tower.team !== self.team || tower.kind !== 'turret' || tower.role === 'outer' ||
        tower.destroyed || !(tower.hp > 0)) continue;
    if (getTeamTurret(world, self.team, tower.lane) !== tower) continue;
    const wave = visibleApproachingWave(world, tower);
    if (!wave && !(tower.underAttackCd > 0)) {
      const lost = tower.role === 'high' ? 'inner' : 'outer';
      if (!structures.some(s => s.role === lost && s.team === tower.team && s.lane === tower.lane &&
          s.destroyed && s.combatDelay > 0)) continue;
    }
    if (!assignGuards(world, self, tower, assigned, enemies)) continue;
    // A breached gate tells us where to regroup, never where an unseen
    // enemy went. The jade and the tower beat even a contested boss.
    const raider = enemies.find(m => !m.intangible &&
      Math.hypot(m.x - tower.x, m.y - tower.y) < tower.attackRange + 120);
    const target = interception(world, tower, raider, wave, expert);
    consider({
      x: target.x, y: target.y, dist: Math.hypot(self.x - target.x, self.y - target.y),
      kind: 'defend_tower', label: '回防' + laneName(tower.lane, self.team),
    }, raider || wave || tower.underAttackCd > 0 ? 1900 : 1190);
    return;
  }
}

// Count only the already observed line-up. A comparison at a gate or
// lair needs neither distances nor five new arrays on each decision.
function countNear(units, x, y, radius, defenders = false) {
  let count = 0;
  for (const unit of units) {
    if (defenders && unit.intangible) continue;
    const dx = x - unit.x, dy = y - unit.y;
    if (dx * dx + dy * dy < radius * radius) count++;
  }
  return count;
}

function nearerHelper(ally, camp, gap, self) {
  const d = Math.hypot(ally.x - camp.x, ally.y - camp.y);
  return d >= 520 && (d < gap || (d === gap && ally.id < self.id));
}

// A small heal should not reverse a retreat. A real save clears both
// walking and channeling, but mustn't turn a dodge into an instant dive.
function springOrder(unit, spring, dist, hp, retreatAt, enemyDist, hazards, now) {
  const { x, y, r } = spring;
  const home = dist <= r;
  if (home) unit.returningToSpring = hp < .9;
  else if (hp < retreatAt) unit.returningToSpring = true;
  else if ((unit.returningToSpring || unit.recallTimer > 0) && cancelRecoveredReturn(unit)) {
    if (nearGateFire(hazards, unit.x, unit.y)) unit.breakAwayUntil = now + Math.max(1, unit.recoverTimer || 0);
    else if (enemyDist < 450 && hp < .6) unit.breakAwayUntil = now + 1;
  }
  if (unit.returningToSpring || unit.recallTimer > 0) {
    return { x, y, r, dist, kind: 'fountain', home, label: home ? '泉内疗伤' : '撤回泉水回血' };
  }
  // Clear the bend around a hostile gate even if a soldier briefly takes
  // its fire. A withdrawal does not channel or wait for healing.
  if (unit.breakAwayUntil > now) {
    if (home || hp >= .9 || (enemyDist >= 450 && !hazards.some(g => g.laserR > 0))) unit.breakAwayUntil = 0;
    else return { x, y, dist, kind: 'withdraw', label: '脱离险境' };
  }
}

export function selectStrategicTarget(snapshot, self, threats, botState, findWallDetour, allowNavCache = false) {
  const hx = self.x;
  const hy = self.y;
  const worldW = snapshot.worldW || WORLD_W;
  const worldH = snapshot.worldH || WORLD_H;
  const selfTeam = self.team === 1 ? TEAM_RED : TEAM_BLUE;
  const enemyTeam = 1 - selfTeam;
  const ownSkill = self.ownSkill || 'frost';
  const meta = SKILL_TYPES[ownSkill] || {};
  const role = self.role || meta.role || 'warrior';
  const heroDef = HERO_ROSTER[self.heroIdx];
  const aaCfg = currentBasicAttack(self);
  const aaWallPierce = heroDef?.basicWallPierce ?? Boolean(aaCfg.wallPierce);
  const obstacles = snapshot.obstacles || ARENA_OBSTACLES;
  const ghostPhasing = role === 'assassin' && (self.ghostTimer || 0) > 0;
  const isRanged = !aaCfg.melee && !ghostPhasing;
  const stance = self.kind !== 'bot' ? (snapshot.aiStance || 'balanced') : 'balanced';
  const selfHpPct = Number.isFinite(self.hp) ? clamp(self.hp / Math.max(1, self.maxHp || 100), 0, 1) : 1;

  let best = null;
  let bestScore = -Infinity;
  let primarySiegeStruct = null;
  let canShootStructure = false;
  let passingShot = null;

  const signal = signalFor(snapshot, self);
  const consider = (item, rawScore) => {
    if (signal?.kind === 'attack') {
      const objective = item.foe || item.campObj || (item.kind === 'drop' ? item : null);
      if (onMark(signal, objective) || (onMark(signal, item.structObj) && hasSiegeWave(snapshot, item.structObj))) {
        rawScore = Math.max(rawScore, 1870 - Math.min(item.dist || 0, 1200) * .04);
      }
    }
    if (rawScore > bestScore) {
      bestScore = rawScore;
      best = item;
    }
  };

  const myBase = getTeamBase(snapshot, selfTeam) || ARENA_BASES?.[selfTeam];
  const enemies = threats.enemies;
  let nearestOpp = null;
  let nearestOppDist = Infinity;
  for (let i = 0; i < enemies.length; i++) {
    const en = enemies[i];
    if (en.dist < nearestOppDist) {
      nearestOppDist = en.dist;
      nearestOpp = en;
    }
  }

  const myFountain = ARENA_FOUNTAINS[selfTeam];
  const df = Math.hypot(myFountain.x - hx, myFountain.y - hy);
  const retreatHp = stance === 'aggressive' ? .24 : stance === 'defensive' ? .42 : .32;
  // Resolve healing before selecting defenders so a saved ally can help this turn.
  if (!snapshot.practice) {
    const order = springOrder(self, myFountain, df, selfHpPct, retreatHp,
      nearestOppDist, threats.structureHazards, snapshot.simTime);
    if (order) consider(order, order.kind === 'fountain' ? Infinity : 1890);
  }

  const assigned = [];
  if (myBase && !myBase.destroyed) defendJade(snapshot, myBase, self, threats, assigned, consider);
  if (!snapshot.practice && selfHpPct > .28 && !assigned.includes(self)) defendNextTower(snapshot, self, threats, assigned, consider);

  const totalCd = (self.skillCooldowns?.[0] || 0) + (self.skillCooldowns?.[1] || 0) + (self.skillCooldowns?.[2] || 0);
  for (const camp of snapshot.neutrals || []) {
    if (!(camp.dropTime > 0) || camp.kind !== 'overlord' ||
        leaveCampToAlly(camp, self, snapshot.mechs, snapshot)) continue;
    const d = Math.hypot(camp.x - hx, camp.y - hy);
    const race = threats.expert && !assigned.includes(self) && selfHpPct >= .5 &&
      (nearestOppDist > 320 || d < 230);
    const travel = d > 840 && selfHpPct > .55 && !assigned.includes(self)
      ? crossingRoute(snapshot, self, camp, enemies)?.distance ?? d : d;
    if (travel > (race ? 1120 : 840) || travel > camp.dropTime * 150) continue;
    consider({ x: camp.x, y: camp.y, dist: d, kind: 'drop', label: '抢夺穷奇牙' },
      race ? 1920 - travel * .26 : 1860 - travel * .72);
  }

  const breached = breachedLane(snapshot.structures, enemyTeam);
  const enemyBase = getTeamBase(snapshot, enemyTeam);
  const escort = selfHpPct > retreatHp ? escortSoldier(snapshot, self) : null;
  const markedTower = signal?.kind === 'attack' && snapshot.structures?.find(s =>
    !s.destroyed && s.kind === 'turret' && s.team === enemyTeam && onMark(signal, s));
  const lane = markedTower?.lane || escort?.lane || activeLane(snapshot, self);
  const defend = getTeamTurret(snapshot, selfTeam, lane);
  const wave = readWave(snapshot, self, lane, aaCfg, botState, defend);
  const pressure = wave.pressure;
  const healthy = selfHpPct >= retreatHp && !self.returningToSpring;
  const hunter = role === 'assassin';
  const homeCamp = openingHunt(self);
  const opening = healthy && homeCamp && snapshot.simTime < 18 && !self.deaths && !(self.redBuffTimer > 0);
  if (!snapshot.practice && healthy && role === 'support' && !pressure) {
    supportShooter(snapshot, self, threats.allies, consider);
  }
  if (healthy && !opening && !snapshot.practice && !assigned.includes(self)) {
    clearLane(self, wave, defend, consider);
  }
  if (defend?.underAttackCd > 0 && (snapshot.practice || defend.role === 'outer') && selfHpPct > .28) {
    const gap = Math.hypot(hx - defend.x, hy - defend.y);
    consider({ x: defend.x, y: defend.y, dist: gap, kind: 'defend_tower', label: '回防' + laneName(lane, selfTeam) },
      1540 - gap * .32);
  }
  // Keep the two core laners on the remaining roads while the other
  // three use the breach. A close or wounded jade calls them back.
  const healthyBase = enemyBase && enemyBase.hp > enemyBase.maxHp * .30;
  const splitPush = breached && healthyBase && !snapshot.practice &&
    (role === 'warrior' || role === 'marksman') &&
    Math.hypot(hx - enemyBase.x, hy - enemyBase.y) > 750 &&
    snapshot.minions?.some(m => m.alive && m.team === selfTeam && m.lane === lane);
  const enemyTurret = (escort || !breached || splitPush) && getTeamTurret(snapshot, enemyTeam, lane);
  const siegeObj = (enemyTurret && !enemyTurret.destroyed) ? enemyTurret : enemyBase;
  if (siegeObj && !siegeObj.destroyed) {
    const ds = Math.hypot(siegeObj.x - hx, siegeObj.y - hy);
    const standDist = clamp((aaCfg.range || 240) * .78 + (siegeObj.r || 36), 80,
      siegeObj.kind === 'turret' ? siegeObj.attackRange - 20 : (siegeObj.attackRange || 270) + 120);
    const overlordBoost = escort ? 290 : 0;
    if (escort) {
      const gap = Math.hypot(hx - escort.x, hy - escort.y);
      if (gap > 235) consider({
        x: escort.x, y: escort.y, dist: gap, kind: 'escort', label: '护送' + laneName(lane, selfTeam) + '兵线',
      }, 1750 - gap * .17);
    }
    const allyCount = countNear(threats.allies, siegeObj.x, siegeObj.y, 520);
    const enemyGuard = countNear(enemies, siegeObj.x, siegeObj.y, 420, true);
    const capacity = siegeObj.maxHp || ARENA_BASES[enemyTeam].maxHp;
    const jadeMissing = 1 - clamp((siegeObj.hp ?? capacity) / capacity, 0, 1);
    const breachBonus = siegeObj.kind === 'base' && breached && selfHpPct > 0.50 && stance !== 'defensive'
      ? 185 + Math.round(jadeMissing * 260) + (snapshot.overdrivePhaseActive ? 120 : 0)
      : 0;
    const pushBonus = (selfHpPct > 0.50 ? 1150 : 620) + breachBonus + overlordBoost + allyCount * 110 - enemyGuard * 95 + (stance === 'aggressive' ? 90 : stance === 'defensive' ? -110 : 0);
    // Keep routing around the parapet until an actual basic attack can
    // land. A point at the ideal range can be on the wrong side of it.
    canShootStructure = ds <= aaCfg.range + (siegeObj.r || 36) + 12 &&
      clearStructureShot(snapshot, self, siegeObj, aaCfg, aaWallPierce);
    const holdRange = canShootStructure && ds < standDist + 35;
    const angFromStruct = Math.atan2(hy - siegeObj.y, hx - siegeObj.x);
    // Standing still can extend a tail. Do not use that bonus to
    // push an already settled pilot backwards and cancel the bonus.
    const restingDist = aaCfg.coiledRange ? heroDef.attack.range * .78 + (siegeObj.r || 36) : standDist;
    const firingDist = Math.min(standDist, restingDist) * .92;
    let tx = holdRange ? siegeObj.x + Math.cos(angFromStruct) * firingDist : siegeObj.x;
    let ty = holdRange ? siegeObj.y + Math.sin(angFromStruct) * firingDist : siegeObj.y;
    let unsafeStep = false;
    if (holdRange && siegeObj.kind === 'turret' && ds < firingDist - HEAD_R) {
      // A charge can end against the side of a tower. If straight back
      // is jungle, slide diagonally toward our soldiers while firing.
      if (!onTowerRoad(siegeObj, { x: tx, y: ty })) {
        const along = laneProjection(siegeObj, lane, selfTeam).along;
        const home = lanePoint(lane, selfTeam, along - firingDist);
        const turn = normalizeAngle(Math.atan2(home.y - siegeObj.y, home.x - siegeObj.x) - angFromStruct);
        tx = siegeObj.x + Math.cos(angFromStruct + turn / 2) * firingDist;
        ty = siegeObj.y + Math.sin(angFromStruct + turn / 2) * firingDist;
        unsafeStep = Math.abs(turn) > Math.PI / 2 || !onTowerRoad(siegeObj, { x: tx, y: ty }) ||
          pointToSegmentDistSq(siegeObj.x, siegeObj.y, hx, hy, tx, ty) < (siegeObj.r + HEAD_R - .01) ** 2 ||
          lineBlockedByWalls(hx, hy, tx, ty, obstacles, HEAD_R - .01);
      }
      // Never give up a safe shot to step into another tower or the jade.
      unsafeStep ||= snapshot.structures.some(s =>
        !s.destroyed && s !== siegeObj && s.team !== selfTeam &&
        pointToSegmentDistSq(s.x, s.y, hx, hy, tx, ty) < (s.attackRange + HEAD_R) ** 2);
    }
    const supported = hasSiegeWave(snapshot, siegeObj);
    const idleTower = siegeObj.kind === 'turret' && !supported && !escort;
    const siegeScore = (idleTower ? Math.min(pushBonus, 1160) : pushBonus) -
      Math.min(ds, 1050) * .22 + (supported ? 260 : 0);
    if (idleTower && healthy && !wave.target && !snapshot.practice && !opening) {
      meetWave(snapshot, self, siegeObj, ds, botState, consider);
    } else if (botState) botState.meeting = null;
    // A side-lane spawn can be a few steps outside the road. Guide the
    // first bend via the friendly line before routing across the jungle.
    const leavingHome = lane !== 'mid' && siegeObj.lane && !snapshot.practice && df < 740;
    const approach = leavingHome ? null : towerApproach(snapshot, siegeObj, self);
    let waypoint = approach ?? (siegeObj.lane && ds > TOWER_APPROACH_RANGE ? laneWaypoint(self, siegeObj) : null);
    // A destroyed side gate opens a second route all the way to the
    // jade. Stay on the flank with a living wave. A mid-lane duel
    // should not keep pulling the side-laner off an open road.
    if (!waypoint && breached && siegeObj.kind === 'base' && !snapshot.practice &&
        ds > 650 && lane !== 'mid' && !getTeamTurret(snapshot, enemyTeam, lane) &&
        laneProjection(self, lane, selfTeam).offsetSq <= 320 ** 2 &&
        snapshot.minions?.some(u => u.alive && u.team === selfTeam && u.lane === lane)) {
      waypoint = laneWaypoint(self, { lane, x: siegeObj.x, y: siegeObj.y });
    }
    // A firing circle also covers the jungle. Step onto the nearer end
    // of the road before settling into ranged attack distance.
    if (!waypoint && siegeObj.kind === 'turret' && !onTowerRoad(siegeObj, self)) {
      const along = laneProjection(siegeObj, lane, selfTeam).along;
      const sideSign = laneProjection(self, lane, selfTeam).along > along ? 1 : -1;
      waypoint = lanePoint(lane, selfTeam, along + sideSign * firingDist);
    }
    primarySiegeStruct = siegeObj;
    // A turn carries the diver a few steps closer to the gate. That
    // distance gain cannot turn an impossible shot into a better job.
    const distantBase = siegeObj.kind === 'base' && healthyBase && !supported && !canShootStructure;
    const relieving = botState?.order === 'clear_wave';
    const clearFirst = best?.kind === 'clear_wave' &&
      (idleTower || (distantBase && blocksOpenLane(snapshot, self, best.soldier, relieving))) &&
      !isTankingTower(snapshot, siegeObj);
    if (!clearFirst) consider(
      {
        x: waypoint?.x ?? clamp(tx, 80, worldW - 80),
        y: waypoint?.y ?? clamp(ty, 80, worldH - 80),
        structObj: siegeObj,
        rejoining: Boolean(approach || (breached && siegeObj.kind === 'base' && !snapshot.practice && !canShootStructure)),
        inPosition: (unsafeStep || ds >= firingDist - HEAD_R) && ds <= standDist,
        dist: ds,
        kind: siegeObj.kind === 'base' ? 'siege_base' : 'siege_turret',
        label: siegeObj.kind === 'base' ? '强攻敌方木禾' : (supported ? '随兵拆' : '进攻') + laneName(lane, selfTeam) + siegeObj.name,
      },
      siegeScore
    );
  }

  const campStandPoint = (camp, dc, isBoss) => {
    // Recognise the same telegraph as steering, after its normal
    // reaction delay. Walk out without dropping a shot at the lair.
    if (isBoss && camp.aoeWindup > 0) {
      const quake = threats.bossAoes?.find(zone => zone.source === camp);
      if (quake && dc < quake.r + 30) {
        const angle = Math.atan2(hy - camp.y, hx - camp.x);
        const stand = quake.r + 42;
        return { x: camp.x + Math.cos(angle) * stand, y: camp.y + Math.sin(angle) * stand,
          inPosition: false, escaping: true };
      }
    }
    // Even a short bite reaches the near side of a large body. Do
    // not keep pushing into it until a shock leaves no way out.
    const campR = camp.r || (isBoss ? 34 : 26);
    const leash = camp.leashDist || (isBoss ? 290 : 260);
    const hasLoS = aaWallPierce || !lineBlockedByWalls(hx, hy, camp.x, camp.y, obstacles);
    if (!hasLoS) return { x: camp.x, y: camp.y, inPosition: false };
    // Keep a bite in reach even while phasing. Chasing the exact centre
    // would reverse the next step, then flip the beast on every frame.
    if (!isRanged && !isBoss) {
      return { x: camp.x, y: camp.y, inPosition: dc <= aaCfg.range * .88 + campR };
    }
    const maxStand = Math.min(aaCfg.range + campR - 14, leash - 20);
    const ideal = isRanged ? clamp(aaCfg.range * 0.72, campR + HEAD_R + 92, maxStand - 8) : maxStand - 8;
    const minStand = Math.max(campR + HEAD_R + 62, Math.min(ideal - 26, aaCfg.range * 0.48));
    const baseAng = dc > 1e-3 ? Math.atan2(hy - camp.y, hx - camp.x) : normalizeAngle((self.angle || 0) + Math.PI);
    let tx = clamp(camp.x + Math.cos(baseAng) * ideal, 80, worldW - 80);
    let ty = clamp(camp.y + Math.sin(baseAng) * ideal, 80, worldH - 80);
    if (obstacles.length && lineBlockedByWalls(camp.x, camp.y, tx, ty, obstacles, HEAD_R)) {
      for (const turn of [0.45, -0.45, 0.9, -0.9, 1.4, -1.4]) {
        const cx = clamp(camp.x + Math.cos(baseAng + turn) * ideal, 80, worldW - 80);
        const cy = clamp(camp.y + Math.sin(baseAng + turn) * ideal, 80, worldH - 80);
        if (!lineBlockedByWalls(camp.x, camp.y, cx, cy, obstacles, HEAD_R)) {
          tx = cx;
          ty = cy;
          break;
        }
      }
    }
    return { x: tx, y: ty, inPosition: dc >= minStand && dc <= maxStand };
  };

  const neutrals = snapshot.neutrals || [];
  const patrol = hunter && healthy && !opening && !snapshot.practice && farming(snapshot) &&
    !breached && !escort && !signal && !assigned.includes(self) && selfHpPct >= .5 && nearestOppDist > 500;
  const huntRange = hunter ? 950 : 650;
  for (let i = 0; i < neutrals.length; i++) {
    const camp = neutrals[i];
    if (!camp) continue;
    const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
    const firstHunt = opening && homeCamp.id === camp.id;
    const throughPass = isBoss && self.lairRoute && self.lairRoute.id === camp.id &&
      self.lairRoute.until > snapshot.simTime && (snapshot.openPasses & self.lairRoute.bit) &&
      !pressure && !assigned.includes(self) && nearestOppDist > 320 && selfHpPct > .62;
    // Only a visible animal can be a combat target. Distant patrols
    // below are chosen independently, from the public map.
    if (!firstHunt && !isBoss && !onMark(signal, camp)) {
      if (!camp.alive || (camp.parentId && !hunter)) continue;
      const dx = camp.x - hx, dy = camp.y - hy;
      if (dx * dx + dy * dy > huntRange * huntRange) continue;
    }
    if (snapshot.hasSight?.(selfTeam, camp) === false) {
      // Route to a known landmark. No tracking a displaced monster or
      // reacting to its health, attack or aggro across the mountains.
      const x = camp.homeX ?? camp.x, y = camp.homeY ?? camp.y;
      const dist = Math.hypot(x - hx, y - hy);
      if (isBoss && camp.alive && selfHpPct >= .45 && (hunter || snapshot.practice || throughPass)) {
        const support = countNear(threats.allies, x, y, 520);
        const point = { x, y, dist, kind: 'neutral_boss', label: '探查' + camp.name };
        const route = hunter && !pressure && !assigned.includes(self) && selfHpPct > .65 && dist > 1100 &&
          crossingRoute(snapshot, self, point, enemies);
        consider(point, throughPass ? 1280 : route ? 1270 - route.distance * .14 :
          1040 + support * 130 + (selfHpPct > .65 ? 85 : -90) - dist * .26);
      } else if (firstHunt && snapshot.hasSight(selfTeam, { x, y }) === false) {
        consider({ x, y, dist, kind: 'neutral_buff', label: '探查' + camp.name }, 1360 - dist * .1);
      }
      continue;
    }
    if (!camp.alive) continue;
    const dc = Math.hypot(camp.x - hx, camp.y - hy);
    if (onMark(signal, camp) && !camp.parentId && (!isBoss || selfHpPct >= .45)) {
      const stand = campStandPoint(camp, dc, isBoss);
      consider({ ...stand, campObj: camp, dist: dc, kind: isBoss ? 'neutral_boss' : 'neutral_buff',
        label: stand.escaping ? '避开震地' : '合击' + camp.name }, 1600);
      continue;
    }
    if (isBoss) {
      if (selfHpPct < 0.45 && camp.aggroTargetId !== self.id) continue;
      const alliesNear = countNear(threats.allies, camp.x, camp.y, 520);
      const engaged = camp.aggroTargetId != null ? 240 : 0;
      const route = dc > 830 && !pressure && !assigned.includes(self) && selfHpPct > .56 &&
        (hunter || (alliesNear && engaged && alliesNear < 3)) && crossingRoute(snapshot, self, camp, enemies);
      const travel = route ? route.distance : dc;
      // Send one nearby helper. Keep a defender on a threatened lane,
      // and never converge on a monster we cannot currently see.
      const contest = threats.expert && alliesNear > 0 && alliesNear < 3 && !pressure &&
        !assigned.includes(self) && selfHpPct >= .56 && travel < 1110 &&
        !threats.allies.some(a => a.hpPct >= .56 && a.dist < 1200 &&
          nearerHelper(a, camp, travel, self)) &&
        countNear(enemies, camp.x, camp.y, 520, true) <= alliesNear + 1;
      if (!contest && !throughPass && !snapshot.practice && !hunter && camp.aggroTargetId !== self.id &&
          (pressure || travel > 830 || !(engaged || alliesNear && travel < 520))) continue;
      const bossScore = 1040 + alliesNear * 130 + engaged + (selfHpPct > 0.65 ? 85 : -90) - travel * 0.26 +
        (contest ? (camp.hp < camp.maxHp * .4 ? 380 : 220) : 0);
      const stand = campStandPoint(camp, dc, true);
      consider(
        {
          x: stand.x,
          y: stand.y,
          inPosition: stand.inPosition,
          campObj: camp,
          dist: dc,
          kind: 'neutral_boss',
          label: stand.escaping ? '避开震地' : camp.kind === 'tyrant' ? '争夺烛龙' : '争夺穷奇',
        },
        throughPass ? Math.max(bossScore, 1280) : bossScore
      );
    } else if (firstHunt || dc < huntRange) {
      // Finish a nearby pack only while hunting it. A lone youngster
      // must not pull a laner away from the wave or call a bot across a wall.
      if (camp.parentId && (!hunter || camp.aggroTargetId !== self.id ||
          dc > aaCfg.range + camp.r || lineBlockedByWalls(hx, hy, camp.x, camp.y, obstacles))) continue;
      if (!snapshot.practice && !firstHunt && camp.aggroTargetId !== self.id &&
          (snapshot.simTime < 18 || (!hunter && (pressure || dc > 360)))) continue;
      if (leaveCampToAlly(camp, self)) continue;
      if (!healthy && !snapshot.practice) {
        // A last hit can face backwards. It must never steer us back
        // into the camp or spend a movement skill on the way home.
        if (!passingShot && !(self.attackCd > 0) && camp.hp <= aaCfg.dmg &&
            dc <= aaCfg.range + (camp.r || 26) &&
            (aaWallPierce || !lineBlockedByWalls(hx, hy, camp.x, camp.y, obstacles))) {
          passingShot = camp;
        }
        continue;
      }
      const needsBlue = camp.kind === 'blue_buff' && (self.blueBuffTimer || 0) < 4 && (role === 'mage' || role === 'support' || totalCd >= 5);
      const needsRed = camp.kind === 'red_buff' && (self.redBuffTimer || 0) < 4 && (role === 'marksman' || role === 'assassin' || role === 'warrior');
      const alreadyHas = (camp.kind === 'blue_buff' && (self.blueBuffTimer || 0) > 6) || (camp.kind === 'red_buff' && (self.redBuffTimer || 0) > 6);
      const campBonus = camp.parentId ? -225 : (needsBlue || needsRed) ? 260 : alreadyHas ? -280 : 120;
      const score = firstHunt ? 1360 - dc * .1 : (patrol ? 1210 : hunter ? 1040 : 830) +
        campBonus + (camp.aggroTargetId === self.id ? 260 : 0) - dc * (patrol ? .16 : .34);
      const stand = campStandPoint(camp, dc, false);
      consider(
        {
          x: stand.x,
          y: stand.y,
          inPosition: stand.inPosition,
          campObj: camp,
          dist: dc,
          kind: 'neutral_buff',
          label: '猎取' + camp.name,
        },
        score
      );
    }
  }

  if (patrol && bestScore <= 1160) scoutLairs(snapshot, self, botState, consider, enemies);
  const chaseBias = stance === 'aggressive' ? 160 : stance === 'defensive' ? -160 : 0;
  if (healthy || ghostPhasing) {
    contestLane(snapshot, self, threats, aaCfg, consider, {
      pierce: aaWallPierce, health: selfHpPct, pressure, bias: chaseBias, clearing: best?.kind === 'clear_wave',
    });
  }

  if (signal && !assigned.includes(self) && !self.returningToSpring) respondToSignal(snapshot, self, signal, consider);

  const bushes = snapshot.bushes;
  if (bushes && selfHpPct < retreatHp + 0.08 && !((self.shieldTimer || 0) > 0 || (self.ghostTimer || 0) > 0)) {
    let bestBush = null;
    let bestBushDist = 420;
    for (let i = 0; i < bushes.length; i++) {
      const b = bushes[i];
      const db = Math.hypot(b.x - hx, b.y - hy);
      // The map shows each root. A burn or a grazing family must
      // change this choice only once our team can see it.
      if (db < bestBushDist && reliableCover(snapshot, b, self.team) && !atRiskFromWind(snapshot, b, self.team)) {
        const enemyNearBush = enemies.some(e => Math.hypot(e.x - b.x, e.y - b.y) < b.r + 140);
        if (!enemyNearBush) {
          bestBushDist = db;
          bestBush = b;
        }
      }
    }
    if (bestBush) {
      consider({ x: bestBush.x, y: bestBush.y, dist: bestBushDist, kind: 'bush', label: '入草隐身回血' }, 920 - bestBushDist * 0.45);
    }
  }

  if ((ownSkill === 'stone' || ownSkill === 'pulse' || ownSkill === 'flood') &&
      !signal && !assigned.includes(self) && !canShootStructure) {
    const job = riverOrder(snapshot, self, botState, best, nearestOppDist, defend, pressure);
    if (job) best = job;
  }
  let roleDesiredAngle = null;
  let roleLabel = '';
  let kiting = false;
  if (nearestOpp && best?.kind !== 'withdraw' && best?.kind !== 'drop' && best?.kind !== 'defend_base' && best?.kind !== 'fountain') {
    const toOppAngle = Math.atan2(nearestOpp.y - hy, nearestOpp.x - hx);
    const oppDist = nearestOpp.dist;
    const ultActive =
      (self.frenzyTimer || 0) > 0 || (self.barrageTimer || 0) > 0 || (self.sniperTimer || 0) > 0 ||
      (self.shieldTimer || 0) > 0 || (self.pulseTimer || 0) > 0 || (self.ghostTimer || 0) > 0 ||
      (self.decoyTimer || 0) > 0 || (self.frostTimer || 0) > 0 || (self.blazeTimer || 0) > 0 || (self.greedTimer || 0) > 0;
    const hasOppLoS = aaWallPierce || !lineBlockedByWalls(hx, hy, nearestOpp.x, nearestOpp.y, obstacles);
    const kiteDist = Math.max(HEAD_R * 2 + 65, aaCfg.range * (role === 'mage' ? .72 : .56));
    const allyInCrisis = role === 'support' && selfHpPct > 0.55 && threats.allies.length > 0 &&
      threats.allies[0].hpPct < 0.42 && Math.hypot(nearestOpp.x - threats.allies[0].x, nearestOpp.y - threats.allies[0].y) < 240;

    if (ghostPhasing && oppDist < 540) {
      roleDesiredAngle = phaseThroughAngle(self, nearestOpp);
      roleLabel = '幽影穿墙强袭';
    } else if (isRanged && (role === 'marksman' || role === 'mage') && oppDist <= heroFiringRange(self, aaCfg, snapshot.weather, nearestOpp) &&
        hasOppLoS && (ultActive || best?.kind === 'intercept')) {
      // A pursuer has to close a real gap before another retreat. Keep
      // creating room through the turn, then settle into the firing lane.
      const pressed = nearestOpp.id != null && botState?.spacingId === nearestOpp.id;
      kiting = oppDist < kiteDist + (pressed ? 28 : -8);
      const offset = kiting ? kiteDist + 46 - oppDist : kiteDist - oppDist;
      const turn = Math.PI / 2 + clamp(offset / 48, -.52, Math.PI / 2);
      // Only settle a choice of two strafes. Cover, tower fire and
      // incoming attacks still take precedence in the steering pass.
      const gust = aaCfg.windborne ? valleyWind(snapshot.weather, hx, hy) : 0;
      const cross = gust * (Math.cos(toOppAngle) + Math.sin(toOppAngle));
      const fallback = ((String(self.id || '').charCodeAt(0) || 1) & 1) === 0 ? 1 : -1;
      const strafeDir = Math.abs(cross) > .32 ? Math.sign(cross) : fallback;
      roleDesiredAngle = normalizeAngle(toOppAngle + strafeDir * turn);
      roleLabel = role === 'marksman' ? (kiting ? '保持射程' : '边走边射') : (kiting ? '拉开距离' : '游走施法');
    } else if (isRanged && !allyInCrisis && oppDist < kiteDist && (hasOppLoS || oppDist < 145)) {
      roleDesiredAngle = normalizeAngle(toOppAngle + Math.PI);
      roleLabel = role === 'marksman' ? '保持射程' : role === 'support' ? '后撤自保' : '拉开距离';
      kiting = true;
    } else if ((role === 'support' || role === 'warrior') && threats.allies.length > 0 && (!best || bestScore < 720)) {
      const ally = threats.allies[0];
      const enemyDivingAlly = ally.hpPct < 0.55 && Math.hypot(nearestOpp.x - ally.x, nearestOpp.y - ally.y) < 300;
      if (enemyDivingAlly) {
        roleDesiredAngle = toOppAngle;
        roleLabel = '掩护队友';
      } else if (role === 'support' && ally.dist > 280) {
        roleDesiredAngle = Math.atan2(ally.y - hy, ally.x - hx);
        roleLabel = '靠拢队友';
      }
    }
  }

  if (botState) botState.spacingId = kiting ? nearestOpp?.id : null;
  if (!best) {
    const target = getTeamBase(snapshot, enemyTeam) || ARENA_BASES[enemyTeam];
    best = { x: target.x, y: target.y, dist: Math.hypot(target.x - hx, target.y - hy),
      kind: 'lane_push', label: '兵线推进' };
  }

  if (best?.inPosition && best.foe && roleDesiredAngle == null) {
    roleDesiredAngle = Math.atan2(best.foe.y - hy, best.foe.x - hx);
  }
  const ghostActive = (self.ghostTimer || 0) > 0;
  let routed = { angle: roleDesiredAngle ?? Math.atan2(best.y - hy, best.x - hx), blockedByWall: false, wallDist: Infinity };
  if (roleDesiredAngle === null) {
    const canReuseNav = Boolean(
      allowNavCache &&
      botState?.cachedNav &&
      botState.cachedNavGhost === ghostActive &&
      botState.cachedRejoining === best.rejoining &&
      Math.hypot(hx - botState.cachedNavX, hy - botState.cachedNavY) < 44 &&
      Math.hypot(best.x - botState.cachedNavTx, best.y - botState.cachedNavTy) < 56
    );
    if (canReuseNav) {
      routed = botState.cachedNav;
    } else {
      routed = best.rejoining && !ghostActive
        ? findNavNextWaypoint(hx, hy, best.x, best.y, siegeObstacles(snapshot, self, best))
        : findWallDetour(hx, hy, best.x, best.y, worldW, worldH, ghostActive, obstacles);
      if (botState) {
        botState.cachedNav = routed;
        botState.cachedNavX = hx;
        botState.cachedNavY = hy;
        botState.cachedNavTx = best.x;
        botState.cachedNavTy = best.y;
        botState.cachedNavGhost = ghostActive;
        botState.cachedRejoining = best.rejoining;
      }
    }
  }

  return {
    target: best,
    desiredAngle: roleDesiredAngle === null && !ghostActive
      ? bearingPastStructures(self, routed, snapshot.structures, best.structObj)
      : routed.angle,
    waypoint: routed.viaGraph || (!routed.blockedByWall && Number.isFinite(routed.x)) ? routed : null,
    blockedByWall: routed.blockedByWall,
    wallDist: routed.wallDist,
    nearestOpp,
    nearestOppDist,
    primarySiegeStruct,
    canShootStructure,
    passingShot,
    lanePressure: pressure,
    soldier: wave.shot,
    kiting,
    reason: roleLabel || best.label,
  };
}

export function computePredictiveAim(self, target, projSpeed = 0, wallPierce = false, obstacles = ARENA_OBSTACLES) {
  if (!target) return null;
  if (!wallPierce && lineBlockedByWalls(self.x, self.y, target.x, target.y, obstacles)) {
    return null;
  }
  if (projSpeed > 0) {
    const spd = Number.isFinite(target.speed) ? target.speed : 0;
    const vx = (target.dirX ?? Math.cos(target.angle || 0)) * spd;
    const vy = (target.dirY ?? Math.sin(target.angle || 0)) * spd;
    return solveBallisticIntercept(self.x, self.y, target.x, target.y, vx, vy, projSpeed, 0.50).angle;
  }
  return Math.atan2(target.y - self.y, target.x - self.x);
}
