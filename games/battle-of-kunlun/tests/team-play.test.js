import test from 'node:test';
import assert from 'node:assert/strict';
import { battleGoal, openingHunt } from '../js/core/battle-guide.js';
import { laneLength, lanePoint, laneWaypoint } from '../js/core/lanes.js';
import { canTradeOutside } from '../js/core/siege.js';
import { SimulationWorld } from '../js/engine/world.js';
import { getTeamTurret } from '../js/engine/objectives.js';
import { scoutLairs } from '../js/engine/farming.js';
import { ARENA_NEUTRAL_CAMPS, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { assistPilot } from '../js/engine/solo-assist.js';
import { contestLane, leaveLastHit } from '../js/engine/team-play.js';

test('a ranged defender clears the wave through a fleeting sight line until a real shot or rescue opens', () => {
  const self = { team: 0, role: 'mage', x: 1000, y: 1000 };
  const world = { obstacles: [], structures: [] };
  const threats = { enemies: [], allies: [] };
  const stone = { x1: 1120, x2: 1120, y1: 1025, y2: 1200, r: 22 };
  const plan = { pierce: false, health: 1, bias: 0, pressure: false, clearing: true };
  function pursue(dist, hpPct = 1) {
    threats.enemies = [{ x: self.x + dist, y: self.y, dist, hpPct, role: 'warrior' }];
    let target;
    contestLane(world, self, threats, { range: 320 }, t => { target = t; }, plan);
    return target?.kind;
  }
  assert.equal(pursue(490), 'intercept');
  world.obstacles.push(stone);
  assert.equal(pursue(490), undefined);
  assert.equal(pursue(490, .2), 'intercept');
  assert.equal(pursue(300), 'intercept');
  plan.clearing = false;
  assert.equal(pursue(490), 'intercept');
  plan.clearing = true;
  threats.allies.push({ x: 1420, y: 1040, dist: 422, role: 'marksman' });
  assert.equal(pursue(490), 'intercept');
  self.role = 'support';
  assert.equal(pursue(490), 'intercept');
  threats.allies.length = 0;
  stone.y1 = 980;
  assert.equal(pursue(300), undefined);
  plan.pierce = true;
  assert.equal(pursue(300), 'intercept');
  assert.equal(pursue(490), undefined);
  // The opening is now wide enough for the whole beast.
  stone.y1 = 1060;
  assert.equal(pursue(490), 'intercept');
  world.structures.push({ kind: 'turret', x: 1620, y: 1000, team: 1, attackRange: 400 });
  assert.equal(pursue(490, .2), undefined);
});

test('all ten human seats see their own lane on the mirrored map, with no forced movement', () => {
  const players = [2, 1, 0, 4, 3, 6, 8, 9, 5, 7].map((heroIdx, id) => ({ heroIdx, id, team: Number(id >= 5) }));
  const world = new SimulationWorld();
  world.startMultiplayer({ players });
  assert.equal(world.mechs.length, 10);
  const labels = ['上路对抗', '下路发育', '下路护射', '中路清线', '打野狌狌',
    '下路对抗', '上路发育', '上路护射', '中路清线', '打野狌狌'];
  for (const m of world.mechs) {
    const input = { ...m.input };
    const goal = battleGoal(world.structures, m, world);
    assert.equal(goal.label, labels[m.playerId]);
    assert.equal(goal.target, openingHunt(m) || getTeamTurret(world, m.team, m.lane));
    assert.deepEqual(m.input, input);
    assert.equal(m.moveThrottle, 0);
  }
  world.simTime = 20;
  for (const m of world.mechs) assert.ok(!labels.includes(battleGoal(world.structures, m, world).label));
});

test('opening hunters scout their own camp and never track an unseen animal leaving the lair', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team, heroIdx: 7, aiEnabled: true });
    const home = openingHunt(pilot);
    const camp = w.neutrals.find(c => c.id === home.id);
    Object.assign(camp, { x: camp.x + 80, y: camp.y - 30, aggroTargetId: 'other' });
    const { target } = w.ai.decideForMech(w, pilot);
    assert.equal(target.kind, 'neutral_buff');
    assert.deepEqual([target.x, target.y], [home.x, home.y]);
    for (const ally of w.mechs.filter(m => m.team === team && m !== pilot)) {
      assert.ok(!w.ai.decideForMech(w, ally).target.kind.startsWith('neutral'));
    }
  }
});

