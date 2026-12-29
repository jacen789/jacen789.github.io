import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ARENA_BASES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_WILDLIFE,
  ARENA_OBSTACLES,
  ARENA_TURRETS,
  CONTROL_TUNING,
  CORE_MODULES,
  HERO_ROSTER,
  MOBA_BUFF_CONFIG,
  FANG_DROP_SECONDS,
  FANG_SECONDS,
  HP_PER_LEVEL,
  WILD_BLESSING_SECONDS,
  RESPAWN_CONFIG,
  MECH_BASE_SPEED,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../js/core/constants.js';
import { leaveCampToAlly } from '../js/core/battle-guide.js';
import { SimulationWorld } from '../js/engine/world.js';
import {
  computeMechSpeed,
  getMechLength,
  resolveObstacleCollision,
} from '../js/engine/unit.js';
import {
  damageStructure,
  damageNeutral,
  getTeamBase,
  getTeamTurret,
  isBaseShielded,
  stepStructuresAndNeutrals,
} from '../js/engine/objectives.js';
import {
  damageMech,
  getRespawnDelay,
  resolveMechCollision,
  respawnHumanMech,
} from '../js/engine/combat.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { tryPortal } from '../js/engine/hazards.js';
import {
  activateHeroSkill,
  getSkillAimSpec,
  stepMechSkillTimers,
} from '../js/engine/skills.js';
import { validWorld } from '../js/net/codec-snapshot.js';
import { decodeStateBin, encodeStateBin } from '../js/net/codec.js';
import {
  GuestSyncState,
  encodeWorldSnapshot,
  prepareBroadcastContext,
} from '../js/net/sync.js';
import { drawBanner } from '../js/render/overlay.js';
import { CONTRAST_ENEMY } from '../js/core/roster.js';
import { renderBattlePoster } from '../js/platform/poster.js';
import { InputController } from '../js/ui/input.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(GAME_ROOT, '..', '..');

function createFakeElement() {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  return {
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, f) => {
        const next = f === undefined ? !classes.has(c) : Boolean(f);
        if (next) classes.add(c);
        else classes.delete(c);
        return next;
      },
      contains: (c) => classes.has(c),
    },
    style: { setProperty: () => {}, transform: '' },
    dataset: {},
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => attrs.get(k) || null,
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) || []) {
        fn({ preventDefault: () => {}, stopPropagation: () => {}, ...event });
      }
    },
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1600, height: 900, right: 1600, bottom: 900 }),
    querySelector: () => null,
    querySelectorAll: () => [],
  };
}

test('redesign legacy wording scan finds zero mech/tail/prism/equipment leftovers', () => {
  const relFiles = [
    'games/battle-of-kunlun/index.html',
    'games/battle-of-kunlun/manifest.webmanifest',
    'games/battle-of-kunlun/README.md',
    'games/battle-of-kunlun/css/tokens.css',
    'games/battle-of-kunlun/css/layout.css',
    'games/battle-of-kunlun/css/hud.css',
    'games/battle-of-kunlun/css/scoreboard.css',
    'games/battle-of-kunlun/css/controls.css',
    'games/battle-of-kunlun/css/lobby.css',
    'games/battle-of-kunlun/css/multiplayer.css',
    'games/battle-of-kunlun/js/core/config.js',
    'games/battle-of-kunlun/js/core/heroes.js',
    'games/battle-of-kunlun/js/core/skill-data.js',
    'games/battle-of-kunlun/js/engine/objectives.js',
    'games/battle-of-kunlun/js/platform/career.js',
    'games/battle-of-kunlun/js/platform/poster.js',
    'games/battle-of-kunlun/js/ui/lobby.js',
    'games/battle-of-kunlun/js/ui/hud.js',
    'games/battle-of-kunlun/js/ui/career-modal.js',
    'games/battle-of-kunlun/js/net/room-view.js',
    'games/battle-of-kunlun/js/net/events.js',
    'games/battle-of-kunlun/js/render/scene.js',
    'games/battle-of-kunlun/js/render/entities.js',
    'games/battle-of-kunlun/js/render/effects.js',
    'games/battle-of-kunlun/js/render/overlay.js',
  ];

  const bannedWords = [
    '蟒', '蛟', '法龙', '蝰', '蚺',
    '削尾', '剥尾', '噬尾', '炸断', '狙断', '能量尾',
    '棱镜', '星海角斗场', '机甲巨兽', '装备',
  ];
  const segmentUnitRe = /(?:\d+\s*|\}\s*)节/;

  for (const rel of relFiles) {
    const abs = path.join(REPO_ROOT, rel);
    const content = fs.readFileSync(abs, 'utf8');
    const lower = content.toLowerCase();
    for (const word of bannedWords) {
      assert.equal(lower.includes(word.toLowerCase()), false, `${rel} should not contain outdated/banned token "${word}"`);
    }
    assert.equal(segmentUnitRe.test(content), false, `${rel} should not use "节" as energy/growth unit`);
  }
});

