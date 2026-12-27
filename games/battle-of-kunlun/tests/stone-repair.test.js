import assert from 'node:assert/strict';
import test from 'node:test';
import { HERO_ROSTER } from '../js/core/constants.js';
import { JOINT, aboveWater, exposedPieces, fordPoint } from '../js/core/stone-ford.js';
import { gapAt, jointAt } from '../js/core/riverbed.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { GROUND_SCALE, hasWaterPath, isOnWater } from '../js/core/valley.js';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';
import { changeTraveller, visitSite } from '../js/engine/roaming.js';
import { setPracticeFrame } from '../js/engine/world-camera.js';
import { breakFooting } from '../js/engine/sediment.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { planAim } from '../js/render/aim-guides.js';
import { observedField } from '../js/render/scouting.js';
import { encodeWorldSnapshot } from '../js/net/sync.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec-snapshot.js';

const beast = id => HERO_ROSTER.findIndex(h => h.skill === id);
function approach(team) {
  const world = createPracticeWorld({ scene: 'roam', heroIdx: beast('pulse'), coreMod: 0, team });
  const side = team ? -1 : 1;
  const at = (s, t = 0) => fordPoint(s, t, side);
  const centre = at(0);
  const crosses = () => hasWaterPath(world, at(0, -69), at(0, 66));
  const run = n => { for (let i = 0; i < n; i++) world.advanceFrame(1 / 60); };
  const cast = slot => assert.ok(castPracticeSkill(world, slot));
  world.practice.roam.hold = true;
  run(18);
  function land(charge = true) {
    cast(1);
    run(10);
    if (charge) cast(0);
    assert.equal(crosses(), false, 'a cast does not alter the bed before contact');
    run(30);
  }
  return { world, side, at, centre, crosses, run, cast, land };
}

test('the upstream opening shows both the approach and the seam clear of the touch buttons', () => {
  for (const team of [0, 1]) for (const [width, height] of [[480, 270], [844, 390], [1280, 720]]) {
    const { world, centre, side } = approach(team);
    Object.assign(world, { _aimWindow: { left: .23, right: .72 }, _viewLogicalW: width, _viewLogicalH: height });
    setPracticeFrame(world);
    world.snapCameraToLocal();
    for (const point of [world.getLocalMech(), centre]) {
      const x = .5 + side * (point.x - world.camX) * world.camZoom / width;
      const y = .5 + side * (point.y - world.camY) * world.camZoom * GROUND_SCALE / height;
      assert.ok(x > .26 && x < .67 && y > .22 && y < .7, [x, y]);
    }
  }
});

test('only a charged foot on the exposed joint opens that reach, with both shoulders intact', () => {
  for (const team of [0, 1]) {
    const { world, side, at, centre, crosses, land } = approach(team);
    for (const point of [at(-70), at(68), at(0, 52), at(JOINT.start), at(JOINT.end)]) {
      assert.equal(jointAt(world, point), null);
    }
    assert.deepEqual(jointAt(world, centre), centre);
    updateMatchWeather(world.weather, 46);
    assert.equal(breakFooting(world, centre), false);
    updateMatchWeather(world.weather, 4);
    land(false);
    assert.ok(Math.hypot(world.getLocalMech().x - centre.x, world.getLocalMech().y - centre.y) < 1);
    assert.equal(crosses(), false);
    assert.ok(castPracticeSkill(world, 0), 'a late Q is still a normal drum');
    assert.equal(crosses(), false);
    assert.ok(visitSite(world, 'mulberry'));
    land();
    assert.ok(crosses());
    assert.equal(breakFooting(world, centre), false);
    assert.equal(exposedPieces(world, side).length, 2);
    assert.equal(exposedPieces(world, -side).length, 1);
    assert.equal(isOnWater(world, fordPoint(0, 0, -side)), false);
    for (const s of [-36, JOINT.start, -22, 0, 30, JOINT.end, 47]) {
      const p = at(s);
      const split = s > JOINT.start && s < JOINT.end;
      assert.equal(aboveWater(world.weather, p.x, p.y, world.zones), !split);
      assert.equal(hasWaterPath(world, at(s, -63), at(s, 63)), split, String(s));
    }
  }
});

