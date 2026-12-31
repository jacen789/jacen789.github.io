import test from 'node:test';
import assert from 'node:assert/strict';
import { getMechTier } from '../js/core/roster.js';
import { HERO_ROSTER, getHeroMaxHp } from '../js/core/constants.js';
import { createPracticeWorld, castPracticeSkill } from '../js/engine/practice.js';
import { botDifficulty } from '../js/engine/ai.js';
import { damageMech } from '../js/engine/damage.js';

const make = (team = 0, frontline = false, heroIdx = 17, coreMod = 0) =>
  createPracticeWorld({ team, frontline, heroIdx, coreMod, scene: 'combo' });

test('all twenty picks keep the selected seal, same spacing and two full-health sparring partners across team views', () => {
  for (const hero of HERO_ROSTER) for (const team of [0, 1]) for (const frontline of [false, true]) {
    const w = make(team, frontline, hero.idx, 2);
    const p = w.getLocalMech();
    const rival = w.practice.exchange.rival;
    assert.equal(w.mechs.length, 2);
    assert.equal(p.coreMod, 2);
    assert.equal(p.heroIdx, hero.idx);
    assert.equal(p.hp, p.maxHp);
    assert.equal(p.team, team);
    assert.equal(rival.team, 1 - team);
    assert.equal(rival.hp, rival.maxHp);
    assert.equal(rival.hp, frontline ? 205 : 145);
    assert.equal((rival.x - p.x) * (team ? -1 : 1), hero.role === 'marksman' ? 332 : 210);
    assert.equal(rival.y, p.y);
    assert.ok(!w.soloAssist && !w.neutrals.length && !w.minions.length);
    assert.equal(w.structures.filter(s => s.destroyed && s.lane === 'mid' && s.role === 'outer').length, 2);
    assert.equal(w.practice.exchange.hits, 0);
    assert.ok(!rival.input.attackHeld);
  }
});

test('real cooldowns prevent pounce spam, the fifth landed hit beats a marksman but not a warrior', () => {
  for (const team of [0, 1]) for (const hz of [24, 30, 60]) for (const frontline of [false, true]) {
    const w = make(team, frontline);
    const p = w.getLocalMech();
    const round = w.practice.exchange;
    const rival = round.rival;
    let recovered = 0;
    w.onLifeDrain = (hunter, prey, gain) => {
      if (hunter === rival && prey === p) recovered += gain;
    };
    const taps = [.26, .73, 1.18].map(t => Math.round(t * hz));
    const aim = team ? Math.PI : 0;
    assert.ok(castPracticeSkill(w, 0, aim, 120));
    const first = p.skillCooldowns[0];
    assert.ok(first > 4);
    assert.equal(castPracticeSkill(w, 0, aim, 120), false);
    assert.equal(p.skillCooldowns[0], first);
    for (let i = 0; i < 1.4 * hz && !rival.dead; i++) {
      if (taps.includes(i)) castPracticeSkill(w, -1, aim);
      if (i === Math.round(.8 * hz)) assert.ok(castPracticeSkill(w, 2, aim, 70));
      w.advanceFrame(1 / hz);
    }
    assert.ok(p.hp < 162 && !p.dead, 'a stationary target uses its own basic attack');
    assert.equal(round.hits, 5);
    assert.ok(round.firstAt > .2 && round.firstAt < .3);
    assert.ok(round.lastAt - round.firstAt > .85 && round.lastAt - round.firstAt < 1.05);
    assert.equal(rival.dead, !frontline);
    if (!frontline) {
      // The wounded marksman fires back on water. Only actual new HP
      // can be taken a second time, even on the lethal fifth contact.
      assert.ok(Math.abs(recovered - 5.28) < 1e-6, recovered);
      assert.equal(round.skill, 78);
      assert.ok(Math.abs(round.basic - (67 + recovered)) < 1e-6, 'exclude the final overkill');
    }
    assert.ok(!w.structures.some(s => s.targetId === p.id));
  }
});

test('a shield and a missed swing start no clock, damage at time zero and multiple hits in one step count exactly', () => {
  const w = make();
  const round = w.practice.exchange;
  const f = round.rival;
  const p = w.getLocalMech();
  const deal = () => damageMech(w, f, 10, p.id, '试招', { dmgSource: 'skill' });
  castPracticeSkill(w, -1, Math.PI);
  Object.assign(f, { shieldTimer: 1, shieldCharges: 1 });
  assert.ok(deal().blocked);
  assert.equal(round.hits, 0);
  assert.equal(round.firstAt, null);
  assert.ok(!f.input.attackHeld);
  deal();
  deal();
  w.simTime = .5;
  deal();
  assert.equal(round.firstAt, 0);
  assert.equal(round.lastAt, .5);
  assert.equal(round.hits, 3);
  assert.ok(f.input.attackHeld);
});

test('custom duels allow all mirrors at three real growth thresholds without changing a lesson', () => {
  for (const { idx } of HERO_ROSTER) for (const duelLevel of [1, 11, 21]) {
    const w = createPracticeWorld({ heroIdx: idx, team: idx % 2, scene: 'combo', rivalIdx: idx, duelLevel, coreMod: 1 });
    const { rival, level } = w.practice.exchange;
    const self = w.getLocalMech();
    assert.equal(level, duelLevel);
    assert.notEqual(self.team, rival.team);
    assert.equal(w.mechs.length, 2);
    for (const actor of [self, rival]) {
      assert.equal(actor.heroIdx, idx);
      assert.equal(getMechTier(actor).level, level);
      assert.equal(actor.hp, getHeroMaxHp(idx, actor.powerLen, actor === self ? 1 : 0));
      assert.equal(actor.hp, actor.maxHp);
    }
  }
  for (const teaching of [true, false]) {
    const w = createPracticeWorld({ heroIdx: 1, team: 0, scene: 'combo', teaching,
      rivalIdx: teaching ? 1 : 99, duelLevel: teaching ? 21 : 17 });
    assert.notEqual(w.practice.exchange.rival.heroIdx, 1);
    assert.equal(w.practice.exchange.level, 1);
  }
});

test('expert sparring starts on the first wound, respects the seal and cannot leak into a lesson', () => {
  const options = { scene: 'combo', heroIdx: 17, team: 1, coreMod: 0, rivalIdx: 6, duelLevel: 11,
    rivalDifficulty: 'expert', rivalCoreMod: 1 };
  const w = createPracticeWorld(options);
  const { rival } = w.practice.exchange;
  assert.equal(rival.coreMod, 1);
  assert.equal(rival.hp, getHeroMaxHp(6, rival.powerLen, 1));
  assert.equal(botDifficulty(w, rival), 'expert');
  assert.equal(botDifficulty(w, w.getLocalMech()), 'standard');
  const start = [rival.x, rival.y];
  for (let i = 0; i < 10; i++) w.advanceFrame(.025);
  assert.deepEqual([rival.x, rival.y], start);
  assert.ok(rival.skillCooldowns.every(cd => !cd));
  damageMech(w, rival, 10, w.localMechId, '试招', { dmgSource: 'skill' });
  for (let i = 0; i < 30; i++) w.advanceFrame(.025);
  assert.ok(rival.skillCooldowns.some(cd => cd > 0));
  const lesson = createPracticeWorld({ ...options, teaching: true });
  const fixed = lesson.practice.exchange.rival;
  assert.equal(fixed.coreMod, 0);
  assert.equal(botDifficulty(lesson, fixed), 'standard');
});
