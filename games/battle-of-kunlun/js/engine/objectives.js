import { attackCountdown } from '../core/math.js';
import { settleFooting } from '../core/footing.js';
import { towerCover, isTankingTower } from '../core/siege.js';
import { canSiegeFrom } from '../core/lanes.js';
import { teamPalette } from '../core/roster.js';
import { CAMP_LABELS, fangControl, frontTower, protectsJade } from '../core/battle-guide.js';
import { damageMinion, nearestMinion, pushMinion, slowMinion, stepLane } from './minions.js';
import {
  ARENA_BASES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_TURRETS,
  laneName,
  COMBAT_DEPTH_CONFIG,
  CORE_MODULES,
  FANG_DROP_SECONDS,
  FANG_SECONDS,
  WILD_BLESSING_SECONDS,
  MOBA_BUFF_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
  TURRET_HEAT_CONFIG,
} from '../core/constants.js';
import { isMechIntangible, queuePulseKnockback } from './unit.js';
import { damageMech, growMech, healMech, refundCasterCd } from './combat.js';

export function initArenaStructures(world) {
  const defs = [...(ARENA_BASES || []), ...(ARENA_TURRETS || [])];
  const structures = defs.map((def) => ({
    ...def,
    hp: def.maxHp,
    destroyed: false,
    atkCd: 0,
    combatDelay: 0,
    underAttackCd: 0,
    hitFlashTimer: 0,
    laserBeamTimer: 0,
    laserTargetX: def.x,
    laserTargetY: def.y,
    lastTargetId: null,
    tankId: null,
    targetHeatStacks: 0,
    heatResetTimer: 0,
    lockedTargetId: null,
    lockX: 0,
    lockY: 0,
    prevLockedLocal: false,
  }));
  if (world) world.structures = structures;
  return structures;
}

export function initArenaNeutrals(world) {
  const camps = (ARENA_NEUTRAL_CAMPS || []).map((camp) => {
    const firstSpawn = camp.firstSpawn || 0;
    return {
      ...camp,
      hp: firstSpawn > 0 ? 0 : camp.maxHp,
      alive: firstSpawn <= 0,
      respawnTimer: firstSpawn,
      aggroTargetId: null,
      atkCd: 0,
      aoeCdBase: camp.aoeCd || 7.5,
      aoeCd: camp.aoeCd || 7.5,
      aoeWindup: 0,
      aoeFlashTimer: 0,
      hitFlashTimer: 0,
      combatDelay: 0,
      warnSent: false,
      dropTime: 0,
      hunterTeam: null,
      lastHitByTeam: -1,
    };
  });
  if (world) world.neutrals = camps;
  return camps;
}

export function showWildReward(world, unit, wing) {
  const color = wing ? '#bae6fd' : '#ffd398';
  world.spawnBurst(unit.x, unit.y, color, 10);
  world.pushSound('pickup');
  world.addPopup(unit.x, unit.y, CAMP_LABELS[wing ? 'blue_buff' : 'red_buff'], color, 1, 1.2);
}

function grantWildReward(world, unit, camp) {
  if (!unit || unit.dead) return;
  growMech(world, unit, 5, 2);
  const wing = camp.kind === 'blue_buff';
  if (wing) {
    unit.voltStunTimer = unit.woundTimer = 0;
    unit.blueBuffTimer = WILD_BLESSING_SECONDS;
    refundCasterCd(unit, 1.5);
  } else {
    unit.redBuffTimer = WILD_BLESSING_SECONDS;
  }
  if (unit.id === world.localMechId) showWildReward(world, unit, wing);
}

function takeFang(world, camp) {
  const { carrier } = fangControl(camp, world.mechs);
  if (!carrier) return;
  camp.dropTime = 0;
  carrier.overlordBuffTimer = FANG_SECONDS;
  announceBoss(world, camp, 'fang', carrier.team);
}

export function getTeamBase(world, team) {
  if (!world?.structures) return null;
  const targetTeam = team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
  return world.structures.find((s) => s.kind === 'base' && s.team === targetTeam) || null;
}

export function getTeamTurret(world, team, lane = 'mid') {
  return frontTower(world?.structures, team, lane);
}

export function isBaseShielded(world, team) {
  return protectsJade(world?.structures, team);
}

