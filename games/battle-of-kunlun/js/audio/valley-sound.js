import { audience, screenSubject } from '../core/director.js';
import { FINAL_MARCH } from '../core/lanes.js';
import { rainfall, nightInsects, snowCover, valleyWind } from '../core/river-weather.js';
import { leafCover, THICKET } from '../core/reeds.js';
import { FIELD_RATE, fieldSamples } from './field-samples.js';
import { bedHeight, riverBend, riverWidth, WORLD_H, WORLD_W } from '../core/constants.js';
import { exposedReach } from '../core/river-current.js';
import { bedUnderfoot } from '../core/riverbed.js';
import { onScree } from '../core/landmarks.js';
import { isAirborne } from '../core/beast-motion.js';
import { clamp, lineBlockedByWalls } from '../core/math.js';
import { shareMoment } from '../core/wild-habits.js';
import { nestKeeper } from '../core/wild-strike.js';
import { hiddenFrom } from '../core/team-sight.js';
import { isOnWater, viewSign } from '../core/valley.js';

// The spectator's camera is not a body. Reuse a single listener across
// cuts and never convert the flight of the lens into footsteps.
export function listenPoint(world, pilot, ear) {
  if (!world || !pilot) return pilot;
  const full = audience(world);
  if (full && !full.automatic) return screenSubject(world, pilot);
  if (!full && !world.presentation && (world._camAlly == null || (!pilot.dead && (world.duelMode || !world.aiEnabled)))) return pilot;
  ear.team = pilot.team;
  ear.x = (full ? null : world._camPeek?.followX) ?? world.camX;
  ear.y = (full ? null : world._camPeek?.followY) ?? world.camY;
  ear.camera = true;
  ear.full = !!full || world.presentation === 'tour';
  return ear;
}

// In a player's view count only local allies in combat or an already
// visible boss. A hidden skirmish must not change the soundtrack.
export function scorePhase(world, me) {
  if (!world || !me || world.practice) return 0;
  if (world.simTime >= FINAL_MARCH) return 2;
  const full = me.full;
  // A close race can come before the seventh minute. Use the sustained
  // alarm, not individual hits, so a quiet interval can breathe again.
  if (world.structures) for (const s of world.structures) {
    if (s.kind !== 'base' || s.destroyed || !(s.underAttackCd > 0) ||
        (s.x - me.x) ** 2 + (s.y - me.y) ** 2 > 560 ** 2) continue;
    if (full || s.team === me.team || world.hasSight?.(me.team, s)) return 2;
  }
  let fighters = 0;
  if (world.mechs) for (const m of world.mechs) {
    if (m.dead || !(m.combatDelay > 0) || !full && m.team !== me.team) continue;
    if ((m.x - me.x) ** 2 + (m.y - me.y) ** 2 < 560 ** 2 && ++fighters >= (full ? 3 : 2)) return 1;
  }
  if (world.neutrals) for (const c of world.neutrals) {
    if (!c.alive || !c.isBoss || c.obscured || !(c.hp < c.maxHp)) continue;
    if ((c.x - me.x) ** 2 + (c.y - me.y) ** 2 < 630 ** 2 && (full || world.hasSight?.(me.team, c))) return 1;
  }
  return 0;
}

export function fieldMix(world, me) {
  const u = (me.x + me.y - (WORLD_W + WORLD_H) / 2) * Math.SQRT1_2;
  const silent = exposedReach(world.dryBanks, me.x, me.y) && !isOnWater(world, me, null, me.team);
  const shore = Math.abs((me.y - me.x) * Math.SQRT1_2 - riverBend(u)) - riverWidth(u);
  // The same stepped riverbed that concentrates a current changes
  // the sound at the listener. Never sample a distant actor or effect.
  const fall = Math.abs(bedHeight(u + 55) - bedHeight(u - 55)) / 27;
  const rain = rainfall(world.weather, me.x, me.y);
  const air = nightInsects(world.weather, rain);
  const snow = snowCover(world.weather);
  const gust = Math.abs(valleyWind(world.weather, me.x, me.y));
  const storm = world.weather?.condition === 'storm' ? world.weather.strength : 0;
  let insects = 0;
  if (air) {
    for (const b of world.bushes || []) {
      const gap = Math.hypot(b.x - me.x, b.y - me.y) - b.r;
      if (gap >= 244 || leafCover(world, b, me.team) < THICKET) continue;
      insects = Math.max(insects, 1 - Math.max(0, gap) / 244);
    }
  }
  // Let a close plume open the high, airy part of the water bed. A
  // hidden source must never alter the mix, even when just across a wall.
  let vapour = 0;
  for (const z of world.zones || []) {
    if (z.kind !== 'steam') continue;
    const falloff = 1 - Math.hypot(z.x - me.x, z.y - me.y) / 280;
    if (falloff > 0 && (me.full || world.hasSight?.(me.team, z) === true)) {
      vapour = Math.max(vapour, falloff * Math.min(1, z.life / 1.8));
    }
  }
  const quiet = me.combatDelay > 0 || me.hp <= me.maxHp * .32 ? .33 : 1;
  return {
    rain: (rain * .083 + vapour * .11) * quiet,
    river: silent ? 0 : clamp(1 - Math.max(0, shore) / 300, 0, 1) * (.115 + .052 * fall + .026 * (world.weather?.level || 0)) * quiet * (1 - snow * .3),
    reeds: insects * air * .09 * quiet,
    wind: gust * .066 * quiet,
    rumble: storm * .118 * quiet,
  };
}

