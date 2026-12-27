import { FIELD_RATE, fieldSamples } from './field-samples.js';
import { riverBend, riverWidth, WORLD_H, WORLD_W } from '../core/constants.js';
import { isAirborne } from '../core/beast-motion.js';
import { clamp, lineBlockedByWalls } from '../core/math.js';
import { hiddenFrom } from '../core/team-sight.js';
import { isOnWater, viewSign } from '../core/valley.js';

// No remote actor or camera data enters the continuous soundscape.
export function fieldMix(world, me) {
  const u = (me.x + me.y - (WORLD_W + WORLD_H) / 2) * Math.SQRT1_2;
  const shore = Math.abs((me.y - me.x) * Math.SQRT1_2 - riverBend(u)) - riverWidth(u);
  const rain = world.weather?.rain || 0;
  const night = world.weather?.night || 0;
  let insects = 0;
  if (night && rain < 1) {
    for (const b of world.bushes || []) {
      const gap = Math.hypot(b.x - me.x, b.y - me.y) - b.r;
      insects = Math.max(insects, 1 - Math.max(0, gap) / 244);
    }
  }
  const quiet = me.combatDelay > 0 || me.hp <= me.maxHp * .32 ? .33 : 1;
  return {
    rain: rain * .083 * quiet,
    river: clamp(1 - Math.max(0, shore) / 300, 0, 1) * .138 * quiet,
    reeds: insects * night * (1 - rain) * .09 * quiet,
  };
}

export function hearsCall(world, me, fish) {
  return fish.alive && !fish.obscured && fish.strike?.remaining >= .3 &&
    Math.hypot(fish.x - me.x, fish.y - me.y) <= 232 &&
    !lineBlockedByWalls(me.x, me.y, fish.x, fish.y, world.obstacles) &&
    world.hasSight(me.team, fish);
}

const layers = ['river', 'rain', 'reeds'];
const queue = ['bark', 'splash', 'hoof', ...layers];

// One hunter per team. The event can reach a guest a full leap
// ahead of the interpolated silhouette. Check sight of both.
function hearsHoof(world, me, wave) {
  return wave.hoof && wave.alpha >= .55 && Math.hypot(wave.x - me.x, wave.y - me.y) <= 280 &&
    !lineBlockedByWalls(me.x, me.y, wave.x, wave.y, world.obstacles) &&
    world.hasSight(me.team, wave) && world.mechs.some(u =>
      u.team === wave.hoof.team && u.ownSkill === 'hunt' &&
      !u.dead && !u.obscured && !hiddenFrom(world, u, me.team));
}

// The audio context belongs to the game. Buffer sources belong to this
// single listener and are discarded on pause, backgrounding or mute.
export class ValleySound {
  constructor(ctx, bus) {
    this.ctx = ctx;
    this.bus = bus;
    this.buffers = new Map();
    this.voices = new Map();
    this.calls = new WeakMap();
    this.listener = null;
    this.last = -Infinity;
    this.x = this.y = this.travel = this.step = 0;
  }

  prepare() {
    const kind = queue[this.buffers.size];
    if (!kind) return;
    // A cold synthesiser should not stall a gesture or an incoming hit.
    this.pending ??= fieldSamples(kind);
    const end = performance.now() + .9;
    do {
      const part = this.pending.next();
      if (!part.done) continue;
      const buffer = this.ctx.createBuffer(1, part.value.length, FIELD_RATE);
      buffer.getChannelData(0).set(part.value);
      this.buffers.set(kind, buffer);
      this.pending = null;
      return;
    } while (performance.now() < end);
  }

  release(kind, voice) {
    if (this.voices.get(kind) === voice) this.voices.delete(kind);
    voice.source.onended = null;
    voice.source.disconnect();
    voice.gain.disconnect();
    voice.pan?.disconnect();
  }

  play(kind, volume, loop, side = 0, speed = 1) {
    const buffer = this.buffers.get(kind);
    if (!buffer || this.voices.has(kind)) return;
    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    const pan = side && this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    source.buffer = buffer;
    source.loop = loop;
    source.playbackRate.value = speed;
    gain.gain.value = loop ? 0 : volume;
    source.connect(gain);
    if (pan) {
      pan.pan.value = side;
      gain.connect(pan);
      pan.connect(this.bus);
    } else gain.connect(this.bus);
    const voice = { source, gain, pan };
    source.onended = () => this.release(kind, voice);
    this.voices.set(kind, voice);
    source.start();
  }

  fade(kind, level) {
    if (level > .0002) this.play(kind, level, true);
    const voice = this.voices.get(kind);
    if (!voice) return;
    const now = this.ctx.currentTime;
    if (level <= .0002 && !voice.level && now - voice.changed > .45) {
      voice.source.stop();
      this.release(kind, voice);
      return;
    }
    if (level <= .0002) level = 0;
    if (level === voice.level) return;
    voice.level = level;
    voice.changed = now;
    voice.gain.gain.setTargetAtTime(level, now, level > 0 ? .14 : .06);
  }

  listen(world, heard) {
    const me = world?.getLocalMech();
    if (!me || me.dead || world.state !== 'playing') return this.stop();
    this.prepare();
    const now = world.simTime;
    if (this.listener !== me || now < this.last) {
      this.stop();
      this.listener = me;
      this.x = me.x;
      this.y = me.y;
    }
    for (const wave of world.shockwaves || []) {
      if (wave.style !== 'hunt_q' || heard.has(wave)) continue;
      heard.add(wave);
      if (hearsHoof(world, me, wave)) {
        const mine = me.ownSkill === 'hunt' && me.team === wave.hoof.team;
        this.play('hoof', .24, false, mine ? 0 : viewSign(me.team) * (wave.x - me.x) / 310);
      }
    }
    if (now - this.last < .044) return;
    const dt = now - this.last;
    this.last = now;
    const mix = fieldMix(world, me);
    for (const kind of layers) this.fade(kind, mix[kind]);

    const walked = Math.hypot(me.x - this.x, me.y - this.y);
    this.x = me.x;
    this.y = me.y;
    // No steps from a portal jump, drag, wing beat or shove.
    if (dt > .25 || walked > dt * 380 + 6 || me.pulsePushTime > 0 ||
        me.ghostTimer > 0 || isAirborne(me) || !isOnWater(world, me)) {
      this.travel = 0;
    } else {
      this.travel += walked;
      if (this.travel >= 55) {
        this.play('splash', me.combatDelay > 0 ? .049 : .113, false, 0, ++this.step % 2 ? 1.11 : .91);
        this.travel = 0;
      }
    }
    // Guest packets replace strike objects. Follow the falling timer,
    // including a brief loss of sight part way through one call.
    for (const fish of world.neutrals || []) {
      if (fish.kind !== 'heluo') continue;
      const left = fish.strike?.remaining || 0;
      const last = this.calls.get(fish) || 0;
      if (left > last + .24 && hearsCall(world, me, fish)) {
        const side = viewSign(me.team) * (fish.x - me.x) / 330;
        if (!this.buffers.has('bark')) continue;
        this.play('bark', .28, false, side);
      }
      if (left !== last) this.calls.set(fish, left);
    }
  }

  stop() {
    if (!this.listener && !this.voices.size) return;
    for (const [kind, voice] of this.voices) {
      voice.source.stop();
      this.release(kind, voice);
    }
    this.listener = null;
    this.last = -Infinity;
    this.travel = this.step = 0;
  }
}
