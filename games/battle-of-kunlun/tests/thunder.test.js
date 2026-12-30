import test from 'node:test';
import assert from 'node:assert/strict';
import { SKILL_CONFIG, WORLD_H, WORLD_W } from '../js/core/constants.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { hasWaterPath, isOnWater } from '../js/core/valley.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { wildFootprint } from '../js/engine/wild-hunt.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { stepGroundSkills } from '../js/engine/ground-skills.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { createMech } from '../js/engine/unit.js';
import { syncMechMaxHp } from '../js/engine/progression.js';
import { SimulationWorld } from '../js/engine/world.js';
import { decodeStateBin, encodeStateBin, validEvent, validWorld } from '../js/net/codec.js';
import { flushWorldNetEvents } from '../js/net/events.js';
import { GuestSyncState, encodeWorldSnapshot } from '../js/net/sync.js';
import { sceneForTeam } from '../js/render/team-view.js';

const { windup } = SKILL_CONFIG.waterEcho;
function crossing(team = 0) {
  const w = createPracticeWorld({ heroIdx: 6, team, coreMod: 0 });
  const [bull, front, back] = w.mechs;
  const camp = w.neutrals.find(n => !n.isBoss);
  w.obstacles = [];
  w.structures = [];
  w.neutrals = [];
  const point = (x, y = 0) => ({
    x: team ? WORLD_W - 430 - x : 430 + x,
    y: team ? WORLD_H - 1710 - y : 1710 + y,
  });
  const place = (m, x, y) => Object.assign(m, point(x, y), {
    body: [], spawnProtectTimer: 0, combatDelay: 3, lastSpeed: 0,
  });
  const join = (heroIdx, side, x, y) => {
    const unit = createMech({ id: 'extra-' + heroIdx, heroIdx, team: side, ...point(x, y) });
    syncMechMaxHp(unit, true);
    unit.skillCooldowns.fill(0);
    w.mechs.push(place(unit, x, y));
    return unit;
  };
  place(bull, 0);
  place(front, 180);
  place(back, 405);
  place(w.mechs[3], -80, 188);
  const beat = () => assert.ok(activateHeroSkill(w, bull, 0));
  const surface = (kind, x = 290, radius = 161, y = 0) => {
    const z = { ...point(x, y), kind, radius, team, life: 5, delay: 0 };
    w.zones.push(z);
    return z;
  };
  const soldier = () => {
    place(front, 510, 230);
    const m = { ...point(180), r: 14, id: 'soldier', team: 1 - team, hp: 88, kind: 'minion', alive: true };
    w.minions = [m];
    return m;
  };
  assert.equal(isOnWater(w, front), false);
  return { w, bull, front, back, place, point, beat, join, surface, soldier, camp };
}

test('a real tide or rain from either team can carry a drumbeat, a gap of dry land cannot', () => {
  for (const team of [0, 1]) for (const side of [team, 1 - team]) {
    for (const water of ['stream', 'rain', 'flood', 'marsh', 'pools', 'wall', 'none']) {
      const { w, front, back, point, beat, join, surface } = crossing(team);
      let receiver = back;
      if (water === 'stream') {
        const dragon = join(4, side, 565);
        assert.ok(activateHeroSkill(w, dragon, 0, team ? 0 : Math.PI));
        stepGroundSkills(w, .6);
      } else if (water === 'rain') {
        const dragon = join(4, side, 306, 90);
        assert.ok(activateHeroSkill(w, dragon, 2));
        // An enemy rainmaker is now the nearest path. Its own rain
        // exposes it, while keeping the farther archer out of danger.
        if (side !== team) receiver = dragon;
      } else if (water === 'flood' || water === 'marsh') {
        surface(water).team = side;
      } else if (water === 'pools') {
        surface('flood', 180, 98);
        surface('flood', 405, 98);
        assert.ok(isOnWater(w, front) && isOnWater(w, back));
      } else if (water === 'wall') {
        surface('flood');
        w.obstacles = [{ ...point(297), r: 24 }];
      }
      const carries = ['stream', 'rain', 'flood', 'marsh'].includes(water);
      assert.equal(hasWaterPath(w, front, back), carries, water);
      const hp = receiver.hp, backHp = back.hp;
      beat();
      assert.equal(w.groundMarks.length, +carries, water);
      assert.equal(receiver.hp, hp, 'no damage during the warning');
      stepGroundSkills(w, windup);
      assert.equal(receiver.hp < hp, carries, water);
      if (carries) assert.ok(receiver.voltStunTimer > 0);
      if (receiver !== back) assert.equal(back.hp, backHp);
      assert.equal(w.groundMarks.length, 0);
    }
  }
});

