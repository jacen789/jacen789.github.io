import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_W, WORLD_H } from '../js/core/constants.js';
import { hiddenFrom } from '../js/core/team-sight.js';
import { SimulationWorld } from '../js/engine/world.js';
import { fireBarrageSalvo } from '../js/engine/projectiles.js';
import { observedField } from '../js/render/scouting.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { activateHeroSkill, stepMechSkillTimers } from '../js/engine/skills.js';
import { showBossEvent, damageNeutral } from '../js/engine/neutrals.js';
import { audience, Director, HIGHLIGHT, OPENING, rateClash, screenSubject } from '../js/core/director.js';
import { followAlly, projectShot } from '../js/engine/world-camera.js';
import { handleSoloGameOverSession } from '../js/game-session.js';

function watch(team = 0, heroIdx = 6) {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team, heroIdx, rosterSeed: 63, aiEnabled: true });
  const film = w.cinema = new Director(pilot, false);
  const foes = w.mechs.filter(m => m.team !== team);
  return { w, pilot, film, foes };
}

test('screenings and repeat handoffs leave records alone, ordinary AI assistance still counts', () => {
  const { w, pilot } = watch();
  pilot.kills = 12;
  const results = [];
  const app = {
    world: w, bestKills: 3, input: { resetInputs() {} }, theater: { finish() {} },
    _handleSkillAim() {}, toggleLeaderboard() {}, syncPauseUI() {},
    career: { recordMatch(entry) { results.push(entry); } },
  };
  handleSoloGameOverSession(app);
  assert.equal(app.bestKills, 3);
  assert.equal(results.length, 0);
  w.cinema = null;
  app.theater.hasReturned = true;
  w.aiEnabled = false;
  handleSoloGameOverSession(app);
  assert.equal(app.bestKills, 3);
  assert.equal(results.length, 0);
  app.theater.hasReturned = false;
  w.aiEnabled = true;
  pilot.kills = 2;
  handleSoloGameOverSession(app);
  assert.equal(results.length, 1);
  assert.equal(results[0].usedAI, true);
  assert.equal(results[0].kills, 2);
});

test('a stalking approach attracts the lens only while moving under cover', () => {
  for (const team of [0, 1]) {
    const { w, pilot, film, foes: [foe] } = watch(team);
    const root = w.bushes[20 + team];
    const sign = team ? -1 : 1;
    Object.assign(w, { mechs: [pilot, foe], neutrals: [], structures: [], minions: [] });
    Object.assign(pilot, { x: root.x, y: root.y, lastSpeed: 155, combatDelay: 0, dirX: sign, dirY: 0 });
    Object.assign(foe, { x: root.x + sign * 325, y: root.y });
    const rate = () => {
      const out = { score: -1 };
      rateClash(w, pilot, out, audience(w));
      return out.score;
    };
    const stalking = rate();
    pilot.dirX = -sign;
    assert.ok(stalking > rate());
    pilot.dirX = sign;
    pilot.combatDelay = 6;
    assert.ok(stalking > rate());
    pilot.combatDelay = 0;
    assert.ok(hiddenFrom(w, pilot, foe.team));
    w.aiEnabled = false;
    assert.ok(stalking > rate() && hiddenFrom(w, pilot, foe.team));
  }
});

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

