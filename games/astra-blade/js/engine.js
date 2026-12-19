import {
  ARENA_CHAMFER,
  ARENA_H,
  ARENA_PAD_X,
  ARENA_PAD_Y,
  ARENA_W,
  BOONS,
  BOONS_BY_ID,
  BOSS_ARCHETYPES,
  DUO_BY_ID,
  DUO_RESONANCES,
  ENEMY_ARCHETYPES,
  FIXED_DT,
  HAMMER_BY_ID,
  HAMMER_MODS,
  PATRONS,
  PATRON_LIST,
  RARITY_TIERS,
  REWARD_META,
  ROOM_SCHEDULE,
  SHOP_ITEMS,
  TOTAL_ROOMS,
  WEAPONS,
  WEAPON_LIST,
  getActPillars,
} from './data.js';

export function hashSeed(input) {
  const str = String(input ?? 'astra-blade');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed) {
  let state = (typeof seed === 'number' ? seed >>> 0 : hashSeed(seed)) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDailyKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailyWeaponId(dailyKey = getDailyKey()) {
  const idx = hashSeed(`astra-weapon-${dailyKey}`) % WEAPON_LIST.length;
  return WEAPON_LIST[idx].id;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function hypot(dx, dy) {
  return Math.hypot(dx, dy);
}

function normalizeAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function clampToArena(x, y, radius = 18) {
  const minX = ARENA_PAD_X + radius;
  const maxX = ARENA_W - ARENA_PAD_X - radius;
  const minY = ARENA_PAD_Y + radius;
  const maxY = ARENA_H - ARENA_PAD_Y - radius;
  let nx = clamp(x, minX, maxX);
  let ny = clamp(y, minY, maxY);

  // Enforce chamfered octagonal corners
  const c = ARENA_CHAMFER - radius * 0.4;
  const corners = [
    { dx: nx - ARENA_PAD_X, dy: ny - ARENA_PAD_Y, sx: 1, sy: 1 },
    { dx: ARENA_W - ARENA_PAD_X - nx, dy: ny - ARENA_PAD_Y, sx: -1, sy: 1 },
    { dx: nx - ARENA_PAD_X, dy: ARENA_H - ARENA_PAD_Y - ny, sx: 1, sy: -1 },
    { dx: ARENA_W - ARENA_PAD_X - nx, dy: ARENA_H - ARENA_PAD_Y - ny, sx: -1, sy: -1 },
  ];
  for (const corner of corners) {
    const sum = corner.dx + corner.dy;
    if (sum < c) {
      const push = (c - sum) * 0.52;
      nx += corner.sx * push;
      ny += corner.sy * push;
    }
  }
  return { x: clamp(nx, minX, maxX), y: clamp(ny, minY, maxY) };
}

function resolvePillars(x, y, radius, pillars) {
  let nx = x;
  let ny = y;
  for (const p of pillars) {
    const dx = nx - p.x;
    const dy = ny - p.y;
    const dist = Math.hypot(dx, dy);
    const minDist = radius + p.r;
    if (dist < minDist) {
      if (dist < 0.001) {
        nx += minDist;
      } else {
        const push = minDist - dist;
        nx += (dx / dist) * push;
        ny += (dy / dist) * push;
      }
    }
  }
  return { x: nx, y: ny };
}

export function pointInTelegraph(px, py, pRadius, t) {
  if (!t) return false;
  if (t.shape === 'ring') {
    const d = hypot(px - t.x, py - t.y);
    if (t.innerRadius > 0) {
      return d <= t.radius + pRadius * 0.65 && d >= Math.max(0, t.innerRadius - pRadius * 0.65);
    }
    return d <= t.radius + pRadius * 0.65;
  }
  if (t.shape === 'cone') {
    const dx = px - t.x;
    const dy = py - t.y;
    const d = hypot(dx, dy);
    if (d > t.length + pRadius * 0.65) return false;
    if (d < pRadius + 6) return true;
    const angle = Math.atan2(dy, dx);
    const diff = Math.abs(normalizeAngle(angle - t.angle));
    return diff <= t.arc * 0.5 + 0.08;
  }
  if (t.shape === 'line') {
    const dx = px - t.x;
    const dy = py - t.y;
    const cos = Math.cos(-t.angle);
    const sin = Math.sin(-t.angle);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    return lx >= -pRadius * 0.5 && lx <= t.length + pRadius * 0.5 && Math.abs(ly) <= t.width * 0.5 + pRadius * 0.6;
  }
  return false;
}

export class AstraBladeEngine {
  constructor(options = {}) {
    this.autoAimEnabled = options.autoAimEnabled !== false;
    this.paused = false;
    this.events = [];
    this.nextId = 1;
    this.startRun(options);
  }

  uid(prefix = 'e') {
    return `${prefix}_${this.nextId++}`;
  }

  emit(type, payload = {}) {
    this.events.push({ type, ...payload });
  }

  drainEvents() {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  startRun({ weaponId = null, mode = 'standard', seed = null, dailyKey = null } = {}) {
    this.mode = mode === 'daily' ? 'daily' : 'standard';
    this.dailyKey = dailyKey || getDailyKey();
    const resolvedSeed =
      seed !== null && seed !== undefined
        ? seed
        : this.mode === 'daily'
          ? `astra-blade-daily-${this.dailyKey}`
          : `astra-run-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
    this.seed = resolvedSeed;
    this.rng = createRng(resolvedSeed);

    const chosenWeaponId =
      weaponId && WEAPONS[weaponId]
        ? weaponId
        : this.mode === 'daily'
          ? getDailyWeaponId(this.dailyKey)
          : 'twinblades';
    const weapon = WEAPONS[chosenWeaponId];

    this.room = 1;
    this.act = 1;
    this.phase = 'combat'; // 'combat' | 'reward_choice' | 'gate_select' | 'shop' | 'victory' | 'defeat'
    this.currentRoomReward = 'boon_any';
    this.elapsed = 0;
    this.roomElapsed = 0;
    this.hitStopTimer = 0;
    this.bulletTimeTimer = 0;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.roomClearDelay = 0;
    this.pendingReward = null; // { kind: 'boon' | 'hammer', title, choices, returnPhase, patronFilter, minRarity }
    this.shopStock = [];
    this.gates = [];
    this.pillars = [];
    this.enemies = [];
    this.projectiles = [];
    this.hazards = [];
    this.droppedShards = [];
    this.slashEffects = [];
    this.lightningArcs = [];
    this.particles = [];
    this.popups = [];
    this.delayedActions = [];
    this.banner = { text: '', sub: '', color: '#f6c76b', timer: 0 };
    this.perfectDodgeClaimed = new Set();

    this.player = {
      x: ARENA_W * 0.5,
      y: ARENA_H - 145,
      vx: 0,
      vy: 0,
      radius: 18,
      aimAngle: -Math.PI * 0.5,
      moveX: 0,
      moveY: 0,
      weaponId: chosenWeaponId,
      hp: weapon.maxHp,
      maxHp: weapon.maxHp,
      shield: 0,
      gold: 0,
      rerolls: 3,
      globalDamageBonus: 0,
      dashCharges: weapon.dashCharges,
      maxDashCharges: weapon.dashCharges,
      dashRechargeTimer: 0,
      dashTimer: 0,
      dashInvulnTimer: 0,
      postDashWindow: 0,
      dashDirX: 0,
      dashDirY: -1,
      hitInvulnTimer: 0,
      attackComboStep: 0,
      attackComboWindow: 0,
      attackTimer: 0,
      attackCooldown: 0,
      specialCooldown: 0,
      castAmmo: 3,
      maxCastAmmo: 3,
      castCooldown: 0,
      empoweredCritHits: 0,
      shatterHealsThisRoom: 0,
      speedBoostTimer: 0,
      afterimages: [],
      boons: {}, // boonId -> { id, patron, slot, rarity, level, mult }
      duos: [], // array of duoId
      hammers: [], // array of hammerId
      buffer: { action: null, timer: 0, aimAngle: null },
    };

    this.stats = {
      score: 0,
      kills: 0,
      roomsCleared: 0,
      perfectDodges: 0,
      crits: 0,
      damageDealt: 0,
      damageTaken: 0,
      duosUnlocked: 0,
    };

    this.events = [];
    this.setupRoom(1, 'boon_any');
    this.emit('run_start', { weaponId: chosenWeaponId, mode: this.mode, dailyKey: this.dailyKey });
    return this.getSnapshot();
  }

  getWeapon() {
    return WEAPONS[this.player.weaponId];
  }

  hasBoon(boonId) {
    return Boolean(this.player.boons[boonId]);
  }

  getBoonMult(boonId) {
    return this.player.boons[boonId]?.mult || 0;
  }

  hasDuo(duoId) {
    return this.player.duos.includes(duoId);
  }

  hasHammer(hammerId) {
    return this.player.hammers.includes(hammerId);
  }

  getOwnedPatrons() {
    const set = new Set();
    for (const entry of Object.values(this.player.boons)) {
      set.add(entry.patron);
    }
    return set;
  }

  previewBoonSynergy(boon) {
    if (!boon) return { kind: 'none', duos: [], badgeText: '' };
    const owned = this.getOwnedPatrons();
    const unlockNow = [];
    const potential = [];

    for (const duo of DUO_RESONANCES) {
      if (this.hasDuo(duo.id)) continue;
      if (!duo.reqPatrons.includes(boon.patron)) continue;
      const partner = duo.reqPatrons.find((p) => p !== boon.patron);
      if (owned.has(partner)) {
        unlockNow.push(duo);
      } else {
        potential.push({ duo, partner: PATRONS[partner] });
      }
    }

    if (unlockNow.length > 0) {
      const names = unlockNow.map((d) => `【${d.name}】`).join(' + ');
      return {
        kind: 'unlock_now',
        duos: unlockNow,
        badgeText: `✦ 将立即解锁双重共振：${names}`,
      };
    }

    if (owned.has(boon.patron)) {
      const patronName = PATRONS[boon.patron].shortName;
      return {
        kind: 'deepen',
        duos: [],
        badgeText: `✦ 深化【${patronName}】体系 · 提升流派爆发`,
      };
    }

    if (potential.length > 0) {
      const first = potential[0];
      return {
        kind: 'synergy_path',
        duos: potential.map((p) => p.duo),
        badgeText: `✦ 搭配【${first.partner.shortName}】可合成【${first.duo.name}】`,
      };
    }

    return { kind: 'none', duos: [], badgeText: '' };
  }

  addBoon(boonId, rarity = 'common') {
    const spec = BOONS_BY_ID[boonId];
    if (!spec) return { ok: false, unlockedDuos: [] };
    const tier = RARITY_TIERS[rarity] || RARITY_TIERS.common;
    const prev = this.player.boons[boonId];
    if (prev) {
      prev.level += 1;
      prev.mult = Number((prev.mult + 0.28 * tier.mult).toFixed(2));
      if (tier.mult > RARITY_TIERS[prev.rarity].mult) {
        prev.rarity = tier.id;
      }
    } else {
      this.player.boons[boonId] = {
        id: boonId,
        patron: spec.patron,
        slot: spec.slot,
        rarity: tier.id,
        level: 1,
        mult: tier.mult,
      };
    }

    // Check automatic Duo Resonance unlocks!
    const owned = this.getOwnedPatrons();
    const unlockedDuos = [];
    for (const duo of DUO_RESONANCES) {
      if (this.hasDuo(duo.id)) continue;
      if (duo.reqPatrons.every((p) => owned.has(p))) {
        this.player.duos.push(duo.id);
        this.stats.duosUnlocked += 1;
        this.stats.score += 350;
        unlockedDuos.push(duo);
      }
    }

    if (unlockedDuos.length > 0) {
      const names = unlockedDuos.map((d) => `【${d.name}】`).join(' ');
      this.showBanner(`✦ 双重共振觉醒 ${names}`, unlockedDuos[0].desc, unlockedDuos[0].color, 2.8);
      this.emit('duo_unlock', { duos: unlockedDuos });
    } else {
      this.emit('boon_pick', { boonId, rarity: tier.id });
    }
    return { ok: true, unlockedDuos };
  }

  addHammer(hammerId) {
    const spec = HAMMER_BY_ID[hammerId];
    if (!spec || this.hasHammer(hammerId)) return false;
    this.player.hammers.push(hammerId);
    this.stats.score += 240;
    this.showBanner(`⚒ 锻造星锤：${spec.name}`, spec.desc, '#fbbf24', 2.4);
    this.emit('hammer_pick', { hammerId });
    return true;
  }

  showBanner(text, sub = '', color = '#f6c76b', duration = 2.0) {
    this.banner = { text, sub, color, timer: duration };
  }

  addPopup(x, y, text, color = '#f8fafc', size = 16, vy = -46) {
    this.popups.push({
      x,
      y,
      text: String(text),
      color,
      size,
      vy,
      life: 0.78,
      maxLife: 0.78,
    });
  }

  spawnParticles(x, y, color, count = 8, speed = 150, size = 3.5) {
    for (let i = 0; i < count; i++) {
      const a = this.rng() * Math.PI * 2;
      const spd = speed * (0.45 + this.rng() * 0.75);
      const life = 0.25 + this.rng() * 0.28;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        color,
        size: size * (0.65 + this.rng() * 0.6),
        life,
        maxLife: life,
      });
    }
  }

  // Room & Encounter Setup
  setupRoom(roomNum, rewardType = 'boon_any') {
    this.room = roomNum;
    const sched = ROOM_SCHEDULE[roomNum - 1] || ROOM_SCHEDULE[0];
    this.act = sched.act;
    this.currentRoomReward = rewardType;
    this.roomElapsed = 0;
    this.roomClearDelay = 0;
    this.enemies = [];
    this.projectiles = [];
    this.hazards = [];
    this.droppedShards = [];
    this.slashEffects = [];
    this.lightningArcs = [];
    this.delayedActions = [];
    this.gates = [];
    this.shopStock = [];
    this.perfectDodgeClaimed.clear();

    this.player.x = ARENA_W * 0.5;
    this.player.y = ARENA_H - 135;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.aimAngle = -Math.PI * 0.5;
    this.player.castAmmo = this.player.maxCastAmmo;
    this.player.dashCharges = this.player.maxDashCharges;
    this.player.shatterHealsThisRoom = 0;

    if (rewardType === 'shop' && sched.kind !== 'boss') {
      this.pillars = [];
      this.phase = 'shop';
      this.shopStock = this.generateShopStock();
      this.gates = this.generateGatesForNextRoom();
      this.showBanner(`第 ${roomNum} 室 · 星殿行商圣所`, '休整补给并挑选下一星门', '#34d399', 2.4);
      this.emit('shop_enter', { room: roomNum });
      return;
    }

    if (rewardType === 'fountain' && sched.kind !== 'boss') {
      this.pillars = [];
      const healAmt = Math.round(this.player.maxHp * 0.55);
      this.healPlayer(healAmt);
      this.player.rerolls += 1;
      this.phase = 'gate_select';
      this.gates = this.generateGatesForNextRoom();
      this.showBanner(`第 ${roomNum} 室 · 圣殿泉涌`, `生命回复 +${healAmt} · 命运重骰 +1`, '#2dd4bf', 2.6);
      this.emit('gate_open', { room: roomNum });
      return;
    }

    this.pillars = getActPillars(this.act);
    this.phase = 'combat';

    if (sched.kind === 'boss') {
      this.spawnBossEncounter(sched.bossId);
      const bossLabel =
        sched.bossId === 'boss_colossus'
          ? '第一幕殿主 · 熔炉巨像'
          : sched.bossId === 'boss_twins'
            ? '第二幕殿主 · 双子电弧猎手'
            : '终幕殿主 · 穹顶剑圣';
      this.showBanner(`第 ${roomNum} 室 · ${bossLabel}`, '看清地面赤红前摇，极限闪避反杀！', '#f43f5e', 2.6);
    } else {
      this.spawnCombatWave(roomNum);
      this.showBanner(`第 ${roomNum} 室 · ${sched.actName}「${sched.name}」`, `肃清星殿守卫以获取奖励`, '#f6c76b', 2.0);
    }
  }

  spawnEnemy(archetypeId, x, y, opts = {}) {
    const isBoss = Boolean(BOSS_ARCHETYPES[archetypeId]);
    const base = isBoss ? BOSS_ARCHETYPES[archetypeId] : ENEMY_ARCHETYPES[archetypeId];
    if (!base) return null;
    const roomScale = isBoss ? 1 : 1 + (this.room - 1) * 0.085;
    const pos = resolvePillars(x, y, base.radius, this.pillars);
    const clamped = clampToArena(pos.x, pos.y, base.radius);
    const maxHp = Math.round(base.hp * roomScale * (opts.hpMult || 1));
    const maxArmor = Math.round((base.armor || 0) * (isBoss ? 1 : 1 + (this.room - 1) * 0.06));
    const enemy = {
      id: this.uid(isBoss ? 'boss' : 'mob'),
      archetypeId,
      name: base.name,
      title: base.title || '',
      isBoss,
      twinRole: base.twinRole || null,
      x: clamped.x,
      y: clamped.y,
      vx: 0,
      vy: 0,
      radius: base.radius,
      speed: base.speed,
      hp: maxHp,
      maxHp,
      armor: maxArmor,
      maxArmor,
      damage: Math.round(base.damage * (isBoss ? 1 : 1 + (this.room - 1) * 0.04)),
      gold: base.gold,
      score: base.score,
      color: base.color,
      facing: Math.PI * 0.5,
      aiState: 'spawn', // 'spawn' | 'chase' | 'telegraph' | 'recover'
      stateTimer: 0.45,
      attackCooldown: 0.55 + this.rng() * 0.65,
      bossPhase: 1,
      bossPatternIndex: 0,
      bossSummoned: false,
      telegraphs: [], // active crimson floor telegraphs for this enemy's current attack
      telegraphElapsed: 0,
      telegraphDuration: 0.75,
      telegraphAttackId: null,
      burnStacks: 0,
      burnTimer: 0,
      burnTick: 0,
      chillStacks: 0,
      chillTimer: 0,
      shockedTimer: 0,
      armorShredTimer: 0,
      duoThermalCd: 0,
      lodgedShards: 0,
      lodgeEntries: [],
      flashTimer: 0,
    };
    this.enemies.push(enemy);
    return enemy;
  }

  spawnCombatWave(roomNum) {
    const pools = {
      1: ['sentinel', 'sentinel', 'archer'],
      2: ['sentinel', 'aegis', 'archer', 'mortar'],
      4: ['lancer', 'lancer', 'pylon', 'archer'],
      5: ['aegis', 'lancer', 'mortar', 'pylon', 'sentinel'],
      7: ['berserker', 'weaver', 'lancer', 'aegis'],
      8: ['berserker', 'weaver', 'mortar', 'pylon', 'lancer'],
    };
    const list = pools[roomNum] || ['sentinel', 'archer', 'aegis'];
    const spawnSpots = [
      { x: 255, y: 185 },
      { x: 785, y: 185 },
      { x: 520, y: 165 },
      { x: 225, y: 350 },
      { x: 815, y: 350 },
      { x: 520, y: 270 },
    ];
    list.forEach((id, i) => {
      const spot = spawnSpots[i % spawnSpots.length];
      const jitterX = (this.rng() - 0.5) * 44;
      const jitterY = (this.rng() - 0.5) * 32;
      this.spawnEnemy(id, spot.x + jitterX, spot.y + jitterY);
    });
  }

  spawnBossEncounter(bossId) {
    if (bossId === 'boss_colossus') {
      this.spawnEnemy('boss_colossus', ARENA_W * 0.5, 215);
    } else if (bossId === 'boss_twins') {
      this.spawnEnemy('boss_twins_alpha', ARENA_W * 0.36, 220);
      this.spawnEnemy('boss_twins_beta', ARENA_W * 0.64, 220);
    } else {
      this.spawnEnemy('boss_arbiter', ARENA_W * 0.5, 205);
    }
  }

  generateShopStock() {
    const items = SHOP_ITEMS.filter((item) => {
      if (item.id === 'shop_hammer') {
        return this.getAvailableHammers().length > 0;
      }
      return true;
    });
    // Pick 4 items deterministically (always include heal & boon or reroll)
    const mustHave = [items.find((i) => i.id === 'shop_heal'), items.find((i) => i.id === 'shop_boon')].filter(Boolean);
    const others = items.filter((i) => !mustHave.includes(i));
    const chosen = [...mustHave];
    while (chosen.length < 4 && others.length > 0) {
      const idx = Math.floor(this.rng() * others.length);
      chosen.push(others.splice(idx, 1)[0]);
    }
    return chosen.map((item) => ({ ...item, sold: false }));
  }

  getAvailableHammers() {
    return HAMMER_MODS.filter(
      (h) => h.weapon === this.player.weaponId && !this.hasHammer(h.id)
    );
  }

  generateBoonChoices({ patronFilter = null, minRarity = 'common', excludeIds = [] } = {}) {
    const excludeSet = new Set(excludeIds);
    let pool = BOONS.filter((b) => (!patronFilter || b.patron === patronFilter) && !excludeSet.has(b.id));
    if (pool.length < 3) {
      pool = BOONS.filter((b) => !patronFilter || b.patron === patronFilter);
    }
    // Prefer unowned boons first, then upgradeable owned boons
    const unowned = pool.filter((b) => !this.player.boons[b.id]);
    const owned = pool.filter((b) => this.player.boons[b.id]);
    const working = [...unowned];
    const picked = [];

    const takeFrom = (arr) => {
      const idx = Math.floor(this.rng() * arr.length);
      return arr.splice(idx, 1)[0];
    };

    while (picked.length < 3 && working.length > 0) {
      picked.push(takeFrom(working));
    }
    const ownedCopy = [...owned];
    while (picked.length < 3 && ownedCopy.length > 0) {
      picked.push(takeFrom(ownedCopy));
    }

    return picked.map((boon) => {
      const rRoll = this.rng();
      let rarity = 'common';
      if (minRarity === 'rare') {
        rarity = rRoll < 0.42 ? 'epic' : 'rare';
      } else if (minRarity === 'epic') {
        rarity = 'epic';
      } else {
        const epicChance = 0.14 + this.room * 0.02;
        const rareChance = 0.44 + this.room * 0.025;
        if (rRoll < epicChance) rarity = 'epic';
        else if (rRoll < rareChance) rarity = 'rare';
      }
      const existing = this.player.boons[boon.id];
      return {
        kind: 'boon',
        id: boon.id,
        boon,
        patron: PATRONS[boon.patron],
        rarity,
        rarityMeta: RARITY_TIERS[rarity],
        isUpgrade: Boolean(existing),
        nextLevel: existing ? existing.level + 1 : 1,
        synergy: this.previewBoonSynergy(boon),
      };
    });
  }

  generateHammerChoices(excludeIds = []) {
    const avail = this.getAvailableHammers();
    const filtered = avail.filter((h) => !excludeIds.includes(h.id));
    const pool = filtered.length >= 2 ? [...filtered] : [...avail];
    const picked = [];
    while (picked.length < 3 && pool.length > 0) {
      const idx = Math.floor(this.rng() * pool.length);
      picked.push(pool.splice(idx, 1)[0]);
    }
    return picked.map((hammer) => ({
      kind: 'hammer',
      id: hammer.id,
      hammer,
    }));
  }

  generateGatesForNextRoom(excludeRewards = []) {
    const nextRoom = this.room + 1;
    if (nextRoom > TOTAL_ROOMS) return [];
    const nextSched = ROOM_SCHEDULE[nextRoom - 1];
    if (nextSched.kind === 'boss') {
      return [
        {
          index: 0,
          rewardType: 'boss',
          meta: REWARD_META.boss,
          x: ARENA_W * 0.5,
          y: ARENA_PAD_Y + 34,
          radius: 44,
          synergyHint: null,
        },
      ];
    }

    const patronRewards = ['boon_pyro', 'boon_cryo', 'boon_volt', 'boon_gale'];
    const hasHammers = this.getAvailableHammers().length > 0;
    const candidates = [];

    if (nextRoom === 5 || nextRoom === 8) {
      // Ensure tactical prep options before Act 2 & Final Boss!
      candidates.push('shop');
      if (hasHammers) candidates.push('hammer');
      candidates.push('fountain');
      candidates.push(...patronRewards);
    } else if (nextRoom === 4 || nextRoom === 7) {
      if (hasHammers) candidates.push('hammer');
      candidates.push(...patronRewards, 'vitality', 'gold');
    } else {
      candidates.push(...patronRewards, 'vitality', 'gold');
      if (hasHammers && nextRoom >= 2) candidates.push('hammer');
    }

    const excludeSet = new Set(excludeRewards);
    let pool = candidates.filter((r) => !excludeSet.has(r));
    if (pool.length < 3) pool = [...candidates];

    const chosen = [];
    // Guarantee shop option appears on room 5 / 8 if not excluded
    if ((nextRoom === 5 || nextRoom === 8) && !excludeSet.has('shop')) {
      chosen.push('shop');
      pool = pool.filter((r) => r !== 'shop');
    }

    const gateCount = nextRoom === 2 ? 2 : 3;
    while (chosen.length < gateCount && pool.length > 0) {
      const idx = Math.floor(this.rng() * pool.length);
      const pick = pool.splice(idx, 1)[0];
      if (!chosen.includes(pick)) chosen.push(pick);
    }

    const xs = gateCount === 2 ? [ARENA_W * 0.36, ARENA_W * 0.64] : [ARENA_W * 0.27, ARENA_W * 0.5, ARENA_W * 0.73];
    const owned = this.getOwnedPatrons();

    return chosen.map((rewardType, idx) => {
      const meta = REWARD_META[rewardType] || REWARD_META.boon_pyro;
      let synergyHint = null;
      if (meta.patron && !owned.has(meta.patron) && owned.size > 0) {
        const duo = DUO_RESONANCES.find(
          (d) => !this.hasDuo(d.id) && d.reqPatrons.includes(meta.patron) && d.reqPatrons.some((p) => owned.has(p))
        );
        if (duo) synergyHint = `可解锁【${duo.name}】`;
      }
      return {
        index: idx,
        rewardType,
        meta,
        x: xs[idx],
        y: ARENA_PAD_Y + 34,
        radius: 42,
        synergyHint,
      };
    });
  }

  openRoomReward() {
    const sched = ROOM_SCHEDULE[this.room - 1];
    this.stats.roomsCleared = Math.max(this.stats.roomsCleared, this.room);
    this.stats.score += sched.kind === 'boss' ? 450 : 180;

    // Auto-collect any dropped cast shards
    this.droppedShards = [];
    this.player.castAmmo = this.player.maxCastAmmo;

    if (this.room >= TOTAL_ROOMS) {
      this.phase = 'victory';
      this.stats.score += 1500 + Math.round(this.player.hp * 8) + this.stats.perfectDodges * 100;
      this.showBanner('★ 星穹仲裁者陨落 · 星殿通关！', `最终评分 ${this.stats.score}`, '#f6c76b', 5.0);
      this.emit('victory', { stats: { ...this.stats } });
      return;
    }

    if (sched.kind === 'boss') {
      // Boss reward: heal 30%, +1 reroll, high-rarity boon choice!
      const heal = Math.round(this.player.maxHp * 0.3);
      this.healPlayer(heal);
      this.player.rerolls += 1;
      this.openChoiceModal({
        kind: 'boon',
        title: `第 ${this.act} 幕殿主战利品 · 耀星祝福`,
        patronFilter: null,
        minRarity: 'rare',
        returnPhase: 'gate_select',
      });
      return;
    }

    const rType = this.currentRoomReward;
    if (rType === 'hammer' && this.getAvailableHammers().length > 0) {
      this.openChoiceModal({
        kind: 'hammer',
        title: '锻造星锤 · 选择兵器改造',
        returnPhase: 'gate_select',
      });
      return;
    }
    if (rType === 'vitality') {
      this.player.maxHp += 25;
      this.healPlayer(35);
      this.showBanner('♥ 钛金星心吸收', '最大生命 +25 · 生命回复 +35', '#fb7185', 2.2);
      this.openGates();
      return;
    }
    if (rType === 'gold') {
      const goldGain = Math.round(95 * (1 + (this.hasBoon('gale_passive') ? 0.35 : 0)));
      this.player.gold += goldGain;
      this.player.rerolls += 1;
      this.showBanner('◆ 星金密库开启', `星币 +${goldGain} · 命运重骰 +1`, '#f6c76b', 2.2);
      this.openGates();
      return;
    }

    const meta = REWARD_META[rType];
    const patronFilter = meta?.patron || null;
    this.openChoiceModal({
      kind: 'boon',
      title: patronFilter ? `${PATRONS[patronFilter].name}的星殿祝福` : '众神星殿祝福 · 三选一',
      patronFilter,
      minRarity: this.room >= 7 ? 'rare' : 'common',
      returnPhase: 'gate_select',
    });
  }

  openChoiceModal({ kind = 'boon', title = '选择星神祝福', patronFilter = null, minRarity = 'common', returnPhase = 'gate_select' }) {
    const choices =
      kind === 'hammer'
        ? this.generateHammerChoices()
        : this.generateBoonChoices({ patronFilter, minRarity });
    if (choices.length === 0) {
      if (returnPhase === 'gate_select') this.openGates();
      else this.phase = returnPhase;
      return;
    }
    this.pendingReward = {
      kind,
      title,
      patronFilter,
      minRarity,
      returnPhase,
      choices,
    };
    this.phase = 'reward_choice';
    this.emit('reward_ready', { pendingReward: this.pendingReward });
  }

  choosePendingReward(choiceIndex) {
    if (this.phase !== 'reward_choice' || !this.pendingReward) return { ok: false };
    const choice = this.pendingReward.choices[choiceIndex];
    if (!choice) return { ok: false };

    let result = { ok: true, unlockedDuos: [] };
    if (choice.kind === 'boon') {
      result = this.addBoon(choice.id, choice.rarity);
    } else if (choice.kind === 'hammer') {
      this.addHammer(choice.id);
    }

    const nextPhase = this.pendingReward.returnPhase || 'gate_select';
    this.pendingReward = null;
    if (nextPhase === 'gate_select') {
      this.openGates();
    } else {
      this.phase = nextPhase;
    }
    return result;
  }

  rerollPendingChoice() {
    if (this.phase !== 'reward_choice' || !this.pendingReward) return { ok: false, reason: 'not_choosing' };
    if (this.player.rerolls <= 0) return { ok: false, reason: 'no_rerolls' };
    const prevIds = this.pendingReward.choices.map((c) => c.id);
    this.player.rerolls -= 1;

    if (this.pendingReward.kind === 'hammer') {
      this.pendingReward.choices = this.generateHammerChoices(prevIds);
    } else {
      this.pendingReward.choices = this.generateBoonChoices({
        patronFilter: this.pendingReward.patronFilter,
        minRarity: this.pendingReward.minRarity,
        excludeIds: prevIds,
      });
    }
    this.emit('reroll', { target: 'reward', remaining: this.player.rerolls });
    return { ok: true, choices: this.pendingReward.choices };
  }

  openGates() {
    this.phase = 'gate_select';
    this.gates = this.generateGatesForNextRoom();
    this.emit('gate_open', { room: this.room, gates: this.gates });
  }

  rerollGates() {
    if (this.phase !== 'gate_select' && this.phase !== 'shop') return { ok: false, reason: 'not_gate_phase' };
    if (this.gates.length <= 1) return { ok: false, reason: 'boss_gate_locked' };
    if (this.player.rerolls <= 0) return { ok: false, reason: 'no_rerolls' };
    const prevRewards = this.gates.map((g) => g.rewardType);
    this.player.rerolls -= 1;
    this.gates = this.generateGatesForNextRoom(prevRewards);
    this.emit('reroll', { target: 'gates', remaining: this.player.rerolls });
    return { ok: true, gates: this.gates };
  }

  selectGate(index) {
    if (this.phase !== 'gate_select' && this.phase !== 'shop') return false;
    const gate = this.gates[index];
    if (!gate) return false;
    this.setupRoom(this.room + 1, gate.rewardType);
    return true;
  }

  buyShopItem(itemId) {
    if (this.phase !== 'shop') return { ok: false, reason: 'not_in_shop' };
    const entry = this.shopStock.find((s) => s.id === itemId && !s.sold);
    if (!entry) return { ok: false, reason: 'unavailable' };
    if (this.player.gold < entry.cost) return { ok: false, reason: 'insufficient_gold' };

    this.player.gold -= entry.cost;
    entry.sold = true;
    this.emit('shop_buy', { itemId, cost: entry.cost });

    if (itemId === 'shop_heal') {
      const amt = Math.round(this.player.maxHp * 0.45);
      this.healPlayer(amt);
      this.addPopup(this.player.x, this.player.y - 24, `+${amt} HP`, '#2dd4bf', 18);
    } else if (itemId === 'shop_maxhp') {
      this.player.maxHp += 25;
      this.healPlayer(25);
      this.addPopup(this.player.x, this.player.y - 24, '上限 +25', '#fb7185', 18);
    } else if (itemId === 'shop_reroll') {
      this.player.rerolls += 2;
      this.addPopup(this.player.x, this.player.y - 24, '命运重骰 +2', '#38bdf8', 18);
    } else if (itemId === 'shop_damage') {
      this.player.globalDamageBonus += 0.16;
      this.addPopup(this.player.x, this.player.y - 24, '全伤 +16%', '#f6c76b', 18);
    } else if (itemId === 'shop_boon') {
      this.openChoiceModal({
        kind: 'boon',
        title: '行商耀星圣匣 · 祝福三选一',
        minRarity: 'rare',
        returnPhase: 'shop',
      });
    } else if (itemId === 'shop_hammer') {
      this.openChoiceModal({
        kind: 'hammer',
        title: '星砧锻造 · 兵器改造',
        returnPhase: 'shop',
      });
    }
    return { ok: true, itemId };
  }

  healPlayer(amount) {
    if (amount <= 0) return 0;
    const before = this.player.hp;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + amount);
    return this.player.hp - before;
  }

  // Input & Smart Auto-Aim
  setMoveInput(dx, dy) {
    const mag = Math.hypot(dx, dy);
    if (mag > 0.01) {
      this.player.moveX = dx / Math.max(1, mag);
      this.player.moveY = dy / Math.max(1, mag);
    } else {
      this.player.moveX = 0;
      this.player.moveY = 0;
    }
  }

  setAimAngle(angle) {
    if (Number.isFinite(angle)) {
      this.player.aimAngle = angle;
    }
  }

  resolveCombatAimAngle(explicitAngle = null, preferAutoAim = false) {
    if (Number.isFinite(explicitAngle)) {
      if (this.autoAimEnabled && this.enemies.length > 0) {
        // Gentle magnetism toward enemy within 22 degrees of cursor
        let best = null;
        let bestDiff = 0.38;
        for (const e of this.enemies) {
          if (e.hp <= 0) continue;
          const a = Math.atan2(e.y - this.player.y, e.x - this.player.x);
          const diff = Math.abs(normalizeAngle(a - explicitAngle));
          if (diff < bestDiff) {
            bestDiff = diff;
            best = a;
          }
        }
        if (best !== null) return best;
      }
      return explicitAngle;
    }

    if ((this.autoAimEnabled || preferAutoAim) && this.enemies.length > 0) {
      let best = null;
      let bestScore = Infinity;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        const d = hypot(e.x - this.player.x, e.y - this.player.y);
        // Slightly prefer enemies aligned with current movement direction
        let alignPenalty = 0;
        if (Math.hypot(this.player.moveX, this.player.moveY) > 0.2) {
          const moveAng = Math.atan2(this.player.moveY, this.player.moveX);
          const eAng = Math.atan2(e.y - this.player.y, e.x - this.player.x);
          alignPenalty = Math.abs(normalizeAngle(eAng - moveAng)) * 55;
        }
        const score = d + alignPenalty;
        if (score < bestScore) {
          bestScore = score;
          best = Math.atan2(e.y - this.player.y, e.x - this.player.x);
        }
      }
      if (best !== null) return best;
    }

    if (Math.hypot(this.player.moveX, this.player.moveY) > 0.2) {
      return Math.atan2(this.player.moveY, this.player.moveX);
    }
    return this.player.aimAngle;
  }

  // Player Combat Actions
  performAttack(explicitAngle = null) {
    if (this.phase !== 'combat' && this.phase !== 'gate_select' && this.phase !== 'shop') return false;
    if (this.player.attackCooldown > 0) {
      this.player.buffer = { action: 'attack', timer: 0.14, aimAngle: explicitAngle };
      return false;
    }

    const weapon = this.getWeapon();
    const angle = this.resolveCombatAimAngle(explicitAngle, explicitAngle === null);
    this.player.aimAngle = angle;

    const isDashStrike = this.player.dashTimer > 0 || this.player.postDashWindow > 0;
    const speedMult = weapon.id === 'gauntlets' && this.hasHammer('ham_ga_barrage') ? 1.26 : 1;

    let stepSpec;
    let comboIndex = 0;
    if (isDashStrike) {
      stepSpec = weapon.dashStrike;
      this.player.postDashWindow = 0;
      this.player.attackComboStep = 1;
      this.player.attackComboWindow = 0.68;
    } else {
      comboIndex = this.player.attackComboWindow > 0 ? this.player.attackComboStep : 0;
      stepSpec = weapon.combo[comboIndex];
      this.player.attackComboStep = (comboIndex + 1) % 3;
      this.player.attackComboWindow = 0.72;
    }

    this.player.attackTimer = stepSpec.duration / speedMult;
    this.player.attackCooldown = stepSpec.cooldown / speedMult;

    // Crisp forward lunge
    if (!isDashStrike && stepSpec.lunge) {
      this.player.vx += Math.cos(angle) * stepSpec.lunge;
      this.player.vy += Math.sin(angle) * stepSpec.lunge;
    }

    // Gauntlets hammer: combo finisher grants temporary star shield
    if (weapon.id === 'gauntlets' && !isDashStrike && comboIndex === 2 && this.hasHammer('ham_ga_barrage')) {
      this.player.shield = Math.min(30, this.player.shield + 14);
      this.addPopup(this.player.x, this.player.y - 26, '星盾 +14', '#38bdf8', 13);
    }

    const attackColor = this.getAttackTintColor(weapon.color);

    // Build hit geometry & visual slash
    const hitEnemies = new Set();
    let baseDmg = stepSpec.damage;
    if (isDashStrike && this.hasBoon('gale_dash')) {
      baseDmg *= 1 + 0.55 * this.getBoonMult('gale_dash');
    }
    if (isDashStrike && weapon.id === 'twinblades' && this.hasHammer('ham_tb_dash')) {
      baseDmg *= 1.7;
    }

    if (weapon.id === 'spear') {
      const fanAngles = this.hasHammer('ham_sp_fan') ? [angle - 0.28, angle, angle + 0.28] : [angle];
      const isBeam = !isDashStrike && comboIndex === 2 && this.hasHammer('ham_sp_beam');
      const reach = isBeam ? 360 : stepSpec.range;
      const width = isBeam ? 56 : stepSpec.width;

      for (const a of fanAngles) {
        this.slashEffects.push({
          kind: 'thrust',
          x: this.player.x,
          y: this.player.y,
          angle: a,
          range: reach,
          width,
          color: attackColor,
          isDashStrike,
          life: 0.19,
          maxLife: 0.19,
        });
        for (const e of this.enemies) {
          if (e.hp <= 0 || hitEnemies.has(e.id)) continue;
          const hit = pointInTelegraph(e.x, e.y, e.radius, {
            shape: 'line',
            x: this.player.x,
            y: this.player.y,
            angle: a,
            length: reach,
            width,
          });
          if (hit) {
            hitEnemies.add(e.id);
            if (isBeam) e.armor = 0;
          }
        }
      }
    } else {
      const dirSign = comboIndex % 2 === 0 ? 1 : -1;
      this.slashEffects.push({
        kind: 'arc',
        x: this.player.x,
        y: this.player.y,
        angle,
        range: stepSpec.range,
        arc: stepSpec.arc,
        dirSign,
        color: attackColor,
        isDashStrike,
        life: 0.2,
        maxLife: 0.2,
      });

      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        const hit = pointInTelegraph(e.x, e.y, e.radius, {
          shape: 'cone',
          x: this.player.x,
          y: this.player.y,
          angle,
          length: stepSpec.range,
          arc: stepSpec.arc,
        });
        if (hit) hitEnemies.add(e.id);
      }

      // Twinblades hammer: Crescent Wave projectile on every attack!
      if (weapon.id === 'twinblades' && this.hasHammer('ham_tb_wave')) {
        this.projectiles.push({
          id: this.uid('wave'),
          owner: 'player',
          kind: 'crescent_wave',
          x: this.player.x + Math.cos(angle) * 24,
          y: this.player.y + Math.sin(angle) * 24,
          vx: Math.cos(angle) * 690,
          vy: Math.sin(angle) * 690,
          angle,
          radius: 26,
          damage: baseDmg * 0.65,
          source: 'attack',
          pierce: true,
          hitIds: new Set(),
          color: attackColor,
          life: 0.46,
        });
      }
    }

    let landed = false;
    for (const enemyId of hitEnemies) {
      const enemy = this.enemies.find((e) => e.id === enemyId);
      if (!enemy || enemy.hp <= 0) continue;
      landed = true;
      this.applyPlayerHitToEnemy(enemy, baseDmg, {
        source: isDashStrike ? 'dash_strike' : 'attack',
        knockback: comboIndex === 2 ? 175 : 85,
        angle,
      });

      // Twinblades Dash-Strike hammer cross explosion
      if (isDashStrike && weapon.id === 'twinblades' && this.hasHammer('ham_tb_dash')) {
        const ex = enemy.x;
        const ey = enemy.y;
        this.delayedActions.push({
          timer: 0.42,
          fn: () => {
            this.slashEffects.push({
              kind: 'ring',
              x: ex,
              y: ey,
              radius: 92,
              color: '#f6c76b',
              life: 0.24,
              maxLife: 0.24,
            });
            for (const target of this.enemies) {
              if (target.hp > 0 && hypot(target.x - ex, target.y - ey) <= 92 + target.radius) {
                this.applyPlayerHitToEnemy(target, 38, { source: 'attack', knockback: 60 });
              }
            }
          },
        });
      }
    }

    if (landed) {
      this.hitStopTimer = Math.max(this.hitStopTimer, stepSpec.hitStop);
      this.shakeTimer = Math.max(this.shakeTimer, 0.09);
      this.shakeIntensity = Math.max(this.shakeIntensity, comboIndex === 2 ? 6.5 : 3.5);
    }

    this.emit('attack', {
      weaponId: weapon.id,
      comboStep: isDashStrike ? 2 : comboIndex,
      isDashStrike,
      landed,
    });
    return true;
  }

  performSpecial(explicitAngle = null) {
    if (this.phase !== 'combat' && this.phase !== 'gate_select' && this.phase !== 'shop') return false;
    if (this.player.specialCooldown > 0) {
      this.player.buffer = { action: 'special', timer: 0.14, aimAngle: explicitAngle };
      return false;
    }

    const weapon = this.getWeapon();
    const spec = weapon.special;
    const angle = this.resolveCombatAimAngle(explicitAngle, explicitAngle === null);
    this.player.aimAngle = angle;
    this.player.specialCooldown = spec.cooldown;
    const tint = this.getSpecialTintColor(weapon.accent);

    if (weapon.id === 'twinblades') {
      const doSpin = (dmgScale = 1) => {
        this.slashEffects.push({
          kind: 'ring',
          x: this.player.x,
          y: this.player.y,
          radius: spec.radius,
          color: tint,
          life: 0.26,
          maxLife: 0.26,
        });
        let hitAny = false;
        for (const e of this.enemies) {
          if (e.hp <= 0) continue;
          if (hypot(e.x - this.player.x, e.y - this.player.y) <= spec.radius + e.radius) {
            hitAny = true;
            this.applyPlayerHitToEnemy(e, spec.damage * dmgScale, {
              source: 'special',
              knockback: spec.knockback,
              angle: Math.atan2(e.y - this.player.y, e.x - this.player.x),
            });
          }
        }
        if (hitAny) {
          this.hitStopTimer = Math.max(this.hitStopTimer, spec.hitStop);
          this.shakeTimer = Math.max(this.shakeTimer, 0.12);
          this.shakeIntensity = Math.max(this.shakeIntensity, 6);
        }
      };

      doSpin(1);
      if (this.hasHammer('ham_tb_flurry')) {
        this.player.speedBoostTimer = 0.65;
        this.delayedActions.push({ timer: 0.22, fn: () => doSpin(0.85) });
      }
    } else if (weapon.id === 'spear') {
      // Boomerang Orbital Spear throw + return
      this.projectiles.push({
        id: this.uid('spear'),
        owner: 'player',
        kind: 'spear_boomerang',
        state: 'out', // 'out' | 'orbit' | 'return'
        x: this.player.x + Math.cos(angle) * 20,
        y: this.player.y + Math.sin(angle) * 20,
        startX: this.player.x,
        startY: this.player.y,
        vx: Math.cos(angle) * spec.speed,
        vy: Math.sin(angle) * spec.speed,
        angle,
        radius: spec.radius,
        damage: spec.damage,
        returnDamage: spec.returnDamage,
        maxDist: spec.range,
        orbitTimer: this.hasHammer('ham_sp_orbit') ? 0.55 : 0,
        orbitTick: 0,
        hitOutIds: new Set(),
        hitReturnIds: new Set(),
        color: tint,
        life: 3.0,
      });
    } else if (weapon.id === 'gauntlets') {
      // Leap forward + Armor-Breaking Shockwave!
      const dest = clampToArena(
        this.player.x + Math.cos(angle) * 56,
        this.player.y + Math.sin(angle) * 56,
        this.player.radius
      );
      const resolved = resolvePillars(dest.x, dest.y, this.player.radius, this.pillars);
      this.player.x = resolved.x;
      this.player.y = resolved.y;

      if (this.hasHammer('ham_ga_vacuum')) {
        for (const e of this.enemies) {
          if (e.hp <= 0) continue;
          const dx = this.player.x - e.x;
          const dy = this.player.y - e.y;
          const dist = hypot(dx, dy);
          if (dist > 36 && dist <= 235) {
            const pull = Math.min(dist - 34, 130);
            const np = clampToArena(e.x + (dx / dist) * pull, e.y + (dy / dist) * pull, e.radius);
            e.x = np.x;
            e.y = np.y;
          }
        }
      }

      const slamRadius = this.hasHammer('ham_ga_quake') ? spec.radius * 1.42 : spec.radius;
      const emitSlam = (rad, dmgMult = 1) => {
        this.slashEffects.push({
          kind: 'ring',
          x: this.player.x,
          y: this.player.y,
          radius: rad,
          color: tint,
          life: 0.3,
          maxLife: 0.3,
        });
        let hitAny = false;
        for (const e of this.enemies) {
          if (e.hp <= 0) continue;
          if (hypot(e.x - this.player.x, e.y - this.player.y) <= rad + e.radius) {
            hitAny = true;
            if (e.armor > 0) {
              e.armor = 0;
              this.addPopup(e.x, e.y - 30, '破甲!', '#f6c76b', 16);
            }
            this.applyPlayerHitToEnemy(e, spec.damage * dmgMult, {
              source: 'special',
              knockback: spec.knockback,
              angle: Math.atan2(e.y - this.player.y, e.x - this.player.x),
            });
          }
        }
        if (hitAny) {
          this.hitStopTimer = Math.max(this.hitStopTimer, spec.hitStop);
        }
        this.shakeTimer = Math.max(this.shakeTimer, 0.16);
        this.shakeIntensity = Math.max(this.shakeIntensity, 8.5);
      };

      emitSlam(slamRadius, 1);
      if (this.hasHammer('ham_ga_quake')) {
        this.delayedActions.push({ timer: 0.28, fn: () => emitSlam(slamRadius * 1.15, 0.65) });
      }
    }

    this.emit('special', { weaponId: weapon.id });
    return true;
  }

  performCast(explicitAngle = null) {
    if (this.phase !== 'combat' && this.phase !== 'gate_select' && this.phase !== 'shop') return false;
    if (this.player.castAmmo <= 0 || this.player.castCooldown > 0) return false;

    const angle = this.resolveCombatAimAngle(explicitAngle, explicitAngle === null);
    this.player.aimAngle = angle;
    this.player.castAmmo -= 1;
    this.player.castCooldown = 0.22;

    const weapon = this.getWeapon();
    const tint = this.getCastTintColor('#38bdf8');
    this.projectiles.push({
      id: this.uid('cast'),
      owner: 'player',
      kind: 'cast_shard',
      x: this.player.x + Math.cos(angle) * 20,
      y: this.player.y + Math.sin(angle) * 20,
      vx: Math.cos(angle) * 760,
      vy: Math.sin(angle) * 760,
      angle,
      radius: 12,
      damage: weapon.castDamage,
      color: tint,
      life: 1.05,
    });

    this.emit('cast', { remaining: this.player.castAmmo });
    return true;
  }

  performDash(dirX = null, dirY = null) {
    if (this.phase !== 'combat' && this.phase !== 'gate_select' && this.phase !== 'shop') return false;
    if (this.player.dashCharges <= 0 || this.player.dashTimer > 0.04) {
      this.player.buffer = { action: 'dash', timer: 0.12, aimAngle: null };
      return false;
    }

    let dx = dirX ?? this.player.moveX;
    let dy = dirY ?? this.player.moveY;
    const mag = Math.hypot(dx, dy);
    if (mag > 0.1) {
      dx /= mag;
      dy /= mag;
    } else {
      dx = Math.cos(this.player.aimAngle);
      dy = Math.sin(this.player.aimAngle);
    }

    const startX = this.player.x;
    const startY = this.player.y;
    this.player.dashCharges -= 1;
    this.player.dashTimer = 0.17;
    this.player.dashInvulnTimer = 0.24;
    this.player.postDashWindow = 0.14;
    this.player.dashDirX = dx;
    this.player.dashDirY = dy;
    this.player.afterimages.push({ x: startX, y: startY, angle: Math.atan2(dy, dx), life: 0.28, maxLife: 0.28 });

    // Dash Boons at origin
    if (this.hasBoon('pyro_dash')) {
      this.spawnHazard('pyro_trail', startX, startY, 54, 2.2, 26 * this.getBoonMult('pyro_dash'));
    }
    if (this.hasBoon('volt_dash')) {
      this.strikeLightningArea(startX, startY, 118, 32 * this.getBoonMult('volt_dash'));
    }

    // Immediate proactive Perfect Dodge check if dashing out of an imminent crimson telegraph!
    this.checkProactivePerfectDodge();

    this.emit('dash', { remaining: this.player.dashCharges });
    return true;
  }

  checkProactivePerfectDodge() {
    if (this.player.dashInvulnTimer <= 0) return false;
    for (const e of this.enemies) {
      if (e.hp <= 0 || e.aiState !== 'telegraph' || !e.telegraphAttackId) continue;
      const progress = e.telegraphDuration > 0 ? e.telegraphElapsed / e.telegraphDuration : 0;
      if (progress < 0.56) continue;
      if (this.perfectDodgeClaimed.has(e.telegraphAttackId)) continue;
      for (const t of e.telegraphs) {
        if (pointInTelegraph(this.player.x, this.player.y, this.player.radius + 10, t)) {
          this.triggerPerfectDodge(e.telegraphAttackId);
          return true;
        }
      }
    }
    return false;
  }

  triggerPerfectDodge(sourceId) {
    if (sourceId && this.perfectDodgeClaimed.has(sourceId)) return false;
    if (sourceId) this.perfectDodgeClaimed.add(sourceId);

    this.bulletTimeTimer = 0.35;
    this.player.dashCharges = Math.min(this.player.maxDashCharges, this.player.dashCharges + 1);
    const critCharges = this.hasBoon('gale_dash') ? 2 : 1;
    this.player.empoweredCritHits = Math.max(this.player.empoweredCritHits, critCharges);
    this.stats.perfectDodges += 1;
    this.stats.score += 120;

    this.slashEffects.push({
      kind: 'ring',
      x: this.player.x,
      y: this.player.y,
      radius: 112,
      color: '#7dd3fc',
      life: 0.32,
      maxLife: 0.32,
    });
    this.addPopup(this.player.x, this.player.y - 36, '⚡ 极限闪避!', '#7dd3fc', 20, -56);
    this.spawnParticles(this.player.x, this.player.y, '#38bdf8', 16, 220, 4);
    this.emit('perfect_dodge', { perfectDodges: this.stats.perfectDodges });
    return true;
  }

  // Damage, Boons & 6 Duo Resonances Engine
  getAttackTintColor(defaultColor) {
    if (this.hasBoon('pyro_attack')) return '#fb923c';
    if (this.hasBoon('cryo_attack')) return '#38bdf8';
    if (this.hasBoon('volt_attack')) return '#22d3ee';
    if (this.hasBoon('gale_attack')) return '#f6c76b';
    return defaultColor;
  }

  getSpecialTintColor(defaultColor) {
    if (this.hasBoon('pyro_special')) return '#fb923c';
    if (this.hasBoon('cryo_special')) return '#38bdf8';
    if (this.hasBoon('volt_special')) return '#facc15';
    if (this.hasBoon('gale_special')) return '#f6c76b';
    return defaultColor;
  }

  getCastTintColor(defaultColor) {
    if (this.hasBoon('pyro_cast')) return '#fb923c';
    if (this.hasBoon('cryo_cast')) return '#7dd3fc';
    if (this.hasBoon('volt_cast')) return '#22d3ee';
    if (this.hasBoon('gale_cast')) return '#f6c76b';
    return defaultColor;
  }

  applyPlayerHitToEnemy(enemy, rawBaseDmg, opts = {}) {
    if (!enemy || enemy.hp <= 0) return { damage: 0, isCrit: false };
    const source = opts.source || 'attack'; // 'attack' | 'dash_strike' | 'special' | 'cast' | 'volt' | 'burn' | 'shatter' | 'duo'
    let dmg = rawBaseDmg * (1 + this.player.globalDamageBonus);
    let critChance = this.hasBoon('gale_passive') ? 0.08 * this.getBoonMult('gale_passive') : 0;
    let element = opts.element || null;

    // Slot-specific boon scaling
    if (source === 'attack' || source === 'dash_strike') {
      if (this.hasBoon('pyro_attack')) {
        dmg *= 1 + 0.35 * this.getBoonMult('pyro_attack');
        element = 'pyro';
      }
      if (this.hasBoon('cryo_attack')) {
        dmg *= 1 + 0.28 * this.getBoonMult('cryo_attack');
        element = element || 'cryo';
      }
      if (this.hasBoon('volt_attack')) {
        dmg *= 1 + 0.18 * this.getBoonMult('volt_attack');
        element = element || 'volt';
      }
      if (this.hasBoon('gale_attack')) {
        dmg *= 1 + 0.25 * this.getBoonMult('gale_attack');
        critChance += 0.24 * this.getBoonMult('gale_attack');
      }
      if (source === 'dash_strike' && this.hasBoon('gale_dash')) {
        critChance += 0.20 * this.getBoonMult('gale_dash');
      }
    } else if (source === 'special') {
      if (this.hasBoon('pyro_special')) {
        dmg *= 1 + 0.42 * this.getBoonMult('pyro_special');
        element = 'pyro';
      }
      if (this.hasBoon('cryo_special')) {
        dmg *= 1 + 0.38 * this.getBoonMult('cryo_special');
        if (enemy.chillStacks > 0) dmg *= 1.25;
        element = element || 'cryo';
      }
      if (this.hasBoon('volt_special')) {
        dmg *= 1 + 0.26 * this.getBoonMult('volt_special');
        element = element || 'volt';
      }
      if (this.hasBoon('gale_special')) {
        dmg *= 1 + 0.32 * this.getBoonMult('gale_special');
        critChance += 0.28 * this.getBoonMult('gale_special');
        enemy.armorShredTimer = Math.max(enemy.armorShredTimer, 4.0);
        if (enemy.armor > 0) enemy.armor = Math.max(0, enemy.armor - Math.round(enemy.maxArmor * 0.35));
      }
    } else if (source === 'cast') {
      if (this.hasBoon('pyro_cast')) {
        dmg *= 1 + 0.40 * this.getBoonMult('pyro_cast');
        element = 'pyro';
      }
      if (this.hasBoon('cryo_cast')) {
        dmg *= 1 + 0.25 * this.getBoonMult('cryo_cast');
        element = element || 'cryo';
      }
      if (this.hasBoon('volt_cast')) {
        dmg *= 1 + 0.20 * this.getBoonMult('volt_cast');
        element = element || 'volt';
      }
      if (this.hasBoon('gale_cast')) {
        dmg *= 1 + 0.35 * this.getBoonMult('gale_cast');
        critChance += 0.30 * this.getBoonMult('gale_cast');
      }
    }

    // Vulnerability modifiers: Lodged Star Shard (+25% / +40%) & Armor Shred (+20%)
    if (enemy.lodgedShards > 0) {
      const vuln = this.hasBoon('gale_cast') ? 0.40 : 0.25;
      dmg *= 1 + vuln;
    }
    if (enemy.armorShredTimer > 0) {
      dmg *= 1.2;
    }

    // Duo: Pyro + Gale (+25% crit chance on burning foes)
    if (this.hasDuo('duo_pyro_gale') && enemy.burnStacks > 0) {
      critChance += 0.25;
    }

    // Crit evaluation (Guaranteed from Perfect Dodge!)
    const canCrit =
      source === 'attack' ||
      source === 'dash_strike' ||
      source === 'special' ||
      source === 'cast' ||
      opts.forceCrit ||
      (source === 'volt' && this.hasDuo('duo_gale_volt'));

    let isCrit = Boolean(opts.forceCrit);
    let consumedEmpowered = false;
    if (canCrit && !isCrit) {
      if (this.player.empoweredCritHits > 0 && (source === 'attack' || source === 'dash_strike' || source === 'special' || source === 'cast')) {
        isCrit = true;
        consumedEmpowered = true;
        this.player.empoweredCritHits -= 1;
        dmg *= 1.3;
      } else if (critChance > 0 && this.rng() < Math.min(0.95, critChance)) {
        isCrit = true;
      }
    }

    if (isCrit) {
      let critMult = 2.0 + (this.hasBoon('gale_passive') ? 0.45 * this.getBoonMult('gale_passive') : 0);
      if (this.hasDuo('duo_cryo_gale') && enemy.chillStacks > 0) {
        critMult += 0.65;
      }
      dmg *= critMult;
      this.stats.crits += 1;
    }

    // Armor mitigates 35% of non-true damage unless armor is broken
    let finalDmg = Math.max(1, Math.round(dmg));
    if (enemy.armor > 0 && !opts.trueDamage) {
      const armorAbsorb = Math.min(enemy.armor, Math.round(finalDmg * 0.7));
      enemy.armor -= armorAbsorb;
      finalDmg = Math.max(1, Math.round(finalDmg * 0.65));
    }

    enemy.hp -= finalDmg;
    enemy.flashTimer = 0.11;
    this.stats.damageDealt += finalDmg;

    // Knockback (Bosses resist heavy knockback)
    if (opts.knockback && !enemy.isBoss && enemy.armor <= 0) {
      const ka = opts.angle ?? Math.atan2(enemy.y - this.player.y, enemy.x - this.player.x);
      enemy.vx += Math.cos(ka) * opts.knockback;
      enemy.vy += Math.sin(ka) * opts.knockback;
    }

    // Floating combat text
    const textColor = isCrit
      ? '#fde047'
      : element === 'pyro'
        ? '#fb923c'
        : element === 'cryo'
          ? '#7dd3fc'
          : element === 'volt'
            ? '#67e8f9'
            : '#f8fafc';
    const label = isCrit ? `${finalDmg}!` : String(finalDmg);
    this.addPopup(
      enemy.x + (this.rng() - 0.5) * 20,
      enemy.y - enemy.radius - 8,
      consumedEmpowered ? `★ ${label}` : label,
      textColor,
      isCrit ? 21 : 15
    );

    this.spawnParticles(enemy.x, enemy.y, textColor, isCrit ? 12 : 6, isCrit ? 200 : 120, isCrit ? 4 : 3);
    this.emit('hit', { isCrit, element, damage: finalDmg });

    // Apply elemental statuses & Secondary Boon procs (avoid infinite recursion via opts.noProcs)
    if (!opts.noProcs && enemy.hp > 0) {
      if (source === 'attack' || source === 'dash_strike') {
        if (this.hasBoon('pyro_attack')) this.applyBurn(enemy, 2);
        if (this.hasBoon('cryo_attack')) this.applyChill(enemy, 1);
        if (this.hasBoon('volt_attack')) {
          this.triggerChainLightning(enemy, 20 * this.getBoonMult('volt_attack'), 3);
        }
      } else if (source === 'special') {
        if (this.hasBoon('pyro_special')) {
          this.applyBurn(enemy, 2);
          this.triggerPyroExplosion(enemy.x, enemy.y, 115, 30 * this.getBoonMult('pyro_special'));
        }
        if (this.hasBoon('cryo_special')) this.applyChill(enemy, 2);
        if (this.hasBoon('volt_special')) {
          this.strikeLightningArea(enemy.x, enemy.y, 92, 36 * this.getBoonMult('volt_special'));
          this.triggerChainLightning(enemy, 20 * this.getBoonMult('volt_special'), 2);
        }
      } else if (source === 'cast') {
        if (this.hasBoon('pyro_cast')) {
          this.applyBurn(enemy, 3);
          this.triggerPyroExplosion(enemy.x, enemy.y, 125, 36 * this.getBoonMult('pyro_cast'));
        }
        if (this.hasBoon('cryo_cast')) {
          this.triggerCryoNova(enemy.x, enemy.y, 130, 22 * this.getBoonMult('cryo_cast'), 2);
        }
      }

      // Duo: Gale + Volt — Every Crit launches a bonus high-voltage lightning chain!
      if (isCrit && this.hasDuo('duo_gale_volt') && source !== 'volt') {
        this.triggerChainLightning(enemy, 40, 2, true);
      }

      // Duo: Pyro + Gale — Crit detonates all remaining Burn for 140% Solar Execution!
      if (isCrit && this.hasDuo('duo_pyro_gale') && enemy.burnStacks > 0 && enemy.hp > 0) {
        const execDmg = Math.round(enemy.burnStacks * 22 * 1.4);
        enemy.burnStacks = 0;
        enemy.burnTimer = 0;
        this.slashEffects.push({ kind: 'ring', x: enemy.x, y: enemy.y, radius: 74, color: '#fbbf24', life: 0.24, maxLife: 0.24 });
        this.addPopup(enemy.x, enemy.y - enemy.radius - 28, `烈阳斩 ${execDmg}!`, '#fbbf24', 18);
        this.applyPlayerHitToEnemy(enemy, execDmg, { source: 'duo', element: 'pyro', trueDamage: true, noProcs: true });
      }
    }

    if (enemy.hp <= 0) {
      this.handleEnemyKilled(enemy);
    }

    return { damage: finalDmg, isCrit };
  }

  applyBurn(enemy, stacks = 1) {
    if (!enemy || enemy.hp <= 0) return;
    enemy.burnStacks = Math.min(8, enemy.burnStacks + stacks);
    enemy.burnTimer = 4.2;
    this.checkThermalAnnihilation(enemy);
  }

  applyChill(enemy, stacks = 1) {
    if (!enemy || enemy.hp <= 0) return;
    enemy.chillStacks = Math.min(5, enemy.chillStacks + stacks);
    enemy.chillTimer = 4.5;
    this.checkThermalAnnihilation(enemy);
    if (enemy.chillStacks >= 5 && enemy.hp > 0) {
      this.triggerCryoShatter(enemy);
    }
  }

  // Duo 1: Pyro + Cryo — 冰火热寂爆!
  checkThermalAnnihilation(enemy) {
    if (!this.hasDuo('duo_pyro_cryo')) return false;
    if (!enemy || enemy.hp <= 0 || enemy.duoThermalCd > 0) return false;
    if (enemy.burnStacks <= 0 || enemy.chillStacks <= 0) return false;

    const totalStacks = enemy.burnStacks + enemy.chillStacks;
    const blastDmg = 95 + totalStacks * 14;
    enemy.duoThermalCd = 0.55;
    enemy.burnStacks = Math.floor(enemy.burnStacks * 0.5);
    enemy.chillStacks = Math.floor(enemy.chillStacks * 0.5);

    this.slashEffects.push({ kind: 'ring', x: enemy.x, y: enemy.y, radius: 138, color: '#fb923c', life: 0.32, maxLife: 0.32 });
    this.slashEffects.push({ kind: 'ring', x: enemy.x, y: enemy.y, radius: 98, color: '#38bdf8', life: 0.28, maxLife: 0.28 });
    this.addPopup(enemy.x, enemy.y - enemy.radius - 30, '✦ 冰火热寂爆!', '#fb923c', 18);
    this.emit('shatter', { duo: 'duo_pyro_cryo' });

    for (const target of this.enemies) {
      if (target.hp > 0 && hypot(target.x - enemy.x, target.y - enemy.y) <= 138 + target.radius) {
        this.applyPlayerHitToEnemy(target, blastDmg, { source: 'duo', element: 'pyro', trueDamage: true, noProcs: true });
      }
    }
    return true;
  }

  triggerCryoShatter(enemy) {
    enemy.chillStacks = 1;
    const bonus = this.hasBoon('cryo_passive') ? 0.60 * this.getBoonMult('cryo_passive') : 0;
    const shatterDmg = Math.round(68 * (1 + bonus));
    const forceCrit = this.hasDuo('duo_cryo_gale');

    this.slashEffects.push({ kind: 'ring', x: enemy.x, y: enemy.y, radius: 122, color: '#7dd3fc', life: 0.28, maxLife: 0.28 });
    this.addPopup(enemy.x, enemy.y - enemy.radius - 26, forceCrit ? '✦ 极寒碎冰暴击!' : '❄ 碎冰爆!', '#7dd3fc', 17);
    this.spawnParticles(enemy.x, enemy.y, '#bae6fd', 14, 210, 4);
    this.emit('shatter', { enemyId: enemy.id });

    if (this.hasBoon('cryo_passive') && this.player.shatterHealsThisRoom < 5) {
      this.player.shatterHealsThisRoom += 1;
      const heal = Math.round(4 * this.getBoonMult('cryo_passive'));
      this.healPlayer(heal);
      this.addPopup(this.player.x, this.player.y - 24, `+${heal}`, '#2dd4bf', 14);
    }

    if (forceCrit && this.player.castAmmo < this.player.maxCastAmmo) {
      this.player.castAmmo += 1;
    }

    for (const target of this.enemies) {
      if (target.hp > 0 && hypot(target.x - enemy.x, target.y - enemy.y) <= 122 + target.radius) {
        this.applyPlayerHitToEnemy(target, shatterDmg, {
          source: 'shatter',
          element: 'cryo',
          forceCrit,
          noProcs: true,
        });
      }
    }
  }

  triggerPyroExplosion(x, y, radius, dmg) {
    this.slashEffects.push({ kind: 'ring', x, y, radius, color: '#fb923c', life: 0.26, maxLife: 0.26 });
    this.spawnParticles(x, y, '#f97316', 12, 185, 4);
    for (const target of this.enemies) {
      if (target.hp > 0 && hypot(target.x - x, target.y - y) <= radius + target.radius) {
        this.applyBurn(target, 1);
        this.applyPlayerHitToEnemy(target, dmg, { source: 'burn', element: 'pyro', noProcs: true });
      }
    }
  }

  triggerCryoNova(x, y, radius, dmg, chillStacks = 2) {
    this.slashEffects.push({ kind: 'ring', x, y, radius, color: '#38bdf8', life: 0.26, maxLife: 0.26 });
    this.spawnParticles(x, y, '#7dd3fc', 12, 165, 3.5);
    for (const target of this.enemies) {
      if (target.hp > 0 && hypot(target.x - x, target.y - y) <= radius + target.radius) {
        this.applyChill(target, chillStacks);
        this.applyPlayerHitToEnemy(target, dmg, { source: 'shatter', element: 'cryo', noProcs: true });
      }
    }
  }

  strikeLightningArea(x, y, radius, baseDmg) {
    const voltBonus = this.hasBoon('volt_passive') ? 0.35 * this.getBoonMult('volt_passive') : 0;
    const dmg = baseDmg * (1 + voltBonus);
    this.lightningArcs.push({ x1: x, y1: y - 160, x2: x, y2: y, color: '#facc15', life: 0.22, maxLife: 0.22 });
    this.slashEffects.push({ kind: 'ring', x, y, radius: radius * 0.85, color: '#22d3ee', life: 0.22, maxLife: 0.22 });
    this.emit('lightning', {});
    for (const e of this.enemies) {
      if (e.hp > 0 && hypot(e.x - x, e.y - y) <= radius + e.radius) {
        this.applyVoltHit(e, dmg);
      }
    }
  }

  triggerChainLightning(originEnemy, baseDmg, baseBounces = 3, fromCritDuo = false) {
    const bonusBounces = this.hasBoon('volt_passive') ? 2 : 0;
    const voltBonus = this.hasBoon('volt_passive') ? 0.35 * this.getBoonMult('volt_passive') : 0;
    const bounces = baseBounces + bonusBounces;
    const dmg = baseDmg * (1 + voltBonus);

    const visited = new Set([originEnemy.id]);
    let current = originEnemy;
    this.emit('lightning', {});

    if (fromCritDuo) {
      this.applyVoltHit(originEnemy, dmg);
    }

    for (let i = 0; i < bounces; i++) {
      let next = null;
      let bestDist = 270;
      for (const cand of this.enemies) {
        if (cand.hp <= 0 || visited.has(cand.id)) continue;
        const d = hypot(cand.x - current.x, cand.y - current.y);
        if (d < bestDist) {
          bestDist = d;
          next = cand;
        }
      }
      if (!next) break;
      visited.add(next.id);
      this.lightningArcs.push({
        x1: current.x,
        y1: current.y,
        x2: next.x,
        y2: next.y,
        color: fromCritDuo ? '#f6c76b' : '#22d3ee',
        life: 0.22,
        maxLife: 0.22,
      });
      this.applyVoltHit(next, dmg);
      current = next;
    }
  }

  applyVoltHit(enemy, baseDmg) {
    if (!enemy || enemy.hp <= 0) return;
    let dmg = baseDmg;

    // Duo: Volt + Cryo — 超导冰雷阵 (+75% dmg + conductive frost ring!)
    if (this.hasDuo('duo_volt_cryo') && enemy.chillStacks > 0) {
      dmg *= 1.75;
      this.spawnHazard('superconduct', enemy.x, enemy.y, 76, 2.5, 22);
      this.addPopup(enemy.x, enemy.y - enemy.radius - 26, '✦ 超导冲击!', '#38bdf8', 15);
    }

    // Duo: Pyro + Volt — 等离子雷瀑 (refresh burn + splash plasma to 2 nearby foes!)
    if (this.hasDuo('duo_pyro_volt') && enemy.burnStacks > 0) {
      enemy.burnTimer = 4.5;
      this.addPopup(enemy.x, enemy.y - enemy.radius - 26, '✦ 等离子雷瀑!', '#facc15', 15);
      let splashed = 0;
      for (const other of this.enemies) {
        if (other.id === enemy.id || other.hp <= 0) continue;
        if (hypot(other.x - enemy.x, other.y - enemy.y) <= 210) {
          this.lightningArcs.push({
            x1: enemy.x,
            y1: enemy.y,
            x2: other.x,
            y2: other.y,
            color: '#fb923c',
            life: 0.24,
            maxLife: 0.24,
          });
          this.applyPlayerHitToEnemy(other, 34, { source: 'duo', element: 'volt', noProcs: true });
          splashed += 1;
          if (splashed >= 2) break;
        }
      }
    }

    if (this.hasBoon('volt_passive') && !enemy.isBoss && this.rng() < 0.22) {
      enemy.shockedTimer = Math.max(enemy.shockedTimer, 0.35);
    }

    this.applyPlayerHitToEnemy(enemy, dmg, { source: 'volt', element: 'volt', noProcs: true });
  }

  spawnHazard(kind, x, y, radius, life, dps) {
    this.hazards.push({
      id: this.uid('haz'),
      kind,
      x,
      y,
      radius,
      life,
      maxLife: life,
      dps,
      tick: 0.15,
    });
  }

  handleEnemyKilled(enemy) {
    if (enemy._killed) return;
    enemy._killed = true;
    this.stats.kills += 1;
    this.stats.score += enemy.score;

    const goldMult = 1 + (this.hasBoon('gale_passive') ? 0.35 * this.getBoonMult('gale_passive') : 0);
    const goldGain = Math.round(enemy.gold * goldMult);
    this.player.gold += goldGain;

    // Pop out lodged Cast Star Shards!
    for (let i = 0; i < enemy.lodgedShards; i++) {
      const a = this.rng() * Math.PI * 2;
      this.droppedShards.push({
        x: enemy.x + Math.cos(a) * 18,
        y: enemy.y + Math.sin(a) * 18,
        life: 6.0,
      });
    }
    enemy.lodgedShards = 0;
    enemy.lodgeEntries = [];

    // Pyro Passive: 余烬聚变 explosion on burning enemy death
    if (this.hasBoon('pyro_passive') && enemy.burnStacks > 0) {
      this.triggerPyroExplosion(enemy.x, enemy.y, 135, 58 * this.getBoonMult('pyro_passive'));
    }

    // Twin boss rage when partner dies!
    if (enemy.twinRole) {
      const sibling = this.enemies.find((e) => e.id !== enemy.id && e.hp > 0 && e.twinRole);
      if (sibling && sibling.bossPhase === 1) {
        sibling.bossPhase = 2;
        sibling.speed *= 1.18;
        this.showBanner(`⚡ ${sibling.name} 进入共振狂暴！`, '前摇提速 · 攻击翻倍', '#facc15', 2.2);
      }
    }

    this.spawnParticles(enemy.x, enemy.y, enemy.color, enemy.isBoss ? 28 : 14, enemy.isBoss ? 260 : 170, 4.5);
    this.addPopup(enemy.x, enemy.y, `+${goldGain} 金`, '#f6c76b', 13, -30);
    this.emit('enemy_kill', { archetypeId: enemy.archetypeId, isBoss: enemy.isBoss });
  }

  // Damage to Player (with i-frame Perfect Dodge detection!)
  hitPlayer(damage, sourceId = null) {
    if (this.phase !== 'combat') return false;

    if (this.player.dashInvulnTimer > 0) {
      this.triggerPerfectDodge(sourceId || `dodge_${Math.floor(this.elapsed * 20)}`);
      return false;
    }

    if (this.player.hitInvulnTimer > 0) return false;

    let remaining = Math.max(1, Math.round(damage));
    if (this.player.shield > 0) {
      const absorbed = Math.min(this.player.shield, remaining);
      this.player.shield -= absorbed;
      remaining -= absorbed;
    }

    if (remaining > 0) {
      this.player.hp = Math.max(0, this.player.hp - remaining);
      this.stats.damageTaken += remaining;
    }
    this.player.hitInvulnTimer = 0.55;
    this.shakeTimer = Math.max(this.shakeTimer, 0.2);
    this.shakeIntensity = Math.max(this.shakeIntensity, 9);
    this.addPopup(this.player.x, this.player.y - 26, `-${Math.round(damage)}`, '#f43f5e', 19);
    this.spawnParticles(this.player.x, this.player.y, '#f43f5e', 10, 170, 4);
    this.emit('player_hit', { damage, hp: this.player.hp });

    if (this.player.hp <= 0) {
      this.phase = 'defeat';
      this.showBanner('斩魂止步 · 重整星刃再战', `抵达第 ${this.room} 室 · 评分 ${this.stats.score}`, '#f43f5e', 5.0);
      this.emit('defeat', { room: this.room, stats: { ...this.stats } });
    }
    return true;
  }

  // Main Fixed-Timestep Simulation Step
  step(dt = FIXED_DT) {
    if (this.paused) return;
    if (this.phase === 'reward_choice' || this.phase === 'victory' || this.phase === 'defeat') {
      this.updateVisualTimers(dt);
      return;
    }

    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this.elapsed += clampedDt;
    this.roomElapsed += clampedDt;

    // Micro hit-stop freeze frames for tactile impact feel
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - clampedDt);
      this.updateVisualTimers(clampedDt * 0.4);
      return;
    }

    // Bullet-Time slow-mo: Enemies run at 28% speed, Player runs at crisp 88% speed!
    let worldDt = clampedDt;
    let playerDt = clampedDt;
    if (this.bulletTimeTimer > 0) {
      this.bulletTimeTimer = Math.max(0, this.bulletTimeTimer - clampedDt);
      worldDt = clampedDt * 0.28;
      playerDt = clampedDt * 0.88;
    }

    this.updateDelayedActions(worldDt);
    this.updatePlayer(playerDt);
    this.updateHazards(worldDt);
    this.updateProjectiles(worldDt);
    this.updateEnemies(worldDt);
    this.updateDroppedShards(playerDt);
    this.updateVisualTimers(clampedDt);

    // Gate walk-in check when gates are open
    if (this.phase === 'gate_select' || this.phase === 'shop') {
      for (const gate of this.gates) {
        if (hypot(this.player.x - gate.x, this.player.y - gate.y) <= gate.radius + this.player.radius - 4) {
          if (this.roomElapsed > 0.35) {
            this.selectGate(gate.index);
            return;
          }
        }
      }
    }

    // Check room clear in combat phase
    if (this.phase === 'combat') {
      this.enemies = this.enemies.filter((e) => e.hp > 0);
      if (this.enemies.length === 0) {
        if (this.roomClearDelay <= 0) {
          this.roomClearDelay = 0.45;
          this.showBanner('✦ 本室肃清！', '', '#2dd4bf', 1.2);
        } else {
          this.roomClearDelay -= clampedDt;
          if (this.roomClearDelay <= 0) {
            this.openRoomReward();
          }
        }
      }
    }
  }

  updateDelayedActions(dt) {
    for (let i = this.delayedActions.length - 1; i >= 0; i--) {
      this.delayedActions[i].timer -= dt;
      if (this.delayedActions[i].timer <= 0) {
        const action = this.delayedActions.splice(i, 1)[0];
        action.fn();
      }
    }
  }

  updatePlayer(dt) {
    const p = this.player;
    const weapon = this.getWeapon();

    p.attackTimer = Math.max(0, p.attackTimer - dt);
    p.attackCooldown = Math.max(0, p.attackCooldown - dt);
    p.attackComboWindow = Math.max(0, p.attackComboWindow - dt);
    if (p.attackComboWindow <= 0) p.attackComboStep = 0;
    p.specialCooldown = Math.max(0, p.specialCooldown - dt);
    p.castCooldown = Math.max(0, p.castCooldown - dt);
    p.dashInvulnTimer = Math.max(0, p.dashInvulnTimer - dt);
    p.postDashWindow = Math.max(0, p.postDashWindow - dt);
    p.hitInvulnTimer = Math.max(0, p.hitInvulnTimer - dt);
    p.speedBoostTimer = Math.max(0, p.speedBoostTimer - dt);

    // Recharge dash charges
    if (p.dashCharges < p.maxDashCharges) {
      const cdFactor = this.hasBoon('cryo_dash') ? 1 - 0.18 * this.getBoonMult('cryo_dash') : 1;
      const rechargeDur = Math.max(0.36, 0.72 * cdFactor);
      p.dashRechargeTimer += dt;
      if (p.dashRechargeTimer >= rechargeDur) {
        p.dashRechargeTimer = 0;
        p.dashCharges += 1;
      }
    } else {
      p.dashRechargeTimer = 0;
    }

    // Input buffer drain
    if (p.buffer.timer > 0) {
      p.buffer.timer -= dt;
      if (p.buffer.action === 'attack' && p.attackCooldown <= 0) {
        const ang = p.buffer.aimAngle;
        p.buffer = { action: null, timer: 0, aimAngle: null };
        this.performAttack(ang);
      } else if (p.buffer.action === 'special' && p.specialCooldown <= 0) {
        const ang = p.buffer.aimAngle;
        p.buffer = { action: null, timer: 0, aimAngle: null };
        this.performSpecial(ang);
      } else if (p.buffer.action === 'dash' && p.dashCharges > 0 && p.dashTimer <= 0.04) {
        p.buffer = { action: null, timer: 0, aimAngle: null };
        this.performDash();
      }
    }

    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      const dashSpeed = 890;
      p.x += p.dashDirX * dashSpeed * dt;
      p.y += p.dashDirY * dashSpeed * dt;
      p.afterimages.push({
        x: p.x,
        y: p.y,
        angle: Math.atan2(p.dashDirY, p.dashDirX),
        life: 0.24,
        maxLife: 0.24,
      });

      // Cryo Dash sweeps enemies passed during dash
      if (this.hasBoon('cryo_dash')) {
        for (const e of this.enemies) {
          if (e.hp > 0 && hypot(e.x - p.x, e.y - p.y) <= p.radius + e.radius + 32) {
            if (!e._cryoDashStamp || this.elapsed - e._cryoDashStamp > 0.3) {
              e._cryoDashStamp = this.elapsed;
              this.applyChill(e, 2);
              this.applyPlayerHitToEnemy(e, 20 * this.getBoonMult('cryo_dash'), { source: 'shatter', element: 'cryo', noProcs: true });
            }
          }
        }
      }

      // Check proactive Perfect Dodge while dashing through late-windup telegraphs
      this.checkProactivePerfectDodge();

      if (p.dashTimer <= 0) {
        if (this.hasBoon('pyro_dash')) {
          this.spawnHazard('pyro_trail', p.x, p.y, 58, 2.2, 26 * this.getBoonMult('pyro_dash'));
        }
        if (this.hasBoon('volt_dash')) {
          this.strikeLightningArea(p.x, p.y, 118, 32 * this.getBoonMult('volt_dash'));
        }
      }
    } else {
      const moveSpeed = weapon.moveSpeed * (p.speedBoostTimer > 0 ? 1.35 : 1);
      const attackDrag = p.attackTimer > 0 ? 0.42 : 1;
      p.x += (p.moveX * moveSpeed * attackDrag + p.vx) * dt;
      p.y += (p.moveY * moveSpeed * attackDrag + p.vy) * dt;
      p.vx *= Math.pow(0.001, dt);
      p.vy *= Math.pow(0.001, dt);
    }

    const rp = resolvePillars(p.x, p.y, p.radius, this.pillars);
    const cp = clampToArena(rp.x, rp.y, p.radius);
    p.x = cp.x;
    p.y = cp.y;

    for (let i = p.afterimages.length - 1; i >= 0; i--) {
      p.afterimages[i].life -= dt;
      if (p.afterimages[i].life <= 0) p.afterimages.splice(i, 1);
    }
  }

  updateHazards(dt) {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.life -= dt;
      h.tick -= dt;
      if (h.tick <= 0) {
        h.tick = 0.34;
        for (const e of this.enemies) {
          if (e.hp <= 0) continue;
          if (hypot(e.x - h.x, e.y - h.y) <= h.radius + e.radius) {
            if (h.kind === 'pyro_trail') {
              this.applyBurn(e, 1);
              this.applyPlayerHitToEnemy(e, h.dps * 0.34, { source: 'burn', element: 'pyro', noProcs: true });
            } else if (h.kind === 'superconduct') {
              this.applyChill(e, 1);
              this.applyPlayerHitToEnemy(e, h.dps * 0.34, { source: 'volt', element: 'volt', noProcs: true });
            }
          }
        }
      }
      if (h.life <= 0) this.hazards.splice(i, 1);
    }
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;

      if (pr.kind === 'spear_boomerang') {
        if (pr.state === 'out') {
          pr.x += pr.vx * dt;
          pr.y += pr.vy * dt;
          const dist = hypot(pr.x - pr.startX, pr.y - pr.startY);
          for (const e of this.enemies) {
            if (e.hp > 0 && !pr.hitOutIds.has(e.id) && hypot(e.x - pr.x, e.y - pr.y) <= pr.radius + e.radius) {
              pr.hitOutIds.add(e.id);
              this.applyPlayerHitToEnemy(e, pr.damage, { source: 'special', knockback: 90, angle: pr.angle });
            }
          }
          const clamped = clampToArena(pr.x, pr.y, 12);
          const hitWall = clamped.x !== pr.x || clamped.y !== pr.y;
          if (dist >= pr.maxDist || hitWall) {
            pr.x = clamped.x;
            pr.y = clamped.y;
            pr.state = pr.orbitTimer > 0 ? 'orbit' : 'return';
          }
        } else if (pr.state === 'orbit') {
          pr.orbitTimer -= dt;
          pr.angle += dt * 18;
          pr.orbitTick -= dt;
          if (pr.orbitTick <= 0) {
            pr.orbitTick = 0.16;
            for (const e of this.enemies) {
              if (e.hp > 0 && hypot(e.x - pr.x, e.y - pr.y) <= 68 + e.radius) {
                this.applyPlayerHitToEnemy(e, pr.damage * 0.55, { source: 'special', knockback: 35 });
              }
            }
          }
          if (pr.orbitTimer <= 0) pr.state = 'return';
        } else {
          // Homing return to player!
          const dx = this.player.x - pr.x;
          const dy = this.player.y - pr.y;
          const dist = hypot(dx, dy);
          if (dist <= 28) {
            this.projectiles.splice(i, 1);
            continue;
          }
          const speed = WEAPONS.spear.special.returnSpeed;
          pr.angle = Math.atan2(dy, dx);
          pr.x += (dx / dist) * speed * dt;
          pr.y += (dy / dist) * speed * dt;
          for (const e of this.enemies) {
            if (e.hp > 0 && !pr.hitReturnIds.has(e.id) && hypot(e.x - pr.x, e.y - pr.y) <= pr.radius + e.radius + 6) {
              pr.hitReturnIds.add(e.id);
              this.applyPlayerHitToEnemy(e, pr.returnDamage, { source: 'special', knockback: 120, angle: pr.angle });
            }
          }
        }
        if (pr.life <= 0) this.projectiles.splice(i, 1);
        continue;
      }

      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;

      if (pr.owner === 'player') {
        let remove = pr.life <= 0;

        // Check pillar/wall collision for Cast Shard (drops pickable shard!)
        const clamped = clampToArena(pr.x, pr.y, pr.radius * 0.5);
        const hitWall = clamped.x !== pr.x || clamped.y !== pr.y;
        const hitPillar = this.pillars.some((pil) => hypot(pr.x - pil.x, pr.y - pil.y) < pil.r + pr.radius * 0.4);
        if ((hitWall || hitPillar) && pr.kind === 'cast_shard') {
          this.droppedShards.push({ x: clamped.x, y: clamped.y, life: 4.5 });
          remove = true;
        }

        if (!remove) {
          for (const e of this.enemies) {
            if (e.hp <= 0) continue;
            if (pr.hitIds && pr.hitIds.has(e.id)) continue;
            if (hypot(e.x - pr.x, e.y - pr.y) <= pr.radius + e.radius) {
              if (pr.kind === 'cast_shard') {
                e.lodgedShards += 1;
                e.lodgeEntries.push({ timer: 6.5, pulseTimer: 0.75 });
                this.applyPlayerHitToEnemy(e, pr.damage, { source: 'cast', knockback: 50, angle: pr.angle });
                remove = true;
                break;
              } else {
                if (pr.hitIds) pr.hitIds.add(e.id);
                this.applyPlayerHitToEnemy(e, pr.damage, { source: pr.source || 'attack', knockback: 55, angle: pr.angle });
                if (!pr.pierce) {
                  remove = true;
                  break;
                }
              }
            }
          }
        }

        if (remove) this.projectiles.splice(i, 1);
      } else {
        // Enemy projectile
        const hitPillar = this.pillars.some((pil) => hypot(pr.x - pil.x, pr.y - pil.y) < pil.r + pr.radius * 0.5);
        const clamped = clampToArena(pr.x, pr.y, 4);
        const outOfBounds = clamped.x !== pr.x || clamped.y !== pr.y;
        if (hypot(this.player.x - pr.x, this.player.y - pr.y) <= pr.radius + this.player.radius) {
          this.hitPlayer(pr.damage, pr.id);
          this.projectiles.splice(i, 1);
        } else if (hitPillar || outOfBounds || pr.life <= 0) {
          this.projectiles.splice(i, 1);
        }
      }
    }
  }

  updateDroppedShards(dt) {
    for (let i = this.droppedShards.length - 1; i >= 0; i--) {
      const s = this.droppedShards[i];
      s.life -= dt;
      const dx = this.player.x - s.x;
      const dy = this.player.y - s.y;
      const dist = hypot(dx, dy);
      if (dist <= 165 || s.life <= 1.2) {
        const pullSpeed = s.life <= 1.2 ? 640 : 420;
        if (dist > 1) {
          s.x += (dx / dist) * pullSpeed * dt;
          s.y += (dy / dist) * pullSpeed * dt;
        }
      }
      if (dist <= 28 || s.life <= 0) {
        this.player.castAmmo = Math.min(this.player.maxCastAmmo, this.player.castAmmo + 1);
        this.droppedShards.splice(i, 1);
      }
    }
  }

  // Enemy AI & Crystal-Clear Crimson Floor Telegraph Lifecycle
  updateEnemies(dt) {
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;

      e.flashTimer = Math.max(0, e.flashTimer - dt);
      e.armorShredTimer = Math.max(0, e.armorShredTimer - dt);
      e.duoThermalCd = Math.max(0, e.duoThermalCd - dt);
      e.shockedTimer = Math.max(0, e.shockedTimer - dt);

      // Update Burn DoT
      if (e.burnStacks > 0) {
        e.burnTimer -= dt;
        e.burnTick += dt;
        if (e.burnTick >= 0.5) {
          e.burnTick = 0;
          const tickDmg = Math.max(4, Math.round(e.burnStacks * 7.5));
          this.applyPlayerHitToEnemy(e, tickDmg, { source: 'burn', element: 'pyro', noProcs: true });
          if (e.hp <= 0) continue;
        }
        if (e.burnTimer <= 0) {
          e.burnStacks = 0;
        }
      }

      // Update Chill slow (up to 40% slow!)
      if (e.chillStacks > 0) {
        e.chillTimer -= dt;
        if (e.chillTimer <= 0) e.chillStacks = 0;
      }

      // Update lodged Star Shards (Volt Cast pulsing!)
      for (let j = e.lodgeEntries.length - 1; j >= 0; j--) {
        const entry = e.lodgeEntries[j];
        entry.timer -= dt;
        if (this.hasBoon('volt_cast')) {
          entry.pulseTimer -= dt;
          if (entry.pulseTimer <= 0) {
            entry.pulseTimer = 0.85;
            this.triggerChainLightning(e, 24 * this.getBoonMult('volt_cast'), 2);
            if (e.hp <= 0) break;
          }
        }
        if (entry.timer <= 0) {
          e.lodgeEntries.splice(j, 1);
          e.lodgedShards = Math.max(0, e.lodgedShards - 1);
          this.droppedShards.push({ x: e.x, y: e.y, life: 4.5 });
        }
      }
      if (e.hp <= 0) continue;

      // Apply knockback velocity decay
      if (Math.hypot(e.vx, e.vy) > 1) {
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.vx *= Math.pow(0.002, dt);
        e.vy *= Math.pow(0.002, dt);
      }

      // Slow factor from Cryo chill (8% per stack, up to 40%)
      const slowFactor = 1 - e.chillStacks * 0.08;
      const eDt = dt * slowFactor * (e.shockedTimer > 0 ? 0.15 : 1);

      // Boss phase transitions
      if (e.isBoss) {
        const hpRatio = e.hp / e.maxHp;
        if (e.archetypeId === 'boss_colossus' && e.bossPhase === 1 && hpRatio <= 0.5) {
          e.bossPhase = 2;
          this.showBanner('🔥 熔炉巨像 · 过载二阶段！', '解锁十字熔炉激光与护卫增援', '#fb923c', 2.4);
          if (!e.bossSummoned) {
            e.bossSummoned = true;
            this.spawnEnemy('sentinel', e.x - 130, e.y + 40, { hpMult: 0.7 });
            this.spawnEnemy('sentinel', e.x + 130, e.y + 40, { hpMult: 0.7 });
          }
        } else if (e.archetypeId === 'boss_arbiter') {
          if (e.bossPhase === 1 && hpRatio <= 0.6) {
            e.bossPhase = 2;
            this.showBanner('★ 穹顶剑圣 · 星穹解放！', '十字星束与瞬闪斩击开启', '#f6c76b', 2.4);
          } else if (e.bossPhase === 2 && hpRatio <= 0.28) {
            e.bossPhase = 3;
            this.showBanner('★ 终焉仲裁 · 决胜阶段！', '连环星环前摇 · 连续极限闪避制胜！', '#f43f5e', 2.4);
          }
        }
      }

      const dx = this.player.x - e.x;
      const dy = this.player.y - e.y;
      const dist = hypot(dx, dy);
      const angleToPlayer = Math.atan2(dy, dx);

      if (e.aiState === 'spawn') {
        e.stateTimer -= dt;
        if (e.stateTimer <= 0) {
          e.aiState = 'chase';
        }
      } else if (e.aiState === 'chase') {
        e.facing = angleToPlayer;
        e.attackCooldown -= eDt;
        const spec = e.isBoss ? null : ENEMY_ARCHETYPES[e.archetypeId];
        const desiredRange = e.isBoss ? (e.twinRole === 'beta' ? 370 : 250) : spec.range;
        const keepDist = spec?.keepDist || (e.twinRole === 'beta' ? 245 : 0);

        if (dist > desiredRange * 0.85) {
          e.x += Math.cos(angleToPlayer) * e.speed * eDt;
          e.y += Math.sin(angleToPlayer) * e.speed * eDt;
        } else if (keepDist > 0 && dist < keepDist * 0.75) {
          e.x -= Math.cos(angleToPlayer) * e.speed * 0.75 * eDt;
          e.y -= Math.sin(angleToPlayer) * e.speed * 0.75 * eDt;
        } else {
          // Subtle lateral strafe so arenas feel alive
          const strafe = angleToPlayer + Math.PI * 0.5;
          e.x += Math.cos(strafe) * e.speed * 0.25 * eDt;
          e.y += Math.sin(strafe) * e.speed * 0.25 * eDt;
        }

        if (e.attackCooldown <= 0 && dist <= desiredRange + 35) {
          this.startEnemyTelegraph(e, angleToPlayer);
        }
      } else if (e.aiState === 'telegraph') {
        e.telegraphElapsed += eDt;
        const progress = e.telegraphDuration > 0 ? e.telegraphElapsed / e.telegraphDuration : 1;

        // Track aim lightly only in first 22% of windup; strictly lock geometry for final 78% so player can dodge fairly!
        if (progress < 0.22) {
          for (const t of e.telegraphs) {
            if (t.trackAngle) {
              t.angle = angleToPlayer + (t.angleOffset || 0);
              e.facing = angleToPlayer;
            }
          }
        }

        // Update progress value for renderer
        for (const t of e.telegraphs) {
          t.progress = clamp(progress, 0, 1);
        }

        if (e.telegraphElapsed >= e.telegraphDuration) {
          this.executeEnemyStrike(e);
        }
      } else if (e.aiState === 'recover') {
        e.stateTimer -= eDt;
        if (e.stateTimer <= 0) {
          e.aiState = 'chase';
        }
      }

      // Soft separation between enemies
      for (const other of this.enemies) {
        if (other.id === e.id || other.hp <= 0) continue;
        const sdx = e.x - other.x;
        const sdy = e.y - other.y;
        const sd = hypot(sdx, sdy);
        const minSep = e.radius + other.radius + 4;
        if (sd > 0.01 && sd < minSep) {
          const push = (minSep - sd) * 0.35;
          e.x += (sdx / sd) * push;
          e.y += (sdy / sd) * push;
        }
      }

      const rp = resolvePillars(e.x, e.y, e.radius, this.pillars);
      const cp = clampToArena(rp.x, rp.y, e.radius);
      e.x = cp.x;
      e.y = cp.y;
    }
  }

  startEnemyTelegraph(enemy, angleToPlayer) {
    enemy.aiState = 'telegraph';
    enemy.telegraphElapsed = 0;
    enemy.telegraphAttackId = this.uid('atk');
    enemy.telegraphs = [];

    if (enemy.isBoss) {
      this.buildBossTelegraph(enemy, angleToPlayer);
      return;
    }

    const spec = ENEMY_ARCHETYPES[enemy.archetypeId];
    enemy.telegraphDuration = spec.windup;

    if (spec.shape === 'cone') {
      enemy.telegraphs.push({
        shape: 'cone',
        x: enemy.x,
        y: enemy.y,
        angle: angleToPlayer,
        length: spec.telegraphLength,
        arc: spec.telegraphArc,
        trackAngle: true,
        progress: 0,
      });
    } else if (spec.shape === 'line') {
      const count = spec.fanCount || 1;
      const spread = 0.28;
      for (let i = 0; i < count; i++) {
        const offset = count === 1 ? 0 : (i - (count - 1) * 0.5) * spread;
        enemy.telegraphs.push({
          shape: 'line',
          x: enemy.x,
          y: enemy.y,
          angle: angleToPlayer + offset,
          angleOffset: offset,
          length: spec.telegraphLength,
          width: spec.telegraphWidth,
          chargeDash: Boolean(spec.chargeDash),
          trackAngle: true,
          progress: 0,
        });
      }
    } else if (spec.shape === 'ring') {
      if (spec.selfCentered) {
        enemy.telegraphs.push({
          shape: 'ring',
          x: enemy.x,
          y: enemy.y,
          radius: spec.telegraphRadius,
          progress: 0,
        });
      } else {
        const count = spec.ringCount || 1;
        for (let i = 0; i < count; i++) {
          const tx = this.player.x + (i === 0 ? 0 : (this.rng() - 0.5) * 140);
          const ty = this.player.y + (i === 0 ? 0 : (this.rng() - 0.5) * 140);
          const c = clampToArena(tx, ty, 45);
          enemy.telegraphs.push({
            shape: 'ring',
            x: c.x,
            y: c.y,
            radius: spec.telegraphRadius,
            progress: 0,
          });
        }
      }
    }
  }

  buildBossTelegraph(boss, angleToPlayer) {
    const step = boss.bossPatternIndex % 3;
    boss.bossPatternIndex += 1;

    if (boss.archetypeId === 'boss_colossus') {
      const speedUp = boss.bossPhase === 2 ? 0.85 : 1;
      if (step === 0) {
        boss.telegraphDuration = 0.88 * speedUp;
        boss.telegraphs.push({
          shape: 'cone',
          x: boss.x,
          y: boss.y,
          angle: angleToPlayer,
          length: 215,
          arc: 1.9,
          trackAngle: true,
          progress: 0,
        });
      } else if (step === 1) {
        boss.telegraphDuration = 1.0 * speedUp;
        for (let i = 0; i < (boss.bossPhase === 2 ? 4 : 3); i++) {
          const offsetA = (i * Math.PI * 2) / 3 + angleToPlayer;
          const dist = i === 0 ? 0 : 125;
          const c = clampToArena(this.player.x + Math.cos(offsetA) * dist, this.player.y + Math.sin(offsetA) * dist, 60);
          boss.telegraphs.push({ shape: 'ring', x: c.x, y: c.y, radius: 78, progress: 0 });
        }
      } else if (boss.bossPhase === 2) {
        boss.telegraphDuration = 0.92;
        for (let i = 0; i < 4; i++) {
          boss.telegraphs.push({
            shape: 'line',
            x: boss.x,
            y: boss.y,
            angle: angleToPlayer + (i * Math.PI) / 2,
            length: 440,
            width: 40,
            progress: 0,
          });
        }
      } else {
        boss.telegraphDuration = 0.88;
        boss.telegraphs.push({
          shape: 'line',
          x: boss.x,
          y: boss.y,
          angle: angleToPlayer,
          length: 340,
          width: 72,
          chargeDash: true,
          trackAngle: true,
          progress: 0,
        });
      }
      return;
    }

    if (boss.twinRole === 'alpha') {
      const spd = boss.bossPhase === 2 ? 0.82 : 1;
      if (step % 2 === 0) {
        boss.telegraphDuration = 0.72 * spd;
        boss.telegraphs.push({
          shape: 'line',
          x: boss.x,
          y: boss.y,
          angle: angleToPlayer,
          length: 320,
          width: 48,
          chargeDash: true,
          trackAngle: true,
          progress: 0,
        });
      } else {
        boss.telegraphDuration = 0.76 * spd;
        boss.telegraphs.push({
          shape: 'cone',
          x: boss.x,
          y: boss.y,
          angle: angleToPlayer,
          length: 175,
          arc: 2.2,
          trackAngle: true,
          progress: 0,
        });
      }
      return;
    }

    if (boss.twinRole === 'beta') {
      const spd = boss.bossPhase === 2 ? 0.82 : 1;
      if (step % 2 === 0) {
        boss.telegraphDuration = 0.9 * spd;
        const fan = boss.bossPhase === 2 ? [-0.26, 0, 0.26] : [-0.14, 0.14];
        for (const off of fan) {
          boss.telegraphs.push({
            shape: 'line',
            x: boss.x,
            y: boss.y,
            angle: angleToPlayer + off,
            angleOffset: off,
            length: 520,
            width: 30,
            trackAngle: true,
            progress: 0,
          });
        }
      } else {
        boss.telegraphDuration = 0.94 * spd;
        for (let i = 0; i < (boss.bossPhase === 2 ? 3 : 2); i++) {
          const c = clampToArena(
            this.player.x + (i === 0 ? 0 : (this.rng() - 0.5) * 160),
            this.player.y + (i === 0 ? 0 : (this.rng() - 0.5) * 160),
            55
          );
          boss.telegraphs.push({ shape: 'ring', x: c.x, y: c.y, radius: 74, progress: 0 });
        }
      }
      return;
    }

    // Final Boss: 穹顶剑圣 · 星辰仲裁者 (3 Distinct Phases!)
    if (boss.bossPhase === 1) {
      if (step === 0) {
        boss.telegraphDuration = 0.78;
        boss.telegraphs.push({
          shape: 'cone',
          x: boss.x,
          y: boss.y,
          angle: angleToPlayer,
          length: 210,
          arc: 2.15,
          trackAngle: true,
          progress: 0,
        });
      } else if (step === 1) {
        boss.telegraphDuration = 0.74;
        boss.telegraphs.push({
          shape: 'line',
          x: boss.x,
          y: boss.y,
          angle: angleToPlayer,
          length: 360,
          width: 52,
          chargeDash: true,
          trackAngle: true,
          progress: 0,
        });
      } else {
        boss.telegraphDuration = 0.9;
        for (let i = 0; i < 3; i++) {
          const a = angleToPlayer + (i * Math.PI * 2) / 3;
          const c = clampToArena(this.player.x + Math.cos(a) * (i === 0 ? 0 : 120), this.player.y + Math.sin(a) * (i === 0 ? 0 : 120), 60);
          boss.telegraphs.push({ shape: 'ring', x: c.x, y: c.y, radius: 74, progress: 0 });
        }
      }
    } else if (boss.bossPhase === 2) {
      if (step === 0) {
        boss.telegraphDuration = 0.86;
        for (let i = 0; i < 4; i++) {
          boss.telegraphs.push({
            shape: 'line',
            x: boss.x,
            y: boss.y,
            angle: angleToPlayer + (i * Math.PI) / 2,
            length: 480,
            width: 36,
            progress: 0,
          });
        }
      } else if (step === 1) {
        boss.telegraphDuration = 0.72;
        boss.telegraphs.push({
          shape: 'line',
          x: boss.x,
          y: boss.y,
          angle: angleToPlayer,
          length: 380,
          width: 58,
          chargeDash: true,
          trackAngle: true,
          progress: 0,
        });
      } else {
        boss.telegraphDuration = 0.84;
        boss.telegraphs.push({
          shape: 'ring',
          x: boss.x,
          y: boss.y,
          radius: 195,
          progress: 0,
        });
      }
    } else {
      // Phase 3: Alternating Inner / Outer Star Arbitrament Rings + High-Speed Blink Slash!
      if (step === 0) {
        boss.telegraphDuration = 0.82;
        boss.telegraphs.push({
          shape: 'ring',
          x: boss.x,
          y: boss.y,
          innerRadius: 115,
          radius: 265,
          progress: 0,
        });
      } else if (step === 1) {
        boss.telegraphDuration = 0.68;
        boss.telegraphs.push({
          shape: 'line',
          x: boss.x,
          y: boss.y,
          angle: angleToPlayer,
          length: 400,
          width: 58,
          chargeDash: true,
          trackAngle: true,
          progress: 0,
        });
      } else {
        boss.telegraphDuration = 0.82;
        boss.telegraphs.push({
          shape: 'ring',
          x: boss.x,
          y: boss.y,
          radius: 170,
          progress: 0,
        });
        for (let i = 0; i < 2; i++) {
          const c = clampToArena(
            this.player.x + (i === 0 ? 0 : (this.rng() - 0.5) * 140),
            this.player.y + (i === 0 ? 0 : (this.rng() - 0.5) * 140),
            55
          );
          boss.telegraphs.push({ shape: 'ring', x: c.x, y: c.y, radius: 74, progress: 0 });
        }
      }
    }
  }

  executeEnemyStrike(enemy) {
    let hitPlayerNow = false;
    let dashTarget = null;

    for (const t of enemy.telegraphs) {
      if (pointInTelegraph(this.player.x, this.player.y, this.player.radius, t)) {
        hitPlayerNow = true;
      }

      // Flash visual of the completed strike
      if (t.shape === 'ring') {
        this.slashEffects.push({
          kind: 'ring',
          x: t.x,
          y: t.y,
          radius: t.radius,
          innerRadius: t.innerRadius || 0,
          color: '#f43f5e',
          life: 0.22,
          maxLife: 0.22,
        });
      } else if (t.shape === 'cone') {
        this.slashEffects.push({
          kind: 'arc',
          x: t.x,
          y: t.y,
          angle: t.angle,
          range: t.length,
          arc: t.arc,
          dirSign: 1,
          color: '#f43f5e',
          life: 0.2,
          maxLife: 0.2,
        });
      } else if (t.shape === 'line') {
        this.slashEffects.push({
          kind: 'thrust',
          x: t.x,
          y: t.y,
          angle: t.angle,
          range: t.length,
          width: t.width,
          color: '#f43f5e',
          life: 0.2,
          maxLife: 0.2,
        });
        if (t.chargeDash) {
          const dest = clampToArena(
            t.x + Math.cos(t.angle) * Math.min(t.length * 0.78, 250),
            t.y + Math.sin(t.angle) * Math.min(t.length * 0.78, 250),
            enemy.radius
          );
          dashTarget = resolvePillars(dest.x, dest.y, enemy.radius, this.pillars);
        }
      }
    }

    if (dashTarget) {
      enemy.x = dashTarget.x;
      enemy.y = dashTarget.y;
    }

    if (hitPlayerNow) {
      this.hitPlayer(enemy.damage, enemy.telegraphAttackId);
    }

    enemy.telegraphs = [];
    enemy.telegraphAttackId = null;
    enemy.aiState = 'recover';
    enemy.stateTimer = enemy.isBoss ? (enemy.bossPhase >= 2 ? 0.36 : 0.5) : 0.45;
    const spec = enemy.isBoss ? null : ENEMY_ARCHETYPES[enemy.archetypeId];
    enemy.attackCooldown = enemy.isBoss
      ? enemy.bossPhase >= 2
        ? 0.82
        : 1.1
      : spec.cooldown;
  }

  updateVisualTimers(dt) {
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.banner.timer > 0) this.banner.timer = Math.max(0, this.banner.timer - dt);

    for (let i = this.slashEffects.length - 1; i >= 0; i--) {
      this.slashEffects[i].life -= dt;
      if (this.slashEffects[i].life <= 0) this.slashEffects.splice(i, 1);
    }
    for (let i = this.lightningArcs.length - 1; i >= 0; i--) {
      this.lightningArcs[i].life -= dt;
      if (this.lightningArcs[i].life <= 0) this.lightningArcs.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= Math.pow(0.08, dt);
      pt.vy *= Math.pow(0.08, dt);
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y += pop.vy * dt;
      pop.vy *= Math.pow(0.15, dt);
      pop.life -= dt;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }
  }

  getSnapshot() {
    const sched = ROOM_SCHEDULE[this.room - 1] || ROOM_SCHEDULE[0];
    const bosses = this.enemies.filter((e) => e.isBoss && e.hp > 0);
    return {
      mode: this.mode,
      dailyKey: this.dailyKey,
      seed: this.seed,
      room: this.room,
      totalRooms: TOTAL_ROOMS,
      act: this.act,
      actName: sched.actName,
      roomName: sched.name,
      phase: this.phase,
      paused: this.paused,
      autoAimEnabled: this.autoAimEnabled,
      elapsed: this.elapsed,
      bulletTimeTimer: this.bulletTimeTimer,
      shakeTimer: this.shakeTimer,
      shakeIntensity: this.shakeIntensity,
      banner: this.banner,
      player: this.player,
      weapon: this.getWeapon(),
      pillars: this.pillars,
      gates: this.gates,
      enemies: this.enemies,
      bosses,
      projectiles: this.projectiles,
      hazards: this.hazards,
      droppedShards: this.droppedShards,
      slashEffects: this.slashEffects,
      lightningArcs: this.lightningArcs,
      particles: this.particles,
      popups: this.popups,
      pendingReward: this.pendingReward,
      shopStock: this.shopStock,
      stats: this.stats,
      ownedBoons: Object.values(this.player.boons).map((b) => ({
        ...b,
        spec: BOONS_BY_ID[b.id],
        patronMeta: PATRONS[b.patron],
      })),
      unlockedDuos: this.player.duos.map((id) => DUO_BY_ID[id]).filter(Boolean),
      ownedHammers: this.player.hammers.map((id) => HAMMER_BY_ID[id]).filter(Boolean),
    };
  }
}

export {
  ARENA_H,
  ARENA_W,
  BOONS,
  BOONS_BY_ID,
  DUO_BY_ID,
  DUO_RESONANCES,
  FIXED_DT,
  HAMMER_BY_ID,
  HAMMER_MODS,
  PATRONS,
  PATRON_LIST,
  REWARD_META,
  ROOM_SCHEDULE,
  SHOP_ITEMS,
  TOTAL_ROOMS,
  WEAPONS,
  WEAPON_LIST,
};
