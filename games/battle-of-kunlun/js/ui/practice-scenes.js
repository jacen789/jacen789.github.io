import { updateMatchWeather } from '../core/river-weather.js';
import { hiddenFrom, isBrushExposed, pilotSight } from '../core/team-sight.js';
import { performBasicAttack } from '../engine/basic-attack.js';
import { keyLabel } from './key-layout.js';
import { chooseSparring } from './sparring.js';
import { getHeroKit, SKILL_CONFIG } from '../core/constants.js';
import { portalAt } from '../core/battle-guide.js';
import { hasWaterPath, isOnWater } from '../core/valley.js';
import { changeSky } from '../engine/observation.js';
import { viewingOrder } from '../core/landmarks.js';
import { OPENING_HINTS } from './battle-tips.js';
import { drillHint, firstThrowHint, openingHunt } from './field-drills.js';

const traces = {
  single: '震到鱼 · 未传雷', blocked: '石滩截住了雷', cut: '水断 · 雷止半途',
  empty: '已躲开余雷', hit: '余雷击中精卫', guard: '挡住余雷',
};

function bendHint(world, pilot) {
  const { camp, weather: sky } = world.practice;
  const bird = sky.defending ? pilot : world.mechs[1];
  if (sky.lift > 0 && !hiddenFrom(world, world.mechs[1], pilot.team)) {
    return pilot.skillCooldowns[0] > 0 ? '看石滩落在哪' : '夔抬足 · 快衔石';
  }
  if (world.groundMarks.some(m => m.source)) return sky.defending ? '快横移上岸' : '余雷沿水传开';
  if (sky.until > world.simTime) return traces[sky.outcome];
  if (!camp.alive) return '鱼已败 · 归位再试';
  if (!world.hasSight(pilot.team, camp)) return '回河湾找鱼';
  if (camp.strike) return '十身收拢 · 躲浪';
  if (hiddenFrom(world, bird, pilot.team)) return '靠近看水路';
  if (Math.hypot(camp.x - bird.x, camp.y - bird.y) > SKILL_CONFIG.waterEcho.reach) return '已离开传雷范围';
  if (!sky.defending && Math.hypot(pilot.x - camp.x, pilot.y - camp.y) >
      getHeroKit(pilot.heroIdx)[0].radius + camp.r) return '靠近鱼再击鼓';
  if (hasWaterPath(world, camp, bird)) return sky.defending ? '看夔何时抬足' : '水通 · 击鼓震鱼';
  if (sky.defending) return isOnWater(world, pilot) ? '沟断 · 潭里安全' : '高岸不传雷';
  return '沟断 · 试击鼓';
}

const scenes = {
  sight: { title: '试视野', hint: '相隔 520 步', action: '对手出招' },
  roam: { title: '游山海', hint: '点山海图看风物', action: '山海图' },
  observe: { title: '观兽', hint: '站在巢外观察', action: '换一处' },
  weather: { title: '河湾', hint: '击鼓震鱼', action: '换精卫' },
  combo: { title: '满血后排', hint: '对手受伤后还击', action: '换对手' },
  river: { title: '弱水试招', hint: '拖动对手调整站位', next: 'siege', action: '练攻门' },
  siege: { title: '攻门试招', hint: '等白甲蛫进圈', next: 'defense', action: '练守门' },
  defense: { title: '守门试招', hint: '移动开练 · 躲猎影', next: 'jungle', action: '练打野' },
  skip: { title: '弱水首投', hint: '横移 · 留意队友', action: '换土坡' },
  jungle: { next: 'fang', action: '练夺牙' },
  fang: { title: '夺牙试招', hint: '打穷奇 · 可拖敌入圈', next: 'portal', action: '练传送' },
  portal: { title: '云门试招', hint: '点传送 · 路过不触发', next: 'river', action: '回河道' },
};

