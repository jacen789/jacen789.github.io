import { CORE_MODULES, HERO_ROSTER } from '../core/constants.js';
import { CommandBattle, MISSIONS, ORDERS } from './command-battle.js';

const allowed = new Set([...ORDERS, 'repair', 'power']);
const validIndex = (index, list) => Number.isInteger(index) && index >= 0 && index < list.length;

// Never persist units, event queues or mutable AI state. A recording is a seed,
// the original pilot selection and one short word per decision (including the
// upgrade). Bump the storage version when a simulation change breaks old runs.
export function recordCommands(battle, usedCoach) {
  return {
    mission: battle.mission,
    seed: battle.seed,
    heroIdx: battle.hero.heroIdx,
    team: battle.team,
    coreMod: battle.hero.coreMod,
    usedCoach: Boolean(usedCoach),
    actions: [...battle.history],
  };
}

export function validRecording(data) {
  return Boolean(data && validIndex(data.mission, MISSIONS) && validIndex(data.heroIdx, HERO_ROSTER) &&
    (data.team === 0 || data.team === 1) && validIndex(data.coreMod, CORE_MODULES) &&
    Number.isInteger(data.seed) && data.seed >= 0 && data.seed <= 0xffffffff && typeof data.usedCoach === 'boolean' &&
    Array.isArray(data.actions) && data.actions.length <= 32 && data.actions.every(action => allowed.has(action)));
}

// Replay in short batches so even a long battle on a slow phone can be
// restored without blocking input. Validate every move against the actual
// battle, and never turn a completed or corrupt save into a victory.
export function* replayCommands(recording) {
  if (!validRecording(recording)) return null;
  const battle = new CommandBattle(recording);
  for (const action of recording.actions) {
    if (battle.phase === 'upgrade') {
      if (!battle.enhance(action)) return null;
    } else {
      if (!battle.choose(action)) return null;
      while (battle.phase === 'moving') {
        battle.advance(.1);
        battle.world.drainEvents();
        yield;
      }
      if (battle.phase === 'won' || battle.phase === 'lost') return null;
    }
  }
  return battle;
}