export function hearsCall(world, me, fish) {
  return fish.alive && !fish.obscured && fish.strike?.remaining >= .3 &&
    Math.hypot(fish.x - me.x, fish.y - me.y) <= 232 &&
    !lineBlockedByWalls(me.x, me.y, fish.x, fish.y, world.obstacles) &&
    (me.full || world.hasSight(me.team, fish));
}

const beds = ['river', 'rain', 'reeds'];
const layers = [...beds, 'wind', 'rumble'];
const queue = ['bark', 'splash', 'hoof', ...beds, 'chick', 'cub', 'scree'];
// Start and end times in the shared mono recording, with space for decoder padding.
const weatherLoops = { wind: [.2, 5.4], rumble: [5.6, 12.3] };
const footfalls = [12.4, 12.8, 13.2];

function inEarshot(world, me, animal) {
  return Math.hypot(animal.x - me.x, animal.y - me.y) < 320 &&
    !lineBlockedByWalls(me.x, me.y, animal.x, animal.y, world.obstacles) &&
    (me.full || world.hasSight?.(me.team, animal) === true);
}

// One hunter per team. The event can reach a guest a full leap
// ahead of the interpolated silhouette. Check sight of both.
function hearsHoof(world, me, wave) {
  return wave.hoof && wave.alpha >= .55 && Math.hypot(wave.x - me.x, wave.y - me.y) <= 280 &&
    !lineBlockedByWalls(me.x, me.y, wave.x, wave.y, world.obstacles) &&
    (me.full || world.hasSight(me.team, wave) && world.mechs.some(u =>
      u.team === wave.hoof.team && u.ownSkill === 'hunt' &&
      !u.dead && !u.obscured && !hiddenFrom(world, u, me.team)));
}

// The audio context belongs to the game. Buffer sources belong to this
// single listener and are discarded on pause, backgrounding or mute.
export class ValleySound {
  constructor(ctx, bus, recordings, ambience = bus) {
    this.recordings = recordings;
    this.ctx = ctx;
    this.bus = bus;
    this.ambience = ambience;
    this.effectsEnabled = true;
    this.buffers = new Map();
    this.voices = new Map();
    this.calls = new WeakMap();
    this.fleeing = new WeakSet();
    this.waiting = new WeakSet();
    this.listener = null;
    this.last = -Infinity;
    this.x = this.y = this.travel = this.step = 0;
  }

  prepare(sky) {
    const needed = sky?.condition || (sky?.arrival < 4 && sky.incoming);
    if (needed === 'wind' || needed === 'storm' || needed === 'snow') this.recordings?.acquire('weather');
    const kind = queue[this.buffers.size];
    if (!kind) return;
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
    if (!loop && !this.effectsEnabled) return;
    const destination = loop ? this.ambience : this.bus;
    const cut = weatherLoops[kind];
    const buffer = cut || kind === 'snow' ? this.recordings?.buffers.get('weather') : this.buffers.get(kind === 'skip' ? 'splash' : kind);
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
      pan.connect(destination);
    } else gain.connect(destination);
    const voice = { source, gain, pan };
    source.onended = () => this.release(kind, voice);
    this.voices.set(kind, voice);
    if (cut) {
      [source.loopStart, source.loopEnd] = cut;
      source.start(0, source.loopStart);
    } else if (kind === 'snow') {
      source.start(0, footfalls[this.step % footfalls.length], .27);
    } else source.start();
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

  // Arm a reply only when we saw the young animal reach up. No delayed
  // answers when returning to a nest, receiving a late packet or unmuting.
  feed(world, me, child, dt) {
    const waiting = this.waiting.delete(child);
    if (child.habit !== 'share' || me.combatDelay > 0 || me.hp <= me.maxHp * .32) return;
    const parent = nestKeeper(world, child);
    const moment = shareMoment(parent, child);
    if (moment == null || moment < -.32 || moment > .18 ||
        !inEarshot(world, me, parent) || !inEarshot(world, me, child)) return;
    if (moment < 0) {
      this.waiting.add(child);
    } else if (waiting && dt <= .2) {
      const bird = child.kind === 'fledgling';
      const side = viewSign(me.team) * (child.x - me.x) / 380;
      const near = 1 - Math.hypot(child.x - me.x, child.y - me.y) / 480;
      this.play(bird ? 'chick' : 'cub', near * (bird ? .088 : .154), false, side,
        parent.habitTime < 1 ? .94 : 1.08);
    }
  }

