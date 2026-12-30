import test from 'node:test';
import assert from 'node:assert/strict';
import { battleGoal } from '../js/core/battle-guide.js';
import { showStructureEvent } from '../js/engine/objectives.js';
import { SimulationWorld } from '../js/engine/world.js';
import { lairShape } from '../../../shared/kunlun-diagram.js';
import { drawLairReliefs } from '../js/render/lair-marks.js';
import { drawMinimap } from '../js/render/minimap.js';
import { drawMapHeroes, mapViewport } from '../js/render/map-markers.js';
import { observedField } from '../js/render/scouting.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { drawEdgeRadar, planThumbAlerts, stickBounds } from '../js/render/edge-indicators.js';
import { combatLabel } from '../js/render/entities.js';
import { BOSS_WARNING_SECONDS, HERO_ROSTER, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { HudView } from '../js/ui/hud.js';

test('camera footprint excludes the unplayable scenery on each side', () => {
  assert.deepEqual(mapViewport(-400, -200, 1400, 1200, WORLD_W / 10), { x: 0, y: 0, w: 100, h: 100 });
  assert.deepEqual(mapViewport(WORLD_W - 1000, WORLD_H - 1000, 1400, 1200, WORLD_W / 10), {
    x: WORLD_W / 10 - 100, y: WORLD_H / 10 - 100, w: 100, h: 100 });
  assert.deepEqual(mapViewport(-320, -320, WORLD_W + 640, WORLD_H + 640, 280), { x: 0, y: 0, w: 280, h: 280 });
});

test('the radar and enlarged map show the same scouted players in both orientations', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const p = w.startSolo({ heroIdx: 3, team });
    const foe = w.mechs.find(m => m.team !== team);
    const scout = w.mechs.find(m => m.team === team && m !== p);
    Object.assign(w, { mechs: [p, foe, scout], minions: [], structures: [], bushes: [] });
    Object.assign(p, { x: 336, y: 1110 });
    Object.assign(foe, { x: 626, y: 1110 });
    Object.assign(scout, { x: 660, y: 1320 });
    for (const dead of [true, false, true]) for (const detail of [false, true]) {
      scout.dead = dead;
      const scene = sceneForTeam(observedField(w, team), team);
      const marks = [];
      const ctx = new Proxy({ translate(x, y) { if (y) marks.push([Math.round(x), Math.round(y)]); } },
        { get: (obj, prop) => obj[prop] ?? (() => {}) });
      drawMapHeroes(ctx, scene, team, WORLD_W, detail);
      assert.deepEqual(marks.at(-1), team ? [WORLD_W - 336, WORLD_H - 1110] : [336, 1110]);
      assert.equal(marks.length, dead ? 1 : 3);
      if (!dead) assert.deepEqual(marks[1], team ? [WORLD_W - 626, WORLD_H - 1110] : [626, 1110]);
    }
  }
});

test('orange double strokes follow team sight on both maps without shifting any token', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ heroIdx: 6, team });
    const enemy = w.mechs.find(m => m.team !== team);
    Object.assign(w, { mechs: [pilot, enemy], minions: [], structures: [], bushes: [], neutrals: [], obstacles: [] });
    Object.assign(pilot, { x: 1100, y: 1100 });
    Object.assign(enemy, { x: 1300, y: 1100 });
    const draw = (detail, contrast) => {
      const points = [], strokes = [];
      const ctx = new Proxy({
        translate(x, y) { if (y) points.push([x, y]); },
        setLineDash(pattern) { if (pattern.length) strokes.push(pattern); },
      }, { get: (obj, prop) => obj[prop] ?? (() => {}) });
      drawMapHeroes(ctx, sceneForTeam(observedField(w, team), team), team, 384, detail, contrast);
      return { points, strokes };
    };
    for (const detail of [false, true]) {
      enemy.dead = false;
      enemy.x = 1300;
      const normal = draw(detail, false);
      const marked = draw(detail, true);
      assert.deepEqual(marked.points, normal.points);
      assert.equal(normal.strokes.length, 0);
      assert.equal(marked.strokes.length, 2);
      w.bushes = [{ x: enemy.x, y: enemy.y, r: 45 }];
      assert.equal(draw(detail, true).strokes.length, 0);
      // Nearby opponents inside the normal 180-unit reveal still show up.
      enemy.x = 1270;
      assert.equal(draw(detail, true).strokes.length, 2);
      w.bushes = [];
      enemy.x += 900;
      assert.equal(draw(detail, true).strokes.length, 0);
      enemy.x = 1300;
      enemy.dead = true;
      assert.equal(draw(detail, true).strokes.length, 0);
    }
  }
});

