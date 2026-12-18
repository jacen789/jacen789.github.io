import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_H,
  BOARD_W,
  BREAKER_UPGRADES,
  BreakerGame,
  CELL,
  LAUNCH_Y,
  MAX_ACTIVE_BALLS,
  MIN_ANGLE,
  OVERDRIVE_COST,
  STARTER_CORES,
  blockRect,
  nodeCenter,
} from '../js/engine.js';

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

test('findBestAimAngle deterministically targets Wave 1 Laser + Nova Bomb combo and clears high-value targets', () => {
  const g = new BreakerGame().start({ coreId: 'fury', mode: 'endless', seed: 12 });
  const best1 = g.findBestAimAngle();
  const best2 = g.findBestAimAngle();
  assert.deepEqual(best1, best2, 'findBestAimAngle must be strictly deterministic');
  assert.ok(best1.angle >= -Math.PI + MIN_ANGLE && best1.angle <= -MIN_ANGLE);
  assert.ok(best1.score > 200);
  assert.ok(best1.targetKind === 'bomb' || best1.targetKind === 'laser_h');
  assert.ok(best1.targetPos && typeof best1.targetPos.x === 'number' && typeof best1.targetPos.y === 'number');

  assert.equal(g.fire(best1.angle), true);
  let sawLaser = false;
  let sawBomb = false;
  const done = simulateUntil(g, () => {
    for (const ev of g.drainEvents()) {
      if (ev.type === 'laser') sawLaser = true;
      if (ev.type === 'bomb') sawBomb = true;
    }
    return g.state === 'aim';
  });
  assert.equal(done, true);
  assert.equal(sawLaser, true, 'Smart salvo should trigger Wave 1 laser_h');
  assert.equal(sawBomb, true, 'Smart salvo should detonate Wave 1 Nova Bomb');
  assert.ok(g.score > 250);
});

test('findBestAimAngle prioritizes urgent low-row threat close to breaching and saves shield', () => {
  const g = new BreakerGame().start({ coreId: 'fury', seed: 21 });
  g.blocks = [];
  g.nodes = [];
  g.shields = 3;
  g.ballCount = 6;
  // Distant low-priority block at row 1 vs imminent breach threat at row 7
  g._addBlock(5, 1, 8, { kind: 'armor' });
  g._addBlock(1, 7, 4, { kind: 'armor' });

  const best = g.findBestAimAngle();
  assert.equal(best.targetKind, 'urgent', 'Should prioritize urgent row 7 block over high-row block');
  assert.ok(best.targetPos.x < BOARD_W * 0.4, 'Target position should point at col 1 urgent block');

  g.fire(best.angle);
  const done = simulateUntil(g, () => g.state === 'aim');
  assert.equal(done, true);
  assert.equal(g.shields, 3, 'Destroying urgent row 7 block should prevent any shield breach');
});

test('findBestAimAngle targets off-center Laser / Nova Bomb / Orb and collects or triggers them', () => {
  const g = new BreakerGame().start({ coreId: 'fury', seed: 33 });
  g.blocks = [];
  g.nodes = [];
  g.ballCount = 6;
  g._addBlock(0, 2, 12, { kind: 'armor' });
  g._addNode(5, 4, 'laser_h');
  g._addBlock(4, 4, 3, { kind: 'armor' });
  g._addBlock(5, 3, 2, { kind: 'bomb' });
  g._addBlock(6, 3, 3, { kind: 'armor' });

  const best = g.findBestAimAngle();
  assert.ok(best.targetKind === 'laser_h' || best.targetKind === 'bomb');
  g.fire(best.angle);
  let sawLaser = false;
  let sawBomb = false;
  const done = simulateUntil(g, () => {
    for (const ev of g.drainEvents()) {
      if (ev.type === 'laser') sawLaser = true;
      if (ev.type === 'bomb') sawBomb = true;
    }
    return g.state === 'aim';
  });
  assert.equal(done, true);
  assert.ok(sawLaser || sawBomb, 'Firing along smart aim angle should trigger high-value laser or bomb');
});

