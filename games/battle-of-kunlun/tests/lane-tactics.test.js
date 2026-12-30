import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_FOUNTAINS, BEAST_SPACING, currentBasicAttack, HEAD_R, HERO_ROSTER, WORLD_H, WORLD_W } from '../js/core/constants.js';
import { planArt } from '../js/core/art-targets.js';
import { inTowerRing, laneLength, lanePoint, laneProjection } from '../js/core/lanes.js';
import { hasSiegeWave, provokesTower } from '../js/core/siege.js';
import { deployFormation } from '../js/engine/minions.js';
import { getTeamTurret } from '../js/engine/objectives.js';
import { blocksOpenLane } from '../js/engine/team-play.js';
import { SimulationWorld } from '../js/engine/world.js';

function laneBattle(team, heroIdx, lane) {
  const w = new SimulationWorld();
  const me = w.startSolo({ team, heroIdx, rosterSeed: 3, assist: false, aiEnabled: true });
  const ally = w.mechs.find(u => u.team === team && u !== me);
  const rival = w.mechs.find(u => u.team !== team);
  lane ??= me.lane;
  const gun = getTeamTurret(w, 1 - team, lane);
  const rim = laneProjection(gun, lane, team).along - gun.attackRange;
  const place = (u, back, side = 0) => Object.assign(u, lanePoint(lane, team, rim - back, side), {
    spawnProtectTimer: 0, lane, lastSpeed: 0, attackCd: 0,
  });
  // Keep ordinary match logic, but don't refill nine empty seats during the test.
  Object.assign(w, { mechs: [me], simTime: 80, activeBotSpecs: [{ team, heroIdx }],
    pendingSpawns: [], minions: [], nextWave: Infinity, neutrals: [], portals: [] });
  me.kind = 'bot';
  place(me, 49);
  me.angle = me.targetAngle = Math.atan2(gun.y - me.y, gun.x - me.x);
  const friends = back => deployFormation(w, team, rim - back, lane);
  const attackers = back => deployFormation(w, 1 - team, laneLength(lane) - rim + back, lane);
  const plan = () => w.ai.decideForMech(w, me);
  return { w, me, gun, ally, rival, friends, attackers, place, plan };
}

test('[slow] from either gate a fighter walks back to a stalled file, hits the ambush and clears it', () => {
  for (const team of [0, 1]) for (const hero of [0, 2, 4, 8, 17]) {
    const { w, me, gun, friends, attackers, plan } = laneBattle(team, hero);
    friends(655);
    attackers(559);
    const wave = w.minions.filter(u => u.team !== team);
    const label = [hero, team].join('/');
    const order = plan();
    assert.equal(order.target.kind, 'clear_wave', label);
    assert.ok(order.throttle > 0 || (order.target.inPosition && order.attack), label);
    let hit = false;
    for (let frame = 0; frame < 255 && wave.some(u => u.alive); frame++) {
      w.simulate(1 / 30);
      hit ||= wave.some(u => u.threatId === me.id);
      assert.notEqual(gun.lockedTargetId, me.id, label);
    }
    assert.ok(hit && wave.every(u => !u.alive), label);
  }
});

test('turning a few steps closer to an unassailable gate cannot cancel clearing a blocked side lane', () => {
  for (const team of [0, 1]) for (const lane of ['top', 'bottom']) {
    const { w, me, gun, friends, attackers } = laneBattle(team, 17, lane);
    friends(655);
    attackers(559);
    const enemy = w.minions.filter(u => u.team !== team);
    let hit = false;
    for (let step = 0; step < 510 && enemy.some(u => u.alive); step++) {
      w.simulate(1 / 60);
      hit ||= enemy.some(u => u.threatId === me.id);
      assert.notEqual(gun.lockedTargetId, me.id);
    }
    assert.ok(hit && enemy.every(u => !u.alive), [team, lane].join('/'));
  }
});

