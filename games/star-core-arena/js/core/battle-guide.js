export const STAR_HITS = 4;

export function isAssisted(world, pilot) {
  return Boolean(pilot && world.soloAssist && !world.duelMode && !world.aiEnabled && pilot.id === world.localMechId);
}

export function pilotTimeScale(world) {
  const pilot = world.getLocalMech();
  return isAssisted(world, pilot) && pilot.slowUntil > world.simTime ? .55 : 1;
}

// Only public objectives and the local pilot's condition can influence this cue.
export function battleGoal(structures, local) {
  if (!local || local.dead || !structures?.length) return null;
  const intact = building => !building.destroyed && building.hp > 0;
  const base = structures.find(s => s.team === local.team && s.kind === 'base');
  if (base && intact(base) && base.underAttackCd > 0) {
    return { target: base, label: '回防灵玉' };
  }
  const tower = structures.find(s => s.team !== local.team && s.kind === 'turret' && intact(s));
  if (tower) return { target: tower, label: '攻破守护塔' };
  const crystal = structures.find(s => s.team !== local.team && s.kind === 'base' && intact(s));
  return crystal ? { target: crystal, label: '摧毁敌玉' } : null;
}

export function streakLabel(count) {
  if (count >= 8) return `${count} 连斩 · 所向披靡`;
  if (count >= 4) return `${count} 连斩 · 势不可挡`;
  return count === 3 ? '三连斩' : count === 2 ? '双杀' : '';
}

export function formatElapsed(seconds) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return [Math.floor(whole / 60), whole % 60].map(n => String(n).padStart(2, '0')).join(':');
}
export function assistPrompt(world, pilot, touch) {
  if (!isAssisted(world, pilot) || pilot.dead || world.state !== 'playing') return '';
  // Keep the action on the first line. Only explain the alternative until
  // the first input, then use the same space for the current state.
  if (world.awaitingPilot && world.simTime > 0) return '点此跟队\n或移动继续';
  const meter = '灵爆 ' + (pilot.starCharge || 0) + '/' + STAR_HITS;
  if (pilot.autoFollow) {
    if (pilot.coverUntil > world.simTime && !pilot.moveThrottle) return '点此停下\n正在撤回';
    return '停止跟队\n' + (pilot.moveThrottle ? '你来带路' : meter);
  }
  if (pilot.coverUntil > world.simTime) {
    if (pilot.following && !pilot.moveThrottle) return '松手停下\n正在撤回';
    return '点此撤回\n生命告急';
  }
  if (pilot.following) return (pilot.moveThrottle ? '你来带路' : '松手停下') + '\n' + meter;
  if (pilot.input?.attackHeld) return '普攻中\n' + meter;
  if (pilot.moveThrottle && world.simTime < 7 && !pilot.damageDealt) return '跟队\n自动普攻';
  if (!world.simTime) return touch ? '点此跟队\n或长按普攻' : '点此跟队\n或按住 J';
  return '跟队\n' + meter;
}

const retryTactics = {
  pulse: '等对手踏进浅水，跳到他身后，把他震向队友。',
  frost: '把雨留到敌人上岸，再用雨凝霜把人推回河里。',
  blaze: '退向队友时，在追兵必经的窄口布火雷。',
  decoy: '越墙留下狐影，等对手夹在中间再引爆。',
  shield: '先护住身边的队友，等对手靠近再冲阵。',
  frenzy: '先替队友挡住飞箭，再飞到追兵身后。',
  ghost: '从墙后切入。穿过敌人后，留一步冲刺撤回。',
  sniper: '让墙挡住对方的飞箭，隔墙瞄准后排。',
  barrage: '等对手近身再放箭，留着翻滚越墙脱险。',
  greed: '跟住前排，等追兵涉水再用战吼推开。',
};

// Report a result, not a button press. Other roles already have water
// displacement and healing, both measured after the effect takes place.
const feats = {
  ghost: '穿身命中', shield: '格挡', blaze: '火雷命中', sniper: '隔墙命中',
};

export function pilotFeat(unit) {
  const { ownSkill, featHits } = unit;
  if (featHits > 1 && ownSkill === 'decoy') return '幽影共鸣叠加 ' + featHits + ' 重';
  if (featHits > 1 && ownSkill === 'barrage') return '一轮 ' + featHits + ' 箭齐中';
  if (feats[ownSkill] && featHits) return feats[ownSkill] + ' ' + featHits + ' 次';
  return '';
}

export function pilotSummary(local, victory, assisted = false, foe = null) {
  if (!local) return '';
  const scores = [];
  const feat = pilotFeat(local);
  if (feat) scores.push(feat);
  if (local.waterPushes) scores.push('借水击退 ' + local.waterPushes + ' 次');
  if (local.allyHealing > 0) scores.push('为队友恢复 ' + Math.round(local.allyHealing) + ' 点生命');
  if (local.siegeDamage > 0) scores.push('建筑伤害 ' + Math.round(local.siegeDamage));
  if (!scores.length && local.bursts) scores.push('触发 ' + local.bursts + ' 次灵爆');
  if (!scores.length && local.damageDealt > 0) scores.push('造成 ' + Math.round(local.damageDealt) + ' 点伤害');
  let advice = '';
  if (!victory || !scores.length) {
    if (!local.damageDealt) advice = assisted ? '按住普攻或 J，可以自动走向目标。' : '试试跟队友一起沿金箭头攻塔。';
    else if (!victory && foe?.hp > 0 && foe.hp <= foe.maxHp * .15) {
      advice = '敌玉只剩 ' + Math.ceil(foe.hp / foe.maxHp * 100) + '%。下次跟小兵进门，直接打灵玉。';
    } else if (!local.siegeDamage && local.deaths < 3) advice = '等小兵吸引塔火，再跟上拆塔。';
    else if (retryTactics[local.ownSkill]) advice = retryTactics[local.ownSkill];
    else if (local.deaths >= 3) advice = '生命变低时，往己方灵玉方向撤。';
    else advice = '看到红箭头时，赶回己方灵玉防守。';
  }
  return scores.slice(0, 3).join(' · ') + (scores.length && advice ? '。' : '') + advice;
}
