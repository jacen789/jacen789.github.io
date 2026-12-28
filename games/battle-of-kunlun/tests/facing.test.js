import test from 'node:test';
import assert from 'node:assert/strict';
import { HEAD_R, HERO_ROSTER, LENGTH_TIERS, getHeroKit } from '../js/core/constants.js';
import { teamAngle } from '../js/core/valley.js';
import { normalizeAngle } from '../js/core/math.js';
import { beastMotion } from '../js/core/beast-motion.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { planAim } from '../js/render/aim-guides.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { stepMechTurnAndMove, stepUnitDash } from '../js/engine/unit.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { fireBarrageSalvo, queueSwoop, stepSwoops } from '../js/engine/projectiles.js';
import { syncMechMaxHp } from '../js/engine/progression.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { finishLanding } from '../js/engine/skill-executors.js';
import { bindAimPad } from '../js/ui/input-touch.js';

const sameAngle = (a, b) => assert.ok(Math.abs(normalizeAngle(a - b)) < 1e-5, [a, b].join(' vs '));

function trial(heroIdx, team = 0) {
  const w = createPracticeWorld({ heroIdx, team, coreMod: 0 });
  const [pilot, foe, extra, ally] = w.mechs;
  w.obstacles = [];
  w.structures = [];
  w.neutrals = [];
  w.barrageArrows = [];
  for (const [i, unit] of w.mechs.entries()) {
    Object.assign(unit, { x: 1400 + (i ? 245 : 0), y: 1400 + (i === 2 ? 300 : i === 3 ? -300 : 0),
      spawnProtectTimer: 0, lastSpeed: 0, body: [] });
  }
  Object.assign(pilot, { angle: Math.PI, targetAngle: Math.PI, dirX: -1, dirY: 0, moveThrottle: 1 });
  return { w, pilot, foe, extra, ally };
}

test('all twenty beasts can shoot or cast across their path on either side without taking over steering', () => {
  for (const hero of HERO_ROSTER) for (const team of [0, 1]) for (const slot of [-1, 0, 1, 2]) {
    const { w, pilot } = trial(hero.idx, team);
    const aim = .16;
    const hint = [hero.name, team, slot].join('/');
    const preview = slot >= 0 && planAim(w, pilot, { slot, angle: aim, manual: true });
    if (slot < 0) {
      assert.ok(performBasicAttack(w, pilot, aim), hint);
      sameAngle(pilot.attackAimAngle, aim);
    } else {
      assert.ok(castPracticeSkill(w, slot, aim), hint);
      assert.ok(Number.isFinite(pilot.castAimAngle), hint);
      sameAngle(pilot.castAimAngle, preview.angle);
    }
    assert.equal(pilot.targetAngle, Math.PI, hint);
    if (pilot.dashTimer > 0) {
      sameAngle(pilot.angle, preview.angle);
      const start = pilot.x;
      while (pilot.dashTimer > 0) stepUnitDash(w, pilot, .016);
      if (pilot.landing) finishLanding(w, pilot);
      assert.ok(pilot.x > start, hint);
    } else {
      assert.equal(pilot.angle, Math.PI, hint);
      assert.equal(pilot.dirX, -1, hint);
      assert.equal(pilot.dirY, 0, hint);
    }
    const { x, y } = pilot;
    stepMechTurnAndMove(pilot, .016, 200, null, pilot.targetAngle, 1, w.structures, w);
    assert.ok(pilot.x < x && Math.abs(pilot.y - y) < 1e-4, hint);
  }
});

