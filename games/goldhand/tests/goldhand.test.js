import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateHand, suggestBestPlay } from '../js/hands.js';
import { JOKERS, JOKER_MAP, getFurnaceMultiplier, resolveHandScore } from '../js/jokers.js';
import { GoldhandRun } from '../js/engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GOLDHAND_ROOT = path.resolve(__dirname, '..');

function c(id, suit, rank, extra = {}) {
  return { id, suit, rank, enhance: null, seal: false, bonusChips: 0, ...extra };
}

test('evaluateHand recognizes all 9 poker hands including wheel straight A-2-3-4-5', () => {
  const sf = evaluateHand([
    c(1, 'hearts', 14), c(2, 'hearts', 2), c(3, 'hearts', 3), c(4, 'hearts', 4), c(5, 'hearts', 5),
  ]);
  assert.equal(sf.id, 'straight_flush');
  assert.equal(sf.scoringIds.length, 5);

  const four = evaluateHand([
    c(1, 'spades', 13), c(2, 'hearts', 13), c(3, 'diamonds', 13), c(4, 'clubs', 13), c(5, 'spades', 2),
  ]);
  assert.equal(four.id, 'four_kind');
  assert.equal(four.scoringIds.length, 4);

  const fh = evaluateHand([
    c(1, 'spades', 9), c(2, 'hearts', 9), c(3, 'diamonds', 9), c(4, 'clubs', 4), c(5, 'spades', 4),
  ]);
  assert.equal(fh.id, 'full_house');
  assert.equal(fh.contains.has('three_kind'), true);
  assert.equal(fh.contains.has('pair'), true);

  const fl = evaluateHand([
    c(1, 'clubs', 2), c(2, 'clubs', 5), c(3, 'clubs', 9), c(4, 'clubs', 11), c(5, 'clubs', 14),
  ]);
  assert.equal(fl.id, 'flush');

  const st = evaluateHand([
    c(1, 'spades', 10), c(2, 'hearts', 11), c(3, 'diamonds', 12), c(4, 'clubs', 13), c(5, 'spades', 14),
  ]);
  assert.equal(st.id, 'straight');

  const pair = evaluateHand([c(1, 'spades', 7), c(2, 'hearts', 7), c(3, 'clubs', 3)]);
  assert.equal(pair.id, 'pair');
  assert.deepEqual(pair.scoringIds, [1, 2]);

  const high = evaluateHand([c(1, 'spades', 4), c(2, 'hearts', 12)]);
  assert.equal(high.id, 'high_card');
  assert.deepEqual(high.scoringIds, [2]);
});

test('suggestBestPlay finds a Flush or Full House and avoids dead kickers on Pair/Two Pair', () => {
  const hand = [
    c(1, 'hearts', 2), c(2, 'hearts', 6), c(3, 'hearts', 9), c(4, 'hearts', 12), c(5, 'hearts', 14),
    c(6, 'spades', 3), c(7, 'clubs', 3), c(8, 'diamonds', 7),
  ];
  const ids = suggestBestPlay(hand, {});
  const ev = evaluateHand(hand.filter((x) => ids.includes(x.id)));
  assert.equal(ev.id, 'flush');

  // Pair-only hand: must select ONLY the 2 paired Aces, not waste 3 kickers
  const pairHand = [
    c(1, 'spades', 14), c(2, 'hearts', 14),
    c(3, 'clubs', 12), c(4, 'diamonds', 10), c(5, 'spades', 8),
    c(6, 'hearts', 6), c(7, 'clubs', 4), c(8, 'diamonds', 2),
  ];
  const pairIds = suggestBestPlay(pairHand, {});
  assert.deepEqual(pairIds.slice().sort((a, b) => a - b), [1, 2]);

  // Two-pair hand: must select ONLY the 4 scoring cards, not waste a 5th kicker
  const twoPairHand = [
    c(1, 'spades', 13), c(2, 'hearts', 13),
    c(3, 'clubs', 9), c(4, 'diamonds', 9),
    c(5, 'spades', 14), c(6, 'hearts', 6), c(7, 'clubs', 4), c(8, 'diamonds', 2),
  ];
  const twoPairIds = suggestBestPlay(twoPairHand, {});
  assert.deepEqual(twoPairIds.slice().sort((a, b) => a - b), [1, 2, 3, 4]);
});