test('a visible group warrants an aimed first skill but a lone straggler or an unseen group does not', () => {
  const { w, me, attackers, plan } = laneBattle(0, 12);
  attackers(316);
  const seen = w.hasSight.bind(w);
  w.hasSight = () => false;
  const blind = plan();
  assert.ok(!blind.attack && !blind.skill1 && !blind.target?.soldier);
  w.hasSight = seen;
  const group = plan();
  assert.ok(group.attack && group.skill1 && !group.skill2 && !group.phase);
  assert.ok(group.skillDistance1 > 90 && group.skillDistance1 < 360);
  assert.ok(Math.cos(me.angle - group.skillAim1) < -.8);
  w.minions.length = 1;
  assert.equal(plan().skill1, false);
  const x = (me.x + w.minions[0].x) / 2, y = (me.y + w.minions[0].y) / 2;
  w.obstacles = [{ x1: x - 60, x2: x + 60, y1: y - 60, y2: y + 60, r: 6 }];
  assert.equal(plan().attack, false);
});

test('a support can help with the second soldier while the shooter collects the first', () => {
  const { w, me, ally, attackers, place, plan } = laneBattle(0, 9);
  attackers(213);
  w.mechs.push(place(ally, 112, 78));
  Object.assign(ally, { role: 'marksman', heroIdx: 1, kind: 'remote' });
  const [low, full] = w.minions;
  low.hp = 7;
  w.minions.length = 2;
  const pick = plan();
  assert.equal(pick.attack, true);
  assert.ok(Math.cos(pick.attackAim - Math.atan2(full.y - me.y, full.x - me.x)) > .999);
  full.alive = false;
  assert.equal(plan().attack, false);
});

test('a distant file gets one rendezvous instead of repeated retreats across the approach threshold', () => {
  for (const team of [0, 1]) {
    const { w, me, gun, friends } = laneBattle(team, 2);
    friends(1690);
    let wasMeeting = false, starts = 0, furthest = 0, arrived = false;
    const decide = w.ai.decideForMech.bind(w.ai);
    w.ai.decideForMech = (...args) => {
      const order = decide(...args);
      const meeting = order.target.kind === 'escort';
      if (meeting && !wasMeeting) starts++;
      wasMeeting = meeting;
      return order;
    };
    for (let frame = 0; frame < 420 && !me.siegeDamage; frame++) {
      w.simulate(1 / 30);
      arrived ||= hasSiegeWave(w, gun);
      const edge = Math.hypot(me.x - gun.x, me.y - gun.y) - gun.attackRange;
      if (!arrived) assert.ok(edge > 0);
      furthest = Math.max(furthest, edge);
    }
    assert.equal(starts, 1);
    assert.ok(furthest > 400 && me.siegeDamage > 0);
  }
});

test('a protected hit is still dangerous after the beam loses its lock, even with a live screen', () => {
  const { w, me, gun, friends, plan } = laneBattle(0, 1);
  friends(-120);
  Object.assign(me, { lastHeroDmgTime: w.simTime, lastHeroDmgVictimTeam: gun.team, lastHeroDmgX: gun.x, lastHeroDmgY: gun.y });
  assert.ok(hasSiegeWave(w, gun) && provokesTower(w, gun, me));
  assert.equal(plan().throttle, 0);
  w.simTime += 1.3;
  assert.equal(provokesTower(w, gun, me), false);
  assert.equal(plan().throttle, 1);
});

test('two ranks can fire on the curb without a single rapid reversal or overlapping feet', () => {
  // An actual curb encounter, rotated into both views. Crossing the curb
  // used to reverse the autopilot every frame, even with no enemy in sight.
  for (const team of [0, 1]) for (const kind of ['bot', 'local']) {
    const { w, me, gun, ally, friends } = laneBattle(team, 0, team ? 'top' : 'bottom');
    const flip = x => team ? WORLD_W - x : x;
    const facing = team ? Math.PI : 0;
    Object.assign(me, { kind, x: flip(3277.895), y: flip(2964.248), angle: -1.292 + facing,
      targetAngle: -2.474 + facing, skillCooldowns: [99, 99, 99] });
    Object.assign(ally, { kind: 'remote', heroIdx: 10, x: flip(3331.916), y: flip(2899.923),
      lane: gun.lane, spawnProtectTimer: 0, lastSpeed: 0, moveThrottle: 0 });
    w.mechs.push(ally);
    if (kind === 'local') w.practice = { scene: 'siege' };
    friends(-155);
    let prior, flips = 0;
    for (let frame = 0; frame < 150; frame++) {
      w.simulate(1 / 60);
      if (prior != null && Math.cos(prior - me.targetAngle) < -.6) flips++;
      prior = me.targetAngle;
      assert.ok(Math.hypot(me.x - ally.x, me.y - ally.y) >= BEAST_SPACING - .01);
    }
    assert.equal(flips, 0, [team, kind].join('/'));
    assert.ok(me.siegeDamage > 0);
  }
});

