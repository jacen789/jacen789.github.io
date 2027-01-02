import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getHeroMaxHp, HERO_ROSTER, HP_PER_LEVEL, LENGTH_TIERS, levelProgress, MAX_MECH_LENGTH,
  COMBAT_DEPTH_CONFIG, RESPAWN_CONFIG, SKILL_CONFIG, TEAM_BLUE, TEAM_RED,
} from '../js/core/constants.js';
import { WINGED_FILE } from '../js/core/lanes.js';
import { getLengthTier, getMechTier } from '../js/core/roster.js';
import { SimulationWorld } from '../js/engine/world.js';
import { getBasicAttackConfig } from '../js/engine/basic-attack.js';
import { damageMech, getRespawnDelay, growMech, healMech, markMechDeadForRespawn, respawnHumanMech, stripTail } from '../js/engine/combat.js';
import { damageMinion, deployWave } from '../js/engine/minions.js';
import { damageFieldTarget, damageStructure, damageNeutral, getTeamTurret } from '../js/engine/objectives.js';
import { activateHeroSkill, stepMechSkillTimers } from '../js/engine/skills.js';
import { buildLeaderboardEntries } from '../js/engine/world-scoreboard.js';
import { decodeStateBin, encodeStateBin, validWorld } from '../js/net/codec.js';
import { encodeWorldSnapshot, GuestSyncState } from '../js/net/sync.js';

test('one level scale for health, basic attack, skill milestones, progress and the scoreboard', () => {
  const world = new SimulationWorld();
  const hero = world.startSolo({ team: TEAM_BLUE, heroIdx: 6, coreMod: 0 });
  const base = getBasicAttackConfig(hero).dmg;
  const health = hero.maxHp;
  assert.equal(hero.powerLen, 5);
  assert.equal(getMechTier(hero).level, 1);
  assert.equal(levelProgress(5).needed, 4);
  assert.equal(levelProgress(5).ratio, 0);
  hero.hp -= 32;
  for (let power = 5; power <= MAX_MECH_LENGTH; power++) {
    if (power > 5) assert.equal(growMech(world, hero, 1), 1);
    const { tier, ratio, earned, needed } = levelProgress(power);
    assert.equal(getMechTier(hero), tier);
    assert.equal(tier.level, 1 + LENGTH_TIERS.indexOf(tier));
    assert.equal(hero.maxHp, health + (tier.level - 1) * HP_PER_LEVEL);
    assert.equal(hero.maxHp - hero.hp, 32, 'level-up carries missing health through');
    assert.equal(getBasicAttackConfig(hero).dmg, base * (1 + (tier.level - 1) * .015));
    assert.ok(ratio >= 0 && ratio <= 1);
    if (power < MAX_MECH_LENGTH) assert.ok(earned >= 0 && earned < needed && ratio === earned / needed);
    else assert.ok(!needed && ratio === 1 && tier.level === 25);
    if (tier.minLen === power) {
      const score = buildLeaderboardEntries(world).find(e => e.isSelf);
      assert.equal(score.level, tier.level);
      for (const h of HERO_ROSTER) assert.equal(getHeroMaxHp(h.idx, power), getHeroMaxHp(h.idx, 5) + tier.tier * HP_PER_LEVEL);
    }
  }
  assert.equal(growMech(world, hero, 30), 0);
  assert.deepEqual(world.popups.map(p => p.text),
    ['6级 · 招式强化', '11级 · 招式强化', '16级 · 招式强化', '21级 · 招式强化', '25级 · 满级']);
  for (const [stage, threshold] of [40, 80, 120, 160].entries()) {
    assert.equal(getLengthTier(threshold - 1).evoStage, stage);
    assert.equal(getLengthTier(threshold).evoStage, stage + 1);
    assert.equal(getLengthTier(threshold).level, 6 + stage * 5);
  }
});

const experience = hero => (hero.powerLen - 5) * 100 + hero.xpRemainder;

