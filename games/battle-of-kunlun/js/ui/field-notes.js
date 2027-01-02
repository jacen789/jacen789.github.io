import { favorsWater, HERO_ROSTER, SKILL_CONFIG, getHeroKit } from '../core/constants.js';
import { portraitPosition } from '../core/heroes.js';
import { combatantName, isLaneNote, laneStrike, SITE_NOTES } from '../core/battle-log.js';
import { formatElapsed } from '../core/battle-guide.js';
import { keyLabel } from './key-layout.js';
import { BEAST_TALES } from '../core/beast-tales.js';

// Public-domain text of the Shanhai Jing, Guo Pu's annotated edition.
// Short extracts use simplified characters and modern punctuation. The
// second line always belongs to the game, never to the ancient quotation.
const passages = {
  frenzy: ['名曰鸾鸟，见则天下安宁。', '靠近正要撤退的队友再起舞。第一阵风能为他提速，你还可以回头截箭。'],
  sniper: ['水有兽焉，名曰蛊雕，其状如雕而有角。', '爪痕变亮再横移。想保住站位，就上岸解除减速，或让前排迎上去。'],
  shield: ['其状如龟而鸟首虺尾，其名曰旋龟。', '迎着飞弹张甲，给身后的同伴挡第一击。反弹时站稳脚，不必追着弓手跑。'],
  ghost: ['其状如赤豹，五尾一角，其音如击石。', '穿过对手后先拉开一个身位。等尾尖离开，再折返穿过一次。'],
  frost: ['应龙畜水。', '天雨会留住你引来的水。试试等一会儿再用回澜，小心对面的蛊雕先借水越墙。'],
  blaze: ['其状如鹤，一足，赤文青质而白喙，名曰毕方……见则其邑有讹火。', '足火在干草里炸开，双方都失去掩护。水里的火种踩不响，自己的双翎擦过仍能点燃。', '原书记下毕方出现时的火兆。烧草和雨后返青是游戏演绎。'],
  pulse: ['出入水则必风雨，其光如日月，其声如雷。', '雨中按 E，落地前按 Q。重鼓落下能把两片水连起来。再按 F，震到水中小兵也可能把雷传到后排。'],
  decoy: ['其状如狐而九尾，其音如婴儿。', '让一只狐影绕到对手身后。看准它和本体之间的空隙，再用共鸣把对手拉回来。'],
  barrage: ['鱼身而鸟翼，苍文而白首，赤喙，常从西海游于东海，以夜飞。', '白天去水中按 E。入夜从岸上也能飞远，石滩、土坡和旱地仍会压短这一跃。'],
  greed: ['其状如马而白首，其文如虎而赤尾，其音如谣。', '跟住受伤的同伴移动，让他在下一句歌声响起时还留在身边。'],
  stone: ['常衔西山之木石，以堙于东海。', '把石滩铺在对手和同伴之间，余雷就传不过去。也可以填在蛊雕脚下，封住借水越墙的起手。'],
  quill: ['其状如豚而白毛，大如笄而黑端。', '毫刺回到你此刻的位置。出手后往侧面走，让回程再穿过对手。', '郭璞注另说「能以脊上毫射物」。'],
  venom: ['共工之臣曰相柳氏，九首，以食于九山。', '先把毒泽铺在退路上。对手还在水里时，九首咬下去更痛。'],
  drought: ['有蛇一首两身，名曰肥遗，见则其国大旱。', '瞄准两股蛇身相交的位置。对手若靠水势压过来，就把那片水晒干。'],
  warden: ['其神状虎身而九尾，人面而虎爪。', '在同伴撤退的窄口用九尾镇关。敌人退开再闯，仍会被推走。'],
  flood: ['其状如白鹿而四角，名曰夫诸，见则其邑大水。', '顺着洪流把敌人冲向同伴，留意谁在借你铺的水路反击。'],
  coil: ['行则衔其尾，居则蟠其尾。', '追上去不一定打得更远。停住半秒再甩尾，能扫到走动时够不着的人。'],
  hunt: ['其状如马而白身黑尾，一角，虎牙爪，音如鼓音。', '虎搏扑伤神兽，鼓音惊开敌兵和小兽。虎齿只咬最前面一个，等蛫滑开再咬。'],
  dance: ['六足四翼，浑敦无面目，是识歌舞。', '把位移留在两拍之间。落下一拍，踏歌就能再用一次。'],
  longevity: ['有乘黄，其状如狐，其背上有角，乘之寿二千岁。', '让同伴先带着延年进场。等他受伤再施救，失去的生命越多，补回的也越多。'],
};

export function beastPassage(skill) {
  const [quote, tactic, gloss] = passages[skill];
  return { chapter: BEAST_TALES[skill][0], quote, tactic, gloss };
}

