import { atPier, bedUnderfoot, RIVERBED } from '../core/riverbed.js';
import { openDialog, closeDialog } from '../../../../shared/app-kit.js';
import { HERO_ROSTER, WORLD_W, WORLD_H, VALLEY_MARGIN } from '../core/constants.js';
import { RANGE_NAMES, LANDMARKS, landmarkAt } from '../core/landmarks.js';
import { changeTraveller, skyAction, turnSky, visitSite } from '../engine/roaming.js';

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
      this.show(this.focus);
      this.sync();
      ground.paint();
    }, options);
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

  show(key) {
    this.focus = key;
    const site = LANDMARKS[key];
    for (const pin of this.places) pin.setAttribute('aria-pressed', String(pin.dataset.site === key));
    write($('name'), site.name);
    write($('book'), '《' + site.book + '》');
    write($('quote'), site.quote);
    write($('seek'), site.seek);
    write($('beast'), '山川取景与物候为游戏演绎。');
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
    const { x, y } = world.getLocalMech();
    const spot = LANDMARKS[landmarkAt(x, y)];
    const sky = world.weather;
    write(title, (spot?.name || '昆仑') + '·' + sky.phase);
    write(tide, skyAction(world));
    const pilot = world.getLocalMech();
    const bed = bedUnderfoot(world, pilot);
    const info = bed && RIVERBED[bed.artId];
    const hint = bed?.artId === 'causeway' ? '石堤 · 夫诸能冲开'
      : info ? info.name + ' · ' + info.change : spot?.hint || '打开山海图看风物';
    write(help, crossingHint(world, pilot) || hint);
  }
}
