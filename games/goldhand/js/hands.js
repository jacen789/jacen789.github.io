/**
 * 《千番金筹 · GOLDHAND》扑克牌型评估、排序与一键最佳出牌推荐
 * 纯函数零 DOM 依赖，支持 Node 单元测试。
 */

export const SUITS = Object.freeze(['spades', 'hearts', 'diamonds', 'clubs']);

export const SUIT_META = Object.freeze({
  spades: Object.freeze({ id: 'spades', symbol: '♠', name: '黑桃', color: 'ink' }),
  hearts: Object.freeze({ id: 'hearts', symbol: '♥', name: '红桃', color: 'red' }),
  diamonds: Object.freeze({ id: 'diamonds', symbol: '♦', name: '方片', color: 'gold' }),
  clubs: Object.freeze({ id: 'clubs', symbol: '♣', name: '梅花', color: 'jade' }),
});

// Ranks 2..14 (11=J, 12=Q, 13=K, 14=A)
export const RANKS = Object.freeze([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);

export function rankLabel(rank) {
  if (rank === 14) return 'A';
  if (rank === 13) return 'K';
  if (rank === 12) return 'Q';
  if (rank === 11) return 'J';
  return String(rank);
}

export function cardBaseChips(rank) {
  if (rank === 14) return 11;
  if (rank >= 11) return 10;
  return rank;
}

export const HAND_TYPES = Object.freeze([
  Object.freeze({ id: 'straight_flush', name: '同花顺', baseChips: 110, baseMult: 9, stepChips: 45, stepMult: 5, order: 9, desc: '5 张同花色且点数连续' }),
  Object.freeze({ id: 'four_kind', name: '四条', baseChips: 75, baseMult: 7, stepChips: 35, stepMult: 4, order: 8, desc: '4 张相同点数的牌' }),
  Object.freeze({ id: 'full_house', name: '葫芦', baseChips: 55, baseMult: 5, stepChips: 30, stepMult: 3, order: 7, desc: '3 张同点 + 1 个对子' }),
  Object.freeze({ id: 'flush', name: '同花', baseChips: 45, baseMult: 4, stepChips: 25, stepMult: 2, order: 6, desc: '5 张花色完全相同' }),
  Object.freeze({ id: 'straight', name: '顺子', baseChips: 40, baseMult: 4, stepChips: 30, stepMult: 3, order: 5, desc: '5 张点数连续（含 A2345）' }),
  Object.freeze({ id: 'three_kind', name: '三条', baseChips: 35, baseMult: 3, stepChips: 20, stepMult: 2, order: 4, desc: '3 张相同点数的牌' }),
  Object.freeze({ id: 'two_pair', name: '两对', baseChips: 25, baseMult: 2, stepChips: 20, stepMult: 1, order: 3, desc: '2 组不同点数的对子' }),
  Object.freeze({ id: 'pair', name: '对子', baseChips: 15, baseMult: 2, stepChips: 15, stepMult: 1, order: 2, desc: '2 张相同点数的牌' }),
  Object.freeze({ id: 'high_card', name: '高牌', baseChips: 5, baseMult: 1, stepChips: 10, stepMult: 1, order: 1, desc: '单张最大点数计分' }),
]);

export const HAND_MAP = Object.freeze(
  Object.fromEntries(HAND_TYPES.map((h) => [h.id, h]))
);

export function getHandStats(handId, level = 1) {
  const def = HAND_MAP[handId] || HAND_MAP.high_card;
  const lv = Math.max(1, Math.floor(level));
  return {
    id: def.id,
    name: def.name,
    level: lv,
    chips: def.baseChips + (lv - 1) * def.stepChips,
    mult: def.baseMult + (lv - 1) * def.stepMult,
  };
}

function isFiveStraight(cards) {
  if (cards.length !== 5) return false;
  const ranks = [...new Set(cards.map((c) => c.rank))].sort((a, b) => a - b);
  if (ranks.length !== 5) return false;
  if (ranks[4] - ranks[0] === 4) return true;
  // Wheel straight: A-2-3-4-5 -> [2, 3, 4, 5, 14]
  if (ranks[0] === 2 && ranks[1] === 3 && ranks[2] === 4 && ranks[3] === 5 && ranks[4] === 14) {
    return true;
  }
  return false;
}

function isFiveFlush(cards) {
  if (cards.length !== 5) return false;
  const suit = cards[0].suit;
  return cards.every((c) => c.suit === suit);
}

/**
 * Evaluates 1..5 selected cards into exact hand type, scoring card subset, and contained sub-hands.
 */
export function evaluateHand(cards) {
  if (!Array.isArray(cards) || cards.length === 0) {
    return {
      id: 'high_card',
      name: '请选择手牌',
      scoringIds: [],
      scoringCards: [],
      contains: new Set(),
    };
  }

  const byRank = new Map();
  for (const c of cards) {
    if (!byRank.has(c.rank)) byRank.set(c.rank, []);
    byRank.get(c.rank).push(c);
  }
  const groups = [...byRank.entries()].sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length;
    return b[0] - a[0];
  });

  const flush = isFiveFlush(cards);
  const straight = isFiveStraight(cards);
  const topLen = groups[0][1].length;
  const secondLen = groups[1] ? groups[1][1].length : 0;

  const contains = new Set();
  if (topLen >= 2) contains.add('pair');
  if (topLen >= 2 && secondLen >= 2) contains.add('two_pair');
  if (topLen >= 3) contains.add('three_kind');
  if (topLen >= 4) contains.add('four_kind');
  if (topLen === 3 && secondLen === 2) contains.add('full_house');
  if (straight) contains.add('straight');
  if (flush) contains.add('flush');
  if (flush && straight) contains.add('straight_flush');

  let id = 'high_card';
  let scoringCards = [];

  if (flush && straight) {
    id = 'straight_flush';
    scoringCards = [...cards];
  } else if (topLen >= 4) {
    id = 'four_kind';
    scoringCards = [...groups[0][1]];
  } else if (topLen === 3 && secondLen === 2) {
    id = 'full_house';
    scoringCards = [...cards];
  } else if (flush) {
    id = 'flush';
    scoringCards = [...cards];
  } else if (straight) {
    id = 'straight';
    scoringCards = [...cards];
  } else if (topLen === 3) {
    id = 'three_kind';
    scoringCards = [...groups[0][1]];
  } else if (topLen === 2 && secondLen === 2) {
    id = 'two_pair';
    scoringCards = [...groups[0][1], ...groups[1][1]];
  } else if (topLen === 2) {
    id = 'pair';
    scoringCards = [...groups[0][1]];
  } else {
    id = 'high_card';
    const sorted = [...cards].sort((a, b) => b.rank - a.rank);
    scoringCards = [sorted[0]];
  }

  // Keep scoring cards in the exact left-to-right order played
  const scoringSet = new Set(scoringCards.map((c) => c.id));
  const orderedScoring = cards.filter((c) => scoringSet.has(c.id));

  return {
    id,
    name: HAND_MAP[id].name,
    scoringIds: orderedScoring.map((c) => c.id),
    scoringCards: orderedScoring,
    contains,
  };
}

