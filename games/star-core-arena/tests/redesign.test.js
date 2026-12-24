import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ARENA_BASES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_OBSTACLES,
  ARENA_TURRETS,
  CONTROL_TUNING,
  CORE_MODULES,
  ENERGY_ORB_CONFIG,
  HEAD_R,
  HERO_ROSTER,
  MECHA_AMBIENT_PICKUP_KINDS,
  MECHA_PICKUP_TYPES,
  MOBA_BUFF_CONFIG,
  RESPAWN_CONFIG,
  SKILL_CONFIG,
  MECH_BASE_SPEED,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../js/core/constants.js';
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
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { collectWorldPickups } from '../js/engine/hazards.js';
import { spawnDeathOrbs } from '../js/engine/arena-events.js';
import {
  activateHeroSkill,
  getSkillAimSpec,
  stepMechSkillTimers,
} from '../js/engine/skills.js';
import { decodeStateBin, encodeStateBin } from '../js/net/codec.js';
import {
  GuestSyncState,
  encodeWorldSnapshot,
  prepareBroadcastContext,
} from '../js/net/sync.js';
import { drawBanner } from '../js/render/overlay.js';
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
    'games/star-core-arena/index.html',
    'games/star-core-arena/manifest.webmanifest',
    'games/star-core-arena/README.md',
    'games/star-core-arena/css/tokens.css',
    'games/star-core-arena/css/layout.css',
    'games/star-core-arena/css/hud.css',
    'games/star-core-arena/css/lobby.css',
    'games/star-core-arena/css/multiplayer.css',
    'games/star-core-arena/js/core/config.js',
    'games/star-core-arena/js/core/heroes.js',
    'games/star-core-arena/js/core/skills-data.js',
    'games/star-core-arena/js/engine/objectives.js',
    'games/star-core-arena/js/platform/career.js',
    'games/star-core-arena/js/platform/poster.js',
    'games/star-core-arena/js/ui/lobby.js',
    'games/star-core-arena/js/ui/hud.js',
    'games/star-core-arena/js/ui/career-modal.js',
    'games/star-core-arena/js/net/room-view.js',
    'games/star-core-arena/js/net/events.js',
    'games/star-core-arena/js/render/arena.js',
    'games/star-core-arena/js/render/entities.js',
    'games/star-core-arena/js/render/effects.js',
    'games/star-core-arena/js/render/overlay.js',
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

