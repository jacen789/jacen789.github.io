import { audience, inShot, screenSubject } from '../core/director.js';
import { FIELD_FEATS, fieldFeat } from '../core/field-feats.js';
import { hiddenFrom, visibleZone } from '../core/observations.js';
import { isNight } from '../core/river-weather.js';
import { isOnWater, soilSlip } from '../core/water-surface.js';
import { coverAt } from '../core/world-reactions.js';

const skyTips = {
  wind: '谷风 · 顺风下坡，近河风停',
  storm: '雷雨 · 尽快上岸，水会传雷',
  mist: '河雾 · 入水停手，可隐身形',
  snow: '飞雪 · 留意雪地上的脚印',
  dark: '入夜 · 视野变短，火边易暴露',
  light: '天明 · 视野恢复，提防远射',
  涨水: '涨水 · 低岸将淹，留好退路',
  雨歇: '雨歇 · 积水未退，仍会传雷',
  退水: '退水 · 支流渐断，留意落脚处',
};

function footing(world, actor, team) {
  const steam = coverAt(world, actor);
  if (steam && (team == null || visibleZone(world, team, steam))) return '热雾 · 停手藏身，贴近能看破';
  if (world.isMechInBush?.(actor)) return '草丛 · 先藏身，出手就会暴露';
  if (isOnWater(world, actor, null, team)) return '弱水 · 击退更远，别背靠山墙';
  const soil = soilSlip(world, actor, team);
  if (soil > .5) return '湿泥 · 击退会滑远，避开墙角';
  if (soil < -.5) return '松沙 · 能缓冲击退，适合站稳';
  return '';
}

// Read only fresh rows in the observer's own reliable log. A spectator
// changing sides, or a reconnect restoring old pages, must not re-air them.
function nextFeat(world, viewer, log, cursor, now) {
  let best;
  for (let i = cursor; i < log.length; i++) {
    const row = log[i];
    if (row.kind !== 'note' || now - row.at > 1.8) continue;
    const key = fieldFeat(row.target, row.ground);
    if (!key) continue;
    for (const actor of world.mechs) {
      if (actor.team !== row.team || actor.heroIdx !== row.actor) continue;
      if (!inShot(world, actor) || hiddenFrom(world, actor, viewer.team)) break;
      best = { actor, key, event: row.target };
      if (actor === viewer) return best;
    }
  }
  return best;
}

function featLine(feat) {
  if (feat.streak) return feat.actor.skin.name + (feat.streak === 3 ? '「三连决胜」' : '「五连绝世」');
  const { name, line } = FIELD_FEATS[feat.key];
  const terrain = feat.key === 'ground' ? (feat.event === 'wetted' ? '借水' : '借旱') : '';
  return feat.actor.skin.name + '「' + name + '」' + terrain + line;
}

// One subtitle track, timed in viewing seconds. It never pushes a banner
// into the simulation or out of the way of a siege / lock warning.
export class FieldCalls {
  constructor(el, sound) {
    this.el = el;
    this.sound = sound;
    this.last = new Map();
    this.clear();
  }

  clear() {
    this.viewer = this.log = this.actor = this.sky = null;
    this.phase = this.dark = this.shown = this.replaced = this.insert = null;
    this.clock = this.end = this.nextLook = this.nextTip = 0;
    this.place = this.text = this.pending = '';
    this.last.clear();
    this.display('');
  }

  display(text, type = '') {
    if (this.shown === text && this.channel === type) return;
    this.shown = text;
    this.channel = type;
    if (type) this.el.dataset.call = type;
    else this.el.removeAttribute('data-call');
    this.el.textContent = text;
    this.el.toggleAttribute('data-line', !!text);
  }

  cue(text, type, duration) {
    this.type = type;
    this.text = text;
    this.end = this.clock + duration;
    this.nextTip = this.clock + 9;
    this.chime(type === 'feat');
  }

  chime(feat) {
    this.sound?.playTone?.(feat ? 880 : 528, .22, 'sine', .045, feat ? 1100 : 440);
  }

  weather(sky) {
    const dark = isNight(sky);
    let change = this.phase !== sky?.phase && sky?.phase;
    if (this.dark != null && dark !== this.dark) change = dark ? 'dark' : 'light';
    if (sky?.condition && sky.condition !== this.sky) change = sky.condition;
    this.sky = sky?.condition;
    this.phase = sky?.phase;
    this.dark = dark;
    if (skyTips[change]) {
      this.pending = skyTips[change];
      this.expires = this.clock + 5;
    }
  }

  ground(world, film, viewer) {
    this.nextLook = this.clock + .25;
    const live = film?.automatic;
    const focus = live ? world.getMechById(film.current.lead) : viewer;
    const settled = focus && !focus.dead && !film?.fly && !film?.scenery && inShot(world, focus);
    const place = settled ? footing(world, focus, live ? null : viewer.team) : '';
    if (place !== this.place) {
      this.place = place;
      this.arrived = this.clock;
    }
    // A tip must have time to be read before the weather changes again.
    const room = 3 * (film?.rate || 1);
    if (!place || this.text || this.clock < this.nextTip || world.weather?.remaining < room ||
        world.weather?.arrival < room || this.clock - this.arrived < .5 || this.clock - this.arrived >= 2 ||
        this.clock < (this.last.get(place) || 0)) return;
    this.actor = focus;
    this.last.set(place, this.clock + 65);
    this.cue(place, 'place', 2.6);
  }

  update(world, dt, now = world.simTime) {
    const film = audience(world);
    const viewer = screenSubject(world);
    const log = world.battleLogs?.[viewer?.team];
    if (this.log !== log || this.viewer !== viewer) {
      this.clear();
      this.viewer = viewer;
      this.log = log;
      this.cursor = log?.length || 0;
    }
    const live = film?.automatic;
    if (live && film.insert) {
      if (this.insert !== film.insert) {
        this.insert = film.insert;
        this.chime(true);
        this.display(featLine(this.insert), 'feat');
      }
      return;
    }
    this.insert = null;
    this.clock += dt;
    const pure = live && film.pure;
    this.weather(world.weather);
    const feat = live ? film.feat : viewer && log?.length > this.cursor && nextFeat(world, viewer, log, this.cursor, now);
    if (live) film.feat = null;
    this.cursor = log?.length || 0;
    if (film?.intro || world._camPeek?.active || (pure ? film.title : world.banner?.siegeId)) {
      this.text = '';
      return this.display('');
    }
    if (this.clock >= this.end || (this.text && this.actor && (film?.fly || !inShot(world, this.actor) ||
        (!live && hiddenFrom(world, this.actor, viewer.team))))) this.text = '';
    if (feat && inShot(world, feat.actor) && (feat.remote || this.clock >= (this.last.get(feat.actor) || 0) || feat.key === 'reversal')) {
      this.actor = feat.actor;
      this.replaced = film?.caption;
      this.cue(featLine(feat), 'feat', 3.2);
      this.last.set(feat.actor, this.clock + 6);
    }
    // Never let the previous actor's feat cover the outcome of this shot.
    if (pure && film.caption && film.caption !== this.replaced) {
      this.text = '';
      return this.display(film.caption);
    }
    if (!film?.caption) this.replaced = null;
    if (this.text && this.type === 'feat') return this.display(this.text, this.type);
    if (this.pending && this.clock < this.expires && (!this.text || this.type !== 'sky')) {
      this.actor = null;
      this.cue(this.pending, 'sky', 3.4);
      this.pending = '';
    }
    if (this.clock >= this.nextLook) this.ground(world, film, viewer);
    this.display(this.text, this.text ? this.type : '');
  }
}
