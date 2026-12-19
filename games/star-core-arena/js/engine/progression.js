import {
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_ROSTER,
  LENGTH_TIERS,
  MAX_MECH_LENGTH,
  RAINBOW,
  SKILL_CONFIG,
  WORLD_H,
  WORLD_W,
  getHeroMaxHp,
} from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { getMechLength, getMechTier, syncBodyToTrail } from './unit.js';

export function syncMechMaxHp(mech, resetFull = false) {
  if (!mech) return 100;
  const heroIdx = Number.isInteger(mech.heroIdx) ? mech.heroIdx : DEFAULT_HERO_IDX;
  const newMax = getHeroMaxHp(heroIdx, getMechLength(mech), mech.coreMod ?? 0);
  const oldMax = mech.maxHp || newMax;
  mech.maxHp = newMax;
  if (resetFull || !Number.isFinite(mech.hp)) {
    mech.hp = newMax;
    mech.combatDelay = 0;
    mech.hitFlashTimer = 0;
  } else if (newMax > oldMax) {
    mech.hp = Math.min(newMax, mech.hp + (newMax - oldMax));
  } else {
    mech.hp = Math.min(newMax, mech.hp);
  }
  return newMax;
}

export function healMech(world, mech, amount = 0, popupColor = '#4ade80', caster = null) {
  if (!mech || !(amount > 0)) return 0;
  syncMechMaxHp(mech, false);
  const effMult = (mech.woundTimer || 0) > 0 ? (SKILL_CONFIG.woundHealMult || 0.55) : 1;
  const effAmount = amount * effMult;
  const before = mech.hp ?? mech.maxHp;
  mech.hp = Math.min(mech.maxHp, before + effAmount);
  const gained = Math.round(mech.hp - before);
  if (gained > 0 && world) {
    const healer = caster || mech;
    if (healer !== mech && healer.team === mech.team) {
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
    if (mech.id === world.localMechId) {
      world.pushSound('heal');
      world.addPopup(mech.x, mech.y - 26, `+${gained} HP`, popupColor, 1.0, 0.9);
    } else if (caster && caster.id === world.localMechId) {
      world.pushSound('heal');
    }
  }
  return gained;
}

export function refundCasterCd(mech, amount, excludeSlot = -1) {
  if (!mech || !(amount > 0) || !Array.isArray(mech.skillCooldowns)) return;
  for (let s = 0; s < 3; s++) {
    if (s !== excludeSlot) {
      mech.skillCooldowns[s] = Math.max(0, (mech.skillCooldowns[s] || 0) - amount);
    }
  }
  if (mech.kind === 'bot') {
    mech.abilityCooldown = mech.skillCooldowns[2];
  }
}

export function delayCasterCd(mech, amount) {
  if (!mech || !(amount > 0) || !Array.isArray(mech.skillCooldowns)) return;
  const kit = HERO_ROSTER[mech.heroIdx ?? DEFAULT_HERO_IDX]?.skills || [];
  for (let s = 0; s < 3; s++) {
    const cap = kit[s]?.cd || 24;
    mech.skillCooldowns[s] = Math.min(cap, (mech.skillCooldowns[s] || 0) + amount);
  }
  if (mech.kind === 'bot') {
    mech.abilityCooldown = mech.skillCooldowns[2];
  }
}

export function checkLocalTierPopup(world, mech) {
  if (!world || mech.id !== world.localMechId) {
    mech.growthTier = getMechTier(mech).tier;
    return;
  }
  const t = getMechTier(mech);
  const prevIdx = mech.growthTier || 0;
  if (t.tier > prevIdx) {
    mech.growthTier = t.tier;
    const prevMajor = LENGTH_TIERS[prevIdx]?.majorTier || 1;
    const isMajorUp = t.majorTier > prevMajor;
    const msg = t.level >= 25
      ? '👑 5阶5级满级至尊！星皇降临！'
      : isMajorUp
        ? `${t.icon} 突破 ${t.majorName}（${t.label}）！全技能威能进阶！`
        : `📈 升至 ${t.label}（${t.lvLabel} · 威能 +${Math.round((t.scale - 1) * 100)}%）`;
    world.addPopup(
      mech.x,
      mech.y - 46,
      msg,
      isMajorUp ? '#f472b6' : '#fde047',
      isMajorUp ? 1.48 : 1.24,
      isMajorUp ? 1.85 : 1.35
    );
    if (isMajorUp || t.level >= 25) {
      if (typeof world.addShockwave === 'function') {
        world.addShockwave(mech.x, mech.y, 155, t.majorTier >= 4 ? '#fde047' : '#38bdf8', 'ring', { radius: 18, alpha: 0.95 });
      } else {
        world.shockwaves.push({
          x: mech.x,
          y: mech.y,
          radius: 18,
          maxRadius: 155,
          color: t.majorTier >= 4 ? '#fde047' : '#38bdf8',
          alpha: 0.95,
        });
      }
      world.pushSound('streak', t.majorTier >= 5 ? 8 : t.majorTier >= 3 ? 5 : 3);
      if (t.majorTier >= 4) world.spawnBurst(mech.x, mech.y, RAINBOW, 22);
    }
  } else {
    mech.growthTier = t.tier;
  }
}

export function growMech(world, mech, count = 1, color = 2) {
  if (!mech || !(count > 0)) return 0;
  const curLen = getMechLength(mech);
  const room = Math.max(0, MAX_MECH_LENGTH - curLen);
  const added = Math.min(Math.round(count), room);
  if (added <= 0) return 0;

  if (Number.isFinite(mech.powerLen)) {
    mech.powerLen = Math.min(MAX_MECH_LENGTH, mech.powerLen + added);
  } else {
    mech.powerLen = Math.min(MAX_MECH_LENGTH, curLen + added);
  }
  if (mech.body && mech.body.length > 0) {
    const maxB = MAX_MECH_LENGTH - 1;
    for (let k = 0; k < added && mech.body.length < maxB; k++) {
      const tail = mech.body[mech.body.length - 1] || mech;
      mech.body.push({ color, x: tail.x, y: tail.y });
    }
    if (mech.trail) {
      syncBodyToTrail(mech.trail, mech.body);
    }
  }

  syncMechMaxHp(mech, false);
  if (world) {
    checkLocalTierPopup(world, mech);
    const len = getMechLength(mech);
    if (len > (mech.maxLen || 0)) mech.maxLen = len;
    if (mech.playerId >= 0 && world.duelStats?.[mech.playerId]) {
      if (len > world.duelStats[mech.playerId].maxLen) {
        world.duelStats[mech.playerId].maxLen = len;
      }
    }
  }
  return added;
}

export function bounceMechOnCrash(mech, hitWall = false, sourcePt = null) {
  if (!mech) return;
  const curAngle = mech.angle || 0;
  let nextAngle;
  if (hitWall) {
    nextAngle = Math.atan2(WORLD_H * 0.5 - mech.y, WORLD_W * 0.5 - mech.x);
  } else if (sourcePt && Number.isFinite(sourcePt.x) && Number.isFinite(sourcePt.y) && Math.hypot(mech.x - sourcePt.x, mech.y - sourcePt.y) > 1) {
    nextAngle = Math.atan2(mech.y - sourcePt.y, mech.x - sourcePt.x);
  } else {
    nextAngle = normalizeAngle(curAngle + Math.PI * 0.78);
  }
  const pad = HEAD_R + 12;
  const nx = clamp(mech.x + Math.cos(nextAngle) * 20, pad, WORLD_W - pad);
  const ny = clamp(mech.y + Math.sin(nextAngle) * 20, pad, WORLD_H - pad);
  mech.spawnProtectTimer = Math.max(mech.spawnProtectTimer || 0, SKILL_CONFIG.crashProtect || 0.70);
  mech.x = nx;
  mech.y = ny;
  mech.angle = nextAngle;
  mech.targetAngle = nextAngle;
  if (mech.input) mech.input.angle = nextAngle;
  mech.dirX = Math.cos(nextAngle);
  mech.dirY = Math.sin(nextAngle);
  if (mech.trail) {
    if (typeof mech.trail.pushHead === 'function') mech.trail.pushHead(nx, ny);
    else mech.trail.unshift({ x: nx, y: ny });
    syncBodyToTrail(mech.trail, mech.body);
  }
}

export function stripTail(world, target, count, attackerId, ringColor = '#fb7185', popupPrefix = '') {
  if (!target || !(count > 0)) return 0;
  const minKeepLen = target.kind === 'local' ? 5 : 4;
  const curLen = getMechLength(target);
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
    const attacker = world.getMechById(attackerId);
    if (attacker) {
      growMech(world, attacker, Math.min(drained, SKILL_CONFIG.stripGrowth || 1), 2);
    }
  }
  syncMechMaxHp(target, false);
  if (world && target.id === world.localMechId) {
    target.growthTier = getMechTier(target).tier;
  } else if (world && attackerId === world.localMechId && popupPrefix) {
    world.addPopup(target.x, target.y - 16, `${popupPrefix}-${drained}能!`, ringColor, 1.04, 0.85);
  }
  return drained;
}

export function getMineHit(mech, mine) {
  const r = mine.r || SKILL_CONFIG.blazeRadius;
  const hr = r + 4;
  const hdx = mech.x - mine.x;
  const hdy = mech.y - mine.y;
  const head = Math.abs(hdx) <= hr && Math.abs(hdy) <= hr && hdx * hdx + hdy * hdy <= hr * hr;
  let cutIdx = -1;
  const segs = mech.body || [];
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
