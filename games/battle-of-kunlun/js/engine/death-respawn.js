import { publishField, recentField, leaveCue } from '../core/field-events.js';
import { newDamageRecord, deathRecap } from '../core/death-recap.js';
import { recordDefeat, recordNote } from '../core/battle-log.js';
import {
  COMBAT_DEPTH_CONFIG,
  CORE_MODULES,
  MAX_MECH_LENGTH,
  RAINBOW,
  RESPAWN_CONFIG,
  SKILL_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { contributors } from './contribution.js';
import { screenSubject, watchingActor } from '../core/director.js';
import { followArrival } from './world-camera.js';
import { clamp } from '../core/math.js';
import { settleFooting } from '../core/footing.js';
import { getFountainSpawnPoint } from '../core/valley.js';
import { hasBlessing, isAssisted, streakLabel } from '../core/battle-guide.js';
import { isSameTeam, teamPalette } from '../core/roster.js';
import {
  clearGuidance,
  clearQueuedActions,
  clearMechSkillTimers,
  getMechLength,
  getMechTier,
  resetMechTrail,
} from './unit.js';
import { growMech, healMech, refundCasterCd, syncMechMaxHp } from './progression.js';

export function grantNearbyAssist(world, killer, killerTeam, victimX, victimY, victim = null) {
  const { assistRadius, assistGrowth, assistCdRefund } = SKILL_CONFIG;
  const { helpers, attackers, cutoff } = contributors(world, killerTeam, killer, victim?._recentDamagers);
  const lead = Math.max(victim ? getMechTier(victim).level : 0, killer ? getMechTier(killer).level : 0);
  for (const ally of world.mechs) {
    if (!ally || ally === killer || ally.team !== killerTeam) continue;
    const savedAlly = helpers.has(ally.id);
    const active = savedAlly || attackers?.get(ally.id) >= cutoff;
    const near = (ally.x - victimX) ** 2 + (ally.y - victimY) ** 2 <= assistRadius ** 2;
    if (!active && (!near || ally.dead)) continue;

    ally.assists = (ally.assists || 0) + 1;
    if (Number.isInteger(ally.heroIdx)) {
      const stat = world.getHeroStat?.(ally.team, ally.heroIdx) || world.heroStats?.[ally.heroIdx];
      if (stat) stat.assists = (stat.assists || 0) + 1;
    }
    const seat = ally.playerId >= 0 && world.duelStats?.[ally.playerId];
    if (seat) seat.assists = (seat.assists || 0) + 1;
    const catchUp = active ? clamp(lead - getMechTier(ally).level, 0, 5) : 0;
    growMech(world, ally, assistGrowth + catchUp + (active ? 2 : 0) + (savedAlly ? 1 : 0), 2);
    if (ally.dead) continue;
    refundCasterCd(ally, assistCdRefund);
    if (watchingActor(world, ally)) world.addPopup(ally.x, ally.y, '助攻', '#7dd3fc', 1, 1);
  }
}

export function grantKillRewards(world, killer, victim, mode = 'cut', explicitVictimStreak = null) {
  if (!world || !killer) return;
  const isLocal = killer.id === world.localMechId;
  const killerName = world.cinema ? killer.skin?.name || killer.name : killer.name;
  const victimName = world.cinema ? victim?.skin?.name || victim?.name : victim?.name;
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
    world.showBanner(`首杀 · ${killerName}`, '#fde047', 2.4);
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
  const personalBest = killer.streak > (killer.maxStreak || 0);
  if (personalBest) killer.maxStreak = killer.streak;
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
    growMech(world, killer, shutdownBounty, 3);
    refundCasterCd(killer, COMBAT_DEPTH_CONFIG?.shutdownCdRefund ?? 1.5, -1);
    healMech(world, killer, COMBAT_DEPTH_CONFIG?.shutdownHeal ?? 22, '#fde047', killer);
    world.showBanner?.(`${killerName} 终结 ${victimStreak} 连杀 · 经验 +${shutdownBounty}`, '#fde047', 2.6);
    world.pushSound?.('shutdown');
    world.addMinimapPing?.(victim.x, victim.y, '#fde047', 30, 1.6);
  }

  const badge = shutdownBounty > 0 ? 'shutdown' : isFirstBlood ? 'first'
    : ['', '', 'double', 'triple', 'quad', 'penta'][Math.min(5, activeCombo)] || '';
  const cover = recentField(world, 'conceal', victim, 570, 3, killer);
  if (cover) {
    // The killer may already have moved. Take the two observed points
    // before publishing into the same short, reusable event ring.
    const seen = leaveCue(world, 'reversal', cover, victim, 1 << killer.team);
    publishField(world, 'reversal', victim, 1, killer);
    if (seen & (1 << killer.team)) recordNote(world, killer, 'reversal', victim);
  }
  world.cinema?.defeat(killer, victim, badge, personalBest ? killer.streak : 0);
  recordDefeat(world, victim, killer, {}, badge);
  world.pushKillFeed?.({
    killerName: killerName || '神兽',
    killerTeam,
    victimName: victimName || '敌方',
    victimTeam,
    streak: activeCombo,
    firstBlood: isFirstBlood,
    shutdown: victimStreak >= shutdownMin ? victimStreak : 0,
    isLocalInvolved: watchingActor(world, killer) || Boolean(victim && watchingActor(world, victim)),
  });

  const kTier = getMechTier(killer);
  const gap = victim ? getMechTier(victim).level - kTier.level : 0;
  let killGain = clamp(SKILL_CONFIG.killGrowthBase + gap, 1, SKILL_CONFIG.killGrowthMax);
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

  growMech(world, killer, killGain, 2);
  if (victim && Number.isFinite(victim.x) && Number.isFinite(victim.y)) {
    grantNearbyAssist(world, killer, killerTeam, victim.x, victim.y, victim);
  }

  if (killer.playerId >= 0 && victim) {
    world.pushNetKill(killer, victim, activeCombo, isFirstBlood, victimStreak >= shutdownMin ? victimStreak : 0);
  } else if (victim && world.duelMode) {
    world.pushNetFx('botKill', victim.playerId ?? -1, victim.x, victim.y, {
      killerHeroIdx: killer.heroIdx, killerTeam, victimHeroIdx: victim.heroIdx, victimTeam,
    });
  }

  if (isLocal && victim && victim.id) {
    const verb = shutdownBounty > 0 ? '终结' : world.comboCount > 1 ? world.comboCount + ' 连击' : '击败对手';
    world.addPopup(victim.x, victim.y, verb, '#fde047', 1.18, .88);
    world.pushSound('slay');
    world.pushVibrate([25, 25, 40]);
    world.pushShake(10, 0.32);
  }
}