export function switchScene(ground) {
  if (ground.world.practice.study) {
    ground.settings.bank = false;
    ground.settings.subject = undefined;
    return ground.reset();
  }
  const rival = ground.world.practice.lookout;
  if (rival) {
    performBasicAttack(ground.world, rival, rival.angle);
    return ground.feedback(ground.world.getLocalMech());
  }
  if (ground.atlas) return ground.atlas.open();
  if (ground.lesson) return ground.startLesson('manual');
  if (ground.lessonMode === 'manual') return ground.startLesson(null);
  if (ground.world.practice.observation) {
    const i = viewingOrder.indexOf(ground.camp.kind);
    ground.settings.campKind = viewingOrder[(i + 1) % viewingOrder.length];
    ground.settings.skyIndex = undefined;
    return ground.reset();
  }
  if (ground.settings.scene === 'weather') {
    ground.settings.defending = !ground.settings.defending;
    ground.settings.wetStart = ground.settings.defending;
  } else if (ground.settings.scene === 'combo') return chooseSparring(ground);
  else if (ground.settings.scene === 'skip') ground.settings.bank = !ground.settings.bank;
  else ground.settings.scene = scenes[ground.settings.scene].next;
  ground.settings.campKind = undefined;
  ground.reset();
}

function showClearing(ground) {
  const { index, skies } = ground.world.practice.observation;
  const when = skies[index];
  ground.title.textContent = when.title + '·' + ground.camp.name;
  ground.tide.hidden = false;
  ground.tide.textContent = when.action;
  ground.tide.title = '变天，保持站位与伤势';
  const next = viewingOrder[(viewingOrder.indexOf(ground.camp.kind) + 1) % viewingOrder.length];
  const camp = ground.world.neutrals.find(n => n.kind === next);
  document.getElementById('practice-scene').textContent = '看' + camp.name;
}

export function changeTide(ground) {
  if (ground.world.practice.study) {
    ground.settings.bank = !ground.settings.bank;
    return ground.reset();
  }
  if (ground.world.practice.lookout) {
    ground.settings.skyIndex = ground.world.weather.night ? 0 : 1;
    updateMatchWeather(ground.world.weather, ground.settings.skyIndex ? 90 : 4);
    return ground.feedback(ground.world.getLocalMech());
  }
  if (ground.atlas) return ground.atlas.turn();
  if (ground.world.practice.observation) {
    changeSky(ground.world);
    ground.settings.skyIndex = ground.world.practice.observation.index;
    showClearing(ground);
    ground.resume();
    ground.dirty = true;
    return;
  }
  const comparison = ground.world.practice.exchange?.comparison;
  if (comparison) {
    ground.settings.skyIndex = comparison.next;
    return ground.reset();
  }
  const { weather, ford } = ground.world.practice;
  const sky = ford ? ground.world.weather : weather;
  if (sky) ground.settings.wetStart = sky.level < .5;
  else if (ground.world.practice.exchange && ground.world.getLocalMech().ownSkill === 'hunt') {
    const { cover } = ground.world.practice.exchange;
    ground.settings.cover = cover === 'open' ? 'river' : cover === 'river' ? 'bank' : 'open';
  } else return;
  ground.reset();
}

const studyLabels = {
  lostLock: ['有雾', '无雾'],
  slide: ['湿泥', '干岸'], sink: ['松沙', '湿沙'],
  transfer: ['前后站', '错开站'], trample: ['冲草口', '绕草口'],
};

