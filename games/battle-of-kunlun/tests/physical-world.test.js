import test from 'node:test';
import assert from 'node:assert/strict';
import { HEAD_R, HERO_ROSTER, TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { dashEnd, predictKnockback } from '../js/core/valley.js';
import { SimulationWorld } from '../js/engine/world.js';
import { createPracticeWorld, placePracticeTarget } from '../js/engine/practice.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { damageNeutral, stepStructuresAndNeutrals } from '../js/engine/objectives.js';
import { deployFormation, stepLane } from '../js/engine/minions.js';
import { dropBlazeMine, spawnDecoyFor, destroyDecoy, stepBlazeZones } from '../js/engine/hazards.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { activateHeroSkill, blastOpposingRadius, stepMechSkillTimers } from '../js/engine/skills.js';
import { consumeShieldDeflect, damageMech } from '../js/engine/damage.js';
import { advancePulseKnockback, queuePulseKnockback } from '../js/engine/unit.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function heroIdxBySkill(skill) {
  return HERO_ROSTER.findIndex((h) => h.skill === skill);
}

test('heroes and live neutral monsters never overlap on walk, grounded dash, knockback, or respawn', () => {
  const world = createPracticeWorld({ heroIdx: heroIdxBySkill('shield'), team: TEAM_BLUE, scene: 'jungle' });
  const hero = world.getLocalMech();
  const camp = world.neutrals.find((c) => c.alive && c.kind === 'blue_buff');
  assert.ok(camp);
  const minGap = HEAD_R + camp.r;

  // 1. Walking head-on into a live neutral camp stops cleanly at body contact
  Object.assign(hero, { x: camp.x - 110, y: camp.y, angle: 0, targetAngle: 0, moveThrottle: 1 });
  hero.input.angle = 0;
  hero.input.moveThrottle = 1;
  for (let i = 0; i < 60; i++) {
    world.simulate(1 / 60);
    assert.ok(dist(hero, camp) >= minGap - 0.05, `walk overlap: ${dist(hero, camp)} < ${minGap}`);
  }
  assert.ok(Math.abs(dist(hero, camp) - minGap) < 1.5, 'hero plants right at melee contact with camp');

  // Melee basic attack still reaches and damages the camp from contact distance
  const hpBefore = camp.hp;
  hero.attackCd = 0;
  assert.equal(performBasicAttack(world, hero, 0), true);
  assert.ok(camp.hp < hpBefore, 'melee basic attack hits camp from contact distance');

  // 2. Grounded dash stops at neutral monster contact instead of ending inside it
  const dashAim = Math.atan2(-72, 96);
  Object.assign(hero, { x: camp.x - 96, y: camp.y + 72, angle: dashAim, targetAngle: dashAim, moveThrottle: 0 });
  hero.input.moveThrottle = 0;
  const qSkill = hero.skin.skills[0];
  const predictedDash = dashEnd(world, hero, dashAim, qSkill.dashDist, qSkill, true);
  assert.ok(Math.abs(dist(predictedDash, camp) - minGap) < 0.5, 'dash preview halts at neutral monster body');
  hero.skillCooldowns[0] = 0;
  assert.equal(activateHeroSkill(world, hero, 0, dashAim), true);
  for (let i = 0; i < 20; i++) {
    world.simulate(1 / 60);
    assert.ok(dist(hero, camp) >= minGap - 0.05);
  }

  // 3. Airborne leap crosses over a live boss and settles outside if landing on its footprint
  const leapWorld = createPracticeWorld({ heroIdx: heroIdxBySkill('pulse'), team: TEAM_BLUE, scene: 'fang' });
  const bull = leapWorld.getLocalMech();
  const boss = leapWorld.neutrals.find((c) => c.kind === 'overlord');
  assert.ok(boss && boss.alive);
  const bossGap = HEAD_R + boss.r;
  const leapDist = bull.skin.skills[1].dashDist;
  Object.assign(bull, { x: boss.x - leapDist + 8, y: boss.y, angle: 0, targetAngle: 0 });
  bull.skillCooldowns[1] = 0;
  assert.equal(activateHeroSkill(leapWorld, bull, 1, 0), true);
  for (let i = 0; i < 36; i++) leapWorld.simulate(1 / 60);
  assert.ok(dist(bull, boss) >= bossGap - 0.05, 'airborne leap settles outside boss body on landing');

  // 4. Knockback halts against a live neutral monster
  const victim = leapWorld.mechs[1];
  Object.assign(victim, { x: boss.x - bossGap - 45, y: boss.y, shieldTimer: 0, spawnProtectTimer: 0 });
  const source = { x: victim.x - 60, y: boss.y };
  const kbEnd = predictKnockback(leapWorld, victim, source, 180, 220);
  assert.ok(kbEnd && Math.abs(boss.x - kbEnd.x - bossGap) < 0.5, 'knockback stops against live boss');
  assert.equal(queuePulseKnockback(victim, source, 180, 220, bull.id, leapWorld), true);
  advancePulseKnockback(victim, 0.24, leapWorld.mechs, leapWorld.structures, leapWorld);
  assert.ok(dist(victim, boss) >= bossGap - 0.05);

  // 5. Dead boss dropping fang clears body collision; respawning boss pushes standing hero out cleanly
  victim.x = boss.x + 220;
  damageNeutral(leapWorld, boss, 9999, bull.id);
  assert.equal(boss.alive, false);
  assert.ok(boss.dropTime > 0);
  Object.assign(bull, { x: boss.x - 70, y: boss.y, angle: 0, targetAngle: 0, moveThrottle: 1 });
  bull.input.angle = 0;
  bull.input.moveThrottle = 1;
  let minBossDist = Infinity;
  for (let i = 0; i < 30; i++) {
    leapWorld.simulate(1 / 60);
    minBossDist = Math.min(minBossDist, dist(bull, boss));
  }
  assert.ok(minBossDist < 10 && bull.x > boss.x + 10, 'dead boss lair stays walkable to claim fang');

  Object.assign(bull, { x: boss.x, y: boss.y, moveThrottle: 0 });
  bull.input.moveThrottle = 0;
  boss.dropTime = 0;
  boss.respawnTimer = 0.02;
  const bullHp = bull.hp;
  stepStructuresAndNeutrals(leapWorld, 0.05);
  assert.equal(boss.alive, true);
  assert.ok(dist(bull, boss) >= bossGap - 0.05, 'respawning boss settles overlapping hero outside its body');
  assert.equal(bull.hp, bullHp, 'respawn pushout deals no unfair damage');

  // Practice target drag onto a live boss settles on the rim while preserving x alignment
  placePracticeTarget(leapWorld, victim, boss.x, boss.y - 1.1);
  assert.ok(dist(victim, boss) >= bossGap - 0.05);
  assert.ok(Math.abs(victim.x - boss.x) < 2);
});

