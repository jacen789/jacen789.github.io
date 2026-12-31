import { audience } from '../core/director.js';

export const CAST_GAP = 1.45;
export const CAST_WINDOW = 3.6;

// The screening's information strip follows the camera. Neither a normal
// death camera nor an autopilot grants access to another pilot's inputs.
export function watchingActor(world, actor) {
  return world._camAlly != null && audience(world)
    ? actor.heroIdx === world._camAlly : actor.id === world.localMechId;
}

// The same commit point drives a player's practice attempt and an
// observer's short log. A plan, buffered input or cooldown is not a cast.
export function recordCast(world, actor, slot) {
  if (world.practice) {
    world.practice.attempt?.record(world, actor, slot);
    return;
  }
  if (!world.aiEnabled || world.duelMode || !watchingActor(world, actor)) return;
  const at = world.simTime;
  const previous = actor.recentCasts;
  const last = previous?.at(-1);
  const chain = last && at >= last.at && at - last.at <= CAST_GAP
    ? previous.filter(cast => at - cast.at <= CAST_WINDOW) : [];
  let count = 1;
  if (slot === -1 && chain.at(-1)?.slot === slot) count += chain.pop().count;
  chain.push({ slot, at, count });
  if (chain.length > 4) chain.shift();
  actor.recentCasts = chain;
}

export function observedCasts(world, actor) {
  if (!world.aiEnabled || world.duelMode || world.practice || world.state !== 'playing' ||
      !actor || actor.dead || !watchingActor(world, actor)) return null;
  const chain = actor.recentCasts;
  if (!chain) return null;
  const age = world.simTime - chain.at(-1).at;
  return age >= 0 && age < 2.4 ? chain : null;
}
