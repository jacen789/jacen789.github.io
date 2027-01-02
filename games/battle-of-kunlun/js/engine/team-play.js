import { windReach } from '../core/river-weather.js';
import { currentBasicAttack, HEAD_R, meleeReach, MINION_ALERT_RADIUS, MINION_INTERCEPT_LIMIT, nextBasicRange } from '../core/constants.js';
import { lanePoint, laneProjection, onTowerRoad } from '../core/lanes.js';
import { lineBlockedByWalls } from '../core/math.js';
import { canTradeOutside, towerCover } from '../core/siege.js';
import { frontTower } from '../core/battle-guide.js';
import { farming, holdsLane, nearWave } from './farming.js';
import { shoreShot } from './shore-tactics.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// A hand-off at a side tower should not send the new pilot across the map.
// Only commit to another lane while in a real push on the stone road.
export function activeLane(world, self) {
  const home = self.lane || 'mid';
  for (const tower of world.structures || []) {
    if (tower.kind !== 'turret' || tower.team === self.team || tower.destroyed ||
        !tower.lane || tower.lane === home || gap(self, tower) > tower.attackRange + 105) continue;
    if (onTowerRoad(tower, self) && towerCover(world, tower) && frontTower(world.structures, tower.team, tower.lane) === tower) {
      return tower.lane;
    }
  }
  return home;
}

// Only a shooter who can actually collect the kill has first refusal.
// A wounded, retreating or absent shooter cannot lock a support out of farm.
export function leaveLastHit(world, self, soldier) {
  return self.role === 'support' && soldier.hp <= 26 && world.mechs?.some(m =>
    m.team === self.team && !m.dead && m.role === 'marksman' && m.hp > m.maxHp * .32 &&
    gap(m, soldier) < currentBasicAttack(m).range &&
    !lineBlockedByWalls(m.x, m.y, soldier.x, soldier.y, world.obstacles || []));
}

// Pick the shot and the destination separately. A visible pair blocking
// our own file can be behind us and outside striking distance. Inside
// reach, finish one soldier before changing file. Don't chase through a wall.
export function readWave(world, self, lane, attack, state, defend) {
  const reach = attack.melee ? meleeReach(nextBasicRange(self, attack)) : attack.range;
  let shot = null, target = null, pressure = false;
  let best = Infinity, closest = Infinity;
  for (const unit of world.minions || []) {
    if (!unit.alive || unit.team === self.team) continue;
    const sameLane = unit.lane === lane;
    const limit = sameLane ? 800 : reach;
    const dx = unit.x - self.x, dy = unit.y - self.y;
    const gapSq = dx * dx + dy * dy;
    if (gapSq > limit * limit || world.hasSight?.(self.team, unit) === false) continue;
    if (sameLane && gapSq < 640 ** 2) pressure = true;
    if (self.role === 'assassin' && farming(world) && !(defend && gap(defend, unit) < defend.attackRange) &&
        world.mechs?.some(m => m.team === self.team && !m.dead && holdsLane(unit, m) &&
          !m.returningToSpring && !m.recallTimer && m.hp > .32 * m.maxHp && nearWave(world, unit, m))) continue;
    if (leaveLastHit(world, self, unit) || lineBlockedByWalls(self.x, self.y, unit.x, unit.y, world.obstacles || [])) continue;
    const distance = Math.sqrt(gapSq);
    const rank = distance - (unit.hp <= attack.dmg ? 180 : 0) - (unit.id && unit.id === state?.soldierId ? 72 : 0);
    if (distance <= reach && rank < best) {
      best = rank;
      shot = unit;
    }
    if (!sameLane || rank >= closest) continue;
    // A defender may be in reach from the safe side of the stone.
    // Never walk into the gun to finish a soldier.
    const settled = unit.id && unit.id === state?.plantedAt;
    let stopAt = reach - (settled ? 0 : Math.min(42, reach * .17));
    if (!canTradeOutside(world, self, unit, stopAt)) {
      if (distance > reach || !canTradeOutside(world, self, unit, reach)) continue;
      stopAt = reach;
    }
    closest = rank;
    target = { unit, distance, stopAt };
  }
  if (state) {
    state.soldierId = shot?.id ?? target?.unit.id;
    state.plantedAt = target && target.distance <= target.stopAt ? target.unit.id : null;
  }
  return { pressure, shot, target };
}

