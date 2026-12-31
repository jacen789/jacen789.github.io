import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER, TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { glideSource, hasWaterPath } from '../js/core/valley.js';
import { observedField } from '../js/render/scouting.js';
import { ComboAttempt, ComboLesson, comboKeys } from '../js/engine/combo-lesson.js';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';
import { attemptHint, fanTip } from '../js/ui/combo-coach.js';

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
  assert.equal(pressed.join(' → '), comboKeys(pilot.ownSkill, round));
  assert.ok(!pilot.dead && round.hits > 0 && round.blockedAt == null, pilot.skin.name + ' ' + mode);
  if (pilot.role === 'support') assert.ok(pilot.allyHealing > 0);
  return [round.hits, round.basic, round.skill, round.rival.hp, pilot.allyHealing, pilot.featHits];
}

test('[slow] every visible lesson can be repeated on real cooldowns with the displayed keys', () => {
  for (const hero of HERO_ROSTER) {
    for (const frontline of [false, true]) {
      const options = { team: frontline ? TEAM_RED : TEAM_BLUE, frontline, coreMod: hero.idx % 3 };
      const demo = start(hero, 'watch', options);
      assert.equal(demo.world.practice.liveCooldowns, true);
      assert.equal(demo.press(0), false);
      const reference = run(demo);
      for (const mode of ['follow', 'realtime']) {
        const other = start(hero, mode, options);
        assert.deepEqual(run(other), reference, hero.name);
        assert.equal(other.lastCastAt, demo.lastCastAt);
      }
    }
  }
});

test('at match speed there is no extra wait or lost fraction of a frame between actual releases', () => {
  const hero = HERO_ROSTER.find(h => h.skill === 'hunt');
  const slow = start(hero, 'watch');
  const times = [];
  while (!slow.round.done) {
    const was = slow.index;
    slow.advance(.05);
    if (slow.index !== was) times.push(slow.lastCastAt);
  }
  assert.equal(times.length, 5);
  for (const dt of [1 / 120, 1 / 60, 1 / 23, .06]) {
    const demo = start(hero, 'realtime');
    assert.ok(demo.watching && !demo.press(0));
    let clock = -demo.preview;
    const casts = [];
    while (!demo.round.done && clock < 10) {
      const was = demo.index;
      demo.advance(dt);
      clock += dt;
      if (demo.index !== was) casts.push(demo.lastCastAt);
      if (clock <= 0 || demo.round.done) continue;
      assert.ok(Math.abs(clock - demo.world.simTime) <= 1 / 60 + 1e-8);
    }
    assert.deepEqual(casts, times);
    assert.equal(demo.phase, 'finished');
    assert.equal(demo.firstCastAt, times[0]);
    assert.equal(demo.round.hits, slow.round.hits);
  }
});

function manual(skill, options = {}) {
  const hero = HERO_ROSTER.find(h => h.skill === skill);
  const world = createPracticeWorld({ heroIdx: hero.idx, team: 0, coreMod: 0, scene: 'combo', teaching: true, ...options });
  const attempt = world.practice.attempt = new ComboAttempt(world);
  const pilot = world.getLocalMech();
  const cast = (slot, angle) => castPracticeSkill(world, slot, angle);
  const hint = () => attemptHint(world, pilot);
  const wait = frames => {
    for (let i = 0; i < frames; i++) world.advanceFrame(1 / 60);
  };
  return { world, pilot, attempt, wait, cast, hint };
}

test('free practice only credits real releases, including a queued J and a buffered skill', () => {
  const { world, attempt, wait, cast } = manual('hunt');
  assert.equal(cast(0), true);
  wait(18);
  assert.equal(cast(-1), true);
  assert.equal(cast(-1), false);
  assert.equal(attempt.index, 2);
  assert.ok(world.getLocalMech().input.attackQueued);
  wait(30);
  assert.equal(attempt.index, 3);
  assert.equal(cast(2), true);
  wait(23);
  assert.equal(cast(-1), true);
  assert.equal(attempt.index, 5);
  assert.ok(world.practice.exchange.rival.dead);

  const shield = manual('shield');
  shield.pilot.skillCooldowns[1] = .06;
  assert.equal(shield.cast(1), false);
  assert.equal(shield.attempt.index, 0);
  shield.wait(8);
  assert.equal(shield.attempt.index, 1);
  shield.wait(18);
  assert.equal(shield.cast(1), false);
  assert.equal(shield.attempt.index, 1);
  assert.equal(shield.cast(2), true);
  assert.equal(shield.attempt.index, 0);
  assert.ok(shield.pilot.skillCooldowns[2] > 0);
});

test('a real alternate sequence can lead to a lesson without resetting the ongoing fight', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const { cast, pilot, wait, attempt, world, hint } = manual('stone', { team });
    const seen = attempt.variants;
    const round = world.practice.exchange;
    assert.ok(cast(2));
    assert.equal(seen.choice, null);
    assert.match(hint(), /F.*填海/);
    wait(19);
    assert.ok(cast(0));
    assert.equal(seen.choice.subject, 'counter');
    assert.equal(seen.choice.title, '填海逼退');
    assert.match(hint(), /AI 示范/);
    assert.equal(round, world.practice.exchange);
    assert.equal(world.practice.coached, undefined);
    assert.ok(pilot.skillCooldowns[2] > 0 && world.simTime > 0);
    assert.ok(!cast(2));
    assert.equal(seen.recent.length, 2);
    assert.equal(seen.choice.subject, 'counter');
  }
});

