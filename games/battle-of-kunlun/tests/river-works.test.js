import test from 'node:test';
import assert from 'node:assert/strict';
import { getHeroKit, HERO_ROSTER, WORLD_W, riverPoint, riverWidth } from '../js/core/constants.js';
import { trialBank } from '../js/core/riverbed.js';
import { shoalActivity } from '../js/core/wild-habits.js';
import { swimBend } from '../js/engine/wild-hunt.js';
import { planArt } from '../js/core/art-targets.js';
import { exposedReach, FORD_LIP, inletEdge, mirrorBanks, riverReach, WATERCOURSES } from '../js/core/river-current.js';
import { hasWaterPath, isOnWater } from '../js/core/valley.js';
import { currentStride, rainAt, riverUnderfoot } from '../js/core/water-surface.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { changeTraveller, visitSite, visitWeather } from '../js/engine/roaming.js';
import { breakFooting, mendRiverbed, settleRiverbed } from '../js/engine/sediment.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { SimulationWorld } from '../js/engine/world.js';
import { collectLocalThreats, createThreatScratch } from '../js/engine/ai-perception.js';
import { fieldMix } from '../js/audio/valley-sound.js';
import { observedField } from '../js/render/scouting.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { skyCue } from '../js/ui/skill-opportunities.js';
import { encodeWorldSnapshot, GuestSyncState } from '../js/net/sync.js';
import { MAX_AREAS } from '../js/net/snapshot-decode.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';

const beast = skill => HERO_ROSTER.findIndex(h => h.skill === skill);
const count = (world, id) => world.zones.filter(z => z.artId === id && z.life > 0).length;
const teamPoint = (p, team) => team ? { x: WORLD_W - p.x, y: WORLD_W - p.y } : p;

function game(skill = 'stone', team = 0, t = 81) {
  const w = new SimulationWorld();
  const me = w.startSolo({ heroIdx: beast(skill), coreMod: 0, assist: false, team, rosterSeed: 42 });
  // Isolate the pilot and keep both the terrain and real cooldown clocks.
  Object.assign(w, { _stepPendingSpawns() {}, mechs: [me], state: 'playing', awaitingPilot: false,
    simTime: t, weather: updateMatchWeather({}, t), minions: [], neutrals: [], nextWave: Infinity });
  Object.assign(me, { spawnProtectTimer: 0, moveThrottle: 0 });
  function wait(s) {
    for (let i = 0; i < Math.ceil(s * 30); i++) w.simulate(1 / 30);
  }
  function walk(dst) {
    me.moveThrottle = 1;
    let ticks = 0;
    while (Math.hypot(me.x - dst.x, me.y - dst.y) > 6) {
      assert.ok(++ticks < 300, 'ordinary motion reaches the next bank');
      me.targetAngle = Math.atan2(dst.y - me.y, dst.x - me.x);
      w.simulate(1 / 30);
    }
    me.moveThrottle = 0;
  }
  return { w, me, wait, walk };
}

