import { hiddenFrom } from './team-sight.js';
import { audience, watchingActor } from './director.js';

// Private, presentation only. Order by significance so the nearest soldier
// in a fan cannot drown out the hero behind it. No target or position travels.
export const IMPACT = Object.freeze({ WAVE: 1, HIT: 2, CUT: 3, CLEAR: 4, AID: 5, HEAVY: 6, BREACH: 7 });
export const IMPACT_SECONDS = .16;

export function witnessed(world, pilot, target) {
  return pilot && !pilot.dead && pilot.kind !== 'bot' && !world.cinema &&
    !hiddenFrom(world, target, pilot.team);
}

// A spectator can read the same damage, but never generates pilot input
// feedback, hit stop, or network impact words for the bot.
export function canShowHitNumber(world, attacker, target, contact) {
  if (!attacker) return false;
  if (!world.cinema) return contact && attacker.id === world.localMechId;
  return audience(world)?.automatic === false && watchingActor(world, attacker) &&
    !attacker.dead && !hiddenFrom(world, target, attacker.team);
}

function playImpact(world, pilot, kind) {
  pilot.impactAt = world.simTime;
  if (pilot.id === world.localMechId) world.pushSound?.('impact', kind);
}

export function markImpact(world, pilot, kind) {
  const previous = pilot.impactCode || 0;
  if (world.simTime - pilot.impactAt < .1 && kind <= (previous & 7)) return;
  pilot.impactCode = ((previous + 8) & 248) | kind;
  playImpact(world, pilot, kind);
}

export function activeImpact(world, pilot) {
  const age = world.simTime - pilot.impactAt;
  return age >= 0 && age < IMPACT_SECONDS ? pilot.impactCode : 0;
}

// Only the receiving seat gets this word. Low byte holds the strike meter
// and up to 1.24 s of cooldown. High byte is the last confirmed contact,
// including a five-bit sequence so two identical hits remain distinct.
export function pilotBeat(world, pilot) {
  if (pilot.dead) return 0;
  return (pilot.attackCombo & 3) | (pilot.spellbladeTimer > 0 ? 4 : 0) |
    (Math.min(31, Math.ceil(Math.max(0, pilot.attackCd || 0) * 25)) << 3) | (activeImpact(world, pilot) << 8);
}

export function readPilotBeat(world, pilot, word, established) {
  pilot.attackCombo = word & 3;
  pilot.spellbladeTimer = word & 4 ? 1 : 0;
  pilot.attackCd = ((word >> 3) & 31) / 25;
  const code = word >> 8;
  if (code && established && code !== pilot.impactCode) playImpact(world, pilot, code & 7);
  pilot.impactCode = code;
}
