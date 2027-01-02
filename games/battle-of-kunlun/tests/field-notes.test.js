import assert from 'node:assert/strict';
import test from 'node:test';
import { HERO_ROSTER, getHeroKit } from '../js/core/constants.js';
import { localBattleLog, recordNote, validBattleEntry } from '../js/core/battle-log.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { SimulationWorld } from '../js/engine/world.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec.js';
import { GuestSyncState, encodeWorldSnapshot } from '../js/net/sync.js';
import { observedField } from '../js/render/scouting.js';
import { ComboLesson } from '../js/engine/combo-lesson.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { notePractices, practiceForNote, selectFieldNotes } from '../js/ui/field-notes.js';
import { matchFilter } from '../js/ui/battle-log.js';

test('all beasts earn a sourced account of using their art, never from selecting it or trying it while unavailable', () => {
  const w = new SimulationWorld();
  for (const h of HERO_ROSTER) {
    const pilot = w.startSolo({ heroIdx: h.idx, team: h.idx % 2, aiEnabled: false, rosterSeed: 37 });
    w.state = 'playing';
    w.simTime = 83;
    const log = localBattleLog(w);
    pilot.skillCooldowns[2] = 1;
    assert.equal(activateHeroSkill(w, pilot, 2), false);
    assert.deepEqual(selectFieldNotes(log, pilot), []);
    pilot.skillCooldowns[2] = 0;
    assert.ok(activateHeroSkill(w, pilot, 2, 0));
    const [note] = selectFieldNotes(log, pilot);
    assert.equal(note.name, h.name);
    assert.equal(note.side, '我');
    assert.deepEqual(practiceForNote(note, pilot), {
      heroIdx: h.idx, scene: 'combo', lessonMode: 'watch', subject: 'F', label: '看 F · ' + getHeroKit(h.idx)[2].name,
    });
    assert.equal(note.time, '01:23');
    assert.equal(note.event, '使出「' + getHeroKit(h.idx)[2].name + '」');
    assert.ok(note.chapter && note.quote && note.idea);
    assert.ok(validBattleEntry(log[0], 0));
    assert.equal(matchFilter(log[0], 'all'), false);
    assert.equal(matchFilter(log[0], 'note'), true);
    recordNote(w, pilot, 'ultimate');
    assert.equal(log.filter(r => r.kind === 'note').length, 1);
  }
});

test('a dry capture offers Q then F instead of the default attack, even from the rival side', () => {
  for (const team of [0, 1]) {
    const local = { team, heroIdx: 4 };
    const [seen] = selectFieldNotes([{ kind: 'note', team: 1 - team, actor: 1, target: 'slowCatch', at: 22 }], local);
    const [drill] = notePractices(seen, local);
    assert.equal(drill.heroIdx, 1);
    assert.equal(drill.subject, 'counter');
    const simulation = createPracticeWorld({ ...drill, teaching: true, team: 0, coreMod: 0 });
    const demo = new ComboLesson(simulation, drill.lessonMode);
    assert.deepEqual(demo.steps.map(s => s.key), ['Q', 'F']);
    const gap = () => Math.hypot(demo.pilot.x - demo.round.rival.x, demo.pilot.y - demo.round.rival.y);
    const start = gap();
    for (let i = 0; i < 800 && !demo.round.done; i++) demo.advance(.04);
    assert.ok(demo.round.done && gap() < start);
  }
});

test('expanded field notes keep the terrain drill and offer only relevant demonstrations', () => {
  const local = { team: 0, heroIdx: 4 };
  for (const [idx, target, scene, subject] of [
    [1, 'waterCatch', 'river', 'trait'], [1, 'feather', 'river', 'Q'],
    [6, 'echo', 'weather', 'trait'], [10, 'shore', 'river', 'trait'],
    [10, 'mound', 'jungle'], [10, 'twig', 'river'],
  ]) {
    const [note] = selectFieldNotes([{ kind: 'note', team: 1, actor: idx, target, at: 8 }], local);
    const options = notePractices(note, local);
    assert.equal(options[0].scene, scene);
    assert.equal(options.length, subject ? 2 : 1);
    if (subject) {
      assert.equal(options[1].heroIdx, idx);
      assert.equal(options[1].lessonMode, 'watch');
      assert.equal(options[1].subject, subject);
    }
  }
  const [note] = selectFieldNotes([{ kind: 'note', team: 1, actor: 17, target: 'scatter', at: 12 }], local);
  assert.equal(practiceForNote(note, local).subject, 'Q');
});

