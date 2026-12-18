/**
 * 《星环幸存者 · ORBIT SURVIVOR》纯确定性零 DOM 仿真引擎
 * - 单手走位、全自动索敌火力、6 大自动武器 (Lv.1-5 + Lv.6 ★进化)、5 大被动模块
 * - 4 款战机、4 类几何敌群 + 3 阶精英首领 (60s / 120s / 180s) 与黄金补给箱三连超频
 */

export const MAX_WEAPON_LEVEL = 6;
export const MAX_PASSIVE_LEVEL = 5;
export const SPRINT_DURATION = 180;
export const BOSS_SCHEDULE = Object.freeze([60, 120, 180]);

const MAX_REGULAR_ENEMIES = 155;
const MAX_GEMS = 240;
const MAX_PARTICLES = 220;
const MAX_DAMAGE_NUMBERS = 75;
const MAX_DT = 0.05;

export const SHIPS = Object.freeze([
  Object.freeze({
    id: 'skywalker',
    name: '天行者',
    en: 'SKYWALKER',
    starterWeapon: 'blades',
    accent: '#e2a84b',
    hullStyle: 'delta',
    trait: '星环飞刃 · 均衡移速与护盾',
    stats: Object.freeze({
      maxHp: 115,
      speed: 240,
      magnetRadius: 118,
      fireRateMul: 1.0,
      extraProjectiles: 0,
      regen: 0.65,
      dmgMul: 1.0,
      critBonus: 0.05,
    }),
  }),
  Object.freeze({
    id: 'thunder',
    name: '雷霆艇',
    en: 'THUNDERBOLT',
    starterWeapon: 'arc',
    accent: '#38bdf8',
    hullStyle: 'swept',
    trait: '脉冲电弧 · 攻速 +18%',
    stats: Object.freeze({
      maxHp: 100,
      speed: 252,
      magnetRadius: 112,
      fireRateMul: 1.18,
      extraProjectiles: 0,
      regen: 0.35,
      dmgMul: 1.04,
      critBonus: 0.08,
    }),
  }),
  Object.freeze({
    id: 'swarm',
    name: '蜂群舰',
    en: 'SWARMWING',
    starterWeapon: 'missiles',
    accent: '#fb923c',
    hullStyle: 'twin',
    trait: '追踪星弹 · 弹幕数 +1',
    stats: Object.freeze({
      maxHp: 105,
      speed: 235,
      magnetRadius: 122,
      fireRateMul: 1.0,
      extraProjectiles: 1,
      regen: 0.4,
      dmgMul: 1.0,
      critBonus: 0.05,
    }),
  }),
  Object.freeze({
    id: 'bastion',
    name: '壁垒号',
    en: 'BASTION',
    starterWeapon: 'nova',
    accent: '#2dd4bf',
    hullStyle: 'cruiser',
    trait: '重力震波 · 生命上限 +35% · 磁力 +25%',
    stats: Object.freeze({
      maxHp: 155,
      speed: 218,
      magnetRadius: 148,
      fireRateMul: 0.98,
      extraProjectiles: 0,
      regen: 0.95,
      dmgMul: 1.05,
      critBonus: 0.04,
    }),
  }),
]);

export const WEAPONS = Object.freeze([
  Object.freeze({
    id: 'blades',
    name: '星环飞刃',
    evolvedName: '日冕光轮',
    accent: '#e2a84b',
    icon: 'blades',
    summary: '环绕战机高速旋转的钛金锯刃，绞杀近身敌群',
    levelDescs: Object.freeze([
      '部署 2 枚环绕钛金飞刃，切碎靠近的敌机',
      '飞刃数 +1（共 3 枚），转速与轨道半径提升',
      '飞刃数 +1（共 4 枚），伤害大幅提升并加强击退',
      '飞刃数 +1（共 5 枚），轨道扩宽且锯刃加速',
      '飞刃数 +1（共 6 枚），形成高密度环形绞杀圈',
      '★进化【日冕光轮】：8 枚常驻超高速炽金锯轮 + 灼烧日冕光环！',
    ]),
  }),
  Object.freeze({
    id: 'arc',
    name: '脉冲电弧',
    evolvedName: '雷暴星网',
    accent: '#38bdf8',
    icon: 'arc',
    summary: '自动释放链式闪电，在 3–7 名邻近敌机间跳跃打击',
    levelDescs: Object.freeze([
      '向最近目标释放电弧，跳跃连锁 3 名敌机',
      '连锁上限 +1（4 目标），伤害提升且冷却缩短',
      '连锁上限 +1（5 目标），跃迁射程与爆发提升',
      '连锁上限 +1（6 目标），电弧高频放电并微弱减速',
      '连锁上限 +1（7 目标），高压链电覆盖大范围虫群',
      '★进化【雷暴星网】：双叉 10 目标广域高压雷网，附带强效麻痹震荡！',
    ]),
  }),
  Object.freeze({
    id: 'missiles',
    name: '追踪星弹',
    evolvedName: '蜂群齐射',
    accent: '#fb923c',
    icon: 'missiles',
    summary: '自动锁定敌群发射黄铜诱导导弹，曲线追击爆破',
    levelDescs: Object.freeze([
      '每次齐射 2 枚黄铜追踪星弹，自动寻敌引爆',
      '齐射数 +1（3 枚），巡航速度与诱导转弯加快',
      '齐射数 +1（4 枚），单发爆破威力显著提高',
      '齐射数 +1（5 枚），装填间隔大幅缩短',
      '齐射数 +1（6 枚），密集追踪齐射清扫全场',
      '★进化【蜂群齐射】：8 枚高爆集束星弹，命中引爆大范围黄铜榴霰！',
    ]),
  }),
  Object.freeze({
    id: 'nova',
    name: '重力震波',
    evolvedName: '超新星脉动',
    accent: '#f5c97a',
    icon: 'nova',
    summary: '以战机为中心释放扩张金色冲击环，强力击退四周敌群',
    levelDescs: Object.freeze([
      '周期释放金色重力震波环，震退并重创近身敌机',
      '震波半径与冲击伤害提升，冷却加快',
      '强力击退周围敌群，冲击波覆盖范围继续扩大',
      '高频脉冲震荡，伤害大幅增强并压制冲锋敌机',
      '广域金色震环，成为可靠的周身清场护壁',
      '★进化【超新星脉动】：超广域双重共振冲击波，连环引爆清屏！',
    ]),
  }),
  Object.freeze({
    id: 'lance',
    name: '轨道光矛',
    evolvedName: '天穹审判',
    accent: '#7dd3fc',
    icon: 'lance',
    summary: '自动锁定最密集敌群，召唤轨道等离子光矛贯地轰击',
    levelDescs: Object.freeze([
      '锁定敌群最密集处召唤 1 道轨道光矛高爆轰击',
      '光矛轰击半径扩大，爆发伤害显著提升',
      '同时锁定 2 处密集敌群降下双重轨道光矛',
      '装填加速，轰击核心附带强力破甲伤害',
      '同时召唤 3 道轨道光矛覆盖战场要害',
      '★进化【天穹审判】：3 道光矛残留炽热等离子火柱，持续焚烧敌群！',
    ]),
  }),
  Object.freeze({
    id: 'drone',
    name: '磁暴无人机',
    evolvedName: '哨戒舰队',
    accent: '#2dd4bf',
    icon: 'drone',
    summary: '伴飞巡航炮台自动索敌，持续倾泻高速冰蓝磁暴光束',
    levelDescs: Object.freeze([
      '部署 1 架伴飞磁暴无人机，高速连射冰蓝光弹',
      '炮台射速与光弹威力提升，火力压制增强',
      '光弹速度与索敌射程提升，快速点杀高危目标',
      '磁暴光弹获得穿透能力，一发贯穿 2 名敌机',
      '超频速射核心启动，炮台火力密度再上台阶',
      '★进化【哨戒舰队】：双生伴飞超频哨戒舰，双联穿透极速扫射！',
    ]),
  }),
]);

export const PASSIVES = Object.freeze([
  Object.freeze({
    id: 'magnet',
    name: '磁力牵引',
    accent: '#2dd4bf',
    icon: 'magnet',
    summary: '扩大经验晶石吸取半径并加速磁吸汇聚',
    perLevelDesc: '拾取范围 +32%，晶石吸附流速提升',
  }),
  Object.freeze({
    id: 'armor',
    name: '钛金装甲',
    accent: '#38bdf8',
    icon: 'armor',
    summary: '强化舰体生命上限并提升每秒护盾自愈',
    perLevelDesc: '生命上限 +24（立即回复 24 点），自愈 +0.8/秒',
  }),
  Object.freeze({
    id: 'cooldown',
    name: '超频冷却',
    accent: '#e2a84b',
    icon: 'cooldown',
    summary: '全局缩短自动武器触发间隔，全面提高射速',
    perLevelDesc: '全武器攻速 +12%，星环飞刃转速提升',
  }),
  Object.freeze({
    id: 'engine',
    name: '星核引擎',
    accent: '#7dd3fc',
    icon: 'engine',
    summary: '强化推进器巡航速度，走位拉扯更丝滑',
    perLevelDesc: '战机移动速度 +10%',
  }),
  Object.freeze({
    id: 'fury',
    name: '狂暴振幅',
    accent: '#f43f5e',
    icon: 'fury',
    summary: '同步增幅全武器基础伤害与暴击概率',
    perLevelDesc: '全武器伤害 +16%，暴击率 +6%',
  }),
]);

export const SHIP_MAP = Object.freeze(Object.fromEntries(SHIPS.map((s) => [s.id, s])));
export const WEAPON_MAP = Object.freeze(Object.fromEntries(WEAPONS.map((w) => [w.id, w])));
export const PASSIVE_MAP = Object.freeze(Object.fromEntries(PASSIVES.map((p) => [p.id, p])));

