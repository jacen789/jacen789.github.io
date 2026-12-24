import {
  ARENA_BASES,
  BEAST_SPACING,
  ARENA_FOUNTAINS,
  ARENA_OBSTACLES,
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_KITS,
  HERO_ROSTER,
  ROLE_BASIC_ATTACK,
  laneName,
  SEG_R,
  SKILL_TYPES,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import {
  clamp,
  lineBlockedByWalls,
  normalizeAngle,
  pointToSegmentDistSq,
  solveBallisticIntercept,
} from '../core/math.js';
import { isOnWater } from '../core/valley.js';
import { getMechTier } from '../core/roster.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { getTeamBase, getTeamTurret } from './objectives.js';
import { breachedLane, hasSiegeWave, leaveCampToAlly } from '../core/battle-guide.js';
import { laneWaypoint } from '../core/lanes.js';

export function evalPointPenalty(px, py, stepIdx, worldW, worldH, ignoreHazards, threats, penOut) {
  let score = 0;
  let dangerHits = 0;
  const wallMargin = 44 + stepIdx * 8;
  if (px < wallMargin || px > worldW - wallMargin || py < wallMargin || py > worldH - wallMargin) {
    penOut.score = stepIdx === 0 ? -95000 : -45000;
    penOut.danger = 2;
    return;
  }

  const distEdge = Math.min(px, worldW - px, py, worldH - py);
  if (distEdge < 120) {
    score -= (120 - distEdge) * (stepIdx === 0 ? 16 : 8);
  }

  const falloff = stepIdx === 0 ? 1.0 : stepIdx === 1 ? 0.58 : 0.34;
  if (!ignoreHazards && Array.isArray(ARENA_OBSTACLES)) {
    for (let i = 0; i < ARENA_OBSTACLES.length; i++) {
      const obs = ARENA_OBSTACLES[i];
      if (!obs) continue;
      const d2 = pointToSegmentDistSq(
        px,
        py,
        obs.x1 ?? obs.x,
        obs.y1 ?? obs.y,
        obs.x2 ?? obs.x,
        obs.y2 ?? obs.y
      );
      const obsHard = (obs.r || 28) + HEAD_R + 10;
      if (d2 < obsHard * obsHard) {
        score -= 7600 * falloff;
        dangerHits++;
      } else if (d2 < (obsHard + 28) * (obsHard + 28)) {
        score -= 220 * falloff;
      }
    }
  }

  if (!ignoreHazards && threats.structureHazards) {
    for (let i = 0; i < threats.structureHazards.length; i++) {
      const sh = threats.structureHazards[i];
      const dx = px - sh.x;
      const dy = py - sh.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < sh.bodyR * sh.bodyR) {
        score -= 5800 * falloff;
        dangerHits++;
      } else if (sh.laserR > 0 && d2 < sh.laserR * sh.laserR) {
        score -= 2200 * falloff;
        dangerHits++;
      }
    }
  }

  if (threats.fountainHazards) {
    for (let i = 0; i < threats.fountainHazards.length; i++) {
      const fh = threats.fountainHazards[i];
      const dx = px - fh.x;
      const dy = py - fh.y;
      if (dx * dx + dy * dy < fh.r * fh.r) {
        score -= 18000 * falloff;
        dangerHits++;
      }
    }
  }

  // Even invulnerable arrivals need an exit from the fountain. Prefer a
  // free first stride without treating an ally as a damaging hazard.
  if (stepIdx < 2 && threats.blockers) {
    for (const other of threats.blockers) {
      const dx = px - other.x, dy = py - other.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < BEAST_SPACING * BEAST_SPACING) score -= stepIdx ? 105 : 1250;
    }
  }

  const safeClear = HEAD_R + SEG_R + 22;
  const safeClear2 = safeClear * safeClear;
  const softClear = safeClear + 52;
  const softClear2 = softClear * softClear;

  if (!ignoreHazards) {
    const aoes = threats.bossAoes || [];
    for (let i = 0; i < aoes.length; i++) {
      const b = aoes[i];
      const dx = px - b.x;
      const dy = py - b.y;
      if (dx * dx + dy * dy < b.r * b.r) {
        score -= 8400 * falloff;
        dangerHits++;
      }
    }

    const heads = threats.headPreds;
    for (let i = 0; i < heads.length; i++) {
      const h = heads[i];
      const hx = stepIdx === 0 ? h.px1 : h.px2;
      const hy = stepIdx === 0 ? h.py1 : h.py2;
      const dx = px - hx;
      const dy = py - hy;
      const d2 = dx * dx + dy * dy;
      if (d2 < safeClear2) {
        score -= (h.dangerous ? 6800 : 4200) * falloff;
        dangerHits++;
      } else if (d2 < softClear2) {
        score -= (softClear - Math.sqrt(d2)) * (h.dangerous ? 36 : 22) * falloff;
      }
      const cdx = px - h.x;
      const cdy = py - h.y;
      const cd2 = cdx * cdx + cdy * cdy;
      if (cd2 < safeClear2) {
        score -= 6200 * falloff;
        dangerHits++;
      }
    }

    const segs = threats.bodySegs;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const dx = px - s.x;
      if (dx > softClear || dx < -softClear) continue;
      const dy = py - s.y;
      if (dy > softClear || dy < -softClear) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 < safeClear2) {
        score -= 7600 * falloff;
        dangerHits++;
      } else if (d2 < softClear2) {
        score -= (softClear - Math.sqrt(d2)) * 22 * falloff;
      }
    }

    const decs = threats.decoySegs;
    for (let i = 0; i < decs.length; i++) {
      const ds = decs[i];
      const dx = px - ds.x;
      if (dx > softClear || dx < -softClear) continue;
      const dy = py - ds.y;
      if (dy > softClear || dy < -softClear) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 < safeClear2) {
        score -= 7800 * falloff;
        dangerHits++;
      } else if (d2 < softClear2) {
        score -= (softClear - Math.sqrt(d2)) * 24 * falloff;
      }
    }

    const mines = threats.mineZones;
    for (let i = 0; i < mines.length; i++) {
      const z = mines[i];
      const mr = z.r + HEAD_R + 18;
      const dx = px - z.x;
      const dy = py - z.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < mr * mr) {
        score -= (z.urgent ? 8200 : 5400) * falloff;
        dangerHits++;
      } else if (d2 < (mr + 46) * (mr + 46)) {
        score -= 220 * falloff;
      }
    }

    const arrows = threats.arrows;
    for (let i = 0; i < arrows.length; i++) {
      const ar = arrows[i];
      const ax = stepIdx === 0 ? ar.nx1 : ar.nx2;
      const ay = stepIdx === 0 ? ar.ny1 : ar.ny2;
      const d2 = pointToSegmentDistSq(px, py, ar.x, ar.y, ax, ay);
      if (d2 < ar.r * ar.r) {
        score -= 2200 * falloff;
        dangerHits++;
      }
    }

    const rays = threats.sniperRays;
    for (let i = 0; i < rays.length; i++) {
      const bm = rays[i];
      const d2 = pointToSegmentDistSq(px, py, bm.x1, bm.y1, bm.x2, bm.y2);
      if (d2 < bm.w * bm.w) {
        score -= (bm.locked ? 8200 : bm.active ? 7200 : 3200) * falloff;
        dangerHits++;
      }
    }

    const frosts = threats.frostZones;
    for (let i = 0; i < frosts.length; i++) {
      const fz = frosts[i];
      const dx = px - fz.x;
      const dy = py - fz.y;
      if (dx * dx + dy * dy < fz.r * fz.r) {
        score -= 160 * falloff;
      }
    }
  }

  penOut.score = score;
  penOut.danger = dangerHits;
}

