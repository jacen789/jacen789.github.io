import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TEAM_BLUE, TEAM_RED, WORLD_W, WORLD_H, CAMERA_VIEW_MODES, ARENA_OBSTACLES,
  ARENA_BASES, ARENA_TURRETS, ARENA_FOUNTAINS, ARENA_BUSHES, LANES, laneHalfWidth,
} from '../js/core/constants.js';
import {
  GROUND_SCALE, teamAngle, teamPoint, screenAngle, projectGround, pickGround,
} from '../js/core/valley.js';
import { laneProjection } from '../js/core/lanes.js';
import { followAlly } from '../js/engine/world-camera.js';
import { SimulationWorld } from '../js/engine/world.js';
import { teamPalette, reportSides, reportValue, REPORT_SORT } from '../js/core/roster.js';
import { ROLE_ORDER, HERO_ROSTER } from '../js/core/heroes.js';
import { HudView } from '../js/ui/hud.js';
import { drawArenaDeck } from '../js/render/valley-floor.js';
import { sceneForTeam } from '../js/render/team-view.js';

test('final columns are relative to the viewer, pair roles and rank within each side only', () => {
  const lineup = [1, 0, 19, 14, 10, 3, 11, 13, 6, 18];
  const rows = [0, 1].flatMap(team => ROLE_ORDER.map((role, i) => ({
    team, heroIdx: HERO_ROSTER.filter(h => h.role === role)[team].idx,
    kills: 4 - i, assists: 5 - i, level: i + 2, healingDone: 230, allyHealing: i * 100,
    damageDealt: lineup[i + 5 * team] + .3, siegeDamage: i * 20, mitigatedDamage: 100 - i,
  }))).reverse();
  const original = structuredClone(rows);
  for (const viewer of [1, 0]) {
    for (const order of Object.keys(REPORT_SORT)) {
      reportSides(rows, viewer, order).forEach((side, i) => {
        assert.equal(side.length, 5);
        assert.ok(side.every(e => e.team === (viewer ^ i)));
        if (order === 'role') assert.deepEqual(side.map(r => HERO_ROSTER[r.heroIdx].role), ROLE_ORDER);
        else {
          const values = side.map(r => reportValue(r, order));
          assert.deepEqual(values, [...values].sort((a, b) => b - a));
          if (order === 'allyHealing') assert.deepEqual(values, [230, 230, 200, 100, 0]);
        }
      });
    }
  }
  assert.deepEqual(rows, original);
});
import { labelFits, plateAt, roomForLabel } from '../js/render/nameplate.js';
import { computeMouseWorldAngle } from '../js/ui/input-desktop.js';
import { InputController } from '../js/ui/input.js';

function terraceLines(world, team) {
  const lines = [];
  const ctx = {
    save() {}, restore() {}, fillRect() {}, lineTo() {}, moveTo() {}, fill() {}, setLineDash() {},
    translate() {}, rotate() {}, closePath() {},
    beginPath() { this.corner = null; },
    arc(x, y, r, start, end) { this.corner = { x, y, r, start, end }; },
    stroke() {
      if (this.corner) lines.push({ ...this.corner, color: this.strokeStyle });
    },
  };
  drawArenaDeck(ctx, world, { team, camera: { camX: 0, camY: 0, camZoom: 1 },
    time: 0, inView: (x, y) => x !== WORLD_W / 2 });
  return lines;
}

test('high ground stays blue in the lower left and red in the upper right after turning the field', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const lines = terraceLines({ obstacles: [] }, team);
    assert.equal(lines.filter(l => !l.x && l.y === WORLD_H && l.color.startsWith('#7ee7ff')).length, 3);
    assert.equal(lines.filter(l => l.x === WORLD_W && !l.y && l.color.startsWith('#ff9885')).length, 3);
    // A stroke across a tree, a ridge or a tower plinth looks like a tether.
    for (const line of lines) {
      for (const a of [line.start, (line.start + line.end) / 2, line.end]) {
        const p = { x: line.x + Math.cos(a) * line.r, y: line.y + Math.sin(a) * line.r };
        assert.ok(LANES.some(lane => laneProjection(p, lane).offsetSq <= laneHalfWidth(lane, p) ** 2));
        assert.ok(ARENA_TURRETS.every(s => Math.hypot(p.x - s.x, p.y - s.y) > 103));
      }
    }
  }
});