const OVERDRIVE_CHOICES = Object.freeze([
  Object.freeze({
    id: 'od_heal',
    kind: 'overdrive',
    targetId: 'od_heal',
    name: '星核纳米修复',
    subName: '紧急补给',
    accent: '#2dd4bf',
    icon: 'armor',
    desc: '立即回复 45 点舰体生命，并清除周围冲击风险',
  }),
  Object.freeze({
    id: 'od_fury',
    kind: 'overdrive',
    targetId: 'od_fury',
    name: '超频振幅注入',
    subName: '无限增幅',
    accent: '#e2a84b',
    icon: 'fury',
    desc: '本局永久获得 +12% 全武器最终伤害加成',
  }),
  Object.freeze({
    id: 'od_nova',
    kind: 'overdrive',
    targetId: 'od_nova',
    name: '星环磁暴清屏',
    subName: '战术爆冲',
    accent: '#38bdf8',
    icon: 'nova',
    desc: '立刻引爆超广域磁暴冲击波并吸取全图经验晶石',
  }),
]);

const BOSS_PROFILES = Object.freeze([
  Object.freeze({ tier: 1, name: '赤曜督军', en: 'CRIMSON WARDEN', hp: 920, radius: 34, speed: 94, dmg: 18, color: '#f43f5e' }),
  Object.freeze({ tier: 2, name: '星蚀主宰', en: 'ECLIPSE OVERLORD', hp: 2050, radius: 39, speed: 100, dmg: 22, color: '#fb7185' }),
  Object.freeze({ tier: 3, name: '终焉星核', en: 'APEX SINGULARITY', hp: 3650, radius: 44, speed: 106, dmg: 26, color: '#e2a84b' }),
]);

