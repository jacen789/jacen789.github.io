import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  DEFAULT_G,
  computeCircularVelocity,
  computeSystemTelemetry,
  predictOrbitPath,
} from '../js/physics/integrator.js';
import {
  computePluckBrightness,
  createString,
  detectStringCrossings,
  evalStringDisplacement,
  findStringEndpointNear,
  segmentIntersection,
  stepStrings,
  stringLength,
} from '../js/physics/strings.js';
import { computeEquipotentialContours } from '../js/physics/field.js';
import { listPresets } from '../js/physics/presets.js';
import { OrbitalWorld } from '../js/physics/world.js';
import { ROOT_NOTES, SCALES, mapLengthToNote, mapRadiusToNote } from '../js/audio/scales.js';
import { SynthEngine } from '../js/audio/synth-engine.js';
import { decodeScene, encodeScene } from '../js/io/serializer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(APP_ROOT, '..');

test('Yoshida 4th-order symplectic integrator conserves energy and angular momentum on Chenciner-Montgomery figure8', () => {
  const world = new OrbitalWorld();
  world.loadPreset('figure8');

  const initialE = world.telemetry.total;
  const initialL = world.telemetry.angularMomentum;

  for (let i = 0; i < 1200; i++) {
    world.step(1 / 60);
  }

  const finalE = world.telemetry.total;
  const relDrift = Math.abs(finalE - initialE) / Math.max(1, Math.abs(initialE));
  assert.ok(relDrift < 1e-4, `Expected relative energy drift < 1e-4, got ${relDrift}`);
  assert.ok(Math.abs(world.telemetry.angularMomentum - initialL) < 1e-2, 'Angular momentum should remain conserved');
});

test('Yoshida4 integration is algebraically time-reversible under negative timeScale', () => {
  const world = new OrbitalWorld();
  world.loadPreset('figure8');
  const startBodies = world.bodies.map((b) => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy }));

  for (let i = 0; i < 180; i++) {
    world.step(1 / 60);
  }

  world.timeScale = -1.0;
  for (let i = 0; i < 180; i++) {
    world.step(1 / 60);
  }

  for (let i = 0; i < startBodies.length; i++) {
    const dx = Math.abs(world.bodies[i].x - startBodies[i].x);
    const dy = Math.abs(world.bodies[i].y - startBodies[i].y);
    const dvx = Math.abs(world.bodies[i].vx - startBodies[i].vx);
    const dvy = Math.abs(world.bodies[i].vy - startBodies[i].vy);
    assert.ok(dx < 1e-3 && dy < 1e-3, `Body ${i} position should reverse within 1e-3px (got dx=${dx}, dy=${dy})`);
    assert.ok(dvx < 1e-2 && dvy < 1e-2, `Body ${i} velocity should reverse cleanly (got dvx=${dvx}, dvy=${dvy})`);
  }
});

test('all 6 presets initialize with balanced center-of-mass momentum and circular helper produces bound orbits', () => {
  const presets = listPresets();
  assert.equal(presets.length, 6);

  for (const preset of presets) {
    const world = new OrbitalWorld();
    world.loadPreset(preset.id);
    assert.ok(world.bodies.length >= 3, `Preset ${preset.id} must have >= 3 bodies`);
    const tel = computeSystemTelemetry(world.bodies, world.G, world.softening);
    assert.ok(Math.hypot(tel.comVx, tel.comVy) < 1e-6, `Preset ${preset.id} COM velocity must be ~0`);
  }

  const laplace = new OrbitalWorld();
  laplace.loadPreset('laplace');
  const circ = computeCircularVelocity(220, 0, laplace.bodies, laplace.G, laplace.softening);
  assert.ok(circ.speed > 50, 'Circular speed should be positive');
  const pred = predictOrbitPath(
    laplace.bodies,
    { x: 220, y: 0, vx: circ.vx, vy: circ.vy, mass: 10 },
    { G: laplace.G, softening: laplace.softening, steps: 240 }
  );
  assert.equal(pred.bound, true, 'Circular velocity should predict a bound orbit');
});

