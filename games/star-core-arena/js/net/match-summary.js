import { DEFAULT_HERO_IDX, TEAM_BLUE, TEAM_RED, WIN_KILLS } from '../core/constants.js';
import { getSnakeLength } from '../engine/unit.js';

export function buildMatchSummary(ctrl) {
  const w = ctrl.world;
  const plist = Array.isArray(ctrl.players) && ctrl.players.length >= 2
    ? ctrl.players
    : [
        { id: 0, name: ctrl.playerName(0), color: ctrl.profiles?.[0]?.color ?? DEFAULT_HERO_IDX, team: TEAM_BLUE },
        { id: 1, name: ctrl.playerName(1), color: ctrl.profiles?.[1]?.color ?? 1, team: ctrl.duelCoop ? TEAM_BLUE : TEAM_RED },
      ];
  const scoreOf = (row) => (row.kills || 0) * 3 + (row.assists || 0) * 1.5 - (row.deaths || 0) * 1.2 + (row.damageDealt || 0) / 220 + (row.healingDone || 0) / 180;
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
  const sortedWin = players.filter((p) => p.team === winTeam).sort((a, b) => scoreOf(b) - scoreOf(a));
  const sortedLose = players.filter((p) => winTeam >= 0 && p.team !== winTeam).sort((a, b) => scoreOf(b) - scoreOf(a));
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
  const win = Math.max(5, Math.min(50, Math.round(Number(ctrl.roomRules?.winKills) || WIN_KILLS)));
  const tk = Array.isArray(w.teamKills) ? w.teamKills : [0, 0];

  let winTeam = null;
  if (tk[0] >= win || tk[1] >= win) {
    winTeam = tk[0] === tk[1] ? -1 : tk[0] > tk[1] ? TEAM_BLUE : TEAM_RED;
    m.reason = winTeam === -1
      ? `双方同时达成 ${win} 阵营击杀`
      : `${winTeam === TEAM_BLUE ? '🔵 蓝队' : '🔴 红队'}率先达成 ${win} 击杀`;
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
