import {
  DEFAULT_HERO_IDX,
  BEAST_SPACING,
  HERO_ROSTER,
  MAX_MECH_LENGTH,
  viewLane,
  TEAM_RED,
} from '../core/constants.js';
import { settleFooting } from '../core/footing.js';
import { getFountainSpawnPoint } from '../core/valley.js';
import { buildBalanced5v5Roster } from '../core/roster.js';
import { createMech } from './unit.js';
import { syncMechMaxHp } from './combat.js';

export function createBotUnit(world, x, y, heroIdx, team, length = 5) {
  const local = world.getLocalMech();
  const angle = local ? Math.atan2(local.y - y, local.x - x) : 0;
  const hIdx = ((heroIdx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length;
  const st = world.getHeroStat(team, hIdx) || { kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 };
  const bot = createMech({
    id: `bot_${world.nextBotId++}`,
    kind: 'bot',
    playerId: -1,
    team,
    heroIdx: hIdx,
    x,
    y,
    angle,
    length: Math.max(5, Math.min(MAX_MECH_LENGTH, length || 5)),
    kills: st.kills,
    deaths: st.deaths,
  });
  bot.assists = st.assists || 0;
  bot.damageDealt = st.damageDealt || 0;
  bot.healingDone = st.healingDone || 0;
  syncMechMaxHp(bot, true);
  return bot;
}

export function addRemoteHumanUnit(
  world,
  { playerId = 1, heroIdx = null, team = null, coreMod = 0, label = '', x = null, y = null, angle = null } = {}
) {
  const local = world.getLocalMech();
  const fallbackIdx = (local?.heroIdx ?? 0) === 1 ? 0 : 1;
  const rIdx = Number.isInteger(heroIdx) ? ((heroIdx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length : fallbackIdx;
  const resolvedTeam = Number.isInteger(team) ? (team === 1 ? 1 : 0) : TEAM_RED;
  const teamHumans = world.mechs.filter((s) => s.kind !== 'bot' && s.team === resolvedTeam).length;
  const fallbackSpawn = getFountainSpawnPoint(resolvedTeam, teamHumans);
  const spawnX = Number.isFinite(x) ? x : fallbackSpawn.x;
  const spawnY = Number.isFinite(y) ? y : fallbackSpawn.y;
  const spawnAng = Number.isFinite(angle) ? angle : fallbackSpawn.angle;

  const sn = createMech({
    id: `remote_${playerId}`,
    kind: 'remote',
    playerId,
    name: label || HERO_ROSTER[rIdx]?.name || `玩家 ${playerId + 1}`,
    team: resolvedTeam,
    heroIdx: rIdx,
    coreMod: Number.isInteger(coreMod) ? coreMod : 0,
    x: spawnX,
    y: spawnY,
    angle: spawnAng,
    length: 5,
  });
  syncMechMaxHp(sn, true);
  world.mechs.push(sn);
  syncArenaRoster(world);
  return sn;
}

export function convertRemoteHumanToBot(world, playerId) {
  const sn = world.getHumanMech(playerId);
  if (!sn || sn.kind === 'local') return false;
  const oldName = sn.name;
  const hero = HERO_ROSTER[sn.heroIdx] || HERO_ROSTER[DEFAULT_HERO_IDX];
  sn.id = `bot_${world.nextBotId++}`;
  sn.kind = 'bot';
  sn.playerId = -1;
  sn.name = hero.name;
  sn.skillCooldowns[2] = Math.max(sn.skillCooldowns[2] || 0, 2.0);
  sn.abilityCooldown = sn.skillCooldowns[2];
  sn.abilityWindup = 0;
  if (Array.isArray(world.activeBotSpecs)) {
    world.activeBotSpecs.push({ team: sn.team, heroIdx: sn.heroIdx, role: sn.role });
  }
  world.showBanner(`${oldName} 离线 · AI 接管${hero.name}`, '#94a3b8', 2.4);
  world.leaderboardDirty = true;
  return true;
}

export function syncArenaRoster(world) {
  const humans = world.mechs.filter((s) => s.kind !== 'bot').sort((a, b) => a.playerId - b.playerId);
  const humanEntries = humans.map((h) => ({ heroIdx: h.heroIdx, team: h.team }));
  const { bots } = buildBalanced5v5Roster(humanEntries, world.rosterSeed);
  world.activeBotSpecs = bots;

  const neededByKey = new Map();
  for (const b of bots) {
    const k = `${b.team}:${b.heroIdx}`;
    neededByKey.set(k, (neededByKey.get(k) || 0) + 1);
  }

  const activeByKey = new Map();
  const teamSlotCount = [
    humans.filter((h) => h.team === 0).length,
    humans.filter((h) => h.team === 1).length,
  ];
  world.mechs = world.mechs.filter((sn) => {
    if (sn.kind !== 'bot') return true;
    const k = `${sn.team}:${sn.heroIdx}`;
    const need = neededByKey.get(k) || 0;
    const have = activeByKey.get(k) || 0;
    if (have >= need) return false;
    activeByKey.set(k, have + 1);
    teamSlotCount[sn.team === 1 ? 1 : 0] += 1;
    return true;
  });

  world.pendingSpawns = world.pendingSpawns.filter((p) => {
    const k = `${p.team}:${p.heroIdx}`;
    const need = neededByKey.get(k) || 0;
    const have = activeByKey.get(k) || 0;
    if (have >= need) return false;
    activeByKey.set(k, have + 1);
    return true;
  });

  for (const b of bots) {
    const k = `${b.team}:${b.heroIdx}`;
    const have = activeByKey.get(k) || 0;
    const need = neededByKey.get(k) || 0;
    if (have >= need) continue;
    activeByKey.set(k, have + 1);
    const tIdx = b.team === 1 ? 1 : 0;
    const slotIdx = teamSlotCount[tIdx]++;
    const pt = getFountainSpawnPoint(b.team, slotIdx, world.mechs);
    const bot = createBotUnit(world, pt.x, pt.y, b.heroIdx, b.team);
    bot.angle = pt.angle;
    bot.targetAngle = pt.angle;
    bot.dirX = Math.cos(pt.angle);
    bot.dirY = Math.sin(pt.angle);
    settleFooting(world, bot);
    world.mechs.push(bot);
  }

  // Keep the pilot free to change lanes. Send one bot down each flank,
  // favouring a bruiser up top and a ranged hero at the bottom.
  for (const team of [0, 1]) {
    const allies = world.mechs.filter(m => m.team === team);
    for (const m of allies) {
      m.lane = 'mid';
      m.openingCamp = null;
    }
    for (const [lane, role] of [['top', 'warrior'], ['bottom', 'marksman']]) {
      const available = allies.filter(m => m.kind === 'bot' && m.lane === 'mid');
      const guard = available.find(m => m.role === role) || available[available.length - 1];
      if (guard) guard.lane = viewLane(lane, team);
    }
    // One opening hunter, leaving the other camp for the player. A lane
    // guard never abandons the first wave for a buff on the other road.
    const center = allies.filter(m => m.kind === 'bot' && m.lane === 'mid');
    const hunter = center.find(m => m.role === 'assassin') || center[0];
    if (hunter) hunter.openingCamp = hunter.role === 'assassin' ? 'red_buff' : 'blue_buff';
  }
}

export function queueBotRespawn(world, heroIdx, team, delaySec = 4.5, retainLen = 5) {
  const pt = getFountainSpawnPoint(team, 0, [...world.mechs, ...world.pendingSpawns]);
  world.pendingSpawns.push({
    x: pt.x,
    y: pt.y,
    heroIdx: ((heroIdx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length,
    team: team === 1 ? 1 : 0,
    timer: delaySec,
    retainLen: Math.max(5, Math.min(MAX_MECH_LENGTH, retainLen || 5)),
  });
}

export function stepPendingSpawns(world, dt) {
  // A drill owns its roster. Waiting or practicing a long combo must not
  // fill the empty seats with a second live match.
  if (world.practice) return;
  if (world.pendingSpawns.length === 0 && Array.isArray(world.activeBotSpecs) && world.activeBotSpecs.length > 0) {
    let botCount = 0;
    for (let i = 0; i < world.mechs.length; i++) {
      if (world.mechs[i]?.kind === 'bot') botCount++;
    }
    if (botCount >= world.activeBotSpecs.length) return;
  }

  const humans = world.mechs.filter((s) => s.kind !== 'bot').sort((a, b) => a.playerId - b.playerId);
  const botSpecs = Array.isArray(world.activeBotSpecs) && world.activeBotSpecs.length > 0
    ? world.activeBotSpecs
    : buildBalanced5v5Roster(humans, world.rosterSeed).bots;

  const neededByKey = new Map();
  for (const b of botSpecs) {
    const k = `${b.team}:${b.heroIdx}`;
    neededByKey.set(k, (neededByKey.get(k) || 0) + 1);
  }

  const activeBots = world.mechs.filter((s) => s.kind === 'bot');
  if (activeBots.length + world.pendingSpawns.length < botSpecs.length) {
    const present = new Map();
    for (const b of activeBots) present.set(`${b.team}:${b.heroIdx}`, (present.get(`${b.team}:${b.heroIdx}`) || 0) + 1);
    for (const p of world.pendingSpawns) present.set(`${p.team}:${p.heroIdx}`, (present.get(`${p.team}:${p.heroIdx}`) || 0) + 1);
    for (const b of botSpecs) {
      const k = `${b.team}:${b.heroIdx}`;
      const cur = present.get(k) || 0;
      const need = neededByKey.get(k) || 0;
      if (cur < need) {
        present.set(k, cur + 1);
        queueBotRespawn(world, b.heroIdx, b.team, 3.0);
      }
    }
  }

  for (let i = world.pendingSpawns.length - 1; i >= 0; i--) {
    const pgh = world.pendingSpawns[i];
    pgh.timer -= dt;
    if (pgh.timer <= 0) {
      // Keep the announced spot unless a living unit has moved onto it.
      const occupied = world.mechs.some(m => !m.dead && Math.hypot(m.x - pgh.x, m.y - pgh.y) < BEAST_SPACING);
      const pt = occupied ? getFountainSpawnPoint(pgh.team, 0, world.mechs) : pgh;
      const spawnLen = pgh.retainLen || 5;
      const bot = createBotUnit(world, pt.x, pt.y, pgh.heroIdx, pgh.team, spawnLen);
      settleFooting(world, bot);
      world.mechs.push(bot);
      world.pendingSpawns.splice(i, 1);
      world.leaderboardDirty = true;
    }
  }
}
