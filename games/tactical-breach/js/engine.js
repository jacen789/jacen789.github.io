// Pure DOM-free Tactical Breach 8x8 deterministic mech tactics engine.

export const GRID_SIZE = 8;
export const STARTING_POWER_GRID = 6;
export const TOTAL_SECTORS = 4;
export const TURNS_PER_SECTOR = 4;
export const STARTING_RESET_CHARGES = 1;

export const TERRAIN = Object.freeze({
  DECK: 'deck',
  BUILDING: 'building',
  CHASM: 'chasm',
  MOUNTAIN: 'mountain',
  RUBBLE: 'rubble',
});

export const CARDINAL_DIRS = Object.freeze([
  { dr: -1, dc: 0, name: 'N' },
  { dr: 0, dc: 1, name: 'E' },
  { dr: 1, dc: 0, name: 'S' },
  { dr: 0, dc: -1, name: 'W' },
]);

export const SKILL_SPECS = Object.freeze({
  titan_fist: Object.freeze({
    id: 'titan_fist',
    name: '重盾猛撞',
    enName: 'Titan Fist',
    baseDamage: 2,
    rangeMin: 1,
    rangeMax: 1,
    mode: 'melee_push',
    shortDesc: '近战 2 伤并将目标击退 1 格（撞墙/单位 +1 伤，入裂谷秒杀）',
  }),
  shock_mortar: Object.freeze({
    id: 'shock_mortar',
    name: '震荡迫击炮',
    enName: 'Shock Mortar',
    baseDamage: 1,
    rangeMin: 2,
    rangeMax: 7,
    mode: 'artillery_push4',
    shortDesc: '越障炮击同行/同列 2–7 格，中心 1 伤并向四周震退相邻 4 格',
  }),
  pulse_push: Object.freeze({
    id: 'pulse_push',
    name: '穿刺光矛 · 推击',
    enName: 'Pulse Beam',
    baseDamage: 1,
    rangeMin: 1,
    rangeMax: 7,
    mode: 'beam_push',
    shortDesc: '直线光矛命中首个目标造成 1 伤并沿射向击退 1 格',
  }),
  pulse_pull: Object.freeze({
    id: 'pulse_pull',
    name: '牵引钩索 · 拉拽',
    enName: 'Grapple Beam',
    baseDamage: 1,
    rangeMin: 1,
    rangeMax: 7,
    mode: 'beam_pull',
    shortDesc: '直线钩索命中首个目标造成 1 伤并向机甲方向牵引 1 格',
  }),
});

export const MECH_SPECS = Object.freeze({
  vanguard: Object.freeze({
    id: 'vanguard',
    key: '1',
    name: '泰坦盾卫',
    enName: 'Vanguard Mech',
    role: '重装推击',
    maxHp: 4,
    moveRange: 3,
    skills: ['titan_fist'],
    accent: '#e2a84b',
  }),
  artillery: Object.freeze({
    id: 'artillery',
    key: '2',
    name: '星轨火炮',
    enName: 'Artillery Mech',
    role: '越障震退',
    maxHp: 3,
    moveRange: 3,
    skills: ['shock_mortar'],
    accent: '#38bdf8',
  }),
  lancer: Object.freeze({
    id: 'lancer',
    key: '3',
    name: '脉冲狙击',
    enName: 'Pulse Lancer',
    role: '直线推拉',
    maxHp: 3,
    moveRange: 4,
    skills: ['pulse_push', 'pulse_pull'],
    accent: '#2dd4bf',
  }),
});

export const MECH_ORDER = Object.freeze(['vanguard', 'artillery', 'lancer']);

export const ENEMY_SPECS = Object.freeze({
  charger: Object.freeze({
    type: 'charger',
    name: '冲撞甲虫',
    enName: 'Charger',
    maxHp: 2,
    moveRange: 3,
    damage: 1,
    intentKind: 'melee',
    scoreValue: 50,
    desc: '近战 1 伤撞击相邻目标；被推移后攻击方向随本体平移。',
  }),
  spitter: Object.freeze({
    type: 'spitter',
    name: '酸液炮手',
    enName: 'Spitter',
    maxHp: 2,
    moveRange: 3,
    damage: 1,
    intentKind: 'projectile',
    scoreValue: 65,
    desc: '沿直线喷射 1 伤酸液弹，命中路径首个单位或建筑（极易诱导友军误伤）。',
  }),
  scarab: Object.freeze({
    type: 'scarab',
    name: '重甲巨蝎',
    enName: 'Scarab',
    maxHp: 3,
    moveRange: 2,
    damage: 2,
    intentKind: 'artillery',
    scoreValue: 90,
    desc: '越障抛射 2 伤重炮；被推拉时落点会同步偏移相同格数。',
  }),
  boss: Object.freeze({
    type: 'boss',
    name: '领主母虫',
    enName: 'Brood Boss',
    maxHp: 5,
    moveRange: 2,
    damage: 2,
    intentKind: 'cleave',
    scoreValue: 180,
    desc: '终局统领，发动直线 2 格贯穿强袭（每格 2 伤），推入熔岩裂谷可直接秒杀。',
  }),
});

export const UPGRADE_SPECS = Object.freeze({
  damage_up: Object.freeze({
    id: 'damage_up',
    name: '武器超频核心',
    tag: '+1 机甲伤害',
    desc: '全队 3 台机甲所有武器基础伤害永久 +1，更易秒杀重甲巨蝎与领主母虫。',
  }),
  move_up: Object.freeze({
    id: 'move_up',
    name: '矢量推进扩容',
    tag: '+1 移动距离',
    desc: '全队 3 台机甲每回合移动力永久 +1，轻松绕后推击或跨格踩踏虫巢。',
  }),
  grid_up: Object.freeze({
    id: 'grid_up',
    name: '电力反应堆增容',
    tag: '+2 电力网格上限',
    desc: '电力网格上限 +2 并立即恢复 +2 电力，为后期防区提供更高容错。',
  }),
  team_shield: Object.freeze({
    id: 'team_shield',
    name: '轨道偏导护盾',
    tag: '全体护盾',
    desc: '全队机甲获得偏导护盾（抵挡 1 次任意伤害或虫巢阻断伤），并为下防区 2 座电力中枢充能护盾。',
  }),
});

export const SECTOR_NAMES = Object.freeze([
  '熔岩断轨 · 一号前哨',
  '星港电网 · 二号枢纽',
  '深井裂隙 · 三号防线',
  '母巢核心 · 终局防区',
]);

export function inBounds(r, c) {
  return r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE;
}

export function tileKey(r, c) {
  return `${r},${c}`;
}

export function manhattan(r1, c1, r2, c2) {
  return Math.abs(r1 - r2) + Math.abs(c1 - c2);
}

