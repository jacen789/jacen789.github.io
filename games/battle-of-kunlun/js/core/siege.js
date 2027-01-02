import { canSiegeFrom, isShellGuard, inTowerRing, lanePoint, laneProjection, onTowerRoad } from './lanes.js';
import { ARENA_OBSTACLES, BEAST_SPACING, COMBAT_DEPTH_CONFIG, HEAD_R, TURRET_HEAT_CONFIG, WORLD_H, WORLD_W } from './constants.js';
import { hiddenInAir } from './team-sight.js';
import { holdsGround } from './valley.js';
import { clamp, lineBlockedByWalls, pointToSegmentDistSq } from './math.js';
import { basicShotRadius, isMechIntangible, shotEnd, shotOrigin } from './skill-targeting.js';

export function inTowerFire(tower, point, walls = ARENA_OBSTACLES) {
  return inTowerRing(tower, point) && !lineBlockedByWalls(tower.x, tower.y, point.x, point.y, walls);
}

// The battle log and impacts use the same clock. A paused match
// cannot accumulate siege strength while a stone is in the air.
export function siegeBonus(world, isHero) {
  if (!world.overdrivePhaseActive) return 0;
  const { overdrivePhaseSec, siegeRampSec, heroSiegeBonus, minionSiegeBonus } = COMBAT_DEPTH_CONFIG;
  const progress = clamp(((world.simTime || 0) - overdrivePhaseSec) / siegeRampSec, 0, 1);
  return progress * (isHero ? heroSiegeBonus : minionSiegeBonus);
}

// A surviving front sentinel can brace the rear stone at the last
// moment. The defending side can break that formation during the flight.
export function bracedSiege(world, target, stone) {
  const { lane, ownerTeam } = stone;
  if (!world.overdrivePhaseActive || !lane || (target.lane && target.lane !== lane)) return false;
  return world.minions?.some(u => u.alive && isShellGuard(u) && u.lane === lane &&
    u.team === ownerTeam && u.team !== target.team && inTowerFire(target, u, world.obstacles) && !hiddenInAir(world, u, target.team)) ?? false;
}

// Striking a protected defender overrides a soldier lock. The same
// window informs the next shot and the decision to step across the rim.
export function provokesTower(world, tower, attacker) {
  if (attacker.lastHeroDmgVictimTeam !== tower.team ||
      (world.simTime || 0) - (attacker.lastHeroDmgTime ?? -999) > TURRET_HEAT_CONFIG.championAggroWindow) return false;
  const dx = (attacker.lastHeroDmgX ?? attacker.x) - tower.x;
  const dy = (attacker.lastHeroDmgY ?? attacker.y) - tower.y;
  const reach = tower.attackRange || (tower.kind === 'base' ? 310 : 270);
  return dx * dx + dy * dy <= (reach + TURRET_HEAT_CONFIG.allyProtectPad) ** 2;
}

// A soldier breaks armour even if the tower has turned on a diver.
export function hasSiegeWave(world, tower) {
  // Guests draw interpolated, rounded soldiers. A fraction at the rim
  // can change the armour state, so use the host's decision if present.
  if (tower.waveActive != null) return tower.waveActive;
  return world.minions?.some(u => u.alive && u.team !== tower.team && inTowerFire(tower, u, world.obstacles) && !hiddenInAir(world, u, tower.team)) ?? false;
}

// A warning line is not a hit. The host tracks the beast which actually
// took the shot (including a shield block). The guest receives this one
// public bit with the lock, without needing a hidden actor's position.
export function isTankingTower(world, tower) {
  if (tower.tankActive != null) return tower.tankActive;
  if (tower.tankId == null) return false;
  const tank = world.mechs?.find(m => m.id === tower.tankId);
  return !isMechIntangible(tank, true) && tank.hp > 0 && tank.team !== tower.team && inTowerFire(tower, tank, world.obstacles) && !hiddenInAir(world, tank, tower.team);
}

export function towerCover(world, tower) {
  if (hasSiegeWave(world, tower)) return 'wave';
  return isTankingTower(world, tower) ? 'hero' : null;
}

// Soldiers keep their own damage curve. Raising the cost of a dive
// must not also shorten the time a healthy wave can hold the tower.
export function defenseDamage(gun, soldier, heat = gun.targetHeatStacks || 0) {
  const { dmgStep, heroMultiplier, heroStep } = TURRET_HEAT_CONFIG;
  const base = gun.attackDmg || (gun.kind === 'base' ? 26 : 20);
  const first = soldier ? base : Math.round(base * heroMultiplier);
  return Math.round(first * (1 + heat * (soldier ? dmgStep : heroStep)));
}

