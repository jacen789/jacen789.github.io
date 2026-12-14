import {
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_ROSTER,
  LENGTH_TIERS,
  MAX_SNAKE_LENGTH,
  MIN_SURVIVE_SEGS,
  RAINBOW,
  SEG_R,
  SEG_SPACING,
  SKILL_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
  WIN_KILLS,
  WORLD_H,
  WORLD_W,
  getHeroMaxHp,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { isSameTeam } from '../core/roster.js';
import {
  clearSnakeSkillTimers,
  getSnakeLength,
  getSnakeTier,
  isSnakeIntangible,
  queuePulseKnockback,
  resetSnakeTrail,
  syncBodyToTrail,
} from './unit.js';

export function syncSnakeMaxHp(snake, resetFull = false) {
  if (!snake) return 100;
  const heroIdx = Number.isInteger(snake.heroIdx) ? snake.heroIdx : DEFAULT_HERO_IDX;
  const newMax = getHeroMaxHp(heroIdx, getSnakeLength(snake));
  const oldMax = snake.maxHp || newMax;
  snake.maxHp = newMax;
  if (resetFull || !Number.isFinite(snake.hp)) {
    snake.hp = newMax;
    snake.combatDelay = 0;
    snake.hitFlashTimer = 0;
  } else if (newMax > oldMax) {
    snake.hp = Math.min(newMax, snake.hp + (newMax - oldMax));
  } else {
    snake.hp = Math.min(newMax, snake.hp);
  }
  return newMax;
}

export function healSnake(world, snake, amount = 0, popupColor = '#4ade80', caster = null) {
  if (!snake || !(amount > 0)) return 0;
  syncSnakeMaxHp(snake, false);
  const effMult = (snake.woundTimer || 0) > 0 ? (SKILL_CONFIG.woundHealMult || 0.55) : 1;
  const effAmount = amount * effMult;
  const before = snake.hp ?? snake.maxHp;
  snake.hp = Math.min(snake.maxHp, before + effAmount);
  const gained = Math.round(snake.hp - before);
  if (gained > 0 && world) {
    const healer = caster || snake;
    healer.healingDone = (healer.healingDone || 0) + gained;
    if (Number.isInteger(healer.heroIdx)) {
      const hst = world.getHeroStat?.(healer.team, healer.heroIdx) || world.heroStats?.[healer.heroIdx];
      if (hst) hst.healingDone = (hst.healingDone || 0) + gained;
    }
    if (healer.playerId >= 0 && world.duelStats?.[healer.playerId]) {
      world.duelStats[healer.playerId].healingDone = (world.duelStats[healer.playerId].healingDone || 0) + gained;
    }
    if (snake.id === world.localSnakeId) {
      world.pushSound('heal');
      world.addPopup(snake.x, snake.y - 26, `+${gained} HP`, popupColor, 1.0, 0.9);
    } else if (caster && caster.id === world.localSnakeId) {
      world.pushSound('heal');
    }
  } else if (world && snake.id === world.localSnakeId && gained > 0) {
    world.addPopup(snake.x, snake.y - 26, `+${gained} HP`, popupColor, 1.0, 0.9);
  }
  return gained;
}

export function refundCasterCd(snake, amount, excludeSlot = -1) {
  if (!snake || !(amount > 0) || !Array.isArray(snake.skillCooldowns)) return;
  for (let s = 0; s < 3; s++) {
    if (s !== excludeSlot) {
      snake.skillCooldowns[s] = Math.max(0, (snake.skillCooldowns[s] || 0) - amount);
    }
  }
  if (snake.kind === 'bot') {
    snake.abilityCooldown = snake.skillCooldowns[2];
  }
}

export function delayCasterCd(snake, amount) {
  if (!snake || !(amount > 0) || !Array.isArray(snake.skillCooldowns)) return;
  const kit = HERO_ROSTER[snake.heroIdx ?? DEFAULT_HERO_IDX]?.skills || [];
  for (let s = 0; s < 3; s++) {
    const cap = kit[s]?.cd || 24;
    snake.skillCooldowns[s] = Math.min(cap, (snake.skillCooldowns[s] || 0) + amount);
  }
  if (snake.kind === 'bot') {
    snake.abilityCooldown = snake.skillCooldowns[2];
  }
}

export function checkLocalTierPopup(world, snake) {
  if (!world || snake.id !== world.localSnakeId) {
    snake.growthTier = getSnakeTier(snake).tier;
    return;
  }
  const t = getSnakeTier(snake);
  const prevIdx = snake.growthTier || 0;
  if (t.tier > prevIdx) {
    snake.growthTier = t.tier;
    const prevMajor = LENGTH_TIERS[prevIdx]?.majorTier || 1;
    const isMajorUp = t.majorTier > prevMajor;
    const msg = t.level >= 25
      ? '👑 5阶5级满级至尊！霸主降临！'
      : isMajorUp
        ? `${t.icon} 突破 ${t.majorName}（${t.label}）！全技能威能进阶！`
        : `📈 升至 ${t.label}（${t.lvLabel} · 威能 +${Math.round((t.scale - 1) * 100)}%）`;
    world.addPopup(
      snake.x,
      snake.y - 46,
      msg,
      isMajorUp ? '#f472b6' : '#fde047',
      isMajorUp ? 1.48 : 1.24,
      isMajorUp ? 1.85 : 1.35
    );
    if (isMajorUp || t.level >= 25) {
      world.shockwaves.push({
        x: snake.x,
        y: snake.y,
        radius: 18,
        maxRadius: 155,
        color: t.majorTier >= 4 ? '#fde047' : '#38bdf8',
        alpha: 0.95,
      });
      world.pushSound('streak', t.majorTier >= 5 ? 8 : t.majorTier >= 3 ? 5 : 3);
      if (t.majorTier >= 4) world.spawnBurst(snake.x, snake.y, RAINBOW, 22);
    }
  } else {
    snake.growthTier = t.tier;
  }
}

export function growSnake(world, snake, count = 1, color = 2) {
  if (!snake || !(count > 0)) return 0;
  const curLen = getSnakeLength(snake);
  const room = Math.max(0, MAX_SNAKE_LENGTH - curLen);
  const added = Math.min(Math.round(count), room);
  if (added <= 0) return 0;

  if (Number.isFinite(snake.powerLen)) {
    snake.powerLen = Math.min(MAX_SNAKE_LENGTH, snake.powerLen + added);
  } else {
    snake.powerLen = Math.min(MAX_SNAKE_LENGTH, curLen + added);
  }
  // Preserve legacy segment growth only when a unit explicitly has physical body segments
  if (snake.body && snake.body.length > 0) {
    const maxB = MAX_SNAKE_LENGTH - 1;
    for (let k = 0; k < added && snake.body.length < maxB; k++) {
      const tail = snake.body[snake.body.length - 1] || snake;
      snake.body.push({ color, x: tail.x, y: tail.y });
    }
    if (snake.trail) {
      syncBodyToTrail(snake.trail, snake.body);
    }
  }

  syncSnakeMaxHp(snake, false);
  if (world) {
    checkLocalTierPopup(world, snake);
    const len = getSnakeLength(snake);
    if (len > (snake.maxLen || 0)) snake.maxLen = len;
    if (snake.playerId >= 0 && world.duelStats?.[snake.playerId]) {
      if (len > world.duelStats[snake.playerId].maxLen) {
        world.duelStats[snake.playerId].maxLen = len;
      }
    }
  }
  return added;
}

export function bounceSnakeOnCrash(snake, hitWall = false, sourcePt = null) {
  if (!snake) return;
  const curAngle = snake.angle || 0;
  let nextAngle;
  if (hitWall) {
    nextAngle = Math.atan2(WORLD_H * 0.5 - snake.y, WORLD_W * 0.5 - snake.x);
  } else if (sourcePt && Number.isFinite(sourcePt.x) && Number.isFinite(sourcePt.y) && Math.hypot(snake.x - sourcePt.x, snake.y - sourcePt.y) > 1) {
    nextAngle = Math.atan2(snake.y - sourcePt.y, snake.x - sourcePt.x);
  } else {
    nextAngle = normalizeAngle(curAngle + Math.PI * 0.78);
  }
  const pad = HEAD_R + 12;
  const nx = clamp(snake.x + Math.cos(nextAngle) * 20, pad, WORLD_W - pad);
  const ny = clamp(snake.y + Math.sin(nextAngle) * 20, pad, WORLD_H - pad);
  snake.spawnProtectTimer = Math.max(snake.spawnProtectTimer || 0, SKILL_CONFIG.crashProtect || 0.70);
  snake.x = nx;
  snake.y = ny;
  snake.angle = nextAngle;
  snake.targetAngle = nextAngle;
  if (snake.input) snake.input.angle = nextAngle;
  snake.dirX = Math.cos(nextAngle);
  snake.dirY = Math.sin(nextAngle);
  if (snake.trail) {
    if (typeof snake.trail.pushHead === 'function') snake.trail.pushHead(nx, ny);
    else snake.trail.unshift({ x: nx, y: ny });
    syncBodyToTrail(snake.trail, snake.body);
  }
}

export function consumeShieldDeflect(world, snake, hitWall = false, label = '🛡️ 护盾抵挡致命撞击!', rotateOnHit = true) {
  if (!snake) return;
  const tier = getSnakeTier(snake);
  const evo = tier.evoStage || 0;
  const charges = Math.max(1, snake.shieldCharges || 1);
  if (charges > 1) {
    snake.shieldCharges = charges - 1;
    snake.shieldTimer = Math.max(snake.shieldTimer || 0, 1.5);
  } else {
    snake.shieldCharges = 0;
    snake.shieldTimer = 0;
  }
  snake.spawnProtectTimer = Math.max(snake.spawnProtectTimer || 0, 0.45);

  const margin = HEAD_R + (snake.kind === 'bot' ? 6 : 10);
  snake.x = clamp(snake.x, margin, WORLD_W - margin);
  snake.y = clamp(snake.y, margin, WORLD_H - margin);
  if (rotateOnHit || hitWall) {
    const curAngle = snake.angle || 0;
    const nextAngle = hitWall
      ? Math.atan2(WORLD_H * 0.5 - snake.y, WORLD_W * 0.5 - snake.x)
      : normalizeAngle(curAngle + Math.PI * 0.78);
    snake.angle = nextAngle;
    snake.targetAngle = nextAngle;
    if (snake.input) snake.input.angle = nextAngle;
    snake.dirX = Math.cos(nextAngle);
    snake.dirY = Math.sin(nextAngle);
  }

  if (!world) return;

  if (snake.id === world.localSnakeId) {
    world.pushSound('shieldBlock');
    world.pushVibrate([18, 18, 28]);
    world.pushShake(8, 0.25);
    world.addPopup(snake.x, snake.y - 20, label, '#fbbf24', 1.25, 1.35);
  }
  if (snake.playerId >= 0) {
    world.pushNetFx('shield', snake.playerId, snake.x, snake.y);
  }

  const knockR = Math.round((SKILL_CONFIG.shieldKnockRadius || 180) * tier.scale);
  const knockR2 = knockR * knockR;
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(snake.x, snake.y, knockR, '#f59e0b', 'shield', { radius: 16, alpha: 0.96, decay: 1.9 });
  } else {
    world.shockwaves.push({
      x: snake.x,
      y: snake.y,
      radius: 16,
      maxRadius: knockR,
      color: '#f59e0b',
      style: 'shield',
      alpha: 0.96,
    });
  }
  world.spawnBurst(snake.x, snake.y, '#fbbf24', 16, 1, { shape: 'spark', secondary: '#fef08a' });

  const selfTeam = snake.team ?? TEAM_RED;
  for (const other of [...world.snakes]) {
    if (!world.snakes.includes(other) || other === snake || isSameTeam(snake, other) || isSnakeIntangible(other)) continue;
    queuePulseKnockback(other, snake, 88, knockR, snake.id);
    const dx = other.x - snake.x;
    const dy = other.y - snake.y;
    if (dx * dx + dy * dy <= knockR2) {
      const res = damageSnake(world, other, 24, snake.id, '被圣盾反震击杀', { color: '#f59e0b', mode: 'cut', ownerTeam: selfTeam });
      if (world.state !== 'playing') return;
      if (!res.killed && !res.blocked && evo >= 1 && world.snakes.includes(other) && (other.shieldTimer || 0) <= 0) {
        other.voltStunTimer = Math.max(other.voltStunTimer || 0, 0.6);
      }
    }
  }

  if (evo >= 1 && world.barrageArrows) {
    for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
      const ar = world.barrageArrows[ai];
      const dx = ar.x - snake.x;
      const dy = ar.y - snake.y;
      if (ar.owner !== snake.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.barrageArrows.splice(ai, 1);
      }
    }
  }
  if (evo >= 3) {
    for (let zi = world.blazeZones.length - 1; zi >= 0; zi--) {
      const bz = world.blazeZones[zi];
      const dx = bz.x - snake.x;
      const dy = bz.y - snake.y;
      if (bz.owner !== snake.id && (bz.ownerTeam ?? world.getOwnerTeam(bz.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.blazeZones.splice(zi, 1);
      }
    }
    for (let di = world.decoys.length - 1; di >= 0; di--) {
      const dc = world.decoys[di];
      const dx = dc.x - snake.x;
      const dy = dc.y - snake.y;
      if (dc.owner !== snake.id && (dc.team ?? world.getOwnerTeam(dc.owner)) !== selfTeam && dx * dx + dy * dy <= knockR2) {
        world.destroyDecoy(di, '#f59e0b');
      }
    }
  }
  refundCasterCd(snake, evo >= 3 ? 2.0 : 1.0);
}

export function stripTail(world, target, count, attackerId, ringColor = '#fb7185', popupPrefix = '') {
  if (!target || !(count > 0)) return 0;
  const minKeepLen = target.kind === 'local' ? 5 : 4;
  const curLen = getSnakeLength(target);
  const maxDrain = Math.max(0, curLen - minKeepLen);
  const drained = Math.min(Math.round(count), maxDrain);
  if (drained <= 0) return 0;

  if (Number.isFinite(target.powerLen)) {
    target.powerLen = Math.max(minKeepLen, target.powerLen - drained);
  }
  if (target.body && target.body.length > 0) {
    const minKeep = target.kind === 'local' ? 4 : 3;
    for (let s = 0; s < drained && target.body.length > minKeep; s++) {
      target.body.pop();
    }
    if (target.trail) {
      syncBodyToTrail(target.trail, target.body);
    }
  }
  if (attackerId && world) {
    const attacker = world.getSnakeById(attackerId);
    if (attacker) {
      growSnake(world, attacker, Math.min(drained, SKILL_CONFIG.stripGrowth || 1), 2);
    }
  }
  syncSnakeMaxHp(target, false);
  if (world && target.id === world.localSnakeId) {
    target.growthTier = getSnakeTier(target).tier;
  } else if (world && attackerId === world.localSnakeId && popupPrefix) {
    world.addPopup(target.x, target.y - 16, `${popupPrefix}-${drained}能!`, ringColor, 1.04, 0.85);
  }
  return drained;
}

export function getMineHit(snake, mine) {
  const r = mine.r || SKILL_CONFIG.blazeRadius;
  const hr = r + 4;
  const hdx = snake.x - mine.x;
  const hdy = snake.y - mine.y;
  const head = Math.abs(hdx) <= hr && Math.abs(hdy) <= hr && hdx * hdx + hdy * hdy <= hr * hr;
  let cutIdx = -1;
  const segs = snake.body || [];
  const r2 = r * r;
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k];
    const sdx = s.x - mine.x;
    const sdy = s.y - mine.y;
    if (Math.abs(sdx) <= r && Math.abs(sdy) <= r && sdx * sdx + sdy * sdy <= r2) {
      cutIdx = k;
      break;
    }
  }
  return { head, cutIdx };
}

