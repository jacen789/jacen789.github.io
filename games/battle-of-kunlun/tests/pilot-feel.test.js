import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER } from '../js/core/constants.js';
import { assistPrompt, battleGoal } from '../js/core/battle-guide.js';
import { SimulationWorld } from '../js/engine/world.js';
import { damageMech } from '../js/engine/damage.js';
import { damageMinion } from '../js/engine/minions.js';
import { healMech } from '../js/engine/progression.js';
import { activeImpact, IMPACT } from '../js/core/pilot-impact.js';
import { encodeStateBin, decodeStateBin, validWorld } from '../js/net/codec.js';
import { encodeWorldSnapshot, GuestSyncState } from '../js/net/sync.js';
import { HudView } from '../js/ui/hud.js';

function open(w, me) {
  w.awaitingPilot = false;
  w.obstacles = [];
  Object.assign(me, { x: 1500, y: 2100, spawnProtectTimer: 0 });
  const foe = w.mechs.find(m => m.team !== me.team);
  Object.assign(foe, { x: me.x + 82, y: me.y, spawnProtectTimer: 0 });
  return foe;
}

function pad() {
  const active = new Set();
  const attributes = {};
  const classList = { toggle(k, on) { if (on) active.add(k); else active.delete(k); } };
  return {
    active, attributes, title: {}, pips: Array.from({ length: 4 }, () => ({ classList })),
    btn: { classList, setAttribute(k, v) { attributes[k] = v; } },
  };
}

test('the wave, a wounded pilot and the last push take priority over a distant gate, without changing routing', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx: 4, team });
    open(w, me);
    if (team) Object.assign(me, { x: 2100, y: 1500 });
    w.simTime = 15;
    const target = () => battleGoal(w.structures, me, w);
    const enemy = { team: 1 - team, lane: 'mid', alive: true, x: me.x + 115, y: me.y };
    w.minions = [enemy];
    assert.equal(target().label, '先清小兵');
    assert.equal(target().wait, true);
    assert.equal(battleGoal(w.structures, me).label, '攻破外门');
    w.hasSight = () => false;
    assert.equal(target().label, '攻破外门');
    w.hasSight = () => true;
    enemy.alive = false;
    assert.equal(target().label, '攻破外门');
    me.hp = 25;
    me.combatDelay = 2;
    assert.equal(target().label, '拉开回血');
    const gate = target().target;
    gate.lockedTargetId = me.id;
    assert.ok(target().alert);
    for (const s of w.structures) if (s.team !== team && s.kind === 'turret') s.destroyed = true;
    const tree = w.structures.find(s => s.team !== team && s.kind === 'base');
    tree.hp = tree.maxHp * .125;
    assert.equal(target().label, '斩断木禾');
    Object.assign(me, { x: tree.x, y: tree.y });
    assert.equal(target().label, '斩断木禾');
    w.simTime = 418;
    w.overdrivePhaseActive = true;
    tree.waveActive = true;
    assert.equal(target().label, '带兵强攻');
    tree.waveActive = false;
    assert.equal(target().label, '斩断木禾');
    tree.underAttackCd = 1;
    const home = w.structures.find(s => s.team === team && s.kind === 'base');
    home.underAttackCd = 2;
    assert.equal(target().label, '回防木禾');
    for (const s of w.structures) if (s.team === team && s.kind === 'turret') s.destroyed = true;
    assert.equal(target().label, '双方抢攻');
    assert.equal(target().alert, true);
    w.hasSight = () => false;
    assert.equal(target().label, '回防木禾');
    home.underAttackCd = 0;
    assert.equal(target().label, '斩断木禾');
  }
});

