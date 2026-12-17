import {
  ARENA_FOUNTAINS,
  COMBAT_DEPTH_CONFIG,
  CORE_MODULES,
  HEAD_R,
  MAX_SNAKE_LENGTH,
  RAINBOW,
  RESPAWN_CONFIG,
  SKILL_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { isAssisted } from '../core/battle-guide.js';
import { isSameTeam } from '../core/roster.js';
import {
  clearGuidance,
  clearSnakeSkillTimers,
  getSnakeLength,
  getSnakeTier,
  resetSnakeTrail,
} from './unit.js';
import { growSnake, healSnake, refundCasterCd, syncSnakeMaxHp } from './progression.js';

export function grantNearbyAssist(world, killer, killerTeam, victimX, victimY, victim = null) {
  const r = SKILL_CONFIG.assistRadius || 520;
  const r2 = r * r;
  const aGrowth = SKILL_CONFIG.assistGrowth || 2;
  const aRefund = SKILL_CONFIG.assistCdRefund || 0.8;
  const nowSim = world.simTime || 0;
  const recentDamagers = victim?._recentDamagers;
  for (const ally of world.snakes) {
    if (!ally || ally.dead || ally === killer || (ally.team ?? TEAM_RED) !== killerTeam) continue;
    const dx = ally.x - victimX;
    const dy = ally.y - victimY;
    const near = dx * dx + dy * dy <= r2;
    const dmgAt = recentDamagers ? recentDamagers.get(ally.id) : undefined;
    const participated = dmgAt !== undefined && nowSim - dmgAt <= 6.0;
    if (near || participated) {
      ally.assists = (ally.assists || 0) + 1;
      if (Number.isInteger(ally.heroIdx)) {
        const ast = world.getHeroStat?.(ally.team, ally.heroIdx) || world.heroStats?.[ally.heroIdx];
        if (ast) ast.assists = (ast.assists || 0) + 1;
      }
      if (ally.playerId >= 0 && world.duelStats?.[ally.playerId]) {
        world.duelStats[ally.playerId].assists = (world.duelStats[ally.playerId].assists || 0) + 1;
      }
      growSnake(world, ally, aGrowth, 2);
      refundCasterCd(ally, aRefund);
      if (ally.id === world.localSnakeId) {
        world.addPopup(ally.x, ally.y - 20, `🤝 助攻 +${aGrowth}星能 · -${aRefund}s CD`, '#7dd3fc', 1.0, 1.0);
      }
    }
  }
}

function streakLabel(c) {
  if (c >= 8) return `🌟 ${c} 连杀 · 超神主宰!`;
  if (c >= 6) return `💥 ${c} 连杀 · 大杀特杀!`;
  if (c === 5) return '👑 五连绝世 · 势不可挡!';
  if (c === 4) return '⚡ 四连超凡!';
  if (c === 3) return '🔥 三连决胜!';
  if (c === 2) return '🔥 双杀!';
  return '';
}

export function grantKillRewards(world, killer, victim, mode = 'cut', explicitVictimStreak = null) {
  if (!world || !killer) return;
  const isLocal = killer.id === world.localSnakeId;
  const isLocalVictim = Boolean(victim && victim.id === world.localSnakeId);
  const isPvp = Boolean(victim && victim.kind !== 'bot');
  const killerTeam = killer.team ?? TEAM_BLUE;
  const victimTeam = victim?.team ?? (killerTeam === TEAM_BLUE ? TEAM_RED : TEAM_BLUE);
  const victimStreak = Number.isFinite(explicitVictimStreak) ? explicitVictimStreak : (victim?.streak || 0);

  killer.kills = (killer.kills || 0) + 1;
  world.recordTeamKill(killer.id, killerTeam, true);

  let isFirstBlood = false;
  if (!world.firstBloodDone && world.state === 'playing') {
    world.firstBloodDone = true;
    isFirstBlood = true;
    const vx = victim?.x ?? killer.x;
    const vy = victim?.y ?? killer.y;
    world.showBanner(`🩸 第一滴血 · ${killer.name} 率先破局！`, '#fde047', 2.4);
    world.pushNetFx('firstBlood', killer.playerId >= 0 ? killer.playerId : -1, vx, vy, killer.heroIdx ?? 0);
  }

  let combo = 0;
  if (killer.playerId >= 0 && world.duelStats?.[killer.playerId]) {
    const stats = world.duelStats[killer.playerId];
    if (isPvp) stats.pvpKills += 1;
    else stats.botKills += 1;
    stats.comboCount += 1;
    stats.comboTimer = 8.0;
    if (stats.comboCount > stats.maxCombo) stats.maxCombo = stats.comboCount;
    combo = stats.comboCount;
  }

  killer.streak = (killer.streak || 0) + 1;
  if (killer.streak > (killer.maxStreak || 0)) killer.maxStreak = killer.streak;
  refundCasterCd(killer, 1.0, 2);

  let activeCombo = killer.streak;
  if (killer.kind !== 'bot') {
    if (isLocal) {
      world.comboCount = killer.streak;
      world.comboTimer = 8.0;
      if (world.comboCount > world.maxCombo) world.maxCombo = world.comboCount;
    }
    activeCombo = isLocal ? world.comboCount : (combo || killer.streak);
    if (isLocal) {
      world.pushVibrate(activeCombo >= 2 ? [20, 30, 32] : 20);
    }
    if (activeCombo >= 2) {
      if (activeCombo >= 3 && (killer.skillCooldowns[2] || 0) > 0) {
        killer.skillCooldowns[2] = Math.max(0, killer.skillCooldowns[2] - 1.5);
      }
      if (isLocal) {
        world.pushSound('streak', activeCombo);
        const lbl = streakLabel(activeCombo);
        if (lbl) world.showBanner(lbl, activeCombo >= 5 ? '#f59e0b' : '#fde047', 2.2);
      }
      if (killer.playerId >= 0) {
        world.pushNetFx('streak', killer.playerId, killer.x, killer.y, activeCombo);
      }
    }
  } else {
    if (activeCombo >= 3 && (killer.skillCooldowns[2] || 0) > 0) {
      killer.skillCooldowns[2] = Math.max(0, killer.skillCooldowns[2] - 1.5);
    }
  }

  const shutdownMin = COMBAT_DEPTH_CONFIG?.shutdownMinStreak ?? 3;
  let shutdownBounty = 0;
  if (victim && victimStreak >= shutdownMin) {
    const maxBounty = COMBAT_DEPTH_CONFIG?.shutdownMaxBonus ?? 8;
    shutdownBounty = Math.min(maxBounty, victimStreak * 2);
    growSnake(world, killer, shutdownBounty, 3);
    refundCasterCd(killer, COMBAT_DEPTH_CONFIG?.shutdownCdRefund ?? 1.5, -1);
    healSnake(world, killer, COMBAT_DEPTH_CONFIG?.shutdownHeal ?? 22, '#fde047', killer);
    world.showBanner?.(`💰 终结赏金！${killer.name} 终结了 ${victim.name}（${victimStreak}连杀）+${shutdownBounty}星能`, '#fde047', 2.6);
    world.pushSound?.('shutdown');
    world.addMinimapPing?.(victim.x, victim.y, '#fde047', 30, 1.6);
  }

  world.pushKillFeed?.({
    killerName: killer.name || '英雄',
    killerTeam,
    victimName: victim?.name || '敌方',
    victimTeam,
    streak: activeCombo,
    firstBlood: isFirstBlood,
    shutdown: victimStreak >= shutdownMin ? victimStreak : 0,
    isLocalInvolved: isLocal || isLocalVictim,
  });

  const kTier = getSnakeTier(killer);
  const victimLen = victim ? getSnakeLength(victim) : 5;
  let killGain = Math.min(SKILL_CONFIG.killGrowthMax || 10, Math.max(SKILL_CONFIG.killGrowthBase || 4, Math.floor(victimLen / 3)));
  if ((killer.greedTimer || 0) > 0) {
    killGain += (SKILL_CONFIG.greedKillBonusGrowth || 3);
    refundCasterCd(killer, SKILL_CONFIG.greedKillCdRefund || 2.5);
  }
  const modKillRefund = CORE_MODULES[killer.coreMod]?.killCdRefund || 0;
  if (modKillRefund > 0) {
    refundCasterCd(killer, modKillRefund, 2);
  }
  if ((killer.frenzyTimer || 0) > 0) {
    killer.frenzyTimer += kTier.frenzyKillExtend || 1.0;
    if ((kTier.evoStage || 0) >= 3) {
      killGain += 2;
      if (typeof world.addShockwave === 'function') {
        world.addShockwave(killer.x, killer.y, 150, '#f43f5e', 'ring', { radius: 14, alpha: 0.75 });
      } else {
        world.shockwaves.push({ x: killer.x, y: killer.y, radius: 14, maxRadius: 150, color: '#f43f5e', alpha: 0.75 });
      }
      for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
        const ar = world.barrageArrows[ai];
        if (ar.owner !== killer.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== killerTeam && Math.hypot(ar.x - killer.x, ar.y - killer.y) <= 150) {
          world.barrageArrows.splice(ai, 1);
        }
      }
    }
  }

  growSnake(world, killer, killGain, 2);
  if (victim && Number.isFinite(victim.x) && Number.isFinite(victim.y)) {
    grantNearbyAssist(world, killer, killerTeam, victim.x, victim.y, victim);
    world.spawnDeathOrbs?.(victim.x, victim.y, victim.heroIdx);
  }

  if (killer.playerId >= 0 && victim) {
    world.pushNetKill(killer.playerId, isPvp ? 'opp' : 'bot', victim.x, victim.y, combo || 1);
  } else if (victim && world.duelMode) {
    const packed = ((killer.heroIdx ?? 0) & 0x0f) | ((killerTeam & 1) << 4) | (((victim.heroIdx ?? 0) & 0x0f) << 5) | ((victimTeam & 1) << 9);
    world.pushNetFx('botKill', -1, victim.x, victim.y, packed);
  }

  if (isLocal && victim && victim.id) {
    const verb = mode === 'blaze' ? '🔥 烈焰地雷炸杀' : mode === 'sniper' ? '🎯 狙光击杀' : mode === 'barrage' ? '🏹 箭雨击杀' : '💥 击杀敌方';
    const greedTag = (killer.greedTimer || 0) > 0 ? ' · 👑+2星能减CD' : '';
    const bountyTag = shutdownBounty > 0 ? ` · 💰终结+${shutdownBounty}★` : '';
    world.addPopup(
      victim.x,
      victim.y - 12,
      `${verb} ×${world.comboCount}${greedTag}${bountyTag}`,
      '#fde047',
      shutdownBounty > 0 ? 1.42 : 1.28,
      1.5
    );
    world.pushSound('slay');
    world.pushVibrate([25, 25, 40]);
    world.pushShake(10, 0.32);
  }
}

