import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER, ROLE_ORDER, MAX_ARENA_MECHS, WORLD_W, WORLD_H, BEAST_SPACING } from '../js/core/constants.js';
import { buildBalanced5v5Roster } from '../js/core/roster.js';
import { getSkillAimSpec } from '../js/core/skill-targeting.js';
import { isOnWater, predictKnockback, holdsGround } from '../js/core/valley.js';
import { AREA_TYPES } from '../js/net/snapshot-decode.js';
import { FIELD_ARTS } from '../js/core/beast-arts.js';
import { evaluateSkills } from '../js/engine/ai-steering.js';
import { artContacts, artLine, artPushes, planArt } from '../js/core/art-targets.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { activateHeroSkill, stepMechSkillTimers } from '../js/engine/skills.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { finishLanding } from '../js/engine/skill-executors.js';
import { stepUnitDash } from '../js/engine/unit.js';
import { basicAttackPlan, performBasicAttack } from '../js/engine/basic-attack.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { damageMech } from '../js/engine/damage.js';
import { SimulationWorld } from '../js/engine/world.js';
import { decodeStateBin, encodeStateBin, validEvent, validWorld } from '../js/net/codec.js';
import { processNetEvents } from '../js/net/events.js';
import { GuestSyncState, encodeWorldSnapshot } from '../js/net/sync.js';
import { sceneForTeam } from '../js/render/team-view.js';

function field(heroIdx, side = 0) {
  const w = createPracticeWorld({ heroIdx, team: side, coreMod: 0 });
  const [pilot, foe, far, ally] = w.mechs;
  w.obstacles = [];
  w.structures = [];
  w.neutrals = [];
  w.barrageArrows = [];
  const sign = side ? -1 : 1;
  const forward = side ? Math.PI : 0;
  function place(m, x, y = 0) {
    Object.assign(m, {
      x: side ? WORLD_W - 430 - x : 430 + x, y: side ? WORLD_H - 1710 - y : 1710 + y,
      combatDelay: 10, body: [], spawnProtectTimer: 0,
    });
  }
  place(pilot, 0);
  place(foe, 179);
  place(far, 540, 300);
  place(ally, 0, 144);
  const cast = (slot, aim = forward) => assert.ok(activateHeroSkill(w, pilot, slot, aim));
  const advance = (seconds, hz = 60) => {
    for (let i = 0; i < Math.round(seconds * hz); i++) stepBeastSkills(w, 1 / hz);
  };
  const land = () => {
    for (let i = 0; i < 32 && pilot.dashTimer > 0; i++) stepUnitDash(w, pilot, .025);
    assert.equal(pilot.dashTimer, 0);
    if (pilot.landing) finishLanding(w, pilot);
  };
  return { w, pilot, foe, far, ally, sign, forward, place, cast, advance, land };
}

function relay(w, player = 1) {
  const raw = encodeWorldSnapshot(w, { includeSlow: true }, player);
  assert.ok(validWorld(raw));
  const packet = encodeStateBin({ meta: { round: 1, tick: 20, simTime: 230 }, world: raw });
  const decoded = decodeStateBin(packet).world;
  assert.ok(validWorld(decoded));
  assert.deepEqual(decoded.areas, raw.areas);
  return decoded;
}

test('twenty choices give two complete teams and a stable, varied draw including every beast', () => {
  const seen = new Set(), draws = new Set();
  const humans = [{ team: 1, heroIdx: 16 }, { team: 0, heroIdx: 19 }];
  for (const role of ROLE_ORDER) assert.equal(HERO_ROSTER.filter(h => role === h.role).length, 4);
  for (let i = 1; i <= 80; i++) {
    const seed = 'SAGE/' + i;
    const { bots } = buildBalanced5v5Roster(humans, seed);
    assert.deepEqual(buildBalanced5v5Roster(humans, seed).bots, bots);
    const all = [...humans, ...bots];
    assert.equal(new Set(all.map(b => b.heroIdx)).size, 10);
    for (const team of [0, 1]) {
      const lineup = all.filter(b => b.team === team);
      assert.equal(lineup.length, 5);
      assert.equal(new Set(lineup.map(b => HERO_ROSTER[b.heroIdx].role)).size, 5);
    }
    for (const b of all) seen.add(b.heroIdx);
    draws.add(bots.map(b => b.heroIdx).join('/'));
  }
  assert.equal(seen.size, 20);
  assert.ok(draws.size > 60);
  const w = new SimulationWorld();
  w.startMultiplayer({ rosterSeed: 'SAGE/2', players: humans.map((p, id) => ({ id, ...p })) });
  const roster = w.activeBotSpecs;
  assert.deepEqual(roster, buildBalanced5v5Roster(humans, 'SAGE/2').bots);
  w.syncArenaRoster();
  assert.deepEqual(w.activeBotSpecs, roster);
  assert.equal(w.mechs.length, MAX_ARENA_MECHS);
});

test('a pebble suppresses water only when it lands, then provides a real return trip and a single shield', () => {
  for (const side of [0, 1]) {
    const { w, pilot, foe, cast, advance, land, place } = field(10, side);
    place(foe, 388);
    foe.frostTimer = 8;
    cast(0);
    advance(.25);
    assert.ok(isOnWater(w, foe));
    advance(.1);
    assert.ok(!isOnWater(w, foe));
    const { x, y } = w.zones[0];
    place(foe, 396, 185);
    const preview = planArt(w, pilot, 1, null, true);
    assert.ok(preview.reach > 380);
    cast(1, null);
    assert.ok(!holdsGround(pilot));
    land();
    assert.ok(Math.hypot(pilot.x - x, pilot.y - y) < 1);
    assert.ok(pilot.shieldTimer > 0 && pilot.shieldCharges === 1);
    assert.ok(!isOnWater(w, pilot));
    advance(5);
    assert.ok(isOnWater(w, pilot));
  }
});

test('three banks, one impact. Changing direction never moves a previously cast shoal', () => {
  for (const rate of [20, 60, 120]) {
    const { w, pilot, foe, cast, advance, place } = field(10);
    place(foe, 230);
    const hp = foe.hp;
    cast(2);
    assert.equal(w.zones.length, 3);
    const x = w.zones[1].x;
    pilot.angle = Math.PI;
    advance(.5, rate);
    const after = foe.hp;
    assert.ok(after < hp);
    advance(1, rate);
    assert.equal(foe.hp, after);
    assert.equal(foe.recentHits, 1);
    assert.equal(w.zones[1].x, x);
    assert.equal(w.zones[1].delay, 0);
  }
});

