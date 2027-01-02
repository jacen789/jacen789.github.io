import test from 'node:test';
import assert from 'node:assert/strict';

import { IMPACT } from '../js/core/pilot-impact.js';
import { drainAppWorldAudioAndHaptics } from '../js/game-session.js';
import { fieldMix, hearsCall, scorePhase } from '../js/audio/valley-sound.js';
import { fieldSamples } from '../js/audio/field-samples.js';
import { SoundEngine, battleMix } from '../js/audio/sound-engine.js';
import { HudView } from '../js/ui/hud.js';

function createStrictAudioContext() {
  const nodes = [];
  const sources = [];
  const expCalls = [];

  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: () => {},
    linearRampToValueAtTime: () => {},
    setTargetAtTime(value) { this.value = value; },
    cancelScheduledValues: () => {},
    exponentialRampToValueAtTime: (val, time) => {
      if (!Number.isFinite(val) || val <= 0) {
        throw new RangeError(`exponentialRampToValueAtTime received invalid value ${val}`);
      }
      expCalls.push({ val, time });
    },
  });

  const makeNode = (kind, extra = {}) => {
    const node = {
      kind,
      connected: 0,
      disconnected: 0,
      connect() {
        this.connected += 1;
        this.destination = arguments[0];
        return arguments[0];
      },
      disconnect() {
        this.disconnected += 1;
      },
      ...extra,
    };
    nodes.push(node);
    return node;
  };

  const ctx = {
    state: 'running',
    currentTime: 10,
    sampleRate: 44100,
    destination: { kind: 'destination' },
    createGain: () => makeNode('gain', { gain: makeParam(1) }),
    createBiquadFilter: () => makeNode('filter', { type: 'lowpass', frequency: makeParam(1000), Q: makeParam(1) }),
    createDynamicsCompressor: () => makeNode('compressor', {
      threshold: makeParam(-12),
      knee: makeParam(12),
      ratio: makeParam(6),
      attack: makeParam(0.004),
      release: makeParam(0.12),
    }),
    createBuffer: (_ch, len) => ({
      length: len,
      getChannelData: () => new Float32Array(len),
    }),
    createOscillator: () => {
      const osc = makeNode('oscillator', {
        type: 'sine',
        frequency: makeParam(440),
        onended: null,
        started: false,
        stopped: false,
        start() { this.started = true; },
        stop() { this.stopped = true; },
      });
      sources.push(osc);
      return osc;
    },
    createBufferSource: () => {
      const src = makeNode('bufferSource', {
        buffer: null,
        playbackRate: makeParam(1),
        onended: null,
        started: false,
        stopped: false,
        start(...args) { this.started = true; this.args = args; },
        stop() { this.stopped = true; },
      });
      sources.push(src);
      return src;
    },
    suspend: async () => { ctx.state = 'suspended'; },
    resume: async () => { ctx.state = 'running'; },
    close: async () => { ctx.state = 'closed'; },
  };

  return { ctx, nodes, sources, expCalls };
}

test('SoundEngine guards zero/negative/NaN volumes before exponentialRampToValueAtTime', () => {
  const { ctx, expCalls, sources } = createStrictAudioContext();
  const engine = new SoundEngine();
  engine.ctx = ctx;
  engine._ensureGraph();

  // Strictly throws if any exponentialRampToValueAtTime receives <= 0
  assert.doesNotThrow(() => {
    engine.playTone(440, 0.1, 'sine', 0);
    engine.playTone(440, 0.1, 'sine', -0.5);
    engine.playTone(440, 0.1, 'sine', Number.NaN);
    engine.playTone(0, 0.005, 'sine', 0, -10);
    engine._playBGMNote(220, 10, 0.15, 'triangle', 0);
    engine._playBGMHat(10, 0);
  });

  assert.ok(sources.length >= 6, 'all guarded tones should schedule cleanly without throwing');
  assert.ok(expCalls.every((c) => c.val > 0), 'every exponential ramp target must stay strictly positive');
});

test('SoundEngine disconnects transient audio nodes onended across BGM, tones, and explosions', () => {
  const { ctx, nodes, sources } = createStrictAudioContext();
  const engine = new SoundEngine();
  engine.ctx = ctx;
  engine._ensureGraph();
  const busNodeCount = nodes.length;

  engine._playBGMNote(293.66, 10, 0.15, 'triangle', 0.1);
  engine._playBGMHat(10, 0.02);
  engine.playTone(523.25, 0.1, 'sine', 0.09);
  engine.playExplosion(0.9);

  const transientNodes = nodes.slice(busNodeCount);
  assert.ok(transientNodes.length >= 9, 'expected oscillator, buffer source, filter, and gain nodes');
  assert.ok(sources.length >= 5, 'expected audio sources with onended handlers');
  for (const src of sources) {
    assert.equal(typeof src.onended, 'function', `${src.kind} must register an onended disconnect hook`);
    src.onended();
  }
  for (const node of transientNodes) {
    assert.ok(node.disconnected >= 1, `transient ${node.kind} node must be disconnected onended`);
  }
});