test('a gank never taxes the resident laner before decision time, even on a hunter last hit', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const hunter = w.startSolo({ team, heroIdx: 3, rosterSeed: 453 });
    const ally = role => w.mechs.find(m => m.team === team && m.role === role);
    const mage = ally('mage'), shooter = ally('marksman'), support = ally('support');
    w.mechs = [hunter, mage, shooter, support];
    w.obstacles = [];
    Object.assign(hunter, { x: 1800, y: 1800 });
    Object.assign(mage, { x: 2240, y: 1800 });
    const collect = (by, lane = 'mid') => {
      const before = w.mechs.map(experience);
      damageMinion(w, { lane, serial: WINGED_FILE, team: 1 - team, x: 1800, y: 1800, alive: true, hp: 1 }, 1, team, by);
      return w.mechs.map((m, i) => experience(m) - before[i]);
    };
    assert.deepEqual(collect(mage), [0, 200, 0, 0]);
    assert.deepEqual(collect(hunter), [0, 200, 0, 0]);
    assert.deepEqual(collect(null), [0, 100, 0, 0]);
    mage.x++;
    assert.deepEqual(collect(hunter), [200, 0, 0, 0]);
    mage.x--;
    w.obstacles = [{ x1: 2000, y1: 1700, x2: 2000, y2: 1900, r: 15 }];
    assert.deepEqual(collect(hunter), [200, 0, 0, 0]);
    w.obstacles = [];
    mage.dead = true;
    assert.deepEqual(collect(hunter), [200, 0, 0, 0]);
    for (const m of [shooter, support]) Object.assign(m, { x: 1820, y: 1800 });
    assert.deepEqual(collect(shooter, 'bottom'), [0, 0, 160, 80]);
    assert.deepEqual(collect(hunter, 'bottom'), [0, 0, 120, 120]);
    w.simTime = COMBAT_DEPTH_CONFIG.overdrivePhaseSec;
    assert.deepEqual(collect(shooter, 'bottom'), [60, 0, 120, 60]);
  }
});

test('nearby active allies earn lane experience on hero, soldier and tower last hits exactly once', () => {
  const w = new SimulationWorld();
  const hero = w.startSolo({ team: TEAM_BLUE });
  w.obstacles = [];
  deployWave(w);
  const victims = w.minions.filter(m => m.team === TEAM_RED).slice(0, 3);
  const [ally, out, dead] = w.mechs.filter(m => m.team === TEAM_BLUE && m !== hero);
  const enemy = w.mechs.find(m => m.team === TEAM_RED);
  for (const m of [hero, ally, out, dead, enemy, ...victims]) Object.assign(m, { x: 1400, y: 1400 });
  out.x += 441;
  ally.x += 440;
  dead.dead = true;
  damageFieldTarget(w, victims[0], 1000, hero.id);
  assert.equal(damageMinion(w, victims[0], 1000, 0), 0);
  assert.deepEqual([hero, ally, out, dead, enemy].map(experience), [80, 40, 0, 0, 0]);
  damageMinion(w, victims[1], 1000, 0);
  damageMinion(w, victims[2], 1000, 0);
  assert.deepEqual([hero, ally, out, dead, enemy].map(experience), [170, 130, 0, 0, 0]);
  assert.equal(getMechTier(hero).level, 1);
  const tower = getTeamTurret(w, TEAM_RED, 'bottom');
  Object.assign(hero, { x: tower.x, y: tower.y + 200 });
  w.minions.push({ alive: true, x: tower.x, y: tower.y + 110, team: hero.team });
  assert.ok(damageStructure(w, tower, 9999, hero.id).destroyed);
  assert.deepEqual([hero, ally, out, dead, enemy].map(experience), [470, 330, 200, 0, 0]);
});

test('solo farming beats clumping and small fractions add up for every seat, including the support', () => {
  for (const team of [0, 1]) for (const count of [1, 2, 3, 4, 5]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team, heroIdx: 1 });
    const allies = [pilot, ...w.mechs.filter(m => m.team === team && m !== pilot)];
    const group = allies.slice(0, count);
    for (const ally of group) Object.assign(ally, { x: 1800, y: 1800 });
    // Once the jungler's lane exemption has ended, all five roles participate.
    w.simTime = COMBAT_DEPTH_CONFIG.overdrivePhaseSec;
    const farm = () => {
      w.minions.length = 0;
      deployWave(w);
      for (const soldier of w.minions) {
        if (soldier.team === team || soldier.lane !== 'mid') continue;
        Object.assign(soldier, { x: 1800, y: 1800 });
        damageMinion(w, soldier, soldier.hp, team, pilot);
      }
    };
    farm();
    assert.equal(getMechTier(pilot).level, count <= 2 ? 2 : 1);
    for (let i = 1; i < 5; i++) farm();
    assert.equal(experience(pilot), [0, 3000, 2400, 1800, 1440, 1200][count]);
    for (const ally of group.slice(1)) assert.equal(experience(ally), experience(pilot) / 2);
    for (const away of allies.slice(count)) assert.equal(experience(away), 0);
    assert.equal(group.reduce((sum, m) => sum + experience(m), 0), count === 1 ? 3000 : 3600);
  }
});

