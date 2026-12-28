import test from 'node:test';
import assert from 'node:assert/strict';
import { getHeroKit, HERO_ROSTER } from '../js/core/constants.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { MOUNTAIN_PASSES, acrossPass } from '../js/core/mountain-passes.js';
import { updatePasses } from '../js/engine/mountain-work.js';
import { SimulationWorld } from '../js/engine/world.js';
import { HudView } from '../js/ui/hud.js';
import { skyCue } from '../js/ui/hud-skills.js';

function setup(skill) {
  const w = new SimulationWorld();
  w.startSolo({ heroIdx: HERO_ROSTER.findIndex(h => h.skill === skill), team: 0 });
  const me = w.getLocalMech(), enemy = w.mechs.find(m => m.team !== me.team);
  Object.assign(me, { x: 650, y: 900, spawnProtectTimer: 0, angle: 0, targetAngle: 0 });
  Object.assign(enemy, { x: 810, y: 900, spawnProtectTimer: 0 });
  Object.assign(w, { mechs: [me, enemy], neutrals: [], structures: [], minions: [], obstacles: [], bushes: [] });
  const cue = slot => skyCue(w, me, getHeroKit(me.heroIdx)[slot]);
  return { w, me, enemy, cue };
}

test('four conditions explain their effects in the score strip and a forecast never replaces the current sign', () => {
  const hud = new HudView(null);
  const data = {};
  hud.elClock = { classList: { toggle() {} }, setAttribute: (k, v) => { data[k] = v; }, removeAttribute: k => delete data[k] };
  hud.elForecast = {};
  hud.elGoal = {};
  const w = new SimulationWorld();
  w.startSolo({ heroIdx: 1, team: 0 });
  for (const [time, sign, hint] of [[6, '风', /下坡/], [38, '雷', /传/], [68, '雾', /涉水/], [94, '雪', /足迹/]]) {
    updateMatchWeather(w.weather, time);
    hud.syncHUD(w, { matchTimeMs: time * 1000 });
    assert.equal(data['data-weather'], sign);
    assert.match(hud.elGoal.textContent, hint);
    assert.ok(hud.elGoal.textContent.length <= 8);
    if (time === 38) assert.equal(hud.elForecast.textContent, '夜4s');
  }
  updateMatchWeather(w.weather, 13);
  hud.syncHUD(w, { matchTimeMs: 13000 });
  assert.equal(data['data-weather'], '风');
  assert.equal(hud.elForecast.textContent, '雨3s');
});

test('only the visible wet target in a real cast footprint can promise a pull, shield or damage bonus', () => {
  for (const [skill, slot, expected] of [
    ['sniper', 2, '拉回'], ['flood', 0, '水盾'], ['venom', 1, '强拉'], ['venom', 2, '增伤'], ['drought', 1, '蒸伤'],
  ]) {
    const { w, me, enemy, cue } = setup(skill);
    const pool = { x: enemy.x, y: enemy.y, radius: 240, delay: 0, life: 10, kind: 'flood' };
    w.zones.push(pool);
    assert.equal(cue(slot), expected, skill);
    if (skill === 'sniper') assert.equal(cue(0), '越墙');
    w.isMechStealthedFrom = unit => unit === enemy;
    assert.equal(cue(slot), '');
    w.isMechStealthedFrom = () => false;
    w.zones.push({ ...pool, kind: 'dry' });
    assert.equal(cue(slot), '');
    if (skill === 'sniper') {
      assert.equal(cue(0), '');
      enemy.voltStunTimer = 1;
      assert.equal(cue(2), '拉回');
    }
    enemy.x = me.x + 1200;
    assert.equal(cue(slot), '');
  }
});

test('dry reeds at a real footprint burn only before the rain and a reachable friendly bank offers a shield', () => {
  const bird = setup('blaze');
  bird.w.bushes = [{ x: bird.me.x + 72, y: bird.me.y, r: 65 }];
  assert.equal(bird.cue(1), '烧草');
  bird.w.weather.rain = 1;
  assert.equal(bird.cue(1), '');
  const stone = setup('stone');
  const bank = { x: stone.me.x + 315, y: stone.me.y, radius: 90, team: 0, kind: 'bank', life: 4, delay: 0 };
  stone.w.zones.push(bank);
  assert.equal(stone.cue(1), '石盾');
  bank.life = .05;
  assert.equal(stone.cue(1), '');
});

test('a live mountain change ripples once on the visible side, never on initial sync or across the map', () => {
  const { w, me, cue } = setup('stone');
  const [pass, far] = MOUNTAIN_PASSES;
  Object.assign(me, acrossPass(pass, 155));
  w.mechs = [me];
  updatePasses(w, far.bit, false);
  assert.equal(w.minimapPings.length, 0);
  updatePasses(w, pass.bit);
  assert.equal(w.minimapPings.length, 1);
  assert.equal(cue(0), '补山');
  updatePasses(w, pass.bit);
  assert.equal(w.minimapPings.length, 1);
  updatePasses(w, 0);
  assert.equal(w.minimapPings.length, 2);
  assert.equal(cue(0), '');
  updatePasses(w, far.bit);
  assert.equal(w.minimapPings.length, 2);
});
