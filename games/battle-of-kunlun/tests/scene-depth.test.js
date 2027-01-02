import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

import { SimulationWorld } from '../js/engine/world.js';
import { advanceStrike } from '../js/engine/wild-hunt.js';
import { deployFormation } from '../js/engine/minions.js';
import { lineBlockedByWalls } from '../js/core/math.js';
import { MOUNTAIN_PASSES, setOpenPasses } from '../js/core/mountain-passes.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { drawBattlefield } from '../js/render/scene.js';
import { stagePebble } from '../js/render/strikes.js';
import { drawWild } from '../js/render/structures.js';
import { stageWildStrike } from '../js/render/wild-strike.js';
import { drawWildShock } from '../js/render/guardian-strike.js';
import { drawWildWarning } from '../js/render/wild-warning.js';
import { WILD_STRIKES } from '../js/core/wild-strike.js';
import { GROUND_SCALE, RISE_SCALE } from '../js/core/valley.js';
import { drawShockwaves } from '../js/render/impacts.js';
import { drawMinionImpact } from '../js/render/minions.js';
import { stageShots } from '../js/render/projectiles.js';
import { drawFieldObjects } from '../js/render/valley-floor.js';
import { ridgeCover } from '../js/render/terrain-cover.js';
import { drawAfterimages } from '../js/render/entities.js';
import { drawSlashArcs } from '../js/render/effects.js';
import { clipSwing, SWING_LIFT } from '../js/render/swing-cover.js';
import { replaySwing } from '../js/engine/melee.js';
import { HERO_ROSTER, encodeSwing } from '../js/core/constants.js';
import { prepareRidges } from '../js/render/ridges.js';

const noop = () => {};
function context() {
  const images = [], states = [];
  return new Proxy({
    globalAlpha: 1, images, states, mask: null,
    save() { states.push([this.globalAlpha, this.mask]); },
    restore() { [this.globalAlpha, this.mask] = states.pop(); },
    clip(path, fill) { if (fill === 'evenodd') this.mask = path; },
    drawImage(image, ...args) {
      if (image.path) images.push({ image: image.path, args, mask: this.mask, alpha: this.globalAlpha });
    },
    createImageData: (width, height) => ({ data: new Uint8ClampedArray(4 * width * height) }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
    measureText: text => ({ width: text.length * 12 }),
  }, { get: (obj, key) => key in obj ? obj[key] : noop });
}

// Use the real painter with immediately decodable sheets. Inspect which
// plane received each stamp without depending on a particular canvas backend.
test.before(async () => {
  assert.ok(await prepareRidges(url => ({ ok: true, json: () => JSON.parse(readFileSync(url, 'utf8')) })));
  globalThis.document = { createElement: () => ({ getContext: context }) };
  globalThis.Image = class {
    width = 1536;
    naturalWidth = 1536;
    set src(url) {
      this.path = new URL(url).pathname.split('/').at(-1);
      queueMicrotask(() => this.onload());
    }
  };
  globalThis.Path2D = class {
    constructor(path) { this.loops = path ? [...path.loops] : []; }
    rect(x, y, w, h) { this.loops.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]); }
    lineTo(x, y) { this.loops.at(-1)?.push([x, y]); }
    moveTo(x, y) { this.loops.push([[x, y]]); }
    closePath() {}
    addPath(path) { this.loops.push(...path.loops); }
    contains(x, y) {
      let inside = false;
      for (const loop of this.loops) {
        let [a, b] = loop.at(-1);
        for (const [u, v] of loop) {
          if ((b > y) !== (v > y) && x < a + (u - a) * (y - b) / (v - b)) inside = !inside;
          a = u;
          b = v;
        }
      }
      return inside;
    }
  };
});
test.after(() => {
  delete globalThis.document;
  delete globalThis.Image;
  delete globalThis.Path2D;
});

