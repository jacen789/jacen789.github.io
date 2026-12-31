import test from 'node:test';
import assert from 'node:assert/strict';
import { BEAST_SPACING, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { hiddenFrom } from '../js/core/team-sight.js';
import { listenPoint } from '../js/audio/valley-sound.js';
import { SimulationWorld } from '../js/engine/world.js';
import { respawnHumanMech } from '../js/engine/death-respawn.js';
import { setRecall, stepRecall } from '../js/engine/recall.js';
import { showStructureEvent } from '../js/engine/objectives.js';
import { fireBarrageSalvo } from '../js/engine/projectiles.js';
import { observedField } from '../js/render/scouting.js';
import { drawTags } from '../js/render/scene.js';
import { GROUND_SCALE, viewSign } from '../js/core/valley.js';
import { teamPalette } from '../js/core/roster.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { activateHeroSkill, stepMechSkillTimers } from '../js/engine/skills.js';
import { showBossEvent, damageNeutral } from '../js/engine/neutrals.js';
import { audience, Director, HIGHLIGHT, OPENING, inShot, rateClash, screenSubject } from '../js/core/director.js';
import { followAlly, projectShot } from '../js/engine/world-camera.js';
import { handleSoloGameOverSession } from '../js/game-session.js';

function watch(team = 0, heroIdx = 6) {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team, heroIdx, rosterSeed: 63, aiEnabled: true });
  const film = w.cinema = new Director(pilot, false);
  const foes = w.mechs.filter(m => m.team !== team);
  return { w, pilot, film, foes };
}

test('one shared health layer shows both colours at one HP without text, badges or moving on wing beats', () => {
  for (const team of [0, 1]) for (const highContrast of [false, true]) {
    const colors = [team, 1 - team].map(side => teamPalette(side, team, highContrast).color);
    const bars = [], edges = [];
    const ctx = {
      globalAlpha: 1, save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, fillRect() {},
      roundRect(x, y, width) { this.span = width; },
      stroke() { edges.push(this.strokeStyle); },
      fill() { if (colors.includes(this.fillStyle)) bars.push([this.fillStyle, this.span]); },
      fillText(text) { assert.fail('unexpected caption: ' + text); },
    };
    const heroes = [team, 1 - team].map((side, i) => ({
      target: { x: (i - .5) * BEAST_SPACING, y: 0, team: side, hp: 1, maxHp: 200, attackCombo: 2 },
      self: i === 0, enemy: i === 1, tier: { level: 5 }, nameHeight: 0, height: 0, size: 1,
    }));
    const camera = { camX: 0, camY: 0, camZoom: .82 };
    const view = { width: 1600, height: 900, cssScale: .32, textScale: 1.45, heroes, team, highContrast,
      camera, local: heroes[0].target, director: true, clean: true, tags: [] };
    const render = () => {
      drawTags(ctx, view);
      return view.bars.map(b => [b.x, b.y]);
    };
    const anchors = render();
    assert.deepEqual(bars.map(b => b[0]), colors);
    assert.deepEqual(edges, colors);
    assert.ok(bars.every(b => b[1] > 0));
    heroes[0].height = 28;
    heroes[0].target.hp = 100;
    heroes[1].target.hp = 200;
    assert.deepEqual(render(), anchors);
    assert.equal(bars[2][1] * 2, bars[3][1]);
    assert.ok(Math.abs(anchors[0][0] - anchors[1][0]) >= (bars[3][1] + 2) * view.textScale);
  }
});

