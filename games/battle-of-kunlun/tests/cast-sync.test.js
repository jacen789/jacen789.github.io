import test from 'node:test';
import assert from 'node:assert/strict';
import { BEAST_SPACING, HERO_ROSTER, TEAM_BLUE, TEAM_RED, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { consumeShieldDeflect } from '../js/engine/damage.js';
import { emitShockwave, sendArc } from '../js/engine/world-vfx.js';
import { detonateBlazeMine } from '../js/engine/hazards.js';
import { GuestSyncState, encodeWorldSnapshot, prepareBroadcastContext } from '../js/net/sync.js';
import { projectileHeight, holdsGround } from '../js/core/valley.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { decodeStateBin, encodeStateBin, validEvent, validWorld } from '../js/net/codec.js';
import { flushWorldNetEvents, processNetEvents } from '../js/net/events.js';
import { getSkillAimSpec } from '../js/core/skill-targeting.js';
import { impactPreview } from '../js/render/aim-guides.js';
import { heroActor } from '../js/render/entities.js';

test('[slow] the guest sees each host impact once, with its actual footprint and no second damage calculation', () => {
  for (const hero of HERO_ROSTER) {
    const team = hero.idx % 2 ? TEAM_BLUE : TEAM_RED;
    const settings = { heroIdx: hero.idx, team, coreMod: 0 };
    const host = createPracticeWorld(settings);
    const world = createPracticeWorld(settings);
    host.duelMode = world.duelMode = true;
    const guest = { world, seenEventId: 0 };
    const packets = [];
    const relay = {
      host: true,
      pushFx(fx, who, x, y, c) {
        if (!['takeoff', 'wave', 'wake'].includes(fx)) return;
        const event = { id: packets.length + 1, k: 'fx', fx, who, x, y, c };
        assert.ok(validEvent(event), JSON.stringify(event));
        packets.push(event);
      },
    };
    const pilot = world.getLocalMech();
    const prior = [pilot.hp, pilot.x, pilot.y];
    for (const slot of [0, 1, 2]) {
      castPracticeSkill(host, slot);
      for (let i = 0; i < 32; i++) {
        host.simulate(.025);
        flushWorldNetEvents(relay, host.drainEvents().netEvents);
        processNetEvents(guest, packets);
        processNetEvents(guest, packets);
        if (i === 6 && hero.skill === 'pulse' && slot === 1) {
          const actor = heroActor(pilot, { world, local: pilot, team, time: world.elapsed });
          assert.ok(actor.height > 85, 'the guest also sees the bull in the air');
        }
        world.stepVFX(.025);
      }
    }
    assert.deepEqual([pilot.hp, pilot.x, pilot.y], prior);
    assert.ok(packets.some(e => e.fx === 'wave'));
    assert.equal(world.castFlares.filter(f => f.kind === 'landing').length, 0);
    // Effects expire in both worlds. Replay a burst into an empty renderer
    // to verify type and radius independently from simulation timing.
    const replay = createPracticeWorld(settings);
    processNetEvents({ world: replay, seenEventId: 0 }, packets);
    assert.deepEqual(replay.shockwaves.map(s => [s.style, s.maxRadius]),
      packets.filter(e => e.fx === 'wave').map(e => [e.c.style, e.c.radius]));
    if (['shield', 'pulse', 'barrage', 'frenzy'].includes(hero.skill)) {
      const expected = { shield: 'shield', pulse: 'thunder', barrage: 'tide', frenzy: 'emp' };
      assert.ok(replay.shockwaves.some(s => s.style === expected[hero.skill]));
      assert.ok(replay.castFlares.some(f => f.kind === 'landing'));
    }
    if (hero.skill === 'pulse') assert.ok(replay.castFlares.some(f => f.kind === 'wake'));
  }
});

test('invalid visual cues cannot supply out-of-bounds geometry to the guest renderer', () => {
  const accept = (fx, c) => validEvent({ k: 'fx', id: 1, x: 10, y: 25, who: -1, fx, c });
  assert.ok(!accept('mine', -8));
  assert.ok(!accept('shield', Infinity));
  assert.ok(accept('shield', 0));
  assert.ok(!accept('wave', null));
  assert.ok(!accept('wave', { color: '#adc265', style: 'ice', radius: 1e20 }));
  assert.ok(!accept('takeoff', { team: 3, heroIdx: 0, radius: 150 }));
  assert.ok(!accept('wake', { angle: NaN, distance: 80 }));
});


test('each ultimate retains a distinct visual signature on the wire', () => {
  const styles = new Set();
  for (const hero of HERO_ROSTER) {
    const host = createPracticeWorld({ heroIdx: hero.idx, team: TEAM_BLUE, coreMod: 0 });
    host.duelMode = true;
    castPracticeSkill(host, 2);
    const burst = host.drainEvents().netEvents.findLast(e => e.fx === 'wave');
    assert.equal(burst.val.style, host.shockwaves.at(-1).style);
    styles.add(burst.val.style);
  }
  assert.equal(styles.size, HERO_ROSTER.length);
});

test('mine, deflection and fox echo impacts keep their footprint on the guest', () => {
  const settings = { heroIdx: 7, team: TEAM_BLUE, coreMod: 0 };
  const host = createPracticeWorld(settings), world = createPracticeWorld(settings);
  host.duelMode = true;
  const pilot = host.getLocalMech();
  castPracticeSkill(host, 2);
  host.mechs = [pilot];
  host.drainEvents();
  host.shockwaves = [];
  host.destroyDecoy(0);
  const turtle = createPracticeWorld({ ...settings, heroIdx: 2 }).getLocalMech();
  host.mechs = [turtle];
  consumeShieldDeflect(host, turtle);
  detonateBlazeMine(host, { x: 100, y: 200, r: 161, ownerTeam: TEAM_BLUE, owner: pilot.id });
  emitShockwave(host, 100, 200, 125, '#ff7733', 'blaze', { team: TEAM_RED });
  sendArc(host, pilot, { x: 120, y: 160 }, '#ff7733', 'hook', .3);
  const ctrl = { world, localId: 1, seenEventId: 0, onSound() {}, onVibrate() {} };
  const sent = [];
  flushWorldNetEvents({ host: true, pushFx(fx, who, x, y, c) {
    const event = { k: 'fx', fx, id: sent.length + 1, x, y, who, c };
    assert.ok(validEvent(event), JSON.stringify(event));
    sent.push(event);
  } }, host.drainEvents().netEvents);
  processNetEvents(ctrl, sent);
  processNetEvents(ctrl, sent);
  const bursts = w => w.shockwaves.map(({ x, y, maxRadius, style }) => ({ x, y, maxRadius, style }));
  assert.deepEqual(world.shockwaves.map(s => s.style), ['shadow', 'shield', 'blaze', 'blaze']);
  assert.deepEqual(world.shockwaves.slice(-2).map(s => s.team), [TEAM_BLUE, TEAM_RED]);
  assert.equal(world.vfxArcs.at(-1).team, TEAM_BLUE);
  for (const fx of ['mine', 'link', 'wave']) {
    const e = sent.find(e => e.fx === fx);
    assert.equal(validEvent({ ...e, c: { ...e.c, team: 2 } }), false);
  }
  assert.deepEqual(bursts(world), bursts(host));
});

function relayFrame(host) {
  const sharedCtx = prepareBroadcastContext(host, { round: 1, includeSlow: true, slowSeq: 1 });
  const world = encodeWorldSnapshot(host, { sharedCtx, includeSlow: true }, 1);
  assert.ok(validWorld(world));
  const bin = encodeStateBin({ meta: { round: 1, tick: 12, simTime: 400 }, world }, { includeSlow: true });
  const decoded = decodeStateBin(bin)?.world;
  assert.ok(validWorld(decoded));
  return { raw: world, decoded, bin };
}

test('the opposing guest sees a river, falling talons and raised projectiles on the same ground, including a half turn', () => {
  const settings = { heroIdx: 4, team: TEAM_BLUE, coreMod: 0 };
  const host = createPracticeWorld(settings), guest = createPracticeWorld(settings);
  host.duelMode = guest.duelMode = true;
  const [pilot, , eagle] = host.mechs;
  assert.ok(activateHeroSkill(host, pilot, 0, -.25));
  assert.ok(activateHeroSkill(host, eagle, 1));
  for (let i = 0; i < 5; i++) host.simulate(1 / 60);
  assert.ok(activateHeroSkill(host, eagle, 0, 2.1));
  host.simulate(1 / 60);
  const { decoded, raw } = relayFrame(host);
  assert.equal(decoded.streams.length, 1);
  assert.equal(decoded.groundMarks.length, 1);
  assert.ok(decoded.heights.length > 0);
  assert.deepEqual(decoded.streams, raw.streams);
  assert.deepEqual(decoded.groundMarks, raw.groundMarks);
  const sync = new GuestSyncState();
  sync.applyWorldToSimulation(guest, decoded);
  const field = sceneForTeam(guest, TEAM_RED);
  const [{ x1, y1, x2, y2 }] = raw.streams;
  const [seen] = field.streams;
  assert.deepEqual([seen.x1, seen.y1, seen.x2, seen.y2], [WORLD_W - x1, WORLD_H - y1, WORLD_W - x2, WORLD_H - y2]);
  assert.equal(field.groundMarks[0].x, WORLD_W - raw.groundMarks[0].x);
  assert.equal(field.groundMarks[0].y, WORLD_H - raw.groundMarks[0].y);
  assert.equal(field.barrageArrows[0].height, Math.round(projectileHeight(host.barrageArrows[0])));
  for (const patch of [
    { groundMarks: [{ ...raw.groundMarks[0], x: Infinity }] }, { heights: [999] },
    { streams: [{ ...raw.streams[0], radius: 0 }] }, { streams: [{ ...raw.streams[0], moving: 2 }] },
  ]) assert.equal(!!validWorld({ ...decoded, ...patch }), false);
});

test('joining mid-jump restores charged flight, then clears the pose at landing, without a takeoff event', () => {
  const settings = { heroIdx: 6, team: TEAM_RED, coreMod: 0 };
  const host = createPracticeWorld(settings), guest = createPracticeWorld(settings);
  host.duelMode = guest.duelMode = true;
  const pilot = host.mechs[0];
  castPracticeSkill(host, 1);
  for (let i = 0; i < 12; i++) host.simulate(1 / 60);
  castPracticeSkill(host, 0);
  const { decoded, raw, bin } = relayFrame(host);
  assert.equal(raw.h.motion.landing.charged, true);
  assert.deepEqual(decoded.h.motion, raw.h.motion);
  assert.equal(decodeStateBin(bin.slice(0, -1)), null);
  const invalid = motion => ({ ...decoded, h: { ...decoded.h, motion } });
  assert.ok(!validWorld(invalid({ action: 'dash', time: Infinity })));
  assert.ok(!validWorld(invalid({ ...decoded.h.motion, landing: { ...decoded.h.motion.landing, radius: -1 } })));
  const sync = new GuestSyncState();
  sync.applyWorldToSimulation(guest, decoded);
  const bull = guest.getHumanMech(0);
  assert.equal(holdsGround(bull), false);
  assert.ok(bull.landing.charged);
  const guide = impactPreview(guest, bull, bull.skin.skills[0], getSkillAimSpec(bull, 0, guest), bull);
  assert.equal(guide.points[0], bull.landing);
  assert.equal(guide.strength, bull.skin.skills[0].landingPush);
  assert.equal(bull.landing.radius, pilot.landing.radius);
  assert.ok(heroActor(bull, { world: guest, team: TEAM_BLUE, time: .2 }).height > 100);
  for (let i = 0; i < 19; i++) host.simulate(1 / 60);
  sync.applyWorldToSimulation(guest, relayFrame(host).decoded);
  assert.ok(holdsGround(bull));
  assert.equal(bull.landing, null);
  assert.ok(bull.castAnimTimer > 0);
});

test('a high-latency guest cannot locally predict the pilot through a stationary defender', () => {
  const host = createPracticeWorld({ heroIdx: 4, team: 0, coreMod: 0 });
  const guest = createPracticeWorld({ heroIdx: 4, team: 0, coreMod: 0 });
  host.mechs = host.mechs.slice(0, 2);
  const [front, runner] = host.mechs;
  Object.assign(front, { x: 1454.9, y: 1398 });
  Object.assign(runner, { x: front.x - BEAST_SPACING, y: front.y, angle: 0 });
  const sync = new GuestSyncState();
  const { decoded } = relayFrame(host);
  for (let i = 0; i < 24; i++) {
    const player = sync.applyWorldToSimulation(guest, decoded, { localAimAngle: 0, localMoveThrottle: 1 });
    sync.stepGuestPrediction(guest, .05, decoded.r.x, decoded.r.y, 0, 250);
    assert.ok(guest.getHumanMech(0).x - player.x >= BEAST_SPACING - .001);
    assert.equal(guest.getHumanMech(0).x, decoded.h.x);
    assert.equal(player.lastSpeed, 0);
  }
});

test('guest song and feather links relay once with the original endpoints, without healing twice', () => {
  for (const heroIdx of [0, 9]) {
    const settings = { heroIdx, team: 0, coreMod: 0 };
    const w = createPracticeWorld(settings), guest = createPracticeWorld(settings);
    w.duelMode = true;
    const hp = guest.mechs.map(m => m.hp);
    castPracticeSkill(w, 1);
    const links = [];
    flushWorldNetEvents({ host: true, pushFx(fx, who, x, y, c) {
      if (fx === 'link') links.push({ k: 'fx', id: links.length + 1, fx, who, x, y, c });
    } }, w.drainEvents().netEvents);
    assert.ok(links.length >= 2 && links.every(validEvent));
    assert.ok(!validEvent({ ...links[0], c: { ...links[0].c, x: NaN } }));
    const ctrl = { world: guest, localId: 1, seenEventId: 0, onSound() {}, onVibrate() {} };
    processNetEvents(ctrl, links);
    processNetEvents(ctrl, links);
    assert.equal(guest.vfxArcs.length, links.length);
    for (const [i, arc] of guest.vfxArcs.entries()) {
      assert.deepEqual([arc.x1, arc.y1, arc.x2, arc.y2, arc.style],
        [links[i].x, links[i].y, links[i].c.x, links[i].c.y, heroIdx === 0 ? 'feather' : 'song']);
    }
    assert.deepEqual(guest.mechs.map(m => m.hp), hp);
  }
});

test('both players can read remaining blocks and the time to a repeated pulse', () => {
  const settings = { heroIdx: 2, team: TEAM_BLUE, coreMod: 0 };
  const host = createPracticeWorld(settings), guest = createPracticeWorld(settings);
  const [turtle, bull] = host.mechs;
  const sync = new GuestSyncState();
  Object.assign(bull, { pulseCd: .3, pulseTimer: 1.8 });
  for (const n of [3, 2, 1, 0]) {
    Object.assign(turtle, { shieldCharges: n, shieldTimer: n ? 2.5 : 0 });
    const { decoded } = relayFrame(host);
    sync.applyWorldToSimulation(guest, decoded);
    assert.equal(guest.getHumanMech(0).shieldCharges, n);
    assert.equal(guest.getHumanMech(1).pulseCd, .3);
  }
  turtle.shieldCharges = 4;
  assert.ok(!validWorld(encodeWorldSnapshot(host, {}, 1)));
});

test('coalesced remote presses charge a single landing while a committed strike stays committed', () => {
  for (const together of [true, false]) {
    const w = createPracticeWorld({ heroIdx: 2, team: TEAM_BLUE, coreMod: 0 });
    const [defender, bull] = w.mechs;
    w.mechs = [defender, bull];
    w.structures = w.neutrals = [];
    Object.assign(bull.input, { s1Queued: true, s2Queued: together, s2AimAngle: Math.PI });
    const hp = defender.hp;
    w.simulate(1 / 60);
    if (!together) {
      assert.ok(defender.hp < hp);
      bull.input.s2Queued = true;
      w.simulate(1 / 60);
    } else assert.equal(defender.hp, hp);
    assert.equal(!!bull.landing.charged, together);
    assert.equal(bull.input.s2Queued, false);
    for (let i = 0; i < 32; i++) w.simulate(1 / 60);
    assert.equal(bull.landing, null);
    assert.ok(defender.hp < hp);
    assert.equal(w.shockwaves.filter(e => e.charged).length, Number(together));
  }
});

test('a landing cannot hide a fresh sideways bite, and the next cast can take over on both clients', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const settings = { heroIdx: 17, team, coreMod: 0 };
    const w = createPracticeWorld(settings), guest = createPracticeWorld(settings);
    const pilot = w.getLocalMech();
    w.duelMode = guest.duelMode = true;
    const heading = team ? Math.PI : 0;
    const bite = team ? -1.96 : 1.18;
    assert.ok(activateHeroSkill(w, pilot, 0, heading, 80));
    for (let i = 0; i < 15; i++) w.simulate(1 / 60);
    assert.equal(pilot.landing, null);
    assert.ok(pilot.castAnimTimer > .08);
    assert.ok(performBasicAttack(w, pilot, bite));
    const sync = new GuestSyncState();
    function expect(action, direction) {
      const { raw, decoded } = relayFrame(w);
      for (const seat of [raw.h, decoded.h]) {
        assert.equal(seat.motion.action, action);
        assert.ok(Math.abs(seat.motion.aim - direction) < .0001);
      }
      sync.applyWorldToSimulation(guest, decoded);
      for (const source of [w, guest]) {
        const world = sceneForTeam(source, team);
        const unit = world.mechs.find(u => u.playerId === 0);
        const actor = heroActor(unit, { world, local: unit, team, time: w.elapsed, facing: new WeakMap() });
        const head = actor.angle + actor.turn * Math.PI / 4;
        assert.ok(Math.cos(head - direction) * (team ? -1 : 1) > .999);
      }
    }
    expect('attack', bite);
    assert.ok(pilot.castAnimTimer > .08, 'the AI still sees the full recovery timer');
    assert.ok(activateHeroSkill(w, pilot, 1, .42));
    expect('cast', .42);
  }
});