test('hero displacement and chill skills push, pull, and slow lane minions with water amplification', () => {
  const world = new SimulationWorld();
  const dragon = world.startSolo({ heroIdx: heroIdxBySkill('frost'), team: TEAM_BLUE, aiEnabled: false });
  world.mechs = [dragon];
  world.structures = [];
  world.neutrals = [];
  world.obstacles = [];
  world.nextWave = Infinity;

  // Dry vs wet knockback on enemy minions
  deployFormation(world, TEAM_RED, 620, 'top');
  const dryMinion = world.minions[0];
  deployFormation(world, TEAM_RED, 1400, 'mid');
  const wetMinion = world.minions.find(u => u.lane === 'mid');
  Object.assign(dryMinion, { x: 800, y: 360 });
  Object.assign(wetMinion, { x: 1400, y: 1400 }); // Inside central river

  blastOpposingRadius(world, 740, 360, dragon.id, TEAM_BLUE, { radius: 180, push: 110, dmg: 12, slowDur: 0.9 });
  blastOpposingRadius(world, 1340, 1400, dragon.id, TEAM_BLUE, { radius: 180, push: 110, dmg: 12, slowDur: 0.9 });
  for (let i = 0; i < 15; i++) stepLane(world, 0.02, damageMech, () => {});

  const dryTravel = dryMinion.x - 800;
  const wetTravel = wetMinion.x - 1400;
  assert.ok(dryTravel > 35, `expected dry minion knockback > 35, got ${dryTravel}`);
  assert.ok(wetTravel > dryTravel * 1.35, `expected wet minion knockback (${wetTravel}) > 1.35x dry (${dryTravel})`);
  assert.ok((dryMinion.slowTimer || 0) > 0, 'blast slowDur applies to hit minions');

  // Pull (negative push) draws enemy minion toward blast center
  const pullStart = dryMinion.x;
  blastOpposingRadius(world, pullStart - 110, dryMinion.y, dragon.id, TEAM_BLUE, { radius: 180, push: -95, dmg: 8 });
  for (let i = 0; i < 15; i++) stepLane(world, 0.02, damageMech, () => {});
  assert.ok(dryMinion.x < pullStart - 30, `expected pull to draw minion left of ${pullStart}, got ${dryMinion.x}`);

  // Freezing rain storm (frostTimer) slows marching enemy minions compared to unchilled lane
  world.minions = [];
  deployFormation(world, TEAM_RED, 520, 'top');
  const chilled = world.minions[0];
  deployFormation(world, TEAM_RED, 520, 'bottom');
  const free = world.minions.find(u => u.lane === 'bottom');
  const chilledStart = { x: chilled.x, y: chilled.y };
  const freeStart = { x: free.x, y: free.y };
  Object.assign(dragon, { x: chilled.x - 40, y: chilled.y, frostTimer: 4.0 });
  for (let i = 0; i < 20; i++) {
    Object.assign(dragon, { x: chilled.x, y: chilled.y });
    stepLane(world, 0.05, damageMech, () => {});
  }
  const chilledDist = dist(chilled, chilledStart);
  const freeDist = dist(free, freeStart);
  assert.ok(chilledDist < freeDist * 0.78, `chilled minion (${chilledDist}) should march slower than free (${freeDist})`);
});

