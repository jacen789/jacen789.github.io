import assert from 'node:assert/strict';
import test from 'node:test';
import { createMulberry32 } from '../../../shared/rng.js';
import { laneProjection } from '../js/core/lanes.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { createThreatScratch } from '../js/engine/ai-perception.js';
import { deployFormation } from '../js/engine/minions.js';
import { updateStructureCue } from '../js/engine/objectives.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { openShortcut } from '../js/engine/pass-tactics.js';
import { ARENA_FOUNTAINS, ARENA_OBSTACLES, HEAD_R, HERO_ROSTER } from '../js/core/constants.js';
import { lineBlockedByWalls, raycastWallHit } from '../js/core/math.js';
import { acrossPass, passSide, MOUNTAIN_PASSES, mirrorPasses, passObstacles, setOpenPasses } from '../js/core/mountain-passes.js';
import { findNavNextWaypoint, siegeObstacles } from '../js/core/nav-graph.js';
import { teamSees } from '../js/core/team-sight.js';
import { isOnWater, traceDisplacement } from '../js/core/valley.js';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';
import { changeTraveller, visitSite } from '../js/engine/roaming.js';
import { mendRidge } from '../js/engine/mountain-work.js';
import { advanceLaneStone } from '../js/engine/lane-stones.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { createMech } from '../js/engine/unit.js';
import { SimulationWorld } from '../js/engine/world.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';
import { GuestSyncState, encodeWorldSnapshot, prepareBroadcastContext } from '../js/net/sync.js';
import { drawPasses } from '../js/render/mountain-passes.js';
import { sceneForTeam } from '../js/render/team-view.js';

const beast = skill => HERO_ROSTER.findIndex(h => h.skill === skill);
const later = (w, frames) => { for (let i = 0; i < frames; i++) w.advanceFrame(1 / 60); };
function ridge(skill = 'pulse', team = 0) {
  const w = createPracticeWorld({ scene: 'roam', heroIdx: beast(skill), team, coreMod: 0 });
  w.practice.roam.hold = true;
  visitSite(w, 'crag');
  const pass = MOUNTAIN_PASSES[4 + team];
  function cast(slot, frames, angle = null, distance = null) {
    assert.ok(castPracticeSkill(w, slot, angle, distance));
    later(w, frames);
  }
  return { w, pass, pilot: w.getLocalMech(), cast };
}

test('only an open, on-screen pass needs a stamp and repair reveals the original face', () => {
  const marks = [], atlas = { width: 1664, height: 832 };
  const ctx = { drawImage: (...args) => marks.push(args) };
  const view = { inView: () => true, reduced: true, survey: false, passMotion: { times: [] } };
  const world = { openPasses: 0 };
  drawPasses(ctx, world, view, atlas);
  assert.equal(marks.length, 0);
  for (const pass of MOUNTAIN_PASSES) {
    world.openPasses = pass.bit;
    view.inView = () => false;
    drawPasses(ctx, world, view, atlas);
    assert.equal(marks.length, 0);
    view.inView = () => true;
    drawPasses(ctx, world, view, atlas);
    assert.equal(marks.length, 1);
    assert.deepEqual(marks.pop().slice(0, 5),
      [atlas, pass.slot % 4 * 416, Math.floor(pass.slot / 4) * 416, 416, 416]);
    world.openPasses = 0;
    drawPasses(ctx, world, view, atlas);
    assert.equal(marks.length, 0);
  }
});

test('a charged hoof opens only its own lip, in both views, and a late stone closes it again', () => {
  for (const team of [0, 1]) {
    const { w, pass, pilot, cast } = ridge('pulse', team);
    const a = acrossPass(pass, -126), b = acrossPass(pass, 126);
    const scout = () => teamSees(w, team, b);
    const angle = Math.atan2(pass.dx, -pass.dy);
    const blocked = () => lineBlockedByWalls(a.x, a.y, b.x, b.y, w.obstacles, HEAD_R);
    assert.equal(scout(), false);
    assert.ok(blocked());
    cast(1, 8);
    cast(0, 2);
    assert.equal(w.openPasses, 0);
    later(w, 32);
    assert.equal(w.openPasses, pass.bit);
    assert.equal(blocked(), false);
    assert.equal(sceneForTeam(w, team).openPasses, MOUNTAIN_PASSES[4].bit);
    const end = traceDisplacement(w, a, angle, 252);
    assert.ok(Math.hypot(end.x - b.x, end.y - b.y) < .01);
    Object.assign(pilot, a);
    assert.equal(scout(), true);
    assert.ok(changeTraveller(w, beast('stone')));
    cast(0, 7);
    assert.equal(w.openPasses, pass.bit);
    later(w, 15);
    assert.equal(w.openPasses, 0);
    assert.equal(w.obstacles, ARENA_OBSTACLES);
    assert.ok(blocked());
    assert.equal(scout(), false);
    assert.equal(w.zones.some(z => z.artId === 'stone_q'), false);
  }
});