export function getRespawnDelay(simTime = 0) {
  const { baseSec, stepSec, stepIntervalSec, maxSec, finalMaxSec, finalRampSec } = RESPAWN_CONFIG;
  const steps = Math.floor(Math.max(0, simTime) / stepIntervalSec);
  const normal = Math.min(baseSec + steps * stepSec, maxSec);
  const late = clamp((simTime - COMBAT_DEPTH_CONFIG.overdrivePhaseSec) / finalRampSec, 0, 1);
  return Number((normal + (finalMaxSec - maxSec) * late).toFixed(2));
}

export function respawnHumanMech(world, mech) {
  if (!world || !mech) return;
  const pt = getFountainSpawnPoint(mech.team, 0, [...world.mechs, ...world.pendingSpawns]);
  restoreAt(world, mech, pt);
  if (followArrival(world, mech)) {
    world.setCameraPeek?.(null);
    const msg = mech.autoFollow ? '已复生 · 继续跟队' : '已复生 · 从泉水出发';
    world.showBanner?.(msg, '#38bdf8', 1.8);
  }
}

export function restoreAt(world, mech, pt) {
  const prevLen = getMechLength(mech);
  const angle = pt.angle;
  mech.dead = false;
  mech.respawnTimer = 0;
  mech.respawnMaxTimer = 0;
  mech.x = pt.x;
  mech.y = pt.y;
  mech.angle = angle;
  mech.targetAngle = angle;
  mech.dirX = Math.cos(angle);
  mech.dirY = Math.sin(angle);
  mech.powerLen = clamp(prevLen, 5, MAX_MECH_LENGTH);
  mech.body = [];
  if (mech.trail && typeof mech.trail.clear === 'function' && typeof mech.trail.pushHead === 'function') {
    mech.trail.clear();
    mech.trail.pushHead(mech.x, mech.y);
  } else {
    mech.trail = resetMechTrail(mech.x, mech.y, angle, 0);
  }
  clearMechSkillTimers(mech);
  syncMechMaxHp(mech, true);
  mech.shieldCharges = 0;
  mech.growthTier = getMechTier(mech).tier;
  mech.streak = 0;
  mech.attackCd = 0;
  mech.attackCombo = 0;
  mech.impactCode = 0;
  mech.impactAt = -Infinity;
  mech.attackAnimTimer = 0;
  mech.basicAfterCast = false;
  mech.attackAimAngle = angle;
  mech.ghostSiphonCd = 0;
  mech._ghostSiphonRefunds = 0;
  mech.barrageCd = 0;
  mech.sniperCd = 0;
  mech.blazeDropCd = 0;
  mech.pulseCd = 0;
  mech.greedPulseCd = 0;
  mech.frenzyZapCd = 0;
  mech.dashVx = 0;
  mech.dashVy = 0;
  mech.overfly = false;
  mech.dashTimer = 0;
  mech.landing = null;
  mech.dashMaxTimer = 0;
  mech.dashWallPass = false;
  mech.castAnimTimer = 0;
  mech.castDuration = 0;
  mech.castAimAngle = null;
  mech.salvo = null;
  mech.pulsePushX = 0;
  mech.pulsePushY = 0;
  mech.pulsePushTime = 0;
  mech.waterThreshold = null;
  mech.wallImpact = null;
  mech.impulse = null;
  mech.pushSourceId = null;
  mech._fountainLaserAcc = 0;
  mech.lastAttackerId = null;
  mech.lastAttackerTeam = -1;
  mech.lastAttackerHeroIdx = -1;
  mech.lastAttackerTime = -999;
  mech._recentDamagers?.clear();
  mech.recentHealers?.clear();
  if (mech.grazeCooldowns?.clear) mech.grazeCooldowns.clear();
  mech.spawnProtectTimer = SKILL_CONFIG.spawnProtect;
  settleFooting(world, mech);
  mech.coverUsed = false;
  if (hasBlessing(world, mech)) {
    mech.hasteTimer = Math.max(mech.hasteTimer || 0, 3.2);
  }
  mech.recentDamageTimer = 0;
  mech.recentHits = 0;
  mech.focusDamage = 0;
  mech.preyUntil = null;
  mech.fieldDamageTimer = mech.fieldHits = 0;
  mech.dmgRec = newDamageRecord();
  mech.deathKillerName = '';
  mech.deathReason = '';
  mech.deathBreakdown = null;
  mech.moveThrottle = mech.kind === 'bot' ? 1 : 0;
  mech.lastSpeed = 0;
  mech.recoverCd = 0;
  mech.recoverReadyTimer = 0;
  mech.recoverDeniedTimer = 0;
  mech.skillCooldowns = [0, 0, 0];
  mech.skillBuffers = [0, 0, 0];
  mech.skillBufferAims = [null, null, null];
  clearQueuedActions(mech);
  if (mech.input) mech.input.angle = angle;
  world.swoops = world.swoops.filter((b) => !(b.owner === mech.id && !b.fired));
  if (mech.id === world.localMechId) {
    world.comboCount = 0;
    world.comboTimer = 0;
  }
}

