import { emitShockwave } from './world-vfx.js';
import { attackCountdown, lineBlockedByWalls } from '../core/math.js';
import { towerCover, isTankingTower } from '../core/siege.js';
import { canSiegeFrom } from '../core/lanes.js';
import { teamPalette } from '../core/roster.js';
import { frontTower, protectsJade } from '../core/battle-guide.js';
import { damageMinion, nearestMinion, stepLane } from './minions.js';
import {
  ARENA_BASES,
  ARENA_FOUNTAINS,
  ARENA_TURRETS,
  COMBAT_DEPTH_CONFIG,
  CORE_MODULES,
  MOBA_BUFF_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
  TURRET_HEAT_CONFIG,
  laneName,
} from '../core/constants.js';
import { isMechIntangible } from './unit.js';
import { damageMech, growMech } from './combat.js';
import {
  damageFieldTarget,
  damageNeutral,
  fieldTargets,
  initArenaNeutrals,
  pushFieldTarget,
  pushNeutral,
  showBossEvent,
  showWildReward,
  stepNeutrals,
} from './neutrals.js';

export {
  damageFieldTarget,
  damageNeutral,
  fieldTargets,
  initArenaNeutrals,
  pushFieldTarget,
  pushNeutral,
  showBossEvent,
  showWildReward,
};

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

export function getTeamBase(world, team) {
  if (!world?.structures) return null;
  const targetTeam = team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
  return world.structures.find((s) => s.kind === 'base' && s.team === targetTeam) || null;
}

// Freeze the surviving jade at the same precision as the live HUD.
// A draw has no winning side. Never default a missing result to blue.
export function remainingJadeHp(world, winnerTeam) {
  if (winnerTeam !== TEAM_BLUE && winnerTeam !== TEAM_RED) return undefined;
  const jade = getTeamBase(world, winnerTeam);
  return jade?.hp > 0 && !jade.destroyed ? Math.ceil(jade.hp) : undefined;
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
  structure.combatDelay = hit ? 6 : Math.max(0, (structure.combatDelay || 0) - dt);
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
      world.showBanner?.(msg, '#fb7185', 2, struct.id);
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
    const lost = struct.team === viewer;
    // Events and snapshots can overtake one another. Present the host's
    // result without predicting, or changing, the health of another tower.
    const fallen = lost ? '我方' + lane + struct.name + '失守' : '击破敌方' + lane + struct.name;
    const opened = lost ? lane + '失守 · 我方灵玉失盾' : '打通' + lane + ' · 敌方灵玉失盾';
    world.showBanner?.(kind === 'unseal' ? opened : fallen, winner.light, 2.4);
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
              dmgSource: 'env', fieldSource: 'defense',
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
        // Shared sight can reveal a flanker, but the gun still needs a clear shot.
        if (lineBlockedByWalls(s.x, s.y, e.x, e.y, world.obstacles)) continue;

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

          // The fire turtle's white shell sheds the extra heat of a
          // sustained tower lock. A new target always starts cold.
          if (s.kind === 'turret' && target.kind === 'minion' && !target.ranged && s.targetHeatStacks > 1) {
            s.targetHeatStacks = 1;
            emitShockwave(world, target.x, target.y, 34, '#fff4b3', 'shellHeat');
          }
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
            {
              ownerTeam: s.team, ignoreBurstCap: true, dmgSource: 'env', fieldSource: 'defense',
              color: s.targetHeatStacks >= 2 ? '#ef4444' : '#fb7185',
            }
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
  stepNeutrals(world, dt);
}