function prepare(team = 0) {
  const world = new SimulationWorld();
  const hero = world.startSolo({ team, heroIdx: 3, assist: false, aiEnabled: false, rosterSeed: 74 });
  Object.assign(world, { mechs: [hero], minions: [], portals: [], fountains: [], structures: [],
    neutrals: [], pendingSpawns: [], weather: null, zones: [] });
  world.bushes = [world.bushes[team]];
  return { world, hero };
}

function fieldView(source, team = 0) {
  const world = sceneForTeam(source, team);
  const local = world.mechs[0];
  return { local, world, team, time: 0, now: 4, inView: () => true,
    tags: [], targets: [], march: new Map(), facing: new Map(), passMotion: { times: [] },
    textScale: 1, width: 1280, height: 720, camera: { camX: local.x, camY: local.y, camZoom: 1 } };
}

async function warmed(paint) {
  paint();
  await new Promise(resolve => setImmediate(resolve));
  return paint();
}

for (const team of [0, 1]) {
  test(`seat ${team} crosses complete rows of reeds while the bed and shadows stay on the ground`, async () => {
    const { world, hero } = prepare(team);
    const root = world.bushes[0];
    const frame = () => {
      const ctx = context(), view = fieldView(world, team);
      drawBattlefield(ctx, view.world, view);
      assert.equal(ctx.states.length, 0);
      return ctx.images;
    };
    for (const [y, before] of [[-120, 0], [-1, 3], [1, 4], [120, 7]]) {
      hero.x = root.x;
      hero.y = root.y + (team ? -y : y);
      const stamps = await warmed(frame);
      const rows = stamps.filter(a => a.image === 'garden.webp' && a.args[3] === 192);
      const bed = stamps.find(a => a.image === 'garden.webp' && a.args[3] === 384);
      const shadow = stamps.find(a => a.image === 'five-tails.webp' && a.args[3] < 64);
      const pilot = stamps.find(a => a.image === 'five-tails.webp' && a.alpha > .75);
      assert.ok(bed && shadow && pilot);
      assert.equal(rows.length, 7);
      assert.ok(stamps.indexOf(bed) < stamps.indexOf(shadow));
      assert.ok(stamps.indexOf(shadow) < stamps.indexOf(rows[0]));
      assert.equal(rows.filter(a => stamps.indexOf(a) < stamps.indexOf(pilot)).length, before);
      assert.ok(rows.every(a => a.alpha > 0 && a.alpha <= 1));
    }
    const patch = { x: root.x, y: root.y, artId: 'stubble', life: 18, maxLife: 36 };
    world.zones.push(patch);
    const canopy = () => {
      const ctx = context(), view = fieldView(world, team), bodies = [];
      drawFieldObjects(ctx, view.world, view, bodies);
      return bodies;
    };
    assert.equal(canopy().length, 0);
    patch.life = 0;
    const dry = canopy();
    assert.equal(dry.length, 7);
    // Snow remains on each row in the lull, independent of gusts or a
    // hidden body. The tops bend down but the roots never move.
    world.weather = { condition: 'snow', strength: .39, pack: 1 };
    const heavy = canopy();
    assert.deepEqual(heavy.map(layer => layer.depth), dry.map(layer => layer.depth));
    assert.ok(heavy.every((layer, i) => layer.body.pack === 1 && layer.body.height < dry[i].body.height));
    world.weather.strength = .12;
    world.weather.pack = .2;
    assert.ok(canopy().every((layer, i) => layer.body.height > heavy[i].body.height));
  });

  test(`seat ${team} sees the correct ridge, breach and repair on the far side`, () => {
    const { world } = prepare(team);
    for (const pass of MOUNTAIN_PASSES) {
      const wall = MOUNTAIN_PASSES[team ? pass.slot ^ 1 : pass.slot];
      const sample = () => ridgeCover(wall.x, wall.y - 56, fieldView(world, team));
      world.openPasses = 0;
      const solid = sample();
      assert.ok(solid.behind.contains(wall.x, wall.y - 22));
      assert.equal(solid.clear.contains(wall.x, wall.y - 22), false);
      world.openPasses = pass.bit;
      const cut = sample();
      assert.equal(cut.behind.contains(wall.x, wall.y - 22), false);
      assert.ok(cut.clear.contains(wall.x, wall.y - 22));
      assert.notEqual(cut, solid);
      world.openPasses = 0;
      assert.ok(sample().behind.contains(wall.x, wall.y - 22));
    }
  });
}

