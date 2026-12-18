/**
 * 骰刃地牢 · DICEFORGE — 核心数值与静态档案
 * 纯静态 ES Module，零外部依赖，支持浏览器与 Node 直接导入。
 */

export const STORAGE_KEY = 'dice_forge_v1';
export const MAX_ACTIVE_SKILLS = 6;

export const ACT_NAMES = {
  1: '第 1 幕 · 锈铁矿坑',
  2: '第 2 幕 · 熔岩回廊',
  3: '第 3 幕 · 黑曜圣殿',
};

export const SLOT_RULES = {
  any: { id: 'any', label: '任意', hint: '可放入任意点数骰子 (1–6)' },
  even: { id: 'even', label: '偶数', hint: '仅限偶数点数 (2 / 4 / 6)' },
  odd: { id: 'odd', label: '奇数', hint: '仅限奇数点数 (1 / 3 / 5)' },
  max3: { id: 'max3', label: '≤3', hint: '仅限小点骰子 (1 / 2 / 3)' },
  min4: { id: 'min4', label: '≥4', hint: '仅限大点骰子 (4 / 5 / 6)' },
  countdown: { id: 'countdown', label: '倒计时', hint: '任意骰子削减倒计时，归零即刻爆发' },
};

export const HEROES = [
  {
    id: 'ironclad',
    name: '铁壁剑士',
    enName: 'IRONCLAD',
    role: '熔炉盾卫 · 重击蓄力',
    accent: '#e2a84b',
    badge: '稳健攻守',
    maxHp: 48,
    baseDice: 3,
    maxDice: 5,
    starterSkills: ['heavy_slash', 'iron_bulwark', 'forge_reroll', 'charge_cleave'],
    limitBreak: {
      id: 'unyielding_aegis',
      name: '不屈圣盾',
      shortDesc: '+14 护甲 · 额外 2 颗 6 点骰',
      desc: '立即获得 14 点护甲，并额外掷出 2 颗 6 点黄金骰！',
      maxCharge: 100,
    },
    flavor: '以高护甲稳扎稳打，用大点骰与倒计时劈砍砸碎一切防线。',
  },
  {
    id: 'starflame',
    name: '星焰魔导',
    enName: 'STARFLAME',
    role: '星火秘术 · 倍增灼烧',
    accent: '#38bdf8',
    badge: '爆发法术',
    maxHp: 40,
    baseDice: 4,
    maxDice: 6,
    starterSkills: ['starflame_burn', 'amp_rune', 'frost_barrier', 'mana_split'],
    limitBreak: {
      id: 'arcane_nova',
      name: '奥术新星',
      shortDesc: '18 伤害 · 施加 3 层灼烧',
      desc: '引爆星焰新星，立即造成 18 点伤害并施加 3 层灼烧！',
      maxCharge: 100,
    },
    flavor: '拆分与倍增骰面点数，叠满炽热灼烧与冰霜控场瞬间清场。',
  },
  {
    id: 'shadowstep',
    name: '影袭猎手',
    enName: 'SHADOWSTEP',
    role: '千刃游侠 · 连击叠毒',
    accent: '#2dd4bf',
    badge: '连击剧毒',
    maxHp: 42,
    baseDice: 4,
    maxDice: 6,
    starterSkills: ['chain_dagger', 'venom_coat', 'evade_cloak', 'rigged_pip'],
    limitBreak: {
      id: 'thousand_blades',
      name: '影刃千袭',
      shortDesc: '生成 3 颗 3 点幸运骰 · +4 护甲',
      desc: '化影疾袭，额外生成 3 颗 3 点幸运骰并获得 4 点护甲！',
      maxCharge: 100,
    },
    flavor: '擅长驾驭小点骰发动无限连击，配合老千改点与剧毒瓦解强敌。',
  },
];

export const HERO_MAP = Object.fromEntries(HEROES.map((h) => [h.id, h]));

