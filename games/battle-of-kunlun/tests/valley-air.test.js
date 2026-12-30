import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_BUSHES, HERO_ROSTER, SKILL_CONFIG, getHeroKit } from '../js/core/constants.js';
import { fanFire } from '../js/engine/ai-skills.js';
import { fireSteps, getSkillAimSpec, volleyPath } from '../js/core/skill-targeting.js';
import { hiddenFrom, pilotSight } from '../js/core/team-sight.js';
import { updateMatchWeather, valleyWind, windReach } from '../js/core/river-weather.js';
import { heroFiringRange } from '../js/engine/team-play.js';
import { forecastSpread, atRiskFromWind, brushAt, coverAt, heatContact, kindle, litGround, strikeLight } from '../js/core/world-reactions.js';
import { stubbleAt } from '../js/core/reeds.js';
import { basicAttackPlan, performBasicAttack } from '../js/engine/basic-attack.js';
import { dropBlazeMine, stepBlazeZones } from '../js/engine/hazards.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { drawAimGuides } from '../js/render/aim-guides.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { shelterAhead } from '../js/engine/ai-perception.js';
import { SimulationWorld } from '../js/engine/world.js';
import { encodeWorldSnapshot } from '../js/net/sync.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';

function valley(team = 0, skill = 'barrage') {
  const w = new SimulationWorld();
  const heroIdx = HERO_ROSTER.findIndex(h => h.skill === skill);
  const pilot = w.startSolo({ heroIdx, team, rosterSeed: 123 });
  Object.assign(w.weather, { condition: 'wind', strength: 1, night: 0, rain: 0 });
  const root = ARENA_BUSHES[12 + team];
  Object.assign(pilot, { x: root.x, y: root.y, spawnProtectTimer: 0, combatDelay: 0 });
  function run(frames, dt = 1 / 60) {
    for (let i = 0; i < frames; i++) {
      w.simTime += dt;
      stepBeastSkills(w, dt);
    }
  }
  return { w, pilot, root, next: ARENA_BUSHES[6 + team], run };
}

test('a plume is displaced by the same wind on opposite banks but stops at a rebuilt wall and in the valley', () => {
  for (const team of [0, 1]) {
    const { w, root, run } = valley(team);
    const sign = team ? -1 : 1;
    w.obstacles = [];
    w.weather.rain = 1;
    const events = [];
    w.onFieldEvent = e => events.push(e.kind);
    heatContact(w, { x: root.x, y: root.y });
    heatContact(w, { x: 1800, y: 1800 });
    const [plume, calm] = w.zones;
    run(30);
    assert.ok((plume.x - root.x) * sign > 15 && (root.y - plume.y) * sign > 15);
    assert.deepEqual([calm.x, calm.y], [1800, 1800]);
    const x = plume.x + sign * 11;
    w.obstacles.push({ x1: x, x2: x, y1: plume.y - 200, y2: plume.y + 200, r: 5 });
    run(60);
    assert.ok((plume.x - x) * sign < 0);
    assert.deepEqual(events, ['steam', 'steam', 'drift']);
    run(150);
    assert.equal(coverAt(w, plume), null);
  }
});

test('two real reed roots catch across the same clear slope, unless a wall, rain or water stops the spark', () => {
  for (const team of [0, 1]) for (const barrier of ['none', 'wall', 'rain', 'water']) {
    const { w, root, next, run } = valley(team);
    w.bushes = [root, next]; // isolate a single airborne crossing, without intermediate fuel
    let spread = 0;
    w.onFieldEvent = event => { if (event.kind === 'spread') spread++; };
    kindle(w, { x: root.x, y: root.y, r: 45 });
    assert.ok(stubbleAt(w, root));
    run(28);
    assert.ok(w.zones.some(z => z.kind === 'cinder'));
    if (barrier === 'none') {
      // At frame 55 the bright edge has not yet brushed the second
      // clump. At 60 it has made contact and the threat has resolved.
      run(27);
      const sight = w.hasSight;
      w.hasSight = () => true;
      assert.ok(atRiskFromWind(w, next, team));
      w.hasSight = () => false;
      assert.ok(!atRiskFromWind(w, next, team));
      run(5);
      assert.ok(stubbleAt(w, next));
      w.hasSight = () => true;
      assert.ok(!atRiskFromWind(w, next, team));
      w.hasSight = sight;
    }
    const x = (root.x + next.x) / 2, y = (root.y + next.y) / 2;
    if (barrier === 'wall') w.obstacles = w.obstacles.concat({ x1: x, x2: x, y1: y - 210, y2: y + 210, r: 16 });
    if (barrier === 'rain') w.weather.rain = 1;
    if (barrier === 'water') w.zones.push({ x, y, radius: 113, team: -1, delay: 0, life: 5, kind: 'marsh' });
    run(8, .2);
    assert.equal(!!stubbleAt(w, next), barrier === 'none', team + ' ' + barrier);
    assert.equal(spread, Number(barrier === 'none'));
    if (barrier === 'water' || barrier === 'rain') assert.ok(w.zones.some(z => z.kind === 'steam'));
  }
});

