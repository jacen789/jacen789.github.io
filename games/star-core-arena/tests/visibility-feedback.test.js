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
  TOUCH_DEFAULT_CAMERA_MODE,
  WORLD_H,
  WORLD_W,
} from '../js/core/constants.js';
import { raycastWallHit } from '../js/core/math.js';
import { SimulationWorld } from '../js/engine/world.js';
import { getSkillAimSpec } from '../js/engine/skills.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { damageMech, handleMechDeath } from '../js/engine/combat.js';
import { drawAimGuides } from '../js/render/effects.js';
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
    setLineDash: () => {},
    fillRect: (x, y, w, h) => { fillRectCalls.push({ x, y, w, h, fill: ctx.fillStyle }); },
    strokeRect: () => {},
    fill: () => {},
    stroke: () => { strokeCalls.push({ strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }); },
    measureText: (txt) => ({ width: String(txt || '').length * 8 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    fillText: (txt, x, y) => { fillTextCalls.push({ txt: String(txt), x, y, fill: ctx.fillStyle }); },
  };
  return { ctx, fillTextCalls, fillRectCalls, strokeCalls, arcCalls, lineToCalls };
}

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

test('CAMERA_VIEW_MODES frame hero higher with wider zoomScale in clear/wide vs standard', () => {
  assert.equal(DEFAULT_CAMERA_MODE, 'standard');
  assert.equal(TOUCH_DEFAULT_CAMERA_MODE, 'clear');
  const modes = Object.fromEntries(CAMERA_VIEW_MODES.map((m) => [m.id, m]));
  assert.ok(modes.clear && modes.wide && modes.standard);
  assert.ok(modes.clear.zoomScale < modes.standard.zoomScale);
  assert.ok(modes.clear.heroOffsetY > modes.standard.heroOffsetY);
  assert.ok(modes.wide.zoomScale < modes.clear.zoomScale);

  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 1, team: TEAM_BLUE, aiEnabled: false });
  const local = world.getLocalMech();
  local.x = 1400;
  local.y = 1400;

  assert.equal(world.cameraMode, 'standard');
  world.snapCameraToLocal();
  const stdY = world.camY;
  const stdZoom = world.camZoom;

  assert.equal(world.setCameraMode('clear'), 'clear');
  world.snapCameraToLocal();
  assert.ok(world.camY > stdY, `clear mode camY (${world.camY}) should shift below standard (${stdY}) to move hero above thumb zone`);
  assert.ok(world.camZoom < stdZoom, `clear mode camZoom (${world.camZoom}) should zoom out vs standard (${stdZoom})`);

  const cycled1 = world.cycleCameraMode();
  const cycled2 = world.cycleCameraMode();
  const cycled3 = world.cycleCameraMode();
  const distinct = new Set(['clear', cycled1, cycled2, cycled3]);
  assert.equal(distinct.size, 3, 'cycleCameraMode should rotate across all 3 modes cleanly');
  assert.equal(cycled3, 'clear');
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
  world.setCameraSkillAim({ slot: 0, angle: -Math.PI * 0.5, manual: true, cancelled: false, range: 520, directional: true });
  for (let i = 0; i < 30; i++) world.updateCamera(0.05);
  const upDelta = baseY - world.camY;
  assert.ok(upDelta > 20, `upward aim shifts camera up (delta=${upDelta})`);
  assert.ok(world.camZoom < baseZoom - 0.01, 'skill aim zooms camera out slightly');

  // Aim straight DOWN (+PI/2) -> triggers extra downward thumb avoidance shift
  world.snapCameraToLocal();
  world.setCameraSkillAim({ slot: 0, angle: Math.PI * 0.5, manual: true, cancelled: false, range: 520, directional: true });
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

  const missRes = raycastWallHit(pair.ax, pair.ay, angleToWall + Math.PI, 400, ARENA_OBSTACLES, 4);
  assert.equal(missRes.hit, false);
  assert.equal(missRes.dist, 400);

  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 1, team: TEAM_BLUE, aiEnabled: false });
  const sniper = world.getLocalMech();
  sniper.x = pair.ax;
  sniper.y = pair.ay;
  const sniperSpec = getSkillAimSpec(sniper, 0);
  assert.equal(sniperSpec.wallPierce, true, 'sniper aim spec preserves wallPierce=true');

  world.startSolo({ heroIdx: 4, team: TEAM_BLUE, aiEnabled: false });
  const mage = world.getLocalMech();
  mage.x = pair.ax;
  mage.y = pair.ay;
  const barrageSpec = getSkillAimSpec(mage, 0);
  assert.equal(barrageSpec.wallPierce, false, 'non-piercing barrage aim spec has wallPierce=false');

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
  assert.equal(combinedText.includes('塔野'), true);
  for (const c of fillTextCalls) {
    assert.ok(c.x > 0 && c.x < CANVAS_W && c.y > 0 && c.y < CANVAS_H);
  }
});
