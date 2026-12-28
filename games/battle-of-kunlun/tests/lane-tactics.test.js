import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_FOUNTAINS, BEAST_SPACING, HERO_ROSTER, WORLD_W } from '../js/core/constants.js';
import { laneLength, lanePoint, laneProjection } from '../js/core/lanes.js';
import { hasSiegeWave, provokesTower } from '../js/core/siege.js';
import { deployFormation } from '../js/engine/minions.js';
import { getTeamTurret } from '../js/engine/objectives.js';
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

test('from either gate a fighter walks back to a stalled file, hits the ambush and clears it', () => {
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

test('a pilot behind the outer gate takes the bend home or to a distant file without crossing the lock again', () => {
  // Both starts came from a pursuit between the outer and inner mid gates.
  // The straight ray to the spring goes directly through the outer gun.
  for (const team of [0, 1]) for (const kind of ['local', 'bot']) for (const mode of ['meet', 'retreat', 'screen']) {
    const { w, me, gun, friends } = laneBattle(team, 3, 'mid');
    const home = mode !== 'meet';
    const rotate = n => team ? n : WORLD_W - n;
    const angle = (home ? .58 : -1.12) + (team ? 0 : Math.PI);
    w.wave = 4;
    Object.assign(me, {
      x: rotate(home ? 1502 : 1521), y: rotate(home ? 2310 : 2369), angle, targetAngle: angle, kind,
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
  Object.assign(me, { kind: 'local', x: 1500, y: 2309, angle: .67, targetAngle: .67,
    skillCooldowns: [99, 99, 99], hp: me.maxHp * .38, returningToSpring: true, lastSpeed: 179, combatDelay: 6,
    lastHeroDmgTime: w.simTime - .85, lastHeroDmgVictimTeam: gun.team, lastHeroDmgX: gun.x, lastHeroDmgY: gun.y });
  const dry = { kind: sk.field, artId: sk.id, sk, caster: rival, team: gun.team,
    x: 1442, y: 2322, radius: sk.radius, delay: 0, elapsed: 1.5, life: 3, maxLife: sk.duration, beats: 1 };
  w.zones.push(dry);
  friends(-155);
  for (let i = 0; i < 45; i++) {
    w.simulate(1 / 60);
    assert.notEqual(gun.lockedTargetId, me.id);
  }
  assert.equal(dry.beats, 2);
  assert.ok(!me.dead && Math.hypot(me.x - gun.x, me.y - gun.y) > gun.attackRange + 80);
});