export function severSnakeByMine(world, snake, cutIdx, mineOwnerId, minSurvive = MIN_SURVIVE_SEGS) {
  const body = snake.body;
  const safeCutIdx = Math.max(minSurvive + 1, cutIdx);
  if (safeCutIdx >= body.length) return false;
  const severed = body.splice(safeCutIdx);
  if (severed.length === 0) return false;
  const cutPt = severed[0];
  syncSnakeMaxHp(snake, false);
  if (snake.trail) syncBodyToTrail(snake.trail, body);
  if (world) {
    if (snake.id === world.localSnakeId) {
      snake.growthTier = getSnakeTier(snake).tier;
      world.pushSound('cut');
      world.pushVibrate([18, 15, 22]);
      world.addPopup(cutPt.x, cutPt.y - 16, `🔥 尾部被炸断 -${severed.length}节!`, '#fda4af', 1.15, 1.25);
    } else if (mineOwnerId === world.localSnakeId) {
      world.pushSound('cut');
      world.addPopup(cutPt.x, cutPt.y - 16, `🔥 炸断敌尾 -${severed.length}节!`, '#fdba74', 1.15, 1.2);
    }
    snake.voltStunTimer = Math.max(snake.voltStunTimer || 0, 0.3);
    world.spawnBurst(cutPt.x, cutPt.y, RAINBOW, 12);
    world.shockwaves.push({ x: cutPt.x, y: cutPt.y, radius: 10, maxRadius: 84, color: '#f97316', alpha: 0.9 });
    if (world.duelMode) {
      const ownerObj = mineOwnerId ? world.getSnakeById(mineOwnerId) : null;
      const fxIdx = snake.playerId >= 0 ? snake.playerId : (ownerObj && ownerObj.playerId >= 0 ? ownerObj.playerId : -1);
      world.pushNetFx('slashCut', fxIdx, cutPt.x, cutPt.y, severed.length);
    }
  }
  return true;
}

