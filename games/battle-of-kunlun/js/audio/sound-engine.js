import { IMPACT } from '../core/pilot-impact.js';
import { isFieldCue, visibleCue } from '../core/field-cues.js';
import { projectGround } from '../core/valley.js';
import { ValleyRecordings, routeEffect } from './valley-recordings.js';
import { directorView } from '../core/director.js';
import { listenPoint, scorePhase, ValleySound } from './valley-sound.js';
import { Synth } from '../../../../shared/synth.js';
import { clamp } from '../../../../shared/app-kit.js';

// If an older browser cannot decode a clip, leave sparse open intervals
// from the original synthesizer instead of running another busy theme.
const STRINGS = [146.83, 220, 196, 130.81];

// Declarative SFX tone recipes: [freq, duration, type, volume, slideTo?, delay?]
const SFX_RECIPES = Object.freeze({
  boost: [[360, 0.09, 'triangle', 0.08, 720]],
  slay: [[523.25, 0.12, 'triangle', 0.084, 783.99], [783.99, 0.16, 'triangle', 0.14, 1046.5, 0.07], [1046.5, 0.26, 'sine', 0.13, 1318.5, 0.14]],
  victory: [[523.25, 0.14, 'triangle', 0.12], [659.25, 0.16, 'triangle', 0.13, null, 0.08], [783.99, 0.2, 'sine', 0.14, null, 0.16], [1046.5, 0.36, 'sine', 0.15, 1174.66, 0.25]],
  gameover: [[294, .34, 'triangle', .11, 196], [147, .62, 'sine', .13, 98, .16]],
  phaseShift: [[760, .12, 'triangle', .075, 280], [1240, 0.13, 'triangle', 0.08, 460, 0.02]],
  slashCut: [[560, .068, 'triangle', .067, 230], [250, .11, 'sine', .08, 105, .02]],
  signal_rally: [[490, .12, 'sine', .084, 830]],
  signal_attack: [[760, .084, 'triangle', .085, 1240]],
  signal_retreat: [[880, .17, 'triangle', .082, 265]],
  warn: [[880, 0.07, 'sine', 0.08, 660]],
  warp: [[260, 0.18, 'sine', 0.11, 980], [390, 0.22, 'triangle', 0.08, 1280, 0.04]],
  graze: [[415, .061, 'triangle', .047, 167]],
  turretLock: [[735, .108, 'sine', .128, 690, 0, .039], [1100, .17, 'triangle', .15, 1020, .116, .048]],
  shutdown: [[587.33, 0.12, 'triangle', 0.13, 880], [880, 0.18, 'sine', 0.14, 1174.66, 0.08], [1174.66, 0.28, 'sine', 0.15, 1567.98, 0.16]],
  spellblade: [[987.77, 0.055, 'sine', 0.042, 1318.5]],
  bossSpawn: [[146.83, 0.28, 'triangle', 0.12, 98], [440, 0.22, 'sine', 0.10, 587.33, 0.06], [659.25, 0.30, 'triangle', 0.11, 880, 0.14]],
  shieldBlock: [[698.46, 0.11, 'sine', 0.10, 1046.5], [1318.5, 0.16, 'triangle', 0.08, 1567.98, 0.03]],
  heal: [[523.25, 0.10, 'sine', 0.085, 659.25], [659.25, 0.13, 'triangle', 0.085, 783.99, 0.05]],
  frost: [[1396.91, 0.13, 'sine', 0.085, 1760], [1046.5, 0.16, 'triangle', 0.06, 698.46, 0.03]],
  ghost: [[440, 0.16, 'sine', 0.09, 180], [660, 0.14, 'triangle', 0.06, 260, 0.02]],
  dash: [[340, 0.10, 'sine', 0.085, 780], [640, 0.08, 'triangle', 0.055, 290, 0.02]],
  pickup: [[783.99, 0.08, 'sine', 0.08, 1046.5], [1046.5, 0.11, 'triangle', 0.07, 1318.5, 0.045]],
  skillReady: [[880, 0.05, 'sine', 0.048, null], [1318.5, 0.07, 'sine', 0.055, null, 0.045]],
  cancel: [[420, 0.07, 'sine', 0.058, 240]],
  fire: [[195, 0.13, 'sawtooth', 0.075, 92], [460, 0.09, 'triangle', 0.06, 180, 0.02]],
  emp: [[920, 0.10, 'triangle', 0.08, 360], [1480, 0.11, 'sine', 0.065, 620, 0.015]],
});