test('Square 2800x2800 capsule walls are 180-deg symmetrical and filter normal vs wallPierce/wallPass actions', () => {
  assert.equal(WORLD_W, 2800);
  assert.equal(WORLD_H, 2800);
  assert.equal(ARENA_OBSTACLES.length, 14);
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

test('crash damage is zeroed and overlapping heroes separate softly', () => {
  assert.equal(SKILL_CONFIG.wallCrashDmg, 0);
  assert.equal(SKILL_CONFIG.bodyCrashDmg, 0);
  assert.equal(SKILL_CONFIG.headCrashDmg, 0);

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
  assert.equal(ARENA_TURRETS.length, 2);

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

  // Turret shields Base Crystal (0.60x normal vs 0.80x Overlord) and destroying Base ends game
  const blueBase = getTeamBase(world, TEAM_BLUE);
  const blueTurret = getTeamTurret(world, TEAM_BLUE);
  assert.equal(isBaseShielded(world, TEAM_BLUE), true);
  const enemy = world.mechs.find((s) => s.team === 1);
  enemy.coreMod = 0;
  enemy.overdriveTimer = 0;
  enemy.tyrantBuffTimer = 0;
  enemy.overlordBuffTimer = 0;

  const shieldedHit = damageStructure(world, blueBase, 100, enemy.id);
  enemy.overlordBuffTimer = 10;
  const overlordHit = damageStructure(world, blueBase, 100, enemy.id);
  assert.ok(overlordHit.dmg > shieldedHit.dmg, 'Overlord siege buff punches harder through Base shield');

  damageStructure(world, blueTurret, 5000, enemy.id);
  assert.equal(isBaseShielded(world, TEAM_BLUE), false);
  damageStructure(world, blueBase, 5000, enemy.id);
  assert.equal(world.state, 'gameover');
  assert.equal(world.winnerTeam, TEAM_RED);
});

test('energyOrbs spawn clear of obstacles, grant star energy/heal/CD refund, and drop on death', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });
  assert.ok(world.energyOrbs.length >= 1, 'initial ambient energyOrbs should spawn');

  for (const orb of world.energyOrbs) {
    for (const obs of ARENA_OBSTACLES) {
      assert.ok(Math.hypot(orb.x - obs.x, orb.y - obs.y) > obs.r, 'ambient orb must not overlap obstacle');
    }
  }

  const local = world.getLocalMech();
  const targetOrb = world.energyOrbs[0];
  const initialCount = world.energyOrbs.length;
  local.x = targetOrb.x;
  local.y = targetOrb.y;
  local.hp = Math.max(10, local.maxHp - 30);
  local.skillCooldowns = [5, 5, 10];
  const lenBefore = getMechLength(local);
  const hpBefore = local.hp;

  collectWorldPickups(world, local);
  assert.equal(world.energyOrbs.length, initialCount - 1);
  assert.ok(getMechLength(local) > lenBefore, 'orb pickup adds star energy');
  assert.ok(local.hp > hpBefore, 'orb pickup restores HP');
  assert.ok(local.skillCooldowns[0] < 5, 'orb pickup refunds skill cooldown');

  const countBeforeDrop = world.energyOrbs.length;
  spawnDeathOrbs(world, 1200, 1200);
  assert.equal(world.energyOrbs.length, countBeforeDrop + (ENERGY_ORB_CONFIG.dropCount || 3));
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
  const aimArrow = bufWorld.barrageArrows.find((a) => a.owner === caster.id);
  assert.ok(aimArrow, 'frost Q volley should spawn after buffered trigger');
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
  const texts = [];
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
      fillText: (txt) => { texts.push(String(txt)); },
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
      players: [
        { team: 1, heroIdx: 6, name: '另一方', kills: 3, deaths: 3, assists: 1, damageDealt: 1140, maxLen: 68 },
        { team: 0, heroIdx: 4, name: '测试指挥官', kills: 7, deaths: 1, assists: 5, damageDealt: 1850, maxLen: 88, isSelf: true, mvpBadge: 'MVP' },
      ],
    },
    { createCanvas }
  );

  assert.ok(canvas, 'renderBattlePoster should return a canvas');
  assert.ok(canvas.height < canvas.width);
  assert.ok(texts.includes('玩家战绩 · 2 人'));
  assert.ok(texts.indexOf('我') >= 0 && texts.indexOf('我') < texts.indexOf('敌方'));
  assert.ok(texts.includes('我方  20') && texts.includes('12  敌方'));
  const joined = texts.join('\n');
  assert.equal(joined.includes('昆仑对战'), true);
  assert.equal(joined.includes('磐石灵印'), true);
  assert.equal(joined.includes('峰值灵力'), true);
  assert.equal(joined.includes('角斗场'), false);
  assert.equal(/\d+节/.test(joined), false);
});

