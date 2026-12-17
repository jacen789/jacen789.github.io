import {
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_ROSTER,
  LENGTH_TIERS,
  MAX_SNAKE_LENGTH,
  RAINBOW,
  SKILL_CONFIG,
  WORLD_H,
  WORLD_W,
  getHeroMaxHp,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { getSnakeLength, getSnakeTier, syncBodyToTrail } from './unit.js';

export function syncSnakeMaxHp(snake, resetFull = false) {
  if (!snake) return 100;
  const heroIdx = Number.isInteger(snake.heroIdx) ? snake.heroIdx : DEFAULT_HERO_IDX;
  const newMax = getHeroMaxHp(heroIdx, getSnakeLength(snake), snake.coreMod ?? 0);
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
    if (healer !== snake && healer.team === snake.team) {
      healer.allyHealing = (healer.allyHealing || 0) + gained;
    }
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
      ? '👑 5阶5级满级至尊！星皇降临！'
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
      if (typeof world.addShockwave === 'function') {
        world.addShockwave(snake.x, snake.y, 155, t.majorTier >= 4 ? '#fde047' : '#38bdf8', 'ring', { radius: 18, alpha: 0.95 });
      } else {
        world.shockwaves.push({
          x: snake.x,
          y: snake.y,
          radius: 18,
          maxRadius: 155,
          color: t.majorTier >= 4 ? '#fde047' : '#38bdf8',
          alpha: 0.95,
        });
      }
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
