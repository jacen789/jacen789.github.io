import { TURNS } from './field-cues.js';
import { fieldFeat } from './field-feats.js';
import { hiddenFrom } from './observations.js';
import { currentStride, soilSlip } from './water-surface.js';
import { GROUND_SCALE } from './valley.js';
import { CANVAS_H, CANVAS_W, HERO_ROSTER, WORLD_H, WORLD_W } from './constants.js';
import { converging, cutaway, ease, engagesGate, frameGroup, pairedZoom, quiet, scenicFrame, trackScenery } from './valley-shots.js';

export { ease };

// Only a local match started as a screening can enter or resume the theater.
// The combat simulation never consults it for sight, targeting or decisions.
export function audience(world) {
  return world.cinema && world.aiEnabled && !world.duelMode && !world.practice
    ? world.cinema : null;
}

// Only the roaming director gets the full field. Following a beast borrows
// its team's eyes and orientation, without moving the actual control seat.
export function directorView(world) {
  const film = audience(world);
  return film?.automatic ? film : null;
}

export function screenSubject(world, pilot = world.getLocalMech?.()) {
  if (world.reportSubject && world.state === 'gameover') return world.reportSubject;
  if (world._camAlly != null && audience(world)?.automatic === false) {
    for (const actor of world.mechs) if (actor.heroIdx === world._camAlly) return actor;
  }
  return pilot;
}

// Match a presentation event to the same actor without scanning the roster.
// A death camera or ordinary autopilot cannot read another seat's inputs.
export function watchingActor(world, actor) {
  return world._camAlly != null && audience(world)?.automatic === false
    ? actor.heroIdx === world._camAlly : actor.id === world.localMechId;
}

// Test at the event origin, before a dash, a knockback or death moves it.
export function heardInTheater(world, actor) {
  const film = audience(world);
  if (!film || film.automatic) return Boolean(film);
  const subject = screenSubject(world);
  return !!subject && !hiddenFrom(world, actor, subject.team);
}

// Use the displayed frame instead of the destination of a crane shot.
// Leave room for the bars, the nameplate and an animal's lifted head.
export function inShot(world, at) {
  const scale = world.camZoom || 1;
  return Math.abs(at.x - world.camX) * scale < (world._viewLogicalW || CANVAS_W) * .45 &&
    Math.abs(at.y - world.camY) * scale * GROUND_SCALE < (world._viewLogicalH || CANVAS_H) * .34;
}

export const OPENING = 2.75;
export const HIGHLIGHT = .45;
const INSERT = 1.8;
export const CURTAIN = 2;
const HOLD = 4;
const SHOT = 1.15;
const CHASE_RANGE = 740;
const nearby = (a, b, r) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= r * r;
const label = unit => HERO_ROSTER[unit.heroIdx]?.name || '异兽';
const landscape = new Set(['pulse', 'flood', 'stone', 'frost', 'blaze', 'drought']);

function shot(x, y, zoom = 1) {
  return { x, y, zoom, score: -1 };
}