test('the normal landing, ground drum, splash edge and a cancelled jump cannot cut a seam', () => {
  for (const act of ['land', 'foot', 'away', 'dead']) {
    const { w, cast, pilot } = ridge();
    if (act !== 'foot') cast(1, 6, act === 'away' ? pilot.angle + Math.PI / 2 : null);
    if (act !== 'land') cast(0, 1);
    if (act === 'dead') pilot.dead = true;
    later(w, 42);
    assert.equal(w.openPasses, 0, act);
  }
});

test('the crest of an incoming surge needs prior water and cannot wash through a fresh bank', () => {
  for (const condition of ['dry', 'own', 'rain', 'sealed', 'glance', 'long']) {
    const { w, cast, pass, pilot } = ridge('flood');
    if (condition === 'own') cast(1, 22);
    if (condition === 'long') Object.assign(pilot, acrossPass(pass, -420));
    if (['rain', 'sealed', 'glance'].includes(condition)) {
      w.practice.roam.hour = 32;
      later(w, 2);
    }
    if (condition === 'sealed') w.zones.push({ ...acrossPass(pass, -49), life: 4, delay: 0, radius: 110, kind: 'bank', team: -1 });
    if (condition === 'glance') Object.assign(pilot, acrossPass(pass, -81, 112));
    const hit = condition === 'glance' ? acrossPass(pass, -47) : pass;
    cast(2, 3, Math.atan2(hit.y - pilot.y, hit.x - pilot.x));
    assert.equal(w.openPasses, 0);
    later(w, 38);
    assert.equal(w.openPasses, ['own', 'rain'].includes(condition) ? pass.bit : 0, condition);
  }
});

test('repair checks the footprint on arrival, protects enemies, wildlife and soldiers and never moves them', () => {
  for (const type of ['mechs', 'minions', 'neutrals', 'landing', 'left']) {
    const { w, pass, cast } = ridge('stone');
    setOpenPasses(w, pass.bit);
    const pilot = w.getLocalMech();
    const unit = type === 'landing' ? { ...acrossPass(pass, 125), landing: pass } : { x: pass.x, y: pass.y };
    Object.assign(unit, { alive: true, team: 1, hp: 100, id: type, dead: false });
    const field = type === 'landing' || type === 'left' ? 'mechs' : type;
    cast(0, 14);
    const stone = w.zones.find(z => z.artId === 'stone_q');
    assert.ok(stone && stone.delay > 0);
    w[field].push(unit);
    if (type === 'left') Object.assign(unit, acrossPass(pass, 94));
    const old = { x: unit.x, y: unit.y };
    assert.equal(mendRidge(w, { ...stone, caster: pilot }), type === 'left');
    assert.deepEqual({ x: unit.x, y: unit.y }, old);
    assert.equal(w.openPasses, type === 'left' ? 0 : pass.bit);
  }
});

test('all eight reversible cuts preserve both ends, physical clearance, sight and nav caches', () => {
  const w = new SimulationWorld();
  w.startSolo({ team: 0, heroIdx: 4, coreMod: 0 });
  const unit = w.getLocalMech();
  for (const pass of MOUNTAIN_PASSES) {
    const a = acrossPass(pass, -120), b = acrossPass(pass, 120);
    const ray = () => raycastWallHit(a.x, a.y, Math.atan2(pass.dx, -pass.dy), 240, w.obstacles, 12);
    const route = () => findNavNextWaypoint(a.x, a.y, b.x, b.y, w.obstacles);
    const initial = siegeObstacles(w, unit, b);
    assert.ok(ray().hit && route().blockedByWall);
    setOpenPasses(w, pass.bit);
    assert.notEqual(siegeObstacles(w, unit, b), initial);
    assert.ok(!ray().hit && !route().blockedByWall);
    for (const side of [-1, 1]) for (const distance of [47, 49, 111]) {
      const start = acrossPass(pass, -100, side * distance);
      const end = acrossPass(pass, 100, side * distance);
      assert.equal(lineBlockedByWalls(start.x, start.y, end.x, end.y, w.obstacles, HEAD_R), distance >= 49);
    }
    setOpenPasses(w, 0);
    assert.ok(ray().hit && route().blockedByWall);
  }
  for (let i = 0; i < 256; i++) assert.equal(mirrorPasses(mirrorPasses(i)), i);
  assert.equal(passObstacles(255).length, ARENA_OBSTACLES.length + MOUNTAIN_PASSES.length);
  assert.equal(ARENA_OBSTACLES.length, 56);
});

