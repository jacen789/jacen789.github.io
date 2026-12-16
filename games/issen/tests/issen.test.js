import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BLESSINGS,
  THEMES,
  getComboRank,
  getDailyDateKey,
  getRankTitle,
  hashStringSeed,
  mulberry32,
} from '../js/constants.js';
import { IssenWorld, segmentCircleHit } from '../js/engine.js';

test('segmentCircleHit accurately detects swept hits and misses along slash corridor', () => {
  const hit = segmentCircleHit(-100, 0, 100, 0, 20, 12, 20);
  assert.ok(hit && hit.hit);
  assert.ok(hit.dist <= 20);

  const miss = segmentCircleHit(-100, 0, -20, 0, 40, 0, 18);
  assert.equal(miss, null);
});

test('kill chain refunds dash charge, increments combo, and spawns physical bisection corpses', () => {
  const world = new IssenWorld();
  world.startRun();
  world.enemies = [];
  world._addEnemy('ronin', 140, 0);

  world.player.x = 0;
  world.player.y = 0;
  world.player.charges = 2;

  world.beginAim(10, 0);
  world.updateAim(220, 0);
  const res = world.releaseSlash();

  assert.equal(res.executed, true);
  assert.equal(res.kills, 1);
  assert.equal(world.combo, 1);
  assert.equal(world.player.charges, 2, 'Kill should refund consumed dash charge');
  assert.equal(world.corpses.length, 2, 'Killed enemy should split into 2 physical halves');
});

test('bullet-time aim slows world simulation speed and drains Focus resource cleanly', () => {
  const world = new IssenWorld();
  world.startRun();
  const focusStart = world.player.focus;
  const simStart = world.simTime;

  world.beginAim(0, 0);
  for (let i = 0; i < 10; i++) {
    world.step(0.05); // 0.50s real time
  }

  assert.ok(world.player.focus < focusStart, 'Focus should drain while holding bullet-time');
  assert.ok(world.simTime - simStart < 0.12, `World simTime should slow during bullet-time, elapsed=${world.simTime - simStart}`);
});

test('projectile parry converts crimson orb into gilded homing counter-shard and kills nearby foe', () => {
  const world = new IssenWorld();
  world.startRun();
  world.enemies = [];
  const enemy = world._addEnemy('ronin', 240, 0);
  world.projectiles = [
    { id: 999, x: 110, y: 0, vx: -200, vy: 0, radius: 8, life: 3 },
  ];

  world.player.x = 0;
  world.player.y = 0;
  world.beginAim(10, 0);
  world.updateAim(160, 0);
  const res = world.releaseSlash();

  assert.equal(res.parries, 1);
  assert.equal(world.parries, 1);
  assert.equal(world.counterShards.length, 1);

  for (let i = 0; i < 30; i++) {
    world.step(0.02);
  }
  assert.equal(enemy.dead || world.enemies.length === 0, true, 'Homing counter-shard should slay target');
});

test('shield warden blocks front slash with clang, but flank cut slays cleanly', () => {
  const world = new IssenWorld();
  world.startRun();
  world.enemies = [];
  const warden = world._addEnemy('warden', 150, 0);
  warden.shieldAngle = Math.PI; // Facing left toward player at (0, 0)

  world.player.x = 0;
  world.player.y = 0;
  world.beginAim(10, 0);
  world.updateAim(220, 0);
  const blocked = world.releaseSlash();

  assert.equal(blocked.clang, true);
  assert.equal(blocked.kills, 0);
  assert.equal(warden.dead, false);

  // Now dash behind warden from right side (260 -> 80) -> hits unshielded back!
  world.player.x = 260;
  world.player.y = 0;
  world.player.charges = 3;
  world.beginAim(240, 0);
  world.updateAim(70, 0);
  const flanked = world.releaseSlash();

  assert.equal(flanked.clang, false);
  assert.equal(flanked.kills, 1);
  assert.equal(warden.dead, true);
});