test('[slow] a pilot behind the outer gate takes the bend home or to a distant file without crossing the lock again', () => {
  // Both starts came from a pursuit between the outer and inner mid gates.
  // The straight ray to the spring goes directly through the outer gun.
  for (const team of [0, 1]) for (const kind of ['local', 'bot']) for (const mode of ['meet', 'retreat', 'screen']) {
    const { w, me, gun, friends } = laneBattle(team, 3, 'mid');
    const home = mode !== 'meet';
    const sign = team ? 1 : -1;
    const angle = (home ? .58 : -1.12) + (team ? 0 : Math.PI);
    w.wave = 4;
    Object.assign(me, {
      x: gun.x - sign * (home ? 49 : 30), y: gun.y + sign * (home ? 261 : 320), angle, targetAngle: angle, kind,
      skillCooldowns: [99, 99, 99], hp: me.maxHp * (home ? .38 : .5), returningToSpring: home,
      lastSpeed: 179, combatDelay: 6,
    });
    if (home) Object.assign(me, { lastHeroDmgTime: w.simTime - .85, lastHeroDmgVictimTeam: gun.team,
      lastHeroDmgX: gun.x, lastHeroDmgY: gun.y });
    if (mode === 'screen') friends(-155);
    friends(1690);
    const spring = ARENA_FOUNTAINS[team];
    const distance = () => Math.hypot(me.x - spring.x, me.y - spring.y);
    const before = distance();
    let prior, last = -60;
    const label = [team, kind, mode].join('/');
    for (let n = 0; n < 226; n++) {
      if (home) me.combatDelay = 7; // must escape on foot
      w.simulate(1 / 60);
      assert.notEqual(gun.lockedTargetId, me.id, label);
      if (prior != null && Math.cos(prior - me.targetAngle) < -.5) {
        assert.ok(n - last >= 20, label);
        last = n;
      }
      prior = me.targetAngle;
    }
    assert.ok(!me.dead && before - distance() > 245, label);
  }
});

test('dodging the next drought pulse behind a gate keeps the gun dangerous after the first step out', () => {
  const { w, me, gun, friends, rival } = laneBattle(1, 3, 'mid');
  const sk = HERO_ROSTER.find(hero => hero.skills[2].id === 'drought').skills[2];
  Object.assign(me, { kind: 'local', x: gun.x - 51, y: gun.y + 260, angle: .67, targetAngle: .67,
    skillCooldowns: [99, 99, 99], hp: me.maxHp * .38, returningToSpring: true, lastSpeed: 179, combatDelay: 6,
    lastHeroDmgTime: w.simTime - .85, lastHeroDmgVictimTeam: gun.team, lastHeroDmgX: gun.x, lastHeroDmgY: gun.y });
  const dry = { kind: sk.field, artId: sk.id, sk, caster: rival, team: gun.team,
    x: gun.x - 109, y: gun.y + 273, radius: sk.radius, delay: 0, elapsed: 1.5, life: 3, maxLife: sk.duration, beats: 1 };
  w.zones.push(dry);
  friends(-155);
  for (let i = 0; i < 45; i++) {
    w.simulate(1 / 60);
    assert.notEqual(gun.lockedTargetId, me.id);
  }
  assert.equal(dry.beats, 2);
  assert.ok(!me.dead && Math.hypot(me.x - gun.x, me.y - gun.y) > gun.attackRange + 80);
});

