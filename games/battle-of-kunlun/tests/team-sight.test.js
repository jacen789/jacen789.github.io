import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationWorld } from '../js/engine/world.js';
import { collectLocalThreats, createThreatScratch } from '../js/engine/ai-perception.js';
import { activateHeroSkill, stepMechSkillTimers } from '../js/engine/skills.js';
import { damageMech } from '../js/engine/damage.js';
import { performBasicAttack, selectBasicAim } from '../js/engine/basic-attack.js';
import { queueSwoop, stepSwoops } from '../js/engine/swoop.js';
import { applyMagneticAimAssist, findAutoAimAngle, salvoTarget } from '../js/core/skill-targeting.js';
import { hiddenFrom, pilotSight } from '../js/core/team-sight.js';
import { HERO_ROSTER, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { MIGU_TREES, BLOOM_RADIUS } from '../js/core/landmarks.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { observedField } from '../js/render/scouting.js';
import { handleNetMessage } from '../js/net/messages.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';
import { encodeWorldSnapshot, GuestSyncState, prepareBroadcastContext } from '../js/net/sync.js';

function position(team, heroIdx = 1) {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team, heroIdx, rosterSeed: 49 });
  const foe = w.mechs.find(m => m.team !== team);
  const scout = w.mechs.find(m => m.team === team && m !== pilot);
  const place = (m, x, y) => Object.assign(m, {
    x, y, dead: false, spawnProtectTimer: 0, ghostTimer: 0, combatDelay: 0,
    targetAngle: 1.4, angle: 1.4, lastSpeed: 0,
  });
  place(pilot, 1100, 1210);
  place(foe, 1440, 1210);
  place(scout, 1450, 1050);
  Object.assign(w, {
    mechs: [pilot, foe], structures: [], fountains: [], minions: [], bushes: [], neutrals: [],
    obstacles: [{ x1: 1220, y1: 1090, x2: 1220, y2: 1330, r: 36 }],
  });
  return { w, pilot, foe, scout };
}

test('a blind corner hides the target from the camera, aim and AI until someone scouts it', () => {
  for (const team of [0, 1]) {
    const { w, pilot, foe, scout } = position(team);
    const file = { team, alive: true, x: 1450, y: 950 };
    const visible = expected => {
      const map = sceneForTeam(observedField(w, team), team);
      assert.equal(map.mechs.some(m => m.id === foe.id), expected);
      assert.equal(w.isMechStealthedFrom(foe, team), false, 'a wall grants no brush bonus');
      assert.equal(findAutoAimAngle(w, pilot), expected ? 0 : 1.4);
      assert.equal(selectBasicAim(w, pilot, 480).angle, expected ? 0 : 1.4);
      assert.equal(applyMagneticAimAssist(w, pilot, .05), expected ? 0 : .05);
      assert.equal(salvoTarget(w, pilot, 760, true), expected ? foe : null);
      assert.equal(salvoTarget(w, pilot, 710, false), null, 'sharing sight cannot pierce stone');
      const threats = collectLocalThreats(createThreatScratch(), w, pilot, pilot.x, pilot.y, 920);
      assert.equal(threats.enemies.length, Number(expected));
    };
    w._camPeek = { x: foe.x, y: foe.y, active: true };
    visible(false);
    w.minions.push(file);
    visible(true);
    file.alive = false;
    visible(false);
    w.mechs.push(scout);
    visible(true);
    scout.dead = true;
    visible(false);
    const tower = { x: 1710, y: 1210, team, attackRange: 265, kind: 'turret' };
    w.structures.push(tower);
    visible(true);
    tower.destroyed = true;
    visible(false);
    w.fountains.push({ x: 1490, y: 1210, team });
    visible(true);
  }
});