test('a real stone cast cuts a tide in front of the crest, never behind it', () => {
  for (const team of [0, 1]) for (const when of ['early', 'late']) {
    const { w, back, join, beat } = crossing(team);
    const dragon = join(4, team, 565);
    assert.ok(activateHeroSkill(w, dragon, 0, team ? 0 : Math.PI));
    stepGroundSkills(w, .6);
    const bird = join(10, 1 - team, when === 'early' ? 372 : 139, -450);
    const hp = back.hp;
    beat();
    assert.equal(w.groundMarks.length, 1);
    assert.ok(activateHeroSkill(w, bird, 0, (team ? -1 : 1) * Math.PI / 2));
    assert.equal(w.zones[0].kind, 'bank');
    for (let i = 0; i < 36; i++) {
      stepBeastSkills(w, 1 / 60);
      stepGroundSkills(w, 1 / 60);
    }
    assert.equal(w.groundMarks.length, 0);
    assert.equal(back.hp < hp, when === 'late');
    assert.equal(w.shockwaves.some(s => s.style === 'fizzle'), when === 'early');
  }
});

test('a dry strip in the middle stops the moving crest at its near edge even on one long frame', () => {
  for (const kind of ['dry', 'bank']) for (const hz of [1, 30, 120]) {
    const { w, surface, beat, front, back } = crossing();
    surface('flood');
    const hp = back.hp;
    beat();
    const strip = surface(kind, 309, 12);
    assert.ok(isOnWater(w, front) && isOnWater(w, back));
    for (let frame = 0; frame < hz; frame++) stepGroundSkills(w, 1 / hz);
    const stop = w.shockwaves.find(s => s.style === 'fizzle');
    assert.ok(stop && Math.abs(stop.x - (strip.x - strip.radius)) < 2);
    assert.equal(back.hp, hp);
  }
});

test('an intercepted or unseen body cannot disclose a second target, soldiers and camps can conduct', () => {
  for (const play of ['soldier', 'camp', 'shield', 'hidden', 'empty', 'expired', 'stone']) {
    const { w, camp, front, back, place, surface, beat, soldier } = crossing();
    const wave = surface('marsh');
    if (play === 'shield') Object.assign(front, { shieldCharges: 1, shieldTimer: 1 });
    if (play === 'hidden') w.isMechStealthedFrom = m => m === back;
    if (play === 'expired') wave.life = 0;
    if (play === 'stone') surface('bank', 300, 60);
    if (play === 'soldier') soldier();
    if (play === 'empty' || play === 'camp') place(front, 20, 300);
    if (play === 'camp') {
      Object.assign(camp, { x: front.x + 160, y: back.y, alive: true, hp: 241 });
      w.neutrals = [camp];
    }
    beat();
    assert.equal(w.groundMarks.length, +(play === 'camp' || play === 'soldier'), play);
  }
});

test('one footprint stays put and can be dodged, intercepted, or absorbed without a second hit on the first target', () => {
  for (const answer of ['sidestep', 'intercept', 'shield', 'return', 'ally']) {
    const { w, surface, front, back, join, beat, place } = crossing();
    surface('flood');
    const guard = join(14, answer === 'ally' ? 0 : 1, 535, 110);
    beat();
    const [mark] = w.groundMarks;
    assert.equal(mark.x, back.x);
    assert.equal(mark.y, back.y);
    const hp = [front.hp, back.hp, guard.hp];
    if (answer === 'shield') Object.assign(back, { shieldTimer: 1, shieldCharges: 1 });
    else place(back, 480, 88);
    if (answer === 'intercept' || answer === 'ally') place(guard, 405);
    if (answer === 'return') place(front, 405);
    stepGroundSkills(w, windup + .02);
    assert.equal(front.hp, hp[0]);
    assert.equal(back.hp, hp[1]);
    assert.equal(guard.hp < hp[2], answer === 'intercept');
    if (answer === 'shield') assert.equal(back.shieldCharges, 0);
    assert.equal(w.groundMarks.length, 0, 'one hop only');
  }
});

test('storm conduction still requires water, and a guest can finish a mark as the storm clears', () => {
  for (const team of [0, 1]) for (const mode of ['clear', 'storm', 'lull', 'far', 'dam', 'late']) {
    const { w, back, beat, place, surface } = crossing(team);
    w.duelMode = true;
    w.weather = updateMatchWeather({}, mode === 'clear' ? 29 : mode === 'lull' ? 48 : 45);
    place(back, mode === 'far' ? 491 : 490);
    const hp = back.hp;
    surface('flood', 330, 190);
    if (mode === 'dam') surface('dry', 330, 10);
    beat();
    const carries = mode === 'storm' || mode === 'late';
    assert.equal(w.groundMarks.length, +carries, mode);
    assert.equal(back.hp, hp);
    if (!carries) continue;
    updateMatchWeather(w.weather, 56);
    const water = w.zones.splice(0);
    for (const includeSlow of [true, false]) {
      const raw = encodeWorldSnapshot(w, { includeSlow }, 1 - team);
      const bin = encodeStateBin({ meta: { round: 1, tick: 20, simTime: 56000 }, world: raw });
      const packet = decodeStateBin(bin).world;
      assert.ok(validWorld(packet));
      const [mark] = packet.groundMarks;
      assert.equal(Math.abs(mark.x - mark.source.x), 310);
      assert.ok(!validWorld({ ...packet, groundMarks: [{ ...mark, x: mark.x + Math.sign(mark.x - mark.source.x) * 4 }] }));
    }
    w.zones.push(...water);
    if (mode === 'late') surface('bank', 330, 14);
    stepGroundSkills(w, windup + .02);
    assert.equal(back.hp < hp, mode !== 'late');
    assert.equal(w.groundMarks.length, 0);
  }
});