test('a mage gives ground earlier than a marksman but both keep firing as the defender approaches', () => {
  for (const team of [0, 1]) for (const { idx, role, name } of HERO_ROSTER) {
    if (!['mage', 'marksman'].includes(role)) continue;
    const { w, me, rival, plan } = laneBattle(team, idx, 'mid');
    w.mechs.push(rival);
    w.obstacles = w.structures = [];
    const direction = team ? -1 : 1;
    Object.assign(me, { x: 1800, y: 1800, angle: team * Math.PI, skillCooldowns: [99, 99, 99] });
    const range = currentBasicAttack(me).range;
    Object.assign(rival, { x: me.x + direction * range * .65, y: me.y, spawnProtectTimer: 0 });
    const first = plan();
    assert.ok(first.attack, name);
    assert.equal(first.throttle > 0, role === 'mage', name);
    if (first.throttle) assert.ok(Math.cos(first.angle) * direction < -.7);
    rival.x = me.x + direction * range * .42;
    const close = plan();
    assert.ok(close.attack && close.throttle > 0 && Math.cos(close.angle) * direction < -.7, name);
  }
});

test('[slow] a moving defender cannot make a ranged attacker stop and start repeatedly near two overlapping gate approaches', () => {
  for (const team of [0, 1]) for (const heroIdx of [1, 4]) {
    const { w, me, rival, gun, place, friends } = laneBattle(team, heroIdx, 'mid');
    w.simTime = 84;
    place(me, -62);
    friends(-135);
    const angle = team * Math.PI - Math.PI * .25 - .36;
    const range = currentBasicAttack(me).range;
    Object.assign(me, { angle, targetAngle: angle, skillCooldowns: [99, 99, 99], abilityCooldown: 99 });
    Object.assign(rival, { kind: 'remote', lane: 'mid', spawnProtectTimer: 0, moveThrottle: 0 });
    w.mechs.push(rival);
    const x = me.x + Math.cos(angle) * range * .69;
    const y = me.y + Math.sin(angle) * range * .69;
    let lastChange = -100, shortSteps = 0, shots = 0, wasMoving = null;
    const decide = w.ai.decideForMech.bind(w.ai);
    let moving;
    w.ai.decideForMech = (world, hero, opts) => {
      const command = decide(world, hero, opts);
      if (hero === me) {
        moving = command.throttle > 0;
        if (command.attack) shots++;
      }
      return command;
    };
    for (let frame = 0; frame < 360; frame++) {
      const offset = 76 * Math.sin(frame / 46);
      const speed = 76 * Math.cos(frame / 46) * 60 / 46;
      const axis = angle - 1.57;
      const direction = speed < 0 ? axis + Math.PI : axis;
      Object.assign(rival, {
        x: x + Math.cos(axis) * offset, y: y + Math.sin(axis) * offset, hp: rival.maxHp,
        angle: direction, targetAngle: direction, lastSpeed: Math.abs(speed),
        dirX: Math.cos(direction), dirY: Math.sin(direction),
      });
      w.simulate(1 / 60);
      if (moving !== wasMoving && wasMoving != null) {
        if (frame - lastChange < 12) shortSteps++;
        lastChange = frame;
      }
      wasMoving = moving;
    }
    assert.ok(shortSteps <= 2, [team, heroIdx, shortSteps].join('/'));
    assert.ok(shots > 180 && (me.damageDealt > 0 || gun.hp < gun.maxHp));
  }
});