test('recognition checks the actual turn and the long song beat, and leaves other exercises alone', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const front = team === TEAM_BLUE ? 0 : Math.PI;
    for (const retreat of [false, true]) {
      const { cast, wait, attempt } = manual('ghost', { team });
      assert.ok(cast(0, front + (retreat ? Math.PI : 0)));
      wait(18);
      assert.ok(cast(1, front));
      assert.equal(attempt.variants.choice?.subject, retreat ? 'counter' : undefined);
    }
    for (const name of ['trait', 'E', 'J']) {
      assert.equal(manual('ghost', { subject: name, team }).attempt.variants, null);
    }
    for (const late of [false, true]) {
      const { cast, wait, attempt } = manual('greed', { team });
      assert.ok(cast(2));
      wait(29);
      assert.ok(cast(-1));
      wait(late ? 171 : 109);
      assert.ok(cast(0));
      assert.equal(attempt.variants.choice?.subject, late ? undefined : 'special');
    }
  }
});

test('an opening shared with a short variant does not steal the last key of a longer exercise', () => {
  const { cast, wait, attempt } = manual('barrage', { skyIndex: 2 });
  assert.ok(cast(1));
  wait(17);
  assert.ok(cast(0));
  wait(18);
  assert.ok(cast(-1));
  assert.equal(attempt.index, 3);
  assert.equal(attempt.variants.choice, null);
  wait(18);
  assert.ok(cast(2));
  assert.equal(attempt.index, 4);
  assert.equal(attempt.variants.choice, null);
});

test('a correct key sequence can miss the landing, the opponent, or the water', () => {
  for (const team of [0, 1]) {
    const late = manual('pulse', { team });
    late.cast(1);
    late.wait(35);
    late.cast(0);
    assert.equal(late.attempt.index, 2);
    assert.match(late.hint(), /Q 晚了/);

    const miss = manual('pulse', { team });
    miss.cast(1, team ? 0 : Math.PI);
    miss.wait(10);
    miss.cast(0);
    miss.wait(30);
    assert.ok(miss.attempt.jump.charged);
    assert.equal(miss.world.practice.exchange.hits, 0);
    assert.match(miss.hint(), /调整落点/);

    for (const skyIndex of [1, 2]) {
      const river = manual('pulse', { team, skyIndex });
      river.cast(1);
      river.wait(13);
      river.cast(0);
      river.wait(33);
      assert.ok(river.attempt.jump.charged);
      assert.match(river.hint(), /按 F/);
      river.cast(2);
      river.wait(48);
      assert.equal(river.attempt.index, 3);
      assert.match(river.hint(), skyIndex === 1 ? /余雷命中/ : /水路未接通/);
      const rear = river.world.practice.exchange.rear;
      assert.equal(rear.hp < rear.maxHp, skyIndex === 1);
    }
  }
});

test('a self-directed volley and care for a wounded ally read the resulting hits and healing', () => {
  for (const skyIndex of [0, 1]) {
    const archer = manual('barrage', { skyIndex });
    archer.cast(1);
    archer.wait(16);
    archer.cast(0);
    archer.wait(18);
    assert.match(archer.hint(), skyIndex ? /3 箭/ : /1 箭/);
    assert.match(archer.hint(), /按 J/);
    archer.cast(-1);
    archer.wait(19);
    assert.match(archer.hint(), /按 F/);
    archer.cast(2);
    for (const frames of [16, 33]) {
      assert.match(archer.hint(), /按 J/);
      archer.wait(frames);
      assert.ok(archer.cast(-1));
    }
    assert.equal(archer.pilot.attackCombo, 0, 'the third shot was fired during the volley');
    assert.doesNotMatch(archer.hint(), /按 /);
  }
  const singer = manual('greed');
  const patient = singer.world.mechs[2];
  const before = patient.hp;
  for (const slot of [0, 1, 2]) {
    singer.cast(slot);
    singer.wait(21);
  }
  assert.ok(patient.hp > before && singer.pilot.allyHealing > 0);
  assert.ok(singer.hint().includes(String(Math.round(singer.pilot.allyHealing))));
});

test('the close-range opener teaches stand-off distance and a real backward cast, without controlling the player', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const towards = team === TEAM_BLUE ? 0 : Math.PI;
    const opening = manual('barrage', { subject: 'counter', team });
    opening.world.practice.exchange.rival.x += Math.cos(towards) * 185;
    opening.cast(0, towards);
    opening.wait(44);
    assert.equal(opening.attempt.fan.get(opening.world.practice.exchange.rival.id), 1);
    assert.match(fanTip(opening.world, opening.pilot), /贴近/);
    assert.match(opening.hint(), /向后拖 E/);
    for (const correct of [true, false]) {
      const { cast, pilot, wait, hint } = manual('barrage', { subject: 'counter', team });
      const start = pilot.x;
      cast(0, towards);
      wait(16);
      cast(1, towards + (correct ? Math.PI : 0));
      wait(32);
      assert.equal(/背向/.test(hint()), !correct);
      assert.equal((pilot.x - start) * Math.cos(towards) < 0, correct);
    }
  }
});