// Damage alerts and their fade use the same clock on the host and
// on peers. Only the authoritative simulation can take hit points away.
export function updateStructureCue(structure, hit, dt = 0) {
  structure.hitFlashTimer = hit ? .22 : Math.max(0, (structure.hitFlashTimer || 0) - dt);
  structure.underAttackCd = hit ? 1.8 : Math.max(0, (structure.underAttackCd || 0) - dt);
  if (structure.laserBeamTimer > 0) structure.laserBeamTimer = Math.max(0, structure.laserBeamTimer - dt);
}

export function showStructureBeam(structure, x, y) {
  structure.laserTargetX = x;
  structure.laserTargetY = y;
  structure.laserBeamTimer = .24;
}

// Two ranges can overlap at the gate. Keep both targeting lines and
// damage sources, but only play one warning for simultaneous locks.
export function syncLockWarning(world) {
  let warn = false;
  for (const s of world.structures) {
    const onMe = !s.destroyed && s.lockedTargetId != null && s.lockedTargetId === world.localMechId;
    if (onMe && !s.prevLockedLocal) warn = true;
    s.prevLockedLocal = onMe;
  }
  if (warn) world.pushSound?.('turretLock');
}

// Reliable cues carry a world index, never the host's colour or wording.
// Replaying a cue is purely visual. Only the host damages a structure.
function announceStructure(world, struct, kind) {
  if (world.duelMode) world.pushNetFx(kind, -1, struct.x, struct.y, world.structures.indexOf(struct));
  showStructureEvent(world, struct, kind);
}

export function showStructureEvent(world, struct, kind) {
  if (!struct) return;
  const viewer = world.getLocalMech?.()?.team;
  const lane = laneName(struct.lane, viewer);
  if (kind === 'siege') {
    if (viewer === struct.team) {
      const msg = struct.kind === 'base' ? '灵玉告急 · 回防' : lane + struct.name + '正遭攻击';
      world.showBanner?.(msg, '#fb7185', 2);
    }
    return;
  }
  const color = teamPalette(struct.team, viewer).color;
  const blastR = struct.kind === 'base' ? 280 : 195;
  world.spawnBurst?.(struct.x, struct.y, color, struct.kind === 'base' ? 36 : 24, 1.35);
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(struct.x, struct.y, blastR, color, 'ring');
  } else if (Array.isArray(world.shockwaves)) {
    world.shockwaves.push({ x: struct.x, y: struct.y, radius: 18, maxRadius: blastR, color, alpha: 0.96 });
  }
  world.addGroundDecal?.(struct.x, struct.y, struct.kind === 'base' ? 110 : 72, 'crater', struct.kind === 'base' ? '#ef4444' : '#f59e0b', 999);
  world.addMinimapPing?.(struct.x, struct.y, color, 34, 1.9);
  world.pushShake?.(struct.kind === 'base' ? 14 : 9, 0.35);
  if (struct.kind === 'turret') {
    const winner = teamPalette(1 - struct.team, viewer);
    const defender = teamPalette(struct.team, viewer);
    // Events and snapshots can overtake one another. Present the host's
    // result without predicting, or changing, the health of another tower.
    const next = kind === 'unseal' ? defender.name + '灵玉失盾' : lane + struct.name + '已破';
    world.showBanner?.(winner.name + '破塔 · ' + next, winner.light, 2.4);
  }
}

