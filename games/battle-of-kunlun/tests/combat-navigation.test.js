import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ARENA_BUSHES,
  ARENA_OBSTACLES,
  CANVAS_H,
  CANVAS_W,
  COMBAT_DEPTH_CONFIG,
  HEAD_R,
  HERO_ROSTER,
  TEAM_BLUE,
  TEAM_RED,
  TURRET_HEAT_CONFIG,
  WORLD_H,
  WORLD_W,
} from '../js/core/constants.js';
import { lineBlockedByWalls, segmentIntersectsCapsule, solveBallisticIntercept } from '../js/core/math.js';
import { evalPointPenalty, pickBestAngle } from '../js/engine/ai-steering.js';
import { createThreatScratch } from '../js/engine/ai-perception.js';
import { findNavNextWaypoint, getNavGraph } from '../js/core/nav-graph.js';
import { getMechLength } from '../js/engine/unit.js';
import { SimulationWorld } from '../js/engine/world.js';
import { getTeamBase, getTeamTurret, stepStructuresAndNeutrals } from '../js/engine/objectives.js';
import { grantKillRewards } from '../js/engine/combat.js';
import { getBasicAttackConfig, performBasicAttack } from '../js/engine/basic-attack.js';
import { deployFormation } from '../js/engine/minions.js';
import { laneLength } from '../js/core/lanes.js';
import { structureSight } from '../js/core/team-sight.js';
import { clearStructureShot } from '../js/core/siege.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { stepDecoys } from '../js/engine/hazards.js';
import { stepWorldVFX } from '../js/engine/world-events.js';
import { drawStatusPanel, layoutStatusPanel } from '../js/render/overlay.js';
import { SoundEngine } from '../js/audio/sound-engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

function getWallCrossPair(obs, offsetFromSurface = 42) {
  const x1 = obs.x1 ?? obs.x;
  const y1 = obs.y1 ?? obs.y;
  const x2 = obs.x2 ?? x1;
  const y2 = obs.y2 ?? y1;
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const nx = len > 1e-3 ? -dy / len : 0;
  const ny = len > 1e-3 ? dx / len : 1;
  const dist = (obs.r || 28) + offsetFromSurface;
  return {
    mx,
    my,
    nx,
    ny,
    ax: mx - nx * dist,
    ay: my - ny * dist,
    bx: mx + nx * dist,
    by: my + ny * dist,
  };
}

test('solveBallisticIntercept guards stationary/invalid speeds and leads moving targets', () => {
  const stationary = solveBallisticIntercept(100, 100, 400, 100, 0, 0, 900);
  assert.equal(stationary.t, 0);
  assert.equal(stationary.x, 400);
  assert.equal(stationary.y, 100);
  assert.ok(Math.abs(stationary.angle) < 1e-6);

  const zeroProj = solveBallisticIntercept(100, 100, 400, 100, 0, 260, 0);
  assert.equal(zeroProj.t, 0);
  assert.equal(zeroProj.y, 100);

  const slowTarget = solveBallisticIntercept(100, 100, 400, 100, 2, 2, 900);
  assert.equal(slowTarget.t, 0);
  assert.equal(slowTarget.x, 400);

  const lead = solveBallisticIntercept(100, 100, 400, 100, 0, 300, 900, 0.55);
  assert.ok(lead.t > 0 && lead.t <= 0.55, `lead time ${lead.t} should stay within clamp`);
  assert.ok(Math.abs(lead.x - 400) < 1e-3);
  assert.ok(lead.y > 100, 'lead point should advance along +y velocity');
  assert.ok(lead.angle > 0, 'lead angle should turn positive toward +y motion');
  const distTraveled = Math.hypot(lead.x - 100, lead.y - 100);
  assert.ok(Math.abs(distTraveled - 900 * lead.t) < 1e-2, 'intercept geometry must satisfy d = v * t');

  const clamped = solveBallisticIntercept(0, 0, 1200, 0, 0, 200, 300, 0.4);
  assert.ok(clamped.t <= 0.4001, 'lead time must respect maxLeadSec');
});

test('nav-graph routes cleanly around capsule walls and multi-wall corridors', () => {
  const graph = getNavGraph(ARENA_OBSTACLES, HEAD_R + 6);
  assert.ok(graph.nodes.length >= 20, 'visibility graph should index wall corner waypoints');

  const clear = findNavNextWaypoint(420, 420, 560, 420, ARENA_OBSTACLES, HEAD_R + 6);
  assert.equal(clear.blockedByWall, false);
  assert.equal(clear.x, 560);
  assert.equal(clear.y, 420);

  const obs = ARENA_OBSTACLES.find((o) => o.kind !== 'core') || ARENA_OBSTACLES[0];
  const pair = getWallCrossPair(obs, 48);
  assert.equal(lineBlockedByWalls(pair.ax, pair.ay, pair.bx, pair.by, ARENA_OBSTACLES, HEAD_R + 4), true);

  const detour = findNavNextWaypoint(pair.ax, pair.ay, pair.bx, pair.by, ARENA_OBSTACLES, HEAD_R + 6);
  assert.equal(detour.blockedByWall, true);
  assert.equal(Number.isFinite(detour.angle), true);
  assert.equal(
    lineBlockedByWalls(pair.ax, pair.ay, detour.x, detour.y, ARENA_OBSTACLES, HEAD_R),
    false,
    'nav-graph detour leg must have clear line-of-sight around obstacle'
  );

  // Across top/mid obstacle walls where direct sight is blocked
  const farRoute = findNavNextWaypoint(347, 1100, 2450, 1600, ARENA_OBSTACLES, HEAD_R + 6);
  assert.equal(Number.isFinite(farRoute.angle), true);
  assert.equal(farRoute.viaGraph, true);
  assert.equal(
    lineBlockedByWalls(347, 1100, farRoute.x, farRoute.y, ARENA_OBSTACLES, HEAD_R),
    false,
    'long cross-map detour must produce valid clear first leg'
  );
});

