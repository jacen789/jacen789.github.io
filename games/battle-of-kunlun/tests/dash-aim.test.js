import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER, getHeroKit, BEAST_SPACING } from '../js/core/constants.js';
import { dashEnd, chosenReach } from '../js/core/valley.js';
import { getSkillAimSpec, phaseThroughAngle } from '../js/core/skill-targeting.js';
import { SimulationWorld } from '../js/engine/world.js';
import { stepUnitDash } from '../js/engine/unit-motion.js';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';
import { planAim } from '../js/render/aim-guides.js';
import { padReach } from '../js/ui/touch-aim.js';

const close = (a, b, msg = '') => assert.ok(Math.abs(a - b) < 1e-6, msg + ' ' + a + ' vs ' + b);

function field(heroIdx, team = 0) {
  const w = new SimulationWorld();
  const p = w.startSolo({ heroIdx, team, rosterSeed: 17 });
  Object.assign(w, { mechs: [p], neutrals: [], structures: [], obstacles: [], minions: [], nextWave: Infinity });
  w._stepPendingSpawns = () => {};
  Object.assign(p, { x: 1800, y: 1800, spawnProtectTimer: 0, moveThrottle: 0 });
  return { w, p };
}

test('every dash follows a short or full preview on either side without changing cooldown or aim', () => {
  const heroes = new Set();
  let count = 0;
  for (const hero of HERO_ROSTER) for (const [slot, sk] of getHeroKit(hero.idx).entries()) {
    if (!sk.dashDist) continue;
    heroes.add(hero.idx);
    count++;
    for (const team of [0, 1]) {
      let cost;
      for (const distance of [null, 0, 71, 2500]) {
        const { w, p } = field(hero.idx, team);
        const spec = getSkillAimSpec(p, slot, w);
        const label = [hero.name, sk.id, team, distance].join('/');
        assert.equal(spec.shape, 'dash', label);
        const angle = .19 + team * Math.PI;
        const aim = planAim(w, p, { slot, manual: true, angle, distance });
        const end = aim.end ?? dashEnd(w, p, aim.angle, aim.reach, sk, true);
        const expected = distance === null ? spec.range : Math.max(8, Math.min(spec.range, distance));
        close(aim.reach, expected, label);
        close(end.x, p.x + expected * Math.cos(angle), label);
        close(end.y, p.y + expected * Math.sin(angle), label);
        assert.ok(w.requestSkill(p, slot, angle, distance), label);
        assert.ok(p.dashTimer > 0, label);
        close(p.skillCooldowns[slot], cost ??= p.skillCooldowns[slot]);
        for (let n = 0; n < 60 && p.dashTimer > 0; n++) stepUnitDash(w, p, 1 / 60);
        close(p.x, end.x, label);
        close(p.y, end.y, label);
      }
    }
  }
  assert.equal(heroes.size, 13);
  assert.equal(count, 14);
});

test('a short pursuit stays close to a river target even on the shortest side of the ultimate pad', () => {
  for (const edge of [31, 42, 53, 60, 72, 130]) {
    const startX = 412 - edge;
    const reach = d => padReach(startX, 116, d, 0, 450, 412, 249);
    assert.ok(reach(19) >= 69 && reach(19) <= 118, 'finish in basic range, edge ' + edge);
    let last = 0;
    for (let d = 10; d < edge - 4; d += .5) {
      const actual = reach(d);
      assert.ok(actual >= last && actual <= 450);
      last = actual;
    }
    close(reach(edge - 4), 450);
    close(reach(10), 0);
  }
});

test('the edge of a phone still permits a full cast, and the dead zone keeps quick taps automatic', () => {
  assert.equal(padReach(515, 278, 4, 3, 212, 568, 320), null);
  close(padReach(515, 278, -39, 0, 212, 568, 320), 106);
  // With 28 usable pixels below this pad, half a drag still gives
  // precision rather than stretching every short landing equally.
  close(padReach(515, 278, 0, 24, 212, 568, 320), 212 * 17.75 / 58);
  close(padReach(515, 278, 0, 38, 212, 568, 320), 212);
  close(padReach(515, 278, 51, 0, 212, 568, 320), 212);
  close(chosenReach(212, Infinity), 212);
  close(chosenReach(212, 0), 8);
});