// Keep advancing into a skirmish ahead. Only turn back if going for
// the tree would leave a visible enemy blocking our file behind us.
export function blocksOpenLane(world, self, soldier, relieving = false) {
  if (!soldier || frontTower(world.structures, soldier.team, soldier.lane)) return false;
  // Do not pile on a file already being shot. Once on relief duty,
  // account for the distance an angry soldier can lunge out of line.
  if (!relieving && soldier.threatUntil > world.simTime && world.mechs?.some(m =>
    m.id === soldier.threatId && m.team === self.team && !m.dead && !m.returningToSpring && !m.recallTimer)) return false;
  const limit = MINION_ALERT_RADIUS + (relieving ? MINION_INTERCEPT_LIMIT : 0);
  const front = laneProjection(self, soldier.lane, self.team);
  if (front.along <= laneProjection(soldier, soldier.lane, self.team).along) return false;
  return world.minions.some(ally => ally.alive && ally.team === self.team && ally.lane === soldier.lane &&
    gap(ally, soldier) <= limit &&
    !lineBlockedByWalls(ally.x, ally.y, soldier.x, soldier.y, world.obstacles || []));
}

export function clearLane(self, wave, defend, consider) {
  if (!wave.target) return;
  const { unit, distance, stopAt } = wave.target;
  const step = Math.max(0, distance - stopAt);
  const scale = step / Math.max(distance, 1);
  const threatened = defend && gap(defend, unit) < defend.attackRange + 165;
  const intercept = threatened && (defend.underAttackCd > 0 || gap(defend, unit) < defend.attackRange);
  // A frontliner returning through a pass should complete the defence,
  // not plant at maximum reach behind the thrower and leave the gate open.
  if (intercept && defend.underAttackCd > 0 && currentBasicAttack(self).melee && gap(defend, self) > 145) return;
  const score = intercept ? 1610 : threatened ? 1390 : self.role === 'assassin' ? 1140 : 1280;
  consider({
    x: self.x + (unit.x - self.x) * scale,
    y: self.y + (unit.y - self.y) * scale,
    dist: step, soldier: unit, defending: threatened, inPosition: !step,
    kind: 'clear_wave', label: threatened ? '清兵守门' : '清理兵线',
  }, score - step * .21);
}

// A long gap is time to meet the next file or help it win a fight.
// Commit to one meeting point. Recomputing it from the hero's position
// each step flips the order as soon as the hero turns away from the gate.
export function meetWave(world, self, tower, distance, state, consider) {
  const { lane } = tower;
  const edge = laneProjection(tower, lane, self.team).along - tower.attackRange;
  let front = -Infinity;
  for (const m of world.minions || []) {
    if (!m.alive || m.team !== self.team || m.lane !== lane) continue;
    front = Math.max(front, laneProjection(m, lane, self.team).along);
  }
  const prior = state?.meeting;
  const ready = prior?.tower === tower.id && prior.until > world.simTime;
  if (front > edge - 340 || towerCover(world, tower) ||
      (!Number.isFinite(front) && !(world.wave > 0))) {
    if (state) state.meeting = null;
    return;
  }
  if (!ready && distance > tower.attackRange + 230) return;
  const at = ready ? prior : {
    tower: tower.id, until: world.simTime + 16,
    along: edge - Math.min(760, (edge - front) * .48),
  };
  if (front >= at.along - 65) return;
  if (state) state.meeting = at;
  const point = lanePoint(lane, self.team, at.along);
  const d = gap(self, point);
  const toward = lanePoint(lane, self.team, at.along + 145);
  consider({ ...point, dist: d, kind: 'escort', label: '接应兵线',
    guardAngle: d < 48 ? Math.atan2(toward.y - self.y, toward.x - self.x) : null,
  }, 1160);
}

