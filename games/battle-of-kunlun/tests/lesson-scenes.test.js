import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER, TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { setPracticeFrame } from '../js/engine/world-camera.js';
import { isOnWater, viewSign } from '../js/core/valley.js';
import { LESSON_KEYS, buttonName } from '../js/engine/lesson-scenes.js';
import { ROUTES, lessonSubject } from '../js/engine/combo-routes.js';
import { ComboLesson, comboSteps } from '../js/engine/combo-lesson.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { lessonResult } from '../js/ui/lesson-result.js';

function play(hero, subject, skyIndex = 0, options = {}) {
  const { team = hero.idx % 2, coreMod = hero.idx % 3, mode = 'realtime' } = options;
  const world = createPracticeWorld({ scene: 'combo', heroIdx: hero.idx, subject, skyIndex, team, coreMod, teaching: true });
  options.arrange?.(world, world.practice.exchange.rival);
  const demo = new ComboLesson(world, mode);
  const { round, pilot } = demo;
  const id = [hero.name, subject, skyIndex, team, coreMod].join('/');
  const { lesson, rival } = round;
  assert.equal(lesson.subject, subject, id);
  assert.equal(pilot.coreMod, coreMod, id);
  assert.equal(world.soloAssist, false);
  const pads = [];
  const health = rival.hp;
  const wet = isOnWater(world, pilot);
  for (let i = 0; i < 900 && !round.done; i++) {
    const { index, next } = demo;
    if (demo.mode === 'follow' && demo.phase === 'cue') {
      const at = world.simTime;
      assert.equal(demo.press(next.slot === -1 ? 0 : -1), false);
      demo.advance(30);
      assert.equal(world.simTime, at);
      assert.ok(demo.press(next.slot), id);
    } else demo.advance(.04);
    if (demo.index > index) pads.push(next.key);
  }
  assert.equal(demo.phase, 'finished', id);
  assert.equal(demo.index, demo.steps.length, id);
  assert.equal(pads.join(''), demo.steps.map(step => step.key).join(''), id);
  assert.ok(!pilot.dead, id);
  assert.equal(rival.input.attackHeld, false, id);
  const before = lesson.before;
  const sign = team === TEAM_RED ? -1 : 1;
  const result = round.rear ? world.practice.echoHits || 0 : lessonResult(demo);
  assert.doesNotMatch(String(result), /undefined|NaN/, id);
  return {
    id, world, pilot, rival, pads, wet, result, ally: lesson.patient,
    walk: sign * (pilot.x - before?.x), push: sign * (rival.x - before?.foeX),
    heal: pilot.allyHealing || 0, harm: health - rival.hp, hits: round.hits,
    fan: demo.fan?.get(rival.id), saved: (lesson.patient?.hp || 0) - (before?.allyHp || 0),
    time: demo.lastCastAt, feat: pilot.featHits || 0,
  };
}

test('[slow] each basic and skill has one named button and a real target or change of state', () => {
  for (const hero of HERO_ROSTER) {
    for (const key of LESSON_KEYS) {
      assert.equal(lessonSubject(hero.skill, key), key);
      assert.ok(buttonName(hero.idx, LESSON_KEYS.indexOf(key) - 1));
      const ex = play(hero, key);
      assert.deepEqual(ex.pads, [key]);
      const { walk, harm, heal, saved, feat, ally, world, pilot } = ex;
      const rain = !ex.wet && isOnWater(world, pilot);
      assert.ok(harm > 0 || walk > 0 || heal > 0 || saved > 0 || feat || ally?.shieldTimer > 0 || rain, ex.id);
      if (key === 'J') assert.ok(harm > 0, ex.id);
      if (hero.skill === 'ghost' && key === 'F') assert.ok(walk > 164 && harm > 0);
      if (hero.skill === 'frost' && key === 'F') assert.ok(rain);
    }
  }
});

