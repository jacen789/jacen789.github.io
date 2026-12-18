/**
 * 《千番金筹 · GOLDHAND》确定性纸牌肉鸽核心引擎
 * 零 DOM 依赖，支持标准 8 关通关、青天井无尽、每日同局种子与完整奇印工坊循环。
 */
import {
  HAND_TYPES,
  RANKS,
  SUITS,
  SUIT_META,
  evaluateHand,
  getHandStats,
  sortHandCards,
  suggestBestPlay,
} from './hands.js';
import {
  BOSS_BLINDS,
  BOSS_MAP,
  JOKERS,
  JOKER_MAP,
  MAX_JOKERS,
  STARTER_DECKS,
  computeBlindTarget,
  resolveHandScore,
} from './jokers.js';

export const WIN_ANTE = 8;

export const GLYPH_TYPES = Object.freeze([
  Object.freeze({ id: 'gild', seal: '金', name: '鎏金符', cost: 3, pickCount: 2, desc: '选 2 张牌铭刻为「鎏金」（+30 筹码，留手 +2 金）' }),
  Object.freeze({ id: 'vermilion', seal: '砂', name: '朱砂符', cost: 3, pickCount: 2, desc: '选 2 张牌铭刻为「朱砂」（计分 +6 倍率）' }),
  Object.freeze({ id: 'glass', seal: '璃', name: '琉璃符', cost: 4, pickCount: 1, desc: '选 1 张牌铭刻为「琉璃」（计分 ×2 倍率，25% 碎裂）' }),
  Object.freeze({ id: 'steel', seal: '铁', name: '玄铁符', cost: 4, pickCount: 1, desc: '选 1 张牌铭刻为「玄铁」（留在手牌 ×1.5 倍率）' }),
  Object.freeze({ id: 'red_seal', seal: '印', name: '红印符', cost: 4, pickCount: 1, desc: '选 1 张牌盖上「红印」（计分额外触发一次！）' }),
  Object.freeze({ id: 'promote', seal: '升', name: '升阶符', cost: 3, pickCount: 2, desc: '选 2 张牌点数 +1（K→A，轻松凑对子与葫芦）' }),
  Object.freeze({ id: 'unify_hearts', seal: '♥', name: '红桃染印', cost: 3, pickCount: 2, suit: 'hearts', desc: '将 2 张牌转为 ♥ 红桃，速成同花！' }),
  Object.freeze({ id: 'unify_spades', seal: '♠', name: '黑桃染印', cost: 3, pickCount: 2, suit: 'spades', desc: '将 2 张牌转为 ♠ 黑桃，速成同花！' }),
  Object.freeze({ id: 'unify_diamonds', seal: '♦', name: '方片染印', cost: 3, pickCount: 2, suit: 'diamonds', desc: '将 2 张牌转为 ♦ 方片，速成同花！' }),
  Object.freeze({ id: 'unify_clubs', seal: '♣', name: '梅花染印', cost: 3, pickCount: 2, suit: 'clubs', desc: '将 2 张牌转为 ♣ 梅花，速成同花！' }),
]);

export const GLYPH_MAP = Object.freeze(
  Object.fromEntries(GLYPH_TYPES.map((g) => [g.id, g]))
);

export function getDailyKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let a = seed >>> 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    shuffle(arr) {
      const out = [...arr];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(this.next() * (i + 1));
        const tmp = out[i];
        out[i] = out[j];
        out[j] = tmp;
      }
      return out;
    },
    pick(arr) {
      return arr[Math.floor(this.next() * arr.length)];
    },
  };
}