test('Square battlefield capsule walls are 180-deg symmetrical and filter normal vs wallPierce/wallPass actions', () => {
  assert.equal(WORLD_W, 3600);
  assert.equal(WORLD_H, 3600);
  assert.equal(ARENA_OBSTACLES.length, 48);
  for (const obs of ARENA_OBSTACLES) {
    const x1 = obs.x1 ?? obs.x;
    const y1 = obs.y1 ?? obs.y;
    const x2 = obs.x2 ?? x1;
    const y2 = obs.y2 ?? y1;
    const mirrored = ARENA_OBSTACLES.find((o) => {
      const ox1 = o.x1 ?? o.x;
      const oy1 = o.y1 ?? o.y;
      const ox2 = o.x2 ?? ox1;
      const oy2 = o.y2 ?? oy1;
      return (
        (ox1 === WORLD_W - x1 && oy1 === WORLD_H - y1 && ox2 === WORLD_W - x2 && oy2 === WORLD_H - y2) ||
        (ox1 === WORLD_W - x2 && oy1 === WORLD_H - y2 && ox2 === WORLD_W - x1 && oy2 === WORLD_H - y1)
      );
    });
    assert.ok(mirrored, `capsule wall (${x1},${y1})-(${x2},${y2}) must have 180-deg symmetrical counterpart`);
  }

  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalMech();
  const obs = ARENA_OBSTACLES[0];
  const mx = ((obs.x1 ?? obs.x) + (obs.x2 ?? obs.x)) * 0.5;
  const my = ((obs.y1 ?? obs.y) + (obs.y2 ?? obs.y)) * 0.5;
  local.x = mx;
  local.y = my;
  const hpBefore = local.hp;

  const pushed = resolveObstacleCollision(local, ARENA_OBSTACLES);
  assert.equal(pushed, true);
  assert.equal(local.hp, hpBefore);

  // Blocked vs wallPierce projectiles
  const wallCenter = { x: 1180, y: 1180 };
  const testWall = ARENA_OBSTACLES.find((o) => o.kind !== 'core') || obs;
  const wx = ((testWall.x1 ?? testWall.x) + (testWall.x2 ?? testWall.x)) * 0.5;
  const wy = ((testWall.y1 ?? testWall.y) + (testWall.y2 ?? testWall.y)) * 0.5;
  const wallR = testWall.r || 28;
  world.mechs = [local];
  world.structures = [];
  world.neutrals = [];
  world.barrageArrows = [
    {
      x: wx,
      y: wy - wallR - 14,
      dirX: 0,
      dirY: 1,
      angle: Math.PI * 0.5,
      dist: 0,
      maxRange: 500,
      speed: 900,
      radius: 8,
      dmg: 14,
      pierce: false,
      wallPierce: false,
      owner: 'other',
      ownerTeam: 1,
      color: '#38bdf8',
    },
    {
      x: wx,
      y: wy - wallR - 14,
      dirX: 0,
      dirY: 1,
      angle: Math.PI * 0.5,
      dist: 0,
      maxRange: 500,
      speed: 900,
      radius: 8,
      dmg: 14,
      pierce: false,
      wallPierce: true,
      owner: 'sniper_other',
      ownerTeam: 1,
      color: '#38bdf8',
    },
  ];
  stepBarrageArrows(world, 0.05);
  assert.equal(world.barrageArrows.length, 1, 'blocked arrow stops while wallPierce arrow passes wall');
  assert.equal(world.barrageArrows[0].wallPierce, true);

  // Hero with wallPass dash (heroIdx 3 emerald_ghost Q skill) crosses a capsule wall cleanly
  const dashWorld = new SimulationWorld();
  dashWorld.startSolo({ heroIdx: 3, team: 0, aiEnabled: false });
  const ghost = dashWorld.getLocalMech();
  const wallStartY = wy - wallR - 26;
  ghost.x = wx;
  ghost.y = wallStartY;
  ghost.angle = Math.PI * 0.5;
  ghost.targetAngle = Math.PI * 0.5;
  assert.equal(dashWorld.requestSkill(ghost, 0, Math.PI * 0.5), true);
  for (let i = 0; i < 18; i++) dashWorld.simulate(1 / 60);
  assert.ok(ghost.y > wy + wallR, `wallPass dash should cross obstacle y=${wy} (landed y=${ghost.y})`);
  assert.ok(wallCenter.x > 0);
});

test('overlapping heroes separate without losing health', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalMech();
  const enemy = world.mechs.find((s) => s.team === 1);
  assert.ok(enemy);

  local.spawnProtect = 0;
  enemy.spawnProtect = 0;
  local.x = 1200;
  local.y = 1200;
  enemy.x = 1205;
  enemy.y = 1200;
  const localHp = local.hp;
  const enemyHp = enemy.hp;

  resolveMechCollision(world, local);
  assert.ok(Math.hypot(local.x - enemy.x, local.y - enemy.y) > 5, 'overlapping heroes should separate');
  assert.equal(local.hp, localHp);
  assert.equal(enemy.hp, enemyHp);
});