test('the real ford teaches a second hit outside the direct radius in either orientation', () => {
  for (const team of [0, 1]) for (const slot of [0, 1, 2]) {
    const w = createPracticeWorld({ heroIdx: 6, team, coreMod: 0 });
    const [pilot, , archer] = w.mechs;
    const hp = archer.hp;
    assert.ok(activateHeroSkill(w, pilot, slot));
    for (let frame = 0; frame < 74; frame++) w.simulate(1 / 60);
    assert.equal(w.practice.echoHits, 1);
    assert.ok(archer.hp < hp);
  }
});

test('fast and full snapshots carry only the marked endpoints, mirror both, and reject malformed paths', () => {
  const { w, surface, beat } = crossing();
  w.duelMode = true;
  surface('flood');
  beat();
  w.zones.length = 0;
  const guest = new SimulationWorld(), sync = new GuestSyncState();
  for (const includeSlow of [true, false]) {
    const raw = encodeWorldSnapshot(w, { includeSlow }, 1);
    assert.ok(validWorld(raw));
    const packet = encodeStateBin({ meta: { round: 1, tick: 20, simTime: 230 }, world: raw });
    const decoded = decodeStateBin(packet).world;
    assert.ok(validWorld(decoded));
    assert.deepEqual(decoded.groundMarks, raw.groundMarks);
    const [mark] = decoded.groundMarks;
    assert.ok(!('struck' in mark) && !('owner' in mark));
    for (const source of [null, {}, { x: NaN, y: 0 }, { x: 5, y: 5 }]) {
      assert.equal(validWorld({ ...raw, groundMarks: [{ ...mark, source }] }), false);
    }
    sync.applyWorldToSimulation(guest, decoded);
    const [red] = sceneForTeam(guest, 1).groundMarks;
    assert.equal(red.x, WORLD_W - mark.x);
    assert.equal(red.y, WORLD_H - mark.y);
    assert.equal(red.source.x, WORLD_W - mark.source.x);
    assert.equal(red.source.y, WORLD_H - mark.source.y);
  }
  stepGroundSkills(w, windup);
  const effects = [];
  flushWorldNetEvents({ host: true, pushFx(fx, who, x, y, c) {
    const event = { k: 'fx', fx, who, x, y, c, id: effects.length + 1 };
    assert.ok(validEvent(event));
    effects.push(event);
  } }, w.drainEvents().netEvents);
  assert.equal(effects.filter(e => e.c.style === 'fizzle').length, 1);
});

test('a rain landing joins two waters only after impact, then either side can borrow or cut its path', () => {
  for (const team of [0, 1]) for (const interrupt of [false, true]) {
    const { w, bull, front, back, place, surface, point } = crossing(team);
    // The front stands on dry ground beside a pool covering the back.
    // A charged strike reaches the first body only. A fresh patch would
    // connect them if it were created before damage resolution.
    w.weather = { rain: 1, night: 0, level: 1, front: 120 };
    w.practice.observation = { index: 1 };
    place(front, 265);
    place(back, 461);
    w.zones.push(wildFootprint('flood_ape', 'flood_ape_0', point(382)));
    assert.ok(!isOnWater(w, front) && isOnWater(w, back));
    const rearHp = back.hp, nearHp = front.hp;
    assert.ok(activateHeroSkill(w, bull, 1, team ? Math.PI : 0));
    for (let i = 0; i < 8; i++) w.advanceFrame(1 / 60);
    assert.ok(activateHeroSkill(w, bull, 0));
    for (let i = 0; i < 22; i++) w.advanceFrame(1 / 60);
    assert.ok(front.hp < nearHp);
    assert.equal(back.hp, rearHp);
    assert.equal(w.groundMarks.filter(m => m.source).length, 0);
    assert.equal(w.zones.filter(z => z.artId === 'pulse_e').length, 1);
    assert.ok(hasWaterPath(w, point(265), back));
    // A second, opposing drummer can now carry thunder across the seam.
    const other = createMech({ id: 'rival-drum', heroIdx: 6, team: 1 - team, ...point(100) });
    syncMechMaxHp(other, true);
    other.skillCooldowns.fill(0);
    w.mechs.push(other);
    place(bull, 265);
    place(front, -180, 140);
    place(back, -200, 210);
    const recipient = w.mechs[3];
    recipient.team = team;
    place(recipient, 461);
    assert.ok(activateHeroSkill(w, other, 0));
    assert.equal(w.groundMarks.filter(m => m.source).length, 1);
    const hp = recipient.hp;
    if (interrupt) surface('bank', 285, 20);
    stepGroundSkills(w, windup + .02);
    assert.equal(recipient.hp < hp, !interrupt);
  }
});