test('live attack poses encode their own headings for both humans and an extra seat', () => {
  const settings = { heroIdx: 6, team: TEAM_BLUE, coreMod: 0 };
  const w = createPracticeWorld(settings);
  const guest = createPracticeWorld(settings);
  w.duelMode = true;
  for (const [i, m] of w.mechs.entries()) {
    Object.assign(m, { attackAnimTimer: .13, attackAimAngle: -1.74 + i * .73 });
  }
  const sync = new GuestSyncState();
  const { raw, decoded } = relayFrame(w);
  sync.applyWorldToSimulation(guest, decoded);
  for (const p of [raw, decoded]) for (const [i, seat] of [p.h, p.r, ...p.en].entries()) {
    assert.equal(seat.motion.action, 'attack');
    assert.ok(Math.abs(seat.motion.aim - w.mechs[i].attackAimAngle) < .0001);
    const seen = guest.getHumanMech(i);
    assert.ok(Math.abs(seen.attackAimAngle - seat.motion.aim) < .0001);
    assert.equal(seen.attackAnimTimer, .13);
  }
});

test('when an arrow disappears, remaining shots retain their own interpolated heights and shadows', () => {
  const sync = new GuestSyncState();
  const w = createPracticeWorld({ heroIdx: 4, team: TEAM_BLUE, coreMod: 0 });
  const { decoded } = relayFrame(w);
  const a = { ...decoded, ar: [100, 400, 0, 1, 120, 400, 0, 1, 180, 400, 0, 1], heights: [40, 60, 80] };
  const b = { ...decoded, ar: [142, 400, 0, 1, 200, 400, 0, 1, 510, 540, 0, 1], heights: [100, 108, 24] };
  sync.frames.push({ world: a, hostMs: 100 }, { world: b, hostMs: 180 });
  sync.renderClock = 140;
  const sample = sync.interpolatedWorld(0, { phase: 'playing' });
  assert.deepEqual(sample.heights, [80, 94, 24]);
  assert.deepEqual([sample.ar[0], sample.ar[4], sample.ar[8]], [131, 190, 510]);
});