test('SoundEngine throttles repeated combat sounds without muting unrelated effects', () => {
  const { ctx, sources } = createStrictAudioContext();
  const engine = new SoundEngine();
  engine.ctx = ctx;
  engine._ensureGraph();

  // Rapid bursts of high-frequency recipes -> each fires only once immediately
  const cases = [
    ['graze', 1],
    ['shieldBlock', 2],
    ['frost', 2],
    ['fire', 2],
    ['spellblade', 1],
  ];
  for (const [ev, notesPerFire] of cases) {
    const startCount = sources.length;
    for (let i = 0; i < 5; i++) engine.playEvent(ev);
    assert.equal(
      sources.length - startCount,
      notesPerFire,
      `rapid "${ev}" burst must be throttled to a single recipe emission`
    );
  }
});

test('HudView syncs aria-pressed & dynamic labels on toolbar toggles and keeps awards within the correct result panel', () => {
  const elements = new Map();
  const makeBtn = (id) => {
    const attrs = new Map();
    const classes = new Set();
    const el = {
      id,
      hidden: false,
      textContent: '',
      dataset: {},
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        toggle: (c, f) => {
          const next = f === undefined ? !classes.has(c) : Boolean(f);
          if (next) classes.add(c);
          else classes.delete(c);
          return next;
        },
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      querySelector: () => null,
    };
    elements.set(id, el);
    return el;
  };

  for (const id of ['btn-sound', 'btn-bgm', 'btn-ai', 'btn-pause', 'go-awards', 'duel-awards']) {
    makeBtn(id);
  }
  elements.get('duel-awards').hidden = true;

  const doc = {
    getElementById: (id) => elements.get(id) || null,
    querySelector: () => null,
  };

  const hud = new HudView(doc);
  hud.syncToolbar({
    state: 'paused',
    aiEnabled: true,
    soundEnabled: false,
    bgmEnabled: false,
    speedIdx: 0,
    duelMode: false,
    cameraMode: 'standard',
  });

  assert.equal(elements.get('btn-pause').getAttribute('aria-pressed'), 'true');
  assert.match(elements.get('btn-pause').getAttribute('aria-label'), /继续/);
  assert.equal(elements.get('btn-ai').getAttribute('aria-pressed'), 'true');
  assert.match(elements.get('btn-ai').getAttribute('aria-label'), /关闭 AI/);
  assert.equal(elements.get('btn-sound').getAttribute('aria-pressed'), 'false');
  assert.match(elements.get('btn-sound').getAttribute('aria-label'), /开启音效/);
  assert.equal(elements.get('btn-bgm').getAttribute('aria-pressed'), 'false');
  assert.match(elements.get('btn-bgm').getAttribute('aria-label'), /开启背景音乐/);

  hud.renderAwards('go-awards', []);
  hud.renderAwards('duel-awards', [
    { id: 'first_win', icon: '🏆', name: '首胜凯歌' },
    { id: 'mvp', icon: '⭐', name: '全场最佳' },
  ]);
  assert.equal(elements.get('go-awards').hidden, true);
  assert.equal(elements.get('duel-awards').hidden, false);
  assert.match(elements.get('duel-awards').textContent, /首胜凯歌/);
  assert.match(elements.get('duel-awards').textContent, /全场最佳/);

  hud.renderAwards('duel-awards');
  assert.equal(elements.get('duel-awards').hidden, true);
  assert.equal(elements.get('duel-awards').textContent, '');
  hud.destroy();
});

test('field textures reproduce without consuming match randomness or clipping a sample', () => {
  const random = Math.random;
  const sample = kind => {
    const task = fieldSamples(kind);
    for (let i = 0; i < 160; i++) {
      const { value, done } = task.next();
      if (done) return value;
    }
    assert.fail(kind + ' did not finish');
  };
  try {
    Math.random = () => { throw new Error('simulation RNG'); };
    for (const kind of ['bark', 'rain', 'river', 'splash', 'reeds', 'hoof', 'chick', 'cub', 'scree']) {
      const pcm = sample(kind);
      assert.ok(pcm.length > 2000 && pcm.every(x => Math.abs(x) < 1));
      assert.ok(pcm.some(x => Math.abs(x) > .05));
      assert.deepEqual(pcm, sample(kind));
    }
  } finally {
    Math.random = random;
  }
});