test('the live director frames the gate roof and the push together in either orientation', () => {
  for (const team of [0, 1]) for (const role of ['outer', 'inner', 'high', 'base']) {
    const { w, pilot, film, foes: [defender] } = watch(team);
    const sign = viewSign(team);
    const gate = w.structures.find(s => s.team !== team && (role === 'base' ? s.kind === 'base' : s.role === role));
    const fighter = w.mechs.find(m => m !== pilot && m.team === team);
    Object.assign(w, { structures: [gate], neutrals: [], mechs: [pilot, fighter], _viewLogicalH: 720 });
    Object.assign(gate, { x: 1800, y: 1800 });
    Object.assign(fighter, { x: 1800, y: 1800 + sign * 389 });
    film.held = 5;
    if (role === 'outer' || role === 'inner') {
      film.select(w);
      assert.equal(film.current.x, pilot.x, 'no attack, no cut to the gate');
    }
    // Two opponents in a duel would normally be framed much tighter.
    Object.assign(defender, { x: 2120, y: fighter.y });
    w.mechs.push(defender);
    gate.underAttackCd = 1;
    film.select(w);
    const shot = film.current;
    const roof = role === 'base' ? 199 : role === 'outer' ? 145 : 203;
    const screenY = (y, h) => ((y - shot.y) * GROUND_SCALE * sign - h) * shot.zoom;
    assert.ok(screenY(gate.y, roof) > -.40 * w._viewLogicalH, role + ' top');
    assert.ok(screenY(fighter.y, 0) < .40 * w._viewLogicalH, role + ' feet');
    assert.ok(shot.x >= gate.x && shot.x <= defender.x);
  }
});

test('a fight between the high gate and the grain follows the structure actually taking hits', () => {
  for (const team of [0, 1]) {
    const { w, pilot, film } = watch(team);
    const gate = w.structures.find(s => s.team !== team && s.role === 'high' && s.lane === 'mid');
    const base = w.structures.find(s => s.team !== team && s.kind === 'base');
    w.mechs = [pilot];
    pilot.x = (gate.x + base.x) / 2;
    pilot.y = (gate.y + base.y) / 2;
    for (const target of [gate, base]) {
      gate.underAttackCd = base.underAttackCd = 0;
      target.underAttackCd = 1;
      const shot = { score: -1 };
      rateClash(w, pilot, shot, film, 0, team);
      assert.equal(shot.x, (pilot.x + target.x) / 2);
      assert.equal(shot.objectiveId, target.id);
    }
  }
});

test('an active hunt can replace an idle seat but yields to a clash, without changing the replay score', () => {
  const { w, film, pilot, foes: [enemy] } = watch();
  const animal = w.neutrals.find(c => c.kind === 'flood_ape');
  const hunter = w.mechs.find(m => m.team === pilot.team && m !== pilot);
  Object.assign(w, { mechs: [pilot, hunter, enemy], structures: [], neutrals: [animal] });
  Object.assign(hunter, { x: animal.x + 170, y: animal.y });
  animal.hp -= 20;
  film.held = 5;
  film.select(w);
  assert.equal(film.current.x, pilot.x);
  animal.aggroTargetId = hunter.id;
  film.select(w);
  assert.ok(film.current.x > animal.x && film.current.x < hunter.x);
  assert.equal(film.current.objectiveId, animal.id);
  const reel = { score: -1 };
  rateClash(w, hunter, reel, film);
  assert.ok(reel.score < 4);
  Object.assign(enemy, { x: pilot.x + 240, y: pilot.y });
  film.held = 5;
  film.select(w);
  assert.equal(film.current.x, pilot.x + 120);
  assert.equal(film.current.objectiveId, null);
});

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

