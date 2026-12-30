import { rainfall } from '../core/river-weather.js';
import { leafCover, THICKET } from '../core/reeds.js';
import { MIGU_TREES, onScree } from '../core/landmarks.js';
import { isOnWater } from '../core/valley.js';
import { clamp } from '../core/math.js';

// Short cuts share one MP3 decode. The longer pieces load independently,
// so visiting a drill doesn't require decoding the music or the night.
const files = {
  weather: new URL('../../audio/weather.mp3?v=248', import.meta.url),
  cuts: new URL('../../audio/valley-foley.mp3?v=286', import.meta.url),
  ridge: new URL('../../audio/sunlit-ridge.mp3?v=236', import.meta.url),
  night: new URL('../../audio/night-crossing.mp3?v=236', import.meta.url),
  canopy: new URL('../../audio/canopy.mp3?v=236', import.meta.url),
};
// Each cut has 120 ms of separation and includes a 44 ms tail so decoders
// that retain encoder delay still play the attack and release of this cut only.
const cuts = {
  fall: [.074, .985], wash: [1.129, 2.05], drop: [3.249, .626], spark: [3.945, .777],
  drum: [4.792, 1.343], wing: [6.205, .67], snarl: [6.945, 1.062], bell: [8.077, 2.172],
};

// Names refer to sounds only. The authoritative simulation chooses
// whether the action happened. A pre-aim or rejected tap is silent.
export const CALLS = {
  frenzy: ['wing', 'wing', 'bell'],
  sniper: ['wing', 'snarl', 'wing'],
  shield: ['drum', 'fall', 'drum'],
  ghost: ['fall', 'snarl', 'fall'],
  frost: ['wash', 'drop', 'wash'],
  blaze: ['spark', 'wing', 'spark'],
  pulse: ['drum', 'wing', 'drum'],
  decoy: ['bell', 'wing', 'bell'],
  barrage: ['wing', 'drop', 'wing'],
  greed: ['bell', 'drum', 'bell'],
  stone: ['fall', 'wing', 'fall'],
  quill: ['wing', 'drum', 'wing'],
  venom: ['drop', 'wash', 'snarl'],
  drought: ['wing', 'spark', 'drum'],
  warden: ['snarl', 'bell', 'drum'],
  flood: ['drum', 'drop', 'wash'],
  coil: ['wing', 'snarl', 'drum'],
  hunt: [null, 'snarl', 'drum'], // its hoof has a spatial cue on actual contact
  dance: ['drum', 'wing', 'bell'],
  longevity: ['drop', 'bell', 'bell'],
};

const levels = { fall: .22, wash: .171, drop: .154, spark: .168, drum: .129, wing: .168, snarl: .092, bell: .077 };

export function birdsByDay(world, me) {
  if (!world.weather || me.dead || me.combatDelay > 0 || me.hp < me.maxHp * .4) return 0;
  const { night } = world.weather;
  const rain = rainfall(world.weather, me.x, me.y);
  if (night >= .71 || rain >= .7) return 0;
  let gap = 280;
  for (const t of MIGU_TREES) gap = Math.min(gap, Math.hypot(me.x - t.x, me.y - t.y) - 90);
  for (const b of world.bushes || []) {
    const d = Math.hypot(me.x - b.x, me.y - b.y) - b.r;
    if (d < gap && leafCover(world, b, me.team) >= THICKET) gap = d;
  }
  return .19 * clamp(1 - gap / 280, 0, 1) * (1 - (night || 0) / .71) * (1 - (rain || 0) / .7);
}

// One optional node per audible cut. Older WebKit keeps the same gain envelope.
export function routeEffect(ctx, gain, destination, side) {
  if (side && ctx.createStereoPanner) {
    const pan = ctx.createStereoPanner();
    pan.pan.value = side;
    gain.connect(pan);
    pan.connect(destination);
    return pan;
  }
  gain.connect(destination);
}

function release(voice) {
  voice.source.onended = null;
  voice.source.disconnect();
  voice.gain.disconnect();
  voice.pan?.disconnect();
}

function fadeOut(ctx, voice, seconds) {
  const now = ctx.currentTime;
  voice.gain.gain.cancelScheduledValues(now);
  voice.gain.gain.setTargetAtTime(0, now, Math.max(.004, seconds / 5));
  voice.source.stop(now + seconds);
}

export class ValleyRecordings {
  constructor(ctx, effects, music, load = url => fetch(url)) {
    this.ctx = ctx;
    this.effects = effects;
    this.music = music;
    this.load = load;
    this.loading = new Map();
    this.buffers = new Map();
    this.failed = new Set();
    this.loops = new Map();
    this.offsets = new Map();
    this.active = new Set();
    this.last = new Map();
    this.checkAt = 0;
    this.duckUntil = 0;
  }

  acquire(key) {
    if (this.closed || this.buffers.has(key) || this.failed.has(key)) return;
    if (this.loading.has(key)) return this.loading.get(key);
    const promise = this.read(key);
    this.loading.set(key, promise);
    return promise;
  }

  async read(key) {
    try {
      const response = await this.load(files[key]);
      if (!response.ok) throw new Error('Recording unavailable');
      const data = await response.arrayBuffer();
      if (this.closed) return;
      const buffer = await new Promise((resolve, reject) => {
        const pending = this.ctx.decodeAudioData(data, resolve, reject);
        pending?.then(resolve, reject);
      });
      const minimum = key === 'cuts' ? cuts.bell[0] + cuts.bell[1] : key === 'weather' ? 13.5 : 0;
      if (!buffer?.duration || buffer.duration < minimum) throw new Error('Incomplete recording');
      if (!this.closed) this.buffers.set(key, buffer);
    } catch {
      this.failed.add(key);
    } finally {
      this.loading.delete(key);
    }
  }