test('[slow] two open flanks cannot make bots or a guided pilot turn in place behind their own tree', () => {
  // These gate losses leave two nearly equal first corners toward the
  // opposing tree. The walking direction can be ahead of the body's turn.
  for (const team of [0, 1]) for (const kind of ['bot', 'local']) {
    for (const [x, y, degrees] of [[298, 3285, -127], [296, 3283, -45], [190, 3410, -45]]) {
      const { w, me } = laneBattle(team, 7, 'mid');
      Object.assign(w, { simTime: 486, overdrivePhaseActive: true, wave: 19 });
      for (const gate of w.structures) {
        if (gate.team === team || !gate.lane || (gate.lane === 'mid' && gate.role === 'high')) continue;
        Object.assign(gate, { hp: 0, destroyed: true });
      }
      const home = w.structures.find(s => s.team === team && s.kind === 'base');
      const angle = (team + degrees / 180) * Math.PI;
      Object.assign(me, { kind, angle, targetAngle: angle, x: team ? WORLD_W - x : x, y: team ? WORLD_H - y : y,
        strideAngle: null, skillCooldowns: [99, 99, 99], abilityCooldown: 99 });
      const opening = Math.hypot(home.x - me.x, home.y - me.y);
      let turns = 0, taps = 0, last = -60, facing, moving;
      for (let frame = 0; frame < 226; frame++) {
        w.simulate(1 / 60);
        if (me.strideAngle != null) {
          if (Math.cos(me.strideAngle - facing) < -.5) turns++;
          facing = me.strideAngle;
        }
        const running = me.lastSpeed > 8;
        if (moving !== running && moving != null) {
          if (frame - last < 12) taps++;
          last = frame;
        }
        moving = running;
        assert.ok(Math.hypot(me.x - home.x, me.y - home.y) >= home.r + HEAD_R - .01);
      }
      const label = [team, kind, x, y].join('/');
      assert.ok(Math.hypot(me.x - home.x, me.y - home.y) > opening + 90, label);
      assert.equal(turns, 0, label);
      assert.ok(taps < 3, label);
    }
  }
});

function openRoad(team, hero, lane, distance = 950) {
  const setup = laneBattle(team, hero, lane);
  const { w, me } = setup;
  const tree = w.structures.find(s => s.team !== team && s.kind === 'base');
  for (const gate of w.structures) {
    if (gate.team === tree.team && gate.lane === lane) Object.assign(gate, { hp: 0, destroyed: true });
  }
  Object.assign(w, { elapsed: 330, simTime: 330, overdrivePhaseActive: true });
  const end = laneProjection(tree, lane, team).along;
  const lead = end - distance;
  Object.assign(me, lanePoint(lane, team, lead));
  me.angle = me.targetAngle = Math.atan2(tree.y - me.y, tree.x - me.x);
  deployFormation(w, team, lead - 588, lane);
  deployFormation(w, tree.team, laneLength(lane) - lead + 492, lane);
  return { ...setup, tree, end, wave: w.minions.filter(m => m.team === tree.team) };
}

test('[slow] past a fallen high gate the open tree does not draw a pilot away from a blocked file', () => {
  for (const team of [0, 1]) for (const lane of ['mid', 'top', 'bottom']) {
    for (const hero of [0, 1, 3, 7, 16, 17]) {
      const { w, me, tree, wave, plan } = openRoad(team, hero, lane, hero === 1 ? 700 : 950);
      const label = [team, lane, hero].join('/');
      assert.equal(plan().target.kind, 'clear_wave', label);
      if (hero !== 3 && hero !== 1) continue;
      let struck = false;
      for (let i = 0; i < 450 && wave.some(u => u.alive); i++) {
        w.simulate(1 / 60);
        struck ||= wave.some(u => u.threatId === me.id);
        assert.notEqual(tree.lockedTargetId, me.id, label);
      }
      assert.equal(w.mechs.length, 1);
      assert.ok(struck && !wave.some(u => u.alive), label);
      assert.equal(plan().target.kind, 'siege_base', label);
    }
  }
});

test('do not turn back for a lone, unseen or unrelated soldier, or give up a finishing push', () => {
  for (const state of ['alone', 'fog', 'different lane', 'finish', 'reinforced', 'in reach']) {
    const { w, plan, me, tree, end } = openRoad(0, 3, 'mid', state === 'in reach' ? 120 : 950);
    const allies = w.minions.filter(m => m.team === me.team);
    if (state === 'alone') for (const m of allies) m.alive = false;
    if (state === 'different lane') for (const m of allies) m.lane = 'bottom';
    if (state === 'fog') w.hasSight = () => false;
    if (state === 'finish') tree.hp = tree.maxHp * .30;
    if (state === 'reinforced') deployFormation(w, me.team, end - 200, 'mid');
    assert.equal(plan().target.kind, 'siege_base', state);
  }
});