test('reused field lists cannot retain a hidden body or an old tally after taking control', () => {
  for (const team of [0, 1]) {
    const { world, hero } = prepare(team);
    const foe = { ...hero, id: 'visitor', x: hero.x + 61, team: 1 - team };
    world.mechs.push(foe);
    const layers = { bodies: [], strikes: [], visible: [], heroes: [], behindGate: [] };
    for (const covered of [false, true, false]) {
      const view = { ...fieldView(world, team), layers };
      view.world.isMechStealthedFrom = () => covered;
      drawBattlefield(context(), view.world, view);
      assert.equal(view.visible, layers.visible);
      assert.equal(view.visible.length, covered ? 1 : 2);
      assert.equal(layers.heroes.length, view.visible.length);
      assert.equal(layers.behindGate.length, view.visible.length);
      assert.equal(view.targets.some(t => t.actor.id === foe.id), !covered);
    }
  }
});

test('a minion and a wild beast cast shadows on the ground and pass behind the same rock', async () => {
  const { world, hero } = prepare();
  deployFormation(world, hero.team, 1600, 'mid');
  const wall = MOUNTAIN_PASSES[3];
  const position = { x: wall.x, y: wall.y - 56 };
  const soldier = Object.assign(world.minions[0], position);
  world.minions = [soldier];
  world.bushes = [];
  world.neutrals = [{ ...position, alive: true, r: 26, kind: 'earth_boar', hp: 40, maxHp: 90 }];
  hero.x = wall.x;
  hero.y = wall.y + 130;
  const scene = () => {
    const view = fieldView(world), ctx = context();
    drawBattlefield(ctx, world, view);
    assert.equal(ctx.states.length, 0);
    assert.deepEqual(view.behindGate.map(actor => actor.target), [hero]);
    return ctx.images.filter(a => ['sun-cast.webp', 'shrines.webp'].includes(a.image));
  };
  for (const open of [false, true, false]) {
    world.openPasses = open ? wall.bit : 0;
    const stamps = await warmed(scene);
    assert.deepEqual(stamps.map(a => a.image), ['sun-cast.webp', 'sun-cast.webp', 'shrines.webp', 'shrines.webp']);
    assert.ok(stamps.every(a => a.mask?.contains(wall.x, wall.y - 22) === open));
  }
  world.neutrals[0].obscured = true;
  soldier.alive = false;
  assert.equal(scene().length, 0);
});

test('a low shot respects the ridge, a piercing shot stays readable, and no mask follows the next volley', () => {
  const { world } = prepare();
  const pass = MOUNTAIN_PASSES[3];
  const view = fieldView(world);
  const low = { x: pass.x, y: pass.y - 56, style: 'arrow', height: 18, angle: 0, ownerTeam: 0 };
  const high = { ...low, wallPierce: true };
  const ctx = context(), masks = [];
  ctx.fill = () => masks.push(ctx.mask);
  const paint = arrows => {
    world.barrageArrows = arrows;
    world.bushes = [];
    const next = fieldView(world);
    next.inView = (x, y) => x === low.x && y === low.y;
    masks.length = 0;
    drawBattlefield(ctx, world, next);
    assert.equal(ctx.states.length, 0);
  };
  const queue = [];
  stageShots(ctx, [low, high], view, queue);
  assert.ok(!queue[0].cover.clear.contains(pass.x, pass.y - 22));
  assert.equal(queue[1].cover, null);
  paint([low]);
  const clipped = masks.filter(Boolean);
  assert.ok(clipped.length && clipped.every(path => !path.contains(pass.x, pass.y - 22)));
  paint([high]);
  assert.ok(masks.length && masks.every(path => !path));
  low.y = pass.y + 120;
  paint([low]);
  assert.ok(masks.length && masks.every(path => !path || path.contains(low.x, low.y)));
});