test('breaking one high tower opens only the inlay behind it in both perspectives', () => {
  const w = match(0);
  w.neutrals = [];
  for (const tower of w.structures.filter(s => s.role === 'high')) {
    tower.destroyed = true;
    for (const team of [TEAM_BLUE, TEAM_RED]) {
      const target = teamPoint(tower.x, tower.y, team);
      const lines = terraceLines(sceneForTeam(w, team), team);
      const lit = lines.filter(l => l.color.startsWith('#7ee7ff') || l.color.startsWith('#ff9885'));
      assert.equal(lit.length, 5);
      for (const l of lit) {
        const angle = (l.start + l.end) / 2;
        const dx = l.x + Math.cos(angle) * l.r - target.x;
        const dy = l.y + Math.sin(angle) * l.r - target.y;
        assert.ok(Math.hypot(dx, dy) > 300);
      }
    }
    tower.destroyed = false;
  }
});

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, [a, b].join(' ≠ '));
const players = Array.from({ length: 10 }, (_, id) => ({ id, team: 1 - id % 2, heroIdx: id }));

function match(localPlayerId) {
  const w = new SimulationWorld();
  w.startMultiplayer({ players, localPlayerId });
  return w;
}

test('the shared terrain matches both camera directions, including the ends of every ridge', () => {
  for (const group of [ARENA_BASES, ARENA_TURRETS, ARENA_FOUNTAINS, ARENA_BUSHES]) {
    for (const p of group) {
      const q = teamPoint(p.x, p.y, TEAM_RED);
      assert.ok(group.some(s => s.x === q.x && s.y === q.y && s.r === p.r));
    }
  }
  for (const wall of ARENA_OBSTACLES) {
    const a = teamPoint(wall.x1, wall.y1, TEAM_RED);
    const b = teamPoint(wall.x2, wall.y2, TEAM_RED);
    assert.ok(ARENA_OBSTACLES.some(s => s.r === wall.r &&
      ((s.x1 === a.x && s.y1 === a.y && s.x2 === b.x && s.y2 === b.y) ||
       (s.x1 === b.x && s.y1 === b.y && s.x2 === a.x && s.y2 === a.y))));
  }
});

test('both views keep the leash and dropped fang on the right altar while a guardian is pushed', () => {
  const world = match(0);
  for (const [index, original] of world.neutrals.entries()) {
    const { homeX, homeY } = original;
    for (const [dx, dy] of [[0, 0], [18, -24]]) {
      Object.assign(original, { x: homeX + dx, y: homeY + dy });
      for (const team of [TEAM_RED, TEAM_BLUE]) {
        const altar = teamPoint(homeX, homeY, team);
        const camp = sceneForTeam(world, team).neutrals[index];
        near(camp.homeX, altar.x);
        near(camp.homeY, altar.y);
        near(camp.x - camp.homeX, team === TEAM_RED ? -dx : dx);
        near(camp.y - camp.homeY, team === TEAM_RED ? -dy : dy);
        assert.equal(camp.worldActor ?? camp, original);
      }
    }
    near(original.homeX, homeX);
    near(original.homeY, homeY);
  }
  const beast = world.neutrals.find(n => n.kind === 'overlord');
  Object.assign(beast, { alive: false, dropTime: 6, x: beast.homeX, y: beast.homeY });
  const drop = sceneForTeam(world, TEAM_RED).neutrals.find(n => n.dropTime > 0);
  near(drop.homeX, drop.x);
  near(drop.homeY, drop.y);
});

