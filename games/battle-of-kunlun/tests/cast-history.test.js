import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationWorld } from '../js/engine/world.js';
import { watchIntent } from '../js/ui/cast-list.js';
import { observedCasts } from '../js/engine/cast-history.js';
import { Director } from '../js/core/director.js';
import { followAlly } from '../js/engine/world-camera.js';
import { createMulberry32 } from '../../../shared/rng.js';

function spectate(aiEnabled = true) {
  const world = new SimulationWorld({ random: createMulberry32(12) });
  const actor = world.startSolo({ heroIdx: 4, rosterSeed: 21, team: 0, aiEnabled });
  const slots = () => observedCasts(world, actor)?.map(cast => [cast.slot, cast.count]) || [];
  return { world, actor, slots };
}

test('watch the actual casts in order, ignoring cooldowns, other players and unspent input buffers', () => {
  const { world, actor, slots } = spectate();
  world.mechs[1].skillCooldowns[0] = 0;
  assert.equal(world.requestSkill(world.mechs[1], 0), true);
  assert.deepEqual(slots(), []);
  assert.equal(world.requestSkill(actor, 0), true);
  actor.skillCooldowns[0] = .01;
  assert.equal(world.requestSkill(actor, 0), false);
  assert.ok(actor.skillBuffers[0] > 0);
  assert.equal(world.requestSkill(actor, 1), true);
  assert.equal(world.requestSkill(actor, 2), true);
  assert.equal(world.triggerBasicAttack(actor, 0), true);
  assert.equal(world.triggerBasicAttack(actor, 0), false);
  assert.deepEqual(slots(), [[0, 1], [1, 1], [2, 1], [-1, 1]]);
  world.simTime += .7;
  actor.attackCd = 0;
  world.triggerBasicAttack(actor, 0);
  assert.deepEqual(slots(), [[0, 1], [1, 1], [2, 1], [-1, 2]]);
  actor.skillCooldowns[0] = 0;
  world.requestSkill(actor, 0);
  assert.deepEqual(slots(), [[1, 1], [2, 1], [-1, 2], [0, 1]]);
  world.simTime += 1.7;
  actor.attackCd = 0;
  world.triggerBasicAttack(actor, 0);
  assert.deepEqual(slots(), [[-1, 1]]);
  world.simTime += 2.5;
  assert.deepEqual(slots(), []);
});

test('the tactical strip follows an opposing beast only during a screening', () => {
  const { world, actor } = spectate();
  const rival = world.mechs.find(m => m.team !== actor.team);
  world.cinema = new Director(actor, true);
  assert.ok(followAlly(world, rival.heroIdx));
  assert.ok(world.triggerBasicAttack(rival, 0));
  assert.ok(world.triggerBasicAttack(actor, 0));
  assert.equal(observedCasts(world, rival)[0].slot, -1);
  assert.equal(observedCasts(world, actor), null);
  assert.ok(!actor.recentCasts);
  world.state = 'paused';
  assert.equal(observedCasts(world, rival)[0].slot, -1);
  world.state = 'playing';
  world.cinema = null;
  assert.equal(observedCasts(world, rival), null);
  world.duelMode = true;
  world.cinema = new Director(actor, true);
  assert.equal(observedCasts(world, rival), null);
  assert.equal(world.takeSpectatorSeat(), false);
});

test('the last maneuver remains readable briefly, never masking danger or a new target', () => {
  const { world, actor } = spectate();
  const cache = {};
  const read = () => watchIntent(cache, world, actor);
  const plan = world.aiPlan = { reason: '边走边射', target: { kind: 'intercept', foe: { id: 'foe' } } };
  for (const change of [() => { world.simTime += 1; }, () => { plan.target.foe.id = 'next'; },
    () => { plan.reason = '急转避险'; }]) {
    plan.coverReason = '引向同伴';
    assert.equal(read(), plan.coverReason);
    delete plan.coverReason;
    world.simTime += .25;
    assert.equal(read(), '引向同伴');
    change();
    assert.equal(read(), plan.reason);
  }
});

test('watch history stays local to a living solo pilot and an unbroken observation', () => {
  for (const patch of [{ aiEnabled: false }, { duelMode: true }, { practice: {} }]) {
    const { world, actor, slots } = spectate();
    Object.assign(world, patch);
    assert.ok(world.triggerBasicAttack(actor, 0));
    assert.deepEqual(slots(), []);
    assert.ok(!actor.recentCasts);
  }
  const { world, actor, slots } = spectate();
  assert.ok(world.triggerBasicAttack(actor, 0));
  actor.dead = true;
  assert.deepEqual(slots(), []);
  actor.dead = false;
  world.startSolo({ heroIdx: 4, rosterSeed: 21, team: 0, aiEnabled: true });
  assert.equal(observedCasts(world, world.getLocalMech()), null);
});