for (const team of [0, 1]) {
  test(`seat ${team} sees a friendly missile pass behind the pilot and incoming danger ahead, once each`, async () => {
    const { world, hero } = prepare(team);
    const sign = team ? -1 : 1;
    const x = hero.x + 13 * sign, y = hero.y - 86 * sign;
    const shot = { x, y, style: 'aa_bolt', ownerTeam: team, height: 12, angle: sign * Math.PI / 2 };
    world.bushes = [];
    world.barrageArrows = [shot];
    const paint = () => {
      const view = fieldView(world, team), ctx = context();
      const missile = view.world.barrageArrows[0];
      ctx.translate = (x, y) => {
        if (x === missile.x && y < missile.y) ctx.images.push({ image: 'bolt' });
      };
      drawBattlefield(ctx, view.world, view);
      assert.equal(ctx.states.length, 0);
      return ctx.images.filter(a => a.image === 'bolt' || (a.image === 'five-tails.webp' && a.alpha > .75))
        .map(a => a.image);
    };
    const behind = ['bolt', 'five-tails.webp'];
    const front = [...behind].reverse();
    assert.deepEqual(await warmed(paint), behind);
    shot.height = 95;
    assert.deepEqual(paint(), front);
    shot.height = 12;
    shot.ownerTeam = 1 - team;
    assert.deepEqual(paint(), front);
    shot.angle = Math.PI;
    assert.deepEqual(paint(), behind);
    shot.angle = sign * Math.PI / 2;
    hero.dead = true;
    const view = fieldView(world, team), queue = [];
    stageShots(context(), view.world.barrageArrows, view, queue);
    assert.ok(Number.isFinite(queue[0].depth));
    assert.equal(shot.height, 12);
  });
}

test('a bend has both arms and a stone on the far shoulder cannot cover someone already inside the breach', () => {
  const { world } = prepare();
  const view = fieldView(world);
  // Real elbows on either side of the downstream lair.
  for (const { x1: x, y1: y } of [world.obstacles[25], world.obstacles[26]]) {
    const corner = ridgeCover(x, y, view);
    assert.ok(corner.behind.contains(x, y - 25));
    assert.ok(corner.clear.contains(x, y - 120));
  }
  const pass = MOUNTAIN_PASSES[1];
  world.openPasses = pass.bit;
  const far = ridgeCover(3110, 2492, view);
  const inside = ridgeCover(3110, 2530, view);
  assert.ok(far.behind.contains(3110, 2508));
  assert.ok(inside.clear.contains(3110, 2508));
  assert.ok(!inside.behind.contains(3110, 2508));
  world.openPasses = 0;
  assert.ok(ridgeCover(3110, 2530, view).behind.contains(3110, 2508));
});

