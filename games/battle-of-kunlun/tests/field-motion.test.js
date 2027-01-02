import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_NEUTRAL_CAMPS, TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { minionMotion, wildMotion } from '../js/core/field-motion.js';
import { WILD_STRIKES } from '../js/core/wild-strike.js';
import { GuestSyncState } from '../js/net/sync.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { smallFrame } from '../js/render/sprites.js';

const viewFrom = team => ({
  team, march: new Map(), visible: [], time: 0,
  world: { mechs: [], structures: [], decoys: [], neutrals: [], minions: [], elapsed: 0 },
});
const advance = view => {
  view.world.elapsed += .05;
  if (!view.reduced) view.time = view.world.elapsed;
};
const facing = (angle, x, y) => {
  assert.ok(Math.cos(angle) * x + Math.sin(angle) * y > .999 * Math.hypot(x, y));
};

test('a marching thrower follows the bend in either camera, plants to aim and resumes along the road', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const view = viewFrom(team);
    const sign = team === TEAM_BLUE ? 1 : -1;
    const thrower = { serial: 12, x: 640, y: 1770, dirX: 0, dirY: -1, team: TEAM_BLUE, ranged: true, moving: true };
    const draw = () => {
      // Guest snapshots replace the object while retaining its serial.
      view.world.minions = [{ ...thrower }];
      const actor = sceneForTeam(view.world, team).minions[0];
      return minionMotion(actor, view);
    };
    facing(draw().angle, 0, -sign);
    for (const [i, [dx, dy]] of [[0, -6], [6, 0], [0, 6], [-6, 0]].entries()) {
      thrower.x += dx;
      thrower.y += dy;
      advance(view);
      const state = draw();
      facing(state.angle, sign * dx, sign * dy);
      assert.equal(state.pose, (i + 1) % 4);
      assert.deepEqual(draw(), state, 'repainting an unchanged frame must not move the feet');
    }
    Object.assign(thrower, { moving: false, flash: .22, hitX: thrower.x + 45, hitY: thrower.y + 70 });
    advance(view);
    const shot = draw();
    facing(shot.angle, sign * 45, sign * 70);
    assert.equal(shot.pose, 5);
    thrower.moving = true;
    thrower.y -= 4;
    advance(view);
    const resume = draw();
    facing(resume.angle, 0, -sign);
    assert.ok(resume.pose < 4, 'the trailing arrow must not pull the thrower backwards');
    view.reduced = true;
    advance(view);
    thrower.x -= 4;
    const quiet = draw();
    facing(quiet.angle, -sign, 0);
    assert.equal(quiet.pose, 4);
  }
});

test('lane beasts recoil only on a witnessed loss, never on re-entry or in reduced motion', () => {
  const view = viewFrom(TEAM_BLUE);
  const draw = hp => minionMotion({ x: 1300, y: 2200, serial: 24, team: TEAM_BLUE, hp }, view);
  assert.equal(draw(99).recoil, 0);
  advance(view);
  assert.equal(draw(82).recoil, 1);
  advance(view);
  assert.ok(draw(82).recoil < 1 && draw(82).recoil > 0);
  view.world.elapsed += .35;
  assert.equal(draw(75).recoil, 0);
  advance(view);
  view.reduced = true;
  assert.equal(draw(60).recoil, 0);
});

test('a guest holds the current step across a missing update without walking in place or losing a catch-up step', () => {
  const view = viewFrom(TEAM_RED);
  const thrower = { serial: 7, x: 500, y: 300, team: TEAM_BLUE, moving: true };
  const camp = { kind: 'red_buff', homeX: 510, x: 560, homeY: 600, y: 600 };
  minionMotion(thrower, view);
  wildMotion(camp, view);
  advance(view);
  thrower.y += 6;
  camp.x -= 9;
  const a = minionMotion(thrower, view), b = wildMotion(camp, view);
  advance(view);
  assert.deepEqual(minionMotion({ ...thrower }, view), a);
  assert.deepEqual(wildMotion(camp, view), b);
  advance(view);
  camp.x -= 18;
  assert.ok(wildMotion(camp, view).pose < 4);
  assert.equal(minionMotion(thrower, view).pose, 4, 'a long gap cannot leave a foot in the air');
  advance(view);
  camp.x += 10;
  assert.equal(wildMotion(camp, view).pose, 4, 'an outward shove is not a homeward step');
});

test('soldier silhouettes use eight bearings, with a stable shield at the vertical seam', () => {
  const seen = new Set();
  for (let i = 0; i < 8; ++i) {
    const { row, flip } = smallFrame(2, i * Math.PI / 4, 0);
    seen.add(row + '/' + flip);
  }
  assert.equal(seen.size, 8);
  for (const angle of [Math.PI / 2, -Math.PI / 2]) {
    assert.deepEqual(smallFrame(4, angle - .01, 1), smallFrame(4, angle + .01, 1));
  }
});