test('a lobby gesture unlocks audio without fetching battle recordings until an audible match', () => {
  const { ctx } = createStrictAudioContext();
  const engine = new SoundEngine();
  engine.ctx = ctx;
  ctx.decodeAudioData = () => {};
  engine._ensureGraph();
  const requests = [];
  engine.recordings.acquire = key => requests.push(key);
  engine.unlock();
  engine.listenToValley(null);
  engine.setEnabled(false);
  const world = { state: 'playing', getLocalMech: () => null };
  engine.listenToValley(world);
  assert.deepEqual(requests, []);
  engine.setEnabled(true);
  engine.listenToValley(world);
  assert.equal(requests[0], 'cuts');
  assert.ok(!engine.fieldFailed);
});

function shore() {
  const { ctx, sources, nodes } = createStrictAudioContext();
  ctx.createStereoPanner = () => ({ pan: {}, connect() {}, disconnect() {} });
  const engine = new SoundEngine();
  engine.ctx = ctx;
  const me = { team: 0, x: 1800, y: 1800, hp: 150, maxHp: 150, ownSkill: 'pulse' };
  const fish = { x: 1900, y: 1800, kind: 'heluo', alive: true };
  const w = {
    state: 'playing', simTime: 0, weather: { rain: 0, night: 1 },
    bushes: [{ x: 1820, y: 1800, r: 80 }], obstacles: [], zones: [], neutrals: [fish],
    hasSight: () => true,
    getLocalMech: () => me,
  };
  const step = () => {
    ctx.currentTime += .05;
    w.simTime += .05;
    engine.listenToValley(w);
  };
  for (let i = 0; i < 180 && engine.field?.buffers.size !== 9; i++) step();
  step();
  assert.equal(engine.field.buffers.size, 9);
  assert.ok(!engine.fieldFailed);
  return { engine, w, me, fish, step, ctx, nodes, sources, voices: engine.field.voices };
}

test('river follows the pilot, reeds quiet in rain and both give way to combat', () => {
  const { w, me, voices, engine, step } = shore();
  assert.deepEqual([...voices.keys()], ['river', 'reeds']);
  const mix = fieldMix(w, me);
  Object.assign(w, { camX: 3250, camY: 45, _camPeek: { active: true } });
  assert.deepEqual(fieldMix(w, me), mix);
  w.weather.rain = 1;
  step();
  assert.equal(voices.get('reeds').level, 0);
  const rain = voices.get('rain').level;
  me.combatDelay = 1;
  step();
  assert.ok(voices.get('rain').level < rain / 2 && voices.get('river').level < mix.river / 2);
  me.x = 3000;
  for (let i = 0; i < 14; i++) step();
  assert.deepEqual([...voices.keys()], ['rain']);
  engine.dispose();
});

test('wind follows the slopes, storms subside under attacks and snow quiets the reeds', () => {
  const { engine, w, me, step, voices } = shore();
  const clip = { duration: 13.6 };
  engine.field.recordings = { acquire() {}, buffers: new Map([['weather', clip]]) };
  Object.assign(w.weather, { condition: 'wind', strength: 1 });
  step();
  assert.equal(fieldMix(w, me).wind, 0);
  assert.ok(!voices.has('wind'));
  Object.assign(me, { x: 650, y: 2160 });
  step();
  const gust = voices.get('wind');
  assert.equal(gust.source.buffer, clip);
  assert.deepEqual(gust.source.args, [0, gust.source.loopStart]);
  assert.ok(gust.source.loop && gust.source.loopStart < gust.source.loopEnd);
  const west = gust.level;
  Object.assign(me, { x: 2950, y: 1440, team: 1 });
  step();
  assert.ok(west > 0 && west === voices.get('wind').level);
  Object.assign(w.weather, { condition: 'storm', rain: 1 });
  step();
  const { source, level: thunder } = voices.get('rumble');
  assert.ok(source.loop && source.loopStart > gust.source.loopEnd && source.loopEnd < 12.4);
  assert.deepEqual(source.args, [0, source.loopStart]);
  assert.equal(source.buffer, clip);
  me.combatDelay = 2;
  step();
  assert.ok(thunder > 0 && voices.get('rumble').level < thunder * .5);
  engine.setEnabled(false);
  assert.equal(voices.get('rumble').source, source, 'muting impacts must not restart thunder');
  engine.setBGMEnabled(false);
  assert.equal(voices.size, 0);
  Object.assign(w.weather, { condition: 'snow', rain: 0 });
  Object.assign(me, { x: 1800, y: 1800, combatDelay: 0 });
  engine.setEnabled(true);
  engine.setBGMEnabled(true);
  step();
  assert.deepEqual([...voices.keys()], ['river']);
  w.weather.strength = .5;
  step();
  const insects = voices.get('reeds').level;
  w.weather.condition = 'mist';
  step();
  assert.ok(insects > 0 && voices.get('reeds').level === 2 * insects);
  engine.dispose();
});