export class GoldhandRun {
  constructor() {
    this.mode = 'standard';
    this.dailyKey = getDailyKey();
    this.deckId = STARTER_DECKS[0].id;
    this.rng = makeRng(1);
    this.state = 'title'; // 'title' | 'playing' | 'victory_blind' | 'victory_run' | 'shop' | 'gameover'
    this.ante = 1;
    this.blindIndex = 0; // 0: small, 1: big, 2: boss
    this.roundNumber = 1;
    this.blindsCleared = 0;
    this.freeRerolls = 1;
    this.handsPlayedInBlind = 0;
    this.endless = false;
    this.targetScore = 300;
    this.roundScore = 0;
    this.bestHandScore = 0;
    this.totalScore = 0;
    this.gold = 6;
    this.baseHands = 4;
    this.baseDiscards = 3;
    this.handSize = 8;
    this.handsLeft = 4;
    this.discardsLeft = 3;
    this.sortMode = 'rank';
    this.deck = [];
    this.drawPile = [];
    this.hand = [];
    this.selectedIds = [];
    this.jokers = [];
    this.handLevels = {};
    this.handCounts = {};
    this.boss = null;
    this.usedBossIds = [];
    this.shop = { jokers: [], scrolls: [], glyphs: [], rerollCost: 4 };
    this.pendingGlyph = null; // { shopIndex, def, sampleCards, pickedIds }
    this.lastReward = null;
    this.nextUid = 1;
  }