test('mecha field supplies spawn all 4 balanced types and apply distinct tactical combat effects', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: false });

  const ambientKinds = new Set(world.energyOrbs.filter((o) => !o.isDrop).map((o) => o.kind));
  for (const kind of MECHA_AMBIENT_PICKUP_KINDS) {
    assert.equal(ambientKinds.has(kind), true, `initial arena spawns must include "${kind}" supply pod`);
  }

  const local = world.getLocalMech();
  const enemy = world.mechs.find((s) => s.team === 1);
  assert.ok(enemy);

  const placeAndPickup = (orbOverrides) => {
    const spec = MECHA_PICKUP_TYPES[orbOverrides.kind];
    world.energyOrbs = [{
      x: local.x,
      y: local.y,
      r: 34,
      kind: orbOverrides.kind,
      value: spec.value,
      healHp: spec.healHp,
      cdRefund: spec.cdRefund,
      color: spec.color,
      accent: spec.accent,
      isDrop: Boolean(spec.isDrop),
      life: spec.isDrop ? 18 : 999,
      maxLife: spec.isDrop ? 18 : 999,
      ...orbOverrides,
    }];
    collectWorldPickups(world, local);
  };

  // 1) repair: cleanses stun & heavy wound BEFORE applying full >= 35 HP repair
  local.voltStunTimer = 1.6;
  local.woundTimer = 2.4;
  local.hp = local.maxHp - 60;
  const hpBeforeRepair = local.hp;
  placeAndPickup({ kind: 'repair' });
  assert.equal(local.voltStunTimer, 0, 'repair kit should cleanse slow/stun');
  assert.equal(local.woundTimer, 0, 'repair kit should cleanse heavy wound before heal');
  assert.ok(local.hp - hpBeforeRepair >= 35, 'repair kit should apply full unreduced heal');

  // 2) overdrive: boosts damage in damageMech, speeds up basic attack CD, and charges combo
  enemy.shieldTimer = 0;
  enemy.shieldCharges = 0;
  enemy.spawnProtectTimer = 0;
  enemy.hp = enemy.maxHp;
  const baseHit = damageMech(world, enemy, 20, local.id, 'base', { ignoreBurstCap: true, ignoreCoreMod: true });
  local.attackCd = 0;
  local.attackCombo = 0;
  assert.equal(performBasicAttack(world, local, 0), true);
  const baseAttackCd = local.attackCd;

  local.attackCombo = 0;
  placeAndPickup({ kind: 'overdrive' });
  assert.ok(local.overdriveTimer >= 5.5, 'overdrive supply activates overdriveTimer');
  assert.ok(local.attackCombo >= 1, 'overdrive primes combo stack');

  enemy.hp = enemy.maxHp;
  const odHit = damageMech(world, enemy, 20, local.id, 'od', { ignoreBurstCap: true, ignoreCoreMod: true });
  assert.ok(odHit.dmg > baseHit.dmg, `overdrive damage (${odHit.dmg}) must exceed baseline (${baseHit.dmg})`);

  local.attackCd = 0;
  assert.equal(performBasicAttack(world, local, 0), true);
  assert.ok(local.attackCd < baseAttackCd, `overdrive attackCd (${local.attackCd}) must be shorter than baseline (${baseAttackCd})`);

  // 3) shield: grants deflector barrier that blocks next hit
  local.overdriveTimer = 0;
  local.shieldTimer = 0;
  local.shieldCharges = 0;
  placeAndPickup({ kind: 'shield' });
  assert.ok(local.shieldTimer >= 3.5 && local.shieldCharges >= 1, 'shield cell activates barrier and charge');
  const blocked = damageMech(world, local, 40, enemy.id, 'test');
  assert.equal(blocked.blocked, true, 'shield cell barrier blocks incoming hit');

  // 4) coolant: refunds CD immediately and speeds up cooldown tick rate in world.step
  local.shieldTimer = 0;
  local.skillCooldowns = [6, 8, 12];
  local.recoverCd = 10;
  placeAndPickup({ kind: 'coolant' });
  assert.ok(local.skillCooldowns[0] <= 3.6, 'coolant immediately refunds >= 2.4s skill CD');
  assert.ok(local.recoverCd <= 7.6, 'coolant immediately refunds >= 2.4s recover CD');
  assert.ok(local.coolantTimer >= 4.5, 'coolant activates coolantTimer');
  const cdBeforeStep = local.skillCooldowns[0];
  world.simulate(0.5);
  assert.ok(cdBeforeStep - local.skillCooldowns[0] > 0.62, 'coolant accelerates cooldown tick rate beyond 1.25x');

  // 5) salvage: spawns tagged wreckage orbs and extends active overdrive/coolant durations
  world.energyOrbs = [];
  spawnDeathOrbs(world, 1200, 1200);
  assert.equal(world.energyOrbs.length, ENERGY_ORB_CONFIG.dropCount || 3);
  assert.ok(world.energyOrbs.every((o) => o.kind === 'salvage' && o.isDrop === true));

  local.overdriveTimer = 2.0;
  local.coolantTimer = 2.0;
  const lenBeforeSalvage = getMechLength(local);
  placeAndPickup({ kind: 'salvage', isDrop: true });
  assert.ok(getMechLength(local) > lenBeforeSalvage, 'salvage grants star energy');
  assert.ok(local.overdriveTimer >= 3.2 && local.coolantTimer >= 3.2, 'salvage extends active buff timers');
});

