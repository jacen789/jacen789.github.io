import { HEAD_R, STONE_SKIP_SPEED } from '../core/constants.js';
import { canSiegeFrom } from '../core/lanes.js';
import { rayCircleEntry } from '../core/math.js';
import { isOnWater, zoneContains } from '../core/valley.js';
import { isMechIntangible, shotEnd } from '../core/skill-targeting.js';
import { emitShockwave } from './world-vfx.js';
import { damageMech } from './damage.js';
import { damageMinion } from './minions.js';
import { bracedSiege } from '../core/siege.js';
import { damageStructure } from './objectives.js';

// Test feet, not the tail of an animation. Find the first contact across
// all categories, even if one low-rate step passes through several bodies.
// The caller already clipped the travel distance against the terrain.
function flyLaneStone(world, stone, step) {
  const { x, y, dirX, dirY, radius, ownerTeam, color } = stone;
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
  stone.x += dirX * travel;
  stone.y += dirY * travel;
  stone.dist += travel;
  if (!victim) return null;

  if (stone.skipped) world.onLaneStone?.('contact', stone, victim);
  let impact = color;
  if (victim.kind === 'minion') {
    damageMinion(world, victim, 12, ownerTeam);
  } else if (victim.kind === 'turret' || victim.kind === 'base') {
    // A missed shot at a defender may still clip the roof from the
    // jungle. Apply the same launch-footing rule as a deliberate siege.
    if (canSiegeFrom(victim, stone.origin)) {
      const braced = bracedSiege(world, victim, stone);
      const hit = damageStructure(world, victim, 39, null, { ownerTeam, empoweredSiege: stone.empowered || braced });
      if (braced && hit.dmg > 0) impact = '#ffd685';
    }
  } else if (world.mechs.includes(victim)) {
    const cause = stone.skipped ? '被举父的水漂击倒' : '被举父掷石击倒';
    const result = damageMech(world, victim, stone.dmg, null, cause, {
      ownerTeam, dmgSource: 'env', fieldSource: 'minion', color,
      minionStrike: stone.skipped ? 'skip' : 'throw',
    });
    if (world.practice?.firstStone === stone) {
      world.practice.stoneHit = { victim, blocked: result.blocked };
    }
    if (result.blocked) return { blockedBy: victim };
  } else {
    world.destroyDecoy(world.decoys.indexOf(victim), color);
  }
  world.spawnBurst(stone.x, stone.y, impact, 3, 1, { shape: 'shard' });
  return { blockedBy: null };
}

// Resolve whole segments. A slow frame may include both the water
// contact and a later interception. Each throw can damage one target.
export function advanceLaneStone(world, stone, dt) {
  for (;;) {
    if (stone.stopDist == null || stone.passMask !== world.openPasses) {
      stone.passMask = world.openPasses;
      const end = shotEnd(world, stone, stone.angle, stone.maxRange - stone.dist, stone.radius, false);
      stone.stopDist = stone.dist + end.dist;
      stone.hitsWall = end.hit;
    }
    const left = Math.max(0, stone.stopDist - stone.dist);
    const step = Math.min(left, stone.speed * dt);
    const contact = flyLaneStone(world, stone, step);
    if (contact) return contact;
    if (step < left) return null;
    if (stone.skipped || stone.hitsWall || stone.dist + .01 < stone.maxRange) {
      return { blockedBy: null };
    }
    // Read the surface on arrival. A raised bank catches the stone even
    // in rain. A miss on ordinary dry ground needs no extra effect.
    if (!isOnWater(world, stone)) {
      if (world.zones.some(z => z.kind === 'bank' && zoneContains(z, stone))) {
        emitShockwave(world, stone.x, stone.y, 31, '#ffe2a0', 'grit', { rot: 0 });
      }
      return { blockedBy: null };
    }
    emitShockwave(world, stone.x, stone.y, 37, '#b7fff6', 'skip');
    dt = Math.max(0, dt - step / stone.speed);
    world.onLaneStone?.('skip', stone);
    stone.skipped = true;
    stone.dist = 0;
    // The low throw trades air for water, never extra total reach.
    stone.maxRange = 102 + (stone.lowCast || 0);
    stone.speed = STONE_SKIP_SPEED;
    stone.stopDist = null;
    if (dt <= 1e-8) return null;
  }
}
