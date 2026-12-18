/**
 * 《千番金筹 · GOLDHAND》24 种奇印（小丑牌）、牌面铭刻、初始牌盒、首领盲注与逐拍计分管线
 * 零 DOM 依赖，返回精确的 steps[] 动画事件供前端播放高爽感连爆演出。
 */
import { cardBaseChips, evaluateHand, getHandStats } from './hands.js';

export const MAX_JOKERS = 5;

const GOLDEN_SEQ_RANKS = new Set([14, 2, 3, 5, 8]);

export function getFurnaceMultiplier(blindsCleared = 0) {
  const cleared = Math.max(0, Math.floor(Number(blindsCleared) || 0));
  return Number((1.35 + cleared * 0.35).toFixed(2));
}

export function getEffectiveJokerId(jokers, index) {
  const j = jokers[index];
  if (!j) return null;
  if (j.id !== 'mirror_seal') return j.id;
  const right = jokers[index + 1];
  if (!right || right.id === 'mirror_seal') return null;
  return right.id;
}

export const ENHANCEMENTS = Object.freeze({
  gold: Object.freeze({ id: 'gold', name: '鎏金', tag: '金', desc: '计分 +30 筹码；过关时留在手牌额外 +2 金币' }),
  mult: Object.freeze({ id: 'mult', name: '朱砂', tag: '倍', desc: '计分 +6 倍率' }),
  glass: Object.freeze({ id: 'glass', name: '琉璃', tag: '×2', desc: '计分 ×2 倍率（25% 概率在计分后碎裂）' }),
  steel: Object.freeze({ id: 'steel', name: '玄铁', tag: '铁', desc: '留在手牌不出时，每张提供 ×1.5 倍率' }),
});

export const STARTER_DECKS = Object.freeze([
  Object.freeze({
    id: 'imperial',
    name: '赤金牌盒',
    summary: '4 出牌 · 3 换牌 · 开局 6 金币',
    hands: 4,
    discards: 3,
    gold: 6,
    handSize: 8,
    starterJoker: false,
  }),
  Object.freeze({
    id: 'tactician',
    name: '千手牌盒',
    summary: '5 出牌 · 2 换牌 · 更高过关余手赏金',
    hands: 5,
    discards: 2,
    gold: 4,
    handSize: 8,
    starterJoker: false,
  }),
  Object.freeze({
    id: 'gambler',
    name: '豪赌牌盒',
    summary: '4 出牌 · 4 换牌 · 开局自带 1 枚奇印',
    hands: 4,
    discards: 4,
    gold: 4,
    handSize: 8,
    starterJoker: true,
  }),
]);

