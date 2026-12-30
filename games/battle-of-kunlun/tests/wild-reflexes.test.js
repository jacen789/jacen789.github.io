import test from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_ARTS } from '../js/core/beast-arts.js';
import { Director, inShot } from '../js/core/director.js';
import { publishField } from '../js/core/field-events.js';
import { wildMotion } from '../js/core/field-motion.js';
import { WILD_STRIKES } from '../js/core/wild-strike.js';
import { strikeLight, kindle } from '../js/core/world-reactions.js';
import { isOnWater } from '../js/core/water-surface.js';
import { predictKnockback, dashEnd } from '../js/core/valley.js';
import { pressureAngle } from '../js/engine/ai-skills.js';
import { watchTerritory } from '../js/engine/wild-hunt.js';
import { stepNeutrals } from '../js/engine/neutrals.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { SimulationWorld } from '../js/engine/world.js';
import { ValleySound } from '../js/audio/valley-sound.js';
import { encodeWorldSnapshot, prepareBroadcastContext } from '../js/net/sync.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';

function clearing(side, select) {
  const w = new SimulationWorld();
  const self = w.startSolo({ team: side, heroIdx: 15, rosterSeed: 782 });
  const foe = w.mechs.find(m => m.team !== side);
  const camp = w.neutrals.find(select);
  const sign = side ? -1 : 1;
  const at = (dx, dy = 0) => ({ x: 1800 + sign * (dx - 870), y: 1800 + sign * (dy + 310) });
  if (camp) Object.assign(camp, at(0), { homeX: at(0).x, homeY: at(0).y });
  Object.assign(w, { obstacles: [], structures: [], bushes: [], mechs: [self, foe], minions: [],
    neutrals: camp ? [camp] : [], simTime: 2, nextWave: Infinity });
  Object.assign(w.weather, { night: 0, rain: 0, condition: null });
  const events = [];
  w.onFieldEvent = e => events.push(e.kind);
  const pass = seconds => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      w.simTime += 1 / 60;
      stepBeastSkills(w, 1 / 60);
      stepNeutrals(w, 1 / 60);
    }
  };
  return { w, self, foe, camp, at, pass, events };
}

test('either valley family scatters at heat, thunder or a breach, but not behind rock or twice for one disturbance', () => {
  for (const side of [0, 1]) for (const stimulus of ['flame', 'shock', 'fracture', 'rock']) {
    const { w, camp, at, pass, events } = clearing(side, n => n.hasYoung && WILD_STRIKES[n.kind].line === !side);
    const source = at(190);
    if (stimulus === 'rock') w.obstacles.push({ ...at(97), r: 20 });
    if (stimulus === 'flame') kindle(w, { ...source, r: 10 });
    else if (stimulus === 'fracture') publishField(w, 'fracture', source);
    else strikeLight(w, source);
    pass(.34);
    assert.equal(camp.habit === 'scatter', stimulus !== 'rock');
    if (stimulus === 'rock') continue;
    const d = Math.hypot(camp.x - camp.homeX, camp.y - camp.homeY);
    assert.ok(d > 20 && d < camp.leashDist);
    strikeLight(w, source);
    pass(1.2);
    assert.notEqual(camp.habit, 'scatter');
    assert.equal(events.filter(k => k === 'startle').length, 1);
  }
});

test('work responds to either side of a real patch, keeps drought priority, and needs 0.8 seconds of quiet', () => {
  for (const team of [0, 1]) for (const wet of [true, false]) for (const stop of ['none', 'drying', 'fight', 'rock']) {
    const { w, camp, self, at, pass, events } = clearing(team,
      n => WILD_STRIKES[n.kind]?.field === (wet ? 'bank' : 'flood'));
    const footprint = { ...at(155), team, sk: FIELD_ARTS[wet ? 'flood_e' : 'drought_e'],
      kind: wet ? 'flood' : 'dry', radius: 104, delay: 0, life: 5, elapsed: 0 };
    w.zones.push(footprint);
    if (stop === 'rock') w.obstacles.push({ ...at(91), r: 17 });
    pass(.87);
    const mark = () => w.zones.find(z => z.originCamp === camp.id);
    assert.equal(mark(), undefined);
    if (stop === 'rock') {
      assert.equal(camp.tending, undefined);
      continue;
    }
    assert.equal(camp.habit, 'work');
    if (stop === 'drying') footprint.life = 0;
    if (stop === 'fight') {
      Object.assign(self, at(-110), { spawnProtectTimer: 0, graceTimer: 0 });
      pass(.25);
      assert.ok(!camp.tending && !mark());
      pass(1.4);
      // A real counterattack leaves its own footprint where the hunter
      // stood. Never mistake it for completion of the interrupted work.
      assert.equal(mark()?.x, at(-110).x);
      assert.ok(!events.includes('tend'));
      continue;
    }
    pass(.94);
    if (stop !== 'none') {
      assert.equal(mark(), undefined);
      assert.ok(!events.includes('tend'));
      continue;
    }
    const z = mark();
    assert.equal(z.team, -1);
    assert.equal(z.kind, wet ? 'bank' : 'flood');
    assert.equal(isOnWater(w, at(wet ? 93 : 40)), !wet);
    if (!wet) {
      assert.ok(events.includes('steam'));
      assert.equal(isOnWater(w, footprint), false);
    }
    assert.equal(events.filter(k => k === 'tend').length, 1);
    assert.ok(Math.hypot(camp.x - camp.homeX, camp.y - camp.homeY) < 93);
  }
});