export function prepareScene(ground, manual) {
  const { settings } = ground;
  const scene = settings.scene === 'skip' && settings.bank
    ? { title: '土坡首投', hint: '横移 · 试狸力土坡', action: '换弱水' }
    : scenes[settings.scene];
  const defending = settings.scene === 'defense';
  const lane = defending || settings.scene === 'siege' ? 'mid' : settings.scene === 'fang' ? 'bottom' : null;
  const towerTeam = defending ? settings.team : 1 - settings.team;
  ground.tower = lane && ground.world.structures.find(s =>
    s.lane === lane && s.role === 'outer' && s.team === towerTeam);
  const pilot = ground.world.getLocalMech();
  ground.camp = ground.world.practice.camp;
  const jungle = settings.scene === 'jungle';
  ground.running = ground.atlas || ground.world.practice.lookout || settings.scene === 'weather' || ground.world.practice.observation ? Infinity : ['siege', 'jungle', 'fang'].includes(settings.scene) ? 3 :
    (settings.scene === 'river' || manual) && pilot.ownSkill === 'coil' ? .6 : 0;
  ground.hint = settings.scene === 'river' ? keyLabel(OPENING_HINTS[pilot.ownSkill]) :
    jungle ? openingHunt(ground.camp, pilot) : scene.hint;
  const { exchange, weather, ford } = ground.world.practice;
  const hunt = exchange && !exchange.lesson && pilot.ownSkill === 'hunt';
  const comparison = exchange?.comparison;
  ground.tide.hidden = !ground.atlas && !weather && !hunt && !ford && !comparison;
  ground.title.textContent = jungle ? ground.camp.name + '试招' : scene.title;
  if (comparison) {
    ground.tide.textContent = (exchange.lesson ? '换' : '') + comparison.action;
    ground.tide.title = comparison.title;
  } else if (hunt) {
    const { cover } = exchange;
    const wet = cover === 'river';
    ground.tide.textContent = cover === 'open' ? '加蛫' : wet ? '上坡' : '撤蛫';
    ground.tide.title = cover === 'open' ? '让蛫在弱水中护卫对手' : wet ? '让蛫站到狸力的土坡上' : '撤掉蛫和土坡';
    if (cover !== 'open') {
      ground.title.textContent = (wet ? '水中' : '坡上') + (settings.frontline ? '前排' : '后排');
      ground.hint = '虎搏后等蛫让开';
    }
  } else {
    ground.tide.title = '切换晴雨并归位';
    if (ford) {
      const high = ground.world.weather.level >= .5;
      ground.title.textContent = ground.camp.name + (high ? '·雨' : '·晴');
      ground.tide.textContent = high ? '候晴' : '候雨';
    }
  }
  ground.help.textContent = ground.hint;
  document.getElementById('practice-rule').textContent = !ground.tide.hidden ? '' : settings.scene === 'combo'
    ? '实战冷却' : settings.scene === 'portal'
    ? SKILL_CONFIG.portalCd + ' 秒冷却' : '技能免冷却';
  if (exchange && !ground.lessonMode) {
    ground.title.textContent = exchange.rival.name + ' · ' + exchange.level + '级';
    if (exchange.difficulty === 'expert' && exchange.cover === 'open') {
      ground.help.textContent = ground.hint = '强敌受伤后走位出招';
    }
    document.getElementById('practice-rule').textContent = '';
  }
  document.getElementById('practice-scene').textContent = settings.defending ? '换夔' : scene.action;
  if (ground.world.practice.study) {
    const labels = studyLabels[settings.subject];
    ground.tide.hidden = false;
    ground.tide.textContent = labels[settings.bank ? 0 : 1];
    ground.tide.title = '归位并切换到' + ground.tide.textContent;
    ground.title.textContent = labels[settings.bank ? 1 : 0];
    const shelter = settings.subject === 'lostLock';
    if (shelter) ground.running = 0;
    ground.help.textContent = ground.hint = shelter ? '向左退 · 先别出手' : keyLabel('Q 夔鼓震地');
    document.getElementById('practice-scene').textContent = '回河道';
    document.getElementById('practice-rule').textContent = '';
  }
  if (ground.world.practice.observation) {
    showClearing(ground);
    document.getElementById('practice-rule').textContent = '';
  }
  if (ground.atlas) {
    ground.tide.title = '去下一个时辰，保留地上的水和石';
    ground.atlas.sync();
  }
  if (ground.world.practice.lookout) {
    ground.tide.hidden = false;
    ground.tide.title = '切换昼夜，保留站位和出手计时';
    document.getElementById('practice-rule').textContent = '';
  }
  if (ground.world.practice.weather || ground.world.practice.lookout) ground.feedback(pilot);
  return scene;
}