test('fire mines, fox illusions, mage splashes, bird feathers, turtle shell, and boss slams affect lane minions', () => {
  const world = new SimulationWorld();
  const crane = world.startSolo({ heroIdx: heroIdxBySkill('blaze'), team: TEAM_BLUE, aiEnabled: false });
  world.mechs = [crane];
  world.nextWave = Infinity;

  // 1. Enemy minion marching onto an armed fire mine detonates it
  deployFormation(world, TEAM_RED, 700, 'mid');
  const scout = world.minions[0];
  world.minions = [scout];
  dropBlazeMine(world, { x: scout.x, y: scout.y }, crane.id, 96, 46, 0, 3.0, TEAM_BLUE, 28);
  world.blazeZones[0].fuse = 1.5; // Armed (> armTime)
  const hpBeforeMine = scout.hp;
  stepBlazeZones(world, 0.05);
  assert.equal(world.blazeZones.length, 0, 'enemy minion triggers armed blaze mine');
  assert.ok(scout.hp < hpBeforeMine, 'detonated mine damages triggering minion');

  // 2. Shattering fox illusion damages and slows nearby enemy minions
  scout.hp = scout.maxHp;
  scout.slowTimer = 0;
  spawnDecoyFor(world, scout.x + 18, scout.y, 0, crane.id, 2.0, 6, 1, 1.0, 2, TEAM_BLUE);
  destroyDecoy(world, 0, '#38bdf8');
  assert.ok(scout.hp < scout.maxHp, 'shattering fox decoy damages nearby enemy minion');
  assert.ok((scout.slowTimer || 0) > 0, 'shattering fox decoy slows nearby enemy minion');

  // 3. Empowered 3rd mage basic attack splashes nearby enemy minions
  deployFormation(world, TEAM_RED, 720, 'mid');
  const [m1, m2] = world.minions.filter((m) => m.alive);
  Object.assign(m1, { x: 1000, y: 1000, hp: 140, maxHp: 140 });
  Object.assign(m2, { x: 1036, y: 1000, hp: 140, maxHp: 140, slowTimer: 0 });
  world.minions = [m1, m2];
  world.barrageArrows = [{
    x: 985, y: 1000, dirX: 1, dirY: 0, angle: 0, dist: 0, maxRange: 300, speed: 900, radius: 12,
    dmg: 20, owner: crane.id, ownerTeam: TEAM_BLUE, isBasicAttack: true, empowered: true,
    aaRole: 'mage', aaHero: 'blaze', splashR: 84, color: '#f97316',
  }];
  stepBarrageArrows(world, 0.04);
  assert.ok(m1.hp < 140 && m2.hp < 140, 'empowered mage basic attack splashes adjacent minion');

  // 4. Scarlet bird ultimate (frenzy) strikes nearby enemy minion when no enemy hero is in range
  const birdWorld = new SimulationWorld();
  const bird = birdWorld.startSolo({ heroIdx: heroIdxBySkill('frenzy'), team: TEAM_BLUE, aiEnabled: false });
  birdWorld.mechs = [bird];
  birdWorld.nextWave = Infinity;
  deployFormation(birdWorld, TEAM_RED, 800, 'mid');
  const targetMinion = birdWorld.minions[0];
  birdWorld.minions = [targetMinion];
  Object.assign(bird, { x: targetMinion.x - 120, y: targetMinion.y, frenzyTimer: 3.0, frenzyZapCd: 0, hp: bird.maxHp - 10 });
  const minionHpBeforeZap = targetMinion.hp;
  stepMechSkillTimers(birdWorld, bird, 0.05);
  assert.ok(targetMinion.hp < minionHpBeforeZap, 'scarlet bird frenzy feather strikes nearby enemy minion');

  // 5. Shield turtle shell deflection knocks back and damages nearby enemy minions
  const turtleWorld = new SimulationWorld();
  const turtle = turtleWorld.startSolo({ heroIdx: heroIdxBySkill('shield'), team: TEAM_BLUE, aiEnabled: false });
  turtleWorld.mechs = [turtle];
  turtleWorld.nextWave = Infinity;
  deployFormation(turtleWorld, TEAM_RED, 800, 'mid');
  const turtleMinion = turtleWorld.minions[0];
  turtleWorld.minions = [turtleMinion];
  Object.assign(turtle, { x: 1100, y: 1100, shieldTimer: 3.0, shieldCharges: 1 });
  Object.assign(turtleMinion, { x: 1165, y: 1100, hp: 140, maxHp: 140 });
  consumeShieldDeflect(turtleWorld, turtle);
  for (let i = 0; i < 12; i++) stepLane(turtleWorld, 0.02, damageMech, () => {});
  assert.ok(turtleMinion.hp < 140 && turtleMinion.x > 1185, 'turtle shell deflection damages and knocks back nearby enemy minion');

  // 6. River boss AoE slam damages and knocks back nearby lane minions
  const boss = turtleWorld.neutrals.find((c) => c.kind === 'overlord');
  const dummyEnemy = { ...turtle, id: 'enemy_1', team: TEAM_RED, x: boss.x + 80, y: boss.y, dead: false };
  turtleWorld.mechs.push(dummyEnemy);
  Object.assign(boss, { alive: true, hp: boss.maxHp, aggroTargetId: dummyEnemy.id, aoeWindup: 0.02 });
  Object.assign(turtleMinion, { x: boss.x - 75, y: boss.y, hp: 140, maxHp: 140, pushTime: 0 });
  stepStructuresAndNeutrals(turtleWorld, 0.05);
  for (let i = 0; i < 10; i++) stepLane(turtleWorld, 0.02, damageMech, () => {});
  assert.ok(turtleMinion.hp < 140 && turtleMinion.x < boss.x - 90, 'boss AoE slam damages and knocks back nearby minions');
});

