export const STORAGE_KEYS = Object.freeze({
  bestKills: 'battle_of_kunlun_best_kills',
  prefs: 'battle_of_kunlun_prefs',
  profile: 'battle_of_kunlun_profile',
  career: 'battle_of_kunlun_career_v1',
});

// The portable v1 summary deliberately contains no player or room IDs.
export const RECENT_LIMIT = 10;
const isCount = value => Number.isSafeInteger(value) && value >= 0;
const flags = ['win', 'usedAI', 'isMvp'];
const counts = ['heroIdx', 'kills', 'deaths', 'assists', 'durationSec'];

const contributions = ['damageDealt', 'healingDone', 'coreMod', 'teamKills'];

function matchSummary(row) {
  // A v1 backup can mix old rows with new ones after a few more games.
  const detailed = row && Object.hasOwn(row, 'coreMod');
  return row && typeof row === 'object' && !Array.isArray(row) &&
    Object.keys(row).length === flags.length + counts.length + 2 + (detailed ? contributions.length : 0) &&
    (!detailed || (contributions.every(key => isCount(row[key])) && row.coreMod <= 2)) &&
    flags.every(key => typeof row[key] === 'boolean') &&
    counts.every(key => isCount(row[key])) && row.heroIdx < 20 &&
    ['solo', 'versus', 'coop'].includes(row.mode) &&
    [null, 'casual', 'standard', 'expert'].includes(row.difficulty);
}

export function validRecentMatches({ recentMatches, matches, wins }) {
  if (recentMatches === undefined) return true;
  if (!Array.isArray(recentMatches) || recentMatches.length > Math.min(matches, RECENT_LIMIT) ||
      !recentMatches.every(matchSummary)) return false;
  const won = recentMatches.filter(match => match.win).length;
  return won <= wins && recentMatches.length - won <= matches - wins;
}