test('taking all ten seats in turn preserves actors, airborne arrows and team sight', () => {
  const { w, pilot } = watch();
  const others = w.mechs.filter(m => m !== pilot);
  const before = w.mechs.map(m => [m.id, m.team, m.heroIdx, m.coreMod, m.hp, m.x, m.y]);
  fireBarrageSalvo(w, pilot);
  const arrow = w.barrageArrows[0];
  let previous = pilot;
  for (const target of [...others, pilot]) {
    w.aiEnabled = true;
    w.cinema = new Director(previous, true);
    assert.ok(followAlly(w, target.heroIdx));
    previous.input.attackHeld = target.input.fQueued = true;
    assert.ok(w.takeSpectatorSeat());
    w.aiEnabled = false;
    w.cinema = null;
    assert.equal(w.getLocalMech(), target);
    assert.equal(w.getHumanMech(0), target);
    assert.equal(w.mechs.filter(m => m.kind === 'local').length, 1);
    assert.equal(previous.kind, 'bot');
    assert.equal(w.getMechById(arrow.owner), pilot);
    assert.ok(w.barrageArrows.includes(arrow));
    assert.ok(!previous.input.attackHeld && !target.input.fQueued);
    assert.deepEqual(w.activeBotSpecs.map(s => s.heroIdx).sort(),
      w.mechs.filter(m => m.kind === 'bot').map(m => m.heroIdx).sort());
    const foe = w.mechs.find(m => m.team !== target.team);
    foe.ghostTimer = 5;
    assert.ok(!observedField(w, target.team).mechs.includes(foe));
    assert.equal(followAlly(w, foe.heroIdx), false);
    previous = target;
  }
  assert.deepEqual(w.mechs.map(m => [m.id, m.team, m.heroIdx, m.coreMod, m.hp, m.x, m.y]), before);
});

test('screening follows all ten including respawns without changing the battle or the pilot', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ aiEnabled: true, team, rosterSeed: 121 });
    w.cinema = new Director(pilot, true);
    const seen = new Set();
    for (let i = 0; i < 10; i++) {
      assert.ok(followAlly(w, 'next'));
      seen.add(w._camAlly ?? pilot.heroIdx);
      assert.equal(w.getLocalMech(), pilot);
    }
    assert.equal(seen.size, 10);
    const rival = w.mechs.find(m => m.team !== team);
    Object.assign(rival, { x: 2150, y: 1280, dead: true, respawnTimer: .15 });
    w.state = 'paused';
    assert.ok(followAlly(w, rival.heroIdx));
    const focus = screenSubject(w, pilot);
    assert.equal(focus, rival);
    assert.equal(sceneForTeam(observedField(w, team, focus), team).localMechId, rival.id);
    assert.equal(w.localMechId, pilot.id);
    assert.equal(w.camX, rival.x);
    w.state = 'playing';
    w.snapCameraToLocal(); // The original pilot returned to its spring.
    w.updateCamera(.1);
    assert.equal(w._camAlly, rival.heroIdx);
    assert.equal(followAlly(w, 999), false);
    const ids = w.mechs.map(m => m.id);
    assert.ok(w.takeSpectatorSeat());
    assert.equal(w.getLocalMech(), rival);
    assert.equal(rival.respawnTimer, .15);
    assert.equal(w.getHumanMech(0), rival);
    assert.equal(pilot.kind, 'bot');
    assert.equal(w.activeBotSpecs.length, 9);
    assert.ok(w.activeBotSpecs.some(s => s.team === team && s.heroIdx === pilot.heroIdx));
    w.aiEnabled = false;
    w.cinema = null;
    assert.equal(followAlly(w, pilot.heroIdx), false);
    for (let i = 0; i < 6; i++) w.advanceFrame(1 / 30);
    assert.ok(!rival.dead && rival.hp > 0);
    assert.deepEqual(w.mechs.map(m => m.id), ids);
    w.aiEnabled = true;
    assert.equal(followAlly(w, pilot.heroIdx), false);
    w._camAlly = pilot.heroIdx;
    assert.equal(w.takeSpectatorSeat(), false);
    assert.equal(screenSubject(w, rival), rival);
    assert.equal(observedField(w, rival.team, pilot).localMechId, rival.id);
  }
});

