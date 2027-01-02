import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ARENA_BUSHES,
  ARENA_OBSTACLES,
  CAMERA_VIEW_MODES,
  CANVAS_H,
  CANVAS_W,
  COMBAT_DEPTH_CONFIG,
  DEFAULT_CAMERA_MODE,
  HERO_ROSTER,
  TEAM_BLUE,
  TEAM_RED,
  THUMB_OCCLUSION_ZONES,
  WORLD_H,
  WORLD_W,
} from '../js/core/constants.js';
import { GROUND_SCALE, viewSign } from '../js/core/valley.js';
import { raycastWallHit } from '../js/core/math.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { setPracticeFrame } from '../js/engine/world-camera.js';
import { SimulationWorld } from '../js/engine/world.js';
import { getSkillAimSpec } from '../js/engine/skills.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { damageMech, handleMechDeath } from '../js/engine/combat.js';
import { onTowerRoad } from '../js/core/lanes.js';
import { drawObjectiveTag, drawStructure, drawTowerLock, drawTowerReach, drawWild } from '../js/render/structures.js';
import { drawTags } from '../js/render/scene.js';
import { beastMotion } from '../js/core/beast-motion.js';
import { drawDomains, drawFootprint, drawHeroTags } from '../js/render/entities.js';
import { drawCampSigns } from '../js/render/valley-floor.js';
import { stageWildStrike } from '../js/render/wild-strike.js';
import { GUIDE } from '../js/render/space.js';
import { drawWildWarning } from '../js/render/wild-warning.js';
import { alertRadius, WILD_STRIKES } from '../js/core/wild-strike.js';
import { drawGroundLabel, reserveEffect, roomForLabel } from '../js/render/nameplate.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { drawAimGuides, drawPopups } from '../js/render/effects.js';
import { drawCameraPeekBadge, drawStatusPanel, layoutStatusPanel, drawThumbZoneAlerts } from '../js/render/overlay.js';
import { InputController } from '../js/ui/input.js';

function getWallCrossPair(obs, offsetFromSurface = 64) {
  const x1 = obs.x1 ?? obs.x;
  const y1 = obs.y1 ?? obs.y;
  const x2 = obs.x2 ?? x1;
  const y2 = obs.y2 ?? y1;
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const nx = len > 1e-3 ? -dy / len : 0;
  const ny = len > 1e-3 ? dx / len : 1;
  const dist = (obs.r || 28) + offsetFromSurface;
  return {
    mx,
    my,
    nx,
    ny,
    ax: mx - nx * dist,
    ay: my - ny * dist,
    bx: mx + nx * dist,
    by: my + ny * dist,
  };
}

function createFakeCtx() {
  const fillTextCalls = [];
  const fillRectCalls = [];
  const strokeCalls = [];
  const arcCalls = [];
  const lineToCalls = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    save: () => {},
    restore: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: (x, y) => { lineToCalls.push({ x, y }); },
    arc: (x, y, r) => { arcCalls.push({ x, y, r }); },
    arcTo: () => {},
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    setLineDash: () => {},
    fillRect: (x, y, w, h) => { fillRectCalls.push({ x, y, w, h, fill: ctx.fillStyle }); },
    strokeRect: () => {},
    strokeText: () => {},
    fill: () => {},
    stroke: () => { strokeCalls.push({ strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }); },
    measureText: (txt) => ({ width: String(txt || '').length * 8 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    fillText: (txt, x, y) => { fillTextCalls.push({ txt: String(txt), x, y, fill: ctx.fillStyle }); },
  };
  return { ctx, fillTextCalls, fillRectCalls, strokeCalls, arcCalls, lineToCalls };
}

test('camp tracks appear only at a visible crossing, measured from the nest even during pursuit', () => {
  const { ctx, arcCalls } = createFakeCtx();
  const pilot = { x: 0, y: 100 };
  const camp = { alive: true, x: 100, y: 100, homeX: 100, homeY: 100, atkRange: 210, leashDist: 260 };
  const world = { neutrals: [camp], obstacles: [] };
  const view = { local: pilot, inView: () => true };
  const tracks = [];
  ctx.translate = (x, y) => tracks.push([x, y]);
  const signs = () => {
    tracks.length = 0;
    drawCampSigns(ctx, world, view);
    return tracks;
  };
  const edge = 100 + alertRadius(camp);
  pilot.x = edge + 90;
  assert.deepEqual(signs(), []);
  pilot.x = edge + 27;
  assert.deepEqual(signs(), [[edge, 100]]);
  world.obstacles.push({ x: 170, y: 100, r: 18 });
  assert.deepEqual(signs(), []);
  world.obstacles.length = 0;
  Object.assign(camp, { chasing: true, x: 210 });
  pilot.x = 341;
  assert.deepEqual(signs(), [[100 + camp.leashDist, 100]]);
  camp.obscured = true;
  assert.deepEqual(signs(), []);
  Object.assign(camp, { alive: false, obscured: false });
  assert.deepEqual(signs(), []);
  assert.equal(arcCalls.length, 0);
});

test('every wild warning keeps its exact locked footprint until impact, including in high contrast', () => {
  for (const [kind, strike] of Object.entries(WILD_STRIKES)) {
    for (const remaining of [strike.windup, .08, 0, -.05]) for (const highContrast of [false, true]) {
      const { ctx, arcCalls, strokeCalls } = createFakeCtx();
      const camp = { x: 460, y: 400, kind, strike: { x: 600, y: 400, remaining } };
      const origin = [], dashes = [];
      ctx.translate = (x, y) => origin.push([x, y]);
      ctx.setLineDash = p => dashes.push(p);
      drawWildWarning(ctx, camp, { cssScale: .35, highContrast });
      const live = remaining > 0;
      assert.deepEqual(origin, live ? [[600, 400]] : []);
      assert.deepEqual(arcCalls, !live ? [] : (strike.line ? [0, -140] : [0]).map(x => ({
        x, y: 0, r: strike.radius,
      })));
      assert.equal(strokeCalls.length, !live ? 0 : highContrast ? 2 : 1);
      assert.equal(dashes.length, Number(live && highContrast));
      assert.deepEqual(camp.strike, { x: 600, y: 400, remaining });
    }
  }
});

test('pure film drops the tactical rim, high contrast keeps it on the true boss radius', () => {
  for (const aoeRadius of [185, 205]) for (const clean of [false, true]) for (const highContrast of [false, true]) {
    const { ctx, arcCalls, strokeCalls } = createFakeCtx();
    const camp = { x: 480, y: 550, aoeRadius, aoeWindup: .3 };
    drawWildWarning(ctx, camp, { clean, highContrast });
    const show = !clean || highContrast;
    assert.deepEqual(arcCalls, show ? [{ x: 0, y: 0, r: aoeRadius }] : []);
    assert.equal(strokeCalls.length, highContrast ? 2 : show ? 1 : 0);
    drawWildWarning(ctx, { ...camp, aoeWindup: 0, aoeFlashTimer: .21 }, { clean, highContrast });
    assert.equal(arcCalls.length, Number(show));
  }
});

test('the adult throws three feathers and its young throw one, with shadows inside the locked path', () => {
  for (const kind of ['blue_buff', 'fledgling']) {
    const { ctx } = createFakeCtx();
    const { windup, radius } = WILD_STRIKES[kind];
    const camp = { kind, parentId: kind === 'fledgling' ? 'nest' : null, x: 160, y: 200,
      strike: { x: 320, y: 200, remaining: windup * .4 } };
    const points = [];
    ctx.translate = (x, y) => points.push({ x, y });
    const bodies = [];
    stageWildStrike(ctx, camp, {}, bodies);
    const count = camp.parentId ? 1 : 3;
    assert.equal(points.length, count);
    assert.equal(bodies.length, count);
    for (const { draw, body, depth } of bodies) {
      assert.equal(depth, Infinity);
      draw(ctx, body, {});
    }
    // The feather and its ground shadow share the same x. The raised
    // feather projects higher than its shadow on the tilted plane.
    assert.equal(points.length, count * 2);
    for (let i = 0; i < count; i++) {
      const shadow = points[i], feather = points[i + count];
      assert.ok(Math.abs(shadow.x - 240) < .01 && feather.x === shadow.x);
      assert.ok(Math.abs(shadow.y - camp.y) < radius && feather.y < shadow.y);
    }
  }
});

test('song follows visible recipients and persistent buffs draw no permanent perimeter', t => {
  const original = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => createFakeCtx().ctx }) };
  t.after(() => {
    if (original) globalThis.document = original;
    else delete globalThis.document;
  });
  const caster = { heroIdx: 9, team: 0, x: 400, y: 800, angle: 0, greedTimer: 2 };
  const friend = { heroIdx: 3, team: 0, x: 200, y: 800 };
  const other = { ...friend, team: 1 };
  const render = (m, visible, time = .4) => {
    const { ctx, arcCalls } = createFakeCtx();
    const leaves = [];
    let offset = 0, curves = 0, tips = 0;
    ctx.drawImage = () => {};
    ctx.translate = x => { offset = x; };
    ctx.quadraticCurveTo = () => { curves++; };
    ctx.fill = () => {
      if (ctx.fillStyle === '#ffd34c') leaves.push(offset);
      if (ctx.fillStyle === GUIDE) tips++;
    };
    drawDomains(ctx, m, { local: m, time, team: 0, visible });
    return { arcs: arcCalls.length, leaves, curves, tips };
  };
  const alone = render(caster, [caster]);
  assert.deepEqual(render(caster, [caster, other]), alone);
  const relay = render(caster, [caster, friend]);
  assert.ok(relay.curves > alone.curves);
  assert.equal(alone.leaves.length, 0);
  assert.ok(relay.leaves.length > 0);
  assert.ok(relay.leaves.every(x => x < 0 && x > friend.x - caster.x));
  assert.ok(relay.leaves[0] < render(caster, [caster, friend], .2).leaves[0]);
  assert.equal(relay.arcs, 0);
  friend.x = 104;
  const edge = render(caster, [caster, friend]);
  assert.equal(edge.arcs, 0);
  assert.equal(relay.tips, 0);
  assert.equal(edge.tips, 1);
  assert.equal(render({ ...caster, greedTimer: 0, frenzyTimer: 1 }, []).arcs, 0);
  assert.equal(render({ ...caster, greedTimer: 0, frostTimer: 1 }, []).arcs, 0);
});

