import { HERO_ROSTER } from '../core/constants.js';
import { updateMatchWeather } from '../core/river-weather.js';
import { tap, LESSON_KEYS, observeExample } from './lesson-scenes.js';
import { wildFootprint } from './wild-hunt.js';
import { performBasicAttack } from './basic-attack.js';

// The first route uses the ordinary sparring opponent who fights back.
// A different job needs its own starting distance, teammate or incoming shot.
// All arrows, shields, ground types and hits are resolved by normal combat.
const main = (title, when) => ({ title, when });
const route = (title, when, gap, steps, options) => ({ title, when, gap, steps, ...options });
const land = beast => !(beast.dashTimer > 0);
const back = (key, hint, after) => ({ ...tap(key, hint, after), back: true });

export const ROUTES = {
  frenzy: {
    combo: main('引箭救人', '同伴受伤，射手还在远处'),
    counter: route('护送撤退', '追兵贴身，先给伤员加速', 128, [
      back('Q', '向后撤，带同伴加速'), tap('E', '离开近身范围再疗伤', .43, land),
    ], { ally: -96 }),
    special: route('伴舞迎敌', '队友要反打，跟进别离太远', 297, [
      tap('Q', '加速靠近伤员'), tap('F', '贴近开舞，等彩羽追敌', .45, land),
      tap('J', '飞羽出手后补一发', .45),
    ], { ally: 138 }),
  },
  sniper: {
    combo: main('落爪追猎', '目标在远处，先封住走位'),
    counter: route('岸上擒回', '岸上没水，先把对手减速', 338, [
      tap('Q', '用掠水翎挂上减速'), tap('F', '翎羽命中再放猎影', .44),
    ], { dry: true, stopAfter: 1.58 }),
    special: route('短打留招', '远处消耗，留着大招', 387, [
      tap('J', '普攻试探距离'), tap('Q', '接一翎减速', .25), tap('E', '在退路上落爪', .3),
    ]),
  },
  shield: {
    combo: main('披甲破阵', '迎着正面的火力顶进去'),
    counter: route('替友挡箭', '同伴濒危，飞箭已出手', 356, [
      tap('F', '来箭前护住伤员', .12), tap('E', '第一层破后再续盾', .75),
    ], { ally: 114, shot: 'ally' }),
    special: route('截住追兵', '射手逼近，撞开后再护友', 151, [
      tap('Q', '把射手撞离同伴'), tap('F', '冲刺结束再给同伴盾', .41, land),
    ], { ally: -47 }),
  },
  ghost: {
    combo: main('合刃穿身', '对手站在尾刃交点附近'),
    counter: route('闪出交点', '敌人贴身，先向后拉开', 106, [
      { ...back('Q', '向后短闪，拉出交点'), distance: 90 }, tap('E', '回身让五刃交会', .36, land),
    ]),
    special: route('越身回斩', '从背面咬住对手，留住五尾', 157, [
      tap('F', '先开掠影'), tap('Q', '穿过身体，夺取经验', .2), tap('J', '回身普攻', .34, land),
    ]),
  },
  frost: {
    combo: main('引川逐客', '有起手距离，先给脚下引水'),
    counter: route('截箭反击', '射手出箭，先挡后打', 215, [
      tap('E', '先震散飞箭', .09), tap('Q', '沿击退方向追水', .36),
    ], { shot: 'self' }),
    special: route('岸上行雨', '岸上被近身，不等水头', 140, [
      tap('F', '先把岸边淋湿'), tap('E', '看雨中击退多远', .35),
    ], { bank: true }),
  },
  blaze: {
    combo: main('双翎点火', '水面布火，需自己点燃'),
    counter: route('贴身脱险', '被近身，留双翎追击', 107, [
      tap('F', '先震退，靠护盾保命'), tap('J', '对手被推开再补射', .42),
    ]),
    special: route('干地封路', '对面上岸，等足火自燃', 164, [
      tap('E', '在脚下排开足火'), tap('J', '只补普攻，等火爆开', .5),
    ], { dry: true, stopAfter: 2.14 }),
  },
  pulse: {
    combo: main('空中合鼓', '隔着一段距离起跳'),
    counter: route('救人解围', '伤员被贴住，留跳跃追人', 122, [
      tap('F', '先震退敌人，救同伴'), tap('E', '向前追上退敌', .39), tap('Q', '空中再合鼓', .21, p => p.landing?.skill.id === 'pulse_e'),
    ], { ally: 24 }),
    special: route('反震截箭', '飞箭迎面，先清箭再反扑', 180, [
      tap('Q', '在来箭前击鼓', .1), tap('E', '留到对手退开再跳', .33),
    ], { shot: 'self' }),
  },
  decoy: {
    combo: main('围猎穿身', '放出双影再切入'),
    counter: route('绕后推回', '敌人要走，抢到他身后', 190, [
      tap('Q', '越过对手，影子留在原地'), tap('E', '从背后把他推回来', .25, land),
    ]),
    special: route('推开追兵', '对手贴脸，给自己留位移', 119, [
      tap('E', '用真身把敌人推开'), tap('F', '让双影追过去', .34), tap('J', '隔着狐影补一发', .34),
    ]),
  },
  barrage: {
    combo: main('空中三箭', '飞近再射，争取三箭齐中'),
    counter: route('反向脱身', '已经贴脸，射完就撤', 111, [
      tap('Q', '先让三箭打满'), back('E', '向后飞出近身范围', .24), tap('J', '落地后回头追射', .51, land),
    ]),
    special: route('夜袭远岸', '夜间在岸上远距离起飞', 391, [
      tap('E', '借夜色飞远些'), tap('Q', '快落地再射', .32), tap('J', '落地后补一发', .35, land),
    ], { night: true }),
  },
  greed: {
    combo: main('近身群疗', '身边有伤员，也有追兵'),
    counter: route('隔岸传唱', '同伴离得远，借人传歌', 249, [
      tap('E', '先让中间的队友传歌'), tap('Q', '再推开身边追兵', .4),
    ], { relay: true, ally: 457 }),
    special: route('撑住伤线', '等待下一片金叶，别离队', 157, [
      tap('F', '站在同伴身边唱歌'), tap('J', '趁金叶未落补一击', .48), tap('Q', '等第一片金叶再推人', 1.81),
    ], { ally: -51 }),
  },
  stone: {
    combo: main('衔石归山', '先填落点，借石护身'),
    counter: route('填海逼退', '河中断水，留归山撤退', 255, [
      tap('F', '沿对手的退路填海'), tap('Q', '等对手停稳再落石', .79),
    ]),
    special: route('撤到石滩', '贴脸被追，往身后铺石', 110, [
      tap('J', '贴身先补一击'), { ...back('Q', '往后方投石', .26), distance: 213 },
      back('E', '跳到后面的石滩取盾', .43),
    ]),
  },
  quill: {
    combo: main('飞毫折返', '对手在正面，收回旧刺'),
    counter: route('脱身反打', '近敌贴身，先把他震开', 123, [
      back('E', '向后退，起步震开追兵'), tap('Q', '隔开一段距离再投毫', .41, land),
    ]),
    special: route('换位牵刺', '敌人靠近，边退边收', 142, [
      tap('F', '先让五毫飞出去'), back('E', '回刺前向后移', .32),
      tap('J', '看背毫追着自己回来', .55, land),
    ]),
  },
  venom: {
    combo: main('造泽围猎', '先在对手脚下留水'),
    counter: route('拉进毒泽', '本就在河里，先拉到身边', 224, [
      tap('E', '趁对手涉水先拉'), tap('Q', '在新落点布毒泽', .36), tap('J', '毒泽里补一口', .39),
    ]),
    special: route('隔岸封路', '远处截路，留吞川防身', 357, [
      tap('Q', '向远处铺泽'), tap('F', '顺着毒泽咬下去', .36),
    ]),
  },
  drought: {
    combo: main('蒸泽追击', '对手站在水中，先蒸干'),
    counter: route('交点消耗', '对手在岸上，省下蒸泽', 229, [
      tap('Q', '让两身同时打中'), tap('J', '趁减速补一发', .4),
    ], { dry: true }),
    special: route('远处封路', '先断水路，用热浪逼退', 336, [
      tap('F', '先截断前方水面'), tap('Q', '等第一道热浪再扫', .73),
    ]),
  },
  warden: {
    combo: main('钩回镇关', '拉进爪下，打完再推走'),
    counter: route('护住后排', '敌人近身，留爪拦截', 135, [
      tap('E', '先让同伴站在守阵里'), tap('F', '把近敌推出去', .35),
    ], { ally: -56 }),
    special: route('开阵留人', '目标在阵外，拉到同伴面前', 266, [
      tap('E', '先给同伴加盾'), tap('Q', '将敌人拉入守阵', .32), tap('J', '贴身再扑', .4),
    ], { ally: -73 }),
  },
  flood: {
    combo: main('引泉顶角', '拉到泉眼，借水冲锋'),
    counter: route('冲开再拉', '被人近身，顶开再拉回', 121, [
      tap('Q', '借水顶开对手'), tap('E', '赶在脱离前引泉', .39, land),
    ]),
    special: route('远处开河', '对方在岸上，先冲出水路', 209, [
      tap('F', '先让洪水推人'), tap('E', '趁水还在拉住对手', .36),
      tap('Q', '沿着水面顶过去', .44),
    ], { bank: true }),
  },
  coil: {
    combo: main('盘尾困敌', '有时间先停半秒蓄势'),
    counter: route('疾奔钩回', '敌人太远，来不及停步', 394, [
      tap('E', '先衔尾冲刺'), tap('Q', '冲刺刚结束就甩尾', .32, land), tap('J', '拉到面前再补一击', .36),
    ]),
    special: route('外圈绞杀', '敌人就在尾阵边缘', 214, [
      tap('F', '先在外圈绞住'), tap('Q', '等尾阵收紧才钩', 1.24), tap('J', '贴近补一尾', .33),
    ]),
  },
  hunt: {
    combo: main('贴身追扑', '满血对手，先打到半血'),
    counter: route('迎箭反扑', '弓手先射，留逐豹追人', 264, [
      tap('E', '箭到身前再截', .2), tap('Q', '借御兵的加速扑近', .26), tap('J', '落地后咬一口', .32, land),
    ], { shot: 'self' }),
    special: route('追击残敌', '残血对手跑出虎搏范围', 360, [
      tap('F', '直接扑向残敌'), tap('Q', '落地后立刻衔接', .41, land),
    ], { hurt: true }),
  },
  dance: {
    combo: main('踏歌连跳', '要连续照顾前排的伤员'),
    counter: route('推离追兵', '伤员在身后，追兵在面前', 143, [
      tap('E', '起手推开近敌'), back('Q', '向后跳，落地救人', .39),
    ], { ally: -154 }),
    special: route('守在原地', '同伴挤在身边，不要跳远', 142, [
      tap('F', '原地起舞照顾队友'), tap('J', '第一拍前补一击', .38), tap('E', '第一拍后推人加盾', .92),
    ], { ally: -22 }),
  },
  longevity: {
    combo: main('护命群疗', '先给重伤同伴保命再靠近'),
    counter: route('奔救远友', '同伴被逼到远处，急需回血', 372, [
      tap('Q', '先赶到伤员身旁'), tap('F', '进到治疗范围再开大', .52, land),
    ], { ally: 294 }),
    special: route('续上延年', '同伴在身边，敌人还没出手', 237, [
      tap('E', '先给伤员延年'), tap('F', '护命还在，开大延长', .41),
    ], { ally: 56 }),
  },
};