test('a changed forecast never replays thunder or a missed footfall when a decode completes', () => {
  const { engine, w, me, step, voices } = shore();
  const buffers = new Map();
  let requested;
  engine.field.recordings = { acquire(key) { requested = key; }, buffers };
  Object.assign(w.weather, { incoming: 'storm', arrival: 8 });
  step();
  assert.equal(requested, undefined);
  w.weather.arrival = 3;
  step();
  assert.equal(requested, 'weather');
  Object.assign(w.weather, { incoming: 'wind', arrival: 12, condition: 'snow', strength: 1 });
  Object.assign(me, { x: 576, y: 2150 });
  step();
  const walk = () => {
    for (let i = 0; i < 12; i++) { me.x += 6; step(); }
  };
  walk();
  buffers.set('weather', { duration: 13.6 });
  step();
  assert.ok(!voices.has('snow') && !voices.has('rumble'));
  me.pulsePushTime = 1;
  walk();
  me.pulsePushTime = 0;
  me.x += 500;
  step();
  assert.ok(!voices.has('snow'));
  const offsets = new Set();
  for (let i = 0; i < 3; i++) {
    walk();
    const { source } = voices.get('snow');
    assert.ok(!source.loop && source.buffer === buffers.get('weather'));
    const [, offset, duration] = source.args;
    assert.ok(offset >= 12.4 && offset + duration <= source.buffer.duration);
    offsets.add(offset);
    source.onended();
  }
  assert.equal(offsets.size, 3);
  w.zones = [{ kind: 'flood', delay: 0, life: 3, x: me.x, y: me.y, radius: 150 }];
  walk();
  assert.ok(voices.has('splash') && !voices.has('snow'));
  engine.dispose();
});

test('the two young answer separately, only if the listener saw both sides of the hand-off', () => {
  const { me, w, step, engine, voices } = shore();
  const parent = { id: 'adult', alive: true, homeX: 1700, x: 1740, y: 1790, habit: 'share' };
  const small = { id: 'near', alive: true, parentId: parent.id, parentIndex: 0, homeX: 1650,
    kind: 'fledgling', x: 1700, y: 1810, habit: 'share' };
  const other = { ...small, id: 'other', homeX: 1770, x: 1830 };
  w.neutrals = [parent, small, other];
  function meal(t) { parent.habitTime = t; step(); }
  for (const team of [0, 1]) {
    me.team = team;
    for (const kind of ['chick', 'cub']) {
      small.kind = other.kind = kind === 'chick' ? 'fledgling' : 'young_ape';
      for (let i = 0; i < 42; i++) {
        meal(i * .05);
        const sound = voices.get(kind);
        if (i === 8 || i === 29) {
          const side = i === 8 ? -1 : 1;
          assert.equal(Math.sign(sound.pan.pan.value), team ? -side : side);
          assert.ok(sound.gain.gain.value < .16);
          sound.source.onended();
        } else assert.ok(!sound);
      }
    }
  }
  const hidden = node => {
    w.hasSight = (team, animal) => animal !== node;
    return () => { w.hasSight = () => true; };
  };
  for (const interrupt of [
    () => hidden(parent), () => hidden(small),
    () => { me.combatDelay = 1; return () => { me.combatDelay = 0; }; },
    () => { me.hp = 36; return () => { me.hp = me.maxHp; }; },
    () => { parent.habit = 'home'; return () => { parent.habit = 'share'; }; },
    () => { small.alive = false; return () => { small.alive = true; }; },
    () => { w.obstacles = [{ x: 1750, y: 1805, r: 12 }]; return () => { w.obstacles = []; }; },
    () => { me.x = 2100; return () => { me.x = 1800; }; },
    () => { w.simTime += .5; return () => {}; },
    () => { engine.listenToValley(null); return () => {}; },
  ]) {
    meal(.33);
    const restore = interrupt();
    meal(.42);
    restore();
    meal(.46);
    assert.ok(!voices.has('cub'));
  }
  engine.dispose();
});

test('nearby fish bark once per visible strike, including replicated timers, without listening across a wall', () => {
  const { me, w, fish, voices, step, engine } = shore();
  fish.strike = { remaining: .72 };
  assert.ok(hearsCall(w, me, fish));
  assert.ok(!hearsCall(w, me, { ...fish, alive: false }));
  assert.ok(!hearsCall(w, me, { ...fish, obscured: true }));
  assert.ok(!hearsCall(w, me, { ...fish, x: 2033 }));
  assert.ok(!hearsCall({ ...w, hasSight: () => false }, me, fish));
  w.obstacles.push({ x: 1850, y: 1800, r: 20 });
  step();
  assert.ok(!voices.has('bark'));
  w.obstacles = [];
  fish.strike = { remaining: .58 };
  step();
  assert.ok(!voices.has('bark'), 'entering sight halfway through should not replay a call');
  for (const team of [0, 1]) {
    me.team = team;
    fish.strike = null;
    step();
    fish.strike = { remaining: .72 };
    step();
    const voice = voices.get('bark');
    assert.equal(Math.sign(voice.pan.pan.value), team ? -1 : 1);
    voice.source.onended();
    for (const remaining of [.72, .69, .37, .09]) {
      fish.strike = { remaining };
      step();
      assert.ok(!voices.has('bark'));
    }
  }
  engine.dispose();
});