test('resolveHandScore applies Gold, Mult, Glass, Steel, Red Seal, and Joker synergies deterministically', () => {
  const played = [
    c(1, 'hearts', 14, { enhance: 'glass', seal: true }),
    c(2, 'hearts', 14, { enhance: 'gold' }),
  ];
  const held = [c(3, 'spades', 5, { enhance: 'steel' })];
  const jokers = [
    { ...JOKER_MAP.heart_seal, uid: 10 },
    { ...JOKER_MAP.echo_seal, uid: 11 },
    { ...JOKER_MAP.last_stand, uid: 12 },
  ];

  // Deterministic rng returning 0.9 so glass never shatters in this assertion
  const res = resolveHandScore({
    playedCards: played,
    heldCards: held,
    jokers,
    handLevels: { pair: 2 },
    handsLeftAfterPlay: 0,
    discardsLeft: 2,
    gold: 10,
    rng: () => 0.9,
  });

  assert.equal(res.handId, 'pair');
  assert.equal(res.shatteredIds.length, 0);
  // Exact math: chips = 30 + 3*11 + 2*(11+30) = 145; mult = (((((3*2+4)*2+4)*2+4)+4+4) * 1.5 * 3) = 270 -> 39,150
  assert.equal(res.total, 39150);
  assert.ok(res.steps.some((s) => s.kind === 'retrigger'));
  assert.ok(res.steps.some((s) => s.kind === 'held_steel'));

  // Verify glass shatters when rng < 0.25
  const glassBreak = resolveHandScore({
    playedCards: [c(1, 'hearts', 14, { enhance: 'glass' })],
    rng: () => 0.1,
  });
  assert.deepEqual(glassBreak.shatteredIds, [1]);
});

test('JOKERS catalog includes 24 unique jokers with all 6 new build-defining synergies', () => {
  assert.equal(JOKERS.length, 24);
  const ids = new Set(JOKERS.map((j) => j.id));
  assert.equal(ids.size, 24);
  for (const id of ['mirror_seal', 'golden_seq', 'star_echo', 'furnace_core', 'minimal_fan', 'court_guard']) {
    assert.ok(JOKER_MAP[id], `missing new joker ${id}`);
    assert.ok(JOKER_MAP[id].seal && JOKER_MAP[id].name && JOKER_MAP[id].desc);
    assert.ok(['common', 'uncommon', 'rare'].includes(JOKER_MAP[id].rarity));
    assert.ok(JOKER_MAP[id].cost >= 4);
  }
});

test('golden_seq and minimal_fan score accurately and respect trigger conditions', () => {
  // Pair of Aces + 1 kicker (3 cards total): golden_seq fires twice (+16 mult), minimal_fan fires (+65 chips, +6 mult)
  const res = resolveHandScore({
    playedCards: [c(1, 'spades', 14), c(2, 'hearts', 14), c(3, 'clubs', 4)],
    jokers: [
      { ...JOKER_MAP.golden_seq, uid: 1 },
      { ...JOKER_MAP.minimal_fan, uid: 2 },
    ],
  });
  // Base Pair 15 x 2 -> +11 +8m -> +11 +8m -> minimal_fan +65c +6m => 102 x 24 = 2448
  assert.equal(res.chips, 102);
  assert.equal(res.mult, 24);
  assert.equal(res.total, 2448);

  // Straight A-2-3-4-5 (5 cards): A, 2, 3, 5 trigger golden_seq (4 * +8 = +32 mult); minimal_fan does NOT trigger
  const straightRes = resolveHandScore({
    playedCards: [
      c(1, 'spades', 14), c(2, 'hearts', 2), c(3, 'diamonds', 3), c(4, 'clubs', 4), c(5, 'spades', 5),
    ],
    jokers: [
      { ...JOKER_MAP.golden_seq, uid: 1 },
      { ...JOKER_MAP.minimal_fan, uid: 2 },
    ],
  });
  // Base Straight 40 x 4; cards chips = 11+2+3+4+5 = 25 => 65 chips; mult = 4 + 4*8 = 36 => 2340
  assert.equal(straightRes.chips, 65);
  assert.equal(straightRes.mult, 36);
  assert.equal(straightRes.total, 2340);

  // Rank 8 triggers golden_seq, while rank 9 does not
  const eightRes = resolveHandScore({
    playedCards: [c(1, 'spades', 8)],
    jokers: [{ ...JOKER_MAP.golden_seq, uid: 1 }],
  });
  assert.equal(eightRes.mult, 9); // 1 base + 8
  const nineRes = resolveHandScore({
    playedCards: [c(1, 'spades', 9)],
    jokers: [{ ...JOKER_MAP.golden_seq, uid: 1 }],
  });
  assert.equal(nineRes.mult, 1);
});

