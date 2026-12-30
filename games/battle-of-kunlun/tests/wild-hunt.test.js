import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_NEUTRAL_CAMPS, HEAD_R, WORLD_H, WORLD_W } from '../js/core/constants.js';
import { alertRadius, BOSS_ROAM_RADIUS, inWildStrike, WILD_STRIKES } from '../js/core/wild-strike.js';
import { portalAt } from '../js/core/battle-guide.js';
import { lineBlockedByWalls } from '../js/core/math.js';
import { wildMotion } from '../js/core/field-motion.js';
import { damageNeutral, pushNeutral, stepNeutrals } from '../js/engine/neutrals.js';
import { collectLocalThreats, createThreatScratch } from '../js/engine/ai-perception.js';
import { SimulationWorld } from '../js/engine/world.js';
import { createMech } from '../js/engine/unit.js';
import { syncMechMaxHp } from '../js/engine/progression.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';
import { GuestSyncState, encodeWorldSnapshot, prepareBroadcastContext } from '../js/net/sync.js';

// A camp guard can start a hunt, answer a long shot and run its own
// respawn timer. The accompanying young are tested with their keeper.
const kinds = [...new Set(ARENA_NEUTRAL_CAMPS.map(c => c.kind))];
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function ring(kind, gap = 130, team = 0) {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team, heroIdx: 1, coreMod: 1 });
  const camp = w.neutrals.find(n => n.kind === kind);
  Object.assign(camp, { x: 1400, y: 1400, homeX: 1400, homeY: 1400, hp: camp.maxHp, alive: true, respawnTimer: 0 });
  if (kind === 'heluo') {
    // These shared attack tests take place on an uninterrupted channel.
    // Only the short approach should start inside its smaller territory.
    w.zones.push({ x: camp.x, y: camp.y, radius: 610, delay: 0, life: 20, kind: 'flood' });
    if (gap <= 165) gap = 120;
  }
  Object.assign(pilot, { x: camp.x + gap, y: camp.y, ghostTimer: 0, spawnProtectTimer: 0 });
  Object.assign(w, { state: 'playing', mechs: [pilot], neutrals: [camp], structures: [], obstacles: [], bushes: [], nextWave: Infinity });
  const step = (frames = 1) => {
    for (let i = 0; i < frames; i++) stepNeutrals(w, 1 / 60);
  };
  const wait = until => {
    for (let i = 0; i < 180 && !until(); i++) step();
    assert.ok(until(), kind);
  };
  return { w, camp, pilot, step, wait };
}

test('all species initiate at full health, commit a visible warning and hit once at its end', () => {
  for (const kind of kinds) for (const team of [0, 1]) {
    const { camp, pilot, step, wait } = ring(kind, 165, team);
    const hp = pilot.hp;
    step();
    assert.equal(camp.aggroTargetId, pilot.id);
    assert.equal(camp.hp, camp.maxHp);
    wait(() => camp.strike?.remaining > 0);
    assert.ok(inWildStrike(camp, pilot));
    assert.ok(camp.strike.remaining >= .4);
    assert.ok(camp.x > camp.homeX || kind === 'tyrant');
    assert.ok(distance(camp, pilot) >= HEAD_R + camp.r);
    wait(() => camp.strike.remaining <= .02);
    assert.equal(pilot.hp, hp, 'the warning cannot inflict damage');
    step(14);
    assert.equal(pilot.hp, hp - camp.atkDmg);
  }
});

test('a wild strike or boss shock counts a death without awarding a team kill', () => {
  for (const kind of kinds) for (const team of [0, 1]) for (const shock of [false, true]) {
    const { w, camp, pilot, wait } = ring(kind, 130, team);
    if (shock && !camp.isBoss) continue;
    camp.aoeCd = shock ? 0 : 10;
    pilot.hp = 1;
    wait(() => pilot.dead);
    assert.equal(pilot.deathReason.includes('震荡波'), shock);
    assert.equal(pilot.deaths, 1);
    assert.deepEqual(w.teamKills, [0, 0]);
    assert.equal(w.fieldScore[team].wildDeaths, 1);
    assert.equal(w.fieldScore[1 - team].wildDeaths, 0);
  }
});

