import test from 'node:test';
import assert from 'node:assert/strict';
import { IssenWorld } from '../js/engine.js';
import { mulberry32 } from '../js/constants.js';

function setup(options = {}) {
  const world = new IssenWorld({ rng: mulberry32(32) });
  world.startRun(options);
  return world;
}

function advance(world, seconds) {
  for (let i = 0; i < seconds * 30; i++) world.step(1 / 30);
}

function tap(world, target) {
  world.beginAim(target.x + 18, target.y - 12, { snapRadius: 30, isTouch: true });
  world.updateAim(target.x - 16, target.y + 10);
  return world.releaseSlash();
}

test('resuming an endless fight waits for fresh input without trapping wave transitions or daily runs', () => {
  const w = setup();
  w.spawnWave(2);
  const enemy = w.enemies[0];
  const x = enemy.x, y = enemy.y;
  w.state = 'paused';
  assert.ok(w.resumeFromPause());
  advance(w, 15);
  assert.equal(w.awaitingInput, true);
  assert.deepEqual([enemy.x, enemy.y, w.player.hp], [x, y, 3]);
  tap(w, enemy);
  assert.equal(w.awaitingInput, false);
  w.state = 'paused';
  w.enemies.length = 0;
  w.waveClearDelay = .25;
  w.resumeFromPause();
  assert.equal(w.awaitingInput, false);
  advance(w, 1);
  assert.equal(w.state, 'blessing');
  assert.equal(w.resumeFromPause(), false);
  const daily = setup({ mode: 'daily', dailyKey: '2026-01-02' });
  daily.state = 'paused';
  daily.resumeFromPause();
  assert.equal(daily.awaitingInput, false);
});

test('patient opening supports shaky taps and a two-move clear in either orientation', () => {
  for (const size of [[240, 440], [540, 340], [240, 240]]) {
    const w = setup();
    w.setArenaSize(...size);
    w.startRun({ waitForInput: true });
    const [, far, last] = w.enemies;
    assert.equal(tap(w, far).kills, 2);
    advance(w, 20);
    assert.equal(w.player.hp, 3);
    assert.equal(w.enemies.length, 1);
    assert.equal(tap(w, last).kills, 1);
    advance(w, 1.5);
    assert.equal(w.wave, 2);
    assert.equal(w.player.charges, w.player.maxCharges);
    assert.equal(w.player.focus, w.player.maxFocus);
  }
});

test('overlapping projectiles deal one hit and cannot steal a clear', () => {
  const w = setup();
  const volley = () => {
    for (let n = 0; n < 8; n++) w.projectiles.push({ x: 0, y: 0, vx: 0, vy: 0, radius: 8, life: 2 });
    w.player.invulnTimer = 0;
    w.step(1 / 30);
  };
  volley();
  assert.equal(w.player.hp, 2);
  assert.equal(w.projectiles.length, 0);
  assert.ok(w.breath > 0);
  w.enemies.length = 0;
  volley();
  assert.equal(w.player.hp, 2);
  assert.equal(w.projectiles.length, 0);
  assert.ok(w.waveClearDelay > 0);
});

test('one recovery preserves the run, prevents spawn hits and waits for a new gesture', () => {
  const w = setup();
  w.blessings.longblade = 1;
  w.score = 987;
  w.player.invulnTimer = 0;
  w.player.hp = 1;
  w._hurtPlayer(1, 1);
  assert.equal(w.state, 'gameover');
  const enemies = w.enemies;
  w.beams.push({ timer: .05 });
  w.projectiles.push({ x: 0, y: 0 });
  assert.equal(w.resumeRun(), true);
  assert.equal(w.enemies, enemies);
  assert.equal(w.blessings.longblade, 1);
  assert.equal(w.score, 987);
  assert.equal(w.player.hp, 3);
  assert.equal(w.projectiles.length + w.beams.length, 0);
  advance(w, 10);
  assert.equal(w.simTime, 0);
  assert.equal(w.awaitingInput, true);
  tap(w, w.enemies[0]);
  assert.equal(w.awaitingInput, false);
  w.state = 'gameover';
  assert.equal(w.resumeRun(), false);
  w.startRun({ mode: 'daily', relaxed: true });
  w.setRelaxed(true);
  assert.equal(w.relaxed, false);
  w.state = 'gameover';
  assert.equal(w.resumeRun(), false);
});

test('half speed changes enemy time only, and a run cannot be reclassified by switching back', () => {
  const w = setup({ relaxed: true });
  const other = setup();
  for (const world of [w, other]) {
    world.enemies.length = 0;
    world.spawnWave(2);
    world.player.focus = 0;
  }
  const start = w.enemies[0].x;
  advance(w, .5);
  advance(other, .5);
  assert.equal(w.player.focus, other.player.focus);
  assert.ok(Math.abs((w.enemies[0].x - start) * 2 - (other.enemies[0].x - start)) < .001);
  w.setRelaxed(false);
  assert.equal(w.usedRelaxed, true);
  w.startRun();
  assert.equal(w.usedRelaxed, false);
});