export const JOKERS = Object.freeze([
  Object.freeze({ id: 'ink_master', seal: '墨', name: '墨宝', rarity: 'common', cost: 4, desc: '任意出牌固定 +4 倍率。' }),
  Object.freeze({ id: 'twin_knot', seal: '对', name: '连对', rarity: 'common', cost: 4, desc: '出牌包含「对子」时 +8 倍率。' }),
  Object.freeze({ id: 'triad', seal: '三', name: '三元', rarity: 'common', cost: 5, desc: '出牌包含「三条」时 +12 倍率。' }),
  Object.freeze({ id: 'dragon_run', seal: '龙', name: '长龙', rarity: 'common', cost: 5, desc: '出牌包含「顺子」时 +14 倍率。' }),
  Object.freeze({ id: 'pure_suit', seal: '清', name: '清一色', rarity: 'common', cost: 5, desc: '出牌包含「同花」时 +12 倍率。' }),
  Object.freeze({ id: 'heart_seal', seal: '♥', name: '朱砂印', rarity: 'common', cost: 5, desc: '每计分 1 张 ♥ 红桃，+4 倍率。' }),
  Object.freeze({ id: 'diamond_seal', seal: '♦', name: '琥珀印', rarity: 'common', cost: 5, desc: '每计分 1 张 ♦ 方片，+35 筹码。' }),
  Object.freeze({ id: 'club_seal', seal: '♣', name: '翡翠印', rarity: 'common', cost: 5, desc: '每计分 1 张 ♣ 梅花，+4 倍率。' }),
  Object.freeze({ id: 'spade_seal', seal: '♠', name: '玄墨印', rarity: 'common', cost: 5, desc: '每计分 1 张 ♠ 黑桃，+35 筹码。' }),
  Object.freeze({ id: 'even_tide', seal: '偶', name: '偶数狂', rarity: 'common', cost: 4, desc: '每计分 1 张偶数牌（2/4/6/8/10），+4 倍率。' }),
  Object.freeze({ id: 'odd_blade', seal: '奇', name: '奇数狂', rarity: 'common', cost: 4, desc: '每计分 1 张奇数牌（A/3/5/7/9），+35 筹码。' }),
  Object.freeze({ id: 'royal_court', seal: '王', name: '人头王', rarity: 'uncommon', cost: 6, desc: '每计分 1 张 J / Q / K，+5 倍率。' }),
  Object.freeze({ id: 'golden_seq', seal: '斐', name: '黄金数列', rarity: 'uncommon', cost: 6, desc: '每计分 1 张 A / 2 / 3 / 5 / 8，+8 倍率。' }),
  Object.freeze({ id: 'last_stand', seal: '孤', name: '残手孤注', rarity: 'uncommon', cost: 6, desc: '本关最后 1 次出牌时，总倍率 ×3！' }),
  Object.freeze({ id: 'minimalist', seal: '精', name: '精兵', rarity: 'uncommon', cost: 6, desc: '本次仅打出 ≤ 3 张牌时，+16 倍率。' }),
  Object.freeze({ id: 'minimal_fan', seal: '扇', name: '清流折扇', rarity: 'uncommon', cost: 6, desc: '本次仅打出 ≤ 3 张牌时，+65 筹码与 +6 倍率。' }),
  Object.freeze({ id: 'court_guard', seal: '徽', name: '宫廷徽记', rarity: 'uncommon', cost: 7, desc: '留在手牌未打出的每张 J / Q / K，提供 ×1.35 倍率。' }),
  Object.freeze({ id: 'abacus', seal: '算', name: '金算盘', rarity: 'uncommon', cost: 6, desc: '每剩余 1 次「换牌」，+45 筹码。' }),
  Object.freeze({ id: 'echo_seal', seal: '重', name: '重印宗师', rarity: 'rare', cost: 8, desc: '所有计分牌额外重触发 1 次！' }),
  Object.freeze({ id: 'star_echo', seal: '穹', name: '星穹回响', rarity: 'rare', cost: 8, desc: '每次出牌的首张计分牌额外重触发 1 次（含筹码与铭刻）。' }),
  Object.freeze({ id: 'gold_fortune', seal: '财', name: '千番财印', rarity: 'rare', cost: 8, desc: '每持有 5 金币，额外获得 ×0.25 倍率（基础 ×1）。' }),
  Object.freeze({ id: 'furnace_core', seal: '熔', name: '熔炉蓄能', rarity: 'rare', cost: 8, desc: '从 ×1.35 起步，本局每通过 1 个盲注永久 +0.35× 倍率！' }),
  Object.freeze({ id: 'sky_limit', seal: '天', name: '青天井', rarity: 'rare', cost: 9, desc: '打出顺子、同花、葫芦、四条或同花顺时，×2.5 倍率！' }),
  Object.freeze({ id: 'mirror_seal', seal: '镜', name: '镜像印章', rarity: 'rare', cost: 9, desc: '自动复制紧邻右侧奇印的计分效果（右侧无奇印或同为镜像时不触发）。' }),
]);

export const JOKER_MAP = Object.freeze(
  Object.fromEntries(JOKERS.map((j) => [j.id, j]))
);

export const BOSS_BLINDS = Object.freeze([
  Object.freeze({ id: 'iron_wall', name: '铁壁盲注', desc: '目标分提高 30%，击败额外赏 4 金币。', multTarget: 1.3, bonusGold: 4 }),
  Object.freeze({ id: 'three_hands', name: '三手决胜', desc: '本关仅限 3 次出牌，额外获 1 次换牌。', multTarget: 1.0, bonusGold: 3 }),
  Object.freeze({ id: 'seal_hearts', name: '封禁红桃', desc: '♥ 红桃本关不计牌面筹码与加分（仍可凑牌型）。', debuffSuit: 'hearts', multTarget: 1.0, bonusGold: 3 }),
  Object.freeze({ id: 'seal_spades', name: '封禁黑桃', desc: '♠ 黑桃本关不计牌面筹码与加分（仍可凑牌型）。', debuffSuit: 'spades', multTarget: 1.0, bonusGold: 3 }),
  Object.freeze({ id: 'exact_five', name: '五张必出', desc: '本关每次必须恰好打出 5 张牌。', exactFive: true, multTarget: 1.0, bonusGold: 3 }),
  Object.freeze({ id: 'blind_draw', name: '玄幕暗抽', desc: '每次抽牌首张背面朝上，可凭位置推算或换掉。', blindFirst: true, multTarget: 1.0, bonusGold: 3 }),
  Object.freeze({ id: 'grand_finale', name: '千番终局', desc: '第 8 关终极首领！一举击破即刻加冕。', multTarget: 1.25, bonusGold: 8 }),
]);

