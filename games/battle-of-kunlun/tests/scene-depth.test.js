import test from 'node:test';
import assert from 'node:assert/strict';

import { SimulationWorld } from '../js/engine/world.js';
import { deployFormation } from '../js/engine/minions.js';
import { MOUNTAIN_PASSES } from '../js/core/mountain-passes.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { drawBattlefield } from '../js/render/scene.js';
import { drawArrowShadows, drawBarrageArrows } from '../js/render/projectiles.js';
import { drawFieldObjects } from '../js/render/valley-floor.js';
import { ridgeCover } from '../js/render/terrain-cover.js';
import { OPEN_RIDGE_PATHS, RIDGE_PATHS } from '../js/render/ridges.js';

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
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
    measureText: text => ({ width: text.length * 12 }),
  }, { get: (obj, key) => obj[key] ?? noop });
}

// Use the real painter with immediately decodable sheets. Inspect which
// plane received each stamp without depending on a particular canvas backend.
test.before(() => {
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
    constructor(path) { this.path = path?.path ?? path; }
    rect() {}
    lineTo() {}
    moveTo() {}
    closePath() {}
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
    assert.equal(canopy().length, 7);
  });

  test(`seat ${team} sees the correct ridge, breach and repair on the far side`, () => {
    const { world } = prepare(team);
    for (const pass of MOUNTAIN_PASSES) {
      const wall = MOUNTAIN_PASSES[team ? pass.slot ^ 1 : pass.slot];
      const sample = () => ridgeCover(wall.x, wall.y - 56, fieldView(world, team));
      world.openPasses = 0;
      const solid = sample();
      assert.equal(solid.clear.path === RIDGE_PATHS[wall.wall.id], true);
      world.openPasses = pass.bit;
      const cut = sample();
      assert.equal(cut.clear.path === OPEN_RIDGE_PATHS[wall.slot], true);
      assert.notEqual(cut, solid);
      world.openPasses = 0;
      assert.equal(sample(), solid);
    }
  });
}

test('a minion and a wild beast share the wall mask on the shadow and figure, never cut through a roof', async () => {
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
    const silhouette = open ? OPEN_RIDGE_PATHS[wall.slot] : RIDGE_PATHS[wall.wall.id];
    assert.ok(stamps.every(a => a.mask?.path === silhouette));
  }
  world.neutrals[0].obscured = true;
  soldier.alive = false;
  assert.equal(scene().length, 0);
});

test('a low shot respects the ridge, a piercing shot stays readable, and no mask follows the next volley', () => {
  const { world } = prepare();
  const pass = MOUNTAIN_PASSES[3];
  const view = fieldView(world);
  const low = { x: pass.x, y: pass.y - 56, style: 'arrow', height: 18, angle: 0 };
  const high = { ...low, wallPierce: true };
  const ctx = context(), masks = [];
  ctx.fill = () => masks.push(ctx.mask?.path);
  drawArrowShadows(ctx, [low, high], view);
  drawBarrageArrows(ctx, [low], view);
  assert.ok(masks.length && masks.every(path => path === RIDGE_PATHS[pass.wall.id]));
  masks.length = 0;
  drawBarrageArrows(ctx, [high], view);
  assert.ok(masks.length && masks.every(path => !path));
  low.y = pass.y + 120;
  drawArrowShadows(ctx, [low], view);
  drawBarrageArrows(ctx, [low], view);
  assert.ok(masks.every(path => !path));
  assert.equal(ctx.states.length, 0);
});