test('river fish and glints run below both arms of the bend, independently of a pilot inside the gap', async () => {
  const { world, hero } = prepare();
  const gap = MOUNTAIN_PASSES[1];
  world.weather = { level: 0, rain: 0, night: 0 };
  world.bushes = [];
  Object.assign(hero, { x: 3110, y: 2530, combatDelay: 0 });
  let saved;
  for (const open of [false, false, true, false]) {
    world.openPasses = open ? gap.bit : 0;
    const render = () => {
      const ctx = context(), view = fieldView(world);
      const fish = [], glints = [];
      ctx.fill = () => { if (ctx.fillStyle === '#dd5c35') fish.push(ctx.mask); };
      ctx.stroke = () => { if (ctx.strokeStyle === '#c8fff5a0') glints.push(ctx.mask); };
      view.time = 26;
      drawBattlefield(ctx, world, view);
      assert.equal(ctx.states.length, 0);
      assert.equal(ctx.mask, null);
      return { fish, glints };
    };
    const { fish, glints } = await warmed(render);
    assert.ok(fish.length && glints.length);
    const floor = fish[0];
    assert.ok([...fish, ...glints].every(mask => mask === floor));
    for (const id of [13, 25, 14, 26, 21, 22]) {
      const rock = world.obstacles[id];
      assert.equal(floor.contains(rock.x, rock.y), false, 'stone ' + id);
    }
    assert.equal(floor.contains(2450, 2450), true);
    assert.equal(floor.contains(gap.x, gap.y), open);
    assert.equal(floor.contains(3110, 2508), false);
    const body = ridgeCover(hero.x, hero.y, fieldView(world));
    assert.equal(body.clear.contains(3110, 2508), open);
    if (saved?.open === open) assert.equal(saved.floor, floor);
    saved = { open, floor };
  }
});

test('a glancing sweep follows the round lip of an opened pass', () => {
  const { world } = prepare();
  setOpenPasses(world, MOUNTAIN_PASSES[0].bit);
  const cut = { x: 377, y: 994, radius: 164 };
  let limit;
  clipSwing({ clip(path) { limit = path; } }, cut, { world, survey: true });
  // Two points a few units apart on opposite sides of the curved cap.
  for (const [x, y, visible] of [[494, 1091, false], [494, 1087, true]]) {
    assert.equal(!lineBlockedByWalls(cut.x, cut.y, x, y, world.obstacles, visible ? 1 : -1), visible);
    assert.equal(limit.contains(x, y - SWING_LIFT), visible);
  }
});

for (const team of [0, 1]) {
  test(`seat ${team} sees a sweep stop at stone, pass through a breach and stop on repair; thunder passes through`, () => {
    const { world } = prepare(team);
    const pass = MOUNTAIN_PASSES[0];
    const paint = (survey = false) => {
      const view = fieldView(world, team), ctx = context(), clips = [];
      view.survey = survey;
      ctx.clip = (path, rule) => { if (!rule) clips.push(path); };
      drawSlashArcs(ctx, view.world.slashArcs, view);
      assert.equal(ctx.states.length, 0);
      return clips;
    };
    function swing(index) {
      const hero = HERO_ROSTER[index], cfg = hero.attack;
      world.slashArcs.length = 0;
      replaySwing(world, pass.x - 82, pass.y, encodeSwing({ hero, cfg, angle: 0, range: cfg.range }));
    }
    swing(3);
    const [loading] = paint(true);
    assert.ok(loading);
    assert.equal(paint()[0], loading);
    const wall = MOUNTAIN_PASSES[team];
    const sign = team ? -1 : 1;
    let previous;
    for (const open of [false, false, true, false]) {
      setOpenPasses(world, open ? pass.bit : 0);
      const [limit] = paint();
      assert.ok(limit.contains(wall.x - sign * 60, wall.y - SWING_LIFT));
      assert.equal(limit.contains(wall.x + sign * 56, wall.y - SWING_LIFT), open);
      // The opening frees the centre of the stroke, never its blocked flank.
      assert.ok(!limit.contains(wall.x + sign * 16, wall.y - sign * 116 - SWING_LIFT));
      if (previous?.open === open) assert.equal(previous.limit, limit);
      previous = { open, limit };
    }
    swing(6);
    assert.equal(paint().length, 0);
  });

  test(`seat ${team} clips a dash echo at its old feet without revealing a hidden runner`, async () => {
    const { world, hero } = prepare(team);
    const wall = MOUNTAIN_PASSES[team ? 2 : 3];
    const pass = MOUNTAIN_PASSES[3];
    const echo = { x: pass.x, y: pass.y + (team ? 56 : -56), height: 0, team, heroIdx: 3,
      pose: 7, angle: 0, owner: hero.id, life: .14, maxLife: .24 };
    world.afterimages.push(echo);
    const render = () => {
      const ctx = context(), view = fieldView(world, team);
      view.visible = [];
      drawAfterimages(ctx, view.world, view);
      assert.equal(ctx.mask, null);
      assert.equal(ctx.states.length, 0);
      return ctx.images;
    };
    for (const open of [false, true, false]) {
      setOpenPasses(world, open ? pass.bit : 0);
      const stamps = await warmed(render);
      assert.ok(stamps.length && stamps.every(a => a.image === 'five-tails.webp'));
      assert.equal(stamps.every(a => !a.mask || a.mask.contains(wall.x, wall.y - 22)), open);
    }
    echo.team = 1 - team;
    assert.deepEqual(render(), []);
  });
}

