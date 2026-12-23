// One world unit is a pace measured on the ground. The camera never changes
// the cost of a stride, the width of a river or the range of the last throw.
import { createRngToolkit } from '../../../shared/rng.js';
import { clamp, lerp } from '../../../shared/app-kit.js';

export const MARSH = 202;
export const MIN_STRIDE = 3.6;
export const MAX_STRIDE = 12;
export const THROW_RANGE = 21;
export const SHADOWS = [[6, 10], [20, 24], [31, 35], [46, 50], [56, 59], [81, 84], [90, 94], [113, 116], [126, 130]];
const LAKES = [
  { name: '河', start: 62, end: 72, capacity: 38 },
  { name: '渭', start: 98, end: 108, capacity: 50 },
];

export function inShade(x) {
  return SHADOWS.some(([start, end]) => x >= start && x <= end);
}

export function stepCost(start, distance, enteredSun, shaded = inShade(start + distance)) {
  const waste = 1.65 + Math.max(0, distance - 7) ** 2 * 0.132;
  const heat = start >= 108 ? 0.88 + (start - 108) * 0.012
    : enteredSun || start >= 50 ? 1.00 : 0.88;
  return (distance * heat + waste) * (shaded ? 0.69 : 1);
}

// Geography stays put across retries. Taking water and aiming for shade change
// *which stretch of the road* is within reach when the giant falls.
export const SPRINGS = [45, 67, 90, 116, 141, 158, 176, 191];
export const WALKERS = [42, 48, 61, 65, 81, 85, 92, 103, 111, 114, 119, 125,
  130, 134, 137, 139, 145, 147, 150, 153, 155, 158, 160, 161, 164, 168, 171,
  172, 174, 176, 177, 179, 181, 182, 185, 188, 193, 196];

// The riverbeds are landmarks. Every morning changes where shade, wet soil
// and walking parties line up. Restarting uses the same day and inherited grove.
function road(day) {
  if (!day) return { pines: SHADOWS, springs: SPRINGS, travellers: WALKERS };
  const r = createRngToolkit('apex-drift/day/' + day);
  const pines = SHADOWS.map(([x]) => {
    const left = x + r.range(-2.35, 1.4);
    const bank = LAKES.find(lake => lake.start > x);
    return [left, Math.min(left + r.range(2.35, 4.5), (bank?.start ?? MARSH) - 1.6)];
  });
  const springs = SPRINGS.map(x => x + r.range(-3, 3));
  const wind = r.range(0, Math.PI * 2);
  const travellers = WALKERS.map(x => x + Math.sin(x * 0.144 + wind) * 3.3 + r.range(-.075, .075));
  return { pines, springs, travellers };
}

export function groveAt(origin, landing, rivers, enteredSun, springs = SPRINGS, travellers = WALKERS) {
  // The travellers and moist soil are visible *before* the throw. Avoid
  // rewarding sheer distance. A long toss can overshoot everyone.
  landing = clamp(landing, origin + 3, origin + THROW_RANGE);
  const nearest = Math.min(...springs.map(x => Math.abs(landing - x)));
  const moisture = clamp(1 - nearest / 4.1, 0, 1);
  const radius = 2.1 + moisture * 4.3 + rivers * 0.55 + Number(enteredSun) * 0.4;
  const saved = travellers.filter(x => Math.abs(landing - x) <= radius).length;
  return { landing, moisture, radius, saved, trees: 3 + Math.round(radius * 2.4) };
}

export class SunJourney {
  constructor({ day = 0, grove = null } = {}) {
    this.route = { day, grove };
    this.road = road(day);
    this.x = 0;
    this.time = 0;
    this.water = 100;
    this.rivers = LAKES.map(lake => ({ ...lake, left: lake.capacity }));
    this.phase = 'stand';
    this.phaseTime = 0;
    this.paces = [];
    this.enteredSun = false;
    this.caughtAt = -10;
    this.missedSun = false;
    this.aim = null;
    this.held = false;
    this.grove = null;
    this.events = [];
    this.breath = 0;
    this.status = '';
    this.until = 0;
  }

  // The sunset only extends a shadow. It cannot move the trunk or stack
  // several water discounts for the same footprint.
  shadeEnd(x, time = this.time) {
    return x + clamp(time / 33, 0, 1) * 1.4;
  }

  get oldShade() {
    const grove = this.route.grove;
    return grove && [grove.landing - grove.radius - 4, grove.landing + grove.radius];
  }

  shadeAt(x, time = this.time) {
    const grove = this.oldShade;
    if (grove && x >= grove[0] && x <= grove[1]) return '邓林';
    if (this.road.pines.some(([a, b]) => x >= a && x <= this.shadeEnd(b, time))) return '山阴';
    return '';
  }

  estimate(distance) {
    const duration = 0.35 + distance * 0.035 + this.exhaustion * 0.245;
    const shade = this.shadeAt(this.x + distance, this.time + duration);
    const cost = stepCost(this.x, distance, this.enteredSun, Boolean(shade));
    return { duration, shade, cost };
  }

  plant(landing) {
    return groveAt(this.x, landing, this.drinks, this.enteredSun, this.road.springs, this.road.travellers);
  }

  get river() {
    return this.rivers.find(lake => this.x >= lake.start && this.x <= lake.end && lake.left > 0);
  }

  get drinks() {
    return this.rivers.filter(river => river.left < river.capacity).length;
  }

  get sun() {
    return 36 + 1.9 * this.time;
  }