test('directed casts carry a separate bearing for host, guest and extra seats, including a zero angle and a half turn', () => {
  const options = { heroIdx: 1, team: TEAM_BLUE, coreMod: 0 };
  const host = createPracticeWorld(options), guest = createPracticeWorld(options);
  host.duelMode = guest.duelMode = true;
  const sync = new GuestSyncState();
  for (const [i, unit] of host.mechs.entries()) {
    Object.assign(unit, { angle: 1.33, castAnimTimer: .19, castAimAngle: [0, -.77, 2.45, null][i] });
  }
  const { raw, decoded, bin } = relayFrame(host);
  sync.applyWorldToSimulation(guest, decoded);
  const turned = sceneForTeam(guest, TEAM_RED);
  for (const [i, unit] of host.mechs.entries()) {
    const seat = [decoded.h, decoded.r, ...decoded.en][i];
    const seen = guest.getHumanMech(i);
    const reverse = turned.mechs.find(m => m.worldActor === seen);
    assert.ok(Math.abs(seat.a - unit.angle) < .001);
    assert.equal(seat.motion.action, 'cast');
    if (unit.castAimAngle == null) {
      assert.equal(seat.motion.aim, undefined);
      assert.equal(seen.castAimAngle, null);
      continue;
    }
    assert.ok(Math.abs(seat.motion.aim - unit.castAimAngle) < .0002);
    assert.equal(seen.castAimAngle, seat.motion.aim);
    assert.ok(Math.cos(reverse.castAimAngle - seat.motion.aim) < -.99999);
  }
  raw.h.motion.aim = Infinity;
  assert.equal(validWorld(raw), false);
  assert.equal(decodeStateBin(bin.slice(0, -1)), null);
});