test('a lone pilot walks between two real Q Q F crossings during a single ebb, and can lose and mend the seal', () => {
  const { w, me, wait, walk } = game();
  const u = 640;
  const dist = riverWidth(u) + 20;
  const kit = getHeroKit(me.heroIdx);
  function build(sign, prompt) {
    const angle = sign === 1 ? Math.PI * .75 : Math.PI * 1.75;
    for (let n = 0; n < 2; n++) {
      assert.ok(w.requestSkill(me, 0, angle, dist));
      wait(5.3);
    }
    assert.equal(count(w, 'sandbar'), 1);
    assert.equal(skyCue(w, me, kit[2]), prompt);
    const plan = planArt(w, me, 2, angle, true);
    assert.ok(plan.crossing);
    assert.ok(w.requestSkill(me, 2, angle));
    const before = w.dryBanks;
    wait(5.8);
    assert.equal(w.dryBanks, before, 'a moving wave is not a dam yet');
    wait(.7);
  }
  Object.assign(me, riverPoint(-u, dist), { angle: Math.PI * 1.75, targetAngle: Math.PI * 1.75 });
  build(-1, '筑堤');
  assert.equal(w.dryBanks, 1);
  assert.ok(!isOnWater(w, riverPoint(-985)) && isOnWater(w, riverPoint(0)) && isOnWater(w, riverPoint(985)));
  assert.equal(count(w, 'causeway'), 3);
  walk(riverPoint(-u));
  walk(riverPoint(0));
  walk(riverPoint(u));
  walk(riverPoint(u, -dist));
  me.targetAngle = Math.PI * .75;
  wait(.8);
  build(1, '合龙');
  assert.equal(count(w, 'causeway'), 6);
  assert.equal(w.dryBanks, 3);
  assert.ok(w.simTime - 81 < 50);
  for (let s = -2470; s <= 2470; s += 13) {
    for (const side of [-.95, 0, .95]) assert.ok(!isOnWater(w, riverPoint(s, side * riverWidth(s))), 'exposed bed at ' + s);
  }
  const centre = riverPoint(0);
  const to = riverPoint(84);
  assert.equal(fieldMix(w, centre).river, 0);
  assert.ok(!hasWaterPath(w, centre, to));
  w.streams.push({ x1: centre.x, y1: centre.y, x2: to.x, y2: to.y, life: 2, radius: 58, team: 1 });
  assert.ok(hasWaterPath(w, centre, to));
  assert.ok(fieldMix(w, { ...centre, team: 1 }).river > 0);
  w.streams.length = 0;
  const bridge = w.zones.filter(z => z.artId === 'causeway');
  const end = bridge[4];
  const oldLife = end.life;
  assert.ok(breakFooting(w, end));
  assert.equal(w.dryBanks, 1);
  assert.ok(isOnWater(w, end) && isOnWater(w, centre) && !isOnWater(w, riverPoint(-900)));
  assert.equal(skyCue(w, me, kit[0]), '补堤');
  assert.ok(w.requestSkill(me, 0, Math.atan2(end.y - me.y, end.x - me.x), Math.hypot(end.x - me.x, end.y - me.y)));
  wait(.6);
  assert.equal(w.dryBanks, 3);
  assert.ok(end.life < oldLife, 'mending does not extend a lifetime');
  wait(31);
  assert.equal(w.dryBanks, 0);
  assert.ok(isOnWater(w, centre));
  assert.equal(count(w, 'causeway'), 6, 'first the bed floods, then older piers wash out');
  wait(9);
  assert.equal(count(w, 'causeway'), 0);
  assert.equal(w.dams, 0);
});

test('alternating two stretches of natural water completes both sandbars with normal cast clocks', () => {
  const { w, me, wait } = game('stone', 0, 87);
  Object.assign(me, riverPoint(0, -75));
  let hits = 0;
  for (const offset of [-188, 188, -188, 188]) {
    const p = riverPoint(offset);
    const dx = p.x - me.x, dy = p.y - me.y;
    assert.ok(w.requestSkill(me, 0, Math.atan2(dy, dx), Math.hypot(dx, dy)));
    wait(5.35);
    assert.equal(count(w, 'sandbar'), Math.max(0, ++hits - 2));
  }
  assert.ok(!isOnWater(w, riverPoint(-188)) && !isOnWater(w, riverPoint(188)));
  assert.ok(isOnWater(w, riverPoint(0)), 'separate bars leave the water between them open');
});

test('a faster third stone in flight does not erase the sandbar that is just settling', () => {
  const { w, me, wait } = game();
  me.coreMod = 2;
  const p = trialBank(-1);
  Object.assign(me, { x: p.x, y: p.y, angle: p.bearing, targetAngle: p.bearing });
  for (let n = 0; n < 3; n++) {
    assert.ok(w.requestSkill(me, 0, p.bearing, riverWidth(640) + 20));
    wait(n < 2 ? 4.61 : .26);
  }
  assert.equal(count(w, 'sandbar'), 1);
  assert.ok(w.zones.some(z => z.artId === 'stone_q' && z.delay > 0));
});