export function grantNearbyAssist(world, killer, killerTeam, victimX, victimY, victim = null) {
  const r = SKILL_CONFIG.assistRadius || 520;
  const r2 = r * r;
  const aGrowth = SKILL_CONFIG.assistGrowth || 2;
  const aRefund = SKILL_CONFIG.assistCdRefund || 0.8;
  const nowSim = world.simTime || 0;
  const recentDamagers = victim?._recentDamagers;
  for (const ally of world.snakes) {
    if (!ally || ally === killer || (ally.team ?? TEAM_RED) !== killerTeam) continue;
    const dx = ally.x - victimX;
    const dy = ally.y - victimY;
    const near = dx * dx + dy * dy <= r2;
    const dmgAt = recentDamagers ? recentDamagers.get(ally.id) : undefined;
    const participated = dmgAt !== undefined && nowSim - dmgAt <= 6.0;
    if (near || participated) {
      ally.assists = (ally.assists || 0) + 1;
      if (Number.isInteger(ally.heroIdx)) {
        const ast = world.getHeroStat?.(ally.team, ally.heroIdx) || world.heroStats?.[ally.heroIdx];
        if (ast) ast.assists = (ast.assists || 0) + 1;
      }
      if (ally.playerId >= 0 && world.duelStats?.[ally.playerId]) {
        world.duelStats[ally.playerId].assists = (world.duelStats[ally.playerId].assists || 0) + 1;
      }
      growSnake(world, ally, aGrowth, 2);
      refundCasterCd(ally, aRefund);
      if (ally.id === world.localSnakeId) {
        world.addPopup(ally.x, ally.y - 20, `🤝 助攻 +${aGrowth}节 · -${aRefund}s CD`, '#7dd3fc', 1.0, 1.0);
      }
    }
  }
}

