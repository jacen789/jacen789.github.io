import { startCastMotion } from '../core/beast-motion.js';
import { recordNote } from '../core/battle-log.js';
import { hiddenFrom } from '../core/team-sight.js';
import { HEAD_R, SEG_R, SKILL_CONFIG, SKILL_TYPES, WORLD_H, WORLD_W } from '../core/constants.js';
import { clampRayEnd, lineBlockedByWalls, rayCircleEntry } from '../core/math.js';
import { planSalvo, shotOrigin, swoopRange } from '../core/skill-targeting.js';
import { isOnWater } from '../core/valley.js';
import { canTargetStructure } from '../core/siege.js';
import { getMechTier, isMechIntangible, queuePulseKnockback } from './unit.js';
import { damageMech, stripTail } from './combat.js';
import { damageFieldTarget, damageStructure, fieldTargets } from './objectives.js';
import { slowMinion } from './minions.js';

export function nextSalvo(world, caster, range, sniper) {
  const { salvo, input } = caster;
  const manual = input?.attackHeld ? input.attackAimAngle : null;
  const plan = salvo?.first ?? planSalvo(world, caster, range, sniper, manual, salvo?.angle);
  if (salvo) {
    salvo.first = null;
    salvo.angle = plan.angle;
  }
  caster.castAimAngle = plan.angle;
  return plan;
}

function takeBearing(attack, caster) {
  const { angle, range } = attack;
  const start = shotOrigin(caster, angle);
  const end = clampRayEnd(start.x, start.y, angle, range, WORLD_W, WORLD_H);
  attack.x1 = start.x;
  attack.y1 = start.y;
  attack.x2 = end.x2;
  attack.y2 = end.y2;
  attack.life = attack.maxLife = end.len / SKILL_CONFIG.swoopSpeed;
}

export function queueSwoop(world, caster) {
  if (!world || !caster) return;
  const tier = getMechTier(caster);
  const range = swoopRange(tier);
  const { angle, targetId } = nextSalvo(world, caster, range, true);
  const attack = {
    owner: caster.id, ownerIdx: caster.playerId >= 0 ? caster.playerId : 15,
    ownerTeam: caster.team ?? 1, angle, targetId, range,
    width: Math.round(SKILL_CONFIG.sniperWidth * tier.scale),
    evoStage: tier.evoStage, bodyStrip: tier.sniperStrip, pierceDecoy: tier.evoStage >= 2,
    windup: SKILL_CONFIG.sniperWindup, maxWindup: SKILL_CONFIG.sniperWindup,
    fired: false, color: SKILL_TYPES.sniper.color,
  };
  takeBearing(attack, caster);
  world.swoops.push(attack);
  if (world.swoops.length > 8) world.swoops.shift();
}

function prepare(world, attack, caster) {
  if (Math.hypot(caster.x - attack.x1, caster.y - attack.y1) > 180) return false;
  if (attack.targetId != null && attack.windup > SKILL_CONFIG.sniperLockTail) {
    const prey = world.getMechById(attack.targetId);
    if (prey && !isMechIntangible(prey) && !hiddenFrom(world, prey, attack.ownerTeam) &&
        Math.hypot(prey.x - caster.x, prey.y - caster.y) <= attack.range + HEAD_R * 2) {
      attack.angle = Math.atan2(prey.y - caster.y, prey.x - caster.x);
    } else {
      // Retain the last visible heading, never a bearing into the brush.
      attack.targetId = null;
    }
  }
  if (caster.salvo) caster.salvo.angle = attack.angle;
  caster.castAimAngle = attack.angle;
  startCastMotion(caster, attack.windup > 0 ? .21 : .17);
  takeBearing(attack, caster);
  if (attack.windup > 0) return true;
  attack.fired = true;
  attack.touched = new Set();
  const local = world.getLocalMech();
  if (attack.owner === world.localMechId || local && Math.hypot(caster.x - local.x, caster.y - local.y) < 850) {
    world.pushSound('sniper');
  }
  if (world.duelMode && attack.ownerIdx < 15) world.pushNetFx('sniper', attack.ownerIdx, attack.x1, attack.y1);
  return true;
}

