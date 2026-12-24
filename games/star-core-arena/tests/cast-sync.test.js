import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER, TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { consumeShieldDeflect } from '../js/engine/damage.js';
import { detonateBlazeMine } from '../js/engine/hazards.js';
import { validEvent } from '../js/net/codec.js';
import { flushWorldNetEvents, processNetEvents } from '../js/net/events.js';
import { heroActor } from '../js/render/entities.js';

test('the guest sees each host impact once, with its actual footprint and no second damage calculation', () => {
  for (const hero of HERO_ROSTER) {
    const team = hero.idx % 2 ? TEAM_BLUE : TEAM_RED;
    const settings = { heroIdx: hero.idx, team, coreMod: 0 };
    const host = createPracticeWorld(settings);
    const world = createPracticeWorld(settings);
    host.duelMode = world.duelMode = true;
    const guest = { world, seenEventId: 0 };
    const packets = [];
    const relay = {
      host: true,
      pushFx(fx, who, x, y, c) {
        if (!['takeoff', 'wave', 'wake'].includes(fx)) return;
        const event = { id: packets.length + 1, k: 'fx', fx, who, x, y, c };
        assert.ok(validEvent(event), JSON.stringify(event));
        packets.push(event);
      },
    };
    const pilot = world.getLocalMech();
    const prior = [pilot.hp, pilot.x, pilot.y];
    for (const slot of [0, 1, 2]) {
      castPracticeSkill(host, slot);
      for (let i = 0; i < 32; i++) {
        host.simulate(.025);
        flushWorldNetEvents(relay, host.drainEvents().netEvents);
        processNetEvents(guest, packets);
        processNetEvents(guest, packets);
        if (i === 6 && hero.skill === 'pulse' && slot === 1) {
          const actor = heroActor(pilot, { world, local: pilot, team, time: world.elapsed });
          assert.ok(actor.height > 85, 'the guest also sees the bull in the air');
        }
        world.stepVFX(.025);
      }
    }
    assert.deepEqual([pilot.hp, pilot.x, pilot.y], prior);
    assert.ok(packets.some(e => e.fx === 'wave'));
    assert.equal(world.castFlares.filter(f => f.kind === 'landing').length, 0);
    // Effects expire in both worlds. Replay a burst into an empty renderer
    // to verify type and radius independently from simulation timing.
    const replay = createPracticeWorld(settings);
    processNetEvents({ world: replay, seenEventId: 0 }, packets);
    assert.deepEqual(replay.shockwaves.map(s => [s.style, s.maxRadius]),
      packets.filter(e => e.fx === 'wave').map(e => [e.c.style, e.c.radius]));
    if (['shield', 'pulse', 'barrage', 'frenzy'].includes(hero.skill)) {
      const expected = { shield: 'shield', pulse: 'thunder', barrage: 'tide', frenzy: 'emp' };
      assert.ok(replay.shockwaves.some(s => s.style === expected[hero.skill]));
      assert.ok(replay.castFlares.some(f => f.kind === 'landing'));
    }
    if (hero.skill === 'pulse') assert.ok(replay.castFlares.some(f => f.kind === 'wake'));
  }
});

test('invalid visual cues cannot supply out-of-bounds geometry to the guest renderer', () => {
  const accept = (fx, c) => validEvent({ k: 'fx', id: 1, x: 10, y: 25, who: -1, fx, c });
  assert.ok(!accept('mine', -8));
  assert.ok(!accept('shield', Infinity));
  assert.ok(accept('shield', 0));
  assert.ok(!accept('wave', null));
  assert.ok(!accept('wave', { color: '#adc265', style: 'ice', radius: 1e20 }));
  assert.ok(!accept('takeoff', { team: 3, heroIdx: 0, radius: 150 }));
  assert.ok(!accept('wake', { angle: NaN, distance: 80 }));
});


test('each ultimate retains a distinct visual signature on the wire', () => {
  const styles = new Set();
  for (const hero of HERO_ROSTER) {
    const host = createPracticeWorld({ heroIdx: hero.idx, team: TEAM_BLUE, coreMod: 0 });
    host.duelMode = true;
    castPracticeSkill(host, 2);
    const burst = host.drainEvents().netEvents.findLast(e => e.fx === 'wave');
    assert.equal(burst.val.style, host.shockwaves.at(-1).style);
    styles.add(burst.val.style);
  }
  assert.equal(styles.size, HERO_ROSTER.length);
});

test('mine, deflection and fox echo impacts keep their footprint on the guest', () => {
  const settings = { heroIdx: 7, team: TEAM_BLUE, coreMod: 0 };
  const host = createPracticeWorld(settings), world = createPracticeWorld(settings);
  host.duelMode = true;
  const pilot = host.getLocalMech();
  castPracticeSkill(host, 2);
  host.mechs = [pilot];
  host.drainEvents();
  host.shockwaves = [];
  host.destroyDecoy(0);
  consumeShieldDeflect(host, pilot);
  detonateBlazeMine(host, { x: 100, y: 200, r: 161, ownerTeam: TEAM_BLUE, owner: pilot.id });
  const ctrl = { world, localId: 1, seenEventId: 0, onSound() {}, onVibrate() {} };
  const sent = [];
  flushWorldNetEvents({ host: true, pushFx(fx, who, x, y, c) {
    const event = { k: 'fx', fx, id: sent.length + 1, x, y, who, c };
    assert.ok(validEvent(event), JSON.stringify(event));
    sent.push(event);
  } }, host.drainEvents().netEvents);
  processNetEvents(ctrl, sent);
  processNetEvents(ctrl, sent);
  const bursts = w => w.shockwaves.map(({ x, y, maxRadius, style }) => ({ x, y, maxRadius, style }));
  assert.deepEqual(world.shockwaves.map(s => s.style), ['shadow', 'shield', 'blaze']);
  assert.deepEqual(bursts(world), bursts(host));
});