test('each player reads blue on the left and red on the right for the same score and unequal crystal health', () => {
  const hud = new HudView(null);
  const scoreClasses = new Set();
  hud.elTeamScore = {
    setAttribute() {},
    classList: { toggle(key, active) { if (active) scoreClasses.add(key); else scoreClasses.delete(key); } },
  };
  hud.elBlueBaseHp = {};
  hud.elRedBaseHp = {};
  for (const multiplayerActive of [true, false]) {
    for (const id of [0, 1]) {
      const w = match(id);
      const team = w.getLocalMech().team;
      const health = [1323, 2378];
      for (const s of w.structures) if (s.kind === 'base') s.hp = health[s.team];
      w.teamKills = [6, 8];
      hud.syncHUD(w, { multiplayerActive });
      assert.equal(hud.elTeamScore.textContent, team === TEAM_BLUE ? '6 : 8' : '8 : 6');
      assert.equal(hud.elBlueBaseHp.textContent, String(health[team]));
      assert.equal(hud.elRedBaseHp.textContent, String(health[1 - team]));
      assert.ok(!scoreClasses.has('long-score'));
      assert.deepEqual(w.teamKills, [6, 8]);
      w.teamKills = [100, 99];
      hud.syncHUD(w, { multiplayerActive });
      assert.equal(hud.elTeamScore.textContent, team === TEAM_BLUE ? '100 : 99' : '99 : 100');
      assert.ok(scoreClasses.has('long-score'));
      const roster = w.getLeaderboardEntries();
      assert.ok(roster.find(p => p.isSelf && p.isAlly));
      for (const row of roster) assert.equal(row.color, teamPalette(row.team, team).color);
      for (const p of [...w.mechs, ...w.structures, ...w.fountains]) {
        assert.equal(teamPalette(p.team, team).tone, p.team === team ? 'blue' : 'red');
      }
    }
  }
});

test('projected labels stay clear of the HUD, minimap and side edges for both seats', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const { x: camX, y: camY } = teamPoint(970, 1710, team);
    for (const camZoom of [.67, 1.25]) {
      const view = {
        width: 960, height: 540, textScale: 1.25, camera: { camX, camY, camZoom },
        hudBounds: [
          { x: 0, y: 0, w: 120, h: 120 }, { x: 380, y: 5, w: 200, h: 48 },
          { x: 390, y: 470, w: 180, h: 60 },
        ],
      };
      const worldX = pixel => camX + (pixel - 480) / camZoom;
      const canDraw = (x, y) => labelFits(view, worldX(x), camY * GROUND_SCALE + (y - 270) / camZoom, 46, 23, 9);
      for (const [x, y] of [[85, 97], [520, 52], [480, 515], [175, 4], [270, 538]]) {
        assert.equal(canDraw(x, y), false);
      }
      assert.ok(canDraw(480, 240));
      assert.ok(!canDraw(13, 240) && !canDraw(949, 240));
      for (const sign of [-1, 1]) {
        // The screen clips geometry at the edge. No sideways travel to fit a name.
        const at = pixel => plateAt(view, { x: worldX(pixel), y: camY }, 0, 46, 4, 9);
        const mark = at(480 + sign * 474);
        near((mark.x - camX) * camZoom, sign * 474);
        near(mark.y, camY * GROUND_SCALE);
        assert.ok(mark.opacity > 0 && mark.opacity <= 1);
        assert.equal(at(480 + sign * 481), null);
      }
    }
  }
});

test('the projected body and both edges of a nameplate keep damage and other labels out', () => {
  const bird = {};
  for (const scale of [1, 1.45]) {
    const view = { textScale: scale, bars: [
      { x: 400, y: 300, body: bird, halfWidth: 35, above: 26, below: 25 },
      { x: 400, y: 80, halfWidth: 45, above: 42, below: 10 },
    ] };
    const free = (x, y, own) => roomForLabel(view, x, y, 23, 10, 10, own);
    assert.equal(free(400, 300), false);
    assert.equal(free(400, 300, bird), true);
    assert.equal(free(400, 80 - 40 * scale), false);
    assert.equal(free(400, 80 + 16 * scale), false);
    assert.equal(free(400, 80 + 23 * scale), true);
    assert.equal(free(400 + 72 * scale, 80), true);
  }
});

test('every network seat leaves the lower left spring and faces the upper right', () => {
  for (const player of players) {
    const w = match(player.id);
    const field = sceneForTeam(w, player.team);
    const me = field.mechs.find(p => p.id === w.localMechId);
    assert.equal(me.team, player.team);
    const home = field.fountains.find(s => s.team === me.team);
    assert.ok(home.x < WORLD_W * .1 && home.y > WORLD_H * .9);
    assert.ok(Math.hypot(me.x - home.x, me.y - home.y) < home.r);
    near(me.angle, -Math.PI / 4);
    for (const s of field.structures) {
      // All friendly buildings are on the pilot's side of the river.
      assert.equal(s.x < s.y, me.team === s.team);
      if (s.kind === 'base' || s.lane === 'mid') {
        assert.equal(s.x < WORLD_W / 2, me.team === s.team);
        assert.equal(s.y > WORLD_H / 2, me.team === s.team);
      }
    }
  }
});