test('star_echo retriggers ONLY the first scoring card (including enhancements & on-scored jokers)', () => {
  const res = resolveHandScore({
    playedCards: [
      c(1, 'diamonds', 13, { enhance: 'glass' }),
      c(2, 'spades', 13, { enhance: 'gold' }),
    ],
    jokers: [{ ...JOKER_MAP.star_echo, uid: 20 }],
    rng: () => 0.9,
  });
  // Base Pair 15 x 2 -> card 1 glass (25 x 4) -> star_echo retrigger card 1 (35 x 8) -> card 2 gold (+40c => 75 x 8 = 600)
  assert.equal(res.chips, 75);
  assert.equal(res.mult, 8);
  assert.equal(res.total, 600);
  const retriggers = res.steps.filter((s) => s.kind === 'retrigger');
  assert.equal(retriggers.length, 1);
  assert.equal(retriggers[0].cardId, 1);
  assert.equal(retriggers[0].jokerId, 'star_echo');
});

test('furnace_core scales from x1.35 by +0.35x per blind cleared', () => {
  assert.equal(getFurnaceMultiplier(0), 1.35);
  assert.equal(getFurnaceMultiplier(1), 1.7);
  assert.equal(getFurnaceMultiplier(2), 2.05);
  assert.equal(getFurnaceMultiplier(4), 2.75);

  const early = resolveHandScore({
    playedCards: [c(1, 'spades', 10), c(2, 'hearts', 10)],
    jokers: [{ ...JOKER_MAP.furnace_core, uid: 30 }],
    blindsCleared: 0,
  });
  // Pair 15 x 2 + 10 + 10 = 35 x 2 -> *1.35 = 35 x 2.7 = 94.5 -> 95
  assert.equal(early.mult, 2.7);
  assert.equal(early.total, 95);

  const scaled = resolveHandScore({
    playedCards: [c(1, 'spades', 10), c(2, 'hearts', 10)],
    jokers: [{ ...JOKER_MAP.furnace_core, uid: 30 }],
    blindsCleared: 4,
  });
  // 35 x (2 * 2.75) = 35 x 5.5 = 192.5 -> 193
  assert.equal(scaled.mult, 5.5);
  assert.equal(scaled.total, 193);
});

test('court_guard multiplies per held J/Q/K, synergizes with Steel, and respects Boss suit debuff', () => {
  const res = resolveHandScore({
    playedCards: [c(1, 'clubs', 5), c(2, 'diamonds', 5)],
    heldCards: [
      c(3, 'spades', 13, { enhance: 'steel' }),
      c(4, 'hearts', 12),
      c(5, 'clubs', 11),
      c(6, 'spades', 4),
    ],
    jokers: [{ ...JOKER_MAP.court_guard, uid: 40 }],
  });
  // Pair 15 x 2 + 5 + 5 = 25 x 2; K steel: *1.5=3, *1.35=4.05; Q: *1.35=5.47; J: *1.35=7.38; 4 ignored
  assert.equal(res.chips, 25);
  assert.equal(res.mult, 7.38);
  assert.equal(res.total, 185);
  const heldSteps = res.steps.filter((s) => s.kind === 'joker' && s.jokerId === 'court_guard' && s.held);
  assert.equal(heldSteps.length, 3);

  // Under seal_hearts boss, held Q♥ is debuffed and does not trigger court_guard
  const bossRes = resolveHandScore({
    playedCards: [c(1, 'clubs', 5), c(2, 'diamonds', 5)],
    heldCards: [c(4, 'hearts', 12)],
    jokers: [{ ...JOKER_MAP.court_guard, uid: 40 }],
    boss: { id: 'seal_hearts', debuffSuit: 'hearts' },
  });
  assert.equal(bossRes.mult, 2);
});