test('AI prioritizes repair supply at critical HP and coolant supply on heavy cooldowns', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: 0, aiEnabled: true });

  const orbs = [
    { x: 1020, y: 1200, kind: 'overdrive', r: 34, isDrop: false },
    { x: 1200, y: 1020, kind: 'repair', r: 34, isDrop: false },
    { x: 1380, y: 1200, kind: 'coolant', r: 34, isDrop: false },
  ];

  const criticalPlan = world.ai.decide({
    worldW: WORLD_W,
    worldH: WORLD_H,
    head: { x: 1200, y: 1200 },
    angle: 0,
    team: 0,
    heroIdx: 4,
    ownSkill: 'frost',
    hp: 32,
    maxHp: 170,
    woundTimer: 1.5,
    skillCooldowns: [0, 0, 0],
    energyOrbs: orbs,
    boostRings: [],
    mechs: [],
  });
  assert.equal(criticalPlan.target?.orbKind, 'repair', 'critical wounded mecha should target repair kit');

  const cooledPlan = world.ai.decide({
    worldW: WORLD_W,
    worldH: WORLD_H,
    head: { x: 1200, y: 1200 },
    angle: 0,
    team: 0,
    heroIdx: 4,
    ownSkill: 'frost',
    hp: 170,
    maxHp: 170,
    overdriveTimer: 4.0,
    shieldTimer: 3.0,
    skillCooldowns: [7, 10, 18],
    energyOrbs: orbs,
    boostRings: [],
    mechs: [],
  });
  assert.equal(cooledPlan.target?.orbKind, 'coolant', 'heavy-cooldown full-HP mecha should target coolant pod');
});