test('the approach, the first exchange and the end of a chase survive a livelier fight elsewhere', () => {
  for (const rate of [.5, 1, 2]) {
    const { w, pilot, film, foes: [foe, far] } = watch();
    const ally = w.mechs.find(m => m.team === pilot.team && m !== pilot);
    Object.assign(w, { simTime: 12, structures: [], neutrals: [], mechs: [pilot, foe, ally, far] });
    Object.assign(film, { intro: 0, held: 5, rate });
    Object.assign(film.current, { x: 680, y: 900 });
    Object.assign(pilot, { x: 680, y: 900, dirX: 1, dirY: 0, lastSpeed: 205 });
    Object.assign(foe, { x: 1470, y: 900, dirX: -1, dirY: 0, lastSpeed: 205 });
    Object.assign(ally, { x: 2620, y: 2850 });
    Object.assign(far, { x: 2810, y: 2850 });
    const advance = dt => {
      w.simTime += dt * rate;
      film.tick(w, dt, false);
      projectShot(w, dt);
    };
    advance(1);
    assert.ok(inShot(w, pilot) && inShot(w, foe), 'frame both before either lands a hit');
    assert.equal(film.fly, 0);
    pilot.lastSpeed = foe.lastSpeed = 0;
    foe.x = 890;
    foe._recentDamagers = new Map([[pilot.id, w.simTime]]);
    film.cast(far, w.simTime);
    film.cast(ally, w.simTime);
    advance(.21);
    foe.x += 455;
    advance(.21);
    assert.ok(inShot(w, pilot) && inShot(w, foe), 'a retreat beyond normal duel range is still in play');
    foe._recentDamagers.clear();
    advance(.21);
    assert.equal(film.fly, 0, 'a brief pause is not the end');
    foe.x = 915;
    foe.dead = true;
    film.defeat(pilot, foe, '');
    advance(.52);
    assert.equal(film.fly, 0, 'even an ordinary defeat gets a beat');
    advance(.44);
    assert.ok(film.fly > 0 && film.current.y === 2850, 'release after the outcome');
  }
});

test('a dying target, an offscreen finish and an idle tower cannot summon a late camera', () => {
  const { w, film, pilot, foes: [enemy, helper] } = watch();
  const ally = w.mechs.find(m => m.team === pilot.team && m !== pilot);
  const gate = w.structures.find(s => s.role === 'outer' && s.team === enemy.team);
  Object.assign(w, { mechs: [pilot, ally, enemy], neutrals: [], structures: [gate], simTime: 20 });
  Object.assign(film, { intro: 0, held: 6 });
  projectShot(w, 1);
  Object.assign(ally, { x: 2270, y: 1050 });
  Object.assign(enemy, { x: 2450, y: 1050, hp: 5, combatDelay: 1 });
  // A reinforcement is coming, but cannot reach its teammate in time.
  Object.assign(helper, { x: 1110, y: 1050, dirX: 1, dirY: 0, lastSpeed: 380 });
  w.mechs.push(helper);
  film.select(w);
  assert.equal(film.fly, 0);
  w.mechs.pop();
  enemy.dead = true;
  film.defeat(ally, enemy, 'quad');
  film.mark(ally, '破山开道', 42, true);
  assert.deepEqual([film.caption, film.slow, film.stayUntil], ['', 0, 0]);
  Object.assign(gate, { x: 2380, y: 1070, underAttackCd: .5 });
  film.select(w);
  assert.equal(film.fly, 0, 'no pan to a lingering structure hit');
  enemy.dead = false;
  enemy.hp = enemy.maxHp;
  film.select(w);
  assert.ok(film.fly > 0, 'a new defender can keep the same place worth filming');
  film.mark(enemy, '尚在远处', 40, true);
  assert.equal(film.caption, '', 'choosing a destination does not mean we have arrived');
  film.tick(w, 1.1, false);
  projectShot(w, 1.1);
  film.defeat(ally, enemy, 'quad');
  assert.match(film.caption, /破四敌/);
  assert.equal(film.slow, HIGHLIGHT);
});

