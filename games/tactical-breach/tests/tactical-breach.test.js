import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GRID_SIZE,
  STARTING_POWER_GRID,
  TOTAL_SECTORS,
  TURNS_PER_SECTOR,
  TERRAIN,
  MECH_SPECS,
  ENEMY_SPECS,
  SKILL_SPECS,
  UPGRADE_SPECS,
  TacticalBreachGame,
  getDailyKey,
  computeEnemyAttackPreview,
} from '../js/engine.js';
import { TacticalBreachRenderer } from '../js/render.js';
import { TacticalBreachAudio } from '../js/audio.js';
import {
  STORAGE_KEY,
  createDefaultCareer,
  loadCareer,
  saveCareer,
  recordRunResult,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

function makeSandboxGame(seed = 'sandbox') {
  const game = new TacticalBreachGame();
  game.start({ seed });
  // Clear board to flat deck for deterministic tactical scenario tests
  for (let r = 0; r < GRID_SIZE; r += 1) {
    for (let c = 0; c < GRID_SIZE; c += 1) {
      game.grid[r][c] = { r, c, terrain: TERRAIN.DECK, hp: 0, maxHp: 0, shielded: false };
    }
  }
  game.enemies = [];
  game.spawns = [];
  game.powerGrid = STARTING_POWER_GRID;
  game.maxPowerGrid = STARTING_POWER_GRID;
  game.mechs[0].r = 4; game.mechs[0].c = 1; game.mechs[0].turnStartPos = { r: 4, c: 1 };
  game.mechs[1].r = 6; game.mechs[1].c = 1; game.mechs[1].turnStartPos = { r: 6, c: 1 };
  game.mechs[2].r = 7; game.mechs[2].c = 1; game.mechs[2].turnStartPos = { r: 7, c: 1 };
  for (const m of game.mechs) {
    m.hp = m.maxHp;
    m.disabled = false;
    m.moved = false;
    m.acted = false;
    m.shielded = false;
    m.bonusDamage = 0;
  }
  game._captureTurnSnapshot();
  return game;
}

function addEnemy(game, { id, type = 'charger', r, c, hp = null, order = 1, intent = null }) {
  const spec = ENEMY_SPECS[type];
  const enemy = {
    id: id || `e_${order}`,
    type,
    name: spec.name,
    enName: spec.enName,
    r,
    c,
    hp: hp ?? spec.maxHp,
    maxHp: spec.maxHp,
    alive: true,
    order,
    intent: intent || { kind: spec.intentKind, dr: 0, dc: -1, damage: spec.damage },
  };
  game.enemies.push(enemy);
  return enemy;
}

test('mech movement, BFS bounds, and unlimited undoMove before attacking', () => {
  const game = makeSandboxGame('move-test');
  const vanguard = game.getMech('vanguard');
  assert.equal(vanguard.moveRange, 3);

  const reachable = game.getReachableTiles('vanguard');
  assert.ok(reachable.some((t) => t.r === 4 && t.c === 4), 'distance 3 should be reachable');
  assert.equal(reachable.some((t) => t.r === 4 && t.c === 5), false, 'distance 4 should be unreachable');

  const mv1 = game.moveMech('vanguard', 4, 3);
  assert.equal(mv1.ok, true);
  assert.equal(vanguard.r, 4);
  assert.equal(vanguard.c, 3);
  assert.equal(vanguard.moved, true);

  // Unlimited undo before attack
  const undo1 = game.undoMove('vanguard');
  assert.equal(undo1.ok, true);
  assert.equal(vanguard.r, 4);
  assert.equal(vanguard.c, 1);
  assert.equal(vanguard.moved, false);

  // Move again and fire -> undoMove must now be rejected
  assert.equal(game.moveMech('vanguard', 4, 2).ok, true);
  assert.equal(game.executeAttack('vanguard', 'titan_fist', 4, 3).ok, true);
  const undoAfterAct = game.undoMove('vanguard');
  assert.equal(undoAfterAct.ok, false);
  assert.equal(undoAfterAct.reason, 'already_acted');
});

test('Titan Fist melee damage (2) + mountain wall bump (+1) kills 3-HP Scarab and cracks wall; unit-to-unit bump damages BOTH', () => {
  const game = makeSandboxGame('titan-bump-test');
  // Vanguard at (4,1), Scarab (3 HP) at (4,2), Mountain (2 HP) at (4,3)
  game.grid[4][3] = { r: 4, c: 3, terrain: TERRAIN.MOUNTAIN, hp: 2, maxHp: 2, shielded: false };
  addEnemy(game, { id: 'scarab1', type: 'scarab', r: 4, c: 2, hp: 3, order: 1 });

  const preview = game.previewAttack('vanguard', 'titan_fist', 4, 2);
  assert.equal(preview.valid, true);
  assert.equal(preview.bumpCount, 1);
  assert.equal(preview.kills, 1);

  const res = game.executeAttack('vanguard', 'titan_fist', 4, 2);
  assert.equal(res.ok, true);
  assert.equal(game.enemies.length, 0, '2 direct + 1 wall bump = 3 kills Scarab');
  assert.equal(game.grid[4][3].hp, 1, 'Mountain should be cracked from 2 HP to 1 HP');

  // Test unit-into-unit bump collision: BOTH colliding units take +1 collision damage!
  const g2 = makeSandboxGame('unit-bump-test');
  addEnemy(g2, { id: 'front_boss', type: 'boss', r: 4, c: 2, hp: 5, order: 1 });
  addEnemy(g2, { id: 'back_charger', type: 'charger', r: 4, c: 3, hp: 2, order: 2 });

  const res2 = g2.executeAttack('vanguard', 'titan_fist', 4, 2);
  assert.equal(res2.ok, true);
  // Boss took 2 direct + 1 bump = 3 dmg -> 2 HP left; Back Charger took 1 bump -> 1 HP left
  assert.equal(g2.getEnemy('front_boss').hp, 2);
  assert.equal(g2.getEnemy('back_charger').hp, 1);
});

test('Molten Chasm instant kill works on shove (even 5-HP Boss) and Pulse Lancer Grapple pull across chasm', () => {
  // 1) Shove 5-HP Brood Boss into Chasm with Titan Fist
  const g1 = makeSandboxGame('chasm-shove-test');
  g1.grid[4][3] = { r: 4, c: 3, terrain: TERRAIN.CHASM, hp: 0, maxHp: 0, shielded: false };
  addEnemy(g1, { id: 'boss1', type: 'boss', r: 4, c: 2, hp: 5, order: 1 });

  const pv1 = g1.previewAttack('vanguard', 'titan_fist', 4, 2);
  assert.equal(pv1.valid, true);
  assert.equal(pv1.chasmKills, 1);
  assert.equal(pv1.kills, 1);

  const ex1 = g1.executeAttack('vanguard', 'titan_fist', 4, 2);
  assert.equal(ex1.ok, true);
  assert.equal(g1.enemies.length, 0, '5-HP Boss shoved into Chasm must die instantly');
  assert.equal(g1.chasmKills, 1);

  // 2) Pulse Lancer Grapple Beam pulls 5-HP Boss across Chasm at (7,3) -> instant kill!
  const g2 = makeSandboxGame('chasm-pull-test');
  // Lancer at (7,1), Chasm at (7,3), Boss at (7,4)
  g2.grid[7][3] = { r: 7, c: 3, terrain: TERRAIN.CHASM, hp: 0, maxHp: 0, shielded: false };
  addEnemy(g2, { id: 'boss2', type: 'boss', r: 7, c: 4, hp: 5, order: 1 });

  const pv2 = g2.previewAttack('lancer', 'pulse_pull', 7, 4);
  assert.equal(pv2.valid, true);
  assert.equal(pv2.chasmKills, 1);
  const ex2 = g2.executeAttack('lancer', 'pulse_pull', 7, 4);
  assert.equal(ex2.ok, true);
  assert.equal(g2.enemies.length, 0, 'Grapple pull into Chasm must instant-kill Boss');
});

test('Artillery Shock Mortar lobs over obstacles, damages center (1), and pushes all 4 orthogonally adjacent units outward', () => {
  const game = makeSandboxGame('mortar-4way-test');
  // Artillery at (6,1), Mountain obstructing (6,2) to prove over-obstacle lobbing, targeting (6,4)
  game.grid[6][2] = { r: 6, c: 2, terrain: TERRAIN.MOUNTAIN, hp: 2, maxHp: 2, shielded: false };
  // Put Chasm at (4,4) so North enemy at (5,4) gets pushed into Chasm!
  game.grid[4][4] = { r: 4, c: 4, terrain: TERRAIN.CHASM, hp: 0, maxHp: 0, shielded: false };
  // Put Mountain at (6,6) so East enemy at (6,5) gets bumped into Mountain for +1!
  game.grid[6][6] = { r: 6, c: 6, terrain: TERRAIN.MOUNTAIN, hp: 2, maxHp: 2, shielded: false };

  addEnemy(game, { id: 'center_bug', type: 'scarab', r: 6, c: 4, hp: 3, order: 1 });
  addEnemy(game, { id: 'north_bug', type: 'charger', r: 5, c: 4, hp: 2, order: 2 });
  addEnemy(game, { id: 'south_bug', type: 'charger', r: 7, c: 4, hp: 2, order: 3 });
  addEnemy(game, { id: 'west_bug', type: 'charger', r: 6, c: 3, hp: 2, order: 4 });
  addEnemy(game, { id: 'east_bug', type: 'charger', r: 6, c: 5, hp: 2, order: 5 });

  const pv = game.previewAttack('artillery', 'shock_mortar', 6, 4);
  assert.equal(pv.valid, true);
  assert.equal(pv.pushes.length, 4);
  assert.equal(pv.chasmKills, 1);
  assert.equal(pv.bumpCount, 2, 'Both east_bug into (6,6) mountain and west_bug into (6,2) mountain bump');

  const res = game.executeAttack('artillery', 'shock_mortar', 6, 4);
  assert.equal(res.ok, true);
  assert.equal(game.getEnemy('center_bug').hp, 2, 'Center enemy takes 1 mortar damage');
  assert.equal(game.getEnemy('north_bug'), null, 'North enemy shoved into chasm dies instantly');
  assert.equal(game.getEnemy('east_bug').hp, 1, 'East enemy bumped into mountain takes 1 bump damage');
  assert.equal(game.getEnemy('east_bug').c, 5, 'East enemy blocked by mountain stays at (6,5)');
  assert.equal(game.getEnemy('west_bug').hp, 1, 'West enemy bumped into (6,2) mountain takes 1 bump damage');
  assert.equal(game.getEnemy('west_bug').c, 3, 'West enemy blocked by (6,2) mountain stays at (6,3)');
});

test('Artillery Shock Mortar 4-way clear slide vs chasm + mountain bump exact coordinates', () => {
  const game = makeSandboxGame('mortar-clean-4way');
  // Artillery at (2,1), Mountain at (2,2), targeting (2,5)
  game.mechs[1].r = 2; game.mechs[1].c = 1; game.mechs[1].turnStartPos = { r: 2, c: 1 };
  game.grid[2][2] = { r: 2, c: 2, terrain: TERRAIN.MOUNTAIN, hp: 2, maxHp: 2, shielded: false };
  game.grid[0][5] = { r: 0, c: 5, terrain: TERRAIN.CHASM, hp: 0, maxHp: 0, shielded: false };
  game.grid[2][7] = { r: 2, c: 7, terrain: TERRAIN.MOUNTAIN, hp: 2, maxHp: 2, shielded: false };

  addEnemy(game, { id: 'north', type: 'charger', r: 1, c: 5, hp: 2, order: 1 });
  addEnemy(game, { id: 'south', type: 'charger', r: 3, c: 5, hp: 2, order: 2 });
  addEnemy(game, { id: 'west', type: 'charger', r: 2, c: 4, hp: 2, order: 3 });
  addEnemy(game, { id: 'east', type: 'charger', r: 2, c: 6, hp: 2, order: 4 });

  const res = game.executeAttack('artillery', 'shock_mortar', 2, 5);
  assert.equal(res.ok, true);
  assert.equal(game.getEnemy('north'), null, 'North shoved to (0,5) chasm -> insta-kill');
  assert.equal(game.getEnemy('south').r, 4, 'South shoved cleanly to (4,5)');
  assert.equal(game.getEnemy('west').c, 3, 'West shoved cleanly to (2,3)');
  assert.equal(game.getEnemy('east').c, 6, 'East blocked by (2,7) mountain stays at (2,6)');
  assert.equal(game.getEnemy('east').hp, 1, 'East took +1 collision damage from mountain');
});

test('Enemy friendly-fire resolution: shoving Enemy A into Spitter line of fire saves Power Grid building and kills Enemy A', () => {
  const game = makeSandboxGame('friendly-fire-test');
  // Building at (2,6)
  game.grid[2][6] = { r: 2, c: 6, terrain: TERRAIN.BUILDING, hp: 2, maxHp: 2, shielded: false };
  // Spitter (#1) at (2,1) aiming East (+0, +1) straight at Building (2,6) with damage 2
  addEnemy(game, {
    id: 'spitter1',
    type: 'spitter',
    r: 2,
    c: 1,
    hp: 2,
    order: 1,
    intent: { kind: 'projectile', dr: 0, dc: 1, damage: 2 },
  });
  // Enemy A (Charger #2, 2 HP) at (3,3) threatening nothing; Lancer at (5,3) shoves Charger North to (2,3) into Spitter beam!
  addEnemy(game, {
    id: 'victim_charger',
    type: 'charger',
    r: 3,
    c: 3,
    hp: 2,
    order: 2,
    intent: { kind: 'melee', dr: 0, dc: 1, damage: 1 },
  });

  // Pulse Lancer at (5,3) fires North (clear lane to (3,3)), dealing 1 dmg and shoving victim_charger to (2,3)
  game.mechs[2].r = 5; game.mechs[2].c = 3; game.mechs[2].turnStartPos = { r: 5, c: 3 };
  const pv = game.previewAttack('lancer', 'pulse_push', 3, 3);
  assert.equal(pv.valid, true);
  assert.equal(pv.gridSaved, 2, 'Blocking Spitter beam saves 2 Power Grid!');
  assert.equal(pv.savedBuildings.length, 1);
  assert.equal(pv.friendlyFireHits.length, 1);
  assert.equal(pv.friendlyFireKills, 1);

  assert.equal(game.executeAttack('lancer', 'pulse_push', 3, 3).ok, true);
  assert.equal(game.getEnemy('victim_charger').r, 2);
  assert.equal(game.getEnemy('victim_charger').c, 3);

  const endRes = game.endTurn();
  assert.equal(endRes.ok, true);
  assert.equal(endRes.phaseLog.gridDamage, 0, 'Building at (2,6) must take 0 damage!');
  assert.equal(endRes.phaseLog.friendlyFireHits.length, 1);
  assert.equal(endRes.phaseLog.friendlyFireHits[0].lethal, true);
  assert.equal(game.friendlyFireKills, 1);
  assert.equal(game.powerGrid, STARTING_POWER_GRID);
});

test('Emerging Vek spawn pad blocking deals 1 HP damage (or pops shield) and cancels emergence', () => {
  const game = makeSandboxGame('spawn-block-test');
  // Keep 1 dummy enemy alive so sector doesn't end on enemy clear
  addEnemy(game, {
    id: 'far_bug',
    type: 'charger',
    r: 0,
    c: 7,
    hp: 2,
    order: 1,
    intent: { kind: 'melee', dr: -1, dc: 0, damage: 1 },
  });
  // Spawn pad #1 at (4,1) occupied by Vanguard (no shield, 4 HP)
  // Spawn pad #2 at (6,1) occupied by Artillery (WITH shield, 3 HP)
  // Spawn pad #3 at (1,5) unoccupied -> MUST emerge!
  game.mechs[1].shielded = true;
  game.spawns = [
    { id: 'sp1', r: 4, c: 1, enemyType: 'charger' },
    { id: 'sp2', r: 6, c: 1, enemyType: 'spitter' },
    { id: 'sp3', r: 1, c: 5, enemyType: 'scarab' },
  ];

  const endRes = game.endTurn();
  assert.equal(endRes.ok, true);
  assert.equal(endRes.phaseLog.spawnsBlocked.length, 2);
  assert.equal(endRes.phaseLog.spawnsEmerged.length, 1);
  assert.equal(game.getMech('vanguard').hp, 3, 'Unshielded mech blocking spawn loses 1 HP');
  assert.equal(game.getMech('artillery').hp, 3, 'Shielded mech blocking spawn loses 0 HP');
  assert.equal(game.getMech('artillery').shielded, false, 'Shield is consumed by spawn block');
  assert.equal(game.enemies.length, 2, '1 existing + 1 emerged = 2 enemies');
});

test('resetTurn() restores exact turn-start state and enforces 1 charge per battle', () => {
  const game = new TacticalBreachGame();
  game.start({ seed: 'reset-turn-verify' });

  const initialSnap = JSON.stringify({
    score: game.score,
    powerGrid: game.powerGrid,
    mechs: game.mechs.map((m) => [m.id, m.r, m.c, m.hp, m.acted]),
    enemies: game.enemies.map((e) => [e.id, e.r, e.c, e.hp]),
  });

  // Execute a move + attack
  const hint = game.findBestTacticalAction();
  assert.equal(hint.found, true);
  game.moveMech(hint.mechId, hint.moveTo.r, hint.moveTo.c);
  if (hint.target) {
    game.executeAttack(hint.mechId, hint.skillId, hint.target.r, hint.target.c);
  }
  assert.equal(game.resetCharges, 1);

  const reset1 = game.resetTurn();
  assert.equal(reset1.ok, true);
  assert.equal(game.resetCharges, 0);

  const restoredSnap = JSON.stringify({
    score: game.score,
    powerGrid: game.powerGrid,
    mechs: game.mechs.map((m) => [m.id, m.r, m.c, m.hp, m.acted]),
    enemies: game.enemies.map((e) => [e.id, e.r, e.c, e.hp]),
  });
  assert.equal(restoredSnap, initialSnap, 'resetTurn() must restore exact board, mechs, enemies, score, and powerGrid');

  // Second reset in same battle must fail
  const reset2 = game.resetTurn();
  assert.equal(reset2.ok, false);
  assert.equal(reset2.reason, 'no_charges');
});

test('findBestTacticalAction() deterministically chooses chasm kill / building save over weak actions', () => {
  const game = makeSandboxGame('solver-test');
  // Building at (4,4) threatened by Charger at (4,3) aiming East!
  // Molten Chasm at (3,3) directly North of Charger!
  game.grid[4][4] = { r: 4, c: 4, terrain: TERRAIN.BUILDING, hp: 2, maxHp: 2, shielded: false };
  game.grid[3][3] = { r: 3, c: 3, terrain: TERRAIN.CHASM, hp: 0, maxHp: 0, shielded: false };
  addEnemy(game, {
    id: 'threat_bug',
    type: 'charger',
    r: 4,
    c: 3,
    hp: 2,
    order: 1,
    intent: { kind: 'melee', dr: 0, dc: 1, damage: 2 },
  });
  // Vanguard at (6,3) can move 1 tile North to (5,3) and Titan Fist (4,3) straight into (3,3) Chasm, saving Building (4,4)!
  game.mechs[0].r = 6; game.mechs[0].c = 3; game.mechs[0].turnStartPos = { r: 6, c: 3 };
  game.mechs[1].acted = true;
  game.mechs[2].acted = true;

  const best = game.findBestTacticalAction();
  assert.equal(best.found, true);
  assert.equal(best.mechId, 'vanguard');
  assert.deepEqual(best.moveTo, { r: 5, c: 3 });
  assert.deepEqual(best.target, { r: 4, c: 3 });
  assert.equal(best.preview.chasmKills, 1);
  assert.equal(best.preview.gridSaved, 2);
});

test('4-sector campaign win progression, +1 grid repair, upgrades, and powerGrid=0 defeat', () => {
  const game = new TacticalBreachGame();
  game.start({ seed: 'campaign-progress-test' });
  assert.equal(game.sector, 1);
  assert.equal(game.powerGrid, 6);

  // Damage grid by 2 to verify +1 sector repair
  game.powerGrid = 4;

  // Clear Sectors 1, 2, 3 -> Upgrade -> Sector 4 -> Victory
  const upgradesToTest = ['damage_up', 'move_up', 'grid_up'];
  for (let s = 1; s <= 3; s += 1) {
    assert.equal(game.sector, s);
    game.enemies = [];
    game.spawns = [];
    const res = game.endTurn();
    assert.equal(res.ok, true);
    assert.equal(game.phase, 'upgrade');
    assert.equal(game.upgradeChoices.length, 3);
    if (s === 1) assert.equal(game.powerGrid, 5, 'Clearing sector repairs +1 Power Grid');

    const upId = upgradesToTest[s - 1];
    const chosen = game.chooseUpgrade(upId);
    assert.equal(chosen.ok, true);
    assert.equal(game.sector, s + 1);
    assert.equal(game.phase, 'player');
    assert.equal(game.resetCharges, 1, 'Reset charge refreshes each new sector');
  }

  // Verify upgrades applied cleanly
  assert.equal(game.getMech('vanguard').bonusDamage, 1);
  assert.equal(game.getMech('vanguard').moveRange, MECH_SPECS.vanguard.moveRange + 1);
  assert.equal(game.maxPowerGrid, STARTING_POWER_GRID + 2);
  // Sector 4 must spawn the Brood Boss
  assert.ok(game.enemies.some((e) => e.type === 'boss'), 'Sector 4 must include Brood Boss');

  // Clear Sector 4 -> Campaign Victory!
  game.enemies = [];
  game.spawns = [];
  const winRes = game.endTurn();
  assert.equal(winRes.ok, true);
  assert.equal(game.phase, 'victory');

  // Also test team_shield upgrade & defeat when powerGrid hits 0
  const gLoss = makeSandboxGame('defeat-test');
  gLoss.powerGrid = 1;
  gLoss.grid[2][2] = { r: 2, c: 2, terrain: TERRAIN.BUILDING, hp: 2, maxHp: 2, shielded: false };
  addEnemy(gLoss, {
    id: 'killer',
    type: 'charger',
    r: 2,
    c: 1,
    hp: 2,
    order: 1,
    intent: { kind: 'melee', dr: 0, dc: 1, damage: 1 },
  });
  const lossRes = gLoss.endTurn();
  assert.equal(lossRes.ok, true);
  assert.equal(gLoss.powerGrid, 0);
  assert.equal(gLoss.phase, 'defeat');
});

test('deterministic daily seed produces identical 8x8 maps, enemies, telegraphs, and solver recommendations', () => {
  const date = new Date(2026, 11, 18); // 2026-12-18
  assert.equal(getDailyKey(date), 'tactical-breach-daily-2026-12-18');

  const g1 = new TacticalBreachGame();
  const g2 = new TacticalBreachGame();
  const s1 = g1.start({ mode: 'daily', date });
  const s2 = g2.start({ mode: 'daily', date });

  assert.deepEqual(s1.grid, s2.grid);
  assert.deepEqual(s1.mechs, s2.mechs);
  assert.deepEqual(s1.enemies, s2.enemies);
  assert.deepEqual(s1.spawns, s2.spawns);

  const a1 = g1.findBestTacticalAction();
  const a2 = g2.findBestTacticalAction();
  assert.equal(a1.found, true);
  assert.deepEqual(
    { mechId: a1.mechId, moveTo: a1.moveTo, skillId: a1.skillId, target: a1.target, score: a1.score },
    { mechId: a2.mechId, moveTo: a2.moveTo, skillId: a2.skillId, target: a2.target, score: a2.score }
  );
});

test('audio, renderer, and app modules are Node-safe and persist career under tactical_breach_v1', () => {
  assert.equal(STORAGE_KEY, 'tactical_breach_v1');

  const audio = new TacticalBreachAudio();
  assert.doesNotThrow(() => {
    audio.playSelect();
    audio.playStep();
    audio.playTitanSlam();
    audio.playMortarFire();
    audio.playPulseBeam(false);
    audio.playPulseBeam(true);
    audio.playBump();
    audio.playChasmKill();
    audio.playGridSaved();
    audio.playEnemyHit(true);
    audio.playSpawnBlock();
    audio.playUndo();
    audio.playResetTurn();
    audio.playHint();
    audio.playUpgrade();
    audio.playVictory();
    audio.playDefeat();
  });

  const renderer = new TacticalBreachRenderer(null);
  assert.doesNotThrow(() => {
    renderer.resize(640, 640, 2);
    renderer.step(0.016);
    renderer.render(null, {});
    const t = renderer.pixelToTile(320, 320);
    assert.ok(t && t.r >= 0 && t.r < GRID_SIZE && t.c >= 0 && t.c < GRID_SIZE);
  });

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };

  assert.deepEqual(loadCareer(mockStorage), createDefaultCareer());
  assert.deepEqual(createDefaultCareer(), {
    bestScore: 0,
    bestSector: 0,
    wins: 0,
    totalKills: 0,
    gamesPlayed: 0,
  });

  const r1 = recordRunResult(loadCareer(mockStorage), {
    score: 2450,
    sector: 4,
    victory: true,
    kills: 19,
  });
  assert.equal(r1.isNewBest, true);
  assert.equal(saveCareer(r1.career, mockStorage), true);
  assert.deepEqual(loadCareer(mockStorage), {
    bestScore: 2450,
    bestSector: 4,
    wins: 1,
    totalKills: 19,
    gamesPlayed: 1,
  });
});

