import { isOnWater } from '../core/valley.js';
import { practiceVariants } from './combo-variants.js';
import { castPracticeSkill } from './practice.js';
import { stepExample } from './lesson-scenes.js';
import { comboSteps } from './lesson-steps.js';
export { comboSteps, comboKeys } from './lesson-steps.js';

// Read only successful releases. A queued press may fire several ticks
// later or be cancelled. This observer must never decide when to cast.
export class ComboAttempt {
  constructor(world) {
    const { exchange } = world.practice;
    const skill = world.getLocalMech().ownSkill;
    this.steps = comboSteps(skill, exchange);
    this.variants = practiceVariants(skill, exchange, comboSteps(skill));
    this.index = 0;
    this.started = false;
  }

  record(world, pilot, slot) {
    if (pilot.id !== world.localMechId || world.practice.exchange.done) return;
    const { rival } = world.practice.exchange;
    const aimed = slot >= 0 && Number.isFinite(pilot.castAimAngle);
    const back = aimed && Math.cos(pilot.castAimAngle - Math.atan2(rival.y - pilot.y, rival.x - pilot.x)) < 0;
    this.variants?.record(slot, world.simTime, back, world.weather);
    const first = this.steps[0].slot === slot;
    if (this.index === this.steps.length && !first) return;
    this.started = true;
    if (slot !== this.steps[this.index]?.slot) this.index = 0;
    if (!this.index) {
      this.fan = this.jump = this.aimHint = null;
      if (!first) return;
      this.firstAt = world.simTime;
      this.echoes = world.practice.echoHits || 0;
    }
    const step = this.steps[this.index];
    if (step.back && !back) this.aimHint = step.key + ' 要背向对手';
    if (pilot.ownSkill === 'pulse' && slot === 1 && this.steps[this.index + 1]?.key === 'Q') {
      this.jump = pilot.landing;
      this.beforeJump = pilot.featHits || 0;
    }
    if (pilot.ownSkill === 'barrage' && slot === 0) {
      this.fan = world.barrageArrows.at(-1)?.volley;
      this.firedInAir = pilot.dashTimer > 0;
    }
    this.index++;
    this.lastAt = world.simTime;
  }
}

// Some finishers keep firing after the last key. Read the live casts and
// missiles, including the flight after the final salvo. The drum exercise
// instead stops at the first echo, while the water link is still visible.
function hasFollowThrough(world, pilot) {
  switch (pilot.ownSkill) {
    case 'barrage':
      return pilot.barrageTimer > 0 || world.barrageArrows.some(a => a.owner === pilot.id);
    case 'sniper':
      return pilot.sniperTimer > 0 || world.swoops.some(a => a.owner === pilot.id);
    case 'greed':
      return pilot.greedTimer > 0;
    case 'dance':
      return world.zones.some(z => z.caster === pilot && z.kind === 'dance');
    case 'drought':
      return world.zones.some(z => z.caster === pilot && z.sk?.id === 'drought' && z.beats < 2);
    default:
      return false;
  }
}

// Only the coach owns this clock. A slow screen, a long pause while reading
// or a tap on the wrong key must not cost the player an airborne cast.
const tick = 1 / 60;
export class ComboLesson {
  constructor(world, mode) {
    this.world = world;
    world.practice.coached = true;
    this.pilot = world.getLocalMech();
    this.round = world.practice.exchange;
    this.steps = comboSteps(this.pilot.ownSkill, this.round);
    this.mode = mode;
    this.index = 0;
    this.firstCastAt = null;
    this.lastCastAt = 0;
    // One moment to find the pilot after a reset. The first cast and
    // every subsequent cast still happen on the same simulation ticks.
    this.preview = mode === 'realtime' ? .75 : 0;
    this.remainder = 0;
    this.phase = 'moving';
    this.prepare();
  }

  get next() { return this.steps[this.index]; }
  get watching() { return this.mode === 'watch' || this.mode === 'realtime'; }