test('Fountains heal/cleanse allies, laser enemies, respawn heroes, and Turrets shield Base Crystals', () => {
  assert.equal(ARENA_FOUNTAINS.length, 2);
  assert.equal(ARENA_BASES.length, 2);
  assert.equal(ARENA_TURRETS.length, 18);

  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const local = world.getLocalMech();
  const blueFountain = ARENA_FOUNTAINS[0];
  const redFountain = ARENA_FOUNTAINS[1];

  respawnHumanMech(world, local);
  assert.ok(Math.hypot(local.x - blueFountain.x, local.y - blueFountain.y) <= blueFountain.r);

  // Inside ally Fountain: rapid healing and debuff cleanse
  local.x = blueFountain.x;
  local.y = blueFountain.y;
  local.hp = local.maxHp * 0.4;
  local.combatDelay = 3;
  local.voltStunTimer = 1.2;
  local.woundTimer = 1.5;
  const hpBeforeAlly = local.hp;
  stepStructuresAndNeutrals(world, 0.5);
  assert.equal(local.voltStunTimer, 0, 'ally Fountain cleanses slow/stun');
  assert.equal(local.woundTimer, 0, 'ally Fountain cleanses wound');
  assert.ok(local.hp - hpBeforeAlly >= (blueFountain.healRate || 95) * 0.42);

  // Inside enemy Fountain: laser damage
  local.x = redFountain.x;
  local.y = redFountain.y;
  local.hp = local.maxHp * 0.8;
  local.shieldTimer = 0;
  local.shieldCharges = 0;
  local.spawnProtectTimer = 0;
  const hpBeforeEnemy = local.hp;
  stepStructuresAndNeutrals(world, 0.5);
  assert.ok(local.hp < hpBeforeEnemy, 'enemy Fountain laser deals damage to intruders');

  // Scaled respawn time increases with elapsed match time
  assert.equal(getRespawnDelay(0), RESPAWN_CONFIG.baseSec);
  assert.ok(getRespawnDelay(95) > RESPAWN_CONFIG.baseSec);

  // A lone fang carrier cannot bypass the jade shield or gain attack power.
  const blueBase = getTeamBase(world, TEAM_BLUE);
  const blueTurret = getTeamTurret(world, TEAM_BLUE);
  assert.equal(isBaseShielded(world, TEAM_BLUE), true);
  const enemy = world.mechs.find((s) => s.team === 1);
  enemy.coreMod = 0;
  enemy.tyrantBuffTimer = 0;
  enemy.overlordBuffTimer = 0;

  const shieldedHit = damageStructure(world, blueBase, 100, enemy.id);
  enemy.overlordBuffTimer = 10;
  const overlordHit = damageStructure(world, blueBase, 100, enemy.id);
  assert.equal(overlordHit.dmg, shieldedHit.dmg);
  assert.equal(overlordHit.dmg, Math.round(100 * CORE_MODULES[0].dmgMult * MOBA_BUFF_CONFIG.baseShieldDr));

  Object.assign(enemy, { x: blueTurret.x + 150, y: blueTurret.y - 150 });
  const blueTurretWave = { alive: true, x: enemy.x, y: enemy.y, team: enemy.team };
  world.minions.push(blueTurretWave);
  assert.ok(damageStructure(world, blueTurret, 5000, enemy.id).destroyed);
  for (const role of ['inner', 'high']) {
    const tower = getTeamTurret(world, TEAM_BLUE);
    assert.equal(tower.role, role);
    assert.equal(isBaseShielded(world, TEAM_BLUE), true);
    Object.assign(enemy, { x: tower.x + 135, y: tower.y - 135 });
    Object.assign(blueTurretWave, { x: enemy.x, y: enemy.y });
    assert.ok(damageStructure(world, tower, 5000, enemy.id).destroyed);
  }
  assert.equal(getTeamTurret(world, TEAM_BLUE), null);
  assert.equal(isBaseShielded(world, TEAM_BLUE), false);
  damageStructure(world, blueBase, 5000, enemy.id);
  assert.equal(world.state, 'gameover');
  assert.equal(world.winnerTeam, TEAM_RED);
});

test('lane and jungle stay clear of free bonuses from time, walking or player deaths', () => {
  const world = new SimulationWorld();
  const pilot = world.startSolo({ heroIdx: 4, team: 0 });
  const rival = world.mechs.find(m => m.team !== pilot.team);
  const portals = world.portals.map(({ x, y }) => [x, y]);
  const minors = world.neutrals.filter(c => !c.isBoss);
  assert.deepEqual(minors.map(c => c.name).sort(), [
    '狌狌', '狌狌', '灌灌', '灌灌', '长右', '长右', '狸力', '狸力', '何罗鱼', '何罗鱼', '何罗鱼', '何罗鱼',
    '小灌灌', '小灌灌', '小灌灌', '小灌灌', '小狌狌', '小狌狌', '小狌狌', '小狌狌',
  ].sort());
  for (const c of minors) {
    assert.ok(c.alive && c.hp === c.maxHp);
    Object.assign(pilot, { x: c.x, y: c.y });
    tryPortal(world, pilot);
    assert.ok(!pilot.blueBuffTimer && !pilot.redBuffTimer && !c.dropTime);
  }
  assert.equal(pilot.powerLen, 5);
  Object.assign(rival, { spawnProtectTimer: 0, hp: 1, shieldTimer: 0 });
  damageMech(world, rival, 999, pilot.id);
  assert.ok(rival.dead);
  // Keep all ten seats occupied. Removing the roster makes the game
  // spawn live bots that can legitimately kill the camps or end the match.
  for (const m of world.mechs) Object.assign(m, { dead: true, respawnTimer: 180 });
  for (let n = 0; n < 1250; n++) world.simulate(.1);
  assert.ok(world.simTime >= 120);
  assert.equal(world.mechs.length, 10);
  assert.ok(world.mechs.every(m => m.dead));
  assert.ok(minors.every(c => c.alive && c.hp === c.maxHp));
  assert.deepEqual(world.portals.map(({ x, y }) => [x, y]), portals);
  assert.ok(world.neutrals.every(c => !c.dropTime));
  for (const key of ['energyOrbs', 'boostRings', 'meteorEvent']) assert.ok(!world[key]);
});

