import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ARENA_BASES,
  ARENA_OBSTACLES,
  APP_VERSION,
  MATCH_DAY_SECONDS,
  HERO_ROSTER,
  SKILL_TIMER_KEYS,
  TEAM_BLUE,
  TEAM_RED,
  getHeroMaxHp,
} from '../js/core/constants.js';
import { computeMatchScore, fieldScoreRows } from '../js/core/match-score.js';
import {
  decodeInputBin,
  decodeStateBin,
  encodeInputBin,
  encodeStateBin,
  validEvent,
  validSummary,
  validWorld,
} from '../js/net/codec.js';
import { damageMech } from '../js/engine/damage.js';
import { broadcastControllerSnapshot, stepGuestAutoAI } from '../js/net/input-queue.js';
import { buildMatchSummary } from '../js/net/match-summary.js';
import { GuestSyncState, encodeWorldSnapshot, prepareBroadcastContext } from '../js/net/sync.js';
import { MultiplayerController } from '../js/net/multiplayer.js';
import { RoomViewController } from '../js/net/room-view.js';
import { handleNetMessage } from '../js/net/messages.js';
import { botDifficulty } from '../js/engine/ai.js';
import {
  changeRoomRule, switchRoomTeam, exchangeRoomSeats, removeOfflineSeat,
  handleIncomingClientSlot, handleClientDroppedSlot,
} from '../js/net/room-session.js';
import { assignedTeam, getHeroRole, matchRows, teamPalette } from '../js/core/roster.js';
import { healMech } from '../js/engine/progression.js';
import { grantKillRewards } from '../js/engine/death-respawn.js';
import { laneProjection } from '../js/core/lanes.js';
import { deployFormation } from '../js/engine/minions.js';
import { stepNeutrals } from '../js/engine/neutrals.js';
import { getTeamTurret } from '../js/engine/objectives.js';
import { SimulationWorld } from '../js/engine/world.js';
import { SoundEngine } from '../js/audio/sound-engine.js';
import { loadPlayerProfile, savePlayerProfile } from '../js/platform/profile-store.js';
import { LobbyView } from '../js/ui/lobby.js';
import { HudView } from '../js/ui/hud.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function createDomStub(ids = []) {
  const byId = new Map();
  const makeNode = (tagName = 'div') => {
    const classes = new Set();
    const attrs = new Map();
    const node = {
      tagName: String(tagName).toUpperCase(),
      className: '',
      dataset: {},
      style: { setProperty: () => {} },
      textContent: '',
      children: [],
      get firstChild() {
        return node.children[0] || null;
      },
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) || null,
      removeAttribute: k => attrs.delete(k),
      append: (...kids) => {
        for (const k of kids) {
          if (k) {
            k.remove = () => {
              const i = node.children.indexOf(k);
              if (i >= 0) node.children.splice(i, 1);
            };
            node.children.push(k);
          }
        }
      },
      appendChild: (k) => node.append(k),
      replaceChildren: (...kids) => {
        node.children = [];
        node.append(...kids);
      },
      remove: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    return node;
  };
  for (const id of ids) byId.set(id, makeNode('div'));
  return {
    byId,
    getElementById: (id) => byId.get(id) || null,
    querySelector: () => null,
    createElement: (tag) => makeNode(tag),
  };
}

function linkedPlayers(guestTeam = TEAM_RED, guestHero = 8) {
  const players = [{ id: 0, team: 1 - guestTeam, heroIdx: 6 }, { id: 1, team: guestTeam, heroIdx: guestHero }];
  const [host, guest] = players.map(({ id }) => {
    const world = new SimulationWorld();
    world.startMultiplayer({ players, localPlayerId: id });
    world.state = 'playing';
    const ctrl = new MultiplayerController({ world, bindDom: false, lobby: { $: () => null, qs: () => null } });
    Object.assign(ctrl, {
      host: !id, localId: id, connected: true, round: 2, players, lastHeard: performance.now(),
      match: { phase: 'playing', round: 2, tick: 1, simTime: 1000, paused: false, inputEpoch: 0, countdown: 0, events: [] },
    });
    return ctrl;
  });
  host.clients.set(1, { connected: true, remotePhase: 0, remoteS1: 0, remoteS2: 0 });
  const packets = [];
  guest.transport.send = (packet, urgent) => {
    const wire = packet.type === 'input' && !urgent ? decodeInputBin(encodeInputBin(packet)) : packet;
    packets.push(wire);
    handleNetMessage(host, { ...wire, _fromId: 1 });
  };
  host.broadcast = () => {};
  return { host, guest, packets, remote: host.world.getHumanMech(1) };
}

test('a teammate occupies one column, leaving four choices for the last player until a role is released', () => {
  const dom = createDomStub(['duel-colors']);
  const view = new RoomViewController({ ...dom, getById: dom.getElementById });
  let choice = 19;
  view.initSwatches({ onPickHero: idx => { choice = idx; } });
  const grid = dom.getElementById('duel-colors');
  const headers = grid.children.filter(n => n.dataset.role);
  const buttons = grid.children.filter(n => n.dataset.heroIdx);
  assert.equal(headers.length, 5);
  assert.equal(buttons.length, 20);
  grid.querySelectorAll = selector => selector === '[data-role]' ? headers : buttons;
  const taken = new Set(['marksman', 'mage', 'warrior', 'assassin']);
  const refresh = () => view.refreshSwatches({
    localProfile: { color: choice }, localId: 0, connected: true,
    isRoleTaken: idx => taken.has(HERO_ROSTER[idx].role),
  });
  const locks = () => headers.filter(n => n.classList.contains('taken-role')).length;
  const enabled = () => buttons.filter(n => n.getAttribute('aria-disabled') === 'false').length;
  const fox = buttons.find(n => n.dataset.heroIdx === '7');
  refresh();
  assert.equal(locks(), 4);
  assert.equal(enabled(), 4);
  assert.equal(fox.getAttribute('aria-description'), '队友已选刺客');
  fox.onclick();
  assert.equal(choice, 19);
  taken.delete('assassin');
  refresh();
  assert.equal(locks(), 3);
  assert.equal(enabled(), 8);
  assert.equal(fox.getAttribute('aria-description'), null);
  fox.onclick();
  assert.equal(choice, 7);
  refresh();
  assert.equal(fox.tabIndex, 0);
});

function waitingRoom(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { host } = linkedPlayers();
  host.active = true;
  host.match = null;
  host.connected = false;
  host.clients.clear();
  host.players = [{ id: 0, name: '房主', team: TEAM_RED, color: 6, isHost: true, ready: false }];
  host.showReady = host.status = () => {};
  host.fail = reason => assert.fail('The room closed unexpectedly: ' + reason);
  t.after(() => host.cleanup());
  function join(peer, resume = false) {
    const conn = Object.assign(new EventEmitter(), {
      peer, metadata: { resume }, open: true, sent: [],
      close() { this.open = false; this.emit('close'); },
      send(message) { this.sent.push(message); },
      hello(profile) { this.emit('data', { type: 'hello', protocol: host.transport.protocol, profile }); },
    });
    host.transport.acceptClientConnection(conn);
    conn.emit('open');
    return conn;
  }
  return { host, join };
}

test('a failed first join leaves the invitation open and the next friend on the other side', t => {
  const { host, join } = waitingRoom(t);
  const waiting = join('waiting');
  waiting.emit('data', { type: 'ready', ready: true });
  assert.equal(host.players.length, 1);
  assert.equal(host.clients.size, 0);
  t.mock.timers.tick(21000);
  assert.equal(waiting.open, false);
  assert.equal(host.connected, false);
  const retry = join('retry');
  retry.hello();
  assert.equal(host.connected, true);
  assert.equal(retry.sent[0].assignedId, 1);
  assert.deepEqual(host.players.map(p => p.team), [TEAM_RED, TEAM_BLUE]);
  waiting.hello();
  waiting.close();
  assert.equal(host.clients.get(1).conn, retry);
  assert.equal(host.players.length, 2);
});

test('the very first roster contains the requested beast, never a requested side or ready flag', t => {
  const { host, join } = waitingRoom(t);
  const friend = join('friend');
  const profile = { name: ' 云松 ', color: 6, coreMod: 1, team: TEAM_RED, ready: true };
  friend.hello(profile);
  const rosters = () => friend.sent.filter(m => m.type === 'lobby');
  assert.deepEqual(rosters()[0].players[1], {
    id: 1, name: '云松', color: 6, coreMod: 1, team: TEAM_BLUE, ready: false, isHost: false,
  });
  friend.emit('data', { type: 'profile', ...profile });
  assert.equal(rosters().length, 1, 'an unchanged profile does not redraw the roster');
  const teamMate = join('teammate');
  teamMate.hello(profile);
  const member = rosters().at(-1).players[2];
  assert.equal(member.team, TEAM_RED);
  assert.notEqual(getHeroRole(member.color), getHeroRole(6));
  assert.notEqual(member.color, 6);
});

test('a slow arrival never changes the roster or joins a game that started in the meantime', t => {
  const { host, join } = waitingRoom(t);
  const slow = join('slow');
  const fast = join('fast');
  fast.hello();
  assert.deepEqual(host.players.map(p => p.team), [TEAM_RED, TEAM_BLUE]);
  assert.equal(slow.sent.length, 0);
  host.match = { phase: 'countdown' };
  slow.hello();
  assert.equal(slow.sent[0].type, 'reject');
  t.mock.timers.tick(20000);
  assert.equal(slow.open, false);
  assert.equal(host.players.length, 2);
  assert.equal(host.clients.get(1).conn, fast);
  assert.equal(host.match.phase, 'countdown');
});

test('closing a waiting room discards old handshakes before a new invitation', t => {
  const { host, join } = waitingRoom(t);
  const stale = join('old');
  host.transport.cleanup();
  assert.equal(stale.open, false);
  const next = join('new');
  stale.hello();
  next.hello();
  next.hello();
  assert.equal(host.clients.size, 1);
  assert.equal(host.clients.get(1).conn, next);
  assert.equal(host.players.length, 2);
  assert.equal(next.sent.filter(m => m.type === 'hello').length, 1);
});