test('a hidden camp costs no text measurement and a settling lens reuses the visible size', () => {
  const { ctx, fillTextCalls } = createFakeCtx();
  const target = { kind: 'earth_boar', x: 0, y: 0, hp: 233, maxHp: 250 };
  const tag = { target, title: '狸力', value: target.hp, y: -70 };
  let reads = 0;
  ctx.measureText = text => { reads++; return { width: text.length * 9 }; };
  const paint = (zoom, x = 0) => {
    drawObjectiveTag(ctx, tag, {
      width: 580, height: 360, textScale: 1.45, cssScale: zoom, bars: [],
      camera: { camZoom: zoom, camX: x, camY: 0 },
    });
  };
  paint(.55, -1000);
  assert.equal(reads, 0);
  for (let i = 0; i < 24; i++) paint(.5546 + .0001 * .5 ** i);
  assert.equal(reads, 1);
  assert.equal(fillTextCalls.length, 24);
  tag.value = --target.hp;
  paint(.5546);
  paint(.36);
  assert.equal(reads, 3);
  assert.equal(fillTextCalls.at(-1).txt, '狸力 232');
});

test('a tower slides behind the score, returning at roof height with its armour and HP', () => {
  const { ctx, fillTextCalls } = createFakeCtx();
  const zoom = .338;
  const view = {
    width: 440, height: 280, cssScale: zoom, textScale: 1.45, bars: [],
    camera: { camZoom: zoom, camX: 0, camY: 58 / (zoom * GROUND_SCALE) },
    hudBounds: [{ x: 0, y: 0, w: 440, h: 40 }, { x: 0, y: 108, w: 440, h: 172 }],
  };
  const tag = {
    target: { x: 0, y: 0, kind: 'turret', r: 45, hp: 770, maxHp: 770 },
    title: '外门 · 破甲', compactTitle: '破甲', y: -145, value: 770, large: true, exposed: true,
  };
  drawObjectiveTag(ctx, tag, view);
  assert.equal(view.bars.length, 0);
  assert.equal(fillTextCalls.length, 0);
  view.camera.camY = 12 / (zoom * GROUND_SCALE);
  drawObjectiveTag(ctx, tag, view);
  assert.deepEqual(fillTextCalls.map(v => v.txt), ['破甲 770']);
  const font = Number(ctx.font.match(/([\d.]+)px/)[1]);
  assert.ok(font * zoom * view.textScale >= 9);
  const mark = view.bars[0];
  assert.equal(mark.y, tag.y);
  const cy = 128 + mark.y * zoom;
  assert.ok(cy - mark.above * zoom * view.textScale >= 45);
  assert.ok(cy + mark.below * zoom * view.textScale <= 103);
  // A second label or an already occupied slot must yield to the first.
  drawObjectiveTag(ctx, tag, view);
  assert.equal(view.bars.length, 1);
});

test('small-screen camp, jade and fang labels reserve their displayed size, even near the HUD', () => {
  for (const zoom of [.236, .284, .338, .53, .79, 1]) {
    const scale = Math.min(1.45, Math.max(1, .94 / zoom));
    const view = { cssScale: zoom, textScale: scale, width: 480, height: 280, bars: [],
      camera: { camZoom: zoom, camX: 0, camY: 0 }, hudBounds: [{ x: 16, y: 0, w: 448, h: 40 }] };
    const { ctx, fillTextCalls } = createFakeCtx();
    const size = () => parseFloat(ctx.font.split(' ')[1]);
    ctx.measureText = text => ({ width: size() * text.length });
    for (const [kind, title, value] of [
      ['base', '木禾', 2254], ['overlord', '穷奇 · 夺牙', null],
      ['blue_buff', '灌灌', 193], ['turret', '外门', 770], ['fang', '即将落牙', '12s'],
    ]) {
      const fang = kind === 'fang';
      const target = { x: 0, y: fang ? -80 : 95, kind, r: 40, hp: 145, maxHp: 2400 };
      const tag = { target, title, value, y: -136, fang };
      view.bars = [];
      drawObjectiveTag(ctx, tag, view);
      const mark = view.bars[0];
      assert.ok(mark);
      if (!fang) assert.equal(mark.y, target.y * GROUND_SCALE + tag.y);
      const line = fillTextCalls.at(-1).txt;
      assert.equal(line, value ? title + ' ' + value : title);
      assert.ok((fang ? mark.above * 14 / 13 : size()) * zoom * scale >= 10);
      assert.ok(mark.halfWidth * 2 >= (fang ? mark.above * 14 / 13 : size()) * line.length);
      assert.ok(view.height / 2 + (mark.y - mark.above * scale) * zoom >= 45);
      assert.ok(view.height / 2 + (mark.y + mark.below * scale) * zoom < view.height);
    }
  }
});

test('a burst of changing damage and healing never measures digits, labels still use real metrics', () => {
  const { ctx, fillTextCalls } = createFakeCtx();
  const view = { inView: () => true, textScale: 1.45, cssScale: .44, bars: [] };
  const measured = [];
  ctx.measureText = text => { measured.push(text); return { width: 64 }; };
  for (const text of ['-1', '-15', '-109', '+9', '+55', '回气+5']) {
    drawPopups(ctx, [{ x: 50, y: 65, text, channel: text[0] === '-' ? 'taken' : 'heal',
      life: .7, maxLife: 1, scale: text.length > 3 ? 1.24 : 1 }], view);
  }
  assert.deepEqual(measured, ['回气+5']);
  assert.deepEqual(fillTextCalls.map(call => call.txt), ['-1', '-15', '-109', '+9', '+55', '回气+5']);
});

test('damage numbers give up their spot to health bars and still fit when the camera pulls back', () => {
  const { ctx, fillTextCalls } = createFakeCtx();
  const view = { inView: () => true, textScale: 1.45, cssScale: .28, bars: [] };
  const hit = { x: 10, y: 20, channel: 'taken', text: '-19', life: 1, maxLife: 1, scale: 1 };
  drawPopups(ctx, [hit, hit], view);
  assert.deepEqual(fillTextCalls.map(v => v.txt), ['-19']);
  assert.ok(parseFloat(ctx.font.split(' ')[1]) * view.cssScale >= 9);
  view.bars.push({ x: 0, y: 0, above: 200, below: 200, halfWidth: 200 });
  drawPopups(ctx, [hit], view);
  assert.equal(fillTextCalls.length, 1);
});

for (const team of [TEAM_BLUE, TEAM_RED]) {
  test(`seat ${team} keeps the same hit in flight through a zoom, volley, obstruction and reveal`, () => {
    const { ctx, fillTextCalls } = createFakeCtx();
    const hit = { x: 1000, y: 1600, rise: 0, vy: -91, channel: 'taken', targetId: 'pilot',
      text: '-9', life: .82, maxLife: .82, scale: 1 };
    const world = { popups: [hit], mechs: [], structures: [], neutrals: [], decoys: [] };
    const view = { now: 5, inView: () => true, textScale: 1, cssScale: 1, bars: [], popupTracks: new WeakMap() };
    let point;
    ctx.translate = (x, y) => { point = { x, y: y * GROUND_SCALE }; };
    function draw() {
      point = null;
      const { popups } = sceneForTeam(world, team);
      drawPopups(ctx, popups, view);
      if (!point) return null;
      const p = popups.at(-1);
      return [point.x - p.x, point.y - (p.y - p.rise) * GROUND_SCALE].map(Math.round);
    }
    const offset = draw();
    assert.ok(offset);
    view.textScale = 1.35;
    view.cssScale = .4;
    Object.assign(hit, { x: hit.x + 4, rise: 15, scale: 1.24, text: '-118', life: .65 });
    assert.deepEqual(draw(), offset);
    view.bars.push({ ...point, halfWidth: 3, above: 2, below: 2 });
    const before = { ...hit };
    assert.equal(draw(), null);
    assert.deepEqual(hit, before);
    view.bars.length = 0;
    view.now += .02;
    assert.deepEqual(draw(), offset);
    assert.ok(ctx.globalAlpha > 0 && ctx.globalAlpha < .3);
    view.now += .12;
    assert.deepEqual(draw(), offset);
    assert.equal(ctx.globalAlpha, 1);
    assert.deepEqual(fillTextCalls.map(v => v.txt), ['-9', '-118', '-118', '-118']);
  });
}

test('a new hit may launch elsewhere, but hiding it cannot revive the previous amount', () => {
  const { ctx, fillTextCalls } = createFakeCtx();
  const view = { now: 4, inView: () => true, textScale: 1, cssScale: 1, bars: [], popupTracks: new WeakMap() };
  const hit = { x: 210, y: 400, channel: 'dealt', targetId: 'enemy', text: '-51', life: .5, maxLife: .82 };
  const next = { ...hit, text: '-17', life: .82 };
  let last;
  ctx.translate = (x, y) => { last = { x, y: y * GROUND_SCALE, halfWidth: 1, above: 1, below: 1 }; };
  drawPopups(ctx, [hit], view);
  const previous = last;
  view.bars.push(previous);
  drawPopups(ctx, [hit, next], view);
  assert.notDeepEqual(last, previous);
  view.bars[0] = last;
  drawPopups(ctx, [hit, next], view);
  assert.deepEqual(fillTextCalls.map(v => v.txt), ['-51', '-17']);
});

for (const kind of ['turret', 'blue_buff', 'red_buff']) {
  test(`a mirrored ${kind} reappears at its fixed anchor after a blocker, pan or turn`, () => {
    const { ctx } = createFakeCtx();
    const landmark = { x: 42, y: 100, kind, hasYoung: kind !== 'turret', r: 45, hp: 627, maxHp: 770 };
    const view = { textScale: 1, width: 640, height: 360, team: TEAM_RED,
      camera: { camX: 0, camY: 0, camZoom: .8 } };
    for (const team of [TEAM_RED, TEAM_BLUE]) {
      for (const camX of [-30, 0, 30]) {
        view.team = team;
        view.camera.camX = camX;
        const target = { ...landmark, x: landmark.x * viewSign(team), worldActor: landmark };
        const y = target.y * GROUND_SCALE - 145;
        for (const dy of [25, 13, 0, 11, 13, 25]) {
          view.bars = [{ x: 0, y: y - dy, above: 10, below: 6, halfWidth: 130 }];
          drawObjectiveTag(ctx, { target, title: kind === 'turret' ? '外门' : '大兽', y: -145, value: landmark.hp }, view);
          const mark = view.bars.find(bar => bar.objective === target);
          if (dy <= 11) assert.equal(mark, undefined);
          else {
            assert.equal(mark.x, target.x);
            assert.equal(mark.y, y);
            assert.equal(mark.opacity, dy === 13 ? .4 : 1);
          }
        }
      }
    }
  });
}