test('cross-wall bystanders take no lane share and ranged last hits survive the distance limit', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team: 0 });
  const ally = w.mechs.find(m => m.team === 0 && m !== pilot);
  Object.assign(pilot, { x: 1100, y: 1800 });
  Object.assign(ally, { x: 1980, y: 1800 });
  w.obstacles = [{ x1: 1910, y1: 1600, x2: 1910, y2: 2000, r: 24 }];
  const soldier = () => ({ serial: WINGED_FILE, team: 1, x: 1800, y: 1800, alive: true, hp: 1 });
  damageMinion(w, soldier(), 1, 0, pilot);
  assert.deepEqual([pilot, ally].map(experience), [200, 0]);
  damageMinion(w, soldier(), 1, -1);
  assert.deepEqual([pilot, ally].map(experience), [200, 0]);
  pilot.x = 1800;
  damageMinion(w, soldier(), 1, 0);
  assert.deepEqual([pilot, ally].map(experience), [300, 0]);
});

test('a passing ally cannot dilute a hunt, and sharing the reward never duplicates a blessing', () => {
  for (const team of [0, 1]) for (const count of [1, 2, 3, 4, 5]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team, heroIdx: 3 });
    const camp = w.neutrals.find(c => c.kind === 'red_buff');
    const allies = [pilot, ...w.mechs.filter(m => m.team === team && m !== pilot)];
    const enemy = w.mechs.find(m => m.team !== team);
    for (const a of [...allies, enemy]) Object.assign(a, { x: camp.x - 100, y: camp.y });
    for (const a of [...allies.slice(1, count), enemy]) damageNeutral(w, camp, 1, a.id);
    w.simTime = 6;
    assert.ok(damageNeutral(w, camp, 10000, pilot.id).killed);
    damageNeutral(w, camp, 10000, pilot.id);
    assert.equal(experience(pilot), [0, 400, 320, 240, 192, 160][count]);
    assert.ok(pilot.redBuffTimer > 0);
    for (const a of allies.slice(1, count)) assert.equal(experience(a), experience(pilot) / 2);
    for (const a of [...allies.slice(count), enemy]) assert.equal(experience(a), 0);
    for (const a of [...allies.slice(1), enemy]) assert.ok(!a.redBuffTimer);
  }
});

test('only a two-level solo lead trims ordinary camp income, never a blessing or a partner’s share', () => {
  for (const team of [0, 1]) for (const role of ['assassin', 'mage']) {
    const take = (options = {}) => {
      const w = new SimulationWorld();
      w.startSolo({ team, heroIdx: 3, rosterSeed: 4 });
      const friends = w.mechs.filter(m => m.team === team);
      const lead = friends.find(m => m.role === role);
      const other = friends.find(m => m !== lead);
      const c = w.neutrals.find(n => n.kind === 'blue_buff');
      for (const hero of [lead, other]) Object.assign(hero, { x: c.x + 60, y: c.y });
      growMech(w, lead, 10);
      if (options.near) {
        growMech(w, other, 4);
        other.dead = true;
      }
      if (options.late) w.simTime = COMBAT_DEPTH_CONFIG.overdrivePhaseSec;
      if (options.shared) damageNeutral(w, c, 1, other.id);
      const before = experience(lead);
      damageNeutral(w, c, 10000, lead.id);
      assert.ok(lead.blueBuffTimer > 0);
      if (options.shared) assert.equal(experience(other), 160);
      return experience(lead) - before;
    };
    assert.equal(take(), 200);
    assert.equal(take({ near: true }), 400, 'a fallen second place still counts');
    assert.equal(take({ shared: true }), 320);
    assert.equal(take({ late: true }), 400);
  }
});