test('[slow] follow and AI both turn the corner on the way from a recessed wall to the opposing jade', () => {
  // Test a long crossing, a start just inside the margin of the
  // recessed wall, and an angled approach from the lower jungle.
  for (const [x, y] of [[1615, 2482], [725, 1346], [2000, 2530]]) {
    for (const team of [TEAM_BLUE, TEAM_RED]) for (const aiEnabled of [false, true]) {
      const w = new SimulationWorld();
      const me = w.startSolo({ heroIdx: 17, team, aiEnabled, assist: true });
      w.practice = { scene: 'siege' };
      w.mechs = [me];
      w.neutrals = [];
      w.minions = [];
      w.nextWave = Infinity;
      for (const s of w.structures) if (s.kind === 'turret') Object.assign(s, { destroyed: true, hp: 0 });
      const jade = getTeamBase(w, 1 - team);
      Object.assign(me, { x: team ? WORLD_W - x : x, y: team ? WORLD_H - y : y, spawnProtectTimer: 0 });
      me.angle = me.targetAngle = Math.atan2(jade.y - me.y, jade.x - me.x);
      assert.ok(!lineBlockedByWalls(me.x, me.y, me.x, me.y, w.obstacles, HEAD_R));
      if (!aiEnabled) w.toggleFollow();
      const gap = () => Math.hypot(me.x - jade.x, me.y - jade.y);
      for (let frame = 0; frame < 24 * 17 && gap() > 355; frame++) {
        const { x: beforeX, y: beforeY } = me;
        w.simulate(1 / 24);
        assert.equal(lineBlockedByWalls(beforeX, beforeY, me.x, me.y, w.obstacles, HEAD_R - .5), false);
      }
      assert.equal(w.mechs.length, 1);
      assert.ok(gap() <= 355, [x, y, team, aiEnabled, gap()].join(' / '));
    }
  }
});

test('the mountain prefilter keeps grazing, crossing and stationary rays in both directions', () => {
  for (const [a, b] of [[0, 100], [100, 0]]) {
    assert.equal(segmentIntersectsCapsule(30, 20, 200, 20, a, 0, b, 0, 20), true);
    assert.equal(segmentIntersectsCapsule(30, 20.001, 200, 20.001, a, 0, b, 0, 20), false);
    assert.equal(segmentIntersectsCapsule(120, 0, 120, 0, a, 0, b, 0, 20), true);
    assert.equal(segmentIntersectsCapsule(121, 0, 121, 0, a, 0, b, 0, 20), false);
    assert.equal(segmentIntersectsCapsule(0, 100, 100, 0, a, a, b, b, 1), true);
  }
});

test('nearby sight, projectile and route rays agree with a full sweep at every mountain', () => {
  const all = [...ARENA_OBSTACLES];
  const check = (x1, y1, x2, y2, pad) => {
    const expected = lineBlockedByWalls(x1, y1, x2, y2, all, pad);
    assert.equal(lineBlockedByWalls(x1, y1, x2, y2, ARENA_OBSTACLES, pad), expected);
    assert.equal(lineBlockedByWalls(x2, y2, x1, y1, ARENA_OBSTACLES, pad), expected);
  };
  for (const wall of all) {
    for (const pad of [0, 7, HEAD_R + 6, 106]) {
      const x = wall.x1 - wall.r - pad;
      for (const span of [0, 160, 310, 360 - pad, 514]) {
        for (const delta of [-.1, 0, .1]) {
          check(x + delta, wall.y1 - span, x + delta, wall.y1 + span, pad);
          check(wall.x - span, wall.y - span, wall.x + span, wall.y + span, pad);
        }
      }
    }
  }
});

test('nearby wall sampling matches the full map for every steering direction and distance', () => {
  const hazards = createThreatScratch();
  const scratch = {}, angles = [];
  for (const { x1, y1, x2, y2 } of ARENA_OBSTACLES) {
    for (const [hx, hy] of [[x1, y1 - 280], [x2 + 171, y2 + 19], [x1 - 59, y1 + 31]]) {
      pickBestAngle(hx, hy, 0, 1.2, WORLD_W, WORLD_H, false, hazards, angles, scratch);
      assert.ok(scratch.walls.length < ARENA_OBSTACLES.length);
      for (const a of angles) for (const [step, distance] of [52, 118, 195].entries()) {
        const x = hx + Math.cos(a) * distance, y = hy + Math.sin(a) * distance;
        const full = {}, local = {};
        evalPointPenalty(x, y, step, WORLD_W, WORLD_H, false, hazards, full);
        evalPointPenalty(x, y, step, WORLD_W, WORLD_H, false, hazards, local, scratch.walls);
        assert.deepEqual(local, full);
      }
    }
  }
});