test('aiming picks a wounded enemy or friendly in that direction, tapping still chooses the lowest health ratio', () => {
  for (const heroIdx of [1, 9, 19]) {
    const { w, pilot, foe, extra, ally } = trial(heroIdx);
    const song = heroIdx === 9;
    const d = song ? getHeroKit(heroIdx)[1].teamRadius + 40 : 226;
    Object.assign(ally, { x: pilot.x + d / 2, y: pilot.y + d / 2 });
    Object.assign(foe, { x: pilot.x + d, y: pilot.y, hp: 1 });
    Object.assign(extra, { x: pilot.x, y: pilot.y + d, hp: 42 });
    if (heroIdx !== 1) foe.team = extra.team = pilot.team;
    const choose = angle => planAim(w, pilot, { slot: 1, angle, manual: angle != null });
    sameAngle(choose(null).angle, 0);
    const manual = choose(Math.PI / 2);
    sameAngle(manual.angle, Math.PI / 2);
    const before = extra.hp;
    assert.ok(castPracticeSkill(w, 1, Math.PI / 2));
    sameAngle(pilot.castAimAngle, manual.angle);
    if (heroIdx === 1) assert.equal(w.groundMarks[0].y, extra.y);
    else if (song) assert.ok(extra.hp > before && foe.hp === 1);
    else assert.ok(extra.graceTimer > 0 && !foe.graceTimer);
  }
});

test('the turtle turns to the ally it will protect while keeping its own plate on either team', () => {
  for (const team of [0, 1]) for (const choice of ['tap', 'reach', 'drag', 'empty', 'tie', 'dead', 'alone']) {
    const { w, pilot, foe, extra, ally } = trial(2, team);
    const x = pilot.x, y = pilot.y;
    Object.assign(foe, { x: x + 84, y });
    Object.assign(ally, { x, y: y + 100, dead: choice === 'alone', shieldTimer: choice === 'tie' ? .4 : 0 });
    Object.assign(extra, { x: x + (choice === 'tie' ? 100 + 1e-10 : choice === 'reach' ? 299 : 205),
      y: y - 1e-10, team, dead: choice === 'dead' || choice === 'alone', voltStunTimer: 2 });
    const angle = choice === 'tap' || choice === 'tie' ? null : choice === 'empty' ? Math.PI : 0;
    const dest = choice === 'alone' ? null : choice === 'drag' || choice === 'tie' ? extra : ally;
    const preview = planAim(w, pilot, { slot: 2, angle, manual: angle != null });
    assert.equal(preview.guard, dest, choice);
    assert.ok(castPracticeSkill(w, 2, angle));
    assert.ok(pilot.shieldTimer > 0 && pilot.shieldCharges > 0);
    sameAngle(pilot.castAimAngle, preview.angle);
    if (dest) sameAngle(pilot.castAimAngle, Math.atan2(dest.y - y, dest.x - x));
    assert.equal(foe.shieldTimer, 0);
    assert.equal(extra.shieldTimer, dest === extra ? 3 : 0);
    assert.equal(extra.voltStunTimer, dest === extra ? 0 : 2);
    assert.equal(ally.shieldTimer, dest === ally ? 3 : choice === 'tie' ? .4 : 0);
  }
});

test('the head leads a lateral cast, the running gait continues, and the neck unwinds on both cameras', () => {
  for (const team of [0, 1]) {
    const move = teamAngle(0, team), aim = teamAngle(Math.PI / 2, team);
    const m = { x: 0, y: 0, angle: move, lastSpeed: 145, ownSkill: 'warden', heroIdx: 14 };
    const state = {};
    beastMotion(m, 1, null, state);
    m.x = Math.cos(move) * m.lastSpeed * .016;
    const lead = beastMotion(m, 1.016, null, state, aim);
    assert.equal(lead.turn, 1);
    assert.ok(Math.abs(normalizeAngle(lead.angle - move)) < .3);
    const poses = new Set();
    for (let i = 2; i < 32; i++) {
      m.x = Math.cos(move) * m.lastSpeed * i / 60;
      const pose = beastMotion(m, 1 + i / 60, null, state, aim);
      if (i > 6) sameAngle(pose.angle + pose.turn * Math.PI / 4, aim);
      poses.add(pose.pose);
    }
    assert.equal(poses.size, 6);
    Object.assign(m, { castAimAngle: aim, castAnimTimer: .16, attackAimAngle: move, attackAnimTimer: .11 });
    const cast = beastMotion(m, 1.6, null, state);
    sameAngle(cast.angle + cast.turn * Math.PI / 4, aim);
    Object.assign(m, { attackAnimTimer: 0, castAnimTimer: 0 });
    let out;
    for (let i = 0; i < 46; i++) out = beastMotion(m, 1.61 + i / 60, null, state);
    assert.equal(out.turn, 0);
    sameAngle(out.angle, move);
    sameAngle(m.angle, move);
  }
});

