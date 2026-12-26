import test from 'node:test';
import assert from 'node:assert/strict';
import { FANG_LAND_SECONDS, TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { localBattleLog, recordHunt } from '../js/core/battle-log.js';
import { handleMechDeath } from '../js/engine/death-respawn.js';
import { damageNeutral, stepNeutrals } from '../js/engine/neutrals.js';
import { SimulationWorld } from '../js/engine/world.js';
import { handleNetMessage } from '../js/net/messages.js';
import { sendBattleUpdates } from '../js/net/events.js';
import { describeEntry, matchFilter } from '../js/ui/battle-log.js';

function game(localPlayerId = 0) {
  const w = new SimulationWorld();
  w.startMultiplayer({
    players: [
      { id: 0, heroIdx: 0, team: TEAM_BLUE, name: '房主' },
      { id: 1, heroIdx: 9, team: TEAM_RED, name: '来客' },
      { id: 2, heroIdx: 2, team: TEAM_BLUE, name: '同伴' },
    ],
    localPlayerId,
  });
  w.state = 'playing';
  return w;
}

test('a kill is recorded exactly once, independently of effects, respawns or player names', () => {
  const w = game();
  const local = w.getLocalMech();
  const rival = w.getHumanMech(1);
  w.simTime = 62.9;
  handleMechDeath(w, rival, local.id);
  handleMechDeath(w, rival, local.id);
  const rows = localBattleLog(w);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows, w.battleLogs[TEAM_RED]);
  assert.equal(rows[0].badge, 'first');
  const own = describeEntry(rows[0], local);
  assert.equal(own.time, '01:02');
  assert.equal(own.actor.text, '鸾鸟（我）');
  assert.equal(own.target.text, '敌方 鹿蜀');
  assert.equal(own.badge, '首杀');
  assert.equal(describeEntry(rows[0], rival).actor.side, 'enemy');
  assert.equal(describeEntry(rows[0], rival).target.side, 'ally');
  rival.name = '改名';
  assert.equal(JSON.stringify(rows).includes('来客'), false);
  assert.equal(describeEntry(rows[0], local).target.text, '敌方 鹿蜀');
  w.startSolo({ heroIdx: 2 });
  assert.deepEqual(localBattleLog(w), []);
});

test('a camp death uses sight at the hit, and a hidden attacker is never identified later', () => {
  const w = game();
  const pilot = w.getLocalMech();
  const camps = w.neutrals.filter(s => s.kind === 'blue_buff');
  w.hasSight = () => false;
  damageNeutral(w, camps[0], 5000, pilot.id);
  damageNeutral(w, camps[0], 5000, pilot.id);
  assert.equal(localBattleLog(w).length, 1);
  assert.equal(w.battleLogs[TEAM_RED].length, 0);
  w.hasSight = () => true;
  w.isMechStealthedFrom = () => true;
  damageNeutral(w, camps[1], 5000, pilot.id);
  w.isMechStealthedFrom = () => false;
  assert.equal(w.battleLogs[TEAM_RED].length, 1);
  assert.equal(w.battleLogs[TEAM_RED][0].actor, 'team');
  assert.equal(w.battleLogs[TEAM_BLUE][1].actor, pilot.heroIdx);
  const hidden = describeEntry(w.battleLogs[TEAM_RED][0], w.getHumanMech(1));
  assert.equal(hidden.actor.text, '敌方');
  assert.equal(hidden.target.text, '灌灌');
});