test('a feather keeps its water crossing after leaving the river in full and fast snapshots on both sides', () => {
  const shots = [true, false].map((wallPierce, i) => ({
    x: 1191 + 18 * i, y: 1381, style: 'javelin', angle: -.28, ownerTeam: TEAM_BLUE, ownerIdx: 0,
    maxRange: 598, dist: 217, wallPierce,
  }));
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const opts = { heroIdx: 4, team, coreMod: 0 };
    const host = createPracticeWorld(opts), guest = createPracticeWorld(opts);
    host.duelMode = guest.duelMode = true;
    host.barrageArrows = shots;
    const sync = new GuestSyncState();
    for (const includeSlow of [true, false]) {
      const world = encodeWorldSnapshot(host, { includeSlow }, 1);
      assert.ok(validWorld(world));
      const invalid = [...world.ar];
      invalid[3] = 65536;
      assert.equal(validWorld({ ...world, ar: invalid }), false);
      const bin = encodeStateBin({ meta: { round: 1, tick: 12, simTime: 400 }, world }, { includeSlow });
      const received = decodeStateBin(bin)?.world;
      assert.ok(validWorld(received));
      sync.applyWorldToSimulation(guest, received);
      const arrows = sceneForTeam(guest, team).barrageArrows;
      assert.deepEqual(arrows.map(a => a.wallPierce), [true, false]);
      assert.deepEqual(arrows.map(a => a.height), shots.map(a => Math.round(projectileHeight(a))));
    }
  }
});