test('mirror_seal copies right neighbor across all scoring phases without infinite recursion', () => {
  // 1. Copies independent multiplicative joker (sky_limit x2.5 twice = x6.25)
  const flushCards = [
    c(1, 'clubs', 2), c(2, 'clubs', 5), c(3, 'clubs', 7), c(4, 'clubs', 9), c(5, 'clubs', 10),
  ];
  const mirrorSky = resolveHandScore({
    playedCards: flushCards,
    jokers: [
      { ...JOKER_MAP.mirror_seal, uid: 50 },
      { ...JOKER_MAP.sky_limit, uid: 51 },
    ],
  });
  // Base Flush 45 x 4 + (2+5+7+9+10=33) = 78 chips; mult = 4 * 2.5 * 2.5 = 25 => 1950
  assert.equal(mirrorSky.mult, 25);
  assert.equal(mirrorSky.total, 1950);
  assert.ok(mirrorSky.steps.some((s) => s.jokerId === 'mirror_seal' && s.copiedJokerId === 'sky_limit'));

  // 2. Copies retrigger joker (star_echo -> first scoring card triggers 3 times!)
  const mirrorStar = resolveHandScore({
    playedCards: [c(1, 'spades', 14, { enhance: 'mult' })],
    jokers: [
      { ...JOKER_MAP.mirror_seal, uid: 52 },
      { ...JOKER_MAP.star_echo, uid: 53 },
    ],
  });
  // High Card 5 x 1 + 3*(+11c, +6m) => 38 x 19 = 722
  assert.equal(mirrorStar.chips, 38);
  assert.equal(mirrorStar.mult, 19);
  assert.equal(mirrorStar.total, 722);

  // 3. Copies held-in-hand joker (court_guard -> x1.35 twice per held K)
  const mirrorCourt = resolveHandScore({
    playedCards: [c(1, 'spades', 10)],
    heldCards: [c(2, 'diamonds', 13)],
    jokers: [
      { ...JOKER_MAP.mirror_seal, uid: 54 },
      { ...JOKER_MAP.court_guard, uid: 55 },
    ],
  });
  // High Card 5 x 1 + 10c = 15 x (1 * 1.35 * 1.35 = 1.82) => 27
  assert.equal(mirrorCourt.mult, 1.82);

  // 4. Rightmost mirror_seal or adjacent mirror_seal does NOT trigger or loop infinitely
  const soloMirror = resolveHandScore({
    playedCards: [c(1, 'spades', 10)],
    jokers: [{ ...JOKER_MAP.mirror_seal, uid: 60 }],
  });
  assert.equal(soloMirror.total, 15);

  const doubleMirror = resolveHandScore({
    playedCards: [c(1, 'spades', 10)],
    jokers: [
      { ...JOKER_MAP.mirror_seal, uid: 61 },
      { ...JOKER_MAP.mirror_seal, uid: 62 },
    ],
  });
  assert.equal(doubleMirror.total, 15);

  const chainedMirror = resolveHandScore({
    playedCards: [c(1, 'spades', 10)],
    jokers: [
      { ...JOKER_MAP.mirror_seal, uid: 63 },
      { ...JOKER_MAP.mirror_seal, uid: 64 },
      { ...JOKER_MAP.ink_master, uid: 65 },
    ],
  });
  // Slot 0 sees mirror_seal -> inert; slot 1 copies ink_master (+4); slot 2 ink_master (+4) => mult = 1 + 8 = 9
  assert.equal(chainedMirror.mult, 9);
  assert.equal(chainedMirror.total, 135);
});

