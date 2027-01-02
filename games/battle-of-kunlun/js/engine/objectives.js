import { IMPACT, markImpact, canShowHitNumber, witnessed } from '../core/pilot-impact.js';
import { recordNote } from '../core/battle-log.js';
import { getTeamBase } from '../core/match-score.js';
export { getTeamBase, remainingJadeHp } from '../core/match-score.js';
import { creditDamage } from './contribution.js';
import { publishField, leaveCue } from '../core/field-events.js';
import { screenSubject } from '../core/director.js';
import { enterCombat, hiddenInAir, isBrushExposed } from '../core/team-sight.js';
import { coverAt } from '../core/world-reactions.js';
import { emitShockwave } from './world-vfx.js';
import { attackCountdown, lineBlockedByWalls } from '../core/math.js';
import { defenseDamage, hasSiegeWave, siegeBonus, towerCover, isTankingTower, provokesTower } from '../core/siege.js';
import { canSiegeFrom, isShellGuard } from '../core/lanes.js';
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
  const watching = world.cinema && !world.cinema.automatic && screenSubject(world);
  let warn;
  for (const s of world.structures) {
    const onMe = !s.destroyed && s.lockedTargetId != null && s.lockedTargetId === world.localMechId;
    if (world.cinema && !world.duelMode) {
      const lock = !s.destroyed && s.lockedTargetId != null &&
        (watching ? s.lockedTargetId === watching.id : !s.lockedTargetId.startsWith('wave_'));
      if (lock && !s.filmLock && (s.x - world.camX) ** 2 + (s.y - world.camY) ** 2 < 750 ** 2) warn ??= s;
      s.filmLock = lock;
    } else if (onMe && !s.prevLockedLocal) warn ??= s;
    s.prevLockedLocal = onMe;
  }
  if (warn) world.pushSound?.(world.cinema ? 'fieldLock' : 'turretLock', { x: warn.x, y: warn.y });
}

// Reliable cues carry a world index, never the host's colour or wording.
// Replaying a cue is purely visual. Only the host damages a structure.
function announceStructure(world, struct, kind) {
  if (world.duelMode) world.pushNetFx(kind, -1, struct.x, struct.y, world.structures.indexOf(struct));
  showStructureEvent(world, struct, kind);
}

