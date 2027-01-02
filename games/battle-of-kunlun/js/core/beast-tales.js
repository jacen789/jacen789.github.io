import { BEAST_ARTS } from './beast-arts.js';

// Mythology informs the characters. Skills and the contest at Kunlun are original.
export const BEAST_TALES = Object.freeze({
  ...Object.fromEntries(BEAST_ARTS.map(b => [b.skill, b.tale])),
  frenzy: ['西山经', '女床山有五彩神鸟，见则天下安宁。'],
  sniper: ['南山经', '鹿吴山水中有兽，形似雕，头上有角，啼声如婴儿，能食人。'],
  shield: ['南山经', '杻阳山的旋龟，龟身、鸟首、蛇尾。'],
  ghost: ['西山经', '章莪山有兽如赤豹，五尾一角。'],
  frost: ['大荒北经', '应龙曾为黄帝蓄水，迎战蚩尤。'],
  blaze: ['西山经', '青羽白喙，独脚如鹤，出现时有火。'],
  pulse: ['大荒东经', '流波山有独足兽，声如雷霆。'],
  decoy: ['南山经', '青丘有狐，生有九尾，声如婴儿，能食人。'],
  barrage: ['西山经', '鱼身鸟翼，在夜里振翅飞行。'],
  greed: ['南山经', '白首赤尾，身如马，鸣声像歌谣。'],
});