test('both shores keep their carving through a camera turn, a shove and loss of sight', () => {
  const w = new SimulationWorld();
  w.startSolo({ heroIdx: 4, team: 0 });
  const marks = new Set();
  for (const camp of w.neutrals.filter(c => c.isBoss)) {
    const shape = lairShape(camp.kind);
    marks.add(shape.open);
    marks.add(shape.shut);
    Object.assign(camp, { alive: true, respawnTimer: 0 });
  }
  assert.equal(marks.size, 4);
  assert.ok(!marks.has(lairShape('fang').open));
  assert.equal(lairShape('blue_buff'), null);
  const pins = (team, seen) => {
    w.hasSight = () => seen;
    const list = [];
    const { neutrals } = sceneForTeam(observedField(w, team), team);
    const inView = (x, y) => { list.push({ x, y }); return false; };
    drawLairReliefs(null, neutrals, { inView });
    return list;
  };
  const near = pins(0, true), far = pins(1, true);
  assert.equal(near.length, 2);
  assert.deepEqual(near, far.reverse());
  for (const camp of w.neutrals) {
    camp.x -= 42;
    camp.y += 13;
    camp.hp = 1;
    camp.aggroTargetId = 'rival';
  }
  assert.deepEqual(pins(0, true), near);
  assert.deepEqual(pins(0, false), near);
  assert.deepEqual(pins(1, false).reverse(), near);
});

test('boss countdowns show the last approach on the radar and keep precise seconds on the board', () => {
  const w = new SimulationWorld();
  w.startSolo({ heroIdx: 3, team: 0 });
  const camp = w.neutrals.find(c => c.kind === 'overlord');
  // The last attack was off centre. The next appearance is in the nest.
  Object.assign(camp, { alive: false, x: camp.homeX + 40, dropTime: 0 });
  Object.assign(w, { mechs: [], minions: [], neutrals: [camp], structures: [] });
  const draw = left => {
    camp.respawnTimer = left;
    const labels = [], arcs = [];
    const stub = obj => new Proxy(obj, { get: (target, key) => target[key] ?? (() => {}) });
    const board = stub({ fillText: (text, x, y) => labels.push([text, x, y]) });
    const radar = stub({
      fillText: () => assert.fail('digits on the reduced map are too small'),
      arc: (x, y, r, start, end) => {
        if (Math.abs(x - camp.homeX * 176 / WORLD_W) < .001 && Math.abs(y - camp.homeY * 176 / WORLD_H) < .001 &&
            end - start < 2 * Math.PI - .01) arcs.push(end - start);
      },
    });
    const canvas = { clientWidth: 214, width: 768, getContext: () => board };
    drawMinimap(radar, { minimapRect: {} }, w, 0, 0, 0, 1280, 720, 16, 1280, 1, null, canvas);
    assert.equal(labels[0][0], String(Math.ceil(left)));
    assert.ok(Math.abs(labels[0][1] - camp.homeX * 384 / WORLD_W) < .001);
    return arcs;
  };
  assert.deepEqual(draw(BOSS_WARNING_SECONDS + .1), []);
  const half = draw(BOSS_WARNING_SECONDS / 2);
  assert.deepEqual(half, [Math.PI]);
  assert.ok(draw(1.2)[0] > half[0]);
});

test('the same breach identifies the fallen side, the local lane and the exposed jade', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    w.startSolo({ heroIdx: 8, team });
    const tower = w.structures.find(t => t.team === 0 && t.lane === 'top' && t.role === 'inner');
    showStructureEvent(w, tower, 'breach');
    assert.equal(w.banner.text, team ? '击破敌方下路内门' : '我方上路内门失守');
    showStructureEvent(w, tower, 'unseal');
    assert.equal(w.banner.text, team ? '打通下路 · 敌方木禾失盾' : '上路失守 · 我方木禾失盾');
  }
});

