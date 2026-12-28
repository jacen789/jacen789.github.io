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
  };
}

export function computeMatchScore(entry) {
  if (!entry || typeof entry !== 'object') return 0;
  const { siegeDamage, wildDamage, bossClaims, fangClaims } = objectiveStats(entry);
  const combat = Math.max(0, count(entry.damageDealt) - siegeDamage - wildDamage);
  const healing = count(entry.healingDone);
  const aid = Math.min(healing, count(entry.allyHealing));
  const score = credit(count(entry.kills) + count(entry.assists) * .88, 10, 26) -
    count(entry.deaths) * .82 + credit(combat, 2700, 45) +
    credit(siegeDamage, 2400, 32) + credit(wildDamage, 2500, 4) +
    credit(healing - aid, 1500, 6) + credit(aid, 760, 35) +
    credit(bossClaims, 4, 20) + credit(fangClaims, 2, 9);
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