// Sample small neighbourhoods around actual participants. A clump leaving
// the fountain must never outscore two enemies about to meet.
export function rateClash(world, center, out, film, impact = 0, cameraTeam = null) {
  const live = cameraTeam != null;
  const here = live && out === film.here;
  const since = world.simTime - 1.8;
  let partner, closing = false;
  let trading = false, approach = false, standing = false, opposed = false;
  let n = 0, x = 0, y = 0, rivals = 0, peril = 0, cast = 0, fighting = 0;
  for (const m of world.mechs) {
    if (m.dead) continue;
    const close = nearby(center, m, 510);
    if (live && m.team !== center.team && nearby(center, m, 1260)) {
      const hit = center._recentDamagers?.get(m.id) >= since || m._recentDamagers?.get(center.id) >= since;
      const meeting = converging(center, m, Math.min(3, 2.4 * film.rate));
      if (!close && !meeting && !(here && hit && nearby(center, m, CHASE_RANGE))) continue;
      trading ||= hit;
      approach ||= meeting;
    } else if (!close) continue;
    n++;
    x += m.x;
    y += m.y;
    if (m.team !== center.team) {
      partner = m;
      if ((m.x - center.x) * center.dirX + (m.y - center.y) * center.dirY > 0) closing = true;
      rivals++;
    }
    if (m.hp < m.maxHp * .28) peril++;
    else if (close && m.team === center.team) standing = true;
    else if (close) opposed = true;
    if (m.combatDelay > 0) fighting++;
    if (film ? film.casts.get(m.id)?.until > world.simTime : m.castAnimTimer > 0) cast++;
  }
  let score = rivals ? 18 + n * 5 + fighting * 2 + Math.min(2, peril) * 10 + cast * 12
    : film && center === world.getLocalMech?.() ? 4 : 1;
  // The spectator alone may anticipate a meeting behind cover.
  // A clump or stream without an approaching rival is not a story.
  if (film && rivals && center.lastSpeed > 0) {
    if (currentStride(world, center, center.dirX, center.dirY) > 1.12) score += 9;
    else if (closing && Math.abs(soilSlip(world, center)) > .5) score += 6;
    else if (closing && world.isMechInBush?.(center) && world.isMechStealthedFrom?.(center, partner.team)) score += 8;
  }
  score += impact;
  // Only the live director can reframe a shot. A recording continues
  // to judge witnessed impacts, never a distant hunter's activity.
  let focus = null, wide = false, hunt = null;
  for (const camp of world.neutrals) {
    if (!camp.alive || camp.obscured) continue;
    if (!camp.isBoss) {
      if (live && !rivals && camp.aggroTargetId === center.id && !camp.parentId && !camp.returning &&
          (camp.strike || camp.hp < camp.maxHp) && nearby(center, camp, 445)) hunt = camp;
      continue;
    }
    if (!nearby(center, camp, 445)) continue;
    if (live && (camp.returning || (!camp.aggroTargetId && !camp.strike))) continue;
    if (camp.hp < camp.maxHp || rivals) {
      score += 30 + (camp.hp < camp.maxHp * .35 ? 26 : 0) + (rivals ? 12 : 0);
      focus = camp;
      wide = true;
      break;
    }
  }
  // The grain and the high gate can both be in reach. Frame the
  // structure taking hits before a lock or a nearby defensive line.
  let gate;
  for (const s of world.structures) {
    if (s.destroyed || s.obscured || s.team === center.team) continue;
    if (live && engagesGate(s, center)) {
      gate = s;
      if (s.underAttackCd > 0) break;
    } else if (!gate && (!live || rivals) && (s.kind === 'base' || s.role === 'high') && nearby(center, s, 405)) {
      gate = s;
      if (!live) break;
    }
  }
  if (gate) {
    score += gate.kind === 'base' ? 42 : gate.role === 'high' ? 22 : 16;
    if (gate.hp < gate.maxHp * .4) score += 18;
    focus = gate;
  }
  if (hunt && !focus) {
    focus = hunt;
    score += 10;
  }
  const objective = live && focus;
  // A wave still tapping a tower after the defenders fell is a poor
  // arrival. Return only for a new exchange or a real finishing push.
  if (live && !here && !rivals && !wide && gate?.kind !== 'base') {
    if (gate && !(gate.underAttackCd > 0)) return;
    if (film.offscreen && nearby(center, film.offscreen, 530)) return;
  }
  if (film?.event && (!live || rivals || objective) && nearby(center, film.event, 440)) {
    score += film.event.weight;
    if (!objective) focus = film.event;
  }
  if (live && rivals) {
    // A low bar is a reason to stay, but a poor destination for a pan.
    if (here) {
      if (trading) score += 45;
      if (trading && center.id === film.current.lead) score += 35;
      if (trading && center.id === film.survivor && film.clock < film.survivorUntil) score += 40;
    } else {
      // Reinforcements still a valley away can't sustain a dying duel.
      if (peril && (trading || fighting) && !(standing && opposed) && gate?.kind !== 'base') return;
      if (approach && !trading) score += 36;
      if (peril) score -= Math.min(2, peril) * 20;
    }
  }
  if (score <= out.score) return;
  if (live) {
    out.objectiveId = objective?.id ?? null;
    out.lead = center.id;
    out.trading = trading;
    out.rivals = rivals;
    out.approach = approach || (rivals > 0 && cast > 0);
    out.hunting = !!hunt && hunt === objective;
    out.siege = gate?.kind === 'base' && gate.underAttackCd > 0;
    out.finishing = (out.siege && gate.hp < gate.maxHp * .8) || (focus?.isBoss && focus.hp < focus.maxHp * .25);
  }
  out.x = x / n;
  out.y = y / n;
  if (n === 2 && partner && !wide && !objective && film?.pure !== false) {
    out.zoom = pairedZoom(world, center, partner);
    out.score = score;
    return;
  }
  if (focus && !objective) {
    out.x += (focus.x - out.x) * .38;
    out.y += (focus.y - out.y) * .38;
  }
  out.score = score;
  out.zoom = wide || (n >= 5 && rivals) ? .82 : n > 3 ? .91 : rivals || cast ? 1.12 : 1;
  if (objective || (live && rivals && n > 2)) frameGroup(world, out, cameraTeam, center, objective, CHASE_RANGE);
}