test('multiplayer snapshot codec preserves typed energyOrbs and 32-bit overdrive/coolant timers', () => {
  const hostWorld = new SimulationWorld();
  hostWorld.startMultiplayer({
    players: [
      { id: 0, name: 'Host', heroIdx: 4, team: 0 },
      { id: 1, name: 'Guest', heroIdx: 1, team: 1 },
    ],
    localPlayerId: 0,
  });
  const hostMech = hostWorld.getHumanMech(0);
  hostMech.overdriveTimer = 4.2;
  hostMech.coolantTimer = 3.7;
  hostWorld.energyOrbs = [
    { x: 640, y: 720, r: 34, kind: 'repair', color: MECHA_PICKUP_TYPES.repair.color, isDrop: false },
    { x: 1520, y: 1180, r: 34, kind: 'overdrive', color: MECHA_PICKUP_TYPES.overdrive.color, isDrop: false },
    { x: 2100, y: 1460, r: 34, kind: 'coolant', color: MECHA_PICKUP_TYPES.coolant.color, isDrop: false },
    { x: 1400, y: 980, r: 34, kind: 'salvage', color: MECHA_PICKUP_TYPES.salvage.color, isDrop: true },
  ];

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
  assert.ok(decoded?.world?.ob?.length === 12);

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
  assert.ok(Math.abs((guestViewHost.overdriveTimer || 0) - 4.2) < 0.25, '32-bit timer mask preserves overdriveTimer');
  assert.ok(Math.abs((guestViewHost.coolantTimer || 0) - 3.7) < 0.25, '32-bit timer mask preserves coolantTimer');
  assert.deepEqual(
    guestWorld.energyOrbs.map((o) => o.kind),
    ['repair', 'overdrive', 'coolant', 'salvage'],
    'guest world reconstructs exact typed mecha supply drops'
  );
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
  assert.equal(ARENA_NEUTRAL_CAMPS.length, 6);

  // 1) Blue Buff grants CD haste capped at 2.4x & regen
  const blueCamp = world.neutrals.find((n) => n.kind === 'blue_buff');
  assert.ok(blueCamp);
  blueCamp.alive = true;
  blueCamp.hp = blueCamp.maxHp;
  damageNeutral(world, blueCamp, 5000, local.id);
  assert.ok(local.blueBuffTimer >= 25);
  assert.equal(blueCamp.alive, false);
  local.coolantTimer = 5.0; // combined 1.45 * 1.35 * 1.4 = 2.74 -> clamped to <= 2.4x
  local.skillCooldowns = [6, 10, 20];
  const beforeCd = local.skillCooldowns[0];
  world.simulate(0.5);
  assert.ok(beforeCd - local.skillCooldowns[0] <= 1.25, 'Blue buff + coolant stacks cleanly at <= 2.4x cap');

  // 2) Red Buff boosts damage and procs slow + wound on damageMech
  const redCamp = world.neutrals.find((n) => n.kind === 'red_buff');
  redCamp.alive = true;
  redCamp.hp = redCamp.maxHp;
  damageNeutral(world, redCamp, 5000, local.id);
  assert.ok(local.redBuffTimer >= 25);
  enemy.shieldTimer = 0;
  enemy.shieldCharges = 0;
  enemy.spawnProtectTimer = 0;
  enemy.voltStunTimer = 0;
  enemy.woundTimer = 0;
  damageMech(world, enemy, 25, local.id, 'red_proc', { ignoreBurstCap: true });
  assert.ok(enemy.voltStunTimer > 0 && enemy.woundTimer > 0, 'Red Buff applies slow + wound on hit');

  // 3) Tyrant Boss grants team-wide damage & speed + star energy
  const tyrant = world.neutrals.find((n) => n.kind === 'tyrant');
  tyrant.alive = true;
  tyrant.hp = tyrant.maxHp;
  const spdBeforeTyrant = computeMechSpeed(ally, MECH_BASE_SPEED);
  const lenBeforeTyrant = getMechLength(ally);
  damageNeutral(world, tyrant, 5000, local.id);
  assert.ok(local.tyrantBuffTimer >= 30 && ally.tyrantBuffTimer >= 30);
  assert.ok(computeMechSpeed(ally, MECH_BASE_SPEED) > spdBeforeTyrant);
  assert.ok(getMechLength(ally) > lenBeforeTyrant);

  // 4) Overlord Boss grants team-wide siege buff + regen + star energy
  const overlord = world.neutrals.find((n) => n.kind === 'overlord');
  overlord.alive = true;
  overlord.hp = overlord.maxHp;
  const lenBeforeOverlord = getMechLength(ally);
  damageNeutral(world, overlord, 5000, local.id);
  assert.ok(local.overlordBuffTimer >= 35 && ally.overlordBuffTimer >= 35);
  assert.ok(getMechLength(ally) > lenBeforeOverlord);
});

test('MOBA AI defends threatened Base first and routes around capsule walls', () => {
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 4, team: TEAM_BLUE, aiEnabled: true });
  const local = world.getLocalMech();
  const blueBase = getTeamBase(world, TEAM_BLUE);
  const invader = world.mechs.find((s) => s.team === TEAM_RED);
  assert.ok(blueBase && invader);

  // Threaten Blue Base -> AI prioritizes Base defense over drifting off
  invader.x = blueBase.x + 120;
  invader.y = blueBase.y - 110;
  invader.dead = false;
  blueBase.underAttackCd = 7.0;
  local.x = 1200;
  local.y = 1600;
  local.hp = local.maxHp;
  const defPlan = world.ai.decideForMech(world, local, { recomputeSteer: true });
  assert.ok(defPlan.reason.includes('守') || defPlan.reason.includes('基地'), `expected Base defense plan, got "${defPlan.reason}"`);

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
  assert.ok(decoded?.world?.stH?.length === 4);
  assert.ok(decoded?.world?.nu?.length === 24);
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