test('a one-frame gap reveals the current health quietly, without moving the label or keeping an old value', () => {
  const target = { x: 0, y: 0, kind: 'turret', hp: 480, maxHp: 960 };
  const plateCover = new WeakMap();
  function paint(frame, blocked = false, original = target) {
    const { ctx, fillRectCalls } = createFakeCtx();
    const alpha = [];
    ctx.fillText = () => alpha.push(ctx.globalAlpha);
    const view = { textScale: 1, width: 640, height: 360, team: TEAM_BLUE, now: frame / 60,
      plateCover, surfaceFrame: frame, bars: blocked ? [{ x: 0, y: -145, above: 20, below: 10, halfWidth: 30 }] : [] };
    const unit = { ...original, worldActor: original };
    drawObjectiveTag(ctx, { target: unit, title: '外门', value: unit.hp, y: -145 }, view);
    const bar = view.bars.find(mark => mark.objective);
    assert.equal(fillRectCalls.length, blocked ? 0 : 2);
    if (!bar) return null;
    assert.equal(bar.y, -145);
    assert.equal(bar.x, 0);
    assert.equal(fillRectCalls[1].w, unit.hp / 10);
    return [bar.opacity, alpha[0]];
  }
  assert.deepEqual(paint(1), [1, 1]);
  assert.equal(paint(2, true), null);
  target.hp = 240;
  const [health, title] = paint(3);
  assert.ok(health > .3 && health < .45);
  assert.ok(title < .1);
  assert.equal(paint(4, true), null);
  assert.deepEqual(paint(5, false, { ...target }), [1, 1], 'another gate at the same position is independent');
  for (let frame = 5; frame <= 17; frame++) {
    const [bar, name] = paint(frame);
    if (frame <= 12) assert.ok(bar < .6 && name < .5);
    if (frame === 17) assert.deepEqual([bar, name], [1, 1]);
  }
  assert.equal(paint(18, true), null);
  assert.deepEqual(paint(20), [1, 1], 'returning to sight starts fresh');
});

test('a covered gate yields its title, then its entire strip without changing HP scale or moving it', () => {
  const { ctx, fillRectCalls, fillTextCalls } = createFakeCtx();
  const target = { x: 0, y: 0, kind: 'turret', r: 45, hp: 385, maxHp: 770 };
  const view = { textScale: 1, width: 640, height: 360, team: TEAM_BLUE, now: 1,
    bars: [{ x: 0, y: -40, above: 260, below: 136, halfWidth: 200 }] };
  drawObjectiveTag(ctx, { target, title: '外门', value: target.hp, y: -145, large: true }, view);
  assert.equal(view.bars.length, 1);
  assert.equal(fillRectCalls.length, 0);
  view.bars = [{ x: 0, y: -166, above: 200, below: 14, halfWidth: 200 }];
  drawObjectiveTag(ctx, { target, title: '外门', value: target.hp, y: -145, large: true }, view);
  const mark = view.bars.find(bar => bar.objective === target);
  assert.ok(mark.y === -145 && mark.halfWidth === 50, 'keep normal width when only the title is crowded');
  view.bars.pop();
  for (const x of [-80, 80]) view.bars.push({ x, y: -100, above: 180, below: 170, halfWidth: 43 });
  drawObjectiveTag(ctx, { target, title: '外门', value: target.hp, y: -145, large: true }, view);
  assert.ok(!view.bars.some(bar => bar.objective === target));
  assert.equal(fillRectCalls.length, 2);
  assert.equal(fillRectCalls[1].w, 48);
  assert.equal(fillTextCalls.length, 0);
  view.bars = [];
  drawObjectiveTag(ctx, { target, title: '外门', value: target.hp, y: -145, large: true }, view);
  assert.equal(view.bars[0].y, -145);
  assert.equal(fillRectCalls[3].w, 48);
  assert.deepEqual(fillTextCalls.map(c => c.txt), ['外门 385']);
});

test('tower HP has a stable pixel length across a wave, lock, armour change and rounded fractions', () => {
  const { ctx, fillRectCalls } = createFakeCtx();
  const target = { x: 0, y: 0, kind: 'turret', r: 45, hp: 384.12, maxHp: 770 };
  const view = { textScale: 1, width: 780, height: 580, camera: { camX: 0, camY: 0, camZoom: 1 }, hudBounds: [] };
  for (const title of ['外门', '外门 · 破甲', '锁定你', '外门 · 有甲', '外门']) {
    const exposed = title.endsWith('破甲');
    view.bars = [];
    fillRectCalls.length = 0;
    drawObjectiveTag(ctx, { target, y: -145, title, large: exposed, exposed, value: 385 }, view);
    assert.equal(fillRectCalls[1].w, 48, title);
  }
});

test('a besieged tower can yield its caption without covering a hero or the controls', () => {
  const { ctx, fillRectCalls, fillTextCalls, lineToCalls } = createFakeCtx();
  const target = { x: 0, y: 0, kind: 'turret', r: 45, hp: 385, maxHp: 770 };
  const tag = { target, y: -145, title: '外门 · 破甲', large: true, exposed: true, value: 385 };
  const view = {
    textScale: 1, width: 640, height: 560, camera: { camX: 0, camY: 0, camZoom: 1 },
    bars: [{ x: 0, y: -180, above: 55, below: 22, halfWidth: 130, body: {} }],
    hudBounds: [{ x: 0, y: 289, w: 640, h: 271 }],
  };
  drawObjectiveTag(ctx, tag, view);
  const mark = view.bars.find(bar => bar.objective === target);
  assert.equal(mark.y, tag.y);
  assert.equal(mark.x, target.x);
  assert.equal(fillTextCalls.length, 0);
  assert.equal(fillRectCalls[0].w, mark.halfWidth * 2);
  assert.equal(fillRectCalls[1].x + fillRectCalls[1].w, 0);
  assert.ok(lineToCalls.some(p => p.x < 0) && lineToCalls.some(p => p.x > 0));
  view.bars.pop();
  view.hudBounds[0].y = view.height / 2 + tag.y - 10;
  drawObjectiveTag(ctx, tag, view);
  assert.equal(view.bars.length, 1);
  assert.equal(fillRectCalls.length, 2);
});


function createMockElement(rect = { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }) {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  const el = {
    style: { setProperty: () => {}, transform: '', opacity: '' },
    dataset: {},
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, force) => (force === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (force ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => attrs.get(k) ?? null,
    getBoundingClientRect: () => ({ ...rect }),
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const list = listeners.get(type);
      if (list) listeners.set(type, list.filter((f) => f !== fn));
    },
    dispatch: (type, ev = {}) => {
      const e = {
        target: el,
        preventDefault: () => {},
        stopPropagation: () => {},
        ...ev,
      };
      for (const fn of (listeners.get(type) || [])) fn(e);
      return e;
    },
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  return el;
}

test('the closest lens is the default, retains its scale through levels and cycles out to wide', () => {
  assert.equal(DEFAULT_CAMERA_MODE, 'clear');
  assert.deepEqual(CAMERA_VIEW_MODES.map(m => m.id), ['clear', 'standard', 'wide']);
  for (const assist of [false, true]) {
    const world = new SimulationWorld();
    const local = world.startSolo({ heroIdx: 1, team: TEAM_BLUE, aiEnabled: false, assist });
    local.x = local.y = 1400;
    assert.equal(world.cameraMode, DEFAULT_CAMERA_MODE);
    world.snapCameraToLocal();
    const close = world.camZoom;
    assert.ok(close >= 1.22, 'on 390px landscape a 100-unit model should be at least 52px');
    local.powerLen = 130;
    world.aiEnabled = true;
    for (let i = 0; i < 60; i++) world.updateCamera(1 / 60);
    assert.equal(world.camZoom, close);
    assert.equal(world.cycleCameraMode(), 'standard');
    world.snapCameraToLocal();
    const standard = world.camZoom;
    assert.ok(standard < close && standard >= 1);
    assert.equal(world.cycleCameraMode(), 'wide');
    world.snapCameraToLocal();
    assert.ok(world.camZoom < standard && world.camZoom <= .85);
    assert.equal(world.cycleCameraMode(), 'clear');
    assert.equal(world.setCameraMode('missing'), DEFAULT_CAMERA_MODE);
  }
});

test('touch tracking leaves room for a target ahead and keeps the pilot above the controls on retreat', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const world = new SimulationWorld();
    const local = world.startSolo({ heroIdx: 12, team, assist: true });
    const sign = viewSign(team);
    for (const direction of [-Math.PI / 2, -Math.PI / 4, Math.PI / 2, Math.PI / 4]) {
      local.x = WORLD_W / 2;
      local.y = WORLD_H / 2;
      local.dirX = Math.cos(direction) * sign;
      local.dirY = Math.sin(direction) * sign;
      world.snapCameraToLocal();
      for (let frame = 0; frame < 150; frame++) {
        local.lastSpeed = frame < 105 ? world.getBaseSpeedPx() : 0;
        local.x += local.dirX * local.lastSpeed / 60;
        local.y += local.dirY * local.lastSpeed / 60;
        world.updateCamera(1 / 60);
        const zoomY = GROUND_SCALE * world.camZoom;
        const feet = CANVAS_H / 2 + sign * (local.y - world.camY) * zoomY;
        const forward = Math.sin(direction) * 400 * zoomY;
        const contact = feet + forward;
        assert.ok(feet > CANVAS_H * .38 && feet < CANVAS_H * .68);
        if (Math.abs(Math.sin(direction)) < .8) {
          assert.ok(contact > CANVAS_H * .15, 'a mid-lane opponent and its health bar fit');
          assert.ok(contact < CANVAS_H * .92, 'a target on the return path stays above the dock');
        }
      }
    }
  }
});

test('aiming in either view fits the pilot and the shot without pulling back for short or horizontal casts', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const world = new SimulationWorld();
    const m = world.startSolo({ heroIdx: 1, team, assist: false });
    const sign = viewSign(team);
    m.x = m.y = 1800;
    for (const range of [160, 400, 520, 860]) {
      for (let tick = 0; tick < 16; tick++) {
        const bearing = tick * Math.PI / 8;
        const angle = bearing + (sign < 0 ? Math.PI : 0);
        world.snapCameraToLocal();
        const start = world.camZoom;
        world.setCameraSkillAim({ slot: 2, range, angle, manual: true });
        for (let frame = 0; frame < 42; frame++) world.updateCamera(1 / 60);
        const z = world.camZoom;
        const x = .5 + sign * (m.x - world.camX) * z / CANVAS_W;
        const y = .5 + sign * (m.y - world.camY) * z * GROUND_SCALE / CANVAS_H;
        const tx = x + Math.cos(bearing) * range * z / CANVAS_W;
        const ty = y + Math.sin(bearing) * range * z * GROUND_SCALE / CANVAS_H;
        assert.ok(y > .21 && y < .81 && x > .1 && x < .9, 'can still see own feet and health');
        assert.ok(ty > .17 && ty < .87 && tx > .15 && tx < .85, 'remote endpoint stays in frame');
        if (range < 400 || tick % 8 === 0) assert.equal(z, start);
        world.setCameraSkillAim({ slot: 2, range, angle, manual: true, cancelled: true });
        for (let frame = 0; frame < 72; frame++) world.updateCamera(1 / 60);
        assert.ok(Math.abs(world.camZoom - start) < .003);
        assert.ok(Math.abs(world.camX - m.x) < 2);
      }
    }
  }
});