test('both AIs can hit and build, but give up the alignment if the bar or the enemy leaves the shot', () => {
  for (const sign of [-1, 1]) {
    const { w, me, wait } = game('stone', sign === 1 ? 1 : 0, 88);
    const p = trialBank(sign), reach = riverWidth(640) + 20;
    Object.assign(me, { x: p.x, y: p.y, angle: p.bearing, targetAngle: p.bearing });
    assert.ok(w.requestSkill(me, 0, p.bearing, reach));
    wait(5.25);
    const enemy = game('barrage', 1 - me.team, 88).me;
    Object.assign(enemy, riverPoint(640 * sign, sign * 42), { id: me.id + 1, combatDelay: 1 });
    w.mechs.push(enemy);
    Object.assign(me, { kind: 'bot', skillCooldowns: [0, 6, 14] });
    const plan = () => w.ai.decideForMech(w, me);
    const q = plan();
    assert.ok(q.skill1 && Math.abs(q.skillDistance1 - reach) < 1);
    assert.ok(w.requestSkill(me, 0, q.skillAim1, q.skillDistance1));
    for (let i = 0; i < 158; i++) stepBeastSkills(w, 1 / 30);
    assert.equal(count(w, 'sandbar'), 1);
    Object.assign(me, { castAnimTimer: 0, skillCooldowns: [0, 6, 0] });
    Object.assign(enemy, riverPoint(640 * sign, sign * 98));
    enemy.x += sign * 63;
    enemy.y += sign * 63;
    const f = plan();
    assert.ok(f.phase && Math.abs(f.ultAim - p.bearing) < .01);
    assert.ok(planArt(w, me, 2, f.ultAim, true).crossing);
    me.abilityWindup = .125;
    assert.equal(plan().ultAim, f.ultAim);
    me.abilityWindup = 0;
    w.hasSight = (side, z) => z.artId !== 'sandbar';
    assert.ok(Math.abs(plan().ultAim - f.ultAim) > .2, 'no aiming at a hidden anchor');
    delete w.hasSight;
    enemy.x += sign * 96;
    enemy.y += sign * 96;
    const away = plan();
    assert.ok(!away.phase || Math.abs(away.ultAim - f.ultAim) > .2);
  }
});

test('only fish in exposed reaches strand, and fresh water frees them at their actual feet', () => {
  const w = new SimulationWorld();
  w.startSolo({ heroIdx: beast('flood'), team: 0, coreMod: 0, rosterSeed: 42 });
  const shoals = w.neutrals.filter(c => c.kind === 'heluo');
  assert.ok(shoals.length >= 2);
  for (const fish of shoals) {
    const side = riverReach(fish.x, fish.y);
    w.dryBanks = 3 - side;
    assert.notEqual(shoalActivity(w, fish), 'stranded');
    w.dryBanks = side;
    const { x, y } = fish;
    assert.equal(shoalActivity(w, fish), 'stranded');
    assert.ok(swimBend(w, fish, 1 / 30));
    assert.ok(fish.x === x && fish.y === y);
    const spring = { x, y, radius: 100, life: 1, delay: 0, kind: 'flood', team: 1 };
    w.zones.push(spring);
    assert.notEqual(shoalActivity(w, fish), 'stranded');
    assert.ok(swimBend(w, fish, 1 / 30));
    assert.ok(fish.x !== x || fish.y !== y);
    w.zones.pop();
  }
});

function trip(team = 0) {
  const w = createPracticeWorld({ scene: 'roam', team, coreMod: 0, heroIdx: beast('stone') });
  visitSite(w, 'bend');
  visitWeather(w, 'ebb', true);
  function cast(slot, s) {
    assert.ok(castPracticeSkill(w, slot), 'tap ' + slot);
    for (let i = 0; i < Math.ceil(s * 30); i++) w.advanceFrame(1 / 30);
  }
  const build = () => { cast(0, 5.3); cast(0, 5.3); cast(2, 6.3); };
  return { w, cast, build };
}

test('the bend trip uses ordinary taps on both rotated banks and a real washout, with no artificial weather skip', () => {
  for (const team of [0, 1]) {
    const { w, build, cast } = trip(team);
    const home = { x: w.getLocalMech().x, y: w.getLocalMech().y };
    build();
    assert.equal(w.dryBanks, team ? 1 : 2);
    assert.equal(sceneForTeam(observedField(w, team), team).dryBanks, 2);
    assert.equal(w.zones.filter(z => z.artId === 'causeway').length, 3);
    visitSite(w, 'bend');
    assert.ok(Math.hypot(w.getLocalMech().x + home.x - WORLD_W, w.getLocalMech().y + home.y - WORLD_W) < .1);
    build();
    assert.equal(w.dryBanks, 3);
    visitWeather(w, 'storm', true);
    assert.equal(w.dryBanks, 0);
    visitWeather(w, 'ebb', true);
    assert.equal(w.dryBanks, 3);
    assert.ok(changeTraveller(w, beast('flood')));
    cast(2, 5.6);
    assert.equal(w.dryBanks, team ? 1 : 2);
    assert.ok(count(w, 'breach') > 0);
    assert.ok(changeTraveller(w, beast('stone')));
    for (let n = 0; n < 3 && count(w, 'breach'); n++) cast(0, 5.3);
    assert.equal(w.dryBanks, 3);
    assert.equal(count(w, 'causeway'), 6);
  }
});