test('a delayed input channel cannot follow a reused seat onto another device', t => {
  const { host, join } = waitingRoom(t);
  const transport = host.transport;
  transport.PeerCtor = EventEmitter;
  transport.onRoleSwitch = transport.onHostOpen = () => {};
  transport.openPeer('host', 'PINE', transport.generation, 'auto');
  transport.peer.emit('open');
  const early = join('first');
  early.hello();
  join('friend').hello();
  early.close();
  assert.ok(host.players[1].offline);
  assert.ok(removeOfflineSeat(host, 1));
  join('replacement').hello();
  const seat = host.clients.get(1);
  assert.equal(seat.peerId, 'replacement');
  function openFast(peer) {
    const conn = Object.assign(new EventEmitter(), {
      open: true, peer, metadata: { protocol: transport.protocol, channel: 'fast', slotId: 1 },
      close() { this.open = false; this.emit('close'); },
    });
    transport.peer.emit('connection', conn);
    return conn;
  }
  const current = openFast('replacement');
  const stale = openFast('first');
  assert.equal(seat.fastConn, current);
  assert.equal(stale.open, false);
  assert.equal(current.open, true);
});

test('the host assigns the seat and ignores team requests in new and legacy guest profiles', () => {
  const { host } = linkedPlayers();
  host.showReady = host.transport.sendAll = () => {};
  const seat = host.players[1];
  const message = { type: 'profile', _fromId: 1, name: '雨师', color: 4, team: TEAM_BLUE, coop: true, explicitCoop: true };
  handleNetMessage(host, message);
  assert.equal(seat.name, undefined, 'no changes while playing');
  host.match = null;
  handleNetMessage(host, { type: 'team', team: TEAM_BLUE, _fromId: 1 });
  handleNetMessage(host, message);
  assert.equal(seat.name, '雨师');
  assert.equal(seat.color, 4);
  assert.equal(seat.team, TEAM_RED);
  assert.equal(host.profiles[1].team, TEAM_RED);
  handleNetMessage(host, { ...message, _fromId: 0, team: TEAM_RED });
  assert.equal(host.players[0].name, undefined);
  assert.equal(host.players[0].team, TEAM_BLUE);
});

test('a late ready or early state cannot make up a second seat', () => {
  const { host, guest } = linkedPlayers();
  host.match = null;
  host.active = true;
  host.players = [{ id: 0, team: TEAM_RED, ready: true }];
  host.showReady = host.transport.sendAll = () => {};
  handleNetMessage(host, { type: 'ready', round: host.round, ready: true, _fromId: 1 });
  handleNetMessage(host, { type: 'ready', round: host.round, ready: false, _fromId: 0 });
  assert.equal(host.match, null);
  assert.equal(host.players[0].ready, true);
  guest.players = host.players;
  assert.equal(guest.begin(guest.newMeta(3)), false);
  assert.equal(guest.round, 2);
  assert.equal(guest.players.length, 1);
});

test('a mid-match departure rebalances the rematch without changing the completed game', () => {
  const { host } = linkedPlayers();
  host.showReady = host.status = host.syncState = host.transport.sendAll = host.transport.sendOnChannel = () => {};
  for (const id of [2, 3]) {
    host.clients.set(id, { id });
    handleIncomingClientSlot(host, id);
  }
  const ally = host.players.find(p => p.id === 2);
  assert.equal(ally.team, TEAM_BLUE);
  for (const id of [1, 3]) {
    host.clients.delete(id);
    handleClientDroppedSlot(host, id);
    assert.equal(host.profiles[id], undefined);
    assert.equal(ally.team, TEAM_BLUE);
  }
  host.world.structures.find(s => s.kind === 'base' && s.team === TEAM_RED).hp = 0;
  host.checkWin();
  assert.equal(host.match.phase, 'over');
  assert.equal(host.match.winnerTeam, TEAM_BLUE);
  assert.equal(host.match.summary.players.find(p => p.id === 2).team, TEAM_BLUE);
  assert.equal(ally.team, TEAM_RED);
  assert.equal(ally.ready, false);
  assert.equal(host.profiles[2].team, TEAM_RED);
  assert.deepEqual(host.wins, [1, 0]);
  host.lobby = new RoomViewController();
  assert.ok(host.begin(host.newMeta(3)));
  assert.deepEqual(host.wins, [0, 0]);
  assert.equal(host.world.getHumanMech(2).team, TEAM_RED);
});

test('settlement separates round kills from series wins, kept for the same teams on rematch', () => {
  const { host } = linkedPlayers();
  const dom = createDomStub(['duel-status', 'duel-scoreboard', 'duel-sync-state']);
  const lobby = new RoomViewController({ ...dom, getById: dom.getElementById });
  const players = host.players.map(p => ({ ...p }));
  const match = { phase: 'over', round: 5, isTeamWin: true, summary: { teamKills: [11, 8], players } };
  host.wins = [1, 4];
  for (const p of players) {
    lobby.renderScoreboard({ match, localTeam: p.team, wins: host.wins, players });
    const [ours, score, theirs] = dom.byId.get('duel-scoreboard').children;
    assert.equal(ours.children[1].textContent, '我方击败');
    assert.equal(theirs.children[0].textContent, '敌方击败');
    assert.equal(score.textContent, p.team ? '8 : 11' : '11 : 8');
    assert.ok(dom.byId.get('duel-status').textContent.includes(p.team ? '4 : 1' : '1 : 4'));
  }
  host.match = match;
  host.lobby = lobby;
  host.syncState = () => {};
  host.players.reverse();
  host.players[0].color = 8;
  assert.ok(host.begin(host.newMeta(6)));
  assert.deepEqual(host.wins, [1, 4]);
});

test('jade health stays with the winning side on rematch and is optional for older peers', () => {
  const { host } = linkedPlayers();
  const dom = createDomStub(['duel-scoreboard']);
  const lobby = new RoomViewController({ ...dom, getById: dom.getElementById });
  const players = host.players.map(p => ({ ...p, team: 1 - p.team }));
  const board = dom.byId.get('duel-scoreboard');
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    host.match.winnerTeam = team;
    const jade = host.world.structures.find(s => s.kind === 'base' && s.team === team);
    jade.hp = 427.1;
    const summary = buildMatchSummary(host);
    jade.hp = jade.maxHp;
    const match = { isTeamWin: true, phase: 'over', round: 1, winner: team, winnerTeam: team, summary };
    assert.equal(summary.remainingJadeHp, 428);
    assert.ok(validSummary(summary));
    for (const p of summary.players) {
      lobby.renderSettlement({ match, players, localId: p.id, wins: [1, 0], skipSound: true });
      const label = board.children[3];
      assert.equal(label.textContent, (p.team === team ? '我方' : '敌方') + '木禾剩 428 点');
      assert.equal(label.className, p.team === team ? 'duel-jade blue' : 'duel-jade red');
    }
    for (const value of [0, -2, 1.1, ARENA_BASES[team].maxHp + 1, '3', NaN, null]) {
      assert.equal(validSummary({ ...summary, remainingJadeHp: value }), false);
    }
    delete summary.remainingJadeHp;
    assert.ok(validSummary(summary));
    lobby.renderSettlement({ match, players, localId: 0, wins: [1, 0], skipSound: true });
    assert.equal(board.children.length, 3);
  }
  host.match.winnerTeam = -1;
  const draw = buildMatchSummary(host);
  assert.equal(draw.remainingJadeHp, undefined);
  assert.ok(validSummary(draw));
});

test('the rematch table counts all ten beasts but only room members keep the series and awards', () => {
  const { host } = linkedPlayers();
  host.players = host.players.map(p => ({ ...p, color: p.heroIdx }));
  host.match.winnerTeam = TEAM_BLUE;
  const world = host.world;
  const bot = world.mechs.find(m => m.kind === 'bot');
  bot.healingDone = 1234;
  bot.damageDealt = 1021;
  bot.kills = 7;
  const summary = buildMatchSummary(host);
  assert.equal(summary.players.length, 2);
  assert.equal(summary.bots.length, 8);
  assert.equal(summary.mvpId, 0);
  assert.equal(summary.svpId, 1);
  assert.ok(validSummary(summary));
  const stats = summary.bots.find(b => b.color === bot.heroIdx && b.team === bot.team);
  assert.equal(stats.healingDone, 1234);
  assert.equal(stats.damageDealt, 1021);
  assert.equal(stats.kills, 7);
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const rows = matchRows(summary, team);
    assert.equal(rows[0].id, team);
    assert.equal(rows[5].id, 1 - team);
    assert.equal(rows.filter(p => p.name === '电脑' && !p.mvpBadge).length, 8);
    const slots = rows.filter(p => p.team === team);
    assert.equal(slots.length, 5);
    assert.equal(new Set(slots.map(p => getHeroRole(p.color))).size, 5);
  }
  assert.equal(validSummary({ ...summary, bots: [...summary.bots, stats] }), false);
  for (const bad of [{ color: 20 }, { team: 2 }, { healingDone: -8 }, { damageDealt: Infinity }]) {
    assert.equal(validSummary({ ...summary, bots: [{ ...stats, ...bad }] }), false);
  }
});

test('field results travel only in the final summary and remain relative to the finished teams', () => {
  const { host } = linkedPlayers();
  const w = host.world;
  assert.deepEqual(fieldScoreRows(w.fieldScore, 0), []);
  w.teamKills = [2, 3];
  w.fieldScore[0].defenseKills = 1;
  w.fieldScore[1].minionKills = 2;
  w.fieldScore[1].wildDeaths = 3;
  const summary = buildMatchSummary(host);
  assert.ok(validSummary(summary));
  w.fieldScore[1].wildDeaths = 0;
  w.startMultiplayer({ players: host.players, localPlayerId: 1 });
  assert.deepEqual(fieldScoreRows(w.fieldScore, 1), []);
  const local = fieldScoreRows(summary.fieldScore, 1);
  assert.deepEqual(local.map(r => [r.ours, r.theirs]), [[2, 0], [0, 1], [3, 0]]);
  assert.deepEqual(fieldScoreRows(summary.fieldScore, 0), local.map(r => ({
    label: r.label, ours: r.theirs, theirs: r.ours,
  })));
  assert.deepEqual(fieldScoreRows(undefined, 0), []);
  const [a, b] = summary.fieldScore;
  for (const fieldScore of [null, [], [a], [a, b, a], [null, b], [a, {}], [a, { ...b, wildDeaths: -1 }],
    [{ ...a, minionKills: .5 }, b], [a, { ...b, defenseKills: 2 }], [a, { ...b, wildDeaths: '3' }]]) {
    assert.equal(validSummary({ ...summary, fieldScore }), false);
  }
});