test('the night fan can be too early or too late and the feedback distinguishes them', () => {
  for (const [delay, skyIndex, count, tip] of [[6, 1, 1, /飞近/], [17, 1, 3, /^$/],
    [27, 1, 1, /落地/], [16, 0, 1, /入夜/]]) {
    const { world, wait, cast, pilot, attempt } = manual('barrage', { skyIndex });
    cast(1);
    wait(delay);
    cast(0);
    assert.equal(fanTip(world, pilot), '');
    wait(40);
    assert.equal(attempt.fan.get(world.practice.exchange.rival.id), count);
    assert.match(fanTip(world, pilot), tip);
  }
});

test('a final key leaves time for the last salvo, swoop, burn, song or dance', () => {
  for (const skill of ['barrage', 'sniper', 'drought', 'greed', 'dance']) {
    const hero = HERO_ROSTER.find(h => h.skill === skill);
    for (const frontline of [false, true]) {
      const lesson = start(hero, 'watch', { frontline });
      run(lesson);
      const { world, pilot, round } = lesson;
      const result = () => [round.hits, pilot.allyHealing];
      const whenShown = result();
      if (!frontline && hero.role !== 'support') assert.ok(round.rival.dead, hero.name);
      // Let the engine continue, without pressing another key. Don't compare
      // HP directly, since the opponent may regenerate after the exchange.
      for (let i = 0; i < 240 && !round.rival.dead && !pilot.dead; i++) world.advanceFrame(1 / 60);
      assert.deepEqual(result(), whenShown, hero.name);
    }
  }
});

test('the result view clears stray arrows without changing the battle state', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const hero = HERO_ROSTER.find(h => h.skill === 'barrage');
    const lesson = start(hero, 'watch', { team });
    run(lesson);
    const { world, round } = lesson;
    const shots = world.barrageArrows.slice();
    assert.ok(round.rival.dead && shots.length);
    assert.deepEqual(observedField(world, team).barrageArrows, []);
    assert.deepEqual(world.barrageArrows, shots);
    round.done = false;
    assert.ok(observedField(world, team).barrageArrows.length);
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

test('the rain drill breaks Lu Wu’s shield, then a real F only reaches the archer along joined water', () => {
  const hero = HERO_ROSTER.find(h => h.skill === 'pulse');
  for (const mode of ['watch', 'follow', 'realtime']) for (const team of [0, 1]) for (const coreMod of [0, 1, 2]) {
    const basic = start(hero, mode, { team, coreMod });
    assert.equal(comboKeys('pulse', basic.round), 'E → Q');
    assert.equal(basic.round.rear, undefined);
    const wet = start(hero, mode, { team, coreMod, skyIndex: basic.round.comparison.next });
    const dry = start(hero, mode, { team, coreMod, skyIndex: wet.round.comparison.next });
    assert.deepEqual(wet.world.mechs.map(m => [m.x, m.y]), dry.world.mechs.map(m => [m.x, m.y]));
    assert.equal(dry.round.comparison.next, 0);
    for (const lesson of [wet, dry]) {
      const { world, round: { rival, rear } } = lesson;
      assert.equal(comboKeys('pulse', lesson.round), 'E → Q → F');
      assert.ok(rival.shieldTimer > 0 && !rear.shieldTimer);
      assert.ok(!hasWaterPath(world, rival, rear));
      run(lesson);
      assert.equal(rival.shieldTimer, 0);
      assert.ok(rival.hp < rival.maxHp);
      assert.ok(lesson.pilot.skillCooldowns.every(cd => cd > 0));
      assert.equal(hasWaterPath(world, rival, rear), lesson === wet);
      assert.equal(rear.hp < rear.maxHp, lesson === wet);
      assert.equal(world.practice.echoHits || 0, lesson === wet ? 1 : 0);
    }
  }
});

test('the same shore, opponent and key sequence produce a tighter three-arrow fan after dark', () => {
  const hero = HERO_ROSTER.find(h => h.skill === 'barrage');
  for (const team of [0, 1]) for (const frontline of [false, true]) for (const mode of ['watch', 'follow', 'realtime']) {
    const day = start(hero, mode, { team, frontline });
    const night = start(hero, mode, { team, frontline, skyIndex: day.round.comparison.next });
    assert.equal(night.round.comparison.next, 0);
    assert.equal(glideSource(day.world, day.pilot), null);
    assert.equal(glideSource(night.world, night.pilot), 'night');
    assert.deepEqual(day.steps, night.steps);
    assert.deepEqual(day.world.mechs.map(m => [m.x, m.y]), night.world.mechs.map(m => [m.x, m.y]));
    for (const lesson of [day, night]) {
      run(lesson);
      assert.equal(lesson.fan.get(lesson.round.rival.id), lesson === day ? 1 : 3);
    }
  }
});