test('taking a live seat preserves combat identities, health, credit, cooldown and projectiles', () => {
  const { w, pilot, foes } = watch();
  const rival = foes[0];
  const original = rival.id;
  Object.assign(rival, { hp: 35, kills: 3, healingDone: 15, abilityWindup: .2, skillCooldowns: [2, 3, 0] });
  w.duelStats[0].healingDone = 900;
  w.barrageArrows.push({ owner: pilot.id, targetId: rival.id });
  assert.ok(followAlly(w, { x: rival.x, y: rival.y, radius: 20 }));
  assert.ok(w.takeSpectatorSeat());
  assert.equal(w.getLocalMech().id, original);
  assert.equal(w.getMechById(w.barrageArrows[0].owner), pilot);
  assert.equal(w.getMechById(w.barrageArrows[0].targetId), rival);
  assert.equal(w.getLocalMech().hp, 35);
  assert.deepEqual(w.getLocalMech().skillCooldowns, [2, 3, 0]);
  assert.equal(rival.abilityWindup, 0);
  const row = w.getLeaderboardEntries().find(e => e.isSelf);
  assert.equal(row.healingDone, 15);
  assert.equal(row.kills, 3);
  assert.equal(w.preferredTeam, rival.team);
  assert.equal(w.mechs.filter(m => m.kind === 'local').length, 1);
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

test('a quiet sunrise frames the same ten suns on both banks and yields at first contact', () => {
  for (const team of [0, 1]) {
    const { w, pilot, film, foes } = watch(team);
    film.tick(w, 4.1, false);
    w.weather.dawn = .45;
    film.tick(w, .21, false);
    assert.ok(film.scenery);
    film.tick(w, 1, false);
    projectShot(w, .016);
    assert.ok((team ? WORLD_W - w.camX : w.camX) < 182);
    const lens = w.camX;
    Object.assign(foes[1], { x: pilot.x + 170, y: pilot.y, combatDelay: 1 });
    film.tick(w, .016, false);
    projectShot(w, .016);
    assert.equal(film.scenery, null);
    assert.equal(w.camX, lens);
    film.tick(w, .7, false);
    projectShot(w, .7);
    assert.ok(Math.abs(w.camX - pilot.x) < 400);
  }
});

test('a waking boss has one short portrait, suppressed for tactical and reduced motion', () => {
  for (const [pure, reduced] of [[true, false], [false, false], [true, true]]) {
    const { w, film } = watch();
    film.pure = pure;
    const boss = w.neutrals.find(c => c.kind === 'tyrant');
    Object.assign(boss, { alive: true, hp: boss.maxHp });
    film.tick(w, 4.3, reduced);
    showBossEvent(w, boss, { phase: 'spawn' });
    film.tick(w, .02, reduced);
    assert.equal(film.title, '烛龙·视昼');
    assert.equal(!!film.scenery, pure && !reduced);
    film.tick(w, 3.4, reduced);
    assert.equal(film.scenery, null);
    assert.equal(film.title, '');
  }
});

test('duel framing respects the actual separation, height and simultaneous opposing ultimates', () => {
  const { w, film, pilot, foes: [enemy] } = watch();
  w.mechs = [pilot, enemy];
  w.structures = w.neutrals = [];
  w._viewLogicalW = 1600;
  w._viewLogicalH = 900;
  Object.assign(pilot, { x: 1400, y: 1700, ownSkill: 'sniper' });
  Object.assign(enemy, { x: 1800, y: 1700, ownSkill: 'quill' });
  film.tick(w, 4.1, false);
  assert.equal(film.current.x, 1600);
  assert.equal(film.current.y, 1700);
  assert.ok(Math.abs(400 * film.current.zoom - 1600 / 3) < 1);
  film.cast(pilot, 1);
  assert.equal(film.accent, null);
  film.cast(enemy, 1.2);
  assert.ok(film.accent);
  enemy.y = 2140;
  enemy.x = 1400;
  film.tick(w, .31, false);
  assert.equal(film.accent, null);
  assert.ok(film.current.zoom < 1.2);
  pilot.ownSkill = 'pulse';
  film.cast(pilot, 6);
  assert.ok(film.accent);
  film.tick(w, .01, true);
  assert.equal(film.accent, null);
});