test('a long cast in either direction fits between the measured side controls in both team views', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const sign = viewSign(team);
    const world = new SimulationWorld();
    const m = world.startSolo({ heroIdx: 1, team, assist: false });
    m.x = m.y = 1800;
    world._viewLogicalW = 1600;
    world._aimWindow = { left: .275, right: .64 };
    for (const angle of [0, Math.PI]) {
      world.snapCameraToLocal();
      world.setCameraSkillAim({ slot: 2, range: 760, angle, manual: true });
      for (let frame = 0; frame < 23; frame++) world.updateCamera(1 / 60);
      for (const point of [m.x, m.x + Math.cos(angle) * 760]) {
        const x = .5 + sign * (point - world.camX) * world.camZoom / world._viewLogicalW;
        assert.ok(x > .26 && x < .655, 'both ends stay inside the gutters');
      }
      world.setCameraSkillAim(null);
      for (let frame = 0; frame < 64; frame++) world.updateCamera(1 / 60);
      assert.ok(Math.abs(world.camZoom - 1.28) < .005);
    }
  }
});

test('short landscape lessons never open with a target behind the toolbar or ability keys', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    for (const scene of ['river', 'siege', 'defense', 'jungle', 'fang', 'portal']) {
      const world = createPracticeWorld({ team, heroIdx: 9, coreMod: 0, scene });
      const tower = world.structures.find(t => t.team === (scene === 'defense' ? team : 1 - team)
        && t.lane === 'mid' && t.role === 'outer');
      world._viewLogicalW = 1600;
      world._aimWindow = { left: .275, right: .64 };
      setPracticeFrame(world, tower);
      world.snapCameraToLocal();
      for (const unit of [...world.mechs, world.practice.camp]) {
        if (!unit) continue;
        const x = .5 + viewSign(team) * (unit.x - world.camX) * world.camZoom / world._viewLogicalW;
        const y = .5 + viewSign(team) * (unit.y - world.camY) * world.camZoom * GROUND_SCALE / CANVAS_H;
        assert.ok(x >= .274 && x <= .641, scene);
        assert.ok(y > .19 && y < .88, scene);
      }
    }
  }
});

test('skill drag-aim applies camera lead, zoom-out, downward anti-thumb compensation, and smooth restore', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 1, team: TEAM_BLUE, aiEnabled: false });
  world.setCameraMode('standard');
  const local = world.getLocalMech();
  local.x = 1400;
  local.y = 1400;
  local.vx = 0;
  local.vy = 0;
  local.lastSpeed = 0;
  world.snapCameraToLocal();
  const baseY = world.camY;
  const baseZoom = world.camZoom;

  // Aim straight UP (-PI/2)
  world.setCameraSkillAim({ slot: 0, angle: -Math.PI * 0.5, manual: true, cancelled: false, range: 760, directional: true });
  for (let i = 0; i < 30; i++) world.updateCamera(0.05);
  const upDelta = baseY - world.camY;
  assert.ok(upDelta > 20, `upward aim shifts camera up (delta=${upDelta})`);
  assert.ok(world.camZoom < baseZoom - 0.01, 'skill aim zooms camera out slightly');

  // Aim straight DOWN (+PI/2) -> triggers extra downward thumb avoidance shift
  world.snapCameraToLocal();
  world.setCameraSkillAim({ slot: 0, angle: Math.PI * 0.5, manual: true, cancelled: false, range: 760, directional: true });
  for (let i = 0; i < 30; i++) world.updateCamera(0.05);
  const downDelta = world.camY - baseY;
  assert.ok(downDelta > upDelta + 15, `downward aim shift (${downDelta}) includes extra thumb-avoidance boost over upward (${upDelta})`);

  // Clear aim restores smoothly toward base framing without deadzone drift
  world.setCameraSkillAim(null);
  for (let i = 0; i < 60; i++) world.updateCamera(0.05);
  assert.ok(Math.abs(world.camY - baseY) < 2, `camera Y (${world.camY}) restores near base (${baseY})`);
  assert.ok(Math.abs(world.camZoom - baseZoom) < 0.01, 'camera zoom restores after clearing aim');
});

test('minimap drag-peek pans camera remotely without canvas steering and resets on touchend', () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  let qsaCalls = 0;

  const canvas = createMockElement({ left: 0, top: 0, width: 1600, height: 900, right: 1600, bottom: 900 });
  const joyZone = createMockElement({ left: 30, top: 680, width: 150, height: 150, right: 180, bottom: 830 });
  const joyThumb = createMockElement({ left: 85, top: 735, width: 40, height: 40, right: 125, bottom: 775 });
  const winStub = createMockElement();
  winStub.innerWidth = 1600;
  winStub.innerHeight = 900;
  const docStub = createMockElement();
  docStub.querySelectorAll = () => { qsaCalls += 1; return []; };

  try {
    globalThis.window = winStub;
    globalThis.document = docStub;

    const peekEvents = [];
    const activityEvents = [];
    const steerEvents = [];
    let cycleCalls = 0;

    const input = new InputController({
      canvas,
      joyPad: joyZone,
      joyKnob: joyThumb,
      getState: () => 'playing',
      getMinimapRect: () => ({ x: 18, y: 16, w: 154, h: 154 }),
      onSteerAngle: (ang) => steerEvents.push(ang),
      onCameraPeek: (p) => peekEvents.push(p ? { ...p } : null),
      onTouchActivity: (s) => activityEvents.push({ ...s }),
      onCycleCameraMode: () => { cycleCalls += 1; },
    });

    const rect = canvas.getBoundingClientRect();
    const clientX = (18 + 154 * 0.85) * (rect.width / CANVAS_W);
    const clientY = (16 + 154 * 0.15) * (rect.height / CANVAS_H);
    const moveX = (18 + 154 * 0.20) * (rect.width / CANVAS_W);
    const moveY = (16 + 154 * 0.80) * (rect.height / CANVAS_H);

    canvas.dispatch('touchstart', {
      changedTouches: [{ identifier: 7, clientX, clientY }],
    });
    assert.ok(peekEvents.length >= 1 && peekEvents[0]?.active === true, 'touch inside minimap activates peek');
    assert.ok(peekEvents[0].x > WORLD_W * 0.65 && peekEvents[0].y < WORLD_H * 0.35, 'peek maps minimap coordinates into world coordinates');
    assert.equal(activityEvents.at(-1)?.peeking, true, 'touch activity reports peeking=true');

    canvas.dispatch('touchmove', {
      changedTouches: [{ identifier: 7, clientX: moveX, clientY: moveY }],
    });
    assert.ok(peekEvents.at(-1)?.x < WORLD_W * 0.35 && peekEvents.at(-1)?.y > WORLD_H * 0.65, 'dragging on minimap updates peek target');
    assert.equal(steerEvents.length, 0, 'minimap peek drag must not trigger canvas swipe steering');

    // Verify camera follows peek in world
    const world = new SimulationWorld();
    world.startSolo({ heroIdx: 1, team: TEAM_BLUE, aiEnabled: false });
    const local = world.getLocalMech();
    local.x = 2400;
    local.y = 2400;
    world.snapCameraToLocal();
    const startCamX = world.camX;
    world.setCameraPeek(peekEvents.at(-1));
    for (let i = 0; i < 20; i++) world.updateCamera(0.05);
    assert.ok(world.camX < startCamX - 300, 'active peek smoothly pans camera toward remote minimap coords');

    canvas.dispatch('touchend', {
      changedTouches: [{ identifier: 7, clientX: moveX, clientY: moveY }],
    });
    assert.equal(peekEvents.at(-1), null, 'touchend cancels camera peek');
    assert.equal(activityEvents.at(-1)?.peeking, false, 'touch activity resets peeking=false');

    // The same physical contact arrives through both browser APIs.
    for (const cancel of [false, true]) {
      const ptr = { pointerType: 'touch', pointerId: 28, clientX, clientY };
      const dst = { ...ptr, clientX: moveX, clientY: moveY };
      canvas.dispatch('pointerdown', ptr);
      canvas.dispatch('touchstart', { changedTouches: [{ ...ptr, identifier: 3 }] });
      canvas.dispatch('pointermove', dst);
      canvas.dispatch('touchmove', { changedTouches: [{ ...dst, identifier: 3 }] });
      assert.ok(peekEvents.at(-1)?.x < WORLD_W * .35);
      assert.equal(input._moveSources.swipe.active, false);
      assert.equal(steerEvents.length, 0);
      // A different finger can move without releasing the map.
      const outside = { ...ptr, pointerId: 41, clientX: 520, clientY: 500 };
      canvas.dispatch('pointerdown', outside);
      canvas.dispatch('pointermove', { ...outside, clientX: 608 });
      assert.ok(input._moveSources.swipe.active);
      const held = input._moveSources.swipe.angle;
      canvas.dispatch('pointermove', ptr);
      assert.equal(input._moveSources.swipe.angle, held);
      canvas.dispatch(cancel ? 'pointercancel' : 'pointerup', ptr);
      canvas.dispatch(cancel ? 'touchcancel' : 'touchend', { changedTouches: [{ ...dst, identifier: 3 }] });
      assert.equal(peekEvents.at(-1), null);
      assert.ok(input._moveSources.swipe.active);
      canvas.dispatch('pointerup', outside);
      assert.equal(input._moveSources.swipe.active, false);
      steerEvents.length = 0;
    }

    // C hotkey cycles camera mode
    winStub.dispatch('keydown', { key: 'c', code: 'KeyC' });
    assert.equal(cycleCalls, 1, 'C hotkey triggers onCycleCameraMode');

    // Touch ghosting resets cleanly
    joyZone.dispatch('touchstart', { changedTouches: [{ identifier: 9, clientX: 90, clientY: 740 }] });
    assert.equal(activityEvents.at(-1)?.steering, true);
    input.resetInputs();
    assert.equal(activityEvents.at(-1)?.steering, false);
    assert.equal(activityEvents.at(-1)?.peeking, false);
    assert.equal(qsaCalls, 0, 'InputController must not query DOM on idle/input paths');
    input.destroy();
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDocument;
  }
});