test('basic attacks honor lineBlockedByWalls for non-wallPierce vs wallPierce heroes', () => {
  const obs = ARENA_OBSTACLES.find((o) => o.kind !== 'core') || ARENA_OBSTACLES[0];
  const pair = getWallCrossPair(obs, 38);
  assert.equal(lineBlockedByWalls(pair.ax, pair.ay, pair.bx, pair.by, ARENA_OBSTACLES, 2), true);
  const aimAngle = Math.atan2(pair.by - pair.ay, pair.bx - pair.ax);

  // 1) Melee warrior without basicWallPierce cannot cleave through capsule wall
  assert.equal(HERO_ROSTER[2].basicWallPierce, false);
  const meleeWorld = new SimulationWorld();
  meleeWorld.startSolo({ heroIdx: 2, team: TEAM_BLUE, aiEnabled: false });
  const meleeCaster = meleeWorld.getLocalMech();
  const meleeEnemy = meleeWorld.mechs.find((s) => s.team === TEAM_RED);
  meleeWorld.mechs = [meleeCaster, meleeEnemy];
  meleeWorld.structures = [];
  meleeWorld.neutrals = [];
  meleeCaster.x = pair.ax;
  meleeCaster.y = pair.ay;
  meleeCaster.attackCd = 0;
  meleeEnemy.x = pair.bx;
  meleeEnemy.y = pair.by;
  meleeEnemy.shieldTimer = 0;
  meleeEnemy.shieldCharges = 0;
  meleeEnemy.spawnProtectTimer = 0;
  const meleeHpBefore = meleeEnemy.hp;
  performBasicAttack(meleeWorld, meleeCaster, aimAngle);
  assert.equal(meleeEnemy.hp, meleeHpBefore, 'melee arc must be blocked by intervening wall');

  // A scale or a hooked feather hits stone. Fire can fly across wall
  assert.equal(HERO_ROSTER[8].basicWallPierce, false);
  const blockedWorld = new SimulationWorld();
  blockedWorld.startSolo({ heroIdx: 8, team: TEAM_BLUE, aiEnabled: false });
  const bowCaster = blockedWorld.getLocalMech();
  const bowEnemy = blockedWorld.mechs.find((s) => s.team === TEAM_RED);
  blockedWorld.mechs = [bowCaster, bowEnemy];
  blockedWorld.structures = [];
  blockedWorld.neutrals = [];
  bowCaster.x = pair.ax;
  bowCaster.y = pair.ay;
  bowCaster.attackCd = 0;
  bowEnemy.x = pair.bx;
  bowEnemy.y = pair.by;
  bowEnemy.shieldTimer = 0;
  bowEnemy.shieldCharges = 0;
  bowEnemy.spawnProtectTimer = 0;
  const bowHpBefore = bowEnemy.hp;
  performBasicAttack(blockedWorld, bowCaster, aimAngle);
  stepBarrageArrows(blockedWorld, 0.25);
  assert.equal(bowEnemy.hp, bowHpBefore, 'non-wallPierce ranged attack stops at wall');

  assert.equal(HERO_ROSTER[1].basicWallPierce, false);
  assert.equal(HERO_ROSTER[5].basicWallPierce, true);
  const pierceWorld = new SimulationWorld();
  pierceWorld.startSolo({ heroIdx: 5, team: TEAM_BLUE, aiEnabled: false });
  const fireCaster = pierceWorld.getLocalMech();
  const fireEnemy = pierceWorld.mechs.find((s) => s.team === TEAM_RED);
  pierceWorld.mechs = [fireCaster, fireEnemy];
  pierceWorld.structures = [];
  pierceWorld.neutrals = [];
  fireCaster.x = pair.ax;
  fireCaster.y = pair.ay;
  fireCaster.attackCd = 0;
  fireEnemy.x = pair.bx;
  fireEnemy.y = pair.by;
  fireEnemy.shieldTimer = 0;
  fireEnemy.shieldCharges = 0;
  fireEnemy.spawnProtectTimer = 0;
  const fireHpBefore = fireEnemy.hp;
  performBasicAttack(pierceWorld, fireCaster, aimAngle);
  stepBarrageArrows(pierceWorld, 0.25);
  assert.ok(fireEnemy.hp < fireHpBefore, 'wallPierce ranged basic attack pierces capsule wall');
});

