import assert from 'node:assert/strict';
import test from 'node:test';
import { HERO_ROSTER, ARENA_BUSHES } from '../js/core/constants.js';
import { dryReeds, stubbleAt, regrowthRate, STUBBLE } from '../js/core/reeds.js';
import { isOnWater } from '../js/core/valley.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { turnSky, changeTraveller } from '../js/engine/roaming.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { selectStrategicTarget } from '../js/engine/ai-targeting.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { observedField } from '../js/render/scouting.js';
import { fieldMix } from '../js/audio/valley-sound.js';
import { birdsByDay } from '../js/audio/valley-recordings.js';
import { encodeWorldSnapshot } from '../js/net/sync.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';

const beast = skill => HERO_ROSTER.findIndex(h => h.skill === skill);
function plot(team = 0) {
  const w = createPracticeWorld({ heroIdx: beast('blaze'), scene: 'roam', team, coreMod: 0 });
  const m = w.getLocalMech(), root = w.bushes[team];
  w.practice.roam.hold = true;
  const run = n => { for (let i = 0; i < n; i++) w.advanceFrame(1 / 60); };
  const light = () => assert.ok(castPracticeSkill(w, 1));
  run(15);
  return { w, m, root, run, light };
}

test('one tap on either shore puts one foot of fire on the reeds, two in water, with no extra damage over time', () => {
  for (const team of [0, 1]) {
    const { w, m, root, run, light } = plot(team);
    light();
    run(6);
    assert.equal(w.blazeZones.length, 3);
    const dry = w.blazeZones.filter(z => !isOnWater(w, z));
    assert.equal(dry.length, 1);
    assert.equal(dryReeds(w, dry[0]), root);
    assert.equal(stubbleAt(w, root), null);
    run(132);
    const scar = stubbleAt(w, root);
    assert.deepEqual(w.zones.map(z => z.kind), ['steam', 'steam', 'stubble']);
    assert.ok(w.zones.filter(z => z.kind === 'steam').every(z => isOnWater(w, z)));
    assert.equal(scar.team, -1);
    assert.equal(scar.caster, undefined);
    assert.equal(scar.radius, root.r);
    assert.equal(isOnWater(w, root), false);
    assert.equal(w.isMechInBush(root), false);
    assert.ok(w.isMechInBush(w.bushes[1 - team]));
    const enemy = { ...root, combatDelay: 0, team: 1 - team };
    w.mechs.push(enemy);
    w.neutrals = [];
    Object.assign(m, { x: root.x + (team ? -295 : 295), y: root.y });
    const hp = m.hp;
    stepBeastSkills(w, 35);
    assert.equal(m.hp, hp);
    assert.equal(w.isMechStealthedFrom(enemy, team), false);
    stepBeastSkills(w, 1);
    assert.equal(w.isMechStealthedFrom(enemy, team), true);
    assert.equal(w.isMechInBush(root), root);
    enemy.combatDelay = 12;
    assert.equal(w.isMechStealthedFrom(enemy, team), false, 'recent attacks still reveal a body in fresh cover');
  }
});

test('only a dry detonation inside the clump can burn it. Rain between placement and impact protects the roots', () => {
  const { w, root, light, run } = plot();
  const foot = { x: root.x - 70, y: root.y };
  assert.equal(dryReeds(w, foot), root);
  assert.equal(dryReeds(w, { ...foot, x: root.x - root.r - 1 }), null);
  const hidden = { ...w, hasSight: () => false };
  assert.equal(dryReeds(hidden, foot, 0), null);
  for (const p of [root, foot]) {
    w.zones.push({ x: p.x, y: p.y, delay: 0, life: 2, radius: 15, kind: 'flood' });
    assert.equal(dryReeds(w, foot), null);
    w.zones.pop();
  }
  assert.equal(dryReeds(w, w.bushes[10]), null, 'a permanent wetland has soaked roots');
  light();
  run(70);
  turnSky(w);
  run(90);
  assert.equal(stubbleAt(w, root), null);
  assert.equal(w.isMechInBush(root), root);
});

