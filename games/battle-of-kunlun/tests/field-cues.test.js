import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_WILDLIFE, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { recordNote, validBattleEntry } from '../js/core/battle-log.js';
import { leaveCue } from '../js/core/field-events.js';
import { CUE_LIMIT, CUE_STYLES, isFieldCue } from '../js/core/field-cues.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { SimulationWorld } from '../js/engine/world.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';
import { GuestSyncState, encodeWorldSnapshot, prepareBroadcastContext } from '../js/net/sync.js';
import { observedField } from '../js/render/scouting.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { practiceForNote, selectFieldNotes } from '../js/ui/field-notes.js';
import { drawFieldCues } from '../js/render/field-cues.js';
import { stepStructuresAndNeutrals } from '../js/engine/objectives.js';
import { enterCombat } from '../js/core/team-sight.js';
import { SoundEngine } from '../js/audio/sound-engine.js';

function match(team = 0) {
  const w = new SimulationWorld();
  const players = [{ id: 0, team: 0, heroIdx: 2 }, { id: 1, team: 1, heroIdx: 8 }];
  w.startMultiplayer({ players, localPlayerId: team });
  w.state = 'playing';
  return w;
}

test('a personal encounter outranks generic casts and opens a reproducible two-way drill on either side', () => {
  for (const team of [0, 1]) for (const subject of ['slide', 'sink', 'trample', 'transfer']) {
    const w = match(team);
    const m = w.getLocalMech();
    w.hasSight = () => true;
    recordNote(w, m, 'ultimate');
    recordNote(w, m, subject);
    recordNote(w, m, subject);
    const log = w.battleLogs[team];
    const [note] = selectFieldNotes(log, m);
    assert.equal(note.target, subject);
    assert.equal(log.filter(row => row.target === subject).length, 1);
    assert.ok(validBattleEntry(log.at(-1), 0));
    assert.ok(!validBattleEntry({ ...log.at(-1), target: [subject] }, 0));
    assert.ok(!w.battleLogs[1 - team].some(row => row.target === subject));
    const drill = practiceForNote(note, m);
    const distances = [];
    for (const bank of [false, true]) {
      const world = createPracticeWorld({ ...drill, team, bank });
      const target = world.mechs[1], x = target.x, y = target.y;
      const outcomes = [];
      world.onFieldEvent = event => outcomes.push(event.kind);
      assert.ok(castPracticeSkill(world, 0));
      for (let i = 0; i < 12; i++) world.advanceFrame(1 / 30);
      distances.push(Math.hypot(target.x - x, target.y - y));
      assert.equal(outcomes.includes(subject), !bank, subject);
      assert.equal(world.vfxArcs.some(a => a.style === subject), !bank, subject);
      for (let i = 0; i < 31; i++) world.advanceFrame(1 / 30);
      assert.ok(!world.vfxArcs.some(isFieldCue));
    }
    if (subject === 'slide') assert.ok(distances[0] > distances[1] + 25);
    if (subject === 'sink' || subject === 'transfer') assert.ok(distances[0] < distances[1] - 25);
  }
});

test('sight cannot be recovered for an unwitnessed contact, even after taking over the camera', () => {
  const w = match();
  Object.assign(w, { duelMode: false, aiEnabled: true, cinema: { automatic: true } });
  const from = { x: 304, y: 400 }, to = { x: 370, y: 437 };
  w.hasSight = (team, p) => team === 1 || p.x === from.x;
  leaveCue(w, 'spread', from, to);
  assert.equal(observedField(w, 0).vfxArcs.length, 1);
  w.cinema.automatic = false;
  assert.equal(observedField(w, 0).vfxArcs.length, 0);
  w.cinema.automatic = true;
  assert.equal(observedField(w, 0).vfxArcs.length, 1);
  w.aiEnabled = false;
  w.hasSight = () => true;
  assert.equal(observedField(w, 0).vfxArcs.length, 0);
  assert.equal(observedField(w, 1).vfxArcs.length, 1);
  w.isMechStealthedFrom = () => true;
  leaveCue(w, 'transfer', { ...from, team: 1, heroIdx: 7 }, to);
  w.isMechStealthedFrom = () => false;
  assert.equal(observedField(w, 0).vfxArcs.length, 0);
  w.hasSight = (team, p) => p.x !== from.x;
  assert.equal(observedField(w, 1).vfxArcs.length, 0);
});