/**
 * 20 张可锻造升级 (+) 技能卡池
 * 每张技能均含 base（初始版）与 upgraded（黄金锻造 + 版）数值。
 */
export const SKILLS = {
  // === 铁壁剑士初始战技 ===
  heavy_slash: {
    id: 'heavy_slash',
    name: '重斩',
    category: 'attack',
    icon: '⚔',
    pool: 'ironclad',
    base: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      bonusDmg: 2,
      desc: '造成 [点数 + 2] 点伤害。',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      bonusDmg: 5,
      desc: '造成 [点数 + 5] 点伤害。',
    },
  },
  iron_bulwark: {
    id: 'iron_bulwark',
    name: '铁壁护盾',
    category: 'defense',
    icon: '🛡',
    pool: 'ironclad',
    base: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      bonusArmor: 2,
      desc: '获得 [点数 + 2] 点护甲。',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      bonusArmor: 5,
      desc: '获得 [点数 + 5] 点护甲。',
    },
  },
  forge_reroll: {
    id: 'forge_reroll',
    name: '熔炉重投',
    category: 'utility',
    icon: '🎲',
    pool: 'ironclad',
    base: {
      slotRule: 'any',
      maxUses: 2,
      reusable: false,
      minResult: 2,
      pipBoost: 1,
      extraArmor: 1,
      desc: '重投该骰并点数 +1（上限 6），额外 +1 护甲（每回合 2 次）。',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 3,
      reusable: false,
      minResult: 4,
      pipBoost: 1,
      extraArmor: 2,
      desc: '重投该骰且保底 4 点，额外 +2 护甲（每回合 3 次）。',
    },
  },
  charge_cleave: {
    id: 'charge_cleave',
    name: '蓄力劈砍',
    category: 'attack',
    icon: '🪓',
    pool: 'ironclad',
    base: {
      slotRule: 'countdown',
      countdown: 10,
      maxUses: 99,
      reusable: true,
      burstDmg: 18,
      desc: '倒计时 10：归零时猛劈造成 18 点伤害（可跨回合蓄力）。',
    },
    upgraded: {
      slotRule: 'countdown',
      countdown: 8,
      maxUses: 99,
      reusable: true,
      burstDmg: 24,
      desc: '倒计时 8：归零时猛劈造成 24 点伤害（可跨回合蓄力）。',
    },
  },

  // === 星焰魔导初始战技 ===
  starflame_burn: {
    id: 'starflame_burn',
    name: '星焰灼烧',
    category: 'magic',
    icon: '🔥',
    pool: 'starflame',
    base: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      bonusDmg: 0,
      burn: 2,
      desc: '造成 [点数] 伤害，并施加 2 层灼烧。',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      bonusDmg: 2,
      burn: 3,
      desc: '造成 [点数 + 2] 伤害，并施加 3 层灼烧。',
    },
  },
  amp_rune: {
    id: 'amp_rune',
    name: '倍增符文',
    category: 'utility',
    icon: '✦',
    pool: 'starflame',
    base: {
      slotRule: 'even',
      maxUses: 1,
      reusable: false,
      multiplier: 2,
      refundPip: 0,
      desc: '放入偶数骰，使本回合下一张技能效果 ×2！',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      multiplier: 2,
      refundPip: 2,
      desc: '任意点数可用！下张技能效果 ×2，并返还 1 颗 2 点骰。',
    },
  },
  frost_barrier: {
    id: 'frost_barrier',
    name: '寒霜护壁',
    category: 'defense',
    icon: '❄',
    pool: 'starflame',
    base: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      bonusArmor: 1,
      frost: 1,
      desc: '获得 [点数 + 1] 护甲，施加 1 层冰霜（敌伤 -30%）。',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      bonusArmor: 4,
      frost: 2,
      desc: '获得 [点数 + 4] 护甲，施加 2 层冰霜（敌伤 -30%）。',
    },
  },
  mana_split: {
    id: 'mana_split',
    name: '魔力分裂',
    category: 'utility',
    icon: '❖',
    pool: 'starflame',
    base: {
      slotRule: 'min4',
      maxUses: 1,
      reusable: false,
      bonusPip: 0,
      desc: '将 1 颗 ≥4 的骰子拆分为两颗小骰（如 5→3+2，6→3+3）。',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 2,
      reusable: false,
      bonusPip: 1,
      desc: '任意骰子拆分为两颗骰子且总点数 +1（每回合 2 次）。',
    },
  },

  // === 影袭猎手初始战技 ===
  chain_dagger: {
    id: 'chain_dagger',
    name: '连环短刃',
    category: 'attack',
    icon: '🗡',
    pool: 'shadowstep',
    base: {
      slotRule: 'max3',
      maxUses: 99,
      reusable: true,
      bonusDmg: 2,
      desc: '仅限 ≤3：造成 [点数 + 2] 伤害，本回合可无限次连击！',
    },
    upgraded: {
      slotRule: 'max3',
      maxUses: 99,
      reusable: true,
      bonusDmg: 4,
      desc: '仅限 ≤3：造成 [点数 + 4] 伤害，本回合可无限次连击！',
    },
  },
  venom_coat: {
    id: 'venom_coat',
    name: '剧毒涂刃',
    category: 'magic',
    icon: '☠',
    pool: 'shadowstep',
    base: {
      slotRule: 'odd',
      maxUses: 1,
      reusable: false,
      bonusDmg: 0,
      poison: 3,
      desc: '放入奇数骰：造成 [点数] 伤害，施加 3 层永续剧毒。',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      bonusDmg: 2,
      poison: 4,
      desc: '任意点数可用：造成 [点数 + 2] 伤害，施加 4 层永续剧毒。',
    },
  },
  evade_cloak: {
    id: 'evade_cloak',
    name: '闪避斗篷',
    category: 'defense',
    icon: '🧥',
    pool: 'shadowstep',
    base: {
      slotRule: 'max3',
      maxUses: 1,
      reusable: false,
      bonusArmor: 4,
      frost: 0,
      desc: '放入 ≤3 骰子：敏捷闪避，获得 [点数 + 4] 护甲。',
    },
    upgraded: {
      slotRule: 'max3',
      maxUses: 1,
      reusable: false,
      bonusArmor: 7,
      frost: 1,
      desc: '放入 ≤3 骰子：获得 [点数 + 7] 护甲并施加 1 层冰霜。',
    },
  },
  rigged_pip: {
    id: 'rigged_pip',
    name: '老千改点',
    category: 'utility',
    icon: '⚙',
    pool: 'shadowstep',
    base: {
      slotRule: 'any',
      maxUses: 2,
      reusable: false,
      pipDelta: 1,
      extraDmgAt6: 4,
      desc: '将该骰点数 +1（若已为 6 点则额外造成 4 伤害，每回合 2 次）。',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 3,
      reusable: false,
      pipDelta: 2,
      extraDmgAt6: 6,
      desc: '将该骰点数 +2（上限 6；6 点改点造成 6 伤害，每回合 3 次）。',
    },
  },

  // === 战利品通用 / 高阶卡池 (8 张 → 总计 20 张) ===
  meteor_forge: {
    id: 'meteor_forge',
    name: '陨星锻炉',
    category: 'magic',
    icon: '☄',
    pool: 'all',
    base: {
      slotRule: 'countdown',
      countdown: 12,
      maxUses: 99,
      reusable: true,
      burstDmg: 22,
      burstBurn: 3,
      desc: '倒计时 12：归零时轰落陨星，造成 22 伤害并施加 3 层灼烧！',
    },
    upgraded: {
      slotRule: 'countdown',
      countdown: 10,
      maxUses: 99,
      reusable: true,
      burstDmg: 28,
      burstBurn: 4,
      desc: '倒计时 10：归零时轰落陨星，造成 28 伤害并施加 4 层灼烧！',
    },
  },
  shield_slam: {
    id: 'shield_slam',
    name: '盾牌猛击',
    category: 'attack',
    icon: '🔰',
    pool: 'all',
    base: {
      slotRule: 'min4',
      maxUses: 1,
      reusable: false,
      bonusDmg: 0,
      desc: '仅限 ≥4：造成 [当前护甲 + 点数] 点重击伤害。',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      bonusDmg: 3,
      desc: '任意点数可用：造成 [当前护甲 + 点数 + 3] 点重击伤害。',
    },
  },
  twin_fang: {
    id: 'twin_fang',
    name: '双刃突刺',
    category: 'attack',
    icon: '⚡',
    pool: 'all',
    base: {
      slotRule: 'even',
      maxUses: 1,
      reusable: false,
      hits: 2,
      perHitBonus: 0,
      desc: '放入偶数骰：连续突刺 2 次，每次造成 [点数] 伤害。',
    },
    upgraded: {
      slotRule: 'even',
      maxUses: 1,
      reusable: false,
      hits: 2,
      perHitBonus: 2,
      desc: '放入偶数骰：连续突刺 2 次，每次造成 [点数 + 2] 伤害。',
    },
  },
  ember_surge: {
    id: 'ember_surge',
    name: '余烬引爆',
    category: 'magic',
    icon: '💥',
    pool: 'all',
    base: {
      slotRule: 'odd',
      maxUses: 1,
      reusable: false,
      burnRatio: 2,
      desc: '放入奇数骰：造成 [点数 + 敌人灼烧层数×2] 点烈焰伤害。',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      burnRatio: 3,
      desc: '任意点数可用：造成 [点数 + 敌人灼烧层数×3] 点烈焰伤害。',
    },
  },
  toxic_catalyst: {
    id: 'toxic_catalyst',
    name: '蚀毒触媒',
    category: 'magic',
    icon: '🧪',
    pool: 'all',
    base: {
      slotRule: 'min4',
      maxUses: 1,
      reusable: false,
      minAdd: 3,
      triggerNow: false,
      desc: '放入 ≥4 骰子：使敌人剧毒层数翻倍（至少追加 3 层）。',
    },
    upgraded: {
      slotRule: 'min4',
      maxUses: 1,
      reusable: false,
      minAdd: 4,
      triggerNow: true,
      desc: '放入 ≥4 骰子：剧毒翻倍（至少 +4）并立即爆发一次毒伤！',
    },
  },
  titan_bastion: {
    id: 'titan_bastion',
    name: '泰坦壁垒',
    category: 'defense',
    icon: '🏰',
    pool: 'all',
    base: {
      slotRule: 'even',
      maxUses: 1,
      reusable: false,
      armorScale: 2,
      bonusArmor: 0,
      desc: '放入偶数骰：构筑壁垒，获得 [点数 × 2] 护甲。',
    },
    upgraded: {
      slotRule: 'any',
      maxUses: 1,
      reusable: false,
      armorScale: 2,
      bonusArmor: 2,
      desc: '任意点数可用：获得 [点数 × 2 + 2] 护甲。',
    },
  },
  blood_siphon: {
    id: 'blood_siphon',
    name: '熔心汲取',
    category: 'attack',
    icon: '❤',
    pool: 'all',
    base: {
      slotRule: 'odd',
      maxUses: 1,
      reusable: false,
      bonusDmg: 2,
      heal: 3,
      desc: '放入奇数骰：造成 [点数 + 2] 伤害，并回复 3 点生命。',
    },
    upgraded: {
      slotRule: 'odd',
      maxUses: 1,
      reusable: false,
      bonusDmg: 4,
      heal: 5,
      desc: '放入奇数骰：造成 [点数 + 4] 伤害，并回复 5 点生命。',
    },
  },
  lucky_anvil: {
    id: 'lucky_anvil',
    name: '铸运铁砧',
    category: 'utility',
    icon: '⚒',
    pool: 'all',
    base: {
      slotRule: 'max3',
      maxUses: 1,
      reusable: false,
      forgePip: 6,
      bonusArmor: 0,
      desc: '放入 ≤3 骰子：重铸为 1 颗 6 点黄金骰！',
    },
    upgraded: {
      slotRule: 'max3',
      maxUses: 1,
      reusable: false,
      forgePip: 6,
      bonusArmor: 4,
      desc: '放入 ≤3 骰子：重铸为 1 颗 6 点黄金骰，并额外 +4 护甲！',
    },
  },
};

