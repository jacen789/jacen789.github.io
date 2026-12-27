import test from 'node:test';
import assert from 'node:assert/strict';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';
import { stepUnitDash } from '../js/engine/unit.js';
import { finishLanding } from '../js/engine/skill-executors.js';
import { initArenaNeutrals } from '../js/engine/objectives.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { TrainingGround } from '../js/ui/practice.js';
import { processNetEvents } from '../js/net/events.js';

function duel(cover = 'river', team = 0, frontline = false, heroIdx = 17) {
  const w = createPracticeWorld({ heroIdx, team, cover, frontline, coreMod: 0, scene: 'combo' });
  const [hunter, rival] = w.mechs;
  return { w, hunter, rival, guard: w.minions[0] };
}

test('the actual tap sequence bites a sliding guard until it leaves the way', () => {
  for (const team of [0, 1]) for (const frontline of [true, false]) for (const rate of [30, 60]) {
    for (const cover of ['river', 'bank']) for (const wait of [0, .1, .2]) {
      const { w, hunter, rival, guard } = duel(cover, team, frontline);
      assert.equal(guard.team, rival.team);
      assert.equal(guard.ranged, false);
      assert.equal(rival.hp, rival.maxHp);
      assert.ok(castPracticeSkill(w, 0));
      for (let i = 0; i < Math.ceil(.24 * rate) + wait * rate; i++) w.advanceFrame(1 / rate);
      assert.equal(hunter.landing, null);
      const before = [guard.hp, rival.hp];
      assert.ok(castPracticeSkill(w, -1));
      w.advanceFrame(1 / rate);
      const through = wait >= (cover === 'bank' ? .2 : .1);
      const context = JSON.stringify({ team, frontline, rate, cover, wait });
      assert.equal(rival.hp < before[1], through, context);
      assert.equal(guard.hp < before[0], !through, context);
      const trial = { world: w, help: {}, resume() {} };
      TrainingGround.prototype.exchangeFeedback.call(trial, hunter, w.practice.exchange);
      assert.equal(trial.help.textContent === '蛫挡下虎齿', !through, context);
      assert.equal(w.practice.exchange.hits, through ? 2 : 1);
    }
  }
  for (const { w } of [duel('open'), duel('bank', 0, false, 0), duel('bad')]) {
    assert.equal(w.minions.length, 0);
    assert.equal(w.practice.exchange.cover, 'open');
  }
});

function landing({ w, hunter }, before = () => {}) {
  assert.ok(activateHeroSkill(w, hunter, 0, 0));
  for (let i = 0; i < 15; i++) stepUnitDash(w, hunter, 1 / 60);
  before();
  finishLanding(w, hunter);
}

test('only a damaging hit on a beast opens the line, respecting ward, cover, immunity and team', () => {
  for (const mode of ['hit', 'shield', 'miss', 'wall', 'ward', 'ally']) {
    const state = duel();
    const { w, guard, hunter, rival } = state;
    landing(state, () => {
      // Move out of melee overlap. A turn at the last instant must not
      // rotate the wave away from the original axis of the leap.
      guard.x = hunter.x + 80;
      guard.y = hunter.y + 25;
      hunter.angle = Math.PI / 2;
      if (mode === 'miss') rival.x += 400;
      if (mode === 'shield') rival.shieldTimer = 3;
      if (mode === 'wall') w.obstacles = [{ x: hunter.x + 40, y: hunter.y + 12, r: 9 }];
      if (mode === 'ward') w.zones.push({ kind: 'ward', team: guard.team, x: guard.x, y: guard.y, radius: 60, delay: 0, life: 2 });
      if (mode === 'ally') guard.team = hunter.team;
    });
    assert.equal(guard.pushTime > 0, mode === 'hit', mode);
    assert.equal(rival.hp < rival.maxHp, mode !== 'miss' && mode !== 'shield', mode);
    if (mode === 'hit') {
      assert.ok(Math.abs(guard.pushX) < .01);
      assert.ok(guard.pushY > 0);
    }
    assert.equal(w.shockwaves.filter(q => q.style === 'hunt_q').length, 1, mode);
  }
});

test('a pack scatters to opposite sides while both bosses stand their ground', () => {
  const state = duel('open');
  const { w, hunter } = state;
  initArenaNeutrals(w);
  const pack = w.neutrals.filter(n => n.isBoss || n.kind === 'flood_ape' || n.kind === 'young_ape');
  assert.equal(pack.filter(n => n.isBoss).length, 2);
  w.neutrals = pack;
  landing(state, () => {
    for (const [i, unit] of pack.entries()) {
      const x = hunter.x + 55, y = hunter.y + (i % 2 ? 50 : -50);
      Object.assign(unit, { x, y, homeX: x, homeY: y, alive: true, hp: unit.maxHp });
    }
  });
  for (const [i, unit] of pack.entries()) {
    if (unit.isBoss) assert.ok(!unit.pushTime, unit.kind);
    else assert.ok(unit.pushTime > 0 && Math.sign(unit.pushY) === (i % 2 ? 1 : -1), unit.kind);
  }
});

test('a repeated guest packet produces one landing without applying its damage twice', () => {
  const state = duel();
  state.w.duelMode = true;
  landing(state);
  const wave = state.w.netEvents.find(e => e.fx === 'wave' && e.val.style === 'hunt_q');
  assert.ok(wave);
  const { w, guard, rival } = duel();
  const ctrl = { world: w, seenEventId: 0 };
  const events = [{ id: 1, k: 'fx', fx: wave.fx, c: wave.val, x: wave.x, y: wave.y }];
  const hp = [rival.hp, guard.hp];
  processNetEvents(ctrl, events);
  processNetEvents(ctrl, events);
  assert.equal(w.shockwaves.filter(q => q.style === 'hunt_q').length, 1);
  assert.deepEqual([rival.hp, guard.hp], hp);
  assert.ok(!guard.pushTime);
});
