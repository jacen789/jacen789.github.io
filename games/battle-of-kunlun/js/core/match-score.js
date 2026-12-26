export function computeMatchScore(entry) {
  if (!entry || typeof entry !== 'object') return 0;
  const score =
    (Number(entry.kills) || 0) * 3.0 +
    (Number(entry.assists) || 0) * 1.4 -
    (Number(entry.deaths) || 0) * 1.2 +
    (Number(entry.damageDealt) || 0) / 220 +
    (Number(entry.healingDone) || 0) / 260;
  return Number(score.toFixed(2));
}

export function jadeResult(hp, victory) {
  return hp > 0 ? (victory ? '我方' : '敌方') + '灵玉剩 ' + hp + ' 点' : '';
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
