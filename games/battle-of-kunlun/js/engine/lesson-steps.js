import { HERO_ROSTER, getHeroKit } from '../core/constants.js';

// These instructions are also read by the roster and manual, before a
// battle exists. Keep them independent of staging, simulation and rendering.
export const LESSON_KEYS = 'JQEF';

export function tap(key, hint, after = 0, ready = null) {
  return { key, slot: LESSON_KEYS.indexOf(key) - 1, hint, after, ready };
}

// The label is also the question the second take answers. Conditions
// belong to a drill, never to the hero's combat configuration.
export const FEATURES = {
  frenzy: ['截箭多回血', '有来箭', '无来箭'],
  sniper: ['猎影拖回水中敌人', '涉水', '土坡'],
  shield: ['披甲反箭', '箭到前', '箭到后'],
  ghost: ['五尾交点', '交点', '远端'],
  frost: ['借水推远', '涉水', '土坡'],
  blaze: ['水上足火只冒汽', '干地', '水面'],
  pulse: ['余雷传到后排', '雨天', '晴天'],
  decoy: ['真身推，狐影拉', '远处', '近处'],
  barrage: ['夜里从岸上飞远', '夜晚', '白天'],
  greed: ['同伴传歌', '有人接力', '断开'],
  stone: ['归山借石护身', '先铺石', '直接飞'],
  quill: ['回收旧刺', '先投刺', '直接收'],
  venom: ['水中拉得更痛', '涉水', '土坡'],
  drought: ['蒸泽多一段伤害', '涉水', '土坡'],
  warden: ['阵内不受推拉', '阵内', '阵外'],
  flood: ['水中顶角回血', '涉水', '土坡'],
  coil: ['停步甩出长尾', '等半秒', '立刻甩'],
  hunt: ['追扑刷新虎搏', '残血', '满血'],
  dance: ['每拍再跳一次', '起舞', '不跳舞'],
  longevity: ['延年挡致命一击', '箭到前', '箭到后'],
};

// Each line points to one visible cue. The pad's name and key are
// always taken from the unit actually performing the demonstration.
export function buttonName(heroIdx, slot) {
  return slot < 0 ? HERO_ROSTER[heroIdx].attack.name : getHeroKit(heroIdx)[slot].name;
}

const hasLanded = pilot => !(pilot.dashTimer > 0);
const inFlight = pilot => pilot.landing?.skill.id === 'pulse_e';
const arrowInReach = (pilot, world) => world.practice.exchange.rival.role === 'warrior' ||
  world.barrageArrows.some(a => a.ownerTeam !== pilot.team && Math.hypot(a.x - pilot.x, a.y - pilot.y) < 260);
const recipes = {
  frenzy: [
    tap('J', '引对手还击'), tap('E', '来箭时展羽', .24, arrowInReach), tap('Q', '护送伤员', .32),
  ],
  sniper: [
    tap('E', '爪印封路'), tap('Q', '飞翎减速', .23), tap('J', '补一发钩羽', .4), tap('F', '扑向慢敌', .22),
  ],
  shield: [
    tap('E', '先开甲盾'), tap('Q', '顶向对手', .25), tap('J', '趁近身横扫', .31, hasLanded), tap('F', '反震护身', .25),
  ],
  ghost: [
    tap('E', '五尾在身前交会'), tap('F', '开大准备穿身', .45), tap('Q', '穿过对手', .2), tap('J', '回头追击', .25, hasLanded),
  ],
  frost: [
    tap('Q', '向前引水'), tap('J', '水到时补一击', .35), tap('E', '借水推远', .32),
  ],
  blaze: [
    tap('E', '横排布火'), tap('Q', '双翎点燃足火', .18), tap('J', '爆开后追击', .4),
  ],
  pulse: [
    tap('E', '跃向对手'), tap('Q', '落地前击鼓', .21, inFlight),
  ],
  decoy: [
    tap('F', '放出两只狐影'), tap('E', '趁狐影还在拉回', .2), tap('Q', '穿身留影', .3), tap('J', '回头补一击', .24, hasLanded),
  ],
  barrage: [
    // Both side arrows can miss a few frames after the landing push.
    tap('E', '从岸边跃近'), tap('Q', '飞近，在空中射', .26), tap('J', '落地接普攻', .26, hasLanded),
    tap('F', '飞鳞追射', .28), tap('J', '追射时接普攻', .28), tap('J', '第三发减速留人', .28),
  ],
  greed: [
    tap('Q', '唱退追兵'), tap('E', '接唱疗伤', .34), tap('F', '留在伤员身边', .31),
  ],
  stone: [
    tap('Q', '向对手投石'), tap('E', '石滩成形再跳', .38), tap('J', '落地补一击', .36, hasLanded),
  ],
  quill: [
    tap('Q', '让背毫穿过去'), tap('F', '收回地上的刺', .24), tap('J', '等回刺时补射', .4),
  ],
  venom: [
    tap('Q', '先铺毒泽'), tap('E', '入水再拉近', .3), tap('F', '九首沿水咬', .34),
  ],
  drought: [
    tap('E', '蒸干水面'), tap('Q', '双身扫干地', .33), tap('F', '封住退路', .29),
  ],
  warden: [
    tap('Q', '虎爪钩回'), tap('J', '贴身补一爪', .32), tap('F', '立门推开', .22),
  ],
  flood: [
    tap('E', '引水聚敌'), tap('J', '靠近后补一击', .5), tap('Q', '踏水顶角', .18), tap('F', '顺流冲走', .3, hasLanded),
  ],
  coil: [
    tap('Q', '停半秒再钩', .5, pilot => pilot.tailReadyTimer > 0), tap('J', '近身补一击', .34),
    tap('F', '甩尾困住', .19), tap('J', '收尾前再打', .56),
  ],
  hunt: [
    tap('Q', '先扑近身'), tap('J', '落地再咬', .28, hasLanded), tap('J', '再咬一次', .46),
    tap('F', '贴身追扑', .14), tap('J', '落地接虎齿', .38, hasLanded),
  ],
  dance: [
    tap('Q', '跳到伤员身边'), tap('F', '落脚起舞', .34, hasLanded), tap('Q', '金羽合拢再跳', 1), tap('E', '振羽护住队友', .32, hasLanded),
  ],
  longevity: [
    tap('E', '先给伤员延年'), tap('Q', '奔向伤员', .34), tap('F', '靠近后群疗', .45, hasLanded),
  ],
};

const riverDrum = [
  tap('E', '跳到陆吾身前'), tap('Q', '落地前合鼓破盾', .21, inFlight),
  tap('F', '看雷能否传到后排', .55, hasLanded),
];

export function comboSteps(skill, round) {
  return round?.lesson?.steps ?? (round?.rear ? riverDrum : recipes[skill]);
}

export function comboKeys(skill, round) {
  return comboSteps(skill, round).map(step => step.key).join(' → ');
}
