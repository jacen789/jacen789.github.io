import { CORE_MODULES, TEAM_RED } from '../core/constants.js';
import { healMech, refundCasterCd } from './combat.js';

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
