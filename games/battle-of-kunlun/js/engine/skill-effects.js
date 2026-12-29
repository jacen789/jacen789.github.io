import { breakRidge } from './mountain-work.js';
import { breakFooting } from './sediment.js';
import { startCastMotion } from '../core/beast-motion.js';
import { startThunder, recordThunderHit, carryThunder } from './thunder.js';
import { landBeastSkill, leaveRainPool } from './beast-skills.js';
import { applyTacticalBuff, forEachAllyInRadius } from './tactical-buffs.js';
import { settleFooting } from '../core/footing.js';
import {
  BEAST_SPACING,
  SKILL_CONFIG,
  TEAM_RED,
} from '../core/constants.js';
import { getFrostRadius, pulseStrength } from '../core/valley.js';
import { isSameTeam } from '../core/roster.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { getMechTier, queuePulseKnockback } from './unit.js';
import {
  damageMech,
  delayCasterCd,
  growMech,
  healMech,
  refundCasterCd,
  stripTail,
} from './combat.js';
import { destroyDecoy } from './hazards.js';
import { damageFieldTarget, damageStructure, fieldTargets } from './objectives.js';
import { pushFieldTarget, slowMinion } from './minions.js';
import { emitShockwave, sendArc } from './world-vfx.js';

const _frostFxFallback = { frosted: false, slowMult: 1, cdSlow: 0 };

export function getFrostEffect(world, target) {
  const out = world ? (world._frostFxScratch || (world._frostFxScratch = { frosted: false, slowMult: 1, cdSlow: 0 })) : _frostFxFallback;
  out.frosted = false;
  out.slowMult = 1;
  out.cdSlow = 0;
  if (!target || (target.ghostTimer || 0) > 0 || !world?.mechs) {
    return out;
  }
  const mechs = world.mechs;
  for (let i = 0; i < mechs.length; i++) {
    const caster = mechs[i];
    if (!caster || caster === target || caster.dead || (caster.frostTimer || 0) <= 0) continue;
    if (isSameTeam(target, caster)) continue;
    const cTier = getMechTier(caster);
    const fR = getFrostRadius(caster);
    const dx = target.x - caster.x;
    const dy = target.y - caster.y;
    if (dx * dx + dy * dy < fR * fR) {
      out.frosted = true;
      const slow = cTier.frostSlow || SKILL_CONFIG.frostHumanSlow;
      const cdS = cTier.frostCooldownSlow || SKILL_CONFIG.frostCooldownSlow || 0.35;
      if (slow < out.slowMult) out.slowMult = slow;
      if (cdS > out.cdSlow) out.cdSlow = cdS;
    }
  }
  return out;
}

export function emitFrostNova(world, caster) {
  if (!world || !caster) return;
  const fR = getFrostRadius(caster);
  emitShockwave(world, caster.x, caster.y, fR, '#38bdf8', 'frost', { team: caster.team, radius: 18, alpha: 0.94, decay: 1.8 });
  world.addGroundDecal?.(caster.x, caster.y, fR * 0.72, 'frost', '#38bdf8', 5.5);
  world.spawnBurst(caster.x, caster.y, '#7dd3fc', 16, 1, { shape: 'shard', secondary: '#e0f2fe' });
  for (const target of world.mechs) {
    if (!target || target === caster || isSameTeam(caster, target) || isMechIntangible(target)) continue;
    if (Math.hypot(target.x - caster.x, target.y - caster.y) <= fR) {
      target.voltStunTimer = Math.max(target.voltStunTimer || 0, 0.8);
      world.cinema?.hit(caster.id, target, true);
      delayCasterCd(target, 1.0);
    }
  }
  for (const m of world.minions || []) {
    if (!m || !m.alive || m.team === caster.team) continue;
    if (Math.hypot(m.x - caster.x, m.y - caster.y) <= fR + (m.r || 16)) {
      slowMinion(m, 1.1);
    }
  }
}