test('a direct landing keeps the crow’s approach even at a subpixel offset on either side', () => {
  for (const team of [0, 1]) for (const offset of [-1e-10, 0, 1e-10]) {
    const { w, pilot, foe, sign, forward, place, cast, land } = field(10, team);
    place(foe, 220 + offset, offset);
    const plan = planArt(w, pilot, 1, forward, true);
    const [push] = artPushes(w, pilot, plan);
    assert.ok((push.dest.x - foe.x) * sign > 80);
    cast(1);
    land();
    assert.ok(foe.pulsePushX * sign > 80);
    assert.ok(Math.abs(foe.pulsePushY) < .001);
    assert.ok(Math.abs(foe.pulsePushX - (push.dest.x - foe.x)) < .001);
  }
});

test('pinned quills leave the near face and cannot cross it or another wall', () => {
  for (const team of [0, 1]) for (const shape of ['wall', 'cap', 'rock']) {
    const { w, pilot, foe, sign, place, cast, advance } = field(11, team);
    const x = pilot.x + sign * 372, y = pilot.y;
    const wall = shape === 'rock' ? { x, y, r: 34 }
      : { x1: x, y1: y - 240, x2: x, y2: y + (shape === 'cap' ? 0 : 240), r: 34 };
    w.obstacles = [wall];
    place(foe, 114, 180);
    cast(0);
    const pinned = w.zones[1];
    const dest = artLine(w, pinned, pilot, 39);
    assert.ok(Math.abs(pilot.x - dest.x2) < .01);
    const into = artLine(w, pinned, { x: x + sign * 170, y }, 39);
    assert.ok(Math.abs(pinned.x - into.x2) < .01);
    const other = { x: x - sign * 180, y, r: 32 };
    w.obstacles.push(other);
    const blocked = artLine(w, pinned, pilot, 39);
    assert.ok((blocked.x2 - other.x) * sign >= 32);
    assert.ok((pinned.x - blocked.x2) * sign > 64);
    w.obstacles.pop();
    cast(2);
    place(foe, 179);
    advance(.75);
    assert.equal(foe.recentHits, 2, shape);
    assert.equal(w.zones.length, 0);
  }
});

test('a returning quill goes to the current body, can be dodged or blocked, and recalls old pins only once', () => {
  for (const outcome of ['hit', 'dodge', 'wall']) {
    const { w, pilot, foe, cast, advance, place } = field(11);
    cast(0);
    assert.equal(w.zones.length, 3);
    cast(2);
    const hp = foe.hp;
    assert.equal(w.zones.length, 8);
    advance(.5);
    place(pilot, 0, 312);
    place(foe, 250, outcome === 'dodge' ? -270 : 159);
    if (outcome === 'wall') w.obstacles = [{ x: pilot.x + 381, y: pilot.y - 235, r: 170 }];
    advance(.25);
    assert.equal(w.zones.length, 0);
    assert.equal(foe.hp < hp, outcome === 'hit');
    if (outcome === 'hit') assert.equal(foe.recentHits, 4);
    const final = foe.hp;
    advance(1);
    assert.equal(foe.hp, final);
  }
});

test('nine jaws warn before biting, award only one bite, and punish staying on water', () => {
  for (const side of [0, 1]) {
    const { w, foe, far, place, cast, advance } = field(12, side);
    place(foe, 223);
    place(far, 440);
    cast(0);
    advance(.3);
    assert.ok(foe.woundTimer > 0 && isOnWater(w, foe));
    foe.recentHits = foe.recentDamageTimer = foe.focusDamage = 0;
    const hp = foe.hp;
    cast(2);
    assert.equal(w.zones.filter(z => z.kind === 'jaw').length, 9);
    advance(.3);
    assert.equal(foe.hp, hp);
    advance(.1);
    assert.ok(foe.hp < hp);
    assert.equal(far.hp, far.maxHp);
    advance(.6);
    assert.ok(hp - foe.hp > far.maxHp - far.hp);
    assert.equal(foe.recentHits, 1);
  }
});

test('twin bodies cross once. Evaporation checks the water before the dry patch and restores the underlying river', () => {
  const { w, pilot, foe, far, place, cast, advance } = field(13);
  place(foe, 275);
  place(far, 108, 65);
  cast(0);
  assert.ok(foe.maxHp - foe.hp > far.maxHp - far.hp);
  assert.equal(foe.recentHits, 1);
  Object.assign(pilot, { x: 1180, y: 1400 });
  Object.assign(foe, { x: 1400, y: 1400, recentHits: 0, recentDamageTimer: 0, focusDamage: 0 });
  const hp = foe.hp;
  assert.ok(isOnWater(w, foe));
  cast(1);
  advance(.3);
  assert.ok(hp - foe.hp > 20);
  assert.ok(!isOnWater(w, foe));
  w.zones.push({ ...w.zones[0], kind: 'flood', life: 3 });
  assert.ok(!isOnWater(w, foe));
  advance(4.1);
  assert.ok(isOnWater(w, foe));
});

test('a late invader takes damage once. Only a fresh crossing can trigger another push', () => {
  const { w, pilot, foe, ally, cast, advance, place } = field(14);
  place(foe, 404);
  const before = pilot.powerLen;
  cast(1);
  cast(2);
  assert.equal(pilot.powerLen, before);
  place(pilot, 0, -350);
  assert.equal(predictKnockback(w, ally, foe, 117, 600), null);
  assert.ok(predictKnockback(w, pilot, foe, 117, 600));
  place(foe, 134);
  advance(.1);
  assert.ok(foe.pulsePushX > 0);
  const hp = foe.hp;
  assert.ok(hp < foe.maxHp);
  assert.equal(pilot.powerLen, before + 1);
  foe.pulsePushTime = 0;
  advance(.5);
  assert.equal(foe.pulsePushTime, 0, 'remaining inside the ring is not a new entry');
  for (const protectedEntry of [true, false]) {
    place(foe, 411);
    advance(.1);
    place(foe, 130);
    foe.shieldTimer = protectedEntry ? 1 : 0;
    advance(.1);
    assert.equal(foe.pulsePushTime > 0, !protectedEntry);
    assert.equal(foe.hp, hp);
    assert.equal(pilot.powerLen, before + 1);
  }
  advance(4.2);
  assert.ok(predictKnockback(w, ally, foe, 117, 600));
});

test('the stag wets the shore for both sides, stops at a body and launches an amplified push', () => {
  for (const side of [0, 1]) {
    const { w, pilot, foe, cast, advance, land, sign } = field(15, side);
    assert.ok(!isOnWater(w, foe));
    cast(1);
    advance(.3);
    assert.ok(isOnWater(w, foe));
    cast(0);
    assert.ok(holdsGround(pilot));
    land();
    assert.ok(Math.abs((foe.x - pilot.x) * sign - BEAST_SPACING) < 1);
    assert.ok(foe.pulsePushX * sign > 148);
  }
});