test('a thrown stone has one flight and one shadow at every level of detail', () => {
  const { world } = prepare();
  const view = fieldView(world);
  const arc = { style: 'pebble', x1: 715, y1: 880, x2: 1045, y2: 962, maxLife: .42 };
  for (const t of [0, .22, .5, .87, 1]) {
    arc.life = (1 - t) * arc.maxLife;
    let normal;
    for (const [crowded, reduced] of [[false, false], [true, false], [false, true]]) {
      Object.assign(view, { crowded, reduced });
      const ctx = context(), queue = [], shadows = [], stones = [];
      ctx.drawImage = (image, x, y, width, height) => shadows.push([x + width / 2, y + height / 2]);
      stagePebble(ctx, arc, view, queue);
      assert.equal(shadows.length, 1);
      assert.equal(queue.length, 1);
      const { body, draw, motion, depth } = queue[0];
      assert.equal(body, arc);
      assert.equal(depth, motion.y + motion.z * GROUND_SCALE / RISE_SCALE);
      ctx.translate = (x, y) => stones.push([x, y]);
      draw(ctx, body, view, motion);
      assert.equal(shadows.length, 1);
      assert.equal(ctx.states.length, 0);
      assert.deepEqual(stones[0], [motion.x, motion.y - motion.z * RISE_SCALE / GROUND_SCALE]);
      normal ??= { stones, shadows, depth };
      assert.deepEqual({ stones, shadows, depth }, normal);
      if (t === .5) assert.ok(depth > arc.y2 && motion.z > 120);
      if (t === 1) assert.deepEqual(stones[0], [arc.x2, arc.y2]);
    }
  }
});