export const BOSS_MAP = Object.freeze(
  Object.fromEntries(BOSS_BLINDS.map((b) => [b.id, b]))
);

export const ANTE_BASE_TARGETS = Object.freeze([
  300,    // Ante 1
  800,    // Ante 2
  2000,   // Ante 3
  5000,   // Ante 4
  11000,  // Ante 5
  20000,  // Ante 6
  35000,  // Ante 7
  55000,  // Ante 8
]);

export function computeBlindTarget(ante, blindIndex, bossDef = null) {
  let base;
  if (ante <= ANTE_BASE_TARGETS.length) {
    base = ANTE_BASE_TARGETS[ante - 1];
  } else {
    base = Math.round(ANTE_BASE_TARGETS[ANTE_BASE_TARGETS.length - 1] * Math.pow(1.75, ante - ANTE_BASE_TARGETS.length));
  }
  const blindMult = blindIndex === 0 ? 1 : blindIndex === 1 ? 1.5 : 2;
  const bossMult = blindIndex === 2 && bossDef ? bossDef.multTarget || 1 : 1;
  return Math.round((base * blindMult * bossMult) / 50) * 50;
}

/**
 * Pure deterministic scoring pipeline.
 * Produces final score, shattered glass card IDs, and an ordered `steps[]` list for cascading animations.
 */