test('a visible pursuer outlasts the combat timer, but hidden and screened pursuers never change the instructions', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx: 4, team });
    const foe = open(w, me);
    if (team) Object.assign(me, { x: 2100, y: 1500 });
    Object.assign(foe, { heroIdx: 0, role: HERO_ROSTER[0].role, x: me.x + 400, y: me.y });
    w.mechs = [me, foe];
    w.simTime = 19;
    w.hasSight = () => true;
    me.hp = .4 * me.maxHp;
    me.combatDelay = 0;
    const target = () => battleGoal(w.structures, me, w);
    assert.equal(target().label, '先找掩护');
    assert.equal(target().wait, true);
    assert.equal(battleGoal(w.structures, me).label, '攻破外门');
    me.recallTimer = 2;
    assert.equal(target().label, '当心打断');
    assert.equal(assistPrompt(w, me, true), '');
    w.obstacles = [{ x: me.x + 200, y: me.y, r: 44 }];
    assert.equal(target().label, '站定回城');
    w.obstacles = [];
    w.hasSight = () => false;
    assert.equal(target().label, '站定回城');
    me.recallTimer = 0;
    assert.equal(target().label, '攻破外门');
    w.hasSight = () => true;
    w.isMechStealthedFrom = () => true;
    assert.equal(target().label, '攻破外门');
  }
});

test('every beast can bank its third strike into the three-second post-cast window. The strike spends both, even on a miss', () => {
  const hud = new HudView(null);
  const attack = hud.attackSlot = pad();
  hud.skillSlots = [];
  for (const h of HERO_ROSTER) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx: h.idx, team: 0 });
    open(w, me);
    w.mechs = [me];
    w.neutrals = []; w.minions = []; w.structures = [];
    me.attackCombo = 2;
    hud.syncSkillPads(w);
    assert.equal(attack.title.textContent, '第三击');
    assert.ok(w.requestSkill(me, 0, 0), h.name);
    hud.syncSkillPads(w);
    assert.equal(me.spellbladeTimer, 3);
    assert.equal(attack.title.textContent, '双强化', h.name);
    assert.ok(attack.active.has('combined'));
    assert.ok(w.triggerBasicAttack(me, 0));
    hud.syncSkillPads(w);
    assert.equal(me.spellbladeTimer, 0);
    assert.equal(me.attackCombo, 0);
    assert.ok(!attack.active.has('empowered'));
    assert.equal(activeImpact(w, me), 0, h.name);
    assert.ok(!w.soundEvents.some(e => e.type === 'impact'));
  }
});

test('one button keeps the opportunity and gives it back on aim, cooldown, peek and death', () => {
  const w = new SimulationWorld();
  const me = w.startSolo({ heroIdx: 4, team: 0 });
  const foe = open(w, me);
  w.zones.push({ x: foe.x, y: foe.y, kind: 'flood', team: 0, radius: 120, life: 3, delay: 0 });
  const hud = new HudView(null);
  const e = pad();
  hud.skillSlots = [{ ...e, slot: 1 }];
  hud.attackSlot = pad();
  me.spellbladeTimer = .12;
  hud.syncSkillPads(w);
  assert.equal(hud.attackSlot.title.textContent, '接普攻');
  assert.ok(e.active.has('sky-cue'));
  for (const condition of [{ aimingSkill: true }, { recallTimer: 1 }, { skillCooldowns: [0, .1, 0] }, { dead: true }]) {
    const backup = { aimingSkill: false, ...me };
    Object.assign(me, condition);
    hud.syncSkillPads(w);
    assert.ok(!e.active.has('sky-cue'));
    Object.assign(me, backup);
    hud.syncSkillPads(w);
    assert.ok(e.active.has('sky-cue'));
  }
  w._camPeek = { active: true };
  hud.syncSkillPads(w);
  assert.ok(!e.active.has('sky-cue'));
});