test('raycastWallHit clips capsule walls accurately and drawAimGuides renders clipped/pierce specs', () => {
  const obs = ARENA_OBSTACLES.find((o) => o.kind !== 'core') || ARENA_OBSTACLES[0];
  const pair = getWallCrossPair(obs, 110);
  const angleToWall = Math.atan2(pair.by - pair.ay, pair.bx - pair.ax);

  const hitRes = raycastWallHit(pair.ax, pair.ay, angleToWall, 500, ARENA_OBSTACLES, 4);
  assert.equal(hitRes.hit, true);
  assert.equal(hitRes.obstacle, obs);
  assert.ok(hitRes.dist > 50 && hitRes.dist < 130, `hit distance ${hitRes.dist} should match wall entry`);

  // Continue out to the high ground. The opposite side now faces the
  // second ridge flanking the side lane.
  const missRes = raycastWallHit(pair.bx, pair.by, angleToWall, 400, ARENA_OBSTACLES, 4);
  assert.equal(missRes.hit, false);
  assert.equal(missRes.dist, 400);

  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 1, team: TEAM_BLUE, aiEnabled: false });
  const sniper = world.getLocalMech();
  sniper.x = pair.ax;
  sniper.y = pair.ay;
  const shore = { x: sniper.x, y: sniper.y, radius: 80, life: 2, delay: 0, kind: 'bank' };
  world.zones = [shore];
  assert.equal(getSkillAimSpec(sniper, 0, world).wallPierce, false);
  shore.kind = 'flood';
  assert.equal(getSkillAimSpec(sniper, 0, world).wallPierce, true);

  world.startSolo({ heroIdx: 4, team: TEAM_BLUE, aiEnabled: false });
  const mage = world.getLocalMech();
  mage.x = pair.ax;
  mage.y = pair.ay;
  const barrageSpec = getSkillAimSpec(mage, 0);
  assert.equal(barrageSpec.wallPierce, false, 'non-piercing barrage aim spec has wallPierce=false');

  world.zones = [shore];
  const { ctx, arcCalls, lineToCalls } = createFakeCtx();
  drawAimGuides(ctx, world, sniper, { slot: 0, angle: angleToWall, manual: true });
  const arcsAfterSniper = arcCalls.length;
  drawAimGuides(ctx, world, mage, { slot: 0, angle: angleToWall, manual: true });
  assert.ok(lineToCalls.length > 0, 'drawAimGuides emits guide geometry');
  assert.ok(arcCalls.length > arcsAfterSniper, 'clipped barrage draws wall impact marker');
  for (const pt of lineToCalls) {
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y), 'guide line vertices must be finite');
  }
});

test('drawThumbZoneAlerts warns above bottom zones for visible enemies/traps and drawCameraPeekBadge shows peek anchor', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 1, team: TEAM_BLUE, aiEnabled: false });
  const bush = ARENA_BUSHES[0];
  const camX = bush.x - (1350 - CANVAS_W * 0.5);
  const camY = bush.y - (740 - CANVAS_H * 0.5);
  const zoom = 1;

  for (const s of world.mechs) {
    s.x = camX;
    s.y = camY;
    s.dead = false;
    s.combatDelay = 2.0;
  }

  const local = world.getLocalMech();
  const enemies = world.mechs.filter((s) => s.team === TEAM_RED);
  const ally = world.mechs.find((s) => s.team === TEAM_BLUE && s !== local);

  // 1) Center enemies & blue ally inside left thumb zone -> NO alerts
  ally.x = camX - 600;
  ally.y = camY + 300;
  const quiet = createFakeCtx();
  drawThumbZoneAlerts(quiet.ctx, world, TEAM_BLUE, camX, camY, zoom, true);
  assert.equal(quiet.fillTextCalls.length, 0, 'enemies at center screen & allies in thumb zone must not trigger alerts');

  // 2) Visible enemy in left thumb zone + stealthed enemy in right thumb-zone bush -> ONLY left alert
  enemies[0].x = camX - 600;
  enemies[0].y = camY + 300;
  enemies[0].combatDelay = 2.0;
  enemies[1].x = bush.x;
  enemies[1].y = bush.y;
  enemies[1].combatDelay = 0;
  assert.equal(world.isMechStealthedFrom(enemies[1], TEAM_BLUE), true, 'enemy inside bush far from allies is stealthed');

  const active = createFakeCtx();
  drawThumbZoneAlerts(active.ctx, world, TEAM_BLUE, camX, camY, zoom, true);
  assert.equal(active.fillTextCalls.length, 1, 'only visible enemy in thumb zone draws 1 alert');
  assert.ok(
    active.fillTextCalls[0].y < THUMB_OCCLUSION_ZONES.left.yMin,
    `alert banner y=${active.fillTextCalls[0].y} must sit strictly above left yMin=${THUMB_OCCLUSION_ZONES.left.yMin}`
  );

  // 3) Enemy trap/blazeZone in right thumb zone draws right mine warning above right yMin
  world.blazeZones.push({ x: camX + 560, y: camY + 300, r: 42, ownerTeam: TEAM_RED });
  const trapView = createFakeCtx();
  drawThumbZoneAlerts(trapView.ctx, world, TEAM_BLUE, camX, camY, zoom, true);
  assert.equal(trapView.fillTextCalls.length, 2, 'visible left enemy + right mine produce both alerts');
  const mineCall = trapView.fillTextCalls.find((c) => c.txt.includes('盲区雷'));
  assert.ok(mineCall, 'trap warning shows 盲区雷 label');
  assert.ok(
    mineCall.y < THUMB_OCCLUSION_ZONES.right.yMin,
    `right mine alert y=${mineCall.y} must sit strictly above right yMin=${THUMB_OCCLUSION_ZONES.right.yMin}`
  );

  // 4) Disabled toggle emits zero alerts
  const disabled = createFakeCtx();
  drawThumbZoneAlerts(disabled.ctx, world, TEAM_BLUE, camX, camY, zoom, false);
  assert.equal(disabled.fillTextCalls.length, 0);

  // 5) Camera peek badge draws only when _camPeek.active is true
  world.setCameraPeek({ active: false });
  const peekOff = createFakeCtx();
  drawCameraPeekBadge(peekOff.ctx, world, 84);
  assert.equal(peekOff.fillTextCalls.length, 0);

  world.setCameraPeek({ active: true, x: 420, y: 420 });
  const peekOn = createFakeCtx();
  drawCameraPeekBadge(peekOn.ctx, world, 84);
  assert.ok(peekOn.fillTextCalls.length >= 1 && peekOn.fillTextCalls[0].y >= 84, 'camera peek badge draws below topBarClearance');
});

test('role-differentiated Spellblade grants distinct role bonuses across all 5 roles', () => {
  const sb = COMBAT_DEPTH_CONFIG.spellbladeRoleBonus;
  for (const key of [
    'warriorHeal',
    'warriorStrip',
    'assassinHasteDur',
    'assassinCdRefund',
    'marksmanRangeMult',
    'marksmanSpeedMult',
    'marksmanSlowDur',
    'mageCdRefund',
    'supportAllyHeal',
    'supportAllyRadius',
  ]) {
    assert.ok(typeof sb?.[key] === 'number' && sb[key] > 0, `spellbladeRoleBonus.${key} is defined and > 0`);
  }

  // Verify assassin haste + CD refund
  {
    const world = new SimulationWorld();
    const heroIdx = HERO_ROSTER.findIndex((h) => h.role === 'assassin');
    world.startSolo({ heroIdx, team: TEAM_BLUE, aiEnabled: false });
    const local = world.getLocalMech();
    const enemy = world.mechs.find((s) => s.team === TEAM_RED);
    local.x = 1400; local.y = 1400;
    enemy.x = 1520; enemy.y = 1400;
    enemy.recentDamageTimer = 0; enemy.recentHits = 0;
    local.spellbladeTimer = 3.0;
    local.hasteTimer = 0;
    local.attackCd = 0;
    local.skillCooldowns = [4.0, 4.0, 4.0];
    assert.equal(performBasicAttack(world, local, 0), true);
    stepBarrageArrows(world, 0.3);
    assert.ok(local.hasteTimer >= sb.assassinHasteDur - 0.01, 'assassin Spellblade grants haste');
    assert.ok(local.skillCooldowns[0] < 4.0, 'assassin Spellblade refunds skill cooldown');
  }

  // Verify warrior sustain heal
  {
    const world = new SimulationWorld();
    const heroIdx = HERO_ROSTER.findIndex((h) => h.role === 'warrior');
    world.startSolo({ heroIdx, team: TEAM_BLUE, aiEnabled: false });
    const local = world.getLocalMech();
    const enemy = world.mechs.find((s) => s.team === TEAM_RED);
    local.x = 1400; local.y = 1400;
    enemy.x = 1485; enemy.y = 1400;
    enemy.recentDamageTimer = 0; enemy.recentHits = 0;
    local.hp = local.maxHp - 35;
    const hpBefore = local.hp;
    local.spellbladeTimer = 3.0;
    local.attackCd = 0;
    assert.equal(performBasicAttack(world, local, 0), true);
    stepBarrageArrows(world, 0.3);
    assert.ok(local.hp > hpBefore, 'warrior Spellblade heals caster on basic hit');
  }

  // Verify marksman long-range Spellblade bolt + slow
  {
    const world = new SimulationWorld();
    const heroIdx = HERO_ROSTER.findIndex((h) => h.role === 'marksman');
    world.startSolo({ heroIdx, team: TEAM_BLUE, aiEnabled: false });
    const local = world.getLocalMech();
    const enemy = world.mechs.find((s) => s.team === TEAM_RED);
    local.x = 1400; local.y = 1400;
    enemy.x = 1620; enemy.y = 1400;
    enemy.recentDamageTimer = 0; enemy.recentHits = 0;
    enemy.voltStunTimer = 0;
    local.spellbladeTimer = 3.0;
    local.attackCd = 0;
    assert.equal(performBasicAttack(world, local, 0), true);
    const arrow = world.barrageArrows[0];
    assert.equal(arrow?.spellblade, true, 'marksman spawns Spellblade basic arrow');
    assert.ok((arrow?.maxRange || 0) > 380, 'marksman Spellblade extends bolt maxRange');
    stepBarrageArrows(world, 0.45);
    assert.ok(enemy.voltStunTimer >= sb.marksmanSlowDur - 0.01, 'marksman Spellblade slows struck enemy');
  }

  // Verify mage Spellblade cooldown refund on hit
  {
    const world = new SimulationWorld();
    const heroIdx = HERO_ROSTER.findIndex((h) => h.role === 'mage');
    world.startSolo({ heroIdx, team: TEAM_BLUE, aiEnabled: false });
    const local = world.getLocalMech();
    const enemy = world.mechs.find((s) => s.team === TEAM_RED);
    local.x = 1400; local.y = 1400;
    enemy.x = 1520; enemy.y = 1400;
    enemy.recentDamageTimer = 0; enemy.recentHits = 0;
    local.spellbladeTimer = 3.0;
    local.attackCd = 0;
    local.skillCooldowns = [5.0, 5.0, 5.0];
    assert.equal(performBasicAttack(world, local, 0), true);
    stepBarrageArrows(world, 0.4);
    assert.ok(local.skillCooldowns[0] < 5.0, 'mage Spellblade refunds skill cooldowns on hit');
  }

  // Verify support Spellblade heals lowest injured nearby ally
  {
    const world = new SimulationWorld();
    const heroIdx = HERO_ROSTER.findIndex((h) => h.role === 'support');
    world.startSolo({ heroIdx, team: TEAM_BLUE, aiEnabled: false });
    const local = world.getLocalMech();
    const ally = world.mechs.find((s) => s.team === TEAM_BLUE && s !== local);
    const enemy = world.mechs.find((s) => s.team === TEAM_RED);
    local.x = 1400; local.y = 1400;
    ally.x = 1440; ally.y = 1440;
    enemy.x = 1530; enemy.y = 1400;
    enemy.recentDamageTimer = 0; enemy.recentHits = 0;
    ally.hp = Math.max(10, ally.maxHp - 50);
    const allyHpBefore = ally.hp;
    local.spellbladeTimer = 3.0;
    local.attackCd = 0;
    assert.equal(performBasicAttack(world, local, 0), true);
    stepBarrageArrows(world, 0.4);
    assert.ok(ally.hp > allyHpBefore, 'support Spellblade heals injured nearby ally');
  }
});

