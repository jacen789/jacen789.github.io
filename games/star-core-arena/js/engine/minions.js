import { teamPalette } from '../core/roster.js';
import { ARENA_TURRETS, TEAM_BLUE, TEAM_RED } from '../core/constants.js';
import { lineBlockedByWalls } from '../core/math.js';
import { isMechIntangible } from '../core/skill-targeting.js';

export const MAX_MINIONS = 24;
export const WAVE_SECONDS = 16;
export const minionHealth = ranged => ranged ? 46 : 74;

export function resetLane(world) {
  world.minions = [];
  world.wave = 0;
  world.nextWave = 0;
}

function deployWave(world) {
  world.wave++;
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const tower = ARENA_TURRETS.find(s => s.team === team);
    const direction = team === TEAM_BLUE ? 1 : -1;
    // Mirror both files along the open diagonal, just beyond the allied turret.
    for (const offset of [-18, 18, 0]) {
      const ranged = offset === 0;
      const ahead = ranged ? 42 : 92;
      const hp = minionHealth(ranged);
      world.minions.push({
        serial: (world.wave * 6 + team * 3 + 1 + offset / 18) & 65535,
        kind: 'minion', id: `wave_${world.wave}_${team}_${offset}`, team, ranged,
        x: tower.x + direction * (ahead + offset), y: tower.y + direction * (offset - ahead),
        r: ranged ? 14 : 17, hp, maxHp: hp, alive: true, cooldown: 0, flash: 0,
        dirX: direction * Math.SQRT1_2, dirY: -direction * Math.SQRT1_2, lastSpeed: 0,
      });
    }
  }
}

export function damageMinion(world, unit, amount, team) {
  if (!unit.alive || unit.team === team || !(amount > 0)) return 0;
  const dmg = Math.min(unit.hp, Math.max(1, Math.round(amount)));
  unit.hp -= dmg;
  unit.alive = unit.hp > 0;
  if (!unit.alive) world.spawnBurst?.(unit.x, unit.y, teamPalette(unit.team, world.getLocalMech?.()?.team).color, 7, 1);
  return dmg;
}

export function nearestMinion(world, caster, range) {
  let nearest = null;
  for (const unit of world.minions || []) {
    if (!unit.alive || unit.team === caster.team) continue;
    const gap = Math.hypot(unit.x - caster.x, unit.y - caster.y);
    if (gap > range || lineBlockedByWalls(caster.x, caster.y, unit.x, unit.y, world.obstacles || [])) continue;
    nearest = unit;
    range = gap;
  }
  return nearest;
}

function acquire(world, unit) {
  const range = unit.ranged ? 202 : 57;
  const enemy = nearestMinion(world, unit, range);
  if (enemy) return enemy;
  for (const mech of world.mechs) {
    if (mech.team === unit.team || isMechIntangible(mech) || world.isMechStealthedFrom?.(mech, unit.team)) continue;
    if (Math.hypot(unit.x - mech.x, unit.y - mech.y) <= range &&
        !lineBlockedByWalls(unit.x, unit.y, mech.x, mech.y, world.obstacles)) return mech;
  }
  return world.structures.find(s => s.team !== unit.team && !s.destroyed &&
    Math.hypot(unit.x - s.x, unit.y - s.y) <= range + s.r);
}

// Resolve attacks from the same frame together. A symmetric wave cannot win
// just because its team is iterated first. Only the host advances this clock.
export function stepLane(world, dt, damageMech, damageStructure) {
  if (world.simTime >= world.nextWave && world.minions.length <= MAX_MINIONS - 6) {
    deployWave(world);
    world.nextWave = world.simTime + WAVE_SECONDS;
  }
  const shots = [];
  for (const unit of world.minions) {
    if (!unit.alive) continue;
    unit.cooldown -= dt;
    unit.flash = Math.max(0, unit.flash - dt);
    const target = acquire(world, unit);
    unit.lastSpeed = target ? 0 : 106;
    if (!target) {
      unit.x += unit.dirX * unit.lastSpeed * dt;
      unit.y += unit.dirY * unit.lastSpeed * dt;
    } else if (unit.cooldown <= 0) {
      unit.cooldown = unit.ranged ? 1.25 : .95;
      unit.flash = .19;
      unit.hitX = target.x;
      unit.hitY = target.y;
      shots.push({ unit, target });
    }
  }
  for (const { unit, target } of shots) {
    const damage = unit.ranged ? 13 : 9;
    if (target.kind === 'minion') damageMinion(world, target, damage, unit.team);
    else if (target.kind === 'base' || target.kind === 'turret') {
      damageStructure(world, target, damage, null, { ownerTeam: unit.team });
    } else if (!target.dead) {
      damageMech(world, target, unit.ranged ? 5 : 3, null, '被中路小兵击倒', { ownerTeam: unit.team, dmgSource: 'env' });
    }
    if (world.state !== 'playing') return;
  }
  if (world.minions.some(unit => !unit.alive)) world.minions = world.minions.filter(unit => unit.alive);
}
