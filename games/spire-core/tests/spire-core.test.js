import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CARD_SPECS,
  ENEMY_SPECS,
  EVENTS,
  PILOTS,
  PILOT_ORDER,
  RELIC_SPECS,
  resolveCardSpec,
} from '../js/data.js';
import {
  FLAT_SHOP_REMOVE_PRICE,
  SpireCoreGame,
  TOTAL_ACTS,
  TOTAL_FLOORS,
  createRng,
  generateActMap,
} from '../js/engine.js';
import { SpireAudio } from '../js/audio.js';
import {
  STORAGE_KEY,
  createDefaultCareer,
  loadCareer,
  recordRunResult,
  saveCareer,
} from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

test('data catalog meets content depth and every card upgrades cleanly', () => {
  assert.equal(PILOT_ORDER.length, 3);
  for (const pid of PILOT_ORDER) {
    const p = PILOTS[pid];
    assert.ok(p, `Pilot ${pid} exists`);
    assert.ok(RELIC_SPECS[p.startRelic], `Starter relic ${p.startRelic} exists`);
    assert.equal(p.deck.length, 10, `Pilot ${pid} starts with 10 cards`);
  }

  const allCards = Object.values(CARD_SPECS);
  assert.ok(allCards.length >= 48, `Expected 48+ cards, got ${allCards.length}`);
  for (const card of allCards) {
    const base = resolveCardSpec(card.id, false);
    const up = resolveCardSpec(card.id, true);
    assert.equal(up.name, `${base.name}+`);
    assert.equal(up.upgraded, true);
    const improved =
      up.cost < base.cost ||
      JSON.stringify(up.effects) !== JSON.stringify(base.effects);
    assert.ok(improved, `Card ${card.id} upgrade must improve cost or effects`);
  }

  const allRelics = Object.values(RELIC_SPECS);
  assert.equal(allRelics.length, 18, 'Expected 18 distinct relics');

  const allEnemies = Object.values(ENEMY_SPECS);
  assert.ok(allEnemies.length >= 14, `Expected 14+ enemies, got ${allEnemies.length}`);
  assert.ok(ENEMY_SPECS.furnace_guardian);
  assert.ok(ENEMY_SPECS.twin_alpha && ENEMY_SPECS.twin_beta);
  assert.ok(ENEMY_SPECS.spire_overmind);

  assert.equal(EVENTS.length, 8, 'Expected 8 interactive narrative events');
});

test('branching 3-Act Star Spire map generates 12 floors with guaranteed campfire access and connected edges', () => {
  assert.equal(TOTAL_ACTS, 3);
  assert.equal(TOTAL_FLOORS, 12);

  for (let act = 1; act <= TOTAL_ACTS; act += 1) {
    const map = generateActMap(act, createRng(`MAP-SEED-${act}`));
    assert.equal(map.nodes.length, 9, `Act ${act} has 2 + 3 + 3 + 1 = 9 branching nodes`);
    const byId = new Map(map.nodes.map((n) => [n.id, n]));

    const row0 = map.nodes.filter((n) => n.row === 0);
    const row1 = map.nodes.filter((n) => n.row === 1);
    const row2 = map.nodes.filter((n) => n.row === 2);
    const row3 = map.nodes.filter((n) => n.row === 3);

    assert.equal(row0.length, 2);
    assert.equal(row1.length, 3);
    assert.equal(row2.length, 3);
    assert.equal(row3.length, 1);
    assert.equal(row3[0].type, 'boss');
    assert.equal(row3[0].floor, act * 4);

    // Every edge points to a valid next-row node
    for (const node of map.nodes) {
      for (const nextId of node.next) {
        const dst = byId.get(nextId);
        assert.ok(dst, `Edge target ${nextId} exists`);
        assert.equal(dst.row, node.row + 1);
      }
    }

    // Center row2 node is always a campfire reachable from ALL row1 nodes
    const centerCampfire = row2.find((n) => n.col === 1);
    assert.equal(centerCampfire.type, 'campfire');
    for (const r1 of row1) {
      assert.ok(r1.next.includes(centerCampfire.id), `Row1 col ${r1.col} can reach campfire`);
    }

    // Act has elite, event, shop, campfire, and boss
    const types = new Set(map.nodes.map((n) => n.type));
    assert.ok(types.has('combat'));
    assert.ok(types.has('elite'));
    assert.ok(types.has('event'));
    assert.ok(types.has('shop'));
    assert.ok(types.has('campfire'));
    assert.ok(types.has('boss'));
  }
});