export function supportShooter(world, self, allies, consider) {
  const ally = allies.find(a => a.role === 'marksman' && a.hpPct > .32 && a.dist < 1080);
  if (!ally || ally.dist <= 235 || !canTradeOutside(world, self, ally, 160)) return;
  consider({ x: ally.x, y: ally.y, dist: ally.dist, kind: 'escort', label: '跟护射手' },
    ally.hpPct < .6 ? 1370 : 1150);
}

// Aim, spacing and a decision to leave a wave must agree about whether
// the next basic attack can reach a moving opponent.
export function heroFiringRange(self, attack, sky, target) {
  if (attack.melee) return meleeReach(nextBasicRange(self, attack));
  const range = attack.range * .98;
  return target && attack.windborne && sky?.condition === 'wind'
    ? windReach(sky, self, Math.atan2(target.y - self.y, target.x - self.x), range) : range;
}

// Pursuit must leave room to stop outside an uncovered tower. A wounded
// defender is enticing, but never a reason to dive alone. Pick from
// observations already filtered by the team's scouts.
export function contestLane(world, self, threats, attack, consider, plan) {
  const { pierce, health, pressure, bias, clearing } = plan;
  const role = self.role;
  const melee = attack.melee || self.ghostTimer > 0;
  const reach = attack.range * (melee ? .69 : .79);
  const hunter = role === 'assassin';
  const support = role === 'support';
  const archer = support && threats.allies.find(a => a.role === 'marksman' && a.dist < 540);
  for (const foe of threats.enemies) {
    if (foe.intangible || foe.dist > 1120) continue;
    const back = hunter && (foe.role === 'mage' || foe.role === 'marksman');
    const protect = archer && gap(archer, foe) < 330;
    const aid = (hunter || (role === 'mage' && !pressure)) &&
      threats.allies.some(a => a.dist < 1200 && gap(a, foe) < 430);
    const limit = protect ? 690 : aid ? (hunter ? 1100 : 900) : hunter ? 705 : role === 'marksman' ? 530 : 585;
    if (foe.dist > limit || (archer && !protect && gap(archer, foe) > 560)) continue;
    const clear = pierce || !lineBlockedByWalls(self.x, self.y, foe.x, foe.y, world.obstacles || []);
    if (!clear && !aid && !protect && foe.dist > 310) continue;
    if (!canTradeOutside(world, self, foe, reach)) continue;
    // A melee attacker and a unit routing past a ridge both run towards
    // the target. A clear ranged approach stops one stride inside reach.
    const step = clear ? Math.max(0, 1 - reach / Math.max(1, foe.dist)) : 1;
    const x = self.x + (foe.x - self.x) * step;
    const y = self.y + (foe.y - self.y) * step;
    const finish = foe.hpPct < .3;
    // A glimpse past a stone does not open a route wide enough to
    // walk into range. Keep clearing the file until a real shot opens.
    if (clearing && !melee && !aid && !protect && !finish) {
      if (!clear || (foe.dist > heroFiringRange(self, attack, world.weather, foe) &&
          lineBlockedByWalls(self.x, self.y, x, y, world.obstacles || [], HEAD_R + 6))) continue;
    }
    const score = 1370 + bias * .45 + (protect ? 190 : back ? 135 : aid ? 70 : 0)
      + (clear && !finish && shoreShot(world, self, foe, attack) ? 65 : 0)
      + (finish ? 180 : (1 - foe.hpPct) * 90) + (foe.frosted ? 60 : 0)
      - Math.max(0, foe.dist - reach) * .24 - (clear ? 0 : 80) - (health < .45 ? 130 : 0);
    const label = protect ? '保护射手' : finish ? '追击残敌' : back ? '切入后排' :
      aid && foe.dist > 580 ? '支援队友' : '迎击敌人';
    consider({ x, y, dist: Math.abs(step * foe.dist), kind: 'intercept', label, foe, inPosition: step <= .035 }, score);
  }
}