for (const team of [0, 1]) {
  test(`seat ${team} keeps guardian bursts, feathers and thrown stones on the near side of repaired rock`, () => {
    const { world, hero } = prepare(team);
    const pass = MOUNTAIN_PASSES[0], ctx = context();
    const camp = { x: pass.x - 82, y: pass.y, aoeRadius: 185, alive: true };
    world.neutrals.push(camp);
    Object.assign(hero, { x: pass.x + 60, y: pass.y });
    for (const open of [false, true, false]) {
      setOpenPasses(world, open ? pass.bit : 0);
      for (const kind of ['tyrant', 'overlord']) {
        camp.kind = kind;
        camp.strike = null;
        const view = fieldView(world, team);
        const caster = view.world.neutrals[0];
        for (const windup of [.48, 0]) {
          let mask;
          ctx.clip = path => { mask = path; };
          caster.aoeWindup = windup;
          drawWildShock(ctx, caster, view, { angle: team * Math.PI, shock: .3 });
          assert.ok(mask?.contains(caster.x, caster.y));
          assert.equal(mask.contains(view.local.x, view.local.y), open, kind);
          assert.equal(ctx.states.length, 0);
        }
      }
      for (const kind of ['blue_buff', 'red_buff']) {
        Object.assign(camp, { kind, aoeWindup: 0, strike: { x: hero.x, y: hero.y, remaining: .015 } });
        const view = fieldView(world, team), bodies = [];
        stageWildStrike(ctx, view.world.neutrals[0], view, bodies);
        assert.equal(bodies.length > 0, open, kind);
        assert.equal(ctx.states.length, 0);
      }
    }
  });

  test(`seat ${team} matches wild warnings to the same locked attack through a breach and repair`, () => {
    const { world, hero } = prepare(team);
    const pass = MOUNTAIN_PASSES[0];
    const camp = { kind: 'blue_buff', name: '灌灌', x: pass.x - 82, y: pass.y,
      atkDmg: 16, strike: { x: pass.x + 60, y: pass.y, remaining: .1 } };
    world.neutrals.push(camp);
    Object.assign(hero, { x: camp.strike.x, y: camp.strike.y, spawnProtectTimer: 0 });
    const ctx = context();
    let mask;
    ctx.clip = (path, rule) => { if (!rule) mask = path; };
    const warn = open => {
      setOpenPasses(world, open ? pass.bit : 0);
      const view = fieldView(world, team);
      const caster = view.world.neutrals[0];
      mask = null;
      drawWildWarning(ctx, caster, view);
      assert.equal(ctx.states.length, 0);
      assert.ok(mask?.contains(caster.x, caster.y));
      assert.equal(mask.contains(view.local.x, view.local.y), open);
      return mask;
    };
    for (const quake of [false, true]) {
      camp.aoeRadius = 185;
      camp.aoeWindup = quake ? .45 : 0;
      const original = warn(false);
      assert.equal(warn(false), original);
      warn(true);
      warn(false);
    }
    camp.aoeWindup = 0;
    for (const open of [false, true, false]) {
      camp.strike.remaining = .1;
      warn(open);
      const hp = hero.hp;
      advanceStrike(world, camp, .1);
      assert.equal(hero.hp < hp, open);
      assert.equal(camp.strike.x, pass.x + 60);
    }
  });
}

test('raised water and soil have separate shadows and pass in front of or behind creatures', () => {
  for (const kind of ['earth_boar', 'flood_ape']) for (const crowded of [true, false]) {
    const ctx = context(), shadows = [], pieces = [], bodies = [];
    const camp = { kind, x: 420, y: 500, accent: '#e5aaaa', strike: { x: 480, y: 500, remaining: -.12 } };
    const view = { crowded, survey: true };
    ctx.arc = (x, y) => shadows.push([x, y]);
    ctx.translate = (x, y) => pieces.push([x, y]);
    stageWildStrike(ctx, camp, view, bodies);
    assert.equal(bodies.length, crowded ? 4 : 8);
    assert.equal(shadows.length, bodies.length);
    assert.equal(pieces.length, 0);
    for (const { depth, body, draw } of bodies) {
      assert.equal(depth, body.y + body.z * GROUND_SCALE / RISE_SCALE);
      draw(ctx, body, view);
    }
    assert.equal(shadows.length, bodies.length);
    assert.equal(pieces.length, bodies.length);
    for (const [i, [x, y]] of pieces.entries()) {
      assert.equal(shadows[i][0], x);
      assert.equal(y, shadows[i][1] - bodies[i].body.z * RISE_SCALE / GROUND_SCALE);
    }
    assert.equal(ctx.states.length, 0);
  }
});

