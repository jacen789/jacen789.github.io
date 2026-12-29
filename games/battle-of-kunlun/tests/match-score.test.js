import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMatchScore } from '../js/core/match-score.js';
import { damageMech } from '../js/engine/damage.js';
import { healMech } from '../js/engine/progression.js';
import { damageNeutral, damageStructure } from '../js/engine/objectives.js';
import { stepPendingSpawns } from '../js/engine/world-spawner.js';
import { SimulationWorld } from '../js/engine/world.js';

test('the same heal is worth more when it saves an ally, and only real wounds count', () => {
  const score = computeMatchScore;
  assert.ok(score({ healingDone: 500, allyHealing: 500 }) > score({ healingDone: 2000 }));
  assert.equal(score({ healingDone: 500, allyHealing: 900 }), score({ healingDone: 500, allyHealing: 500 }));
  const carry = { kills: 10, assists: 1, damageDealt: 3600, wildDamage: 1600, deaths: 6, healingDone: 500 };
  assert.ok(score({ kills: 2, assists: 12, deaths: 3, healingDone: 1400, allyHealing: 850, damageDealt: 1500 }) > score(carry));
  assert.ok(score({ kills: 5, assists: 8, deaths: 3, siegeDamage: 1900, damageDealt: 4250, bossClaims: 1 }) > score(carry));
  assert.ok(score({ damageDealt: 4200, wildDamage: 4200 }) < score({ damageDealt: 600 }));
  assert.ok(score({ kills: 5 }) > score({ kills: 20 }) - score({ kills: 15 }));
  assert.ok(score({ bossClaims: 1 }) > 0 && score({ fangClaims: 1 }) > 0);
  assert.equal(score(null), 0);
});

test('finishing an opponent cannot use up credit for helping on the next one', () => {
  const score = (kills, assists) => computeMatchScore({ kills, assists });
  const first = score(0, 1);
  assert.equal(first, score(1, 0));
  assert.ok(first > 0);
  assert.equal(score(10, 1) - score(10, 0), first);
  assert.equal(score(1, 12) - score(0, 12), first);
  assert.ok(score(0, 9) - score(0, 8) < first);
  assert.ok(score(9, 0) - score(8, 0) < score(0, 9) - score(0, 8));
});

test('blocked attacks give no siege credit, and even a lethal attack spends only the unshielded life', () => {
  const w = new SimulationWorld();
  w.startSolo({ team: 0 });
  const bot = w.mechs.find(m => m.team === 0 && m.kind === 'bot');
  const door = w.structures.find(s => s.team === 1 && s.kind === 'turret');
  const base = w.structures.find(s => s.team === 1 && s.kind === 'base');
  const same = unit => unit.team === bot.team && unit.heroIdx === bot.heroIdx;
  const row = () => w.getLeaderboardEntries().find(same);
  damageStructure(w, door, 2000, bot.id);
  assert.equal(row().siegeDamage, 0);
  base.hp = 33;
  assert.equal(damageStructure(w, base, 99999, bot.id).dmg, 32);
  assert.equal(damageStructure(w, base, 99999, bot.id).dmg, 0);
  assert.equal(row().siegeDamage, 32);
  assert.equal(row().damageDealt, 32);
  const before = row().mvpScore;
  w.mechs.splice(w.mechs.indexOf(bot), 1);
  w.queueBotRespawn(bot.heroIdx, bot.team, .1);
  assert.equal(row().siegeDamage, 32);
  stepPendingSpawns(w, .2);
  assert.equal(w.mechs.find(same).siegeDamage, 32);
  assert.equal(row().mvpScore, before);
});

