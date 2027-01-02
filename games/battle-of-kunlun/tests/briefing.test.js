import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_BASES, ARENA_TURRETS, HERO_ROSTER } from '../js/core/constants.js';
import { battleGoal, formatElapsed } from '../js/core/battle-guide.js';
import { nextSkyChange, updateMatchWeather } from '../js/core/river-weather.js';
import { SimulationWorld } from '../js/engine/world.js';
import { HudView } from '../js/ui/hud.js';
import { portraitPosition } from '../js/ui/lobby.js';
import { FIRST_DECISION, TOPICS, TRAITS } from '../js/ui/beast-traits.js';
import { BEAST_TALES } from '../js/core/beast-tales.js';
import { lessonRoutes } from '../js/ui/lesson-library.js';

test('each dossier has a distinctive constraint, a real source and all three playable routes', () => {
  const skills = HERO_ROSTER.map(h => h.skill);
  for (const data of [TRAITS, FIRST_DECISION, BEAST_TALES]) {
    assert.deepEqual(Object.keys(data).sort(), [...skills].sort());
  }
  assert.equal(new Set(skills.map(skill => TRAITS[skill][0])).size, 20);
  const covered = new Set();
  for (const [label, hint, matches] of Object.values(TOPICS)) {
    assert.ok(label && hint);
    for (const [id, condition] of Object.entries(matches || {})) {
      assert.ok(skills.includes(id) && condition, label + ' ' + id);
      covered.add(id);
    }
  }
  for (const skill of skills) {
    assert.ok(covered.has(skill), skill);
    assert.ok(TRAITS[skill].length === 3 && TRAITS[skill].every(Boolean));
    assert.ok(FIRST_DECISION[skill] && BEAST_TALES[skill].every(Boolean));
    const plans = lessonRoutes(skill);
    assert.equal(plans.length, 3);
    assert.ok(plans.every(p => p.title && p.keys && p.when));
  }
  assert.deepEqual(Object.keys(TOPICS.drain[2]).sort(), HERO_ROSTER.filter(h => h.attack.drain).map(h => h.skill).sort());
});

test('both teams get actionable directions as structures are destroyed or threatened', () => {
  for (const team of [0, 1]) {
    const buildings = [...ARENA_BASES, ...ARENA_TURRETS].map(s => ({ ...s, hp: s.maxHp }));
    const local = { team };
    const tower = battleGoal(buildings, local).target;
    assert.equal(tower.kind, 'turret');
    assert.notEqual(tower.team, team);
    assert.equal(tower.role, 'outer');
    assert.equal(battleGoal(buildings, local).label, '攻破外门');
    tower.destroyed = true;
    const inner = battleGoal(buildings, local);
    assert.equal(inner.target.role, 'inner');
    assert.equal(inner.target.team, 1 - team);
    assert.equal(inner.label, '攻破内门');
    inner.target.hp = 0;
    const high = battleGoal(buildings, local);
    assert.equal(high.target.role, 'high');
    assert.equal(high.target.team, 1 - team);
    assert.equal(high.label, '攻上高地');
    high.target.destroyed = true;
    assert.equal(battleGoal(buildings, local).target.kind, 'base');
    const base = buildings.find(s => s.team === team && s.kind === 'base');
    base.underAttackCd = 3;
    assert.equal(battleGoal(buildings, local).target, base);
    assert.equal(battleGoal(buildings, { ...local, dead: true }), null);
  }
});

test('clock and portrait atlas map battle state to display values', () => {
  assert.equal(formatElapsed(182.8), '03:02');
  assert.equal(formatElapsed(0), '00:00');
  const atlas = HERO_ROSTER.map(h => portraitPosition(h.idx));
  assert.equal(new Set(atlas).size, HERO_ROSTER.length);
  assert.equal(atlas[4], '100% 0%');
  assert.equal(atlas[9], '100% ' + (100 / 3) + '%');
  assert.equal(atlas[10], '0% ' + (200 / 3) + '%');
  assert.equal(atlas[19], '100% 100%');
});

test('the HUD uses the shared match clock for guests and the simulation clock for solo rounds', () => {
  const hud = new HudView(null);
  const states = {};
  hud.elClock = { textContent: '', classList: { toggle: (key, on) => { states[key] = on; } } };
  hud.elGoal = { textContent: '' };
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 0, team: 0 });
  hud.syncHUD(world, { multiplayerActive: true, matchTimeMs: 65750 });
  assert.equal(hud.elClock.textContent, '01:05');
  assert.equal(hud.elGoal.textContent, '下路护射');
  world.simTime = 9;
  hud.syncHUD(world, { multiplayerActive: true, matchTimeMs: 0 });
  assert.equal(hud.elClock.textContent, '00:00');
  hud.syncHUD(world);
  assert.equal(hud.elClock.textContent, '00:09');
  assert.equal(hud.elGoal.textContent, '下路护射');
  world.simTime = 18;
  hud.syncHUD(world);
  assert.equal(hud.elGoal.textContent, '攻破外门');
  assert.match(hud.elClock.title, /560 步/);
  assert.equal(states.moonlit, false);
  updateMatchWeather(world.weather, 90);
  hud.syncHUD(world);
  assert.match(hud.elClock.title, /480 步/);
  assert.equal(states.moonlit, true);
});

test('pre-match edits stay in the host seat until a friend joins', async () => {
  const { syncControllerLocalProfile } = await import('../js/net/room-session.js');
  const occupant = { id: 0, color: 3, name: '山', team: 1, ready: false };
  const ctrl = {
    host: true, connected: false, localId: 0, players: [occupant], profiles: [],
    localProfile: { color: 3, name: '山', team: 0, coreMod: 0 },
    refreshSwatches() {},
  };
  ctrl.localProfile.color = 6;
  ctrl.localProfile.name = '云';
  syncControllerLocalProfile(ctrl);
  assert.equal(occupant.name, '云');
  assert.equal(occupant.team, 1);
  assert.equal(occupant.color, 6);
  assert.equal(ctrl.profiles[0].color, 6);
});

test('each of the twenty save slots has a distinct beast and a documented source', async () => {
  const { BEAST_TALES } = await import('../js/ui/lobby.js');
  assert.deepEqual(HERO_ROSTER.map(h => h.name), ['鸾鸟','蛊雕','旋龟','狰','应龙','毕方','夔','九尾狐','文鳐鱼','鹿蜀',
    '精卫','毫彘','相柳','肥遗','陆吾','夫诸','诸犍','驳','帝江','乘黄']);
  HERO_ROSTER.forEach((hero, i) => {
    assert.equal(hero.idx, i);
    const [chapter, story] = BEAST_TALES[hero.skill];
    assert.match(chapter, /经$/);
    assert.ok(story.length >= 10);
  });
});

test('one five-second weather cue follows the match clock, including seeks and only the first decision dawn', () => {
  const at = t => nextSkyChange(updateMatchWeather({}, t), t);
  assert.equal(at(.999), null);
  for (const [t, sign, seconds] of [
    [1, '风', 5], [11, '雨', 5], [35.9, '满', 1], [36, '雷', 2], [38, '夜', 4],
    [55, '歇', 5], [64, '退', 4], [89, '雪', 5], [252, '决', 4], [507, '晴', 5], [255.9, '决', 1],
  ]) {
    assert.equal(at(t).sign, sign);
    assert.equal(at(t).seconds, seconds);
  }
  assert.equal(at(256), null);
  assert.equal(nextSkyChange(null, 252), null);
});