test('the wild throw puts its shadow on the floor once and keeps its warning above the melee', () => {
  const ctx = context(), ground = [], thrown = [];
  ctx.arc = (x, y) => ground.push([x, y]);
  ctx.translate = (x, y) => thrown.push([x, y]);
  const camp = { kind: 'red_buff', x: 400, y: 620, strike: {
    x: 650, y: 480, remaining: WILD_STRIKES.red_buff.windup * .42 } };
  const bodies = [];
  stageWildStrike(ctx, camp, {}, bodies);
  assert.equal(bodies.length, 1);
  const [{ body: stone, draw, depth }] = bodies;
  assert.equal(depth, Infinity);
  assert.ok(stone && Math.abs(stone.u - .5) < 1e-6);
  assert.equal(ground.length, 1);
  draw(ctx, stone, {});
  assert.equal(ground.length, 1);
  assert.equal(thrown[0][0], ground[0][0]);
  assert.ok(thrown[0][1] < ground[0][1]);
  assert.equal(ctx.states.length, 0);
  camp.strike.x = 410;
  camp.strike.y = 600;
  stageWildStrike(ctx, camp, {}, bodies);
  assert.equal(bodies.at(-1).body, camp);
  assert.equal(ground.length, 1);
});

for (const team of [0, 1]) {
  test(`seat ${team} tests water and stone contact at their own feet during a breach and repair`, () => {
    const { world } = prepare(team);
    const pass = MOUNTAIN_PASSES[0], wall = MOUNTAIN_PASSES[team];
    const x = wall.x, y = wall.y - 56;
    for (const open of [false, true, false]) {
      setOpenPasses(world, open ? pass.bit : 0);
      const view = fieldView(world, team);
      const draw = (style, px, py, radius = 0) => {
        const ctx = context(), stamps = [];
        ctx.translate = (left, top) => stamps.push({ left, top, mask: ctx.mask });
        if (style === 'ram') {
          drawMinionImpact(ctx, { x: px - 31, y: py, team, hitX: px + 19, hitY: py, flash: .05 },
            { ...view, reduced: true, visible: [] });
        } else {
          drawShockwaves(ctx, [{ style, x: px, y: py, radius, maxRadius: 200,
            color: '#58dada', alpha: .7, maxAlpha: 1 }], view);
        }
        assert.equal(ctx.states.length, 0);
        return stamps;
      };
      // The first rain splash lands here although the cloud centre is
      // over a hundred units away on the other side of the pass.
      const rain = draw('frost', x + 112, y + 38);
      assert.ok(rain.length >= 3);
      assert.ok(Math.abs(rain[0].left - x) < .01 && Math.abs(rain[0].top - y) < .01);
      for (const stamp of [rain[0], ...['skip', 'grit', 'fizzle', 'ram'].map(style => draw(style, x, y)[0])]) {
        assert.equal(stamp.mask?.contains(x, wall.y - 22) ?? true, open);
      }
      // The right-hand crest would start inside solid rock. The other
      // crests are independent of this one.
      const breakers = draw('flood', x - 55, wall.y - 16, 100);
      assert.equal(breakers.some(p => Math.hypot(p.left - x, p.top - wall.y) < .01), open);
      assert.ok(breakers.some(p => p.left < x - 95));
    }
  });
}

test('only a distant, quiet bystander yields its name to a melee, never a threat or scouted wound', () => {
  const { world, hero } = prepare();
  const view = fieldView(world);
  const camp = { x: hero.x + 260, y: hero.y, kind: 'earth_boar', name: '狸力', hp: 250, maxHp: 250, leashDist: 320 };
  const pose = { lift: 0, frame: { row: 7, pose: 1 }, scale: 1 };
  const sample = (state, crowded = true) => {
    const ctx = context();
    view.tags.length = 0;
    view.crowded = crowded;
    drawWild(ctx, { ...camp, ...state }, view, pose);
    assert.equal(ctx.states.length, 0);
    return view.tags.length;
  };
  assert.equal(sample({}, false), 1);
  assert.equal(sample({}), 0);
  assert.equal(sample({ hp: 249 }), 1);
  assert.equal(sample({ x: hero.x + 106 }), 1);
  assert.equal(sample({ aggroTargetId: hero.id }), 1);
  assert.equal(sample({ aoeWindup: .2 }), 1);
  view.world._camPeek = { active: true };
  assert.equal(sample({}), 1);
});