test('a second strike beats a cracked shield in endless only, preview matches release', () => {
  for (const mode of ['endless', 'daily']) {
    const w = setup({ mode });
    w.enemies.length = 0;
    w._addEnemy('warden', 175, 0);
    w.beginAim(175, 0);
    assert.ok(w.releaseSlash().clang);
    w.beginAim(175, 0);
    assert.equal(w.getAimPreview().expectedCount, mode === 'daily' ? 0 : 1);
    assert.equal(w.releaseSlash().kills, mode === 'daily' ? 0 : 1);
  }
});

test('cutting the final petal interrupts the boss and opens its core', () => {
  const w = setup();
  w.enemies.length = 0;
  w.spawnWave(5);
  const boss = w.enemies[0];
  boss.petals = [{ angle: Math.PI / 2, radius: 15 }];
  w.beams.push({ timer: .05 });
  tap(w, boss);
  assert.equal(boss.petals.length, 0);
  assert.ok(boss.stunTimer > 0);
  assert.equal(boss.maxHp - boss.hp, 2);
  assert.equal(w.beams.length, 0);
});

test('opening threats never stack against walls, and the whole boss fits within one dash', () => {
  const w = setup();
  for (const [width, height] of [[240, 240], [240, 440], [540, 340]]) {
    w.setArenaSize(width, height);
    for (let i = 0; i < 800; i++) {
      w.player.x = w._randRange(-width + 26, width - 26);
      w.player.y = w._randRange(-height + 26, height - 26);
      w.enemies.length = 0;
      w.spawnWave(2 + i % 4);
      for (const e of w.enemies) {
        const d = Math.hypot(w.player.x - e.x, w.player.y - e.y);
        assert.ok(d >= 155 && d <= w.getMaxRange());
        if (e.kind === 'oni') {
          assert.ok(d >= 185);
          assert.ok(Math.abs(e.x) <= width - 84 && Math.abs(e.y) <= height - 84);
        }
        for (const other of w.enemies) {
          if (other !== e) assert.ok(Math.hypot(other.x - e.x, other.y - e.y) >= 84);
        }
      }
    }
  }
});

test('every post-boss pattern keeps a safe distance from the player and other enemies', () => {
  const w = setup();
  for (const [width, height] of [[240, 240], [240, 440], [540, 340]]) {
    w.setArenaSize(width, height);
    for (let i = 0; i < 250; i++) {
      w.player.x = w._randRange(-width + 26, width - 26);
      w.player.y = w._randRange(-height + 26, height - 26);
      w.enemies.length = 0;
      w.spawnWave(6 + (i % 4) + 5 * Math.floor(i / 4));
      for (const e of w.enemies) {
        assert.ok(Math.hypot(e.x - w.player.x, e.y - w.player.y) >= 165);
        for (const other of w.enemies) {
          if (other !== e) assert.ok(Math.hypot(e.x - other.x, e.y - other.y) >= 75);
        }
        if (e.pairId) assert.equal(w.enemies.filter(o => o.pairId === e.pairId).length, 2);
      }
    }
  }
});
test('each twin has one partner even in a formation with four adjacent twins', () => {
  const w = new IssenWorld();
  w.startRun();
  for (const wave of [3, 8, 13, 18, 23]) {
    w.enemies = [];
    w.spawnWave(wave);
    const twins = w.enemies.filter(e => e.kind === 'twins');
    assert.equal(twins.length, wave === 3 ? 2 : 4);
    for (const twin of twins) assert.equal(twins.filter(e => e.pairId === twin.pairId).length, 2);
  }
});
test('late gold guards resist passive chains and can be defeated with two taps or a single held strike', () => {
  const w = setup();
  for (const wave of [6, 7, 8, 9, 11, 14, 16, 24]) {
    w.enemies = [];
    w.spawnWave(wave);
    assert.equal(w.enemies.some(e => e.plated), wave >= 11);
  }
  w.enemies = [];
  let guard = w._addEnemy('ronin', 160, 0, { plated: true });
  assert.equal(w._damageEnemy(guard, 3, 0, 'arc'), false);
  w.blessings = { afterimage: 2, crescent: 2, shockwave: 2 };
  assert.equal(tap(w, guard).kills, 0);
  advance(w, .42);
  assert.equal(guard.dead, false);
  assert.equal(guard.plated, false);
  assert.equal(w.player.charges, w.player.maxCharges);
  assert.equal(tap(w, guard).kills, 1);
  w.enemies = [];
  guard = w._addEnemy('archer', w.player.x - 170, w.player.y, { plated: true });
  w.beginAim(guard.x, guard.y);
  advance(w, .4);
  assert.equal(w.aim.perfectIai, true);
  assert.equal(w.releaseSlash().kills, 1);
  assert.ok(guard.dead);
});

test('only post-intro endless bosses get a guard, and a timed slash cuts an extra petal', () => {
  for (const mode of ['endless', 'daily']) {
    const w = setup({ mode });
    w.enemies = [];
    w.spawnWave(10);
    const boss = w.enemies[0];
    assert.equal(boss.guarded, mode === 'endless');
    const hp = boss.hp;
    w._damageEnemy(boss, 1, 0, 'arc');
    assert.ok(Math.abs(hp - boss.hp - (mode === 'endless' ? .35 : 1)) < 1e-6);
    boss.petals = [{ angle: Math.PI, radius: 15 }];
    w.beginAim(boss.x, boss.y);
    w.aim.perfectIai = true;
    w.releaseSlash();
    assert.equal(boss.petals.length, mode === 'endless' ? 0 : 1);
  }
});
