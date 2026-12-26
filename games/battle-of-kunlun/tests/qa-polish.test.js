import test from 'node:test';
import assert from 'node:assert/strict';

import { CANVAS_H, CANVAS_W, HERO_ROSTER, TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { SimulationWorld } from '../js/engine/world.js';
import { GameRenderer } from '../js/render/renderer.js';
import { drawMinimap } from '../js/render/minimap.js';
import { HudView } from '../js/ui/hud.js';

function makeStubCtx() {
  return {
    globalAlpha: 1,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    save() {},
    restore() {},
    setTransform() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    clip() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    arcTo() {},
    quadraticCurveTo() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    fill() {},
    stroke() {},
    drawImage() {},
    setLineDash() {},
    measureText: (txt) => ({ width: String(txt || '').length * 8 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    fillText() {},
  };
}

test('GameRenderer.syncDpr keeps uniform 1:1 pixel scaling across 16:9, 16:10, and portrait 375x667', () => {
  const ctx = makeStubCtx();
  const canvas = {
    clientWidth: 1600,
    clientHeight: 900,
    width: 1600,
    height: 900,
    getContext: () => ctx,
  };
  const renderer = new GameRenderer(canvas);
  assert.equal(renderer.logicalW, CANVAS_W);
  assert.equal(renderer.logicalH, CANVAS_H);
  assert.ok(Math.abs(renderer.scaleX - renderer.scaleY) < 0.002);

  canvas.clientWidth = 1280;
  canvas.clientHeight = 800;
  renderer.syncDpr(true);
  assert.equal(renderer.logicalH, CANVAS_H);
  assert.equal(renderer.logicalW, 1440);
  assert.equal(renderer.cssWidth, 1280);
  assert.ok(Math.abs(renderer.scaleX - renderer.scaleY) < 0.002);

  canvas.clientWidth = 375;
  canvas.clientHeight = 667;
  renderer.syncDpr(true);
  assert.equal(renderer.logicalW, 720);
  assert.equal(renderer.cssWidth, 375);
  assert.ok(renderer.logicalH > CANVAS_H);
  assert.ok(Math.abs(renderer.scaleX / renderer.scaleY - 1) < 0.01, `expected uniform ratio, got ${renderer.scaleX} vs ${renderer.scaleY}`);
  renderer.destroy();
});

test('drawMinimap places a square minimap cleanly below topBarClearance in portrait viewport', () => {
  const ctx = makeStubCtx();
  const rendererState = {
    minimapCanvas: null,
    minimapCtx: null,
    minimapLastMs: -1,
    minimapRect: { x: 0, y: 0, w: 0, h: 0 },
  };
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 0, team: TEAM_BLUE, aiEnabled: false });

  drawMinimap(ctx, rendererState, world, TEAM_BLUE, 0, 0, 720, 1281, 108, 720);
  const mm = rendererState.minimapRect;
  assert.equal(mm.w, mm.h, 'portrait minimap must stay square');
  assert.ok(mm.y >= 108, `portrait minimap y=${mm.y} must clear topBarClearance=108`);
});

test('getLeaderboardEntries omits MVP and SVP badges when all players have zero score', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 0, team: TEAM_BLUE, aiEnabled: false });
  const entries = world.getLeaderboardEntries();
  assert.ok(entries.length >= 2);
  assert.equal(entries.some((e) => e.mvpBadge === 'MVP' || e.mvpBadge === 'SVP'), false);

  const blue = world.mechs.find((m) => m.team === TEAM_BLUE);
  const red = world.mechs.find((m) => m.team === TEAM_RED);
  blue.kills = 1;
  blue.damageDealt = 200;
  red.damageDealt = 120;
  const after = world.getLeaderboardEntries();
  assert.equal(after.some((e) => e.mvpBadge === 'MVP'), true);
  assert.equal(after.some((e) => e.mvpBadge === 'SVP'), true);
});

function makeSlot() {
  const attrs = new Map();
  const classes = new Set();
  return {
    btn: {
      style: { setProperty() {} },
      classList: {
        toggle(c, f) { if (f) classes.add(c); else classes.delete(c); },
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k),
    },
    icon: { textContent: '' },
    title: { textContent: '' },
    status: { textContent: '' },
    ring: { style: { strokeDashoffset: '' } },
  };
}

test('HudView.syncSkillPads rounds tiny positive cooldowns up to 0.1s instead of flashing 0.0s', () => {
  const hud = new HudView(null);
  const q = makeSlot();
  const r = makeSlot();
  hud.skillSlots = [{ slot: 0, ...q }];
  hud.recoverSlot = r;

  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 0, team: TEAM_BLUE, aiEnabled: false });
  world.state = 'playing';
  const local = world.getLocalMech();
  local.skillCooldowns[0] = 0.02;
  local.recoverTimer = 0.02;
  local.recoverCd = 0.02;

  hud.syncSkillPads(world);
  assert.equal(q.status.textContent, '0.1s');
  assert.equal(r.status.textContent, '0.1s');
});

test('shield granted by an ally never masks a ready ultimate or its real cooldown', () => {
  const hud = new HudView(null);
  const f = makeSlot();
  const w = new SimulationWorld();
  const local = w.startSolo({ heroIdx: HERO_ROSTER.findIndex(h => h.skill === 'shield'), team: TEAM_RED });
  hud.skillSlots = [{ slot: 2, ...f }];
  hud.recoverSlot = makeSlot();
  local.shieldTimer = 2;
  hud.syncSkillPads(w);
  assert.equal(f.status.textContent, '就绪');
  assert.ok(w.requestSkill(local, 2));
  assert.ok(w.requestRecover(local));
  hud.syncSkillPads(w);
  assert.equal(f.status.textContent, Math.ceil(local.skillCooldowns[2]) + 's');
  assert.equal(hud.recoverSlot.status.textContent, Math.ceil(local.recoverCd) + 's');
  assert.equal(f.btn.getAttribute('aria-description'), '冷却 ' + f.status.textContent);
});