export class Director {
  constructor(pilot, reduced) {
    this.pure = this.automatic = true;
    // A screening has ten distinct heroes. Remember the last manual cut
    // independently of the travelling camera and the transferable pilot seat.
    this.followHero = pilot.heroIdx;
    this.rate = 1;
    this.clock = this.cooldown = this.slow = this.scan = 0;
    this.intro = reduced ? 0 : OPENING;
    this.reduced = reduced;
    this.caption = this.title = '';
    this.scenery = this.waking = this.accent = null;
    this.nextView = this.nextTurn = 0;
    this.flight = SHOT;
    this.casts = new Map();
    this.current = shot(pilot.x, pilot.y);
    this.held = this.fly = 0;
    this.stayUntil = this.exchangeUntil = 0;
    this.from = shot(WORLD_W * .5, WORLD_H * .5, .65);
    this.here = shot(0, 0);
    this.there = shot(0, 0);
  }

  cut() {
    this.slow = this.fly = 0;
    this.stayUntil = this.exchangeUntil = 0;
    this.lens = this.offscreen = this.feat = this.pendingFeat = this.insert = this.snap = null;
    this.current.lead = this.current.objectiveId = this.survivor = null;
    this.current.trading = false;
    this.casts.clear();
    this.scenery = this.accent = this.event = this.turn = this.waking = null;
    this.caption = this.title = '';
  }

  // One ledger per committed ultimate. Several pulses, pellets or
  // delayed landings on the same enemy still count as just one hit.
  cast(caster, time) {
    if (!this.automatic) return;
    if (this.pure && !this.reduced) {
      let clash = landscape.has(caster.ownSkill);
      if (!clash) for (const other of this.casts.values()) {
        if (other.team !== caster.team && time - other.at <= .3 && nearby(caster, other, 590)) {
          clash = true;
          break;
        }
      }
      if (clash) this.accent = { x: caster.x, y: caster.y, at: this.clock };
    }
    this.casts.set(caster.id, {
      at: time, until: time + 1.45, team: caster.team, x: caster.x, y: caster.y, victims: new Set(),
    });
    this.scan = 0;
  }

  hit(id, enemy, damage) {
    const cast = this.casts.get(id);
    if (!cast || !damage || cast.victims.size >= 3) return;
    cast.victims.add(enemy.id);
    if (cast.victims.size === 3) this.mark(enemy, '', 36, true);
  }

  witness(actor, event, point, ground, first) {
    if (!this.automatic || this.intro || !this.lens || this.pendingFeat) return;
    const key = fieldFeat(event, ground);
    if (!key) return;
    const remote = !inShot(this.lens, actor) || !inShot(this.lens, point);
    if (remote && !first) return;
    this.pendingFeat = { actor, key, event, remote, x: point.x, y: point.y };
  }

  // Cut on contact, never pan to an empty patch of ground afterwards.
  // While a different fight is in progress keep its exact frame and
  // clock. A quiet camera can instead stay with the new protagonist.
  spotlight(world, feat) {
    const { actor } = feat;
    if (feat.remote) {
      if (this.turn && nearby(this.turn, feat, 440)) this.turn = null;
      feat.zoom = this.reduced ? 1 : Math.min(1.32, pairedZoom(world, actor, feat));
      feat.x = (actor.x + feat.x) / 2;
      feat.y = (actor.y + feat.y) / 2;
      // A streak already has a result. Always come back instead of
      // lingering on the fallen target or chasing its respawn.
      if (feat.streak || this.clock < this.exchangeUntil || this.clock < this.stayUntil || this.caption || this.current.trading) {
        feat.time = 0;
        this.insert = feat;
        return;
      }
      this.scenery = null;
      this.fly = this.held = 0;
      this.scan = .3;
      Object.assign(this.current, shot(feat.x, feat.y, feat.zoom), { objectiveId: null, trading: false });
      this.snap = this.current;
    }
    this.current.lead = actor.id;
    this.stayUntil = Math.max(this.stayUntil, this.clock + 1.8);
  }