test('getSelectionPreview matches actual playSelected() score/kill state and updates live when reordering jokers', () => {
  const run = new GoldhandRun().start({ deckId: 'imperial', mode: 'standard', seed: 42 });
  run.targetScore = 250;
  run.blindsCleared = 2; // furnace_core = x2.05
  run.hand = [
    c(101, 'hearts', 14, { enhance: 'glass' }),
    c(102, 'clubs', 14),
    c(103, 'spades', 13, { enhance: 'steel' }),
    c(104, 'diamonds', 12),
  ];
  run.deck = [...run.hand];
  run.jokers = [
    { ...JOKER_MAP.furnace_core, uid: 201 },
    { ...JOKER_MAP.mirror_seal, uid: 202 },
    { ...JOKER_MAP.court_guard, uid: 203 },
  ];
  run.selectedIds = [101, 102];

  // Preview 1: mirror_seal copies court_guard (held K & Q)
  const pv1 = run.getSelectionPreview();
  assert.equal(pv1.valid, true);
  assert.equal(pv1.estimatedTotal > 0, true);
  assert.equal(run.deck.length, 4, 'preview must never shatter glass cards');

  // Reorder mirror_seal to index 0 so it copies furnace_core (x2.05 twice!) instead of court_guard
  assert.equal(run.moveJoker(202, -1), true);
  const pv2 = run.getSelectionPreview();
  assert.notEqual(pv2.estimatedTotal, pv1.estimatedTotal, 'reordering mirror_seal must update estimatedTotal live');

  // Set target right at pv2.estimatedTotal to verify willClearBlind precision
  run.targetScore = pv2.estimatedTotal + 1;
  assert.equal(run.getSelectionPreview().willClearBlind, false);
  run.targetScore = pv2.estimatedTotal;
  const pvExact = run.getSelectionPreview();
  assert.equal(pvExact.willClearBlind, true);

  // Now playSelected() and verify 100% deterministic match with preview!
  const outcome = run.playSelected();
  assert.equal(outcome.scoreRes.total, pvExact.estimatedTotal);
  assert.equal(outcome.blindCleared, pvExact.willClearBlind);
  assert.equal(outcome.reward.oneShot, true, 'clearing blind on hand 1 grants one-shot flag');
  assert.equal(outcome.reward.oneShotBonus, 2, 'one-shot clear awards +$2 speed bonus');
  assert.equal(run.blindsCleared, 3, 'blindsCleared increments upon blind clear');
});

test('Shop grants 1 free reroll per Ante (Ante 1 & after each Boss Blind) before standard $4+ pricing', () => {
  const run = new GoldhandRun().start({ deckId: 'imperial', mode: 'standard', seed: 77 });
  assert.equal(run.freeRerolls, 1);

  // Clear Ante 1 Small Blind and enter shop with $0 to verify free reroll works at $0
  run.state = 'victory_blind';
  run.gold = 0;
  assert.equal(run.enterShop(), true);
  assert.equal(run.getRerollCost(), 0);
  assert.equal(run.rerollShop(), true, 'first reroll in Ante 1 is free even with $0');
  assert.equal(run.gold, 0);
  assert.equal(run.freeRerolls, 0);

  // Second reroll costs standard $4, then escalates to $5
  assert.equal(run.getRerollCost(), 4);
  assert.equal(run.rerollShop(), false, 'cannot paid-reroll with $0');
  run.gold = 10;
  assert.equal(run.rerollShop(), true);
  assert.equal(run.gold, 6);
  assert.equal(run.getRerollCost(), 5);

  // Defeating a Boss Blind (blindIndex = 2) replenishes 1 free reroll for the new Ante
  run.blindIndex = 2;
  run.state = 'playing';
  run.targetScore = 1;
  run.hand = [c(301, 'spades', 14)];
  run.selectedIds = [301];
  const bossOut = run.playSelected();
  assert.equal(bossOut.blindCleared, true);
  assert.equal(run.freeRerolls, 1, 'clearing Boss Blind replenishes 1 free shop reroll');
  assert.equal(run.enterShop(), true);
  assert.equal(run.getRerollCost(), 0);
});

test('GoldhandRun plays full blind -> victory -> shop -> buy/glyph -> next blind flow', () => {
  const run = new GoldhandRun().start({ deckId: 'gambler', mode: 'standard', seed: 99 });
  assert.equal(run.state, 'playing');
  assert.equal(run.hand.length, 8);
  assert.equal(run.jokers.length, 1, 'Gambler deck starts with 1 Joker');

  // Force a clear on blind 1 by playing suggested hands
  let guard = 0;
  while (run.state === 'playing' && guard < 6) {
    guard++;
    run.selectSuggested();
    run.playSelected();
  }
  assert.ok(run.state === 'victory_blind' || run.state === 'gameover');

  // Test clean shop flow from victory_blind
  run.state = 'victory_blind';
  run.gold = 20;
  assert.equal(run.enterShop(), true);
  assert.equal(run.state, 'shop');
  assert.equal(run.shop.jokers.length, 2);
  assert.equal(run.shop.scrolls.length, 2);
  assert.equal(run.shop.glyphs.length, 2);

  assert.equal(run.buyJoker(0), true);
  assert.equal(run.jokers.length, 2);

  const scrollHand = run.shop.scrolls[0].handId;
  assert.equal(run.buyScroll(0), true);
  assert.equal(run.handLevels[scrollHand], 2);

  const picker = run.openGlyphPicker(0);
  assert.ok(picker && picker.sampleCards.length >= 5);
  assert.equal(run.toggleGlyphCard(picker.sampleCards[0].id), true);
  assert.equal(run.confirmGlyph(), true);
  assert.equal(run.pendingGlyph, null);

  assert.equal(run.nextBlind(), true);
  assert.equal(run.state, 'playing');
  assert.equal(run.blindIndex, 1);
});

