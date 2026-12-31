import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_NEUTRAL_CAMPS, ARENA_WILDLIFE, WORLD_H, WORLD_W } from '../js/core/constants.js';
import { planArt } from '../js/core/art-targets.js';
import { validBattleEntry } from '../js/core/battle-log.js';
import { hasWaterPath, isOnWater } from '../js/core/valley.js';
import { WILD_GROUND_BONUS_SECONDS, WILD_STRIKES } from '../js/core/wild-strike.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { damageNeutral } from '../js/engine/objectives.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { assistPilot } from '../js/engine/solo-assist.js';
import { advanceStrike } from '../js/engine/wild-hunt.js';
import { SimulationWorld } from '../js/engine/world.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec.js';
import { GuestSyncState, encodeWorldSnapshot, prepareBroadcastContext } from '../js/net/sync.js';
import { observedField } from '../js/render/scouting.js';
import { sceneForTeam } from '../js/render/team-view.js';

const banks = ['flood_ape', 'earth_boar'];
function bait(team, campKind) {
  const w = createPracticeWorld({ heroIdx: 10, team, coreMod: 0, scene: 'jungle', campKind });
  const bird = w.getLocalMech();
  const point = { x: bird.x, y: bird.y };
  const step = frames => { for (let i = 0; i < frames; i++) w.simulate(1 / 60); };
  bird.skillCooldowns.fill(0);
  step(27);
  const animal = w.neutrals.find(c => c.strike);
  assert.equal(animal.kind, campKind);
  assert.ok(animal.strike.remaining > .25);
  assert.equal(w.zones.length, 0);
  const evade = () => {
    const sign = team ? -1 : 1;
    bird.x -= 190 * sign;
    bird.y += 160 * sign;
    step(37);
    assert.equal(bird.hp, bird.maxHp);
    return w.zones.find(z => z.artId === campKind);
  };
  return { w, bird, animal, point, step, evade };
}

test('both river ambushes change the missed point, never the escaping hero or its team', () => {
  for (const team of [0, 1]) for (const kind of banks) {
    const { w, point, animal, evade } = bait(team, kind);
    const water = kind === 'flood_ape';
    assert.equal(isOnWater(w, point), !water);
    const land = evade();
    assert.equal(land.originCamp, animal.id);
    assert.equal(land.team, -1);
    assert.equal(land.radius, WILD_STRIKES[kind].groundRadius);
    assert.deepEqual({ x: land.x, y: land.y }, point);
    const before = { x: point.x - 30, y: point.y - 30, team };
    const after = { x: point.x + 30, y: point.y + 30, team: 1 - team };
    assert.equal(hasWaterPath(w, before, after), water);
    for (const foot of [before, after]) assert.equal(isOnWater(w, foot), water);
    if (!water) {
      // Even when rain covers both ends of a line, the bank interrupts the relay.
      w.mechs[0].frostTimer = 1;
      Object.assign(w.mechs[0], point);
      for (const foot of [before, after]) assert.equal(isOnWater(w, foot), false);
      before.x -= 75;
      after.x += 75;
      assert.ok(isOnWater(w, before) && isOnWater(w, after));
      assert.ok(!hasWaterPath(w, before, after));
      w.mechs[0].frostTimer = 0;
    }
    const left = land.life;
    damageNeutral(w, animal, 999, w.mechs[0].id);
    assert.equal(land.life, left + 3);
    assert.equal(land.maxLife, 6.8);
    assert.equal(land.team, -1);
    assert.deepEqual({ x: land.x, y: land.y }, point);
    assert.equal(isOnWater(w, point), water);
    for (let i = 0; i < 229; i++) stepBeastSkills(w, 1 / 60);
    assert.equal(isOnWater(w, point), water);
    assert.equal(hasWaterPath(w, before, after), water);
    for (let i = 0; i < 180; i++) stepBeastSkills(w, 1 / 60);
    assert.equal(isOnWater(w, point), !water);
    assert.equal(w.zones.length, 0);
  }
});

