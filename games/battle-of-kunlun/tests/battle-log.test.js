import { isShellGuard, isWingfish } from '../js/core/lanes.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FANG_LAND_SECONDS, TEAM_BLUE, TEAM_RED } from '../js/core/constants.js';
import { formatElapsed } from '../js/core/battle-guide.js';
import { damageMech } from '../js/engine/damage.js';
import { damageMinion, deployFormation, stepLane } from '../js/engine/minions.js';
import { damageStructure } from '../js/engine/objectives.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { isFieldNote, practiceForNote, selectFieldNotes } from '../js/ui/field-notes.js';
import { localBattleLog, recordHunt, validBattleEntry } from '../js/core/battle-log.js';
import { handleMechDeath } from '../js/engine/death-respawn.js';
import { damageNeutral, stepNeutrals } from '../js/engine/neutrals.js';
import { SimulationWorld } from '../js/engine/world.js';
import { handleNetMessage } from '../js/net/messages.js';
import { receiveBattleUpdates, sendBattleUpdates } from '../js/net/events.js';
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

test('real charges, direct stones and skipped stones tell both teams who struck the last blow', () => {
  for (const seat of [0, 1]) for (const [code, name, action] of [
    ['ram', '蛫', '顶撞'], ['sweep', '蠃鱼', '扑击'], ['throw', '举父', '掷石'], ['skip', '举父', '水漂'],
  ]) {
    const w = game(seat);
    const hero = w.getLocalMech();
    const foe = 1 - hero.team;
    Object.assign(hero, { x: 1800, y: 1800, hp: 1, spawnProtectTimer: 0, lastSpeed: 0 });
    Object.assign(w, { nextWave: Infinity, minions: [], state: 'playing' });
    w.wave = 1;
    deployFormation(w, foe, 1700);
    const attacker = w.minions.find(u => code === 'ram' ? isShellGuard(u) : code === 'sweep' ? isWingfish(u) : u.ranged);
    w.minions = [attacker];
    // A close stone connects directly even in the river.
    Object.assign(attacker, { x: code === 'skip' ? 1590 : attacker.ranged ? 1710 : 1740, y: 1800 });
    stepLane(w, 1 / 60, damageMech, damageStructure);
    if (code === 'skip') hero.x += 89;
    stepBarrageArrows(w, .8);
    assert.ok(hero.dead);
    assert.equal(w.fieldScore[foe].minionKills, 1);
    const [row] = localBattleLog(w);
    assert.equal(row.minionStrike, code);
    assert.equal(row.actor, 'minion');
    assert.ok(validBattleEntry(row, 0));
    assert.equal(describeEntry(row, hero).actor.text, '敌方 ' + name);
    assert.equal(describeEntry(row, w.getHumanMech(foe)).actor.text, '我方 ' + name);
    assert.equal(describeEntry(row, hero).badge, action);
    assert.deepEqual(w.battleLogs[0], w.battleLogs[1]);

    const guest = { host: false, round: 2, match: {}, world: game(seat) };
    const msg = { round: 2, start: 0, rows: [row] };
    assert.ok(receiveBattleUpdates(guest, JSON.parse(JSON.stringify(msg))));
    assert.deepEqual(localBattleLog(guest.world), [row]);
    const [entry] = selectFieldNotes(localBattleLog(guest.world), guest.world.getLocalMech());
    assert.equal(entry.name, name);
    assert.ok(entry.event.includes(action));
    assert.equal(entry.chapter, code === 'ram' ? '中山经' : '西山经');
    assert.deepEqual(selectFieldNotes([row], w.getHumanMech(foe)), []);
  }
});

test('a named blow is optional and only belongs to a minion defeat, even across a mixed batch', () => {
  const ctrl = { host: false, round: 3, match: {}, world: game(1) };
  const old = { kind: 'hero', at: 20, actor: 'minion', badge: '', target: 9, team: 1 };
  const hit = { ...old, minionStrike: 'throw' };
  assert.equal(describeEntry(old, ctrl.world.getLocalMech()).actor.text, '敌方 小兵');
  for (const edit of [{ actor: 0 }, { actor: 'defense' }, { minionStrike: 'bogus' }, { minionStrike: null },
    { minionStrike: ['skip'] }, { kind: 'note', actor: 0, target: 'ultimate' }, { badge: 'first' }]) {
    const rows = [old, { ...hit, ...edit }];
    assert.equal(receiveBattleUpdates(ctrl, { round: 3, start: 0, rows }), false);
    assert.deepEqual(localBattleLog(ctrl.world), []);
  }
  const rows = [old, hit, { ...hit, at: 27, minionStrike: 'skip' }, { ...hit, at: 43 }];
  assert.ok(receiveBattleUpdates(ctrl, { round: 3, start: 0, rows }));
  const notes = selectFieldNotes(localBattleLog(ctrl.world), ctrl.world.getLocalMech());
  assert.equal(notes.length, 1);
  assert.match(notes[0].event, /水漂/);
  assert.equal(notes[0].time, formatElapsed(27));
});