test('a tactical portrait vanishes immediately even when another foe takes its place', () => {
  const w = new SimulationWorld();
  const me = w.startSolo({ heroIdx: 3, team: 0 });
  const [first, next] = w.mechs.filter(m => m.team !== me.team);
  Object.assign(w, { mechs: [me, first, next], minions: [], structures: [], bushes: [], neutrals: [] });
  Object.assign(me, { x: 336, y: 1110 });
  Object.assign(first, { x: 382, y: 1110 });
  Object.assign(next, { x: 665, y: 1215 });
  const events = [];
  const stub = obj => new Proxy(obj, { get: (target, key) => target[key] ?? (() => {}) });
  const board = stub({
    clearRect() { events.push('clear'); },
    strokeRect() { events.push('frame'); },
    translate(x, y) { if (y) events.push(Math.round(y * WORLD_H / 384)); },
  });
  const canvas = { clientWidth: 214, width: 768, getContext: () => board };
  const state = { minimapRect: {} };
  function draw() {
    events.length = 0;
    drawMinimap(stub({}), state, observedField(w, 0), 0, 0, 0, 1280, 720, 16, 1280, 1, null, canvas);
    // Hold the 100 ms throttle shut, including on slow test machines.
    state.boardMs = Infinity;
  }
  draw();
  assert.deepEqual(events, ['clear', 'frame', 1110, 1110]);
  draw();
  assert.deepEqual(events, []);
  first.x = 625;
  next.x = 387;
  draw();
  assert.deepEqual(events, ['clear', 'frame', 1215, 1110]);
  canvas.clientWidth = 0;
  next.dead = true;
  draw();
  assert.deepEqual(events, []);
  canvas.clientWidth = 214;
  draw();
  assert.deepEqual(events, ['clear', 'frame', 1110]);
});

test('both cached maps switch enemy soldiers, wild sightings and tower visibility on the contact frame', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx: 8, team });
    const at = x => ({ x: team ? WORLD_W - x : x, y: 1400 });
    const soldier = (serial, x) => ({ alive: true, team: 1 - team, serial, ...at(x) });
    const camp = w.neutrals.find(c => !c.isBoss);
    const tower = w.structures.find(s => s.kind === 'turret' && s.team !== team);
    Object.assign(camp, at(2600), { homeX: at(2600).x, homeY: 1400 });
    Object.assign(tower, at(2740), { hp: 10 });
    Object.assign(w, {
      elapsed: 5, mechs: [me], structures: [tower], neutrals: [camp], minions: [soldier(0, 500), soldier(1, 2040)],
      portals: [], bushes: [], fountains: [], obstacles: [],
    });
    const stub = obj => new Proxy(obj, { get: (target, key) => target[key] ?? (() => {}) });
    const recorder = size => stub({
      paints: 0, dots: [],
      clearRect() { this.paints++; this.dots.length = 0; },
      fillRect(x, y, width) {
        if (width === 3.1 || width === 4) this.dots.push(Math.round((x + width / 2) * WORLD_W / size));
      },
    });
    const radar = recorder(176), board = recorder(384);
    const state = { minimapRect: {}, minimapCtx: radar, minimapCanvas: {}, minimapLastMs: -1 };
    const canvas = { clientWidth: 214, width: 768, getContext: () => board };
    function check(x, expected, paints) {
      Object.assign(me, at(x));
      const field = sceneForTeam(observedField(w, team), team);
      drawMinimap(stub({}), state, field, team, 0, 0, 1280, 720, 16, 1280, 1, null, canvas);
      for (const map of [radar, board]) {
        assert.equal(map.paints, paints, 'team ' + team + ' at ' + x);
        assert.deepEqual(map.dots, expected);
      }
      state.boardMs = state.minimapLastMs = Infinity;
    }
    check(400, [500], 1);
    check(410, [500], 1);
    check(1950, [2040], 2);
    check(2100, [2040], 3); // The camp enters sight.
    check(2240, [2040], 4); // The damaged tower is now visible.
    check(2100, [2040], 5);
    check(1950, [2040], 6);
    check(1400, [], 7);
    check(1402, [], 7);
  }
});