// An observed outcome is stronger evidence than a cast. The visual
// surprise has priority even if the same beast later casts its ultimate.
const moments = {
  slide: ['湿泥多送了一程', '这一推滑过了硬地上的落点。背靠山墙时，横走一步离开泥滩。'],
  sink: ['松沙截短了击退', '沙在脚前堆住了。下次守窄口，站到干沙上试试。'],
  trample: ['落地压开了草口', '伏在这里会露出身形。往旁边的浓叶退。'],
  transfer: ['撞击传到了后排', '前面的身影退过来，连你也被撞开。下次试着错开一个身位。'],
  exposed: ['进了雾，追光仍命中', `出手或挨打后显形 ${SKILL_CONFIG.revealSeconds} 秒。先拉开距离，等显形结束再退进雾里。`],
  lostLock: ['热雾截断了开明门追光', '火落水上起雾。先停手，等追光断开再回身。'],
  reversal: ['借雾藏身后拿下击杀', '先停手，让白汽藏住自己。等追兵靠近再出手。'],
  retaliation: ['惊巢后挨了野兽一击', '兽群就近反击。把对手推向巢口后，自己先退一步。'],
  scatter: ['鼓音惊群', '虎搏扑伤了神兽，旁边的敌兵或野兽向两侧避让。它们在弱水里滑得更远。下次听见鼓响，等挡在牙前的蛫让开再咬。'],
  feather: ['掠水翎越过石墙命中', '出手那一刻蛊雕站在水里。趁它抬翅前填干脚下的水，长翎就会撞上山墙。'],
  waterCatch: ['在水中擒住对手', '这次猎物脚下有水。猎影飞来的时候还来得及上岸，已减速时记得先恢复。'],
  slowCatch: ['在岸上擒住对手', '岸上也能被抓，因为猎物先中了减速。留一次恢复，等猎影起飞再解除减速。'],
  echo: ['余雷越过鼓声落下', '这次有一段水路连到了圈外。看见碎电时横移，或把石滩铺在它前面。'],
  shore: ['在弱水中衔石成滩', '站在石滩上，击退和回拉会回到岸上的距离。敌人站上去也一样。'],
  mound: ['借狸力的土坡归山', '这次落脚处的土是狸力拱起来的。《南山经》说狸力出现时「其县多土功」。留意下一次落点，先躲开冲击，再借这片高地折返。'],
  twig: ['石滩上露出木枝与赤足印', '精卫两次回到同一片水面。等沙洲露出来，朝它拖 F。三枚金石横过弱水，才会留下石堤。枝是她衔来的西山木，爪印的颜色藏在「白喙、赤足」。'],
};

// These are readings of encounters already present in this side's log.
// An ally's hunt never becomes the local player's story.
const encounters = new Map([
  ['blue_buff', ['南山经', '名曰灌灌，佩之不惑。',
    '羽线亮起时，朝侧面走。拿到灌灌的回气能解掉重伤和减速，再接一场团战。']],
  ['red_buff', ['南山经', '伏行人走，其名曰狌狌，食之善走。',
    '贴身要躲拍地，拉远还要躲落石。击败它得到疾行，赶去边路能早到一步。']],
  ['flood_ape', ['南山经', '其状如禺而四耳，其名长右。',
    '把长右的手掌引到岸上，趁水洼还在击败它，水就多留 3 秒。文鳐鱼能借水远跃，夔的余雷也能从这里通过。']],
  ['earth_boar', ['南山经', '其名曰狸力，见则其县多土功。',
    '让它在河里拱起土坡，趁坡还在击败它，土就多留 3 秒。水漂在坡上停，精卫还能借这块地归山。']],
  ['heluo', ['北山经', '其中多何罗之鱼，一首而十身，其音如吠犬。',
    '雨歇后看内湾的水口，鱼会来找食。十身一收，浪就定了方向。横移、上岸或在浪前铺石滩。']],
  ['tyrant', ['大荒北经', '其暝乃晦，其视乃明。不食不寝不息。',
    '烛龙夜里闭眼盘身，靠得太近仍会反击。横切火线，等震地过去再贴近。']],
  ['overlord', ['海内北经', '穷奇状如虎，有翼。',
    '穷奇昼伏夜巡。击败后双方都能夺牙。把对手推离穷奇牙，夺牙带兵破门。']],
  ['gui', ['中山经', '其状如龟，而白身赤首，名曰蛫，是可以御火。',
    '蛫（guǐ）只能近身顶撞。攻门时让它先扛，第三发起白甲能卸掉叠加的热力。']],
  ['wingfish', ['西山经', '蠃鱼，鱼身而鸟翼，音如鸳鸯，见则其邑大水。',
    '郭璞注「蠃」音螺。蠃鱼第一次扑击会留下浅水。举父能在上面弹石，你也能借它引雷。']],
  ['jufu', ['西山经', '其状如禺而文臂，豹虎而善投，名曰举父。',
    '前方有水，举父会把石头投到你身前。石头离手就横移，补土坡也能截住水漂。去「攻门」里练水漂。']],
]);

