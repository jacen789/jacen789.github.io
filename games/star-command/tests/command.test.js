import test from 'node:test';
import assert from 'node:assert/strict';
import { CommandBattle, MISSIONS } from '../../star-core-arena/js/engine/command-battle.js';
import { damageStructure } from '../../star-core-arena/js/engine/objectives.js';
import { CommandView, nextInstruction } from '../js/command-view.js';

function finishStep(battle) {
  for (let n = 0; n < 30 && battle.phase === 'moving'; n++) {
    battle.advance(.1);
    battle.world.drainEvents();
  }
  assert.notEqual(battle.phase, 'moving');
}

test('unavailable orders explain how to unlock them and never cost the player a turn', () => {
  const battle = new CommandBattle({ seed: 70 });
  const hint = { textContent: '' };
  const view = { battle, shade: { hidden: true }, get: key => key === 'hint' && hint };
  const press = order => CommandView.prototype.choose.call(view, order);
  press('burst');
  assert.match(hint.textContent, /还差 2 格/);
  assert.equal(battle.turn, 0);
  assert.ok(battle.choose('guard'));
  hint.textContent = '行动中';
  press('burst');
  assert.equal(hint.textContent, '行动中');
  finishStep(battle);
  press('burst');
  assert.match(hint.textContent, /还差 1 格/);
  press('guard');
  assert.match(hint.textContent, /下步就能用/);
  assert.equal(battle.turn, 1);
  assert.deepEqual(battle.history, ['guard']);
});

test('command decisions freeze indefinitely, reject duplicate input and advance exactly one turn', () => {
  const b = new CommandBattle({ team: 1 });
  assert.equal(b.squad.length, 5);
  assert.equal(b.rivals.length, 5);
  assert.equal(b.world.neutrals.length, 0);
  assert.equal(b.world.soloAssist, false);
  assert.equal(b.choose('invalid'), false);
  assert.equal(b.choose('burst'), false);
  b.advance(100);
  assert.equal(b.world.simTime, 0);
  assert.equal(b.choose('advance'), true);
  assert.equal(b.choose('guard'), false);
  b.advance(10);
  assert.equal(b.ticks, 4);
  finishStep(b);
  assert.equal(b.ticks, 84);
  assert.equal(b.turn, 1);
  assert.equal(b.charge, 1);
  assert.equal(b.phase, 'ready');
  const before = b.world.simTime;
  b.advance(900);
  assert.equal(b.world.simTime, before);
  assert.ok(Math.abs(before - 2.8) < .0001);
});

test('a shield costs the next use, earns energy and blocks only the announced storm', () => {
  const b = new CommandBattle({ mission: 1 });
  b.turn = 1;
  assert.equal(b.stormIn, 2);
  assert.match(nextInstruction(b), /下一步有风暴/);
  assert.equal(b.choose('guard'), true);
  assert.equal(b.charge, 1);
  assert.equal(b.blocked, 0);
  finishStep(b);
  assert.equal(b.incoming, true);
  assert.equal(b.canGuard, false);
  assert.equal(b.choose('guard'), false);
  const before = b.defended.hp;
  assert.equal(b.choose('advance'), true);
  finishStep(b);
  assert.ok(b.ownTower.hp <= before - b.rules.salvo);
  assert.equal(b.canGuard, true);
  assert.equal(b.canBurst, true);

  const guarded = new CommandBattle({ mission: 1 });
  guarded.turn = 2;
  assert.equal(guarded.recommendation, 'guard');
  assert.ok(guarded.choose('guard'));
  finishStep(guarded);
  assert.equal(guarded.blocked, 1);
  assert.equal(guarded.home.hp, guarded.home.maxHp);
  assert.ok(guarded.ownTower.hp > guarded.ownTower.maxHp - guarded.rules.salvo);
});

test('an armored tower absorbs most damage until a burst, then offers one permanent upgrade', () => {
  const b = new CommandBattle({ mission: 2, team: 1, coreMod: 0 });
  assert.equal(b.target.armored, true);
  assert.equal(damageStructure(b.world, b.target, 100, null).dmg, 25);
  assert.equal(b.enhance('power'), false);
  b.charge = 2;
  assert.ok(b.choose('burst'));
  for (let i = 0; i < 11; i++) b.advance(1 / 30);
  assert.equal(b.enemyTower.armored, false);
  assert.equal(b.charge, 0);
  assert.ok(b.enemyTower.hp <= b.rules.tower - 25 - b.burstPower);
  b.enemyTower.hp = 1;
  damageStructure(b.world, b.enemyTower, 10, b.hero.id);
  finishStep(b);
  assert.equal(b.phase, 'upgrade');
  assert.equal(b.target, b.away);
  assert.equal(b.target.armored, true);
  assert.equal(b.choose('guard'), false);
  assert.equal(b.enhance('unknown'), false);
  assert.equal(b.enhance('power'), true);
  assert.equal(b.enhance('repair'), false);
  assert.equal(b.burstPower, 540);
  assert.equal(b.phase, 'ready');
});

test('a lethal burst outruns a storm, but a destroyed tower does not cancel the counterattack', () => {
  const b = new CommandBattle();
  b.turn = 3;
  b.charge = 2;
  b.enemyTower.hp = 1;
  assert.equal(b.recommendation, 'guard');
  assert.equal(b.burstFinishesTarget, true);
  b.choose('burst');
  finishStep(b);
  assert.equal(b.phase, 'upgrade');
  assert.ok(b.ownTower.hp <= b.ownTower.maxHp - b.rules.salvo);
  b.hero.hp = 1;
  assert.ok(b.enhance('repair'));
  assert.ok(b.hero.hp > 1);
  b.turn = 7;
  b.charge = 2;
  b.away.hp = 200;
  assert.equal(b.recommendation, 'burst');
  assert.match(nextInstruction(b), /比风暴快/);
  assert.doesNotMatch(nextInstruction(b, false), /比风暴快/);
  b.choose('burst');
  finishStep(b);
  assert.equal(b.phase, 'won');
  assert.equal(b.blocked, 0);
  assert.equal(b.choose('advance'), false);
});

test('failing to protect the last crystal ends the match, without changing another world', () => {
  const b = new CommandBattle({ team: 1 });
  const other = new CommandBattle();
  damageStructure(b.world, b.ownTower, 2000, null);
  b.home.hp = 10;
  b.turn = b.rules.counter - 1;
  b.choose('advance');
  finishStep(b);
  assert.equal(b.phase, 'lost');
  assert.equal(b.world.gameoverVictory, false);
  assert.equal(other.world.simTime, 0);
  assert.equal(other.phase, 'ready');
  assert.equal(other.ownTower.hp, other.ownTower.maxHp);
});

test('all three missions can be finished using only the visible recommendations', t => {
  let seed = 17;
  t.mock.method(Math, 'random', () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296));
  MISSIONS.forEach((_, mission) => {
    const b = new CommandBattle({ mission, team: mission % 2, heroIdx: mission + 1 });
    for (let i = 0; i < 26 && b.phase !== 'won'; i++) {
      if (b.phase === 'upgrade') b.enhance(mission === 1 ? 'repair' : 'power');
      assert.ok(b.choose(b.recommendation));
      finishStep(b);
    }
    assert.equal(b.phase, 'won');
    assert.equal(b.away.hp, 0);
    assert.ok(b.bursts > 0);
    assert.ok(b.upgrade);
  });
});
