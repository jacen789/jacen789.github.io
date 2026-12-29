import { HERO_ROSTER, WORLD_H, WORLD_W } from './constants.js';

// Only an explicit spectator start grants this local, one-way capability.
// The combat simulation never consults it for sight, targeting or decisions.
export function audience(world) {
  return world.cinema && world.aiEnabled && !world.duelMode && !world.practice
    ? world.cinema : null;
}

export const OPENING = 2.75;
export const HIGHLIGHT = .45;
export const CURTAIN = 2;
const HOLD = 4;
const SHOT = 1.15;
const nearby = (a, b, r) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= r * r;
const label = unit => HERO_ROSTER[unit.heroIdx]?.name || '异兽';
export const ease = u => u * u * (3 - 2 * u);

function shot(x, y, zoom = 1) {
  return { x, y, zoom, score: -1 };
}

// Sample small neighbourhoods around actual participants. A clump leaving
// the fountain must never outscore two enemies about to meet.
function evaluate(world, center, out, film) {
  let n = 0, x = 0, y = 0, rivals = 0, peril = 0, cast = 0, fighting = 0;
  for (const m of world.mechs) {
    if (m.dead || !nearby(center, m, 510)) continue;
    n++;
    x += m.x;
    y += m.y;
    if (m.team !== center.team) rivals++;
    if (m.hp < m.maxHp * .28) peril++;
    if (m.combatDelay > 0) fighting++;
    if (film.casts.get(m.id)?.until > world.simTime) cast++;
  }
  let score = rivals ? 18 + n * 5 + fighting * 2 + Math.min(2, peril) * 10 + cast * 12
    : center === world.getLocalMech() ? 4 : 1;
  let focus = null, wide = false;
  for (const camp of world.neutrals) {
    if (!camp.isBoss || !camp.alive || !nearby(center, camp, 445)) continue;
    if (camp.hp < camp.maxHp || rivals) {
      score += 30 + (camp.hp < camp.maxHp * .35 ? 26 : 0) + (rivals ? 12 : 0);
      focus = camp;
      wide = true;
      break;
    }
  }
  for (const s of world.structures) {
    if (s.destroyed || s.team === center.team || !nearby(center, s, 405)) continue;
    if (s.kind !== 'base' && s.role !== 'high') continue;
    score += (s.kind === 'base' ? 42 : 22) + (s.hp < s.maxHp * .4 ? 18 : 0);
    focus = s;
    break;
  }
  if (film.event && nearby(center, film.event, 440)) {
    score += film.event.weight;
    focus = film.event;
  }
  if (score <= out.score) return;
  out.x = x / n;
  out.y = y / n;
  if (focus) {
    out.x += (focus.x - out.x) * .38;
    out.y += (focus.y - out.y) * .38;
  }
  out.score = score;
  out.zoom = wide || (n >= 5 && rivals) ? .82 : n > 3 ? .91 : rivals || cast ? 1.12 : 1;
}

export class Director {
  constructor(pilot, reduced) {
    this.pure = this.automatic = true;
    this.rate = 1;
    this.clock = this.cooldown = this.slow = this.scan = 0;
    this.intro = reduced ? 0 : OPENING;
    this.reduced = reduced;
    this.caption = '';
    this.casts = new Map();
    this.current = shot(pilot.x, pilot.y);
    this.held = this.fly = 0;
    this.from = shot(WORLD_W * .5, WORLD_H * .5, .65);
    this.here = shot(0, 0);
    this.there = shot(0, 0);
  }

  // One ledger per committed ultimate. Several pulses, pellets or
  // delayed landings on the same enemy still count as just one hit.
  cast(caster, time) {
    this.casts.set(caster.id, { until: time + 1.45, victims: new Set() });
    this.scan = 0;
  }

  hit(id, enemy, damage) {
    const cast = this.casts.get(id);
    if (!cast || !damage || cast.victims.size >= 3) return;
    cast.victims.add(enemy.id);
    if (cast.victims.size === 3) this.mark(enemy, '', 36, true);
  }

  defeat(killer, victim, badge) {
    if (!badge || badge === 'double') return;
    const line = badge === 'first' ? '初战告捷' : badge === 'shutdown' ? '连胜至此而止'
      : ({ triple: '一战破三敌', quad: '一战破四敌', penta: '一战破五敌' })[badge];
    if (line) this.mark(victim || killer, label(killer) + ' · ' + line, 35, badge !== 'first');
  }

  mark(at, line, weight, highlight = false) {
    if (!this.event || this.event.weight <= weight) {
      this.event = { x: at.x, y: at.y, weight, expires: this.clock + 2 };
      this.scan = 0;
    }
    if (line && (!this.caption || this.priority <= weight || this.ends - this.clock < 1)) {
      this.caption = line;
      this.ends = this.clock + 3;
      this.priority = weight;
    }
    if (highlight && !this.reduced && !this.intro && this.cooldown <= this.clock) {
      this.slow = HIGHLIGHT;
      this.cooldown = this.clock + 12;
    }
  }

  select(world) {
    const { here, there, current } = this;
    here.score = there.score = -1;
    for (const m of world.mechs) {
      if (!m.dead) evaluate(world, m, nearby(m, current, 580) ? here : there, this);
    }
    if (this.held >= HOLD && there.score > 0 &&
        (here.score < 0 || there.score > here.score * 1.18 + 5)) {
      // A moving subject can lead the actual lens by a few strides.
      // A cut must start at the last frame, not at the subject's feet.
      this.from.x = world._camPeek?.followX ?? world.camX;
      this.from.y = world._camPeek?.followY ?? world.camY;
      this.from.zoom = world.camZoom;
      this.fly = this.reduced ? 0 : SHOT;
      this.held = 0;
      Object.assign(current, there);
      return;
    }
    if (here.score >= 0) Object.assign(current, here);
  }

  tick(world, dt, reduced) {
    this.reduced = reduced;
    this.clock += dt;
    this.slow = reduced ? 0 : Math.max(0, this.slow - dt);
    this.intro = reduced ? 0 : Math.max(0, this.intro - dt);
    if (this.clock >= this.ends) this.caption = '';
    if (this.event?.expires <= this.clock) this.event = null;
    if (!this.automatic) return;
    this.held += dt;
    this.fly = reduced ? 0 : Math.max(0, this.fly - dt);
    this.scan -= dt;
    if (this.scan <= 0) {
      this.select(world);
      this.scan = .2;
    }
  }

  // Blend against a moving destination so a chase can continue during
  // the crane shot. Interpolate local changes independently of frame rate.
  frame(world, dt) {
    const { current, intro, fly, from } = this;
    const move = intro || fly;
    const t = move ? ease(1 - move / (intro ? OPENING : SHOT)) : 1;
    const x = move ? from.x : world._camPeek?.followX ?? world.camX;
    const y = move ? from.y : world._camPeek?.followY ?? world.camY;
    const z = move ? from.zoom : world.camZoom;
    const outside = (current.x - x) ** 2 + (current.y - y) ** 2 > 145 ** 2;
    const pan = move ? t : this.reduced ? Number(outside) : 1 - Math.exp(-dt * 6);
    const zoom = move ? t : 1 - Math.exp(-dt * 3);
    this.x = x + (current.x - x) * pan;
    this.y = y + (current.y - y) * pan;
    this.zoom = this.reduced ? 1 : z + (current.zoom + .08 * this.slow / HIGHLIGHT - z) * zoom;
  }
}
