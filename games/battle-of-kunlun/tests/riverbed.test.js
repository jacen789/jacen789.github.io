import test from 'node:test';
import assert from 'node:assert/strict';
import { getHeroKit, HERO_ROSTER, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { isOnWater, zoneContains, hasWaterPath, usesAimDistance } from '../js/core/valley.js';
import { RIVERBED, bedUnderfoot, spanRiver } from '../js/core/riverbed.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { getSkillAimSpec } from '../js/core/skill-targeting.js';
import { planAim } from '../js/render/aim-guides.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { breakFooting } from '../js/engine/sediment.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { changeTraveller, visitSite } from '../js/engine/roaming.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { observedField } from '../js/render/scouting.js';
import { encodeWorldSnapshot } from '../js/net/sync.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';

const beast = skill => HERO_ROSTER.findIndex(h => h.skill === skill);
const relics = w => w.zones.filter(z => RIVERBED[z.artId]);
const later = (w, frames) => { for (let i = 0; i < frames; i++) w.advanceFrame(1 / 60); };

function ford(skill = 'stone', team = 0) {
  const w = createPracticeWorld({ scene: 'roam', heroIdx: beast(skill), coreMod: 0, team });
  w.practice.roam.hold = true;
  visitSite(w, 'ford');
  const aim = team ? Math.PI : 0;
  function cast(slot, frames, distance = 180) {
    assert.ok(castPracticeSkill(w, slot, aim, distance));
    later(w, frames);
  }
  function change(key) {
    const before = w.getLocalMech();
    const time = w.simTime;
    assert.ok(changeTraveller(w, beast(key)));
    const player = w.getLocalMech();
    assert.equal(player.ownSkill, key);
    assert.deepEqual([player.x, player.y, player.team, w.simTime], [before.x, before.y, team, time]);
  }
  return { w, cast, change };
}

test('placing earth, water or drought uses the chosen spot even with a nearer target on that ray', () => {
  let count = 0;
  for (const h of HERO_ROSTER) for (const [slot, sk] of getHeroKit(h.idx).entries()) {
    if (sk.aim !== 'spot') continue;
    count++;
    for (const team of [0, 1]) for (const distance of [85, 235, 810]) {
      const w = createPracticeWorld({ heroIdx: h.idx, team, coreMod: 0 });
      const pilot = w.getLocalMech();
      const foe = w.mechs.find(m => m.team !== team);
      const sign = team ? -1 : 1;
      const angle = team ? Math.PI : 0;
      Object.assign(pilot, { x: 1800, y: 1800 });
      Object.assign(foe, { x: 1800 + sign * 175, y: 1800 });
      Object.assign(w, { mechs: [pilot, foe], obstacles: [], neutrals: [] });
      const spec = getSkillAimSpec(pilot, slot, w);
      assert.equal(usesAimDistance(spec), true);
      const placed = planAim(w, pilot, { slot, angle, manual: true, distance });
      assert.equal(placed.target, null);
      assert.equal(placed.points[0].x, pilot.x + sign * Math.min(spec.range, distance));
      assert.equal(planAim(w, pilot, { slot, manual: false }).target, foe);
      assert.ok(castPracticeSkill(w, slot, angle, distance));
      assert.equal(w.zones[0].x, placed.points[0].x);
      assert.equal(w.zones[0].y, placed.points[0].y);
    }
  }
  assert.equal(count, 5);
});

test('a branch on a repeated natural crossing settles into a sandbar with a real return and washout', () => {
  for (const team of [0, 1]) {
    const { w, cast, change } = ford('stone', team);
    cast(0, 329);
    assert.equal(relics(w).length, 0);
    cast(0, 190);
    assert.ok(w.zones.find(z => z.twig));
    later(w, 125);
    const [bank] = relics(w);
    assert.equal(bank.artId, 'sandbar');
    assert.equal(bank.team, -1);
    assert.equal(bank.x, team ? WORLD_W - 1860 : 1860);
    assert.equal(bank.y, team ? WORLD_H - 1758 : 1758);
    assert.equal(isOnWater(w, bank), false);
    const pilot = w.getLocalMech();
    const end = { x: bank.x, y: bank.y };
    assert.ok(castPracticeSkill(w, 1));
    later(w, 23);
    assert.ok(zoneContains(bank, pilot));
    assert.ok(pilot.shieldTimer > 0);
    assert.equal(bedUnderfoot(w, pilot), bank);
    visitSite(w, 'ford');
    change('flood');
    cast(1, 270);
    assert.equal(isOnWater(w, end), false, 'ordinary springs cannot move settled stone');
    cast(2, 280);
    assert.equal(relics(w).length, 0);
    assert.ok(isOnWater(w, end));
  }
});

test('dry seasons, the next high water, and one complete day affect only settled deposits', () => {
  const { w, cast } = ford();
  cast(0, 334);
  cast(0, 336);
  const [first] = relics(w);
  assert.ok(first);
  cast(0, 336);
  const [second] = relics(w);
  assert.ok(second && second !== first);
  assert.equal(relics(w).length, 1);
  updateMatchWeather(w.weather, 29);
  stepBeastSkills(w, .02);
  assert.ok(relics(w).includes(second));
  updateMatchWeather(w.weather, 46);
  stepBeastSkills(w, .02);
  assert.equal(relics(w).length, 0);
  cast(0, 336);
  const [last] = relics(w);
  assert.ok(last);
  stepBeastSkills(w, 125);
  assert.equal(relics(w).length, 1);
  stepBeastSkills(w, 4);
  assert.equal(relics(w).length, 0);
});

test('a dry road needs water or rain to feed a lasting pool, which no longer poisons anyone', () => {
  const { w, cast, change } = ford('venom');
  const pilot = w.getLocalMech();
  Object.assign(pilot, { x: 1520, y: 182 });
  cast(0, 385);
  assert.equal(relics(w).length, 0);
  w.practice.roam.hour = 42;
  later(w, 1);
  cast(0, 300);
  const [pool] = relics(w);
  assert.equal(pool.artId, 'backwater');
  const pt = { x: pool.x, y: pool.y };
  const start = { x: pt.x - 72, y: pt.y }, end = { x: pt.x + 72, y: pt.y };
  assert.ok(hasWaterPath(w, start, end));
  const visitor = { x: pt.x, y: pt.y, team: 1, id: 'other', hp: 100 };
  w.mechs.push(visitor);
  stepBeastSkills(w, 2);
  assert.equal(visitor.hp, 100);
  assert.equal(visitor.woundTimer, undefined);
  w.mechs.pop();
  change('drought');
  cast(1, 302);
  assert.equal(relics(w).length, 0);
  assert.equal(isOnWater(w, pt), false);
});

test('a real water source leaves cracked earth after the third heat wave until rain or a spring', () => {
  for (const team of [0, 1]) for (const wash of ['rain', 'spring', 'expiry']) {
    const { w, cast, change } = ford('drought', team);
    cast(2, 330);
    const [bed] = relics(w);
    assert.equal(bed.artId, 'parched');
    assert.equal(isOnWater(w, bed), false);
    stepBeastSkills(w, 20);
    assert.ok(relics(w).includes(bed));
    if (wash === 'rain') {
      updateMatchWeather(w.weather, 42);
      stepBeastSkills(w, .1);
    } else if (wash === 'spring') {
      change('flood');
      cast(1, 300);
    } else stepBeastSkills(w, 45);
    assert.equal(relics(w).length, 0);
    assert.equal(isOnWater(w, bed), true);
  }
});

test('a settled crossing survives both binary packet sizes without exporting its maker or location in fog', () => {
  for (const skill of ['stone', 'drought', 'venom']) {
    const { w, cast } = ford(skill);
    if (skill === 'stone') cast(0, 329);
    cast(skill === 'drought' ? 2 : 0, 337);
    const [bed] = relics(w);
    assert.ok(bed);
    assert.ok(observedField(w, 0).zones.includes(bed));
    assert.ok(!observedField(w, 1).zones.includes(bed));
    for (const includeSlow of [true, false]) {
      const raw = encodeWorldSnapshot(w, { includeSlow }, 0);
      const packet = encodeStateBin({ meta: { round: 1, tick: 4, simTime: 11400 }, world: raw }, { includeSlow });
      const decoded = decodeStateBin(packet).world;
      assert.ok(validWorld(decoded));
      const tile = decoded.areas.find(z => z.artId === bed.artId);
      assert.equal(tile.team, -1);
      assert.equal(tile.maker, undefined);
      assert.equal(tile.maxLife, bed.maxLife);
      assert.equal(isOnWater({ zones: decoded.areas }, tile), isOnWater(w, bed));
      for (const patch of [{ maxLife: 999 }, { delay: .25 }, { team: 0 }, { radius: 4 }, { twig: true }]) {
        assert.equal(validWorld({ ...decoded, areas: [{ ...tile, ...patch }] }), false);
      }
    }
  }
});

function shoreToShore(team = 0) {
  const { w, change } = ford('stone', team);
  for (const [slot, frames] of [[0, 325], [0, 326], [2, 381]]) {
    assert.ok(castPracticeSkill(w, slot));
    later(w, frames);
  }
  return { w, change };
}

test('Q Q F at the pier completes a dry crossing on either side, even after several tides and travelling away', () => {
  for (const team of [0, 1]) {
    const { w, change } = shoreToShore(team);
    const path = relics(w);
    assert.equal(path.length, 3);
    assert.ok(path.every(z => z.artId === 'causeway' && z.team === -1 && !z.caster));
    const [a, b, c] = path;
    const sign = team ? -1 : 1;
    for (let x = a.x - sign * 90; sign * (c.x - x) >= -90; x += sign * 3) {
      assert.equal(isOnWater(w, { x, y: b.y }), false, 'the real river crosses the same earth as the art');
    }
    const north = { x: b.x, y: b.y - 118 };
    const south = { x: b.x, y: b.y + 118 };
    assert.equal(hasWaterPath(w, north, south), false);
    visitSite(w, 'grove');
    for (const time of [0, 49, 81, 111, 0, 46]) {
      updateMatchWeather(w.weather, time);
      stepBeastSkills(w, 65);
    }
    visitSite(w, 'ford');
    change('flood');
    assert.deepEqual(relics(w), path);
    assert.ok(castPracticeSkill(w, 2));
    later(w, 340);
    assert.deepEqual(relics(w).filter(z => z.kind === 'bank'), [a], 'the first step upstream of the wave is still dry');
    assert.deepEqual(relics(w).map(z => z.artId), ['causeway', 'breach', 'breach']);
    assert.equal(isOnWater(w, b), true);
    assert.equal(hasWaterPath(w, north, south), true, 'the breach reopens the water path');
  }
});

test('after a flood a tap patches exactly one stone at a time, including on the rotated shore', () => {
  for (const team of [0, 1]) {
    const { w, change } = shoreToShore(team);
    const path = relics(w);
    const original = path.map(z => ({ ...z }));
    change('flood');
    assert.ok(castPracticeSkill(w, 2));
    later(w, 340);
    change('stone');
    const pilot = w.getLocalMech();
    for (const [index, stone] of path.entries()) {
      if (!index) continue;
      assert.equal(stone.artId, 'breach');
      const plan = planAim(w, pilot, { slot: 0 });
      assert.equal(plan.repair, stone);
      assert.ok(castPracticeSkill(w, 0));
      later(w, 12);
      assert.equal(stone.artId, 'breach');
      later(w, 12);
      assert.equal(stone.artId, 'causeway');
      assert.equal(w.zones.some(z => z.artId === 'stone_q'), false);
      assert.equal(w.zones.filter(z => z.artId === 'breach').length, 2 - index);
      assert.equal(pilot.lastRiverStone, null);
      assert.ok(pilot.skillCooldowns[0] > 0);
      later(w, 300);
    }
    assert.deepEqual(relics(w), original);
  }
});

test('breaking and repairing a battle section keeps its owner, neighbours and remaining tide', () => {
  const { w } = shoreToShore();
  const pilot = w.getLocalMech();
  w.practice = null;
  const [a, b, c] = relics(w);
  stepBeastSkills(w, 119);
  const old = { ...b };
  assert.ok(breakFooting(w, b));
  assert.deepEqual(relics(w).map(z => z.artId), ['causeway', 'breach', 'causeway']);
  assert.equal(isOnWater(w, b), true);
  assert.ok(!isOnWater(w, a) && !isOnWater(w, c));
  for (const includeSlow of [true, false]) {
    const payload = encodeWorldSnapshot(w, { includeSlow }, 0);
    const copy = decodeStateBin(encodeStateBin({ meta: { round: 1, tick: 5, simTime: 121000 }, world: payload }, { includeSlow })).world;
    assert.ok(validWorld(copy));
    const gap = copy.areas.find(z => z.artId === 'breach');
    assert.equal(gap.maker, undefined);
    assert.equal(gap.kind, 'rubble');
    assert.equal(gap.team, -1);
    assert.equal(isOnWater({ zones: copy.areas }, gap), true);
  }
  pilot.team = 1;
  const distance = b.x - pilot.x;
  assert.notEqual(planAim(w, pilot, { slot: 0 }).target, b, 'no auto repair in a battle');
  assert.equal(planAim(w, pilot, { slot: 0, angle: 0, manual: true, distance }).repair, b);
  assert.ok(activateHeroSkill(w, pilot, 0, 0, distance));
  stepBeastSkills(w, .5);
  assert.deepEqual(b, { ...old, life: old.life - .5 });
  assert.equal(w.zones.some(z => z.artId === 'stone_q'), false);
  stepBeastSkills(w, 10);
  assert.equal(relics(w).length, 0);
});

test('a short, hidden, eroded or misaligned anchor cannot extend the spell into a crossing', () => {
  const { w, cast } = ford();
  const m = w.getLocalMech();
  const far = { x: m.x + 462, y: m.y };
  const survey = () => spanRiver(w, m, far);
  assert.equal(survey(), null);
  cast(0, 325);
  cast(0, 320);
  const [anchor] = relics(w);
  const plan = planAim(w, m, { slot: 2, manual: true, angle: 0 });
  assert.deepEqual(plan.crossing, survey());
  assert.equal(plan.crossing?.anchor, anchor);
  assert.equal(spanRiver(w, m, { x: m.x + 105, y: m.y }), null);
  assert.equal(spanRiver(w, m, { x: m.x + 321, y: m.y + 321 }), null);
  const visible = w.hasSight;
  w.hasSight = () => false;
  assert.equal(survey(), null);
  w.hasSight = visible;
  const obstacles = w.obstacles;
  w.obstacles = [{ x: m.x + 60, y: m.y, r: 40 }];
  assert.equal(survey(), null);
  w.obstacles = obstacles;
  assert.ok(castPracticeSkill(w, 2, 0));
  assert.ok(w.zones.some(z => z.crossing));
  later(w, 34);
  w.practice.roam.hour = 46;
  later(w, 390);
  assert.equal(relics(w).length, 0, 'a flood between the first and last stones undoes the bridge');
});

test('a real match limits the causeway to one high tide or a day, and both packet sizes preserve visible sections', () => {
  const { w } = shoreToShore();
  const path = relics(w);
  assert.equal(path.length, 3);
  w.practice = null;
  assert.ok(observedField(w, 1).zones.every(z => z.artId !== 'causeway'));
  for (const includeSlow of [true, false]) {
    const raw = encodeWorldSnapshot(w, { includeSlow }, 0);
    const payload = encodeStateBin({ meta: { round: 1, tick: 4, simTime: 17000 }, world: raw }, { includeSlow });
    const copy = decodeStateBin(payload).world;
    assert.ok(validWorld(copy));
    const stones = copy.areas.filter(z => z.artId === 'causeway');
    assert.equal(stones.length, 3);
    for (const tile of stones) {
      assert.equal(tile.team, -1);
      assert.equal(tile.maker, undefined);
      assert.equal(isOnWater({ zones: copy.areas }, tile), false);
    }
  }
  stepBeastSkills(w, 124);
  assert.equal(relics(w).length, 3);
  stepBeastSkills(w, 5);
  assert.equal(relics(w).length, 0);
  w.zones = path.map(z => ({ ...z, life: 100 }));
  updateMatchWeather(w.weather, 46);
  stepBeastSkills(w, .02);
  assert.equal(relics(w).length, 0);
});
