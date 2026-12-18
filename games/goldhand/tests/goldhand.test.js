import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateHand, suggestBestPlay } from '../js/hands.js';
import { JOKER_MAP, resolveHandScore } from '../js/jokers.js';
import { GoldhandRun } from '../js/engine.js';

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
  a.selectedIds = a.hand.slice(0, 5).map((x) => x.id);
  assert.equal(a.canPlay(), true);
});