  listen(world, heard, effects = true, ambience = true, me = world?.getLocalMech()) {
    this.effectsEnabled = effects;
    if (!me || me.dead || world.state !== 'playing') return this.stop();
    this.prepare(world.weather);
    const now = world.simTime;
    if (this.listener !== me || now < this.last) {
      this.stop();
      this.listener = me;
      this.nextRattle = this.nextSkip = now;
      this.x = me.x;
      this.y = me.y;
    }
    for (const wave of world.shockwaves || []) {
      if ((wave.style !== 'hunt_q' && wave.style !== 'skip') || heard.has(wave)) continue;
      heard.add(wave);
      if (wave.style === 'skip') {
        // A short, high plip on actual contact. The whole nearby wave
        // shares one voice, separate from walking in the shallows.
        if (effects && now >= this.nextSkip && wave.alpha >= .6 && inEarshot(world, me, wave)) {
          this.nextSkip = now + .58;
          this.play('skip', me.combatDelay > 0 ? .098 : .15, false, viewSign(me.team) * (wave.x - me.x) / 330, 1.85);
        }
      } else if (hearsHoof(world, me, wave)) {
        const mine = me.ownSkill === 'hunt' && me.team === wave.hoof.team;
        this.play('hoof', .24, false, mine ? 0 : viewSign(me.team) * (wave.x - me.x) / 310);
      }
    }
    if (now - this.last < .044) return;
    const dt = now - this.last;
    this.last = now;
    // A single short rattle for a pile-up. Snapshots replace their
    // objects, so use the age and listener clock rather than identity.
    if (effects && now >= this.nextRattle) {
      for (let i = 0; i < world.zones?.length; i++) {
        const z = world.zones[i];
        if (z.kind !== 'dust' || z.maxLife - z.life > .19 || !inEarshot(world, me, z)) continue;
        this.nextRattle = now + .26;
        this.play('scree', .172, false, viewSign(me.team) * (z.x - me.x) / 340, .8);
        break;
      }
    }
    const mix = ambience && fieldMix(world, me);
    for (const kind of layers) this.fade(kind, ambience ? mix[kind] : 0);

    const walked = Math.hypot(me.x - this.x, me.y - this.y);
    this.x = me.x;
    this.y = me.y;
    // Water over the mineral shelf replaces the clatter immediately.
    // Never inherit part of a step from dry ground or a portal jump.
    const contact = !me.camera && dt <= .25 && walked <= dt * 380 + 6 && !(me.pulsePushTime > 0) &&
      !(me.ghostTimer > 0) && !isAirborne(me);
    const ground = !contact ? null : isOnWater(world, me) ? 'splash' :
      onScree(me.x, me.y) || bedUnderfoot(world, me)?.artId === 'causeway' ? 'scree' :
        snowCover(world.weather) > .25 ? 'snow' : null;
    if (ground !== this.ground) this.travel = 0;
    this.ground = ground;
    if (ground) {
      this.travel += walked;
      if (this.travel >= 55) {
        const gain = ground === 'scree' ? .095 : ground === 'snow' ? .087 * snowCover(world.weather) : .113;
        const quiet = me.combatDelay > 0 || me.hp <= me.maxHp * .32;
        this.play(ground, quiet ? gain * .43 : gain, false, 0, ++this.step % 2 ? 1.11 : .91);
        this.travel = 0;
      }
    }
    // Guest packets replace strike objects. Follow the falling timer,
    // including a brief loss of sight part way through one call.
    for (const animal of world.neutrals || []) {
      if (animal.hasYoung) {
        if (animal.habit !== 'scatter') this.fleeing.delete(animal);
        else if (!this.fleeing.has(animal)) {
          this.fleeing.add(animal);
          if (animal.alive && !animal.obscured && inEarshot(world, me, animal)) {
            const voice = animal.kind === 'blue_buff' ? 'chick' : 'cub';
            this.play(voice, .155, false, viewSign(me.team) * (animal.x - me.x) / 340, 1.17);
          }
        }
      }
      if (animal.parentId) this.feed(world, me, animal, dt);
      if (animal.kind !== 'heluo') continue;
      const left = animal.strike?.remaining || 0;
      const last = this.calls.get(animal) || 0;
      if (left > last + .24 && hearsCall(world, me, animal)) {
        const side = viewSign(me.team) * (animal.x - me.x) / 330;
        if (!this.buffers.has('bark')) continue;
        this.play('bark', .28, false, side);
      }
      if (left !== last) this.calls.set(animal, left);
    }
  }

  stop(channel) {
    if (!this.listener && !this.voices.size) return;
    for (const [kind, voice] of this.voices) {
      if (channel && (channel === 'ambience') !== voice.source.loop) continue;
      voice.source.stop();
      this.release(kind, voice);
    }
    if (channel) return;
    this.listener = null;
    this.last = -Infinity;
    this.travel = this.step = 0;
    this.waiting = new WeakSet();
  }
}
