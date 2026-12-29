import { SOLO_LEVELS } from '../core/battle-guide.js';
import { MAX_ARENA_MECHS } from '../core/constants.js';

export function roomRules(rules) {
  return {
    allowAI: rules?.allowAI !== false,
    teamMode: rules?.teamMode === 'coop' ? 'coop' : 'versus',
    difficulty: Object.hasOwn(SOLO_LEVELS, rules?.difficulty) ? rules.difficulty : 'standard',
    revision: Number.isSafeInteger(rules?.revision) && rules.revision > 0 ? rules.revision : 0,
  };
}

export function roomCapacity(teamMode) {
  return teamMode === 'coop' ? MAX_ARENA_MECHS / 2 : MAX_ARENA_MECHS;
}

export function canReady(players, mode) {
  return players.length >= 2 && !players.some(p => p.offline) &&
    (mode === 'coop' || players.some(p => p.team !== players[0].team));
}

export function canCoverSeat(ctrl) {
  return ctrl.players?.length >= 3 && ctrl.roomRules?.allowAI !== false;
}
