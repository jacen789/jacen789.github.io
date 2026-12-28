import test from 'node:test';
import assert from 'node:assert/strict';
import { FANG_DROP_SECONDS, FANG_REACH, FANG_SECONDS, FANG_TAKE_RADIUS } from '../js/core/constants.js';
import { fangControl, ledByFang } from '../js/core/battle-guide.js';
import { damageNeutral, stepStructuresAndNeutrals } from '../js/engine/objectives.js';
import { markMechDeadForRespawn, respawnHumanMech } from '../js/engine/combat.js';
import { activateHeroSkill, stepMechSkillTimers } from '../js/engine/skills.js';
import { SimulationWorld } from '../js/engine/world.js';

function pit(team = 0) {
  const w = new SimulationWorld();
  const hunter = w.startSolo({ heroIdx: 6, team });
  const foe = w.mechs.find(m => m.team !== team);
  const ally = w.mechs.find(m => m.kind === 'bot' && m.team === team);
  const camp = w.neutrals.find(c => c.kind === 'overlord');
  Object.assign(camp, { alive: true, hp: 1, respawnTimer: 0 });
  w.nextWave = Infinity;
  for (const hero of w.mechs) hero.spawnProtectTimer = 0;
  const put = (m, dx, dy = 0) => Object.assign(m, { x: camp.x + dx, y: camp.y + dy });
  const advance = frames => {
    for (let n = 0; n < frames; n++) stepStructuresAndNeutrals(w, 1 / 60);
  };
  const xp = hunter.powerLen;
  damageNeutral(w, camp, 100, hunter.id);
  assert.equal(camp.dropTime, FANG_DROP_SECONDS);
  assert.ok(hunter.powerLen > xp && !hunter.overlordBuffTimer);
  return { w, camp, hunter, foe, ally, advance, put };
}

test('the last hit never owns the fang and both sides can deny it, regardless of seat order', () => {
  for (const team of [0, 1]) {
    const { w, camp, hunter, foe, advance, put } = pit(team);
    put(foe, -4);
    advance(61);
    assert.ok(camp.dropTime > 0 && !foe.overlordBuffTimer, 'wait for the fang to land');
    put(hunter, FANG_TAKE_RADIUS);
    advance(60);
    assert.ok(camp.dropTime > 0 && fangControl(camp, w.mechs).contested);
    assert.ok(fangControl(camp, [...w.mechs].reverse()).contested);
    put(hunter, FANG_TAKE_RADIUS + .1);
    advance(1);
    assert.equal(camp.dropTime, 0);
    assert.equal(fangControl(camp, w.mechs).carrier, null, 'a claimed fang cannot be taken again');
    assert.equal(foe.overlordBuffTimer, FANG_SECONDS);
    assert.equal(foe.fangClaims, 1);
    assert.equal(hunter.bossClaims, 1);
    assert.equal(hunter.fangClaims || 0, 0);
    assert.equal(w.getLeaderboardEntries().filter(r => r.fangClaims > 0).length, 1);
    put(hunter, 0);
    advance(8);
    assert.ok(!hunter.overlordBuffTimer);
    markMechDeadForRespawn(w, foe);
    assert.equal(foe.overlordBuffTimer, 0);
    respawnHumanMech(w, foe);
    assert.equal(foe.overlordBuffTimer, 0);
    assert.equal(camp.dropTime, 0);
  }
});

test('Kui can knock the rival from the circle and take the fang with one real cast', () => {
  const { w, camp, hunter, foe, advance, put } = pit();
  put(hunter, -52);
  put(foe, 36);
  foe.kind = 'remote';
  w.practice = { scene: 'fang' };
  w.mechs = [hunter, foe];
  for (const m of w.mechs) m.input.moveThrottle = m.moveThrottle = 0;
  advance(90);
  assert.ok(fangControl(camp, w.mechs).contested);
  assert.ok(activateHeroSkill(w, hunter, 0));
  for (let i = 0; i < 18; i++) w.simulate(1 / 60);
  assert.ok(foe.x - camp.x > FANG_TAKE_RADIUS);
  assert.ok(hunter.overlordBuffTimer > 44 && !foe.overlordBuffTimer);
});

test('the fang expires during a stand-off and never respawns on an empty timer', () => {
  const { camp, hunter, foe, advance, put } = pit();
  put(hunter, -30);
  put(foe, 30);
  advance(60 * FANG_DROP_SECONDS + 1);
  assert.ok(!camp.dropTime && !hunter.overlordBuffTimer && !foe.overlordBuffTimer);
  put(foe, 400);
  assert.equal(fangControl(camp, [hunter]).carrier, null);
  advance(64 * 60);
  assert.ok(camp.alive && !camp.dropTime && !hunter.overlordBuffTimer);
});

test('nearby human has a short chance to collect ahead of allied AI but cannot claim while intangible', () => {
  const { w, camp, hunter, ally, advance, put } = pit();
  put(hunter, 185);
  put(ally, 0);
  advance(90);
  assert.ok(camp.dropTime && !ally.overlordBuffTimer);
  put(hunter, 56);
  hunter.ghostTimer = 1;
  assert.equal(fangControl(camp, [hunter]).carrier, null);
  hunter.ghostTimer = 0;
  advance(1);
  assert.equal(hunter.overlordBuffTimer, FANG_SECONDS);
  const troop = { x: hunter.x + FANG_REACH, y: hunter.y, team: hunter.team };
  assert.ok(ledByFang(troop, w.mechs));
  assert.ok(!ledByFang({ ...troop, team: 1 - hunter.team }, w.mechs));
  assert.ok(!ledByFang({ ...troop, x: troop.x + 1 }, w.mechs));
  stepMechSkillTimers(w, hunter, FANG_SECONDS);
  assert.ok(!ledByFang(troop, w.mechs));

  const other = pit(1);
  other.put(other.hunter, 215);
  other.put(other.ally, 0);
  other.advance(185);
  assert.equal(other.ally.overlordBuffTimer, FANG_SECONDS);
});
