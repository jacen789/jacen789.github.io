import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_FOUNTAINS, MATCH_DAY_SECONDS } from '../js/core/constants.js';
import { assistPrompt, pilotSummary, pilotTimeScale, STAR_HITS } from '../js/core/battle-guide.js';
import { SimulationWorld } from '../js/engine/world.js';
import { assistPilot } from '../js/engine/solo-assist.js';
import { damageMech, healMech } from '../js/engine/combat.js';
import { getRespawnDelay, markMechDeadForRespawn, respawnHumanMech } from '../js/engine/death-respawn.js';
import { damageNeutral, damageStructure, getTeamBase, getTeamTurret, stepStructuresAndNeutrals } from '../js/engine/objectives.js';
import { deployWave } from '../js/engine/minions.js';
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

test('assisted pilots begin inside their own fountain on either team and wait for a gesture', () => {
  for (const team of [0, 1]) {
    const { w, p } = solo({ team });
    const spring = ARENA_FOUNTAINS[team];
    assert.ok(Math.hypot(spring.x - p.x, spring.y - p.y) < spring.r);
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
  const { w, p } = solo({ blessing: true });
  const s = getTeamTurret(w, 1);
  Object.assign(p, { x: s.x - 132, y: s.y + 132, attackCd: 2 });
  w.minions.push({ alive: true, x: s.x - 100, y: s.y + 100, team: p.team });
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
  const { w, p, enemy } = solo({ blessing: true });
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
  // The safe path home may skirt a side tower. It must make
  // progress towards our jade whichever lane this hero starts on.
  const home = getTeamBase(w, p.team);
  const gap = () => Math.hypot(home.x - p.x, home.y - p.y);
  const before = gap();
  for (let i = 0; i < 24; i++) w.simulate(1 / 30);
  assert.ok(gap() + 65 < before);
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
    const { w, p, enemy } = solo({ assist: mode !== 'off', blessing: mode !== 'off', aiEnabled: mode === 'auto' });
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

test('solos with assistance keep the same jade regeneration and siege pace as rooms', () => {
  const { w, p } = solo();
  const home = getTeamBase(w, 0), other = getTeamTurret(w, 1);
  w.simTime = 120;
  home.hp -= 100;
  const before = home.hp;
  stepStructuresAndNeutrals(w, .05);
  assert.ok(!w.overdrivePhaseActive);
  assert.ok(home.hp > before);
  // Keep armour open in both measurements to isolate overdrive.
  Object.assign(w.minions.find(m => m.team === p.team), { x: other.x - 80, y: other.y });
  assert.equal(damageStructure(w, other, 100).dmg, 100);
  const restored = home.hp;
  w.simTime = MATCH_DAY_SECONDS * 2;
  stepStructuresAndNeutrals(w, .05);
  assert.ok(w.overdrivePhaseActive);
  assert.equal(home.hp, restored);
  assert.equal(damageStructure(w, other, 100).dmg, 100);
  assert.equal(p.siegeDamage || 0, 0);
});

test('both jades stop healing at second sunrise online and the escorted wave hits harder later', () => {
  const w = new SimulationWorld();
  w.startMultiplayer({ players: [{ id: 0, team: 0, heroIdx: 13 }, { id: 1, team: 1, heroIdx: 15 }] });
  deployWave(w);
  const bases = [getTeamBase(w, 0), getTeamBase(w, 1)];
  const other = getTeamTurret(w, 1);
  Object.assign(w.minions.find(m => m.team === 0), { x: other.x - 80, y: other.y });
  for (const base of bases) base.hp -= 100;
  w.simTime = 120;
  stepStructuresAndNeutrals(w, .05);
  assert.ok(bases.every(b => b.hp > b.maxHp - 100));
  const before = bases.map(b => b.hp);
  w.simTime = MATCH_DAY_SECONDS * 2 - .1;
  stepStructuresAndNeutrals(w, .05);
  assert.ok(bases.every((b, i) => b.hp > before[i]));
  assert.equal(w.overdrivePhaseActive, false);
  assert.equal(damageStructure(w, other, 100).dmg, 100);
  const closed = bases.map(b => b.hp);
  w.simTime = MATCH_DAY_SECONDS * 2;
  stepStructuresAndNeutrals(w, .05);
  assert.ok(w.overdrivePhaseActive);
  assert.match(w.banner.text, /木禾不再回血/);
  w.simTime = 705;
  stepStructuresAndNeutrals(w, .05);
  assert.deepEqual(bases.map(b => b.hp), closed);
  assert.equal(damageStructure(w, other, 100).dmg, 300);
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
  const { w, p, enemy } = solo({ assist: false, heroIdx: 2 });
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

test('all four supports can keep a fighting teammate within reach while the player decides when to cast', () => {
  for (const heroIdx of [0, 9, 18, 19]) {
    const { w, p } = solo({ heroIdx });
    const ally = w.mechs.find(m => m.team === p.team && m !== p);
    w.mechs = [p, ally];
    w.structures = w.structures.filter(s => s.kind === 'base');
    w.obstacles = [];
    Object.assign(p, { x: 1400, y: 1400 });
    Object.assign(ally, { x: 1000, y: 1400, combatDelay: 1 });
    const towardAlly = () => {
      const plan = assistPilot(w, p, .05);
      return Boolean(plan?.throttle && Math.cos(plan.angle) < -.95);
    };
    assert.ok(!towardAlly());
    w.toggleFollow();
    assert.ok(towardAlly(), p.ownSkill);
    ally.x = 1180;
    assert.equal(towardAlly(), p.ownSkill === 'dance');
    ally.x = 1000;
    ally.combatDelay = 0;
    assert.ok(!towardAlly(), 'do not follow a healthy ally on a quiet detour');
    ally.hp -= ally.maxHp * .25;
    assert.ok(towardAlly());
    p.moveThrottle = .7;
    assert.equal(assistPilot(w, p, .05), null);
    p.moveThrottle = 0;
    getTeamBase(w, p.team).underAttackCd = 1;
    assert.ok(!towardAlly(), 'prioritise the home alarm');
    assert.deepEqual(p.skillCooldowns, [0, 0, 0]);
  }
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
  for (const [heroIdx, x, y] of [[8, 2780, 440], [0, 3223, 788]]) {
    const { w, p } = solo({ heroIdx });
    w.mechs = [p];
    for (const tower of w.structures) {
      if (tower.team === 1 && tower.kind === 'turret') tower.destroyed = true;
    }
    w.toggleFollow();
    Object.assign(p, { x, y });
    assert.equal(assistPilot(w, p, .05).throttle, 1);
    Object.assign(p, { x: 3001, y: 599 });
    assert.equal(assistPilot(w, p, .05).throttle, 0);
    assert.ok(p.attackCd > 0);
  }
});

test('[slow] an undirected attack held on a neutral hunts it without marching away, including a long ranged windup', () => {
  for (const heroIdx of [1, 6, 9]) {
    const { w, p } = solo({ heroIdx });
    const camp = w.neutrals.find(n => n.name === '灌灌');
    // Keep the lane live but leave this one camp uncontested.
    for (const bot of w.mechs) if (bot !== p) Object.assign(bot, { dead: true, respawnTimer: 30 });
    const x = camp.x - 100, y = camp.y + 85;
    Object.assign(p, { x, y, angle: -.75, targetAngle: -.75, spawnProtectTimer: 0, attackCd: .42 });
    w.setBasicAttackHold(true, p);
    w.triggerBasicAttack(p);
    for (let i = 0; i < 450 && camp.alive; i++) w.simulate(1 / 30);
    assert.ok(!camp.alive && !camp.dropTime);
    const young = w.neutrals.filter(n => n.parentId === camp.id && n.alive);
    // The thunder sweep also catches the two young. A directed single
    // attack leaves them available to hunt on the next press.
    assert.equal(young.length, heroIdx === 6 ? 0 : 2);
    assert.equal(p.powerLen, young.length ? 9 : 10);
    assert.equal(p.huntTarget, camp);
    assert.ok(!p.following);
    assert.ok(p.blueBuffTimer > 24);
    assert.deepEqual([p.x, p.y], [x, y]);
    w.setBasicAttackHold(false, p);
    assert.equal(p.huntTarget, null);
    if (young.length) {
      w.setBasicAttackHold(true, p);
      assistPilot(w, p, .4);
      assert.equal(p.huntTarget?.parentId, camp.id);
      assert.equal(p.following, false);
      w.setBasicAttackHold(false, p);
      for (const child of young) damageNeutral(w, child, 999, p.id);
    }
    assert.equal(p.powerLen, 10);
    w.setBasicAttackHold(true, p);
    assistPilot(w, p, .4);
    assert.equal(p.following, true);
  }
});

test('finishing a camp on the press does not turn the same hold into a march', () => {
  const { w, p } = solo({ heroIdx: 6 });
  const camp = w.neutrals.find(n => n.kind === 'red_buff');
  camp.hp = 1;
  Object.assign(p, { x: camp.x - 95, y: camp.y, spawnProtectTimer: 0 });
  w.setBasicAttackHold(true, p);
  assert.ok(w.triggerBasicAttack(p));
  assert.ok(!camp.alive && p.redBuffTimer > 0 && !camp.dropTime);
  assert.equal(assistPilot(w, p, .45), null);
  assert.ok(!p.following);
  w.setBasicAttackHold(false, p);
  assert.ok(w.toggleFollow() && p.following);
});

test('holding a ranged attack never retreats out of a contested ring, but manual movement can concede it', () => {
  for (const heroIdx of [1, 4, 9]) {
    const { w, p, enemy } = solo({ heroIdx });
    const camp = w.neutrals.find(n => n.kind === 'overlord');
    for (const bot of w.mechs) {
      if (bot !== p && bot !== enemy) Object.assign(bot, { dead: true, respawnTimer: 50 });
    }
    Object.assign(camp, { alive: true, hp: 1, respawnTimer: 0 });
    Object.assign(p, { x: camp.x - 56, y: camp.y, spawnProtectTimer: 0, moveThrottle: 0 });
    Object.assign(enemy, { kind: 'remote', x: camp.x + 51, y: camp.y, spawnProtectTimer: 0 });
    enemy.input.moveThrottle = 0;
    damageNeutral(w, camp, 1, p.id);
    const start = enemy.hp;
    w.setBasicAttackHold(true, p);
    w.triggerBasicAttack(p);
    for (let i = 0; i < 90; i++) w.simulate(1 / 60);
    assert.ok(enemy.hp < start && camp.dropTime > 0 && !p.following && !enemy.overlordBuffTimer);
    assert.equal(p.x, camp.x - 56);
    assert.match(assistPrompt(w, p, true), /守圈/);
    p.targetAngle = Math.PI;
    p.moveThrottle = 1;
    for (let i = 0; i < 24; i++) w.simulate(1 / 60);
    assert.ok(enemy.overlordBuffTimer > 44 && !camp.dropTime);
    w.setBasicAttackHold(false, p);
    assert.equal(p.huntTarget, null);
  }
});

test('each lineup matches the opposing roles on the same roads, including a human in any seat', () => {
  for (let heroIdx = 0; heroIdx < 20; heroIdx++) for (const team of [0, 1]) {
    const { w, p } = solo({ heroIdx, team, waitForInput: true });
    assert.equal(p.heroIdx, heroIdx);
    for (const side of [0, 1]) {
      const lineup = w.mechs.filter(m => m.team === side);
      assert.equal(lineup.length, 5);
      for (const m of lineup) {
        const expected = { warrior: 'top', mage: 'mid', assassin: 'mid', marksman: 'bottom', support: 'bottom' };
        assert.equal(m.lane, expected[m.role]);
        assert.equal(m.openingCamp, m.role === 'assassin' ? 'red_buff' : null);
        const spring = ARENA_FOUNTAINS[side];
        const gap = other => Math.hypot(m.x - other.x, m.y - other.y);
        assert.ok(gap(spring) < spring.r);
        assert.ok(!w.minions.some(u => gap(u) < u.r + 22));
        assert.ok(!w.mechs.some(u => u !== m && gap(u) < 46));
      }
    }
  }
});

test('automation and optional protection are independent, including charge, rescue and respawn', () => {
  for (const assist of [false, true]) for (const blessing of [false, true]) {
    const { w, p, enemy } = solo({ assist, blessing });
    assert.equal(w.soloAssist, assist);
    assert.equal(w.soloBlessing, blessing);
    for (let i = 0; i < STAR_HITS; i++) {
      w.simTime += .5;
      w.recordPilotHit(p, getTeamTurret(w, 1));
    }
    assert.equal(Boolean(p.burstPoint), blessing);
    assert.equal(Boolean(p.starCharge), false);
    p.spawnProtectTimer = 0;
    p.hp = p.maxHp * .25;
    damageMech(w, p, 1, enemy.id);
    assert.equal(Boolean(p.coverUsed), blessing);
    assert.equal(pilotTimeScale(w), blessing ? .55 : 1);
    markMechDeadForRespawn(w, p);
    assert.equal(p.respawnTimer === getRespawnDelay(w.simTime), !blessing);
    respawnHumanMech(w, p);
    assert.equal(p.hasteTimer > 0, blessing);
  }
});

test('opponent difficulty changes thinking time and targeting, never health or friendly stats', () => {
  const result = {};
  for (const difficulty of ['casual', 'standard', 'expert']) {
    const { w, p } = solo({ rosterSeed: 12, difficulty });
    const bot = w.mechs.find(m => m.team === 1 && m.role === 'marksman');
    const low = w.mechs.find(m => m.team === 0 && m !== p);
    const stats = w.mechs.map(m => [m.role, m.maxHp, m.speed, m.attackCd]);
    w.mechs = [bot, p, low];
    w.obstacles = [];
    w.structures = [];
    w.neutrals = [];
    Object.assign(low, { x: 1510, y: 1680, hp: low.maxHp * .41, spawnProtectTimer: 0 });
    Object.assign(bot, { x: 1510, y: 1510, angle: 0, spawnProtectTimer: 0 });
    Object.assign(p, { x: 1550, y: 1510, hp: p.maxHp * .11, shieldTimer: 3, shieldCharges: 2, spawnProtectTimer: 0 });
    w.simTime = 125;
    const plan = w.ai.decideForMech(w, bot);
    result[difficulty] = { stats, plan };
    if (difficulty === 'casual') {
      assert.ok(!plan.attack && !plan.skill1 && !plan.skill2 && !plan.phase);
      w.simTime += .42;
      assert.ok(w.ai.decideForMech(w, bot).attack);
      assert.equal(w.ai.decideForMech(w, low).spaced, false);
    }
  }
  assert.deepEqual(result.expert.stats, result.standard.stats);
  assert.deepEqual(result.casual.stats, result.standard.stats);
  assert.equal(result.standard.plan.attack, true);
  assert.ok(Math.abs(result.standard.plan.attackAim) < .1);
  assert.ok(result.expert.plan.attackAim > 1);
  assert.equal(solo({ difficulty: '__proto__' }).w.difficulty, 'standard');
  assert.equal(solo({ aiEnabled: true, difficulty: 'casual', blessing: true }).w.soloBlessing, false);
});

test('the time spent on impact is independent of frame rate, with no stretch for guests or reduced motion', () => {
  const { w } = solo();
  const advance = (dt, n) => {
    w.triggerHitStop(.024);
    let total = 0;
    for (let i = 0; i < n; i++) {
      total += dt * pilotTimeScale(w, dt);
      w.stepVFX(dt);
    }
    return total;
  };
  for (const frames of [1, 2, 3, 6]) {
    assert.ok(Math.abs(advance(.05 / frames, frames) - .032) < 1e-8);
  }
  w.triggerHitStop(.036);
  assert.equal(pilotTimeScale(w, .05, true), 1);
  w.duelMode = true;
  assert.equal(pilotTimeScale(w, .05), 1);
});

test('a recent hit buys a manual retreat cue just before recovery without moving, healing or reading an enemy cast', () => {
  const { w, p } = solo();
  w.simTime = 14;
  Object.assign(p, { x: 1800, y: 1800, hp: .52 * p.maxHp, combatDelay: 2, recoverCd: 0 });
  const recent = { amount: .1 * p.maxHp, at: 13 };
  p.dmgRec = { hits: [recent, { amount: 1, at: 13.9 }] };
  assert.ok(w.toggleFollow());
  assert.match(assistPrompt(w, p, true), /摇杆后撤/);
  assistPilot(w, p, .05);
  assert.ok(p.autoFollow);
  assert.equal(p.recoverCd, 0);
  assert.equal(p.hp, p.maxHp * .52);
  recent.at = 12;
  assert.doesNotMatch(assistPrompt(w, p, true), /摇杆后撤/);
  recent.at = 13;
  p.hp = .7 * p.maxHp;
  assert.doesNotMatch(assistPrompt(w, p, true), /摇杆后撤/);
  p.hp = .52 * p.maxHp;
  p.moveThrottle = 1;
  p.targetAngle = Math.atan2(ARENA_FOUNTAINS[p.team].y - p.y, ARENA_FOUNTAINS[p.team].x - p.x);
  assistPilot(w, p, .05);
  assert.equal(p.autoFollow, false);
  assert.equal(p.recoverCd, 0);
});

test('a wounded pilot pulling towards home releases follow on either side. A dodge or a low health bar alone does not', () => {
  for (const team of [0, 1]) {
    const { w, p } = solo({ team });
    const home = ARENA_FOUNTAINS[team];
    const retreat = Math.atan2(home.y - 1800, home.x - 1800);
    Object.assign(p, { x: 1800, y: 1800, moveThrottle: 1, targetAngle: retreat, combatDelay: 2, recoverCd: 1 });
    assert.ok(w.toggleFollow());
    assistPilot(w, p, .05);
    assert.ok(p.autoFollow);
    p.hp = p.maxHp * .4;
    p.targetAngle = retreat + Math.PI / 2;
    assistPilot(w, p, .05);
    assert.ok(p.autoFollow);
    p.targetAngle = retreat;
    p.moveThrottle = 0;
    assert.match(assistPrompt(w, p, true), /摇杆后撤/);
    assert.ok(assistPilot(w, p, .05));
    assert.ok(p.autoFollow);
    p.moveThrottle = 1;
    assert.equal(assistPilot(w, p, .05), null);
    assert.ok(!p.autoFollow && !p.following);
    p.moveThrottle = 0;
    assert.equal(assistPilot(w, p, .05), null);
    assert.ok(w.toggleFollow());
    assert.ok(p.autoFollow);
  }
});