test('Daily mode produces deterministic hands and Boss exact-five rule is enforced', () => {
  const a = new GoldhandRun().start({ mode: 'daily', dailyKey: '2026-12-18' });
  const b = new GoldhandRun().start({ mode: 'daily', dailyKey: '2026-12-18' });
  assert.deepEqual(
    a.hand.map((x) => `${x.suit}:${x.rank}`),
    b.hand.map((x) => `${x.suit}:${x.rank}`)
  );

  a.boss = { id: 'exact_five', name: '五张必出', exactFive: true };
  a.selectedIds = [a.hand[0].id, a.hand[1].id];
  assert.equal(a.canPlay(), false, 'exactFive boss blocks playing fewer than 5 cards');
  assert.equal(a.getSelectionPreview().estimatedTotal, 0);
  assert.equal(a.getSelectionPreview().willClearBlind, false);
  a.selectedIds = a.hand.slice(0, 5).map((x) => x.id);
  assert.equal(a.canPlay(), true);
});

test('Goldhand production files preserve zero-innerHTML, relative-path, and SW v11 invariants', () => {
  const files = [
    'index.html',
    'sw.js',
    'manifest.webmanifest',
    'css/goldhand.css',
    'js/hands.js',
    'js/jokers.js',
    'js/engine.js',
    'js/audio.js',
    'js/app.js',
  ];

  for (const rel of files) {
    const content = fs.readFileSync(path.join(GOLDHAND_ROOT, rel), 'utf8');
    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=\s*(['"])\1/.test(content), false, `${rel} must not use .innerHTML = ""`);
    }
    if (rel.endsWith('.html')) {
      assert.equal(/(?:href|src)\s*=\s*["']\//i.test(content), false, `${rel} must not use root-absolute paths`);
      assert.equal(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:\.0)?\b/i.test(content), false);
      assert.ok(content.includes('./css/goldhand.css?v=4'));
      assert.ok(content.includes('./js/app.js?v=3'));
      assert.ok(content.includes('./manifest.webmanifest?v=4'));
    }
  }

  const swSrc = fs.readFileSync(path.join(GOLDHAND_ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_PREFIX = 'goldhand-';"));
  assert.match(swSrc, /`\$\{CACHE_PREFIX\}v\d+`/);
});

test('Boss blind rules enforce iron_wall, three_hands, suit debuff, blind_draw, and grand_finale', async () => {
  const { BOSS_MAP, computeBlindTarget } = await import('../js/jokers.js');

  // 1. iron_wall: 1.3x target multiplier + +4 bonus gold
  const normalBossTarget = computeBlindTarget(2, 2, null);
  const ironTarget = computeBlindTarget(2, 2, BOSS_MAP.iron_wall);
  assert.ok(ironTarget > normalBossTarget);

  // 2. three_hands: 3 hands and baseDiscards + 1
  const run = new GoldhandRun().start({ deckId: 'imperial', mode: 'standard', seed: 1337 });
  run.blindIndex = 2;
  run._chooseBossForAnte = () => BOSS_MAP.three_hands;
  run._startBlind();
  assert.equal(run.handsLeft, 3);
  assert.equal(run.discardsLeft, run.baseDiscards + 1);

  // 3. seal_hearts / seal_spades: debuffed cards contribute 0 chips/enhancements but still form Flush
  const debuffedFlush = resolveHandScore({
    playedCards: [
      c(1, 'hearts', 2, { enhance: 'mult' }),
      c(2, 'hearts', 5, { enhance: 'gold' }),
      c(3, 'hearts', 8),
      c(4, 'hearts', 11),
      c(5, 'hearts', 14),
    ],
    boss: BOSS_MAP.seal_hearts,
  });
  assert.equal(debuffedFlush.handId, 'flush');
  // Base Flush 45 x 4, zero card chips/mult added because all hearts are debuffed
  assert.equal(debuffedFlush.chips, 45);
  assert.equal(debuffedFlush.mult, 4);
  assert.equal(debuffedFlush.total, 180);
  assert.ok(debuffedFlush.steps.some((s) => s.kind === 'card_debuff'));

  // 4. blind_draw: first card drawn after discard is faceDown, and playing it flips faceDown=false
  run._chooseBossForAnte = () => BOSS_MAP.blind_draw;
  run._startBlind();
  assert.equal(run.hand.some((card) => card.faceDown), false, 'initial hand is face-up');
  run.selectedIds = [run.hand[0].id];
  run.discardSelected();
  const faceDownCard = run.hand.find((card) => card.faceDown);
  assert.ok(faceDownCard, 'blind_draw flips first drawn card face-down');
  run.selectedIds = [faceDownCard.id];
  run.playSelected();
  assert.equal(faceDownCard.faceDown, false, 'playing a face-down card flips it face-up');

  // 5. grand_finale: Ante 8 Boss always selects grand_finale and clearing triggers victory_run
  const finaleRun = new GoldhandRun().start({ deckId: 'imperial', mode: 'standard', seed: 888 });
  finaleRun.ante = 8;
  finaleRun.blindIndex = 2;
  finaleRun._startBlind();
  assert.equal(finaleRun.boss.id, 'grand_finale');
  finaleRun.targetScore = 1;
  finaleRun.selectedIds = [finaleRun.hand[0].id];
  const finOut = finaleRun.playSelected();
  assert.equal(finOut.runWon, true);
  assert.equal(finaleRun.state, 'victory_run');
});

test('Goldhand records recover cleanly from corrupt storage and prune daily map to 45 days', async () => {
  const {
    GOLDHAND_STORAGE_KEY,
    loadGoldhandRecords,
    saveGoldhandRecords,
    pruneGoldhandDaily,
  } = await import('../js/app.js');
  const { GoldhandAudio } = await import('../js/audio.js');

  const store = new Map();
  const prevStorage = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
  });

  try {
    store.set(GOLDHAND_STORAGE_KEY, '{broken');
    assert.deepEqual(loadGoldhandRecords(), { bestHand: 0, bestAnte: 1, wins: 0, daily: {} });

    store.set(GOLDHAND_STORAGE_KEY, 'null');
    assert.deepEqual(loadGoldhandRecords(), { bestHand: 0, bestAnte: 1, wins: 0, daily: {} });

    store.set(GOLDHAND_STORAGE_KEY, '[1,2,3]');
    assert.deepEqual(loadGoldhandRecords(), { bestHand: 0, bestAnte: 1, wins: 0, daily: {} });

    const manyDaily = { nope: { bestHand: 999, ante: 8 }, '2026-01-01': null };
    for (let i = 0; i < 60; i += 1) {
      const dt = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      manyDaily[dt] = { bestHand: i === 59 ? -100 : 1200 + i, ante: i === 59 ? 'bad' : 3 };
    }
    store.set(GOLDHAND_STORAGE_KEY, JSON.stringify({
      bestHand: 'NaN',
      bestAnte: -5,
      wins: Infinity,
      daily: manyDaily,
    }));

    const loaded = loadGoldhandRecords();
    assert.equal(loaded.bestHand, 0);
    assert.equal(loaded.bestAnte, 1);
    assert.equal(loaded.wins, 0);
    assert.equal(Object.keys(loaded.daily).length, 45);
    assert.equal(loaded.daily.nope, undefined);
    assert.equal(loaded.daily['2026-03-01'].bestHand, 0);
    assert.equal(loaded.daily['2026-03-01'].ante, 1);

    const rec = { bestHand: 5000, bestAnte: 4, wins: 1, daily: { ...manyDaily } };
    saveGoldhandRecords(rec);
    assert.equal(Object.keys(rec.daily).length, 45);
    assert.equal(Object.keys(pruneGoldhandDaily(manyDaily, 45)).length, 45);

    const audio = new GoldhandAudio();
    audio.playCardTick(true);
    audio.playScoreStep(0);
    audio.playCoin();
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevStorage });
  }
});