test('marching lane minions physically skirt around a standing hero instead of clipping through the hero center', () => {
  const world = new SimulationWorld();
  const guardian = world.startSolo({ heroIdx: heroIdxBySkill('shield'), team: TEAM_BLUE, aiEnabled: false });
  world.mechs = [guardian];
  world.structures = [];
  world.neutrals = [];
  world.obstacles = [];
  world.nextWave = Infinity;

  deployFormation(world, TEAM_BLUE, 420, 'top');
  const marcher = world.minions.find((m) => m.ranged);
  assert.ok(marcher);
  world.minions = [marcher];

  // Stand ally hero directly ahead on the marcher's exact road line
  const ahead = { x: marcher.x, y: marcher.y - 95 };
  Object.assign(guardian, { x: ahead.x, y: ahead.y, moveThrottle: 0, spawnProtectTimer: 0 });
  const minClearance = HEAD_R + marcher.r - 1.5;

  for (let i = 0; i < 45; i++) {
    stepLane(world, 1 / 30, damageMech, () => {});
    assert.ok(
      dist(marcher, guardian) >= minClearance,
      `marching minion clipped through standing hero (${dist(marcher, guardian)} < ${minClearance})`
    );
  }
  assert.ok(marcher.y < guardian.y - 10, 'marching minion skirts past the standing hero and continues down the lane');
});