// Switching locks does not transfer a soldier's damage multiplier, nor
// does it clear the old victim's heat until another shot actually fires.
export function lockHeat(tower) {
  if (tower.lockedTargetId != null && tower.lastTargetId != null && tower.lockedTargetId !== tower.lastTargetId) return 0;
  return tower.targetHeatStacks || 0;
}

// An ally who will clear the rim before the beam fires needs no shield.
// Only the host knows the gun's cooldown. Guests use its public cue.
export function towerShotDue(tower, target, step = 0) {
  if (!target || tower.destroyed || tower.lockedTargetId !== target.id || tower.team === target.team) return false;
  if (tower.shotDue != null) return tower.shotDue;
  if (!(tower.atkCd <= .28) || !inTowerRing(tower, target)) return false;
  // Movement settles before the gun fires on the first ready step.
  const due = step > 0 ? Math.ceil((tower.atkCd - 1e-8) / step) * step : tower.atkCd;
  const travel = (target.lastSpeed || 0) * Math.max(0, due);
  if (!travel) return true;
  const x = target.x + travel * Math.cos(target.angle);
  const y = target.y + travel * Math.sin(target.angle);
  return inTowerRing(tower, { x, y });
}

export function needsTowerShield(world, caster, reach) {
  let ally = null;
  for (const gun of world.structures || []) {
    if (!gun.lockedTargetId || gun.team === caster.team || gun.destroyed) continue;
    const target = gun.lockedTargetId === caster.id ? caster : world.getMechById?.(gun.lockedTargetId);
    if (!target || target.team !== caster.team || target.shieldTimer > 0 ||
        isMechIntangible(target) || !towerShotDue(gun, target, world.stepSeconds)) continue;
    if (target === caster) return caster;
    if ((target.x - caster.x) ** 2 + (target.y - caster.y) ** 2 <= reach * reach) ally = target;
  }
  return ally;
}

// This is for choosing a target now. Delayed hits check the original
// release position and the *current* cover separately at impact.
export function canTargetStructure(world, target, origin, skillId) {
  return target.kind !== 'turret' ||
    (canSiegeFrom(target, origin, skillId) && towerCover(world, target) != null);
}

// A centre line that grazes a ridge can admit the aim but stop the arrow.
// Ask the same sweep as the preview, including intervening enemy buildings.
export function clearStructureShot(world, unit, target, attack, pierce = attack.wallPierce) {
  if (attack.melee) {
    return pierce || !lineBlockedByWalls(unit.x, unit.y, target.x, target.y, world.obstacles || ARENA_OBSTACLES);
  }
  const dx = target.x - unit.x, dy = target.y - unit.y;
  const angle = Math.atan2(dy, dx);
  const radius = basicShotRadius(unit, attack);
  const start = shotOrigin(unit, angle, true);
  return shotEnd(world, start, angle, Math.hypot(dx, dy), radius, pierce, 12, unit.team).obstacle === target;
}

// A visible defender is fair game while the wave catches up. Test the
// run to our firing position, not the defender's feet. A ranged fighter
// may harass across the rim without following the target under the tower.
export function canTradeOutside(world, unit, target, reach) {
  const dx = target.x - unit.x, dy = target.y - unit.y;
  const step = Math.max(0, 1 - reach / Math.max(1, Math.hypot(dx, dy)));
  const x = unit.x + dx * step, y = unit.y + dy * step;
  for (let i = 0; i < world.structures?.length; i++) {
    const s = world.structures[i];
    if (s.kind !== 'turret' || s.destroyed || s.team === unit.team) continue;
    const limit = s.attackRange + HEAD_R;
    if (pointToSegmentDistSq(s.x, s.y, unit.x, unit.y, x, y) > limit * limit) continue;
    if (s.lockedTargetId === unit.id || provokesTower(world, s, unit) || !towerCover(world, s)) return false;
  }
  return true;
}

const WAIT_MARGIN = 66;
export const TOWER_APPROACH_RANGE = 520;

