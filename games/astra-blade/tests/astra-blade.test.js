import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as dataMod from '../js/data.js';
import * as engineMod from '../js/engine.js';
import * as renderMod from '../js/render.js';
import * as audioMod from '../js/audio.js';
import * as appMod from '../js/app.js';

const {
  BOONS,
  DUO_RESONANCES,
  FIXED_DT,
  HAMMER_MODS,
  PATRON_LIST,
  TOTAL_ROOMS,
  WEAPONS,
  WEAPON_LIST,
} = dataMod;

const { AstraBladeEngine, getDailyWeaponId } = engineMod;
const { AstraBladeRenderer } = renderMod;
const { AstraBladeAudio } = audioMod;
const { STORAGE_KEY, createDefaultCareer, loadCareer, recordRunResult, saveCareer } = appMod;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME_ROOT = path.resolve(__dirname, '..');

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    has: (k) => map.has(k),
  };
}

test('All JS modules import cleanly in Node without DOM dependencies', () => {
  assert.equal(WEAPON_LIST.length, 3);
  assert.equal(PATRON_LIST.length, 4);
  assert.equal(BOONS.length, 20);
  assert.equal(DUO_RESONANCES.length, 6);
  assert.equal(HAMMER_MODS.length, 9);
  assert.equal(TOTAL_ROOMS, 9);

  const renderer = new AstraBladeRenderer(null);
  assert.ok(renderer);
  const audio = new AstraBladeAudio();
  assert.doesNotThrow(() => {
    audio.playSlash(0, 'twinblades');
    audio.playPerfectDodge();
    audio.playBoonPick(true);
    audio.playVictory();
  });
  assert.equal(STORAGE_KEY, 'astra_blade_v1');
});

test('3 Weapons: 3-hit combo, Dash-Strike, and distinct weapon Specials', () => {
  // 1. Arc Twinblades: 3-hit combo + Dash-Strike + 360° Whirlwind Special
  const tb = new AstraBladeEngine({ weaponId: 'twinblades', seed: 'test-tb' });
  tb.enemies = [];
  const dummy = tb.spawnEnemy('sentinel', tb.player.x + 65, tb.player.y);
  dummy.hp = 500;
  dummy.maxHp = 500;
  dummy.aiState = 'recover';
  dummy.stateTimer = 99;

  // Hit 1, 2, 3 combo progression
  assert.equal(tb.player.attackComboStep, 0);
  assert.equal(tb.performAttack(0), true);
  assert.equal(tb.player.attackComboStep, 1);
  for (let i = 0; i < 15; i++) tb.step(FIXED_DT);

  assert.equal(tb.performAttack(0), true);
  assert.equal(tb.player.attackComboStep, 2);
  for (let i = 0; i < 16; i++) tb.step(FIXED_DT);

  assert.equal(tb.performAttack(0), true);
  assert.equal(tb.player.attackComboStep, 0); // Wrapped after 3rd finisher!
  assert.ok(dummy.hp < 500, 'Twinblades combo should deal damage');

  // Dash-Strike check
  for (let i = 0; i < 24; i++) tb.step(FIXED_DT);
  tb.drainEvents();
  assert.equal(tb.performDash(1, 0), true);
  assert.equal(tb.performAttack(0), true);
  const atkEv = tb.drainEvents().find((e) => e.type === 'attack');
  assert.equal(atkEv?.isDashStrike, true, 'Attacking mid-dash must trigger Dash-Strike');

  // Whirlwind Special hits enemy behind player too (360°)
  const rearDummy = tb.spawnEnemy('sentinel', tb.player.x - 80, tb.player.y);
  rearDummy.hp = 200;
  rearDummy.maxHp = 200;
  rearDummy.aiState = 'recover';
  rearDummy.stateTimer = 99;
  assert.equal(tb.performSpecial(0), true);
  assert.ok(rearDummy.hp < 200, 'Twinblades 360° Whirlwind Special must hit foes behind player');

  // 2. Orbital Spear: Boomerang Special hits outbound AND on recall return!
  const sp = new AstraBladeEngine({ weaponId: 'spear', seed: 'test-sp' });
  sp.enemies = [];
  const spTarget = sp.spawnEnemy('aegis', sp.player.x + 170, sp.player.y);
  spTarget.hp = 400;
  spTarget.maxHp = 400;
  spTarget.armor = 0;
  spTarget.aiState = 'recover';
  spTarget.stateTimer = 99;

  assert.equal(sp.performSpecial(0), true);
  let hpAfterOut = 400;
  let sawReturn = false;
  for (let i = 0; i < 120; i++) {
    sp.step(FIXED_DT);
    const spearProj = sp.projectiles.find((p) => p.kind === 'spear_boomerang');
    if (spearProj && spearProj.state === 'out' && spTarget.hp < 400) {
      hpAfterOut = spTarget.hp;
    }
    if (spearProj && spearProj.state === 'return') {
      sawReturn = true;
    }
  }
  assert.equal(sawReturn, true, 'Orbital Spear special should transition to boomerang return state');
  assert.ok(hpAfterOut < 400, 'Orbital Spear should hit enemy outbound');
  assert.ok(spTarget.hp < hpAfterOut, 'Orbital Spear should hit enemy AGAIN on return recall');

  // 3. Titan Gauntlets: Shockwave Special performs Armor Break!
  const ga = new AstraBladeEngine({ weaponId: 'gauntlets', seed: 'test-ga' });
  ga.enemies = [];
  const armored = ga.spawnEnemy('aegis', ga.player.x + 85, ga.player.y);
  assert.ok(armored.armor > 0, 'Aegis sentinel should start with armor');
  assert.equal(ga.performSpecial(0), true);
  assert.equal(armored.armor, 0, 'Titan Gauntlets Shockwave Special must shatter 100% enemy armor');
});

