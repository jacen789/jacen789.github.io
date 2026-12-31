import { recordCast } from './cast-history.js';
import { recordNote } from '../core/battle-log.js';
import { audience, heardInTheater } from '../core/director.js';
import { enterCombat, hiddenFrom } from '../core/team-sight.js';
import { sendArc } from './world-vfx.js';
import { fitToArena } from '../core/footing.js';
import {
  COMBAT_DEPTH_CONFIG,
  CORE_MODULES,
  MOBA_BUFF_CONFIG,
  SKILL_CONFIG,
  SKILL_TIMER_KEYS,
  SKILL_TYPES,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
  getHeroKit,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { isSameTeam, skillCooldown } from '../core/roster.js';
import {
  applyMagneticAimAssist,
  findAutoAimAngle,
  getSkillAimSpec,
  isMechIntangible,
} from '../core/skill-targeting.js';
import {
  getMechTier,
} from './unit.js';
import { damageMech, healMech } from './combat.js';
import { fireBarrageSalvo, queueSwoop } from './projectiles.js';
import { dropBlazeMine } from './hazards.js';
import { damageFieldTarget } from './objectives.js';
import {
  applyHealingSong,
  applySkillToMech,
  applyTacticalBuff,
  blastOpposingRadius,
  emitFrostNova,
  emitPulseWave,
  emitShockwave,
  executeTacticalSkill,
  forEachAllyInRadius,
  getFrostEffect,
  getFrostRadius,
  stepGhostSiphon,
} from './skill-executors.js';

export {
  applyMagneticAimAssist,
  applySkillToMech,
  applyTacticalBuff,
  blastOpposingRadius,
  emitFrostNova,
  emitPulseWave,
  emitShockwave,
  executeTacticalSkill,
  findAutoAimAngle,
  forEachAllyInRadius,
  getFrostEffect,
  getFrostRadius,
  getSkillAimSpec,
  stepGhostSiphon,
};

export function activateHeroSkill(world, mech, slot = 2, aimAngle = null, aimDistance = null) {
  if (!world || world.state !== 'playing' || !mech || mech.dead) return false;
  const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
  const kit = getHeroKit(mech.heroIdx);
  const skillDef = kit?.[s];
  if (!skillDef || (skillDef.dashDist && mech.dashTimer > 0)) return false;
  if (!Array.isArray(mech.skillCooldowns)) mech.skillCooldowns = [0, 0, 0];

  const watching = world.cinema && audience(world);
  if (s === 2) {
    const skillId = skillDef.id;
    if (!SKILL_TYPES[skillId]) return false;
    if ((mech.skillCooldowns[2] || 0) > 0) return false;
    if (mech.skillBuffers) mech.skillBuffers[2] = 0;
    if (mech.skillBufferAims) mech.skillBufferAims[2] = null;
    if (mech.skillBufferDistances) mech.skillBufferDistances[2] = null;
    if (mech.skillReadyTimers) mech.skillReadyTimers[2] = 0;
    if (mech.skillDeniedTimers) mech.skillDeniedTimers[2] = 0;
    const cd = skillCooldown(skillDef, mech);
    mech.skillCooldowns[2] = cd;
    if (mech.kind === 'bot') mech.abilityCooldown = cd;
    recordNote(world, mech, 'ultimate');
    mech.recallTimer = 0;
    enterCombat(mech);
    // Use sight at the committed cast origin, before a dash or a displacement.
    const observer = world.getLocalMech?.();
    const enemy = 1 - mech.team;
    if (watching) {
      if (heardInTheater(world, mech)) world.pushSound?.('fieldCast', { skill: skillId, slot: s, x: mech.x, y: mech.y });
    } else if ((world.duelMode || observer?.team === enemy) && !hiddenFrom(world, mech, enemy)) {
      const { x, y, team, heroIdx } = mech;
      if (observer?.team === enemy) world.pushSound?.('enemyUlt', { skill: skillId, x, y });
      if (world.duelMode) world.pushNetFx('ultCue', -1, x, y, { team, heroIdx });
    }
    world.cinema?.cast(mech, world.simTime);
    applySkillToMech(world, mech, skillId, aimAngle, aimDistance);
    recordCast(world, mech, s);
    mech.spellbladeTimer = COMBAT_DEPTH_CONFIG.spellbladeDur || 3.0;
    if (!watching && mech.id === world.localMechId) world.pushSound?.('spellblade', { skill: mech.ownSkill, slot: s });
    return true;
  }

  if ((mech.skillCooldowns[s] || 0) > 0) return false;
  if (mech.skillBuffers) mech.skillBuffers[s] = 0;
  if (mech.skillBufferAims) mech.skillBufferAims[s] = null;
  if (mech.skillBufferDistances) mech.skillBufferDistances[s] = null;
  if (mech.skillReadyTimers) mech.skillReadyTimers[s] = 0;
  if (mech.skillDeniedTimers) mech.skillDeniedTimers[s] = 0;
  mech.skillCooldowns[s] = skillCooldown(skillDef, mech);
  mech.recallTimer = 0;
  enterCombat(mech);
  if (watching && heardInTheater(world, mech)) world.pushSound?.('fieldCast', { skill: mech.ownSkill, slot: s, x: mech.x, y: mech.y });
  executeTacticalSkill(world, mech, skillDef, aimAngle, aimDistance);
  recordCast(world, mech, s);
  mech.spellbladeTimer = COMBAT_DEPTH_CONFIG.spellbladeDur || 3.0;
  if (!watching && mech.id === world.localMechId) world.pushSound?.('spellblade', { skill: mech.ownSkill, slot: s });
  return true;
}

export function woundedCompanion(world, mech) {
  if (mech.ownSkill !== 'greed') return null;
  let pick = null;
  for (const ally of world.mechs) {
    if (ally === mech || ally.dead || ally.hp <= 0 || !isSameTeam(mech, ally)) continue;
    const ratio = ally.hp / ally.maxHp;
    if (ratio >= (pick?.ratio ?? 1) || Math.hypot(ally.x - mech.x, ally.y - mech.y) > 330) continue;
    pick = { ally, ratio };
  }
  return pick;
}

export function activateRecover(world, mech) {
  if (!world || !mech || mech.dead || world.state !== 'playing') return false;
  if ((mech.recoverCd || 0) > 0) return false;
  const cd = SKILL_CONFIG.recoverCd || 16.0;
  const instantHp = SKILL_CONFIG.recoverInstantHp || 28;
  const dur = SKILL_CONFIG.recoverDuration || 3.5;

  mech.recallTimer = 0;
  mech.recoverCd = cd;
  mech.recoverTimer = dur;
  mech.recoverReadyTimer = 0;
  mech.recoverDeniedTimer = 0;
  mech.voltStunTimer = 0;

  healMech(world, mech, instantHp, '#4ade80');
  const aided = woundedCompanion(world, mech)?.ally;
  if (aided) {
    healMech(world, aided, instantHp, '#4ade80', mech);
    world.addVfxArc?.(mech.x, mech.y, aided.x, aided.y, '#c9f877', 'blessing', .38);
  }
  emitShockwave(world, mech.x, mech.y, 108, '#4ade80', 'heal', { radius: 14, alpha: 0.92, decay: 1.8 });
  world.spawnBurst(mech.x, mech.y, '#4ade80', 12, 1, { shape: 'cross', secondary: '#bbf7d0' });

  if (mech.id === world.localMechId) {
    world.pushSound('heal');
    world.pushVibrate(10);
  }
  return true;
}

const BEAT_CLOCKS = {
  frenzyTimer: 'frenzyZapCd',
  barrageTimer: 'barrageCd',
  sniperTimer: 'sniperCd',
  pulseTimer: 'pulseCd',
  blazeTimer: 'blazeDropCd',
  greedTimer: 'greedPulseCd',
};
const STATUS_TIMERS = SKILL_TIMER_KEYS.filter(key => !BEAT_CLOCKS[key]);

// The first beat belongs to the cast, not the end of its first frame.
// Every beat costs one interval of simulation time. While airborne the
// next drumbeat waits at zero for finishLanding, with no accumulated debt.
function stepCastBeat(mech, timer, interval, dt, held = false) {
  const life = mech[timer];
  if (!(life > 0)) return false;
  const clock = BEAT_CLOCKS[timer];
  const due = mech[clock] || 0;
  const ready = due <= dt + 1e-8;
  const fire = ready && !held && due < life - 1e-8;
  mech[timer] = life > dt + 1e-8 ? life - dt : 0;
  mech[clock] = fire ? Math.max(0, interval + due - dt) : ready ? 0 : due - dt;
  return fire;
}

export function stepMechSkillTimers(world, mech, dt) {
  const wasFrost = (mech.frostTimer || 0) > 0;
  const wasGhost = (mech.ghostTimer || 0) > 0;
  const tier = getMechTier(mech);
  const evo = tier.evoStage || 0;
  const casterTeam = mech.team ?? TEAM_RED;

  for (const key of STATUS_TIMERS) {
    if (mech[key] > 0) mech[key] = Math.max(0, mech[key] - dt);
  }
  if (mech.ownSkill === 'coil') {
    const still = !(mech.dashTimer > 0 || mech.pulsePushTime > 0 || mech.lastSpeed > 4);
    mech.coilRest = still ? Math.min(.5, (mech.coilRest || 0) + dt) : 0;
    if (mech.coilRest >= .5) mech.tailReadyTimer = Math.max(.08, mech.tailReadyTimer || 0);
  }
  if (wasGhost && (mech.ghostTimer || 0) <= 0) {
    fitToArena(world, mech);
  }
  if ((mech._ghostUltTimer || 0) > 0) mech._ghostUltTimer = Math.max(0, mech._ghostUltTimer - dt);
  if ((mech.spellbladeTimer || 0) > 0) mech.spellbladeTimer = Math.max(0, mech.spellbladeTimer - dt);
  if (mech.voltStunTimer > 0) mech.voltStunTimer = Math.max(0, mech.voltStunTimer - dt);
  if ((mech.hitFlashTimer || 0) > 0) mech.hitFlashTimer = Math.max(0, mech.hitFlashTimer - dt);
  if ((mech.combatDelay || 0) > 0) mech.combatDelay = Math.max(0, mech.combatDelay - dt);
  if ((mech.castAnimTimer || 0) > 0) mech.castAnimTimer = Math.max(0, mech.castAnimTimer - dt);
  if (mech.fieldDamageTimer > 0) mech.fieldDamageTimer = Math.max(0, mech.fieldDamageTimer - dt);
  if (mech.focusDamage > 0) {
    mech.focusDamage = Math.max(0, mech.focusDamage - mech.maxHp * SKILL_CONFIG.focusDecay * dt);
  }
  if ((mech.recentDamageTimer || 0) > 0) {
    mech.recentDamageTimer = Math.max(0, mech.recentDamageTimer - dt);
    if (mech.recentDamageTimer === 0) mech.recentHits = 0;
  }

  const woundHealMult = (mech.woundTimer || 0) > 0 ? (SKILL_CONFIG.woundHealMult || 0.55) : 1;
  if ((mech.recoverTimer || 0) > 0 && (mech.hp ?? 0) > 0 && (mech.maxHp || 0) > 0 && mech.hp < mech.maxHp) {
    const recRate = (SKILL_CONFIG.recoverTickHeal || 8) * woundHealMult;
    const prevHp = mech.hp;
    mech.hp = Math.min(mech.maxHp, mech.hp + recRate * dt);
    const healed = mech.hp - prevHp;
    if (healed > 0) {
      mech.healingDone = (mech.healingDone || 0) + healed;
      if (Number.isInteger(mech.heroIdx)) {
        const hst = world.getHeroStat?.(mech.team, mech.heroIdx) || world.heroStats?.[mech.heroIdx];
        if (hst) hst.healingDone = (hst.healingDone || 0) + healed;
      }
      if (mech.playerId >= 0 && world.duelStats?.[mech.playerId]) {
        world.duelStats[mech.playerId].healingDone = (world.duelStats[mech.playerId].healingDone || 0) + healed;
      }
    }
  }

  const buffRegen = mech.blueBuffTimer > 0 ? MOBA_BUFF_CONFIG.wingRegen : 0;
  if (buffRegen > 0 && (mech.hp ?? 0) > 0 && (mech.maxHp || 0) > 0 && mech.hp < mech.maxHp) {
    mech.hp = Math.min(mech.maxHp, mech.hp + buffRegen * woundHealMult * dt);
  }

  const modRegenMult = CORE_MODULES[mech.coreMod]?.regenMult || 1;
  const regenRate = (SKILL_CONFIG.outOfCombatRegen || 7) * modRegenMult * woundHealMult;
  if ((mech.combatDelay || 0) <= 0 && (mech.hp ?? 0) > 0 && (mech.maxHp || 0) > 0 && mech.hp < mech.maxHp) {
    mech.hp = Math.min(mech.maxHp, mech.hp + regenRate * dt);
  }
  if ((mech.shieldTimer || 0) <= 0) mech.shieldCharges = 0;

  if (wasFrost && (mech.frostTimer || 0) === 0 && evo >= 3) {
    emitFrostNova(world, mech);
  }
  if (mech.frostTimer > 0 && evo >= 2 && world.barrageArrows && world.barrageArrows.length > 0) {
    const fR = Math.round(SKILL_CONFIG.frostRadius * tier.scale);
    const fR2 = fR * fR;
    for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
      const ar = world.barrageArrows[ai];
      const dx = ar.x - mech.x;
      const dy = ar.y - mech.y;
      if (ar.owner !== mech.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== casterTeam &&
          dx * dx + dy * dy <= fR2) {
        world.spawnBurst(ar.x, ar.y, '#7dd3fc', 5, 1, { shape: 'shard' });
        world.barrageArrows.splice(ai, 1);
      }
    }
  }
  if (stepCastBeat(mech, 'frenzyTimer', 1.35, dt)) {
    // The clear and the feather share one beat. Between beats arrows
    // still hit, so the player can save the wing screen for a volley.
    if (evo >= 2 && world.barrageArrows && world.barrageArrows.length > 0) {
      for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
        const ar = world.barrageArrows[ai];
        const dx = ar.x - mech.x;
        const dy = ar.y - mech.y;
        if (ar.owner !== mech.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== casterTeam &&
            dx * dx + dy * dy <= 22500) {
          world.spawnBurst(ar.x, ar.y, '#f43f5e', 5, 1, { shape: 'spark' });
          world.barrageArrows.splice(ai, 1);
        }
      }
    }
    let bestOpp = null;
    let bestD2 = SKILL_CONFIG.frenzyZapRadius ** 2;
    for (const other of world.mechs) {
      if (!other || other === mech || isSameTeam(mech, other) || isMechIntangible(other)) continue;
      if (hiddenFrom(world, other, casterTeam)) continue;
      const dx = other.x - mech.x;
      const dy = other.y - mech.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestD2) {
        bestD2 = d2;
        bestOpp = other;
      }
    }
    if (bestOpp) {
      sendArc(world, mech, bestOpp, '#f43f5e', 'feather', .32);
      world.spawnBurst(bestOpp.x, bestOpp.y, '#f43f5e', 6, 1, { shape: 'spark', secondary: '#fef08a' });
      emitShockwave(world, bestOpp.x, bestOpp.y, 70, '#f43f5e', 'emp', { radius: 10, alpha: 0.7, decay: 2.8 });
      const zap = damageMech(world, bestOpp, 12 + evo * 2, mech.id, '被鸾羽击倒', { color: '#f43f5e', mode: 'cut', ownerTeam: casterTeam });
      world.cinema?.hit(mech.id, bestOpp, zap.dmg);
      if (world.state !== 'playing' || !world.mechs.includes(mech)) return;
      healMech(world, mech, 3, '#fb7185', mech);
    } else {
      let bestField = null;
      let bestFieldD2 = SKILL_CONFIG.frenzyZapRadius ** 2;
      for (const m of world.minions || []) {
        if (!m || !m.alive || m.team === casterTeam) continue;
        const d2 = (m.x - mech.x) ** 2 + (m.y - mech.y) ** 2;
        if (d2 <= bestFieldD2) {
          bestFieldD2 = d2;
          bestField = m;
        }
      }
      for (const camp of world.neutrals || []) {
        if (!camp || !camp.alive || camp.aggroTargetId !== mech.id) continue;
        const d2 = (camp.x - mech.x) ** 2 + (camp.y - mech.y) ** 2;
        if (d2 <= bestFieldD2) {
          bestFieldD2 = d2;
          bestField = camp;
        }
      }
      if (bestField) {
        sendArc(world, mech, bestField, '#f43f5e', 'feather', .32);
        world.spawnBurst(bestField.x, bestField.y, '#f43f5e', 5, 1, { shape: 'spark', secondary: '#fef08a' });
        damageFieldTarget(world, bestField, 12 + evo * 2, mech.id, { ownerTeam: casterTeam });
        healMech(world, mech, 3, '#fb7185', mech);
      }
    }
  }
  if (mech.ghostTimer > 0 && (mech._ghostUltTimer || 0) > 0 && mech.ownSkill === 'ghost') {
    stepGhostSiphon(world, mech, dt);
    if (!world.mechs.includes(mech) || world.state !== 'playing') return;
  } else if (mech.ghostTimer <= 0 || (mech._ghostUltTimer || 0) <= 0) {
    mech.ghostSiphonCd = 0;
    mech.ghostContactId = null;
    if (mech.ghostTimer <= 0) mech._ghostSiphonRefunds = 0;
  }

  if (stepCastBeat(mech, 'barrageTimer', tier.barrageCd, dt)) {
    fireBarrageSalvo(world, mech);
  }
  if (stepCastBeat(mech, 'sniperTimer', tier.sniperCd, dt)) {
    queueSwoop(world, mech);
  }
  if (mech.salvo && !(mech.barrageTimer > 0 || mech.sniperTimer > 0)) mech.salvo = null;
  if (stepCastBeat(mech, 'pulseTimer', tier.pulseCd, dt, mech.landing)) {
    emitPulseWave(world, mech);
    if (!world.mechs.includes(mech) || world.state !== 'playing') return;
  }
  if (stepCastBeat(mech, 'blazeTimer', tier.blazeDropCd, dt)) {
    const tail = (mech.body && mech.body[mech.body.length - 1]) || mech;
    const mineR = Math.round(SKILL_CONFIG.blazeRadius * tier.scale);
    const mineProx = Math.round((SKILL_CONFIG.blazeProxRadius || 42) * (1 + (tier.scale - 1) * 0.5));
    if (tier.blazePair) {
      const px = -Math.sin(mech.angle) * 24;
      const py = Math.cos(mech.angle) * 24;
      dropBlazeMine(world, { x: clamp(tail.x + px, 50, WORLD_W - 50), y: clamp(tail.y + py, 50, WORLD_H - 50) }, mech.id, mineR, mineProx, evo, SKILL_CONFIG.blazeFuse, casterTeam);
      dropBlazeMine(world, { x: clamp(tail.x - px, 50, WORLD_W - 50), y: clamp(tail.y - py, 50, WORLD_H - 50) }, mech.id, mineR, mineProx, evo, SKILL_CONFIG.blazeFuse, casterTeam);
    } else {
      dropBlazeMine(world, tail, mech.id, mineR, mineProx, evo, SKILL_CONFIG.blazeFuse, casterTeam);
    }
  }
  if (stepCastBeat(mech, 'greedTimer', tier.greedPulseInterval, dt)) {
    const auraR = tier.greedAuraRadius || Math.round((SKILL_CONFIG.greedAuraRadius || 340) * tier.scale);
    emitShockwave(world, mech.x, mech.y, auraR, '#facc15', 'gold', { radius: 18, alpha: 0.55, decay: 1.8 });
    applyHealingSong(world, mech, auraR, {
      growth: tier.greedPulseGrowth ?? SKILL_CONFIG.greedPulseGrowth,
      cdRefund: tier.greedCdRefund ?? SKILL_CONFIG.greedPulseCdRefund,
      healHp: SKILL_CONFIG.greedPulseHeal,
    });
    if (evo >= 3) {
      blastOpposingRadius(world, mech.x, mech.y, mech.id, casterTeam, {
        ultimate: true,
        radius: SKILL_CONFIG.greedBlastRadius,
        push: SKILL_CONFIG.greedBlastPush,
        slowDur: 0.45,
        dmg: 14,
        stripSegs: 1,
        color: '#facc15',
        style: 'gold',
        icon: '👑',
      });
    }
  }
}
