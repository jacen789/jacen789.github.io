import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER, TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { ComboLesson, comboKeys } from '../js/engine/combo-lesson.js';
import { createPracticeWorld } from '../js/engine/practice.js';

function start(hero, mode, options) {
  const world = createPracticeWorld({ scene: 'combo', team: TEAM_BLUE, coreMod: 0, heroIdx: hero.idx, teaching: true, ...options });
  return new ComboLesson(world, mode);
}

function run(lesson) {
  const { pilot, mode, world, round } = lesson;
  const pressed = [];
  for (let frame = 0; frame < 640 && !round.done; frame++) {
    const { next, index } = lesson;
    if (mode === 'follow' && lesson.phase === 'cue') {
      // Reading the legend and pressing a different pad must not use up the
      // landing window, fire an arrow or skip either of two adjacent J taps.
      const before = world.simTime;
      assert.equal(lesson.press(next.slot === 0 ? -1 : 0), false);
      lesson.advance(30);
      assert.equal(world.simTime, before);
      assert.equal(lesson.next, next);
      assert.equal(lesson.press(next.slot), true);
    } else {
      lesson.advance(mode === 'watch' ? .038 : .021);
    }
    if (lesson.index > index) pressed.push(next.key);
  }
  assert.equal(lesson.phase, 'finished', pilot.ownSkill);
  assert.equal(pressed.join(' → '), comboKeys(pilot.ownSkill));
  assert.ok(!pilot.dead && round.hits > 0 && round.blockedAt == null);
  if (pilot.role === 'support') assert.ok(pilot.allyHealing > 0);
  return [round.hits, round.basic, round.skill, round.rival.hp, pilot.allyHealing, pilot.featHits];
}

test('every visible lesson can be repeated on real cooldowns with the displayed keys', () => {
  for (const hero of HERO_ROSTER) {
    for (const frontline of [false, true]) {
      const options = { team: frontline ? TEAM_RED : TEAM_BLUE, frontline, coreMod: hero.idx % 3 };
      const demo = start(hero, 'watch', options);
      assert.equal(demo.world.practice.liveCooldowns, true);
      assert.equal(demo.press(0), false);
      const reference = run(demo);
      assert.deepEqual(run(start(hero, 'follow', options)), reference, hero.name);
    }
  }
});

test('the airborne drum is taught before landing and an intercepted arrow really disappears', () => {
  const withSkill = skill => HERO_ROSTER.find(hero => hero.skill === skill);
  const kui = start(withSkill('pulse'), 'follow');
  assert.equal(kui.press(1), true);
  assert.equal(kui.press(0), false);
  for (let i = 0; i < 40; i++) kui.advance(1 / 30);
  assert.equal(kui.pilot.landing.skill.id, 'pulse_e');
  assert.equal(kui.press(0), true);
  assert.equal(kui.pilot.landing.charged, true);
  const bird = start(withSkill('frenzy'), 'watch');
  run(bird);
  assert.ok(bird.pilot.featHits > 0);
});

test('驳 waits for the guard to clear, while the unassisted trial keeps its own score', () => {
  const hero = HERO_ROSTER.find(h => h.skill === 'hunt');
  for (const cover of ['open', 'river', 'bank']) {
    const demo = start(hero, 'watch', { cover, coreMod: 0 });
    run(demo);
    assert.equal(demo.round.rival.dead, true);
    assert.equal(demo.round.hits, 5);
  }
  const free = createPracticeWorld({ scene: 'combo', team: TEAM_BLUE, coreMod: 0, heroIdx: HERO_ROSTER.find(h => h.role === 'support').idx });
  assert.equal(free.mechs.length, 2);
  assert.equal(free.practice.exchange.hits, 0);
});
