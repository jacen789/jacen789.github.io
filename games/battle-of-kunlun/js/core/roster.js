import { createMulberry32 } from '../../../../shared/rng.js';
import {
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  getLengthTier,
  MAX_ARENA_MECHS,
  ROLE_ORDER,
  TEAM_BLUE,
  TEAM_META,
  TEAM_RED,
} from './constants.js';

// World team IDs never depend on a camera. Only presentation uses these
// colours, including the lobby, combat HUD and post-match exports.
export const CONTRAST_ENEMY = Object.freeze({
  ...TEAM_META[TEAM_RED], color: '#ffbd32', light: '#fff0af', dark: '#723509',
});

export function teamPalette(team, viewer = TEAM_BLUE, highContrast = false) {
  if (highContrast && team !== viewer) return CONTRAST_ENEMY;
  return TEAM_META[team === viewer ? TEAM_BLUE : TEAM_RED];
}

// Keep the original standings within each group. Rank and original seats
// still belong to the match, even when viewing it from the other side.
export function teamRows(rows, viewer = TEAM_BLUE) {
  return rows.slice().sort((a, b) => Number(b.team === viewer) - Number(a.team === viewer));
}

// Only the final report is reordered. Never change MVPs, saved seat order or
// the screen-relative team. Human and AI seats use the same role definition.
export const REPORT_SORT = Object.freeze({
  role: '职业对位', kills: '击败', assists: '助攻', damageDealt: '伤害',
  siegeDamage: '攻城', allyHealing: '助疗', mitigatedDamage: '抵挡', level: '等级',
});

export function reportValue(row, key) {
  if (key === 'level') return row.level ?? getLengthTier(row.length ?? row.maxLen ?? 5).level;
  if (key === 'allyHealing') return Math.min(Math.round(row.healingDone || 0), Math.round(row.allyHealing || 0));
  return Math.round(row[key] || 0);
}

export function reportSides(entries, viewer, order = 'role') {
  const byRole = row => ROLE_ORDER.indexOf(getHeroRole(row.heroIdx));
  const sort = order !== 'role' && Object.hasOwn(REPORT_SORT, order);
  return [viewer, 1 - viewer].map(team => entries.filter(row => row.team === team).sort((a, b) =>
    (sort && reportValue(b, order) - reportValue(a, order)) || byRole(a) - byRole(b)));
}

// The room and its saved poster use the same order, including empty
// seats played by the computer. These entries never join the room roster.
export function matchRows(summary, viewer) {
  const members = (summary?.players || []).map(p => ({
    ...p, heroIdx: p.heroIdx ?? p.color,
    mvpBadge: p.id === summary.mvpId ? 'MVP' : p.id === summary.svpId ? 'SVP' : '',
  }));
  members.sort((a, b) => (b.kills - a.kills) ||
    ((b.assists || 0) - (a.assists || 0)) || (a.deaths - b.deaths) ||
    (b.maxLen - a.maxLen) || ((b.damageDealt || 0) - (a.damageDealt || 0)));
  for (const p of summary?.bots || []) {
    members.push({ ...p, heroIdx: p.color, id: null, name: '电脑', mvpBadge: '' });
  }
  return teamRows(members, viewer);
}

export function lineupChanged(previous, players) {
  return Boolean(previous && players && (previous.length !== players.length ||
    previous.some(p => !players.some(q => q.id === p.id && q.team === p.team))));
}

export function formatCombatantLabel(name, heroName, { selfSuffix = false, isSelf = false } = {}) {
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanHero = typeof heroName === 'string' ? heroName.trim() : '';
  if (!cleanHero) return cleanName || '神兽';
  if (!cleanName || cleanName === cleanHero || cleanName === '我') {
    return selfSuffix && isSelf ? `${cleanHero} · 我` : cleanHero;
  }
  if (cleanName === '电脑') return `${cleanHero} · 电脑`;
  return `${cleanName} · ${cleanHero}`;
}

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
  const len = HERO_ROSTER.length;
  const norm = Number.isInteger(heroIdx) ? ((heroIdx % len) + len) % len : DEFAULT_HERO_IDX;
  return HERO_ROSTER[norm]?.role || 'mage';
}

