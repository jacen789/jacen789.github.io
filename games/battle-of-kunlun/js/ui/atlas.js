import { keyLabel } from './key-layout.js';
import { blocksRepair, MOUNTAIN_PASSES } from '../core/mountain-passes.js';
import { regrowthRate, STUBBLE } from '../core/reeds.js';
import { CONDITIONS, isRaining } from '../core/river-weather.js';
import { beastPassage } from './field-notes.js';
import { aboveWater, fordPoint } from '../core/stone-ford.js';
import { isOnWater } from '../core/valley.js';
import { atPier, bedUnderfoot, gapAt, nearbyStone, RIVERBED } from '../core/riverbed.js';
import { openDialog, closeDialog } from '../../../../shared/app-kit.js';
import { getHeroKit, HERO_ROSTER, WORLD_W, WORLD_H, VALLEY_MARGIN } from '../core/constants.js';
import { RANGE_NAMES, LANDMARKS, landmarkAt } from '../core/landmarks.js';
import { createPracticeWorld } from '../engine/practice.js';
import { SKY_STOPS, changeTraveller, skyAction, travelValley, turnSky, visitSite, visitWeather } from '../engine/roaming.js';

// The first line is an experiment. A short cue appears on the ground
// only where the experiment makes sense. No unseen animal is queried.
export const TRAILS = {
  frenzy: ['青丘天晴，等灌灌离巢觅食时按 E。看它停下多久。若已交战，歌声还能止战吗？', 'jade', '灌灌觅食时按 E'],
  sniper: ['在河湾朝同一面山墙拖 Q。一次站岸上，一次站水里，看长翎哪次能飞过去。', 'bend', '下水朝山墙拖 Q'],
  shield: ['对战时迎着水波按 E。盾在身上就推不走你。再迎一次直射飞弹，看它往哪儿飞。'],
  ghost: ['站上章莪碎石，开音效按 Q。换到碎石外再试，听一听哪边有第二声。', 'crag', '站上碎石按 Q 听回声'],
  frost: ['拖 Q 朝岸上引水，等冷却好再向另一侧拖 Q。雨里能分两道。晴天守住起点，用 F 续水，接 E 再拖 Q。', 'ford', '晴雨各试一次 Q'],
  blaze: ['弱水晴天原地点 E，等两秒。水里冒汽，岸上草低。点「候雨」看草长回，或换应龙朝焦茬拖 Q。', 'ford', '晴天点 E 看草和水'],
  pulse: ['汤谷原地点 E，落地前按 Q。白石开裂，留意何罗鱼的反击。换精卫合卷，点 Q 补回去。', 'mulberry', '点 E，空中按 Q'],
  decoy: ['去招摇，等雨歇入夜。在狌狌空手觅食时按 F，再去青丘试试灌灌。谁会循声而来？', 'grove', '晴夜等狌狌空手再按 F'],
  barrage: ['在岸上把 E 拖到底。入夜再飞，比比落点。白天从水里飞呢？', 'mulberry', '日夜各拖一次 E'],
  greed: ['晴天到青丘。等亲鸟低头啄食时按 E，看幼鸟能不能在回巢前吃到这一口。', 'jade', '亲鸟啄食时按 E'],
  stone: ['去河湾，选「退水」。原地 Q 两次，等沙洲露出点 F。成堤后点归位去另一头，再筑一次。换夫诸点 F 冲堤。', 'ford', '原地 Q 两次 · 等沙洲露出'],
  quill: ['对章莪山壁拖 Q，找停下的白毫。侧移一步再按 F，看收回的毫尖走哪条线。', 'crag', '朝山墙拖 Q · 侧移按 F'],
  venom: ['在干岸与河边各放一次 Q。毒散后，哪片地还留着水？换肥遗用 E 试试。', 'bend', '在岸边放 Q · 等毒散'],
  drought: ['晴天在河湾朝水面拖 F，等热浪退去再去看干裂的河床。等到天雨再看。', 'bend', '晴天朝水面拖 F'],
  warden: ['对战时进窄口按 E，站在阵中抵挡水推。敌人追来再朝路口拖 F，守住退路。'],
  flood: ['先让精卫在弱水修出石堤，再换夫诸，朝堤心拖 F。水退后留下的残石，精卫能用 Q 补好。', 'ford', '朝堤心拖 F 冲开水口'],
  coil: ['沿山口移动时拖住 Q，看准尾尖。停步半秒后再瞄一次，留意长尾能多够到哪里。', 'jade', '停步半秒 · 再瞄 Q'],
  hunt: ['对战时找被小兽围住的敌方神兽，拖 Q 扑中它。留意谁被鼓声惊开，再出手咬。'],
  dance: ['在招摇山草边按 F，雨歇夜里看流萤，飞雪时看雪片。每听到一拍，就能再按一次 Q。', 'grove', '雨歇夜里 · 草边按 F'],
  longevity: ['对战时，等同伴陷进相柳的毒泽再朝他拖 E。护命还在就不会再重伤，毒仍能伤人。'],
};