function river(team) {
  const w = new SimulationWorld();
  w.startMultiplayer({
    players: [{ id: 0, heroIdx: 10, team }, { id: 1, heroIdx: 4, team: 1 - team }],
    localPlayerId: 0,
  });
  w.state = 'playing';
  const bird = w.getLocalMech();
  const rival = w.getHumanMech(1);
  const sign = team ? -1 : 1;
  w.hasSight = () => true;
  function advance(frames) {
    for (let i = 0; i < frames; i++) stepBeastSkills(w, 1 / 60);
  }
  function cast(offset = 0) {
    const here = { x: 1800 + offset, y: 1800 + offset, spawnProtectTimer: 0, combatDelay: 4 };
    Object.assign(bird, here, { x: here.x - 270 * sign, y: here.y + 50 * sign });
    Object.assign(rival, here, { hp: rival.maxHp });
    bird.skillCooldowns.fill(0);
    w.simTime += 9;
    assert.ok(activateHeroSkill(w, bird, 0, Math.atan2(-50 * sign, 270 * sign)));
    advance(60);
    const fresh = w.zones.findLast(z => z.artId === 'stone_q');
    assert.equal(fresh.twig, undefined, 'a fresh bank gives no clue about the previous visit');
    advance(134);
    return fresh;
  }
  return { w, bird, rival, cast, advance };
}

test('a twig surfaces only on a return to the same stretch of river and replaces the generic story without changing the bank', () => {
  for (const team of [0, 1]) {
    const { w, bird, cast, advance } = river(team);
    const log = localBattleLog(w);
    recordNote(w, bird, 'ultimate');
    const first = cast();
    assert.equal(first.twig, undefined);
    assert.match(selectFieldNotes(log, bird)[0].event, /衔石/);
    const again = cast();
    assert.ok(again.twig);
    assert.equal(again.radius, first.radius);
    assert.equal(again.life, first.life);
    assert.equal(selectFieldNotes(log, bird).length, 1);
    assert.match(selectFieldNotes(log, bird)[0].event, /赤足/);
    assert.equal(cast(160).twig, undefined, 'another shoal cannot inherit the detail');
    advance(120);
    assert.deepEqual(w.zones.map(z => z.artId), ['sandbar'], 'a later stone on another shoal preserves the earlier one');
    w.startSolo({ heroIdx: 10 });
    assert.equal(w.getLocalMech().lastRiverStone, undefined);
    assert.deepEqual(localBattleLog(w), []);
  }
});

test('a private first cast stays private even if the rival sees the second landing and the ground itself', () => {
  for (const team of [0, 1]) {
    const { w, bird, rival, cast } = river(team);
    w.isMechStealthedFrom = u => u === bird;
    cast();
    assert.deepEqual(w.battleLogs[rival.team], []);
    w.isMechStealthedFrom = () => false;
    cast();
    assert.ok(observedField(w, team).zones[0].twig);
    assert.equal(observedField(w, rival.team).zones[0].twig, false);
    assert.equal(encodeWorldSnapshot(w, {}, 1).areas[0].twig, undefined);
    assert.deepEqual(w.battleLogs[rival.team].map(r => r.target), ['shore']);
    cast();
    assert.ok(observedField(w, rival.team).zones[0].twig);
    assert.deepEqual(w.battleLogs[rival.team].map(r => r.target), ['shore', 'twig']);
  }
});

test('the revealed offering needs no new entity, owner ID or history in either kind of snapshot', () => {
  const { w, cast } = river(1);
  cast();
  cast();
  const game = new SimulationWorld(), sync = new GuestSyncState();
  for (const includeSlow of [true, false]) {
    const raw = encodeWorldSnapshot(w, { includeSlow }, 1);
    assert.ok(validWorld(raw));
    const packet = encodeStateBin({ meta: { round: 1, tick: 47, simTime: 1000 }, world: raw });
    const decoded = decodeStateBin(packet).world;
    assert.deepEqual(decoded.areas, raw.areas);
    const [bank] = decoded.areas;
    assert.ok(bank.twig && !('caster' in bank) && !('sharedTwig' in bank));
    sync.applyWorldToSimulation(game, decoded);
    assert.ok(game.zones[0].twig);
    for (const bad of [{ twig: 1 }, { delay: .2 }, { life: 4 }, { artId: 'stone' }]) {
      assert.equal(validWorld({ ...raw, areas: [{ ...bank, ...bad }] }), false);
    }
  }
});

test('the report ignores practice, fog, unrelated heroes and arbitrary note text', () => {
  const { w, bird, rival } = river(0);
  w.hasSight = (team, target) => target === bird;
  recordNote(w, bird, 'shore', { x: 800, y: 800 });
  assert.deepEqual(w.battleLogs[rival.team], []);
  const [entry] = localBattleLog(w);
  assert.ok(validBattleEntry(entry, 0));
  for (const target of ['echo', 'hello', 'feather', undefined, {}]) {
    assert.equal(validBattleEntry({ ...entry, target }, 0), false);
  }
  recordNote(w, rival, 'twig');
  w.practice = { scene: 'river' };
  recordNote(w, bird, 'ultimate');
  assert.deepEqual(localBattleLog(w), [entry]);
});