test('attacking from outside the ring earns a reply, lateral movement dodges and the public aim never follows', () => {
  for (const kind of kinds) for (const gap of [245, 440]) {
    const { w, camp, pilot, step, wait } = ring(kind, gap);
    const hp = pilot.hp;
    step(60);
    assert.equal(camp.aggroTargetId, null);
    if (kind === 'heluo') assert.ok(distance(camp, { x: camp.homeX, y: camp.homeY }) <= 33);
    else assert.equal(camp.x, camp.homeX);
    damageNeutral(w, camp, 1, pilot.id);
    wait(() => camp.strike);
    const { x, y } = camp.strike;
    assert.ok(camp.x > camp.homeX);
    assert.ok(camp.x - camp.homeX <= (camp.isBoss ? BOSS_ROAM_RADIUS : camp.leashDist));
    const r = WILD_STRIKES[kind].radius;
    assert.equal(inWildStrike(camp, { x, y: y + r }), true);
    pilot.y += r + 1;
    assert.equal(inWildStrike(camp, pilot), false);
    step(8);
    assert.deepEqual([camp.strike.x, camp.strike.y], [x, y]);
    wait(() => camp.strike.remaining <= 0);
    assert.equal(pilot.hp, hp);
    pilot.y = y;
    wait(() => pilot.hp < hp);
    assert.equal(pilot.hp, hp - camp.atkDmg);
    pilot.x = camp.homeX + 680;
    wait(() => !camp.strike && !camp.aggroTargetId && distance(camp, { x: camp.homeX, y: camp.homeY }) < .3);
    step(160);
    assert.equal(camp.hp, camp.maxHp);
  }
});

test('bushes, walls and spawn protection prevent new locks. A spent warning cannot cross a wall or hit a ghost', () => {
  for (const kind of kinds) {
    const { w, camp, pilot, step, wait } = ring(kind, 145);
    const wall = { x: 1480, y: 1400, r: 18 };
    const hp = pilot.hp;
    w.obstacles.push(wall);
    step(90);
    assert.equal(camp.aggroTargetId, null);
    w.obstacles = [];
    w.bushes = [{ x: pilot.x, y: pilot.y, r: 66 }];
    step(60);
    assert.equal(camp.aggroTargetId, null);
    w.bushes = [];
    pilot.spawnProtectTimer = 1;
    step(60);
    assert.equal(camp.aggroTargetId, null);
    pilot.spawnProtectTimer = 0;
    wait(() => camp.strike?.remaining > 0);
    w.obstacles.push(wall);
    step(65);
    w.obstacles = [];
    wait(() => camp.strike?.remaining > 0);
    pilot.ghostTimer = .6;
    step(55);
    assert.equal(pilot.hp, hp);
    pilot.ghostTimer = 0;
    pilot.shieldTimer = 2;
    pilot.shieldCharges = 1;
    wait(() => pilot.shieldCharges === 0);
    assert.equal(pilot.hp, hp);
  }
});

test('knockback interrupts a committed strike. Defeat and respawn leave no invisible hit or stale chase', () => {
  for (const kind of kinds) {
    const { w, camp, pilot, step, wait } = ring(kind);
    wait(() => camp.strike?.remaining > 0);
    assert.ok(pushNeutral(w, camp, pilot, 65));
    assert.equal(camp.strike, null);
    step(48);
    assert.equal(pilot.hp, pilot.maxHp);
    wait(() => camp.strike?.remaining > 0);
    damageNeutral(w, camp, 5000, pilot.id);
    assert.equal(camp.alive, false);
    assert.equal(camp.strike, null);
    assert.equal(camp.aggroTargetId, null);
    pilot.x = 650;
    camp.respawnTimer = .01;
    step(60);
    assert.equal(camp.strike, null);
    assert.equal(camp.alive, true);
    if (kind === 'heluo') assert.ok(distance(camp, { x: camp.homeX, y: camp.homeY }) <= 33);
    else assert.equal(camp.x, camp.homeX);
    assert.equal(pilot.hp, pilot.maxHp);
  }
});

test('bots react to a visible nearby warning after a beat and ignore strikes in another camp', () => {
  const danger = createThreatScratch();
  for (const kind of kinds) {
    const { w, camp, pilot, wait, step } = ring(kind);
    const count = () => {
      collectLocalThreats(danger, w, pilot, pilot.x, pilot.y, 320);
      return danger.sniperRays.length + danger.bossAoes.length;
    };
    wait(() => camp.strike?.remaining > 0);
    assert.equal(count(), 0);
    step(12);
    assert.equal(count(), 1);
    pilot.y += 570;
    assert.equal(count(), 0);
  }
});