  observe(event, world) {
    if (!this.pure || !this.automatic || this.intro) return;
    // Small precursors help choose a subject. Save captions for an
    // actual turn of fortune; they never compete with the battle HUD.
    const kind = event.turn ?? event.kind;
    const turn = TURNS[kind];
    if (!turn?.line) {
      if (kind === 'conceal' || kind === 'awaken' || kind === 'trample' || kind === 'cinder' ||
          kind === 'slide' || (kind === 'transfer' && event.strength >= 60)) {
        this.mark(event, '', kind === 'transfer' || kind === 'awaken' ? 26 : 16);
      }
      return;
    }
    if (this.clock < this.nextTurn) return;
    const { line } = turn;
    const highlight = kind === 'reversal' || kind === 'ram' || kind === 'unbrace';
    const weight = turn.weight >= 85 ? 41 : 39;
    if (this.event?.weight > weight) return;
    this.mark(event, '', weight);
    // Copy the position. The physics ring can be reused before the
    // camera arrives. Drop the line altogether if the shot stays away.
    this.turn = { x: event.x, y: event.y, line, weight, highlight, until: this.clock + 1.45 };
    this.showTurn(world);
  }

  showTurn(world) {
    const turn = this.turn;
    if (!turn) return;
    if (this.clock > turn.until || !this.pure || !this.automatic) {
      this.turn = null;
      return;
    }
    if (!inShot(world, turn) || (this.caption && this.priority > turn.weight && this.ends - this.clock >= 1)) return;
    this.turn = null;
    // Let the reaction finish. A remote clash must not pull the
    // camera away while the field is still showing what changed.
    this.stayUntil = Math.max(this.stayUntil, this.clock + 1.6);
    this.nextTurn = this.clock + 12;
    this.mark(turn, turn.line, turn.weight, turn.highlight && turn.until - this.clock >= 1.2);
  }

  defeat(killer, victim, badge, newBest = 0) {
    if (!this.automatic) return;
    const at = victim || killer;
    if (this.lens && !inShot(this.lens, at)) {
      this.offscreen = { x: at.x, y: at.y, until: this.clock + 2 };
      if (!this.intro && !this.pendingFeat && (newBest === 3 || newBest === 5)) {
        this.pendingFeat = { actor: killer, streak: newBest, remote: true, x: at.x, y: at.y };
      }
      return;
    }
    this.stayUntil = Math.max(this.stayUntil, this.clock + .9);
    this.survivor = killer?.id;
    this.survivorUntil = this.clock + 4;
    if (!badge || badge === 'double') return;
    const line = badge === 'first' ? '初战告捷' : badge === 'shutdown' ? '连胜至此而止'
      : ({ triple: '一战破三敌', quad: '一战破四敌', penta: '一战破五敌' })[badge];
    if (line) this.mark(at, label(killer) + ' · ' + line, 35, badge !== 'first',
      badge === 'triple' || badge === 'penta' ? label(killer) + '·' + line : '');
  }

  awaken(camp) {
    if (!this.automatic) return;
    const visible = this.lens && !this.fly && this.clock >= this.exchangeUntil && inShot(this.lens, camp);
    this.waking = visible ? null : camp;
    if (!this.lens || visible) this.announceBoss(camp);
    this.scan = 0;
  }

  announceBoss(camp) {
    const dragon = camp.kind === 'tyrant';
    this.mark(camp, dragon ? '烛龙睁目 · 昆仑生明' : '穷奇出山 · 百兽避野', 25, false,
      dragon ? '烛龙·视昼' : '穷奇出山');
  }

