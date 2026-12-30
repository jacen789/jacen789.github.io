import { favorsWater, SKILL_CONFIG } from '../core/constants.js';
import { getMechTier } from '../core/roster.js';
import { isOnWater, naturalWater } from '../core/valley.js';

// A pursuit belongs to the beast actually struck. A dash into empty
// ground, a shield block or hitting the creep in front earns nothing.
function pursuit(attacker, target, at, basic, enhanced, tier, commit) {
  if (!basic && commit) {
    attacker.preyUntil ??= new WeakMap();
    attacker.preyUntil.set(target, at + 1.6);
  } else if (basic && enhanced && attacker.preyUntil?.get(target) >= at) {
    if (commit) attacker.preyUntil.delete(target);
    return 10 + .5 * tier;
  }
  return 0;
}

function roleDamage(world, attacker, target, amount, opts, ground, commit) {
  const basic = opts.dmgSource === 'basic';
  const tier = getMechTier(attacker).tier;
  // Growth here affects only heroes. Basic attacks already grow with
  // training, while skills have their own milestones every five levels.
  let power = amount * (1 + tier * (basic ? .0125 : .025));
  if (attacker.role === 'assassin') {
    power += pursuit(attacker, target, world.simTime, basic, opts.spellblade, tier, commit);
  } else if (attacker.role === 'marksman' && basic && opts.origin) {
    // Measure from the release point. A dash after firing cannot turn
    // a point-blank hit into a long shot.
    if (Math.hypot(target.x - opts.origin.x, target.y - opts.origin.y) >= 290) power *= 1.35;
  } else if (attacker.role === 'mage' && !basic) {
    const wet = isOnWater(world, target);
    const boosted = favorsWater(attacker.ownSkill) === wet;
    // Keep the opposite surface only if a temporary source or bank
    // changed these feet. Rain, the stone ford and the tide stay put.
    if (ground && wet !== naturalWater(world.weather, target.x, target.y)) {
      ground.wet = wet;
      ground.power = boosted ? power : power * 1.2;
    }
    if (boosted) power *= 1.2;
  }
  return power;
}

// Only the later projectiles of this fan share its falloff. Two spells
// arriving together, an ordinary attack or another enemy's fan do not.
export function heroDamage(world, attacker, target, amount, opts, ground = null, commit = true) {
  let power = roleDamage(world, attacker, target, amount, opts, ground, commit);
  if (opts.salvo) {
    const previous = opts.salvo.get(target.id) || 0;
    if (commit) opts.salvo.set(target.id, previous + 1);
    if (previous > 0) {
      // The channeled fan repeats automatically and can grow to seven
      // arrows. Keep the central shot strong without rewarding overlap.
      const scale = opts.sustained ? (previous === 1 ? .5 : previous === 2 ? .25 : .1)
        : previous === 1 ? .82 : .65;
      power *= scale;
      if (ground?.power) ground.power *= scale;
    }
  }
  return power;
}

// Compare *different* contributors before recording the current hit.
// Ordinary trades by one beast must not get slower as its rhythm rises.
export function softenFocus(world, target, attacker, power, commit = true) {
  const threshold = target.maxHp * SKILL_CONFIG.focusThreshold;
  const spent = target.focusDamage || 0;
  if (spent > 0 && target.recentDamageTimer > 0 && target._recentDamagers) {
    for (const [id, at] of target._recentDamagers) {
      if (id === attacker.id || world.simTime - at >= SKILL_CONFIG.burstWindow) continue;
      const excess = Math.max(0, power - Math.max(0, threshold - spent));
      power -= excess * (1 - SKILL_CONFIG.focusExcessMult);
      break;
    }
  }
  if (commit) target.focusDamage = Math.min(threshold, spent + power);
  return power;
}

// Every strong collision staggers. Only the existing warrior passive
// adds damage, and only on a direct blow to an enemy against rock.
export function wallAttacker(world, unit) {
  if (unit.wallImpact == null) return null;
  const caster = world.getMechById(unit.wallImpact);
  unit.wallImpact = null;
  return caster?.role === 'warrior' && caster.team !== unit.team ? caster : null;
}