test('displacement skills knock back and pull neutral monsters with water boost, boss tenacity, and lair return', async () => {
  const { encodeWorldSnapshot } = await import('../js/net/snapshot-encode.js');
  const { decodeStateBin, validWorld } = await import('../js/net/snapshot-decode.js');
  const { encodeStateBin } = await import('../js/net/codec-snapshot.js');
  const { GuestSyncState } = await import('../js/net/guest-sync.js');
  const { applySnapshotWorldToSimulation } = await import('../js/net/guest-entities.js');

  const world = createPracticeWorld({ heroIdx: heroIdxBySkill('frost'), team: TEAM_BLUE, scene: 'jungle' });
  const dragon = world.getLocalMech();
  const dryCamp = world.neutrals.find((c) => c.alive && c.kind === 'blue_buff');
  const wetCamp = world.neutrals.find((c) => c.alive && c.kind === 'red_buff');
  assert.ok(dryCamp && wetCamp);

  // 1. Dry vs wet knockback on neutral buff monsters
  Object.assign(dryCamp, { x: 820, y: 380, homeX: 820, homeY: 380, pushX: 0, pushY: 0, pushTime: 0 });
  Object.assign(wetCamp, { x: 1400, y: 1400, homeX: 1400, homeY: 1400, pushX: 0, pushY: 0, pushTime: 0 });
  world.obstacles = [];
  world.structures = [];
  Object.assign(dragon, { x: 520, y: 380 });

  blastOpposingRadius(world, 760, 380, dragon.id, TEAM_BLUE, { radius: 180, push: 120, dmg: 15 });
  blastOpposingRadius(world, 1340, 1400, dragon.id, TEAM_BLUE, { radius: 180, push: 120, dmg: 15 });
  for (let i = 0; i < 15; i++) stepStructuresAndNeutrals(world, 0.02);

  const dryShift = dryCamp.x - 820;
  const wetShift = wetCamp.x - 1400;
  assert.ok(dryShift > 40, `expected dry neutral monster knockback > 40, got ${dryShift}`);
  assert.ok(wetShift > dryShift * 1.35, `expected river water to amplify neutral knockback (${wetShift} vs ${dryShift})`);

  // 2. Pull skill (诸犍 coil_q / negative push) pulls neutral monster toward caster without overlapping hero body
  const pullWorld = createPracticeWorld({ heroIdx: heroIdxBySkill('coil'), team: TEAM_BLUE, scene: 'jungle' });
  const panther = pullWorld.getLocalMech();
  const preyCamp = pullWorld.neutrals.find((c) => c.alive && c.kind === 'blue_buff');
  pullWorld.obstacles = [];
  Object.assign(panther, { x: preyCamp.x - 165, y: preyCamp.y, angle: 0, targetAngle: 0 });
  panther.skillCooldowns[0] = 0;
  const startPreyX = preyCamp.x;
  assert.equal(activateHeroSkill(pullWorld, panther, 0, 0), true);
  for (let i = 0; i < 30; i++) pullWorld.simulate(1 / 60);
  assert.ok(preyCamp.x < startPreyX - 25, `expected coil_q hook to pull neutral monster left of ${startPreyX}, got ${preyCamp.x}`);
  assert.ok(dist(panther, preyCamp) >= HEAD_R + preyCamp.r - 0.1, 'pulled neutral monster halts outside caster body');

  // 3. Epic river boss has 0.35x tenacity, clamps within 72px of homeX/homeY, and drops fang at home center
  const bossWorld = createPracticeWorld({ heroIdx: heroIdxBySkill('pulse'), team: TEAM_BLUE, scene: 'fang' });
  const bull = bossWorld.getLocalMech();
  const boss = bossWorld.neutrals.find((c) => c.kind === 'overlord' && c.alive);
  assert.ok(boss);
  Object.assign(bull, { x: boss.x - 70, y: boss.y });
  blastOpposingRadius(bossWorld, boss.x - 60, boss.y, bull.id, TEAM_BLUE, { radius: 240, push: 320, dmg: 18 });
  for (let i = 0; i < 15; i++) stepStructuresAndNeutrals(bossWorld, 0.02);
  const bossDrift = Math.hypot(boss.x - boss.homeX, boss.y - boss.homeY);
  assert.ok(bossDrift > 15 && bossDrift <= 72.5, `expected boss tenacity displacement in (15, 72.5], got ${bossDrift}`);
  damageNeutral(bossWorld, boss, 99999, bull.id);
  assert.equal(boss.x, boss.homeX);
  assert.equal(boss.y, boss.homeY);

  // 4. Multiplayer binary snapshot syncs displaced neutral camp position
  const snap = encodeWorldSnapshot(world, { includeSlow: true });
  const bin = encodeStateBin({ type: 'state', meta: { round: 1, tick: 10, simTime: 1000, inputEpoch: 1, phase: 'playing', countdown: 0, paused: false }, wins: [0, 0], world: snap }, 1);
  const decoded = decodeStateBin(bin);
  assert.ok(decoded && Array.isArray(decoded.world.nuP) && validWorld(decoded.world), 'displaced camp coordinates encoded and validated in binary snapshot');
  const guestWorld = new SimulationWorld();
  guestWorld.startSolo({ heroIdx: 0, team: TEAM_RED, aiEnabled: false });
  const syncState = new GuestSyncState();
  applySnapshotWorldToSimulation(syncState, guestWorld, decoded.world, { localId: 1 });
  const guestDry = guestWorld.neutrals.find((c) => c.id === dryCamp.id);
  assert.ok(Math.abs(guestDry.x - Math.round(dryCamp.x)) <= 1, 'guest receives displaced neutral camp x');

  // 5. Return-to-lair (归巢): pushed outside territory leash, monster drops aggro and glides home without overlapping standing hero
  Object.assign(dragon, { x: 842, y: 380, moveThrottle: 0, spawnProtectTimer: 0 });
  Object.assign(dryCamp, { x: dryCamp.homeX + 310, y: dryCamp.homeY, aggroTargetId: dragon.id, pushTime: 0 });
  for (let i = 0; i < 120; i++) {
    stepStructuresAndNeutrals(world, 1 / 30);
    assert.ok(dist(dragon, dryCamp) >= HEAD_R + dryCamp.r - 0.1, 'returning monster never overlaps standing hero');
  }
  assert.equal(dryCamp.aggroTargetId, null, 'monster pushed past territory ring drops aggro');
  assert.ok(Math.hypot(dryCamp.x - dryCamp.homeX, dryCamp.y - dryCamp.homeY) < 1, 'displaced monster returns smoothly to homeX/homeY');
});

