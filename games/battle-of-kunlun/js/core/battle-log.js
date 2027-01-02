import { ARENA_WILDLIFE, favorsWater, HERO_ROSTER, TEAM_BLUE, TEAM_RED } from './constants.js';
import { hiddenFrom, rivalWitnessed, seesOffering } from './team-sight.js';

// Capture the decision at the time of the hit. A later reveal, death,
// respawn or team reassignment must never change an old entry.
const camps = new Map(ARENA_WILDLIFE.map(camp => [camp.kind, camp]));
const isTeam = n => n === TEAM_BLUE || n === TEAM_RED;
const isHero = n => Number.isInteger(n) && n >= 0 && n < HERO_ROSTER.length;
const fieldNames = new Map([
  ['defense', '防御设施'], ['minion', '小兵'], ['wild', '野怪'], ['field', '战场'], ['team', '队伍'],
]);

// Optional detail on the existing minion tally. Older records and
// partners retain the same attribution, even without a named strike.
const laneStrikes = new Map([
  ['ram', { species: 'gui', name: '蛫', action: '顶撞' }],
  ['sweep', { species: 'wingfish', name: '蠃鱼', action: '扑击' }],
  ['throw', { species: 'jufu', name: '举父', action: '掷石' }],
  ['skip', { species: 'jufu', name: '举父', action: '水漂' }],
]);

const soldiers = new Map([...laneStrikes.values()].map(s => [s.species, s.name]));

export function isLaneNote(row) {
  return row.kind === 'note' && soldiers.has(row.target);
}

export function laneStrike(code) {
  return laneStrikes.get(code);
}

export function combatantName(id) {
  return isHero(id) ? HERO_ROSTER[id].name : camps.get(id)?.name ?? soldiers.get(id) ?? fieldNames.get(id);
}

export function localBattleLog(world, local = world?.getLocalMech?.()) {
  return world?.battleLogs?.[local?.team];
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
  if (actor === 'minion' && laneStrike(opts.minionStrike)) event.minionStrike = opts.minionStrike;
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

// A note records a witnessed action, never an inferred kill or a hidden
// unit's route. Extra evidence can supersede the first cast in the report.
const witnessed = new Map([
  ['feather', 'sniper'], ['waterCatch', 'sniper'], ['slowCatch', 'sniper'],
  ['scatter', 'hunt'], ['echo', 'pulse'], ['mound', 'stone'], ['twig', 'stone'], ['shore', 'stone'],
]);

// Site reports identify the beast that experienced a change, never
// an unseen attacker. They belong only to that beast's own side.
export const SITE_NOTES = Object.freeze({
  slide: 2.7, sink: 2.6, trample: 3.1, transfer: 3, lostLock: 5, exposed: 3.6, reversal: 5, retaliation: 3.4,
});

function validNote(actor, event, ground) {
  if (!isHero(actor) || typeof event !== 'string') return false;
  const hero = HERO_ROSTER[actor];
  if (event === 'wetted' || event === 'dried') {
    if (hero.role !== 'mage' || !ground || !isHero(ground.defender)) return false;
    const { hp, damage, normal } = ground;
    if (![hp, damage, normal].every(n => Number.isInteger(n) && n > 0 && n < 1000)) return false;
    const advantage = favorsWater(hero.skill) === (event === 'wetted');
    return advantage ? damage >= hp && normal < hp : normal >= hp && damage < hp;
  }
  return ground === undefined && (Object.hasOwn(SITE_NOTES, event) || soldiers.has(event) || event === 'ultimate' || witnessed.get(event) === hero.skill);
}

export function recordNote(world, caster, event, point = caster, ground) {
  const actor = caster?.heroIdx, team = caster?.team;
  if (world.practice || !world.battleLogs || !isTeam(team) || !validNote(actor, event, ground)) return;
  // A ground note names the victim. A stray hit beyond our own sight
  // must not identify a hidden opponent, even after the battle.
  if (ground && (point.heroIdx !== ground.defender || point.team !== 1 - team)) return;
  // Only the last hitter reads a soldier's page. Never disclose a
  // farming route to the other side, even if they can see the wave.
  const lastHit = soldiers.has(event);
  if (lastHit && caster.kind !== 'local' && caster.kind !== 'remote') return;
  for (const viewer of [TEAM_BLUE, TEAM_RED]) {
    if (viewer !== team && (lastHit || Object.hasOwn(SITE_NOTES, event) || !rivalWitnessed(world, caster, point))) continue;
    if (event === 'twig' && !seesOffering(point, viewer)) continue;
    if (ground && viewer === team && hiddenFrom(world, point, team)) continue;
    const log = world.battleLogs[viewer];
    const repeat = log.some(row => row.kind === 'note' && row.actor === actor &&
      row.target === event && row.team === team);
    if (viewer === team && world.aiEnabled && !world.duelMode) {
      world.cinema?.witness?.(caster, event, point, ground, !repeat);
    }
    if (repeat) continue;
    const entry = { kind: 'note', team, actor, target: event };
    if (ground) entry.ground = ground;
    append(world, log, entry);
  }
}

// The reliable channel only carries typed events and roster indices.
// Never accept display text, world positions or arbitrary record fields.
export function validBattleEntry(row, since) {
  if (!row || !isTeam(row.team) || !Number.isSafeInteger(row.at) || row.at < since) return false;
  const { kind, actor, target, badge, minionStrike } = row;
  if (minionStrike !== undefined &&
      (kind !== 'hero' || actor !== 'minion' || badge !== '' || !laneStrike(minionStrike))) return false;
  if (kind === 'note') return validNote(actor, target, row.ground);
  if (row.ground !== undefined) return false;
  if (kind === 'hero') {
    return isHero(target) && (isHero(actor) || (fieldNames.has(actor) && actor !== 'team') || camps.has(actor)) &&
      ['', 'first', 'shutdown', 'double', 'triple', 'quad', 'penta'].includes(badge);
  }
  const camp = camps.get(target);
  if (!camp || (!isHero(actor) && actor !== 'team')) return false;
  if (kind === 'fang') return target === 'overlord' && isHero(actor);
  return camp.isBoss ? kind === 'boss' : kind === 'wild';
}