export function getRespawnDelay(simTime = 0) {
  const base = RESPAWN_CONFIG?.baseSec ?? 4.5;
  const step = RESPAWN_CONFIG?.stepSec ?? 1.5;
  const interval = RESPAWN_CONFIG?.stepIntervalSec ?? 45;
  const maxSec = RESPAWN_CONFIG?.maxSec ?? 12.0;
  const steps = Math.floor(Math.max(0, simTime) / Math.max(1, interval));
  return Number(clamp(base + steps * step, base, maxSec).toFixed(2));
}

export function respawnHumanSnake(world, snake, reason = '阵亡') {
  if (!world || !snake) return;
  const prevLen = getSnakeLength(snake);
  const timeFloor = Math.min(40, Math.floor((world?.simTime || 0) / 15) * 4);
  const retainedLen = Math.max(5, Math.min(MAX_SNAKE_LENGTH, Math.max(timeFloor, Math.round(prevLen * 0.6))));

  const fountain = ARENA_FOUNTAINS?.[snake.team === 1 ? 1 : 0] || ARENA_FOUNTAINS?.[0];
  let pt = null;
  if (fountain && Number.isFinite(fountain.x) && Number.isFinite(fountain.y)) {
    const minB = HEAD_R + 18;
    const random = world.random ?? Math.random;
    for (let attempt = 0; attempt < 6; attempt++) {
      const ang = (attempt / 6) * Math.PI * 2 + random() * 0.8;
      const rad = 22 + random() * Math.max(20, (fountain.r || 165) * 0.42);
      const cand = {
        x: clamp(fountain.x + Math.cos(ang) * rad, minB, WORLD_W - minB),
        y: clamp(fountain.y + Math.sin(ang) * rad, minB, WORLD_H - minB),
      };
      if (!world.isPointOccupied?.(cand.x, cand.y, 40)) {
        pt = cand;
        break;
      }
    }
    if (!pt) {
      pt = {
        x: clamp(fountain.x, minB, WORLD_W - minB),
        y: clamp(fountain.y, minB, WORLD_H - minB),
      };
    }
  }
  if (!pt) pt = world.pickSafeSpawn?.(null) || { x: WORLD_W * 0.5, y: WORLD_H * 0.5 };

  const angle = Math.atan2(WORLD_H * 0.5 - pt.y, WORLD_W * 0.5 - pt.x);
  const minB = HEAD_R + 12;
  const maxX = WORLD_W - HEAD_R - 12;
  const maxY = WORLD_H - HEAD_R - 12;
  snake.dead = false;
  snake.respawnTimer = 0;
  snake.respawnMaxTimer = 0;
  snake.x = clamp(pt.x, minB, maxX);
  snake.y = clamp(pt.y, minB, maxY);
  snake.angle = angle;
  snake.targetAngle = angle;
  snake.dirX = Math.cos(angle);
  snake.dirY = Math.sin(angle);
  snake.powerLen = retainedLen;
  snake.body = [];
  if (snake.trail && typeof snake.trail.clear === 'function' && typeof snake.trail.pushHead === 'function') {
    snake.trail.clear();
    snake.trail.pushHead(snake.x, snake.y);
  } else {
    snake.trail = resetSnakeTrail(snake.x, snake.y, angle, 0);
  }
  clearSnakeSkillTimers(snake);
  syncSnakeMaxHp(snake, true);
  snake.shieldCharges = 0;
  snake.growthTier = getSnakeTier(snake).tier;
  snake.streak = 0;
  snake.attackCd = 0;
  snake.attackCombo = 0;
  snake.attackAnimTimer = 0;
  snake.attackAimAngle = angle;
  snake.ghostSiphonCd = 0;
  snake._ghostSiphonRefunds = 0;
  snake.barrageCd = 0;
  snake.sniperCd = 0;
  snake.blazeDropCd = 0;
  snake.pulseCd = 0;
  snake.greedPulseCd = 0;
  snake.frenzyZapCd = 0;
  snake.dashVx = 0;
  snake.dashVy = 0;
  snake.dashTimer = 0;
  snake.dashMaxTimer = 0;
  snake.dashWallPass = false;
  snake.castAnimTimer = 0;
  snake.pulsePushX = 0;
  snake.pulsePushY = 0;
  snake.pulsePushTime = 0;
  snake.pulseContactGrace = 0;
  snake.pulsePlayerSafe = false;
  snake.pulseSafeOwnerId = null;
  snake._fountainLaserAcc = 0;
  snake.lastAttackerId = null;
  snake.lastAttackerTeam = -1;
  snake.lastAttackerHeroIdx = -1;
  snake.lastAttackerTime = -999;
  if (snake._recentDamagers?.clear) snake._recentDamagers.clear();
  if (snake.grazeCooldowns?.clear) snake.grazeCooldowns.clear();
  snake.spawnProtectTimer = SKILL_CONFIG.spawnProtect;
  snake.coverUsed = false;
  if (isAssisted(world, snake)) {
    snake.hasteTimer = Math.max(snake.hasteTimer || 0, 3.2);
  }
  snake.recentDamageTimer = 0;
  snake.recentHits = 0;
  snake.dmgRec = { basic: 0, skill: 0, env: 0, lastAt: world?.simTime || 0 };
  snake.deathBreakdown = null;
  snake.moveThrottle = snake.kind === 'bot' ? 1 : 0;
  snake.lastSpeed = 0;
  snake.recoverCd = 0;
  snake.recoverReadyTimer = 0;
  snake.recoverDeniedTimer = 0;
  snake.skillCooldowns = [0, 0, 0];
  snake.skillBuffers = [0, 0, 0];
  snake.skillBufferAims = [null, null, null];
  if (snake.input) {
    snake.input.angle = angle;
    snake.input.moveThrottle = 0;
    snake.input.s1Queued = false;
    snake.input.s2Queued = false;
    snake.input.fQueued = false;
    snake.input.recQueued = false;
    snake.input.attackHeld = false;
    snake.input.attackQueued = false;
    snake.input.attackAimAngle = null;
  }
  world.sniperBeams = world.sniperBeams.filter((b) => !(b.owner === snake.id && !b.fired));
  if (snake.id === world.localSnakeId) {
    world.comboCount = 0;
    world.comboTimer = 0;
    world.snapCameraToLocal?.();
    const cleanReason = reason ? String(reason).replace(/^被/, '') : '';
    const msg = cleanReason
      ? `⛲ 泉水重构完成（遭${cleanReason} · 保留 ${retainedLen} 星能）`
      : `⛲ 泉水重构完毕，满血重返峡谷！`;
    world.showBanner?.(msg, '#38bdf8', 1.8);
    world.addPopup?.(snake.x, snake.y - 22, `⛲ 泉水满血返场 (${retainedLen}★)`, '#38bdf8', 1.12, 1.3);
  }
}

