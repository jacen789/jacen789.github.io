import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER, SKILL_CONFIG } from '../js/core/constants.js';
import { SimulationWorld } from '../js/engine/world.js';
import { deployWave } from '../js/engine/minions.js';
import { damageMech } from '../js/engine/damage.js';
import { damageFieldTarget } from '../js/engine/neutrals.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { drainRate } from '../js/engine/lifesteal.js';

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' vs ' + expected);
}

function field(heroIdx, team = 0) {
  const w = new SimulationWorld();
  const me = w.startSolo({ heroIdx, team, rosterSeed: 991, aiEnabled: true });
  const sign = team ? -1 : 1;
  const angle = team ? Math.PI : 0;
  const foe = w.mechs.find(m => m.team !== team);
  Object.assign(me, { x: 1800, y: 1800, hp: 45, moveThrottle: 0, lastSpeed: 0, angle,
    targetAngle: angle, combatDelay: 2, spawnProtectTimer: 0, recoverCd: 15 });
  const location = { x: me.x + 126 * sign, y: me.y };
  Object.assign(foe, location, { kind: 'remote', spawnProtectTimer: 0, shieldTimer: 0 });
  deployWave(w);
  const soldier = w.minions.find(m => m.team !== team && !m.ranged);
  Object.assign(soldier, location, { cooldown: 1 });
  const camp = w.neutrals.find(c => c.kind === 'heluo');
  Object.assign(camp, location, { homeX: location.x, homeY: location.y });
  Object.assign(w, { mechs: [me], neutrals: [], minions: [], nextWave: Infinity, simTime: 45,
    obstacles: [], bushes: [], structures: [] });
  w._stepPendingSpawns = () => {};
  const plan = () => w.ai.decideForMech(w, me);
  const settle = () => {
    for (let i = 0; i < 38 && w.barrageArrows.length; i++) stepBarrageArrows(w, 1 / 60);
  };
  return { w, me, camp, soldier, foe, angle, plan, settle };
}

test('only three hunting basics drain, and all three use actual opposing health lost on either team', () => {
  assert.deepEqual(HERO_ROSTER.filter(h => h.attack.drain).map(h => h.name), ['蛊雕', '九尾狐', '驳']);
  for (const team of [0, 1]) for (const hero of [1, 7, 17]) {
    const { w, me, foe, angle, settle } = field(hero, team);
    w.mechs.push(foe);
    const before = foe.hp, rate = drainRate(w, me, foe);
    assert.ok(performBasicAttack(w, me, angle));
    settle();
    assert.ok(foe.hp < before);
    close(me.hp, 45 + (before - foe.hp) * rate);
    assert.equal(me.allyHealing || 0, 0);
    assert.equal(me.healingDone, Math.round(me.hp - 45));
    const current = me.hp;
    foe.shieldTimer = 2;
    const hit = damageMech(w, foe, 30, me.id, '', { dmgSource: 'basic' });
    assert.ok(hit.blocked);
    close(me.hp, current);
    foe.shieldTimer = 0;
    damageMech(w, foe, 10, me.id, '', { dmgSource: 'skill' });
    close(me.hp, current);
  }
});

test('water is sampled at impact, a dry bank wins and an expiring or foreign echo cannot stack', () => {
  for (const mode of ['wet', 'dry', 'pair', 'spent', 'foreign']) {
    const water = mode === 'wet' || mode === 'dry';
    const { w, me, soldier, angle, settle } = field(water ? 1 : 7);
    w.minions = [soldier];
    const before = soldier.hp;
    assert.ok(performBasicAttack(w, me, angle));
    close(me.hp, 45);
    const spot = { x: soldier.x, y: soldier.y + 30, radius: 70, life: 3, delay: 0 };
    if (water) {
      w.zones.push({ ...spot, kind: 'flood' });
      if (mode === 'dry') w.zones.push({ ...spot, kind: 'bank' });
    } else {
      const echo = { ...spot, team: me.team, owner: mode === 'foreign' ? 'other' : me.id,
        life: mode === 'spent' ? 0 : 2 };
      w.decoys.push(echo, { ...echo });
    }
    settle();
    assert.ok(soldier.hp < before);
    const favored = mode === 'wet' || mode === 'pair';
    close(me.hp, 45 + (before - soldier.hp) * (favored ? .4 : .2));
    const healing = w.popups.filter(p => p.channel === 'heal');
    assert.equal(healing.length, 1);
    assert.equal(healing[0].text.startsWith('吸血+'), favored);
  }
});

test('wild bites respect remaining HP, wound, full health, boss limits and a dead shooter', () => {
  const { w, me, camp, soldier, angle } = field(17);
  w.neutrals = [camp];
  assert.equal(drainRate(w, me, camp), .4);
  assert.equal(drainRate(w, me, { ...camp, isBoss: true }), .2);
  assert.equal(drainRate(w, me, soldier), .2);
  me.woundTimer = 1;
  const hp = camp.hp;
  assert.ok(performBasicAttack(w, me, angle));
  assert.ok(camp.hp < hp);
  close(me.hp, 45 + (hp - camp.hp) * .4 * SKILL_CONFIG.woundHealMult);
  me.woundTimer = 0;
  me.hp = me.maxHp - 1;
  const total = me.healingDone;
  damageFieldTarget(w, camp, 50, me.id, { dmgSource: 'basic' });
  close(me.hp, me.maxHp);
  assert.equal(me.healingDone, total + 1);
  soldier.hp = 5;
  me.hp = 50;
  const missing = me.maxHp - me.hp;
  damageFieldTarget(w, soldier, 40, me.id, { dmgSource: 'basic' });
  close(me.maxHp - me.hp, missing - 1);
  const shot = field(1);
  shot.w.minions = [shot.soldier];
  assert.ok(performBasicAttack(shot.w, shot.me, shot.angle));
  Object.assign(shot.me, { dead: true, hp: 0 });
  shot.settle();
  assert.ok(shot.soldier.hp < shot.soldier.maxHp);
  assert.equal(shot.me.hp, 0);
  assert.equal(shot.me.healingDone || 0, 0);
});