test('a single visible hoof impact pans with the team, never replaying when sight or sound returns', () => {
  const { me, w, voices, step, engine } = shore();
  const hunter = { x: 1980, y: me.y, team: 1, ownSkill: 'hunt' };
  w.mechs = [me, hunter];
  const land = (change = {}) => {
    w.shockwaves = [{ style: 'hunt_q', hoof: { team: hunter.team }, x: hunter.x, y: hunter.y, alpha: .88, ...change }];
    step();
  };
  const silent = () => assert.ok(!voices.has('hoof') && !engine.fieldFailed);
  land({ alpha: .35 });
  silent();
  land({ style: 'hunt' });
  silent();
  hunter.x = 2081;
  land();
  silent();
  hunter.x = 1980;
  w.obstacles = [{ x: 1870, y: me.y, r: 18 }];
  land();
  silent();
  w.obstacles = [];
  step();
  silent();
  w.isMechStealthedFrom = () => true;
  land();
  silent();
  w.isMechStealthedFrom = () => false;
  step();
  silent();
  w.hasSight = () => false;
  land();
  w.hasSight = () => true;
  step();
  silent();
  engine.setEnabled(false);
  land();
  engine.setEnabled(true);
  step();
  silent();
  for (const team of [0, 1]) {
    me.team = team;
    hunter.team = 1 - team;
    land();
    const voice = voices.get('hoof');
    assert.equal(Math.sign(voice.pan.pan.value), team ? -1 : 1);
    assert.equal(voice.source.loop, false);
    voice.source.onended();
    step();
    silent();
  }
  me.ownSkill = 'hunt';
  w.mechs = [me, hunter];
  hunter.obscured = true;
  land({ x: me.x });
  silent();
  // A local beast standing in almost the same spot cannot unmask its
  // opposite number. Its own landing may precede the motion snapshot.
  w.mechs = [me];
  land({ x: me.x + 98, y: me.y - 98, hoof: { team: me.team } });
  assert.ok(voices.has('hoof'));
  assert.equal(voices.get('hoof').pan, null);
  engine.dispose();
});

test('only a fresh visible skip sounds, once per volley, independently of wading and the thrower', () => {
  for (const team of [0, 1]) {
    const { me, w, voices, step, engine } = shore();
    me.team = team;
    const bounce = (x = me.x + 80, alpha = .88) => {
      w.shockwaves = [{ style: 'skip', x, y: me.y, alpha }];
      step();
    };
    const quiet = () => assert.ok(!voices.has('skip') && !engine.fieldFailed);
    w.hasSight = () => false;
    bounce();
    w.hasSight = () => true;
    step();
    quiet();
    engine.setEnabled(false);
    bounce();
    engine.setEnabled(true);
    step();
    quiet();
    bounce(me.x + 420);
    bounce(me.x + 86, .33);
    w.obstacles = [{ x: me.x + 45, y: me.y, r: 12 }];
    bounce();
    w.obstacles = [];
    step();
    quiet();
    engine.field.play('splash', .1, false);
    bounce();
    const bell = voices.get('skip');
    assert.equal(Math.sign(bell.pan.pan.value), team ? -1 : 1);
    assert.ok(bell.source.playbackRate.value > 1.5);
    assert.equal(bell.source.buffer, voices.get('splash').source.buffer);
    bell.source.onended();
    bounce();
    quiet();
    for (let i = 0; i < 13; i++) step();
    quiet();
    bounce();
    assert.ok(voices.has('skip'));
    engine.dispose();
  }
});

test('splashes follow actual travel on water, skipping banks, wings, leaps and teleportation', () => {
  const { me, w, voices, step, engine } = shore();
  const walk = () => {
    const distance = me.x > 1800 ? -7 : 7;
    for (let i = 0; i < 10; i++) {
      me.x += distance;
      me.y += distance;
      step();
    }
  };
  w.zones = [{ kind: 'bank', x: 1800, y: 1800, radius: 142, life: 1, delay: 0 }];
  walk();
  w.zones = [];
  me.ownSkill = 'stone';
  walk();
  me.ownSkill = 'pulse';
  me.dashTimer = .2;
  walk();
  me.dashTimer = 0;
  me.x = me.y = 1800;
  step();
  assert.ok(!voices.has('splash'));
  walk();
  assert.ok(voices.has('splash'));
  engine.dispose();
});

