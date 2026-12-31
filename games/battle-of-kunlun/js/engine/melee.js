import { ARENA_OBSTACLES, COMBAT_DEPTH_CONFIG, HEAD_R, TEAM_RED, attackColor, decodeSwing, encodeSwing, meleeReach } from '../core/constants.js';
import { lineBlockedByWalls, normalizeAngle } from '../core/math.js';
import { canTargetStructure } from '../core/siege.js';
import { isMechIntangible, queuePulseKnockback } from './unit.js';
import { damageMech, healMech, refundCasterCd, stripTail } from './combat.js';
import { damageFieldTarget, damageStructure, fieldTargets } from './objectives.js';
import { pushFieldTarget } from './minions.js';

function showSwing(world, x, y, plan) {
  const { hero, cfg, angle, range, empowered, hasSpellblade: spellblade } = plan;
  const color = attackColor(hero, empowered, spellblade);
  const arc = world.addSlashArc?.(x, y, angle, range, cfg.arcRad, color, empowered || spellblade, empowered ? .25 : .18);
  if (arc) {
    arc.style = hero.skill;
    arc.wallPierce = plan.wallPierce ?? hero.basicWallPierce ?? Boolean(cfg.wallPierce);
  }
  return color;
}

export function replaySwing(world, x, y, packed) {
  const plan = decodeSwing(packed);
  if (plan) showSwing(world, x, y, plan);
}

function announceSwing(world, caster, plan) {
  const color = showSwing(world, caster.x, caster.y, plan);
  if (world.duelMode) {
    world.pushNetFx('aaSlash', caster.playerId >= 0 ? caster.playerId : -1, caster.x, caster.y, encodeSwing(plan));
  }
  return color;
}

function reachContact(world, caster, plan, target, padding, tolerance) {
  const dx = target.x - caster.x, dy = target.y - caster.y;
  const reach = meleeReach(plan.range) + padding;
  return dx * dx + dy * dy <= reach * reach &&
    Math.abs(normalizeAngle(Math.atan2(dy, dx) - plan.angle)) <= plan.cfg.arcRad * .5 + tolerance &&
    (plan.wallPierce || !lineBlockedByWalls(caster.x, caster.y, target.x, target.y, world.obstacles || ARENA_OBSTACLES));
}

// A bite stops at the nearest body in the chosen direction. Sweeps can
// hit several targets, each once. Resolve cover before candidates for a
// bite, so an invulnerable tower cannot soak a hit intended for a guard.
export function inFront(world, caster, plan, team) {
  const hits = [];
  let closest = Infinity;
  function add(target, kind, size, tolerance) {
    if (!reachContact(world, caster, plan, target, size, tolerance)) return;
    if (plan.cfg.single) {
      const gap = Math.hypot(target.x - caster.x, target.y - caster.y) - (size || HEAD_R);
      if (gap >= closest) return;
      closest = gap;
      hits.length = 0;
    }
    hits.push({ target, kind });
  }
  for (const target of world.mechs) {
    if (target !== caster && !target.dead && (target.team ?? TEAM_RED) !== team && !isMechIntangible(target)) {
      add(target, 'hero', 0, .14);
    }
  }
  for (const s of world.structures || []) {
    if (s.destroyed || s.team === team) continue;
    if (plan.cfg.single && !canTargetStructure(world, s, caster)) continue;
    add(s, 'building', s.r || 36, .26);
  }
  for (const unit of fieldTargets(world, team)) {
    if (unit?.alive) add(unit, 'field', unit.r || 28, .24);
  }
  for (const echo of world.decoys || []) {
    if (echo && echo.owner !== caster.id && (echo.team ?? world.getOwnerTeam(echo.owner)) !== team) {
      add(echo, 'echo', 0, .15);
    }
  }
  return hits;
}

export function strikeInReach(world, caster, plan, team, isAmbush, mult) {
  const { cfg, hero, empowered, hasSpellblade, role, range } = plan;
  const color = announceSwing(world, caster, plan);
  const warrior = role === 'warrior';
  const finisher = role === 'assassin' && empowered;
  const bonus = COMBAT_DEPTH_CONFIG.spellbladeRoleBonus;
  const dmg = Math.round(cfg.dmg * (empowered ? cfg.empoweredMult ?? 1 : 1) * mult);
  const push = empowered && cfg.empoweredPush;
  let hitAny = false, stripped = false, refunded = false;
  for (const { target, kind } of inFront(world, caster, plan, team)) {
    if (world.state !== 'playing' || caster.dead) return;
    if (kind === 'echo') {
      const i = world.decoys.indexOf(target);
      if (i >= 0) world.destroyDecoy(i, color);
      continue;
    }
    if (kind === 'hero') {
      if (!world.mechs.includes(target) || target.dead) continue;
      const execute = finisher && target.hp < target.maxHp * cfg.empoweredExecThreshold;
      const hit = damageMech(world, target, execute ? Math.round(dmg * cfg.empoweredExecMult) : dmg,
        caster.id, '被' + hero.name + '的' + cfg.name + '击倒', {
          color, mode: 'cut', ownerTeam: team, empowered, spellblade: hasSpellblade, ambush: isAmbush, dmgSource: 'basic',
        });
      hitAny = true;
      if (hit.blocked) continue;
      if (finisher && hit.dmg > 0 && !refunded) {
        refundCasterCd(caster, cfg.empoweredCdRefund, 2);
        refunded = true;
      }
      if (hit.killed || !world.mechs.includes(target)) continue;
      if (finisher && hit.dmg > 0) target.woundTimer = Math.max(target.woundTimer || 0, cfg.empoweredWound);
      if (hasSpellblade && warrior && !stripped) {
        stripped = true;
        stripTail(world, target, bonus.warriorStrip, caster.id, '#fde047', '⚡ 破甲 ');
      }
      if (push) queuePulseKnockback(target, caster, push, range + 40, caster.id, world);
    } else if (kind === 'building') {
      const hit = damageStructure(world, target, dmg, caster.id, { ownerTeam: team });
      if (!hit.dmg) continue;
      hitAny = true;
    } else {
      if (!target.alive) continue;
      hitAny = true;
      if (push) pushFieldTarget(world, target, caster, push, range + HEAD_R + (target.r || 28) + 36);
      damageFieldTarget(world, target, dmg, caster.id, { ownerTeam: team, dmgSource: 'basic' });
      const round = world.practice?.exchange;
      if (round && caster.id === world.localMechId && caster.ownSkill === 'hunt' && target.kind === 'minion') {
        round.blockedAt = world.simTime;
      }
    }
    world.spawnBurst(target.x, target.y, color, empowered || hasSpellblade ? 6 : 3, 1, { shape: 'spark' });
  }

  if (!warrior || caster.dead || world.state !== 'playing') return;
  if (empowered && world.barrageArrows) {
    for (let i = world.barrageArrows.length - 1; i >= 0; i--) {
      const ar = world.barrageArrows[i];
      if (!ar || ar.owner === caster.id || (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) === team) continue;
      if (!reachContact(world, caster, plan, ar, 0, .2)) continue;
      world.spawnBurst(ar.x, ar.y, '#fef08a', 3, 1, { shape: 'spark' });
      world.barrageArrows.splice(i, 1);
    }
  }
  if (hitAny) {
    const amount = (empowered ? cfg.empoweredHeal : cfg.heal) + (hasSpellblade ? bonus.warriorHeal : 0);
    healMech(world, caster, amount, '#4ade80', caster);
  }
}