test('several effect clocks fit between the map and joystick without spilling into the lane', () => {
  const world = { state: 'playing' };
  const local = { woundTimer: 1, recoverTimer: 2, shieldTimer: 2, tyrantBuffTimer: 2,
    blueBuffTimer: 16, redBuffTimer: 8, overlordBuffTimer: 3 };
  const map = { x: 8, y: 7, w: 76, h: 76 };
  const scratch = { effects: [] };
  const panel = layoutStatusPanel(scratch, world, local, map, 214, 1);
  assert.equal(panel.effects.length, 7);
  assert.ok(panel.y >= map.y + map.h && panel.y + panel.h <= 214);
  assert.ok(panel.x + panel.w <= 110);
  const { ctx, fillTextCalls } = createFakeCtx();
  drawStatusPanel(ctx, local, panel);
  assert.equal(fillTextCalls.length, 14);
  assert.equal(layoutStatusPanel(scratch, world, {}, map, 214, 1), null);
});

test('crowded side effects keep the imminent wound and a count in the last free row', () => {
  const map = { x: 8, y: 135, w: 110, h: 37, top: 6 };
  const local = { woundTimer: 1, recoverTimer: 2, shieldTimer: 2, tyrantBuffTimer: 2, blueBuffTimer: 16 };
  const panel = layoutStatusPanel({ effects: [] }, { state: 'playing' }, local, map, 202, 1);
  const { ctx, fillTextCalls } = createFakeCtx();
  drawStatusPanel(ctx, local, panel);
  assert.equal(panel.rows, 1);
  assert.deepEqual(fillTextCalls.map(c => c.txt), ['重伤', '1.0s', '+4']);
  assert.ok(panel.y + panel.h <= 202 && panel.x + panel.w <= 118);
});

test('visitors see the threat and one way out in the existing single-line respawn panel', () => {
  const map = { x: 8, y: 7, w: 76, h: 76 };
  for (const [reason, expected] of [
    ['被举父掷石击倒', '举父 · 石出手再横移'],
    ['被蛫撞倒', '蛫 · 拉开距离'],
    ['遭 灌灌 击倒', '灌灌 · 横移躲羽线'],
    ['遭 狌狌 击倒', '狌狌 · 走出红圈'],
    ['遭 长右 击倒', '长右 · 侧身躲水浪'],
    ['遭 狸力 击倒', '狸力 · 横移躲拱击'],
    ['遭 烛龙 击倒', '烛龙 · 横移躲火线'],
    ['遭 穷奇 击倒', '穷奇 · 走出爪印'],
    ['遭 烛龙 震荡波击杀', '烛龙 · 走出震地圈'],
    ['遭 穷奇 震荡波击杀', '穷奇 · 走出震地圈'],
  ]) {
    const { ctx, fillTextCalls } = createFakeCtx();
    const local = { dead: true, respawnTimer: 4, deathReason: reason };
    const panel = layoutStatusPanel({ effects: [] }, { state: 'playing' }, local, map, 214, 1);
    drawStatusPanel(ctx, local, panel);
    assert.equal(panel.h, 30);
    assert.deepEqual(fillTextCalls.map(c => c.txt), ['4.0 秒后复生', expected]);
  }
});

test('respawn summaries hide zero shares and keep the actual percentages for a mixed hit', () => {
  const map = { x: 8, y: 7, w: 76, h: 76 };
  for (const [basicPct, skillPct, envPct, text] of [
    [0, 0, 100, '小兵/门/野怪100%'],
    [33, 0, 67, '普攻33% · 小兵/门/野怪67%'],
    [0, 100, 0, '技能100%'],
    [17, 25, 58, '普攻17% · 技能25% · 兵/门/野58%'],
  ]) {
    const { ctx, fillTextCalls } = createFakeCtx();
    const local = { dead: true, deathBreakdown: { total: 100, basicPct, skillPct, envPct } };
    const panel = layoutStatusPanel({ effects: [] }, { state: 'playing' }, local, map, 214, 1);
    drawStatusPanel(ctx, local, panel);
    assert.equal(fillTextCalls.at(-1).txt, text);
  }
});

test('the last six seconds merge repeated hitters, discard older damage, cap overkill and show the top three', () => {
  const w = new SimulationWorld();
  const me = w.startSolo({ heroIdx: 1, team: TEAM_BLUE });
  const rivals = w.mechs.filter(m => m.team !== me.team);
  me.spawnProtectTimer = 0;
  const hit = (at, amount, from, opts = {}) => {
    w.simTime = at;
    damageMech(w, me, amount, from?.id, '对练', { ignoreBurstCap: true, ignoreCoreMod: true, ...opts });
  };
  hit(0, 25, rivals[3]);
  hit(.5, 6, rivals[0]);
  hit(3, 5, rivals[1]);
  hit(4, 17, null, { dmgSource: 'env', fieldSource: 'defense', structureRole: 'outer' });
  hit(5, 8, rivals[0]);
  me.hp = 33;
  hit(6.5, 1400, rivals[2]);
  assert.equal(me.deathBreakdown.total, 69);
  assert.deepEqual(me.deathBreakdown.sources, [
    { id: rivals[2].heroIdx, amount: 33 }, { id: 'outer', amount: 17 }, { id: rivals[0].heroIdx, amount: 14 },
  ]);
  const { ctx, fillTextCalls } = createFakeCtx();
  const panel = layoutStatusPanel({ effects: [] }, w, me, { x: 8, y: 7, w: 76, h: 76 }, 205, 1);
  drawStatusPanel(ctx, me, panel);
  assert.ok(fillTextCalls.some(c => /33 · 外门 17 · .+ 14/.test(c.txt) && c.y < panel.h));
});

test('damageMech accumulates dmgRec and handleMechDeath builds 100%-sum deathBreakdown rendered cleanly', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 1, team: TEAM_BLUE, aiEnabled: false });
  const local = world.getLocalMech();
  const enemy = world.mechs.find((s) => s.team === TEAM_RED);

  local.recentDamageTimer = 0; local.recentHits = 0;
  damageMech(world, local, 20, enemy.id, 'attack', { dmgSource: 'basic' });
  local.recentDamageTimer = 0; local.recentHits = 0;
  damageMech(world, local, 50, enemy.id, 'skill', { dmgSource: 'skill' });
  local.recentDamageTimer = 0; local.recentHits = 0;
  damageMech(world, local, 30, 'turret_red', 'turret', { dmgSource: 'env' });

  assert.ok(local.dmgRec.basic > 0 && local.dmgRec.skill > local.dmgRec.env && local.dmgRec.env > local.dmgRec.basic);

  handleMechDeath(world, local, enemy.id, 'skill');
  assert.ok(local.deathBreakdown, 'death triggers deathBreakdown snapshot');
  const { basicPct, skillPct, envPct } = local.deathBreakdown;
  assert.equal(basicPct + skillPct + envPct, 100, 'breakdown integer percentages sum exactly to 100');
  assert.ok(skillPct > envPct && envPct > basicPct, `ordering skill(${skillPct}) > env(${envPct}) > basic(${basicPct})`);

  const { ctx, fillTextCalls } = createFakeCtx();
  const map = { x: 8, y: 7, w: 76, h: 76 };
  const panel = layoutStatusPanel({ effects: [] }, world, local, map, 214, 1);
  assert.ok(panel.y >= map.y + map.h);
  assert.ok(panel.x + panel.w < 568 / 2 && panel.y + panel.h < 214);
  drawStatusPanel(ctx, local, panel);
  const combinedText = fillTextCalls.map((c) => c.txt).join(' ');
  assert.match(combinedText, /秒后复生/);
  assert.equal(combinedText.includes('普攻'), true);
  assert.equal(combinedText.includes('技能'), true);
  assert.ok(combinedText.includes('兵/门/野' + envPct + '%'));
  for (const c of fillTextCalls) {
    assert.ok(c.x > 0 && c.x < CANVAS_W && c.y > 0 && c.y < CANVAS_H);
  }
});

function createFieldCtx(t) {
  const saved = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => createFakeCtx().ctx }) };
  t.after(() => {
    if (saved === undefined) delete globalThis.document;
    else globalThis.document = saved;
  });
  const field = createFakeCtx();
  field.ctx.drawImage = () => {};
  return field;
}

test('walking past an ally, building or beast never flips a full bar across its owner', () => {
  const { ctx } = createFakeCtx();
  const hero = (target, self) => ({ self, target, size: self ? 1.17 : 1.05, height: 0, tier: { level: 2 } });
  const self = { heroIdx: 4, id: 'pilot', x: 0, y: 0, hp: 158, maxHp: 158, team: TEAM_RED };
  for (const [kind, dy, offset] of [
    ['friend', 90, 0], ['turret', -165, -145], ['base', -205, -199],
    ['blue_buff', -120, -70], ['flood_ape', -120, -70], ['earth_boar', -110, -70],
    ['tyrant', -130, -95], ['overlord', -130, -95], ['fledgling', -95, -47],
  ]) {
    const other = { id: kind, kind, x: 0, y: 0, r: 45, hp: 144, maxHp: 144, team: TEAM_RED };
    if (kind === 'friend') other.heroIdx = 6;
    const young = kind === 'fledgling';
    const view = { team: TEAM_RED, width: 844, height: 390, world: { neutrals: [] },
      textScale: 1.45, cssScale: .5, camera: { camX: 0, camY: 0, camZoom: .5 } };
    for (const vertical of [false, true]) {
      let seen = 0;
      for (let i = 0; i <= 120; i++) {
        const step = (i - 60) * 4;
        const x = vertical ? 101 : step, y = vertical ? step : dy;
        const unit = { ...other, worldActor: other };
        view.local = { ...self, x, y, worldActor: self };
        view.now = (vertical ? 5 : 1) + i / 60;
        view.heroes = [hero(view.local, true)];
        view.tags = [];
        if (kind === 'friend') view.heroes.push(hero(unit, false));
        else view.tags.push({ target: unit, y: offset, young, title: i % 2 ? '外门' : '外门 · 有甲', value: 144 });
        drawTags(ctx, view);
        const bars = view.bars.filter(b => !b.body);
        assert.equal(bars[0].unit, view.local);
        assert.equal(bars[0].x, x);
        assert.ok(Math.abs(bars[0].y - y * GROUND_SCALE + 1.17 * 69) < .01);
        const side = bars[1];
        if (!side) continue;
        seen++;
        assert.equal(side.x, unit.x);
        assert.equal(side.y, kind === 'friend' ? -1.05 * 69 : offset);
        assert.ok(roomForLabel({ ...view, bars: [bars[0]] }, side.x, side.y, side.halfWidth, side.above, side.below));
      }
      assert.ok(seen >= 60, [kind, vertical, seen]);
    }
  }
});

