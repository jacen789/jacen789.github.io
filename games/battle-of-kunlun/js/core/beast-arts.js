import { SKILL_ROLES } from './config.js';

// Save slots 10 to 19. The field guide, input hints and simulation use the
// same definitions. The chapter describes the creature, not a fictional spell.
const beasts = [
  {
    skill: 'stone', name: '精卫', role: 'marksman', title: '衔石铺路，折返借势',
    light: '#ffdea3', main: '#e69c52', dark: '#383449', crest: 'pinion',
    tale: ['北山经', '炎帝之女溺于东海，化鸟衔西山木石填海。'],
    arts: [
      {
        name: '衔石', field: 'bank', tag: '落石成滩', cd: 5.2, aim: 'spot', range: 450, radius: 116, windup: .32, duration: 4.5,
        dmg: 27, slowDur: .75,
        tip: '落石断水，能截住余雷。天然水面同处再投可留沙洲。补缺口时见两枚金石松手。',
        summary: '投下木石，短暂蓄势后造成 27 点伤害并减速。石滩上双方的击退都恢复到陆地距离。能在两处交替投石，涨水会冲开沙洲。补断梁、山口或残堤会消耗木石，有人经过时合不上山壁。',
      },
      {
        name: '归山', tag: '借石折返', cd: 8.5, aim: 'dash', dashDist: 220, stoneReach: 540,
        dashDur: .32, wallPass: true, overfly: true, impact: true, radius: 134, dmg: 16, push: 85, shieldDur: 1.8,
        tip: '点按优先飞向己方石滩。朝狸力拱出的土坡拖动，也能借地势折返。',
        summary: '飞过山壁，落地震退近敌并造成 16 点伤害。借地势可以飞得更远，落在己方石滩或狸力的土坡上会获得一层护盾。',
      },
      {
        name: '填海', field: 'bank', tag: '横渡弱水', cd: 19, aim: 'path', range: 462, radius: 116, windup: .25, duration: 5.5,
        dmg: 40, push: 128, step: .16, growth: ['duration', .6, '石滩持续', '秒'],
        tip: '朝沙洲拖，三枚金石横过弱水再松手。枯水时，上下游各筑一堤可合龙。',
        summary: '沿出手方向依次填出三片相连的石滩，推开敌人并造成 40 点伤害。每个敌人至多受击一次。横跨沙洲留堤。过中渡两侧的第一道落差各筑一堤，枯水时弱水合龙。涨水或破堤复流。',
        counter: '沿着石滩躲过水推，趁精卫折返时守住落点。',
      },
    ],
  },
  {
    skill: 'quill', name: '毫彘', role: 'marksman', title: '飞毫钉地，换位收刺',
    light: '#ffe5ec', main: '#f48bb1', dark: '#622746', crest: 'spikes',
    tale: ['西山经', '状如豚，背生黑尖白毫。郭璞注说它能以脊上毫射物。'],
    arts: [
      {
        name: '飞毫', field: 'pin', tag: '穿刺留毫', cd: 5.4, aim: 'fan', range: 495, radius: 36, spread: .21, count: 3,
        duration: 5, dmg: 26, slowDur: .6,
        tip: '朝敌人身后射出背毫，白色毫尖会留在地上等你收回。',
        summary: '射出三根背毫，沿途造成 26 点伤害并减速。同一目标只受伤一次。毫尖遇墙停下，留在原处等候召回。',
      },
      {
        name: '抖鬣', tag: '退敌侧移', cd: 8, aim: 'dash', dashDist: 185, dashDur: .21, radius: 188,
        dmg: 20, push: 125, speedDur: 1,
        tip: '先用硬刺弹开贴身敌人，再横移一步，改变收毫的角度。',
        summary: '在起步处震开近敌，造成 20 点伤害，随后向指定方向移动并加速。冲刺受神兽和山壁阻挡。',
      },
      {
        name: '百毫归脊', field: 'recall', tag: '去返两击', cd: 18, aim: 'fan', range: 512, radius: 39, spread: .24, count: 5,
        dmg: 18, delay: .7, returnDmg: 30, bonus: 12, growth: ['returnDmg', 4, '回程伤害', '点'],
        tip: '先射飞毫。大招出手后横移，让回程飞刺穿过对手。',
        summary: '发出五毫，造成 18 点伤害。0.7 秒后飞回自己当前的位置，回程造成 30 点伤害。先前留下的飞毫同时收回，可另伤 12 点。',
        counter: '侧移躲开回刺，山墙也能挡住飞毫。',
      },
    ],
  },
  {
    skill: 'venom', name: '相柳', role: 'mage', title: '所至成泽，九首合围',
    light: '#d8ff9d', main: '#8dd558', dark: '#1d633c', crest: 'fangs',
    tale: ['海外北经', '共工之臣，九首人面，蛇身而青。所到之处化为泽溪。'],
    arts: [
      {
        name: '毒泽', field: 'marsh', tag: '铺泽重伤', cd: 6.2, aim: 'spot', range: 408, radius: 148, windup: .25,
        duration: 4.2, dmg: 23, woundDur: 1.7, slowDur: .65,
        tip: '雨中或靠水铺泽。毒散后最多留三处清水，双方都能借势。',
        summary: '脚下生泽的一刻造成 23 点伤害并减速。毒泽算作水面，留在泽中的敌人治疗减弱。石滩和旱地能压住毒泽。',
      },
      {
        name: '吞川', tag: '借水聚敌', cd: 8.4, aim: 'aura', radius: 308, dmg: 17, bonus: 13, push: -82,
        tip: '等对手入水再拉，别给近战敌人免费靠近的机会。',
        summary: '把身边敌人拉近，造成 17 点伤害。水上的敌人会被拉得更远，并额外受到 13 点伤害。',
      },
      {
        name: '九首并噬', field: 'jaw', tag: '三列连咬', cd: 20, aim: 'path', range: 454, radius: 98, windup: .36,
        step: .2, dmg: 32, bonus: 14, growth: ['radius', 7, '每次咬合半径', ''],
        tip: '让蛇首朝着敌人的退路依次咬下。站在水里的目标更脆弱。',
        summary: '三排蛇首依次咬合，每口造成 32 点伤害，同一目标只受一次。咬中水里的神兽，额外造成 14 点伤害。',
        counter: '朝第一排已咬过的地方走，或借干地减伤。',
      },
    ],
  },
  {
    skill: 'drought', name: '肥遗', role: 'mage', title: '两身交击，蒸干水路',
    light: '#ffd884', main: '#ff8b38', dark: '#84301b', crest: 'horns',
    tale: ['北山经', '一首两身之蛇。它一现身，所在的国家便有大旱。'],
    arts: [
      {
        name: '双身', tag: '交点重击', cd: 5.5, aim: 'fork', range: 466, radius: 41, focus: 275, width: 106,
        dmg: 19, bonus: 17, slowDur: .48,
        tip: '点按用单侧扫近敌，拖动让两身交点压住对手，打出重击。',
        summary: '左右两身交错扫过前方，命中一道造成 19 点伤害并减速。两道同时命中，再加 17 点伤害。',
      },
      {
        name: '蒸泽', field: 'dry', tag: '水汽灼伤', cd: 8.5, aim: 'spot', range: 372, radius: 165, windup: .28, duration: 4,
        dmg: 20, bonus: 16, woundDur: 1.8,
        tip: '对准水上的敌人。蒸干水面时，升起的热气能再烫伤一次。',
        summary: '目标区域暂时干涸，对手受到 20 点伤害和重伤。干涸前站在水上的神兽还会受到 16 点额外伤害。',
      },
      {
        name: '大旱', field: 'dry', tag: '旱地三灼', cd: 20, aim: 'spot', range: 368, radius: 235, windup: .44,
        duration: 4.5, dmg: 21, step: .95, growth: ['dmg', 2, '每轮灼伤', '点'],
        tip: '晴天蒸干水面，最多留三处旱痕。遇雨或涌泉消退。',
        summary: '使大片土地干裂，压住水流和毒泽。开裂时和随后两轮热浪各造成 21 点伤害。走出区域便能避开后续热浪。',
        counter: '别在旱区久留。等土地恢复再用水流推人。',
      },
    ],
  },
  {
    skill: 'warden', name: '陆吾', role: 'warrior', title: '虎爪留敌，九尾守关',
    light: '#fff3c1', main: '#ffc050', dark: '#713d17', crest: 'crown',
    tale: ['西山经', '昆仑之丘由陆吾镇守。虎身九尾，人面虎爪。'],
    arts: [
      {
        name: '虎爪', tag: '钩回前敌', cd: 5.6, aim: 'line', range: 292, radius: 76, dmg: 29, push: -117, slowDur: .55,
        tip: '站在队友身前，瞄准逃跑的对手，把他钩回身边。',
        summary: '伸出虎爪，将前方敌人拉向自己，造成 29 点伤害并减速。钩爪不能穿过山壁。',
      },
      {
        name: '守阙', field: 'ward', tag: '稳住阵脚', cd: 11, aim: 'aura', radius: 202, teamRadius: 202, duration: 3.2, shieldDur: 2,
        tip: '先站进夺牙圈再守阙。留在阵内的同伴不会被推走。',
        summary: '脚下立起守阵。起阵时给自己和阵内队友各一层护盾。守阵持续期间，阵内友方神兽免受推拉。',
      },
      {
        name: '九尾镇关', field: 'gate', tag: '逐客守关', cd: 20, aim: 'aura', radius: 242, duration: 4, dmg: 34, push: 194,
        growth: ['duration', .5, '守门持续', '秒'],
        tip: '虎爪钩回逃敌。等对方援军赶到，再用九尾镇关守住窄口。',
        summary: '九尾围成一圈，阵内和首次闯入的敌人受到 34 点伤害并被推开。出圈再闯只受推力。击中神兽时，陆吾每阵获得 1 点经验。',
        counter: '等尾阵消散再进场，也能用护盾或守阙顶住推力。',
      },
    ],
  },
  {
    skill: 'flood', name: '夫诸', role: 'warrior', title: '四角引洪，顺流顶退',
    light: '#dbffff', main: '#4fddea', dark: '#175684', crest: 'horns',
    tale: ['中山经', '敖岸山有四角白鹿，一旦出现，城邑便发大水。'],
    arts: [
      {
        name: '角抵', tag: '借水追击', cd: 6, aim: 'dash', dashDist: 208, dashDur: .24, radius: 159, impact: true,
        dmg: 33, push: 148, slowDur: 1, wetHeal: 17, shieldDur: 2, speedDur: 2,
        tip: '踏水自动加速。先引水再顶退，趁水盾追击或撤走。',
        summary: '夫诸在水上步速提高 25%，和角抵加速不叠加。冲到第一只神兽前停下，顶开近敌，造成 33 点伤害并减速。顶中涉水神兽推得更远，恢复 17 点生命，获得 2 秒水盾和加速。每次冲撞限一次。',
      },
      {
        name: '涌泉', field: 'flood', tag: '引水聚敌', cd: 8.5, aim: 'spot', range: 326, radius: 176, windup: .23,
        duration: 4, dmg: 24, push: -76, pullOffset: 98, slowDur: 1,
        tip: '把对手拉到水面上。持续落雨时能在别处再开一口泉。',
        summary: '在自己与目标之间涌出洪水，造成 24 点伤害，把敌人拽向泉眼并减速。泉水通常留 4 秒，持续落雨时可留 12 秒，双方都能借水推人。',
      },
      {
        name: '洪流', field: 'flood', tag: '沿路冲退', cd: 20, aim: 'path', range: 480, radius: 138, windup: .17,
        step: .15, duration: 4.2, dmg: 37, push: 142, growth: ['push', 13, '陆地击退距离', ''],
        tip: '推走追兵。正对沙洲、石堤或旱痕冲开水路。先 E 浸湿金纹，或趁雨正面冲开山壁。',
        summary: '向前掀起三段洪水，沿水流方向冲退敌人，造成 37 点伤害。每个敌人至多受击一次。退潮前仍可借水。',
        counter: '向两侧躲开水头，或立足石滩减弱冲击。',
      },
    ],
  },
  {
    skill: 'coil', name: '诸犍', role: 'assassin', title: '停步盘尾，远拽近袭',
    light: '#ffd576', main: '#c88aea', dark: '#432c56', crest: 'visor',
    tale: ['北山经', '豹身一目，生牛耳长尾。走时衔尾，停下便把尾盘起。'],
    arts: [
      {
        name: '蟠尾', tag: '停步长钩', cd: 5.8, aim: 'line', range: 232, coiledRange: 402, radius: 54,
        dmg: 27, push: -142, coiledPush: -282, bonus: 12, slowDur: .8,
        tip: '停步半秒，等蟠尾键亮起金边再出手，能拉回更远的敌人。',
        summary: '甩尾造成 27 点伤害并拉近对手。停步半秒或刚结束衔尾冲刺时，初始距离从 232 增至 402，回拉更远，伤害增加 12 点。长钩命中神兽，每招获得 1 点经验。',
      },
      {
        name: '衔尾', tag: '追身蓄力', cd: 7.8, aim: 'dash', dashDist: 231, dashDur: .22, radius: 128,
        impact: true, dmg: 26, woundDur: 1.8, speedDur: 1.5,
        tip: '追近敌人，停下时立刻盘尾。趁机用第一招钩住后排。',
        summary: '衔尾疾奔，遇人停下。停下时造成 26 点伤害和重伤，接下来 1.5 秒加速，移动中也能甩出长尾。',
      },
      {
        name: '长尾绞阵', field: 'snare', tag: '围而后收', cd: 18, aim: 'aura', radius: 263, windup: .78, dmg: 39, push: -134,
        slowDur: .66, bonus: 12, growth: ['dmg', 4, '收紧伤害', '点'],
        tip: '先用长尾圈住对手，再把试图逃跑的人钩回去。',
        summary: '在原地盘成大圈，先减速再收紧。收紧时将圈内敌人拉回中心，造成 39 点伤害。外半圈另受 12 点伤害。',
        counter: '趁圈没有收紧冲出边缘，来不及时往内走。',
      },
    ],
  },
  {
    skill: 'hunt', name: '驳', role: 'assassin', title: '迎箭御兵，扑杀伤敌',
    light: '#f5ecff', main: '#b3a5ff', dark: '#413270', crest: 'fangs',
    tale: ['西山经', '白身黑尾，独角虎牙虎爪，音如鼓，食虎豹，可以御兵。'],
    arts: [
      {
        name: '虎搏', tag: '扑向伤敌', cd: 5.6, aim: 'dash', dashDist: 246, dashDur: .24, radius: 132, impact: true,
        dmg: 31, bonus: 13, woundDur: 1.6, biteHeal: 19, scatter: 102,
        tip: '满血就落地再咬。差一口到半血时，先咬再落地能回血。',
        summary: '落地造成 31 点伤害和重伤。扑伤神兽时，鼓音惊开敌兵和小兽。对半血及以下的神兽多打 13 点，自己回 19 血，每扑限回一次。',
      },
      {
        name: '御兵', field: 'intercept', tag: '拦箭提速', cd: 8.5, aim: 'aura', radius: 145, duration: 1.7, speedDur: 2.2,
        tip: '迎着一轮飞箭冲进去。成功挡箭还能更快接近后排。',
        summary: '牙刃随身护卫，截断范围内的敌方飞弹。首次截住飞弹时获得 1 点经验并加速，虎搏的冷却缩短 2 秒。',
      },
      {
        name: '逐豹', tag: '追猎再扑', cd: 19, aim: 'prey', dashDist: 450, dashDur: .34, radius: 145,
        overfly: true, wallPass: true, impact: true, dmg: 42, growth: ['dashDist', 25, '追猎距离', ''],
        tip: '先扑再追。落地命中半血以下的敌人，立刻能再扑。',
        summary: '点按跃向范围内生命比例最低的可见敌人，拖动可选方向。落地造成 42 点伤害。命中原本生命不超过一半的神兽，立刻刷新虎搏。',
        counter: '看到落点就换方向。躲开这次落地，它便接不上第二扑。',
      },
    ],
  },
  {
    skill: 'dance', name: '帝江', role: 'support', title: '六足踏拍，四翼伴舞',
    light: '#ffe9a7', main: '#ff775d', dark: '#9e2724', crest: 'chevrons',
    tale: ['西山经', '天山有神如黄囊，赤如丹火，六足四翼，无面而知歌舞。'],
    arts: [
      {
        name: '踏歌', tag: '移步回春', cd: 5.2, aim: 'dash', dashDist: 176, dashDur: .26, radius: 152,
        overfly: true, impact: true, dmg: 23, healHp: 16, teamRadius: 240,
        tip: '跳到前排和伤员之间。落脚能打中对手，也能治好同伴。',
        summary: '越过神兽起舞，落地对近敌造成 23 点伤害，治疗身边友方 16 点。山壁会挡住舞步。每次踏歌或大招节拍治到同伴，自己获得 1 点经验。',
      },
      {
        name: '振羽', tag: '护伴退敌', cd: 10.2, aim: 'aura', radius: 202, teamRadius: 244, dmg: 15,
        shieldDur: 1.7, push: 103, clearStun: true,
        tip: '跳进受围的同伴身边再展翼，替他挡住追击。',
        summary: '四翼推开近敌，造成 15 点伤害。为身边同伴和自己解除减速，各得一层护盾。',
      },
      {
        name: '天山之舞', field: 'dance', tag: '三拍连舞', cd: 22, aim: 'aura', radius: 213, teamRadius: 213, duration: 3.6,
        dmg: 13, healHp: 11, step: 1.2, growth: ['healHp', 1, '每拍治疗', '点'],
        tip: '金羽每合拢一次就能再踏歌。跟着同伴跳，别落拍。',
        summary: '起舞后每隔 1.2 秒落下一拍，共三拍。每拍刷新踏歌，为身边友方恢复 11 点生命，对近敌造成 13 点伤害。',
        counter: '等舞步交完再进场。推开帝江，队友就接不到下一拍。',
      },
    ],
  },
  {
    skill: 'longevity', name: '乘黄', role: 'support', title: '背角延寿，危时护命',
    light: '#ffffc9', main: '#f6c55c', dark: '#925220', crest: 'crown',
    tale: ['海外西经', '白民之国有兽如狐，角生背上，乘之寿二千岁。'],
    arts: [
      {
        name: '赴援', tag: '奔向同伴', cd: 5.2, aim: 'rescue', dashDist: 332, dashDur: .27, radius: 151, impact: true,
        dmg: 24, push: 86, healHp: 23, teamRadius: 233, overfly: true,
        tip: '轻点赶往身边最需要治疗的同伴。拖动则能选定脱身方向。',
        summary: '奔向伤势最重的同伴或指定方向，不能越墙。落地治疗附近友方 23 点，震退近敌并造成 24 点伤害。每次赴援或大招治到同伴，自己获得 1 点经验。',
      },
      {
        name: '延年', tag: '抵挡致命', cd: 12, aim: 'ally', teamRadius: 340, duration: 2.4, rescueHp: 24, speedDur: 1.6, clearWound: true,
        tip: '金角护住伤员。替同伴挡下致命一击，立刻能再赴援。',
        summary: '点按保护自己和同伴中生命比例最低者，拖动优先救该方向的同伴。解除重伤、加速 1.6 秒。护命持续 2.4 秒，期间毒泽不能再施加重伤。挡下一次致命伤后保留 24 点生命，重新获得加速。替同伴挡下时，立刻刷新赴援，自己获得 2 点经验。',
      },
      {
        name: '寿二千岁', tag: '濒危群疗', cd: 22, aim: 'aura', teamRadius: 335, healHp: 26, healRatio: .28,
        extend: 1.4, growth: ['healHp', 3, '基础治疗', '点'],
        tip: '先护命再群疗。留给伤势最重的同伴，救得更多。',
        summary: '为范围内同伴和自己恢复 26 点生命，再恢复各自已损生命的 28%。尚未消耗的延年延长 1.4 秒，最多延长一次。',
        counter: '护命期间先攻击另一人。等背角的金光散去再击杀。',
      },
    ],
  },
];