test('turret champion-aggro priority, 3-stack laser heat ramp-up, and decay reset', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 2, team: TEAM_BLUE, aiEnabled: false });
  const local = world.getLocalMech();
  const allyDummy = world.mechs.find((s) => s.team === TEAM_BLUE && s !== local);
  assert.ok(allyDummy);
  const redTurret = getTeamTurret(world, TEAM_RED);
  assert.ok(redTurret);
  world.mechs = [local, allyDummy];
  world.nextWave = Infinity; // Isolate consecutive tower hits from lane damage.
  world.neutrals = [];

  const atkRange = redTurret.attackRange || 270;
  const lockDistCloser = Math.min(140, atkRange * 0.5);
  const lockDistFarther = Math.min(220, atkRange * 0.8);

  // Closer Blue ally did NOT hit any Red hero; farther local hero recently hit a Red hero under turret -> turret locks local
  allyDummy.x = redTurret.x - lockDistCloser;
  allyDummy.y = redTurret.y;
  allyDummy.lastHeroDmgTime = -99;

  world.simTime = 10;
  local.x = redTurret.x - lockDistFarther;
  local.y = redTurret.y;
  local.lastHeroDmgTime = world.simTime;
  local.lastHeroDmgVictimTeam = TEAM_RED;
  local.lastHeroDmgX = redTurret.x - 80;
  local.lastHeroDmgY = redTurret.y;
  local.shieldTimer = 0;
  local.shieldCharges = 0;
  local.spawnProtectTimer = 0;

  stepStructuresAndNeutrals(world, 0.05);
  assert.equal(redTurret.lockedTargetId, local.id, 'turret should switch priority to champion-aggro attacker');

  // Reset turret cooldown/heat cleanly and measure 4 consecutive turret laser hits (0 -> 1 -> 2 -> 3 heat stacks)
  world.mechs = [local];
  redTurret.atkCd = 0;
  redTurret.targetHeatStacks = 0;
  redTurret.heatResetTimer = 0;
  redTurret.lastTargetId = null;
  local.hp = local.maxHp;

  const shotDamages = [];
  let prevHp = local.hp;
  for (let i = 0; i < 200 && shotDamages.length < 4; i++) {
    world.simTime += 0.05;
    local.lastHeroDmgTime = world.simTime;
    stepStructuresAndNeutrals(world, 0.05);
    if (local.hp < prevHp) {
      shotDamages.push(prevHp - local.hp);
      prevHp = local.hp;
    }
  }
  assert.equal(shotDamages.length, 4, `expected 4 consecutive turret shots, got ${shotDamages.length}`);
  assert.ok(shotDamages[1] > shotDamages[0], `stack 1 (${shotDamages[1]}) must hit harder than stack 0 (${shotDamages[0]})`);
  assert.ok(shotDamages[2] > shotDamages[1], `stack 2 (${shotDamages[2]}) must hit harder than stack 1 (${shotDamages[1]})`);
  assert.ok(shotDamages[3] > shotDamages[2], `stack 3 (${shotDamages[3]}) must hit harder than stack 2 (${shotDamages[2]})`);
  assert.equal(redTurret.targetHeatStacks, TURRET_HEAT_CONFIG.maxStacks);

  // Move target out of range beyond resetSec -> heat stacks & lock reset cleanly
  local.x = 360;
  local.y = 2440;
  const resetTicks = Math.ceil((TURRET_HEAT_CONFIG.resetSec + 0.6) / 0.1);
  for (let i = 0; i < resetTicks; i++) {
    stepStructuresAndNeutrals(world, 0.1);
  }
  assert.equal(redTurret.targetHeatStacks, 0, 'turret heat stacks must reset after target exits range');
  assert.equal(redTurret.lockedTargetId, null, 'turret lock must clear when target exits range');
});

test('Spellblade empower, Bush Ambush haste/bonus, and Shutdown Bounty mechanics', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: TEAM_BLUE, aiEnabled: false });
  const local = world.getLocalMech();
  const enemy = world.mechs.find((s) => s.team === TEAM_RED);
  world.mechs = [local, enemy];
  world.structures = [];
  world.neutrals = [];
  enemy.shieldTimer = 0;
  enemy.shieldCharges = 0;
  enemy.spawnProtectTimer = 0;
  enemy.recentDamageTimer = 0;
  enemy.recentHits = 0;
  enemy.hp = enemy.maxHp;

  // Baseline basic attack outside bush without spellblade (combo reset to 0)
  local.x = 1400;
  local.y = 1400;
  enemy.x = 1560;
  enemy.y = 1400;
  local.attackCd = 0;
  local.attackCombo = 0;
  local.spellbladeTimer = 0;
  const hp0 = enemy.hp;
  assert.equal(performBasicAttack(world, local, 0), true);
  stepBarrageArrows(world, 0.4);
  const baseDmg = hp0 - enemy.hp;
  assert.ok(baseDmg > 0, 'baseline ranged basic attack should hit enemy');

  // Cast Q away from enemy to prime Spellblade
  assert.equal(world.requestSkill(local, 0, Math.PI), true);
  assert.ok(local.spellbladeTimer > 0, 'Q skill cast primes Spellblade timer');
  const eventsAfterCast = world.drainEvents();
  assert.equal(eventsAfterCast.soundEvents.some((e) => e.type === 'spellblade'), true);

  // Move into ARENA_BUSHES[0] and trigger Bush Ambush + Spellblade empowered attack
  const bush = ARENA_BUSHES[0];
  local.x = bush.x;
  local.y = bush.y;
  enemy.x = bush.x + 260;
  enemy.y = bush.y;
  enemy.recentDamageTimer = 0;
  enemy.recentHits = 0;
  const hp1 = enemy.maxHp;
  enemy.hp = hp1;
  local.attackCd = 0;
  local.attackCombo = 0;
  local.combatDelay = 0;
  local.hasteTimer = 0;
  world.barrageArrows = [];
  assert.equal(performBasicAttack(world, local, 0), true);
  assert.equal(local.spellbladeTimer, 0, 'Spellblade should be consumed on basic attack');
  assert.ok(local.hasteTimer >= COMBAT_DEPTH_CONFIG.ambushHasteDur - 0.01, 'Bush ambush grants haste burst');
  assert.equal(world.barrageArrows[0]?.spellblade, true);
  assert.equal(world.barrageArrows[0]?.ambush, true);
  stepBarrageArrows(world, 0.4);
  const boostedDmg = hp1 - enemy.hp;
  assert.ok(boostedDmg >= baseDmg * 1.32, `Spellblade+Ambush dmg (${boostedDmg}) should beat base (${baseDmg})`);

  // Shutdown Bounty when killing streak >= 3 enemy
  local.hp = local.maxHp - 40;
  local.skillCooldowns = [4, 4, 4];
  const lenBefore = getMechLength(local);
  enemy.streak = 4;
  world.drainEvents();
  grantKillRewards(world, local, enemy, 'attack', 4);
  assert.ok(getMechLength(local) >= lenBefore + 6, 'shutdown kill awards extra star energy');
  assert.ok(local.hp > local.maxHp - 40, 'shutdown kill restores HP');
  assert.ok(local.skillCooldowns[0] <= 2.6, 'shutdown kill refunds 1.5s cooldown');
  assert.ok(world.minimapPings.length >= 1, 'shutdown kill broadcasts minimap ping');
  const killEvents = world.drainEvents();
  assert.equal(killEvents.killFeedEvents[0]?.shutdown, 4, 'killFeedEvents records shutdown streak');
  assert.equal(killEvents.soundEvents.some((e) => e.type === 'shutdown'), true, 'shutdown kill emits shutdown sound');
});

