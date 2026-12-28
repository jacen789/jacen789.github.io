import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_ROSTER, WORLD_W, WORLD_H } from '../js/core/constants.js';
import { createMech } from '../js/engine/unit.js';
import { syncMechMaxHp } from '../js/engine/progression.js';
import { createPracticeWorld } from '../js/engine/practice.js';

// Isolate each opening on flat ground. There is no lesson or input
// script: run the ordinary combat controller and observe committed casts.
function duel(skill, team, distance, options = {}) {
  const idx = key => HERO_ROSTER.findIndex(h => h.skill === key);
  const w = createPracticeWorld({ heroIdx: idx(skill), team, coreMod: 0 });
  const me = w.getLocalMech();
  const sign = team ? -1 : 1;
  const face = team ? Math.PI : 0;
  function place(unit, along, across = 0) {
    const heading = unit.team === team ? face : Math.PI - face;
    Object.assign(unit, {
      x: WORLD_W / 2 + sign * along,
      y: WORLD_H / 2 + sign * (across - 530),
      angle: heading, targetAngle: heading, strideAngle: null, lastSpeed: 0, moveThrottle: 0,
      spawnProtectTimer: 0, attackCd: 0, combatDelay: 0, body: [],
    });
  }
  function add(playerId, name, side) {
    const heroIdx = idx(name);
    const unit = createMech({
      id: 'player_' + playerId, kind: 'remote', playerId, team: side, heroIdx, coreMod: 0,
      x: me.x, y: me.y, angle: face, name: HERO_ROSTER[heroIdx].name,
    });
    syncMechMaxHp(unit, true);
    return unit;
  }
  const rival = add(1, options.rival || 'blaze', 1 - team);
  const other = add(2, 'sniper', 1 - team);
  const friend = add(3, 'frost', team);
  Object.assign(w, { obstacles: [], structures: [], neutrals: [], barrageArrows: [], zones: [], aiEnabled: true });
  place(me, 0);
  place(rival, distance);
  w.mechs = [me, rival];
  if (options.buddy) {
    place(friend, ...options.buddy);
    friend.hp = friend.maxHp * (options.injury || .45);
    w.mechs.push(friend);
  }
  if (options.relay) {
    const via = add(4, 'warden', team);
    place(via, ...options.relay);
    w.mechs.push(via);
  }
  if (options.another) {
    place(other, ...options.another);
    w.mechs.push(other);
  }
  if (options.wet) {
    w.streams.push({
      x1: me.x, y1: me.y, x2: rival.x, y2: rival.y, radius: 110,
      remaining: 0, life: 6, team, owner: me.id,
    });
  }
  if (options.cpu) Object.assign(me, { kind: 'bot', abilityCooldown: 0 });
  if (options.hp) me.hp = me.maxHp * options.hp;
  w.practice.liveCooldowns = true;
  const moves = [];
  let tick = 0;
  w.practice.attempt = { record(world, actor, slot) {
    if (actor === me) moves.push({
      key: 'JQEF'[slot + 1], tick, gap: Math.round(Math.hypot(me.x - rival.x, me.y - rival.y)),
      air: me.dashTimer > 0, direction: Math.cos(me.castAimAngle) * sign,
    });
  } };
  function play(count = 100) {
    for (let n = 0; n < count; n++, tick++) w.simulate(1 / 60);
    return moves.filter(move => move.key !== 'J').map(move => move.key).join('');
  }
  return { w, me, rival, friend, face, play, place, moves };
}

// Only the opener is asserted here. A fixed continuation would turn
// the examples into scripts even after the opponent or ally has moved.
const openings = {
  frenzy: [[210, {}, 'F'], [211, { buddy: [143, 71] }, 'Q']],
  sniper: [[238, {}, 'E'], [238, { wet: true }, 'F']],
  shield: [[126, {}, 'E'], [332, {}, 'F']],
  ghost: [[126, {}, 'Q'], [195, {}, 'E']],
  frost: [[238, {}, 'Q'], [238, { wet: true }, 'E']],
  blaze: [[126, {}, 'E'], [408, {}, 'Q']],
  pulse: [[210, {}, 'E'], [147, { hp: .51 }, 'F']],
  decoy: [[147, {}, 'Q'], [147, { hp: .51 }, 'E']],
  barrage: [[126, {}, 'Q'], [332, { wet: true }, 'E']],
  greed: [[126, {}, 'Q'], [225, { buddy: [-485, 20], relay: [-220, 0] }, 'E']],
  stone: [[263, {}, 'Q'], [263, { wet: true }, 'F'], [98, { rival: 'coil' }, 'E']],
  quill: [[149, {}, 'F'], [149, { rival: 'coil' }, 'E'], [276, {}, 'Q']],
  venom: [[238, {}, 'Q'], [238, { wet: true }, 'E'], [238, { rival: 'coil', wet: true }, 'Q']],
  drought: [[238, {}, 'Q'], [238, { wet: true }, 'E']],
  warden: [[126, {}, 'E'], [260, {}, 'Q']],
  flood: [[238, {}, 'E'], [238, { wet: true }, 'Q']],
  coil: [[126, {}, 'F'], [332, {}, 'Q']],
  hunt: [[126, {}, 'E'], [260, {}, 'Q']],
  dance: [[213, { buddy: [140, 69] }, 'Q'], [143, { buddy: [-141, 96] }, 'E'], [207, { buddy: [52, 77] }, 'F']],
  longevity: [[147, { buddy: [-142, 91] }, 'E'], [370, { buddy: [291, 62] }, 'Q']],
};

