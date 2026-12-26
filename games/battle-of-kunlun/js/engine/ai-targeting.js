import { bearingPastStructures, findNavNextWaypoint, siegeObstacles } from './nav-graph.js';
import { clearStructureShot, hasSiegeWave, towerApproach, TOWER_APPROACH_RANGE } from '../core/siege.js';
import {
  ARENA_BASES,
  ARENA_FOUNTAINS,
  ARENA_OBSTACLES,
  HEAD_R,
  HERO_ROSTER,
  ROLE_BASIC_ATTACK,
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
import { getTeamBase, getTeamTurret } from './objectives.js';
import { breachedLane, guardDistanceSq, leaveCampToAlly, visibleApproachingWave } from '../core/battle-guide.js';
import { structureSight } from '../core/team-sight.js';
import { lanePoint, laneProjection, laneWaypoint, onTowerRoad } from '../core/lanes.js';

// Everyone makes the same choice from the visible field. Account for a
// player already on site before sending a bot. A single defender cannot
// cover a second pass while the first one still needs them.
function assignGuards(world, self, building, assigned, count = 1) {
  const radiusSq = structureSight(building) ** 2;
  while (count-- > 0) {
    let chosen = null, least = Infinity;
    for (const ally of world.mechs || []) {
      if (ally.team !== self.team || ally.dead || assigned.includes(ally)) continue;
      if (building.kind === 'turret' && ally.hp <= ally.maxHp * .28) continue;
      const automatic = ally.kind === 'bot' || (ally.kind === 'local' ? world.aiEnabled : ally.aiAuto);
      if (!automatic && (ally.x - building.x) ** 2 + (ally.y - building.y) ** 2 > radiusSq) continue;
      const cost = automatic ? guardDistanceSq(ally, building) : -1;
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

function defendJade(world, base, self, enemies, assigned, consider) {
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
  if (!world.practice && !assignGuards(world, self, base, assigned, needed)) return;
  const watch = !nearest && !wave && !hit;
  const target = watch ? lanePoint(exposed, self.team, base.attackRange * .65) : nearest || wave || base;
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

function defendInner(world, self, assigned, consider) {
  const structures = world.structures || [];
  for (const tower of structures) {
    if (tower.team !== self.team || tower.role !== 'inner' || tower.destroyed || !(tower.hp > 0)) continue;
    const outer = structures.find(s => s.role === 'outer' && s.team === tower.team && s.lane === tower.lane);
    if (outer && !outer.destroyed) continue;
    const wave = visibleApproachingWave(world, tower);
    if (!wave && !(tower.underAttackCd > 0 || outer?.combatDelay > 0)) continue;
    if (!assignGuards(world, self, tower, assigned)) continue;
    // A breached gate tells us where to regroup, never where an unseen
    // enemy went. The jade and the tower beat even a contested boss.
    const target = wave || tower;
    consider({
      x: target.x, y: target.y, dist: Math.hypot(self.x - target.x, self.y - target.y),
      kind: 'defend_tower', label: '回防' + laneName(tower.lane, self.team),
    }, 1900);
    return;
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
  const aaCfg = (heroDef?.role === role ? heroDef.attack : null) || ROLE_BASIC_ATTACK[role] || ROLE_BASIC_ATTACK.mage;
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
  let primaryNeutral = null;

  const consider = (item, rawScore) => {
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

  const assigned = [];
  if (myBase && !myBase.destroyed) defendJade(snapshot, myBase, self, enemies, assigned, consider);
  if (!snapshot.practice && selfHpPct > .28 && !assigned.includes(self)) defendInner(snapshot, self, assigned, consider);

  const myFountain = ARENA_FOUNTAINS?.[selfTeam];
  const retreatHp = stance === 'aggressive' ? 0.24 : stance === 'defensive' ? 0.46 : 0.32;
  if (myFountain && selfHpPct < retreatHp && !((self.shieldTimer || 0) > 0)) {
    const df = Math.hypot(myFountain.x - hx, myFountain.y - hy);
    if (df > (myFountain.r ?? 140) * 0.6) {
      consider(
        { x: myFountain.x, y: myFountain.y, dist: df, kind: 'fountain', label: '撤回泉水回血' },
        1440 - df * 0.16 + (1 - selfHpPct) * 320
      );
    }
  }

  const totalCd = (self.skillCooldowns?.[0] || 0) + (self.skillCooldowns?.[1] || 0) + (self.skillCooldowns?.[2] || 0);
  for (const camp of snapshot.neutrals || []) {
    if (!(camp.dropTime > 0) || camp.kind !== 'overlord' ||
        leaveCampToAlly(camp, self, snapshot.mechs)) continue;
    const d = Math.hypot(camp.x - hx, camp.y - hy);
    if (d > 840 || d > camp.dropTime * 150) continue;
    consider({ x: camp.x, y: camp.y, dist: d, kind: 'drop', label: '抢夺穷奇牙' }, 1860 - d * .72);
  }

  const breached = breachedLane(snapshot.structures, enemyTeam);
  const enemyBase = getTeamBase(snapshot, enemyTeam);
  // A fang cannot help a lone attacker. Prefer the nearest advancing
  // wave with a building in front of it, especially a surviving archer.
  let escort = null, cost = Infinity;
  if (self.overlordBuffTimer > 0 && selfHpPct > retreatHp) {
    for (const soldier of snapshot.minions || []) {
      if (!soldier.alive || soldier.team !== selfTeam) continue;
      const tower = getTeamTurret(snapshot, enemyTeam, soldier.lane) || enemyBase;
      if (!tower) continue;
      const d = Math.hypot(soldier.x - hx, soldier.y - hy);
      const remaining = Math.hypot(soldier.x - tower.x, soldier.y - tower.y);
      const score = d + remaining * .61 - (soldier.ranged ? 125 : 0);
      if (score < cost && d < 1450 && d < self.overlordBuffTimer * 160) {
        cost = score;
        escort = soldier;
      }
    }
  }
  const lane = escort?.lane || self.lane || 'mid';
  const defend = getTeamTurret(snapshot, selfTeam, lane);
  if (defend?.underAttackCd > 0 && (snapshot.practice || defend.role !== 'inner') && selfHpPct > .28) {
    const gap = Math.hypot(hx - defend.x, hy - defend.y);
    consider({ x: defend.x, y: defend.y, dist: gap, kind: 'defend_tower', label: '回防' + laneName(lane, selfTeam) },
      1540 - gap * .32);
  }
  const enemyTurret = (escort || !breached) && getTeamTurret(snapshot, enemyTeam, lane);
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
    const allyCount = threats.allies.filter((a) => Math.hypot(a.x - siegeObj.x, a.y - siegeObj.y) < 520).length;
    const enemyGuard = enemies.filter((e) => !e.intangible && Math.hypot(e.x - siegeObj.x, e.y - siegeObj.y) < 420).length;
    const jadeMissing = 1 - clamp((siegeObj.hp ?? 2400) / Math.max(1, siegeObj.maxHp || 2400), 0, 1);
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
    const firingDist = standDist * .92;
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
    const siegeScore = pushBonus - Math.min(ds, 1050) * .22 + (supported ? 260 : 0);
    const approach = towerApproach(snapshot, siegeObj, self);
    let waypoint = approach ?? (siegeObj.lane && ds > TOWER_APPROACH_RANGE ? laneWaypoint(self, siegeObj) : null);
    // A firing circle also covers the jungle. Step onto the nearer end
    // of the road before settling into ranged attack distance.
    if (!waypoint && siegeObj.kind === 'turret' && !onTowerRoad(siegeObj, self)) {
      const along = laneProjection(siegeObj, lane, selfTeam).along;
      const sideSign = laneProjection(self, lane, selfTeam).along > along ? 1 : -1;
      waypoint = lanePoint(lane, selfTeam, along + sideSign * firingDist);
    }
    primarySiegeStruct = siegeObj;
    consider(
      {
        x: waypoint?.x ?? clamp(tx, 80, worldW - 80),
        y: waypoint?.y ?? clamp(ty, 80, worldH - 80),
        structObj: siegeObj,
        rejoining: Boolean(approach),
        inPosition: (unsafeStep || ds >= firingDist - HEAD_R) && ds <= standDist,
        dist: ds,
        kind: siegeObj.kind === 'base' ? 'siege_base' : 'siege_turret',
        label: siegeObj.kind === 'base' ? '强攻敌方灵玉' : (supported ? '随兵拆' : '进攻') + laneName(lane, selfTeam) + siegeObj.name,
      },
      siegeScore
    );
  }

  const campStandPoint = (camp, dc, isBoss) => {
    if (!isRanged) return { x: camp.x, y: camp.y, inPosition: false };
    const campR = camp.r || (isBoss ? 34 : 26);
    const leash = camp.leashDist || (isBoss ? 290 : 260);
    const hasLoS = aaWallPierce || !lineBlockedByWalls(hx, hy, camp.x, camp.y, obstacles);
    if (!hasLoS) return { x: camp.x, y: camp.y, inPosition: false };
    const maxStand = Math.min(aaCfg.range + campR - 14, leash - 20);
    const ideal = clamp(aaCfg.range * 0.72, campR + HEAD_R + 92, maxStand - 8);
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
  for (let i = 0; i < neutrals.length; i++) {
    const camp = neutrals[i];
    if (!camp) continue;
    const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
    if (snapshot.hasSight?.(selfTeam, camp) === false) {
      // Route to a known landmark. No tracking a displaced monster or
      // reacting to its health, attack or aggro across the mountains.
      const x = camp.homeX ?? camp.x, y = camp.homeY ?? camp.y;
      const dist = Math.hypot(x - hx, y - hy);
      if (isBoss && camp.alive && selfHpPct >= .45) {
        const support = threats.allies.filter(a => Math.hypot(a.x - x, a.y - y) < 520).length;
        consider({ x, y, dist, kind: 'neutral_boss', label: '探查' + camp.name },
          1040 + support * 130 + (selfHpPct > .65 ? 85 : -90) - dist * .26);
      } else if (camp.kind === self.openingCamp && snapshot.simTime < 18 && dist < 1100 &&
                 snapshot.hasSight(selfTeam, { x, y }) === false) {
        consider({ x, y, dist, kind: 'neutral_buff', label: '探查' + camp.name }, 1140 - dist * .34);
      }
      continue;
    }
    if (!camp.alive) continue;
    const dc = Math.hypot(camp.x - hx, camp.y - hy);
    if (isBoss) {
      if (selfHpPct < 0.45 && camp.aggroTargetId !== self.id) continue;
      if (camp.aoeWindup > 0 && dc < (camp.aoeRadius || 185) + 32) continue;
      const alliesNear = threats.allies.filter((a) => Math.hypot(a.x - camp.x, a.y - camp.y) < 520).length;
      const engaged = camp.aggroTargetId != null ? 240 : 0;
      const bossScore = 1040 + alliesNear * 130 + engaged + (selfHpPct > 0.65 ? 85 : -90) - dc * 0.26;
      if (!primaryNeutral || bossScore > 900) primaryNeutral = camp;
      const stand = campStandPoint(camp, dc, true);
      consider(
        {
          x: stand.x,
          y: stand.y,
          inPosition: stand.inPosition,
          campObj: camp,
          dist: dc,
          kind: 'neutral_boss',
          label: camp.kind === 'tyrant' ? '争夺烛龙' : '争夺穷奇',
        },
        bossScore
      );
    } else if (dc < (camp.kind === self.openingCamp ? 1100 : 650)) {
      if (snapshot.simTime < 18 && camp.kind !== self.openingCamp && camp.aggroTargetId !== self.id) continue;
      if (leaveCampToAlly(camp, self)) continue;
      const needsBlue = camp.kind === 'blue_buff' && (self.blueBuffTimer || 0) < 4 && (role === 'mage' || role === 'support' || totalCd >= 5);
      const needsRed = camp.kind === 'red_buff' && (self.redBuffTimer || 0) < 4 && (role === 'marksman' || role === 'assassin' || role === 'warrior');
      const alreadyHas = (camp.kind === 'blue_buff' && (self.blueBuffTimer || 0) > 6) || (camp.kind === 'red_buff' && (self.redBuffTimer || 0) > 6);
      const campBonus = (needsBlue || needsRed) ? 260 : alreadyHas ? -280 : 120;
      const score = 880 + campBonus + (camp.aggroTargetId === self.id ? 260 : 0) - dc * 0.34;
      if (!primaryNeutral && dc < 420) primaryNeutral = camp;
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

  const chaseBias = stance === 'aggressive' ? 160 : stance === 'defensive' ? -160 : 0;
  for (let i = 0; i < enemies.length; i++) {
    const en = enemies[i];
    if (en.dist > 820 || en.intangible) continue;
    const leadDist = (en.speed ?? 175) < 10 ? 0 : 105;
    let ix = clamp(en.x + Math.cos(en.angle) * leadDist, 80, worldW - 80);
    let iy = clamp(en.y + Math.sin(en.angle) * leadDist, 80, worldH - 80);
    const idealHeroDist = aaCfg.range * 0.78;
    const minHeroDist = aaCfg.range * 0.54;
    if (isRanged && (aaWallPierce || !lineBlockedByWalls(hx, hy, en.x, en.y, obstacles))) {
      const angFromOpp = en.dist > 1e-3 ? Math.atan2(hy - en.y, hx - en.x) : normalizeAngle((self.angle || 0) + Math.PI);
      ix = clamp(en.x + Math.cos(angFromOpp) * idealHeroDist, 80, worldW - 80);
      iy = clamp(en.y + Math.sin(angFromOpp) * idealHeroDist, 80, worldH - 80);
    }
    const dInter = Math.hypot(ix - hx, iy - hy);
    const lowHpBonus = en.hpPct < 0.45 ? 420 * (1 - en.hpPct) : (en.len <= 5 ? 210 : 0);
    const frozenBonus = en.frosted ? 190 : 0;
    const ghostHunt = (self.ghostTimer || 0) > 0 ? 480 : 0;
    const warBonus = role !== 'support' && ((self.frenzyTimer || 0) > 0 || (self.pulseTimer || 0) > 0 || (self.shieldTimer || 0) > 0) ? 220 : 0;
    let score = 580 + lowHpBonus + frozenBonus + ghostHunt + warBonus + chaseBias - dInter * 0.44;
    if (role === 'marksman') {
      score = en.dist < minHeroDist ? -999 : 600 + lowHpBonus + frozenBonus + chaseBias * 0.6 - Math.abs(en.dist - idealHeroDist) * 0.45;
    } else if (role === 'mage') {
      score = en.dist < minHeroDist ? -750 : 590 + lowHpBonus + frozenBonus + chaseBias * 0.65 - Math.abs(en.dist - idealHeroDist) * 0.42;
    } else if (role === 'support') {
      score = en.dist < minHeroDist ? -600 : 460 + lowHpBonus * 0.7 + frozenBonus * 0.7 + chaseBias * 0.5 - Math.abs(en.dist - idealHeroDist) * 0.55;
    } else if (isRanged) {
      score = en.dist < minHeroDist && en.hpPct > 0.30 ? -420 : score - Math.abs(en.dist - idealHeroDist) * 0.32;
    }
    consider(
      {
        x: ix,
        y: iy,
        dist: dInter,
        kind: 'intercept',
        label: ghostHunt > 0 ? '幽影穿敌' : lowHpBonus > 0 ? '收割残血' : '正面交战',
      },
      score
    );
  }

  const bushes = snapshot.bushes;
  if (bushes && selfHpPct < retreatHp + 0.08 && !((self.shieldTimer || 0) > 0 || (self.ghostTimer || 0) > 0)) {
    let bestBush = null;
    let bestBushDist = 420;
    for (let i = 0; i < bushes.length; i++) {
      const b = bushes[i];
      const db = Math.hypot(b.x - hx, b.y - hy);
      if (db < bestBushDist) {
        const enemyNearBush = nearestOpp && Math.hypot(nearestOpp.x - b.x, nearestOpp.y - b.y) < b.r + 140;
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

  let roleDesiredAngle = null;
  let roleLabel = '';
  let kiting = false;
  if (nearestOpp && best?.kind !== 'drop' && best?.kind !== 'defend_base' && best?.kind !== 'fountain') {
    const toOppAngle = Math.atan2(nearestOpp.y - hy, nearestOpp.x - hx);
    const oppDist = nearestOpp.dist;
    const strafeDir = ((String(self.id || '').charCodeAt(0) || 1) & 1) === 0 ? 1 : -1;
    const ultActive =
      (self.frenzyTimer || 0) > 0 || (self.barrageTimer || 0) > 0 || (self.sniperTimer || 0) > 0 ||
      (self.shieldTimer || 0) > 0 || (self.pulseTimer || 0) > 0 || (self.ghostTimer || 0) > 0 ||
      (self.decoyTimer || 0) > 0 || (self.frostTimer || 0) > 0 || (self.blazeTimer || 0) > 0 || (self.greedTimer || 0) > 0;
    const hasOppLoS = aaWallPierce || !lineBlockedByWalls(hx, hy, nearestOpp.x, nearestOpp.y, obstacles);
    const kiteDist = Math.max(HEAD_R * 2 + 65, aaCfg.range * 0.56);
    const allyInCrisis = role === 'support' && selfHpPct > 0.55 && threats.allies.length > 0 &&
      threats.allies[0].hpPct < 0.42 && Math.hypot(nearestOpp.x - threats.allies[0].x, nearestOpp.y - threats.allies[0].y) < 240;

    if (ghostPhasing && oppDist < 540) {
      roleDesiredAngle = phaseThroughAngle(self, nearestOpp);
      roleLabel = '幽影穿墙强袭';
    } else if (isRanged && !allyInCrisis && oppDist < kiteDist && (hasOppLoS || oppDist < 145)) {
      roleDesiredAngle = normalizeAngle(toOppAngle + Math.PI);
      roleLabel = role === 'marksman' ? '保持射程' : role === 'support' ? '后撤自保' : '拉开距离';
      kiting = true;
    } else if ((role === 'marksman' || role === 'mage') && oppDist <= aaCfg.range * 0.96 && hasOppLoS && (ultActive || best?.kind === 'intercept')) {
      roleDesiredAngle = normalizeAngle(toOppAngle + strafeDir * 1.15);
      roleLabel = role === 'marksman' ? '边走边射' : '游走施法';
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

  if (!best) {
    const target = getTeamBase(snapshot, enemyTeam) || ARENA_BASES[enemyTeam];
    best = { x: target.x, y: target.y, dist: Math.hypot(target.x - hx, target.y - hy),
      kind: 'lane_push', label: '兵线推进' };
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
        ? findNavNextWaypoint(hx, hy, best.x, best.y, siegeObstacles(snapshot, selfTeam))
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
    blockedByWall: routed.blockedByWall,
    wallDist: routed.wallDist,
    nearestOpp,
    nearestOppDist,
    primarySiegeStruct,
    canShootStructure,
    primaryNeutral,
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