  // Never schedule a late sound from the download callback.
  strike(key, speed = 1, gain = 1, delay = 0, reverberate = false, mix) {
    const data = this.buffers.get('cuts');
    if (this.closed || !cuts[key] || !data) return false;
    const now = this.ctx.currentTime;
    // Nearby combat may fill three voices. Keep two for the player's own cast.
    const tag = mix ? mix.kind + ':' + key : key;
    if (this.active.size >= (mix ? 3 : 5) || now - (this.last.get(tag) ?? -1) < .095) return true;
    this.last.set(tag, now);
    this.playCut(data, key, speed, gain, now, delay, mix);
    if (reverberate && this.active.size < 5) this.playCut(data, key, 1.1, .43, now, .17, mix);
    return true;
  }

  playCut(data, key, speed, gain, now, delay, mix) {
    const voice = this.connect(data, this.effects, mix?.side);
    const { source } = voice;
    source.playbackRate.value = speed;
    voice.gain.gain.value = levels[key] * gain * (mix?.level ?? 1) * (now < this.duckUntil ? .18 : 1);
    this.active.add(voice);
    source.onended = () => { this.active.delete(voice); release(voice); };
    source.start(now + delay, ...cuts[key]);
  }

  warn() {
    const now = this.ctx.currentTime;
    this.duckUntil = now + .43;
    // A splash or drum may already be ringing when the tower turns.
    for (const { gain } of this.active) {
      gain.gain.setTargetAtTime(gain.gain.value * .15, now, .006);
    }
  }

  cast(skill, slot, mix) {
    const key = CALLS[skill]?.[slot];
    if (!key) return skill === 'hunt' && slot === 0;
    if (skill === 'ghost' && key === 'fall') return this.strike(key, 1.67, .74, 0, this.crag && !mix, mix);
    if (skill === 'shield' && slot === 1) {
      if (!this.strike('fall', .68, .67, 0, false, mix)) return false;
      this.strike('drum', 1.62, .58, .04, false, mix);
      return true;
    }
    const rate = skill === 'pulse' ? .82 : skill === 'flood' ? .78 : skill === 'quill' ? 1.48 :
      skill === 'decoy' ? 1.21 : key === 'snarl' ? .74 : key === 'bell' ? .86 :
        skill === 'frost' ? .97 : [1.06, 1.18, .87][slot];
    const impact = skill === 'stone' && slot !== 1;
    if (!this.strike(key, rate, slot === 2 ? 1.16 : .94, impact ? .18 : 0, false, mix)) return false;
    if (mix) return true;
    if (impact) this.strike('wing', 1.32, .58);
    if (skill === 'drought' && slot === 2) this.strike('spark', .7, .68, .2);
    return true;
  }

  connect(buffer, destination, side) {
    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    source.buffer = buffer;
    source.connect(gain);
    const pan = routeEffect(this.ctx, gain, destination, side);
    return { source, gain, pan };
  }

  layer(key, level, seconds, bus) {
    const now = this.ctx.currentTime;
    let voice = this.loops.get(key);
    if (level <= .0002) {
      if (voice) this.stopLayer(key, seconds);
      return;
    }
    const data = this.buffers.get(key);
    if (!data) {
      this.acquire(key);
      return;
    }
    if (!voice) {
      voice = this.connect(data, bus);
      voice.source.loop = true;
      voice.gain.gain.value = 0;
      const offset = this.offsets.get(key) || 0;
      voice.origin = now - offset;
      voice.source.onended = () => release(voice);
      voice.source.start(now, offset);
      this.loops.set(key, voice);
    }
    if (Math.abs(voice.target - level) < .002) return;
    voice.target = level;
    voice.gain.gain.setTargetAtTime(level, now, seconds / 3);
  }

  stopLayer(key, seconds) {
    const voice = this.loops.get(key);
    if (!voice) return;
    this.loops.delete(key);
    this.offsets.set(key, (this.ctx.currentTime - voice.origin) % voice.source.buffer.duration);
    fadeOut(this.ctx, voice, seconds);
  }

  forest(world, me, ambience = this.effects) {
    this.crag = Boolean(world && me?.ownSkill === 'ghost' && !me.dead &&
      onScree(me.x, me.y) && !isOnWater(world, me));
    if (!ambience || !world || !me || me.dead) return this.stopLayer('canopy', .1);
    if (this.ctx.currentTime < this.checkAt) return;
    this.checkAt = this.ctx.currentTime + .14;
    this.layer('canopy', birdsByDay(world, me), me.combatDelay > 0 ? .12 : .65, ambience);
  }

  score(night, pressure, quiet) {
    if (quiet) {
      this.stopMusic(.15);
      return true;
    }
    // Leave a breath for rain at dusk. Reserve headroom for local warnings.
    const under = this.ctx.currentTime < this.duckUntil ? .18 : pressure ? .43 : 1;
    const day = clamp((.58 - night) / .35, 0, 1);
    const dark = clamp((night - .43) / .33, 0, 1);
    const fade = under < 1 ? .135 : .91;
    this.layer('ridge', day * under * .42, fade, this.music);
    this.layer('night', dark * under * .365, fade, this.music);
    return !this.failed.has(night >= .5 ? 'night' : 'ridge');
  }

  stopMusic(seconds) {
    this.stopLayer('canopy', seconds);
    this.stopLayer('ridge', seconds);
    this.stopLayer('night', seconds);
  }

  stopEffects(seconds = .035) {
    for (const v of this.active) fadeOut(this.ctx, v, seconds);
    this.active.clear();
  }

  dispose() {
    this.closed = true;
    this.stopEffects();
    this.stopMusic(.02);
    this.buffers.clear();
    this.loading.clear();
  }
}