test('stale, distant or defeated hunters no longer share, and a boss rewards everyone still alive', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team: 0 });
  const camp = w.neutrals.find(c => c.kind === 'blue_buff');
  const [late, far, fallen, nearby] = w.mechs.filter(m => m.team === pilot.team && m !== pilot);
  for (const a of [pilot, late, far, fallen, nearby]) Object.assign(a, { x: camp.x, y: camp.y + 70 });
  damageNeutral(w, camp, 1, late.id);
  w.simTime = 6.1;
  for (const a of [far, fallen]) damageNeutral(w, camp, 1, a.id);
  far.x += 600;
  fallen.dead = true;
  damageNeutral(w, camp, 10000, pilot.id);
  assert.deepEqual([pilot, late, far, fallen, nearby].map(experience), [400, 0, 0, 0, 0]);
  const boss = w.neutrals.find(c => c.kind === 'tyrant');
  boss.alive = true;
  damageNeutral(w, boss, 10000, pilot.id);
  assert.ok(experience(far) > 0);
  assert.equal(experience(nearby), experience(far));
  assert.equal(experience(pilot), experience(far) + 400);
  assert.equal(experience(fallen), 0);
});

test('a fraction carries through death and fast network frames, never across a cap or a new match', () => {
  const players = [{ id: 0, heroIdx: 3, team: 0 }, { id: 1, heroIdx: 1, team: 1 },
    { id: 2, heroIdx: 4, team: 0 }];
  const make = id => {
    const w = new SimulationWorld();
    w.startMultiplayer({ players, localPlayerId: id });
    return w;
  };
  const host = make(0);
  const local = host.getLocalMech();
  const ally = host.getHumanMech(2);
  for (const a of [local, ally]) Object.assign(a, { x: 1800, y: 1800 });
  damageMinion(host, { team: 1, x: 1800, y: 1800, alive: true, hp: 1 }, 1, 0, local);
  markMechDeadForRespawn(host, ally);
  respawnHumanMech(host, ally);
  assert.deepEqual([local, ally].map(experience), [80, 40]);
  host.getHumanMech(1).xpRemainder = 24;
  for (const id of [1, 2]) for (const includeSlow of [true, false]) {
    const guest = make(id);
    const world = encodeWorldSnapshot(host, { includeSlow }, id);
    const packet = decodeStateBin(encodeStateBin({ meta: { round: 1, tick: 1 }, world }, { includeSlow }));
    assert.ok(validWorld(packet.world));
    const sync = new GuestSyncState();
    for (let i = 0; i < 2; i++) sync.applyWorldToSimulation(guest, packet.world, { localId: id });
    for (const seat of [0, 1, 2]) assert.equal(experience(guest.getHumanMech(seat)), experience(host.getHumanMech(seat)));
    packet.world.r.xpRemainder = 100;
    assert.equal(validWorld(packet.world), false);
  }
  growMech(host, local, MAX_MECH_LENGTH);
  assert.equal(local.xpRemainder, 0);
  assert.equal(host.startSolo({ team: 1 }).xpRemainder, 0);
});

test('Lushu earns one share for effective healing per song, even when treating several allies', () => {
  for (const slot of [0, 2]) {
    const w = new SimulationWorld();
    const singer = w.startSolo({ team: TEAM_RED, heroIdx: 9 });
    const [a, b, full, absent] = w.mechs.filter(m => m.team === singer.team && m !== singer);
    const cast = () => {
      singer.skillCooldowns[slot] = 0;
      assert.ok(activateHeroSkill(w, singer, slot));
      if (slot === 2) stepMechSkillTimers(w, singer, .06);
    };
    // Isolate the healing component. The same song can kill a nearby
    // neutral and legitimately award the singer experience for the hunt.
    w.neutrals = [];
    const group = [singer, a, b, full, absent];
    const xp = () => group.map(m => m.powerLen - 5);
    for (const m of group) Object.assign(m, { x: 800, y: 1200, hp: m.maxHp, combatDelay: 4 });
    absent.x += 710;
    absent.hp -= 26;
    full.skillCooldowns[1] = 5;
    for (let i = 0; i < 16; i++) cast();
    assert.deepEqual(xp(), [0, 0, 0, 0, 0]);
    assert.equal(full.skillCooldowns[1], 0, 'cooldown relief works on uninjured allies');
    a.hp -= 35;
    b.hp -= 35;
    cast();
    assert.deepEqual(xp(), [1, 1, 1, 0, 0]);
    singer.hp -= 30;
    cast();
    assert.deepEqual(xp(), [2, 2, 2, 0, 0]);
    if (slot === 2) {
      growMech(w, singer, 153);
      assert.equal(getMechTier(singer).level, 21);
      cast();
      assert.deepEqual(xp(), [157, 4, 4, 0, 0]);
    }
  }
});