test('flapping, levelling a wing and changing names leave a flying health strip steady', () => {
  const { ctx } = createFakeCtx();
  const bird = { heroIdx: 10, ownSkill: 'stone', x: 230, y: 268, hp: 145, maxHp: 145, angle: .1, team: TEAM_BLUE };
  const view = { world: {}, local: bird, team: TEAM_BLUE, cssScale: .6, textScale: 1.45 };
  const heights = new Set(), bars = new Set();
  for (let i = 0; i < 40; i++) {
    view.now = i / 60;
    view.localInBrush = i > 20;
    const motion = beastMotion(bird, view.now);
    heights.add(motion.height);
    drawHeroTags(ctx, [{ target: bird, size: 1.2, tier: { level: 1 }, self: true, ...motion }], view);
    bars.add(view.bars.find(b => b.unit === bird).y.toFixed(3));
  }
  assert.ok(heights.size > 10);
  assert.equal(bars.size, 1);
});

test('ten health bars remain separate in a tight fight below the score on a short screen', () => {
  const { ctx, fillTextCalls } = createFakeCtx();
  // A wave converging on the middle tower, including three flying beasts.
  const units = [
    [4, 1473, 1327, 1.25, 12], [8, 1539, 1246, 1.03, 17], [13, 1637, 1344, 1.03],
    [15, 1389, 1179, 1.1], [3, 1507, 1110, 1], [19, 1389, 1344, 1.04],
    [10, 1482, 1412, 1.06, 13], [6, 1432, 1252, 1.2], [17, 1415, 1544, 1.09], [9, 1293, 1277, 1.07],
  ].map(([heroIdx, x, y, size, height = 0], index) => {
    const enemy = index > 0 && index <= 5;
    return {
      target: { heroIdx, x, y, hp: 94, maxHp: 136, team: enemy ? TEAM_RED : TEAM_BLUE },
      size, height, self: index === 0, enemy, tier: { level: 6 },
    };
  });
  const view = {
    team: TEAM_BLUE, world: {}, local: units[0].target, crowded: true, width: 1600, height: 900,
    camera: { camX: 1473, camY: 1313, camZoom: .768 }, cssScale: .2304, textScale: 1.45,
    hudBounds: [{ x: 290, y: 7, w: 553, h: 147 }, { x: 1000, y: 7, w: 587, h: 147 }],
  };
  drawHeroTags(ctx, units, view);
  const bars = view.bars.filter(mark => !mark.body);
  assert.equal(bars.length, units.length);
  assert.equal(fillTextCalls.filter(call => call.txt === '6').length, units.length);
  for (const bar of bars) {
    const others = bars.filter(other => other !== bar);
    assert.ok(roomForLabel({ ...view, bars: others }, bar.x, bar.y, bar.halfWidth, bar.above, bar.below));
  }
});

test('the enemy tab reserves its own point and timer without displacing the health strip or its name', () => {
  const unit = {};
  const bar = { x: 100, y: 100, halfWidth: 25, above: 15, below: 7, unit };
  const view = { textScale: 1, cssScale: 1, bars: [bar] };
  const nearby = { x: 135, y: 113, halfWidth: 12, above: 1, below: 7 };
  view.bars.push(nearby);
  assert.equal(reserveEffect(view, bar, true, 1, 2), undefined);
  // A mark to the left of the strip cannot hide the tab on the right.
  nearby.x = 60;
  nearby.y = 100;
  const tab = reserveEffect(view, bar, true, 1, 2);
  assert.ok(tab);
  assert.deepEqual([bar.x, bar.y, bar.halfWidth, bar.above, bar.below], [100, 100, 25, 15, 7]);
  assert.equal(roomForLabel(view, tab.x, tab.y + 10, 1, 1, 1), false);
  assert.equal(roomForLabel(view, tab.x, tab.y - 9, 1, 1, 1), false);
  assert.equal(roomForLabel(view, tab.x, tab.y + 16, 1, 1, 1), true);
});

test('a slow and a recovery occupy the same tab on wide, touch and desktop views', () => {
  for (const cssScale of [.2304, .384, .5546, .896]) {
    const { ctx, fillTextCalls, fillRectCalls } = createFakeCtx();
    const view = { cssScale, textScale: Math.min(1.45, .94 / cssScale), world: {}, local: {} };
    const bird = { id: 'bird', heroIdx: 0, team: TEAM_RED, x: 750, y: 800, hp: 51, maxHp: 125, voltStunTimer: .5 };
    const actor = { target: bird, enemy: true, height: 0, size: 1, tier: { level: 4 } };
    const draw = () => {
      drawHeroTags(ctx, [actor], view);
      return view.bars.find(h => h.unit === bird);
    };
    const first = draw();
    assert.ok(first.tab && fillTextCalls.some(call => call.txt === '缓'));
    assert.ok(first.tab.zoom * view.textScale * cssScale * 13 >= 11);
    bird.voltStunTimer = 0;
    bird.recoverTimer = 3;
    const next = draw();
    assert.deepEqual(next.tab, first.tab);
    assert.ok(fillRectCalls.some(call => call.w === 11 && call.h === 3));
    assert.ok(fillRectCalls.some(call => call.w === 3 && call.h === 11));
    bird.recoverTimer = 0;
    const plain = draw();
    assert.equal(plain.tab, undefined);
    assert.deepEqual([plain.x, plain.y], [first.x, first.y]);
  }
});

test('a spring caption stays on its marker or disappears as a whole at the edge and under controls', () => {
  const { ctx, fillTextCalls } = createFakeCtx();
  const zoom = .28;
  const view = { cssScale: zoom, textScale: 1.45, width: 568, height: 320,
    camera: { camZoom: zoom, camX: 0, camY: 0 }, hudBounds: [{ x: 40, y: 168, w: 85, h: 82 }] };
  ctx.measureText = text => ({ width: parseFloat(ctx.font.split(' ')[1]) * text.length });
  const drawAt = (left, top) => {
    const marker = { x: (left - view.width / 2) / zoom, y: (top - view.height / 2) / zoom / GROUND_SCALE };
    drawGroundLabel(ctx, view, marker, 0, '归泉', '#fff', 19);
  };
  for (const [x, y] of [[8, 100], [560, 240], [270, 5], [315, 315], [134, 185], [70, 252]]) drawAt(x, y);
  assert.equal(fillTextCalls.length, 0);
  drawAt(165, 210);
  assert.deepEqual(fillTextCalls.map(call => call.txt), ['归泉']);
});

test('automatic shots and combat share anchored strips for gates, trees, bosses, adults and young', t => {
  const { ctx, fillRectCalls, fillTextCalls } = createFieldCtx(t);
  const w = new SimulationWorld();
  const local = w.startSolo({ team: TEAM_BLUE });
  const view = {
    team: local.team, world: w, local, visible: [local], time: 0, towers: [true, true],
    textScale: 1.45, cssScale: .33, heroes: [], tags: [], inView: () => true,
  };
  const widths = {};
  for (const kind of ['base', 'turret', 'tyrant', 'overlord', 'flood_ape', 'blue_buff', 'fledgling']) {
    const building = kind === 'base' || kind === 'turret';
    const subject = (building ? w.structures : w.neutrals).find(m => m.kind === kind);
    const draw = building ? drawStructure : drawWild;
    if (!building) subject.alive = true;
    Object.assign(local, { x: 3600 - subject.x, y: 3600 - subject.y });
    const paint = (director, clean, hp) => {
      Object.assign(view, { director, clean, crowded: true });
      subject.hp = hp;
      view.tags.length = 0;
      draw(ctx, subject, view);
      fillRectCalls.length = fillTextCalls.length = 0;
      drawTags(ctx, view);
      if (clean) assert.equal(fillTextCalls.length, 0);
      const strips = view.bars.filter(b => b.objective === subject);
      assert.ok(strips.length <= 1);
      if (!strips.length) return;
      return [strips[0].x, strips[0].y, fillRectCalls[1].w];
    };
    const full = paint(true, true, subject.maxHp);
    assert.ok(full, kind);
    widths[kind] = full[2];
    const half = paint(true, true, subject.maxHp / 2);
    assert.deepEqual(half, paint(true, false, subject.maxHp / 2));
    assert.deepEqual(half, paint(false, false, subject.maxHp / 2));
    assert.deepEqual(half, [full[0], full[1], full[2] / 2]);
    assert.ok(paint(true, true, 1)[2] > 0);
    assert.equal(paint(false, true, subject.maxHp), undefined, 'cutaway or ending');
    if (building) {
      subject.obscured = true;
      assert.equal(paint(true, true, 1), undefined);
      subject.obscured = false;
      subject.destroyed = true;
      assert.equal(paint(true, true, 0), undefined);
    }
  }
  assert.ok(widths.tyrant > widths.blue_buff && widths.turret > widths.blue_buff);
  assert.ok(widths.fledgling < widths.blue_buff);
});

test('a crossing yields to the subject of a live shot without moving either strip or revealing a missing target', () => {
  const { ctx } = createFakeCtx();
  const tree = { id: 'grain', x: 0, y: 0, kind: 'base', hp: 1, maxHp: 4000 };
  const ally = { x: 0, y: (-199 + 69) / GROUND_SCALE, hp: 100, maxHp: 200 };
  const view = {
    clean: true, director: true, objectiveId: tree.id, textScale: 1, cssScale: 1,
    heroes: [{ target: ally, size: 1, height: 0, tier: { level: 1 } }],
    tags: [{ target: tree, y: -199, large: true }],
  };
  const strips = () => {
    drawTags(ctx, view);
    return view.bars.map(b => [b.x, Math.round(b.y), b.objective || b.unit]);
  };
  assert.deepEqual(strips(), [[0, -199, tree]]);
  ally.x = 140;
  assert.deepEqual(strips(), [[0, -199, tree], [140, -199, ally]]);
  ally.x = 0;
  view.objectiveId = null;
  assert.deepEqual(strips(), [[0, -199, ally]]);
  view.objectiveId = tree.id;
  view.tags = [];
  assert.deepEqual(strips(), [[0, -199, ally]]);
});