test('combat card play, energy, draw/discard/exhaust, barricade, poison, and dynamic math work accurately', () => {
  const game = new SpireCoreGame();
  game.startRun('vanguard', { seed: 'COMBAT-TEST-1' });
  game.startCombat('combat', ['scrap_drone']);

  const c = game.combat;
  const enemy = c.enemies[0];
  enemy.hp = 60;
  enemy.maxHp = 60;
  enemy.intent = { kind: 'attack', damage: 10, hits: 2, label: '测试双连' };

  // Inject deterministic test hand
  c.hand = [
    game._createCardInstance('bash', false),        // 2 energy, 8 dmg + 2 vuln
    game._createCardInstance('strike', false),      // 1 energy, 6 dmg -> 9 dmg with vuln
    game._createCardInstance('heavy_blade', true),  // 2 energy, 14 dmg + 5x strength
    game._createCardInstance('impervious', false),  // 2 energy, 30 block, exhaust
    game._createCardInstance('barricade', true),    // 1 energy, power (exhausts)
  ];
  c.energy = 8;
  c.maxEnergy = 3;
  c.strength = 2;
  c.dexterity = 1;

  // Dynamic card math before vulnerable
  const strikeEffBefore = game.computeEffectiveCard(c.hand[1], enemy);
  assert.equal(strikeEffBefore.damage, 8); // 6 base + 2 str
  assert.equal(strikeEffBefore.damageState, 'boosted');

  // Heavy Blade+ with 2 Strength => 14 + 2*5 = 24
  const hbEff = game.computeEffectiveCard(c.hand[2], enemy);
  assert.equal(hbEff.damage, 24);

  // Incoming threat preview before block: 10x2 = 20
  const threatBefore = game.computeIncomingThreat();
  assert.equal(threatBefore.rawIncoming, 20);
  assert.equal(threatBefore.netHpLoss, 20);
  assert.equal(threatBefore.isFullyBlocked, false);

  // Play Bash -> deals (8+2)=10 dmg and applies 2 Vulnerable
  const r1 = game.playCard(c.hand[0].uid, enemy.uid);
  assert.equal(r1.ok, true);
  assert.equal(enemy.hp, 50);
  assert.equal(enemy.vulnerable, 2);

  // Now Strike effective damage should reflect Vulnerable: floor((6+2)*1.5) = 12
  const strikeCard = c.hand.find((x) => x.id === 'strike');
  const strikeEffVuln = game.computeEffectiveCard(strikeCard, enemy);
  assert.equal(strikeEffVuln.damage, 12);

  // Check Weak reduces damage by 25% (floor): floor(8*0.75) = 6, then vuln floor(6*1.5) = 9
  c.weak = 1;
  const strikeWeakVuln = game.computeEffectiveCard(strikeCard, enemy);
  assert.equal(strikeWeakVuln.damage, 9);
  c.weak = 0;

  // Play Impervious -> +31 block (30 + 1 dex) and moves to exhaustPile
  const impCard = c.hand.find((x) => x.id === 'impervious');
  game.playCard(impCard.uid);
  assert.equal(c.block, 31);
  assert.ok(c.exhaustPile.some((x) => x.uid === impCard.uid));

  // Threat preview now reports fully blocked!
  const threatBlocked = game.computeIncomingThreat();
  assert.equal(threatBlocked.isFullyBlocked, true);
  assert.equal(threatBlocked.netHpLoss, 0);

  // Play Barricade+ -> power enters exhaustPile and retains remaining block next turn
  const barCard = c.hand.find((x) => x.id === 'barricade');
  game.playCard(barCard.uid);
  assert.equal(c.barricade, true);

  // Apply poison directly & end turn: enemy loses 4 HP from poison before attacking,
  // then deals 20 dmg into 31 block -> 11 block retained next turn because of Barricade!
  enemy.poison = 4;
  const hpBeforeTurn = game.player.hp;
  game.endTurn();
  assert.equal(enemy.hp, 46);
  assert.equal(enemy.poison, 3);
  assert.equal(game.player.hp, hpBeforeTurn);
  assert.equal(game.combat.block, 11, 'Barricade retains unspent block into next turn');
});