export function showStructureEvent(world, struct, kind) {
  if (!struct) return;
  const viewer = screenSubject(world)?.team;
  const lane = laneName(struct.lane, viewer);
  if (kind === 'siege') {
    if (viewer === struct.team) {
      const msg = struct.kind === 'base' ? '木禾告急 · 回防' : lane + struct.name + '正遭攻击';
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
    const opened = lost ? lane + '失守 · 我方木禾失盾' : '打通' + lane + ' · 敌方木禾失盾';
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
  let shielded = false;
  if (cover === 'hero') {
    shielded = true;
    scaled *= .35;
  } else if (struct.kind === 'base' && isBaseShielded(world, struct.team)) {
    shielded = true;
    scaled *= MOBA_BUFF_CONFIG.baseShieldDr;
  }

  // Check again at impact, even on the unsealed tree. Clearing the
  // last soldier takes away this bonus but not an existing hero tank.
  if (world.overdrivePhaseActive && !shielded &&
      (cover === 'wave' || (struct.kind === 'base' && hasSiegeWave(world, struct)))) {
    scaled *= 1 + siegeBonus(world, attackerId != null);
  }
  const floor = struct.kind === 'base' && shielded ? 1 : 0;
  // The fang and a braced stone share one multiplier. Heroes never use it.
  const multiplier = opts.empoweredSiege && !attacker ? 2 : 1;
  const dmg = Math.min(struct.hp - floor, Math.max(1, Math.round(scaled)) * multiplier);
  if (dmg <= 0) return { destroyed: false, dmg: 0 };
  if (attacker) {
    creditDamage(world, attacker, dmg, 'siegeDamage');
    if (!opts.starburst) world.recordPilotHit?.(attacker, struct);
  }
  const unseal = struct.kind === 'turret' && dmg >= struct.hp && isBaseShielded(world, struct.team);
  struct.hp = Math.max(0, struct.hp - dmg);
  updateStructureCue(struct, true);

  if (attacker) {
    enterCombat(attacker);
    const contact = witnessed(world, attacker, struct);
    if (contact) markImpact(world, attacker, shielded ? IMPACT.HIT : IMPACT.BREACH);
    if (canShowHitNumber(world, attacker, struct, contact)) {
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
    if (struct.role === 'high') world.cinema?.mark(struct, opened ? '高门已破 · 木禾失守在即' : '开明门破 · 直抵木禾', 46);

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
  world.showBanner?.('决胜 · 带兵破门更快，木禾不再回血', '#f59e0b', 3);
  world.pushSound?.('bossSpawn');
  for (const camp of world.neutrals || []) {
    if (camp && (camp.kind === 'tyrant' || camp.kind === 'overlord')) {
      world.addMinimapPing?.(camp.x, camp.y, camp.color || '#f59e0b', 34, 1.8);
    }
  }
}

// Close on the very step that crosses the mark, before a flying stone
// lands. A direct objective tick without a world step also checks it.
export function checkClosingPhase(world) {
  if (!world.practice?.roam && !world.overdrivePhaseActive && world.simTime + 1e-8 >= COMBAT_DEPTH_CONFIG.overdrivePhaseSec) {
    world.overdrivePhaseActive = true;
    announceClosingPhase(world);
  }
}

export function stepStructuresAndNeutrals(world, dt) {
  if (!world || world.state !== 'playing' || !(dt > 0)) return;
  if (world.practice?.roam) return stepNeutrals(world, dt);
  checkClosingPhase(world);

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
              dmgSource: 'env', fieldSource: 'defense', structureRole: 'spring',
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
  const maxHeat = TURRET_HEAT_CONFIG?.maxStacks ?? 3;
  const heatReset = TURRET_HEAT_CONFIG?.resetSec ?? 2.5;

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

        if (hiddenInAir(world, e, s.team)) {
          if (s.lockedTargetId === e.id) {
            publishField(world, 'lostLock', e, 1, e);
            const seen = leaveCue(world, 'lostLock', s, e, 1 << e.team);
            if (seen & (1 << e.team)) recordNote(world, e, 'lostLock', s);
          }
          continue;
        }
        const isDivingAlly = provokesTower(world, s, e);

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

      // Losing sight cancels the lock, but not the previous hit's heat.
      if (s.atkCd <= 0 && target) {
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
        if (s.kind === 'turret' && target.kind === 'minion' && isShellGuard(target) && s.targetHeatStacks > 1) {
          s.targetHeatStacks = 1;
          emitShockwave(world, target.x, target.y, 34, '#fff4b3', 'shellHeat');
        }
        const dmg = defenseDamage(s, target.kind === 'minion');
        showStructureBeam(s, target.x, target.y);
        if (world.duelMode) world.pushNetFx('towerShot', -1, target.x, target.y, i);
        s.atkCd = Math.max(0, (s.attackInterval || 0.95) + nextAttack);
        if (target.kind === 'minion') damageMinion(world, target, dmg, s.team);
        else {
          // Read exposure before the hit refreshes it. A nearby scout
          // alone or a blocked shot isn't evidence of a mistimed retreat.
          const exposed = s.kind === 'turret' && isBrushExposed(target) && coverAt(world, target);
          const hit = damageMech(
            world,
            target,
            dmg,
            null,
            s.kind === 'base' ? '被敌方木禾击倒' : '被敌方开明兽击倒',
            {
              ownerTeam: s.team, ignoreBurstCap: true, dmgSource: 'env', fieldSource: 'defense', tower: s.kind === 'turret',
              structureRole: s.kind === 'base' ? 'base' : s.role,
              color: s.targetHeatStacks >= 2 ? '#ef4444' : '#fb7185',
            }
          );
          if (exposed && hit.dmg > 0) recordNote(world, target, 'exposed');
        }
        if (world.state !== 'playing') return;
      }
    }
    syncLockWarning(world);
  }

  // 3. Neutral Buff Camps & River Bosses
  stepNeutrals(world, dt);
}