test('CORE_MODULES apply distinct HP, movement speed, and cooldown multipliers', () => {
  assert.equal(CORE_MODULES.length, 3);

  const wAssault = new SimulationWorld();
  wAssault.startSolo({ heroIdx: 4, team: 0, coreMod: 0, aiEnabled: false });
  const hAssault = wAssault.getLocalMech();

  const wAegis = new SimulationWorld();
  wAegis.startSolo({ heroIdx: 4, team: 0, coreMod: 1, aiEnabled: false });
  const hAegis = wAegis.getLocalMech();

  const wVelocity = new SimulationWorld();
  wVelocity.startSolo({ heroIdx: 4, team: 0, coreMod: 2, aiEnabled: false });
  const hVelocity = wVelocity.getLocalMech();

  assert.equal(hAssault.coreMod, 0);
  assert.equal(hAegis.coreMod, 1);
  assert.equal(hVelocity.coreMod, 2);
  assert.ok(hAegis.maxHp > hAssault.maxHp, 'Aegis core mod increases max HP');

  const spdAssault = computeMechSpeed(hAssault, MECH_BASE_SPEED);
  const spdVelocity = computeMechSpeed(hVelocity, MECH_BASE_SPEED);
  assert.ok(spdVelocity > spdAssault, 'Velocity core mod increases movement speed');

  activateHeroSkill(wAssault, hAssault, 0, 0);
  activateHeroSkill(wVelocity, hVelocity, 0, 0);
  assert.ok(hVelocity.skillCooldowns[0] < hAssault.skillCooldowns[0], 'Velocity core mod reduces skill cooldown');
});

test('dash skills produce dash motion, afterimages, castFlares, and skillBufferAims preserve buffered aim', () => {
  const dashHero = HERO_ROSTER.find((h) => h.skills?.some((s) => (s.dashDist || 0) > 0));
  assert.ok(dashHero, 'roster must have at least one hero with a dash skill');
  const dashSlot = dashHero.skills.findIndex((s) => (s.dashDist || 0) > 0);

  const world = new SimulationWorld();
  world.startSolo({ heroIdx: dashHero.idx, team: 0, aiEnabled: false });
  const local = world.getLocalMech();
  local.x = 1400;
  local.y = 1200;

  const fired = world.requestSkill(local, dashSlot, 0.25);
  assert.equal(fired, true);
  assert.ok(local.dashTimer > 0, 'casting dash skill starts dashTimer');
  assert.ok(world.castFlares.length >= 1, 'casting skill spawns castFlare');

  for (let i = 0; i < 6; i++) world.simulate(1 / 60);
  assert.ok(local.x > 1420, 'dash moves unit along aimed direction');
  assert.ok(world.afterimages.length >= 1, 'dash generates afterimages');

  // Test buffered input aimAngle preservation on frost hero Q (slot 0)
  const bufWorld = new SimulationWorld();
  bufWorld.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  const caster = bufWorld.getLocalMech();
  caster.skillCooldowns[0] = 0.08;
  assert.ok(0.08 <= CONTROL_TUNING.phaseBuffer);

  const immediate = bufWorld.requestSkill(caster, 0, 1.23);
  assert.equal(immediate, false);
  assert.ok(caster.skillBuffers[0] > 0);
  assert.equal(caster.skillBufferAims[0], 1.23);

  for (let i = 0; i < 8; i++) bufWorld.simulate(1 / 60);
  assert.ok(caster.skillCooldowns[0] > 2, 'buffered skill should automatically cast when CD finishes');
  assert.equal(caster.skillBufferAims[0], null, 'skillBufferAims should clear after consumption');
  const stream = bufWorld.streams.find(s => s.owner === caster.id);
  assert.ok(stream, 'the buffered dragon current should open as soon as it is ready');
  assert.ok(Math.abs(Math.atan2(stream.dy, stream.dx) - 1.23) < 1e-6);
  assert.ok(stream.y2 > stream.y1, 'the wave front travels in the buffered direction');
});