test('opposite banks remember every observed lair and break equal-distance ties the same way', () => {
  const banks = ARENA_NEUTRAL_CAMPS.filter(c => c.kind === 'earth_boar' || c.kind === 'flood_ape');
  function probe(team, x, y, visible) {
    const state = {}, self = { team, x: team ? WORLD_W - x : x, y: team ? WORLD_H - y : y };
    const world = { simTime: 60, neutrals: banks, hasSight: (_, home) => home.kind === visible };
    let pick;
    scoutLairs(world, self, state, target => { pick = target.label; });
    return { pick, seen: Array.from(state.checked.keys(), home => home.kind) };
  }
  const tie = probe(0, 1800, 1800);
  assert.ok(tie.pick);
  assert.deepEqual(probe(1, 1800, 1800), tie);
  for (const team of [0, 1]) {
    const visit = probe(team, 1360, 1650, 'earth_boar');
    assert.deepEqual(visit.seen, ['earth_boar']);
    assert.equal(visit.pick, '探查长右');
  }
});

test('hunters leave occupied mid for public homes, remember an empty nest and still help defend', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const hunter = w.startSolo({ team, heroIdx: 3, rosterSeed: 564, aiEnabled: true });
    const mage = w.mechs.find(m => m.role === 'mage' && m.team === team);
    const nest = w.neutrals.find(c => c.id === openingHunt(hunter).id);
    const soldier = { x: 1800, y: 1800, lane: 'mid', alive: true, team: 1 - team, hp: 20, r: 16 };
    Object.assign(w, { simTime: 63, mechs: [hunter, mage], neutrals: [nest], obstacles: [], wave: 2, minions: [soldier] });
    Object.assign(hunter, { x: 1800, y: 1750 });
    Object.assign(mage, { x: 1720, y: 1800 });
    const plan = () => w.ai.decideForMech(w, hunter);
    const patrol = () => {
      const { target, attack } = plan();
      assert.equal(target.kind, 'neutral_buff');
      assert.deepEqual([target.x, target.y], [nest.homeX, nest.homeY]);
      assert.ok(!target.campObj && !attack);
    };
    patrol();
    nest.alive = false;
    nest.respawnTimer = 27;
    patrol(); // A death outside team sight cannot redirect the hunter.
    w.hasSight = () => true;
    assert.notEqual(plan().target.kind, 'neutral_buff');
    w.hasSight = () => false;
    assert.notEqual(plan().target.kind, 'neutral_buff');
    w.simTime += nest.respawnCd;
    patrol();
    w.hasSight = () => true;
    mage.dead = true;
    assert.ok(plan().attack, 'catch the unattended file');
    mage.dead = false;
    const gate = getTeamTurret(w, team, 'mid');
    for (const [m, d] of [[soldier, 100], [hunter, 162], [mage, 210]]) Object.assign(m, { x: gate.x, y: gate.y + d });
    assert.ok(plan().attack, 'defend the gate together even when the laner is present');
  }
});

test('a support yields last hits only when the shooter can take them', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ heroIdx: 9, aiEnabled: true });
  const shooter = w.mechs.find(m => m.role === 'marksman' && m.team === pilot.team);
  Object.assign(pilot, { x: 1750, y: 1815 });
  Object.assign(shooter, { x: 1700, y: 1870 });
  const soldier = { x: 1810, y: 1760, hp: 13, alive: true, team: 1 - pilot.team, lane: 'mid' };
  w.minions = [soldier];
  assert.ok(leaveLastHit(w, pilot, soldier));
  assert.equal(w.ai.decideForMech(w, pilot).attack, false);
  assert.equal(w.ai.decideForMech(w, shooter).attack, true);
  shooter.hp = 2;
  assert.equal(w.ai.decideForMech(w, pilot).attack, true);
  shooter.hp = shooter.maxHp;
  shooter.x -= 550;
  assert.equal(leaveLastHit(w, pilot, soldier), false);
  shooter.x += 550;
  soldier.hp = 65;
  assert.equal(leaveLastHit(w, pilot, soldier), false);
});