test('an unprovoked boss only spends its shock on an intruder. Crossing exits do not wake a lair', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({});
  w.mechs = [pilot];
  for (const c of w.neutrals.filter(c => c.isBoss)) {
    Object.assign(c, { alive: true, hp: c.maxHp, respawnTimer: 0, aoeCd: 0 });
    const gate = w.portals.find(g => g.lair === c.name);
    assert.ok(distance(c, gate) > alertRadius(c));
    Object.assign(pilot, { x: gate.x, y: gate.y, spawnProtectTimer: 0 });
    stepNeutrals(w, .05);
    assert.equal(c.aggroTargetId, null);
    pilot.x = c.x + 110;
    pilot.y = c.y;
    stepNeutrals(w, .05);
    assert.ok(c.aoeWindup > .5);
    assert.ok(!c.strike);
    const before = pilot.hp;
    stepNeutrals(w, c.aoeWindup);
    assert.equal(pilot.hp, before - c.aoeDmg);
    assert.ok(c.aoeCd > 0);
  }
});

test('the jungle drill starts facing an alert bird with room to evade on either side', () => {
  for (const team of [0, 1]) {
    const w = createPracticeWorld({ scene: 'jungle', team, heroIdx: 1 });
    const pilot = w.getLocalMech(), c = w.neutrals.find(n => n.alive && distance(n, pilot) < 180);
    assert.equal(w.isMechInBush(pilot), false);
    assert.ok(distance(pilot, c) < alertRadius(c));
    const dx = Math.cos(pilot.angle), dy = Math.sin(pilot.angle);
    assert.ok((c.x - pilot.x) * dx + (c.y - pilot.y) * dy > distance(c, pilot) - .1);
    for (const side of [-1, 1]) {
      const x = pilot.x - side * 70 * dy, y = pilot.y + side * 70 * dx;
      assert.ok(!lineBlockedByWalls(pilot.x, pilot.y, x, y, w.obstacles, HEAD_R));
    }
    w.simulate(.01);
    assert.ok(c.strike?.remaining > 0);
  }
});

test('each full-health drill starts in real reach with a clear exit to either side and no gate', () => {
  for (const team of [0, 1]) for (const campKind of kinds) for (const side of [-1, 0, 1]) {
    const w = createPracticeWorld({ scene: 'jungle', team, campKind, heroIdx: 1, coreMod: 0 });
    const c = w.practice.camp, pilot = w.getLocalMech();
    const { angle, hp, x, y } = pilot;
    const name = [campKind, team, side].join('/');
    assert.equal(w.mechs.length, 1);
    assert.equal(c.kind, campKind);
    assert.ok(w.neutrals.includes(c) && c.alive && c.hp === c.maxHp);
    assert.ok(!w.isMechInBush(pilot) && !lineBlockedByWalls(x, y, x, y, w.obstacles, HEAD_R), name);
    assert.ok(distance(c, pilot) < alertRadius(c));
    const facing = (c.x - x) * Math.cos(angle) + (c.y - y) * Math.sin(angle);
    assert.ok(facing > distance(c, pilot) - .1, name);
    let warningTime = null;
    for (let i = 0; i < 100; i++) {
      w.simulate(1 / 60);
      assert.equal(portalAt(w, pilot), null, name);
      if (!c.strike) continue;
      warningTime ??= w.simTime;
      assert.equal(c.strike.x, x);
      assert.equal(c.strike.y, y);
      if (c.strike.remaining <= 0) break;
      if (side && w.simTime - warningTime >= .3) {
        pilot.moveThrottle = 1;
        pilot.targetAngle = pilot.input.angle = angle + side * Math.PI / 2;
      }
    }
    assert.ok(warningTime && c.strike?.remaining <= 0, name);
    assert.equal(pilot.hp, hp - (side ? 0 : c.atkDmg), name);
    assert.equal(c.hp, c.maxHp, name);
  }
});