test('contact distinguishes real hits, blocks, hidden targets, last hits and effective help without scoring a whiff', () => {
  const w = new SimulationWorld();
  const me = w.startSolo({ heroIdx: 2, team: 0 });
  const foe = open(w, me);
  const strike = () => damageMech(w, foe, 17, me.id, '甲击', { dmgSource: 'basic' });
  foe.shieldTimer = 1;
  assert.ok(strike().blocked);
  assert.equal(activeImpact(w, me), 0);
  foe.shieldTimer = 0;
  w.hasSight = () => false;
  assert.ok(strike().dmg > 0);
  assert.equal(activeImpact(w, me), 0);
  assert.ok(!w.soundEvents.some(e => e.type === 'impact'));
  w.hasSight = () => true;
  strike();
  const code = activeImpact(w, me);
  assert.equal(code & 7, IMPACT.CUT);
  strike();
  assert.equal(activeImpact(w, me), code);
  w.simTime += .3;
  assert.equal(activeImpact(w, me), 0);
  const soldier = { kind: 'minion', x: foe.x, y: foe.y, hp: 20, team: 1, alive: true };
  w.minions = [soldier];
  damageMinion(w, soldier, 5, me.team, me);
  assert.equal(activeImpact(w, me) & 7, IMPACT.WAVE);
  damageMinion(w, soldier, 17, me.team, me);
  assert.equal(activeImpact(w, me) & 7, IMPACT.CLEAR);
  w.simTime += .3;
  const ally = w.mechs.find(m => m.team === me.team && m !== me);
  healMech(w, ally, 10, null, me);
  assert.equal(activeImpact(w, me), 0);
  ally.hp -= 18;
  healMech(w, ally, 10, null, me);
  assert.equal(activeImpact(w, me) & 7, IMPACT.AID);
});

test('only the receiving human gets their strike state. Slow, lean and repeated packets cannot replay a contact', () => {
  const w = new SimulationWorld(), guest = new SimulationWorld(), sync = new GuestSyncState();
  w.startMultiplayer({ players: [{ id: 0, color: 2, team: 0 }, { id: 1, color: 4, team: 1 }] });
  const me = w.getHumanMech(1);
  const foe = open(w, me);
  function send(includeSlow) {
    const raw = encodeWorldSnapshot(w, { includeSlow }, 1);
    assert.ok(!('beat' in raw.h) && raw.en.every(o => !('beat' in o)));
    const wire = encodeStateBin({ meta: { round: 1, tick: 99 }, world: raw }, { includeSlow });
    const packet = decodeStateBin(wire).world;
    assert.ok(validWorld(packet));
    sync.applyWorldToSimulation(guest, packet);
    return guest.getLocalMech();
  }
  send(true);
  me.attackCombo = 2;
  me.spellbladeTimer = 1.8;
  me.attackCd = .48;
  damageMech(w, foe, 31, me.id, '命中', { empowered: true });
  const copy = send(false);
  assert.equal(copy.attackCombo, 2);
  assert.ok(copy.spellbladeTimer > 0);
  assert.equal(copy.attackCd, .48);
  assert.equal(copy.impactCode & 7, IMPACT.HEAVY);
  send(true);
  assert.equal(guest.soundEvents.filter(e => e.type === 'impact').length, 1);
  me.spellbladeTimer = me.attackCd = me.attackCombo = 0;
  w.simTime += .5;
  const expired = send(false);
  assert.equal(expired.spellbladeTimer + expired.attackCd + expired.attackCombo + expired.impactCode, 0);
});

test('a visible follow-up beats a passive cue without moving the buttons', () => {
  const w = new SimulationWorld();
  const me = w.startSolo({ heroIdx: 4, team: 0 });
  const target = open(w, me);
  w.weather.rain = 1;
  w.zones.push({ x: target.x, y: target.y, kind: 'flood', team: 0, radius: 120, life: 3, delay: 0 });
  const hud = new HudView({});
  for (const ui of hud.skillSlots) Object.assign(ui, pad());
  const lit = () => {
    hud.syncSkillPads(w);
    return hud.skillSlots.filter(s => s.active.has('sky-cue')).map(s => [s.slot, s.attributes['aria-description']]);
  };
  assert.deepEqual(lit(), [[1, '推远']]);
  me.skillCooldowns[1] = .3;
  assert.deepEqual(lit(), [[0, '蓄水']]);
  me.aimingSkill = true;
  assert.deepEqual(lit(), []);
});
