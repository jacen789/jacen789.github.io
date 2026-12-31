import { IMPACT, markImpact, canShowHitNumber, witnessed } from '../core/pilot-impact.js';
import { recordDamage } from '../core/death-recap.js';
import { creditDamage, creditGuard } from './contribution.js';
import { drainLife } from './lifesteal.js';
import { heroDamage, softenFocus } from './hero-combat.js';
import { recordNote } from '../core/battle-log.js';
import { heardInTheater, watchingActor } from '../core/director.js';
import { enterCombat } from '../core/team-sight.js';
import { emitShockwave } from './world-vfx.js';
import {
  BEAST_SPACING,
  CORE_MODULES,
  currentBasicAttack,
  HEAD_R,
  MOBA_BUFF_CONFIG,
  SEG_R,
  SKILL_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { holdsGround } from '../core/valley.js';
import { settleFooting } from '../core/footing.js';
import { isSameTeam } from '../core/roster.js';
import {
  getMechTier,
  isMechIntangible,
  queuePulseKnockback,
} from './unit.js';
import {
  bounceMechOnCrash,
  growMech,
  refundCasterCd,
  syncMechMaxHp,
} from './progression.js';
import { handleMechDeath } from './death-respawn.js';
import { damageMinion, pushMinion, pushNeutral, slowMinion } from './minions.js';

export function consumeShieldDeflect(world, mech, hitWall = false, label = '🛡️ 护盾抵挡强袭冲击!', rotateOnHit = true) {
  if (!mech) return;
  const tier = getMechTier(mech);
  const evo = tier.evoStage || 0;
  const charges = Math.max(1, mech.shieldCharges || 1);
  if (charges > 1) {
    mech.shieldCharges = charges - 1;
    mech.shieldTimer = Math.max(mech.shieldTimer || 0, 1.5);
  } else {
    mech.shieldCharges = 0;
    mech.shieldTimer = 0;
  }
  // The golden shell is the turtle's passive. A teammate's ordinary
  // shield absorbs one blow without becoming another area attack.
  const shell = mech.ownSkill === 'shield';
  if (shell) mech.shellGuardTimer = Math.max(mech.shellGuardTimer || 0, .28);

  const margin = HEAD_R + (mech.kind === 'bot' ? 6 : 10);
  mech.x = clamp(mech.x, margin, WORLD_W - margin);
  mech.y = clamp(mech.y, margin, WORLD_H - margin);
  if (rotateOnHit || hitWall) {
    const curAngle = mech.angle || 0;
    const nextAngle = hitWall
      ? Math.atan2(WORLD_H * 0.5 - mech.y, WORLD_W * 0.5 - mech.x)
      : normalizeAngle(curAngle + Math.PI * 0.78);
    mech.angle = nextAngle;
    mech.targetAngle = nextAngle;
    if (mech.input) mech.input.angle = nextAngle;
    mech.dirX = Math.cos(nextAngle);
    mech.dirY = Math.sin(nextAngle);
  }

  if (!world) return;

  if (mech.id === world.localMechId) {
    if (shell) mech.featHits = (mech.featHits || 0) + 1;
    world.pushSound('shieldBlock');
    world.pushVibrate(shell ? [18, 18, 28] : 12);
    if (shell) world.pushShake(8, 0.25);
    world.addPopup(mech.x, mech.y, '格挡', '#ffe5a2', 1, .56);
  }
  if (!shell) {
    world.spawnBurst?.(mech.x, mech.y, '#c2faff', 5, 1, { shape: 'spark' });
    if (world.duelMode) world.pushNetFx('block', mech.playerId ?? -1, mech.x, mech.y);
    return;
  }
  const knockR = Math.round(SKILL_CONFIG.shieldKnockRadius * tier.scale);
  if (world.duelMode || mech.playerId >= 0) {
    world.pushNetFx('shield', mech.playerId ?? -1, mech.x, mech.y, knockR);
  }
  const knockR2 = knockR * knockR;
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(mech.x, mech.y, knockR, '#f59e0b', 'shield', { radius: 16, alpha: 0.96, decay: 1.9 });
  } else {
    world.shockwaves.push({
      x: mech.x,
      y: mech.y,
      radius: 16,
      maxRadius: knockR,
      color: '#f59e0b',
      style: 'shield',
      alpha: 0.96,
    });
  }
  world.spawnBurst(mech.x, mech.y, '#fbbf24', 16, 1, { shape: 'spark', secondary: '#fef08a' });

  const selfTeam = mech.team ?? TEAM_RED;
  for (const other of [...world.mechs]) {
    if (!world.mechs.includes(other) || other === mech || isSameTeam(mech, other) || isMechIntangible(other)) continue;
    queuePulseKnockback(other, mech, 88, knockR, mech.id, world);
    const dx = other.x - mech.x;
    const dy = other.y - mech.y;
    if (dx * dx + dy * dy <= knockR2) {
      const res = damageMech(world, other, 18, mech.id, '被玄甲反震击倒', { color: '#f59e0b', mode: 'cut', ownerTeam: selfTeam });
      if (world.state !== 'playing') return;
      if (!res.killed && !res.blocked && evo >= 1 && world.mechs.includes(other) && (other.shieldTimer || 0) <= 0) {
        other.voltStunTimer = Math.max(other.voltStunTimer || 0, 0.6);
      }
    }
  }
  for (const m of world.minions || []) {
    if (!m || !m.alive || m.team === selfTeam) continue;
    const mr = knockR + (m.r || 16);
    const dx = m.x - mech.x;
    const dy = m.y - mech.y;
    if (dx * dx + dy * dy <= mr * mr) {
      pushMinion(world, m, mech, 88, mr);
      damageMinion(world, m, 18, selfTeam, mech);
      if (evo >= 1 && m.alive) slowMinion(m, 0.6);
    }
  }
  for (const camp of world.neutrals || []) {
    if (!camp || !camp.alive) continue;
    const cr = knockR + (camp.r || 26);
    const dx = camp.x - mech.x;
    const dy = camp.y - mech.y;
    if (dx * dx + dy * dy <= cr * cr) {
      pushNeutral(world, camp, mech, 88, cr);
    }
  }

  if (evo >= 1 && world.barrageArrows) {
    for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
      const ar = world.barrageArrows[ai];
      const dx = ar.x - mech.x;
      const dy = ar.y - mech.y;
      if (ar.owner !== mech.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.barrageArrows.splice(ai, 1);
      }
    }
  }
  if (evo >= 3) {
    for (let zi = world.blazeZones.length - 1; zi >= 0; zi--) {
      const bz = world.blazeZones[zi];
      const dx = bz.x - mech.x;
      const dy = bz.y - mech.y;
      if (bz.owner !== mech.id && (bz.ownerTeam ?? world.getOwnerTeam(bz.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.blazeZones.splice(zi, 1);
      }
    }
    for (let di = world.decoys.length - 1; di >= 0; di--) {
      const dc = world.decoys[di];
      if (!dc) continue;
      const dx = dc.x - mech.x;
      const dy = dc.y - mech.y;
      if (dc.owner !== mech.id && (dc.team ?? world.getOwnerTeam(dc.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.destroyDecoy(di, '#f59e0b');
      }
    }
  }
  refundCasterCd(mech, evo >= 3 ? 2 : 1, 2);
}

export function damageMech(world, target, amount, attackerId = null, reason = '被击杀', opts = {}) {
  if (!target || !(amount > 0)) return { killed: false, dmg: 0 };
  if (world && Array.isArray(world.mechs) && world.mechs.length > 0 && !world.mechs.includes(target)) {
    return { killed: false, dmg: 0 };
  }
  if (!opts.ignoreIntangible && isMechIntangible(target)) {
    return { killed: false, dmg: 0 };
  }
  target.recallTimer = 0;
  const blocked = !opts.bypassShield && target.shieldTimer > 0;
  if (!blocked) syncMechMaxHp(target, false);

  const attacker = world && attackerId ? world.getMechById?.(attackerId) : null;
  const modDmgMult = (!opts.ignoreCoreMod && attacker && !isSameTeam(attacker, target))
    ? (CORE_MODULES[attacker.coreMod]?.dmgMult || 1)
    : 1;
  const tyrantDmgMult = (attacker && !isSameTeam(attacker, target) && (attacker.tyrantBuffTimer || 0) > 0)
    ? (MOBA_BUFF_CONFIG?.tyrantDmgMult || 1.22)
    : 1;

  const duel = !opts.ignoreBurstCap && opts.dmgSource !== 'env' && attacker && !isSameTeam(attacker, target);
  const ground = !blocked && duel && attacker.role === 'mage' && opts.dmgSource !== 'basic' &&
    world.battleLogs && !world.practice && !(target.graceTimer > 0) ? {} : null;
  const power = duel ? heroDamage(world, attacker, target, amount, opts, ground, !blocked) : amount;
  let scaled = power * modDmgMult * tyrantDmgMult;
  const limit = Math.max(1, Math.round(target.maxHp * SKILL_CONFIG.maxSingleHitRatio));
  if (blocked) {
    // Previewing the blocked hit must not mark prey, spend focus, or
    // advance a volley. Only hostile heroes and gate fire count.
    if ((attacker && !isSameTeam(attacker, target) && opts.dmgSource !== 'env') ||
        (opts.tower && opts.ownerTeam === 1 - target.team)) {
      creditGuard(world, target, opts.ignoreBurstCap ? scaled : Math.min(scaled, limit));
    }
    enterCombat(target);
    consumeShieldDeflect(world, target, Boolean(opts.hitWall), opts.shieldLabel || '🛡️ 护盾抵挡伤害!', Boolean(opts.hitWall || opts.bounceOnSurvive));
    return { killed: false, blocked: true, dmg: 0 };
  }
  if (!opts.ignoreBurstCap) {
    if (duel) {
      if (ground?.power) {
        // Query the pre-hit budget. Never spend focus or count a second projectile.
        const base = Math.min(ground.power * modDmgMult * tyrantDmgMult, limit);
        ground.normal = Math.max(1, Math.round(softenFocus(world, target, attacker, base, false)));
      }
      const capped = Math.min(scaled, limit);
      scaled = softenFocus(world, target, attacker, capped);
      if (scaled < capped) creditGuard(world, target, capped, Math.max(1, Math.round(scaled)));
      target.recentHits = (target.recentDamageTimer > 0 ? target.recentHits || 0 : 0) + 1;
      target.recentDamageTimer = SKILL_CONFIG.burstWindow;
    } else {
      // Creeps sharing a swing window cannot spend a hero's combo.
      const hits = target.fieldDamageTimer > 0 ? target.fieldHits || 0 : 0;
      if (hits) scaled *= hits === 1 ? SKILL_CONFIG.burstSecondMult : SKILL_CONFIG.burstThirdMult;
      scaled = Math.min(scaled, limit);
      target.fieldHits = hits + 1;
      target.fieldDamageTimer = SKILL_CONFIG.burstWindow;
    }
  }

  const dmg = Math.max(1, Math.round(scaled));
  const exchange = world?.practice?.exchange;
  const before = target.hp ?? target.maxHp;
  const contact = attacker !== target && witnessed(world, attacker, target);
  if (ground?.normal && (dmg >= before) !== (ground.normal >= before)) {
    recordNote(world, attacker, ground.wet ? 'wetted' : 'dried', target, {
      defender: target.heroIdx, hp: Math.ceil(before), damage: dmg, normal: ground.normal,
    });
  }
  target.hp = Math.max(0, (target.hp ?? target.maxHp) - dmg);
  // One lethal hit consumes the bond. No resurrection, kill reward,
  // invulnerability or reset of an existing displacement.
  if (target.hp === 0 && target.graceTimer > 0) {
    target.graceTimer = 0;
    target.hp = Math.min(target.maxHp, target.graceHp || 1);
    target.hasteTimer = Math.max(target.hasteTimer || 0, target.graceHaste || 0);
    const guardian = world?.getMechById?.(target.graceSource);
    if (guardian && !guardian.dead) {
      guardian.featHits = (guardian.featHits || 0) + 1;
      if (guardian !== target) {
        guardian.skillCooldowns[0] = 0;
        growMech(world, guardian, 2, 3);
      }
    }
    target.graceSource = null;
    world?.addPopup?.(target.x, target.y, '续命', '#fff4bd', 1, .7);
    emitShockwave(world, target.x, target.y, 101, '#ffdc74', 'longevity');
  }
  enterCombat(target);
  target.hitFlashTimer = 0.24;

  const dmgSimNow = world ? (world.simTime || 0) : 0;
  // Count landed hits where damage settles. Several pellets can land
  // between frames, while a blocked attack never reaches this point.
  if (exchange && target === exchange.rival && attackerId === world.localMechId && target.hp < before) {
    exchange.firstAt ??= dmgSimNow;
    exchange.lastAt = dmgSimNow;
    exchange.hits++;
    exchange.blockedAt = null;
    // Attribute only the HP actually lost, never the excess of a finisher.
    exchange[opts.dmgSource === 'basic' ? 'basic' : 'skill'] += before - target.hp;
    if (target.hp > 0 && !exchange.lesson) target.input.attackHeld = true;
  }
  // A finisher still displays its full impact. Credit the life at risk
  // before the hit, even if a life-saving blessing fires afterwards.
  const credited = Math.min(dmg, Math.max(0, before));
  recordDamage(target, dmgSimNow, credited, attacker, opts);
  if (world?.cinema && credited >= 24 && heardInTheater(world, target)) {
    world.pushSound?.('fieldImpact', { x: target.x, y: target.y });
  }

  const isLocalTarget = world && target.id === world.localMechId;
  const isLocalAttacker = world && attackerId === world.localMechId;
  if (isLocalAttacker && attacker && !isSameTeam(attacker, target)) {
    // Arrows from one fan or echoes in one blast share a hit count.
    // This runs after shield interception, so a block cannot start a combo.
    if (opts.volley) {
      const hits = (opts.volley.get(target.id) || 0) + 1;
      opts.volley.set(target.id, hits);
      if (attacker.ownSkill === 'ghost') attacker.clawHits = Math.max(attacker.clawHits || 0, hits);
      else attacker.featHits = Math.max(attacker.featHits || 0, hits);
    } else if (opts.feat === 'talon') {
      attacker.talonHits = (attacker.talonHits || 0) + 1;
    } else if (opts.feat && opts.feat === attacker.ownSkill) {
      attacker.featHits = (attacker.featHits || 0) + 1;
    }
  }
  if (isLocalAttacker && !opts.starburst) world.recordPilotHit?.(attacker, target);
  if (world && attackerId) {
    const nowSim = world.simTime || 0;
    if (attacker && attacker !== target) {
      enterCombat(attacker);
      creditDamage(world, attacker, credited);
      if (!isSameTeam(attacker, target)) {
        if (opts.dmgSource === 'basic') drainLife(world, attacker, target, before - target.hp, contact);
        target.lastAttackerId = attacker.id;
        target.lastAttackerTeam = attacker.team ?? TEAM_BLUE;
        target.lastAttackerHeroIdx = Number.isInteger(attacker.heroIdx) ? attacker.heroIdx : -1;
        target.lastAttackerTime = nowSim;
        attacker.lastHeroDmgTime = nowSim;
        attacker.lastHeroDmgVictimTeam = target.team ?? TEAM_BLUE;
        attacker.lastHeroDmgX = target.x;
        attacker.lastHeroDmgY = target.y;
        if (!target._recentDamagers) target._recentDamagers = new Map();
        target._recentDamagers.set(attacker.id, nowSim);
      }
    } else if (!attacker && Number.isInteger(opts.ownerTeam) && opts.ownerTeam !== (target.team ?? TEAM_RED)) {
      target.lastAttackerId = attackerId;
      target.lastAttackerTeam = opts.ownerTeam;
      target.lastAttackerHeroIdx = Number.isInteger(opts.killerHeroIdx) ? opts.killerHeroIdx : -1;
      target.lastAttackerTime = nowSim;
      if (Number.isInteger(opts.killerHeroIdx) && opts.killerHeroIdx >= 0) {
        const dst = world.getHeroStat?.(opts.ownerTeam, opts.killerHeroIdx) || world.heroStats?.[opts.killerHeroIdx];
        if (dst) dst.damageDealt = (dst.damageDealt || 0) + credited;
      }
    }
  }
  const heavy = dmg >= 28 || Boolean(opts.empowered) || Boolean(opts.spellblade);
  if (contact) markImpact(world, attacker, heavy || target.hp <= 0 ? IMPACT.HEAVY :
    opts.dmgSource === 'basic' && currentBasicAttack(attacker).melee ? IMPACT.CUT : IMPACT.HIT);
  // Damage credit, assistance and hit stop belong to the actual pilot.
  // Only the floating numbers change ownership with the camera.
  const taken = world && watchingActor(world, target);
  if (world && (taken || canShowHitNumber(world, attacker, target, contact))) {
    if (taken) world.pushSound(heavy ? 'hitHeavy' : 'hit');
    const popCol = taken
      ? '#fda4af'
      : (opts.spellblade ? '#fde047' : opts.ambush ? '#7dd3fc' : opts.empowered ? (opts.color || '#f59e0b') : (opts.color || '#fde047'));
    world.addPopup(
      target.x + (Math.random() - 0.5) * 14,
      target.y,
      String(-dmg),
      popCol,
      heavy || target.hp <= 0 ? 1.24 : 1.0,
      0.82,
      { channel: taken ? 'taken' : 'dealt', targetId: target.id, amount: -dmg,
        vx: (Math.random() - .5) * 33, vy: heavy ? -108 : -86, gravity: 93 }
    );
  }
  if (isLocalAttacker && attacker && (isLocalTarget || contact) && (heavy || target.hp <= 0)) {
    world.pushCameraPunch?.(target.x - attacker.x, target.y - attacker.y, target.hp <= 0 ? 10 : 6);
    world.triggerHitStop?.(target.hp <= 0 ? 0.036 : 0.024);
  }
  if (world && isLocalTarget) {
    world.protectPilot?.(target);
    world.pushShake(Math.min(7, 2 + dmg * 0.1), 0.16);
    const lowAfter = target.maxHp > 0 && target.hp / target.maxHp <= 0.35;
    world.pushVibrate(dmg >= 32 || lowAfter ? [24, 24] : 12);
  }

  if (target.hp > 0) {
    if (opts.bounceOnSurvive) {
      bounceMechOnCrash(target, Boolean(opts.hitWall), opts.sourcePt || null, world);
    }
    return { killed: false, dmg };
  }

  handleMechDeath(world, target, attackerId, reason, opts.mode || 'cut', opts);
  return { killed: true, dmg };
}

export function resolveMechCollision(world, mech) {
  if (!world || !mech || mech.dead || world.state !== 'playing') return;
  const margin = HEAD_R + 6;
  const maxX = WORLD_W - margin;
  const maxY = WORLD_H - margin;
  if (mech.x < margin || mech.x > maxX || mech.y < margin || mech.y > maxY) {
    mech.x = clamp(mech.x, margin, maxX);
    mech.y = clamp(mech.y, margin, maxY);
  }

  settleFooting(world, mech);
  if (isMechIntangible(mech)) return;

  const headHit = HEAD_R * 2 - 3;
  const headHit2 = headHit * headHit;
  const segHit = HEAD_R + SEG_R - 3;
  const segHit2 = segHit * segHit;
  for (let di = world.decoys.length - 1; di >= 0; di--) {
    const dc = world.decoys[di];
    if (!dc || dc.owner === mech.id || (dc.team ?? world.getOwnerTeam(dc.owner)) === mech.team) continue;
    const hdx = mech.x - dc.x;
    const hdy = mech.y - dc.y;
    const hitDecoy = (Math.abs(hdx) <= headHit && Math.abs(hdy) <= headHit && hdx * hdx + hdy * hdy <= headHit2) ||
      dc.body.some((ds) => {
        const sdx = mech.x - ds.x;
        const sdy = mech.y - ds.y;
        return Math.abs(sdx) <= segHit && Math.abs(sdy) <= segHit && sdx * sdx + sdy * sdy <= segHit2;
      });
    if (hitDecoy) {
      damageMech(world, mech, 21, dc.owner, '撞上了追击的狐影', {
        bounceOnSurvive: true,
        sourcePt: dc,
        mode: 'cut',
        ownerTeam: dc.team,
      });
      if (world.state !== 'playing') return;
      const liveIdx = world.decoys.indexOf(dc);
      if (liveIdx >= 0) {
        if (typeof world.destroyDecoy === 'function') world.destroyDecoy(liveIdx, '#38bdf8', mech.id);
        else world.decoys.splice(liveIdx, 1);
      }
      return;
    }
  }
}

// A graze is a lateral stride beside an opponent. Holding a line, running
// straight into it or staying in contact must not farm XP or cooldowns.
export function checkGraze(world, mech, dt, fromX, fromY) {
  if (!mech || mech.dead || !mech.grazeCooldowns) return;
  const range = BEAST_SPACING + SKILL_CONFIG.grazeDist;
  const release = range + SKILL_CONFIG.grazeDist;
  for (const [id, cd] of mech.grazeCooldowns) {
    if (cd > dt) {
      mech.grazeCooldowns.set(id, cd - dt);
      continue;
    }
    const other = world.mechs.find(m => m.id === id);
    if (!other || other.dead || Math.hypot(mech.x - other.x, mech.y - other.y) > release) {
      mech.grazeCooldowns.delete(id);
    }
  }
  if (fromX == null || isMechIntangible(mech) || !holdsGround(mech)) return;
  const dx = mech.x - fromX, dy = mech.y - fromY;
  const stride2 = dx * dx + dy * dy;
  if (stride2 < .0001) return;
  for (const other of world.mechs) {
    if (other === mech || isSameTeam(mech, other) || isMechIntangible(other) ||
        !holdsGround(other) || mech.grazeCooldowns.has(other.id)) continue;
    const x = other.x - mech.x, y = other.y - mech.y;
    const d2 = x * x + y * y;
    if (d2 > range * range || (x * dx + y * dy) ** 2 > stride2 * d2 * .5) continue;
    mech.grazeCooldowns.set(other.id, SKILL_CONFIG.grazeCd);
    refundCasterCd(mech, SKILL_CONFIG.grazeCdRefund);
    growMech(world, mech, SKILL_CONFIG.grazeGrowth, 1);
    world.spawnBurst(mech.x, mech.y, 1, 5);
    if (mech.id === world.localMechId) {
      world.pushSound('graze');
      world.addPopup(mech.x, mech.y, '擦身', '#7dd3fc', 0.95, 0.78);
    }
    if (mech.playerId >= 0) world.pushNetFx('graze', mech.playerId, mech.x, mech.y);
    break;
  }
}