export function emitPulseWave(world, caster) {
  if (!world || !caster) return;
  const casterTeam = caster.team ?? TEAM_RED;
  const tier = getMechTier(caster);
  const evo = tier.evoStage || 0;
  const radius = Math.round(SKILL_CONFIG.pulseRadius * tier.scale);
  const strength = pulseStrength(caster);
  const slowDur = tier.pulseSlowDur || SKILL_CONFIG.pulseSlowDur || 0.35;

  emitShockwave(world, caster.x, caster.y, radius, '#fb7185', 'thunder', { radius: 18, alpha: 0.94, decay: 2.0, team: casterTeam });
  world.addGroundDecal?.(caster.x, caster.y, radius * 0.62, 'crack', '#e2a84b', 5.0);
  world.spawnBurst(caster.x, caster.y, '#fb7185', 14, 1, { shape: 'spark', secondary: '#fecdd3', speedMin: 110, speedSpan: 190 });
  if (caster.id === world.localMechId) {
    world.pushSound('slay');
    world.pushShake(6, 0.2);
  }

  const beat = startThunder(world, caster.id, casterTeam, caster.x, caster.y, radius);
  const pulseDmg = 18 + evo * 3;
  let hitBeast = false;
  for (const other of [...world.mechs]) {
    if (other.dead || !world.mechs.includes(other) || other === caster || isSameTeam(caster, other) || isMechIntangible(other)) continue;
    queuePulseKnockback(other, caster, strength, radius, caster.id, world);
    if (Math.hypot(other.x - caster.x, other.y - caster.y) <= radius) {
      hitBeast = true;
      const res = damageMech(world, other, pulseDmg, caster.id, '被震荡裂波击杀', { color: '#fb7185', mode: 'cut' });
      world.cinema?.hit(caster.id, other, res.dmg);
      recordThunderHit(world, beat, other, res);
      if (world.state !== 'playing') return;
      if (!res.killed && !res.blocked && world.mechs.includes(other)) {
        other.voltStunTimer = Math.max(other.voltStunTimer || 0, slowDur);
        other.woundTimer = Math.max(other.woundTimer || 0, 1.5);
      }
    }
  }
  for (const s of [...(world.structures || [])]) {
    if (!s || s.destroyed || s.team === casterTeam) continue;
    if (Math.hypot(s.x - caster.x, s.y - caster.y) <= radius + (s.r || 36)) {
      damageStructure(world, s, pulseDmg * .5, caster.id, { ownerTeam: casterTeam });
      if (world.state !== 'playing') return;
    }
  }
  for (const camp of fieldTargets(world, casterTeam)) {
    if (!camp || !camp.alive) continue;
    const cr = radius + (camp.r || 28);
    if (Math.hypot(camp.x - caster.x, camp.y - caster.y) <= cr) {
      pushFieldTarget(world, camp, caster, strength, cr);
      const spent = damageFieldTarget(world, camp, pulseDmg, caster.id, { ownerTeam: casterTeam });
      recordThunderHit(world, beat, camp, spent);
      if (camp.alive) slowMinion(camp, slowDur);
    }
  }

  carryThunder(world, beat);
  let clearedCount = 0;
  for (let zi = world.blazeZones.length - 1; zi >= 0; zi--) {
    const bz = world.blazeZones[zi];
    if (bz.owner === caster.id || (bz.ownerTeam ?? world.getOwnerTeam(bz.owner)) === casterTeam) continue;
    if (Math.hypot(bz.x - caster.x, bz.y - caster.y) <= radius) {
      world.spawnBurst(bz.x, bz.y, '#fb923c', 6, 1, { shape: 'spark' });
      world.blazeZones.splice(zi, 1);
      clearedCount++;
    }
  }
  for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
    const ar = world.barrageArrows[ai];
    if (ar.owner === caster.id || (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) === casterTeam) continue;
    if (Math.hypot(ar.x - caster.x, ar.y - caster.y) <= radius) {
      world.spawnBurst(ar.x, ar.y, '#fda4af', 4, 1, { shape: 'spark' });
      world.barrageArrows.splice(ai, 1);
      clearedCount++;
    }
  }
  for (let di = world.decoys.length - 1; di >= 0; di--) {
    const dc = world.decoys[di];
    if (!dc || dc.owner === caster.id || (dc.team ?? world.getOwnerTeam(dc.owner)) === casterTeam) continue;
    if (Math.hypot(dc.x - caster.x, dc.y - caster.y) <= radius) {
      destroyDecoy(world, di, '#fb7185');
      clearedCount++;
    }
  }
  if (evo >= 1 && clearedCount > 0) {
    refundCasterCd(caster, Math.min(3, clearedCount * .35), 2);
  }

  if (!hitBeast && !clearedCount) return;
  const allyHeal = SKILL_CONFIG.pulseAllyHeal || 8;
  forEachAllyInRadius(world, caster.x, caster.y, casterTeam, Math.max(260, radius), (ally) => {
    if (ally !== caster) {
      ally.voltStunTimer = 0;
      healMech(world, ally, allyHeal, '#4ade80', caster);
      refundCasterCd(ally, evo >= 2 ? 1 : .8, 2);
      world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, '#fda4af', 'blessing', 0.28);
    }
  });
}