test('a chosen short landing respects rocks, other beasts and the takeoff water', () => {
  const { w, p } = field(2);
  const aim = { slot: 0, angle: 0, manual: true, distance: 177 };
  const sk = getHeroKit(2)[0];
  for (const between of ['wall', 'body']) {
    w.obstacles = between === 'wall' ? [{ x: p.x + 138, y: p.y, r: 24 }] : [];
    w.mechs = between === 'body' ? [p, { ...p, id: 'other', x: p.x + 138 }] : [p];
    const plan = planAim(w, p, aim);
    const end = dashEnd(w, p, aim.angle, plan.reach, sk, true);
    const x = p.x;
    assert.ok(end.x < x + 120 && end.x > x);
    if (between === 'body') close(end.x - x, 138 - BEAST_SPACING);
    p.skillCooldowns[0] = 0;
    assert.ok(w.requestSkill(p, 0, 0, aim.distance));
    while (p.dashTimer > 0) stepUnitDash(w, p, 1 / 60);
    close(p.x, end.x);
  }
  const { w: water, p: fish } = field(8);
  water.zones = [{ kind: 'flood', x: fish.x, y: fish.y, radius: 140, life: 2, delay: 0 }];
  const spec = getSkillAimSpec(fish, 1, water);
  assert.ok(spec.range > getHeroKit(8)[1].dashDist);
  assert.ok(water.requestSkill(fish, 1, 0, 140));
  assert.equal(fish.shortGlide, false);
  close(fish.dashVx * fish.dashTimer, 140);
});

test('an early input retains its length once, including in the practice arena', () => {
  const { w, p } = field(17);
  p.skillCooldowns[0] = .05;
  assert.ok(!w.requestSkill(p, 0, 0, 67));
  assert.equal(p.skillBufferDistances[0], 67);
  for (let n = 0; n < 20 && !p.dashTimer; n++) w.simulate(1 / 60);
  assert.equal(p.skillBufferDistances[0], null);
  close(p.x + p.dashVx * p.dashTimer, 1867);
  const drill = createPracticeWorld({ heroIdx: 17, team: 0 });
  const me = drill.mechs[0];
  assert.ok(castPracticeSkill(drill, 2, Math.PI / 2, 50));
  close(me.dashVy * me.dashTimer, 50);
});

test('automatic phasing clears a footprint even when the strike has not rearmed', () => {
  const { w, p } = field(3);
  p.dirX = 1;
  p.dirY = 0;
  const target = { x: p.x - 9, y: p.y, id: 'rival' };
  close(phaseThroughAngle(p, target), 0);
  target.x -= BEAST_SPACING;
  close(phaseThroughAngle(p, target), Math.PI);
  const camp = { x: p.x + 15, y: p.y, id: 'pack', name: '狌狌', r: 23,
    kind: 'red_buff', hp: 180, alive: true, aggroTargetId: p.id };
  w.neutrals = [camp];
  Object.assign(w, { aiEnabled: true, practice: true });
  p.ghostTimer = 2;
  const plan = w.ai.decideForMech(w, p);
  assert.equal(plan.target.campObj, camp);
  assert.ok(plan.attack);
  assert.equal(plan.throttle, 0);
});

test('a short return can stop before a bank, while a tap or a full drag still borrows it', () => {
  for (const [distance, expected] of [[null, 380], [110, 110], [220, 380]]) {
    const { w, p } = field(10);
    w.zones = [{ kind: 'bank', x: 2180, y: p.y, team: p.team, radius: 80, life: 3, delay: 0 }];
    const angle = distance == null ? null : 0;
    const plan = planAim(w, p, { slot: 1, manual: angle != null, angle, distance });
    close(plan.end.x, 1800 + expected);
    assert.ok(w.requestSkill(p, 1, angle, distance));
    close(p.dashVx * p.dashTimer, expected);
  }
});
