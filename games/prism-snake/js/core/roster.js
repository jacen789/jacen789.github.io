import {
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  LENGTH_TIERS,
  MAX_ARENA_SNAKES,
  ROLE_ORDER,
} from './constants.js';

export function skinFromPalette(c) {
  if (!c || !c.main) return DEFAULT_HERO_SKIN;
  if (c.dark && c.headDark && c.glow && c.spine) return c;
  const hex = c.main.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const d = (v, factor) => Math.round(v * factor).toString(16).padStart(2, '0');
  return {
    name: c.name,
    light: c.light,
    main: c.main,
    dark: '#' + d(r, 0.45) + d(g, 0.45) + d(b, 0.45),
    headDark: '#' + d(r, 0.56) + d(g, 0.56) + d(b, 0.56),
    glow: `rgba(${r}, ${g}, ${b}, 0.72)`,
    spine: `rgba(${r}, ${g}, ${b}, 0.24)`,
    spineCore: `rgba(${r}, ${g}, ${b}, 0.40)`,
    eye: '#ffffff',
    radarStroke: `rgba(${r}, ${g}, ${b}, 0.95)`,
    radarFill: 'rgba(7, 20, 33, 0.85)',
  };
}

export function getHeroRole(heroIdx) {
  const len = HERO_ROSTER.length || 10;
  const norm = Number.isInteger(heroIdx) ? ((heroIdx % len) + len) % len : DEFAULT_HERO_IDX;
  return HERO_ROSTER[norm]?.role || 'mage';
}

export function findFreeHeroForTeam(team, players = [], excludePlayerId = null, preferredHeroIdx = null) {
  const len = HERO_ROSTER.length || 10;
  const t = team === 1 ? 1 : 0;
  const takenRoles = new Set();
  const takenGlobalHeroes = new Set();
  for (const p of players || []) {
    if (!p || p.id === excludePlayerId) continue;
    const hIdx = Number.isInteger(p.heroIdx) ? p.heroIdx : p.color;
    if (!Number.isInteger(hIdx)) continue;
    const norm = ((hIdx % len) + len) % len;
    takenGlobalHeroes.add(norm);
    if ((p.team === 1 ? 1 : 0) === t) {
      takenRoles.add(getHeroRole(norm));
    }
  }
  const pref = Number.isInteger(preferredHeroIdx) ? ((preferredHeroIdx % len) + len) % len : null;
  if (pref !== null && !takenRoles.has(getHeroRole(pref))) {
    return { heroIdx: pref, switched: false };
  }
  for (const h of HERO_ROSTER) {
    if (!takenRoles.has(h.role) && !takenGlobalHeroes.has(h.idx)) {
      return { heroIdx: h.idx, switched: pref === null ? true : h.idx !== pref };
    }
  }
  for (const h of HERO_ROSTER) {
    if (!takenRoles.has(h.role)) {
      return { heroIdx: h.idx, switched: pref === null ? true : h.idx !== pref };
    }
  }
  return { heroIdx: pref !== null ? pref : DEFAULT_HERO_IDX, switched: false };
}