function skillOf(beast, def, slot) {
  const ult = slot === 2;
  const { name: roleLabel, icon: roleIcon } = SKILL_ROLES[beast.role];
  const art = {
    ...def, slot, kind: ult ? 'ult' : 'art', key: ['Q', 'E', 'F'][slot],
    id: beast.skill + ['_q', '_e', ''][slot], icon: roleIcon, color: beast.main,
  };
  if (ult) {
    const [stat, step, title, suffix] = def.growth;
    Object.freeze(def.growth);
    const reach = beast.role === 'support' ? '援护范围随等级扩大。'
      : beast.role === 'assassin' || beast.role === 'warrior' ? '近身招式范围随等级扩大。' : '';
    art.perLevel = reach + '每五级，' + title + '增加 ' + step + suffix + '。';
    art.milestones = Object.freeze(Object.fromEntries([1, 2, 3, 4].map(stage => [
      stage + 1, title + '增至 ' + Number((def[stat] + step * stage).toFixed(2)) + suffix + '。',
    ])));
    Object.assign(art, { role: beast.role, roleLabel, roleIcon, heroName: beast.name });
  }
  return Object.freeze(art);
}

export const BEAST_ARTS = Object.freeze(beasts.map(({ arts, tale, ...profile }) => Object.freeze({
  ...profile, tale: Object.freeze(tale),
  skills: Object.freeze(arts.map((art, slot) => skillOf(profile, art, slot))),
})));