test('four viewers colour the same kill relative to their team and only the two involved get a highlight', () => {
  const players = ['西风', '青峰', '远山', '明月'].map((name, id) => ({
    id, name, color: id, team: id % 2 ? TEAM_BLUE : TEAM_RED,
  }));
  const { host } = linkedPlayers();
  host.players = players;
  host.active = true;
  host.match.eventSeq = 0;
  host.transport.sendAll = () => {};
  host.world.startMultiplayer({ players, localPlayerId: 0 });
  grantKillRewards(host.world, host.world.getHumanMech(0), host.world.getHumanMech(3));
  host.flushWorldNetEvents(host.world.drainEvents().netEvents);
  const kill = host.match.events.find(e => e.k === 'kill');
  assert.ok(validEvent(kill));
  assert.equal(validEvent({ ...kill, victimId: 10 }), false);
  assert.equal(validEvent({ ...kill, killerTeam: 2 }), false);
  for (const { id, team } of players) {
    const { guest } = linkedPlayers();
    guest.localId = id;
    guest.players = players;
    guest._syncRoomProfiles();
    guest.world.startMultiplayer({ players, localPlayerId: id });
    const entries = [];
    guest.onKillFeed = e => entries.push(e);
    guest.processEvents([kill, kill]);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].killerName, '西风');
    assert.equal(entries[0].victimName, '明月');
    assert.equal(entries[0].isLocalInvolved, id === 0 || id === 3);
    assert.equal(entries[0].firstBlood, true);
    assert.equal(guest.killFeed[0].color, teamPalette(TEAM_RED, team).color);
  }
});

test('two to ten friends stay balanced on either host side, including departures and reused slots', () => {
  for (const first of [TEAM_BLUE, TEAM_RED]) {
    const { host } = linkedPlayers();
    host.showReady = host.status = host.transport.sendAll = host.transport.sendOnChannel = () => {};
    host.players = [{ id: 0, isHost: true, color: 0, team: assignedTeam([], () => first ? .94 : .14) }];
    host.match = null;
    function balanced() {
      const teams = [[], []];
      for (const p of host.players) teams[p.team].push(getHeroRole(p.color));
      assert.equal(host.players[0].team, first);
      assert.ok(Math.abs(teams[0].length - teams[1].length) <= 1);
      for (const team of teams) assert.equal(new Set(team).size, team.length);
    }
    for (let i = 1; i < 10; i++) {
      host.clients.set(i, { id: i });
      handleIncomingClientSlot(host, i);
      balanced();
    }
    assert.equal(host.players[1].team, 1 - first);
    handleIncomingClientSlot(host, 2);
    handleIncomingClientSlot(host, 10);
    assert.equal(host.players.length, 10);
    const old = host.players.map(p => ({ ...p }));
    for (const p of host.players) p.ready = true;
    host.match = { phase: 'playing' };
    host.world.convertRemoteHumanToBot = () => {};
    for (const id of [1, 3, 5]) {
      host.clients.delete(id);
      handleClientDroppedSlot(host, id);
    }
    for (const p of host.players) assert.equal(p.team, old[p.id].team, 'a drop cannot move an active player');
    host.match = { phase: 'over', summary: { players: old } };
    host._hostBroadcastLobby();
    balanced();
    assert.equal(host.players.filter(p => !p.ready).length, 1);
    for (const p of host.players) {
      assert.equal(p.color, old[p.id].color);
      assert.equal(p.ready, p.team === old[p.id].team);
    }
    host.match = null;
    for (const id of [2, 4, 7, 8, 9]) {
      host.clients.delete(id);
      handleClientDroppedSlot(host, id);
      balanced();
    }
    for (const id of [2, 4, 1, 5, 7, 3, 8, 9]) {
      handleIncomingClientSlot(host, id);
      balanced();
    }
  }
});

test('guest AI sends the original placement distance for a stone and a drought on either side', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    for (const skill of ['stone', 'drought']) {
      const { guest, remote } = linkedPlayers(team, HERO_ROSTER.findIndex(h => h.skill === skill));
      const stone = skill === 'stone';
      guest.isAIEnabled = () => true;
      guest.world.getLocalMech().skillCooldowns = [0, 0, 0];
      guest.world.ai.decideForMech = () => stone
        ? { skill1: true, skillAim1: .5, skillDistance1: 123 }
        : { phase: true, ultAim: -.3, ultDistance: 248 };
      stepGuestAutoAI(guest, guest.world, guest.match);
      assert.equal(stone ? remote.input.s1Distance : remote.input.fDistance, stone ? 123 : 248);
    }
  }
});

test('a guest on auto waits for soldiers, fires without drifting, then retreats when cover falls', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const { host, guest, remote, packets } = linkedPlayers(team, 1);
    const w = guest.world, me = w.getLocalMech();
    const tower = getTeamTurret(w, 1 - team, team ? 'top' : 'bottom');
    const sign = team ? 1 : -1;
    guest.isAIEnabled = () => w.aiEnabled;
    w.aiEnabled = true;
    guest.lastSentInput.move = 1;
    const place = gap => {
      for (const m of [me, remote]) {
        Object.assign(m, { lane: tower.lane, x: tower.x, y: tower.y + sign * gap,
          spawnProtectTimer: 0, attackCd: 0, angle: -sign * Math.PI / 2 });
      }
    };
    for (const field of [w, host.world]) {
      field.mechs = [field === w ? me : remote];
      field.neutrals = [];
      field.minions = [];
    }
    const step = speed => {
      guest.update(1 / 60);
      assert.equal(w.aiPlan.throttle, speed, w.aiPlan.reason);
      assert.equal(me.moveThrottle, speed, w.aiPlan.reason);
      assert.equal(remote.input.moveThrottle, speed, w.aiPlan.reason);
    };
    place(tower.attackRange + 48);
    step(0);
    assert.equal(w.aiPlan.reason, '等兵进圈');
    assert.ok(!remote.input.attackHeld && !remote.input.attackQueued);
    for (const field of [w, host.world]) {
      deployFormation(field, team, laneProjection(tower, tower.lane, team).along - 120, tower.lane);
    }
    step(1);
    place(232);
    step(0);
    assert.ok(remote.input.attackQueued);
    const { x, y } = remote;
    host.world.simulate(1 / 60);
    assert.ok(remote.attackCd > 0);
    assert.ok(Math.hypot(remote.x - x, remote.y - y) < .01);
    w.minions.length = 0;
    step(1);
    assert.equal(w.aiPlan.reason, '退出射程');
    assert.ok(Math.sin(packets.at(-1).angle) * sign > .9);
    w.aiEnabled = false;
    me.moveThrottle = 0;
    guest.update(1 / 60);
    assert.equal(remote.input.moveThrottle, 0);
  }
});

test('one guest tap between ticks survives release, cursor updates track the hold and J drops the old aim', () => {
  const { host, guest, packets, remote } = linkedPlayers();
  const w = host.world;
  remote.attackCd = remote.spawnProtectTimer = 0;
  guest.setAttackHold(true, .54);
  guest.triggerBasicAttack(.54);
  guest.setAttackHold(false);
  assert.equal(packets.length, 2);
  assert.ok(remote.input.attackQueued && !remote.input.attackHeld);
  w.simulate(1 / 60);
  assert.equal(remote.input.attackQueued, false);
  assert.equal(remote.input.attackAimAngle, null);
  const arrows = w.barrageArrows.filter(a => a.owner === remote.id);
  assert.equal(arrows.length, 1);
  assert.ok(Math.abs(arrows[0].angle - .54) < .001);
  guest.setAttackHold(true, -.47);
  guest.setAttackHold(true, -.81);
  guest.sendInput();
  assert.equal(packets.length, 4);
  assert.equal(remote.input.attackAimAngle, -.81);
  guest.setAttackHold(false);
  guest.setAttackHold(true);
  assert.equal(remote.input.attackAimAngle, null);
});

test('versus never empties a side, even via forged swaps, and the host can trade two occupied seats', t => {
  const { host, join } = waitingRoom(t);
  const a = join('a');
  a.hello({ name: '山南', color: 3, coreMod: 2 });
  const [first, second] = host.players;
  const team = first.team;
  assert.equal(switchRoomTeam(host), false);
  a.emit('data', { type: 'swap_team', round: host.round, id: 0, revision: 0 });
  assert.match(a.sent.at(-1).message, /同队打电脑/);
  assert.notEqual(first.team, second.team);
  assert.equal(exchangeRoomSeats(host, 0, 0), false);
  assert.equal(exchangeRoomSeats(host, 0, 1), true);
  assert.equal(first.team, 1 - team);
  assert.equal(second.team, team);
  assert.equal(second.name, '山南');
  assert.equal(host.profiles[1].coreMod, 2);
  assert.equal(host.localProfile.color, first.color);
  assert.equal(host.clients.get(1).conn, a);
  const b = join('b');
  b.hello({ color: second.color });
  const third = host.players[2];
  assert.equal(first.team, third.team);
  assert.notEqual(getHeroRole(first.color), getHeroRole(third.color));
  assert.equal(exchangeRoomSeats(host, 0, 2), false);
  for (const p of host.players) p.ready = true;
  b.emit('data', { type: 'swap_team', round: host.round, revision: 1 });
  assert.equal(second.team, third.team);
  assert.notEqual(getHeroRole(second.color), getHeroRole(third.color));
  assert.ok(host.players.every(p => !p.ready));
  for (const type of ['ready', 'swap_team']) {
    b.emit('data', { type, ready: true, round: host.round, revision: 1 });
  }
  assert.equal(third.ready, false);
  assert.equal(second.team, third.team);
  host.match = { phase: 'playing' };
  assert.equal(exchangeRoomSeats(host, 0, 1), false);
  host.match = null;
  changeRoomRule(host, 'teamMode', 'coop');
  assert.equal(switchRoomTeam(host), false);
  assert.equal(exchangeRoomSeats(host, 0, 1), false);
});

