// Only public objectives and the local pilot's condition can influence this cue.
export function battleGoal(structures, local) {
  if (!local || local.dead || !structures?.length) return null;
  const intact = building => !building.destroyed && building.hp > 0;
  const base = structures.find(s => s.team === local.team && s.kind === 'base');
  if (base && intact(base) && base.underAttackCd > 0) {
    return { target: base, label: '回防己方水晶' };
  }
  const tower = structures.find(s => s.team !== local.team && s.kind === 'turret' && intact(s));
  if (tower) return { target: tower, label: '攻破敌方守护塔' };
  const crystal = structures.find(s => s.team !== local.team && s.kind === 'base' && intact(s));
  return crystal ? { target: crystal, label: '摧毁敌方水晶' } : null;
}

export function formatElapsed(seconds) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return [Math.floor(whole / 60), whole % 60].map(n => String(n).padStart(2, '0')).join(':');
}
