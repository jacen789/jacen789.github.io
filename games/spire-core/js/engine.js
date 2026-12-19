// Pure deterministic deckbuilder roguelike engine for 《穹塔尖兵 · SPIRE CORE》.
// 100% Node-importable with zero DOM/browser dependencies.

import {
  ACT_META,
  CARD_SPECS,
  ENCOUNTERS,
  ENEMY_SPECS,
  EVENTS,
  PILOTS,
  RELIC_SPECS,
  ROOM_META,
  getPilotCardPool,
  resolveCardSpec,
} from './data.js';

export const TOTAL_ACTS = 3;
export const FLOORS_PER_ACT = 4;
export const TOTAL_FLOORS = TOTAL_ACTS * FLOORS_PER_ACT; // 12 floors total
export const FLAT_SHOP_REMOVE_PRICE = 50;
export const MIN_DECK_SIZE = 3;

export function hashString(input) {
  let h = 2166136261 >>> 0;
  const str = String(input ?? 'spire-core');
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seedInput) {
  let state = typeof seedInput === 'number' ? (seedInput >>> 0) : hashString(seedInput);
  if (state === 0) state = 0x9e3779b9;
  return {
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(min, max) {
      if (max <= min) return min;
      return min + Math.floor(this.next() * (max - min + 1));
    },
    pick(list) {
      if (!list || list.length === 0) return null;
      return list[Math.floor(this.next() * list.length)];
    },
    shuffle(list) {
      const arr = [...list];
      for (let i = arr.length - 1; i > 0; i -= 1) {
        const j = Math.floor(this.next() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    },
  };
}

export function getDailyKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailySeed(date = new Date()) {
  return `SPIRE-DAILY-${getDailyKey(date)}`;
}

/**
 * Generate a branching 4-floor map for a given Act (1..3).
 * Row 0: 2 combat entry lanes
 * Row 1: 3 lanes (elite, event, combat — shuffled)
 * Row 2: 3 lanes (center is always campfire so every lane can rest/forge/free-remove before boss;
 *        outer lanes have shop + event/campfire)
 * Row 3: 1 centered Act Boss node
 */
export function generateActMap(act, rng) {
  const floorOffset = (act - 1) * FLOORS_PER_ACT;
  const row1Types = rng.shuffle(['elite', 'event', 'combat']);
  const outerRow2 = rng.next() < 0.5 ? ['shop', 'event'] : ['event', 'shop'];
  const row2Types = [outerRow2[0], 'campfire', outerRow2[1]];

  const nodes = [];
  const makeId = (row, col) => `a${act}-r${row}-c${col}`;

  // Row 0 (2 nodes)
  for (let col = 0; col < 2; col += 1) {
    nodes.push({
      id: makeId(0, col),
      act,
      row: 0,
      col,
      laneX: col === 0 ? 0.3 : 0.7,
      floor: floorOffset + 1,
      type: 'combat',
      visited: false,
      next: col === 0 ? [makeId(1, 0), makeId(1, 1)] : [makeId(1, 1), makeId(1, 2)],
    });
  }

  // Row 1 (3 nodes)
  for (let col = 0; col < 3; col += 1) {
    const next =
      col === 0
        ? [makeId(2, 0), makeId(2, 1)]
        : col === 1
          ? [makeId(2, 0), makeId(2, 1), makeId(2, 2)]
          : [makeId(2, 1), makeId(2, 2)];
    nodes.push({
      id: makeId(1, col),
      act,
      row: 1,
      col,
      laneX: col === 0 ? 0.18 : col === 1 ? 0.5 : 0.82,
      floor: floorOffset + 2,
      type: row1Types[col],
      visited: false,
      next,
    });
  }

  // Row 2 (3 nodes, col 1 guaranteed campfire)
  for (let col = 0; col < 3; col += 1) {
    nodes.push({
      id: makeId(2, col),
      act,
      row: 2,
      col,
      laneX: col === 0 ? 0.18 : col === 1 ? 0.5 : 0.82,
      floor: floorOffset + 3,
      type: row2Types[col],
      visited: false,
      next: [makeId(3, 1)],
    });
  }

  // Row 3 (Boss)
  nodes.push({
    id: makeId(3, 1),
    act,
    row: 3,
    col: 1,
    laneX: 0.5,
    floor: floorOffset + 4,
    type: 'boss',
    visited: false,
    next: [],
  });

  return {
    act,
    meta: ACT_META[act],
    nodes,
    currentNodeId: null,
  };
}

/**
 * Describe a card with live effective values (structured parts for UI highlighting + plain string).
 */
export function buildCardDescription(spec, eff) {
  const fx = spec.effects;
  const parts = [];

  if (fx.thermalVent) {
    const dmg = eff.thermalDamage ?? 0;
    const blk = eff.thermalBlock ?? 0;
    parts.push({
      text: `每层过载对全体造成 ${fx.thermalVent.dmgPerCharge} 伤、获 ${fx.thermalVent.blockPerCharge} 格挡（当前全体 `,
      tone: 'normal',
    });
    parts.push({ text: `${dmg}`, tone: dmg > 0 ? 'boosted' : 'normal' });
    parts.push({ text: ' 伤 / ', tone: 'normal' });
    parts.push({ text: `${blk}`, tone: blk > 0 ? 'boosted' : 'normal' });
    parts.push({ text: ' 盾），过载减半。', tone: 'normal' });
    return parts;
  }

  if (fx.doubleBlock) {
    parts.push({ text: '当前格挡翻倍（立即 +', tone: 'normal' });
    parts.push({ text: `${eff.block ?? 0}`, tone: (eff.block ?? 0) > 0 ? 'boosted' : 'normal' });
    parts.push({ text: ' 格挡）。', tone: 'normal' });
    return parts;
  }

  if (fx.upgradeCombatAll) {
    parts.push({ text: '本场战斗中所有手牌、抽牌堆与弃牌堆卡牌临时升格(+)。', tone: 'normal' });
    return parts;
  }

  if (fx.block !== undefined || fx.chargeBlockPer) {
    parts.push({ text: '获得 ', tone: 'normal' });
    parts.push({ text: `${eff.block}`, tone: eff.blockState });
    parts.push({ text: ' 格挡', tone: 'normal' });
    if (fx.chargeBlockPer) {
      parts.push({ text: `（含过载×${fx.chargeBlockPer}）`, tone: 'muted' });
    }
    parts.push({ text: '。', tone: 'normal' });
  }

  if (fx.bodySlam) {
    parts.push({ text: '造成等同当前格挡的 ', tone: 'normal' });
    parts.push({ text: `${eff.damage}`, tone: eff.damageState });
    parts.push({ text: ' 点伤害。', tone: 'normal' });
  } else if (fx.finisherDamage) {
    parts.push({ text: '本回合每打出 1 张攻击牌造成 ', tone: 'normal' });
    parts.push({ text: `${eff.damage}`, tone: eff.damageState });
    parts.push({ text: ` 伤（当前 ${eff.hits} 次 = ${eff.totalDamage}）。`, tone: 'normal' });
  } else if (fx.damage !== undefined) {
    const scope = spec.target === 'all_enemies' ? '对全体敌人造成 ' : '造成 ';
    parts.push({ text: scope, tone: 'normal' });
    parts.push({ text: `${eff.damage}`, tone: eff.damageState });
    if ((eff.hits || 1) > 1) {
      parts.push({ text: `×${eff.hits}`, tone: eff.damageState });
    }
    parts.push({ text: ' 伤害', tone: 'normal' });
    if (fx.strMult && fx.strMult > 1) {
      parts.push({ text: `（力量×${fx.strMult}）`, tone: 'muted' });
    }
    if (fx.chargeDamagePer) {
      parts.push({ text: `（每层过载+${fx.chargeDamagePer}）`, tone: 'muted' });
    }
    parts.push({ text: '。', tone: 'normal' });
  }

  if (fx.vulnerable) {
    parts.push({
      text: `${spec.target === 'all_enemies' ? '全体' : '施加'} ${fx.vulnerable} 层易伤。`,
      tone: 'normal',
    });
  }
  if (fx.weak) {
    parts.push({
      text: `${spec.target === 'all_enemies' ? '全体' : '施加'} ${fx.weak} 层虚弱。`,
      tone: 'normal',
    });
  }
  if (fx.poison) {
    parts.push({ text: '施加 ', tone: 'normal' });
    parts.push({ text: `${eff.poison}`, tone: eff.poison > fx.poison ? 'boosted' : 'normal' });
    parts.push({ text: ' 层剧毒。', tone: 'normal' });
  }
  if (fx.poisonMult) {
    parts.push({ text: `使目标当前剧毒变为 ${fx.poisonMult} 倍。`, tone: 'normal' });
  }
  if (fx.addShivs) {
    parts.push({ text: `将 ${fx.addShivs} 张 0 费「影光短刃」加入手牌。`, tone: 'normal' });
  }
  if (fx.charge) {
    parts.push({ text: `获得 ${fx.charge} 层过载。`, tone: 'normal' });
  }
  if (fx.strength) {
    parts.push({ text: `获得 +${fx.strength} 力量。`, tone: 'normal' });
  }
  if (fx.dexterity) {
    parts.push({ text: `获得 +${fx.dexterity} 敏捷。`, tone: 'normal' });
  }
  if (fx.metallicize) {
    parts.push({ text: `回合结束自动获得 ${fx.metallicize} 格挡。`, tone: 'normal' });
  }
  if (fx.barricade) {
    parts.push({ text: '回合开始时格挡不再清零。', tone: 'normal' });
  }
  if (fx.poisonPerTurn) {
    parts.push({ text: `每回合开始对全体施加 ${fx.poisonPerTurn} 层剧毒。`, tone: 'normal' });
  }
  if (fx.shivBonus) {
    parts.push({ text: `所有「影光短刃」伤害 +${fx.shivBonus}。`, tone: 'normal' });
  }
  if (fx.chargePerTurn) {
    parts.push({ text: `每回合开始自动获得 +${fx.chargePerTurn} 层过载。`, tone: 'normal' });
  }
  if (fx.echoPerTurn) {
    parts.push({ text: `每回合打出的第 1 张攻击/技能牌触发两次。`, tone: 'normal' });
  }
  if (fx.energy) {
    parts.push({ text: `获得 +${fx.energy} 能量。`, tone: 'normal' });
  }
  if (fx.nextTurnEnergy) {
    parts.push({ text: `下回合额外 +${fx.nextTurnEnergy} 能量。`, tone: 'normal' });
  }
  if (fx.draw) {
    parts.push({ text: `抽 ${fx.draw} 张牌。`, tone: 'normal' });
  }
  if (fx.cleanse) {
    parts.push({ text: '清除自身易伤/虚弱。', tone: 'normal' });
  }
  if (fx.heal) {
    parts.push({ text: `回复 ${fx.heal} HP。`, tone: 'normal' });
  }
  if (spec.exhaust) {
    parts.push({ text: '消耗。', tone: 'muted' });
  }

  return parts;
}

export class SpireCoreGame {
  constructor() {
    this.uidCounter = 1;
    this.mode = 'standard';
    this.seed = '';
    this.dailyKey = null;
    this.rng = createRng('spire-core-init');
    this.pilotId = 'vanguard';
    this.phase = 'map'; // 'map' | 'combat' | 'reward' | 'campfire' | 'shop' | 'event' | 'victory' | 'defeat'
    this.act = 1;
    this.floor = 0;
    this.map = null;
    this.player = null;
    this.deck = [];
    this.relics = [];
    this.combat = null;
    this.reward = null;
    this.campfire = null;
    this.shop = null;
    this.eventState = null;
    this.seenEvents = new Set();
    this.lastBanner = { tone: 'idle', text: '选择起始路径，开启 12 层三幕星塔攀登。' };
    this.stats = {
      combatsWon: 0,
      elitesDefeated: 0,
      bossesDefeated: 0,
      cardsPlayed: 0,
      mulligansUsed: 0,
      cardsRemoved: 0,
      cardsUpgraded: 0,
      totalDamageDealt: 0,
      maxSingleHit: 0,
    };
    this.startRun('vanguard', { mode: 'standard', seed: 'SPIRE-INIT-1' });
  }

  _nextUid(prefix = 'id') {
    const n = this.uidCounter;
    this.uidCounter += 1;
    return `${prefix}_${n}`;
  }

  _createCardInstance(cardId, upgraded = false) {
    if (!CARD_SPECS[cardId]) {
      throw new Error(`Invalid card id: ${cardId}`);
    }
    return {
      uid: this._nextUid('card'),
      id: cardId,
      upgraded: Boolean(upgraded),
    };
  }

  hasRelic(relicId) {
    return this.relics.includes(relicId);
  }

  addRelic(relicId) {
    if (!RELIC_SPECS[relicId] || this.hasRelic(relicId)) return false;
    this.relics.push(relicId);
    if (relicId === 'fusion_reactor' || relicId === 'overdrive_prism') {
      this.player.baseEnergy += 1;
    }
    return true;
  }

  startRun(pilotId = 'vanguard', { mode = 'standard', seed = null, date = new Date() } = {}) {
    const pilot = PILOTS[pilotId] || PILOTS.vanguard;
    this.uidCounter = 1;
    this.pilotId = pilot.id;
    this.mode = mode === 'daily' ? 'daily' : 'standard';
    if (this.mode === 'daily') {
      this.dailyKey = getDailyKey(date);
      this.seed = seed || `${getDailySeed(date)}-${pilot.id}`;
    } else {
      this.dailyKey = null;
      this.seed = seed || `SPIRE-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    }
    this.rng = createRng(this.seed);
    this.act = 1;
    this.floor = 0;
    this.phase = 'map';
    this.player = {
      hp: pilot.maxHp,
      maxHp: pilot.maxHp,
      gold: pilot.startGold,
      baseEnergy: pilot.baseEnergy,
    };
    this.deck = pilot.deck.map((id) => this._createCardInstance(id, false));
    this.relics = [];
    this.addRelic(pilot.startRelic);
    this.combat = null;
    this.reward = null;
    this.campfire = null;
    this.shop = null;
    this.eventState = null;
    this.seenEvents = new Set();
    this.stats = {
      combatsWon: 0,
      elitesDefeated: 0,
      bossesDefeated: 0,
      cardsPlayed: 0,
      mulligansUsed: 0,
      cardsRemoved: 0,
      cardsUpgraded: 0,
      totalDamageDealt: 0,
      maxSingleHit: 0,
    };
    this.map = generateActMap(1, this.rng);
    this.lastBanner = {
      tone: 'idle',
      text: `${pilot.name}已部署！选择第一幕入口节点，向第 12 层穹顶主脑进发。`,
    };
    return this.getSnapshot();
  }

  getAvailableNextNodes() {
    if (!this.map) return [];
    if (!this.map.currentNodeId) {
      return this.map.nodes.filter((n) => n.row === 0).map((n) => n.id);
    }
    const curr = this.map.nodes.find((n) => n.id === this.map.currentNodeId);
    return curr ? [...curr.next] : [];
  }

  enterNode(nodeId) {
    if (this.phase !== 'map') {
      return { ok: false, reason: '当前不在星塔地图阶段。' };
    }
    const allowed = this.getAvailableNextNodes();
    if (!allowed.includes(nodeId)) {
      return { ok: false, reason: '该节点无法从当前路径到达。' };
    }
    const node = this.map.nodes.find((n) => n.id === nodeId);
    if (!node) return { ok: false, reason: '未找到目标节点。' };

    node.visited = true;
    this.map.currentNodeId = node.id;
    this.floor = node.floor;

    if (node.type === 'combat' || node.type === 'elite' || node.type === 'boss') {
      const pool = ENCOUNTERS[this.act][node.type === 'combat' ? 'normal' : node.type];
      const enemyIds = this.rng.pick(pool);
      this.startCombat(node.type, enemyIds);
      return { ok: true, roomType: node.type };
    }
    if (node.type === 'campfire') {
      this._enterCampfire();
      return { ok: true, roomType: 'campfire' };
    }
    if (node.type === 'shop') {
      this._enterShop();
      return { ok: true, roomType: 'shop' };
    }
    if (node.type === 'event') {
      this._enterEvent();
      return { ok: true, roomType: 'event' };
    }
    return { ok: false, reason: '未知房间类型。' };
  }

  // ==================== COMBAT ENGINE ====================

  startCombat(roomType = 'combat', enemyIds = ['scrap_drone']) {
    const enemies = enemyIds.map((eid) => {
      const spec = ENEMY_SPECS[eid];
      const hp = this.rng.int(spec.hp[0], spec.hp[1]);
      return {
        uid: this._nextUid('enemy'),
        id: spec.id,
        name: spec.name,
        en: spec.en,
        role: spec.role,
        art: spec.art,
        hp,
        maxHp: hp,
        block: 0,
        strength: this.hasRelic('overdrive_prism') ? 1 : 0,
        weak: 0,
        vulnerable: 0,
        poison: 0,
        intentIndex: 0,
        intent: { ...spec.intents[0] },
        alive: true,
      };
    });

    const drawPile = this.rng.shuffle(
      this.deck.map((c) => ({ uid: c.uid, id: c.id, upgraded: c.upgraded }))
    );

    const mulligansMax = this.hasRelic('tactical_quantum') ? 2 : 1;
    const baseEnergy = this.player.baseEnergy;
    const turn1BonusEnergy = this.hasRelic('brass_lantern') ? 1 : 0;

    this.combat = {
      roomType,
      turn: 1,
      energy: baseEnergy + turn1BonusEnergy,
      maxEnergy: baseEnergy,
      nextTurnEnergy: 0,
      block: this.hasRelic('titanium_anchor') ? 10 : 0,
      strength: 0,
      dexterity: 0,
      weak: 0,
      vulnerable: 0,
      metallicize: 0,
      barricade: false,
      charge: 0,
      chargePerTurn: 0,
      poisonPerTurn: 0,
      shivBonus: 0,
      echoPerTurn: 0,
      echoRemaining: 0,
      cardsPlayedThisTurn: 0,
      attacksPlayedThisTurn: 0,
      mulligansMax,
      mulligansLeft: mulligansMax,
      drawPile,
      hand: [],
      discardPile: [],
      exhaustPile: [],
      enemies,
      selectedTargetUid: enemies[0]?.uid || null,
      events: [],
    };

    if (this.hasRelic('aegis_dynamo')) {
      this.combat.block += 5;
    }

    const baseDraw = this.hasRelic('tactical_quantum') ? 6 : 5;
    const turn1Extra = this.hasRelic('optic_visor') ? 2 : 0;
    this._drawCards(baseDraw + turn1Extra);

    this.phase = 'combat';
    const roomLabel = ROOM_META[roomType]?.name || '遭遇战';
    this.lastBanner = {
      tone: roomType === 'boss' ? 'danger' : 'active',
      text: `第 ${this.floor} 层 · ${roomLabel}开始！可随时使用免费「战术调牌 (M)」优化起手。`,
    };
  }

  _drawCards(count) {
    const drawn = [];
    if (!this.combat) return drawn;
    for (let i = 0; i < count; i += 1) {
      if (this.combat.hand.length >= 10) break;
      if (this.combat.drawPile.length === 0) {
        if (this.combat.discardPile.length === 0) break;
        this.combat.drawPile = this.rng.shuffle(this.combat.discardPile);
        this.combat.discardPile = [];
      }
      const next = this.combat.drawPile.pop();
      if (next) {
        this.combat.hand.push(next);
        drawn.push(next);
      }
    }
    return drawn;
  }

  selectTarget(enemyUid) {
    if (!this.combat) return false;
    const found = this.combat.enemies.find((e) => e.uid === enemyUid && e.alive);
    if (!found) return false;
    this.combat.selectedTargetUid = found.uid;
    return true;
  }

  cycleTarget() {
    if (!this.combat) return null;
    const living = this.combat.enemies.filter((e) => e.alive);
    if (living.length === 0) return null;
    const idx = living.findIndex((e) => e.uid === this.combat.selectedTargetUid);
    const next = living[(idx + 1) % living.length];
    this.combat.selectedTargetUid = next.uid;
    return next.uid;
  }

  getSelectedEnemy() {
    if (!this.combat) return null;
    let target = this.combat.enemies.find((e) => e.uid === this.combat.selectedTargetUid && e.alive);
    if (!target) {
      target = this.combat.enemies.find((e) => e.alive) || null;
      this.combat.selectedTargetUid = target ? target.uid : null;
    }
    return target;
  }

  computeEnemyIntentDamage(enemy) {
    if (!enemy || !enemy.alive || !enemy.intent || !enemy.intent.damage) {
      return { perHit: 0, hits: 0, total: 0 };
    }
    const hits = enemy.intent.hits || 1;
    let perHit = enemy.intent.damage + enemy.strength;
    if (enemy.weak > 0) perHit = Math.floor(perHit * 0.75);
    if (this.combat && this.combat.vulnerable > 0) perHit = Math.floor(perHit * 1.5);
    perHit = Math.max(0, perHit);
    return { perHit, hits, total: perHit * hits };
  }

  computeIncomingThreat() {
    if (!this.combat) {
      return {
        rawIncoming: 0,
        projectedBlock: 0,
        autoEndBlock: 0,
        netHpLoss: 0,
        remainingHp: this.player ? this.player.hp : 0,
        isLethal: false,
        isFullyBlocked: false,
        perEnemy: [],
      };
    }
    let rawIncoming = 0;
    const perEnemy = this.combat.enemies.map((enemy) => {
      const dmg = this.computeEnemyIntentDamage(enemy);
      rawIncoming += dmg.total;
      return { uid: enemy.uid, ...dmg };
    });

    const metalBlock = this.combat.metallicize;
    const cryoBlock =
      this.combat.block + metalBlock === 0 && this.hasRelic('cryo_cell') ? 6 : 0;
    const autoEndBlock = metalBlock + cryoBlock;
    const projectedBlock = this.combat.block + autoEndBlock;
    const netHpLoss = Math.max(0, rawIncoming - projectedBlock);
    const remainingHp = Math.max(0, this.player.hp - netHpLoss);
    const isLethal = rawIncoming > 0 && netHpLoss >= this.player.hp;
    const isFullyBlocked = rawIncoming > 0 && netHpLoss === 0;

    return {
      rawIncoming,
      projectedBlock,
      autoEndBlock,
      netHpLoss,
      remainingHp,
      isLethal,
      isFullyBlocked,
      perEnemy,
    };
  }

  computeEffectiveCard(cardInstance, targetOverride = null) {
    const spec = resolveCardSpec(cardInstance);
    const fx = spec.effects;
    const c = this.combat;
    const target = targetOverride || (c ? this.getSelectedEnemy() : null);

    // Block calculation
    let baseBlock = 0;
    let block = 0;
    let blockState = 'normal';
    if (fx.doubleBlock) {
      baseBlock = c ? c.block : 0;
      block = baseBlock;
      blockState = block > 0 ? 'boosted' : 'normal';
    } else if (fx.block !== undefined || fx.chargeBlockPer) {
      baseBlock = (fx.block || 0) + (fx.chargeBlockPer && c ? c.charge * fx.chargeBlockPer : 0);
      block = baseBlock + (c ? c.dexterity : 0);
      if (this.hasRelic('aegis_dynamo') && spec.type === 'skill') {
        block += 2;
      }
      block = Math.max(0, block);
      const refBase = fx.block || 0;
      if (block > refBase) blockState = 'boosted';
      else if (block < refBase) blockState = 'weakened';
    }

    // Damage calculation
    let baseDamage = 0;
    let damage = 0;
    let hits = fx.hits || 1;
    let damageState = 'normal';
    let hasDamage = false;

    if (fx.bodySlam) {
      hasDamage = true;
      baseDamage = c ? c.block : 0;
      damage = baseDamage + (c ? c.strength : 0);
    } else if (fx.finisherDamage) {
      hasDamage = true;
      baseDamage = fx.finisherDamage;
      damage = baseDamage + (c ? c.strength : 0);
      hits = c ? c.attacksPlayedThisTurn : 0;
    } else if (fx.damage !== undefined) {
      hasDamage = true;
      baseDamage = fx.damage;
      const shivAdd = fx.isShiv && c ? c.shivBonus : 0;
      const chargeAdd = fx.chargeDamagePer && c ? c.charge * fx.chargeDamagePer : 0;
      const strAdd = c ? c.strength * (fx.strMult || 1) : 0;
      damage = baseDamage + shivAdd + chargeAdd + strAdd;
    }

    if (hasDamage) {
      if (c && c.weak > 0) damage = Math.floor(damage * 0.75);
      if (spec.target === 'enemy' && target && target.vulnerable > 0) {
        damage = Math.floor(damage * 1.5);
      } else if (spec.target === 'all_enemies' && c) {
        const refEnemy = c.enemies.find((e) => e.alive);
        if (refEnemy && refEnemy.vulnerable > 0) {
          damage = Math.floor(damage * 1.5);
        }
      }
      damage = Math.max(0, damage);
      if (damage > baseDamage) damageState = 'boosted';
      else if (damage < baseDamage) damageState = 'weakened';
    }

    // Thermal Vent special preview
    let thermalDamage = 0;
    let thermalBlock = 0;
    if (fx.thermalVent) {
      const ch = c ? c.charge : 0;
      thermalDamage = ch * fx.thermalVent.dmgPerCharge;
      if (c && c.weak > 0) thermalDamage = Math.floor(thermalDamage * 0.75);
      thermalBlock = ch > 0
        ? Math.max(0, ch * fx.thermalVent.blockPerCharge + (c ? c.dexterity : 0) + (this.hasRelic('aegis_dynamo') ? 2 : 0))
        : 0;
    }

    const totalDamage = fx.thermalVent ? thermalDamage : hasDamage ? damage * hits : 0;
    const poison = fx.poison ? fx.poison + (this.hasRelic('venom_amp') ? 2 : 0) : 0;
    const wouldKillTarget = Boolean(
      target &&
      target.alive &&
      totalDamage > 0 &&
      (spec.target === 'enemy' || spec.target === 'all_enemies') &&
      totalDamage >= target.hp + target.block
    );

    const eff = {
      cost: spec.cost,
      damage,
      baseDamage,
      hits,
      totalDamage,
      damageState,
      block,
      baseBlock,
      blockState,
      poison,
      thermalDamage,
      thermalBlock,
      wouldKillTarget,
    };

    const parts = buildCardDescription(spec, eff);
    return {
      spec,
      ...eff,
      parts,
      description: parts.map((p) => p.text).join(''),
    };
  }

  /**
   * Once-per-turn FREE Tactical Mulligan: discard 1 bricked card and draw 1 fresh card for 0 Energy.
   */
  tacticalMulligan(cardUid) {
    if (this.phase !== 'combat' || !this.combat) {
      return { ok: false, reason: '仅可在战斗中使用战术调牌。' };
    }
    if (this.combat.mulligansLeft <= 0) {
      return { ok: false, reason: '本回合战术调牌次数已用完。' };
    }
    const idx = this.combat.hand.findIndex((c) => c.uid === cardUid);
    if (idx < 0) {
      return { ok: false, reason: '未在手牌中找到该卡牌。' };
    }

    const [discarded] = this.combat.hand.splice(idx, 1);
    this.combat.mulligansLeft -= 1;
    this.stats.mulligansUsed += 1;

    // Draw BEFORE pushing discarded if other cards exist so player doesn't immediately redraw the exact same card!
    let drawn = null;
    if (this.combat.drawPile.length === 0 && this.combat.discardPile.length > 0) {
      this.combat.drawPile = this.rng.shuffle(this.combat.discardPile);
      this.combat.discardPile = [];
    }
    if (this.combat.drawPile.length > 0) {
      drawn = this.combat.drawPile.pop();
      this.combat.hand.push(drawn);
      this.combat.discardPile.push(discarded);
    } else {
      // Only card remaining in entire deck/discard — put it in discard then redraw it safely
      this.combat.discardPile.push(discarded);
      const arr = this._drawCards(1);
      drawn = arr[0] || null;
    }

    const discSpec = resolveCardSpec(discarded);
    const drawSpec = drawn ? resolveCardSpec(drawn) : null;
    this.combat.events = [{ kind: 'mulligan', discarded: discSpec.name, drawn: drawSpec?.name || '' }];
    this.lastBanner = {
      tone: 'teal',
      text: `战术调牌：弃置「${discSpec.name}」并免费抽入「${drawSpec ? drawSpec.name : '无牌'}」（剩余 ${this.combat.mulligansLeft} 次）。`,
    };
    return { ok: true, discarded, drawn };
  }

  canPlayCard(cardUid) {
    if (this.phase !== 'combat' || !this.combat) return false;
    const card = this.combat.hand.find((c) => c.uid === cardUid);
    if (!card) return false;
    const spec = resolveCardSpec(card);
    return this.combat.energy >= spec.cost;
  }

  _dealDamageToEnemy(enemy, rawAmount, events, { bypassBlock = false, source = 'attack' } = {}) {
    if (!enemy || !enemy.alive || rawAmount <= 0) return 0;
    let remaining = Math.max(0, Math.floor(rawAmount));
    let blocked = 0;
    if (!bypassBlock && enemy.block > 0) {
      blocked = Math.min(enemy.block, remaining);
      enemy.block -= blocked;
      remaining -= blocked;
    }
    if (remaining > 0) {
      enemy.hp = Math.max(0, enemy.hp - remaining);
      this.stats.totalDamageDealt += remaining;
      if (remaining > this.stats.maxSingleHit) {
        this.stats.maxSingleHit = remaining;
      }
    }
    events.push({
      kind: 'enemy_damage',
      targetUid: enemy.uid,
      amount: remaining,
      blocked,
      source,
    });
    if (enemy.hp <= 0 && enemy.alive) {
      enemy.alive = false;
      events.push({ kind: 'enemy_killed', targetUid: enemy.uid, name: enemy.name });
    }
    return remaining;
  }

  _applyCardEffectsOnce(spec, target, events) {
    const c = this.combat;
    const fx = spec.effects;
    const living = c.enemies.filter((e) => e.alive);
    if (living.length === 0) return;

    const resolvedTarget = target && target.alive ? target : living[0];

    // 1. Block / Double Block
    if (fx.doubleBlock) {
      const gained = c.block;
      c.block += gained;
      if (gained > 0) events.push({ kind: 'player_block', amount: gained });
    } else if (fx.block !== undefined || fx.chargeBlockPer) {
      let blk = (fx.block || 0) + (fx.chargeBlockPer ? c.charge * fx.chargeBlockPer : 0) + c.dexterity;
      if (this.hasRelic('aegis_dynamo') && spec.type === 'skill') blk += 2;
      blk = Math.max(0, blk);
      c.block += blk;
      if (blk > 0) events.push({ kind: 'player_block', amount: blk });
    }

    // 2. Thermal Vent
    if (fx.thermalVent) {
      const ch = c.charge;
      if (ch > 0) {
        let blk = Math.max(
          0,
          ch * fx.thermalVent.blockPerCharge + c.dexterity + (this.hasRelic('aegis_dynamo') ? 2 : 0)
        );
        c.block += blk;
        if (blk > 0) events.push({ kind: 'player_block', amount: blk });
        for (const en of c.enemies.filter((e) => e.alive)) {
          let dmg = ch * fx.thermalVent.dmgPerCharge;
          if (c.weak > 0) dmg = Math.floor(dmg * 0.75);
          if (en.vulnerable > 0) dmg = Math.floor(dmg * 1.5);
          this._dealDamageToEnemy(en, dmg, events, { source: 'zap' });
        }
        c.charge = Math.floor(ch / 2);
      }
    }

    // 3. Direct Damage
    if (fx.bodySlam || fx.finisherDamage || fx.damage !== undefined) {
      const hits = fx.finisherDamage ? Math.max(0, c.attacksPlayedThisTurn - 1) : (fx.hits || 1);
      // Note: for Finisher, attacksPlayedThisTurn was ALREADY incremented for Finisher itself;
      // in STS Finisher counts OTHER attacks played this turn (or if we check prior attacks, let's count prior attacks!).
      // Wait: if someone plays Strike then Finisher, attacksPlayedThisTurn is 2; prior attacks = 1.
      // Let's make Finisher count ALL attacks played this turn including Finisher? No, in preview BEFORE playing,
      // `computeEffectiveCard` shows `hits = combat.attacksPlayedThisTurn`! So before playing Finisher after 2 Strikes,
      // preview shows `2 次`, and when Finisher is played, `attacksPlayedThisTurn` was incremented by 1 -> `attacksPlayedThisTurn - 1 === 2`,
      // matching preview 100%!
      const targets =
        spec.target === 'all_enemies'
          ? c.enemies.filter((e) => e.alive)
          : resolvedTarget && resolvedTarget.alive
            ? [resolvedTarget]
            : [];

      for (let h = 0; h < hits; h += 1) {
        for (const en of targets) {
          if (!en.alive) continue;
          let dmg = 0;
          if (fx.bodySlam) {
            dmg = c.block + c.strength;
          } else if (fx.finisherDamage) {
            dmg = fx.finisherDamage + c.strength;
          } else {
            const shivAdd = fx.isShiv ? c.shivBonus : 0;
            const chargeAdd = fx.chargeDamagePer ? c.charge * fx.chargeDamagePer : 0;
            dmg = fx.damage + shivAdd + chargeAdd + c.strength * (fx.strMult || 1);
          }
          if (c.weak > 0) dmg = Math.floor(dmg * 0.75);
          if (en.vulnerable > 0) dmg = Math.floor(dmg * 1.5);
          this._dealDamageToEnemy(en, Math.max(0, dmg), events, {
            source: spec.pilot === 'savant' ? 'zap' : 'attack',
          });
        }
      }
    }

    // 4. Debuffs / Poison / Catalyst
    const debuffTargets =
      spec.target === 'all_enemies'
        ? c.enemies.filter((e) => e.alive)
        : resolvedTarget && resolvedTarget.alive
          ? [resolvedTarget]
          : [];

    if (fx.vulnerable) {
      for (const en of debuffTargets) {
        en.vulnerable += fx.vulnerable;
        events.push({ kind: 'enemy_debuff', targetUid: en.uid, label: `易伤 +${fx.vulnerable}` });
      }
    }
    if (fx.weak) {
      for (const en of debuffTargets) {
        en.weak += fx.weak;
        events.push({ kind: 'enemy_debuff', targetUid: en.uid, label: `虚弱 +${fx.weak}` });
      }
    }
    if (fx.poison) {
      const bonus = this.hasRelic('venom_amp') ? 2 : 0;
      const amt = fx.poison + bonus;
      for (const en of debuffTargets) {
        en.poison += amt;
        events.push({ kind: 'enemy_poison', targetUid: en.uid, amount: amt });
      }
    }
    if (fx.poisonMult && resolvedTarget && resolvedTarget.alive && resolvedTarget.poison > 0) {
      const added = resolvedTarget.poison * (fx.poisonMult - 1);
      resolvedTarget.poison += added;
      events.push({ kind: 'enemy_poison', targetUid: resolvedTarget.uid, amount: added });
    }

    // 5. Buffs / Powers / Resources
    if (fx.charge) {
      c.charge += fx.charge;
      events.push({ kind: 'player_buff', label: `过载 +${fx.charge}` });
    }
    if (fx.strength) {
      c.strength += fx.strength;
      events.push({ kind: 'player_buff', label: `力量 +${fx.strength}` });
    }
    if (fx.dexterity) {
      c.dexterity += fx.dexterity;
      events.push({ kind: 'player_buff', label: `敏捷 +${fx.dexterity}` });
    }
    if (fx.metallicize) {
      c.metallicize += fx.metallicize;
      events.push({ kind: 'player_buff', label: `镀层 +${fx.metallicize}` });
    }
    if (fx.barricade) {
      c.barricade = true;
      events.push({ kind: 'player_buff', label: '绝对壁垒' });
    }
    if (fx.poisonPerTurn) {
      c.poisonPerTurn += fx.poisonPerTurn;
      events.push({ kind: 'player_buff', label: `蚀毒 +${fx.poisonPerTurn}/回合` });
    }
    if (fx.shivBonus) {
      c.shivBonus += fx.shivBonus;
      events.push({ kind: 'player_buff', label: `短刃 +${fx.shivBonus}伤` });
    }
    if (fx.chargePerTurn) {
      c.chargePerTurn += fx.chargePerTurn;
      events.push({ kind: 'player_buff', label: `通量 +${fx.chargePerTurn}/回合` });
    }
    if (fx.echoPerTurn) {
      c.echoPerTurn += fx.echoPerTurn;
      c.echoRemaining += fx.echoPerTurn;
      events.push({ kind: 'player_buff', label: '等离子回响激活' });
    }
    if (fx.energy) {
      c.energy += fx.energy;
      events.push({ kind: 'player_buff', label: `+${fx.energy} 能量` });
    }
    if (fx.nextTurnEnergy) {
      c.nextTurnEnergy += fx.nextTurnEnergy;
      events.push({ kind: 'player_buff', label: `下回合 +${fx.nextTurnEnergy} 能量` });
    }
    if (fx.cleanse) {
      c.weak = 0;
      c.vulnerable = 0;
      events.push({ kind: 'player_buff', label: '负面净化' });
    }
    if (fx.heal) {
      const before = this.player.hp;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + fx.heal);
      const gained = this.player.hp - before;
      if (gained > 0) events.push({ kind: 'player_heal', amount: gained });
    }
    if (fx.upgradeCombatAll) {
      for (const pile of [c.hand, c.drawPile, c.discardPile]) {
        for (const item of pile) item.upgraded = true;
      }
      events.push({ kind: 'player_buff', label: '全牌临时升格+' });
    }
    if (fx.addShivs) {
      for (let i = 0; i < fx.addShivs; i += 1) {
        if (c.hand.length >= 10) break;
        c.hand.push(this._createCardInstance('shiv', false));
      }
      events.push({ kind: 'player_buff', label: `+${fx.addShivs} 影光短刃` });
    }
    if (fx.draw) {
      this._drawCards(fx.draw);
    }
  }

  playCard(cardUid, targetUid = null) {
    if (this.phase !== 'combat' || !this.combat) {
      return { ok: false, reason: '当前不在战斗中。' };
    }
    const c = this.combat;
    const idx = c.hand.findIndex((item) => item.uid === cardUid);
    if (idx < 0) return { ok: false, reason: '手牌中不存在该卡牌。' };

    const card = c.hand[idx];
    const spec = resolveCardSpec(card);
    if (c.energy < spec.cost) {
      return { ok: false, reason: `能量不足（需要 ${spec.cost} 能量）。` };
    }

    if (targetUid) this.selectTarget(targetUid);
    const target = this.getSelectedEnemy();

    c.hand.splice(idx, 1);
    c.energy -= spec.cost;
    c.cardsPlayedThisTurn += 1;
    this.stats.cardsPlayed += 1;
    if (spec.type === 'attack') {
      c.attacksPlayedThisTurn += 1;
    }

    const events = [{ kind: 'card_played', cardId: spec.id, cardType: spec.type, name: spec.name }];

    let casts = 1;
    if (c.echoRemaining > 0 && (spec.type === 'attack' || spec.type === 'skill')) {
      c.echoRemaining -= 1;
      casts = 2;
      events.push({ kind: 'echo', name: spec.name });
    }

    for (let cast = 0; cast < casts; cast += 1) {
      this._applyCardEffectsOnce(spec, target, events);
      if (c.enemies.every((e) => !e.alive)) break;
    }

    // Card destination after resolution
    if (spec.type === 'power' || spec.exhaust) {
      c.exhaustPile.push(card);
      if (spec.exhaust) events.push({ kind: 'exhaust', name: spec.name });
    } else {
      c.discardPile.push(card);
    }

    // Relic triggers on card play
    if (this.hasRelic('arc_capacitor') && c.cardsPlayedThisTurn === 3) {
      c.energy += 1;
      events.push({ kind: 'relic_trigger', relicId: 'arc_capacitor', label: '电弧电容 +1⚡ 全体4伤' });
      for (const en of c.enemies.filter((e) => e.alive)) {
        this._dealDamageToEnemy(en, 4, events, { source: 'zap' });
      }
    }

    if (spec.type === 'attack' && c.attacksPlayedThisTurn % 3 === 0) {
      if (this.hasRelic('pulse_gyro')) {
        c.block += 5;
        events.push({ kind: 'relic_trigger', relicId: 'pulse_gyro', label: '脉冲陀螺 +5盾' });
      }
      if (this.hasRelic('kunai_core')) {
        c.dexterity += 1;
        events.push({ kind: 'relic_trigger', relicId: 'kunai_core', label: '迅影连核 +1敏捷' });
      }
      if (this.hasRelic('shuriken_core')) {
        c.strength += 1;
        events.push({ kind: 'relic_trigger', relicId: 'shuriken_core', label: '破阵飞刃 +1力量' });
      }
    }

    // Re-sync target if current died
    this.getSelectedEnemy();
    c.events = events;

    if (c.enemies.every((e) => !e.alive)) {
      this._finishCombatVictory();
      return { ok: true, combatEnded: true, outcome: this.phase, events };
    }

    this.lastBanner = {
      tone: 'active',
      text: `打出「${spec.name}」${casts > 1 ? '（等离子回响双发！）' : ''}，剩余能量 ${c.energy}/${c.maxEnergy}。`,
    };
    return { ok: true, combatEnded: false, events };
  }

  endTurn() {
    if (this.phase !== 'combat' || !this.combat) {
      return { ok: false, reason: '当前不在战斗中。' };
    }
    const c = this.combat;
    const events = [];

    // 1. End of player turn passive triggers: Charge arc zap, Metallicize, Cryo Cell
    if (c.charge > 0) {
      const zapTarget = this.getSelectedEnemy();
      if (zapTarget) {
        this._dealDamageToEnemy(zapTarget, c.charge, events, { source: 'zap' });
        events.push({ kind: 'charge_zap', targetUid: zapTarget.uid, amount: c.charge });
      }
      if (c.enemies.every((e) => !e.alive)) {
        c.events = events;
        this._finishCombatVictory();
        return { ok: true, combatEnded: true, outcome: this.phase, events };
      }
    }

    if (c.metallicize > 0) {
      c.block += c.metallicize;
      events.push({ kind: 'player_block', amount: c.metallicize });
    }
    if (c.block === 0 && this.hasRelic('cryo_cell')) {
      c.block += 6;
      events.push({ kind: 'relic_trigger', relicId: 'cryo_cell', label: '低温蓄盾 +6盾' });
    }

    // Discard non-retain cards
    const kept = [];
    for (const card of c.hand) {
      const spec = resolveCardSpec(card);
      if (spec.retain) kept.push(card);
      else c.discardPile.push(card);
    }
    c.hand = kept;

    // 2. Enemy actions (in order)
    for (const enemy of c.enemies) {
      if (!enemy.alive) continue;

      // Reset enemy block at start of enemy's own turn
      enemy.block = 0;

      // Poison ticks before enemy attacks (bypasses block)
      if (enemy.poison > 0) {
        const poisonDmg = enemy.poison;
        this._dealDamageToEnemy(enemy, poisonDmg, events, { bypassBlock: true, source: 'poison' });
        enemy.poison = Math.max(0, enemy.poison - 1);
        if (!enemy.alive) continue;
      }

      const intent = enemy.intent;
      if (intent.block) {
        enemy.block += intent.block;
        events.push({ kind: 'enemy_block', targetUid: enemy.uid, amount: intent.block });
      }
      if (intent.strength) {
        enemy.strength += intent.strength;
        events.push({ kind: 'enemy_buff', targetUid: enemy.uid, label: `力量 +${intent.strength}` });
      }
      if (intent.damage) {
        const { perHit, hits } = this.computeEnemyIntentDamage(enemy);
        for (let h = 0; h < hits; h += 1) {
          let dmg = perHit;
          let blocked = 0;
          if (c.block > 0) {
            blocked = Math.min(c.block, dmg);
            c.block -= blocked;
            dmg -= blocked;
          }
          if (dmg > 0) {
            this.player.hp = Math.max(0, this.player.hp - dmg);
          }
          events.push({
            kind: 'player_damage',
            attackerUid: enemy.uid,
            amount: dmg,
            blocked,
          });
          if (this.hasRelic('thorn_plating') && enemy.alive) {
            this._dealDamageToEnemy(enemy, 4, events, { source: 'thorns' });
          }
          if (this.player.hp <= 0) break;
        }
      }
      if (this.player.hp <= 0) break;

      if (intent.vulnerable) {
        c.vulnerable += intent.vulnerable;
        events.push({ kind: 'player_debuff', label: `易伤 +${intent.vulnerable}` });
      }
      if (intent.weak) {
        c.weak += intent.weak;
        events.push({ kind: 'player_debuff', label: `虚弱 +${intent.weak}` });
      }

      // Enemy debuffs decay at end of its turn, advance intent cycle
      if (enemy.weak > 0) enemy.weak -= 1;
      if (enemy.vulnerable > 0) enemy.vulnerable -= 1;
      const spec = ENEMY_SPECS[enemy.id];
      enemy.intentIndex = (enemy.intentIndex + 1) % spec.intents.length;
      enemy.intent = { ...spec.intents[enemy.intentIndex] };
    }

    c.events = events;

    if (this.player.hp <= 0) {
      this.phase = 'defeat';
      this.lastBanner = {
        tone: 'danger',
        text: `尖兵机甲在第 ${this.floor} 层失联。整理牌组思路，再战星塔！`,
      };
      return { ok: true, combatEnded: true, outcome: 'defeat', events };
    }

    if (c.enemies.every((e) => !e.alive)) {
      this._finishCombatVictory();
      return { ok: true, combatEnded: true, outcome: this.phase, events };
    }

    // 3. Start next player turn
    if (c.weak > 0) c.weak -= 1;
    if (c.vulnerable > 0) c.vulnerable -= 1;

    c.turn += 1;
    if (!c.barricade) c.block = 0;
    c.energy = c.maxEnergy + c.nextTurnEnergy;
    c.nextTurnEnergy = 0;
    c.cardsPlayedThisTurn = 0;
    c.attacksPlayedThisTurn = 0;
    c.mulligansLeft = c.mulligansMax;
    c.echoRemaining = c.echoPerTurn;

    if (this.hasRelic('aegis_dynamo')) {
      c.block += 5;
    }
    let extraDraw = 0;
    if (this.hasRelic('chrono_dial') && c.turn === 2) {
      c.energy += 1;
      extraDraw += 2;
      events.push({ kind: 'relic_trigger', relicId: 'chrono_dial', label: '时序罗盘 +1⚡ +2抽' });
    }
    if (c.chargePerTurn > 0) {
      c.charge += c.chargePerTurn;
    }
    if (c.poisonPerTurn > 0) {
      const amt = c.poisonPerTurn + (this.hasRelic('venom_amp') ? 2 : 0);
      for (const en of c.enemies.filter((e) => e.alive)) {
        en.poison += amt;
        events.push({ kind: 'enemy_poison', targetUid: en.uid, amount: amt });
      }
    }

    const baseDraw = this.hasRelic('tactical_quantum') ? 6 : 5;
    this._drawCards(baseDraw + extraDraw);
    this.getSelectedEnemy();

    const threat = this.computeIncomingThreat();
    this.lastBanner = {
      tone: threat.isLethal ? 'danger' : 'active',
      text: threat.isLethal
        ? `第 ${c.turn} 回合：⚠ 致死预警！敌方来伤 ${threat.rawIncoming}，请优先叠盾或击杀威胁！`
        : `第 ${c.turn} 回合就绪：敌方来伤 ${threat.rawIncoming}，已补充 ${c.mulligansLeft} 次免费战术调牌。`,
    };
    return { ok: true, combatEnded: false, events };
  }

  _pickUnownedRelic(tierFilter = null) {
    const candidates = Object.values(RELIC_SPECS).filter((r) => {
      if (this.hasRelic(r.id)) return false;
      if (tierFilter) return tierFilter(r);
      return r.tier === 'common' || r.tier === 'uncommon';
    });
    return this.rng.pick(candidates);
  }

  _rollCardChoices(count = 3, { guaranteeRare = false } = {}) {
    const pool = getPilotCardPool(this.pilotId, { includeColorless: true });
    const rares = pool.filter((c) => c.rarity === 'rare');
    const uncommons = pool.filter((c) => c.rarity === 'uncommon');
    const commons = pool.filter((c) => c.rarity === 'common');
    const picked = [];
    const usedIds = new Set();

    for (let i = 0; i < count; i += 1) {
      let bucket;
      if (i === 0 && guaranteeRare && rares.length > 0) {
        bucket = rares;
      } else {
        const r = this.rng.next();
        const rareChance = this.act >= 3 ? 0.3 : this.act === 2 ? 0.2 : 0.12;
        if (r < rareChance && rares.length > 0) bucket = rares;
        else if (r < rareChance + 0.42 && uncommons.length > 0) bucket = uncommons;
        else bucket = commons;
      }
      const avail = bucket.filter((c) => !usedIds.has(c.id));
      const fallback = pool.filter((c) => !usedIds.has(c.id));
      const chosen = this.rng.pick(avail.length > 0 ? avail : fallback);
      if (chosen) {
        usedIds.add(chosen.id);
        const autoUpgraded = this.act >= 2 && this.rng.next() < (this.act === 3 ? 0.35 : 0.18);
        picked.push(this._createCardInstance(chosen.id, autoUpgraded));
      }
    }
    return picked;
  }

  _finishCombatVictory() {
    const roomType = this.combat?.roomType || 'combat';
    this.stats.combatsWon += 1;
    if (roomType === 'elite') this.stats.elitesDefeated += 1;
    if (roomType === 'boss') this.stats.bossesDefeated += 1;

    // Post-combat heal relic
    if (this.hasRelic('repair_core')) {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 6);
    }

    // Final Act 3 Boss cleared -> Campaign Victory!
    if (roomType === 'boss' && this.act >= TOTAL_ACTS) {
      this.phase = 'victory';
      this.combat = null;
      this.lastBanner = {
        tone: 'brass',
        text: '穹顶主脑核心已瓦解！恭喜通关三幕星塔，夺得穹塔尖兵桂冠！',
      };
      return;
    }

    // Compute battle rewards
    const baseGold =
      roomType === 'boss'
        ? 85 + this.act * 15
        : roomType === 'elite'
          ? 50 + this.act * 10
          : 26 + this.act * 6 + this.rng.int(0, 8);
    const gold = baseGold + (this.hasRelic('bounty_chip') ? 25 : 0);

    const eliteRelic = roomType === 'elite' ? this._pickUnownedRelic() : null;
    let bossRelics = null;
    if (roomType === 'boss') {
      const availBoss = Object.values(RELIC_SPECS).filter(
        (r) => r.tier === 'boss' && !this.hasRelic(r.id)
      );
      bossRelics = this.rng.shuffle(availBoss).slice(0, 3);
    }

    this.player.gold += gold;
    if (eliteRelic) {
      this.addRelic(eliteRelic.id);
    }

    this.reward = {
      roomType,
      gold,
      eliteRelic,
      cards: this._rollCardChoices(3, { guaranteeRare: roomType === 'elite' || roomType === 'boss' }),
      cardPicked: false,
      pickedCardName: null,
      bossRelics,
      bossRelicPicked: !bossRelics || bossRelics.length === 0,
      pickedBossRelicName: null,
    };

    this.combat = null;
    this.phase = 'reward';
    this.lastBanner = {
      tone: 'brass',
      text:
        roomType === 'boss'
          ? `击败第 ${this.act} 幕领主！获得 +${gold} 金，挑选 1 张战利品卡牌与 1 件领主遗物进入下一幕！`
          : `战斗胜利！已入账 +${gold} 金${eliteRelic ? ` 与精英遗物「${eliteRelic.name}」` : ''}，请选择 1 张新卡牌或跳过保持牌组精炼。`,
    };
  }

  pickRewardCard(index) {
    if (this.phase !== 'reward' || !this.reward || this.reward.cardPicked) {
      return { ok: false, reason: '当前无可选卡牌奖励。' };
    }
    const card = this.reward.cards[index];
    if (!card) return { ok: false, reason: '无效的卡牌选项。' };
    this.deck.push(card);
    this.reward.cardPicked = true;
    this.reward.pickedCardName = resolveCardSpec(card).name;
    this.lastBanner = {
      tone: 'teal',
      text: `已将「${this.reward.pickedCardName}」编入牌组！`,
    };
    return { ok: true, card };
  }

  skipRewardCard() {
    if (this.phase !== 'reward' || !this.reward) return { ok: false };
    this.reward.cardPicked = true;
    this.reward.pickedCardName = '已跳过（保持牌组精炼）';
    return { ok: true };
  }

  pickBossRelic(relicId) {
    if (this.phase !== 'reward' || !this.reward || !this.reward.bossRelics || this.reward.bossRelicPicked) {
      return { ok: false, reason: '当前无可选领主遗物。' };
    }
    const found = this.reward.bossRelics.find((r) => r.id === relicId);
    if (!found) return { ok: false, reason: '无效的领主遗物。' };
    this.addRelic(found.id);
    this.reward.bossRelicPicked = true;
    this.reward.pickedBossRelicName = found.name;
    this.lastBanner = {
      tone: 'brass',
      text: `已装备领主遗物「${found.name}」！`,
    };
    return { ok: true, relic: found };
  }

  proceedFromReward() {
    if (this.phase !== 'reward' || !this.reward) return { ok: false };
    const wasBoss = this.reward.roomType === 'boss';
    if (wasBoss && !this.reward.bossRelicPicked) {
      return { ok: false, reason: '请先选择 1 件领主遗物再前往下一幕！' };
    }
    this.reward = null;

    if (wasBoss && this.act < TOTAL_ACTS) {
      this.act += 1;
      // Full HP restoration between Acts like Slay the Spire
      this.player.hp = this.player.maxHp;
      this.map = generateActMap(this.act, this.rng);
      this.phase = 'map';
      this.lastBanner = {
        tone: 'brass',
        text: `进入${ACT_META[this.act].name}！装甲已修复至满血，选择新一幕的星塔路线。`,
      };
      return { ok: true, nextAct: this.act };
    }

    this.phase = 'map';
    this.lastBanner = {
      tone: 'idle',
      text: `返回星塔星图，选择下一个可抵达的节点。`,
    };
    return { ok: true };
  }

  // ==================== CAMPFIRE (REST / FORGE / FREE MELT-REMOVE) ====================

  _enterCampfire() {
    let hammerUpgraded = null;
    if (this.hasRelic('forge_hammer')) {
      const upgradable = this.deck.filter((c) => !c.upgraded);
      const target = this.rng.pick(upgradable);
      if (target) {
        target.upgraded = true;
        this.stats.cardsUpgraded += 1;
        hammerUpgraded = resolveCardSpec(target).name;
      }
    }
    this.campfire = {
      healAmount: Math.max(12, Math.round(this.player.maxHp * 0.35)),
      hammerUpgraded,
      canRemove: this.deck.length > MIN_DECK_SIZE,
      used: false,
    };
    this.phase = 'campfire';
    this.lastBanner = {
      tone: 'brass',
      text: hammerUpgraded
        ? `抵达营火！便携锻锤自动升格了「${hammerUpgraded}」。请选择休整、锻造或免费熔解删牌！`
        : '抵达星塔营火！可选择休整回血、锻造升级，或【免费熔解删牌】精简牌组！',
    };
  }

  campfireRest() {
    if (this.phase !== 'campfire' || !this.campfire || this.campfire.used) {
      return { ok: false, reason: '当前无法在营火休整。' };
    }
    const before = this.player.hp;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.campfire.healAmount);
    const healed = this.player.hp - before;
    this.campfire.used = true;
    this.campfire = null;
    this.phase = 'map';
    this.lastBanner = {
      tone: 'teal',
      text: `营火休整完成：回复 +${healed} HP（当前 ${this.player.hp}/${this.player.maxHp}）。`,
    };
    return { ok: true, healed };
  }

  campfireUpgrade(cardUid) {
    if (this.phase !== 'campfire' || !this.campfire || this.campfire.used) {
      return { ok: false, reason: '当前无法锻造升级。' };
    }
    const card = this.deck.find((c) => c.uid === cardUid && !c.upgraded);
    if (!card) return { ok: false, reason: '该卡牌不存在或已升格。' };
    card.upgraded = true;
    this.stats.cardsUpgraded += 1;
    const spec = resolveCardSpec(card);
    this.campfire.used = true;
    this.campfire = null;
    this.phase = 'map';
    this.lastBanner = {
      tone: 'brass',
      text: `锻造升格完成：「${spec.name}」已强化！`,
    };
    return { ok: true, card };
  }

  campfireRemove(cardUid) {
    if (this.phase !== 'campfire' || !this.campfire || this.campfire.used) {
      return { ok: false, reason: '当前无法熔解删牌。' };
    }
    if (this.deck.length <= MIN_DECK_SIZE) {
      return { ok: false, reason: `牌组至少需保留 ${MIN_DECK_SIZE} 张卡牌。` };
    }
    const idx = this.deck.findIndex((c) => c.uid === cardUid);
    if (idx < 0) return { ok: false, reason: '未在牌组中找到该卡牌。' };
    const [removed] = this.deck.splice(idx, 1);
    this.stats.cardsRemoved += 1;
    const spec = resolveCardSpec(removed);
    this.campfire.used = true;
    this.campfire = null;
    this.phase = 'map';
    this.lastBanner = {
      tone: 'teal',
      text: `营火免费熔解完成：已永久移除「${spec.name}」，牌组更精炼！`,
    };
    return { ok: true, removed };
  }

  // ==================== STAR WORKSHOP (SHOP WITH FLAT 50G REMOVE) ====================

  _enterShop() {
    const cards = this._rollCardChoices(5, { guaranteeRare: true }).map((card) => {
      const spec = resolveCardSpec(card);
      const basePrice =
        spec.rarity === 'rare' ? 105 : spec.rarity === 'uncommon' ? 68 : 44;
      const price = basePrice + (card.upgraded ? 18 : 0);
      return { card, price, sold: false };
    });

    const relics = [];
    const usedRelics = new Set();
    for (let i = 0; i < 2; i += 1) {
      const r = this._pickUnownedRelic(
        (item) => (item.tier === 'common' || item.tier === 'uncommon') && !usedRelics.has(item.id)
      );
      if (r) {
        usedRelics.add(r.id);
        relics.push({ relic: r, price: r.tier === 'uncommon' ? 148 : 118, sold: false });
      }
    }

    this.shop = {
      cards,
      relics,
      removePrice: FLAT_SHOP_REMOVE_PRICE,
      removeUsed: false,
      healPrice: 40,
      healAmount: 25,
      healUsed: false,
      upgradePrice: 55,
      upgradeUsed: false,
    };
    this.phase = 'shop';
    this.lastBanner = {
      tone: 'brass',
      text: `欢迎光临星轨工坊！删牌服务恒定 ${FLAT_SHOP_REMOVE_PRICE} 金绝不涨价。`,
    };
  }

  shopBuyCard(index) {
    if (this.phase !== 'shop' || !this.shop) return { ok: false, reason: '不在工坊中。' };
    const slot = this.shop.cards[index];
    if (!slot || slot.sold) return { ok: false, reason: '该商品已售罄。' };
    if (this.player.gold < slot.price) return { ok: false, reason: '金币不足。' };
    this.player.gold -= slot.price;
    slot.sold = true;
    this.deck.push(slot.card);
    const name = resolveCardSpec(slot.card).name;
    this.lastBanner = { tone: 'teal', text: `购入「${name}」，花费 ${slot.price} 金。` };
    return { ok: true, card: slot.card };
  }

  shopBuyRelic(index) {
    if (this.phase !== 'shop' || !this.shop) return { ok: false, reason: '不在工坊中。' };
    const slot = this.shop.relics[index];
    if (!slot || slot.sold) return { ok: false, reason: '该遗物已售罄。' };
    if (this.player.gold < slot.price) return { ok: false, reason: '金币不足。' };
    this.player.gold -= slot.price;
    slot.sold = true;
    this.addRelic(slot.relic.id);
    this.lastBanner = { tone: 'brass', text: `装备新遗物「${slot.relic.name}」！` };
    return { ok: true, relic: slot.relic };
  }

  shopRemoveCard(cardUid) {
    if (this.phase !== 'shop' || !this.shop) return { ok: false, reason: '不在工坊中。' };
    if (this.shop.removeUsed) return { ok: false, reason: '本次工坊删牌服务已使用。' };
    if (this.deck.length <= MIN_DECK_SIZE) {
      return { ok: false, reason: `牌组至少需保留 ${MIN_DECK_SIZE} 张卡牌。` };
    }
    if (this.player.gold < this.shop.removePrice) return { ok: false, reason: '金币不足（需要 50 金）。' };
    const idx = this.deck.findIndex((c) => c.uid === cardUid);
    if (idx < 0) return { ok: false, reason: '未在牌组中找到该卡牌。' };
    const [removed] = this.deck.splice(idx, 1);
    this.player.gold -= this.shop.removePrice;
    this.shop.removeUsed = true;
    this.stats.cardsRemoved += 1;
    const name = resolveCardSpec(removed).name;
    this.lastBanner = { tone: 'teal', text: `花费 ${this.shop.removePrice} 金平价移除「${name}」！` };
    return { ok: true, removed };
  }

  shopHeal() {
    if (this.phase !== 'shop' || !this.shop) return { ok: false, reason: '不在工坊中。' };
    if (this.shop.healUsed) return { ok: false, reason: '战地急救已使用。' };
    if (this.player.gold < this.shop.healPrice) return { ok: false, reason: '金币不足。' };
    this.player.gold -= this.shop.healPrice;
    const before = this.player.hp;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.shop.healAmount);
    const healed = this.player.hp - before;
    this.shop.healUsed = true;
    this.lastBanner = { tone: 'teal', text: `战地急救完成：回复 +${healed} HP。` };
    return { ok: true, healed };
  }

  shopUpgradeCard(cardUid) {
    if (this.phase !== 'shop' || !this.shop) return { ok: false, reason: '不在工坊中。' };
    if (this.shop.upgradeUsed) return { ok: false, reason: '本次工坊锻造已使用。' };
    if (this.player.gold < this.shop.upgradePrice) return { ok: false, reason: '金币不足。' };
    const card = this.deck.find((c) => c.uid === cardUid && !c.upgraded);
    if (!card) return { ok: false, reason: '该卡牌不存在或已升格。' };
    this.player.gold -= this.shop.upgradePrice;
    card.upgraded = true;
    this.shop.upgradeUsed = true;
    this.stats.cardsUpgraded += 1;
    const name = resolveCardSpec(card).name;
    this.lastBanner = { tone: 'brass', text: `工坊锻造完成：「${name}」已升格！` };
    return { ok: true, card };
  }

  leaveShop() {
    if (this.phase !== 'shop') return { ok: false };
    this.shop = null;
    this.phase = 'map';
    this.lastBanner = { tone: 'idle', text: '离开星轨工坊，继续向星塔上层挺进。' };
    return { ok: true };
  }

  // ==================== NARRATIVE EVENTS ====================

  _enterEvent() {
    const unseen = EVENTS.filter((ev) => !this.seenEvents.has(ev.id));
    const ev = this.rng.pick(unseen.length > 0 ? unseen : EVENTS);
    this.seenEvents.add(ev.id);
    this.eventState = {
      event: ev,
      resolved: false,
      outcomeText: '',
    };
    this.phase = 'event';
    this.lastBanner = { tone: 'active', text: `星塔奇遇：${ev.title}。请做出你的抉择。` };
  }

  chooseEventOption(choiceId, targetCardUid = null) {
    if (this.phase !== 'event' || !this.eventState || this.eventState.resolved) {
      return { ok: false, reason: '当前没有待抉择的事件。' };
    }
    const ev = this.eventState.event;
    const choice = ev.choices.find((c) => c.id === choiceId);
    if (!choice) return { ok: false, reason: '无效的事件选项。' };
    if (choice.costGold && this.player.gold < choice.costGold) {
      return { ok: false, reason: `金币不足（需要 ${choice.costGold} 金）。` };
    }

    let outcome = '';

    switch (choiceId) {
      case 'upgrade_two': {
        const up = this.rng.shuffle(this.deck.filter((c) => !c.upgraded)).slice(0, 2);
        up.forEach((c) => {
          c.upgraded = true;
          this.stats.cardsUpgraded += 1;
        });
        outcome = up.length > 0
          ? `校准台升格了：${up.map((c) => resolveCardSpec(c).name).join('、')}！`
          : '你的牌组已全部升格，额外获得 +35 金币。';
        if (up.length === 0) this.player.gold += 35;
        break;
      }
      case 'loot_gold': {
        this.player.gold += 65;
        outcome = '撬开军饷箱，获得 +65 金币！';
        break;
      }
      case 'rest_armory': {
        const b = this.player.hp;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 15);
        outcome = `紧急修整完毕，回复 +${this.player.hp - b} HP。`;
        break;
      }
      case 'free_remove': {
        if (this.deck.length <= MIN_DECK_SIZE) {
          outcome = '牌组已精简至极限，额外获得 +30 金币。';
          this.player.gold += 30;
          break;
        }
        const idx = targetCardUid
          ? this.deck.findIndex((c) => c.uid === targetCardUid)
          : this.deck.findIndex((c) => c.id === 'strike' || c.id === 'defend');
        const safeIdx = idx >= 0 ? idx : 0;
        const [removed] = this.deck.splice(safeIdx, 1);
        this.stats.cardsRemoved += 1;
        outcome = `量子熔炉已彻底分解「${resolveCardSpec(removed).name}」！`;
        break;
      }
      case 'blood_relic': {
        this.player.hp = Math.max(1, this.player.hp - 10);
        const r = this._pickUnownedRelic();
        if (r) {
          this.addRelic(r.id);
          outcome = `承受 10 点伤害，铸成遗物「${r.name}」（${r.desc}）！`;
        } else {
          this.player.gold += 90;
          outcome = '承受 10 点伤害，熔铸出高纯度核心，售得 +90 金币！';
        }
        break;
      }
      case 'heal_big': {
        const heal = Math.round(this.player.maxHp * 0.45);
        const b = this.player.hp;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
        outcome = `纳米医疗舱修复完成，回复 +${this.player.hp - b} HP！`;
        break;
      }
      case 'max_hp_buy': {
        this.player.gold -= 50;
        this.player.maxHp += 12;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 12);
        outcome = `骨架协议生效！最大生命提升至 ${this.player.maxHp} 并回复 12 HP。`;
        break;
      }
      case 'buy_rare_plus': {
        this.player.gold -= 60;
        const rares = getPilotCardPool(this.pilotId).filter((c) => c.rarity === 'rare');
        const picked = this.rng.pick(rares) || CARD_SPECS.apotheosis;
        const card = this._createCardInstance(picked.id, true);
        this.deck.push(card);
        outcome = `黑市交易完成！获得升格稀有牌「${resolveCardSpec(card).name}」。`;
        break;
      }
      case 'risk_gold': {
        this.player.hp = Math.max(1, this.player.hp - 10);
        this.player.gold += 85;
        outcome = '突破防卫火力（-10 HP），缴获 +85 金币！';
        break;
      }
      case 'gain_colorless': {
        const colorless = Object.values(CARD_SPECS).filter((c) => c.pilot === 'colorless');
        const picked = this.rng.pick(colorless);
        const card = this._createCardInstance(picked.id, false);
        this.deck.push(card);
        outcome = `下载完成！获得无色战术牌「${resolveCardSpec(card).name}」。`;
        break;
      }
      case 'upgrade_basics': {
        const basics = this.rng
          .shuffle(this.deck.filter((c) => !c.upgraded && (c.id === 'strike' || c.id === 'defend')))
          .slice(0, 2);
        basics.forEach((c) => {
          c.upgraded = true;
          this.stats.cardsUpgraded += 1;
        });
        outcome = basics.length > 0
          ? `已重写 ${basics.length} 张基础卡牌固件！`
          : '已无未升格基础牌，获得 +40 金币。';
        if (basics.length === 0) this.player.gold += 40;
        break;
      }
      case 'heal_small': {
        const b = this.player.hp;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 12);
        this.player.gold += 25;
        outcome = `提取应急能源：回复 +${this.player.hp - b} HP，获得 +25 金币。`;
        break;
      }
      case 'grab_relic': {
        this.player.hp = Math.max(1, this.player.hp - 12);
        const r = this._pickUnownedRelic();
        if (r) {
          this.addRelic(r.id);
          outcome = `顶着电弧反噬（-12 HP）夺得遗物「${r.name}」！`;
        } else {
          this.player.gold += 95;
          outcome = '电弧反噬（-12 HP），但回收了价值 +95 金币的合金核心！';
        }
        break;
      }
      case 'stabilize': {
        this.player.gold += 70;
        outcome = '成功稳定反应堆，星塔系统自动发放 +70 金币赏金！';
        break;
      }
      case 'duplicate_best': {
        const chosen =
          (targetCardUid && this.deck.find((c) => c.uid === targetCardUid)) ||
          this.deck.find((c) => resolveCardSpec(c).rarity === 'rare') ||
          this.deck[this.deck.length - 1];
        if (chosen) {
          const copy = this._createCardInstance(chosen.id, chosen.upgraded);
          this.deck.push(copy);
          outcome = `相位复制成功：额外获得 1 张「${resolveCardSpec(copy).name}」！`;
        }
        break;
      }
      case 'scrap_for_gold': {
        const idx = this.deck.findIndex((c) => c.id === 'strike' || c.id === 'defend');
        if (idx >= 0 && this.deck.length > MIN_DECK_SIZE) {
          const [removed] = this.deck.splice(idx, 1);
          this.stats.cardsRemoved += 1;
          this.player.gold += 45;
          outcome = `拆解「${resolveCardSpec(removed).name}」并回收 +45 金币！`;
        } else {
          this.player.gold += 35;
          outcome = '没有可拆解的基础牌，顺手拾取 +35 金币。';
        }
        break;
      }
      case 'shrine_heal': {
        const b = this.player.hp;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 25);
        outcome = `修复光束注入：回复 +${this.player.hp - b} HP！`;
        break;
      }
      case 'shrine_maxhp': {
        this.player.maxHp += 10;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 10);
        outcome = `护甲上限永久 +10（当前 ${this.player.hp}/${this.player.maxHp}）！`;
        break;
      }
      case 'shrine_upgrade': {
        const card =
          (targetCardUid && this.deck.find((c) => c.uid === targetCardUid && !c.upgraded)) ||
          this.deck.find((c) => !c.upgraded);
        if (card) {
          card.upgraded = true;
          this.stats.cardsUpgraded += 1;
          outcome = `星辉锻造成功：「${resolveCardSpec(card).name}」已升格！`;
        } else {
          this.player.gold += 40;
          outcome = '牌组全员满级，祭坛赠予 +40 金币。';
        }
        break;
      }
      case 'leave':
      default: {
        if (ev.id === 'cryo_medbay') {
          const b = this.player.hp;
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + 8);
          outcome = `携带应急医疗包离开，回复 +${this.player.hp - b} HP。`;
        } else {
          outcome = '谨慎撤离，继续向星塔上层推进。';
        }
        break;
      }
    }

    this.eventState.resolved = true;
    this.eventState.outcomeText = outcome;
    this.lastBanner = { tone: 'teal', text: outcome };
    return { ok: true, outcome };
  }

  finishEvent() {
    if (this.phase !== 'event') return { ok: false };
    this.eventState = null;
    this.phase = 'map';
    this.lastBanner = { tone: 'idle', text: '事件结束，返回星塔路线图选择下一节点。' };
    return { ok: true };
  }

  // ==================== SMART TACTICAL HINT ENGINE ====================

  recommendAction() {
    if (this.phase !== 'combat' || !this.combat) return null;
    const c = this.combat;
    const living = c.enemies.filter((e) => e.alive);
    if (living.length === 0) return null;

    const threat = this.computeIncomingThreat();
    const playable = c.hand.filter((card) => resolveCardSpec(card).cost <= c.energy);

    // 1. Check for immediate lethal kill on an attacking enemy (or last enemy!)
    for (const card of playable) {
      const spec = resolveCardSpec(card);
      if (spec.target === 'enemy') {
        for (const en of living) {
          const eff = this.computeEffectiveCard(card, en);
          if (eff.wouldKillTarget) {
            return {
              kind: 'play',
              cardUid: card.uid,
              targetUid: en.uid,
              reason: `斩杀机会！对「${en.name}」打出「${spec.name}」可直接击杀并消除其威胁。`,
            };
          }
        }
      } else if (spec.target === 'all_enemies') {
        const eff = this.computeEffectiveCard(card, living[0]);
        const killCount = living.filter((en) => eff.totalDamage >= en.hp + en.block).length;
        if (killCount > 0) {
          return {
            kind: 'play',
            cardUid: card.uid,
            targetUid: living[0].uid,
            reason: `全体斩杀！打出「${spec.name}」可直接清除 ${killCount} 名敌人。`,
          };
        }
      }
    }

    // 2. Free energy / card-draw / zero-cost value cards first
    for (const card of playable) {
      const spec = resolveCardSpec(card);
      if (spec.effects.energy || spec.effects.upgradeCombatAll) {
        return {
          kind: 'play',
          cardUid: card.uid,
          targetUid: living[0].uid,
          reason: `优先展开「${spec.name}」，放大本回合总能量与手牌收益。`,
        };
      }
    }

    // 3. If taking incoming damage (especially lethal!), prioritize Block / Weak cards
    if (threat.netHpLoss > 0) {
      let bestDef = null;
      let bestScore = -1;
      for (const card of playable) {
        const eff = this.computeEffectiveCard(card, living[0]);
        const fx = eff.spec.effects;
        const weakSave = fx.weak ? Math.floor(threat.rawIncoming * 0.25) : 0;
        const defVal = eff.block + eff.thermalBlock + weakSave;
        if (defVal > 0) {
          const score = defVal / Math.max(0.5, eff.cost) + (threat.isLethal ? defVal * 2 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestDef = { card, eff, defVal };
          }
        }
      }
      if (bestDef) {
        return {
          kind: 'play',
          cardUid: bestDef.card.uid,
          targetUid: living[0].uid,
          reason: threat.isLethal
            ? `⚠ 生存优先！打出「${bestDef.eff.spec.name}」抵挡致命来伤（当前实扣 ${threat.netHpLoss} HP）。`
            : `先稳住护盾：打出「${bestDef.eff.spec.name}」可减少来伤（当前尚有 ${threat.netHpLoss} 点净伤害）。`,
        };
      }

      // Facing big net damage with NO playable defense, and mulligan available -> suggest Tactical Mulligan!
      if (c.mulligansLeft > 0 && c.hand.length > 0 && threat.netHpLoss >= 8) {
        const worstCard = c.hand.find((card) => {
          const s = resolveCardSpec(card);
          return s.cost > c.energy || (s.id === 'strike');
        }) || c.hand[0];
        return {
          kind: 'mulligan',
          cardUid: worstCard.uid,
          reason: `卡手应急！面对 ${threat.netHpLoss} 点来伤却缺护盾，建议免费「战术调牌 (M)」换掉「${resolveCardSpec(worstCard).name}」摸防牌！`,
        };
      }
    }

    // 4. High-value Powers / Vulnerable / Shiv generators early
    for (const card of playable) {
      const spec = resolveCardSpec(card);
      if (spec.type === 'power' || spec.effects.vulnerable || spec.effects.addShivs) {
        return {
          kind: 'play',
          cardUid: card.uid,
          targetUid: living[0].uid,
          reason: `建立核心优势：先打出「${spec.name}」为后续连段放大收益。`,
        };
      }
    }

    // 5. Highest damage/efficiency card remaining
    if (playable.length > 0) {
      let best = null;
      let bestScore = -1;
      for (const card of playable) {
        const target = living[0];
        const eff = this.computeEffectiveCard(card, target);
        const fx = eff.spec.effects;
        const dmgScore =
          eff.spec.target === 'all_enemies' ? eff.totalDamage * living.length : eff.totalDamage;
        const poisonScore = eff.poison * 2.4 + (fx.poisonMult ? target.poison * 3 : 0);
        const utilScore = (fx.draw || 0) * 5 + (fx.charge || 0) * 3 + eff.block * 0.6;
        const score = (dmgScore + poisonScore + utilScore) / Math.max(0.5, eff.cost);
        if (score > bestScore) {
          bestScore = score;
          best = { card, eff };
        }
      }
      if (best) {
        return {
          kind: 'play',
          cardUid: best.card.uid,
          targetUid: living[0].uid,
          reason: `最优输出：对「${living[0].name}」打出「${best.eff.spec.name}」最大化本回合收益。`,
        };
      }
    }

    // 6. If out of playable cards but mulligan left & unplayable hand, suggest mulligan for 0-cost card
    if (c.mulligansLeft > 0 && c.energy === 0 && c.hand.length > 0) {
      const highCost = c.hand.find((card) => resolveCardSpec(card).cost > 0);
      if (highCost) {
        return {
          kind: 'mulligan',
          cardUid: highCost.uid,
          reason: `能量已耗尽，可用免费「战术调牌 (M)」换掉「${resolveCardSpec(highCost).name}」尝试抽 0 费牌。`,
        };
      }
    }

    return {
      kind: 'end_turn',
      reason: '本回合可执行收益已打满，点击「结束回合 (E)」结算敌军意图。',
    };
  }

  getSnapshot() {
    return {
      mode: this.mode,
      seed: this.seed,
      dailyKey: this.dailyKey,
      pilot: PILOTS[this.pilotId],
      phase: this.phase,
      act: this.act,
      floor: this.floor,
      totalFloors: TOTAL_FLOORS,
      player: { ...this.player },
      deck: this.deck.map((c) => ({ ...c })),
      relics: this.relics.map((id) => RELIC_SPECS[id]),
      map: this.map,
      availableNodes: this.getAvailableNextNodes(),
      combat: this.combat,
      threat: this.combat ? this.computeIncomingThreat() : null,
      reward: this.reward,
      campfire: this.campfire,
      shop: this.shop,
      eventState: this.eventState,
      banner: this.lastBanner,
      stats: { ...this.stats },
    };
  }
}

export {
  ACT_META,
  CARD_SPECS,
  ENCOUNTERS,
  ENEMY_SPECS,
  EVENTS,
  PILOTS,
  RELIC_SPECS,
  ROOM_META,
  resolveCardSpec,
};