test('swept segment intersection catches fast string crossings without tunneling and respects cooldown', () => {
  const hit = segmentIntersection(0, -100, 0, 100, -50, 0, 50, 0);
  assert.ok(hit && hit.hit);
  assert.ok(Math.abs(hit.t - 0.5) < 1e-9 && Math.abs(hit.u - 0.5) < 1e-9);
  assert.equal(segmentIntersection(0, -100, 0, -10, -50, 0, 50, 0), null);

  const str = createString({ id: 1, x1: -100, y1: 0, x2: 100, y2: 0 });
  const body = { id: 7, x: 0, y: 40, vx: 0, vy: 450, mass: 18, fixed: false };
  const cooldownMap = new Map();

  const ev1 = detectStringCrossings([body], [{ x: 0, y: -40 }], [str], 1.0, cooldownMap, 0.16);
  assert.equal(ev1.length, 1);
  assert.ok(str.vibration > 0.25 && str.glow === 1.0);

  // Within cooldown window should suppress duplicate trigger
  const ev2 = detectStringCrossings([body], [{ x: 0, y: -40 }], [str], 1.08, cooldownMap, 0.16);
  assert.equal(ev2.length, 0);

  const vibBefore = str.vibration;
  stepStrings([str], 0.25);
  assert.ok(str.vibration < vibBefore, 'Standing-wave amplitude should decay over time');
});

test('inelastic mergers conserve total linear momentum and reduce body count', () => {
  const world = new OrbitalWorld();
  world.mergers = true;
  world.G = DEFAULT_G;
  world.addBody({ x: -3, y: 0, vx: 120, vy: 20, mass: 30, r: 10, fixed: false }, { recordUndo: false });
  world.addBody({ x: 3, y: 0, vx: -60, vy: 80, mass: 15, r: 8, fixed: false }, { recordUndo: false });

  const pxBefore = 30 * 120 + 15 * -60;
  const pyBefore = 30 * 20 + 15 * 80;

  const { mergerEvents } = world.step(1 / 60);
  assert.equal(mergerEvents.length, 1);
  assert.equal(world.bodies.length, 1);

  const merged = world.bodies[0];
  assert.equal(merged.mass, 45);
  assert.ok(Math.abs(merged.mass * merged.vx - pxBefore) < 1e-6);
  assert.ok(Math.abs(merged.mass * merged.vy - pyBefore) < 1e-6);
  assert.ok(world.shockwaves.length >= 1 && world.particles.length >= 1);
});

test('predictOrbitPath differentiates bound orbits from hyperbolic escape and detects string hits', () => {
  const world = new OrbitalWorld();
  world.addBody({ x: 0, y: 0, vx: 0, vy: 0, mass: 600, r: 24, fixed: true }, { recordUndo: false });
  world.addString({ x1: 0, y1: -240, x2: 0, y2: 240 }, { recordUndo: false });

  const circ = computeCircularVelocity(180, 0, world.bodies, world.G, world.softening);
  const boundPred = predictOrbitPath(
    world.bodies,
    { x: 180, y: 0, vx: circ.vx, vy: circ.vy, mass: 8 },
    { G: world.G, softening: world.softening, steps: 260, strings: world.strings }
  );
  assert.equal(boundPred.bound, true);
  assert.ok(boundPred.points.length > 200);
  assert.ok(boundPred.stringHits.length >= 1, 'Bound circular orbit should cross string along x=0');

  const escapePred = predictOrbitPath(
    world.bodies,
    { x: 180, y: 0, vx: 0, vy: circ.speed * 2.1, mass: 8 },
    { G: world.G, softening: world.softening, steps: 120 }
  );
  assert.equal(escapePred.bound, false, 'Exceeding escape velocity should predict unbound orbit');
});

test('computeEquipotentialContours extracts finite isoline segments around gravitational wells', () => {
  const world = new OrbitalWorld();
  world.loadPreset('binary');
  const contours = computeEquipotentialContours(
    world.bodies,
    { minX: -500, maxX: 500, minY: -350, maxY: 350 },
    { G: world.G, softening: world.softening, cols: 36, rows: 24, levels: 6 }
  );
  assert.ok(contours.length >= 4);
  for (const level of contours) {
    assert.ok(level.segments.length > 0);
    for (const seg of level.segments) {
      assert.equal(seg.length, 4);
      assert.ok(seg.every(Number.isFinite));
    }
  }
});

test('scale quantizer maps shorter strings to higher frequencies across all scales and roots', () => {
  for (const scaleId of Object.keys(SCALES)) {
    for (const rootKey of Object.keys(ROOT_NOTES)) {
      const shortNote = mapLengthToNote(90, scaleId, rootKey);
      const longNote = mapLengthToNote(420, scaleId, rootKey);
      assert.ok(shortNote.freq >= 50 && shortNote.freq <= 4500);
      assert.ok(longNote.freq >= 50 && longNote.freq <= 4500);
      assert.ok(shortNote.freq >= longNote.freq, `${scaleId}/${rootKey}: short string must not be lower than long string`);
      assert.ok(shortNote.label.length >= 2);
    }
  }
  const peri = mapRadiusToNote(140, 'lydian', 'C');
  assert.ok(Number.isFinite(peri.freq) && peri.freq > 100);
});

