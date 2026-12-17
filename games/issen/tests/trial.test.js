import test from 'node:test';
import assert from 'node:assert/strict';
import { IssenWorld } from '../js/engine.js';
import { captureTrial, restoreTrial, validTrial } from '../js/trial.js';
import { BLESSINGS, MAX_FOCUS_SEC } from '../js/constants.js';

function trial() {
  const w = new IssenWorld();
  w.startRun({ trialSeed: 41027, relaxed: true });
  assert.equal(w.trial, null);
  w.score = 4200;
  w.kills = 24;
  w.parries = 3;
  w.maxCombo = 14;
  w.combo = 4;
  w.comboTimer = 1.28;
  w.blessings = { twin_step: 2, deep_focus: 1, renewal: 1 };
  w.player.hp = 2;
  w.player.x = 272;
  w.player.y = -104;
  w.enemies = [];
  w.spawnWave(9);
  return w;
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

test('an endless trial restarts its saved wave exactly, with no hazards or elapsed thinking time', () => {
  const w = trial();
  const lineup = world => world.enemies.map(e => [e.kind, e.x, e.y, e.stateTimer]);
  const expected = lineup(w);
  const snapshot = clone(w.trial);
  assert.ok(validTrial(snapshot));
  w.enemies[0].x = 1;
  w.projectiles.push({ x: w.player.x, y: w.player.y });
  w.player.hp--;
  w.score += 80;
  assert.deepEqual(w.trial, snapshot);
  assert.ok(restoreTrial(w, snapshot));
  assert.equal(w.state, 'playing');
  assert.equal(w.wave, 9);
  assert.deepEqual(lineup(w), expected);
  assert.equal(w.projectiles.length, 0);
  assert.ok(w.awaitingInput);
  w.step(.05);
  assert.equal(w.simTime, 0);
  assert.equal(w.player.hp, 2);
  assert.equal(w.player.maxHp, 4);
  assert.equal(w.player.maxCharges, 5);
  assert.equal(w.player.maxFocus, 1.45 * MAX_FOCUS_SEC);
  assert.equal(w.score, 4200);
  assert.equal(w.comboTimer, 1.28);
  assert.ok(w.usedRelaxed);
});

test('a draft survives reload and rotation, cannot be rerolled and waits for the next strike', () => {
  const w = trial();
  w.enemies.length = 0;
  w._offerBlessings();
  const offer = w.blessingChoices;
  const resumed = new IssenWorld();
  resumed.setArenaSize(240, 440);
  assert.ok(restoreTrial(resumed, clone(w.trial)));
  assert.equal(resumed.state, 'blessing');
  assert.ok(resumed.player.x < 240);
  assert.deepEqual(resumed.blessingChoices, offer);
  assert.equal(resumed.chooseBlessing('twin_step'), false);
  assert.ok(resumed.chooseBlessing(offer[0].id));
  assert.equal(resumed.state, 'playing');
  assert.equal(resumed.wave, 10);
  assert.ok(resumed.awaitingInput);
  assert.deepEqual(resumed.trial.choices, []);
  assert.equal(resumed.enemies[0].kind, 'oni');
});

test('a checkpoint cannot grant another revival or turn a relaxed run into a standard record', () => {
  const w = trial();
  w.player.maxHp = 4;
  w.state = 'gameover';
  w.setRelaxed(false);
  assert.ok(w.resumeRun());
  const fresh = new IssenWorld();
  assert.ok(restoreTrial(fresh, clone(w.trial)));
  assert.equal(fresh.canResumeRun, false);
  assert.equal(fresh.player.hp, 4);
  assert.equal(fresh.relaxed, false);
  assert.equal(fresh.usedRelaxed, true);
  fresh.state = 'gameover';
  assert.equal(fresh.resumeRun(), false);
  fresh.startRun({ mode: 'daily' });
  fresh.spawnWave(5);
  assert.equal(captureTrial(fresh), null);
  assert.equal(fresh.trial, null);
});

test('broken local saves are rejected before touching the world', () => {
  const w = trial();
  const saved = w.trial;
  const invalid = [
    { x: NaN }, { hp: 6 }, { combo: 22 }, { score: -7 }, { choices: ['arc', 'arc'] },
    { blessings: { unlisted: 1 } }, { blessings: { renewal: 3 } }, { choices: ['toString'] },
    { choices: ['twin_step'] }, { relaxed: true, usedRelaxed: false }, { seed: -1 }, { wave: 2.5 },
    { chainBurstCounter: 3 }, { cleared: true },
  ];
  for (const patch of invalid) {
    assert.equal(restoreTrial(w, { ...saved, ...patch }), false);
    assert.equal(w.trial, saved);
  }
});
test('a boss victory is a bankable short run, distinct from defeat and from a daily challenge', () => {
  const w = trial();
  assert.equal(w.bankTrial(), false);
  w.enemies = [];
  w.wave = 5;
  assert.ok(w._offerBlessings());
  const saved = clone(w.trial);
  assert.ok(saved.cleared);
  assert.equal(w.continueTrial(), false);
  const reloaded = new IssenWorld();
  assert.ok(restoreTrial(reloaded, saved));
  assert.ok(reloaded.atMilestone);
  assert.ok(reloaded.bankTrial());
  assert.equal(reloaded.canResumeRun, false);
  assert.equal(reloaded.banked, true);
  assert.equal(reloaded.state, 'gameover');
  assert.equal(reloaded.score, w.score);
  assert.equal(reloaded.player.hp, w.player.hp);
  assert.equal(reloaded.trial, null);
  assert.equal(reloaded.resumeRun(), false);
  reloaded.startRun({ mode: 'daily' });
  reloaded.wave = 5;
  reloaded._offerBlessings();
  assert.equal(reloaded.banked, false);
  assert.equal(reloaded.bankTrial(), false);
});

test('a completed boss wave stays completed after all upgrades are exhausted and the page is reloaded', () => {
  const w = trial();
  for (const b of BLESSINGS) w.blessings[b.id] = b.maxStacks;
  w.enemies = [];
  w.wave = 49;
  assert.equal(w._offerBlessings(), false);
  w.wave = 50;
  assert.ok(w._offerBlessings());
  assert.deepEqual(w.blessingChoices, []);
  const saved = clone(w.trial);
  const resumed = new IssenWorld();
  assert.ok(restoreTrial(resumed, saved));
  assert.ok(resumed.atMilestone);
  assert.ok(resumed.continueTrial());
  assert.equal(resumed.wave, 51);
  assert.equal(resumed.awaitingInput, true);
  assert.equal(resumed.atMilestone, false);
});
