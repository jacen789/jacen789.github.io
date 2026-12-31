import test from 'node:test';
import assert from 'node:assert/strict';
import { getHeroKit, HERO_ROSTER } from '../js/core/constants.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { MOUNTAIN_PASSES, acrossPass } from '../js/core/mountain-passes.js';
import { updatePasses } from '../js/engine/mountain-work.js';
import { SimulationWorld } from '../js/engine/world.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { syncLockWarning } from '../js/engine/objectives.js';
import { validEvent } from '../js/net/snapshot-decode.js';
import { processNetEvents } from '../js/net/events.js';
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
  assert.deepEqual(w.soundEvents.filter(e => e.type === 'mountainBreak'),
    [{ type: 'mountainBreak', arg: { x: pass.x, y: pass.y } }]);
});

test('only the team that sees a committed enemy ultimate hears it, including guests hearing a bot', () => {
  for (const visible of [true, false]) {
    const { w, me, enemy } = setup('flood');
    enemy.skillCooldowns[2] = 0;
    w.duelMode = true;
    w.hasSight = team => team === me.team && visible;
    const origin = { skill: enemy.ownSkill, x: enemy.x, y: enemy.y };
    assert.ok(activateHeroSkill(w, enemy, 2));
    assert.ok(!activateHeroSkill(w, enemy, 2));
    const audio = w.soundEvents.filter(s => s.type === 'enemyUlt');
    const cues = w.netEvents.filter(s => s.fx === 'ultCue');
    assert.equal(audio.length, +visible);
    assert.equal(cues.length, +visible);
    if (!visible) continue;
    assert.deepEqual(audio[0].arg, origin);
    const { fx, pid, x, y, val } = cues[0];
    const cue = { id: 1, k: 'fx', fx, who: pid, x, y, c: val };
    assert.ok(validEvent(cue));
    assert.ok(!validEvent({ ...cue, c: { ...val, heroIdx: 99 } }));
    assert.ok(!validEvent({ ...cue, c: { ...val, team: 2 } }));
    const heard = [];
    const ctrl = { world: w, seenEventId: 0, onSound: (...args) => heard.push(args) };
    processNetEvents(ctrl, [cue, cue]);
    processNetEvents(ctrl, [{ ...cue, id: 2, c: { ...val, team: me.team } }]);
    assert.deepEqual(heard, [['enemyUlt', origin]]);
  }
});

test('a new lock sounds once at the gate that acquired the local hero', () => {
  const { w, me, enemy } = setup('frost');
  const gate = { x: 400, y: 590, lockedTargetId: enemy.id };
  w.structures = [gate];
  syncLockWarning(w);
  gate.lockedTargetId = me.id;
  syncLockWarning(w);
  syncLockWarning(w);
  assert.deepEqual(w.soundEvents.filter(e => e.type === 'turretLock'),
    [{ type: 'turretLock', arg: { x: 400, y: 590 } }]);
});

test('a counter waits for an incoming visible arrow, and a volley needs actual overlap', () => {
  for (const [skill, cueText] of [['frenzy', '截箭'], ['shield', '反弹']]) {
    const { w, me, enemy, cue } = setup(skill);
    const shot = { x: me.x + 140, y: me.y, ownerTeam: enemy.team, dirX: -1, dirY: 0 };
    w.barrageArrows.push(shot);
    assert.equal(cue(1), cueText);
    shot.dirX = 1;
    assert.equal(cue(1), '');
    shot.dirX = -1;
    w.hasSight = () => false;
    assert.equal(cue(1), '');
    w.hasSight = () => true;
    // Guests receive heading instead of the velocity components.
    delete shot.dirX;
    delete shot.dirY;
    shot.angle = Math.PI;
    assert.equal(cue(1), cueText);
    shot.y += 50;
    assert.equal(cue(1), skill === 'shield' ? '' : cueText);
    shot.y = me.y;
    shot.stopDist = 62;
    assert.equal(cue(1), skill === 'shield' ? '' : cueText);
    shot.stopDist = 250;
    shot.pierce = true;
    assert.equal(cue(1), skill === 'shield' ? '' : cueText);
  }
  for (const [skill, cueText] of [['ghost', '交点'], ['decoy', '叠影'], ['hunt', '再扑']]) {
    const { w, me, enemy, cue } = setup(skill);
    const slot = skill === 'hunt' ? 2 : 1;
    const echo = { x: enemy.x + 12, y: me.y, owner: me.id };
    assert.equal(cue(slot), '');
    enemy.x = me.x + 188;
    enemy.lastSpeed = 0;
    enemy.hp = enemy.maxHp / 2;
    if (skill === 'decoy') w.decoys.push(echo);
    assert.equal(cue(slot), cueText, skill);
    w.isMechStealthedFrom = u => u === enemy;
    assert.equal(cue(slot), '');
    w.isMechStealthedFrom = () => false;
    enemy.spawnProtectTimer = 1;
    assert.equal(cue(slot), '');
    enemy.spawnProtectTimer = 0;
    if (skill === 'decoy') echo.owner = 'someone-else';
    else enemy.x += 400;
    assert.equal(cue(slot), '');
  }
});

test('the dragon only promises extra travel on water if the victim can actually slide that far', () => {
  const { w, me, enemy, cue } = setup('frost');
  me.y = enemy.y = 1700;
  assert.equal(cue(1), '');
  const pool = { x: enemy.x, y: enemy.y, team: me.team, radius: 200, delay: 0, life: 10, kind: 'flood' };
  w.zones.push(pool);
  assert.equal(cue(1), '推远');
  w.isMechStealthedFrom = u => u === enemy;
  assert.equal(cue(1), '');
  w.isMechStealthedFrom = () => false;
  w.zones.push({ ...pool, kind: 'ward', team: enemy.team });
  assert.equal(cue(1), '');
  w.zones.pop();
  w.obstacles.push({ x: enemy.x + 70, y: enemy.y, r: 32 });
  assert.equal(cue(1), '');
});

test('only a real second singer, a wounded ally or a partner in combat asks for assistance', () => {
  for (const [skill, cueText] of [['greed', '接力'], ['warden', '护阵'], ['longevity', '护命']]) {
    const { w, me, enemy, cue } = setup(skill);
    assert.equal(cue(1), '');
    const friend = { ...me, id: 'friend', x: me.x + 150, combatDelay: 2, hp: 18 };
    w.mechs.push(friend);
    if (skill === 'greed') {
      assert.equal(cue(1), '');
      w.mechs.push({ ...friend, id: 'far', x: me.x + 420 });
    }
    assert.equal(cue(1), cueText, skill);
    friend.dead = true;
    assert.equal(cue(1), '');
    assert.notEqual(enemy.team, me.team);
  }
});

test('the return must beat the expiry of the pins and a dance step needs a living dance', () => {
  for (const [skill, kind, slot, label] of [['dance', 'dance', 0, '踏拍'], ['quill', 'pin', 2, '收毫']]) {
    const { w, me, enemy, cue } = setup(skill);
    const z = { kind, life: 2, caster: me, team: me.team, x: me.x, y: me.y };
    w.zones.push(z);
    assert.equal(cue(slot), label);
    z.caster = enemy;
    assert.equal(cue(slot), '');
    z.caster = me;
    z.life = kind === 'pin' ? .5 : 0;
    assert.equal(cue(slot), '');
  }
});