export function damageStructure(world, struct, amount, attackerId = null, opts = {}) {
  if (!world || !struct || struct.destroyed || !(amount > 0)) {
    return { destroyed: false, dmg: 0 };
  }
  const attacker = attackerId ? world.getMechById?.(attackerId) : null;
  // Projectiles and fixed fields use the feet at release, never the
  // impact point or the owner's position after returning to cover.
  if (attackerId != null && !canSiegeFrom(struct, opts.origin ?? attacker, opts.skillId)) {
    return { destroyed: false, dmg: 0 };
  }
  if (attacker && attacker.team === struct.team) {
    return { destroyed: false, dmg: 0 };
  }
  if (!attacker && Number.isInteger(opts.ownerTeam) && opts.ownerTeam === struct.team) {
    return { destroyed: false, dmg: 0 };
  }

  // The eagle's ultimate bypasses distance, never tower protection.
  const cover = struct.kind === 'turret' ? towerCover(world, struct) : null;
  if (struct.kind === 'turret' && !cover) return { destroyed: false, dmg: 0 };
  const modDmgMult = attacker ? (CORE_MODULES[attacker.coreMod]?.dmgMult || 1) : 1;
  const tyrantMult = (attacker?.tyrantBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.tyrantDmgMult || 1.22) : 1;

  let scaled = amount * modDmgMult * tyrantMult;
  if (!world.duelMode && world.overdrivePhaseActive) scaled *= 1.6;
  let shielded = false;
  if (cover === 'hero') {
    shielded = true;
    scaled *= .35;
  } else if (struct.kind === 'base' && isBaseShielded(world, struct.team)) {
    shielded = true;
    scaled *= MOBA_BUFF_CONFIG.baseShieldDr;
  }

  const floor = struct.kind === 'base' && shielded ? 1 : 0;
  // Only a soldier striking within the fang's reach can double a hit.
  const multiplier = opts.empoweredSiege && !attacker ? 2 : 1;
  const dmg = Math.min(struct.hp - floor, Math.max(1, Math.round(scaled)) * multiplier);
  if (dmg <= 0) return { destroyed: false, dmg: 0 };
  if (attacker) {
    attacker.siegeDamage = (attacker.siegeDamage || 0) + Math.min(struct.hp, dmg);
    if (!opts.starburst) world.recordPilotHit?.(attacker, struct);
  }
  const unseal = struct.kind === 'turret' && dmg >= struct.hp && isBaseShielded(world, struct.team);
  struct.hp = Math.max(0, struct.hp - dmg);
  updateStructureCue(struct, true);
  struct.combatDelay = 6.0;

  if (attacker) {
    attacker.combatDelay = Math.max(attacker.combatDelay || 0, 2.0);
    attacker.damageDealt = (attacker.damageDealt || 0) + dmg;
    if (Number.isInteger(attacker.heroIdx)) {
      const dst = world.getHeroStat?.(attacker.team, attacker.heroIdx) || world.heroStats?.[attacker.heroIdx];
      if (dst) dst.damageDealt = (dst.damageDealt || 0) + dmg;
    }
    if (attacker.playerId >= 0 && world.duelStats?.[attacker.playerId]) {
      world.duelStats[attacker.playerId].damageDealt = (world.duelStats[attacker.playerId].damageDealt || 0) + dmg;
    }
    if (attacker.id === world.localMechId) {
      world.pushSound?.(shielded ? 'hit' : 'hitHeavy');
      world.addPopup?.(
        struct.x + (Math.random() - 0.5) * 18,
        struct.y - (struct.r || 36) - 10,
        shielded ? `-${dmg} ${struct.kind === 'base' ? '有盾' : '有甲'}` : `-${dmg}`,
        shielded ? '#94a3b8' : '#fbbf24',
        1.05,
        0.72
      );
    }
  }

  // Rate-limit the announcement, without parking the pilot for eight seconds.
  if (struct.hp > 0 && (world.simTime || 0) >= (struct.nextAlarmAt || 0)) {
    struct.nextAlarmAt = (world.simTime || 0) + 8;
    announceStructure(world, struct, 'siege');
  }

  if (struct.hp <= 0) {
    struct.hp = 0;
    struct.destroyed = true;
    struct.lockedTargetId = null;
    struct.tankId = null;
    struct.targetHeatStacks = 0;
    const opened = unseal && !frontTower(world.structures, struct.team, struct.lane);
    announceStructure(world, struct, opened ? 'unseal' : 'breach');

    const winTeam = struct.team === TEAM_BLUE ? TEAM_RED : TEAM_BLUE;
    if (struct.kind === 'turret') {
      if (attacker && !attacker.dead) {
        growMech(world, attacker, 3, 2);
      }
      for (const ally of world.mechs || []) {
        if (ally && !ally.dead && ally !== attacker && ally.team === winTeam) {
          growMech(world, ally, 2, 2);
        }
      }
    } else if (struct.kind === 'base') {
      world.triggerBaseVictory?.(winTeam);
    }
  }

  return { destroyed: struct.destroyed, dmg };
}

// Minions share hit detection with camps, never their buffs or respawn rules.
export function* fieldTargets(world, team) {
  for (const unit of world.minions || []) if (unit.alive && unit.team !== team) yield unit;
  yield* world.neutrals || [];
}

