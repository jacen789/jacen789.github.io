import { forecastSpread } from '../core/world-reactions.js';
import { passSide } from '../core/mountain-passes.js';
import { hiddenFrom } from '../core/team-sight.js';
import { windReach } from '../core/river-weather.js';
import { canFlyOverWall, fireSteps, planCast, shotEnd, volleyPath } from '../core/skill-targeting.js';
import { canTargetStructure, hasSiegeWave, needsTowerShield, provokesTower, towerCover } from '../core/siege.js';
import { planArt } from '../core/art-targets.js';
import { chooseOpening } from './duel-tactics.js';
import { chooseBeastArt } from './beast-tactics.js';
import {
  ARENA_FOUNTAINS,
  ARENA_OBSTACLES,
  BEAST_SPACING,
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_KITS,
  HERO_ROSTER,
  SKILL_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, lineBlockedByWalls, normalizeAngle } from '../core/math.js';
import { chosenReach, dashEnd, dashRange, hasLandingImpact, isOnWater, predictKnockback } from '../core/valley.js';
import { isRaining, RAIN_POOL } from '../core/river-weather.js';
import { inTowerRing } from '../core/lanes.js';
import { getMechTier } from '../core/roster.js';
import { isMechIntangible } from '../core/skill-targeting.js';

// Only spend an opening area or line attack on a group. Reserve leaps,
// heals, escapes and ultimates for the next contest. Spots take a real
// distance so the skill lands among the soldiers, not at maximum range.
export function waveCast(world, self, strat, skills) {
  const first = strat.target?.soldier;
  const q = skills.sk0;
  if (!first || strat.nearestOppDist < 570 || skills.wantsS1 || skills.wantsS2 || skills.wantsUlt ||
      self.skillCooldowns?.[0] > 0 || self.dashTimer > 0 || self.castAnimTimer > 0 ||
      self.abilityWindup > 0 || self.landing || !(q.dmg > 0)) return;
  const radial = q.kind === 'pulse_slam';
  if (!radial && q.kind !== 'volley' && q.kind !== 'current' &&
      !['spot', 'fork', 'fan', 'line'].includes(q.aim)) return;
  const reach = (radial ? q.radius : q.range) - 8;
  if (!(Math.hypot(first.x - self.x, first.y - self.y) <= reach)) return;
  for (const other of world.minions || []) {
    if (other === first || other.team === self.team || !other.alive || other.lane !== first.lane ||
        Math.hypot(other.x - first.x, other.y - first.y) > 155 ||
        Math.hypot(other.x - self.x, other.y - self.y) > reach ||
        first.hp + other.hp < q.dmg * 1.5 || world.hasSight?.(self.team, other) === false ||
        lineBlockedByWalls(self.x, self.y, other.x, other.y, world.obstacles || [])) continue;
    const center = q.aim === 'spot' || q.aim === 'fan' || q.aim === 'fork' || q.count > 1;
    const dx = (center ? (first.x + other.x) / 2 : first.x) - self.x;
    const dy = (center ? (first.y + other.y) / 2 : first.y) - self.y;
    return { angle: Math.atan2(dy, dx), distance: q.aim === 'spot' ? Math.hypot(dx, dy) : null };
  }
}

// Check the actual landing after aim and distance have been chosen.
// A leap that gets a trapped ally out of range stays available.
export function riskyLanding(world, unit, slot, skill, aim, distance) {
  if (!skill?.dashDist) return false;
  let end;
  for (const gun of world.structures || []) {
    if (gun.destroyed || gun.team === unit.team || gun.kind !== 'turret') continue;
    const start = Math.hypot(gun.x - unit.x, gun.y - unit.y);
    if (start > gun.attackRange + dashRange(world, unit, skill) + 36) continue;
    if (gun.lockedTargetId !== unit.id && !provokesTower(world, gun, unit) && towerCover(world, gun)) continue;
    if (!end) {
      if (skill.aim) end = planArt(world, unit, slot, aim, true, distance).end;
      else {
        const cast = planCast(world, unit, skill, aim, distance);
        end = dashEnd(world, unit, cast.angle, cast.reach, skill, true);
      }
    }
    if (end && inTowerRing(gun, end)) return true;
  }
  return false;
}

