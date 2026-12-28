import { pilotFeat } from '../core/battle-guide.js';
import { getSkillAimSpec } from '../core/skill-targeting.js';
import { glideSource } from '../core/valley.js';
import { stoppedByRival } from '../engine/practice.js';

const blockedHint = '被挡住了 · 斜走绕开';

export function resetCast(ground) {
  ground.pushes = ground.healing = 0;
  ground.echoHits = 0;
  ground.feat = '';
  ground.returnHits = null;
  ground.glideUntil = 0;
  ground.blockedAt = null;
  ground.leap = ground.pounce = null;
  ground.resultAt = 0;
  ground.waitForTide = ground.fan = null;
}

function clearBlockHint(ground) {
  if (ground.blockedAt == null) return;
  if (ground.help.textContent === blockedHint) ground.help.textContent = ground.feat || ground.hint;
  ground.blockedAt = null;
}

export function describeCast(ground, pilot, slot, before, aimDistance) {
  if (pilot.ownSkill === 'stone' && slot === 1) ground.returnHits = before;
  // Keep the instruction while arrows converge or the body is still
  // travelling. A secondary splash must not replace a combo mid-cast.
  if (slot >= 0) {
    ground.resultAt = ground.world.simTime + .48;
    ground.waitForTide = pilot.ownSkill === 'frost' && slot === 1 ? pilot.waterPushes : null;
  }
  clearBlockHint(ground);
  const fields = ground.world.zones.reduce((max, z) => Math.max(max, z.delay + z.life), 0);
  ground.resume(Math.max(3.2, fields, (pilot[pilot.ownSkill + 'Timer'] || 0) + 2));
  if (pilot.landing?.skill.id === 'pulse_e') {
    if (ground.leap !== pilot.landing) ground.beforeLeap = before;
    ground.leap = pilot.landing;
    ground.help.textContent = ground.leap.charged ? '重鼓已蓄 · 落地震退' : '现在接夔鼓震地';
  } else if (pilot.ownSkill === 'frost' && slot === 0) {
    ground.help.textContent = '水到脚下再用回澜';
  } else if (pilot.ownSkill === 'frenzy' && slot === 1) {
    const arrows = (pilot.featHits || 0) - before;
    ground.help.textContent = arrows ? '截住 ' + arrows + ' 支飞箭' : '等箭进圈再展羽';
    ground.feat = pilotFeat(pilot);
  } else if (pilot.ownSkill === 'decoy' && slot === 0) {
    ground.help.textContent = '按住共鸣看推拉方向';
  } else if (pilot.ownSkill === 'barrage' && slot === 0) {
    // Only the newly fired fan counts, even if a previous fan had more hits.
    const arrows = ground.world.barrageArrows;
    ground.fan = arrows[arrows.length - 1]?.volley;
    ground.fanAt = ground.world.simTime;
  } else if (pilot.ownSkill === 'barrage' && slot === 1) {
    if (ground.camp?.kind === 'flood_ape' || ground.world.practice.observation) ground.glideUntil = ground.world.simTime + .9;
    const hits = ground.fan && ground.world.simTime - ground.fanAt < .8 ? Math.max(0, ...ground.fan.values()) : 0;
    const short = Number.isFinite(aimDistance) && aimDistance < getSkillAimSpec(pilot, 1, ground.world).range;
    ground.glideHint = pilot.shortGlide ? '岸上短跃 · 入水再试' :
      glideSource(ground.world, pilot) === 'night' ? (short ? '夜飞短跃' : '夜飞远跃') : (short ? '借水短跃' : '借水长跃');
    ground.help.textContent = !pilot.shortGlide && hits > 1 ? hits + ' 箭齐中 · ' + ground.glideHint : ground.glideHint;
    ground.fan = null;
  } else if (pilot.ownSkill === 'stone' && slot === 0) {
    ground.help.textContent = '等石滩出现再点归山';
  } else if (pilot.ownSkill === 'quill' && slot === 2) {
    ground.help.textContent = '侧移 · 让回刺穿过对手';
  } else if (pilot.ownSkill === 'hunt' && pilot.landing && (slot === 2 || slot === 0)) {
    ground.pounce = pilot.landing;
    ground.help.textContent = slot === 2 ? '逐豹追击中' : '虎搏扑击中';
  } else if (pilot.ownSkill === 'dance' && slot === 2) {
    ground.help.textContent = '金羽合拢再接踏歌';
  } else if (slot === 2 && pilot.ownSkill === 'ghost') ground.help.textContent = '穿身后拉开一身位再折返';
}

export function reviewCast(ground, pilot) {
  if (stoppedByRival(ground.world, pilot)) {
    ground.blockedAt ??= ground.world.simTime;
    if (ground.world.simTime - ground.blockedAt > .22 && ground.help.textContent !== blockedHint) {
      ground.help.textContent = blockedHint;
    }
  } else clearBlockHint(ground);
  if (ground.pounce && !pilot.landing) {
    const leap = ground.pounce.skill.id === 'hunt';
    ground.help.textContent = ground.pounce.hits > 0
      ? (leap ? '逐豹命中 · 试试虎搏' : '虎搏命中')
      : (leap ? '逐豹落空 · 换个落点' : '虎搏落空 · 靠近再扑');
    ground.pounce = null;
    ground.feat = pilotFeat(pilot);
    return;
  }
  if (ground.leap && !pilot.landing) {
    const hits = (pilot.featHits || 0) - ground.beforeLeap;
    ground.help.textContent = hits > 0 ? '一鼓击中 ' + hits + ' 名对手' :
      ground.leap.charged ? '未伤到对手 · 换个落点' : '试试在空中接鼓震';
    ground.feat = pilotFeat(pilot);
    ground.leap = null;
    return;
  }
  if (ground.world.practice?.echoHits > ground.echoHits) {
    ground.echoHits = ground.world.practice.echoHits;
    ground.help.textContent = '余雷命中 · 试把对手拖上岸';
    return;
  }
  const ready = ground.world.simTime >= ground.resultAt;
  if (!ready && pilot.ownSkill === 'ghost') return;
  const result = pilotFeat(pilot);
  if (result !== ground.feat) {
    ground.feat = result;
    const reflected = pilot.ownSkill === 'shield' &&
      ground.world.barrageArrows.some(a => a.owner === pilot.id && a.style === 'scute');
    ground.help.textContent = reflected ? '格挡成功 · 飞箭弹回' : result || ground.hint;
  } else if (!ready) {
    return;
  } else if (ground.waitForTide != null && pilot.waterPushes === ground.waitForTide) {
    ground.waitForTide = null;
    ground.help.textContent = '试试引水再推';
  } else if (!ground.feat && pilot.waterPushes > ground.pushes) {
    ground.waitForTide = null;
    ground.pushes = pilot.waterPushes;
    ground.help.textContent = '借水击退 ' + ground.pushes + ' 次';
  } else if (!ground.feat && pilot.allyHealing > ground.healing && pilot.ownSkill === 'greed') {
    ground.healing = pilot.allyHealing;
    ground.help.textContent = '为同伴恢复 ' + Math.round(ground.healing) + ' 点';
  }
}
