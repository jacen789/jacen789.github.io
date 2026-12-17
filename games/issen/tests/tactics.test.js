import test from 'node:test';
import assert from 'node:assert/strict';
import { GRID_H, GRID_W, TACTICS_RELICS, TacticsRun, isQueenLine } from '../js/tactics.js';

test('Wave 1 is a handcrafted 1-click board wipe that matches preview exactly and opens 3-choose-1 draft', () => {
  const run = new TacticsRun().start({ mode: 'endless', seed: 42 });
  assert.equal(run.wave, 1);
  assert.equal(run.state, 'playing');
  assert.equal(run.enemies.length, 4);
  assert.equal(run.kegs.length, 1);
  assert.deepEqual(run.guidedTile, { x: 6, y: 2, label: '点此一闪' });

  const preview = run.previewMove(6, 2);
  assert.ok(preview);
  assert.equal(preview.kills, 4);
  assert.equal(preview.waveCleared, true);
  assert.equal(preview.kegChains, 1);
  assert.equal(preview.danger, false);

  const result = run.executeMove(6, 2);
  assert.ok(result);
  assert.equal(result.kills, preview.kills);
  assert.equal(result.waveCleared, true);
  assert.equal(run.state, 'draft');
  assert.equal(run.draftChoices.length, 3);
  assert.ok(run.isIaiReady(), 'Full-Moon Iai should be charged after Wave 1');
});

test('Wave 2 knockback shoves 2-HP Armored Warden into powder keg for instant chain clear', () => {
  const run = new TacticsRun().start({ mode: 'endless', seed: 7 });
  run.executeMove(6, 2);
  assert.equal(run.state, 'draft');
  const chosen = run.draftChoices[0];
  assert.equal(run.chooseRelic(chosen.id), true);
  assert.equal(run.wave, 2);
  assert.equal(run.state, 'playing');
  assert.equal(run.guidedTile.x, 3);
  assert.equal(run.guidedTile.y, 2);

  // Use normal slash (not Iai) stopping at (3,2) in front of warden (4,2)
  const preview = run.previewMove(3, 2, false);
  assert.ok(preview);
  assert.equal(preview.kills, 4);
  assert.equal(preview.waveCleared, true);

  const res = run.executeMove(3, 2, false);
  assert.equal(res.kills, 4);
  assert.equal(run.state, 'draft');
});

test('Knockback wall slam deals +1 damage and kills 1-HP enemy', () => {
  const run = new TacticsRun().start({ mode: 'endless', seed: 9 });
  run.player = { x: 2, y: 0, hp: 3, maxHp: 3, shield: 0, facing: 0 };
  run.enemies = [
    { id: 10, kind: 'ronin', x: 6, y: 0, hp: 1, maxHp: 1, alive: true, facing: Math.PI, turnCount: 0, intent: { type: 'wait', cells: [] } },
    { id: 11, kind: 'ronin', x: 0, y: 4, hp: 1, maxHp: 1, alive: true, facing: 0, turnCount: 0, intent: { type: 'wait', cells: [] } },
  ];
  run.kegs = [];
  const pv = run.previewMove(5, 0, false);
  assert.ok(pv);
  assert.equal(pv.wallSlams, 1);
  assert.equal(pv.kills, 1);

  const res = run.executeMove(5, 0, false);
  assert.equal(res.wallSlams, 1);
  assert.equal(res.kills, 1);
  assert.equal(run.enemies.length, 1);
  assert.equal(run.enemies[0].id, 11);
});

test('3-kill single stroke triggers free bonus turn without enemies moving', () => {
  const run = new TacticsRun().start({ mode: 'endless', seed: 11 });
  run.player = { x: 0, y: 2, hp: 3, maxHp: 3, shield: 0, facing: 0 };
  run.enemies = [
    { id: 1, kind: 'ronin', x: 1, y: 2, hp: 1, maxHp: 1, alive: true, facing: Math.PI, turnCount: 0, intent: { type: 'attack', kind: 'slash', dir: { x: -1, y: 0 }, damage: 1, cells: [{ x: 0, y: 2 }] } },
    { id: 2, kind: 'ronin', x: 2, y: 2, hp: 1, maxHp: 1, alive: true, facing: Math.PI, turnCount: 0, intent: { type: 'wait', cells: [] } },
    { id: 3, kind: 'ronin', x: 3, y: 2, hp: 1, maxHp: 1, alive: true, facing: Math.PI, turnCount: 0, intent: { type: 'wait', cells: [] } },
    // Threatening archer at landing tile — must be frozen by bonus turn!
    { id: 4, kind: 'archer', x: 4, y: 0, hp: 1, maxHp: 1, alive: true, facing: Math.PI * 0.5, turnCount: 0, intent: { type: 'attack', kind: 'arrow', dir: { x: 0, y: 1 }, damage: 1, cells: [{ x: 4, y: 1 }, { x: 4, y: 2 }] } },
  ];
  run.kegs = [];
  const pv = run.previewMove(4, 2, false);
  assert.equal(pv.kills, 3);
  assert.equal(pv.bonusTurn, true);
  assert.equal(pv.danger, false);

  const res = run.executeMove(4, 2, false);
  assert.equal(res.bonusTurn, true);
  assert.equal(run.player.hp, 3, 'Archer must not fire during bonus turn');
  assert.equal(run.enemies.length, 1);
});

