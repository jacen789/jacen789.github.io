import { strikeLight } from '../core/world-reactions.js';
import { waterEchoReach } from '../core/river-weather.js';
import { recordNote } from '../core/battle-log.js';
import { SKILL_CONFIG } from '../core/constants.js';
import { hiddenFrom } from '../core/team-sight.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { hasWaterPath, isOnWater } from '../core/valley.js';
import { damageMech } from './combat.js';
import { emitShockwave } from './world-vfx.js';

const echo = SKILL_CONFIG.waterEcho;

// A trial reports the actual last trace, not the current bank or
// the caster's animation. A later flood cannot relabel a missed strike.
function recordTrace(world, outcome, damage = 0) {
  const sky = world.practice?.weather;
  if (sky) {
    sky.outcome = outcome;
    sky.echoDamage = damage;
    sky.until = world.simTime + 2.5;
  }
}

// Attribute an early block only if removing the actual shoal restores
// the source, reach and uninterrupted water. A dry day is not a parry.
function traceFirstBeat(world, beat) {
  const lesson = world.practice;
  if (!lesson?.weather || !beat.struck.has(lesson.camp.id)) return;
  const fish = lesson.camp;
  const bird = world.mechs.find(m => m.team !== beat.team);
  if (world.hasSight(beat.team, fish) === false || !bird || hiddenFrom(world, bird, beat.team)) return;
  if (lesson.weather.defending && world.zones.some(z => z.kind === 'bank') &&
      !beat.struck.has(bird.id) && !isMechIntangible(bird) &&
      Math.hypot(bird.x - fish.x, bird.y - fish.y) <= waterEchoReach(world.weather) &&
      !hasWaterPath(world, fish, bird)) {
    const unblocked = Object.create(world);
    unblocked.zones = world.zones.filter(z => z.kind !== 'bank');
    if (hasWaterPath(unblocked, fish, bird)) return recordTrace(world, 'blocked');
  }
  recordTrace(world, 'single');
}

// One pending footprint per caster. A second drumbeat still deals its
// normal damage but cannot flood the same crossing with warnings.
export function startThunder(world, owner, team, x, y, radius) {
  if (world.groundMarks?.some(mark => mark.owner === owner)) return null;
  const beat = { owner, team, x, y, radius, sources: [], struck: new Set() };
  strikeLight(world, beat);
  return beat;
}

export function recordThunderHit(world, beat, target, result) {
  if (!beat) return;
  beat.struck.add(target.id);
  if (!(result?.dmg > 0) || !isOnWater(world, target)) return;
  // A blow to an unseen unit must never disclose its position to the caster.
  if (world.hasSight?.(beat.team, target) === false) return;
  beat.sources.push({ x: target.x, y: target.y });
}

export function carryThunder(world, beat) {
  if (!beat || world.state !== 'playing') return;
  if (world.practice?.weather) traceFirstBeat(world, beat);
  if (!beat.sources.length) return;
  const { owner, team, struck } = beat;
  let closest = Infinity, point, source;
  for (const enemy of world.mechs) {
    if (enemy.team === team || struck.has(enemy.id) || isMechIntangible(enemy) ||
        Math.hypot(enemy.x - beat.x, enemy.y - beat.y) <= beat.radius ||
        hiddenFrom(world, enemy, team) || !isOnWater(world, enemy)) continue;
    for (const start of beat.sources) {
      const gap = (enemy.x - start.x) ** 2 + (enemy.y - start.y) ** 2;
      if (gap > waterEchoReach(world.weather) ** 2 || gap >= closest || !hasWaterPath(world, start, enemy)) continue;
      closest = gap;
      point = enemy;
      source = start;
    }
  }
  if (!point) return;
  // Never follow a moving victim. A sidestep can leave the mark empty,
  // and a different defender can choose to intercept on the same spot.
  world.groundMarks.push({
    x: point.x, y: point.y, source, owner, team, struck,
    life: echo.windup, radius: echo.radius,
  });
}

// Only new ground matters. Drying land *behind* the crest has no effect.
// On a large step find the shore where it stopped, not the far endpoint.
export function advanceThunder(world, mark, dt) {
  const sample = t => ({
    x: mark.source.x + (mark.x - mark.source.x) * t,
    y: mark.source.y + (mark.y - mark.source.y) * t,
  });
  let from = 1 - mark.life / echo.windup;
  let to = Math.min(1, from + dt / echo.windup);
  const start = sample(from);
  if (hasWaterPath(world, start, sample(to))) return true;
  for (let i = 0; i < 7; i++) {
    const mid = (from + to) / 2;
    if (hasWaterPath(world, start, sample(mid))) from = mid;
    else to = mid;
  }
  const edge = sample(from);
  recordTrace(world, 'cut');
  emitShockwave(world, edge.x, edge.y, 33, '#9ce5ed', 'fizzle', { team: mark.team });
  return false;
}

export function landThunder(world, mark) {
  strikeLight(world, mark);
  const { owner, team, x, y, radius, struck } = mark;
  let nearest = Infinity, target;
  for (const unit of world.mechs) {
    if (unit.team === team || struck.has(unit.id) || isMechIntangible(unit)) continue;
    const gap = (unit.x - x) ** 2 + (unit.y - y) ** 2;
    if (gap > radius ** 2 || gap >= nearest || !hasWaterPath(world, mark, unit)) continue;
    nearest = gap;
    target = unit;
  }
  const color = '#a1e8ff';
  emitShockwave(world, x, y, radius, color, 'spark', { team });
  if (!target) return recordTrace(world, 'empty');
  const hit = damageMech(world, target, echo.dmg, owner, '被水中余雷击倒', {
    color, ownerTeam: team, mode: 'cut', shieldLabel: '护盾挡住余雷',
  });
  recordTrace(world, hit.dmg ? 'hit' : 'guard', hit.dmg);
  if (hit.dmg) recordNote(world, world.getMechById(owner), 'echo', target);
  if (hit.dmg && world.practice && (world.practice.weather || owner === world.localMechId)) {
    world.practice.echoHits = (world.practice.echoHits || 0) + 1;
  }
  if (!hit.dmg || hit.killed || world.state !== 'playing') return;
  target.voltStunTimer = Math.max(target.voltStunTimer || 0, echo.slow);
}