test('waiting room reserves a dropped seat until a valid return, manual removal, or expiry', t => {
  const { host, join } = waitingRoom(t);
  const first = join('a');
  first.hello({ name: '南山' });
  assert.equal(removeOfflineSeat(host, 1), false);
  const { key } = first.sent[0];
  const resume = { id: 1, key, round: host.round };
  first.close();
  assert.ok(host.players[1].offline);
  assert.equal(host.profiles[1].name, '南山');
  host.ready();
  assert.equal(host.players[0].ready, false);
  const back = join('back', true);
  back.emit('data', { type: 'hello', protocol: host.transport.protocol, resume });
  assert.equal(host.clients.get(1).conn, back);
  assert.ok(!host.players[1].offline);
  assert.equal(back.sent.at(-1).type, 'lobby');
  back.close();
  host.match = { phase: 'playing' };
  assert.equal(removeOfflineSeat(host, 1), false);
  host.match = null;
  assert.equal(removeOfflineSeat(host, 1), true);
  assert.equal(host.players.length, 1);
  assert.equal(host.recovery.admit({ metadata: { resume: true } }, { resume }).ok, false);
  const other = join('other');
  other.hello();
  other.close();
  host.recovery.expire(host.recovery.seats.get(1).until);
  assert.equal(host.players.length, 1);
  const last = join('last');
  last.hello();
  last.emit('data', { type: 'guest_left', round: host.round });
  assert.equal(host.players.length, 1);
  assert.equal(host.recovery.seats.size, 0);
});

test('only intentional host departure emits host_left, a guest cannot terminate the match', () => {
  const { host, guest } = linkedPlayers();
  host.active = guest.active = true;
  const calls = [];
  host.fail = guest.fail = reason => calls.push(reason);
  host.receive({ type: 'host_left', round: host.round, _fromId: 1 });
  guest.receive({ type: 'host_left', round: host.round - 1 });
  assert.equal(calls.length, 0);
  host.transport.sendAll = (packet, reliable) => {
    assert.equal(reliable, true);
    guest.receive(packet);
  };
  host.cleanup(true);
  assert.deepEqual(calls, ['房主已退出，房间已关闭。']);
  guest.cleanup(true);
});

test('cooperative rooms reserve unique roles, reject a sixth player and invalidate stale ready messages', () => {
  for (const side of [TEAM_BLUE, TEAM_RED]) {
    const { host } = linkedPlayers(1 - side);
    host.match = null;
    host.players = [{ id: 0, team: side, color: 3, ready: true }];
    host.showReady = host.status = host.transport.sendAll = host.transport.sendOnChannel = () => {};
    handleIncomingClientSlot(host, 1, { color: 3 });
    handleIncomingClientSlot(host, 2, { color: HERO_ROSTER.findIndex(h => h.role !== getHeroRole(3)) });
    const independent = host.players[2].color;
    changeRoomRule(host, 'teamMode', 'coop');
    assert.equal(host.players[0].color, 3);
    assert.equal(host.players[2].color, independent);
    assert.notEqual(host.players[1].color, 3);
    assert.ok(host.players.every(p => !p.ready && p.team === side));
    changeRoomRule(host, 'difficulty', 'expert');
    const ready = { type: 'ready', _fromId: 1, round: host.round, ready: true };
    handleNetMessage(host, { ...ready, revision: 1 });
    assert.equal(host.players[1].ready, false);
    handleNetMessage(host, { ...ready, revision: 2 });
    assert.equal(host.players[1].ready, true);
    for (const id of [3, 4, 5]) handleIncomingClientSlot(host, id, { color: 3 });
    assert.equal(host.players.length, 5);
    assert.equal(new Set(host.players.map(p => getHeroRole(p.color))).size, 5);
    assert.ok(host.players.every(p => p.team === side));
    assert.equal(host.recovery.admit({}).ok, false);
    changeRoomRule(host, 'teamMode', 'versus');
    handleIncomingClientSlot(host, 5, { color: 3 });
    assert.equal(host.players.length, 6);
    changeRoomRule(host, 'teamMode', 'coop');
    assert.equal(host.roomRules.teamMode, 'versus');
    assert.equal(host.players.filter(p => p.team === side).length, 3);
  }
});

test('selected room strength applies to bot opponents and both sides in versus, never human pilots', () => {
  for (const teamMode of ['versus', 'coop']) {
    for (const difficulty of ['expert', 'casual']) {
      const world = new SimulationWorld();
      const players = [{ id: 0, team: 1, color: 2 }, { id: 1, team: teamMode === 'coop' ? 1 : 0, color: 6 }];
      world.startMultiplayer({ players, difficulty, teamMode });
      assert.equal(world.mechs.length, 10);
      for (const unit of world.mechs) {
        const friendly = teamMode === 'coop' && unit.team === 1;
        assert.equal(botDifficulty(world, unit), unit.kind === 'bot' && !friendly ? difficulty : 'standard');
      }
    }
  }
});

test('a manual pause belongs to the authenticated seat with a 15s independent wall-clock cooldown', () => {
  const { host, guest, remote } = linkedPlayers();
  const shown = {}, button = {};
  guest.lobby = { $: id => id === 'btn-resume' ? button : null, qs: () => shown };
  host.players.push({ id: 2, team: 0 });
  host.clients.set(2, { connected: true });
  const notices = [];
  host.transport.sendOnChannel = (client, note) => notices.push([client, note.message]);
  const send = (id, paused, epoch = host.match.inputEpoch) =>
    host.receive({ type: 'pause', round: host.round, epoch, paused, _fromId: id, by: 0 });
  const snap = () => decodeStateBin(encodeStateBin({
    wins: [0, 0], meta: host.match, world: encodeWorldSnapshot(host.world, { slowSeq: 99 }, remote.playerId),
  })).meta;
  send(0, true);
  send(3, true);
  assert.equal(host.match.paused, false);
  send(2, true);
  assert.equal(snap().pausedBy, 2);
  guest.match = snap();
  guest.syncState();
  assert.ok(button.disabled);
  assert.match(shown.textContent, /好友.*暂停.*房主/);
  send(1, false);
  assert.ok(host.match.paused);
  send(2, false);
  send(2, true);
  assert.equal(host.match.paused, false);
  assert.equal(notices[0][0], host.clients.get(2));
  assert.match(notices[0][1], /15 秒/);
  send(1, true, 0);
  assert.equal(host.match.paused, false);
  send(1, true);
  assert.equal(host.match.pausedBy, 1);
  host.togglePause();
  assert.equal(host.match.paused, false);
  host.togglePause();
  assert.equal(snap().pausedBy, 0);
  send(1, false);
  assert.ok(host.match.paused);
  host.togglePause();
  host.togglePause();
  assert.equal(host.match.paused, false);
  host.pauseTimes.set(2, performance.now() - 15000);
  send(2, true);
  assert.equal(host.match.pausedBy, 2);
});

test('a confirmed mid-match rejoin remembers the bot shift even after control returns to the guest', () => {
  const { guest } = linkedPlayers();
  const recovery = guest.recovery;
  assert.ok(!guest.world.usedAIThisRun);
  recovery.pending = true;
  recovery.until = performance.now() + 25000;
  assert.equal(recovery.hello({ resumed: true, assignedId: guest.localId, round: guest.round }), true);
  assert.equal(guest.world.usedAIThisRun, true);
  assert.ok(!guest.world.aiEnabled);
});

test('three connected seats cover the rotated pilot without disturbing teammates or releasing a manual pause', () => {
  const { host, guest, remote } = linkedPlayers();
  host.players.push({ id: 2, team: 0, color: 4 });
  for (const ctrl of [host, guest]) ctrl.onSetAI = value => { ctrl.world.aiEnabled = value; };
  guest.setAttackHold(true, 1);
  guest.setViewportBlocked(true);
  assert.equal(host.match.paused, false);
  assert.ok(remote.linkPilot && guest.world.aiEnabled);
  assert.equal(remote.input.attackHeld, false);
  guest.triggerSkill(2, 0);
  assert.equal(remote.input.fQueued, false);
  host.setViewportBlocked(true);
  assert.ok(host.world.aiEnabled && !host.match.paused);
  host.setPaused(true);
  host.setViewportBlocked(false);
  guest.setViewportBlocked(false);
  assert.ok(host.match.paused && !remote.linkPilot);
  host.setPaused(false);
  host.roomRules.allowAI = guest.roomRules.allowAI = false;
  guest.setViewportBlocked(true);
  assert.ok(host.match.paused && host.match.waitingForScreen);
  assert.ok(!remote.linkPilot);
});