test('tethered twins cleaved in one stroke trigger resonance detonation across surrounding enemies', () => {
  const world = new IssenWorld();
  world.startRun();
  world.enemies = [];
  world._addEnemy('twins', 90, 0, { pairId: 7 });
  world._addEnemy('twins', 180, 0, { pairId: 7 });
  const bystander = world._addEnemy('ronin', 240, 95); // Within 185px of (180,0), outside direct line

  world.player.x = 0;
  world.player.y = 0;
  world.beginAim(10, 0);
  world.updateAim(230, 0);
  const res = world.releaseSlash();

  assert.equal(res.kills, 3, 'Double-cleaving twins should detonate and kill bystander');
  assert.equal(bystander.dead, true);
});

test('Wave 5 Oni Boss spawns with shield petals and defeat triggers healing & blessing draft', () => {
  const world = new IssenWorld();
  world.startRun();
  world.enemies = [];
  world.spawnWave(5);

  const boss = world.enemies.find((e) => e.kind === 'oni');
  assert.ok(boss, 'Wave 5 must spawn Oni Boss');
  assert.ok(boss.petals.length >= 3);

  world.player.hp = 2;
  world._damageEnemy(boss, boss.hp, 0, 'blade');
  assert.equal(boss.dead, true);
  assert.equal(world.player.hp, 3, 'Defeating Boss heals +1 HP');

  // Step through wave clear delay to trigger Blessing choice
  for (let i = 0; i < 30; i++) {
    world.step(0.03);
  }
  assert.equal(world.state, 'blessing');
  assert.equal(world.blessingChoices.length, 3);
  const chosenId = world.blessingChoices[0].id;
  assert.equal(world.chooseBlessing(chosenId), true);
  assert.equal(world.state, 'playing');
  assert.equal(world.wave, 6);
});

test('Daily Seed PRNG produces deterministic identical first wave and dual themes are valid', () => {
  assert.equal(BLESSINGS.length, 12);
  assert.ok(THEMES.ink && THEMES.paper);
  assert.equal(getRankTitle(60000), '一闪神话');

  const key = getDailyDateKey(new Date('2026-12-16T00:00:00Z'));
  const w1 = new IssenWorld();
  w1.startRun({ mode: 'daily', dailyKey: key });
  const w2 = new IssenWorld();
  w2.startRun({ mode: 'daily', dailyKey: key });

  assert.equal(w1.enemies.length, w2.enemies.length);
  for (let i = 0; i < w1.enemies.length; i++) {
    assert.equal(w1.enemies[i].kind, w2.enemies[i].kind);
    assert.ok(Math.abs(w1.enemies[i].x - w2.enemies[i].x) < 1e-6);
    assert.ok(Math.abs(w1.enemies[i].y - w2.enemies[i].y) < 1e-6);
  }

  const prng = mulberry32(hashStringSeed('issen-test'));
  assert.ok(prng() >= 0 && prng() < 1);
});

test('blessings (afterimage, arc, twin_step, parry_nova, renewal) apply real gameplay effects', () => {
  const world = new IssenWorld();
  world.startRun();
  world.state = 'blessing';
  assert.equal(world.chooseBlessing('twin_step'), true);
  assert.equal(world.player.maxCharges, 4);

  world.state = 'blessing';
  assert.equal(world.chooseBlessing('renewal'), true);
  assert.equal(world.player.maxHp, 4);
  assert.equal(world.player.hp, 4);

  world.blessings.afterimage = 1;
  world.blessings.arc = 1;
  world.blessings.parry_nova = 1;
  world.enemies = [];
  const mainEnemy = world._addEnemy('ronin', 100, 0);
  const arcTarget = world._addEnemy('ronin', 195, 60); // Within 170px of (100,0)
  world.projectiles = [{ id: 888, x: 60, y: 0, vx: -150, vy: 0, radius: 8, life: 3 }];

  world.player.x = 0;
  world.player.y = 0;
  world.beginAim(10, 0);
  world.updateAim(160, 0);
  const res = world.releaseSlash();

  assert.equal(mainEnemy.dead, true);
  assert.equal(arcTarget.dead, true, 'Arc blessing should chain to nearby target');
  assert.equal(world.afterimages.length, 1, 'Afterimage blessing should queue follow-up phantom strike');
  assert.ok(world.counterShards.length >= 2, `Parry Nova should spawn extra counter-shards (got ${res.parries}, shards=${world.counterShards.length})`);
});

