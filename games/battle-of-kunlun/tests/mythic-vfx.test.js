import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STONE_SOURCE, TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { drawSwoops, drawShot } from '../js/render/projectiles.js';
import { dangerEdge } from '../js/render/space.js';
import { drawStructureBeam, drawWildRange } from '../js/render/structures.js';
import { drawShellImpact, drawMinion } from '../js/render/minions.js';
import { paintStrike } from '../js/render/strikes.js';
import { drawVfxArcs } from '../js/render/effects.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const renderDir = path.resolve(__dirname, '../js/render');

function createMockCanvasCtx() {
  const ops = [];
  const noopGrad = { addColorStop() {} };
  return {
    ops,
    globalAlpha: 1,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    font: '12px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    save() { ops.push(['save']); },
    restore() { ops.push(['restore']); },
    translate(x, y) { ops.push(['translate', x, y]); },
    rotate(a) { ops.push(['rotate', a]); },
    scale(x, y) { ops.push(['scale', x, y]); },
    beginPath() { ops.push(['beginPath']); },
    closePath() { ops.push(['closePath']); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    quadraticCurveTo(cpx, cpy, x, y) { ops.push(['quadraticCurveTo', cpx, cpy, x, y]); },
    bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) { ops.push(['bezierCurveTo', cp1x, cp1y, cp2x, cp2y, x, y]); },
    arc(x, y, r, s, e, ccw) { ops.push(['arc', x, y, r, s, e, Boolean(ccw)]); },
    fill() { ops.push(['fill']); },
    stroke() { ops.push(['stroke']); },
    clip() { ops.push(['clip']); },
    fillRect(x, y, w, h) { ops.push(['fillRect', x, y, w, h]); },
    strokeText(t, x, y) { ops.push(['strokeText', t, x, y]); },
    fillText(t, x, y) { ops.push(['fillText', t, x, y]); },
    setLineDash(d) { ops.push(['setLineDash', d]); },
    drawImage() { ops.push(['drawImage']); },
    createRadialGradient() { return noopGrad; },
    createLinearGradient() { return noopGrad; },
  };
}

test('combat skill, structure, and minion renderers eliminate neon laser beam imports', () => {
  for (const file of ['projectiles.js', 'structures.js', 'minions.js', 'strikes.js']) {
    const src = fs.readFileSync(path.join(renderDir, file), 'utf8');
    assert.equal(
      /\bbeam\b/.test(src.split('\n').filter((line) => line.startsWith('import ')).join('\n')),
      false,
      `${file} should not import straight laser beam() helper`
    );
  }
});

function mockCanvas(t) {
  const saved = globalThis.document;
  t.after(() => { if (saved === undefined) delete globalThis.document; else globalThis.document = saved; });
  globalThis.document = { createElement: () => ({ getContext: createMockCanvasCtx }) };
}