export function sceneFeedback(ground, pilot) {
  const { practice, mechs, vfxArcs } = ground.world;
  if (practice.study === 'lostLock') {
    const gate = ground.world.structures[0];
    const locked = gate.lockedTargetId === pilot.id;
    if (!practice.brokeLock && vfxArcs.some(a => a.style === 'lostLock')) practice.brokeLock = true;
    const hint = pilot.hp < practice.openingHp ? '追光命中' : practice.brokeLock
      ? locked ? '重新锁定' : '借雾断锁'
      : locked ? '向左退 · 先别出手' : '走出射程';
    if (hint !== ground.hint) ground.help.textContent = ground.hint = hint;
    return true;
  }
  if (practice.study) {
    const target = mechs[1];
    if (target.impulse) practice.push = target.impulse;
    else if (practice.push) {
      // Read the actual landing, including a drag or a wall. A miss
      // must never report the preset's expected outcome.
      const { startX, startY } = practice.push;
      const distance = Math.round(Math.hypot(target.x - startX, target.y - startY));
      const contact = vfxArcs.some(a => a.style === practice.study);
      ground.help.textContent = ground.hint = contact && practice.study === 'trample' ? '落地压开草口'
        : contact && practice.study === 'transfer' ? '撞退后排'
        : '推开 ' + distance + ' 步';
      practice.push = null;
    }
    return true;
  }
  const rival = ground.world.practice.lookout;
  if (rival) {
    const sky = ground.world.weather;
    const title = (sky.night ? '夜 ' : '昼 ') + pilotSight(sky) + '步';
    const toggle = sky.night ? '天亮' : '入夜';
    const status = hiddenFrom(ground.world, rival, pilot.team) ? '未见' :
      isBrushExposed(rival) ? '显形' : '可见';
    const gap = Math.ceil(Math.hypot(pilot.x - rival.x, pilot.y - rival.y));
    const note = rival.dead ? '已击败 · 点归位' : '相距' + gap + ' · ' + status;
    if (ground.title.textContent !== title) ground.title.textContent = title;
    if (ground.tide.textContent !== toggle) ground.tide.textContent = toggle;
    if (ground.help.textContent !== note) ground.help.textContent = note;
    return true;
  }
  const sky = ground.world.practice.weather;
  if (sky) {
    const cue = ground.trial ? '夔击鱼 · 雷沿水走' : bendHint(ground.world, pilot);
    const title = sky.phase;
    const tide = sky.level < .5 ? '候雨' : '候晴';
    if (ground.title.textContent !== title) ground.title.textContent = title;
    if (ground.tide.textContent !== tide) ground.tide.textContent = tide;
    if (ground.help.textContent !== cue) ground.help.textContent = cue;
    ground.trial?.follow(pilot, traces);
    return true;
  }
  if (ground.world.practice.firstStone) {
    const note = firstThrowHint(ground.world, pilot);
    if (note && ground.help.textContent !== note) ground.help.textContent = note;
    return true;
  }
  if (ground.world.practice.scene === 'portal') {
    const door = portalAt(ground.world, pilot);
    const note = !door ? '走进门边的光圈' :
      door.cd > 0 ? door.lair + '岸 · 两端冷却' : ground.hint;
    if (ground.help.textContent !== note) ground.help.textContent = note;
    return true;
  }
  if (ground.tower || ground.camp) {
    const hint = drillHint(ground, pilot);
    if (ground.help.textContent !== hint) ground.help.textContent = hint;
    return true;
  }
  return false;
}
