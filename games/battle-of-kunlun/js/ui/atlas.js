import { beastPassage } from './field-notes.js';
import { atPier, bedUnderfoot, RIVERBED } from '../core/riverbed.js';
import { openDialog, closeDialog } from '../../../../shared/app-kit.js';
import { HERO_ROSTER, WORLD_W, WORLD_H, VALLEY_MARGIN } from '../core/constants.js';
import { RANGE_NAMES, LANDMARKS, landmarkAt } from '../core/landmarks.js';
import { changeTraveller, skyAction, turnSky, visitSite } from '../engine/roaming.js';

// The first line is an experiment. A short cue appears on the ground
// only where the experiment makes sense. No unseen animal is queried.
export const TRAILS = {
  frenzy: ['青丘天晴，等灌灌离巢觅食时按 E。看它停下多久。若已交战，歌声还能止战吗？', 'jade', '灌灌觅食时按 E'],
  sniper: ['在河湾朝同一面山墙拖 Q。一次站岸上，一次站水里，看长翎哪次能飞过去。', 'bend', '下水朝山墙拖 Q'],
  shield: ['对战时迎着水波按 E。盾在身上就推不走你。再迎一次直射飞弹，看它往哪儿飞。'],
  ghost: ['站上章莪碎石，开音效按 Q。换到碎石外再试，听一听哪边有第二声。', 'crag', '站上碎石按 Q 听回声'],
  frost: ['朝岸上拖 Q，数水流能留多久。等雨下稳再试一次，看看哪道水先退。', 'ford', '晴雨各试一次 Q'],
  blaze: ['在弱水边拖 E，让一排足火一半沾水、一半落岸。看哪边在冒汽，再用 Q 擦过水中的火。', 'ford', 'E 布火 · Q 擦过水汽'],
  pulse: ['河湾下雨时，用 E 跳向两片水之间，落地前按 Q。看看脚下的水路怎样连起来。', 'bend', '雨中 E 跳起 · 空中按 Q'],
  decoy: ['去招摇，等雨歇入夜。在狌狌空手觅食时按 F，再去青丘试试灌灌。谁会循声而来？', 'grove', '晴夜等狌狌空手再按 F'],
  barrage: ['在岸上把 E 拖到底。入夜再飞，比比落点。白天从水里飞呢？', 'mulberry', '日夜各拖一次 E'],
  greed: ['晴天到青丘。等亲鸟低头啄食时按 E，看幼鸟能不能在回巢前吃到这一口。', 'jade', '亲鸟啄食时按 E'],
  stone: ['弱水渡口原地轻点 Q，冷却好再点 Q。沙洲露出后点 F。换夫诸，朝堤心拖 F。', 'ford', '原地 Q 两次 · 等沙洲露出'],
  quill: ['对章莪山壁拖 Q，找停下的白毫。侧移一步再按 F，看收回的毫尖走哪条线。', 'crag', '朝山墙拖 Q · 侧移按 F'],
  venom: ['在干岸与河边各放一次 Q。毒散后，哪片地还留着水？换肥遗用 E 试试。', 'bend', '在岸边放 Q · 等毒散'],
  drought: ['晴天在河湾朝水面拖 F，等热浪退去再去看干裂的河床。等到天雨再看。', 'bend', '晴天朝水面拖 F'],
  warden: ['对战时进窄口按 E，站在阵中抵挡水推。敌人追来再朝路口拖 F，守住退路。'],
  flood: ['先让精卫在弱水修出石堤，再换回夫诸，朝堤心拖 F。看看河水从哪儿穿过。', 'ford', '朝堤心拖 F 冲开水口'],
  coil: ['沿山口移动时拖住 Q，看准尾尖。停步半秒后再瞄一次，留意长尾能多够到哪里。', 'jade', '停步半秒 · 再瞄 Q'],
  hunt: ['对战时找被小兽围住的敌方神兽，拖 Q 扑中它。留意谁被鼓声惊开，再出手咬。'],
  dance: ['去招摇，等雨歇天黑。在草边按 F，看流萤聚成几翼。每听到一拍，就能再按一次 Q。', 'grove', '雨歇夜里 · 草边按 F'],
  longevity: ['对战时，等同伴陷进相柳的毒泽再朝他拖 E。护命还在就不会再重伤，毒仍能伤人。'],
};

// Labels avoid the hero pin and keep a full tap target on compact landscape screens.
const labels = { mulberry: [13, 13], grove: [48, 18], jade: [17, 41], crag: [22, 69], ford: [46, 47], bend: [76, 66] };
const $ = id => document.getElementById('atlas-' + id);
function write(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function crossingHint(world, pilot) {
  if (pilot.ownSkill !== 'stone') return null;
  const pier = atPier(world, pilot);
  const zones = world.zones.filter(z => Math.hypot(z.x - pilot.x, z.y - pilot.y) <= 490);
  const road = zones.find(z => z.artId === 'causeway');
  const building = zones.find(z => z.crossing);
  if (building) return '石堤合拢 · ' + Math.ceil(building.life + building.delay) + '秒';
  if (road) return '石堤 · 换夫诸冲开';
  const stone = zones.find(z => z.artId === 'stone_q');
  if (stone?.delay > 0) return '等石头落水';
  if (stone?.sharedTwig !== undefined) return '沙洲露出 · ' + Math.ceil(stone.life) + '秒';
  if (zones.some(z => z.artId === 'sandbar')) {
    if (pilot.skillCooldowns[2] > 0) return '等 F · ' + Math.ceil(pilot.skillCooldowns[2]) + '秒';
    return pier ? '点 F 接通两岸' : '朝沙洲拖 F 架堤';
  }
  if (!pier) return null;
  if (pilot.skillCooldowns[0] > 0) return '等 Q · ' + Math.ceil(pilot.skillCooldowns[0]) + '秒';
  return pilot.lastRiverStone ? '再点 Q 投到原处' : '点 Q 衔石入水';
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
    $('close').addEventListener('click', () => this.close(), options);
    $('go').addEventListener('click', () => {
      this.returnToSite(this.focus);
      this.close();
    }, options);
    this.dialog.addEventListener('close', () => {
      if (this.dialog.open || ground.app._screenBlocked || document.hidden) return;
      ground.resume();
      this.sync();
    }, options);
  }

  showHour() {
    const fixed = this.ground.world.practice.roam.hold;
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
    write($('go'), '去' + site.name);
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
    write(title, (spot?.name || '昆仑') + '·' + sky.phase);
    write(tide, skyAction(world));
    const bed = bedUnderfoot(world, pilot);
    const info = bed && RIVERBED[bed.artId];
    const [, site, cue] = TRAILS[pilot.ownSkill];
    const localCue = site === key ? cue : null;
    const hint = bed?.artId === 'causeway' ? '石堤 · 夫诸能冲开'
      : info ? info.name + ' · ' + info.change : localCue || spot?.hint || '打开山海图看风物';
    write(help, crossingHint(world, pilot) || hint);
  }
}
