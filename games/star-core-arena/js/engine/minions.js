import { ledByFang } from '../core/battle-guide.js';
import { growMech } from './progression.js';
import { teamPalette } from '../core/roster.js';
import { ARENA_TURRETS, LANES, MINION_STRIKE_SECONDS, TEAM_BLUE, TEAM_RED } from '../core/constants.js';
import { lanePoint, laneProjection } from '../core/lanes.js';
import { attackCountdown, lineBlockedByWalls } from '../core/math.js';
import { isMechIntangible } from '../core/skill-targeting.js';

const WAVE_SIZE = LANES.length * 6;
export const MAX_MINIONS = WAVE_SIZE * 4;
export const WAVE_SECONDS = 12;
export const minionHealth = ranged => ranged ? 80 : 146;

export function resetLane(world) {
  world.minions = [];
  world.wave = 0;
  world.nextWave = 0;
}

const MARCH_SPEED = 148;
const towerProgress = new Map(ARENA_TURRETS.map(s => [s.id, laneProjection(s, s.lane, s.team).along]));

function deployAt(world, unit, along) {
  let across = unit.file * 42;
  for (const s of world.structures) {
    if (s.lane !== unit.lane || s.team !== unit.team || s.destroyed) continue;
    const delta = Math.abs(along - towerProgress.get(s.id));
    const clearance = s.r + unit.r + 9;
    if (delta > clearance * 2.5) continue;
    const bend = Math.min(1, (2.5 * clearance - delta) / (1.5 * clearance));
    across += ((unit.file || 1) * clearance - across) * bend;
  }
  const { x, y } = lanePoint(unit.lane, unit.team, along, across);
  const distance = Math.hypot(x - unit.x, y - unit.y);
  if (distance > 0) {
    unit.dirX = (x - unit.x) / distance;
    unit.dirY = (y - unit.y) / distance;
  }
  unit.along = along;
  unit.x = x;
  unit.y = y;
}

export function deployFormation(world, team, lead, lane = 'mid') {
  for (const file of [-1, 1, 0]) {
    const ranged = file === 0;
    const hp = minionHealth(ranged);
    const serial = (world.wave * WAVE_SIZE + LANES.indexOf(lane) * 6 + team * 3 + 1 + file) & 65535;
    const unit = {
      serial, kind: 'minion', id: 'wave_' + serial, team, lane, ranged, file,
      r: ranged ? 15 : 19, hp, maxHp: hp, alive: true, cooldown: 0, flash: 0,
      lastSpeed: 0,
    };
    deployAt(world, unit, lead - (ranged ? 108 : 0));
    world.minions.push(unit);
  }
}

export function deployWave(world) {
  world.wave++;
  world.nextWave = world.simTime + WAVE_SECONDS;
  for (const lane of LANES) for (const team of [TEAM_BLUE, TEAM_RED]) {
    const outer = ARENA_TURRETS.find(s => s.team === team && s.lane === lane && s.role === 'outer');
    const lead = world.wave === 1 ? towerProgress.get(outer.id) + 236 : 212;
    deployFormation(world, team, lead, lane);
  }
}

export function damageMinion(world, unit, amount, team, attacker = null) {
  if (!unit.alive || unit.team === team || !(amount > 0)) return 0;
  const dmg = Math.min(unit.hp, Math.max(1, Math.round(amount)));
  unit.hp -= dmg;
  unit.alive = unit.hp > 0;
  if (!unit.alive) {
    world.spawnBurst?.(unit.x, unit.y, teamPalette(unit.team, world.getLocalMech?.()?.team).color, 7, 1);
    // Allies in lane share experience, even on a last hit from a troop or tower.
    for (const ally of world.mechs || []) {
      if (ally.team !== team || ally.dead) continue;
      if (ally === attacker || Math.hypot(ally.x - unit.x, ally.y - unit.y) <= 440) {
        growMech(world, ally, ally === attacker ? 2 : 1);
      }
    }
  }
  return dmg;
}

export function nearestMinion(world, caster, range) {
  let nearest = null;
  let best = range * range;
  for (const unit of world.minions || []) {
    if (!unit.alive || unit.team === caster.team) continue;
    const gap = (unit.x - caster.x) ** 2 + (unit.y - caster.y) ** 2;
    if (gap > best + 1e-8 || lineBlockedByWalls(caster.x, caster.y, unit.x, unit.y, world.obstacles || [])) continue;
    nearest = unit;
    best = gap;
  }
  return nearest;
}

function acquire(world, unit) {
  const range = unit.ranged ? 184 : 69;
  // Archers keep shooting the building while the shield bearers engage its
  // defenders. Their firing distance keeps them inside the actual tower ring.
  const structure = world.structures.find(s => s.team !== unit.team && !s.destroyed &&
    (unit.x - s.x) ** 2 + (unit.y - s.y) ** 2 <= (range + s.r) ** 2);
  if (structure && unit.ranged) return structure;
  const enemy = nearestMinion(world, unit, range);
  if (enemy) return enemy;
  if (structure) return structure;
  for (const mech of world.mechs) {
    if (mech.team === unit.team || isMechIntangible(mech) || world.isMechStealthedFrom?.(mech, unit.team)) continue;
    if ((unit.x - mech.x) ** 2 + (unit.y - mech.y) ** 2 <= range * range &&
        !lineBlockedByWalls(unit.x, unit.y, mech.x, mech.y, world.obstacles)) return mech;
  }
  return null;
}

// Resolve attacks from the same frame together. A symmetric wave cannot win
// just because its team is iterated first. Only the host advances this clock.
export function stepLane(world, dt, damageMech, damageStructure) {
  if (world.simTime >= world.nextWave && world.minions.length <= MAX_MINIONS - WAVE_SIZE) {
    deployWave(world);
  }
  const shots = [];
  const marching = [];
  for (const unit of world.minions) {
    if (!unit.alive) continue;
    const nextAttack = attackCountdown(unit.cooldown, dt);
    unit.cooldown = Math.max(0, nextAttack);
    unit.flash = Math.max(0, unit.flash - dt);
    const target = acquire(world, unit);
    unit.lastSpeed = target ? 0 : MARCH_SPEED;
    if (!target) {
      marching.push(unit);
    } else if (unit.cooldown <= 0) {
      unit.cooldown = Math.max(0, (unit.ranged ? 1.25 : .95) + nextAttack);
      unit.flash = MINION_STRIKE_SECONDS;
      unit.hitX = target.x;
      unit.hitY = target.y;
      shots.push({ unit, target });
    }
  }
  for (const unit of marching) {
    deployAt(world, unit, unit.along + unit.lastSpeed * dt);
  }
  for (const { unit, target } of shots) {
    const damage = unit.ranged ? 25 : 16;
    if (target.kind === 'minion') damageMinion(world, target, damage, unit.team);
    else if (target.kind === 'base' || target.kind === 'turret') {
      damageStructure(world, target, unit.ranged ? 56 : 15, null, {
        ownerTeam: unit.team, empoweredSiege: ledByFang(unit, world.mechs),
      });
    } else if (!target.dead) {
      damageMech(world, target, unit.ranged ? 5 : 3, null, '被小兵击倒', { ownerTeam: unit.team, dmgSource: 'env' });
    }
    if (world.state !== 'playing') return;
  }
  if (world.minions.some(unit => !unit.alive)) world.minions = world.minions.filter(unit => unit.alive);
}