test('assists and defeating a higher-level opponent give experience, while a respawn preserves progress', () => {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team: 0 });
  const ally = w.mechs.find(m => m.team === 0 && m !== pilot);
  const foe = w.mechs.find(m => m.team === 1);
  growMech(w, foe, 39);
  for (const m of [pilot, ally, foe]) Object.assign(m, { x: 1400, y: 1400, spawnProtectTimer: 0 });
  foe.hp = 1;
  assert.ok(damageMech(w, foe, 8, pilot.id).killed);
  assert.equal(ally.assists, 1);
  assert.equal(ally.powerLen, 5 + SKILL_CONFIG.assistGrowth);
  assert.ok(pilot.powerLen > 5 + SKILL_CONFIG.killGrowthBase);
  for (const m of [foe, pilot]) {
    const power = m.powerLen;
    const old = levelProgress(power);
    if (!m.dead) markMechDeadForRespawn(w, m);
    w.simTime = 240;
    respawnHumanMech(w, m);
    assert.equal(m.hp, m.maxHp);
    assert.deepEqual(levelProgress(m.powerLen), old);
    assert.equal(m.powerLen, power);
    assert.equal(stripTail(w, m, 50, null), old.earned);
    assert.equal(m.powerLen, old.tier.minLen);
    assert.equal(getMechTier(m), old.tier);
    assert.equal(stripTail(w, m, 1, null), 0);
  }
  assert.equal(w.startSolo({ team: 0 }).powerLen, 5);
});

test('focus fire leaves a response window, never makes a hero invulnerable and falls off after disengaging', () => {
  const w = new SimulationWorld();
  const hero = w.startSolo({ team: 0, heroIdx: 1 });
  const foes = w.mechs.filter(m => m.team === 1);
  hero.spawnProtectTimer = 0;
  const before = hero.hp;
  for (const enemy of foes) {
    const hit = damageMech(w, hero, 100, enemy.id);
    assert.ok(hit.dmg >= 1 && hit.dmg <= Math.round(hero.maxHp * .3));
  }
  assert.ok(hero.hp > before * .4);
  const after = hero.hp;
  for (let i = 0; i < 25; i++) stepMechSkillTimers(w, hero, .1);
  assert.equal(hero.hp, after);
  assert.equal(hero.focusDamage, 0);
  assert.equal(hero.recentHits, 0);
  for (let i = 0; i < 11; i++) stepMechSkillTimers(w, hero, .1);
  assert.ok(hero.hp >= after + 9);
  assert.equal(damageMech(w, hero, 20, foes[0].id, 'fresh', { ignoreCoreMod: true }).dmg, 20);
  assert.equal(damageMech(w, hero, 19, null, 'tower', { ignoreBurstCap: true, dmgSource: 'env' }).dmg, 19);
});

test('both network seats agree on current and maximum level across full and fast snapshots', () => {
  const players = [{ id: 0, heroIdx: 0, team: 1 }, { id: 1, heroIdx: 1, team: 0 }];
  const [host, guest] = players.map(({ id }) => {
    const w = new SimulationWorld();
    w.startMultiplayer({ players, localPlayerId: id });
    return w;
  });
  const sync = new GuestSyncState();
  for (const [tick, gain] of [4, 6, 25, 5, 150, 5].entries()) {
    const includeSlow = tick % 2 === 0;
    for (const seat of [0, 1]) growMech(host, host.getHumanMech(seat), gain);
    const world = encodeWorldSnapshot(host, { includeSlow }, 1);
    const packet = decodeStateBin(encodeStateBin({ meta: { round: 1, tick: tick + 1 }, world }, { includeSlow }));
    sync.applyWorldToSimulation(guest, packet.world, { localId: 1 });
    const pilot = guest.getLocalMech();
    assert.equal(pilot.growthTier, getMechTier(pilot).tier);
    const messages = guest.popups.length;
    sync.applyWorldToSimulation(guest, packet.world, { localId: 1 });
    assert.equal(guest.popups.length, messages);
    for (const seat of [0, 1]) {
      const a = host.getHumanMech(seat), b = guest.getHumanMech(seat);
      assert.deepEqual(levelProgress(a.powerLen), levelProgress(b.powerLen));
      assert.equal(a.maxHp, b.maxHp);
      assert.equal(a.hp, b.hp);
    }
  }
  const finalTier = getMechTier(guest.getLocalMech());
  assert.equal(finalTier.level, 25);
  assert.equal(guest.popups.filter(p => p.text === '25级 · 满级').length, 1);
});