test('the leopard takes half a second to coil, keeps the long hook after a rush and cannot pull through stone', () => {
  const { w, pilot, foe, cast, land, place } = field(16);
  place(foe, 355);
  pilot.lastSpeed = 0;
  stepMechSkillTimers(w, pilot, .48);
  assert.equal(getSkillAimSpec(pilot, 0, w).range, 232);
  stepMechSkillTimers(w, pilot, .03);
  assert.equal(getSkillAimSpec(pilot, 0, w).range, 402);
  w.obstacles = [{ x: pilot.x + 130, y: pilot.y, r: 38 }];
  cast(0);
  assert.equal(foe.hp, foe.maxHp);
  w.obstacles = [];
  cast(1);
  land();
  pilot.lastSpeed = 163;
  stepMechSkillTimers(w, pilot, .2);
  assert.equal(getSkillAimSpec(pilot, 0, w).range, 402);
  stepMechSkillTimers(w, pilot, 1.5);
  assert.equal(getSkillAimSpec(pilot, 0, w).range, 232);
});

test('only a long hook hitting a beast and the first interception of a cast grant experience', () => {
  for (const side of [0, 1]) {
    for (const range of [120, 310, 480]) {
      const { pilot, foe, far, place, cast } = field(16, side);
      place(foe, range);
      place(far, range - 92);
      const before = pilot.powerLen;
      pilot.tailReadyTimer = range > 120 ? 1 : 0;
      if (range > 402) place(far, range + 90);
      cast(0);
      assert.equal(pilot.powerLen, before + (range === 310 ? 1 : 0));
      if (range === 310) assert.ok(foe.hp < foe.maxHp && far.hp < far.maxHp);
    }
    const { w, pilot, cast, advance } = field(17, side);
    const before = pilot.powerLen;
    cast(1);
    assert.equal(pilot.powerLen, before);
    for (let i = 0; i < 3; i++) {
      w.barrageArrows.push({ x: pilot.x + 70, y: pilot.y, ownerTeam: 1 - side });
      advance(.2);
      assert.equal(w.barrageArrows.length, 0);
      assert.equal(pilot.powerLen, before + 1);
    }
  }
});

test('the hunter catches only hostile projectiles and refreshes the pounce only for already wounded prey', () => {
  for (const injured of [true, false]) {
    const { w, pilot, foe, far, cast, land, place } = field(17);
    place(foe, 300);
    place(far, 210, 149);
    far.hp = far.maxHp;
    foe.hp = foe.maxHp * (injured ? .4 : .57);
    const missile = { x: pilot.x + 98, y: pilot.y };
    w.barrageArrows.push({ ...missile, ownerTeam: 0 }, { ...missile, ownerTeam: 1 });
    pilot.skillCooldowns[0] = 4;
    cast(1);
    assert.deepEqual(w.barrageArrows, [{ ...missile, ownerTeam: 0 }]);
    assert.ok(pilot.hasteTimer > 0);
    assert.equal(pilot.skillCooldowns[0], 2);
    cast(2, null);
    assert.equal(pilot.landing.skill.id, 'hunt');
    assert.ok(!holdsGround(pilot));
    land();
    assert.equal(pilot.skillCooldowns[0] === 0, injured);
    assert.equal(far.hp, far.maxHp);
  }
});

test('three timed steps follow the dancer and refresh only the first slot', () => {
  const { w, pilot, ally, cast, advance, place } = field(18);
  cast(2);
  pilot.skillCooldowns[0] = 4;
  pilot.skillCooldowns[1] = 9;
  const hp = ally.hp;
  advance(1.15);
  assert.equal(ally.hp, hp);
  advance(.1);
  assert.equal(ally.hp, hp + 11);
  assert.equal(pilot.skillCooldowns[0], 0);
  place(pilot, 400, 0);
  pilot.skillCooldowns[0] = 5;
  advance(1.2);
  assert.equal(pilot.skillCooldowns[0], 0);
  assert.equal(ally.hp, hp + 11);
  place(ally, 410, 128);
  advance(1.2);
  assert.equal(ally.hp, hp + 22);
  assert.equal(pilot.skillCooldowns[1], 9);
  assert.equal(w.zones.length, 0);
});

test('one life bond saves a single ally once, never leaks across death or stacks extensions', () => {
  const { w, pilot, foe, ally, cast } = field(19);
  ally.hp = 5;
  assert.equal(planArt(w, pilot, 1).target, ally);
  cast(1);
  assert.equal(ally.graceTimer, 2.4);
  assert.ok(!(pilot.graceTimer > 0));
  for (let i = 0; i < 2; i++) {
    pilot.skillCooldowns[2] = 0;
    cast(2);
    assert.equal(ally.graceTimer, 3.8);
  }
  ally.hp = 1;
  assert.ok(!damageMech(w, ally, 50, foe.id).killed);
  assert.equal(ally.hp, 24);
  assert.equal(ally.graceTimer, 0);
  assert.ok(!ally.dead && !foe.kills);
  assert.ok(damageMech(w, ally, 40, foe.id, 'test', { ignoreBurstCap: true }).killed);
  assert.equal(ally.graceTimer, 0);
});

test('a late guest sees each spell footprint and the right dash in a rotated battlefield', () => {
  const effects = HERO_ROSTER.flatMap(h => h.skills).filter(s => s.field);
  assert.ok(AREA_TYPES.length <= 32, 'a field tag has five bits for hero and wild art identity');
  assert.equal(effects.length, Object.keys(FIELD_ARTS).length);
  for (const sk of effects) assert.equal(FIELD_ARTS[sk.id], sk);
  for (let index = 10; index < 20; index++) {
    for (const slot of [0, 1, 2]) {
      const { w, pilot, cast, advance } = field(index);
      w.duelMode = true;
      cast(slot, null);
      advance(.1);
      const decoded = relay(w);
      assert.equal(decoded.h.rm, index);
      const guest = createPracticeWorld({ heroIdx: index, team: 0, coreMod: 0 });
      const sync = new GuestSyncState();
      sync.applyWorldToSimulation(guest, decoded);
      const host = guest.getHumanMech(0);
      assert.equal(host.heroIdx, index);
      assert.equal(host.landing?.skill?.id, pilot.landing?.skill?.id);
      assert.equal(holdsGround(host), holdsGround(pilot));
      const turned = sceneForTeam(guest, 1);
      assert.equal(turned.zones.length, w.zones.length);
      for (let i = 0; i < w.zones.length; i++) {
        const zone = turned.zones[i];
        assert.equal(zone.kind, w.zones[i].kind);
        assert.equal(zone.x, WORLD_W - Math.round(w.zones[i].x));
        assert.equal(zone.y, WORLD_H - Math.round(w.zones[i].y));
        assert.equal(zone.team, w.zones[i].team);
        assert.equal(zone.radius, w.zones[i].radius);
        assert.equal(zone.caster, undefined);
        assert.equal(zone.seen, undefined);
      }
    }
  }
});