test('only three intact stones of the same span count, either faction can build, mend, or break a crossing', () => {
  const { w, me } = game('stone', 0, 95);
  const build = (owner, u) => {
    const anchor = { artId: 'sandbar', ...riverPoint(u), team: -1, life: 2 };
    w.zones.push(anchor);
    const stones = [-95, 0, 95].map(v => riverPoint(u, v));
    assert.ok(settleRiverbed(w, { caster: owner, crossing: { anchor, stones } }));
    return w.zones.slice(-3);
  };
  const other = { ...me, team: 1, id: 'other' };
  const first = build(me, -685);
  const middle = build(me, 0);
  const last = build(other, 645);
  assert.equal(w.dryBanks, 3);
  assert.equal(count(w, 'causeway'), 9);
  assert.ok(breakFooting(w, middle[1]));
  assert.equal(w.dryBanks, 3);
  assert.ok(breakFooting(w, last[1]));
  assert.equal(w.dryBanks, 1);
  const next = build(me, 1200);
  assert.ok(breakFooting(w, next[0]));
  assert.equal(w.dryBanks, 1, 'four scattered stone sections are not a full span');
  assert.equal(mendRiverbed(w, { ...last[1], caster: me, team: me.team }), false, 'out of sight');
  Object.assign(me, riverPoint(645, -165));
  assert.ok(mendRiverbed(w, { ...last[1], caster: me, team: me.team }));
  assert.equal(w.dryBanks, 3);
  const replaced = build(me, -894);
  assert.equal(first[0].life, 0);
  assert.equal(count(w, 'causeway'), 10);
  replaced[1].life = .01;
  stepBeastSkills(w, .1);
  assert.equal(w.dryBanks, 2);
  assert.equal(w.dams, 2);
  assert.ok(w.zones.every(z => z.life > 0));
  assert.ok(MAX_AREAS < 256);
});

test('the mirrored inlet edge, water push and AI footing track exactly the same public river', () => {
  for (const side of [-1, 1]) {
    const mask = side < 0 ? 1 : 2;
    for (let v = -95; v < 90; v += 7) {
      for (const d of [-.2, .2]) {
        const u = (inletEdge(v) + d) * side;
        const x = WORLD_W / 2 + (u - v * side) * Math.SQRT1_2;
        const y = WORLD_W / 2 + (u + v * side) * Math.SQRT1_2;
        assert.equal(exposedReach(mask, x, y), d > 0);
        assert.equal(exposedReach(mirrorBanks(mask), WORLD_W - x, WORLD_W - y), d > 0);
      }
    }
    const lip = riverPoint(side * FORD_LIP);
    assert.equal(riverReach(lip.x, lip.y), mask);
    const { w, me } = game();
    const route = WATERCOURSES.find(c => c.main && riverReach(c.x1, c.y1) === mask);
    const step = route.segments[0];
    Object.assign(me, { x: step.x, y: step.y });
    Object.assign(w.weather, { level: .15, rain: 0 });
    assert.ok(currentStride(w, me, -step.dx, -step.dy) > 1);
    w.dryBanks = mask;
    assert.equal(currentStride(w, me, -step.dx, -step.dy), 1);
    const threats = createThreatScratch();
    collectLocalThreats(threats, w, me, me.x, me.y, 720);
    assert.equal(riverUnderfoot(threats.water, me), false);
    const other = teamPoint(me, 1);
    assert.ok(riverUnderfoot(threats.water, other));
  }
});

test('a second channel, spring or rain drum is usable during ordinary cooldowns, without refreshing the first', () => {
  for (const skill of ['frost', 'flood', 'pulse']) {
    const { w, me, wait } = game(skill, 0, 33);
    const kit = getHeroKit(me.heroIdx);
    const slot = skill === 'frost' ? 0 : 1;
    Object.assign(me, { x: 430, y: 1710, angle: 0, targetAngle: 0 });
    const width = skill === 'flood' ? 252 : 148;
    const list = () => skill === 'frost' ? w.streams : w.zones.filter(z => z.artId === kit[slot].id);
    function cast(a) {
      assert.ok(w.requestSkill(me, slot, a, width), 'ready ' + skill);
      if (skill === 'pulse') { wait(.13); assert.ok(w.requestSkill(me, 0)); }
    }
    cast(0);
    wait(kit[slot].cd + .1);
    assert.equal(list().length, 1, skill + ' still wet');
    const first = list()[0], remaining = first.life;
    cast(Math.PI / 2);
    wait(.58);
    assert.equal(list().length, 2, skill + ' branched');
    const spot = z => skill === 'frost' ? { x: z.x2, y: z.y2 } : z;
    const left = spot(first), right = spot(list()[1]);
    assert.ok(first.life < remaining && first.life > 0);
    assert.ok(Math.hypot(right.x - left.x, right.y - left.y) > 120);
    for (const team of [0, 1]) {
      assert.ok(isOnWater(w, { ...left, team }) && isOnWater(w, { ...right, team }));
    }
    wait(1.95);
    assert.equal(list().length, 2, 'enough time to cross the fork or follow up');
    wait(2.2);
    assert.equal(list().length, 1, 'older ' + skill + ' dries independently');
    assert.ok(!list().includes(first));
    assert.ok(isOnWater(w, right));
  }
});

