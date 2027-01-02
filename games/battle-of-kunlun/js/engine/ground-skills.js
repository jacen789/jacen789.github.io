import { waterLoss } from '../core/water-surface.js';
import { advanceThunder, landThunder } from './thunder.js';
import { pointToSegmentDistSq } from '../core/math.js';
import { getMechTier } from '../core/roster.js';
import { currentEnd, isMechIntangible } from '../core/skill-targeting.js';
import { damageMech, delayCasterCd } from './combat.js';
import { damageFieldTarget, damageStructure, fieldTargets } from './objectives.js';
import { slowMinion } from './minions.js';
import { emitShockwave } from './world-vfx.js';

// The two ground attacks share a swept front. The eagle drops vertically,
// so both ends of its damage segment are the same. The dragon's wake stays
// wet, but only its moving crest can hurt a unit.
function strike(world, cast, x, y, endX, endY) {
  const { skill, owner, team, radius, hits } = cast;
  const touches = (unit, pad = 0) => {
    if (hits?.has(unit.id) || pointToSegmentDistSq(unit.x, unit.y, x, y, endX, endY) > (radius + pad) ** 2) return false;
    hits?.add(unit.id);
    return true;
  };
  for (const unit of world.mechs) {
    if (unit.team === team || isMechIntangible(unit) || !touches(unit)) continue;
    const hit = damageMech(world, unit, skill.dmg, owner, '被' + skill.name + '击倒', {
      ownerTeam: team, color: skill.color, mode: 'cut', feat: skill.kind === 'hunting_cry' ? 'talon' : null,
    });
    if (world.state !== 'playing') return;
    if (!hit.dmg || hit.killed) continue;
    unit.voltStunTimer = Math.max(unit.voltStunTimer || 0, skill.slowDur);
    if (skill.drainCd) delayCasterCd(unit, skill.drainCd);
  }
  for (const tower of world.structures) {
    if (tower.destroyed || tower.team === team || !touches(tower, tower.r)) continue;
    damageStructure(world, tower, skill.dmg, owner, { ownerTeam: team, origin: cast.origin });
    if (world.state !== 'playing') return;
  }
  for (const unit of fieldTargets(world, team)) {
    if (unit.alive && touches(unit, unit.r)) {
      damageFieldTarget(world, unit, skill.dmg, owner, { ownerTeam: team });
      if (unit.alive && skill.slowDur) slowMinion(unit, skill.slowDur);
    }
  }
}

export function openStream(world, caster, skill, angle) {
  const range = Math.round(skill.range * getMechTier(caster).scale);
  const end = currentEnd(world, caster, angle, range);
  const { x, y, team } = caster;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  // While the first wake still holds rain, a second cast can branch off.
  // Recutting the same channel renews it without adding a second front.
  let first = -1, count = 0;
  for (let i = 0; i < world.streams.length; i++) {
    const s = world.streams[i];
    if (s.owner !== caster.id) continue;
    if (Math.hypot(x - s.x1, y - s.y1) <= skill.radius * .5 && s.dx * dx + s.dy * dy > .995) {
      world.streams.splice(i, 1);
      count = 0;
      break;
    }
    if (first < 0) first = i;
    count++;
  }
  if (count >= 2) world.streams.splice(first, 1);
  world.streams.push({
    origin: { x, y },
    x1: x, y1: y, x2: x, y2: y, dx, dy,
    skill, owner: caster.id, team, radius: skill.radius, life: skill.duration,
    remaining: end.dist, hits: new Set(),
  });
}

export function markPrey(world, caster, skill, target) {
  if (!target) return;
  // Copy a point, never a target reference. Even the original prey can dodge.
  world.groundMarks = world.groundMarks.filter(d => d.owner !== caster.id);
  world.groundMarks.push({
    origin: { x: caster.x, y: caster.y },
    x: target.x, y: target.y, radius: skill.radius, team: caster.team,
    owner: caster.id, life: skill.windup, skill,
  });
}

export function stepGroundSkills(world, dt) {
  for (let i = world.streams.length - 1; i >= 0; i--) {
    const stream = world.streams[i];
    const { skill, x2, y2 } = stream;
    // A placed training channel can have no caster or attack origin.
    const source = stream.origin ??= { x: stream.x1, y: stream.y1 };
    stream.life -= waterLoss(world, source, dt);
    if (stream.life <= 1e-8) {
      world.streams.splice(i, 1);
    } else if (stream.remaining > 0) {
      const step = Math.min(stream.remaining, skill.speed * dt);
      stream.remaining -= step;
      stream.x2 += step * stream.dx;
      stream.y2 += step * stream.dy;
      strike(world, stream, x2, y2, stream.x2, stream.y2);
      if (world.state !== 'playing') return;
      if (stream.remaining === 0) emitShockwave(world, stream.x2, stream.y2, stream.radius, skill.color, 'tide', { team: stream.team });
    }
  }
  for (let i = world.groundMarks.length - 1; i >= 0; i--) {
    const mark = world.groundMarks[i];
    if (mark.source && !advanceThunder(world, mark, dt)) {
      world.groundMarks.splice(i, 1);
      continue;
    }
    mark.life -= dt;
    if (mark.life > 1e-8) continue;
    world.groundMarks.splice(i, 1);
    if (mark.source) {
      landThunder(world, mark);
      if (world.state !== 'playing') return;
      continue;
    }
    const { x, y, radius, skill } = mark;
    emitShockwave(world, x, y, radius, skill.color, 'talon', { team: mark.team });
    strike(world, mark, x, y, x, y);
    if (world.state !== 'playing') return;
  }
}