// A spring and a flood can grow to the same radius. Use the actual cast
// to recover warning timing and shape on both sides of the connection.
export const FIELD_ARTS = Object.freeze(Object.fromEntries(
  BEAST_ARTS.flatMap(b => b.skills).filter(sk => sk.field).map(sk => [sk.id, sk])
));

// Keep travel, stone spacing and the twin crossing point predictable.
// Only the footprint grows. No allocation inside a bot's decision loop.
const footprints = {
  warden_q: ['range'], warden_e: ['radius', 'teamRadius'], warden: ['radius'],
  flood_q: ['radius'], flood_e: ['radius'], flood: ['radius'],
  coil_q: ['range', 'coiledRange'], coil_e: ['radius'], coil: ['radius'],
  hunt_q: ['radius'], hunt_e: ['radius'], hunt: ['radius'],
  dance_q: ['teamRadius'], dance_e: ['teamRadius'], dance: ['radius', 'teamRadius'],
  longevity_q: ['radius', 'teamRadius'], longevity_e: ['teamRadius'], longevity: ['teamRadius'],
};
const artLevels = new WeakMap();

export function evolvedArt(skill, tier) {
  if (tier.level <= 1 || (!skill.growth && !footprints[skill.id])) return skill;
  if (!artLevels.has(skill)) artLevels.set(skill, []);
  const levels = artLevels.get(skill);
  if (levels[tier.level]) return levels[tier.level];
  const art = { ...skill };
  if (skill.growth) {
    const [stat, step] = skill.growth;
    art[stat] = Number((skill[stat] + tier.evoStage * step).toFixed(2));
  }
  for (const key of footprints[skill.id] || []) {
    const rate = key === 'teamRadius' || skill.id === 'dance' || skill.id === 'warden_e' ? 1 : .75;
    art[key] = Math.round(skill[key] * (1 + (tier.scale - 1) * rate));
  }
  levels[tier.level] = Object.freeze(art);
  return levels[tier.level];
}