test('the stride stays forward between rear shots and the release still faces the shot', () => {
  for (const team of [0, 1]) for (const hz of [20, 30, 60, 120]) for (const hero of HERO_ROSTER) {
    const move = teamAngle(Math.PI, team), aim = teamAngle(0, team);
    const m = { x: 0, y: 0, angle: move, lastSpeed: 155, heroIdx: hero.idx, ownSkill: hero.skill, attackAimAngle: aim };
    const state = {};
    let shoulder = 0, shots = 0, running = 0;
    for (let k = 0; k < 2 * hz; k++) {
      const t = k / hz;
      m.x = Math.cos(move) * m.lastSpeed * t;
      const before = state.stride;
      m.attackAnimTimer = Math.max(0, .16 - t % .5);
      const frame = beastMotion(m, 5 + t, null, state, aim + Math.sin(k) * .03);
      if (before != null) assert.ok(state.stride >= before);
      if (frame.pose >= 1 && frame.pose <= 6) {
        running++;
        assert.ok(Math.cos(frame.angle - move) > .70);
        shoulder ||= frame.turn;
        assert.equal(frame.turn, shoulder);
      }
      if (k % (hz / 2) === 0) {
        shots++;
        sameAngle(frame.angle + frame.turn * Math.PI / 4, aim);
        assert.equal(Math.abs(frame.turn), 1);
        assert.ok(frame.pose > 6);
      }
    }
    assert.equal(shots, 4);
    assert.ok(running > hz && shoulder !== 0);
    m.attackAnimTimer = 0;
    for (let i = 0; i < hz / 2; i++) beastMotion(m, 7 + i / hz, null, state);
    sameAngle(state.body, move);
    m.dashTimer = .15;
    m.dashMaxTimer = .21;
    const leap = beastMotion(m, 7.5, null, state);
    assert.equal(leap.turn, 0);
    sameAngle(leap.angle, move);
  }
});

test('the first running frame after reversing or sliding uses the travelled direction on either camera', () => {
  const { w, pilot } = trial(14);
  w.mechs = [pilot];
  const states = [{}, {}];
  for (const target of [Math.PI, 0, Math.PI, 0, Math.PI / 4]) {
    const { x, y } = pilot;
    if (target === Math.PI / 4) {
      const x1 = x + HEAD_R + 32;
      w.obstacles = [{ x1, y1: y - 150, x2: x1, y2: y + 150, r: 32 }];
    }
    stepMechTurnAndMove(pilot, 1 / 60, 200, null, target, 1, [], w);
    const dir = Math.atan2(pilot.y - y, pilot.x - x);
    assert.ok(pilot.lastSpeed > 8);
    if (target === Math.PI / 4) sameAngle(dir, Math.PI / 2);
    for (const team of [0, 1]) {
      const actor = sceneForTeam(w, team).mechs[0];
      const time = (states[team].time ?? 1) + 1 / 60;
      for (const state of [states[team], null]) {
        const pose = beastMotion(actor, time, null, state);
        sameAngle(pose.movement, teamAngle(dir, team));
        assert.ok(Math.cos(pose.angle - pose.movement) > .70);
      }
    }
  }
});