test('bounded strokes use private full and lean packets and clear on fog, including a turned guest', () => {
  assert.ok(ARENA_WILDLIFE.length < 64);
  for (const includeSlow of [false, true]) {
    const host = match(), guest = match(1);
    const sync = new GuestSyncState();
    const from = { x: 510, y: 610 }, to = { x: 800, y: 710 };
    host.hasSight = team => team === 1;
    for (const style of CUE_STYLES) leaveCue(host, style, from, to);
    assert.equal(host.vfxArcs.length, CUE_LIMIT);
    const send = world => decodeStateBin(encodeStateBin({ meta: { round: 1, tick: 1 }, world }, { includeSlow }));
    for (const visible of [true, false]) {
      host.hasSight = (team, p) => visible || p.x !== to.x;
      const opts = { includeSlow, sharedCtx: prepareBroadcastContext(host) };
      assert.equal(encodeWorldSnapshot(host, opts, 0).cues, undefined);
      const world = encodeWorldSnapshot(host, opts, 1);
      const packet = send(world);
      assert.ok(packet && validWorld(packet.world));
      assert.equal(packet.world.cues?.length, visible ? 6 * CUE_LIMIT : undefined);
      assert.deepEqual(packet.world.cues, world.cues);
      sync.applyWorldToSimulation(guest, packet.world, { localId: 1, dt: .04 });
      const arcs = sceneForTeam(guest, 1).vfxArcs;
      assert.equal(arcs.length, visible ? CUE_LIMIT : 0);
      if (!visible) continue;
      assert.deepEqual([arcs[0].x1, arcs[0].y2], [WORLD_W - from.x, WORLD_H - to.y]);
      assert.equal(arcs[0].style, 'slide');
      for (const cues of [[12, 80, 5, 6, 7, 8], [1, 0, 5, 6, 7, 8], [1, 83, 1, 2, 3, 4],
        [1, 10, 1, 2, WORLD_W + 1, 5], [1, 2, 3], [...world.cues, ...world.cues]]) {
        assert.equal(validWorld({ ...world, cues }), false);
        assert.equal(send({ ...world, cues }), null);
      }
    }
  }
});

test('physical foley is audible once, only for witnessed contacts within the actual framed camera', () => {
  const w = match();
  const sound = new SoundEngine(), clips = [];
  sound.recordings = { strike: (name, ...args) => clips.push([name, args.at(-1).side]) };
  const renderer = { logicalW: 900, logicalH: 500, camera: { camX: 500, camY: 500, camZoom: 1, team: 0 } };
  const contact = (style, x, mask, enabled = true) => {
    w.simTime += 1;
    w.vfxArcs.length = 0;
    leaveCue(w, style, { x: 500, y: 500 }, { x, y: 500 }, mask);
    sound._playContact(w, renderer, enabled);
    w.vfxArcs = w.vfxArcs.map(a => ({ ...a }));
    sound._playContact(w, renderer, enabled);
  };
  w.hasSight = () => true;
  contact('slide', 600, 2);
  contact('trample', 1510, 1);
  contact('slide', 350, 1, false);
  contact('slide', 350, 1);
  contact('transfer', 650, 1);
  assert.deepEqual(clips.map(c => c[0]), ['wash', 'drum']);
  assert.ok(clips[0][1] < 0 && clips[1][1] > 0);
});

test('step back from a real lock on either side: steam hides a quiet pilot, attacking or bare ground cannot', () => {
  for (const team of [0, 1]) for (const trial of ['quiet', 'attack', 'open']) {
    const drill = practiceForNote({ target: 'lostLock' }, { heroIdx: 0 });
    assert.equal(drill.subject, 'lostLock');
    const w = createPracticeWorld({ ...drill, team, bank: trial === 'open' });
    const pilot = w.getLocalMech(), gate = w.structures[0], before = pilot.hp;
    assert.equal(gate.lockedTargetId, pilot.id);
    assert.equal(w.zones.some(z => z.kind === 'steam'), trial !== 'open');
    const events = [];
    w.onFieldEvent = e => events.push(e.kind);
    if (trial === 'attack') assert.ok(castPracticeSkill(w, -1, team ? Math.PI : 0));
    pilot.targetAngle = team ? 0 : Math.PI;
    pilot.moveThrottle = 1;
    for (let i = 0; i < 32; i++) w.advanceFrame(1 / 60);
    assert.ok(Math.hypot(pilot.x - gate.x, pilot.y - gate.y) < gate.attackRange);
    assert.equal(events.filter(k => k === 'lostLock').length, trial === 'quiet' ? 1 : 0);
    assert.equal(gate.lockedTargetId, trial === 'quiet' ? null : pilot.id);
    assert.equal(pilot.hp === before, trial === 'quiet');
    const arc = w.vfxArcs.find(a => a.style === 'lostLock');
    if (trial === 'quiet') assert.equal(arc.witnesses, 1 << team);
    else assert.ok(!arc);
  }
});