export function hashSeed(seedStr) {
  let h = 2166136261 >>> 0;
  const text = String(seedStr ?? 'tactical-breach');
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed) {
  let state = typeof seed === 'number' ? (seed >>> 0) : hashSeed(seed);
  if (state === 0) state = 0x9e3779b9;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDailyKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `tactical-breach-daily-${y}-${m}-${d}`;
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function makeDeckTile(r, c) {
  return {
    r,
    c,
    terrain: TERRAIN.DECK,
    hp: 0,
    maxHp: 0,
    shielded: false,
  };
}

function createEmptyGrid() {
  const grid = [];
  for (let r = 0; r < GRID_SIZE; r += 1) {
    const row = [];
    for (let c = 0; c < GRID_SIZE; c += 1) {
      row.push(makeDeckTile(r, c));
    }
    grid.push(row);
  }
  return grid;
}

function isPassableTerrain(terrain) {
  return terrain === TERRAIN.DECK || terrain === TERRAIN.RUBBLE;
}

function findUnitAt(state, r, c) {
  for (const m of state.mechs) {
    if (!m.disabled && m.r === r && m.c === c) {
      return { kind: 'mech', unit: m };
    }
  }
  for (const e of state.enemies) {
    if (e.alive && e.r === r && e.c === c) {
      return { kind: 'enemy', unit: e };
    }
  }
  // Disabled mech hulls still occupy their tile as inert obstacles
  for (const m of state.mechs) {
    if (m.disabled && m.r === r && m.c === c) {
      return { kind: 'mech', unit: m };
    }
  }
  return null;
}

function findSpawnAt(state, r, c) {
  return state.spawns.find((s) => s.r === r && s.c === c) || null;
}

export function computeEnemyAttackPreview(state, enemy) {
  if (!enemy || !enemy.alive || !enemy.intent) {
    return {
      targets: [],
      pathTiles: [],
      threatenedBuildings: [],
      threatenedMechs: [],
      friendlyFireTargets: [],
      damage: 0,
    };
  }
  const { intent } = enemy;
  const targets = [];
  const pathTiles = [];
  const threatenedBuildings = [];
  const threatenedMechs = [];
  const friendlyFireTargets = [];

  if (intent.kind === 'melee') {
    const tr = enemy.r + intent.dr;
    const tc = enemy.c + intent.dc;
    if (inBounds(tr, tc)) {
      pathTiles.push({ r: tr, c: tc });
      targets.push({ r: tr, c: tc });
    }
  } else if (intent.kind === 'projectile') {
    let cr = enemy.r + intent.dr;
    let cc = enemy.c + intent.dc;
    while (inBounds(cr, cc)) {
      pathTiles.push({ r: cr, c: cc });
      const tile = state.grid[cr][cc];
      const occ = findUnitAt(state, cr, cc);
      if (occ || tile.terrain === TERRAIN.BUILDING || tile.terrain === TERRAIN.MOUNTAIN) {
        targets.push({ r: cr, c: cc });
        break;
      }
      cr += intent.dr;
      cc += intent.dc;
    }
  } else if (intent.kind === 'artillery') {
    const tr = enemy.r + intent.offR;
    const tc = enemy.c + intent.offC;
    if (inBounds(tr, tc)) {
      targets.push({ r: tr, c: tc });
      pathTiles.push({ r: tr, c: tc });
    }
  } else if (intent.kind === 'cleave') {
    for (let step = 1; step <= 2; step += 1) {
      const tr = enemy.r + intent.dr * step;
      const tc = enemy.c + intent.dc * step;
      if (!inBounds(tr, tc)) break;
      pathTiles.push({ r: tr, c: tc });
      targets.push({ r: tr, c: tc });
      if (state.grid[tr][tc].terrain === TERRAIN.MOUNTAIN) break;
    }
  }

  for (const t of targets) {
    const tile = state.grid[t.r][t.c];
    const occ = findUnitAt(state, t.r, t.c);
    if (tile.terrain === TERRAIN.BUILDING && tile.hp > 0) {
      threatenedBuildings.push({ r: t.r, c: t.c, damage: intent.damage, shielded: tile.shielded });
    }
    if (occ && occ.kind === 'mech' && !occ.unit.disabled) {
      threatenedMechs.push({ id: occ.unit.id, r: t.r, c: t.c, damage: intent.damage });
    }
    if (occ && occ.kind === 'enemy' && occ.unit.alive && occ.unit.id !== enemy.id) {
      friendlyFireTargets.push({ id: occ.unit.id, r: t.r, c: t.c, damage: intent.damage });
    }
  }

  return {
    targets,
    pathTiles,
    threatenedBuildings,
    threatenedMechs,
    friendlyFireTargets,
    damage: intent.damage,
  };
}

function applyDamageToTileOrUnit(state, r, c, amount, meta, log) {
  if (!inBounds(r, c) || amount <= 0) return;
  const tile = state.grid[r][c];
  const occ = findUnitAt(state, r, c);

  if (occ) {
    if (occ.kind === 'enemy') {
      const enemy = occ.unit;
      if (!enemy.alive) return;
      enemy.hp = Math.max(0, enemy.hp - amount);
      const lethal = enemy.hp <= 0;
      if (lethal) enemy.alive = false;
      log.damageEvents.push({
        r,
        c,
        targetKind: 'enemy',
        targetId: enemy.id,
        amount,
        lethal,
        chasmKill: false,
        bump: Boolean(meta.bump),
        shielded: false,
        friendlyFire: Boolean(meta.friendlyFire),
      });
      if (lethal) log.killedEnemyIds.add(enemy.id);
      return;
    }
    if (occ.kind === 'mech') {
      const mech = occ.unit;
      if (mech.disabled) return;
      if (mech.shielded) {
        mech.shielded = false;
        log.damageEvents.push({
          r,
          c,
          targetKind: 'mech',
          targetId: mech.id,
          amount: 0,
          lethal: false,
          chasmKill: false,
          bump: Boolean(meta.bump),
          shielded: true,
        });
        return;
      }
      mech.hp = Math.max(0, mech.hp - amount);
      const disabledNow = mech.hp <= 0;
      if (disabledNow) {
        mech.disabled = true;
        mech.acted = true;
      }
      log.mechDamageTaken += amount;
      log.damageEvents.push({
        r,
        c,
        targetKind: 'mech',
        targetId: mech.id,
        amount,
        lethal: disabledNow,
        chasmKill: false,
        bump: Boolean(meta.bump),
        shielded: false,
      });
      return;
    }
  }

  if (tile.terrain === TERRAIN.BUILDING && tile.hp > 0) {
    if (tile.shielded) {
      tile.shielded = false;
      log.damageEvents.push({
        r,
        c,
        targetKind: 'building',
        amount: 0,
        lethal: false,
        chasmKill: false,
        bump: Boolean(meta.bump),
        shielded: true,
      });
      return;
    }
    const gridLoss = Math.min(amount, tile.hp);
    tile.hp = Math.max(0, tile.hp - amount);
    state.powerGrid = Math.max(0, state.powerGrid - gridLoss);
    log.directBuildingDamage += gridLoss;
    if (tile.hp <= 0) {
      tile.terrain = TERRAIN.RUBBLE;
      tile.maxHp = 0;
    }
    log.damageEvents.push({
      r,
      c,
      targetKind: 'building',
      amount: gridLoss,
      lethal: tile.hp <= 0,
      chasmKill: false,
      bump: Boolean(meta.bump),
      shielded: false,
    });
    return;
  }

  if (tile.terrain === TERRAIN.MOUNTAIN && tile.hp > 0) {
    tile.hp = Math.max(0, tile.hp - amount);
    const shattered = tile.hp <= 0;
    if (shattered) {
      tile.terrain = TERRAIN.RUBBLE;
      tile.maxHp = 0;
    }
    log.damageEvents.push({
      r,
      c,
      targetKind: 'mountain',
      amount,
      lethal: shattered,
      chasmKill: false,
      bump: Boolean(meta.bump),
      shielded: false,
    });
  }
}

function applyPushOnState(state, unitKind, unit, dr, dc, log, { allowDeadChasmPlunge = false } = {}) {
  const from = { r: unit.r, c: unit.c };
  const nr = unit.r + dr;
  const nc = unit.c + dc;

  if (!inBounds(nr, nc)) {
    log.pushes.push({
      unitId: unit.id,
      unitKind,
      from,
      to: from,
      dir: { dr, dc },
      blocked: true,
      edgeStop: true,
      chasmKill: false,
      bumpTarget: null,
      bumpDamage: 0,
    });
    return;
  }

  const destTile = state.grid[nr][nc];
  const destOcc = findUnitAt(state, nr, nc);

  // Chasm plunge -> instant kill for any enemy!
  if (destTile.terrain === TERRAIN.CHASM) {
    if (unitKind === 'enemy') {
      if (unit.alive || allowDeadChasmPlunge) {
        unit.r = nr;
        unit.c = nc;
        unit.hp = 0;
        unit.alive = false;
        log.chasmKills += 1;
        log.killedEnemyIds.add(unit.id);
        log.pushes.push({
          unitId: unit.id,
          unitKind,
          from,
          to: { r: nr, c: nc },
          dir: { dr, dc },
          blocked: false,
          edgeStop: false,
          chasmKill: true,
          bumpTarget: null,
          bumpDamage: 0,
        });
        log.damageEvents.push({
          r: nr,
          c: nc,
          targetKind: 'enemy',
          targetId: unit.id,
          amount: 99,
          lethal: true,
          chasmKill: true,
          bump: false,
          shielded: false,
        });
      }
      return;
    }
    // Mech shoved toward chasm -> emergency thrusters bounce back to original tile for 1 dmg (or shield pop)
    if (unitKind === 'mech' && !unit.disabled) {
      applyDamageToTileOrUnit(state, unit.r, unit.c, 1, { bump: true }, log);
      log.pushes.push({
        unitId: unit.id,
        unitKind,
        from,
        to: from,
        dir: { dr, dc },
        blocked: true,
        edgeStop: false,
        chasmKill: false,
        bumpTarget: { kind: 'chasm', r: nr, c: nc },
        bumpDamage: 1,
      });
      return;
    }
  }

  // If unit already died from direct hit and destination is not chasm, do not trigger unintended bumps
  if (unitKind === 'enemy' && !unit.alive) return;
  if (unitKind === 'mech' && unit.disabled) return;

  // Obstacle or unit collision -> +1 bump damage to BOTH!
  if (destOcc || destTile.terrain === TERRAIN.MOUNTAIN || destTile.terrain === TERRAIN.BUILDING) {
    const bumpTarget = destOcc
      ? { kind: destOcc.kind, id: destOcc.unit.id, r: nr, c: nc }
      : { kind: destTile.terrain, r: nr, c: nc };

    applyDamageToTileOrUnit(state, unit.r, unit.c, 1, { bump: true }, log);
    applyDamageToTileOrUnit(state, nr, nc, 1, { bump: true }, log);
    log.bumpCount += 1;
    if (unitKind === 'enemy') log.enemyBumpDamage += 1;
    if (destOcc && destOcc.kind === 'enemy') log.enemyBumpDamage += 1;

    log.pushes.push({
      unitId: unit.id,
      unitKind,
      from,
      to: from,
      dir: { dr, dc },
      blocked: true,
      edgeStop: false,
      chasmKill: false,
      bumpTarget,
      bumpDamage: 1,
    });
    return;
  }

  // Open deck / rubble -> slide cleanly!
  unit.r = nr;
  unit.c = nc;
  log.pushes.push({
    unitId: unit.id,
    unitKind,
    from,
    to: { r: nr, c: nc },
    dir: { dr, dc },
    blocked: false,
    edgeStop: false,
    chasmKill: false,
    bumpTarget: null,
    bumpDamage: 0,
  });
}

function getBeamFirstHit(state, originR, originC, dr, dc) {
  let cr = originR + dr;
  let cc = originC + dc;
  const pathTiles = [];
  while (inBounds(cr, cc)) {
    pathTiles.push({ r: cr, c: cc });
    const tile = state.grid[cr][cc];
    const occ = findUnitAt(state, cr, cc);
    if (occ || tile.terrain === TERRAIN.BUILDING || tile.terrain === TERRAIN.MOUNTAIN) {
      return {
        hit: true,
        r: cr,
        c: cc,
        dist: Math.abs(cr - originR) + Math.abs(cc - originC),
        occ,
        tile,
        pathTiles,
      };
    }
    cr += dr;
    cc += dc;
  }
  return { hit: false, r: cr - dr, c: cc - dc, dist: pathTiles.length, occ: null, tile: null, pathTiles };
}

function resolveSkillOnState(state, mech, skillId, targetR, targetC) {
  const spec = SKILL_SPECS[skillId];
  const dmg = spec.baseDamage + (mech.bonusDamage || 0);
  const log = {
    impactTiles: [],
    beamPath: [],
    pushes: [],
    damageEvents: [],
    killedEnemyIds: new Set(),
    chasmKills: 0,
    bumpCount: 0,
    enemyBumpDamage: 0,
    directBuildingDamage: 0,
    mechDamageTaken: 0,
  };

  if (spec.mode === 'melee_push') {
    const dr = Math.sign(targetR - mech.r);
    const dc = Math.sign(targetC - mech.c);
    log.impactTiles.push({ r: targetR, c: targetC });
    const occ = findUnitAt(state, targetR, targetC);
    const hadLivingEnemy = occ && occ.kind === 'enemy' && occ.unit.alive;
    applyDamageToTileOrUnit(state, targetR, targetC, dmg, { direct: true }, log);
    if (occ) {
      applyPushOnState(state, occ.kind, occ.unit, dr, dc, log, {
        allowDeadChasmPlunge: Boolean(hadLivingEnemy),
      });
    }
  } else if (spec.mode === 'artillery_push4') {
    log.impactTiles.push({ r: targetR, c: targetC });
    applyDamageToTileOrUnit(state, targetR, targetC, dmg, { direct: true }, log);
    // Push all 4 orthogonally adjacent units outward away from center
    const toPush = [];
    for (const d of CARDINAL_DIRS) {
      const ar = targetR + d.dr;
      const ac = targetC + d.dc;
      if (!inBounds(ar, ac)) continue;
      const occ = findUnitAt(state, ar, ac);
      if (occ) {
        toPush.push({ occ, dr: d.dr, dc: d.dc });
      }
    }
    for (const item of toPush) {
      applyPushOnState(state, item.occ.kind, item.occ.unit, item.dr, item.dc, log, {
        allowDeadChasmPlunge: false,
      });
    }
  } else if (spec.mode === 'beam_push' || spec.mode === 'beam_pull') {
    const dr = Math.sign(targetR - mech.r);
    const dc = Math.sign(targetC - mech.c);
    const ray = getBeamFirstHit(state, mech.r, mech.c, dr, dc);
    log.beamPath = ray.pathTiles;
    if (ray.hit) {
      log.impactTiles.push({ r: ray.r, c: ray.c });
      const occ = ray.occ;
      const hadLivingEnemy = occ && occ.kind === 'enemy' && occ.unit.alive;
      applyDamageToTileOrUnit(state, ray.r, ray.c, dmg, { direct: true }, log);
      if (occ) {
        if (spec.mode === 'beam_push') {
          applyPushOnState(state, occ.kind, occ.unit, dr, dc, log, {
            allowDeadChasmPlunge: Boolean(hadLivingEnemy),
          });
        } else if (ray.dist >= 2) {
          // Pull 1 tile toward Lancer (only when dist >= 2 so it never self-bumps into Lancer)
          applyPushOnState(state, occ.kind, occ.unit, -dr, -dc, log, {
            allowDeadChasmPlunge: Boolean(hadLivingEnemy),
          });
        }
      }
    }
  }

  return log;
}

function simulateEnemyPhaseOutcome(state) {
  const sim = deepClone(state);
  const sorted = sim.enemies
    .filter((e) => e.alive)
    .sort((a, b) => a.order - b.order);

  const gridBefore = sim.powerGrid;
  const threatenedBuildingMap = new Map();
  const friendlyFireHits = [];
  const friendlyFireKills = new Set();
  const log = {
    damageEvents: [],
    killedEnemyIds: new Set(),
    directBuildingDamage: 0,
    mechDamageTaken: 0,
  };

  for (const enemy of sorted) {
    if (!enemy.alive) continue;
    const preview = computeEnemyAttackPreview(sim, enemy);
    for (const t of preview.targets) {
      const tile = sim.grid[t.r][t.c];
      const occ = findUnitAt(sim, t.r, t.c);
      const isFriendlyFire = Boolean(occ && occ.kind === 'enemy' && occ.unit.alive && occ.unit.id !== enemy.id);
      const isBuilding = tile.terrain === TERRAIN.BUILDING && tile.hp > 0;
      const prevBuildingHp = tile.hp;
      const prevShield = tile.shielded;

      applyDamageToTileOrUnit(sim, t.r, t.c, preview.damage, { friendlyFire: isFriendlyFire }, log);

      if (isBuilding && !prevShield && tile.hp < prevBuildingHp) {
        const key = tileKey(t.r, t.c);
        threatenedBuildingMap.set(key, {
          r: t.r,
          c: t.c,
          damage: (threatenedBuildingMap.get(key)?.damage || 0) + (prevBuildingHp - tile.hp),
        });
      }
      if (isFriendlyFire) {
        friendlyFireHits.push({
          attackerId: enemy.id,
          victimId: occ.unit.id,
          r: t.r,
          c: t.c,
          damage: preview.damage,
          lethal: !occ.unit.alive,
        });
        if (!occ.unit.alive) friendlyFireKills.add(occ.unit.id);
      }
    }
  }

  // Count spawn pads currently blocked
  let blockedSpawns = 0;
  for (const sp of sim.spawns) {
    if (findUnitAt(sim, sp.r, sp.c)) blockedSpawns += 1;
  }

  return {
    gridDamage: gridBefore - sim.powerGrid,
    threatenedBuildings: [...threatenedBuildingMap.values()],
    threatenedKeys: new Set(threatenedBuildingMap.keys()),
    friendlyFireHits,
    friendlyFireKills: [...friendlyFireKills],
    mechDamageTaken: log.mechDamageTaken,
    blockedSpawns,
  };
}

function computeBfsReachable(state, startR, startC, maxSteps, { ignoreUnitId = null } = {}) {
  const dist = new Map();
  const parents = new Map();
  const queue = [{ r: startR, c: startC, steps: 0 }];
  const startKey = tileKey(startR, startC);
  dist.set(startKey, 0);

  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur.steps >= maxSteps) continue;
    for (const d of CARDINAL_DIRS) {
      const nr = cur.r + d.dr;
      const nc = cur.c + d.dc;
      if (!inBounds(nr, nc)) continue;
      const k = tileKey(nr, nc);
      if (dist.has(k)) continue;
      const tile = state.grid[nr][nc];
      if (!isPassableTerrain(tile.terrain)) continue;
      const occ = findUnitAt(state, nr, nc);
      // Mechs can pass through allied mechs, but cannot pass through enemies or end on any occupied tile
      if (occ && occ.unit.id !== ignoreUnitId) {
        if (occ.kind === 'enemy') continue;
        // Allied mech: pass-through allowed, marked as non-stop later
      }
      dist.set(k, cur.steps + 1);
      parents.set(k, { r: cur.r, c: cur.c });
      queue.push({ r: nr, c: nc, steps: cur.steps + 1 });
    }
  }

  const reachable = [];
  for (const [k, steps] of dist.entries()) {
    const [r, c] = k.split(',').map(Number);
    const occ = findUnitAt(state, r, c);
    if (occ && occ.unit.id !== ignoreUnitId) continue;
    reachable.push({ r, c, steps });
  }
  return { reachable, parents };
}