test('InputController Q/E/F hold-to-aim, Esc cancel, and cursor-aimed left click work cleanly', () => {
  const windowMock = createFakeElement();
  const docMock = createFakeElement();
  const canvas = createFakeElement();
  const joyPad = createFakeElement();
  const qBtn = createFakeElement();
  const eBtn = createFakeElement();
  const fBtn = createFakeElement();
  const atkBtn = createFakeElement();

  const hadWin = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const hadDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevWin = hadWin ? Object.getOwnPropertyDescriptor(globalThis, 'window') : null;
  const prevDoc = hadDoc ? Object.getOwnPropertyDescriptor(globalThis, 'document') : null;
  globalThis.window = windowMock;
  globalThis.document = docMock;

  const skillLogs = [];
  const aimPreviewLogs = [];
  const attackTaps = [];
  let cancelCount = 0;
  const localHero = {
    x: 1500,
    y: 1200,
    angle: 0,
    skillCooldowns: [0, 0, 0],
    heroSkills: HERO_ROSTER[4].skills,
  };

  let ctrl = null;
  try {
    ctrl = new InputController({
      canvas,
      joyPad,
      skillButtons: [qBtn, eBtn, fBtn],
      attackButton: atkBtn,
      getState: () => 'playing',
      getLocalMech: () => localHero,
      getCamera: () => ({ camX: 1500, camY: 1200, camZoom: 1 }),
      getSkillAimSpec: (slot) => getSkillAimSpec(localHero, slot),
      onSkillAim: (ev) => aimPreviewLogs.push(ev),
      onSkill: (slot, ang) => skillLogs.push({ slot, ang }),
      onCancelSkill: () => { cancelCount++; },
      onAttackTap: (ang) => attackTaps.push(ang),
    });

    // Move mouse right of hero screen center -> pointer aim angle ~0 rad
    canvas.dispatch('pointermove', { pointerType: 'mouse', clientX: 1200, clientY: 450 });

    // Hold Q enters aim preview without firing immediately
    windowMock.dispatch('keydown', { key: 'q', code: 'KeyQ', repeat: false });
    assert.equal(skillLogs.length, 0);
    assert.equal(aimPreviewLogs.length, 1);
    assert.equal(aimPreviewLogs[0].slot, 0);
    assert.equal(qBtn.classList.contains('aiming'), true);

    // Release Q fires skill with aimed angle
    windowMock.dispatch('keyup', { key: 'q', code: 'KeyQ' });
    assert.equal(qBtn.classList.contains('aiming'), false);
    assert.equal(skillLogs.length, 1);
    assert.equal(skillLogs[0].slot, 0);
    assert.ok(Number.isFinite(skillLogs[0].ang));

    // Hold Q again then Esc cancels without firing on release
    windowMock.dispatch('keydown', { key: 'q', code: 'KeyQ', repeat: false });
    assert.equal(qBtn.classList.contains('aiming'), true);
    windowMock.dispatch('keydown', { key: 'Escape', code: 'Escape', repeat: false });
    assert.equal(cancelCount, 1);
    assert.equal(qBtn.classList.contains('aiming'), false);
    windowMock.dispatch('keyup', { key: 'q', code: 'KeyQ' });
    assert.equal(skillLogs.length, 1, 'cancelled Q hold must not fire on keyup');

    // Mouse click on canvas passes cursor world angle to onAttackTap
    canvas.dispatch('pointerdown', {
      pointerType: 'mouse',
      button: 0,
      pointerId: 1,
      clientX: 1200,
      clientY: 450,
    });
    assert.equal(attackTaps.length, 1);
    assert.ok(Number.isFinite(attackTaps[0]) && Math.abs(attackTaps[0]) < 0.15);
  } finally {
    ctrl?.destroy();
    if (hadWin && prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else delete globalThis.window;
    if (hadDoc && prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
  }
});

test('renderBattlePoster renders Kunlun battle record with core module and clean text', () => {
  const texts = [], inks = new Map();
  const createCanvas = (w, h) => ({
    width: w,
    height: h,
    getContext: () => ({
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      beginPath: () => {},
      closePath: () => {},
      arc: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      rect: () => {},
      fill: () => {},
      stroke: () => {},
      fillRect: () => {},
      strokeRect: () => {},
      setLineDash: () => {},
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillText(txt) { texts.push(String(txt)); inks.set(txt, this.fillStyle); },
    }),
  });

  const canvas = renderBattlePoster(
    {
      victory: true,
      heroIdx: 4,
      coreMod: 1,
      playerName: '测试指挥官',
      blueKills: 20,
      redKills: 12,
      kills: 7,
      deaths: 1,
      assists: 5,
      damageDealt: 1850,
      healingDone: 320,
      maxLen: 88,
      maxCombo: 4,
      durationSec: 185,
      multiplayer: true,
      remainingJadeHp: 428, highContrast: true,
      players: [
        { team: 1, heroIdx: 6, name: '另一方', kills: 3, deaths: 3, assists: 1, damageDealt: 1140, maxLen: 68 },
        { team: 0, heroIdx: 4, name: '测试指挥官', kills: 7, deaths: 1, assists: 5, damageDealt: 1850, healingDone: 1234, allyHealing: 413, coreMod: 1,
          siegeDamage: 157, mitigatedDamage: 309, bossClaims: 2, maxLen: 97, length: 88, isSelf: true, mvpBadge: 'MVP' },
      ],
    },
    { createCanvas }
  );

  assert.ok(canvas, 'renderBattlePoster should return a canvas');
  assert.ok(canvas.height < canvas.width);
  assert.ok(texts.includes('玩家战绩 · 2 人'));
  assert.equal(inks.get('敌方'), CONTRAST_ENEMY.color);
  assert.notEqual(inks.get('我'), CONTRAST_ENEMY.color);
  assert.ok(texts.some(s => s.includes('磐石') && /助疗 413.*攻城 157.*抵挡 309.*首领 2/.test(s)));
  assert.ok(texts.some(s => s.startsWith('K/D/A ') && s.includes('抵挡 309')));
  assert.ok(texts.includes('治疗') && texts.includes('1234'));
  assert.ok(texts.indexOf('我') >= 0 && texts.indexOf('我') < texts.indexOf('敌方'));
  assert.ok(texts.includes('我方  20') && texts.includes('12  敌方'));
  assert.ok(texts.includes('我方斩断敌方木禾  ·  我方木禾剩 428 点'));
  renderBattlePoster({ difficulty: 'expert', victory: true, usedAI: true }, { createCanvas });
  assert.ok(texts.some(label => label.startsWith('强敌  ·  ') && label.endsWith('含 AI 托管')));
  const joined = texts.join('\n');
  assert.equal(joined.includes('昆仑对战'), true);
  assert.equal(joined.includes('磐石灵印'), true);
  assert.equal(joined.includes('本局 12 级'), true);
  assert.equal(joined.includes('角斗场'), false);
  assert.equal(/\d+节/.test(joined), false);
});

test('wild hunts reward the killer at range exactly once, with no errand or residual item', () => {
  const world = new SimulationWorld();
  const pilot = world.startSolo({ heroIdx: 4, team: TEAM_RED });
  const ally = world.mechs.find(m => m.team === pilot.team && m.kind === 'bot');
  const rival = world.mechs.find(m => m.team !== pilot.team);
  const [camp, other] = world.neutrals.filter(c => c.kind === 'red_buff');
  Object.assign(pilot, { x: camp.x - 385, y: camp.y });
  Object.assign(rival, { x: camp.x, y: camp.y });
  const normal = computeMechSpeed(pilot, 200);
  damageNeutral(world, camp, 10, pilot.id);
  assert.ok(camp.alive && !pilot.redBuffTimer);
  assert.equal(leaveCampToAlly(camp, ally), true);
  assert.equal(leaveCampToAlly(camp, rival), false);
  assert.equal(leaveCampToAlly(camp, pilot), false);
  const power = pilot.powerLen;
  damageNeutral(world, camp, 1000, pilot.id);
  damageNeutral(world, camp, 1000, pilot.id);
  assert.equal(pilot.powerLen, power + 4);
  assert.equal(pilot.redBuffTimer, WILD_BLESSING_SECONDS);
  assert.equal(computeMechSpeed(pilot, 200), normal * MOBA_BUFF_CONFIG.strideSpeedMult);
  assert.equal(camp.dropTime, 0);
  assert.equal(pilot.x, camp.x - 385);
  assert.ok(!ally.redBuffTimer && !rival.redBuffTimer);
  respawnHumanMech(world, pilot);
  assert.equal(pilot.redBuffTimer, 0);
  damageNeutral(world, other, 20, pilot.id);
  damageNeutral(world, other, 1000, rival.id);
  assert.equal(rival.redBuffTimer, WILD_BLESSING_SECONDS);
  assert.equal(other.dropTime, 0);
  for (let n = 0; n < 365; n++) stepStructuresAndNeutrals(world, .1);
  assert.ok(camp.alive && camp.hp === camp.maxHp && !camp.dropTime && camp.hunterTeam == null);
});

test('AI seeks a reachable fang, ignores expired and distant drops and escorts soldiers while carrying it', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: true });
  const fang = { x: 1200, y: 1020, kind: 'overlord', isBoss: true, dropTime: 6, alive: false };
  const choose = (attrs = {}) => world.ai.decide({
    worldW: WORLD_W, worldH: WORLD_H, head: { x: 1200, y: 1200 },
    angle: 0, team: 0, heroIdx: 4, ownSkill: 'frost',
    hp: 170, maxHp: 170, skillCooldowns: [7, 10, 18],
    mechs: [], neutrals: [fang], structures: world.structures, ...attrs,
  }).target;
  assert.equal(choose().kind, 'drop');
  assert.equal(choose().x, fang.x);
  assert.notEqual(choose({ head: { x: 2650, y: 2270 } })?.kind, 'drop');
  fang.dropTime = .2;
  assert.notEqual(choose()?.kind, 'drop');
  fang.dropTime = 0;
  const soldier = { alive: true, x: 510, y: 300, lane: 'top', team: 0, ranged: true };
  const target = choose({ overlordBuffTimer: 30, minions: [soldier] });
  assert.equal(target.kind, 'escort');
  assert.equal(target.x, soldier.x);
});