function streakLabel(c) {
  if (c >= 8) return `🌟 ${c} 连杀 · 超神主宰!`;
  if (c >= 6) return `💥 ${c} 连杀 · 大杀特杀!`;
  if (c === 5) return '👑 五连绝世 · 势不可挡!';
  if (c === 4) return '⚡ 四连超凡!';
  if (c === 3) return '🔥 三连决胜!';
  if (c === 2) return '🔥 双杀!';
  return '';
}

export function grantKillRewards(world, killer, victim, mode = 'cut') {
  if (!world || !killer) return;
  const isLocal = killer.id === world.localSnakeId;
  const isLocalVictim = Boolean(victim && victim.id === world.localSnakeId);
  const isPvp = Boolean(victim && victim.kind !== 'bot');
  const killerTeam = killer.team ?? TEAM_BLUE;
  const victimTeam = victim?.team ?? (killerTeam === TEAM_BLUE ? TEAM_RED : TEAM_BLUE);

  killer.kills = (killer.kills || 0) + 1;
  world.recordTeamKill(killer.id, killerTeam, true);

  let isFirstBlood = false;
  if (!world.firstBloodDone && world.state === 'playing') {
    world.firstBloodDone = true;
    isFirstBlood = true;
    const vx = victim?.x ?? killer.x;
    const vy = victim?.y ?? killer.y;
    world.showBanner(`🩸 第一滴血 · ${killer.name} 率先破局！`, '#fde047', 2.4);
    world.pushNetFx('firstBlood', killer.playerId >= 0 ? killer.playerId : -1, vx, vy, killer.heroIdx ?? 0);
  }

  let combo = 0;
  if (killer.playerId >= 0 && world.duelStats?.[killer.playerId]) {
    const stats = world.duelStats[killer.playerId];
    if (isPvp) stats.pvpKills += 1;
    else stats.botKills += 1;
    stats.comboCount += 1;
    stats.comboTimer = 8.0;
    if (stats.comboCount > stats.maxCombo) stats.maxCombo = stats.comboCount;
    combo = stats.comboCount;
  }

  let activeCombo = 0;
  if (killer.kind !== 'bot') {
    killer.streak = (killer.streak || 0) + 1;
    if (killer.streak > (killer.maxStreak || 0)) killer.maxStreak = killer.streak;
    if (isLocal) {
      world.comboCount = killer.streak;
      world.comboTimer = 8.0;
      if (world.comboCount > world.maxCombo) world.maxCombo = world.comboCount;
    }
    refundCasterCd(killer, 1.0, 2);
    activeCombo = isLocal ? world.comboCount : combo;
    if (isLocal) {
      world.pushVibrate(activeCombo >= 2 ? [20, 30, 32] : 20);
    }
    if (activeCombo >= 2) {
      if (activeCombo >= 3 && (killer.skillCooldowns[2] || 0) > 0) {
        killer.skillCooldowns[2] = Math.max(0, killer.skillCooldowns[2] - 1.5);
      }
      if (isLocal) {
        world.pushSound('streak', activeCombo);
        const lbl = streakLabel(activeCombo);
        if (lbl) world.showBanner(lbl, activeCombo >= 5 ? '#f59e0b' : '#fde047', 2.2);
      }
      if (killer.playerId >= 0) {
        world.pushNetFx('streak', killer.playerId, killer.x, killer.y, activeCombo);
      }
    }
  }

  world.pushKillFeed?.({
    killerName: killer.name || '英雄',
    killerTeam,
    victimName: victim?.name || '敌方',
    victimTeam,
    streak: activeCombo,
    firstBlood: isFirstBlood,
    isLocalInvolved: isLocal || isLocalVictim,
  });

  const kTier = getSnakeTier(killer);
  const victimLen = victim ? getSnakeLength(victim) : 5;
  let killGain = Math.min(SKILL_CONFIG.killGrowthMax || 10, Math.max(SKILL_CONFIG.killGrowthBase || 4, Math.floor(victimLen / 3)));
  if ((killer.greedTimer || 0) > 0) {
    killGain += (SKILL_CONFIG.greedKillBonusGrowth || 3);
    refundCasterCd(killer, SKILL_CONFIG.greedKillCdRefund || 2.5);
  }
  if ((killer.frenzyTimer || 0) > 0) {
    killer.frenzyTimer += kTier.frenzyKillExtend || 1.0;
    if ((kTier.evoStage || 0) >= 3) {
      killGain += 2;
      world.shockwaves.push({ x: killer.x, y: killer.y, radius: 14, maxRadius: 150, color: '#f43f5e', alpha: 0.75 });
      for (let ai = world.barrageArrows.length - 1; ai >= 0; ai--) {
        const ar = world.barrageArrows[ai];
        if (ar.owner !== killer.id && (ar.ownerTeam ?? world.getOwnerTeam(ar.owner)) !== killerTeam && Math.hypot(ar.x - killer.x, ar.y - killer.y) <= 150) {
          world.barrageArrows.splice(ai, 1);
        }
      }
    }
  }

  growSnake(world, killer, killGain, 2);
  if (victim && Number.isFinite(victim.x) && Number.isFinite(victim.y)) {
    grantNearbyAssist(world, killer, killerTeam, victim.x, victim.y, victim);
  }

  if (killer.playerId >= 0 && victim) {
    world.pushNetKill(killer.playerId, isPvp ? 'opp' : 'bot', victim.x, victim.y, combo || 1);
  } else if (victim && world.duelMode) {
    // Pack killer heroIdx (bits 0..3), killer team (bit 4), victim heroIdx (bits 5..8), victim team (bit 9)
    const packed = ((killer.heroIdx ?? 0) & 0x0f) | ((killerTeam & 1) << 4) | (((victim.heroIdx ?? 0) & 0x0f) << 5) | ((victimTeam & 1) << 9);
    world.pushNetFx('botKill', -1, victim.x, victim.y, packed);
  }

  if (isLocal && victim && victim.id) {
    const verb = mode === 'blaze' ? '🔥 火雷炸杀' : mode === 'sniper' ? '🎯 狙光击杀' : mode === 'barrage' ? '🏹 箭雨击杀' : '💥 击杀敌方';
    const greedTag = (killer.greedTimer || 0) > 0 ? ' · 👑+2节减CD' : '';
    const goalKills = world.winKills || WIN_KILLS;
    const teamScore = world.teamKills?.[killerTeam] || killer.kills;
    world.addPopup(
      victim.x,
      victim.y - 12,
      `${verb} ×${world.comboCount} (${teamScore}/${goalKills})${greedTag}`,
      '#fde047',
      1.28,
      1.45
    );
    world.pushSound('slay');
    world.pushVibrate([25, 25, 40]);
    world.pushShake(10, 0.32);
  }
}

