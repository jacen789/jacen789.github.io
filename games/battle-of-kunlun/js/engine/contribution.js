import { SKILL_CONFIG } from '../core/constants.js';

// A hero may have injured the victim and healed multiple participants.
// Resolve all sources before scoring, so the same assist only pays once.
export function contributors(world, team, killer, attackers) {
  const cutoff = (world.simTime || 0) - SKILL_CONFIG.assistWindowSec;
  const helpers = new Set();
  for (const ally of world.mechs) {
    if (ally?.team !== team || !ally.recentHealers) continue;
    if (ally !== killer && !(attackers?.get(ally.id) >= cutoff)) continue;
    for (const [id, time] of ally.recentHealers) if (time >= cutoff) helpers.add(id);
  }
  return { helpers, attackers, cutoff };
}

// The live unit, its respawn slot and the human seat outlive one
// another in different ways. Keep the three ledgers in sync.
export function creditObjective(world, actor, key, amount = 1) {
  const slot = world.getHeroStat?.(actor.team, actor.heroIdx);
  const seat = actor.playerId >= 0 && world.duelStats?.[actor.playerId];
  for (const target of [actor, slot, seat]) {
    if (target) target[key] = (target[key] || 0) + amount;
  }
}

export function creditBoss(world, camp, team, killer) {
  const { helpers, attackers, cutoff } = contributors(world, team, killer, camp.hunters);
  for (const ally of world.mechs) {
    if (ally.team !== team || ally.dead) continue;
    if (ally === killer || attackers?.get(ally.id) >= cutoff || helpers.has(ally.id)) {
      creditObjective(world, ally, 'bossClaims');
    }
  }
  camp.hunters?.clear();
}