function createRng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function calcXpNext(level) {
  return Math.floor(16 + (level - 1) * 12 + Math.pow(level - 1, 1.38) * 3.5);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function distSq(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function angleLerp(cur, target, t) {
  let diff = target - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return cur + diff * clamp(t, 0, 1);
}

export class SurvivorEngine {
  constructor() {
    this.state = 'title';
    this.mode = 'sprint';
    this.shipId = 'skywalker';
    this.seed = 1;
    this.rng = createRng(1);
    this.viewRadius = 460;
    this._resetCollections();
  }

  _resetCollections() {
    this.elapsed = 0;
    this.kills = 0;
    this.bossesDefeated = 0;
    this.chestsOpened = 0;
    this.victoryReached = false;
    this.nextEntityId = 1;
    this.nextBossIdx = 0;
    this.spawnTimer = 0.2;
    this.wavePulseTimer = 14;
    this.overdriveDmgBonus = 0;
    this.xpCombo = 0;
    this.xpComboTimer = 0;

    this.weapons = {};
    this.passives = {};
    this.weaponTimers = {
      arc: 0.35,
      missiles: 0.45,
      nova: 0.55,
      lance: 0.7,
      drone: 0.25,
      bladeAngle: 0,
      droneAngle: 0,
      coronaTick: 0,
    };

    const ship = SHIP_MAP[this.shipId] || SHIPS[0];
    this.player = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      angle: -Math.PI * 0.5,
      bank: 0,
      radius: 15,
      hp: ship.stats.maxHp,
      maxHp: ship.stats.maxHp,
      xp: 0,
      xpNext: calcXpNext(1),
      level: 1,
      iFrames: 0,
      hitFlash: 0,
      moveX: 0,
      moveY: 0,
      shieldPulse: 0,
    };

    this.blades = [];
    this.drones = [];
    this.missiles = [];
    this.bolts = [];
    this.lightningArcs = [];
    this.novaRings = [];
    this.pendingNovas = [];
    this.lanceStrikes = [];
    this.plasmaPillars = [];
    this.enemies = [];
    this.enemyBullets = [];
    this.gems = [];
    this.chests = [];
    this.pickups = [];
    this.particles = [];
    this.damageNumbers = [];
    this.upgradeChoices = [];
    this.events = [];

    this.shake = 0;
    this.damageFlash = 0;
    this.damageDirAngle = 0;
    this.levelUpFlash = 0;
    this.bossAlertBanner = null;
    this.jackpotBanner = null;
  }

  setViewportSize(width, height) {
    if (!Number.isFinite(width) || !Number.isFinite(height)) return;
    const halfDiag = Math.hypot(width * 0.5, height * 0.5);
    this.viewRadius = clamp(halfDiag, 360, 680);
  }

  start({ shipId = 'skywalker', mode = 'sprint', seed = Date.now() } = {}) {
    this.shipId = SHIP_MAP[shipId] ? shipId : 'skywalker';
    this.mode = mode === 'endless' ? 'endless' : 'sprint';
    this.seed = seed >>> 0;
    this.rng = createRng(this.seed);
    this._resetCollections();

    const ship = SHIP_MAP[this.shipId];
    this.weapons[ship.starterWeapon] = 1;
    this._syncBlades(0);
    this._syncDrones(0);
    this.state = 'playing';

    // Immediate opening contact wave so action begins right away
    this._spawnOpeningSwarm();
    this._emit({ type: 'start', shipId: this.shipId, mode: this.mode });
    return this;
  }

  setInput(ix, iy) {
    const x = Number.isFinite(ix) ? ix : 0;
    const y = Number.isFinite(iy) ? iy : 0;
    const len = Math.hypot(x, y);
    if (len > 1) {
      this.player.moveX = x / len;
      this.player.moveY = y / len;
    } else {
      this.player.moveX = x;
      this.player.moveY = y;
    }
  }

  setPaused(paused) {
    if (paused && this.state === 'playing') {
      this.state = 'paused';
      this._emit({ type: 'pause', paused: true });
      return true;
    }
    if (!paused && this.state === 'paused') {
      this.state = 'playing';
      this._emit({ type: 'pause', paused: false });
      return true;
    }
    return false;
  }

  togglePause() {
    return this.setPaused(this.state === 'playing');
  }

  continueEndless() {
    if (this.state !== 'victory') return false;
    this.mode = 'endless';
    this.state = 'playing';
    this.player.iFrames = Math.max(this.player.iFrames, 1.0);
    this._emit({ type: 'continue_endless' });
    return true;
  }

  getWeaponLevel(id) {
    return this.weapons[id] || 0;
  }

  getPassiveLevel(id) {
    return this.passives[id] || 0;
  }

  getStats() {
    const ship = SHIP_MAP[this.shipId] || SHIPS[0];
    const s = ship.stats;
    const magnetLv = this.getPassiveLevel('magnet');
    const armorLv = this.getPassiveLevel('armor');
    const cdLv = this.getPassiveLevel('cooldown');
    const engLv = this.getPassiveLevel('engine');
    const furyLv = this.getPassiveLevel('fury');

    return {
      maxHp: Math.round(s.maxHp + armorLv * 24),
      speed: s.speed * (1 + engLv * 0.1),
      magnetRadius: s.magnetRadius * (1 + magnetLv * 0.32),
      fireRateMul: s.fireRateMul * (1 + cdLv * 0.12),
      dmgMul: s.dmgMul * (1 + furyLv * 0.16 + this.overdriveDmgBonus),
      critChance: Math.min(0.65, s.critBonus + furyLv * 0.06),
      regen: s.regen + armorLv * 0.8,
      extraProjectiles: s.extraProjectiles,
    };
  }

  drainEvents() {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  _emit(ev) {
    this.events.push(ev);
  }

  _rand() {
    return this.rng();
  }

  _randRange(lo, hi) {
    return lo + (hi - lo) * this._rand();
  }

  _spawnOpeningSwarm() {
    const count = 6;
    const ring = clamp(this.viewRadius * 0.82, 310, 420);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + this._randRange(-0.22, 0.22);
      this.spawnEnemy('scout', this.player.x + Math.cos(a) * ring, this.player.y + Math.sin(a) * ring);
    }
  }

  spawnEnemy(kind, x, y, opts = {}) {
    const t = this.elapsed;
    const scale = 1 + t * 0.0095 + (t > 180 ? (t - 180) * 0.018 : 0);
    let hp = 18 * scale;
    let speed = 118 + Math.min(54, t * 0.24);
    let radius = 13;
    let dmg = 9 + Math.floor(t / 45) * 2;
    let xpValue = 5;
    let xpTier = 1;

    if (kind === 'dart') {
      hp = 26 * scale;
      speed = 142 + Math.min(50, t * 0.22);
      radius = 12;
      dmg = 12 + Math.floor(t / 45) * 2;
      xpValue = 7;
      xpTier = 1;
    } else if (kind === 'tank') {
      hp = 88 * scale;
      speed = 74 + Math.min(30, t * 0.14);
      radius = 20;
      dmg = 15 + Math.floor(t / 40) * 2;
      xpValue = 16;
      xpTier = 2;
    } else if (kind === 'splitter') {
      hp = 54 * scale;
      speed = 96 + Math.min(36, t * 0.16);
      radius = 17;
      dmg = 12 + Math.floor(t / 45) * 2;
      xpValue = 14;
      xpTier = 2;
    } else if (kind === 'mini') {
      hp = 14 * scale;
      speed = 148 + Math.min(40, t * 0.18);
      radius = 10;
      dmg = 7 + Math.floor(t / 60) * 2;
      xpValue = 4;
      xpTier = 1;
    }

    const enemy = {
      id: this.nextEntityId++,
      kind,
      isBoss: Boolean(opts.isBoss),
      bossTier: opts.bossTier || 0,
      bossName: opts.bossName || '',
      bossEn: opts.bossEn || '',
      bossColor: opts.bossColor || '#f43f5e',
      x,
      y,
      vx: 0,
      vy: 0,
      angle: Math.atan2(this.player.y - y, this.player.x - x),
      radius: opts.radius || radius,
      hp: opts.hp || Math.round(hp),
      maxHp: opts.hp || Math.round(hp),
      speed: opts.speed || speed,
      dmg: opts.dmg || dmg,
      xpValue: opts.xpValue || xpValue,
      xpTier: opts.xpTier || xpTier,
      hitFlash: 0,
      stunTimer: 0,
      bladeHitCd: 0,
      dashTimer: kind === 'dart' ? this._randRange(1.4, 2.8) : opts.isBoss ? 3.2 : 0,
      dashState: 'chase',
      dashVx: 0,
      dashVy: 0,
      shootTimer: opts.isBoss ? 2.4 : 0,
      animPhase: this._randRange(0, Math.PI * 2),
    };
    this.enemies.push(enemy);
    return enemy;
  }

  spawnBoss(tierIndex = 0) {
    const base = BOSS_PROFILES[Math.min(tierIndex, BOSS_PROFILES.length - 1)];
    const extraLoops = Math.max(0, tierIndex - (BOSS_PROFILES.length - 1));
    const hpScale = extraLoops > 0 ? Math.pow(1.45, extraLoops) : 1;
    const bossName = extraLoops > 0 ? `${base.name} Mk.${extraLoops + 1}` : base.name;
    const angle = this._randRange(0, Math.PI * 2);
    const dist = clamp(this.viewRadius * 0.92, 360, 500);
    const boss = this.spawnEnemy('boss', this.player.x + Math.cos(angle) * dist, this.player.y + Math.sin(angle) * dist, {
      isBoss: true,
      bossTier: tierIndex + 1,
      bossName,
      bossEn: base.en,
      bossColor: base.color,
      hp: Math.round(base.hp * hpScale),
      radius: base.radius,
      speed: base.speed + extraLoops * 6,
      dmg: base.dmg + extraLoops * 4,
      xpValue: 36,
      xpTier: 3,
    });
    this.bossAlertBanner = {
      name: bossName,
      sub: `${base.en} · 击败掉落黄金补给箱`,
      timer: 3.6,
    };
    this.shake = Math.max(this.shake, 11);
    this._emit({ type: 'boss_spawn', bossId: boss.id, bossTier: boss.bossTier, name: bossName });
    return boss;
  }

  step(rawDt) {
    if (this.state !== 'playing') return;
    const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, MAX_DT);
    if (dt <= 0) return;

    const stats = this.getStats();
    this.player.maxHp = stats.maxHp;
    this.elapsed += dt;

    // Decay visual timers
    this.shake = Math.max(0, this.shake - dt * 26);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.4);
    this.levelUpFlash = Math.max(0, this.levelUpFlash - dt * 1.9);
    if (this.xpComboTimer > 0) {
      this.xpComboTimer -= dt;
      if (this.xpComboTimer <= 0) this.xpCombo = 0;
    }
    if (this.bossAlertBanner) {
      this.bossAlertBanner.timer -= dt;
      if (this.bossAlertBanner.timer <= 0) this.bossAlertBanner = null;
    }
    if (this.jackpotBanner) {
      this.jackpotBanner.timer -= dt;
      if (this.jackpotBanner.timer <= 0) this.jackpotBanner = null;
    }

    // 1. Player movement & shield regen
    this._stepPlayer(dt, stats);

    // 2. Boss schedule & enemy wave spawner
    this._stepSpawning(dt);

    // 3. Auto-firing weapons & persistent combat effects
    this._stepWeapons(dt, stats);
    this._stepMissiles(dt);
    this._stepBolts(dt);
    this._stepNovaRings(dt);
    this._stepLanceStrikes(dt);
    this._stepPlasmaPillars(dt);
    this._stepLightningArcs(dt);

    // 4. Enemies, boss projectiles & contact damage
    this._stepEnemies(dt);
    this._stepEnemyBullets(dt);

    // 5. Pickups: XP gems, Golden Supply Chests, Repair & Magnet cores
    this._stepGems(dt, stats);
    this._stepChests(dt);
    this._stepPickups(dt);

    // 6. Visual particles & damage numbers
    this._stepParticles(dt);
    this._stepDamageNumbers(dt);

    // 7. Check player defeat
    if (this.player.hp <= 0) {
      this.player.hp = 0;
      this.state = 'gameover';
      this.shake = 14;
      this._emit({ type: 'gameover', elapsed: this.elapsed, kills: this.kills, level: this.player.level });
      return;
    }

    // 8. Check 3-minute sprint victory (after Boss 3 has spawned at 180s)
    if (this.mode === 'sprint' && !this.victoryReached && this.elapsed >= SPRINT_DURATION) {
      this.victoryReached = true;
      this.state = 'victory';
      this._emit({ type: 'victory', elapsed: this.elapsed, kills: this.kills, level: this.player.level });
      return;
    }

    // 9. Check level-up trigger
    if (this.player.xp >= this.player.xpNext) {
      this._triggerLevelUp();
    }
  }

  _stepPlayer(dt, stats) {
    const p = this.player;
    const targetVx = p.moveX * stats.speed;
    const targetVy = p.moveY * stats.speed;
    const blend = 1 - Math.exp(-13 * dt);
    p.vx += (targetVx - p.vx) * blend;
    p.vy += (targetVy - p.vy) * blend;
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    const spd = Math.hypot(p.vx, p.vy);
    if (spd > 14) {
      const targetAngle = Math.atan2(p.vy, p.vx);
      let diff = targetAngle - p.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.bank = clamp(diff * 1.4, -0.6, 0.6);
      p.angle = angleLerp(p.angle, targetAngle, 1 - Math.exp(-14 * dt));
    } else {
      p.bank *= Math.exp(-10 * dt);
    }

    if (p.iFrames > 0) p.iFrames = Math.max(0, p.iFrames - dt);
    if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
    p.shieldPulse += dt * 2.4;

    if (p.hp > 0 && p.hp < stats.maxHp && stats.regen > 0) {
      p.hp = Math.min(stats.maxHp, p.hp + stats.regen * dt);
    }
  }

  _stepSpawning(dt) {
    // Check Boss milestones: 60s, 120s, 180s, then every 60s in endless
    const nextBossTime = this.nextBossIdx < BOSS_SCHEDULE.length
      ? BOSS_SCHEDULE[this.nextBossIdx]
      : 180 + (this.nextBossIdx - BOSS_SCHEDULE.length + 1) * 60;

    if (this.elapsed >= nextBossTime) {
      const tier = this.nextBossIdx;
      this.nextBossIdx += 1;
      this.spawnBoss(tier);
    }

    // Continuous enemy stream scaling smoothly over time
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const regularCount = this._countRegularEnemies();
      const t = this.elapsed;
      const interval = Math.max(0.24, 1.05 - t * 0.0042);
      this.spawnTimer = interval;

      if (regularCount < MAX_REGULAR_ENEMIES) {
        const batch = 2 + Math.floor(t / 24) + (t > 120 ? 1 : 0);
        const cap = Math.min(batch, MAX_REGULAR_ENEMIES - regularCount);
        const moving = Math.hypot(this.player.vx, this.player.vy) > 35;
        const baseAngle = moving && this._rand() < 0.6
          ? Math.atan2(this.player.vy, this.player.vx) + this._randRange(-0.95, 0.95)
          : this._randRange(0, Math.PI * 2);
        const spawnR = clamp(this.viewRadius + 38, 390, 580);

        for (let i = 0; i < cap; i++) {
          const spread = (i - (cap - 1) * 0.5) * 0.24 + this._randRange(-0.14, 0.14);
          const a = baseAngle + spread;
          const r = spawnR + this._randRange(0, 68);
          const kind = this._pickEnemyKind(t);
          this.spawnEnemy(kind, this.player.x + Math.cos(a) * r, this.player.y + Math.sin(a) * r);
        }
      }
    }

    // Dramatic periodic swarm rings every ~20s
    this.wavePulseTimer -= dt;
    if (this.wavePulseTimer <= 0) {
      this.wavePulseTimer = Math.max(14, 22 - this.elapsed * 0.03);
      const regularCount = this._countRegularEnemies();
      const ringCount = Math.min(12 + Math.floor(this.elapsed / 32) * 2, MAX_REGULAR_ENEMIES - regularCount);
      if (ringCount > 0) {
        const spawnR = clamp(this.viewRadius + 48, 405, 600);
        const kind = this.elapsed > 50 && this._rand() < 0.35 ? 'dart' : 'scout';
        for (let i = 0; i < ringCount; i++) {
          const a = (i / ringCount) * Math.PI * 2 + this._randRange(-0.08, 0.08);
          this.spawnEnemy(kind, this.player.x + Math.cos(a) * spawnR, this.player.y + Math.sin(a) * spawnR);
        }
      }
    }
  }

  _pickEnemyKind(t) {
    const r = this._rand();
    if (t >= 48) {
      if (r < 0.14) return 'splitter';
      if (r < 0.31) return 'tank';
      if (r < 0.54) return 'dart';
      return 'scout';
    }
    if (t >= 30) {
      if (r < 0.18) return 'tank';
      if (r < 0.44) return 'dart';
      return 'scout';
    }
    if (t >= 16) {
      if (r < 0.32) return 'dart';
      return 'scout';
    }
    return 'scout';
  }

  _countRegularEnemies() {
    let n = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      if (!this.enemies[i].isBoss) n++;
    }
    return n;
  }

  _stepWeapons(dt, stats) {
    // 1. Orbiting Blades (星环飞刃 -> 日冕光轮)
    const bladesLv = this.getWeaponLevel('blades');
    if (bladesLv > 0) {
      this._syncBlades(dt, stats);
      this._collideBlades(dt, bladesLv, stats);
    } else {
      this.blades.length = 0;
    }

    // 2. Pulse Arc (脉冲电弧 -> 雷暴星网)
    const arcLv = this.getWeaponLevel('arc');
    if (arcLv > 0) {
      this.weaponTimers.arc -= dt * stats.fireRateMul;
      if (this.weaponTimers.arc <= 0) {
        const fired = this._fireArc(arcLv, stats);
        const baseCd = [1.32, 1.18, 1.05, 0.92, 0.8, 0.6][arcLv - 1];
        this.weaponTimers.arc = fired ? baseCd : 0.16;
      }
    }

    // 3. Homing Missiles (追踪星弹 -> 蜂群齐射)
    const misLv = this.getWeaponLevel('missiles');
    if (misLv > 0) {
      this.weaponTimers.missiles -= dt * stats.fireRateMul;
      if (this.weaponTimers.missiles <= 0) {
        const fired = this._fireMissiles(misLv, stats);
        const baseCd = [1.26, 1.12, 1.0, 0.9, 0.78, 0.66][misLv - 1];
        this.weaponTimers.missiles = fired ? baseCd : 0.16;
      }
    }

    // 4. Gravity Nova (重力震波 -> 超新星脉动)
    const novaLv = this.getWeaponLevel('nova');
    if (novaLv > 0) {
      this.weaponTimers.nova -= dt * stats.fireRateMul;
      if (this.weaponTimers.nova <= 0) {
        this._fireNova(novaLv, stats);
        const baseCd = [2.25, 2.05, 1.86, 1.68, 1.5, 1.35][novaLv - 1];
        this.weaponTimers.nova = baseCd;
      }
    }

    // Pending secondary shockwaves for Lv.6 超新星脉动
    for (let i = this.pendingNovas.length - 1; i >= 0; i--) {
      const pn = this.pendingNovas[i];
      pn.delay -= dt;
      if (pn.delay <= 0) {
        this.pendingNovas.splice(i, 1);
        this.novaRings.push({
          x: this.player.x,
          y: this.player.y,
          radius: 18,
          maxRadius: pn.maxRadius,
          dmg: pn.dmg,
          knockback: pn.knockback,
          life: 0.44,
          maxLife: 0.44,
          evolved: true,
          secondary: true,
          hitIds: new Set(),
        });
        this.shake = Math.max(this.shake, 4.5);
        this._emit({ type: 'weapon_nova', evolved: true, secondary: true });
      }
    }

    // 5. Orbital Lance (轨道光矛 -> 天穹审判)
    const lanceLv = this.getWeaponLevel('lance');
    if (lanceLv > 0) {
      this.weaponTimers.lance -= dt * stats.fireRateMul;
      if (this.weaponTimers.lance <= 0) {
        const fired = this._fireLance(lanceLv, stats);
        const baseCd = [2.5, 2.25, 2.02, 1.82, 1.65, 1.48][lanceLv - 1];
        this.weaponTimers.lance = fired ? baseCd : 0.2;
      }
    }

    // 6. Storm Drone (磁暴无人机 -> 哨戒舰队)
    const droneLv = this.getWeaponLevel('drone');
    if (droneLv > 0) {
      this._syncDrones(dt, stats);
      this.weaponTimers.drone -= dt * stats.fireRateMul;
      if (this.weaponTimers.drone <= 0) {
        const fired = this._fireDrones(droneLv, stats);
        const baseCd = [0.38, 0.32, 0.27, 0.22, 0.18, 0.135][droneLv - 1];
        this.weaponTimers.drone = fired ? baseCd : 0.09;
      }
    } else {
      this.drones.length = 0;
    }
  }

  _syncBlades(dt, stats = this.getStats()) {
    const lv = this.getWeaponLevel('blades');
    if (lv <= 0) {
      this.blades.length = 0;
      return;
    }
    const evolved = lv >= MAX_WEAPON_LEVEL;
    const baseCount = evolved ? 8 : lv + 1;
    const count = Math.min(10, baseCount + stats.extraProjectiles);
    const orbitRadius = [86, 92, 98, 104, 110, 120][lv - 1];
    const angSpeed = [3.5, 3.9, 4.3, 4.7, 5.2, 6.8][lv - 1] * (0.85 + stats.fireRateMul * 0.15);
    this.weaponTimers.bladeAngle = (this.weaponTimers.bladeAngle + dt * angSpeed) % (Math.PI * 2);

    this.blades.length = 0;
    for (let i = 0; i < count; i++) {
      const a = this.weaponTimers.bladeAngle + (i / count) * Math.PI * 2;
      this.blades.push({
        x: this.player.x + Math.cos(a) * orbitRadius,
        y: this.player.y + Math.sin(a) * orbitRadius,
        angle: a,
        orbitRadius,
        radius: evolved ? 22 : 19,
        evolved,
      });
    }
  }

  _collideBlades(dt, lv, stats) {
    const evolved = lv >= MAX_WEAPON_LEVEL;
    const baseDmg = [24, 32, 42, 54, 68, 96][lv - 1];
    const dmg = baseDmg * stats.dmgMul;
    const hitCd = evolved ? 0.16 : 0.26;

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.hp <= 0 || e.bladeHitCd > 0) continue;

      for (let b = 0; b < this.blades.length; b++) {
        const blade = this.blades[b];
        const rr = blade.radius + e.radius;
        if (distSq(blade.x, blade.y, e.x, e.y) <= rr * rr) {
          e.bladeHitCd = hitCd;
          const kb = evolved ? 120 : 65;
          this._damageEnemy(e, dmg, blade.x, blade.y, kb, stats, evolved ? '#fde68a' : '#e2a84b');
          this._emit({ type: 'weapon_blade', evolved });
          break;
        }
      }
    }

    // Evolved Corona Ring continuous aura burn
    if (evolved) {
      this.weaponTimers.coronaTick -= dt;
      if (this.weaponTimers.coronaTick <= 0) {
        this.weaponTimers.coronaTick = 0.24;
        const coronaR = 132;
        const burnDmg = 30 * stats.dmgMul;
        for (let i = 0; i < this.enemies.length; i++) {
          const e = this.enemies[i];
          if (e.hp <= 0) continue;
          const d = Math.hypot(e.x - this.player.x, e.y - this.player.y);
          if (Math.abs(d - 120) <= 28 + e.radius && d <= coronaR + e.radius) {
            this._damageEnemy(e, burnDmg, this.player.x, this.player.y, 35, stats, '#f5c97a');
          }
        }
      }
    }
  }

  _fireArc(lv, stats) {
    const evolved = lv >= MAX_WEAPON_LEVEL;
    const range = [310, 335, 360, 385, 415, 460][lv - 1];
    const chains = [3, 4, 5, 6, 7, 10][lv - 1] + stats.extraProjectiles;
    const baseDmg = [26, 34, 44, 56, 70, 92][lv - 1] * stats.dmgMul;
    const trunks = evolved ? 2 : 1;

    const initialTargets = this._findNearestEnemies(this.player.x, this.player.y, range, trunks);
    if (initialTargets.length === 0) return false;

    const segments = [];
    const hitGlobal = new Set();

    for (const first of initialTargets) {
      let fromX = this.player.x;
      let fromY = this.player.y;
      let current = first;
      const visited = new Set();
      let jumps = 0;
      const perTrunk = evolved ? Math.ceil(chains * 0.65) : chains;

      while (current && jumps < perTrunk) {
        visited.add(current.id);
        hitGlobal.add(current.id);
        segments.push({ x1: fromX, y1: fromY, x2: current.x, y2: current.y });
        const jumpDmg = baseDmg * Math.pow(0.92, jumps);
        this._damageEnemy(current, jumpDmg, fromX, fromY, 45, stats, '#7dd3fc');
        if (lv >= 4) {
          current.stunTimer = Math.max(current.stunTimer, evolved ? 0.52 : 0.22);
        }
        this._spawnParticles(current.x, current.y, evolved ? 5 : 3, '#38bdf8', 110);

        fromX = current.x;
        fromY = current.y;
        jumps++;

        // Find next unvisited neighbor within jump radius
        const jumpRangeSq = (evolved ? 225 : 185) ** 2;
        let next = null;
        let bestD = jumpRangeSq;
        for (let i = 0; i < this.enemies.length; i++) {
          const cand = this.enemies[i];
          if (cand.hp <= 0 || visited.has(cand.id)) continue;
          const d2 = distSq(fromX, fromY, cand.x, cand.y);
          if (d2 < bestD) {
            bestD = d2;
            next = cand;
          }
        }
        current = next;
      }
    }

    if (segments.length > 0) {
      this.lightningArcs.push({
        segments,
        life: evolved ? 0.28 : 0.2,
        maxLife: evolved ? 0.28 : 0.2,
        evolved,
      });
      this._emit({ type: 'weapon_arc', evolved, targets: hitGlobal.size });
      return true;
    }
    return false;
  }

  _fireMissiles(lv, stats) {
    const evolved = lv >= MAX_WEAPON_LEVEL;
    const count = [2, 3, 4, 5, 6, 8][lv - 1] + stats.extraProjectiles;
    const targets = this._findNearestEnemies(this.player.x, this.player.y, 560, count);
    if (targets.length === 0) return false;

    const baseDmg = [26, 33, 42, 52, 64, 88][lv - 1] * stats.dmgMul;
    const speed = [360, 390, 420, 445, 470, 520][lv - 1];
    const explodeRadius = evolved ? 72 : lv >= 4 ? 36 : 24;

    for (let i = 0; i < count; i++) {
      const target = targets[i % targets.length];
      const spread = (i - (count - 1) * 0.5) * 0.28;
      const launchAngle = Math.atan2(target.y - this.player.y, target.x - this.player.x) + spread;
      this.missiles.push({
        id: this.nextEntityId++,
        x: this.player.x + Math.cos(launchAngle) * 16,
        y: this.player.y + Math.sin(launchAngle) * 16,
        vx: Math.cos(launchAngle) * speed * 0.85,
        vy: Math.sin(launchAngle) * speed * 0.85,
        angle: launchAngle,
        dmg: baseDmg,
        speed,
        turnRate: evolved ? 7.8 : 6.2,
        life: 2.3,
        maxLife: 2.3,
        evolved,
        explodeRadius,
        targetId: target.id,
        trail: [],
      });
    }

    this._emit({ type: 'weapon_missile', evolved, count });
    return true;
  }

  _fireNova(lv, stats) {
    const evolved = lv >= MAX_WEAPON_LEVEL;
    const maxRadius = [142, 166, 192, 218, 248, 298][lv - 1];
    const dmg = [28, 36, 46, 58, 72, 98][lv - 1] * stats.dmgMul;
    const knockback = [220, 250, 285, 320, 360, 420][lv - 1];

    this.novaRings.push({
      x: this.player.x,
      y: this.player.y,
      radius: 16,
      maxRadius,
      dmg,
      knockback,
      life: 0.42,
      maxLife: 0.42,
      evolved,
      secondary: false,
      hitIds: new Set(),
    });
    this.shake = Math.max(this.shake, evolved ? 6.5 : 3.5);
    this._emit({ type: 'weapon_nova', evolved, secondary: false });

    if (evolved) {
      this.pendingNovas.push({
        delay: 0.26,
        maxRadius: maxRadius * 1.12,
        dmg: dmg * 0.85,
        knockback: knockback * 1.15,
      });
    }
  }

  _fireLance(lv, stats) {
    const evolved = lv >= MAX_WEAPON_LEVEL;
    const strikeCount = [1, 1, 2, 2, 3, 3][lv - 1] + (stats.extraProjectiles > 0 ? 1 : 0);
    const radius = [66, 74, 80, 88, 96, 108][lv - 1];
    const dmg = [58, 76, 94, 118, 146, 185][lv - 1] * stats.dmgMul;

    // Score candidate enemies within sight by local cluster density
    const candidates = [];
    const maxSightSq = 540 * 540;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.hp <= 0) continue;
      if (distSq(e.x, e.y, this.player.x, this.player.y) <= maxSightSq) {
        candidates.push(e);
      }
    }
    if (candidates.length === 0) return false;

    const chosen = [];
    for (let s = 0; s < strikeCount; s++) {
      let best = null;
      let bestScore = -1;
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        let tooClose = false;
        for (let k = 0; k < chosen.length; k++) {
          if (distSq(c.x, c.y, chosen[k].x, chosen[k].y) < (radius * 1.1) ** 2) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        let density = c.isBoss ? 5 : 1;
        const r2 = (radius * 1.2) ** 2;
        for (let j = 0; j < candidates.length; j++) {
          if (i !== j && distSq(c.x, c.y, candidates[j].x, candidates[j].y) <= r2) {
            density += 1;
          }
        }
        if (density > bestScore) {
          bestScore = density;
          best = c;
        }
      }
      if (!best) break;
      chosen.push(best);
      this.lanceStrikes.push({
        x: best.x,
        y: best.y,
        radius,
        dmg,
        telegraph: 0.24,
        maxTelegraph: 0.24,
        beamLife: 0.34,
        maxBeamLife: 0.34,
        fired: false,
        evolved,
      });
    }

    return chosen.length > 0;
  }

  _syncDrones(dt, stats = this.getStats()) {
    const lv = this.getWeaponLevel('drone');
    if (lv <= 0) {
      this.drones.length = 0;
      return;
    }
    const evolved = lv >= MAX_WEAPON_LEVEL;
    const count = Math.min(3, (evolved ? 2 : 1) + (evolved ? stats.extraProjectiles : 0));
    this.weaponTimers.droneAngle = (this.weaponTimers.droneAngle + dt * (evolved ? 2.1 : 1.55)) % (Math.PI * 2);
    const orbitR = 56;

    while (this.drones.length < count) {
      this.drones.push({ x: this.player.x, y: this.player.y, orbitAngle: 0, aimAngle: -Math.PI * 0.5, fireFlash: 0, evolved });
    }
    this.drones.length = count;

    for (let i = 0; i < count; i++) {
      const d = this.drones[i];
      const a = this.weaponTimers.droneAngle + (i / count) * Math.PI * 2;
      d.orbitAngle = a;
      d.x = this.player.x + Math.cos(a) * orbitR;
      d.y = this.player.y + Math.sin(a) * orbitR;
      d.evolved = evolved;
      d.fireFlash = Math.max(0, d.fireFlash - dt * 6);
    }
  }

  _fireDrones(lv, stats) {
    if (this.drones.length === 0) return false;
    const evolved = lv >= MAX_WEAPON_LEVEL;
    const range = [340, 370, 410, 440, 470, 520][lv - 1];
    const dmg = [15, 20, 26, 33, 41, 52][lv - 1] * stats.dmgMul;
    const speed = evolved ? 720 : 620;
    const pierce = evolved ? 3 : lv >= 4 ? 2 : 1;
    let firedAny = false;

    for (let i = 0; i < this.drones.length; i++) {
      const drone = this.drones[i];
      const nearest = this._findNearestEnemies(drone.x, drone.y, range, 1);
      if (nearest.length === 0) continue;
      const target = nearest[0];
      const aim = Math.atan2(target.y - drone.y, target.x - drone.x);
      drone.aimAngle = aim;
      drone.fireFlash = 1;
      firedAny = true;

      const shots = evolved ? 2 : 1;
      for (let s = 0; s < shots; s++) {
        const offsetAngle = shots === 2 ? (s === 0 ? -0.055 : 0.055) : 0;
        const a = aim + offsetAngle;
        this.bolts.push({
          id: this.nextEntityId++,
          x: drone.x + Math.cos(a) * 12,
          y: drone.y + Math.sin(a) * 12,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          angle: a,
          dmg,
          radius: evolved ? 7 : 5.5,
          life: 0.9,
          pierce,
          hitIds: new Set(),
          evolved,
        });
      }
    }

    if (firedAny) {
      this._emit({ type: 'weapon_drone', evolved });
    }
    return firedAny;
  }

  _stepMissiles(dt) {
    const stats = this.getStats();
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;
      if (m.life <= 0) {
        this.missiles.splice(i, 1);
        continue;
      }

      // Steer toward assigned target or acquire nearest living target
      let target = null;
      for (let eIdx = 0; eIdx < this.enemies.length; eIdx++) {
        const cand = this.enemies[eIdx];
        if (cand.id === m.targetId && cand.hp > 0) {
          target = cand;
          break;
        }
      }
      if (!target) {
        const near = this._findNearestEnemies(m.x, m.y, 460, 1);
        if (near.length > 0) {
          target = near[0];
          m.targetId = target.id;
        }
      }
      if (target) {
        const desired = Math.atan2(target.y - m.y, target.x - m.x);
        m.angle = angleLerp(m.angle, desired, Math.min(1, m.turnRate * dt));
      }

      m.vx = Math.cos(m.angle) * m.speed;
      m.vy = Math.sin(m.angle) * m.speed;
      m.x += m.vx * dt;
      m.y += m.vy * dt;

      m.trail.push({ x: m.x, y: m.y });
      if (m.trail.length > 7) m.trail.shift();

      // Check collision
      let detonated = false;
      for (let eIdx = 0; eIdx < this.enemies.length; eIdx++) {
        const e = this.enemies[eIdx];
        if (e.hp <= 0) continue;
        const rr = e.radius + (m.evolved ? 12 : 9);
        if (distSq(m.x, m.y, e.x, e.y) <= rr * rr) {
          detonated = true;
          break;
        }
      }

      if (detonated) {
        const blastR2 = m.explodeRadius * m.explodeRadius;
        for (let eIdx = 0; eIdx < this.enemies.length; eIdx++) {
          const e = this.enemies[eIdx];
          if (e.hp <= 0) continue;
          if (distSq(m.x, m.y, e.x, e.y) <= blastR2 + e.radius * e.radius) {
            this._damageEnemy(e, m.dmg, m.x, m.y, m.evolved ? 160 : 90, stats, m.evolved ? '#fde68a' : '#fb923c');
          }
        }
        this._spawnParticles(m.x, m.y, m.evolved ? 11 : 6, m.evolved ? '#fde68a' : '#fb923c', m.evolved ? 185 : 120);
        if (m.evolved) {
          this.shake = Math.max(this.shake, 3.2);
          this._emit({ type: 'explosion', heavy: true });
        } else {
          this._emit({ type: 'explosion', heavy: false });
        }
        this.missiles.splice(i, 1);
      }
    }
  }

  _stepBolts(dt) {
    const stats = this.getStats();
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      if (b.life <= 0) {
        this.bolts.splice(i, 1);
        continue;
      }

      for (let eIdx = 0; eIdx < this.enemies.length; eIdx++) {
        const e = this.enemies[eIdx];
        if (e.hp <= 0 || b.hitIds.has(e.id)) continue;
        const rr = b.radius + e.radius;
        if (distSq(b.x, b.y, e.x, e.y) <= rr * rr) {
          b.hitIds.add(e.id);
          b.pierce -= 1;
          this._damageEnemy(e, b.dmg, b.x - b.vx * 0.02, b.y - b.vy * 0.02, 55, stats, '#2dd4bf');
          this._spawnParticles(b.x, b.y, 3, '#38bdf8', 95);
          if (b.pierce <= 0) {
            this.bolts.splice(i, 1);
            break;
          }
        }
      }
    }
  }

  _stepNovaRings(dt) {
    const stats = this.getStats();
    for (let i = this.novaRings.length - 1; i >= 0; i--) {
      const ring = this.novaRings[i];
      ring.life -= dt;
      const progress = clamp(1 - ring.life / ring.maxLife, 0, 1);
      const prevR = ring.radius;
      ring.radius = 18 + (ring.maxRadius - 18) * (1 - Math.pow(1 - progress, 2.2));
      ring.x = this.player.x;
      ring.y = this.player.y;

      for (let eIdx = 0; eIdx < this.enemies.length; eIdx++) {
        const e = this.enemies[eIdx];
        if (e.hp <= 0 || ring.hitIds.has(e.id)) continue;
        const d = Math.hypot(e.x - ring.x, e.y - ring.y);
        if (d <= ring.radius + e.radius && d >= prevR - 36) {
          ring.hitIds.add(e.id);
          this._damageEnemy(e, ring.dmg, ring.x, ring.y, ring.knockback, stats, '#fde68a');
        }
      }

      if (ring.life <= 0) {
        this.novaRings.splice(i, 1);
      }
    }
  }

  _stepLanceStrikes(dt) {
    const stats = this.getStats();
    for (let i = this.lanceStrikes.length - 1; i >= 0; i--) {
      const strike = this.lanceStrikes[i];
      if (!strike.fired) {
        strike.telegraph -= dt;
        if (strike.telegraph <= 0) {
          strike.fired = true;
          const r2 = strike.radius * strike.radius;
          for (let eIdx = 0; eIdx < this.enemies.length; eIdx++) {
            const e = this.enemies[eIdx];
            if (e.hp <= 0) continue;
            if (distSq(strike.x, strike.y, e.x, e.y) <= r2 + e.radius * e.radius) {
              this._damageEnemy(e, strike.dmg, strike.x, strike.y, 120, stats, '#7dd3fc');
            }
          }
          this._spawnParticles(strike.x, strike.y, strike.evolved ? 16 : 10, '#38bdf8', 190);
          this.shake = Math.max(this.shake, strike.evolved ? 6 : 4);
          this._emit({ type: 'weapon_lance', evolved: strike.evolved });

          if (strike.evolved) {
            this.plasmaPillars.push({
              x: strike.x,
              y: strike.y,
              radius: strike.radius * 0.82,
              dmgPerTick: strike.dmg * 0.28,
              tickTimer: 0.12,
              life: 2.7,
              maxLife: 2.7,
            });
          }
        }
      } else {
        strike.beamLife -= dt;
        if (strike.beamLife <= 0) {
          this.lanceStrikes.splice(i, 1);
        }
      }
    }
  }

  _stepPlasmaPillars(dt) {
    const stats = this.getStats();
    for (let i = this.plasmaPillars.length - 1; i >= 0; i--) {
      const p = this.plasmaPillars[i];
      p.life -= dt;
      p.tickTimer -= dt;
      if (p.tickTimer <= 0) {
        p.tickTimer = 0.28;
        const r2 = p.radius * p.radius;
        for (let eIdx = 0; eIdx < this.enemies.length; eIdx++) {
          const e = this.enemies[eIdx];
          if (e.hp <= 0) continue;
          if (distSq(p.x, p.y, e.x, e.y) <= r2 + e.radius * e.radius) {
            this._damageEnemy(e, p.dmgPerTick, p.x, p.y, 20, stats, '#f5c97a');
          }
        }
      }
      if (p.life <= 0) {
        this.plasmaPillars.splice(i, 1);
      }
    }
  }

  _stepLightningArcs(dt) {
    for (let i = this.lightningArcs.length - 1; i >= 0; i--) {
      this.lightningArcs[i].life -= dt;
      if (this.lightningArcs[i].life <= 0) {
        this.lightningArcs.splice(i, 1);
      }
    }
  }

  _damageEnemy(enemy, rawDmg, srcX, srcY, knockback, stats, color = '#f8fafc') {
    if (enemy.hp <= 0) return;
    const isCrit = this._rand() < stats.critChance;
    const finalDmg = Math.max(1, Math.round(rawDmg * (isCrit ? 1.75 : 1)));
    enemy.hp -= finalDmg;
    enemy.hitFlash = 0.09;

    // Knockback (reduced for tanks & bosses)
    if (knockback > 0) {
      const dx = enemy.x - srcX;
      const dy = enemy.y - srcY;
      const len = Math.hypot(dx, dy) || 1;
      const resist = enemy.isBoss ? 0.08 : enemy.kind === 'tank' ? 0.32 : 1;
      enemy.vx += (dx / len) * knockback * resist;
      enemy.vy += (dy / len) * knockback * resist;
    }

    // Floating damage number
    if (this.damageNumbers.length >= MAX_DAMAGE_NUMBERS) {
      this.damageNumbers.shift();
    }
    this.damageNumbers.push({
      x: enemy.x + this._randRange(-10, 10),
      y: enemy.y - enemy.radius - 4,
      vy: isCrit ? -64 : -46,
      text: isCrit ? `${finalDmg}★` : `${finalDmg}`,
      color: isCrit ? '#fde68a' : color,
      crit: isCrit,
      life: isCrit ? 0.68 : 0.5,
      maxLife: isCrit ? 0.68 : 0.5,
      scale: isCrit ? 1.25 : 0.96,
    });

    if (enemy.hp <= 0) {
      this._onEnemyKilled(enemy);
    }
  }

  _onEnemyKilled(enemy) {
    this.kills += 1;
    this._spawnParticles(
      enemy.x,
      enemy.y,
      enemy.isBoss ? 28 : enemy.kind === 'tank' ? 11 : 6,
      enemy.isBoss ? '#e2a84b' : enemy.kind === 'splitter' ? '#fb923c' : '#f43f5e',
      enemy.isBoss ? 240 : 140
    );

    if (enemy.isBoss) {
      this.bossesDefeated += 1;
      this.shake = Math.max(this.shake, 13);
      // Drop Golden Supply Chest!
      this.chests.push({
        id: this.nextEntityId++,
        x: enemy.x,
        y: enemy.y,
        age: 0,
        bossName: enemy.bossName,
      });
      // Burst of golden XP gems + guaranteed Repair Core
      const gemCount = 8 + enemy.bossTier * 2;
      for (let i = 0; i < gemCount; i++) {
        const a = (i / gemCount) * Math.PI * 2 + this._randRange(-0.2, 0.2);
        const d = this._randRange(22, 64);
        this._spawnGem(enemy.x + Math.cos(a) * d, enemy.y + Math.sin(a) * d, 32, 3);
      }
      this.pickups.push({
        id: this.nextEntityId++,
        kind: 'repair',
        x: enemy.x + 28,
        y: enemy.y - 18,
        age: 0,
      });
      this._emit({ type: 'boss_killed', bossTier: enemy.bossTier, name: enemy.bossName });
      return;
    }

    // Splitter spawns 2 fast mini-scouts on death
    if (enemy.kind === 'splitter' && this._countRegularEnemies() < MAX_REGULAR_ENEMIES) {
      for (let k = -1; k <= 1; k += 2) {
        this.spawnEnemy('mini', enemy.x + k * 14, enemy.y + k * 8);
      }
    }

    // Drop XP gem
    this._spawnGem(enemy.x, enemy.y, enemy.xpValue, enemy.xpTier);

    // Rare utility drops from armored enemies
    if (enemy.kind === 'tank' || enemy.kind === 'splitter') {
      const roll = this._rand();
      if (roll < 0.035) {
        this.pickups.push({ id: this.nextEntityId++, kind: 'repair', x: enemy.x + 8, y: enemy.y, age: 0 });
      } else if (roll < 0.05) {
        this.pickups.push({ id: this.nextEntityId++, kind: 'magnet', x: enemy.x - 8, y: enemy.y, age: 0 });
      }
    }

    this._emit({ type: 'enemy_kill', kind: enemy.kind });
  }

  _stepEnemies(dt) {
    const px = this.player.x;
    const py = this.player.y;
    const pr = this.player.radius;

    // Remove dead enemies cleanly
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].hp <= 0) {
        this.enemies.splice(i, 1);
      }
    }

    const despawnDistSq = 1050 * 1050;

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      e.animPhase += dt * 4.5;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.bladeHitCd > 0) e.bladeHitCd = Math.max(0, e.bladeHitCd - dt);
      if (e.stunTimer > 0) e.stunTimer = Math.max(0, e.stunTimer - dt);

      const dx = px - e.x;
      const dy = py - e.y;
      const d2 = dx * dx + dy * dy;

      // Wrap distant regular enemies around spawn ring so player never outruns the battle
      if (!e.isBoss && d2 > despawnDistSq) {
        const a = this._randRange(0, Math.PI * 2);
        const r = clamp(this.viewRadius + 40, 400, 600);
        e.x = px + Math.cos(a) * r;
        e.y = py + Math.sin(a) * r;
        continue;
      }

      const d = Math.sqrt(d2) || 1;
      const nx = dx / d;
      const ny = dy / d;
      e.angle = Math.atan2(ny, nx);

      let moveSpeed = e.speed;
      if (e.stunTimer > 0) moveSpeed *= 0.22;
      if (e.isBoss && d > 580) moveSpeed *= 1.7;

      // Special movement for Dash Darts & Bosses
      if (e.kind === 'dart') {
        e.dashTimer -= dt;
        if (e.dashState === 'chase' && e.dashTimer <= 0 && d < 320) {
          e.dashState = 'dash';
          e.dashTimer = 0.55;
          e.dashVx = nx * moveSpeed * 2.55;
          e.dashVy = ny * moveSpeed * 2.55;
        } else if (e.dashState === 'dash') {
          e.vx += (e.dashVx - e.vx) * Math.min(1, dt * 10);
          e.vy += (e.dashVy - e.vy) * Math.min(1, dt * 10);
          if (e.dashTimer <= 0) {
            e.dashState = 'chase';
            e.dashTimer = this._randRange(2.1, 3.2);
          }
        }
      }

      if (e.kind !== 'dart' || e.dashState !== 'dash') {
        const desiredVx = nx * moveSpeed;
        const desiredVy = ny * moveSpeed;
        const accel = e.isBoss ? 5.5 : 7.5;
        e.vx += (desiredVx - e.vx) * Math.min(1, dt * accel);
        e.vy += (desiredVy - e.vy) * Math.min(1, dt * accel);
      }

      // Boss ranged radial burst + escort summon
      if (e.isBoss) {
        e.shootTimer -= dt;
        if (e.shootTimer <= 0 && d < 560) {
          e.shootTimer = Math.max(1.8, 3.1 - e.bossTier * 0.25);
          const count = 6 + Math.min(6, e.bossTier * 2);
          const baseA = Math.atan2(dy, dx);
          for (let k = 0; k < count; k++) {
            const a = baseA + (k / count) * Math.PI * 2;
            const spd = 195 + e.bossTier * 15;
            this.enemyBullets.push({
              x: e.x + Math.cos(a) * (e.radius + 4),
              y: e.y + Math.sin(a) * (e.radius + 4),
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd,
              radius: 7,
              dmg: Math.round(e.dmg * 0.72),
              life: 3.2,
            });
          }
          if (e.bossTier >= 2 && this._countRegularEnemies() < MAX_REGULAR_ENEMIES - 3) {
            for (let s = 0; s < 3; s++) {
              const a = baseA + (s - 1) * 0.9;
              this.spawnEnemy('scout', e.x + Math.cos(a) * (e.radius + 26), e.y + Math.sin(a) * (e.radius + 26));
            }
          }
        }
      }

      e.x += e.vx * dt;
      e.y += e.vy * dt;

      // Soft separation against a few nearby neighbors (fast O(n) neighbor pass)
      const checkSpan = Math.min(this.enemies.length, i + 10);
      for (let j = i + 1; j < checkSpan; j++) {
        const o = this.enemies[j];
        const sx = e.x - o.x;
        const sy = e.y - o.y;
        const minD = (e.radius + o.radius) * 0.85;
        const sd2 = sx * sx + sy * sy;
        if (sd2 > 0.01 && sd2 < minD * minD) {
          const sd = Math.sqrt(sd2);
          const push = (minD - sd) * 0.35;
          const pxPush = (sx / sd) * push;
          const pyPush = (sy / sd) * push;
          if (!e.isBoss) { e.x += pxPush; e.y += pyPush; }
          if (!o.isBoss) { o.x -= pxPush; o.y -= pyPush; }
        }
      }

      // Player contact damage
      const hitR = pr + e.radius - 3;
      if (distSq(px, py, e.x, e.y) <= hitR * hitR) {
        this._damagePlayer(e.dmg, e.x, e.y);
      }
    }
  }

  _stepEnemyBullets(dt) {
    const px = this.player.x;
    const py = this.player.y;
    const pr = this.player.radius;

    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const b = this.enemyBullets[i];
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.life <= 0) {
        this.enemyBullets.splice(i, 1);
        continue;
      }
      const rr = pr + b.radius - 2;
      if (distSq(px, py, b.x, b.y) <= rr * rr) {
        this._damagePlayer(b.dmg, b.x, b.y);
        this._spawnParticles(b.x, b.y, 5, '#f43f5e', 110);
        this.enemyBullets.splice(i, 1);
      }
    }
  }

  _damagePlayer(amount, srcX, srcY) {
    if (this.player.iFrames > 0 || this.player.hp <= 0) return;
    const dmg = Math.max(1, Math.round(amount));
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.player.iFrames = 0.42;
    this.player.hitFlash = 0.18;
    this.damageFlash = 1.0;
    this.damageDirAngle = Math.atan2(srcY - this.player.y, srcX - this.player.x);
    this.shake = Math.max(this.shake, 7.5);

    if (this.damageNumbers.length >= MAX_DAMAGE_NUMBERS) this.damageNumbers.shift();
    this.damageNumbers.push({
      x: this.player.x,
      y: this.player.y - 24,
      vy: -54,
      text: `-${dmg}`,
      color: '#f43f5e',
      crit: false,
      life: 0.72,
      maxLife: 0.72,
      scale: 1.15,
    });
    this._spawnParticles(this.player.x, this.player.y, 8, '#f43f5e', 155);
    this._emit({ type: 'player_hit', amount: dmg, hp: this.player.hp });
  }

  _spawnGem(x, y, value, tier = 1) {
    if (this.gems.length >= MAX_GEMS) {
      // Merge into farthest unmagnetized gem so zero XP is lost
      let victim = this.gems[0];
      let maxD2 = -1;
      for (let i = 0; i < this.gems.length; i++) {
        const g = this.gems[i];
        if (g.magnetized) continue;
        const d2 = distSq(g.x, g.y, this.player.x, this.player.y);
        if (d2 > maxD2) {
          maxD2 = d2;
          victim = g;
        }
      }
      victim.value += value;
      if (victim.value >= 32) victim.tier = 3;
      else if (victim.value >= 14) victim.tier = 2;
      return victim;
    }

    const gem = {
      id: this.nextEntityId++,
      x,
      y,
      vx: 0,
      vy: 0,
      value,
      tier,
      magnetized: false,
      recoilTimer: 0,
      age: 0,
    };
    this.gems.push(gem);
    return gem;
  }

  _stepGems(dt, stats) {
    const px = this.player.x;
    const py = this.player.y;
    const magR2 = stats.magnetRadius * stats.magnetRadius;
    const collectR2 = (this.player.radius + 13) ** 2;
    const pullSpeed = 480 + this.getPassiveLevel('magnet') * 55;

    for (let i = this.gems.length - 1; i >= 0; i--) {
      const g = this.gems[i];
      g.age += dt;
      const dx = px - g.x;
      const dy = py - g.y;
      const d2 = dx * dx + dy * dy;

      if (!g.magnetized && d2 <= magR2) {
        g.magnetized = true;
        g.recoilTimer = 0.085;
        const d = Math.sqrt(d2) || 1;
        g.vx = -(dx / d) * 140;
        g.vy = -(dy / d) * 140;
      }

      if (g.magnetized) {
        if (g.recoilTimer > 0) {
          g.recoilTimer -= dt;
        } else {
          const d = Math.sqrt(d2) || 1;
          const desiredVx = (dx / d) * pullSpeed;
          const desiredVy = (dy / d) * pullSpeed;
          g.vx += (desiredVx - g.vx) * Math.min(1, dt * 14);
          g.vy += (desiredVy - g.vy) * Math.min(1, dt * 14);
        }
        g.x += g.vx * dt;
        g.y += g.vy * dt;
      }

      if (distSq(px, py, g.x, g.y) <= collectR2) {
        this.player.xp += g.value;
        this.xpCombo = Math.min(11, this.xpCombo + 1);
        this.xpComboTimer = 0.45;
        this._emit({ type: 'xp_pickup', value: g.value, tier: g.tier, combo: this.xpCombo });
        this.gems.splice(i, 1);
      }
    }
  }

  _stepChests(dt) {
    const px = this.player.x;
    const py = this.player.y;
    const pickR2 = (this.player.radius + 26) ** 2;

    for (let i = this.chests.length - 1; i >= 0; i--) {
      const c = this.chests[i];
      c.age += dt;
      if (distSq(px, py, c.x, c.y) <= pickR2) {
        this.chests.splice(i, 1);
        this._openGoldenChest(c);
      }
    }
  }

  _openGoldenChest(chest) {
    this.chestsOpened += 1;
    const items = [];
    for (let roll = 0; roll < 3; roll++) {
      const candidate = this._pickJackpotUpgrade();
      this._applyUpgradeChoice(candidate);
      items.push(candidate);
    }

    // Celebratory safety burst + heal
    const heal = Math.round(this.player.maxHp * 0.25);
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
    this.player.iFrames = Math.max(this.player.iFrames, 1.2);
    this.levelUpFlash = 1.0;
    this.shake = Math.max(this.shake, 9);
    this._pushNearbyEnemies(210, 320);
    this._spawnParticles(chest.x, chest.y, 26, '#fde68a', 230);

    this.jackpotBanner = {
      items: items.map((it) => ({
        id: it.id,
        name: it.isEvolution ? `★ ${it.name}` : it.name,
        levelTag: it.isEvolution ? '★进化' : it.kind === 'overdrive' ? '超频' : `Lv.${it.nextLevel}`,
        isEvolution: Boolean(it.isEvolution),
        accent: it.accent,
      })),
      timer: 4.2,
    };

    this._emit({
      type: 'chest_jackpot',
      bossName: chest.bossName,
      items: this.jackpotBanner.items,
      heal,
    });
  }

  _pickJackpotUpgrade() {
    const pool = this._buildEligibleUpgrades();
    if (pool.length === 0) {
      return OVERDRIVE_CHOICES[Math.floor(this._rand() * OVERDRIVE_CHOICES.length)];
    }
    // Prioritize Lv.6 evolution, then owned weapons, then passives/new weapons
    const evo = pool.find((c) => c.isEvolution);
    if (evo) return evo;
    const ownedWeapons = pool.filter((c) => c.kind === 'weapon' && !c.isNew);
    if (ownedWeapons.length > 0 && this._rand() < 0.72) {
      return ownedWeapons[Math.floor(this._rand() * ownedWeapons.length)];
    }
    return pool[Math.floor(this._rand() * pool.length)];
  }

  _stepPickups(dt) {
    const px = this.player.x;
    const py = this.player.y;
    const pickR2 = (this.player.radius + 20) ** 2;

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.age += dt;
      if (distSq(px, py, pk.x, pk.y) <= pickR2) {
        this.pickups.splice(i, 1);
        if (pk.kind === 'repair') {
          const heal = 26;
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
          this.damageNumbers.push({
            x: px,
            y: py - 24,
            vy: -50,
            text: `+${heal} HP`,
            color: '#2dd4bf',
            crit: false,
            life: 0.75,
            maxLife: 0.75,
            scale: 1.1,
          });
          this._spawnParticles(px, py, 10, '#2dd4bf', 130);
          this._emit({ type: 'pickup_repair', heal });
        } else if (pk.kind === 'magnet') {
          this.magnetizeAllGems();
          this._spawnParticles(px, py, 14, '#38bdf8', 180);
          this._emit({ type: 'pickup_magnet' });
        }
      }
    }
  }

  magnetizeAllGems() {
    for (let i = 0; i < this.gems.length; i++) {
      this.gems[i].magnetized = true;
      this.gems[i].recoilTimer = 0.04;
    }
  }

  _pushNearbyEnemies(radius, force) {
    const r2 = radius * radius;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      const dx = e.x - this.player.x;
      const dy = e.y - this.player.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0.01 && d2 <= r2) {
        const d = Math.sqrt(d2);
        const resist = e.isBoss ? 0.15 : 1;
        e.vx += (dx / d) * force * resist;
        e.vy += (dy / d) * force * resist;
      }
    }
  }

  _triggerLevelUp() {
    this.player.xp -= this.player.xpNext;
    this.player.level += 1;
    this.player.xpNext = calcXpNext(this.player.level);
    this.levelUpFlash = 1.0;
    this._pushNearbyEnemies(165, 250);

    this.upgradeChoices = this._generateUpgradeChoices(3);
    this.state = 'levelup';
    this._emit({
      type: 'levelup',
      level: this.player.level,
      choices: this.upgradeChoices,
    });
  }

  _buildEligibleUpgrades() {
    const list = [];

    for (const w of WEAPONS) {
      const cur = this.getWeaponLevel(w.id);
      if (cur >= MAX_WEAPON_LEVEL) continue;
      const next = cur + 1;
      const isEvolution = next === MAX_WEAPON_LEVEL;
      list.push({
        id: w.id,
        kind: 'weapon',
        targetId: w.id,
        name: isEvolution ? w.evolvedName : w.name,
        subName: isEvolution ? `${w.name} · ★进化` : cur === 0 ? '新武器' : '武器强化',
        currentLevel: cur,
        nextLevel: next,
        isNew: cur === 0,
        isEvolution,
        accent: isEvolution ? '#fde68a' : w.accent,
        icon: w.icon,
        desc: w.levelDescs[next - 1],
        weight: isEvolution ? 12 : cur > 0 ? 4.2 : 2.6,
      });
    }

    for (const p of PASSIVES) {
      const cur = this.getPassiveLevel(p.id);
      if (cur >= MAX_PASSIVE_LEVEL) continue;
      const next = cur + 1;
      list.push({
        id: p.id,
        kind: 'passive',
        targetId: p.id,
        name: p.name,
        subName: cur === 0 ? '新被动模块' : '被动强化',
        currentLevel: cur,
        nextLevel: next,
        isNew: cur === 0,
        isEvolution: false,
        accent: p.accent,
        icon: p.icon,
        desc: p.perLevelDesc,
        weight: cur > 0 ? 2.8 : 2.2,
      });
    }

    return list;
  }

  _generateUpgradeChoices(count = 3) {
    const pool = this._buildEligibleUpgrades();
    const picked = [];

    // Always guarantee at least 1 evolution choice if any weapon is ready to evolve!
    const evoIdx = pool.findIndex((c) => c.isEvolution);
    if (evoIdx >= 0) {
      picked.push(pool.splice(evoIdx, 1)[0]);
    }

    while (picked.length < count && pool.length > 0) {
      let totalW = 0;
      for (let i = 0; i < pool.length; i++) totalW += pool[i].weight;
      let r = this._rand() * totalW;
      let chosenIdx = 0;
      for (let i = 0; i < pool.length; i++) {
        r -= pool[i].weight;
        if (r <= 0) {
          chosenIdx = i;
          break;
        }
      }
      picked.push(pool.splice(chosenIdx, 1)[0]);
    }

    // Fallback emergency overdrives if all weapons & passives are maxed
    for (let i = 0; i < OVERDRIVE_CHOICES.length && picked.length < count; i++) {
      picked.push({ ...OVERDRIVE_CHOICES[i], currentLevel: 0, nextLevel: 1, isNew: false, isEvolution: false });
    }

    return picked;
  }

  pickUpgrade(choiceId) {
    if (this.state !== 'levelup') return false;
    const choice = this.upgradeChoices.find((c) => c.id === choiceId);
    if (!choice) return false;

    this._applyUpgradeChoice(choice);
    this.upgradeChoices = [];
    this.state = 'playing';
    this.player.iFrames = Math.max(this.player.iFrames, 0.55);
    this._emit({
      type: choice.isEvolution ? 'weapon_evolved' : 'upgrade_picked',
      choice,
    });
    return true;
  }

  _applyUpgradeChoice(choice) {
    if (choice.kind === 'weapon') {
      const cur = this.getWeaponLevel(choice.targetId);
      const next = Math.min(MAX_WEAPON_LEVEL, cur + 1);
      this.weapons[choice.targetId] = next;
      if (choice.targetId === 'blades') {
        this._syncBlades(0);
      } else if (choice.targetId === 'drone') {
        this._syncDrones(0);
      } else {
        // Trigger newly picked weapon promptly for instant gratification!
        this.weaponTimers[choice.targetId] = Math.min(this.weaponTimers[choice.targetId] ?? 0.2, 0.15);
      }
    } else if (choice.kind === 'passive') {
      const cur = this.getPassiveLevel(choice.targetId);
      this.passives[choice.targetId] = Math.min(MAX_PASSIVE_LEVEL, cur + 1);
      if (choice.targetId === 'armor') {
        const stats = this.getStats();
        this.player.maxHp = stats.maxHp;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 24);
      }
    } else if (choice.kind === 'overdrive') {
      if (choice.targetId === 'od_heal') {
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 45);
      } else if (choice.targetId === 'od_fury') {
        this.overdriveDmgBonus += 0.12;
      } else if (choice.targetId === 'od_nova') {
        this.magnetizeAllGems();
        this.novaRings.push({
          x: this.player.x,
          y: this.player.y,
          radius: 20,
          maxRadius: 360,
          dmg: 140 * this.getStats().dmgMul,
          knockback: 420,
          life: 0.48,
          maxLife: 0.48,
          evolved: true,
          secondary: false,
          hitIds: new Set(),
        });
      }
    }
  }

  _findNearestEnemies(x, y, maxRange, limit) {
    const r2 = maxRange * maxRange;
    const matched = [];
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.hp <= 0) continue;
      const d2 = distSq(x, y, e.x, e.y);
      if (d2 <= r2) {
        matched.push({ e, d2 });
      }
    }
    matched.sort((a, b) => a.d2 - b.d2);
    return matched.slice(0, limit).map((item) => item.e);
  }

  _spawnParticles(x, y, count, color, speed = 130) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) {
        this.particles.shift();
      }
      const a = this._randRange(0, Math.PI * 2);
      const spd = this._randRange(speed * 0.35, speed);
      const life = this._randRange(0.2, 0.48);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: this._randRange(2, 4.4),
        color,
        life,
        maxLife: life,
      });
    }
  }

  _stepParticles(dt) {
    const drag = Math.exp(-5.5 * dt);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= drag;
      pt.vy *= drag;
    }
  }

  _stepDamageNumbers(dt) {
    for (let i = this.damageNumbers.length - 1; i >= 0; i--) {
      const dn = this.damageNumbers[i];
      dn.life -= dt;
      if (dn.life <= 0) {
        this.damageNumbers.splice(i, 1);
        continue;
      }
      dn.y += dn.vy * dt;
      dn.vy *= Math.exp(-3.8 * dt);
    }
  }

  getActiveBoss() {
    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].isBoss && this.enemies[i].hp > 0) return this.enemies[i];
    }
    return null;
  }

  getSnapshot() {
    const ship = SHIP_MAP[this.shipId] || SHIPS[0];
    const stats = this.getStats();
    const activeBoss = this.getActiveBoss();

    return {
      state: this.state,
      mode: this.mode,
      elapsed: this.elapsed,
      kills: this.kills,
      bossesDefeated: this.bossesDefeated,
      chestsOpened: this.chestsOpened,
      ship: {
        id: ship.id,
        name: ship.name,
        accent: ship.accent,
        hullStyle: ship.hullStyle,
      },
      player: {
        ...this.player,
        magnetRadius: stats.magnetRadius,
      },
      weapons: { ...this.weapons },
      passives: { ...this.passives },
      blades: this.blades,
      bladesEvolved: this.getWeaponLevel('blades') >= MAX_WEAPON_LEVEL,
      drones: this.drones,
      missiles: this.missiles,
      bolts: this.bolts,
      lightningArcs: this.lightningArcs,
      novaRings: this.novaRings,
      lanceStrikes: this.lanceStrikes,
      plasmaPillars: this.plasmaPillars,
      enemies: this.enemies,
      enemyBullets: this.enemyBullets,
      gems: this.gems,
      chests: this.chests,
      pickups: this.pickups,
      particles: this.particles,
      damageNumbers: this.damageNumbers,
      activeBoss: activeBoss
        ? {
          id: activeBoss.id,
          name: activeBoss.bossName,
          en: activeBoss.bossEn,
          hp: activeBoss.hp,
          maxHp: activeBoss.maxHp,
          color: activeBoss.bossColor,
        }
        : null,
      shake: this.shake,
      damageFlash: this.damageFlash,
      damageDirAngle: this.damageDirAngle,
      levelUpFlash: this.levelUpFlash,
      bossAlertBanner: this.bossAlertBanner,
      jackpotBanner: this.jackpotBanner,
    };
  }
}