function computeEnemyBfsReachable(state, enemy) {
  const spec = ENEMY_SPECS[enemy.type];
  const dist = new Map();
  const queue = [{ r: enemy.r, c: enemy.c, steps: 0 }];
  dist.set(tileKey(enemy.r, enemy.c), 0);

  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur.steps >= spec.moveRange) continue;
    for (const d of CARDINAL_DIRS) {
      const nr = cur.r + d.dr;
      const nc = cur.c + d.dc;
      if (!inBounds(nr, nc)) continue;
      const k = tileKey(nr, nc);
      if (dist.has(k)) continue;
      const tile = state.grid[nr][nc];
      if (!isPassableTerrain(tile.terrain)) continue;
      const occ = findUnitAt(state, nr, nc);
      if (occ && occ.unit.id !== enemy.id) continue;
      dist.set(k, cur.steps + 1);
      queue.push({ r: nr, c: nc, steps: cur.steps + 1 });
    }
  }

  const result = [];
  for (const [k, steps] of dist.entries()) {
    const [r, c] = k.split(',').map(Number);
    result.push({ r, c, steps });
  }
  return result;
}

function checkDeckConnectivity(grid) {
  let first = null;
  let totalPassable = 0;
  for (let r = 0; r < GRID_SIZE; r += 1) {
    for (let c = 0; c < GRID_SIZE; c += 1) {
      if (isPassableTerrain(grid[r][c].terrain)) {
        totalPassable += 1;
        if (!first) first = { r, c };
      }
    }
  }
  if (!first) return false;
  const visited = new Set([tileKey(first.r, first.c)]);
  const q = [first];
  while (q.length > 0) {
    const cur = q.shift();
    for (const d of CARDINAL_DIRS) {
      const nr = cur.r + d.dr;
      const nc = cur.c + d.dc;
      if (!inBounds(nr, nc)) continue;
      const k = tileKey(nr, nc);
      if (visited.has(k)) continue;
      if (!isPassableTerrain(grid[nr][nc].terrain)) continue;
      visited.add(k);
      q.push({ r: nr, c: nc });
    }
  }
  return visited.size === totalPassable;
}

