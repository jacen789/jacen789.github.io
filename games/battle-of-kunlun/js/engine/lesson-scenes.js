import { HERO_ROSTER } from '../core/constants.js';
import { updateMatchWeather } from '../core/river-weather.js';
import { wildFootprint } from './wild-hunt.js';
import { performBasicAttack } from './basic-attack.js';
import { activateHeroSkill } from './skills.js';
import { LESSON_KEYS, FEATURES, buttonName, tap } from './lesson-steps.js';
import { ROUTES } from './combo-routes.js';
export { LESSON_KEYS, buttonName } from './lesson-steps.js';

const cues = {
  frenzy: ['看彩羽飞向谁', '带伤员一起加速', '迎箭展翼，看伤员回血', '留意护盾和自动飞羽'],
  sniper: ['看钩羽的射程', '看长翎穿过目标', '爪印先到，随后落爪', '看猎影扑中后拉多远'],
  shield: ['贴近再用甲击', '撞到敌人就停', '来箭前开盾，箭会反弹', '看同伴也得到护盾'],
  ghost: ['看五尾扫过前方', '闪过目标，短暂虚化', '让五道尾刃交在敌人身上', '开招后向前走，穿身夺经验'],
  frost: ['看雨珠打中对手', '看水道留在哪里', '看敌人退到哪里', '脚下生雨，能借水推人'],
  blaze: ['看火羽命中', '看两团火在何处爆开', '看横排足火是否炸开', '看连续落下的火雷'],
  pulse: ['看独足近身踏雷', '震开近敌，水能传雷', '看起跳和落地的冲击', '数一数连续的震地'],
  decoy: ['看狐火飞向对手', '原地留影，真身离开', '看敌人往哪边走', '看两只狐影追敌'],
  barrage: ['看单发飞鳞', '靠近后看三箭命中几支', '看起跳点到落点的距离', '看飞鳞分几轮射出'],
  greed: ['看歌声命中', '推开敌人，救旁边的同伴', '看远处伤员的血条', '等金叶飞向队友'],
  stone: ['看石子击中对手', '看水面变成石滩', '看落地时有没有护盾', '看三片石滩连成路'],
  quill: ['看一根刺的落点', '留意敌人身后的毫尖', '看起步推人，再侧移', '看飞刺从身后折返'],
  venom: ['贴近看毒牙咬合', '看毒泽和重伤标记', '看拉回多远、掉多少血', '看三排蛇首依次咬下'],
  drought: ['看赤焰命中', '两身交叉处打得更痛', '看水面干涸时的伤害', '等地裂和两轮热浪'],
  warden: ['贴近看虎扑', '把前方对手钩回来', '看谁站在守阵里', '看九尾把对手推离阵心'],
  flood: ['贴近看横角扫过', '看自己撞人后是否回血', '看敌人向泉眼靠拢', '看洪水冲过的路径'],
  coil: ['看尾尖够不够远', '看长尾能否钩住对手', '冲刺后能直接甩长尾', '先围住，稍后才拉回'],
  hunt: ['贴近看虎齿咬下', '看扑中伤敌后回血', '来箭时张开牙刃', '看落地后虎搏是否亮起'],
  dance: ['看振翅打中对手', '跳近伤员，落地治疗', '推开敌人，给同伴加盾', '每落一拍，踏歌会亮起'],
  longevity: ['看角光命中', '奔向伤员，落地治疗', '看伤员能否撑过这一箭', '越危险的队友回复越多'],
};

// Body gaps put a normal tap in range. In particular a melee basic
// needs a closer start than a typical combo that opens with a dash.
const singleGaps = {
  frenzy: [264, 172, 328, 153], sniper: [304, 326, 275, 218],
  shield: [102, 164, 328, 328], ghost: [110, 158, 188, 164],
  frost: [246, 258, 152, 175], blaze: [248, 252, 164, 136],
  pulse: [108, 150, 212, 184], decoy: [145, 110, 135, 220],
  barrage: [275, 98, 267, 186], greed: [250, 145, 235, 198],
  stone: [265, 223, 147, 230], quill: [250, 246, 110, 240],
  venom: [227, 211, 239, 235], drought: [246, 275, 201, 231],
  warden: [110, 220, 178, 168], flood: [105, 156, 228, 225],
  coil: [165, 177, 127, 205], hunt: [83, 134, 302, 120],
  dance: [223, 144, 139, 136], longevity: [228, 173, 323, 170],
};

function example(skill, key, other) {
  if (key !== 'trait') return [key, singleGaps[skill][LESSON_KEYS.indexOf(key)]];
  switch (skill) {
    case 'frenzy': return ['E', 328];
    case 'sniper': return ['F', 222];
    case 'shield': return ['E', 328];
    case 'ghost': return ['E', other ? 364 : 188];
    case 'frost': return ['E', 150];
    case 'blaze': return ['E', 164];
    case 'decoy': return ['FE', other ? 142 : 275];
    case 'barrage': return ['E', 458];
    case 'greed': return ['E', 241];
    case 'stone': return [other ? 'E' : 'QE', 216];
    case 'quill': return [other ? 'F' : 'QF', 216];
    case 'venom': return ['E', 222];
    case 'drought': return ['E', 204];
    case 'warden': return ['E', 204];
    case 'flood': return ['Q', 151];
    case 'coil': return ['Q', 327];
    case 'hunt': return ['QF', 155];
    case 'dance': return [other ? 'Q' : 'QFQ', 140];
    case 'longevity': return ['E', 323];
  }
}