test('Gudiao hunting shadow, pagoda talisman lance, minion strikes, boar quills, and spirit arcs render curved/fletched Kunlun geometry', t => {
  mockCanvas(t);
  const view = {
    team: TEAM_BLUE,
    time: 1.4,
    crowded: false,
    reduced: false,
    textScale: 1,
    inView: () => true,
    visible: [],
    world: { barrageArrows: [], zones: [], mechs: [] },
  };

  // 1. Gudiao talon marks and diving wings stay separate from a long line attack.
  const sniperCtx = createMockCanvasCtx();
  drawSwoops(sniperCtx, [
    { x1: 600, y1: 900, x2: 1220, y2: 760, width: 16, windup: 0.25, maxWindup: 0.5, life: 0.26, maxLife: 0.26, fired: false, ownerTeam: TEAM_BLUE },
    { x1: 600, y1: 900, x2: 1220, y2: 760, width: 16, windup: 0, maxWindup: 0.5, life: 0.18, maxLife: 0.26, fired: true, ownerTeam: TEAM_RED },
  ], view);
  assert.ok(sniperCtx.ops.some(([op]) => op === 'quadraticCurveTo'), 'curved talon prints and short wing wakes');
  assert.ok(sniperCtx.ops.filter(([op]) => op === 'closePath').length >= 4, 'folded wings and outstretched talons');
  assert.ok(!sniperCtx.ops.some(([op]) => op === 'fillRect'), 'no continuous targeting strip');
  assert.ok(!sniperCtx.ops.some(([op, x, y]) => op === 'lineTo' && Math.hypot(x, y) > 120),
    'the falling silhouette never lights up the whole path');
  assert.ok(sniperCtx.ops.some(([op, x, y]) => op === 'translate' &&
    Math.abs(x - (600 + 620 * 8 / 26)) < .01 && Math.abs(y - (900 - 140 * 8 / 26)) < .01),
  'the shadow follows the same contact point as the simulation');

  // Hooked feather
  const javCtx = createMockCanvasCtx();
  drawShot(javCtx, { x: 750, y: 820, dirX: 1, dirY: 0, angle: 0, dist: 140, maxRange: 560, style: 'javelin', ownerTeam: TEAM_BLUE, color: '#3b82f6' }, view);
  assert.ok(javCtx.ops.some(([op]) => op === 'closePath'));

  // 2. Sanctuary pagoda / jade flying talisman lance
  const towerCtx = createMockCanvasCtx();
  drawStructureBeam(towerCtx, {
    kind: 'turret', role: 'outer', team: TEAM_RED, x: 900, y: 900,
    laserTargetX: 1080, laserTargetY: 980, laserBeamTimer: 0.14, targetHeatStacks: 2,
  }, TEAM_BLUE);
  assert.ok(towerCtx.ops.some(([op]) => op === 'quadraticCurveTo'), 'tower attack follows a curved celestial talisman arc');
  assert.ok(towerCtx.ops.some(([op]) => op === 'closePath'), 'tower attack renders faceted talisman spearhead');

  // 3. Fire turtle scutes and a separate stone in flight
  const meleeMinionCtx = createMockCanvasCtx();
  drawShellImpact(meleeMinionCtx, {
    x: 800, y: 800, hitX: 836, hitY: 812, flash: 0.16, ranged: false,
    team: TEAM_BLUE, hp: 140, maxHp: 146, serial: 1, lastSpeed: 0,
  }, view);
  assert.ok(meleeMinionCtx.ops.some(([op]) => op === 'arc' || op === 'quadraticCurveTo'), 'paired scutes lead a ram');

  const throwerCtx = createMockCanvasCtx();
  drawMinion(throwerCtx, {
    x: 800, y: 800, hitX: 980, hitY: 840, flash: 0.16, ranged: true,
    team: TEAM_RED, hp: 80, maxHp: 80, serial: 2, lastSpeed: 0,
  }, view);
  const beforeFlight = throwerCtx.ops.length;
  drawShot(throwerCtx, { x: 873, y: 816, angle: .22, dist: 74, maxRange: 184, style: 'stone', ownerIdx: STONE_SOURCE, ownerTeam: TEAM_RED }, view);
  const flight = throwerCtx.ops.slice(beforeFlight);
  assert.ok(flight.filter(([op]) => op === 'closePath').length >= 4, 'outline and lit stone facets follow the live projectile');

  // 4. Haozhi boar quill strike
  const quillCtx = createMockCanvasCtx();
  paintStrike(quillCtx, { style: 'spine', x1: 500, y1: 500, x2: 760, y2: 540, color: '#f472b6' }, 0.35, view);
  assert.ok(quillCtx.ops.filter(([op]) => op === 'closePath').length >= 2, 'boar quill strike renders tapered organic quill geometry');

  // 5. Celestial spirit ribbons instead of jagged sci-fi electric zigzag in drawVfxArcs
  const arcCtx = createMockCanvasCtx();
  drawVfxArcs(arcCtx, [
    { x1: 400, y1: 400, x2: 640, y2: 460, life: 0.24, maxLife: 0.38, style: 'lightning', color: '#ffce72', seed: 1.7 },
    { x1: 640, y1: 460, x2: 440, y2: 510, life: 0.20, maxLife: 0.30, style: 'siphon', color: '#10b981', seed: 2.3 },
  ], view);
  assert.ok(arcCtx.ops.some(([op]) => op === 'bezierCurveTo' || op === 'quadraticCurveTo'), 'spirit arcs use smooth celestial curves');
});

test('a clean shot keeps the fang in flight but drops its disk, health bars and targeting marks', t => {
  mockCanvas(t);
  for (const clean of [true, false]) {
    const view = { clean, time: 1, team: TEAM_BLUE, tags: [], visible: [], world: {} };
    const ctx = createMockCanvasCtx();
    drawWildRange(ctx, { kind: 'overlord', alive: false, x: 0, y: 0, dropTime: 4 }, view);
    assert.equal(view.tags.length, clean ? 0 : 1);
    assert.ok(ctx.ops.some(([op]) => op === 'closePath'));
    assert.equal(ctx.ops.some(([op]) => op === 'arc'), !clean);
    ctx.ops.length = 0;
    dangerEdge(ctx, view, 0, 0, 72, 0, 2);
    assert.equal(ctx.ops.length > 0, !clean);
    ctx.ops.length = 0;
    drawMinion(ctx, { x: 0, y: 0, ranged: true, team: TEAM_RED, hp: 14, maxHp: 80, serial: 1 }, view);
    assert.equal(ctx.ops.some(([op]) => op === 'fillRect'), !clean);
  }
});