export function markSnakeDeadForRespawn(world, snake, reason = '阵亡') {
  if (!world || !snake || snake.dead) return;
  const assisted = isAssisted(world, snake);
  const delay = assisted ? Math.min(3.5, 2.3 + Math.floor(world.simTime / 60) * .4)
    : getRespawnDelay(world.simTime || 0);
  clearGuidance(snake);
  const deathX = snake.x;
  const deathY = snake.y;
  snake.dead = true;
  snake.hp = 0;
  snake.respawnTimer = delay;
  snake.respawnMaxTimer = delay;
  snake.streak = 0;
  snake.dashVx = 0;
  snake.dashVy = 0;
  snake.dashTimer = 0;
  snake.dashMaxTimer = 0;
  snake.dashWallPass = false;
  snake.abilityWindup = 0;
  snake.pulsePushTime = 0;
  clearSnakeSkillTimers(snake);
  world.sniperBeams = world.sniperBeams.filter((b) => !(b.owner === snake.id && !b.fired));
  if (snake.input) {
    snake.input.moveThrottle = 0;
    snake.input.s1Queued = false;
    snake.input.s2Queued = false;
    snake.input.fQueued = false;
    snake.input.recQueued = false;
    snake.input.attackHeld = false;
    snake.input.attackQueued = false;
  }
  if (snake.id === world.localSnakeId) {
    world.comboCount = 0;
    world.comboTimer = 0;
    if (typeof world.addShockwave === 'function') {
      world.addShockwave(deathX, deathY, 150, '#fb7185', 'ring', { radius: 14, alpha: 0.95 });
    } else {
      world.shockwaves.push({ x: deathX, y: deathY, radius: 14, maxRadius: 150, color: '#fb7185', alpha: 0.95 });
    }
    const cleanReason = String(reason || '阵亡').replace(/^被/, '');
    world.showBanner?.(`💥 遭${cleanReason} · ${delay.toFixed(1)}s 后于泉水复活`, '#fda4af', 2.2);
    world.addPopup(deathX, deathY - 18, `⏳ ${delay.toFixed(1)}s 后泉水复活`, '#fda4af', 1.15, 1.35);
    world.pushSound('gameover');
    world.pushVibrate([30, 20, 40]);
    world.pushShake(8, 0.28);
  }
}