test('Cast Star Shard lodges in enemy (+25% dmg taken) and pops out on kill', () => {
  const eng = new AstraBladeEngine({ weaponId: 'twinblades', seed: 'test-cast' });
  eng.enemies = [];
  const target = eng.spawnEnemy('sentinel', eng.player.x + 110, eng.player.y);
  target.hp = 300;
  target.maxHp = 300;
  target.aiState = 'recover';
  target.stateTimer = 99;

  const baseHit = eng.applyPlayerHitToEnemy(target, 40, { source: 'attack', noProcs: true });
  assert.equal(baseHit.damage, 40);

  assert.equal(eng.player.castAmmo, 3);
  assert.equal(eng.performCast(0), true);
  assert.equal(eng.player.castAmmo, 2);

  // Step until shard hits target
  for (let i = 0; i < 20; i++) eng.step(FIXED_DT);
  assert.equal(target.lodgedShards, 1, 'Cast shard should lodge inside enemy');

  const vulnHit = eng.applyPlayerHitToEnemy(target, 40, { source: 'attack', noProcs: true });
  assert.equal(vulnHit.damage, 50, 'Lodged Star Shard must amplify damage by +25%');

  // Kill enemy and ensure shard pops out!
  eng.applyPlayerHitToEnemy(target, 999, { source: 'attack', noProcs: true });
  assert.ok(eng.droppedShards.length >= 1, 'Lodged Star Shard should pop out onto the arena floor on kill');
});

