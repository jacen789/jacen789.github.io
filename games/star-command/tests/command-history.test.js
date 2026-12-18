import test from 'node:test';
import assert from 'node:assert/strict';
import { CommandBattle } from '../../star-core-arena/js/engine/command-battle.js';
import { recordCommands, replayCommands, validRecording } from '../../star-core-arena/js/engine/command-history.js';

function restore(data) {
  const replay = replayCommands(JSON.parse(JSON.stringify(data)));
  for (let i = 0; i < 1000; i++) {
    const next = replay.next();
    if (next.done) return next.value;
  }
  throw new Error('unbounded replay');
}

function decide(battle, order = battle.recommendation) {
  assert.ok(battle.choose(order));
  while (battle.phase === 'moving') {
    battle.advance(1 / 53);
    battle.world.drainEvents();
  }
}

function position(b) {
  return {
    orders: b.history.slice(), turn: b.turn, upgrade: b.upgrade, phase: b.phase,
    charge: b.charge, guard: b.guardReady, storm: b.stormIn, time: b.world.simTime,
    heroes: b.world.snakes.map(s => [s.id, s.heroIdx, s.x, s.y, s.hp, s.deaths, s.kills, s.respawnTimer]),
    goals: b.world.structures.map(s => [s.hp, s.armored, s.destroyed]),
    drops: b.world.energyOrbs.map(o => [o.x, o.y, o.life]),
  };
}

test('a command recording restores the last decision on another frame clock and supports branching', () => {
  const b = new CommandBattle({ seed: 714, heroIdx: 8, team: 1, coreMod: 2, mission: 2 });
  for (let i = 0; i < 12 && b.phase === 'ready'; i++) decide(b);
  assert.equal(b.phase, 'upgrade');
  const pending = recordCommands(b, true);
  assert.ok(validRecording(pending));
  assert.deepEqual(position(restore(pending)), position(b));
  assert.ok(b.enhance('repair'));
  const prior = position(b);
  assert.equal(b.choose('unknown'), false);
  decide(b);
  const saved = recordCommands(b, true);
  assert.equal(saved.usedCoach, true);
  assert.ok(JSON.stringify(saved).length < 600);
  assert.deepEqual(position(restore(saved)), position(b));
  saved.actions.pop();
  assert.deepEqual(position(restore(saved)), prior);
  saved.actions.pop();
  const alternate = restore(saved);
  assert.equal(alternate.phase, 'upgrade');
  assert.ok(alternate.enhance('power'));
  assert.equal(alternate.burstPower, 540);
  assert.equal(b.upgrade, 'repair');
});

test('after a loss, undo restores precisely the decision before the fatal order', () => {
  const b = new CommandBattle({ mission: 2, heroIdx: 4, seed: 29, coreMod: 1 });
  let prior;
  for (let i = 0; i < 28 && b.phase !== 'lost'; i++) {
    if (b.phase === 'upgrade') b.enhance('repair');
    prior = position(b);
    decide(b, 'advance');
  }
  assert.equal(b.phase, 'lost');
  const data = recordCommands(b, false);
  assert.equal(restore(data), null);
  data.actions.pop();
  assert.deepEqual(position(restore(data)), prior);
});

test('invalid or impossible saved orders cannot skip missions, grant energy or award a victory', () => {
  const data = recordCommands(new CommandBattle({ seed: 1 }), false);
  for (const invalid of [
    { actions: ['fake'] }, { seed: -1 }, { team: 3 }, { mission: 3 }, { heroIdx: 20 },
    { actions: Array(33).fill('guard') }, { usedCoach: 1 }, { coreMod: -1 }, { seed: 1.1 },
  ]) assert.equal(validRecording({ ...data, ...invalid }), false);
  for (const actions of [['guard', 'guard'], ['burst'], ['repair'], ['advance', 'power']]) {
    assert.equal(restore({ ...data, actions }), null);
  }
});