test('slow and fast snapshots replace the entire ridge pattern, including missed edits and a full repair', () => {
  const players = [{ id: 0, team: 0, heroIdx: 6 }, { id: 1, team: 1, heroIdx: beast('stone') }];
  const host = new SimulationWorld(), guest = new SimulationWorld();
  host.startMultiplayer({ players, localPlayerId: 0 });
  guest.startMultiplayer({ players, localPlayerId: 1 });
  const sync = new GuestSyncState();
  let tick = 0;
  for (const includeSlow of [false, true]) for (const mask of [0x41, 0x82, 0xff, 0]) {
    setOpenPasses(host, mask);
    const sharedCtx = prepareBroadcastContext(host, { includeSlow });
    const world = encodeWorldSnapshot(host, { includeSlow, sharedCtx }, 1);
    assert.equal(world.openPasses, mask);
    const state = decodeStateBin(encodeStateBin({ meta: { round: 1, tick: ++tick }, world }, { includeSlow })).world;
    assert.ok(validWorld(state));
    for (const value of [-1, 256, .1, '2']) assert.ok(!validWorld({ ...world, openPasses: value }));
    sync.applyWorldToSimulation(guest, state, { localId: 1, dt: .05 });
    assert.equal(guest.openPasses, mask);
    assert.deepEqual(guest.obstacles, host.obstacles);
    assert.deepEqual(sceneForTeam(guest, 1).obstacles, passObstacles(mirrorPasses(mask)));
  }
  setOpenPasses(host, 1);
  host.startSolo({ heroIdx: 4, team: 0 });
  assert.equal(host.openPasses, 0);
  assert.equal(host.obstacles, ARENA_OBSTACLES);
});

test('projectiles and thrown lane stones recheck a collapsing or rebuilt wall during flight', () => {
  for (const stone of [true, false]) for (const opening of [true, false]) {
    const { w, pass, pilot } = ridge('stone');
    const angle = Math.atan2(pass.dx, -pass.dy);
    w.neutrals = [];
    const shot = { ...acrossPass(pass, -180), dirX: Math.cos(angle), dirY: Math.sin(angle), angle,
      owner: pilot.id, ownerTeam: 0, speed: 500, radius: 11, dist: 0, maxRange: 392 };
    w.barrageArrows.push(shot);
    function travel(dt) {
      if (stone) return !!advanceLaneStone(w, shot, dt);
      stepBarrageArrows(w, dt);
      return !w.barrageArrows.includes(shot);
    }
    setOpenPasses(w, opening ? 0 : pass.bit);
    assert.equal(travel(.1), false);
    setOpenPasses(w, opening ? pass.bit : 0);
    assert.equal(travel(.4), !opening);
    assert.equal(shot.hitsWall, !opening);
    assert.ok(opening ? passSide(pass, shot) > 64 : passSide(pass, shot) < -30);
  }
});

test('bots physically cross an open pass during a retreat but skirt the same ridge after repair', () => {
  for (const pass of MOUNTAIN_PASSES.slice(4)) for (const open of [true, false]) {
    const team = pass.slot % 2;
    const w = new SimulationWorld(() => .38);
    w.startSolo({ team: 1 - team, heroIdx: 1, coreMod: 0 });
    const side = Math.sign(passSide(pass, ARENA_FOUNTAINS[team]));
    const u = createMech({ id: 'runner', team, heroIdx: 4, ...acrossPass(pass, -side * 120),
      angle: Math.atan2(side * pass.dx, -side * pass.dy) });
    Object.assign(u, { hp: u.maxHp * .21, combatDelay: 8, recoverCd: 90 });
    const player = w.getLocalMech();
    Object.assign(player, { x: 201, y: 104 });
    Object.assign(w, { mechs: [player, u], structures: [], neutrals: [], minions: [] });
    setOpenPasses(w, pass.bit);
    w.ai.decideForMech(w, u);
    if (!open) setOpenPasses(w, 0);
    let closest = Infinity;
    for (let i = 0; i < 130; i++) {
      later(w, 1);
      closest = Math.min(closest, Math.hypot(u.x - pass.x, u.y - pass.y));
    }
    assert.ok(open ? closest < 43 && passSide(pass, u) * side > 52 : closest >= 48, pass.slot + '/' + open);
  }
});

