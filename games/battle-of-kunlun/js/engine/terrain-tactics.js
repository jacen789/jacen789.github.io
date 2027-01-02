import { HEAD_R, HERO_ROSTER, SKILL_CONFIG, favorsWater } from '../core/constants.js';
import { lineBlockedByWalls, sightBlocked } from '../core/math.js';
import { isNight, windStride } from '../core/river-weather.js';
import { isOnWater, walkingStride, waterHaste } from '../core/water-surface.js';
import { shelterAhead } from './ai-perception.js';

// A bend is useful only on the way to a real assignment. Don't read
// attack cooldowns, paths or unobserved fields from the other side.
export function readGround(world, me, hero, plan, threats, retreat) {
  const goal = plan.target, foe = plan.nearestOpp;
  const g = threats.ground;
  const trading = goal?.kind === 'intercept';
  if (!goal || goal.home || plan.silent || plan.coverReason || plan.openGap ||
      threats.escaping || (goal.inPosition && !plan.kiting) ||
      (goal.campObj && goal.dist < 350) || goal.guardAngle != null ||
      goal.rejoining || (plan.waypoint && Math.hypot(plan.waypoint.x - me.x, plan.waypoint.y - me.y) < 190)) return;

  // Keep moving towards a visible fight. A strip of living cover on
  // the approach hides a close fighter until the first attack in reach.
  const approach = trading && !plan.kiting && goal.foe === foe && foe?.dist > 275 &&
    me.combatDelay < SKILL_CONFIG.outOfCombatDelay - SKILL_CONFIG.revealSeconds + .65;
  if (approach && !plan.blockedByWall && goal.dist > 136 && !plan.lanePressure) {
    const root = shelterAhead(world, me, threats.enemies, plan.desiredAngle);
    if (root) {
      const bearing = Math.atan2(root.y - me.y, root.x - me.x);
      if (!threats.structureHazards.some(s => s.hostileRange && (root.x - s.x) ** 2 + (root.y - s.y) ** 2 < (root.r + s.hostileRange) ** 2) &&
          Math.cos(bearing - plan.desiredAngle) > .87 &&
          Math.hypot(root.x - foe.x, root.y - foe.y) < foe.dist - 40) {
        plan.desiredAngle = bearing;
        plan.reason = '沿草接近';
        return;
      }
    }
  }

  const evade = retreat || plan.kiting;
  const rival = foe && HERO_ROSTER[foe.heroIdx];
  g.foe = evade && rival && foe.dist < 505 && !foe.intangible ? foe : null;
  g.seekWall = g.foe && !rival.basicWallPierce &&
    !lineBlockedByWalls(me.x, me.y, foe.x, foe.y, world.obstacles);
  g.returnFire = !!(g.seekWall && !retreat && hero.basicWallPierce && !hero.attack.melee);
  g.wrongBank = g.foe && rival.role === 'mage' ? favorsWater(rival.skill) : null;
  threats.ride = !plan.kiting && !plan.lanePressure && goal.dist > 245 && (retreat || plan.nearestOppDist > 335);
  g.swim = me.ownSkill === 'flood' && !(me.hasteTimer > 0);
  g.takeoff = !isNight(world.weather) && hero.skills[1].waterDashDist && me.skillCooldowns?.[1] < .75;
  g.shoot = !retreat && hero.skills[0].waterPierce && me.skillCooldowns?.[0] < .55 && foe &&
    !foe.intangible && foe.dist < hero.skills[0].range && lineBlockedByWalls(me.x, me.y, foe.x, foe.y, world.obstacles)
    ? foe : null;
  g.shotReach = g.shoot ? hero.skills[0].range * .9 : 0;
  g.active = !!(threats.ride || g.seekWall || g.wrongBank != null || g.takeoff || g.shoot);
  g.actor = me;
  g.walls = world.obstacles;
  g.reach = hero.attack.range;
}

// Compare two samples of the same ray. Lose time to sediment even if
// a fast patch lies beyond it. A single wet toe earns no speed bonus.
function pace(water, point, dx, dy, wind, g) {
  const stride = walkingStride(water, point, dx, dy, wind);
  return g?.swim && waterHaste(water, g.actor, point) ? stride * SKILL_CONFIG.hasteSpeedMult : stride;
}

export function groundValue(threats, foot, x, y, endX, endY, dx, dy, bearing) {
  const g = threats.ground?.active ? threats.ground : null, water = threats.water;
  let score = 0;
  foot.reason = '';
  foot.x = x;
  foot.y = y;
  if (threats.ride) {
    const wind = windStride(water.weather, foot, bearing);
    const start = pace(water, foot, dx, dy, wind, g);
    foot.x = endX;
    foot.y = endY;
    const gust = windStride(water.weather, foot, bearing);
    const end = pace(water, foot, dx, dy, gust, g);
    const speed = Math.min(start, end);
    if (speed > 1) {
      score += 168 * (speed - 1);
      foot.reason = speed <= Math.min(wind, gust) ? '顺风赶路' : '借水赶路';
    } else if (speed < 1) {
      score -= 128 * (Math.max(0, 1 - start) + Math.max(0, 1 - end));
      foot.reason = '绕开松土';
    }
  }
  if (!g?.active) return score;
  if (g.takeoff || g.wrongBank != null || g.shoot) {
    foot.x = x;
    foot.y = y;
    const wet = isOnWater(water, foot);
    foot.x = endX;
    foot.y = endY;
    if (wet === isOnWater(water, foot)) {
      if (wet && g.shoot && (g.shoot.x - x) ** 2 + (g.shoot.y - y) ** 2 < g.shotReach ** 2) {
        score += 44;
        foot.reason = '借水越墙';
      } else if (g.wrongBank != null) {
        if (g.wrongBank === wet) {
          score -= 34;
          foot.reason = wet ? '离水避击' : '入水避火';
        }
      } else if (g.takeoff && wet) {
        score += 19;
        foot.reason = '借水起飞';
      }
    }
  }
  // An ordinary ridge cuts both sight and fire. A low crest can stop
  // a flat shot while leaving a wall-piercing counterattack in range.
  if (g.seekWall) {
    const foe = g.foe, walls = g.walls;
    const dist = (x - foe.x) ** 2 + (y - foe.y) ** 2;
    if (dist > foe.dist ** 2 && lineBlockedByWalls(foe.x, foe.y, x, y, walls) &&
        lineBlockedByWalls(foe.x, foe.y, endX, endY, walls)) {
      const blind = sightBlocked(foe.x, foe.y, x, y, walls);
      const counter = !blind && g.returnFire && dist < (g.reach - HEAD_R) ** 2;
      score += counter ? 68 : blind ? 56 : 44;
      foot.reason = counter ? '隔岩还击' : '借山断追';
    }
  }
  return score;
}