test('a boss title waits until the portrait arrives and cannot interrupt a duel', () => {
  const { w, film, pilot, foes: [foe] } = watch();
  const boss = w.neutrals.find(c => c.kind === 'tyrant');
  Object.assign(boss, { x: 1800, y: 1800, alive: true, hp: boss.maxHp });
  film.tick(w, 4.2, false);
  projectShot(w, 1);
  film.awaken(boss);
  film.tick(w, .02, false);
  assert.ok(film.scenery);
  assert.equal(film.title, '');
  film.tick(w, .9, false);
  projectShot(w, .9);
  film.tick(w, .02, false);
  assert.equal(film.title, '烛龙·视昼');
  Object.assign(foe, { x: pilot.x + 125, y: pilot.y });
  film.tick(w, .02, false);
  assert.equal(film.scenery, null);
  assert.equal(film.title, '');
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

test('following either side borrows exactly its own sight, orientation, scoreboard and hearing', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team, rosterSeed: 121, aiEnabled: true });
    const rival = w.mechs.find(m => m.team !== team);
    pilot.ghostTimer = 8;
    const playing = observedField(w, rival.team);
    const film = w.cinema = new Director(pilot, true);
    assert.equal(film.followHero, pilot.heroIdx);
    assert.equal(observedField(w, team).mechs.length, 10);
    assert.ok(followAlly(w, rival.heroIdx));
    const field = observedField(w, team);
    assert.equal(field.localMechId, rival.id);
    for (const key of ['mechs', 'minions', 'neutrals', 'structures']) {
      assert.deepEqual(field[key], playing[key], key);
    }
    const view = sceneForTeam(field, rival.team);
    const home = view.structures.find(s => s.kind === 'base' && s.team === rival.team);
    assert.ok(home.x < WORLD_W / 2 && home.y > WORLD_H / 2);
    assert.ok(!field.mechs.includes(pilot));
    assert.equal(followAlly(w, { x: pilot.x, y: pilot.y, radius: 1 }), false);
    assert.equal(film.followHero, rival.heroIdx);
    assert.equal(screenSubject(w), rival);
    assert.equal(listenPoint(w, pilot, {}), rival);
    const rows = w.getLeaderboardEntries();
    assert.equal(rows.find(e => e.isSelf).heroIdx, rival.heroIdx);
    assert.ok(rows.every(e => e.isAlly === (e.team === rival.team)));
    assert.equal(w.getLocalMech(), pilot);
    assert.equal(w.takeSpectatorSeat(), true);
    w.cinema = null;
    assert.deepEqual(observedField(w, rival.team).mechs, field.mechs);
  }
});

test('only a director can hear the far bank or slow a shot, a pinned AI keeps its own real cooldowns', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team: 0, rosterSeed: 121, aiEnabled: true });
  const film = w.cinema = new Director(pilot, false);
  film.intro = 0;
  const rival = w.mechs.find(m => m.team !== pilot.team);
  film.mark(pilot, '高光', 40, true);
  assert.ok(film.slow);
  assert.ok(followAlly(w, rival.heroIdx));
  film.cut();
  w.drainEvents();
  for (const actor of [pilot, rival]) {
    actor.skillCooldowns[0] = 0;
    assert.ok(activateHeroSkill(w, actor, 0, 0));
  }
  const events = w.drainEvents().soundEvents.filter(e => e.type === 'fieldCast');
  assert.equal(events.length, 1);
  assert.equal(events[0].arg.skill, rival.ownSkill);
  assert.equal(rival.recentCasts.at(-1).slot, 0);
  const cd = rival.skillCooldowns[0];
  w.advanceFrame(.08);
  assert.ok(rival.skillCooldowns[0] > 0 && rival.skillCooldowns[0] < cd);
  film.cast(pilot, w.simTime);
  film.mark(pilot, '高光', 40, true);
  assert.equal(film.slow, 0);
  assert.equal(film.casts.size, 0);
  assert.equal(film.caption, '');
  assert.ok(followAlly(w, pilot.heroIdx));
  assert.equal(w._camAlly, null);
  assert.equal(film.followHero, pilot.heroIdx);
  assert.ok(!observedField(w, rival.team).mechs.includes(rival));
  film.automatic = true;
  assert.equal(observedField(w, pilot.team).mechs.length, 10);
  assert.ok(listenPoint(w, pilot, {}).full);
});