test('all ten new heroes fit together on the wire without a four-bit alias or extra seats', () => {
  const w = new SimulationWorld();
  const ids = [19, 16, 11, 12, 14, 17, 18, 15, 13, 10];
  const players = ids.map((heroIdx, id) => ({ id, heroIdx, team: id % 2, name: String(id) }));
  w.startMultiplayer({ players });
  for (const m of w.mechs) {
    m.spawnProtectTimer = 0;
    assert.ok(activateHeroSkill(w, m, 2));
  }
  for (const p of players.slice(1)) {
    const decoded = relay(w, p.id);
    assert.equal(decoded.h.rm, 19);
    assert.equal(decoded.r.rm, p.heroIdx);
    assert.deepEqual(decoded.en.map(e => e.s).sort(), ids.filter(v => v !== 19 && v !== p.heroIdx).sort());
    assert.ok(!validWorld({ ...decoded, en: [...decoded.en, decoded.en[0]] }));
    assert.ok(!validWorld({ ...decoded, r: { ...decoded.r, rm: 20 } }));
    const area = decoded.areas[0];
    for (const patch of [{ artId: 'missing' }, { artId: area.artId === 'dance' ? 'coil' : 'dance' }, { kind: 'bad' }, { delay: -1 }, { radius: Infinity }, { x: WORLD_W + 1 }, { life: 15 }]) {
      assert.ok(!validWorld({ ...decoded, areas: [{ ...area, ...patch }] }));
    }
  }
  const ev = { id: 1, k: 'fx', who: 2, x: 1200, y: 1200, fx: 'botKill',
    c: { killerTeam: 1, killerHeroIdx: 19, victimTeam: 0, victimHeroIdx: 18 } };
  assert.ok(validEvent(ev));
  assert.ok(!validEvent({ ...ev, c: { ...ev.c, killerHeroIdx: 20 } }));
});

test('the preview of each forced movement matches the host on both banks, including new surfaces', () => {
  for (const side of [0, 1]) for (const [index, slot] of [
    [10, 2], [11, 1], [12, 1], [14, 0], [14, 2], [15, 0], [15, 1],
    [15, 2], [16, 0], [16, 2], [18, 1], [19, 0],
  ]) {
    const { w, pilot, foe, cast, advance, land, place, forward } = field(index, side);
    const label = [index, slot, side].join('/');
    place(foe, index === 19 ? 215 : index === 15 && slot === 1 ? 266 : 145);
    const plan = planArt(w, pilot, slot, forward, true);
    const [push] = artPushes(w, pilot, plan);
    assert.ok(push && push.target === foe, label);
    if (index === 15 && slot !== 0) assert.ok(push.dest.wet, label);
    if (index === 15 && slot === 1) {
      assert.ok(Math.abs(push.dest.x - foe.x) > 90);
      assert.ok(Math.abs(push.dest.x - pilot.x) < Math.abs(foe.x - pilot.x));
    }
    const before = [foe.x, foe.y];
    cast(slot);
    if (plan.end) land();
    advance(.93);
    assert.ok(foe.pulsePushTime > 0, label);
    assert.ok(Math.hypot(push.dest.x - before[0] - foe.pulsePushX,
      push.dest.y - before[1] - foe.pulsePushY) < .02, label);
  }
});

test('a water shield requires real contact with a wet beast, not just standing in water', () => {
  for (const outcome of ['dry', 'none', 'shield', 'bank', 'wet']) {
    const { w, pilot, foe, cast, place, land } = field(15);
    const zone = { x: foe.x, y: foe.y, life: 3, delay: 0, radius: 185 };
    if (outcome !== 'dry') w.zones.push({ ...zone, kind: 'flood' });
    if (outcome === 'none') place(foe, 520);
    if (outcome === 'shield') foe.shieldTimer = 1;
    if (outcome === 'bank') w.zones.push({ ...zone, kind: 'bank' });
    pilot.hp -= 33;
    const hp = pilot.hp;
    cast(0);
    land();
    assert.equal(pilot.shieldTimer > 0, outcome === 'wet', outcome);
    assert.equal(pilot.hasteTimer > 0, outcome === 'wet', outcome);
    assert.equal(pilot.healingDone, outcome === 'wet' ? 17 : 0, outcome);
    if (outcome === 'shield') assert.ok(pilot.hp < hp, 'the defending turtle reflects the charge');
  }
});

test('rescue experience is paid once per treatment or beat, never on a self-heal or empty cast', () => {
  for (const index of [18, 19]) {
    const { w, pilot, foe, ally, cast, place, advance } = field(index);
    place(foe, 550);
    ally.hp = ally.maxHp;
    pilot.hp -= 50;
    const start = pilot.powerLen;
    cast(2);
    advance(3.7);
    assert.equal(pilot.powerLen, start);
    const friend = w.mechs[2];
    place(friend, 131, 0);
    friend.team = pilot.team;
    ally.hp = friend.hp = 20;
    pilot.skillCooldowns[2] = 0;
    cast(2);
    advance(3.7);
    assert.ok(ally.hp > 20 && friend.hp > 20);
    assert.equal(pilot.powerLen, start + (index === 18 ? 3 : 1));
  }
  for (const self of [true, false]) {
    const { w, pilot, foe, ally, cast } = field(19);
    const target = self ? pilot : ally;
    target.hp = 1;
    target.woundTimer = 2;
    const start = pilot.powerLen;
    cast(1);
    assert.equal(target.woundTimer, 0);
    assert.equal(pilot.powerLen, start);
    pilot.skillCooldowns[0] = 4;
    assert.equal(target.hasteTimer, 1.6);
    stepMechSkillTimers(w, target, .2);
    assert.ok(target.hasteTimer < 1.6);
    damageMech(w, target, 8, foe.id);
    assert.equal(target.hasteTimer, 1.6);
    assert.equal(pilot.skillCooldowns[0], self ? 4 : 0);
    assert.equal(target.hp, 24);
    assert.equal(pilot.powerLen - start, self ? 0 : 2);
  }
});