export function respawnHumanSnake(world, snake, reason = '阵亡') {
  const prevLen = getSnakeLength(snake);
  const timeFloor = Math.min(40, Math.floor((world?.simTime || 0) / 15) * 4);
  const retainedLen = Math.max(5, Math.min(MAX_SNAKE_LENGTH, Math.max(timeFloor, Math.round(prevLen * 0.6))));
  const deathX = snake.x;
  const deathY = snake.y;

  const avoid = world.snakes.find((s) => s !== snake && !isSameTeam(s, snake)) || null;
  const pt = world.pickSafeSpawn(avoid);
  const angle = Math.atan2(WORLD_H * 0.5 - pt.y, WORLD_W * 0.5 - pt.x);
  const minB = HEAD_R + 12;
  const maxX = WORLD_W - HEAD_R - 12;
  const maxY = WORLD_H - HEAD_R - 12;
  snake.x = clamp(pt.x, minB, maxX);
  snake.y = clamp(pt.y, minB, maxY);
  snake.angle = angle;
  snake.targetAngle = angle;
  snake.dirX = Math.cos(angle);
  snake.dirY = Math.sin(angle);
  snake.powerLen = retainedLen;
  snake.body = [];
  snake.trail = resetSnakeTrail(snake.x, snake.y, angle, 0);
  snake.trail.clampAll(minB, maxX, minB, maxY);
  clearSnakeSkillTimers(snake);
  syncSnakeMaxHp(snake, true);
  snake.shieldCharges = 0;
  snake.growthTier = getSnakeTier(snake).tier;
  snake.streak = 0;
  snake.attackCd = 0;
  snake.attackCombo = 0;
  snake.attackAnimTimer = 0;
  snake.attackAimAngle = angle;
  snake.ghostSiphonCd = 0;
  snake._ghostSiphonRefunds = 0;
  snake.barrageCd = 0;
  snake.sniperCd = 0;
  snake.blazeDropCd = 0;
  snake.pulseCd = 0;
  snake.greedPulseCd = 0;
  snake.frenzyZapCd = 0;
  snake.pulsePushX = 0;
  snake.pulsePushY = 0;
  snake.pulsePushTime = 0;
  snake.pulseContactGrace = 0;
  snake.pulsePlayerSafe = false;
  snake.pulseSafeOwnerId = null;
  snake.lastAttackerId = null;
  snake.lastAttackerTeam = -1;
  snake.lastAttackerHeroIdx = -1;
  snake.lastAttackerTime = -999;
  if (snake._recentDamagers?.clear) snake._recentDamagers.clear();
  if (snake.grazeCooldowns?.clear) snake.grazeCooldowns.clear();
  snake.spawnProtectTimer = SKILL_CONFIG.spawnProtect;
  snake.recentDamageTimer = 0;
  snake.recentHits = 0;
  snake.moveThrottle = 0;
  snake.lastSpeed = 0;
  snake.recoverCd = 0;
  snake.recoverReadyTimer = 0;
  snake.recoverDeniedTimer = 0;
  snake.skillCooldowns = [0, 0, 0];
  snake.skillBuffers = [0, 0, 0];
  if (snake.input) {
    snake.input.angle = angle;
    snake.input.moveThrottle = 0;
    snake.input.s1Queued = false;
    snake.input.s2Queued = false;
    snake.input.fQueued = false;
    snake.input.recQueued = false;
    snake.input.attackHeld = false;
    snake.input.attackQueued = false;
  }
  world.sniperBeams = world.sniperBeams.filter((b) => !(b.owner === snake.id && !b.fired));
  if (snake.id === world.localSnakeId) {
    world.comboCount = 0;
    world.comboTimer = 0;
    world.shockwaves.push({ x: deathX, y: deathY, radius: 14, maxRadius: 150, color: '#fb7185', alpha: 0.95 });
    world.snapCameraToLocal();
    world.showBanner?.(`💥 被${reason}击倒 · 保留 ${retainedLen} 节复活`, '#fda4af', 2.0);
    world.addPopup(snake.x, snake.y - 18, `💥 ${reason} · 保留${retainedLen}节复活`, '#fda4af', 1.15, 1.35);
    world.pushSound('gameover');
    world.pushVibrate([30, 20, 40]);
    world.pushShake(8, 0.28);
  }
}