test('multiple simulation steps and an expiring aura cannot flip a running frame', () => {
  const pilot = { heroIdx: 9, ownSkill: 'greed', x: 1100, y: 1450, angle: .5, lastSpeed: 175 };
  const state = {};
  beastMotion(pilot, 1, null, state);
  // Brushing another body can reverse the last substep in a long frame.
  Object.assign(pilot, { x: 1098, strideAngle: 0 });
  const drift = beastMotion(pilot, 1.033, null, state);
  sameAngle(drift.movement, Math.PI);
  assert.ok(Math.cos(drift.angle - Math.PI) > .7);
  Object.assign(pilot, { x: 1093, castAnimTimer: .03, castAimAngle: null, attackAimAngle: 0, attackAnimTimer: .13 });
  const release = beastMotion(pilot, 1.066, null, state);
  sameAngle(release.angle + release.turn * Math.PI / 4, 0);
  assert.equal(release.pose, 7);
  Object.assign(pilot, { x: 1097, castAnimTimer: 0, attackAnimTimer: 0, pulsePushTime: .15 });
  const shoved = beastMotion(pilot, 1.1, null, state);
  assert.ok(shoved.pose > 6);
  Object.assign(pilot, { dashTimer: .2, dashMaxTimer: .21, pulsePushTime: 0 });
  for (let k = 1; k < 7; k++) {
    pilot.x -= 25;
    beastMotion(pilot, 1.1 + k / 30, null, state);
    pilot.dashTimer -= 1 / 30;
  }
  // The boar skids left, then steps right within the same rendered frame.
  Object.assign(pilot, { dashTimer: 0, strideAngle: 0, x: pilot.x - 3 });
  const land = beastMotion(pilot, 1.333, null, state);
  sameAngle(land.movement, Math.PI);
  assert.ok(Math.cos(land.angle - Math.PI) > .7);
});

test('the eagle can run forward during the half-second charge and still fire at its pursuer', () => {
  const { w, pilot } = trial(1);
  assert.ok(castPracticeSkill(w, 2, 0));
  queueSwoop(w, pilot);
  const state = {};
  pilot.lastSpeed = 155;
  for (let k = 1; k <= 30; k++) {
    stepSwoops(w, 1 / 60);
    const beam = w.swoops[0];
    const pose = beastMotion(pilot, 1 + k / 60, null, state, null, 1 + k / 60, !beam.fired);
    if (k < 30) {
      assert.ok(pose.pose >= 1 && pose.pose <= 6 && Math.cos(pose.angle - pilot.angle) > .7);
    } else {
      assert.ok(beam.fired && pose.pose > 6);
      sameAngle(pose.angle + pose.turn * Math.PI / 4, beam.angle);
    }
  }
});

test('the attack thumb can drag before its first shot, turn, tap and cancel without commandeering another finger', () => {
  for (const team of [0, 1]) {
    const events = {}, shots = [], holds = [], styles = new Set();
    const button = { classList: {
      add: (...keys) => keys.forEach(v => styles.add(v)),
      remove: (...keys) => keys.forEach(v => styles.delete(v)),
    } };
    const ctrl = {
      _listen: (_, name, fn) => { events[name] = fn; }, _resetters: [], _attackSources: {},
      _emitTouchActivity() {}, onUnlockAudio() {}, onManualTakeover() {}, getState: () => 'playing',
      getLocalMech: () => ({ team }), isRotated: () => false,
      _syncAttackHold: angle => holds.push([ctrl._attackSources.pad, angle]),
      onAttackTap: angle => shots.push(angle),
    };
    bindAimPad(ctrl, button, -1);
    const touch = (type, x, y, identifier = 3) => events['touch' + type]({
      changedTouches: [{ identifier, clientX: x, clientY: y }], preventDefault() {}, stopPropagation() {},
    });
    touch('start', 70, 50);
    touch('move', 28, 50, 1);
    assert.equal(shots.length, 0);
    touch('move', 100, 50);
    sameAngle(shots[0], teamAngle(0, team));
    touch('move', 70, 20);
    sameAngle(holds.at(-1)[1], teamAngle(-Math.PI / 2, team));
    touch('end', 70, 20);
    assert.ok(!holds.at(-1)[0] && !styles.size);
    assert.equal(shots.length, 1);
    touch('start', 70, 50);
    touch('cancel', 70, 50);
    assert.equal(shots.length, 1);
    touch('start', 70, 50);
    touch('end', 70, 50);
    assert.equal(shots.length, 2);
    assert.ok(shots[1] == null);
    touch('start', 70, 50);
    touch('end', 30, 50);
    sameAngle(shots[2], teamAngle(Math.PI, team));
    assert.ok(!styles.size);
  }
});