test('a bot can reach real cover before the first beam, without changing the first lock or exposure rules', () => {
  for (const team of [0, 1]) {
    const w = createPracticeWorld({ heroIdx: 5, team, scene: 'river', subject: 'lostLock' });
    const pilot = w.getLocalMech(), gate = w.structures[0];
    w.practice = null;
    w.aiEnabled = true;
    pilot.skillCooldowns.fill(4);
    assert.equal(gate.lockedTargetId, pilot.id);
    assert.equal(w.ai.decideForMech(w, pilot).reason, '借雾断锁');
    let lockBreaks = 0;
    w.onFieldEvent = event => { if (event.kind === 'lostLock') lockBreaks++; };
    for (let i = 0; i < 17; i++) w.advanceFrame(1 / 60);
    assert.equal(lockBreaks, 1);
    assert.equal(pilot.hp, pilot.maxHp);
  }
});

test('memory gives the selected contact one clean beat even beside a newer slide', () => {
  const engine = new SoundEngine(), clips = [];
  engine.recordings = { strike: (name, ...args) => clips.push([name, args.at(-1).side]) };
  const renderer = { logicalW: 900, logicalH: 500, camera: { camX: 500, camY: 500, camZoom: 1, team: 0 } };
  const slide = { x1: 500, y1: 500, x2: 400, y2: 500, style: 'slide', maxLife: .82, life: .8 };
  const shot = { presentation: 'memory', simTime: .5, index: 0, vfxArcs: [slide],
    reel: { best: { turn: 'ram' }, peak: 1, times: [.5, 1] } };
  engine._playContact(shot, renderer, true);
  assert.equal(clips.length, 0);
  shot.vfxArcs.unshift({ ...slide, style: 'transfer', x2: 620, life: .61 });
  shot.index = 1;
  for (let i = 0; i < 6; i++) {
    shot.simTime = 1 + i / 60;
    engine._playContact(shot, renderer, true);
  }
  assert.equal(clips.length, 1);
  assert.equal(clips[0][0], 'drum');
  assert.ok(clips[0][1] > 0);
});

test('only an actual hit during prior exposure in steam earns a private retry, for either bank', () => {
  for (const team of [0, 1]) for (const mode of ['hit', 'dry', 'shield', 'quiet', 'scout']) {
    const world = createPracticeWorld({ heroIdx: 5, team, scene: 'river', subject: 'lostLock' });
    const pilot = world.getLocalMech(), gate = world.structures[0];
    world.practice = null;
    const before = pilot.hp;
    const fog = world.zones.find(z => z.kind === 'steam');
    if (mode !== 'dry') Object.assign(fog, { x: pilot.x, y: pilot.y });
    if (mode !== 'scout' && mode !== 'quiet') enterCombat(pilot);
    if (mode === 'scout') world.mechs.push({ ...pilot, x: pilot.x + 75, team: 1 - team, id: 'scout' });
    if (mode === 'shield') {
      pilot.shieldTimer = 3;
      pilot.shieldCharges = 1;
    }
    stepStructuresAndNeutrals(world, 1 / 60);
    const notes = () => world.battleLogs[team].filter(row => row.target === 'exposed');
    assert.equal(notes().length, 0);
    gate.atkCd = 0;
    stepStructuresAndNeutrals(world, 1 / 60);
    assert.equal(pilot.hp < before, ['hit', 'dry', 'scout'].includes(mode), mode);
    assert.equal(notes().length, mode === 'hit' ? 1 : 0, mode);
    assert.ok(!world.battleLogs[1 - team].some(row => row.target === 'exposed'));
    if (mode === 'hit') {
      assert.ok(validBattleEntry(notes()[0], 0));
      const [note] = selectFieldNotes(world.battleLogs[team], pilot);
      assert.equal(note.target, 'exposed');
      assert.equal(practiceForNote(note, pilot).subject, 'lostLock');
      gate.atkCd = 0;
      stepStructuresAndNeutrals(world, 1 / 60);
      assert.equal(notes().length, 1);
    }
  }
});

test('a skid stays below bodies while a contact rises once and fades before the trail', () => {
  const starts = [];
  const ctx = new Proxy({ globalAlpha: 1, translate(x) { starts.push(x); } },
    { get: (obj, key) => obj[key] ?? (() => {}) });
  const view = { inView: x => x < 500, reduced: true };
  const arcs = ['slide', 'retaliation', 'transfer', 'sink', 'transfer'].map((style, i) =>
    ({ style, x1: 0, y1: 10, x2: 100 + i * 100, y2: 10, maxLife: .82, life: .75 }));
  assert.ok(drawFieldCues(ctx, arcs, view));
  assert.deepEqual(starts, [100, 400]);
  drawFieldCues(ctx, arcs, view, true);
  assert.deepEqual(starts, [100, 400, 200, 300]);
  for (const arc of arcs) arc.life = .17;
  drawFieldCues(ctx, arcs, view, true);
  assert.equal(starts.length, 4);
  assert.ok(!drawFieldCues(ctx, arcs.slice(0, 1), view));
});