test('Verlet scarf maintains 8 continuous nodes and spawns 5-step dash ghosts across teleport slash', () => {
  const world = new IssenWorld();
  world.startRun();
  assert.equal(world.scarf.length, 8);

  world.player.x = -120;
  world.player.y = 0;
  world.beginAim(0, 0);
  world.updateAim(160, 0);
  const res = world.releaseSlash();

  assert.equal(res.executed, true);
  assert.equal(world.dashGhosts.length, 5, 'Dash slash should emit 5 interpolated ghosts');

  for (let i = 0; i < 12; i++) {
    world.step(0.016);
  }
  for (let i = 1; i < world.scarf.length; i++) {
    const segLen = Math.hypot(world.scarf[i].x - world.scarf[i - 1].x, world.scarf[i].y - world.scarf[i - 1].y);
    assert.ok(segLen <= 12, `Scarf segment ${i} stretched too far: ${segLen}`);
  }
});

test('swirling courtyard petals react dynamically to blade wake turbulence', () => {
  const world = new IssenWorld();
  world.startRun();
  assert.equal(world.petals.length, 28);

  const testPetal = world.petals[0];
  testPetal.x = 120;
  testPetal.y = 10;
  testPetal.vx = -15;
  testPetal.vy = 15;
  const speedBefore = Math.hypot(testPetal.vx, testPetal.vy);

  world.player.x = 0;
  world.player.y = 0;
  world.beginAim(10, 0);
  world.updateAim(240, 0);
  world.releaseSlash();

  const speedAfter = Math.hypot(testPetal.vx, testPetal.vy);
  assert.ok(speedAfter > speedBefore + 40, `Petal wake should accelerate nearby petal (${speedBefore} -> ${speedAfter})`);
});

test('Perfect Iai sweet spot emits cue, widens slash corridor by 1.25x, and awards +50% bonus score', () => {
  const world = new IssenWorld();
  world.startRun();
  world.enemies = [];
  const baseWidth = world.getSlashHalfWidth();

  world.player.x = 0;
  world.player.y = 0;
  world._addEnemy('ronin', 140, 0);

  world.beginAim(10, 0);
  world.updateAim(200, 0);
  // Hold for 0.32s real time -> enters 0.26..0.62s sweet spot
  for (let i = 0; i < 8; i++) {
    world.step(0.04);
  }

  assert.equal(world.aim.perfectIai, true, 'Holding 0.32s should activate Perfect Iai');
  assert.ok(Math.abs(world.getSlashHalfWidth() - baseWidth * 1.25) < 1e-6);

  const events = world.drainEvents();
  assert.ok(events.some((e) => e.type === 'perfect_iai'), 'Entering sweet spot should emit perfect_iai audio event');

  const res = world.releaseSlash();
  assert.equal(res.perfectIai, true);
  assert.equal(world.score, 180, 'Base 120 score should boost +50% to 180 on Perfect Iai');
  assert.ok(world.popups.some((p) => p.text === '完美居合!'), 'Should spawn 完美居合! popup');
});