export const SKILL_LIST = Object.values(SKILLS);

/**
 * 12 件改变规则的圣物
 */
export const RELICS = {
  brass_luck: {
    id: 'brass_luck',
    name: '幸运黄铜骰',
    icon: '🎲',
    desc: '所有掷出的 1 点骰子都会自动翻转为 6 点黄金骰！',
  },
  anvil_crest: {
    id: 'anvil_crest',
    name: '铁砧徽章',
    icon: '🛡',
    desc: '每场战斗的首个回合开始时，自动获得 +8 护甲。',
  },
  twin_mold: {
    id: 'twin_mold',
    name: '双子铸模',
    icon: '⚔',
    desc: '每回合释放的第一张攻击或法术技能额外造成 +4 点伤害。',
  },
  ember_seed: {
    id: 'ember_seed',
    name: '余烬火种',
    icon: '🔥',
    desc: '你施加的所有灼烧层数翻倍！',
  },
  greed_pouch: {
    id: 'greed_pouch',
    name: '贪婪钱袋',
    icon: '💰',
    desc: '每场战斗首回合额外掷出 1 颗黄金骰。',
  },
  echo_ring: {
    id: 'echo_ring',
    name: '回响指环',
    icon: '💍',
    desc: '回合结束时，保留剩余护甲的 50% 至下一回合。',
  },
  frost_core: {
    id: 'frost_core',
    name: '寒晶核心',
    icon: '❄',
    desc: '敌人处于冰霜状态时，受到的所有直接伤害 +25%。',
  },
  venom_vial: {
    id: 'venom_vial',
    name: '蛇牙毒瓶',
    icon: '☠',
    desc: '每场战斗开始时，立刻对敌人施加 3 层剧毒。',
  },
  forge_heart: {
    id: 'forge_heart',
    name: '熔炉之心',
    icon: '❤',
    desc: '每场战斗胜利后，自动回复 6 点生命值。',
  },
  chrono_gear: {
    id: 'chrono_gear',
    name: '时计齿轮',
    icon: '⏳',
    desc: '每次向倒计时槽投入骰子时，额外多削减 2 点倒计时。',
  },
  limit_spark: {
    id: 'limit_spark',
    name: '极意火花',
    icon: '⚡',
    desc: '极限技充能速度 +40%，且每场战斗开始自带 25% 充能。',
  },
  lucky_pair: {
    id: 'lucky_pair',
    name: '双六契约',
    icon: '✦',
    desc: '每当你单回合内使用过 2 张以上技能，获得 +4 护甲（每回合 1 次）。',
  },
};

