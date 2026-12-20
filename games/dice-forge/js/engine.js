/**
 * 骰刃地牢 · DICEFORGE — 纯逻辑状态机引擎（零 DOM 依赖）
 * 支持确定性种子 PRNG、经典模式与每日挑战，可直接在 Node 环境下测试。
 */

import {
  ACT_NAMES,
  ENEMIES,
  FLOOR_PLAN,
  HERO_MAP,
  HEROES,
  MAX_ACTIVE_SKILLS,
  RELIC_LIST,
  RELICS,
  SKILL_LIST,
  SKILLS,
  SLOT_RULES,
  formatIntentText,
  getSkillSpec,
} from './data.js';

export function getDailyKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function hashSeed(input) {
  const str = String(input);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

export function createRng(seed) {
  let a = (typeof seed === 'number' ? seed : hashSeed(seed)) >>> 0;
  if (a === 0) a = 0x9e3779b9;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function matchesSlotRule(slotRule, value) {
  switch (slotRule) {
    case 'any':
    case 'countdown':
      return value >= 1 && value <= 6;
    case 'even':
      return value % 2 === 0;
    case 'odd':
      return value % 2 === 1;
    case 'max3':
      return value <= 3;
    case 'min4':
      return value >= 4;
    default:
      return true;
  }
}

export class DiceForgeRun {
  constructor() {
    this.phase = 'title'; // 'title' | 'combat' | 'reward' | 'campfire' | 'victory' | 'gameover'
    this.mode = 'classic';
    this.dailyKey = null;
    this.seed = 1;
    this.rng = createRng(1);
    this.nextDieId = 1;

    this.floor = 1;
    this.act = 1;
    this.turn = 0;
    this.totalTurns = 0;

    this.hero = null;
    this.player = null;
    this.enemy = null;
    this.dice = [];

    this.pendingSkillChoices = [];
    this.pendingRelicChoices = [];
    this.skillDraftDone = false;
    this.relicDraftDone = false;

    this.combatLog = [];
    this.stats = {
      enemiesDefeated: 0,
      bestSingleHit: 0,
      totalDamageDealt: 0,
      diceUsed: 0,
      skillsUpgraded: 0,
    };
  }

  start({ heroId = 'ironclad', mode = 'classic', seed = null, date = new Date() } = {}) {
    const heroDef = HERO_MAP[heroId] || HEROES[0];
    this.hero = heroDef;
    this.mode = mode === 'daily' ? 'daily' : 'classic';
    this.dailyKey = this.mode === 'daily' ? getDailyKey(date) : null;

    if (seed !== null && seed !== undefined) {
      this.seed = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
    } else if (this.mode === 'daily') {
      this.seed = hashSeed(`dice-forge-daily-${this.dailyKey}-${heroDef.id}`);
    } else {
      this.seed = hashSeed(`classic-${Date.now()}-${Math.floor(Math.random() * 1e9)}`);
    }

    this.rng = createRng(this.seed);
    this.nextDieId = 1;
    this.floor = 1;
    this.act = 1;
    this.turn = 0;
    this.totalTurns = 0;

    this.player = {
      hp: heroDef.maxHp,
      maxHp: heroDef.maxHp,
      armor: 0,
      burn: 0,
      poison: 0,
      diceCount: heroDef.baseDice,
      maxDice: heroDef.maxDice,
      limitCharge: 0,
      nextMultiplier: 1,
      pendingLockCount: 0,
      turnFirstAttackUsed: false,
      turnSkillsUsed: 0,
      luckyPairTriggered: false,
      relics: [],
      skills: heroDef.starterSkills.map((id) => this._createSkillInstance(id, false)),
    };

    this.enemy = null;
    this.dice = [];
    this.pendingSkillChoices = [];
    this.pendingRelicChoices = [];
    this.skillDraftDone = false;
    this.relicDraftDone = false;
    this.combatLog = [];
    this.stats = {
      enemiesDefeated: 0,
      bestSingleHit: 0,
      totalDamageDealt: 0,
      diceUsed: 0,
      skillsUpgraded: 0,
    };

    this._enterFloor(1);
    return this.getSnapshot();
  }

  _createSkillInstance(skillId, upgraded = false) {
    const spec = getSkillSpec(skillId, upgraded);
    return {
      id: skillId,
      upgraded: Boolean(upgraded),
      usedCount: 0,
      countdownLeft: spec?.slotRule === 'countdown' ? spec.countdown : 0,
    };
  }

  hasRelic(relicId) {
    return Boolean(this.player && this.player.relics.includes(relicId));
  }

  addRelic(relicId) {
    if (!this.player || !RELICS[relicId] || this.hasRelic(relicId)) return false;
    this.player.relics.push(relicId);
    return true;
  }

  getCurrentFloorInfo() {
    return FLOOR_PLAN[this.floor - 1] || FLOOR_PLAN[FLOOR_PLAN.length - 1];
  }

  getSkillSpecAt(skillIndex) {
    const inst = this.player?.skills?.[skillIndex];
    if (!inst) return null;
    return getSkillSpec(inst.id, inst.upgraded);
  }

  _randInt(min, max) {
    return min + Math.floor(this.rng() * (max - min + 1));
  }

  _pickFrom(list) {
    return list[Math.floor(this.rng() * list.length)];
  }

  _shuffle(list) {
    const arr = [...list];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  _log(text) {
    this.combatLog.push({ floor: this.floor, turn: this.turn, text });
    if (this.combatLog.length > 40) {
      this.combatLog.shift();
    }
  }

  _spawnDie(value, { golden = false, locked = false, transformedFromOne = false, fresh = true } = {}) {
    const clamped = Math.max(1, Math.min(6, Math.round(value)));
    const die = {
      id: this.nextDieId++,
      value: clamped,
      golden: Boolean(golden),
      locked: Boolean(locked),
      transformedFromOne: Boolean(transformedFromOne),
      fresh: Boolean(fresh),
    };
    this.dice.push(die);
    return die;
  }

  rollDieValue() {
    const raw = this._randInt(1, 6);
    if (raw === 1 && this.hasRelic('brass_luck')) {
      return { value: 6, transformedFromOne: true, golden: true };
    }
    return { value: raw, transformedFromOne: false, golden: false };
  }

  _rollTurnDice(extraGolden = 0) {
    this.dice = [];
    const total = this.player.diceCount;
    for (let i = 0; i < total; i++) {
      const rolled = this.rollDieValue();
      this._spawnDie(rolled.value, {
        golden: rolled.golden,
        transformedFromOne: rolled.transformedFromOne,
        fresh: true,
      });
    }
    for (let i = 0; i < extraGolden; i++) {
      const rolled = this.rollDieValue();
      this._spawnDie(rolled.value, {
        golden: true,
        transformedFromOne: rolled.transformedFromOne,
        fresh: true,
      });
    }

    // Apply pending dice locks from enemy's previous turn
    const lockCount = Math.min(this.player.pendingLockCount, this.dice.length);
    if (lockCount > 0) {
      // Lock highest-value dice first for real tactical tension
      const sorted = [...this.dice].sort((a, b) => b.value - a.value);
      for (let i = 0; i < lockCount; i++) {
        sorted[i].locked = true;
      }
      this.player.pendingLockCount = 0;
    }
  }

  _enterFloor(floorNum) {
    this.floor = floorNum;
    const plan = FLOOR_PLAN[floorNum - 1];
    if (!plan) {
      this.phase = 'victory';
      return;
    }
    this.act = plan.act;
    this.pendingSkillChoices = [];
    this.pendingRelicChoices = [];
    this.skillDraftDone = false;
    this.relicDraftDone = false;

    if (plan.type === 'campfire') {
      this.phase = 'campfire';
      this.enemy = null;
      this.dice = [];
      this._log(`抵达第 ${this.floor} 层：${plan.title}，可在篝火休整或锻造强化战技。`);
      return;
    }

    const enemyId = this._pickFrom(plan.enemyPool);
    this._startCombat(enemyId);
  }

  _startCombat(enemyId) {
    const def = ENEMIES[enemyId] || ENEMIES.rust_sentinel;
    this.phase = 'combat';
    this.turn = 1;
    this.totalTurns += 1;

    this.enemy = {
      id: def.id,
      name: def.name,
      title: def.title,
      act: def.act,
      kind: def.kind,
      hp: def.maxHp,
      maxHp: def.maxHp,
      armor: 0,
      burn: 0,
      poison: 0,
      frost: 0,
      phase: 1,
      enrageHpRatio: def.enrageHpRatio || 0,
      visual: def.visual,
      intents: def.intents,
      phase2Intents: def.phase2Intents || null,
      intentIndex: 0,
      intent: def.intents[0],
    };

    // Reset combat-scoped player stats
    this.player.armor = 0;
    this.player.burn = 0;
    this.player.poison = 0;
    this.player.nextMultiplier = 1;
    this.player.pendingLockCount = 0;
    this.player.turnFirstAttackUsed = false;
    this.player.turnSkillsUsed = 0;
    this.player.luckyPairTriggered = false;

    // Reset skill per-combat countdowns and per-turn counters
    for (const sk of this.player.skills) {
      const spec = getSkillSpec(sk.id, sk.upgraded);
      sk.usedCount = 0;
      sk.countdownLeft = spec.slotRule === 'countdown' ? spec.countdown : 0;
    }

    const events = [];

    if (this.hasRelic('anvil_crest')) {
      this.player.armor += 8;
      events.push({ type: 'relic', relicId: 'anvil_crest', text: '铁砧徽章：+8 护甲' });
    }
    if (this.hasRelic('venom_vial')) {
      this.enemy.poison += 3;
      events.push({ type: 'relic', relicId: 'venom_vial', text: '蛇牙毒瓶：敌方 +3 剧毒' });
    }
    if (this.hasRelic('limit_spark')) {
      this._addLimitCharge(25, true);
      events.push({ type: 'relic', relicId: 'limit_spark', text: '极意火花：+25% 充能' });
    }

    const extraGolden = this.hasRelic('greed_pouch') ? 1 : 0;
    this._rollTurnDice(extraGolden);

    this._log(`遭遇 ${def.name}（${def.maxHp} 生命）！${ACT_NAMES[this.act]} · 第 ${this.floor} 层。`);
    return events;
  }

  _addLimitCharge(rawAmount, flat = false) {
    if (!this.player || !this.hero) return 0;
    const scale = !flat && this.hasRelic('limit_spark') ? 1.4 : 1;
    const gain = Math.round(rawAmount * scale);
    const maxC = this.hero.limitBreak.maxCharge;
    const before = this.player.limitCharge;
    this.player.limitCharge = Math.min(maxC, this.player.limitCharge + gain);
    return this.player.limitCharge - before;
  }

  _findDie(dieOrId) {
    if (!dieOrId) return null;
    if (typeof dieOrId === 'object') {
      return this.dice.find((d) => d.id === dieOrId.id) || null;
    }
    return this.dice.find((d) => d.id === dieOrId) || null;
  }

  canSlotDie(dieOrId, skillIndex) {
    if (this.phase !== 'combat') {
      return { ok: false, reason: '当前不在战斗阶段' };
    }
    const die = this._findDie(dieOrId);
    if (!die) {
      return { ok: false, reason: '骰子不存在或已消耗' };
    }
    if (die.locked) {
      return { ok: false, reason: '该骰子已被锁定，请先解锁' };
    }
    const inst = this.player.skills[skillIndex];
    if (!inst) {
      return { ok: false, reason: '技能槽不存在' };
    }
    const spec = getSkillSpec(inst.id, inst.upgraded);
    if (!spec.reusable && inst.usedCount >= spec.maxUses) {
      return { ok: false, reason: '本回合次数已用尽' };
    }
    if (!matchesSlotRule(spec.slotRule, die.value)) {
      const ruleInfo = SLOT_RULES[spec.slotRule];
      return { ok: false, reason: `需要 ${ruleInfo ? ruleInfo.label : spec.slotRule}` };
    }
    return { ok: true };
  }

  _computeDirectDamage(rawDamage, isOffensiveSkill = true) {
    let dmg = rawDamage;
    if (isOffensiveSkill && this.hasRelic('twin_mold') && !this.player.turnFirstAttackUsed) {
      dmg += 4;
    }
    if (this.enemy && this.enemy.frost > 0 && this.hasRelic('frost_core')) {
      dmg = Math.ceil(dmg * 1.25);
    }
    return Math.max(0, Math.round(dmg));
  }

  _computeBurnToApply(rawBurn) {
    if (rawBurn <= 0) return 0;
    return this.hasRelic('ember_seed') ? rawBurn * 2 : rawBurn;
  }

  /**
   * 精准计算将指定骰子放入指定技能卡后的实时数值预览（零副作用）
   */
  previewDieOnSkill(dieOrId, skillIndex) {
    const check = this.canSlotDie(dieOrId, skillIndex);
    if (!check.ok) {
      return { ok: false, reason: check.reason, summary: check.reason };
    }
    const die = this._findDie(dieOrId);
    const inst = this.player.skills[skillIndex];
    const spec = getSkillSpec(inst.id, inst.upgraded);
    const v = die.value;
    const mult = this.player.nextMultiplier || 1;
    const multTag = mult > 1 ? ` (×${mult}!)` : '';

    const out = {
      ok: true,
      damage: 0,
      armor: 0,
      burn: 0,
      poison: 0,
      frost: 0,
      heal: 0,
      consumesMultiplier: false,
      countdownAfter: inst.countdownLeft,
      willBurst: false,
      summary: '',
    };

    switch (spec.id) {
      case 'heavy_slash':
      case 'chain_dagger': {
        out.consumesMultiplier = true;
        out.damage = this._computeDirectDamage((v + spec.bonusDmg) * mult, true);
        out.summary = `⚔ ${out.damage} 伤害${multTag}`;
        break;
      }
      case 'iron_bulwark':
      case 'evade_cloak': {
        out.consumesMultiplier = true;
        out.armor = (v + spec.bonusArmor) * mult;
        out.frost = (spec.frost || 0) * mult;
        out.summary = out.frost > 0
          ? `🛡 +${out.armor} 护甲 · ❄+${out.frost}${multTag}`
          : `🛡 +${out.armor} 护甲${multTag}`;
        break;
      }
      case 'forge_reroll': {
        out.armor = spec.extraArmor || 0;
        out.summary = `🎲 重投(保底${spec.minResult}点) · 🛡+${out.armor}`;
        break;
      }
      case 'charge_cleave':
      case 'meteor_forge': {
        const gearBonus = this.hasRelic('chrono_gear') ? 2 : 0;
        const reduce = v + gearBonus;
        const left = inst.countdownLeft - reduce;
        if (left <= 0) {
          out.consumesMultiplier = true;
          out.willBurst = true;
          out.countdownAfter = spec.countdown;
          out.damage = this._computeDirectDamage(spec.burstDmg * mult, true);
          out.burn = this._computeBurnToApply((spec.burstBurn || 0) * mult);
          out.summary = out.burn > 0
            ? `☄ 爆发 ${out.damage} 伤 · 🔥+${out.burn}${multTag}`
            : `🪓 爆发 ${out.damage} 伤害${multTag}`;
        } else {
          out.countdownAfter = left;
          out.summary = `⏳ 倒计时 ${inst.countdownLeft}→${left}`;
        }
        break;
      }
      case 'starflame_burn': {
        out.consumesMultiplier = true;
        out.damage = this._computeDirectDamage((v + spec.bonusDmg) * mult, true);
        out.burn = this._computeBurnToApply(spec.burn * mult);
        out.summary = `🔥 ${out.damage} 伤 · 灼烧+${out.burn}${multTag}`;
        break;
      }
      case 'amp_rune': {
        out.summary = spec.refundPip > 0
          ? `✦ 下张技能 ×2 · 返还 ${spec.refundPip} 点骰`
          : '✦ 本回合下张技能效果 ×2';
        break;
      }
      case 'frost_barrier': {
        out.consumesMultiplier = true;
        out.armor = (v + spec.bonusArmor) * mult;
        out.frost = spec.frost * mult;
        out.summary = `❄ +${out.armor} 护甲 · 冰霜+${out.frost}${multTag}`;
        break;
      }
      case 'mana_split': {
        const total = v + (spec.bonusPip || 0);
        const a = Math.max(1, Math.min(6, Math.ceil(total / 2)));
        const b = Math.max(1, Math.min(6, Math.floor(total / 2)));
        out.summary = `❖ 拆分为 [${a}] + [${b}]`;
        break;
      }
      case 'venom_coat': {
        out.consumesMultiplier = true;
        out.damage = this._computeDirectDamage((v + spec.bonusDmg) * mult, true);
        out.poison = spec.poison * mult;
        out.summary = `☠ ${out.damage} 伤 · 剧毒+${out.poison}${multTag}`;
        break;
      }
      case 'rigged_pip': {
        if (v >= 6) {
          out.consumesMultiplier = true;
          out.damage = this._computeDirectDamage(spec.extraDmgAt6 * mult, true);
          out.summary = `⚙ 保留 [6] · ⚔ ${out.damage} 伤${multTag}`;
        } else {
          const nextPip = Math.min(6, v + spec.pipDelta);
          out.summary = `⚙ 改点 [${v}]→[${nextPip}]`;
        }
        break;
      }
      case 'shield_slam': {
        out.consumesMultiplier = true;
        out.damage = this._computeDirectDamage((this.player.armor + v + spec.bonusDmg) * mult, true);
        out.summary = `🔰 猛击 ${out.damage} 伤害${multTag}`;
        break;
      }
      case 'twin_fang': {
        out.consumesMultiplier = true;
        const perHit = (v + spec.perHitBonus) * mult;
        const hit1 = this._computeDirectDamage(perHit, true);
        const hit2 = this._computeDirectDamage(perHit, false);
        out.damage = hit1 + hit2;
        out.summary = `⚡ 2连刺共 ${out.damage} 伤害${multTag}`;
        break;
      }
      case 'ember_surge': {
        out.consumesMultiplier = true;
        const base = v + (this.enemy ? this.enemy.burn * spec.burnRatio : 0);
        out.damage = this._computeDirectDamage(base * mult, true);
        out.summary = `💥 引爆 ${out.damage} 伤害${multTag}`;
        break;
      }
      case 'toxic_catalyst': {
        out.consumesMultiplier = true;
        const cur = this.enemy ? this.enemy.poison : 0;
        const add = Math.max(spec.minAdd, cur) * mult;
        out.poison = add;
        if (spec.triggerNow) {
          out.damage = cur + add;
          out.summary = `🧪 剧毒 +${add} 并爆发 ${out.damage} 毒伤${multTag}`;
        } else {
          out.summary = `🧪 剧毒 +${add} 层${multTag}`;
        }
        break;
      }
      case 'titan_bastion': {
        out.consumesMultiplier = true;
        out.armor = (v * spec.armorScale + spec.bonusArmor) * mult;
        out.summary = `🏰 +${out.armor} 护甲${multTag}`;
        break;
      }
      case 'blood_siphon': {
        out.consumesMultiplier = true;
        out.damage = this._computeDirectDamage((v + spec.bonusDmg) * mult, true);
        out.heal = spec.heal * mult;
        out.summary = `❤ ${out.damage} 伤 · 回复 +${out.heal}${multTag}`;
        break;
      }
      case 'lucky_anvil': {
        out.armor = spec.bonusArmor || 0;
        out.summary = out.armor > 0
          ? `⚒ 铸造 [6] 金骰 · 🛡+${out.armor}`
          : '⚒ 铸造 1 颗 [6] 点黄金骰';
        break;
      }
      default:
        out.summary = spec.desc;
    }

    return out;
  }

  _damageEnemy(amount, { piercing = false, source = 'attack' } = {}) {
    if (!this.enemy || amount <= 0) return { hpLost: 0, blocked: 0, phase2Triggered: false };
    let blocked = 0;
    let remaining = amount;
    if (!piercing && this.enemy.armor > 0) {
      blocked = Math.min(this.enemy.armor, remaining);
      this.enemy.armor -= blocked;
      remaining -= blocked;
    }
    const hpLost = Math.min(this.enemy.hp, remaining);
    this.enemy.hp -= hpLost;
    this.stats.totalDamageDealt += amount;
    if (amount > this.stats.bestSingleHit) {
      this.stats.bestSingleHit = amount;
    }

    // Check Boss Phase 2 enrage
    let phase2Triggered = false;
    if (
      this.enemy.hp > 0 &&
      this.enemy.phase === 1 &&
      this.enemy.phase2Intents &&
      this.enemy.enrageHpRatio > 0 &&
      this.enemy.hp <= Math.floor(this.enemy.maxHp * this.enemy.enrageHpRatio)
    ) {
      this.enemy.phase = 2;
      this.enemy.intents = this.enemy.phase2Intents;
      this.enemy.intentIndex = 0;
      this.enemy.intent = this.enemy.intents[0];
      this.enemy.armor += 10;
      phase2Triggered = true;
      this._log(`🔥 ${this.enemy.name} 进入第二阶段【熔核暴走】，获得 10 护甲并强化意图！`);
    }

    return { hpLost, blocked, phase2Triggered, source };
  }

  _damagePlayer(amount, { piercing = false } = {}) {
    if (!this.player || amount <= 0) return { hpLost: 0, blocked: 0 };
    let blocked = 0;
    let remaining = amount;
    if (!piercing && this.player.armor > 0) {
      blocked = Math.min(this.player.armor, remaining);
      this.player.armor -= blocked;
      remaining -= blocked;
    }
    const hpLost = Math.min(this.player.hp, remaining);
    this.player.hp -= hpLost;
    if (hpLost > 0) {
      this._addLimitCharge(Math.max(10, hpLost * 3));
    }
    return { hpLost, blocked };
  }

  _healPlayer(amount) {
    if (!this.player || amount <= 0) return 0;
    const before = this.player.hp;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + amount);
    return this.player.hp - before;
  }

  _onEnemyDefeated(events) {
    this.stats.enemiesDefeated += 1;
    const plan = this.getCurrentFloorInfo();
    events.push({ type: 'enemy_defeated', enemyName: this.enemy.name });
    this._log(`🏆 击败了 ${this.enemy.name}！`);

    if (this.hasRelic('forge_heart')) {
      const healed = this._healPlayer(6);
      if (healed > 0) {
        events.push({ type: 'heal', target: 'player', amount: healed, text: `熔炉之心 +${healed}` });
      }
    }

    if (this.floor >= FLOOR_PLAN.length) {
      this.phase = 'victory';
      this._log('👑 黑曜熔炉领主轰然崩塌！你征服了整座骰刃地牢！');
      return true;
    }

    // Build Reward Draft choices
    this.phase = 'reward';
    this.skillDraftDone = false;
    this.relicDraftDone = !plan.relicReward;

    const ownedIds = new Set(this.player.skills.map((s) => s.id));
    const candidates = SKILL_LIST.filter((s) => !ownedIds.has(s.id));
    const pool = candidates.length >= 3 ? candidates : SKILL_LIST;
    // Slight preference for hero's own pool or universal skills
    const preferred = pool.filter((s) => s.pool === 'all' || s.pool === this.hero.id);
    const others = pool.filter((s) => s.pool !== 'all' && s.pool !== this.hero.id);
    const combined = [...this._shuffle(preferred), ...this._shuffle(others)];
    this.pendingSkillChoices = combined.slice(0, 3).map((s) => s.id);

    if (plan.relicReward) {
      const unownedRelics = RELIC_LIST.filter((r) => !this.hasRelic(r.id));
      this.pendingRelicChoices = this._shuffle(unownedRelics).slice(0, 3).map((r) => r.id);
      if (this.pendingRelicChoices.length === 0) {
        this.relicDraftDone = true;
      }
    } else {
      this.pendingRelicChoices = [];
    }

    return true;
  }

  useDieOnSkill(dieId, skillIndex) {
    const check = this.canSlotDie(dieId, skillIndex);
    if (!check.ok) {
      return { ok: false, reason: check.reason, events: [] };
    }

    const dieIdx = this.dice.findIndex((d) => d.id === dieId);
    const die = this.dice[dieIdx];
    this.dice.splice(dieIdx, 1);

    const inst = this.player.skills[skillIndex];
    const spec = getSkillSpec(inst.id, inst.upgraded);
    const v = die.value;
    const mult = this.player.nextMultiplier || 1;
    const events = [];

    inst.usedCount += 1;
    this.player.turnSkillsUsed += 1;
    this.stats.diceUsed += 1;
    this._addLimitCharge(8);

    const applyHit = (rawDmg, vfx = 'slash', isOffensive = true) => {
      const total = this._computeDirectDamage(rawDmg, isOffensive);
      if (isOffensive && !this.player.turnFirstAttackUsed) {
        this.player.turnFirstAttackUsed = true;
      }
      const res = this._damageEnemy(total, { piercing: false, source: vfx });
      events.push({
        type: 'damage',
        target: 'enemy',
        amount: total,
        hpLost: res.hpLost,
        blocked: res.blocked,
        vfx,
      });
      if (res.phase2Triggered) {
        events.push({ type: 'boss_phase2', text: `${this.enemy.name} · 熔核暴走！` });
      }
      return total;
    };

    const applyBurn = (rawBurn) => {
      const b = this._computeBurnToApply(rawBurn);
      if (b > 0) {
        this.enemy.burn += b;
        events.push({ type: 'status', target: 'enemy', status: 'burn', amount: b });
      }
      return b;
    };

    const applyPoison = (rawPoison) => {
      if (rawPoison > 0) {
        this.enemy.poison += rawPoison;
        events.push({ type: 'status', target: 'enemy', status: 'poison', amount: rawPoison });
      }
      return rawPoison;
    };

    const applyFrost = (rawFrost) => {
      if (rawFrost > 0) {
        this.enemy.frost += rawFrost;
        events.push({ type: 'status', target: 'enemy', status: 'frost', amount: rawFrost });
      }
      return rawFrost;
    };

    const applyArmor = (rawArmor) => {
      if (rawArmor > 0) {
        this.player.armor += rawArmor;
        events.push({ type: 'armor', target: 'player', amount: rawArmor });
      }
      return rawArmor;
    };

    let consumedMultiplier = false;
    let summary = '';

    switch (spec.id) {
      case 'heavy_slash':
      case 'chain_dagger': {
        consumedMultiplier = true;
        const dealt = applyHit((v + spec.bonusDmg) * mult, 'slash', true);
        summary = `${spec.name} 造成 ${dealt} 点伤害`;
        break;
      }
      case 'iron_bulwark':
      case 'evade_cloak': {
        consumedMultiplier = true;
        const gained = applyArmor((v + spec.bonusArmor) * mult);
        const fr = applyFrost((spec.frost || 0) * mult);
        summary = fr > 0
          ? `${spec.name} 获得 ${gained} 护甲并施加 ${fr} 冰霜`
          : `${spec.name} 获得 ${gained} 护甲`;
        break;
      }
      case 'forge_reroll': {
        const rolled = this.rollDieValue();
        const boosted = Math.max(spec.minResult, Math.min(6, rolled.value + (spec.pipBoost || 0)));
        const spawned = this._spawnDie(boosted, { golden: boosted === 6 || rolled.golden, fresh: true });
        const gained = applyArmor(spec.extraArmor || 0);
        events.push({ type: 'spawn_die', die: spawned });
        summary = `${spec.name} 重投出 [${boosted}] 并 +${gained} 护甲`;
        break;
      }
      case 'charge_cleave':
      case 'meteor_forge': {
        const gearBonus = this.hasRelic('chrono_gear') ? 2 : 0;
        inst.countdownLeft -= (v + gearBonus);
        if (inst.countdownLeft <= 0) {
          consumedMultiplier = true;
          inst.countdownLeft = spec.countdown;
          const vfx = spec.id === 'meteor_forge' ? 'fire' : 'heavy';
          const dealt = applyHit(spec.burstDmg * mult, vfx, true);
          const br = applyBurn((spec.burstBurn || 0) * mult);
          summary = br > 0
            ? `${spec.name} 倒计时爆发！造成 ${dealt} 伤害 + ${br} 灼烧`
            : `${spec.name} 倒计时爆发！造成 ${dealt} 点重击伤害`;
        } else {
          events.push({ type: 'countdown', skillIndex, remaining: inst.countdownLeft });
          summary = `${spec.name} 蓄力推进，还需 ${inst.countdownLeft} 点`;
        }
        break;
      }
      case 'starflame_burn': {
        consumedMultiplier = true;
        const dealt = applyHit((v + spec.bonusDmg) * mult, 'fire', true);
        const br = applyBurn(spec.burn * mult);
        summary = `${spec.name} 造成 ${dealt} 伤害 + ${br} 层灼烧`;
        break;
      }
      case 'amp_rune': {
        this.player.nextMultiplier = Math.min(4, (this.player.nextMultiplier || 1) * spec.multiplier);
        events.push({ type: 'buff', name: 'multiplier', value: this.player.nextMultiplier });
        if (spec.refundPip > 0) {
          const spawned = this._spawnDie(spec.refundPip, { golden: true, fresh: true });
          events.push({ type: 'spawn_die', die: spawned });
        }
        summary = `${spec.name} 激活！本回合下张技能效果 ×${this.player.nextMultiplier}`;
        break;
      }
      case 'frost_barrier': {
        consumedMultiplier = true;
        const gained = applyArmor((v + spec.bonusArmor) * mult);
        const fr = applyFrost(spec.frost * mult);
        summary = `${spec.name} 获得 ${gained} 护甲，施加 ${fr} 层冰霜`;
        break;
      }
      case 'mana_split': {
        const total = v + (spec.bonusPip || 0);
        const a = Math.max(1, Math.min(6, Math.ceil(total / 2)));
        const b = Math.max(1, Math.min(6, Math.floor(total / 2)));
        const d1 = this._spawnDie(a, { fresh: true });
        const d2 = this._spawnDie(b, { fresh: true });
        events.push({ type: 'spawn_die', die: d1 }, { type: 'spawn_die', die: d2 });
        summary = `${spec.name} 将 [${v}] 拆分为 [${a}] 与 [${b}]`;
        break;
      }
      case 'venom_coat': {
        consumedMultiplier = true;
        const dealt = applyHit((v + spec.bonusDmg) * mult, 'poison', true);
        const po = applyPoison(spec.poison * mult);
        summary = `${spec.name} 造成 ${dealt} 伤害并施加 ${po} 层剧毒`;
        break;
      }
      case 'rigged_pip': {
        if (v >= 6) {
          consumedMultiplier = true;
          const spawned = this._spawnDie(6, { golden: true, fresh: true });
          events.push({ type: 'spawn_die', die: spawned });
          const dealt = applyHit(spec.extraDmgAt6 * mult, 'slash', true);
          summary = `${spec.name} 保留 [6] 点骰并暗袭造成 ${dealt} 伤害`;
        } else {
          const nextPip = Math.min(6, v + spec.pipDelta);
          const spawned = this._spawnDie(nextPip, { golden: nextPip === 6, fresh: true });
          events.push({ type: 'spawn_die', die: spawned });
          summary = `${spec.name} 将 [${v}] 改为 [${nextPip}]`;
        }
        break;
      }
      case 'shield_slam': {
        consumedMultiplier = true;
        const dealt = applyHit((this.player.armor + v + spec.bonusDmg) * mult, 'heavy', true);
        summary = `${spec.name} 借盾猛击造成 ${dealt} 点伤害`;
        break;
      }
      case 'twin_fang': {
        consumedMultiplier = true;
        const perHit = (v + spec.perHitBonus) * mult;
        const h1 = applyHit(perHit, 'slash', true);
        let h2 = 0;
        if (this.enemy.hp > 0) {
          h2 = applyHit(perHit, 'slash', false);
        }
        summary = `${spec.name} 双连刺造成 ${h1 + h2} 点伤害`;
        break;
      }
      case 'ember_surge': {
        consumedMultiplier = true;
        const raw = v + this.enemy.burn * spec.burnRatio;
        const dealt = applyHit(raw * mult, 'fire', true);
        summary = `${spec.name} 引爆余烬造成 ${dealt} 点烈焰伤害`;
        break;
      }
      case 'toxic_catalyst': {
        consumedMultiplier = true;
        const cur = this.enemy.poison;
        const add = Math.max(spec.minAdd, cur) * mult;
        applyPoison(add);
        if (spec.triggerNow) {
          const popDmg = this.enemy.poison;
          const res = this._damageEnemy(popDmg, { piercing: true, source: 'poison' });
          events.push({
            type: 'damage',
            target: 'enemy',
            amount: popDmg,
            hpLost: res.hpLost,
            blocked: 0,
            vfx: 'poison',
          });
          if (res.phase2Triggered) {
            events.push({ type: 'boss_phase2', text: `${this.enemy.name} · 熔核暴走！` });
          }
          summary = `${spec.name} 追加 ${add} 层剧毒并立即爆发 ${popDmg} 毒伤`;
        } else {
          summary = `${spec.name} 剧毒触媒生效，追加 ${add} 层剧毒`;
        }
        break;
      }
      case 'titan_bastion': {
        consumedMultiplier = true;
        const gained = applyArmor((v * spec.armorScale + spec.bonusArmor) * mult);
        summary = `${spec.name} 构筑壁垒获得 ${gained} 护甲`;
        break;
      }
      case 'blood_siphon': {
        consumedMultiplier = true;
        const dealt = applyHit((v + spec.bonusDmg) * mult, 'slash', true);
        const healed = this._healPlayer(spec.heal * mult);
        if (healed > 0) {
          events.push({ type: 'heal', target: 'player', amount: healed });
        }
        summary = `${spec.name} 造成 ${dealt} 伤害并回复 ${healed} 生命`;
        break;
      }
      case 'lucky_anvil': {
        const spawned = this._spawnDie(spec.forgePip, { golden: true, fresh: true });
        events.push({ type: 'spawn_die', die: spawned });
        const gained = applyArmor(spec.bonusArmor || 0);
        summary = gained > 0
          ? `${spec.name} 铸造 [6] 点金骰并获得 ${gained} 护甲`
          : `${spec.name} 铸造出 1 颗 [6] 点黄金骰`;
        break;
      }
      default:
        break;
    }

    if (consumedMultiplier && this.player.nextMultiplier > 1) {
      this.player.nextMultiplier = 1;
    }

    // Relic: 双六契约 (+4 armor once per turn upon using 2nd skill)
    if (this.hasRelic('lucky_pair') && !this.player.luckyPairTriggered && this.player.turnSkillsUsed >= 2) {
      this.player.luckyPairTriggered = true;
      this.player.armor += 4;
      events.push({ type: 'relic', relicId: 'lucky_pair', text: '双六契约 +4 护甲' });
      events.push({ type: 'armor', target: 'player', amount: 4 });
    }

    this._log(summary);

    let victory = false;
    if (this.enemy && this.enemy.hp <= 0) {
      victory = this._onEnemyDefeated(events);
    }

    return { ok: true, events, summary, victory };
  }

  /**
   * 解除锁定骰：消耗另一颗未锁定骰子，或支付 3 点生命强行震碎锁链
   */
  unlockDie(lockedDieId, sacrificeDieId = null) {
    if (this.phase !== 'combat') {
      return { ok: false, reason: '当前不在战斗阶段', events: [] };
    }
    const target = this._findDie(lockedDieId);
    if (!target || !target.locked) {
      return { ok: false, reason: '该骰子未被锁定', events: [] };
    }

    const events = [];
    if (sacrificeDieId !== null && sacrificeDieId !== undefined) {
      const sacIdx = this.dice.findIndex((d) => d.id === sacrificeDieId && !d.locked && d.id !== target.id);
      if (sacIdx === -1) {
        return { ok: false, reason: '需要一颗未锁定的骰子来破锁', events: [] };
      }
      const sac = this.dice[sacIdx];
      this.dice.splice(sacIdx, 1);
      target.locked = false;
      events.push({ type: 'unlock_die', dieId: target.id, via: 'sacrifice', sacrificedValue: sac.value });
      this._log(`以 [${sac.value}] 点骰破除锁链，解锁了 [${target.value}] 点骰！`);
      return { ok: true, events, summary: `破锁成功！[${target.value}] 点骰已解锁` };
    }

    if (this.player.hp <= 3) {
      return { ok: false, reason: '生命值不足以付血破锁（需 >3 HP）', events: [] };
    }
    this.player.hp -= 3;
    target.locked = false;
    events.push({ type: 'damage', target: 'player', amount: 3, hpLost: 3, blocked: 0, vfx: 'lock' });
    events.push({ type: 'unlock_die', dieId: target.id, via: 'hp' });
    this._log(`支付 3 点生命强行震碎锁链，解锁了 [${target.value}] 点骰！`);
    return { ok: true, events, summary: `付血破锁！[${target.value}] 点骰已解锁` };
  }

  canTriggerLimitBreak() {
    return (
      this.phase === 'combat' &&
      Boolean(this.hero) &&
      Boolean(this.player) &&
      this.player.limitCharge >= this.hero.limitBreak.maxCharge
    );
  }

  triggerLimitBreak() {
    if (!this.canTriggerLimitBreak()) {
      return { ok: false, reason: '极限技充能尚未达到 100%', events: [] };
    }
    this.player.limitCharge = 0;
    const lb = this.hero.limitBreak;
    const events = [{ type: 'limit_break', heroId: this.hero.id, name: lb.name }];
    let summary = '';

    if (lb.id === 'unyielding_aegis') {
      this.player.armor += 14;
      const d1 = this._spawnDie(6, { golden: true, fresh: true });
      const d2 = this._spawnDie(6, { golden: true, fresh: true });
      events.push(
        { type: 'armor', target: 'player', amount: 14 },
        { type: 'spawn_die', die: d1 },
        { type: 'spawn_die', die: d2 }
      );
      summary = '极限技【不屈圣盾】：+14 护甲并额外掷出 2 颗 6 点金骰！';
    } else if (lb.id === 'arcane_nova') {
      const dmg = this._computeDirectDamage(18, false);
      const res = this._damageEnemy(dmg, { piercing: false, source: 'fire' });
      const burnAdd = this._computeBurnToApply(3);
      this.enemy.burn += burnAdd;
      events.push(
        { type: 'damage', target: 'enemy', amount: dmg, hpLost: res.hpLost, blocked: res.blocked, vfx: 'fire' },
        { type: 'status', target: 'enemy', status: 'burn', amount: burnAdd }
      );
      if (res.phase2Triggered) {
        events.push({ type: 'boss_phase2', text: `${this.enemy.name} · 熔核暴走！` });
      }
      summary = `极限技【奥术新星】：轰出 ${dmg} 点伤害并施加 ${burnAdd} 层灼烧！`;
    } else if (lb.id === 'thousand_blades') {
      this.player.armor += 4;
      const spawned = [
        this._spawnDie(3, { golden: true, fresh: true }),
        this._spawnDie(3, { golden: true, fresh: true }),
        this._spawnDie(3, { golden: true, fresh: true }),
      ];
      events.push({ type: 'armor', target: 'player', amount: 4 });
      for (const d of spawned) events.push({ type: 'spawn_die', die: d });
      summary = '极限技【影刃千袭】：额外生成 3 颗 3 点幸运骰并 +4 护甲！';
    }

    this._log(`⚡ ${summary}`);
    let victory = false;
    if (this.enemy && this.enemy.hp <= 0) {
      victory = this._onEnemyDefeated(events);
    }

    return { ok: true, events, summary, victory };
  }

  forecastTurn() {
    const { player, enemy } = this;
    if (!enemy || this.phase !== 'combat') return null;
    const hp = enemy.hp - enemy.burn - enemy.poison;
    if (hp <= 0) return { victory: true, loss: 0 };
    const enrage = enemy.phase === 1 && enemy.phase2Intents &&
      hp <= Math.floor(enemy.maxHp * enemy.enrageHpRatio);
    const intent = enrage ? enemy.phase2Intents[0] : enemy.intent;
    const hit = intent.dmg ? Math.max(1, Math.floor(intent.dmg * (enemy.frost > 0 ? .7 : 1))) : 0;
    const kept = this.hasRelic('echo_ring') ? Math.floor(Math.max(0, player.armor - hit) / 2) : 0;
    const burn = Math.max(0, player.burn + (intent.burn || 0) - kept);
    const loss = Math.max(0, hit - player.armor) + burn + player.poison + (intent.poison || 0);
    return { loss: Math.min(player.hp, loss), lethal: loss >= player.hp };
  }

  endPlayerTurn() {
    if (this.phase !== 'combat' || !this.enemy) {
      return { ok: false, reason: '当前不在战斗阶段', events: [] };
    }

    const events = [];
    // Enemy loses previous turn armor at start of enemy turn
    this.enemy.armor = 0;

    // 1. Enemy Start-of-Turn Status DoTs (Burn decays by 1; Poison persists)
    if (this.enemy.burn > 0) {
      const burnDmg = this.enemy.burn;
      const res = this._damageEnemy(burnDmg, { piercing: true, source: 'burn' });
      this.enemy.burn = Math.max(0, this.enemy.burn - 1);
      events.push({ type: 'dot', target: 'enemy', status: 'burn', amount: burnDmg, hpLost: res.hpLost });
      if (res.phase2Triggered) {
        events.push({ type: 'boss_phase2', text: `${this.enemy.name} · 熔核暴走！` });
      }
      this._log(`🔥 灼烧灼伤 ${this.enemy.name} ${burnDmg} 点生命！`);
    }

    if (this.enemy.hp > 0 && this.enemy.poison > 0) {
      const poisonDmg = this.enemy.poison;
      const res = this._damageEnemy(poisonDmg, { piercing: true, source: 'poison' });
      events.push({ type: 'dot', target: 'enemy', status: 'poison', amount: poisonDmg, hpLost: res.hpLost });
      if (res.phase2Triggered) {
        events.push({ type: 'boss_phase2', text: `${this.enemy.name} · 熔核暴走！` });
      }
      this._log(`☠ 剧毒侵蚀 ${this.enemy.name} ${poisonDmg} 点生命！`);
    }

    if (this.enemy.hp <= 0) {
      this._onEnemyDefeated(events);
      return { ok: true, events, enemyDefeated: true, playerDefeated: false };
    }

    // 2. Execute Enemy Telegraphed Intent
    const intent = this.enemy.intent;
    const frostScale = this.enemy.frost > 0 ? 0.7 : 1;
    const scaledDmg = intent.dmg ? Math.max(1, Math.floor(intent.dmg * frostScale)) : 0;

    if (intent.armor) {
      this.enemy.armor += intent.armor;
      events.push({ type: 'armor', target: 'enemy', amount: intent.armor });
    }

    if (scaledDmg > 0) {
      const res = this._damagePlayer(scaledDmg, { piercing: false });
      events.push({
        type: 'enemy_attack',
        target: 'player',
        amount: scaledDmg,
        hpLost: res.hpLost,
        blocked: res.blocked,
        intentType: intent.type,
      });
      this._log(
        `${this.enemy.name} 发动攻击 ${scaledDmg}（护甲格挡 ${res.blocked}，损失 ${res.hpLost} 生命）`
      );
    } else if (intent.armor) {
      this._log(`${this.enemy.name} 蓄力构筑了 ${intent.armor} 点护甲！`);
    }

    if (intent.poison) {
      this.player.poison += intent.poison;
      events.push({ type: 'status', target: 'player', status: 'poison', amount: intent.poison });
    }
    if (intent.burn) {
      this.player.burn += intent.burn;
      events.push({ type: 'status', target: 'player', status: 'burn', amount: intent.burn });
    }
    if (intent.lockCount) {
      this.player.pendingLockCount += intent.lockCount;
      events.push({ type: 'status', target: 'player', status: 'lock', amount: intent.lockCount });
    }

    if (this.enemy.frost > 0) {
      this.enemy.frost = Math.max(0, this.enemy.frost - 1);
    }

    if (this.player.hp <= 0) {
      this.phase = 'gameover';
      events.push({ type: 'player_defeated' });
      this._log('💀 英雄倒在了黑曜祭坛前……');
      return { ok: true, events, enemyDefeated: false, playerDefeated: true };
    }

    // 3. Advance to Next Player Turn
    this.turn += 1;
    this.totalTurns += 1;

    // Player armor retention via Echo Ring
    if (this.hasRelic('echo_ring') && this.player.armor > 0) {
      const kept = Math.floor(this.player.armor * 0.5);
      this.player.armor = kept;
      if (kept > 0) {
        events.push({ type: 'relic', relicId: 'echo_ring', text: `回响指环保留 ${kept} 护甲` });
      }
    } else {
      this.player.armor = 0;
    }

    // Player start-of-turn DoTs
    if (this.player.burn > 0) {
      const burnDmg = this.player.burn;
      const res = this._damagePlayer(burnDmg, { piercing: false });
      this.player.burn = Math.max(0, this.player.burn - 1);
      events.push({ type: 'dot', target: 'player', status: 'burn', amount: burnDmg, hpLost: res.hpLost });
    }
    if (this.player.hp > 0 && this.player.poison > 0) {
      const poisonDmg = this.player.poison;
      const res = this._damagePlayer(poisonDmg, { piercing: true });
      this.player.poison = Math.max(0, this.player.poison - 1);
      events.push({ type: 'dot', target: 'player', status: 'poison', amount: poisonDmg, hpLost: res.hpLost });
    }

    if (this.player.hp <= 0) {
      this.phase = 'gameover';
      events.push({ type: 'player_defeated' });
      this._log('💀 持续伤害吞噬了最后的生机……');
      return { ok: true, events, enemyDefeated: false, playerDefeated: true };
    }

    // Reset per-turn flags and skill counters
    this.player.nextMultiplier = 1;
    this.player.turnFirstAttackUsed = false;
    this.player.turnSkillsUsed = 0;
    this.player.luckyPairTriggered = false;
    for (const sk of this.player.skills) {
      sk.usedCount = 0;
    }

    // Advance enemy next intent
    this.enemy.intentIndex = (this.enemy.intentIndex + 1) % this.enemy.intents.length;
    this.enemy.intent = this.enemy.intents[this.enemy.intentIndex];

    // Roll fresh dice tray
    this._rollTurnDice(0);
    events.push({ type: 'new_turn', turn: this.turn, diceCount: this.dice.length });

    return { ok: true, events, enemyDefeated: false, playerDefeated: false };
  }

  /**
   * 战术推荐引擎（按 H 或点击「智能推荐」按钮）
   */
  getRecommendedMove() {
    if (this.phase !== 'combat' || !this.enemy) return null;

    if (this.canTriggerLimitBreak()) {
      return {
        type: 'limit',
        reason: `极限技【${this.hero.limitBreak.name}】已充能完毕，推荐立即释放！`,
      };
    }

    const unlocked = this.dice.filter((d) => !d.locked);
    const locked = this.dice.filter((d) => d.locked);

    const enemyIncoming = this.enemy.intent?.dmg
      ? Math.max(1, Math.floor(this.enemy.intent.dmg * (this.enemy.frost > 0 ? 0.7 : 1)))
      : 0;
    const unblockedThreat = Math.max(0, enemyIncoming - this.player.armor);
    const needDefense = unblockedThreat >= this.player.hp * 0.35 || unblockedThreat >= this.player.hp;

    let best = null;

    for (const die of unlocked) {
      for (let i = 0; i < this.player.skills.length; i++) {
        const preview = this.previewDieOnSkill(die.id, i);
        if (!preview.ok) continue;
        const spec = this.getSkillSpecAt(i);
        let score = 0;

        // Instant lethal always wins!
        if (preview.damage >= this.enemy.hp + this.enemy.armor) {
          score += 500 + preview.damage;
        }

        // Multiplier setup early when other dice remain
        if (spec.id === 'amp_rune' && unlocked.length >= 2 && this.player.nextMultiplier === 1) {
          score += 95 - die.value * 4;
        }

        // Dice forging/splitting utilities on optimal pip values
        if (spec.id === 'lucky_anvil' && die.value <= 3) {
          score += 88 - die.value * 8;
        }
        if (spec.id === 'mana_split' && die.value >= 5) {
          score += 62;
        }
        if (spec.id === 'forge_reroll' && die.value <= 2) {
          score += 58 - die.value * 8;
        }
        if (spec.id === 'rigged_pip' && die.value <= 5 && unlocked.length >= 1) {
          score += 36;
        }

        // Offense, Status, Heal, Countdown
        score += preview.damage * 4.2;
        score += preview.burn * 5.2;
        score += preview.poison * 5.8;
        score += preview.frost * (enemyIncoming > 0 ? 8 : 2);
        score += preview.heal * (this.player.hp < this.player.maxHp ? 4.5 : 0.5);

        if (preview.willBurst) {
          score += 45;
        } else if (spec.slotRule === 'countdown') {
          score += die.value * 3.1;
        }

        // Defense value scales sharply with incoming unblocked threat
        const usefulArmor = Math.min(preview.armor, unblockedThreat + 4);
        score += usefulArmor * (needDefense ? 6.2 : 2.6);

        // Prefer matching restricted slots over wasting high dice in 'any' when 'even'/'min4' need them
        if (spec.slotRule !== 'any') score += 6;
        if (spec.reusable) score += 8;

        if (!best || score > best.score) {
          best = {
            type: 'slot',
            dieId: die.id,
            dieValue: die.value,
            skillIndex: i,
            skillName: spec.name,
            score,
            reason: `推荐将 [${die.value}] 投入【${spec.name}】：${preview.summary}`,
          };
        }
      }
    }

    if (best) return best;

    // Consider unlocking a high-value locked die using a low die or HP
    if (locked.length > 0) {
      const highLocked = [...locked].sort((a, b) => b.value - a.value)[0];
      if (unlocked.length > 0) {
        const lowSac = [...unlocked].sort((a, b) => a.value - b.value)[0];
        if (highLocked.value > lowSac.value) {
          return {
            type: 'unlock',
            dieId: highLocked.id,
            sacrificeDieId: lowSac.id,
            reason: `推荐用 [${lowSac.value}] 解锁高点数 [${highLocked.value}] 锁定骰！`,
          };
        }
      } else if (this.player.hp > 6 && highLocked.value >= 4) {
        return {
          type: 'unlock',
          dieId: highLocked.id,
          sacrificeDieId: null,
          reason: `可点击锁定骰 [${highLocked.value}] 付 3 生命破锁！`,
        };
      }
    }

    return {
      type: 'end_turn',
      reason: '本回合无更优操作，点击【结束回合】迎接敌方行动。',
    };
  }

  /**
   * 战斗胜利后三选一技能卡（若已满 6 张，传入 replaceIndex 替换，或传 'vitality' 换取 +6 生命上限与回复，或 null 跳过）
   */
  pickRewardSkill(skillId, replaceIndex = null) {
    if (this.phase !== 'reward' || this.skillDraftDone) {
      return { ok: false, reason: '当前无法领取技能奖励' };
    }

    if (skillId === 'vitality') {
      this.player.maxHp += 6;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 6);
      this._log('✨ 熔铸精魄：生命上限 +6 并回复 6 点生命！');
    } else if (skillId !== null && skillId !== undefined) {
      if (!SKILLS[skillId]) {
        return { ok: false, reason: '未知的技能卡' };
      }
      if (this.player.skills.length < MAX_ACTIVE_SKILLS) {
        this.player.skills.push(this._createSkillInstance(skillId, false));
        this._log(`🃏 获得新技能卡：【${SKILLS[skillId].name}】！`);
      } else if (
        replaceIndex !== null &&
        replaceIndex !== undefined &&
        replaceIndex >= 0 &&
        replaceIndex < this.player.skills.length
      ) {
        const oldName = getSkillSpec(
          this.player.skills[replaceIndex].id,
          this.player.skills[replaceIndex].upgraded
        ).name;
        this.player.skills[replaceIndex] = this._createSkillInstance(skillId, false);
        this._log(`🃏 以【${SKILLS[skillId].name}】替换了【${oldName}】！`);
      } else {
        return { ok: false, reason: '技能栏已满（6张），请选择需要替换的技能槽' };
      }
    } else {
      this._log('跳过技能卡选择。');
    }

    this.skillDraftDone = true;
    const advanced = this._checkRewardComplete();
    return { ok: true, advanced };
  }

  pickRewardRelic(relicId) {
    if (this.phase !== 'reward' || this.relicDraftDone) {
      return { ok: false, reason: '当前没有可领取的圣物宝箱' };
    }
    if (relicId !== null && relicId !== undefined) {
      if (!RELICS[relicId]) {
        return { ok: false, reason: '未知的圣物' };
      }
      this.addRelic(relicId);
      this._log(`💎 获得圣物：【${RELICS[relicId].name}】！`);
    }
    this.relicDraftDone = true;
    const advanced = this._checkRewardComplete();
    return { ok: true, advanced };
  }

  _checkRewardComplete() {
    if (this.skillDraftDone && this.relicDraftDone) {
      this.advanceFloor();
      return true;
    }
    return false;
  }

  campfireRest() {
    if (this.phase !== 'campfire') {
      return { ok: false, reason: '当前不在篝火锻炉' };
    }
    const healAmt = Math.max(1, Math.round(this.player.maxHp * 0.35));
    const healed = this._healPlayer(healAmt);
    this._log(`🔥 篝火休整：回复了 ${healed} 点生命（${this.player.hp}/${this.player.maxHp}）！`);
    this.advanceFloor();
    return { ok: true, healed };
  }

  forgeUpgradeSkill(skillIndex) {
    if (this.phase !== 'campfire') {
      return { ok: false, reason: '当前不在篝火锻炉' };
    }
    const inst = this.player.skills[skillIndex];
    if (!inst) {
      return { ok: false, reason: '技能槽不存在' };
    }
    if (inst.upgraded) {
      return { ok: false, reason: '该技能已锻造为黄金 + 版' };
    }
    inst.upgraded = true;
    const spec = getSkillSpec(inst.id, true);
    if (spec.slotRule === 'countdown') {
      inst.countdownLeft = spec.countdown;
    }
    this.stats.skillsUpgraded += 1;
    this._log(`⚒ 铁砧锻造成功！【${spec.name}】散发黄金光芒！`);
    this.advanceFloor();
    return { ok: true, skillName: spec.name };
  }

  advanceFloor() {
    const currentPlan = this.getCurrentFloorInfo();
    if (currentPlan?.grantDiceOnExit && this.player.diceCount < this.player.maxDice) {
      this.player.diceCount += 1;
      this._log(`🎲 跨越新幕试炼！每回合基础骰子数永久提升至 ${this.player.diceCount} 颗！`);
    }
    if (this.floor >= FLOOR_PLAN.length) {
      this.phase = 'victory';
      return { phase: this.phase, floor: this.floor };
    }
    this._enterFloor(this.floor + 1);
    return { phase: this.phase, floor: this.floor };
  }

  getSnapshot() {
    const floorInfo = this.getCurrentFloorInfo();
    return {
      phase: this.phase,
      mode: this.mode,
      dailyKey: this.dailyKey,
      seed: this.seed,
      floor: this.floor,
      totalFloors: FLOOR_PLAN.length,
      act: this.act,
      actName: ACT_NAMES[this.act] || '',
      floorTitle: floorInfo?.title || '',
      floorType: floorInfo?.type || 'battle',
      turn: this.turn,
      totalTurns: this.totalTurns,
      hero: this.hero,
      player: this.player
        ? {
            ...this.player,
            relics: [...this.player.relics],
            skills: this.player.skills.map((s) => ({ ...s })),
          }
        : null,
      enemy: this.enemy
        ? {
            ...this.enemy,
            intentText: formatIntentText(this.enemy.intent, this.enemy.frost),
          }
        : null,
      dice: this.dice.map((d) => ({ ...d })),
      pendingSkillChoices: [...this.pendingSkillChoices],
      pendingRelicChoices: [...this.pendingRelicChoices],
      skillDraftDone: this.skillDraftDone,
      relicDraftDone: this.relicDraftDone,
      stats: { ...this.stats },
      combatLog: [...this.combatLog],
    };
  }
}
