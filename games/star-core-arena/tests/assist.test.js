import test from 'node:test';
import assert from 'node:assert/strict';
import { assistPrompt, pilotSummary, pilotTimeScale, STAR_HITS } from '../js/core/battle-guide.js';
import { SimulationWorld } from '../js/engine/world.js';
import { assistPilot } from '../js/engine/solo-assist.js';
import { damageMech, healMech } from '../js/engine/combat.js';
import { getRespawnDelay, markMechDeadForRespawn, respawnHumanMech } from '../js/engine/death-respawn.js';
import { damageStructure, getTeamBase, getTeamTurret, stepStructuresAndNeutrals } from '../js/engine/objectives.js';
import { executeTacticalSkill } from '../js/engine/skill-executors.js';
import { InputController } from '../js/ui/input.js';
import { HudView } from '../js/ui/hud.js';

function solo(options = {}) {
  const w = new SimulationWorld();
  const p = w.startSolo({ team: 0, heroIdx: 1, assist: true, ...options });
  const enemy = w.mechs.find(s => s.team !== p.team);
  return { w, p, enemy };
}

test('after a pause only a living assisted pilot waits for the next input', () => {
  const { w, p } = solo();
  w.simulate(.05);
  w.state = 'paused';
  const before = w.simTime;
  assert.ok(w.resumeFromPause());
  for (let i = 0; i < 120; i++) w.simulate(.05);
  assert.equal(w.simTime, before);
  assert.match(assistPrompt(w, p, false), /移动继续/);
  assert.ok(w.requestRecover(p));
  w.simulate(.05);
  assert.ok(w.simTime > before);
  markMechDeadForRespawn(w, p);
  w.state = 'paused';
  w.resumeFromPause();
  const time = p.respawnTimer;
  w.simulate(.05);
  assert.ok(p.respawnTimer < time);
  for (const options of [{ assist: false }, { aiEnabled: true }]) {
    const { w: other } = solo(options);
    other.state = 'paused';
    other.resumeFromPause();
    assert.equal(other.awaitingPilot, false);
  }
});

test('the follow control hides on defeat and returns on the first frame after respawn', () => {
  const { w, p } = solo();
  const hud = new HudView(null);
  hud.elAssistHint = { hidden: true, setAttribute() {} };
  hud.elAssistAction = {};
  hud.elAssistDetail = {};
  hud.syncHUD(w);
  assert.equal(hud.elAssistHint.hidden, false);
  markMechDeadForRespawn(w, p);
  hud.syncHUD(w);
  assert.equal(hud.elAssistHint.hidden, true);
  respawnHumanMech(w, p);
  hud.syncHUD(w);
  assert.equal(hud.elAssistHint.hidden, false);
  assert.match(hud.elAssistAction.textContent, /跟队/);
});

test('assisted pilots begin near their own tower on either team and wait for a gesture', () => {
  for (const team of [0, 1]) {
    const { w, p } = solo({ team });
    const tower = getTeamTurret(w, team);
    assert.ok(Math.abs(Math.hypot(tower.x - p.x, tower.y - p.y) - 110) < .01);
    assert.equal(assistPilot(w, p, .5), null);
    assert.equal(p.attackCd, 0);
    assert.match(assistPrompt(w, p, false), /按住 J/);
    assert.match(assistPrompt(w, p, true), /长按普攻/);
    w.setBasicAttackHold(true, p);
    assert.equal(assistPilot(w, p, .15), null);
    assert.equal(assistPilot(w, p, .2).throttle, 1);
    assert.ok(p.following);
    p.moveThrottle = 1;
    p.targetAngle = 1.4;
    assert.equal(assistPilot(w, p, .1), null);
    assert.equal(p.targetAngle, 1.4);
    p.moveThrottle = 0;
    p.aimingSkill = true;
    assert.equal(assistPilot(w, p, .1), null);
    assert.equal(p.following, false);
    p.aimingSkill = false;
    w.setBasicAttackHold(true, p, .7);
    assert.equal(assistPilot(w, p, .4), null);
    assert.equal(p.input.attackAimAngle, .7);
    w.setBasicAttackHold(true, p, null);
    assert.equal(assistPilot(w, p, .4).throttle, 1);
    w.setBasicAttackHold(false, p);
    assert.equal(p.following, false);
    assert.equal(assistPilot(w, p, 1), null);
  }
});