test('one long reed bed reaches a fruiting grove. Fire crosses both canopies unless the middle is watered', () => {
  for (const team of [0, 1]) for (const cut of ['dry', 'wet', 'calm']) {
    const { w, pilot, root, next, run } = valley(team);
    const belt = [12, 20, 22, 24, 6, 38, 36].map(i => w.bushes[i + team]);
    for (let i = 1; i < belt.length; i++) {
      const a = belt[i - 1], b = belt[i];
      for (let t = 0; t <= 1; t += .05) {
        assert.ok(brushAt(w, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }));
      }
    }
    const middle = belt[2];
    const order = [];
    w.onFieldEvent = e => {
      if (e.kind === 'spread') order.push(belt.findIndex(b => b.x === e.x && b.y === e.y));
    };
    if (cut === 'wet') w.zones.push({ x: middle.x, y: middle.y, radius: 102, team: -1, delay: 0, life: 8, kind: 'marsh' });
    if (cut === 'calm') w.weather.condition = null;
    const start = cut === 'calm' ? middle : root;
    kindle(w, { x: start.x, y: start.y, r: 45 });
    run(120);
    assert.deepEqual(order, cut === 'dry' ? [1, 2, 3, 4, 5, 6] : cut === 'wet' ? [1] : []);
    assert.equal(!!brushAt(w, middle), cut === 'wet');
    assert.equal(!!brushAt(w, next), cut !== 'dry');
    for (const tree of belt.slice(-2)) {
      assert.ok(tree.wood);
      assert.equal(!!stubbleAt(w, tree), cut === 'dry');
    }
    if (cut === 'calm') {
      assert.ok(brushAt(w, root));
      const angle = Math.atan2(next.y - root.y, next.x - root.x);
      w.hasSight = () => true;
      assert.equal(shelterAhead(w, pilot, [], angle), belt[1]);
      assert.equal(shelterAhead(w, pilot, [middle], angle), null);
      w.hasSight = () => false;
      assert.equal(shelterAhead(w, pilot, [], angle), null);
    }
  }
});

test('a burning footprint catches one passing gust before detonation and cannot lift wet sparks', () => {
  for (const team of [0, 1]) for (const wet of ['dry', 'rain', 'flood']) {
    const { w, pilot, root } = valley(team);
    w.mechs = [pilot];
    w.minions = [];
    w.weather.condition = null;
    dropBlazeMine(w, root, pilot.id, 48, 6, 0, 5);
    let lifted = 0;
    w.onFieldEvent = e => { if (e.kind === 'cinder') lifted++; };
    stepBlazeZones(w, .48);
    assert.equal(lifted, 0);
    w.weather.condition = 'wind';
    if (wet === 'rain') w.weather.rain = 1;
    if (wet === 'flood') w.zones.push({ x: root.x, y: root.y, radius: 113, team: -1, delay: 0, life: 5, kind: 'marsh' });
    stepBlazeZones(w, .1);
    assert.equal(lifted, wet === 'dry' ? 2 : 0);
    w.zones = w.zones.filter(z => z.kind !== 'cinder');
    stepBlazeZones(w, .2);
    assert.equal(lifted, wet === 'dry' ? 2 : 0);
  }
});