test('brush, wall, a long-range manual shot and the fall of a scout are independent', () => {
  const { w, pilot, foe, scout } = position(0);
  w.bushes = [{ x: foe.x, y: foe.y, r: 74 }];
  w.minions = [{ x: foe.x, y: foe.y - 214, team: 0, alive: true }];
  assert.ok(w.hasSight(0, foe) && hiddenFrom(w, foe, 0));
  w.mechs.push(scout);
  assert.ok(!hiddenFrom(w, foe, 0));
  Object.assign(scout, { x: 1175, y: foe.y });
  Object.assign(foe, { x: 1315 });
  w.bushes[0].x = foe.x;
  assert.ok(hiddenFrom(w, foe, 0), 'a nearby scout cannot reveal brush through rock');
  foe.combatDelay = 2.5;
  assert.ok(!hiddenFrom(w, foe, 0));
  w.minions = [];
  assert.ok(hiddenFrom(w, foe, 0));
  pilot.input.attackHeld = true;
  pilot.input.attackAimAngle = 0;
  queueSwoop(w, pilot);
  const shot = w.swoops[0];
  assert.equal(shot.targetId, null);
  assert.equal(shot.angle, 0);
  const hp = foe.hp;
  for (let i = 0; i < 80 && w.swoops.length; i++) stepSwoops(w, 1 / 60);
  assert.ok(shot.fired && foe.hp < hp);
});

test('the team sees still landmarks but no stolen camp health, moving enemies, tower locks or damage numbers', () => {
  const { w, foe } = position(0);
  w.obstacles = [];
  Object.assign(foe, { x: 2150, y: 2320, overlordBuffTimer: 1 });
  const point = { x: foe.x, y: foe.y };
  w.structures = [{ ...point, team: 1, kind: 'turret', lockedTargetId: foe.id, hp: 211, maxHp: 770, underAttackCd: 1 }];
  w.neutrals = [true, false].map(isBoss => ({ ...point, isBoss, alive: true, hp: 300,
    homeX: 2200, homeY: 2280, strike: { x: 2145, y: 2190 }, aggroTargetId: foe.id }));
  w.minions = [{ ...point, team: 1, alive: true }];
  for (const key of ['afterimages', 'popups', 'particles', 'castFlares', 'minimapPings', 'decoys', 'zones']) {
    w[key] = [{ ...point, team: 1 }];
  }
  w.swoops = [
    { ownerTeam: 1, x1: 451, y1: 1210, x2: 1750, y2: 1210 },
    { ownerTeam: 1, x1: 2600, y1: 2620, x2: 1970, y2: 2200 },
  ];
  const field = observedField(w, 0);
  for (const key of ['afterimages', 'popups', 'particles', 'castFlares', 'minimapPings', 'decoys', 'zones', 'minions']) {
    assert.equal(field[key].length, 0);
  }
  assert.equal(field.mechs.length, 1);
  assert.deepEqual(field.swoops, [w.swoops[0]], 'a swoop crossing an ally must stay readable');
  for (const c of field.neutrals) {
    assert.ok(c.obscured && !c.hp && !c.aggroTargetId && !c.strike);
    assert.deepEqual([c.x, c.y], [2200, 2280]);
  }
  assert.ok(field.structures[0].obscured && !field.structures[0].lockedTargetId);
  assert.equal(field.structures[0].hp, undefined);
  assert.equal(w.structures[0].hp, 211);
  assert.equal(w.neutrals[0].aggroTargetId, foe.id);
  assert.equal(w.mechs.length, 2);
});

test('every player and fill-in can break concealment by attacking, and hide again on the next full or fast packet', () => {
  for (const team of [0, 1]) for (const includeSlow of [true, false]) {
    const players = [{ id: 0, team: 1 - team, heroIdx: 2 }, { id: 1, team, heroIdx: 1 },
      { id: 2, team: 1 - team, heroIdx: 3 }];
    const make = id => {
      const w = new SimulationWorld();
      w.startMultiplayer({ players, localPlayerId: id, rosterSeed: 33 });
      w.state = 'playing';
      w.obstacles = [];
      // Keep the five test bushes outside both towers' reveal circles.
      w.bushes = Array.from({ length: 5 }, (_, i) => ({ x: 1200 + 100 * i, y: 1350 + 25 * i, r: 45 }));
      return w;
    };
    const host = make(0), guest = make(1), sync = new GuestSyncState();
    const file = [0, 0];
    for (const m of host.mechs) Object.assign(m, {
      x: 1200 + 100 * file[m.team], y: (m.team === team ? 1680 : 1350) + 25 * file[m.team]++, spawnProtectTimer: 0, ghostTimer: 0,
    });
    let size = 0;
    for (const fired of [false, true, false]) {
      for (const m of host.mechs) m.combatDelay = fired ? 2.3 : 0;
      const sharedCtx = prepareBroadcastContext(host, { includeSlow });
      const world = encodeWorldSnapshot(host, { includeSlow, sharedCtx }, 1);
      const bytes = encodeStateBin({ meta: { round: 1, tick: 2 }, world }, { includeSlow });
      if (size) assert.equal(bytes.byteLength, size);
      size = bytes.byteLength;
      const sample = decodeStateBin(bytes);
      assert.ok(sample && validWorld(sample.world));
      sync.applyWorldToSimulation(guest, sample.world, { localId: 1, dt: .04 });
      for (const w of [host, guest]) {
        assert.equal(w.mechs.length, 10);
        const field = observedField(w, team);
        assert.equal(field.mechs.filter(m => m.team === team).length, 5);
        assert.equal(field.mechs.filter(m => m.team !== team).length, fired ? 5 : 0);
      }
    }
  }
});