test('the drum and stag bots can make their own shortcut on an urgent defence order', () => {
  for (const pass of MOUNTAIN_PASSES) for (const skill of ['pulse', 'flood']) {
    const { w } = ridge('stone', pass.slot % 2);
    Object.assign(w.getLocalMech(), { x: 1800, y: 1800 });
    w.neutrals = [];
    const angle = Math.atan2(pass.dx, -pass.dy);
    const u = createMech({ id: 'defender', team: pass.slot % 2, heroIdx: beast(skill), ...acrossPass(pass, -171), angle });
    Object.assign(u, { skillCooldowns: [0, 0, 0], abilityCooldown: 0 });
    w.mechs.push(u);
    const target = { ...acrossPass(pass, 215), kind: 'defend_tower' };
    // Fix only the order. Navigation, the choice of skill, aim, windup,
    // application, ordinary collisions and the subsequent steps are live.
    w.ai._selectStrategicTarget = (world, unit) => {
      const route = findNavNextWaypoint(unit.x, unit.y, target.x, target.y, world.obstacles);
      return { target, desiredAngle: route.angle, blockedByWall: route.blockedByWall, wallDist: route.wallDist,
        nearestOppDist: Infinity, nearestOpp: null, reason: '回防' };
    };
    let frames = 0;
    while (frames++ < 190 && passSide(pass, u) < 68) later(w, 1);
    assert.equal(w.openPasses, pass.bit, skill + pass.slot);
    assert.ok(frames < 190 && Math.hypot(u.x - pass.x, u.y - pass.y) < 103, skill + pass.slot);
  }
});

// A real lane wave keeps firing at the gate. Neither the selected
// defence order, the aim, nor the route is supplied by the test.
function pressuredGate(team, skill, gap, time, offset = 0) {
  const w = new SimulationWorld({ random: createMulberry32(99) });
  w.startSolo({ rosterSeed: 16, team: skill === 'pulse' ? team : 1 - team, heroIdx: 7 });
  const pass = MOUNTAIN_PASSES[team ? 3 : 0];
  const gate = w.structures.find(s => s.team === team && s.lane === 'top' && s.role === 'outer');
  const guard = w.mechs.find(m => m.ownSkill === skill && m.team === team);
  const start = acrossPass(pass, -Math.sign(passSide(pass, gate)) * gap, offset);
  const angle = Math.atan2(pass.y - start.y, pass.x - start.x);
  Object.assign(guard, start, { angle, targetAngle: angle, skillCooldowns: [0, 0, 0], abilityCooldown: 0, spawnProtectTimer: 0 });
  Object.assign(w, { simTime: time, nextWave: time + 10, wave: 3 });
  updateMatchWeather(w.weather, time);
  updateStructureCue(gate, true);
  deployFormation(w, 1 - team, laneProjection(gate, gate.lane, 1 - team).along - 65, gate.lane);
  return { w, pass, gate, guard };
}

test('[slow] both gate guards take the new route despite stones aimed at the gate', () => {
  for (const team of [0, 1]) for (const skill of ['pulse', 'flood']) {
    const { w, pass, gate, guard } = pressuredGate(team, skill, 330, 41);
    const order = w.ai.decideForMech(w, guard);
    assert.equal(order.target.kind, 'defend_tower');
    assert.equal(order.throttle, 1);
    later(w, 45);
    assert.ok(Math.hypot(guard.x - pass.x, guard.y - pass.y) < 228);
    assert.equal(w.openPasses, 0);
    assert.equal(guard.skillCooldowns[2], 0);
    later(w, 115);
    assert.equal(w.openPasses, pass.bit);
    assert.ok(Math.hypot(guard.x - gate.x, guard.y - gate.y) < 175);
    assert.equal(guard.skillCooldowns[1] > 0, skill === 'pulse');
  }
});

