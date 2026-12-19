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