export function damageFieldTarget(world, target, amount, attackerId, opts) {
  if (target.kind !== 'minion') return damageNeutral(world, target, amount, attackerId, opts);
  const attacker = world.getMechById?.(attackerId);
  const dmg = damageMinion(world, target, amount, opts?.ownerTeam ?? attacker?.team, attacker);
  return { killed: !target.alive, dmg };
}

function announceBoss(world, camp, phase, team = null) {
  const data = { index: world.neutrals.indexOf(camp), phase, team, enraged: Boolean(camp.overdrive) };
  if (world.duelMode) world.pushNetFx('boss', -1, camp.x, camp.y, data);
  showBossEvent(world, camp, data);
}

export function showBossEvent(world, camp, { phase, team, enraged }) {
  if (!camp) return;
  if (phase === 'soon') {
    world.showBanner?.(`${camp.name}将在 10 秒后现身`, camp.accent, 2);
  } else if (phase === 'spawn') {
    world.pushSound?.('bossSpawn');
    world.addMinimapPing?.(camp.x, camp.y, camp.color, 34, 1.8);
    world.showBanner?.(`${enraged ? '狂怒' : ''}${camp.name}已现身`, camp.accent, 2.2);
  } else if (phase === 'claim') {
    const winner = teamPalette(team, world.getLocalMech?.()?.team);
    const effect = camp.kind === 'tyrant' ? '全队加速增伤' : '进金圈夺牙';
    world.showBanner?.(`${winner.name}击败${camp.name} · ${effect}`, winner.light, 2.4);
  } else if (phase === 'fang') {
    const side = teamPalette(team, world.getLocalMech?.()?.team);
    world.spawnBurst?.(camp.x, camp.y, '#ffd268', 18);
    world.pushSound?.('pickup');
    world.showBanner?.(side.name + '夺牙 · 近处小兵攻城翻倍', side.light, 2.6);
  }
}