export class TacticalBreachGame {
  constructor() {
    this.mode = 'standard';
    this.seed = 'tactical-breach-default';
    this.rng = createRng(this.seed);
    this.sector = 1;
    this.turn = 1;
    this.turnsPerSector = TURNS_PER_SECTOR;
    this.totalSectors = TOTAL_SECTORS;
    this.powerGrid = STARTING_POWER_GRID;
    this.maxPowerGrid = STARTING_POWER_GRID;
    this.score = 0;
    this.totalKills = 0;
    this.chasmKills = 0;
    this.friendlyFireKills = 0;
    this.buildingsSavedCount = 0;
    this.spawnsBlockedCount = 0;
    this.resetCharges = STARTING_RESET_CHARGES;
    this.phase = 'player'; // 'player' | 'upgrade' | 'victory' | 'defeat'
    this.grid = createEmptyGrid();
    this.mechs = [];
    this.enemies = [];
    this.spawns = [];
    this.upgradesApplied = [];
    this.upgradeChoices = [];
    this.pendingBuildingShields = 0;
    this.nextEnemyId = 1;
    this.nextSpawnId = 1;
    this.turnSnapshot = null;
    this.events = [];
  }

  start({ mode = 'standard', seed = null, date = new Date() } = {}) {
    this.mode = mode === 'daily' ? 'daily' : 'standard';
    if (this.mode === 'daily') {
      this.seed = seed || getDailyKey(date);
    } else {
      this.seed = seed || `tb-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    }
    this.rng = createRng(this.seed);
    this.sector = 1;
    this.turn = 1;
    this.powerGrid = STARTING_POWER_GRID;
    this.maxPowerGrid = STARTING_POWER_GRID;
    this.score = 0;
    this.totalKills = 0;
    this.chasmKills = 0;
    this.friendlyFireKills = 0;
    this.buildingsSavedCount = 0;
    this.spawnsBlockedCount = 0;
    this.upgradesApplied = [];
    this.upgradeChoices = [];
    this.pendingBuildingShields = 0;
    this.nextEnemyId = 1;
    this.nextSpawnId = 1;
    this.events = [];

    this.mechs = MECH_ORDER.map((id) => {
      const spec = MECH_SPECS[id];
      return {
        id: spec.id,
        name: spec.name,
        enName: spec.enName,
        role: spec.role,
        r: 0,
        c: 0,
        hp: spec.maxHp,
        maxHp: spec.maxHp,
        moveRange: spec.moveRange,
        bonusDamage: 0,
        shielded: false,
        moved: false,
        acted: false,
        disabled: false,
        selectedSkill: spec.skills[0],
        turnStartPos: { r: 0, c: 0 },
      };
    });

    this._setupSector(1);
    return this.getRenderState();
  }

  _randInt(min, maxInclusive) {
    return min + Math.floor(this.rng() * (maxInclusive - min + 1));
  }

  _shuffle(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  _setupSector(sectorNum) {
    this.sector = sectorNum;
    this.turn = 1;
    this.phase = 'player';
    this.resetCharges = STARTING_RESET_CHARGES;
    this.enemies = [];
    this.spawns = [];
    this.upgradeChoices = [];

    // Generate well-balanced connected 8x8 tactical map
    let grid = createEmptyGrid();
    for (let attempt = 0; attempt < 25; attempt += 1) {
      grid = createEmptyGrid();

      // 1) Carve 2–3 molten chasm pockets (total 5–7 tiles) with high tactical leverage
      const chasmSeeds = this._shuffle([
        { r: 1, c: 5 },
        { r: 2, c: 2 },
        { r: 5, c: 5 },
        { r: 6, c: 2 },
        { r: 3, c: 6 },
        { r: 4, c: 1 },
        { r: 2, c: 6 },
        { r: 5, c: 2 },
      ]);
      const targetChasms = 5 + (sectorNum >= 3 ? 1 : 0);
      let chasmsPlaced = 0;
      for (const seedTile of chasmSeeds) {
        if (chasmsPlaced >= targetChasms) break;
        grid[seedTile.r][seedTile.c].terrain = TERRAIN.CHASM;
        chasmsPlaced += 1;
        // Extend pocket by 1 adjacent tile to form dramatic lava fissure
        const dirs = this._shuffle(CARDINAL_DIRS);
        for (const d of dirs) {
          if (chasmsPlaced >= targetChasms) break;
          const nr = seedTile.r + d.dr;
          const nc = seedTile.c + d.dc;
          if (nr >= 1 && nr <= 6 && nc >= 1 && nc <= 6 && grid[nr][nc].terrain === TERRAIN.DECK) {
            grid[nr][nc].terrain = TERRAIN.CHASM;
            chasmsPlaced += 1;
            break;
          }
        }
      }

      // 2) Place 5–6 Power Grid Buildings spread across tactical quadrants
      const buildingCandidates = this._shuffle([
        { r: 1, c: 1 }, { r: 1, c: 3 }, { r: 2, c: 4 },
        { r: 3, c: 1 }, { r: 4, c: 3 }, { r: 4, c: 6 },
        { r: 5, c: 1 }, { r: 6, c: 4 }, { r: 6, c: 6 },
        { r: 2, c: 1 }, { r: 5, c: 4 }, { r: 1, c: 6 },
      ]);
      const targetBuildings = 5;
      let buildingsPlaced = 0;
      for (const cand of buildingCandidates) {
        if (buildingsPlaced >= targetBuildings) break;
        if (grid[cand.r][cand.c].terrain !== TERRAIN.DECK) continue;
        // Avoid placing buildings right on top of each other too tightly
        let adjBuildings = 0;
        for (const d of CARDINAL_DIRS) {
          const nr = cand.r + d.dr;
          const nc = cand.c + d.dc;
          if (inBounds(nr, nc) && grid[nr][nc].terrain === TERRAIN.BUILDING) adjBuildings += 1;
        }
        if (adjBuildings > 1) continue;
        const bHp = buildingsPlaced < 3 ? 2 : 1;
        grid[cand.r][cand.c] = {
          r: cand.r,
          c: cand.c,
          terrain: TERRAIN.BUILDING,
          hp: bHp,
          maxHp: bHp,
          shielded: false,
        };
        buildingsPlaced += 1;
      }

      // 3) Place 4–5 Obsidian Mountain Rocks for satisfying +1 wall-bump combos
      const mountainCandidates = [];
      for (let r = 0; r < GRID_SIZE; r += 1) {
        for (let c = 0; c < GRID_SIZE; c += 1) {
          if (grid[r][c].terrain === TERRAIN.DECK) mountainCandidates.push({ r, c });
        }
      }
      const shuffledMtn = this._shuffle(mountainCandidates);
      const targetMountains = 4 + (sectorNum >= 2 ? 1 : 0);
      let mountainsPlaced = 0;
      for (const m of shuffledMtn) {
        if (mountainsPlaced >= targetMountains) break;
        // Leave central deployment band roomy
        if (m.r >= 2 && m.r <= 5 && m.c >= 2 && m.c <= 3) continue;
        grid[m.r][m.c] = {
          r: m.r,
          c: m.c,
          terrain: TERRAIN.MOUNTAIN,
          hp: 2,
          maxHp: 2,
          shielded: false,
        };
        if (!checkDeckConnectivity(grid)) {
          grid[m.r][m.c] = makeDeckTile(m.r, m.c);
          continue;
        }
        mountainsPlaced += 1;
      }

      if (checkDeckConnectivity(grid) && buildingsPlaced >= 5) {
        break;
      }
    }

    this.grid = grid;

    // Apply any pending building shields earned from Team Shield upgrade
    if (this.pendingBuildingShields > 0) {
      const intact = [];
      for (let r = 0; r < GRID_SIZE; r += 1) {
        for (let c = 0; c < GRID_SIZE; c += 1) {
          if (this.grid[r][c].terrain === TERRAIN.BUILDING && !this.grid[r][c].shielded) {
            intact.push(this.grid[r][c]);
          }
        }
      }
      const pick = this._shuffle(intact).slice(0, this.pendingBuildingShields);
      for (const b of pick) b.shielded = true;
      this.pendingBuildingShields = 0;
    }

    // Place 3 Mechs on open deck tiles near the west/center
    const mechSpots = [];
    for (let c = 0; c <= 4; c += 1) {
      for (let r = 1; r <= 6; r += 1) {
        if (isPassableTerrain(this.grid[r][c].terrain)) {
          mechSpots.push({ r, c, score: Math.abs(r - 3.5) + Math.abs(c - 2) });
        }
      }
    }
    mechSpots.sort((a, b) => a.score - b.score);
    const chosenMechSpots = [];
    for (const spot of mechSpots) {
      if (chosenMechSpots.length >= 3) break;
      if (chosenMechSpots.every((s) => manhattan(s.r, s.c, spot.r, spot.c) >= 2)) {
        chosenMechSpots.push(spot);
      }
    }
    // Fallback if strict spacing had fewer than 3
    for (const spot of mechSpots) {
      if (chosenMechSpots.length >= 3) break;
      if (!chosenMechSpots.some((s) => s.r === spot.r && s.c === spot.c)) {
        chosenMechSpots.push(spot);
      }
    }

    this.mechs.forEach((m, idx) => {
      const pos = chosenMechSpots[idx] || { r: idx + 1, c: 1 };
      m.r = pos.r;
      m.c = pos.c;
      m.hp = m.maxHp;
      m.disabled = false;
      m.moved = false;
      m.acted = false;
      m.turnStartPos = { r: pos.r, c: pos.c };
    });

    // Spawn initial enemies for this sector
    const roster = this._getInitialEnemyRoster(sectorNum);
    const enemyCandidates = [];
    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        if (!isPassableTerrain(this.grid[r][c].terrain)) continue;
        if (findUnitAt(this._rawState(), r, c)) continue;
        const minDistToMech = Math.min(...this.mechs.map((m) => manhattan(m.r, m.c, r, c)));
        if (minDistToMech >= 2) {
          enemyCandidates.push({ r, c, pref: c >= 3 ? 2 : 0 });
        }
      }
    }
    const shuffledEnemySpots = this._shuffle(enemyCandidates).sort((a, b) => b.pref - a.pref);

    roster.forEach((type, idx) => {
      const spot = shuffledEnemySpots.find((s) => !findUnitAt(this._rawState(), s.r, s.c));
      if (!spot) return;
      const spec = ENEMY_SPECS[type];
      this.enemies.push({
        id: `enemy_${this.nextEnemyId++}`,
        type,
        name: spec.name,
        enName: spec.enName,
        r: spot.r,
        c: spot.c,
        hp: spec.maxHp,
        maxHp: spec.maxHp,
        alive: true,
        order: idx + 1,
        intent: null,
      });
    });

    // Enemies take their opening telegraphed positions & intents
    this._planAllEnemyIntents({ allowMove: true });
    // Queue 1–2 spawn pads for Turn 2
    this._scheduleNewSpawns(sectorNum >= 3 ? 2 : 1);
    this._captureTurnSnapshot();

    this.events.push({
      type: 'sector_start',
      sector: sectorNum,
      name: SECTOR_NAMES[sectorNum - 1] || `防区 ${sectorNum}`,
    });
  }

  _getInitialEnemyRoster(sectorNum) {
    if (sectorNum === 1) return ['charger', 'charger', 'spitter'];
    if (sectorNum === 2) return ['charger', 'spitter', 'scarab'];
    if (sectorNum === 3) return ['charger', 'spitter', 'spitter', 'scarab'];
    return ['boss', 'charger', 'spitter', 'scarab'];
  }

  _pickSpawnType(sectorNum) {
    const roll = this.rng();
    if (sectorNum === 1) return roll < 0.6 ? 'charger' : 'spitter';
    if (sectorNum === 2) return roll < 0.4 ? 'charger' : roll < 0.78 ? 'spitter' : 'scarab';
    if (sectorNum === 3) return roll < 0.3 ? 'charger' : roll < 0.65 ? 'spitter' : 'scarab';
    return roll < 0.3 ? 'charger' : roll < 0.6 ? 'spitter' : 'scarab';
  }

  _scheduleNewSpawns(count) {
    if (this.turn >= this.turnsPerSector) return;
    const candidates = [];
    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        if (!isPassableTerrain(this.grid[r][c].terrain)) continue;
        if (findUnitAt(this._rawState(), r, c)) continue;
        if (findSpawnAt(this._rawState(), r, c)) continue;
        candidates.push({ r, c });
      }
    }
    const chosen = this._shuffle(candidates).slice(0, count);
    for (const pos of chosen) {
      this.spawns.push({
        id: `spawn_${this.nextSpawnId++}`,
        r: pos.r,
        c: pos.c,
        enemyType: this._pickSpawnType(this.sector),
      });
    }
  }

  _planAllEnemyIntents({ allowMove = true } = {}) {
    const state = this._rawState();
    const living = this.enemies.filter((e) => e.alive);
    living.forEach((enemy, idx) => {
      enemy.order = idx + 1;
    });

    for (const enemy of living) {
      const spec = ENEMY_SPECS[enemy.type];
      const reachable = allowMove ? computeEnemyBfsReachable(state, enemy) : [{ r: enemy.r, c: enemy.c, steps: 0 }];
      let bestPlan = null;

      for (const pos of reachable) {
        const prevR = enemy.r;
        const prevC = enemy.c;
        enemy.r = pos.r;
        enemy.c = pos.c;

        const candidateIntents = this._enumerateEnemyIntentsAt(state, enemy, spec);
        for (const intent of candidateIntents) {
          enemy.intent = intent;
          const preview = computeEnemyAttackPreview(state, enemy);
          let score = 0;

          // Prioritize threatening intact Power Grid Buildings first, then living Mechs
          for (const b of preview.threatenedBuildings) {
            score += b.shielded ? 45 : 100 + b.damage * 20;
          }
          for (const m of preview.threatenedMechs) {
            score += 55 + m.damage * 15;
          }
          // Strongly avoid aiming directly into fellow enemies on initial telegraph
          if (preview.friendlyFireTargets.length > 0) {
            score -= 120 * preview.friendlyFireTargets.length;
          }
          // Avoid stepping onto own pending spawn pad if possible
          if (findSpawnAt(state, pos.r, pos.c)) {
            score -= 35;
          }
          // Slight tie-break favoring spots near chasms/walls for juicy player plays
          let adjacentHazards = 0;
          for (const d of CARDINAL_DIRS) {
            const ar = pos.r + d.dr;
            const ac = pos.c + d.dc;
            if (inBounds(ar, ac)) {
              const t = state.grid[ar][ac].terrain;
              if (t === TERRAIN.CHASM || t === TERRAIN.MOUNTAIN) adjacentHazards += 1;
            }
          }
          score += adjacentHazards * 2;
          // Deterministic micro tie-breaker
          score -= pos.steps * 0.5;

          if (!bestPlan || score > bestPlan.score) {
            bestPlan = { r: pos.r, c: pos.c, intent, score };
          }
        }

        enemy.r = prevR;
        enemy.c = prevC;
      }

      if (bestPlan) {
        enemy.r = bestPlan.r;
        enemy.c = bestPlan.c;
        enemy.intent = bestPlan.intent;
      } else {
        enemy.intent = {
          kind: spec.intentKind,
          dr: 0,
          dc: -1,
          offR: 0,
          offC: -2,
          damage: spec.damage,
        };
      }
    }
  }

  _enumerateEnemyIntentsAt(state, enemy, spec) {
    const intents = [];
    if (spec.intentKind === 'melee' || spec.intentKind === 'cleave' || spec.intentKind === 'projectile') {
      for (const d of CARDINAL_DIRS) {
        const nr = enemy.r + d.dr;
        const nc = enemy.c + d.dc;
        if (!inBounds(nr, nc)) continue;
        intents.push({
          kind: spec.intentKind,
          dr: d.dr,
          dc: d.dc,
          damage: spec.damage,
        });
      }
    } else if (spec.intentKind === 'artillery') {
      for (const d of CARDINAL_DIRS) {
        for (let dist = 2; dist <= 5; dist += 1) {
          const tr = enemy.r + d.dr * dist;
          const tc = enemy.c + d.dc * dist;
          if (!inBounds(tr, tc)) break;
          const tile = state.grid[tr][tc];
          const occ = findUnitAt(state, tr, tc);
          if (tile.terrain === TERRAIN.BUILDING || (occ && occ.kind === 'mech')) {
            intents.push({
              kind: 'artillery',
              dr: d.dr,
              dc: d.dc,
              offR: d.dr * dist,
              offC: d.dc * dist,
              damage: spec.damage,
            });
          }
        }
      }
      if (intents.length === 0) {
        for (const d of CARDINAL_DIRS) {
          const tr = enemy.r + d.dr * 2;
          const tc = enemy.c + d.dc * 2;
          if (inBounds(tr, tc)) {
            intents.push({
              kind: 'artillery',
              dr: d.dr,
              dc: d.dc,
              offR: d.dr * 2,
              offC: d.dc * 2,
              damage: spec.damage,
            });
          }
        }
      }
    }
    return intents;
  }

  _rawState() {
    return {
      grid: this.grid,
      mechs: this.mechs,
      enemies: this.enemies,
      spawns: this.spawns,
      powerGrid: this.powerGrid,
      maxPowerGrid: this.maxPowerGrid,
    };
  }

  _captureTurnSnapshot() {
    this.turnSnapshot = deepClone({
      sector: this.sector,
      turn: this.turn,
      powerGrid: this.powerGrid,
      maxPowerGrid: this.maxPowerGrid,
      score: this.score,
      totalKills: this.totalKills,
      chasmKills: this.chasmKills,
      friendlyFireKills: this.friendlyFireKills,
      buildingsSavedCount: this.buildingsSavedCount,
      spawnsBlockedCount: this.spawnsBlockedCount,
      grid: this.grid,
      mechs: this.mechs,
      enemies: this.enemies,
      spawns: this.spawns,
      nextEnemyId: this.nextEnemyId,
      nextSpawnId: this.nextSpawnId,
    });
  }

  getMech(mechId) {
    return this.mechs.find((m) => m.id === mechId) || null;
  }

  getEnemy(enemyId) {
    return this.enemies.find((e) => e.id === enemyId) || null;
  }

  getUnitAt(r, c) {
    return findUnitAt(this._rawState(), r, c);
  }

  setMechSkill(mechId, skillId) {
    const mech = this.getMech(mechId);
    if (!mech) return false;
    const spec = MECH_SPECS[mech.id];
    if (!spec.skills.includes(skillId)) return false;
    mech.selectedSkill = skillId;
    return true;
  }

  getReachableTiles(mechId) {
    if (this.phase !== 'player') return [];
    const mech = this.getMech(mechId);
    if (!mech || mech.disabled || mech.acted) return [];
    // Compute from turnStartPos so player can freely reposition until firing!
    const origin = mech.turnStartPos || { r: mech.r, c: mech.c };
    const { reachable } = computeBfsReachable(this._rawState(), origin.r, origin.c, mech.moveRange, {
      ignoreUnitId: mech.id,
    });
    return reachable;
  }

  getMovePath(mechId, targetR, targetC) {
    const mech = this.getMech(mechId);
    if (!mech || mech.disabled || mech.acted) return [];
    const origin = mech.turnStartPos || { r: mech.r, c: mech.c };
    const { reachable, parents } = computeBfsReachable(this._rawState(), origin.r, origin.c, mech.moveRange, {
      ignoreUnitId: mech.id,
    });
    if (!reachable.some((t) => t.r === targetR && t.c === targetC)) return [];
    const path = [];
    let cur = { r: targetR, c: targetC };
    while (cur) {
      path.unshift(cur);
      if (cur.r === origin.r && cur.c === origin.c) break;
      cur = parents.get(tileKey(cur.r, cur.c)) || null;
    }
    return path;
  }

  moveMech(mechId, targetR, targetC) {
    if (this.phase !== 'player') return { ok: false, reason: 'wrong_phase' };
    const mech = this.getMech(mechId);
    if (!mech || mech.disabled) return { ok: false, reason: 'unavailable' };
    if (mech.acted) return { ok: false, reason: 'already_acted' };
    if (!inBounds(targetR, targetC)) return { ok: false, reason: 'out_of_bounds' };

    const reachable = this.getReachableTiles(mechId);
    if (!reachable.some((t) => t.r === targetR && t.c === targetC)) {
      return { ok: false, reason: 'unreachable' };
    }
    const from = { r: mech.r, c: mech.c };
    if (from.r === targetR && from.c === targetC) {
      return { ok: true, from, to: from, unchanged: true };
    }

    mech.r = targetR;
    mech.c = targetC;
    mech.moved = !(mech.r === mech.turnStartPos.r && mech.c === mech.turnStartPos.c);

    const ev = {
      type: 'mech_move',
      mechId: mech.id,
      from,
      to: { r: targetR, c: targetC },
    };
    this.events.push(ev);
    return { ok: true, from, to: { r: targetR, c: targetC } };
  }

  undoMove(mechId) {
    if (this.phase !== 'player') return { ok: false, reason: 'wrong_phase' };
    const mech = this.getMech(mechId);
    if (!mech || mech.disabled) return { ok: false, reason: 'unavailable' };
    if (mech.acted) return { ok: false, reason: 'already_acted' };
    if (!mech.moved) return { ok: false, reason: 'not_moved' };

    const from = { r: mech.r, c: mech.c };
    const to = { r: mech.turnStartPos.r, c: mech.turnStartPos.c };
    // Verify start tile isn't occupied by another mech moved there after
    const occ = findUnitAt(this._rawState(), to.r, to.c);
    if (occ && occ.unit.id !== mech.id) {
      return { ok: false, reason: 'start_occupied' };
    }

    mech.r = to.r;
    mech.c = to.c;
    mech.moved = false;

    this.events.push({
      type: 'mech_undo_move',
      mechId: mech.id,
      from,
      to,
    });
    return { ok: true, from, to };
  }

  getValidAttackTargets(mechId, skillId = null) {
    if (this.phase !== 'player') return [];
    const mech = this.getMech(mechId);
    if (!mech || mech.disabled || mech.acted) return [];
    const activeSkill = skillId || mech.selectedSkill || MECH_SPECS[mech.id].skills[0];
    const spec = SKILL_SPECS[activeSkill];
    if (!spec) return [];

    const targets = [];
    for (const d of CARDINAL_DIRS) {
      for (let dist = spec.rangeMin; dist <= spec.rangeMax; dist += 1) {
        const tr = mech.r + d.dr * dist;
        const tc = mech.c + d.dc * dist;
        if (!inBounds(tr, tc)) break;
        targets.push({ r: tr, c: tc, dr: d.dr, dc: d.dc, dist });
      }
    }
    return targets;
  }

  previewAttack(mechId, skillId, targetR, targetC, { fromPos = null } = {}) {
    if (this.phase !== 'player') return { valid: false, reason: 'wrong_phase' };
    const baseMech = this.getMech(mechId);
    if (!baseMech || baseMech.disabled || baseMech.acted) {
      return { valid: false, reason: 'mech_unavailable' };
    }
    const activeSkill = skillId || baseMech.selectedSkill || MECH_SPECS[baseMech.id].skills[0];
    const spec = SKILL_SPECS[activeSkill];
    if (!spec || !MECH_SPECS[baseMech.id].skills.includes(activeSkill)) {
      return { valid: false, reason: 'invalid_skill' };
    }

    const originR = fromPos ? fromPos.r : baseMech.r;
    const originC = fromPos ? fromPos.c : baseMech.c;
    if (!inBounds(targetR, targetC)) return { valid: false, reason: 'out_of_bounds' };

    const sameLine = targetR === originR || targetC === originC;
    const dist = manhattan(originR, originC, targetR, targetC);
    if (!sameLine || dist < spec.rangeMin || dist > spec.rangeMax) {
      return { valid: false, reason: 'out_of_range' };
    }

    const beforeState = deepClone(this._rawState());
    const simBefore = simulateEnemyPhaseOutcome(beforeState);

    const simState = deepClone(beforeState);
    const simMech = simState.mechs.find((m) => m.id === mechId);
    simMech.r = originR;
    simMech.c = originC;

    const log = resolveSkillOnState(simState, simMech, activeSkill, targetR, targetC);
    const simAfter = simulateEnemyPhaseOutcome(simState);

    const savedBuildings = [];
    for (const b of simBefore.threatenedBuildings) {
      if (!simAfter.threatenedKeys.has(tileKey(b.r, b.c))) {
        savedBuildings.push({ r: b.r, c: b.c });
      }
    }
    const newlyThreatenedBuildings = [];
    for (const b of simAfter.threatenedBuildings) {
      if (!simBefore.threatenedKeys.has(tileKey(b.r, b.c))) {
        newlyThreatenedBuildings.push({ r: b.r, c: b.c });
      }
    }

    const totalEnemyDamage = log.damageEvents
      .filter((d) => d.targetKind === 'enemy' && !d.chasmKill)
      .reduce((sum, d) => sum + d.amount, 0);

    const allKills = new Set([...log.killedEnemyIds, ...simAfter.friendlyFireKills]);
    const totalGridBefore = simBefore.gridDamage;
    const totalGridAfter = simAfter.gridDamage + log.directBuildingDamage;
    const gridSaved = totalGridBefore - totalGridAfter;

    const parts = [];
    if (log.chasmKills > 0) parts.push(`裂谷秒杀 ×${log.chasmKills}`);
    if (allKills.size > log.chasmKills) parts.push(`击杀 ×${allKills.size - log.chasmKills}`);
    if (gridSaved > 0) parts.push(`挽救电网 +${gridSaved}`);
    if (log.directBuildingDamage > 0) parts.push(`误伤建筑 -${log.directBuildingDamage}`);
    if (log.bumpCount > 0) parts.push(`撞击追加 +${log.bumpCount}`);
    if (simAfter.friendlyFireHits.length > 0) parts.push(`诱导友军误伤 ×${simAfter.friendlyFireHits.length}`);
    if (parts.length === 0) {
      if (log.pushes.some((p) => !p.blocked)) parts.push('位移改轨');
      else if (totalEnemyDamage > 0) parts.push(`造成 ${totalEnemyDamage} 点伤害`);
      else parts.push('空域警戒射击');
    }

    return {
      valid: true,
      mechId,
      skillId: activeSkill,
      origin: { r: originR, c: originC },
      target: { r: targetR, c: targetC },
      impactTiles: log.impactTiles,
      beamPath: log.beamPath,
      pushes: log.pushes,
      damageEvents: log.damageEvents,
      kills: allKills.size,
      directKills: log.killedEnemyIds.size,
      chasmKills: log.chasmKills,
      bumpCount: log.bumpCount,
      enemyBumpDamage: log.enemyBumpDamage,
      totalEnemyDamage,
      directBuildingDamage: log.directBuildingDamage,
      mechDamageTaken: log.mechDamageTaken + simAfter.mechDamageTaken,
      gridDamageBefore: totalGridBefore,
      gridDamageAfter: totalGridAfter,
      gridSaved,
      savedBuildings,
      newlyThreatenedBuildings,
      friendlyFireHits: simAfter.friendlyFireHits,
      friendlyFireKills: simAfter.friendlyFireKills.length,
      blockedSpawns: simAfter.blockedSpawns,
      summary: parts.join(' · '),
    };
  }

  executeAttack(mechId, skillId, targetR, targetC) {
    const preview = this.previewAttack(mechId, skillId, targetR, targetC);
    if (!preview.valid) return { ok: false, reason: preview.reason };

    const mech = this.getMech(mechId);
    const activeSkill = preview.skillId;
    mech.selectedSkill = activeSkill;

    const state = this._rawState();
    const log = resolveSkillOnState(state, mech, activeSkill, targetR, targetC);
    this.powerGrid = state.powerGrid;
    mech.acted = true;

    // Tally kills & score
    let scoreGain = 0;
    for (const enemyId of log.killedEnemyIds) {
      const e = this.getEnemy(enemyId);
      if (e) {
        scoreGain += ENEMY_SPECS[e.type].scoreValue;
      }
      this.totalKills += 1;
    }
    if (log.chasmKills > 0) {
      this.chasmKills += log.chasmKills;
      scoreGain += log.chasmKills * 45;
    }
    if (log.bumpCount > 0) {
      scoreGain += log.bumpCount * 15;
    }
    if (preview.gridSaved > 0) {
      this.buildingsSavedCount += preview.gridSaved;
      scoreGain += preview.gridSaved * 20;
    }
    this.score += scoreGain;

    // Remove dead enemies from active occupancy (keep clean array)
    this.enemies = this.enemies.filter((e) => e.alive);

    this.events.push({
      type: 'mech_attack',
      mechId: mech.id,
      skillId: activeSkill,
      origin: { r: mech.r, c: mech.c },
      target: { r: targetR, c: targetC },
      impactTiles: log.impactTiles,
      beamPath: log.beamPath,
      pushes: log.pushes,
      damageEvents: log.damageEvents,
      chasmKills: log.chasmKills,
      gridSaved: preview.gridSaved,
      savedBuildings: preview.savedBuildings,
      scoreGain,
    });

    if (this.powerGrid <= 0) {
      this.phase = 'defeat';
      this.events.push({ type: 'defeat', reason: 'power_grid_depleted' });
    }

    return {
      ok: true,
      preview,
      log,
      scoreGain,
      phase: this.phase,
    };
  }

  resetTurn() {
    if (this.phase !== 'player') return { ok: false, reason: 'wrong_phase' };
    if (this.resetCharges <= 0) return { ok: false, reason: 'no_charges' };
    if (!this.turnSnapshot) return { ok: false, reason: 'no_snapshot' };

    const snap = deepClone(this.turnSnapshot);
    this.sector = snap.sector;
    this.turn = snap.turn;
    this.powerGrid = snap.powerGrid;
    this.maxPowerGrid = snap.maxPowerGrid;
    this.score = snap.score;
    this.totalKills = snap.totalKills;
    this.chasmKills = snap.chasmKills;
    this.friendlyFireKills = snap.friendlyFireKills;
    this.buildingsSavedCount = snap.buildingsSavedCount;
    this.spawnsBlockedCount = snap.spawnsBlockedCount;
    this.grid = snap.grid;
    this.mechs = snap.mechs;
    this.enemies = snap.enemies;
    this.spawns = snap.spawns;
    this.nextEnemyId = snap.nextEnemyId;
    this.nextSpawnId = snap.nextSpawnId;
    this.resetCharges -= 1;

    this.events.push({
      type: 'turn_reset',
      remainingCharges: this.resetCharges,
    });
    return { ok: true, remainingCharges: this.resetCharges };
  }

  endTurn() {
    if (this.phase !== 'player') return { ok: false, reason: 'wrong_phase' };

    const state = this._rawState();
    const sorted = this.enemies
      .filter((e) => e.alive)
      .sort((a, b) => a.order - b.order);

    const phaseLog = {
      enemyAttacks: [],
      friendlyFireHits: [],
      spawnsBlocked: [],
      spawnsEmerged: [],
      gridDamage: 0,
    };

    const gridStart = state.powerGrid;

    // 1) Resolve living enemies in ascending order
    for (const enemy of sorted) {
      if (!enemy.alive) continue;
      const preview = computeEnemyAttackPreview(state, enemy);
      const attackLog = {
        damageEvents: [],
        killedEnemyIds: new Set(),
        directBuildingDamage: 0,
        mechDamageTaken: 0,
      };

      for (const t of preview.targets) {
        const occ = findUnitAt(state, t.r, t.c);
        const isFriendlyFire = Boolean(occ && occ.kind === 'enemy' && occ.unit.alive && occ.unit.id !== enemy.id);
        applyDamageToTileOrUnit(state, t.r, t.c, preview.damage, { friendlyFire: isFriendlyFire }, attackLog);
        if (isFriendlyFire) {
          const hit = {
            attackerId: enemy.id,
            victimId: occ.unit.id,
            r: t.r,
            c: t.c,
            damage: preview.damage,
            lethal: !occ.unit.alive,
          };
          phaseLog.friendlyFireHits.push(hit);
          this.score += 35;
          if (!occ.unit.alive) {
            this.friendlyFireKills += 1;
            this.totalKills += 1;
            this.score += ENEMY_SPECS[occ.unit.type].scoreValue;
          }
          this.events.push({ type: 'friendly_fire', ...hit });
        }
      }

      phaseLog.enemyAttacks.push({
        enemyId: enemy.id,
        enemyType: enemy.type,
        from: { r: enemy.r, c: enemy.c },
        targets: preview.targets,
        pathTiles: preview.pathTiles,
        damageEvents: attackLog.damageEvents,
      });

      this.events.push({
        type: 'enemy_attack',
        enemyId: enemy.id,
        enemyType: enemy.type,
        from: { r: enemy.r, c: enemy.c },
        targets: preview.targets,
        pathTiles: preview.pathTiles,
        damageEvents: attackLog.damageEvents,
      });

      if (state.powerGrid <= 0) break;
    }

    this.powerGrid = state.powerGrid;
    phaseLog.gridDamage = gridStart - this.powerGrid;
    this.enemies = this.enemies.filter((e) => e.alive);

    if (this.powerGrid <= 0) {
      this.phase = 'defeat';
      this.events.push({ type: 'defeat', reason: 'power_grid_depleted' });
      return { ok: true, phase: this.phase, phaseLog };
    }

    // 2) Resolve emerging Vek spawn pads (blocking deals 1 dmg to occupant & cancels spawn)
    const pendingSpawns = [...this.spawns];
    this.spawns = [];
    for (const sp of pendingSpawns) {
      const occ = findUnitAt(this._rawState(), sp.r, sp.c);
      if (occ) {
        const blockLog = {
          damageEvents: [],
          killedEnemyIds: new Set(),
          directBuildingDamage: 0,
          mechDamageTaken: 0,
        };
        applyDamageToTileOrUnit(this._rawState(), sp.r, sp.c, 1, { spawnBlock: true }, blockLog);
        if (blockLog.killedEnemyIds.size > 0) {
          this.totalKills += blockLog.killedEnemyIds.size;
          this.enemies = this.enemies.filter((e) => e.alive);
        }
        this.spawnsBlockedCount += 1;
        this.score += 25;
        phaseLog.spawnsBlocked.push({
          spawnId: sp.id,
          r: sp.r,
          c: sp.c,
          blockerKind: occ.kind,
          blockerId: occ.unit.id,
          damageEvents: blockLog.damageEvents,
        });
        this.events.push({
          type: 'spawn_blocked',
          r: sp.r,
          c: sp.c,
          blockerKind: occ.kind,
          blockerId: occ.unit.id,
          damageEvents: blockLog.damageEvents,
        });
      } else if (isPassableTerrain(this.grid[sp.r][sp.c].terrain)) {
        const spec = ENEMY_SPECS[sp.enemyType] || ENEMY_SPECS.charger;
        const emerged = {
          id: `enemy_${this.nextEnemyId++}`,
          type: spec.type,
          name: spec.name,
          enName: spec.enName,
          r: sp.r,
          c: sp.c,
          hp: spec.maxHp,
          maxHp: spec.maxHp,
          alive: true,
          order: this.enemies.length + 1,
          intent: null,
        };
        this.enemies.push(emerged);
        phaseLog.spawnsEmerged.push({ enemyId: emerged.id, type: emerged.type, r: sp.r, c: sp.c });
        this.events.push({
          type: 'spawn_emerged',
          enemyId: emerged.id,
          enemyType: emerged.type,
          r: sp.r,
          c: sp.c,
        });
      }
    }

    // 3) Check if Sector is Cleared (survived all turns OR wiped every enemy & spawn)
    const allDisabled = this.mechs.every((m) => m.disabled);
    if (allDisabled) {
      this.phase = 'defeat';
      this.events.push({ type: 'defeat', reason: 'all_mechs_disabled' });
      return { ok: true, phase: this.phase, phaseLog };
    }

    const sectorCleared = this.turn >= this.turnsPerSector || (this.enemies.length === 0 && this.spawns.length === 0);
    if (sectorCleared) {
      const clearBonus = this.sector * 150 + this.powerGrid * 30;
      this.score += clearBonus;
      const repairedGrid = Math.min(this.maxPowerGrid, this.powerGrid + 1) - this.powerGrid;
      this.powerGrid = Math.min(this.maxPowerGrid, this.powerGrid + 1);

      // Repair mechs between sectors
      for (const m of this.mechs) {
        m.hp = m.maxHp;
        m.disabled = false;
        m.moved = false;
        m.acted = false;
      }

      if (this.sector >= this.totalSectors) {
        this.phase = 'victory';
        this.score += 300;
        this.events.push({
          type: 'victory',
          clearBonus,
          repairedGrid,
          finalScore: this.score,
        });
      } else {
        this.phase = 'upgrade';
        this.upgradeChoices = this._rollUpgradeChoices();
        this.events.push({
          type: 'sector_clear',
          sector: this.sector,
          clearBonus,
          repairedGrid,
          choices: this.upgradeChoices,
        });
      }
      return { ok: true, phase: this.phase, phaseLog };
    }

    // 4) Advance to next player turn in this sector
    this.turn += 1;
    this._planAllEnemyIntents({ allowMove: true });
    if (this.turn < this.turnsPerSector) {
      const spawnCount = this.enemies.length <= 2 ? 2 : 1;
      this._scheduleNewSpawns(spawnCount);
    }

    for (const m of this.mechs) {
      m.moved = false;
      m.acted = m.disabled;
      m.turnStartPos = { r: m.r, c: m.c };
    }
    this._captureTurnSnapshot();
    this.events.push({ type: 'turn_start', sector: this.sector, turn: this.turn });

    return { ok: true, phase: this.phase, phaseLog };
  }

  _rollUpgradeChoices() {
    const allIds = Object.keys(UPGRADE_SPECS);
    return this._shuffle(allIds).slice(0, 3).map((id) => UPGRADE_SPECS[id]);
  }

  chooseUpgrade(upgradeId) {
    if (this.phase !== 'upgrade') return { ok: false, reason: 'wrong_phase' };
    const spec = this.upgradeChoices.find((u) => u.id === upgradeId) || UPGRADE_SPECS[upgradeId];
    if (!spec) return { ok: false, reason: 'invalid_upgrade' };

    if (upgradeId === 'damage_up') {
      for (const m of this.mechs) m.bonusDamage += 1;
    } else if (upgradeId === 'move_up') {
      for (const m of this.mechs) m.moveRange += 1;
    } else if (upgradeId === 'grid_up') {
      this.maxPowerGrid += 2;
      this.powerGrid = Math.min(this.maxPowerGrid, this.powerGrid + 2);
    } else if (upgradeId === 'team_shield') {
      for (const m of this.mechs) m.shielded = true;
      this.pendingBuildingShields += 2;
    }

    this.upgradesApplied.push(upgradeId);
    this.events.push({ type: 'upgrade_applied', upgradeId, name: spec.name, tag: spec.tag });

    this._setupSector(this.sector + 1);
    return { ok: true, upgradeId, nextSector: this.sector };
  }

  findBestTacticalAction() {
    if (this.phase !== 'player') return { found: false, reason: 'wrong_phase' };
    const readyMechs = this.mechs.filter((m) => !m.disabled && !m.acted);
    if (readyMechs.length === 0) {
      return { found: false, reason: 'all_acted' };
    }

    const baselineOutcome = simulateEnemyPhaseOutcome(this._rawState());
    let best = null;

    for (const mech of readyMechs) {
      const spec = MECH_SPECS[mech.id];
      const reachable = this.getReachableTiles(mech.id);
      // Ensure deterministic order
      reachable.sort((a, b) => (a.r - b.r) || (a.c - b.c));

      for (const pos of reachable) {
        const blockingSpawn = findSpawnAt(this._rawState(), pos.r, pos.c);
        const spawnBlockBonus = blockingSpawn && (mech.shielded || mech.hp > 1) ? 26 : 0;

        for (const skillId of spec.skills) {
          const skillSpec = SKILL_SPECS[skillId];
          const maxDist = (skillSpec.mode === 'beam_push' || skillSpec.mode === 'beam_pull')
            ? skillSpec.rangeMin
            : skillSpec.rangeMax;

          for (const d of CARDINAL_DIRS) {
            for (let dist = skillSpec.rangeMin; dist <= maxDist; dist += 1) {
              const tr = pos.r + d.dr * dist;
              const tc = pos.c + d.dc * dist;
              if (!inBounds(tr, tc)) break;

              // Fast pre-filter for artillery: skip tiles with no unit/obstacle on center or 4 adjacent tiles
              if (skillSpec.mode === 'artillery_push4') {
                let anyNear = Boolean(findUnitAt(this._rawState(), tr, tc));
                if (!anyNear) {
                  for (const adj of CARDINAL_DIRS) {
                    const ar = tr + adj.dr;
                    const ac = tc + adj.dc;
                    if (inBounds(ar, ac) && findUnitAt(this._rawState(), ar, ac)) {
                      anyNear = true;
                      break;
                    }
                  }
                }
                if (!anyNear && spawnBlockBonus <= 0) continue;
              }

              const preview = this.previewAttack(mech.id, skillId, tr, tc, { fromPos: pos });
              if (!preview.valid) continue;

              // Skip pure empty shots with zero tactical effect unless blocking a spawn
              const hasAnyEffect =
                preview.kills > 0 ||
                preview.chasmKills > 0 ||
                preview.gridSaved > 0 ||
                preview.totalEnemyDamage > 0 ||
                preview.pushes.some((p) => !p.blocked) ||
                preview.friendlyFireHits.length > 0 ||
                spawnBlockBonus > 0;
              if (!hasAnyEffect) continue;

              let score = 0;
              score += preview.gridSaved * 130;
              score -= preview.directBuildingDamage * 190;
              score += preview.chasmKills * 85;
              score += preview.kills * 60;
              score += preview.friendlyFireHits.length * 38;
              score += preview.totalEnemyDamage * 18;
              score += preview.enemyBumpDamage * 16;
              score += spawnBlockBonus;
              score -= (preview.mechDamageTaken - baselineOutcome.mechDamageTaken) * 24;
              // Prefer concise displacement when tied
              score -= manhattan(mech.r, mech.c, pos.r, pos.c) * 0.25;

              if (!best || score > best.score) {
                const displayTarget =
                  (skillSpec.mode === 'beam_push' || skillSpec.mode === 'beam_pull') &&
                  preview.impactTiles.length > 0
                    ? { r: preview.impactTiles[0].r, c: preview.impactTiles[0].c }
                    : { r: tr, c: tc };
                best = {
                  found: true,
                  mechId: mech.id,
                  mechName: mech.name,
                  moveTo: { r: pos.r, c: pos.c },
                  skillId,
                  skillName: skillSpec.name,
                  target: displayTarget,
                  preview,
                  score,
                  blocksSpawn: Boolean(blockingSpawn),
                };
              }
            }
          }
        }

        // Also evaluate pure spawn-blocking move even if no attack target is useful
        if (spawnBlockBonus > 0) {
          const score = spawnBlockBonus - manhattan(mech.r, mech.c, pos.r, pos.c) * 0.25;
          if (!best || score > best.score) {
            best = {
              found: true,
              mechId: mech.id,
              mechName: mech.name,
              moveTo: { r: pos.r, c: pos.c },
              skillId: spec.skills[0],
              skillName: SKILL_SPECS[spec.skills[0]].name,
              target: null,
              preview: null,
              score,
              blocksSpawn: true,
            };
          }
        }
      }
    }

    if (!best) {
      return { found: false, reason: 'no_beneficial_action' };
    }

    const fmtCoord = (r, c) => `${'ABCDEFGH'[c] || c + 1}${r + 1}`;
    const movedText =
      best.moveTo.r === this.getMech(best.mechId).r && best.moveTo.c === this.getMech(best.mechId).c
        ? '原地'
        : `移至 ${fmtCoord(best.moveTo.r, best.moveTo.c)}`;
    const reason = best.target
      ? `建议 ${best.mechName}${movedText}，使用「${best.skillName}」瞄准 ${fmtCoord(best.target.r, best.target.c)}：${best.preview.summary}`
      : `建议 ${best.mechName}${movedText} 踩踏虫巢预警点阻断敌军增援`;

    return { ...best, reason };
  }

  consumeEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }

  getRenderState() {
    const raw = this._rawState();
    const enemyOutcome = simulateEnemyPhaseOutcome(raw);

    const enemiesWithTelegraph = this.enemies.map((e) => ({
      ...e,
      intent: e.intent ? { ...e.intent } : null,
      telegraph: computeEnemyAttackPreview(raw, e),
    }));

    return {
      gridSize: GRID_SIZE,
      mode: this.mode,
      seed: this.seed,
      sector: this.sector,
      sectorName: SECTOR_NAMES[this.sector - 1] || `防区 ${this.sector}`,
      totalSectors: this.totalSectors,
      turn: this.turn,
      turnsPerSector: this.turnsPerSector,
      powerGrid: this.powerGrid,
      maxPowerGrid: this.maxPowerGrid,
      score: this.score,
      totalKills: this.totalKills,
      chasmKills: this.chasmKills,
      friendlyFireKills: this.friendlyFireKills,
      buildingsSavedCount: this.buildingsSavedCount,
      spawnsBlockedCount: this.spawnsBlockedCount,
      resetCharges: this.resetCharges,
      phase: this.phase,
      grid: this.grid.map((row) => row.map((t) => ({ ...t }))),
      mechs: this.mechs.map((m) => ({
        ...m,
        turnStartPos: { ...m.turnStartPos },
        skills: [...MECH_SPECS[m.id].skills],
      })),
      enemies: enemiesWithTelegraph,
      spawns: this.spawns.map((s) => ({ ...s })),
      threatenedBuildings: enemyOutcome.threatenedBuildings,
      projectedGridDamage: enemyOutcome.gridDamage,
      projectedFriendlyFire: enemyOutcome.friendlyFireHits,
      upgradesApplied: [...this.upgradesApplied],
      upgradeChoices: this.upgradeChoices.map((u) => ({ ...u })),
    };
  }
}