test('weak flank warnings rotate, yield to the jade and tower lock and never redirect follow', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ heroIdx: 4, team });
    const goal = () => battleGoal(w.structures, pilot, w);
    const own = w.structures.filter(s => s.team === team);
    const outer = own.find(s => s.lane === 'top' && s.role === 'outer');
    const inner = own.find(s => s.lane === 'bottom' && s.role === 'inner');
    const base = own.find(s => s.kind === 'base');
    assert.equal(goal().label, '中路清线');
    w.simTime = 23;
    const attack = goal().target;
    outer.underAttackCd = 1;
    assert.equal(goal().target, attack);
    outer.hp = outer.maxHp * .4;
    assert.equal(goal().label, team ? '下路告急' : '上路告急');
    assert.equal(battleGoal(w.structures, pilot).target, attack);
    inner.underAttackCd = 1.1;
    assert.equal(goal().label, team ? '上路告急' : '下路告急');
    base.underAttackCd = 1;
    assert.equal(goal().target, base);
    attack.lockedTargetId = pilot.id;
    assert.equal(goal().target, attack);
    assert.ok(goal().alert && goal().wait);
  }
});

test('an exposed jade calls visible defenders before the first hit, without revealing an ambush', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ heroIdx: 0, team });
    const foe = w.mechs.find(m => m.team !== team);
    const base = w.structures.find(s => s.team === team && s.kind === 'base');
    const point = (ahead, side = 0) => ({
      x: base.x + (team ? -ahead : ahead), y: base.y + (team ? side : -side),
    });
    Object.assign(w, { mechs: [pilot, foe], minions: [], obstacles: [], bushes: [], fountains: [] });
    Object.assign(pilot, point(1030, 1030));
    Object.assign(foe, point(375), { combatDelay: 0, brushExposed: false });
    const goal = () => battleGoal(w.structures, pilot, w);
    function check(label) {
      const field = sceneForTeam(observedField(w, team), team);
      const clue = battleGoal(field.structures, field.mechs.find(m => m.id === pilot.id), field);
      assert.equal(goal().label, label);
      assert.equal(clue.label, label);
      assert.equal(base.underAttackCd, 0);
    }
    const advance = goal().label;
    const route = battleGoal(w.structures, pilot);
    assert.equal(goal().target.team, 1 - team);
    for (const s of w.structures) if (s.kind === 'turret' && s.team === team) s.destroyed = true;
    check('敌近木禾');
    assert.deepEqual(battleGoal(w.structures, pilot), route);
    w.bushes = [{ ...point(375), r: 60 }];
    check(advance);
    foe.brushExposed = true;
    check('敌近木禾');
    w.bushes = [];
    const wall = point(210);
    w.obstacles = [{ ...wall, r: 32, x1: wall.x, y1: wall.y - 160, x2: wall.x, y2: wall.y + 160 }];
    check(advance);
    foe.dead = true;
    const scout = { ...point(375), alive: true, team: 1 - team };
    w.minions = [scout];
    check(advance);
    w.obstacles = [];
    check('敌近木禾');
    Object.assign(pilot, point(50, 132));
    check('守住木禾');
    scout.alive = false;
    assert.equal(goal().target.team, 1 - team);
    base.underAttackCd = .4;
    assert.equal(goal().label, '守住木禾');
    Object.assign(pilot, point(1030, 1030));
    assert.equal(goal().label, '回防木禾');
    const enemyTower = w.structures.find(s => s.kind === 'turret' && s.team !== team);
    enemyTower.lockedTargetId = pilot.id;
    assert.equal(goal().target, enemyTower);
  }
});