export const RELIC_LIST = Object.values(RELICS);

/**
 * 敌方怪物与首领档案（含 Slay the Spire 风格精确意图序列）
 */
export const ENEMIES = {
  rust_sentinel: {
    id: 'rust_sentinel',
    name: '锈铁哨兵',
    title: '矿坑守卫',
    act: 1,
    kind: 'normal',
    maxHp: 24,
    visual: { shape: 'sentinel', primary: '#94a3b8', glow: '#e2a84b', eye: '#fb923c' },
    intents: [
      { type: 'attack', dmg: 7 },
      { type: 'defend_attack', armor: 6, dmg: 5 },
      { type: 'attack', dmg: 9 },
    ],
  },
  slag_goblin: {
    id: 'slag_goblin',
    name: '矿渣斥候',
    title: '淬毒潜伏者',
    act: 1,
    kind: 'normal',
    maxHp: 22,
    visual: { shape: 'goblin', primary: '#64748b', glow: '#2dd4bf', eye: '#2dd4bf' },
    intents: [
      { type: 'poison', dmg: 5, poison: 2 },
      { type: 'attack', dmg: 8 },
      { type: 'defend_attack', armor: 5, dmg: 5 },
    ],
  },
  iron_crusher: {
    id: 'iron_crusher',
    name: '熔铁重锤手',
    title: '矿坑精英',
    act: 1,
    kind: 'elite',
    maxHp: 38,
    visual: { shape: 'crusher', primary: '#b45309', glow: '#e2a84b', eye: '#f43f5e' },
    intents: [
      { type: 'defend_attack', armor: 8, dmg: 7 },
      { type: 'charge', armor: 10 },
      { type: 'heavy', dmg: 15 },
      { type: 'attack', dmg: 10 },
    ],
  },
  ash_warlock: {
    id: 'ash_warlock',
    name: '灰烬咒师',
    title: '熔廊术士',
    act: 2,
    kind: 'normal',
    maxHp: 40,
    visual: { shape: 'warlock', primary: '#ea580c', glow: '#fb923c', eye: '#fef08a' },
    intents: [
      { type: 'burn_burst', dmg: 9, burn: 2 },
      { type: 'lock', dmg: 8, lockCount: 1 },
      { type: 'heavy', dmg: 13, burn: 1 },
    ],
  },
  venom_arachnid: {
    id: 'venom_arachnid',
    name: '蚀毒蛛魔',
    title: '深渊织网者',
    act: 2,
    kind: 'normal',
    maxHp: 42,
    visual: { shape: 'arachnid', primary: '#0f766e', glow: '#2dd4bf', eye: '#f43f5e' },
    intents: [
      { type: 'poison', dmg: 7, poison: 3 },
      { type: 'defend_attack', armor: 8, dmg: 8 },
      { type: 'attack', dmg: 12 },
    ],
  },
  frost_colossus: {
    id: 'frost_colossus',
    name: '寒霜巨像',
    title: '冰铸精英',
    act: 2,
    kind: 'elite',
    maxHp: 56,
    visual: { shape: 'colossus', primary: '#0284c7', glow: '#38bdf8', eye: '#e0f2fe' },
    intents: [
      { type: 'defend_attack', armor: 10, dmg: 9 },
      { type: 'lock', dmg: 10, lockCount: 1 },
      { type: 'charge', armor: 12 },
      { type: 'heavy', dmg: 18 },
    ],
  },
  shadow_warden: {
    id: 'shadow_warden',
    name: '暗影执行官',
    title: '圣殿卫队',
    act: 3,
    kind: 'elite',
    maxHp: 60,
    visual: { shape: 'warden', primary: '#334155', glow: '#38bdf8', eye: '#f43f5e' },
    intents: [
      { type: 'lock', dmg: 11, lockCount: 1 },
      { type: 'poison', dmg: 10, poison: 3 },
      { type: 'defend_attack', armor: 10, dmg: 11 },
      { type: 'heavy', dmg: 19 },
    ],
  },
  obsidian_forge_lord: {
    id: 'obsidian_forge_lord',
    name: '黑曜熔炉领主',
    title: '最终首领 · 熔核暴君',
    act: 3,
    kind: 'boss',
    maxHp: 96,
    enrageHpRatio: 0.5,
    visual: { shape: 'boss', primary: '#1e293b', glow: '#f43f5e', eye: '#f43f5e' },
    intents: [
      { type: 'defend_attack', armor: 10, dmg: 11 },
      { type: 'lock', dmg: 12, lockCount: 1 },
      { type: 'charge', armor: 14 },
      { type: 'heavy', dmg: 20, burn: 2 },
    ],
    phase2Intents: [
      { type: 'burn_burst', dmg: 14, burn: 3, armor: 8 },
      { type: 'lock', dmg: 14, lockCount: 2 },
      { type: 'heavy', dmg: 24, burn: 2 },
    ],
  },
};