export function damageNeutral(world, camp, amount, attackerId = null, opts = {}) {
  if (!world || !camp || !camp.alive || !(amount > 0)) {
    return { killed: false, dmg: 0 };
  }
  const attacker = attackerId ? world.getMechById?.(attackerId) : null;
  const modDmgMult = attacker ? (CORE_MODULES[attacker.coreMod]?.dmgMult || 1) : 1;
  const tyrantMult = (attacker?.tyrantBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.tyrantDmgMult || 1.22) : 1;

  const dmg = Math.max(1, Math.round(amount * modDmgMult * tyrantMult));
  camp.hp = Math.max(0, camp.hp - dmg);
  camp.hitFlashTimer = 0.2;
  camp.combatDelay = 4.5;

  if (attacker && !attacker.dead) {
    camp.aggroTargetId = attacker.id;
    camp.lastHitByTeam = attacker.team;
    if (!camp.isBoss) camp.hunterTeam = attacker.kind !== 'bot' ? attacker.team : null;
    attacker.combatDelay = Math.max(attacker.combatDelay || 0, 2.0);
    attacker.damageDealt = (attacker.damageDealt || 0) + dmg;
    if (Number.isInteger(attacker.heroIdx)) {
      const dst = world.getHeroStat?.(attacker.team, attacker.heroIdx) || world.heroStats?.[attacker.heroIdx];
      if (dst) dst.damageDealt = (dst.damageDealt || 0) + dmg;
    }
    if (attacker.playerId >= 0 && world.duelStats?.[attacker.playerId]) {
      world.duelStats[attacker.playerId].damageDealt = (world.duelStats[attacker.playerId].damageDealt || 0) + dmg;
    }
    if (attacker.id === world.localMechId) {
      world.pushSound?.('hit');
      world.addPopup?.(
        camp.x + (Math.random() - 0.5) * 14,
        camp.y - (camp.r || 28) - 10,
        `-${dmg}`,
        '#fde047',
        0.96,
        0.65
      );
    }
  } else if (Number.isInteger(opts.ownerTeam)) {
    camp.lastHitByTeam = opts.ownerTeam;
  }

  if (camp.hp <= 0) {
    camp.hp = 0;
    camp.alive = false;
    camp.respawnTimer = camp.respawnCd || (camp.kind === 'tyrant' || camp.kind === 'overlord' ? 65 : 45);
    camp.aggroTargetId = null;
    camp.aoeWindup = 0;
    camp.warnSent = false;

    const killerTeam = attacker ? attacker.team : (Number.isInteger(opts.ownerTeam) ? opts.ownerTeam : camp.lastHitByTeam);
    const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
    world.spawnBurst?.(camp.x, camp.y, camp.color || '#38bdf8', isBoss ? 28 : 16);
    if (typeof world.addShockwave === 'function') {
      world.addShockwave(camp.x, camp.y, isBoss ? 190 : 120, camp.color || '#38bdf8', 'ring');
    }
    if (isBoss) {
      world.addGroundDecal?.(camp.x, camp.y, 64, 'scorch', camp.color || '#f59e0b', 10.0);
      world.addMinimapPing?.(camp.x, camp.y, camp.color || '#f59e0b', 32, 1.8);
    }

    if (!isBoss) {
      grantWildReward(world, attacker, camp);
    } else if (camp.kind === 'tyrant' && (killerTeam === TEAM_BLUE || killerTeam === TEAM_RED)) {
      const dur = (camp.buffDur || 40) + (camp.overdrive ? 10 : 0);
      const energy = (MOBA_BUFF_CONFIG?.tyrantStarBonus ?? 5) + (camp.overdrive ? 2 : 0);
      for (const s of world.mechs || []) {
        if (s && !s.dead && s.team === killerTeam) {
          s.tyrantBuffTimer = Math.max(s.tyrantBuffTimer || 0, dur);
          growMech(world, s, energy, 2);
          healMech(world, s, 25, '#f59e0b', attacker || s);
        }
      }
      announceBoss(world, camp, 'claim', killerTeam);
    } else if (camp.kind === 'overlord' && (killerTeam === TEAM_BLUE || killerTeam === TEAM_RED)) {
      camp.dropTime = FANG_DROP_SECONDS;
      const energy = (MOBA_BUFF_CONFIG?.overlordStarBonus ?? 6) + (camp.overdrive ? 2 : 0);
      for (const s of world.mechs || []) {
        if (s && !s.dead && s.team === killerTeam) {
          growMech(world, s, energy, 2);
          healMech(world, s, 35, '#38bdf8', attacker || s);
        }
      }
      announceBoss(world, camp, 'claim', killerTeam);
    }
  }

  return { killed: !camp.alive, dmg };
}

// Both sides need the same cue. Guests observe the host's phase flag,
// never a local countdown or a second hit point calculation.
export function announceClosingPhase(world) {
  world.showBanner?.(world.duelMode ? '决胜 · 首领强化，灵玉不再回血'
    : '决胜 · 灵玉停止回血，建筑多受六成伤害', '#f59e0b', 3);
  world.pushSound?.('bossSpawn');
  for (const camp of world.neutrals || []) {
    if (camp && (camp.kind === 'tyrant' || camp.kind === 'overlord')) {
      world.addMinimapPing?.(camp.x, camp.y, camp.color || '#f59e0b', 34, 1.8);
    }
  }
}