export function handleSnakeDeath(world, victim, killerId, reason = '被击杀', mode = 'cut', opts = {}) {
  if (!world || !victim) return;
  if (Array.isArray(world.snakes) && !world.snakes.includes(victim)) return;
  const deathX = victim.x;
  const deathY = victim.y;
  const killer = killerId ? world.getSnakeById(killerId) : null;

  victim.deaths = (victim.deaths || 0) + 1;
  world.recordHeroDeath(victim.heroIdx, victim.team);
  if (victim.playerId >= 0 && world.duelStats?.[victim.playerId]) {
    world.duelStats[victim.playerId].deaths += 1;
    world.duelStats[victim.playerId].comboCount = 0;
    world.duelStats[victim.playerId].comboTimer = 0;
  }

  world.spawnBurst(deathX, deathY, RAINBOW, victim.kind === 'bot' ? 16 : 18);
  world.shockwaves.push({
    x: deathX,
    y: deathY,
    radius: 10,
    maxRadius: killer?.id === world.localSnakeId ? 128 : 110,
    color: killer?.id === world.localSnakeId ? '#fde047' : '#94a3b8',
    alpha: 0.9,
  });

  if (killer && killer !== victim && !isSameTeam(killer, victim)) {
    grantKillRewards(world, killer, victim, mode);
  } else if (!killer && Number.isInteger(opts.ownerTeam) && opts.ownerTeam !== (victim.team ?? TEAM_RED)) {
    // Credit team kill & nearby/recent assists when a dead/respawning attacker's projectile/knockback scores a kill
    const fallbackTeam = opts.ownerTeam === TEAM_RED ? TEAM_RED : TEAM_BLUE;
    world.teamKills[fallbackTeam] = (world.teamKills[fallbackTeam] || 0) + 1;
    if (Number.isInteger(opts.killerHeroIdx) && opts.killerHeroIdx >= 0) {
      const kst = world.getHeroStat?.(fallbackTeam, opts.killerHeroIdx) || world.heroStats?.[opts.killerHeroIdx];
      if (kst) kst.kills += 1;
    }
    world.uiDirty = true;
    world.leaderboardDirty = true;
    if (Number.isFinite(deathX) && Number.isFinite(deathY)) {
      grantNearbyAssist(world, null, fallbackTeam, deathX, deathY, victim);
    }
  }

  if (victim.playerId >= 0) {
    world.pushNetDeath(victim.playerId, reason, deathX, deathY);
  }

  if (world.checkTeamVictory() || (!world.duelMode && world.state !== 'playing')) return;

  if (victim.kind === 'bot') {
    const retainLen = Math.max(5, Math.round(getSnakeLength(victim) * 0.6));
    const idx = world.snakes.indexOf(victim);
    if (idx >= 0) world.snakes.splice(idx, 1);
    world.queueBotRespawn(victim.heroIdx, victim.team, 3.0, retainLen);
  } else {
    respawnHumanSnake(world, victim, reason);
  }
}

export function damageSnake(world, target, amount, attackerId = null, reason = '被击杀', opts = {}) {
  if (!target || !(amount > 0)) return { killed: false, dmg: 0 };
  if (world && Array.isArray(world.snakes) && world.snakes.length > 0 && !world.snakes.includes(target)) {
    return { killed: false, dmg: 0 };
  }
  if (!opts.ignoreIntangible && isSnakeIntangible(target)) {
    return { killed: false, dmg: 0 };
  }
  if (!opts.bypassShield && (target.shieldTimer || 0) > 0) {
    const rotateOnHit = Boolean(opts.hitWall || opts.bounceOnSurvive);
    consumeShieldDeflect(world, target, Boolean(opts.hitWall), opts.shieldLabel || '🛡️ 护盾抵挡伤害!', rotateOnHit);
    return { killed: false, blocked: true, dmg: 0 };
  }
  syncSnakeMaxHp(target, false);

  // Anti-burst protection: dampen rapid multi-hits inside burstWindow and cap single-hit chunk
  let scaled = amount;
  if (!opts.ignoreBurstCap) {
    const hits = (target.recentDamageTimer || 0) > 0 ? (target.recentHits || 0) : 0;
    if (hits === 1) {
      scaled *= SKILL_CONFIG.burstSecondMult || 0.65;
    } else if (hits >= 2) {
      scaled *= SKILL_CONFIG.burstThirdMult || 0.45;
    }
    const maxSingle = Math.max(1, Math.round((target.maxHp || 170) * (SKILL_CONFIG.maxSingleHitRatio || 0.35)));
    if (scaled > maxSingle) scaled = maxSingle;
    target.recentHits = hits + 1;
    target.recentDamageTimer = SKILL_CONFIG.burstWindow || 0.50;
  }

  const dmg = Math.max(1, Math.round(scaled));
  target.hp = Math.max(0, (target.hp ?? target.maxHp) - dmg);
  target.combatDelay = SKILL_CONFIG.outOfCombatDelay || 2.5;
  target.hitFlashTimer = 0.24;

  const isLocalTarget = world && target.id === world.localSnakeId;
  const isLocalAttacker = world && attackerId === world.localSnakeId;
  if (world && attackerId) {
    const attacker = world.getSnakeById?.(attackerId);
    const nowSim = world.simTime || 0;
    if (attacker && attacker !== target) {
      attacker.combatDelay = Math.max(attacker.combatDelay || 0, 2.0);
      attacker.damageDealt = (attacker.damageDealt || 0) + dmg;
      if (!isSameTeam(attacker, target)) {
        target.lastAttackerId = attacker.id;
        target.lastAttackerTeam = attacker.team ?? TEAM_BLUE;
        target.lastAttackerHeroIdx = Number.isInteger(attacker.heroIdx) ? attacker.heroIdx : -1;
        target.lastAttackerTime = nowSim;
        if (!target._recentDamagers) target._recentDamagers = new Map();
        target._recentDamagers.set(attacker.id, nowSim);
      }
      if (Number.isInteger(attacker.heroIdx)) {
        const dst = world.getHeroStat?.(attacker.team, attacker.heroIdx) || world.heroStats?.[attacker.heroIdx];
        if (dst) dst.damageDealt = (dst.damageDealt || 0) + dmg;
      }
      if (attacker.playerId >= 0 && world.duelStats?.[attacker.playerId]) {
        world.duelStats[attacker.playerId].damageDealt = (world.duelStats[attacker.playerId].damageDealt || 0) + dmg;
      }
    } else if (!attacker && Number.isInteger(opts.ownerTeam) && opts.ownerTeam !== (target.team ?? TEAM_RED)) {
      target.lastAttackerId = attackerId;
      target.lastAttackerTeam = opts.ownerTeam;
      target.lastAttackerHeroIdx = Number.isInteger(opts.killerHeroIdx) ? opts.killerHeroIdx : -1;
      target.lastAttackerTime = nowSim;
      if (Number.isInteger(opts.killerHeroIdx) && opts.killerHeroIdx >= 0) {
        const dst = world.getHeroStat?.(opts.ownerTeam, opts.killerHeroIdx) || world.heroStats?.[opts.killerHeroIdx];
        if (dst) dst.damageDealt = (dst.damageDealt || 0) + dmg;
      }
    }
  }
  if (world && (isLocalTarget || isLocalAttacker)) {
    world.pushSound(dmg >= 28 ? 'hitHeavy' : 'hit');
    world.addPopup(
      target.x + (Math.random() - 0.5) * 14,
      target.y - 24,
      `-${dmg}`,
      isLocalTarget ? '#fda4af' : (opts.color || '#fde047'),
      dmg >= 30 ? 1.12 : 1.0,
      0.78
    );
  }
  if (world && isLocalTarget) {
    world.pushShake(Math.min(7, 2 + dmg * 0.1), 0.16);
    const lowAfter = target.maxHp > 0 && target.hp / target.maxHp <= 0.35;
    world.pushVibrate(dmg >= 32 || lowAfter ? [24, 24] : 12);
  }

  if (target.hp > 0) {
    if (opts.bounceOnSurvive) {
      bounceSnakeOnCrash(target, Boolean(opts.hitWall), opts.sourcePt || null);
    }
    return { killed: false, dmg };
  }

  handleSnakeDeath(world, target, attackerId, reason, opts.mode || 'cut', opts);
  return { killed: true, dmg };
}