  mark(at, line, weight, highlight = false, title = '') {
    if (!this.automatic) return;
    if ((line || highlight) && this.lens && !inShot(this.lens, at)) return;
    if (!this.event || this.event.weight <= weight) {
      this.event = { x: at.x, y: at.y, weight, expires: this.clock + 2 };
      this.scan = 0;
    }
    if (line && (!this.caption || this.priority <= weight || this.ends - this.clock < 1)) {
      this.caption = line;
      this.title = title;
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
    const team = world.getLocalMech().team;
    here.score = there.score = -1;
    for (const m of world.mechs) {
      if (!m.dead) rateClash(world, m, nearby(m, current, 580) ? here : there, this, 0, team);
    }
    // A single sidestep or a short gap between hits isn't a disengage.
    const active = here.score >= 0;
    if (active && (here.trading || here.approach || here.siege || here.finishing)) this.exchangeUntil = this.clock + .65;
    const busy = this.clock < this.exchangeUntil;
    const finish = there.siege && (!busy || there.finishing) && !(active && here.siege);
    const better = !active || there.score > here.score * 1.18 + 5;
    const staying = this.clock < this.stayUntil;
    if (this.held >= HOLD && !staying && there.score > 0 && (finish || (!busy && better)) &&
        (!there.hunting || quiet(world, HOLD * this.rate))) {
      // A moving subject can lead the actual lens by a few strides.
      // A cut must start at the last frame, not at the subject's feet.
      this.from.x = world._camPeek?.followX ?? world.camX;
      this.from.y = world._camPeek?.followY ?? world.camY;
      this.from.zoom = world.camZoom;
      this.caption = this.title = '';
      this.feat = null;
      this.exchangeUntil = 0;
      this.flight = there.rivals ? (there.trading ? .74 : .98) / Math.max(1, Math.sqrt(this.rate)) : SHOT;
      this.fly = this.reduced ? 0 : this.flight;
      this.held = 0;
      Object.assign(current, there);
      return;
    }
    if (active && (!(staying || busy) || here.rivals || here.siege || here.finishing)) Object.assign(current, here);
  }

  tick(world, dt, reduced) {
    this.reduced = reduced;
    this.feat = this.pendingFeat;
    this.pendingFeat = null;
    if (this.insert) {
      this.insert.time += dt;
      if (this.insert.time >= INSERT || world._camPeek?.active) {
        this.insert = null;
        this.snap = { x: this.lens.camX, y: this.lens.camY, zoom: this.lens.camZoom };
      }
      return;
    }
    if (this.feat && this.automatic && !world._camPeek?.active) {
      this.spotlight(world, this.feat);
      if (this.insert || this.snap) return;
    }
    this.clock += dt;
    this.slow = reduced ? 0 : Math.max(0, this.slow - dt);
    this.intro = reduced ? 0 : Math.max(0, this.intro - dt);
    if (this.clock >= this.ends) this.caption = this.title = '';
    if (reduced || this.clock - this.accent?.at >= .3) this.accent = null;
    if (this.event?.expires <= this.clock) this.event = null;
    if (this.offscreen?.until <= this.clock) this.offscreen = null;
    if (this.turn) this.showTurn(world);
    if (!this.automatic) {
      this.scenery = this.waking = null;
      return;
    }
    const returning = !!this.scenery;
    if (trackScenery(this, world, dt)) {
      const boss = this.scenery.boss;
      if (boss && inShot(world, boss)) {
        this.announceBoss(boss);
        this.scenery.boss = null;
      }
      return;
    }
    this.held += dt;
    this.fly = reduced ? 0 : Math.max(0, this.fly - dt);
    this.scan -= dt;
    if (this.scan <= 0) {
      if (returning) this.caption = this.title = '';
      if (!returning) cutaway(this, world);
      if (!this.scenery) this.select(world);
      if (returning && !reduced) {
        this.from.x = world.camX;
        this.from.y = world.camY;
        this.from.zoom = world.camZoom;
        this.fly = this.flight = .68;
        this.held = 0;
      }
      this.scan = .2;
    }
  }

  // Events arrive between frames. Use the last projected image, including
  // the clamp at the edge of the valley, never the destination of a pan.
  rememberFrame(world) {
    if (this.insert) return;
    const lens = this.lens ??= {};
    lens.camX = world.camX;
    lens.camY = world.camY;
    lens.camZoom = world.camZoom;
    lens._viewLogicalW = world._viewLogicalW;
    lens._viewLogicalH = world._viewLogicalH;
  }

  // Blend against a moving destination so a chase can continue during
  // the crane shot. Interpolate local changes independently of frame rate.
  frame(world, dt) {
    if (this.insert || this.snap) {
      const shot = this.insert || this.snap;
      this.x = shot.x;
      this.y = shot.y;
      this.zoom = this.insert && !this.reduced ? shot.zoom * (.92 + .08 * ease(shot.time / INSERT)) : shot.zoom;
      this.snap = null;
      return;
    }
    if (this.scenery) return scenicFrame(this);
    const { current, intro, fly, from } = this;
    const move = intro || fly;
    const t = move ? ease(1 - move / (intro ? OPENING : this.flight)) : 1;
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
