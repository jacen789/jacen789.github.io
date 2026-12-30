import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationWorld } from '../js/engine/world.js';
import { observedField } from '../js/render/scouting.js';
import { MatchReel, memoryScene, projectMemory } from '../js/render/match-reel.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { WORLD_W } from '../js/core/constants.js';
import { Director } from '../js/core/director.js';

function pair(team = 0) {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ heroIdx: 1, team, rosterSeed: 91 });
  const rival = w.mechs.find(m => m.team !== team);
  const tape = new MatchReel(team);
  w.mechs = [pilot, rival];
  Object.assign(pilot, { x: 2050, y: 2070, spawnProtectTimer: 0 });
  Object.assign(rival, { x: 2180, y: 2130, spawnProtectTimer: 0 });
  const save = t => { w.simTime = t; tape.sample(observedField(w, team)); };
  return { w, pilot, rival, tape, save };
}

test('one hotter moment replaces the first including a wrapped lead and a bounded tail', () => {
  const { w, pilot, rival, tape, save } = pair();
  for (let i = 0; i <= 260; i++) {
    if (i === 21) rival.hp -= 15;
    if (i === 136) {
      pilot.kills += 2;
      w.openPasses = 8;
      w.structures[0].hp = 995;
      w.shockwaves.push({ x: 2110, y: 2110, style: 'blaze', color: '#ffa541', radius: 90, maxRadius: 105, alpha: .76 });
    }
    save(i / 10);
    save(i / 10 + .012);
    w.shockwaves.length = 0;
  }
  assert.equal(tape.recorded, 261);
  assert.equal(tape.length, 101);
  assert.equal(tape.peak, 50);
  assert.ok(tape.ready);
  for (let i = 0; i < tape.length; i++) assert.ok(Math.abs(tape.times[i] - (86 + i) / 10) < .001);
  const size = Object.values(tape).reduce((n, entry) => n + (entry.byteLength || 0), 0);
  assert.ok(size > 0 && size < 190000, 'fixed storage including the rolling lead: ' + size);
  const scene = memoryScene(tape);
  w.mechs.length = 0;
  w.openPasses = 0;
  w.structures[0].hp = 0;
  scene.simTime = tape.times[50];
  projectMemory(scene, 0, false);
  assert.equal(scene.slow, true);
  assert.equal(scene.shockwaves[0].color, '#ffa541');
  assert.equal(scene.shockwaves[0].style, 'blaze');
  assert.equal(scene.openPasses, 8);
  assert.equal(scene.structures[0].hp, 995);
  assert.equal(scene.mechs.length, 2);
  const before = scene.simTime;
  projectMemory(scene, .1, false);
  assert.ok(scene.simTime - before < .04);
  const quiet = memoryScene(tape);
  quiet.simTime = before;
  projectMemory(quiet, .1, true);
  assert.equal(quiet.simTime, before + .1);
  assert.equal(quiet.slow, false);
  assert.equal(quiet.camZoom, .95);
  assert.equal(projectMemory(quiet, 6, true), false);
});

test('memory keeps both sides oriented, never interpolates through concealment, a gate or a death', () => {
  for (const team of [0, 1]) {
    const { w, pilot, rival, tape, save } = pair(team);
    save(0);
    pilot.x += 24;
    save(.1);
    pilot.x += 600;
    rival.ghostTimer = 5;
    rival.x = 3999;
    save(.2);
    save(.3);
    pilot.dead = true;
    save(.4);
    assert.equal(tape.data.includes(3999), false);
    const scene = memoryScene(tape);
    projectMemory(scene, .05, true);
    const first = sceneForTeam(scene, team).mechs.find(m => m.team === team);
    assert.ok(Math.abs(first.x - (team ? WORLD_W - 2062 : 2062)) < .1);
    projectMemory(scene, .1, true);
    assert.equal(scene.mechs.find(m => m.team === team).x, 2074);
    projectMemory(scene, .11, true);
    assert.deepEqual(scene.mechs.map(m => m.team), [team]);
    projectMemory(scene, .16, true);
    assert.equal(scene.mechs.length, 0);
    assert.equal(w.simTime, .4);
  }
});

test('no capture in a room, a drill or a frozen report, full cast only in an explicit cinema', () => {
  const { w, pilot, rival, tape, save } = pair();
  w.duelMode = true;
  save(1);
  w.duelMode = false;
  w.practice = {};
  save(2);
  w.practice = null;
  w.state = 'gameover';
  save(3);
  assert.equal(tape.recorded, 0);
  assert.ok(!tape.ready);
  w.state = 'playing';
  w.aiEnabled = true;
  w.cinema = new Director(pilot, false);
  rival.ghostTimer = 4;
  save(4);
  save(4.1);
  assert.ok(tape.ready);
  const scene = memoryScene(tape);
  projectMemory(scene, 0, false);
  assert.equal(scene.mechs.length, 2);
});

test('the reel keeps the visible crop phase at the shot, never the live undergrowth or an unseen gap', () => {
  const { w, tape, save } = pair();
  const plots = w.bushes.filter(b => b.wood);
  const [open, leaf, flower, fruit, hidden] = plots;
  w.hasSight = (_, at) => at !== hidden;
  for (const [i, amount] of [24, 128, 198, 255, 24].entries()) w.foliage[plots[i].id] = amount;
  save(0);
  w.foliage.fill(255);
  save(.1);
  save(.2);
  const scene = memoryScene(tape);
  const phases = () => [open, leaf, flower, fruit, hidden].map(p => scene.foliage[p.id]);
  assert.ok(tape.ready);
  projectMemory(scene, 0, true);
  assert.deepEqual(phases(), [28, 128, 192, 255, 255]);
  projectMemory(scene, .11, true);
  assert.deepEqual(phases(), [255, 255, 255, 255, 255]);
});
