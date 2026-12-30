import test from 'node:test';
import assert from 'node:assert/strict';
import { BEAST_SPACING, HEAD_R } from '../js/core/constants.js';
import { hasSiegeWave } from '../js/core/siege.js';
import { predictKnockback } from '../js/core/valley.js';
import { SimulationWorld } from '../js/engine/world.js';
import { advancePulseKnockback, queuePulseKnockback } from '../js/engine/unit.js';
import { deployFormation, pushMinion, pushNeutral, stepLane } from '../js/engine/minions.js';
import { watchTerritory } from '../js/engine/wild-hunt.js';
import { stepStructuresAndNeutrals } from '../js/engine/objectives.js';
import { Director } from '../js/core/director.js';
import { publishField } from '../js/core/field-events.js';
import { ValleySound } from '../js/audio/valley-sound.js';
import { encodeWorldSnapshot } from '../js/net/sync.js';
import { observedField } from '../js/render/scouting.js';

function line(team = 0) {
  const w = new SimulationWorld();
  const source = w.startSolo({ heroIdx: 5, team, rosterSeed: 223 });
  const foes = w.mechs.filter(m => m.team !== team);
  const [a, b, c, d] = foes;
  const nest = w.neutrals.find(n => n.alive && !n.isBoss && !n.parentId && n.atkRange > 132);
  const direction = team ? -1 : 1;
  const at = (x, y = 0) => ({ x: 1800 + direction * (x - 990), y: 1800 + direction * (y + 300) });
  for (const [u, offset] of [[source, -135], [a, 0], [b, 120], [c, 240], [d, 342]]) {
    Object.assign(u, at(offset), { spawnProtectTimer: 0, graceTimer: 0, combatDelay: 0,
      moveThrottle: 0, shieldTimer: 0, ghostTimer: 0, kind: 'remote' });
  }
  const events = [];
  w.onFieldEvent = e => events.push(e.kind);
  Object.assign(w, { mechs: [source, a, b, c, d], structures: [], obstacles: [], minions: [], nextWave: Infinity,
    neutrals: [], bushes: [], portals: [] });
  const advance = (u, dt = .25) => advancePulseKnockback(u, dt, w.mechs, w.structures, w);
  const push = (u, strength = 232) => queuePulseKnockback(u, source, strength, 380, source.id, w);
  return { w, source, a, b, c, d, at, direction, events, advance, push, nest };
}

test('a shove transfers only remaining forward momentum, interrupts a channel and stops after two contacts', () => {
  for (const team of [0, 1]) for (const same of [false, true]) {
    const { w, source, a, b, c, d, direction, events, advance, push } = line(team);
    Object.assign(b, { team: same ? a.team : source.team, recallTimer: 2.5, coilRest: .48, tailReadyTimer: .1, abilityWindup: .3 });
    const preview = predictKnockback(w, a, source, 232, 380, team);
    assert.equal(preview.blocker, b);
    assert.ok(preview.transfer?.force > 100);
    assert.equal(b.recallTimer, 2.5);
    const hp = b.hp;
    const startB = b.x;
    assert.ok(push(a));
    advance(a);
    assert.equal(a.x, preview.x);
    assert.deepEqual([b.recallTimer, b.coilRest, b.tailReadyTimer, b.abilityWindup], [0, 0, 0, 0]);
    assert.equal(b.hp, hp);
    const force = b.impulse.force;
    advance(b);
    assert.ok((b.x - startB) * direction > 0);
    assert.ok(Math.abs(b.x - preview.transfer.x) < .01);
    assert.ok(c.impulse.force < force);
    advance(c);
    assert.ok(!d.pulsePushTime);
    assert.deepEqual(events, ['transfer', 'transfer']);
    assert.ok(Math.abs(c.x - d.x) >= BEAST_SPACING - .01);
  }
});

test('private, glancing, anchored, departing or weak contacts never promise an extra launch', () => {
  const { w, source, a, b, at, events, advance, push } = line();
  w.mechs.length = 3;
  w.hasSight = (_, m) => m !== b;
  const preview = () => predictKnockback(w, a, source, 190, 300, source.team);
  assert.equal(preview().blocker, null);
  assert.equal(preview().transfer, undefined);
  w.hasSight = () => true;
  const ward = { kind: 'ward', team: b.team, delay: 0, radius: 20, life: 2, x: b.x, y: b.y };
  w.zones.push(ward);
  assert.ok(!preview().transfer);
  push(a);
  advance(a);
  assert.ok(!b.pulsePushTime);
  w.zones.length = 0;
  Object.assign(a, at(0));
  Object.assign(b, at(118, BEAST_SPACING - .2));
  assert.ok(!preview().transfer);
  Object.assign(b, at(120));
  push(a);
  Object.assign(b, at(120, 150));
  advance(a);
  assert.ok(!b.pulsePushTime);
  assert.ok(a.x > b.x, 'sidestepping exposes open ground behind the blocker');
  Object.assign(a, at(0));
  Object.assign(b, at(95));
  push(a, 35);
  advance(a);
  assert.deepEqual(events, []);
});