test('auto play explains its own plan once, keeping tower locks and home warnings above', () => {
  for (const team of [0, 1]) {
    const world = new SimulationWorld();
    const pilot = world.startSolo({ heroIdx: 18, team });
    const hud = new HudView(null);
    hud.elGoal = {};
    hud.elAiReason = {};
    hud.elClock = { classList: { toggle() {} } };
    hud.objectiveVisible = true;
    function read() {
      hud.syncHUD(world);
      return hud.elGoal.textContent;
    }
    assert.equal(read(), team ? '上路护射' : '下路护射');
    world.simTime = 23;
    const route = read();
    assert.ok(route.includes('外门'));
    const home = world.structures.find(s => s.kind === 'base' && s.team === team);
    const threat = world.structures.find(s => s.kind === 'turret' && s.team !== team);
    world.aiEnabled = true;
    assert.equal(read(), '');
    assert.equal(hud.elAiReason.textContent, '选择目标');
    world.aiPlan = { reason: '争夺烛龙' };
    world.simTime = 50;
    assert.equal(read(), '');
    assert.equal(hud.elClock.textContent, '00:50');
    assert.equal(hud.elAiReason.textContent, '争夺烛龙');
    assert.equal(hud.elAiReason.hidden, false);
    home.underAttackCd = 1;
    showStructureEvent(world, home, 'siege');
    assert.equal(read(), '守住木禾');
    assert.equal(hud.inlineSiege, world.banner);
    threat.lockedTargetId = pilot.id;
    assert.equal(read(), '红线锁定');
    assert.equal(hud.inlineSiege, null);
    threat.lockedTargetId = null;
    home.underAttackCd = 0;
    assert.equal(read(), '');
    pilot.dead = true;
    assert.equal(read(), '查看战绩');
    pilot.dead = false;
    world.aiEnabled = false;
    assert.equal(read(), route);
    assert.equal(hud.elAiReason.hidden, true);
  }
});

test('the score folds only its own siege notice and the canvas keeps distinct threats', () => {
  for (const team of [0, 1]) {
    const world = new SimulationWorld();
    const pilot = world.startSolo({ heroIdx: 4, team });
    const hud = new HudView(null);
    hud.elGoal = {};
    hud.elKillFeed = {};
    hud.objectiveVisible = true;
    const home = world.structures.filter(s => s.team === team);
    const base = home.find(s => s.kind === 'base');
    const outer = home.find(s => s.lane === 'top' && s.role === 'outer');
    const inner = home.find(s => s.lane === 'bottom' && s.role === 'inner');
    const enemy = world.structures.find(s => s.team !== team && s.kind === 'turret');
    function check(folded) {
      hud.syncHUD(world);
      assert.ok(world.banner);
      assert.equal(hud.inlineSiege === world.banner, folded);
      assert.equal(hud.elKillFeed.hidden, !folded);
    }
    outer.underAttackCd = 1;
    showStructureEvent(world, outer, 'siege');
    check(false); // A healthy outer tower is not the current objective.
    outer.hp = outer.maxHp * .25;
    check(true);
    assert.equal(hud.elGoal.textContent, team ? '下路告急' : '上路告急');
    inner.underAttackCd = 1;
    check(false); // Another tower needs help.
    showStructureEvent(world, inner, 'siege');
    check(true);
    hud.objectiveVisible = false;
    check(false);
    hud.objectiveVisible = true;
    check(true);
    base.underAttackCd = 1;
    check(false);
    showStructureEvent(world, base, 'siege');
    check(true);
    assert.equal(hud.elGoal.textContent, '守住木禾');
    pilot.x = pilot.y = 1400;
    check(true);
    assert.equal(hud.elGoal.textContent, '回防木禾');
    enemy.lockedTargetId = pilot.id;
    check(false);
    enemy.lockedTargetId = null;
    check(true);
    for (const s of home) s.underAttackCd = 0;
    check(true); // No last-frame flicker as the alert fades.
    showStructureEvent(world, inner, 'unseal');
    check(false);
    world.showBanner('已接管');
    check(false);
  }
});

test('live strip counts standing towers until a breach while the full map retains both totals', () => {
  for (const team of [0, 1]) {
    const world = new SimulationWorld();
    world.startSolo({ heroIdx: 4, team });
    const view = new HudView(null);
    const classes = {};
    view.elDefence = { classList: { toggle(key, on) { classes[key] = on; } }, setAttribute() {} };
    for (const side of ['Blue', 'Red']) for (const key of ['Towers', 'Jade']) {
      view['elLb' + side + key] = {};
      view['el' + side + (key === 'Jade' ? 'BaseHp' : key)] = {};
    }
    const check = (blue, red, tracking) => {
      view.syncHUD(world);
      assert.equal(classes['tracking-towers'], tracking);
      for (const prefix of ['el', 'elLb']) {
        assert.equal(view[prefix + 'BlueTowers'].textContent, String(blue));
        assert.equal(view[prefix + 'RedTowers'].textContent, String(red));
      }
    };
    const [front, middle, high] = world.structures.filter(s => s.team !== team && s.lane === 'top');
    const base = world.structures.find(s => s.team === team && s.kind === 'base');
    check(9, 9, true);
    front.destroyed = true;
    check(9, 8, true);
    base.hp -= 83;
    check(9, 8, false);
    assert.equal(view.elLbBlueJade.textContent, String(base.hp));
    assert.equal(view.elBlueBaseHp.textContent, String(base.hp));
    base.hp = base.maxHp;
    check(9, 8, true);
    middle.destroyed = true;
    check(9, 7, true);
    high.destroyed = true;
    check(9, 6, false);
  }
});