export function sortHandCards(cards, mode = 'rank') {
  const suitOrder = { spades: 0, hearts: 1, diamonds: 2, clubs: 3 };
  return [...cards].sort((a, b) => {
    if (mode === 'suit') {
      if (suitOrder[a.suit] !== suitOrder[b.suit]) return suitOrder[a.suit] - suitOrder[b.suit];
      return b.rank - a.rank;
    }
    if (b.rank !== a.rank) return b.rank - a.rank;
    return suitOrder[a.suit] - suitOrder[b.suit];
  });
}

/**
 * Fast exhaustive subset search (at most C(8,1..5) = 218 subsets) to suggest the strongest play.
 */
export function suggestBestPlay(hand, handLevels = {}, { exactFive = false } = {}) {
  if (!Array.isArray(hand) || hand.length === 0) return [];
  const n = hand.length;
  const maxPick = Math.min(5, n);
  const minPick = exactFive && n >= 5 ? 5 : 1;

  let bestScore = -1;
  let bestIds = [hand[0].id];

  const chosen = [];
  const dfs = (start) => {
    if (chosen.length >= minPick && chosen.length <= maxPick) {
      const ev = evaluateHand(chosen);
      const stats = getHandStats(ev.id, handLevels[ev.id] || 1);
      let chips = stats.chips;
      let mult = stats.mult;
      for (const c of ev.scoringCards) {
        const reps = c.seal ? 2 : 1;
        for (let r = 0; r < reps; r++) {
          chips += cardBaseChips(c.rank) + (c.bonusChips || 0) + (c.enhance === 'gold' ? 30 : 0);
          if (c.enhance === 'mult') mult += 6;
          if (c.enhance === 'glass') mult *= 2;
        }
      }
      const val = chips * mult;
      if (val > bestScore || (val === bestScore && chosen.length < bestIds.length)) {
        bestScore = val;
        bestIds = chosen.map((c) => c.id);
      }
    }
    if (chosen.length === maxPick) return;
    for (let i = start; i < n; i++) {
      chosen.push(hand[i]);
      dfs(i + 1);
      chosen.pop();
    }
  };
  dfs(0);
  return bestIds;
}