test('a wet push by any source can stun at a live gate, and a fallen gate or new passage cancels the impact', () => {
  for (const team of [0, 1]) for (const outcome of ['gate', 'stone', 'fallen', 'opened', 'dry']) {
    const { w, source, a, at, events, advance, push } = line(team);
    w.mechs.length = 2;
    const gate = outcome === 'gate' || outcome === 'fallen';
    const solid = { ...at(96), r: 24, ...(gate ? { kind: 'turret', team, attackRange: 247 } : {}) };
    (gate ? w.structures : w.obstacles).push(solid);
    if (outcome !== 'dry') w.zones.push({ ...at(0), kind: 'flood', radius: 90, delay: 0, life: 2, team: -1 });
    const dest = predictKnockback(w, a, source, 46, 280, team);
    assert.equal(!!dest.wall, outcome !== 'dry');
    assert.ok(push(a, 46));
    advance(a, .05);
    if (outcome === 'fallen') solid.destroyed = true;
    if (outcome === 'opened') { w.obstacles = []; w.openPasses = 1; }
    advance(a);
    const hit = outcome === 'gate' || outcome === 'stone';
    assert.equal(a.voltStunTimer > 0, hit);
    assert.equal(events.includes('wall'), hit);
    if (hit) {
      assert.ok(Math.abs(Math.abs(a.x - solid.x) - HEAD_R - solid.r) < .1);
      assert.ok(w.zones.some(z => z.kind === 'dust'));
    }
  }
});


test('a wave only loses siege cover when a real transfer takes its last escort out of the ring', () => {
  for (const backup of [false, true]) {
    const { w, a, at, events, advance, push } = line();
    w.mechs.length = 2;
    deployFormation(w, a.team, 420, 'top');
    const [escort, extra] = w.minions.filter(u => !u.ranged);
    const gate = { ...at(-122), attackRange: 254, r: 32, team: 0, kind: 'turret', lane: 'top' };
    Object.assign(escort, at(90));
    Object.assign(extra, at(5, -102), { cooldown: 1 });
    w.minions = backup ? [escort, extra] : [escort];
    w.structures = [gate];
    assert.equal(hasSiegeWave(w, gate), true);
    assert.ok(push(a));
    advance(a);
    assert.ok(escort.pushTime > 0);
    stepLane(w, .15);
    assert.equal(hasSiegeWave(w, gate), backup);
    assert.equal(events.includes('unbrace'), !backup);
  }
});

test('a pushed escort and a wild body both pass force to either side without attributing a new attack', () => {
  for (const field of ['wave', 'beast']) {
    const { w, source, a, at, nest, advance, events } = line();
    w.mechs.length = 2;
    Object.assign(a, at(95), { recallTimer: 2 });
    const hp = a.hp;
    if (field === 'wave') {
      deployFormation(w, source.team, 420, 'top');
      const u = w.minions[0];
      w.minions = [u];
      Object.assign(u, at(0));
      assert.ok(pushMinion(w, u, source, 236));
      stepLane(w, .21);
    } else {
      Object.assign(nest, at(0), { homeX: at(0).x, homeY: at(0).y, atkCd: 1 });
      w.neutrals.push(nest);
      assert.ok(pushNeutral(w, nest, source, 236));
      stepStructuresAndNeutrals(w, .21);
    }
    assert.ok(events.includes('transfer'));
    assert.equal(a.recallTimer, 0);
    advance(a);
    assert.ok(a.x > at(95).x);
    assert.equal(a.hp, hp);
  }
});

test('a loud landing wakes a nest to the nearest visible intruder, including the pursuer, never through a ridge', () => {
  for (const outcome of ['impact', 'chaser', 'wall']) {
    const { w, source, a, at, events, advance, push, nest } = line();
    w.mechs.length = 2;
    const home = at(275);
    Object.assign(nest, home, { homeX: home.x, homeY: home.y, habit: 'sleep', atkCd: 0 });
    w.neutrals.push(nest);
    if (outcome === 'wall') w.obstacles.push({ x1: home.x - 53, x2: home.x - 53,
      y1: home.y - 120, y2: home.y + 120, r: 14 });
    assert.ok(push(a, 152));
    advance(a);
    if (outcome === 'chaser') Object.assign(source, at(268, 74));
    const target = watchTerritory(w, nest, 0);
    assert.equal(events.includes('awaken'), outcome !== 'wall');
    assert.equal(target?.id, outcome === 'wall' ? undefined : outcome === 'impact' ? a.id : source.id);
    if (outcome === 'wall') {
      w.hasSight = () => false;
      assert.equal(observedField(w, source.team).zones.some(z => z.kind === 'dust'), false);
    }
  }
});