// Labels avoid the hero pin and keep a full tap target on compact landscape screens.
const labels = { mulberry: [13, 13], grove: [48, 18], jade: [17, 41], crag: [22, 69], ford: [46, 47], bend: [76, 66] };
const $ = id => document.getElementById('atlas-' + id);
function write(element, text) {
  text = keyLabel(text);
  if (element.textContent !== text) element.textContent = text;
}

function reedHint(world, pilot) {
  const fire = pilot.ownSkill === 'blaze';
  if (!fire && pilot.ownSkill !== 'frost') return null;
  const nearby = world.zones.find(z => z.artId === STUBBLE.id && z.life > 0 &&
    Math.hypot(z.x - pilot.x, z.y - pilot.y) < 355 && world.hasSight(pilot.team, z));
  if (nearby) {
    if (regrowthRate(world, nearby) > 1) return '根部湿润，正在返青';
    if (isRaining(world.weather) && !isRaining(world.weather, nearby)) return '雨没过山，崖下仍干';
    if (!fire) return '朝焦茬拖 Q 引水';
    return world.weather.next === '降雨' ? '草低了，点候雨' : '草低了，暂时藏不住';
  }
  if (fire && isRaining(world.weather) && world.bushes.some(b =>
    Math.hypot(b.x - pilot.x, b.y - pilot.y) < 120 && !isRaining(world.weather, b) &&
    !isOnWater(world, b, null, pilot.team) && world.hasSight(pilot.team, b))) return '山背无雨 · 试试 E';
  if (!fire || !atPier(world, pilot)) return null;
  if (isRaining(world.weather, pilot)) return '雨中草湿，烧不着';
  if (world.blazeZones.some(z => z.owner === pilot.id)) return '看草丛和水上的火';
  return null;
}

function passHint(world, pilot) {
  const skill = pilot.ownSkill;
  const pass = MOUNTAIN_PASSES.find(p => Math.hypot(p.x - pilot.x, p.y - pilot.y) <= 320);
  if (!pass) return null;
  if (world.openPasses & pass.bit) {
    if (blocksRepair(pass, pilot)) return '先走出山口';
    if (skill !== 'stone') return '山口已通 · 换精卫补';
    if (world.zones.some(z => z.artId === 'stone_q' && z.delay > 0)) return '等石头落下';
    return pilot.skillCooldowns[0] > 0 ? '等路空了再补' : '点 Q 补山口';
  }
  const last = world.practice.roam.pass;
  if (last?.slot === pass.slot && !last.opening && world.simTime - last.at < 3) return '山壁已合拢';
  if (skill === 'pulse') {
    if (pilot.landing) return pilot.landing.charged ? '等重鼓落下' : '现在按 Q';
    if (pilot.skillCooldowns[1] > 0 || pilot.skillCooldowns[0] > 0) return '归位再试 · E 接 Q';
    return '朝金纹跳 E · 空中 Q';
  }
  if (skill === 'flood') return isRaining(world.weather, pass) || isOnWater(world, pass)
    ? '正对石脉点 F' : '点 E 浸湿 · 再 F';
  return skill === 'stone' ? '金纹 · 换夔开山' : null;
}