const youngSpecies = new Map([['fledgling', 'blue_buff'], ['young_ape', 'red_buff']]);

function myEncounter(row, local) {
  if (!local || row.team !== local.team) return null;
  if (isLaneNote(row)) return row.actor === local.heroIdx ? row.target : null;
  if (row.kind === 'hero' && row.target === local.heroIdx) {
    if (row.actor === 'minion') return laneStrike(row.minionStrike)?.species;
    if (youngSpecies.has(row.actor)) return youngSpecies.get(row.actor);
    if (encounters.has(row.actor)) return row.actor;
  }
  if ((row.kind === 'boss' || row.kind === 'wild') && row.actor === local.heroIdx) {
    return youngSpecies.get(row.target) ?? (encounters.has(row.target) ? row.target : null);
  }
  return null;
}

export function isFieldNote(row, local) {
  return (row.kind === 'note' && !isLaneNote(row)) || Boolean(myEncounter(row, local));
}

function creatureNote(row, species) {
  const [chapter, quote, idea] = encounters.get(species);
  const strike = laneStrike(row.minionStrike);
  const boss = species === 'tyrant' || species === 'overlord';
  const lastHit = isLaneNote(row);
  const animal = row.kind === 'hero' ? row.actor : row.target;
  const young = youngSpecies.has(animal) && combatantName(animal);
  const event = young ? (row.kind === 'hero' ? young + '击倒了你' : '你击败了' + young) : lastHit ? '你完成了补刀' :
    strike ? strike.action + '击倒了你' : row.kind === 'hero' ? '击倒了你' : '你击败了它';
  return {
    species, name: combatantName(species), chapter, quote, event,
    idea: !young ? idea : species === 'blue_buff'
      ? '小灌灌会从侧面补上一羽。横移躲过再回身，击败大鸟才能回气。'
      : '小狌狌得靠近才能拍你。后退一步，趁它扑空时打能让你疾行的大狌狌。',
    side: lastHit || strike ? '兵线' : boss ? '首领' : '野区', time: formatElapsed(row.at),
    rank: young ? 2 : lastHit ? .5 : row.minionStrike === 'skip' ? 3.5 : 2.5,
  };
}

function groundMoment(row, local) {
  const { defender, hp, damage, normal } = row.ground;
  const name = HERO_ROSTER[defender].name;
  const result = damage >= hp ? '击倒了' + name : name + '撑过了这一击';
  const change = row.target === 'wetted' ? '脚下积水' : '地面变干';
  const water = favorsWater(HERO_ROSTER[row.actor].skill);
  const tactic = row.team === local.team
    ? (water ? '等对手踏进水里再出手。' : '先把对手逼到干地上。')
    : (water ? '下次躲这招，往干地走。' : '下次躲这招，往有水的地方走。');
  const shift = damage > normal ? '增至' : '降至';
  return [result, name + '受击前还剩 ' + hp + ' 点血。' + change + '，伤害从 ' +
    normal + ' ' + shift + ' ' + damage + '。' + tactic];
}

export function selectFieldNotes(log, local) {
  const chosen = new Map();
  for (const row of log) {
    if (row.kind !== 'note' || isLaneNote(row)) {
      const species = myEncounter(row, local);
      if (species) {
        const entry = creatureNote(row, species);
        const previous = chosen.get(species);
        if (!previous || previous.rank < entry.rank) chosen.set(species, entry);
      }
      continue;
    }
    const { team, actor, target } = row;
    const hero = HERO_ROSTER[actor];
    const mine = team === local.team && actor === local.heroIdx;
    const struck = team !== local.team && row.ground?.defender === local.heroIdx;
    const importance = SITE_NOTES[target] ?? (row.ground ? 4 : target === 'twig' ? 3 : target === 'ultimate' ? 0 : target === 'shore' ? 1 : 2);
    const rank = (mine || struck ? 4 : 0) + importance;
    if (chosen.get(actor)?.rank >= rank) continue;
    const { quote, tactic, gloss, chapter } = beastPassage(hero.skill);
    const [event, idea] = row.ground ? groundMoment(row, local) : moments[target] || ['使出「' + getHeroKit(actor)[2].name + '」', tactic];
    chosen.set(actor, {
      rank, actor, team, target, name: hero.name, time: formatElapsed(row.at),
      side: mine ? '我' : team === local.team ? '我方' : '敌方',
      event: keyLabel(event), idea: keyLabel(idea), quote, gloss, chapter,
    });
  }
  return [...chosen.values()].sort((a, b) => b.rank - a.rank);
}