test('in clear weather an actual rain cloud plus the cooldown refund lets a second stream branch off', () => {
  for (const nova of [false, true]) {
    const { w, me, wait } = game('frost', 0, 79);
    Object.assign(me, { x: 1150, y: 2800, angle: Math.PI, targetAngle: Math.PI });
    assert.ok(!rainAt(w, me));
    assert.ok(w.requestSkill(me, 0, Math.PI + .3));
    wait(.47);
    assert.ok(w.requestSkill(me, 2));
    wait(1);
    assert.ok(rainAt(w, me));
    assert.ok(!rainAt(w, { x: me.x + 540, y: me.y }));
    assert.equal(skyCue(w, me, getHeroKit(me.heroIdx)[0]), '蓄水');
    if (nova) assert.ok(w.requestSkill(me, 1));
    wait(me.skillCooldowns[0] + .06);
    assert.ok(w.requestSkill(me, 0, Math.PI - .62));
    wait(.29);
    assert.equal(w.streams.length, nova ? 2 : 1);
    assert.ok(!rainAt(w, me), 'only rain at the source changes its lifetime');
  }
});

test('a passing cloud keeps both teams’ water and wets only the drought scar it touches', () => {
  for (const team of [0, 1]) {
    const { w, me } = game('frost', team, 89);
    Object.assign(me, riverPoint(710));
    const far = riverPoint(1250);
    for (const spot of [me, far]) settleRiverbed(w, { x: spot.x, y: spot.y, trace: 'parched', caster: me });
    assert.equal(count(w, 'parched'), 2);
    assert.ok(w.requestSkill(me, 2));
    w.hasSight = () => false;
    assert.equal(rainAt(w, me, 1 - team), false, 'no cloud information for an unseen preview');
    assert.equal(rainAt(w, me, team), true);
    stepBeastSkills(w, .1);
    assert.ok(isOnWater(w, me) && !isOnWater(w, far));
    assert.equal(count(w, 'parched'), 1);
  }
});

test('separate deposits persist for both teams, refresh in-place, and expire oldest first with bounded counts', () => {
  for (const skill of ['venom', 'drought', 'stone']) {
    const { w, me } = game(skill, 0, 94);
    const id = skill === 'venom' ? 'backwater' : skill === 'drought' ? 'parched' : 'sandbar';
    const limit = skill === 'stone' ? 2 : 3;
    const mark = (i, caster = me) => {
      const point = riverPoint(650 + i * 296);
      assert.ok(settleRiverbed(w, { ...point, caster, trace: id }));
      return point;
    };
    const spots = Array.from({ length: limit }, (_, i) => mark(i));
    assert.equal(count(w, id), limit);
    mark(0);
    assert.equal(count(w, id), limit);
    mark(limit);
    const active = w.zones.filter(z => z.life > 0);
    assert.equal(active.length, limit);
    assert.ok(active.some(z => z.x === spots[0].x));
    assert.ok(!active.some(z => z.x === spots[1].x));
    assert.ok(active.every(z => z.team === -1 && !z.caster && !z.sk && !z.seen));
    const rival = { ...me, team: 1, id: 'other' };
    mark(0, rival);
    assert.equal(count(w, id), limit + 1);
    assert.ok(active.every(z => z.life > 0));
  }
});