test('network round trip preserves a contested fang and high-bit boss timers, rejecting impossible drops', () => {
  const hostWorld = new SimulationWorld();
  hostWorld.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 0,
  });
  const hostMech = hostWorld.getHumanMech(0);
  hostMech.tyrantBuffTimer = 4.2;
  const camp = hostWorld.neutrals.find(c => c.kind === 'overlord');
  Object.assign(camp, { alive: true, hp: camp.maxHp });
  damageNeutral(hostWorld, camp, 9999, hostMech.id);
  camp.dropTime = 9.15;
  const ctx = prepareBroadcastContext(hostWorld, { includeSlow: true });
  const snap = encodeWorldSnapshot(hostWorld, { includeSlow: true, slowSeq: 3, sharedCtx: ctx }, 1);
  const bin = encodeStateBin(
    {
      meta: { round: 1, tick: 15, simTime: 500, paused: false, inputEpoch: 0 },
      wins: [0, 0],
      world: snap,
    },
    { includeSlow: true, slowSeq: 3 }
  );
  const decoded = decodeStateBin(bin);
  assert.ok(validWorld(decoded?.world));
  const nu = [...decoded.world.nu];
  assert.equal(validWorld({ ...decoded.world, nu: nu.slice(1) }), false);
  assert.equal(validWorld({ ...decoded.world, nu: nu.concat([0, 0, 0, 1]) }), false);
  for (let i = 0; i < hostWorld.neutrals.length; i++) {
    if (hostWorld.neutrals[i] === camp) continue;
    const invalid = nu.slice();
    invalid[i * 4 + 3] = 4;
    assert.equal(validWorld({ ...decoded.world, nu: invalid }), false);
  }
  nu[hostWorld.neutrals.indexOf(camp) * 4 + 3] = 2 + FANG_DROP_SECONDS * 10;
  assert.equal(validWorld({ ...decoded.world, nu }), false);
  assert.equal(decodeStateBin(encodeStateBin({ ...decoded, world: { ...decoded.world, nu } }, { includeSlow: true })), null);

  const guestWorld = new SimulationWorld();
  guestWorld.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 1,
  });
  const sync = new GuestSyncState();
  sync.applyWorldToSimulation(guestWorld, decoded.world, { localId: 1 });

  const guestViewHost = guestWorld.getHumanMech(0);
  assert.ok(Math.abs(guestViewHost.tyrantBuffTimer - 4.2) < 0.25);
  assert.ok(!guestViewHost.overlordBuffTimer);
  const copy = guestWorld.neutrals.find(c => c.id === camp.id);
  assert.equal(copy.alive, false);
  assert.equal(copy.dropTime, 9.2);

  const guest = hostWorld.getHumanMech(1);
  const labels = () => guestWorld.popups.filter(p => /灌灌|狌狌/.test(p.text)).map(p => p.text);
  const send = () => {
    const next = encodeWorldSnapshot(hostWorld, { includeSlow: true }, 1);
    sync.applyWorldToSimulation(guestWorld, next, { localId: 1 });
    sync.applyWorldToSimulation(guestWorld, next, { localId: 1 });
    sync.applyWorldToSimulation(guestWorld, { ...next }, { localId: 1 });
  };
  Object.assign(guest, { x: camp.x, y: camp.y, spawnProtectTimer: 0 });
  stepStructuresAndNeutrals(hostWorld, .01);
  send();
  assert.equal(copy.dropTime, 0);
  assert.equal(guestWorld.getLocalMech().overlordBuffTimer, FANG_SECONDS);
  for (const kind of ['blue_buff', 'red_buff']) {
    const target = hostWorld.neutrals.find(c => c.kind === kind);
    damageNeutral(hostWorld, target, 9999, guest.id);
    send();
    assert.equal(target.dropTime, 0);
  }
  assert.equal(guestWorld.getLocalMech().blueBuffTimer, WILD_BLESSING_SECONDS);
  assert.equal(guestWorld.getLocalMech().redBuffTimer, WILD_BLESSING_SECONDS);
  assert.deepEqual(labels(), ['灌灌 · 回气', '狌狌 · 疾行']);
  sync.reset();
  sync.applyWorldToSimulation(guestWorld, encodeWorldSnapshot(hostWorld, { includeSlow: true }, 1));
  assert.equal(labels().length, 2, 'a reconnect restores the blessing silently');
});