test('every beast changes its opening in response to the encounter, from either end of the map', () => {
  assert.deepEqual(Object.keys(openings).sort(), HERO_ROSTER.map(h => h.skill).sort());
  for (const [skill, cases] of Object.entries(openings)) {
    for (const team of [0, 1]) {
      for (const [distance, options, expected] of cases) {
        const field = duel(skill, team, distance, options);
        const played = field.play(56);
        assert.equal(played[0], expected, JSON.stringify({ skill, team, distance, options, played }));
      }
    }
  }
});

test('the AI sets the focus with its feet and releases the fish volley before landing', () => {
  for (const team of [0, 1]) {
    for (const cpu of [false, true]) {
      const recon = duel('ghost', team, 100, { cpu });
      const fish = duel('barrage', team, 339, { wet: true, cpu });
      assert.ok(recon.play(51).startsWith('QE'));
      const [step, fan] = recon.moves.filter(event => event.key !== 'J');
      assert.ok(step.direction < -.97 && fan.tick > step.tick && Math.abs(fan.gap - 188) < 25);
      assert.ok(fish.play(45).startsWith('EQ'));
      const [leap, volley] = fish.moves.filter(event => event.key !== 'J');
      assert.ok(leap.direction > .97 && volley.tick > leap.tick && volley.air && volley.gap < 172);
      assert.ok(fish.rival.hp < fish.rival.maxHp);
      const crowded = duel('barrage', team, 339, { wet: true, cpu, another: [316, 108] });
      crowded.play(26);
      assert.ok(!crowded.moves.some(event => event.key === 'E' && event.direction > .75));
    }
  }
});

test('a forward stone and a rear stone produce opposite landings with the same Q then E and a real shield', () => {
  for (const team of [0, 1]) {
    for (const [rival, gap, dir] of [['barrage', 263, 1], ['coil', 156, -1]]) {
      const scene = duel('stone', team, gap, { rival });
      const start = scene.me.x;
      assert.equal(scene.play(46), 'QE');
      const [q, e] = scene.moves.filter(m => m.key !== 'J');
      assert.ok(q.direction * dir > .95 && e.direction * dir > .95 && e.tick - q.tick >= 19);
      assert.ok((scene.me.x - start) * dir * (team ? -1 : 1) > 130);
      assert.ok(scene.me.shieldTimer > 1 && scene.me.featHits > 0);
    }
  }
});

test('a quill can retreat, turn a new line of fire and recall barbs without spending the opening shot', () => {
  const { play, me, rival, moves } = duel('quill', 1, 149);
  assert.ok(play(43).startsWith('FE'));
  const [flight, leap] = moves.filter(m => m.key !== 'J');
  assert.ok(leap.direction < -.9 && leap.tick > flight.tick && leap.tick < flight.tick + 42);
  assert.ok(me.featHits > 0 && rival.hp < rival.maxHp);
});

test('the dancer lands by the wounded ally or peels first when a pursuer stands on the other side', () => {
  for (const [d, buddy, start, facing] of [[210, [140, 68], 'QF', 1], [153, [-145, 99], 'EQ', -1]]) {
    const { play, friend, moves } = duel('dance', 1, d, { buddy });
    const prior = friend.hp;
    assert.ok(play(65).startsWith(start));
    assert.ok(moves.find(m => m.key === 'Q').direction * facing > .36);
    assert.ok(friend.hp > prior + 10);
  }
});

test('a warning can cover a setup, but the warned strike must be a separate release', () => {
  for (const skill of ['ghost', 'decoy', 'barrage']) {
    const { play, moves } = duel(skill, 1, 157, { cpu: true });
    play(130);
    const arts = moves.filter(m => m.key !== 'J');
    const finish = arts.find(m => m.key === 'F');
    assert.ok(finish && finish.tick > 48 && arts.find(m => m.key !== 'F' && m.tick < finish.tick), skill);
    assert.equal(new Set(arts.map(m => m.tick)).size, arts.length);
  }
});

test('a visible coiled hook gives the porcupine time to react, but it will not dash into a dead end', () => {
  for (const team of [0, 1]) {
    const { w, me, rival } = duel('quill', team, 419, { rival: 'coil' });
    const sign = team ? -1 : 1;
    const plan = () => w.ai.decideForMech(w, me);
    let seen = false;
    w.hasSight = () => seen;
    Object.assign(rival, { coilRest: .35, tailReadyTimer: 0 });
    w.simTime = 1;
    assert.ok(!plan().skill2);
    seen = true;
    w.simTime = 1.1;
    assert.ok(!plan().skill2);
    w.simTime = 1.15;
    assert.ok(!plan().skill2);
    w.simTime = 1.24;
    const exit = plan();
    assert.ok(exit.skill2 && Math.cos(exit.skillAim2) * sign < -.99);
    seen = false;
    w.simTime = 1.25;
    assert.ok(!plan().skill2);
    w.obstacles = [{ x1: me.x - sign * 54, x2: me.x - sign * 54, y1: me.y - 259, y2: me.y + 259, r: 25 }];
    seen = true;
    for (let i = 0; i < 15; i++) {
      w.simTime += 1 / 60;
      assert.ok(!plan().skill2);
    }
  }
});

test('a wounded friend beyond the song radius receives the opening heal only through a living relay', () => {
  for (const relay of [undefined, [-193, 0]]) {
    const { play, friend } = duel('greed', 0, 183, { buddy: [-389, 0], relay });
    const start = friend.hp;
    const first = play(2);
    if (relay) {
      assert.equal(first, 'E');
      assert.ok(friend.hp > start + 20);
    } else {
      assert.notEqual(first, 'E');
      assert.ok(friend.hp < start + 1);
    }
  }
});