test('holo-decoys pass smoothly through capsule walls without obstacle bounce', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 7, team: TEAM_BLUE, aiEnabled: false });
  const decoyHero = world.getLocalMech();
  const obs = ARENA_OBSTACLES.find((o) => o.kind !== 'core') || ARENA_OBSTACLES[0];
  const pair = getWallCrossPair(obs, 18);
  const angleToWall = Math.atan2(pair.by - pair.ay, pair.bx - pair.ax);

  decoyHero.x = pair.ax;
  decoyHero.y = pair.ay;
  decoyHero.angle = angleToWall;
  decoyHero.targetAngle = angleToWall;
  assert.equal(world.requestSkill(decoyHero, 0, angleToWall), true);
  assert.ok(world.decoys.length >= 1, 'hero 7 Q should spawn at least one holo-decoy');

  const decoy = world.decoys[0];
  decoy.x = pair.mx - pair.nx * ((obs.r || 28) + 8);
  decoy.y = pair.my - pair.ny * ((obs.r || 28) + 8);
  decoy.angle = angleToWall;
  decoy.speed = 420;
  decoy.life = 2.0;

  for (let i = 0; i < 6; i++) stepDecoys(world, 0.05);
  const signedSide = (decoy.x - pair.mx) * pair.nx + (decoy.y - pair.my) * pair.ny;
  assert.ok(signedSide > 0, `holo-decoy should cross wall center cleanly (signedSide=${signedSide})`);
});

test('second sunrise boss transition, no timed bonuses, and VFX decay', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: TEAM_BLUE, aiEnabled: false });
  assert.equal(world.overdrivePhaseActive, false);

  world.simTime = 35;
  world.simulate(0.05);
  assert.ok(world.neutrals.every(camp => !camp.dropTime));
  assert.ok(world.mechs.every(m => !m.redBuffTimer && !m.blueBuffTimer));

  world.simTime = COMBAT_DEPTH_CONFIG.overdrivePhaseSec - .05;
  world.simulate(0.1);
  assert.equal(world.overdrivePhaseActive, true, 'daylight threshold enables Overdrive phase');
  const bossPings = world.minimapPings.length;
  assert.ok(bossPings >= 2, 'Overdrive transition emits boss pings on minimap');

  const decalsBefore = world.groundDecals.length;
  world.addGroundDecal(1400, 1400, 42, 'scorch', '#f97316', 0.25);
  world.addMinimapPing(1400, 1400, '#f59e0b', 28, 0.5);
  world.pushCameraPunch(12, -8, 0.04);
  world.triggerHitStop(0.05);
  assert.equal(world.groundDecals.length, decalsBefore + 1);
  assert.equal(world.minimapPings.length, bossPings + 1);
  assert.ok(world._camPunchX > 0);
  assert.ok(world._hitStopTimer > 0);

  stepWorldVFX(world, 0.1);
  assert.equal(world._hitStopTimer, 0, 'hit-stop decays cleanly');
  assert.ok(Math.abs(world._camPunchX) < 12, 'camera punch decays exponentially');

  stepWorldVFX(world, 2.5);
  assert.equal(world.groundDecals.length, decalsBefore, 'expired ground decal prunes cleanly');
  assert.equal(world.minimapPings.length, 0, 'expired minimap pings prune cleanly');
});

