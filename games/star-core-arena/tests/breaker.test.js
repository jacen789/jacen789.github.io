import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_H,
  BOARD_W,
  BREAKER_UPGRADES,
  BreakerGame,
  CELL,
  MAX_ACTIVE_BALLS,
  OVERDRIVE_COST,
  STARTER_CORES,
} from '../js/engine/breaker.js';

function simulateUntil(game, predicate, maxSec = 18) {
  let elapsed = 0;
  while (elapsed < maxSec && !predicate()) {
    game.step(1 / 60);
    elapsed += 1 / 60;
  }
  return predicate();
}

test('Wave 1 aim straight up hits laser_h and detonates central nova bomb', () => {
  const g = new BreakerGame().start({ coreId: 'fury', mode: 'endless', seed: 12 });
  assert.equal(g.state, 'aim');
  assert.equal(g.ballCount, 6);
  const pts = g.computeAimPreview(-Math.PI * 0.5);
  assert.ok(pts.length >= 2);
  assert.equal(pts[0].x, BOARD_W * 0.5);

  assert.equal(g.fire(-Math.PI * 0.5), true);
  assert.equal(g.state, 'firing');

  let sawLaser = false;
  let sawBomb = false;
  const done = simulateUntil(g, () => {
    for (const ev of g.drainEvents()) {
      if (ev.type === 'laser') sawLaser = true;
      if (ev.type === 'bomb') sawBomb = true;
    }
    return g.state === 'aim';
  });
  assert.equal(done, true, 'Volley should complete and advance cleanly to aim');
  assert.equal(sawLaser, true, 'Laser node should fire horizontally');
  assert.equal(sawBomb, true, 'Nova bomb should detonate on Wave 1');
  assert.equal(g.wave, 2);
  assert.ok(g.score > 200);
});

test('Aim preview clamps shallow angles and reflects off walls', () => {
  const g = new BreakerGame().start({ coreId: 'overclock', seed: 5 });
  g.blocks = [];
  const a = g.setAimAngle(0.5); // Below horizontal -> must clamp upward
  assert.ok(a < 0);
  const pts = g.computeAimPreview(-0.22);
  assert.equal(pts.length, 3, 'Shallow right ray should reflect off right wall');
  assert.ok(pts[1].x > BOARD_W - 16);
  assert.ok(pts[2].x < pts[1].x, 'Reflected segment should travel back left');
});

test('Orb capsule increases permanent ballCount and splitter respects MAX_ACTIVE_BALLS', () => {
  const g = new BreakerGame().start({ coreId: 'fury', seed: 9 });
  g.blocks = [];
  g.nodes = [];
  g._addNode(3, 5, 'orb');
  g._addNode(3, 4, 'split');
  g.ballCount = 3;
  g.fire(-Math.PI * 0.5);
  let maxSeen = 0;
  simulateUntil(g, () => {
    if (g.balls.length > maxSeen) maxSeen = g.balls.length;
    return g.state === 'aim';
  });
  assert.equal(g.ballCount, 4, 'Collecting +1 orb should increment ballCount permanently');
  assert.ok(maxSeen > 1 && maxSeen <= MAX_ACTIVE_BALLS);
});

test('Recall zips all balls home immediately and ends volley cleanly', () => {
  const g = new BreakerGame().start({ coreId: 'bastion', seed: 3 });
  g.ballCount = 20;
  g.fire(-1.2);
  for (let i = 0; i < 20; i++) g.step(1 / 60);
  assert.equal(g.recall(), true);
  const done = simulateUntil(g, () => g.state === 'aim', 3);
  assert.equal(done, true);
  assert.equal(g.balls.length, 0);
});

test('Overdrive arms when charged, doubles damage, and discharges on fire', () => {
  const g = new BreakerGame().start({ coreId: 'fury', seed: 1 });
  assert.equal(g.toggleOverdrive(), false);
  g.overdriveCharge = OVERDRIVE_COST;
  assert.equal(g.toggleOverdrive(), true);
  g.fire(-Math.PI * 0.5);
  assert.equal(g.overdriveCharge, 0);
  assert.equal(g.balls[0].dmg, g.baseDmg * 2);
  assert.ok(g.balls[0].pierce >= 1);
});

test('Breaching row 8 consumes shield and triggers gameover at 0 shields', () => {
  const g = new BreakerGame().start({ coreId: 'fury', seed: 8 });
  g.shields = 1;
  g.blocks = [];
  g.nodes = [];
  // Block at row 7 will descend to row 8 on volley end and breach
  g._addBlock(0, 7, 99);
  g.ballCount = 1;
  g.fire(-0.3);
  const done = simulateUntil(g, () => g.state === 'gameover', 5);
  assert.equal(done, true);
  assert.equal(g.shields, 0);
});

test('Every 3 waves opens 3-choose-1 upgrade draft and Wave 10 spawns 3x2 Boss', () => {
  const g = new BreakerGame().start({ coreId: 'fury', seed: 15 });
  g.wave = 3;
  g.blocks = [];
  g.nodes = [];
  g._finishAdvance();
  assert.equal(g.state, 'draft');
  assert.equal(g.draftChoices.length, 3);
  const pick = g.draftChoices[0];
  assert.equal(g.chooseUpgrade(pick.id), true);
  assert.equal(g.state, 'aim');
  assert.equal(g.getUpgrade(pick.id), 1);

  g._spawnWave(10, false);
  const boss = g.blocks.find((b) => b.kind === 'boss');
  assert.ok(boss, 'Wave 10 must spawn a Boss block');
  assert.equal(boss.w, 3);
  assert.equal(boss.h, 2);
  assert.equal(STARTER_CORES.length, 3);
  assert.equal(BREAKER_UPGRADES.length, 9);
  assert.equal(BOARD_H, 9 * CELL);
});