test('only the listener on foot disturbs scree and water over the same stone replaces its sound', () => {
  for (const mirror of [false, true]) {
    const { me, w, voices, step, engine } = shore();
    me.x = mirror ? 2770 : 830;
    me.y = mirror ? 1310 : 2290;
    me.ownSkill = 'barrage';
    const walk = () => {
      for (let i = 0; i < 11; i++) {
        me.x += 6;
        step();
      }
    };
    walk();
    assert.ok(!voices.has('scree'));
    me.ownSkill = 'ghost';
    walk();
    assert.ok(voices.has('scree') && !voices.has('splash'));
    w.zones = [{ kind: 'flood', x: me.x, y: me.y, radius: 136, life: 3, delay: 0 }];
    walk();
    assert.ok(voices.has('splash'));
    engine.dispose();
  }
});

test('mute, pause, listener death, backgrounding and disposal leave no environmental sources connected', () => {
  const { engine, me, w, voices, step, sources } = shore();
  const buffers = engine.field.buffers;
  for (const stop of ['mute', 'pause', 'death', 'hide', 'menu', 'dispose']) {
    assert.ok(voices.size > 0);
    if (stop === 'mute') {
      engine.setEnabled(false);
      engine.setBGMEnabled(false);
    }
    if (stop === 'pause') { w.state = 'paused'; step(); }
    if (stop === 'death') { me.dead = true; step(); }
    if (stop === 'hide') engine.pauseForHidden();
    if (stop === 'menu') engine.listenToValley(null);
    if (stop === 'dispose') engine.dispose();
    assert.equal(voices.size, 0);
    assert.ok(sources.length && sources.every(s => s.stopped && s.disconnected && !s.onended));
    if (stop === 'dispose') break;
    w.state = 'playing';
    me.dead = false;
    engine.setEnabled(true);
    engine.setBGMEnabled(true);
    engine.resumeFromHidden();
    step();
    assert.equal(engine.field.buffers, buffers);
  }
});

test('a new stone landing underfoot replaces splashes, and a breach brings back water under the same step', () => {
  const { me, w, voices, step, engine } = shore();
  me.ownSkill = 'ghost';
  w.zones.push({ artId: 'causeway', kind: 'bank', x: me.x, y: me.y, radius: 86, delay: 0, life: 14 });
  for (let i = 0; i < 12; i++) { me.x += 6; step(); }
  assert.ok(voices.has('scree') && !voices.has('splash'));
  w.zones.length = 0;
  for (let i = 0; i < 12; i++) { me.x -= 6; step(); }
  assert.ok(voices.has('splash'));
  engine.dispose();
});

test('lock, mountain and enemy cues follow the projected ground and fade beyond each edge', () => {
  const camera = { camX: 2100, camY: 980, camZoom: 1, team: 0 };
  const view = { camera, logicalW: 1000, logicalH: 500 };
  const mix = (x, y = 980, kind = 'enemyUlt') => battleMix(kind, { x, y }, view);
  assert.equal(mix(2100).side, 0);
  assert.ok(mix(2500).side > 0 && mix(1800).side < 0);
  camera.team = 1;
  assert.ok(mix(2500).side < 0 && mix(1800).side > 0);
  camera.camZoom = 1.5;
  assert.ok(mix(2500).level < mix(2100).level);
  assert.ok(mix(2100, 1280).level < mix(2100).level);
  assert.equal(mix(3500, 980, 'mountainBreak').level, 0);
  assert.ok(mix(3500, 980, 'turretLock').level > .6);
  const { ctx, sources } = createStrictAudioContext();
  const pans = [];
  ctx.createStereoPanner = () => {
    const node = { pan: {}, connect() {}, disconnect() { this.done = true; } };
    pans.push(node);
    return node;
  };
  ctx.decodeAudioData = () => {};
  const engine = new SoundEngine();
  engine.ctx = ctx;
  engine._ensureGraph();
  engine.recordings.buffers.set('cuts', {});
  engine.playEvent('enemyUlt', { x: 3500, y: 980, skill: 'pulse' }, view);
  assert.equal(sources.length, 0);
  engine.playEvent('enemyUlt', { x: 2300, y: 980, skill: 'pulse' }, view);
  engine.playEvent('mountainBreak', { x: 1900, y: 980 }, view);
  engine.playEvent('spellblade', { skill: 'pulse', slot: 2 }, view);
  assert.equal(sources.length, 3, 'a remote drum cannot silence our own strike');
  assert.ok(pans[0].pan.value < 0 && pans[1].pan.value > 0);
  assert.equal(pans.length, 2);
  engine.playEvent('turretLock', { x: 2300, y: 980 }, view);
  assert.equal(pans.length, 4);
  assert.ok(pans.slice(2).every(p => p.pan.value < 0));
  for (const s of sources) s.onended();
  assert.ok(pans.every(p => p.done));
  assert.equal(engine.recordings.active.size, 0);
});

