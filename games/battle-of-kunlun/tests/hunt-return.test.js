import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationWorld } from '../js/engine/world.js';
import { inHomeSpring } from '../js/engine/recall.js';
import { deployWave } from '../js/engine/minions.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';

function crossing(team, aiEnabled, hp) {
  const w = new SimulationWorld();
  const m = w.startSolo({ heroIdx: 17, team, aiEnabled, rosterSeed: 4265852524 });
  Object.assign(m, { x: 1800, y: 1800, hp, kind: aiEnabled ? 'local' : 'bot', spawnProtectTimer: 0, moveThrottle: 0 });
  const enemy = w.mechs.find(u => u.team !== team && u.role === 'marksman');
  Object.assign(w, { obstacles: [], neutrals: [], minions: [], mechs: [m], bushes: [], nextWave: Infinity });
  w._stepPendingSpawns = () => {};
  return { w, m, enemy };
}

test('a short pounce clears a visible pair, saving the dash when alone, hurt, exposed or on the way home', () => {
  for (const team of [0, 1]) for (const mode of ['pair', 'single', 'wall', 'tower', 'hidden', 'weak', 'home', 'saved']) {
    const { w, m } = crossing(team, false, ({ weak: 58, home: 72, saved: 98 })[mode] ?? 162);
    m.returningToSpring = mode === 'home' || mode === 'saved';
    const sign = team ? -1 : 1;
    deployWave(w);
    w.minions = w.minions.filter(u => u.team !== team && u.lane === 'mid').slice(0, mode === 'single' ? 1 : 2);
    w.minions.forEach((u, i) => Object.assign(u, { x: m.x + sign * (174 + i * 25), y: m.y + sign * (i * 30 - 12) }));
    if (mode === 'wall') w.obstacles.push({ x: m.x + sign * 95, y: m.y, r: 45 });
    if (mode === 'hidden') w.hasSight = () => false;
    if (mode === 'tower') {
      const tower = w.structures.find(s => s.team !== team && s.lane === 'mid' && s.role === 'outer');
      Object.assign(tower, { x: m.x + 300 * sign, y: m.y });
    }
    w.advanceFrame(1 / 60);
    const clear = mode === 'pair' || mode === 'saved';
    assert.equal(m.skillCooldowns[0] > 0, clear, mode);
    if (clear) {
      assert.equal(m.landing.skill.id, 'hunt_q');
      assert.ok(Math.abs(m.landing.x - 1800) < 140);
      const hp = w.minions.map(u => u.hp);
      for (let n = 0; n < 16; n++) w.advanceFrame(1 / 60);
      for (const [i, unit] of w.minions.entries()) {
        assert.ok(unit.hp < hp[i]);
        assert.ok(!unit.pushTime);
      }
    }
  }
});

test('[slow] protect a recall from a pursuer without turning back, reacting to a hidden foe or cancelling the last beat', () => {
  for (const team of [0, 1]) for (const aiEnabled of [true, false]) {
    for (const mode of ['approach', 'shot', 'last', 'brush', 'quiet']) {
      const { w, m, enemy } = crossing(team, aiEnabled, 44);
      const angle = -Math.PI / 4 + (team ? Math.PI : 0);
      Object.assign(enemy, { x: m.x + Math.cos(angle) * 302, y: m.y + Math.sin(angle) * 302,
        spawnProtectTimer: 0, kind: 'remote', angle: angle + Math.PI });
      const tick = () => w.advanceFrame(1 / 30);
      for (let f = 0; f < (mode === 'last' ? 87 : 27); f++) tick();
      assert.ok(m.recallTimer > 0);
      if (mode !== 'quiet') w.mechs.push(enemy);
      if (mode === 'shot' || mode === 'last') performBasicAttack(w, enemy, angle + Math.PI);
      if (mode === 'brush') {
        w.bushes = [{ x: enemy.x, y: enemy.y, r: 58 }];
        enemy.combatDelay = 0;
      }
      const flee = mode === 'approach' || mode === 'shot';
      for (let i = 0; i < 30; i++) {
        tick();
        if (i === 1) assert.equal(m.recallTimer === 0, flee, mode);
        if (!inHomeSpring(m)) assert.ok(Math.hypot(m.x - enemy.x, m.y - enemy.y) > 295, mode);
      }
      assert.equal(m.skillCooldowns[1] > 0, mode === 'shot', mode);
      assert.equal(m.skillCooldowns[0] > 0, flee, mode);
      assert.ok(m.hp >= 44);
      w.mechs = [m];
      // Evading a real pursuit triggered first aid. A saved hunter should
      // stay on the field after creating space, not restart the channel.
      if (flee) {
        assert.ok(m.hp >= m.maxHp * .48);
        for (let i = 0; i < 100; i++) {
          tick();
          assert.ok(!m.returningToSpring && !m.recallTimer && !inHomeSpring(m), mode);
        }
      } else {
        for (let i = 0; i < 300 && !inHomeSpring(m); i++) tick();
        assert.ok(inHomeSpring(m), mode);
      }
    }
  }
});
