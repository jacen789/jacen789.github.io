import { halo, polygon } from './space.js';

const life = 7;
const kinds = new Map([
  ['blaze', 1], ['thunder', 1], ['pulse', 1], ['grit', 1],
  ['tide', 2], ['flood', 2], ['flood_e', 2], ['flood_q', 2], ['frost', 2], ['skip', 2],
  ['pinion', 3], ['plume', 3], ['quill', 3], ['talon', 3], ['wings', 3],
]);

// Bake all three marks onto the same small transparent strip.
let stamps;
function impressions() {
  if (stamps) return stamps;
  const page = document.createElement('canvas');
  page.width = 384;
  page.height = 96;
  const c = page.getContext('2d');
  halo(c, 64, 48, 62, 45, '#291608');
  halo(c, 192, 48, 62, 46, '#053346');
  for (let i = 0; i < 7; i++) {
    const x = 64 + Math.sin(i * 7) * 23, y = 19 + i * 9;
    polygon(c, [x - 23, y - 2, x + 15, y - 5, x + 23, y, x + 7, y + 3], '#30190bb0');
    polygon(c, [x + 108, y + 2, x + 149, y, x + 133, y + 3], '#a2dbd799');
  }
  // Split barbs and a soft shadow distinguish the broken feather from a missile.
  for (let i = 0; i < 3; i++) {
    c.save();
    c.translate(283 + i * 38, i === 1 ? 68 : 31);
    c.rotate(.36 - i * .9);
    halo(c, 0, 3, 25, 14, '#15222b');
    polygon(c, [-18, 0, -6, -7, 2, -6, -1, -1, 6, -6, 21, -4, 12, 2, 0, 5, -13, 3], '#d8bb87');
    polygon(c, [-23, 3, 16, -4, -8, 2], '#fff1c6');
    c.restore();
  }
  return stamps = page;
}

// A small visual history in projected map coordinates. No collision bodies,
// timers on the world, or references to heroes survive this paint.
export class BattleTraces {
  constructor() {
    this.marks = new Float32Array(16 * 5);
    this.reset();
  }

  reset() {
    this.count = this.head = this.sampleAt = 0;
  }

  add(wave, kind, now, heroes) {
    const data = this.marks;
    for (let j = 0; j < this.count * 5; j += 5) {
      if (data[j] === kind && now - data[j + 1] < 1.1 &&
          (wave.x - data[j + 2]) ** 2 + (wave.y - data[j + 3]) ** 2 < 76 ** 2) return;
    }
    let nearby = 0, teams = 0;
    for (let i = 0; i < heroes.length; i++) {
      const m = heroes[i];
      if ((m.x - wave.x) ** 2 + (m.y - wave.y) ** 2 > 390 ** 2) continue;
      nearby++;
      teams |= 1 << m.team;
    }
    if (nearby < 3 || teams !== 3) return;
    const j = this.head;
    data[j] = kind;
    data[j + 1] = now;
    data[j + 2] = wave.x;
    data[j + 3] = wave.y;
    data[j + 4] = (wave.x * .031 + wave.y * .012) % 3;
    this.head = (j + 5) % data.length;
    this.count = Math.min(this.count + 1, data.length / 5);
  }

  draw(ctx, view) {
    const { world, visible, inView } = view;
    if (view.highContrast || world.practice || (!view.cinema && !view.detail)) return;
    const now = world.simTime;
    if (now >= this.sampleAt && visible.length >= 3 && world.shockwaves?.length) {
      this.sampleAt = now + .1;
      for (let i = 0; i < world.shockwaves.length; i++) {
        const wave = world.shockwaves[i];
        const kind = kinds.get(wave.style);
        if (kind && inView(wave.x, wave.y, 90)) this.add(wave, kind, now, visible);
      }
    }
    const data = this.marks;
    if (!this.count || now - data[(this.head || data.length) - 4] > life) {
      this.count = this.head = 0;
      return;
    }
    for (let j = 0; j < this.count * 5; j += 5) {
      const age = now - data[j + 1], x = data[j + 2], y = data[j + 3];
      if (age >= life || age < 0 || !inView(x, y, 90)) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(data[j + 4]);
      ctx.globalAlpha *= Math.min(1, (life - age) / 3) * (view.cinema ? .41 : .2);
      ctx.drawImage(impressions(), (data[j] - 1) * 128, 0, 128, 96, -84, -50, 168, 100);
      ctx.restore();
    }
  }
}