test('respawn panel credits the killer even without a damage breakdown', () => {
  const fillTextCalls = [];
  const fakeCtx = {
    translate: () => {},
    scale: () => {},
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    arcTo: () => {},
    quadraticCurveTo: () => {},
    setLineDash: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    fill: () => {},
    stroke: () => {},
    measureText: () => ({ width: 120 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    fillText: (txt, x, y) => { fillTextCalls.push({ txt: String(txt), x, y }); },
  };

  const local = { dead: true, respawnTimer: 5.5, deathKillerName: '蛊雕', deathReason: '普攻击破' };
  const map = { x: 8, y: 7, w: 88, h: 88 };
  const panel = layoutStatusPanel({ effects: [] }, { state: 'playing' }, local, map, 280, 1);
  drawStatusPanel(fakeCtx, local, panel);

  assert.ok(fillTextCalls.length >= 2, 'respawn overlay draws heading and killer attribution');
  assert.equal(
    fillTextCalls.some((c) => c.txt.includes('蛊雕')),
    true,
    'respawn overlay includes killer attribution'
  );
  for (const c of fillTextCalls) {
    assert.ok(c.x > 0 && c.x < CANVAS_W, `draw x=${c.x} must stay inside CANVAS_W (${CANVAS_W})`);
    assert.ok(c.y > 0 && c.y < CANVAS_H, `draw y=${c.y} must stay inside CANVAS_H (${CANVAS_H})`);
  }

});

test('sound engine exposes playback status and HUD names level and experience', () => {
  assert.equal(typeof SoundEngine.prototype.isBGMPlaying, 'function');
  const hudCode = fs.readFileSync(path.join(GAME_ROOT, 'js', 'ui', 'hud.js'), 'utf8');
  assert.ok(hudCode.includes('<span>等级<small>灵印</small></span>') && hudCode.includes('<span>经验</span>'));
  assert.ok(hudCode.includes('<small>助疗</small>') && hudCode.includes('<small>总治疗</small>'));
  assert.equal(hudCode.includes('<span>长</span>'), false);
});

function flankAlarm(team) {
  const w = new SimulationWorld();
  w.startSolo({ heroIdx: 8, team, rosterSeed: 155, aiEnabled: true });
  const position = (x, y) => team ? { x: WORLD_W - x, y: WORLD_H - y } : { x, y };
  const defenders = w.mechs.filter(m => m.team === team);
  const scout = w.mechs.find(m => m.team !== team);
  w.mechs = [...defenders, scout];
  w.neutrals = [];
  w.minions = [];
  for (const m of w.mechs) Object.assign(m, { spawnProtectTimer: 0, ghostTimer: 0, shieldTimer: 0 });
  for (const [i, m] of defenders.entries()) Object.assign(m, position(WORLD_W / 2 + i * 90, WORLD_H / 2 - i * 90));
  const outer = getTeamTurret(w, team);
  Object.assign(outer, { hp: 0, destroyed: true });
  const inner = getTeamTurret(w, team);
  const high = w.structures.find(s => s.team === team && s.lane === 'mid' && s.role === 'high');
  const plan = m => w.ai.decideForMech(w, m).target;
  const guards = kind => defenders.filter(m => !m.dead && (m.kind === 'bot' || w.aiEnabled) &&
    plan(m)?.kind === kind);
  return { w, outer, inner, high, defenders, scout, position, plan, guards };
}

test('a scout on the far edge of an inner tower does not recall five heroes to a shielded jade', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const { w, inner, high, defenders, scout, position, plan, guards } = flankAlarm(team);
    Object.assign(scout, position(1230, 2370));
    assert.ok(w.hasSight(team, scout));
    assert.deepEqual(guards('defend_base'), []);
    inner.underAttackCd = 1;
    assert.deepEqual(guards('defend_base'), []);
    assert.deepEqual(guards('defend_tower'), [defenders[0]]);
    assert.equal(plan(defenders[0]).label, '回防中路');
    Object.assign(inner, { hp: 0, destroyed: true });
    assert.deepEqual(guards('defend_base'), []);
    Object.assign(scout, position(540, 3060));
    assert.deepEqual(guards('defend_base'), []);
    Object.assign(high, { hp: 0, destroyed: true });
    assert.deepEqual(guards('defend_base'), defenders.slice(0, 1));
    getTeamBase(w, team).underAttackCd = 1;
    assert.deepEqual(guards('defend_base'), defenders.slice(0, 2));
  }
});

test('the next tower draws one fit guard at the breach, then only for seen soldiers or an actual hit', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    for (const role of ['inner', 'high']) {
      const { w, outer, inner, high, defenders, plan, guards } = flankAlarm(team);
      const [prior, tower] = role === 'inner' ? [outer, inner] : [inner, high];
      Object.assign(prior, { hp: 0, destroyed: true });
      const atTower = (dx, dy) => {
        const sign = team ? -1 : 1;
        return { x: tower.x + dx * sign, y: tower.y + dy * sign };
      };
      const [player, next, reserve] = defenders;
      const sent = () => guards('defend_tower');
      prior.combatDelay = 5;
      assert.deepEqual(sent(), [player]);
      w.aiEnabled = false;
      assert.deepEqual(sent(), [next]);
      next.hp = next.maxHp * .15;
      assert.deepEqual(sent(), [reserve]);
      Object.assign(player, atTower(-78, 78));
      assert.deepEqual(sent(), []);
      player.dead = true;
      prior.combatDelay = 0;
      assert.deepEqual(sent(), []);
      const soldier = { ...atTower(168, -168), alive: true, team: 1 - team, lane: 'mid', kind: 'minion', r: 15 };
      w.minions = [soldier];
      assert.deepEqual(sent(), [reserve]);
      assert.equal(plan(reserve).x, soldier.x);
      const a = atTower(88, -212), b = atTower(88, 28);
      w.obstacles = [{ x1: a.x, y1: a.y, x2: b.x, y2: b.y, r: 23 }];
      assert.equal(w.hasSight(team, soldier), false);
      assert.deepEqual(sent(), []);
      tower.underAttackCd = 1;
      assert.deepEqual(sent(), [reserve]);
      assert.equal(plan(reserve).x, tower.x);
      assert.equal(plan(reserve).y, tower.y);
    }
  }
});

test('simultaneous attacks on both flanks do not claim the same guard, even during a jade alarm', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const { w, inner, high, defenders, scout, position, plan, guards } = flankAlarm(team);
    // One defender is closest to both towers.
    defenders.forEach((m, i) => Object.assign(m, position(537 + 220 * i, 3080 - 220 * i)));
    for (const tower of w.structures) {
      if (tower.team !== team || tower.kind !== 'turret' || tower.lane === 'mid') continue;
      if (tower.role === 'outer') Object.assign(tower, { hp: 0, destroyed: true });
      else tower.underAttackCd = 1;
    }
    const postings = () => guards('defend_tower').map(m => plan(m).label).sort();
    assert.deepEqual(postings(), ['回防上路', '回防下路']);
    Object.assign(inner, { hp: 0, destroyed: true });
    Object.assign(high, { hp: 0, destroyed: true });
    Object.assign(scout, position(620, 2970));
    getTeamBase(w, team).underAttackCd = 1;
    assert.deepEqual(guards('defend_base'), defenders.slice(0, 2));
    assert.deepEqual(postings(), ['回防上路', '回防下路']);
    assert.equal(defenders.filter(m => !plan(m).kind.startsWith('defend')).length, 1);
  }
});