test('the result answers the specific question for a single cast or a full opening', () => {
  const result = (skill, key) => play(HERO_ROSTER.find(h => h.skill === skill), key).result;
  assert.match(result('stone', 'E'), /未得盾/);
  assert.match(result('stone', 'Q'), /成滩 1 处/);
  assert.match(result('stone', 'F'), /成滩 3 处/);
  assert.match(result('frost', 'Q'), /水道 .* 步/);
  assert.match(result('venom', 'E'), /拉近.*伤害/);
  assert.match(result('sniper', 'F'), /拉近/);
  for (const skill of ['flood', 'hunt']) assert.match(result(skill, 'Q'), /回血.*伤害/);
  for (const [skill, outcome] of [['stone', /落地得盾/], ['pulse', /合鼓命中/], ['frenzy', /截箭/], ['ghost', /中 5 刃/]]) {
    const heroIdx = HERO_ROSTER.find(h => h.skill === skill).idx;
    const world = createPracticeWorld({ heroIdx, scene: 'combo', teaching: true, team: TEAM_BLUE, coreMod: 0 });
    const demo = new ComboLesson(world, 'watch');
    for (let i = 0; i < 900 && !demo.round.done; i++) demo.advance(.04);
    assert.equal(demo.phase, 'finished', skill);
    assert.match(lessonResult(demo), outcome);
  }
});

test('switching the condition changes the thing the lesson promises, including a saved ally or missed pull', () => {
  for (const hero of HERO_ROSTER) {
    const a = play(hero, 'trait');
    const b = play(hero, 'trait', 1);
    assert.notEqual(a.result, b.result, a.id);
    switch (hero.skill) {
      case 'frenzy': case 'dance': case 'greed': assert.ok(a.heal > b.heal, a.id); break;
      case 'sniper': case 'coil': assert.ok(a.push < -70 && b.push === 0, a.id); break;
      case 'shield': assert.ok(a.harm && !b.harm && a.pilot.hp > b.pilot.hp); break;
      case 'ghost': assert.ok(a.hits === 5 && b.hits === 1); break;
      case 'frost': assert.ok(a.push > b.push && b.push > 0); break;
      case 'blaze': assert.ok(a.harm > 0 && !b.harm); break;
      case 'pulse': assert.ok(a.result > 0 && !b.result); break;
      case 'decoy': assert.ok(a.push < -50 && b.push > 0); break;
      case 'barrage': assert.ok(!a.wet && !b.wet && a.walk > b.walk); break;
      case 'stone': assert.ok(a.pilot.shieldTimer > 0 && !b.pilot.shieldTimer); break;
      case 'quill': case 'venom': case 'drought': assert.ok(a.harm > b.harm && b.harm, a.id); break;
      case 'warden': assert.ok(a.saved === 0 && b.saved < 0); break;
      case 'flood': assert.ok(a.pilot.hp > b.pilot.hp && a.push > b.push); break;
      case 'hunt': assert.ok(!a.pilot.skillCooldowns[0] && b.pilot.skillCooldowns[0] > 0); break;
      case 'longevity': assert.ok(!a.ally.dead && b.ally.dead); break;
      default: assert.fail(a.id);
    }
  }
});

test('[slow] each alternative has a different opening or finish, and follow-along reproduces the physical outcome', () => {
  for (const hero of HERO_ROSTER) {
    const routes = ROUTES[hero.skill];
    const sequences = new Set([comboSteps(hero.skill).map(x => x.key).join('')]);
    for (const subject of ['counter', 'special']) {
      assert.equal(lessonSubject(hero.skill, subject), subject);
      const { title, when } = routes[subject];
      assert.ok(title && when && title !== routes.combo.title && when !== routes.combo.when);
      const demo = play(hero, subject, 0, { mode: 'watch' });
      const follow = play(hero, subject, 0, { mode: 'follow' });
      const summary = x => [x.pads, x.result, x.hits, x.heal, x.feat, x.walk, x.push, x.time];
      assert.deepEqual(summary(demo), summary(follow), demo.id);
      assert.ok(demo.pads.length >= 2 && (demo.harm > 0 || demo.heal > 0), demo.id);
      sequences.add(demo.pads.join(''));
    }
    assert.equal(sequences.size, 3, hero.name);
  }
});

