import { HEAD_R } from '../core/constants.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { holdsGround } from '../core/valley.js';
import { lineBlockedByWalls } from '../core/math.js';
import { alertRadius, BOSS_ROAM_RADIUS, inWildStrike, WILD_IMPACT_SECONDS, WILD_STRIKES } from '../core/wild-strike.js';
import { damageMech } from './damage.js';
import { damageMinion } from './minions.js';

function seen(world, camp, hero) {
  return !isMechIntangible(hero) && !world.isMechStealthedFrom?.(hero, -1) &&
    !lineBlockedByWalls(camp.x, camp.y, hero.x, hero.y, world.obstacles);
}

// Keep an intruder until it leaves the territory. A shot from outside
// earns a brief reply, never permission to drag a camp down the lane.
export function watchTerritory(world, camp, offset) {
  const leash = camp.leashDist;
  if (offset > leash) camp.returning = true;
  if (camp.returning) {
    if (offset > .25) return null;
    camp.returning = false;
    // A forced reset can leave the hero pressed to the returning animal.
    // Let them step away; a new attack ends this grace immediately.
    camp.settleTimer = 2.6;
  }
  if (camp.settleTimer > 0) return null;
  const current = camp.aggroTargetId && world.getMechById?.(camp.aggroTargetId);
  if (current) {
    const range = camp.combatDelay > 0 && camp.replyRadius ? camp.replyRadius : leash;
    if (Math.hypot(current.x - camp.homeX, current.y - camp.homeY) <= range && seen(world, camp, current)) {
      return current;
    }
  }
  let nearest = null;
  let best = alertRadius(camp) ** 2;
  for (const hero of world.mechs || []) {
    const d = (hero.x - camp.homeX) ** 2 + (hero.y - camp.homeY) ** 2;
    if (d >= best || !seen(world, camp, hero)) continue;
    nearest = hero;
    best = d;
  }
  return nearest;
}

function blocked(world, camp, x, y) {
  const overlaps = (body, r) =>
    (body.x - x) ** 2 + (body.y - y) ** 2 < (r + camp.r) ** 2;
  for (const hero of world.mechs || []) if (holdsGround(hero) && overlaps(hero, HEAD_R)) return true;
  for (const other of world.neutrals) if (other !== camp && other.alive && overlaps(other, other.r)) return true;
  for (const tower of world.structures || []) if (!tower.destroyed && overlaps(tower, tower.r)) return true;
  return lineBlockedByWalls(camp.x, camp.y, x, y, world.obstacles, camp.r - .01) ||
    lineBlockedByWalls(camp.homeX, camp.homeY, x, y, world.obstacles, camp.r - .01);
}

function approach(world, camp, target, dt, skill) {
  const dx = target.x - camp.x, dy = target.y - camp.y;
  const gap = Math.hypot(dx, dy);
  const step = Math.min(skill.speed * dt, gap - skill.reach);
  if (step <= .01) return false;
  const x = camp.x + dx * step / gap, y = camp.y + dy * step / gap;
  const limit = camp.isBoss ? BOSS_ROAM_RADIUS : 92;
  if (Math.hypot(x - camp.homeX, y - camp.homeY) > limit || blocked(world, camp, x, y)) return false;
  camp.x = x;
  camp.y = y;
  camp.chasing = true;
  return true;
}

// One footprint per animal. Lure the attack, then leave the impact
// point. Even a miss changes the ground for both teams. The larger
// shallow edge is harmless and persists when the animal is defeated.
export function wildFootprint(kind, originCamp, { x, y }) {
  const skill = WILD_STRIKES[kind];
  return {
    team: -1, originCamp, artId: kind, kind: skill.field, x, y,
    radius: skill.groundRadius, delay: 0, life: skill.duration, maxLife: skill.duration,
  };
}

function changeBank(world, camp) {
  const { x, y } = camp.strike;
  if (lineBlockedByWalls(camp.x, camp.y, x, y, world.obstacles)) return;
  const ground = wildFootprint(camp.kind, camp.id, camp.strike);
  const index = world.zones.findIndex(z => z.originCamp === camp.id);
  if (index < 0) world.zones.push(ground);
  else world.zones[index] = ground;
}

function release(world, camp) {
  const skill = WILD_STRIKES[camp.kind];
  if (skill.field) changeBank(world, camp);
  const hits = unit => inWildStrike(camp, unit) &&
    !lineBlockedByWalls(camp.x, camp.y, unit.x, unit.y, world.obstacles);
  // Capture all contacts first. A shield can kill or displace the
  // attacker in the middle of the damage loop, after it has struck.
  const heroes = world.mechs.filter(m => !isMechIntangible(m) && hits(m));
  for (const unit of world.minions || []) {
    if (unit.alive && hits(unit)) damageMinion(world, unit, camp.atkDmg, -1);
  }
  for (const hero of heroes) {
    damageMech(world, hero, camp.atkDmg, null, `遭 ${camp.name} 击倒`, {
      ignoreBurstCap: true, dmgSource: 'env', fieldSource: 'wild', campKind: camp.kind, color: camp.color,
    });
  }
}

export function advanceStrike(world, camp, dt) {
  const shot = camp.strike;
  const armed = shot.remaining > 0;
  shot.remaining -= dt;
  if (armed && shot.remaining <= 1e-8) {
    shot.remaining = Math.min(0, shot.remaining);
    release(world, camp);
  }
  if (shot.remaining <= -WILD_IMPACT_SECONDS) camp.strike = null;
}

export function engage(world, camp, target, dt) {
  const skill = WILD_STRIKES[camp.kind];
  if (approach(world, camp, target, dt, skill)) return;
  if (camp.atkCd > 0) return;
  camp.strike = { x: target.x, y: target.y, remaining: skill.windup };
  camp.atkCd = camp.atkInterval;
}