test('a gust can light its own dry clump, but only the next clump is a spread', () => {
  for (const team of [0, 1]) {
    const { w, pilot, root, next, run } = valley(team);
    w.mechs = [pilot];
    w.minions = [];
    w.bushes = [root, next];
    dropBlazeMine(w, root, pilot.id, 96, 6, 0, 5);
    const kinds = [];
    w.onFieldEvent = e => {
      if (e.kind === 'burn' || e.kind === 'spread') kinds.push([e.kind, e.x, e.y]);
    };
    stepBlazeZones(w, .52);
    run(8);
    assert.deepEqual(kinds, [['burn', root.x, root.y]]);
    run(102);
    assert.deepEqual(kinds, [['burn', root.x, root.y], ['spread', next.x, next.y]]);
  }
});

test('one launch range for each guided feather and basic shot, including mirrored input, independent of later weather', () => {
  for (const team of [0, 1]) {
    const { w, pilot, root } = valley(team);
    const bearing = team ? Math.PI * .75 : -Math.PI / 4;
    assert.equal(valleyWind(w.weather, root.x, root.y), team ? -1 : 1);
    assert.ok(windReach(w.weather, pilot, bearing, 500) > 530);
    assert.ok(windReach(w.weather, pilot, bearing + Math.PI, 500) < 470);
    assert.equal(windReach(w.weather, { x: 1800, y: 1800 }, bearing, 500), 500);
    const plan = basicAttackPlan(w, pilot, bearing);
    assert.ok(plan.maxRange > plan.range);
    const target = { x: root.x + Math.cos(bearing) * 420, y: root.y + Math.sin(bearing) * 420 };
    assert.ok(Math.abs(heroFiringRange(pilot, plan.cfg, w.weather, target) - .98 * plan.maxRange) < .01);
    assert.ok(performBasicAttack(w, pilot, bearing));
    assert.equal(w.barrageArrows.pop().maxRange, plan.maxRange);
    const sk = HERO_ROSTER[pilot.heroIdx].skills[0], spec = getSkillAimSpec(pilot, 0, w);
    assert.ok(activateHeroSkill(w, pilot, 0, bearing));
    assert.equal(w.barrageArrows.length, 3);
    for (const [i, shot] of w.barrageArrows.entries()) {
      const guide = volleyPath(w, pilot, sk, bearing, i, 3, spec.range);
      assert.deepEqual([shot.x, shot.y, shot.angle, shot.maxRange], [guide.x, guide.y, guide.angle, guide.range]);
    }
    w.weather.condition = null;
    assert.ok(w.barrageArrows[1].maxRange > spec.range);
    w.weather.condition = 'wind';
    const { pilot: mage } = valley(team, 'frost');
    const orb = basicAttackPlan(w, mage, bearing);
    assert.equal(orb.maxRange, orb.range);
  }
});

test('light restores day sight only on the subject and cannot shine through reeds, screens or a wall', () => {
  for (const team of [0, 1]) {
    const { w, pilot, run } = valley(team);
    const foe = w.mechs.find(m => m.team !== team);
    Object.assign(w, { mechs: [pilot, foe], obstacles: [], structures: [], fountains: [], bushes: [] });
    Object.assign(w.weather, { night: 1, condition: null });
    const point = (x, y = 0) => ({ x: 950 + x, y: 2100 + y });
    Object.assign(pilot, point(0));
    Object.assign(foe, point(534), { combatDelay: 0 });
    assert.equal(pilotSight(w.weather, foe, w), 480);
    strikeLight(w, pilot);
    assert.ok(hiddenFrom(w, foe, team));
    assert.ok(!hiddenFrom(w, pilot, foe.team));
    strikeLight(w, point(498));
    assert.ok(!hiddenFrom(w, foe, team));
    Object.assign(foe, point(562));
    assert.ok(hiddenFrom(w, foe, team));
    Object.assign(foe, point(534));
    w.bushes.push({ ...point(530), r: 95 });
    assert.ok(hiddenFrom(w, foe, team));
    w.bushes.length = 0;
    w.weather.rain = 1;
    heatContact(w, point(534));
    assert.ok(hiddenFrom(w, foe, team));
    run(240);
    w.weather.rain = 0;
    assert.ok(!litGround(w, foe));
    w.blazeZones.push({ ...point(501, 98), fuse: .6, lit: true });
    assert.ok(!hiddenFrom(w, foe, team));
    w.obstacles.push({ x1: 1210, y1: 2128, x2: 1210, y2: 2230, r: 5 });
    assert.ok(hiddenFrom(w, foe, team));
    assert.equal(litGround(w, foe, team), false);
    w.obstacles = [{ x1: 1430, y1: 2153, x2: 1530, y2: 2153, r: 7 }];
    assert.equal(litGround(w, foe), false);
  }
});