export function stepGhostSiphon(world, mech, dt) {
  mech.ghostSiphonCd = Math.max(0, (mech.ghostSiphonCd || 0) - dt);
  // One continuous overlap is one pass, even after the timer expires.
  // Re-arm on separation, including a fast exit during the cooldown.
  if (mech.ghostContactId != null) {
    const last = world.getMechById(mech.ghostContactId);
    if (!last || last.dead || Math.hypot(mech.x - last.x, mech.y - last.y) >= BEAST_SPACING) {
      mech.ghostContactId = null;
    }
  }
  if (mech.ghostSiphonCd > 0) return;

  const casterTeam = mech.team ?? TEAM_RED;
  const hitR2 = SKILL_CONFIG.ghostContactRadius ** 2;
  let phasedTarget = null;
  for (const other of world.mechs) {
    if (!other || other.id === mech.ghostContactId || (other.team ?? TEAM_RED) === casterTeam ||
        isMechIntangible(other)) continue;
    if ((mech.x - other.x) ** 2 + (mech.y - other.y) ** 2 <= hitR2) {
      phasedTarget = other;
      break;
    }
  }
  if (!phasedTarget) return;
  mech.ghostContactId = phasedTarget.id;

  const tier = getMechTier(mech);
  const evo = tier.evoStage || 0;
  mech.ghostSiphonCd = tier.ghostSiphonCd || SKILL_CONFIG.ghostSiphonCd || 0.65;
  const siphonDmg = Math.round(13 + evo * 2);
  world.addVfxArc?.(phasedTarget.x, phasedTarget.y, mech.x, mech.y, '#10b981', 'siphon', 0.30);
  const res = damageMech(world, phasedTarget, siphonDmg, mech.id, '被五尾掠影击倒', { color: '#10b981', mode: 'cut', feat: 'ghost' });
  world.cinema?.hit(mech.id, phasedTarget, res.dmg);
  if (!res.dmg || world.state !== 'playing') return;
  if (!res.killed && world.mechs.includes(phasedTarget)) {
    phasedTarget.woundTimer = Math.max(phasedTarget.woundTimer || 0, 2.5);
  }

  const stripCount = evo >= 1 ? 2 : 1;
  const stripped = world.mechs.includes(phasedTarget)
    ? stripTail(world, phasedTarget, stripCount, mech.id, '#10b981', '👻 汲能 ')
    : 0;
  if (stripped === 0) {
    growMech(world, mech, 1, 2);
  }
  if (evo >= 3 && world.mechs.includes(phasedTarget) && (phasedTarget.shieldTimer || 0) <= 0) {
    phasedTarget.voltStunTimer = Math.max(phasedTarget.voltStunTimer || 0, 0.7);
  }

  let totalCdGain = 0;
  if ((mech._ghostSiphonRefunds || 0) < 2) {
    const cdGain = tier.ghostCdRefund || SKILL_CONFIG.ghostSiphonCdRefund || 0.5;
    const rawGain = cdGain + (evo >= 2 ? 0.25 : 0) + (evo >= 3 ? 0.25 : 0);
    totalCdGain = Math.min(1.0, rawGain);
    mech._ghostSiphonRefunds = (mech._ghostSiphonRefunds || 0) + 1;
    refundCasterCd(mech, totalCdGain, 2);
  }
  if (mech.id === world.localMechId) {
    world.pushSound('graze');
    world.addPopup(mech.x, mech.y, '穿身 +1', '#6ee7b7', 1.0, 0.9);
  }
  world.spawnBurst(mech.x, mech.y, '#10b981', 10, 1, { shape: 'shard', secondary: '#a7f3d0' });
}

// Each song pays for healing, never for casting into an empty lane.
// Pay the singer once even when several patients include the singer.
export function applyHealingSong(world, caster, radius, song) {
  let healed = false;
  forEachAllyInRadius(world, caster.x, caster.y, caster.team, radius, ally => {
    const gained = applyTacticalBuff(world, ally, song, caster);
    if (ally !== caster) {
      world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, '#facc15', 'blessing', .32);
      if (gained > 0) growMech(world, ally, song.growth, 3);
    }
    if (gained > 0) healed = true;
  });
  if (healed) growMech(world, caster, song.growth, 3);
}