test('a guest sees the same K/D/A order without covering network status or carrying it into solo', () => {
  const world = new SimulationWorld();
  const pilot = world.startSolo({ heroIdx: 2, team: 1 });
  const hud = new HudView(null);
  hud.elScore = {};
  hud.elDecay = {};
  hud.syncHUD(world);
  const caption = hud.elDecay.textContent;
  Object.assign(pilot, { playerId: 3, kills: 7, deaths: 2, assists: 1 });
  world.duelStats = { 3: { assists: 4 } };
  hud.elDecay.textContent = '60ms';
  hud.syncHUD(world, { multiplayerActive: true });
  assert.equal(hud.elScore.textContent, '7 / 2 / 4');
  assert.equal(hud.elDecay.textContent, '60ms');
  pilot.assists = 5;
  hud.syncHUD(world, { multiplayerActive: true });
  assert.equal(hud.elScore.textContent, '7 / 2 / 5');
  hud.syncHUD(world);
  assert.equal(hud.elDecay.textContent, caption);
});

test('combat names use the beast, remain readable in a brawl and distinguish concealment from sight', () => {
  const actor = { self: true, target: { name: '昵称很长也不会被塞进短短的血条', heroIdx: 4, aiAuto: true } };
  const view = { localInBrush: false, crowded: true, world: {} };
  assert.equal(combatLabel(actor, view), HERO_ROSTER[4].name);
  view.localInBrush = true;
  actor.concealed = true;
  assert.equal(combatLabel(actor, view), '隐蔽');
  actor.concealed = false;
  assert.equal(combatLabel(actor, view), '显形');
  actor.self = false;
  assert.equal(combatLabel(actor, view), '');
  actor.enemy = true;
  assert.equal(combatLabel(actor, view), HERO_ROSTER[4].name);
  actor.enemy = false;
  view.world._camPeek = { active: true };
  assert.equal(combatLabel(actor, view), HERO_ROSTER[4].name);
});

test('a covered threat is announced above the actual control, never on another button or a stolen view', () => {
  const pad = { x: 1340, y: 495, w: 150, h: 150 };
  const high = { x: 1390, y: 280, w: 180, h: 180 };
  const stick = { x: 45, y: 610, w: 250, h: 250 };
  const bounds = [pad, high, stick];
  const layout = { bounds, pads: [pad, high], stick, unit: 2.5 };
  const enemy = { team: 1, heroIdx: 3, x: 2080, y: 1300 };
  const world = { state: 'playing', mechs: [enemy], blazeZones: [], isMechStealthedFrom: () => false };
  const slots = () => planThumbAlerts(world, 0, 1400, 1400, 1, 1600, 900, layout);
  const alarm = slots()[0];
  assert.equal(alarm.label, HERO_ROSTER[enemy.heroIdx].name);
  assert.equal(alarm.single, enemy);
  assert.ok(alarm.y + alarm.h < high.y, 'the uppermost button is above the old fixed threshold');
  enemy.y = 1550;
  for (const s of slots()) {
    assert.ok(s.h / layout.unit >= 18);
    assert.ok(!bounds.some(b => s.x < b.x + b.w && s.x + s.w > b.x && s.y < b.y + b.h && s.y + s.h > b.y));
  }
  const trap = { x: 775, y: 1730, ownerTeam: 1 };
  world.blazeZones.push(trap);
  assert.equal(slots().length, 2);
  world.isMechStealthedFrom = () => true;
  assert.ok(slots()[0].mine);
  assert.equal(slots().length, 1);
  world._camPeek = { active: true };
  assert.deepEqual(slots(), []);
});