test('Dash i-frames & Perfect Dodge Bullet-Time slow-mo, dash refund, and guaranteed Crit', () => {
  const eng = new AstraBladeEngine({ weaponId: 'twinblades', seed: 'test-dodge' });
  eng.enemies = [];
  const foe = eng.spawnEnemy('sentinel', eng.player.x + 70, eng.player.y);
  foe.hp = 400;
  foe.maxHp = 400;
  foe.aiState = 'recover';
  foe.stateTimer = 99;

  const startHp = eng.player.hp;
  assert.equal(eng.performDash(1, 0), true);
  assert.equal(eng.player.dashCharges, 1);
  assert.ok(eng.player.dashInvulnTimer > 0, 'Dash must activate i-frames');

  // Enemy attack connects during dash i-frames -> Perfect Dodge!
  const tookDamage = eng.hitPlayer(25, 'atk_test_1');
  assert.equal(tookDamage, false, 'Player must take zero damage during Dash i-frames');
  assert.equal(eng.player.hp, startHp);
  assert.equal(eng.bulletTimeTimer, 0.35, 'Perfect Dodge must trigger 0.35s bullet-time');
  assert.equal(eng.player.dashCharges, 2, 'Perfect Dodge must restore 1 Dash charge immediately');
  assert.equal(eng.player.empoweredCritHits, 1, 'Perfect Dodge must empower next hit with guaranteed Crit');
  assert.equal(eng.stats.perfectDodges, 1);

  // Next hit must be guaranteed Crit!
  const res = eng.applyPlayerHitToEnemy(foe, 30, { source: 'attack', noProcs: true });
  assert.equal(res.isCrit, true, 'Empowered hit after Perfect Dodge must be a guaranteed Crit');
  assert.equal(eng.player.empoweredCritHits, 0);
  assert.ok(res.damage >= 70, 'Empowered Crit should apply Crit + 30% bonus damage');
});

test('All 6 Duo Resonances preview clearly before picking and unlock automatically', () => {
  const pairs = [
    ['pyro_attack', 'cryo_attack', 'duo_pyro_cryo', '冰火热寂爆'],
    ['volt_attack', 'cryo_special', 'duo_volt_cryo', '超导冰雷阵'],
    ['pyro_special', 'volt_dash', 'duo_pyro_volt', '等离子雷瀑'],
    ['gale_attack', 'volt_passive', 'duo_gale_volt', '暴击闪电链'],
    ['pyro_cast', 'gale_passive', 'duo_pyro_gale', '烈阳必杀斩'],
    ['cryo_cast', 'gale_special', 'duo_cryo_gale', '极寒碎甲刺'],
  ];

  for (const [boonA, boonB, duoId, duoName] of pairs) {
    const eng = new AstraBladeEngine({ weaponId: 'twinblades', seed: `duo-${duoId}` });
    eng.addBoon(boonA, 'rare');
    assert.equal(eng.hasDuo(duoId), false);

    // Synergy preview MUST tell the player BEFORE picking that boonB unlocks duoName!
    const preview = eng.previewBoonSynergy(dataMod.BOONS_BY_ID[boonB]);
    assert.equal(preview.kind, 'unlock_now', `${boonB} should preview immediate unlock for ${duoId}`);
    assert.ok(preview.badgeText.includes(duoName), `Preview badge must include 【${duoName}】`);

    // Picking boonB immediately unlocks the Duo Resonance!
    const res = eng.addBoon(boonB, 'rare');
    assert.equal(eng.hasDuo(duoId), true, `${duoId} must unlock automatically`);
    assert.ok(res.unlockedDuos.some((d) => d.id === duoId));
  }

  // Test in-combat Duo Thermal Annihilation (Pyro + Cryo) & Cryo 5-Stack Shatter
  const combatEng = new AstraBladeEngine({ weaponId: 'twinblades', seed: 'duo-combat' });
  combatEng.enemies = [];
  combatEng.addBoon('pyro_attack', 'epic');
  combatEng.addBoon('cryo_attack', 'epic');
  assert.equal(combatEng.hasDuo('duo_pyro_cryo'), true);

  const bossDummy = combatEng.spawnEnemy('sentinel', combatEng.player.x + 60, combatEng.player.y);
  bossDummy.hp = 600;
  bossDummy.maxHp = 600;
  bossDummy.aiState = 'recover';
  bossDummy.stateTimer = 99;

  combatEng.drainEvents();
  combatEng.performAttack(0);
  const events = combatEng.drainEvents();
  assert.ok(
    events.some((e) => e.type === 'shatter' && e.duo === 'duo_pyro_cryo'),
    'Pyro+Cryo attack should immediately detonate 冰火热寂爆 Thermal Annihilation'
  );
  assert.ok(bossDummy.hp < 450, 'Thermal Annihilation should deal massive burst damage');
});