test('[slow] a stag saves its spring on the wet approach and both casts if a dry detour is quicker', () => {
  for (const team of [0, 1]) {
    for (const time of [57, 96]) {
      const { w, guard, pass } = pressuredGate(team, 'flood', 280, time);
      const wet = time === 57;
      // The last drops of rain are not needed here. The side channel
      // beneath the wall stays full well beyond the impact.
      assert.equal(w.weather.rain > .25, wet);
      const lip = acrossPass(pass, Math.sign(passSide(pass, guard)) * (pass.wall.r + HEAD_R));
      assert.equal(isOnWater(w, lip), wet);
      const order = w.ai.decideForMech(w, guard);
      assert.equal(order.target.kind, 'defend_tower');
      assert.equal(!!order.phase, wet);
      assert.equal(!!order.skill2, !wet);
      later(w, 104);
      assert.equal(w.openPasses, pass.bit);
      assert.equal(guard.skillCooldowns[1] > 0, !wet);
      assert.ok(guard.skillCooldowns[2] > 0);
    }
    const dry = pressuredGate(team, 'flood', 220, 96, -72);
    later(dry.w, 165);
    assert.equal(dry.w.openPasses, 0);
    assert.equal(dry.guard.skillCooldowns[1] + dry.guard.skillCooldowns[2], 0);
    assert.ok(Math.hypot(dry.guard.x - dry.gate.x, dry.guard.y - dry.gate.y) < 175);
  }
});

test('on high ground a stag anticipates the end of rain before risking the wave', () => {
  for (const team of [0, 1]) for (const time of [45, 57]) {
    const { w, guard } = pressuredGate(team, 'flood', 280, time);
    const pass = MOUNTAIN_PASSES[4 + team];
    Object.assign(guard, acrossPass(pass, 280));
    const target = { ...acrossPass(pass, -215), kind: 'defend_tower' };
    assert.ok(w.weather.rain > .25);
    assert.ok(!isOnWater(w, acrossPass(pass, pass.wall.r + HEAD_R)));
    const order = openShortcut(w, guard, { target, blockedByWall: true, nearestOppDist: Infinity }, createThreatScratch());
    if (time === 57) assert.ok(order.skill2 && !order.phase);
    else assert.ok(order.phase && !order.skill2);
  }
});

test('[slow] a healthy guard between waves can scout the lair through a new pass and commits beyond the opening', () => {
  for (const team of [0, 1]) for (const skill of ['pulse', 'flood']) {
    const w = new SimulationWorld({ random: createMulberry32(99) });
    w.startSolo({ rosterSeed: 16, team: skill === 'pulse' ? team : 1 - team, heroIdx: 7 });
    const pass = MOUNTAIN_PASSES[team ? 3 : 0];
    const gate = w.structures.find(s => s.team === team && s.lane === 'top' && s.role === 'outer');
    const guard = w.mechs.find(m => m.ownSkill === skill && m.team === team);
    const start = acrossPass(pass, Math.sign(passSide(pass, gate)) * 280, 30);
    const angle = Math.atan2(pass.y - start.y, pass.x - start.x);
    Object.assign(guard, start, { angle, targetAngle: angle, skillCooldowns: [0, 0, 0], abilityCooldown: 0, spawnProtectTimer: 0 });
    Object.assign(w, { simTime: 114, nextWave: 129, wave: 4 });
    updateMatchWeather(w.weather, w.simTime);
    const boss = w.neutrals.find(m => m.kind === 'tyrant');
    Object.assign(boss, { alive: true, hp: boss.maxHp, respawnTimer: 0 });
    const threats = createThreatScratch();
    const travel = { target: { kind: 'siege_turret', structObj: gate }, nearestOppDist: Infinity, lanePressure: true };
    assert.equal(openShortcut(w, guard, travel, threats), undefined);
    later(w, 180);
    assert.equal(w.openPasses, pass.bit);
    assert.ok(passSide(pass, start) * passSide(pass, guard) < 0);
    assert.equal(w.ai.decideForMech(w, guard).target.kind, 'neutral_boss');
  }
});

test('only a safe approach and exit permit a shortcut, with no control of player skills', () => {
  const { w, pass, gate, guard } = pressuredGate(0, 'pulse', 220, 41);
  const side = Math.sign(passSide(pass, guard));
  const threats = createThreatScratch();
  const action = () => openShortcut(w, guard, { target: { x: gate.x, y: gate.y, kind: 'defend_tower' },
    blockedByWall: true, nearestOppDist: Infinity }, threats);
  const a = acrossPass(pass, side * 110, -150), b = acrossPass(pass, side * 110, 150);
  threats.arrows.push({ ...a, nx2: b.x, ny2: b.y, r: 26 });
  assert.equal(action(), undefined);
  threats.arrows.length = 0;
  threats.mineZones.push({ ...acrossPass(pass, -side * 102), r: 35 });
  assert.equal(action(), undefined);
  threats.mineZones.length = 0;
  w.structures.push({ ...a, team: 1, attackRange: 130 });
  assert.equal(action(), undefined);
  w.structures.pop();
  assert.ok(action()?.skill2);
  guard.kind = 'local';
  assert.equal(action(), undefined);
});

