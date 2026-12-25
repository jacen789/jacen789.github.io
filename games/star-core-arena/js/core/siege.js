import { canSiegeFrom, inTowerRing, lanePoint, laneProjection, onTowerRoad } from './lanes.js';
import { ARENA_OBSTACLES, HEAD_R, WORLD_H, WORLD_W } from './constants.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from './math.js';
import { basicShotRadius, isMechIntangible, shotEnd, shotOrigin } from './skill-targeting.js';

// A soldier breaks armour even if the tower has turned on a diver.
export function hasSiegeWave(tower, soldiers) {
  // Guests draw interpolated, rounded soldiers. A fraction at the rim
  // can change the armour state, so use the host's decision if present.
  if (tower.waveActive != null) return tower.waveActive;
  return soldiers?.some(u => u.alive && u.team !== tower.team && inTowerRing(tower, u)) ?? false;
}

// A warning line is not a hit. The host tracks the beast which actually
// took the shot (including a shield block). The guest receives this one
// public bit with the lock, without needing a hidden actor's position.
export function isTankingTower(world, tower) {
  if (tower.tankActive != null) return tower.tankActive;
  if (tower.tankId == null) return false;
  const tank = world.mechs?.find(m => m.id === tower.tankId);
  return !isMechIntangible(tank, true) && tank.hp > 0 && tank.team !== tower.team && inTowerRing(tower, tank);
}

export function towerCover(world, tower) {
  if (hasSiegeWave(tower, world.minions)) return 'wave';
  return isTankingTower(world, tower) ? 'hero' : null;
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
  if (d2 <= (tower.attackRange + WAIT_MARGIN) ** 2 || (d2 <= TOWER_APPROACH_RANGE ** 2 && towerCover(world, tower))) {
    // At close range use the nearby road edge unless a ridge separates
    // us from it or we still need to reach the road before waiting.
    if (onRoad) return null;
    const blocked = lineBlockedByWalls(pilot.x, pilot.y, tower.x, tower.y,
      world.obstacles || ARENA_OBSTACLES, HEAD_R - .01);
    if (!behind) {
      if (!blocked && towerCover(world, tower)) return null;
    } else {
      const overlapped = world.structures.some(s => s !== tower && !s.destroyed && s.team === tower.team &&
        (s.x - tower.x) ** 2 + (s.y - tower.y) ** 2 <= (s.attackRange + tower.attackRange) ** 2);
      if (!overlapped || !blocked) return null;
    }
  }
  return lanePoint(tower.lane, pilot.team, along - tower.attackRange - 60);
}

// On mid, the next gun covers the far side of the current tower. On
// the flanks, the map edge cuts the ring. Try the short radial retreat
// first, fanning out only when a wall or another gun blocks that path.
function retreatBearing(world, tower, hero, radial) {
  const edge = HEAD_R + 9;
  const radius = tower.attackRange + 48;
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
  const along = laneProjection(tower, tower.lane, hero.team).along;
  const road = lanePoint(tower.lane, hero.team, along - radius);
  if (pointToSegmentDistSq(tower.x, tower.y, hero.x, hero.y, road.x, road.y) <
      (tower.r + HEAD_R) ** 2) {
    // At the back of the tower, take a tangent before turning for home.
    const side = Math.sin(radial) * (road.x - hero.x) - Math.cos(radial) * (road.y - hero.y);
    return radial + (side > .01 ? -Math.PI / 2 : Math.PI / 2);
  }
  return Math.atan2(road.y - hero.y, road.x - hero.x);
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
  if (edge > WAIT_MARGIN) return null;
  const locked = tower.lockedTargetId === pilot.id;
  const wave = hasSiegeWave(tower, world.minions);
  if (!locked && (wave || isTankingTower(world, tower))) return null;
  // Only volunteer an AI frontliner when allies can take advantage of
  // the opening. Don't rush ahead of a soldier already on its way.
  if (lead && pilot.hp > pilot.maxHp * .62 && !lockHeat(tower) &&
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
    if (lockHeat(tower) > 0 || pilot.hp < pilot.maxHp * .55) return drill ? '塔火危险 · 快退圈' : '出圈避塔';
    if (!cover) return drill ? '红线锁定 · 可退圈' : '红线锁定';
    if (wild) return drill ? '扛塔中 · 回石路' : '回到石路';
    if (cover === 'wave') return drill ? '已破甲 · 注意塔火' : '塔锁定你';
    return drill ? '你在扛塔 · 可强拆' : '你在扛塔';
  }
  if (!cover) return drill ? '等小兵进塔圈' : '等兵进圈';
  if (wild && pilot.ownSkill === 'sniper' && pilot.skillCooldowns?.[2] <= 0) {
    if (!drill) return '长虹攻塔';
    return cover === 'wave' ? '已破甲 · 长虹攻塔' : '队友扛塔 · 可放长虹';
  }
  if (wild) return drill ? '踏上石路点塔' : '回到石路';
  if (cover === 'wave') {
    if (outside) return drill ? '已破甲 · 跟兵进圈' : '跟兵进圈';
    return drill ? '已破甲 · 拆塔' : '破甲拆塔';
  }
  if (outside) return drill ? '队友扛塔 · 进圈' : '进圈强拆';
  return drill ? '队友扛塔 · 强拆' : '队友扛塔';
}