test('a committed cast or a basic miss reveals brush for exactly 1.5 s, a rejected input does not', () => {
  for (const team of [0, 1]) for (const slot of [-1, 0, 1, 2]) {
    const { w, pilot, foe } = position(team);
    w.state = 'playing';
    w.obstacles = [];
    w.bushes = [{ x: pilot.x, y: pilot.y, r: 74 }];
    const hidden = () => hiddenFrom(w, pilot, foe.team);
    assert.ok(hidden());
    const act = () => slot < 0 ? performBasicAttack(w, pilot, Math.PI) : activateHeroSkill(w, pilot, slot, Math.PI);
    assert.ok(act(), slot);
    assert.ok(!hidden());
    stepMechSkillTimers(w, pilot, .1);
    assert.equal(act(), false, 'cooldown');
    stepMechSkillTimers(w, pilot, 1.399);
    assert.ok(!hidden());
    stepMechSkillTimers(w, pilot, .001);
    assert.ok(hidden());
    for (const shieldTimer of [0, 1]) {
      pilot.shieldTimer = shieldTimer;
      damageMech(w, pilot, 1, foe.id);
      assert.ok(!hidden());
      stepMechSkillTimers(w, pilot, 1.5);
      assert.ok(hidden());
    }
  }
});

test('fox phasing can deny a hit but never conceals a cast in the brush', () => {
  for (const team of [0, 1]) {
    const { w, pilot, foe } = position(team, 7);
    w.obstacles = [];
    w.bushes = [{ x: pilot.x, y: pilot.y, r: 74 }];
    assert.ok(hiddenFrom(w, pilot, foe.team));
    assert.ok(activateHeroSkill(w, pilot, 2, Math.PI));
    assert.equal(pilot.ghostTimer, 1.5);
    const visible = () => observedField(w, foe.team).mechs.includes(pilot);
    assert.ok(visible());
    const hp = pilot.hp;
    damageMech(w, pilot, 14, foe.id);
    assert.equal(pilot.hp, hp);
    stepMechSkillTimers(w, pilot, .5);
    assert.ok(performBasicAttack(w, pilot, Math.PI));
    assert.equal(pilot.ghostTimer, 1);
    stepMechSkillTimers(w, pilot, 1);
    assert.equal(pilot.ghostTimer, 0);
    assert.ok(visible());
    stepMechSkillTimers(w, pilot, .5);
    assert.ok(!visible());
  }
});