export function buildBalanced5v5Roster(humans = []) {
  const len = HERO_ROSTER.length || 10;
  const normHumans = (Array.isArray(humans) && humans.length > 0 ? humans : [{ heroIdx: DEFAULT_HERO_IDX, team: 0 }]).map((h) => {
    const hIdx = Number.isInteger(h?.heroIdx) ? ((h.heroIdx % len) + len) % len : DEFAULT_HERO_IDX;
    const team = h?.team === 1 ? 1 : 0;
    return { heroIdx: hIdx, team, role: getHeroRole(hIdx) };
  });

  const teamHumanCounts = [0, 0];
  const teamRoles = [new Set(), new Set()];
  const teamHeroSets = [new Set(), new Set()];
  const usedHeroes = new Set();

  for (const h of normHumans) {
    teamHumanCounts[h.team]++;
    teamRoles[h.team].add(h.role);
    teamHeroSets[h.team].add(h.heroIdx);
    usedHeroes.add(h.heroIdx);
  }

  const primaryTeam = normHumans[0]?.team === 1 ? 1 : 0;
  const oppTeam = 1 - primaryTeam;
  const botsByTeam = [[], []];
  for (const t of [oppTeam, primaryTeam]) {
    const needed = Math.max(0, 5 - teamHumanCounts[t]);
    const missingRoles = ROLE_ORDER.filter((r) => !teamRoles[t].has(r));
    const roleQueue = [...missingRoles];
    while (roleQueue.length < needed) {
      roleQueue.push(ROLE_ORDER[roleQueue.length % ROLE_ORDER.length]);
    }
    for (let i = 0; i < needed; i++) {
      const targetRole = roleQueue[i];
      let picked = HERO_ROSTER.find((h) => h.role === targetRole && !usedHeroes.has(h.idx));
      if (!picked) picked = HERO_ROSTER.find((h) => h.role === targetRole && !teamHeroSets[t].has(h.idx));
      if (!picked) picked = HERO_ROSTER.find((h) => !usedHeroes.has(h.idx));
      if (!picked) picked = HERO_ROSTER.find((h) => !teamHeroSets[t].has(h.idx)) || HERO_ROSTER[0];
      usedHeroes.add(picked.idx);
      teamHeroSets[t].add(picked.idx);
      teamRoles[t].add(picked.role);
      botsByTeam[t].push({ heroIdx: picked.idx, team: t, role: picked.role });
    }
  }

  const bots = [...botsByTeam[oppTeam], ...botsByTeam[primaryTeam]];
  return {
    humans: normHumans,
    bots,
    teamRoles: [Array.from(teamRoles[0]), Array.from(teamRoles[1])],
  };
}

export function getBotHeroIndices(humanHeroIndices = [], totalSlots = MAX_ARENA_SNAKES) {
  const rosterLen = HERO_ROSTER.length || 10;
  const humans = Array.isArray(humanHeroIndices) ? humanHeroIndices : [];
  const targetBots = Math.max(0, totalSlots - humans.length);
  const taken = new Set(
    humans
      .filter((i) => Number.isInteger(i))
      .map((i) => ((i % rosterLen) + rosterLen) % rosterLen)
  );
  const bots = [];
  for (let i = 0; i < rosterLen && bots.length < targetBots; i++) {
    if (!taken.has(i)) bots.push(i);
  }
  for (let i = 0; i < rosterLen && bots.length < targetBots; i++) {
    if (!bots.includes(i)) bots.push(i);
  }
  return bots;
}

export function isSameTeam(a, b) {
  return Boolean(
    a && b &&
    Number.isInteger(a.team) &&
    Number.isInteger(b.team) &&
    a.team === b.team
  );
}

export function assignArenaTeams(humanCount = 1, botCount = 9, duelCoop = false) {
  const hCount = Math.max(1, Math.floor(humanCount || 1));
  const bCount = Math.max(0, Math.floor(botCount || 0));
  const total = hCount + bCount;
  const targetBlue = Math.ceil(total / 2);
  const humanTeams = [];
  if (hCount === 1) {
    humanTeams.push(0);
  } else if (hCount === 2) {
    humanTeams.push(0, duelCoop ? 0 : 1);
  } else {
    for (let i = 0; i < hCount; i++) {
      humanTeams.push(duelCoop ? 0 : (i % 2));
    }
  }
  const blueHumans = humanTeams.filter((t) => t === 0).length;
  const blueBotsNeeded = Math.max(0, Math.min(bCount, targetBlue - blueHumans));
  const redBotsNeeded = Math.max(0, bCount - blueBotsNeeded);
  const botTeams = [];
  for (let i = 0; i < redBotsNeeded; i++) botTeams.push(1);
  for (let i = 0; i < blueBotsNeeded; i++) botTeams.push(0);
  return { humanTeams, botTeams };
}

export function getLengthTier(totalLen) {
  const len = Math.max(0, totalLen || 0);
  for (let i = LENGTH_TIERS.length - 1; i >= 0; i--) {
    if (len >= LENGTH_TIERS[i].minLen) return LENGTH_TIERS[i];
  }
  return LENGTH_TIERS[0];
}