export function blastOpposingRadius(world, cx, cy, ownerId, team, opts = {}) {
  const r = opts.radius || 210;
  const push = opts.push || 95;
  const slowDur = opts.slowDur || 0.6;
  const stripSegs = opts.stripSegs || 0;
  const drainCd = opts.drainCd || 0;
  const woundDur = opts.woundDur || 0;
  const dmg = opts.dmg || 0;
  const col = opts.color || '#7dd3fc';
  const style = opts.style || 'ring';
  const beat = opts.conducts ? startThunder(world, ownerId, team, cx, cy, r) : null;
  emitShockwave(world, cx, cy, r, col, style, { radius: 14, alpha: 0.92, team, charged: opts.charged });
  const burstShape = (style === 'frost' || style === 'shadow') ? 'shard' : 'spark';
  world.spawnBurst(cx, cy, col, 14, 1, { shape: burstShape });

  const hitSet = opts.hitSet || null;
  const repeatMult = opts.repeatDmgMult ?? 0.4;
  const r2 = r * r;
  for (const other of [...world.mechs]) {
    if (!world.mechs.includes(other) || other.id === ownerId || (other.team ?? TEAM_RED) === team || isMechIntangible(other)) continue;
    const dx = other.x - cx;
    const dy = other.y - cy;
    if (dx * dx + dy * dy <= r2) {
      const isRepeat = Boolean(hitSet && hitSet.has(other.id));
      if (hitSet) hitSet.add(other.id);
      const effDmg = isRepeat ? Math.max(1, Math.round(dmg * repeatMult)) : dmg;
      const effStrip = isRepeat ? 0 : stripSegs;
      if (push && !isRepeat) queuePulseKnockback(other, opts.landingBody ?? { x: cx, y: cy }, push, r, ownerId, world);
      if (effDmg > 0) {
        const res = damageMech(world, other, effDmg, ownerId, `${opts.icon || '💥'} 被技能冲击击杀`, {
          color: col,
          mode: 'cut',
          ownerTeam: team,
          volley: opts.volley,
          feat: opts.charged ? 'pulse' : null,
          shieldLabel: '🛡️ 护盾抵挡技能冲击!',
        });
        if (opts.ultimate) world.cinema?.hit(ownerId, other, res.dmg);
        if (beat) recordThunderHit(world, beat, other, res);
        if (world.state !== 'playing') return;
        if (!res.killed && !res.blocked && world.mechs.includes(other)) {
          if (slowDur > 0) other.voltStunTimer = Math.max(other.voltStunTimer || 0, slowDur);
          if (woundDur > 0) other.woundTimer = Math.max(other.woundTimer || 0, woundDur);
          if (drainCd > 0 && !isRepeat) delayCasterCd(other, drainCd);
          if (effStrip > 0) stripTail(world, other, effStrip, ownerId, col, `${opts.icon || '💥'} `);
        }
      } else if ((other.shieldTimer || 0) <= 0) {
        if (slowDur > 0) other.voltStunTimer = Math.max(other.voltStunTimer || 0, slowDur);
        if (woundDur > 0) other.woundTimer = Math.max(other.woundTimer || 0, woundDur);
        if (drainCd > 0 && !isRepeat) delayCasterCd(other, drainCd);
        if (effStrip > 0) stripTail(world, other, effStrip, ownerId, col, `${opts.icon || '💥'} `);
      }
    }
  }
  if (dmg > 0) {
    for (const s of [...(world.structures || [])]) {
      if (!s || s.destroyed || s.team === team) continue;
      if (hitSet && hitSet.has(s.id)) continue;
      const sr = r + (s.r || 36);
      const dx = s.x - cx;
      const dy = s.y - cy;
      if (dx * dx + dy * dy <= sr * sr) {
        if (hitSet) hitSet.add(s.id);
        damageStructure(world, s, dmg, ownerId, { ownerTeam: team });
        if (world.state !== 'playing') return;
      }
    }
  }
  for (const camp of fieldTargets(world, team)) {
    if (!camp || !camp.alive) continue;
    if (hitSet && hitSet.has(camp.id)) continue;
    const cr = r + (camp.r || 28);
    const dx = camp.x - cx;
    const dy = camp.y - cy;
    if (dx * dx + dy * dy <= cr * cr) {
      if (hitSet) hitSet.add(camp.id);
      if (push) pushFieldTarget(world, camp, opts.landingBody ?? { x: cx, y: cy }, push, cr);
      if (dmg > 0) {
        const hit = damageFieldTarget(world, camp, dmg, ownerId, { ownerTeam: team });
        if (beat) recordThunderHit(world, beat, camp, hit);
      }
      if (slowDur > 0 && camp.alive) slowMinion(camp, slowDur);
    }
  }

  if (beat) carryThunder(world, beat);
  clearThreats(world, cx, cy, team, r, col, opts);
}