export function lessonSubject(skill, value) {
  return (value?.length === 1 && LESSON_KEYS.includes(value)) || value === 'trait' ||
    ((value === 'counter' || value === 'special') && ROUTES[skill]?.[value]) ? value : undefined;
}

export function stageRoute(world, atFord, hero, subject) {
  const plan = ROUTES[hero.skill][subject];
  const { title, steps, gap, ally, when } = plan;
  const indexOf = skill => HERO_ROSTER.find(h => h.skill === skill).idx;
  const start = plan.relay ? -226 : plan.bank ? 205 : -gap / 2;
  const pilot = atFord(hero.idx, false, start, 0, 0);
  const rival = atFord(indexOf(hero.skill === 'sniper' ? 'barrage' : 'sniper'), true, start + gap, 0, 0);
  let patient;
  if (ally != null) {
    patient = atFord(indexOf(hero.skill === 'shield' ? 'pulse' : 'shield'), false, start + ally, 97, 0);
    patient.hp = Math.ceil(patient.maxHp * .3);
  }
  if (plan.relay) atFord(indexOf('pulse'), false, 0, 126, 0);
  if (plan.dry) world.zones.push(wildFootprint('earth_boar', 'lesson', rival));
  if (plan.night) world.weather = updateMatchWeather({}, 92);
  if (plan.hurt) rival.hp = Math.floor(rival.maxHp / 2);
  if (hero.skill === 'flood' || hero.skill === 'hunt') pilot.hp -= 35;
  if (plan.shot) {
    const target = plan.shot === 'ally' ? patient : pilot;
    performBasicAttack(world, rival, Math.atan2(target.y - rival.y, target.x - rival.x));
  }
  const lesson = { subject, title, steps, patient, when, stopAfter: plan.stopAfter };
  observeExample(world, lesson, pilot, rival);
  return { rival, lesson };
}
