import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_W, WORLD_H } from '../js/core/constants.js';
import { hiddenFrom } from '../js/core/team-sight.js';
import { SimulationWorld } from '../js/engine/world.js';
import { observedField } from '../js/render/scouting.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { activateHeroSkill, stepMechSkillTimers } from '../js/engine/skills.js';
import { showBossEvent, damageNeutral } from '../js/engine/neutrals.js';
import { audience, Director, HIGHLIGHT, OPENING } from '../js/core/director.js';
import { followAlly, projectShot } from '../js/engine/world-camera.js';

function watch(team = 0, heroIdx = 6) {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team, heroIdx, rosterSeed: 63, aiEnabled: true });
  const film = w.cinema = new Director(pilot, false);
  const foes = w.mechs.filter(m => m.team !== team);
  return { w, pilot, film, foes };
}

test('only the cinema render can see the opposite bank, for either orientation', () => {
  for (const team of [0, 1]) {
    const { w, foes: [foe] } = watch(team);
    foe.ghostTimer = 8;
    assert.ok(hiddenFrom(w, foe, team));
    const screen = sceneForTeam(observedField(w, team), team);
    const actor = screen.mechs.find(m => m.id === foe.id);
    assert.ok(actor);
    assert.equal(screen.isMechStealthedFrom(actor, team), false);
    assert.ok(hiddenFrom(w, foe, team));
    for (const [prop, value] of [['duelMode', true], ['practice', {}], ['aiEnabled', false], ['cinema', null]]) {
      const before = w[prop];
      w[prop] = value;
      assert.equal(audience(w), null);
      assert.ok(!observedField(w, team).mechs.includes(foe));
      w[prop] = before;
    }
    w.startSolo({ aiEnabled: true });
    assert.equal(w.cinema, null);
    assert.equal(w.finale, null);
  }
});

test('a four-second hold and a smooth crane shot precede a new duel, then widen for a crowd', () => {
  const { w, pilot, film, foes } = watch();
  w.structures = w.neutrals = [];
  projectShot(w, 0);
  assert.equal(w.camX, WORLD_W / 2);
  assert.equal(w.camY, WORLD_H / 2);
  const ally = w.mechs.find(m => m.team === pilot.team && m !== pilot);
  Object.assign(ally, { x: 2100, y: 1300 });
  Object.assign(foes[0], { x: 2200, y: 1300, hp: 8 });
  film.tick(w, OPENING, false);
  projectShot(w, 1);
  assert.ok(w.camX < 800 && !film.fly);
  // The last rendered position can lag behind a quick turn.
  w.camX += 73;
  w.camY -= 49;
  w.camZoom = .94;
  const previous = [w.camX, w.camY, w.camZoom];
  film.tick(w, 1.3, false);
  projectShot(w, 1 / 60);
  assert.deepEqual([w.camX, w.camY, w.camZoom], previous);
  assert.ok(film.fly && w.camX < 800);
  assert.equal(film.current.zoom, 1.12);
  const inFlight = [w.camX, w.camY, w.camZoom];
  w.snapCameraToLocal();
  assert.deepEqual([w.camX, w.camY, w.camZoom], inFlight);
  film.tick(w, .55, false);
  projectShot(w, .55);
  assert.ok(w.camX > 850 && w.camX < 1900);
  film.tick(w, .8, false);
  projectShot(w, .8);
  assert.ok(Math.abs(w.camX - 2150) < 50);
  for (const enemy of foes) Object.assign(enemy, { x: 2200, y: 1400 });
  film.tick(w, .21, false);
  assert.equal(film.current.zoom, .82);
  assert.ok(followAlly(w, ally.heroIdx));
  const x = w.camX;
  film.tick(w, 5, false);
  projectShot(w, 1);
  assert.equal(w.camX, x);
  assert.ok(!film.automatic);
});

test('the drum counts distinct damaged heroes, not repeated beats or protected spawns', () => {
  const { w, pilot, film, foes } = watch();
  film.intro = 0;
  Object.assign(pilot, { x: 1700, y: 1700 });
  for (const [i, m] of foes.entries()) Object.assign(m, {
    x: 1700 + i * 12, y: 1780, spawnProtectTimer: i < 2 ? 0 : 1, shieldTimer: 0,
  });
  assert.equal(pilot.ownSkill, 'pulse');
  assert.ok(activateHeroSkill(w, pilot, 2));
  stepMechSkillTimers(w, pilot, .01);
  assert.equal(film.casts.get(pilot.id).victims.size, 2);
  assert.equal(film.slow, 0);
  foes[2].spawnProtectTimer = 0;
  pilot.pulseCd = 0;
  stepMechSkillTimers(w, pilot, .01);
  assert.equal(film.slow, HIGHLIGHT);
  film.tick(w, .45, false);
  film.defeat(pilot, foes[1], 'triple');
  assert.match(film.caption, /破三敌/);
  assert.equal(film.slow, 0);
  film.tick(w, 11.55, false);
  film.defeat(pilot, foes[2], 'shutdown');
  assert.equal(film.slow, HIGHLIGHT);
  film.tick(w, .01, true);
  projectShot(w, .01);
  assert.equal(w.camZoom, 1);
  assert.equal(film.slow, 0);
});

test('boss chapters use the real spawn and final blow, even if the corpse returns home', () => {
  const { w, pilot, film } = watch();
  film.intro = 0;
  const boss = w.neutrals.find(c => c.kind === 'overlord');
  Object.assign(boss, { alive: true, hp: 1, x: boss.homeX + 30 });
  const x = boss.x;
  showBossEvent(w, boss, { phase: 'spawn' });
  assert.match(film.caption, /穷奇出山/);
  assert.equal(film.slow, 0);
  damageNeutral(w, boss, 10, pilot.id);
  assert.match(film.caption, /夺牙/);
  assert.equal(film.event.x, x);
  assert.equal(film.slow, HIGHLIGHT);
  const quiet = w.cinema = new Director(pilot, true);
  assert.equal(quiet.intro, 0);
  quiet.defeat(pilot, null, 'triple');
  assert.equal(quiet.slow, 0);
  assert.ok(quiet.caption);
});