test('only the pinned beast can carry its camera through a portal or back to the spring', () => {
  const { w, pilot, foes: [actor] } = watch();
  assert.ok(followAlly(w, actor.heroIdx));
  const eye = () => [w._camBaseX, w._camBaseY];
  const entry = w.portals[0];
  for (const unit of [pilot, actor]) {
    for (const gate of w.portals) gate.cd = 0;
    Object.assign(unit, { x: entry.x, y: entry.y, hp: 30 });
    const before = eye();
    assert.ok(w.requestPortal(unit, entry.id));
    assert.deepEqual(eye(), unit === actor ? [actor.x, actor.y] : before);
    const exit = eye();
    assert.ok(setRecall(w, unit, true));
    stepRecall(w, unit, unit.recallTimer);
    assert.deepEqual(eye(), unit === actor ? [actor.x, actor.y] : exit);
    if (unit === actor) assert.notDeepEqual(eye(), exit);
  }
});

test('spectator respawn, siege warnings and the final score stay on the pinned side without taking it over', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team: 0, rosterSeed: 121, aiEnabled: true });
  const actor = w.mechs.find(m => m.team !== pilot.team);
  w.cinema = new Director(pilot, true);
  Object.assign(actor, { x: 1420, y: 1870, dead: true, hp: 0, respawnTimer: 2 });
  assert.ok(followAlly(w, actor.heroIdx));
  w.banner = null;
  respawnHumanMech(w, pilot);
  assert.equal(w.camX, actor.x);
  assert.equal(w.banner, null);
  respawnHumanMech(w, actor);
  assert.equal(w._camBaseX, actor.x);
  assert.equal(w._camBaseY, actor.y);
  assert.equal(w.cinema.followHero, actor.heroIdx);
  w.banner = null;
  const base = side => w.structures.find(s => s.kind === 'base' && s.team === side);
  showStructureEvent(w, base(pilot.team), 'siege');
  assert.equal(w.banner, null);
  showStructureEvent(w, base(actor.team), 'siege');
  assert.equal(w.banner.siegeId, base(actor.team).id);
  base(pilot.team).hp = 0;
  assert.ok(w.checkTeamVictory());
  w.cinema = null;
  assert.equal(screenSubject(w), actor);
  assert.equal(w.getLocalMech(), pilot);
  assert.equal(w.winnerTeam, actor.team);
  assert.equal(w.gameoverVictory, true);
  assert.equal(w.getLeaderboardEntries().find(e => e.isSelf).heroIdx, actor.heroIdx);
  w.startSolo({ team: 0, aiEnabled: false });
  assert.equal(w.reportSubject, null);
  assert.equal(screenSubject(w), w.getLocalMech());
});

test('the followed hunter sees its own reward and refund, not the pilot’s distant hunt', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team: 1, rosterSeed: 121, aiEnabled: true });
  const hunter = w.mechs.find(m => m.team === 0);
  w.cinema = new Director(pilot, true);
  assert.ok(followAlly(w, hunter.heroIdx));
  const hunt = (kind, actor) => {
    const camp = w.neutrals.find(c => c.kind === kind && c.alive);
    Object.assign(actor, { x: camp.x + 40, y: camp.y, skillCooldowns: [1, 4, 8] });
    w.popups.length = 0;
    assert.ok(damageNeutral(w, camp, 999, actor.id).killed);
    return w.popups.map(p => p.text);
  };
  assert.ok(!hunt('red_buff', pilot).includes('狌狌 · 疾行'));
  assert.equal(pilot.redBuffTimer, 25);
  assert.ok(hunt('blue_buff', hunter).includes('灌灌 · 回气'));
  assert.equal(hunter.blueBuffTimer, 25);
  assert.deepEqual(hunter.skillCooldowns, [0, 2.5, 6.5]);
  assert.deepEqual(pilot.skillCooldowns, [1, 4, 8]);
  assert.ok(hunt('red_buff', hunter).includes('狌狌 · 疾行'));
  assert.equal(hunter.redBuffTimer, 25);
  assert.equal(w.getLocalMech(), pilot);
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