test('fast and full packets preserve visible sparks and flashes, never their propagation state', () => {
  const { w, root, run } = valley();
  w.startMultiplayer({ players: [{ id: 0, team: 0, heroIdx: 2 }, { id: 1, team: 1, heroIdx: 4 }] });
  Object.assign(w.weather, { night: 1, condition: 'wind', strength: 1, rain: 0 });
  Object.assign(w.getHumanMech(1), { x: root.x, y: root.y });
  kindle(w, { x: root.x, y: root.y });
  strikeLight(w, root);
  run(20);
  for (const includeSlow of [false, true]) {
    const world = encodeWorldSnapshot(w, { includeSlow }, 1);
    const snap = encodeStateBin({ meta: { round: 1, tick: 20, simTime: 320 }, world }, { includeSlow });
    const frame = decodeStateBin(snap).world;
    assert.ok(validWorld(frame));
    assert.ok(frame.areas.some(z => z.kind === 'cinder'));
    assert.ok(frame.areas.some(z => z.kind === 'light'));
    assert.ok(frame.areas.every(z => z.lofted === undefined && z.travel === undefined));
  }
});

test('a dry sweep on both slopes follows the real wind, without sampling hidden plants or setting fire', () => {
  for (const team of [0, 1]) {
    const { w, root, next, run } = valley(team);
    w.bushes = [root, next];
    w.weather.conditionLeft = 3;
    const fire = { x: root.x, y: root.y, r: 45 };
    const before = w.zones.length;
    const preview = () => forecastSpread(w, fire, fire.r, team, SKILL_CONFIG.blazeArmTime);
    w.hasSight = () => true;
    assert.equal(preview(), next);
    assert.equal(preview(), next);
    w.hasSight = (_, p) => p.x !== next.x;
    assert.ok(!preview());
    w.hasSight = (_, p) => p.x !== root.x;
    assert.ok(!preview());
    w.hasSight = () => true;
    const x = (root.x + next.x) / 2, y = (root.y + next.y) / 2;
    w.obstacles = w.obstacles.concat({ x1: x, y1: y - 200, x2: x, y2: y + 200, r: 16 });
    assert.ok(!preview());
    w.obstacles.pop();
    w.zones.push({ x, y, radius: 112, life: 5, team: -1, delay: 0, kind: 'marsh' });
    assert.ok(!preview());
    w.zones.pop();
    w.weather.rain = 1;
    assert.ok(!preview());
    w.weather.rain = 0;
    w.weather.conditionLeft = .36;
    assert.ok(!preview());
    w.weather.conditionLeft = 3;
    assert.equal(w.zones.length, before);
    assert.equal(fire.lofted, undefined);
    assert.ok(!stubbleAt(w, root));
    const expected = preview();
    kindle(w, fire);
    run(62);
    assert.ok(stubbleAt(w, expected));
  }
});

test('a visible flank lets an actual fire cast catch a reed belt without giving up contact or burning allied cover', () => {
  for (const team of [0, 1]) {
    const { w, pilot, root } = valley(team, 'blaze');
    const foe = w.mechs.find(m => m.team !== team), sign = team ? -1 : 1;
    w.mechs = [pilot, foe];
    w.weather.conditionLeft = 6;
    Object.assign(pilot, { x: root.x - 200 * sign, y: root.y - 200 * sign });
    Object.assign(foe, { x: pilot.x + 76 * sign, y: pilot.y + 160 * sign, combatDelay: 1.8, spawnProtectTimer: 0 });
    const skill = getHeroKit(pilot.heroIdx)[1], aim = Math.atan2(foe.y - pilot.y, foe.x - pilot.x);
    const preview = angle => fireSteps(w, pilot, skill, angle).map(p => forecastSpread(w, p, skill.radius, team, SKILL_CONFIG.blazeArmTime));
    assert.ok(!preview(aim).some(Boolean));
    const plan = () => fanFire(w, pilot, foe, skill, aim);
    const angle = plan();
    assert.ok(Number.isFinite(angle) && angle !== aim);
    assert.ok(preview(angle).includes(root));
    const closest = a => Math.min(...fireSteps(w, pilot, skill, a).map(p => Math.hypot(p.x - foe.x, p.y - foe.y)));
    assert.ok(closest(angle) <= closest(aim) + 22);
    const sight = w.hasSight;
    w.hasSight = (_, p) => p !== root && p !== foe;
    assert.equal(plan(), undefined);
    w.hasSight = sight;
    w.mechs.push({ x: root.x, y: root.y, team });
    assert.equal(plan(), undefined);
    w.mechs.pop();
    const ignited = [];
    w.onFieldEvent = e => { if (e.kind === 'spread') ignited.push([e.x, e.y]); };
    assert.ok(activateHeroSkill(w, pilot, 1, angle));
    for (let i = 0; i < 150; i++) {
      w.simTime += 1 / 60;
      stepBlazeZones(w, 1 / 60);
      stepBeastSkills(w, 1 / 60);
    }
    assert.deepEqual(ignited[0], [root.x, root.y]);
    assert.ok(ignited.length > 1 && new Set(ignited.map(p => p.join(','))).size === ignited.length);
  }
});