test('a shifting ridge, another body or a thin wall can change the final collision, with no shock through rock', () => {
  for (const scenario of ['repair', 'cross', 'screen']) {
    const { w, a, b, at, events, push, advance } = line();
    w.mechs.length = 3;
    Object.assign(b, at(124, 140));
    const ridge = { ...at(68), r: 9 };
    if (scenario === 'cross') {
      w.obstacles.push(ridge);
      Object.assign(b, at(105));
    }
    push(a);
    if (scenario !== 'cross') {
      advance(a, .02);
      if (scenario === 'repair') {
        w.obstacles.push(ridge);
        w.openPasses = 2;
      } else Object.assign(b, at(124));
    }
    advance(a);
    assert.equal(events.includes('transfer'), scenario === 'screen');
    assert.equal(events.includes('wall'), scenario !== 'screen', scenario + ' ' + (a.x - at(0).x));
  }
});

test('the impact sound, shards and wire agree with sight at contact even after a moving screen clears', () => {
  for (const hidden of [true, false]) {
    const w = new SimulationWorld();
    w.startMultiplayer({ players: [{ id: 0, team: 0, heroIdx: 0 }, { id: 1, team: 1, heroIdx: 1 }], rosterSeed: 732 });
    const viewer = w.getHumanMech(0), hero = w.getHumanMech(1);
    Object.assign(viewer, { x: 843, y: 2100 });
    Object.assign(hero, { x: 1097, y: 2100, combatDelay: 0, spawnProtectTimer: 0, graceTimer: 0 });
    w.obstacles = [{ x: 1168, y: hero.y, r: 24 }];
    w.bushes = [];
    if (hidden) w.zones.push({ x: hero.x, y: hero.y, kind: 'steam', team: -1, delay: 0, radius: 102, life: 2 });
    assert.equal(w.isMechStealthedFrom(hero, viewer.team), hidden);
    queuePulseKnockback(hero, viewer, 107, 381, null, w);
    advancePulseKnockback(hero, .25, w.mechs, w.structures, w);
    w.zones = w.zones.filter(z => z.kind === 'dust');
    assert.equal(w.zones.length, 1);
    assert.equal(w.isMechStealthedFrom(hero, viewer.team), false);
    assert.equal(observedField(w, viewer.team).zones.length, hidden ? 0 : 1);
    assert.equal(encodeWorldSnapshot(w, { includeSlow: true }, 0).areas.length, hidden ? 0 : 1);
    const sounds = [];
    const audio = new ValleySound();
    audio.prepare = () => {};
    audio.play = (...s) => sounds.push(s);
    for (let tick = 0; tick < 3; tick++) {
      audio.listen(w, new WeakSet(), true, false, viewer);
      w.simTime += .06;
    }
    assert.equal(sounds.length, hidden ? 0 : 1);
    if (!hidden) {
      assert.equal(sounds[0][0], 'scree');
      assert.ok(sounds[0][3] > 0);
    }
  }
});

test('only automatic spectating gives the impact a camera nudge and the actual turn a single chapter', () => {
  for (const mode of ['live', 'duel', 'follow', 'pure']) {
    const { w, a, b } = line();
    w.aiEnabled = mode !== 'live';
    w.duelMode = mode === 'duel';
    const film = w.cinema = new Director(a, true);
    film.automatic = mode !== 'follow';
    w.camX = b.x;
    w.camY = b.y;
    publishField(w, 'transfer', b, 74, b);
    assert.equal(!!film.event, mode === 'pure');
    assert.equal(film.caption, '');
    publishField(w, 'unbrace', b, 1, b);
    publishField(w, 'retaliation', a, 1, a);
    if (mode === 'pure') assert.match(film.caption, /门前/);
    else assert.equal(film.caption, '');
  }
});

test('a turn belongs to the body carrying the impulse, not two coincident impacts', () => {
  for (const team of [0, 1]) {
    const { w, a, b, source, push, advance, at } = line(team);
    w.mechs = [source, a, b];
    const film = w.cinema = new Director(source, true);
    w.aiEnabled = true;
    const wall = { ...at(220), r: 28 };
    Object.assign(w, { obstacles: [wall], camX: b.x, camY: b.y, camZoom: 1 });
    assert.ok(push(a));
    advance(a);
    assert.equal(film.caption, '');
    publishField(w, 'wall', a, 240, a);
    assert.equal(film.caption, '', 'same place is not the same impulse');
    advance(b);
    assert.ok(b.voltStunTimer > 0);
    assert.ok(w.vfxArcs.some(arc => arc.style === 'transfer' && arc.turn === 'ram'));
    assert.match(film.caption, /硬壁/);
    assert.equal(film.slow, 0);
    const here = film.caption;
    publishField(w, 'spread', b);
    assert.equal(film.caption, here);
    assert.ok(film.stayUntil > film.clock && film.nextTurn > film.stayUntil);
  }
});