test('the skill sets the first round, then the attack stick can steer each volley during retreat', () => {
  for (const id of [1, 8]) for (const team of [0, 1]) {
    const { w, pilot, foe } = trial(id, team);
    const fire = () => {
      if (id === 1) {
        queueSwoop(w, pilot);
        return w.swoops.at(-1).angle;
      }
      fireBarrageSalvo(w, pilot);
      return w.barrageArrows.at(-2).angle;
    };
    w.isMechStealthedFrom = unit => unit !== foe;
    w.setBasicAttackHold(true, pilot, .8);
    assert.ok(castPracticeSkill(w, 2, -.4));
    sameAngle(fire(), -.4);
    sameAngle(fire(), .8);
    w.setBasicAttackHold(true, pilot, -1.2);
    sameAngle(fire(), -1.2);
    w.setBasicAttackHold(false, pilot);
    sameAngle(fire(), 0);
    w.isMechStealthedFrom = () => true;
    Object.assign(foe, { y: foe.y + 155 });
    sameAngle(fire(), 0);
    sameAngle(pilot.targetAngle, Math.PI);
    // A new activation with no visible target starts fresh.
    assert.ok(castPracticeSkill(w, 2));
    sameAngle(fire(), Math.PI);
  }
});

test('a swoop holds the last visible bearing when prey hides, even if the archer reverses', () => {
  const { w, pilot, foe } = trial(1);
  let hidden = false;
  w.isMechStealthedFrom = unit => unit !== foe || hidden;
  assert.ok(castPracticeSkill(w, 2));
  queueSwoop(w, pilot);
  const beam = w.swoops[0];
  foe.y += 70;
  stepSwoops(w, .04);
  const visible = Math.atan2(foe.y - pilot.y, foe.x - pilot.x);
  sameAngle(beam.angle, visible);
  hidden = true;
  foe.y -= 200;
  pilot.angle = -1;
  w.setBasicAttackHold(true, pilot, 1.1);
  stepSwoops(w, .04);
  sameAngle(beam.angle, visible);
  sameAngle(pilot.castAimAngle, visible);
  queueSwoop(w, pilot);
  sameAngle(w.swoops[1].angle, 1.1);
});

test('the fish turns to a reachable pursuer when a ridge or tower screens a nearer target', () => {
  for (const id of [8, 1]) for (const kind of ['local', 'bot']) {
    const { w, pilot, foe, extra } = trial(id);
    pilot.kind = kind;
    w.isMechStealthedFrom = () => false;
    const screen = { x: 1520, y: 1400, r: 32, team: foe.team };
    for (const barrier of ['none', 'wall', 'tower']) {
      w.obstacles = barrier === 'wall' ? [screen] : [];
      w.structures = barrier === 'tower' ? [screen] : [];
      const next = id === 8 && barrier !== 'none' ? extra : foe;
      const bearing = Math.atan2(next.y - pilot.y, next.x - pilot.x);
      sameAngle(planAim(w, pilot, { slot: 2 }).angle, bearing);
      if (id === 1) queueSwoop(w, pilot);
      else fireBarrageSalvo(w, pilot);
      sameAngle(pilot.castAimAngle, bearing);
    }
  }
});