test('a kill preserves only the living patch of its own den, even mid-windup, without restoring dried water', () => {
  for (const kind of banks) {
    const { w, bird, animal, evade } = bait(0, kind);
    const ground = evade();
    const twin = { ...ground, originCamp: kind + '_1', x: ground.x + 380 };
    const cover = { ...ground, kind: 'bank', team: 1, originCamp: null, artId: 'stone_q' };
    w.zones.push(twin, cover);
    const old = twin.life;
    ground.life = .1;
    animal.strike = { x: animal.x, y: animal.y, remaining: .06 };
    assert.ok(damageNeutral(w, animal, 999, bird.id).killed);
    assert.equal(animal.strike, null);
    assert.equal(ground.life, 3.1);
    assert.equal(twin.life, old);
    assert.equal(cover.life, old);
    assert.equal(w.zones.length, 3);
    assert.ok(!isOnWater(w, ground));
    damageNeutral(w, animal, 999, bird.id);
    assert.equal(ground.life, 3.1);
    w.zones.pop();
    assert.equal(isOnWater(w, ground), kind === 'flood_ape');
    const expired = bait(1, kind);
    expired.evade().life = 0;
    damageNeutral(expired.w, expired.animal, 999, expired.bird.id);
    assert.ok(!expired.w.zones.some(z => z.life > 0));
  }
});

test('a second strike replaces only its own patch, an intervening wall prevents it', () => {
  for (const kind of banks) {
    const { w, animal, evade } = bait(0, kind);
    const old = evade();
    const other = { ...old, originCamp: 'opposite' };
    w.zones.push(other);
    const aim = { x: animal.x - 94, y: animal.y };
    const strike = () => {
      animal.strike = { ...aim, remaining: .01 };
      advanceStrike(w, animal, .015);
      advanceStrike(w, animal, .02);
    };
    w.obstacles = [{ x: animal.x - 47, y: animal.y, r: 12 }];
    strike();
    assert.deepEqual(w.zones, [old, other]);
    w.obstacles.length = 0;
    strike();
    assert.equal(w.zones.length, 2);
    assert.equal(w.zones[1], other);
    assert.equal(w.zones[0].x, aim.x);
    assert.equal(w.zones[0].life, WILD_STRIKES[kind].duration);
  }
});

test('Jingwei can borrow a visible mound from either side and earns a note only if she lands in time', () => {
  for (const team of [0, 1]) for (const expires of [true, false]) {
    const { w, bird, point, step, evade } = bait(team, 'earth_boar');
    const bank = evade();
    const aim = (a = null) => planArt(w, bird, 1, a, true);
    const angle = Math.atan2(bank.y - bird.y, bank.x - bird.x);
    w.hasSight = () => false;
    assert.notEqual(aim().target, bank);
    assert.notEqual(aim(angle).target, bank);
    w.hasSight = t => t === team;
    const friend = { ...bank, x: bird.x + (team ? -300 : 300), y: bird.y, team };
    w.zones.push(friend);
    assert.equal(aim().target, friend);
    assert.equal(aim(angle).target, bank);
    w.zones.pop();
    assert.deepEqual(aim().end, point);
    if (expires) bank.life = .04;
    w.practice = null;
    assert.ok(activateHeroSkill(w, bird, 1));
    step(22);
    assert.ok(Math.hypot(bird.x - bank.x, bird.y - bank.y) < 1);
    assert.equal(bird.shieldCharges, Number(!expires));
    assert.equal(bird.featHits || 0, Number(!expires));
    assert.equal(w.battleLogs[team].some(r => r.target === 'mound' && validBattleEntry(r, 0)), !expires);
    assert.equal(w.battleLogs[1 - team].length, 0);
  }
});

test('a dead attacker leaves no delayed strike or blessing, only earned experience and a witnessed hunt', () => {
  for (const team of [0, 1]) for (const kind of banks) {
    const { w, bird, animal, step } = bait(team, kind);
    const start = bird.powerLen;
    w.practice = null;
    w.hasSight = t => t === team;
    damageNeutral(w, animal, 999, bird.id);
    assert.equal(animal.strike, null);
    step(45);
    assert.equal(bird.powerLen - start, 5);
    assert.equal(bird.blueBuffTimer + bird.redBuffTimer, 0);
    assert.equal(w.zones.length, 0);
    assert.equal(bird.hp, bird.maxHp);
    const [entry] = w.battleLogs[team];
    assert.ok(validBattleEntry(entry, 0));
    assert.equal(entry.kind, 'wild');
    assert.equal(entry.target, kind);
    assert.equal(w.battleLogs[1 - team].length, 0);
  }
});