test('[slow] ranged heroes hold stand-off firing distance and kite backward against both enemy heroes and neutral monsters', async () => {
  const { assistPilot } = await import('../js/engine/solo-assist.js');
  const rangedSkills = ['sniper', 'frost', 'greed', 'decoy']; // marksman, mage, support, ranged assassin

  // 1. AI/Takeover ranged heroes hunting a neutral camp stop at stand-off range and back up if placed point-blank
  for (const sk of rangedSkills) {
    const heroIdx = heroIdxBySkill(sk);
    const heroDef = HERO_ROSTER[heroIdx];
    const world = createPracticeWorld({ heroIdx, team: TEAM_BLUE, scene: 'jungle' });
    world.obstacles = [];
    world.structures = [];
    const me = world.getLocalMech();
    world.mechs = [me];
    world.aiEnabled = true;
    world.simTime = 25;
    const camp = world.neutrals.find((c) => c.alive && c.kind === 'blue_buff');
    for (const c of world.neutrals) if (c !== camp) c.alive = false;
    Object.assign(camp, { x: 1100, y: 1100, homeX: 1100, homeY: 1100, hp: 900, maxHp: 900, aggroTargetId: null });
    Object.assign(me, {
      x: 1100 - 340, y: 1100, angle: 0, targetAngle: 0,
      hp: me.maxHp, skillCooldowns: [99, 99, 99], blueBuffTimer: 0, redBuffTimer: 0,
    });

    let minCampDist = Infinity;
    for (let i = 0; i < 90; i++) {
      world.simulate(1 / 30);
      minCampDist = Math.min(minCampDist, dist(me, camp));
    }
    const expectedFloor = Math.max(HEAD_R + camp.r + 60, heroDef.attack.range * 0.45);
    assert.ok(
      minCampDist >= expectedFloor,
      `${heroDef.name} (${heroDef.role}) walked too close to neutral camp: minDist=${minCampDist} < ${expectedFloor}`
    );
    assert.ok(camp.hp < 900, `${heroDef.name} damages neutral camp from stand-off range`);

    // Reset the previous exchange's ground target along with the
    // teleported hero. Test unobstructed retreat, then a covered retreat.
    camp.strike = null;
    // Placed point-blank next to live neutral camp -> backs away while attacking
    Object.assign(me, { x: camp.x - (HEAD_R + camp.r + 8), y: camp.y, angle: 0, targetAngle: 0, skillCooldowns: [99, 99, 99] });
    const closePlan = world.ai.decideForMech(world, me, { recomputeSteer: true });
    assert.equal(closePlan.attack, true, `${heroDef.name} keeps firing while backing away from camp`);
    assert.ok(closePlan.throttle > 0 && Math.cos(closePlan.angle) < -0.7, `${heroDef.name} kites left away from point-blank camp (angle=${closePlan.angle}, throttle=${closePlan.throttle})`);
    camp.strike = { x: me.x - 180, y: me.y, remaining: .24 };
    const dodge = world.ai.decideForMech(world, me, { recomputeSteer: true });
    assert.equal(dodge.attack, true, heroDef.name + ' keeps firing across the danger line');
    assert.ok(dodge.throttle > 0 && Math.abs(Math.sin(dodge.angle)) > .8 && Math.cos(dodge.angle) <= 0,
      heroDef.name + ' sidesteps a feather covering the retreat instead of running along its length');
  }

  // 2. AI/Takeover ranged heroes kite backward from an approaching melee enemy hero even during an active lane turret siege
  for (const sk of rangedSkills) {
    const heroIdx = heroIdxBySkill(sk);
    const heroDef = HERO_ROSTER[heroIdx];
    const world = new SimulationWorld();
    const me = world.startSolo({ heroIdx, team: TEAM_BLUE, aiEnabled: true, assist: false });
    const enemy = world.mechs.find((m) => m.team === TEAM_RED);
    world.mechs = [me, enemy];
    world.neutrals = [];
    world.obstacles = [];
    Object.assign(me, {
      x: 1700, y: 1900, lane: 'mid', hp: me.maxHp,
      ghostTimer: 0, spawnProtectTimer: 0, skillCooldowns: [99, 99, 99],
    });
    Object.assign(enemy, {
      x: 1795, y: 1840, dead: false, hp: enemy.maxHp,
      ghostTimer: 0, spawnProtectTimer: 0,
    });
    const awayAngle = Math.atan2(me.y - enemy.y, me.x - enemy.x);
    const plan = world.ai.decideForMech(world, me, { recomputeSteer: true });
    assert.equal(plan.attack, true, `${heroDef.name} fires back while kiting enemy hero`);
    assert.ok(
      plan.throttle > 0 && Math.cos(plan.angle - awayAngle) > 0.7,
      `${heroDef.name} (${heroDef.role}) should kite away from melee enemy in lane (got throttle=${plan.throttle}, cos=${Math.cos(plan.angle - awayAngle)})`
    );
  }

  // 3. Solo Assist (autoFollow) kites backward against both close enemy heroes and aggroed neutral monsters
  const assistWorld = new SimulationWorld();
  const mage = assistWorld.startSolo({ heroIdx: heroIdxBySkill('frost'), team: TEAM_BLUE, assist: true });
  const foe = assistWorld.mechs.find((m) => m.team === TEAM_RED);
  assistWorld.mechs = [mage, foe];
  assistWorld.obstacles = [];
  assistWorld.toggleFollow();
  Object.assign(mage, { x: 1200, y: 1400, moveThrottle: 0, spawnProtectTimer: 0 });
  Object.assign(foe, { x: 1395, y: 1400, dead: false, spawnProtectTimer: 0 }); // 195px (< 0.56 * 380 = 212.8)
  const foePlan = assistPilot(assistWorld, mage, 0.05);
  assert.ok(foePlan && foePlan.throttle > 0 && Math.cos(foePlan.angle) < -0.9, 'assisted mage kites away from enemy at 195px');

  foe.dead = true;
  const buff = assistWorld.neutrals.find((c) => c.alive && c.kind === 'blue_buff');
  Object.assign(buff, { x: 1295, y: 1400, homeX: 1295, homeY: 1400, aggroTargetId: mage.id });
  const campKite = assistPilot(assistWorld, mage, 0.05);
  assert.ok(campKite && campKite.throttle > 0 && Math.cos(campKite.angle) < -0.9, 'assisted mage kites away from aggroed neutral camp at 95px');
  Object.assign(mage, { x: 1055, y: 1400 }); // 240px stand-off
  const campHold = assistPilot(assistWorld, mage, 0.05);
  assert.ok(campHold && campHold.throttle === 0, 'assisted mage holds stand-off distance against aggroed neutral camp');
});