test('unseen contact restores actual HP without a heal caption or chime revealing the prey', () => {
  for (const kind of ['rival', 'soldier', 'camp']) {
    const { w, me, camp, soldier, foe } = field(kind === 'camp' ? 17 : 7);
    w.hasSight = () => false;
    w.mechs.push(foe);
    w.decoys.push({ x: foe.x, y: foe.y, life: 1, owner: me.id, team: me.team });
    const before = me.hp;
    if (kind === 'rival') damageMech(w, foe, 20, me.id, '', { dmgSource: 'basic' });
    else damageFieldTarget(w, kind === 'camp' ? camp : soldier, 20, me.id, { dmgSource: 'basic' });
    assert.ok(me.hp > before && me.healingDone > 0);
    assert.ok(!w.popups.some(p => p.channel === 'heal'), kind);
    assert.ok(!w.soundEvents.some(e => e.type === 'heal'), kind);
  }
});

test('a retreating pilot or bot can actually cancel a return with a safe swing, without spending a skill', () => {
  for (const team of [0, 1]) for (const hero of [1, 2, 7, 17]) {
    const { w, me, soldier, camp, plan } = field(hero, team);
    const wild = hero === 17;
    if (wild) {
      camp.atkCd = 1.1;
      w.neutrals = [camp];
    } else w.minions = [soldier];
    if (team) me.kind = 'bot';
    me.returningToSpring = true;
    me.hp = me.maxHp * .48 - 1;
    const p = plan();
    assert.equal(p.reason, wild ? '猎野回血' : '借兵回血');
    assert.ok(p.attack && !p.recall && !p.skill1 && !p.skill2 && !p.phase);
    for (let i = 0; i < 13 && me.returningToSpring; i++) w.advanceFrame(1 / 30);
    assert.ok(me.hp >= me.maxHp * .48 && !me.recallTimer && !me.returningToSpring, hero);
    assert.ok(me.healingDone > 0);
  }
});

test('an opening before retreat is useful, but once safe the bot prefers free regeneration', () => {
  const { w, me, soldier, plan } = field(1);
  w.minions = [soldier];
  me.hp = me.maxHp * .44;
  assert.equal(plan().reason, '借兵回血');
  assert.equal(me.returningToSpring, false);
  me.combatDelay = 0;
  assert.notEqual(plan().reason, '借兵回血');
});

test('a second bite can finish the opening, but there is no wait for a third or a weak last hit', () => {
  const { w, me, camp, plan } = field(17);
  w.neutrals = [camp];
  camp.atkCd = 1;
  assert.equal(plan().reason, '猎野回血');
  const beat = me.skin.attack.cd;
  me.attackCd = beat;
  assert.equal(plan().reason, '猎野回血');
  w.simTime += beat;
  assert.notEqual(plan().reason, '猎野回血');
  me.attackCd = 0;
  me.combatDelay = .4;
  camp.hp = 1;
  assert.notEqual(plan().reason, '猎野回血');
});

test('a short rest at a friendly gate can replace a recall without keeping a critical patient there', () => {
  for (const team of [0, 1]) {
    const { w, me, plan } = field(7, team);
    const gate = { x: me.x + 170, y: me.y, r: 35, attackRange: 340, kind: 'turret', team };
    w.structures = [gate];
    Object.assign(me, { hp: me.maxHp * .48 - 30, combatDelay: 1, returningToSpring: true });
    assert.equal(plan().reason, '就地调息');
    gate.destroyed = true;
    assert.ok(plan().recall);
    gate.destroyed = false;
    me.hp = 1;
    assert.ok(plan().recall);
  }
});

test('a field meal has a time limit and never breaks a channel, borrows hidden information or risks a pack', () => {
  for (const stop of ['time', 'cooldown', 'hidden', 'wall', 'enemy', 'gate', 'pack', 'guard', 'rest', 'channel', 'boss']) {
    const { w, me, camp, foe, plan } = field(17);
    camp.atkCd = 1;
    w.neutrals = [camp];
    if (stop === 'time') {
      assert.equal(plan().reason, '猎野回血');
      w.simTime += 1.5;
    }
    if (stop === 'cooldown') me.attackCd = .3;
    if (stop === 'hidden') w.hasSight = () => false;
    if (stop === 'wall') w.obstacles.push({ x: me.x + 60, y: me.y, r: 32 });
    if (stop === 'enemy') w.mechs.push(foe);
    if (stop === 'gate') w.structures.push({ x: me.x + 220, y: me.y, r: 40, team: 1, attackRange: 320, kind: 'turret' });
    if (stop === 'pack') w.neutrals.push({ ...camp, parentId: camp.id, id: 'pup' });
    if (stop === 'guard') camp.atkCd = 0;
    if (stop === 'rest') me.combatDelay = 0;
    if (stop === 'channel') me.recallTimer = 2;
    if (stop === 'boss') camp.isBoss = true;
    assert.notEqual(plan().reason, '猎野回血', stop);
  }
});