test('the first frame follows the released shot even when the attack thumb is still turning', () => {
  for (const hz of [20, 30, 60, 120]) for (const team of [0, 1]) {
    const move = teamAngle(Math.PI, team), aim = teamAngle(0, team);
    const m = { x: 0, y: 0, angle: move, lastSpeed: 145, ownSkill: 'warden', heroIdx: 14 };
    const state = {};
    beastMotion(m, 1, null, state);
    Object.assign(m, { attackAimAngle: aim, attackAnimTimer: .16 });
    const first = beastMotion(m, 1 + 1 / hz, null, state, move);
    sameAngle(first.angle + first.turn * Math.PI / 4, aim);
    Object.assign(m, { castAimAngle: aim, castAnimTimer: .22 });
    for (let i = 2; i < .20 * hz; i++) {
      const windup = beastMotion(m, 1 + i / hz, null, state, move);
      sameAngle(windup.angle + windup.turn * Math.PI / 4, aim);
      // Keep the rear shot over the same shoulder throughout its beat.
      assert.equal(windup.turn, first.turn);
      assert.ok(windup.pose > 6);
    }
  }
});

test('cancelling a preview at rest looks back, releasing a cast holds its heading', () => {
  const m = { angle: .14, lastSpeed: 0, heroIdx: 1, ownSkill: 'sniper' };
  const state = {};
  for (let i = 0; i < 10; i++) beastMotion(m, 1, null, state, -1.5, 1 + i * .02);
  sameAngle(state.body, -1.5);
  for (let i = 10; i < 30; i++) beastMotion(m, 1, null, state, null, 1 + i * .02);
  sameAngle(state.body, .14);
  Object.assign(m, { castAimAngle: 2, castAnimTimer: .19 });
  beastMotion(m, 1.01, null, state, null, 1.62);
  m.castAnimTimer = 0;
  for (let i = 1; i < 55; i++) beastMotion(m, 1 + i * .02, null, state, null, 1.62 + i * .02);
  sameAngle(state.body, 2);
});

test('a quick drag or release flick aims the first shot once while running the other way', () => {
  for (const team of [0, 1]) for (const move of [true, false]) {
    const { w, pilot } = trial(1, team);
    const events = {}, shots = [];
    pilot.targetAngle = teamAngle(Math.PI, team);
    const ctrl = {
      _listen: (_, name, fn) => { events[name] = fn; }, _resetters: [], _attackSources: {},
      _emitTouchActivity() {}, onUnlockAudio() {}, onManualTakeover() {},
      getState: () => w.state, getLocalMech: () => pilot, isRotated: () => false,
      _syncAttackHold(angle) { w.setBasicAttackHold(this._attackSources.pad, pilot, angle); },
      onAttackTap(angle) { shots.push(angle); w.triggerBasicAttack(pilot, angle); },
    };
    bindAimPad(ctrl, { classList: { add() {}, remove() {} } }, -1);
    const touch = clientX => ({
      changedTouches: [{ identifier: 8, clientX, clientY: 120 }], preventDefault() {}, stopPropagation() {},
    });
    events.touchstart(touch(100));
    assert.equal(shots.length, 0);
    if (move) events.touchmove(touch(128));
    events.touchend(touch(128));
    assert.equal(shots.length, 1);
    sameAngle(shots[0], teamAngle(0, team));
    sameAngle(pilot.attackAimAngle, teamAngle(0, team));
    sameAngle(pilot.targetAngle, teamAngle(Math.PI, team));
    assert.equal(pilot.input.attackHeld, false);
    assert.equal(pilot.input.attackQueued, false);
  }
});

test('a spell flick can arrive as just down and up, including a flick into the cancel circle', () => {
  for (const team of [0, 1]) {
    const events = {}, casts = [];
    let cancelled = 0;
    const classList = { add() {}, remove() {}, toggle() {} };
    const ctrl = {
      _listen: (_, name, fn) => { events[name] = fn; }, _resetters: [],
      _emitTouchActivity() {}, onUnlockAudio() {}, getState: () => 'playing',
      cancelZone: { classList, getBoundingClientRect: () => ({ left: 80, top: 0, width: 40, height: 40 }) },
      getLocalMech: () => ({ team }), isRotated: () => false,
      onSkillAim() {}, onCancelSkill: () => cancelled++, onSkill: (slot, angle) => casts.push([slot, angle]),
    };
    bindAimPad(ctrl, { classList }, 1);
    const down = { clientX: 100, clientY: 165, pointerId: 2, preventDefault() {}, stopPropagation() {} };
    events.pointerdown(down);
    events.pointerup({ ...down, clientY: 125 });
    sameAngle(casts[0][1], teamAngle(-Math.PI / 2, team));
    events.pointerdown(down);
    events.pointerup({ ...down, clientY: 20 });
    assert.equal(casts.length, 1);
    assert.equal(cancelled, 1);
  }
});