test('holding attack in either new camp selects the alert animal without starting lane assist', () => {
  for (const team of [0, 1]) for (const kind of banks) {
    const w = new SimulationWorld();
    const m = w.startSolo({ heroIdx: 10, team, assist: true });
    const animal = w.neutrals.filter(c => c.kind === kind)[team];
    Object.assign(m, { x: animal.x + (team ? 95 : -95), y: animal.y, moveThrottle: 0 });
    w.setBasicAttackHold(true);
    assistPilot(w, m, .4);
    assert.equal(m.huntTarget?.id, animal.id);
    assert.equal(m.following, false);
  }
});

test('both packets carry fourteen active camps and four unowned fields, with mirrored guest geometry', () => {
  assert.equal(ARENA_NEUTRAL_CAMPS.length, 14);
  const players = [{ id: 0, team: 0, heroIdx: 10 }, { id: 1, team: 1, heroIdx: 4 }];
  const [w, guest] = players.map(({ id }) => {
    const world = new SimulationWorld();
    world.startMultiplayer({ players, localPlayerId: id });
    world.state = 'playing';
    return world;
  });
  const sync = new GuestSyncState();
  for (const camp of w.neutrals) {
    Object.assign(camp, { alive: true, respawnTimer: 0, hp: camp.maxHp, x: camp.homeX + 4 });
    camp.strike = { x: camp.x, y: camp.y, remaining: .01 };
    if (banks.includes(camp.kind)) advanceStrike(w, camp, .03);
  }
  for (const kind of banks) damageNeutral(w, w.neutrals.find(c => c.kind === kind), 999, w.getLocalMech().id);
  w.hasSight = () => true;
  for (const includeSlow of [true, false]) {
    const sharedCtx = prepareBroadcastContext(w, { includeSlow });
    const world = encodeWorldSnapshot(w, { includeSlow, sharedCtx }, 1);
    assert.ok(validWorld(world));
    assert.equal(world.areas.length, 4);
    const kept = world.areas.filter(z => z.maxLife === WILD_STRIKES[z.artId].duration + WILD_GROUND_BONUS_SECONDS);
    assert.deepEqual(new Set(kept.map(z => z.artId)), new Set(banks));
    assert.equal(kept.length, 2);
    assert.ok(kept.every(z => z.life === 6.8));
    const bytes = encodeStateBin({ meta: { round: 1, tick: 3 }, world }, { includeSlow });
    const decoded = decodeStateBin(bytes).world;
    assert.ok(validWorld(decoded));
    assert.equal(decoded.nuP.length, ARENA_WILDLIFE.length * 2);
    assert.deepEqual(decoded.hunts, world.hunts);
    assert.deepEqual(decoded.areas, world.areas);
    sync.applyWorldToSimulation(guest, decoded, { localId: 1, dt: .04 });
    const red = sceneForTeam(guest, 1);
    for (const [i, z] of world.areas.entries()) {
      assert.equal('originCamp' in z, false);
      assert.equal(red.zones[i].team, -1);
      assert.equal(red.zones[i].x, WORLD_W - z.x);
      assert.equal(red.zones[i].y, WORLD_H - z.y);
      assert.equal(isOnWater(guest, z), z.kind === 'flood');
      for (const bad of [{ team: 0 }, { delay: .1 }, { radius: z.radius + 1 },
        { maxLife: 4 }, { life: 6.81, maxLife: 6.8 }, { maxLife: 9.8 }, { twig: true }, { artId: 'stone_q' }]) {
        assert.equal(validWorld({ ...world, areas: [{ ...z, ...bad }] }), false);
      }
    }
  }
  w.hasSight = team => team === 0;
  const visitor = w.getHumanMech(1);
  Object.assign(visitor, { x: w.zones[0].x, y: w.zones[0].y });
  assert.equal(encodeWorldSnapshot(w, {}, 1).areas.length, 0);
  assert.equal(observedField(w, 1).zones.length, 0);
  assert.equal(observedField(w, 0).zones.length, 4);
});