test('after mid falls both pilots engage a visible defender before a new wave, without diving', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx: 4, team, assist: true });
    const enemy = w.mechs.find(m => m.team !== team && m.role === 'mage');
    w.mechs = [me, enemy];
    w.minions = [];
    w.neutrals = [];
    w.obstacles = [];
    w.simTime = 60;
    const lost = getTeamTurret(w, 1 - team);
    Object.assign(lost, { destroyed: true, hp: 0, combatDelay: 2 });
    const inner = getTeamTurret(w, 1 - team);
    const sign = 1 - 2 * team;
    const place = (unit, along, side) => Object.assign(unit, {
      x: inner.x + sign * (side - along) * Math.SQRT1_2,
      y: inner.y + sign * (side + along) * Math.SQRT1_2,
      spawnProtectTimer: 0, moveThrottle: 0, combatDelay: 0,
    });
    place(me, inner.attackRange + 54, 0);
    place(enemy, inner.attackRange + 135, 386);
    assert.ok(w.hasSight(team, enemy));
    assert.equal(battleGoal(w.structures, me, w).label, '门外交锋');
    const plan = w.ai.decideForMech(w, me);
    assert.equal(plan.target.kind, 'intercept');
    assert.ok(plan.throttle > 0);
    assert.ok(canTradeOutside(w, me, enemy, 260));
    me.autoFollow = true;
    assert.ok(assistPilot(w, me, .1).throttle > 0);
    place(enemy, inner.attackRange + 70, 230);
    assert.ok(w.ai.decideForMech(w, me).attack);
    assert.ok(w.ai.decideForMech(w, enemy).attack);
    place(enemy, 0, 80);
    assert.equal(canTradeOutside(w, me, enemy, 100), false);
    w.hasSight = () => false;
    assert.notEqual(battleGoal(w.structures, me, w).label, '门外交锋');
    assert.notEqual(w.ai.decideForMech(w, me).target.kind, 'intercept');
  }
});

test('after the first breach, two side laners can split while others go for jade and all can finish', () => {
  for (const team of [0, 1]) for (const heroIdx of [0, 1, 2, 3, 4]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx, team, aiEnabled: true, rosterSeed: 4 });
    const jade = w.structures.find(s => s.kind === 'base' && s.team !== team);
    for (const t of w.structures) if (t.team !== team && t.lane === 'mid') {
      Object.assign(t, { hp: 0, destroyed: true });
    }
    Object.assign(me, { x: 1800, y: 1800 });
    Object.assign(w, { mechs: [me], simTime: 300, neutrals: [], minions: [] });
    const objective = () => w.ai.decideForMech(w, me).target.kind;
    assert.equal(objective(), 'siege_base');
    w.minions.push({ team, x: 1100, y: 300, alive: true, lane: me.lane });
    const split = me.role === 'warrior' || me.role === 'marksman';
    assert.equal(objective(), split ? 'siege_turret' : 'siege_base');
    jade.hp = jade.maxHp * .3;
    assert.equal(objective(), 'siege_base');
  }
});

test('a side laner keeps the open flank while it has a wave, yielding the road once that wave is lost', () => {
  for (const team of [0, 1]) for (const heroIdx of [1, 2]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx, team, aiEnabled: true, rosterSeed: 4 });
    const lane = me.lane;
    assert.equal(lane, heroIdx === 1 ? 'bottom' : 'top');
    const jade = w.structures.find(s => s.kind === 'base' && s.team !== team);
    for (const tower of w.structures) if (tower.team !== team && tower.lane === lane) {
      Object.assign(tower, { hp: 0, destroyed: true });
    }
    const distance = laneLength(lane) - 1960;
    Object.assign(me, lanePoint(lane, team, distance));
    const soldier = { team, lane, alive: true, ...lanePoint(lane, team, distance + 72) };
    Object.assign(w, { mechs: [me], simTime: 300, neutrals: [], minions: [soldier] });
    const turn = laneWaypoint(me, { lane, x: jade.x, y: jade.y });
    const decision = () => w.ai.decideForMech(w, me).target;
    const target = decision();
    assert.equal(target.kind, 'siege_base');
    assert.deepEqual([target.x, target.y], [turn.x, turn.y]);
    soldier.alive = false;
    const regroup = decision();
    assert.equal(regroup.kind, 'siege_base');
    assert.notDeepEqual([regroup.x, regroup.y], [turn.x, turn.y]);
  }
});