test('the guest sees and clears both the life bond and mobile long hook', () => {
  const { w, pilot, foe, ally, cast } = field(19);
  w.duelMode = true;
  const guest = new SimulationWorld();
  const sync = new GuestSyncState();
  const update = () => sync.applyWorldToSimulation(guest, relay(w));
  ally.hp = 4;
  cast(1);
  foe.tailReadyTimer = 1.3;
  update();
  const patient = () => guest.mechs.find(m => m.heroIdx === ally.heroIdx);
  assert.ok(patient().graceTimer > 2);
  assert.ok(guest.getHumanMech(1).tailReadyTimer > 1);
  assert.equal(guest.getHumanMech(0).heroIdx, pilot.heroIdx);
  damageMech(w, ally, 30, foe.id);
  foe.tailReadyTimer = 0;
  update();
  assert.equal(patient().graceTimer, 0);
  assert.ok(Math.abs(patient().hasteTimer - 1.6) < .02);
  assert.equal(guest.getHumanMech(1).tailReadyTimer, 0);
});

test('mage attacks read the surface when the third shot lands, including a bank over floodwater', () => {
  function element(hero, surface, combo = 2) {
    const { w, pilot, foe } = field(hero);
    pilot.attackCombo = combo;
    assert.ok(performBasicAttack(w, pilot, 0));
    const pool = { x: foe.x, y: foe.y, radius: 150, delay: 0, life: 4, kind: 'flood' };
    if (surface !== 'dry') w.zones.push(pool);
    if (surface === 'bank') w.zones.push({ ...pool, kind: 'bank' });
    for (let i = 0; i < 30; i++) stepBarrageArrows(w, 1 / 60);
    assert.ok(foe.hp < foe.maxHp);
    return { lost: foe.maxHp - foe.hp, slow: foe.voltStunTimer > 0, wound: foe.woundTimer > 0 };
  }
  assert.equal(element(4, 'dry').slow, true);
  assert.equal(element(5, 'wet').wound, true);
  assert.equal(element(12, 'wet', 1).wound, false);
  assert.equal(element(12, 'dry').wound, true);
  assert.equal(element(12, 'wet').slow, true);
  assert.equal(element(12, 'bank').slow, false);
  const wet = element(13, 'wet');
  assert.equal(wet.slow, false);
  const land = element(13, 'dry');
  assert.ok(land.lost > wet.lost);
  assert.deepEqual(element(13, 'bank'), land);
});

test('five tails can wound two opponents in a sweep but earn only one refund and no warrior rewards', () => {
  for (const team of [0, 1]) {
    const { w, pilot, foe, far, place, forward } = field(3, team);
    place(foe, 134, -53);
    place(far, 96, 70);
    pilot.hp -= 47;
    const hp = pilot.hp;
    pilot.attackCombo = 2;
    pilot.skillCooldowns = [4, 2, 17];
    w.barrageArrows.push({ x: foe.x, y: foe.y, ownerTeam: foe.team });
    assert.ok(performBasicAttack(w, pilot, forward));
    assert.ok(foe.hp < foe.maxHp && far.hp < far.maxHp);
    assert.equal(foe.woundTimer, 1.2);
    assert.equal(far.woundTimer, 1.2);
    assert.deepEqual(pilot.skillCooldowns, [3.6, 1.6, 17]);
    assert.equal(pilot.hp, hp);
    assert.equal(w.barrageArrows.length, 1);
    assert.equal(w.slashArcs.length, 1);
    assert.equal(w.slashArcs[0].style, 'ghost');
  }
});

test('a bite can be body-blocked, cannot reach through rock, and finishes a wounded victim up close', () => {
  const { w, pilot, foe, far, place } = field(17);
  place(foe, 72);
  place(far, 130);
  far.hp = far.maxHp;
  pilot.attackCombo = 2;
  assert.ok(performBasicAttack(w, pilot, 0));
  const base = foe.maxHp - foe.hp;
  assert.ok(base > 0);
  assert.equal(far.hp, far.maxHp);
  assert.equal(w.barrageArrows.length, 0);
  place(foe, 184);
  far.hp = 42;
  const bite = () => {
    pilot.attackCd = 0;
    pilot.attackCombo = 2;
    return performBasicAttack(w, pilot, 0);
  };
  w.obstacles.push({ x: pilot.x + 59, y: pilot.y, r: 17 });
  assert.ok(bite());
  assert.equal(far.hp, 42);
  w.obstacles.length = 0;
  assert.ok(bite());
  assert.ok(42 - far.hp > base && far.woundTimer > 0);
  assert.equal(foe.maxHp - foe.hp, base);
});

test('the tail regains its reach at rest and after a dash, while fox fire remains a projectile', () => {
  const { w, pilot, foe, place, cast, land } = field(16);
  place(foe, 254);
  Object.assign(pilot, { tailReadyTimer: 0, coilRest: 0, lastSpeed: 99 });
  const range = () => basicAttackPlan(w, pilot, 0).range;
  assert.equal(range(), 207);
  assert.ok(performBasicAttack(w, pilot, 0));
  assert.equal(foe.hp, foe.maxHp);
  pilot.lastSpeed = 0;
  pilot.moveThrottle = 0;
  for (let i = 0; i < 35; i++) stepMechSkillTimers(w, pilot, 1 / 60);
  assert.equal(range(), 259);
  pilot.attackCd = 0;
  assert.ok(performBasicAttack(w, pilot, 0));
  assert.ok(foe.hp < foe.maxHp);
  pilot.tailReadyTimer = 0;
  cast(1);
  land();
  assert.equal(range(), 259);
  const fox = field(7);
  assert.ok(performBasicAttack(fox.w, fox.pilot, 0));
  assert.equal(fox.w.barrageArrows[0].aaHero, 'decoy');
  assert.equal(fox.w.slashArcs.length, 0);
});

test('each close attack replays its beast, arc, reach and direction once, including shared bot seats', () => {
  for (const hero of HERO_ROSTER.filter(h => h.attack.melee)) {
    for (const combo of [0, 2]) {
      const { w, pilot } = field(hero.idx);
      w.duelMode = true;
      const bot = { ...pilot, playerId: -1, kind: 'bot', attackCombo: combo,
        tailReadyTimer: combo, spellbladeTimer: combo ? 0 : 1 };
      assert.ok(performBasicAttack(w, bot, -2.93));
      const { fx, x, y, pid: who, val: c } = w.netEvents.find(ev => ev.fx === 'aaSlash');
      const ev = { id: 8, k: 'fx', who, x, y, fx, c };
      assert.ok(validEvent(ev));
      for (const bad of [-1, null, 0, c + .5, 1e20]) assert.equal(validEvent({ ...ev, c: bad }), false);
      const guest = new SimulationWorld();
      processNetEvents({ seenEventId: 7, world: guest }, [ev, ev]);
      assert.equal(guest.slashArcs.length, 1);
      const [actual] = guest.slashArcs;
      const [expected] = w.slashArcs;
      assert.ok(Math.abs(actual.angle - expected.angle) < .004);
      assert.deepEqual({ ...actual, angle: expected.angle }, expected);
      assert.equal(actual.style, hero.skill);
    }
  }
});