const EVENT_ALIASES = Object.freeze({ cut: 'slashCut', phase: 'phaseShift' });

const RECIPE_THROTTLE_MS = Object.freeze({
  graze: 72,
  turretLock: 360,
  slashCut: 85,
  skillReady: 265,
  pickup: 160,
  shieldBlock: 75,
  frost: 75,
  fire: 65,
  spellblade: 55,
});

function disconnectNodes(nodes) {
  for (const node of nodes) {
    try {
      node?.disconnect?.();
    } catch (_) {}
  }
}

// Mirror the rendered ground, including camera pan. Sight is resolved by the
// simulation, never inferred from the size of a player's screen.
export function battleMix(kind, origin, renderer) {
  const { camera, logicalW: w, logicalH: h } = renderer || {};
  const lock = kind === 'turretLock';
  const level = lock ? 1 : kind === 'mountainBreak' ? .88 : .73;
  if (!camera || !(w > 0 && h > 0) || !Number.isFinite(origin?.x) || !Number.isFinite(origin.y)) {
    return { kind, side: 0, level };
  }
  const p = projectGround(origin.x, origin.y, 0, camera, w, h);
  const dx = p.x * 2 / w - 1;
  const dy = p.y * 2 / h - 1;
  const outside = Math.max(0, Math.abs(dx) - 1, Math.abs(dy) - 1);
  if (kind === 'contact' && (Math.abs(dx) >= .98 || Math.abs(dy) >= .86)) return null;
  return {
    kind, side: clamp(dx, -1, 1) * .78,
    level: level * Math.max(lock ? .65 : 0, 1 - outside * .8),
  };
}

// Drive the existing score and ambience buses, never the user's faders.
const brightness = [7400, 9950, 12800];
const airLevel = [.85, .54, .64];

// Recut existing foley. A wet scrape, dry crunch, rustle and snapping
// lock must still be different when the action is behind the pilot.
const contacts = {
  slide: ['wash', 1.72], sink: ['fall', 1.54], trample: ['wing', 1.41], transfer: ['drum', 1.55],
  lostLock: ['drop', .79], spread: ['spark', 1.35], retaliation: ['snarl', 1.12], reversal: ['drop', 1.23],
};

export class SoundEngine extends Synth {
  constructor(context = null) {
    super({ muted: false, gain: 1.0 });
    if (context) super.ensure(context);
    this.enabled = true;
    this.bgmEnabled = true;
    this.sfxVolume = 1;
    this.musicVolume = 1;
    this._musicBus = null;
    this._ambientBus = null;

    this.field = null;
    this._heardBeats = new WeakSet();
    this.recordings = null;
    this._valleyQuiet = true;
    this._valleyNight = 0;
    this._valleyBusy = false;
    this._ear = { hp: 1, maxHp: 1 };
    this._phase = 0;
    this._phaseAt = -1;
    this._submerged = false;
    this._sfxFilter = null;
    this._sfxBus = null;
    this._sfxCompressor = null;
    this._bgmGain = null;
    this._bgmFilter = null;
    this._noiseBuffer = null;
    this._emberNoiseBuffer = null;
    this._iosUnlocked = false;
    this._lastExplosionAt = -1;
    this._lastArrowAt = -1;
    this._lastHitAt = this._lastImpactAt = -1;
    this._lastImpact = 0;

    this._bgmTimer = null;
    this._bgmWanted = false;
    this._bgmStep = 0;
    this._bgmNextTime = 0;
    this._bgmDanger = false;
    this._bgmBoosting = false;
  }