test('a lesson distinguishes a blocked shot from an equally long rain push using the exchange itself', () => {
  const dragon = HERO_ROSTER.find(h => h.skill === 'frost');
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const first = play(dragon, 'counter', 0, { team });
    const second = play(dragon, 'special', 0, { team });
    assert.match(first.result, /截箭.*推远/);
    assert.match(second.result, /借雨.*推远/);
    const noShot = play(dragon, 'counter', 0, { team, arrange: w => { w.barrageArrows.length = 0; } });
    assert.doesNotMatch(noShot.result, /截箭/);
    const river = play(dragon, 'special', 0, { team, arrange: (w, rival) => {
      const pilot = w.getLocalMech();
      const delta = team === TEAM_BLUE ? -275 : 275;
      pilot.x += delta;
      rival.x += delta;
      assert.ok(isOnWater(w, rival));
    } });
    assert.doesNotMatch(river.result, /借雨/);
    const route = (skill, subject) => play(HERO_ROSTER.find(h => h.skill === skill), subject, 0, { team }).result;
    assert.match(route('stone', 'counter'), /推开.*E 归山/);
    assert.match(route('pulse', 'counter'), /推开.*治疗/);
    assert.match(route('pulse', 'special'), /截箭/);
    assert.match(route('shield', 'special'), /推远.*护友/);
    assert.match(route('dance', 'counter'), /退.*治疗/);
    assert.match(route('dance', 'special'), /原地.*治疗/);
  }
});

test('turning away, stealing the back position, guarding the wounded and intercepting actually work from either seat', () => {
  const route = (skill, team, subject = 'counter') =>
    play(HERO_ROSTER.find(h => h.skill === skill), subject, 0, { team });
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const dash = route('ghost', team);
    assert.ok(dash.walk < -80 && dash.hits === 5);
    const fox = route('decoy', team);
    assert.ok(fox.walk > 180 && fox.push < -130);
    const stone = route('stone', team, 'special');
    assert.ok(stone.walk < -190 && stone.feat && stone.hits === 1);
    const retreat = route('barrage', team);
    const long = route('barrage', team, 'special');
    assert.ok(retreat.walk < -300 && long.walk > 300 && retreat.fan === 3 && long.fan === 3);
    assert.match(retreat.result, /拉开 .*Q 中 3 箭/);
    assert.match(long.result, /飞出 .*Q 中 3 箭/);
    assert.match(dash.result, /中 5 刃/);
    assert.match(stone.result, /取盾/);
    assert.match(fox.result, /绕后推回/);
    assert.ok(route('hunt', team).feat > 0);
    assert.ok(route('pulse', team, 'special').hits === 2);
    assert.ok(route('shield', team).saved > 0);
    assert.ok(route('greed', team).heal > 0);
  }
  for (const value of ['JQ', 'QE', 'q', '', -1, 'toString', '__proto__', undefined]) {
    assert.equal(lessonSubject('ghost', value), undefined);
  }
});

test('a long retreat, shove or return stays between the side controls without pulsing the zoom', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    for (const [skill, subject] of [['quill', 'special'], ['barrage', 'counter'], ['pulse', 'F'], ['flood'], ['greed', 'trait']]) {
      const world = createPracticeWorld({
        scene: 'combo', heroIdx: HERO_ROSTER.find(h => h.skill === skill).idx, subject, team, coreMod: 0, teaching: true,
      });
      const demo = new ComboLesson(world, 'realtime');
      world._viewLogicalW = 1600;
      world._viewLogicalH = 900;
      world._aimWindow = { left: .349, right: .639 };
      world.setCameraMode('clear');
      setPracticeFrame(world);
      world.snapCameraToLocal();
      for (let frame = 0; frame < 760 && !demo.round.done; frame++) {
        const zoom = world.camZoom;
        demo.advance(1 / 60);
        for (const unit of world.mechs) {
          const x = 240 + viewSign(team) * (unit.x - world.camX) * .3 * world.camZoom;
          assert.ok(x > 162 && x < 340, skill + ' at ' + x);
        }
        assert.ok(world.camZoom <= zoom + 1e-7);
      }
      assert.equal(demo.phase, 'finished');
    }
  }
});