test('incoming threat flags lethal warning accurately and tactical hint prioritizes survival/lethal', () => {
  const game = new SpireCoreGame();
  game.startRun('vanguard', { seed: 'THREAT-TEST-1' });
  game.startCombat('combat', ['scrap_drone']);
  const c = game.combat;
  const enemy = c.enemies[0];

  game.player.hp = 12;
  c.block = 0;
  c.vulnerable = 1; // +50% incoming!
  enemy.intent = { kind: 'attack', damage: 10, hits: 1, label: '重击' };

  // 10 * 1.5 = 15 >= 12 HP => Lethal!
  const threat = game.computeIncomingThreat();
  assert.equal(threat.rawIncoming, 15);
  assert.equal(threat.netHpLoss, 15);
  assert.equal(threat.remainingHp, 0);
  assert.equal(threat.isLethal, true);

  // Give player a Defend and a Strike (enemy has 30 hp, cannot kill in 1 strike -> hint should recommend Defend!)
  enemy.hp = 30;
  c.hand = [
    game._createCardInstance('strike', false),
    game._createCardInstance('defend', false),
  ];
  c.energy = 3;
  const hintDef = game.recommendAction();
  assert.equal(hintDef.kind, 'play');
  assert.equal(hintDef.cardUid, c.hand[1].uid);

  // If enemy has 5 HP, Strike is immediate lethal -> hint recommends Strike to kill!
  enemy.hp = 5;
  const hintKill = game.recommendAction();
  assert.equal(hintKill.kind, 'play');
  assert.equal(hintKill.cardUid, c.hand[0].uid);
});

test('once-per-turn FREE Tactical Mulligan discards and draws at 0 energy and upgrades with Quantum Tactician', () => {
  const game = new SpireCoreGame();
  game.startRun('phantom', { seed: 'MULLIGAN-TEST' });
  game.startCombat('combat', ['scrap_drone']);

  const c = game.combat;
  const energyBefore = c.energy;
  const handSizeBefore = c.hand.length;
  const brick = c.hand[0];

  assert.equal(c.mulligansLeft, 1);
  const res = game.tacticalMulligan(brick.uid);
  assert.equal(res.ok, true);
  assert.equal(c.energy, energyBefore, 'Mulligan costs 0 energy');
  assert.equal(c.hand.length, handSizeBefore, 'Hand size preserved');
  assert.equal(c.mulligansLeft, 0);
  assert.ok(c.discardPile.some((x) => x.uid === brick.uid));

  // Second attempt same turn fails
  const second = game.tacticalMulligan(c.hand[0].uid);
  assert.equal(second.ok, false);

  // Next turn replenishes mulligan
  game.endTurn();
  assert.equal(game.combat.mulligansLeft, 1);

  // With tactical_quantum boss relic, mulligansMax becomes 2
  game.addRelic('tactical_quantum');
  game.startCombat('combat', ['scrap_drone']);
  assert.equal(game.combat.mulligansMax, 2);
  assert.equal(game.combat.mulligansLeft, 2);
});

test('campfire supports Rest, Upgrade (+), and FREE 0-Gold Melt-Remove plus Forge Hammer relic', () => {
  const game = new SpireCoreGame();
  game.startRun('savant', { seed: 'CAMPFIRE-TEST' });
  const initialGold = game.player.gold;
  const initialDeckLen = game.deck.length;

  // Test FREE removal
  game._enterCampfire();
  assert.equal(game.phase, 'campfire');
  const cardToMelt = game.deck[0];
  const remRes = game.campfireRemove(cardToMelt.uid);
  assert.equal(remRes.ok, true);
  assert.equal(game.deck.length, initialDeckLen - 1);
  assert.equal(game.player.gold, initialGold, 'Campfire melt-remove is 100% FREE');
  assert.equal(game.phase, 'map');

  // Test Upgrade + Forge Hammer auto-upgrade
  game.addRelic('forge_hammer');
  game._enterCampfire();
  assert.ok(game.campfire.hammerUpgraded, 'Forge Hammer auto-upgrades a card upon entering campfire');
  const unupgraded = game.deck.find((c) => !c.upgraded);
  const upRes = game.campfireUpgrade(unupgraded.uid);
  assert.equal(upRes.ok, true);
  assert.equal(unupgraded.upgraded, true);

  // Test Rest (+35% Max HP)
  game.player.hp = 30;
  game._enterCampfire();
  const expectedHeal = Math.round(game.player.maxHp * 0.35);
  const restRes = game.campfireRest();
  assert.equal(restRes.ok, true);
  assert.equal(restRes.healed, expectedHeal);
  assert.equal(game.player.hp, 30 + expectedHeal);
});

