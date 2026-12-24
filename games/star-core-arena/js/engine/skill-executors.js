import { settleFooting } from '../core/footing.js';
import {
  CORE_MODULES,
  SKILL_CONFIG,
  SKILL_TYPES,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { dashRange, getFrostRadius, hasLandingImpact, pulseStrength } from '../core/valley.js';
import { isSameTeam } from '../core/roster.js';
import {
  fireSteps,
  songRelay,
  volleyPath,
  tacticalDirection,
  findAutoAimAngle,
  isMechIntangible,
} from '../core/skill-targeting.js';
import {
  getMechTier,
  queuePulseKnockback,
  triggerUnitDash,
} from './unit.js';
import {
  damageMech,
  delayCasterCd,
  growMech,
  healMech,
  refundCasterCd,
  stripTail,
} from './combat.js';
import { markPrey, openStream } from './ground-skills.js';
import { destroyDecoy, dropBlazeMine, spawnDecoyFor } from './hazards.js';
import { damageFieldTarget, damageStructure, fieldTargets } from './objectives.js';
import { emitShockwave, sendArc } from './world-vfx.js';

export { emitShockwave, getFrostRadius };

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

export function forEachAllyInRadius(world, cx, cy, team, radius, fn) {
  const r2 = radius * radius;
  for (const mech of world.mechs) {
    if (!mech || mech.dead || (mech.team ?? TEAM_RED) !== team) continue;
    const dx = mech.x - cx;
    const dy = mech.y - cy;
    if (dx * dx + dy * dy <= r2) {
      fn(mech);
    }
  }
}

export function emitFrostNova(world, caster) {
  if (!world || !caster) return;
  const fR = getFrostRadius(caster);
  emitShockwave(world, caster.x, caster.y, fR, '#38bdf8', 'frost', { radius: 18, alpha: 0.94, decay: 1.8 });
  world.addGroundDecal?.(caster.x, caster.y, fR * 0.72, 'frost', '#38bdf8', 5.5);
  world.spawnBurst(caster.x, caster.y, '#7dd3fc', 16, 1, { shape: 'shard', secondary: '#e0f2fe' });
  for (const target of world.mechs) {
    if (!target || target === caster || isSameTeam(caster, target) || isMechIntangible(target)) continue;
    if (Math.hypot(target.x - caster.x, target.y - caster.y) <= fR) {
      target.voltStunTimer = Math.max(target.voltStunTimer || 0, 0.8);
      delayCasterCd(target, 1.0);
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

  const pulseDmg = 18 + evo * 3;
  for (const other of [...world.mechs]) {
    if (!world.mechs.includes(other) || other === caster || isSameTeam(caster, other) || isMechIntangible(other)) continue;
    queuePulseKnockback(other, caster, strength, radius, caster.id, world);
    if (Math.hypot(other.x - caster.x, other.y - caster.y) <= radius) {
      const res = damageMech(world, other, pulseDmg, caster.id, '被震荡裂波击杀', { color: '#fb7185', mode: 'cut' });
      if (world.state !== 'playing') return;
      if (!res.killed && !res.blocked && world.mechs.includes(other)) {
        other.voltStunTimer = Math.max(other.voltStunTimer || 0, slowDur);
        other.woundTimer = Math.max(other.woundTimer || 0, 1.5);
        if (evo >= 3) {
          stripTail(world, other, 1, caster.id, '#fb7185', '💥 裂波 ');
        }
      }
    }
  }
  for (const s of [...(world.structures || [])]) {
    if (!s || s.destroyed || s.team === casterTeam) continue;
    if (Math.hypot(s.x - caster.x, s.y - caster.y) <= radius + (s.r || 36)) {
      damageStructure(world, s, pulseDmg, caster.id, { ownerTeam: casterTeam });
      if (world.state !== 'playing') return;
    }
  }
  for (const camp of fieldTargets(world, casterTeam)) {
    if (!camp || !camp.alive) continue;
    if (Math.hypot(camp.x - caster.x, camp.y - caster.y) <= radius + (camp.r || 28)) {
      damageFieldTarget(world, camp, pulseDmg, caster.id, { ownerTeam: casterTeam });
    }
  }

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
    refundCasterCd(caster, Math.min(3.0, clearedCount * 0.35));
  }

  const allyHeal = SKILL_CONFIG.pulseAllyHeal || 8;
  forEachAllyInRadius(world, caster.x, caster.y, casterTeam, Math.max(260, radius), (ally) => {
    if (ally !== caster) {
      ally.voltStunTimer = 0;
      healMech(world, ally, allyHeal, '#4ade80', caster);
      refundCasterCd(ally, evo >= 2 ? 1.3 : 0.8);
      world.addVfxArc?.(caster.x, caster.y, ally.x, ally.y, '#fda4af', 'blessing', 0.28);
    }
  });
}

export function stepGhostSiphon(world, mech, dt) {
  mech.ghostSiphonCd = Math.max(0, (mech.ghostSiphonCd || 0) - dt);
  if (mech.ghostSiphonCd > 0) return;

  const casterTeam = mech.team ?? TEAM_RED;
  const hitR = SKILL_CONFIG.ghostContactRadius;
  const hitR2 = hitR * hitR;

  let phasedTarget = null;
  for (let i = 0; i < world.mechs.length; i++) {
    const other = world.mechs[i];
    if (!other || other === mech || (other.team ?? TEAM_RED) === casterTeam || isMechIntangible(other)) continue;
    let touches = false;
    const dx = mech.x - other.x;
    const dy = mech.y - other.y;
    if (Math.abs(dx) <= hitR && Math.abs(dy) <= hitR && dx * dx + dy * dy <= hitR2) {
      touches = true;
    } else if (other.body) {
      for (let k = 0; k < other.body.length; k++) {
        const bx = mech.x - other.body[k].x;
        const by = mech.y - other.body[k].y;
        if (Math.abs(bx) <= hitR && Math.abs(by) <= hitR && bx * bx + by * by <= hitR2) {
          touches = true;
          break;
        }
      }
    }
    if (touches) {
      phasedTarget = other;
      break;
    }
  }
  if (!phasedTarget) return;

  const tier = getMechTier(mech);
  const evo = tier.evoStage || 0;
  mech.ghostSiphonCd = tier.ghostSiphonCd || SKILL_CONFIG.ghostSiphonCd || 0.65;
  const siphonDmg = Math.round(13 + evo * 2);
  world.addVfxArc?.(phasedTarget.x, phasedTarget.y, mech.x, mech.y, '#10b981', 'siphon', 0.30);
  const res = damageMech(world, phasedTarget, siphonDmg, mech.id, '被五尾掠影击倒', { color: '#10b981', mode: 'cut', feat: 'ghost' });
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

export function applyTacticalBuff(world, target, sk, caster = null) {
  if (!target) return 0;
  if (sk.speedDur > 0) target.hasteTimer = Math.max(target.hasteTimer || 0, sk.speedDur);
  if (sk.ghostDur > 0) target.ghostTimer = Math.max(target.ghostTimer || 0, sk.ghostDur);
  if (sk.shieldDur > 0) {
    const shieldBonus = CORE_MODULES[target.coreMod]?.shieldBonus || 0;
    target.shieldTimer = Math.max(target.shieldTimer || 0, sk.shieldDur + shieldBonus);
    target.shieldCharges = Math.max(target.shieldCharges || 0, 1);
  }
  if (sk.clearStun) target.voltStunTimer = 0;
  if (sk.clearWound) target.woundTimer = 0;
  if (sk.cdRefund > 0) {
    const excludeSlot = target === caster && Number.isInteger(sk.slot) ? sk.slot : -1;
    refundCasterCd(target, sk.cdRefund, excludeSlot);
  }
  if (sk.healHp > 0) {
    const gained = healMech(world, target, sk.healHp, '#4ade80', caster);
    if (gained > 0 && world?.spawnBurst) {
      world.spawnBurst(target.x, target.y, '#4ade80', 5, 1, { shape: 'cross', secondary: '#bbf7d0' });
    }
    return gained;
  }
  return 0;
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
      if (push && !isRepeat) queuePulseKnockback(other, { x: cx, y: cy }, push, r, ownerId, world);
      if (effDmg > 0) {
        const res = damageMech(world, other, effDmg, ownerId, `${opts.icon || '💥'} 被技能冲击击杀`, {
          color: col,
          mode: 'cut',
          ownerTeam: team,
          volley: opts.volley,
          feat: opts.charged ? 'pulse' : null,
          shieldLabel: '🛡️ 护盾抵挡技能冲击!',
        });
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
    for (const camp of fieldTargets(world, team)) {
      if (!camp || !camp.alive) continue;
      if (hitSet && hitSet.has(camp.id)) continue;
      const cr = r + (camp.r || 28);
      const dx = camp.x - cx;
      const dy = camp.y - cy;
      if (dx * dx + dy * dy <= cr * cr) {
        if (hitSet) hitSet.add(camp.id);
        damageFieldTarget(world, camp, dmg, ownerId, { ownerTeam: team });
      }
    }
  }

  clearThreats(world, cx, cy, team, r, col, opts);
}

function clearThreats(world, cx, cy, team, r, col, opts) {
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
function chargeLanding(world, caster, skill, scale) {
  const landing = caster.landing;
  if (landing?.skill.id !== 'pulse_e' || !(caster.dashTimer > 0)) return false;
  landing.charged = true;
  landing.radius = Math.round(skill.radius * scale);
  landing.skill = {
    ...landing.skill, push: skill.landingPush, dmg: skill.landingDmg,
    stripSegs: skill.stripSegs, clearArrows: true, clearHazards: true,
  };
  if (world.duelMode) world.pushNetFx('drum', caster.playerId ?? -1, landing.x, landing.y,
    { team: caster.team, radius: landing.radius, life: caster.dashTimer });
  return true;
}

// Damage follows the feet. A cast can protect companions at takeoff, then
// displace different targets on arrival. Death cancels the pending landing.
function startLanding(world, caster, skill, scale) {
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
  caster.castAnimTimer = .14;
  if (skill.id === 'pulse_e' && caster.pulseTimer > 0 && caster.pulseCd <= 0) {
    caster.pulseCd = getMechTier(caster).pulseCd || SKILL_CONFIG.pulseCd;
  }
  const style = { pulse_e: 'thunder', shield_q: 'shield', frenzy_q: 'emp', barrage_e: 'tide' }[skill.id];
  blastOpposingRadius(world, caster.x, caster.y, caster.id, caster.team, {
    ...skill, radius, style, charged: landing.charged, clearArrows: skill.clearArrows || skill.kind === 'dash_nova',
  });
  // The impact can destroy the last jade, ending the tick before the
  // ordinary walk/decoy pass. A landing must finish even in that frame.
  settleFooting(world, caster);
}

export function executeTacticalSkill(world, caster, sk, aimAngle = null) {
  if (!world || !caster || !sk) return;
  const tier = getMechTier(caster);
  const evo = tier.evoStage || 0;
  const col = sk.color || '#38bdf8';
  const kind = sk.kind;
  const team = caster.team ?? TEAM_BLUE;
  const ownerId = caster.id;
  const hasDash = (sk.dashDist || 0) > 0;
  const isDirectional = kind === 'volley' || kind === 'current' || kind === 'mine_cluster' || hasDash;
  const baseAngle = tacticalDirection(world, caster, sk, aimAngle);
  caster.castAnimTimer = 0.22;
  if (isDirectional) {
    caster.angle = baseAngle;
    caster.targetAngle = baseAngle;
    caster.dirX = Math.cos(baseAngle);
    caster.dirY = Math.sin(baseAngle);
  }
  world.addCastFlare?.(caster.x, caster.y, col, isDirectional ? baseAngle : null, hasDash ? 'dash' : kind);
  if (hasDash) {
    triggerUnitDash(world, caster, baseAngle, dashRange(world, caster, sk), sk.dashDur || 0.18, sk);
    if (hasLandingImpact(sk)) startLanding(world, caster, sk, tier.scale);
  }

  if (kind === 'current') {
    openStream(world, caster, sk, baseAngle);
  } else if (kind === 'volley') {
    const count = sk.id === 'barrage_q' ? (tier.barrageCount || sk.count || 3) : (sk.count || 1);
    const maxRange = Math.round((sk.range || 540) * tier.scale);
    const ownerIdx = caster.playerId >= 0 ? caster.playerId : 15;
    const volley = (sk.id === 'barrage_q' || sk.focus) && ownerId === world.localMechId ? new Map() : null;

    for (let k = 0; k < count; k++) {
      const { x: ox, y: oy, angle: ang } = volleyPath(world, caster, sk, baseAngle, k, count);
      world.barrageArrows.push({
        volley,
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
        wallPierce: Boolean(sk.wallPierce),
        explosive: Boolean(sk.explosive),
        blastRadius: Math.round((sk.blastRadius || 96) * tier.scale),
        hitCdRefund: sk.hitCdRefund || 0,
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
    if (intercepted && caster.id === world.localMechId) caster.featHits = (caster.featHits || 0) + intercepted;
    forEachAllyInRadius(world, caster.x, caster.y, team, Math.round(sk.teamRadius * tier.scale), ally => {
      applyTacticalBuff(world, ally, { healHp, clearStun: sk.clearStun }, caster);
      if (ally !== caster) sendArc(world, caster, ally, col, 'feather', .4);
    });
  } else if (kind === 'chorus') {
    const radius = Math.round(sk.teamRadius * tier.scale);
    const relay = songRelay(world, caster, radius);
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
    if (kind === 'hunting_cry') markPrey(world, caster, sk);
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

export function applySkillToMech(world, mech, skillId, aimAngle = null) {
  const meta = SKILL_TYPES[skillId];
  if (!meta || !mech) return;
  const tier = getMechTier(mech);
  let dur = meta.duration || 6.0;
  if (skillId === 'ghost') {
    dur = Number((dur * (1 + (tier.scale - 1) * 0.45)).toFixed(2));
    mech._ghostSiphonRefunds = 0;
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
  mech.castAnimTimer = Math.max(mech.castAnimTimer || 0, 0.28);
  const isDirectionalUlt = skillId === 'barrage' || skillId === 'sniper' || skillId === 'decoy';
  if (isDirectionalUlt && Number.isFinite(aimAngle)) {
    mech.angle = aimAngle;
    mech.targetAngle = aimAngle;
    mech.dirX = Math.cos(aimAngle);
    mech.dirY = Math.sin(aimAngle);
  }
  world.addCastFlare?.(mech.x, mech.y, meta.color, (isDirectionalUlt && Number.isFinite(aimAngle)) ? aimAngle : null, skillId);

  if (skillId === 'shield') {
    mech.shieldCharges = Math.max(mech.shieldCharges || 0, tier.shieldCharges || 1);
    const sR = Math.round(280 * tier.scale);
    let nearestAlly = null;
    let bestD = Infinity;
    forEachAllyInRadius(world, mech.x, mech.y, mech.team, sR, (ally) => {
      if (ally === mech) return;
      const d = Math.hypot(ally.x - mech.x, ally.y - mech.y);
      if (d < bestD) { bestD = d; nearestAlly = ally; }
    });
    if (nearestAlly) {
      applyTacticalBuff(world, nearestAlly, { shieldDur: 3.0, clearStun: true }, mech);
      world.addVfxArc?.(mech.x, mech.y, nearestAlly.x, nearestAlly.y, '#f59e0b', 'blessing', 0.36);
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
  } else if (skillId === 'barrage') {
    mech.barrageCd = 0;
    if (Number.isFinite(aimAngle)) mech._ultAimAngle = aimAngle;
  } else if (skillId === 'sniper') {
    mech.sniperCd = 0;
    if (Number.isFinite(aimAngle)) mech._ultAimAngle = aimAngle;
  } else if (skillId === 'decoy') {
    const decoyAng = Number.isFinite(aimAngle) ? aimAngle : findAutoAimAngle(world, mech, 520);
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