test('Fate Rerolls work on both Boon Picker and Chamber Gates', () => {
  const eng = new AstraBladeEngine({ weaponId: 'twinblades', seed: 'test-reroll' });
  assert.equal(eng.player.rerolls, 3);

  // Trigger Room 1 clear reward
  eng.openRoomReward();
  assert.equal(eng.phase, 'reward_choice');
  const beforeIds = eng.pendingReward.choices.map((c) => c.id);

  const r1 = eng.rerollPendingChoice();
  assert.equal(r1.ok, true);
  assert.equal(eng.player.rerolls, 2);
  const afterIds = eng.pendingReward.choices.map((c) => c.id);
  assert.notDeepEqual(afterIds, beforeIds, 'Fate Reroll should produce fresh Boon choices');

  // Choose first boon -> Chamber Gates open!
  eng.choosePendingReward(0);
  assert.equal(eng.phase, 'gate_select');
  assert.ok(eng.gates.length >= 2);

  const gBefore = eng.gates.map((g) => g.rewardType);
  const r2 = eng.rerollGates();
  assert.equal(r2.ok, true);
  assert.equal(eng.player.rerolls, 1);
  assert.notDeepEqual(
    eng.gates.map((g) => g.rewardType),
    gBefore,
    'Gate Fate Reroll should roll new chamber gate rewards'
  );
});

test('Enemy Crimson Telegraph-Windup-Strike lifecycle works predictably', () => {
  const eng = new AstraBladeEngine({ weaponId: 'twinblades', seed: 'test-telegraph' });
  eng.enemies = [];
  const enemy = eng.spawnEnemy('sentinel', eng.player.x + 70, eng.player.y);
  enemy.aiState = 'chase';
  enemy.attackCooldown = 0.02;

  // Step until enemy enters telegraph phase
  let sawTelegraph = false;
  let maxProgress = 0;
  const startHp = eng.player.hp;
  let struck = false;

  for (let i = 0; i < 90; i++) {
    eng.step(FIXED_DT);
    if (enemy.aiState === 'telegraph' && enemy.telegraphs.length > 0) {
      sawTelegraph = true;
      maxProgress = Math.max(maxProgress, enemy.telegraphs[0].progress);
    }
    if (eng.player.hp < startHp) {
      struck = true;
      break;
    }
  }

  assert.equal(sawTelegraph, true, 'Enemy must display crimson floor telegraph before striking');
  assert.ok(maxProgress > 0.7, 'Telegraph progress must ramp smoothly toward 1.0 before impact');
  assert.equal(struck, true, 'Enemy strike must deal damage to player standing inside telegraph');
  assert.equal(enemy.aiState, 'recover', 'Enemy must transition to recover after strike');
});