test('the slayer of Qiongqi and the enemy that won the fang are distinct public events', () => {
  const w = game();
  const boss = w.neutrals.find(s => s.kind === 'overlord');
  const thief = w.getHumanMech(1);
  Object.assign(boss, { alive: true, hp: 1 });
  w.hasSight = () => false;
  w.simTime = 45;
  damageNeutral(w, boss, 50, w.getLocalMech().id);
  w.simTime = 47;
  Object.assign(thief, { x: boss.x, y: boss.y, spawnProtectTimer: 0 });
  stepNeutrals(w, FANG_LAND_SECONDS - .05);
  assert.equal(localBattleLog(w).length, 1);
  stepNeutrals(w, .1);
  stepNeutrals(w, .1);
  const rows = localBattleLog(w);
  assert.deepEqual(rows.map(r => [r.kind, r.team, r.at]), [['boss', 0, 45], ['fang', 1, 47]]);
  assert.deepEqual(rows, w.battleLogs[TEAM_RED]);
  assert.equal(describeEntry(rows[1], thief).target.text, '穷奇牙');
  assert.equal(rows.filter(r => matchFilter(r, 'boss')).length, 2);
  assert.equal(rows.filter(r => matchFilter(r, 'wild')).length, 0);
});

test('soldiers, defenses and beasts get the right attribution without granting a false hero kill', () => {
  const w = game();
  const local = w.getLocalMech();
  for (const [index, fieldSource] of ['minion', 'defense', 'wild'].entries()) {
    const victim = w.getHumanMech(index);
    handleMechDeath(w, victim, null, '', 'cut', {
      ownerTeam: index < 2 ? 1 - victim.team : null, fieldSource,
      campKind: fieldSource === 'wild' ? 'tyrant' : undefined,
    });
  }
  const results = localBattleLog(w).map(row => describeEntry(row, local));
  assert.deepEqual(results.map(r => r.actor.text), ['敌方 小兵', '我方 防御设施', '烛龙']);
  assert.equal(results[2].actor.side, 'neutral');
  assert.deepEqual(w.teamKills, [1, 1]);
});

test('reliable side-specific batches have no gaps after unseen hunts or duplicates on repeat delivery', () => {
  const w = game();
  const guest = { connected: true, host: false, round: 7, match: {}, world: game(1) };
  const ally = { connected: true, host: false, round: 7, match: {}, world: game(2) };
  const messages = [];
  const host = { host: true, world: w, round: 7, transport: {
    clients: new Map([[1, { id: 1 }], [2, { id: 2 }]]),
    sendOnChannel(client, msg, reliable) {
      assert.equal(reliable, true);
      messages.push({ id: client.id, msg });
      for (let i = 0; i < 2; i++) handleNetMessage(client.id === 1 ? guest : ally, msg);
    },
  } };
  w.hasSight = () => false;
  recordHunt(w, w.neutrals[0], TEAM_BLUE, w.getLocalMech());
  sendBattleUpdates(host);
  assert.deepEqual(messages.map(m => m.id), [2]);
  for (let i = 0; i < 35; i++) {
    w.simTime += 2;
    recordHunt(w, w.neutrals.find(c => c.isBoss), TEAM_BLUE, w.getLocalMech());
  }
  handleMechDeath(w, w.getHumanMech(1), w.getLocalMech().id);
  sendBattleUpdates(host);
  sendBattleUpdates(host);
  assert.deepEqual(localBattleLog(ally.world), w.battleLogs[0]);
  assert.deepEqual(localBattleLog(guest.world), w.battleLogs[1]);
  assert.deepEqual(messages.map(m => m.msg.start), [0, 0, 24, 1, 25]);
  for (const { msg } of messages) {
    assert.equal('x' in msg.rows[0], false);
    assert.equal('name' in msg.rows[0], false);
  }
  const row = messages[1].msg.rows[0];
  const next = { type: 'battle-log', round: 7, start: 36, rows: [{ ...row, at: 75 }] };
  for (const patch of [{ round: 8 }, { start: 37 }, { rows: [row] }, { rows: [null] },
    { rows: [next.rows[0], { ...row, at: 76, target: 'unknown' }] },
    { rows: [{ ...row, at: 80, actor: '<script>' }] }, { rows: [{ ...row, at: 80, team: 2 }] }]) {
    handleNetMessage(guest, { ...next, ...patch });
    assert.equal(localBattleLog(guest.world).length, 36);
  }
  handleNetMessage(guest, next);
  assert.equal(localBattleLog(guest.world).length, 37);
});