test('lifting a thumb after a side shot passes through a neutral neck pose', () => {
  for (const hz of [20, 30, 60, 120]) for (const side of [-1, 1]) {
    const m = { heroIdx: 14, ownSkill: 'warden', angle: 0, lastSpeed: 155 };
    const state = {};
    let previous;
    for (let frame = 0; frame < hz * 1.6; ++frame) {
      const now = frame / hz;
      const aim = now < .4 ? side * 1.46 : now < .9 ? -side * 1.48 : null;
      const pose = beastMotion(m, 1 + now, null, state, aim);
      const head = pose.angle + pose.turn * Math.PI / 4;
      if (previous != null) {
        assert.ok(Math.abs(normalizeAngle(head - previous)) <= Math.PI / 4 + 1e-6,
          [hz, frame, previous, head].join('/'));
      }
      previous = head;
    }
    sameAngle(previous, m.angle);
  }
});

test('even the widest hunting shadow can be sidestepped after its bearing locks', () => {
  for (const team of [0, 1]) for (const hz of [24, 60]) for (const level of [1, 25]) {
    for (const manual of [true, false]) for (const sidestep of [true, false]) {
      const { w, pilot, foe } = trial(1, team);
      w.mechs = [pilot, foe];
      w.isMechStealthedFrom = () => false;
      const face = team ? Math.PI : 0;
      Object.assign(pilot, { angle: face, targetAngle: face, moveThrottle: 0,
        powerLen: LENGTH_TIERS[level - 1].minLen, coreMod: 1 });
      Object.assign(foe, { x: pilot.x + (team ? -410 : 410), coreMod: 1 });
      syncMechMaxHp(pilot, true);
      syncMechMaxHp(foe, true);
      const hp = foe.hp;
      assert.ok(activateHeroSkill(w, pilot, 2, manual ? face : null));
      w.simulate(1 / hz);
      const beam = w.swoops[0];
      if (!manual) assert.equal(beam.targetId, foe.id);
      for (let frame = 0; frame < hz / 2; frame++) {
        assert.ok(!beam.fired);
        foe.input.angle = face + Math.PI / 2;
        foe.input.moveThrottle = sidestep && frame / hz >= .2 ? 1 : 0;
        w.simulate(1 / hz);
        sameAngle(beam.angle, face);
      }
      assert.ok(beam.fired);
      assert.equal(foe.hp, hp, 'a distant victim cannot be hit at takeoff');
      for (let i = 0; i < hz && w.swoops.length; i++) w.simulate(1 / hz);
      assert.equal(foe.hp === hp, sidestep);
    }
  }
});

test('a stationary half-turn takes the same arc despite rounding near either side of pi', () => {
  const { w, pilot } = trial(16);
  for (const angle of [-1.3, 0, 2.1248561003119693]) {
    const { x, y } = pilot;
    for (const difference of [Math.PI, -Math.PI, Math.PI - 1e-15, -Math.PI + 1e-15, Math.PI - .01]) {
      const target = normalizeAngle(angle + difference);
      pilot.angle = angle;
      for (let frame = 0; frame < 6; frame++) {
        const before = pilot.angle;
        stepMechTurnAndMove(pilot, 1 / 60, 200, null, target, 0, [], w);
        const turn = normalizeAngle(pilot.angle - before);
        assert.ok(difference === Math.PI - .01 ? turn > 0 : turn < 0);
        assert.equal(pilot.x, x);
        assert.equal(pilot.y, y);
      }
    }
  }
});