export function findFreeHeroForTeam(team, players = [], excludePlayerId = null, preferredHeroIdx = null) {
  const len = HERO_ROSTER.length;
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

// This draw is independent of team, difficulty and spawn order. Rebuilding a
// seat cannot reroll its seal or advance the roster / simulation generators.
export function botCoreMod(heroIdx, seed = 0) {
  const hero = HERO_ROSTER[heroIdx] || HERO_ROSTER[DEFAULT_HERO_IDX];
  const roll = createMulberry32('seal/' + seed + '/' + hero.skill)();
  const id = hero.role === 'warrior' ? 'aegis'
    : hero.role === 'support' ? (roll < .75 ? 'velocity' : 'aegis')
    : roll < (hero.role === 'marksman' ? .8 : .6) ? 'assault' : 'velocity';
  return CORE_MODULES.findIndex(mod => mod.id === id);
}

// The room and its two views share a draw, independent of animation and AI.
// Only spectators narrow the pool. Keep world hero indices for both
// pools so a respawn, seal and score always refer to the same beast.
export function buildBalanced5v5Roster(humans = [], seed = 0, pool = HERO_ROSTER) {
  const draw = createMulberry32(seed);
  const len = HERO_ROSTER.length;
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
      const available = pool.filter(h => h.role === targetRole && !usedHeroes.has(h.idx));
      let picked = available[Math.floor(draw() * available.length)];
      if (!picked) picked = HERO_ROSTER.find((h) => h.role === targetRole && !teamHeroSets[t].has(h.idx));
      if (!picked) picked = HERO_ROSTER.find((h) => !usedHeroes.has(h.idx));
      if (!picked) picked = HERO_ROSTER.find((h) => !teamHeroSets[t].has(h.idx)) || HERO_ROSTER[0];
      usedHeroes.add(picked.idx);
      teamHeroSets[t].add(picked.idx);
      teamRoles[t].add(picked.role);
      botsByTeam[t].push({ heroIdx: picked.idx, team: t, role: picked.role, coreMod: botCoreMod(picked.idx, seed) });
    }
  }

  const bots = [...botsByTeam[oppTeam], ...botsByTeam[primaryTeam]];
  return {
    humans: normHumans,
    bots,
    teamRoles: [Array.from(teamRoles[0]), Array.from(teamRoles[1])],
  };
}

export function getBotHeroIndices(humanHeroIndices = [], totalSlots = MAX_ARENA_MECHS) {
  const rosterLen = HERO_ROSTER.length;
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

// An empty field has no preferred side. In a room the first seat is
// drawn once by the host, then the smaller human team gets the next seat.
export function assignedTeam(players = [], random = Math.random, teamMode = 'versus') {
  if (!players.length) return random() < .5 ? 0 : 1;
  if (teamMode === 'coop') return (players.find(p => p.id === 0) || players[0]).team;
  const blue = players.filter(p => p.team === 0).length;
  const red = players.length - blue;
  return blue === red ? players[0].team : blue < red ? 0 : 1;
}

export { getLengthTier };

export function getMechLength(mech) {
  if (!mech) return 1;
  if (Number.isFinite(mech.powerLen)) {
    return Math.max(1, Math.max(mech.powerLen, (mech.body?.length || 0) + 1));
  }
  return (mech.body?.length || 0) + 1;
}

export function getMechTier(mech) {
  return getLengthTier(getMechLength(mech));
}

// Battle, cooldown ring and loadout all use the same interval. An ordinary
// attack has its own cadence and is not sped up by the velocity seal.
export function skillCooldown(skill, unit) {
  const reduction = skill.id === 'frenzy' ? getMechTier(unit).frenzyCdReduction : 0;
  const mult = CORE_MODULES[unit?.coreMod]?.cdrMult || 1;
  return Math.round((skill.cd - reduction) * mult * 100) / 100;
}