test('an intervening bank or flood prevents duplicate work even while the original stimulus is alive', () => {
  for (const side of [0, 1]) for (const wet of [true, false]) for (const late of [true, false]) {
    const { w, camp, at, pass, events } = clearing(side,
      n => WILD_STRIKES[n.kind]?.field === (wet ? 'bank' : 'flood'));
    const patch = { ...at(155), team: side, sk: FIELD_ARTS[wet ? 'flood_e' : 'drought_e'],
      kind: wet ? 'flood' : 'dry', radius: 104, delay: 0, life: 5, elapsed: 0 };
    w.zones.push(patch);
    if (late) {
      pass(.87);
      assert.ok(camp.tending);
    }
    w.zones.push({ ...at(50), team: -1, originCamp: 'other', radius: 80,
      life: 4, maxLife: 4, delay: 0, kind: wet ? 'bank' : 'flood' });
    pass(.94);
    assert.ok(patch.life > 0 && !camp.tending);
    assert.ok(!w.zones.some(z => z.originCamp === camp.id));
    assert.ok(!events.includes('tend'));
  }
});

test('a crossing shove or noisy intruder wakes a sleeper, who can still miss, lose sight or hit the other side', () => {
  for (const team of [0, 1]) for (const action of ['quiet', 'wall', 'cast', 'pushed', 'miss']) {
    const { w, camp, self, foe, at, pass, events } = clearing(team, n => n.hasYoung && WILD_STRIKES[n.kind].line);
    Object.assign(self, at(-145), { spawnProtectTimer: 0, graceTimer: 0 });
    camp.habit = 'sleep';
    if (action === 'wall') w.obstacles.push({ ...at(-80), r: 12 });
    if (action === 'pushed') self.impulse = { strong: true };
    else if (action !== 'quiet') self.attackAnimTimer = .22;
    const target = watchTerritory(w, camp, 0);
    const aggro = action !== 'quiet' && action !== 'wall';
    assert.equal(target, aggro ? self : null);
    if (!aggro) continue;
    pass(.1);
    assert.ok(camp.strike);
    Object.assign(self, at(-404));
    if (action !== 'miss') Object.assign(foe, at(-142), { spawnProtectTimer: 0, graceTimer: 0 });
    const hp = foe.hp;
    pass(.64);
    assert.equal(foe.hp < hp, action !== 'miss');
    assert.equal(events.includes('retaliation'), action !== 'miss');
  }
});