export function pickBestAngle(
  hx,
  hy,
  curAngle,
  desiredAngle,
  worldW,
  worldH,
  ignoreHazards,
  threats,
  anglesScratch,
  penScratch,
  candidateCount = 18,
  dangerWeight = 1.0
) {
  let bestAngle = curAngle;
  let bestScore = -Infinity;
  let bestDanger = 0;
  let straightDanger = 0;

  anglesScratch.length = candidateCount + 2;
  anglesScratch[0] = desiredAngle;
  anglesScratch[1] = curAngle;
  const stepRad = (Math.PI * 2) / candidateCount;
  for (let k = 0; k < candidateCount; k++) {
    anglesScratch[k + 2] = normalizeAngle(desiredAngle + stepRad * k);
  }

  for (let i = 0; i < anglesScratch.length; i++) {
    const ang = normalizeAngle(anglesScratch[i]);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const alignDiff = Math.abs(normalizeAngle(ang - desiredAngle));
    const turnDiff = Math.abs(normalizeAngle(ang - curAngle));

    let score = (Math.PI - alignDiff) * 58 - turnDiff * 24;
    let angleDanger = 0;

    evalPointPenalty(hx + ca * 52, hy + sa * 52, 0, worldW, worldH, ignoreHazards, threats, penScratch);
    score += penScratch.score * dangerWeight;
    angleDanger += penScratch.danger;

    evalPointPenalty(hx + ca * 118, hy + sa * 118, 1, worldW, worldH, ignoreHazards, threats, penScratch);
    score += penScratch.score * dangerWeight;
    angleDanger += penScratch.danger;

    const endX = hx + ca * 195;
    const endY = hy + sa * 195;
    evalPointPenalty(endX, endY, 2, worldW, worldH, ignoreHazards, threats, penScratch);
    score += penScratch.score * dangerWeight;
    angleDanger += penScratch.danger;

    const endCenterClear = Math.min(endX, worldW - endX, endY, worldH - endY);
    if (endCenterClear < 140) score -= (140 - endCenterClear) * 4;

    if (i === 1) straightDanger = angleDanger;
    if (score > bestScore) {
      bestScore = score;
      bestAngle = ang;
      bestDanger = angleDanger;
    }
  }

  return {
    angle: bestAngle,
    score: bestScore,
    danger: bestDanger,
    straightDanger,
  };
}