// Tell a visitor where the next gesture can change the ground. A
// second cast in another direction is different from refreshing a pool.
function waterHint(world, pilot) {
  if (pilot.ownSkill === 'frost') {
    const wake = world.streams.findLast(s => s.owner === pilot.id);
    if (wake && world.streams.some(s => s !== wake && s.owner === pilot.id)) return '两道水 · 都能借势';
    if (wake && pilot.skillCooldowns[0] <= 0) return '换方向拖 Q 分流';
    if (wake && pilot.frostTimer > 0 && pilot.skillCooldowns[1] <= 0) return '点 E 提前回气';
    if (isRaining(world.weather, pilot)) return wake ? '等 Q · 换方向引水' : '朝岸上拖 Q 引水';
  }
  const id = pilot.ownSkill === 'flood' ? 'flood_e' : pilot.ownSkill === 'pulse' ? 'pulse_e' : null;
  if (!id) return;
  let wet = 0;
  for (const z of world.zones) {
    if (z.caster === pilot && z.artId === id && z.life > 0 && z.delay <= 0 &&
        isOnWater(world, z, null, pilot.team)) wet++;
  }
  if (wet > 1) return id === 'flood_e' ? '两口泉 · 都能借势' : '两处积水 · 试试连震';
  if (wet && pilot.skillCooldowns[1] <= 0) return id === 'flood_e' ? '换方向拖 E 开泉' : '换一处 E 接 Q';
}

function crossingHint(world, pilot) {
  const skill = pilot.ownSkill;
  if (skill !== 'stone' && skill !== 'flood' && skill !== 'pulse') return null;
  const reach = skill === 'stone' ? getHeroKit(pilot.heroIdx)[0].range : 450;
  const near = p => Math.hypot(p.x - pilot.x, p.y - pilot.y) <= reach;
  const gap = gapAt(world, pilot, pilot.team, reach);
  if (skill !== 'stone') {
    if (gap) return RIVERBED[gap.artId].name + ' · 换精卫补';
    if (skill !== 'pulse') return null;
    const beam = fordPoint(0, 0, pilot.x < WORLD_W / 2 ? 1 : -1);
    if (!near(beam)) return null;
    if (!aboveWater(world.weather, beam.x, beam.y)) return '等退水 · 再砸白石';
    if (pilot.landing) return pilot.landing.charged ? '重鼓落下' : '现在按 Q';
    if (pilot.skillCooldowns[1] > 0 || pilot.skillCooldowns[0] > 0) return '归位再试 · E 接 Q';
    return TRAILS.pulse[2];
  }
  const pier = atPier(world, pilot);
  const zones = world.zones.filter(near);
  const road = zones.find(z => z.artId === 'causeway');
  const stone = zones.findLast(z => z.artId === 'stone_q');
  if (stone?.delay > 0) return '等石头落水';
  const last = world.practice.roam.mended;
  if (last && world.simTime - last.at < 2.6 && near(last)) {
    if (last.artId === 'notch') return isOnWater(world, last) ? '梁已修好 · 等退水' : '白石合拢，挡住水浪';
    return gap ? '补好一段，仍有缺口' : '石堤重新接通';
  }
  if (gap) {
    if (pilot.skillCooldowns[0] > 0) return '等 Q · ' + Math.ceil(pilot.skillCooldowns[0]) + '秒';
    return gap.artId === 'notch' ? '点 Q 补石梁' : '点 Q 补一段堤';
  }
  const building = zones.find(z => z.crossing);
  if (building) return '石堤合拢 · ' + Math.ceil(building.life + building.delay) + '秒';
  if (road) {
    if (world.dryBanks === 3) return '弱水合龙 · 换夫诸冲堤';
    if (world.practice.roam.bank && world.dams === 3) return '两堤已成 · 等退水';
    if (world.practice.roam.bank && world.dams) return '点归位 · 去另一头筑堤';
    if (world.dryBanks) return '半河露底 · 去另一头筑堤';
    return '石堤 · 换夫诸冲开';
  }
  if (stone?.sharedTwig !== undefined) return '沙洲露出 · ' + Math.ceil(stone.life) + '秒';
  if (zones.some(z => z.artId === 'sandbar')) {
    if (pilot.skillCooldowns[2] > 0) return '等 F · ' + Math.ceil(pilot.skillCooldowns[2]) + '秒';
    if (pier && world.practice.roam.bank && world.dryBanks) return '点 F 合龙';
    return pier ? '点 F 接通两岸' : '朝沙洲拖 F 架堤';
  }
  if (!pier) return null;
  if (pilot.skillCooldowns[0] > 0) return '等 Q · ' + Math.ceil(pilot.skillCooldowns[0]) + '秒';
  return nearbyStone(pilot, pilot, reach) ? '再点 Q 投到原处' : '点 Q 衔石入水';
}

