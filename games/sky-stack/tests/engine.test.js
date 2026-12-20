import test from 'node:test';
import assert from 'node:assert/strict';
import { newTower, alignment, position, expand, land } from '../js/engine.js';

test('landing clips both sides, shields protect exactly one miss', () => {
  const tower = newTower(1);
  assert.deepEqual(land(tower, 38).cut, { left: 70, width: 8 });
  assert.deepEqual(land(tower, 30).cut, { left: 30, width: 8 });
  assert.equal(tower.width, 24);
  tower.shields++;
  assert.ok(land(tower, 0).saved);
  assert.ok(land(tower, 0).missed);
  assert.equal(tower.height, 3);
  assert.ok(tower.ended);
});

test('all construction contracts finish, with growth capped and power replenished', () => {
  for (let level = 1; level <= 12; level++) {
    const tower = newTower(level);
    for (let i = 0; i < tower.target; i++) {
      assert.ok(!tower.ended);
      assert.ok(land(tower, tower.left).perfect);
    }
    assert.equal(tower.width, 48);
    assert.equal(tower.power, 8);
    assert.ok(tower.ended);
  }
});

test('gusts, speed changes and expansions respect both screen edges', () => {
  const tower = newTower(0, true);
  tower.left = 60;
  expand(tower);
  assert.equal(tower.left + tower.width, 100);
  for (let i = 0; i < 500; i++) {
    tower.height = i;
    const x = position(tower, i / 7);
    assert.ok(x >= 0 && x + tower.width <= 100);
    tower.slowed = true;
    assert.ok(Math.abs(x - position(tower, i / 7 / 0.48)) < 0.0001);
    tower.slowed = false;
  }
});

test('a supply pickup trades a slice for power in upper districts', () => {
  const tower = newTower(9);
  tower.height = 2;
  const result = land(tower, 36);
  assert.ok(result.caught);
  assert.equal(tower.width, 34);
  assert.equal(tower.power, 7);
});

test('alignment guide predicts actual placement at both edges and with magnetic upgrades', () => {
  for (const magnet of [0, 1, 3]) {
    for (let x = 0; x <= 80; x += .25) {
      const tower = { ...newTower(4), magnet, width: 20 };
      const guide = alignment(tower, x);
      const result = land(tower, x);
      assert.equal(guide, result.perfect ? 'perfect' : result.missed ? 'miss' : 'cut');
    }
  }
});
