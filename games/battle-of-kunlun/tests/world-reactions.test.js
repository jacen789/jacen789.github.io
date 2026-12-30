import test from 'node:test';
import assert from 'node:assert/strict';
import { AIR, coverAt, heatContact } from '../js/core/world-reactions.js';
import { publishField, recentField } from '../js/core/field-events.js';
import { enterCombat, hiddenFrom, hiddenInAir } from '../js/core/team-sight.js';
import { Director } from '../js/core/director.js';
import { hasSiegeWave, isTankingTower } from '../js/core/siege.js';
import { SimulationWorld } from '../js/engine/world.js';
import { collectLocalThreats, createThreatScratch } from '../js/engine/ai-perception.js';
import { stepStructuresAndNeutrals } from '../js/engine/objectives.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { observedField } from '../js/render/scouting.js';
import { fieldMix } from '../js/audio/valley-sound.js';
import { encodeWorldSnapshot, GuestSyncState, prepareBroadcastContext } from '../js/net/sync.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';

function crossing(team = 0) {
  const w = new SimulationWorld();
  const hero = w.startSolo({ team, heroIdx: 10, rosterSeed: 123 });
  const foe = w.mechs.find(m => m.team !== team);
  const gate = w.structures.find(s => s.kind === 'turret' && s.team === foe.team);
  const sign = team ? -1 : 1;
  const point = (offset = 0) => ({ x: 1800 + sign * offset, y: 1800 });
  Object.assign(hero, point(), { spawnProtectTimer: 0, combatDelay: 0 });
  Object.assign(foe, point(420), { spawnProtectTimer: 0, combatDelay: 0 });
  Object.assign(gate, point(222), { atkCd: 1 });
  Object.assign(w, { obstacles: [], bushes: [], structures: [gate], mechs: [hero, foe], neutrals: [], minions: [] });
  return { w, hero, foe, gate, point };
}

test('a common heat contact uses the current water surface and cannot extend a prior cloud', () => {
  for (const water of ['river', 'stream', 'rain', 'flood', 'marsh', 'moving']) {
    const { w, hero } = crossing();
    if (water !== 'river') Object.assign(hero, { x: 450, y: 1800 });
    if (water === 'rain') w.weather.rain = 1;
    if (water === 'moving') hero.frostTimer = 3;
    if (water === 'stream') w.streams.push({ x1: 410, x2: 680, y1: 1800, y2: 1800, radius: 40, life: 1 });
    if (water === 'flood' || water === 'marsh') {
      w.zones.push({ x: 450, y: 1800, radius: 85, delay: 0, kind: water, life: 2, team: -1 });
    }
    const hot = { x: hero.x, y: hero.y };
    heatContact(w, hot);
    const cloud = coverAt(w, hero);
    assert.ok(cloud, water);
    assert.equal(cloud.team, -1);
    stepBeastSkills(w, .6);
    heatContact(w, { x: hero.x, y: hero.y });
    assert.equal(cloud.life, AIR.steam.duration - .6);
    assert.equal(w.zones.filter(z => z.kind === 'steam').length, 1);
    stepBeastSkills(w, 4);
    assert.equal(coverAt(w, hero), null);
  }
  const basin = crossing().w;
  const dry = { x: 600, y: 2100, delay: 0, kind: 'dry', life: 3, team: -1, radius: 80 };
  basin.zones.push(dry);
  stepBeastSkills(basin, .2);
  assert.equal(coverAt(basin, dry), null);
  basin.zones.push({ ...dry, kind: 'flood' });
  basin.simTime += .25;
  stepBeastSkills(basin, .1);
  assert.equal(coverAt(basin, dry).kind, 'steam');
  const { w, point } = crossing();
  w.zones.push({ ...point(), kind: 'bank', life: 3, radius: 94, delay: 0 });
  heatContact(w, point());
  assert.equal(coverAt(w, point()), null);
  heatContact(w, point(), 138);
  const edge = w.zones.find(z => z.kind === 'steam');
  assert.ok(edge && Math.hypot(edge.x - 1800, edge.y - 1800) > 94);
});

