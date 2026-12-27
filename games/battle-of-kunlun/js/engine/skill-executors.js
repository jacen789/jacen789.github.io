import { startCastMotion } from '../core/beast-motion.js';
import { canFlyOverWall } from '../core/skill-targeting.js';
import { castBeastSkill } from './beast-skills.js';
import { applyTacticalBuff, forEachAllyInRadius } from './tactical-buffs.js';
import {
  CORE_MODULES,
  SKILL_CONFIG,
  SKILL_TYPES,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { getFrostRadius, hasLandingImpact } from '../core/valley.js';
import { fireSteps, planCast, volleyPath } from '../core/skill-targeting.js';
import { getMechTier, triggerUnitDash } from './unit.js';
import { growMech, refundCasterCd } from './combat.js';
import { markPrey, openStream } from './ground-skills.js';
import { dropBlazeMine, spawnDecoyFor } from './hazards.js';
import { emitShockwave, sendArc } from './world-vfx.js';
import {
  applyHealingSong,
  blastOpposingRadius,
  chargeLanding,
  clearThreats,
  emitFrostNova,
  emitPulseWave,
  finishLanding,
  getFrostEffect,
  startLanding,
  stepGhostSiphon,
} from './skill-effects.js';

export {
  applyHealingSong,
  applyTacticalBuff,
  blastOpposingRadius,
  emitFrostNova,
  emitPulseWave,
  emitShockwave,
  finishLanding,
  forEachAllyInRadius,
  getFrostEffect,
  getFrostRadius,
  stepGhostSiphon,
};

export function executeTacticalSkill(world, caster, sk, aimAngle = null, aimDistance = null) {
  if (!world || !caster || !sk) return;
  if (sk.aim) return castBeastSkill(world, caster, sk, aimAngle, aimDistance);
  const tier = getMechTier(caster);
  const evo = tier.evoStage || 0;
  const col = sk.color || '#38bdf8';
  const kind = sk.kind;
  const team = caster.team ?? TEAM_BLUE;
  const ownerId = caster.id;
  const hasDash = (sk.dashDist || 0) > 0;
  const isDirectional = kind === 'volley' || kind === 'current' || kind === 'mine_cluster' || hasDash;
  const { angle, prey, relay, reach } = planCast(world, caster, sk, aimAngle, aimDistance);
  const baseAngle = angle ?? caster.angle;
  startCastMotion(caster, .22);
  caster.castAimAngle = angle;
  world.addCastFlare?.(caster.x, caster.y, col, isDirectional ? baseAngle : null, hasDash ? 'dash' : kind);
  if (hasDash) {
    triggerUnitDash(world, caster, baseAngle, reach, sk.dashDur || 0.18, sk);
    if (hasLandingImpact(sk)) startLanding(world, caster, sk, tier.scale);
  }

  if (kind === 'current') {
    openStream(world, caster, sk, baseAngle);
  } else if (kind === 'volley') {
    const count = sk.id === 'barrage_q' ? (tier.barrageCount || sk.count || 3) : (sk.count || 1);
    const maxRange = Math.round((sk.range || 540) * tier.scale);
    const ownerIdx = caster.playerId >= 0 ? caster.playerId : 15;
    const salvo = count > 1 ? new Map() : null;
    const volley = (sk.id === 'barrage_q' || sk.focus) && ownerId === world.localMechId ? new Map() : null;

    const origin = { x: caster.x, y: caster.y };
    for (let k = 0; k < count; k++) {
      const { x: ox, y: oy, angle: ang } = volleyPath(world, caster, sk, baseAngle, k, count);
      world.barrageArrows.push({
        volley, salvo, origin, skillId: sk.id,
        x: ox,
        y: oy,
        dirX: Math.cos(ang),
        dirY: Math.sin(ang),
        angle: ang,
        dist: 0,
        maxRange,
        speed: sk.speed || SKILL_CONFIG.barrageSpeed || 740,
        radius: sk.radius || SKILL_CONFIG.barrageRadius || 11,
        dmg: sk.dmg || SKILL_CONFIG.barrageDmg || 14,
        stripSegs: sk.stripSegs ?? 1,
        slowDur: sk.slowDur || 0.45,
        drainCd: sk.drainCd || 0,
        woundDur: sk.woundDur || 0,
        pierce: Boolean(sk.pierce),
        wallPierce: canFlyOverWall(world, caster, sk),
        explosive: Boolean(sk.explosive),
        blastRadius: Math.round((sk.blastRadius || 96) * tier.scale),
        hitCdRefund: sk.hitCdRefund || 0,
        refundSlot: sk.slot,
        style: sk.style || 'arrow',
        pierceDecoy: evo >= 3,
        owner: ownerId,
        ownerIdx,
        ownerTeam: team,
        color: col,
      });
    }
    while (world.barrageArrows.length > 56) world.barrageArrows.shift();

    const local = world.getLocalMech();
    if (caster.id === world.localMechId || (local && Math.hypot(caster.x - local.x, caster.y - local.y) < 750)) {
      world.pushSound('arrow');
    }
  } else if (kind === 'emp_screen') {
    const radius = Math.round(sk.radius * tier.scale);
    const intercepted = clearThreats(world, caster.x, caster.y, team, radius, col, sk);
    if (world.state !== 'playing' || caster.dead) return;
    emitShockwave(world, caster.x, caster.y, radius, col, 'plume', { team });
    const healHp = (sk.healHp || 0) + Math.min(sk.arrowCap || 0, intercepted) * (sk.healPerArrow || 0);
    if (intercepted) {
      growMech(world, caster, 1, 3);
      if (caster.id === world.localMechId) caster.featHits = (caster.featHits || 0) + intercepted;
    }
    forEachAllyInRadius(world, caster.x, caster.y, team, Math.round(sk.teamRadius * tier.scale), ally => {
      applyTacticalBuff(world, ally, { healHp, clearStun: sk.clearStun }, caster);
      if (ally !== caster) sendArc(world, caster, ally, col, 'feather', .4);
    });
  } else if (kind === 'chorus') {
    const radius = Math.round(sk.teamRadius * tier.scale);
    emitShockwave(world, caster.x, caster.y, radius, col, 'gold', { team });
    forEachAllyInRadius(world, caster.x, caster.y, team, radius, ally => {
      applyTacticalBuff(world, ally, sk, caster);
      if (ally !== caster) sendArc(world, caster, ally, col, 'song', .43);
    });
    if (relay) {
      const { via, ally } = relay;
      applyTacticalBuff(world, ally, sk, caster);
      sendArc(world, via, ally, col, 'song', .65);
      if (caster.id === world.localMechId) caster.featHits = (caster.featHits || 0) + 1;
    }
  } else if (kind === 'team_haste' || kind === 'team_shield') {
    const tR = Math.round((sk.teamRadius || 340) * tier.scale);
    const waveStyle = kind === 'team_shield' ? 'shield' : 'haste';
    emitShockwave(world, caster.x, caster.y, tR, col, waveStyle, { radius: 14, alpha: 0.88 });
    forEachAllyInRadius(world, caster.x, caster.y, team, tR, (ally) => {
      applyTacticalBuff(world, ally, sk, caster);
      if (ally !== caster) {
        world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, col, 'blessing', 0.32);
      }
    });
  } else if (kind === 'pulse_slam' && chargeLanding(world, caster, sk, tier.scale)) {
    world.addCastFlare?.(caster.landing.x, caster.landing.y, col, null, 'charge', caster.dashTimer);
  } else if (kind === 'pulse_slam' || kind === 'ice_nova') {
    const bR = Math.round((sk.radius || 230) * tier.scale);
    const blastStyle = kind === 'ice_nova' ? 'frost' : 'thunder';
    blastOpposingRadius(world, caster.x, caster.y, ownerId, team, {
      radius: bR,
      push: sk.push || 90,
      slowDur: sk.slowDur || 0.7,
      dmg: sk.dmg || 0,
      stripSegs: sk.stripSegs || 0,
      drainCd: sk.drainCd || 0,
      woundDur: sk.woundDur || 0,
      clearArrows: Boolean(sk.clearArrows || sk.clearHazards),
      clearHazards: Boolean(sk.clearHazards),
      teamRadius: sk.teamRadius || bR,
      color: col,
      style: blastStyle,
      conducts: kind === 'pulse_slam',
      icon: sk.icon,
    });
    if ((sk.cdRefund > 0 || sk.clearStun || sk.teamShieldDur > 0 || sk.teamSpeedDur > 0 || sk.healHp > 0) && sk.teamRadius) {
      forEachAllyInRadius(world, caster.x, caster.y, team, Math.round(sk.teamRadius * tier.scale), (ally) => {
        applyTacticalBuff(world, ally, {
          cdRefund: sk.cdRefund || 0,
          clearStun: Boolean(sk.clearStun),
          shieldDur: sk.teamShieldDur || 0,
          speedDur: sk.teamSpeedDur || 0,
          healHp: sk.healHp || 0,
          slot: sk.slot,
        }, caster);
        if (ally !== caster) {
          world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, col, 'blessing', 0.28);
        }
      });
    }
  } else if (kind === 'dash_nova') {
    applyTacticalBuff(world, caster, {
      speedDur: sk.speedDur || 1.2,
      shieldDur: sk.shieldDur || 0,
      healHp: sk.healHp || 0,
      clearStun: Boolean(sk.clearStun),
      cdRefund: sk.cdRefund || 0,
      slot: sk.slot,
    }, caster);
  } else if (kind === 'stealth_dash' || kind === 'hunting_cry') {
    applyTacticalBuff(world, caster, sk, caster);
    const trace = kind === 'stealth_dash' ? 'claw' : 'pinion';
    emitShockwave(world, caster.x, caster.y, 88, col, trace, { radius: 12, alpha: .85, decay: 2.4 });
    if (kind === 'hunting_cry') markPrey(world, caster, sk, prey);
  } else if (kind === 'mine_cluster') {
    applyTacticalBuff(world, caster, {
      speedDur: sk.speedDur || 1.4,
      shieldDur: sk.shieldDur || 0,
      healHp: sk.healHp || 0,
      clearStun: Boolean(sk.clearStun),
    }, caster);
    if (sk.pulseRadius > 0) {
      blastOpposingRadius(world, caster.x, caster.y, ownerId, team, {
        radius: Math.round(sk.pulseRadius * tier.scale),
        push: sk.push || 95,
        slowDur: sk.slowDur || 0.5,
        dmg: sk.pulseDmg || 16,
        woundDur: 2.0,
        color: col,
        style: 'blaze',
        icon: sk.icon,
      });
    }
    const mineRadius = Math.round(sk.radius * tier.scale);
    for (const point of fireSteps(world, caster, sk, baseAngle)) {
      dropBlazeMine(world, point, ownerId, mineRadius, SKILL_CONFIG.blazeProxRadius, evo, sk.fuse, team, sk.dmg);
    }
  } else if (kind === 'shadow_step') {
    if (sk.slashRadius > 0) {
      blastOpposingRadius(world, caster.x, caster.y, ownerId, team, {
        radius: Math.round(sk.slashRadius * tier.scale),
        push: 65,
        slowDur: sk.slashSlow || 0.45,
        dmg: sk.slashDmg || 22,
        woundDur: sk.woundDur || 1.8,
        color: col,
        style: 'shadow',
        icon: sk.icon,
      });
    }
    applyTacticalBuff(world, caster, { ghostDur: sk.ghostDur || 1.15, speedDur: sk.speedDur || 0, healHp: sk.healHp || 0 }, caster);
    spawnDecoyFor(world, caster.x, caster.y, baseAngle, ownerId, sk.dur || 3.5, sk.decoySegs || 10, sk.decoyCount || 1, 1.25, evo, team);
  } else if (kind === 'shadow_blast') {
    applyTacticalBuff(world, caster, { speedDur: sk.speedDur || 1.2, healHp: sk.healHp || 0, clearStun: Boolean(sk.clearStun) }, caster);
    if (sk.teamRadius > 0 && (sk.teamGhostDur > 0 || sk.clearStun || sk.cdRefund > 0)) {
      forEachAllyInRadius(world, caster.x, caster.y, team, Math.round(sk.teamRadius * tier.scale), (ally) => {
        if (ally !== caster) {
          applyTacticalBuff(world, ally, {
            ghostDur: sk.teamGhostDur || 0,
            clearStun: Boolean(sk.clearStun),
            cdRefund: sk.cdRefund || 0,
          }, caster);
          world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, col, 'siphon', 0.30);
        }
      });
    }
    const sR = Math.round((sk.radius || 210) * tier.scale);
    const blastPts = [{ x: caster.x, y: caster.y }];
    for (let di = world.decoys.length - 1; di >= 0; di--) {
      if (world.decoys[di].owner === ownerId) {
        const dc = world.decoys[di];
        blastPts.push({ x: dc.x, y: dc.y });
        world.addVfxArc?.(caster.x, caster.y, dc.x, dc.y, col, 'siphon', 0.32);
        world.decoys.splice(di, 1);
      }
    }
    const hitSet = new Set();
    const volley = ownerId === world.localMechId ? new Map() : null;
    for (const bp of blastPts) {
      if (world.state !== 'playing') break;
      blastOpposingRadius(world, bp.x, bp.y, ownerId, team, {
        radius: sR,
        push: bp === blastPts[0] ? sk.push : -sk.push,
        slowDur: sk.slowDur || 0.8,
        dmg: sk.dmg || 0,
        stripSegs: sk.stripSegs || 2,
        drainCd: sk.drainCd || 0,
        woundDur: sk.woundDur || 0,
        hitSet,
        volley,
        repeatDmgMult: 0.55,
        color: col,
        style: bp === blastPts[0] ? 'shadow' : 'whorl',
        icon: sk.icon,
      });
    }
  } else if (kind === 'gold_vault') {
    const gR = Math.round((sk.radius || 320) * tier.scale);
    applyHealingSong(world, caster, Math.round(sk.teamRadius * tier.scale), sk);
    blastOpposingRadius(world, caster.x, caster.y, ownerId, team, {
      radius: gR,
      push: sk.push || 80,
      slowDur: sk.slowDur || 0.65,
      dmg: sk.dmg || 0,
      drainCd: sk.drainCd || 0,
      woundDur: sk.woundDur || 0,
      color: col,
      style: 'gold',
      icon: sk.icon,
    });
  }

  if (caster.kind !== 'bot') {
    world.spawnBurst(caster.x, caster.y, col, 10, 1, { shape: 'spark' });
    if (caster.id === world.localMechId) {
      const sfx = hasDash
        ? 'dash'
        : kind === 'ice_nova'
          ? 'frost'
          : (kind === 'stealth_dash' || kind === 'hunting_cry' || kind === 'shadow_step' || kind === 'shadow_blast')
            ? 'ghost'
            : kind === 'mine_cluster'
              ? 'fire'
              : kind === 'emp_screen'
                ? 'emp'
                : kind === 'team_shield'
                  ? 'shieldBlock'
                  : kind === 'volley'
                    ? 'arrow'
                    : 'boost';
      world.pushSound(sfx);
      world.pushVibrate(10);
    } else if (caster.playerId >= 0) {
      world.pushNetFx('kit', caster.playerId, caster.x, caster.y, sk.slot || 0);
    }
  }
}