test('drawBanner clears compact mobile topBarClearance cleanly', () => {
  const fillCalls = [];
  const fakeCtx = {
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arcTo: () => {},
    quadraticCurveTo: () => {},
    measureText: () => ({ width: 160 }),
    fill: () => {},
    stroke: () => {},
    fillText: (_txt, _x, y) => { fillCalls.push(y); },
  };
  drawBanner(fakeCtx, { text: '测试公告', life: 1.5, maxLife: 2.6, color: '#38bdf8' }, 132);
  assert.equal(fillCalls.length, 1);
  // A standalone full-width renderer still clears the floating toolbar.
  assert.ok(fillCalls[0] >= 160, `banner text center y (${fillCalls[0]}) must clear topBarClearance=132 (>= 160)`);
  // In a measured score slot, the alert stays entirely in its 22px row.
  drawBanner(fakeCtx, { text: '测试公告', life: 1.5, maxLife: 2.6 }, 46, 166);
  assert.equal(fillCalls[1], 57);
});

test('MOBA neutral buffs and Tyrant/Overlord bosses grant distinct team/hero combat bonuses', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: TEAM_BLUE, aiEnabled: false });
  const local = world.getLocalMech();
  const ally = world.mechs.find((s) => s.team === TEAM_BLUE && s !== local);
  const enemy = world.mechs.find((s) => s.team === TEAM_RED);
  assert.equal(ARENA_NEUTRAL_CAMPS.length, 14);

  const blueCamp = world.neutrals.find(c => c.kind === 'blue_buff');
  Object.assign(local, { x: blueCamp.x - 270, y: blueCamp.y, hp: 70, combatDelay: 3,
    skillCooldowns: [1, 10, 20], voltStunTimer: 1, woundTimer: 1 });
  damageNeutral(world, blueCamp, 5000, local.id);
  assert.equal(blueCamp.dropTime, 0);
  assert.equal(local.blueBuffTimer, WILD_BLESSING_SECONDS);
  assert.deepEqual(local.skillCooldowns, [0, 8.5, 18.5]);
  assert.ok(!local.woundTimer && !local.voltStunTimer);
  stepMechSkillTimers(world, local, .5);
  assert.equal(local.hp, 70 + HP_PER_LEVEL + MOBA_BUFF_CONFIG.wingRegen * .5);
  const cd = local.skillCooldowns[1];
  world.simulate(.1);
  assert.ok(Math.abs(cd - local.skillCooldowns[1] - .1 * MOBA_BUFF_CONFIG.wingCdRateMult) < .001);
  local.frenzyTimer = 2;
  const stacked = local.skillCooldowns[1];
  world.simulate(.1);
  assert.ok(stacked - local.skillCooldowns[1] <= .1 * MOBA_BUFF_CONFIG.maxCdRate + .001);
  assert.ok(!enemy.blueBuffTimer && !ally.blueBuffTimer);

  // Zhulong grants team-wide damage, speed and experience immediately.
  const tyrant = world.neutrals.find((n) => n.kind === 'tyrant');
  tyrant.alive = true;
  tyrant.hp = tyrant.maxHp;
  const spdBeforeTyrant = computeMechSpeed(ally, MECH_BASE_SPEED);
  const lenBeforeTyrant = getMechLength(ally);
  damageNeutral(world, tyrant, 5000, local.id);
  assert.ok(local.tyrantBuffTimer >= 30 && ally.tyrantBuffTimer >= 30);
  assert.ok(computeMechSpeed(ally, MECH_BASE_SPEED) > spdBeforeTyrant);
  assert.ok(getMechLength(ally) > lenBeforeTyrant);

  // Qiongqi heals and grants team experience even if the opposition takes the fang.
  const overlord = world.neutrals.find((n) => n.kind === 'overlord');
  overlord.alive = true;
  overlord.hp = overlord.maxHp;
  const lenBeforeOverlord = getMechLength(ally);
  ally.hp -= 45;
  const missing = ally.maxHp - ally.hp;
  damageNeutral(world, overlord, 5000, local.id);
  assert.equal(ally.maxHp - ally.hp, missing - 35);
  assert.equal(overlord.dropTime, FANG_DROP_SECONDS);
  assert.ok(!local.overlordBuffTimer && !ally.overlordBuffTimer);
  assert.ok(getMechLength(ally) > lenBeforeOverlord);
});