export function resolveHeadOnCrash(world, a, b) {
  if (!a || !b || a === b || isSameTeam(a, b) || isSnakeIntangible(a) || isSnakeIntangible(b)) {
    return false;
  }
  const aShield = (a.shieldTimer || 0) > 0;
  const bShield = (b.shieldTimer || 0) > 0;
  const dmg = SKILL_CONFIG.headCrashDmg || 40;
  if (aShield && bShield) {
    consumeShieldDeflect(world, a, false, '🛡️ 护盾抵挡迎面撞击!');
    if (world.state === 'playing' && world.snakes.includes(b)) {
      consumeShieldDeflect(world, b, false, '🛡️ 护盾抵挡迎面撞击!');
    }
    return true;
  }
  if (aShield) {
    consumeShieldDeflect(world, a, false, '🛡️ 护盾抵挡迎面撞击!');
    if (world.state === 'playing' && world.snakes.includes(b)) {
      damageSnake(world, b, dmg, a.id, '与对手迎面相撞', { bounceOnSurvive: true, sourcePt: a, mode: 'cut', ownerTeam: a.team });
    }
    return true;
  }
  if (bShield) {
    consumeShieldDeflect(world, b, false, '🛡️ 护盾抵挡迎面撞击!');
    if (world.state === 'playing' && world.snakes.includes(a)) {
      damageSnake(world, a, dmg, b.id, '与对手迎面相撞', { bounceOnSurvive: true, sourcePt: b, mode: 'cut', ownerTeam: b.team });
    }
    return true;
  }
  damageSnake(world, a, dmg, b.id, '与对手迎面相撞', { bounceOnSurvive: true, sourcePt: b, mode: 'cut', ownerTeam: b.team });
  if (world.state === 'playing' && world.snakes.includes(b)) {
    damageSnake(world, b, dmg, a.id, '与对手迎面相撞', { bounceOnSurvive: true, sourcePt: a, mode: 'cut', ownerTeam: a.team });
  }
  return true;
}