test('animal readings use personal encounters, one per species, without extra log or network events', () => {
  const w = game();
  const hero = w.getLocalMech();
  const ally = w.getHumanMech(2);
  const rival = w.getHumanMech(1);
  w.hasSight = () => false;
  const raw = localBattleLog(w);
  for (const camp of w.neutrals) {
    w.simTime += 11;
    Object.assign(camp, { alive: true, hp: 3, respawnTimer: 0 });
    damageNeutral(w, camp, 30, hero.id);
  }
  assert.equal(raw.length, w.neutrals.length);
  assert.ok(raw.every(r => r.kind === 'wild' || r.kind === 'boss'));
  const notes = selectFieldNotes(raw, hero);
  assert.deepEqual(notes.map(x => x.name).sort(), ['长右', '狸力', '何罗鱼', '灌灌', '狌狌', '烛龙', '穷奇'].sort());
  const fish = notes.find(x => x.name === '何罗鱼');
  assert.match(fish.quote, /一首而十身/);
  assert.match(fish.idea, /石滩/);
  assert.ok(notes.every(x => x.chapter && x.quote && x.idea && x.event === '你击败了它'));
  assert.deepEqual(selectFieldNotes(raw, ally), []);
  assert.deepEqual(selectFieldNotes(w.battleLogs[rival.team], rival), []);
  const alias = { ...hero, team: rival.team };
  assert.deepEqual(selectFieldNotes(raw, alias), []);
  const death = { at: 120, kind: 'hero', actor: 'earth_boar', team: ally.team, target: ally.heroIdx, badge: '' };
  assert.ok(isFieldNote(death, ally));
  assert.ok(!isFieldNote(death, hero));
  assert.match(selectFieldNotes([...raw, death], ally)[0].event, /击倒了你/);
  const ult = { at: 121, kind: 'note', actor: hero.heroIdx, team: hero.team, target: 'ultimate' };
  assert.equal(selectFieldNotes([...raw, ult], hero)[0].actor, hero.heroIdx);
});

test('the first personal last hit on each species opens a page without broadcasting farm', () => {
  const w = game();
  const owner = w.getHumanMech(0), guest = w.getHumanMech(1), friend = w.getHumanMech(2);
  const bot = w.mechs.find(m => m.team === guest.team && m.kind === 'bot');
  w.hasSight = () => true;
  w.minions.length = 0;
  for (const killer of [owner, guest]) {
    const enemy = 1 - killer.team;
    const teamLog = w.battleLogs[killer.team];
    for (let i = 0; i < 3; i++) {
      w.simTime = 12 + i * 10;
      w.wave = 1;
      deployFormation(w, enemy, 1200);
      for (const soldier of w.minions.slice(-5)) {
        const target = { x: soldier.x, y: soldier.y, spawnProtectTimer: 0 };
        Object.assign(killer, target);
        if (killer === owner) Object.assign(friend, target);
        damageMinion(w, soldier, 5, killer.team, killer);
        assert.ok(soldier.alive);
        damageMinion(w, soldier, 1000, killer.team, i === 0 ? null : killer);
        assert.ok(!soldier.alive);
      }
      assert.equal(teamLog.length, i ? 3 : 0);
    }
    assert.ok(teamLog.every(row => row.at === 22 && row.kind === 'note' && validBattleEntry(row, 0)));
    assert.ok(!teamLog.some(row => matchFilter(row, 'all')));
    assert.ok(teamLog.every(row => isFieldNote(row, killer) && !isFieldNote(row, friend)));
    assert.equal(selectFieldNotes(teamLog, friend).length, 0);
    assert.equal(selectFieldNotes(teamLog, { ...killer, team: enemy }).length, 0);
    const entries = selectFieldNotes(teamLog, killer);
    assert.deepEqual(entries.map(e => e.name), ['蛫', '蠃鱼', '举父']);
    assert.match(entries[1].quote, /鱼身而鸟翼/);
    assert.equal(practiceForNote(entries[1], killer).scene, 'defense');
    assert.ok(entries.every(e => e.event === '你完成了补刀' && e.side === '兵线'));
  }
  const allyRows = w.battleLogs[owner.team];
  const received = { host: false, round: 7, match: {}, world: game(1) };
  const message = { round: 7, start: 0, rows: w.battleLogs[guest.team] };
  assert.ok(receiveBattleUpdates(received, JSON.parse(JSON.stringify(message))));
  assert.deepEqual(localBattleLog(received.world), message.rows);
  assert.ok(!validBattleEntry({ ...allyRows[0], target: 'neutral' }, 0));

  w.simTime = 52;
  handleMechDeath(w, owner, null, '被举父的水漂击倒', 'cut',
    { fieldSource: 'minion', minionStrike: 'skip', ownerTeam: guest.team });
  const notes = selectFieldNotes(allyRows, owner);
  assert.equal(notes.length, 3);
  assert.match(notes[0].event, /水漂/);
  assert.equal(notes[0].time, formatElapsed(52));
  assert.equal(allyRows.filter(row => matchFilter(row, 'all')).length, 1);

  assert.ok(bot);
  for (const who of [bot, friend]) {
    deployFormation(w, 1 - who.team, 1200);
    w.practice = who === friend ? {} : null;
    const n = w.battleLogs[who.team].length;
    damageMinion(w, w.minions.at(-1), 999, who.team, who);
    assert.equal(w.battleLogs[who.team].length, n);
  }
});