test('a push is not a stride, and the return step points home even on arrival or with the opposite camera', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    for (const origin of ARENA_NEUTRAL_CAMPS) {
      const view = viewFrom(team);
      const camp = { ...origin, homeX: origin.x, homeY: origin.y };
      view.world.neutrals.push(camp);
      const draw = () => wildMotion(sceneForTeam(view.world, team).neutrals[0], view);
      const rest = draw();
      advance(view);
      camp.x -= 12;
      camp.pushTime = .1;
      assert.equal(draw().angle, rest.angle);
      camp.pushTime = 0;
      for (let i = 0; i < 2; ++i) {
        advance(view);
        camp.x += 6;
        const motion = draw();
        facing(motion.angle, team === TEAM_BLUE ? 1 : -1, 0);
        if (camp.isBoss) assert.ok(motion.pose >= 1 && motion.pose <= 6);
        if (camp.kind === 'red_buff') assert.equal(motion.pose, i + 1);
      }
      advance(view);
      const stopped = draw();
      if (!stopped.bird) assert.equal(stopped.pose, stopped.big ? 0 : 4);
    }
  }
});

test('wildlife ignores the camera owner and hidden attackers, and faces visible aggressors', () => {
  const view = viewFrom(TEAM_BLUE);
  const camp = { kind: 'red_buff', x: 510, y: 1670, homeX: 510, homeY: 1670 };
  const rest = wildMotion(camp, view);
  view.local = { id: 'runner', x: 300, y: 1670 };
  camp.aggroTargetId = 'unseen';
  advance(view);
  assert.equal(wildMotion(camp, view).angle, rest.angle);
  view.visible.push({ id: 'unseen', x: 510, y: 1560 });
  camp.atkCd = 1.2;
  advance(view);
  const shot = wildMotion(camp, view);
  facing(shot.angle, 0, -1);
  assert.equal(shot.pose, 5);
});

test('guest camps interpolate from and back to omitted home coordinates, never across a death or relocation', () => {
  const { x, y } = ARENA_NEUTRAL_CAMPS[0];
  const home = { nu: [160, 0, 0, 1] };
  const away = { ...home, nuP: [x + 24, y - 18] };
  const dead = { nu: [0, 22, 0, 0] };
  function middle(a, b) {
    const sync = new GuestSyncState();
    sync.frames.push({ world: a, hostMs: 100 }, { world: b, hostMs: 180 });
    sync.renderClock = 140;
    return sync.interpolatedWorld(0, { phase: 'playing' });
  }
  assert.deepEqual(middle(home, away).nuP, [x + 12, y - 9]);
  assert.deepEqual(middle(away, home).nuP, [x + 12, y - 9]);
  assert.deepEqual(middle(dead, away).nuP, away.nuP);
  assert.deepEqual(middle(away, dead).nuP, [x, y]);
  assert.deepEqual(middle({ ...home, nuP: [x + 300, y] }, home).nuP, [x, y]);
  assert.equal(middle(home, home).nuP, undefined);
  assert.deepEqual(away.nuP, [x + 24, y - 18]);
  assert.equal(home.nuP, undefined);
});

test('a wild throw commits before the landing and keeps the same bearing when the quarry doubles back', () => {
  for (const kind of ['blue_buff', 'fledgling', 'red_buff']) for (const sign of [-1, 1]) {
    const view = viewFrom(TEAM_BLUE);
    const { windup } = WILD_STRIKES[kind];
    const strike = { x: 600 + sign * 140, y: 700, remaining: windup };
    const camp = { kind, x: 600, y: 700, strike, aggroTargetId: 3 };
    view.visible.push({ id: 3, x: 600 - sign * 140, y: 700 });
    const start = wildMotion(camp, view);
    advance(view);
    strike.remaining -= .05;
    advance(view);
    strike.remaining -= .05;
    const launch = wildMotion(camp, view);
    assert.notEqual(start.pose, launch.pose);
    assert.ok(sign * launch.lean > 0);
    facing(launch.angle, sign, 0);
    strike.remaining = .02;
    advance(view);
    const landing = wildMotion(camp, view);
    assert.equal(Math.abs(landing.lean), 0);
    facing(landing.angle, sign, 0);
    if (kind === 'red_buff') {
      strike.x = 600 + sign * 54;
      assert.ok(sign * wildMotion(camp, view).lean > 0, 'a close punch commits at impact');
    }
  }
});

test('both guardians gather, open and settle once even on repeated guest shock frames', () => {
  for (const kind of ['tyrant', 'overlord']) {
    const view = viewFrom(TEAM_BLUE);
    const camp = { kind, x: 600, y: 700, aoeWindup: .33, aggroTargetId: 3 };
    view.visible.push({ id: 3, x: 610, y: 700 });
    const gather = wildMotion(camp, view);
    assert.equal(gather.pose, 9);
    assert.ok(gather.lift > 0);
    view.visible[0].x = 590;
    advance(view);
    assert.equal(wildMotion(camp, view).angle, gather.angle);
    camp.aoeWindup = 0;
    camp.aoeFlashTimer = .28;
    const first = wildMotion(camp, view);
    assert.equal(first.pose, 7);
    assert.equal(first.shock, 0);
    advance(view);
    const next = wildMotion(camp, view);
    assert.ok(next.shock > 0 && next.shock < .25);
    assert.deepEqual(wildMotion(camp, view), next, 'a pause holds the same frame');
    for (let i = 0; i < 6; i++) advance(view);
    assert.equal(wildMotion(camp, view).shock, 1);
    camp.aoeFlashTimer = 0;
    assert.equal(wildMotion(camp, view).shock, null);
    camp.aoeFlashTimer = .14;
    assert.ok(Math.abs(wildMotion(camp, view).shock - .5) < .001);
    const still = wildMotion(camp, { ...view, reduced: true });
    assert.equal(still.lift, 0);
    assert.equal(still.lean, 0);
  }
});