  start({ deckId = 'imperial', mode = 'standard', seed = null, dailyKey = getDailyKey() } = {}) {
    const deckDef = STARTER_DECKS.find((d) => d.id === deckId) || STARTER_DECKS[0];
    this.deckId = deckDef.id;
    this.mode = mode === 'daily' ? 'daily' : 'standard';
    this.dailyKey = dailyKey;
    const rawSeed = seed !== null && seed !== undefined
      ? Number(seed) >>> 0
      : this.mode === 'daily'
      ? hashSeed(`goldhand-daily-${dailyKey}`)
      : (Date.now() ^ 0x85ebca6b) >>> 0;
    this.rng = makeRng(rawSeed);

    this.ante = 1;
    this.blindIndex = 0;
    this.roundNumber = 1;
    this.blindsCleared = 0;
    this.freeRerolls = 1;
    this.handsPlayedInBlind = 0;
    this.endless = false;
    this.roundScore = 0;
    this.bestHandScore = 0;
    this.totalScore = 0;
    this.gold = deckDef.gold;
    this.baseHands = deckDef.hands;
    this.baseDiscards = deckDef.discards;
    this.handSize = deckDef.handSize;
    this.sortMode = 'rank';
    this.jokers = [];
    this.handLevels = Object.fromEntries(HAND_TYPES.map((h) => [h.id, 1]));
    this.handCounts = Object.fromEntries(HAND_TYPES.map((h) => [h.id, 0]));
    this.usedBossIds = [];
    this.pendingGlyph = null;
    this.lastReward = null;
    this.nextUid = 1;

    // Build crisp 52-card deck
    this.deck = [];
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        this.deck.push({
          id: this.nextUid++,
          suit,
          rank,
          enhance: null,
          seal: false,
          bonusChips: 0,
          faceDown: false,
        });
      }
    }

    // Starter Joker for Gambler deck
    if (deckDef.starterJoker) {
      const commons = JOKERS.filter((j) => j.rarity === 'common');
      const pick = this.rng.pick(commons);
      this.jokers.push({ ...pick, uid: this.nextUid++ });
    }

    this._startBlind();
    return this;
  }

  getBlindLabel() {
    if (this.blindIndex === 0) return '小盲注';
    if (this.blindIndex === 1) return '大盲注';
    return this.boss ? this.boss.name : '首领盲注';
  }

  _chooseBossForAnte(ante) {
    if (ante === WIN_ANTE) return BOSS_MAP.grand_finale;
    const pool = BOSS_BLINDS.filter((b) => b.id !== 'grand_finale' && !this.usedBossIds.includes(b.id));
    const list = pool.length > 0 ? pool : BOSS_BLINDS.filter((b) => b.id !== 'grand_finale');
    const chosen = this.rng.pick(list);
    this.usedBossIds.push(chosen.id);
    return chosen;
  }

  _startBlind() {
    this.state = 'playing';
    this.roundScore = 0;
    this.handsPlayedInBlind = 0;
    this.selectedIds = [];
    this.pendingGlyph = null;
    this.lastReward = null;
    this.boss = this.blindIndex === 2 ? this._chooseBossForAnte(this.ante) : null;
    this.targetScore = computeBlindTarget(this.ante, this.blindIndex, this.boss);
    this.handsLeft = this.boss?.id === 'three_hands' ? 3 : this.baseHands;
    this.discardsLeft = this.boss?.id === 'three_hands' ? this.baseDiscards + 1 : this.baseDiscards;

    for (const c of this.deck) c.faceDown = false;
    this.drawPile = this.rng.shuffle(this.deck);
    this.hand = [];
    this._drawUpToHandSize(false);
  }

  _drawUpToHandSize(applyBlindDraw = true) {
    let firstNew = true;
    while (this.hand.length < this.handSize && this.drawPile.length > 0) {
      const card = this.drawPile.pop();
      card.faceDown = Boolean(applyBlindDraw && this.boss?.blindFirst && firstNew);
      firstNew = false;
      this.hand.push(card);
    }
    this.hand = sortHandCards(this.hand, this.sortMode);
  }

  setSortMode(mode) {
    this.sortMode = mode === 'suit' ? 'suit' : 'rank';
    this.hand = sortHandCards(this.hand, this.sortMode);
    return this.sortMode;
  }

  toggleSelect(cardId) {
    if (this.state !== 'playing') return false;
    const idx = this.selectedIds.indexOf(cardId);
    if (idx >= 0) {
      this.selectedIds.splice(idx, 1);
      return true;
    }
    if (this.selectedIds.length >= 5) return false;
    if (!this.hand.some((c) => c.id === cardId)) return false;
    this.selectedIds.push(cardId);
    return true;
  }

  clearSelection() {
    this.selectedIds = [];
  }

  selectSuggested() {
    if (this.state !== 'playing' || this.hand.length === 0) return [];
    const visible = this.hand.filter((c) => !c.faceDown);
    const pool = visible.length >= 5 || !this.boss?.exactFive ? (visible.length ? visible : this.hand) : this.hand;

    const useFullEval = this.jokers.length > 0 || this.hand.some((c) => c.enhance === 'steel') || Boolean(this.boss?.debuffSuit);
    if (!useFullEval) {
      const ids = suggestBestPlay(pool, this.handLevels, { exactFive: Boolean(this.boss?.exactFive) });
      this.selectedIds = ids;
      return ids;
    }

    const n = pool.length;
    const maxPick = Math.min(5, n);
    const minPick = this.boss?.exactFive && n >= 5 ? 5 : 1;
    const handsLeftAfterPlay = Math.max(0, this.handsLeft - 1);
    let bestScore = -1;
    let bestIds = [pool[0].id];
    const chosen = [];

    const dfs = (start) => {
      if (chosen.length >= minPick && chosen.length <= maxPick) {
        const chosenSet = new Set(chosen.map((c) => c.id));
        const heldCards = this.hand.filter((c) => !chosenSet.has(c.id));
        const sim = resolveHandScore({
          playedCards: chosen,
          heldCards,
          jokers: this.jokers,
          handLevels: this.handLevels,
          handsLeftAfterPlay,
          discardsLeft: this.discardsLeft,
          gold: this.gold,
          blindsCleared: this.blindsCleared,
          boss: this.boss,
          preview: true,
        });
        if (sim.total > bestScore || (sim.total === bestScore && chosen.length < bestIds.length)) {
          bestScore = sim.total;
          bestIds = chosen.map((c) => c.id);
        }
      }
      if (chosen.length === maxPick) return;
      for (let i = start; i < n; i++) {
        chosen.push(pool[i]);
        dfs(i + 1);
        chosen.pop();
      }
    };
    dfs(0);
    this.selectedIds = bestIds;
    return bestIds;
  }

  getSelectedCards() {
    const set = new Set(this.selectedIds);
    // Preserve left-to-right hand display order
    return this.hand.filter((c) => set.has(c.id));
  }

  getSelectionPreview() {
    const cards = this.getSelectedCards();
    if (cards.length === 0) {
      return {
        valid: false,
        reason: '点选 1–5 张手牌凑成牌型',
        handId: null,
        handName: '请选择手牌',
        level: 1,
        chips: 0,
        mult: 0,
        estimatedChips: 0,
        estimatedMult: 0,
        estimatedTotal: 0,
        willClearBlind: false,
        scoringIds: [],
      };
    }
    if (this.boss?.exactFive && cards.length !== 5) {
      return {
        valid: false,
        reason: '首领规则：本关必须恰好选 5 张牌出牌',
        handId: null,
        handName: `需选满 5 张（已选 ${cards.length}）`,
        level: 1,
        chips: 0,
        mult: 0,
        estimatedChips: 0,
        estimatedMult: 0,
        estimatedTotal: 0,
        willClearBlind: false,
        scoringIds: [],
      };
    }
    const ev = evaluateHand(cards);
    const stats = getHandStats(ev.id, this.handLevels[ev.id] || 1);
    const playedSet = new Set(cards.map((c) => c.id));
    const heldCards = this.hand.filter((c) => !playedSet.has(c.id));
    const sim = resolveHandScore({
      playedCards: cards,
      heldCards,
      jokers: this.jokers,
      handLevels: this.handLevels,
      handsLeftAfterPlay: Math.max(0, this.handsLeft - 1),
      discardsLeft: this.discardsLeft,
      gold: this.gold,
      blindsCleared: this.blindsCleared,
      boss: this.boss,
      preview: true,
    });
    return {
      valid: true,
      reason: '',
      handId: ev.id,
      handName: stats.name,
      level: stats.level,
      chips: stats.chips,
      mult: stats.mult,
      estimatedChips: sim.chips,
      estimatedMult: sim.mult,
      estimatedTotal: sim.total,
      willClearBlind: this.roundScore + sim.total >= this.targetScore,
      scoringIds: ev.scoringIds,
    };
  }

  canPlay() {
    if (this.state !== 'playing' || this.handsLeft <= 0) return false;
    return this.getSelectionPreview().valid;
  }

  canDiscard() {
    if (this.state !== 'playing' || this.discardsLeft <= 0) return false;
    return this.selectedIds.length >= 1 && this.selectedIds.length <= 5;
  }

  discardSelected() {
    if (!this.canDiscard()) return null;
    const removed = this.getSelectedCards();
    const remSet = new Set(removed.map((c) => c.id));
    this.hand = this.hand.filter((c) => !remSet.has(c.id));
    this.selectedIds = [];
    this.discardsLeft -= 1;
    // Flip any remaining face-down cards if player discarded
    this._drawUpToHandSize(true);
    return { discarded: removed };
  }

  playSelected() {
    if (!this.canPlay()) return null;
    const playedCards = this.getSelectedCards();
    const playedSet = new Set(playedCards.map((c) => c.id));
    for (const c of playedCards) c.faceDown = false;
    const heldCards = this.hand.filter((c) => !playedSet.has(c.id));

    this.handsLeft -= 1;
    this.handsPlayedInBlind += 1;
    const scoreRes = resolveHandScore({
      playedCards,
      heldCards,
      jokers: this.jokers,
      handLevels: this.handLevels,
      handsLeftAfterPlay: this.handsLeft,
      discardsLeft: this.discardsLeft,
      gold: this.gold,
      blindsCleared: this.blindsCleared,
      boss: this.boss,
      rng: () => this.rng.next(),
    });

    this.handCounts[scoreRes.handId] = (this.handCounts[scoreRes.handId] || 0) + 1;
    this.roundScore += scoreRes.total;
    this.totalScore += scoreRes.total;
    if (scoreRes.total > this.bestHandScore) this.bestHandScore = scoreRes.total;

    // Permanently remove shattered Glass cards from deck
    if (scoreRes.shatteredIds.length > 0) {
      const shSet = new Set(scoreRes.shatteredIds);
      this.deck = this.deck.filter((c) => !shSet.has(c.id));
    }

    this.hand = heldCards;
    this.selectedIds = [];

    let blindCleared = false;
    let runWon = false;
    let gameOver = false;
    let reward = null;

    if (this.roundScore >= this.targetScore) {
      blindCleared = true;
      this.blindsCleared += 1;
      if (this.blindIndex === 2) {
        // Replenish 1 free shop reroll for each new Ante after defeating a Boss Blind
        this.freeRerolls = 1;
      }
      const basePayout = this.blindIndex === 0 ? 4 : this.blindIndex === 1 ? 5 : 6 + (this.boss?.bonusGold || 0);
      const handsBonus = this.handsLeft;
      const interest = Math.min(5, Math.floor(this.gold / 5));
      const goldHeldCount = heldCards.filter((c) => c.enhance === 'gold').length;
      const goldCardBonus = goldHeldCount * 2;
      const oneShot = this.handsPlayedInBlind === 1;
      const oneShotBonus = oneShot ? 2 : 0;
      const totalGold = basePayout + handsBonus + interest + goldCardBonus + oneShotBonus;
      reward = {
        basePayout,
        handsBonus,
        interest,
        goldCardBonus,
        oneShot,
        oneShotBonus,
        totalGold,
      };
      this.gold += totalGold;
      this.lastReward = reward;

      if (!this.endless && this.ante === WIN_ANTE && this.blindIndex === 2) {
        runWon = true;
        this.state = 'victory_run';
      } else {
        this.state = 'victory_blind';
      }
    } else if (this.handsLeft <= 0) {
      gameOver = true;
      this.state = 'gameover';
    } else {
      this._drawUpToHandSize(true);
    }

    return {
      playedCards,
      heldCards,
      scoreRes,
      blindCleared,
      runWon,
      gameOver,
      reward,
    };
  }

  enterShop({ continueEndless = false } = {}) {
    if (this.state !== 'victory_blind' && this.state !== 'victory_run') return false;
    if (this.state === 'victory_run') {
      if (!continueEndless) return false;
      this.endless = true;
    }
    this.state = 'shop';
    this.pendingGlyph = null;
    this.shop.rerollCost = 4;
    this._rollShopStock();
    return true;
  }

  _rollShopStock() {
    const ownedIds = new Set(this.jokers.map((j) => j.id));
    const pickJoker = (excludeIds) => {
      const r = this.rng.next();
      const targetRarity = r < 0.52 ? 'common' : r < 0.82 ? 'uncommon' : 'rare';
      let pool = JOKERS.filter((j) => j.rarity === targetRarity && !ownedIds.has(j.id) && !excludeIds.has(j.id));
      if (pool.length === 0) {
        pool = JOKERS.filter((j) => !ownedIds.has(j.id) && !excludeIds.has(j.id));
      }
      if (pool.length === 0) return null;
      const chosen = this.rng.pick(pool);
      excludeIds.add(chosen.id);
      return { ...chosen, sold: false };
    };

    const usedJ = new Set();
    const jokers = [];
    for (let i = 0; i < 2; i++) {
      const item = pickJoker(usedJ);
      if (item) jokers.push(item);
    }

    const shuffledHands = this.rng.shuffle(HAND_TYPES);
    const scrolls = shuffledHands.slice(0, 2).map((h) => ({
      handId: h.id,
      name: `${h.name}秘谱`,
      cost: 3,
      stepChips: h.stepChips,
      stepMult: h.stepMult,
      sold: false,
    }));

    const shuffledGlyphs = this.rng.shuffle(GLYPH_TYPES);
    const glyphs = shuffledGlyphs.slice(0, 2).map((g) => ({
      ...g,
      sold: false,
    }));

    this.shop.jokers = jokers;
    this.shop.scrolls = scrolls;
    this.shop.glyphs = glyphs;
  }

  getRerollCost() {
    return this.freeRerolls > 0 ? 0 : this.shop.rerollCost;
  }

  rerollShop() {
    if (this.state !== 'shop' || this.pendingGlyph) return false;
    const cost = this.getRerollCost();
    if (this.gold < cost) return false;
    if (this.freeRerolls > 0) {
      this.freeRerolls -= 1;
    } else {
      this.gold -= cost;
      this.shop.rerollCost += 1;
    }
    this._rollShopStock();
    return true;
  }

  buyJoker(shopIdx) {
    if (this.state !== 'shop' || this.pendingGlyph) return false;
    const item = this.shop.jokers[shopIdx];
    if (!item || item.sold) return false;
    if (this.jokers.length >= MAX_JOKERS) return false;
    if (this.gold < item.cost) return false;
    this.gold -= item.cost;
    item.sold = true;
    this.jokers.push({ ...JOKER_MAP[item.id], uid: this.nextUid++ });
    return true;
  }

  buyScroll(shopIdx) {
    if (this.state !== 'shop' || this.pendingGlyph) return false;
    const item = this.shop.scrolls[shopIdx];
    if (!item || item.sold) return false;
    if (this.gold < item.cost) return false;
    this.gold -= item.cost;
    item.sold = true;
    this.handLevels[item.handId] = (this.handLevels[item.handId] || 1) + 1;
    return true;
  }

  openGlyphPicker(shopIdx) {
    if (this.state !== 'shop' || this.pendingGlyph) return null;
    const item = this.shop.glyphs[shopIdx];
    if (!item || item.sold) return null;
    if (this.gold < item.cost) return null;
    const sample = sortHandCards(this.rng.shuffle(this.deck).slice(0, Math.min(6, this.deck.length)), 'rank');
    this.pendingGlyph = {
      shopIdx,
      item,
      sampleCards: sample,
      pickedIds: [],
    };
    return this.pendingGlyph;
  }

  toggleGlyphCard(cardId) {
    if (!this.pendingGlyph) return false;
    const { item, sampleCards, pickedIds } = this.pendingGlyph;
    const idx = pickedIds.indexOf(cardId);
    if (idx >= 0) {
      pickedIds.splice(idx, 1);
      return true;
    }
    if (pickedIds.length >= item.pickCount) return false;
    if (!sampleCards.some((c) => c.id === cardId)) return false;
    pickedIds.push(cardId);
    return true;
  }

  cancelGlyphPicker() {
    this.pendingGlyph = null;
  }

  confirmGlyph() {
    if (!this.pendingGlyph) return false;
    const { item, pickedIds } = this.pendingGlyph;
    if (pickedIds.length === 0) return false;
    if (this.gold < item.cost) return false;
    this.gold -= item.cost;
    item.sold = true;

    for (const id of pickedIds) {
      const card = this.deck.find((c) => c.id === id);
      if (!card) continue;
      if (item.id === 'gild') card.enhance = 'gold';
      else if (item.id === 'vermilion') card.enhance = 'mult';
      else if (item.id === 'glass') card.enhance = 'glass';
      else if (item.id === 'steel') card.enhance = 'steel';
      else if (item.id === 'red_seal') card.seal = true;
      else if (item.id === 'promote') card.rank = card.rank >= 14 ? 14 : card.rank + 1;
      else if (item.suit && SUIT_META[item.suit]) card.suit = item.suit;
    }

    this.pendingGlyph = null;
    return true;
  }

  sellJoker(uid) {
    if (this.state !== 'shop' && this.state !== 'playing') return 0;
    const idx = this.jokers.findIndex((j) => j.uid === uid);
    if (idx < 0) return 0;
    const [removed] = this.jokers.splice(idx, 1);
    const refund = Math.max(2, Math.floor(removed.cost / 2));
    this.gold += refund;
    return refund;
  }

  moveJoker(uid, delta) {
    const idx = this.jokers.findIndex((j) => j.uid === uid);
    if (idx < 0) return false;
    const next = idx + delta;
    if (next < 0 || next >= this.jokers.length) return false;
    const tmp = this.jokers[idx];
    this.jokers[idx] = this.jokers[next];
    this.jokers[next] = tmp;
    return true;
  }

  nextBlind() {
    if (this.state !== 'shop') return false;
    this.pendingGlyph = null;
    this.roundNumber += 1;
    if (this.blindIndex < 2) {
      this.blindIndex += 1;
    } else {
      this.blindIndex = 0;
      this.ante += 1;
    }
    this._startBlind();
    return true;
  }
}
