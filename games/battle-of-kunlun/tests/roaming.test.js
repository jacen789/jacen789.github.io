import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER, MATCH_DAY_SECONDS, WORLD_H, WORLD_W } from '../js/core/constants.js';
import { LANDMARKS, RANGE_NAMES, landmarkAt } from '../js/core/landmarks.js';
import { FORD } from '../js/core/stone-ford.js';
import { distToSegment } from '../js/core/math.js';
import { occupant } from '../js/core/footing.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { visitSite, turnSky, skyAction, changeTraveller } from '../js/engine/roaming.js';
import { damageNeutral } from '../js/engine/neutrals.js';
import { teamPoint } from '../js/core/valley.js';

function journey(heroIdx, team = 0) {
  return createPracticeWorld({ scene: 'roam', heroIdx, team, coreMod: 0 });
}

test('all twenty animals land on free ground and the six sites keep their place in either view', () => {
  const visited = new Set();
  for (const hero of HERO_ROSTER) for (const team of [0, 1]) {
    const w = journey(hero.idx, team);
    const m = w.getLocalMech();
    const key = w.practice.roam.site;
    visited.add(key);
    // The dancer starts outside the sleeping family's range, and
    // the thunder beast faces the upstream stone joint from the bank.
    const dancer = hero.skill === 'dance';
    const site = dancer ? { x: 2050, y: 521 }
      : hero.skill === 'pulse' ? { x: FORD.x - 143, y: FORD.y - 118 } : LANDMARKS[key];
    if (hero.skill === 'pulse') assert.equal(key, 'mulberry');
    if (dancer) {
      assert.equal(key, 'grove');
      assert.ok(w.bushes.some(b => Math.hypot(m.x - b.x, m.y - b.y) < 295));
      for (const o of w.obstacles) if (o.kind === 'wall') {
        assert.ok(distToSegment(m.x, m.y, o.x1, o.y1, o.x2, o.y2) - o.r >= 90);
      }
    }
    assert.equal(m.name, hero.name);
    assert.equal(w.mechs.length, 1);
    assert.equal(w.structures.length, 0);
    assert.equal(w.portals.length, 2);
    for (let j = 0; j < 5; j++) w.simulate(.05);
    const local = teamPoint(m.x, m.y, team);
    assert.ok(Math.hypot(local.x - site.x, local.y - site.y) < .1, hero.name + '/' + key);
    assert.equal(landmarkAt(local.x, local.y), key);
    assert.equal(occupant(w, m, m.x, m.y), null);
  }
  assert.deepEqual([...visited].sort(), [...RANGE_NAMES].sort());
  for (const site of Object.values(LANDMARKS)) {
    if (site.twin) assert.equal(LANDMARKS[landmarkAt(WORLD_W - site.x, WORLD_H - site.y)], site);
  }
});

test('walking up to a family is peaceful, striking it draws a reply and leaving is a real retreat', () => {
  const w = journey(7), m = w.getLocalMech();
  const parent = w.neutrals.find(c => c.kind === 'blue_buff');
  m.x = parent.x + 85;
  m.y = parent.y - 12;
  for (let j = 0; j < 110; j++) w.simulate(.05);
  assert.ok(parent.habit);
  assert.equal(m.hp, m.maxHp);
  assert.ok(!w.neutrals.some(c => c.aggroTargetId || c.strike));
  damageNeutral(w, parent, 1, m.id);
  assert.equal(parent.aggroTargetId, m.id);
  for (let j = 0; j < 120 && m.hp === m.maxHp; j++) w.simulate(.05);
  assert.ok(m.hp < m.maxHp);
  assert.equal(visitSite(w, 'mulberry'), true);
  for (let j = 0; j < 60; j++) w.simulate(.05);
  assert.equal(parent.aggroTargetId, null);
  assert.equal(m.hp, m.maxHp);
});

test('changing or holding the sky does not skip casts, water timers, movement or the day clock', () => {
  const w = journey(4);
  const m = w.getLocalMech();
  assert.ok(castPracticeSkill(w, 0, 0));
  for (let i = 0; i < 7; i++) w.simulate(.05);
  const [stream] = w.streams;
  assert.ok(stream);
  const t = w.simTime, life = stream.life;
  const pilot = [m.x, m.y, m.skillCooldowns[0]];
  const phases = [];
  for (let i = 0; i < 6; i++) {
    assert.ok(skyAction(w));
    turnSky(w);
    phases.push(w.weather.phase);
  }
  assert.deepEqual(phases, ['涨水', '夜雨', '雨歇', '夜', '黎明', '晴']);
  assert.equal(stream.life, life);
  assert.equal(w.simTime, t);
  assert.deepEqual([m.x, m.y, m.skillCooldowns[0]], pilot);
  turnSky(w);
  w.practice.roam.hold = true;
  const weather = { ...w.weather };
  for (let j = 0; j < 20; j++) w.simulate(.05);
  assert.deepEqual(w.weather, weather);
  assert.ok(stream.life < life);
  assert.ok(m.skillCooldowns[0] < pilot[2]);
  assert.equal(visitSite(w, 'crag'), true);
  assert.equal(w.streams[0], stream);
  assert.equal(visitSite(w, 'unknown'), false);
  w.practice.roam.hold = false;
  w.simulate(.05);
  assert.notEqual(w.weather.remaining, weather.remaining);
});

test('two complete days pass without waves, a closing phase, involuntary transit or a result', () => {
  const w = journey(10);
  const m = w.getLocalMech();
  const { x, y } = w.portals[0];
  Object.assign(m, { x, y });
  const habits = new Set();
  for (let j = 0; j < (2 * MATCH_DAY_SECONDS + 1) * 20; j++) {
    w.simulate(.05);
    if (j % 20 === 0) for (const c of w.neutrals) habits.add(c.habit);
  }
  assert.equal(w.state, 'playing');
  assert.ok(w.simTime > 256 && !w.overdrivePhaseActive && !w.wave && !w.minions.length);
  assert.ok(habits.has('sleep') && habits.has('seek') && habits.has('prowl'));
  assert.ok(Math.hypot(m.x - x, m.y - y) < .1);
  assert.ok(w.requestPortal(m, w.portals[0].id));
  assert.ok(Math.hypot(m.x - x, m.y - y) > 600);
});

test('changing beasts keeps the location, time and foraging family but never an old attack', () => {
  for (const team of [0, 1]) {
    const w = journey(7, team);
    visitSite(w, 'jade');
    turnSky(w);
    const first = w.getLocalMech(), site = w.practice.roam.site;
    const family = w.neutrals.filter(c => c.kind === 'red_buff' || c.parentId);
    const now = w.simTime, phase = w.weather.phase;
    assert.ok(castPracticeSkill(w, 0));
    assert.ok(w.decoys.length);
    for (const h of HERO_ROSTER) {
      const pilot = w.getLocalMech();
      assert.ok(changeTraveller(w, h.idx));
      const me = w.getLocalMech();
      assert.notEqual(me, pilot);
      assert.equal(w.mechs.length, 1);
      assert.deepEqual([me.id, me.x, me.y, me.name, me.team], [first.id, first.x, first.y, h.name, team]);
      assert.equal(w.simTime, now);
      assert.equal(w.practice.roam.site, site);
      assert.equal(w.weather.phase, phase);
      assert.equal(w.decoys.length, 0);
      assert.ok(family.length && family.every(animal => w.neutrals.includes(animal)));
    }
    assert.equal(changeTraveller(w, 999), false);
    w.practice = null;
    assert.equal(changeTraveller(w, 7), false);
  }
});