function guardingTower(world, self, point) {
  return world.structures?.find(s => s.team !== self.team && !s.destroyed && inTowerRing(s, point));
}

// Night can carry a leap right past the intended clearing. Look from
// both sides of the pursuer, using the same landing geometry as a drag.
export function escapeGlide(world, self, focus, threats, skill) {
  if (!focus) {
    // Without a pursuer, a tap can follow the last heading straight
    // into the tower even while the archer is waiting for allies.
    const { angle, reach } = planCast(world, self, skill);
    const end = dashEnd(world, self, angle, reach, skill, true);
    const gun = guardingTower(world, self, end);
    if (!gun) return { angle, distance: reach };
    if (!inTowerRing(gun, self)) return null;
    focus = gun;
  }
  const away = Math.atan2(self.y - focus.y, self.x - focus.x);
  const max = dashRange(world, self, skill);
  let best;
  for (const distance of [max, max * .72, max * .46]) {
    for (const offset of [.48, -.48, 0, 1, -1, 1.42, -1.42]) {
      const angle = away + offset;
      const end = dashEnd(world, self, angle, distance, skill, true);
      let safety = Math.hypot(end.x - focus.x, end.y - focus.y);
      for (const enemy of threats.enemies) {
        if (!enemy.intangible) safety = Math.min(safety, Math.hypot(end.x - enemy.x, end.y - enemy.y));
      }
      // A diagonal turn keeps an archer out of the original line of fire.
      let score = safety - (offset === 0 ? 52 : 0);
      if (guardingTower(world, self, end)) score -= 950;
      for (const group of [threats.fountainHazards, threats.bossAoes, threats.nests]) {
        if (group.some(n => (end.x - n.x) ** 2 + (end.y - n.y) ** 2 < (n.r + 8) ** 2)) score -= 490;
      }
      if (!best || score > best.score + .01) best = { angle, distance, score };
    }
  }
  return best;
}

// In rain land just beyond a close opponent. The heavy beat can push
// them back towards the team, leaving water where the chase continues.
export function drumReach(world, self, focus, skill, angle) {
  if (!isRaining(world.weather) || self.skillCooldowns?.[0] > 0 || !Number.isFinite(angle)) return null;
  // At the edge of a shower a shorter hop may still land in rain.
  // Recheck the clipped endpoint, including walls and occupied feet.
  for (let extra = BEAST_SPACING; extra >= BEAST_SPACING / 2; extra /= 2) {
    const reach = focus.dist + extra;
    if (!(reach < skill.dashDist)) continue;
    const end = dashEnd(world, self, angle, reach, skill, true);
    if (isRaining(world.weather, end) && !guardingTower(world, self, end) &&
        Math.hypot(end.x - focus.x, end.y - focus.y) <= RAIN_POOL.radius) return reach;
  }
  return null;
}

function pressure(world, self, foe, launch, landing, nests) {
  // A fleeing target can no longer disappear into the strand it
  // lands on. Never trade a stronger stun or a teammate for foliage.
  let score = landing.wall ? 3 : landing.tramples && foe.hp < .5 * foe.maxHp ? 1 : 0;
  // Between two wall hits, open a path for a healthy teammate on
  // the far side. A breach by itself can just as easily aid escape.
  const pass = landing.breach || landing.transfer?.breach;
  if (pass && world.mechs.some(a => a !== self && a.team === self.team && !a.dead &&
      a.hp > .5 * a.maxHp && !a.recallTimer && (a.x - pass.x) ** 2 + (a.y - pass.y) ** 2 < 300 ** 2 &&
      passSide(pass, a) * passSide(pass, launch) < 0)) score += 2;
  if (landing.transfer) {
    const next = landing.blocker;
    if (next.team === self.team) return -5;
    if (next.team === foe.team) {
      score += next.recallTimer > 0 || next.abilityWindup > 0 ? 5 : 3;
      if (landing.transfer.wall || landing.transfer.tramples) score += 2;
    }
  }
  for (const nest of nests) {
    const r2 = nest.awake ** 2;
    if ((launch.x - nest.x) ** 2 + (launch.y - nest.y) ** 2 < r2) return -5;
    if ((foe.x - nest.x) ** 2 + (foe.y - nest.y) ** 2 > r2 &&
        (landing.x - nest.x) ** 2 + (landing.y - nest.y) ** 2 < r2 &&
        !lineBlockedByWalls(landing.x, landing.y, nest.x, nest.y, world.obstacles)) score += 4;
  }
  return score;
}