test('a wounded exposed jade keeps one lookout on the broken road without chasing hidden enemies', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const { w, inner, high, defenders, scout, position, plan, guards } = flankAlarm(team);
    const [pilot, other] = defenders;
    const home = getTeamBase(w, team);
    home.hp = home.maxHp / 4;
    assert.deepEqual(guards('defend_base'), []);
    Object.assign(inner, { destroyed: true, hp: 0 });
    assert.deepEqual(guards('defend_base'), []);
    Object.assign(high, { destroyed: true, hp: 0 });
    assert.deepEqual(guards('defend_base'), [pilot]);
    const watch = plan(pilot);
    assert.equal(watch.label, '赶回高地');
    Object.assign(pilot, { x: watch.x, y: watch.y });
    const intent = () => w.ai.decideForMech(w, pilot);
    assert.equal(intent().reason, '驻守高地');
    assert.equal(intent().throttle, 0);
    // A hypothetical stride through the tree is unsafe. The sentry is
    // already at the post and stays put, so it isn't dodging anything.
    const out = Math.atan2(watch.y - home.y, watch.x - home.x);
    Object.assign(pilot, { x: watch.x + 12 * Math.cos(out), y: watch.y + 12 * Math.sin(out) });
    const resting = intent();
    assert.equal(resting.throttle, 0);
    assert.equal(resting.reason, '驻守高地');
    Object.assign(pilot, { x: watch.x, y: watch.y });
    Object.assign(scout, position(818, 2782));
    w.bushes = [{ ...position(818, 2782), r: 55 }];
    assert.equal(plan(pilot).label, '驻守高地');
    scout.brushExposed = true;
    assert.equal(plan(pilot).label, '拦截来敌');
    scout.dead = true;
    w.aiEnabled = false;
    assert.deepEqual(guards('defend_base'), []);
    pilot.dead = true;
    assert.deepEqual(guards('defend_base'), [other]);
    home.hp++;
    assert.deepEqual(guards('defend_base'), []);
  }
});

function threatenedJade(team) {
  const w = new SimulationWorld();
  w.startSolo({ heroIdx: 8, team, rosterSeed: 155, aiEnabled: true });
  const position = (x, y) => team ? { x: WORLD_W - x, y: WORLD_H - y } : { x, y };
  const base = getTeamBase(w, team);
  const defenders = w.mechs.filter(m => m.team === team);
  const foes = w.mechs.filter(m => m.team !== team);
  const boss = w.neutrals.find(c => c.kind === (team ? 'overlord' : 'tyrant'));
  Object.assign(boss, { alive: true, hp: boss.maxHp, respawnTimer: 0, aggroTargetId: defenders.at(-1).id });
  defenders.forEach((m, i) => Object.assign(m, position(825 + i * 56, 1191 - i * 72)));
  for (const s of w.structures) {
    if (s.team === team && s.lane === 'mid') Object.assign(s, { hp: 0, destroyed: true });
  }
  const plan = m => w.ai.decideForMech(w, m).target;
  const guards = () => defenders.filter(m => !m.dead && (m.kind === 'bot' || w.aiEnabled) &&
    plan(m)?.kind === 'defend_base');
  return { w, base, defenders, foes, boss, position, plan, guards };
}

test('the first visible wave draws a guard off a contested boss before hitting either jade', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const { w, base, defenders, foes, position, plan, guards } = threatenedJade(team);
    const [first, second, third] = defenders;
    assert.ok(defenders.every(m => plan(m).kind === 'neutral_boss'));
    deployFormation(w, 1 - team, laneLength('mid') - 390);
    assert.equal(base.underAttackCd, 0);
    assert.deepEqual(guards(), [first]);
    const target = plan(first);
    assert.equal(target.label, '清理兵线');
    assert.ok(w.minions.some(m => m.x === target.x && m.y === target.y));
    assert.ok(defenders.slice(1).every(m => plan(m).kind === 'neutral_boss'));
    Object.assign(foes[0], position(666, 2934));
    assert.equal(plan(first).label, '拦截来敌');
    assert.deepEqual(guards(), [first, second]);
    Object.assign(foes[1], position(591, 2990));
    assert.deepEqual(guards(), [first, second, third]);
    w.minions.forEach(m => { m.alive = false; });
    assert.deepEqual(guards(), [first, second]);
    first.dead = true;
    assert.deepEqual(guards(), [second, third]);
    foes[1].dead = true;
    w.bushes = [{ ...position(666, 2934), r: 60 }];
    assert.deepEqual(guards(), []);
    foes[0].brushExposed = true;
    assert.deepEqual(guards(), [second]);
    base.underAttackCd = 1;
    assert.deepEqual(guards(), [second, third]);
  }
});

test('relief respects wall cover and counts manual allies only when actually at home', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const { w, base, defenders, position, plan, guards } = threatenedJade(team);
    const [player, next, reserve] = defenders;
    deployFormation(w, 1 - team, laneLength('mid') - 390);
    const a = position(502, 2880), b = position(502, 3300);
    w.obstacles = [{ x1: a.x, y1: a.y, x2: b.x, y2: b.y, r: 22 }];
    assert.deepEqual(guards(), []);
    base.underAttackCd = 1;
    assert.deepEqual(guards(), [player]);
    assert.equal(plan(player).x, base.x);
    assert.equal(plan(player).y, base.y);
    assert.equal(plan(player).label, '赶回高地');
    base.underAttackCd = 0;
    w.obstacles = [];
    w.aiEnabled = false;
    assert.deepEqual(guards(), [next]);
    player.kind = 'remote';
    player.aiAuto = true;
    assert.equal(plan(reserve).kind, 'neutral_boss');
    assert.equal(plan(next).kind, 'neutral_boss');
    player.aiAuto = false;
    assert.deepEqual(guards(), [next]);
    Object.assign(player, position(480, 3138));
    assert.deepEqual(guards(), []);
    player.dead = true;
    assert.deepEqual(guards(), [next]);
  }
});

