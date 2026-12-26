import { HERO_ROSTER } from '../core/constants.js';
import { lanePoint, laneProjection, onTowerRoad } from '../core/lanes.js';
import { lineBlockedByWalls } from '../core/math.js';
import { canTradeOutside, towerCover } from '../core/siege.js';
import { frontTower } from '../core/battle-guide.js';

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
    gap(m, soldier) < HERO_ROSTER[m.heroIdx].attack.range &&
    !lineBlockedByWalls(m.x, m.y, soldier.x, soldier.y, world.obstacles || []));
}

export function lanePressure(world, self, lane) {
  return world.minions?.some(m => m.alive && m.team !== self.team && m.lane === lane &&
    gap(self, m) < 640 && world.hasSight?.(self.team, m) !== false);
}

// Reach the head of a friendly wave, rather than pacing at a closed gate.
// Don't leave a tower just as the screen of soldiers is about to arrive.
export function meetWave(world, self, tower, distance, consider) {
  if (distance > tower.attackRange + 265 || towerCover(world, tower)) return;
  const { lane } = tower;
  let front = -Infinity;
  for (const m of world.minions || []) {
    if (!m.alive || m.team !== self.team || m.lane !== lane || gap(m, tower) > 1420) continue;
    front = Math.max(front, laneProjection(m, lane, self.team).along);
  }
  if (!Number.isFinite(front)) return;
  const edge = laneProjection(tower, lane, self.team).along - tower.attackRange;
  if (front > edge - 360) return;
  const point = lanePoint(lane, self.team, front + 160);
  if (gap(self, point) <= 130) return;
  consider({ ...point, dist: gap(self, point), kind: 'escort', label: '接应兵线' }, 1190);
}

export function supportShooter(world, self, allies, consider) {
  const ally = allies.find(a => a.role === 'marksman' && a.hpPct > .32 && a.dist < 1080);
  if (!ally || ally.dist <= 235 || !canTradeOutside(world, self, ally, 160)) return;
  consider({ x: ally.x, y: ally.y, dist: ally.dist, kind: 'escort', label: '跟护射手' },
    ally.hpPct < .6 ? 1370 : 1150);
}

// Pursuit must leave room to stop outside an uncovered tower. A wounded
// defender is enticing, but never a reason to dive alone. Pick from
// observations already filtered by the team's scouts.
export function contestLane(world, self, threats, attack, pierce, health, pressure, bias, consider) {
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
    const step = clear ? 1 - reach / Math.max(1, foe.dist) : 1;
    const x = self.x + (foe.x - self.x) * step;
    const y = self.y + (foe.y - self.y) * step;
    const finish = foe.hpPct < .3;
    const score = 1370 + bias * .45 + (protect ? 190 : back ? 135 : aid ? 70 : 0)
      + (finish ? 180 : (1 - foe.hpPct) * 90) + (foe.frosted ? 60 : 0)
      - Math.max(0, foe.dist - reach) * .24 - (clear ? 0 : 80) - (health < .45 ? 130 : 0);
    const label = protect ? '保护射手' : finish ? '追击残敌' : back ? '切入后排' :
      aid && foe.dist > 580 ? '支援队友' : '迎击敌人';
    consider({ x, y, dist: Math.abs(step * foe.dist), kind: 'intercept', label, foe }, score);
  }
}