test('a stone thrown across the same tick as a basic attack shows both bearings without delaying damage', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const settings = { heroIdx: 10, team, coreMod: 0 };
    const w = createPracticeWorld(settings), guest = createPracticeWorld(settings);
    const me = w.getLocalMech(), sync = new GuestSyncState();
    w.duelMode = guest.duelMode = true;
    const aim = team ? 2.85 : -.32, shot = team ? -.37 : 2.79;
    assert.ok(activateHeroSkill(w, me, 0, aim, 189));
    const before = w.barrageArrows.length;
    assert.ok(performBasicAttack(w, me, shot));
    assert.ok(me.attackCd > 0 && w.barrageArrows.length > before);
    const castTime = me.castAnimTimer, attackTime = me.attackAnimTimer;
    for (const [age, action, direction] of [[0, 'cast', aim], [.04, 'cast', aim], [.07, 'attack', shot], [.1, 'attack', shot]]) {
      me.castAnimTimer = castTime - age;
      me.attackAnimTimer = attackTime - age;
      const { raw, decoded } = relayFrame(w);
      for (const snapshot of [raw, decoded]) assert.equal(snapshot.h.motion.action, action);
      sync.applyWorldToSimulation(guest, decoded);
      for (const source of [w, guest]) {
        const world = sceneForTeam(source, team);
        const unit = world.mechs.find(u => u.playerId === 0);
        const actor = heroActor(unit, { world, team, time: 1 + age, facing: new WeakMap() });
        const head = actor.angle + actor.turn * Math.PI / 4;
        assert.ok(Math.cos(head - direction) * (team ? -1 : 1) > .999);
      }
    }
    me.attackAnimTimer = 0;
    me.castAnimTimer = .045;
    assert.equal(relayFrame(w).raw.h.motion, undefined);
  }
});

test('a winding tail is visible before it can hook and moving clears the guest cue', () => {
  const settings = { heroIdx: 16, team: TEAM_BLUE, coreMod: 0 };
  const w = createPracticeWorld(settings), guest = createPracticeWorld(settings);
  const me = w.getLocalMech(), sync = new GuestSyncState();
  w.duelMode = guest.duelMode = true;
  for (const [rest, ready] of [[.18, 0], [.48, 0], [.5, .08], [0, 0]]) {
    Object.assign(me, { coilRest: rest, tailReadyTimer: ready });
    const { raw, decoded } = relayFrame(w);
    sync.applyWorldToSimulation(guest, decoded);
    const remote = guest.getHumanMech(0);
    assert.ok(Math.abs(remote.coilRest - rest) < .051);
    assert.equal(remote.tailReadyTimer > 0, ready > 0);
    assert.equal(getSkillAimSpec(remote, 0).range, getSkillAimSpec(me, 0).range);
    if (rest > 0) {
      raw.h.t[raw.h.t.length - 1] = .51;
      assert.equal(validWorld(raw), false);
    }
  }
});
