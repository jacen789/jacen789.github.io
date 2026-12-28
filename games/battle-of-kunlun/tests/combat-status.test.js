import test from 'node:test';
import assert from 'node:assert/strict';
import { activeEffect, OWN_EFFECTS, publicMark, timeLeft, visibleStatuses } from '../js/core/combat-status.js';
import { SimulationWorld } from '../js/engine/world.js';
import { computeMechSpeed } from '../js/engine/unit.js';
import { applyTimers, timersOf } from '../js/net/codec-snapshot.js';

test('a single mark answers the next hit and leaves ordinary clocks to the status list', () => {
  const unit = { shieldTimer: 1, graceTimer: 2, woundTimer: .2, recoverTimer: .4, redBuffTimer: 8 };
  assert.equal(publicMark(unit).name, '延年');
  unit.graceTimer = 0;
  assert.equal(publicMark(unit).name, '护盾');
  unit.shieldTimer = 0;
  assert.equal(publicMark(unit).name, '重伤');
  unit.woundTimer = 0;
  assert.equal(publicMark(unit).name, '恢复');
  assert.equal(publicMark(unit).mark, '+');
  unit.recoverTimer = 0;
  assert.equal(publicMark(unit), null);
  unit.dead = true;
  unit.shieldTimer = 3;
  assert.equal(publicMark(unit), null);
});

test('slows leave the victim mobile and the ghost form temporarily suppresses that penalty', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ heroIdx: 3 });
  const speed = computeMechSpeed(pilot, 100);
  pilot.spawnProtectTimer = 0;
  pilot.voltStunTimer = .32;
  const slow = publicMark(pilot);
  assert.equal(slow.name, '减速');
  assert.ok(Math.abs(computeMechSpeed(pilot, 100) / speed - .68) < .001);
  pilot.ghostTimer = .2;
  assert.equal(publicMark(pilot).name, '虚化');
  assert.equal(activeEffect(pilot, slow), false);
  assert.ok(computeMechSpeed(pilot, 100) >= speed);
  assert.equal(timeLeft(.0001), '0.1');
  assert.equal(timeLeft(10.3), '11');
});

test('both team views drop unseen enemy effects, retain ally buffs and never publish cooldowns', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const local = w.startSolo({ heroIdx: 4, team });
    const ally = w.mechs.find(m => m.team === team && m !== local);
    const rival = w.mechs.find(m => m.team !== team);
    for (const m of w.mechs) m.spawnProtectTimer = 0;
    local.woundTimer = .8;
    local.recoverTimer = 1;
    ally.tyrantBuffTimer = 34;
    rival.skillCooldowns = [7, 3, 0];
    rival.sniperTimer = 2;
    rival.shieldTimer = .7;
    rival.shieldCharges = 2;
    const read = () => visibleStatuses(w).map(row => row.effect.name);
    w.hasSight = () => false;
    assert.deepEqual(read(), ['重伤', '恢复', '烛龙']);
    w.hasSight = () => true;
    w.isMechStealthedFrom = () => false;
    assert.deepEqual(read(), ['重伤', '恢复', '烛龙', '护盾']);
    const rows = visibleStatuses(w);
    assert.equal(rows[0].isLocal, true);
    assert.ok(rows[0].detail.includes('45%'));
    assert.equal(rows[3].side, 'enemy');
    assert.ok(rows[3].detail.endsWith('×2'));
    w.isMechStealthedFrom = () => true;
    assert.deepEqual(read(), ['重伤', '恢复', '烛龙']);
    w.isMechStealthedFrom = () => false;
    rival.dead = true;
    assert.deepEqual(read(), ['重伤', '恢复', '烛龙']);
  }
});

test('status timers use the same keys without duplicate icons on the receiving end', () => {
  const src = { graceTimer: 1.2, shieldTimer: 2.5, shieldCharges: 1, woundTimer: .33,
    blueBuffTimer: 10, redBuffTimer: 12, tyrantBuffTimer: 30, overlordBuffTimer: 18, hasteTimer: .45 };
  const received = {};
  applyTimers(received, timersOf(src));
  assert.equal(publicMark(received), publicMark(src));
  const keys = OWN_EFFECTS.filter(e => activeEffect(received, e)).map(e => e.key);
  assert.equal(keys.length, new Set(keys).size);
  assert.deepEqual(keys.sort(), Object.keys(src).filter(k => k.endsWith('Timer')).sort());
  applyTimers(received, 0);
  assert.equal(publicMark(received), null);
});