// Turn a flank toward a visible exit only if the original shot
// reaches just as many times. The flame may still be put out in flight.
export function fanFire(world, unit, foe, skill, aim) {
  if (world.weather?.condition !== 'wind' || skill?.kind !== 'mine_cluster' ||
      !foe || foe.intangible || hiddenFrom(world, foe, unit.team) || unit.skillCooldowns?.[1] > 0) return;
  const radius = Math.round(skill.radius * getMechTier(unit).scale);
  const initial = aim ?? unit.angle;
  const toward = Math.atan2(foe.y - unit.y, foe.x - unit.x);
  let hits = 0, nearest = Infinity, best = 0, angle;
  // Only on a committed cast, never during general steering.
  for (const offset of [null, 0, -.48, .48, -.94, .94]) {
    const bearing = offset == null ? initial : toward + offset;
    const steps = fireSteps(world, unit, skill, bearing);
    let inside = 0, gap = Infinity;
    for (const p of steps) {
      const d = Math.hypot(p.x - foe.x, p.y - foe.y);
      gap = Math.min(gap, d);
      if (d < radius + HEAD_R && !isOnWater(world, p, null, unit.team)) inside++;
    }
    if (offset == null) { hits = inside; nearest = gap; }
    if (inside < hits || gap > nearest + 22) continue;
    for (const p of steps) {
      const root = forecastSpread(world, p, radius, unit.team, SKILL_CONFIG.blazeArmTime);
      if (!root) continue;
      const value = root.r + 230 - Math.hypot(root.x - foe.x, root.y - foe.y);
      if (value <= best || world.mechs.some(m => !m.dead && m.team === unit.team &&
          (m.x - root.x) ** 2 + (m.y - root.y) ** 2 <= root.r ** 2)) continue;
      best = value;
      angle = bearing;
    }
  }
  return angle;
}

// Compare the original landing with three launch angles around the
// visible opponent. Use the pilot's sweep and keep the aim on every tie.
export function pressureAngle(world, self, focus, threats, skill, aim, distance) {
  if (!focus || focus.intangible || focus.shield || !(skill?.push > 0) ||
      !hasLandingImpact(skill) || !skill.dashDist || skill.aim === 'rescue' || skill.stoneReach) return;
  const foe = world.getMechById?.(focus.id);
  if (!foe || foe.dead || foe.team === self.team || hiddenFrom(world, foe, self.team)) return;
  const reach = dashRange(world, self, skill);
  const radius = skill.pulseRadius || skill.radius;
  const dx = foe.x - self.x, dy = foe.y - self.y, bearing = Math.atan2(dy, dx);
  if (!(Math.hypot(dx, dy) < reach + radius - 12)) return;
  let best = 0, option;
  for (let i = 0; i < 4; i++) {
    const turn = bearing + (i === 1 ? .9 : i === 2 ? -.9 : 0);
    const x = dx - Math.cos(turn) * BEAST_SPACING, y = dy - Math.sin(turn) * BEAST_SPACING;
    const angle = i ? Math.atan2(y, x) : aim ?? bearing;
    const step = chosenReach(reach, i ? Math.hypot(x, y) : distance);
    const end = dashEnd(world, self, angle, step, skill, true);
    if (Math.hypot(end.x - foe.x, end.y - foe.y) > radius - 10 || guardingTower(world, self, end) ||
        lineBlockedByWalls(end.x, end.y, foe.x, foe.y, world.obstacles)) continue;
    const dest = predictKnockback(world, foe, end, skill.push, radius, self.team, self);
    if (!dest) continue;
    const score = pressure(world, self, foe, end, dest, threats.nests);
    if (i && score <= best) continue;
    best = score;
    if (i) { option = end; option.angle = angle; option.distance = step; }
  }
  return option;
}