test('two observed gusts reach dry reeds or turn to steam as the rain arrives on either bank', () => {
  // Two landings observed in ordinary games. Replay their changing
  // gusts, not a constant tailwind or an artificial row of fuel.
  for (const team of [0, 1]) for (const [time, x, y, r] of [[17.9, 1323, 1995, 104], [267.4, 1257, 2022, 122]]) {
    const { w, run } = valley(team);
    const bank = ARENA_BUSHES[team];
    const fire = { x: team ? 3600 - x : x, y: team ? 3600 - y : y, r };
    w.hasSight = () => true;
    w.simTime = time;
    updateMatchWeather(w.weather, time);
    const shower = time === 17.9, before = { ...w.weather };
    assert.equal(valleyWind(w.weather, bank.x, bank.y, true), 0);
    const sign = team ? -1 : 1;
    const x1 = bank.x - sign * 70, y1 = bank.y + sign * 70;
    assert.equal(valleyWind(w.weather, x1, y1), 0, 'footing and launch stay still');
    assert.ok(valleyWind(w.weather, x1, y1, true) * sign > 0);
    assert.equal(forecastSpread(w, fire, r, team), shower ? undefined : bank);
    assert.deepEqual(w.weather, before);
    const events = [];
    w.onFieldEvent = e => events.push(e.kind);
    kindle(w, fire);
    for (let i = 1; i <= 96; i++) {
      updateMatchWeather(w.weather, time + i / 60);
      run(1);
    }
    assert.equal(!!stubbleAt(w, bank), !shower, team + ' at ' + time);
    assert.equal(events.includes('steam'), shower);
    assert.equal(events.filter(k => k === 'spread').length, shower ? 0 : 1);
    assert.ok(!stubbleAt(w, ARENA_BUSHES[1 - team]));
  }
});

test('one dotted path for the pair of fireballs reaches the same stand as the actual flight', () => {
  for (const team of [0, 1]) {
    const { w, pilot, run } = valley(team, 'blaze');
    Object.assign(pilot, { x: team ? 1942 : 1658, y: team ? 2037 : 1563 });
    w.simTime = 266.65;
    updateMatchWeather(w.weather, w.simTime);
    w.mechs = [pilot];
    w.neutrals = [];
    const angle = team ? -Math.PI / 4 : Math.PI * .75;
    const stand = ARENA_BUSHES[team];
    const marks = [];
    const ctx = new Proxy({ globalAlpha: 1, setLineDash(t) { marks.push(t.join(',')); } },
      { get: (o, k) => o[k] ?? (() => ctx) });
    function preview() {
      marks.length = 0;
      drawAimGuides(ctx, w, pilot, { slot: 0, angle, manual: true }, undefined, { camera: { team } });
      return marks.filter(m => m === '9,12').length;
    }
    w.hasSight = (_, p) => p !== stand;
    assert.equal(preview(), 0);
    w.hasSight = () => true;
    assert.equal(preview(), 1);
    assert.equal(w.zones.length, 0);
    assert.ok(activateHeroSkill(w, pilot, 0, angle));
    assert.equal(w.barrageArrows.length, 2);
    for (let i = 0; i < 150; i++) {
      updateMatchWeather(w.weather, w.simTime + 1 / 60);
      stepBarrageArrows(w, 1 / 60);
      run(1);
    }
    assert.ok(stubbleAt(w, stand));
  }
});