test('Base64URL scene serializer round-trips OrbitalWorld cleanly and rejects malformed payloads', () => {
  const world = new OrbitalWorld();
  world.loadPreset('slingshot');
  const hash = encodeScene(world, { scaleId: 'hirajoshi', rootKey: 'A', timbre: 'bell' });
  assert.ok(hash.startsWith('scene='));

  const decoded = decodeScene(`#${hash}`);
  assert.ok(decoded);
  assert.equal(decoded.bodies.length, world.bodies.length);
  assert.equal(decoded.strings.length, world.strings.length);
  assert.equal(decoded.scaleId, 'hirajoshi');
  assert.equal(decoded.rootKey, 'A');
  assert.equal(decoded.timbre, 'bell');

  assert.equal(decodeScene(''), null);
  assert.equal(decodeScene('#scene=not_valid_base64!!!'), null);
});

test('all orbital-synth and portal ES modules import cleanly in Node and satisfy zero-build/color hygiene', async () => {
  const jsFiles = [path.join(REPO_ROOT, 'js', 'portal.js')];
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile() && ent.name.endsWith('.js')) jsFiles.push(p);
    }
  }
  walk(path.join(APP_ROOT, 'js'));
  assert.ok(jsFiles.length >= 12);

  for (const file of jsFiles) {
    const mod = await import(pathToFileURL(file).href);
    assert.ok(mod, `Module ${path.relative(REPO_ROOT, file)} should import cleanly in Node`);
  }

  const staticFiles = [
    'index.html',
    'README.md',
    'orbital-synth/index.html',
    'orbital-synth/manifest.webmanifest',
    'orbital-synth/sw.js',
    'orbital-synth/css/orbital-synth.css',
  ];

  const bannedColors = ['#a855f7', '#c084fc', '#e879f9', '#818cf8', '#7c3aed', '#6366f1'];
  const rootAbsHrefRe = /(?:href|src)=["']\/(?!\/)/i;

  for (const rel of staticFiles) {
    const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    const lower = content.toLowerCase();
    for (const hex of bannedColors) {
      assert.equal(lower.includes(hex), false, `${rel} must not contain banned purple hex ${hex}`);
    }
    assert.equal(rootAbsHrefRe.test(content), false, `${rel} must not use root-absolute href/src paths`);
  }
});

test('all 5 conservative presets hold < 1e-6 energy drift over 15s, distinct string pitches, and >= 12 crossings', () => {
  const conservativeIds = ['laplace', 'figure8', 'binary', 'slingshot', 'lagrange'];
  const presets = listPresets();

  for (const id of conservativeIds) {
    const preset = presets.find((p) => p.id === id);
    assert.ok(preset, `Preset ${id} should exist`);
    const world = new OrbitalWorld();
    world.loadPreset(id);

    const noteLabels = world.strings.map((s) =>
      mapLengthToNote(stringLength(s), preset.scale, preset.root).label
    );
    const uniqueNotes = new Set(noteLabels);
    assert.equal(
      uniqueNotes.size,
      noteLabels.length,
      `Preset ${id} should assign distinct pitches to every string (got ${noteLabels.join(',')})`
    );

    let hits = 0;
    let peri = 0;
    let maxDrift = 0;
    for (let i = 0; i < 900; i++) {
      const ev = world.step(1 / 60);
      hits += ev.stringEvents.length;
      peri += ev.periEvents.length;
      if (world.energyDrift > maxDrift) maxDrift = world.energyDrift;
    }

    assert.ok(maxDrift < 1e-6, `Preset ${id} max energy drift should be < 1e-6 (got ${maxDrift})`);
    assert.ok(hits >= 12, `Preset ${id} should produce >= 12 crossings in 15s (got ${hits})`);
    if (id === 'slingshot') {
      assert.ok(peri >= 2, `Slingshot preset should trigger >= 2 periapsis chimes (got ${peri})`);
    }
  }
});

test('loadPreset pre-warms frame-zero orbital trails while keeping simTime=0 and energyDrift=0', () => {
  const world = new OrbitalWorld();
  world.loadPreset('laplace');
  assert.equal(world.simTime, 0);
  assert.equal(world.energyDrift, 0);

  for (const body of world.bodies) {
    if (!body.fixed) {
      const trail = world.trails.get(body.id);
      assert.ok(trail && trail.length >= 20, `Body ${body.id} should have >= 20 pre-warmed trail points`);
    }
  }
});

