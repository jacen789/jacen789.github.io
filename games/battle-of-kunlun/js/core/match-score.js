import { TEAM_BLUE, TEAM_RED } from './constants.js';

export function getTeamBase(world, team) {
  if (!world?.structures) return null;
  const targetTeam = team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
  return world.structures.find((s) => s.kind === 'base' && s.team === targetTeam) || null;
}

// Freeze the surviving jade at the same precision as the live HUD.
// A draw has no winning side. Never default a missing result to blue.
export function remainingJadeHp(world, winnerTeam) {
  if (winnerTeam !== TEAM_BLUE && winnerTeam !== TEAM_RED) return undefined;
  const jade = getTeamBase(world, winnerTeam);
  return jade?.hp > 0 && !jade.destroyed ? Math.ceil(jade.hp) : undefined;
}

// Keep totals for the report, but value each point just once. A long
// duel, a repeatedly healed camp or one full-health building has a
// diminishing return. No weights depend on the hero, team or result.
const count = value => Number.isFinite(value) && value > 0 ? value : 0;
const credit = (value, half, limit) => limit * (value / (value + half));

export function objectiveStats(source) {
  return {
    siegeDamage: count(source?.siegeDamage),
    wildDamage: Math.round(count(source?.wildDamage)),
    bossClaims: count(source?.bossClaims),
    fangClaims: count(source?.fangClaims),
    mitigatedDamage: count(source?.mitigatedDamage),
  };
}

// The room and the exported poster describe the same frozen round.
export function contributionTags(entry) {
  const { siegeDamage, bossClaims, fangClaims, mitigatedDamage } = objectiveStats(entry);
  const aid = Math.min(count(entry.healingDone), count(entry.allyHealing));
  const tags = ['助疗 ' + Math.round(aid), '攻城 ' + Math.round(siegeDamage),
    '抵挡 ' + Math.round(mitigatedDamage), '首领 ' + bossClaims];
  if (fangClaims) tags.push('夺牙 ' + fangClaims);
  return tags;
}

export function computeMatchScore(entry) {
  if (!entry || typeof entry !== 'object') return 0;
  const { siegeDamage, wildDamage, bossClaims, fangClaims, mitigatedDamage } = objectiveStats(entry);
  const combat = Math.max(0, count(entry.damageDealt) - siegeDamage - wildDamage);
  const healing = count(entry.healingDone);
  const aid = Math.min(healing, count(entry.allyHealing));
  // The first finish and first assist are worth two each. Repeated
  // finishes also earn damage credit, so their bonus tapers sooner.
  const score = credit(count(entry.kills), 6, 14) + credit(count(entry.assists), 12, 26) -
    count(entry.deaths) * .55 + credit(combat, 2700, 45) +
    credit(siegeDamage, 2400, 32) + credit(wildDamage, 2500, 4) +
    credit(healing - aid, 1500, 4) + credit(aid, 760, 28) +
    credit(bossClaims, 4, 20) + credit(fangClaims, 2, 9) + credit(mitigatedDamage, 600, 8);
  return Number(score.toFixed(2));
}

export function jadeResult(hp, victory) {
  return hp > 0 ? (victory ? '我方' : '敌方') + '木禾剩 ' + hp + ' 点' : '';
}

export function createFieldScore() {
  return Array.from({ length: 2 }, () => ({ minionKills: 0, defenseKills: 0, wildDeaths: 0 }));
}

// Report only events observed in this match, always from the viewer's side.
export function fieldScoreRows(score, myTeam) {
  if (!score) return [];
  const rows = [];
  for (const [key, label] of [
    ['minionKills', '小兵击败神兽'],
    ['defenseKills', '防御设施击败神兽'],
    ['wildDeaths', '被野怪击倒 · 不计分'],
  ]) {
    const ours = score[myTeam][key], theirs = score[1 - myTeam][key];
    if (ours || theirs) rows.push({ label, ours, theirs });
  }
  return rows;
}