test('portrait pauses survive a second blocked device. Only a manual resume starts a fresh input epoch', () => {
  const { host, guest, remote, packets } = linkedPlayers();
  guest.setAttackHold(true, 1.3);
  guest.triggerSkill(2, .3);
  assert.equal(remote.input.fQueued, true);
  host.world.getLocalMech().skillBuffers[1] = .2;
  guest.setViewportBlocked(true);
  const requests = packets.length;
  guest.setViewportBlocked(true);
  assert.equal(packets.length, requests);
  const { world, match } = host;
  assert.ok(match.paused && match.waitingForScreen);
  assert.equal(world.state, 'paused');
  assert.equal(remote.input.fQueued, false);
  assert.equal(remote.input.attackQueued, false);
  assert.equal(remote.input.attackAimAngle, null);
  assert.equal(remote.input.fAimAngle, null);
  assert.deepEqual(world.getLocalMech().skillBuffers, [0, 0, 0]);
  const snapshot = () => decodeStateBin(encodeStateBin({
    wins: [0, 0], meta: match, world: encodeWorldSnapshot(world, { slowSeq: 99 }, remote.playerId),
  })).meta;
  assert.ok(snapshot().waitingForScreen);
  host.setViewportBlocked(true);
  guest.setViewportBlocked(false);
  host.togglePause();
  host.setPaused(false);
  assert.ok(match.paused && match.waitingForScreen);
  host.setViewportBlocked(false);
  assert.ok(match.paused && !snapshot().waitingForScreen);
  host.togglePause();
  assert.equal(world.state, 'playing');
  assert.equal(match.inputEpoch, 2);
  handleNetMessage(host, { ...packets[0], _fromId: 1 });
  assert.equal(remote.input.attackHeld, false);
  handleNetMessage(host, { type: 'viewport', round: 1, _fromId: 1, blocked: true });
  assert.equal(match.paused, false);
  guest.setViewportBlocked(true);
  assert.ok(match.paused && match.waitingForScreen);
  host.clients.delete(1);
  host.syncViewportPause();
  assert.ok(match.paused && !match.waitingForScreen);
});

test('codec supports 17B/19B/21B attackAim inputs, two-range timers, and EXT_MAGIC metadata', () => {
  const pkt17 = encodeInputBin({ round: 1, epoch: 2, angle: 0.5, move: 1, phase: 0 });
  assert.equal(pkt17.byteLength, 17);
  const d17 = decodeInputBin(pkt17);
  assert.equal(d17.aim, undefined);
  assert.equal(d17.attackAim, undefined);

  const pkt21OnlyAttack = encodeInputBin({ round: 1, epoch: 2, angle: 0.5, move: 1, phase: 0, attack: true, attackAim: -1.25 });
  assert.equal(pkt21OnlyAttack.byteLength, 21);
  const d21a = decodeInputBin(pkt21OnlyAttack);
  assert.equal(d21a.aim, undefined);
  assert.ok(Math.abs((d21a.attackAim || 0) - -1.25) < 0.01);

  const pkt21Both = encodeInputBin({ round: 1, epoch: 2, angle: 0.5, move: 1, phase: 0, aim: 0.75, attackAim: 1.5 });
  assert.equal(pkt21Both.byteLength, 21);
  const d21b = decodeInputBin(pkt21Both);
  assert.ok(Math.abs((d21b.aim || 0) - 0.75) < 0.01);
  assert.ok(Math.abs((d21b.attackAim || 0) - 1.5) < 0.01);

  const timers = new Array(SKILL_TIMER_KEYS.length).fill(0);
  const blueIdx = SKILL_TIMER_KEYS.indexOf('blueBuffTimer');
  const overlordIdx = SKILL_TIMER_KEYS.indexOf('overlordBuffTimer');
  timers[blueIdx] = 35;
  timers[overlordIdx] = 68;

  const world = {
    h: { x: 400, y: 2200, a: 0, b: [380, 2200], t: timers, hp: 100, tm: 0, rm: 4, cm: 2, k: 3, d: 1, len: 12 },
    r: { x: 2400, y: 600, a: 3, b: [2420, 600], t: 0, hp: 100, tm: 1, rm: 1, cm: 1, k: 2, d: 0, len: 10 },
    en: [{ i: 2, s: 2, p: 0, x: 900, y: 1800, a: 1, b: [900, 1820], t: 0, tm: 0, hp: 90, k: 0, d: 0, len: 8, cm: 1 }],
    d: [],
    z: [],
    ar: new Array(60 * 4).fill(0).map((_, idx) => (idx % 4 === 3 ? (1 | (5 << 5)) : 1200)),
    stM: [2, 3, 1, 950, 1840],
    od: 1,
  };
  assert.equal(validWorld(world), true);

  const bin = encodeStateBin({
    wins: [0, 0],
    meta: { round: 1, tick: 120, simTime: 182000, inputEpoch: 1, phase: 'playing', paused: false, countdown: 0, events: [] },
    world,
  });
  const dec = decodeStateBin(bin);
  assert.ok(dec);
  assert.equal(dec.world.od, 1);
  assert.equal(dec.world.h.cm, 2);
  assert.equal(dec.world.r.cm, 1);
  assert.equal(dec.world.en[0].cm, 1);
  assert.equal(dec.world.h.t[blueIdx], 35);
  assert.equal(dec.world.h.t[overlordIdx], 68);
  assert.equal(dec.world.ar.length, 60 * 4);
  assert.deepEqual(dec.world.stM, [2, 3, 1, 950, 1840]);
});

test('the closing notice and boss pings reach a guest once, including after a missed transition frame', () => {
  const host = new SimulationWorld(), guest = new SimulationWorld();
  const players = [{ id: 0, team: 0, heroIdx: 16 }, { id: 1, team: 1, heroIdx: 19 }];
  host.startMultiplayer({ players });
  guest.startMultiplayer({ players, localPlayerId: 1 });
  const sync = new GuestSyncState();
  const apply = () => sync.applyWorldToSimulation(guest, encodeWorldSnapshot(host, {}, 1), { localId: 1, dt: .04 });
  apply();
  assert.equal(guest.overdrivePhaseActive, false);
  host.simTime = MATCH_DAY_SECONDS * 2 + .5;
  host.simulate(.04);
  guest.minimapPings.length = 0;
  apply();
  assert.equal(guest.overdrivePhaseActive, true);
  assert.match(guest.banner.text, /木禾不再回血/);
  assert.equal(guest.banner.text, host.banner.text);
  const count = guest.minimapPings.length;
  assert.ok(count >= 2);
  guest.banner = null;
  apply();
  assert.equal(guest.banner, null);
  assert.equal(guest.minimapPings.length, count);
});

test('a late guest sees each boss’s birth cap even after it has fallen below the old maximum', () => {
  const players = [{ id: 0, team: 0, heroIdx: 4 }, { id: 1, team: 1, heroIdx: 13 }];
  const host = new SimulationWorld();
  host.startMultiplayer({ players, localPlayerId: 0 });
  const [first, second] = host.neutrals.filter(c => c.isBoss);
  const oldMax = first.maxHp;
  second.respawnTimer = .01;
  stepNeutrals(host, .02);
  host.overdrivePhaseActive = true;
  first.respawnTimer = .01;
  stepNeutrals(host, .02);
  first.hp = Math.floor(first.maxHp / 2);
  assert.equal(first.maxHp, Math.round(oldMax * 1.25));
  assert.ok(second.alive && !second.overdrive);
  for (const includeSlow of [false, true]) {
    const sharedCtx = prepareBroadcastContext(host, { includeSlow });
    const world = encodeWorldSnapshot(host, { includeSlow, sharedCtx }, 1);
    const pack = w => encodeStateBin({ meta: { round: 1, tick: 4 }, world: w }, { includeSlow });
    for (const state of [world, decodeStateBin(pack(world)).world]) {
      assert.ok(validWorld(state));
      const guest = new SimulationWorld();
      guest.startMultiplayer({ players, localPlayerId: 1 });
      new GuestSyncState().applyWorldToSimulation(guest, state, { localId: 1, dt: .05 });
      for (const boss of [first, second]) {
        const seen = guest.neutrals.find(n => n.id === boss.id);
        assert.ok(seen.alive && !seen.dropTime);
        assert.equal(seen.hp, boss.hp);
        assert.equal(seen.maxHp, boss.maxHp);
        assert.equal(seen.overdrive, boss.overdrive);
      }
    }
    const early = { ...world, od: 0 };
    assert.equal(validWorld(early), false);
    assert.equal(decodeStateBin(pack(early)), null);
    const bad = structuredClone(world);
    const other = host.neutrals.findIndex(c => !c.isBoss);
    bad.nu[other * 4 + 3] = bad.nu[host.neutrals.indexOf(first) * 4 + 3];
    assert.equal(validWorld(bad), false);
    assert.equal(decodeStateBin(pack(bad)), null);
  }
});

test('a guest sees the last point of a tower, jade and camp until the host finishes them', () => {
  const players = [{ id: 0, team: 0, heroIdx: 13 }, { id: 1, team: 1, heroIdx: 14 }];
  const [host, guest] = players.map(({ id }) => {
    const world = new SimulationWorld();
    world.startMultiplayer({ players, localPlayerId: id });
    return world;
  });
  const sync = new GuestSyncState();
  for (const includeSlow of [false, true]) for (const shared of [false, true]) {
    // A fresh round can revive a tower. A duplicate or late packet cannot.
    guest.startMultiplayer({ players, localPlayerId: 1 });
    for (const hp of [3000, 2095.22, 1095.22, .22, 0]) {
      for (const s of host.structures) {
        s.hp = Math.min(hp, s.maxHp);
        s.destroyed = hp <= 0;
      }
      for (const n of host.neutrals) {
        n.hp = Math.min(hp, n.maxHp);
        n.alive = hp > 0;
      }
      const sharedCtx = shared ? prepareBroadcastContext(host, { includeSlow }) : null;
      const world = encodeWorldSnapshot(host, { includeSlow, sharedCtx }, 1);
      const packet = decodeStateBin(encodeStateBin({ meta: { round: 1, tick: 1 }, world }, { includeSlow }));
      assert.ok(validWorld(packet.world));
      sync.applyWorldToSimulation(guest, packet.world, { localId: 1, dt: .05 });
      for (const [i, s] of host.structures.entries()) {
        assert.equal(guest.structures[i].hp, Math.ceil(s.hp), s.id);
        assert.equal(guest.structures[i].destroyed, s.destroyed, s.id);
      }
      for (const [i, n] of host.neutrals.entries()) {
        assert.equal(guest.neutrals[i].hp, Math.ceil(n.hp), n.id);
        assert.equal(guest.neutrals[i].alive, n.alive, n.id);
      }
      const delayed = structuredClone(packet.world);
      delayed.stH = host.structures.map(st => st.maxHp);
      sync.applyWorldToSimulation(guest, delayed, { localId: 1, dt: .05 });
      for (const [i, st] of host.structures.entries()) {
        const turret = st.kind === 'turret';
        assert.equal(guest.structures[i].hp, turret ? Math.ceil(st.hp) : st.maxHp, st.id);
        assert.equal(guest.structures[i].destroyed, turret && st.destroyed, st.id);
      }
    }
  }
});