test('shop provides 5 cards, 2 relics, flat 50-gold removal, heal, and upgrade', () => {
  const game = new SpireCoreGame();
  game.startRun('vanguard', { seed: 'SHOP-TEST' });
  game.player.gold = 500;
  game.player.hp = 40;

  game._enterShop();
  assert.equal(game.phase, 'shop');
  assert.equal(game.shop.cards.length, 5);
  assert.equal(game.shop.relics.length, 2);
  assert.equal(game.shop.removePrice, FLAT_SHOP_REMOVE_PRICE);
  assert.equal(FLAT_SHOP_REMOVE_PRICE, 50);

  const deckBefore = game.deck.length;
  assert.equal(game.shopBuyCard(0).ok, true);
  assert.equal(game.deck.length, deckBefore + 1);

  assert.equal(game.shopBuyRelic(0).ok, true);
  assert.equal(game.relics.length, 2);

  const goldBeforeRemove = game.player.gold;
  const target = game.deck[0];
  assert.equal(game.shopRemoveCard(target.uid).ok, true);
  assert.equal(game.player.gold, goldBeforeRemove - 50);

  assert.equal(game.shopHeal().ok, true);
  assert.equal(game.player.hp, 65);

  const unup = game.deck.find((c) => !c.upgraded);
  assert.equal(game.shopUpgradeCard(unup.uid).ok, true);
  assert.equal(unup.upgraded, true);

  assert.equal(game.leaveShop().ok, true);
  assert.equal(game.phase, 'map');
});

test('all 8 narrative events resolve cleanly', () => {
  for (const ev of EVENTS) {
    for (const choice of ev.choices) {
      const game = new SpireCoreGame();
      game.startRun('phantom', { seed: `EV-${ev.id}-${choice.id}` });
      game.player.gold = 200;
      game.player.hp = 50;
      game.eventState = { event: ev, resolved: false, outcomeText: '' };
      game.phase = 'event';

      const res = game.chooseEventOption(choice.id);
      assert.equal(res.ok, true, `Event ${ev.id} choice ${choice.id} should succeed`);
      assert.equal(game.eventState.resolved, true);
      assert.ok(game.eventState.outcomeText.length > 0);
      assert.equal(game.finishEvent().ok, true);
      assert.equal(game.phase, 'map');
    }
  }
});

test('boss victory progression advances acts with boss relic + full heal, and Act 3 Boss triggers campaign victory', () => {
  const game = new SpireCoreGame();
  game.startRun('savant', { seed: 'BOSS-PROG-TEST' });
  game.player.hp = 20;

  // Act 1 Boss defeated
  game.startCombat('boss', ['furnace_guardian']);
  game.combat.enemies[0].hp = 1;
  game.combat.hand = [game._createCardInstance('zap_bolt', false)];
  const win1 = game.playCard(game.combat.hand[0].uid);
  assert.equal(win1.combatEnded, true);
  assert.equal(game.phase, 'reward');
  assert.ok(game.reward.bossRelics.length >= 2);

  // Cannot proceed before picking boss relic
  assert.equal(game.proceedFromReward().ok, false);
  const chosenBossRelic = game.reward.bossRelics[0];
  assert.equal(game.pickBossRelic(chosenBossRelic.id).ok, true);
  const nextAct = game.proceedFromReward();
  assert.equal(nextAct.ok, true);
  assert.equal(game.act, 2);
  assert.equal(game.phase, 'map');
  assert.equal(game.player.hp, game.player.maxHp, 'Full HP heal between Acts');

  // Act 3 Final Boss (Spire Overmind) defeated -> Victory!
  game.act = 3;
  game.floor = 12;
  game.startCombat('boss', ['spire_overmind']);
  game.combat.enemies[0].hp = 1;
  game.combat.hand = [game._createCardInstance('zap_bolt', false)];
  const finalWin = game.playCard(game.combat.hand[0].uid);
  assert.equal(finalWin.combatEnded, true);
  assert.equal(game.phase, 'victory');
});