  get exhaustion() { return this.casting ? 0 : clamp(1 - this.water / 35, 0, 1); }
  get casting() { return ['last', 'throw', 'grow', 'end'].includes(this.phase); }
  get stranded() { return this.phase === 'stand' && !this.water && Boolean(this.river); }
  get canAim() { return this.phase === 'stand' || this.phase === 'last'; }
  get range() { return this.casting ? THROW_RANGE : MAX_STRIDE; }
  get min() { return this.casting ? 3 : MIN_STRIDE; }
  get target() { return this.x + (this.aim ?? (this.casting ? 10 : 7)); }
  get lit() { return !this.missedSun && !this.enteredSun; }
  get progress() { return clamp(this.phaseTime / (this.duration || 1), 0, 1); }
  get stage() {
    if (this.casting) return '弃杖化林';
    if (this.x > 108) return '北向大泽';
    if (this.x >= 62 || this.enteredSun || this.missedSun) return '饮于河渭';
    return '与日逐走';
  }

  notify(text, sound, seconds = 1.9) {
    this.status = text;
    this.until = this.time + seconds;
    if (sound) this.events.push(sound);
  }

  change(phase, duration = 0) {
    this.phase = phase;
    this.phaseTime = 0;
    this.duration = duration;
  }

  // Press and release, tap on the land or nudge the marker with arrow keys.
  beginAim(distance) {
    if (!this.canAim || this.held) return false;
    this.held = true;
    if (this.stranded) return true;
    this.charge = 0;
    this.sweep = distance == null;
    this.aim = clamp(distance ?? this.min, this.min, this.range);
    return true;
  }

  point(distance) {
    if (this.stranded || !this.canAim || !Number.isFinite(distance)) return;
    this.sweep = false;
    this.aim = clamp(distance, this.min, this.range);
  }

  cancel() {
    this.aim = null;
    this.held = false;
    this.sweep = false;
    if (this.phase === 'drink') this.change('stand');
  }

  release() {
    if (this.phase === 'drink') {
      this.held = false;
      return;
    }
    if (this.canAim && this.held) this.move(this.aim ?? this.min);
  }

  move(distance) {
    if (!this.canAim || !Number.isFinite(distance)) return false;
    if (this.stranded) {
      this.cancel();
      this.change('last');
      this.notify('水已尽，就在此处掷杖。', 'thirst');
      return true;
    }
    const d = clamp(distance, this.min, this.range);
    this.cancel();
    this.from = this.x;
    this.to = this.x + d;
    if (this.phase === 'last') {
      this.change('throw', 0.75 + d * 0.032);
      this.events.push('throw');
    } else {
      const { duration, shade, cost } = this.estimate(d);
      this.cost = cost;
      this.landingShade = shade;
      this.change('step', duration);
      this.events.push('stride');
    }
    return true;
  }

  drink() {
    if (this.phase !== 'stand' || !this.river || this.held) return false;
    this.drinking = this.river;
    this.change('drink');
    this.held = true;
    this.events.push('water');
    return true;
  }

  land() {
    const d = this.to - this.from;
    this.water = Math.max(0, this.water - this.cost);
    this.x = this.to;
    this.paces.push({ x: this.x, distance: d, shaded: Boolean(this.landingShade) });
    this.change('stand');
    this.events.push('land');
    if (this.lit && this.x >= this.sun && this.x <= 62) {
      this.enteredSun = true;
      this.caughtAt = this.time;
      this.notify('追入日光，渴意骤起。前面是河。', 'sun');
    } else if (this.lit && (this.x >= 62 || this.sun > 62)) {
      this.missedSun = true;
      this.notify('日已西沉，先去河边饮水。', 'dusk');
    } else if (this.from <= 108 && this.x > 108) {
      this.notify('河渭不足。向北，去大泽。', 'north', 2.5);
    } else if (this.landingShade) {
      this.notify(this.landingShade === '邓林' ? '上一趟的邓林，为你省了三成水。' : '落在山阴，省了三成水。', '', 1.35);
    } else if (d > 10 && this.x < 26) {
      this.notify('步子越大，口渴越快。', '', 1.1);
    }
    if (this.river) {
      this.notify(`脚下是${this.river.name}，俯身饮水。`, 'bank');
    } else if (this.water <= 0) {
      this.change('last');
      this.notify('未至大泽，力竭。将杖掷向湿土。', 'thirst');
    }
  }

  tick(dt) {
    if (this.phase === 'end') return;
    this.phaseTime += dt;
    // Time and thirst don't punish someone for reading the opening instructions.
    if (this.paces.length || this.phase === 'step') this.time += dt;
    if (this.phase === 'step' && this.exhaustion > 0) {
      this.breath += dt * (1 + this.exhaustion);
      if (this.breath >= 1) {
        this.events.push('breath');
        this.breath -= 1;
      }
    }
    if (this.canAim && this.held && this.sweep) {
      this.charge += dt / (this.casting ? 1.55 : 0.88);
      this.aim = lerp(this.min, this.range, 1 - Math.abs(this.charge % 2 - 1));
    }
    switch (this.phase) {
      case 'step': {
        const t = this.progress;
        this.x = lerp(this.from, this.to, t * t * (3 - 2 * t));
        if (t >= 1) this.land();
        break;
      }
      case 'drink': {
        if (this.phaseTime < 0.26) break;
        const amount = Math.min(this.drinking.left, dt * 22);
        this.drinking.left -= amount;
        this.water = Math.min(100, this.water + amount);
        if (!this.drinking.left || (!this.held && this.phaseTime > 0.65)) {
          this.held = false;
          this.change('stand');
          this.notify(this.drinking.left ? '还能再饮。' : `${this.drinking.name}水已尽，仍觉口渴。`, 'gulp');
        }
        break;
      }
      case 'throw':
        if (this.progress >= 1) {
          this.grove = this.plant(this.to);
          this.change('grow', 3.1);
          this.events.push('grow');
        }
        break;
      case 'grow':
        if (this.progress >= 1) this.change('end');
        break;
    }
  }
}