test('MOBA AI defends threatened Base first and routes around capsule walls', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: TEAM_BLUE, aiEnabled: true });
  const local = world.getLocalMech();
  const blueBase = getTeamBase(world, TEAM_BLUE);
  const invader = world.mechs.find((s) => s.team === TEAM_RED);
  assert.ok(blueBase && invader);

  // Two nearby defenders can answer this one attacker without pulling a third from midfield.
  invader.x = blueBase.x + 120;
  invader.y = blueBase.y - 110;
  invader.dead = false;
  blueBase.underAttackCd = 7.0;
  local.x = WORLD_W / 2 - 200;
  local.y = WORLD_H / 2 + 200;
  local.hp = local.maxHp;
  const nearby = world.mechs.filter(m => m.team === TEAM_BLUE && m !== local);
  const defending = m => world.ai.decideForMech(world, m).target.kind === 'defend_base';
  assert.equal(nearby.filter(defending).length, 2);
  assert.equal(defending(local), false);
  for (const ally of nearby) ally.dead = true;
  const defPlan = world.ai.decideForMech(world, local, { recomputeSteer: true });
  assert.equal(defPlan.target.kind, 'defend_base');
  assert.equal(defPlan.target.x, invader.x);
  assert.equal(defPlan.target.y, invader.y);
  assert.equal(defPlan.reason, '拦截来敌');

  // Capsule wall directly between hero and target induces non-blocked detour steer
  const wall = ARENA_OBSTACLES[0];
  const mx = ((wall.x1 ?? wall.x) + (wall.x2 ?? wall.x)) * 0.5;
  const my = ((wall.y1 ?? wall.y) + (wall.y2 ?? wall.y)) * 0.5;
  const detour = world.ai._findWallDetour(mx - 120, my, mx + 120, my, WORLD_W, WORLD_H, false);
  assert.equal(detour.blockedByWall, true);
  assert.ok(Math.abs(detour.angle) > 0.12, 'AI detour steers around blocking capsule wall');
});

test('multiplayer binary codec round-trips Base/Turret HPs, neutral camps, and dead respawn timers', () => {
  const hostWorld = new SimulationWorld();
  hostWorld.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: TEAM_BLUE },
      { id: 1, name: 'Guest', heroIdx: 1, team: TEAM_RED },
    ],
    localPlayerId: 0,
  });
  const guestHostMech = hostWorld.getHumanMech(1);
  guestHostMech.dead = true;
  guestHostMech.hp = 0;
  guestHostMech.respawnTimer = 6.4;

  const redBase = getTeamBase(hostWorld, TEAM_RED);
  redBase.hp = 1350;
  const blueCamp = hostWorld.neutrals.find((n) => n.kind === 'blue_buff');
  blueCamp.hp = 180;
  blueCamp.aoeWindup = 0.7;

  const ctx = prepareBroadcastContext(hostWorld, { includeSlow: true });
  const snap = encodeWorldSnapshot(hostWorld, { includeSlow: true, slowSeq: 4, sharedCtx: ctx }, 1);
  const bin = encodeStateBin(
    {
      meta: { round: 1, tick: 20, simTime: 800, paused: false, inputEpoch: 0 },
      wins: [0, 0],
      world: snap,
    },
    { includeSlow: true, slowSeq: 4 }
  );
  const decoded = decodeStateBin(bin);
  assert.equal(decoded.world.stH.length, ARENA_BASES.length + ARENA_TURRETS.length);
  assert.equal(decoded.world.nu.length, ARENA_WILDLIFE.length * 4);
  assert.equal(decoded.world.r.dead, true);
  assert.ok(Math.abs(decoded.world.r.rt - 6.4) < 0.25);

  const guestWorld = new SimulationWorld();
  guestWorld.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: TEAM_BLUE },
      { id: 1, name: 'Guest', heroIdx: 1, team: TEAM_RED },
    ],
    localPlayerId: 1,
  });
  const sync = new GuestSyncState();
  const me = sync.applyWorldToSimulation(guestWorld, decoded.world, { localId: 1 });
  assert.equal(me.dead, true);
  assert.ok(Math.abs(me.respawnTimer - 6.4) < 0.25);
  assert.equal(getTeamBase(guestWorld, TEAM_RED).hp, 1350);
  const guestBlueCamp = guestWorld.neutrals.find((n) => n.kind === 'blue_buff');
  assert.equal(guestBlueCamp.hp, 180);
  assert.ok(Math.abs(guestBlueCamp.aoeWindup - 0.7) < 0.15);
});