export function applySkillToMech(world, mech, skillId, aimAngle = null, aimDistance = null) {
  const meta = SKILL_TYPES[skillId];
  if (!meta || !mech) return;
  if (meta.aim) return castBeastSkill(world, mech, meta, aimAngle, aimDistance);
  const tier = getMechTier(mech);
  let dur = meta.duration || 6.0;
  if (skillId === 'ghost') {
    dur = Number((dur * (1 + (tier.scale - 1) * 0.45)).toFixed(2));
    mech._ghostSiphonRefunds = 0;
    mech.ghostContactId = null;
    mech._ghostUltTimer = Math.max(mech._ghostUltTimer || 0, dur);
  } else if (skillId === 'decoy') {
    dur = Number((dur * (1 + (tier.scale - 1) * 0.9)).toFixed(2));
  } else if (skillId === 'frenzy' || skillId === 'greed') {
    dur = Number((dur * (1 + (tier.scale - 1) * 0.65)).toFixed(2));
  } else if (skillId === 'shield') {
    dur = Number((dur + (CORE_MODULES[mech.coreMod]?.shieldBonus || 0)).toFixed(2));
  }
  const timerKey = `${skillId}Timer`;
  const evo = tier.evoStage || 0;
  const isHuman = mech.kind !== 'bot';
  mech[timerKey] = isHuman ? Math.max(mech[timerKey] || 0, dur) : dur;
  startCastMotion(mech, Math.max(mech.castAnimTimer || 0, 0.28));
  const isDirectionalUlt = skillId === 'barrage' || skillId === 'sniper' || skillId === 'decoy';
  const cast = planCast(world, mech, meta, aimAngle);
  mech.castAimAngle = cast.angle;
  world.addCastFlare?.(mech.x, mech.y, meta.color, isDirectionalUlt ? mech.castAimAngle : null, skillId);

  if (skillId === 'shield') {
    mech.shieldCharges = Math.max(mech.shieldCharges || 0, tier.shieldCharges || 1);
    const { guard } = cast;
    if (guard) {
      applyTacticalBuff(world, guard, { shieldDur: 3, clearStun: true }, mech);
      world.addVfxArc?.(mech.x, mech.y, guard.x, guard.y, '#f59e0b', 'blessing', .36);
    }
  } else if (skillId === 'frost') {
    if (evo >= 1) {
      mech.voltStunTimer = 0;
      refundCasterCd(mech, 1.0);
    }
    if (evo >= 3) emitFrostNova(world, mech);
  } else if (skillId === 'frenzy') {
    mech.frenzyZapCd = 0;
    applyTacticalBuff(world, mech, { shieldDur: 1.4, clearStun: true }, mech);
    forEachAllyInRadius(world, mech.x, mech.y, mech.team, Math.round(270 * tier.scale), (ally) => {
      if (ally !== mech) {
        applyTacticalBuff(world, ally, { speedDur: 2.5, healHp: 10, clearStun: true }, mech);
        world.addVfxArc?.(mech.x, mech.y, ally.x, ally.y, '#f43f5e', 'blessing', 0.32);
      }
    });
  } else if (skillId === 'greed') {
    mech.greedPulseCd = 0.05;
    if (evo >= 1) {
      const auraR = tier.greedAuraRadius || Math.round((SKILL_CONFIG.greedAuraRadius || 300) * tier.scale);
      forEachAllyInRadius(world, mech.x, mech.y, mech.team, auraR, (ally) => {
        ally.voltStunTimer = 0;
      });
    }
  } else if (skillId === 'pulse') {
    mech.pulseCd = 0;
  } else if (skillId === 'blaze') {
    mech.blazeDropCd = 0;
    applyTacticalBuff(world, mech, { shieldDur: 1.25, clearStun: true }, mech);
    blastOpposingRadius(world, mech.x, mech.y, mech.id, mech.team ?? TEAM_RED, {
      radius: Math.round(180 * tier.scale),
      push: 90,
      slowDur: 0.48,
      dmg: 18,
      woundDur: 2.2,
      color: '#f97316',
      style: 'blaze',
      icon: '🔥',
    });
  } else if (skillId === 'barrage' || skillId === 'sniper') {
    mech[skillId + 'Cd'] = 0;
    mech.salvo = { first: cast, angle: cast.angle };
  } else if (skillId === 'decoy') {
    const decoyAng = mech.castAimAngle;
    spawnDecoyFor(world, mech.x, mech.y, decoyAng, mech.id, dur, tier.decoySegs, tier.decoyCount || 2, tier.decoySpeedMult || 1, evo, mech.team);
    mech.ghostTimer = Math.max(mech.ghostTimer || 0, evo >= 3 ? 2.0 : 1.5);
    mech.hasteTimer = Math.max(mech.hasteTimer || 0, 1.8);
  }

  const ultStyleMap = {
    frost: 'frost',
    blaze: 'blaze',
    pulse: 'pulse',
    greed: 'gold',
    shield: 'shield',
    decoy: 'shadow',
    ghost: 'claw',
    frenzy: 'plume',
    sniper: 'pinion',
    barrage: 'scale',
  };
  const ultStyle = ultStyleMap[skillId] || 'ring';
  const ultShape = (skillId === 'frost' || skillId === 'decoy' || skillId === 'ghost') ? 'shard' : 'spark';
  emitShockwave(world, mech.x, mech.y, isHuman ? 128 : 96, meta.color, ultStyle, { radius: 14, alpha: isHuman ? 0.94 : 0.72 });
  world.spawnBurst(mech.x, mech.y, meta.color, isHuman ? 16 : 8, 1, { shape: ultShape });

  if (isHuman) {
    if (mech.id === world.localMechId) {
      const sfx = skillId === 'frost'
        ? 'frost'
        : (skillId === 'ghost' || skillId === 'decoy')
          ? 'ghost'
          : skillId === 'blaze'
            ? 'fire'
            : skillId === 'frenzy'
              ? 'emp'
              : skillId === 'shield'
                ? 'shieldBlock'
                : 'boost';
      world.pushSound(sfx);
      world.pushVibrate(14);
    } else if (mech.playerId >= 0) {
      world.pushNetFx('skill', mech.playerId, mech.x, mech.y, Object.keys(SKILL_TYPES).indexOf(skillId));
    }
  }
}