test('the same stretch of road must be open to both the friendly file and the soldier blocking it', () => {
  const { w, me, wave, gun } = openRoad(1, 3, 'mid');
  const enemy = wave[0];
  const friend = w.minions.find(m => m.team === me.team);
  Object.assign(me, { x: 1600, y: 1920 });
  Object.assign(friend, { x: 1720, y: 1700 });
  Object.assign(enemy, { x: 1820, y: 1700 });
  w.minions = [enemy, friend];
  w.obstacles = [{ x1: 1770, y1: 1610, x2: 1770, y2: 1790, r: 18 }];
  assert.equal(blocksOpenLane(w, me, enemy), false);
  w.obstacles.length = 0;
  assert.equal(blocksOpenLane(w, me, enemy), true);
  Object.assign(me, { x: 1970, y: 1530 });
  assert.equal(blocksOpenLane(w, me, enemy), false, 'keep shooting on the way forward');
  Object.assign(me, { x: 1600, y: 1920 });
  Object.assign(gun, { destroyed: false, hp: 500 });
  assert.equal(blocksOpenLane(w, me, enemy), false);
});

test('a pilot already helping a file finishes the intercept without pulling in another pilot', () => {
  const { w, me, ally, wave } = openRoad(0, 3, 'top');
  const enemy = wave[0];
  const friend = w.minions.find(m => m.team === me.team);
  w.minions = [enemy, friend];
  w.mechs.push(ally);
  Object.assign(ally, { dead: false, returningToSpring: false, recallTimer: 0 });
  Object.assign(enemy, { threatUntil: w.simTime + 1.8, threatId: ally.id });
  assert.equal(blocksOpenLane(w, me, enemy), false);
  assert.equal(blocksOpenLane(w, me, enemy, true), true);
  ally.dead = true;
  assert.equal(blocksOpenLane(w, me, enemy), true);
  Object.assign(ally, { dead: false, returningToSpring: true });
  assert.equal(blocksOpenLane(w, me, enemy), true);
  ally.returningToSpring = false;
  w.simTime = enemy.threatUntil;
  assert.equal(blocksOpenLane(w, me, enemy), true);
  // The ranged soldier takes a few steps to strike the pilot. That
  // should not send the pilot back to the tree while the file is stuck.
  Object.assign(friend, { x: enemy.x - 260, y: enemy.y });
  assert.equal(blocksOpenLane(w, me, enemy), false);
  assert.equal(blocksOpenLane(w, me, enemy, true), true);
  friend.x = enemy.x - 400;
  assert.equal(blocksOpenLane(w, me, enemy, true), false);
});

test('a tree defender on its second shot yields the ring until the heat actually changes hands', () => {
  for (const team of [0, 1]) {
    const { w, me, tree, plan, ally, end } = openRoad(team, 7, 'mid', 240);
    w.minions.length = 0;
    Object.assign(tree, { lockedTargetId: me.id, lastTargetId: me.id, targetHeatStacks: 0, heatResetTimer: 2 });
    const first = plan();
    assert.equal(first.target.kind, 'siege_base');
    assert.ok(first.attack && !first.throttle);
    tree.targetHeatStacks = 1;
    const leave = plan();
    assert.ok(leave.throttle && leave.attack);
    assert.ok(Math.cos(leave.angle - Math.atan2(me.y - tree.y, me.x - tree.x)) > .8);
    Object.assign(me, lanePoint('mid', team, end - tree.attackRange - HEAD_R - 5));
    tree.lockedTargetId = null;
    assert.equal(plan().throttle, 0, 'the first step out does not reset the heat');
    tree.lockedTargetId = ally.id;
    assert.equal(plan().throttle, 0, 'retargeting alone is not a shot');
    tree.lastTargetId = ally.id;
    assert.equal(plan().throttle, 1, 'a fresh target has taken a shot');
    Object.assign(tree, { lastTargetId: me.id, lockedTargetId: null, heatResetTimer: 0 });
    assert.equal(plan().throttle, 1);
  }
});