// Projecting a wanderer onto the whole lane can put the next waypoint
// behind both towers, right by the enemy jade. Rejoin on the wave side.
export function towerApproach(world, tower, pilot) {
  if (tower?.kind !== 'turret' || tower.team === pilot.team || !tower.lane || tower.destroyed) return null;
  const d2 = (pilot.x - tower.x) ** 2 + (pilot.y - tower.y) ** 2;
  const along = laneProjection(tower, tower.lane, pilot.team).along;
  const behind = laneProjection(pilot, tower.lane, pilot.team).along > along;
  const onRoad = onTowerRoad(tower, pilot);
  if (!behind && onRoad) return null;
  // Do not switch to a direct approach at an arbitrary distance
  // behind a ridge. Crossing that threshold each step makes the pilot
  // reverse between a route around the gun and one straight towards it.
  if (onRoad && d2 <= (tower.attackRange + WAIT_MARGIN) ** 2) return null;
  if (d2 <= TOWER_APPROACH_RANGE ** 2 && towerCover(world, tower) &&
      !lineBlockedByWalls(pilot.x, pilot.y, tower.x, tower.y,
        world.obstacles || ARENA_OBSTACLES, HEAD_R - .01)) return null;
  return lanePoint(tower.lane, pilot.team, along - tower.attackRange - 60);
}

// The next gun or the edge of the map can cut off a retreat. Try a
// short radial exit first and fan out if it would enter another ring.
export function retreatBearing(world, tower, hero, radial, clearance = 48) {
  const edge = HEAD_R + 9;
  // A phase can place the hero inside a solid footprint. No tangent
  // is passable until the centre is clear of the building again.
  if (Math.hypot(tower.x - hero.x, tower.y - hero.y) < (tower.r || 36) + HEAD_R - .01) return radial;
  const radius = tower.attackRange + clearance;
  const walls = world.obstacles || ARENA_OBSTACLES;
  for (let i = 0; i < 24; i++) {
    const angle = radial + (i % 2 ? i + 1 : -i) * Math.PI / 24;
    const x = tower.x + Math.cos(angle) * radius;
    const y = tower.y + Math.sin(angle) * radius;
    if (x < edge || y < edge || x > WORLD_W - edge || y > WORLD_H - edge) continue;
    if (lineBlockedByWalls(hero.x, hero.y, x, y, walls, HEAD_R - .01)) continue;
    let clear = true;
    for (const other of world.structures) {
      if (other.destroyed) continue;
      const body = (other.r || 36) + HEAD_R - .01;
      const ring = other === tower || other.team === hero.team ? 0 : other.attackRange;
      const gap2 = (hero.x - other.x) ** 2 + (hero.y - other.y) ** 2;
      if ((x - other.x) ** 2 + (y - other.y) ** 2 < (ring + HEAD_R) ** 2 ||
          pointToSegmentDistSq(other.x, other.y, hero.x, hero.y, x, y) <
            Math.max(body ** 2, Math.min(gap2 - .01, (ring + 6) ** 2))) {
        clear = false;
        break;
      }
    }
    if (clear) return Math.atan2(y - hero.y, x - hero.x);
  }
  // A knockback can wedge the hero behind a parapet in two overlapping
  // circles. Round its end toward our lane, then retry from the next step.
  const lane = tower.lane || hero.lane || 'mid';
  const along = laneProjection(tower, lane, hero.team).along;
  const road = lanePoint(lane, hero.team, along - radius);
  if (pointToSegmentDistSq(tower.x, tower.y, hero.x, hero.y, road.x, road.y) <
      (tower.r + HEAD_R) ** 2) {
    // At the back of the tower, take a tangent before turning for home.
    const side = Math.sin(radial) * (road.x - hero.x) - Math.cos(radial) * (road.y - hero.y);
    return radial + (side > .01 ? -Math.PI / 2 : Math.PI / 2);
  }
  return Math.atan2(road.y - hero.y, road.x - hero.x);
}

// Hold the second row while a teammate waits directly ahead. A wave
// or a tank releases both ranks, without forcing the front one to move.
function behindAlly(world, tower, pilot) {
  return world.mechs?.some(a => a !== pilot && a.team === pilot.team && a.lastSpeed === 0 &&
    holdsGround(a) && Math.hypot(a.x - pilot.x, a.y - pilot.y) < BEAST_SPACING + HEAD_R &&
    Math.hypot(a.x - tower.x, a.y - tower.y) <= tower.attackRange + WAIT_MARGIN && onTowerRoad(tower, a));
}