export function resolveHandScore({
  playedCards,
  heldCards = [],
  jokers = [],
  handLevels = {},
  handsLeftAfterPlay = 0,
  discardsLeft = 0,
  gold = 0,
  blindsCleared = 0,
  boss = null,
  rng = Math.random,
  preview = false,
}) {
  const evalRes = evaluateHand(playedCards);
  const stats = getHandStats(evalRes.id, handLevels[evalRes.id] || 1);
  let chips = stats.chips;
  let mult = stats.mult;
  const steps = [
    {
      kind: 'base',
      handId: evalRes.id,
      handName: stats.name,
      level: stats.level,
      chips,
      mult,
      label: `${stats.name} Lv.${stats.level}`,
    },
  ];

  const debuffSuit = boss?.debuffSuit || null;
  const shatteredIds = [];

  // 1. Score each participating card (with retriggers & per-card jokers)
  for (let cardIdx = 0; cardIdx < evalRes.scoringCards.length; cardIdx++) {
    const card = evalRes.scoringCards[cardIdx];
    const isDebuffed = debuffSuit && card.suit === debuffSuit;

    const retriggerSources = [];
    if (card.seal) {
      retriggerSources.push({ label: '重触发!', jokerUid: null, jokerId: null });
    }
    for (let idx = 0; idx < jokers.length; idx++) {
      const effId = getEffectiveJokerId(jokers, idx);
      const j = jokers[idx];
      const isMirror = j.id === 'mirror_seal';
      if (effId === 'echo_seal') {
        retriggerSources.push({
          label: isMirror ? '镜像重触发!' : '重触发!',
          jokerUid: j.uid,
          jokerId: j.id,
          ...(isMirror ? { copiedJokerId: effId } : {}),
        });
      } else if (effId === 'star_echo' && cardIdx === 0) {
        retriggerSources.push({
          label: isMirror ? '镜像回响!' : '星穹回响!',
          jokerUid: j.uid,
          jokerId: j.id,
          ...(isMirror ? { copiedJokerId: effId } : {}),
        });
      }
    }

    const triggers = 1 + retriggerSources.length;

    for (let rep = 0; rep < triggers; rep++) {
      if (isDebuffed) {
        if (rep === 0) {
          steps.push({ kind: 'card_debuff', cardId: card.id, label: '被封禁', chips, mult });
        }
        continue;
      }

      if (rep > 0) {
        const src = retriggerSources[rep - 1];
        steps.push({
          kind: 'retrigger',
          cardId: card.id,
          ...(src.jokerUid ? { jokerUid: src.jokerUid, jokerId: src.jokerId } : {}),
          ...(src.copiedJokerId ? { copiedJokerId: src.copiedJokerId } : {}),
          label: src.label,
          chips,
          mult,
        });
      }

      const baseC = cardBaseChips(card.rank) + (card.bonusChips || 0) + (card.enhance === 'gold' ? 30 : 0);
      chips += baseC;
      let deltaMult = 0;
      let mulMult = 1;
      if (card.enhance === 'mult') {
        mult += 6;
        deltaMult = 6;
      } else if (card.enhance === 'glass') {
        mult = Number((mult * 2).toFixed(2));
        mulMult = 2;
      }

      steps.push({
        kind: 'card',
        cardId: card.id,
        addChips: baseC,
        addMult: deltaMult,
        xMult: mulMult,
        chips,
        mult,
        label: mulMult > 1 ? `+${baseC} · ×${mulMult}` : deltaMult > 0 ? `+${baseC} · +${deltaMult}倍` : `+${baseC}`,
      });

      // On-scored card jokers (left to right, supporting mirror_seal copying right neighbor)
      for (let idx = 0; idx < jokers.length; idx++) {
        const j = jokers[idx];
        const effId = getEffectiveJokerId(jokers, idx);
        if (!effId) continue;
        const isMirror = j.id === 'mirror_seal';
        const meta = isMirror ? { jokerUid: j.uid, jokerId: j.id, copiedJokerId: effId, cardId: card.id } : { jokerUid: j.uid, jokerId: j.id, cardId: card.id };
        const prefix = isMirror ? '镜 ' : '';

        if (effId === 'heart_seal' && card.suit === 'hearts') {
          mult += 4;
          steps.push({ kind: 'joker', ...meta, addMult: 4, chips, mult, label: `${prefix}+4 倍` });
        } else if (effId === 'diamond_seal' && card.suit === 'diamonds') {
          chips += 35;
          steps.push({ kind: 'joker', ...meta, addChips: 35, chips, mult, label: `${prefix}+35 筹` });
        } else if (effId === 'club_seal' && card.suit === 'clubs') {
          mult += 4;
          steps.push({ kind: 'joker', ...meta, addMult: 4, chips, mult, label: `${prefix}+4 倍` });
        } else if (effId === 'spade_seal' && card.suit === 'spades') {
          chips += 35;
          steps.push({ kind: 'joker', ...meta, addChips: 35, chips, mult, label: `${prefix}+35 筹` });
        } else if (effId === 'even_tide' && card.rank <= 10 && card.rank % 2 === 0) {
          mult += 4;
          steps.push({ kind: 'joker', ...meta, addMult: 4, chips, mult, label: `${prefix}+4 倍` });
        } else if (effId === 'odd_blade' && (card.rank === 14 || (card.rank <= 9 && card.rank % 2 === 1))) {
          chips += 35;
          steps.push({ kind: 'joker', ...meta, addChips: 35, chips, mult, label: `${prefix}+35 筹` });
        } else if (effId === 'royal_court' && card.rank >= 11 && card.rank <= 13) {
          mult += 5;
          steps.push({ kind: 'joker', ...meta, addMult: 5, chips, mult, label: `${prefix}+5 倍` });
        } else if (effId === 'golden_seq' && GOLDEN_SEQ_RANKS.has(card.rank)) {
          mult += 8;
          steps.push({ kind: 'joker', ...meta, addMult: 8, chips, mult, label: `${prefix}+8 倍` });
        }
      }
    }

    if (!preview && !isDebuffed && card.enhance === 'glass') {
      const roll = typeof rng === 'function' ? rng() : Math.random();
      if (roll < 0.25) {
        shatteredIds.push(card.id);
        steps.push({ kind: 'shatter', cardId: card.id, label: '琉璃碎裂!', chips, mult });
      }
    }
  }

  // 2. Held-in-hand effects: Steel cards (玄铁 ×1.5) & Court Guard (宫廷徽记 ×1.35 per held J/Q/K)
  for (const hc of heldCards) {
    if (debuffSuit && hc.suit === debuffSuit) continue;
    if (hc.enhance === 'steel') {
      mult = Number((mult * 1.5).toFixed(2));
      steps.push({ kind: 'held_steel', cardId: hc.id, xMult: 1.5, chips, mult, label: '玄铁 ×1.5' });
    }
    if (hc.rank >= 11 && hc.rank <= 13) {
      for (let idx = 0; idx < jokers.length; idx++) {
        const effId = getEffectiveJokerId(jokers, idx);
        if (effId === 'court_guard') {
          const j = jokers[idx];
          const isMirror = j.id === 'mirror_seal';
          mult = Number((mult * 1.35).toFixed(2));
          steps.push({
            kind: 'joker',
            jokerUid: j.uid,
            jokerId: j.id,
            ...(isMirror ? { copiedJokerId: effId } : {}),
            cardId: hc.id,
            held: true,
            xMult: 1.35,
            chips,
            mult,
            label: isMirror ? '镜 ×1.35' : '×1.35 倍!',
          });
        }
      }
    }
  }

  // 3. Independent & Multiplicative Jokers (left to right in tray!)
  const bigHands = new Set(['straight', 'flush', 'full_house', 'four_kind', 'straight_flush']);
  for (let idx = 0; idx < jokers.length; idx++) {
    const j = jokers[idx];
    const effId = getEffectiveJokerId(jokers, idx);
    if (!effId) continue;
    const isMirror = j.id === 'mirror_seal';
    const meta = isMirror ? { jokerUid: j.uid, jokerId: j.id, copiedJokerId: effId } : { jokerUid: j.uid, jokerId: j.id };
    const prefix = isMirror ? '镜 ' : '';

    if (effId === 'ink_master') {
      mult += 4;
      steps.push({ kind: 'joker', ...meta, addMult: 4, chips, mult, label: `${prefix}+4 倍` });
    } else if (effId === 'twin_knot' && evalRes.contains.has('pair')) {
      mult += 8;
      steps.push({ kind: 'joker', ...meta, addMult: 8, chips, mult, label: `${prefix}+8 倍` });
    } else if (effId === 'triad' && evalRes.contains.has('three_kind')) {
      mult += 12;
      steps.push({ kind: 'joker', ...meta, addMult: 12, chips, mult, label: `${prefix}+12 倍` });
    } else if (effId === 'dragon_run' && evalRes.contains.has('straight')) {
      mult += 14;
      steps.push({ kind: 'joker', ...meta, addMult: 14, chips, mult, label: `${prefix}+14 倍` });
    } else if (effId === 'pure_suit' && evalRes.contains.has('flush')) {
      mult += 12;
      steps.push({ kind: 'joker', ...meta, addMult: 12, chips, mult, label: `${prefix}+12 倍` });
    } else if (effId === 'minimalist' && playedCards.length <= 3) {
      mult += 16;
      steps.push({ kind: 'joker', ...meta, addMult: 16, chips, mult, label: `${prefix}+16 倍` });
    } else if (effId === 'minimal_fan' && playedCards.length <= 3) {
      chips += 65;
      mult += 6;
      steps.push({ kind: 'joker', ...meta, addChips: 65, addMult: 6, chips, mult, label: `${prefix}+65筹 +6倍` });
    } else if (effId === 'abacus' && discardsLeft > 0) {
      const add = discardsLeft * 45;
      chips += add;
      steps.push({ kind: 'joker', ...meta, addChips: add, chips, mult, label: `${prefix}+${add} 筹` });
    } else if (effId === 'last_stand' && handsLeftAfterPlay === 0) {
      mult = Number((mult * 3).toFixed(2));
      steps.push({ kind: 'joker', ...meta, xMult: 3, chips, mult, label: `${prefix}×3 倍!` });
    } else if (effId === 'gold_fortune') {
      const x = Number((1 + Math.floor(Math.max(0, gold) / 5) * 0.25).toFixed(2));
      if (x > 1) {
        mult = Number((mult * x).toFixed(2));
        steps.push({ kind: 'joker', ...meta, xMult: x, chips, mult, label: `${prefix}×${x} 倍!` });
      }
    } else if (effId === 'furnace_core') {
      const fx = getFurnaceMultiplier(blindsCleared);
      mult = Number((mult * fx).toFixed(2));
      steps.push({ kind: 'joker', ...meta, xMult: fx, chips, mult, label: `${prefix}×${fx} 倍!` });
    } else if (effId === 'sky_limit' && bigHands.has(evalRes.id)) {
      mult = Number((mult * 2.5).toFixed(2));
      steps.push({ kind: 'joker', ...meta, xMult: 2.5, chips, mult, label: `${prefix}×2.5 倍!` });
    }
  }

  const finalScore = Math.round(chips * mult);
  steps.push({ kind: 'total', chips, mult, total: finalScore });

  return {
    handId: evalRes.id,
    handName: stats.name,
    level: stats.level,
    scoringIds: evalRes.scoringIds,
    chips,
    mult,
    total: finalScore,
    shatteredIds,
    steps,
  };
}