export function stepStructuresAndNeutrals(world, dt) {
  if (!world || world.state !== 'playing' || !(dt > 0)) return;

  const overdriveSec = world.usedSoloAssist && !world.duelMode ? 120 : COMBAT_DEPTH_CONFIG?.overdrivePhaseSec ?? 180;
  if ((world.simTime || 0) >= overdriveSec && !world.overdrivePhaseActive) {
    world.overdrivePhaseActive = true;
    announceClosingPhase(world);
  }

  // 1. Fountain zones: ally high-speed regen + debuff cleanse; enemy fountain high-DPS defense laser
  const fountains = ARENA_FOUNTAINS || [];
  for (const mech of [...(world.mechs || [])]) {
    if (!mech || mech.dead || !world.mechs.includes(mech)) continue;
    let inEnemyFountain = false;
    for (let i = 0; i < fountains.length; i++) {
      const f = fountains[i];
      if (!f) continue;
      const dx = mech.x - f.x;
      const dy = mech.y - f.y;
      const r = f.r ?? 140;
      const healRate = f.healRate ?? 95;
      const laserDps = f.laserDmg ?? 65;
      if (dx * dx + dy * dy <= r * r) {
        if (mech.team === f.team) {
          if (mech.hp < mech.maxHp) {
            mech.hp = Math.min(mech.maxHp, mech.hp + healRate * dt);
          }
          mech.voltStunTimer = 0;
          mech.woundTimer = 0;
        } else {
          inEnemyFountain = true;
          mech._fountainLaserAcc = (mech._fountainLaserAcc || 0) + dt;
          if (mech._fountainLaserAcc >= 0.25) {
            const ticks = Math.floor(mech._fountainLaserAcc / 0.25);
            mech._fountainLaserAcc -= ticks * 0.25;
            const dmg = Math.max(1, Math.round(laserDps * 0.25 * ticks));
            damageMech(world, mech, dmg, null, '强闯敌方泉水遭金光击毁', {
              ownerTeam: f.team,
              ignoreBurstCap: true,
              bypassShield: true,
              dmgSource: 'env',
              color: '#ef4444',
            });
            if (world.state !== 'playing') return;
          }
        }
      }
    }
    if (!inEnemyFountain) {
      mech._fountainLaserAcc = 0;
    }
  }

  if (world.minions) stepLane(world, dt, damageMech, damageStructure);
  if (world.state !== 'playing') return;

  // 2. Turrets & Bases: MOBA champion-aggro priority + consecutive laser heat ramp-up + live lock-on telegraph
  const aggroWin = TURRET_HEAT_CONFIG?.championAggroWindow ?? 1.2;
  const protectPad = TURRET_HEAT_CONFIG?.allyProtectPad ?? 110;
  const maxHeat = TURRET_HEAT_CONFIG?.maxStacks ?? 3;
  const heatStep = TURRET_HEAT_CONFIG?.dmgStep ?? 0.28;
  const heatReset = TURRET_HEAT_CONFIG?.resetSec ?? 2.5;
  const nowSim = world.simTime || 0;

  if (Array.isArray(world.structures)) {
    for (let i = 0; i < world.structures.length; i++) {
      const s = world.structures[i];
      if (!s) continue;
      updateStructureCue(s, false, dt);
      if (s.combatDelay > 0) s.combatDelay = Math.max(0, s.combatDelay - dt);
      const nextAttack = attackCountdown(s.atkCd, dt);
      s.atkCd = Math.max(0, nextAttack);
      if ((s.heatResetTimer || 0) > 0) {
        s.heatResetTimer = Math.max(0, s.heatResetTimer - dt);
        if (s.heatResetTimer === 0) {
          s.targetHeatStacks = 0;
          s.lastTargetId = null;
        }
      }
      if (s.destroyed) {
        s.lockedTargetId = null;
        continue;
      }

      if (s.kind === 'base' && s.combatDelay <= 0 && s.hp < s.maxHp && !world.overdrivePhaseActive) {
        const regen = s.regenRate ?? 6;
        s.hp = Math.min(s.maxHp, s.hp + regen * dt);
      }

      // Dropping the last tank closes the opening immediately, even
      // between shots. Heat and the initial warning keep their own clocks.
      if (s.tankId != null && !isTankingTower(world, s)) s.tankId = null;
      const range = s.attackRange || (s.kind === 'base' ? 310 : 270);
      const r2 = range * range;
      const protectR2 = (range + protectPad) * (range + protectPad);
      let target = null;
      let bestScore = Infinity;

      for (const e of world.mechs || []) {
        if (!e || e.team === s.team || isMechIntangible(e, s.tankId === e.id)) continue;
        const dx = e.x - s.x;
        const dy = e.y - s.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2 + 1e-8) continue;

        // MOBA Champion-Aggro: enemy hero who recently hit an ally protected under turret gets top priority
        const recentHeroHit = (nowSim - (e.lastHeroDmgTime ?? -999)) <= aggroWin && e.lastHeroDmgVictimTeam === s.team;
        const vdx = (e.lastHeroDmgX ?? e.x) - s.x;
        const vdy = (e.lastHeroDmgY ?? e.y) - s.y;
        const isDivingAlly = recentHeroHit && (vdx * vdx + vdy * vdy <= protectR2);

        const aggroMult = isDivingAlly ? 0.12 : (e.id === s.lastTargetId ? 0.62 : 1.0);
        const score = d2 * aggroMult - (isDivingAlly ? r2 : 0);
        if (score < bestScore - 1e-8) {
          bestScore = score;
          target = e;
        }
      }

      // A wave tanks shots unless a diving hero attacks a defender.
      if (bestScore >= 0) target = nearestMinion(world, s, range) || target;
      // A new dive gets a visible warning before the first beam. Passing
      // aggro between heroes without leaving the ring cannot stall fire.
      if (target && target.kind !== 'minion' &&
          (!s.lockedTargetId || s.lockedTargetId.startsWith('wave_'))) {
        s.atkCd = Math.max(s.atkCd, TURRET_HEAT_CONFIG.firstLockSeconds);
      }
      s.lockedTargetId = target ? target.id : null;
      s.lockX = target ? target.x : 0;
      s.lockY = target ? target.y : 0;

      if (s.atkCd <= 0) {
        if (target) {
          if (target.id === s.lastTargetId && (s.heatResetTimer || 0) > 0) {
            s.targetHeatStacks = Math.min(maxHeat, (s.targetHeatStacks || 0) + 1);
          } else {
            s.targetHeatStacks = 0;
          }
          s.lastTargetId = target.id;
          if (s.kind === 'turret') s.tankId = target.kind === 'minion' ? null : target.id;
          s.heatResetTimer = heatReset;

          const baseDmg = s.attackDmg || (s.kind === 'base' ? 26 : 20);
          const dmg = Math.round(baseDmg * (1 + (s.targetHeatStacks || 0) * heatStep));
          showStructureBeam(s, target.x, target.y);
          if (world.duelMode) world.pushNetFx('towerShot', -1, target.x, target.y, i);
          s.atkCd = Math.max(0, (s.attackInterval || 0.95) + nextAttack);
          if (target.kind === 'minion') damageMinion(world, target, dmg, s.team);
          else damageMech(
            world,
            target,
            dmg,
            null,
            s.kind === 'base' ? '被敌方基地防御金光击毁' : '被敌方守护塔金光击毁',
            { ownerTeam: s.team, ignoreBurstCap: true, dmgSource: 'env', color: s.targetHeatStacks >= 2 ? '#ef4444' : '#fb7185' }
          );
          if (world.state !== 'playing') return;
        } else {
          s.lastTargetId = null;
          s.targetHeatStacks = 0;
          s.heatResetTimer = 0;
        }
      }
    }
    syncLockWarning(world);
  }

  // 3. Neutral Buff Camps & River Bosses
  if (Array.isArray(world.neutrals)) {
    for (let i = 0; i < world.neutrals.length; i++) {
      const camp = world.neutrals[i];
      if (!camp) continue;
      if (camp.hitFlashTimer > 0) camp.hitFlashTimer = Math.max(0, camp.hitFlashTimer - dt);
      if (camp.aoeFlashTimer > 0) camp.aoeFlashTimer = Math.max(0, camp.aoeFlashTimer - dt);
      if (camp.combatDelay > 0) camp.combatDelay = Math.max(0, camp.combatDelay - dt);
      if (camp.atkCd > 0) camp.atkCd = Math.max(0, camp.atkCd - dt);
      if (camp.aoeCd > 0) camp.aoeCd = Math.max(0, camp.aoeCd - dt);

      if (!camp.alive) {
        if (camp.kind === 'overlord' && camp.dropTime > 0) {
          camp.dropTime = Math.max(0, camp.dropTime - dt);
          if (camp.dropTime > 0) takeFang(world, camp);
        }
        camp.respawnTimer = Math.max(0, (camp.respawnTimer || 0) - dt);
        const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
        if (isBoss && !camp.warnSent && camp.respawnTimer > 0 && camp.respawnTimer <= 10) {
          camp.warnSent = true;
          announceBoss(world, camp, 'soon');
        }
        if (camp.respawnTimer === 0) {
          camp.alive = true;
          camp.dropTime = 0;
          camp.hunterTeam = null;
          const baseDef = ARENA_NEUTRAL_CAMPS?.find((c) => c.id === camp.id);
          const baseMaxHp = baseDef?.maxHp || camp.maxHp;
          if (isBoss && world.overdrivePhaseActive) {
            camp.overdrive = true;
            camp.maxHp = Math.round(baseMaxHp * 1.25);
          } else {
            camp.overdrive = false;
            camp.maxHp = baseMaxHp;
          }
          camp.hp = camp.maxHp;
          camp.aggroTargetId = null;
          camp.aoeWindup = 0;
          camp.warnSent = false;
          for (const hero of world.mechs || []) {
            if (!hero || hero.dead) continue;
            const prevX = hero.x, prevY = hero.y;
            settleFooting(world, hero);
            const sdx = hero.x - prevX, sdy = hero.y - prevY;
            if (sdx || sdy) {
              for (const seg of hero.body || []) {
                seg.x += sdx;
                seg.y += sdy;
              }
              hero.trail?.shiftAll?.(sdx, sdy);
            }
          }
          if (isBoss) announceBoss(world, camp, 'spawn');
        }
        continue;
      }

      let aggroTarget = camp.aggroTargetId ? world.getMechById?.(camp.aggroTargetId) : null;
      const leash = camp.leashDist || (camp.kind === 'tyrant' || camp.kind === 'overlord' ? 290 : 250);
      if (!aggroTarget || aggroTarget.dead || Math.hypot(aggroTarget.x - camp.x, aggroTarget.y - camp.y) > leash) {
        camp.aggroTargetId = null;
        aggroTarget = null;
      }

      if (!aggroTarget) {
        if (camp.aoeWindup > 0) camp.aoeWindup = 0;
        if (camp.combatDelay <= 0 && camp.hp < camp.maxHp) {
          camp.hp = Math.min(camp.maxHp, camp.hp + camp.maxHp * 0.18 * dt);
        }
        continue;
      }

      const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
      if (isBoss) {
        if (camp.aoeWindup > 0) {
          camp.aoeWindup = Math.max(0, camp.aoeWindup - dt);
          if (camp.aoeWindup === 0) {
            const aoeR = camp.aoeRadius || 165;
            const aoeDmg = camp.aoeDmg || 28;
            camp.aoeFlashTimer = 0.28;
            camp.aoeCd = camp.aoeCdBase || 7.5;
            if (typeof world.addShockwave === 'function') {
              world.addShockwave(camp.x, camp.y, aoeR, camp.color || '#f59e0b', 'ring');
            }
            for (const hero of [...(world.mechs || [])]) {
              if (!hero || hero.dead || isMechIntangible(hero) || !world.mechs.includes(hero)) continue;
              if (Math.hypot(hero.x - camp.x, hero.y - camp.y) <= aoeR) {
                queuePulseKnockback(hero, camp, 110, aoeR, null, world);
                damageMech(world, hero, aoeDmg, null, `遭 ${camp.name} 震荡波击杀`, {
                  ignoreBurstCap: true,
                  dmgSource: 'env',
                  color: camp.color || '#f59e0b',
                });
              }
            }
            for (const minion of world.minions || []) {
              if (!minion || !minion.alive) continue;
              if (Math.hypot(minion.x - camp.x, minion.y - camp.y) <= aoeR + (minion.r || 16)) {
                pushMinion(world, minion, camp, 110, aoeR + (minion.r || 16));
                slowMinion(minion, 0.7);
                damageMinion(world, minion, aoeDmg, -1);
              }
            }
            for (let di = (world.decoys?.length || 0) - 1; di >= 0; di--) {
              const dc = world.decoys[di];
              if (dc && Math.hypot(dc.x - camp.x, dc.y - camp.y) <= aoeR) {
                world.destroyDecoy ? world.destroyDecoy(di, camp.color || '#f59e0b') : world.decoys.splice(di, 1);
              }
            }
          }
          continue;
        }
        if (camp.aoeCd <= 0) {
          camp.aoeWindup = camp.aoeWindupDur || 0.85;
          continue;
        }
      }

      const atkRange = camp.atkRange || ((camp.r || 28) + 125);
      if (camp.atkCd <= 0 && !isMechIntangible(aggroTarget) && Math.hypot(aggroTarget.x - camp.x, aggroTarget.y - camp.y) <= atkRange) {
        camp.atkCd = camp.atkInterval || 1.25;
        damageMech(world, aggroTarget, camp.atkDmg || 16, null, `遭 ${camp.name} 击倒`, {
          ignoreBurstCap: true,
          dmgSource: 'env',
          color: camp.color || '#f59e0b',
        });
      }
    }
  }
}