test('a distant small camp shows its reward only on inspection, approach or combat', t => {
  const w = new SimulationWorld();
  const local = w.startSolo({ team: TEAM_BLUE });
  const camp = w.neutrals.find(c => c.kind === 'blue_buff');
  const far = camp.x + camp.leashDist + 25;
  Object.assign(local, { x: far, y: camp.y });
  const view = { local, time: 1, visible: [local], team: local.team, world: w, tags: [] };
  const { ctx } = createFieldCtx(t);
  const label = () => {
    view.tags.length = 0;
    drawWild(ctx, camp, view);
    return view.tags[0];
  };
  assert.equal(label(), undefined);
  local.x = camp.x + camp.leashDist;
  assert.equal(label().title, '灌灌 · 回气');
  local.x = far;
  w._camPeek = { active: true };
  assert.equal(label().target, camp);
  w._camPeek.active = false;
  camp.aggroTargetId = local.id;
  assert.equal(label().target, camp);
  camp.aggroTargetId = null;
  assert.equal(label(), undefined);
  camp.hp--;
  assert.equal(label().value, camp.hp);
});

test('a quiet full-health friendly tower yields to the jungle until it matters or the pilot looks', t => {
  const w = new SimulationWorld();
  const local = w.startSolo({ team: TEAM_BLUE });
  const tower = w.structures.find(t => t.kind === 'turret' && t.team === local.team);
  const far = tower.x - tower.attackRange - 100;
  Object.assign(local, { x: far, y: tower.y });
  const view = { local, time: 1, visible: [local], team: local.team, world: w, tags: [] };
  const { ctx } = createFieldCtx(t);
  const label = () => {
    view.tags.length = 0;
    drawStructure(ctx, tower, view);
    return view.tags[0];
  };
  assert.equal(label(), undefined);
  w._camPeek = { active: true };
  assert.equal(label().value, tower.hp);
  w._camPeek.active = false;
  local.x = tower.x - tower.attackRange;
  assert.equal(label().value, tower.hp);
  local.x = tower.x + 650;
  tower.lockedTargetId = 'wave_1';
  assert.equal(label().value, tower.hp);
  tower.obscured = true;
  assert.equal(label(), undefined);
  tower.obscured = false;
  tower.lockedTargetId = null;
  assert.equal(label(), undefined);
  tower.hp--;
  assert.equal(label().value, tower.hp);
});

test('tower locks survive a narrow camera and leave room for armour when the HUD already warns', t => {
  const w = new SimulationWorld();
  const local = w.startSolo({ team: TEAM_BLUE });
  const tower = w.structures.find(t => t.kind === 'turret' && t.team !== local.team);
  Object.assign(local, { x: tower.x - 120, y: tower.y + 120 });
  const view = { local, time: 1, visible: [local], team: local.team, world: w, tags: [] };
  const { ctx, strokeCalls } = createFieldCtx(t);
  drawTowerLock(ctx, tower, view);
  assert.equal(strokeCalls.length, 0);
  tower.lockedTargetId = local.id;
  for (const cssScale of [.25, .36, .55, 1]) {
    strokeCalls.length = 0;
    drawTowerLock(ctx, tower, { ...view, cssScale });
    const [edge, core] = strokeCalls;
    assert.notEqual(edge.strokeStyle, core.strokeStyle);
    assert.ok(edge.lineWidth > core.lineWidth && core.lineWidth * cssScale >= 1.8);
  }
  for (const objectiveVisible of [true, false]) {
    view.tags.length = 0;
    tower.waveActive = true;
    drawStructure(ctx, tower, { ...view, objectiveVisible });
    assert.equal(view.tags[0].compactTitle, objectiveVisible ? '破甲' : '锁定你');
    assert.equal(view.tags[0].value, tower.maxHp);
  }
});

test('only the two road entrances light up for an attacker, with armour, lock and both camera directions respected', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const w = new SimulationWorld();
    w.startSolo({ team, heroIdx: 1 });
    const field = sceneForTeam(w, team);
    for (const s of field.structures.filter(s => s.kind === 'turret' && s.team !== team)) {
      const local = { id: 'attacker', x: s.x, y: s.y + 170 };
      const view = { local, team, cssScale: .38, world: field };
      function render(wave, hero, locked = false) {
        const { ctx } = createFakeCtx();
        let rotation = 0, dash = [];
        const arcs = [];
        ctx.rotate = a => { rotation += a; };
        ctx.setLineDash = pattern => { dash = pattern; };
        ctx.arc = (x, y, r, a, b) => {
          assert.equal(r, s.attackRange);
          if (b - a < Math.PI * 2) arcs.push({ a: a + rotation, b: b + rotation, dash });
        };
        s.waveActive = wave;
        s.tankActive = hero;
        s.lockedTargetId = locked ? local.id : null;
        drawTowerReach(ctx, s, view);
        return arcs;
      }
      assert.equal(render(false, false).length, 0);
      assert.equal(render(true, false, true).length, 0);
      const armoured = render(false, true);
      assert.equal(armoured.length, 2);
      assert.ok(armoured.every(arc => arc.dash.length > 0));
      const clear = render(true, false);
      assert.equal(clear.length, 2);
      assert.ok(clear.every(arc => arc.dash.length === 0));
      const tower = s.worldActor ?? s;
      for (let degree = 0; degree < 360; degree++) {
        const angle = degree * Math.PI / 180;
        const lit = clear.some(({ a, b }) => Math.cos(angle - (a + b) / 2) >= Math.cos((b - a) / 2));
        const radius = s.attackRange * viewSign(team);
        const point = { x: tower.x + radius * Math.cos(angle), y: tower.y + radius * Math.sin(angle) };
        assert.equal(lit, onTowerRoad(tower, point), [tower.id, degree].join('/'));
      }
    }
  }
});

test('the gold pointer stays on the same notch as a caption, concealment and the combo change', () => {
  const pilot = { id: 'pilot', heroIdx: 4, x: 0, y: 0, hp: 87, maxHp: 112, team: TEAM_BLUE };
  const view = { team: TEAM_BLUE, world: {}, local: pilot, cssScale: .72, textScale: 1.25, width: 900, height: 540,
    camera: { camX: 0, camY: 0, camZoom: .72 } };
  const actor = { target: pilot, self: true, size: 1, height: 0, tier: { level: 2 } };
  const marks = [];
  for (const state of ['name', 'hidden', 'crowded', 'visible']) {
    view.localInBrush = state !== 'name';
    actor.concealed = state === 'hidden';
    pilot.attackCombo = state === 'crowded' ? 0 : 2;
    view.hudBounds = state === 'crowded' ? [{ x: 400, y: 163, w: 88, h: 35 }] : [];
    const { ctx, lineToCalls, fillTextCalls } = createFakeCtx();
    drawHeroTags(ctx, [actor], view);
    const plate = view.bars[0];
    assert.equal(plate.unit, pilot);
    assert.equal(fillTextCalls.some(a => ['应龙', '隐蔽', '显形'].includes(a.txt)), state !== 'crowded');
    const notch = lineToCalls.slice(-3);
    assert.equal(notch[0].x, 0);
    assert.ok(notch[0].y < 0);
    marks.push([plate.x, plate.y, plate.below, notch]);
  }
  for (const mark of marks) assert.deepEqual(mark, marks[0]);
});

test('a gate or creek beast dims its whole health strip over the pilot without moving or losing fill', () => {
  for (const [kind, offset] of [['turret', -145], ['overlord', -95], ['fledgling', -47]]) {
    const pilot = { id: 'pilot', heroIdx: 4, x: 0, y: 0, hp: 87, maxHp: 112, team: TEAM_BLUE };
    const target = { id: kind, kind, x: 0, y: (-28 - offset) / GROUND_SCALE, hp: 66, maxHp: 100 };
    const tag = { target, y: offset, title: '目标', value: 66, young: kind === 'fledgling' };
    const view = { team: TEAM_BLUE, world: { neutrals: [] }, local: pilot, tags: [tag], cssScale: 1, textScale: 1,
      heroes: [{ target: pilot, self: true, size: 1, height: 0, tier: { level: 2 } }] };
    const measure = x => {
      pilot.x = x;
      const { ctx } = createFakeCtx();
      const fills = [];
      ctx.fillRect = (left, top, width, height) => {
        if (width > 5) fills.push({ width, height, opacity: ctx.globalAlpha });
      };
      drawTags(ctx, view);
      const mark = view.bars.find(b => b.objective === target);
      assert.ok(mark && mark.x === target.x && Math.abs(mark.y + 28) < .001);
      assert.equal(fills.length, 2);
      assert.equal(fills[0].opacity, fills[1].opacity);
      return { width: fills[1].width, opacity: fills[1].opacity };
    };
    const centre = measure(0), away = measure(140);
    assert.ok(centre.opacity >= .3 && centre.opacity < .45);
    assert.equal(away.opacity, 1);
    assert.equal(centre.width, away.width);
  }
});

test('a crowded volley yields to the strongest visible hit, incoming damage and recovery', () => {
  const { ctx, fillTextCalls } = createFakeCtx();
  const view = { inView: x => x >= 0, textScale: 1, cssScale: 1, bars: [], crowded: true };
  const hit = (channel, x, amount) => ({ x, y: 100, channel, text: String(amount),
    targetId: String(x), life: 1, maxLife: 1, scale: 1, amount });
  const volley = [hit('dealt', -125, 99), hit('dealt', 120, 60), hit('dealt', 280, 6),
    hit('taken', 410, -19), hit('heal', 580, 20)];
  function labels() {
    fillTextCalls.length = 0;
    drawPopups(ctx, volley, view);
    return fillTextCalls.map(v => v.txt);
  }
  assert.deepEqual(labels(), ['20', '-19', '60']);
  volley[1].life = .01;
  assert.deepEqual(labels(), ['20', '-19', '6']);
  view.crowded = false;
  assert.deepEqual(labels(), ['20', '-19', '6', '60']);
});

test('idle beasts have no foot ring and only the pilot sees charged heel glints', t => {
  const old = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => createFakeCtx().ctx }) };
  t.after(() => { if (old) globalThis.document = old; else delete globalThis.document; });
  const world = { simTime: 1, zones: [] };
  const target = { x: 900, y: 2200, heroIdx: 4, team: 1, attackCombo: 2, spellbladeTimer: 2 };
  function feet(self, reduced = false, highContrast = false) {
    const { ctx, lineToCalls, arcCalls } = createFakeCtx();
    ctx.drawImage = () => {};
    drawFootprint(ctx, { self, target, height: 0, angle: 0, size: 1 },
      { world, team: self ? 1 : 0, crowded: true, reduced, highContrast, detail: false });
    assert.deepEqual(arcCalls, []);
    return lineToCalls.map(p => p.x);
  }
  assert.deepEqual(feet(false), []);
  assert.equal(feet(false, false, true).length, 4);
  const idle = feet(true);
  assert.ok(idle.length > 0 && idle.every(x => x < 0));
  Object.assign(target, { attackCombo: 0, spellbladeTimer: 0, overlordBuffTimer: 3 });
  assert.deepEqual(feet(true), []);
  Object.assign(target, { attackCombo: 2, spellbladeTimer: 2 });
  Object.assign(target, { impactCode: 14, impactAt: world.simTime });
  assert.notDeepEqual(feet(true), idle);
  assert.deepEqual(feet(true, true), idle);
  assert.deepEqual(feet(false), []);
});