function catchPrey(world, attack, target, body) {
  const { owner, ownerTeam, x1, y1, evoStage = 0 } = attack;
  const color = SKILL_TYPES.sniper.color;
  // Read the terrain and debuff BEFORE this hit applies its own slow.
  const wet = isOnWater(world, target);
  const hooked = wet || target.voltStunTimer > 0;
  const hit = damageMech(world, target, (body ? 24 : 38) + evoStage * 4, owner, '被蛊雕扑杀', {
    color, ownerTeam, mode: 'sniper', shieldLabel: '护盾挡住猎影',
    feat: owner === world.localMechId && lineBlockedByWalls(x1, y1, target.x, target.y, world.obstacles)
      ? 'sniper' : null,
  });
  if (hit.blocked || !hit.dmg || world.state !== 'playing') return;
  world.cinema?.hit(owner, target, hit.dmg);
  world.addShockwave?.(target.x, target.y, 78, color, 'talon', { team: ownerTeam });
  if (!hit.killed && world.mechs.includes(target)) {
    const stripped = stripTail(world, target, attack.bodyStrip || SKILL_CONFIG.sniperBodyStrip, owner, color, '扑食 ');
    if (stripped && target.id === world.localMechId) world.pushSound('cut');
    if (hooked && queuePulseKnockback(target, { x: x1, y: y1 }, -SKILL_CONFIG.swoopPull,
        (attack.range || SKILL_CONFIG.sniperRange) + 70, owner, world)) {
      if (Math.hypot(target.pulsePushX, target.pulsePushY) > 1) {
        recordNote(world, world.getMechById(owner), wet ? 'waterCatch' : 'slowCatch', target);
      }
      world.addPopup?.(target.x, target.y, '擒回', '#a4f1ff', .76, 1);
    }
    target.voltStunTimer = Math.max(target.voltStunTimer || 0, .35);
  }
  if (evoStage < 3) return;
  for (const other of world.mechs) {
    if (other.team === ownerTeam || isMechIntangible(other)) continue;
    if (Math.hypot(other.x - target.x, other.y - target.y) <= 72) {
      other.voltStunTimer = Math.max(other.voltStunTimer || 0, .45);
    }
  }
  for (const m of world.minions || []) {
    if (m.alive && m.team !== ownerTeam && Math.hypot(m.x - target.x, m.y - target.y) <= 72 + m.r) slowMinion(m, .45);
  }
}

// Query only the distance covered this tick. A creature can run behind
// the shadow after it passes. Equal frame end-points share a touched set.
function crossGround(world, attack, dt) {
  const { owner, ownerTeam, angle, width, x1, y1 } = attack;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const speed = SKILL_CONFIG.swoopSpeed;
  const distance = speed * (attack.maxLife - attack.life);
  const x = x1 + dx * distance, y = y1 + dy * distance;
  const advance = Math.min(attack.life, dt) * speed;
  const contacts = [];
  function consider(target, kind, size, segments = false) {
    if (attack.touched.has(target)) return;
    let at = rayCircleEntry(x, y, dx, dy, target.x, target.y, size + width, advance);
    let body = false;
    if (segments && target.body?.length) {
      for (const p of target.body) {
        const d = rayCircleEntry(x, y, dx, dy, p.x, p.y, SEG_R + width, advance);
        if (d < at) {
          at = d;
          body = true;
        }
      }
    }
    if (Number.isFinite(at)) contacts.push({ target, kind, at, body });
  }
  for (const unit of world.mechs) {
    if (unit.team !== ownerTeam && unit.id !== owner && !isMechIntangible(unit)) consider(unit, 'hero', HEAD_R, true);
  }
  for (const s of world.structures || []) {
    if (s.destroyed || s.team === ownerTeam) continue;
    if (Math.abs(s.x - x) > advance + width + s.r || Math.abs(s.y - y) > advance + width + s.r) continue;
    if (canTargetStructure(world, s, attack, 'sniper')) consider(s, 'building', s.r || 36);
  }
  for (const dc of world.decoys || []) {
    if (dc.owner !== owner && (dc.team ?? world.getOwnerTeam(dc.owner)) !== ownerTeam) consider(dc, 'echo', HEAD_R, true);
  }
  for (const unit of fieldTargets(world, ownerTeam)) if (unit?.alive) consider(unit, 'field', unit.r || 28);
  const color = SKILL_TYPES.sniper.color;
  const power = 32 + (attack.evoStage || 0) * 4;
  contacts.sort((a, b) => a.at - b.at);
  for (const { target, kind, body } of contacts) {
    if (world.state !== 'playing') return false;
    attack.touched.add(target);
    if (kind === 'echo') {
      const i = world.decoys.indexOf(target);
      if (i >= 0) world.destroyDecoy(i, color);
      if (!attack.pierceDecoy) return false;
      continue;
    }
    if (kind === 'hero') {
      catchPrey(world, attack, target, body);
      return false;
    }
    if (kind === 'building') {
      const hit = damageStructure(world, target, power, owner, {
        ownerTeam, origin: { x: x1, y: y1 }, skillId: 'sniper',
      });
      if (hit.dmg) world.spawnBurst(target.x, target.y, color, 6, 1, { shape: 'shard' });
      return false;
    }
    damageFieldTarget(world, target, power, owner, { ownerTeam });
    if (target.alive) slowMinion(target, .35);
    world.spawnBurst(target.x, target.y, color, 4, 1, { shape: 'shard' });
  }
  attack.life -= dt;
  return attack.life > 1e-8;
}

export function stepSwoops(world, dt) {
  if (!world.swoops?.length) return;
  // A death can cancel other windups in the same frame.
  for (const attack of world.swoops.slice()) {
    if (world.state !== 'playing') return;
    if (!world.swoops.includes(attack)) continue;
    let flight = dt;
    if (!attack.fired) {
      flight -= attack.windup;
      attack.windup = flight >= -1e-8 ? 0 : -flight;
      const caster = world.getMechById(attack.owner);
      if (caster && !caster.dead && prepare(world, attack, caster)) {
        if (!attack.fired || flight < 1e-8) continue;
      } else {
        world.swoops.splice(world.swoops.indexOf(attack), 1);
        continue;
      }
    }
    if (!crossGround(world, attack, flight)) {
      const i = world.swoops.indexOf(attack);
      if (i >= 0) world.swoops.splice(i, 1);
    }
  }
}