export function markMechDeadForRespawn(world, mech, reason = '阵亡') {
  if (!world || !mech || mech.dead) return;
  const assisted = isAssisted(world, mech);
  const delay = hasBlessing(world, mech) ? Math.min(3.5, 2.3 + Math.floor(world.simTime / 60) * .4)
    : getRespawnDelay(world.simTime || 0);
  const resumeFollow = assisted && Boolean(mech.autoFollow);
  clearGuidance(mech);
  mech.autoFollow = resumeFollow;
  const deathX = mech.x;
  const deathY = mech.y;
  mech.dead = true;
  mech.recentCasts = null;
  mech.hp = 0;
  mech.deathReason = reason;
  mech.respawnTimer = delay;
  mech.respawnMaxTimer = delay;
  mech.streak = 0;
  mech.dashVx = 0;
  mech.dashVy = 0;
  mech.overfly = false;
  mech.dashTimer = 0;
  mech.landing = null;
  mech.dashMaxTimer = 0;
  mech.dashWallPass = false;
  mech.abilityWindup = 0;
  mech.pulsePushTime = 0;
  mech.waterThreshold = null;
  mech.wallImpact = null;
  mech.impulse = null;
  clearMechSkillTimers(mech);
  world.swoops = world.swoops.filter((b) => !(b.owner === mech.id && !b.fired));
  clearQueuedActions(mech);
  if (mech.id === world.localMechId) {
    world.comboCount = 0;
    world.comboTimer = 0;
    if (typeof world.addShockwave === 'function') {
      world.addShockwave(deathX, deathY, 150, '#fb7185', 'ring', { radius: 14, alpha: 0.95 });
    } else {
      world.shockwaves.push({ x: deathX, y: deathY, radius: 14, maxRadius: 150, color: '#fb7185', alpha: 0.95 });
    }
    world.pushSound('gameover');
    world.pushVibrate([30, 20, 40]);
    world.pushShake(8, 0.28);
  }
}