test('all ten health bars match the host after a bird hit, at high level and on the last fraction of life', () => {
  const players = [{ id: 0, team: 0, heroIdx: 2, coreMod: 1 }, { id: 1, team: 1, heroIdx: 1, coreMod: 0 }];
  const [host, guest] = players.map(({ id }) => {
    const w = new SimulationWorld();
    w.startMultiplayer({ players, localPlayerId: id });
    return w;
  });
  const sync = new GuestSyncState();
  for (const includeSlow of [true, false]) for (const length of [5, 200]) {
    for (const [i, unit] of host.mechs.entries()) {
      unit.powerLen = length;
      unit.maxHp = getHeroMaxHp(unit.heroIdx, length, unit.coreMod);
      unit.hp = i === 2 ? .04 : unit.maxHp - 8 - i / 20;
    }
    const world = encodeWorldSnapshot(host, { includeSlow }, 1);
    const packet = decodeStateBin(encodeStateBin({ meta: { round: 1, tick: 1 }, world }, { includeSlow }));
    assert.ok(validWorld(packet.world));
    assert.equal(validWorld({ ...world, h: { ...world.h, hp: -1 } }), false);
    assert.equal(validWorld({ ...world, r: { ...world.r, hp: 1.1 } }), false);
    sync.applyWorldToSimulation(guest, packet.world, { localId: 1, dt: .05 });
    for (const unit of host.mechs) {
      const shown = guest.mechs.find(m => m.heroIdx === unit.heroIdx);
      assert.equal(shown.maxHp, unit.maxHp);
      assert.equal(shown.hp, Math.ceil(unit.hp));
    }
    if (length === 5) assert.equal(guest.getLocalMech().hp, 137);
    else assert.ok(guest.getLocalMech().hp > 255);
  }
});

test('GuestSyncState propagates coreMod maxHp, Overdrive phase, turret heat, and obstacle-clamped prediction', () => {
  const hostWorld = new SimulationWorld();
  hostWorld.startSolo({ heroIdx: 1, team: TEAM_BLUE, coreMod: 1 });
  hostWorld.simTime = 185;
  hostWorld.overdrivePhaseActive = true;
  const hostMech = hostWorld.getLocalMech();
  const rival = hostWorld.mechs.find((s) => s !== hostMech);
  rival.playerId = 1;
  rival.kind = 'remote';
  rival.coreMod = 1;
  hostWorld.barrageArrows.push({
    x: rival.x + 20,
    y: rival.y,
    angle: 0,
    owner: rival.id,
    ownerTeam: rival.team,
    style: 'arrow',
  });
  const blueTurret = hostWorld.structures.find((s) => s.kind === 'turret');
  blueTurret.targetHeatStacks = 3;
  blueTurret.lockedTargetId = rival.id;
  blueTurret.lockX = rival.x;
  blueTurret.lockY = rival.y;

  const snap = encodeWorldSnapshot(hostWorld, { slowSeq: 100 }, rival.playerId);
  assert.equal(snap.r.rm, rival.heroIdx);
  assert.equal(snap.en.length, 8);
  const bin = encodeStateBin({
    wins: [0, 0],
    meta: { round: 1, tick: 30, simTime: 185000, inputEpoch: 1, phase: 'playing', paused: false, countdown: 0, events: [] },
    world: snap,
  });
  const decoded = decodeStateBin(bin);

  const guestWorld = new SimulationWorld();
  guestWorld.startSolo({ heroIdx: rival.heroIdx, team: rival.team, coreMod: 1 });
  const sync = new GuestSyncState();
  sync.recordStateFrame(decoded.meta, decoded.world, 1000);
  const view = sync.interpolatedWorld(0.016, { paused: false, phase: 'playing' });
  const me = sync.applyWorldToSimulation(guestWorld, view, {
    localId: 1,
    dt: 0.016,
  });

  assert.equal(guestWorld.overdrivePhaseActive, true);
  assert.equal(me.coreMod, 1);
  assert.equal(me.maxHp, getHeroMaxHp(me.heroIdx, me.netLen, 1));
  assert.equal(guestWorld.barrageArrows.length, 1);
  assert.equal(guestWorld.barrageArrows[0].ownerTeam, rival.team);
  const guestTurret = guestWorld.structures.find((s) => s.id === blueTurret.id);
  assert.equal(guestTurret.targetHeatStacks, 3);
  assert.equal(guestTurret.lockedTargetId, me.id);

  const wall = ARENA_OBSTACLES[0];
  me.moveThrottle = 1;
  me.targetAngle = 0;
  sync.stepGuestPrediction(guestWorld, 0.05, wall.x, wall.y, 0, 20);
  const distToWallCenter = Math.hypot(me.x - wall.x, me.y - wall.y);
  assert.ok(distToWallCenter > 10, 'stepGuestPrediction must push predicted head outside capsule walls');
});

test('SoundEngine never calls unlock() in non-gesture SFX play* methods and supports pause/resumeForHidden', () => {
  const sfx = new SoundEngine();
  let unlockCalls = 0;
  let suspendCalls = 0;
  let resumeCalls = 0;
  sfx.unlock = () => {
    unlockCalls++;
  };
  sfx.enabled = true;
  sfx.ctx = {
    state: 'suspended',
    currentTime: 1,
    suspend: () => {
      suspendCalls++;
      sfx.ctx.state = 'suspended';
      return Promise.resolve();
    },
    resume: () => {
      resumeCalls++;
      sfx.ctx.state = 'running';
      return Promise.resolve();
    },
  };

  sfx.playBoostStart();
  sfx.playEvent('signal_rally');
  sfx.playExplosion(1);
  sfx.playArrow();
  sfx.playHit(true);
  sfx.playTurretLock();
  sfx.playVictory();
  assert.equal(unlockCalls, 0, 'non-gesture SFX methods must never trigger AudioContext.unlock()');

  sfx.ctx.state = 'running';
  sfx._bgmWanted = true;
  sfx._bgmGain = { gain: { value: 0.5, cancelScheduledValues: () => {}, setValueAtTime: () => {}, linearRampToValueAtTime: () => {} } };
  sfx._ensureGraph = () => {};
  sfx._bgmTimer = setInterval(() => {}, 1000);
  sfx.pauseForHidden();
  assert.equal(suspendCalls, 1);
  assert.equal(sfx._bgmTimer, null);
  sfx.resumeFromHidden();
  assert.equal(resumeCalls, 1);
  assert.ok(sfx._bgmTimer !== null);
  sfx.stopBGM();
});

test('LobbyView._getHeroWallInfo distinguishes melee wall pierce vs ranged pierce', () => {
  const lobby = new LobbyView(null);
  const coral = HERO_ROSTER.find((h) => h.id === 'coral_pulse');
  const sniper = HERO_ROSTER.find((h) => h.id === 'violet_sniper');
  const decoy = HERO_ROSTER.find((h) => h.id === 'indigo_decoy');

  const coralInfo = lobby._getHeroWallInfo(coral);
  assert.ok(coralInfo.includes('隔墙近战'), `coral_pulse should display melee wall pierce, got ${coralInfo}`);
  assert.equal(lobby._getHeroWallInfo(sniper), '借水越墙');
  assert.equal(lobby._getHeroWallInfo(decoy), '穿墙弹 · 越墙');
});

test('HudView clearKillFeed cancels active fade/remove timers cleanly without innerHTML', () => {
  const doc = createDomStub(['hud-kill-feed']);
  const hud = new HudView(doc);

  hud.pushKillFeed({ killerName: 'A', victimName: 'B', killerTeam: TEAM_BLUE, victimTeam: TEAM_RED });
  hud.pushKillFeed({ killerName: 'C', victimName: 'D', killerTeam: TEAM_RED, victimTeam: TEAM_BLUE });
  assert.equal(doc.byId.get('hud-kill-feed').children.length, 2);
  assert.equal(hud._killFeedTimers.size, 2);

  hud.clearKillFeed();
  assert.equal(doc.byId.get('hud-kill-feed').children.length, 0);
  assert.equal(hud._killFeedTimers.size, 0);
});

test('computeMatchScore and profile-store produce consistent shared scoring and profile persistence', () => {
  const sample = { kills: 6, assists: 5, deaths: 2, damageDealt: 1100, healingDone: 520,
    siegeDamage: 420, wildDamage: 105, allyHealing: 225, bossClaims: 3, fangClaims: 1 };
  const expected = computeMatchScore(sample);
  const world = new SimulationWorld();
  world.startSolo({ heroIdx: 1, team: TEAM_BLUE, coreMod: 2 });
  const local = world.getLocalMech();
  Object.assign(local, sample);
  const lb = world.getLeaderboardEntries();
  const selfLb = lb.find((e) => e.isSelf);
  assert.equal(selfLb.mvpScore, expected);

  const summaryWorld = {
    duelStats: {},
    getHumanMech: (id) => (
      id === 0
        ? { ...sample, body: new Array(19), maxStreak: 3 }
        : { kills: 1, assists: 1, deaths: 5, damageDealt: 200, healingDone: 0, body: new Array(9), maxStreak: 0 }
    ),
  };
  const summary = buildMatchSummary({
    world: summaryWorld,
    players: [
      { id: 0, name: 'Host', color: 1, coreMod: 2, team: TEAM_BLUE },
      { id: 1, name: 'Guest', color: 4, coreMod: 0, team: TEAM_RED },
    ],
    match: { winnerTeam: TEAM_BLUE, simTime: 120 },
    playerName: (id) => (id === 0 ? 'Host' : 'Guest'),
  });
  assert.equal(summary.duration, 120);
  assert.equal(summary.mvpId, 0);
  assert.equal(summary.svpId, 1);
  assert.equal(summary.players[0].coreMod, 2);
  assert.equal(computeMatchScore(summary.players[0]), expected);

  const storage = createMemoryStorage();
  const saved = savePlayerProfile({ name: 'Commander\nAlpha', hero: 6, team: TEAM_RED, coreMod: 2 }, storage);
  assert.equal(saved.name, 'Commander Al');
  assert.equal(saved.heroIdx, 6);
  assert.equal('team' in saved, false, 'teams are assigned per game, never saved');
  assert.equal(saved.coreMod, 2);

  const loaded = loadPlayerProfile(storage);
  assert.deepEqual(loaded, saved);
  const entry = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(APP_VERSION, entry.match(/name="application-version" content="(\d+)"/)[1]);
});