// Only a visible opponent reaches this check. An arc that clears a
// stone near its apex may hit the very same stone at point-blank range.
function clearsCrest(world, unit, skill, aim, distance) {
  if (!skill.loft) return false;
  const range = Math.round(skill.range * getMechTier(unit).scale);
  const count = skill.count || 1;
  for (let i = 0; i < count; i++) {
    const p = volleyPath(world, unit, skill, aim, i, count, range);
    const end = shotEnd(world, p, p.angle, p.range, skill.radius, false);
    if (!end.hit || end.dist >= distance - HEAD_R) return true;
  }
  return false;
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
  const oppBlocked = nearestOpp ? lineBlockedByWalls(self.x, self.y, nearestOpp.x, nearestOpp.y, world.obstacles || ARENA_OBSTACLES) : false;
  const allyNear = threats.allies.some((a) => a.dist <= 340);
  const injuredAllyNear = threats.allies.some((a) => a.dist <= 360 && a.hpPct < 0.85 && !a.resting);
  const selfHpPct = Number.isFinite(self.hp) ? clamp(self.hp / Math.max(1, self.maxHp || 100), 0, 1) : 1;
  const selfTeam = self.team === 1 ? TEAM_RED : TEAM_BLUE;
  const stanceRange = stance === 'aggressive' ? 70 : stance === 'defensive' ? -60 : 0;

  const objectiveSelected = strat.target?.kind === 'siege_turret' || strat.target?.kind === 'siege_base' || Boolean(strat.target?.campObj);
  // A siege waypoint is where we intend to stand, often behind us.
  // Sight lines and aim must still point at the actual tower or camp.
  const goal = objectiveSelected ? strat.target.structObj || strat.target.campObj || strat.target : null;
  const targetIsObj = goal && canTargetStructure(world, goal, self);
  const objDist = targetIsObj ? (strat.target.dist ?? Infinity) : Infinity;
  const objBlocked = goal && lineBlockedByWalls(self.x, self.y, goal.x, goal.y, world.obstacles || ARENA_OBSTACLES);

  if (sk0.aim) {
    const objective = targetIsObj && !objBlocked ? goal : null;
    return chooseBeastArt(world, self, kit, strat, threats, steerInfo, oppBlocked, objective, isUrgentDanger);
  }

  const safeDashLanding = (dist) => {
    const landX = clamp(self.x + Math.cos(steerInfo.angle) * dist, 50, WORLD_W - 50);
    const landY = clamp(self.y + Math.sin(steerInfo.angle) * dist, 50, WORLD_H - 50);
    const enemyF = ARENA_FOUNTAINS?.[1 - selfTeam];
    if (enemyF && Math.hypot(landX - enemyF.x, landY - enemyF.y) <= (enemyF.r || 140) + 40) {
      return false;
    }
    return true;
  };

  let siegeAim = null;
  const evalSlot = (sk) => {
    if (!sk || !sk.kind) return false;
    if (sk.wallPass && strat.blockedByWall && strat.wallDist < (sk.dashDist || 200) && safeDashLanding(sk.dashDist || 200) && (strat.target?.kind === 'defend_base' || selfHpPct < 0.35 || (nearestOpp && nearestOpp.hpPct < 0.45))) {
      return true;
    }
    switch (sk.kind) {
      case 'current':
      case 'volley': {
        if (sk.teamRadius && allyNear && (nearestOppDist < 520 + stanceRange || threatProjNear >= 1)) return true;
        const pierces = canFlyOverWall(world, self, sk);
        const canHitObj = goal && strat.target.dist <= (sk.range || 520) * .9 &&
          (!objBlocked || pierces) && canTargetStructure(world, goal, self, sk.id);
        if (canHitObj && (!nearestOpp || nearestOpp.intangible || nearestOppDist > 520 || (oppBlocked && !pierces))) {
          siegeAim = goal;
          return true;
        }
        if (!nearestOpp || nearestOpp.intangible) return false;
        if (!pierces && oppBlocked && !clearsCrest(world, self, sk, oppAngle, nearestOppDist)) return false;
        const reach = sk.windborne ? windReach(world.weather, self, oppAngle, sk.range) : sk.range;
        const maxR = (reach || 520) * (stance === 'aggressive' ? 0.96 : 0.92);
        const coneTol = Math.max(0.24, (sk.spread || 0.2) * 0.95 + 0.22);
        return nearestOppDist <= maxR && oppAimDiff <= coneTol;
      }
      case 'dash_nova':
        if (sk.id === 'shield_q' && goal?.kind === 'turret' && nearestOppDist > 500 && !threatProjNear) {
          if (!targetIsObj || objBlocked || goal.lockedTargetId === self.id ||
              objDist > sk.radius + 20 || !hasSiegeWave(world, goal)) return false;
          siegeAim = goal;
          return true;
        }
        return (
          isUrgentDanger ||
          (sk.clearStun && isFrostedOrStunned) ||
          (sk.teamRadius && allyNear && nearestOppDist < 480 + stanceRange) ||
          (nearestOpp && nearestOppDist <= (sk.radius || 180) + 45 + Math.max(0, stanceRange * 0.5)) ||
          (targetIsObj && (HERO_ROSTER[heroIdx]?.attack?.melee || goal?.kind === 'turret' || goal?.kind === 'base') && objDist <= (sk.radius || 180) + 20) ||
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
  if (wantsS2 && sk0.kind === 'current' && nearestOpp && !isOnWater(world, nearestOpp) &&
      !isFrostedOrStunned && selfHpPct > .5 && (wantsS1 ||
        world.streams?.some(s => s.owner === self.id && s.remaining > 0))) wantsS2 = false;
  let wantsUlt = false;
  let ultSiegeAim = null;

  if (cd2 <= 0) {
    const ownSkill = self.ownSkill || 'frost';
    const rangeMod = stance === 'aggressive' ? 95 : stance === 'defensive' ? -80 : 0;
    if (ownSkill === 'shield' || ownSkill === 'ghost' || ownSkill === 'decoy') {
      wantsUlt = isUrgentDanger || selfHpPct < (stance === 'defensive' ? 0.68 : 0.5) || nearestOppDist < 360 + rangeMod || (threats.enemies.length >= 2 && nearestOppDist < 480 + rangeMod);
    } else if (ownSkill === 'frost' || ownSkill === 'pulse' || ownSkill === 'blaze') {
      wantsUlt = nearestOppDist < 380 + rangeMod || isUrgentDanger || (targetIsObj && objDist < 220 && strat.target?.kind === 'siege_base');
    } else if (ownSkill === 'sniper' || ownSkill === 'barrage') {
      const oppOk = nearestOppDist < 580 + rangeMod && oppAimDiff < (stance === 'aggressive' ? 1.1 : 0.98) && (ownSkill === 'sniper' || !oppBlocked);
      if (!oppOk && strat.target?.kind === 'siege_base' && objDist < 420 && (!objBlocked || ownSkill === 'sniper')) ultSiegeAim = goal;
      wantsUlt = oppOk || Boolean(ultSiegeAim);
    } else if (ownSkill === 'frenzy') {
      wantsUlt = isUrgentDanger || injuredAllyNear || nearestOppDist < 460 + rangeMod || (allyNear && nearestOppDist < 560) || selfHpPct < 0.68;
    } else {
      wantsUlt = isUrgentDanger || injuredAllyNear || selfHpPct < 0.7 || (allyNear && nearestOppDist < 520) || nearestOppDist < 440 + rangeMod;
    }
  }

  if (self.ownSkill === 'shield') {
    // The second shell refreshes the first. Keep it for the next blow
    // unless a neighbour still needs a rescue.
    const covered = self.shieldTimer > 0 || self.shellGuardTimer > 0;
    if (covered && !threats.allies.some(a => a.dist <= sk1.teamRadius &&
        (a.frosted || (!a.shield && a.hpPct < .85)))) wantsS2 = false;
    const incoming = needsTowerShield(world, self, Math.round(sk1.teamRadius * getMechTier(self).scale));
    if (incoming && cd1 <= 0) wantsS2 = true;
    if (covered || wantsS2) wantsUlt = false;
    // A bot's long wind-up cannot catch an imminent shot.
    else if (incoming === self && cd2 <= 0 && self.kind !== 'bot') wantsUlt = true;
  }
  return chooseOpening(world, self, threats, strat,
    { wantsS1, wantsS2, wantsUlt, sk0, sk1, siegeAim, ultSiegeAim }, oppBlocked, isUrgentDanger);
}