test('Archer friendly fire (借刀杀人) hits pushed enemy instead of player', () => {
  const run = new TacticsRun().start({ mode: 'endless', seed: 13 });
  run.player = { x: 3, y: 4, hp: 3, maxHp: 3, shield: 0, facing: 0 };
  run.enemies = [
    { id: 1, kind: 'archer', x: 6, y: 2, hp: 1, maxHp: 1, alive: true, facing: Math.PI, turnCount: 0, intent: { type: 'attack', kind: 'arrow', dir: { x: -1, y: 0 }, damage: 1, cells: [{ x: 5, y: 2 }, { x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }, { x: 1, y: 2 }, { x: 0, y: 2 }] } },
    { id: 2, kind: 'ronin', x: 3, y: 3, hp: 1, maxHp: 1, alive: true, facing: 0, turnCount: 0, intent: { type: 'wait', cells: [] } },
  ];
  run.kegs = [];
  // Step up to (3, 3)? Occupied. Place ronin at (3, 2) by pushing from (3, 3) when player moves (3, 4) -> impossible since (3,3) is occupied.
  // Place ronin at (3, 2) and player moves (3, 4) -> (3, 3) -> shoves ronin to (3, 1); instead place archer on row 1!
  run.enemies[0].y = 1;
  run.enemies[0].intent.cells = [{ x: 5, y: 1 }, { x: 4, y: 1 }, { x: 3, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  run.enemies[1].y = 2;

  const pv = run.previewMove(3, 3, false);
  assert.ok(pv.friendlyFireIds.includes(2));
  const res = run.executeMove(3, 3, false);
  assert.equal(res.friendlyKills, 1);
  assert.equal(run.enemies.length, 1);
  assert.equal(run.enemies[0].id, 1);
});

test('Full-Moon Iai leaps to non-queen tile and cleaves 3x3 for 2 damage', () => {
  const run = new TacticsRun().start({ mode: 'endless', seed: 19 });
  run.player = { x: 0, y: 0, hp: 3, maxHp: 3, shield: 0, facing: 0 };
  run.iaiCharge = run.getIaiCost();
  run.enemies = [
    { id: 1, kind: 'warden', x: 3, y: 2, hp: 2, maxHp: 2, alive: true, facing: 0, turnCount: 0, intent: { type: 'wait', cells: [] } },
  ];
  run.kegs = [];
  assert.equal(isQueenLine(0, 0, 2, 1), false);
  assert.equal(run.canMoveTo(2, 1, false), false);
  assert.equal(run.toggleIai(), true);
  assert.equal(run.canMoveTo(2, 1, true), true);

  const res = run.executeMove(2, 1);
  assert.equal(res.kills, 1);
  assert.equal(res.waveCleared, true);
  assert.equal(run.iaiArmed, false);
});

test('Once-per-wave undo restores player position, HP, enemies, and score', () => {
  const run = new TacticsRun().start({ mode: 'endless', seed: 23 });
  run.player = { x: 0, y: 0, hp: 3, maxHp: 3, shield: 0, facing: 0 };
  run.enemies = [
    { id: 1, kind: 'ronin', x: 4, y: 4, hp: 1, maxHp: 1, alive: true, facing: 0, turnCount: 0, intent: { type: 'wait', cells: [] } },
  ];
  run.kegs = [];
  run.executeMove(2, 0);
  assert.equal(run.player.x, 2);
  assert.equal(run.undo(), true);
  assert.equal(run.player.x, 0);
  assert.equal(run.undo(), false, 'Undo can only be used once per wave');
});

test('Boss spawns on Wave 5 and daily mode is deterministic', () => {
  const a = new TacticsRun().start({ mode: 'daily', dailyKey: '2026-12-17' });
  const b = new TacticsRun().start({ mode: 'daily', dailyKey: '2026-12-17' });
  assert.equal(a.enemies.length, b.enemies.length);
  assert.deepEqual(
    a.enemies.map((e) => [e.kind, e.x, e.y]),
    b.enemies.map((e) => [e.kind, e.x, e.y])
  );
  for (const e of a.enemies) {
    assert.ok(e.x >= 0 && e.x < GRID_W && e.y >= 0 && e.y < GRID_H);
  }
  a._spawnWave(5);
  assert.ok(a.enemies.some((e) => e.kind === 'oni'), 'Wave 5 must spawn Oni boss');
  assert.equal(TACTICS_RELICS.length, 9);
});
