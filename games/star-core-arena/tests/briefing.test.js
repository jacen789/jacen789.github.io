import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_BASES, ARENA_TURRETS, HERO_ROSTER } from '../js/core/constants.js';
import { battleGoal, formatElapsed } from '../js/core/battle-guide.js';
import { SimulationWorld } from '../js/engine/world.js';
import { HudView } from '../js/ui/hud.js';
import { portraitPosition } from '../js/ui/lobby.js';

test('both teams get actionable directions as structures are destroyed or threatened', () => {
  for (const team of [0, 1]) {
    const buildings = [...ARENA_BASES, ...ARENA_TURRETS].map(s => ({ ...s, hp: s.maxHp }));
    const local = { team };
    const tower = battleGoal(buildings, local).target;
    assert.equal(tower.kind, 'turret');
    assert.notEqual(tower.team, team);
    tower.destroyed = true;
    assert.equal(battleGoal(buildings, local).target.kind, 'base');
    const base = buildings.find(s => s.team === team && s.kind === 'base');
    base.underAttackCd = 3;
    assert.equal(battleGoal(buildings, local).target, base);
    assert.equal(battleGoal(buildings, { ...local, dead: true }), null);
  }
});

test('clock and portrait atlas map battle state to display values', () => {
  assert.equal(formatElapsed(182.8), '03:02');
  assert.equal(formatElapsed(0), '00:00');
  const atlas = HERO_ROSTER.map(h => portraitPosition(h.idx));
  assert.equal(new Set(atlas).size, 10);
  assert.equal(atlas[4], '100% 0%');
  assert.equal(atlas[9], '100% 100%');
});

test('the HUD uses the shared match clock for guests and the simulation clock for solo rounds', () => {
  const hud = new HudView(null);
  hud.elGoal = { textContent: '' };
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 0, team: 0 });
  hud.syncHUD(world, { multiplayerActive: true, matchTimeMs: 65750 });
  assert.match(hud.elGoal.textContent, /^01:05 · /);
  world.simTime = 9;
  hud.syncHUD(world, { multiplayerActive: true, matchTimeMs: 0 });
  assert.match(hud.elGoal.textContent, /^00:00 · /);
  hud.syncHUD(world);
  assert.match(hud.elGoal.textContent, /^00:09 · /);
});