test('the cost of dying only increases after the second sunrise and is fixed when the beast falls', () => {
  const { overdrivePhaseSec: t } = COMBAT_DEPTH_CONFIG;
  const { finalRampSec: ramp } = RESPAWN_CONFIG;
  assert.deepEqual([0, 45, 225, t, t + ramp / 2, t + ramp, t + 600].map(getRespawnDelay),
    [4.5, 6, 12, 12, 15, 18, 18]);
  const world = new SimulationWorld();
  const pilot = world.startSolo({ team: 0 });
  world.simTime = t + ramp / 2;
  markMechDeadForRespawn(world, pilot);
  world.simTime = t + ramp;
  assert.equal(pilot.respawnMaxTimer, 15);
  assert.equal(pilot.respawnTimer, 15);
  const next = world.mechs.find(m => m.team === 1);
  markMechDeadForRespawn(world, next);
  assert.equal(next.respawnMaxTimer, 18);
});

test('farming an under-level opponent pays less without changing equal-level kills or the comeback ceiling', () => {
  for (const [a, b, expected] of [[0, 0, 4], [78, 0, 1], [0, 78, 10]]) {
    const world = new SimulationWorld();
    const pilot = world.startSolo({ team: TEAM_BLUE, heroIdx: 0 });
    const foe = world.mechs.find(m => m.team === TEAM_RED);
    growMech(world, pilot, a);
    growMech(world, foe, b);
    const start = pilot.powerLen;
    Object.assign(foe, { spawnProtectTimer: 0, hp: 1 });
    assert.ok(damageMech(world, foe, 8, pilot.id).killed);
    assert.equal(pilot.powerLen - start, expected);
  }
});

test('a fallen initiator and a distant healer each share one assist, including a rescue of another contributor', () => {
  for (const team of [0, 1]) for (const healKiller of [false, true]) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team, heroIdx: 0 });
    const [first, healer, nearby, idle] = w.mechs.filter(m => m.team === team && m !== pilot);
    const foe = w.mechs.find(m => m.team !== team);
    growMech(w, foe, 72);
    for (const m of w.mechs) Object.assign(m, { x: 1400, y: 1400, spawnProtectTimer: 0 });
    w.simTime = 20;
    damageMech(w, foe, 10, first.id);
    damageMech(w, foe, 10, healer.id);
    first.hp -= 10;
    assert.equal(healMech(w, first, 20, null, healer), 10);
    if (healKiller) {
      pilot.hp -= 5;
      assert.equal(healMech(w, pilot, 5, null, healer), 5);
    }
    first.x = healer.x = 600;
    markMechDeadForRespawn(w, first);
    markMechDeadForRespawn(w, idle);
    first.skillCooldowns = [5, 6, 7];
    w.simTime += SKILL_CONFIG.assistWindowSec;
    foe.hp = 1;
    assert.ok(damageMech(w, foe, 8, pilot.id).killed);
    assert.deepEqual([first, healer, nearby, idle, pilot].map(m => m.assists || 0), [1, 1, 1, 0, 0]);
    assert.deepEqual([first, healer, nearby, idle].map(m => m.powerLen - 5), [9, 10, 2, 0]);
    assert.equal(first.hp, 0);
    assert.deepEqual(first.skillCooldowns, [5, 6, 7]);
    respawnHumanMech(w, first);
    assert.equal(first.powerLen, 14);
    assert.equal(first.recentHealers.size, 0);
  }
});