test('a press fires one shot, with no second shot left in the queue on release', () => {
  const { w, p } = solo();
  w.setBasicAttackHold(true, p);
  assert.equal(w.triggerBasicAttack(p), true);
  w.setBasicAttackHold(false, p);
  assert.equal(p.input.attackQueued, false);
  assert.ok(p.attackCd > 0);
  assert.equal(p.input.attackHeld, false);
});

test('walking only attacks visible opponents, leaving neutral camps alone', () => {
  const { w, p, enemy } = solo();
  p.moveThrottle = 1;
  w.neutrals = [{ x: p.x - 42, y: p.y, alive: true, r: 25 }];
  assert.equal(assistPilot(w, p, .1), null);
  assert.equal(p.attackCd, 0);
  Object.assign(enemy, { x: p.x + 240, y: p.y, lastSpeed: 0, spawnProtectTimer: 0 });
  w.isMechStealthedFrom = () => true;
  assistPilot(w, p, .1);
  assert.equal(p.attackCd, 0);
  w.isMechStealthedFrom = () => false;
  assistPilot(w, p, .1);
  assert.ok(p.attackCd > 0);
  assert.ok(Math.abs(p.attackAimAngle) < .001);
});

test('four separate hits earn one burst, and its damage cannot charge itself', () => {
  const { w, p } = solo();
  const s = getTeamTurret(w, 1);
  for (let i = 0; i < STAR_HITS; i++) {
    w.simTime += .4;
    damageStructure(w, s, 1, p.id);
    damageStructure(w, s, 1, p.id);
    if (i < STAR_HITS - 1) assert.equal(p.starCharge, i + 1);
  }
  const before = s.hp;
  assert.deepEqual(p.burstPoint, { x: s.x, y: s.y });
  w.simTime += .6;
  assistPilot(w, p, .1);
  assert.ok(p.shieldTimer > 0);
  assert.equal(p.burstPoint, null);
  assert.equal(p.starCharge, 0);
  assert.equal(p.bursts, 1);
  assert.ok(s.hp < before);
  assert.equal(p.siegeDamage, s.maxHp - s.hp);
  damageStructure(w, s, 9999, p.id);
  assert.equal(p.siegeDamage, s.maxHp);
});

test('low health gives one protected retreat per life, interrupted by manual movement', () => {
  const { w, p, enemy } = solo();
  p.spawnProtectTimer = 0;
  p.hp = Math.floor(p.maxHp * .36);
  damageMech(w, p, 18, enemy.id);
  assert.ok(p.coverUsed);
  assert.equal(p.shieldCharges, 2);
  assert.ok(pilotTimeScale(w) < 1);
  assert.match(assistPrompt(w, p, true), /撤回/);
  w.setBasicAttackHold(true, p);
  const plan = assistPilot(w, p, .4);
  assert.ok(plan.throttle > 0 && p.recoverCd > 0);
  assert.ok(Math.cos(plan.angle) < 0 && Math.sin(plan.angle) > 0);
  assert.match(assistPrompt(w, p, false), /正在撤回/);
  p.moveThrottle = 1;
  assert.equal(assistPilot(w, p, .1), null);
  w.simTime += 5;
  assert.equal(pilotTimeScale(w), 1);
  p.shieldTimer = 0;
  p.hp = Math.floor(p.maxHp * .3);
  damageMech(w, p, 6, enemy.id);
  assert.equal(p.shieldTimer, 0);
  p.burstPoint = { x: 10, y: 5 };
  markMechDeadForRespawn(w, p);
  assert.equal(p.burstPoint, null);
  assert.equal(p.following, false);
  assert.ok(p.respawnTimer < getRespawnDelay(w.simTime));
  respawnHumanMech(w, p);
  assert.equal(p.coverUsed, false);
  assert.ok(p.hasteTimer > 0);
});

test('only an active local pilot benefits, never opponents, full AI, unaided pilots or online players', () => {
  for (const mode of ['opponent', 'auto', 'off', 'duel']) {
    const { w, p, enemy } = solo({ assist: mode !== 'off', aiEnabled: mode === 'auto' });
    if (mode === 'duel') w.startMultiplayer({ players: [{ id: 0, team: 0, heroIdx: 1 }, { id: 1, team: 1, heroIdx: 0 }] });
    const s = mode === 'opponent' ? enemy : mode === 'duel' ? w.getLocalMech() : p;
    assert.equal(assistPrompt(w, s, false), '');
    s.spawnProtectTimer = 0;
    s.hp = s.maxHp * .25;
    damageMech(w, s, 1);
    assert.ok(!s.coverUsed);
    assert.equal(pilotTimeScale(w), 1);
    w.recordPilotHit(s, getTeamTurret(w, 1 - s.team));
    assert.ok(!s.starCharge);
    markMechDeadForRespawn(w, s);
    assert.equal(s.respawnTimer, getRespawnDelay(w.simTime));
  }
});