test('[slow] the returning guard actually reaches a lone mid wave while the team keeps contesting the boss', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const { w, base, defenders, foes, boss, position } = threatenedJade(team);
    const [guard] = defenders;
    for (const foe of foes) Object.assign(foe, { dead: true, respawnTimer: 20 });
    w.nextWave = Infinity;
    w.simTime = 320;
    Object.assign(guard, position(1169, 2431));
    guard.angle = guard.targetAngle = team ? -Math.PI / 4 : Math.PI * .75;
    deployFormation(w, 1 - team, laneLength('mid') - 390);
    const gap = () => Math.hypot(guard.x - base.x, guard.y - base.y);
    let attacked = false;
    for (let tick = 0; tick < 150; tick++) {
      w.simulate(1 / 30);
      if (tick === 0) assert.equal(w.aiPlan.target.kind, 'defend_base');
      if (w.aiPlan.attack) attacked = true;
    }
    assert.ok(attacked);
    assert.ok(gap() < structureSight(base), `guard is still ${Math.round(gap())} away`);
    assert.ok(boss.hp < boss.maxHp, 'teammates kept damaging the boss');
  }
});

test('AI skirts the friendly mid tower toward a boss instead of oscillating between the two ridges', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) for (const [x, y] of [[2177, 1446], [2174, 1453]]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx: 6, team, aiEnabled: true });
    const mirror = n => team ? n : WORLD_W - n;
    w.practice = { scene: 'siege' };
    w.mechs = [me];
    w.nextWave = Infinity;
    w.minions = [];
    w.aiStance = 'defensive';
    const camp = w.neutrals.find(n => n.kind === (team ? 'tyrant' : 'overlord'));
    camp.alive = true;
    w.neutrals = [camp];
    // Isolate travel around the friendly tower. A breached enemy jade
    // can legitimately take priority over scouting the distant camp.
    w.structures = w.structures.filter(s => s.team === team);
    const tower = getTeamTurret(w, team, 'mid');
    Object.assign(me, { x: mirror(x), y: mirror(y), spawnProtectTimer: 0 });
    me.angle = me.targetAngle = Math.atan2(camp.y - me.y, camp.x - me.x);
    const gap = () => Math.hypot(me.x - camp.x, me.y - camp.y);
    for (let frame = 0; frame < 24 * 9 && gap() > 270; frame++) {
      const { x: px, y: py } = me;
      w.simulate(1 / 24);
      assert.equal(w.aiPlan.target.kind, 'neutral_boss');
      assert.ok(Math.hypot(me.x - tower.x, me.y - tower.y) >= tower.r + HEAD_R - .01);
      assert.equal(lineBlockedByWalls(px, py, me.x, me.y, w.obstacles, HEAD_R - .5), false);
    }
    assert.ok(gap() <= 270);
  }
});

test('a ranged pilot rounds the parapet before spending a shot, including when only the arrow edge clips it', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) for (const aiEnabled of [true, false]) {
    for (const [x, y, heroIdx] of [[820, 3160, 11], [820, 3032, 11], [820, 3120, 1], [820, 3120, 5]]) {
      const w = new SimulationWorld();
      const me = w.startSolo({ heroIdx, team, aiEnabled, assist: true });
      w.practice = { scene: 'siege' };
      w.mechs = [me];
      w.nextWave = Infinity;
      w.neutrals = [];
      w.minions = [];
      for (const s of w.structures) if (s.kind === 'turret') Object.assign(s, { destroyed: true, hp: 0 });
      const jade = getTeamBase(w, 1 - team);
      Object.assign(me, { x: team ? x : WORLD_W - x, y: team ? y : WORLD_H - y,
        skillCooldowns: [99, 99, 99], spawnProtectTimer: 0 });
      me.angle = me.targetAngle = Math.atan2(jade.y - me.y, jade.x - me.x);
      if (!aiEnabled) w.toggleFollow();
      assert.equal(lineBlockedByWalls(me.x, me.y, jade.x, jade.y, w.obstacles), y !== 3032);
      assert.equal(clearStructureShot(w, me, jade, getBasicAttackConfig(me)), heroIdx === 5);
      let shots = 0;
      for (let n = 0; n < 24 * 4 && !me.siegeDamage; n++) {
        const cd = me.attackCd;
        w.simulate(1 / 24);
        if (me.attackCd <= cd) continue;
        shots++;
        // Check at release. Follow mode can take a longer path to get
        // into range, and the target can be exposed by the time we hit.
        assert.ok(clearStructureShot(w, me, jade, getBasicAttackConfig(me)));
        const covered = lineBlockedByWalls(me.x, me.y, jade.x, jade.y, w.obstacles);
        if (heroIdx !== 5) assert.equal(covered, false);
        else if (aiEnabled) assert.equal(covered, true, 'the fire feather can cross stone');
      }
      assert.equal(shots, 1, [team, aiEnabled, x, y, me.siegeDamage].join('/'));
      assert.ok(me.siegeDamage > 0);
    }
  }
});