test('evaporation can dry a second site while the first cools, with no second puff from spent heat', () => {
  const { w, me, wait } = game('drought', 0, 84);
  Object.assign(me, riverPoint(0));
  function burn(slot, u) {
    const at = riverPoint(u);
    const dx = at.x - me.x, dy = at.y - me.y;
    assert.ok(w.requestSkill(me, slot, Math.atan2(dy, dx), Math.hypot(dx, dy)));
    return at;
  }
  const first = burn(2, -268);
  wait(1.1);
  const next = burn(1, 268);
  wait(.5);
  assert.ok(!isOnWater(w, first) && !isOnWater(w, next));
  wait(4.4);
  assert.ok(!isOnWater(w, first) && isOnWater(w, next));
  assert.equal(count(w, 'parched'), 1);
  assert.equal(w.zones.filter(z => z.kind === 'steam').length, 0);
  const starved = w.zones.find(z => z.artId === 'parched');
  wait(14.2);
  burn(2, -268);
  wait(5.3);
  assert.equal(count(w, 'parched'), 1, 'recut in place');
  assert.ok(!w.zones.includes(starved));
  assert.ok(w.zones.find(z => z.artId === 'parched').life > 60);
});

test('two real casts leave two distinct pools or drought scars and only the touched one is washed away', () => {
  for (const skill of ['venom', 'drought']) {
    const { w, me, wait } = game(skill, 0, 87);
    const id = skill === 'venom' ? 'backwater' : 'parched';
    const slot = skill === 'venom' ? 0 : 2;
    Object.assign(me, riverPoint(0));
    for (const sign of [-1, 1]) {
      const point = riverPoint(268 * sign);
      assert.ok(w.requestSkill(me, slot, Math.atan2(point.y - me.y, point.x - me.x), Math.hypot(point.x - me.x, point.y - me.y)));
      wait(sign === 1 ? 5.1 : getHeroKit(me.heroIdx)[slot].cd + .1);
    }
    const beds = w.zones.filter(z => z.artId === id);
    assert.equal(beds.length, 2);
    assert.ok(beds[0].life < beds[1].life);
    assert.ok(beds.every(b => isOnWater(w, b) === (id === 'backwater')));
    const counter = game(skill === 'venom' ? 'drought' : 'flood', 1, 115).me;
    w.mechs.push(counter);
    Object.assign(counter, riverPoint(-150));
    const dx = beds[0].x - counter.x, dy = beds[0].y - counter.y;
    assert.ok(w.requestSkill(counter, 1, Math.atan2(dy, dx), Math.hypot(dx, dy)));
    wait(.46);
    assert.equal(count(w, id), 1);
    assert.ok(w.zones.includes(beds[1]));
  }
});

test('neither binary snapshot exports hidden dams or wakes, and both restore the public water level on a guest', () => {
  const players = [{ id: 0, team: 0, heroIdx: beast('stone') }, { id: 1, team: 1, heroIdx: beast('frost') }];
  const [host, guest] = players.map(({ id }) => {
    const w = new SimulationWorld();
    w.startMultiplayer({ players, localPlayerId: id });
    w.state = 'playing';
    return w;
  });
  const { w, build } = trip();
  build();
  host.zones = w.zones;
  host.weather = w.weather;
  host.streams = [10, 25].map(y => ({ x1: 280, y1: y, x2: 620, y2: y, life: 1.5, radius: 58, team: 0, remaining: 0 }));
  const sync = new GuestSyncState();
  for (const visible of [false, true]) for (const includeSlow of [true, false]) {
    host.hasSight = () => visible;
    for (const mask of [2, 1, 3, 0]) {
      host.dryBanks = mask;
      const raw = encodeWorldSnapshot(host, { includeSlow }, 1);
      assert.equal(raw.areas.length, visible ? 3 : 0);
      assert.equal(raw.streams.length, visible ? 2 : 0);
      assert.ok(raw.areas.every(a => !a.maker && !a.span));
      const frame = encodeStateBin({ meta: { round: 1, tick: 321 }, world: raw }, { includeSlow });
      const decoded = decodeStateBin(frame).world;
      assert.ok(validWorld(decoded));
      assert.ok(!validWorld({ ...decoded, dryBanks: 4 }));
      assert.equal(decoded.dryBanks, mask);
      assert.deepEqual(decoded.stH, raw.stH);
      sync.applyWorldToSimulation(guest, decoded, { localId: 1, dt: .04 });
      assert.equal(guest.dryBanks, mask);
      assert.equal(isOnWater(guest, riverPoint(-780)), !(mask & 1));
      const rotated = sceneForTeam(guest, 1);
      assert.equal(rotated.dryBanks, mirrorBanks(mask));
      assert.equal(isOnWater(rotated, riverPoint(780)), !(mask & 1));
    }
  }
});