test('daily mode is 100% deterministic for the same date and pilot', () => {
  const fixedDate = new Date('2026-12-19T12:00:00Z');
  const g1 = new SpireCoreGame();
  const g2 = new SpireCoreGame();
  g1.startRun('vanguard', { mode: 'daily', date: fixedDate });
  g2.startRun('vanguard', { mode: 'daily', date: fixedDate });

  assert.equal(g1.seed, g2.seed);
  assert.deepEqual(
    g1.map.nodes.map((n) => `${n.id}:${n.type}`),
    g2.map.nodes.map((n) => `${n.id}:${n.type}`)
  );

  // Enter identical first node and verify identical enemies & opening hand
  const firstNode = g1.getAvailableNextNodes()[0];
  g1.enterNode(firstNode);
  g2.enterNode(firstNode);

  assert.deepEqual(
    g1.combat.enemies.map((e) => `${e.id}:${e.hp}`),
    g2.combat.enemies.map((e) => `${e.id}:${e.hp}`)
  );
  assert.deepEqual(
    g1.combat.hand.map((c) => c.id),
    g2.combat.hand.map((c) => c.id)
  );
});

test('Node-safe audio and localStorage career persistence helpers work cleanly', () => {
  const audio = new SpireAudio();
  audio.playCardDraw();
  audio.playAttack();
  audio.playHeavyHit();
  audio.playShield();
  audio.playMulligan();
  audio.playVictory();
  audio.setMuted(true);
  assert.equal(audio.isMuted(), true);

  const mem = new Map();
  const fakeStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  assert.equal(STORAGE_KEY, 'spire_core_v1');
  let career = loadCareer(fakeStorage);
  assert.deepEqual(career, createDefaultCareer());

  career = recordRunResult(career, {
    floor: 12,
    act: 3,
    victory: true,
    maxSingleHit: 48,
    dailyKey: '2026-12-19',
  });
  assert.equal(saveCareer(career, fakeStorage), true);

  const reloaded = loadCareer(fakeStorage);
  assert.equal(reloaded.bestFloor, 12);
  assert.equal(reloaded.bestAct, 3);
  assert.equal(reloaded.wins, 1);
  assert.equal(reloaded.bestDamage, 48);
  assert.deepEqual(reloaded.dailyCleared, ['2026-12-19']);
});

test('Phantom Striker shivs, Accuracy, Finisher, Venom Amp, Catalyst+, and 3-attack relics synergize cleanly', () => {
  const game = new SpireCoreGame();
  game.startRun('phantom', { seed: 'PHANTOM-COMBO' });
  game.addRelic('venom_amp');
  game.addRelic('kunai_core');
  game.addRelic('shuriken_core');
  game.addRelic('pulse_gyro');
  game.startCombat('combat', ['obsidian_colossus']);

  const c = game.combat;
  const boss = c.enemies[0];
  boss.hp = 120;
  c.energy = 6;
  c.hand = [
    game._createCardInstance('accuracy', false),     // +4 shiv dmg
    game._createCardInstance('blade_dance', false),  // +3 shivs
    game._createCardInstance('finisher', false),     // 6 dmg * prior attacks
    game._createCardInstance('venom_dart', false),   // 5 + 2 venom_amp = 7 poison
    game._createCardInstance('catalyst', true),      // x3 poison => 21
  ];

  game.playCard(c.hand[0].uid); // Accuracy
  game.playCard(c.hand.find((x) => x.id === 'blade_dance').uid);
  const shivs = c.hand.filter((x) => x.id === 'shiv');
  assert.equal(shivs.length, 3);

  // Each shiv deals 4 + 4 = 8 damage, and 3rd attack triggers kunai/shuriken/pulse_gyro!
  for (const s of shivs) {
    game.playCard(s.uid, boss.uid);
  }
  assert.equal(boss.hp, 120 - 24);
  assert.equal(c.dexterity, 1);
  assert.equal(c.strength, 1);
  assert.equal(c.block, 5);

  // Finisher hits 3 times (3 prior attacks) for (6 + 1 str) = 7 * 3 = 21!
  const fin = c.hand.find((x) => x.id === 'finisher');
  const finEff = game.computeEffectiveCard(fin, boss);
  assert.equal(finEff.hits, 3);
  assert.equal(finEff.totalDamage, 21);
  game.playCard(fin.uid, boss.uid);
  assert.equal(boss.hp, 120 - 24 - 21);

  // Venom Dart (5 + 2 = 7) then Catalyst+ (x3 = 21)
  game.playCard(c.hand.find((x) => x.id === 'venom_dart').uid, boss.uid);
  assert.equal(boss.poison, 7);
  game.playCard(c.hand.find((x) => x.id === 'catalyst').uid, boss.uid);
  assert.equal(boss.poison, 21);
});