export function renderFieldNotes(list, count, log, local, review) {
  const doc = list.ownerDocument;
  const notes = selectFieldNotes(log, local);
  const make = (tag, text) => {
    const node = doc.createElement(tag);
    if (text) node.textContent = text;
    return node;
  };
  count.textContent = notes.length + ' 则';
  list.replaceChildren(...notes.map((entry, index) => {
    const item = make('li');
    item.className = 'field-note';
    const fold = make('details');
    fold.name = 'field-notes';
    const head = make('summary');
    const portrait = make('span');
    if (entry.species) {
      portrait.className = 'field-figure';
      portrait.dataset.camp = entry.species;
    } else {
      portrait.className = 'lb-portrait';
      portrait.style.setProperty('--portrait', portraitPosition(entry.actor));
    }
    const actor = make('b', entry.name);
    actor.className = entry.species ? 'neutral' : entry.team === local.team ? 'ally' : 'enemy';
    head.append(portrait, actor, make('time', entry.time + ' · ' + entry.side), make('span', entry.event));
    const source = make('p');
    source.append(make('cite', '《' + entry.chapter + '》'), make('q', entry.quote));
    if (entry.gloss) source.append(make('small', entry.gloss));
    const idea = make('p');
    idea.append(make('b', '对战'), entry.idea);
    if (review) {
      const actions = make('span');
      actions.className = 'field-trials';
      notePractices(entry, local).forEach((drill, slot) => {
        const button = make('button', drill.label);
        button.type = 'button';
        if (drill.lessonMode) button.setAttribute('aria-label', drill.label + '，AI 示范');
        button.addEventListener('click', () => review(drill, index, slot));
        actions.append(button);
      });
      idea.append(actions);
    }
    fold.open = index === 0;
    fold.append(head, source, idea);
    item.append(fold);
    return item;
  }));
}

// Keep replay practice isolated from both the saved match and the lobby choice.
export function practiceForNote(note, local) {
  const heroIdx = note.actor ?? local.heroIdx;
  const drill = (scene, label, options) => ({ scene, heroIdx, label: keyLabel(label), ...options });
  if (note.target === 'lostLock' || note.target === 'exposed') return drill('river', '试断锁', { subject: 'lostLock' });
  if (note.target === 'reversal') {
    return drill('river', '毕方 · 试火雾', { heroIdx: HERO_ROSTER.findIndex(h => h.skill === 'blaze') });
  }
  if (note.target === 'retaliation') return drill('jungle', '试引兽', { campKind: 'flood_ape' });
  if (Object.hasOwn(SITE_NOTES, note.target)) {
    return drill('river', '夔 · 试击退', { heroIdx: HERO_ROSTER.findIndex(h => h.skill === 'pulse'), subject: note.target });
  }
  if (note.species === 'wingfish') return drill('defense', '练守门');
  if (note.species === 'jufu') return drill('skip', '躲水漂');
  if (note.species === 'gui') return drill('siege', '练攻门');
  if (note.species) return drill('jungle', '练打' + note.name, { campKind: note.species });
  if (note.target === 'echo') return drill('weather', '试余雷');
  if (note.target === 'mound') return drill('jungle', '借土坡', { campKind: 'earth_boar' });
  if (note.target === 'twig' || note.target === 'shore') return drill('river', '练筑堤');
  if (['wetted', 'dried', 'feather', 'waterCatch'].includes(note.target)) return drill('river', '试水陆');
  // A grab on dry land proves the target was slowed. Q is one way to
  // set it up, even when the actual slow came from someone else.
  if (note.target === 'slowCatch') return drill('combo', '看 Q → F 擒回', { lessonMode: 'watch', subject: 'counter' });
  if (note.target !== 'scatter' && note.target !== 'ultimate') {
    return drill('combo', '看' + note.name + '连招', { lessonMode: 'watch' });
  }
  const first = note.target === 'scatter';
  const key = first ? 'Q' : 'F';
  const art = getHeroKit(heroIdx)[first ? 0 : 2];
  return drill('combo', '看 ' + key + ' · ' + art.name, { lessonMode: 'watch', subject: key });
}

// In the expanded report keep the interactive terrain drill as well
// as a demonstration. A direct hit alone does not establish a combo.
export function notePractices(note, local) {
  const main = practiceForNote(note, local);
  const label = {
    waterCatch: '看猎影拖回',
    echo: '看余雷传导',
    shore: '看借石护盾',
    feather: '看 Q · 掠水翎',
  }[note.target];
  if (!label || note.species) return [main];
  return [main, {
    scene: 'combo', label: keyLabel(label), heroIdx: note.actor, lessonMode: 'watch',
    subject: note.target === 'feather' ? 'Q' : 'trait',
  }];
}