// A demonstration is a normal exchange with controlled starting
// positions. The comparison changes one condition, then runs it again.
export function stageExample(world, atFord, hero, subject, other) {
  const { skill, idx } = hero;
  const trait = subject === 'trait';
  const [keys, gap] = example(skill, subject, other);
  const support = hero.role === 'support';
  const step = (key, i) => tap(key, cues[skill][LESSON_KEYS.indexOf(key)], i ? .4 : 0);
  const steps = [...keys].map(step);
  const opening = steps[0];
  const [feature, first, second] = FEATURES[skill];
  const title = trait ? feature : buttonName(idx, opening.slot);
  const condition = trait ? (other ? second : first) : '';
  const action = other ? first : second;
  const comparison = trait ? { title: '同一场景，换成' + action, action, next: other ? 0 : 1 } : null;
  const archer = HERO_ROSTER.find(h => h.skill === (skill === 'sniper' ? 'barrage' : 'sniper')).idx;
  const helper = HERO_ROSTER.find(h => h.skill === (skill === 'shield' ? 'pulse' : 'shield')).idx;
  const origin = trait && skill === 'greed' ? -226 : skill === 'frost' && keys === 'F' ? 205 : -gap / 2;
  const pilot = atFord(idx, false, origin, 0, 0);
  const rival = atFord(skill === 'warden' && trait ? HERO_ROSTER.find(h => h.skill === 'frost').idx : archer,
    true, origin + gap, 0, 0);
  const needsAlly = support || (skill === 'shield' && subject === 'F') || (skill === 'warden' && keys === 'E');
  let patient;
  if (needsAlly) {
    const dx = trait && skill === 'greed' ? 457 : trait && skill === 'warden' ? (other ? 238 : 149) : 83;
    patient = atFord(helper, false, origin + dx, skill === 'warden' ? 86 : 92, 0);
    patient.hp = Math.ceil(patient.maxHp * .3);
  }
  const lesson = { subject, steps, title, condition, patient };
  if (trait && skill === 'greed') {
    const relay = HERO_ROSTER.find(h => h.skill === 'pulse').idx;
    atFord(relay, false, other ? -346 : 0, 120, 0);
  }
  if (trait && skill === 'warden') {
    lesson.repulse = true;
  }
  if (trait && skill === 'barrage') world.weather = updateMatchWeather({}, other ? 4 : 92);
  if ((trait && other && ['sniper', 'frost', 'venom', 'drought', 'flood'].includes(skill)) ||
      (skill === 'blaze' && keys === 'E' && !other)) {
    world.zones.push(wildFootprint('earth_boar', 'lesson', rival));
  }
  // End a pull comparison before a second swoop can use the first one's slow.
  if (trait && skill === 'sniper') lesson.stopAfter = 1.55;
  if (skill === 'blaze' && keys === 'E') lesson.stopAfter = 2.55;
  if (skill === 'ghost' && keys === 'F') lesson.walkThrough = true;
  if (skill === 'hunt' && (trait || subject === 'Q')) {
    rival.hp = Math.round(rival.maxHp * (other ? 1 : .44));
    pilot.hp -= 35;
  }
  if (skill === 'flood' && keys === 'Q') pilot.hp -= 35;
  if (skill === 'coil' && trait && !other) {
    opening.after = .5;
    opening.ready = p => p.tailReadyTimer > 0;
    opening.hint = '停半秒，等尾巴盘好';
  }
  if (skill === 'dance' && keys === 'QFQ') {
    steps[2].after = 1;
    steps[2].hint = '第一拍落下再跳';
  }
  if (skill === 'decoy' && trait) steps[1].hint = '狐影到身边再引爆';
  if (skill === 'stone' && trait && !other) steps[1].hint = '跳回刚铺好的石滩';
  if (skill === 'longevity' && keys === 'E') patient.hp = 4;
  if (keys === 'E' && ['frenzy', 'shield', 'hunt', 'longevity'].includes(skill) ||
      keys === 'F' && skill === 'shield') {
    const mark = skill === 'longevity' ? patient : pilot;
    if (!(skill === 'frenzy' && other)) {
      performBasicAttack(world, rival, Math.atan2(mark.y - rival.y, mark.x - rival.x));
      opening.after = other ? .81 : skill === 'hunt' ? .22 : .14;
    }
    if (other) opening.hint = skill === 'frenzy' ? '没有来箭，比较治疗' : '故意晚按一次';
  }
  observeExample(world, lesson, pilot, rival);
  return { rival, comparison, lesson };
}

export function observeExample(world, lesson, pilot, rival) {
  // Keep passive recovery out of the short before/after measurement.
  for (const m of world.mechs) m.combatDelay = 10;
  const { patient } = lesson;
  lesson.before = { x: pilot.x, y: pilot.y, hp: pilot.hp, foeX: rival.x, foeY: rival.y,
    allyX: patient?.x, allyY: patient?.y, allyHp: patient?.hp };
}

export function stepExample(world, pilot, round, since) {
  const example = round.lesson;
  if (example?.walkThrough) pilot.moveThrottle = since < 1.2 ? 1 : 0;
  if (example?.repulse && since > .28) {
    activateHeroSkill(world, round.rival, 1);
    example.repulse = false;
  }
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