test('Arc Savant charge, Plasma Echo, Arc Capacitor, Thermal Vent, Apotheosis, and Twin Magnets multi-targeting', () => {
  const game = new SpireCoreGame();
  game.startRun('savant', { seed: 'SAVANT-COMBO' });
  game.startCombat('boss', ['twin_alpha', 'twin_beta']);

  const c = game.combat;
  assert.equal(c.enemies.length, 2);
  const [alpha, beta] = c.enemies;

  // Test target switching
  assert.equal(c.selectedTargetUid, alpha.uid);
  game.cycleTarget();
  assert.equal(c.selectedTargetUid, beta.uid);
  game.selectTarget(alpha.uid);
  assert.equal(c.selectedTargetUid, alpha.uid);

  c.energy = 8;
  c.hand = [
    game._createCardInstance('plasma_echo', true),   // 1 energy, next attack/skill plays twice
    game._createCardInstance('spark_surge', false),  // 1 energy, 7 dmg + 2 charge -> echoed = 14 dmg + 4 charge!
    game._createCardInstance('barrage_arc', false),  // 3rd card -> triggers arc_capacitor (+1 energy, 4 AoE dmg)!
    game._createCardInstance('thermal_vent', false), // 4 charge -> 16 AoE dmg, 12 block, charge halves to 2
    game._createCardInstance('apotheosis', true),    // combat-only upgrade all cards
  ];

  const alphaHp0 = alpha.hp;
  const betaHp0 = beta.hp;
  game.playCard(c.hand[0].uid); // Plasma Echo+ (1st card)
  game.playCard(c.hand[0].uid, alpha.uid); // Spark Surge echoed (2nd card) -> 14 dmg, +4 charge
  assert.equal(c.charge, 4);
  assert.equal(alpha.hp, alphaHp0 - 14);

  const energyBefore3rd = c.energy;
  game.playCard(c.hand[0].uid, alpha.uid); // Barrage Arc (1 energy, 4 + 4*3 = 16 dmg) + Arc Capacitor (+1 energy, 4 AoE)
  assert.equal(c.energy, energyBefore3rd - 1 + 1);
  assert.equal(alpha.hp, alphaHp0 - 14 - 16 - 4);
  assert.equal(beta.hp, betaHp0 - 4);

  game.playCard(c.hand[0].uid); // Thermal Vent -> 4*4=16 AoE, 4*3=12 block, charge halves to 2
  assert.equal(c.block, 12);
  assert.equal(c.charge, 2);
  assert.equal(beta.hp, betaHp0 - 4 - 16);

  // Apotheosis upgrades combat piles without permanently mutating master deck
  const masterUnupgradedBefore = game.deck.filter((x) => !x.upgraded).length;
  game.playCard(c.hand[0].uid);
  assert.equal(game.deck.filter((x) => !x.upgraded).length, masterUnupgradedBefore);
  assert.ok(c.drawPile.every((x) => x.upgraded));

  // End turn: remaining 2 charge zaps alpha before enemy attacks!
  const alphaPreEnd = alpha.hp;
  game.endTurn();
  assert.equal(alpha.hp, alphaPreEnd - 2);
});