test('steering frames cannot consume a release, rewind steering or restart a released attack', () => {
  const { host, guest, remote } = linkedPlayers();
  const me = guest.world.getLocalMech();
  const deliveries = [];
  guest.transport.send = (packet, urgent) => {
    const received = urgent ? packet : decodeInputBin(encodeInputBin(packet));
    deliveries.push(() => handleNetMessage(host, { ...received, _fromId: 1 }));
  };
  Object.assign(me, { targetAngle: -.44, moveThrottle: 1 });
  guest.setAttackHold(true, .64);
  deliveries[0]();
  guest.triggerSkill(0, 1.63);
  guest.setAttackHold(true, -.91);
  me.targetAngle = 2.73;
  guest.sendInput();
  deliveries[2]();
  assert.ok(!remote.input.s1Queued);
  assert.equal(remote.input.angle, 2.73);
  assert.equal(remote.input.attackAimAngle, -.91);
  deliveries[1]();
  assert.ok(remote.input.s1Queued);
  assert.equal(remote.input.s1AimAngle, 1.63);
  assert.equal(remote.input.angle, 2.73);
  assert.equal(remote.input.attackAimAngle, -.91);
  remote.input.s1Queued = false;
  deliveries[1]();
  assert.equal(remote.input.s1Queued, false);

  guest.sendInput();
  guest.setAttackHold(false);
  deliveries[4]();
  deliveries[3]();
  assert.equal(remote.input.attackHeld, false);
  // A later held fast frame may arrive before the next button down.
  guest.setAttackHold(true, -.3);
  guest.sendInput();
  deliveries[6]();
  assert.equal(remote.input.attackHeld, false);
  deliveries[5]();
  assert.equal(remote.input.attackHeld, true);
  assert.equal(remote.input.attackAimAngle, -.3);
});

test('one reliable guest tap needs no subsequent movement packet to stop firing', () => {
  const { host, guest, remote } = linkedPlayers();
  guest.triggerBasicAttack(.84);
  assert.ok(remote.input.attackQueued && !remote.input.attackHeld);
  assert.equal(remote.input.attackAimAngle, .84);
  remote.attackCd = 0;
  host.world.simulate(.016);
  assert.ok(!remote.input.attackHeld && !remote.input.attackQueued);
  assert.equal(remote.attackAimAngle, .84);
});

test('steering is 12 or 14 bytes and never carries skill counters or a truncated aim', () => {
  const input = {
    type: 'input', round: 7, epoch: 5, inputSeq: 120007, phase: 3, s1: 4, s2: 2, aim: .75,
    steerOnly: true, attack: true, aiAuto: false, angle: -1.65, move: .8,
  };
  for (const attackAim of [undefined, 0, -.62, 3.14]) {
    const packet = encodeInputBin({ ...input, attackAim });
    assert.equal(packet.byteLength, attackAim == null ? 12 : 14);
    const decoded = decodeInputBin(packet);
    assert.deepEqual([decoded.steerOnly, decoded.inputSeq, decoded.round, decoded.epoch, decoded.move, decoded.angle,
      decoded.attack, decoded.attackAim], [true, input.inputSeq, 7, 5, .8, -1.65, true, attackAim]);
    assert.ok(!('s1' in decoded) && !('phase' in decoded) && !('aim' in decoded));
    assert.equal(decodeInputBin(packet.slice(0, packet.byteLength - 1)), null);
  }
});

test('[slow] host time, report and guest AI use elapsed combat time, with no rounding drift or pause time', () => {
  for (const hz of [24, 60, 120]) {
    const { host, guest } = linkedPlayers();
    host._syncMultiplayerHUD = () => {};
    host.world.simTime = host.match.simTime / 1000;
    for (let frame = 0; frame < hz; frame++) host.update(1 / hz, hz);
    assert.equal(host.match.simTime, 2000);
    host.match.paused = true;
    host.update(.05);
    assert.equal(host.match.simTime, 2000);
    host.match.paused = false;
    assert.equal(buildMatchSummary(host).duration, 2000);

    const packet = () => decodeStateBin(encodeStateBin({
      wins: host.wins, meta: host.match, world: encodeWorldSnapshot(host.world, { slowSeq: 1 }, 1),
    }));
    const previous = packet();
    host.world.simTime = 18.992;
    host.update(.025);
    handleNetMessage(guest, { ...packet(), type: 'state' });
    assert.equal(guest.world.simTime, 19.017);
    handleNetMessage(guest, { ...previous, type: 'state' });
    assert.equal(guest.world.simTime, 19.017);
  }
});

test('ordered guest recalls survive old inputs and snapshots, and cannot override a later movement', () => {
  for (const team of [0, 1]) {
    const { host, guest, remote, packets } = linkedPlayers(team);
    const me = guest.world.getLocalMech();
    for (const u of [me, remote]) Object.assign(u, { x: 1800, y: 1800, spawnProtectTimer: 0, moveThrottle: 0 });
    guest.sendInput(true, true);
    assert.equal(remote.recallTimer, 3);
    const sync = new GuestSyncState();
    for (const includeSlow of [true, false]) {
      const world = encodeWorldSnapshot(host.world, { includeSlow }, 1);
      const bytes = encodeStateBin({ meta: { round: 2, tick: 1 }, world }, { includeSlow });
      const packet = decodeStateBin(bytes);
      assert.ok(validWorld(packet.world));
      sync.applyWorldToSimulation(guest.world, packet.world, { localId: 1, dt: .05 });
      assert.equal(guest.world.getLocalMech().recallTimer, 3);
    }
    guest.sendInput(true, false);
    assert.equal(remote.recallTimer, 0);
    const before = packets[0];
    for (const data of [{}, { epoch: 55 }, { round: 3 }, { steerOnly: true }]) {
      handleNetMessage(host, { ...before, ...data, inputSeq: Object.keys(data).length ? 3 : 1, _fromId: 1 });
      assert.equal(remote.recallTimer, 0);
    }
    handleNetMessage(host, { ...before, move: 1, inputSeq: 5, steerOnly: true, _fromId: 1 });
    handleNetMessage(host, { ...before, move: 0, inputSeq: 4, _fromId: 1 });
    host.world.simulate(1 / 60);
    assert.equal(remote.input.moveThrottle, 1);
    assert.equal(remote.recallTimer, 0);
  }
});

test('a late heal at the host stops guest autopilot recalls, but respects manual orders', () => {
  for (const auto of [true, false]) {
    const { host, guest, remote } = linkedPlayers();
    const me = guest.world.getLocalMech();
    guest.isAIEnabled = () => auto;
    for (const unit of [me, remote]) {
      Object.assign(unit, { x: 1800, y: 1800, hp: unit.maxHp * .25, spawnProtectTimer: 0, moveThrottle: 0 });
    }
    guest.sendInput(true, true);
    assert.equal(remote.recallTimer, 3);
    remote.recallTimer = 1 / 60;
    remote.hp = remote.maxHp;
    host.world.simulate(1 / 60);
    assert.equal(remote.recallTimer, 0);
    assert.equal(Math.hypot(remote.x - 1800, remote.y - 1800) < 5, auto);
  }
});

test('a guest can queue two independent dash lengths with intervening steering on either side', () => {
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    const { host, guest, remote, packets } = linkedPlayers(team, 17);
    const w = host.world;
    Object.assign(w, { mechs: [w.getLocalMech(), remote], obstacles: [], structures: [], neutrals: [], minions: [] });
    Object.assign(remote, { x: 1800, y: 1800, spawnProtectTimer: 0 });
    const bearing = .123456 + (team ? -Math.PI : 0);
    guest.triggerSkill(0, bearing, 75);
    guest.sendInput();
    assert.equal(packets.at(-1).distance, undefined);
    assert.equal(remote.input.s1Distance, 75);
    w.simulate(1 / 60);
    assert.ok(remote.dashTimer > 0);
    guest.triggerSkill(2, bearing + Math.PI / 2, 101);
    w.simulate(1 / 60);
    assert.equal(remote.skillBufferDistances[2], 101);
    for (let n = 0; n < 48; n++) w.simulate(1 / 60);
    assert.ok(Math.abs(remote.x - 1800 - 75 * Math.cos(bearing) + 101 * Math.sin(bearing)) < .001);
    assert.ok(Math.abs(remote.y - 1800 - 75 * Math.sin(bearing) - 101 * Math.cos(bearing)) < .001);
    assert.equal(remote.input.fDistance, null);
    assert.equal(remote.skillBufferDistances[2], null);
  }
});