export const ENEMY_LIST = Object.values(ENEMIES);

/**
 * 9 层地牢路线图（3 幕 × 3 层）
 * 跨越第 3 / 6 层进入新幕时，英雄每回合骰子上限自动 +1（3→4→5 / 4→5→6）
 */
export const FLOOR_PLAN = [
  { floor: 1, act: 1, type: 'battle', title: '矿坑哨卡', enemyPool: ['rust_sentinel', 'slag_goblin'], relicReward: false },
  { floor: 2, act: 1, type: 'elite', title: '重锤熔井', enemyPool: ['iron_crusher'], relicReward: true },
  { floor: 3, act: 1, type: 'campfire', title: '矿坑篝火', grantDiceOnExit: true },
  { floor: 4, act: 2, type: 'battle', title: '灰烬长廊', enemyPool: ['ash_warlock', 'venom_arachnid'], relicReward: false },
  { floor: 5, act: 2, type: 'elite', title: '寒霜祭坛', enemyPool: ['frost_colossus'], relicReward: true },
  { floor: 6, act: 2, type: 'campfire', title: '熔廊锻炉', grantDiceOnExit: true },
  { floor: 7, act: 3, type: 'elite', title: '黑曜外殿', enemyPool: ['shadow_warden'], relicReward: true },
  { floor: 8, act: 3, type: 'campfire', title: '圣殿前哨', grantDiceOnExit: false },
  { floor: 9, act: 3, type: 'boss', title: '黑曜熔炉王座', enemyPool: ['obsidian_forge_lord'], relicReward: false },
];