test('Full 9-Room 3-Act Gauntlet, Shop Purchase, Bosses & Victory', () => {
  const eng = new AstraBladeEngine({ weaponId: 'gauntlets', seed: 'test-9rooms' });
  assert.equal(eng.room, 1);

  for (let r = 1; r <= TOTAL_ROOMS; r++) {
    assert.equal(eng.room, r);

    if (r === 3) {
      assert.ok(eng.enemies.some((e) => e.archetypeId === 'boss_colossus'), 'Room 3 must spawn Act 1 Boss');
    } else if (r === 6) {
      assert.equal(eng.enemies.filter((e) => e.isBoss).length, 2, 'Room 6 must spawn Act 2 Twin Bosses');
    } else if (r === 9) {
      assert.ok(eng.enemies.some((e) => e.archetypeId === 'boss_arbiter'), 'Room 9 must spawn Final Boss');
    }

    // If Room 5 is a shop room, test buying an item
    if (eng.phase === 'shop') {
      eng.player.gold = 200;
      const buyRes = eng.buyShopItem('shop_damage');
      if (buyRes.ok) {
        assert.ok(eng.player.globalDamageBonus > 0);
      }
      assert.equal(eng.selectGate(0), true);
      continue;
    }

    // Clear all enemies in room
    for (const e of [...eng.enemies]) {
      eng.applyPlayerHitToEnemy(e, 99999, { source: 'attack', trueDamage: true, noProcs: true });
    }
    // Step past 0.45s room clear delay
    for (let i = 0; i < 40; i++) eng.step(FIXED_DT);

    if (r === TOTAL_ROOMS) {
      assert.equal(eng.phase, 'victory', 'Clearing Room 9 Final Boss must trigger victory');
      break;
    }

    if (eng.phase === 'reward_choice') {
      eng.choosePendingReward(0);
    }
    assert.equal(eng.phase, 'gate_select');
    // Prefer entering shop on room 5 if available
    const shopGateIdx = eng.gates.findIndex((g) => g.rewardType === 'shop');
    assert.equal(eng.selectGate(shopGateIdx >= 0 ? shopGateIdx : 0), true);
  }

  assert.equal(eng.phase, 'victory');
  assert.ok(eng.stats.score > 2000);
});

test('Daily Trial (?mode=daily) is 100% deterministic for a given date', () => {
  const key = '2026-12-19';
  const a = new AstraBladeEngine({ mode: 'daily', dailyKey: key });
  const b = new AstraBladeEngine({ mode: 'daily', dailyKey: key });

  assert.equal(a.player.weaponId, getDailyWeaponId(key));
  assert.equal(a.player.weaponId, b.player.weaponId);
  assert.equal(a.seed, b.seed);
  assert.deepEqual(
    a.enemies.map((e) => ({ id: e.archetypeId, x: Math.round(e.x), y: Math.round(e.y) })),
    b.enemies.map((e) => ({ id: e.archetypeId, x: Math.round(e.x), y: Math.round(e.y) }))
  );

  a.openRoomReward();
  b.openRoomReward();
  assert.deepEqual(
    a.pendingReward.choices.map((c) => `${c.id}:${c.rarity}`),
    b.pendingReward.choices.map((c) => `${c.id}:${c.rarity}`)
  );
});

test('LocalStorage career persistence under astra_blade_v1 saves and reloads accurately', () => {
  const store = makeMemoryStorage();
  const initial = loadCareer(store);
  assert.deepEqual(initial, createDefaultCareer());

  const { career: next, isNewBest } = recordRunResult(initial, {
    room: 9,
    score: 5420,
    victory: true,
    perfectDodges: 7,
    mode: 'daily',
    dailyKey: '2026-12-19',
  });
  assert.equal(isNewBest, true);
  assert.equal(saveCareer(next, store), true);
  assert.equal(store.has('astra_blade_v1'), true);

  const loaded = loadCareer(store);
  assert.equal(loaded.bestRoom, 9);
  assert.equal(loaded.bestScore, 5420);
  assert.equal(loaded.wins, 1);
  assert.equal(loaded.perfectDodges, 7);
  assert.deepEqual(loaded.dailyCleared, ['2026-12-19']);
});