export function handleMechDeath(world, victim, killerId, reason = '被击杀', mode = 'cut', opts = {}) {
  if (!world || !victim || victim.dead) return;
  if (Array.isArray(world.mechs) && !world.mechs.includes(victim)) return;
  const deathX = victim.x;
  const deathY = victim.y;
  const killer = killerId ? world.getMechById(killerId) : null;
  const victimStreak = victim.streak || 0;
  victim.deathKillerName = (world.cinema && killer?.skin?.name) || killer?.name || '';
  victim.deathReason = reason || '';
  victim.deathBreakdown = deathRecap(victim.dmgRec, world.simTime || 0);

  victim.deaths = (victim.deaths || 0) + 1;
  if (opts.fieldSource === 'wild') world.fieldScore[victim.team].wildDeaths++;
  world.recordHeroDeath(victim.heroIdx, victim.team);
  if (victim.playerId >= 0 && world.duelStats?.[victim.playerId]) {
    world.duelStats[victim.playerId].deaths += 1;
    world.duelStats[victim.playerId].comboCount = 0;
    world.duelStats[victim.playerId].comboTimer = 0;
  }

  const subject = screenSubject(world);
  world.addGroundDecal?.(deathX, deathY, 34, 'scorch', teamPalette(victim.team, subject?.team).color, 9.0);
  world.spawnBurst(deathX, deathY, RAINBOW, victim.kind === 'bot' ? 16 : 18);
  const ringMax = killer && killer === subject ? 128 : 110;
  const ringCol = killer && killer === subject ? '#fde047' : '#94a3b8';
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(deathX, deathY, ringMax, ringCol, 'ring', { radius: 10, alpha: 0.9 });
  } else {
    world.shockwaves.push({ x: deathX, y: deathY, radius: 10, maxRadius: ringMax, color: ringCol, alpha: 0.9 });
  }

  const credited = killer && killer !== victim && !isSameTeam(killer, victim);
  if (!credited) recordDefeat(world, victim, null, opts);
  if (credited) {
    grantKillRewards(world, killer, victim, mode, victimStreak);
  } else if (!killer && Number.isInteger(opts.ownerTeam) && opts.ownerTeam !== (victim.team ?? TEAM_RED)) {
    const fallbackTeam = opts.ownerTeam === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    world.teamKills[fallbackTeam] = (world.teamKills[fallbackTeam] || 0) + 1;
    if (opts.fieldSource === 'minion') world.fieldScore[fallbackTeam].minionKills++;
    if (opts.fieldSource === 'defense') world.fieldScore[fallbackTeam].defenseKills++;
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

  markMechDeadForRespawn(world, victim, reason);
}