test('3-mode Fourier string displacement is asymmetric for edge plucks and computePluckBrightness scales edge>center', () => {
  const str = createString({ id: 1, x1: 0, y1: 0, x2: 200, y2: 0 });
  str.vibration = 1.0;
  str.phase = 0.35;
  str.pluckU = 0.18;

  const leftDisp = evalStringDisplacement(str, 0.2);
  const rightDisp = evalStringDisplacement(str, 0.8);
  assert.ok(Math.abs(leftDisp - rightDisp) > 0.5, 'Off-center pluck should excite asymmetric 2nd/3rd harmonics');

  const edgeBright = computePluckBrightness(0.08);
  const centerBright = computePluckBrightness(0.5);
  assert.ok(edgeBright > centerBright + 0.4, `Edge pluck (${edgeBright}) must be brighter than center (${centerBright})`);
});

test('findStringEndpointNear locates pins and moveStringEndpoint tunes string geometry cleanly', () => {
  const world = new OrbitalWorld();
  const s = world.addString({ x1: -100, y1: 20, x2: 120, y2: 20 }, { recordUndo: false });
  const hitA = findStringEndpointNear(world.strings, -94, 24, 16);
  assert.ok(hitA && hitA.string.id === s.id && hitA.end === 'a');

  const hitB = findStringEndpointNear(world.strings, 118, 16, 16);
  assert.ok(hitB && hitB.string.id === s.id && hitB.end === 'b');
  assert.equal(findStringEndpointNear(world.strings, 0, 120, 16), null);

  world.moveStringEndpoint(s.id, 'b', 40, 20);
  assert.equal(Math.round(stringLength(s)), 140);
});

test('SynthEngine disconnects every temporary audio graph node when voices end (zero leaked nodes)', () => {
  const nodes = [];
  const trackNode = (extra = {}) => {
    const node = {
      connectedCount: 0,
      disconnected: false,
      connect() {
        this.connectedCount++;
      },
      disconnect() {
        this.disconnected = true;
      },
      ...extra,
    };
    nodes.push(node);
    return node;
  };

  const makeParam = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
  });

  const oscs = [];
  const mockCtx = {
    state: 'running',
    currentTime: 0,
    sampleRate: 44100,
    destination: trackNode(),
    createGain: () => trackNode({ gain: makeParam() }),
    createBiquadFilter: () => trackNode({ type: 'lowpass', Q: makeParam(), frequency: makeParam() }),
    createStereoPanner: () => trackNode({ pan: makeParam() }),
    createDynamicsCompressor: () =>
      trackNode({ threshold: makeParam(), knee: makeParam(), ratio: makeParam(), attack: makeParam(), release: makeParam() }),
    createAnalyser: () => trackNode({ fftSize: 256, smoothingTimeConstant: 0.8 }),
    createConvolver: () => trackNode({ buffer: null }),
    createDelay: () => trackNode({ delayTime: makeParam() }),
    createChannelMerger: () => trackNode(),
    createBuffer: (_ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => trackNode({ buffer: null, start() {}, stop() {} }),
    createOscillator: () => {
      const osc = trackNode({
        type: 'sine',
        frequency: makeParam(),
        detune: makeParam(),
        start() {},
        stop() {},
        onended: null,
      });
      oscs.push(osc);
      return osc;
    },
  };

  const synth = new SynthEngine();
  synth.ctx = mockCtx;
  synth._buildMasterBus();
  const busNodeCount = nodes.length;

  for (const timbre of ['harp', 'bell', 'pluck', 'pad']) {
    synth.setTimbre(timbre);
    synth.playStringPluck({ freq: 440, intensity: 0.8, pan: 0.2, brightness: 0.85 });
  }
  synth.playPeriapsisChime({ freq: 880, intensity: 0.5, pan: -0.2 });
  synth.playMergerChord({ freq: 220, pan: 0 });

  assert.equal(synth.activeVoices, 6);
  for (const osc of oscs) {
    if (typeof osc.onended === 'function') osc.onended();
  }
  assert.equal(synth.activeVoices, 0);

  const voiceNodes = nodes.slice(busNodeCount);
  assert.ok(voiceNodes.length >= 20);
  for (const n of voiceNodes) {
    assert.equal(n.disconnected, true, 'Every temporary voice node must disconnect onended');
  }
});

