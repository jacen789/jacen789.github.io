import test from 'node:test';
import assert from 'node:assert/strict';

import { SoundEngine } from '../js/audio/sound-engine.js';
import { HudView } from '../js/ui/hud.js';

function createStrictAudioContext() {
  const nodes = [];
  const sources = [];
  const expCalls = [];

  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: () => {},
    linearRampToValueAtTime: () => {},
    setTargetAtTime: () => {},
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
        onended: null,
        started: false,
        stopped: false,
        start() { this.started = true; },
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

test('SoundEngine throttles high-frequency combat and pickup SFX bursts', () => {
  const { ctx, sources } = createStrictAudioContext();
  const engine = new SoundEngine();
  engine.ctx = ctx;
  engine._ensureGraph();

  // Rapid burst of eat sounds -> only first plays within throttle window
  const beforeEat = sources.length;
  for (let i = 0; i < 6; i++) engine.playEat(i % 4);
  assert.equal(sources.length - beforeEat, 1, 'rapid eat burst must be throttled to 1 sound');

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
