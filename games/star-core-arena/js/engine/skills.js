import {
  ARENA_OBSTACLES,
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
import { isSameTeam } from '../core/roster.js';
import {
  applyMagneticAimAssist,
  findAutoAimAngle,
  getSkillAimSpec,
  isSnakeIntangible,
} from '../core/skill-targeting.js';
import {
  getHeroSkillUltCooldown,
  getSnakeTier,
  resolveObstacleCollision,
  resolveStructureCollision,
} from './unit.js';
import { damageSnake, growSnake, healSnake, refundCasterCd } from './combat.js';
import { fireBarrageSalvo, queueSniperShot } from './projectiles.js';
import { dropBlazeMine } from './hazards.js';
import {
  applySkillToSnake,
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
  applySkillToSnake,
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

export function activateHeroSkill(world, snake, slot = 2, aimAngle = null) {
  if (!world || world.state !== 'playing' || !snake) return false;
  const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
  const kit = getHeroKit(snake.heroIdx);
  const skillDef = kit?.[s];
  if (!skillDef) return false;
  if (!Array.isArray(snake.skillCooldowns)) snake.skillCooldowns = [0, 0, 0];
  const cdrMult = CORE_MODULES[snake.coreMod]?.cdrMult || 1;

  if (s === 2) {
    const skillId = skillDef.id;
    if (!SKILL_TYPES[skillId]) return false;
    if ((snake.skillCooldowns[2] || 0) > 0) return false;
    if (snake.skillBuffers) snake.skillBuffers[2] = 0;
    if (snake.skillBufferAims) snake.skillBufferAims[2] = null;
    if (snake.skillReadyTimers) snake.skillReadyTimers[2] = 0;
    if (snake.skillDeniedTimers) snake.skillDeniedTimers[2] = 0;
    const cd = Number((getHeroSkillUltCooldown(snake) * cdrMult).toFixed(2));
    snake.skillCooldowns[2] = cd;
    if (snake.kind === 'bot') snake.abilityCooldown = cd;
    applySkillToSnake(world, snake, skillId, aimAngle);
    snake.spellbladeTimer = COMBAT_DEPTH_CONFIG.spellbladeDur || 3.0;
    if (snake.id === world.localSnakeId) world.pushSound?.('spellblade');
    return true;
  }

  if ((snake.skillCooldowns[s] || 0) > 0) return false;
  if (snake.skillBuffers) snake.skillBuffers[s] = 0;
  if (snake.skillBufferAims) snake.skillBufferAims[s] = null;
  if (snake.skillReadyTimers) snake.skillReadyTimers[s] = 0;
  if (snake.skillDeniedTimers) snake.skillDeniedTimers[s] = 0;
  snake.skillCooldowns[s] = Number(((skillDef.cd || 6.0) * cdrMult).toFixed(2));
  executeTacticalSkill(world, snake, skillDef, aimAngle);
  snake.spellbladeTimer = COMBAT_DEPTH_CONFIG.spellbladeDur || 3.0;
  if (snake.id === world.localSnakeId) world.pushSound?.('spellblade');
  return true;
}

export function activateRecover(world, snake) {
  if (!world || !snake || world.state !== 'playing') return false;
  if ((snake.recoverCd || 0) > 0) return false;
  const cd = SKILL_CONFIG.recoverCd || 16.0;
  const instantHp = SKILL_CONFIG.recoverInstantHp || 28;
  const dur = SKILL_CONFIG.recoverDuration || 3.5;

  snake.recoverCd = cd;
  snake.recoverTimer = dur;
  snake.recoverReadyTimer = 0;
  snake.recoverDeniedTimer = 0;
  snake.voltStunTimer = 0;

  healSnake(world, snake, instantHp, '#4ade80');
  emitShockwave(world, snake.x, snake.y, 108, '#4ade80', 'heal', { radius: 14, alpha: 0.92, decay: 1.8 });
  world.spawnBurst(snake.x, snake.y, '#4ade80', 12, 1, { shape: 'cross', secondary: '#bbf7d0' });

  if (snake.id === world.localSnakeId) {
    world.pushSound('heal');
    world.pushVibrate(10);
    world.addPopup(snake.x, snake.y - 24, `💚 恢复 +${instantHp} HP`, '#4ade80', 1.1, 1.05);
  }
  return true;
}

export function stepSnakeSkillTimers(world, snake, dt) {
  const wasFrost = (snake.frostTimer || 0) > 0;
  const wasGhost = (snake.ghostTimer || 0) > 0;
  const tier = getSnakeTier(snake);
  const evo = tier.evoStage || 0;
  const casterTeam = snake.team ?? TEAM_RED;

  for (const key of SKILL_TIMER_KEYS) {
    if (key === 'barrageTimer' || key === 'sniperTimer' || key === 'pulseTimer' || key === 'blazeTimer') continue;
    if (snake[key] > 0) snake[key] = Math.max(0, snake[key] - dt);
  }
  if (wasGhost && (snake.ghostTimer || 0) <= 0) {
    resolveObstacleCollision(snake, ARENA_OBSTACLES, { force: true });
    if (world?.structures) resolveStructureCollision(snake, world.structures, { force: true });
  }
  if ((snake._ghostUltTimer || 0) > 0) snake._ghostUltTimer = Math.max(0, snake._ghostUltTimer - dt);
  if ((snake.spellbladeTimer || 0) > 0) snake.spellbladeTimer = Math.max(0, snake.spellbladeTimer - dt);
  if (snake.voltStunTimer > 0) snake.voltStunTimer = Math.max(0, snake.voltStunTimer - dt);
  if ((snake.hitFlashTimer || 0) > 0) snake.hitFlashTimer = Math.max(0, snake.hitFlashTimer - dt);
  if ((snake.combatDelay || 0) > 0) snake.combatDelay = Math.max(0, snake.combatDelay - dt);
  if ((snake.castAnimTimer || 0) > 0) snake.castAnimTimer = Math.max(0, snake.castAnimTimer - dt);
  if ((snake.recentDamageTimer || 0) > 0) {
    snake.recentDamageTimer = Math.max(0, snake.recentDamageTimer - dt);
    if (snake.recentDamageTimer === 0) snake.recentHits = 0;
  }

  const woundHealMult = (snake.woundTimer || 0) > 0 ? (SKILL_CONFIG.woundHealMult || 0.55) : 1;
  if ((snake.recoverTimer || 0) > 0 && (snake.hp ?? 0) > 0 && (snake.maxHp || 0) > 0 && snake.hp < snake.maxHp) {
    const recRate = (SKILL_CONFIG.recoverTickHeal || 8) * woundHealMult;
    const prevHp = snake.hp;
    snake.hp = Math.min(snake.maxHp, snake.hp + recRate * dt);
    const healed = snake.hp - prevHp;
    if (healed > 0) {
      snake.healingDone = (snake.healingDone || 0) + healed;
      if (Number.isInteger(snake.heroIdx)) {
        const hst = world.getHeroStat?.(snake.team, snake.heroIdx) || world.heroStats?.[snake.heroIdx];
        if (hst) hst.healingDone = (hst.healingDone || 0) + healed;
      }
      if (snake.playerId >= 0 && world.duelStats?.[snake.playerId]) {
        world.duelStats[snake.playerId].healingDone = (world.duelStats[snake.playerId].healingDone || 0) + healed;
      }
    }
  }

  const buffRegen =
    ((snake.blueBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.blueRegen ?? 4) : 0) +
    ((snake.overlordBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.overlordRegen ?? 8) : 0);
  if (buffRegen > 0 && (snake.hp ?? 0) > 0 && (snake.maxHp || 0) > 0 && snake.hp < snake.maxHp) {
    snake.hp = Math.min(snake.maxHp, snake.hp + buffRegen * woundHealMult * dt);
  }

  const modRegenMult = CORE_MODULES[snake.coreMod]?.regenMult || 1;
  const regenRate = (SKILL_CONFIG.outOfCombatRegen || 7) * modRegenMult * woundHealMult;
  if ((snake.combatDelay || 0) <= 0 && (snake.hp ?? 0) > 0 && (snake.maxHp || 0) > 0 && snake.hp < snake.maxHp) {
    snake.hp = Math.min(snake.maxHp, snake.hp + regenRate * dt);
  }
  if ((snake.shieldTimer || 0) <= 0) snake.shieldCharges = 0;

  if (wasFrost && (snake.frostTimer || 0) === 0 && evo >= 3) {
    emitFrostNova(world, snake);
  }
  if (snake.frostTimer > 0 && evo >= 2 && world.barrageArrows && world.barrageArrows.length > 0) {
    const fR = Math.round(SKILL_CONFIG.frostRadius * tier.scale);
    const fR2 = fR * fR;
    for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
      const ar = world.barrageArrows[ai];
      const dx = ar.x - snake.x;
      const dy = ar.y - snake.y;
      if (ar.owner !== snake.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== casterTeam &&
          dx * dx + dy * dy <= fR2) {
        world.spawnBurst(ar.x, ar.y, '#7dd3fc', 5, 1, { shape: 'shard' });
        world.barrageArrows.splice(ai, 1);
      }
    }
  }
  if (snake.frenzyTimer > 0) {
    if (evo >= 2 && world.barrageArrows && world.barrageArrows.length > 0) {
      for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
        const ar = world.barrageArrows[ai];
        const dx = ar.x - snake.x;
        const dy = ar.y - snake.y;
        if (ar.owner !== snake.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== casterTeam &&
            dx * dx + dy * dy <= 22500) {
          world.spawnBurst(ar.x, ar.y, '#f43f5e', 5, 1, { shape: 'spark' });
          world.barrageArrows.splice(ai, 1);
        }
      }
    }
    snake.frenzyZapCd = Math.max(0, (snake.frenzyZapCd || 0) - dt);
    if (snake.frenzyZapCd <= 0) {
      snake.frenzyZapCd = 1.35;
      let bestOpp = null;
      let bestD2 = 195 * 195;
      for (const other of world.snakes) {
        if (!other || other === snake || isSameTeam(snake, other) || isSnakeIntangible(other)) continue;
        if (world.isSnakeStealthedFrom?.(other, casterTeam)) continue;
        const dx = other.x - snake.x;
        const dy = other.y - snake.y;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestD2) {
          bestD2 = d2;
          bestOpp = other;
        }
      }
      if (bestOpp) {
        world.addVfxArc?.(snake.x, snake.y, bestOpp.x, bestOpp.y, '#f43f5e', 'lightning', 0.28);
        world.spawnBurst(bestOpp.x, bestOpp.y, '#f43f5e', 6, 1, { shape: 'spark', secondary: '#fef08a' });
        emitShockwave(world, bestOpp.x, bestOpp.y, 70, '#f43f5e', 'emp', { radius: 10, alpha: 0.7, decay: 2.8 });
        damageSnake(world, bestOpp, 12 + evo * 2, snake.id, '被极速电弧击杀', { color: '#f43f5e', mode: 'cut', ownerTeam: casterTeam });
        if (world.state !== 'playing' || !world.snakes.includes(snake)) return;
        healSnake(world, snake, 3, '#fb7185', snake);
      }
    }
  }

  if (snake.ghostTimer > 0 && (snake._ghostUltTimer || 0) > 0 && snake.ownSkill === 'ghost') {
    stepGhostSiphon(world, snake, dt);
    if (!world.snakes.includes(snake) || world.state !== 'playing') return;
  } else if (snake.ghostTimer <= 0 || (snake._ghostUltTimer || 0) <= 0) {
    snake.ghostSiphonCd = 0;
    if (snake.ghostTimer <= 0) snake._ghostSiphonRefunds = 0;
  }

  if (snake.barrageTimer > 0) {
    snake.barrageTimer = Math.max(0, snake.barrageTimer - dt);
    snake.barrageCd = (snake.barrageCd || 0) - dt;
    if (snake.barrageCd <= 0) {
      snake.barrageCd = tier.barrageCd || SKILL_CONFIG.barrageCd;
      fireBarrageSalvo(world, snake);
    }
  }
  if (snake.sniperTimer > 0) {
    snake.sniperTimer = Math.max(0, snake.sniperTimer - dt);
    snake.sniperCd = (snake.sniperCd || 0) - dt;
    if (snake.sniperCd <= 0) {
      snake.sniperCd = tier.sniperCd || SKILL_CONFIG.sniperCd;
      queueSniperShot(world, snake);
    }
  }
  if (snake.pulseTimer > 0) {
    snake.pulseTimer = Math.max(0, snake.pulseTimer - dt);
    snake.pulseCd = (snake.pulseCd || 0) - dt;
    if (snake.pulseCd <= 0) {
      snake.pulseCd = tier.pulseCd || SKILL_CONFIG.pulseCd;
      emitPulseWave(world, snake);
      if (!world.snakes.includes(snake) || world.state !== 'playing') return;
    }
  }
  if (snake.blazeTimer > 0) {
    snake.blazeTimer = Math.max(0, snake.blazeTimer - dt);
    snake.blazeDropCd = (snake.blazeDropCd || 0) - dt;
    if (snake.blazeDropCd <= 0) {
      snake.blazeDropCd = tier.blazeDropCd || SKILL_CONFIG.blazeDropCd;
      const tail = (snake.body && snake.body[snake.body.length - 1]) || snake;
      const mineR = Math.round(SKILL_CONFIG.blazeRadius * tier.scale);
      const mineProx = Math.round((SKILL_CONFIG.blazeProxRadius || 42) * (1 + (tier.scale - 1) * 0.5));
      if (tier.blazePair) {
        const px = -Math.sin(snake.angle) * 24;
        const py = Math.cos(snake.angle) * 24;
        dropBlazeMine(world, { x: clamp(tail.x + px, 50, WORLD_W - 50), y: clamp(tail.y + py, 50, WORLD_H - 50) }, snake.id, mineR, mineProx, evo, SKILL_CONFIG.blazeFuse, casterTeam);
        dropBlazeMine(world, { x: clamp(tail.x - px, 50, WORLD_W - 50), y: clamp(tail.y - py, 50, WORLD_H - 50) }, snake.id, mineR, mineProx, evo, SKILL_CONFIG.blazeFuse, casterTeam);
      } else {
        dropBlazeMine(world, tail, snake.id, mineR, mineProx, evo, SKILL_CONFIG.blazeFuse, casterTeam);
      }
    }
  }
  if (snake.greedTimer > 0) {
    snake.greedPulseCd = (snake.greedPulseCd || 0) - dt;
    if (snake.greedPulseCd <= 0) {
      snake.greedPulseCd = tier.greedPulseInterval || SKILL_CONFIG.greedPulseInterval || 1.5;
      const auraR = tier.greedAuraRadius || Math.round((SKILL_CONFIG.greedAuraRadius || 340) * tier.scale);
      const pGrowth = tier.greedPulseGrowth || SKILL_CONFIG.greedPulseGrowth || 1;
      const pRefund = tier.greedCdRefund || SKILL_CONFIG.greedCdRefund || 0.5;
      const pHeal = SKILL_CONFIG.greedPulseHeal || 14;
      emitShockwave(world, snake.x, snake.y, auraR, '#facc15', 'gold', { radius: 18, alpha: 0.55, decay: 1.8 });
      forEachAllyInRadius(world, snake.x, snake.y, casterTeam, auraR, (ally) => {
        growSnake(world, ally, pGrowth, 3);
        const gained = healSnake(world, ally, pHeal, '#4ade80', snake);
        refundCasterCd(ally, pRefund);
        if (ally !== snake) {
          world.addVfxArc?.(snake.x, snake.y, ally.x, ally.y, '#facc15', 'blessing', 0.30);
        }
        if (gained > 0) world.spawnBurst(ally.x, ally.y, '#4ade80', 4, 1, { shape: 'cross' });
      });
      if (evo >= 3) {
        blastOpposingRadius(world, snake.x, snake.y, snake.id, casterTeam, {
          radius: 220,
          push: 85,
          slowDur: 0.45,
          dmg: 14,
          stripSegs: 1,
          color: '#facc15',
          style: 'gold',
          icon: '👑',
        }, snake);
      }
    }
  } else {
    snake.greedPulseCd = 0;
  }
}