test('the back row can stand and fire past a teammate from outside the tree ring', () => {
  for (const team of [0, 1]) {
    const { w, me, tree, ally, plan, end } = openRoad(team, 8, 'mid', 465);
    w.minions.length = 0;
    Object.assign(ally, lanePoint('mid', team, end - 330), { dead: false, spawnProtectTimer: 0 });
    w.mechs.push(ally);
    const order = plan();
    assert.equal(order.target.kind, 'siege_base');
    assert.ok(order.attack && !order.throttle);
    assert.ok(Math.hypot(me.x - tree.x, me.y - tree.y) > tree.attackRange);
  }
});

test('coiling extends a shot without walking back and cancelling it', () => {
  for (const team of [0, 1]) {
    const { w, me, plan, end } = openRoad(team, 16, 'mid', 207);
    w.minions.length = 0;
    me.skillCooldowns.fill(5);
    for (const timer of [0, 1, 0, 1]) {
      me.tailReadyTimer = timer;
      const shot = plan();
      assert.equal(shot.target.kind, 'siege_base');
      assert.ok(shot.attack && !shot.throttle && shot.target.inPosition);
    }
    Object.assign(me, lanePoint('mid', team, end - 268));
    assert.equal(plan().target.inPosition, true, 'a coiled tail can keep the extra reach');
    me.tailReadyTimer = 0;
    assert.equal(plan().target.inPosition, false);
  }
});

test('a pounce aimed at a tree stops within reach of both the impact and the next swing', () => {
  for (const team of [0, 1]) for (const hero of [15, 17, 18, 19]) {
    const { me, w, tree, plan } = openRoad(team, hero, 'mid', hero === 18 ? 261 : 285);
    w.minions.length = 0;
    me.skillCooldowns = [0, 10, 10];
    const order = plan();
    assert.ok(order.skill1 && order.skillDistance1 > 0);
    const { end, sk } = planArt(w, me, 0, order.skillAim1, true, order.skillDistance1);
    const gap = Math.hypot(end.x - tree.x, end.y - tree.y) - tree.r;
    assert.ok(gap > HEAD_R && gap < Math.min(sk.radius, currentBasicAttack(me).range));
    assert.ok(order.skillDistance1 < sk.dashDist);
    assert.equal(planArt(w, me, 0, order.skillAim1, true).reach, sk.dashDist);
  }
});

test('both rescuers stop short to heal over a gate rim and hold when even the rim is unsafe', () => {
  for (const team of [0, 1]) for (const hero of [18, 19]) for (const deep of [false, true]) {
    const { me, w, gun, ally, place, plan } = laneBattle(team, hero, 'mid');
    me.skillCooldowns = [0, 10, 10];
    place(ally, deep ? -255 : -125);
    ally.hp = ally.maxHp * .2;
    w.mechs.push(ally);
    const order = plan(), label = [team, hero, deep].join('/');
    assert.equal(order.skill1, !deep, label);
    if (deep) continue;
    const { sk, end } = planArt(w, me, 0, order.skillAim1, true, order.skillDistance1);
    assert.ok(order.skillDistance1 > 0 && order.skillDistance1 < sk.dashDist, label);
    assert.ok(!inTowerRing(gun, end), label);
    assert.ok(Math.hypot(ally.x - end.x, ally.y - end.y) < sk.teamRadius, label);
  }
});

test('support keeps a rescue near a partner and uses it when the partner is wounded', () => {
  for (const team of [0, 1]) for (const hero of [18, 19]) {
    const { me, w, ally, end, plan } = openRoad(team, hero, 'mid', 261);
    w.minions.length = 0;
    me.skillCooldowns = [0, 10, 10];
    Object.assign(ally, lanePoint('mid', team, end - 381, 65), { dead: false, spawnProtectTimer: 0 });
    w.mechs.push(ally);
    assert.equal(plan().skill1, false);
    ally.hp = ally.maxHp * .2;
    const rescue = plan();
    assert.ok(rescue.skill1 && rescue.skillDistance1 == null);
    const cast = planArt(w, me, 0, rescue.skillAim1, true, rescue.skillDistance1);
    assert.ok(Math.hypot(cast.end.x - ally.x, cast.end.y - ally.y) < cast.sk.teamRadius);
    if (hero === 19) assert.equal(cast.target, ally);
    else assert.ok(Math.cos(cast.angle - Math.atan2(ally.y - me.y, ally.x - me.x)) > .995);
  }
});
