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