test('each ranged attack preserves its beast, third shot and enchantment across the shared bot seat', () => {
  const { w, pilot } = field(0);
  w.duelMode = true;
  const ranged = HERO_ROSTER.filter(h => !h.attack.melee);
  for (const hero of ranged) {
    for (const combo of [0, 2]) {
      const bot = { ...pilot, heroIdx: hero.idx, role: hero.role, ownSkill: hero.skill, playerId: -1,
        kind: 'bot', attackCd: 0, attackCombo: combo, spellbladeTimer: hero.idx % 2 };
      assert.ok(performBasicAttack(w, bot, 0));
    }
  }
  const guest = new SimulationWorld();
  const shot = relay(w);
  new GuestSyncState().applyWorldToSimulation(guest, shot);
  const identity = a => [a.ownerIdx, a.aaHero, a.aaHeroIdx, a.color, a.empowered, a.spellblade];
  assert.ok(guest.barrageArrows.every(a => a.ownerIdx === 15));
  assert.equal(guest.barrageArrows.length, 2 * ranged.length);
  assert.deepEqual(guest.barrageArrows.map(identity), w.barrageArrows.map(identity));
  assert.equal(validWorld({ ...shot, ar: [300, 150, 0, 21 << 8], heights: [30] }), false);
  assert.equal(validWorld({ ...shot, ar: [300, 150, 0], heights: [] }), false);
});

test('a point blank bolt that lands between snapshots leaves one mirrored contact and no live projectile', () => {
  for (const team of [0, 1]) {
    const { w, pilot, foe, place, forward } = field(13, team);
    w.duelMode = true;
    place(foe, 92);
    pilot.attackCombo = 2;
    pilot.spellbladeTimer = 1;
    assert.ok(performBasicAttack(w, pilot, forward));
    stepBarrageArrows(w, .05);
    stepBarrageArrows(w, .05);
    assert.ok(foe.hp < foe.maxHp);
    assert.equal(w.barrageArrows.length, 0);
    const effects = w.netEvents.filter(ev => ev.fx === 'contact');
    assert.equal(effects.length, 1);
    const [{ fx, x, y, pid: who, val: c }] = effects;
    const ev = { id: 8, k: 'fx', who, x, y, fx, c };
    assert.equal(validEvent(ev), true);
    for (const invalid of [{ heroIdx: 20 }, { heroIdx: 2 }, { angle: 91 }, { distance: -1 }, { team: 2 }]) {
      assert.equal(validEvent({ ...ev, c: { ...c, ...invalid } }), false);
    }
    const guest = new SimulationWorld();
    processNetEvents({ seenEventId: 7, world: guest }, [ev, ev]);
    assert.equal(guest.castFlares.length, 1);
    assert.equal(guest.barrageArrows.length, 0);
    const [mark] = guest.castFlares;
    assert.deepEqual(mark, w.castFlares.find(f => f.kind === 'contact'));
    assert.equal(mark.aaHero, 'drought');
    assert.ok(mark.empowered && mark.spellblade);
    assert.equal(mark.ownerTeam, team);
    assert.equal(sceneForTeam(guest, 1).castFlares[0].x, WORLD_W - mark.x);
    guest.stepVFX(.17);
    assert.equal(guest.castFlares.length, 0);
  }
  const { w, pilot, foe, place } = field(13);
  w.duelMode = true;
  place(foe, 310);
  assert.ok(performBasicAttack(w, pilot, 0));
  for (let i = 0; i < 30; i++) stepBarrageArrows(w, 1 / 60);
  assert.ok(foe.hp < foe.maxHp);
  assert.ok(!w.netEvents.some(ev => ev.fx === 'contact'));
});

test('one-use shields suppress the push arrow on contact, including on a non-turtle', () => {
  const { w, pilot, foe, forward, cast } = field(14);
  foe.ownSkill = 'drought';
  const plan = planArt(w, pilot, 0, forward, true);
  assert.equal(artPushes(w, pilot, plan).length, 1);
  foe.shieldTimer = 1;
  assert.equal(artPushes(w, pilot, plan).length, 0);
  cast(0);
  assert.equal(foe.hp, foe.maxHp);
  assert.ok(!(foe.pulsePushTime > 0));
});

test('levelled reaches agree between preview, targeting and resolution without changing other players', () => {
  for (const team of [0, 1]) {
    for (const [hero, slot, range, coiled] of [[14, 0, 375], [16, 0, 531, true], [17, 2, 515], [19, 1, 456]]) {
      const { w, pilot, foe, ally, forward, place, cast, land } = field(hero, team);
      if (coiled) pilot.tailReadyTimer = .75;
      const aim = slot === 1 ? null : forward;
      const small = planArt(w, pilot, slot, aim, true);
      assert.ok(small.range < range);
      pilot.powerLen = 160;
      if (slot === 1) {
        ally.hp = 5;
        place(ally, range);
      } else {
        place(foe, range);
      }
      const big = planArt(w, pilot, slot, aim, true);
      assert.ok(big.range >= range);
      assert.equal(big.range, getSkillAimSpec(pilot, slot, w).range);
      cast(slot, aim);
      if (slot === 1) assert.ok(ally.graceTimer > 0);
      else {
        if (hero === 17) {
          assert.equal(pilot.landing.x, big.end.x);
          assert.equal(pilot.landing.radius, big.sk.radius);
          land();
        }
        assert.ok(foe.hp < foe.maxHp, big.sk.name);
      }
      pilot.powerLen = 5;
      assert.equal(planArt(w, pilot, slot, aim, true).range, small.range);
    }
  }
});