// The aim stays free while the feet wait or retreat. Stop outside
// lock range with space to turn. A wave must actually cross the rim.
export function waitForCover(world, tower, pilot, { lead = false, rejoining = false } = {}) {
  // A push or a flank can put us under another tower before the
  // front one falls. Leave the gun at our feet before resuming the lane.
  for (const other of world.structures) {
    if (other === tower || other.destroyed || other.kind !== 'turret' || other.team === pilot.team) continue;
    const dx = pilot.x - other.x, dy = pilot.y - other.y;
    const r = other.attackRange;
    const gapSq = dx * dx + dy * dy;
    // The cross-lane route already skirts unrelated towers. Never
    // wait for soldiers on the wrong road, but escape a real lock.
    if (gapSq > (r + WAIT_MARGIN) ** 2 || (rejoining && gapSq > (r + HEAD_R) ** 2)) continue;
    // Keep using the actual gun as the escape centre. A nearby ring
    // we have not entered is an obstacle, never a new escape centre.
    if (gapSq > r * r && tower && inTowerRing(tower, pilot)) continue;
    if (gapSq > (r + 36) ** 2 && (!tower ||
        pointToSegmentDistSq(other.x, other.y, pilot.x, pilot.y, tower.x, tower.y) > (r + 36) ** 2)) continue;
    if (other.lockedTargetId !== pilot.id && towerCover(world, other)) continue;
    tower = other;
    lead = false;
    break;
  }
  if (tower?.kind !== 'turret' || tower.destroyed || tower.team === pilot.team) return null;
  const dx = tower.x - pilot.x, dy = tower.y - pilot.y;
  const edge = Math.hypot(dx, dy) - tower.attackRange;
  if (edge > WAIT_MARGIN + BEAST_SPACING) return null;
  if (edge > WAIT_MARGIN && (rejoining || !behindAlly(world, tower, pilot))) return null;
  const locked = tower.lockedTargetId === pilot.id || provokesTower(world, tower, pilot);
  const wave = hasSiegeWave(world, tower);
  if (!locked && (wave || isTankingTower(world, tower))) return null;
  // Only volunteer an AI frontliner when allies can take advantage of
  // the opening. Don't rush ahead of a soldier already on its way.
  if (lead && !provokesTower(world, tower, pilot) && pilot.hp > pilot.maxHp * .62 && !lockHeat(tower) &&
      !wave && !world.minions?.some(u => u.team === pilot.team && u.alive && u.lane === tower.lane &&
        Math.hypot(tower.x - u.x, tower.y - u.y) <= tower.attackRange + 330)) return null;
  const inOtherRing = world.structures.some(s =>
    s !== tower && !s.destroyed && s.team !== pilot.team && inTowerRing(s, pilot));
  if (edge >= 36 && !inOtherRing) {
    return onTowerRoad(tower, pilot) ? { angle: Math.atan2(dy, dx), throttle: 0 } : null;
  }
  if (rejoining && edge > HEAD_R && !locked && !inOtherRing) return null;
  return { angle: retreatBearing(world, tower, pilot, Math.atan2(-dy, -dx)), throttle: 1 };
}

export function siegeHint(world, tower, pilot, cover = towerCover(world, tower)) {
  const drill = world.practice?.scene === 'siege';
  const outside = !inTowerRing(tower, pilot);
  const wild = !onTowerRoad(tower, pilot);
  if (tower.lockedTargetId === pilot.id) {
    if (lockHeat(tower) > 0 || pilot.hp < pilot.maxHp * .55) return drill ? '连续锁定 · 快退圈' : '立刻退圈';
    if (!cover) return drill ? '红线锁定 · 可退圈' : '红线锁定';
    if (wild) return drill ? '正被锁定 · 回石路' : '回到石路';
    if (cover === 'wave') return drill ? '已破甲 · 守兽瞄准' : '守兽瞄准';
    return drill ? '你在承伤 · 可强攻' : '你在承伤';
  }
  if (!cover) {
    if (!outside) return drill ? '先退圈等小兵' : '退圈等兵';
    if (drill && world.minions?.some(u => u.alive && isShellGuard(u) && u.team === pilot.team && u.lane === tower.lane)) {
      return '让蛫先顶住';
    }
    return drill ? '等小兵进圈' : '等兵进圈';
  }
  if (wild && pilot.ownSkill === 'sniper' && pilot.skillCooldowns?.[2] <= 0) {
    if (!drill) return '猎影攻门';
    return cover === 'wave' ? '已破甲 · 猎影攻门' : '队友承伤 · 可放猎影';
  }
  if (wild) return drill ? '上石路攻门' : '回到石路';
  if (cover === 'wave') {
    if (outside) return drill ? '已破甲 · 跟兵进圈' : '跟兵进圈';
    return drill ? '已破甲 · 破门' : '破甲攻门';
  }
  if (outside) return drill ? '队友承伤 · 进圈' : '进圈强攻';
  return drill ? '队友承伤 · 强攻' : '队友承伤';
}
