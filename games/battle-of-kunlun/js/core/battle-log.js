import { ARENA_NEUTRAL_CAMPS, HERO_ROSTER, TEAM_BLUE, TEAM_RED } from './constants.js';
import { hiddenFrom } from './team-sight.js';

// Capture the decision at the time of the hit. A later reveal, death,
// respawn or team reassignment must never change an old entry.
const camps = new Map(ARENA_NEUTRAL_CAMPS.map(camp => [camp.kind, camp]));
const isTeam = n => n === TEAM_BLUE || n === TEAM_RED;
const isHero = n => Number.isInteger(n) && n >= 0 && n < HERO_ROSTER.length;
const fieldNames = new Map([
  ['defense', '防御设施'], ['minion', '小兵'], ['wild', '野怪'], ['field', '战场'], ['team', '队伍'],
]);

export function combatantName(id) {
  return HERO_ROSTER[id]?.name ?? camps.get(id)?.name ?? fieldNames.get(id);
}

export function localBattleLog(world) {
  return world?.battleLogs?.[world.getLocalMech?.()?.team];
}

function append(world, log, event) {
  log.push({ at: Math.floor(world.simTime), ...event });
  world.leaderboardDirty = true;
}

export function recordDefeat(world, victim, attacker, opts = {}, badge = '') {
  if (!world.battleLogs || world.practice || !isHero(victim?.heroIdx)) return;
  const hero = isHero(attacker?.heroIdx) && attacker.team !== victim.team;
  const actor = hero ? attacker.heroIdx :
    camps.has(opts.campKind) ? opts.campKind : fieldNames.has(opts.fieldSource) ? opts.fieldSource : 'field';
  // The team in a hero entry is the defeated side. The opposing side
  // gets credit for its structures and soldiers, never for a wild beast.
  const event = { kind: 'hero', team: victim.team, actor, target: victim.heroIdx, badge };
  for (const log of world.battleLogs) append(world, log, event);
}

export function recordHunt(world, camp, team, attacker, fang = false) {
  if (!world.battleLogs || world.practice || !isTeam(team) || !camps.has(camp.kind)) return;
  const kind = fang ? 'fang' : camp.isBoss ? 'boss' : 'wild';
  for (const viewer of [TEAM_BLUE, TEAM_RED]) {
    if (kind === 'wild' && viewer !== team && !world.hasSight?.(viewer, camp)) continue;
    const known = isHero(attacker?.heroIdx) && (kind !== 'wild' || !hiddenFrom(world, attacker, viewer));
    append(world, world.battleLogs[viewer], { kind, team, actor: known ? attacker.heroIdx : 'team', target: camp.kind });
  }
}

// The reliable channel only carries typed events and roster indices.
// Never accept display text, world positions or arbitrary record fields.
export function validBattleEntry(row, since) {
  if (!row || !isTeam(row.team) || !Number.isSafeInteger(row.at) || row.at < since) return false;
  const { kind, actor, target, badge } = row;
  if (kind === 'hero') {
    return isHero(target) && (isHero(actor) || (fieldNames.has(actor) && actor !== 'team') || camps.has(actor)) &&
      ['', 'first', 'shutdown', 'double', 'triple', 'quad', 'penta'].includes(badge);
  }
  const camp = camps.get(target);
  if (!camp || (!isHero(actor) && actor !== 'team')) return false;
  if (kind === 'fang') return target === 'overlord' && isHero(actor);
  return camp.isBoss ? kind === 'boss' : kind === 'wild';
}