  prepare() {
    const { pilot, round, world, next } = this;
    const since = world.simTime - this.lastCastAt;
    const end = round.lesson?.stopAfter;
    const settled = !next && (end ? since >= end : since >= 1.6 && (since >= 6 || !hasFollowThrough(world, pilot)));
    if (pilot.dead || round.rival.dead || settled) {
      this.phase = 'finished';
      round.done = true;
      return;
    }
    if (!next) return;
    // If a rule changes (e.g. the expected projectile never appears), don't
    // wait forever or credit an action that could not be performed.
    if (since > 3) {
      this.phase = 'missed';
      round.done = true;
      return;
    }
    const cd = next.slot < 0 ? pilot.attackCd : pilot.skillCooldowns[next.slot];
    const delay = !round.lesson && this.pilot.ownSkill === 'hunt' && this.index === 1 && round.cover !== 'open'
      ? (round.cover === 'bank' ? .47 : .36) : next.after;
    if (since + 1e-8 < delay || cd > 0 || (next.ready && !next.ready(pilot, world))) return;
    this.phase = 'cue';
    if (this.mode !== 'realtime') this.remainder = 0;
    this.hold = this.index ? 1.08 : 1.55;
    this.wrong = false;
  }

  press(slot) {
    if (this.mode !== 'follow' || this.phase !== 'cue') return false;
    this.wrong = slot !== this.next.slot;
    return !this.wrong && this.cast();
  }

  get angle() { return this.next?.back ? (this.pilot.team ? 0 : Math.PI) : null; }

  cast() {
    const { world, pilot, next, round: { rival } } = this;
    // A projectile may hit or expire while waiting. Only credit the
    // exact opposing shot removed synchronously by this cast.
    const wave = pilot.ownSkill === 'frost' && next.key === 'E';
    const canClear = wave || (pilot.ownSkill === 'pulse' && next.key === 'Q');
    const arrow = canClear && world.barrageArrows.find(a => a.owner === rival.id);
    if (pilot.ownSkill === 'frost' && next.key === 'F') this.dryBeforeRain = !isOnWater(world, rival);
    const borrowedRain = wave && this.dryBeforeRain && isOnWater(world, rival);
    if (!castPracticeSkill(world, next.slot, this.angle, next.distance)) {
      this.phase = 'missed';
      this.round.done = true;
      return false;
    }
    if (arrow && !world.barrageArrows.includes(arrow)) this.intercepted = true;
    if (borrowedRain) this.rainPush = true;
    if (pilot.ownSkill === 'barrage' && next.slot === 0) {
      // This map belongs only to the fan that just left the wing.
      this.fan = this.world.barrageArrows.at(-1)?.volley;
    }
    this.firstCastAt ??= this.world.simTime;
    this.lastCastAt = this.world.simTime;
    this.phase = 'moving';
    this.index++;
    this.prepare();
    return true;
  }

  advance(dt) {
    if (this.round.done) return;
    const live = this.mode === 'realtime';
    if (this.phase === 'cue' && !live) {
      if (this.mode === 'watch' && (this.hold -= dt) <= 0) this.cast();
      return;
    }
    if (this.preview > 0) {
      const used = Math.min(this.preview, dt);
      this.preview -= used;
      dt -= used;
      if (this.preview > 0) return;
    }
    const waiting = !this.next && this.world.simTime - this.lastCastAt >= .55;
    this.remainder += dt * (live || waiting ? 1 : this.mode === 'watch' ? .55 : .82);
    while (!this.round.done) {
      if (this.phase === 'cue') {
        if (!live) break;
        this.cast();
        continue;
      }
      if (this.remainder + 1e-8 < tick) break;
      this.remainder -= tick;
      if (this.index) stepExample(this.world, this.pilot, this.round, this.world.simTime - this.lastCastAt);
      this.world.advanceFrame(tick);
      this.prepare();
    }
  }
}