test('the physical attack button survives respawn and is released by a pause', () => {
  const { w, p } = solo();
  const input = new InputController({
    getState: () => w.state,
    getLocalMech: () => p,
    onAttackHold: (held, aim) => w.setBasicAttackHold(held, p, aim),
  });
  input._attackSources.pad = true;
  input.applyHeldKeys();
  assert.ok(p.input.attackHeld);
  markMechDeadForRespawn(w, p);
  input.applyHeldKeys();
  assert.equal(p.input.attackHeld, false);
  respawnHumanMech(w, p);
  input.applyHeldKeys();
  assert.ok(p.input.attackHeld);
  input.resetInputs();
  assert.equal(p.input.attackHeld, false);
});

test('the closing phase accelerates solo sieges but not multiplayer', () => {
  const { w, p } = solo();
  const home = getTeamBase(w, 0), other = getTeamTurret(w, 1);
  w.simTime = 120;
  home.hp -= 100;
  const before = home.hp;
  stepStructuresAndNeutrals(w, .05);
  assert.ok(w.overdrivePhaseActive);
  assert.equal(home.hp, before);
  assert.equal(damageStructure(w, other, 100).dmg, 160);
  w.duelMode = true;
  stepStructuresAndNeutrals(w, .05);
  assert.ok(home.hp > before);
  assert.equal(damageStructure(w, other, 100).dmg, 100);
  assert.equal(p.siegeDamage || 0, 0);
});

test('the result counts effective ally healing and non-kill contributions', () => {
  const { w, p } = solo();
  const ally = w.mechs.find(s => s !== p && s.team === p.team);
  ally.hp -= 18;
  p.hp -= 40;
  healMech(w, p, 40, undefined, p);
  healMech(w, ally, 120, undefined, p);
  assert.equal(p.allyHealing, 18);
  assert.match(pilotSummary(p, true), /队友恢复 18/);
  assert.match(pilotSummary(p, false, true), /按住普攻/);
});

test('shield retaliation may remove more than one decoy during a single blast', () => {
  const { w, p, enemy } = solo({ assist: false });
  Object.assign(p, { powerLen: 200, shieldTimer: 2, spawnProtectTimer: 0 });
  w.decoys = [20, 35, 62].map(dx => ({
    x: p.x + dx, y: p.y, body: [], team: enemy.team, owner: enemy.id,
  }));
  executeTacticalSkill(w, p, { kind: 'emp_screen', radius: 220, clearHazards: true });
  assert.equal(w.decoys.length, 0);
  assert.equal(p.shieldTimer, 0);
});
test('an assisted start freezes both teams, attacks and objectives until a real first move', () => {
  for (const action of ['walk', 'tap', 'hold', 'cast', 'follow', 'ai', 'disable']) {
    const { w, p } = solo({ waitForInput: true });
    const before = w.mechs.map(s => [s.x, s.y, s.hp]);
    for (let i = 0; i < 600; i++) w.simulate(1 / 30);
    assert.deepEqual(w.mechs.map(s => [s.x, s.y, s.hp]), before);
    assert.equal(w.simTime, 0);
    assert.equal(w.elapsed, 0);
    assert.match(assistPrompt(w, p, true), /点此跟队/);
    if (action === 'walk') p.moveThrottle = .5;
    if (action === 'tap') w.triggerBasicAttack(p);
    if (action === 'hold') w.setBasicAttackHold(true, p);
    if (action === 'cast') w.requestSkill(p, 0, .8);
    if (action === 'follow') w.toggleFollow();
    if (action === 'ai') w.aiEnabled = true;
    if (action === 'disable') w.soloAssist = false;
    w.simulate(1 / 30);
    assert.equal(w.awaitingPilot, false, action);
    assert.equal(w.simTime, 1 / 30);
  }
  for (const options of [{ assist: false }, { aiEnabled: true }]) {
    const { w } = solo({ ...options, waitForInput: true });
    assert.equal(w.toggleFollow(), false);
    w.simulate(1 / 30);
    assert.ok(w.simTime > 0);
  }
});