test('edge marks merge close bearings and use the same jade hit event on a guest', () => {
  const world = {
    structures: [{ kind: 'base', team: 0, underAttackCd: 1.2, combatDelay: 0, x: 400, y: 2300 }],
    mechs: [{ team: 1, x: 1440, y: 2160 }, { team: 1, x: 1460, y: 2150 }],
  };
  const render = () => {
    const centers = [], labels = [];
    const ctx = new Proxy({
      translate(x, y) { centers.push([x, y]); },
      fillText(name) { labels.push(name); },
    }, { get: (obj, prop) => obj[prop] ?? (() => {}) });
    drawEdgeRadar(ctx, world, 0, 1400, 1400, 1, 1600, 900, [], 2.5);
    return [centers.length, labels];
  };
  assert.deepEqual(render(), [2, ['2']]);
  world.structures[0].underAttackCd = 0;
  assert.deepEqual(render(), [1, ['2']]);
  world._camPeek = { active: true };
  assert.deepEqual(render(), [0, []]);
});

test('fixed HUD occlusion counts toward offscreen groups without repeating a thumb alert', () => {
  const world = { state: 'playing', mechs: [] };
  const enemy = (x, y) => ({ team: 1, x: x - 800, y: (y - 450) / .86 });
  const map = { x: 10, y: 8, w: 210, h: 210 };
  const pad = { x: 1360, y: 660, w: 180, h: 180 };
  const render = () => {
    const thumbAlerts = planThumbAlerts(world, 0, 0, 0, 1, 1600, 900, { pads: [pad], unit: 2, bounds: [map, pad] });
    const hudBounds = [map, pad, ...thumbAlerts];
    const view = { camera: { camX: 0, camY: 0, camZoom: 1 }, width: 1600, height: 900, textScale: 1,
      thumbAlerts, hudBounds, bars: [{ x: -460, y: -360, halfWidth: 45, above: 20, below: 20 }] };
    const centers = [], labels = [];
    const ctx = new Proxy({
      translate(x, y) { centers.push([x, y]); },
      fillText(name) { labels.push(name); },
    }, { get: (obj, prop) => obj[prop] ?? (() => {}) });
    drawEdgeRadar(ctx, world, 0, 0, 0, 1, 1600, 900, hudBounds, 2, view);
    return { centers, labels, alerts: thumbAlerts.map(s => s.contacts.length) };
  };
  world.mechs.push(enemy(-40, 0), enemy(100, 75), enemy(340, 90));
  const result = render();
  assert.equal(result.centers.length, 1, 'a nearby nameplate does not turn a third visible enemy into a contact');
  assert.ok(result.centers[0][0] > map.x + map.w + 32);
  assert.deepEqual(result.labels, ['2']);
  world.mechs = [enemy(1430, 720), enemy(1460, 700)];
  assert.deepEqual(render(), { centers: [], labels: [], alerts: [2] });
  world.mechs.pop();
  assert.deepEqual(render(), { centers: [], labels: [], alerts: [1] });
});

test('the joystick exclusion follows a floating origin and resets without moving the idle guide', () => {
  const stick = { x: 10, y: 650, w: 160, h: 160 };
  const layout = { stick, movingStick: { w: 220, h: 220 }, stickArea: { x: 20, y: 400, w: 500, h: 500 } };
  assert.equal(stickBounds(layout, null), stick);
  assert.deepEqual(stickBounds(layout, { x: .72, y: .36 }), { x: 270, y: 470, w: 220, h: 220 });
  assert.equal(stickBounds(layout, null), stick);
  assert.equal(stick.x, 10);
});

test('the radar base can shrink on a phone without resizing the touch target or keeping a cleared frame', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 1, team: 0 });
  world.elapsed = 1;
  const stub = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
  const state = { minimapRect: {}, minimapCtx: stub, minimapCanvas: {}, minimapLastMs: Infinity };
  const slot = { x: 8, y: 10, w: 180 };
  for (const [pixels, contrast, width] of [[.53, false, 176], [1.1, false, 352], [.53, false, 176], [.53, true, 352]]) {
    state.pixelScale = pixels;
    state.highContrast = contrast;
    state.minimapLastMs = Infinity;
    drawMinimap(stub, state, observedField(world, 0), 0, 0, 0, 1280, 720, 16, 1280, 1, slot);
    assert.equal(state.minimapCanvas.width, width);
    assert.equal(state.minimapCanvas.height, width);
    assert.ok(Number.isFinite(state.minimapLastMs));
    assert.deepEqual(state.minimapRect, { ...slot, h: slot.w });
  }
});
