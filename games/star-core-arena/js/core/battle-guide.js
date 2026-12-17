export const STAR_HITS = 4;

export function isAssisted(world, pilot) {
  return Boolean(pilot && world.soloAssist && !world.duelMode && !world.aiEnabled && pilot.id === world.localSnakeId);
}

export function pilotTimeScale(world) {
  const pilot = world.getLocalSnake();
  return isAssisted(world, pilot) && pilot.slowUntil > world.simTime ? .55 : 1;
}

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
export function assistPrompt(world, pilot, touch) {
  if (!isAssisted(world, pilot) || pilot.dead || world.state !== 'playing') return '';
  const start = touch ? '点此跟队 · 或长按普攻' : '点此跟队 · 或按住 J';
  if (world.awaitingPilot) return world.simTime > 0 ? '点此跟队 · 或移动继续' : start;
  const meter = '星爆 ' + (pilot.starCharge || 0) + ' / ' + STAR_HITS;
  if (pilot.autoFollow) {
    if (pilot.coverUntil > world.simTime && !pilot.moveThrottle) return '正在撤回 · 点此停下';
    return (pilot.moveThrottle ? '你来带路' : meter) + ' · 停止跟队';
  }
  if (pilot.coverUntil > world.simTime) {
    if (pilot.following && !pilot.moveThrottle) return '正在撤回 · 松手停下';
    return '生命告急 · 点此撤回';
  }
  if (pilot.following) return meter + (pilot.moveThrottle ? ' · 你来带路' : ' · 松手停下');
  if (pilot.aimingSkill) return '';
  if (!pilot.moveThrottle && !pilot.input?.attackHeld && !pilot.damageDealt) {
    return start;
  }
  if (world.simTime < 7 || pilot.spawnProtectTimer > 0) {
    if (pilot.moveThrottle > 0) return '移动中自动普攻 · 点此跟队';
    return start;
  }
  return meter + ' · 点此跟队';
}

export function pilotSummary(local, victory, assisted = false) {
  if (!local) return '';
  const scores = [];
  if (local.siegeDamage > 0) scores.push('建筑伤害 ' + Math.round(local.siegeDamage));
  if (local.assists) scores.push('助攻 ' + local.assists + ' 次');
  if (local.allyHealing > 0) scores.push('为队友恢复 ' + Math.round(local.allyHealing) + ' 点生命');
  if (local.bursts) scores.push('触发 ' + local.bursts + ' 次星爆');
  if (!scores.length && local.damageDealt > 0) scores.push('造成 ' + Math.round(local.damageDealt) + ' 点伤害');
  let advice = '';
  if (!victory || !scores.length) {
    if (!local.damageDealt) advice = assisted ? '按住普攻或 J，可以自动走向目标。' : '试试跟队友一起沿金箭头攻塔。';
    else if (local.deaths >= 3) advice = '生命变低时，往己方水晶方向撤。';
    else if (!local.siegeDamage) advice = '队友在前方时，抓住机会攻击守护塔。';
    else advice = '看到红箭头时，赶回己方水晶防守。';
  }
  return scores.slice(0, 3).join(' · ') + (scores.length && advice ? '。' : '') + advice;
}