export function resolveSnakeCollision(world, snake) {
  if (!world || !snake || world.state !== 'playing') return;
  const margin = snake.kind === 'bot' ? HEAD_R : HEAD_R + 4;
  const hitWall = snake.x < margin || snake.x > WORLD_W - margin || snake.y < margin || snake.y > WORLD_H - margin;
  const intangible = isSnakeIntangible(snake);

  if (hitWall) {
    if ((snake.shieldTimer || 0) > 0) {
      consumeShieldDeflect(world, snake, true);
      return;
    }
    if (intangible) {
      bounceSnakeOnCrash(snake, true);
      return;
    }
    const recentEnemy = snake.lastAttackerId &&
      Number.isFinite(snake.lastAttackerTime) &&
      ((world.simTime || 0) - snake.lastAttackerTime) <= 4.5 &&
      snake.lastAttackerTeam !== (snake.team ?? TEAM_RED);
    damageSnake(
      world,
      snake,
      SKILL_CONFIG.wallCrashDmg || 35,
      recentEnemy ? snake.lastAttackerId : null,
      '撞上星域边界',
      {
        hitWall: true,
        bounceOnSurvive: true,
        mode: 'cut',
        ownerTeam: recentEnemy ? snake.lastAttackerTeam : undefined,
        killerHeroIdx: recentEnemy ? snake.lastAttackerHeroIdx : undefined,
      }
    );
    return;
  }

  if (intangible) return;

  const headHit = HEAD_R * 2 - 3;
  const headHit2 = headHit * headHit;
  const segHit = HEAD_R + SEG_R - 3;
  const segHit2 = segHit * segHit;

  for (const other of world.snakes) {
    if (!other || other === snake || isSameTeam(snake, other) || isSnakeIntangible(other)) continue;
    if ((snake.pulsePlayerSafe && snake.pulseSafeOwnerId === other.id) || (other.pulsePlayerSafe && other.pulseSafeOwnerId === snake.id)) {
      continue;
    }
    const hdx = snake.x - other.x;
    const hdy = snake.y - other.y;
    if (Math.abs(hdx) <= headHit && Math.abs(hdy) <= headHit && hdx * hdx + hdy * hdy <= headHit2) {
      resolveHeadOnCrash(world, snake, other);
      return;
    }
  }

  let anyEnemyOverlap = false;
  const pad = segHit + 12;
  for (let i = 0; i < world.snakes.length; i++) {
    const other = world.snakes[i];
    if (!other || other === snake || isSameTeam(snake, other) || isSnakeIntangible(other)) continue;
    if ((snake.pulsePlayerSafe && snake.pulseSafeOwnerId === other.id) || (other.pulsePlayerSafe && other.pulseSafeOwnerId === snake.id)) {
      continue;
    }
    if (other._minX === undefined || (snake.x >= other._minX - pad && snake.x <= other._maxX + pad && snake.y >= other._minY - pad && snake.y <= other._maxY + pad)) {
      anyEnemyOverlap = true;
      break;
    }
  }

  if (anyEnemyOverlap && world.segGrid) {
    const hits = world.segGrid.query(snake.x, snake.y, segHit + 12, world._segQueryScratch || (world._segQueryScratch = []));
    for (let hi = 0; hi < hits.length; hi++) {
      const entry = hits[hi];
      const other = entry.snake;
      if (!other || other === snake || isSameTeam(snake, other) || isSnakeIntangible(other)) continue;
      if ((snake.pulsePlayerSafe && snake.pulseSafeOwnerId === other.id) || (other.pulsePlayerSafe && other.pulseSafeOwnerId === snake.id)) {
        continue;
      }
      const sdx = snake.x - entry.x;
      const sdy = snake.y - entry.y;
      if (Math.abs(sdx) <= segHit && Math.abs(sdy) <= segHit && sdx * sdx + sdy * sdy <= segHit2) {
        if (!world.snakes.includes(other)) continue;
        const evo = getSnakeTier(other).evoStage || 0;
        const bodyDmg = (SKILL_CONFIG.bodyCrashDmg || 36) + evo * 3;
        const res = damageSnake(world, snake, bodyDmg, other.id, other.kind === 'bot' ? '撞上敌方机体' : '撞上对手机体', {
          bounceOnSurvive: true,
          sourcePt: other,
          mode: 'cut',
        });
        if (!res.killed && !res.blocked && world.snakes.includes(snake)) {
          snake.woundTimer = Math.max(snake.woundTimer || 0, 1.8);
        }
        return;
      }
    }
  } else if (anyEnemyOverlap) {
    for (const other of world.snakes) {
      if (!other || other === snake || isSameTeam(snake, other) || isSnakeIntangible(other)) continue;
      if ((snake.pulsePlayerSafe && snake.pulseSafeOwnerId === other.id) || (other.pulsePlayerSafe && other.pulseSafeOwnerId === snake.id)) {
        continue;
      }
      const evo = getSnakeTier(other).evoStage || 0;
      const bodyDmg = (SKILL_CONFIG.bodyCrashDmg || 36) + evo * 3;
      for (let k = 0; k < other.body.length; k++) {
        const sg = other.body[k];
        const sdx = snake.x - sg.x;
        const sdy = snake.y - sg.y;
        if (Math.abs(sdx) <= segHit && Math.abs(sdy) <= segHit && sdx * sdx + sdy * sdy <= segHit2) {
          const res = damageSnake(world, snake, bodyDmg, other.id, other.kind === 'bot' ? '撞上敌方机体' : '撞上对手机体', {
            bounceOnSurvive: true,
            sourcePt: other,
            mode: 'cut',
          });
          if (!res.killed && !res.blocked && world.snakes.includes(snake)) {
            snake.woundTimer = Math.max(snake.woundTimer || 0, 1.8);
          }
          return;
        }
      }
    }
  }

  for (let di = world.decoys.length - 1; di >= 0; di--) {
    const dc = world.decoys[di];
    if (!dc || dc.owner === snake.id || (dc.team ?? world.getOwnerTeam(dc.owner)) === snake.team) continue;
    const hdx = snake.x - dc.x;
    const hdy = snake.y - dc.y;
    const hitDecoy = (Math.abs(hdx) <= headHit && Math.abs(hdy) <= headHit && hdx * hdx + hdy * hdy <= headHit2) ||
      dc.body.some((ds) => {
        const sdx = snake.x - ds.x;
        const sdy = snake.y - ds.y;
        return Math.abs(sdx) <= segHit && Math.abs(sdy) <= segHit && sdx * sdx + sdy * sdy <= segHit2;
      });
    if (hitDecoy) {
      damageSnake(world, snake, 34, dc.owner, '撞上敌方诱饵分身', {
        bounceOnSurvive: true,
        sourcePt: dc,
        mode: 'cut',
        ownerTeam: dc.team,
      });
      if (world.state !== 'playing') return;
      const liveIdx = world.decoys.indexOf(dc);
      if (liveIdx >= 0) {
        if (typeof world.destroyDecoy === 'function') world.destroyDecoy(liveIdx, '#818cf8', snake.id);
        else world.decoys.splice(liveIdx, 1);
      }
      return;
    }
  }
}

export function checkGraze(world, snake, dt) {
  if (!snake || !snake.grazeCooldowns) return;
  for (const [otherId, cd] of snake.grazeCooldowns.entries()) {
    const next = cd - dt;
    if (next <= 0) snake.grazeCooldowns.delete(otherId);
    else snake.grazeCooldowns.set(otherId, next);
  }
  if (isSnakeIntangible(snake)) return;

  const cdRefund = SKILL_CONFIG.grazeCdRefund || 0.45;
  const gR = HEAD_R + SEG_R + SKILL_CONFIG.grazeDist;
  const gR2 = gR * gR;
  const coreGrazeR = HEAD_R * 2 + SKILL_CONFIG.grazeDist + 10;
  const coreGrazeR2 = coreGrazeR * coreGrazeR;
  for (const other of world.snakes) {
    if (!other || other === snake || isSameTeam(snake, other) || isSnakeIntangible(other)) continue;
    if ((snake.grazeCooldowns.get(other.id) || 0) > 0) continue;
    let close = false;
    const hdx = snake.x - other.x;
    const hdy = snake.y - other.y;
    if (Math.abs(hdx) <= coreGrazeR && Math.abs(hdy) <= coreGrazeR && hdx * hdx + hdy * hdy <= coreGrazeR2) {
      close = true;
    }
    if (!close && other.body) {
      for (let b = 0; b < other.body.length; b++) {
        const s = other.body[b];
        const dx = snake.x - s.x;
        const dy = snake.y - s.y;
        if (Math.abs(dx) <= gR && Math.abs(dy) <= gR && dx * dx + dy * dy <= gR2) {
          close = true;
          break;
        }
      }
    }
    if (close) {
      snake.grazeCooldowns.set(other.id, SKILL_CONFIG.grazeCd);
      refundCasterCd(snake, cdRefund);
      growSnake(world, snake, SKILL_CONFIG.grazeGrowth || 1, 1);
      world.spawnBurst(snake.x, snake.y, 1, 5);
      if (snake.id === world.localSnakeId) {
        world.pushSound('graze');
        world.addPopup(snake.x, snake.y - 20, `⚡ 闪避 +1能 · -${cdRefund}s CD`, '#7dd3fc', 0.95, 0.78);
      }
      if (snake.playerId >= 0) {
        world.pushNetFx('graze', snake.playerId, snake.x, snake.y);
      }
      break;
    }
  }
}