test('tap to follow needs no held key, respects steering and yields to an aimed attack or reset', () => {
  const { w, p } = solo({ waitForInput: true });
  assert.ok(w.toggleFollow());
  assert.equal(p.input.attackHeld, false);
  assert.equal(assistPilot(w, p, .1).throttle, 1);
  assert.match(assistPrompt(w, p, true), /停止跟队/);
  p.moveThrottle = 1;
  assert.equal(assistPilot(w, p, .1), null);
  assert.equal(p.autoFollow, true);
  p.moveThrottle = 0;
  assert.ok(w.toggleFollow());
  assert.equal(assistPilot(w, p, .1), null);
  assert.ok(w.toggleFollow());
  w.setBasicAttackHold(true, p, 1.25);
  assert.equal(p.autoFollow, false);
  assert.equal(w.toggleFollow(), false);
  w.setBasicAttackHold(false, p);
  assert.ok(w.toggleFollow());
  w.state = 'paused';
  w.setBasicAttackHold(false, p);
  assert.equal(p.autoFollow, false);
  assert.equal(w.toggleFollow(), false);
  w.state = 'playing';
  w.duelMode = true;
  assert.equal(w.toggleFollow(), false);
});

test('following Lushu can heal an ally outside combat without taking over manual control', () => {
  const { w, p } = solo({ heroIdx: 9 });
  const ally = w.mechs.find(m => m.team === p.team && m !== p);
  Object.assign(ally, { x: p.x + 90, y: p.y - 30, hp: 40 });
  assert.equal(assistPilot(w, p, .1), null);
  assert.equal(ally.hp, 40);
  w.toggleFollow();
  assistPilot(w, p, .08);
  assert.ok(ally.hp > 40);
  assert.ok(p.allyHealing > 0);
  assert.equal(p.attackCd, 0);
  p.aimingSkill = true;
  assert.equal(assistPilot(w, p, .1), null);
});

test('the pilot leaves a quiet base even while the alarm is rate limited and returns for a fresh hit', () => {
  const { w, p } = solo({ heroIdx: 2 });
  const home = getTeamBase(w, p.team);
  w.mechs = [p];
  w.nextWave = Infinity;
  w.toggleFollow();
  p.x = home.x + 97;
  p.y = home.y - 97;
  p.moveThrottle = 0;
  damageStructure(w, home, 20);
  assert.equal(assistPilot(w, p, .05).throttle, 0);
  w.banner = null;
  for (let i = 0; i < 40; i++) {
    w.simTime += .05;
    stepStructuresAndNeutrals(w, .05);
  }
  assert.equal(assistPilot(w, p, .05).throttle, 1);
  damageStructure(w, home, 20);
  assert.equal(assistPilot(w, p, .05).throttle, 0);
  assert.equal(w.banner, null);
});

test('followers intercept visible archers shooting the crystal but leave hidden units and manual input alone', () => {
  const { w, p, enemy } = solo({ heroIdx: 2 });
  w.mechs = [p, enemy];
  w.toggleFollow();
  const base = getTeamBase(w, p.team);
  p.x = base.x + 115;
  p.y = base.y;
  p.moveThrottle = 0;
  enemy.x = base.x + 420;
  enemy.y = base.y;
  enemy.spawnProtectTimer = 0;
  damageStructure(w, base, 20);
  w.isMechStealthedFrom = () => true;
  assert.equal(assistPilot(w, p, .05).throttle, 0);
  w.isMechStealthedFrom = () => false;
  const plan = assistPilot(w, p, .05);
  assert.equal(plan.throttle, 1);
  assert.ok(Math.cos(plan.angle) > 0);
  p.moveThrottle = 1;
  assert.equal(assistPilot(w, p, .05), null);
});

test('ranged follow routes around a ridge even inside attack range and stops on a clear shot', () => {
  for (const [heroIdx, x, y] of [[8, 1832, 711], [0, 2197, 870]]) {
    const { w, p } = solo({ heroIdx });
    w.mechs = [p];
    getTeamTurret(w, 1).destroyed = true;
    w.toggleFollow();
    Object.assign(p, { x, y });
    assert.equal(assistPilot(w, p, .05).throttle, 1);
    Object.assign(p, { x: 2090, y: 730 });
    assert.equal(assistPilot(w, p, .05).throttle, 0);
    assert.ok(p.attackCd > 0);
  }
});