test('Strict repository invariants: zero innerHTML clears, relative paths, SW hygiene', () => {
  const filesToCheck = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'icons/icon.svg',
    'css/astra-blade.css',
    'js/data.js',
    'js/engine.js',
    'js/render.js',
    'js/audio.js',
    'js/app.js',
  ];

  // Ensure cover.webp exists and was preserved
  assert.equal(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')), true, 'cover.webp must exist');

  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(GAME_ROOT, rel), 'utf8');
    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=\s*['"]['"]/.test(content), false, `${rel} must not use .innerHTML = ""`);
    }
  }

  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.equal(html.includes('user-scalable=no'), false, 'index.html must not block pinch zoom');
  assert.equal(html.includes('maximum-scale=1'), false, 'index.html must not set maximum-scale=1');
  assert.ok(html.includes('href="../../index.html"'), 'index.html must link back to studio portal');
  assert.ok(html.includes('closedby="any"'), 'Dialogs must use closedby="any"');
  assert.equal(/(?:href|src)=["']\/(?!\/)/.test(html), false, 'index.html must not use root-absolute paths');

  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("CACHE_PREFIX = 'astra-blade-'"), 'sw.js must use scoped CACHE_PREFIX');
  assert.equal(/\bcaches\.match\s*\(/.test(sw), false, 'sw.js must not call unscoped caches.match()');
  for (const asset of [
    './cover.webp',
    './index.html',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/astra-blade.css',
    './js/data.js',
    './js/engine.js',
    './js/render.js',
    './js/audio.js',
    './js/app.js',
  ]) {
    assert.ok(sw.includes(asset), `sw.js must precache ${asset}`);
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(GAME_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.icons[0].src, './icons/icon.svg');
  assert.equal(manifest.shortcuts[0].url, './index.html?mode=daily');
});

test('Daedalus Hammer Mods meaningfully transform each weapon', () => {
  // Twinblades Crescent Wave hammer fires projectile on Attack
  const tb = new AstraBladeEngine({ weaponId: 'twinblades', seed: 'ham-tb' });
  tb.addHammer('ham_tb_wave');
  tb.performAttack(0);
  assert.ok(
    tb.projectiles.some((p) => p.kind === 'crescent_wave'),
    'Twinblades ham_tb_wave should fire crescent_wave projectile on Attack'
  );

  // Spear Triple Fan hammer emits 3 thrust slashes per Attack
  const sp = new AstraBladeEngine({ weaponId: 'spear', seed: 'ham-sp' });
  sp.addHammer('ham_sp_fan');
  sp.slashEffects = [];
  sp.performAttack(0);
  assert.equal(
    sp.slashEffects.filter((s) => s.kind === 'thrust').length,
    3,
    'Spear ham_sp_fan should launch 3-way fan thrust'
  );

  // Gauntlets Vacuum hammer pulls nearby enemies toward player on Special
  const ga = new AstraBladeEngine({ weaponId: 'gauntlets', seed: 'ham-ga' });
  ga.enemies = [];
  const farEnemy = ga.spawnEnemy('sentinel', ga.player.x + 210, ga.player.y);
  farEnemy.aiState = 'recover';
  farEnemy.stateTimer = 99;
  const distBefore = Math.hypot(farEnemy.x - ga.player.x, farEnemy.y - ga.player.y);
  ga.addHammer('ham_ga_vacuum');
  ga.performSpecial(0);
  const distAfter = Math.hypot(farEnemy.x - ga.player.x, farEnemy.y - ga.player.y);
  assert.ok(distAfter < distBefore - 50, 'Gauntlets ham_ga_vacuum should pull nearby enemies inward');
});

test('Proactive Perfect Dodge triggers when dashing through late-windup crimson telegraph & Boss phase transitions', () => {
  const eng = new AstraBladeEngine({ weaponId: 'twinblades', seed: 'boss-phases' });
  eng.setupRoom(9, 'boss');
  const arbiter = eng.enemies.find((e) => e.archetypeId === 'boss_arbiter');
  assert.ok(arbiter);
  assert.equal(arbiter.bossPhase, 1);

  // Push Arbiter into Phase 2 and Phase 3
  arbiter.hp = Math.round(arbiter.maxHp * 0.55);
  eng.step(FIXED_DT);
  assert.equal(arbiter.bossPhase, 2, 'Arbiter should enter Phase 2 at <=60% HP');

  arbiter.hp = Math.round(arbiter.maxHp * 0.2);
  eng.step(FIXED_DT);
  assert.equal(arbiter.bossPhase, 3, 'Arbiter should enter Phase 3 at <=28% HP');

  // Test proactive Perfect Dodge right through an imminent crimson ring telegraph
  arbiter.aiState = 'telegraph';
  arbiter.telegraphAttackId = 'arbiter_ring_1';
  arbiter.telegraphDuration = 0.8;
  arbiter.telegraphElapsed = 0.65;
  arbiter.telegraphs = [{ shape: 'ring', x: eng.player.x, y: eng.player.y, radius: 140, progress: 0.81 }];

  assert.equal(eng.stats.perfectDodges, 0);
  eng.performDash(1, 0);
  assert.equal(eng.stats.perfectDodges, 1, 'Dashing out of imminent crimson telegraph must trigger Perfect Dodge');
  assert.equal(eng.bulletTimeTimer, 0.35);
});

test('Defeat flow transitions phase, emits defeat event, freezes combat, and records defeat without incrementing wins', () => {
  const eng = new AstraBladeEngine({ weaponId: 'twinblades', seed: 'defeat-flow-test' });
  eng.room = 4;
  eng.drainEvents();

  const lethal = eng.hitPlayer(eng.player.maxHp + 50, 'boss_cleave');
  assert.equal(lethal, true);
  assert.equal(eng.player.hp, 0);
  assert.equal(eng.phase, 'defeat');

  const events = eng.drainEvents();
  assert.ok(events.some((e) => e.type === 'player_hit'));
  assert.ok(events.some((e) => e.type === 'defeat' && e.room === 4));

  // Stepping after defeat must not advance simulation elapsed time
  const elapsedBefore = eng.elapsed;
  eng.step(FIXED_DT);
  assert.equal(eng.elapsed, elapsedBefore);

  // Career recording on defeat updates bestRoom/bestScore without incrementing wins
  const store = makeMemoryStorage();
  const { career } = recordRunResult(loadCareer(store), {
    room: eng.room,
    score: 1250,
    victory: false,
    perfectDodges: 2,
    mode: 'daily',
    dailyKey: '2026-12-21',
  });
  saveCareer(career, store);
  const reloaded = loadCareer(store);
  assert.equal(reloaded.bestRoom, 4);
  assert.equal(reloaded.bestScore, 1250);
  assert.equal(reloaded.wins, 0);
  assert.equal(reloaded.perfectDodges, 2);
  assert.deepEqual(reloaded.dailyCleared, []);

  // Reduced motion bypasses hit-stop freeze frames
  const rmEng = new AstraBladeEngine({ weaponId: 'gauntlets', seed: 'rm-hitstop', reducedMotion: true });
  rmEng.hitStopTimer = 0.2;
  const t0 = rmEng.elapsed;
  rmEng.step(FIXED_DT);
  assert.equal(rmEng.hitStopTimer, 0);
  assert.ok(rmEng.elapsed > t0);
});

test('Corrupt or partial astra_blade_v1 storage recovers safely to sanitized defaults', () => {
  const store = makeMemoryStorage();
  store.setItem(STORAGE_KEY, '{corrupt json');
  assert.deepEqual(loadCareer(store), createDefaultCareer());

  store.setItem(STORAGE_KEY, JSON.stringify({
    bestRoom: -5,
    bestScore: 'NaN',
    wins: Infinity,
    perfectDodges: 3.9,
    dailyCleared: ['2026-12-20', 'bad-date', 123, '2026-12-20'],
  }));
  assert.deepEqual(loadCareer(store), {
    bestRoom: 0,
    bestScore: 0,
    wins: 0,
    perfectDodges: 3,
    dailyCleared: ['2026-12-20'],
  });
});


