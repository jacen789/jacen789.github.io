import { ARENA_NEUTRAL_CAMPS, FANG_DROP_SECONDS, FANG_LAND_SECONDS, FANG_REACH, FANG_TAKE_RADIUS, LANES, laneName } from './constants.js';
import { closestLane } from './lanes.js';
import { isMechIntangible } from './skill-targeting.js';

export const STAR_HITS = 4;

const rewards = { blue_buff: '回气', red_buff: '疾行', tyrant: '强攻', overlord: '夺牙' };
export const CAMP_LABELS = Object.freeze(Object.fromEntries(
  ARENA_NEUTRAL_CAMPS.map(c => [c.kind, c.name + ' · ' + rewards[c.kind]])
));

export function isAssisted(world, pilot) {
  return Boolean(pilot && world.soloAssist && !world.duelMode && !world.aiEnabled && pilot.id === world.localMechId);
}

export function pilotTimeScale(world) {
  const pilot = world.getLocalMech();
  return isAssisted(world, pilot) && pilot.slowUntil > world.simTime ? .55 : 1;
}

// Bots yield an active hunt. After a boss fight a nearby player gets
// first refusal only if no opponent is close enough to contest the fang.
export function leaveCampToAlly(camp, unit, heroes = []) {
  if (unit.kind !== 'bot') return false;
  if (camp.alive) return !camp.isBoss && camp.hunterTeam === unit.team && camp.combatDelay > 0;
  if (camp.kind !== 'overlord' || !(camp.dropTime > FANG_DROP_SECONDS - 3)) return false;
  let companion = false;
  for (const m of heroes) {
    if (m.dead || Math.hypot(m.x - camp.x, m.y - camp.y) > 310) continue;
    if (m.team !== unit.team) return false;
    if (m.kind !== 'bot' && !m.aiAuto) companion = true;
  }
  return companion;
}

export function inFangRing(camp, hero) {
  return camp.kind === 'overlord' && (camp.alive || camp.dropTime > 0) &&
    (camp.x - hero.x) ** 2 + (camp.y - hero.y) ** 2 <= FANG_TAKE_RADIUS ** 2;
}

// Read after movement, and again on the projected scene for the ring.
// Pushing the last opponent out can immediately win a contested fang.
export function fangControl(camp, heroes) {
  if (camp.kind !== 'overlord' || camp.alive || !(camp.dropTime > 0)) {
    return { flight: 0, contested: false, carrier: null };
  }
  const flight = Math.max(0, 1 - (FANG_DROP_SECONDS - camp.dropTime) / FANG_LAND_SECONDS);
  let carrier = null, nearest = FANG_TAKE_RADIUS ** 2;
  for (const hero of heroes) {
    if (isMechIntangible(hero) || hero.hp <= 0 || !inFangRing(camp, hero)) continue;
    if (carrier && carrier.team !== hero.team) return { flight, contested: true, carrier: null };
    const distance = (camp.x - hero.x) ** 2 + (camp.y - hero.y) ** 2;
    if (distance > nearest || leaveCampToAlly(camp, hero, heroes)) continue;
    carrier = hero;
    nearest = distance;
  }
  return { flight, contested: false, carrier: flight > 0 ? null : carrier };
}

export function ledByFang(soldier, heroes = []) {
  return heroes.some(h => !h.dead && h.team === soldier.team && h.overlordBuffTimer > 0 &&
    (h.x - soldier.x) ** 2 + (h.y - soldier.y) ** 2 <= FANG_REACH ** 2);
}

export function frontTower(structures, team, lane = 'mid') {
  return structures?.find(s => s.kind === 'turret' && s.team === team &&
    (s.lane || 'mid') === lane && !s.destroyed && s.hp > 0) || null;
}

export function breachedLane(structures, team) {
  return LANES.find(lane => !frontTower(structures, team, lane));
}

export function protectsJade(structures, team) {
  return !breachedLane(structures, team);
}

// Hero aggro and armour are independent. Hitting a defender draws fire
// even while a surviving soldier is keeping the tower vulnerable.
export function hasSiegeWave(building, soldiers) {
  return soldiers?.some(u => u.alive && u.team !== building.team &&
    (u.x - building.x) ** 2 + (u.y - building.y) ** 2 <= building.attackRange ** 2) ?? false;
}

// Only public objectives and the local pilot's condition can influence this cue.
export function battleGoal(structures, local) {
  if (!local || local.dead || !structures?.length) return null;
  const intact = building => !building.destroyed && building.hp > 0;
  const base = structures.find(s => s.team === local.team && s.kind === 'base');
  if (base && intact(base) && base.underAttackCd > 0) {
    return { target: base, label: '回防灵玉' };
  }
  const lane = closestLane(local);
  const open = breachedLane(structures, 1 - local.team);
  const tower = frontTower(structures, 1 - local.team, lane);
  if (tower && (!open || (open !== lane && Math.hypot(local.x - tower.x, local.y - tower.y) < 560))) {
    const label = lane === 'mid' ? '攻破' : laneName(lane, local.team);
    return { target: tower, label: label + tower.name };
  }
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
  if (pilot.input?.attackHeld && pilot.huntTarget?.dropTime > 0) {
    return inFangRing(pilot.huntTarget, pilot) ? '守圈中\n松手停攻' : '进圈夺牙\n松手停攻';
  }
  if (pilot.input?.attackHeld && pilot.huntTarget?.alive) return '打野中\n松手停攻';
  if (pilot.input?.attackHeld) return '普攻中\n' + meter;
  if (pilot.moveThrottle && world.simTime < 7 && !pilot.damageDealt) return '跟队\n自动普攻';
  if (!world.simTime) return touch ? '点此跟队\n或长按普攻' : '点此跟队\n或按住 J';
  return '跟队\n' + meter;
}

const retryTactics = {
  pulse: '等对手踏进浅水，跳到他身后，把他震向队友。',
  frost: '朝岸上的对手引水，等水头碰到他再用回澜。',
  blaze: '退向队友时，在追兵必经的窄口布火雷。',
  decoy: '向前留影，等真身和狐影各自够到一名对手，再一推一拉。',
  shield: '先护住身边的队友，等对手靠近再冲阵。',
  frenzy: '先替队友挡住飞箭，再飞到追兵身后。',
  ghost: '穿身后回头瞄准。让追兵撞上五尾合刃的交点。',
  sniper: '让墙挡住对方的飞箭，隔墙瞄准后排。',
  barrage: '等对手近身再散射，从雨里展翼能飞得更远。',
  greed: '把一名队友留在歌声范围内，借他救助更远的伤员。',
};

// Report a result, not a button press. Other roles already have water
// displacement and healing, both measured after the effect takes place.
const feats = {
  ghost: '穿身命中', shield: '格挡', blaze: '火雷命中', sniper: '隔墙命中',
  frenzy: '截住飞箭', greed: '接力救援',
};

export function pilotFeat(unit) {
  const { ownSkill, featHits } = unit;
  if (ownSkill === 'ghost' && unit.clawHits > 1) return '五尾合刃 · ' + unit.clawHits + ' 刃齐中';
  if (ownSkill === 'sniper' && unit.talonHits && !featHits) return '啼猎命中 ' + unit.talonHits + ' 次';
  if (ownSkill === 'pulse' && featHits > 0) return '重鼓命中 ' + featHits + ' 人次';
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
