import {
  DEFAULT_HERO_IDX,
  HERO_ROSTER,
  MAX_ARENA_MECHS,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { getLengthTier, teamPalette } from '../core/roster.js';
import { computeMatchScore, objectiveStats } from '../core/match-score.js';
import { getMechLength } from './unit.js';
import { screenSubject } from '../core/director.js';

export function buildLeaderboardEntries(world) {
  const local = screenSubject(world);
  const screening = Boolean(world.cinema || world.reportSubject);
  const myTeam = Number.isInteger(local?.team) ? local.team : (world.preferredTeam ?? TEAM_BLUE);
  const seen = new Set();
  const entries = [];

  for (const sn of world.mechs) {
    const hIdx = sn.heroIdx;
    const hero = HERO_ROSTER[hIdx] || HERO_ROSTER[DEFAULT_HERO_IDX];
    const key = sn.kind !== 'bot' ? `human:${sn.playerId}` : `bot:${sn.team}:${hIdx}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const len = Math.max(getMechLength(sn), sn.netLen || 0);
    const tier = getLengthTier(len);
    const st = world.getHeroStat(sn.team, hIdx) || { kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 };
    const dst = sn.playerId >= 0 ? world.duelStats?.[sn.playerId] : null;
    const item = {
      heroIdx: hIdx,
      coreMod: sn.coreMod ?? 0,
      ...objectiveStats(sn),
      allyHealing: Math.max(sn.allyHealing || 0, st.allyHealing || 0),
      name: screening ? hero.name : sn.name || hero.name,
      heroName: hero.name,
      icon: hero.roleIcon,
      roleLabel: hero.roleLabel,
      color: teamPalette(sn.team, myTeam).color,
      team: sn.team,
      isAlly: sn.team === myTeam,
      isSelf: sn.id === (local?.id ?? world.localMechId),
      isHuman: !screening && sn.kind !== 'bot',
      kills: sn.kind !== 'bot' ? (sn.kills || 0) : Math.max(sn.kills || 0, st.kills || 0),
      deaths: sn.kind !== 'bot' ? (sn.deaths || 0) : Math.max(sn.deaths || 0, st.deaths || 0),
      assists: sn.kind !== 'bot' ? Math.max(dst?.assists || 0, sn.assists || 0) : Math.max(sn.assists || 0, st.assists || 0),
      damageDealt: sn.kind !== 'bot' ? Math.max(dst?.damageDealt || 0, sn.damageDealt || 0) : Math.max(sn.damageDealt || 0, st.damageDealt || 0),
      healingDone: sn.kind !== 'bot' ? Math.max(dst?.healingDone || 0, sn.healingDone || 0) : Math.max(sn.healingDone || 0, st.healingDone || 0),
      length: len,
      level: tier.level,
      alive: world.state !== 'gameover' && !sn.dead,
      respawnTimer: sn.dead ? Number((sn.respawnTimer || 0).toFixed(1)) : 0,
      mvpBadge: '',
    };
    item.mvpScore = computeMatchScore(item);
    entries.push(item);
  }

  for (const p of world.pendingSpawns) {
    const hIdx = p.heroIdx;
    const key = `bot:${p.team}:${hIdx}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const hero = HERO_ROSTER[hIdx] || HERO_ROSTER[DEFAULT_HERO_IDX];
    const st = world.getHeroStat(p.team, hIdx) || { kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 };
    const pLen = p.retainLen || 5;
    const tier = getLengthTier(pLen);
    const item = {
      heroIdx: hIdx,
      name: hero.name,
      heroName: hero.name,
      icon: hero.roleIcon,
      roleLabel: hero.roleLabel,
      color: teamPalette(p.team, myTeam).color,
      team: p.team,
      coreMod: p.coreMod ?? 0,
      ...objectiveStats(st),
      allyHealing: st.allyHealing || 0,
      isAlly: p.team === myTeam,
      isSelf: false,
      isHuman: false,
      kills: st.kills || 0,
      deaths: st.deaths || 0,
      assists: st.assists || 0,
      damageDealt: st.damageDealt || 0,
      healingDone: st.healingDone || 0,
      length: pLen,
      level: tier.level,
      alive: false,
      mvpBadge: '',
    };
    item.mvpScore = computeMatchScore(item);
    entries.push(item);
  }

  for (const spec of world.activeBotSpecs || []) {
    const hIdx = spec.heroIdx;
    const pTeam = spec.team;
    const key = `bot:${pTeam}:${hIdx}`;
    if (seen.has(key) || entries.length >= MAX_ARENA_MECHS) continue;
    seen.add(key);
    const hero = HERO_ROSTER[hIdx] || HERO_ROSTER[DEFAULT_HERO_IDX];
    const st = world.getHeroStat(pTeam, hIdx) || { kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 };
    const item = {
      heroIdx: hIdx,
      name: hero.name,
      heroName: hero.name,
      icon: hero.roleIcon,
      roleLabel: hero.roleLabel,
      color: teamPalette(pTeam, myTeam).color,
      team: pTeam,
      coreMod: spec.coreMod ?? 0,
      ...objectiveStats(st),
      allyHealing: st.allyHealing || 0,
      isAlly: pTeam === myTeam,
      isSelf: false,
      isHuman: false,
      kills: st.kills || 0,
      deaths: st.deaths || 0,
      assists: st.assists || 0,
      damageDealt: st.damageDealt || 0,
      healingDone: st.healingDone || 0,
      length: 5,
      level: 1,
      alive: false,
      mvpBadge: '',
    };
    item.mvpScore = computeMatchScore(item);
    entries.push(item);
  }

  entries.sort((a, b) =>
    (b.kills - a.kills) ||
    (b.mvpScore - a.mvpScore) ||
    (b.length - a.length) ||
    (a.deaths - b.deaths) ||
    (a.heroIdx - b.heroIdx)
  );
  entries.forEach((e, i) => { e.rank = i + 1; });

  const winTeam = Number.isInteger(world.winnerTeam)
    ? world.winnerTeam
    : ((world.teamKills?.[0] || 0) >= (world.teamKills?.[1] || 0) ? TEAM_BLUE : TEAM_RED);
  let mvpEntry = null;
  let svpEntry = null;
  for (const e of entries) {
    if (e.team === winTeam) {
      if (!mvpEntry || e.mvpScore > mvpEntry.mvpScore) mvpEntry = e;
    } else if (!svpEntry || e.mvpScore > svpEntry.mvpScore) {
      svpEntry = e;
    }
  }
  if (mvpEntry && mvpEntry.mvpScore > 0) mvpEntry.mvpBadge = 'MVP';
  if (svpEntry && svpEntry.mvpScore > 0) svpEntry.mvpBadge = 'SVP';
  return entries;
}