test('without a panner or samples, the mono fallback still softens an offscreen break', () => {
  const { ctx, sources, expCalls } = createStrictAudioContext();
  const engine = new SoundEngine();
  engine.ctx = ctx;
  engine._ensureGraph();
  const view = { camera: { camX: 1000, camY: 900, camZoom: 1, team: 0 }, logicalW: 800, logicalH: 450 };
  for (const x of [1300, 1600, 2500]) engine.playEvent('mountainBreak', { x, y: 900 }, view);
  assert.equal(sources.length, 2);
  const peaks = expCalls.map(c => c.val).filter(x => x > .001 && x < 1);
  assert.equal(peaks.length, 2);
  assert.ok(peaks[0] > peaks[1] && peaks[1] > 0);
});

test('volume preferences apply before unlock and survive independent mute, fade and re-enable cycles', () => {
  const engine = new SoundEngine();
  engine.setVolumes(.4, .6);
  assert.ok(!engine.ctx);
  const { ctx } = createStrictAudioContext();
  engine.ctx = ctx;
  engine._ensureGraph();
  const effects = engine._sfxBus;
  const music = engine._musicBus;
  assert.equal(effects.gain.value, .85 * .4);
  assert.equal(music.gain.value, .6);
  assert.equal(engine._bgmGain.destination, music);
  assert.equal(music.destination, ctx.destination);
  engine.setBGMEnabled(false);
  assert.equal(music.gain.value, 0);
  assert.equal(effects.gain.value, .85 * .4);
  engine.setVolumes(.25, .75);
  engine.setEnabled(false);
  assert.equal(effects.gain.value, 0);
  assert.equal(music.gain.value, 0);
  engine.setBGMEnabled(true);
  engine.setEnabled(true);
  engine._fadeBgm(.12, .3);
  assert.equal(music.gain.value, .75);
  assert.equal(effects.gain.value, .85 * .25);
  engine.setVolumes(Number.NaN, 2);
  assert.equal(effects.gain.value, .85 * .25);
  assert.equal(music.gain.value, 1);
  engine.setVolumes(-5, 0);
  assert.equal(effects.gain.value, 0);
  assert.equal(music.gain.value, 0);
  engine.dispose();
  assert.equal(music.disconnected, 1);
  assert.equal(effects.disconnected, 1);
});

test('wind and river share the score output, attack cues and footsteps use the effects output', () => {
  const { engine, voices, step } = shore();
  const river = voices.get('river').gain;
  assert.equal(river.destination.gain.value, .85);
  assert.equal(river.destination.destination, engine._musicBus);
  engine.field.play('hoof', .2, false);
  assert.equal(voices.get('hoof').gain.destination, engine._sfxBus);
  engine.setVolumes(0, .8);
  step();
  assert.equal(voices.get('river').gain.destination.destination.gain.value, .8);
  assert.equal(voices.get('hoof').gain.destination.gain.value, 0);
  engine.setVolumes(.7, 0);
  step();
  assert.equal(voices.get('hoof').gain.destination.gain.value, .85 * .7);
  assert.equal(engine._musicBus.gain.value, 0);
  engine.dispose();
});

test('the listening point moves with a broadcast or living ally, never a free minimap peek', () => {
  const { engine, w, me, voices, step } = shore();
  Object.assign(me, { x: 3110, y: 370 });
  Object.assign(w, { camX: 1800, camY: 1800, _camPeek: { active: true } });
  step();
  assert.equal(engine.field.listener, me);
  assert.equal(voices.get('river').level, 0);
  Object.assign(w, { aiEnabled: true, cinema: { automatic: true }, _camPeek: null });
  step();
  assert.notEqual(engine.field.listener, me);
  assert.ok(voices.get('river').level > .1);
  const ear = engine.field.listener;
  for (let i = 0; i < 12; i++) {
    w.camX += 12;
    w.camY += 12;
    step();
  }
  assert.equal(engine.field.listener, ear);
  assert.equal(ear.x, w.camX);
  assert.equal(ear.y, w.camY);
  assert.ok(!voices.has('splash'), 'a moving camera has no feet');
  const rival = { ...me, team: 1, heroIdx: 7 };
  Object.assign(w, { mechs: [me, rival], _camAlly: 7, _camPeek: { active: true } });
  w.cinema.automatic = false;
  step();
  assert.equal(engine.field.listener, rival);
  assert.equal(voices.has('river'), false, 'cutting to the dry bank stops the old river loop');
  me.dead = true;
  Object.assign(w, { cinema: null, duelMode: true, _camAlly: 7, _camPeek: null });
  step();
  assert.equal(engine.field.listener, ear);
  assert.equal(ear.full, false);
  Object.assign(w, { _camAlly: null });
  step();
  assert.equal(engine.field.listener, null);
  me.dead = false;
  step();
  assert.equal(engine.field.listener, me);
  engine.dispose();
});