test('a red camera preserves uphill movement, pointer hits and positive elevation in every zoom', () => {
  for (const team of [TEAM_RED, TEAM_BLUE]) {
    const me = { ...teamPoint(815, 1902, team), team };
    const target = teamPoint(935, 1782, team);
    const direction = Math.atan2(target.y - me.y, target.x - me.x);
    const ground = teamPoint(900, 1800, team);
    near(screenAngle(120, -120 * GROUND_SCALE, team), direction);
    for (const source of ['key', 'joy', 'swipe']) {
      let steered;
      const input = new InputController({
        getState: () => 'playing', getLocalMech: () => me,
        onSteerAngle: angle => { steered = angle; },
      });
      Object.assign(input._moveSources[source], { active: true, angle: -Math.PI / 4 });
      assert.ok(input.syncMoveState());
      near(steered, direction);
    }
    for (const zoom of [.8, .96, 1.27]) {
      const cam = { team, camX: ground.x, camY: ground.y, camZoom: zoom };
      const unproject = p => pickGround(p.x, p.y, cam, 1600, 900);
      const foot = projectGround(target.x, target.y, 0, cam, 1600, 900);
      const head = projectGround(target.x, target.y, 60, cam, 1600, 900);
      assert.ok(head.y < foot.y && foot.x > 800 && foot.y < 450);
      near(unproject(foot).x, target.x);
      near(unproject(foot).y, target.y);
      const ctrl = {
        getLocalMech: () => me, getCamera: () => cam, isRotated: () => false,
        getLogicalSize: () => ({ w: 1600, h: 900 }),
        canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 450 }) },
      };
      near(computeMouseWorldAngle(ctrl, foot.x / 2, foot.y / 2), direction);
      let preview;
      const input = new InputController({
        ...ctrl, getState: () => 'playing', getSkillAimSpec: () => ({ shape: 'dash' }),
        onSkillAim: aim => { preview = aim; },
      });
      input._keyAimSlot = 0;
      input._cursorClient = { x: foot.x / 2, y: foot.y / 2, active: true };
      input.updateCursorAim();
      near(preview.angle, direction);
      near(preview.distance, Math.hypot(target.x - me.x, target.y - me.y));
      ctrl.pickTarget = () => target;
      near(computeMouseWorldAngle(ctrl, head.x / 2, head.y / 2), direction);
    }
  }
});

test('equivalent camera pans, peeks and recentring give identical screen positions for either team', () => {
  const worlds = [match(1), match(0)];
  for (const mode of CAMERA_VIEW_MODES) {
    for (const [team, w] of worlds.entries()) {
      w.setCameraMode(mode.id);
      Object.assign(w.getLocalMech(), teamPoint(1300, 1450, team));
      w.snapCameraToLocal();
    }
    for (const aim of [.7, -1.4, null]) {
      for (const [team, w] of worlds.entries()) {
        w.setCameraSkillAim(aim == null ? null : { slot: 1, angle: teamAngle(aim, team), manual: true });
        w.setCameraPeek(aim === -1.4 ? { active: true, ...teamPoint(2770, 75, team) } : null);
      }
      for (let tick = 0; tick < 55; tick++) {
        for (const w of worlds) w.updateCamera(1 / 60);
        near(worlds[0].camX, WORLD_W - worlds[1].camX);
        near(worlds[0].camY, WORLD_H - worlds[1].camY);
        near(worlds[0].camZoom, worlds[1].camZoom);
      }
    }
  }
});

test('following is camera-only, living allies only, and both mirrored views reset on revival', () => {
  for (const w of [match(0), match(1)]) {
    const me = w.getLocalMech();
    const [a, b] = w.mechs.filter(m => m !== me && m.team === me.team);
    Object.assign(a, { x: 1700, y: 1700 });
    Object.assign(b, { x: 2400, y: 2200 });
    assert.equal(followAlly(w, a.heroIdx), false);
    w.aiEnabled = true; // Multiplayer autopilot is not spectator mode.
    assert.equal(followAlly(w, 'next'), false);
    me.dead = true;
    w.setCameraPeek({ x: 700, y: 700, active: true });
    assert.equal(followAlly(w, { x: 1700, y: 1690, radius: 25 }), true);
    assert.equal(w._camPeek, null);
    assert.equal(w.getLocalMech(), me);
    near(w.camX, a.x);
    a.x += 400;
    w.updateCamera(.2);
    assert.ok(w.camX > 1700);
    assert.equal(followAlly(w, b.heroIdx), true);
    near(w.camX, b.x);
    b.dead = true;
    w.updateCamera(.02);
    assert.equal(w._camAlly, null);
    assert.equal(followAlly(w, b.heroIdx), false);
    assert.equal(followAlly(w, 'next'), true);
    const first = w._camAlly;
    assert.equal(followAlly(w, 'next'), true);
    assert.notEqual(w._camAlly, first);
    me.dead = false;
    w.updateCamera(.01);
    assert.equal(w._camAlly, null);
    near(w._camBaseX, me.x);
  }
  const w = new SimulationWorld();
  w.startSolo({ aiEnabled: true });
  assert.equal(followAlly(w, 'next'), true);
  assert.notEqual(w.getLocalMech().heroIdx, w._camAlly);
  w.aiEnabled = false;
  w.updateCamera(.01);
  assert.equal(w._camAlly, null);
});