test('the same fish counter travels through the cut, or stops at a stone placed before impact', () => {
  for (const team of [0, 1]) for (const repair of [false, true]) {
    const { world, run, land, centre, crosses, cast } = approach(team);
    land();
    assert.ok(crosses());
    const fish = world.neutrals.find(n => n.kind === 'heluo' && n.aggroTargetId === world.getLocalMech().id);
    assert.ok(fish?.alive);
    assert.ok(changeTraveller(world, beast('stone')));
    const pilot = world.getLocalMech();
    const hp = pilot.hp;
    if (repair) {
      const plan = planAim(world, pilot, { slot: 0 });
      assert.equal(plan.repair.artId, 'notch');
      cast(0);
      run(18);
      assert.ok(crosses(), 'a flying stone is not yet a dam');
      run(4);
      assert.ok(!crosses());
      assert.equal(world.zones.some(z => z.artId === 'notch' || z.artId === 'stone_q'), false);
      assert.equal(pilot.lastRiverStone, null);
    }
    run(repair ? 84 : 106);
    assert.equal(crosses(), !repair);
    assert.equal(hp - pilot.hp, repair ? 0 : 12);
    const moved = Math.hypot(pilot.x - centre.x, pilot.y - centre.y);
    assert.ok(repair ? moved < 1 : moved > 45);
  }
});

test('a cut outlasts the season and requires a visible, accurate repair in battle', () => {
  const { world, land, centre, crosses, at } = approach(0);
  land();
  assert.ok(changeTraveller(world, beast('stone')));
  const pilot = world.getLocalMech();
  Object.assign(pilot, at(0, -160));
  world.practice = null;
  for (const hour of [46, 89, 113, 4]) {
    updateMatchWeather(world.weather, hour);
    stepBeastSkills(world, 126);
    assert.ok(crosses());
  }
  const angle = Math.atan2(centre.y - pilot.y, centre.x - pilot.x);
  const aimed = distance => planAim(world, pilot, { slot: 0, manual: true, distance, angle }).repair;
  assert.equal(aimed(75), null, 'manual targeting does not snap distant stones to a repair');
  assert.equal(aimed(160)?.artId, 'notch');
  const sight = world.hasSight;
  world.hasSight = () => false;
  assert.equal(aimed(160), null);
  assert.equal(gapAt(world, centre, 0), null);
  world.hasSight = sight;
  assert.ok(activateHeroSkill(world, pilot, 0, angle, 160));
  stepBeastSkills(world, .35);
  assert.equal(crosses(), false);
  assert.equal(world.zones.length, 0);
});

test('both snapshot sizes carry the real opening without exposing it in fog or accepting spurious cuts', () => {
  for (const team of [0, 1]) {
    const { world, land, centre, side } = approach(team);
    land();
    assert.ok(!observedField(world, 1 - team).zones.some(z => z.artId === 'notch'));
    for (const includeSlow of [true, false]) {
      const raw = encodeWorldSnapshot(world, { includeSlow }, 0);
      const pack = payload => encodeStateBin({ meta: { round: 1, tick: 4, simTime: 1600 }, world: payload }, { includeSlow });
      const copy = decodeStateBin(pack(raw)).world;
      assert.ok(validWorld(copy));
      const cut = copy.areas.find(z => z.artId === 'notch');
      assert.equal(cut.team, -1);
      assert.equal(cut.maker, undefined);
      assert.equal(isOnWater({ weather: world.weather, zones: copy.areas }, centre), true);
      const twin = { ...cut, ...fordPoint(0, 0, -side) };
      assert.ok(validWorld({ ...copy, areas: [cut, twin] }));
      for (const areas of [[cut, cut], [{ ...cut, y: cut.y + 1 }], [{ ...cut, life: 1 }], [{ ...cut, team }]]) {
        assert.equal(validWorld({ ...copy, areas }), false);
        assert.equal(decodeStateBin(pack({ ...raw, areas })), null);
      }
    }
  }
});