test('idle and out-of-reach camps skip observer scans while hidden attacks stay hidden', () => {
  const { w, pilot } = position(0);
  const camp = { id: 'pool', name: '何罗鱼', kind: 'heluo', x: pilot.x - 100, y: pilot.y,
    r: 24, hp: 168, maxHp: 168, alive: true };
  Object.assign(w, { mechs: [pilot], neutrals: [camp], simTime: 60, obstacles: [] });
  let scans = 0, visible = false;
  w.hasSight = (team, subject) => {
    if (subject !== camp) return true;
    scans++;
    return visible;
  };
  const senses = () => collectLocalThreats(createThreatScratch(), w, pilot, pilot.x, pilot.y, 920);
  const plan = () => w.ai.decideForMech(w, pilot).target?.campObj;
  assert.equal(senses().bossAoes.length, 0);
  assert.equal(scans, 0);
  camp.x = pilot.x + 1100;
  assert.equal(plan(), undefined);
  assert.equal(scans, 0);
  camp.x = pilot.x - 100;
  assert.equal(plan(), undefined);
  assert.ok(scans > 0);
  visible = true;
  assert.equal(plan(), camp);
  Object.assign(camp, { kind: 'tyrant', aoeWindup: .2, aoeRadius: 95 });
  assert.equal(senses().bossAoes[0].source, camp);
  visible = false;
  assert.equal(senses().bossAoes.length, 0);
});

test('every observer sees gradual dusk and dawn on the same open road from either side', () => {
  for (const team of [0, 1]) for (const hero of HERO_ROSTER) {
    const w = createPracticeWorld({ team, heroIdx: hero.idx, coreMod: 0, scene: 'sight' });
    const pilot = w.getLocalMech(), foe = w.practice.lookout;
    const sign = team ? -1 : 1;
    assert.equal(Math.hypot(pilot.x - foe.x, pilot.y - foe.y), 520);
    for (const [sec, range] of [[4, 560], [24, 560], [42, 520], [60, 480], [92, 480], [108, 520], [124, 560]]) {
      updateMatchWeather(w.weather, sec);
      assert.equal(pilotSight(w.weather), range);
      foe.x = pilot.x + sign * range;
      assert.ok(!hiddenFrom(w, foe, team), hero.name);
      foe.x += sign * .01;
      assert.ok(hiddenFrom(w, foe, team), hero.name);
    }
  }
});

test('a strike at night opens the same short window for sight, targeting, the map and decisions', () => {
  for (const team of [0, 1]) {
    const w = createPracticeWorld({ team, heroIdx: 1, coreMod: 0, scene: 'sight', skyIndex: 1 });
    const pilot = w.getLocalMech(), foe = w.practice.lookout;
    const visible = expected => {
      const map = sceneForTeam(observedField(w, team), team);
      assert.equal(map.mechs.some(m => m.id === foe.id), expected);
      assert.equal(salvoTarget(w, pilot, 760, true), expected ? foe : null);
      assert.equal(collectLocalThreats(createThreatScratch(), w, pilot, pilot.x, pilot.y, 920).enemies.length, +expected);
    };
    visible(false);
    performBasicAttack(w, foe, foe.angle);
    visible(true);
    for (let i = 0; i < 89; i++) w.advanceFrame(1 / 60);
    visible(true);
    w.advanceFrame(1 / 60);
    visible(false);
    damageMech(w, foe, 1, pilot.id);
    visible(true);
    const start = foe.x;
    foe.x += team ? -41 : 41;
    visible(false);
    foe.x = start;
    stepMechSkillTimers(w, foe, 1.5);
    visible(false);
    pilot.x += team ? -40 : 40;
    visible(true);
  }
});

test('flower light belongs to the subject, stops at the wall and grants no brush detection', () => {
  for (const team of [0, 1]) {
    const w = createPracticeWorld({ team, heroIdx: 4, coreMod: 0, scene: 'sight', skyIndex: 1 });
    const pilot = w.getLocalMech(), foe = w.practice.lookout;
    const put = (m, x, y) => Object.assign(m, { x: team ? WORLD_W - x : x, y: team ? WORLD_H - y : y });
    // Tree above the top lane, then the matching one on the opposite bank.
    const { x, y } = MIGU_TREES[1];
    put(foe, x, y + BLOOM_RADIUS);
    put(pilot, x - 520, y + BLOOM_RADIUS);
    assert.ok(!hiddenFrom(w, foe, team));
    assert.ok(hiddenFrom(w, pilot, 1 - team));
    assert.equal(w.hasSight(team, { x: foe.x, y: foe.y, combatDelay: 4 }), false);
    put(foe, x, y + BLOOM_RADIUS + 1);
    assert.ok(hiddenFrom(w, foe, team));
    put(foe, x, y + 108);
    put(pilot, x, y - 412);
    assert.ok(hiddenFrom(w, foe, team));
    put(pilot, x - 520, y + 108);
    assert.ok(!hiddenFrom(w, foe, team));
    w.bushes = [...w.bushes, { x: foe.x, y: foe.y, r: 60 }];
    assert.ok(hiddenFrom(w, foe, team));
  }
});