test('only the turtle can retaliate, clear projectiles and recover basic skill cooldowns when a shield breaks', () => {
  for (const hero of HERO_ROSTER) {
    const { w, pilot, foe, place } = field(hero.idx);
    w.duelMode = true;
    place(foe, 111);
    Object.assign(pilot, { powerLen: 160, shieldTimer: 2, shieldCharges: 1, skillCooldowns: [4, 6, 9] });
    w.barrageArrows = [{ x: pilot.x, y: pilot.y, owner: foe.id, ownerTeam: foe.team }];
    const hp = foe.hp;
    const hit = damageMech(w, pilot, 40, foe.id);
    assert.ok(hit.blocked && hit.dmg === 0);
    assert.equal(pilot.shieldTimer, 0);
    const turtle = hero.skill === 'shield';
    assert.equal(foe.hp < hp, turtle, hero.name);
    assert.equal(w.barrageArrows.length, turtle ? 0 : 1, hero.name);
    assert.deepEqual(pilot.skillCooldowns, turtle ? [2, 4, 9] : [4, 6, 9], hero.name);
    const event = w.netEvents.find(e => e.fx === (turtle ? 'shield' : 'block'));
    assert.ok(event);
    const packet = { id: 8, k: 'fx', who: 0, x: event.x, y: event.y, fx: event.fx, c: event.val };
    assert.ok(validEvent(packet));
    if (turtle) continue;
    const guest = new SimulationWorld();
    processNetEvents({ seenEventId: 7, world: guest, localId: 1 }, [packet, packet]);
    assert.equal(guest.shockwaves.length, 0, hero.name);
    assert.ok(damageMech(w, pilot, 12, foe.id).dmg > 0, hero.name);
  }
});

test('the stag gains the same stride on either team’s water and loses it on a bank without stacking haste', () => {
  for (const side of [0, 1]) {
    const { w, pilot, foe } = field(15, side);
    const speed = () => w.getMechSpeedPx(pilot);
    const run = speed();
    const enemy = w.getMechSpeedPx(foe);
    const surface = { x: pilot.x, y: pilot.y, life: 3, delay: .1, radius: 225, team: foe.team };
    w.zones = [{ ...surface, kind: 'marsh' }];
    assert.equal(speed(), run);
    w.zones[0].delay = 0;
    assert.equal(speed(), run * 1.25);
    assert.equal(w.getMechSpeedPx(foe), enemy);
    pilot.hasteTimer = 1;
    assert.equal(speed(), run * 1.25);
    pilot.hasteTimer = 0;
    w.zones.push({ ...surface, kind: 'bank', delay: 0 });
    assert.equal(speed(), run);
    w.zones[1].life = 0;
    assert.equal(speed(), run * 1.25);
  }
});

test('bots aim at the tower itself even when the siege waypoint is behind their backs', () => {
  for (const side of [0, 1]) {
    const { w, pilot, sign } = field(11, side);
    const tower = { x: pilot.x, y: pilot.y + 237 * sign };
    const plan = {
      nearestOpp: null, nearestOppDist: Infinity,
      target: { kind: 'siege_turret', x: pilot.x - 25 * sign, y: pilot.y, structObj: tower, dist: 237 },
    };
    const action = evaluateSkills(w, pilot, { angle: 0 }, { arrows: [], mineZones: [], allies: [] }, plan, 0);
    assert.ok(action.wantsS1);
    assert.equal(action.aim, Math.PI / 2 * sign);
  }
});

test('the leopard waits to coil only when a clear long hook is safe, then releases without a dash', () => {
  for (const side of [0, 1]) {
    const { w, pilot, foe, sign, forward, place, cast } = field(16, side);
    place(foe, 341);
    const plan = { nearestOpp: foe, nearestOppDist: 341 };
    const threats = { arrows: [], mineZones: [], allies: [] };
    const decide = (extra = {}) => evaluateSkills(w, pilot, { angle: forward }, { ...threats, ...extra }, plan, forward);
    const wait = decide();
    assert.equal(wait.throttle, 0);
    assert.ok(!wait.wantsS1 && !wait.wantsS2 && !wait.wantsUlt);
    const aimed = { x: foe.x, y: foe.y, nx2: pilot.x - sign * 27, ny2: pilot.y, r: 36 };
    assert.equal(decide({ arrows: [aimed] }).throttle, 1);
    assert.equal(decide({ bossAoes: [{ x: pilot.x, y: pilot.y, r: 130 }] }).throttle, 1);
    assert.equal(decide({ structureHazards: [{ x: foe.x, y: foe.y, laserR: 370 }] }).throttle, 1);
    pilot.lastSpeed = 0;
    for (let frame = 0; frame < 31; frame++) stepMechSkillTimers(w, pilot, 1 / 60);
    const action = decide();
    assert.ok(action.wantsS1 && !action.wantsS2);
    assert.equal(action.throttle, 1);
    const before = foe.hp;
    cast(0, action.aim);
    assert.ok(foe.hp < before && foe.pulsePushX * sign < 0);
  }
});

test('bots leave time after the hook, rush to a rescued ally, and target an exposed base past a distant foe', () => {
  for (const side of [0, 1]) {
    for (const index of [14, 19, 8]) {
      const { w, pilot, foe, ally, forward, place, sign } = field(index, side);
      const tower = { x: pilot.x, y: pilot.y + 237 * sign };
      const d = index === 8 ? 650 : 181;
      place(foe, d);
      const plan = {
        nearestOpp: foe, nearestOppDist: d,
        target: { kind: 'siege_base', x: pilot.x - 25 * sign, y: pilot.y, structObj: tower, dist: 237 },
      };
      const threats = { arrows: [], mineZones: [], allies: [], enemies: [foe] };
      if (index === 19) {
        pilot.skillCooldowns[1] = 9;
        threats.allies.push({ x: ally.x, y: ally.y, hpPct: .19, dist: 144 });
      }
      const decide = () => evaluateSkills(w, pilot, { angle: forward }, threats, plan, forward);
      const action = decide();
      assert.ok(action.wantsS1);
      if (index === 8) {
        assert.equal(action.siegeAim, tower);
        assert.equal(action.ultSiegeAim, tower);
      } else {
        assert.ok(!action.wantsS2 && !action.wantsUlt);
        if (index === 19) assert.equal(action.aim, null);
        else {
          assert.equal(action.aim, forward);
          pilot.skillCooldowns[0] = 5;
          assert.ok(decide().wantsS2);
          pilot.skillCooldowns[1] = 10;
          assert.equal(decide().wantsUlt, false, 'a hasty push would undo the hook');
          threats.allies.push({ x: ally.x, y: ally.y, hpPct: .2, dist: 144 });
          assert.ok(decide().wantsUlt, 'create an escape for an injured ally');
          threats.allies.length = 0;
          pilot.skillCooldowns[0] = 2;
          assert.ok(decide().wantsUlt);
        }
      }
    }
  }
});