export function handleSnakeDeath(world, victim, killerId, reason = '被击杀', mode = 'cut', opts = {}) {
  if (!world || !victim || victim.dead) return;
  if (Array.isArray(world.snakes) && !world.snakes.includes(victim)) return;
  const deathX = victim.x;
  const deathY = victim.y;
  const killer = killerId ? world.getSnakeById(killerId) : null;
  const victimStreak = victim.streak || 0;
  victim.deathKillerName = killer?.name || '';
  victim.deathReason = reason || '';
  const rec = victim.dmgRec || {};
  const bDmg = Math.max(0, rec.basic || 0);
  const sDmg = Math.max(0, rec.skill || 0);
  const eDmg = Math.max(0, rec.env || 0);
  const totDmg = bDmg + sDmg + eDmg;
  if (totDmg > 0) {
    const basicPct = Math.round((bDmg / totDmg) * 100);
    const skillPct = Math.min(100 - basicPct, Math.round((sDmg / totDmg) * 100));
    const envPct = Math.max(0, 100 - basicPct - skillPct);
    victim.deathBreakdown = { basicPct, skillPct, envPct, total: Math.round(totDmg) };
  } else {
    victim.deathBreakdown = null;
  }

  victim.deaths = (victim.deaths || 0) + 1;
  world.recordHeroDeath(victim.heroIdx, victim.team);
  if (victim.playerId >= 0 && world.duelStats?.[victim.playerId]) {
    world.duelStats[victim.playerId].deaths += 1;
    world.duelStats[victim.playerId].comboCount = 0;
    world.duelStats[victim.playerId].comboTimer = 0;
  }

  world.addGroundDecal?.(deathX, deathY, 34, 'scorch', victim.team === TEAM_BLUE ? '#38bdf8' : '#f97316', 9.0);
  world.spawnBurst(deathX, deathY, RAINBOW, victim.kind === 'bot' ? 16 : 18);
  const ringMax = killer?.id === world.localSnakeId ? 128 : 110;
  const ringCol = killer?.id === world.localSnakeId ? '#fde047' : '#94a3b8';
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(deathX, deathY, ringMax, ringCol, 'ring', { radius: 10, alpha: 0.9 });
  } else {
    world.shockwaves.push({ x: deathX, y: deathY, radius: 10, maxRadius: ringMax, color: ringCol, alpha: 0.9 });
  }

  if (killer && killer !== victim && !isSameTeam(killer, victim)) {
    grantKillRewards(world, killer, victim, mode, victimStreak);
  } else if (!killer && Number.isInteger(opts.ownerTeam) && opts.ownerTeam !== (victim.team ?? TEAM_RED)) {
    const fallbackTeam = opts.ownerTeam === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    world.teamKills[fallbackTeam] = (world.teamKills[fallbackTeam] || 0) + 1;
    if (Number.isInteger(opts.killerHeroIdx) && opts.killerHeroIdx >= 0) {
      const kst = world.getHeroStat?.(fallbackTeam, opts.killerHeroIdx) || world.heroStats?.[opts.killerHeroIdx];
      if (kst) kst.kills += 1;
    }
    world.uiDirty = true;
    world.leaderboardDirty = true;
    if (Number.isFinite(deathX) && Number.isFinite(deathY)) {
      grantNearbyAssist(world, null, fallbackTeam, deathX, deathY, victim);
    }
  }

  if (victim.playerId >= 0) {
    world.pushNetDeath(victim.playerId, reason, deathX, deathY);
  }

  if (world.checkTeamVictory() || (!world.duelMode && world.state !== 'playing')) return;

  markSnakeDeadForRespawn(world, victim, reason);
}
