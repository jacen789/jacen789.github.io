import { TEAM_BLUE, TEAM_RED } from '../core/constants.js';
import { computeMatchScore, objectiveStats } from '../core/match-score.js';
import { getTeamBase, remainingJadeHp } from '../engine/objectives.js';
import { getMechLength } from '../engine/unit.js';

export function buildMatchSummary(ctrl) {
  const w = ctrl.world;
  const winTeam = Number.isInteger(ctrl.match?.winnerTeam) ? ctrl.match.winnerTeam : -1;
  const players = ctrl.players.map((p) => {
    const mech = w?.getHumanMech?.(p.id);
    const st = w?.duelStats?.[p.id] || {};
    const len = mech ? getMechLength(mech) : 5;
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      heroIdx: p.color,
      coreMod: p.coreMod ?? mech?.coreMod ?? 0,
      team: p.team,
      kills: mech?.kills || 0,
      pvpKills: st.pvpKills || 0,
      botKills: st.botKills ?? (mech?.kills || 0),
      deaths: st.deaths || mech?.deaths || 0,
      assists: st.assists || mech?.assists || 0,
      damageDealt: Math.round(st.damageDealt || mech?.damageDealt || 0),
      healingDone: Math.round(st.healingDone || mech?.healingDone || 0),
      allyHealing: Math.round(mech?.allyHealing || st.allyHealing || 0),
      ...objectiveStats(mech || st),
      length: len,
      maxLen: Math.max(st.maxLen || 5, len),
      maxCombo: Math.max(st.maxCombo || 0, mech?.maxStreak || 0),
    };
  });
  // Keep the ten battlefield slots visible without turning reinforcements
  // into room members, rematch voters or candidates for player awards.
  const bots = (w?.getLeaderboardEntries?.() || []).filter(p => !p.isHuman).map(p => ({
    team: p.team, color: p.heroIdx, kills: p.kills, deaths: p.deaths, assists: p.assists,
    ...objectiveStats(p), coreMod: p.coreMod, allyHealing: Math.round(p.allyHealing || 0),
    damageDealt: Math.round(p.damageDealt), healingDone: Math.round(p.healingDone), length: p.length,
  }));
  const sortedWin = players
    .filter((p) => p.team === winTeam)
    .sort((a, b) => computeMatchScore(b) - computeMatchScore(a));
  const sortedLose = players
    .filter((p) => winTeam >= 0 && p.team !== winTeam)
    .sort((a, b) => computeMatchScore(b) - computeMatchScore(a));
  return {
    duration: Math.round(ctrl.match?.simTime || 0),
    teamKills: [...(w.teamKills ?? [0, 0])],
    remainingJadeHp: remainingJadeHp(w, winTeam),
    fieldScore: w.fieldScore?.map(side => ({ ...side })),
    mvpId: sortedWin[0]?.id ?? null,
    svpId: sortedLose[0]?.id ?? null,
    players,
    bots,
  };
}

export function evaluateMatchWin(ctrl) {
  const m = ctrl.match;
  const w = ctrl.world;
  if (!m || !w || m.phase !== 'playing') return;
  const tk = Array.isArray(w.teamKills) ? w.teamKills : [0, 0];
  const blueBase = getTeamBase(w, TEAM_BLUE);
  const redBase = getTeamBase(w, TEAM_RED);
  const blueDead = Boolean(blueBase && (blueBase.destroyed || blueBase.hp <= 0));
  const redDead = Boolean(redBase && (redBase.destroyed || redBase.hp <= 0));

  let winTeam = null;
  if (redDead && blueDead) {
    winTeam = -1;
    m.reason = '双方木禾同时倒下';
  } else if (redDead) {
    winTeam = TEAM_BLUE;
    m.reason = '木禾被斩断';
  } else if (blueDead) {
    winTeam = TEAM_RED;
    m.reason = '木禾被斩断';
  } else {
    return;
  }

  m.isTeamWin = true;
  m.winnerTeam = winTeam;
  m.winner = winTeam;
  if (winTeam === TEAM_BLUE || winTeam === TEAM_RED) ctrl.wins[winTeam]++;

  m.phase = 'over';
  m.summary = ctrl.buildSummary();
  ctrl.onStopBGM();
  for (const p of ctrl.players || []) p.ready = false;
  ctrl.history.push({ round: m.round, winner: m.winner, k0: tk[0], k1: tk[1], reason: m.reason });
  if (ctrl.history.length > 6) ctrl.history.shift();
  ctrl.overAcked = false;
  ctrl.recovery?.releaseAbsent();
  for (const c of ctrl.transport.clients.values()) c.overAcked = false;
  ctrl.overRetries = 12;
  ctrl.overRetryClock = 0;
  ctrl.overSyncLeft = 2;
  ctrl.syncState();
  ctrl.sendOver();
  ctrl.broadcast(true);
  // Freeze this result first. A departure may change the teams for the rematch.
  ctrl._hostBroadcastLobby();
  ctrl.showReady();
}