export function clearThreats(world, cx, cy, team, r, col, opts) {
  let arrows = 0;
  if (opts.clearArrows && world.barrageArrows) {
    for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
      const ar = world.barrageArrows[ai];
      if ((ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) === team) continue;
      if (Math.hypot(ar.x - cx, ar.y - cy) <= r) {
        world.spawnBurst(ar.x, ar.y, col, 4);
        if (opts.healPerArrow && arrows < opts.arrowCap) {
          sendArc(world, ar, { x: cx, y: cy }, col, 'feather', .32);
        }
        world.barrageArrows.splice(ai, 1);
        arrows++;
      }
    }
  }
  if (opts.clearHazards) {
    for (let zi = world.blazeZones.length - 1; zi >= 0; zi--) {
      const bz = world.blazeZones[zi];
      if ((bz.ownerTeam ?? world.getOwnerTeam(bz.owner)) === team) continue;
      if (Math.hypot(bz.x - cx, bz.y - cy) <= r) {
        world.spawnBurst(bz.x, bz.y, 0, 5);
        world.blazeZones.splice(zi, 1);
      }
    }
    for (let di = world.decoys.length - 1; di >= 0; di--) {
      const dc = world.decoys[di];
      // Destroying one decoy can set off a shield which removes several others.
      if (!dc || (dc.team ?? world.getOwnerTeam(dc.owner)) === team) continue;
      if (Math.hypot(dc.x - cx, dc.y - cy) <= r) {
        destroyDecoy(world, di, col);
      }
    }
  }
  return arrows;
}

// The drum belongs to the pending leap. It cannot hit at takeoff and
// then again at the destination, even if both keys arrive in one tick.
export function chargeLanding(world, caster, skill, scale) {
  const landing = caster.landing;
  if (landing?.skill.id !== 'pulse_e' || !(caster.dashTimer > 0)) return false;
  landing.charged = true;
  landing.radius = Math.round(skill.radius * scale);
  landing.skill = {
    ...landing.skill, push: skill.landingPush, dmg: skill.landingDmg,
    stripSegs: skill.landingStrip, clearArrows: true, clearHazards: true,
  };
  if (world.duelMode) world.pushNetFx('drum', caster.playerId ?? -1, landing.x, landing.y,
    { team: caster.team, radius: landing.radius, life: caster.dashTimer });
  return true;
}

// Damage follows the feet. A cast can protect companions at takeoff, then
// displace different targets on arrival. Death cancels the pending landing.
export function startLanding(world, caster, skill, scale) {
  const radius = Math.round((skill.pulseRadius || skill.radius) * scale);
  const x = caster.x + caster.dashVx * caster.dashTimer;
  const y = caster.y + caster.dashVy * caster.dashTimer;
  caster.landing = { skill, radius, x, y };
  if (world.duelMode) {
    world.pushNetFx('takeoff', caster.playerId ?? -1, x, y, {
      heroIdx: caster.heroIdx, team: caster.team, radius,
    });
  }
}

export function finishLanding(world, caster) {
  const landing = caster.landing;
  caster.landing = null;
  if (!landing || caster.dead || world.state !== 'playing') return;
  const { skill, radius } = landing;
  startCastMotion(caster, .14);
  if (skill.aim) {
    landing.hits = landBeastSkill(world, caster, skill, landing.angle);
    settleFooting(world, caster);
    return;
  }
  if (skill.id === 'pulse_e' && caster.pulseTimer > 0 && caster.pulseCd <= 0) {
    caster.pulseCd = getMechTier(caster).pulseCd || SKILL_CONFIG.pulseCd;
  }
  // Open the channel before checking whether this beat can carry.
  if (skill.id === 'pulse_e' && landing.charged && !breakRidge(world, caster)) breakFooting(world, caster);
  const style = { pulse_e: 'thunder', shield_q: 'shield', frenzy_q: 'emp', barrage_e: 'tide' }[skill.id];
  blastOpposingRadius(world, caster.x, caster.y, caster.id, caster.team, {
    ...skill, radius, style, conducts: skill.id === 'pulse_e', landingBody: caster, charged: landing.charged, clearArrows: skill.clearArrows || skill.kind === 'dash_nova',
  });
  if (skill.id === 'pulse_e' && landing.charged) leaveRainPool(world, caster);
  // The impact can destroy the last jade, ending the tick before the
  // ordinary walk/decoy pass. A landing must finish even in that frame.
  settleFooting(world, caster);
}