test('either team can lose real gate lock and cover, but heat, body collision and exposure remain', () => {
  for (const team of [0, 1]) {
    const { w, hero, foe, gate, point } = crossing(team);
    const events = [];
    w.onFieldEvent = e => events.push(e.kind);
    stepStructuresAndNeutrals(w, .016);
    assert.equal(gate.lockedTargetId, hero.id);
    Object.assign(gate, { tankId: hero.id, lastTargetId: hero.id, targetHeatStacks: 2, heatResetTimer: 2 });
    assert.ok(isTankingTower(w, gate));
    heatContact(w, point());
    assert.equal(isTankingTower(w, gate), false);
    assert.equal(hiddenFrom(w, hero, foe.team), true);
    w.minions.push({ ...point(152), team: foe.team, alive: true });
    assert.equal(hiddenFrom(w, hero, foe.team), false);
    w.minions.length = 0;
    const field = observedField(w, foe.team);
    assert.ok(!field.mechs.includes(hero));
    assert.equal(w.mechs.length, 2);
    stepStructuresAndNeutrals(w, .016);
    assert.equal(gate.lockedTargetId, null);
    assert.equal(gate.tankId, null);
    assert.equal(gate.targetHeatStacks, 2);
    assert.deepEqual(events, ['steam', 'lostLock']);
    enterCombat(hero);
    stepStructuresAndNeutrals(w, .016);
    assert.equal(gate.lockedTargetId, hero.id);
    hero.combatDelay = 0;
    Object.assign(foe, point(145));
    assert.equal(hiddenFrom(w, hero, foe.team), false);
    assert.equal(hiddenFrom(w, foe, hero.team), false);
    w.obstacles.push({ x1: 1800 + (team ? -80 : 80), x2: 1800 + (team ? -80 : 80), y1: 1710, y2: 1910, r: 8 });
    assert.equal(hiddenFrom(w, hero, foe.team), true);
  }
});

test('the same medium covers silent soldiers and animals, emitting no target names or unseen cues', () => {
  const { w, hero, foe, gate, point } = crossing();
  const escort = { ...point(26), alive: true, kind: 'minion', team: hero.team };
  const animal = { ...point(-20), alive: true, kind: 'animal' };
  w.minions.push(escort);
  assert.ok(hasSiegeWave(w, gate));
  heatContact(w, point());
  assert.equal(hasSiegeWave(w, gate), false);
  assert.equal(w.hasSight(foe.team, animal), false);
  assert.equal(w.hasSight(foe.team, escort), false);
  escort.flash = .1;
  animal.strike = { remaining: .3 };
  assert.equal(w.hasSight(foe.team, animal), true);
  assert.equal(w.hasSight(foe.team, escort), true);
  const threats = createThreatScratch();
  const sense = () => collectLocalThreats(threats, w, hero, hero.x, hero.y, 700);
  sense();
  assert.equal(threats.cover, coverAt(w, hero));
  const loud = fieldMix(w, hero).rain;
  w.hasSight = () => false;
  sense();
  assert.equal(threats.cover, null);
  assert.equal(observedField(w, hero.team).zones.length, 0);
  assert.ok(fieldMix(w, hero).rain < loud);
  assert.equal(hiddenInAir(w, hero, foe.team), true);
});

test('the local event window is bounded, expires, resets and cannot follow a projection', () => {
  const { w, hero } = crossing();
  w.aiEnabled = true;
  const film = w.cinema = new Director(hero, false);
  film.intro = 0;
  w.camX = hero.x;
  w.camY = hero.y;
  publishField(w, 'lostLock', hero, 1, hero);
  assert.match(film.caption, /白汽/);
  const find = source => recentField(source, 'lostLock', hero, 10, 2, hero);
  assert.equal(find(w).subject, hero.id);
  assert.equal(find({ ...w }), null);
  w.simTime += 3;
  assert.equal(find(w), null);
  publishField(w, 'lostLock', hero, 1, hero);
  for (let i = 0; i < 50; i++) publishField(w, 'foot', hero);
  assert.equal(find(w), null);
  publishField(w, 'lostLock', hero, 1, hero);
  w.startSolo();
  assert.equal(find(w), null);
});

