import { recordNote } from '../core/battle-log.js';
import { lineBlockedByWalls } from '../core/math.js';
import { artContacts } from '../core/art-targets.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { isOnWater } from '../core/valley.js';
import { damageMech, growMech } from './combat.js';
import { damageFieldTarget, damageStructure, fieldTargets, pushFieldTarget } from './objectives.js';
import { slowMinion } from './minions.js';
import { queuePulseKnockback } from './unit.js';
import { applyTacticalBuff, forEachAllyInRadius } from './tactical-buffs.js';
import { sendArc } from './world-vfx.js';

const inside = (a, b, r) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= r * r;

export function blessCircle(world, caster, skill) {
  let helped = false;
  forEachAllyInRadius(world, caster.x, caster.y, caster.team, skill.teamRadius, ally => {
    const healHp = (skill.healHp || 0) + Math.round((ally.maxHp - ally.hp) * (skill.healRatio || 0));
    const healed = applyTacticalBuff(world, ally, { ...skill, healHp }, caster);
    if (skill.extend && ally.graceTimer > 0 && !ally.graceExtended) {
      ally.graceTimer += skill.extend;
      ally.graceExtended = true;
    }
    if (healed && ally !== caster) helped = true;
    if (ally !== caster && (healed || skill.shieldDur)) sendArc(world, caster, ally, skill.color, 'blessing', .29);
  });
  if (helped) {
    growMech(world, caster, 1, 3);
    if (skill.id === 'dance') caster.featHits = (caster.featHits || 0) + 1;
  }
}

// A single cast can intersect many shapes. Calculate one hit per victim,
// with explicit bonuses for the two crossing bodies and the return barbs.
function extraDamage(world, sk, target, point, count) {
  if (!sk.bonus) return 0;
  switch (sk.id) {
    case 'venom_e': case 'venom': case 'drought_e':
      return isOnWater(world, target) ? sk.bonus : 0;
    case 'drought_q': return count > 1 ? sk.bonus : 0;
    case 'coil_q': return sk.coiled ? sk.bonus : 0;
    case 'coil': return inside(point, target, sk.radius / 2) ? 0 : sk.bonus;
    case 'hunt_q': return target.hp <= target.maxHp * .5 ? sk.bonus : 0;
    default: return 0;
  }
}

export function strikeArea(world, caster, sk, point, options = {}) {
  const { lines, seen, forceFrom = point, heroesOnly = false } = options;
  const { team, id: owner } = caster;
  const { radius, dmg, color } = sk;
  let hits = 0, recovered = false;
  for (const enemy of [...world.mechs]) {
    if (enemy.team === team || isMechIntangible(enemy) || seen?.has(enemy.id)) continue;
    const count = artContacts(enemy, radius, point, lines);
    if (!count) continue;
    seen?.add(enemy.id);
    const wounded = enemy.hp <= enemy.maxHp / 2;
    const bonus = extraDamage(world, sk, enemy, point, count);
    const signature = sk.returning || sk.id === 'warden' ||
      (bonus && (sk.id === 'venom' || sk.id === 'venom_e' || sk.id === 'coil_q' || sk.id === 'drought_q'));
    const hit = damageMech(world, enemy, dmg + bonus, owner, '被' + sk.name + '击倒', {
      ownerTeam: team, color, mode: 'cut', feat: signature ? caster.ownSkill : null,
    });
    if (world.state !== 'playing') return hits;
    if (!hit.dmg) continue;
    hits++;
    const restore = sk.biteHeal && wounded ? sk.biteHeal :
      sk.wetHeal && isOnWater(world, enemy) ? sk.wetHeal : 0;
    if (restore && !recovered && !caster.dead) {
      recovered = true;
      applyTacticalBuff(world, caster, { healHp: restore, shieldDur: sk.shieldDur, speedDur: sk.speedDur }, caster);
      if (sk.wetHeal) caster.featHits = (caster.featHits || 0) + 1;
    }
    if (sk.id === 'hunt' && wounded) {
      caster.skillCooldowns[0] = 0;
    }
    if (hit.killed) continue;
    if (sk.slowDur) enemy.voltStunTimer = Math.max(enemy.voltStunTimer || 0, sk.slowDur);
    if (sk.woundDur && !(sk.id === 'venom_q' && enemy.graceTimer > 0)) {
      enemy.woundTimer = Math.max(enemy.woundTimer || 0, sk.woundDur);
    }
    if (sk.push) {
      const from = (sk.id === 'coil_q' || sk.id === 'warden_q') ? caster : forceFrom;
      const reach = Math.hypot(enemy.x - from.x, enemy.y - from.y) + 1;
      queuePulseKnockback(enemy, from, sk.push, reach, owner, world);
    }
  }
  if (heroesOnly) return hits;
  for (const tower of world.structures) {
    if (tower.team === team || tower.destroyed || seen?.has(tower.id)) continue;
    if (!artContacts(tower, radius + tower.r, point, lines)) continue;
    seen?.add(tower.id);
    damageStructure(world, tower, dmg, owner, { ownerTeam: team, origin: options.origin ?? caster });
    if (world.state !== 'playing') return hits;
  }
  for (const unit of fieldTargets(world, team)) {
    if (!unit.alive || seen?.has(unit.id)) continue;
    const count = artContacts(unit, radius + (unit.r || 16), point, lines);
    if (!count) continue;
    seen?.add(unit.id);
    const bonus = unit.kind === 'minion' ? extraDamage(world, sk, unit, point, count) : 0;
    if (sk.push) {
      const from = (sk.id === 'coil_q' || sk.id === 'warden_q') ? caster : forceFrom;
      const reach = Math.hypot(unit.x - from.x, unit.y - from.y) + (unit.r || 26) + 1;
      pushFieldTarget(world, unit, from, sk.push, reach);
    }
    damageFieldTarget(world, unit, dmg + bonus, owner, { ownerTeam: team });
    if (sk.id === 'hunt_q' && hits && !caster.dead && unit.alive && !unit.isBoss &&
        !lineBlockedByWalls(caster.x, caster.y, unit.x, unit.y, world.obstacles)) {
      // The hoof beat opens the forward line. A body is still cover until
      // it has really moved. Both banks and walls can shorten this step.
      const bearing = options.angle ?? caster.angle;
      const x = -Math.sin(bearing), y = Math.cos(bearing);
      const side = (unit.x - caster.x) * x + (unit.y - caster.y) * y < -.001 ? -1 : 1;
      const from = { x: unit.x - x * side * 32, y: unit.y - y * side * 32 };
      if (pushFieldTarget(world, unit, from, sk.scatter) &&
          Math.hypot(unit.pushX, unit.pushY) > 4 && world.hasSight?.(team, unit)) {
        recordNote(world, caster, 'scatter', unit);
      }
    }
    if (unit.alive && sk.slowDur) slowMinion(unit, sk.slowDur);
    if (world.state !== 'playing') break;
  }
  return hits;
}

export function strikeLines(world, caster, sk, lines, style, origin) {
  for (const line of lines) {
    sendArc(world, line, { x: line.x2, y: line.y2 }, sk.color, style, .24, caster.team);
  }
  return strikeArea(world, caster, sk, caster, { lines, origin });
}