test('the same wave, fountain, tower and allies can still scout at night', () => {
  for (const team of [0, 1]) {
    const { w, pilot, foe, scout } = position(team);
    w.obstacles = [];
    w.weather = updateMatchWeather({}, 90);
    foe.x = pilot.x + 520;
    const unseen = () => hiddenFrom(w, foe, team);
    assert.ok(unseen());
    for (const [list, unit, reach] of [
      [w.mechs, scout, 480], [w.minions, { team, alive: true }, 306],
      [w.structures, { team, attackRange: 265 }, 377], [w.fountains, { team }, 425],
    ]) {
      list.push(Object.assign(unit, { x: foe.x, y: foe.y + reach }));
      assert.equal(unseen(), false);
      unit.y++;
      assert.ok(unseen());
      list.pop();
    }
  }
});

test('accepted host time and exposure bits control the far end of the road on a guest', () => {
  for (const team of [0, 1]) {
    const players = [{ id: 0, team: 1 - team, heroIdx: 2 }, { id: 1, team, heroIdx: 1 }];
    const field = localPlayerId => {
      const w = new SimulationWorld();
      w.startMultiplayer({ players, localPlayerId, rosterSeed: 33 });
      w.state = 'playing';
      w.fountains = [];
      for (const s of w.structures) if (s.kind === 'turret') Object.assign(s, { hp: 0, destroyed: true });
      return w;
    };
    const host = field(0), guest = field(1);
    const sync = new GuestSyncState(), noop = () => {};
    const ctrl = { connected: true, host: false, round: 1, world: guest,
      match: { tick: 0, paused: false, inputEpoch: 0 }, processEvents: noop, syncState: noop,
      sync: { recordStateFrame: (_, data) => sync.applyWorldToSimulation(guest, data, { localId: 1, dt: .04 }) } };
    const row = [0, 0];
    // Keep a full body-width between teammates. A guest separates
    // overlapping actors as part of applying the transmitted positions.
    for (const m of host.mechs) Object.assign(m, {
      x: m.team === team ? 1520 - 78 * row[m.team]++ : 2040 + 78 * row[m.team]++,
      y: 150, spawnProtectTimer: 0, ghostTimer: 0,
    });
    let tick = 0;
    for (const [at, exposed, full] of [[4, false, true], [90, false, false], [90.2, true, false],
        [91, true, true], [91.7, false, false], [127, false, true]]) {
      for (const m of host.mechs) m.combatDelay = exposed ? 2.6 : 0;
      updateMatchWeather(host.weather, at);
      const opts = { includeSlow: full, slowSeq: ++tick };
      const world = encodeWorldSnapshot(host, opts, 1);
      const meta = { round: 1, tick, simTime: at * 1000, paused: false, inputEpoch: 0, phase: 'playing',
        blueKills: 0, redKills: 0, countdown: 0, winner: null, reason: '', events: [] };
      handleNetMessage(ctrl, decodeStateBin(encodeStateBin({ meta, world }, opts)));
      assert.equal(ctrl.match.tick, tick);
      for (const w of [host, guest]) {
        const seen = observedField(w, team).mechs.filter(m => m.team !== team);
        assert.equal(seen.length, exposed || at === 4 || at === 127 ? 1 : 0, 'road at ' + at);
      }
    }
  }
});

test('a visible hostile echo occupies one footprint and disappears behind the ridge on the next read', () => {
  for (const team of [0, 1]) {
    const { w, pilot, foe } = position(team);
    const scratch = createThreatScratch();
    const echo = { x: 1140, y: 1210, team: foe.team, owner: foe.id };
    w.decoys = [echo, { ...echo, team, owner: pilot.id }];
    const visible = () => collectLocalThreats(scratch, w, pilot, pilot.x, pilot.y, 400).echoes;
    assert.deepEqual(visible(), [echo]);
    echo.x = 1380;
    assert.equal(visible().length, 0);
  }
});
