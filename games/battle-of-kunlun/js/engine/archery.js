import { HEAD_R } from '../core/constants.js';
import { canSiegeFrom } from '../core/lanes.js';
import { rayCircleEntry } from '../core/math.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { damageMech } from './damage.js';
import { damageMinion } from './minions.js';
import { damageStructure } from './objectives.js';

// Test feet, not the tail of an animation. Find the first contact across
// all categories, even if one low-rate step passes through several bodies.
// The caller already clipped the travel distance against the terrain.
export function flyArcherArrow(world, arrow, step) {
  const { x, y, dirX, dirY, radius, ownerTeam, color } = arrow;
  let victim = null;
  let distance = Infinity;
  const consider = (unit, r) => {
    const along = rayCircleEntry(x, y, dirX, dirY, unit.x, unit.y, r + radius, step);
    if (along < distance) {
      victim = unit;
      distance = along;
    }
  };
  for (const hero of world.mechs) {
    if (hero.team !== ownerTeam && !isMechIntangible(hero)) consider(hero, HEAD_R);
  }
  for (const echo of world.decoys) {
    if ((echo.team ?? world.getOwnerTeam(echo.owner)) !== ownerTeam) consider(echo, HEAD_R);
  }
  for (const unit of world.minions) {
    if (unit.team !== ownerTeam && unit.alive) consider(unit, unit.r);
  }
  for (const building of world.structures) {
    if (building.team !== ownerTeam && !building.destroyed) consider(building, building.r);
  }

  const travel = victim ? distance : step;
  arrow.x += dirX * travel;
  arrow.y += dirY * travel;
  arrow.dist += travel;
  if (!victim) return null;

  if (victim.kind === 'minion') {
    damageMinion(world, victim, 25, ownerTeam);
  } else if (victim.kind === 'turret' || victim.kind === 'base') {
    // A missed shot at a defender may still clip the roof from the
    // jungle. Apply the same launch-footing rule as a deliberate siege.
    if (canSiegeFrom(victim, arrow.origin)) {
      damageStructure(world, victim, 56, null, { ownerTeam, empoweredSiege: arrow.empowered });
    }
  } else if (world.mechs.includes(victim)) {
    const result = damageMech(world, victim, arrow.dmg, null, '被弓兵射倒', {
      ownerTeam, dmgSource: 'env', fieldSource: 'minion', color,
    });
    if (result.blocked) return { blockedBy: victim };
  } else {
    world.destroyDecoy(world.decoys.indexOf(victim), color);
  }
  world.spawnBurst(arrow.x, arrow.y, color, 3, 1, { shape: 'spark' });
  return { blockedBy: null };
}