/**
 * 获取技能卡当前等级（基础或黄金锻造 +）对应的参数对象
 */
export function getSkillSpec(skillId, upgraded = false) {
  const def = SKILLS[skillId];
  if (!def) return null;
  const tier = upgraded ? def.upgraded : def.base;
  return {
    id: def.id,
    name: upgraded ? `${def.name}+` : def.name,
    baseName: def.name,
    category: def.category,
    icon: def.icon,
    pool: def.pool,
    upgraded: Boolean(upgraded),
    ...tier,
  };
}

/**
 * 格式化敌人下一回合意图展示文本（Slay the Spire 风格清晰预告）
 */
export function formatIntentText(intent, enemyFrost = 0) {
  if (!intent) return '待机中';
  const scale = enemyFrost > 0 ? 0.7 : 1;
  const dmg = intent.dmg ? Math.max(1, Math.floor(intent.dmg * scale)) : 0;
  const frostTag = enemyFrost > 0 && dmg > 0 ? ' (冰霜-30%)' : '';
  switch (intent.type) {
    case 'attack':
      return `⚔ 攻击 ${dmg}${frostTag}`;
    case 'defend_attack':
      return `🛡 护盾 +${intent.armor} & ⚔ 攻击 ${dmg}${frostTag}`;
    case 'heavy':
      return intent.burn
        ? `🔥 蓄力重击 ${dmg} & 灼烧 ${intent.burn}${frostTag}`
        : `🔥 蓄力重击 ${dmg}${frostTag}`;
    case 'poison':
      return `☠ 攻击 ${dmg} & 施毒 ${intent.poison}${frostTag}`;
    case 'lock':
      return `⛓ 攻击 ${dmg} & 锁骰 ${intent.lockCount}${frostTag}`;
    case 'burn_burst':
      return intent.armor
        ? `🔥 熔焰 ${dmg} · 灼烧 ${intent.burn} · 盾 +${intent.armor}${frostTag}`
        : `🔥 熔焰 ${dmg} & 灼烧 ${intent.burn}${frostTag}`;
    case 'charge':
      return `⚡ 蓄能护壁 +${intent.armor}`;
    default:
      return `⚔ 攻击 ${dmg}`;
  }
}