test('defeat triggers cleanly when player HP reaches 0 during enemy turn', () => {
  const game = new SpireCoreGame();
  game.startRun('vanguard', { seed: 'DEFEAT-TEST' });
  game.startCombat('combat', ['slag_turret']);
  game.player.hp = 5;
  game.combat.block = 0;
  game.combat.enemies[0].intent = { kind: 'attack', damage: 20, hits: 1, label: '致命轰击' };

  const res = game.endTurn();
  assert.equal(res.combatEnded, true);
  assert.equal(res.outcome, 'defeat');
  assert.equal(game.phase, 'defeat');
  assert.equal(game.player.hp, 0);
});

test('static repo invariants: zero innerHTML, zero root-absolute paths, valid SW & HTML', () => {

  const textFiles = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'icons/icon.svg',
    'css/spire-core.css',
    'js/data.js',
    'js/engine.js',
    'js/audio.js',
    'js/app.js',
  ];

  for (const rel of textFiles) {
    const full = path.join(GAME_ROOT, rel);
    assert.ok(fs.existsSync(full), `Expected file exists: ${rel}`);
    const content = fs.readFileSync(full, 'utf8');


    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=/.test(content), false, `${rel} must not assign .innerHTML`);
    }
  }

  // Cover image preserved
  assert.ok(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')), 'cover.webp must exist');

  // HTML checks
  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.equal(/user-scalable\s*=\s*no/i.test(html), false, 'index.html must allow pinch-zoom');
  assert.equal(/maximum-scale\s*=\s*1/i.test(html), false, 'index.html must not lock maximum-scale=1');
  assert.ok(html.includes('href="../../index.html"'), 'index.html links back to portal via relative path');
  assert.ok(html.includes('closedby="any"'), 'index.html uses native light-dismiss dialogs');
  assert.equal(/(?:href|src)=["']\/(?!\/)/.test(html), false, 'index.html has zero root-absolute URLs');

  // Service worker checks
  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("CACHE_PREFIX = 'spire-core-'"), 'sw.js defines spire-core- cache prefix');
  assert.equal(/caches\.match\s*\(/.test(sw), false, 'sw.js must not call unscoped caches.match()');
  for (const asset of [
    './cover.webp',
    './index.html',
    './manifest.webmanifest',
    './icons/icon.svg',
    './css/spire-core.css',
    './js/data.js',
    './js/engine.js',
    './js/audio.js',
    './js/app.js',
  ]) {
    assert.ok(sw.includes(`'${asset}'`), `sw.js precaches ${asset}`);
  }

  // Manifest checks
  const manifest = JSON.parse(fs.readFileSync(path.join(GAME_ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.icons[0].src, './icons/icon.svg');
  assert.equal(manifest.shortcuts[0].url, './index.html?mode=daily');
});

test('threat follows zap, poison and earlier enemy debuffs without mutating the turn', () => {
  const game = new SpireCoreGame();
  game.startRun('vanguard', { seed: 'ORDER' });
  game.startCombat('combat', ['scrap_drone', 'scrap_drone']);
  const c = game.combat;
  const [a, b] = c.enemies;
  Object.assign(a, { block: 2, hp: 6, poison: 2, intent: { vulnerable: 1 } });
  Object.assign(b, { strength: 0, intent: { damage: 8, hits: 2 } });
  c.charge = 5;
  c.selectedTargetUid = a.uid;
  assert.equal(game.computeIncomingThreat().rawIncoming, 24);
  c.charge++;
  const before = JSON.stringify(c);
  const threat = game.computeIncomingThreat();
  assert.equal(threat.perEnemy[0].defeatedBy, '中毒');
  assert.equal(threat.rawIncoming, 16);
  assert.equal(JSON.stringify(c), before);
  game.endTurn();
  assert.equal(game.player.hp, threat.remainingHp);
});

test('thermal_vent preview matches vulnerable x1.5 and echoRemaining lethal preview matches actual combat', () => {
  const game = new SpireCoreGame();
  game.startRun('savant', { seed: 'THERMAL-ECHO-PARITY' });
  game.startCombat('boss', ['twin_alpha', 'twin_beta']);
  const c = game.combat;
  const [alpha, beta] = c.enemies;

  alpha.hp = 60;
  alpha.maxHp = 60;
  alpha.block = 0;
  alpha.vulnerable = 2; // +50% damage
  beta.hp = 60;
  beta.maxHp = 60;
  beta.block = 0;
  beta.vulnerable = 0;

  c.charge = 4; // 4 * 4 = 16 base; on vulnerable alpha: floor(16 * 1.5) = 24
  const ventCard = game._createCardInstance('thermal_vent', false);
  c.hand = [ventCard];
  c.energy = 3;

  const effAlpha = game.computeEffectiveCard(ventCard, alpha);
  const effBeta = game.computeEffectiveCard(ventCard, beta);
  assert.equal(effAlpha.thermalDamage, 24);
  assert.equal(effAlpha.totalDamage, 24);
  assert.equal(effBeta.thermalDamage, 16);
  assert.equal(effBeta.totalDamage, 16);

  // Execute Thermal Vent and confirm exact combat damage parity
  game.playCard(ventCard.uid);
  assert.equal(alpha.hp, 60 - effAlpha.thermalDamage);
  assert.equal(beta.hp, 60 - effBeta.thermalDamage);

  // Now verify echoRemaining > 0 lethal preview for both standard attack and thermal_vent
  const strike = game._createCardInstance('strike', false); // 6 dmg -> echoed 12 dmg
  const vent2 = game._createCardInstance('thermal_vent', false); // charge 4 -> 16 + 8 = 24 dmg (on non-vuln)
  c.hand = [strike, vent2];
  c.energy = 3;
  c.charge = 4;
  c.echoRemaining = 1;
  beta.vulnerable = 0;
  beta.hp = 12;
  beta.block = 0;

  const strikeEchoEff = game.computeEffectiveCard(strike, beta);
  assert.equal(strikeEchoEff.echoCasts, 2);
  assert.equal(strikeEchoEff.projectedTotalDamage, 12);
  assert.equal(strikeEchoEff.wouldKillTarget, true);

  beta.hp = 13;
  assert.equal(game.computeEffectiveCard(strike, beta).wouldKillTarget, false);

  // Thermal Vent echoed with 4 charge deals 16 + 8 = 24 on non-vuln beta
  beta.hp = 24;
  const ventEchoLethal = game.computeEffectiveCard(vent2, beta);
  assert.equal(ventEchoLethal.projectedTotalDamage, 24);
  assert.equal(ventEchoLethal.wouldKillTarget, true);
  beta.hp = 25;
  assert.equal(game.computeEffectiveCard(vent2, beta).wouldKillTarget, false);

  // Confirm actual playCard with echo kills beta at 24 HP cleanly
  beta.hp = 24;
  game.playCard(vent2.uid, beta.uid);
  assert.equal(beta.alive, false);
  assert.equal(beta.hp, 0);
});

test('MIN_DECK_SIZE blocks deck removal at 3 cards across campfire, shop, and narrative events', async () => {
  const { MIN_DECK_SIZE } = await import('../js/engine.js');
  assert.equal(MIN_DECK_SIZE, 3);

  const game = new SpireCoreGame();
  game.startRun('vanguard', { seed: 'MIN-DECK-TEST' });
  game.deck = game.deck.slice(0, MIN_DECK_SIZE);
  game.player.gold = 300;

  // Campfire removal rejected at MIN_DECK_SIZE
  game._enterCampfire();
  assert.equal(game.campfire.canRemove, false);
  assert.equal(game.campfireRemove(game.deck[0].uid).ok, false);
  assert.equal(game.deck.length, MIN_DECK_SIZE);

  // Shop removal rejected at MIN_DECK_SIZE
  game._enterShop();
  assert.equal(game.shopRemoveCard(game.deck[0].uid).ok, false);
  assert.equal(game.deck.length, MIN_DECK_SIZE);

  // Event free_remove respects MIN_DECK_SIZE
  const meltEvent = EVENTS.find((ev) => ev.choices.some((ch) => ch.id === 'free_remove'));
  assert.ok(meltEvent);
  game.eventState = { event: meltEvent, resolved: false, outcomeText: '' };
  game.phase = 'event';
  game.chooseEventOption('free_remove', game.deck[0].uid);
  assert.equal(game.deck.length, MIN_DECK_SIZE);
});