test('a little rain counts, another fire cannot reset the clock, and an actual stream irrigates either shore', () => {
  for (const team of [0, 1]) {
    const { w, m, run, light, root } = plot(team);
    light();
    run(131);
    const scar = stubbleAt(w, root);
    const left = scar.life;
    assert.equal(regrowthRate(w, root), 1);
    assert.equal(dryReeds(w, root), null);
    turnSky(w);
    assert.equal(regrowthRate(w, root), 12);
    stepBeastSkills(w, 1);
    assert.equal(scar.life, left - 12);
    w.practice.roam.hour = 4;
    run(60);
    assert.ok(Math.abs(scar.life - (left - 13)) < 1e-7);
    assert.ok(changeTraveller(w, beast('frost')));
    assert.equal(stubbleAt(w, root), scar);
    assert.ok(castPracticeSkill(w, 0, Math.atan2(root.y - m.y, root.x - m.x)));
    run(30);
    assert.ok(isOnWater(w, root));
    assert.equal(regrowthRate(w, root), 12);
    run(108);
    assert.equal(stubbleAt(w, root), null);
    assert.equal(w.isMechInBush(root), root);
  }
});

test('the first waterway alone is enough to restore a freshly burned patch without rain', () => {
  const { w, m, run, light, root } = plot();
  light();
  run(128);
  const scar = stubbleAt(w, root);
  assert.ok(scar.life > 35);
  assert.ok(changeTraveller(w, beast('frost')));
  assert.ok(castPracticeSkill(w, 0, Math.atan2(root.y - m.y, root.x - m.x)));
  run(179);
  assert.ok(stubbleAt(w, root), 'water has to travel from the caster to the roots');
  run(15);
  assert.equal(w.weather.rain, 0);
  assert.equal(stubbleAt(w, root), null);
});

test('wounded AI choose the next visible cover until the nearer patch grows back', () => {
  for (const team of [0, 1]) {
    const { w, m, run, light, root } = plot(team);
    w.neutrals = [];
    m.hp = .36 * m.maxHp;
    const target = () => selectStrategicTarget(w, m, { enemies: [] }, {}, () => ({ angle: 0 })).target;
    assert.equal(target().x, root.x);
    light();
    run(151);
    assert.ok(stubbleAt(w, root));
    assert.equal(target().x, w.bushes[1 - team].x);
    const sight = w.hasSight;
    w.hasSight = () => false;
    assert.equal(target().x, root.x, 'an unseen burn is not advance intelligence');
    w.hasSight = sight;
    stepBeastSkills(w, STUBBLE.duration);
    assert.equal(target().x, root.x);
  }
});

test('grass insect and bird calls recede with the visible cover, without leaking distant changes', () => {
  const root = ARENA_BUSHES.find(b => !isOnWater({}, b) &&
    birdsByDay({ bushes: [], weather: { night: 0, rain: 0 } }, { ...b, hp: 10, maxHp: 10 }) === 0);
  assert.ok(root);
  const me = { ...root, team: 0, hp: 100, maxHp: 100 };
  const w = { bushes: [root], zones: [], weather: { rain: 0, night: 0 } };
  const calls = () => {
    w.weather.night = 0;
    const morning = birdsByDay(w, me);
    w.weather.night = 1;
    return [morning, fieldMix(w, me).reeds];
  };
  const full = calls();
  assert.ok(full.every(v => v > 0));
  w.zones.push({ ...root, artId: STUBBLE.id, life: 1 });
  assert.deepEqual(calls(), [0, 0]);
  w.hasSight = () => false;
  assert.deepEqual(calls(), full);
});

test('visible stubble travels in either packet, turns with its root and never carries a caster or hidden actor', () => {
  for (const team of [0, 1]) {
    const { w, root, light, run } = plot(team);
    light();
    run(143);
    const rotated = sceneForTeam(observedField(w, team), team);
    assert.ok(stubbleAt(rotated, ARENA_BUSHES[0]));
    assert.equal(stubbleAt(observedField(w, 1 - team), root), null);
    for (const includeSlow of [true, false]) {
      const raw = encodeWorldSnapshot(w, { includeSlow }, 0);
      const pack = payload => encodeStateBin({ meta: { round: 1, tick: 4, simTime: 2700 }, world: payload }, { includeSlow });
      const decoded = decodeStateBin(pack(raw)).world;
      assert.ok(validWorld(decoded));
      const scar = stubbleAt({ zones: decoded.areas }, root);
      assert.equal(scar.team, -1);
      assert.equal(scar.caster, undefined);
      assert.equal(scar.maker, undefined);
      for (const areas of [[scar, scar], ...[{ x: scar.x + 1 }, { team }, { delay: .1 }, { maxLife: 128 },
        { twig: true }, { radius: scar.radius + 1 }].map(patch => [{ ...scar, ...patch }])]) {
        assert.equal(validWorld({ ...decoded, areas }), false);
        assert.equal(decodeStateBin(pack({ ...raw, areas })), null);
      }
    }
  }
});