test('the warden separates a rush from its allies and keeps a lone catch within striking distance', () => {
  for (const side of [0, 1]) {
    const { w, pilot, foe, far, place, cast, forward, sign } = field(14, side);
    const plan = { nearestOpp: foe, nearestOppDist: 180 };
    const threats = { arrows: [], mineZones: [], allies: [], enemies: [foe] };
    const decide = () => evaluateSkills(w, pilot, { angle: forward }, threats, plan, forward);
    place(foe, 180);
    foe.hpPct = .43;
    assert.ok(decide().wantsS1);
    pilot.skillCooldowns = [5, 6, 0];
    assert.equal(decide().wantsUlt, false);
    foe.hpPct = .1;
    assert.ok(decide().wantsUlt, 'finish a wounded opponent');
    foe.hpPct = .7;
    place(far, 0, -190);
    far.dist = 190;
    threats.enemies.push(far);
    const response = decide();
    assert.ok(response.wantsUlt);
    cast(2, response.aim);
    assert.ok(foe.pulsePushX * sign > 0 && far.pulsePushY * sign < 0);
  }
});

test('the hunter can clear a healthy front line for wounded prey, but checks the actual landing tower', () => {
  for (const side of [0, 1]) {
    const { w, pilot, foe, far, place, cast, land, forward, sign } = field(17, side);
    place(foe, 165);
    place(far, 346);
    far.hp = far.maxHp;
    foe.hpPct = 1;
    const plan = { nearestOpp: foe, nearestOppDist: 165 };
    const threats = { arrows: [], mineZones: [], allies: [], enemies: [foe, far] };
    const decide = () => evaluateSkills(w, pilot, { angle: forward }, threats, plan, forward);
    pilot.skillCooldowns[0] = 4;
    assert.equal(decide().wantsUlt, false);
    far.hp = Math.floor(far.maxHp * .41);
    const tower = { kind: 'turret', team: foe.team, x: far.x + 123 * sign, y: far.y, attackRange: 265 };
    w.structures.push(tower);
    assert.equal(decide().wantsUlt, false, 'the farther target is under its own tower');
    w.minions.push({ alive: true, x: far.x, y: far.y, team: side });
    const action = decide();
    assert.ok(action.wantsUlt);
    assert.equal(action.aim, null);
    const health = far.hp;
    cast(2, action.aim);
    land();
    assert.equal(foe.hp, foe.maxHp);
    assert.ok(far.hp < health);
    assert.equal(pilot.skillCooldowns[0], 0);
  }
});

test('a rush can stop outside the tower behind a body, but needs cover for a deeper chase', () => {
  for (const side of [0, 1]) for (const hero of [16, 17]) {
    const { w, pilot, foe, place, sign, forward } = field(hero, side);
    place(foe, 185);
    foe.hpPct = .4;
    const plan = { nearestOpp: foe, nearestOppDist: 185 };
    const threats = { arrows: [], mineZones: [], allies: [], enemies: [foe] };
    const rush = () => {
      const action = evaluateSkills(w, pilot, { angle: forward }, threats, plan, forward);
      return hero === 16 ? action.wantsS2 : action.wantsS1;
    };
    pilot.skillCooldowns = hero === 16 ? [2, 0, 6] : [0, 3, 5];
    const tower = { kind: 'turret', team: foe.team, x: foe.x + 142 * sign, y: foe.y, attackRange: 265 };
    w.structures.push(tower);
    assert.equal(rush(), false);
    tower.x += 60 * sign;
    assert.ok(rush(), 'the body stops the chase in front of the rim');
    tower.x -= 60 * sign;
    w.minions.push({ alive: true, x: foe.x, y: foe.y, team: side });
    assert.ok(rush());
  }
});

test('twin bodies can graze a close or distant foe on tap, but keep a deliberate gap on drag', () => {
  for (const team of [0, 1]) for (const range of [84, 125, 275, 420, 465]) {
    for (const manual of [true, false]) {
      const { w, pilot, foe, forward, place, cast } = field(13, team);
      pilot.coreMod = 1; // No outgoing damage multiplier.
      place(foe, range);
      const aim = manual ? forward : null;
      const preview = planArt(w, pilot, 0, aim, true);
      const cross = range === 275;
      const count = cross ? 2 : manual ? 0 : 1;
      assert.equal(artContacts(foe, preview.sk.radius, pilot, preview.lines), count);
      assert.ok(Math.cos(preview.angle - forward) >= Math.cos(Math.PI / 6) - 1e-8);
      if (manual || cross) assert.equal(preview.angle, forward);
      if (!manual) {
        const action = evaluateSkills(w, pilot, { angle: forward },
          { arrows: [], mineZones: [], allies: [], enemies: [foe] },
          { nearestOpp: foe, nearestOppDist: range }, forward);
        assert.equal(action.wantsS1, true);
        assert.equal(action.aim, null);
      }
      const hp = foe.hp;
      cast(0, aim);
      assert.equal(pilot.castAimAngle, preview.angle);
      const base = [0, preview.sk.dmg, preview.sk.dmg + preview.sk.bonus][count];
      assert.equal(hp - foe.hp, Math.round(base * (isOnWater(w, foe) ? 1 : 1.2)));
    }
  }
});

test('a full ridge still stops both flanks of a tap and hides no bypass behind the preview', () => {
  for (const team of [0, 1]) {
    const { w, pilot, foe, place, cast } = field(13, team);
    place(foe, 425);
    const x = (pilot.x + foe.x) / 2;
    w.obstacles = [{ x1: x, y1: pilot.y - 246, x2: x, y2: pilot.y + 246, r: 32 }];
    const plan = planArt(w, pilot, 0, null, true);
    assert.equal(artContacts(foe, plan.sk.radius, pilot, plan.lines), 0);
    const hp = foe.hp;
    cast(0, null);
    assert.equal(foe.hp, hp);
  }
});

test('a companion carried through the marsh still takes the hit but cannot be wounded by the water until grace ends', () => {
  for (const before of [false, true]) {
    const { w, pilot, foe, ally, cast, advance, place } = field(19);
    place(ally, 109, 0);
    ally.hp = 76;
    const hp = ally.hp;
    Object.assign(foe, { heroIdx: 12, ownSkill: 'venom', skillCooldowns: [0, 0, 0] });
    if (before) cast(1);
    assert.ok(activateHeroSkill(w, foe, 0, Math.PI, 70));
    advance(.35);
    assert.ok(ally.hp < hp);
    assert.ok(isOnWater(w, ally));
    assert.ok(pilot.woundTimer > 0, 'another unprotected companion still receives the wound');
    if (!before) {
      assert.ok(ally.woundTimer > 0);
      cast(1);
    }
    advance(.5);
    assert.ok(ally.graceTimer > 0);
    assert.equal(ally.woundTimer || 0, 0);
    ally.graceTimer = 0;
    advance(.1);
    assert.ok(ally.woundTimer > 0);
  }
});