export class ValleyAtlas {
  constructor(ground) {
    this.ground = ground;
    this.dialog = document.getElementById('valley-atlas');
    const options = { signal: ground.abort.signal };
    this.places = RANGE_NAMES.map(key => {
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.dataset.site = key;
      pin.style.left = labels[key][0] + '%';
      pin.style.top = labels[key][1] + '%';
      pin.textContent = LANDMARKS[key].name;
      pin.addEventListener('click', () => this.show(key), options);
      return pin;
    });
    $('spots').replaceChildren(...this.places);
    window.addEventListener('resize', () => this.placeMarker(), options);
    const weather = $('weather');
    weather.replaceChildren(...SKY_STOPS.map(([key, name]) => new Option(name, key)));
    weather.addEventListener('change', () => this.setWeather(weather.value), options);
    const choice = $('traveller');
    choice.replaceChildren(...HERO_ROSTER.map(h => new Option(h.name, String(h.idx))));
    choice.addEventListener('change', () => {
      const idx = Number(choice.value);
      if (!changeTraveller(ground.world, idx)) return;
      ground.settings.heroIdx = idx;
      ground.defeatedFor = 0;
      ground.fitOpening();
      ground.world.snapCameraToLocal();
      ground.renderer.reset(0);
      this.show(this.focus, true);
      this.sync();
      ground.paint();
    }, options);
    $('chapter').addEventListener('click', () => this.show(this.focus, !this.readingBeast), options);
    $('hour').addEventListener('click', () => {
      const trip = ground.world.practice.roam;
      trip.hold = !trip.hold;
      this.showHour();
    }, options);
    $('tour').addEventListener('click', () => this.tour(), options);
    $('close').addEventListener('click', () => this.close(), options);
    $('go').addEventListener('click', () => {
      this.returnToSite(this.focus);
      this.close();
    }, options);
    this.dialog.addEventListener('close', () => {
      if (this.dialog.open || ground.app.theater.projection || ground.app._screenBlocked || document.hidden) return;
      ground.resume();
      this.sync();
    }, options);
  }

  tour() {
    const ground = this.ground;
    const { app } = ground;
    // Use the atlas orientation. There is no virtual player scouting
    // from the air, and no one on the ground for an animal to chase.
    const valley = createPracticeWorld({ ...ground.settings, team: 0 });
    const eye = valley.getLocalMech();
    valley.mechs.length = 0;
    valley.getLocalMech = () => eye;
    valley.presentation = 'tour';
    this.close();
    app.theater.presentView(valley, travelValley, () => {
      if (!app._screenBlocked && !document.hidden) ground.resume();
      ground.paint();
      ground.canvas.focus({ preventScroll: true });
    });
  }

  setWeather(key, hold = false) {
    const g = this.ground;
    if (!visitWeather(g.world, key, hold)) return;
    this.showHour();
    this.sync();
    g.paint();
  }

  showHour() {
    const { weather: sky, practice } = this.ground.world;
    const fixed = practice.roam.hold;
    $('weather').value = sky.condition || SKY_STOPS.find(([, name]) => name === sky.phase)?.[0] || 'clear';
    $('hour').setAttribute('aria-pressed', String(fixed));
    write($('hour'), fixed ? '恢复流转' : '定住天色');
  }