test('static hygiene: render.js decoupling, innerHTML, SW precache, relative paths, dialog fallback', () => {
  const filesToScan = [
    'index.html',
    'css/tactical-breach.css',
    'js/engine.js',
    'js/render.js',
    'js/audio.js',
    'js/app.js',
    'icons/icon.svg',
    'manifest.webmanifest',
    'sw.js',
  ];

  for (const rel of filesToScan) {
    const abs = path.join(GAME_ROOT, rel);
    assert.ok(fs.existsSync(abs), `${rel} must exist`);
    const content = fs.readFileSync(abs, 'utf8');
    if (rel.startsWith('js/')) {
      assert.equal(content.includes('.innerHTML'), false, `${rel} must never use .innerHTML`);
    }
  }

  // render.js MUST NOT import or reference engine.js
  const renderSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/render.js'), 'utf8');
  assert.equal(renderSrc.includes('engine.js'), false, 'render.js MUST NOT import engine.js');

  // Service Worker strict checks
  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_PREFIX = 'tactical-breach-';"));
  assert.equal(sw.includes('caches.match('), false, 'sw.js must not use unscoped caches.match(...)');
  for (const entry of [
    './',
    './index.html',
    './cover.webp',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/tactical-breach.css',
    './js/engine.js',
    './js/render.js',
    './js/audio.js',
    './js/app.js',
  ]) {
    assert.ok(sw.includes(`'${entry}'`), `sw.js must precache ${entry}`);
  }

  // index.html & CSS checks
  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'));
  assert.ok(html.includes('closedby="any"'));
  assert.ok(html.includes('<script type="module" src="./js/app.js?v=1">'));
  assert.equal(html.includes('user-scalable=no'), false);
  assert.equal(html.includes('maximum-scale'), false);
  assert.equal(/(?:src|href)=["']\/(?!\/)/.test(html), false, 'index.html must use strictly relative paths');

  assert.ok(html.includes('../../shared/fx.css'));
  const css = fs.readFileSync(path.join(GAME_ROOT, '../../shared/fx.css'), 'utf8') + '\n' + fs.readFileSync(path.join(GAME_ROOT, 'css/tactical-breach.css'), 'utf8');
  assert.ok(css.includes('color-scheme: dark;'));
  assert.ok(css.includes('overscroll-behavior: contain;'));

  const appSrc = fs.readFileSync(path.join(GAME_ROOT, 'js/app.js'), 'utf8');
  assert.ok(appSrc.includes('bindDialogFallback('));
  const dialogSrc = fs.readFileSync(path.join(GAME_ROOT, '../../shared/dialog.js'), 'utf8');
  assert.ok(dialogSrc.includes("if (!('closedBy' in HTMLDialogElement.prototype))"));
  assert.ok(appSrc.includes("typeof window !== 'undefined' && typeof document !== 'undefined'"));

  const manifest = JSON.parse(fs.readFileSync(path.join(GAME_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');

  // cover.webp preserved intact
  assert.ok(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')));
});

test('getRenderState() exposes valid YYYY-MM-DD dailyKey in daily mode and null in standard mode', () => {
  const dailyGame = new TacticalBreachGame();
  const dailyState = dailyGame.start({ mode: 'daily', date: new Date(2026, 11, 18) });
  assert.equal(dailyState.dailyKey, '2026-12-18');
  assert.equal(dailyGame.getRenderState().dailyKey, '2026-12-18');

  const stdGame = new TacticalBreachGame();
  const stdState = stdGame.start({ mode: 'standard', seed: 'std-1' });
  assert.equal(stdState.dailyKey, null);
});

test('pulse_pull enforces rangeMin: 2 and rejects distance-1 targets', () => {
  assert.equal(SKILL_SPECS.pulse_pull.rangeMin, 2);

  const game = makeSandboxGame('pulse-pull-range-test');
  // Lancer at (7,1): adjacent enemy West at (7,0) (dist 1) and unobstructed enemy East at (7,3) (dist 2)
  addEnemy(game, { id: 'adj_bug', type: 'charger', r: 7, c: 0, hp: 2, order: 1 });
  addEnemy(game, { id: 'far_bug', type: 'charger', r: 7, c: 3, hp: 2, order: 2 });

  const targets = game.getValidAttackTargets('lancer', 'pulse_pull');
  assert.equal(targets.some((t) => t.dist < 2), false, 'pulse_pull must not offer distance-1 tiles');
  assert.equal(targets.some((t) => t.r === 7 && t.c === 3), true, 'distance-2 tile must be valid');

  const pvClose = game.previewAttack('lancer', 'pulse_pull', 7, 0);
  assert.equal(pvClose.valid, false);
  assert.equal(pvClose.reason, 'out_of_range');

  const exClose = game.executeAttack('lancer', 'pulse_pull', 7, 0);
  assert.equal(exClose.ok, false);
  assert.equal(exClose.reason, 'out_of_range');

  const exFar = game.executeAttack('lancer', 'pulse_pull', 7, 3);
  assert.equal(exFar.ok, true);
  assert.equal(game.getEnemy('far_bug').c, 2, 'dist-2 enemy is pulled 1 tile toward Lancer');
});

test('spawn-block kill awards ENEMY_SPECS[e.type].scoreValue in addition to spawn-block bonus', () => {
  const game = makeSandboxGame('spawn-block-kill-score');
  // Keep 1 healthy enemy alive so sector does not clear on turn end
  addEnemy(game, {
    id: 'survivor',
    type: 'charger',
    r: 0,
    c: 7,
    hp: 2,
    order: 1,
    intent: { kind: 'melee', dr: -1, dc: 0, damage: 1 },
  });
  // Place a 1-HP Scarab (scoreValue 90) directly on a pending spawn pad
  addEnemy(game, {
    id: 'doomed_scarab',
    type: 'scarab',
    r: 3,
    c: 4,
    hp: 1,
    order: 2,
    intent: { kind: 'artillery', dr: 0, dc: 1, offR: 0, offC: 2, damage: 2 },
  });
  game.spawns = [{ id: 'sp1', r: 3, c: 4, enemyType: 'charger' }];

  const scoreBefore = game.score;
  const endRes = game.endTurn();
  assert.equal(endRes.ok, true);
  assert.equal(game.getEnemy('doomed_scarab'), null, '1-HP enemy blocking spawn must die from 1 block damage');
  assert.equal(game.totalKills, 1);
  assert.equal(game.spawnsBlockedCount, 1);
  assert.equal(
    game.score - scoreBefore,
    25 + ENEMY_SPECS.scarab.scoreValue,
    'must award both 25 spawn-block bonus and ENEMY_SPECS.scarab.scoreValue'
  );
});

test('executeAttack() immediately triggers all_mechs_disabled defeat when last mech goes down', () => {
  const game = makeSandboxGame('all-mechs-disabled-attack');
  // Artillery (1 HP, last active mech) fires Shock Mortar at (6,3), pushing (6,2) enemy West into Artillery for +1 bump
  game.mechs[0].disabled = true;
  game.mechs[0].hp = 0;
  game.mechs[2].disabled = true;
  game.mechs[2].hp = 0;
  game.mechs[1].r = 6;
  game.mechs[1].c = 1;
  game.mechs[1].hp = 1;
  game.mechs[1].disabled = false;
  addEnemy(game, { id: 'bumper', type: 'charger', r: 6, c: 2, hp: 2, order: 1 });

  const res = game.executeAttack('artillery', 'shock_mortar', 6, 3);
  assert.equal(res.ok, true);
  assert.equal(game.getMech('artillery').disabled, true, 'bump collision must disable 1-HP Artillery');
  assert.equal(game.phase, 'defeat', 'executeAttack must immediately transition to defeat when all mechs are disabled');
  assert.equal(res.phase, 'defeat');
  const events = game.consumeEvents();
  assert.ok(
    events.some((ev) => ev.type === 'defeat' && ev.reason === 'all_mechs_disabled'),
    'must emit all_mechs_disabled defeat event immediately'
  );
});