test('multi-kill finisher triggers Kurosawa inverse freeze frame and getComboRank climbs tiers', () => {
  assert.equal(getComboRank(0).kanji, '初');
  assert.equal(getComboRank(6).label, '破空');
  assert.equal(getComboRank(25).label, '无双');

  const world = new IssenWorld();
  world.startRun();
  world.enemies = [];
  world.player.x = 0;
  world.player.y = 0;
  world._addEnemy('ronin', 80, 0);
  world._addEnemy('archer', 150, 0);
  world._addEnemy('warden', 220, 0);
  world.enemies[2].shieldAngle = 0; // shield facing away -> clean 3-kill strike

  world.beginAim(10, 0);
  world.updateAim(280, 0);
  const res = world.releaseSlash();

  assert.equal(res.kills, 3);
  assert.equal(world.finisher.active, true);
  assert.ok(world.hitStopTimer >= 0.13);
  assert.ok(world.corpses.every((c) => typeof c.shieldAngle === 'number' && typeof c.aimAngle === 'number'));

  const events = world.drainEvents();
  assert.ok(events.some((e) => e.type === 'finisher' && e.kills === 3));
});

test('the first gesture starts the simulation and the opening line can chain two targets', () => {
  const world = new IssenWorld();
  world.startRun({ waitForInput: true });
  for (let i = 0; i < 200; i++) world.step(.05);
  assert.equal(world.simTime, 0);
  assert.equal(world.player.hp, 3);
  const { x, y } = world.enemies[1];
  world.beginAim(x, y);
  world.step(.04);
  assert.ok(world.simTime > 0);
  assert.equal(world.getAimPreview().expectedCount, 2);
  assert.equal(world.releaseSlash().kills, 2);
});

test('exhausted focus stays empty until aim ends', () => {
  const world = new IssenWorld();
  world.startRun();
  world.beginAim(60, 50);
  world.player.focus = .01;
  for (let i = 0; i < 5; i++) {
    world.step(.05);
    assert.equal(world.player.focus, 0);
  }
  assert.ok(Math.abs(world.simTime - .25) < .00001);
  world.cancelAim();
  world.step(.05);
  assert.ok(world.player.focus > 0);
});

test('the nearest shield stops both preview and dash, independent of spawn order', () => {
  const world = new IssenWorld();
  world.startRun();
  world.enemies = [];
  world._addEnemy('warden', 270, 0);
  const front = world._addEnemy('warden', 146, 0);
  world._addEnemy('ronin', 205, 0);
  world.beginAim(350, 0);
  const preview = world.getAimPreview();
  assert.deepEqual([...preview.blockedIds], [front.id]);
  assert.equal(preview.expectedCount, 0);
  const hit = world.releaseSlash();
  assert.equal(hit.clang, true);
  assert.equal(hit.kills, 0);
  assert.equal(world.player.x, preview.endX);
  assert.equal(world.player.y, preview.endY);
});

test('daily waves and blessing drafts are independent of previous particle count', () => {
  const runs = [new IssenWorld(), new IssenWorld()];
  for (const [idx, w] of runs.entries()) {
    w.startRun({ mode: 'daily', dailyKey: '2026-10-05' });
    w.enemies = [];
    w._spawnParticles(0, 0, 12 * idx, 'spark');
    w.spawnWave(4);
    w._spawnParticles(0, 0, 17 * idx, 'spark');
    w._offerBlessings();
  }
  assert.deepEqual(runs[0].enemies, runs[1].enemies);
  assert.deepEqual(runs[0].blessingChoices, runs[1].blessingChoices);
});

test('twins detonate at the second twin even with a later unrelated kill', () => {
  const world = new IssenWorld();
  world.startRun();
  world.enemies = [];
  world._addEnemy('twins', 120, 0, { pairId: 3 });
  world._addEnemy('twins', 65, 0, { pairId: 3 });
  world._addEnemy('ronin', 345, 0);
  const bystander = world._addEnemy('ronin', 100, 120);
  world.beginAim(365, 0);
  world.releaseSlash();
  assert.equal(bystander.dead, true);
});