  show(key, readingBeast = false) {
    this.focus = key;
    const site = LANDMARKS[key];
    for (const pin of this.places) pin.setAttribute('aria-pressed', String(pin.dataset.site === key));
    this.readingBeast = readingBeast;
    $('chapter').setAttribute('aria-pressed', String(readingBeast));
    write($('chapter'), readingBeast ? '看山川' : '看神兽');
    const hero = HERO_ROSTER[this.ground.world.getLocalMech().heroIdx];
    const note = readingBeast ? beastPassage(hero.skill) : site;
    write($('name'), readingBeast ? hero.name : site.name);
    write($('book'), '《' + (readingBeast ? note.chapter : site.book) + '》');
    write($('quote'), note.quote);
    write($('seek'), readingBeast ? TRAILS[hero.skill][0] : site.seek);
    write($('beast'), readingBeast ? (note.gloss || '招式和习性为游戏演绎。') : '山川取景与物候为游戏演绎。');
    write($('go'), key === 'bend' && hero.skill === 'stone' ? '去河湾筑堤' : '去' + site.name);
    this.dialog.querySelector('.atlas-note').scrollTop = 0;
  }

  open() {
    const { world } = this.ground;
    this.ground.suspend();
    const { x, y } = world.getLocalMech();
    $('traveller').value = String(world.getLocalMech().heroIdx);
    const here = $('position');
    here.style.left = ((x + VALLEY_MARGIN) / (WORLD_W + 2 * VALLEY_MARGIN)) * 100 + '%';
    here.style.top = ((y + VALLEY_MARGIN) / (WORLD_H + 2 * VALLEY_MARGIN)) * 100 + '%';
    this.show(landmarkAt(x, y) || world.practice.roam.site);
    this.showHour();
    openDialog(this.dialog);
    this.placeMarker();
  }

  // If a label covers the current position, pin the dot to its corner.
  // Keep the true map point for every other location and the next resize.
  placeMarker() {
    if (!this.dialog.open) return;
    const here = $('position');
    here.style.removeProperty('margin');
    const dot = here.getBoundingClientRect();
    for (const pin of this.places) {
      const box = pin.getBoundingClientRect();
      if (dot.right < box.left - 2 || dot.left > box.right + 2 ||
          dot.bottom < box.top - 2 || dot.top > box.bottom + 2) continue;
      here.style.marginLeft = box.left - dot.left - dot.width / 2 + 'px';
      here.style.marginTop = box.top - dot.top - dot.height / 2 + 'px';
      break;
    }
  }

  close() { closeDialog(this.dialog); }

  returnToSite(key = this.ground.world.practice.roam.site) {
    const g = this.ground;
    g.clearInput();
    visitSite(g.world, key);
    if (!this.dialog.open) g.resume();
    g.defeatedFor = 0;
    g.fitOpening();
    g.world.snapCameraToLocal();
    g.renderer.reset(0);
    this.sync();
    g.paint();
  }

  turn() {
    const g = this.ground;
    g.clearInput();
    turnSky(g.world);
    g.resume();
    this.sync();
    g.paint();
  }

  sync() {
    const { world, title, tide, help } = this.ground;
    const pilot = world.getLocalMech();
    const key = landmarkAt(pilot.x, pilot.y);
    const spot = LANDMARKS[key];
    const sky = world.weather;
    const condition = CONDITIONS[sky.condition];
    write(title, (spot?.name || '昆仑') + '·' + (condition?.name || sky.phase));
    write(tide, skyAction(world));
    const bed = bedUnderfoot(world, pilot);
    const info = bed && RIVERBED[bed.artId];
    const [, site, cue] = TRAILS[pilot.ownSkill];
    const localCue = site === key ? cue : null;
    const snowDance = site === key && pilot.ownSkill === 'dance' && sky.condition === 'snow' && sky.night > .5;
    const hint = bed?.artId === 'causeway' ? '石堤 · 夫诸能冲开'
      : info ? info.name + ' · ' + info.change : localCue || spot?.hint || '打开山海图看风物';
    write(help, passHint(world, pilot) || reedHint(world, pilot) || crossingHint(world, pilot) ||
      waterHint(world, pilot) || (snowDance ? '草边按 F · 看四翼卷雪' : condition?.cue || hint));
  }
}