test('both snapshot tiers validate bounded neutral vapour and omit distant fields', () => {
  const w = new SimulationWorld();
  w.startMultiplayer({ players: [{ id: 0, team: 0, heroIdx: 0, name: 'A' },
    { id: 1, team: 1, heroIdx: 3, name: 'B' }], rosterSeed: 122 });
  const local = w.getHumanMech(1);
  w.weather.rain = 1;
  heatContact(w, { x: local.x, y: local.y });
  const host = w.getHumanMech(0);
  heatContact(w, { x: host.x, y: host.y });
  assert.equal(w.hasSight(local.team, w.zones[1]), false);
  for (const includeSlow of [true, false]) {
    const raw = encodeWorldSnapshot(w, { includeSlow }, 1);
    const pack = world => encodeStateBin({ meta: { round: 1, tick: 7, simTime: 910 }, world }, { includeSlow });
    const decoded = decodeStateBin(pack(raw)).world;
    assert.ok(validWorld(decoded));
    assert.equal(decoded.areas.length, 1);
    assert.equal(decoded.h.masked, true);
    assert.deepEqual([decoded.h.x, decoded.h.y, decoded.h.b.length], [0, 0, 0]);
    assert.equal(decoded.r.masked, false);
    const [z] = decoded.areas;
    assert.equal(z.kind, 'steam');
    assert.equal(z.team, -1);
    assert.equal(z.caster, undefined);
    for (const areas of [[{ ...z, radius: z.radius + 1 }], [{ ...z, team: 1 }], Array(AIR.steam.limit + 1).fill(z)]) {
      assert.equal(validWorld({ ...decoded, areas }), false);
      assert.equal(decodeStateBin(pack({ ...raw, areas })), null);
    }
  }
});

test('a shared broadcast cannot disclose hidden positions or hide a visible scout on another seat', () => {
  const players = [{ id: 0, team: 0, heroIdx: 0 }, { id: 1, team: 1, heroIdx: 1 }, { id: 2, team: 0, heroIdx: 2 }];
  const host = new SimulationWorld(), guest = new SimulationWorld();
  host.startMultiplayer({ players, rosterSeed: 739 });
  guest.startMultiplayer({ players, localPlayerId: 1, rosterSeed: 739 });
  const sync = new GuestSyncState();
  const camp = host.neutrals.find(c => c.alive && !c.isBoss);
  const target = host.getHumanMech(0), viewer = host.getHumanMech(1);
  const p = { x: camp.x, y: camp.y };
  Object.assign(target, p, { combatDelay: 0 });
  Object.assign(viewer, { x: p.x + 288, y: p.y });
  host.obstacles = guest.obstacles = [];
  host.weather.rain = 1;
  heatContact(host, p);
  host.minions.push({ x: p.x - 30, y: p.y, serial: 1, kind: 'minion', hp: 20, team: 0, alive: true });
  const ctx = prepareBroadcastContext(host, { includeSlow: true });
  const frame = id => encodeWorldSnapshot(host, { sharedCtx: ctx, includeSlow: true }, id);
  const rival = frame(1);
  assert.equal(rival.minions.length, 0);
  const ally = frame(2);
  assert.equal(ally.minions.length, 1);
  assert.equal(ally.h.x, Math.round(target.x));
  sync.applyWorldToSimulation(guest, rival);
  assert.ok(guest.getHumanMech(0).masked);
  assert.ok(guest.neutrals[host.neutrals.indexOf(camp)].masked);
  Object.assign(viewer, { x: p.x + 108 });
  sync.applyWorldToSimulation(guest, encodeWorldSnapshot(host, {}, 1));
  assert.equal(guest.getHumanMech(0).masked, false);
  assert.equal(guest.minions.length, 1);
  assert.equal(guest.neutrals[host.neutrals.indexOf(camp)].masked, false);
});