test('boss credit counts each recent combatant and healer once, excluding bystanders and expired tags', () => {
  const w = new SimulationWorld();
  w.startSolo({ team: 0 });
  const [killer, ally, healer, late, bystander] = w.mechs.filter(m => m.team === 0);
  const rival = w.mechs.find(m => m.team === 1);
  const dragon = w.neutrals.find(c => c.kind === 'tyrant');
  Object.assign(dragon, { alive: true, hp: 120, respawnTimer: 0 });
  w.simTime = 100;
  const hit = (actor, amount = 5) => damageNeutral(w, dragon, amount, actor.id);
  hit(late);
  w.simTime += 8;
  hit(ally);
  hit(ally);
  hit(rival);
  Object.assign(bystander, { x: dragon.x, y: dragon.y });
  ally.hp -= 15;
  healMech(w, ally, 20, undefined, healer);
  healMech(w, ally, 25, undefined, bystander);
  ally.dead = healer.dead = late.dead = true; // Death must not erase a recent tag or refresh an old one.
  const hp = dragon.hp;
  assert.equal(hit(killer, 500).dmg, hp);
  for (const m of [killer, ally, healer]) assert.equal(m.bossClaims, 1);
  for (const m of [rival, late, bystander]) assert.equal(m.bossClaims || 0, 0);
  assert.equal(killer.wildDamage, hp);
  assert.equal(w.getLeaderboardEntries().filter(r => r.bossClaims).length, 3);
});

test('the impact still shows full force, but a finisher only earns the remaining hero health once', () => {
  for (const owner of [0, 1]) {
    const world = new SimulationWorld();
    const players = [0, 1].map(id => ({ id, team: id, heroIdx: id, coreMod: 1 }));
    world.startMultiplayer({ players, localPlayerId: 0 });
    const hero = world.getHumanMech(owner), victim = world.getHumanMech(1 - owner);
    Object.assign(victim, { spawnProtectTimer: 0, hp: 3, shieldTimer: 0 });
    const impact = damageMech(world, victim, 300, hero.id, '交锋', { dmgSource: 'basic' });
    assert.ok(impact.killed && impact.dmg > 3);
    for (const entry of [hero, world.getHeroStat(owner, hero.heroIdx), world.duelStats[owner],
      world.getLeaderboardEntries().find(p => p.team === owner && p.heroIdx === hero.heroIdx)]) {
      assert.equal(entry.damageDealt, 3);
    }
  }
});

test('mitigation scores saved health, only from enemies and gates, with bounded returns', () => {
  const w = new SimulationWorld();
  const me = w.startSolo({ team: 0, heroIdx: 1, assist: false });
  const enemy = w.mechs.find(m => m.team === 1);
  const ally = w.mechs.find(m => m.team === 0 && m !== me);
  const block = (actor, opts = {}) => {
    me.shieldTimer = 2;
    const hit = damageMech(w, me, 40, actor?.id, 'guard', opts);
    assert.ok(hit.blocked);
    return me.mitigatedDamage || 0;
  };
  assert.equal(block(null, { dmgSource: 'env', ownerTeam: 1, fieldSource: 'defense' }), 0);
  assert.equal(block(null, { dmgSource: 'env', ownerTeam: 1 }), 0);
  assert.equal(block(null, { tower: true, ownerTeam: 0 }), 0);
  assert.equal(block(ally), 0);
  const salvo = new Map();
  enemy.role = 'assassin';
  const saved = block(enemy, { salvo });
  assert.ok(saved > 0 && saved < me.maxHp);
  assert.equal(salvo.size, 0);
  assert.equal(enemy.preyUntil?.has(me) ?? false, false);
  assert.equal(me.focusDamage || 0, 0);
  me.hp = 12;
  assert.equal(block(null, { tower: true, ownerTeam: 1, ignoreBurstCap: true }), saved + 12);
  assert.equal(w.getLeaderboardEntries().find(p => p.team === me.team && p.heroIdx === me.heroIdx).mitigatedDamage, saved + 12);
  const score = mitigatedDamage => computeMatchScore({ mitigatedDamage });
  assert.equal(score(600), 4);
  assert.ok(score(1200) - score(600) < score(600));
  assert.ok(score(1e6) <= 8);
  assert.equal(score(-1), 0);
});

test('focus mitigation counts the difference after the single-hit cap, never the raw hit', () => {
  const w = new SimulationWorld();
  const me = w.startSolo({ team: 0, heroIdx: 1, assist: false });
  const [first, second] = w.mechs.filter(m => m.team === 1);
  me.shieldTimer = 0;
  damageMech(w, me, 9000, first.id);
  assert.equal(me.mitigatedDamage || 0, 0);
  me.focusDamage = me.maxHp;
  const hit = damageMech(w, me, 25, second.id, '', { dmgSource: 'basic', ignoreCoreMod: true });
  assert.ok(me.mitigatedDamage > 0);
  assert.equal(me.mitigatedDamage + hit.dmg, 25);
});