test('the score ignores hidden fights and low-pass releases to the new stage without touching faders', () => {
  const { w, me, engine, ctx, step } = shore();
  engine.setVolumes(.42, .61);
  const advance = () => { w.simTime += .25; step(); };
  const music = engine._bgmFilter.frequency;
  const fx = engine._sfxFilter.frequency;
  const ambience = engine._ambientBus.gain;
  const first = music.value;
  const boss = { isBoss: true, x: 1800, y: 1800, hp: 1, maxHp: 1000, alive: true };
  w.neutrals = [boss];
  w.hasSight = () => false;
  w.mechs = [me, { team: 1, x: me.x, y: me.y, combatDelay: 3 }];
  advance();
  assert.equal(music.value, first);
  w.hasSight = () => true;
  advance();
  const fight = music.value;
  assert.ok(fight > first && ambience.value < .85);
  Object.assign(w, { aiEnabled: true, cinema: { automatic: true, slow: .45 }, camX: me.x, camY: me.y });
  step();
  assert.equal(music.value, 650);
  assert.equal(fx.value, 650);
  w.simTime = 421;
  engine.setBGMMood({ danger: true });
  advance();
  assert.equal(music.value, 650);
  engine.setBGMMood({});
  w.cinema.automatic = false;
  advance();
  assert.equal(fx.value, ctx.sampleRate / 2);
  w.cinema = null;
  step();
  assert.ok(music.value > fight);
  assert.equal(fx.value, ctx.sampleRate / 2);
  assert.equal(engine._musicBus.gain.value, .61);
  assert.equal(engine._sfxBus.gain.value, .85 * .42);
  w.finale = { time: .3 };
  step();
  assert.equal(fx.value, 650);
  engine.listenToValley(w, { _reducedMotion: true });
  assert.equal(fx.value, ctx.sampleRate / 2);
  w.duelMode = true;
  step();
  assert.equal(fx.value, ctx.sampleRate / 2);
  engine.listenToValley(null);
  assert.equal(music.value, first);
  engine.dispose();
});

test('a camera cast is mirrored and a distant lock cannot duck the score for a spectator', () => {
  const { ctx } = createStrictAudioContext();
  const engine = new SoundEngine();
  engine.ctx = ctx;
  engine._ensureGraph();
  const view = { camera: { camX: 1000, camY: 1500, camZoom: 1, team: 1 }, logicalW: 800, logicalH: 500 };
  let cast, warning;
  engine.recordings = {
    cast(skill, slot, mix) { cast = { skill, slot, mix }; return true; },
    warn() { warning = true; },
  };
  engine.playEvent('fieldCast', { x: 1200, y: 1500, skill: 'pulse', slot: 2 }, view);
  assert.equal(cast.skill, 'pulse');
  assert.equal(cast.slot, 2);
  assert.ok(cast.mix.side < 0);
  engine.playEvent('fieldLock', { x: 3300, y: 1500 }, view);
  assert.ok(!warning);
  engine.recordings = null;
  engine.dispose();
});

test('only the strongest contact in a volley sounds, without silencing a separate danger signal', () => {
  const heard = [];
  const world = { drainEvents: () => ({
    soundEvents: [{ type: 'impact', arg: IMPACT.AID }, { type: 'turretLock', arg: 'gate' },
      { type: 'impact', arg: IMPACT.HEAVY }, { type: 'impact', arg: IMPACT.WAVE }],
    vibrateEvents: [],
  }) };
  drainAppWorldAudioAndHaptics({ world, playSound: (...args) => heard.push(args) });
  assert.deepEqual(heard, [['turretLock', 'gate'], ['impact', IMPACT.HEAVY]]);
  const { ctx, sources } = createStrictAudioContext();
  const engine = new SoundEngine();
  engine.ctx = ctx;
  engine._ensureGraph();
  for (const kind of Object.values(IMPACT)) {
    ctx.currentTime += .25;
    const before = sources.length;
    engine.playImpact(kind);
    const sounded = sources.length;
    assert.ok(sounded > before, kind);
    engine.playImpact(kind);
    engine.playImpact(IMPACT.WAVE);
    assert.equal(sources.length, sounded);
  }
  engine.enabled = false;
  ctx.currentTime += .25;
  const count = sources.length;
  engine.playImpact(IMPACT.HEAVY);
  assert.equal(sources.length, count);
});

test('an early race only reaches the foreground near a known tree under attack', () => {
  const me = { team: 0, x: 50, y: 50 };
  const base = { kind: 'base', team: 1, x: 120, y: 110, underAttackCd: .7 };
  const w = { simTime: 205, structures: [base], hasSight: () => false };
  assert.equal(scorePhase(w, me), 0);
  w.hasSight = () => true;
  assert.equal(scorePhase(w, me), 2);
  base.x = 930;
  assert.equal(scorePhase(w, me), 0);
  base.x = 120;
  base.underAttackCd = 0;
  assert.equal(scorePhase(w, me), 0);
  base.underAttackCd = 1;
  base.team = me.team;
  w.hasSight = () => false;
  assert.equal(scorePhase(w, me), 2);
  w.practice = true;
  assert.equal(scorePhase(w, me), 0);
});