export function selectStrategicTarget(snapshot, self, threats, botState, findWallDetour, allowNavCache = false) {
  const hx = self.x;
  const hy = self.y;
  const curAngle = self.angle || 0;
  const worldW = snapshot.worldW || WORLD_W;
  const worldH = snapshot.worldH || WORLD_H;
  const selfTeam = self.team === 1 ? TEAM_RED : TEAM_BLUE;
  const enemyTeam = 1 - selfTeam;
  const ownSkill = self.ownSkill || 'frost';
  const meta = SKILL_TYPES[ownSkill] || {};
  const role = self.role || meta.role || 'warrior';
  const aaCfg = ROLE_BASIC_ATTACK[role] || ROLE_BASIC_ATTACK.mage;
  const stance = self.kind !== 'bot' ? (snapshot.aiStance || 'balanced') : 'balanced';
  const selfHpPct = Number.isFinite(self.hp) ? clamp(self.hp / Math.max(1, self.maxHp || 100), 0, 1) : 1;

  let best = null;
  let bestScore = -Infinity;
  let primarySiegeStruct = null;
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

  if (myBase && !myBase.destroyed) {
    let baseAttacker = null;
    let bestThreatScore = 760;
    for (let i = 0; i < enemies.length; i++) {
      const en = enemies[i];
      const dToBase = Math.hypot(en.x - myBase.x, en.y - myBase.y);
      if (dToBase < bestThreatScore) {
        bestThreatScore = dToBase;
        baseAttacker = en;
      }
    }
    const baseAttacked = myBase.combatDelay > 0 || myBase.underAttackCd > 0;
    if (baseAttacker && (bestThreatScore < 650 || (baseAttacked && bestThreatScore < 950))) {
      const dToAttacker = Math.hypot(baseAttacker.x - hx, baseAttacker.y - hy);
      const urgency = baseAttacked ? 2250 : 1850;
      consider(
        {
          x: baseAttacker.x,
          y: baseAttacker.y,
          dist: dToAttacker,
          kind: 'defend_base',
          label: '守护我方灵玉',
        },
        urgency - dToAttacker * 0.25 + (650 - Math.min(650, bestThreatScore)) * 0.65
      );
    } else if (baseAttacked && !baseAttacker) {
      const dBase = Math.hypot(myBase.x - hx, myBase.y - hy);
      consider(
        { x: myBase.x, y: myBase.y, dist: dBase, kind: 'defend_base', label: '紧急回防守玉' },
        1820 - dBase * 0.22
      );
    }
  }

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
  if (defend?.underAttackCd > 0 && selfHpPct > .28) {
    const gap = Math.hypot(hx - defend.x, hy - defend.y);
    consider({ x: defend.x, y: defend.y, dist: gap, kind: 'defend_tower', label: '回防' + laneName(lane, selfTeam) },
      1540 - gap * .32);
  }
  const enemyTurret = (escort || !breached) && getTeamTurret(snapshot, enemyTeam, lane);
  const siegeObj = (enemyTurret && !enemyTurret.destroyed) ? enemyTurret : enemyBase;
  if (siegeObj && !siegeObj.destroyed) {
    const ds = Math.hypot(siegeObj.x - hx, siegeObj.y - hy);
    const standDist = clamp((aaCfg.range || 240) * 0.78 + (siegeObj.r || 36), 80, (siegeObj.attackRange || 270) + 120);
    const overlordBoost = escort ? 290 : 0;
    if (escort) {
      const gap = Math.hypot(hx - escort.x, hy - escort.y);
      if (gap > 235) consider({
        x: escort.x, y: escort.y, dist: gap, kind: 'escort', label: '护送' + laneName(lane, selfTeam) + '兵线',
      }, 1750 - gap * .17);
    }
    const allyCount = threats.allies.filter((a) => Math.hypot(a.x - siegeObj.x, a.y - siegeObj.y) < 520).length;
    const enemyGuard = enemies.filter((e) => !e.intangible && Math.hypot(e.x - siegeObj.x, e.y - siegeObj.y) < 420).length;
    const pushBonus = (selfHpPct > 0.50 ? 1150 : 620) + overlordBoost + allyCount * 110 - enemyGuard * 95 + (stance === 'aggressive' ? 90 : stance === 'defensive' ? -110 : 0);
    const angFromStruct = Math.atan2(hy - siegeObj.y, hx - siegeObj.x);
    const tx = ds < standDist + 35 ? siegeObj.x + Math.cos(angFromStruct) * standDist * 0.92 : siegeObj.x;
    const ty = ds < standDist + 35 ? siegeObj.y + Math.sin(angFromStruct) * standDist * 0.92 : siegeObj.y;
    const supported = hasSiegeWave(siegeObj, snapshot.minions);
    const siegeScore = pushBonus - Math.min(ds, 1050) * .22 + (supported ? 260 : 0);
    const waypoint = siegeObj.lane && ds > 520 ? laneWaypoint(self, siegeObj) : null;
    primarySiegeStruct = siegeObj;
    consider(
      {
        x: waypoint?.x ?? clamp(tx, 80, worldW - 80),
        y: waypoint?.y ?? clamp(ty, 80, worldH - 80),
        structObj: siegeObj,
        dist: ds,
        kind: siegeObj.kind === 'base' ? 'siege_base' : 'siege_turret',
        label: siegeObj.kind === 'base' ? '强攻敌方灵玉' : (supported ? '随兵拆' : '进攻') + laneName(lane, selfTeam) + siegeObj.name,
      },
      siegeScore
    );
  }

  const neutrals = snapshot.neutrals || [];
  for (let i = 0; i < neutrals.length; i++) {
    const camp = neutrals[i];
    if (!camp || !camp.alive) continue;
    const dc = Math.hypot(camp.x - hx, camp.y - hy);
    const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
    if (isBoss) {
      if (selfHpPct < 0.45 && camp.aggroTargetId !== self.id) continue;
      if (camp.aoeWindup > 0 && dc < (camp.aoeRadius || 185) + 32) continue;
      const alliesNear = threats.allies.filter((a) => Math.hypot(a.x - camp.x, a.y - camp.y) < 520).length;
      const engaged = camp.aggroTargetId != null ? 240 : 0;
      const bossScore = 1040 + alliesNear * 130 + engaged + (selfHpPct > 0.65 ? 85 : -90) - dc * 0.26;
      if (!primaryNeutral || bossScore > 900) primaryNeutral = camp;
      consider(
        {
          x: camp.x,
          y: camp.y,
          campObj: camp,
          dist: dc,
          kind: 'neutral_boss',
          label: camp.kind === 'tyrant' ? '争夺烛龙' : '争夺穷奇',
        },
        bossScore
      );
    } else if (dc < (camp.kind === self.openingCamp ? 1100 : 650)) {
      if (snapshot.simTime < 18 && camp.kind !== self.openingCamp) continue;
      if (leaveCampToAlly(camp, self)) continue;
      const needsBlue = camp.kind === 'blue_buff' && (self.blueBuffTimer || 0) < 4 && (role === 'mage' || role === 'support' || totalCd >= 5);
      const needsRed = camp.kind === 'red_buff' && (self.redBuffTimer || 0) < 4 && (role === 'marksman' || role === 'assassin' || role === 'warrior');
      const alreadyHas = (camp.kind === 'blue_buff' && (self.blueBuffTimer || 0) > 6) || (camp.kind === 'red_buff' && (self.redBuffTimer || 0) > 6);
      const campBonus = (needsBlue || needsRed) ? 260 : alreadyHas ? -280 : 120;
      const score = 880 + campBonus + (camp.aggroTargetId === self.id ? 260 : 0) - dc * 0.34;
      if (!primaryNeutral && dc < 420) primaryNeutral = camp;
      consider(
        {
          x: camp.x,
          y: camp.y,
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
    const ix = clamp(en.x + Math.cos(en.angle) * leadDist, 80, worldW - 80);
    const iy = clamp(en.y + Math.sin(en.angle) * leadDist, 80, worldH - 80);
    const dInter = Math.hypot(ix - hx, iy - hy);
    const lowHpBonus = en.hpPct < 0.45 ? 420 * (1 - en.hpPct) : (en.len <= 5 ? 210 : 0);
    const frozenBonus = en.frosted ? 190 : 0;
    const ghostHunt = (self.ghostTimer || 0) > 0 ? 480 : 0;
    const warBonus = role !== 'support' && ((self.frenzyTimer || 0) > 0 || (self.pulseTimer || 0) > 0 || (self.shieldTimer || 0) > 0) ? 220 : 0;
    let score = 580 + lowHpBonus + frozenBonus + ghostHunt + warBonus + chaseBias - dInter * 0.44;
    if (role === 'marksman') {
      score = en.dist < 230 ? -999 : 600 + lowHpBonus + frozenBonus + chaseBias * 0.6 - Math.abs(en.dist - 360) * 0.45;
    } else if (role === 'support') {
      score = en.dist < 165 ? -600 : 460 + lowHpBonus * 0.7 + frozenBonus * 0.7 + chaseBias * 0.5 - Math.abs(en.dist - 245) * 0.55;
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
  if (nearestOpp && best?.kind !== 'drop' && best?.kind !== 'defend_base' && best?.kind !== 'fountain') {
    const toOppAngle = Math.atan2(nearestOpp.y - hy, nearestOpp.x - hx);
    const oppDist = nearestOpp.dist;
    const strafeDir = ((String(self.id || '').charCodeAt(0) || 1) & 1) === 0 ? 1 : -1;
    const ultActive =
      (self.frenzyTimer || 0) > 0 || (self.barrageTimer || 0) > 0 || (self.sniperTimer || 0) > 0 ||
      (self.shieldTimer || 0) > 0 || (self.pulseTimer || 0) > 0 || (self.ghostTimer || 0) > 0 ||
      (self.decoyTimer || 0) > 0 || (self.frostTimer || 0) > 0 || (self.blazeTimer || 0) > 0 || (self.greedTimer || 0) > 0;

    if ((role === 'marksman' || role === 'mage') && oppDist < aaCfg.range * 1.05 && (ultActive || best?.kind === 'intercept')) {
      if (oppDist < aaCfg.range * 0.58) {
        roleDesiredAngle = normalizeAngle(toOppAngle + Math.PI);
        roleLabel = role === 'marksman' ? '保持射程' : '拉开距离';
      } else if (oppDist <= aaCfg.range * 0.96 && !lineBlockedByWalls(hx, hy, nearestOpp.x, nearestOpp.y, ARENA_OBSTACLES)) {
        roleDesiredAngle = normalizeAngle(toOppAngle + strafeDir * 1.15);
        roleLabel = role === 'marksman' ? '边走边射' : '游走施法';
      }
    } else if (role === 'assassin' && (self.ghostTimer || 0) > 0 && oppDist < 540) {
      roleDesiredAngle = toOppAngle;
      roleLabel = '幽影穿墙强袭';
    } else if ((role === 'support' || role === 'warrior') && threats.allies.length > 0 && (!best || bestScore < 720)) {
      const ally = threats.allies[0];
      const enemyDivingAlly = ally.hpPct < 0.55 && Math.hypot(nearestOpp.x - ally.x, nearestOpp.y - ally.y) < 300;
      if (enemyDivingAlly) {
        roleDesiredAngle = toOppAngle;
        roleLabel = '掩护队友';
      } else if (role === 'support' && oppDist < 165 && !((self.shieldTimer || 0) > 0)) {
        roleDesiredAngle = normalizeAngle(toOppAngle + Math.PI * 0.85);
        roleLabel = '后撤自保';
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
      Math.hypot(hx - botState.cachedNavX, hy - botState.cachedNavY) < 44 &&
      Math.hypot(best.x - botState.cachedNavTx, best.y - botState.cachedNavTy) < 56
    );
    if (canReuseNav) {
      routed = botState.cachedNav;
    } else {
      routed = findWallDetour(hx, hy, best.x, best.y, worldW, worldH, ghostActive);
      if (botState) {
        botState.cachedNav = routed;
        botState.cachedNavX = hx;
        botState.cachedNavY = hy;
        botState.cachedNavTx = best.x;
        botState.cachedNavTy = best.y;
        botState.cachedNavGhost = ghostActive;
      }
    }
  }

  return {
    target: best,
    desiredAngle: routed.angle,
    blockedByWall: routed.blockedByWall,
    wallDist: routed.wallDist,
    nearestOpp,
    nearestOppDist,
    primarySiegeStruct,
    primaryNeutral,
    reason: roleLabel || best.label,
  };
}

export function computePredictiveAim(self, target, projSpeed = 0, wallPierce = false) {
  if (!target) return null;
  if (!wallPierce && lineBlockedByWalls(self.x, self.y, target.x, target.y, ARENA_OBSTACLES)) {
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

export function evaluateSkills(world, self, steerInfo, threats, strat, curAngle, stance = 'balanced') {
  const cds = self.skillCooldowns || [0, 0, 0];
  const cd0 = cds[0] ?? 99;
  const cd1 = cds[1] ?? 99;
  const cd2 = cds[2] ?? 99;
  const heroIdx = self.heroIdx ?? DEFAULT_HERO_IDX;
  const kit = HERO_KITS[HERO_ROSTER[heroIdx]?.skill || self.ownSkill || 'frost'] || HERO_KITS.frost;
  const sk0 = kit[0] || {};
  const sk1 = kit[1] || {};

  const nearestOpp = strat.nearestOpp;
  const nearestOppDist = strat.nearestOppDist;
  const isUrgentDanger = !isMechIntangible(self) && (steerInfo.danger > 0 || (steerInfo.straightDanger > 0 && nearestOppDist < 260));
  const isFrostedOrStunned = (self.voltStunTimer || 0) > 0;
  const threatProjNear = threats.arrows.length + threats.mineZones.length;
  const oppAngle = nearestOpp ? Math.atan2(nearestOpp.y - self.y, nearestOpp.x - self.x) : curAngle;
  const oppAimDiff = Math.abs(normalizeAngle(oppAngle - curAngle));
  const oppBlocked = nearestOpp ? lineBlockedByWalls(self.x, self.y, nearestOpp.x, nearestOpp.y, ARENA_OBSTACLES) : false;
  const allyNear = threats.allies.some((a) => a.dist <= 340);
  const injuredAllyNear = threats.allies.some((a) => a.dist <= 360 && a.hpPct < 0.85);
  const selfHpPct = Number.isFinite(self.hp) ? clamp(self.hp / Math.max(1, self.maxHp || 100), 0, 1) : 1;
  const selfTeam = self.team === 1 ? TEAM_RED : TEAM_BLUE;
  const stanceRange = stance === 'aggressive' ? 70 : stance === 'defensive' ? -60 : 0;

  const targetIsObj = strat.target?.kind === 'siege_turret' || strat.target?.kind === 'siege_base' || strat.target?.kind === 'neutral_boss' || strat.target?.kind === 'neutral_buff';
  const objDist = targetIsObj ? (strat.target.dist ?? Infinity) : Infinity;
  const objBlocked = targetIsObj && strat.target
    ? lineBlockedByWalls(self.x, self.y, strat.target.x, strat.target.y, ARENA_OBSTACLES)
    : false;

  const safeDashLanding = (dist) => {
    const landX = clamp(self.x + Math.cos(steerInfo.angle) * dist, 50, WORLD_W - 50);
    const landY = clamp(self.y + Math.sin(steerInfo.angle) * dist, 50, WORLD_H - 50);
    const enemyF = ARENA_FOUNTAINS?.[1 - selfTeam];
    if (enemyF && Math.hypot(landX - enemyF.x, landY - enemyF.y) <= (enemyF.r || 140) + 40) {
      return false;
    }
    return true;
  };

  const evalSlot = (sk) => {
    if (!sk || !sk.kind) return false;
    if (sk.wallPass && strat.blockedByWall && strat.wallDist < (sk.dashDist || 200) && safeDashLanding(sk.dashDist || 200) && (strat.target?.kind === 'defend_base' || selfHpPct < 0.35 || (nearestOpp && nearestOpp.hpPct < 0.45))) {
      return true;
    }
    switch (sk.kind) {
      case 'current':
      case 'volley': {
        if (sk.teamRadius && allyNear && (nearestOppDist < 520 + stanceRange || threatProjNear >= 1)) return true;
        const canHitObj = targetIsObj && objDist <= (sk.range || 520) * 0.9 && (!objBlocked || sk.wallPierce);
        if (canHitObj && (!nearestOpp || nearestOppDist > 520)) return true;
        if (!nearestOpp || nearestOpp.intangible) return false;
        if (!sk.wallPierce && oppBlocked) return false;
        const maxR = (sk.range || 520) * (stance === 'aggressive' ? 0.96 : 0.92);
        const coneTol = Math.max(0.24, (sk.spread || 0.2) * 0.95 + 0.22);
        return nearestOppDist <= maxR && oppAimDiff <= coneTol;
      }
      case 'dash_nova':
        return (
          isUrgentDanger ||
          (sk.clearStun && isFrostedOrStunned) ||
          (sk.teamRadius && allyNear && nearestOppDist < 480 + stanceRange) ||
          (nearestOpp && nearestOppDist <= (sk.radius || 180) + 45 + Math.max(0, stanceRange * 0.5)) ||
          (targetIsObj && objDist <= (sk.radius || 180) + 20) ||
          threatProjNear >= 2
        );
      case 'emp_screen':
        return threatProjNear > 0 || injuredAllyNear || (isUrgentDanger && selfHpPct < .7);
      case 'chorus':
        return injuredAllyNear || selfHpPct < .72;
      case 'hunting_cry':
        return isUrgentDanger || (nearestOpp && !nearestOpp.intangible && nearestOppDist < sk.range);

      case 'ice_nova':
      case 'pulse_slam':
        if (sk.kind === 'pulse_slam' && self.landing) return !self.landing.charged;
        return (
          (nearestOpp && nearestOppDist <= (sk.radius || 230) + 30) ||
          (targetIsObj && objDist <= (sk.radius || 230) + 20) ||
          threatProjNear >= 1 ||
          (sk.teamRadius && allyNear && nearestOppDist < 440 + stanceRange) ||
          (sk.clearStun && isFrostedOrStunned)
        );
      case 'team_haste':
        if (sk.id === 'pulse_e') {
          return nearestOppDist < 350 || (targetIsObj && objDist < 260) ||
            isFrostedOrStunned || (isUrgentDanger && selfHpPct < .55);
        }
        return (
          isUrgentDanger ||
          selfHpPct < (stance === 'defensive' ? 0.80 : 0.72) ||
          injuredAllyNear ||
          (sk.clearStun && isFrostedOrStunned) ||
          (allyNear && nearestOppDist < 540 + stanceRange) ||
          nearestOppDist < 420 + stanceRange ||
          (targetIsObj && objDist < 260)
        );
      case 'team_shield':
        return isUrgentDanger || selfHpPct < (stance === 'defensive' ? 0.75 : 0.65) || injuredAllyNear || (allyNear && nearestOppDist < 460) || nearestOppDist < 260;
      case 'stealth_dash':
        return (
          isUrgentDanger ||
          (sk.teamRadius && allyNear && nearestOppDist < 460) ||
          (nearestOpp && nearestOppDist < 310 + stanceRange && !nearestOpp.intangible)
        );
      case 'mine_cluster':
        return isUrgentDanger || (sk.teamRadius && allyNear && nearestOppDist < 500) || (nearestOpp && nearestOppDist < 420 + stanceRange) || (targetIsObj && objDist < 200);
      case 'shadow_step':
        return isUrgentDanger || (nearestOpp && nearestOppDist < 440 + stanceRange);
      case 'shadow_blast': {
        // The echo is its own centre. Let it separate from the fox, then
        // detonate when a visible opponent strays into either circle.
        if (self.dashTimer > 0) return false;
        const r = Math.round(sk.radius * getMechTier(self).scale);
        const reaches = origin => threats.enemies.some(e => !e.intangible &&
          Math.hypot(e.x - origin.x, e.y - origin.y) <= r);
        return reaches(self) || world.decoys?.some(d => d.owner === self.id && reaches(d)) ||
          (injuredAllyNear && isUrgentDanger) || selfHpPct < .36;
      }
      case 'gold_vault':
        return isUrgentDanger || selfHpPct < 0.78 || injuredAllyNear || (allyNear && nearestOppDist < 540) || nearestOppDist < 420;
      default:
        return nearestOppDist < 480;
    }
  };

  let wantsS2 = cd1 <= 0 && Boolean(evalSlot(sk1));
  // A combination has an order. Place fire before sending a spark,
  // take off before beating the drum and let a current reach dry ground.
  const setup = wantsS2 && (sk0.kind === 'pulse_slam' || sk1.kind === 'mine_cluster');
  const wantsS1 = cd0 <= 0 && !setup && Boolean(evalSlot(sk0));
  if (wantsS1 && sk0.kind === 'shadow_step') wantsS2 = false;
  if (wantsS2 && sk0.kind === 'current' && nearestOpp && !isOnWater(world, nearestOpp) &&
      !isFrostedOrStunned && selfHpPct > .5 && (wantsS1 ||
        world.streams?.some(s => s.owner === self.id && s.remaining > 0))) wantsS2 = false;
  let wantsUlt = false;

  if (cd2 <= 0) {
    const ownSkill = self.ownSkill || 'frost';
    const rangeMod = stance === 'aggressive' ? 95 : stance === 'defensive' ? -80 : 0;
    if (ownSkill === 'shield' || ownSkill === 'ghost' || ownSkill === 'decoy') {
      wantsUlt = isUrgentDanger || selfHpPct < (stance === 'defensive' ? 0.68 : 0.5) || nearestOppDist < 360 + rangeMod || (threats.enemies.length >= 2 && nearestOppDist < 480 + rangeMod);
    } else if (ownSkill === 'frost' || ownSkill === 'pulse' || ownSkill === 'blaze') {
      wantsUlt = nearestOppDist < 380 + rangeMod || isUrgentDanger || (targetIsObj && objDist < 220 && strat.target?.kind === 'siege_base');
    } else if (ownSkill === 'sniper' || ownSkill === 'barrage') {
      const oppOk = nearestOppDist < 580 + rangeMod && oppAimDiff < (stance === 'aggressive' ? 1.1 : 0.98) && (ownSkill === 'sniper' || !oppBlocked);
      wantsUlt = oppOk || (strat.target?.kind === 'siege_base' && objDist < 420);
    } else if (ownSkill === 'frenzy') {
      wantsUlt = isUrgentDanger || injuredAllyNear || nearestOppDist < 460 + rangeMod || (allyNear && nearestOppDist < 560) || selfHpPct < 0.68;
    } else {
      wantsUlt = isUrgentDanger || injuredAllyNear || selfHpPct < 0.7 || (allyNear && nearestOppDist < 520) || nearestOppDist < 440 + rangeMod;
    }
  }

  return { wantsS1, wantsS2, wantsUlt, sk0, sk1 };
}