  _ensureGraph() {
    if (!this.ctx) return;
    if (!this._sfxBus) {
      const sfxGain = this.ctx.createGain();
      sfxGain.gain.value = this.enabled ? .85 * this.sfxVolume : 0;
      const filter = this._sfxFilter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = -3;
      filter.frequency.value = this._submerged ? 650 : this.ctx.sampleRate / 2;
      sfxGain.connect(filter);
      if (typeof this.ctx.createDynamicsCompressor === 'function') {
        const comp = this.ctx.createDynamicsCompressor();
        Object.assign(comp.threshold, { value: -12 });
        comp.knee.value = 12;
        comp.ratio.value = 6;
        comp.attack.value = 0.004;
        comp.release.value = 0.12;
        filter.connect(comp);
        comp.connect(this.ctx.destination);
        this._sfxCompressor = comp;
      } else {
        filter.connect(this.ctx.destination);
      }
      this._sfxBus = sfxGain;
    }
    // The score fades with the fight. Its fades must never overwrite
    // the user's level or silence the river underneath it.
    if (!this._musicBus) {
      this._musicBus = this.ctx.createGain();
      this._musicBus.gain.value = this.bgmEnabled ? this.musicVolume : 0;
      this._musicBus.connect(this.ctx.destination);
      // Preserve the old field mix's 0.85 trim at full slider level.
      this._ambientBus = this.ctx.createGain();
      this._ambientBus.gain.value = airLevel[this._phase];
      this._ambientBus.connect(this._musicBus);
    }
    if (!this._bgmFilter || !this._bgmGain) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = this._cutoff();
      filter.Q.value = 0.7;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;
      filter.connect(gain);
      gain.connect(this._musicBus);
      this._bgmFilter = filter;
      this._bgmGain = gain;
    }
    if (!this.recordings && typeof this.ctx.decodeAudioData === 'function') {
      this.recordings = new ValleyRecordings(this.ctx, this._sfxBus, this._bgmFilter);
    }
    const sampleRate = this.ctx.sampleRate || 44100;
    if (!this._noiseBuffer) {
      const len = Math.floor(sampleRate * 0.08);
      const buf = this.ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuffer = buf;
    }
    if (!this._emberNoiseBuffer) {
      const len = Math.floor(sampleRate * 0.14);
      const buf = this.ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.4);
      this._emberNoiseBuffer = buf;
    }
  }

  _getSfxDestination() {
    this._ensureGraph();
    return this._sfxBus || this.ctx?.destination;
  }

  unlock() {
    if (!this.enabled && !this.bgmEnabled) return;
    try {
      super.ensure();
      if (!this.ctx) return;
      this._ensureGraph();
      if (!this._iosUnlocked) {
        this._iosUnlocked = true;
        const src = this.ctx.createBufferSource();
        src.buffer = this.ctx.createBuffer(1, 1, 22050);
        src.connect(this.ctx.destination);
        src.onended = () => disconnectNodes([src]);
        src.start(0);
      }
    } catch (_) {}
  }

  setVolumes(sfx, music) {
    if (Number.isFinite(sfx)) this.sfxVolume = Math.max(0, Math.min(1, sfx));
    if (Number.isFinite(music)) this.musicVolume = Math.max(0, Math.min(1, music));
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this._sfxBus?.gain.setTargetAtTime?.(this.enabled ? .85 * this.sfxVolume : 0, now, .009);
    this._musicBus?.gain.setTargetAtTime?.(this.bgmEnabled ? this.musicVolume : 0, now, .009);
  }

  setEnabled(val) {
    this.enabled = Boolean(val);
    if (!this.enabled) {
      this.field?.stop('effects');
      this.recordings?.stopEffects();
    }
    this.setVolumes();
    return this.enabled;
  }

  toggle() {
    return this.setEnabled(!this.enabled);
  }

  setBGMEnabled(val) {
    this.bgmEnabled = Boolean(val);
    this.setVolumes();
    if (!this.bgmEnabled) {
      this.field?.stop('ambience');
      const wasWanted = this._bgmWanted;
      this.stopBGM(0.12);
      this._bgmWanted = wasWanted;
    } else if (this._bgmWanted) {
      this.startBGM();
    }
    return this.bgmEnabled;
  }

  toggleBGM() {
    return this.setBGMEnabled(!this.bgmEnabled);
  }

  isBGMPlaying() {
    return Boolean(this._bgmWanted && this._bgmTimer);
  }

  setBGMMood({ danger = false, boosting = false } = {}) {
    const nextDanger = Boolean(danger);
    const nextBoosting = Boolean(boosting);
    if (nextDanger === this._bgmDanger && nextBoosting === this._bgmBoosting) return;
    this._bgmDanger = nextDanger;
    this._bgmBoosting = nextBoosting;
    if (!this._submerged) this._tune(.16);
  }

  _cutoff() {
    if (this._submerged) return 650;
    return (this._bgmDanger ? 5200 : brightness[this._phase]) + (this._bgmBoosting ? 580 : 0);
  }

  _tune(seconds) {
    this._bgmFilter?.frequency.setTargetAtTime(this._cutoff(), this.ctx.currentTime, seconds);
  }

  // The tails of voices already playing need to pass through the same
  // filter as newly triggered ones. Retune on an edge, never per frame.
  slowMotion(active) {
    if (this._submerged === active) return;
    this._submerged = active;
    if (!this.ctx) return;
    const seconds = active ? .014 : .086;
    this._tune(seconds);
    this._sfxFilter?.frequency.setTargetAtTime(active ? 650 : this.ctx.sampleRate / 2, this.ctx.currentTime, seconds);
  }

  _followScore(world, listener) {
    const now = world?.simTime || 0;
    if (world && this._phaseAt >= 0 && this._phaseAt <= now && now - this._phaseAt < .2) return;
    this._phaseAt = world ? now : -1;
    const phase = scorePhase(world, listener);
    if (listener?.camera) listener.combatDelay = phase === 1 ? 1 : 0;
    if (phase === this._phase) return;
    this._phase = phase;
    if (!this._submerged) this._tune(.43);
    this._ambientBus?.gain.setTargetAtTime(airLevel[phase], this.ctx.currentTime, .39);
  }

  _fadeBgm(target, sec) {
    if (!this.ctx || !this._bgmGain) return;
    try {
      const now = this.ctx.currentTime;
      this._bgmGain.gain.cancelScheduledValues(now);
      this._bgmGain.gain.setValueAtTime(Math.max(0.0001, this._bgmGain.gain.value), now);
      if (target > 0.001) this._bgmGain.gain.linearRampToValueAtTime(target, now + sec);
      else this._bgmGain.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.04, sec));
    } catch (_) {}
  }

  startBGM() {
    this._bgmWanted = true;
    if (!this.bgmEnabled) return;
    this.unlock();
    if (!this.ctx) return;
    this._ensureGraph();
    this._runMusic();
  }

  _runMusic() {
    if (this._hiddenPaused) return;
    this._fadeBgm(.63, .35);
    if (this._bgmTimer) return;
    this._bgmNextTime = this.ctx.currentTime + 0.05;
    this._bgmTimer = setInterval(() => this._tickBGM(), 50);
  }

  stopBGM(fadeSec = 0.16) {
    this._bgmWanted = false;
    if (this._bgmTimer) { clearInterval(this._bgmTimer); this._bgmTimer = null; }
    this._fadeBgm(0.0001, fadeSec);
    this.recordings?.stopMusic(fadeSec);
  }

  _playContact(world, renderer, effects) {
    if (!world) this._cueWorld = null;
    if (!world?.vfxArcs?.length || !renderer?.camera || !(renderer.logicalW > 0 && renderer.logicalH > 0)) return;
    const memory = !world.duelMode && world.presentation === 'memory';
    const side = renderer.camera.team;
    // The editor reserves the first stroke of the winning frame.
    // Leave a beat of space for it instead of spending the foley
    // cooldown on an earlier slide or an incidental second contact.
    const reel = memory && world.reel;
    const turn = reel?.best?.turn;
    const impact = turn && world.index === reel.peak;
    if (turn && world.index < reel.peak && reel.times[reel.peak] - world.simTime < 1) return;
    for (let i = impact ? 0 : world.vfxArcs.length - 1; i >= 0; i--) {
      const arc = world.vfxArcs[i];
      if (!isFieldCue(arc) || arc.maxLife - arc.life > (impact ? .25 : .2)) continue;
      if (!memory && this._heardBeats.has(arc)) continue;
      if (!memory) this._heardBeats.add(arc);
      if (!effects || !memory && !directorView(world) && !visibleCue(world, side, arc)) continue;
      // Network refreshes and interpolated snapshots reuse the same
      // footprint. Do not replay it after a pause, mute or slow motion.
      const stamp = world.simTime + arc.life;
      if (this._cueWorld === world && stamp - this._cueStamp < .78 && stamp >= this._cueStamp - .25) continue;
      const mix = battleMix('contact', { x: arc.x2, y: arc.y2 }, renderer);
      if (!mix) continue;
      this._cueWorld = world;
      this._cueStamp = stamp;
      const [key, rate] = contacts[arc.style];
      this.recordings?.strike(key, rate, .77, 0, false, mix);
      if (arc.style === 'lostLock') this.playTone(590, .15, 'triangle', .052, 123, 0, 0, mix);
      return;
    }
  }

  listenToValley(world, renderer) {
    const final = world?.finale && !world.duelMode;
    const slow = final || world?.presentation === 'memory' && world.slow || world?.cinema && directorView(world)?.slow > 0;
    this.slowMotion(!!slow && !renderer?._reducedMotion);
    if (final) return;
    const pilot = listenPoint(world, world?.getLocalMech(), this._ear);
    this._followScore(world, pilot);
    this._valleyQuiet = !world;
    this._valleyNight = world?.weather?.night || 0;
    this._valleyBusy = pilot?.combatDelay > 0;
    // Roaming can be opened by URL, so wait for an actual input to
    // unlock the context. Music can play when effects are switched off.
    if (world?.practice?.roam && !this._bgmWanted && this.ctx?.state === 'running') {
      this._bgmWanted = true;
      if (this.bgmEnabled) this._runMusic();
    }
    const effects = this.enabled && this.sfxVolume > 0;
    const ambience = this.bgmEnabled && this.musicVolume > 0;
    if ((!effects && !ambience) || !this._audioRunning() || this.fieldFailed || pilot?.dead) {
      for (const wave of world?.shockwaves || []) {
        if (wave.style === 'hunt_q' || wave.style === 'skip') this._heardBeats.add(wave);
      }
      this._cueWorld = null;
      this.field?.stop();
      this.recordings?.stopLayer('canopy', .08);
      return;
    }
    try {
      if (world && effects) this.recordings?.acquire('cuts');
      this._playContact(world, renderer, effects);
      this.recordings?.forest(world, pilot, ambience ? this._ambientBus : null);
      this.field ??= new ValleySound(this.ctx, this._getSfxDestination(), this.recordings, this._ambientBus);
      if (world) this.field.listen(world, this._heardBeats, effects, ambience, pilot);
      else {
        this.field.stop();
        // Get the three short cues ready while the player chooses a beast.
        if (this.field.buffers.size < 3) this.field.prepare();
      }
    } catch {
      // An unsupported AudioBuffer must not take down combat or its cues.
      this.field?.stop();
      this.fieldFailed = true;
    }
  }

  pauseForHidden() {
    this.slowMotion(false);
    this.field?.stop();
    this.recordings?.stopEffects();
    this.recordings?.stopMusic(.04);
    this._hiddenPaused = true;
    if (this._bgmTimer) { clearInterval(this._bgmTimer); this._bgmTimer = null; }
    if (this.ctx && typeof this.ctx.suspend === 'function' && this.ctx.state === 'running') {
      try { Promise.resolve(this.ctx.suspend()).catch(() => {}); } catch (_) {}
    }
  }

  resumeFromHidden() {
    if (!this._hiddenPaused) return;
    this._hiddenPaused = false;
    if (!this.ctx) return;
    if (typeof this.ctx.resume === 'function' && this.ctx.state === 'suspended' && (this.enabled || (this.bgmEnabled && this._bgmWanted))) {
      try { Promise.resolve(this.ctx.resume()).catch(() => {}); } catch (_) {}
    }
    if (this.bgmEnabled && this._bgmWanted && !this._bgmTimer) {
      this._ensureGraph();
      this._runMusic();
    }
  }

  dispose() {
    this.field?.stop();
    this.stopBGM(0.05);
    this.recordings?.dispose();
    this.recordings = null;
    disconnectNodes([this._sfxBus, this._sfxFilter, this._sfxCompressor, this._bgmFilter, this._bgmGain, this._ambientBus, this._musicBus]);
    this._musicBus = null;
    this._ambientBus = null;
    this.field = null;
    this._sfxBus = null;
    this._sfxFilter = null;
    this._sfxCompressor = null;
    this._bgmFilter = null;
    this._bgmGain = null;
    this._noiseBuffer = null;
    this._emberNoiseBuffer = null;
    super.dispose();
  }

  _audioRunning() {
    return Boolean(!this._hiddenPaused && this.ctx && (!this.ctx.state || this.ctx.state === 'running'));
  }

  _canPlaySfx() {
    return this.enabled && this.sfxVolume > 0 && this._audioRunning();
  }

  _tickBGM() {
    if (!this._bgmWanted || !this.bgmEnabled || !this.ctx || !this._bgmFilter || this.ctx.state !== 'running') return;
    const pressure = this._phase === 1 || this._valleyBusy || this._bgmDanger;
    if (this.recordings?.score(this._valleyNight, pressure, this._valleyQuiet)) return;
    if (this._valleyQuiet || this.ctx.currentTime < this._bgmNextTime) return;
    const now = this.ctx.currentTime + .02;
    const freq = STRINGS[this._bgmStep++ % STRINGS.length];
    const level = pressure ? .016 : .038;
    this._playBGMNote(freq, now, 2.6, 'sine', level, null, .045);
    this._playBGMNote(freq * 3, now + .12, 1.35, 'sine', level * .34);
    if (this._bgmBoosting) this._playBGMHat(now, .008);
    this._bgmNextTime = now + (this._valleyNight > .5 ? 4.8 : 3.2);
  }

  _playBGMNote(freq, time, duration, type, volume, slideTo = null, attack = 0.012, slideDur = duration) {
    try {
      const safeFreq = Number.isFinite(freq) ? Math.max(20, freq) : 220;
      const safeDur = Number.isFinite(duration) ? Math.max(0.02, duration) : 0.1;
      const safeVol = Number.isFinite(volume) ? Math.max(0.0002, volume) : 0.0002;
      const safeSlide = slideTo && Number.isFinite(slideTo) ? Math.max(20, slideTo) : null;
      const safeAttack = Math.min(safeDur * 0.5, Number.isFinite(attack) ? Math.max(0.002, attack) : 0.012);
      const safeSlideDur = Number.isFinite(slideDur) ? Math.max(0.01, slideDur) : safeDur;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(safeFreq, time);
      if (safeSlide) osc.frequency.exponentialRampToValueAtTime(safeSlide, time + safeSlideDur);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(safeVol, time + safeAttack);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + safeDur);
      osc.connect(gain);
      gain.connect(this._bgmFilter);
      osc.onended = () => disconnectNodes([osc, gain]);
      osc.start(time);
      osc.stop(time + safeDur + 0.02);
    } catch (_) {}
  }

  _playBGMHat(time, volume) {
    if (!this._noiseBuffer) return;
    try {
      const safeVol = Number.isFinite(volume) ? Math.max(0.0002, volume) : 0.0002;
      const src = this.ctx.createBufferSource();
      src.buffer = this._noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(6500, time);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(safeVol, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
      src.connect(hp);
      hp.connect(gain);
      gain.connect(this._bgmFilter);
      src.onended = () => disconnectNodes([src, hp, gain]);
      src.start(time);
      src.stop(time + 0.06);
    } catch (_) {}
  }

  playTone(freq, duration = 0.12, type = 'sine', volume = 0.12, slideTo = null, delay = 0, hold = 0, mix) {
    if (!this._canPlaySfx()) return;
    try {
      const dest = this._getSfxDestination();
      const safeFreq = Number.isFinite(freq) ? Math.max(20, freq) : 440;
      const safeDur = Number.isFinite(duration) ? Math.max(0.02, duration) : 0.12;
      const safeVol = Number.isFinite(volume) ? Math.max(0.0002, volume * (mix?.level ?? 1)) : 0.0002;
      const safeSlide = slideTo && Number.isFinite(slideTo) ? Math.max(20, slideTo) : null;
      const safeDelay = Number.isFinite(delay) ? Math.max(0, delay) : 0;
      const now = this.ctx.currentTime + safeDelay;
      const attackEnd = now + Math.min(0.012, safeDur * 0.5);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(safeFreq, now);
      if (safeSlide) osc.frequency.exponentialRampToValueAtTime(safeSlide, now + safeDur);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(safeVol, attackEnd);
      if (hold > 0) gain.gain.setValueAtTime(safeVol, Math.min(now + safeDur, attackEnd + hold));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + safeDur);
      osc.connect(gain);
      const pan = routeEffect(this.ctx, gain, dest, mix?.side);
      osc.onended = () => disconnectNodes([osc, gain, pan]);
      osc.start(now);
      osc.stop(now + safeDur + 0.02);
    } catch (_) {}
  }

  _playRecipe(name, mix) {
    const notes = SFX_RECIPES[name];
    if (!notes || !this._canPlaySfx()) return;
    const minMs = RECIPE_THROTTLE_MS[name];
    if (minMs && !this.throttle(name, minMs)) return;
    if (name === 'turretLock' && this.recordings) {
      this.recordings.warn();
      this._tickBGM();
    }
    for (const [hz, time, type, gain, end, delay, hold] of notes) {
      this.playTone(hz, time, type, gain, end, delay, hold, mix);
    }
  }

  playExplosion(intensity = 1) {
    const volScale = clamp(Number.isFinite(intensity) ? intensity : 1, 0, 1);
    if (volScale < 0.08 || !this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this._lastExplosionAt < 0.14) return;
    this._lastExplosionAt = now;
    this.playTone(146.83, 0.18, 'sine', 0.068 * volScale, 58.27);
    this.playTone(293.66, 0.13, 'triangle', 0.036 * volScale, 146.83, 0.01);
    this._playGust(now, 750, 260, .042 * volScale);
  }

  playSniper() {
    if (!this._canPlaySfx() || !this.throttle('sniper', 100)) return;
    const now = this.ctx.currentTime;
    this._playGust(now, 680, 1780, .075);
    this._playGust(now + .068, 2300, 315, .11);
    this.playTone(204, .14, 'sine', .042, 66, .066);
  }

  _playGust(now, startHz, endHz, volume) {
    try {
      if (!this._emberNoiseBuffer) this._ensureGraph();
      if (!this._emberNoiseBuffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this._emberNoiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.1;
      filter.frequency.setValueAtTime(startHz, now);
      filter.frequency.exponentialRampToValueAtTime(endHz, now + 0.14);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(Math.max(0.0002, volume), now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this._getSfxDestination());
      src.onended = () => disconnectNodes([src, filter, gain]);
      src.start(now);
      src.stop(now + 0.15);
    } catch (_) {}
  }

  playArrow() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this._lastArrowAt < 0.08) return;
    this._lastArrowAt = now;
    this._playGust(now, 1180, 2700, .046);
    this.playTone(494, .081, 'triangle', .05, 316);
  }

  playStreak(combo) {
    if (!this._canPlaySfx()) return;
    const base = combo >= 8 ? 659.25 : combo >= 5 ? 587.33 : 523.25;
    this.playTone(base, 0.1, 'triangle', 0.1);
    this.playTone(base * 1.25, 0.12, 'triangle', 0.1, null, 0.06);
    this.playTone(base * 1.5, 0.18, 'sine', 0.11, base * 2, 0.12);
  }

  // The transient belongs to a confirmed contact, not the button press.
  // No extra oscillator under a heavy hit, and only one accent per volley.
  playImpact(kind) {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this._lastImpactAt < .105 && kind <= this._lastImpact) return;
    this._lastImpactAt = now;
    this._lastImpact = kind;
    if (kind === IMPACT.AID) return this._playRecipe('heal');
    if (kind === IMPACT.WAVE) return this.playTone(325, .038, 'triangle', .046, 147);
    if (kind === IMPACT.CLEAR) {
      this.playTone(315, .09, 'triangle', .096, 110);
      return this.playTone(910, .058, 'sine', .048, 1150, .024);
    }
    if (kind === IMPACT.CUT) {
      this._playGust(now, 2200, 420, .045);
      return this.playTone(175, .098, 'triangle', .12, 62);
    }
    if (kind === IMPACT.BREACH) {
      this._playGust(now, 1150, 255, .084);
      this.playTone(112, .17, 'sine', .14, 48);
      return this.playTone(357, .09, 'triangle', .072, 128, .017);
    }
    if (kind === IMPACT.HEAVY) return this.playHit(true);
    this.playTone(510, .068, 'triangle', .082, 164);
  }

  playHit(isHeavy = false) {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this._lastHitAt < 0.07) return;
    this._lastHitAt = now;
    if (isHeavy) {
      this.playTone(142, 0.16, 'triangle', 0.13, 52);
      this.playTone(88, 0.14, 'sine', 0.11, 42);
      this._playGust(now, 1480, 350, .06);
    } else {
      this.playTone(230, 0.08, 'triangle', 0.09, 105);
    }
  }

  playEvent(ev, arg, renderer) {
    if (!ev || !this._canPlaySfx()) return;
    if (ev === 'fieldCast' || ev === 'fieldImpact' || ev === 'fieldLock') {
      const mix = battleMix(ev, arg, renderer);
      if (!mix.level) return;
      if (ev === 'fieldLock') return this._playRecipe('turretLock', mix);
      if (ev === 'fieldImpact') {
        if (!this.throttle(ev, 105)) return;
        this.playTone(133, .14, 'triangle', .13, 46, 0, 0, mix);
      } else {
        if (arg.slot !== 2) mix.level *= .61;
        if (!this.recordings?.cast(arg.skill, arg.slot, mix) && this.throttle(ev, 130)) {
          this._playRecipe('spellblade', mix);
        }
      }
      return;
    }
    if (ev === 'enemyUlt' || ev === 'mountainBreak' || ev === 'turretLock') {
      const mix = battleMix(ev, arg, renderer);
      if (!mix.level) return;
      if (ev === 'turretLock') return this._playRecipe(ev, mix);
      if (ev === 'enemyUlt') {
        if (!this.recordings?.cast(arg?.skill, 2, mix)) this._playRecipe('spellblade', mix);
      } else if (!this.recordings?.strike('drum', .7, 1, 0, false, mix)) {
        this.playTone(160, .21, 'triangle', .082, 57, 0, 0, mix);
      }
      return;
    }
    if (ev === 'danceStep') {
      if (!this.recordings?.strike('drum', 1.16, .79)) this.playTone(204, .18, 'triangle', .066, 118);
      return;
    }
    if (ev === 'spellblade' && arg && this.recordings?.cast(arg.skill, arg.slot)) return;
    if (ev === 'sniper') return this.playSniper();
    if (ev === 'cut' && this.throttle('blade', 90)) this._playGust(this.ctx.currentTime, 1300, 260, .05);
    if (ev === 'arrow') return this.playArrow();
    if (ev === 'impact') return this.playImpact(arg);
    if (ev === 'hit') return this.playHit(false);
    if (ev === 'hitHeavy') return this.playHit(true);
    this._playRecipe(EVENT_ALIASES[ev] || ev);
  }
}

// Bind backwards-compatible named SFX helpers directly from the declarative recipe table
const METHOD_TO_RECIPE = {
  playBoostStart: 'boost',
  playGhostSlay: 'slay',
  playVictory: 'victory',
  playGameOver: 'gameover',
  playPhaseShift: 'phaseShift',
  playSlashCut: 'slashCut',
  playPhaseWarning: 'warn',
  playWarp: 'warp',
  playGraze: 'graze',
  playTurretLock: 'turretLock',
  playShutdown: 'shutdown',
  playSpellblade: 'spellblade',
  playBossSpawn: 'bossSpawn',
  playShieldBlock: 'shieldBlock',
  playHeal: 'heal',
  playFrost: 'frost',
  playGhost: 'ghost',
  playDash: 'dash',
  playPickup: 'pickup',
  playSkillReady: 'skillReady',
  playCancel: 'cancel',
  playFire: 'fire',
  playEmp: 'emp',
};

for (const [method, recipe] of Object.entries(METHOD_TO_RECIPE)) {
  SoundEngine.prototype[method] = function () { this._playRecipe(recipe); };
}
