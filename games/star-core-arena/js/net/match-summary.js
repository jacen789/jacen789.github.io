import { DEFAULT_HERO_IDX, TEAM_BLUE, TEAM_RED } from '../core/constants.js';
import { computeMatchScore } from '../core/match-score.js';
import { getTeamBase } from '../engine/objectives.js';
import { getSnakeLength } from '../engine/unit.js';

export function buildMatchSummary(ctrl) {
  const w = ctrl.world;
  const plist = Array.isArray(ctrl.players) && ctrl.players.length >= 2
    ? ctrl.players
    : [
        {
          id: 0,
          name: ctrl.playerName(0),
          color: ctrl.profiles?.[0]?.color ?? DEFAULT_HERO_IDX,
          coreMod: ctrl.profiles?.[0]?.coreMod ?? 0,
          team: TEAM_BLUE,
        },
        {
          id: 1,
          name: ctrl.playerName(1),
          color: ctrl.profiles?.[1]?.color ?? 1,
          coreMod: ctrl.profiles?.[1]?.coreMod ?? 0,
          team: ctrl.duelCoop ? TEAM_BLUE : TEAM_RED,
        },
      ];
  const winTeam = Number.isInteger(ctrl.match?.winnerTeam) ? ctrl.match.winnerTeam : -1;
  const players = plist.map((p) => {
    const snake = w?.getHumanSnake?.(p.id);
    const st = w?.duelStats?.[p.id] || {};
    const len = snake ? getSnakeLength(snake) : 5;
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      heroIdx: p.color,
      coreMod: p.coreMod ?? snake?.coreMod ?? 0,
      team: p.team,
      kills: snake?.kills || 0,
      pvpKills: st.pvpKills || 0,
      botKills: st.botKills ?? (snake?.kills || 0),
      deaths: st.deaths || snake?.deaths || 0,
      assists: st.assists || snake?.assists || 0,
      damageDealt: Math.round(st.damageDealt || snake?.damageDealt || 0),
      healingDone: Math.round(st.healingDone || snake?.healingDone || 0),
      maxLen: Math.max(st.maxLen || 5, len),
      maxCombo: Math.max(st.maxCombo || 0, snake?.maxStreak || 0),
    };
  });
  const sortedWin = players
    .filter((p) => p.team === winTeam)
    .toSorted((a, b) => computeMatchScore(b) - computeMatchScore(a));
  const sortedLose = players
    .filter((p) => winTeam >= 0 && p.team !== winTeam)
    .toSorted((a, b) => computeMatchScore(b) - computeMatchScore(a));
  return {
    duration: Math.round(ctrl.match?.simTime || 0),
    mvpId: sortedWin[0]?.id ?? null,
    svpId: sortedLose[0]?.id ?? null,
    players,
  };
}

export function evaluateMatchWin(ctrl) {
  const m = ctrl.match;
  const w = ctrl.world;
  if (!m || !w) return;
  const tk = Array.isArray(w.teamKills) ? w.teamKills : [0, 0];
  const blueBase = getTeamBase(w, TEAM_BLUE);
  const redBase = getTeamBase(w, TEAM_RED);
  const blueDead = Boolean(blueBase && (blueBase.destroyed || blueBase.hp <= 0));
  const redDead = Boolean(redBase && (redBase.destroyed || redBase.hp <= 0));

  let winTeam = null;
  if (redDead && blueDead) {
    winTeam = -1;
    m.reason = '双方基地水晶同归于尽';
  } else if (redDead) {
    winTeam = TEAM_BLUE;
    m.reason = '🔵 蓝队摧毁红方基地水晶！';
  } else if (blueDead) {
    winTeam = TEAM_RED;
    m.reason = '🔴 红队摧毁蓝方基地水晶！';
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
  ctrl.readyFlags = [false, false];
  for (const p of ctrl.players || []) p.ready = false;
  ctrl.history.push({ round: m.round, winner: m.winner, k0: tk[0], k1: tk[1], reason: m.reason });
  if (ctrl.history.length > 6) ctrl.history.shift();
  ctrl.overAcked = false;
  for (const c of ctrl.transport.clients.values()) c.overAcked = false;
  ctrl.overRetries = 12;
  ctrl.overRetryClock = 0;
  ctrl.overSyncLeft = 2;
  ctrl.syncState();
  ctrl.sendOver();
  ctrl.broadcast(true);
}