test('both teams see the actual seals and only effective, friendly healing in slow state and JSON', () => {
  const players = [
    { id: 0, team: 0, heroIdx: 19, coreMod: 1 },
    { id: 1, team: 1, heroIdx: 1, coreMod: 2 },
    { id: 2, team: 0, heroIdx: 4, coreMod: 0 },
  ];
  const host = new SimulationWorld();
  host.startMultiplayer({ players, localPlayerId: 0 });
  const healer = host.getHumanMech(0);
  const ally = host.getHumanMech(2);
  const objective = { siegeDamage: 2000, wildDamage: 313, damageDealt: 3045, bossClaims: 3, fangClaims: 2, mitigatedDamage: 352 };
  Object.assign(healer, objective);
  Object.assign(host.duelStats[0], objective);
  healer.hp -= 10;
  ally.hp -= 15;
  healMech(host, healer, 22, undefined, healer);
  healMech(host, ally, 40, undefined, healer);
  healMech(host, ally, 40, undefined, healer);
  const state = encodeWorldSnapshot(host, { includeSlow: true }, 1);
  const binary = encodeStateBin({ meta: { round: 1, tick: 4 }, world: state }, { includeSlow: true });
  for (const raw of [state, decodeStateBin(binary).world]) {
    assert.ok(validWorld(raw));
    const guest = new SimulationWorld();
    guest.startMultiplayer({ players, localPlayerId: 1 });
    new GuestSyncState().applyWorldToSimulation(guest, raw, { localId: 1, dt: .04 });
    for (const world of [host, guest]) {
      const entries = world.getLeaderboardEntries();
      for (const p of players) {
        const row = entries.find(e => e.team === p.team && e.heroIdx === p.heroIdx);
        assert.equal(row.coreMod, p.coreMod);
        assert.equal(row.healingDone, p.id === 0 ? 25 : 0);
        assert.equal(row.allyHealing, p.id === 0 ? 15 : 0);
        for (const [key, amount] of Object.entries(objective)) assert.equal(row[key], p.id === 0 ? amount : 0);
      }
    }
  }
  for (const st of [[0, 0, 0, 13, 14, 0, 0, 0, 0, 1], [0, 0, 20, 0, 0, 10, 11, 0, 0, 1]]) {
    const world = { ...state, st };
    assert.equal(validWorld(world), false);
    assert.equal(decodeStateBin(encodeStateBin({ meta: { round: 1, tick: 4 }, world }, { includeSlow: true })), null);
  }
  assert.equal(validWorld({ ...state, st: [0, 0, 0, 13, 14] }), false);
  assert.equal(validWorld({ ...state, st: [0, 0, 0, 13] }), false);
});

test('only the defeated guest receives a reliable recap, including after a reconnect, and revival clears it', () => {
  const { host, guest, remote } = linkedPlayers();
  const client = host.clients.get(1);
  client.id = 1;
  const reports = [];
  host.transport.sendOnChannel = (seat, packet, urgent) => {
    if (packet.type !== 'recap') return;
    assert.ok(urgent);
    assert.equal(seat.id, 1);
    reports.push(packet);
  };
  remote.spawnProtectTimer = 0;
  remote.hp = 42;
  damageMech(host.world, remote, 100, null, '开明兽', {
    fieldSource: 'defense', structureRole: 'outer', dmgSource: 'env', ignoreBurstCap: true,
  });
  assert.equal(remote.dead, true);
  broadcastControllerSnapshot(host, true);
  broadcastControllerSnapshot(host, true);
  assert.equal(reports.length, 1);
  assert.deepEqual(reports[0].recap.sources, [{ id: 'outer', amount: 42 }]);
  const wire = reports[0];
  const snapshot = () => guest.sync.applyWorldToSimulation(guest.world,
    encodeWorldSnapshot(host.world, { includeSlow: true }, 1), { localId: 1, dt: .05 });
  handleNetMessage(guest, { ...wire, recap: { ...wire.recap, sources: [{ id: 'other', amount: 42 }] } });
  assert.ok(!guest.sync.pendingRecap);
  handleNetMessage(guest, wire);
  assert.ok(guest.sync.pendingRecap);
  snapshot();
  const me = guest.world.getLocalMech();
  assert.deepEqual(me.deathBreakdown, wire.recap);
  host.clients.set(1, { id: 1, connected: true });
  broadcastControllerSnapshot(host, true);
  assert.equal(reports.length, 2);
  me.deathBreakdown = null;
  guest.sync.reset();
  handleNetMessage(guest, reports[1]);
  snapshot();
  const back = guest.world.getLocalMech();
  assert.deepEqual(back.deathBreakdown, wire.recap);
  guest.world.setCameraPeek({ x: 1000, y: 1200, active: true });
  remote.dead = false;
  remote.hp = remote.maxHp;
  snapshot();
  handleNetMessage(guest, wire);
  assert.ok(!back.deathBreakdown && !guest.sync.pendingRecap);
  assert.equal(guest.world._camPeek, null);
});

test('the room seal follows the live profile even without storage, and is locked during a match', () => {
  const { host, guest, packets } = linkedPlayers();
  host.match = guest.match = null;
  host.players = guest.players.map(p => ({ ...p, color: p.heroIdx, coreMod: 0 }));
  host.showReady = guest.showReady = host._hostBroadcastLobby = () => {};
  guest.localProfile = { name: '晨星', color: 8, coreMod: 2 };
  guest.syncLocalProfile();
  assert.equal(packets[0].coreMod, 2);
  assert.equal(host.players[1].coreMod, 2);
  guest.localProfile.color = 6;
  guest.syncLocalProfile();
  assert.equal(host.players[1].coreMod, 2);
  host.match = guest.match = { phase: 'countdown' };
  guest.localProfile.coreMod = 0;
  guest.syncLocalProfile();
  assert.equal(packets.length, 2);
  host.receive({ ...packets[0], coreMod: 1, _fromId: 1 });
  assert.equal(host.players[1].coreMod, 2);
});

function disconnectedPilot(t) {
  const { host, join } = waitingRoom(t);
  const first = join('first');
  first.hello({ color: 8, coreMod: 1 });
  const { key } = first.sent[0];
  assert.match(key, /^[a-f0-9]{32}$/);
  assert.ok(!JSON.stringify(first.sent.slice(1)).includes(key));
  assert.ok(!JSON.stringify(host.players).includes(key));
  host.world.startMultiplayer({
    players: host.players.map(p => ({ ...p, heroIdx: p.color })), localPlayerId: 0,
  });
  host.match = { ...host.newMeta(2), phase: 'playing', tick: 11 };
  host.round = 2;
  host.world.state = 'playing';
  host.broadcast = urgent => assert.ok(urgent);
  const unit = host.world.getHumanMech(1);
  unit.hp -= 47;
  unit.skillCooldowns[0] = 6;
  Object.assign(unit.input, { s1Queued: true, attackHeld: true, moveThrottle: 1 });
  first.close();
  function back(changes = {}) {
    const conn = join('return', true);
    conn.emit('data', { type: 'hello', protocol: host.transport.protocol,
      profile: { color: 3, coreMod: 2 }, resume: { id: 1, key, round: 2, ...changes } });
    return conn;
  }
  return { host, unit, first, back };
}

test('[slow] the last pilot can resume the same living body after a stretch of real computer play', t => {
  const { host, unit, back } = disconnectedPilot(t);
  assert.equal(host.connected, true);
  assert.equal(host.clients.size, 0);
  const x = unit.x, y = unit.y;
  assert.equal(unit.linkPilot, true);
  assert.ok(!unit.input.s1Queued && !unit.input.attackHeld && !unit.input.moveThrottle);
  host.heartbeat();
  for (let i = 0; i < 60; i++) host.world.advanceFrame(1 / 30);
  assert.ok(Math.hypot(unit.x - x, unit.y - y) > 40);
  assert.ok(unit.skillCooldowns[0] > 0 && unit.skillCooldowns[0] < 6);
  const before = [unit.x, unit.y, unit.hp, ...unit.skillCooldowns];
  const live = back();
  assert.equal(live.sent[0].resumed, true);
  assert.equal(host.clients.get(1).conn, live);
  assert.equal(host.world.getHumanMech(1), unit);
  assert.equal(unit.linkPilot, false);
  assert.deepEqual([unit.x, unit.y, unit.hp, ...unit.skillCooldowns], before);
  assert.deepEqual([unit.team, unit.heroIdx, unit.coreMod], [TEAM_BLUE, 8, 1]);
  const next = back();
  live.close();
  assert.equal(host.clients.get(1).conn, next);
  assert.equal(unit.linkPilot, false);
  next.emit('data', { type: 'reject', message: 'leave' });
  assert.equal(host.connected, true);
});

test('a different ticket, round, slot or an expired claim cannot displace the computer or pause a duo', t => {
  const { host, unit, back } = disconnectedPilot(t);
  for (const bad of [{ key: '' }, { key: '0'.repeat(32) }, { id: 0 }, { round: 1 }]) {
    assert.equal(back(bad).sent[0].type, 'reject');
  }
  assert.equal(host.recovery.seats.size, 1);
  const { until } = host.recovery.seats.get(1);
  host.recovery.expire(until - 1);
  assert.equal(host.recovery.seats.size, 1);
  host.recovery.expire(until);
  assert.equal(back().sent[0].type, 'reject');
  host.heartbeat();
  assert.equal(unit.linkPilot, true);
  assert.equal(host.match.paused, false);
  assert.equal(host.connected, true);
  host.syncState = host.sendOver = () => {};
  host.world.structures.find(s => s.kind === 'base' && s.team === TEAM_RED).hp = 0;
  host.checkWin();
  assert.equal(host.match.summary.players.length, 2);
  assert.deepEqual(host.players.map(p => p.id), [0]);
  assert.equal(host.overAcked, true);
});

test('a lost heartbeat leaves a duo running and a late rejoin cannot rewind a frozen result', t => {
  const { host, join } = waitingRoom(t);
  const original = join('guest');
  original.hello({ color: 8 });
  const { key } = original.sent[0];
  host.world.startMultiplayer({ players: host.players.map(p => ({ ...p, heroIdx: p.color })), localPlayerId: 0 });
  host.match = { ...host.newMeta(1), phase: 'playing', tick: 23 };
  host.round = 1;
  host.world.state = 'playing';
  host.clients.get(1).lastHeard = performance.now() - 5500;
  host.heartbeat();
  assert.equal(host.clients.size, 0);
  assert.equal(host.world.getHumanMech(1).linkPilot, true);
  assert.equal(host.match.paused, false);
  host.syncState = () => {};
  host.world.structures.find(s => s.kind === 'base' && s.team === TEAM_RED).hp = 0;
  host.checkWin();
  const summary = host.match.summary;
  const fresh = join('return', true);
  fresh.emit('data', { type: 'hello', protocol: host.transport.protocol, resume: { id: 1, key, round: 1 } });
  assert.equal(host.clients.size, 1);
  assert.equal(host.match.phase, 'over');
  assert.equal(host.match.summary, summary);
  assert.equal(fresh.sent.find(m => m.type === 'over').summary, summary);
  assert.ok(!JSON.stringify(fresh.sent).includes(key));
});