test('a boss aiming at a fleeing pilot hits the pursuer only if it runs into the marked ground', () => {
  for (const campKind of ['tyrant', 'overlord']) for (const team of [0, 1]) for (const detour of [false, true]) {
    const w = createPracticeWorld({ scene: 'jungle', team, campKind, heroIdx: 1, coreMod: 0 });
    const camp = w.practice.camp, pilot = w.getLocalMech();
    const { x, y, angle } = pilot;
    const pursuer = createMech({
      id: 'player_1', kind: 'remote', playerId: 1, team: 1 - team, heroIdx: 2, angle,
      x: x - 118 * Math.cos(angle), y: y - 118 * Math.sin(angle),
    });
    syncMechMaxHp(pursuer, true);
    w.mechs.push(pursuer);
    for (let i = 0; i < 60 && !camp.strike; i++) w.simulate(1 / 60);
    assert.equal(camp.aggroTargetId, pilot.id);
    assert.ok(camp.strike?.remaining > 0 && !inWildStrike(camp, pursuer));

    // Both runs start the same. After 200 ms the pilot cuts across the
    // warning. The pursuer either follows the turn or keeps going straight.
    pursuer.input.angle = angle;
    pursuer.input.moveThrottle = 1;
    for (let i = 0; i < 60 && camp.strike.remaining > 0; i++) {
      if (i === 12) {
        pilot.moveThrottle = 1;
        pilot.targetAngle = angle + Math.PI / 2;
        if (detour) pursuer.input.angle = pilot.targetAngle;
      }
      w.simulate(1 / 60);
      assert.ok(distance(pilot, pursuer) >= 2 * HEAD_R);
    }
    assert.ok(camp.strike.remaining <= 0);
    assert.deepEqual([camp.strike.x, camp.strike.y], [x, y]);
    assert.equal(pilot.hp, pilot.maxHp);
    assert.equal(pursuer.hp, pursuer.maxHp - (detour ? 0 : camp.atkDmg));
  }
});

test('[slow] both packet sizes reproduce a chase, lock, hit and cancellation on both sides without visitor damage', () => {
  for (const team of [0, 1]) for (const includeSlow of [true, false]) {
    const players = [{ id: 0, team: 1 - team, heroIdx: 2 }, { id: 1, team, heroIdx: 1 }];
    const [host, guest] = players.map(({ id }) => {
      const w = new SimulationWorld();
      w.startMultiplayer({ players, localPlayerId: id });
      w.state = 'playing';
      return w;
    });
    const sync = new GuestSyncState();
    const pilot = host.getHumanMech(1);
    // Check every visible chase and committed warning. Off-screen
    // foraging and pursuit are checked separately on the same wire.
    host.hasSight = () => true;
    const send = () => {
      const sharedCtx = prepareBroadcastContext(host, { includeSlow });
      const world = encodeWorldSnapshot(host, { includeSlow, sharedCtx }, 1);
      const bytes = encodeStateBin({ meta: { round: 1, tick: 1 }, world }, { includeSlow });
      const packet = decodeStateBin(bytes);
      assert.ok(packet && validWorld(packet.world));
      assert.deepEqual(packet.world.hunts, world.hunts);
      assert.equal(decodeStateBin(bytes.slice(0, -1)), null);
      for (let i = 0; i < 2; ++i) sync.applyWorldToSimulation(guest, packet.world, { localId: 1, dt: .04 });
      assert.equal(guest.getLocalMech().hp, pilot.hp);
      return world;
    };
    for (const [i, camp] of host.neutrals.entries()) {
      const other = guest.neutrals[i];
      Object.assign(camp, { hp: camp.maxHp, alive: true, respawnTimer: 0, chasing: true });
      send();
      assert.equal(other.chasing, true);
      const aim = { x: camp.x - 125, y: camp.y + 76, remaining: WILD_STRIKES[camp.kind].windup };
      Object.assign(camp, { strike: aim, chasing: false });
      const snapshot = send();
      assert.equal(other.strike.remaining, aim.remaining);
      for (const bad of [{ phase: 'trace' }, { ...aim, phase: 'strike', x: WORLD_W + 1 },
        { ...aim, phase: 'strike', remaining: aim.remaining + .01 }, { phase: 'push', x: 7 }]) {
        const hunts = snapshot.hunts.slice();
        hunts[i] = bad;
        assert.equal(validWorld({ ...snapshot, hunts }), false);
      }
      const onScreen = sceneForTeam(guest, team).neutrals[i];
      assert.equal(onScreen.strike.x, team ? WORLD_W - aim.x : aim.x);
      assert.equal(onScreen.strike.y, team ? WORLD_H - aim.y : aim.y);
      const view = { time: 0, now: 0, march: new Map(), team, visible: [] };
      const pose = wildMotion(onScreen, view);
      assert.ok(Math.cos(pose.angle) * (team ? 1 : -1) > .7);
      for (const [actual, displayed] of [[.35, .35], [.28, .28], [.001, .01], [0, 0], [-.001, 0], [-.08, -.08]]) {
        camp.strike.remaining = actual;
        send();
        assert.equal(other.strike.remaining, displayed);
      }
      camp.strike = null;
      send();
      assert.equal(other.strike, null);
      assert.equal(other.chasing, false);
    }
  }
});
