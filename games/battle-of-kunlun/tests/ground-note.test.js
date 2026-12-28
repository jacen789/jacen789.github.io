import assert from 'node:assert/strict';
import test from 'node:test';
import { localBattleLog, validBattleEntry } from '../js/core/battle-log.js';
import { isOnWater, naturalWater } from '../js/core/valley.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { damageMech } from '../js/engine/damage.js';
import { SimulationWorld } from '../js/engine/world.js';
import { receiveBattleUpdates } from '../js/net/events.js';
import { selectFieldNotes, practiceForNote } from '../js/ui/field-notes.js';
import { matchFilter } from '../js/ui/battle-log.js';

function encounter(heroIdx = 12, wet = true, team = 0) {
  const w = new SimulationWorld();
  w.startMultiplayer({
    players: [
      { id: 0, heroIdx, team, coreMod: 2 },
      { id: 1, heroIdx: 9, team: 1 - team, coreMod: 2 },
    ], localPlayerId: 0,
  });
  w.state = 'playing';
  w.simTime = 136;
  const caster = w.getHumanMech(0), target = w.getHumanMech(1);
  const point = wet ? { x: 1111, y: 2266 } : { x: 1800, y: 1800 };
  for (const m of [caster, target]) Object.assign(m, point, { spawnProtectTimer: 0 });
  target.hp = 31.9;
  w.zones.push({ ...point, kind: wet ? 'flood' : 'bank', radius: 70, delay: 0, life: 3 });
  assert.equal(naturalWater(w.weather, point.x, point.y), !wet);
  assert.equal(isOnWater(w, point), wet);
  const strike = (opts, damage = 30) => damageMech(w, target, damage, caster.id, '术法', opts);
  return { w, caster, target, strike };
}

test('four mages read the surface on contact, reporting only this blow and the actual pair of damages', () => {
  for (const hero of [4, 5, 12, 13]) for (const wet of [true, false]) for (const side of [0, 1]) {
    const { w, caster, target, strike } = encounter(hero, wet, side);
    const favors = hero === 4 || hero === 12;
    const lethal = favors === wet;
    assert.equal(strike().killed, lethal);
    for (const local of [caster, target]) {
      const log = w.battleLogs[local.team];
      const entry = log.find(row => row.ground);
      assert.ok(validBattleEntry(entry, 0));
      assert.equal(matchFilter(entry, 'all'), false);
      assert.deepEqual(entry.ground, { defender: 9, hp: 32, damage: lethal ? 36 : 30, normal: lethal ? 30 : 36 });
      assert.equal(entry.target, wet ? 'wetted' : 'dried');
      const [note] = selectFieldNotes(log, local);
      assert.equal(note.time, '02:16');
      assert.ok(note.quote && note.chapter);
      assert.equal(note.event, lethal ? '击倒了鹿蜀' : '鹿蜀撑过了这一击');
      if (local === caster) assert.ok(note.idea.includes(favors ? '踏进水里' : '逼到干地'));
      else assert.ok(note.idea.includes(favors ? '往干地走' : '往有水的地方走'));
      assert.ok(note.idea.includes('受击前还剩 32'));
      assert.deepEqual(practiceForNote(note, local), { heroIdx: hero, scene: 'river', label: '试水陆' });
      assert.equal(note.side, local === caster ? '我' : '敌方');
    }
  }
});

test('natural tides, redundant water, dry cover, ordinary hits, grace and practice cannot counterfeit a turning point', () => {
  for (const kind of ['none', 'tide', 'overlap', 'basic', 'env', 'shield', 'grace', 'practice', 'capped', 'alive', 'fallen']) {
    const { w, target, caster, strike } = encounter();
    if (kind === 'none') w.zones[0].life = 0;
    if (kind === 'tide') {
      updateMatchWeather(w.weather, 47);
      for (const o of [target, caster, w.zones[0]]) Object.assign(o, { x: 2395, y: 2164 });
      assert.ok(naturalWater(w.weather, target.x, target.y));
    }
    if (kind === 'overlap') w.zones.push({ ...w.zones[0], kind: 'dry' });
    if (kind === 'shield') target.shieldTimer = 1;
    if (kind === 'grace') target.graceTimer = 1;
    if (kind === 'practice') w.practice = {};
    if (kind === 'alive') target.hp = 36.1;
    if (kind === 'fallen') target.hp = 30;
    if (kind === 'capped') target.hp = 48;
    strike({ dmgSource: kind }, kind === 'capped' ? 99 : 30);
    assert.equal(w.battleLogs.flat().filter(e => e.ground).length, 0, kind);
  }
});

test('the comparison consumes neither a salvo count nor another focus budget', () => {
  for (const hp of [32, 13.6, 10]) {
    const a = encounter(4), b = encounter(4);
    const readings = [a, b].map(({ w, caster, target, strike }, i) => {
      if (i) w.battleLogs = null;
      target.hp = hp;
      target.focusDamage = target.maxHp * .35 - 10;
      target.recentDamageTimer = .2;
      target._recentDamagers = new Map([['ally', w.simTime - .05]]);
      const salvo = new Map([[target.id, 1]]);
      const hit = strike({ salvo });
      assert.equal(salvo.get(target.id), 2);
      return [hit.dmg, hit.killed, target.hp, target.focusDamage, target.recentHits];
    });
    assert.deepEqual(readings[0], readings[1]);
    const rows = localBattleLog(a.w).filter(e => e.ground);
    assert.equal(rows.length, Number(hp === 13.6));
    if (rows.length) {
      const plain = encounter(4);
      plain.w.zones.length = 0;
      plain.target.hp = hp;
      plain.target.focusDamage = plain.target.maxHp * .35 - 10;
      plain.target.recentDamageTimer = .2;
      plain.target._recentDamagers = new Map([['ally', plain.w.simTime - .05]]);
      const hit = plain.strike({ salvo: new Map([[plain.target.id, 1]]) });
      assert.equal(rows[0].ground.normal, hit.dmg);
    }
  }
});

test('a hidden defender or caster is never identified by the extra account', () => {
  for (const unseen of [0, 1]) {
    const { w, strike } = encounter(13);
    w.hasSight = side => side !== unseen;
    strike();
    assert.equal(w.battleLogs[unseen].some(r => r.ground), false);
    assert.equal(w.battleLogs[1 - unseen].some(r => r.ground), true);
  }
});

test('reliable updates preserve typed evidence, reject mixed or implausible rows and discard free text', () => {
  const { w, strike } = encounter();
  strike();
  const row = localBattleLog(w).find(r => r.ground);
  const { w: guest } = encounter(13, false, 1);
  const client = { world: guest, host: false, match: {}, round: 4 };
  const send = entry => receiveBattleUpdates(client, { start: 0, rows: [entry], round: 4 });
  for (const override of [
    { actor: 6 }, { actor: 5 }, { kind: 'hero', target: 9, badge: '' }, { target: 'ultimate' },
    { target: 'dried' }, { ground: undefined }, { ground: null },
    ...[{ damage: 30 }, { defender: 20 }, { hp: -1 }, { hp: 32.01 }, { normal: 32 }, { damage: Infinity }]
      .map(change => ({ ground: { ...row.ground, ...change } })),
  ]) assert.equal(send({ ...row, ...override }), false);
  const exposed = { ...row, ground: { ...row.ground, raw: 'omit', x: 700 } };
  assert.equal(send(exposed), true);
  exposed.ground.damage = 4;
  assert.deepEqual(localBattleLog(guest), [row]);
  assert.equal(send(row), false);
});
