import {
  ARENA_FOUNTAINS,
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_ROSTER,
  MAX_SNAKE_LENGTH,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { buildBalanced5v5Roster } from '../core/roster.js';
import { createSnake } from './unit.js';
import { syncSnakeMaxHp } from './combat.js';

export function getFountainSpawnPoint(team, slotIndex = 0) {
  const t = team === 1 ? 1 : 0;
  const f = ARENA_FOUNTAINS?.[t] || ARENA_FOUNTAINS?.[0] || {
    x: t === 1 ? WORLD_W - 200 : 200,
    y: t === 1 ? 200 : WORLD_H - 200,
    r: 140,
  };
  const centerAng = Math.atan2(WORLD_H * 0.5 - f.y, WORLD_W * 0.5 - f.x);
  const fan = ((slotIndex % 5) - 2) * 0.34;
  const rad = slotIndex === 0 ? 44 : 48 + (slotIndex % 2) * 30;
  const minB = HEAD_R + 18;
  const x = clamp(f.x + Math.cos(centerAng + fan) * rad, minB, WORLD_W - minB);
  const y = clamp(f.y + Math.sin(centerAng + fan) * rad, minB, WORLD_H - minB);
  return { x, y, angle: centerAng };
}

export function createBotUnit(world, x, y, heroIdx, team, length = 5) {
  const local = world.getLocalSnake();
  const angle = local ? Math.atan2(local.y - y, local.x - x) : 0;
  const hIdx = ((heroIdx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length;
  const st = world.getHeroStat(team, hIdx) || { kills: 0, deaths: 0, assists: 0, damageDealt: 0, healingDone: 0 };
  const bot = createSnake({
    id: `bot_${world.nextBotId++}`,
    kind: 'bot',
    playerId: -1,
    team,
    heroIdx: hIdx,
    x,
    y,
    angle,
    length: Math.max(5, Math.min(MAX_SNAKE_LENGTH, length || 5)),
    kills: st.kills,
    deaths: st.deaths,
  });
  bot.assists = st.assists || 0;
  bot.damageDealt = st.damageDealt || 0;
  bot.healingDone = st.healingDone || 0;
  syncSnakeMaxHp(bot, true);
  return bot;
}

export function addRemoteHumanUnit(
  world,
  { playerId = 1, heroIdx = null, team = null, coreMod = 0, label = '', x = null, y = null, angle = null } = {}
) {
  const local = world.getLocalSnake();
  const fallbackIdx = (local?.heroIdx ?? 0) === 1 ? 0 : 1;
  const rIdx = Number.isInteger(heroIdx) ? ((heroIdx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length : fallbackIdx;
  const resolvedTeam = Number.isInteger(team) ? (team === 1 ? 1 : 0) : TEAM_RED;
  const teamHumans = world.snakes.filter((s) => s.kind !== 'bot' && s.team === resolvedTeam).length;
  const fallbackSpawn = getFountainSpawnPoint(resolvedTeam, teamHumans);
  const spawnX = Number.isFinite(x) ? x : fallbackSpawn.x;
  const spawnY = Number.isFinite(y) ? y : fallbackSpawn.y;
  const spawnAng = Number.isFinite(angle) ? angle : fallbackSpawn.angle;

  const sn = createSnake({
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
  syncSnakeMaxHp(sn, true);
  world.snakes.push(sn);
  syncArenaRoster(world);
  return sn;
}

export function convertRemoteHumanToBot(world, playerId) {
  const sn = world.getHumanSnake(playerId);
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
  world.showBanner(`🤖 ${oldName} 已离线，AI 接管 ${hero.name} 继续参战`, '#94a3b8', 2.4);
  world.leaderboardDirty = true;
  return true;
}

export function syncArenaRoster(world) {
  const humans = world.snakes.filter((s) => s.kind !== 'bot');
  const humanEntries = humans.map((h) => ({ heroIdx: h.heroIdx, team: h.team }));
  const { bots } = buildBalanced5v5Roster(humanEntries);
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
  world.snakes = world.snakes.filter((sn) => {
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
    const pt = getFountainSpawnPoint(b.team, slotIdx);
    const bot = createBotUnit(world, pt.x, pt.y, b.heroIdx, b.team);
    bot.angle = pt.angle;
    bot.targetAngle = pt.angle;
    bot.dirX = Math.cos(pt.angle);
    bot.dirY = Math.sin(pt.angle);
    world.snakes.push(bot);
  }
}

export function queueBotRespawn(world, heroIdx, team, delaySec = 4.5, retainLen = 5) {
  const pt = getFountainSpawnPoint(team, world.pendingSpawns.length + 1);
  world.pendingSpawns.push({
    x: pt.x,
    y: pt.y,
    heroIdx: ((heroIdx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length,
    team: team === 1 ? 1 : 0,
    timer: delaySec,
    retainLen: Math.max(5, Math.min(MAX_SNAKE_LENGTH, retainLen || 5)),
  });
}

export function stepPendingSpawns(world, dt) {
  if (world.pendingSpawns.length === 0 && Array.isArray(world.activeBotSpecs) && world.activeBotSpecs.length > 0) {
    let botCount = 0;
    for (let i = 0; i < world.snakes.length; i++) {
      if (world.snakes[i]?.kind === 'bot') botCount++;
    }
    if (botCount >= world.activeBotSpecs.length) return;
  }

  const humans = world.snakes.filter((s) => s.kind !== 'bot');
  const botSpecs = Array.isArray(world.activeBotSpecs) && world.activeBotSpecs.length > 0
    ? world.activeBotSpecs
    : buildBalanced5v5Roster(humans.map((h) => ({ heroIdx: h.heroIdx, team: h.team }))).bots;

  const neededByKey = new Map();
  for (const b of botSpecs) {
    const k = `${b.team}:${b.heroIdx}`;
    neededByKey.set(k, (neededByKey.get(k) || 0) + 1);
  }

  const activeBots = world.snakes.filter((s) => s.kind === 'bot');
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
      let gx = pgh.x;
      let gy = pgh.y;
      const tooCloseEnemyHuman = (px, py) =>
        humans.some((h) => !h.dead && h.team !== pgh.team && Math.hypot(px - h.x, py - h.y) < 280);
      if (tooCloseEnemyHuman(gx, gy) || world.isPointOccupied(gx, gy, HEAD_R + 10)) {
        let safePt = null;
        for (let k = 0; k < 12; k++) {
          const cand = world.pickPointAroundAnchor(820, 1200, HEAD_R + 10) ||
            world.pickPointInWorld(140, HEAD_R + 10, 420);
          if (cand && !tooCloseEnemyHuman(cand.x, cand.y)) {
            safePt = cand;
            break;
          }
        }
        if (safePt) {
          gx = safePt.x;
          gy = safePt.y;
        } else {
          pgh.timer = 0.5;
          continue;
        }
      }
      const timeFloor = Math.min(40, Math.floor((world.simTime || 0) / 15) * 4);
      const spawnLen = Math.max(5, Math.min(MAX_SNAKE_LENGTH, Math.max(pgh.retainLen || 5, timeFloor)));
      world.snakes.push(createBotUnit(world, gx, gy, pgh.heroIdx, pgh.team, spawnLen));
      world.pendingSpawns.splice(i, 1);
      world.leaderboardDirty = true;
    }
  }
}