test('quick scouting returns in the same frame to uninterrupted follow, even while aiming or jumping', () => {
  for (const mode of CAMERA_VIEW_MODES) for (const team of [0, 1]) {
    const plain = match(1 - team), scouting = match(1 - team);
    for (const world of [plain, scouting]) {
      world.setCameraMode(mode.id);
      world._viewLogicalW = 1480;
      world._viewLogicalH = 900;
      Object.assign(world.getLocalMech(), teamPoint(430, 2440, team));
      world.snapCameraToLocal();
    }
    const point = teamPoint(2040, 762, team);
    scouting.setCameraPeek({ active: true, ...point });
    near(scouting.camX, point.x);
    near(scouting.camY, point.y);
    for (let f = 0; f < 42; f++) {
      if (f === 15) scouting.setCameraPeek({ active: true, x: 1250, y: 1110 });
      for (const world of [plain, scouting]) {
        const hero = world.getLocalMech();
        Object.assign(hero, teamPoint(430 + 8 * f, 2440 - 9 * f, team));
        if (f === 12) world.setCameraSkillAim({ slot: 0, angle: teamAngle(-.8, team), manual: true });
        if (f === 26) world.snapCameraToLocal();
        world.updateCamera(1 / 30);
      }
      if (f >= 15) near(scouting.camX, 1250);
      near(scouting.camZoom, plain.camZoom);
    }
    scouting.setCameraPeek(null);
    near(scouting.camX, plain.camX);
    near(scouting.camY, plain.camY);
    for (const world of [plain, scouting]) world.updateCamera(1 / 60);
    near(scouting.camX, plain.camX);
    near(scouting.camY, plain.camY);
  }
});

test('reversing the scene turns impacts and asymmetric camps without moving the authoritative actors', () => {
  const w = match(0);
  const p = w.getLocalMech();
  const at = { x: 606, y: 839 };
  p.landing = { ...at, radius: 93 };
  w.castFlares = [{ ...at, angle: null }];
  w.barrageArrows = [{ ...at, dirX: 1, dirY: 0 }];
  w.swoops = [{ x1: p.x, y1: p.y, x2: at.x, y2: at.y }];
  w.structures[0].laserTargetX = at.x;
  w.structures[0].laserTargetY = at.y;
  w.minions = [{ ...at, hitX: p.x, hitY: p.y }];
  assert.equal(sceneForTeam(w, TEAM_BLUE), w);
  const red = sceneForTeam(w, TEAM_RED);
  const me = red.mechs.find(m => m.worldActor === p);
  assert.equal(me.landing.x, WORLD_W - at.x);
  assert.equal(me.landing.y, WORLD_H - at.y);
  assert.equal(me.landing.radius, 93);
  assert.equal(red.barrageArrows[0].dirX, -1);
  assert.equal(red.castFlares[0].angle, null);
  assert.equal(red.minions[0].hitY, me.y);
  assert.equal(red.swoops[0].x1, me.x);
  assert.equal(red.swoops[0].x2, red.structures[0].laserTargetX);
  assert.equal(red.swoops[0].y2, red.structures[0].laserTargetY);
  for (const camp of red.neutrals) {
    const real = w.neutrals.find(n => n.id === camp.id);
    assert.equal(camp.worldActor, real);
    near(camp.x, WORLD_W - real.x);
    near(camp.y, WORLD_H - real.y);
  }
  assert.deepEqual(p.landing, { ...at, radius: 93 });
  assert.equal(w.minions[0].hitY, p.y);
});