test('healing alone earns a single assist only on a recent participant, with no phantom credit after revival', () => {
  for (const event of ['recent', 'elapsed', 'bystander', 'revived', 'full']) {
    const w = new SimulationWorld();
    const healer = w.startSolo({ team: 1, heroIdx: 9 });
    const [killer, other] = w.mechs.filter(m => m.team === 1 && m !== healer);
    const foe = w.mechs.find(m => m.team === 0);
    for (const m of [foe, killer, other]) Object.assign(m, { x: 1600, y: 1500, spawnProtectTimer: 0 });
    w.simTime = 10;
    const target = event === 'bystander' ? other : killer;
    if (event !== 'full') target.hp -= 10;
    healMech(w, target, 30, null, healer);
    if (event === 'revived') {
      markMechDeadForRespawn(w, killer);
      respawnHumanMech(w, killer);
    }
    w.simTime += event === 'elapsed' ? 6.01 : 4;
    foe.hp = 1;
    assert.ok(damageMech(w, foe, 8, killer.id).killed);
    assert.equal(healer.assists || 0, event === 'recent' ? 1 : 0, event);
  }
});

test('catch-up rewards use effective healing of recent hero wounds on a higher-level ally only', () => {
  const w = new SimulationWorld();
  const healer = w.startSolo({ team: TEAM_BLUE, heroIdx: 9 });
  const friend = w.mechs.find(m => m.team === healer.team && m !== healer);
  const foe = w.mechs.find(m => m.team !== healer.team);
  friend.spawnProtectTimer = 0;
  w.simTime = 30;
  const mend = (hp, unit = friend) => {
    unit.hp -= hp;
    return healMech(w, unit, 999, null, healer);
  };
  mend(40);
  growMech(w, friend, 50);
  mend(40);
  mend(40, healer);
  assert.equal(healer.aidCreditHp || 0, 0);
  damageMech(w, friend, 5, foe.id);
  friend.hp = friend.maxHp;
  assert.equal(mend(0), 0);
  assert.equal(mend(13), 13);
  assert.equal(healer.aidCreditHp, 13);
  assert.equal(healer.powerLen, 5);
  mend(23);
  assert.equal(healer.powerLen, 6);
  assert.equal(healer.aidCreditHp, 0);
  w.simTime += 6.01;
  mend(50);
  assert.equal(healer.powerLen, 6);
  assert.equal(healer.aidCreditHp, 0);
});

test('a guest sees the same rescue, experience and 18-second timer without receiving private contribution maps', () => {
  const players = [{ id: 0, heroIdx: 3, team: 0 }, { id: 1, heroIdx: 1, team: 1 },
    { id: 2, heroIdx: 9, team: 0 }];
  const make = localPlayerId => {
    const world = new SimulationWorld();
    world.startMultiplayer({ players, localPlayerId });
    return world;
  };
  const host = make(0);
  const killer = host.getHumanMech(0), foe = host.getHumanMech(1), healer = host.getHumanMech(2);
  host.simTime = 450;
  host.overdrivePhaseActive = true;
  Object.assign(foe, { hp: 1, spawnProtectTimer: 0, x: 1600, y: 1700 });
  killer.hp -= 15;
  healMech(host, killer, 25, null, healer);
  markMechDeadForRespawn(host, healer);
  assert.ok(damageMech(host, foe, 10, killer.id).killed);
  assert.equal(healer.assists, 1);
  for (const id of [1, 2]) {
    const guest = make(id);
    const sync = new GuestSyncState();
    for (const includeSlow of [true, false]) {
      const world = encodeWorldSnapshot(host, { includeSlow }, id);
      assert.doesNotMatch(JSON.stringify(world), /recentHealers|aidCreditHp|_recentDamagers/);
      const packet = decodeStateBin(encodeStateBin({ meta: { round: 1, tick: includeSlow ? 1 : 2 }, world }, { includeSlow }));
      assert.ok(validWorld(packet.world));
      sync.applyWorldToSimulation(guest, packet.world, { localId: id });
      const fallen = guest.getHumanMech(2);
      assert.equal(fallen.assists, 1);
      assert.equal(experience(fallen), experience(healer));
      assert.equal(fallen.hp, 0);
      assert.equal(fallen.respawnTimer, 18);
      assert.equal(guest.getLocalMech().respawnTimer, 18);
      assert.ok(guest.overdrivePhaseActive);
    }
  }
});