test('snapAimAngle magnetically locks onto nearby special targets and leaves distant angles unchanged', () => {
  const g = new BreakerGame().start({ coreId: 'fury', seed: 44 });
  g.blocks = [];
  g.nodes = [];
  const laser = g._addNode(1, 4, 'laser_h');
  const orb = g._addNode(3, 2, 'orb');
  const bomb = g._addBlock(5, 3, 2, { kind: 'bomb' });

  const lc = nodeCenter(laser);
  const laserAng = Math.atan2(lc.y - LAUNCH_Y, lc.x - g.turretX);
  const snapLaser = g.snapAimAngle(laserAng + 0.025, 0.045);
  assert.ok(snapLaser.lockedTarget, 'Should lock onto nearby laser_h within threshold');
  assert.equal(snapLaser.lockedTarget.kind, 'laser_h');
  assert.ok(Math.abs(snapLaser.angle - laserAng) < 1e-6);

  const br = blockRect(bomb);
  const bombAng = Math.atan2(br.cy - LAUNCH_Y, br.cx - g.turretX);
  const snapBomb = g.snapAimAngle(bombAng - 0.03, 0.045);
  assert.ok(snapBomb.lockedTarget, 'Should lock onto nearby bomb within threshold');
  assert.equal(snapBomb.lockedTarget.kind, 'bomb');
  assert.ok(Math.abs(snapBomb.angle - bombAng) < 1e-6);

  const oc = nodeCenter(orb);
  const orbAng = Math.atan2(oc.y - LAUNCH_Y, oc.x - g.turretX);
  const snapOrb = g.snapAimAngle(orbAng + 0.015, 0.045);
  assert.ok(snapOrb.lockedTarget, 'Should lock onto nearby orb within threshold');
  assert.equal(snapOrb.lockedTarget.kind, 'orb');

  // Distant angle well outside threshold must remain unchanged with null lockedTarget
  const distantAng = -0.35;
  const noSnap = g.snapAimAngle(distantAng, 0.045);
  assert.equal(noSnap.lockedTarget, null);
  assert.ok(Math.abs(noSnap.angle - distantAng) < 1e-6);

  // Occluded special target behind a solid armor block must not falsely lock
  g._addBlock(3, 4, 10, { kind: 'armor' });
  const occludedOrb = g.snapAimAngle(orbAng + 0.01, 0.045);
  assert.equal(occludedOrb.lockedTarget, null, 'Occluded orb behind armor block should not snap');
});

test('Auto-speed nudge boosts speedMult to 2x after 7 seconds and restores cleanly after volley', () => {
  const g = new BreakerGame().start({ coreId: 'fury', seed: 55 });
  g.blocks = [];
  g.nodes = [];
  g.ballCount = 1;
  g.speedMult = 1;
  g.fire(-Math.PI * 0.5);
  // Keep a single stray ball bouncing gently near the top so volley lasts > 7s
  g.balls[0].x = BOARD_W * 0.5;
  g.balls[0].y = 120;
  g.balls[0].vx = 980;
  g.balls[0].vy = 0;

  let sawAutoSpeed = false;
  for (let i = 0; i < 460; i++) {
    g.step(1 / 60);
    // Keep ball aloft until past 7s
    if (g.balls.length > 0 && g.volleyTime < 7.2) {
      g.balls[0].y = 120;
      g.balls[0].vy = 0;
    }
    for (const ev of g.drainEvents()) {
      if (ev.type === 'auto_speed') sawAutoSpeed = true;
    }
    if (sawAutoSpeed) break;
  }

  assert.equal(sawAutoSpeed, true, 'Volley lasting > 7s at 1x should emit auto_speed');
  assert.equal(g.speedMult, 2, 'Auto-speed nudge should boost speedMult to 2');
  assert.equal(g.autoBoosted, true);

  g.recall();
  const done = simulateUntil(g, () => g.state === 'aim', 3);
  assert.equal(done, true);
  assert.equal(g.speedMult, 1, 'Auto-boosted speed should restore to 1x when volley ends');
  assert.equal(g.autoBoosted, false);
});
