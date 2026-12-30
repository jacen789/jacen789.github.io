import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER } from '../js/core/constants.js';
import { planArt } from '../js/core/art-targets.js';
import { isOnWater } from '../js/core/valley.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { TrainingGround } from '../js/ui/practice.js';

function drill(team, skill, campKind = 'flood_ape') {
  const heroIdx = HERO_ROSTER.findIndex(h => h.skill === skill);
  const world = createPracticeWorld({ heroIdx, team, coreMod: 0, scene: 'jungle', campKind });
  const pilot = world.getLocalMech();
  const trial = Object.assign(Object.create(TrainingGround.prototype), {
    world, camp: world.practice.camp, hint: '起手', help: {}, app: { vibrate() {} }, running: 3,
  });
  const hint = () => {
    trial.feedback(pilot);
    return trial.help.textContent;
  };
  let tick = 0;
  function walk(to, start = 22, end = 52, heading = 2.05) {
    for (; tick < to; tick++) {
      const moving = tick >= start && tick < end;
      pilot.input.moveThrottle = pilot.moveThrottle = moving ? 1 : 0;
      if (moving) pilot.input.angle = pilot.targetAngle = heading + team * Math.PI;
      world.simulate(1 / 60);
      hint();
    }
    return hint();
  }
  return { trial, world, pilot, walk, hint };
}

test('the same plunge teaches the selected skill, only while the actual launch is wet', () => {
  for (const team of [0, 1]) for (const [skill, wet, dry] of [
    ['sniper', '掠水翎可穿墙', '入水再放掠水翎'],
    ['barrage', '出水凌空可远跃', '入水再用出水凌空'],
    ['flood', '已入水 · 移速提高', '走进水洼能加速'],
  ]) {
    const { world, pilot, walk, hint } = drill(team, skill);
    assert.match(walk(28), /躲开拍水/);
    assert.equal(walk(53), wet);
    assert.ok(isOnWater(world, pilot));
    const pool = world.zones.find(a => a.artId === 'flood_ape');
    const shore = { ...pool, kind: 'bank', originCamp: null, radius: 22, x: pilot.x, y: pilot.y };
    world.zones.push(shore);
    assert.equal(isOnWater(world, pilot), false);
    assert.equal(hint(), dry);
    shore.radius = 240;
    assert.equal(hint(), '水洼中心已干');
    world.zones.pop();
    world.hasSight = () => false;
    assert.equal(hint(), '起手');
  }
});

test('long jump feedback survives the first frame, until another visible attack threatens the landing', () => {
  for (const team of [0, 1]) {
    const { pilot, trial, walk } = drill(team, 'barrage');
    // From the new dry bank, glide west towards the blue bird's nest.
    walk(55, 22, 52, 2.9);
    assert.ok(trial.cast(1, null));
    assert.equal(walk(68), '借水长跃');
    assert.equal(walk(94), '借水长跃');
    assert.equal(walk(134), '小灌灌 · 横移躲羽');
    assert.equal(pilot.hp, pilot.maxHp);
  }
});

test('a side attack interrupts the return prompt, the shield is acknowledged only after landing', () => {
  for (const team of [0, 1]) {
    const { trial, world, pilot, walk, hint } = drill(team, 'stone', 'earth_boar');
    const move = t => walk(t, 26, 90, 2.41);
    assert.equal(move(64), '点归山 · 落坡得盾');
    assert.equal(move(91), '长右 · 躲开拍水');
    const seen = world.hasSight;
    world.hasSight = (team, obj) => obj.kind !== 'flood_ape' && seen.call(world, team, obj);
    assert.equal(hint(), '点归山 · 落坡得盾');
    world.hasSight = seen;
    move(93);
    assert.ok(trial.cast(1, null));
    assert.doesNotMatch(move(107), /已得盾/);
    assert.equal(move(118), '归山落地 · 已得盾');
    assert.equal(pilot.shieldCharges, 1);
    assert.equal(pilot.hp, pilot.maxHp);
  }
});

test('the return cue uses the real tap priority and drops the promise when the mound expires', () => {
  for (const team of [0, 1]) {
    const { trial, world, pilot, walk, hint } = drill(team, 'stone', 'earth_boar');
    walk(69, 26, 90, 2.41);
    const mound = planArt(world, pilot, 1).target;
    assert.equal(mound.artId, 'earth_boar');
    const bank = { ...mound, team, originCamp: null, x: pilot.x + (team ? 220 : -220), y: pilot.y };
    world.zones.push(bank);
    assert.equal(planArt(world, pilot, 1).target, bank);
    assert.equal(hint(), '朝土坡拖动归山');
    world.zones.pop();
    mound.life = .1;
    assert.equal(hint(), '土坡将散 · 先衔石');
    assert.ok(trial.cast(1, null));
    assert.doesNotMatch(walk(97, 0, 0), /已得盾/);
    assert.equal(pilot.shieldCharges, 0);
  }
});