test('a retreating bird closes behind a visible pursuer but leaves a way back for the last ally', () => {
  for (const pass of MOUNTAIN_PASSES.slice(4, 6)) for (const ally of [false, true]) {
    const team = pass.slot % 2;
    const w = new SimulationWorld(() => .38);
    w.startSolo({ team: 1 - team, heroIdx: 1, coreMod: 0 });
    const side = Math.sign(passSide(pass, ARENA_FOUNTAINS[team]));
    const u = createMech({ id: 'bird', team, heroIdx: beast('stone'), ...acrossPass(pass, side * 95) });
    Object.assign(u, { hp: u.maxHp * .21, combatDelay: 8, recoverCd: 90, skillCooldowns: [0, 0, 0] });
    const foe = w.getLocalMech();
    Object.assign(foe, acrossPass(pass, -side * 155), { spawnProtectTimer: 0 });
    Object.assign(w, { mechs: [foe, u], structures: [], neutrals: [], minions: [] });
    if (ally) w.mechs.push(createMech({ id: 'ally', team, heroIdx: 3, ...acrossPass(pass, -side * 253) }));
    setOpenPasses(w, pass.bit);
    const order = w.ai.decideForMech(w, u);
    assert.equal(order.target.kind, 'fountain');
    assert.equal(order.throttle, 1);
    assert.equal(order.skill1, !ally);
    later(w, 30);
    assert.equal(w.openPasses, ally ? pass.bit : 0);
  }
});

test('[slow] a teammate already rotating to the mid high gate re-routes after a player breaks the actual wall', () => {
  for (const pass of MOUNTAIN_PASSES.slice(4)) for (const open of [false, true]) {
    const team = pass.slot % 2;
    const w = new SimulationWorld({ random: createMulberry32(73) });
    w.startSolo({ rosterSeed: 16, team, heroIdx: beast('flood') });
    const pilot = w.getLocalMech();
    const ally = w.mechs.find(b => b.kind === 'bot' && b.team === team && b.role === 'mage');
    const mid = w.structures.filter(b => b.team === team && b.lane === 'mid');
    // The two inland seams lead to the high gate. Both forward gates
    // have fallen and a real enemy file is already on the high road.
    const gate = mid.find(b => b.role === 'high');
    const side = -Math.sign(passSide(pass, gate));
    const angle = Math.atan2(-side * pass.dx, side * pass.dy);
    const ready = { angle, targetAngle: angle, abilityCooldown: 0, spawnProtectTimer: 0 };
    Object.assign(pilot, ready, acrossPass(pass, side * 206, pass.slot < 6 ? 105 : -105), { skillCooldowns: [0, 0, 0] });
    Object.assign(ally, ready, acrossPass(pass, side * 150, -80), { skillCooldowns: [0, 0, 0] });
    assert.ok(!lineBlockedByWalls(ally.x, ally.y, ally.x, ally.y, w.obstacles, HEAD_R));
    assert.ok(lineBlockedByWalls(ally.x, ally.y, gate.x, gate.y, w.obstacles, HEAD_R));
    for (const entry of mid) if (entry !== gate) Object.assign(entry, { hp: 0, destroyed: true, combatDelay: 1 });
    Object.assign(w, { simTime: 41, nextWave: 51, wave: 3 });
    updateMatchWeather(w.weather, w.simTime);
    updateStructureCue(gate, true);
    deployFormation(w, 1 - team, laneProjection(gate, 'mid', 1 - team).along - 68, 'mid');
    assert.equal(w.ai.decideForMech(w, ally).target.kind, 'defend_tower');
    if (open) assert.ok(activateHeroSkill(w, pilot, 2, Math.atan2(pass.y - pilot.y, pass.x - pilot.x)));
    let nearest = Infinity;
    for (let frame = 0; frame < 230; frame++) {
      later(w, 1);
      nearest = Math.min(nearest, Math.hypot(ally.x - pass.x, ally.y - pass.y));
    }
    assert.equal(w.openPasses, open ? pass.bit : 0);
    assert.equal(nearest < 49, open);
    assert.equal(Math.hypot(ally.x - gate.x, ally.y - gate.y) < 175, open);
  }
});