test('alarm pose, cry and moving feet use the same seat-specific visibility on a shared packet', () => {
  const w = new SimulationWorld();
  w.startMultiplayer({ players: [{ id: 0, team: 0, heroIdx: 0 }, { id: 1, team: 1, heroIdx: 1 },
    { id: 2, team: 0, heroIdx: 2 }], rosterSeed: 83 });
  w.state = 'playing';
  w.obstacles = [];
  w.hasSight = side => side === 1;
  const bird = w.neutrals.find(n => n.hasYoung && WILD_STRIKES[n.kind].line);
  const worker = w.neutrals.find(n => WILD_STRIKES[n.kind].field);
  Object.assign(bird, { x: bird.x + 25, habit: 'scatter', reactingUntil: 3 });
  Object.assign(worker, { x: worker.x + 26, habit: 'work', reactingUntil: 3 });
  for (const includeSlow of [true, false]) {
    const opts = { includeSlow, sharedCtx: prepareBroadcastContext(w, { includeSlow }) };
    for (const id of [2, 1, 2]) {
      const world = encodeWorldSnapshot(w, opts, id);
      const packet = decodeStateBin(encodeStateBin({ meta: { round: 2, tick: 8 }, world }, opts));
      assert.ok(validWorld(packet.world));
      const { hunts, nuP } = packet.world;
      for (const animal of [bird, worker]) {
        const i = w.neutrals.indexOf(animal);
        assert.deepEqual(hunts[i], id === 1 ? { phase: animal.habit } : null);
        assert.equal(nuP[2 * i], id === 1 ? animal.x : 0);
      }
      hunts[w.neutrals.indexOf(worker)] = { phase: 'scatter' };
      assert.ok(!validWorld(packet.world));
    }
  }
  for (const team of [0, 1]) {
    const listener = { team, x: bird.x - 159, y: bird.y, camera: true };
    const calls = [], sound = new ValleySound();
    sound.prepare = () => {};
    sound.play = name => calls.push(name);
    for (let i = 0; i < 4; i++) {
      sound.listen(w, new WeakSet(), true, false, listener);
      w.simTime += .08;
    }
    assert.deepEqual(calls, team ? ['chick'] : []);
  }
  const view = { team: 0, march: new Map(), visible: [], time: 0, world: { elapsed: 0 } };
  wildMotion(bird, view);
  view.time = view.world.elapsed = .2;
  assert.ok(wildMotion(bird, view).lift > 8);
  view.reduced = true;
  assert.equal(wildMotion(bird, view).lift, 0);
});

test('the director waits for the action to be in the frame and drops a missed turn', () => {
  const { w, self, at } = clearing(0, () => false);
  const film = w.cinema = new Director(self, true);
  w.aiEnabled = true;
  Object.assign(w, { camX: 2600, camY: 670, camZoom: 1 });
  assert.ok(!inShot(w, at(0)));
  publishField(w, 'retaliation', at(0));
  assert.equal(film.caption, '');
  assert.ok(film.event);
  film.tick(w, 1.6, true);
  w.camX = at(0).x;
  w.camY = at(0).y;
  film.tick(w, .01, true);
  assert.equal(film.caption, '');
  w.camX = 2600;
  publishField(w, 'unbrace', at(0));
  assert.equal(film.caption, '');
  w.camX = at(0).x;
  film.tick(w, .4, true);
  assert.match(film.caption, /门前/);
  assert.equal(film.slow, 0);
});

test('a bot can steer the same physical launch towards rock, an exposed enemy or a visible nest on either bank', () => {
  for (const side of [0, 1]) for (const goal of ['rock', 'nest', 'body', 'friend', 'hidden', 'clear']) {
    const { w, self, foe, at } = clearing(side, () => false);
    Object.assign(self, at(0), { spawnProtectTimer: 0, graceTimer: 0 });
    Object.assign(foe, at(164), { spawnProtectTimer: 0, graceTimer: 0 });
    const target = { ...at(258, 117), r: 21 };
    const nests = [];
    if (goal === 'rock') w.obstacles.push(target);
    if (goal === 'nest') nests.push({ ...at(290, 182), awake: 114 });
    if (['body', 'friend', 'hidden'].includes(goal)) {
      const extra = { ...foe, id: 'third', ...at(242, 106), team: goal === 'friend' ? side : foe.team };
      w.mechs.push(extra);
      if (goal === 'hidden') w.hasSight = (_, unit) => unit !== extra;
    }
    const focus = { ...foe };
    const skill = { impact: true, push: 148, dashDist: 208, radius: 159, aim: 'dash' };
    const option = pressureAngle(w, self, focus, { nests }, skill, side ? Math.PI : 0);
    if (['friend', 'hidden', 'clear'].includes(goal)) {
      assert.ok(!option, goal);
      continue;
    }
    assert.ok(option, goal);
    assert.ok(option.distance <= skill.dashDist);
    const origin = dashEnd(w, self, option.angle, option.distance, skill, true);
    const pushed = predictKnockback(w, foe, origin, skill.push, skill.radius, side, self);
    if (goal === 'rock') assert.equal(pushed.wall, target);
    if (goal === 'body') assert.equal(pushed.blocker.id, 'third');
    if (goal === 'nest') assert.ok(Math.hypot(nests[0].x - pushed.x, nests[0].y - pushed.y) < nests[0].awake);
    w.hasSight = () => false;
    assert.ok(!pressureAngle(w, self, focus, { nests }, skill, side ? Math.PI : 0));
  }
});
